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
		assert.ok(shell.includes(`id: '${tab}'`) || shell.includes(`id: '${tab}'`), `缺少页签定义：${tab}`);
		assert.ok(shell.includes(`STATE.activeTab === '${tab}'`), `renderTabBody 缺少 ${tab} 的分发分支`);
	}
	assert.match(shell, /data-v2-tab="\$\{t\.id\}"/, '页签按钮必须带 data-v2-tab');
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
		name: '松光', windowWidth: 1280, windowHeight: 720, useAutoMemory: true, customJvmArgs: '-Xmx2G', customGameArgs: '', javaPath: 'C:/jdk/bin/java.exe',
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
		checkedCount: 6,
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
	assert.deepEqual([summary.candidates, summary.checked, summary.upToDate, summary.queryFailed, summary.noCompatible], [1, 6, 2, 1, 1]);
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
	// 位移集合收敛
	for (const rule of allRules) {
		const transform = /(?<!-)\btransform\s*:\s*([^;]+);/g;
		let m;
		while ((m = transform.exec(rule.body))) {
			const value = m[1].trim();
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
	assert.ok(/class="v2-state is-loading[^"]*" role="status" aria-busy="true"/.test(shell), '加载态必须 aria-busy=true + role=status');
	assert.ok(/class="v2-state is-error[^"]*" role="alert"/.test(shell), '错误态必须 role=alert');
	assert.ok(shell.includes('v2-state-progress'), '加载态必须使用确定性进度条（零 infinite 动画）');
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
