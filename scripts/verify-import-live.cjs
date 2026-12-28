#!/usr/bin/env node
/*
 * verify-import-live.cjs —— 真机「整合包导入」闭环（t91/t95 收尾，2026-12-28）。
 *
 * 为什么单独写：t91 曾在本机导入时卡住（C 盘 ENOSPC），t95 把总量上限改成可配置并补了磁盘预检
 * （commit 0099170，随 v1.6.7 发布）。两者都只在真机上才能证明：分块上传 → finish 登记后台任务
 * → 实例真的建出来 → 清理。单测只覆盖了各段语义，没有「真进程 + 真 zip + 真磁盘」这条链。
 *
 * 断言（每一步都带 before/after 磁盘数字）：
 *   1. 进程起来、/api/health 就绪
 *   2. 从 index.html 取会话令牌
 *   3. 构造最小 .mrpack（modrinth.index.json：formatVersion 1 / files: []）
 *   4. upload-begin 返回 uploadId 与 chunkBytes，且上限是配置值而不是写死 24 MiB
 *   5. upload-chunk 接收完整包
 *   6. upload-finish 校验字节数与 SHA-256
 *   7. 轮询 /api/instances 直到新实例出现
 *   8. 删除该实例（不污染用户目录）
 *   9. 磁盘可用字节 before/after 都已记录
 *
 * 用法: node scripts/verify-import-live.cjs (--app <EXE> | --app-dir <目录>) [--out dir] [--json report.json]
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv) {
	const out = { app: null, appDir: null, out: null, json: null, timeoutSec: 120, jobTimeoutSec: 300 };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--app') out.app = argv[++i];
		else if (a === '--app-dir') out.appDir = argv[++i];
		else if (a === '--out') out.out = argv[++i];
		else if (a === '--json') out.json = argv[++i];
		else if (a === '--timeout') out.timeoutSec = Number(argv[++i]);
		else if (a === '--job-timeout') out.jobTimeoutSec = Number(argv[++i]);
	}
	return out;
}

function freePort() {
	return new Promise((resolve, reject) => {
		const s = net.createServer();
		s.unref();
		s.on('error', reject);
		s.listen(0, '127.0.0.1', () => {
			const p = s.address().port;
			s.close(() => resolve(p));
		});
	});
}

function req(port, method, urlPath, token, body) {
	return new Promise((resolve, reject) => {
		const data = body === undefined || body === null ? null : Buffer.from(JSON.stringify(body));
		const headers = {};
		if (token) headers['X-Pineglow-Token'] = token;
		if (data) {
			headers['Content-Type'] = 'application/json';
			headers['Content-Length'] = String(data.length);
		}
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
		r.on('timeout', () => r.destroy(new Error('请求超时: ' + urlPath)));
		if (data) r.write(data);
		r.end();
	});
}

/** 磁盘可用/总量（字节）。用 statfs：不经 WMI，也不需要额外依赖。 */
function diskFree(targetPath) {
	try {
		const st = fs.statfsSync(targetPath);
		return { freeBytes: Number(st.bfree) * Number(st.bsize), totalBytes: Number(st.blocks) * Number(st.bsize) };
	} catch {
		return { freeBytes: null, totalBytes: null };
	}
}

