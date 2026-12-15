'use strict';
/*
 * v15-design-walkthrough.test.cjs — T-13 基座设计走查的可执行守卫
 * ---------------------------------------------------------------------------
 * 把本次走查确认并修复的基座偏差钉成断言，避免回潮：
 *   W1 顶栏品牌字标：mockup 01/03 §9.1（单行 14px「松光启动器」+ 版本，无重复副名）
 *   W2 顶栏导航/侧栏筛选：0 计数不显示（防导航溢出裁切）、右区 gap 4px、导航项 padding 0 8px、
 *      侧栏筛选 flex-wrap 且不 ellipsis、非实例页不再输出占位 'Pineglow'
 *   W3 浮层/间距/浅色：实例速览抽屉 top/bottom 18px 全高（mockup 05）、content-panel 22/28/28、
 *      首页下载空态走共享 --card-2（修复浅色派生 --input2 变灰）
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const HTML = read('ui/index.html');
const OVERLAY = read('ui/css/visual-overlay.css');
const REDESIGN = read('ui/css/redesign.css');
const LAUNCHER = read('ui/js/launcher.js');

test('V15-W1: 顶栏品牌字标与 mockup 01 对齐（单行 14px 松光启动器 + 版本，无旧副名）', () => {
	assert.match(HTML, /<span class="brand-name">松光启动器<\/span>/, '品牌字标应为单行「松光启动器」');
	assert.doesNotMatch(HTML, /class="brand-sub"/, '旧 brand-sub 重复副名应移除');
	assert.match(OVERLAY, /\.brand-name\{font-size:14px;letter-spacing:\.01em;\}/, 'v1.5 顶栏品牌字标应为 14px');
});

test('V15-W2: 顶栏导航/侧栏筛选走查修复不回潮（0 计数隐藏、右区与导航宽度、筛选不截断、无占位）', () => {
	assert.match(LAUNCHER, /e\.hidden=!\(n>0\);if\(n>0\)e\.textContent=String\(n\);/, '导航计数为 0 时必须隐藏，避免撑宽顶栏裁切末项');
	assert.doesNotMatch(LAUNCHER, /: 'Pineglow';/, '非实例页不得输出占位文案 Pineglow');
	assert.match(LAUNCHER, /if \(env\) env\.textContent = inst \?/, '侧栏底部环境值应显示当前实例的加载器与版本');
	assert.match(OVERLAY, /\.title-bar \.pg-top-actions\{[^}]*gap:4px;/, '顶栏右区在 4 个图标按钮下用 4px gap 控宽');
	assert.match(OVERLAY, /\.title-bar \.nav-pills \.nav-item\{[^}]*padding:0 8px;/, '顶栏导航项 padding 0 8px 以容纳 7 项 + 计数');
	assert.match(OVERLAY, /\.pg-side \.pg-side-seg\{[^}]*display:flex;flex-wrap:wrap;/, '侧栏加载器筛选应可换行');
	assert.match(OVERLAY, /\.pg-side \.pg-side-seg button\{[^}]*overflow:visible;text-overflow:clip;/, '筛选按钮不得 ellipsis 截断（NeoForge 完整显示）');
});

test('V15-W3: 实例速览全高、主区 padding 与浅色空态走查修复不回潮', () => {
	assert.match(OVERLAY, /\.modal\.pg-inspector\{[^}]*height:calc\(100vh - 36px\);max-height:calc\(100vh - 36px\);margin:18px 20px;/, '实例速览应 top/bottom 18px 全高（mockup 05）');
	assert.match(OVERLAY, /\.content-panel\{[^}]*padding:22px 28px 28px;/, '主内容区 padding 应为 22/28/28（03 §4.2）');
	const re = /#homeDownloadQueue:has\(> p\.ui-muted:only-child\)\s*\{[^}]*background:\s*var\(--card-2\);/;
	assert.match(OVERLAY, re, '首页下载空态应使用共享 --card-2（浅色不再被 --input2 派生变灰）');
	assert.match(REDESIGN, re, 'redesign.css 同类空态规则也必须使用 --card-2');
});
