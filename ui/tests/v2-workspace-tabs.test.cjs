'use strict';
/*
 * v2-workspace-tabs.test.cjs —— Phase 1 实例工作台 7 页签 + 质感规范（07）硬规则
 * ---------------------------------------------------------------------------
 * 口径：不启动浏览器、不碰网络。三部分断言：
 *   1. 纯函数层（ui/v2/v2-workspace-core.js）：启停命名、加入服务器补丁、设置校验、
 *      三态判定、日志错误行、更新结果逐行——可直接 require 逐条验证；
 *   2. 静态结构（ui/v2/v2-shell.js / v2.html / CSS）：7 页签渲染分发、真实 API 调用、
 *      三态骨架、开关 aria 状态、键盘与 Esc；
 *   3. 07-texture-refinement 的 TR-1..TR-8 八条可机审硬规则（CSS 规则块扫描）。
 * 真机渲染证据由 scripts/ui-smoke.mjs 场景 docs/design/v2-2026-12/scenarios/phase1.json 产出，
 * 本文件不冒充视觉验收。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const V2 = path.join(ROOT, 'ui', 'v2');
const CSS_FILES = ['v2-tokens.css', 'v2-shell.css', 'v2-components.css', 'v2-views.css'];
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const core = require(path.join(V2, 'v2-workspace-core.js'));

const shell = read('ui/v2/v2-shell.js');
const html = read('ui/v2.html');
const tokensCss = read('ui/v2/v2-tokens.css');
const tabsCommon = read('ui/v2/v2-tabs-common.js');
const cssList = CSS_FILES.map(f => ({ file: f, text: read('ui/v2/' + f) }));
const allCss = cssList.map(x => x.text).join('\n');

/** 去掉注释（统一换行，避免逐行断言被 /* *\/ 干扰）。 */
function stripComments(text) {
	return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** 递归解析 CSS 规则块：返回 [{ selector, body, context }]（@media 内的规则带上下文）。 */
function parseRules(text) {
	const src = stripComments(text);
	const rules = [];
	function walk(start, end, context) {
		let i = start;
		let preludeStart = start;
		while (i < end) {
			const ch = src[i];
			if (ch === '{') {
				const selector = src.slice(preludeStart, i).trim();
				let depth = 1;
				let j = i + 1;
				while (j < end && depth > 0) {
					if (src[j] === '{') depth++;
					else if (src[j] === '}') depth--;
					j++;
				}
				const body = src.slice(i + 1, j - 1);
				if (selector.startsWith('@media') || selector.startsWith('@supports')) {
					walk(i + 1, j - 1, selector);
				} else if (selector) {
					rules.push({ selector, body, context });
				}
				i = j;
				preludeStart = j;
				continue;
			}
			i++;
		}
	}
	walk(0, src.length, '');
	return rules;
}

const allRules = cssList.flatMap(x => parseRules(x.text).map(r => Object.assign(r, { file: x.file })));
const topLevelRules = allRules.filter(r => !r.context);
const ruleFor = selector => {
	const rules = topLevelRules.filter(r => r.selector.split(',').map(s => s.trim()).includes(selector));
	return rules.length ? rules[0] : null;
};

const MOCK_SHADOW_CANVAS_DARK = '1px 2px 6px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.05)';
const MOCK_SHADOW_POPOVER_DARK = '2px 12px 32px rgba(0, 0, 0, 0.56), 0 0 0 1px var(--v2-border-strong)';
const MOCK_SHADOW_INSET_DARK = 'inset 1px 1px 2px rgba(0, 0, 0, 0.36)';
const MOCK_SHADOW_CANVAS_LIGHT = '1px 2px 6px rgba(15, 23, 42, 0.07), inset 0 1px 0 rgba(255, 255, 255, 0.80)';
const MOCK_SHADOW_POPOVER_LIGHT = '2px 12px 32px rgba(15, 23, 42, 0.14), 0 0 0 1px var(--v2-border-strong)';
const MOCK_SHADOW_INSET_LIGHT = 'inset 1px 1px 2px rgba(15, 23, 42, 0.07)';

/* ============================ 1. 7 页签渲染 ============================ */

test('P1-1: 实例工作台 7 个页签都有独立的渲染分支与 data-v2-tab 标识', () => {
	for (const tab of ['mods', 'saves', 'servers', 'packs', 'screenshots', 'logs', 'isettings']) {
		assert.ok(shell.includes(`id: '${tab}'`), `缺少页签定义：${tab}`);
		assert.ok(shell.includes(`STATE.activeTab === '${tab}'`), `renderTabBody 缺少 ${tab} 的分发分支`);
	}
	assert.match(shell, /data-v2-tab="\$\{t\.id\}"/, '页签按钮必须带 data-v2-tab');
	assert.match(shell, /<button class="v2-tab" type="button" role="tab" data-v2-tab="\$\{t\.id\}"/, '页签按钮必须是 role=tab 的原生按钮');
	assert.match(shell, /renderServersTab\(container/, '缺少服务器页签渲染');
	assert.match(shell, /renderPacksTab\(container/, '缺少光影与资源包页签渲染');
	assert.match(shell, /renderScreenshotsTab\(container/, '缺少截图页签渲染');
	assert.match(shell, /renderInstanceSettingsTab\(container/, '缺少实例设置页签渲染');
});

test('P1-2: 7 页签的数据来源都是真实 SG.api / 本机接口，不是本地假数据', () => {
	const apiCalls = [
		'window.SG.api.getServers()',
		'window.SG.api.getShaderPacks(',
		'window.SG.api.getResourcePacks(',
		'window.SG.api.listScreenshots(',
		'window.SG.api.openScreenshot(',
		'window.SG.api.updateInstanceSettings(',
		'window.SG.api.pickInstanceJava(',
		'window.SG.api.getModUpdates(',
		'window.SG.api.createSaveBackup(',
		'window.SG.api.openSaveDirectory(',
		'window.SG.api.getLogTail(',
		'window.SG.api.openLogDirectory(',
		'window.SG.api.openPackDirectory(',
	];
	for (const call of apiCalls) assert.ok(shell.includes(call), `缺少真实接口调用：${call}`);
	assert.match(shell, /core\.packTogglePath\(inst\.id, kind\)/, '启停必须走实例级启停接口，不是前端假状态');
	assert.match(shell, /data-pack-toggle=/, '包行必须带启停开关');
	assert.match(shell, /data-server-join=/, '服务器行必须带加入按钮');
	assert.match(shell, /data-shot-open=/, '截图卡必须可点开预览');
	assert.match(shell, /id="v2BtnSaveSettings"/, '实例设置必须有保存按钮');
	assert.match(shell, /id="v2BtnCopyError"/, '日志页签必须能复制错误行');
});

test('P1-3: 截图在没有真实图片时只给空态 + 打开目录，不造占位假图', () => {
	const block = shell.slice(shell.indexOf('function renderScreenshotsTab'));
	assert.ok(block.includes('stateBlock({'), '截图空态必须走统一三态骨架');
	assert.ok(block.includes("actionAction: 'open-screenshots'"), '空态必须提供打开截图目录');
	assert.ok(!block.includes('data:image/svg'), '禁止用内联假图占位替代真实截图');
	assert.ok(!/placeholder\.(png|svg|jpg)/i.test(block), '禁止引用假截图资源');
	assert.match(shell, /core\.isSafeScreenshotUrl\(item/, '截图 URL 必须过本地接口白名单');
});

/* ============================ 2. 纯函数层 ============================ */

test('P2-1: 启停命名与开关状态切换（.zip ↔ .zip.disabled）', () => {
	assert.equal(core.isPackEnabled('complementary.zip'), true);
	assert.equal(core.isPackEnabled('complementary.zip.disabled'), false);
	assert.equal(core.isPackEnabled(''), true);
	assert.equal(core.activePackName('a.zip.disabled'), 'a.zip');
	assert.equal(core.activePackName('a.zip'), 'a.zip');
	assert.equal(core.packToggleNextFileName('a.zip', false), 'a.zip.disabled');
	assert.equal(core.packToggleNextFileName('a.zip.disabled', true), 'a.zip');
	assert.equal(core.packTogglePath('a1', 'shader'), '/api/instances/a1/shaderpacks/toggle');
	assert.equal(core.packTogglePath('a1', 'resource'), '/api/instances/a1/resourcepacks/toggle');
	assert.deepEqual(core.packToggleBody('a.zip'), { fileName: 'a.zip' });
	assert.equal(core.packDisplayName('a.zip.disabled', ''), 'a.zip');
	assert.equal(core.packDisplayName('a.zip', 'A Pack'), 'A Pack');
	// 开关的 aria 状态由 enabled 直接映射（静态形状断言）
	assert.match(shell, /aria-checked="\$\{pack\.enabled \? 'true' : 'false'\}"/, '包开关 aria-checked 必须跟随真实启用态');
	assert.match(shell, /aria-checked="\$\{auto \? 'true' : 'false'\}"/, '自动内存开关 aria-checked 必须跟随草稿');
});

test('P2-2: 服务器展示与「加入」写入实例地址', () => {
	const server = { id: 'srv-1', name: '松光服', address: 'mc.pineglow.local', port: 25565, online: 3, max: 8, latency: 42, version: '1.21.1' };
	assert.equal(core.serverAddressText(server), 'mc.pineglow.local');
	assert.equal(core.serverAddressText({ address: 'mc.example.com', port: 25570 }), 'mc.example.com:25570');
	assert.deepEqual(core.serverJoinPatch(server), { serverAddress: 'mc.pineglow.local', serverPort: 25565 });
	assert.deepEqual(core.serverJoinPatch({ address: 'x.example.com', port: 0 }), { serverAddress: 'x.example.com', serverPort: 25565 });
	assert.equal(core.serverOnlineText(server), '3/8');
	assert.equal(core.serverOnlineText({ online: -1, max: 0 }), '未取到');
	assert.equal(core.serverOnlineText({ online: 0, max: 0, online2: false }), '未取到');
	assert.equal(core.serverLatencyText(server), '42 ms');
	assert.equal(core.serverLatencyText({ latency: -1 }), '未测速');
	assert.equal(core.formatBytes(1843200), '1.8 MB');
	assert.equal(core.formatBytes(962560), '940.0 KB');
	assert.equal(core.formatBytes(0), '—');
	assert.equal(core.isJoinedServer({ serverAddress: 'mc.pineglow.local', serverPort: 25565 }, server), true);
	assert.equal(core.isJoinedServer({ serverAddress: 'mc.pineglow.local:25570' }, server), false);
	assert.match(shell, /window\.SG\.api\.updateInstanceSettings\(inst\.id, patch\)/, '加入必须写实例配置');
});

test('P2-3: 实例设置校验（行内错误、不静默失败）与落盘补丁', () => {
	assert.deepEqual(core.validateInstanceDraft({ name: '松光', useAutoMemory: true, windowWidth: 1280, windowHeight: 720 }), []);
	const errs = core.validateInstanceDraft({ name: '   ', useAutoMemory: false, maxMemoryMb: 256, windowWidth: 100, windowHeight: 9000 });
	const fields = errs.map(e => e.field).sort();
	assert.deepEqual(fields, ['maxMemoryMb', 'name', 'windowHeight', 'windowWidth']);
	assert.ok(errs.every(e => e.message && e.message.length > 0), '每条错误必须有可读文案');
	assert.deepEqual(core.validateInstanceDraft({ name: 'X'.repeat(81), useAutoMemory: true, windowWidth: 1280, windowHeight: 720 })
		.map(e => e.field), ['name']);
	const map = core.errorMap(errs);
	assert.ok(map.name && map.maxMemoryMb, 'errorMap 必须保留逐字段文案');
	assert.deepEqual(core.settingsPatch({ name: ' 松光 ', useAutoMemory: true, maxMemoryMb: 4096, javaPath: 'C:/jdk/bin/java.exe', windowWidth: 1280, windowHeight: 720, customJvmArgs: ' -Xmx2G ', customGameArgs: '' }), {
		name: '松光', windowWidth: 1280, windowHeight: 720, useAutoMemory: true, customJvmArgs: '-Xmx2G', customGameArgs: '', javaPath: 'C:/jdk/bin/java.exe', allowLaunchWithMissingAssets: false,
	});
	const manual = core.settingsPatch({ name: 'A', useAutoMemory: false, maxMemoryMb: 2048, windowWidth: 1280, windowHeight: 720 });
	assert.equal(manual.maxMemoryMb, 2048, '手动内存必须写入补丁');
	assert.match(shell, /settingsFieldError\(errors, 'name'\)/, '名称必须有行内错误节点');
	assert.match(shell, /role="alert" data-err-for=/, '行内错误必须可被读屏读出');
	assert.match(shell, /toast\('保存失败：' \+ message\)/, '后端拒绝保存必须 toast 透出，不静默');
	assert.equal(core.memoryRange().min, 512);
	assert.equal(core.memoryRange().max, 65536);
	assert.equal(core.memoryGbText(0), '自动');
	assert.equal(core.memoryGbText(4096), '4.0 GB');
});

test('P2-4: 三态判定与日志错误行、更新结果逐行', () => {
	assert.equal(core.tabState({ loading: true, error: 'x', count: 0 }), 'loading');
	assert.equal(core.tabState({ loading: false, error: 'x', count: 3 }), 'error');
	assert.equal(core.tabState({ count: 0 }), 'empty');
	assert.equal(core.tabState({ count: 2 }), 'ready');
	const log = '[14:20:01] [main/INFO]: Loading\n[14:20:09] [Render thread/ERROR]: boom\nCaused by: java.lang.IllegalState';
	assert.equal(core.firstErrorLine(log).includes('ERROR'), true);
	assert.deepEqual(core.logLines(log).length, 3);
	assert.equal(core.isErrorLogLine('ok line'), false);
	assert.equal(core.firstErrorLine('no errors here'), '');
	const result = {
		checkedCount: 5,
		candidates: [{ fileName: 'sodium.jar', installedVersionNumber: '0.6.8', latestVersionNumber: '0.6.13' }],
		skipped: { upToDate: 2, queryFailed: 1, noCompatibleVersion: 1, items: [
			{ fileName: 'modmenu.jar', status: 'queryFailed', detail: 'timeout' },
			{ fileName: 'iris.jar', status: 'upToDate' },
		] },
	};
	const lines = core.modUpdateLines(result);
	assert.equal(lines[0].kind, 'candidate');
	assert.equal(lines[0].text, '0.6.8 → 0.6.13');
	assert.equal(lines[1].kind, 'failed');
	assert.ok(lines[1].text.includes('查询失败'));
	const summary = core.modUpdateSummary(result);
	assert.deepEqual([summary.candidates, summary.checked, summary.upToDate, summary.queryFailed, summary.noCompatible], [1, 5, 2, 1, 1]);
	assert.match(shell, /逐项向 Modrinth \/ CurseForge 查询兼容版本/, '检查更新加载态必须说明真实来源');
});

/* ============================ 3. 07 硬规则 TR-1..TR-8 ============================ */

test('TR-1: 零渐变、零毛玻璃、零无限动画', () => {
	const matchAll = (text, re) => (text.match(re) || []).length;
	const gradient = matchAll(stripComments(allCss), /(?:linear|radial|conic)-gradient\s*\(/gi);
	const backdrop = matchAll(allCss, /backdrop-filter\s*:/gi);
	const infinite = matchAll(allCss, /\binfinite\b/gi);
	assert.equal(gradient, 0, 'v2 CSS 不允许任何渐变');
	assert.equal(backdrop, 0, 'v2 CSS 不允许 backdrop-filter');
	assert.equal(infinite, 0, 'v2 CSS 不允许无限动画');
});

test('TR-2: 阴影白名单、2 层封顶与零字面值', () => {
	const seed = new Map();
	const tokensText = stripComments(tokensCss);
	const re = /(--v2-shadow-[a-z]+)\s*:\s*([^;]+);/g;
	let m;
	while ((m = re.exec(tokensText))) seed.set(m[1], m[2].trim());
	/** 顶层逗号拆分（括号内不拆），用于数阴影层数。 */
	function countLayers(value) {
		let depth = 0;
		let layers = 1;
		for (const ch of value) {
			if (ch === '(') depth++;
			else if (ch === ')') depth--;
			else if (ch === ',' && depth === 0) layers++;
		}
		return layers;
	}
	assert.equal(countLayers(seed.get('--v2-shadow-canvas')), 2, '画布阴影必须 2 层');
	assert.equal(countLayers(seed.get('--v2-shadow-popover')), 2, '浮层阴影必须 2 层');
	assert.equal(countLayers(seed.get('--v2-shadow-inset')), 1, '凹槽阴影必须 1 层');
	assert.equal(tokensText.includes('1px 2px 6px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.05)'), true, '深色画布阴影必须与 07 §1.2 一致');
	assert.equal(tokensText.includes('2px 12px 32px rgba(0, 0, 0, 0.56), 0 0 0 1px var(--v2-border-strong)'), true, '深色浮层阴影必须与 07 §1.2 一致');
	assert.equal(tokensText.includes('inset 1px 1px 2px rgba(0, 0, 0, 0.36)'), true, '深色凹槽阴影必须与 07 §1.2 一致');
	assert.equal(tokensText.includes('1px 2px 6px rgba(15, 23, 42, 0.07), inset 0 1px 0 rgba(255, 255, 255, 0.80)'), true, '浅色画布阴影必须与 07 §1.2 一致');
	assert.equal(tokensText.includes('2px 12px 32px rgba(15, 23, 42, 0.14), 0 0 0 1px var(--v2-border-strong)'), true, '浅色浮层阴影必须与 07 §1.2 一致');
	assert.equal(tokensText.includes('inset 1px 1px 2px rgba(15, 23, 42, 0.07)'), true, '浅色凹槽阴影必须与 07 §1.2 一致');
	for (const [name, value] of seed) {
		assert.ok(!/(accent|--v2-ok|--v2-warn|--v2-danger)/.test(value), `${name} 不得引用语义色或主题色`);
		assert.ok(countLayers(value) <= 2, `${name} 层数必须 ≤ 2`);
	}

	const allowed = {
		canvas: new Set(['.v2-canvas']),
		popover: new Set(['.v2-menu', '.v2-palette', '.v2-dock-popover', '.v2-toast']),
		inset: new Set(['.v2-cmd-trigger', '.v2-side-filter', '.v2-search', '.v2-seg', '.v2-log-box', '.v2-input', '.v2-textarea']),
	};
	const seen = { canvas: new Set(), popover: new Set(), inset: new Set() };
	for (const rule of topLevelRules) {
		const decl = /box-shadow\s*:\s*([^;]+);/.exec(rule.body);
		if (!decl) continue;
		const value = decl[1].trim();
		assert.match(value, /^var\(--v2-shadow-(canvas|inset|popover)\)$/, `${rule.file} ${rule.selector} 只允许引用三档阴影 token：${value}`);
		const token = /var\(--v2-shadow-(canvas|inset|popover)\)/.exec(value)[1];
		for (const sel of rule.selector.split(',').map(s => s.trim())) {
			assert.ok(allowed[token].has(sel), `--v2-shadow-${token} 越界选择器：${sel}`);
			seen[token].add(sel);
		}
	}
	assert.ok(seen.canvas.size >= 1 && seen.popover.size >= 4 && seen.inset.size >= 5, '三档阴影都必须真实落地');
});

test('TR-3: 4 个浮层零双重描边（不允许 CSS border）', () => {
	for (const selector of ['.v2-menu', '.v2-palette', '.v2-dock-popover', '.v2-toast']) {
		const rules = topLevelRules.filter(r => r.selector.split(',').map(s => s.trim()).includes(selector));
		assert.ok(rules.length > 0, `缺少 ${selector} 规则块`);
		for (const rule of rules) {
			const borderDecl = /(?<!-)\bborder(?:-color|-width|-style)?\s*:\s*(?!none|0)([^;]+);/.exec(rule.body);
			assert.equal(borderDecl, null, `${selector} 不允许再声明 border（已由 --v2-shadow-popover 的 0 0 0 1px 锁边）：${borderDecl && borderDecl[1]}`);
		}
	}
});

test('TR-4: 圆角只允许 4/6/8/10/pill 与 0', () => {
	const allowed = new Set(['var(--v2-r-xs)', 'var(--v2-r-sm)', 'var(--v2-r-md)', 'var(--v2-r-lg)', 'var(--v2-r-pill)', '0']);
	const bad = [];
	for (const rule of allRules) {
		const re = /border-radius\s*:\s*([^;]+);/g;
		let m;
		while ((m = re.exec(rule.body))) {
			const parts = m[1].trim().split(/\s+/);
			for (const part of parts) {
				if (!part) continue;
				if (allowed.has(part)) continue;
				const px = /^([0-9]+)px$/.exec(part);
				if (px && ['4', '6', '8', '10', '999'].includes(px[1])) continue;
				bad.push(`${rule.file} ${rule.selector} → ${part}`);
			}
		}
	}
	assert.deepEqual(bad, [], '存在刻度外圆角：\n' + bad.join('\n'));
});

test('TR-5: 字阶 5 档、字重 3 档与 600 作用域封顶', () => {
	const sizes = new Set(['11px', '12px', '13px', '14px', '18px']);
	const bad = [];
	for (const rule of allRules) {
		const re = /font-size\s*:\s*([^;]+);/g;
		let m;
		while ((m = re.exec(rule.body))) {
			const value = m[1].trim();
			if (value.startsWith('var(--v2-text-')) continue;
			if (!sizes.has(value)) bad.push(`${rule.file} ${rule.selector} font-size:${value}`);
		}
		const fw = /font-weight\s*:\s*([^;]+);/g;
		while ((m = fw.exec(rule.body))) {
			const value = m[1].trim();
			if (!['400', '500', '600'].includes(value)) bad.push(`${rule.file} ${rule.selector} font-weight:${value}`);
		}
	}
	// 600 作用域：表头/分组标签/监控数值/状态坞标题/字母徽章一律 500
	const no600 = ['.v2-table-head', '.v2-world-head', '.v2-server-head', '.v2-sec-label', '.v2-insp-sec-title', '.v2-palette-group', '.v2-dock-metric-val', '.v2-status-dock-title', '.v2-inst-glyph', '.v2-avatar', '.v2-inst-emblem'];
	for (const selector of no600) {
		const rules = topLevelRules.filter(r => r.selector.split(',').map(s => s.trim()).includes(selector));
		assert.ok(rules.length > 0, `缺少 ${selector} 规则块`);
		assert.ok(rules.some(r => /font-weight:\s*500;/.test(r.body)), `${selector} 必须是 500`);
		assert.ok(rules.every(r => !/font-weight:\s*600;/.test(r.body)), `${selector} 不得使用 600`);
	}
	assert.deepEqual(bad, [], '存在越界字号/字重：\n' + bad.join('\n'));
});

test('TR-6: tabular-nums 与 .v2-mono 解耦，规格行不再整体等宽', () => {
	const monoRule = ruleFor('.v2-mono');
	assert.ok(monoRule, '缺少 .v2-mono 规则');
	assert.doesNotMatch(monoRule.body, /font-variant-numeric/, '.v2-mono 不得再绑定 tabular-nums');
	const numRule = ruleFor('.v2-num');
	assert.ok(numRule, '缺少 .v2-num 规则');
	for (const rule of allRules) {
		if (rule.selector === '.v2-num') continue;
		assert.doesNotMatch(rule.body, /font-variant-numeric:\s*tabular-nums/, `${rule.selector} 不允许携带 tabular-nums（应走 .v2-num）`);
	}
	assert.doesNotMatch(shell, /class="v2-spec-line v2-mono"/, '.v2-spec-line 不得整体挂 v2-mono');
	assert.match(shell, /<span class="v2-mono v2-num">\$\{esc\(inst\.version/, '规格行数值必须下沉到 v2-mono v2-num 子节点');
});

test('TR-7: 10 类控件四态齐备、位移回正、滚动容器内嵌焦点环', () => {
	const required = {
		'.v2-btn-primary': ['hover', 'active', 'disabled'],
		'.v2-btn-secondary': ['hover', 'active'],
		'.v2-btn-ghost': ['hover', 'active'],
		'.v2-btn-danger-ghost': ['hover', 'active'],
		'.v2-icon-btn': ['hover', 'active'],
		'.v2-inst-item': ['hover', 'active'],
		'.v2-mod-row': ['hover', 'active'],
		'.v2-tab': ['hover', 'active'],
		'.v2-switch': ['hover', 'active'],
		'.v2-palette-item': ['hover', 'active'],
	};
	const hasState = (base, state) => topLevelRules.some(r => r.selector.split(',').some(s => s.trim().startsWith(base + ':' + state)));
	for (const [base, states] of Object.entries(required)) {
		for (const state of states) assert.ok(hasState(base, state), `缺少四态规则：${base}:${state}`);
	}
	// hover translateY(-1px) 的控件，其 :active 必须显式归零
	for (const rule of allRules) {
		if (!/:hover/.test(rule.selector)) continue;
		if (!/translateY\(-1px\)/.test(rule.body)) continue;
		const activeSel = rule.selector.replace(/:hover[^,]*/g, ':active');
		const active = topLevelRules.find(r => r.selector === activeSel || r.selector === activeSel.replace(':active', ':active:not(:disabled)'));
		assert.ok(active, `${rule.selector} 有 hover 抬升，但缺少对应的 :active 规则`);
		assert.match(active.body, /translateY\(0\)/, `${rule.selector} 的按压必须显式回正 translateY(0)`);
	}
	// 滚动/裁剪容器内的 4 类项必须内嵌焦点环
	for (const selector of ['.v2-inst-item', '.v2-mod-row', '.v2-tab', '.v2-palette-item', '.v2-pack-row', '.v2-shot-card', '.v2-log-box']) {
		const rule = ruleFor(`${selector}:focus-visible`);
		assert.ok(rule, `${selector} 缺少 :focus-visible 内嵌焦点环`);
		assert.match(rule.body, /outline-offset:\s*-2px/, `${selector} 焦点环必须 outline-offset:-2px 防裁切`);
	}
	// 位移集合收敛：交互态只允许 07 §5.1 的位移集合；translateX(13px)/rotate(90deg)/
	// translateY(6px)/translateY(0) 仅属于 base 或入场态（开关滑块位置、拆分箭头旋转、toast 入场），
	// 不构成新的 hover/active 位移。
	for (const rule of allRules) {
		const transform = /(?<!-)\btransform\s*:\s*([^;]+);/g;
		let m;
		while ((m = transform.exec(rule.body))) {
			// 允许降级媒体查询里的 `!important`：去掉修饰词后仍按同一白名单判定。
			const value = m[1].trim().replace(/\s*!important$/i, '');
			if (value === 'none' || value === 'translateX(13px)' || value === 'rotate(90deg)' || value === 'translateY(6px)' || value === 'translateY(0)') continue;
			assert.ok(/^translateY\(0\) scale\(0\.985\)$|^scale\(0\.985\)$|^translateY\(-1px\)$|^translateY\(0\)$/.test(value), `${rule.selector} 使用了白名单外的位移：${value}`);
		}
	}
});

test('TR-8: 三态骨架完整、零裸 hex、CSS 体积 ≤ 60KB', () => {
	const components = stripComments(read('ui/v2/v2-components.css'));
	for (const needle of ['.v2-state', '.v2-state-icon', '.v2-ico-lg', '.v2-state-title', '.v2-state-desc', '.v2-state.is-loading', '.v2-state.is-error']) {
		assert.ok(components.includes(needle), `三态骨架缺少 ${needle}`);
	}
	const icoLg = allRules.find(r => r.selector === '.v2-ico-lg');
	assert.ok(icoLg, '缺少 .v2-ico-lg');
	assert.match(icoLg.body, /width:\s*20px;/, '.v2-ico-lg 必须是 20px 图标槽');
	assert.match(icoLg.body, /height:\s*20px;/);
	const title = allRules.find(r => r.selector.includes('.v2-state-title'));
	assert.match(title.body, /font-size:\s*var\(--v2-text-md\);/, '三态标题必须 14px');
	assert.match(title.body, /font-weight:\s*600;/, '三态标题必须 600');
	const desc = allRules.find(r => r.selector.includes('.v2-state-desc'));
	assert.match(desc.body, /font-size:\s*var\(--v2-text-sm\);/, '三态描述必须 12px');
	assert.doesNotMatch(desc.body, /font-weight:\s*600;/, '三态描述不得 600');
	assert.ok(/class="v2-state is-loading[^"]*" role="status" aria-busy="true"/.test(tabsCommon), '加载态必须 aria-busy=true + role=status');
	assert.ok(/class="v2-state is-error[^"]*" role="alert"/.test(tabsCommon), '错误态必须 role=alert');
	assert.ok(tabsCommon.includes('v2-state-progress'), '加载态必须使用确定性进度条（零 infinite 动画）');
	// :root 外零裸 hex
	for (const { file, text } of cssList) {
		const src = stripComments(text);
		let depth = 0;
		let inRoot = false;
		src.split('\n').forEach((line, idx) => {
			if (!inRoot && /:root\b[^{]*\{/.test(line)) { inRoot = true; depth = 0; }
			if (inRoot) {
				depth += (line.match(/\{/g) || []).length - (line.match(/\}/g) || []).length;
				if (depth <= 0 && /\}/.test(line)) inRoot = false;
				return;
			}
			assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(line), false, `${file}:${idx + 1} :root 外裸色值：${line.trim()}`);
		});
	}
	const totalBytes = cssList.reduce((n, x) => n + Buffer.byteLength(x.text, 'utf8'), 0);
	// 07 §7 TR-8 的分阶段预算：Phase 1 ≤ 60 KB，Phase 2 ≤ 75 KB（新增六个视图后按规范推进）。
	// t32 契约变更记录：上限仍 75KB(76,800)；等价瘦身后 72,586 B（余 4,214），不单边改预算数字。
	assert.ok(totalBytes <= 75 * 1024, `Phase 2 v2 CSS 总量必须 ≤ 75 KB，实际 ${totalBytes} B`);
});

/* ============================ 4. 深色/浅色、溢出、键盘 ============================ */

test('P4-1: 深浅双主题边框 alpha 与 07 §2.1 数值一致', () => {
	assert.ok(tokensCss.includes('--v2-border-subtle: rgba(255, 255, 255, 0.055);'));
	assert.ok(tokensCss.includes('--v2-border: rgba(255, 255, 255, 0.095);'));
	assert.ok(tokensCss.includes('--v2-border-strong: rgba(255, 255, 255, 0.17);'));
	assert.ok(tokensCss.includes('--v2-border-subtle: rgba(15, 23, 42, 0.06);'));
	assert.ok(tokensCss.includes('--v2-border: rgba(15, 23, 42, 0.105);'));
	assert.ok(tokensCss.includes('--v2-border-strong: rgba(15, 23, 42, 0.18);'));
	assert.ok(tokensCss.includes('--v2-border-on-accent'));
	assert.ok(tokensCss.includes('--v2-sidebar-active-bg'));
	assert.ok(tokensCss.includes('--v2-sidebar-active-border'));
	assert.ok(tokensCss.includes('--v2-chip-border'));
	assert.ok(tokensCss.includes('--v2-accent-active'));
	assert.ok(tokensCss.includes('--v2-danger-active'));
	assert.ok(tokensCss.includes('--v2-danger-soft-active'));
	assert.match(tokensCss, /--v2-accent-active: #278867;/, '深色 accent-active 必须 07 §5.2 数值');
	assert.match(tokensCss, /--v2-accent-active: #247D5E;/, '浅色 accent-active 必须 07 §5.2 数值');
});

test('P4-2: 长文件名/长世界名以 ellipsis 收口，网格在窄窗有兜底', () => {
	for (const rule of allRules) {
		if (!['.v2-row-name', '.v2-row-sub', '.v2-shot-name', '.v2-shot-sub', '.v2-update-file', '.v2-cell-muted'].includes(rule.selector)) continue;
		assert.match(rule.body, /text-overflow:\s*ellipsis;/, `${rule.selector} 必须 ellipsis`);
		assert.match(rule.body, /white-space:\s*nowrap;/, `${rule.selector} 不得换行`);
	}
	const narrow = allCss.slice(allCss.indexOf('@media (max-width: 1120px)'));
	assert.ok(narrow.includes('.v2-server-head'), '服务器列表在窄窗必须收缩列');
	assert.ok(narrow.includes('.v2-shot-grid'), '截图网格在窄窗必须收缩最小列宽');
	assert.match(shell, /网格|auto-fill/, '截图网格必须自适应');
});

test('P4-3: 键盘可达（每页签 Tab 序列、↑↓/Space/Enter、Esc 关闭）', () => {
	// 页签内可聚焦控件：7 个页签都有 button/input/select/textarea 之一
	for (const tab of ['mods', 'saves', 'servers', 'packs', 'screenshots', 'logs', 'isettings']) {
		const fn = {
			mods: 'renderModsTab', saves: 'renderSavesTab', servers: 'renderServersTab', packs: 'renderPacksTab',
			screenshots: 'renderScreenshotsTab', logs: 'renderLogsTab', isettings: 'renderInstanceSettingsTab',
		}[tab];
		const start = shell.indexOf('function ' + fn);
		const nextFn = shell.indexOf('\n\tfunction ', start + 10);
		const block = shell.slice(start, nextFn > 0 ? nextFn : shell.length);
		assert.match(block, /<(?:button|input|select|textarea|label)\b/, `${tab} 页签必须有可聚焦控件（Tab 不落空）`);
	}
	assert.match(shell, /moveActiveRow\(e\.key === 'ArrowDown' \? 1 : -1\)/, '非模组列表必须支持 ↑↓ 选择');
	assert.match(shell, /activateRow\(\)/, '列表必须支持 Space/Enter 主动作');
	assert.match(shell, /if \(STATE\.shotPreview\) \{[\s\S]*?STATE\.shotPreview = null;/, 'Esc 必须先关闭截图预览');
	assert.match(shell, /STATE\.activeTab === 'mods' && STATE\.inspectorOpen/, 'Esc 必须能关闭 Inspector');
	assert.match(shell, /data-v2-tab/, '页签必须可通过键盘切换（原生 button）');
	assert.match(allCss, /\.v2-state-icon[\s\S]*?background: var\(--v2-surface-2\)/, '三态图标槽必须可见');
	assert.ok(allCss.includes('outline: 2px solid var(--v2-focus-ring);'), '焦点环必须在深/浅两套底色上可见');
	assert.match(html, /v2-workspace-core\.js[\s\S]*v2-shell\.js/, '纯函数层必须先于 shell 加载');
});

/* ============================ 5. t4 review 修复回归 ============================ */

test('R1: 启动/停止走真实 launchInstance/stopInstance，运行态由 getGameStatus 轮询且不伪造内存/时长', () => {
	assert.match(shell, /window\.SG\.api\.launchInstance\(inst\.id\)/, '启动必须调用 launchInstance');
	assert.match(shell, /window\.SG\.api\.stopInstance\(inst\.id\)/, '结束必须调用 stopInstance');
	assert.match(shell, /getGameStatus\(\)/, '运行态必须由 getGameStatus 轮询驱动');
	assert.match(shell, /runningPollTimer = setInterval\(pollRunningStatus/, '必须建立 getGameStatus 轮询定时器');
	assert.match(shell, /const RUNNING_UNKNOWN = '未取到';/, '后端缺失值必须显示「未取到」');
	assert.doesNotMatch(shell, /SG\.api\.launch\(/, '不得再调用不存在的 SG.api.launch');
	assert.doesNotMatch(shell, /SG\.api\.stopGame/, '不得再调用不存在的 SG.api.stopGame');
	assert.doesNotMatch(shell, /memMb: STATE\.config\.maxMemoryMb/, '不得把配置内存冒充运行内存');
	assert.doesNotMatch(shell, /startedAt: Date\.now\(\)/, '不得用本地时钟冒充后端启动时刻');
	// 失败不进入运行态：赋值 STATE.running 只在 launch ok 之后（同一函数内顺序断言）
	const fn = shell.slice(shell.indexOf('async function toggleLaunch'), shell.indexOf('/* ================= 页签动作'));
	assert.ok(fn.indexOf('await window.SG.api.launchInstance') >= 0, '必须先 await 真实启动');
	assert.ok(fn.indexOf('STATE.running = {') > fn.indexOf('await window.SG.api.launchInstance'), '只有 launch 成功后才允许进入运行态');
	assert.ok(fn.indexOf("toast('启动失败：'") >= 0 && fn.indexOf("STATE.running = {") > fn.indexOf("toast('启动失败：'"), '启动失败分支必须在运行态赋值之前返回');
});

test('R2: 目录/菜单/Inspector 全部 await 真实 API，未实现项明确禁用且无假成功文案', () => {
	for (const fake of ['预检通过：Java 21 与游戏文件完整', '已复制当前实例配置', '准备导出 .mrpack', '可在日志与诊断中开启二分排查', '危险操作需应用内二次确认', '已触发「删除', '已更新 ${mod.displayName} 至']) {
		assert.equal(shell.includes(fake), false, `仍有假成功文案：${fake}`);
	}
	assert.match(shell, /async function openInstanceDirectoryAction/, '实例目录必须复用统一动作（含 ok 检查）');
	assert.match(shell, /async function backupSaveAction/, '存档备份点击与键盘必须复用统一动作');
	assert.match(shell, /async function openSaveDirectoryAction/, '存档目录必须复用统一动作');
	assert.match(shell, /window\.SG\.api\.prelaunchCheck\(inst\.id\)/, '预检必须调用真实接口');
	assert.match(shell, /window\.SG\.api\.duplicateInstance\(inst\.id/, '复制实例必须调用真实接口');
	assert.match(shell, /window\.SG\.api\.deleteInstance\(inst\.id\)/, '删除实例必须调用真实接口');
	assert.match(shell, /runPrelaunchCheck\(inst\)/, '菜单必须绑定真实预检');
	assert.match(shell, /loadModUpdates\(currentInstance\(\)\)/, '命令面板检查更新必须调用 loadModUpdates');
	assert.match(shell, /disabled: true/, '未实现的二分排查菜单项必须显式禁用');
	assert.match(shell, /data-pack-toggle|role="switch"/, '开关保持可断言');
	assert.doesNotMatch(shell, /pack\.displayName = core\.packDisplayName\(pack\.fileName/, '切换后不得把展示名退化为文件名');
	assert.match(shell, /packDisplayName/, 'packDisplayName 仅作无元数据兜底');
});

test('R3: 日志读取失败渲染 .v2-state.is-error（role=alert + 原因 + 重试）', () => {
	assert.match(shell, /logTailError: null/, 'STATE 必须有 logTailError');
	assert.match(shell, /STATE\.logTailError = '无法读取 latest\.log：'/, '读取失败必须记录原因');
	assert.match(shell, /error: STATE\.logTailError/, '错误态必须使用该原因');
	assert.match(shell, /retryAction: 'retry-logs'/, '错误态必须提供重试动作');
	assert.match(shell, /if \(action === 'retry-logs'\)/, '重试动作必须有处理器');
	assert.match(shell, /id="v2BtnOpenLogsDir"/, '打开日志目录必须保留');
	// stateBlock 的 role=alert 由公共模板保证
	const common = read('ui/v2/v2-tabs-common.js');
	assert.match(common, /class="v2-state is-error[^"]*" role="alert"/, '错误态必须是 role=alert');
});

test('R4: 窄窗分段筛选器不折行，搜索框按 180px 基宽换行', () => {
	const segButton = ruleFor('.v2-seg button');
	assert.ok(segButton, '缺少 .v2-seg button 规则');
	assert.match(segButton.body, /white-space:\s*nowrap;/);
	assert.match(segButton.body, /flex-shrink:\s*0;/);
	const media = allCss.slice(allCss.indexOf('/* 窄窗口：服务器/包/更新行让出列宽'));
	assert.match(media, /\.v2-search\s*{[^}]*flex:\s*1 1 180px;/s, '窄窗搜索框必须 flex 1 1 180px');
	assert.match(media, /\.v2-search\s*{[^}]*min-width:\s*120px;/s, '窄窗搜索框必须 min-width:120px');
	assert.match(media, /\.v2-toolbar-left\s*{[^}]*flex-wrap:\s*wrap;/s, '窄窗工具条必须允许换行');
	const scenario = JSON.parse(read('docs/design/v2-2026-12/scenarios/phase1.json'));
	const steps = scenario.scenarios.flatMap(s => s.steps || []);
	assert.ok(steps.some(st => typeof st.eval === 'string' && st.eval.includes('scrollHeight <= b.clientHeight')), 'ui-smoke 必须断言 .v2-seg button 无纵向裁切');
});

test('R5: 浅色导航选中态复用 sidebar-active token + 1px 发丝边框', () => {
	const base = ruleFor('.v2-nav-item');
	assert.ok(base, '缺少 .v2-nav-item 规则');
	assert.match(base.body, /border:\s*1px solid transparent;/, '导航项必须预留 1px 边框避免选中态跳动');
	const active = ruleFor('.v2-nav-item.is-active');
	assert.ok(active, '缺少 .v2-nav-item.is-active 规则');
	assert.match(active.body, /background:\s*var\(--v2-sidebar-active-bg\);/);
	assert.match(active.body, /border-color:\s*var\(--v2-sidebar-active-border\);/);
	assert.match(tokensCss, /--v2-sidebar-active-bg: #FFFFFF;/, '浅色选中背景必须是 canvas (#FFFFFF)');
	assert.match(tokensCss, /--v2-sidebar-active-border: rgba\(15, 23, 42, 0\.06\);/, '浅色选中边框必须是 subtle 发丝边');
});

test('R6: packs 分组按 kind 独立错误态，空态只在成功且 0 项时出现', () => {
	assert.match(shell, /packsError: { shader: null, resource: null }/, 'STATE 必须按 kind 记录错误');
	assert.match(shell, /shader: shader\.status === 'rejected'/, '光影失败必须单独记录');
	assert.match(shell, /resource: resource\.status === 'rejected'/, '资源包失败必须单独记录');
	assert.match(shell, /renderPackGroup\('shader', '光影包', 'layers', shader, 0, errors\.shader\)/, '分组必须接收各自错误');
	assert.match(shell, /const body = error \? errorBlock : \(packs\.length \? rowsBlock : emptyBlock\);/, '错误优先于空态');
	assert.match(shell, /retryAction,/, '分组错误态必须给重试动作');
	assert.doesNotMatch(shell, /v2-inline-alert/, '不再用顶部提示条替代分组错误态');
});

test('R8: 4 个列表共用 renderListRow，拆分计划与脚本顺序落地', () => {
	const common = read('ui/v2/v2-tabs-common.js');
	assert.match(common, /function renderListRow/, '公共模板必须存在');
	assert.match(common, /function stateBlock/, '三态骨架必须收进公共模块');
	assert.ok((shell.match(/renderListRow\(/g) || []).length >= 4, '4 个列表（模组/存档/服务器/包）必须共用 renderListRow');
	assert.match(html, /v2-tabs-common\.js[\s\S]*v2-shell\.js/, '公共模块必须先于 shell 加载');
	assert.ok(fs.existsSync(path.join(ROOT, 'docs/design/v2-2026-12/09-shell-split-plan.md')), '必须落拆分计划文档');
	// 公共模块自身也要守住 400 行预算
	const commonLines = common.split('\n').length;
	assert.ok(commonLines <= 400, `v2-tabs-common.js 必须 ≤400 行，实际 ${commonLines}`);
});

test('R10/R11/R12: 降级动效禁位移、Inspector 描述行高 1.45、Phase 1 间距回到 8px 刻度', () => {
	const reduced = tokensCss.slice(tokensCss.indexOf('@media (prefers-reduced-motion: reduce)'));
	assert.match(reduced, /transform:\s*none !important;/, 'reduced-motion 必须禁交互位移');
	const desc = ruleFor('.v2-insp-desc');
	assert.match(desc.body, /line-height:\s*1\.45;/, 'Inspector 描述行高必须 1.45');
	assert.equal(allCss.includes('padding: 12px 0 18px;'), false, '刻度外 padding 12px 0 18px 必须收口');
	assert.equal(allCss.includes('padding: 14px 20px 20px;'), false, '刻度外 padding 14px 20px 20px 必须收口');
	assert.equal(allCss.includes('margin: 10px 20px 0;'), false, '刻度外 margin 10px 20px 0 必须收口');
	assert.equal(allCss.includes('padding: 10px 12px;'), false, '刻度外 padding 10px 12px 必须收口');
});

test('R13: 空态统一走 stateBlock（不再散落 .v2-empty 骨架）', () => {
	const emptyUses = (shell.match(/class="v2-empty"/g) || []).length;
	assert.equal(emptyUses, 0, 'shell 内不得再有裸 .v2-empty 容器');
	assert.ok((shell.match(/stateBlock\(\{/g) || []).length >= 8, '空态/错误态必须统一走 stateBlock');
});
test('R14: 模组/存档读取失败渲染 .v2-state.is-error（role=alert + 原因 + 重试）', () => {
	assert.match(shell, /modsError: null/, 'STATE 必须有 modsError');
	assert.match(shell, /savesError: null/, 'STATE 必须有 savesError');
	assert.match(shell, /STATE\.modsError = errText\(err, '无法读取模组列表'\)/, 'getMods 失败必须记录原因');
	assert.match(shell, /STATE\.savesError = errText\(err, '无法读取存档列表'\)/, 'getWorlds 失败必须记录原因');
	assert.match(shell, /retryAction: 'retry-mods'/, '模组错误态必须提供重试动作');
	assert.match(shell, /retryAction: 'retry-saves'/, '存档错误态必须提供重试动作');
	assert.match(shell, /if \(action === 'retry-mods'\)/, 'retry-mods 必须有处理器');
	assert.match(shell, /if \(action === 'retry-saves'\)/, 'retry-saves 必须有处理器');
	assert.match(shell, /STATE\.modsError \? modsErrorBlock/, '模组表格必须优先渲染错误态');
	assert.match(shell, /STATE\.savesError \? savesErrorBlock/, '存档表格必须优先渲染错误态');
	assert.match(shell, /!STATE\.modsError && STATE\.mods\.length === 0/, '读取失败不得被当作 0 Mod 自动切存档页');
	// 错误态 role=alert 由公共模板保证
	assert.match(tabsCommon, /class="v2-state is-error[^"]*" role="alert"/, '错误态必须是 role=alert');
});

test('R15: lastLaunchTime 兼容 ISO 字符串（生产 DateTimeOffset）与数字', () => {
	const iso = '2026-12-22T09:01:23.244+00:00';
	assert.equal(core.normalizeTimestamp(iso), Date.parse(iso));
	assert.ok(core.normalizeTimestamp(iso) > 0, 'ISO 字符串必须解析成有效时间戳');
	assert.equal(core.normalizeTimestamp(1766394083244), 1766394083244);
	assert.equal(core.normalizeTimestamp('not-a-date'), 0);
	assert.equal(core.normalizeTimestamp(null), 0);
	assert.match(shell, /core\.normalizeTimestamp\(STATE\.running\.startedAt\)/, 'dock 计算时长前必须归一化');
	assert.match(shell, /startedAt: core\.normalizeTimestamp\(inst\.lastPlayedTs\)/, '进入运行态前必须归一化 lastPlayedTs');
	assert.match(shell, /inst\.lastPlayedTs = core\.normalizeTimestamp\(fresh\.lastPlayedTs\)/, 'refreshInstanceFromBackend 必须归一化');
	const mock = read('docs/design/v2-2026-12/scenarios/mock-server.cjs');
	assert.match(mock, /inst\.lastLaunchTime = new Date\(\)\.toISOString\(\)/, 'mock 必须提供 ISO lastLaunchTime 用例');
	const scenario = JSON.parse(read('docs/design/v2-2026-12/scenarios/phase1.json'));
	const steps = scenario.scenarios.flatMap(s => s.steps || []);
	assert.ok(steps.some(st => typeof st.eval === 'string' && st.eval.includes("#v2DockElapsed")), 'smoke 必须断言运行时长不再是「未取到」');
});

test('R16: errText 剥离 /api/… 内部端点后缀', () => {
	const start = shell.indexOf('function errText');
	const end = shell.indexOf('async function postLocalApi', start);
	const block = shell.slice(start, end);
	assert.ok(block.includes('msg.replace('), 'errText 必须用 replace 剥离后缀');
	assert.ok(block.includes('\\/api\\/'), '剥离规则必须指向 /api/ 端点');
	assert.ok(block.includes('.trim()'), '剥离后必须 trim 再回退 fallback');
});

test('R17: mock 截图元数据与 1×1 fixture 一致，场景标注非真实截图', () => {
	const mock = read('docs/design/v2-2026-12/scenarios/mock-server.cjs');
	assert.match(mock, /width: 1, height: 1/, 'mock 截图 width/height 必须与 1×1 fixture 一致');
	assert.match(mock, /sizeBytes: PNG_1X1\.length/, 'mock sizeBytes 必须等于真实 fixture 字节数');
	const scenario = JSON.parse(read('docs/design/v2-2026-12/scenarios/phase1.json'));
	assert.ok(String(scenario.evidenceNote || '').includes('1×1'), '场景必须标注截图是 1×1 fixture，不是真实游戏截图');
});
/* ============================ t23：首屏按需物化 ============================ */

test('R18: 视图 registry 懒建且切回复用同一节点（未访问视图不存在）', () => {
	const reg = core.createViewRegistry();
	const created = [];
	const make = id => { const el = { id, hidden: false }; created.push(el); return el; };

	const first = reg.ensure('instance', make);
	assert.equal(first.mounted, false, '新建容器不等于已挂载');
	const again = reg.ensure('instance', make);
	assert.equal(again.el, first.el, '第二次 ensure 必须复用同一节点');
	assert.equal(reg.size(), 1, '同 id 不产生第二个 entry');
	assert.equal(created.length, 1, 'createEl 只能执行一次');
	assert.equal(reg.mounts('instance'), 2, 'mount 次数可观测');

	assert.equal(reg.has('content'), false, '首屏未访问的视图不得预先存在');
	reg.markMounted('instance', first.el);
	assert.equal(reg.isMounted('instance'), true);
	assert.deepEqual(reg.mountedIds(), ['instance'], '同一时刻只应有一个视图处于 mounted');
	reg.markHidden('instance');
	assert.equal(reg.isMounted('instance'), false);
	reg.markMounted('content', make('content'));
	assert.equal(reg.size(), 2, '访问 content 后才建第二个视图');
	assert.equal(created.length, 2);
});

test('R19: renderStage 只物化当前视图，页签正文按当前页签懒建（无 13 视图预建）', () => {
	const stageStart = shell.indexOf('function renderStage');
	const stageEnd = shell.indexOf('/** 六个 Phase 2 视图的分发', stageStart);
	const stageBlock = shell.slice(stageStart, stageEnd);
	assert.ok(stageStart > 0 && stageEnd > stageStart, 'renderStage 代码块必须存在');
	assert.match(stageBlock, /showViewElement\(STATE\.activeView\)/, '先取/建当前视图容器');
	assert.equal(/for \(const (view|tab) of/.test(stageBlock), false, 'renderStage 不得遍历所有视图批量物化');
	// 只有一个 instance 分支、一个 settings 分支、其余走单一 renderView 分发
	const branchCalls = (stageBlock.match(/render(?:InstanceWorkspace|SettingsView|View)\(/g) || []).length;
	assert.ok(branchCalls <= 3, 'renderStage 只允许当前视图的分发（≤3 个调用点），实际 ' + branchCalls);

	const tabStart = shell.indexOf('function renderTabPanel');
	const tabEnd = shell.indexOf('function renderTabBody', tabStart);
	const tabBlock = shell.slice(tabStart, tabEnd);
	assert.match(tabBlock, /tabRegistry\.ensure\(tab/, '页签面板走 registry 懒建，首次访问才创建');
	assert.match(tabBlock, /other\.remove\(\)/, '非当前页签脱离 DOM（缓存节点）而不是 hidden 留在文档里');
	assert.match(tabBlock, /if \(!panel\.parentNode\) split\.appendChild\(panel\)/, '切回时把缓存节点挂回');

	// 壳层必须使用 registry + 稳定 data 属性；不允许把六个视图渲染函数串成一排预建
	assert.match(shell, /core\.createViewRegistry\(\)/, '必须使用可断言的 view registry');
	assert.match(shell, /data-v2-view/, '视图容器需要稳定选择器');
	assert.match(shell, /data-v2-tab-panel/, '页签面板需要稳定选择器');
	assert.equal(/renderContentView\([^;]*renderDownloadsView/s.test(shell), false, '不得一次性串联渲染六视图');

	// Inspector 默认折叠：详情节点只在打开时挂载，不随首屏预建（仍保留 id/aria 骨架）
	assert.match(shell, /STATE\.inspectorOpen && selected \? `/, 'Inspector 详情必须按打开状态懒挂载');
	assert.ok(shell.includes('id="v2Inspector"'), 'Inspector 折叠时仍保留稳定外壳');
});

test('R20: 同一视图多次切回不重复创建，页签面板计数不翻倍', () => {
	const reg = core.createViewRegistry();
	const el = { id: 'content', hidden: false };
	const before = reg.size();
	for (let i = 0; i < 3; i++) {
		const entry = reg.markMounted('content', reg.ensure('content', () => el).el);
		assert.equal(entry.el, el, '第 ' + (i + 1) + ' 次切回必须复用同一节点');
	}
	assert.equal(reg.size(), before + 1, '三次切回只留一个 entry');
	assert.equal(reg.mounts('content'), 6, '3 次 ensure + 3 次 markMounted 可观测');
	assert.equal(reg.mountedIds().filter(id => id === 'content').length, 1, 'mounted id 不重复');

	const tabs = core.createViewRegistry();
	const panel = { id: 'mods', hidden: false };
	for (let i = 0; i < 2; i++) {
		const e = tabs.markMounted('mods', tabs.ensure('mods', () => panel).el);
		assert.equal(e.el, panel, '页签面板第二次激活必须复用同一节点');
	}
	assert.equal(tabs.size(), 1);
	// 静态复核：挂载函数只在节点不在 DOM 时 append 一次
	const showStart = shell.indexOf('function showViewElement');
	const showEnd = shell.indexOf('function renderStage', showStart);
	const showBlock = shell.slice(showStart, showEnd);
	assert.match(showBlock, /if \(!el\.parentNode\) stage\.appendChild\(el\)/, '同一节点只在脱离 DOM 时重新挂回，不重复插入');
	assert.equal((showBlock.match(/appendChild\(/g) || []).length, 1, '追加点只允许一处');
});
/* ============================ t26：常驻外壳/浮层回收 ============================ */

test('R21: v2 不再同步加载 i18n.js，雪碧图只保留被引用的 symbol', () => {
	const v2 = read('ui/v2.html');
	assert.equal(v2.includes('js/i18n.js'), false, 'v2 不得再同步加载 153,681 B 的 i18n.js');
	assert.equal(read('ui/index.html').includes('js/i18n.js'), false, 't34 切换 v2 为默认入口后，ui/index.html 同样不得同步加载 i18n.js');
	assert.ok(read('ui/js/i18n.js').length > 100000, 'i18n.js 文件本身不得删除');

	const symbols = [...v2.matchAll(/<symbol[^>]*id="(i-[^"]+)"/g)].map(m => m[1]);
	const refs = [...v2.matchAll(/href="#(i-[^"]+)"/g)].map(m => m[1]);
	const dead = ['i-play', 'i-stop', 'i-folder', 'i-terminal', 'i-more', 'i-chevron-down', 'i-refresh', 'i-trash', 'i-package', 'i-copy'];
	for (const id of dead) {
		assert.equal(symbols.includes(id), false, '零引用 symbol ' + id + ' 必须删除');
	}
	for (const ref of refs) {
		assert.ok(symbols.includes(ref), '静态 <use> 引用必须能找到 symbol: #' + ref);
	}
	assert.equal(symbols.length, 11, '雪碧图仍保留 11 个被引用 symbol');
	// shell 的动态 ico() 走 ui/js/icons.js 的 PATHS，删掉雪碧图同义 symbol 不影响这些图标
	const icons = read('ui/js/icons.js');
	for (const name of ['play', 'square', 'ellipsis', 'trash-2', 'folder', 'file-text', 'download', 'globe', 'plus', 'chevron-right']) {
		assert.ok(icons.includes("'" + name + "':") || icons.includes('"' + name + '":') || icons.includes(name + ':'), '动态图标 ' + name + ' 必须在 icons.js PATHS 中');
	}
});

test('R22: palette/dock popover/status dock 首屏不预置，首次使用才建且缓存复用', () => {
	const v2 = read('ui/v2.html');
	for (const id of ['v2PaletteLayer', 'v2DockPopover', 'v2StatusDock', 'v2Menu']) {
		assert.equal(v2.includes('id="' + id + '"'), false, '首屏 v2.html 不得静态预置 #' + id);
	}
	for (const fn of ['ensurePaletteLayer', 'ensureStatusDock', 'ensureDockPopover', 'ensureMenu']) {
		assert.match(shell, new RegExp('function ' + fn + '\\(\\)'), fn + ' 必须存在');
	}
	assert.match(shell, /if \(lazyOverlays\.menu\) return lazyOverlays\.menu/, 'menu 二次打开复用同一节点');
	assert.match(shell, /if \(lazyOverlays\.palette\) return lazyOverlays\.palette/, 'palette 二次打开复用同一节点');
	assert.match(shell, /if \(lazyOverlays\.statusDock\) return lazyOverlays\.statusDock/, 'status dock 缓存复用');
	assert.match(shell, /if \(lazyOverlays\.dockPopover\) return lazyOverlays\.dockPopover/, 'dock popover 缓存复用');

	const openStart = shell.indexOf('function openPalette');
	const openEnd = shell.indexOf('function closePalette', openStart);
	const openBlock = shell.slice(openStart, openEnd);
	assert.match(openBlock, /const layer = ensurePaletteLayer\(\)/, 'Ctrl+K 首次打开时才建 palette 层');
	assert.ok(openBlock.indexOf('if (STATE.paletteOpen) return') < openBlock.indexOf('ensurePaletteLayer()'), '已打开时不得重复建层');

	const syncStart = shell.indexOf('function syncStatusDock');
	const syncEnd = shell.indexOf('function stopRunningPoll', syncStart);
	const syncBlock = shell.slice(syncStart, syncEnd);
	const runningBranch = syncBlock.indexOf('if (!STATE.running)');
	assert.ok(runningBranch >= 0 && syncBlock.indexOf('ensureStatusDock()') > runningBranch, 'status dock 只在 running 分支创建');
	assert.match(syncBlock, /const popEl = ensureDockPopover\(\)/, 'popover 随 running 懒建（需承载 #v2DockElapsed，保持隐藏）');
	assert.match(syncBlock, /if \(dockBtn\) dockBtn\.hidden = true/, '未运行且未建 dock 时不得创建节点');
});
test('R23: .v2-tabpanel 必须在 .v2-split 的 flex 行布局中（F-B1 回归）', () => {
	const viewsCss = read('ui/v2/v2-views.css');
	const rule = viewsCss.match(/\.v2-tabpanel\s*\{([^}]+)\}/);
	assert.ok(rule, '.v2-tabpanel 缺少 CSS 规则（包装层会被当成普通 block）');
	assert.match(rule[1], /flex:\s*1 1 auto;/, 'tabpanel 必须占满主轴剩余宽度');
	assert.match(rule[1], /min-width:\s*0;/, 'tabpanel 必须允许收缩，防止表格撑破主轴');
	assert.match(rule[1], /min-height:\s*0;/);
	assert.match(rule[1], /display:\s*flex;/, 'tabpanel 必须是 flex 行，才能让 workpane 与 Inspector 并排');
	assert.match(rule[1], /overflow:\s*hidden;/);
	assert.match(shell, /el\.className = 'v2-tabpanel'/, 'shell 必须给页签包装层该 class');
	const scenario = JSON.parse(read('docs/design/v2-2026-12/scenarios/phase1.json'));
	const steps = scenario.scenarios.flatMap(s => s.steps || []);
	const geometry = steps.filter(st => typeof st.eval === 'string' && st.eval.includes('#v2Inspector') && st.eval.includes('.v2-workpane') && st.eval.includes('getBoundingClientRect'));
	assert.ok(geometry.length >= 2, 'phase1 深/浅两套都要有 Inspector 并排的真实几何断言');
	assert.ok(geometry.every(st => st.eval.includes('insp.left >= pane.right - 2') && st.eval.includes('panel.width - (split.width - insp.width)')), '几何断言必须同时校验并排与宽度等式');
});
test('R25: 截图预览层必须留在 #v2Stage 内，禁止 O1 body 搬移', () => {
	const start = shell.indexOf('function renderScreenshotsTab');
	const end = shell.indexOf('function renderInstanceSettingsTab', start);
	assert.ok(start >= 0 && end > start, 'renderScreenshotsTab 代码块必须存在');
	const block = shell.slice(start, end);

	assert.equal(block.includes('document.body.appendChild'), false, '禁止把截图层 append 到 document.body（O1 残留）');
	assert.equal(block.includes('document.body.querySelectorAll'), false, '禁止 body 级旧层清理 hack');
	assert.equal(/:scope > #v2ShotLayer/.test(shell), false, '不得依赖 body 顶层 #v2ShotLayer 选择器');
	assert.equal((block.match(/appendChild\(/g) || []).length, 0, '预览层必须随页签面板留在 #v2Stage，不得二次搬移');
	assert.ok(block.includes("id=\"v2ShotLayer\""), '预览层仍必须由 renderScreenshotsTab 生成');

	// 运行时断言：打开预览后层必须是 #v2Stage 后代且父节点不是 body
	const scenario = JSON.parse(read('docs/design/v2-2026-12/scenarios/phase1.json'));
	const steps = scenario.scenarios.flatMap(s => s.steps || []);
	const guard = steps.filter(st => typeof st.eval === 'string' && st.eval.includes('#v2ShotLayer') && st.eval.includes('#v2Stage'));
	assert.ok(guard.length >= 1, 'phase1 必须有运行时断言：预览层在 #v2Stage 内');
	assert.equal(steps.some(st => st.assertHidden === '#v2ShotLayer'), true, 'phase1 必须保留 assertHidden #v2ShotLayer');
});
test('PREFLIGHT-1: 预检拦截时启动按钮禁用并展示中文原因', () => {
	const start = shell.indexOf('function renderInstanceWorkspace');
	const end = shell.indexOf('function renderTabPanel', start);
	assert.ok(start >= 0 && end > start, 'renderInstanceWorkspace 代码块必须存在');
	const block = shell.slice(start, end);
	assert.match(block, /const launchBlocked = !!\(preflight && !preflight\.ok\)/, '必须由预检结果决定启动拦截');
	assert.match(block, /id="v2BtnLaunch"[^>]*\$\{launchBlocked \? 'disabled' : ''\}/, '拦截时启动按钮必须 disabled');
	assert.match(block, /firstPreflightError \? `<p class="v2-field-error v2-preflight-note" role="alert">/, '必须展示可读中文错误');
	assert.match(block, /javaInfo && javaInfo\.actualMajor/, 'Java 版本必须来自预检/实际将用版本');
	assert.match(block, /title="\$\{esc\(javaPath\)\}"/, 'Java 路径必须出现在实例页标题');
});

test('PREFLIGHT-2: 修复按钮带进度，启动路径先调用 prelaunchCheck，override 可保存', () => {
	const start = shell.indexOf('async function repairGameAssets');
	const end = shell.indexOf('async function toggleLaunch', start);
	assert.ok(start >= 0 && end > start, 'repairGameAssets 代码块必须存在');
	const block = shell.slice(start, end);
	assert.match(block, /\/api\/instances\/' \+ encodeURIComponent\(inst\.id\) \+ '\/repair-assets'/, '必须走 repair-assets POST');
	assert.match(block, /repair-assets\?taskId=/, '必须轮询 repair-assets 进度');
	assert.match(block, /completed[\s\S]*total[\s\S]*failed/, '进度必须包含 completed/total/failed');
	assert.match(block, /status\.done/, '必须等待任务完成');
	assert.match(shell, /sgJson\('\/api\/instances\/' \+ encodeURIComponent\(inst\.id\) \+ '\/prelaunch-check'\)/, '启动前必须调用预检并保留完整 java/assets 字段');
	assert.match(shell, /allowLaunchWithMissingAssets/, '实例设置必须可保存“缺少资源仍要启动”');
	assert.match(shell, /repair && repair\.running \? 'disabled'/, '修复进行中按钮禁用');
});

/* ===========================================================================================
 * t59 · 最近动态 = 真实历史 + 退出后四处同源刷新（Issue #7 #12/#13）
 * 这组断言要能抓住旧行为：① 拿「当前选中实例」冒充上次游玩；② 退出后只刷一处（renderStage）。
 * =========================================================================================== */

test('t59 · 最近动态：从未启动过的实例 hasHistory=false，不产生任何伪记录', () => {
	const now = Date.parse('2026-12-23T10:00:00+08:00');
	const hist = core.instanceHistory({ id: 'a', name: 'A', totalPlaySeconds: 0, lastPlayedTs: 0 }, [], now);
	assert.equal(hist.hasHistory, false, '没启动过就不该有历史');
	assert.deepEqual(hist.recent, [], '不得凭空造出会话行');
	assert.equal(hist.totalSeconds, 0);
	assert.equal(hist.weekSeconds, 0);
	assert.equal(hist.lastPlayedTs, 0, '上次游玩只能是后端真值，不能拿当前时间冒充');
});

test('t59 · 最近动态：只统计本实例的会话，本周从周一 00:00 起算', () => {
	const now = Date.parse('2026-12-23T10:00:00+08:00'); // 周三
	const sessions = [
		{ instanceId: 'a', instanceName: 'A', startedAt: '2026-12-22T20:00:00+08:00', endedAt: '2026-12-22T21:00:00+08:00' },
		{ instanceId: 'b', instanceName: 'B', startedAt: '2026-12-20T09:00:00+08:00', endedAt: '2026-12-20T12:00:00+08:00' },
		{ instanceId: 'a', instanceName: 'A', startedAt: '2026-12-20T20:00:00+08:00', endedAt: '2026-12-20T20:30:00+08:00' },
	];
	const a = core.instanceHistory({ id: 'a', totalPlaySeconds: 5400 }, sessions, now);
	assert.equal(a.sessionCount, 2, 'B 的会话不能算到 A 头上');
	assert.deepEqual(a.recent.map(x => x.instanceId), ['a', 'a']);
	assert.equal(a.weekSeconds, 3600, '本周只算周一之后的 1 小时');
	const b = core.instanceHistory({ id: 'b' }, sessions, now);
	assert.equal(b.weekSeconds, 0, '12-20 是上一周，不能算进本周');
	assert.equal(b.sessionCount, 1);
});

test('t59 · 最近动态：切换选中实例不会把历史替换成镜像（各实例各自的历史）', () => {
	const now = Date.parse('2026-12-23T10:00:00+08:00');
	const sessions = [
		{ instanceId: 'a', startedAt: '2026-12-22T20:00:00+08:00', endedAt: '2026-12-22T21:00:00+08:00' },
		{ instanceId: 'b', startedAt: '2026-12-21T20:00:00+08:00', endedAt: '2026-12-21T20:10:00+08:00' },
	];
	const a = core.instanceHistory({ id: 'a', totalPlaySeconds: 3600, lastPlayedTs: '2026-12-22T21:00:00+08:00' }, sessions, now);
	const b = core.instanceHistory({ id: 'b', totalPlaySeconds: 600, lastPlayedTs: '2026-12-21T20:10:00+08:00' }, sessions, now);
	assert.notEqual(a.totalSeconds, b.totalSeconds, '两个实例的累计时长必须来自各自后端字段');
	assert.notEqual(a.lastPlayedTs, b.lastPlayedTs);
	assert.equal(a.recent[0].instanceId, 'a');
	assert.equal(b.recent[0].instanceId, 'b');
	assert.notEqual(a.recent[0].seconds, b.recent[0].seconds, '历史行不能是同一份镜像');
});

test('t59 · 实例页最近动态来自会话记录 + 空态，而不是「上次游玩 · 当前选中实例」', () => {
	assert.ok(shell.includes('core.instanceHistory('), '最近动态必须由 core.instanceHistory 计算（会话记录同源）');
	assert.ok(shell.includes('data-recent-total') && shell.includes('data-recent-last') && shell.includes('data-recent-week'),
		'三个数值面（累计游玩 / 上次游玩 / 本周）都要有稳定选择器');
	assert.ok(shell.includes('data-recent-empty'), '未启动过要有空态');
	assert.ok(shell.includes('data-recent-status'), '顶部状态位要有可断言的标记');
	assert.equal(/上次游玩[^\n]{0,12}当前选中实例/.test(shell), false, '不得再出现「上次游玩 · 当前选中实例」镜像文案');
});

test('t59 · 退出后四处同源刷新：自然退出与手动结束都走 refreshPlaySurfaces', () => {
	const calls = shell.match(/await refreshPlaySurfaces\(\);/g) || [];
	assert.equal(calls.length, 2, '轮询发现退出 + 手动结束两条路径都要刷新（只有一处=旧行为的「只刷一处」）');
	assert.ok(shell.includes('async function refreshPlaySurfaces()'), '统一刷新函数存在');
	const idx = shell.indexOf('async function refreshPlaySurfaces()');
	const body = shell.slice(idx, shell.indexOf('\n\t}\n', idx) + 4);
	assert.ok(body.includes('refreshInstanceFromBackend('), '要刷新实例的累计时长/上次启动');
	assert.ok(body.includes('getStats('), '要刷新统计会话（本周游玩与最近动态同源）');
	assert.ok(body.includes('syncStatusDock()') && body.includes('renderStage()'), '顶部状态与页面要跟着重绘');
	assert.ok(body.includes('renderSidebarInstances()'), '侧栏实例行的上次游玩也要跟着刷新');
});
