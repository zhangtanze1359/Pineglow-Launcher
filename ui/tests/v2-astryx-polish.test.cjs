'use strict';
/*
 * v2-astryx-polish.test.cjs —— Meta Astryx 设计系统对齐与动效打磨契约
 * ---------------------------------------------------------------------------
 * 锁定以下可判定规则（防止后续回归）：
 *   1. Astryx 语义动效刻度与缓动曲线在 v2-tokens.css 定义且被组件/视图真实引用；
 *   2. 一次性入场原语（v2-fade-in / v2-enter-rise / v2-enter-scale）零 infinite，
 *      且在 prefers-reduced-motion: reduce 下通过 animation-name: none 彻底降级；
 *   3. v2-system-theme.js 为任意极端主题色在深浅双模式下派生 --v2-accent-active，
 *      且按压态与前景对比度 ≥ 4.5:1（WCAG AA），不再在非绿主题色下按压闪绿；
 *   4. 实机视觉修复锁定：预检未通过状态点走 --v2-danger；皮肤模型分段控件全宽等分；
 *      侧栏导航与设置目录选中态拥有统一左缘 2.5px 指示条；Toast 采用入场/退场非对称缓动。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const theme = require(path.join(ROOT, 'ui', 'v2', 'v2-system-theme.js'));

const tokensCss = read('ui/v2/v2-tokens.css');
const shellCss = read('ui/v2/v2-shell.css');
const compCss = read('ui/v2/v2-components.css');
const viewsCss = read('ui/v2/v2-views.css');
const allCss = [tokensCss, shellCss, compCss, viewsCss].join('\n');

test('ASTRYX-1: 语义动效刻度与五条 Astryx 缓动曲线齐备并真实接入', () => {
	const requiredTokens = [
		['--v2-dur-fast', '130ms'],
		['--v2-dur-base', '190ms'],
		['--v2-dur-medium', '260ms'],
		['--v2-ease', 'cubic-bezier(0.24, 1, 0.4, 1)'],
		['--v2-ease-entry', 'cubic-bezier(0.23, 1, 0.32, 1)'],
		['--v2-ease-exit', 'cubic-bezier(0.3, 0, 0.6, 0.6)'],
		['--v2-ease-move', 'cubic-bezier(0.77, 0, 0.175, 1)'],
		['--v2-ease-drawer', 'cubic-bezier(0.32, 0.72, 0, 1)'],
	];
	for (const [name, value] of requiredTokens) {
		assert.ok(tokensCss.includes(`${name}: ${value};`), `v2-tokens.css 缺少 Astryx 动效 token ${name}: ${value}`);
		assert.ok(
			[shellCss, compCss, viewsCss].some(s => s.includes(`var(${name})`)),
			`Astryx 动效 token ${name} 必须在样式表中真实引用`
		);
	}
});

test('ASTRYX-2: 浮层与视图具备一次性入场原语，且 reduced-motion 完全停用', () => {
	for (const kf of ['@keyframes v2-fade-in', '@keyframes v2-enter-rise', '@keyframes v2-enter-scale']) {
		assert.ok(tokensCss.includes(kf), `缺少一次性入场原语 ${kf}`);
	}
	assert.equal(/\binfinite\b/i.test(allCss), false, '不得存在无限动画');
	assert.match(compCss, /\.v2-palette\s*\{[^}]*animation:\s*v2-enter-dialog/, '命令面板必须使用缩放上浮入场');
	assert.match(compCss, /\.v2-menu\s*\{[^}]*animation:\s*v2-enter-menu/, '弹层菜单必须使用定向弹出入场');
	assert.match(shellCss, /\.v2-dock-popover\s*\{[^}]*animation:\s*v2-enter-dock/, '状态坞弹层必须使用底栏弹出入场');
	assert.match(compCss, /\.v2-toast\s*\{[^}]*var\(--v2-ease-exit\)/, 'Toast 退场必须使用 --v2-ease-exit');
	assert.match(compCss, /\.v2-toast\.is-open\s*\{[^}]*var\(--v2-ease-entry\)/, 'Toast 入场必须使用 --v2-ease-entry');
	assert.match(viewsCss, /\.v2-dl-aside\s*\{[^}]*var\(--v2-ease-drawer\)/, '下载边栏折叠必须使用 --v2-ease-drawer');
	const rmBlock = tokensCss.slice(tokensCss.indexOf('@media (prefers-reduced-motion: reduce)'));
	assert.match(rmBlock, /animation-name:\s*none\s*!important;/, 'reduced-motion 必须彻底停用入场动画');
	assert.match(rmBlock, /translate:\s*none\s*!important;/, 'reduced-motion 必须清空独立 translate 位移');
	assert.match(rmBlock, /scale:\s*none\s*!important;/, 'reduced-motion 必须清空独立 scale 缩放');
});

test('ASTRYX-6: 增强 GPU 编排动效（阶梯入场、柱图波浪、侧面板滑入、强调条展开与 enter/steady 防抖动）', () => {
	const shellJs = read('ui/v2/v2-shell.js');
	for (const kf of ['@keyframes v2-enter-view', '@keyframes v2-enter-panel', '@keyframes v2-enter-dialog', '@keyframes v2-rail-grow', '@keyframes v2-ink-grow', '@keyframes v2-bar-rise', '@keyframes v2-stagger-in']) {
		assert.ok(tokensCss.includes(kf), `缺少增强动效原语 ${kf}`);
	}
	assert.ok(shellJs.includes("stage.dataset.v2Motion = sameScope ? 'steady' : 'enter';"), 'renderStage 必须按 enter/steady 控制入场动效避免同页重绘闪烁');
	assert.match(viewsCss, /\[data-v2-motion="enter"\] \.v2-bar-fill\s*\{[^}]*animation:\s*v2-bar-rise/, '游玩统计柱图必须具备波浪升起入场');
	assert.match(viewsCss, /\[data-v2-motion="enter"\] :is\(\.v2-inspector/, '右侧检查面板必须具备抽屉滑入动效');
	assert.match(shellCss, /\.v2-nav-item\.is-active::before\s*\{[^}]*animation:\s*v2-rail-grow/, '侧栏激活强调条必须具备展开动效');
	assert.match(viewsCss, /\.v2-tab\[aria-selected="true"\]::after\s*\{[^}]*animation:\s*v2-ink-grow/, '页签选中底条必须具备横向展开动效');
});

test('ASTRYX-3: 系统主题色派生 --v2-accent-active 且深浅双模式均满足 WCAG AA (>= 4.5:1)', () => {
	const accents = ['#0078D4', '#2F9E78', '#6E56CF', '#D13438', '#937300', '#FFE033', '#1A1D24', '#00C7B7'];
	for (const variant of ['dark', 'light']) {
		for (const hex of accents) {
			const res = theme.deriveAccentTokens(hex, variant);
			assert.ok(res.tokens['--v2-accent-active'], `${variant} ${hex} 缺少 --v2-accent-active 派生`);
			assert.notEqual(res.tokens['--v2-accent-active'], res.tokens['--v2-accent'], `${variant} ${hex} 按压态必须与默认态可区分`);
			assert.ok(
				res.metrics.activeContrast >= 4.5,
				`${variant} ${hex} 按压态对比度不足: ${res.metrics.activeContrast}`
			);
		}
	}
});

test('ASTRYX-4: 视觉打磨缺陷回归守卫（预检红点、皮肤分段等分、统一左缘选中指示条）', () => {
	assert.match(viewsCss, /\.v2-spec-status\[data-recent-status="blocked"\]\s*\{\s*color:\s*var\(--v2-danger\);/, '预检未通过状态必须用危险色而非绿色');
	assert.match(viewsCss, /\.v2-skin-control-group \.v2-seg\s*\{[^}]*width:\s*100%/, '皮肤模型分段控件必须撑满控件列');
	assert.match(viewsCss, /\.v2-skin-control-group \.v2-seg button\s*\{[^}]*flex:\s*1;/, '皮肤模型两档按钮必须等分');
	assert.match(shellCss, /\.v2-nav-item\.is-active::before\s*\{[^}]*background:\s*var\(--v2-accent\);/, '侧栏导航激活项必须具备左缘强调指示条');
	assert.match(viewsCss, /\.v2-set-dir-item\.is-active::before\s*\{[^}]*background:\s*var\(--v2-accent\);/, '设置目录激活项必须具备左缘强调指示条');
	assert.match(viewsCss, /\.v2-content-row\.is-selected::before\s*\{[^}]*background:\s*var\(--v2-accent\);/, '发现资源选中行必须具备左缘强调指示条');
});

test('ASTRYX-5: 全面精细打磨表面层级（设置卡片分组、统计主指标层级、资讯编辑卡片、属性表容器）', () => {
	assert.match(viewsCss, /\.v2-set-group\s*\{[^}]*background:\s*var\(--v2-surface\);[^}]*border-radius:\s*var\(--v2-r-md\);/s, '设置分组必须成卡收口');
	assert.match(viewsCss, /\.v2-set-dir\s*\{[^}]*background:\s*var\(--v2-surface\);/s, '设置左侧目录必须具备独立表层');
	assert.match(viewsCss, /\.v2-metric\[data-metric="total"\] \.v2-metric-val\s*\{\s*color:\s*var\(--v2-accent-text\);/, '游玩统计总时长必须具备首读强调层级');
	assert.match(viewsCss, /\.v2-news-item\s*\{[^}]*max-width:\s*840px;[^}]*background:\s*var\(--v2-surface\);/s, '资讯阅读流必须收敛行宽并采用卡片表层');
	assert.match(viewsCss, /\.v2-kv-list\s*\{[^}]*border-radius:\s*var\(--v2-r-md\);[^}]*background:\s*var\(--v2-canvas\);/s, '属性表必须具备结构化容器');
	assert.match(shellCss, /\.v2-account-row\s*\{[^}]*border-radius:\s*var\(--v2-r-md\);[^}]*background:\s*var\(--v2-surface\);/s, '侧栏底栏账号区必须具备锚定表层');
});
