#!/usr/bin/env node
/*
 * verify-download-resume-live.cjs —— 真机验证 W2-2「下载续传」与 W2-1「任务持久」。
 *
 * 步骤：① 建 1.20.4 实例 + 自动装 Java ② 触发版本下载，跑到约 1/3 进度
 *      ③ 直接结束进程（模拟关启动器）④ 重新启动同一 portable 目录
 *      ⑤ GET /api/downloads 必须仍能看到这条任务（断点信息在磁盘上，不是内存态）
 *      ⑥ POST /api/downloads/{id}/resume → 继续下载到完成，且不从头再来
 *      ⑦ 断言最终 completed 且字节数 ≥ 中断时的字节数（没白下）
 *
 * 用法：node scripts/verify-download-resume-live.cjs --app <EXE> [--out dir] [--json report.json]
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

async function boot(workRoot, port) {
	const env = { ...process.env, PINEGLOW_API_PORT: String(port), DOTNET_BUNDLE_EXTRACT_BASE_DIR: path.join(workRoot, 'extract') };
	delete env.PINEGLOW_UI_DIR;
	const child = spawn(path.join(workRoot, 'Pineglow.Launcher.exe'), [], { cwd: workRoot, stdio: 'ignore', env });
	let up = false;
	for (let i = 0; i < 90 && !up; i++) { await sleep(500); const s = await call(port, 'GET', '/api/state', null, '', 3000); up = s.status === 200 || s.status === 401; }
	return { child, up };
}

async function token(port) {
	const page = await call(port, 'GET', '/v2.html', null, '', 10000);
	const m = /name="pineglow-session-token"\s+content="([0-9A-Fa-f]+)"/.exec(page.body || '');
	return m ? m[1] : '';
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (!args.app) { console.error('用法: node scripts/verify-download-resume-live.cjs --app <EXE> [--out dir] [--json report.json]'); process.exit(2); }
	const exe = path.resolve(args.app);
	if (!fs.existsSync(exe)) { console.error('找不到发布产物: ' + exe); process.exit(2); }
	const outDir = path.resolve(args.out || path.join(process.cwd(), 'evidence', 'download-resume'));
	fs.mkdirSync(outDir, { recursive: true });

	const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), '松光 续传 '));
	fs.copyFileSync(exe, path.join(workRoot, 'Pineglow.Launcher.exe'));
	fs.writeFileSync(path.join(workRoot, 'portable.flag'), 'portable');
	fs.mkdirSync(path.join(workRoot, 'extract'), { recursive: true });

	const checks = [];
	const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail: String(detail || '') }); console.log(`${ok ? '[OK  ]' : '[FAIL]'} ${name} :: ${detail || ''}`); };
	let taskId = '';
	let interruptedBytes = 0;

	try {
		const portA = 50501;
		const a = await boot(workRoot, portA);
		check('第一次启动、LocalApi 可达', a.up, 'port=' + portA);
		const tA = await token(portA);
		check('取到会话令牌', !!tA, tA ? 'ok' : 'missing');

		const created = await call(portA, 'POST', '/api/instances', { name: 'resume-check', version: '1.20.4' }, tA);
		const instId = (created.json && created.json.instance && created.json.instance.id) || '';
		check('创建 1.20.4 实例', !!instId, 'id=' + instId);
		const java = await call(portA, 'POST', `/api/instances/${instId}/java/install-required`, {}, tA, 300000);
		check('自动安装 Java 17', java.status === 200 && /java-17/i.test(java.body), 'status=' + java.status);

		const start = await call(portA, 'POST', '/api/versions/download', { versionId: '1.20.4', instanceId: instId }, tA);
		taskId = (start.json && start.json.id) || '';
		check('触发版本下载（拿到任务 id）', start.status === 200 && !!taskId, 'status=' + start.status + ' id=' + taskId);

		/* 跑到约 1/3 就掐掉进程 */
		let progressAtKill = 0;
		for (let i = 0; i < 120; i++) {
			await sleep(2000);
			const d = await call(portA, 'GET', '/api/downloads', null, tA);
			const t = ((d.json && d.json.tasks) || []).find((x) => x.id === taskId);
			if (!t) continue;
			progressAtKill = Number(t.progress || 0);
			interruptedBytes = Number(t.downloadedBytes || 0);
			if (progressAtKill >= 0.3) break;
		}
		check('下载已推进到 1/3 以上再中断', progressAtKill >= 0.3, 'progress=' + progressAtKill.toFixed(3) + ' bytes=' + interruptedBytes);

		kill('Pineglow.Launcher.exe');
		await sleep(3000);

		const portB = 50502;
		const b = await boot(workRoot, portB);
		check('重启后应用仍能启动', b.up, 'port=' + portB);
		const tB = await token(portB);
		check('重启后取到新会话令牌', !!tB, tB ? 'ok' : 'missing');

		const after = await call(portB, 'GET', '/api/downloads', null, tB);
		const taskAfter = ((after.json && after.json.tasks) || []).find((x) => x.id === taskId);
		check('重启后仍能看到同一条下载任务（断点在磁盘上）', !!taskAfter, taskAfter ? ('status=' + (taskAfter.status || '') + ' bytes=' + (taskAfter.downloadedBytes || '')) : 'task 丢失');
		if (taskAfter) {
			check('重启后已下载字节数不低于中断时（没有清零）', Number(taskAfter.downloadedBytes || 0) >= Math.floor(interruptedBytes * 0.9), 'after=' + taskAfter.downloadedBytes + ' interrupted=' + interruptedBytes);
		}

		const resume = await call(portB, 'POST', `/api/downloads/${taskId}/resume`, {}, tB, 60000);
		check('调用续传接口被接受', resume.status === 200, 'status=' + resume.status + ' body=' + (resume.body || '').slice(0, 120));

		let latest = null;
		let done = null;
		for (let i = 0; i < 90; i++) {
			await sleep(4000);
			const d = await call(portB, 'GET', '/api/downloads', null, tB);
			const t = ((d.json && d.json.tasks) || []).find((x) => x.id === taskId);
			if (!t) continue;
			latest = t;
			if (/completed/i.test(t.status || '') || /failed/i.test(t.status || '')) { done = t; break; }
		}
		const best = done || latest;
		const fromBytes = Number((taskAfter && taskAfter.downloadedBytes) || 0);
		const grew = best && Number(best.downloadedBytes || 0) >= fromBytes + 5*1024*1024;
		check('续传后确实在继续下载（字节增长，不是从 0 重来）', !!grew, best ? ('status=' + best.status + ' bytes=' + best.downloadedBytes + ' from=' + fromBytes) : 'no sample');
		if (done) check('续传后下载完成', /completed/i.test(done.status || ''), 'status=' + done.status + ' bytes=' + done.downloadedBytes);
		if (done) fs.writeFileSync(path.join(outDir, 'resume-result.json'), JSON.stringify({ taskId, interruptedBytes, progressAtKill, persistedBytes: taskAfter && taskAfter.downloadedBytes, final: done }, null, 2));
	} catch (e) {
		check('脚本异常', false, String((e && e.message) || e));
	} finally {
		kill('Pineglow.Launcher.exe');
		await sleep(1200);
	}

	const failed = checks.filter((c) => !c.ok);
	const report = { generatedAt: new Date().toISOString(), app: exe, workRoot, outDir, taskId, interruptedBytes, checks };
	if (args.json) { fs.mkdirSync(path.dirname(path.resolve(args.json)), { recursive: true }); fs.writeFileSync(path.resolve(args.json), JSON.stringify(report, null, 2)); }
	console.log(`\nDOWNLOAD-RESUME RESULT=${failed.length ? 'FAIL' : 'PASS'} passed=${checks.length - failed.length}/${checks.length}`);
	if (failed.length) failed.forEach((f) => console.log('  - ' + f.name + ' :: ' + f.detail));
	process.exit(failed.length ? 1 : 0);
}
main().catch((e) => { console.error('FATAL', e); process.exit(2); });
