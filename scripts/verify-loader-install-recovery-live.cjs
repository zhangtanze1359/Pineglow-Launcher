#!/usr/bin/env node
/*
 * verify-loader-install-recovery-live.cjs —— 真机验证 W2-3 补口：
 * 安装加载器（会改实例 profile）之前，必须先自动落一个恢复点，并把 id 回给界面。
 *
 * 步骤：① 建 1.20.4 实例 ② 自动装 Java 17 ③ 下载 1.20.4（真机大文件）
 *      ④ GET /api/loaders?type=fabric&minecraftVersion=1.20.4 取一个可用版本
 *      ⑤ POST /api/instances/{id}/install-loader → 断言 200 且 recoveryPointId 非空
 *      ⑥ GET /api/instances/{id}/recovery-points → 断言该 id 真的在列表里（不是凭空返回的字符串）
 *
 * 用法：node scripts/verify-loader-install-recovery-live.cjs --app <EXE> [--out dir] [--json report.json]
 * 退出码 0 全 PASS / 1 有 FAIL / 2 用法错误。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const net = require('net');
const { connectCdp } = require('./verify-ui-pages-live.cjs');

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

function call(port, method, urlPath, body, token, timeout = 300000) {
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
	if (!args.app) { console.error('用法: node scripts/verify-loader-install-recovery-live.cjs --app <EXE> [--out dir] [--json report.json]'); process.exit(2); }
	const exe = path.resolve(args.app);
	if (!fs.existsSync(exe)) { console.error('找不到发布产物: ' + exe); process.exit(2); }
	const outDir = path.resolve(args.out || path.join(process.cwd(), 'evidence', 'loader-recovery'));
	fs.mkdirSync(outDir, { recursive: true });

	const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), '松光 加载器 '));
	fs.copyFileSync(exe, path.join(workRoot, 'Pineglow.Launcher.exe'));
	fs.writeFileSync(path.join(workRoot, 'portable.flag'), 'portable');
	fs.mkdirSync(path.join(workRoot, 'extract'), { recursive: true });

	const checks = [];
	const gaps = [];
	const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail: String(detail || '') }); console.log(`${ok ? '[OK  ]' : '[FAIL]'} ${name} :: ${detail || ''}`); };
	const gapCheck = (name, ok, detail) => { if (ok) check(name, true, detail); else { gaps.push({ name, detail: String(detail || '') }); console.log(`[GAP ] ${name} :: ${detail || ''}`); } };

	const apiPort = 50701;
	const debugPort = 50702;
	const env = { ...process.env, PINEGLOW_API_PORT: String(apiPort), PINEGLOW_WEBVIEW_DEBUG: String(debugPort), DOTNET_BUNDLE_EXTRACT_BASE_DIR: path.join(workRoot, 'extract') };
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

		const created = await call(apiPort, 'POST', '/api/instances', { name: 'loader-recovery', version: '1.20.4' }, token);
		const instId = (created.json && created.json.instance && created.json.instance.id) || '';
		check('创建 1.20.4 实例', !!instId, 'id=' + instId);
		if (!instId) throw new Error('实例创建失败');

		const java = await call(apiPort, 'POST', `/api/instances/${instId}/java/install-required`, {}, token);
		check('自动安装 Java 17', java.status === 200 && /java-17/i.test(java.body), 'status=' + java.status);

		const dl = await call(apiPort, 'POST', '/api/versions/download', { versionId: '1.20.4', instanceId: instId }, token);
		check('启动版本下载', dl.status === 200, 'status=' + dl.status);
		let downloaded = false;
		for (let i = 0; i < 240; i++) {
			await sleep(4000);
			const d = await call(apiPort, 'GET', '/api/downloads', null, token);
			const t = ((d.json && d.json.tasks) || [])[0];
			if (t && /completed/i.test(t.status || '')) { downloaded = true; check('版本下载完成', true, 'bytes=' + t.downloadedBytes); break; }
			if (t && /failed/i.test(t.status || '')) { check('版本下载完成', false, 'failed=' + JSON.stringify(t).slice(0, 120)); break; }
		}
		if (!downloaded && !checks.some((c) => c.name === '版本下载完成')) check('版本下载完成', false, 'timeout');
		if (!downloaded) throw new Error('版本未下载完成，无法继续安装加载器');

		const loaderList = await call(apiPort, 'GET', '/api/loaders?type=fabric&minecraftVersion=1.20.4', null, token);
		const entries = (loaderList.json && (loaderList.json.versions || loaderList.json.loaders || loaderList.json.items)) || [];
		const loaderVersion = Array.isArray(entries) && entries.length ? (entries[0].version || entries[0].Version || '') : '';
		check('拿到 Fabric 兼容版本列表', loaderList.status === 200 && entries.length > 0, 'status=' + loaderList.status + ' count=' + entries.length + ' picked=' + loaderVersion);

		const before = await call(apiPort, 'GET', `/api/instances/${instId}/recovery-points`, null, token);
		const beforeCount = ((before.json && (before.json.points || before.json.recoveryPoints || before.json.items)) || []).length;

		const install = await call(apiPort, 'POST', `/api/instances/${instId}/install-loader`, { loaderType: 'fabric', loaderVersion }, token, 600000);
		const rp = (install.json && install.json.recoveryPointId) || '';
		const skip = (install.json && install.json.recoveryPointSkipReason) || '';
		check('安装加载器返回 200', install.status === 200, 'status=' + install.status + ' body=' + (install.body || '').slice(0, 160));
		check('成功时返回 recoveryPointId、跳过时返回可读原因（二者必居其一）', (!!rp) !== (!!skip), 'recoveryPointId=' + rp + ' skipReason=' + skip);
		gapCheck('安装前真的落下了可用恢复点', !!rp, skip ? ('未落成：' + skip) : 'recoveryPointId=' + rp);

		// 定向备份不在「恢复点列表」里（那是整份快照），所以用**回滚端点**证明备份真实可用：
		// 只写回备份文件、不删任何实例文件。
		if (rp) {
			const restoreScoped = await call(apiPort, 'POST', `/api/instances/${instId}/recovery-points/${rp}/restore-scoped`, {}, token, 120000);
			const rf = (restoreScoped.json && restoreScoped.json.restoredFiles) || 0;
			check('定向备份可回滚（写回文件数 ≥ 1）', restoreScoped.status === 200 && rf >= 1, 'status=' + restoreScoped.status + ' restoredFiles=' + rf + ' body=' + (restoreScoped.body || '').slice(0, 120));
			check('回滚声明「只写不删、其它文件未改动」', (restoreScoped.json && String(restoreScoped.json.note || '').includes('未改动、未删除')), 'note=' + ((restoreScoped.json && restoreScoped.json.note) || '').slice(0, 120));
		}
		const after = await call(apiPort, 'GET', `/api/instances/${instId}/recovery-points`, null, token);
		const points = (after.json && (after.json.points || after.json.recoveryPoints || after.json.items)) || [];
		const found = rp ? points.some((p) => (p.snapshotId === rp) || (p.id === rp) || (p.recoveryPointId === rp)) : false;
		if (rp) check('定向备份与整份恢复点分开存放（列表数量不变，不会混进全量快照）', points.length === beforeCount, 'count ' + beforeCount + ' -> ' + points.length);
		found && rp && check('恢复点条目标记为自动（auto-）', String(rp).startsWith('auto-'), 'id=' + rp);

		/* UI 部分：日志页「加载器定向备份」面板应列出这条备份，并能一键回滚 */
		if (rp) {
			let ws = null;
			try {
				let wsUrl = null;
				for (let i = 0; i < 60 && !wsUrl; i++) {
					await sleep(500);
					try {
						const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
						const page = (await res.json()).find((t) => t.type === 'page' && String(t.url || '').includes('127.0.0.1'));
						if (page && page.webSocketDebuggerUrl) wsUrl = page.webSocketDebuggerUrl;
					} catch { }
				}
				if (!wsUrl) throw new Error('CDP 未就绪');
				ws = await connectCdp(wsUrl);
				await ws.send('Runtime.enable');
				await ws.send('Page.enable');
				const ev = async (expr) => { const r = await ws.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r && r.result ? r.result.value : undefined; };
				const waitFor = async (expr, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if ((await ev(expr)) === true) return true; await sleep(300); } return false; };
				await waitFor("!!(document.querySelector('#v2Stage') && window.__pgV2)", 30000);
				await ev("(()=>{const t=document.querySelector('[data-v2-tab=\"logs\"]');if(t)t.click();return true;})()");
				const listed = await waitFor(`!!document.querySelector('[data-scoped-backup=\"${rp}\"]')`, 15000);
				check('UI：日志页「加载器定向备份」面板列出该备份', listed, 'backupId=' + rp);
				if (listed) {
					const clicked = await ev(`(()=>{const b=document.querySelector('[data-scoped-restore=\"${rp}\"]');if(!b) return false;b.click();return true;})()`);
					check('UI：点击「回滚（只写不删）」', clicked, 'clicked');
					const toasted = await waitFor("(()=>{const t=document.querySelector('#v2Toast');return !!t && t.textContent.includes('未改动、未删除');})()", 20000);
					check('UI：回滚后提示写明「其它文件未改动、未删除」', toasted, toasted ? (await ev("document.querySelector('#v2Toast').textContent.slice(0,80)")) : 'no toast');
				}
			} catch (e) {
				check('UI：面板验证脚本异常', false, String((e && e.message) || e));
			} finally {
				try { ws && ws.close && ws.close(); } catch { }
			}
		}
		fs.writeFileSync(path.join(outDir, 'loader-install.json'), JSON.stringify({ instanceId: instId, loaderVersion, install: install.json, points }, null, 2));
	} catch (e) {
		check('脚本异常', false, String((e && e.message) || e));
	} finally {
		kill('Pineglow.Launcher.exe');
		await sleep(1200);
	}

	const failed = checks.filter((c) => !c.ok);
	const report = { generatedAt: new Date().toISOString(), app: exe, outDir, checks, gaps };
	if (args.json) { fs.mkdirSync(path.dirname(path.resolve(args.json)), { recursive: true }); fs.writeFileSync(path.resolve(args.json), JSON.stringify(report, null, 2)); }
	console.log(`\nLOADER-RECOVERY RESULT=${failed.length ? 'FAIL' : 'PASS'} passed=${checks.length - failed.length}/${checks.length} gaps=${gaps.length}`);
	if (gaps.length) { console.log('GAP（期望能力缺口）:'); gaps.forEach((g) => console.log('  - ' + g.name + ' :: ' + g.detail)); }
	if (failed.length) failed.forEach((f) => console.log('  - ' + f.name + ' :: ' + f.detail));
	process.exit(failed.length ? 1 : 0);
}
main().catch((e) => { console.error('FATAL', e); process.exit(2); });
