#!/usr/bin/env node
/*
 * ui-smoke.mjs —— 零依赖的真实浏览器 UI 冒烟 / 验证运行器（Node >= 22，用内置 WebSocket 直连 CDP）。
 *
 * 为什么需要它：静态检查、单测、页面 200 都不能证明"界面真的渲染出来、点得动、状态会说谎"。
 * 这个脚本启动本机 Edge/Chrome（headless=new，可用 --headed 看窗口），用 CDP 打开真实页面，
 * 按场景文件走用户路径（等待元素、点击、断言文字/可见性/数量/属性、截图），
 * 并收集 console.error / 未捕获异常 / 可选的本机请求失败；任何一项不满足 → 退出码 1（fail closed）。
 *
 * 用法：
 *   node ui-smoke.mjs --scenario smoke.scenarios.json [--base-url http://127.0.0.1:4173]
 *                     [--out-dir .smoke-out] [--json smoke-report.json]
 *                     [--browser edge|chrome|<exe 绝对路径>] [--headed]
 *
 * 场景文件（单个对象或 { baseUrl, scenarios: [...] }）：
 * {
 *   "baseUrl": "http://127.0.0.1:4173",
 *   "viewport": { "width": 1280, "height": 820 },
 *   "failOnConsoleError": true,
 *   "failOnPageError": true,
 *   "failOnRequestFailure": false,
 *   "ignoreConsole": ["ResizeObserver loop"],
 *   "steps": [
 *     { "goto": "/" },
 *     { "waitFor": "[data-testid='app']", "timeoutMs": 15000 },
 *     { "assertText": { "selector": "h1", "includes": "游戏库" } },
 *     { "assertVisible": ".sidebar" },
 *     { "click": "[data-testid='nav-library']" },
 *     { "waitForText": { "selector": "h1", "includes": "游戏库" } },
 *     { "assertCount": { "selector": ".game-card", "min": 1 } },
 *     { "screenshot": "library.png" }
 *   ]
 * }
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';

/* ------------------------------------------------------------------ args */
function parseArgs(argv) {
  const out = { outDir: '.smoke-out', json: null, browser: process.env.SMOKE_BROWSER || 'edge', headed: false, baseUrl: null, scenario: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--scenario') out.scenario = next();
    else if (a === '--base-url') out.baseUrl = next();
    else if (a === '--out-dir') out.outDir = next();
    else if (a === '--json') out.json = next();
    else if (a === '--browser') out.browser = next();
    else if (a === '--headed') out.headed = true;
    else if (a === '--help' || a === '-h') { console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0]); process.exit(0); }
    else throw new Error(`未知参数: ${a}`);
  }
  if (!out.scenario) throw new Error('缺少 --scenario <file>');
  return out;
}

function findBrowser(name) {
  if (fs.existsSync(name)) return name;
  const candidates = [];
  if (name === 'edge') {
    candidates.push(
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable',
    );
  } else if (name === 'chrome') {
    candidates.push(
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    );
  }
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error(`找不到浏览器 "${name}"（可用 --browser edge|chrome|绝对路径）`);
}

/* ------------------------------------------------------------------ http helpers */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function getJson(url, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const req = fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    req.then((r) => r.json()).then(resolve, reject);
  });
}
function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

