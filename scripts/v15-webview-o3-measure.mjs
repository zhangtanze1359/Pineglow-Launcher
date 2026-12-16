#!/usr/bin/env node
/*
 * v15-webview-o3-measure.mjs —— #26 O3 真机（单文件 EXE / WebView2）静态资源优化量化。
 *
 * 目的：在真实 WebView2 通道（不是 headless Edge）采集 O3 静态资源服务优化的实际效果：
 *   - 压缩协商：冷加载时每个 CSS/JS/图片响应的 Content-Encoding（br/gzip）与编码后/解码后字节；
 *   - ETag/304：暖重载时带 If-None-Match 的 304 命中率、传输字节与耗时差异；
 *   - index no-store：入口文档始终 200 且 Cache-Control: no-store；
 *   - 冷/暖加载关键耗时（navigation timing / FCP / load）。
 *
 * 方法（可复现）：
 *   1. 在临时目录复制单文件 EXE + portable.flag，启动真实应用（独立 user-data-dir/进程）；
 *   2. 用应用自带的 WebView2 远程调试端口（PINEGLOW_WEBVIEW_DEBUG）连接 CDP；
 *   3. 清浏览器缓存后 Page.navigate 重新加载界面 = 冷加载（缓存全空，非进程级首次启动）；
 *      随后 Page.reload（不忽略缓存）= 暖重载，重复一次 warm2 观察稳定性；
 *   4. 采集 Network.responseReceived 头/状态、Resource Timing 传输/编码/解码字节、navigation/paint 计时。
 *
 * 局限：只量化 WebView2 界面层走 LocalApiService 的静态资源；不包含进程启动、WebView2 初始化、
 * 磁盘 Cache 跨进程保持、真实公网时延、JS 执行/渲染耗时归因；耗时受本机负载影响。脚本只读 ui/ 与 EXE，
 * 不修改产品代码；需要 Node >= 22（内置 WebSocket）、本机已安装 WebView2 Runtime。
 *
 * 用法：node scripts/v15-webview-o3-measure.mjs --app <单文件EXE> [--out raw.json] [--summary summary.txt] [--keep]
 */
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function parseArgs(argv) {
  const out = { app: null, out: null, summary: null, keep: false, settleMs: 1800, timeoutSec: 60 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--app') out.app = argv[++i];
    else if (a === '--out') out.out = argv[++i];
    else if (a === '--summary') out.summary = argv[++i];
    else if (a === '--settle-ms') out.settleMs = Number(argv[++i]);
    else if (a === '--timeout') out.timeoutSec = Number(argv[++i]);
    else if (a === '--keep') out.keep = true;
    else if (a === '--help' || a === '-h') { console.log('用法: node scripts/v15-webview-o3-measure.mjs --app <单文件EXE> [--out raw.json] [--summary summary.txt] [--keep]'); process.exit(0); }
    else throw new Error('未知参数: ' + a);
  }
  if (!out.app) throw new Error('需要 --app <单文件EXE>');
  return out;
}
function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
  });
}
async function waitFor(fn, timeoutMs, intervalMs = 250) {
  const end = Date.now() + timeoutMs;
  let last;
  while (Date.now() < end) { try { last = await fn(); if (last) return last; } catch (e) { last = e; } await sleep(intervalMs); }
  throw new Error('等待超时: ' + (last instanceof Error ? last.message : String(last)));
}
function connectCdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    const notifications = [];
    let seq = 0, opened = false;
    const timer = setTimeout(() => { if (!opened) { try { ws.close(); } catch {} reject(new Error('CDP WebSocket 连接超时')); } }, 15000);
    const rejectAll = (reason) => { for (const [, e] of pending) { try { e.rej(new Error(reason)); } catch {} } pending.clear(); };
    ws.addEventListener('open', () => {
      opened = true; clearTimeout(timer);
      resolve({
        notifications,
        send(method, params = {}) {
          const id = ++seq;
          return new Promise((res, rej) => {
            pending.set(id, { res, rej });
            try { ws.send(JSON.stringify({ id, method, params })); }
            catch (e) { pending.delete(id); rej(new Error('CDP 发送失败: ' + method)); }
          });
        },
        close() { try { ws.close(); } catch {} },
      });
    });
    ws.addEventListener('error', () => { if (!opened) { clearTimeout(timer); rejectAll('CDP 连接失败'); reject(new Error('CDP WebSocket 连接失败')); } });
    ws.addEventListener('close', () => { clearTimeout(timer); rejectAll('CDP 连接已关闭'); if (!opened) reject(new Error('CDP 连接在建立前关闭')); });
    ws.addEventListener('message', (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg && msg.id !== undefined) {
        const e = pending.get(msg.id); if (!e) return; pending.delete(msg.id);
        if (msg.error) e.rej(new Error(msg.error.message || 'CDP error')); else e.res(msg.result);
        return;
      }
      if (msg && msg.method) notifications.push(msg);
    });
  });
}
const groupOf = (pathname) => {
  if (pathname === '/') return 'document';
  if (pathname.startsWith('/css/')) return 'css';
  if (pathname.startsWith('/js/')) return 'js';
  if (pathname.startsWith('/assets/')) return 'image';
  if (pathname.startsWith('/api/')) return 'api';
  return 'other';
};
const header = (headers, name) => {
  if (!headers) return '';
  const k = Object.keys(headers).find((x) => x.toLowerCase() === name.toLowerCase());
  return k ? String(headers[k]) : '';
};

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const exe = path.resolve(args.app);
  if (!fs.existsSync(exe)) throw new Error('找不到 EXE: ' + exe);
  const exeSha256 = crypto.createHash('sha256').update(fs.readFileSync(exe)).digest('hex');
  const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), '松光 O3 真机 '));
  const appName = path.basename(exe);
  fs.copyFileSync(exe, path.join(workRoot, appName));
  fs.writeFileSync(path.join(workRoot, 'portable.flag'), 'portable');
  const extractDir = path.join(workRoot, 'bundle-extract');
  fs.mkdirSync(extractDir, { recursive: true });
  const apiPort = await freePort();
  const debugPort = await freePort();
  const apiBase = `http://127.0.0.1:${apiPort}`;
  const child = spawn(path.join(workRoot, appName), [], {
    cwd: workRoot, stdio: 'ignore',
    env: Object.assign({}, process.env, { PINEGLOW_API_PORT: String(apiPort), PINEGLOW_WEBVIEW_DEBUG: String(debugPort), DOTNET_BUNDLE_EXTRACT_BASE_DIR: extractDir }),
  });
  let cdp = null;
  const report = {
    meta: {
      generatedAt: new Date().toISOString(), command: 'node scripts/v15-webview-o3-measure.mjs --app <EXE> --out <raw.json> --summary <txt>',
      app: exe, exeSha256, exeBytes: fs.statSync(exe).size, apiPort, debugPort, workDir: workRoot,
      method: '真实 WebView2 单文件 EXE；CDP 清浏览器缓存后 Page.navigate = 冷加载（缓存全空），随后 Page.reload 两次 = 暖重载；同一进程、同一 WebView2 profile。',
      limitations: ['冷加载是清缓存后的界面重载，不是进程启动到首帧的总耗时', '不含进程启动/WebView2 初始化/磁盘缓存跨进程', '真实公网时延、JS 执行与渲染耗时未归因', '耗时受本机负载影响；本机为单次/两次采样，非多轮中位数', '新闻图/外部依赖请求不计入静态资源结论'],
    },
    phases: {},
  };
  const errors = [];
  const pathOf = (url) => { try { return new URL(url).pathname; } catch { return url; } };
  const collectPhase = async (label, kind) => {
    cdp.notifications.length = 0;
    if (kind === 'cold') {
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: false });
      await cdp.send('Network.clearBrowserCache');
      await cdp.send('Page.navigate', { url: apiBase + '/?o3=' + label + '-' + Date.now() });
    } else {
      await cdp.send('Page.reload', { ignoreCache: false });
    }
    await waitFor(async () => {
      const r = await cdp.send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true });
      return r && r.result && r.result.value === 'complete';
    }, args.timeoutSec * 1000, 200);
    await waitFor(async () => {
      const r = await cdp.send('Runtime.evaluate', { expression: '!!document.querySelector(".nav-item[data-nav=\\"installations\\"]")', returnByValue: true });
      return r && r.result && r.result.value === true;
    }, 15000, 200);
    await sleep(args.settleMs);
    const evalExpr = `(() => {
      const nav = performance.getEntriesByType('navigation')[0] || {};
      const paints = performance.getEntriesByType('paint').map((p) => ({ name: p.name, startTime: p.startTime }));
      const resources = performance.getEntriesByType('resource').map((r) => ({
        name: r.name, initiatorType: r.initiatorType, startTime: r.startTime, duration: r.duration,
        transferSize: r.transferSize, encodedBodySize: r.encodedBodySize, decodedBodySize: r.decodedBodySize,
        responseStatus: r.responseStatus, nextHopProtocol: r.nextHopProtocol
      }));
      return {
        href: location.href, readyState: document.readyState, title: document.title,
        nav: { duration: nav.duration, domContentLoadedEventEnd: nav.domContentLoadedEventEnd, loadEventEnd: nav.loadEventEnd, transferSize: nav.transferSize, encodedBodySize: nav.encodedBodySize, decodedBodySize: nav.decodedBodySize },
        paints, resources,
        currentViewText: (document.getElementById('view-installations')?.innerText || '').slice(0, 80),
        hasNav: !!document.querySelector('.nav-item[data-nav="installations"]')
      };
    })()`;
    const ev = await cdp.send('Runtime.evaluate', { expression: evalExpr, returnByValue: true });
    const page = (ev && ev.result && ev.result.value) || {};
    // CDP network responses
    const reqs = new Map();
    for (const n of cdp.notifications) {
      if (n.method === 'Network.requestWillBeSent') {
        const u = n.params.request && n.params.request.url || '';
        reqs.set(n.params.requestId, { url: u, method: n.params.request?.method || '', type: n.params.type || '' });
      } else if (n.method === 'Network.responseReceived') {
        const e = reqs.get(n.params.requestId) || {};
        const res = n.params.response || {};
        e.status = res.status; e.mimeType = res.mimeType; e.protocol = res.protocol; e.headers = res.headers || {};
        e.fromDiskCache = !!res.fromDiskCache; e.fromServiceWorker = !!res.fromServiceWorker; e.encodedDataLength = res.encodedDataLength;
      } else if (n.method === 'Network.loadingFinished') {
        const e = reqs.get(n.params.requestId); if (e) e.loadingFinishedEncodedDataLength = n.params.encodedDataLength;
      } else if (n.method === 'Network.loadingFailed') {
        const e = reqs.get(n.params.requestId); if (e) { e.failed = n.params.errorText || 'failed'; }
      }
    }
    const responses = [...reqs.values()].map((e) => {
      const p = pathOf(e.url);
      const local = e.url.startsWith(apiBase) || e.url.startsWith('/');
      return {
        path: p, group: groupOf(p), local, type: e.type, status: e.status || null, mimeType: e.mimeType || '',
        protocol: e.protocol || '', fromDiskCache: !!e.fromDiskCache, fromServiceWorker: !!e.fromServiceWorker,
        contentEncoding: header(e.headers, 'content-encoding'), cacheControl: header(e.headers, 'cache-control'),
        etag: header(e.headers, 'etag'), vary: header(e.headers, 'vary'), contentLength: header(e.headers, 'content-length'),
        requestIfNoneMatch: '', failed: e.failed || null,
      };
    }).filter((e) => e.local && e.path !== '/api/health').sort((a, b) => a.path.localeCompare(b.path));
    const localResources = (page.resources || []).map((r) => {
      const p = pathOf(r.name);
      return { ...r, path: p, group: groupOf(p), local: r.name.startsWith(apiBase) };
    }).filter((r) => r.local);
    // Summaries
    const staticRes = responses.filter((r) => r.local && r.group !== 'api' && r.group !== 'other');
    const apiRes = responses.filter((r) => r.group === 'api');
    const staticTiming = localResources.filter((r) => r.local && r.group !== 'api' && r.group !== 'other');
    const sum = (arr, key) => arr.reduce((n, x) => n + (Number(x[key]) || 0), 0);
    const statusCount = (st) => staticRes.filter((r) => r.status === st).length;
    const encodedSum = sum(staticTiming, 'encodedBodySize');
    const decodedSum = sum(staticTiming, 'decodedBodySize');
    const transferSum = sum(staticTiming, 'transferSize');
    const compressed = staticRes.filter((r) => /^(br|gzip)$/i.test(r.contentEncoding || ''));
    const cacheable = staticRes.filter((r) => r.group !== 'document');
    const doc = staticRes.find((r) => r.group === 'document') || null;
    const phase = {
      label, kind, status: 'ok',
      timing: {
        domContentLoadedMs: page.nav?.domContentLoadedEventEnd ?? null,
        loadMs: page.nav?.loadEventEnd ?? null,
        durationMs: page.nav?.duration ?? null,
        firstContentfulPaintMs: (page.paints || []).find((p) => p.name === 'first-contentful-paint')?.startTime ?? null,
        documentTransferBytes: page.nav?.transferSize ?? null,
        documentEncodedBytes: page.nav?.encodedBodySize ?? null,
        documentDecodedBytes: page.nav?.decodedBodySize ?? null,
      },
      counts: {
        localResponses: responses.length, staticResponses: staticRes.length, apiResponses: apiRes.length,
        static200: statusCount(200), static304: statusCount(304), staticFailed: staticRes.filter((r) => r.failed).length,
        compressedResponses: compressed.length, cacheableStatic: cacheable.length,
        notModifiedRate: cacheable.length ? Number((statusCount(304) / cacheable.length * 100).toFixed(1)) : null,
      },
      bytes: {
        resourceTimingEntries: staticTiming.length,
        transferSize: transferSum, encodedBodySize: encodedSum, decodedBodySize: decodedSum,
        compressionRatioPct: decodedSum ? Number((encodedSum / decodedSum * 100).toFixed(1)) : null,
        bytesSaved: decodedSum - encodedSum,
      },
      encodings: Object.fromEntries([...new Set(staticRes.map((r) => r.contentEncoding || '(none)'))].map((enc) => [enc, staticRes.filter((r) => (r.contentEncoding || '(none)') === enc).length])),
      document: doc ? { path: doc.path, status: doc.status, cacheControl: doc.cacheControl, contentEncoding: doc.contentEncoding, etag: doc.etag } : null,
      responses,
      resources: localResources.map((r) => ({ path: r.path, group: r.group, initiatorType: r.initiatorType, duration: Number((r.duration || 0).toFixed(1)), transferSize: r.transferSize, encodedBodySize: r.encodedBodySize, decodedBodySize: r.decodedBodySize, responseStatus: r.responseStatus })),
      cdpErrorNotifications: cdp.notifications.filter((n) => n.method === 'Runtime.exceptionThrown' || (n.method === 'Runtime.consoleAPICalled' && n.params.type === 'error') || n.method === 'Log.entryAdded').map((n) => n.method),
    };
    return phase;
  };
  try {
    await waitFor(async () => { try { const r = await fetch(`${apiBase}/api/health`); return r.ok; } catch { return false; } }, args.timeoutSec * 1000, 500);
    const target = await waitFor(async () => {
      const r = await fetch(`http://127.0.0.1:${debugPort}/json/list`); const list = await r.json();
      return list.find((t) => t.type === 'page' && typeof t.webSocketDebuggerUrl === 'string');
    }, 45000, 500);
    cdp = await connectCdp(target.webSocketDebuggerUrl);
    await cdp.send('Runtime.enable'); await cdp.send('Page.enable'); await cdp.send('Network.enable'); await cdp.send('Log.enable').catch(() => {});
    report.phases.cold = await collectPhase('cold', 'cold');
    report.phases.warm1 = await collectPhase('warm1', 'warm');
    report.phases.warm2 = await collectPhase('warm2', 'warm');
    const c = report.phases.cold, w = report.phases.warm1, w2 = report.phases.warm2;
    report.summary = {
      cold: { dclMs: c.timing.domContentLoadedMs, loadMs: c.timing.loadMs, fcpMs: c.timing.firstContentfulPaintMs, staticRequests: c.counts.staticResponses, static200: c.counts.static200, static304: c.counts.static304, compressed: c.counts.compressedResponses, encodings: c.encodings, encodedBytes: c.bytes.encodedBodySize, decodedBytes: c.bytes.decodedBodySize, transferBytes: c.bytes.transferSize, compressionRatioPct: c.bytes.compressionRatioPct, bytesSaved: c.bytes.bytesSaved, document: c.document },
      warm1: { dclMs: w.timing.domContentLoadedMs, loadMs: w.timing.loadMs, fcpMs: w.timing.firstContentfulPaintMs, staticRequests: w.counts.staticResponses, static200: w.counts.static200, static304: w.counts.static304, notModifiedRatePct: w.counts.notModifiedRate, transferBytes: w.bytes.transferSize, document: w.document },
      warm2: { dclMs: w2.timing.domContentLoadedMs, loadMs: w2.timing.loadMs, fcpMs: w2.timing.firstContentfulPaintMs, staticRequests: w2.counts.staticResponses, static200: w2.counts.static200, static304: w2.counts.static304, notModifiedRatePct: w2.counts.notModifiedRate, transferBytes: w2.bytes.transferSize, document: w2.document },
      limitations: report.meta.limitations,
    };
    report.errors = errors;
  } catch (e) {
    errors.push(String(e && e.stack || e)); report.errors = errors; report.cdpError = String(e && e.message || e);
  } finally {
    try { if (cdp) cdp.close(); } catch {}
    try { child.kill(); } catch {}
    try { if (process.platform === 'win32') { const { spawnSync } = await import('node:child_process'); spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore' }); } } catch {}
    await sleep(500);
    if (!args.keep) { try { fs.rmSync(workRoot, { recursive: true, force: true }); } catch {} }
  }
  const ok = !!report.phases.cold && !!report.phases.warm1 && !report.cdpError;
  report.ok = ok;
  const json = JSON.stringify(report, null, 2);
  if (args.out) { fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true }); fs.writeFileSync(path.resolve(args.out), json, 'utf8'); }
  const s = report.summary;
  const lines = [];
  lines.push(`[O3真机] EXE=${exe} sha256=${exeSha256} bytes=${report.meta.exeBytes}`);
  lines.push(`[O3真机] 结果: ${ok ? 'PASS' : 'INCOMPLETE'} (cold / warm1 / warm2，同一 WebView2 profile)`);
  for (const key of ['cold', 'warm1', 'warm2']) {
    const x = s && s[key]; if (!x) continue;
    lines.push(`  ${key.padEnd(5)} DCL=${x.dclMs?.toFixed?.(1) ?? x.dclMs}ms load=${x.loadMs?.toFixed?.(1) ?? x.loadMs}ms FCP=${x.fcpMs?.toFixed?.(1) ?? x.fcpMs}ms static=${x.staticRequests} 200=${x.static200} 304=${x.static304}${x.notModifiedRatePct != null ? ` 304率=${x.notModifiedRatePct}%` : ''} transfer=${x.transferBytes}B${x.encodedBytes != null ? ` encoded=${x.encodedBytes}B decoded=${x.decodedBytes}B 压缩比=${x.compressionRatioPct}% 节省=${x.bytesSaved}B` : ''}${x.encodings ? ` encodings=${JSON.stringify(x.encodings)}` : ''} doc=${x.document ? `${x.document.status}/${x.document.cacheControl}` : 'n/a'}`);
  }
  lines.push(`[O3真机] 局限: ${report.meta.limitations.join('；')}`);
  if (!ok) lines.push('[O3真机] ERROR: ' + (report.cdpError || errors.join('; ')));
  const text = lines.join('\n') + '\n';
  if (args.summary) { fs.mkdirSync(path.dirname(path.resolve(args.summary)), { recursive: true }); fs.writeFileSync(path.resolve(args.summary), text, 'utf8'); }
  process.stdout.write(text);
  process.exit(ok ? 0 : 1);
}

main().catch((e) => { console.error('[O3真机] 致命错误: ' + (e && e.stack ? e.stack : e)); process.exit(2); });
