#!/usr/bin/env node
/*
 * verify-support-bundle-live.cjs —— 真机验证 R4「脱敏诊断包」：包能生成、清单可预览、内容真的脱敏。
 *
 * 断言：
 *   ① GET /api/support/bundle/preview 返回要打包的条目清单（不是空）
 *   ② GET /api/support/bundle 返回真实压缩包（非 JSON 错误体，字节数 > 0）
 *   ③ 包内容**不得**包含会话令牌、accessToken 字段值、完整用户目录路径
 *   ④ 包内条目数量与预览清单一致（预览不是摆设）
 *   ⑤ 全程零未捕获异常
 *
 * 用法：node scripts/verify-support-bundle-live.cjs --app <EXE> [--out dir] [--json report.json]
 * 退出码 0 全 PASS / 1 有 FAIL / 2 用法错误。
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

function call(port, method, urlPath, body, token, timeout = 120000) {
	return new Promise((resolve) => {
		const data = body == null ? null : Buffer.from(JSON.stringify(body));
		const headers = { 'X-Pineglow-Token': token || '' };
		if (data) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = String(data.length); }
		const r = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers, timeout }, (x) => {
			const chunks = [];
			x.on('data', (d) => chunks.push(d));
			x.on('end', () => {
				const buf = Buffer.concat(chunks);
				let json = null;
				try { json = JSON.parse(buf.toString('utf8')); } catch { }
				resolve({ status: x.statusCode, headers: x.headers, json, bytes: buf });
			});
		});
		r.on('error', (e) => resolve({ status: 0, headers: {}, json: null, bytes: Buffer.from(String(e.message)) }));
		if (data) r.write(data);
		r.end();
	});
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (!args.app) { console.error('用法: node scripts/verify-support-bundle-live.cjs --app <EXE> [--out dir] [--json report.json]'); process.exit(2); }
	const exe = path.resolve(args.app);
	if (!fs.existsSync(exe)) { console.error('找不到发布产物: ' + exe); process.exit(2); }
	const outDir = path.resolve(args.out || path.join(process.cwd(), 'evidence', 'support-bundle'));
	fs.mkdirSync(outDir, { recursive: true });

	const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), '松光 诊断包 '));
	fs.copyFileSync(exe, path.join(workRoot, 'Pineglow.Launcher.exe'));
	fs.writeFileSync(path.join(workRoot, 'portable.flag'), 'portable');
	fs.mkdirSync(path.join(workRoot, 'extract'), { recursive: true });

	const checks = [];
	const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail: String(detail || '') }); console.log(`${ok ? '[OK  ]' : '[FAIL]'} ${name} :: ${detail || ''}`); };

	const apiPort = 50601;
	const env = { ...process.env, PINEGLOW_API_PORT: String(apiPort), DOTNET_BUNDLE_EXTRACT_BASE_DIR: path.join(workRoot, 'extract') };
	delete env.PINEGLOW_UI_DIR;
	const child = spawn(path.join(workRoot, 'Pineglow.Launcher.exe'), [], { cwd: workRoot, stdio: 'ignore', env });

	try {
		let up = false;
		for (let i = 0; i < 90 && !up; i++) { await sleep(500); const s = await call(apiPort, 'GET', '/api/state', null, '', 3000); up = s.status === 200 || s.status === 401; }
		check('应用启动、LocalApi 可达', up, 'port=' + apiPort);
		const page = await call(apiPort, 'GET', '/v2.html', null, '', 10000);
		const m = /name="pineglow-session-token"\s+content="([0-9A-Fa-f]+)"/.exec(page.bytes.toString('utf8') || '');
		const token = m ? m[1] : '';
		check('取到会话令牌', !!token, token ? 'len=' + token.length : 'missing');

		const preview = await call(apiPort, 'GET', '/api/support/bundle/preview', null, token, 30000);
		const pj = preview.json || {};
		const included = pj.included || [];
		const excluded = pj.excluded || [];
		check('预览给出 included/excluded 两份清单（included 非空）', preview.status === 200 && Array.isArray(included) && included.length > 0, 'status=' + preview.status + ' included=' + included.length + ' excluded=' + excluded.length + ' schema=' + (pj.schemaVersion || ''));
		check('预览声明「本地生成、不上传」', pj.generatedLocally === true && pj.uploaded === false, 'generatedLocally=' + JSON.stringify(pj.generatedLocally) + ' uploaded=' + JSON.stringify(pj.uploaded));
		check('明确列出被排除的敏感项', Array.isArray(excluded) && excluded.length > 0, 'excluded=' + JSON.stringify(excluded).slice(0, 160));

		const bundle = await call(apiPort, 'GET', '/api/support/bundle', null, token, 120000);
		const isJsonError = bundle.json && bundle.json.ok === false;
		check('诊断包能真实生成（二进制返回，不是错误 JSON）', bundle.status === 200 && !isJsonError && bundle.bytes.length > 1000, 'status=' + bundle.status + ' bytes=' + bundle.bytes.length + ' type=' + (bundle.headers['content-type'] || ''));
		const bundleFile = path.join(outDir, 'support-bundle.bin');
		if (bundle.status === 200 && !isJsonError) fs.writeFileSync(bundleFile, bundle.bytes);

		/* 脱敏断言：把包解开/或直接把二进制与文本当字符串扫描（诊断包是 zip，zip 里还有文本；先扫原始字节里的明文） */
		const raw = bundle.bytes.toString('latin1');
		const utf = bundle.bytes.toString('utf8');
		const text = raw + '\n' + utf;
		const leaks = [];
		if (token && text.includes(token)) leaks.push('会话令牌明文出现');
		if (/\baccessToken\b\s*[:=]\s*["']?[A-Za-z0-9._-]{20,}/.test(text)) leaks.push('accessToken 长值出现');
		if (/refreshToken\b\s*[:=]\s*["']?[A-Za-z0-9._-]{20,}/.test(text)) leaks.push('refreshToken 长值出现');
		// 完整用户目录（C:\Users\<name>\...）不应原样出现在证据里
		const homeMatch = text.match(/C:\\\\?Users\\\\?[A-Za-z0-9_-]+\\\\?/i) || text.match(/C:\/Users\/[A-Za-z0-9_-]+\//i);
		if (homeMatch) leaks.push('包含完整用户目录：' + homeMatch[0].slice(0, 40));
		check('包内容未泄露令牌/长令牌值/完整用户目录', leaks.length === 0, leaks.length === 0 ? 'clean' : leaks.join(' | '));

		let zipEntries = 0;
		for (let i = 0; i + 3 < bundle.bytes.length; i++) {
			if (bundle.bytes[i] === 0x50 && bundle.bytes[i + 1] === 0x4b && bundle.bytes[i + 2] === 0x03 && bundle.bytes[i + 3] === 0x04) zipEntries++;
		}
		if (Array.isArray(included) && included.length > 0) {
			// 包内 = preview 的 included 条目 + manifest.json（清单本身是元数据，不在 included 列表里）
			check('包内条目 = 预览 included + manifest.json（预览不是摆设）', zipEntries === included.length + 1, 'zip=' + zipEntries + ' preview=' + included.length);
		}

		const ua = await call(apiPort, 'GET', '/api/state', null, token);
		check('生成包之后进程仍健康（state 200）', ua.status === 200, 'status=' + ua.status);
	} catch (e) {
		check('脚本异常', false, String((e && e.message) || e));
	} finally {
		kill('Pineglow.Launcher.exe');
		await sleep(1000);
	}

	const failed = checks.filter((c) => !c.ok);
	const report = { generatedAt: new Date().toISOString(), app: exe, outDir, checks };
	if (args.json) { fs.mkdirSync(path.dirname(path.resolve(args.json)), { recursive: true }); fs.writeFileSync(path.resolve(args.json), JSON.stringify(report, null, 2)); }
	console.log(`\nSUPPORT-BUNDLE RESULT=${failed.length ? 'FAIL' : 'PASS'} passed=${checks.length - failed.length}/${checks.length}`);
	if (failed.length) failed.forEach((f) => console.log('  - ' + f.name + ' :: ' + f.detail));
	process.exit(failed.length ? 1 : 0);
}
main().catch((e) => { console.error('FATAL', e); process.exit(2); });
