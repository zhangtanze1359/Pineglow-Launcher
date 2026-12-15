'use strict';
/*
 * v15-components-states.test.cjs —— T-11 / #11 共享组件与通用状态硬断言
 * ---------------------------------------------------------------------------
 * 覆盖：
 *   CS-01 共享组件类齐备（按钮/表单/卡片/列表/标签/键帽/状态/骨架）且只用 token（四层 CSS 零字面 hex）
 *   CS-02 按钮层级：主按钮 .btn-pri/.btn-launch 共用填充主样式，其它变体非填充；disabled/active 规则齐全
 *   CS-03 状态组件 CSS：.pg-state + data-state(loading/empty/error)、旧状态类别名、骨架沿用 news-shimmer 与 reduced-motion
 *   CS-04 SG.ui.state 行为：kind/role/aria/icon/转义/自定义 attrs/无 empty 冒充 loading
 *   CS-05 SG.ui.skeleton 行为：条数钳制/加载语义/标签转义
 *   CS-06 现有页面的状态模板接入 data-state，同时保留全部旧 data-* 与 class 钩子
 *   CS-07 稳定选择器契约：feature-map 既有选择器未删改，新增共享选择器/状态钩子已登记
 *   CS-08 共享浮层（Toast/Modal/Drawer）继续使用 v1.5 token 与玻璃回退，不新增 backdrop 声明
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const UI = path.join(ROOT, 'ui');
const CSS_DIR = path.join(UI, 'css');
const JS_DIR = path.join(UI, 'js');
const CSS_FILES = ['figma.css', 'pineglow.css', 'redesign.css', 'visual-overlay.css'];
const readCss = (f) => fs.readFileSync(path.join(CSS_DIR, f), 'utf8').replace(/\r\n/g, '\n');
const ALL_CSS = CSS_FILES.map(readCss).join('\n');
const FEATURE_MAP = fs.readFileSync(path.join(ROOT, 'docs', 'feature-map.md'), 'utf8');
const stripCssComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

function cssBlockAfter(selector, source = ALL_CSS) {
	const idx = source.indexOf(selector);
	assert.ok(idx >= 0, `找不到 CSS 选择器：${selector}`);
	const open = source.indexOf('{', idx);
	const end = source.indexOf('}', open);
	assert.ok(open >= 0 && end > open, `选择器 ${selector} 缺少规则块`);
	return source.slice(open + 1, end);
}

/* ==================== CS-01 共享组件类齐备 + token 纪律 ==================== */
test('CS-01 共享组件类齐备，四层 CSS :root 外零字面 hex', () => {
	const required = [
		'.btn-launch', '.btn-pri', '.btn-sec', '.btn-tint', '.btn-ghost', '.btn-danger-ghost', '.icon-btn',
		'.pg-input', '.pg-select', '.pg-textarea',
		'.pg-card', '.pg-panel', '.set-row', '.ver-row', '.pg-list-row',
		'.pg-chip', '.meta-pill', '.kbd',
		'.pg-state', '.pg-state[data-state="empty"]', '.pg-state[data-state="error"]', '.pg-state-ico',
		'.pg-state-body', '.pg-state-title', '.pg-state-desc', '.pg-state-actions',
		'.pg-skeleton', '.pg-skeleton-card',
	];
	for (const sel of required) assert.ok(ALL_CSS.includes(sel), `共享组件 CSS 缺少选择器/类：${sel}`);

	for (const f of CSS_FILES) {
		const clean = stripCssComments(readCss(f));
		const noRoot = clean.replace(/:root\s*\{[\s\S]*?\}/g, '');
		const hexes = noRoot.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
		assert.deepEqual(hexes, [], `${f} 在 :root 外出现字面色值：${hexes.slice(0, 5).join(', ')}`);
	}
	for (const sel of ['.btn-pri', '.btn-sec', '.btn-ghost', '.btn-danger-ghost', '.icon-btn', '.pg-input', '.pg-card', '.set-row', '.pg-chip', '.pg-state']) {
		const block = cssBlockAfter(sel, readCss('visual-overlay.css') + '\n' + readCss('redesign.css'));
		assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b/, `${sel} 规则内不得含字面 hex`);
	}
});

