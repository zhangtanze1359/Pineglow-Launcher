#!/usr/bin/env node
/*
 * verify-ui-interactions-live.cjs —— 真实 WebView2 交互级验收（#34）。
 *
 * 与 verify-ui-pages-live.cjs（十视图巡检）的分工：本脚本不重复逐页渲染判定，
 * 专测需要真实输入/时序/重启的交互路径：
 *   ① 默认入口 installations + 旧 #home 深链归位
 *   ② 命令面板 Ctrl+K / 过滤 / ↑↓ / Tab 预览速览 / Enter 执行 / Esc 焦点归还
 *   ③ 实例速览：打开、删除嵌套确认 Esc / 遮罩 / 取消 三路恢复、确认后删除
 *   ④ 灵动岛：下载态收起（高约 36px）/展开不与 7 项导航重叠、通知态显示
 *   ⑤ 设置：9 子分区逐一可达、搜索、清理缓存应用内确认取消/确认两路
 *   ⑥ 主题工作室：真实 UI 新建主题（成对模式）→ 保存应用 → 切换亮色变体
 *      → 完全重启进程后读回选中主题与亮色变体仍一致（后端 ThemeProfileStore）
 *   ⑦ 窄窗 1180×820 与高 DPI（CDP deviceScaleFactor=2）无横向溢出/遮挡断言
 *   ⑧ 新闻图片：记录本机失败计数与终态（DNS 不可达只记录为环境限制，不豁免其它路径）
 *
 * 做法：与十视图脚本相同地把单文件 EXE 拷进全新临时目录启动（portable.flag），
 * 用 PINEGLOW_WEBVIEW_DEBUG 连 CDP；真实鼠标事件（Input.dispatchMouseEvent）、
 * 真实键盘（Input.dispatchKeyEvent）、真实文本输入（Input.insertText）驱动页面。
 * 选择器一律取 docs/feature-map.md 的稳定选择器。主题重启步复用同一工作目录
 * 第二次启动进程，以同一数据目录验证持久化；截图/报告为本轮新生成。
 *
 * 退出码：0 = 全部检查 PASS；1 = 有检查 FAIL；2 = 用法/环境错误。
 *
 * 用法：
 *   node scripts/verify-ui-interactions-live.cjs --app <单文件EXE> [--out <截图目录>] [--json <报告.json>] [--keep]
 */

'use strict';

const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { connectCdp } = require('./verify-ui-pages-live.cjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv) {
  const out = { app: null, out: null, json: null, keep: false, timeoutSec: 90 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--app') out.app = argv[++i];
    else if (a === '--out') out.out = argv[++i];
    else if (a === '--json') out.json = argv[++i];
    else if (a === '--timeout') out.timeoutSec = Number(argv[++i]);
    else if (a === '--keep') out.keep = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else throw new Error('未知参数: ' + a);
  }
  return out;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

async function waitFor(fn, timeoutMs, intervalMs = 300) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) { last = e; }
    await sleep(intervalMs);
  }
  throw new Error('等待超时（' + timeoutMs + 'ms）' + (last ? '：' + last.message : ''));
}

function killTree(child) {
  if (!child || !child.pid) return;
  try { child.kill(); } catch { /* ignore */ }
  if (process.platform === 'win32') {
    try { spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore' }); } catch { /* ignore */ }
  }
}

/* 启动一次真实进程并连 CDP；返回会话（可重复调用以同一 workRoot 实现进程重启）。 */
async function launch(workRoot, appName, timeoutSec) {
  const apiPort = await freePort();
  const debugPort = await freePort();
  const extractDir = path.join(workRoot, 'bundle-extract-' + apiPort);
  fs.mkdirSync(extractDir, { recursive: true });
  const child = spawn(path.join(workRoot, appName), [], {
    cwd: workRoot,
    stdio: 'ignore',
    env: Object.assign({}, process.env, {
      PINEGLOW_API_PORT: String(apiPort),
      PINEGLOW_WEBVIEW_DEBUG: String(debugPort),
      DOTNET_BUNDLE_EXTRACT_BASE_DIR: extractDir,
    }),
  });
  const apiBase = 'http://127.0.0.1:' + apiPort;
  await waitFor(async () => {
    const r = await fetch(apiBase + '/api/health');
    return r.ok;
  }, timeoutSec * 1000, 500);
  const target = await waitFor(async () => {
    const res = await fetch('http://127.0.0.1:' + debugPort + '/json/list');
    const list = await res.json();
    return list.find((t) => t.type === 'page' && typeof t.webSocketDebuggerUrl === 'string');
  }, 45000, 1000);
  const cdp = await connectCdp(target.webSocketDebuggerUrl);
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Input.enable').catch(() => { });
  await cdp.send('Log.enable').catch(() => { });
  await cdp.send('Network.enable').catch(() => { });
  await cdp.send('Emulation.enable').catch(() => { });

  const evaluate = async (expression) => {
    const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r && r.exceptionDetails) throw new Error('页面内求值异常: ' + (r.exceptionDetails.text || ''));
    return r && r.result ? r.result.value : undefined;
  };

  const session = {
    child, cdp, evaluate, apiBase, apiPort, debugPort,
    token: '',
    newsImageResponses: [],
    _newsReqUrl: {},
  };

  /* 记录 /api/news-image 的响应状态（环境限制证据，见步骤 ⑧）。 */
  session.scanNotifications = () => {
    for (const n of cdp.notifications) {
      if (n.method === 'Network.requestWillBeSent' && n.params && n.params.request) {
        session._newsReqUrl[n.params.requestId] = n.params.request.url || '';
      } else if (n.method === 'Network.responseReceived' && n.params && n.params.response) {
        const url = session._newsReqUrl[n.params.requestId] || n.params.response.url || '';
        if (url.indexOf('/api/news-image') >= 0) {
          session.newsImageResponses.push({ status: n.params.response.status, url: url.slice(0, 120) });
        }
      } else if (n.method === 'Network.loadingFailed' && n.params) {
        const url = session._newsReqUrl[n.params.requestId] || '';
        if (url.indexOf('/api/news-image') >= 0) {
          session.newsImageResponses.push({ status: 'loadingFailed', errorText: (n.params.errorText || '').slice(0, 120) });
        }
      }
    }
    cdp.notifications.length = 0;
  };

  await waitFor(async () => {
    const ready = await evaluate("!!document.querySelector('.nav-item[data-nav=\"installations\"]')");
    return ready === true;
  }, 30000, 500);
  await waitFor(async () => {
    const r = await evaluate("(()=>{const v=document.getElementById('view-installations');const active=document.querySelector('.nav-item.active');return !!(v&&!v.hidden&&active&&active.dataset.nav==='installations');})()");
    return r === true;
  }, 20000, 300);
  return session;
}

