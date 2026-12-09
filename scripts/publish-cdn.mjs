#!/usr/bin/env node
/**
 * publish-cdn.mjs —— 把发布产物上传到 S3 兼容对象存储，并做匿名可达 + 完整性校验。
 *
 * 背景（OPEN-10）：GitHub runner 到 Gitee 的跨国上传会 900 秒超时，
 * 所以把 53 MB 的 exe 换成「对象存储 + 公共读 URL」，Gitee 仓库根只留轻量 update.json。
 *
 * 传输层为什么不用 fetch（2026-12-10 实测）：
 *   Node 的 `fetch`（undici）默认 `headersTimeout = 300s`，指从发出请求到收到响应头。
 *   GitHub runner（westus）→ 腾讯云 COS（广州）上行只有几十 KB/s，51 MB 在 300 秒内传不完，
 *   于是 undici 主动中止并抛出 `TypeError: fetch failed`——上传其实还在正常进行，却被判失败。
 *   这里改用 `node:https` 流式上传：只在「120 秒完全无进展」时中止（`--idle-timeout` 可调），
 *   慢但在动的上传会一直传完，并每 10 MB 打印一次速率，日志里能看出实际带宽。
 *
 * 用法：
 *   node scripts/publish-cdn.mjs --file <exe> --key <对象键> [--verify full|etag|head|none]
 *   node scripts/publish-cdn.mjs --file <exe> --key <key> --dry-run
 *   node scripts/publish-cdn.mjs --verify-only --url <公共读 URL> --expect-sha256 <hex> [--expect-size <bytes>] [--verify full|etag|head]
 *
 * 校验模式：
 *   full  —— 匿名下载全文、复算 SHA-256（默认；国内链路秒级，CI 跨国链路很慢）
 *   etag  —— 只发 HEAD，比 Content-Length 与 ETag。COS/S3 单段 PUT 的 ETag 就是对象 MD5，
 *            等价于全文校验但零下载——CI 用这个（若 ETag 缺失则自动回落 full）。
 *   head  —— 只比 Content-Length
 *   none  —— 跳过（仅调试）
 *
 * 环境变量（S3 兼容：AWS S3 / Cloudflare R2 / MinIO；腾讯云 COS 用 S3 兼容 + virtual-hosted）：
 *   CDN_S3_ENDPOINT     https://s3.amazonaws.com、https://<account>.r2.cloudflarestorage.com
 *                       或 https://<bucket>-<appid>.cos.<region>.myqcloud.com（COS）
 *   CDN_S3_REGION       us-east-1 / auto（R2）/ ap-guangzhou（COS）
 *   CDN_S3_BUCKET       bucket 名（公共读、禁止列举）
 *   CDN_S3_ADDRESSING   path（默认，AWS S3 / R2 / MinIO）| virtual（腾讯云 COS / 阿里云 OSS）
 *   CDN_S3_ACCESS_KEY
 *   CDN_S3_SECRET_KEY
 *   CDN_S3_SESSION_TOKEN  可选（临时凭证）
 *   CDN_PUBLIC_BASE      https://cdn.example.com（公共读域名，不含结尾斜杠）
 *
 * 退出码：0 成功；1 校验失败；2 用法或配置错误。
 */

import { createHash, createHmac } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';

const args = process.argv.slice(2);
const wantJson = args.includes('--json');
const dryRun = args.includes('--dry-run');
const verifyOnly = args.includes('--verify-only');
const verifyMode = readOption('--verify') || 'full'; // full | etag | head | none
const idleTimeoutMs = Number(readOption('--idle-timeout') || 120000);
const VERIFY_MODES = new Set(['full', 'etag', 'head', 'none']);

function readOption(name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : null;
}

class CliError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

function fail(message, code = 1) {
  throw new CliError(message, code);
}

function log(message) {
  if (!wantJson) console.log(message);
}

const sha256Hex = (buffer) => createHash('sha256').update(buffer).digest('hex');

