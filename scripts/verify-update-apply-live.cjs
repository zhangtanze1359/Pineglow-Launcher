#!/usr/bin/env node
/*
 * verify-update-apply-live.cjs —— 真机闭环：签名被接受 → 下载 → 替换 → 重启生效（2026-12-27）。
 *
 * 这是 handoff §6.2 里「需要发布方私钥」那条缺口的本地闭环：
 *   * 用**临时 EC P-256 密钥**签一份清单（不发生产私钥，不入库）；
 *   * 旧版 EXE 必须是用 `-p:UpdateTestKeyEnabled=true` 构建的本地验收产物，
 *     且运行时同时给 `PINEGLOW_UPDATE_TEST_MODE=1` 才认这把临时公钥；
 *   * 新包是本机用 `-p:AssemblyVersion=1.6.7.0` 构建的另一个单文件 EXE，由本地 HTTP 服务提供。
 *
 * 断言（真实 LocalApi + 真实替换脚本 + 真实重启）：
 *   1. 不带 TEST_MODE 启动时，临时密钥签的清单**不被信任**（验签失败 → 不会出现 1.6.7）；
 *   2. 带 TEST_MODE 启动：来源取本机清单，`signatureVerified=true`、`signatureKeyId=临时 KeyId`；
 *   3. 下载完成、进度到 100%，落盘包 SHA-256 与清单一致；
 *   4. apply 被接受（state=applying）且旧进程真的退出；
 *   5. 替换脚本写了 `apply-state.json`，result=applied、version=1.6.7；
 *   6. 目标 EXE 字节与新包一致（SHA 相同），备份 `.bak-1.6.7` 是旧包；
 *   7. 重启后的新进程 `/api/health` 200，`/api/state` 版本变成 1.6.7。
 *
 * 用法：
 *   node scripts/verify-update-apply-live.cjs --old-exe <旧版EXE(带UpdateTestKeyEnabled)> \
 *        --new-exe <新版EXE(1.6.7)> [--out dir] [--json report.json]
 * 退出码：0 全 PASS / 1 有 FAIL / 2 用法错误。
 * 未覆盖：生产方式（生产私钥）签发；跨版本真实用户数据迁移；失败回滚路径（已有单测与脚本单测覆盖）。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const TEST_KEY_ID = 'pg-update-local-test-20261227';
const PAYLOAD_DOMAIN = 'pineglow-update-manifest-v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const quiet = (cmd, args) => { try { spawnSync(cmd, args, { stdio: 'ignore' }); } catch { } };
const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

function parseArgs(argv) {
	const out = { oldExe: null, newExe: null, out: null, json: null };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--old-exe') out.oldExe = argv[++i];
		else if (a === '--new-exe') out.newExe = argv[++i];
		else if (a === '--out') out.out = argv[++i];
		else if (a === '--json') out.json = argv[++i];
	}
	return out;
}

async function freePort() {
	return new Promise((resolve) => { const s = net.createServer(); s.unref(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
}

/** 与 UpdateSignatureVerifier.CanonicalPayload 逐字一致的规范化载荷。 */
function canonicalPayload(m) {
	const fields = [
		['version', m.version],
		['url', m.url],
		['fallbackUrl', m.fallbackUrl || ''],
		['size', String(m.size)],
		['sha256', String(m.sha256 || '').trim().toLowerCase()],
		['notes', m.notes || ''],
		['publishedAt', m.publishedAt || ''],
		['releaseNotesUrl', m.releaseNotesUrl || ''],
		['mandatory', m.mandatory ? 'true' : 'false'],
		['sourceCommit', m.sourceCommit || ''],
		['sourceTag', m.sourceTag || ''],
		['signatureAlgorithm', 'ES256'],
		['keyId', (m.keyId || '').trim()],
	];
	let payload = PAYLOAD_DOMAIN + '\n';
	for (const [name, value] of fields) payload += name + '=' + value.length + ':' + value + '\n';
	return payload;
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (!args.oldExe || !args.newExe) {
		console.error('用法: node scripts/verify-update-apply-live.cjs --old-exe <旧版EXE> --new-exe <新版EXE> [--out dir] [--json report.json]');
		process.exit(2);
	}
	const oldExe = path.resolve(args.oldExe);
	const newExe = path.resolve(args.newExe);
	for (const p of [oldExe, newExe]) if (!fs.existsSync(p)) { console.error('找不到构建产物: ' + p); process.exit(2); }
	const outDir = path.resolve(args.out || path.join(process.cwd(), 'evidence', 'update-apply'));
	fs.mkdirSync(outDir, { recursive: true });

	const checks = [];
	const gaps = [];
	const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail: String(detail == null ? '' : detail) }); console.log(`${ok ? '[OK  ]' : '[FAIL]'} ${name} :: ${detail == null ? '' : detail}`); };
	const gap = (name, detail) => { gaps.push({ name, detail: String(detail || '') }); console.log(`[GAP ] ${name} :: ${detail || ''}`); };

	// ---- 临时密钥与清单 ----
	const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
	const spkiBase64 = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
	const pkgBytes = fs.readFileSync(newExe);
	const pkgSha = sha256(newExe);
	const manifestPort = await freePort();
	const manifestUrl = `http://127.0.0.1:${manifestPort}/update.json`;
	const pkgUrl = `http://127.0.0.1:${manifestPort}/pkg/Pineglow.Launcher.exe`;

	let manifest = {
		version: '1.6.7',
		url: pkgUrl,
		fallbackUrl: '',
		size: pkgBytes.length,
		sha256: pkgSha,
		notes: '本地闭环验收包（临时密钥签发，仅本机使用）',
		publishedAt: new Date().toISOString(),
		releaseNotesUrl: '',
		mandatory: false,
		sourceCommit: new Array(40).fill('0').join(''),
		sourceTag: 'v1.6.7-local',
		signatureAlgorithm: 'ES256',
		keyId: TEST_KEY_ID,
	};
	/*
	 * 2026-12-27：不再在这个脚本里内联签名 —— 改成调用**product 用的那个签名工具**
	 * `scripts/sign-update-manifest.mjs`。这样跑通一次闭环就同时证明：
	 *   「签名工具的产物」能被真实启动器接受（不是只有脚本自己的算法自洽）。
	 */
	const pemPath = path.join(outDir, 'local-test-key.pem');
	fs.writeFileSync(pemPath, privateKey.export({ type: 'pkcs8', format: 'pem' }));
	const unsignedPath = path.join(outDir, 'manifest.unsigned.json');
	fs.writeFileSync(unsignedPath, JSON.stringify(manifest, null, 2));
	const signerPath = path.join(__dirname, 'sign-update-manifest.mjs');
	const signed = spawnSync(process.execPath, [signerPath, '--manifest', unsignedPath, '--key-id', TEST_KEY_ID, '--key-file', pemPath, '--out', path.join(outDir, 'manifest.json'), '--allow-local-http'], { encoding: 'utf8' });
	if (signed.status !== 0) throw new Error('sign-update-manifest.mjs 失败：' + (signed.stdout || '') + (signed.stderr || ''));
	manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
	if (Buffer.from(manifest.signature, 'base64').length !== 64) throw new Error('签名不是 64 字节 P1363');
	console.log('[update-apply] 清单已由 scripts/sign-update-manifest.mjs 签名（keyId=' + manifest.keyId + '）');

	const hits = [];
	const server = http.createServer((req, res) => {
		hits.push(req.url);
		if (req.url === '/update.json') {
			res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
			res.end(JSON.stringify(manifest));
			return;
		}
		if (req.url === '/pkg/Pineglow.Launcher.exe') {
			res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(pkgBytes.length) });
			res.end(pkgBytes);
			return;
		}
		res.writeHead(404); res.end('not found');
	});
	await new Promise((r) => server.listen(manifestPort, '127.0.0.1', r));

	const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), '松光 更新 '));
	fs.copyFileSync(oldExe, path.join(workRoot, 'Pineglow.Launcher.exe'));
	fs.writeFileSync(path.join(workRoot, 'portable.flag'), 'portable');
	fs.mkdirSync(path.join(workRoot, 'extract'), { recursive: true });

	// 每次启动换一个空闲端口：上一次被杀掉的实例可能还占着旧端口/TIME_WAIT，
	// 复用同一端口会让「应用未就绪」变成假故障。
	let apiPort = await freePort();
	let base = `http://127.0.0.1:${apiPort}`;
	let child = null;

	const tokenOf = async () => {
		const html = await fetch(base + '/').then(r => r.text());
		const m = /name="pineglow-session-token"\s+content="([0-9A-Fa-f]+)"/.exec(html);
		return m ? m[1] : '';
	};
	const api = async (method, apiPath, token, body) => {
		const res = await fetch(base + apiPath, {
			method,
			headers: { 'X-Pineglow-Token': token || '', ...(body ? { 'Content-Type': 'application/json' } : {}) },
			body: body ? JSON.stringify(body) : undefined,
		});
		let json = null; try { json = await res.json(); } catch { }
		return { status: res.status, json };
	};
	const launch = async (testMode, keyId) => {
		apiPort = await freePort();
		base = `http://127.0.0.1:${apiPort}`;
		const env = {
			...process.env,
			PINEGLOW_API_PORT: String(apiPort),
			DOTNET_BUNDLE_EXTRACT_BASE_DIR: path.join(workRoot, 'extract'),
			PINEGLOW_UPDATE_TEST_MODE: testMode ? '1' : '',
			PINEGLOW_UPDATE_TEST_KEY_ID: testMode ? (keyId || TEST_KEY_ID) : '',
			PINEGLOW_UPDATE_TEST_PUBKEY: testMode ? spkiBase64 : '',
		};
		if (!testMode) delete env.PINEGLOW_UPDATE_TEST_MODE, delete env.PINEGLOW_UPDATE_TEST_KEY_ID, delete env.PINEGLOW_UPDATE_TEST_PUBKEY;
		delete env.PINEGLOW_UI_DIR;
		const p = spawn(path.join(workRoot, 'Pineglow.Launcher.exe'), [], { cwd: workRoot, stdio: 'ignore', detached: true, env });
		p.unref();
		let earlyExit = '';
		p.once('exit', (code) => { earlyExit = 'exit=' + code; });
		for (let i = 0; i < 300; i++) {
			await sleep(400);
			try { if ((await fetch(base + '/api/health')).ok) return p; } catch { }
		}
		throw new Error('应用未就绪（apiPort=' + apiPort + (earlyExit ? '，进程已退出 ' + earlyExit : '') + '）');
	};
	const killOld = async () => {
		try { if (child) quiet('taskkill', ['/PID', String(child.pid), '/T', '/F']); } catch { }
		quiet('taskkill', ['/IM', 'Pineglow.Launcher.exe', '/F']);
		// 端口与单实例互斥都要真正释放后再起下一次，否则下一次 launch 会卡在「应用未就绪」。
		for (let i = 0; i < 60; i++) {
			await sleep(250);
			try {
				const r = await fetch(base + '/api/health');
				if (!r.ok) return;
			} catch { return; }
		}
	};

	try {
		// ---- ①a 反面一：不带 TEST_MODE，回环 http 清单连传输关都过不了（构建期开关不生效）----
		child = await launch(false);
		let token = await tokenOf();
		check('旧版启动（未开 TEST_MODE）', !!token, token ? 'ready' : 'no token');
		await api('POST', '/api/config', token, { updateUrl: manifestUrl });
		const blind = await api('GET', '/api/update/check', token);
		const blindVersion = (blind.json && (blind.json.latestVersion || blind.json.manifestVersion)) || '';
		const blindReason = JSON.stringify(blind.json || {});
		check('未开 TEST_MODE：本机清单不被接受（不会出现 1.6.7）', blind.status === 200 && blindVersion !== '1.6.7', `latest=${blindVersion || '—'}`);
		check('未开 TEST_MODE：拒绝原因落在传输/验签（不是"神秘无响应"）', blindReason.includes('HTTPS') || blindReason.includes('UPD-SIG'),
			blindReason.slice(0, 160));
		await killOld();

		// ---- ①b 反面二：TEST_MODE 开着但 KeyId 不对 → 验签必须失败（信任是按 KeyId 的，不是"开了就信"）----
		child = await launch(true, 'pg-update-local-wrong');
		token = await tokenOf();
		await api('POST', '/api/config', token, { updateUrl: manifestUrl });
		const wrongKey = await api('GET', '/api/update/check', token);
		const wrongReason = JSON.stringify(wrongKey.json || {});
		check('KeyId 不匹配时清单被拒（UPD-SIG-003）', wrongReason.includes('UPD-SIG-003'), wrongReason.slice(0, 200));
		await killOld();

		// ---- ② 正面：带 TEST_MODE 启动，走完 检查→下载→替换→重启 ----
		child = await launch(true);
		token = await tokenOf();
		const state0 = await api('GET', '/api/state', token);
		check('旧版本号 = 1.6.6', state0.status === 200 && String(state0.json.version) === '1.6.6', 'version=' + (state0.json && state0.json.version));
		const cfg = await api('POST', '/api/config', token, { updateUrl: manifestUrl });
		check('写入本机更新源（POST /api/config updateUrl）', cfg.status === 200, 'status=' + cfg.status);

		const chk = await api('GET', '/api/update/check', token);
		const j = chk.json || {};
		check('检查到 1.6.7 且清单验签通过', chk.status === 200 && j.updateAvailable === true && String(j.latestVersion || j.manifestVersion) === '1.6.7',
			`latest=${j.latestVersion} manifest=${j.manifestVersion} available=${j.updateAvailable}`);
		check('验签声明来自临时 KeyId', j.signatureVerified === true && j.signatureKeyId === TEST_KEY_ID,
			`verified=${j.signatureVerified} keyId=${j.signatureKeyId}`);
		check('清单声明的 SHA-256 = 本地新包', String(j.sha256 || '').toLowerCase() === pkgSha, 'sha=' + String(j.sha256 || '').slice(0, 16) + '…');
		if (!j.updateAvailable) {
			console.log('[diag] check 原始响应：' + JSON.stringify(j).slice(0, 700));
			console.log('[diag] 清单服务命中：' + hits.join(' '));
		}

		const dl = await api('POST', '/api/update/download', token);
		check('下载已启动', dl.status === 200, 'status=' + dl.status);
		let st = null;
		for (let i = 0; i < 240; i++) {
			await sleep(500);
			st = (await api('GET', '/api/update', token)).json || {};
			if (['completed', 'failed'].includes(String(st.state))) break;
		}
		check('下载完成', String(st && st.state) === 'completed', `state=${st && st.state} progress=${st && st.progress}`);
		if (String(st && st.state) !== 'completed') console.log('[diag] 下载失败详情：' + JSON.stringify(st).slice(0, 400));
		const pkgPath = st && st.path ? String(st.path) : '';
		check('落盘包与实际新包同哈希', pkgPath && fs.existsSync(pkgPath) && sha256(pkgPath) === pkgSha, 'path=' + pkgPath);

		const ap = await api('POST', '/api/update/apply', token);
		check('apply 被接受（applying）', ap.status === 200 && String((ap.json || {}).state) === 'applying', JSON.stringify(ap.json));

		// 旧进程应在约 1.2s 后退出；替换脚本等到它退出才动文件
		let exited = false;
		for (let i = 0; i < 40; i++) {
			await sleep(500);
			try { await fetch(base + '/api/health'); } catch { exited = true; break; }
		}
		check('旧进程已退出（替换脚本可以接管文件）', exited, exited ? 'exited' : 'still alive');

		// 替换脚本完成后会重新拉起目标
		let relaunched = false;
		for (let i = 0; i < 80; i++) {
			await sleep(500);
			try { if ((await fetch(base + '/api/health')).ok) { relaunched = true; break; } } catch { }
		}
		check('替换后已自动拉起新进程', relaunched, relaunched ? 'up' : 'not up');

		if (relaunched) {
			token = await tokenOf();
			const state1 = await api('GET', '/api/state', token);
			check('重启后版本号 = 1.6.7（替换真的生效）', state1.status === 200 && String(state1.json.version) === '1.6.7', 'version=' + (state1.json && state1.json.version));
		}

		const target = path.join(workRoot, 'Pineglow.Launcher.exe');
		check('目标 EXE 字节 = 新包', fs.existsSync(target) && sha256(target) === pkgSha, 'sha=' + sha256(target).slice(0, 16) + '…');
		const backup = target + '.bak-1.6.7';
		check('替换前备份存在且是旧包', fs.existsSync(backup) && sha256(backup) === sha256(oldExe), backup);

		// apply-state.json 在配置目录/updates 下；配置目录随 portable 落在工作目录
		let stateFile = null;
		const walk = (dir, depth) => {
			if (depth > 3) return;
			for (const name of fs.readdirSync(dir)) {
				const p = path.join(dir, name);
				let st2 = null; try { st2 = fs.statSync(p); } catch { continue; }
				if (st2.isDirectory()) walk(p, depth + 1);
				else if (name === 'apply-state.json') stateFile = p;
			}
		};
		walk(workRoot, 0);
		check('替换脚本写出 apply-state.json = applied', !!stateFile, stateFile || 'not found');
		if (stateFile) {
			const rec = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
			check('apply-state 记录 version=1.6.7 / result=applied', rec.result === 'applied' && String(rec.version) === '1.6.7', JSON.stringify(rec));
		} else {
			gap('未找到 apply-state.json', '替换结果没有落盘记录，只能靠版本号与 SHA 判成功');
		}
	} catch (e) {
		check('脚本异常', false, String((e && e.message) || e));
	} finally {
		await killOld();
		await new Promise((r) => server.close(r));
		await sleep(300);
		const failedForCleanup = checks.filter(c => !c.ok).length;
		const report = { generatedAt: new Date().toISOString(), oldExe, newExe, manifestUrl, workRoot, outDir, checks, gaps };
		if (args.json) { const p = path.resolve(args.json); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(report, null, 2)); }
		const failed = checks.filter((c) => !c.ok);
		console.log(`\nUPDATE-APPLY RESULT=${failed.length ? 'FAIL' : 'PASS'} passed=${checks.length - failed.length}/${checks.length} gaps=${gaps.length}`);
		if (failed.length) failed.forEach((f) => console.log('  - ' + f.name + ' :: ' + f.detail));
		process.exit(failed.length || failedForCleanup ? 1 : 0);
	}
}

main().catch((e) => { console.error('FATAL', e); process.exit(2); });
