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
