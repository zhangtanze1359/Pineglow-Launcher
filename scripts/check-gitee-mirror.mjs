#!/usr/bin/env node
/**
 * 只读自检：Gitee 更新源是否与最新 GitHub Release 一致。
 *
 * 用法：
 *   node scripts/check-gitee-mirror.mjs            # 以 GitHub latest release 为基准
 *   node scripts/check-gitee-mirror.mjs --tag v1.0.11
 *   node scripts/check-gitee-mirror.mjs --json
 *
 * 它检查三件事，全部只读、不需要 token、不写任何文件：
 *   1. Gitee 仓库根 update.json 的 version == GitHub Release tag
 *   2. update.json 的 size / sha256 == GitHub Release 资产（exe 的 digest；缺失时回退 manifest.json）
 *   3. Gitee 上对应 tag 的 exe 链接可下载（发起 1 字节 Range 请求，不落盘）
 *
 * 退出码：
 *   0 = 一致
 *   1 = 不一致（会逐条打印哪一项对不上）
 *   2 = 无法判定（网络/接口失败，或拿不到基准信息）
 *
 * 由来：v1.0.10 / v1.0.11 发版后 CI 的 Gitee 镜像静默失败，而 run 仍显示 success，
 * 导致 update.json 停在 1.0.9、用户收不到更新提示。发版后跑一次本脚本即可发现。
 */

const GH_API = 'https://api.github.com/repos/zhangtanze1359/Pineglow-Launcher';
const GITEE_REPO = 'https://gitee.com/ztz1359/pineglow-launcher';
const GITEE_UPDATE = `${GITEE_REPO}/raw/master/update.json`;
const EXE_NAME = 'Pineglow-Launcher-win-x64-single-file.exe';

const args = process.argv.slice(2);
const wantJson = args.includes('--json');
const tagArgIndex = args.indexOf('--tag');
const explicitTag = tagArgIndex >= 0 ? args[tagArgIndex + 1] : null;

const checks = [];
function record(name, ok, detail) {
  checks.push({ name, ok, detail });
  if (!wantJson) console.log(`${ok ? '✔' : '✘'} ${name}：${detail}`);
}

async function fetchJson(url, { headers = {}, timeoutMs = 30000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'pineglow-mirror-check', Accept: 'application/vnd.github+json', ...headers },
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

/** Gitee 上的 exe 是否可下载：1 字节 Range，不落盘。 */
async function probeGiteeExe(tag) {
  const url = `${GITEE_REPO}/releases/download/${tag}/${EXE_NAME}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'pineglow-mirror-check', Range: 'bytes=0-0' },
      signal: controller.signal,
      redirect: 'follow',
    });
    return { ok: res.status === 200 || res.status === 206, status: res.status, url };
  } catch (error) {
    return { ok: false, status: `请求失败：${error.message}`, url };
  } finally {
    clearTimeout(timer);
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

  let gitee;
  try {
    gitee = await fetchJson(`${GITEE_UPDATE}?t=${Date.now()}`, { headers: { Accept: 'application/json' } });
  } catch (error) {
    console.error(`无法读取 Gitee update.json：${error.message}`);
    process.exit(2);
  }

  record('版本', String(gitee.version) === expected.version,
    `Gitee=${gitee.version ?? '(缺失)'} · GitHub=${expected.version}`);
  record('大小', Number(gitee.size) === expected.size,
    `Gitee=${gitee.size ?? '(缺失)'} · GitHub=${expected.size}`);
  record('SHA256', String(gitee.sha256 || '').toLowerCase() === expected.sha256,
    `Gitee=${gitee.sha256 ?? '(缺失)'} · GitHub=${expected.sha256}`);

  const probe = await probeGiteeExe(expected.tag);
  record('Gitee exe 可下载', probe.ok, `HTTP ${probe.status} · ${probe.url}`);

  const allOk = checks.every((c) => c.ok);
  if (wantJson) {
    console.log(JSON.stringify({ tag: expected.tag, ok: allOk, checks }, null, 2));
  } else {
    console.log(allOk
      ? `\nOK：Gitee 更新源与 GitHub ${expected.tag} 一致。`
      : '\nFAIL：Gitee 更新源与 GitHub Release 不一致；用 `node scripts/mirror-gitee.mjs ' + expected.tag + '` 补传。');
  }
  process.exit(allOk ? 0 : 1);
}

main().catch((error) => {
  console.error(`自检失败：${error.stack || error.message}`);
  process.exit(2);
});
