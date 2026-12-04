#!/usr/bin/env node
/*
 * 临时探针（不进入仓库）：针对 2026-12-02 改版后的导航结构做真机逐页渲染检查。
 * 新版侧栏只有 7 个顶层项；home / worlds / servers 是「实例工作台」的实例子页签。
 * 用法: node ui-probe-newui.cjs --app <EXE> --out <截图目录> --json <报告>
 */
'use strict';
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const args = { app: null, out: null, json: null };
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === '--app') args.app = process.argv[++i];
  else if (a === '--out') args.out = process.argv[++i];
  else if (a === '--json') args.json = process.argv[++i];
}
if (!args.app) { console.error('缺少 --app'); process.exit(2); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}
function req(port, p, token) {
  return new Promise((resolve) => {
    const headers = {};
    if (token) headers['X-Pineglow-Token'] = token;
    const r = http.request({ host: '127.0.0.1', port, method: 'GET', path: p, headers, timeout: 20000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    });
    r.on('timeout', () => r.destroy(new Error('timeout')));
    r.on('error', () => resolve({ status: 0, text: '' }));
    r.end();
  });
}
async function waitFor(fn, timeoutMs, intervalMs = 400) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    try { const v = await fn(); if (v) return v; } catch (e) { last = e; }
    await sleep(intervalMs);
  }
  throw new Error(`等待超时（${timeoutMs}ms）${last ? '：' + last.message : ''}`);
}
function connectCdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    let seq = 0;
    let opened = false;
    const timer = setTimeout(() => { if (!opened) { try { ws.close(); } catch { } reject(new Error('CDP 连接超时')); } }, 15000);
    const rejectAll = (reason) => { for (const [id, e] of pending) { try { e.rej(new Error(`${reason} (id=${id})`)); } catch { } } pending.clear(); };
    ws.addEventListener('open', () => {
      opened = true; clearTimeout(timer);
      resolve({
        send(method, params = {}) {
          const id = ++seq;
          return new Promise((res, rej) => {
            pending.set(id, { res, rej });
            try { ws.send(JSON.stringify({ id, method, params })); } catch (e) { pending.delete(id); rej(e); }
          });
        },
        close() { try { ws.close(); } catch { } }
      });
    });
    ws.addEventListener('error', () => { if (!opened) { clearTimeout(timer); rejectAll('CDP 连接失败'); reject(new Error('CDP 连接失败')); } });
    ws.addEventListener('close', () => { clearTimeout(timer); rejectAll('CDP 已关闭'); if (!opened) reject(new Error('CDP 建立前关闭')); });
    ws.addEventListener('message', (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (!msg || msg.id == null) return;
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.error) entry.rej(new Error(msg.error.message || 'CDP error')); else entry.res(msg.result);
    });
  });
}

const TOP_VIEWS = ['installations', 'content', 'playtime', 'skins', 'news', 'downloads', 'settings'];
const SUB_VIEWS = ['home', 'worlds', 'servers'];

