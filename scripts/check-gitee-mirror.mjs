#!/usr/bin/env node
/**
 * 只读自检：更新源（Gitee 清单 + 附件）是否与最新 GitHub Release 一致。
 *
 * 用法：
 *   node scripts/check-gitee-mirror.mjs                     # 以 GitHub latest release 为基准
 *   node scripts/check-gitee-mirror.mjs --tag v1.0.11
 *   node scripts/check-gitee-mirror.mjs --cdn-base https://cdn.example.com/releases/v1.0.11   # 按 CDN 版本目录校验（OPEN-12）
 *   node scripts/check-gitee-mirror.mjs --full              # 额外下载全文并复算 SHA-256（默认只探 1 字节）
 *   node scripts/check-gitee-mirror.mjs --json
 *
 * 它检查这些事，全部只读、不需要 token、不写任何文件：
 *   1. update.json 的 version == GitHub Release tag
 *   2. update.json 的 size / sha256 == GitHub Release 资产（exe 的 digest；缺失时回退 manifest.json）
 *   3. update.json 的下载地址归属正确（给了 --cdn-base 时要求 url 以它开头）
 *   4. 下载地址可达（HEAD，必要时 1 字节 Range，不落盘），大小与清单一致
 *   5. --full 时下载全文复算 SHA-256
 *
 * 退出码：
 *   0 = 一致
 *   1 = 不一致（会逐条打印哪一项对不上）
 *   2 = 无法判定（网络/接口失败，或拿不到基准信息）
 *
 * 由来：v1.0.10 / v1.0.11 发版后 CI 的 Gitee 镜像静默失败，而 run 仍显示 success，
 * 导致 update.json 停在 1.0.9、用户收不到更新提示。发版后跑一次本脚本即可发现。
 * OPEN-10 / OPEN-12：附件换成对象存储/CDN 后，用 --cdn-base 把第 3~5 项切到 CDN 地址校验；
 * 对象按版本分目录时，--cdn-base 传 `<CDN 根>/releases/<tag>`（脚本在后面拼 EXE_NAME）。
 */

import { createHash } from 'node:crypto';

const GH_API = 'https://api.github.com/repos/zhangtanze1359/Pineglow-Launcher';
// 匿名调 GitHub API 是 60 次/小时的额度，连续复验很容易撞 403（X-RateLimit-Remaining: 0）。
// 给了 token 就用（只加在 api.github.com 请求上），不给仍按匿名跑。
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
const githubAuth = GITHUB_TOKEN ? { Authorization: `Bearer ${GITHUB_TOKEN}` } : {};
const GITEE_REPO = 'https://gitee.com/ztz1359/pineglow-launcher';
const GITEE_UPDATE = `${GITEE_REPO}/raw/master/update.json`;
const EXE_NAME = 'Pineglow-Launcher-win-x64-single-file.exe';

const args = process.argv.slice(2);
const wantJson = args.includes('--json');
const fullDownload = args.includes('--full');
const tagArgIndex = args.indexOf('--tag');
const explicitTag = tagArgIndex >= 0 ? args[tagArgIndex + 1] : null;
const cdnArgIndex = args.indexOf('--cdn-base');
const cdnBase = cdnArgIndex >= 0 ? (args[cdnArgIndex + 1] || '').replace(/\/+$/, '') : '';

const checks = [];
function record(name, ok, detail) {
  checks.push({ name, ok, detail });
  if (!wantJson) console.log(`${ok ? '✔' : '✘'} ${name}：${detail}`);
}

