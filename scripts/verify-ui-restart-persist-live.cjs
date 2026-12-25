#!/usr/bin/env node
/*
 * verify-ui-restart-persist-live.cjs —— 真机「重启后持久化」验收。
 *
 * 步骤：① 在 portable 目录启动真实 EXE ② 通过真实 UI 点「浅色」+「125% 字号」
 *      ③ 结束进程 ④ 同一 portable 目录再次启动 ⑤ 断言主题仍为 light、字号仍 125、
 *      设置页仍显示「外观：浅色（已保存）」。
 *
 * 用法：node scripts/verify-ui-restart-persist-live.cjs --app <EXE> [--out dir] [--json report.json]
 * 退出码：0 全 PASS / 1 有 FAIL / 2 用法或环境错误。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { connectCdp } = require('./verify-ui-pages-live.cjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

const getJson = (port, p) => new Promise((res) => { const r = http.request({ host: '127.0.0.1', port, path: p, timeout: 5000 }, (x) => { let n = ''; x.on('data', (d) => n += d); x.on('end', () => res({ status: x.statusCode, body: n })); }); r.on('error', () => res({ status: 0, body: '' })); r.end(); });

async function boot(workRoot, exeName, apiPort, debugPort) {
	const env = { ...process.env, PINEGLOW_API_PORT: String(apiPort), PINEGLOW_WEBVIEW_DEBUG: String(debugPort), DOTNET_BUNDLE_EXTRACT_BASE_DIR: path.join(workRoot, 'extract') };
	delete env.PINEGLOW_UI_DIR;
	const child = spawn(path.join(workRoot, exeName), [], { cwd: workRoot, stdio: 'ignore', detached: true, env });
	child.unref();
	let wsUrl = null;
	for (let i = 0; i < 90 && !wsUrl; i++) {
		await sleep(500);
		const r = await getJson(debugPort, '/json/list');
		if (r.status === 200) {
			try {
				const page = JSON.parse(r.body).find((t) => t.type === 'page' && typeof t.webSocketDebuggerUrl === 'string' && String(t.url || '').includes('127.0.0.1'));
				if (page) wsUrl = page.webSocketDebuggerUrl;
			} catch { }
		}
	}
	if (!wsUrl) throw new Error('CDP 未就绪（apiPort=' + apiPort + ', debugPort=' + debugPort + '）');
	const ws = await connectCdp(wsUrl);
	await ws.send('Runtime.enable');
	await ws.send('Page.enable');
	const ev = async (expr) => { const r = await ws.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r && r.result ? r.result.value : undefined; };
	const waitFor = async (expr, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if ((await ev(expr)) === true) return true; await sleep(300); } return false; };
	const appReady = await waitFor("!!(document.querySelector('#v2Stage') && document.querySelector('[data-v2-nav]') && window.__pgV2 && typeof window.__pgV2.getState === 'function' && (document.querySelector('#v2InstTitle') || window.__pgV2.getState().instances.length === 0))", 40000);
	return { child, ws, ev, waitFor, apiPort };
}

async function kill(child, ws) {
	try { if (ws && ws.send) await ws.send('Browser.close'); } catch { }
	await sleep(1000);
	for (let i = 0; i < 20; i++) { if (!child || child.exitCode !== null) break; await sleep(300); }
	try { spawnSyncQuiet('taskkill', ['/PID', String(child.pid), '/T', '/F']); } catch { }
	// 先请求关闭（给 Chromium 机会把 localStorage 落盘），再强制结束。
	spawnSyncQuiet('taskkill', ['/PID', String(child.pid), '/T']);
	await sleep(3000);
	spawnSyncQuiet('taskkill', ['/PID', String(child.pid), '/T', '/F']);
	await sleep(1500);
	// 清掉任何残留同名进程，避免下一次启动拿不到 WebView2 用户数据锁
	spawnSyncQuiet('taskkill', ['/IM', 'Pineglow.Launcher.exe', '/F']);
	await sleep(1500);
}

function spawnSyncQuiet(cmd, args) {
	try { require('child_process').spawnSync(cmd, args, { stdio: 'ignore' }); } catch { }
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (!args.app) { console.error('用法: node scripts/verify-ui-restart-persist-live.cjs --app <EXE> [--out dir] [--json report.json]'); process.exit(2); }
	const exe = path.resolve(args.app);
	if (!fs.existsSync(exe)) { console.error('找不到发布产物: ' + exe); process.exit(2); }
	const outDir = path.resolve(args.out || path.join(process.cwd(), 'evidence', 'restart-persist'));
	fs.mkdirSync(outDir, { recursive: true });

	const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), '松光 重启持久 '));
	const exeName = 'Pineglow.Launcher.exe';
	fs.copyFileSync(exe, path.join(workRoot, exeName));
	fs.writeFileSync(path.join(workRoot, 'portable.flag'), 'portable');
	fs.mkdirSync(path.join(workRoot, 'extract'), { recursive: true });

	const checks = [];
	const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail: String(detail || '') }); console.log(`${ok ? '[OK  ]' : '[FAIL]'} ${name} :: ${detail || ''}`); };

	let first = null, second = null;
	try {
		first = await boot(workRoot, exeName, await freePort(), await freePort());
		const readyProbe = await first.ev("(()=>({stage:!!document.querySelector('#v2Stage'),nav:!!document.querySelector('[data-v2-nav]'),pg:!!window.__pgV2,title:!!document.querySelector('#v2InstTitle'),url:location.href}))()");
		console.log('[debug] readyProbe', JSON.stringify(readyProbe));
		await first.ev("window.__pgV2.nav('settings')");
		await first.waitFor("!!document.querySelector('#v2SettingsView')", 8000);
		await first.ev("(()=>{const g=Array.from(document.querySelectorAll('[data-set-group-key]')).find(b=>b.getAttribute('data-set-group-key')==='appearance');if(g)g.click();return !!g;})()");
		await sleep(600);
		await first.waitFor("(()=>{const b=Array.from(document.querySelectorAll('button')).find(x=>x.textContent.trim()==='浅色');return !!b;})()", 8000);
		const lightClicked = await first.ev("(()=>{const b=Array.from(document.querySelectorAll('button')).find(x=>x.textContent.trim()==='浅色');if(!b) return false;b.click();return true;})()");
		check('点「浅色」按钮', lightClicked, lightClicked ? 'clicked' : 'button not found');
		await sleep(900);
		await first.waitFor("!!document.querySelector('#v2BtnSaveGlobal')", 8000);
		const saved = await first.ev("(()=>{const b=document.querySelector('#v2BtnSaveGlobal');if(!b) return false;b.click();return true;})()");
		check('点「保存设置」把浅色写入配置', saved, saved ? 'clicked' : 'save button missing');
		await sleep(1200);
		const themeNow = await first.ev("document.documentElement.dataset.theme");
		check('切换后根节点 data-theme=light', themeNow === 'light', 'theme=' + themeNow);

		await first.ev("(()=>{const g=Array.from(document.querySelectorAll('[data-set-group-key]')).find(b=>b.getAttribute('data-set-group-key')==='accessibility');if(g)g.click();return !!g;})()");
		await sleep(600);
		await first.waitFor("!!document.querySelector('[data-a11y-font=\"125\"]')", 8000);
		const fontClicked = await first.ev("(()=>{const b=document.querySelector('[data-a11y-font=\"125\"]');if(!b) return false;b.click();return true;})()");
		check('点 125% 字号', fontClicked, fontClicked ? 'clicked' : 'control missing');
		await sleep(800);
		const ls = await first.ev("(()=>{try{return String(window.localStorage.getItem('pg.v2.a11y.v1')||'');}catch(e){return 'ERR';}})()");
		check('字号偏好已写入 localStorage', String(ls).includes('125'), 'ls=' + String(ls).slice(0, 80));
		await sleep(2500);
		const before = await first.ev("(()=>{const r=document.documentElement;return r.dataset.fontScale+'/'+r.dataset.theme;})()");
		check('退出前状态为 125/light', before === '125/light', 'state=' + before);
		{ const { data } = await first.ws.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(outDir, '01-before-restart.png'), Buffer.from(data, 'base64')); }
		first.wsClosed = true;
		try { first.ws.close(); } catch { }
		await kill(first.child, null);
		first = null;

		second = await boot(workRoot, exeName, await freePort(), await freePort());
		await second.waitFor("!!document.querySelector('#v2Stage')", 8000);
		await sleep(1200);
		const after = await second.ev("(()=>{const r=document.documentElement;return r.dataset.fontScale+'/'+r.dataset.theme+'/'+r.dataset.density+'/'+r.dataset.contrast;})()");
		check('重启后仍为 125/light（字号与主题持久化）', String(after).startsWith('125/light/'), 'state=' + after);
		await second.ev("window.__pgV2.nav('settings')");
		await sleep(800);
		const pill = await second.ev("(()=>{const t=document.querySelector('#v2ThemePillText');return t?t.textContent.trim():'';})()");
		check('重启后外观标签显示已保存的浅色', String(pill).includes('浅色') && String(pill).includes('已保存'), 'pill=' + pill);
		{ const { data } = await second.ws.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(outDir, '02-after-restart.png'), Buffer.from(data, 'base64')); }
	} catch (e) {
		check('脚本异常', false, String((e && e.message) || e));
	} finally {
		try { first && first.ws && first.ws.close(); } catch { }
		try { second && second.ws && second.ws.close(); } catch { }
		if (first) await kill(first.child, first.ws);
		if (second) await kill(second.child, second.ws);
	}

	const failed = checks.filter((c) => !c.ok);
	const report = { generatedAt: new Date().toISOString(), app: exe, workRoot, outDir, checks };
	if (args.json) { fs.mkdirSync(path.dirname(path.resolve(args.json)), { recursive: true }); fs.writeFileSync(path.resolve(args.json), JSON.stringify(report, null, 2)); }
	console.log(`\nRESTART-PERSIST RESULT=${failed.length ? 'FAIL' : 'PASS'} passed=${checks.length - failed.length}/${checks.length}`);
	if (failed.length) failed.forEach((f) => console.log('  - ' + f.name + ' :: ' + f.detail));
	process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error('FATAL', e); process.exit(2); });