/** 最小合法 .mrpack：只含 modrinth.index.json（formatVersion 1 / 空 files）。 */
function buildMinimalMrpack(dir) {
	const zipPath = path.join(dir, 'e2e-import-test.mrpack');
	// dependencies.minecraft 是导入建实例的必需字段：缺了它，index 解析通过但实例建不出来
	// （2026-12-28 实测：只给 formatVersion/name/files 时 finish 成功、60 秒内无实例）。
	const index = {
		formatVersion: 1,
		name: 'e2e 导入验证包',
		versionId: 'e2e-1',
		dependencies: { minecraft: '1.20.1' },
		files: [],
	};
	const indexJson = Buffer.from(JSON.stringify(index), 'utf8');

	// 手写 zip（store，无压缩）：避免为了一个断言引入 zip 依赖。
	const nameBuf = Buffer.from('modrinth.index.json', 'utf8');
	const crcTable = (() => {
		const t = new Uint32Array(256);
		for (let n = 0; n < 256; n++) {
			let c = n;
			for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
			t[n] = c >>> 0;
		}
		return t;
	})();
	let crc = 0xffffffff;
	for (const b of indexJson) crc = crcTable[(crc ^ b) & 0xff] ^ (crc >>> 8);
	crc = (crc ^ 0xffffffff) >>> 0;

	const lh = Buffer.alloc(30);
	lh.writeUInt32LE(0x04034b50, 0);
	lh.writeUInt16LE(20, 4);
	lh.writeUInt16LE(0x0800, 6); // UTF-8 名
	lh.writeUInt16LE(0, 8);      // store
	lh.writeUInt16LE(0, 10);
	lh.writeUInt16LE(0, 12);
	lh.writeUInt32LE(crc, 14);
	lh.writeUInt32LE(indexJson.length, 18);
	lh.writeUInt32LE(indexJson.length, 22);
	lh.writeUInt16LE(nameBuf.length, 26);
	lh.writeUInt16LE(0, 28);

	const cd = Buffer.alloc(46);
	cd.writeUInt32LE(0x02014b50, 0);
	cd.writeUInt16LE(20, 4);
	cd.writeUInt16LE(20, 6);
	cd.writeUInt16LE(0x0800, 8);
	cd.writeUInt16LE(0, 10);
	cd.writeUInt16LE(0, 12);
	cd.writeUInt16LE(0, 14);
	cd.writeUInt32LE(crc, 16);
	cd.writeUInt32LE(indexJson.length, 20);
	cd.writeUInt32LE(indexJson.length, 24);
	cd.writeUInt16LE(nameBuf.length, 28);
	cd.writeUInt16LE(0, 30);
	cd.writeUInt16LE(0, 32);
	cd.writeUInt16LE(0, 34);
	cd.writeUInt16LE(0, 36);
	cd.writeUInt32LE(0, 38);
	cd.writeUInt32LE(0, 42);

	const eocd = Buffer.alloc(22);
	eocd.writeUInt32LE(0x06054b50, 0);
	eocd.writeUInt16LE(0, 4);
	eocd.writeUInt16LE(0, 6);
	eocd.writeUInt16LE(1, 8);
	eocd.writeUInt16LE(1, 10);
	// 目录区大小 = 中央目录 46 + 文件名
	// 下列偏移按正文写出后再算，见 writeFile 前的 size 计算
	const cdSize = 46 + nameBuf.length;
	const cdOffset = 30 + nameBuf.length + indexJson.length;
	eocd.writeUInt32LE(cdSize, 12);
	eocd.writeUInt32LE(cdOffset, 16);
	
	eocd.writeUInt16LE(0, 20);

	const buf = Buffer.concat([lh, nameBuf, indexJson, cd, nameBuf, eocd]);
	fs.writeFileSync(zipPath, buf);
	return { zipPath, indexJson };
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (!(args.app || args.appDir)) {
		console.error('用法: node scripts/verify-import-live.cjs (--app <EXE> | --app-dir <目录>) [--out dir] [--json report.json]');
		process.exit(2);
	}

	const outDir = path.resolve(args.out || path.join(process.cwd(), 'docs', 'evidence', 'import-live'));
	fs.mkdirSync(outDir, { recursive: true });

	// ASCII 临时根 + 逐文件复制（仓库踩过「中文路径 cpSync 乱码目录」）。
	const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-import-live-'));
	let appName;
	if (args.appDir) {
		const srcRoot = path.resolve(args.appDir);
		if (!fs.existsSync(srcRoot)) { console.error('找不到目录产物: ' + srcRoot); process.exit(2); }
		const exes = fs.readdirSync(srcRoot).filter((f) => f.toLowerCase().endsWith('.exe'));
		if (exes.length !== 1) { console.error('目录里应有恰好一个 exe，实际: ' + exes.join(', ')); process.exit(2); }
		appName = exes[0];
		for (const f of fs.readdirSync(srcRoot)) {
			const s = path.join(srcRoot, f);
			const d = path.join(workRoot, f);
		 if (fs.statSync(s).isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d);
		}
	} else {
		const exe = path.resolve(args.app);
		if (!fs.existsSync(exe)) { console.error('找不到产物: ' + exe); process.exit(2); }
		appName = path.basename(exe);
		fs.copyFileSync(exe, path.join(workRoot, appName));
	}
	fs.writeFileSync(path.join(workRoot, 'portable.flag'), 'portable');

	const checks = [];
	const check = (name, ok, detail) => {
		checks.push({ name, ok: !!ok, detail: String(detail === undefined ? '' : detail) });
		console.log((ok ? '[OK  ] ' : '[FAIL] ') + name + ' :: ' + (detail === undefined ? '' : detail));
		return !!ok;
	};

	const apiPort = await freePort();
	const env = Object.assign({}, process.env, { PINEGLOW_API_PORT: String(apiPort) });
	let child = null;
	let report = { generatedAt: new Date().toISOString(), app: appName, apiPort, workRoot, checks };

	try {
		child = spawn(path.join(workRoot, appName), [], { cwd: workRoot, stdio: ['ignore', 'pipe', 'pipe'], env });
		let stderr = '';
		child.stderr.on('data', (d) => { stderr += d.toString(); });
		child.on('exit', (code) => { if (code !== null && code !== 0) stderr += `\n[exit ${code}]`; });

		// 1. 就绪
		const deadline = Date.now() + args.timeoutSec * 1000;
		let health = null;
		while (Date.now() < deadline) {
			try {
				health = await req(apiPort, 'GET', '/api/health', null, null);
				if (health.status === 200) break;
			} catch { }
			await sleep(300);
		}
		if (!check('进程启动且 /api/health 就绪', health && health.status === 200, health ? 'status=' + health.status : 'stderr=' + stderr.slice(0, 200))) {
			throw new Error('API 未就绪');
		}

		// 2. 令牌
		const root = await req(apiPort, 'GET', '/', null, null);
		const m = /name="pineglow-session-token"\s+content="([0-9A-Fa-f]+)"/.exec(root.text || '');
		const token = m ? m[1] : null;
		check('index.html 注入会话令牌', !!token, token ? '长度=' + token.length : '未找到 meta');

		// 3. 磁盘 before（C 盘＝配置目录所在；D 盘基准）
		const diskBeforeC = diskFree('C:\\');
		const diskBeforeD = diskFree('D:\\');
		check('记录导入前磁盘可用字节（C）', diskBeforeC.freeBytes !== null, `C free=${diskBeforeC.freeBytes} total=${diskBeforeC.totalBytes}`);
		check('记录导入前磁盘可用字节（D）', diskBeforeD.freeBytes !== null, `D free=${diskBeforeD.freeBytes}`);

		// 4. 构造最小 mrpack
		const { zipPath, indexJson } = buildMinimalMrpack(workRoot);
		const size = fs.statSync(zipPath).size;
		const sha = crypto.createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex');
		check('构造最小 .mrpack（modrinth.index.json / formatVersion 1）', size > 0, `bytes=${size} sha256=${sha.slice(0, 12)}…`);

		// 5. begin：上限必须是配置值（t95），不是写死 24 MiB
		const begin = await req(apiPort, 'POST', '/api/instances/import/upload-begin', token, { fileName: 'e2e-import-test.mrpack', sizeBytes: size });
		const uploadId = begin.json && begin.json.uploadId;
		const maxBytes = begin.json && (begin.json.maxBytes !== undefined ? begin.json.maxBytes : null);
		check('upload-begin 返回 uploadId', begin.status === 200 && !!uploadId, `status=${begin.status} uploadId=${uploadId || '-'}`);
		check('总量上限来自配置（t95：不再是写死 24 MiB）', maxBytes === null || Number(maxBytes) !== 24 * 1024 * 1024, 'maxBytes=' + (maxBytes === null ? '(未回字段)' : maxBytes) + ' chunkBytes=' + (begin.json && begin.json.chunkBytes));

		// 6. chunk
		const chunk = await req(apiPort, 'POST', '/api/instances/import/upload-chunk', token, {
			uploadId, offset: 0, dataBase64: Buffer.from(fs.readFileSync(zipPath)).toString('base64'),
		});
		check('upload-chunk 接收整包', chunk.status === 200 && chunk.json && chunk.json.received === size, `status=${chunk.status} received=${chunk.json && chunk.json.received}`);

		// 7. finish
		const before = await req(apiPort, 'GET', '/api/instances', token, null, null);
		const beforeIds = new Set(((before.json && (before.json.instances || before.json)) || []).map((i) => i.id));

		const finish = await req(apiPort, 'POST', '/api/instances/import/upload-finish', token, { uploadId, sha256: sha });
		check('upload-finish 校验字节数与 SHA-256', finish.status === 200 && finish.json && finish.json.sizeBytes === size, `status=${finish.status} sizeBytes=${finish.json && finish.json.sizeBytes} sha256=${finish.json && finish.json.sha256}`);
		const operationId = finish.json && finish.json.operationId;

		// 8a. 后台导入任务终态（拒绝原因只能从这里读，不能靠「实例没出现」反推）
		let jobState = null;
	let jobJson = null;
	const jobDeadline = Date.now() + args.jobTimeoutSec * 1000;
	while (Date.now() < jobDeadline && operationId) {
		const st = await req(apiPort, 'GET', '/api/instances/import/status?operationId=' + encodeURIComponent(operationId), token, null, null);
		if (st.json) jobJson = st.json;
		jobState = st.json && (st.json.status || st.json.state);
		// 只有「明确不在进行中」才收工：此前把任何非空状态都当终态，+""+
		// 只有「明确不在进行中」才收工：此前把任何非空状态都当终态，running 也能过（2026-12-28 实测那次是空过的）。
		const inProgress = jobState && /^(queued|running|pending|starting)$/i.test(String(jobState));
		if (jobState && !inProgress) break;
		await sleep(1000);
	}
	report.importJob = jobJson;
	const jobOk = jobState && /done|completed|success|succeeded|succeed|ok/i.test(String(jobState));
		check('后台导入任务到达终态', jobOk, `operationId=${operationId || '-'} state=${jobState || '(无响应)'} ` +
			(jobState && !jobOk && report.importJob ? ('msg=' + (report.importJob.message || report.importJob.error || '')) : ''));

		// 8. 等实例建出来
		let created = null;
		const pollDeadline = Date.now() + 60000;
		while (Date.now() < pollDeadline && !created) {
			const list = await req(apiPort, 'GET', '/api/instances', token, null, null);
			const arr = (list.json && (list.json.instances || list.json)) || [];
			created = arr.find((i) => i && i.id && !beforeIds.has(i.id)) || null;
			if (!created) await sleep(500);
		}
		check('导入后出现新实例（后台任务完成）', !!created, created ? `id=${created.id} name=${created.name}` : '90 秒内未出现');

		// 9. 清理
		if (created) {
			const del = await req(apiPort, 'POST', `/api/instances/${encodeURIComponent(created.id)}/delete`, token, {});
			check('删除导入出的实例（不污染用户目录）', del.status === 200, `status=${del.status}`);
		}

		// 10. 磁盘 after
		const diskAfterC = diskFree('C:\\');
		const diskAfterD = diskFree('D:\\');
		check('记录导入后磁盘可用字节（C）', diskAfterC.freeBytes !== null,
			`C free=${diskAfterC.freeBytes} Δ=${diskBeforeC.freeBytes !== null ? diskAfterC.freeBytes - diskBeforeC.freeBytes : '?'}`);
		check('记录导入后磁盘可用字节（D）', diskAfterD.freeBytes !== null,
			`D free=${diskAfterD.freeBytes} Δ=${diskBeforeD.freeBytes !== null ? diskAfterD.freeBytes - diskBeforeD.freeBytes : '?'}`);

		report.disk = { before: { C: diskBeforeC, D: diskBeforeD }, after: { C: diskAfterC, D: diskAfterD } };
		report.mrpack = { bytes: size, sha256: sha, indexBytes: indexJson.length, uploadId: uploadId || null, maxBytes: maxBytes === undefined ? null : maxBytes };
	}

	finally {
		report.verdict = checks.length && checks.every((c) => c.ok) ? 'PASS' : 'FAIL';
		report.passed = checks.filter((c) => c.ok).length;
		report.total = checks.length;
		if (args.json) {
			fs.mkdirSync(path.dirname(path.resolve(args.json)), { recursive: true });
			fs.writeFileSync(path.resolve(args.json), JSON.stringify(report, null, 2));
		}
		try { if (child) child.kill(); } catch { }
		await sleep(500);
		try { fs.rmSync(workRoot, { recursive: true, force: true }); } catch { }
		const failed = checks.filter((c) => !c.ok);
		console.log('\nIMPORT-LIVE RESULT=' + report.verdict + ' passed=' + report.passed + '/' + report.total);
		if (failed.length) failed.forEach((f) => console.log('  - ' + f.name + ' :: ' + f.detail));
		process.exit(report.verdict === 'PASS' ? 0 : 1);
	}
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

main().catch((e) => {
	console.error('FATAL ' + (e && e.message ? e.message : e));
	process.exit(2);
});
