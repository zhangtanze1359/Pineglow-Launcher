'use strict';
/*
 * v2 启动路径 render 合批断言（t40）
 * ---------------------------------------------------------------------------
 * 契约：selectInstance 启动分支在所有数据 await 完成后，通过唯一的
 * commitSelectionRender() 提交首屏；renderStage 在启动路径只调用 1 次，
 * loadInitialState 不得在 await 之间写账号/版本号等首屏节点。
 * 这里用静态结构断言（不启动浏览器），防止回退成「多个 await 之间分别 render」。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const shell = fs.readFileSync(path.join(ROOT, 'ui/v2/v2-shell.js'), 'utf8');

function blockBetween(startMarker, endMarker) {
	const start = shell.indexOf(startMarker);
	assert.ok(start >= 0, '缺少代码锚点: ' + startMarker);
	const end = shell.indexOf(endMarker, start);
	assert.ok(end > start, '缺少结束锚点: ' + endMarker);
	return shell.slice(start, end);
}

test('STARTUP-1: 启动路径单次提交，renderStage 只调用一次', () => {
	const selectBlock = blockBetween('async function selectInstance(', 'function commitSelectionRender()');
	const commitBlock = blockBetween('function commitSelectionRender()', '/* ================= 侧栏渲染');

	// selectInstance 只在数据齐备后调用一次提交入口
	assert.equal((selectBlock.match(/commitSelectionRender\(\)/g) || []).length, 1, 'selectInstance 必须只调用一次 commitSelectionRender');
	assert.equal((selectBlock.match(/renderStage\(\)/g) || []).length, 0, 'selectInstance 不得在 await 之间直接 renderStage');
	assert.ok(selectBlock.indexOf('await Promise.all') >= 0, '必须先 await 数据');
	assert.ok(selectBlock.indexOf('await Promise.all') < selectBlock.indexOf('commitSelectionRender()'), '提交必须发生在数据 await 之后');

	// 唯一提交点内部只调 renderStage 一次，且首屏各子树各写一次
	assert.equal((commitBlock.match(/renderStage\(\)/g) || []).length, 1, 'commitSelectionRender 内 renderStage 必须恰好 1 次');
	assert.equal((commitBlock.match(/renderSidebarNav\(\)/g) || []).length, 1, '侧栏导航只提交一次');
	assert.equal((commitBlock.match(/renderSidebarInstances\(\)/g) || []).length, 1, '实例清单只提交一次');
	assert.equal((commitBlock.match(/renderBreadcrumb\(\)/g) || []).length, 1, '面包屑只提交一次');
});

test('STARTUP-2: loadInitialState 不直接渲染视图（交给单点提交）', () => {
	const initialBlock = blockBetween('async function loadInitialState()', 'function normalizeModItem');
	assert.equal((initialBlock.match(/renderStage\(\)/g) || []).length, 0, 'loadInitialState 不得直接 renderStage');
	assert.ok(initialBlock.indexOf('await selectInstance(') >= 0, 'loadInitialState 必须交给 selectInstance 单点提交');
});

test('STARTUP-3: 禁止用隐藏 UI 降低布局轮次', () => {
	const startupBlocks = blockBetween('async function loadInitialState()', '/* ================= 侧栏渲染');
	assert.equal(/content-visibility\s*:\s*hidden/.test(startupBlocks), false, '启动路径不得用 content-visibility:hidden 先藏后显');
	assert.equal(/display\s*:\s*none/.test(startupBlocks), false, '启动路径不得用 display:none 先藏后显');
});