function scanErrors(session, acc) {
  for (const n of session.cdp.notifications) {
    if (n.method === 'Runtime.exceptionThrown') {
      const d = n.params.exceptionDetails || {};
      acc.exceptions.push({ text: d.text || '', url: d.url || '', line: d.lineNumber });
    } else if (n.method === 'Runtime.consoleAPICalled' && n.params.type === 'error') {
      const text = (n.params.args || []).map((a) => a.value !== undefined ? String(a.value) : (a.description || a.type)).join(' ');
      acc.consoleErrors.push({ text });
    } else if (n.method === 'Log.entryAdded') {
      const e = n.params.entry || {};
      if (e.level === 'error') acc.logErrors.push({ text: e.text || '', url: e.url || '' });
    }
  }
}

async function main() {
  let args;
  try { args = parseArgs(process.argv.slice(2)); }
  catch (e) { console.error(String(e.message || e)); process.exit(2); }
  if (args.help) { console.log('用法: node scripts/verify-ui-interactions-live.cjs --app <EXE> [--out dir] [--json report.json]'); return; }
  if (!args.app) { console.error('缺少 --app <单文件EXE>'); process.exit(2); }
  const exe = path.resolve(args.app);
  if (!fs.existsSync(exe)) { console.error('找不到发布产物: ' + exe); process.exit(2); }

  const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), '松光 交互验收 '));
  const shotsDir = args.out ? path.resolve(args.out) : path.join(workRoot, 'shots');
  fs.mkdirSync(shotsDir, { recursive: true });
  const appName = path.basename(exe);
  fs.copyFileSync(exe, path.join(workRoot, appName));
  fs.writeFileSync(path.join(workRoot, 'portable.flag'), 'portable');
  console.log('[interactions] app=' + exe + ' workdir=' + workRoot);

  const report = {
    generatedAt: new Date().toISOString(),
    app: exe,
    appSize: fs.statSync(exe).size,
    workDir: workRoot,
    steps: [],
    exceptions: [],
    consoleErrors: [],
    logErrors: [],
    problems: [],
    verdict: 'UNKNOWN',
  };
  const check = (id, name, ok, detail) => {
    report.steps.push({ id, name, ok: ok === true, detail: detail || '' });
    console.log('[interactions] ' + (ok ? 'PASS' : 'FAIL') + ' ' + id + ' ' + name + (detail ? ' — ' + detail : ''));
    if (ok !== true) report.problems.push(id + ' ' + name + ': ' + (detail || '未通过'));
  };

  let shotSeq = 0;
  let session = null;
  const ev = (expr) => session.evaluate(expr);
  const shot = async (name) => {
    shotSeq += 1;
    const file = String(shotSeq).padStart(2, '0') + '-' + name + '.png';
    const r = await session.cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    if (r && r.data) fs.writeFileSync(path.join(shotsDir, file), Buffer.from(r.data, 'base64'));
    return file;
  };
  const waitEv = (expr, timeoutMs = 10000) => waitFor(async () => {
    const v = await ev(expr);
    return v === true ? true : (v || false);
  }, timeoutMs, 250);

  const key = async (keyName, code, modifiers = 0) => {
    await session.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: keyName, code, modifiers });
    await session.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: keyName, code, modifiers });
  };
  const clickAtPoint = async (x, y) => {
    await session.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await session.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await session.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };
  const clickSel = async (sel) => {
    const pt = await ev('(()=>{const e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return null;e.scrollIntoView({block:"center",inline:"center"});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,w:r.width,h:r.height};})()');
    if (!pt) throw new Error('找不到元素: ' + sel);
    await clickAtPoint(pt.x, pt.y);
    return pt;
  };
  const fillSel = async (sel, text) => {
    await clickSel(sel);
    await ev('(()=>{const e=document.querySelector(' + JSON.stringify(sel) + ');if(e&&e.select)e.select();return true;})()');
    await session.cdp.send('Input.insertText', { text });
  };
  const navTo = async (view) => { await clickSel('.nav-item[data-nav="' + view + '"]'); };

  try {
    session = await launch(workRoot, appName, args.timeoutSec);
    console.log('[interactions] launch1 api=' + session.apiPort + ' debug=' + session.debugPort);
    await sleep(600);

    /* ---------- ① 默认入口与 #home 别名归位 ---------- */
    {
      const s = await ev("(()=>{const v=document.getElementById('view-installations');const h=document.getElementById('view-home');const a=document.querySelector('.nav-item.active');return {hash:location.hash,instVisible:!!(v&&!v.hidden),homeHidden:!!(h&&h.hidden),active:a?a.dataset.nav:''};})()");
      const aliasOk = await ev("(()=>{location.hash='#home';return true;})()");
      await sleep(700);
      const s2 = await ev("(()=>{const v=document.getElementById('view-installations');const h=document.getElementById('view-home');const a=document.querySelector('.nav-item.active');return {hash:location.hash,instVisible:!!(v&&!v.hidden),homeHidden:!!(h&&h.hidden),active:a?a.dataset.nav:''};})()");
      check('01-default-route', '默认落点 installations 且 #home 深链归位',
        s.instVisible && s.homeHidden && s.active === 'installations' && aliasOk === true &&
        s2.instVisible && s2.homeHidden && s2.active === 'installations' && s2.hash === '#installations',
        'default=' + JSON.stringify(s) + ' after#home=' + JSON.stringify(s2));
      await shot('default-installations');
    }

    const instId = await ev("(()=>{const e=document.querySelector('.side-inst-inspect[data-inspect-id]');return e?e.getAttribute('data-inspect-id'):'';})()");
    const instName = await ev("(()=>{const e=document.querySelector('#inspectorTitle');return e?e.textContent:'';})()");
    report.seedInstance = { id: instId || '', titleAtBoot: instName || '' };
    check('02-seed-instance', '全新数据存在可操作实例（速览/删除前置）', !!instId, 'side-inst-inspect id=' + instId);

    /* ---------- ② 命令面板 ---------- */
    const paletteState = () => ev("(()=>{const l=document.querySelector('#pgPaletteLayer');const inp=document.querySelector('#pgPaletteInput');return {show:!!(l&&l.classList.contains('show')),hidden:l?l.hidden:null,activeDesc:inp?inp.getAttribute('aria-activedescendant'):'',focusId:document.activeElement?document.activeElement.id:'',rows:document.querySelectorAll('#pgPaletteList [role=\"option\"]').length};})()");
    {
      await key('k', 'KeyK', 2);
      await waitEv("(()=>{const l=document.querySelector('#pgPaletteLayer');return !!(l&&l.classList.contains('show'));})()", 8000);
      await sleep(350);
      const entries = await ev("(()=>{try{return SG.__test__.getPaletteEntries();}catch(e){return [];}})()");
      const total = Array.isArray(entries) ? entries.length : 0;
      const st1 = await paletteState();
      await shot('palette-open');
      /* ↓ 必须在未过滤（多条目）列表上测：单条结果时选中项本就静止。 */
      await key('ArrowDown', 'ArrowDown');
      await sleep(300);
      const stArrow = await paletteState();
      await key('ArrowUp', 'ArrowUp');
      await sleep(300);
      /* 过滤：选含「新闻」的条目标题关键词；找不到则用首条标题前两字。 */
      const newsEntry = (entries || []).find((e) => String(e.title || '').indexOf('新闻') >= 0);
      const keyword = newsEntry ? '新闻' : (entries && entries[0] ? String(entries[0].title).slice(0, 2) : '');
      await fillSel('#pgPaletteInput', keyword);
      await sleep(500);
      const st2 = await paletteState();
      const filteredTitles = await ev("(()=>Array.from(document.querySelectorAll('#pgPaletteList [role=\"option\"]')).map(r=>(r.textContent||'').replace(/\\s+/g,' ').trim().slice(0,60)))()");
      await shot('palette-filtered');
      check('03-palette-open-filter', 'Ctrl+K 打开、↓/↑ 移动选中项、过滤收窄',
        st1.show && total > 5 && stArrow.activeDesc !== st1.activeDesc && st2.show && st2.rows >= 1 && st2.rows < total,
        'total=' + total + ' keyword=' + keyword + ' rowsAfterFilter=' + st2.rows + ' titles=' + JSON.stringify(filteredTitles) + ' activeDesc=' + st1.activeDesc + '->down:' + stArrow.activeDesc);
      await key('Escape', 'Escape');
      await sleep(400);
      const st4 = await paletteState();
      check('04-palette-esc', 'Esc 关闭命令面板且焦点离开输入框',
        !st4.show && st4.focusId !== 'pgPaletteInput',
        'show=' + st4.show + ' focusId=' + st4.focusId);
    }

    /* Tab 预览实例速览：先过滤到该实例条目（与旧 smoke 场景同一路径），再按 Tab。 */
    {
      const heroName = await ev("(()=>{const e=document.querySelector('#instHeroTitle');return e?e.textContent.trim():'';})()");
      await key('k', 'KeyK', 2);
      await waitEv("(()=>{const l=document.querySelector('#pgPaletteLayer');return !!(l&&l.classList.contains('show'));})()", 8000);
      await sleep(300);
      if (heroName) {
        await fillSel('#pgPaletteInput', heroName);
        await sleep(500);
      }
      await key('Tab', 'Tab');
      await waitEv("(()=>{const h=document.querySelector('#modalHost');return !!(h&&!h.hidden&&h.dataset.inspector==='true'&&h.querySelector('#inspectorTitle'));})()", 8000);
      await sleep(350);
      const ins = await ev("(()=>{const m=document.querySelector('#modalHost .pg-inspector');const r=m?m.getBoundingClientRect():null;return {title:(document.querySelector('#inspectorTitle')||{}).textContent||'',w:r?Math.round(r.width):0,paletteShow:document.querySelector('#pgPaletteLayer').classList.contains('show')};})()");
      await shot('inspector-from-palette-tab');
      check('05-palette-tab-preview', '命令面板 Tab 打开实例速览且面板关闭',
        ins.title.length > 0 && (!heroName || ins.title === heroName) && ins.w === 408 && !ins.paletteShow,
        'heroName=' + heroName + ' title=' + ins.title + ' w=' + ins.w + ' paletteShow=' + ins.paletteShow);
      if (!String(ins.title || '').length) report.seedInstance.titleAtBoot = ins.title;
      await key('Escape', 'Escape');
      await sleep(500);
    }

    /* Enter 执行：过滤到皮肤视图并回车，应切换到 skins。 */
    {
      await key('k', 'KeyK', 2);
      await waitEv("(()=>{const l=document.querySelector('#pgPaletteLayer');return !!(l&&l.classList.contains('show'));})()", 8000);
      await sleep(300);
      await fillSel('#pgPaletteInput', '皮肤');
      await sleep(500);
      await key('Enter', 'Enter');
      await sleep(800);
      const st = await ev("(()=>{const a=document.querySelector('.nav-item.active');const l=document.querySelector('#pgPaletteLayer');return {active:a?a.dataset.nav:'',paletteShow:l.classList.contains('show')};})()");
      await shot('palette-enter-skins');
      check('06-palette-enter', '过滤后 Enter 执行并切到对应视图',
        st.active === 'skins' && !st.paletteShow,
        'active=' + st.active + ' paletteShow=' + st.paletteShow);
      await navTo('installations');
      await sleep(600);
    }

    /* 经顶栏菜单打开面板、Esc 后焦点回 #btnTopbarMenu。 */
    {
      await clickSel('#btnTopbarMenu');
      await sleep(400);
      await clickSel('[data-topbar-action="palette"]');
      await waitEv("(()=>{const l=document.querySelector('#pgPaletteLayer');return !!(l&&l.classList.contains('show'));})()", 8000);
      await sleep(300);
      await key('Escape', 'Escape');
      await sleep(450);
      const st = await paletteState();
      check('07-palette-focus-return', '顶栏菜单路径打开、Esc 后焦点归还触发按钮',
        !st.show && st.focusId === 'btnTopbarMenu',
        'show=' + st.show + ' focusId=' + st.focusId);
    }

    /* ---------- ④ 灵动岛（先测，删除实例前状态更接近日常） ---------- */
    {
      await ev("(()=>{SG.island.setDownloadTasks([{id:'t34-dl-1',name:'Minecraft 1.21.5',status:'downloading',progress:42}]);return true;})()");
      await waitEv("(()=>{const e=document.querySelector('#pgIslandHost .pg-island[data-kind=\"download\"]');return !!e;})()", 8000);
      await sleep(500);
      const geom = () => ev("(()=>{const isl=document.querySelector('#pgIslandHost .pg-island');if(!isl)return null;const pill=isl.querySelector('.pg-island-pill');const ir=isl.getBoundingClientRect();const pr=pill?pill.getBoundingClientRect():ir;const navs=Array.from(document.querySelectorAll('.nav-item[data-nav]')).filter(n=>{const r=n.getBoundingClientRect();return r.width>0&&r.height>0;});const overlap=navs.some(n=>{const r=n.getBoundingClientRect();return !(ir.right<=r.left||ir.left>=r.right||ir.bottom<=r.top||ir.top>=r.bottom);});return {kind:isl.dataset.kind,expanded:isl.dataset.expanded,pillH:Math.round(pr.height),islandW:Math.round(ir.width),islandH:Math.round(ir.height),navCount:navs.length,overlap};})()");
      const g1 = await geom();
      await shot('island-download-collapsed');
      await clickSel('#pgIslandHost .pg-island-pill');
      await sleep(600);
      let g2 = await geom();
      if (!g2 || g2.expanded !== 'true') {
        await ev("(()=>{SG.island.expand(true);return true;})()");
        await sleep(500);
        g2 = await geom();
      }
      await shot('island-download-expanded');
      check('08-island-download', '灵动岛下载态收起高约36px、展开不与7导航重叠',
        g1 && g1.kind === 'download' && g1.expanded === 'false' && g1.pillH >= 30 && g1.pillH <= 44 && g1.navCount === 7 && g1.overlap === false &&
        g2 && g2.expanded === 'true' && g2.navCount === 7 && g2.overlap === false,
        'collapsed=' + JSON.stringify(g1) + ' expanded=' + JSON.stringify(g2));
      await ev("(()=>{SG.island.collapse();SG.island.setDownloadTasks([]);SG.island.notify({id:'t34-n1',kind:'notice',title:'更新检查完成',detail:'当前已是最新版本',ttlMs:0});return true;})()");
      await waitEv("(()=>{const e=document.querySelector('#pgIslandHost .pg-island[data-kind=\"notice\"]');return !!e;})()", 8000);
      await sleep(400);
      await shot('island-notice');
      const g3 = await geom();
      check('09-island-notice', '灵动岛通知态显示', !!g3 && g3.kind === 'notice', 'geom=' + JSON.stringify(g3));
      await ev("(()=>{SG.island.clearAll();return true;})()");
      await sleep(400);
    }

    /* ---------- ③ 实例速览删除嵌套确认三路 + 确认删除 ---------- */
    {
      const openInspector = async () => {
        await navTo('installations');
        await sleep(500);
        await clickSel('.side-inst-inspect[data-inspect-id="' + instId + '"]');
        await waitEv("(()=>{const h=document.querySelector('#modalHost');return !!(h&&!h.hidden&&h.dataset.inspector==='true'&&h.querySelector('#inspectorTitle'));})()", 8000);
        await sleep(300);
      };
      const confirmGoneInspectorBack = async () => ev("(()=>{const h=document.querySelector('#modalHost');return {hostHidden:h.hidden,inspector:h.dataset.inspector||'',hasTitle:!!h.querySelector('#inspectorTitle'),hasConfirm:!!h.querySelector('#dConfirmCancel'),activeId:document.activeElement?document.activeElement.id:''};})()");
      const waitConfirm = () => waitEv("(()=>{const h=document.querySelector('#modalHost');return !!(h&&!h.hidden&&h.querySelector('#dConfirmCancel'));})()", 8000);

      await openInspector();
      const title0 = await ev("(()=>document.querySelector('#inspectorTitle').textContent)()");
      await clickSel('#inspectorDelete');
      await waitConfirm();
      await sleep(300);
      await shot('inspector-delete-confirm');
      const nested = await ev("(()=>{const h=document.querySelector('#modalHost');return {nested:!!h.querySelector('[data-app-confirm=\"nested\"]'),cancelText:(h.querySelector('#dConfirmCancel')||{}).textContent||''};})()");
      await key('Escape', 'Escape');
      await sleep(600);
      const afterEsc = await confirmGoneInspectorBack();
      check('10-inspector-delete-esc', '速览删除嵌套确认 Esc 恢复抽屉与焦点',
        nested.nested && !afterEsc.hasConfirm && afterEsc.inspector === 'true' && afterEsc.hasTitle && afterEsc.activeId === 'inspectorDelete',
        'title=' + title0 + ' nested=' + nested.nested + ' afterEsc=' + JSON.stringify(afterEsc));
      await shot('inspector-restored-after-esc');

      /* 遮罩路径：点嵌套确认层左上角空白处。 */
      await clickSel('#inspectorDelete');
      await waitConfirm();
      await sleep(300);
      const maskPt = await ev("(()=>{const o=document.querySelector('#modalHost [data-app-confirm=\"nested\"]')||document.querySelector('#modalHost');const r=o.getBoundingClientRect();return {x:r.x+6,y:r.y+6};})()");
      await clickAtPoint(maskPt.x, maskPt.y);
      await sleep(600);
      const afterMask = await confirmGoneInspectorBack();
      check('11-inspector-delete-mask', '速览删除嵌套确认遮罩恢复抽屉与焦点',
        !afterMask.hasConfirm && afterMask.inspector === 'true' && afterMask.hasTitle && afterMask.activeId === 'inspectorDelete',
        'maskPt=' + JSON.stringify(maskPt) + ' after=' + JSON.stringify(afterMask));

      /* 取消按钮路径。 */
      await clickSel('#inspectorDelete');
      await waitConfirm();
      await sleep(200);
      await clickSel('#dConfirmCancel');
      await sleep(600);
      const afterCancel = await confirmGoneInspectorBack();
      check('12-inspector-delete-cancel', '速览删除嵌套确认取消恢复抽屉与焦点',
        !afterCancel.hasConfirm && afterCancel.inspector === 'true' && afterCancel.hasTitle && afterCancel.activeId === 'inspectorDelete',
        'after=' + JSON.stringify(afterCancel));

      /* 确认删除路径。 */
      await clickSel('#inspectorDelete');
      await waitConfirm();
      await sleep(200);
      await clickSel('#dConfirmOk');
      /* 删除后页面会重渲染工作台，探针页内兜底回传错误文本，并轮询至终态：
         注意删掉唯一实例后应用可能自动重建新的默认实例（新 id），故按旧 id 是否仍在侧栏判定。 */
      const probeExpr = "(()=>{try{const h=document.querySelector('#modalHost');const ids=Array.from(document.querySelectorAll('.side-inst-inspect[data-inspect-id]')).map(e=>e.getAttribute('data-inspect-id'));return {hostExists:!!h,hostHidden:h?h.hidden:null,inspector:h?(h.dataset.inspector||''):null,hasTitle:h?!!h.querySelector('#inspectorTitle'):null,sidebarIds:ids,oldStill:ids.indexOf('__INSTID__')>=0};}catch(e){return {error:String(e&&e.message||e)};}})()".replace('__INSTID__', instId);
      let afterOk = null;
      for (let i = 0; i < 40; i++) {
        try { afterOk = await ev(probeExpr); } catch { /* 重渲染瞬时求值失败，下一轮再读 */ }
        if (afterOk && !afterOk.error && afterOk.hostHidden && afterOk.inspector === '' && !afterOk.hasTitle && !afterOk.oldStill) break;
        await sleep(300);
      }
      if (!afterOk) afterOk = { error: 'probe-null', hostHidden: false, inspector: '?', hasTitle: true, oldStill: true, sidebarIds: [] };
      await shot('after-inspector-delete');
      check('13-inspector-delete-confirm', '确认后关闭抽屉并删除目标实例',
        !afterOk.error && afterOk.hostHidden && afterOk.inspector === '' && !afterOk.hasTitle && !afterOk.oldStill,
        'oldId=' + instId + ' after=' + JSON.stringify(afterOk));
    }

    /* ---------- ⑤ 设置 9 子分区 + 搜索 + 清理缓存确认两路 ---------- */
    {
      await navTo('settings');
      await waitEv("(()=>{const v=document.getElementById('view-settings');return !!(v&&!v.hidden);})()", 8000);
      await sleep(600);
      const subs = await ev("(()=>Array.from(document.querySelectorAll('.settings-subnav [data-sub]')).map(b=>b.dataset.sub))()");
      const expectSubs = ['appearance', 'java', 'download', 'account', 'ai', 'update', 'storage', 'logs', 'advanced'];
      const visited = [];
      for (const sub of expectSubs) {
        await clickSel('.settings-subnav [data-sub="' + sub + '"]');
        await sleep(350);
        const cur = await ev("(()=>{const cur=document.querySelector('.settings-subnav [aria-current=\"page\"]');const sec=document.getElementById('set-" + sub + "');return {cur:cur?cur.dataset.sub:'',secVisible:!!(sec&&!sec.hidden&&sec.getBoundingClientRect().height>0)};})()");
        if (cur.cur === sub && cur.secVisible) visited.push(sub);
      }
      await shot('settings-appearance');
      check('14-settings-subs', '设置 9 子分区逐一可达且内容区切换',
        JSON.stringify(subs) === JSON.stringify(expectSubs) && visited.length === 9,
        'subs=' + JSON.stringify(subs) + ' visited=' + JSON.stringify(visited));

      await clickSel('.settings-subnav [data-sub="appearance"]');
      await sleep(350);
      await fillSel('#settingsSearch', '主题');
      await sleep(600);
      const searchSt = await ev("(()=>{const sec=document.getElementById('set-appearance');const btn=document.querySelector('#btnOpenThemeStudio');return {q:document.querySelector('#settingsSearch').value,appearanceVisible:!!(sec&&!sec.hidden),btnVisible:!!(btn&&btn.getBoundingClientRect().width>0)};})()");
      await shot('settings-search-theme');
      check('15-settings-search', '设置搜索命中主题分区',
        searchSt.q === '主题' && searchSt.appearanceVisible && searchSt.btnVisible,
        JSON.stringify(searchSt));
      await ev("(()=>{const i=document.querySelector('#settingsSearch');i.value='';i.dispatchEvent(new Event('input',{bubbles:true}));return true;})()");
      await sleep(400);

      await clickSel('.settings-subnav [data-sub="storage"]');
      await sleep(400);
      await clickSel('#btnCleanCache');
      await waitEv("(()=>{const h=document.querySelector('#modalHost');return !!(h&&!h.hidden&&h.querySelector('#dConfirmCancel'));})()", 8000);
      await sleep(300);
      await shot('settings-clean-confirm');
      await clickSel('#dConfirmCancel');
      await sleep(600);
      const afterCancel = await ev("(()=>{const h=document.querySelector('#modalHost');const v=document.getElementById('view-settings');return {hostHidden:h.hidden,settingsVisible:!!(v&&!v.hidden)};})()");
      check('16-settings-confirm-cancel', '清理缓存应用内确认取消路径关闭且设置页保留',
        afterCancel.hostHidden && afterCancel.settingsVisible, JSON.stringify(afterCancel));

      await clickSel('#btnCleanCache');
      await waitEv("(()=>{const h=document.querySelector('#modalHost');return !!(h&&!h.hidden&&h.querySelector('#dConfirmOk'));})()", 8000);
      await sleep(200);
      await clickSel('#dConfirmOk');
      await sleep(1000);
      const afterOk = await ev("(()=>{const h=document.querySelector('#modalHost');const sec=document.getElementById('set-storage');return {hostHidden:h.hidden,storageText:sec?sec.innerText.replace(/\\s+/g,' ').slice(0,120):''};})()");
      await shot('settings-after-clean');
      check('17-settings-confirm-ok', '清理缓存应用内确认路径执行后弹窗关闭',
        afterOk.hostHidden === true, JSON.stringify(afterOk));
    }

    /* ---------- ⑧ 新闻终态与图片环境限制记录 ---------- */
    {
      await navTo('news');
      await sleep(500);
      let terminal = false;
      try {
        terminal = await waitEv("(()=>{const c=document.querySelector('#newsViewContent');if(!c)return false;return !!(c.querySelector('.news-full-card')||c.querySelector('.news-error-state')||c.querySelector('.empty-state'));})()", 20000);
      } catch { terminal = false; }
      await sleep(1500);
      session.scanNotifications();
      const news = await ev("(()=>{const c=document.querySelector('#newsViewContent');const cards=c?c.querySelectorAll('.news-full-card').length:0;const failed=c?c.querySelectorAll('[data-news-art-id].news-art-failed').length:0;const pending=c?Array.from(c.querySelectorAll('[data-news-art-id]')).filter(s=>!s.querySelector('img')&&!s.classList.contains('news-art-failed')).length:0;return {cards,failed,pending};})()");
      await shot('news-terminal');
      check('18-news-terminal', '新闻页落地终态（卡片/空态/错误态之一）并记录图片失败计数',
        terminal === true,
        'news=' + JSON.stringify(news) + ' newsImageResponses=' + JSON.stringify(session.newsImageResponses.slice(0, 12)) + ' totalNewsImageResp=' + session.newsImageResponses.length);
      report.newsImageResponses = session.newsImageResponses.slice();
    }

    /* ---------- ⑥ 主题工作室新建/应用/亮色切换（重启前） ---------- */
    let themeId = '';
    let bgLightBefore = '';
    {
      await navTo('settings');
      await sleep(500);
      await clickSel('.settings-subnav [data-sub="appearance"]');
      await sleep(400);
      await clickSel('#btnOpenThemeStudio');
      await waitEv("(()=>{const h=document.querySelector('#modalHost');return !!(h&&!h.hidden&&(h.dataset.themeStudio==='true'||h.querySelector('#themeStudioBody')));})()", 8000);
      await sleep(800);
      await shot('theme-studio-list');
      const createSel = await ev("(()=>{return document.querySelector('#themeBtnCreateFirst')?'#themeBtnCreateFirst':(document.querySelector('#themeBtnCreate')?'#themeBtnCreate':'');})()");
      if (!createSel) throw new Error('主题工作室找不到新建入口');
      await clickSel(createSel);
      await waitEv("(()=>!!document.querySelector('#themeEditor'))()", 8000);
      await sleep(400);
      await fillSel('#themeEditName', 'T34验收主题');
      await sleep(250);
      await clickSel('#themeModePair');
      await sleep(350);
      await clickSel('#themeVariantDark');
      await sleep(300);
      await fillSel('#themeColorHex_accent', '#4da3ff');
      await sleep(400);
      const saveEnabled = await ev("(()=>{const b=document.querySelector('#themeBtnSave');return !!(b&&!b.disabled);})()");
      await shot('theme-editor-pair');
      if (!saveEnabled) throw new Error('主题保存按钮仍禁用（名称/颜色未通过校验）');
      await clickSel('#themeBtnSave');
      await sleep(1500);
      const applied = await ev("(()=>SG.api.getThemeProfiles())()");
      const profiles = (applied && applied.profiles) || [];
      const mine = profiles.find((p) => String(p.name || '').indexOf('T34验收主题') >= 0);
      themeId = mine ? mine.id : '';
      const selectedValid = !!(applied && themeId && applied.selectedId === themeId);
      await shot('theme-created-dark');
      const bgDark = await ev("(()=>getComputedStyle(document.documentElement).getPropertyValue('--bg').trim())()");
      const toggleSel = themeId ? '[data-theme-toggle-variant="' + themeId + '"]' : '';
      let variantOk = false;
      let bgLight = '';
      if (toggleSel) {
        await clickSel(toggleSel);
        await sleep(900);
        bgLight = await ev("(()=>getComputedStyle(document.documentElement).getPropertyValue('--bg').trim())()");
        const variant = await ev("(()=>document.documentElement.getAttribute('data-theme-variant')||'')()");
        variantOk = variant === 'light';
        bgLightBefore = bgLight;
      }
      await shot('theme-light-variant');
      check('19-theme-create-apply', '主题工作室新建成对主题并应用、切换亮色变体生效',
        selectedValid && variantOk,
        'themeId=' + themeId + ' selectedId=' + (applied && applied.selectedId) + ' profiles=' + profiles.length + ' bgDark=' + bgDark + ' bgLight=' + bgLight + ' variantOk=' + variantOk);
      report.themeBeforeRestart = { id: themeId, selectedId: applied && applied.selectedId, bgDark, bgLight };
      await clickSel('#themeStudioClose');
      await sleep(600);
    }

    /* ---------- 进程完全重启后主题持久化 ---------- */
    scanErrors(session, report);
    session.cdp.close();
    killTree(session.child);
    await sleep(1200);
    session = await launch(workRoot, appName, args.timeoutSec);
    console.log('[interactions] launch2(after restart) api=' + session.apiPort + ' debug=' + session.debugPort);
    await sleep(800);
    {
      const after = await ev("(()=>SG.api.getThemeProfiles())()");
      const variant = await ev("(()=>document.documentElement.getAttribute('data-theme-variant')||'')()");
      const bgLight2 = await ev("(()=>getComputedStyle(document.documentElement).getPropertyValue('--bg').trim())()");
      await shot('theme-after-restart');
      check('20-theme-restart-persist', '完全重启后选中主题与亮色变体保持一致',
        !!(after && themeId && after.selectedId === themeId) && variant === 'light' && bgLight2 === bgLightBefore,
        'selectedId=' + (after && after.selectedId) + ' variant=' + variant + ' bgBefore=' + bgLightBefore + ' bgAfter=' + bgLight2);
      report.themeAfterRestart = { selectedId: after && after.selectedId, variant, bgLight: bgLight2 };
    }

    /* ---------- ⑦ 窄窗 1180×820 与高 DPI deviceScaleFactor=2 ---------- */
    {
      const measure = async (label) => {
        const out = {};
        for (const view of ['installations', 'settings']) {
          await navTo(view);
          await sleep(700);
          out[view] = await ev("(()=>{const de=document.documentElement;const navs=Array.from(document.querySelectorAll('.nav-item[data-nav]')).filter(n=>{const r=n.getBoundingClientRect();return r.width>0&&r.height>0;});const tb=document.querySelector('#titleBar');const tr=tb?tb.getBoundingClientRect():null;return {innerW:innerWidth,innerH:innerHeight,dpr:devicePixelRatio,overflow:de.scrollWidth-innerWidth,navVisible:navs.length,topbarVisible:!!(tr&&tr.width>0)};})()");
        }
        const ok = ['installations', 'settings'].every((v) => out[v] && out[v].overflow === 0 && out[v].navVisible === 7 && out[v].topbarVisible);
        return { out, ok };
      };
      await session.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });
      await sleep(900);
      const narrow = await measure('narrow');
      await navTo('installations');
      await sleep(500);
      await shot('narrow-1180-installations');
      await navTo('settings');
      await sleep(500);
      await shot('narrow-1180-settings');
      check('21-narrow-1180', '窄窗 1180×820 两屏无横向溢出、7导航与顶栏可见',
        narrow.ok && narrow.out.installations.innerW === 1180,
        JSON.stringify(narrow.out));

      await session.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1180, height: 820, deviceScaleFactor: 2, mobile: false });
      await sleep(900);
      const hidpi = await measure('hidpi');
      await navTo('installations');
      await sleep(500);
      await shot('hidpi-dsf2-installations');
      await navTo('settings');
      await sleep(500);
      await shot('hidpi-dsf2-settings');
      check('22-hidpi-dsf2', '高DPI deviceScaleFactor=2 两屏无溢出且 dpr≈2 生效',
        hidpi.ok && Math.abs(hidpi.out.installations.dpr - 2) < 0.01 && Math.abs(hidpi.out.settings.dpr - 2) < 0.01,
        JSON.stringify(hidpi.out));
      await session.cdp.send('Emulation.clearDeviceMetricsOverride').catch(() => { });
      await sleep(600);
      report.metrics = { narrow: narrow.out, hidpi: hidpi.out };
    }

    scanErrors(session, report);
    /* Log 错误中只把非新闻图/图标/外观类的本机错误计为失败（与十视图分类口径一致）。 */
    const fatalLog = report.logErrors.filter((e) => !/news-image|content\/icon|favicon/.test(e.url || ''));
    check('23-runtime-clean', '全程无未捕获异常/console.error/本机资源错误',
      report.exceptions.length === 0 && report.consoleErrors.length === 0 && fatalLog.length === 0,
      'exceptions=' + report.exceptions.length + ' consoleErrors=' + report.consoleErrors.length + ' logErrors=' + report.logErrors.length + ' fatalLog=' + JSON.stringify(fatalLog.slice(0, 5)));
  } catch (e) {
    report.problems.push('致命错误: ' + (e && e.message ? e.message : String(e)));
    console.error('[interactions] FATAL ' + (e && e.stack ? e.stack : e));
    try { if (session) await shot('fatal-'+Date.now()); } catch { /* ignore */ }
  } finally {
    if (session) {
      try { scanErrors(session, report); } catch { /* ignore */ }
      try { session.cdp.close(); } catch { /* ignore */ }
      killTree(session.child);
    }
    await sleep(600);
    if (!args.keep) {
      try { fs.rmSync(workRoot, { recursive: true, force: true }); } catch { /* ignore */ }
    } else {
      report.keptWorkDir = workRoot;
    }
  }

  const failed = report.steps.filter((s) => !s.ok);
  report.verdict = failed.length === 0 && report.problems.length === 0 ? 'PASS' : 'FAIL';
  report.summary = { steps: report.steps.length, failed: failed.length, exceptions: report.exceptions.length, consoleErrors: report.consoleErrors.length, logErrors: report.logErrors.length };
  const serialized = JSON.stringify(report, null, 2);
  if (args.json) {
    fs.mkdirSync(path.dirname(path.resolve(args.json)), { recursive: true });
    fs.writeFileSync(path.resolve(args.json), serialized, 'utf8');
  }
  console.log('');
  console.log('INTERACTIONS RESULT=' + report.verdict + ' steps=' + (report.steps.length - failed.length) + '/' + report.steps.length + ' exceptions=' + report.exceptions.length + ' consoleErrors=' + report.consoleErrors.length);
  if (report.problems.length) {
    console.log('问题:');
    for (const p of report.problems) console.log('  - ' + p);
  }
  process.exit(report.verdict === 'PASS' ? 0 : 1);
}

if (require.main === module) {
  main().catch((e) => { console.error('[interactions] 致命错误: ' + (e && e.stack ? e.stack : e)); process.exit(2); });
}

module.exports = { parseArgs };
