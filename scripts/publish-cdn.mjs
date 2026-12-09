#!/usr/bin/env node
/**
 * publish-cdn.mjs —— 把发布产物上传到 S3 兼容对象存储，并做匿名可达 + SHA-256 校验。
 *
 * 背景（OPEN-10）：GitHub runner 到 Gitee 的跨国上传会 900 秒超时，
 * 所以把 53 MB 的 exe 换成「对象存储 + 公共读 URL」，Gitee 仓库根只留轻量 update.json。
 * 这个脚本是**预研原型**：先在本地把上传、URL、大小、SHA-256、国内下载速度跑通，
 * 发版轮次再把同样的逻辑接进 release.yml（非发版轮次不动 workflow）。
 *
 * 用法：
 *   node scripts/publish-cdn.mjs --file <exe> --key releases/v1.0.12/Pineglow-Launcher-win-x64-single-file.exe
 *   node scripts/publish-cdn.mjs --file <exe> --key <key> --dry-run
 *   node scripts/publish-cdn.mjs --verify-only --url <公共读 URL> --expect-sha256 <hex> [--expect-size <bytes>]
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
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const args = process.argv.slice(2);
const wantJson = args.includes('--json');
const dryRun = args.includes('--dry-run');
const verifyOnly = args.includes('--verify-only');
const verifyMode = readOption('--verify') || 'full'; // full | head | none

function readOption(name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : null;
}

function fail(message, code = 1) {
  console.error(`✘ ${message}`);
  process.exit(code);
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

/** AWS SigV4（PUT 对象）。返回可直接用于 fetch 的 headers。 */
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

async function verifyUrl(url, { expectSha256, expectSize, mode }) {
  const head = await fetch(url, { method: 'HEAD', redirect: 'follow' });
  if (!head.ok) {
    return { ok: false, detail: `HTTP ${head.status}` };
  }
  const size = Number(head.headers.get('content-length'));
  if (expectSize != null && size !== expectSize) {
    return { ok: false, detail: `大小不一致：CDN=${size} 期望=${expectSize}` };
  }
  if (mode === 'head') {
    return { ok: true, detail: `HTTP 200 · ${size} bytes（未下载全文）` };
  }

  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) {
    return { ok: false, detail: `下载失败 HTTP ${res.status}` };
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  const sha = sha256Hex(buffer);
  if (buffer.length !== size) {
    return { ok: false, detail: `下载字节数 ${buffer.length} ≠ Content-Length ${size}` };
  }
  if (expectSha256 && sha !== expectSha256) {
    return { ok: false, detail: `SHA-256 不一致：CDN=${sha} 期望=${expectSha256}` };
  }
  return { ok: true, detail: `HTTP 200 · ${size} bytes · sha256=${sha.slice(0, 16)}…` };
}

async function main() {
  if (verifyOnly) {
    const url = readOption('--url');
    const expectSha256 = (readOption('--expect-sha256') || '').toLowerCase();
    const expectSizeRaw = readOption('--expect-size');
    if (!url) fail('--verify-only 需要 --url', 2);
    const result = await verifyUrl(url, {
      expectSha256: expectSha256 || null,
      expectSize: expectSizeRaw ? Number(expectSizeRaw) : null,
      mode: verifyMode,
    });
    log(`${result.ok ? '✔' : '✘'} ${result.detail}`);
    if (wantJson) console.log(JSON.stringify({ ok: result.ok, url, detail: result.detail }, null, 2));
    // 不用 process.exit()：Node 24 上 fetch 的 keep-alive 连接未关时
    // 强制退出会触发 libuv assertion（src/win/async.c）并把退出码变成 127，
    // 让 CI 把成功当失败。设 exitCode 让连接自然收尾，退出码才是真实的 0/1。
    process.exitCode = result.ok ? 0 : 1;
    return;
  }

  const file = readOption('--file');
  const key = (readOption('--key') || '').replace(/^\/+/, '');
  if (!file || !key) fail('需要 --file <本地文件> 与 --key <对象键>', 2);

  let bytes;
  try {
    const info = await stat(file);
    if (!info.isFile()) fail(`不是文件：${file}`, 2);
    bytes = await readFile(file);
  } catch (error) {
    fail(`读取文件失败：${error.message}`, 2);
  }

  const sha256 = sha256Hex(bytes);
  const size = bytes.length;
  const fileName = path.basename(file);
  log(`文件 ${fileName} · ${(size / 1024 / 1024).toFixed(1)} MB · sha256=${sha256.slice(0, 16)}…`);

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
    if (wantJson) console.log(JSON.stringify({ ok: true, dryRun: true, size, sha256, key }, null, 2));
    return;
  }

  if (!endpoint || !bucket || !accessKey || !secretKey) {
    fail('缺少 CDN_S3_ENDPOINT / CDN_S3_BUCKET / CDN_S3_ACCESS_KEY / CDN_S3_SECRET_KEY', 2);
  }
  if (!publicBase) fail('缺少 CDN_PUBLIC_BASE（公共读域名）', 2);

  const signed = signPut({ endpoint, region, bucket, key, accessKey, secretKey, sessionToken, addressing, payloadHash: sha256 });
  log(`[1/2] 上传 ${signed.url}（${addressing} 寻址）`);
  const started = Date.now();
  const res = await fetch(signed.url, {
    method: 'PUT',
    headers: { ...signed.headers, 'Content-Type': 'application/octet-stream', 'Content-Length': String(size) },
    body: bytes,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    fail(`上传失败 HTTP ${res.status}：${body.slice(0, 300)}`);
  }
  log(`      完成，用时 ${((Date.now() - started) / 1000).toFixed(1)} 秒`);

  const publicUrl = `${publicBase}/${key}`;
  log(`[2/2] 匿名校验 ${publicUrl}`);
  const verify = await verifyUrl(publicUrl, { expectSha256: sha256, expectSize: size, mode: verifyMode });
  log(`${verify.ok ? '✔' : '✘'} ${verify.detail}`);

  if (wantJson) {
    console.log(JSON.stringify({ ok: verify.ok, url: publicUrl, size, sha256, verify: verify.detail }, null, 2));
  }
  if (!verify.ok) {
    process.exitCode = 1;
    return;
  }
  log(`\n完成：把 manifest 的 url 指向 ${publicUrl}，fallbackUrl 保持 GitHub Release。`);
}

main().catch((error) => {
  console.error(`✘ 未预期异常：${error.stack || error.message}`);
  process.exitCode = 2;
});