/* ------------------------------------------------------------------ CDP client */
class CDP {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.handlers = new Map();
    this.ws = null;
  }
  async connect() {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      const timer = setTimeout(() => reject(new Error('CDP WebSocket 连接超时')), 15000);
      ws.addEventListener('open', () => { clearTimeout(timer); resolve(); });
      ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('CDP WebSocket 连接失败')); });
      ws.addEventListener('close', () => {
        for (const [, p] of this.pending) p.reject(new Error('CDP 连接已关闭，请求未完成'));
        this.pending.clear();
      });
      ws.addEventListener('message', (ev) => {
        let msg;
        try { msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data)); } catch { return; }
        if (msg.id && this.pending.has(msg.id)) {
          const p = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message || JSON.stringify(msg.error)}`));
          else p.resolve(msg.result || {});
        } else if (msg.method) {
          const list = this.handlers.get(msg.method);
          if (list) for (const fn of list) { try { fn(msg.params || {}); } catch { /* ignore handler errors */ } }
        }
      });
    });
  }
  on(method, fn) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(fn);
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      try { this.ws.send(JSON.stringify({ id, method, params })); }
      catch (e) { this.pending.delete(id); reject(e); }
    });
  }
  close() { try { this.ws && this.ws.close(); } catch { /* ignore */ } }
}

/* ------------------------------------------------------------------ scenario runner */
class Runner {
  constructor(cdp, scenario, ctx) {
    this.cdp = cdp;
    this.scenario = scenario;
    this.ctx = ctx; // { baseUrl, outDir, consoleErrors, pageErrors, requestFailures, requests }
    this.log = [];
  }
  async evaluate(expression) {
    const r = await this.cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      throw new Error(`页面内脚本异常: ${d.exception?.description || d.text || 'unknown'}`);
    }
    return r.result ? r.result.value : undefined;
  }
  async waitUntil(check, timeoutMs, what) {
    const start = Date.now();
    let last;
    while (Date.now() - start < timeoutMs) {
      try { last = await check(); if (last) return last; } catch (e) { last = e.message; }
      await sleep(100);
    }
    throw new Error(`等待超时（${timeoutMs}ms）: ${what}${last ? `（最后状态: ${String(last).slice(0, 200)}）` : ''}`);
  }
  async goto(url) {
    await this.cdp.send('Page.navigate', { url });
    await this.waitUntil(async () => (await this.evaluate('document.readyState')) === 'complete', 20000, `页面加载 ${url}`);
  }
  async runStep(step, index) {
    const timeoutMs = step.timeoutMs || this.scenario.timeoutMs || 10000;
    const label = Object.keys(step)[0];
    if (step.goto !== undefined) {
      const url = new URL(step.goto, this.ctx.baseUrl + '/').href;
      await this.goto(url);
      this.log.push(`✓ goto ${url}`);
    } else if (step.reload) {
      await this.cdp.send('Page.reload', { ignoreCache: true });
      await this.waitUntil(async () => (await this.evaluate('document.readyState')) === 'complete', 20000, '页面 reload');
      this.log.push('✓ reload');
    } else if (step.waitFor !== undefined) {
      const sel = step.waitFor;
      await this.waitUntil(() => this.evaluate(`!!document.querySelector(${JSON.stringify(sel)})`), timeoutMs, `元素出现 ${sel}`);
      this.log.push(`✓ waitFor ${sel}`);
    } else if (step.waitForGone !== undefined) {
      const sel = step.waitForGone;
      await this.waitUntil(async () => !(await this.evaluate(`!!document.querySelector(${JSON.stringify(sel)})`)), timeoutMs, `元素消失 ${sel}`);
      this.log.push(`✓ waitForGone ${sel}`);
    } else if (step.waitForText !== undefined) {
      const { selector, includes } = step.waitForText;
      await this.waitUntil(() => this.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return !!el && (el.innerText || el.textContent || '').includes(${JSON.stringify(includes)}); })()`), timeoutMs, `${selector} 包含文字「${includes}」`);
      this.log.push(`✓ waitForText ${selector} ⊃ ${includes}`);
    } else if (step.assertText !== undefined) {
      const { selector, includes, equals, excludes } = step.assertText;
      const text = await this.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el ? (el.innerText || el.textContent || '') : null; })()`);
      if (text === null) throw new Error(`assertText: 找不到元素 ${selector}`);
      if (includes !== undefined && !text.includes(includes)) throw new Error(`assertText: ${selector} 应包含「${includes}」，实际「${text.trim().slice(0, 160)}」`);
      if (equals !== undefined && text.trim() !== equals) throw new Error(`assertText: ${selector} 应等于「${equals}」，实际「${text.trim().slice(0, 160)}」`);
      if (excludes !== undefined && text.includes(excludes)) throw new Error(`assertText: ${selector} 不应包含「${excludes}」`);
      this.log.push(`✓ assertText ${selector}`);
    } else if (step.assertVisible !== undefined) {
      const sel = step.assertVisible;
      const ok = await this.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0; })()`);
      if (!ok) throw new Error(`assertVisible: ${sel} 不存在或不可见`);
      this.log.push(`✓ assertVisible ${sel}`);
    } else if (step.assertHidden !== undefined) {
      const sel = step.assertHidden;
      const hidden = await this.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return true; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width === 0 || r.height === 0 || cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0; })()`);
      if (!hidden) throw new Error(`assertHidden: ${sel} 仍可见`);
      this.log.push(`✓ assertHidden ${sel}`);
    } else if (step.assertCount !== undefined) {
      const { selector, min, max, equals } = step.assertCount;
      const n = await this.evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
      if (equals !== undefined && n !== equals) throw new Error(`assertCount: ${selector} 期望 ${equals} 个，实际 ${n}`);
      if (min !== undefined && n < min) throw new Error(`assertCount: ${selector} 至少 ${min} 个，实际 ${n}`);
      if (max !== undefined && n > max) throw new Error(`assertCount: ${selector} 至多 ${max} 个，实际 ${n}`);
      this.log.push(`✓ assertCount ${selector} = ${n}`);
    } else if (step.assertAttr !== undefined) {
      const { selector, name, equals, includes } = step.assertAttr;
      const v = await this.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el ? el.getAttribute(${JSON.stringify(name)}) : null; })()`);
      if (v === null) throw new Error(`assertAttr: ${selector} 没有属性 ${name}`);
      if (equals !== undefined && v !== equals) throw new Error(`assertAttr: ${selector}[${name}] 期望「${equals}」，实际「${v}」`);
      if (includes !== undefined && !v.includes(includes)) throw new Error(`assertAttr: ${selector}[${name}] 应包含「${includes}」，实际「${v}」`);
      this.log.push(`✓ assertAttr ${selector}[${name}]`);
    } else if (step.click !== undefined) {
      await this.clickElement(step.click, null, step.index);
      this.log.push(`✓ click ${step.click}${step.index !== undefined ? ` [${step.index}]` : ''}`);
    } else if (step.clickText !== undefined) {
      const { selector, text, index } = step.clickText;
      await this.clickElement(selector, text, index);
      this.log.push(`✓ clickText ${selector} ⊃ ${text}`);
    } else if (step.press !== undefined) {
      const keyMap = { Escape: ['Escape', 27], Enter: ['Enter', 13], Tab: ['Tab', 9, 8], ArrowDown: ['ArrowDown', 40], ArrowUp: ['ArrowUp', 38] };
      const [key, code, vk] = Array.isArray(keyMap[step.press]) ? keyMap[step.press] : [step.press, 0];
      await this.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: vk || 0 });
      await this.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: vk || 0 });
      this.log.push(`✓ press ${step.press}`);
    } else if (step.type !== undefined) {
      await this.cdp.send('Input.insertText', { text: step.type });
      this.log.push(`✓ type (${step.type.length} chars)`);
    } else if (step.sleep !== undefined) {
      await sleep(step.sleep);
    } else if (step.screenshot !== undefined) {
      await sleep(150);
      const { data } = await this.cdp.send('Page.captureScreenshot', { format: 'png' });
      const file = path.join(this.ctx.outDir, step.screenshot);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      this.log.push(`✓ screenshot ${file}`);
    } else if (step.eval !== undefined) {
      const v = await this.evaluate(step.eval);
      if (step.expect !== undefined && JSON.stringify(v) !== JSON.stringify(step.expect)) throw new Error(`eval 结果期望 ${JSON.stringify(step.expect)}，实际 ${JSON.stringify(v)}`);
      this.log.push(`✓ eval ${String(step.eval).slice(0, 60)}`);
    } else {
      throw new Error(`第 ${index + 1} 步不认识: ${JSON.stringify(step).slice(0, 160)}`);
    }
  }
  async clickElement(selector, textIncludes, index) {
    const rect = await this.evaluate(`(() => {
      const all = [...document.querySelectorAll(${JSON.stringify(selector)})];
      const filtered = ${textIncludes === null ? 'all' : `all.filter(el => (el.innerText || el.textContent || '').includes(${JSON.stringify(textIncludes)}))`};
      const el = filtered[${index === undefined ? 0 : index}];
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return null;
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (!rect) throw new Error(`click: 找不到可点击元素 ${selector}${textIncludes !== null ? `（文字含「${textIncludes}」）` : ''}${index !== undefined ? ` 序号 ${index}` : ''}`);
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y });
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
    await sleep(120);
  }
}

/* ------------------------------------------------------------------ main */
async function main() {
  const args = parseArgs(process.argv.slice(2));
  const scenarioPath = path.resolve(args.scenario);
  const raw = JSON.parse(fs.readFileSync(scenarioPath, 'utf8'));
  const scenarios = Array.isArray(raw.scenarios) ? raw.scenarios : [raw];
  const baseUrl = args.baseUrl || raw.baseUrl || scenarios[0].baseUrl || 'http://127.0.0.1:4173';
  const outDir = path.resolve(args.outDir);
  fs.mkdirSync(outDir, { recursive: true });

  const exe = findBrowser(args.browser);
  const port = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-smoke-'));
  const vp = raw.viewport || { width: 1280, height: 820 };
  const browserArgs = [
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-extensions',
    '--remote-allow-origins=*', '--hide-scrollbars', `--window-size=${vp.width},${vp.height}`,
    '--disable-background-networking', '--disable-sync', '--mute-audio',
    args.headed ? 'about:blank' : '--headless=new', 'about:blank',
  ].filter(Boolean);
  const browser = spawn(exe, browserArgs, { stdio: ['ignore', 'ignore', 'pipe'] });
  let browserErr = '';
  browser.stderr.on('data', (d) => { browserErr += String(d); });

  let cdp;
  let report = { ok: false, startedAt: new Date().toISOString(), baseUrl, browser: exe, scenarios: [] };
  let exitCode = 1;
  try {
    let target = null;
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      try {
        const list = await getJson(`http://127.0.0.1:${port}/json/list`);
        target = Array.isArray(list) ? list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl) : null;
        if (target) break;
      } catch { /* not ready yet */ }
      await sleep(200);
    }
    if (!target) throw new Error(`浏览器 DevTools 端点未就绪（${exe}）: ${browserErr.slice(-400)}`);

    cdp = new CDP(target.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    try { await cdp.send('Log.enable'); } catch { /* optional */ }
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: vp.width, height: vp.height, deviceScaleFactor: 1, mobile: false });

    const shared = { consoleErrors: [], pageErrors: [], requestFailures: [], networkErrors: [], requests: new Map() };
    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error') shared.consoleErrors.push(p.args.map((a) => a.value ?? a.description ?? a.unserializableValue ?? '').join(' '));
    });
    cdp.on('Runtime.exceptionThrown', (p) => {
      const d = p.exceptionDetails || {};
      shared.pageErrors.push(d.exception?.description || d.text || 'unknown exception');
    });
    cdp.on('Log.entryAdded', (p) => {
      const e = p.entry || {};
      if (e.level !== 'error') return;
      // 网络层错误（404/资源加载失败等）单独记账，只在 failOnRequestFailure=true 时判失败——
      // 否则浏览器默认请求 favicon.ico 的 404 会把每个页面都误报成失败。
      if (e.source === 'network') shared.networkErrors.push(`${e.text || 'network error'}${e.url ? ` (${e.url})` : ''}`);
      else shared.consoleErrors.push(`[${e.source || 'log'}] ${e.text || ''}`);
    });
    cdp.on('Network.requestWillBeSent', (p) => { if (p.requestId && p.request) shared.requests.set(p.requestId, p.request.url); });
    cdp.on('Network.loadingFailed', (p) => {
      if (p.canceled) return;
      shared.requestFailures.push({ url: shared.requests.get(p.requestId) || p.requestId, error: p.errorText || 'failed' });
    });

    for (const scenario of scenarios) {
      const errorsBefore = { c: shared.consoleErrors.length, p: shared.pageErrors.length, r: shared.requestFailures.length, n: shared.networkErrors.length };
      const sc = { name: scenario.name || 'scenario', ok: false, steps: [], error: null, consoleErrors: [], pageErrors: [], requestFailures: [], networkErrors: [] };
      const runner = new Runner(cdp, scenario, { baseUrl: args.baseUrl || scenario.baseUrl || raw.baseUrl || baseUrl, outDir, ...shared });
      console.log(`\n▶ ${sc.name}`);
      try {
        if (scenario.viewport) await cdp.send('Emulation.setDeviceMetricsOverride', { width: scenario.viewport.width, height: scenario.viewport.height, deviceScaleFactor: 1, mobile: false });
        const steps = scenario.steps || [];
        for (let i = 0; i < steps.length; i++) {
          try { await runner.runStep(steps[i], i); }
          catch (e) { throw new Error(`第 ${i + 1} 步 ${JSON.stringify(steps[i]).slice(0, 100)} 失败: ${e.message}`); }
        }
        await sleep(200); // let late console errors flush
        const ignore = (scenario.ignoreConsole || []).map((s) => new RegExp(s));
        const newConsole = shared.consoleErrors.slice(errorsBefore.c).filter((m) => !ignore.some((re) => re.test(m)));
        const newPage = shared.pageErrors.slice(errorsBefore.p);
        const newReq = shared.requestFailures.slice(errorsBefore.r);
        const newNet = shared.networkErrors.slice(errorsBefore.n).filter((m) => !ignore.some((re) => re.test(m)));
        sc.consoleErrors = newConsole; sc.pageErrors = newPage; sc.requestFailures = newReq; sc.networkErrors = newNet;
        const failConsole = scenario.failOnConsoleError !== false && newConsole.length > 0;
        const failPage = scenario.failOnPageError !== false && newPage.length > 0;
        const failReq = scenario.failOnRequestFailure === true && newReq.length + newNet.length > 0;
        if (failConsole || failPage || failReq) {
          sc.error = [failConsole && `console.error ×${newConsole.length}`, failPage && `未捕获异常 ×${newPage.length}`, failReq && `请求失败 ×${newReq.length + newNet.length}`].filter(Boolean).join('；');
        } else sc.ok = true;
      } catch (e) {
        sc.error = e.message;
        // still attach runtime errors collected up to failure for diagnosis
        sc.consoleErrors = shared.consoleErrors.slice(errorsBefore.c);
        sc.pageErrors = shared.pageErrors.slice(errorsBefore.p);
        sc.requestFailures = shared.requestFailures.slice(errorsBefore.r);
        sc.networkErrors = shared.networkErrors.slice(errorsBefore.n);
      }
      sc.steps = runner.log;
      report.scenarios.push(sc);
      for (const line of runner.log) console.log('  ' + line);
      if (sc.ok) console.log(`  ✅ PASS ${sc.name}`);
      else {
        console.log(`  ❌ FAIL ${sc.name}: ${sc.error}`);
        for (const m of sc.consoleErrors.slice(0, 5)) console.log(`     console.error: ${m.slice(0, 300)}`);
        for (const m of sc.pageErrors.slice(0, 5)) console.log(`     pageerror: ${m.slice(0, 300)}`);
        for (const m of sc.requestFailures.slice(0, 5)) console.log(`     requestFailed: ${JSON.stringify(m).slice(0, 300)}`);
        for (const m of sc.networkErrors.slice(0, 5)) console.log(`     networkError: ${String(m).slice(0, 300)}`);
      }
    }
    report.ok = report.scenarios.every((s) => s.ok);
    exitCode = report.ok ? 0 : 1;
  } catch (e) {
    report.ok = false;
    report.error = e.message;
    console.error(`\n❌ ui-smoke 运行失败: ${e.message}`);
    exitCode = 2;
  } finally {
    try { cdp && cdp.close(); } catch { /* ignore */ }
    try { browser.kill(); } catch { /* ignore */ }
    await sleep(300);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
  }
  report.finishedAt = new Date().toISOString();
  if (args.json) fs.writeFileSync(path.resolve(args.json), JSON.stringify(report, null, 2));
  console.log(`\n${report.ok ? '✅' : '❌'} ${report.scenarios.filter((s) => s.ok).length}/${report.scenarios.length} 个场景通过${args.json ? `，报告: ${path.resolve(args.json)}` : ''}`);
  process.exit(exitCode);
}

main().catch((e) => { console.error(e); process.exit(2); });
