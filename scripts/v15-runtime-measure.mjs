#!/usr/bin/env node
// T-106 运行时基线测量（零依赖，Node >= 22，内置 WebSocket 直连 CDP）。
// 方法：本地 mock 静态服务 + 本机 Edge headless，每轮全新浏览器进程/用户目录；固定视口 1280x820 @ DPR 1。
// 覆盖：体积（资源字节/请求）、节点（DOM/样式规则/玻璃/动画）、耗时（DCL/FCP/load/TaskDuration/长任务/视图切换）、
//       错误（console.error/未捕获异常/未处理 rejection/失败请求/HTTP>=400）、可访问性（DOM 静态审计）。
// 只读 ui/ 与 index.html；不改业务代码。用法：
//   node measure.mjs --root <repo-root> --runs 7 --out <json> --summary <txt> [--profile-base <dir>]
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';

function parseArgs(argv) {
  const out = {
    root: process.cwd(), runs: 7, out: null, summary: null, profileBase: null,
    coldWaitMs: 2500, viewWaitMs: 2000, pollMs: 100, viewPollMs: 5,
    edge: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    viewOrder: 'skins,downloads,content,playtime,settings,installations',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--root') out.root = path.resolve(next());
    else if (a === '--runs') out.runs = Number(next());
    else if (a === '--out') out.out = path.resolve(next());
    else if (a === '--summary') out.summary = path.resolve(next());
    else if (a === '--profile-base') out.profileBase = path.resolve(next());
    else if (a === '--cold-wait-ms') out.coldWaitMs = Number(next());
    else if (a === '--view-wait-ms') out.viewWaitMs = Number(next());
    else if (a === '--view-poll-ms') out.viewPollMs = Number(next());
    else if (a === '--edge') out.edge = next();
    else if (a === '--view-order') out.viewOrder = next();
    else if (a === '--help' || a === '-h') { console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(0, 10).join('\n')); process.exit(0); }
    else throw new Error('未知参数: ' + a);
  }
  if (!Number.isInteger(out.runs) || out.runs < 1) throw new Error('--runs 必须是正整数');
  return out;
}

const args = parseArgs(process.argv.slice(2));
const ROOT = args.root;
const UI_ROOT = path.join(ROOT, 'ui');
const VIEW_ORDER = args.viewOrder.split(',').map(s => s.trim()).filter(Boolean);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const freePort = () => new Promise(r => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const round = (v, d = 2) => (typeof v === 'number' && Number.isFinite(v) ? Number(v.toFixed(d)) : v);

/* ------------------------------ mock API（与 T-109 probe 同源并补齐空数组字段） ------------------------------ */
function mockApi(url) {
  const p = new URL(url, 'http://x').pathname;
  const json = (v) => JSON.stringify(v);
  if (p === '/api/health') return json({ ok: true });
  if (p === '/api/state') return json({
    config: { appVersion: '1.4.0', gameDirectory: 'C:/mock', javaPath: '', playerName: 'Probe', selectedVersion: '1.20.1', maxMemoryMb: 4096, useAutoMemory: false, windowWidth: 1280, windowHeight: 720, accountMode: 'offline', selectedInstanceId: 'i1' },
    instances: [
      { id: 'i1', name: '探针实例', version: '1.20.1', loader: 'fabric', modsCount: 12, lastPlayed: '刚刚' },
      { id: 'i2', name: '第二个实例', version: '1.21.1', loader: 'forge', modsCount: 3, lastPlayed: '昨天' },
    ],
    accounts: [],
    java: [],
  });
  if (p === '/api/accounts') return json({ accounts: [] });
  if (p === '/api/stats') return json({ totalPlaySeconds: 98765, totalPlayCount: 42, totalSessions: 0, sessions: [], daily: [] });
  if (p === '/api/news') return json({ items: [{ id: 'n1', title: '探针新闻', category: 'news', date: '2026-12-15', text: '内容', linkOk: false }], meta: { state: 'ready', source: 'mock' } });
  if (p === '/api/downloads') return json({ tasks: [], items: [] });
  if (p === '/api/theme/profiles') return json({ profiles: [], selectedId: '', ignoredCorruptCount: 0 });
  if (p === '/api/update/status') return json({ state: 'idle', currentVersion: '1.4.0', enabled: false });
  if (p === '/api/versions') return json({ local: [], versions: [] });
  if (p === '/api/versions/remote') return json({ versions: [] });
  if (p === '/api/loaders') return json({ loaders: [] });
  if (p === '/api/loaders/availability') return json({ minecraftVersion: '', loaders: [], source: 'mock', checkedAt: new Date().toISOString() });
  if (p === '/api/servers') return json({ servers: [] });
  if (p === '/api/worlds') return json({ worlds: [] });
  if (p === '/api/instances') return json({ instances: [], selectedInstanceId: 'i1' });
  if (p === '/api/instances/i1/mods') return json({ mods: [] });
  if (p === '/api/java') return json({ installations: [] });
  if (p === '/api/content/tasks') return json({ tasks: [] });
  if (p === '/api/sources') return json({ selected: 'official', sources: [] });
  if (p === '/api/storage') return json({ instances: 0, cache: 0, logs: 0, cacheDirectory: 'C:/mock/cache', logDirectory: 'C:/mock/logs' });
  if (p === '/api/game-status') return json({ exits: [], lastGameExit: null, lastAutoBackup: null });
  if (p === '/api/onboarding/scan') return json({ defaultDirectory: '', candidates: [] });
  if (p === '/api/theme/assets') return json({ assets: [] });
  return json({});
}

/* ------------------------------ 本地静态服务 + 请求日志 ------------------------------ */
let requestLog = [];
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
const PROFILE_BASE = args.profileBase || os.tmpdir();
fs.mkdirSync(PROFILE_BASE, { recursive: true });
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  requestLog.push({ method: req.method, path: url.pathname, query: url.search || '' });
  if (url.pathname.startsWith('/api/')) {
    const body = mockApi(req.url);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    res.end(body);
    return;
  }
  const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
  const full = path.resolve(UI_ROOT, rel);
  if (!full.startsWith(path.resolve(UI_ROOT) + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('not found');
    return;
  }
  const buf = fs.readFileSync(full);
  const type = MIME[path.extname(full).toLowerCase()] || 'application/octet-stream';
  const out = path.basename(full) === 'index.html'
    ? Buffer.from(buf.toString('utf8').replace('__PINEGLOW_SESSION_TOKEN__', 't106-token'), 'utf8')
    : buf;
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': out.length, 'Cache-Control': 'no-store' });
  res.end(out);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;

/* ------------------------------ CDP 客户端 ------------------------------ */
class CDP {
  constructor(wsUrl) { this.wsUrl = wsUrl; this.id = 1; this.pending = new Map(); this.handlers = new Map(); }
  async connect() {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      const t = setTimeout(() => reject(new Error('CDP connect timeout')), 15000);
      ws.addEventListener('open', () => { clearTimeout(t); resolve(); });
      ws.addEventListener('error', e => { clearTimeout(t); reject(e); });
      ws.addEventListener('message', ev => {
        const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data));
        if (msg.id && this.pending.has(msg.id)) {
          const p = this.pending.get(msg.id); this.pending.delete(msg.id);
          msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result || {});
        } else if (msg.method) {
          for (const fn of this.handlers.get(msg.method) || []) { try { fn(msg.params || {}); } catch { /* 观测回调不阻塞 */ } }
        }
      });
    });
  }
  send(method, params = {}) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 30000);
      this.pending.set(id, { resolve: v => { clearTimeout(timer); resolve(v); }, reject: e => { clearTimeout(timer); reject(e); } });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(method, fn) { (this.handlers.get(method) || this.handlers.set(method, []).get(method)).push(fn); }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

