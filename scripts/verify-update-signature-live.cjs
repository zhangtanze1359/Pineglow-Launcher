#!/usr/bin/env node
/*
 * verify-update-signature-live.cjs —— 真机验证 R10「更新清单验签」的 fail-closed 行为。
 *
 * 场景（本机起一个 127.0.0.1 上的清单服务器，不依赖公网）：
 *   ① 无签名字段            → 必须拒绝，原因里带 UPD-SIG-001，且不得报更新可用
 *   ② 算法不是 ES256        → 必须拒绝，带 UPD-SIG-002
 *   ③ KeyId 未知            → 必须拒绝，带 UPD-SIG-003
 *   ④ 签名不是合法 base64   → 必须拒绝，带 UPD-SIG-005
 *   ⑤ KeyId 正确、签名格式合法但内容被改 → 必须拒绝，带 UPD-SIG-006
 *   ⑥ 全程 updateAvailable 不得为 true（不能把坏清单当可用更新）
 *
 * 说明：本轮**无法**验证「合法签名被接受」，因为内置公钥对应的私钥由发布方离线保管。
 *
 * 用法：node scripts/verify-update-signature-live.cjs --app <EXE> [--out dir] [--json report.json]
 * 退出码 0 无回归 / 1 有回归 / 2 用法错误。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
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

function baseManifest(overrides) {
	return Object.assign({
		version: '9.9.9',
		url: 'https://example.invalid/pineglow-launcher.exe',
		size: 1024,
		sha256: crypto.createHash('sha256').update('placeholder').digest('hex'),
		notes: 'verify-update-signature-live',
		publishedAt: '2026-12-26T00:00:00Z'
	}, overrides || {});
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (!args.app) { console.error('用法: node scripts/verify-update-signature-live.cjs --app <EXE> [--out dir] [--json report.json]'); process.exit(2); }
	const exe = path.resolve(args.app);
	if (!fs.existsSync(exe)) { console.error('找不到发布产物: ' + exe); process.exit(2); }
	const outDir = path.resolve(args.out || path.join(process.cwd(), 'evidence', 'update-signature'));
	fs.mkdirSync(outDir, { recursive: true });

	const checks = [];
	const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail: String(detail || '') }); console.log(`${ok ? '[OK  ]' : '[FAIL]'} ${name} :: ${detail || ''}`); };

	/* 清单服务器：路径决定返回哪份清单 */
	let current = baseManifest();
	const server = http.createServer((req, res) => {
		res.setHeader('content-type', 'application/json; charset=utf-8');
		res.end(JSON.stringify(current));
	});
	await new Promise((r) => server.listen(0, '127.0.0.1', r));
	const manifestPort = server.address().port;
	const manifestUrl = `http://127.0.0.1:${manifestPort}/update.json`;

	const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), '松光 验签 '));
	fs.copyFileSync(exe, path.join(workRoot, 'Pineglow.Launcher.exe'));
	fs.writeFileSync(path.join(workRoot, 'portable.flag'), 'portable');
	// 预写 config：把更新源指向本地清单服务器（不走公网）
	fs.mkdirSync(path.join(workRoot, 'data'), { recursive: true });
	fs.writeFileSync(path.join(workRoot, 'data', 'config.json'), JSON.stringify({ updateUrl: manifestUrl, gameDirectory: path.join(workRoot, 'data', '.minecraft') }, null, 2), 'utf8');

	// 2026-12-27：原来写死 50401，本机被 netsh 排除段 50390–50489 覆盖 → 监听必然失败（ECONNREFUSED）。
	// 改成每次从系统里拿一个真正空闲的端口。
	const apiPort = await new Promise((resolve) => {
		const s = require('net').createServer();
		s.unref();
		s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
	});
	const env = { ...process.env, PINEGLOW_API_PORT: String(apiPort), DOTNET_BUNDLE_EXTRACT_BASE_DIR: path.join(workRoot, 'extract') };
	delete env.PINEGLOW_UI_DIR;
	const child = spawn(path.join(workRoot, 'Pineglow.Launcher.exe'), [], { cwd: workRoot, stdio: 'ignore', env });

	try {
		let up = false;
		for (let i = 0; i < 90 && !up; i++) { await sleep(500); const s = await call(apiPort, 'GET', '/api/state', null, '', 3000); up = s.status === 200 || s.status === 401; }
		check('应用启动、LocalApi 可达', up, 'port=' + apiPort);
		const page = await call(apiPort, 'GET', '/v2.html', null, '', 10000);
		const m = /name="pineglow-session-token"\s+content="([0-9A-Fa-f]+)"/.exec(page.body || '');
		const token = m ? m[1] : '';
		check('取到会话令牌', !!token, token ? 'len=' + token.length : 'missing');

		const setCfg = await call(apiPort, 'POST', '/api/config', { updateUrl: manifestUrl }, token);
		check('把更新源指向本地清单服务器', setCfg.status === 200, 'status=' + setCfg.status + ' body=' + (setCfg.body || '').slice(0, 100));

		const cases = [
			{ name: '无签名字段 → UPD-SIG-001', expect: 'UPD-SIG-001', manifest: baseManifest() },
			{ name: '算法不是 ES256 → UPD-SIG-002', expect: 'UPD-SIG-002', manifest: baseManifest({ signatureAlgorithm: 'RS256', keyId: 'pg-update-2026a', signature: 'AAAA' }) },
			{ name: 'KeyId 未知 → UPD-SIG-003', expect: 'UPD-SIG-003', manifest: baseManifest({ signatureAlgorithm: 'ES256', keyId: 'pg-update-unknown', signature: crypto.randomBytes(64).toString('base64') }) },
			{ name: '签名非法 base64 → UPD-SIG-005', expect: 'UPD-SIG-005', manifest: baseManifest({ signatureAlgorithm: 'ES256', keyId: 'pg-update-2026a', signature: 'not-base64!!!' }) },
			{ name: '签名格式合法但内容被改 → UPD-SIG-006', expect: 'UPD-SIG-006', manifest: baseManifest({ signatureAlgorithm: 'ES256', keyId: 'pg-update-2026a', signature: crypto.randomBytes(64).toString('base64') }) }
		];

		for (const c of cases) {
			current = c.manifest;
			const res = await call(apiPort, 'GET', '/api/update/check', null, token, 60000);
			const body = res.body || '';
			const hit = body.includes(c.expect);
			const claimedAvailable = (res.json || {}).updateAvailable === true;
			check(c.name, res.status === 200 && hit && !claimedAvailable, 'status=' + res.status + ' hasCode=' + hit + ' updateAvailable=' + JSON.stringify((res.json || {}).updateAvailable) + ' err=' + ((res.json || {}).error || '').slice(0, 90));
			fs.writeFileSync(path.join(outDir, `check-${c.expect}.json`), body, 'utf8');
		}
	} catch (e) {
		check('脚本异常', false, String((e && e.message) || e));
	} finally {
		server.close();
		kill('Pineglow.Launcher.exe');
		await sleep(1000);
	}

	const failed = checks.filter((c) => !c.ok);
	const report = { generatedAt: new Date().toISOString(), app: exe, manifestUrl, outDir, checks, notCovered: ['合法签名被接受（私钥由发布方离线保管，本机无法签）', '真实更新包替换与重启'] };
	if (args.json) { fs.mkdirSync(path.dirname(path.resolve(args.json)), { recursive: true }); fs.writeFileSync(path.resolve(args.json), JSON.stringify(report, null, 2)); }
	console.log(`\nUPDATE-SIG RESULT=${failed.length ? 'FAIL' : 'PASS'} passed=${checks.length - failed.length}/${checks.length}`);
	if (failed.length) failed.forEach((f) => console.log('  - ' + f.name + ' :: ' + f.detail));
	process.exit(failed.length ? 1 : 0);
}
main().catch((e) => { console.error('FATAL', e); process.exit(2); });
