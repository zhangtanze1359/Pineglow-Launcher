'use strict';
/*
 * 2026-12-03 UI 收尾：契约测试
 * --------------------------------------------------------------------------
 * 覆盖本轮已交付、且容易被后续改版改回去的五处：
 *   1. 实例子页签计数（worlds / servers / 当前实例 Mod 数）
 *   2. 存档页、服务器页只保留一个页头（不再 page-head + list-panel-head 双标题）
 *   3. 实例「⋯」与首页「更多启动选项」使用锚定菜单层，不再回退居中弹窗
 *   4. 实例设置 / Mod / 恢复区仍走抽屉地基，图标不再被转义成文本
 *   5. 顶栏「恢复区」优先打开选中实例的恢复区
 *
 * 边界：静态契约 + 可观察源码结构，不声称真实 WebView2 渲染。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const LAUNCHER = ['modal-host.js','diagnostics.js','mods-packs.js','views-launch.js','launcher.js'].map(f => fs.readFileSync(path.join(ROOT, 'ui', 'js', f), 'utf8')).join('\n');
const SIDEBAR = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'sidebar-instances.js'), 'utf8');
const ISET = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'instance-settings.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'ui', 'css', 'redesign.css'), 'utf8');

function blockOf(source, startMarker, endMarker) {
	const start = source.indexOf(startMarker);
	assert.notEqual(start, -1, `缺少起点：${startMarker}`);
	const end = source.indexOf(endMarker, start + startMarker.length);
	assert.notEqual(end, -1, `缺少终点：${endMarker}`);
	return source.slice(start, end);
}

test('页签计数：三个来源都接到 tab-count，且不在 worlds/servers 页重复拉取当前列表', () => {
	const tabs = blockOf(LAUNCHER, 'function instSubTabsHtml(', 'function bindInstSubTabs(');
	assert.match(tabs, /data-subtab-count="\$\{k\}"/, '每个页签都要有计数占位');
	assert.match(tabs, /class="tab-count"/, '计数节点使用 tab-count 样式');

	const sync = blockOf(LAUNCHER, 'function syncInstTabCounts(', 'async function refreshInstTabCounts(');
	for (const key of ['worlds', 'servers', 'content']) {
		assert.match(sync, new RegExp(`${key}:`), `计数来源缺少 ${key}`);
	}

	const bind = blockOf(LAUNCHER, 'function bindInstSubTabs(', 'async function goTo(');
	assert.match(bind, /activeTab === 'home'/, '只有首页需要补拉计数，避免列表页重复请求');
	assert.match(bind, /syncInstTabCounts\(\)/, '非首页直接同步已有计数');

	const worlds = blockOf(LAUNCHER, 'async function renderWorlds(', 'function renderSaveRecoveryList(');
	assert.match(worlds, /navigationCounts\.worlds = worlds\.length; syncInstTabCounts\(\)/,
		'存档列表加载成功后必须同步计数');
	const servers = blockOf(LAUNCHER, 'async function renderServers(', 'async function renderDownloads(');
	assert.match(servers, /navigationCounts\.servers = servers\.length; syncInstTabCounts\(\)/,
		'服务器列表加载成功后必须同步计数');
});

test('单页头：存档页与服务器页各只有一个 list-heading，且副标题在页头内', () => {
	const worlds = blockOf(LAUNCHER, 'async function renderWorlds(', 'function renderSaveRecoveryList(');
	assert.doesNotMatch(worlds, /class="page-head"/, '存档页不得再出现旧页头');
	assert.equal((worlds.match(/class="list-panel-head"/g) || []).length, 1, '存档页只能有一个列表页头');
	assert.match(worlds, /<div class="list-heading"><h2>\$\{esc\(t\('worlds\.title'\)\)\}<\/h2><p>\$\{esc\(t\('worlds\.subtitle'\)\)\}<\/p><\/div>/,
		'存档页标题与副标题必须在同一页头内');

	const servers = blockOf(LAUNCHER, 'async function renderServers(', 'async function renderDownloads(');
	assert.doesNotMatch(servers, /class="page-head"/, '服务器页不得再出现旧页头');
	assert.equal((servers.match(/class="list-panel-head"/g) || []).length, 1, '服务器页只能有一个列表页头');
	assert.match(servers, /<div class="list-heading"><h2>\$\{esc\(t\('servers\.title'\)\)\}<\/h2><p>\$\{esc\(t\('servers\.subtitle'\)\)\}<\/p><\/div>/,
		'服务器页标题与副标题必须在同一页头内');
	assert.match(servers, /class="list-panel-actions"/, '搜索与添加按钮要收进页头动作区');
});

test('锚定菜单：实例「⋯」与启动「▾」共用菜单层，且保留删除按钮原有的忙态语义', () => {
	const menu = blockOf(LAUNCHER, 'function openInstanceMenu(', 'function openLaunchMenu(');
	assert.match(menu, /function openInstanceMenu\(inst, anchor\)/, '实例菜单必须接收锚点');
	assert.match(menu, /openMenuPanel\(anchor,/, '实例菜单必须走菜单层');
	assert.doesNotMatch(menu, /openModal\(/, '实例菜单不得回退成居中弹窗');
	const registry = blockOf(LAUNCHER, 'const INSTANCE_ACTIONS = [', 'function instanceMenuItemsHtml(');
	for (const id of ['mSettings', 'mDuplicate', 'mLoader', 'mRepair', 'mMods', 'mDiagnose', 'mBisect', 'mRecovery', 'mCancel', 'mDel']) {
		assert.match(registry, new RegExp(`menuId: '${id}'`), `动作注册表缺少菜单项 ${id}`);
	}
	assert.match(menu, /document\.getElementById\('mDel'\)\.onclick = async \(\) => \{/,
		'删除按钮的忙态入口不能被改写掉');
	assert.match(menu, /if \(delBtn\.disabled\) return;/, '删除请求在飞行中必须忽略重复点击');

	const launch = blockOf(LAUNCHER, 'function openLaunchMenu(', 'async function runPrelaunchCheckOnly(');
	assert.match(launch, /openMenuPanel\(anchor,/, '启动菜单必须走菜单层');
	for (const id of ['lmCheck', 'lmSettings', 'lmLogs', 'lmFolder']) {
		assert.match(launch, new RegExp(`id="${id}"`), `启动菜单缺少真实动作 ${id}`);
	}
	assert.doesNotMatch(launch, /offline|simulateCrash|diagnosticBundle/i, '不得伪造不存在的启动动作');
	assert.match(LAUNCHER, /#btnHomeInstances'\)\?\.addEventListener\('click', e => \{/,
		'首页「⋯ 更多」必须接实例菜单');
	assert.match(LAUNCHER, /openInstanceMenu\(inst, e\.currentTarget\)/, '首页实例菜单必须以按钮为锚点');
	assert.match(LAUNCHER, /#launchMore'\)\?\.addEventListener\('click', e => \{/,
		'首页「▾」必须接启动菜单');
	assert.match(LAUNCHER, /openLaunchMenu\(inst, e\.currentTarget\)/, '启动菜单必须以按钮为锚点');
});

test('抽屉地基：实例设置、Mod、恢复区共用规则，SVG 图标不再被转义', () => {
	assert.match(CSS, /#modalHost\[data-drawer="true"\]/, '缺少抽屉定位规则');
	assert.match(CSS, /\.drawer-head\s*\{/, '缺少抽屉头布局');
	assert.match(CSS, /\.drawer-body\s*\{/, '缺少抽屉正文滚动区');
	assert.match(CSS, /\.inst-menu-panel\s*\{/, '缺少锚定菜单面板样式');

	assert.doesNotMatch(ISET, /esc\(D\.uiIcon\(/, '实例设置不得把 SVG 图标转义成文本');
	assert.match(ISET, /host\.dataset\.drawer = 'true'/, '实例设置必须标记为抽屉');
	assert.match(LAUNCHER, /async function openRecoveryPanel\(inst, drawer = true, context\)/,
		'恢复区默认应走抽屉');
	assert.match(LAUNCHER, /host\.dataset\.drawer = 'true'/, 'Mod 管理必须标记为抽屉');
});

test('恢复入口：顶栏按钮优先打开选中实例的恢复区，而不是只跳实例页', () => {
	assert.match(SIDEBAR, /SG\.openRecoveryForSelected/, '顶栏恢复区必须调用恢复区入口');
	assert.match(LAUNCHER, /function openRecoveryForSelected\(\)/, '缺少 openRecoveryForSelected');
	const fn = blockOf(LAUNCHER, 'function openRecoveryForSelected()', 'SG.openRecoveryForSelected');
	assert.match(fn, /selectedInstanceId/, '入口必须读取当前选中实例');
	assert.match(fn, /openRecoveryPanel\(inst\)/, '入口必须真正打开恢复区面板');
	assert.match(fn, /先选择一个实例/, '没有选中实例时必须给出提示');
});
