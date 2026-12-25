#!/usr/bin/env node
/*
 * verify-ui-a11y-live.cjs —— 真实 WebView2 可访问性偏好验收（W3-4 R6）。
 *
 * 覆盖：① 设置页存在「辅助功能」分组并含字号/密度/减少动效/高对比控件
 *      ② 点 125% 字号 → 根节点 data-font-scale=125 且 --v2-text-base 计算值变大
 *      ③ 点紧凑密度 → data-density=compact 且 --v2-sidebar-w=212px
 *      ④ 打开高对比 → data-contrast=high，根 --v2-fg 变为 #FFFFFF（深色）
 *      ⑤ 打开减少动效 → data-rm=1 且样例元素 animation-name=none
 *      ⑥ 重新导航回设置页（同进程内重渲染）后偏好仍保持（说明运行时状态未丢）
 * 未覆盖：进程完全重启后的持久化、屏幕阅读器。
 *
 * 用法：node scripts/verify-ui-a11y-live.cjs --app <EXE> --api <port> --debug <port> [--out dir] [--json report.json]
 * 退出码：0 全 PASS / 1 有 FAIL / 2 用法错误。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { connectCdp } = require('./verify-ui-pages-live.cjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv) {
	const out = { app: null, api: null, debug: null, out: null, json: null };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--app') out.app = argv[++i];
		else if (a === '--api') out.api = argv[++i];
		else if (a === '--debug') out.debug = argv[++i];
		else if (a === '--out') out.out = argv[++i];
		else if (a === '--json') out.json = argv[++i];
	}
	return out;
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (!args.api || !args.debug) { console.error('用法: node scripts/verify-ui-a11y-live.cjs --app <EXE> --api <port> --debug <port>'); process.exit(2); }
	const outDir = path.resolve(args.out || path.join(process.cwd(), 'evidence', 'a11y-live'));
	fs.mkdirSync(outDir, { recursive: true });
	const checks = [];
	const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail: String(detail || '') }); console.log(`${ok ? '[OK  ]' : '[FAIL]'} ${name} :: ${detail || ''}`); };

	let ws = null;
	try {
		const res = await fetch(`http://127.0.0.1:${args.debug}/json/list`);
		const list = await res.json();
		const page = list.find((t) => t.type === 'page' && typeof t.webSocketDebuggerUrl === 'string' && String(t.url || '').includes('127.0.0.1'));
		if (!page) throw new Error('CDP 里没有本机页面目标');
		ws = await connectCdp(page.webSocketDebuggerUrl);
		await ws.send('Runtime.enable');
		await ws.send('Page.enable');
		const ev = async (expr) => { const r = await ws.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r && r.result ? r.result.value : undefined; };
		const shot = async (name) => { const { data } = await ws.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(outDir, name), Buffer.from(data, 'base64')); };

		await ev("window.__pgV2.nav('settings')");
		await sleep(600);
		const hasGroup = await ev("!!document.querySelector('[data-set-group-key=\"accessibility\"]')");
		check('设置目录含「辅助功能」分组', hasGroup, hasGroup ? 'present' : 'missing');
		await ev("document.querySelector('[data-set-group-key=\"accessibility\"]').click()");
		await sleep(600);
		const bodyOk = await ev("!!document.querySelector('[data-set-group-body=\"accessibility\"]')");
		const controls = await ev("(()=>{const b=document.querySelector('[data-set-group-body=\"accessibility\"]');if(!b) return '';return ['[data-a11y-font]','[data-a11y-density]','[data-a11y-toggle]'].map(s=>b.querySelectorAll(s).length).join('/');})()");
		check('辅助功能分组渲染出字号/密度/开关控件', bodyOk && controls.split('/').every((n) => Number(n) > 0), 'counts=' + controls);
		await shot('01-a11y-group.png');

		await ev("document.querySelector('[data-a11y-font=\"125\"]').click()");
		await sleep(700);
		const font125 = await ev("(()=>{const r=document.documentElement;const v=getComputedStyle(r).getPropertyValue('--v2-text-base').trim();return {scale:r.dataset.fontScale,base:v};})()");
		check('点 125% 后 data-font-scale=125 且 --v2-text-base=16.3px', font125 && font125.scale === '125' && font125.base === '16.3px', JSON.stringify(font125));

		await ev("document.querySelector('[data-a11y-density=\"compact\"]').click()");
		await sleep(700);
		const compact = await ev("(()=>{const r=document.documentElement;return {d:r.dataset.density,w:getComputedStyle(r).getPropertyValue('--v2-sidebar-w').trim()};})()");
		check('点紧凑后 data-density=compact 且 --v2-sidebar-w=212px', compact && compact.d === 'compact' && compact.w === '212px', JSON.stringify(compact));

		await ev("document.querySelector('[data-a11y-toggle=\"highContrast\"]').click()");
		await sleep(700);
		const hc = await ev("(()=>{const r=document.documentElement;return {c:r.dataset.contrast,fg:r.style.getPropertyValue('--v2-fg')};})()");
		check('开高对比后 data-contrast=high 且 --v2-fg=#FFFFFF', hc && hc.c === 'high' && hc.fg.toUpperCase() === '#FFFFFF', JSON.stringify(hc));
		await shot('02-a11y-contrast.png');

		await ev("document.querySelector('[data-a11y-toggle=\"reduceMotion\"]').click()");
		await sleep(500);
		const rm = await ev("(()=>{const r=document.documentElement;const el=document.querySelector('#v2Stage');return {rm:r.dataset.rm,anim:el?getComputedStyle(el).animationName:'none'};})()");
		check('开减少动效后 data-rm=1 且 #v2Stage animation-name=none', rm && rm.rm === '1' && rm.anim === 'none', JSON.stringify(rm));

		await ev("window.__pgV2.nav('instance')");
		await sleep(500);
		await ev("window.__pgV2.nav('settings')");
		await sleep(800);
		const persisted = await ev("(()=>{const r=document.documentElement;return r.dataset.fontScale+'/'+r.dataset.density+'/'+r.dataset.rm+'/'+r.dataset.contrast;})()");
		check('切换视图回设置后偏好仍生效（125/compact/1/high）', persisted === '125/compact/1/high', 'state=' + persisted);
		await shot('03-a11y-persist.png');
	} catch (e) {
		check('脚本异常', false, String((e && e.message) || e));
	} finally {
		try { ws && ws.close && ws.close(); } catch { }
	}
	const failed = checks.filter((c) => !c.ok);
	const report = { generatedAt: new Date().toISOString(), app: args.app, outDir, checks, notCovered: ['进程完全重启后的持久化', '屏幕阅读器'] };
	if (args.json) { fs.mkdirSync(path.dirname(path.resolve(args.json)), { recursive: true }); fs.writeFileSync(path.resolve(args.json), JSON.stringify(report, null, 2)); }
	console.log(`\nA11Y-LIVE RESULT=${failed.length ? 'FAIL' : 'PASS'} passed=${checks.length - failed.length}/${checks.length}`);
	if (failed.length) failed.forEach((f) => console.log('  - ' + f.name + ' :: ' + f.detail));
	process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error('FATAL', e); process.exit(2); });
