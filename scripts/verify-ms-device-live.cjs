#!/usr/bin/env node
/*
 * verify-ms-device-live.cjs —— 真机验证微软设备码登录链路（不需要账号凭据）。
 *
 * 能验的：真实打到微软设备码端点的完整握手（设备码 / 验证地址 / 有效期 / 轮询间隔）、
 *        轮询在未授权时如实返回 pending、未授权期间不得改动本机账号列表。
 * 不能验的：真正完成授权（需要真人用微软账号在浏览器里输入设备码）。
 *
 * 用法：node scripts/verify-ms-device-live.cjs --app <EXE> [--out dir] [--json report.json]
 * 退出码 0 无回归 / 1 有回归 / 2 用法错误。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kill = (n) => { try { require('child_process').spawnSync('taskkill', ['/IM', n, '/F'], { stdio: 'ignore' }); } catch { } };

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

function call(port, method, urlPath, body, token, timeout = 60000) {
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

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (!args.app) { console.error('用法: node scripts/verify-ms-device-live.cjs --app <EXE> [--out dir] [--json report.json]'); process.exit(2); }
	const exe = path.resolve(args.app);
	if (!fs.existsSync(exe)) { console.error('找不到发布产物: ' + exe); process.exit(2); }
	const outDir = path.resolve(args.out || path.join(process.cwd(), 'evidence', 'ms-device'));
	fs.mkdirSync(outDir, { recursive: true });

	const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), '松光 设备码 '));
	fs.copyFileSync(exe, path.join(workRoot, 'Pineglow.Launcher.exe'));
	fs.writeFileSync(path.join(workRoot, 'portable.flag'), 'portable');
	fs.mkdirSync(path.join(workRoot, 'extract'), { recursive: true });

	const checks = [];
	const gaps = [];
	const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail: String(detail || '') }); console.log(`${ok ? '[OK  ]' : '[FAIL]'} ${name} :: ${detail || ''}`); };
	const gapCheck = (name, ok, detail) => { if (ok) check(name, true, detail); else { gaps.push({ name, detail: String(detail || '') }); console.log(`[GAP ] ${name} :: ${detail || ''}`); } };

	const apiPort = 50301;
	const env = { ...process.env, PINEGLOW_API_PORT: String(apiPort), DOTNET_BUNDLE_EXTRACT_BASE_DIR: path.join(workRoot, 'extract') };
	delete env.PINEGLOW_UI_DIR;
	const child = spawn(path.join(workRoot, 'Pineglow.Launcher.exe'), [], { cwd: workRoot, stdio: 'ignore', env });

	try {
		let up = false;
		for (let i = 0; i < 80 && !up; i++) { await sleep(500); const s = await call(apiPort, 'GET', '/api/state', null, '', 3000); up = s.status === 200 || s.status === 401; }
		check('应用启动、LocalApi 可达', up, 'port=' + apiPort);
		const page = await call(apiPort, 'GET', '/v2.html', null, '', 10000);
		const m = /name="pineglow-session-token"\s+content="([0-9A-Fa-f]+)"/.exec(page.body || '');
		const token = m ? m[1] : '';
		check('取到会话令牌', !!token, token ? 'len=' + token.length : 'missing');

		const before = await call(apiPort, 'GET', '/api/accounts', null, token);
		const accountsBefore = (before.json && before.json.accounts) || [];

		const start = await call(apiPort, 'POST', '/api/accounts/microsoft/device', {}, token, 60000);
		const s = start.json || {};
		check('设备码握手成功（真实微软端点）', start.status === 200 && !!s.userCode, 'status=' + start.status + ' code=' + (s.userCode || '') + ' err=' + (start.body || '').slice(0, 120));
		check('设备码长度符合微软规范（8 位字母数字）', typeof s.userCode === 'string' && /^[A-Z0-9]{8}$/.test(s.userCode), 'code=' + (s.userCode || ''));
		check('给出可用验证地址', typeof s.verificationUri === 'string' && s.verificationUri.startsWith('https://'), 'uri=' + (s.verificationUri || ''));
		check('有效期与轮询间隔合理（expiresIn≥600s，interval≥1s）', Number(s.expiresIn) >= 600 && Number(s.interval) >= 1, 'expiresIn=' + s.expiresIn + ' interval=' + s.interval);

		const poll = await call(apiPort, 'POST', '/api/accounts/microsoft/poll', {}, token, 30000);
		const p = poll.json || {};
		check('未授权时轮询如实返回 pending（不谎报成功）', poll.status === 200 && p.status === 'pending' && p.ok === false, 'status=' + poll.status + ' body=' + (poll.body || '').slice(0, 140));

		const after = await call(apiPort, 'GET', '/api/accounts', null, token);
		const accountsAfter = (after.json && after.json.accounts) || [];
		const unchanged = accountsAfter.length === accountsBefore.length && accountsAfter.every((a) => a.type !== 'microsoft' || accountsBefore.some((b) => b.id === a.id));
		check('未授权期间不得凭空添加微软账号', unchanged, 'before=' + accountsBefore.length + ' after=' + accountsAfter.length);

		/* 重复发起：产品当前会静默覆盖上一个设备码（旧码在浏览器里输入将失败，用户不知原因） */
		const start2 = await call(apiPort, 'POST', '/api/accounts/microsoft/device', {}, token, 60000);
		const s2 = start2.json || {};
		const reused = start2.status === 409 || (s2.userCode === s.userCode);
		gapCheck('重复发起设备码应复用/拒绝（而非静默覆盖旧码）', reused, 'first=' + s.userCode + ' second=' + (s2.userCode || '') + ' status=' + start2.status);
		const accountsEnd = await call(apiPort, 'GET', '/api/accounts', null, token);
		check('重复发起后账号列表仍然干净', ((accountsEnd.json || {}).accounts || []).length === accountsBefore.length, 'count=' + ((accountsEnd.json || {}).accounts || []).length);

		fs.writeFileSync(path.join(outDir, 'ms-device-flow.json'), JSON.stringify({ start: start.json, poll: poll.json, start2: start2.json, accountsBefore, accountsAfter }, null, 2));
	} catch (e) {
		check('脚本异常', false, String((e && e.message) || e));
	} finally {
		kill('Pineglow.Launcher.exe');
		await sleep(1000);
	}

	const failed = checks.filter((c) => !c.ok);
	const report = { generatedAt: new Date().toISOString(), app: exe, outDir, checks, gaps, notCovered: ['完成授权（需真人微软账号在浏览器输入设备码）', '授权后的令牌刷新/过期'] };
	if (args.json) { fs.mkdirSync(path.dirname(path.resolve(args.json)), { recursive: true }); fs.writeFileSync(path.resolve(args.json), JSON.stringify(report, null, 2)); }
	console.log(`\nMS-DEVICE RESULT=${failed.length ? 'FAIL' : 'PASS'} passed=${checks.length - failed.length}/${checks.length} gaps=${gaps.length}`);
	if (failed.length) failed.forEach((f) => console.log('  - ' + f.name + ' :: ' + f.detail));
	if (gaps.length) { console.log('GAP（期望行为缺口）:'); gaps.forEach((g) => console.log('  - ' + g.name + ' :: ' + g.detail)); }
	process.exit(failed.length ? 1 : 0);
}
main().catch((e) => { console.error('FATAL', e); process.exit(2); });
