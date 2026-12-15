'use strict';
/*
 * ui-visual-contract.test.cjs —— 全站视觉契约可执行守卫（verify-ui SKILL / T-78）
 * ---------------------------------------------------------------------------
 * 把「看起来变了」固化为可机械判定的断言，防止后续改动静默回退：
 *   1. backdrop-filter 总处数 ≤ 6；:root 外零字面 #hex；
 *   2. 字号仅允许 11/12/13/14/16/20/28/34px；字重仅允许 400/600/700；
 *   3. 灵动岛收起高 36px、展开宽 384px、圆角 var(--r-island)；
 *      运行态展开面板内「结束进程」是唯一危险色按钮；
 *   4. :focus-visible 规则存在、按压 scale(.985) 存在、prefers-reduced-motion 下动画 none；
 *   5. icons.js 默认 strokeWidth = 1.6、无第二套图标库或外联图标/字体 CDN；
 *   6. 设置子导航具备稳定 data-sub 选择器并与 feature-map 对齐。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { liveLauncher } = require('./helpers/live-launcher.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const UI_DIR = path.join(ROOT, 'ui');
const CSS_DIR = path.join(UI_DIR, 'css');
const JS_DIR = path.join(UI_DIR, 'js');
const CSS_FILES = ['figma.css', 'pineglow.css', 'redesign.css', 'visual-overlay.css'];

const VISUAL_OVERLAY = fs.readFileSync(path.join(CSS_DIR, 'visual-overlay.css'), 'utf8');
const REDESIGN = fs.readFileSync(path.join(CSS_DIR, 'redesign.css'), 'utf8');
const ISLAND_JS = fs.readFileSync(path.join(JS_DIR, 'dynamic-island.js'), 'utf8');
const SETTINGS_JS = fs.readFileSync(path.join(JS_DIR, 'settings.js'), 'utf8');
const FEATURE_MAP = fs.readFileSync(path.join(ROOT, 'docs', 'feature-map.md'), 'utf8');

function stripComments(css) {
	return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('VC-1: backdrop-filter 总处数 ≤ 6，且四层 CSS 在 :root 外零字面 #hex', () => {
	let backdropCount = 0;
	const hexViolations = [];

	for (const file of CSS_FILES) {
		const clean = stripComments(fs.readFileSync(path.join(CSS_DIR, file), 'utf8'));
		const noRoot = clean.replace(/:root\s*\{[\s\S]*?\}/g, '');
		backdropCount += (clean.match(/(?<![-\w])backdrop-filter\s*:/g) || []).length;
		const hexes = noRoot.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
		if (hexes.length) hexViolations.push(`${file}: ${hexes.slice(0, 5).join(', ')}`);
	}

	assert.ok(backdropCount <= 6, `backdrop-filter 总处数为 ${backdropCount}（含 @supports），必须 ≤ 6`);
	assert.deepEqual(hexViolations, [], '禁止在 :root 外使用字面 #hex 色值');
});

test('VC-2: 字号严格收口于 11/12/13/14/16/20/28/34px，字重严格收口于 400/600/700', () => {
	const sizes = new Set();
	const weights = new Set();

	for (const file of CSS_FILES) {
		const clean = stripComments(fs.readFileSync(path.join(CSS_DIR, file), 'utf8'));
		for (const m of clean.matchAll(/font-size\s*:\s*([\d.]+px)/g)) sizes.add(m[1]);
		for (const m of clean.matchAll(/font-weight\s*:\s*(\d+)/g)) weights.add(m[1]);
	}

	assert.deepEqual(
		[...sizes].sort((a, b) => parseFloat(a) - parseFloat(b)),
		['11px', '12px', '13px', '14px', '16px', '20px', '28px', '34px'],
		'字号必须严格属于 11/12/13/14/16/20/28/34px'
	);
	assert.deepEqual(
		[...weights].sort((a, b) => Number(a) - Number(b)),
		['400', '600', '700'],
		'字重必须严格属于 400/600/700'
	);
});

test('VC-3: 灵动岛收起高 36px、展开宽 384px、圆角 var(--r-island)，且运行态仅「结束进程」为危险色按钮', () => {
	assert.match(VISUAL_OVERLAY, /\.pg-island-pill\s*\{[\s\S]*?height:\s*36px;/, '灵动岛收起胶囊高度必须为 36px');
	assert.match(VISUAL_OVERLAY, /\.pg-island\.is-expanded\s*\{[\s\S]*?width:\s*384px;[\s\S]*?border-radius:\s*var\(--r-island\);/, '灵动岛展开态必须为宽 384px 且圆角 var(--r-island)');
	assert.match(REDESIGN, /--r-island:\s*22px;/, 'redesign.css :root 必须登记 --r-island: 22px');

	// 运行态面板内渲染的按钮，仅 stop-game（结束进程）允许使用 danger 类
	const island = require(path.join(JS_DIR, 'dynamic-island.js'));
	const view = island.core.renderItemView({
		id: 'slot:game',
		kind: 'game',
		priority: 300,
		data: { phase: 'running', instanceId: 'i1', instanceName: 'TestPack', subtitle: '1.21.1 · Fabric', pid: 1234, memoryMb: 2048, fps: 144, startedAt: 1000 },
	}, 1, 61000);

	const buttons = [...view.panelHtml.matchAll(/<button\b[^>]*>/g)].map(m => m[0]);
	assert.equal(buttons.length, 3, '游戏运行态展开面板应包含 3 个动作按钮（打开日志/打开目录/结束进程）');
	const dangerButtons = buttons.filter(b => /\bdanger\b/.test(b));
	assert.equal(dangerButtons.length, 1, '运行态展开面板只允许 1 个危险色按钮');
	assert.match(dangerButtons[0], /data-island-action="stop-game"/, '唯一危险色按钮必须是「结束进程」(stop-game)');
});

test('VC-4: :focus-visible 规则存在、按压 scale(0.985) 存在、prefers-reduced-motion 下动画 none', () => {
	assert.match(VISUAL_OVERLAY, /:focus-visible\s*\{[\s\S]*?outline:\s*2px solid var\(--accent\)/, '必须存在统一的 :focus-visible 焦点环规则');
	assert.match(VISUAL_OVERLAY, /transform:\s*scale\(0?\.985\)/, '必须存在按压 scale(.985) 反馈');
	assert.match(VISUAL_OVERLAY, /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?animation:\s*none\s*!important;[\s\S]*?transition:\s*none\s*!important;/, 'prefers-reduced-motion: reduce 必须显式将动效置为 none');
	assert.doesNotMatch(ISLAND_JS, /<svg\b/i, 'dynamic-island.js 禁止裸 <svg>');
});

test('VC-5: icons.js 默认 strokeWidth = 1.6，且无第二套图标库或外联图标/字体 CDN', () => {
	const icons = require(path.join(JS_DIR, 'icons.js'));
	assert.match(icons.svg('box'), /stroke-width="1\.6"/, 'icons.js 默认线宽必须为 1.6');

	const FORBIDDEN_RE = /\b(heroicons|phosphor-icons|fontawesome|font-awesome|remixicon|tabler-icons|feather-icons|material-icons|material-symbols|iconify)\b|cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com|fonts\.googleapis\.com|lucide(?:\.min)?\.js/i;
	const files = [
		path.join(UI_DIR, 'index.html'),
		...CSS_FILES.map(f => path.join(CSS_DIR, f)),
		...fs.readdirSync(JS_DIR).filter(f => f.endsWith('.js')).map(f => path.join(JS_DIR, f)),
	];
	for (const full of files) {
		const content = stripComments(fs.readFileSync(full, 'utf8'));
		assert.doesNotMatch(content, FORBIDDEN_RE, `${path.relative(ROOT, full)} 不得引入第二套图标库或外联 CDN`);
	}
});

test('VC-6: 设置子导航具备稳定 data-sub 选择器并与 docs/feature-map.md 一致', () => {
	const subs = ['appearance', 'java', 'download', 'account', 'ai', 'update', 'storage', 'logs', 'advanced'];
	for (const sub of subs) {
		assert.match(SETTINGS_JS, new RegExp(`data-sub="${sub}"`), `settings.js 子导航缺少 data-sub="${sub}"`);
		assert.match(FEATURE_MAP, new RegExp(`\\[data-sub="${sub}"\\]`), `docs/feature-map.md 缺少 [data-sub="${sub}"] 登记`);
	}
	assert.doesNotMatch(FEATURE_MAP, /#toggleIsland\b/, 'feature-map.md 不得保留错误的旧选择器 #toggleIsland');
	assert.match(FEATURE_MAP, /#toggleDynamicIsland\b/, 'feature-map.md 必须登记真实开关选择器 #toggleDynamicIsland');
});

test('VC-7: Hero 悬浮卡时间人类化不重复动词（无「X 天前游玩」），且灵动岛空闲态无占位文案', () => {
	const apiJs = fs.readFileSync(path.join(JS_DIR, 'api.js'), 'utf8');
	const apiMockJs = fs.readFileSync(path.join(JS_DIR, 'api-mock.js'), 'utf8');
	assert.doesNotMatch(apiJs, /(今天|昨天|天前|周前|个月前)游玩/, 'api.js fmtLastPlayed 不得拼接重复动词「游玩」');
	assert.doesNotMatch(apiMockJs, /(今天|昨天|天前|周前|个月前)游玩/, 'api-mock.js 示例数据不得包含重复动词「游玩」');
	assert.match(apiJs, /'刚刚'/, 'api.js 相对时间应覆盖「刚刚」');
	assert.match(apiJs, /'昨天'/, 'api.js 相对时间应覆盖「昨天」');

	const island = require(path.join(JS_DIR, 'dynamic-island.js'));
	const idleView = island.core.renderItemView(null, 0, Date.now());
	assert.equal(idleView.kind, 'idle');
	assert.doesNotMatch(idleView.pillHtml, /pg-island-label|状态空闲|Idle/, '灵动岛空闲态不得渲染占位文字');
});

test('VC-8: T-80 Hover 悬浮位移统一为 -1px，四层 CSS 零 translateY(-2px)', () => {
	const violations = [];
	for (const file of CSS_FILES) {
		const clean = stripComments(fs.readFileSync(path.join(CSS_DIR, file), 'utf8'));
		if (/translateY\(\s*-2px\s*\)/.test(clean)) violations.push(file);
	}
	assert.deepEqual(violations, [], '四层 CSS 均不得残留 translateY(-2px) 悬浮位移');
	assert.match(VISUAL_OVERLAY, /\.mod-card:hover\s*\{[\s\S]*?transform:\s*translateY\(-1px\);/);
	assert.match(VISUAL_OVERLAY, /\.news-full-card:hover\s*\{[\s\S]*?transform:\s*translateY\(-1px\);/);
});

test('VC-9: T-80 prefers-reduced-motion 使用 none，四层 CSS 零 0.01ms 瞬跳残留', () => {
	const violations = [];
	for (const file of CSS_FILES) {
		const clean = stripComments(fs.readFileSync(path.join(CSS_DIR, file), 'utf8'));
		if (/0?\.01ms/.test(clean)) violations.push(file);
	}
	assert.deepEqual(violations, [], '四层 CSS 在 prefers-reduced-motion 下不得使用 0.01ms 瞬跳');
	assert.match(
		VISUAL_OVERLAY,
		/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\*,\s*\*::before,\s*\*::after\s*\{[\s\S]*?animation:\s*none\s*!important;[\s\S]*?transition:\s*none\s*!important;/,
		'visual-overlay.css 必须在 prefers-reduced-motion 的通配规则中将 animation/transition 置为 none !important'
	);
});

test('VC-10: T-80 主题联动派生：--moon-gold、count/instances sparkline、--glass-*-base 均走 color-mix()', () => {
	assert.match(
		VISUAL_OVERLAY,
		/--moon-gold:\s*color-mix\([^;]*var\(--accent\)[^;]*\);/,
		'--moon-gold 必须由 color-mix() 结合 var(--accent) 派生'
	);
	assert.match(
		VISUAL_OVERLAY,
		/\.pg-stat-spark\[data-spark="count"\]\s*\{[\s\S]*?color-mix\([^;]*var\(--accent\)[^;]*\)/,
		'count sparkline 必须由 color-mix() 含 var(--accent) 派生'
	);
	assert.match(
		VISUAL_OVERLAY,
		/\.pg-stat-spark\[data-spark="instances"\]\s*\{[\s\S]*?color-mix\([^;]*var\(--accent\)[^;]*\)/,
		'instances sparkline 必须由 color-mix() 含 var(--accent) 派生'
	);
	for (const [label, css] of [['visual-overlay.css', VISUAL_OVERLAY], ['redesign.css', REDESIGN]]) {
		assert.match(css, /--glass-subtle-base:\s*color-mix\([^;]*var\(--(?:bg|surface)\)[^;]*\);/, `${label} --glass-subtle-base 必须随主题 --bg/--surface 派生`);
		assert.match(css, /--glass-standard-base:\s*color-mix\([^;]*var\(--(?:bg|surface)\)[^;]*\);/, `${label} --glass-standard-base 必须随主题 --bg/--surface 派生`);
		assert.match(css, /--glass-elevated-base:\s*color-mix\([^;]*var\(--(?:bg|surface)\)[^;]*\);/, `${label} --glass-elevated-base 必须随主题 --bg/--surface 派生`);
	}
});

test('VC-11: T-80 玻璃质感开关（html[data-glass="off"] 无 blur + 实色）与 @supports 回退顺序在 .modal 背景之后', async () => {
	// 1. 静态规则与层叠顺序断言
	assert.match(
		VISUAL_OVERLAY,
		/html\[data-glass="off"\][\s\S]*?backdrop-filter:\s*none;/,
		'html[data-glass="off"] 必须将 backdrop-filter 置为 none'
	);
	assert.match(
		VISUAL_OVERLAY,
		/html\[data-glass="off"\][\s\S]*?background:\s*var\(--surface\);[\s\S]*?background-image:\s*none;/,
		'html[data-glass="off"] 必须回退实色 var(--surface) 并清除 background-image'
	);
	assert.match(
		VISUAL_OVERLAY,
		/@supports not \(backdrop-filter: blur\(1px\)\)\s*\{[\s\S]*?\.modal,[\s\S]*?\.modal-box,[\s\S]*?background:\s*var\(--surface\);[\s\S]*?background-image:\s*none;/,
		'@supports not 回退必须包含 .modal/.modal-box 且清除 background-image'
	);

	const modalGradIdx = VISUAL_OVERLAY.indexOf('.modal,\n.modal-box {\n  border: 1px solid transparent;\n  background-image:');
	const modalGradIdxCrlf = VISUAL_OVERLAY.indexOf('.modal,\r\n.modal-box {\r\n  border: 1px solid transparent;\r\n  background-image:');
	const modalBgIdx = Math.max(modalGradIdx, modalGradIdxCrlf);
	const glassOffIdx = VISUAL_OVERLAY.indexOf('html[data-glass="off"] .pg-topbar');
	const supportsIdx = VISUAL_OVERLAY.indexOf('@supports not (backdrop-filter: blur(1px))');
	assert.ok(modalBgIdx > 0, '必须定位到 .modal, .modal-box 的渐变 background-image 声明');
	assert.ok(glassOffIdx > modalBgIdx, 'html[data-glass="off"] 回退规则必须位于 .modal/.modal-box 渐变声明之后');
	assert.ok(supportsIdx > modalBgIdx, '@supports not 回退规则必须位于 .modal/.modal-box 渐变声明之后');

	// 2. 设置页入口、i18n 与 feature-map 登记
	const i18nJs = fs.readFileSync(path.join(JS_DIR, 'i18n.js'), 'utf8');
	assert.match(i18nJs, /'set\.glassName':\s*'玻璃质感'/);
	assert.match(i18nJs, /'set\.glassName':\s*'Glass Material'/);
	assert.match(FEATURE_MAP, /#toggleGlass\b/, 'docs/feature-map.md 必须登记 #toggleGlass');

	// 3. 实时开关与 localStorage 持久化（含冷启恢复）
	const app = liveLauncher();
	const store = new Map();
	app.ctx.localStorage = {
		getItem(k) { return store.has(k) ? store.get(k) : null; },
		setItem(k, v) { store.set(k, String(v)); },
	};
	assert.equal(app.document.documentElement.getAttribute('data-glass'), 'on', '默认应开启玻璃质感 data-glass="on"');
	await app.go('settings');
	const toggle = app.get('toggleGlass');
	assert.ok(toggle, '设置 → 外观必须渲染 #toggleGlass 开关');
	assert.equal(toggle.getAttribute('aria-checked'), 'true');

	await app.click(toggle);
	assert.equal(toggle.getAttribute('aria-checked'), 'false');
	assert.equal(app.document.documentElement.getAttribute('data-glass'), 'off', '关闭后必须设置 html[data-glass="off"]');
	assert.equal(store.get('pineglow.glass.enabled'), '0', '关闭状态必须持久化到 localStorage');

	assert.equal(app.ctx.SG.glass.apply(), false, '冷启 apply() 必须读回持久化关闭态');
	assert.equal(app.document.documentElement.getAttribute('data-glass'), 'off');

	await app.click(toggle);
	assert.equal(toggle.getAttribute('aria-checked'), 'true');
	assert.equal(app.document.documentElement.getAttribute('data-glass'), 'on', '重新开启后必须恢复 html[data-glass="on"]');
	assert.equal(store.get('pineglow.glass.enabled'), '1', '开启状态必须持久化到 localStorage');
});

test('VC-12: T-80 主按钮文字色按 WCAG 对比度派生（浅 accent #B07CFF 取深色 ink，对比度 ≥ 4.5）', () => {
	const themeCore = require(path.join(JS_DIR, 'theme-studio.js'));

	const purpleTokens = themeCore.derivePreviewTokens({ accent: '#B07CFF' });
	assert.equal(purpleTokens['--ink'], '#061510', '浅紫 #B07CFF 必须派生深色 --ink，禁止落到低对比白字');
	assert.equal(purpleTokens['--ink-on-green'], '#061510');
	assert.ok(
		themeCore.contrastRatio('#B07CFF', purpleTokens['--ink']) >= 4.5,
		`#B07CFF 与 ${purpleTokens['--ink']} 对比度必须 ≥ 4.5`
	);

	const deepBlueTokens = themeCore.derivePreviewTokens({ accent: '#2563EB' });
	assert.equal(deepBlueTokens['--ink'], '#f5faf7', '深蓝 #2563EB 必须派生浅色 --ink');
	assert.ok(
		themeCore.contrastRatio('#2563EB', deepBlueTokens['--ink']) >= 4.5,
		`#2563EB 与 ${deepBlueTokens['--ink']} 对比度必须 ≥ 4.5`
	);

	// 即使后端旧逻辑下发了低对比白字 --ink，前端 buildOverrideCss 也必须自动矫正
	const patchedCss = themeCore.buildOverrideCss({
		'--accent': '#B07CFF',
		'--ink': '#f5faf7',
		'--ink-on-green': '#f5faf7',
	});
	assert.match(patchedCss, /--ink:\s*#061510;/, 'buildOverrideCss 必须矫正 #B07CFF 的低对比白字 --ink');
	assert.match(patchedCss, /--ink-on-green:\s*#061510;/, 'buildOverrideCss 必须矫正 #B07CFF 的低对比白字 --ink-on-green');
});

test('VC-13: T-93 实例菜单具备稳定 data-* 选择器与测试钩子，feature-map 注明新闻/下载 mock 口径', async () => {
	const app = liveLauncher();
	await app.go('home');

	// 1) 通过测试钩子 openInstanceMenuById 打开并校验稳定 data 属性
	const panel = app.T.openInstanceMenuById();
	assert.ok(panel, 'SG.__test__.openInstanceMenuById 必须打开并返回菜单面板');
	const layer = app.get('instMenuLayer');
	assert.equal(layer.dataset.menuOpen, 'true');
	assert.equal(layer.dataset.menuKind, 'instance');
	assert.ok(layer.dataset.menuInst, '菜单浮层必须标注当前实例 data-menu-inst');
	assert.match(layer.innerHTML, /data-menu-kind="instance"/);
	for (const act of ['settings', 'mods', 'packs', 'screenshots', 'logs', 'delete']) {
		assert.match(layer.innerHTML, new RegExp(`data-menu-action="${act}"`), `实例菜单缺少 data-menu-action="${act}"`);
	}

	assert.equal(app.T.closeMenuPanel(), true);
	assert.equal(layer.dataset.menuOpen, undefined, '关闭菜单后必须清除 data-menu-open');

	// 2) 通过首页触发器 #btnHomeInstances 点击打开（不因冒泡自关）
	await app.click(app.get('btnHomeInstances'));
	assert.equal(layer.dataset.menuOpen, 'true', '点击 #btnHomeInstances 必须稳定保持菜单开启');
	app.T.closeMenuPanel();

	// 3) docs/feature-map.md 同步登记稳定选择器、测试钩子与新闻/下载 mock 口径
	assert.match(FEATURE_MAP, /data-menu-open="true"/);
	assert.match(FEATURE_MAP, /data-menu-kind="instance"/);
	assert.match(FEATURE_MAP, /data-menu-action=/);
	assert.match(FEATURE_MAP, /openInstanceMenuById/);
	assert.match(FEATURE_MAP, /新闻（`news`）[\s\S]*?Mock/);
	assert.match(FEATURE_MAP, /下载与加载器清单（`downloads`）[\s\S]*?Mock/);
});
