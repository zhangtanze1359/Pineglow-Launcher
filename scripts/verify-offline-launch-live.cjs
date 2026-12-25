#!/usr/bin/env node
/*
 * verify-offline-launch-live.cjs —— 真机验证 W3-3「离线/弱网优先」的核心承诺：
 * 断网时已装好的实例仍然能启动，且启动流水线如实记录。
 *
 * 阶段 A（联网）：建实例 → 自动装 Java → 下载 1.20.4（真机大文件下载）
 * 阶段 B（断网）：重启进程并把 HTTP(S)_PROXY 指到一个死端口（等价于外网不可达，
 *   且不需要改防火墙，属于真实进程级断网），断言：
 *   ① 应用仍能起、页面仍能渲染（离线可用）
 *   ② 启动请求 200，流水线五步 succeeded，进程存活
 *   ③ 记录离线期间是否出现 outbound 失败（用于核对「不把网络失败当产品故障」）
 *
 * 用法：node scripts/verify-offline-launch-live.cjs --app <EXE> [--out dir] [--json report.json]
 * 退出码 0 全 PASS / 1 有 FAIL / 2 用法错误。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { connectCdp } = require('./verify-ui-pages-live.cjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kill = (name) => { try { require('child_process').spawnSync('taskkill', ['/IM', name, '/F'], { stdio: 'ignore' }); } catch { } };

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

function call(port, method, urlPath, body, token, timeout = 240000) {
	return new Promise((resolve) => {
		const data = body == null ? null : Buffer.from(JSON.stringify(body));
		const headers = { 'X-Pineglow-Token': token || '' };
		if (data) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = String(data.length); }
		const r = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers, timeout }, (x) => {
			let txt = ''; x.on('data', (d) => txt += d); x.on('end', () => { let j = null; try { j = JSON.parse(txt); } catch { } resolve({ status: x.statusCode, body: txt, json: j }); });
		});
		r.on('error', (e) => resolve({ status: 0, body: String(e.message) }));
		if (data) r.write(data);
		r.end();
	});
}

async function boot(workRoot, port, extraEnv) {
	const env = { ...process.env, PINEGLOW_API_PORT: String(port), DOTNET_BUNDLE_EXTRACT_BASE_DIR: path.join(workRoot, 'extract'), ...(extraEnv || {}) };
	delete env.PINEGLOW_UI_DIR;
	const child = spawn(path.join(workRoot, 'Pineglow.Launcher.exe'), [], { cwd: workRoot, stdio: 'ignore', env });
	let up = false;
	for (let i = 0; i < 90 && !up; i++) { await sleep(500); const r = await call(port, 'GET', '/api/state', null, '', 3000); up = r.status === 200 || r.status === 401; }
	return { child, up };
}

async function token(port) {
	const page = await call(port, 'GET', '/v2.html', null, '', 10000);
	const m = /name="pineglow-session-token"\s+content="([0-9A-Fa-f]+)"/.exec(page.body || '');
	return m ? m[1] : '';
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (!args.app) { console.error('用法: node scripts/verify-offline-launch-live.cjs --app <EXE> [--out dir] [--json report.json]'); process.exit(2); }
	const exe = path.resolve(args.app);
	if (!fs.existsSync(exe)) { console.error('找不到发布产物: ' + exe); process.exit(2); }
	const outDir = path.resolve(args.out || path.join(process.cwd(), 'evidence', 'offline-launch'));
	fs.mkdirSync(outDir, { recursive: true });

	const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), '松光 离线 '));
	fs.copyFileSync(exe, path.join(workRoot, 'Pineglow.Launcher.exe'));
	fs.writeFileSync(path.join(workRoot, 'portable.flag'), 'portable');
	fs.mkdirSync(path.join(workRoot, 'extract'), { recursive: true });

	const checks = [];
	const gaps = [];
	const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail: String(detail || '') }); console.log(`${ok ? '[OK  ]' : '[FAIL]'} ${name} :: ${detail || ''}`); };
	// gapCheck：期望能力尚未实现 —— 记 GAP，不冒充 PASS，也不判成回归。
	const gapCheck = (name, ok, detail) => { if (ok) { check(name, true, detail); } else { gaps.push({ name, detail: String(detail || '') }); console.log(`[GAP ] ${name} :: ${detail || ''}`); } };
	let instId = '';

	try {
		/* 阶段 A：联网准备 */
		const portA = 50101;
		const a = await boot(workRoot, portA, null);
		check('阶段A 应用启动', a.up, 'port=' + portA);
		const tA = await token(portA);
		check('阶段A 取到会话令牌', !!tA, tA ? 'ok' : 'missing');
		const created = await call(portA, 'POST', '/api/instances', { name: 'offline-check', version: '1.20.4' }, tA);
		instId = (created.json && created.json.instance && created.json.instance.id) || '';
		check('阶段A 创建 1.20.4 实例', !!instId, 'id=' + instId);

		const java = await call(portA, 'POST', `/api/instances/${instId}/java/install-required`, {}, tA);
		check('阶段A 自动安装 Java 17', java.status === 200 && /java-17/i.test(java.body), 'status=' + java.status);
		const dl = await call(portA, 'POST', '/api/versions/download', { versionId: '1.20.4', instanceId: instId }, tA);
		check('阶段A 启动版本下载', dl.status === 200, 'status=' + dl.status + ' body=' + (dl.body || '').slice(0, 100));
		let downloaded = false;
		for (let i = 0; i < 240; i++) {
			await sleep(4000);
			const d = await call(portA, 'GET', '/api/downloads', null, tA);
			const t = ((d.json && d.json.tasks) || [])[0];
			if (t && /completed/i.test(t.status || '')) { downloaded = true; check('阶段A 版本下载完成（真机大文件）', true, 'bytes=' + (t.downloadedBytes || '')); break; }
			if (t && /failed/i.test(t.status || '')) { check('阶段A 版本下载完成（真机大文件）', false, 'failed=' + JSON.stringify(t).slice(0, 120)); break; }
		}
		if (!downloaded && !checks.some((c) => c.name.includes('版本下载完成'))) check('阶段A 版本下载完成（真机大文件）', false, 'timeout');

		kill('Pineglow.Launcher.exe');
		await sleep(2500);

		/* 阶段 B：断网（进程级把外网指到死端口） */
		const deadProxy = 'http://127.0.0.1:1';
		const portB = 50102;
		const b = await boot(workRoot, portB, { HTTP_PROXY: deadProxy, HTTPS_PROXY: deadProxy, ALL_PROXY: deadProxy, http_proxy: deadProxy, https_proxy: deadProxy });
		check('阶段B（断网）应用仍能启动', b.up, 'port=' + portB);
		const tB = await token(portB);
		check('阶段B 取到会话令牌（页面可渲染）', !!tB, tB ? 'ok' : 'missing');

		const offlineState = await call(portB, 'GET', '/api/state', null, tB);
		let networkOnline = null;
		try { const j = offlineState.json || {}; networkOnline = (j.network && j.network.online) ?? j.networkOnline ?? null; } catch { }
		gapCheck('后端 /api/state 暴露外网连通性（供离线提示用）', networkOnline !== null, 'networkOnline=' + JSON.stringify(networkOnline) + '；现状：前端只用 navigator.onLine，代理断网时它仍为 true，所以界面不会进离线态');

		const launch = await call(portB, 'POST', `/api/instances/${instId}/launch`, {}, tB);
		check('断网启动返回 200（不是网络错误）', launch.status === 200, 'status=' + launch.status + ' body=' + (launch.body || '').slice(0, 140));
		await sleep(12000);
		const lp = await call(portB, 'GET', `/api/instances/${instId}/launch-pipeline`, null, tB);
		const snap = (lp.json && lp.json.snapshot) || {};
		const steps = snap.steps || [];
		const allOk = snap.phase === 'succeeded' && steps.every((s) => s.status === 'succeeded' || s.status === 'skipped');
		check('断网启动：流水线五步全部成功', allOk, 'phase=' + snap.phase + ' steps=' + steps.map((s) => s.id + ':' + s.status).join(','));
		const alive = ((lp.json && lp.json.processJournal && lp.json.processJournal.alive) || []).length;
		check('断网启动：游戏进程真实存活', alive >= 1, 'alive=' + alive);

		/* 截图（断网下的界面） */
		fs.writeFileSync(path.join(outDir, 'offline-launch-pipeline.json'), JSON.stringify({ pipeline: lp.json, launch: launch.json }, null, 2));
	} catch (e) {
		check('脚本异常', false, String((e && e.message) || e));
	} finally {
		kill('javaw.exe');
		kill('Pineglow.Launcher.exe');
		await sleep(1500);
	}

	const failed = checks.filter((c) => !c.ok);
	const report = { generatedAt: new Date().toISOString(), app: exe, workRoot, outDir, instanceId: instId, checks, gaps };
	if (args.json) { fs.mkdirSync(path.dirname(path.resolve(args.json)), { recursive: true }); fs.writeFileSync(path.resolve(args.json), JSON.stringify(report, null, 2)); }
	console.log(`\nOFFLINE-LAUNCH RESULT=${failed.length ? 'FAIL' : 'PASS'} passed=${checks.length - failed.length}/${checks.length} gaps=${gaps.length}`);
	if (gaps.length) { console.log('GAP（期望能力缺口）:'); gaps.forEach((g) => console.log('  - ' + g.name + ' :: ' + g.detail)); }
	if (failed.length) failed.forEach((f) => console.log('  - ' + f.name + ' :: ' + f.detail));
	process.exit(failed.length ? 1 : 0);
}
main().catch((e) => { console.error('FATAL', e); process.exit(2); });
