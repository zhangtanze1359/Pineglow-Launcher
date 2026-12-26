#!/usr/bin/env node
/*
 * verify-curseforge-key-live.cjs —— 真机验「CurseForge 模组搜索」这条链路（2026-12-27）。
 *
 * 为什么需要它：构建机不再内置 CurseForge Key（`PINEGLOW_CURSEFORGE_BUILD_KEY` 无值），
 * 于是「用户能不能自己把 Key 填进去并立刻生效」成了产品能力本身。之前：
 *   * 设置页根本没有填 Key 的地方，失败文案却让用户「去设置页填写」；
 *   * 缺 Key 时只有一段上游原话，没有可点的下一步。
 *
 * 断言（真实 LocalApi + 真实 WebView2，不使用真实 Key）：
 *   1. 干净机器上 `/api/state` 报 `curseForgeApiKeySource="none"`；
 *   2. CurseForge 搜索报缺 Key，界面出现**可执行**引导卡（不是干文案）；
 *   3. 点「去设置填写 Key」直达「全局设置 → 下载」，Key 输入框获得焦点；
 *   4. 该组显示来源 none，清除按钮禁用；
 *   5. 填入假 Key 并保存 → 来源变 config、配置变 true，页面任何位置都不出现假 Key 明文；
 *   6. 清除按钮随来源变为可用；
 *   7. 再搜 CurseForge：错误**不再是**「缺 Key」，而是上游拒绝（证明请求真的带着 Key 出去了）；
 *   8. 点清除 → 来源回 none、按钮重新禁用；
 *   9. 再搜 CurseForge：缺 Key 引导卡回归（证明清除生效）；
 *  10. 全程零未捕获异常；截图 4 张。
 *
 * 用法：node scripts/verify-curseforge-key-live.cjs --app <EXE> [--out dir] [--json report.json]
 * 退出码：0 全 PASS / 1 有 FAIL / 2 用法错误。
 * 未覆盖：真实 Key 的成功搜索（需要用户自己的 CurseForge 账号），本脚本只证明「Key 能填、能生效、能清」。
 */
'use strict';
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { connectCdp } = require('./verify-ui-pages-live.cjs');

