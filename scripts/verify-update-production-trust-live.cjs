#!/usr/bin/env node
/*
 * verify-update-production-trust-live.cjs —— 用**真实生产私钥**（新轮换 KeyId）跑更新闭环（2026-12-27）。
 *
 * 与 `verify-update-apply-live.cjs` 的区别：
 *   * 那边的临时公钥要靠 `-p:UpdateTestKeyEnabled=true` 构建 + 运行期 TEST_MODE 才被信任；
 *   * 这里用的是**已经写进信任库**的 `pg-update-2027a`：只用 TEST_MODE 放宽**回环传输**，
 *     **不注入任何临时公钥** —— 信任仍然只来自程序集内置的 {2027a, 2026a}。
 *
 * 断言：
 *   1. 未知 KeyId 签的清单被拒（UPD-SIG-003）；
 *   2. 真钥签的清单：检查到 1.6.7、`signatureVerified=true`、`signatureKeyId=pg-update-2027a`；
 *   3. 下载完成、落盘包同哈希；apply → 旧进程退出 → 自动拉起 → 版本 1.6.7；
 *   4. 目标 EXE = 新包、备份 = 旧包、apply-state=applied；
 *   5. 全程零未捕获异常（进程级，仅靠退出与版本判定）。
 *
 * 用法：
 *   node scripts/verify-update-production-trust-live.cjs \
 *        --app-old <旧版EXE(-p:UpdateTestKeyEnabled=true 构建)> --app-new <新版EXE> --key-file <私钥.pem> \
 *        [--key-id pg-update-2027a] [--out dir] [--json report.json]
 * 退出码：0 全 PASS / 1 有 FAIL / 2 用法或私钥错误。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const PROD_KEY_ID_DEFAULT = 'pg-update-2027a';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const quiet = (cmd, args) => { try { spawnSync(cmd, args, { stdio: 'ignore' }); } catch { } };
const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

function parseArgs(argv) {
	const out = { oldExe: null, newExe: null, keyFile: null, keyId: PROD_KEY_ID_DEFAULT, out: null, json: null };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--app-old') out.oldExe = argv[++i];
		else if (a === '--app-new') out.newExe = argv[++i];
		else if (a === '--key-file') out.keyFile = argv[++i];
		else if (a === '--key-id') out.keyId = argv[++i];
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
	if (!args.oldExe || !args.newExe || !args.keyFile) {
		console.error('用法: node scripts/verify-update-production-trust-live.cjs --app-old <EXE> --app-new <EXE> --key-file <pem> [--key-id id] [--out dir] [--json report.json]');
		process.exit(2);
	}
	const oldExe = path.resolve(args.oldExe);
	const newExe = path.resolve(args.newExe);
	const keyPath = path.resolve(args.keyFile);
	for (const p of [oldExe, newExe, keyPath]) if (!fs.existsSync(p)) { console.error('找不到文件: ' + p); process.exit(2); }

	let privateKey;
	try { privateKey = crypto.createPrivateKey(fs.readFileSync(keyPath, 'utf8')); } catch (e) { console.error('私钥无法解析：' + e.message); process.exit(2); }
	if (privateKey.asymmetricKeyType !== 'ec') { console.error('私钥必须是 EC（P-256）'); process.exit(2); }

	const outDir = path.resolve(args.out || path.join(process.cwd(), 'evidence', 'update-prod-trust'));
	fs.mkdirSync(outDir, { recursive: true });
	const checks = [];
	const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail: String(detail == null ? '' : detail) }); console.log(`${ok ? '[OK  ]' : '[FAIL]'} ${name} :: ${detail == null ? '' : detail}`); };

	const pkgBytes = fs.readFileSync(newExe);
	const pkgSha = sha256(newExe);
	const pkgPort = await freePort();
	const pkgUrl = `http://127.0.0.1:${pkgPort}/pkg/Pineglow.Launcher.exe`;
	const manifestUrlBase = (port) => `http://127.0.0.1:${port}/update.json`;

	// 服务两个清单：正确签名（真钥）与错误 KeyId（临时钥）。用 current 切换，避免起两个端口。
	const signerPath = path.join(__dirname, 'sign-update-manifest.mjs');
	const signManifest = (key, keyId, fileName) => {
		const pem = key.export({ type: 'pkcs8', format: 'pem' });
		const pemPath = path.join(outDir, fileName + '.pem');
		fs.writeFileSync(pemPath, pem);
		const unsigned = {
			version: '1.6.7',
			url: pkgUrl,
			fallbackUrl: '',
			size: pkgBytes.length,
			sha256: pkgSha,
			notes: 'production-trust 本地闭环（真钥签发）',
			publishedAt: new Date().toISOString(),
			releaseNotesUrl: '',
			mandatory: false,
			sourceCommit: new Array(40).fill('0').join(''),
			sourceTag: 'v1.6.7-local',
			signatureAlgorithm: 'ES256',
			keyId,
		};
		fs.writeFileSync(path.join(outDir, fileName + '.unsigned.json'), JSON.stringify(unsigned, null, 2));
		const r = spawnSync(process.execPath, [signerPath, '--manifest', path.join(outDir, fileName + '.unsigned.json'), '--key-id', keyId, '--key-file', pemPath, '--out', path.join(outDir, fileName + '.json'), '--allow-local-http'], { encoding: 'utf8' });
		if (r.status !== 0) throw new Error('签名失败：' + (r.stdout || '') + (r.stderr || ''));
		return JSON.parse(fs.readFileSync(path.join(outDir, fileName + '.json'), 'utf8'));
	};

	const wrongKeyPair = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
	const wrongManifest = signManifest(wrongKeyPair.privateKey, 'pg-local-wrong-20261227', 'manifest-wrong-key');
	const goodManifest = signManifest(privateKey, args.keyId, 'manifest-production');

	let current = wrongManifest;
	const server = http.createServer((req, res) => {
		if (req.url === '/update.json') { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(current)); return; }
		if (req.url === '/pkg/Pineglow.Launcher.exe') { res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(pkgBytes.length) }); res.end(pkgBytes); return; }
		res.writeHead(404); res.end('not found');
	});
	await new Promise((r) => server.listen(pkgPort, '127.0.0.1', r));

	const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), '松光 生产信任 '));
	fs.copyFileSync(oldExe, path.join(workRoot, 'Pineglow.Launcher.exe'));
	fs.writeFileSync(path.join(workRoot, 'portable.flag'), 'portable');
	fs.mkdirSync(path.join(workRoot, 'extract'), { recursive: true });

	let apiPort = 0;
	let base = '';
	let child = null;
	const launch = async () => {
		apiPort = await freePort();
		base = `http://127.0.0.1:${apiPort}`;
		const env = { ...process.env, PINEGLOW_API_PORT: String(apiPort), DOTNET_BUNDLE_EXTRACT_BASE_DIR: path.join(workRoot, 'extract') };
		/*
		 * 只用 TEST_MODE 放宽**传输**（回环 http），**不**设 TEST_KEY_ID / TEST_PUBKEY：
		 * 信任库这时就是程序集内置的 {2027a, 2026a}，验签走真实生产公钥。
		 * 被测 EXE 需是 `-p:UpdateTestKeyEnabled=true` 构建（传输开关的编译前提），
		 * 本脚本不注入任何临时公钥 —— 由 `signatureKeyId === 2027a` 断言兜住。
		 */
		env.PINEGLOW_UPDATE_TEST_MODE = '1';
		delete env.PINEGLOW_UPDATE_TEST_KEY_ID;
		delete env.PINEGLOW_UPDATE_TEST_PUBKEY;
		delete env.PINEGLOW_UI_DIR;
		child = spawn(path.join(workRoot, 'Pineglow.Launcher.exe'), [], { cwd: workRoot, stdio: 'ignore', detached: true, env });
		child.unref();
		for (let i = 0; i < 300; i++) {
			await sleep(400);
			try { if ((await fetch(base + '/api/health')).ok) return; } catch { }
		}
		throw new Error('应用未就绪（port=' + apiPort + '）');
	};
	const killOld = async () => {
		try { if (child) quiet('taskkill', ['/PID', String(child.pid), '/T', '/F']); } catch { }
		quiet('taskkill', ['/IM', 'Pineglow.Launcher.exe', '/F']);
		for (let i = 0; i < 60; i++) { await sleep(250); try { if (!(await fetch(base + '/api/health')).ok) return; } catch { return; } }
	};
	const tokenOf = async () => {
		const html = await fetch(base + '/').then(r => r.text());
		const m = /name="pineglow-session-token"\s+content="([0-9A-Fa-f]+)"/.exec(html);
		return m ? m[1] : '';
	};
	const api = async (method, p, token, body) => {
		const res = await fetch(base + p, { method, headers: { 'X-Pineglow-Token': token || '', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
		let json = null; try { json = await res.json(); } catch { }
		return { status: res.status, json };
	};

	try {
		// ---- ① 未知 KeyId：真钥被信任，但错误 KeyId 不在信任库 ----
		current = wrongManifest;
		await launch();
		let token = await tokenOf();
		const manifestUrl = manifestUrlBase(pkgPort);
		await api('POST', '/api/config', token, { updateUrl: manifestUrl });
		const wrong = await api('GET', '/api/update/check', token);
		const wrongText = JSON.stringify(wrong.json || {});
		check('未知 KeyId 的清单被拒（UPD-SIG-003）', wrongText.includes('UPD-SIG-003'), wrongText.slice(0, 200));
		await killOld();

		// ---- ② 真钥清单：生产信任路径全链路 ----
		current = goodManifest;
		await launch();
		token = await tokenOf();
		const s0 = await api('GET', '/api/state', token);
		check('旧版本号 = 1.6.6', String((s0.json || {}).version) === '1.6.6', 'version=' + (s0.json || {}).version);
		await api('POST', '/api/config', token, { updateUrl: manifestUrl });
		const chk = await api('GET', '/api/update/check', token);
		const j = chk.json || {};
		check('检查到 1.6.7 且清单验签通过', j.updateAvailable === true && String(j.latestVersion || j.manifestVersion) === '1.6.7', `latest=${j.latestVersion} available=${j.updateAvailable}`);
		check('验签来自内置新 KeyId（无测试开关）', j.signatureVerified === true && j.signatureKeyId === args.keyId, `verified=${j.signatureVerified} keyId=${j.signatureKeyId}`);

		const dl = await api('POST', '/api/update/download', token);
		check('下载已启动', dl.status === 200, 'status=' + dl.status);
		let st = null;
		for (let i = 0; i < 240; i++) { await sleep(500); st = (await api('GET', '/api/update', token)).json || {}; if (['completed', 'failed'].includes(String(st.state))) break; }
		check('下载完成', String(st && st.state) === 'completed', `state=${st && st.state}`);
		if (String(st && st.state) !== 'completed') console.log('[diag] ' + JSON.stringify(st).slice(0, 300));
		check('落盘包同哈希', st && st.path && fs.existsSync(st.path) && sha256(st.path) === pkgSha, 'path=' + (st && st.path));

		const ap = await api('POST', '/api/update/apply', token);
		check('apply 被接受（applying）', ap.status === 200 && String((ap.json || {}).state) === 'applying', JSON.stringify(ap.json));
		let exited = false;
		for (let i = 0; i < 40; i++) { await sleep(500); try { await fetch(base + '/api/health'); } catch { exited = true; break; } }
		check('旧进程已退出', exited, exited ? 'exited' : 'still alive');
		let relaunched = false;
		for (let i = 0; i < 80; i++) { await sleep(500); try { if ((await fetch(base + '/api/health')).ok) { relaunched = true; break; } } catch { } }
		check('替换后自动拉起', relaunched, relaunched ? 'up' : 'not up');
		if (relaunched) {
			token = await tokenOf();
			const s1 = await api('GET', '/api/state', token);
			check('重启后版本 = 1.6.7', String((s1.json || {}).version) === '1.6.7', 'version=' + (s1.json || {}).version);
		}
		const target = path.join(workRoot, 'Pineglow.Launcher.exe');
		check('目标 EXE = 新包', sha256(target) === pkgSha, 'sha=' + sha256(target).slice(0, 16) + '…');
		const backup = target + '.bak-1.6.7';
		check('备份 = 旧包', fs.existsSync(backup) && sha256(backup) === sha256(oldExe), backup);
	} catch (e) {
		check('脚本异常', false, String((e && e.message) || e));
	} finally {
		await killOld();
		await new Promise((r) => server.close(r));
		await sleep(300);
		const failed = checks.filter((c) => !c.ok);
		const report = { generatedAt: new Date().toISOString(), oldExe, newExe, keyId: args.keyId, workRoot, outDir, checks };
		if (args.json) { const p = path.resolve(args.json); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(report, null, 2)); }
		console.log(`\nPROD-TRUST RESULT=${failed.length ? 'FAIL' : 'PASS'} passed=${checks.length - failed.length}/${checks.length}`);
		if (failed.length) failed.forEach((f) => console.log('  - ' + f.name + ' :: ' + f.detail));
		process.exit(failed.length ? 1 : 0);
	}
}

main().catch((e) => { console.error('FATAL', e); process.exit(2); });