function encodeRfc3986(value) {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

function hmac(key, data) {
  return createHmac('sha256', key).update(data).digest();
}

/** AWS SigV4（PUT 对象）。返回可直接用于 node:https 的 headers。 */
function signPut({ endpoint, region, bucket, key, accessKey, secretKey, sessionToken, payloadHash, addressing = 'path', now = new Date() }) {
  const url = new URL(endpoint);
  const encodedKey = key.split('/').map(encodeRfc3986).join('/');
  // path-style: /<bucket>/<key>（AWS S3 / R2 / MinIO）
  // virtual-hosted: /<key>，bucket 已在 endpoint 的 Host 里（腾讯云 COS / 阿里云 OSS）
  const canonicalUri = addressing === 'virtual' ? `/${encodedKey}` : `/${encodeRfc3986(bucket)}/${encodedKey}`;
  const amzDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); // YYYYMMDDTHHMMSSZ
  const dateStamp = amzDate.slice(0, 8);

  const headers = {
    host: url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (sessionToken) headers['x-amz-security-token'] = sessionToken;

  const signedHeaders = Object.keys(headers).sort().join(';');
  const canonicalHeaders = Object.keys(headers).sort().map((name) => `${name}:${headers[name]}\n`).join('');
  const canonicalRequest = ['PUT', canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(Buffer.from(canonicalRequest, 'utf8'))].join('\n');

  const derived = hmac(hmac(hmac(hmac(Buffer.from('AWS4' + secretKey, 'utf8'), dateStamp), region), 's3'), 'aws4_request');
  const signature = createHmac('sha256', derived).update(stringToSign).digest('hex');

  return {
    url: `${endpoint.replace(/\/$/, '')}${canonicalUri}`,
    headers: {
      Authorization: `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      ...(sessionToken ? { 'x-amz-security-token': sessionToken } : {}),
    },
  };
}

/** 一次读文件同时算出字节数、SHA-256、MD5（COS 单段 PUT 的 ETag 就是 MD5）。 */
async function hashFile(file) {
  return await new Promise((resolve, reject) => {
    const sha = createHash('sha256');
    const md5 = createHash('md5');
    let size = 0;
    const stream = createReadStream(file);
    stream.on('data', (chunk) => {
      size += chunk.length;
      sha.update(chunk);
      md5.update(chunk);
    });
    stream.on('error', reject);
    stream.on('end', () => resolve({ size, sha256: sha.digest('hex'), md5: md5.digest('hex') }));
  });
}

function requestOptions(url, method, headers) {
  return {
    method,
    protocol: url.protocol,
    hostname: url.hostname,
    port: url.port || (url.protocol === 'http:' ? 80 : 443),
    path: url.pathname + url.search,
    headers,
  };
}

/**
 * 流式 PUT。慢但在动的上传会一直传完：只在 idleTimeoutMs 内一点进展都没有时才中止。
 * 返回 { status, body }。
 */
async function uploadFile({ signedUrl, headers, file, size }) {
  const url = new URL(signedUrl);
  const lib = url.protocol === 'http:' ? http : https;
  const started = Date.now();
  let sent = 0;
  let lastLog = 0;

  return await new Promise((resolve, reject) => {
    const req = lib.request(
      requestOptions(url, 'PUT', {
        ...headers,
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(size),
      })
    );

    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };

    req.setTimeout(idleTimeoutMs, () => {
      req.destroy(new Error(`${Math.round(idleTimeoutMs / 1000)} 秒无进展，已中止上传（可调 --idle-timeout）`));
    });
    req.on('error', (error) => finish(reject, error));

    const stream = createReadStream(file);
    stream.on('error', (error) => {
      req.destroy(error);
      finish(reject, error);
    });
    stream.on('data', (chunk) => {
      sent += chunk.length;
      if (sent - lastLog >= 10 * 1024 * 1024 || sent === size) {
        lastLog = sent;
        const seconds = Math.max((Date.now() - started) / 1000, 0.001);
        log(`      ... 已发送 ${(sent / 1048576).toFixed(1)}/${(size / 1048576).toFixed(1)} MB（${(sent / 1024 / seconds).toFixed(0)} KB/s）`);
      }
    });
    stream.pipe(req);

    req.on('response', (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => finish(resolve, { status: res.statusCode, body }));
      res.on('error', (error) => finish(reject, error));
    });
  });
}

/** HEAD 一个公共读 URL，返回 { status, headers }。 */
async function headInfo(rawUrl) {
  const url = new URL(rawUrl);
  const lib = url.protocol === 'http:' ? http : https;
  return await new Promise((resolve, reject) => {
    const req = lib.request(requestOptions(url, 'HEAD', {}));
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };
    req.setTimeout(idleTimeoutMs, () => {
      req.destroy(new Error(`${Math.round(idleTimeoutMs / 1000)} 秒无响应，已中止`));
    });
    req.on('error', (error) => finish(reject, error));
    req.on('response', (res) => {
      res.resume();
      finish(resolve, { status: res.statusCode, headers: res.headers });
    });
    req.end();
  });
}

/** 匿名流式下载全文并复算 SHA-256，返回 { status, bytes, sha256 }。 */
async function downloadSha(rawUrl) {
  const url = new URL(rawUrl);
  const lib = url.protocol === 'http:' ? http : https;
  return await new Promise((resolve, reject) => {
    const req = lib.request(requestOptions(url, 'GET', {}));
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };
    req.setTimeout(idleTimeoutMs, () => {
      req.destroy(new Error(`${Math.round(idleTimeoutMs / 1000)} 秒无进展，已中止下载`));
    });
    req.on('error', (error) => finish(reject, error));
    req.on('response', (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        finish(resolve, { status: res.statusCode, bytes: 0, sha256: null });
        return;
      }
      const sha = createHash('sha256');
      let bytes = 0;
      res.on('data', (chunk) => {
        bytes += chunk.length;
        sha.update(chunk);
      });
      res.on('error', (error) => finish(reject, error));
      res.on('end', () => finish(resolve, { status: 200, bytes, sha256: sha.digest('hex') }));
    });
    req.end();
  });
}

async function verifyUrl(url, { expectSha256 = null, expectSize = null, expectMd5 = null, mode }) {
  if (mode === 'none') return { ok: true, detail: '跳过校验（--verify none）' };

  const head = await headInfo(url);
  if (head.status !== 200) {
    return { ok: false, detail: `HTTP ${head.status}` };
  }
  const sizeHeader = head.headers['content-length'];
  const size = sizeHeader == null ? null : Number(sizeHeader);
  if (expectSize != null && size !== expectSize) {
    return { ok: false, detail: `大小不一致：CDN=${size} 期望=${expectSize}` };
  }

  if (mode === 'head') {
    return { ok: true, detail: `HTTP 200 · ${size} bytes（仅 HEAD，未校验内容）` };
  }

  if (mode === 'etag') {
    const rawEtag = head.headers.etag;
    const etag = rawEtag;
    if (!etag) {
      log('      ETag 缺失，回落全文校验');
    } else {
      const normalized = String(etag).replace(/^W\//, '').replace(/"/g, '').replace(/-.*$/, '').toLowerCase();
      if (!expectMd5) {
        return { ok: true, detail: `HTTP 200 · ${size} bytes · ETag=${normalized.slice(0, 16)}…（无本地 MD5 可比）` };
      }
      if (normalized === expectMd5) {
        return { ok: true, detail: `HTTP 200 · ${size} bytes · ETag=MD5 一致 ${normalized.slice(0, 16)}…（零下载全文校验）` };
      }
      return { ok: false, detail: `ETag 与本地 MD5 不一致：CDN=${normalized} 期望=${expectMd5}` };
    }
  }

  const res = await downloadSha(url);
  if (res.status !== 200) {
    return { ok: false, detail: `下载失败 HTTP ${res.status}` };
  }
  if (size != null && res.bytes !== size) {
    return { ok: false, detail: `下载字节数 ${res.bytes} ≠ Content-Length ${size}` };
  }
  if (expectSha256 && res.sha256 !== expectSha256) {
    return { ok: false, detail: `SHA-256 不一致：CDN=${res.sha256} 期望=${expectSha256}` };
  }
  return { ok: true, detail: `HTTP 200 · ${res.bytes} bytes · sha256=${res.sha256.slice(0, 16)}…` };
}

async function main() {
  if (!VERIFY_MODES.has(verifyMode)) {
    fail(`--verify 只能是 full / etag / head / none，当前为 ${verifyMode}`, 2);
  }

  if (verifyOnly) {
    const url = readOption('--url');
    const expectSha256 = (readOption('--expect-sha256') || '').toLowerCase();
    const expectMd5 = (readOption('--expect-md5') || '').toLowerCase();
    const expectSizeRaw = readOption('--expect-size');
    if (!url) fail('--verify-only 需要 --url', 2);
    const result = await verifyUrl(url, {
      expectSha256: expectSha256 || null,
      expectMd5: expectMd5 || null,
      expectSize: expectSizeRaw ? Number(expectSizeRaw) : null,
      mode: verifyMode === 'full' || verifyMode === 'head' || verifyMode === 'etag' ? verifyMode : 'full',
    });
    log(`${result.ok ? '✔' : '✘'} ${result.detail}`);
    if (wantJson) console.log(JSON.stringify({ ok: result.ok, url, detail: result.detail }, null, 2));
    // 不用 process.exit()：Node 24 上 socket 未收尾时强制退出会触发 libuv assertion
    //（src/win/async.c）并把退出码变成 127，让 CI 把成功当失败。设 exitCode 让连接自然收尾。
    return result.ok ? 0 : 1;
  }

  const file = readOption('--file');
  const key = (readOption('--key') || '').replace(/^\/+/, '');
  if (!file || !key) fail('需要 --file <本地文件> 与 --key <对象键>', 2);

  let info;
  try {
    info = await stat(file);
  } catch (error) {
    fail(`读取文件失败：${error.message}`, 2);
  }
  if (!info.isFile()) fail(`不是文件：${file}`, 2);

  const { size, sha256, md5 } = await hashFile(file);
  const fileName = path.basename(file);
  log(`文件 ${fileName} · ${(size / 1024 / 1024).toFixed(1)} MB · sha256=${sha256.slice(0, 16)}… · md5=${md5.slice(0, 16)}…`);

  const endpoint = process.env.CDN_S3_ENDPOINT || '';
  const region = process.env.CDN_S3_REGION || 'us-east-1';
  const bucket = process.env.CDN_S3_BUCKET || '';
  const accessKey = process.env.CDN_S3_ACCESS_KEY || '';
  const secretKey = process.env.CDN_S3_SECRET_KEY || '';
  const sessionToken = process.env.CDN_S3_SESSION_TOKEN || '';
  const publicBase = (process.env.CDN_PUBLIC_BASE || '').replace(/\/$/, '');
  const addressing = process.env.CDN_S3_ADDRESSING || 'path';
  if (addressing !== 'path' && addressing !== 'virtual') {
    fail(`CDN_S3_ADDRESSING 只能是 path 或 virtual，当前为 ${addressing}`, 2);
  }

  if (dryRun) {
    const signed = signPut({ endpoint: endpoint || 'https://s3.amazonaws.com', region, bucket: bucket || 'bucket', key, accessKey: accessKey || 'AKIA…', secretKey: secretKey || 'secret', sessionToken, addressing, payloadHash: sha256 });
    log(`[dry-run] PUT ${signed.url}（${addressing} 寻址）`);
    log(`[dry-run] 公共读地址 ${publicBase ? `${publicBase}/${key}` : '(未设置 CDN_PUBLIC_BASE)'}`);
    if (wantJson) console.log(JSON.stringify({ ok: true, dryRun: true, size, sha256, md5, key }, null, 2));
    return 0;
  }

  if (!endpoint || !bucket || !accessKey || !secretKey) {
    fail('缺少 CDN_S3_ENDPOINT / CDN_S3_BUCKET / CDN_S3_ACCESS_KEY / CDN_S3_SECRET_KEY', 2);
  }
  if (!publicBase) fail('缺少 CDN_PUBLIC_BASE（公共读域名）', 2);

  const signed = signPut({ endpoint, region, bucket, key, accessKey, secretKey, sessionToken, addressing, payloadHash: sha256 });
  log(`[1/2] 上传 ${signed.url}（${addressing} 寻址，${Math.round(idleTimeoutMs / 1000)} 秒无进展才中止）`);
  const started = Date.now();
  const res = await uploadFile({ signedUrl: signed.url, headers: signed.headers, file, size });
  if (res.status !== 200) {
    fail(`上传失败 HTTP ${res.status}：${(res.body || '').slice(0, 300)}`);
  }
  log(`      完成，用时 ${((Date.now() - started) / 1000).toFixed(1)} 秒`);

  const publicUrl = `${publicBase}/${key}`;
  log(`[2/2] 匿名校验 ${publicUrl}（--verify ${verifyMode}）`);
  const verify = await verifyUrl(publicUrl, { expectSha256: sha256, expectMd5: md5, expectSize: size, mode: verifyMode });
  log(`${verify.ok ? '✔' : '✘'} ${verify.detail}`);

  if (wantJson) {
    console.log(JSON.stringify({ ok: verify.ok, url: publicUrl, size, sha256, md5, verify: verify.detail }, null, 2));
  }
  if (!verify.ok) {
    return 1;
  }
  log(`\n完成：把 manifest 的 url 指向 ${publicUrl}，fallbackUrl 保持 GitHub Release。`);
  return 0;
}

main()
  .then((code) => {
    process.exitCode = typeof code === 'number' ? code : 0;
  })
  .catch((error) => {
    if (error instanceof CliError) {
      console.error(`✘ ${error.message}`);
      process.exitCode = error.code;
      return;
    }
    console.error(`✘ 未预期异常：${(error && error.stack) || error}`);
    process.exitCode = 2;
  });