/* ==================== CS-02 按钮层级 ==================== */
test('CS-02 按钮层级：主按钮填充、其余变体非填充、disabled/active 契约', () => {
	const vo = readCss('visual-overlay.css');
	// 主按钮共享同一填充主样式（同一规则含 .btn-pri 与 gradient accent，ink 字）
	const primaryIdx = vo.indexOf('.modal-btn.primary,\n.btn-pri,');
	assert.ok(primaryIdx >= 0, '.btn-pri 必须与 .modal-btn.primary 共用主按钮规则');
	const primaryBlock = vo.slice(primaryIdx, vo.indexOf('}', primaryIdx));
	assert.match(primaryBlock, /linear-gradient\([^;]*var\(--accent-hover\)[^;]*var\(--accent\)/);
	assert.match(primaryBlock, /color:\s*var\(--ink\)/);
	assert.match(primaryBlock, /font-weight:\s*700/);

	// .btn-launch 与首页主启动按钮共用 Hero 主按钮规则（44px 高、accent 渐变、ink 字）
	assert.ok(vo.includes('#view-home #btnPlay.play-btn,\n.btn-launch {'), '.btn-launch 必须共享主启动按钮样式');
	const launchBlock = cssBlockAfter('#view-home #btnPlay.play-btn,\n.btn-launch {', vo);
	assert.match(launchBlock, /height:\s*44px/);
	assert.match(launchBlock, /color:\s*var\(--ink\)/);
	assert.match(launchBlock, /linear-gradient\([^;]*var\(--accent-hover\)/);
	// 按压缩放
	assert.match(vo, /\.btn-launch:active:not\(:disabled\)\s*\{\s*transform:\s*translateY\(0\) scale\(0\.985\)/);
	assert.match(vo, /\.btn-pri:active:not\(:disabled\)[\s\S]{0,400}transform:\s*scale\(0\.985\)/);

	// 次要/幽灵/危险幽灵/图标按钮不得使用 accent 主渐变
	for (const sel of ['.btn-sec', '.btn-ghost', '.btn-danger-ghost', '.icon-btn']) {
		const occurrences = [...vo.matchAll(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[^{}]*\\{([^}]*)\\}', 'g'))];
		assert.ok(occurrences.length > 0, `${sel} 缺少样式规则`);
		for (const m of occurrences) {
			assert.doesNotMatch(m[1], /linear-gradient\([^;]*var\(--accent-hover\)[^;]*var\(--accent\)/, `${sel} 不应使用主按钮填充渐变`);
		}
	}
	// 禁用态覆盖所有共享按钮/表单
	assert.match(vo, /\.btn-pri:disabled,/, 'disabled 规则必须覆盖 .btn-pri');
	assert.match(vo, /\.btn-tint:disabled,/, 'disabled 规则必须覆盖 .btn-tint');
	assert.match(vo, /\.btn-launch:disabled,/, 'disabled 规则必须覆盖 .btn-launch');
	assert.match(vo, /\.pg-input:disabled,/, 'disabled 规则必须覆盖 .pg-input');
	// 输入框共享 token + 焦点环
	const inputBlock = cssBlockAfter('.pg-input,', vo);
	assert.match(inputBlock, /height:\s*32px/);
	assert.match(inputBlock, /background:\s*var\(--input\)/);
	assert.match(inputBlock, /border:\s*1px solid var\(--hair\)/);
	assert.match(vo, /\.pg-input:focus,\n\.pg-select:focus\s*\{[\s\S]*?box-shadow:\s*0 0 0 3px var\(--focus-ring\)/);
});

/* ==================== CS-03 状态组件 CSS 与骨架/reduced-motion ==================== */
test('CS-03 通用状态 CSS：data-state 三态、旧状态类别名、骨架与 reduced-motion', () => {
	const vo = readCss('visual-overlay.css');
	const rd = readCss('redesign.css');
	const pg = readCss('pineglow.css');
	const fg = readCss('figma.css');

	// 三态容器同一规则，loading/empty/error 语义由 data-state 区分
	const stateBlock = cssBlockAfter('.empty-state, .loading-state, .content-error, .download-source-error, .download-tasks-error, .news-error-state, .pg-state {', rd);
	assert.match(stateBlock, /display:\s*flex/);
	assert.match(stateBlock, /padding:\s*24px/);
	assert.match(stateBlock, /border-radius:\s*var\(--r-card\)/);
	assert.match(stateBlock, /background:\s*var\(--card-2\)/);
	assert.match(rd, /\.empty-state, \.pg-state\[data-state="empty"\], \.pg-state\[data-state="loading"\]\s*\{[^}]*border-style:\s*dashed/);
	assert.match(rd, /\.content-error, \.download-source-error, \.download-tasks-error, \.news-error-state, \.pg-state\[data-state="error"\]\s*\{[^}]*background:\s*var\(--surface\)[^}]*border-color:\s*var\(--danger-border\)/);

	// 图标/标题/描述/动作子件
	assert.match(pg, /\.state-icon, \.pg-state-ico\s*\{[^}]*width:\s*40px[^}]*border-radius:\s*var\(--r-pill\)/);
	assert.match(pg, /\.state-icon--danger, \.pg-state\[data-state="error"\] \.pg-state-ico\s*\{[^}]*var\(--danger-soft\)/);
	assert.match(vo, /\.pt-empty-ico svg,\n\.pg-state-ico svg,\n\.state-icon svg\s*\{/);
	assert.match(rd, /\.state-title, \.pg-state-title\s*\{/);
	assert.match(rd, /\.state-desc, \.pg-state-desc\s*\{/);
	assert.match(rd, /\.state-actions, \.pg-state-actions\s*\{/);
	assert.match(pg, /\.pg-state-body\s*\{[^}]*flex:\s*1 1 auto/);

	// 骨架屏沿用 news-shimmer + news-skeleton 布局
	assert.match(fg, /\.news-skeleton, \.pg-skeleton\s*\{\s*display:\s*grid/);
	assert.match(fg, /\.news-skeleton-card, \.pg-skeleton-card\s*\{[^}]*animation:\s*news-shimmer 1\.4s ease infinite/);
	// 全站 reduced-motion 规则仍在（骨架/过渡被统一关闭）
	assert.match(vo, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\*,\s*\*::before,\s*\*::after\s*\{[\s\S]*?animation:\s*none\s*!important;[\s\S]*?transition:\s*none\s*!important;/);
});

/* ==================== CS-04 SG.ui.state 行为 ==================== */
function loadIcons() {
	const ctx = { console, setTimeout, clearTimeout };
	ctx.window = ctx;
	vm.createContext(ctx);
	vm.runInContext(fs.readFileSync(path.join(JS_DIR, 'icons.js'), 'utf8'), ctx, { filename: 'icons.js' });
	return ctx.SG;
}
test('CS-04 SG.ui.state：三态语义、图标/转义/自定义 attrs、loading 不冒充 empty', () => {
	const SG = loadIcons();
	assert.equal(typeof SG.ui.state, 'function');
	assert.equal(typeof SG.ui.skeleton, 'function');
	assert.equal(typeof SG.ui.esc, 'function');

	const empty = SG.ui.state({ kind: 'empty', title: '暂无内容', desc: '换个筛选试试', icon: 'archive', actions: '<button class="btn-tint">去下载</button>', attrs: 'data-pt-empty="true"' });
	assert.match(empty, /class="pg-state pg-state--empty"/);
	assert.match(empty, /data-state="empty"/);
	assert.ok(empty.includes('data-pt-empty="true"'));
	assert.match(empty, /pg-state-ico/);
	assert.match(empty, /aria-hidden="true"/);
	assert.match(empty, /<svg viewBox="0 0 24 24"/);
	assert.match(empty, /pg-state-title/);
	assert.match(empty, /pg-state-desc/);
	assert.match(empty, /pg-state-actions/);
	assert.match(empty, /<button class="btn-tint">去下载<\/button>/);
	assert.doesNotMatch(empty, /role="alert"/);

	const loading = SG.ui.state({ kind: 'loading', title: '正在加载' });
	assert.match(loading, /class="pg-state pg-state--loading"/);
	assert.match(loading, /data-state="loading"/);
	assert.match(loading, /role="status" aria-busy="true"/);
	assert.doesNotMatch(loading, /data-state="empty"/, 'loading 状态不得带 empty 语义');
	assert.doesNotMatch(loading, /pg-state--empty/, 'loading 状态不得带 empty 类');

	const error = SG.ui.state({ kind: 'error', title: '加载失败', desc: '网络错误', icon: 'alert-circle' });
	assert.match(error, /class="pg-state pg-state--error"/);
	assert.match(error, /data-state="error"/);
	assert.match(error, /role="alert"/);
	assert.match(error, /state-icon--danger/);
	assert.match(error, /pg-state--error/);

	// 文本转义、非法 kind 回退 empty、noIcon 不输出图标
	const xss = SG.ui.state({ kind: 'bogus', title: '<img src=x onerror=alert(1)>', desc: '"&<b>' });
	assert.match(xss, /class="pg-state pg-state--empty"/);
	assert.doesNotMatch(xss, /<img /);
	assert.ok(xss.includes('&lt;img src=x onerror=alert(1)&gt;'));
	assert.ok(xss.includes('&quot;&amp;&lt;b&gt;'));
	const noIcon = SG.ui.state({ kind: 'empty', noIcon: true, title: 'x' });
	assert.doesNotMatch(noIcon, /pg-state-ico/);
	assert.equal(SG.ui.esc('a<b>&"\''), 'a&lt;b&gt;&amp;&quot;&#39;');
});

/* ==================== CS-05 SG.ui.skeleton 行为 ==================== */
test('CS-05 SG.ui.skeleton：条数钳制、loading 语义、标签转义', () => {
	const SG = loadIcons();
	const sk = SG.ui.skeleton({ lines: 4, label: '加载中<b>' });
	assert.match(sk, /class="news-skeleton pg-skeleton"/);
	assert.match(sk, /data-state="loading"/);
	assert.match(sk, /role="status" aria-busy="true"/);
	assert.equal((sk.match(/news-skeleton-card pg-skeleton-card/g) || []).length, 4);
	assert.ok(sk.includes('&lt;b&gt;'));
	assert.doesNotMatch(sk, /data-state="empty"/);
	const many = SG.ui.skeleton({ lines: 99 });
	assert.equal((many.match(/pg-skeleton-card/g) || []).length, 12, '骨架卡片数上限 12');
	const min = SG.ui.skeleton({ lines: 0 });
	assert.equal((min.match(/pg-skeleton-card/g) || []).length, 3, '默认 3 条骨架');
});

/* ==================== CS-06 页面模板状态钩子接入 ==================== */
test('CS-06 现有页面状态模板带 data-state 且保留旧钩子', () => {
	const content = fs.readFileSync(path.join(JS_DIR, 'content.js'), 'utf8');
	const news = fs.readFileSync(path.join(JS_DIR, 'news.js'), 'utf8');
	const downloads = fs.readFileSync(path.join(JS_DIR, 'downloads.js'), 'utf8');
	const playtime = fs.readFileSync(path.join(JS_DIR, 'playtime.js'), 'utf8');
	const screenshots = fs.readFileSync(path.join(JS_DIR, 'screenshots.js'), 'utf8');

	for (const [name, src, pairs] of [
		['content.js', content, [
			[`class="content-error" data-error="1" data-state="error"`, 'content 错误块保留 class/data-error 并带 data-state="error"'],
			[`class="empty-state" data-state="empty"`, 'content 空态带 data-state="empty"'],
			[`class="loading-state" data-state="loading"`, 'content 加载态带 data-state="loading"'],
		]],
		['news.js', news, [
			[`class="empty-state" data-news-state="empty" data-state="empty"`, 'news 空态 data-state'],
			[`class="content-error news-error-state" data-news-state="error" data-state="error"`, 'news 错误态 data-state'],
			[`class="news-skeleton" data-news-skeleton="1" data-state="loading"`, 'news 骨架 data-state'],
		]],
		['downloads.js', downloads, [
			[`class="download-source-error" data-error="1" data-state="error"`, 'downloads 源错误保留 class/data-error'],
			[`class="download-source-error download-tasks-error" data-tasks-error="1" data-state="error"`, 'downloads 任务错误保留钩子'],
			[`class="empty-state" data-state="empty"`, 'downloads 空态 data-state'],
			[`class="loading-state" data-state="loading"`, 'downloads 加载态 data-state'],
		]],
		['playtime.js', playtime, [
			[`class="pt-empty-box" data-pt-empty="true" data-state="empty"`, 'playtime 空态保留 data-pt-empty'],
			[`class="content-error" data-state="error"`, 'playtime 错误态 data-state'],
			[`data-pt-error="true"`, 'playtime 错误容器旧钩子仍在'],
		]],
		['screenshots.js', screenshots, [
			[`class="loading-state" data-state="loading"`, 'screenshots 加载态 data-state'],
			[`class="ss-empty" data-ss-empty="true" data-state="empty"`, 'screenshots 空态保留 data-ss-empty'],
			[`class="ss-error" data-ss-error="true" data-state="error"`, 'screenshots 错误态保留 data-ss-error'],
		]],
	]) {
		for (const [needle, why] of pairs) assert.ok(src.includes(needle), `${name}: ${why}（缺少 ${needle}）`);
	}
	// 确认 renderErrorState 中的 data-pt-error 容器仍带 content-error 样式
	assert.match(playtime, /data-pt-error="true"><div class="content-error" data-state="error" role="alert">/);
});

/* ==================== CS-07 稳定选择器契约 ==================== */
test('CS-07 feature-map 既有稳定选择器未删改，新增共享组件/状态选择器已登记', () => {
	const legacy = [
		'.nav-item[data-nav="<id>"]', '#ptSummary', '#ptHeroTotal', '.pt-filter-bar',
		'.dl-filter-bar', '#versionList .version-item', '#pgIslandHost .pg-island',
		'.pg-island-pill', '#toggleDynamicIsland', '#toggleGlass',
		'#instMenuLayer[data-menu-open="true"]', 'openInstanceMenuById',
		'#modalHost[data-drawer="true"] .modal', '.settings-subnav [data-sub="appearance"]',
		'#ssSelectAll', '#ssGrid .ss-card',
	];
	for (const sel of legacy) assert.ok(FEATURE_MAP.includes(sel), `feature-map 既有稳定选择器丢失/被改名：${sel}`);
	const added = [
		'.btn-pri', '.btn-launch', '.btn-sec', '.btn-tint', '.btn-ghost', '.btn-danger-ghost', '.icon-btn',
		'.pg-input', '.pg-select', '.pg-textarea', '.pg-card', '.pg-panel', '.set-row', '.ver-row',
		'.pg-list-row', '.pg-chip', '.meta-pill', '.kbd', '.pg-state', '.pg-state-ico',
		'data-state="loading"', 'data-state="empty"', 'data-state="error"', '.pg-skeleton', '.pg-skeleton-card',
		'SG.ui.state', 'SG.ui.skeleton',
	];
	for (const sel of added) assert.ok(FEATURE_MAP.includes(sel), `feature-map 缺少新增共享选择器登记：${sel}`);
});

/* ==================== CS-08 共享浮层与预算不回归 ==================== */
test('CS-08 Toast/Modal/Drawer 使用 v1.5 token 与回退；四层 CSS 不新增 backdrop 声明', () => {
	const fg = readCss('figma.css');
	const vo = readCss('visual-overlay.css');
	assert.match(fg, /\.toast\s*\{[\s\S]*?z-index:\s*var\(--z-toast\)/);
	assert.match(fg, /\.modal-host\s*\{[\s\S]*?z-index:\s*var\(--z-drawer\)/);
	assert.ok(vo.includes('#modalHost[data-drawer="true"] .modal'));
	assert.match(vo, /@supports not \(backdrop-filter: blur\(1px\)\)\s*\{[\s\S]*?\.modal,[\s\S]*?background:\s*var\(--surface\)/);
	assert.match(vo, /html\[data-glass="off"\] \.modal,[\s\S]*?backdrop-filter:\s*none/);

	// backdrop 预算：四层 CSS 声明总处数仍为 6（全部在 visual-overlay.css 既有规则中）
	const count = CSS_FILES.reduce((n, f) => n + ((stripCssComments(readCss(f)).match(/(?<![-\w])backdrop-filter\s*:/g) || []).length), 0);
	assert.equal(count, 6, `backdrop-filter 声明总数必须仍为 6，实际 ${count}`);
	for (const f of ['figma.css', 'pineglow.css', 'redesign.css']) {
		assert.doesNotMatch(stripCssComments(readCss(f)), /(?<![-\w])backdrop-filter\s*:/, `${f} 不得含 backdrop-filter 声明`);
	}
});
