#!/usr/bin/env node
/*
 * verify-ui-content-covers-live.cjs —— 真机验「发现资源」封面位（素材层第一轮）。
 *
 * 断言（真实 LocalApi + 真实 WebView2，无 mock）：
 *   1. v2 外壳就绪，能进「发现资源」；
 *   2. 真实搜索出 ≥1 行，且每行都有封面槽（数量 1:1，不漏行）；
 *   3. 封面图全部走本机受保护端点 `/api/content/icon`，DOM 里没有远端 http(s) 地址；
 *   4. 封面图 `loading="lazy"` + `decoding="async"`（懒加载不阻塞列表）；
 *   5. 至少一张封面真的加载成功（`data-cover-state="loaded"` + naturalWidth>0），
 *      且成功后再点同一行，详情封面位仍在；
 *   6. 失败回退：把一张封面的 src 改成坏端点 → 状态转 `missing`、`<img>` 被移除、
 *      不出现破图（退回标题首字占位）；
 *   7. 实例封面位（侧栏 + 标题区）都在；
 *   8. 全程零未捕获异常；截图两张（列表 / 详情）。
 *
 * 用法：node scripts/verify-ui-content-covers-live.cjs --app <EXE> [--out dir] [--json report.json]
 * 退出码：0 全 PASS / 1 有 FAIL / 2 用法错误。
 * 未覆盖：CurseForge 来源的封面（需 API Key）；实例封面图（后端目前不提供实例封面字段，只有槽位）。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { connectCdp } = require('./verify-ui-pages-live.cjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const quiet = (cmd, args) => { try { require('child_process').spawnSync(cmd, args, { stdio: 'ignore' }); } catch { } };

function parseArgs(argv) {
	const out = { app: null, out: null, json: null };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--app') out.app = argv[++i];
		else if (a === '--out') out.out = argv[++i];
		else if (a === '--json') out.json = argv[++i];
	}
	return out;
}

async function freePort() {
	return new Promise((resolve) => { const s = net.createServer(); s.unref(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (!args.app) { console.error('用法: node scripts/verify-ui-content-covers-live.cjs --app <EXE> [--out dir] [--json report.json]'); process.exit(2); }
	const exe = path.resolve(args.app);
	if (!fs.existsSync(exe)) { console.error('找不到发布产物: ' + exe); process.exit(2); }
	const outDir = path.resolve(args.out || path.join(process.cwd(), 'evidence', 'content-covers'));
	fs.mkdirSync(outDir, { recursive: true });

	const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), '松光 封面 '));
	fs.copyFileSync(exe, path.join(workRoot, 'Pineglow.Launcher.exe'));
	fs.writeFileSync(path.join(workRoot, 'portable.flag'), 'portable');
	fs.mkdirSync(path.join(workRoot, 'extract'), { recursive: true });

	const checks = [];
	const gaps = [];
	const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail: String(detail || '') }); console.log(`${ok ? '[OK  ]' : '[FAIL]'} ${name} :: ${detail || ''}`); };
	const gap = (name, detail) => { gaps.push({ name, detail: String(detail || '') }); console.log(`[GAP ] ${name} :: ${detail || ''}`); };

	const apiPort = await freePort();
	const debugPort = await freePort();
	const env = { ...process.env, PINEGLOW_API_PORT: String(apiPort), PINEGLOW_WEBVIEW_DEBUG: String(debugPort), DOTNET_BUNDLE_EXTRACT_BASE_DIR: path.join(workRoot, 'extract') };
	delete env.PINEGLOW_UI_DIR;
	const child = spawn(path.join(workRoot, 'Pineglow.Launcher.exe'), [], { cwd: workRoot, stdio: 'ignore', detached: true, env });
	child.unref();

	let ws = null;
	try {
		let wsUrl = null;
		for (let i = 0; i < 90 && !wsUrl; i++) {
			await sleep(500);
			try {
				const r = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
				const page = (await r.json()).find((t) => t.type === 'page' && typeof t.webSocketDebuggerUrl === 'string' && String(t.url || '').includes('127.0.0.1'));
				if (page) wsUrl = page.webSocketDebuggerUrl;
			} catch { }
		}
		if (!wsUrl) throw new Error('CDP 未就绪（debugPort=' + debugPort + '）');
		ws = await connectCdp(wsUrl);
		await ws.send('Runtime.enable');
		await ws.send('Page.enable');
		const ev = async (expr) => { const r = await ws.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r && r.result ? r.result.value : undefined; };
		const waitFor = async (expr, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if ((await ev(expr)) === true) return true; await sleep(300); } return false; };
		const shot = async (name) => { const { data } = await ws.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(outDir, name), Buffer.from(data, 'base64')); };

		await ev("(function(){window.__pgProbeErrors=[];window.addEventListener('error',function(e){window.__pgProbeErrors.push(String((e&&e.message)||e));});window.addEventListener('unhandledrejection',function(e){window.__pgProbeErrors.push('rejection:'+String(e&&e.reason));});return true;})()");

		const ready = await waitFor("!!(document.querySelector('#v2Stage') && document.querySelector('[data-v2-nav]') && window.__pgV2 && typeof window.__pgV2.nav === 'function')", 45000);
		check('应用就绪（v2 外壳 + 导航）', ready, ready ? 'ready' : 'timeout');
		if (!ready) throw new Error('应用未就绪');

		await ev("window.__pgV2.nav('content')");
		const viewOk = await waitFor("!!document.querySelector('#v2ContentView')", 10000);
		check('进入「发现资源」视图', viewOk, viewOk ? '#v2ContentView' : 'missing');

		// 真实搜索：等真实行（Modrinth 上游），超时记 GAP 而不是 PASS
		const rowsOk = await waitFor("document.querySelectorAll('#v2ContentList [data-content-id]').length > 0", 60000);
		if (!rowsOk) {
			// 失败时把页面自己的说法一并记下（错误态文本 / STATE.content.error），避免只写「超时」
			const why = await ev("(()=>{const s=window.__pgV2.getState();const c=s.content;const el=document.querySelector('#v2ContentList');return JSON.stringify({error:c&&c.error,loading:!!(c&&c.loading),notice:c&&c.notice,items:(c&&c.items||[]).length,activeView:s.activeView,hosts:[...document.querySelectorAll('[data-v2-view]')].map(x=>x.getAttribute('data-v2-view')),hasContentView:!!document.querySelector('#v2ContentView'),listText:(el?el.textContent.slice(0,120):''),listExists:!!el});})()").catch(() => 'n/a');
			gap('真实搜索未返回行（上游不可达或超时）', '60s 内 0 行；' + why);
		}
		const rows = await ev("document.querySelectorAll('#v2ContentList [data-content-id]').length");
		check('列表渲染出真实行', rows > 0, 'rows=' + rows);

		if (rows > 0) {
			const slots = await ev("document.querySelectorAll('#v2ContentList [data-cover-slot=\"content-row\"]').length");
			check('每行都有封面槽（1:1）', slots === rows, `行=${rows} 槽=${slots}`);

			const lazy = await ev("(()=>{const imgs=[...document.querySelectorAll('#v2ContentList img[data-cover-img]')];return imgs.length>0 && imgs.every(i=>i.getAttribute('loading')==='lazy' && i.getAttribute('decoding')==='async');})()");
			check('封面图懒加载 + 异步解码', lazy, lazy ? 'all lazy/async' : 'attr missing');

			const localOnly = await ev("(()=>{const imgs=[...document.querySelectorAll('#v2ContentList img[data-cover-img]')];return imgs.length>0 && imgs.every(i=>{const s=i.getAttribute('src')||'';return s.indexOf('/api/content/icon')===0 && !/^https?:/.test(s);});})()");
			check('封面只走本机端点（DOM 无远端 http(s)）', localOnly, localOnly ? 'local only' : 'remote src found');

			const loaded = await waitFor("(()=>{const imgs=[...document.querySelectorAll('#v2ContentList img[data-cover-img]')];return imgs.some(i=>i.complete && i.naturalWidth>0);})()", 30000);
			const loadedCount = await ev("document.querySelectorAll('#v2ContentList [data-cover-state=\"loaded\"]').length");
			check('至少一张封面真的从本机端点加载成功', loaded, `loadedSlots=${loadedCount}`);
			// 懒加载会随滚动/时间逐步补齐：等 8s 再数一次，只要求不减少（不强求一次全部到齐）
			await sleep(8000);
			const loadedLater = await ev("document.querySelectorAll('#v2ContentList [data-cover-state=\"loaded\"]').length");
			const missingLater = await ev("document.querySelectorAll('#v2ContentList [data-cover-state=\"missing\"]').length");
			check('封面随懒加载逐步补齐（数量不回退）', loadedLater >= loadedCount, `t0=${loadedCount} t+8s=${loadedLater} missing=${missingLater}`);
			await shot('01-content-covers.png');

			// 点第一行 → 详情封面位
			const clicked = await ev("(()=>{const b=document.querySelector('#v2ContentList [data-content-id]');if(!b) return false;b.click();return true;})()");
			check('点击第一行打开详情', clicked, clicked ? 'clicked' : 'row missing');
			const detailSlot = await waitFor("!!document.querySelector('#v2ContentDetail [data-cover-slot=\"content-detail\"]')", 10000);
			check('详情有 52px 封面位', detailSlot, detailSlot ? 'present' : 'missing');
			await shot('02-content-detail-cover.png');

			// 失败回退：故意打断一张封面
			/*
			 * 失败回退：用生产 binder 在页面里单独立一个封面槽 + 必失败的地址（缺 token → 401）。
			 * 不能直接改列表里的 img：列表会因翻译/轮询重渲染，注入的 src 会被新节点覆盖，
			 * 这样验到的是重渲染而不是回退逻辑。此处宿主节点归脚本自己所有，不受 renderStage 影响。
			 */
			const fallback = await ev(`(async function(){
				const host = document.createElement('div');
				host.setAttribute('data-cover-probe','1');
				host.innerHTML = '<span class="v2-inst-glyph v2-cover" data-cover-state="loading"><span class="v2-cover-ph">F</span>'
					+ '<img data-cover-img alt="" src="/api/content/icon?source=modrinth&category=mod&projectId=mcpvp&token=invalid"></span>';
				document.querySelector('#v2Stage').appendChild(host);
				if (window.__pgV2 && typeof window.__pgV2.bindCovers === 'function') window.__pgV2.bindCovers(host);
				const slot = host.querySelector('[data-cover-state]');
				const deadline = Date.now() + 8000;
				while (Date.now() < deadline) {
					if (slot && slot.getAttribute('data-cover-state') === 'missing') break;
					await new Promise(r => setTimeout(r, 120));
				}
				const state = slot ? slot.getAttribute('data-cover-state') : 'no-slot';
				const imgLeft = !!host.querySelector('img[data-cover-img]');
				const phText = host.querySelector('.v2-cover-ph') ? host.querySelector('.v2-cover-ph').textContent : '';
				return { hasBinder: !!(window.__pgV2 && typeof window.__pgV2.bindCovers === 'function'), state, imgLeft, phText };
			})()`);
			check('生产 binder 暴露给真机脚本（__pgV2.bindCovers）', fallback && fallback.hasBinder, fallback ? 'hasBinder=' + fallback.hasBinder : 'no result');
			check('失败回退：坏封面转 missing 且破图被移除', fallback && fallback.state === 'missing' && fallback.imgLeft === false,
				fallback ? `state=${fallback.state} imgLeft=${fallback.imgLeft} 占位=${fallback.phText}` : 'no result');
			await shot('03-cover-fallback.png');
			await ev("(()=>{const h=document.querySelector('[data-cover-probe]');if(h)h.remove();return true;})()");
		}

		// 实例封面位（侧栏 + 标题区）
		await ev("window.__pgV2.nav('instance')");
		await sleep(700);
		const sidebarSlot = await ev("!!document.querySelector('#v2InstList [data-cover-slot=\"instance-sidebar\"]')");
		const headerSlot = await ev("!!document.querySelector('[data-cover-slot=\"instance-header\"]')");
		check('侧栏实例行有封面位', sidebarSlot, sidebarSlot ? 'present' : 'missing');
		check('实例标题区有封面位', headerSlot, headerSlot ? 'present' : 'missing');
		await shot('04-instance-cover-slot.png');

		const errors = await ev("(window.__pgProbeErrors||[]).length").catch(() => -1);
		check('全程无未捕获异常', errors === 0, 'errors=' + errors);
	} catch (e) {
		check('脚本异常', false, String((e && e.message) || e));
	} finally {
		try { if (ws && ws.send) await ws.send('Browser.close'); } catch { }
		await sleep(1200);
		try { quiet('taskkill', ['/PID', String(child.pid), '/T', '/F']); } catch { }
		quiet('taskkill', ['/IM', 'Pineglow.Launcher.exe', '/F']);
		await sleep(500);
		try { ws && ws.close && ws.close(); } catch { }
	}

	const failed = checks.filter((c) => !c.ok);
	const report = { generatedAt: new Date().toISOString(), app: exe, workRoot, outDir, checks, gaps };
	if (args.json) { const p = path.resolve(args.json); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(report, null, 2)); }
	console.log(`\nCOVERS-LIVE RESULT=${failed.length ? 'FAIL' : 'PASS'} passed=${checks.length - failed.length}/${checks.length} gaps=${gaps.length}`);
	if (failed.length) failed.forEach((f) => console.log('  - ' + f.name + ' :: ' + f.detail));
	if (gaps.length) gaps.forEach((g) => console.log('  GAP ' + g.name + ' :: ' + g.detail));
	process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error('FATAL', e); process.exit(2); });