async function main() {
  const exe = path.resolve(args.app);
  const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), '松光 UI探针 '));
  const shotsDir = path.resolve(args.out || path.join(workRoot, 'shots'));
  fs.mkdirSync(shotsDir, { recursive: true });
  const appName = path.basename(exe);
  fs.copyFileSync(exe, path.join(workRoot, appName));
  fs.writeFileSync(path.join(workRoot, 'portable.flag'), 'portable');
  const apiPort = await freePort();
  const debugPort = await freePort();
  const child = spawn(path.join(workRoot, appName), [], {
    cwd: workRoot,
    stdio: 'ignore',
    env: Object.assign({}, process.env, {
      PINEGLOW_API_PORT: String(apiPort),
      PINEGLOW_WEBVIEW_DEBUG: String(debugPort),
      DOTNET_BUNDLE_EXTRACT_BASE_DIR: path.join(workRoot, 'extract'),
    }),
  });
  const report = { app: exe, apiPort, debugPort, views: {}, problems: [], consoleErrors: [], exceptions: [], screenshots: [] };
  let cdp = null;
  try {
    await waitFor(async () => { const r = await req(apiPort, '/api/health'); return r.status === 200 && r.text.includes('"ok":true'); }, 90000);
    const html = (await req(apiPort, '/')).text;
    const token = /name="pineglow-session-token"\s+content="([0-9A-Fa-f]+)"/.exec(html);
    report.sessionTokenPresent = !!token;
    const target = await waitFor(async () => {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      const list = await res.json();
      return list.find((t) => t.type === 'page' && typeof t.webSocketDebuggerUrl === 'string');
    }, 45000, 1000);
    report.cdpTargetUrl = target.url;
    cdp = await connectCdp(target.webSocketDebuggerUrl);
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Log.enable').catch(() => {});
    cdp.send('Runtime.evaluate', { expression: '1' }).catch(() => {});
    // 收集异常 / console.error（通过 CDP 事件需要 message 监听，这里改用页面内钩子更简单）
    await cdp.send('Runtime.evaluate', {
      expression: `(() => { window.__probe = window.__probe || {errors: []}; window.addEventListener('error', e => window.__probe.errors.push('error: ' + e.message)); window.addEventListener('unhandledrejection', e => window.__probe.errors.push('rejection: ' + (e.reason && e.reason.message || e.reason))); return true; })()`,
      returnByValue: true,
    });
    const evaluate = async (expression) => {
      const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r && r.exceptionDetails) throw new Error('页面内求值异常: ' + (r.exceptionDetails.text || ''));
      return r && r.result ? r.result.value : undefined;
    };
    const navReady = await evaluate(`!!document.querySelector('.nav-item[data-nav="installations"]')`);
    report.navReady = navReady;
    if (!navReady) throw new Error('侧栏未渲染出 nav-item[data-nav="installations"]');
    await sleep(1500);

    async function shot(name) {
      const r = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      const p = path.join(shotsDir, `${name}.png`);
      fs.writeFileSync(p, Buffer.from(r.data, 'base64'));
      report.screenshots.push(p);
    }
    async function probeView(id) {
      return await evaluate(`(() => {
        const el = document.getElementById('view-${id}');
        if (!el) return { exists: false };
        const style = getComputedStyle(el);
        const text = (el.innerText || '').replace(/\\s+/g, ' ').trim();
        return {
          exists: true,
          hidden: el.hidden || style.display === 'none' || style.visibility === 'hidden',
          textLen: text.length,
          sample: text.slice(0, 160),
          htmlLen: el.innerHTML.length
        };
      })()`);
    }
    async function clickNav(id) {
      return await evaluate(`(() => { const b = document.querySelector('.nav-item[data-nav="${id}"]'); if (!b) return false; b.click(); return true; })()`);
    }
    async function clickSubtab(id) {
      return await evaluate(`(() => { const b = document.querySelector('[data-subtab="${id}"]'); if (!b) return false; b.click(); return true; })()`);
    }

    for (const view of TOP_VIEWS) {
      const ok = await clickNav(view);
      if (!ok) { report.views[view] = { ok: false, reason: '找不到导航按钮' }; report.problems.push(`${view}: 找不到导航按钮`); continue; }
      let state = null;
      try {
        await waitFor(async () => {
          const active = await evaluate(`(document.querySelector('.nav-item.active') && document.querySelector('.nav-item.active').dataset.nav) || null`);
          const p = await probeView(view);
          state = { active, ...p };
          return active === view && p.exists && !p.hidden;
        }, 20000);
      } catch (e) { state = { ...state, error: String(e.message) }; }
      const pass = !!state && state.active === view && state.exists && !state.hidden;
      report.views[view] = { ok: pass, ...state };
      if (!pass) report.problems.push(`${view}: ${JSON.stringify(state).slice(0, 240)}`);
      await shot(`top-${view}`);
      await sleep(300);
    }

    for (const view of SUB_VIEWS) {
      const ok = await clickNav('installations');
      if (!ok) { report.views[view] = { ok: false, reason: '找不到实例工作台导航' }; report.problems.push(`${view}: 找不到实例工作台导航`); continue; }
      await sleep(500);
      const clicked = await clickSubtab(view);
      if (!clicked) { report.views[view] = { ok: false, reason: '找不到子页签' }; report.problems.push(`${view}: 找不到子页签`); continue; }
      let state = null;
      try {
        await waitFor(async () => {
          const p = await probeView(view);
          const active = await evaluate(`(() => { const b = document.querySelector('#view-${view} [data-subtab="${view}"]'); return !!(b && b.classList.contains('active')); })()`);
          state = { active, ...p };
          return active && p.exists && !p.hidden;
        }, 20000);
      } catch (e) { state = { ...state, error: String(e.message) }; }
      const pass = !!state && state.active && state.exists && !state.hidden;
      report.views[view] = { ok: pass, via: 'installations > subtab', ...state };
      if (!pass) report.problems.push(`${view}: ${JSON.stringify(state).slice(0, 240)}`);
      await shot(`sub-${view}`);
      await sleep(300);
    }

    report.pageErrors = await evaluate(`(window.__probe && window.__probe.errors) || []`);
    const health = await req(apiPort, '/api/health');
    report.healthAfter = health.status === 200 && health.text.includes('"ok":true');
  } catch (e) {
    report.problems.push('执行失败: ' + (e && e.message ? e.message : String(e)));
  } finally {
    if (cdp) { try { cdp.close(); } catch { } }
    try { child.kill(); } catch { }
  }
  const views = Object.entries(report.views);
  report.summary = {
    checked: views.length,
    ok: views.filter(([, v]) => v.ok).length,
    failed: views.filter(([, v]) => !v.ok).map(([k]) => k),
  };
  report.verdict = report.problems.length === 0 && report.summary.failed.length === 0 ? 'PASS' : 'FAIL';
  if (args.json) { fs.mkdirSync(path.dirname(path.resolve(args.json)), { recursive: true }); fs.writeFileSync(path.resolve(args.json), JSON.stringify(report, null, 2), 'utf8'); }
  console.log(`UI-PROBE RESULT=${report.verdict} views=${report.summary.ok}/${report.summary.checked}`);
  for (const p of report.problems) console.log('  - ' + p);
  process.exit(report.verdict === 'PASS' ? 0 : 1);
}
main().catch((e) => { console.error(e && e.stack || e); process.exit(1); });
