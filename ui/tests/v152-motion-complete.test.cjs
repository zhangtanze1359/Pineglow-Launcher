'use strict';
/*
 * v152-motion-complete.test.cjs —— v1.5.2 动效补全（N-01..N-07）静态契约
 * 2026-12-20：用户要求把上一轮规范里「明确不做」的项全部做掉并发布 v1.5.2。
 * 只读源码文本断言；行为/浏览器验收见独立复核报告与证据。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const CSS = read('ui/css/visual-overlay.css');
const FIGMA = read('ui/css/figma.css');
const REDESIGN = read('ui/css/redesign.css');
const PINEGLOW = read('ui/css/pineglow.css');
const LAUNCHER = read('ui/js/launcher.js');
const ISLAND = read('ui/js/dynamic-island.js');
const MODAL = read('ui/js/modal-host.js');
const MODS = read('ui/js/mods-packs.js');
const VIEWS = read('ui/js/views-launch.js');
const NEWS = read('ui/js/news.js');

test('N-01 灵动岛：尺寸过渡 + 收起延迟 hidden + 内容切换淡入', () => {
	assert.match(CSS, /\.pg-island\s*\{[^}]*height:\s*38px;[^}]*interpolate-size:\s*allow-keywords;[^}]*transition:[^;]*\bwidth\b[^;]*\bheight\b/s, '基础态高度 38px + allow-keywords + width/height 过渡');
	assert.match(CSS, /\.pg-island\.is-expanded\s*\{[^}]*height:\s*auto;[^}]*transition:[^;]*\bwidth\b[^;]*\bheight\b/s, '展开态 height:auto + 过渡');
	assert.match(CSS, /@keyframes\s+pg-island-panel-out\b/, '面板退场 keyframes');
	assert.match(CSS, /\.pg-island\.is-collapsing\s+\.pg-island-panel\s*\{[^}]*animation:\s*pg-island-panel-out\b/, '收起中面板播退场');
	assert.match(CSS, /@keyframes\s+pg-island-swap\b/, '内容切换淡入 keyframes');
	assert.match(CSS, /\.pg-island-panel\.is-swapping\s*\{[^}]*animation:\s*pg-island-swap\b/, '内容切换淡入规则');
	assert.match(ISLAND, /panelExitTimer\s*=\s*clock\.setTimeout\(/, '收起延迟隐藏用 clock 定时器');
	assert.match(ISLAND, /\},\s*120\);/, '延迟 120ms 后 hidden');
	assert.match(ISLAND, /is-collapsing/, '收起中 class');
	assert.match(ISLAND, /is-swapping/, '内容切换 class');
});

test('N-02 冷启骨架：:empty::before 占位 + init 提前露出安装视图', () => {
	assert.match(CSS, /\.view:empty::before\s*\{/, ':empty::before 骨架（任意目标视图）');
	assert.match(CSS, /@keyframes\s+pg-boot-shimmer\b/, '骨架 shimmer keyframes');
	assert.match(CSS, /\.view:empty::before\s*\{[^}]*animation:\s*pg-boot-shimmer\s+var\(--dur-shimmer\)/s, '骨架用 --dur-shimmer');
	assert.match(LAUNCHER, /document\.getElementById\('view-' \+ targetNav\); if \(bootView && !bootView\.dataset\.rendered\) bootView\.hidden = false;/, 'init 在 await 前露出任意目标空 view');
});

test('N-05 嵌套确认/决策层退场：body 残影 + 真实 overlay 仍同步移除', () => {
	assert.match(CSS, /@keyframes\s+pg-ghost-out\b/, '退场 ghost keyframes');
	assert.match(CSS, /\.mod-decision-overlay\.pg-exit-ghost\s*\{[^}]*animation:\s*pg-ghost-out\b/, 'ghost 退场规则');
	assert.match(MODAL, /function exitGhost\(overlay\)\s*\{/, 'modal-host 提供 exitGhost');
	assert.match(MODAL, /exitGhost\s*\}\);|clearDecisionCleanup,\s*exitGhost\s*\}/, 'modalHub 导出 exitGhost');
	assert.match(MODAL, /exitGhost\(overlay\);\s*\n\s*if \(typeof overlay\.remove === 'function'\) overlay\.remove\(\)/, 'closeNested 先起残影再同步移除');
	assert.match(MODS, /SG\.modalHub\.exitGhost\(overlay\);\s*\n\s*overlay\.remove\(\);/, 'mods-packs closeDecision 先起残影再同步移除');
});

test('N-06 装饰：萤火 / stagger / 导航滑块 / 主题过渡 / 视图退场 / 光晕 / 倾斜', () => {
	assert.match(CSS, /@keyframes\s+pg-firefly\b/, '萤火 keyframes');
	assert.match(CSS, /\.pg-hero-scene::before,\s*\n\.pg-hero-scene::after\s*\{/, '萤火伪元素');
	assert.match(CSS, /@keyframes\s+pg-stagger-in\b/, 'stagger keyframes');
	assert.match(CSS, /\.inst-cards > \.inst-card,\s*\n\.news-grid > \.news-full-card\s*\{[^}]*animation:\s*pg-stagger-in[^}]*animation-delay:\s*calc\(var\(--i, 0\) \* var\(--dur-fast\) \* 0\.3\)/s, 'stagger 规则用 --i');
	assert.match(CSS, /#navigation\s*\{\s*position:\s*relative;\s*\}/, '导航定位上下文');
	assert.match(CSS, /#navigation::after\s*\{[^}]*transform:\s*translateX\(var\(--nav-x, 0px\)\)/s, '导航滑块');
	assert.match(LAUNCHER, /function syncNavGlider\(\)\s*\{/, 'launcher 更新滑块');
	assert.match(LAUNCHER, /syncNavGlider\(\);/, 'updateShell 调用滑块');
	assert.match(CSS, /body,\s*\.title-bar,\s*\.pg-side,\s*\.content-panel\s*\{[^}]*transition:\s*background-color/s, '主题/玻璃过渡');
	assert.match(CSS, /@keyframes\s+pg-view-out\b/, '视图退场 keyframes');
	assert.match(CSS, /\.pg-view-ghost-host\s*\{[^}]*animation:\s*pg-view-out\b/, '视图退场宿主规则');
	assert.match(LAUNCHER, /attachShadow\(\{ mode: 'open' \}\)/, '视图残影放 shadow root，避免 DOM 预算膨胀');
	assert.match(CSS, /body::before\s*\{[^}]*radial-gradient\(520px circle at var\(--pg-glow-x/s, '指针光晕');
	assert.match(LAUNCHER, /function wirePointerEffects\(\)\s*\{/, '指针效果接线');
	assert.match(LAUNCHER, /wirePointerEffects\(\);/, 'init 调用指针效果');
	assert.match(LAUNCHER, /function wireUiSound\(\)\s*\{/, 'UI 轻点击音（WebAudio，懒创建）');
	assert.match(LAUNCHER, /wireUiSound\(\);/, 'init 调用 UI 声音');
	assert.match(LAUNCHER, /mq\.addEventListener\('change', ev => \{ reduced = !!\(ev && ev\.matches\)/, 'v1.5.3：reduce 动态切换监听');
	assert.match(LAUNCHER, /try \{ if \(prefersReducedMotion\(\)\) return;/, 'v1.5.3：reduce 下不播放提示音');
	assert.match(CSS, /\.inst-card:hover\s*\{[^}]*perspective\(720px\)\s*rotateX\(var\(--tilt-x, 0deg\)\)\s*rotateY\(var\(--tilt-y, 0deg\)\)/s, '卡片 3D 倾斜');
	assert.match(VIEWS, /style="--i:\$\{Number\(idx\) \|\| 0\}"/, 'inst-card 传 --i');
	assert.match(NEWS, /style="--i:\$\{Number\(idx\) \|\| 0\}"/, 'news-full-card 传 --i');
});

test('N-07 pg-view-in 用 backwards，动画结束不残留 transform 包含块', () => {
	assert.match(CSS, /animation:\s*pg-view-in\s+var\(--dur-base\)\s+var\(--ease-out-soft\)\s+backwards;/, 'pg-view-in backwards');
	assert.doesNotMatch(CSS, /pg-view-in\s+var\(--dur-base\)\s+var\(--ease-out-soft\)\s+both/, 'pg-view-in 不再 both');
	assert.match(CSS, /@keyframes pg-view-in[\s\S]*?translateY\(6px\)/, 'pg-view-in 关键帧保持不变');
});

test('N-03 时长字面量全部 token 化（只留两处测试钉住的字面量）', () => {
	for (const tok of ['--dur-2xs: 60ms;', '--dur-xs: 80ms;', '--dur-launch: 1200ms;', '--dur-shimmer: 1400ms;', '--dur-pulse: 1800ms;']) {
		assert.ok(CSS.includes(tok), '缺少 token ' + tok);
	}
	const files = [['figma.css', FIGMA], ['pineglow.css', PINEGLOW], ['redesign.css', REDESIGN], ['visual-overlay.css', CSS]];
	const allowed = [];
	for (const [name, text] of files) {
		text.split('\n').forEach((l, i) => {
			if (!/(transition|animation)[a-z-]*\s*:/.test(l)) return;
			if (!/(\d*\.?\d+)(ms|s)\b/.test(l)) return;
			if (/news-shimmer/.test(l)) return; // v15-components-states 钉住
			if (name === 'figma.css' && /transform: translateY\(8px\); transition: transform \.16s;/.test(l)) return; // v152 M152-2 钉住
			allowed.push(name + ':' + (i + 1) + ' ' + l.trim().slice(0, 80));
		});
	}
	assert.deepEqual(allowed, [], '仍有未 token 化的时长字面量: ' + allowed.join(' | '));
});

test('N-04 既有违规清理：无 filter/width/top/visibility/grid 过渡、无无限进度条纹与死 keyframe', () => {
	assert.doesNotMatch(FIGMA, /transition:\s*filter\b/, 'figma filter 过渡');
	assert.doesNotMatch(FIGMA, /transition:\s*top\b/, 'skip-link top 过渡');
	assert.doesNotMatch(FIGMA, /transition:\s*width\b/, 'figma width 过渡');
	assert.doesNotMatch(REDESIGN, /transition:[^;]*\bfilter\b/, 'redesign filter 过渡');
	assert.doesNotMatch(REDESIGN, /transition:[^;]*\b(width|grid-template-columns|visibility)\b/, 'redesign 违规属性过渡');
	assert.doesNotMatch(REDESIGN, /dl-progress-flow/, '无限进度条纹已移除');
	assert.doesNotMatch(REDESIGN, /@keyframes\s+pillIn\b/, '死 keyframe pillIn 已移除');
	assert.match(FIGMA, /animation:\s*news-shimmer 1\.4s ease infinite/, '被测试钉住的 shimmer 保留');
	// 新加的 width/height 过渡只在灵动岛（N-01 明确要求），其余位置不得再有布局属性过渡
	const bad = [];
	for (const [name, text] of [['figma.css', FIGMA], ['pineglow.css', PINEGLOW], ['redesign.css', REDESIGN], ['visual-overlay.css', CSS]]) {
		text.split('\n').forEach((l, i) => {
			if (!/transition[^;]*\b(width|height|top|left|right|bottom|margin|padding|grid-template-columns|visibility|filter)\b/.test(l)) return;
			if (name === 'visual-overlay.css' && /transition:\s*width var\(--dur-(base|slow)\).*height var\(--dur-(base|slow)\)/.test(l)) return; // island N-01
			bad.push(name + ':' + (i + 1) + ' ' + l.trim().slice(0, 80));
		});
	}
	assert.deepEqual(bad, [], '仍存在布局/滤镜属性过渡: ' + bad.join(' | '));
});
