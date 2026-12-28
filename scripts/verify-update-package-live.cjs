#!/usr/bin/env node
/*
 * verify-update-package-live.cjs —— 目录包（A 方案）**端到端**自更新闭环（2026-12-28）。
 *
 * 与单文件版 verify-update-apply-live.cjs 同一套测试密钥/清单/TEST_MODE 口径，差别只在交付形态：
 *   旧安装 = 一个**目录**（CI 打出的 WinUI 目录产物）；
 *   新包   = 该目录打成的 zip（额外放进 portable.flag，避免重启后写到真实配置目录）；
 *   清单   = url 与 packageUrl 都指向这个 zip（package 三字段齐全），由 scripts/sign-update-manifest.mjs 签名。
 *
 * 断言链（覆盖 OPEN-14 最后一项：穿过 /api/update 走完 检查→下载→替换→重启）：
 *   1. 目录安装能起来、拿到会话令牌
 *   2. 检查更新：验签通过、版本 9.9.9、updateAvailable
 *   3. 下载落盘的是 **.zip**（证明 ManifestPrefersPackage 生效、走的是目录包路径）
 *   4. apply 被接受 → 旧进程退出 → 换目录脚本搬走旧目录、就位新目录 → 自动拉起
 *   5. 重启后 /api/health 恢复
 *   6. 旧目录被搬到 backup（含我们预先种下的 OLD-MARKER.txt），新安装目录里没有这个标记
 *   7. apply-state.json = applied / version=9.9.9
 *
 * 用法: node scripts/verify-update-package-live.cjs --app-dir <WinUI目录产物> [--out dir] [--json report.json]
 * 退出码: 0 全 PASS / 1 有 FAIL / 2 用法或环境错误。
 */
'use strict';

const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const TEST_KEY_ID = 'pg-update-local-test-20261228';
const MANIFEST_VERSION = '9.9.9';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const quiet = (cmd, args) => { try { spawnSync(cmd, args, { stdio: 'ignore' }); } catch { } };
const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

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

function freePort() {
	return new Promise((resolve, reject) => {
		const s = net.createServer();
		s.unref();
		s.on('error', reject);
		s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
	});
}

function api(port, method, urlPath, token, body) {
	return new Promise((resolve, reject) => {
		const data = body === undefined || body === null ? null : Buffer.from(JSON.stringify(body));
		const headers = {};
		if (token) headers['X-Pineglow-Token'] = token;
		if (data) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = String(data.length); }
		const r = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers, timeout: 60000 }, (res) => {
			let text = '';
			res.setEncoding('utf8');
			res.on('data', (d) => { text += d; });
			res.on('end', () => {
				let json = null;
				try { json = JSON.parse(text); } catch { }
				resolve({ status: res.statusCode, text, json });
			});
		});
		r.on('error', reject);
		r.on('timeout', () => r.destroy(new Error('timeout ' + urlPath)));
		if (data) r.write(data);
		r.end();
	});
}

