'use strict';
/*
 * visual-polish-t78.test.cjs —— T-78 视觉细节打磨与 v2 主页精修契约测试
 * ---------------------------------------------------------------------------
 * 覆盖 T-78 全部拍板项与不变量：
 *   1. 字号 7+1 档守卫（11/12/13/14/16/20/28/34px，34px 仅用于 Hero 主标题）与字重 3 档（400/600/700）
 *   2. 零字面 #hex（四层 CSS :root 外）、零散落 px 圆角、backdrop-filter ≤ 6
 *   3. A/H：3 层 CSS mask 松林夜空（废弃旧 --pine-skyline）+ color-mix 极光与主题全联动
 *   4. C/B/I/E：1px mask 渐变玻璃边、静态平铺 data-URI 噪点（无实时 feTurbulence filter）、
 *      ::selection/6px 滚动条/:focus-visible 双环/主 CTA 镜面高光、切页 6px 上浮 + reduced-motion 全关
 *   5. F：icons.js 默认 1.6 线宽 + 侧栏激活图标填充态
 *   6. ① 开启灵动岛自动设置 data-pg-island="on" 隐藏旧 .dl-pill，关闭后切回 "off" 恢复
 *   7. ②/v2：侧栏绿框 .pg-flow-hint 与 Hero 三步条 .pg-hero-steps 已收口；Hero 含 3 层场景、
 *      右上悬浮玻璃卡、34px 大字与 3 段 CSS-mask sparkline 统计卡
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const UI_DIR = path.join(ROOT, 'ui');
const CSS_FILES = ['figma.css', 'pineglow.css', 'redesign.css', 'visual-overlay.css'];
const { liveLauncher } = require('./helpers/live-launcher.cjs');

test('T-78-1: 四层 CSS 严守字号 7+1 档（含 34px 展示档）、字重 3 档、零字面 #hex、零散落 px 圆角、backdrop ≤ 6', () => {
	const sizes = new Set();
	const weights = new Set();
	let totalBf = 0;

	for (const name of CSS_FILES) {
		const raw = fs.readFileSync(path.join(UI_DIR, 'css', name), 'utf8');
		const s = raw.replace(/\/\*[\s\S]*?\*\//g, '');
		const noRoot = s.replace(/:root\s*\{[\s\S]*?\}/g, '');

		const hexes = noRoot.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
		assert.deepEqual(hexes, [], `${name} :root 外不得出现字面色值`);

		const rawRadii = (noRoot.match(/border-radius\s*:\s*[^;\}]+/g) || [])
			.filter(r => /\dpx/.test(r) && !/var\(/.test(r));
		assert.deepEqual(rawRadii, [], `${name} 不得出现散落 px 圆角`);

		totalBf += (s.match(/(?<![-\w])backdrop-filter\s*:/g) || []).length;
		for (const m of s.matchAll(/font-size\s*:\s*([\d.]+px)/g)) sizes.add(m[1]);
		for (const m of s.matchAll(/font-weight\s*:\s*(\d+)/g)) weights.add(m[1]);
	}

	assert.deepEqual(
		[...sizes].sort((a, b) => parseFloat(a) - parseFloat(b)),
		['11px', '12px', '13px', '14px', '16px', '20px', '28px', '34px'],
		'字号必须严格收口于 7+1 档（保留全部 7 档 + 34px Hero 展示档）'
	);
	assert.deepEqual(
		[...weights].sort((a, b) => Number(a) - Number(b)),
		['400', '600', '700'],
		'字重必须严格收口于 3 档'
	);
	assert.ok(totalBf <= 6, `backdrop-filter 出现 ${totalBf} 次（含 @supports），必须 ≤ 6`);
});

test('T-78-2: A/H/C/B/I/E CSS 落地契约（CSS mask 3 层松林夜空、color-mix 极光、1px 渐变玻璃边、静态噪点、reduced-motion）', () => {
	const css = fs.readFileSync(path.join(UI_DIR, 'css/visual-overlay.css'), 'utf8');
	const indexHtml = fs.readFileSync(path.join(UI_DIR, 'index.html'), 'utf8');

	// A：废弃旧静态 --pine-skyline，改用 3 层 CSS mask 剪影 + color-mix
	assert.doesNotMatch(css, /--pine-skyline/, '旧静态硬编码 --pine-skyline 应已完全废弃');
	assert.match(css, /--pine-mask-mountains:/);
	assert.match(css, /--pine-mask-forest:/);
	assert.match(css, /--pine-mask-stars:/);
	assert.match(css, /\.pg-scene-stars\s*\{[\s\S]*?mask-image:\s*var\(--pine-mask-stars\)/);
	assert.match(css, /\.pg-scene-mountains\s*\{[\s\S]*?mask-image:\s*var\(--pine-mask-mountains\)/);
	assert.match(css, /\.pg-scene-forest\s*\{[\s\S]*?mask-image:\s*var\(--pine-mask-forest\)/);

	// H：color-mix 极光与主题全联动
	assert.ok((css.match(/color-mix\(/g) || []).length >= 15, '应广泛使用 color-mix() 驱动极光、主视觉与主题联动');

	// C：核心浮层 1px mask 渐变玻璃边 + 顶部高光 + 微虹彩
	assert.match(css, /\.pg-island::before,\s*\.pg-hero-float::before\s*\{[\s\S]*?mask-composite:\s*exclude/);
	assert.match(css, /\.modal,\s*\.modal-box\s*\{[\s\S]*?background-clip:\s*padding-box,\s*padding-box,\s*border-box/);

	// B：静态平铺 data-URI 噪点，严禁实时 SVG <feTurbulence> filter
	assert.match(css, /--noise-tile:/);
	assert.match(css, /body::after\s*\{[\s\S]*?background-image:\s*var\(--noise-tile\)[\s\S]*?opacity:\s*0\.025/);
	assert.doesNotMatch(css, /feTurbulence/i, '严禁使用实时 feTurbulence 滤镜');

	// I & E：选字/细滚动条/焦点双环/切页 6px 上浮/reduced-motion 全关
	assert.match(css, /::selection\s*\{[\s\S]*?color-mix\(/);
	assert.match(css, /::-webkit-scrollbar\s*\{\s*width:\s*6px;/);
	assert.match(css, /:focus-visible\s*\{[\s\S]*?box-shadow:\s*0 0 0 4px/);
	assert.match(css, /@keyframes pg-view-in[\s\S]*?translateY\(6px\)/);
	assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.view:not\(\[hidden\]\)/);

	// ②：侧栏绿框引导条已收口
	assert.doesNotMatch(indexHtml, /class="pg-flow-hint"/, '侧栏绿框引导条应已收口移除');
});

test('T-78-3: F 图标统一 1.6 线宽（icons.js + 导航 SVG + 激活态填充）', () => {
	const icons = require(path.join(UI_DIR, 'js/icons.js'));
	const out = icons.svg('play');
	assert.match(out, /stroke-width="1\.6"/, 'SG.icons.svg 默认线宽必须为 1.6');

	const css = fs.readFileSync(path.join(UI_DIR, 'css/visual-overlay.css'), 'utf8');
	assert.match(css, /\.title-bar \.nav-pills \.nav-item\.active \.nav-ico svg[\s\S]*?fill:\s*color-mix\(/, '顶栏激活导航图标应具备填充态');
	assert.match(css, /stroke-width:\s*1\.6;/);
});

test('T-78-4: ① 开启灵动岛自动设 data-pg-island="on" 隐藏旧 .dl-pill，关闭后切回 "off" 恢复', async () => {
	const css = fs.readFileSync(path.join(UI_DIR, 'css/visual-overlay.css'), 'utf8');
	assert.match(css, /html\[data-pg-island="on"\] \.dl-pill-wrap\s*\{\s*display:\s*none;\s*\}/);

	const app = liveLauncher();
	app.ctx.SG.island.mount();
	assert.equal(app.document.documentElement.getAttribute('data-pg-island'), 'on', '启用灵动岛时应标记 data-pg-island="on"');

	app.ctx.SG.island.setEnabled(false);
	assert.equal(app.document.documentElement.getAttribute('data-pg-island'), 'off', '关闭灵动岛后应切回 data-pg-island="off" 恢复旧胶囊');

	app.ctx.SG.island.setEnabled(true);
	assert.equal(app.document.documentElement.getAttribute('data-pg-island'), 'on');
	app.ctx.SG.island.unmount();
});

test('T-78-5: W-05 默认工作台结构（去三步条、3 层松林场景、Hero 大字/KPI；原 home 主视觉并入 installations）', async () => {
	const app = liveLauncher();
	await app.go('home');
	const homeHtml = app.get('view-installations').innerHTML;

	assert.doesNotMatch(homeHtml, /pg-hero-steps/, 'Hero 冗余三步条应已移除');
	assert.match(homeHtml, /class="pg-hero-scene"/, 'Hero 必须含 3 层 CSS-mask 场景容器');
	assert.match(homeHtml, /class="pg-scene-stars"/);
	assert.match(homeHtml, /class="pg-scene-mountains"/);
	assert.match(homeHtml, /class="pg-scene-forest"/);
	assert.match(homeHtml, /class="inst-hero-note"/, '工作台 Hero 必须保留右上总游玩信息卡');
	assert.match(homeHtml, /id="instHeroTitle"/, '工作台 Hero 大字标题 ID 必须保留');
	assert.match(homeHtml, /id="instKpiWeek"/);
	assert.match(homeHtml, /id="instKpiMods"/);
	assert.match(homeHtml, /id="instKpiSaves"/);
});