/* ------------------------------ 页面内注入：性能观测 + 错误采集 ------------------------------ */
const INIT_SCRIPT = `(() => {
  if (window.__pgT106) return;
  const b = window.__pgT106 = { longtasks: [], paints: [], pageErrors: [], rejections: [], consoleErrors: [], observerError: null };
  try {
    const lt = new PerformanceObserver(list => { for (const e of list.getEntries()) b.longtasks.push({ start: Math.round(e.startTime), dur: Number(e.duration.toFixed(1)), name: e.name }); });
    lt.observe({ type: 'longtask', buffered: true });
    const pt = new PerformanceObserver(list => { for (const e of list.getEntries()) b.paints.push({ name: e.name, start: Number(e.startTime.toFixed(1)) }); });
    pt.observe({ type: 'paint', buffered: true });
  } catch (e) { b.observerError = String(e); }
  window.addEventListener('error', ev => {
    b.pageErrors.push({ message: String(ev.message || '').slice(0, 300), source: String(ev.filename || ''), line: ev.lineno || 0, col: ev.colno || 0 });
  }, true);
  window.addEventListener('unhandledrejection', ev => {
    const r = ev.reason;
    b.rejections.push({ reason: String((r && (r.stack || r.message)) || r || '').slice(0, 400) });
  });
  const origErr = console.error.bind(console);
  console.error = (...a) => {
    try {
      b.consoleErrors.push(a.map(x => {
        if (typeof x === 'string') return x;
        if (x && x.stack) return String(x.stack);
        try { return JSON.stringify(x); } catch (e) { return String(x); }
      }).join(' ').slice(0, 400));
    } catch (e) { /* ignore */ }
    return origErr(...a);
  };
})();`;

/* 页面内导出函数：冷启采集、a11y 审计、最终 DOM */
const COLLECT_EXPR = `(() => {
  const R = performance.getEntriesByType('resource');
  const resources = R.map(e => {
    let p = '';
    try { p = new URL(e.name).pathname; } catch (err) { p = String(e.name); }
    return { path: p, initiator: e.initiatorType, encoded: e.encodedBodySize, decoded: e.decodedBodySize, transfer: e.transferSize, duration: Number(e.duration.toFixed(1)), start: Math.round(e.startTime) };
  });
  const timing = performance.getEntriesByType('navigation')[0] || {};
  const paint = {};
  for (const p of performance.getEntriesByType('paint')) paint[p.name] = Number(p.startTime.toFixed(1));
  const all = [...document.querySelectorAll('*')];
  const styleRules = [...document.styleSheets].reduce((n, s) => { try { return n + s.cssRules.length; } catch (e) { return n; } }, 0);
  const backdropNodes = all.filter(e => /blur/.test(getComputedStyle(e).backdropFilter || '')).length;
  const animatedInfinite = all.filter(e => { const s = getComputedStyle(e); return s.animationName && s.animationName !== 'none' && s.animationIterationCount === 'infinite'; }).length;
  const skeletonNodes = document.querySelectorAll('.news-skeleton-card,.loading-state').length;
  const perf = window.__pgT106 || { longtasks: [], paints: [], pageErrors: [], rejections: [], consoleErrors: [], observerError: 'missing' };
  return {
    timing: {
      dclMs: Math.round(timing.domContentLoadedEventEnd || 0),
      loadMs: Math.round(timing.loadEventEnd || 0),
      responseEndMs: Math.round(timing.responseEnd || 0),
      domInteractiveMs: Math.round(timing.domInteractive || 0),
      fcpMs: paint['first-contentful-paint'] ?? null,
      fpMs: paint['first-paint'] ?? null,
    },
    resources,
    dom: {
      elements: all.length,
      styleRules,
      backdropNodes,
      animatedInfinite,
      skeletonNodes,
      canvasCount: document.querySelectorAll('canvas').length,
      bodyTextLen: document.body ? document.body.innerText.length : -1,
      views: [...document.querySelectorAll('.view')].map(v => ({ id: v.id, len: v.innerHTML.length, hidden: !!v.hidden })),
    },
    perf: {
      longtasks: perf.longtasks,
      paints: perf.paints,
      pageErrors: perf.pageErrors,
      rejections: perf.rejections,
      consoleErrors: perf.consoleErrors,
      observerError: perf.observerError || null,
    },
    navState: {
      active: [...document.querySelectorAll('.nav-item.active')].map(e => e.dataset.nav || ''),
      ariaCurrent: [...document.querySelectorAll('.nav-item[aria-current]')].map(e => e.dataset.nav || ''),
    },
  };
})()`;