async function fetchJson(url, { headers = {}, timeoutMs = 30000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const auth = url.startsWith('https://api.github.com') ? githubAuth : {};
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'pineglow-mirror-check', Accept: 'application/vnd.github+json', ...auth, ...headers },
      signal: controller.signal,
      redirect: 'follow',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchRelease() {
  const url = explicitTag ? `${GH_API}/releases/tags/${explicitTag}` : `${GH_API}/releases/latest`;
  return fetchJson(url);
}

/** 从 Release 资产里取 exe 的 size 与 sha256；digest 缺失时回退 manifest.json。 */
async function readExpected(release) {
  const tag = release.tag_name;
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const exe = assets.find((a) => a.name === EXE_NAME);
  if (!exe) throw new Error(`GitHub Release ${tag} 里没有 ${EXE_NAME}`);

  let sha256 = (exe.digest || '').replace(/^sha256:/i, '').toLowerCase();
  let size = exe.size;

  if (!sha256) {
    const manifestAsset = assets.find((a) => a.name === 'manifest.json');
    if (!manifestAsset) throw new Error('exe 没有 digest，且 Release 里没有 manifest.json');
    const manifest = await fetchJson(manifestAsset.browser_download_url);
    sha256 = String(manifest.sha256 || '').toLowerCase();
    size = Number(manifest.size ?? size);
  }

  return { tag, version: tag.replace(/^v/, ''), size: Number(size), sha256 };
}

function sizeFromContentRange(value) {
  const match = /bytes\s+\d+-\d+\/(\d+)/i.exec(value || '');
  return match ? Number(match[1]) : null;
}

/** 下载地址是否可达：先 HEAD，失败再试 1 字节 Range。不落盘。 */
async function probeAsset(url) {
  const common = { headers: { 'User-Agent': 'pineglow-mirror-check' }, redirect: 'follow' };
  try {
    const head = await fetch(url, { ...common, method: 'HEAD' });
    if (head.ok) {
      const size = Number(head.headers.get('content-length'));
      return { ok: true, status: head.status, size: Number.isFinite(size) ? size : null, url };
    }
    const ranged = await fetch(url, { ...common, headers: { ...common.headers, Range: 'bytes=0-0' } });
    const size = sizeFromContentRange(ranged.headers.get('content-range'));
    return { ok: ranged.status === 200 || ranged.status === 206, status: ranged.status, size, url };
  } catch (error) {
    return { ok: false, status: `请求失败：${error.message}`, size: null, url };
  }
}

async function downloadAndHash(url) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'pineglow-mirror-check' }, redirect: 'follow' });
    if (!res.ok) return { ok: false, detail: `HTTP ${res.status}` };
    const buffer = Buffer.from(await res.arrayBuffer());
    return { ok: true, size: buffer.length, sha256: createHash('sha256').update(buffer).digest('hex') };
  } catch (error) {
    return { ok: false, detail: `请求失败：${error.message}` };
  }
}

async function main() {
  let expected;
  try {
    expected = await readExpected(await fetchRelease());
  } catch (error) {
    console.error(`无法取得 GitHub 基准：${error.message}`);
    process.exit(2);
  }

  let manifest;
  try {
    manifest = await fetchJson(`${GITEE_UPDATE}?t=${Date.now()}`, { headers: { Accept: 'application/json' } });
  } catch (error) {
    console.error(`无法读取 Gitee update.json：${error.message}`);
    process.exit(2);
  }

  record('版本', String(manifest.version) === expected.version,
    `清单=${manifest.version ?? '(缺失)'} · GitHub=${expected.version}`);
  record('大小', Number(manifest.size) === expected.size,
    `清单=${manifest.size ?? '(缺失)'} · GitHub=${expected.size}`);
  record('SHA256', String(manifest.sha256 || '').toLowerCase() === expected.sha256,
    `清单=${manifest.sha256 ?? '(缺失)'} · GitHub=${expected.sha256}`);

  const manifestUrl = String(manifest.url || '');
  let assetUrl = manifestUrl || `${GITEE_REPO}/releases/download/${expected.tag}/${EXE_NAME}`;
  if (cdnBase) {
    record('下载地址走 CDN', manifestUrl.startsWith(cdnBase + '/'),
      `清单 url=${manifestUrl || '(缺失)'} · 期望前缀=${cdnBase}/`);
    assetUrl = `${cdnBase}/${EXE_NAME}`;
  }

  const probe = await probeAsset(assetUrl);
  record('附件可下载', probe.ok, `HTTP ${probe.status} · ${assetUrl}`);
  if (probe.size != null) {
    record('附件大小', probe.size === expected.size, `实际=${probe.size} · GitHub=${expected.size}`);
  }

  if (fullDownload && probe.ok) {
    const full = await downloadAndHash(assetUrl);
    if (!full.ok) {
      record('全文 SHA256', false, full.detail);
    } else {
      record('全文 SHA256', full.sha256 === expected.sha256 && full.size === expected.size,
        `${full.size} bytes · sha256=${full.sha256.slice(0, 16)}…`);
    }
  }

  const allOk = checks.every((c) => c.ok);
  if (wantJson) {
    console.log(JSON.stringify({ tag: expected.tag, ok: allOk, assetUrl, checks }, null, 2));
  } else {
    console.log(allOk
      ? `\nOK：更新源与 GitHub ${expected.tag} 一致。`
      : '\nFAIL：更新源与 GitHub Release 不一致；Gitee 清单可用 `node scripts/mirror-gitee.mjs ' + expected.tag + '` 补传，CDN 用 `node scripts/publish-cdn.mjs` 重传。');
  }
  process.exit(allOk ? 0 : 1);
}

main().catch((error) => {
  console.error(`自检失败：${error.stack || error.message}`);
  process.exit(2);
});
