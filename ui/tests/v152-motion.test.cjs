'use strict';
/*
 * v152-motion.test.cjs —— v1.5.2 动效系统硬断言（M152-*）
 * 规范：docs/handoff/v1.5.2-motion-spec-2026-12-18.md
 * 这些断言在实现前为红（缺少 v1.5.2 motion block / 仍移除 .pg-palette / 仍同步删除 data-drawer / reduce 未清按压），
 * 实现后为绿；只读源码文本，不依赖浏览器。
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
const LAUNCHER = fs.readFileSync(path.join(JS_DIR, 'launcher.js'), 'utf8');
const MODAL_HOST = fs.readFileSync(path.join(JS_DIR, 'modal-host.js'), 'utf8');

const MARKER = '/* ===== v1.5.2 motion layer';
function motionBlock() {
	const i = VISUAL_OVERLAY.indexOf(MARKER);
	assert.ok(i >= 0, 'visual-overlay.css 缺少 v1.5.2 motion block 标记');
	return VISUAL_OVERLAY.slice(i);
}
function stripComments(s) { return s.replace(/\/\*[\s\S]*?\*\//g, ''); }
function fnBody(src, startSig, endSig) {
	const a = src.indexOf(startSig);
	assert.ok(a >= 0, '找不到函数起点: ' + startSig);
	const b = src.indexOf(endSig, a);
	assert.ok(b > a, '找不到函数终点: ' + endSig);
	return src.slice(a, b);
}
function reduceBlock() {
	const sig = '@media (prefers-reduced-motion: reduce) {';
	const a = VISUAL_OVERLAY.indexOf(sig);
	assert.ok(a >= 0, 'visual-overlay.css 缺少 reduce 媒体块');
	let depth = 0;
	for (let i = a + sig.length - 1; i < VISUAL_OVERLAY.length; i++) {
		if (VISUAL_OVERLAY[i] === '{') depth++;
		else if (VISUAL_OVERLAY[i] === '}') { depth--; if (depth === 0) return VISUAL_OVERLAY.slice(a, i + 1); }
	}
	assert.fail('reduce 媒体块括号未闭合');
}
function lfBytes(file) { return Buffer.byteLength(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), 'utf8'); }

test('M152-1 命令面板关闭：保留 .pg-palette 基础类，面板与遮罩同节拍 120ms 退场', () => {
	const body = fnBody(LAUNCHER, 'function closePalette(', 'function openCommandPalette');
	assert.doesNotMatch(body, /root\.classList\.remove\(\s*['"]pg-palette['"]\s*\)/, 'closePalette 不得移除基础类 .pg-palette（否则面板丢样式塌陷）');
	assert.match(body, /layer\.classList\.remove\(\s*['"]show['"]\s*\)/, '关闭仍须撤除 layer 的 show 以触发退场过渡');
	assert.match(body, /prefersReducedMotion\(\)\s*\?\s*0\s*:\s*120/, '隐藏定时器保持 120ms（reduce 为 0ms）');
	assert.match(motionBlock(), /\.pg-palette-layer:not\(\.show\)\s+\.pg-palette\s*\{[^}]*transition-duration:\s*var\(--dur-fast\)\s*;?\s*\}/, '退场时面板过渡须收紧到 --dur-fast，与遮罩同步');
});

test('M152-2 抽屉方向性：右滑入 200ms / 右滑出 120ms，居中弹窗保持原动效', () => {
	const block = motionBlock();
	assert.match(block, /@keyframes\s+pg-drawer-in\s*\{\s*from\s*\{\s*transform:\s*translateX\(24px\);\s*\}\s*to\s*\{\s*transform:\s*translateX\(0\);\s*\}\s*\}/, 'pg-drawer-in 须为 translateX(24px)→translateX(0)');
	assert.match(block, /@keyframes\s+pg-drawer-out\s*\{\s*from\s*\{\s*transform:\s*translateX\(0\);\s*\}\s*to\s*\{\s*transform:\s*translateX\(24px\);\s*\}\s*\}/, 'pg-drawer-out 须为 translateX(0)→translateX(24px)');
	assert.match(block, /#modalHost\[data-drawer="true"\]\.show\s*>\s*\.modal\s*\{[^}]*animation:\s*pg-drawer-in\s+var\(--dur-base\)\s+var\(--ease-out-soft\)\s+both\s*;?\s*\}/, '打开态抽屉直接子 .modal 走 pg-drawer-in var(--dur-base)');
	assert.match(block, /#modalHost\[data-drawer="true"\]\s*>\s*\.modal\s*\{[^}]*animation:\s*pg-drawer-out\s+var\(--dur-fast\)\s+var\(--ease-out-soft\)\s+both\s*;?\s*\}/, '基础/关闭态抽屉直接子 .modal 走 pg-drawer-out var(--dur-fast)');
	assert.match(block, /#modalHost\[data-drawer="true"\]\s*\{[^}]*transition:\s*opacity\s+var\(--dur-fast\)\s+var\(--ease-out-soft\)\s*;?\s*\}/, '抽屉遮罩基础过渡 120ms');
	assert.match(block, /#modalHost\[data-drawer="true"\]\.show\s*\{[^}]*transition-duration:\s*var\(--dur-base\)\s*;?\s*\}/, '抽屉遮罩打开态时长 200ms');
	const closeBody = fnBody(MODAL_HOST, 'function closeModal()', 'const _modalAborters');
	const idxDelete = closeBody.indexOf('delete host.dataset.drawer');
	const idxTimer = closeBody.indexOf('setTimeout');
	assert.ok(idxDelete >= 0 && idxTimer >= 0, 'closeModal 必须保留清理定时器与 data-drawer 清理');
	assert.ok(idxDelete > idxTimer, 'data-drawer 必须在清理定时器内删除（不得在退出动画开始前同步删除）');
	assert.match(closeBody.slice(idxTimer), /delete host\.dataset\.drawer\s*;\s*host\.hidden\s*=\s*true/, '清理回调须先删 data-drawer 再 hidden');
	// 居中弹窗仍走 figma 的 translateY(8px) 过渡，不被本条覆盖
	const figma = fs.readFileSync(path.join(CSS_DIR, 'figma.css'), 'utf8');
	assert.match(figma, /\.modal\s*\{[\s\S]{0,400}?transform:\s*translateY\(8px\);\s*transition:\s*transform\s+\.16s;/, 'figma.css 居中弹窗 transform/transition 不得被改动');
});

test('M152-3 嵌套确认/决策层入场：遮罩 120ms 淡入 + 卡片 200ms 上浮缩放（仅入场）', () => {
	const block = stripComments(motionBlock());
	assert.match(block, /@keyframes\s+pg-scrim-in\s*\{\s*from\s*\{\s*opacity:\s*0;\s*\}\s*to\s*\{\s*opacity:\s*1;\s*\}\s*\}/, 'pg-scrim-in 须为 opacity 0→1');
	assert.match(block, /@keyframes\s+pg-pop-in\s*\{\s*from\s*\{\s*opacity:\s*0;\s*transform:\s*translateY\(6px\)\s+scale\(0\.98\);\s*\}\s*to\s*\{\s*opacity:\s*1;\s*transform:\s*translateY\(0\)\s+scale\(1\);\s*\}\s*\}/, 'pg-pop-in 须为 opacity+translateY(6px)+scale(.98)→identity');
	assert.match(block, /\.mod-decision-overlay\s*\{\s*animation:\s*pg-scrim-in\s+var\(--dur-fast\)\s+var\(--ease-out-soft\)\s+both\s*;?\s*\}/, '.mod-decision-overlay 入场动画');
	assert.match(block, /\.mod-decision-overlay\s+\.modal\.mod-decision-card\s*\{\s*animation:\s*pg-pop-in\s+var\(--dur-base\)\s+var\(--ease-out-soft\)\s+both\s*;?\s*\}/, '嵌套确认卡片入场动画');
	assert.match(MODAL_HOST, /overlay\.className\s*=\s*'mod-decision-overlay'/, 'appConfirm 嵌套层仍使用 .mod-decision-overlay');
	assert.match(MODAL_HOST, /class="modal mod-decision-card"/, 'appConfirm 嵌套卡片仍为 .modal.mod-decision-card');
});

test('M152-4 Toast 使用共享时长/缓动 token（200ms ease-out-soft）', () => {
	assert.match(VISUAL_OVERLAY, /\.toast\s*\{[^}]*transition:\s*opacity\s+var\(--dur-base\)\s+var\(--ease-out-soft\),\s*transform\s+var\(--dur-base\)\s+var\(--ease-out-soft\)\s*;?\s*\}/, 'visual-overlay.css 的 .toast 须覆写 transition 为 var(--dur-base) var(--ease-out-soft)');
});

test('M152-5 reduce 下去除瞬时按压缩放，通配降级规则保持', () => {
	const rb = reduceBlock();
	assert.match(rb, /\*,\s*\*::before,\s*\*::after\s*\{[^}]*animation:\s*none\s*!important;\s*transition:\s*none\s*!important;\s*scroll-behavior:\s*auto\s*!important;/, 'reduce 通配规则原样保留（animation 在 transition 前）');
	assert.match(rb, /button:active:not\(:disabled\)\s*\{\s*transform:\s*none\s*!important;\s*\}/, 'reduce 下须清除 button:active 的瞬时 scale');
	assert.match(VISUAL_OVERLAY, /button:active:not\(:disabled\)\s*\{\s*transform:\s*scale\(0\.985\);\s*\}/, '非 reduce 路径的按压 scale(.985) 必须保留');
	assert.doesNotMatch(rb, /0?\.01ms/, '不得用 0.01ms 瞬跳方案');
});

test('M152-6 新增动效块纪律：仅合成/颜色属性、全部 token 化、有限动画、零新增 backdrop/infinite', () => {
	const block = motionBlock();
	const clean = stripComments(block);
	const names = [...clean.matchAll(/@keyframes\s+([\w-]+)/g)].map(m => m[1]);
	assert.deepEqual(names, ['pg-scrim-in', 'pg-pop-in', 'pg-drawer-in', 'pg-drawer-out'], '新增 keyframes 集合须恰为 4 个');
	assert.doesNotMatch(clean, /\binfinite\b/, '新增动效不得含无限动画（N1/N2 animatedInfinite=0）');
	const forbidden = clean.match(/\b(width|height|top|left|right|bottom|margin|padding|grid-template-columns|filter|backdrop-filter|background-position)\s*:/g) || [];
	assert.deepEqual(forbidden, [], '新增动效块不得出现布局/滤镜/backdrop 属性声明: ' + forbidden.join(','));
	const literalTime = clean.match(/\b\d*\.?\d+(?:ms|s)\b(?!\w)/g) || [];
	assert.deepEqual(literalTime, [], '新增动效块不得写字面时长，必须用 var(--dur-*)');
	assert.doesNotMatch(clean, /!important/, '新增动效块（reduce 块之外）不得使用 !important');
	const animations = [...clean.matchAll(/animation\s*:\s*([^;]+);/g)].map(m => m[1].trim());
	assert.ok(animations.length >= 4, '至少 4 条 animation 声明');
	for (const a of animations) {
		assert.match(a, /^pg-(scrim-in|pop-in|drawer-in|drawer-out)\s+var\(--dur-(fast|base)\)\s+var\(--ease-out-soft\)\s+both$/, 'animation 只允许 4 个新名字 + token + both: ' + a);
	}
	// 新块及四个 CSS 不新增 backdrop-filter 文本（静态门按原始文本计数）
	const bf = (VISUAL_OVERLAY.match(/backdrop-filter\s*:/g) || []).length;
	assert.ok(bf <= 6, `visual-overlay.css backdrop-filter 文本计数 ${bf} 必须 ≤ 6`);
	assert.doesNotMatch(block, /backdrop-filter/, 'motion block 不得出现 backdrop-filter 字样');
});

test('M152-7 入口字节守卫（LF 口径）：JS ≤ 1,000,000、CSS ≤ 407,159、新增动效块 ≤ 2,500 B', () => {
	const html = fs.readFileSync(path.join(UI_DIR, 'index.html'), 'utf8');
	const rels = new Set();
	for (const m of html.matchAll(/<(?:script|link|img)\b[^>]*?(?:src|href)=["']([^"']+)["']/gi)) {
		const rel = m[1];
		if (/^[a-z][a-z0-9+.-]*:/i.test(rel) || rel.startsWith('//')) continue;
		rels.add(rel.split(/[?#]/)[0].replace(/^\.?\//, ''));
	}
	let js = 0, css = 0;
	for (const rel of rels) {
		const p = path.join(UI_DIR, rel);
		if (!fs.existsSync(p) || !fs.statSync(p).isFile()) continue;
		if (rel.endsWith('.js')) js += lfBytes(p);
		else if (rel.endsWith('.css')) css += lfBytes(p);
	}
	assert.ok(js <= 1000000, `入口 JS（LF 口径）${js} B 超过 1,000,000 B`);
	assert.ok(css <= 407159, `入口 CSS（LF 口径）${css} B 超过 407,159 B`);
	const blockBytes = Buffer.byteLength(motionBlock().replace(/\r\n/g, '\n'), 'utf8');
	assert.ok(blockBytes <= 2500, `v1.5.2 motion block ${blockBytes} B 超过 2,500 B 上限`);
});

test('M152-8 既有不变量保持：focus-visible / 四层零 0.01ms 与 translateY(-2px) / hover 抬升仍在', () => {
	assert.match(VISUAL_OVERLAY, /:focus-visible\s*\{[\s\S]{0,160}?outline:\s*2px solid var\(--accent\)/, ':focus-visible 焦点环规则保持');
	for (const file of CSS_FILES) {
		const clean = stripComments(fs.readFileSync(path.join(CSS_DIR, file), 'utf8'));
		assert.doesNotMatch(clean, /0?\.01ms/, file + ' 不得出现 0.01ms 瞬跳');
		assert.doesNotMatch(clean, /translateY\(\s*-2px\s*\)/, file + ' 不得出现 translateY(-2px)');
	}
	assert.match(VISUAL_OVERLAY, /\.mod-card:hover\s*\{[\s\S]*?transform:\s*translateY\(-1px\);/, 'hover -1px 抬升契约保持');
	assert.match(VISUAL_OVERLAY, /\.news-full-card:hover\s*\{[\s\S]*?transform:\s*translateY\(-1px\);/, 'hover -1px 抬升契约保持（新闻卡）');
});
