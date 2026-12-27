#!/usr/bin/env node
/*
 * verify-winui-window-size-live.cjs —— WinUI 宿主「窗口尺寸写→重启→读」真机闭环（2026-12-28）。
 *
 * 背景：P1/P2 里尺寸**读**路径已生效（默认 1280x720），但**写**路径没被真实关闭触发过。
 * 做法：给 WinUI 宿主一个测试钩子 `PINEGLOW_WINUI_TEST_RESIZE=1120x700`，
 * 启动后把窗口改尺寸；正常关闭时宿主会 POST /api/config 写回 windowWidth/Height。
 * 然后**重启一次不设钩子**，从 /api/state 读到同一尺寸 —— 写与读各自独立成立。
 *
 * 用法：node scripts/verify-winui-window-size-live.cjs --app-dir <WinUI目录产物> [--out dir] [--json report.json]
 * 退出码：0 全 PASS / 1 有 FAIL / 2 用法错误。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const quiet = (cmd, args) => { try { spawnSync(cmd, args, { stdio: 'ignore' }); } catch { } };

function parseArgs(argv) {
	const out = { appDir: null, out: null, json: null };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--app-dir') out.appDir = argv[++i];
		else if (a === '--out') out.out = argv[++i];
		else if (a === '--json') out.json = argv[++i];
	}
	return out;
}

async function freePort() {
	return new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (!args.appDir) { console.error('用法: node scripts/verify-winui-window-size-live.cjs --app-dir <WinUI目录产物> [--out dir] [--json report.json]'); process.exit(2); }
	const srcRoot = path.resolve(args.appDir);
	if (!fs.existsSync(srcRoot)) { console.error('找不到目录产物: ' + srcRoot); process.exit(2); }
	const outDir = path.resolve(args.out || path.join(process.cwd(), 'evidence', 'winui-size'));
	fs.mkdirSync(outDir, { recursive: true });

	const checks = [];
	const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail: String(detail == null ? '' : detail) }); console.log(`${ok ? '[OK  ]' : '[FAIL]'} ${name} :: ${detail == null ? '' : detail}`); };

	const TARGET = { width: 1120, height: 700 };
	const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-winui-size-'));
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
	fs.writeFileSync(path.join(workRoot, 'portable.flag'), 'portable');
	const exes = fs.readdirSync(workRoot).filter((n) => n.toLowerCase().endsWith('.exe'));
	const appName = exes.find((n) => /PineglowLauncher\.WinUI\.exe/i.test(n)) || exes[0];
	if (!appName) { console.error('目录里找不到可执行文件'); process.exit(2); }
	const exe = path.join(workRoot, appName);

	const configPath = path.join(workRoot, 'data', 'config.json');
	const api = async (port, p, token) => {
		const res = await fetch('http://127.0.0.1:' + port + p, { headers: token ? { 'X-Pineglow-Token': token } : {} });
		let json = null; try { json = await res.json(); } catch { }
		return { status: res.status, json };
	};
	const tokenOf = async (port) => {
		const html = await fetch('http://127.0.0.1:' + port + '/').then((r) => r.text());
		const m = /name="pineglow-session-token"\s+content="([0-9A-Fa-f]+)"/.exec(html);
		return m ? m[1] : '';
	};
	const launch = async (resize) => {
		const port = await freePort();
		const env = Object.assign({}, process.env, { PINEGLOW_API_PORT: String(port) });
		if (resize) env.PINEGLOW_WINUI_TEST_RESIZE = resize;
		const child = spawn(exe, [], { cwd: workRoot, stdio: 'ignore', env, detached: true });
		child.unref();
		for (let i = 0; i < 200; i++) {
			await sleep(400);
			try { if ((await api(port, '/api/health')).status === 200) return { port, child }; } catch { }
		}
		throw new Error('应用未就绪（port=' + port + '）');
	};

	try {
		// ---- ① 带钩子启动：改尺寸 → 正常关闭（写回配置）----
		const first = await launch(`${TARGET.width}x${TARGET.height}`);
		check('带测试钩子启动就绪', true, 'port=' + first.port);
		await sleep(4000); // 等 WebView 加载完 + 尺寸读路径执行
		quiet('taskkill', ['/PID', String(first.child.pid)]); // 不带 /F：请求窗口正常关闭，触发 Closed 写回
		let exited = false;
		for (let i = 0; i < 40; i++) { await sleep(500); try { await api(first.port, '/api/health'); } catch { exited = true; break; } }
		check('窗口按正常关闭路径退出（触发尺寸写回）', exited, exited ? 'exited' : 'still alive');
		await sleep(1500);

		let cfg = null;
		try { cfg = JSON.parse(fs.readFileSync(configPath, 'utf8')); } catch { }
		// 配置落盘是 PascalCase（WindowWidth/WindowHeight）；两种写法都接受，避免读法漂移造成假红。
		const diskW = cfg ? (cfg.WindowWidth ?? cfg.windowWidth) : undefined;
		const diskH = cfg ? (cfg.WindowHeight ?? cfg.windowHeight) : undefined;
		check('关闭后 config.json 已写入窗口宽度', diskW === TARGET.width, 'w=' + diskW);
		check('关闭后 config.json 已写入窗口高度', diskH === TARGET.height, 'h=' + diskH);

		// ---- ② 不带钩子重启：从 /api/state 读回同一尺寸（读路径独立成立）----
		const second = await launch(null);
		await sleep(3000);
		const token = await tokenOf(second.port);
		const state = await api(second.port, '/api/state', token);
		const config = (state.json && state.json.config) || {};
		check('/api/state 读回 windowWidth=' + TARGET.width, config.windowWidth === TARGET.width, 'w=' + config.windowWidth);
		check('/api/state 读回 windowHeight=' + TARGET.height, config.windowHeight === TARGET.height, 'h=' + config.windowHeight);
		// 系统主题：WinUI 侧未注册平台读法 → Core 注册表回退，至少要给出版本/来源，而不是 null
		const theme = state.json && state.json.systemTheme;
		check('systemTheme 有值且来源可解释（注册表回退）', !!theme && typeof theme.accent === 'string' && theme.accent.startsWith('#'),
			theme ? 'variant=' + theme.variant + ' accent=' + theme.accent + ' source=' + theme.source : 'null');
		quiet('taskkill', ['/PID', String(second.child.pid), '/T', '/F']);
		quiet('taskkill', ['/IM', appName, '/F']);
	} catch (e) {
		check('脚本异常', false, String((e && e.message) || e));
	} finally {
		quiet('taskkill', ['/IM', appName, '/F']);
		quiet('taskkill', ['/IM', 'msedgewebview2.exe', '/F']);
		const failed = checks.filter((c) => !c.ok);
		const report = { generatedAt: new Date().toISOString(), appDir: srcRoot, workRoot, target: TARGET, checks };
		if (args.json) { const p = path.resolve(args.json); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(report, null, 2)); }
		console.log(`\nWINUI-SIZE RESULT=${failed.length ? 'FAIL' : 'PASS'} passed=${checks.length - failed.length}/${checks.length}`);
		if (failed.length) failed.forEach((f) => console.log('  - ' + f.name + ' :: ' + f.detail));
		process.exit(failed.length ? 1 : 0);
	}
}

main().catch((e) => { console.error('FATAL', e); process.exit(2); });