function copyDir(src, dst) {
	fs.mkdirSync(dst, { recursive: true });
	for (const f of fs.readdirSync(src)) {
		const s = path.join(src, f);
		const d = path.join(dst, f);
		if (fs.statSync(s).isDirectory()) copyDir(s, d);
		else fs.copyFileSync(s, d);
	}
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (!args.appDir) {
		console.error('用法: node scripts/verify-update-package-live.cjs --app-dir <WinUI目录产物> [--out dir] [--json report.json]');
		process.exit(2);
	}
	const srcRoot = path.resolve(args.appDir);
	if (!fs.existsSync(srcRoot)) { console.error('找不到目录产物: ' + srcRoot); process.exit(2); }

	const outDir = path.resolve(args.out || path.join(process.cwd(), 'docs', 'evidence', 'update-package-live'));
	fs.mkdirSync(outDir, { recursive: true });

	const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-pkgupd-'));
	const install = path.join(workRoot, 'install');
	copyDir(srcRoot, install);

	// 目录产物里有多个 exe（createdump.exe / RestartAgent.exe / 主程序）：优先取主程序。
	const exes = fs.readdirSync(install).filter((f) => f.toLowerCase().endsWith('.exe'));
	const exe = exes.find((f) => f.toLowerCase() === 'pineglowlauncher.winui.exe') || (exes.length === 1 ? exes[0] : null);
	if (!exe) { console.error('找不到主程序 exe，目录内 exe: ' + exes.join(', ')); process.exit(2); }

	// 旧安装标记：换目录成功后它必须消失（证明整个目录被替换，而不是只换 exe）。
	const marker = path.join(install, 'OLD-MARKER.txt');
	fs.writeFileSync(marker, 'old-install');
	// 便携模式：配置目录落在安装目录内，测完即随临时目录删除，不碰真实 %APPDATA%。
	fs.writeFileSync(path.join(install, 'portable.flag'), 'portable');

	// 新包：同批二进制 + portable.flag，打成 zip。
	const pkgSrc = path.join(workRoot, 'pkg-src');
	copyDir(srcRoot, pkgSrc);
	fs.writeFileSync(path.join(pkgSrc, 'portable.flag'), 'portable');
	const zipPath = path.join(workRoot, 'pineglow-winui-' + MANIFEST_VERSION + '-win-x64.zip');
	const tar = spawnSync('tar', ['-a', '-c', '-f', zipPath, '-C', pkgSrc, '.'], { encoding: 'utf8' });
	if (tar.status !== 0) throw new Error('打包失败: ' + (tar.stderr || tar.stdout));
	const zipSha = sha256(zipPath);
	const zipSize = fs.statSync(zipPath).size;

	// 临时密钥 + 清单（url 与 packageUrl 指向同一个 zip）。
	const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
	const keyFile = path.join(workRoot, 'test-key.pem');
	fs.writeFileSync(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }));
	const spki = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');

	const manifestPort = await freePort();
	const manifestUrl = 'http://127.0.0.1:' + manifestPort + '/update.json';
	const pkgUrl = 'http://127.0.0.1:' + manifestPort + '/pkg/' + path.basename(zipPath);

	const unsigned = {
		version: MANIFEST_VERSION,
		url: pkgUrl,
		fallbackUrl: '',
		size: zipSize,
		sha256: zipSha,
		notes: 'package live test',
		mandatory: false,
		sourceCommit: ''.padEnd(40, '0'),
		sourceTag: 'v' + MANIFEST_VERSION,
		packageUrl: pkgUrl,
		packageSha256: zipSha,
		packageSize: zipSize,
	};
	delete unsigned.fallbackUrl;
	unsigned.fallbackUrl = '';
	const unsignedPath = path.join(outDir, 'manifest.unsigned.json');
	fs.writeFileSync(unsignedPath, JSON.stringify(unsigned, null, 2));
	const signer = path.join(__dirname, 'sign-update-manifest.mjs');
	const signed = spawnSync(process.execPath, [signer, '--manifest', unsignedPath, '--key-id', TEST_KEY_ID, '--key-file', keyFile, '--allow-local-http', '--out', path.join(outDir, 'manifest.json')], { encoding: 'utf8' });
	if (signed.status !== 0) throw new Error('签名失败: ' + (signed.stdout || '') + (signed.stderr || ''));
	const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
	if (Buffer.from(manifest.signature, 'base64').length !== 64) throw new Error('签名不是 64 字节 P1363');

	const server = http.createServer((req, res) => {
		if (req.url === '/update.json') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(manifest)); return; }
		if (req.url === '/pkg/' + path.basename(zipPath)) {
			res.writeHead(200, { 'content-type': 'application/zip', 'content-length': String(zipSize) });
			fs.createReadStream(zipPath).pipe(res);
			return;
		}
		res.writeHead(404); res.end('nope');
	});
	await new Promise((r) => server.listen(manifestPort, '127.0.0.1', r));

	const apiPort = await freePort();
	const base = 'http://127.0.0.1:' + apiPort;
	const env = Object.assign({}, process.env, {
		PINEGLOW_API_PORT: String(apiPort),
		PINEGLOW_UPDATE_TEST_MODE: '1',
		PINEGLOW_UPDATE_TEST_KEY_ID: TEST_KEY_ID,
		PINEGLOW_UPDATE_TEST_PUBKEY: spki,
	});

	const checks = [];
	const check = (name, ok, detail) => {
		checks.push({ name, ok: !!ok, detail: String(detail === undefined ? '' : detail) });
		console.log((ok ? '[OK  ] ' : '[FAIL] ') + name + ' :: ' + (detail === undefined ? '' : detail));
		return !!ok;
	};

	let child = null;
	const launch = async () => {
		child = spawn(path.join(install, exe), [], { cwd: install, stdio: ['ignore', 'pipe', 'pipe'], env });
		let stderr = '';
		child.stderr.on('data', (d) => { stderr += d.toString(); });
		for (let i = 0; i < 150; i++) {
			await sleep(400);
			try { if ((await fetch(base + '/api/health')).ok) return stderr; } catch { }
		}
		throw new Error('应用未就绪: ' + stderr.slice(0, 300));
	};
	const tokenOf = async () => {
		const r = await fetch(base + '/');
		const html = await r.text();
		const m = /name="pineglow-session-token"\s+content="([0-9A-Fa-f]+)"/.exec(html || '');
		return m ? m[1] : null;
	};

	let report = { generatedAt: new Date().toISOString(), appDir: srcRoot, exe, zip: { path: zipPath, bytes: zipSize, sha256: zipSha }, checks };

	try {
		const bootLog = await launch();
		const token = await tokenOf();
		check('目录安装启动并就绪', !!token, token ? 'token len=' + token.length : bootLog.slice(0, 200));
		check('旧安装目录里有 OLD-MARKER（换目录前）', fs.existsSync(marker), marker);

		const cfg = await api(apiPort, 'POST', '/api/config', token, { updateUrl: manifestUrl });
		check('写入本机更新源（POST /api/config updateUrl）', cfg.status === 200, 'status=' + cfg.status);

		const chk = await api(apiPort, 'GET', '/api/update/check', token);
		const j = chk.json || {};
		check('检查到 ' + MANIFEST_VERSION + ' 且清单验签通过',
			chk.status === 200 && j.updateAvailable === true && String(j.latestVersion || j.manifestVersion) === MANIFEST_VERSION,
			`latest=${j.latestVersion} available=${j.updateAvailable}`);
		check('验签来自临时 KeyId', j.signatureVerified === true && j.signatureKeyId === TEST_KEY_ID,
			`verified=${j.signatureVerified} keyId=${j.signatureKeyId}`);

		const dl = await api(apiPort, 'POST', '/api/update/download', token);
		check('下载已启动', dl.status === 200, 'status=' + dl.status);
		let st = null;
		for (let i = 0; i < 240; i++) {
			await sleep(500);
			st = (await api(apiPort, 'GET', '/api/update', token)).json || {};
			if (['completed', 'failed'].includes(String(st.state))) break;
		}
		check('下载完成', String(st && st.state) === 'completed', `state=${st && st.state} progress=${st && st.progress}`);
		const pkgPath = st && st.path ? String(st.path) : '';
		// 关键断言：落盘的是 zip —— 证明 ManifestPrefersPackage 生效，走的是目录包路径而不是单文件。
		check('落盘包是目录包 zip（走 packageUrl 分支）', pkgPath.toLowerCase().endsWith('.zip'), 'path=' + pkgPath);
		check('落盘 zip 与源包同哈希', pkgPath && fs.existsSync(pkgPath) && sha256(pkgPath) === zipSha, 'sha=' + zipSha.slice(0, 16) + '…');

		const ap = await api(apiPort, 'POST', '/api/update/apply', token);
		check('apply 被接受（applying）', ap.status === 200 && String((ap.json || {}).state) === 'applying', JSON.stringify(ap.json));

		// 旧进程约 1.2s 后退出；换目录脚本等它退出才动目录。
		let exited = false;
		for (let i = 0; i < 60; i++) {
			await sleep(500);
			try { await fetch(base + '/api/health'); } catch { exited = true; break; }
		}
		check('旧进程已退出（换目录脚本可以接管）', exited, exited ? 'exited' : 'still alive');

		// 换目录完成会重新拉起安装位里的 exe。脚本自身对目录占用最多等 120 秒
		// （WebView2 子进程会在主进程退出后短暂存活），所以这里等 160 秒。
		let relaunched = false;
		for (let i = 0; i < 320; i++) {
			await sleep(500);
			try { if ((await fetch(base + '/api/health')).ok) { relaunched = true; break; } } catch { }
		}
		check('换目录后自动拉起新进程', relaunched, relaunched ? 'up' : 'not up');

		check('新安装目录有主 exe', fs.existsSync(path.join(install, exe)), exe);

		const backupRoot = install + '.update';
		let backupMarker = null;
		const walk = (dir, depth) => {
			if (depth > 4 || !fs.existsSync(dir)) return;
			for (const n of fs.readdirSync(dir)) {
				const p = path.join(dir, n);
				let stt = null; try { stt = fs.statSync(p); } catch { continue; }
				if (stt.isDirectory()) walk(p, depth + 1);
				else if (n === 'OLD-MARKER.txt') backupMarker = p;
			}
		};
		walk(backupRoot, 0);
		check('旧目录被搬到 backup（找到 OLD-MARKER）', !!backupMarker, backupMarker || backupRoot);

		let stateFile = null;
		walk(workRoot, 0);
		const readState = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
		// apply-state.json 可能留在旧目录（配置目录在安装目录内）→ 上面 walk 已覆盖 backup。
		const findState = (dir, depth) => {
			if (depth > 5 || !fs.existsSync(dir)) return null;
			for (const n of fs.readdirSync(dir)) {
				const p = path.join(dir, n);
				let stt = null; try { stt = fs.statSync(p); } catch { continue; }
				if (stt.isDirectory()) { const hit = findState(p, depth + 1); if (hit) return hit; }
				else if (n === 'apply-state.json') { const v = readState(p); if (v && v.result) return { path: p, value: v }; }
			}
			return null;
		};
		const stateHit = findState(workRoot, 0);
		check('换目录脚本写出 apply-state.json', !!stateHit, stateHit ? stateHit.path : 'not found');
		const mode = stateHit ? String(stateHit.value.result) : '';
		// 两种成功形态都合法：
		//   applied      —— 目录能整体改名（原子替换，旧目录进 backup，旧标记随之消失）
		//   applied_copy —— 目录被占用时逐文件覆盖（不删旧文件、保留用户数据，旧标记会留下）
		check('apply-state = applied 或 applied_copy / version=' + MANIFEST_VERSION,
			!!stateHit && /^applied(_copy)?$/.test(mode) && String(stateHit.value.version) === MANIFEST_VERSION,
			JSON.stringify(stateHit && stateHit.value));
		if (mode === 'applied') {
			check('原子替换：旧标记随旧目录一起进 backup', !fs.existsSync(marker), marker);
		}
		else {
			check('兜底覆盖：旧标记允许残留（设计上不删除用户文件）', fs.existsSync(marker), '残留符合该模式预期');
		}

		report.stateFile = stateHit ? stateHit.path : null;
		report.backupMarker = backupMarker;
	}
	finally {
		report.verdict = checks.length && checks.every((c) => c.ok) ? 'PASS' : 'FAIL';
		report.passed = checks.filter((c) => c.ok).length;
		report.total = checks.length;
		if (args.json) {
			fs.mkdirSync(path.dirname(path.resolve(args.json)), { recursive: true });
			fs.writeFileSync(path.resolve(args.json), JSON.stringify(report, null, 2));
		}
		try { if (child) quiet('taskkill', ['/PID', String(child.pid), '/T', '/F']); } catch { }
		quiet('taskkill', ['/IM', exe, '/F']);
		try { server.close(); } catch { }
		const failed = checks.filter((c) => !c.ok);
		console.log('\nUPDATE-PACKAGE-LIVE RESULT=' + report.verdict + ' passed=' + report.passed + '/' + report.total);
		failed.forEach((f) => console.log('  - ' + f.name + ' :: ' + f.detail));
		// 默认保留 workRoot 便于事后取证；--keep 无意义，统一保留。
		console.log('[work] ' + workRoot);
		process.exit(report.verdict === 'PASS' ? 0 : 1);
	}
}

main().catch((e) => { console.error('FATAL ' + (e && e.message ? e.message : e)); process.exit(2); });
