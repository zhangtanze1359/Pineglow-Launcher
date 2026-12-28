#!/usr/bin/env node
/*
 * verify-download-source-history-live.cjs —— 真机验「下载来源历史落盘」（2026-12-27）。
 *
 * 背景：来源历史原来只在 ConcurrentDictionary 里，关掉启动器就清零；跨重启的
 * 「先失败两次再成功」根本无从复盘。现在落盘到 `<config>/diagnostics/download-sources.json`。
 *
 * 这个脚本不伪造下载结果，而是验**真实读路径**：
 *   1. 干净工作区启动 → `records` 为空（没有事件就不编造历史）；
 *   2. 写入一份符合契约的历史文件（refuse 两次 + 成功一次）→ 再启动 → `records` 里出现
 *      `launcher-update`，`history` 3 条且顺序/状态与文件一致（摘要也按历史回填）；
 *   3. 再启动一次 → 历史仍在（文件没被清掉），证明跨重启可见；
 *   4. 文件内容未被改写（哈希前后一致）。
 *
 * 用法：node scripts/verify-download-source-history-live.cjs --app <EXE> [--out dir] [--json report.json]
 * 退出码：0 全 PASS / 1 有 FAIL / 2 用法错误。
 * 未覆盖：真实下载→进程内追加→重启读回（需要真跑一次 746MB 下载；写路径由 C# 单测覆盖）。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const quiet = (cmd, args) => { try { spawnSync(cmd, args, { stdio: 'ignore' }); } catch { } };
const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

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

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (!args.app) { console.error('用法: node scripts/verify-download-source-history-live.cjs --app <EXE> [--out dir] [--json report.json]'); process.exit(2); }
	const exe = path.resolve(args.app);
	if (!fs.existsSync(exe)) { console.error('找不到发布产物: ' + exe); process.exit(2); }
	const outDir = path.resolve(args.out || path.join(process.cwd(), 'evidence', 'dsd-history'));
	fs.mkdirSync(outDir, { recursive: true });

	const checks = [];
	const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail: String(detail == null ? '' : detail) }); console.log(`${ok ? '[OK  ]' : '[FAIL]'} ${name} :: ${detail == null ? '' : detail}`); };

	const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), '松光 来源历史 '));
	fs.copyFileSync(exe, path.join(workRoot, 'Pineglow.Launcher.exe'));
	fs.writeFileSync(path.join(workRoot, 'portable.flag'), 'portable');
	const dataDir = path.join(workRoot, 'data');
	const historyPath = path.join(dataDir, 'diagnostics', 'download-sources.json');

	let child = null;
	let base = '';
	const launch = async () => {
		const port = await freePort();
		base = `http://127.0.0.1:${port}`;
		const env = { ...process.env, PINEGLOW_API_PORT: String(port), DOTNET_BUNDLE_EXTRACT_BASE_DIR: path.join(workRoot, 'extract') };
		delete env.PINEGLOW_UI_DIR;
		child = spawn(path.join(workRoot, 'Pineglow.Launcher.exe'), [], { cwd: workRoot, stdio: 'ignore', detached: true, env });
		child.unref();
		for (let i = 0; i < 300; i++) {
			await sleep(400);
			try { if ((await fetch(base + '/api/health')).ok) return; } catch { }
		}
		throw new Error('应用未就绪（port=' + port + '）');
	};
	const kill = async () => {
		try { if (child) quiet('taskkill', ['/PID', String(child.pid), '/T', '/F']); } catch { }
		quiet('taskkill', ['/IM', 'Pineglow.Launcher.exe', '/F']);
		for (let i = 0; i < 60; i++) { await sleep(250); try { await fetch(base + '/api/health'); } catch { return; } }
	};
	const tokenOf = async () => {
		const html = await fetch(base + '/').then(r => r.text());
		const m = /name="pineglow-session-token"\s+content="([0-9A-Fa-f]+)"/.exec(html);
		return m ? m[1] : '';
	};
	const diagnostics = async () => {
		const token = await tokenOf();
		const res = await fetch(base + '/api/diagnostics/download-sources', { headers: { 'X-Pineglow-Token': token } });
		return { status: res.status, json: await res.json() };
	};

	try {
		// ---- ① 干净工作区：没有事件就没有记录 ----
		await launch();
		const clean = await diagnostics();
		check('干净工作区：端点可达', clean.status === 200, 'status=' + clean.status);
		check('干净工作区：不编造历史（records 为空）', Array.isArray(clean.json.records) && clean.json.records.length === 0, 'records=' + (clean.json.records || []).length);
		await kill();

		// ---- ② 写入契约历史 → 再启动 → 端点按真实读路径回填 ----
		fs.mkdirSync(path.dirname(historyPath), { recursive: true });
		const events = [
			{ at: '2026-12-27T01:00:00+00:00', succeeded: false, hitHost: null, usedFallback: true, attempts: 1, error: 'timeout' },
			{ at: '2026-12-27T01:01:00+00:00', succeeded: false, hitHost: null, usedFallback: true, attempts: 2, error: 'timeout' },
			{ at: '2026-12-27T01:02:00+00:00', succeeded: true, hitHost: 'bmclapi.example', usedFallback: false, attempts: 1, error: null },
		];
		fs.writeFileSync(historyPath, JSON.stringify({ version: 1, events: { 'launcher-update': events } }));
		const beforeHash = sha256(historyPath);

		await launch();
		const loaded = await diagnostics();
		const rec = (loaded.json.records || []).find(r => r.resourceClass === 'launcher-update');
		check('历史文件存在时：records 里出现 launcher-update', !!rec, rec ? 'present' : 'missing');
		check('history 条数与文件一致（3 条）', !!rec && Array.isArray(rec.history) && rec.history.length === 3, 'history=' + (rec && rec.history ? rec.history.length : 'n/a'));
		check('顺序与状态一致（失败/失败/成功）', !!rec && rec.history.length === 3 && rec.history[0].ok === false && rec.history[1].ok === false && rec.history[2].ok === true,
			rec ? JSON.stringify(rec.history.map(h => h.ok)) : 'n/a');
		check('摘要按历史回填（succeeded=true、updatedAt=最后一条）', !!rec && rec.succeeded === true && String(rec.updatedAt).startsWith('2026-12-27T01:02'),
			rec ? `succeeded=${rec.succeeded} updatedAt=${rec.updatedAt}` : 'n/a');
		await kill();

		// ---- ③ 再启动一次：历史没被清掉 ----
		await launch();
		const again = await diagnostics();
		const rec2 = (again.json.records || []).find(r => r.resourceClass === 'launcher-update');
		check('第二次重启后历史仍在', !!rec2 && rec2.history.length === 3, 'history=' + (rec2 ? rec2.history.length : 'n/a'));
		const afterHash = fs.existsSync(historyPath) ? sha256(historyPath) : '';
		check('历史文件未被启动器改写（哈希一致）', afterHash === beforeHash, afterHash ? 'same' : 'file missing');
		await kill();
	} catch (e) {
		check('脚本异常', false, String((e && e.message) || e));
	} finally {
		await kill();
		const failed = checks.filter((c) => !c.ok);
		const report = { generatedAt: new Date().toISOString(), app: exe, workRoot, historyPath, outDir, checks };
		if (args.json) { const p = path.resolve(args.json); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(report, null, 2)); }
		console.log(`\nDSD-HISTORY RESULT=${failed.length ? 'FAIL' : 'PASS'} passed=${checks.length - failed.length}/${checks.length}`);
		if (failed.length) failed.forEach((f) => console.log('  - ' + f.name + ' :: ' + f.detail));
		process.exit(failed.length ? 1 : 0);
	}
}

main().catch((e) => { console.error('FATAL', e); process.exit(2); });