const FAKE_KEY = 'cfk-live-probe-0001-not-a-real-key';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const quiet = (cmd, args) => { try { require('child_process').spawnSync(cmd, args, { stdio: 'ignore' }); } catch { } };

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
	if (!args.app) { console.error('用法: node scripts/verify-curseforge-key-live.cjs --app <EXE> [--out dir] [--json report.json]'); process.exit(2); }
	const exe = path.resolve(args.app);
	if (!fs.existsSync(exe)) { console.error('找不到发布产物: ' + exe); process.exit(2); }
	const outDir = path.resolve(args.out || path.join(process.cwd(), 'evidence', 'cf-key'));
	fs.mkdirSync(outDir, { recursive: true });

	const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), '松光 钥匙 '));
	fs.copyFileSync(exe, path.join(workRoot, 'Pineglow.Launcher.exe'));
	fs.writeFileSync(path.join(workRoot, 'portable.flag'), 'portable');
	fs.mkdirSync(path.join(workRoot, 'extract'), { recursive: true });

	const checks = [];
	const gaps = [];
	const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail: String(detail == null ? '' : detail) }); console.log(`${ok ? '[OK  ]' : '[FAIL]'} ${name} :: ${detail == null ? '' : detail}`); };
	const gap = (name, detail) => { gaps.push({ name, detail: String(detail || '') }); console.log(`[GAP ] ${name} :: ${detail || ''}`); };

	const apiPort = await freePort();
	const debugPort = await freePort();
	const env = { ...process.env, PINEGLOW_API_PORT: String(apiPort), PINEGLOW_WEBVIEW_DEBUG: String(debugPort), DOTNET_BUNDLE_EXTRACT_BASE_DIR: path.join(workRoot, 'extract') };
	delete env.PINEGLOW_UI_DIR;
	delete env.PINEGLOW_CURSEFORGE_API_KEY;
	delete env.PINEGLOW_CURSEFORGE_BUILD_KEY;
	const child = spawn(path.join(workRoot, 'Pineglow.Launcher.exe'), [], { cwd: workRoot, stdio: 'ignore', detached: true, env });
	child.unref();

	let ws = null;
	try {
		let wsUrl = null;
		for (let i = 0; i < 90 && !wsUrl; i++) {
			await sleep(500);
			try {
				const r = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
				const page = (await r.json()).find((t) => t.type === 'page' && typeof t.webSocketDebuggerUrl === 'string' && String(t.url || '').includes('127.0.0.1'));
				if (page) wsUrl = page.webSocketDebuggerUrl;
			} catch { }
		}
		if (!wsUrl) throw new Error('CDP 未就绪（debugPort=' + debugPort + '）');
		ws = await connectCdp(wsUrl);
		await ws.send('Runtime.enable');
		await ws.send('Page.enable');
		const ev = async (expr) => { const r = await ws.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r && r.result ? r.result.value : undefined; };
		const waitFor = async (expr, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if ((await ev(expr)) === true) return true; await sleep(250); } return false; };
		const shot = async (name) => { const { data } = await ws.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(outDir, name), Buffer.from(data, 'base64')); };

		await ev("(function(){window.__pgProbeErrors=[];window.addEventListener('error',function(e){window.__pgProbeErrors.push(String((e&&e.message)||e));});window.addEventListener('unhandledrejection',function(e){window.__pgProbeErrors.push('rejection:'+String(e&&e.reason));});return true;})()");

		// ---- ① 干净机器：来源 none ----
		const ready = await waitFor("!!(document.querySelector('#v2Stage') && window.__pgV2 && typeof window.__pgV2.nav === 'function' && window.__pgV2.getState().config)", 45000);
		check('应用就绪（v2 外壳 + state）', ready, ready ? 'ready' : 'timeout');
		if (!ready) throw new Error('应用未就绪');
		// STATE.config 初始是 {}（真值），必须等 /api/state 真的落回来再读来源，否则读到的是半成品。
		const cfgLoaded = await waitFor("!!(window.__pgV2.getState().config && window.__pgV2.getState().config.curseForgeApiKeySource)", 30000);
		check('/api/state 已完成回填（含 curseForgeApiKeySource）', cfgLoaded, cfgLoaded ? 'loaded' : 'timeout');

		const initial = await ev("(()=>{const c=window.__pgV2.getState().config;return {src:c.curseForgeApiKeySource,on:!!c.curseForgeApiKeyConfigured};})()");
		check('干净机器：来源为 none、configured=false', initial && initial.src === 'none' && initial.on === false, JSON.stringify(initial));

		// ---- ② 缺 Key → 可执行引导卡 ----
		await ev("window.__pgV2.nav('content')");
		await waitFor("!!document.querySelector('#v2ContentView')", 10000);
		await ev("(()=>{const s=window.__pgV2.getState();s.contentFilters.q='sodium';return true;})()");
		await ev("(()=>{const b=document.querySelector('[data-content-source=\"curseforge\"]');if(!b) return false;b.click();return true;})()");
		const guideShown = await waitFor("!!document.querySelector('[data-content-cf-key-guide]')", 30000);
		check('缺 Key 搜索 → 出现可执行引导卡', guideShown, guideShown ? 'guide present' : 'no guide');
		const guideText = await ev("(()=>{const g=document.querySelector('[data-content-cf-key-guide]');return g?g.textContent.replace(/\\s+/g,' ').slice(0,120):'';})()");
		check('引导卡文案说明「需要 Key + Modrinth 不受影响」', /Key/.test(guideText || '') && /Modrinth/.test(guideText || ''), guideText);
		await shot('01-cf-key-guide.png');

		// ---- ③ 去设置并聚焦 ----
		await ev("(()=>{const b=document.querySelector('[data-content-open-cf-settings]');if(!b) return false;b.click();return true;})()");
		const groupOk = await waitFor("!!document.querySelector('[data-set-group-body=\"download\"]') && !!document.querySelector('#v2SetCurseForgeKey')", 15000);
		check('「去设置填写 Key」直达下载组', groupOk, groupOk ? 'download group' : 'not reached');
		const focusOk = await ev("document.activeElement && document.activeElement.id === 'v2SetCurseForgeKey'");
		check('Key 输入框自动获得焦点', focusOk, focusOk ? 'focused' : ('active=' + await ev("document.activeElement?document.activeElement.id||document.activeElement.tagName:'none'")));
		const sourceAttr = await ev("(()=>{const r=document.querySelector('[data-settings-section=\"curseforge-key\"]');return r?r.getAttribute('data-curseforge-key-source'):'missing';})()");
		check('设置组显示来源 none', sourceAttr === 'none', 'source=' + sourceAttr);
		const clearDisabled = await ev("(()=>{const b=document.querySelector('#v2BtnClearCurseForgeKey');return !!b && b.disabled;})()");
		check('来源 none 时清除按钮禁用', clearDisabled, clearDisabled ? 'disabled' : 'enabled');
		await shot('02-cf-key-settings-none.png');

		// ---- ④ 填假 Key → 保存 → 来源 config，明文不外泄 ----
		await ev(`(()=>{const i=document.querySelector('#v2SetCurseForgeKey');i.value='${FAKE_KEY}';return i.value.length;})()`);
		await ev("(()=>{const b=document.querySelector('#v2BtnSaveGlobal');if(!b) return false;b.click();return true;})()");
		const saved = await waitFor("(()=>{const c=window.__pgV2.getState().config;return c.curseForgeApiKeySource==='config' && !!c.curseForgeApiKeyConfigured;})()", 20000);
		check('保存假 Key → 来源 config、configured=true', saved, saved ? 'config' : 'not saved');
		const leaked = await ev(`(document.documentElement.innerHTML.indexOf('${FAKE_KEY}') >= 0)`);
		check('页面任何位置都不出现 Key 明文', leaked === false, leaked ? 'LEAKED' : 'not echoed');
		const inputEmpty = await ev("(()=>{const i=document.querySelector('#v2SetCurseForgeKey');return !!i && i.value === '';})()");
		check('保存后输入框清空（占位显示「已配置」）', inputEmpty, inputEmpty ? 'empty' : 'still filled');
		await shot('03-cf-key-saved.png');
		const clearEnabled = await ev("(()=>{const b=document.querySelector('#v2BtnClearCurseForgeKey');return !!b && !b.disabled;})()");
		check('来源 config 后清除按钮变为可用', clearEnabled, clearEnabled ? 'enabled' : 'disabled');

		// ---- ⑤ 已配置：错误应来自上游，而不是「缺 Key」 ----
		const upstream = await ev("(async()=>{try{await window.SG.api.searchContent('sodium','mod',{source:'curseforge'});return {ok:true};}catch(e){return {ok:false,status:e&&e.status,code:(e&&e.payload&&e.payload.code)||'',msg:String((e&&e.message)||'')};}})()");
		const upstreamRejected = upstream && !upstream.ok && upstream.code !== 'curseforge_key_required';
		check('已配置后请求真的打到上游（不是缺 Key）', upstreamRejected, upstream ? JSON.stringify(upstream).slice(0, 160) : 'no result');
		if (upstream && upstream.ok) gap('假 Key 竟被上游接受', '需要换新假 Key，结果不可信');
		await ev("window.__pgV2.nav('content')");
		await waitFor("!!document.querySelector('#v2ContentView')", 10000);
		await ev("(()=>{const s=window.__pgV2.getState();s.contentFilters.q='sodium';return true;})()");
		await ev("(()=>{const b=document.querySelector('[data-content-source=\"curseforge\"]');if(b) b.click();return true;})()");
		const noGuideAfterKey = await waitFor("!document.querySelector('[data-content-cf-key-guide]')", 20000);
		check('已配置时不再出现缺 Key 引导卡', noGuideAfterKey, noGuideAfterKey ? 'no guide' : 'guide still shown');
		await shot('04-cf-upstream-rejected.png');

		// ---- ⑥ 清除 → 回 none → 引导卡回归 ----
		await ev("window.__pgV2.nav('settings')");
		await waitFor("!!document.querySelector('#v2SetCurseForgeKey')", 10000);
		await ev("(()=>{const b=document.querySelector('#v2BtnClearCurseForgeKey');if(!b||b.disabled) return false;b.click();return true;})()");
		const cleared = await waitFor("(()=>{const c=window.__pgV2.getState().config;return c.curseForgeApiKeySource==='none' && !c.curseForgeApiKeyConfigured;})()", 20000);
		check('点清除 → 来源回 none、configured=false', cleared, cleared ? 'none' : 'still configured');
		await ev("window.__pgV2.nav('content')");
		await waitFor("!!document.querySelector('#v2ContentView')", 10000);
		await ev("(()=>{const s=window.__pgV2.getState();s.contentFilters.q='sodium';return true;})()");
		await ev("(()=>{const b=document.querySelector('[data-content-source=\"curseforge\"]');if(b) b.click();return true;})()");
		const guideBack = await waitFor("!!document.querySelector('[data-content-cf-key-guide]')", 30000);
		check('清除后再搜索 → 缺 Key 引导卡回归', guideBack, guideBack ? 'guide back' : 'no guide');
		await shot('05-cf-key-cleared.png');

		const errors = await ev("(window.__pgProbeErrors||[]).length").catch(() => -1);
		check('全程无未捕获异常', errors === 0, 'errors=' + errors);
	} catch (e) {
		check('脚本异常', false, String((e && e.message) || e));
	} finally {
		try { if (ws && ws.send) await ws.send('Browser.close'); } catch { }
		await sleep(1200);
		try { quiet('taskkill', ['/PID', String(child.pid), '/T', '/F']); } catch { }
		quiet('taskkill', ['/IM', 'Pineglow.Launcher.exe', '/F']);
		await sleep(500);
		try { ws && ws.close && ws.close(); } catch { }
	}

	const failed = checks.filter((c) => !c.ok);
	const report = { generatedAt: new Date().toISOString(), app: exe, workRoot, outDir, checks, gaps };
	if (args.json) { const p = path.resolve(args.json); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(report, null, 2)); }
	console.log(`\nCF-KEY RESULT=${failed.length ? 'FAIL' : 'PASS'} passed=${checks.length - failed.length}/${checks.length} gaps=${gaps.length}`);
	if (failed.length) failed.forEach((f) => console.log('  - ' + f.name + ' :: ' + f.detail));
	process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error('FATAL', e); process.exit(2); });