const A11Y_EXPR = `(() => {
  const visible = el => { const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
  const text = el => String(el.textContent || '').replace(/\\s+/g, ' ').trim();
  const accName = el => {
    const lb = el.getAttribute('aria-labelledby');
    const byId = lb ? lb.split(/\\s+/).map(id => { const n = document.getElementById(id); return n ? text(n) : ''; }).join(' ').trim() : '';
    return String(el.getAttribute('aria-label') || byId || el.getAttribute('title') || (el.tagName === 'INPUT' ? '' : text(el)) || el.getAttribute('alt') || '').trim();
  };
  const interactiveSel = 'button,a[href],input:not([type="hidden"]),select,textarea,[role="button"],[role="tab"],[role="menuitem"],[tabindex]:not([tabindex="-1"])';
  const interactive = [...document.querySelectorAll(interactiveSel)].filter(visible);
  const unnamedInteractive = interactive.filter(el => !accName(el)).map(el => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : ''));
  const fields = [...document.querySelectorAll('input:not([type="hidden"]),select,textarea')].filter(visible);
  const fieldLabeled = el => !!(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title') || (el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]')) || el.closest('label'));
  const unlabeledFields = fields.filter(el => !fieldLabeled(el)).map(el => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.name ? '[name=' + el.name + ']' : ''));
  const imgs = [...document.querySelectorAll('img')];
  const imgNoAlt = imgs.filter(i => !i.hasAttribute('alt')).length;
  const all = [...document.querySelectorAll('*')];
  const ids = [...document.querySelectorAll('[id]')].map(e => e.id);
  const dupIds = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  const landmarks = {
    header: document.querySelectorAll('header,[role="banner"]').length,
    nav: document.querySelectorAll('nav,[role="navigation"]').length,
    main: document.querySelectorAll('main,[role="main"]').length,
    aside: document.querySelectorAll('aside,[role="complementary"]').length,
    footer: document.querySelectorAll('footer,[role="contentinfo"]').length,
  };
  const headings = {};
  for (const h of document.querySelectorAll('h1,h2,h3,h4,h5,h6')) headings[h.tagName.toLowerCase()] = (headings[h.tagName.toLowerCase()] || 0) + 1;
  const active = [...document.querySelectorAll('.nav-item.active')].map(e => e.dataset.nav || '').sort();
  const aria = [...document.querySelectorAll('.nav-item[aria-current]')].map(e => e.dataset.nav || '').sort();
  const hiddenFocusable = interactive.filter(el => el.closest('[hidden]')).length;
  return {
    interactiveVisible: interactive.length,
    unnamedInteractiveCount: unnamedInteractive.length,
    unnamedInteractive: unnamedInteractive.slice(0, 15),
    fieldsVisible: fields.length,
    unlabeledFieldsCount: unlabeledFields.length,
    unlabeledFields: unlabeledFields.slice(0, 15),
    imgCount: imgs.length,
    imgNoAltCount: imgNoAlt,
    totalIds: ids.length,
    duplicateIds: dupIds,
    htmlLang: document.documentElement.getAttribute('lang'),
    landmarks,
    headings,
    navActive: active,
    navAriaCurrent: aria,
    navActiveAriaMismatch: JSON.stringify(active) !== JSON.stringify(aria),
    ariaLiveRegions: document.querySelectorAll('[aria-live],[role="status"],[role="alert"]').length,
    elementsTotal: all.length,
  };
})()`;

const FINAL_EXPR = `(() => {
  const all = [...document.querySelectorAll('*')];
  const styleRules = [...document.styleSheets].reduce((n, s) => { try { return n + s.cssRules.length; } catch (e) { return n; } }, 0);
  return {
    elements: all.length,
    styleRules,
    backdropNodes: all.filter(e => /blur/.test(getComputedStyle(e).backdropFilter || '')).length,
    animatedInfinite: all.filter(e => { const s = getComputedStyle(e); return s.animationName && s.animationName !== 'none' && s.animationIterationCount === 'infinite'; }).length,
    canvasCount: document.querySelectorAll('canvas').length,
    views: [...document.querySelectorAll('.view')].map(v => ({ id: v.id, len: v.innerHTML.length, hidden: !!v.hidden })),
    bodyTextLen: document.body ? document.body.innerText.length : -1,
  };
})()`;

