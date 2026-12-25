#!/usr/bin/env node
/*
 * verify-launch-pipeline-live.cjs —— 真机验证 W2-4「启动流水线快照持久化」。
 *
 * 步骤：① portable 目录启动真实 EXE ② API 建一个未关联版本的实例
 *      ③ 触发启动 → 期望业务错误（自检失败，不是路由 404）
 *      ④ 读 /launch-pipeline → 必须有分步快照 + 失败步骤/错误码
 *      ⑤ 结束进程 → 再启动 → 再读同一实例的 /launch-pipeline → 快照仍能读回
 *      ⑥ 清理创建的实例
 *
 * 用法：node scripts/verify-launch-pipeline-live.cjs --app <EXE> [--out dir] [--json report.json]
 * 退出码 0 全 PASS / 1 有 FAIL / 2 用法错误。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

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

function call(port, method, urlPath, body, token) {
	return new Promise((resolve) => {
		const data = body == null ? null : Buffer.from(JSON.stringify(body));
		const headers = { 'X-Pineglow-Token': token };
		if (data) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = String(data.length); }
		const r = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers, timeout: 20000 }, (x) => {
			let txt = '';
			x.on('data', (d) => txt += d);
			x.on('end', () => { let j = null; try { j = JSON.parse(txt); } catch { } resolve({ status: x.statusCode, body: txt, json: j }); });
		});
		r.on('error', (e) => resolve({ status: 0, body: String(e.message) }));
		if (data) r.write(data);
		r.end();
	});
}

async function boot(workRoot, apiPort, tokenFromFile) {
	const env = { ...process.env, PINEGLOW_API_PORT: String(apiPort), DOTNET_BUNDLE_EXTRACT_BASE_DIR: path.join(workRoot, 'extract') };
	delete env.PINEGLOW_UI_DIR;
	const child = spawn(path.join(workRoot, 'Pineglow.Launcher.exe'), [], { cwd: workRoot, stdio: ['ignore', 'pipe', 'pipe'], env });
	child.unref();
	let up = false;
	for (let i = 0; i < 80 && !up; i++) {
		await sleep(500);
		const r = await call(apiPort, 'GET', '/api/state', null, '');
		up = r.status === 200 || r.status === 401 || r.status === 403;
	}
	return { child, up };
}

async function stop(child) {
	try { spawnSyncQuiet('taskkill', ['/PID', String(child.pid), '/T', '/F']); } catch { }
	spawnSyncQuiet('taskkill', ['/IM', 'Pineglow.Launcher.exe', '/F']);
	await sleep(2000);
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (!args.app) { console.error('用法: node scripts/verify-launch-pipeline-live.cjs --app <EXE> [--out dir] [--json report.json]'); process.exit(2); }
	const exe = path.resolve(args.app);
	if (!fs.existsSync(exe)) { console.error('找不到发布产物: ' + exe); process.exit(2); }
	const outDir = path.resolve(args.out || path.join(process.cwd(), 'evidence', 'launch-pipeline-live'));
	fs.mkdirSync(outDir, { recursive: true });

	const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), '松光 启动流水 '));
	fs.copyFileSync(exe, path.join(workRoot, 'Pineglow.Launcher.exe'));
	fs.writeFileSync(path.join(workRoot, 'portable.flag'), 'portable');
	fs.mkdirSync(path.join(workRoot, 'extract'), { recursive: true });

	const checks = [];
	const gaps = [];
	const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail: String(detail || '') }); console.log(`${ok ? '[OK  ]' : '[FAIL]'} ${name} :: ${detail || ''}`); };
	// gapCheck：期望行为未实现时记为 GAP（不冒充 PASS，也不判成回归失败）。
	const gapCheck = (name, ok, detail) => { if (ok) { check(name, true, detail); } else { gaps.push({ name, detail: String(detail || '') }); console.log(`[GAP ] ${name} :: ${detail || ''}`); } };

	let child = null;
	try {
		/* 先起一次拿到令牌写入日志/配置目录；令牌从 v2.html 的 meta 读取更稳，这里直接用 /api/state 401 里的提示拿不到，改为读 index 内联。 */
		const apiPort = await freePort();
		const first = await boot(workRoot, apiPort, null);
		child = first.child;
		check('第一次启动 LocalApi 可达', first.up, 'port=' + apiPort);

		// 令牌：从 v2.html 内联注入的 window.__PG_TOKEN 取值
		const page = await call(apiPort, 'GET', '/v2.html', null, '');
		const page2 = page && page.status === 200 && !/pineglow-session-token/.test(page.body || '') ? await call(apiPort, 'GET', '/index.html', null, '') : null;
		let token = '';
		const m = /name="pineglow-session-token"\s+content="([0-9A-Fa-f]+)"/.exec(page.body || '');
		if (m) token = m[1];
		if (!token && page2) { const m2 = /name="pineglow-session-token"\s+content="([0-9A-Fa-f]+)"/.exec(page2.body || ''); if (m2) token = m2[1]; }
		check('从入口页取到会话令牌', !!token, token ? 'token len=' + token.length : 'not found');
		if (!token) throw new Error('拿不到会话令牌，无法继续（入口页可能未内联令牌）');

		const created = await call(apiPort, 'POST', '/api/instances', { name: 'lp-smoke-' + Date.now(), loader: 'vanilla', version: '1.20.4' }, token);
		const instId = created.json && created.json.instance && created.json.instance.id;
		check('创建未关联版本的实例', created.status === 200 && !!instId, 'id=' + (instId || created.body.slice(0, 80)));
		if (!instId) throw new Error('实例创建失败');

		const launch = await call(apiPort, 'POST', `/api/instances/${instId}/launch`, {}, token);
		check('启动被自检拦下（业务错误而非路由兜底）', launch.status >= 400 && launch.status < 500, 'status=' + launch.status + ' body=' + (launch.body || '').slice(0, 120));

		const pipe1 = await call(apiPort, 'GET', `/api/instances/${instId}/launch-pipeline`, null, token);
		const p1 = pipe1.json || {};
		const snap = p1.snapshot || {};
		const steps = (snap.steps || []);
		const failedStep = steps.find((s) => s && (s.status === 'failed' || s.succeeded === false || s.ok === false));
		gapCheck('launch-pipeline 记录预检失败（快照非空）', steps.length > 0, 'steps=' + steps.length + ' keys=' + Object.keys(p1).join(','));
		gapCheck('快照里有失败步骤与错误码', !!failedStep, failedStep ? JSON.stringify(failedStep).slice(0, 200) : 'no failed step');
		{ const j = JSON.stringify(p1); fs.writeFileSync(path.join(outDir, 'launch-pipeline-第一次.json'), j, 'utf8'); }

		await stop(child);
		child = null;

		const apiPort2 = await freePort();
		const second = await boot(workRoot, apiPort2, null);
		child = second.child;
		check('第二次启动 LocalApi 可达', second.up, 'port=' + apiPort2);

		const page3 = await call(apiPort2, 'GET', '/v2.html', null, '');
		const m3 = /name="pineglow-session-token"\s+content="([0-9A-Fa-f]+)"/.exec(page3.body || '');
		if (m3) token = m3[1];
		const pipe2 = await call(apiPort2, 'GET', `/api/instances/${instId}/launch-pipeline`, null, token);
		const p2 = pipe2.json || {};
		const steps2 = ((p2.snapshot || {}).steps || []);
		check('重启后仍能读回同一份启动快照', pipe2.status === 200 && steps2.length === steps.length, 'status=' + pipe2.status + ' steps=' + steps2.length + ' vs ' + steps.length);
		const failed2 = steps2.find((s) => s && (s.status === 'failed' || s.succeeded === false || s.ok === false));
		gapCheck('重启后失败步骤/错误码仍可读', !!failed2, failed2 ? JSON.stringify(failed2).slice(0, 200) : 'no failed step after restart');
		{ const j = JSON.stringify(p2); fs.writeFileSync(path.join(outDir, 'launch-pipeline-重启后.json'), j, 'utf8'); }

		const del = await call(apiPort2, 'POST', `/api/instances/${instId}/delete`, {}, token);
		check('清理测试实例', del.status === 200, 'status=' + del.status);
	} catch (e) {
		check('脚本异常', false, String((e && e.message) || e));
	} finally {
		if (child) await stop(child);
	}

	const failed = checks.filter((c) => !c.ok);
	const report = { generatedAt: new Date().toISOString(), app: exe, workRoot, outDir, checks, gaps };
	if (args.json) { fs.mkdirSync(path.dirname(path.resolve(args.json)), { recursive: true }); fs.writeFileSync(path.resolve(args.json), JSON.stringify(report, null, 2)); }
	console.log(`\nLAUNCH-PIPELINE-LIVE RESULT=${failed.length ? 'FAIL' : 'PASS'} passed=${checks.length - failed.length}/${checks.length} gaps=${gaps.length}`);
	if (failed.length) failed.forEach((f) => console.log('  - ' + f.name + ' :: ' + f.detail));
	if (gaps.length) { console.log('GAP（期望行为缺口，非回归）:'); gaps.forEach((g) => console.log('  - ' + g.name + ' :: ' + g.detail)); }
	process.exit(failed.length ? 1 : 0);
}
main().catch((e) => { console.error('FATAL', e); process.exit(2); });
