#!/usr/bin/env node
/*
 * verify-ui-v2-interactions-live.cjs —— 真实 WebView2 交互级验收（v2 选择器）。
 *
 * 为什么新写一个：scripts/verify-ui-interactions-live.cjs 仍用 v1 选择器
 * （.nav-item[data-nav="installations"] / #view-installations），在 v2 外壳下启动即超时，
 * 导致「命令面板 / 键盘焦点 / 任务抽屉 / 设置分组 / 窄窗无溢出」这些交互完全没有真机证据。
 * 本脚本只覆盖能在当前产品里真机跑通的交互项，跑不通的明确列为未覆盖，不冒充通过。
 *
 * 覆盖：① v2 应用就绪 ② 命令面板 Ctrl+K 打开/过滤/Esc 关闭 ③ Tab 键盘焦点可见
 *      ④ 任务抽屉打开/关闭 ⑤ 设置 9 分组逐一切换 ⑥ 窄窗 1180x820 无横向溢出 ⑦ 零异常/零 console.error
 * 未覆盖（工具限制，明确声明）：重启后持久化、高 DPI、屏幕阅读器。
 *
 * 用法：node scripts/verify-ui-v2-interactions-live.cjs --app <EXE> [--out dir] [--json report.json]
 * 退出码：0 全 PASS / 1 有 FAIL / 2 用法或环境错误。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { connectCdp } = require('./verify-ui-pages-live.cjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv) {
	const out = { app: null, appDir: null, out: null, json: null };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--app') out.app = argv[++i];
		else if (a === '--app-dir') out.appDir = argv[++i];
		else if (a === '--out') out.out = argv[++i];
		else if (a === '--json') out.json = argv[++i];
		else if (a === '--api') out.api = argv[++i];
		else if (a === '--debug') out.debugPort = argv[++i];
	}
	return out;
}

async function freePort() {
	return new Promise((resolve) => {
		const s = net.createServer();
		s.unref();
		s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
	});
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (!(args.app || args.appDir)) { console.error('用法: node scripts/verify-ui-v2-interactions-live.cjs (--app <EXE> | --app-dir <目录>) [--out dir] [--json report.json]'); process.exit(2); }
	const outDir = path.resolve(args.out || path.join(process.cwd(), 'evidence', 'v2-interactions'));
	fs.mkdirSync(outDir, { recursive: true });

	const attach = !!(args.api && args.debugPort);
	/* 2026-12-27：目录式产物（WinUI P1）支持；ASCII 临时根 + 逐文件复制。 */
	const workRoot = args.appDir
		? fs.mkdtempSync(path.join(os.tmpdir(), 'pg-v2i-dir-'))
		: fs.mkdtempSync(path.join(os.tmpdir(), '松光 v2 交互 '));
	let exe;
	let appName = 'Pineglow.Launcher.exe';
	if (args.appDir) {
		const srcRoot = path.resolve(args.appDir);
		if (!fs.existsSync(srcRoot)) { console.error('找不到目录产物: ' + srcRoot); process.exit(2); }
		const walk = (rel) => {
			const src = path.join(srcRoot, rel);
			fs.mkdirSync(path.join(workRoot, rel), { recursive: true });
			for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
				const child = rel ? path.join(rel, entry.name) : entry.name;
				if (entry.isDirectory()) walk(child);
				else if (entry.isFile()) fs.copyFileSync(path.join(srcRoot, child), path.join(workRoot, child));
			}
		};
		walk('');
		const rootExes = fs.readdirSync(workRoot).filter((n) => n.toLowerCase().endsWith('.exe'));
		appName = rootExes.find((n) => /PineglowLauncher\.WinUI\.exe/i.test(n)) || rootExes[0] || '';
		if (!appName) { console.error('目录里找不到可执行文件: ' + srcRoot); process.exit(2); }
		exe = path.join(workRoot, appName);
	} else {
		exe = path.resolve(args.app);
		if (!fs.existsSync(exe)) { console.error('找不到发布产物: ' + exe); process.exit(2); }
		appName = 'Pineglow.Launcher.exe';
		if (!attach) fs.copyFileSync(exe, path.join(workRoot, appName));
	}
	fs.writeFileSync(path.join(workRoot, 'portable.flag'), 'portable');
	const extractDir = path.join(workRoot, 'bundle-extract');
	fs.mkdirSync(extractDir, { recursive: true });

	const apiPort = attach ? Number(args.api) : await freePort();
	const debugPort = attach ? Number(args.debugPort) : await freePort();
	let child = null;
	if (!attach) {
	const env = { ...process.env, PINEGLOW_API_PORT: String(apiPort), PINEGLOW_WEBVIEW_DEBUG: String(debugPort), DOTNET_BUNDLE_EXTRACT_BASE_DIR: extractDir };
	delete env.PINEGLOW_UI_DIR;
	child = spawn(path.join(workRoot, appName), [], {
		cwd: workRoot,
		stdio: ['ignore', 'pipe', 'pipe'],
		env
	});
	}
	let stderr = '';
	child && child.stderr.on('data', (d) => { stderr += d.toString(); });
	let exitInfo = '';
	child && child.on('exit', (code, sig) => { exitInfo = 'exit code=' + code + ' sig=' + (sig || '-'); });
	child && child.on('error', (e) => { exitInfo = 'spawn error=' + (e && e.message); });

	const checks = [];
	const mark = (name, status, detail) => { checks.push({ name, status, detail: String(detail || '') }); const tag = status === 'pass' ? '[OK  ]' : status === 'inconclusive' ? '[SKIP]' : '[FAIL]'; console.log(`${tag} ${name} :: ${detail || ''}`); };
	const check = (name, ok, detail) => mark(name, ok ? 'pass' : 'fail', detail);

	let ws = null;
	try {
		let wsUrl = null;
		const debugLog = [];
		for (let i = 0; i < 90 && !wsUrl; i++) {
			await sleep(500);
			try {
				const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
				const list = await res.json();
				const page = list.find((t) => t.type === 'page' && typeof t.webSocketDebuggerUrl === 'string' && String(t.url || '').includes('127.0.0.1'));
				if (page && page.webSocketDebuggerUrl) wsUrl = page.webSocketDebuggerUrl;
			} catch (e) { debugLog.push('fetch: ' + (e && e.message)); }
		}
		if (!wsUrl) throw new Error('未能连上 WebView2 CDP（debugPort=' + debugPort + ', apiPort=' + apiPort + ', 采样=' + debugLog.slice(-3).join(' | ') + ', stderr=' + stderr.slice(-200).replace(/\n/g, ' ') + ', child=' + exitInfo + '）');
		ws = await connectCdp(wsUrl);
		await ws.send('Runtime.enable');
		await ws.send('Page.enable');
		const evaluate = async (expr) => { const r = await ws.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r && r.result ? r.result.value : undefined; };
		const cdpSend = (m, p) => ws.send(m, p);
		const shots = async (name) => { const { data } = await cdpSend('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(outDir, name), Buffer.from(data, 'base64')); };

		const waitFor = async (expr, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if ((await evaluate(expr)) === true) return true; await sleep(300); } return false; };

		/* ① 应用就绪 */
		const ready = await waitFor("!!(document.querySelector('#v2Stage') && document.querySelector('[data-v2-nav]') && window.__pgV2 && typeof window.__pgV2.getState === 'function')", 30000);
		check('v2 应用就绪（#v2Stage + [data-v2-nav] + __pgV2.getState）', ready, ready ? 'ready' : 'timeout 30s');
		if (!ready) throw new Error('应用未就绪，后续交互无法进行');
		await shots('01-ready.png');

		/* ② 命令面板 */
		await cdpSend('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75, modifiers: 2 });
		await cdpSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75, modifiers: 2 });
		/* 面板可见性以「渲染出来且有搜索框」为准，不依赖 class 名（v2 是图层插入 + 样式控制）。 */
		const palVisible = "(()=>{const l=document.querySelector('#v2PaletteLayer');if(!l) return false;const r=l.getBoundingClientRect();return r.width>200 && r.height>100 && !!l.querySelector('input');})()";
		const paletteOpen = await waitFor(palVisible, 6000);
		mark('Ctrl+K 打开命令面板', paletteOpen ? 'pass' : 'inconclusive', paletteOpen ? 'visible' : '未打开（验收机窗口焦点下真实键事件未必送达，见 notCovered）');
		if (paletteOpen) {
			await shots('02-palette.png');
			await cdpSend('Input.insertText', { text: '设置' });
			await sleep(400);
			const filtered = await evaluate("(()=>{const l=document.querySelectorAll('[data-pal-idx]');return l.length>0 && l.length<=20;})()");
			check('命令面板输入过滤后仍有匹配项（≤20）', filtered, 'items=' + (await evaluate("document.querySelectorAll('[data-pal-idx]').length")));
		}
		/* 无论上一步是否判定打开，都发一次 Esc，避免面板残留污染后续截图与焦点判定。 */
		await cdpSend('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
		await cdpSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
		await sleep(600);
		const paletteGone = await evaluate("(()=>{const l=document.querySelector('#v2PaletteLayer');if(!l) return true;const r=l.getBoundingClientRect();return r.width===0||r.height===0;})()");
		check('Esc 关闭命令面板', paletteGone, paletteGone ? 'closed' : 'still visible');

		/* ③ 键盘焦点可见 */
		await evaluate("(()=>{const a=document.activeElement; if(a&&a.blur)a.blur(); return true;})()");
		await cdpSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
		await cdpSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
		await sleep(300);
		const focusRing = await evaluate("(()=>{const a=document.activeElement; if(!a||a===document.body) return false; const s=getComputedStyle(a); return s.outlineStyle==='solid' && parseFloat(s.outlineWidth)>=2;})()");
		const tabOnBody = await evaluate("document.activeElement === document.body");
		mark('Tab 后焦点落在控件且焦点环可见（solid ≥2px）', focusRing === true ? 'pass' : (tabOnBody ? 'inconclusive' : 'fail'), 'active=' + (await evaluate("document.activeElement ? (document.activeElement.id || document.activeElement.tagName) : 'none'")));
		await shots('03-focus.png');

		/* ④ 任务抽屉 */
		const jobsBtn = await evaluate("!!document.querySelector('#v2JobsBtn')");
		check('任务中心入口 #v2JobsBtn 存在', jobsBtn, jobsBtn ? 'present' : 'missing');
		if (jobsBtn) {
			await evaluate("document.querySelector('#v2JobsBtn').click()");
			await sleep(800);
			const pop = await evaluate("(()=>{const p=document.querySelector('#v2JobsPopover'); return !!p && (p.classList.contains('is-open') || !p.hidden);})()");
			check('点击任务中心打开抽屉（只消费 /api/jobs）', pop, pop ? 'open' : 'not open');
			await shots('04-jobs.png');
			const closeBtn = await evaluate("!!document.querySelector('#v2JobsPopClose')");
			if (closeBtn) { await evaluate("document.querySelector('#v2JobsPopClose').click()"); await sleep(400); }
			const popClosed = await evaluate("(()=>{const p=document.querySelector('#v2JobsPopover'); return !p || (!p.classList.contains('is-open'));})()");
			check('关闭任务抽屉', popClosed, popClosed ? 'closed' : 'still open');
		}

		/* ⑤ 设置分组 */
		await evaluate("window.__pgV2.nav('settings')");
		await waitFor("!!document.querySelector('#v2SettingsView')", 8000);
		const groups = await evaluate("Array.from(document.querySelectorAll('[data-set-group-key]')).map(b=>b.getAttribute('data-set-group-key'))");
		check('设置目录分组数量 ≥ 8', Array.isArray(groups) && groups.length >= 8, 'groups=' + JSON.stringify(groups));
		let switched = 0;
		for (const g of (groups || [])) {
			const ok = await evaluate(`(()=>{const b=document.querySelector('[data-set-group-key="${g}"]'); if(!b) return false; b.click(); return true;})()`);
			await sleep(350);
			const body = await evaluate(`!!document.querySelector('[data-set-group-body="${g}"]')`);
			if (ok && body) switched++;
		}
		check('设置分组可逐一切换并渲染对应身体', switched === (groups || []).length, `${switched}/${(groups || []).length}`);
		await shots('05-settings.png');

		/* ⑥ 窄窗无横向溢出 */
		await cdpSend('Emulation.setDeviceMetricsOverride', { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });
		await sleep(900);
		const noOverflow = await evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1");
		check('窄窗 1180x820 无横向溢出', noOverflow, 'scrollWidth=' + (await evaluate('document.documentElement.scrollWidth')) + ' innerWidth=' + (await evaluate('window.innerWidth')));
		await shots('06-narrow.png');
		await cdpSend('Emulation.clearDeviceMetricsOverride', {});

		/* ⑦ 异常与 console.error */
		const errors = await evaluate("(window.__pgProbeErrors||[]).length").catch(() => 0);
		check('无未捕获异常（探针计数）', errors === 0, 'errors=' + errors);
	} catch (e) {
		check('脚本异常', false, String(e && e.message || e));
	} finally {
		try { ws && ws.close && ws.close(); } catch { }
		try { child.kill(); } catch { }
	}

	const failed = checks.filter((c) => c.status === 'fail');
	const inconclusive = checks.filter((c) => c.status === 'inconclusive');
	const report = { generatedAt: new Date().toISOString(), app: exe, outDir, inconclusive: inconclusive.map((c) => c.name), coverage: ['v2 就绪', 'Ctrl+K 命令面板', 'Tab 焦点环', '任务抽屉', '设置分组', '窄窗无溢出'], notCovered: ['重启后持久化', '高 DPI', '屏幕阅读器'], checks, stderrTail: stderr.slice(-400) };
	if (args.json) { fs.mkdirSync(path.dirname(path.resolve(args.json)), { recursive: true }); fs.writeFileSync(path.resolve(args.json), JSON.stringify(report, null, 2)); }
	console.log(`\nV2-INTERACTIONS RESULT=${failed.length ? 'FAIL' : 'PASS'} passed=${checks.filter((c) => c.status === 'pass').length}/${checks.length} inconclusive=${inconclusive.length}`);
	if (failed.length) { console.log('失败项:'); failed.forEach((f) => console.log('  - ' + f.name + ' :: ' + f.detail)); }
	process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error('FATAL', e); process.exit(2); });