/* ------------------------------ 环境采集 ------------------------------ */
function readEdgeVersion(exe) {
  try {
    const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Item '${exe.replace(/'/g, "''")}').VersionInfo.ProductVersion`], { encoding: 'utf8', timeout: 10000 });
    return (r.stdout || '').trim() || 'unknown';
  } catch { return 'unknown'; }
}
function gitInfo(root) {
  try {
    const head = spawnSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
    const status = spawnSync('git', ['-C', root, 'status', '--porcelain', '--', 'ui', 'dev', 'scripts', '.github'], { encoding: 'utf8' }).stdout.trim();
    return { head, dirtyPathsInScope: status ? status.split(/\r?\n/) : [] };
  } catch { return { head: 'unknown', dirtyPathsInScope: ['git-unavailable'] }; }
}

/* ------------------------------ 单轮测量 ------------------------------ */
async function runOnce(runIndex, env) {
  const debugPort = await freePort();
  const profile = fs.mkdtempSync(path.join(env.profileBase, `pg-t106-${process.pid}-${runIndex}-`));
  const browserErr = { text: '' };
  const browser = spawn(args.edge, [
    `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-extensions',
    '--remote-allow-origins=*', '--hide-scrollbars', '--window-size=1280,820',
    '--disable-background-networking', '--disable-sync', '--mute-audio', '--headless=new', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  browser.stderr.on('data', d => { browserErr.text += String(d); if (browserErr.text.length > 8000) browserErr.text = browserErr.text.slice(-8000); });

  let cdp = null;
  const cdpErrors = [];
  let resetErrIdx = 0;
  const pushErr = (kind, detail) => cdpErrors.push({ kind, detail });

  try {
    const getJson = async (url) => (await fetch(url, { signal: AbortSignal.timeout(2000) })).json();
    let target = null;
    for (let i = 0; i < 120; i++) {
      try {
        const list = await getJson(`http://127.0.0.1:${debugPort}/json/list`);
        target = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
        if (target) break;
      } catch { /* 等待浏览器就绪 */ }
      await sleep(150);
    }
    if (!target) throw new Error('CDP 未就绪: ' + browserErr.text.slice(-400));

    cdp = new CDP(target.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Log.enable');
    await cdp.send('Performance.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 820, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: INIT_SCRIPT });

    const reqUrlByRequestId = new Map();
    cdp.on('Runtime.exceptionThrown', p => {
      const d = p.exceptionDetails || {};
      pushErr('exception', String((d.exception && (d.exception.description || d.exception.value)) || d.text || '').slice(0, 400));
    });
    cdp.on('Runtime.consoleAPICalled', p => {
      if (p.type === 'error' || p.type === 'assert') {
        const text = (p.args || []).map(a => a.value !== undefined ? String(a.value) : (a.description || a.type || '')).join(' ');
        pushErr('console.' + p.type, text.slice(0, 400));
      }
    });
    cdp.on('Log.entryAdded', p => {
      const e = p.entry || {};
      if (e.level === 'error') pushErr('log.error', String(e.text || '').slice(0, 400));
    });
    cdp.on('Network.requestWillBeSent', p => { if (p.requestId && p.request && p.request.url) reqUrlByRequestId.set(p.requestId, p.request.url); });
    cdp.on('Network.loadingFailed', p => {
      pushErr('network.loadingFailed', (p.errorText || 'failed') + ' ' + (reqUrlByRequestId.get(p.requestId) || p.requestId));
    });
    cdp.on('Network.responseReceived', p => {
      const r = p.response || {};
      if (typeof r.status === 'number' && r.status >= 400) pushErr('http.' + r.status, String(r.url || ''));
    });

    const evalJs = async (expression) => {
      const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error('eval failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
      return r.result?.value;
    };
    const getCdpMetrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
    const waitComplete = async (timeoutMs = 20000) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        try { if (await evalJs('document.readyState') === 'complete') return true; } catch { /* navigation in flight */ }
        await sleep(args.pollMs);
      }
      throw new Error('等待 document.readyState=complete 超时');
    };
    const snapshotCdpErrors = () => { resetErrIdx = cdpErrors.length; };
    const takeCdpErrors = () => cdpErrors.slice(resetErrIdx).map(e => ({ ...e }));

    /* ---- 阶段 1：冷启首屏（全新进程 + 全新用户目录） ---- */
    resetErrIdx = cdpErrors.length;
    requestLog = [];
    const nav1 = await cdp.send('Page.navigate', { url: BASE + '/' });
    if (nav1.errorText) throw new Error('Page.navigate 失败: ' + nav1.errorText);
    await waitComplete();
    await sleep(args.coldWaitMs);
    const cdpMetrics = await getCdpMetrics();
    const collect1 = await evalJs(COLLECT_EXPR);
    const a11yCold = await evalJs(A11Y_EXPR);
    const coldCdpErrors = takeCdpErrors();
    const coldServerLog = requestLog.slice();
    const userAgent = await evalJs('navigator.userAgent');

    /* ---- 阶段 2：重载后固定顺序视图切换（与 T-109 同顺序） ---- */
    requestLog = [];
    const nav2 = await cdp.send('Page.navigate', { url: BASE + '/' });
    if (nav2.errorText) throw new Error('Page.navigate(view) 失败: ' + nav2.errorText);
    await waitComplete();
    await sleep(args.viewWaitMs);
    const preViewCdpErrIdx = cdpErrors.length;
    const preViewPerf = await evalJs(`(() => { const b = window.__pgT106 || {}; return { pageErrors: (b.pageErrors || []).length, rejections: (b.rejections || []).length, consoleErrors: (b.consoleErrors || []).length }; })()`);
    const preViewReqCount = requestLog.length;
    const viewResults = [];
    for (const nav of VIEW_ORDER) {
      const r = await evalJs(`(async () => {
        const t0 = performance.now();
        const btn = document.querySelector('.nav-item[data-nav="${nav}"]');
        if (!btn) return { error: 'missing nav button', ms: null, len: -1, hidden: null, nodes: null };
        btn.click();
        const view = document.getElementById('view-${nav}');
        for (let i = 0; i < 400; i++) {
          if (view && !view.hidden && view.innerHTML.length > 20) break;
          await new Promise(r => setTimeout(r, ${args.viewPollMs}));
        }
        await new Promise(r => requestAnimationFrame(r));
        return { ms: Number((performance.now() - t0).toFixed(1)), len: view ? view.innerHTML.length : -1, hidden: view ? !!view.hidden : null, nodes: document.getElementsByTagName('*').length };
      })()`);
      viewResults.push({ nav, ...r });
    }
    const finalDom = await evalJs(FINAL_EXPR);
    const a11yAfterViews = await evalJs(A11Y_EXPR);
    const afterPerf = await evalJs(`(() => { const b = window.__pgT106 || {}; return { longtasks: b.longtasks || [], paints: b.paints || [], pageErrors: b.pageErrors || [], rejections: b.rejections || [], consoleErrors: b.consoleErrors || [] }; })()`);
    const viewCdpErrors = cdpErrors.slice(preViewCdpErrIdx).map(e => ({ ...e }));
    const viewPerfDelta = {
      pageErrors: afterPerf.pageErrors.slice(preViewPerf.pageErrors),
      rejections: afterPerf.rejections.slice(preViewPerf.rejections),
      consoleErrors: afterPerf.consoleErrors.slice(preViewPerf.consoleErrors),
    };
    const viewRequestLog = requestLog.slice(preViewReqCount);

    await sleep(100);
    try { await cdp.send('Browser.close'); } catch { /* fallback kill below */ }
    cdp.close();
    cdp = null;
    const exited = await new Promise(resolve => {
      if (browser.exitCode !== null) return resolve(true);
      const t = setTimeout(() => resolve(false), 4000);
      browser.once('exit', () => { clearTimeout(t); resolve(true); });
    });
    if (!exited) { try { browser.kill(); } catch { /* ignore */ } await sleep(800); }
    let profileCleaned = false;
    for (let i = 0; i < 15 && !profileCleaned; i++) {
      try { fs.rmSync(profile, { recursive: true, force: true }); profileCleaned = !fs.existsSync(profile); } catch { /* Edge 子进程稍后释放句柄 */ }
      if (!profileCleaned) await sleep(250);
    }

    /* ---- 聚合本轮的派生指标 ---- */
    const resources = collect1.resources;
    const byInit = {};
    for (const r of resources) { byInit[r.initiator] = byInit[r.initiator] || { entries: 0, encoded: 0, transfer: 0, paths: new Set() }; byInit[r.initiator].entries++; byInit[r.initiator].encoded += r.encoded; byInit[r.initiator].transfer += r.transfer; byInit[r.initiator].paths.add(r.path); }
    const scriptPaths = [...(byInit.script?.paths || [])];
    const scriptResourceBytes = resources.filter(r => r.initiator === 'script' && r.encoded > 0).reduce((n, r) => n + r.encoded, 0);
    const scriptNonZeroDistinct = new Set(resources.filter(r => r.initiator === 'script' && r.encoded > 0).map(r => r.path)).size;
    const scriptZeroRecords = resources.filter(r => r.initiator === 'script' && r.encoded === 0).length;
    const threeResourceBytes = resources.filter(r => /three\.min\.js|skin3d-core\.js|skin3d\.js/.test(r.path)).reduce((n, r) => n + r.encoded, 0);
    const serverCounts = {};
    for (const r of coldServerLog) serverCounts[r.path] = (serverCounts[r.path] || 0) + 1;
    const duplicates = Object.fromEntries(Object.entries(serverCounts).filter(([, n]) => n > 1));
    const longtasks = collect1.perf.longtasks || [];
    const cdpPick = {};
    for (const k of ['TaskDuration', 'ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration', 'JSHeapUsedSize', 'Nodes', 'Documents', 'Frames']) cdpPick[k] = cdpMetrics[k];

    return {
      run: runIndex,
      userAgent,
      cold: {
        timing: collect1.timing,
        longtasks: { count: longtasks.length, totalMs: round(longtasks.reduce((n, x) => n + x.dur, 0), 1), maxMs: round(longtasks.reduce((m, x) => Math.max(m, x.dur), 0), 1), entries: longtasks },
        cdpMetrics: cdpPick,
        dom: collect1.dom,
        navState: collect1.navState,
        volume: {
          resourceEntries: resources.length,
          totalEncodedBytes: resources.reduce((n, r) => n + r.encoded, 0),
          totalTransferBytes: resources.reduce((n, r) => n + r.transfer, 0),
          byInitiator: Object.fromEntries(Object.entries(byInit).map(([k, v]) => [k, { entries: v.entries, encoded: v.encoded, transfer: v.transfer, distinctPaths: v.paths.size }])),
          scriptResourceBytes,
          scriptNonZeroDistinct,
          scriptZeroRecords,
          threeResourceBytes,
          fetchEntries: resources.filter(r => r.initiator === 'fetch').length,
          fetchBytes: resources.filter(r => r.initiator === 'fetch').reduce((n, r) => n + r.encoded, 0),
          serverRequestCount: coldServerLog.length,
          serverDuplicates: duplicates,
          serverCountsByPath: serverCounts,
          coldServerLog,
        },
        errors: {
          pageErrors: collect1.perf.pageErrors,
          rejections: collect1.perf.rejections,
          consoleErrors: collect1.perf.consoleErrors,
          cdpErrors: coldCdpErrors,
        },
        a11y: a11yCold,
        resources,
      },
      viewSwitch: {
        views: viewResults,
        finalDom,
        a11y: a11yAfterViews,
        errors: { ...viewPerfDelta, cdpErrors: viewCdpErrors },
        requestCountDuringClicks: viewRequestLog.length,
      },
      cleanup: { browserExited: exited, profileCleaned, browserStderrTail: browserErr.text.slice(-400) },
    };
  } finally {
    if (cdp) cdp.close();
    try { if (browser.exitCode === null) browser.kill(); } catch { /* ignore */ }
  }
}

