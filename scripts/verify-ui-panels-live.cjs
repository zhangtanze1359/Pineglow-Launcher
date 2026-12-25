#!/usr/bin/env node
/*
 * verify-ui-panels-live.cjs —— 真机逐项点击 W2/W3 面板（真实 LocalApi，无 mock）。
 *
 * 覆盖：① 日志页恢复点面板：新建恢复点 → 真机落盘 → 列表出现 → 恢复到该点 → pre-restore
 *      ② 设置→更新：「清除离线缓存」按钮可用且给出明确结果
 *      ③ 日志页下载来源面板：无记录时给被动记录空态（不伪造在线/延迟）
 *      ④ 全程零未捕获异常
 *
 * 用法：node scripts/verify-ui-panels-live.cjs --app <EXE> [--out dir] [--json report.json]
 * 退出码：0 全 PASS / 1 有 FAIL / 2 用法错误。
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
const spawnSyncQuiet = (cmd, args) => { try { require('child_process').spawnSync(cmd, args, { stdio: 'ignore' }); } catch { } };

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
	if (!args.app) { console.error('用法: node scripts/verify-ui-panels-live.cjs --app <EXE> [--out dir] [--json report.json]'); process.exit(2); }
	const exe = path.resolve(args.app);
	if (!fs.existsSync(exe)) { console.error('找不到发布产物: ' + exe); process.exit(2); }
	const outDir = path.resolve(args.out || path.join(process.cwd(), 'evidence', 'panels-live'));
	fs.mkdirSync(outDir, { recursive: true });

	const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), '松光 面板 '));
	fs.copyFileSync(exe, path.join(workRoot, 'Pineglow.Launcher.exe'));
	fs.writeFileSync(path.join(workRoot, 'portable.flag'), 'portable');
	fs.mkdirSync(path.join(workRoot, 'extract'), { recursive: true });

	const checks = [];
	const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail: String(detail || '') }); console.log(`${ok ? '[OK  ]' : '[FAIL]'} ${name} :: ${detail || ''}`); };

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

		const ready = await waitFor("!!(document.querySelector('#v2Stage') && document.querySelector('[data-v2-nav]') && window.__pgV2 && typeof window.__pgV2.getState === 'function' && (document.querySelector('#v2InstTitle') || window.__pgV2.getState().instances.length === 0))", 45000);
		check('应用就绪（v2 外壳 + 实例标题）', ready, ready ? 'ready' : 'timeout');
		if (!ready) throw new Error('应用未就绪');

		/* ① 恢复点：新建 → 落盘 → 出现在列表 → 恢复到该点（pre-restore） */
		await ev("window.__pgV2.nav('instance')");
		await sleep(600);
		const tabOk = await ev("(()=>{const t=document.querySelector('[data-v2-tab=\\\"logs\\\"]');if(!t) return false;t.click();return true;})()");
		check('切到「日志与诊断」页签', tabOk, tabOk ? 'clicked' : 'tab missing');
		await waitFor("!!document.querySelector('#v2RecoveryPointsPanel')", 10000);
		await waitFor("!!document.querySelector('[data-recovery-create]')", 10000);
		const created = await ev("(()=>{const b=document.querySelector('[data-recovery-create]');if(!b) return false;b.click();return true;})()");
		check('点击「新建恢复点」', created, created ? 'clicked' : 'button missing');
		const toastCreated = await waitFor("(()=>{const t=document.querySelector('#v2Toast');return !!t && t.textContent.includes('已新建恢复点');})()", 15000);
		check('新建恢复点后提示「已新建恢复点」', toastCreated, toastCreated ? 'toast ok' : 'no toast');
		const manualPoint = await waitFor("!!document.querySelector('[data-recovery-point^=\\\"manual-\\\"]')", 15000);
		check('列表出现真实 manual- 恢复点（后端真落盘）', manualPoint, manualPoint ? (await ev("document.querySelector('[data-recovery-point^=\\\"manual-\\\"]').getAttribute('data-recovery-point')")) : 'not listed');
		const manualId = await ev("(()=>{const el=document.querySelector('[data-recovery-point^=\\\"manual-\\\"]');return el?el.getAttribute('data-recovery-point'):'';})()");
		await shot('01-recovery-created.png');

		if (manualId) {
			const restored = await ev(`(()=>{const b=document.querySelector('[data-recovery-restore="${manualId}"]');if(!b) return false;b.click();return true;})()`);
			check('点击「恢复到此恢复点」', restored, restored ? 'clicked' : 'restore button missing');
			const toastRestored = await waitFor("(()=>{const t=document.querySelector('#v2Toast');return !!t && t.textContent.includes('已恢复到');})()", 20000);
			check('恢复完成提示包含「已恢复到」', toastRestored, toastRestored ? (await ev("document.querySelector('#v2Toast').textContent.slice(0,80)")) : 'no toast');
			const preRestore = await waitFor("(()=>{const t=document.querySelector('#v2Toast');return !!t && t.textContent.includes('pre-restore');})()", 20000);
			check('恢复前状态另存为 pre-restore 恢复点', preRestore, preRestore ? 'pre-restore ok' : 'pre-restore missing');
			await shot('02-recovery-restored.png');
		}

		/* ③ 下载来源面板空态 */
		const sourcesPanel = await ev("!!document.querySelector('#v2DownloadSourcesPanel')");
		check('日志页有「下载来源」诊断面板', sourcesPanel, sourcesPanel ? 'present' : 'missing');
		const sourcesPassive = await ev("(()=>{const p=document.querySelector('#v2DownloadSourcesPanel');return !!p && p.textContent.includes('不会为探测而发额外请求');})()");
		check('下载来源面板声明「被动记录、不主动探测」', sourcesPassive, sourcesPassive ? 'ok' : 'text missing');

		/* ② 设置→更新：清除离线缓存 */
		await ev("window.__pgV2.nav('settings')");
		await waitFor("!!document.querySelector('#v2SettingsView')", 10000);
		await ev("(()=>{const g=document.querySelector('[data-set-group-key=\\\"update\\\"]');if(g)g.click();return !!g;})()");
		await sleep(700);
		const clearBtn = await ev("!!document.querySelector('#v2BtnClearUpdateCache')");
		check('更新页存在「清除离线缓存」按钮', clearBtn, clearBtn ? 'present' : 'missing');
		if (clearBtn) {
			await ev("document.querySelector('#v2BtnClearUpdateCache').click()");
			const toastCache = await waitFor("(()=>{const t=document.querySelector('#v2Toast');return !!t && t.textContent.length>0 && (t.textContent.includes('缓存') || t.textContent.includes('清除'));})()", 12000);
			check('清除离线缓存给出明确结果提示', toastCache, toastCache ? (await ev("document.querySelector('#v2Toast').textContent.slice(0,80)")) : 'no toast');
			await shot('03-clear-cache.png');
		}

		/* ④ 零异常 */
		const errors = await ev("(window.__pgProbeErrors||[]).length").catch(() => 0);
		check('全程无未捕获异常', errors === 0, 'errors=' + errors);
	} catch (e) {
		check('脚本异常', false, String((e && e.message) || e));
	} finally {
		try { if (ws && ws.send) await ws.send('Browser.close'); } catch { }
		await sleep(1200);
		try { spawnSyncQuiet('taskkill', ['/PID', String(child.pid), '/T', '/F']); } catch { }
		spawnSyncQuiet('taskkill', ['/IM', 'Pineglow.Launcher.exe', '/F']);
		await sleep(500);
		try { ws && ws.close && ws.close(); } catch { }
	}

	const failed = checks.filter((c) => !c.ok);
	const report = { generatedAt: new Date().toISOString(), app: exe, workRoot, outDir, checks };
	if (args.json) { fs.mkdirSync(path.dirname(path.resolve(args.json)), { recursive: true }); fs.writeFileSync(path.resolve(args.json), JSON.stringify(report, null, 2)); }
	console.log(`\nPANELS-LIVE RESULT=${failed.length ? 'FAIL' : 'PASS'} passed=${checks.length - failed.length}/${checks.length}`);
	if (failed.length) failed.forEach((f) => console.log('  - ' + f.name + ' :: ' + f.detail));
	process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error('FATAL', e); process.exit(2); });