/* ------------------------------ 统计与汇总 ------------------------------ */
function stat(values) {
  const v = values.filter(x => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const n = v.length;
  const median = n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2;
  const mean = v.reduce((a, b) => a + b, 0) / n;
  const p95 = v[Math.min(n - 1, Math.ceil(0.95 * n) - 1)];
  return { n, min: round(v[0]), median: round(median), mean: round(mean), p95: round(p95), max: round(v[n - 1]), values: v.map(x => round(x)) };
}
function consistent(values) {
  const keys = values.map(v => JSON.stringify(v));
  return { consistent: keys.every(k => k === keys[0]), value: values[0], values };
}
function countErrors(errs) {
  const cdp = errs.cdpErrors || [];
  const byKind = {};
  for (const e of cdp) byKind[e.kind] = (byKind[e.kind] || 0) + 1;
  return {
    pageErrors: (errs.pageErrors || []).length,
    unhandledRejections: (errs.rejections || []).length,
    consoleErrorsPage: (errs.consoleErrors || []).length,
    cdpExceptions: byKind['exception'] || 0,
    cdpConsoleErrors: (byKind['console.error'] || 0) + (byKind['console.assert'] || 0),
    cdpLogErrors: byKind['log.error'] || 0,
    networkLoadingFailed: byKind['network.loadingFailed'] || 0,
    httpErrors4xx5xx: Object.entries(byKind).filter(([k]) => k.startsWith('http.')).reduce((n, [, v]) => n + v, 0),
    cdpByKind: byKind,
    details: cdp.slice(0, 20),
  };
}

const env = {
  node: process.version, platform: process.platform, arch: process.arch,
  osVersion: os.version(), osRelease: os.release(), cpuModel: (os.cpus()[0] || {}).model || 'unknown',
  cpuCount: os.cpus().length, totalMemBytes: os.totalmem(), freeMemBytesAtStart: os.freemem(),
  edgePath: args.edge, edgeVersion: readEdgeVersion(args.edge),
  root: ROOT, git: gitInfo(ROOT),
  profileBase: PROFILE_BASE,
  runs: args.runs, coldWaitMs: args.coldWaitMs, viewWaitMs: args.viewWaitMs, viewPollMs: args.viewPollMs,
  viewport: '1280x820 @ DPR 1', viewOrder: VIEW_ORDER,
  mockApi: '本地 http.createServer；/api/* 返回固定 JSON（2 实例、1 新闻、空下载/账号/主题等）；无压缩、Cache-Control: no-store',
  serverBase: BASE,
};

const runs = [];
let exitCode = 0;
let fatal = null;
try {
  for (let i = 1; i <= args.runs; i++) {
    const t0 = Date.now();
    const r = await runOnce(i, env);
    r.elapsedMs = Date.now() - t0;
    runs.push(r);
    process.stdout.write(`[T-106] run ${i}/${args.runs} done in ${r.elapsedMs} ms (dcl=${r.cold.timing.dclMs} fcp=${r.cold.timing.fcpMs} task=${r.cold.cdpMetrics.TaskDuration?.toFixed(3)} errors=${countErrors(r.cold.errors).pageErrors + countErrors(r.cold.errors).cdpExceptions + countErrors(r.cold.errors).networkLoadingFailed + countErrors(r.cold.errors).httpErrors4xx5xx})\n`);
  }
} catch (e) {
  fatal = String(e && e.stack || e);
  exitCode = 1;
} finally {
  server.close();
  await sleep(200);
}

const summary = {};
if (runs.length) {
  const cold = (fn) => stat(runs.map(fn));
  const viewStat = {};
  for (const nav of VIEW_ORDER) viewStat[nav] = stat(runs.map(r => r.viewSwitch.views.find(v => v.nav === nav)?.ms));
  const coldErrs = runs.map(r => countErrors(r.cold.errors));
  const viewErrs = runs.map(r => countErrors(r.viewSwitch.errors));
  const sumField = (arr, key) => arr.reduce((n, x) => n + (x[key] || 0), 0);
  summary.timing = {
    dclMs: cold(r => r.cold.timing.dclMs),
    fcpMs: cold(r => r.cold.timing.fcpMs),
    fpMs: cold(r => r.cold.timing.fpMs),
    loadMs: cold(r => r.cold.timing.loadMs),
    responseEndMs: cold(r => r.cold.timing.responseEndMs),
    domInteractiveMs: cold(r => r.cold.timing.domInteractiveMs),
    taskDurationS: cold(r => r.cold.cdpMetrics.TaskDuration),
    scriptDurationS: cold(r => r.cold.cdpMetrics.ScriptDuration),
    layoutDurationS: cold(r => r.cold.cdpMetrics.LayoutDuration),
    recalcStyleDurationS: cold(r => r.cold.cdpMetrics.RecalcStyleDuration),
    longtaskCount: cold(r => r.cold.longtasks.count),
    longtaskTotalMs: cold(r => r.cold.longtasks.totalMs),
    longtaskMaxMs: cold(r => r.cold.longtasks.maxMs),
    viewSwitchMs: viewStat,
    finalDomElements: cold(r => r.viewSwitch.finalDom.elements),
    finalStyleRules: cold(r => r.viewSwitch.finalDom.styleRules),
    cdpNodesReferenceOnly: cold(r => r.cold.cdpMetrics.Nodes),
    jsHeapBytesReferenceOnly: cold(r => r.cold.cdpMetrics.JSHeapUsedSize),
  };
  const structuralKeys = {
    coldDomElements: runs.map(r => r.cold.dom.elements),
    coldStyleRules: runs.map(r => r.cold.dom.styleRules),
    coldBackdropNodes: runs.map(r => r.cold.dom.backdropNodes),
    coldAnimatedInfinite: runs.map(r => r.cold.dom.animatedInfinite),
    coldSkeletonNodes: runs.map(r => r.cold.dom.skeletonNodes),
    coldCanvasCount: runs.map(r => r.cold.dom.canvasCount),
    finalElements: runs.map(r => r.viewSwitch.finalDom.elements),
    finalStyleRules: runs.map(r => r.viewSwitch.finalDom.styleRules),
    finalBackdropNodes: runs.map(r => r.viewSwitch.finalDom.backdropNodes),
    finalAnimatedInfinite: runs.map(r => r.viewSwitch.finalDom.animatedInfinite),
    finalCanvasCount: runs.map(r => r.viewSwitch.finalDom.canvasCount),
    scriptResourceBytes: runs.map(r => r.cold.volume.scriptResourceBytes),
    scriptNonZeroDistinct: runs.map(r => r.cold.volume.scriptNonZeroDistinct),
    threeResourceBytes: runs.map(r => r.cold.volume.threeResourceBytes),
    totalEncodedBytes: runs.map(r => r.cold.volume.totalEncodedBytes),
    totalTransferBytes: runs.map(r => r.cold.volume.totalTransferBytes),
    resourceEntries: runs.map(r => r.cold.volume.resourceEntries),
    fetchEntries: runs.map(r => r.cold.volume.fetchEntries),
    fetchBytes: runs.map(r => r.cold.volume.fetchBytes),
    serverRequestCount: runs.map(r => r.cold.volume.serverRequestCount),
    cssBytesRuntime: runs.map(r => r.cold.volume.byInitiator.link?.encoded || 0),
    imageBytesRuntime: runs.map(r => r.cold.volume.byInitiator.img?.encoded || 0),
  };
  summary.structural = {};
  for (const [k, vals] of Object.entries(structuralKeys)) summary.structural[k] = consistent(vals);
  summary.requests = { duplicates: consistent(runs.map(r => r.cold.volume.serverDuplicates)), countsByPath: consistent(runs.map(r => r.cold.volume.serverCountsByPath)) };
  summary.errors = {
    cold: {
      pageErrors: sumField(coldErrs, 'pageErrors'), unhandledRejections: sumField(coldErrs, 'unhandledRejections'), consoleErrorsPage: sumField(coldErrs, 'consoleErrorsPage'),
      cdpExceptions: sumField(coldErrs, 'cdpExceptions'), cdpConsoleErrors: sumField(coldErrs, 'cdpConsoleErrors'), cdpLogErrors: sumField(coldErrs, 'cdpLogErrors'),
      networkLoadingFailed: sumField(coldErrs, 'networkLoadingFailed'), httpErrors4xx5xx: sumField(coldErrs, 'httpErrors4xx5xx'),
      runsWithAnyError: coldErrs.filter(e => e.pageErrors + e.unhandledRejections + e.consoleErrorsPage + e.cdpExceptions + e.cdpConsoleErrors + e.cdpLogErrors + e.networkLoadingFailed + e.httpErrors4xx5xx > 0).length,
    },
    viewSwitch: {
      pageErrors: sumField(viewErrs, 'pageErrors'), unhandledRejections: sumField(viewErrs, 'unhandledRejections'), consoleErrorsPage: sumField(viewErrs, 'consoleErrorsPage'),
      cdpExceptions: sumField(viewErrs, 'cdpExceptions'), cdpConsoleErrors: sumField(viewErrs, 'cdpConsoleErrors'), cdpLogErrors: sumField(viewErrs, 'cdpLogErrors'),
      networkLoadingFailed: sumField(viewErrs, 'networkLoadingFailed'), httpErrors4xx5xx: sumField(viewErrs, 'httpErrors4xx5xx'),
      runsWithAnyError: viewErrs.filter(e => e.pageErrors + e.unhandledRejections + e.consoleErrorsPage + e.cdpExceptions + e.cdpConsoleErrors + e.cdpLogErrors + e.networkLoadingFailed + e.httpErrors4xx5xx > 0).length,
    },
    runs: coldErrs.length,
    harnessFailures: runs.filter(r => !r.cleanup.profileCleaned).length,
  };
  const a11yKeys = ['interactiveVisible', 'unnamedInteractiveCount', 'fieldsVisible', 'unlabeledFieldsCount', 'imgCount', 'imgNoAltCount', 'totalIds', 'duplicateIdsCount', 'navActiveAriaMismatch', 'ariaLiveRegions', 'elementsTotal'];
  const pickA11y = (a) => ({ ...a, duplicateIdsCount: (a.duplicateIds || []).length });
  summary.a11y = {
    cold: Object.fromEntries(a11yKeys.map(k => [k, consistent(runs.map(r => pickA11y(r.cold.a11y)[k]))])),
    afterViews: Object.fromEntries(a11yKeys.map(k => [k, consistent(runs.map(r => pickA11y(r.viewSwitch.a11y)[k]))])),
    coldDetails: runs[0].cold.a11y,
    afterViewsDetails: runs[0].viewSwitch.a11y,
  };
  summary.runsCompleted = runs.length;
  summary.harness = { allBrowserExited: runs.every(r => r.cleanup.browserExited), allProfilesCleaned: runs.every(r => r.cleanup.profileCleaned) };
}

const report = { meta: { ...env, generatedAt: new Date().toISOString(), script: 'docs/evidence/v15/T-106/measure.mjs', scriptSha256: null }, runs, summary, fatal, exitCode };
// 脚本自身哈希（便于证据链引用）
try { const crypto = await import('node:crypto'); report.meta.scriptSha256 = crypto.createHash('sha256').update(fs.readFileSync(new URL(import.meta.url))).digest('hex'); } catch { /* ignore */ }

if (args.out) fs.writeFileSync(args.out, JSON.stringify(report, null, 2) + '\n', 'utf8');

/* ------------------------------ 人读摘要 ------------------------------ */
const L = [];
const push = (s = '') => L.push(s);
push('=== T-106 运行时基线测量摘要 ===');
push(`时间: ${report.meta.generatedAt}  root: ${ROOT}  git: ${env.git.head}  dirty(ui/dev/scripts/.github): ${env.git.dirtyPathsInScope.length ? env.git.dirtyPathsInScope.join('; ') : '(clean)'}`);
push(`环境: ${env.platform} ${env.arch} / ${env.osVersion} / CPU ${env.cpuModel} x${env.cpuCount} / 内存 ${(env.totalMemBytes / 1073741824).toFixed(1)} GiB / Node ${env.node} / Edge ${env.edgeVersion}`);
push(`方法: 本地 mock 静态服务 + Edge headless --disable-gpu，视口 1280x820 DPR1，每轮全新 profile；冷启 readyState=complete 后等待 ${env.coldWaitMs} ms；视图切换顺序 ${VIEW_ORDER.join('→')}（重载后等待 ${env.viewWaitMs} ms 再点击，轮询 ${env.viewPollMs} ms）`);
push(`有效轮数: ${runs.length}/${env.runs}；fatal: ${fatal ? fatal.slice(0, 300) : '无'}；exitCode: ${exitCode}`);
if (runs.length) {
  push('');
  push('--- 耗时（N 轮，ms / s）---');
  for (const k of ['dclMs', 'fcpMs', 'loadMs', 'responseEndMs', 'taskDurationS', 'scriptDurationS', 'layoutDurationS', 'recalcStyleDurationS', 'longtaskCount', 'longtaskTotalMs', 'finalDomElements']) {
    const s = summary.timing[k]; if (s) push(`${k.padEnd(24)} n=${s.n} median=${s.median} min=${s.min} max=${s.max} p95=${s.p95} values=[${s.values.join(', ')}]`);
  }
  push('视图切换耗时（ms）:');
  for (const nav of VIEW_ORDER) { const s = summary.timing.viewSwitchMs[nav]; push(`  ${nav.padEnd(14)} n=${s?.n} median=${s?.median} min=${s?.min} max=${s?.max} p95=${s?.p95} values=[${s?.values.join(', ')}]`); }
  push('');
  push('--- 结构/体积（应跨轮一致）---');
  for (const [k, v] of Object.entries(summary.structural)) push(`${k.padEnd(26)} consistent=${v.consistent} value=${JSON.stringify(v.value)}`);
  push(`serverDuplicates: consistent=${summary.requests.duplicates.consistent} value=${JSON.stringify(summary.requests.duplicates.value)}`);
  push(`serverCountsByPath: ${JSON.stringify(summary.requests.countsByPath.value)}`);
  push('');
  push('--- 错误 ---');
  push(`cold: ${JSON.stringify(summary.errors.cold)}`);
  push(`viewSwitch: ${JSON.stringify(summary.errors.viewSwitch)}`);
  push(`harness: ${JSON.stringify(summary.harness)}`);
  push('');
  push('--- 可访问性补充（DOM 静态审计；非 WCAG 合规结论）---');
  push(`cold: ${JSON.stringify(Object.fromEntries(Object.entries(summary.a11y.cold).map(([k, v]) => [k, v.value])))}`);
  push(`afterViews: ${JSON.stringify(Object.fromEntries(Object.entries(summary.a11y.afterViews).map(([k, v]) => [k, v.value])))}`);
}
push('');
push(exitCode === 0 ? 'MEASURE_DONE' : 'MEASURE_FAILED');
const text = L.join('\n') + '\n';
if (args.summary) fs.writeFileSync(args.summary, text, 'utf8');
process.stdout.write(text);
process.exit(exitCode);
