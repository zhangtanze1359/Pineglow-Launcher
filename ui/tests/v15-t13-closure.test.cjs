'use strict';
/*
 * v15-t13-closure.test.cjs —— #30 / T-13 遗留 L-01（顶栏动作收敛）与 L-05（侧栏环境摘要卡）硬断言
 * 覆盖：
 *   1) 静态结构：顶栏只保留一个 #btnTopbarMenu 图标按钮（32×32、aria-haspopup/expanded/controls），
 *      旧 4 个 icon-btn 与 #btnQuickOpen 不再静态渲染；菜单 DOM 仅打开时动态创建；
 *   2) 菜单行为：5 个既有动作（快速操作/折叠-展开侧栏/音效/恢复区/打开目录）通过菜单到达，
 *      aria-expanded、方向键/Home/End、Esc 关闭并归还焦点、动作分发；
 *   3) 环境摘要卡：.rail-foot 呈现当前实例、加载器·版本、Java·vendor、自动/固定内存与内存条，
 *      空实例/无 Java 占位，保留 #crumbInst/#crumbEnv/#railJava/#railMem/#railMemBar/#shellVersion 与语言按钮；
 *   4) 预算：菜单/环境卡不新增 backdrop-filter、不改 CSS 阈值；i18n 中英 key 齐备。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { liveLauncher } = require('./helpers/live-launcher.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const HTML = read('ui/index.html');
const OVERLAY = read('ui/css/visual-overlay.css');
const SIDEBAR = read('ui/js/sidebar-instances.js');
const LAUNCHER = read('ui/js/launcher.js');
const I18N = read('ui/js/i18n.js');
const FMAP = read('docs/feature-map.md');

test('T13C-1: L-01 静态契约（单菜单按钮/旧按钮退休/动态菜单/热区/aria/键盘）', () => {
	const top = HTML.slice(HTML.indexOf('<header'), HTML.indexOf('</header>'));
	assert.equal((top.match(/class="icon-btn/g) || []).length, 1, '顶栏只应保留 1 个 .icon-btn');
	assert.match(top, /id="btnTopbarMenu"[^>]*aria-haspopup="menu"[^>]*aria-expanded="false"[^>]*aria-controls="topbarMenu"/, '菜单按钮必须具备菜单 ARIA 关系');
	assert.doesNotMatch(HTML, /id="(?:btnMenu|btnQuickOpen|btnSound|btnRecoverArea|btnOpenFolder)"/, '旧顶栏按钮/命令触发必须退出静态 DOM');
	assert.match(OVERLAY, /\.title-bar \.pg-top-actions \.icon-btn\{width:32px;height:32px;/, '菜单按钮热区 ≥32×32');
	assert.match(OVERLAY, /\.pg-top-menu\{[^}]*z-index:var\(--z-menu\)/, '菜单层级走 --z-menu');
	assert.match(OVERLAY, /\.pg-top-menu-item\{[^}]*height:34px;/, '菜单项热区 ≥32px');
	const menuCss = (OVERLAY.match(/\.pg-top-menu[^{]*\{[^}]*\}/g) || []).join(';');
	assert.doesNotMatch(menuCss, /backdrop-filter/, '新菜单不得新增 backdrop-filter（≤6 红线）');
	assert.match(SIDEBAR, /menuEl = document\.createElement\('div'\)[\s\S]*?document\.body\.appendChild\(menuEl\)/, '菜单 DOM 必须打开时动态创建');
	assert.match(SIDEBAR, /menuEl\.remove\(\)/, '菜单关闭时必须移除 DOM');
	assert.match(SIDEBAR, /id: 'palette'[\s\S]*?id: 'collapse'[\s\S]*?id: 'sound'[\s\S]*?id: 'recover'[\s\S]*?id: 'folder'/, '5 个既有动作必须全部进入菜单');
	assert.match(SIDEBAR, /key === 'Escape'[\s\S]*?closeMenu\(true\)/, 'Esc 必须关闭并归还焦点');
	assert.match(SIDEBAR, /key === 'ArrowDown'[\s\S]*?focusItem\(menuIndex \+ 1\)/, '方向键导航必须可用');
	assert.match(FMAP, /#btnTopbarMenu/, 'feature-map 必须登记新顶栏菜单入口');
	assert.match(FMAP, /data-topbar-action/, 'feature-map 必须登记菜单项路径');
});

test('T13C-2: L-05 静态契约（.rail-foot 环境摘要卡/空态/保留稳定钩子/i18n）', () => {
	const foot = HTML.slice(HTML.indexOf('<div class="sidebar-footer rail-foot"'), HTML.indexOf('</aside>'));
	for (const id of ['crumbInst', 'crumbEnv', 'railJava', 'railMem', 'railMemBar', 'shellVersion', 'btnLangZh', 'btnLangEn']) {
		assert.match(foot, new RegExp(`id="${id}"`), `环境摘要卡缺少稳定钩子 #${id}`);
	}
	assert.match(foot, /class="mem-bar"[^>]*aria-hidden="true"/, '内存条应装饰性 aria-hidden');
	assert.doesNotMatch(foot, />\s*Pineglow\s*</, '侧栏底部不得保留 Pineglow 占位');
	assert.match(OVERLAY, /\.mem-bar\{height:4px;/, '内存条高度走规范 4px');
	assert.match(OVERLAY, /\.mem-bar i\{[^}]*var\(--accent-deep\),var\(--accent\)/, '内存条使用 accent 渐变');
	assert.match(LAUNCHER, /t\('shell\.noInstance'\)/, '空实例必须显示占位文案');
	assert.match(LAUNCHER, /t\('shell\.noJava'\)/, '无 Java 必须显示占位文案');
	assert.match(LAUNCHER, /t\('shell\.memoryAuto', \{ n: memGb \}\)/, '自动内存应显示 自动 X GB');
	assert.match(LAUNCHER, /getElementById\('railJava'\)/, 'updateShell 必须更新 Java 摘要');
	assert.match(LAUNCHER, /getElementById\('railMemBar'\)/, 'updateShell 必须更新内存条');
	for (const key of ['shell.moreActions', 'shell.topMenu', 'shell.expandSidebar', 'shell.envSummary', 'shell.noInstance', 'shell.noJava', 'shell.memoryAuto', 'shell.memoryFixed']) {
		assert.match(I18N, new RegExp(`'${key.replace('.', '\\.')}'`), `i18n 缺少 ${key}`);
	}
});

test('T13C-3: L-01 菜单行为（冷启无菜单 DOM、5 动作、aria-expanded、键盘/Esc 焦点归还、动作分发）', async () => {
	const app = liveLauncher();
	const doc = app.document;
	const appShell = doc.createElement('div'); appShell.id = 'appShell'; doc.body.appendChild(appShell);
	const trigger = doc.createElement('button');
	trigger.id = 'btnTopbarMenu';
	trigger.className = 'icon-btn pg-top-menu-btn';
	trigger.setAttribute('aria-haspopup', 'menu');
	trigger.setAttribute('aria-expanded', 'false');
	trigger.setAttribute('aria-controls', 'topbarMenu');
	doc.body.appendChild(trigger);
	app.ctx.SG.sidebarInstances.wire();
	const menu = app.ctx.SG.topbarMenu;
	assert.ok(menu, '必须暴露 SG.topbarMenu');
	assert.equal(doc.getElementById('topbarMenu'), null, '冷启/未打开时不得存在菜单 DOM');
	assert.equal(trigger.getAttribute('aria-expanded'), 'false');

	await app.click(trigger);
	assert.equal(menu.isOpen(), true);
	assert.equal(trigger.getAttribute('aria-expanded'), 'true');
	const menuEl = doc.getElementById('topbarMenu');
	assert.ok(menuEl, '打开后必须动态创建菜单');
	assert.equal(menuEl.getAttribute('role'), 'menu');
	const items = menuEl.querySelectorAll('[data-topbar-action]');
	assert.equal(items.map(i => i.getAttribute('data-topbar-action')).join(','), 'palette,collapse,sound,recover,folder');
	assert.equal(items.length, 5);
	assert.equal(items[0]._focused, true, '打开后焦点应落到第一项');

	items[0].dispatchEvent('keydown', { key: 'ArrowDown' });
	assert.equal(items[1]._focused, true, 'ArrowDown 应移动焦点');
	items[1].dispatchEvent('keydown', { key: 'End' });
	assert.equal(items[4]._focused, true, 'End 应跳到末项');
	items[4].dispatchEvent('keydown', { key: 'Home' });
	assert.equal(items[0]._focused, true, 'Home 应回到首项');
	items[0].dispatchEvent('keydown', { key: 'Escape' });
	assert.equal(menu.isOpen(), false, 'Esc 应关闭菜单');
	assert.equal(doc.getElementById('topbarMenu'), null, '关闭后应移除菜单 DOM');
	assert.equal(trigger.getAttribute('aria-expanded'), 'false');
	assert.equal(trigger._focused, true, 'Esc 关闭后焦点必须归还触发按钮');

	// 动作分发：palette / collapse / sound / recover / folder
	let palette = 0, recover = 0, folder = null;
	app.ctx.SG.openPalette = () => { palette++; };
	app.ctx.SG.openRecoveryForSelected = () => { recover++; };
	const oldFolder = app.ctx.SG.api.openInstanceDirectory;
	app.ctx.SG.api.openInstanceDirectory = async (id) => { folder = id; };
	app.T.setSelectedInstanceId('b');

	await app.click(trigger);
	await app.click(doc.getElementById('topbarMenu-palette'));
	assert.equal(palette, 1, 'palette 菜单项应打开命令面板');
	assert.equal(menu.isOpen(), false, '执行动作后菜单应关闭');
	assert.equal(trigger._focused, true, '动作执行后焦点应回到触发按钮');

	await app.click(trigger);
	await app.click(doc.getElementById('topbarMenu-collapse'));
	assert.equal(appShell.classList.contains('nav-collapsed'), true, '折叠动作应切换侧栏折叠');
	await app.click(trigger);
	assert.match(doc.getElementById('topbarMenu').innerHTML, /展开侧边栏/, '折叠后菜单项应切换为展开侧栏');
	await app.click(doc.getElementById('topbarMenu-collapse'));
	assert.equal(appShell.classList.contains('nav-collapsed'), false, '再次触发应展开侧栏');

	await app.click(trigger);
	await app.click(doc.getElementById('topbarMenu-sound'));
	assert.equal(menu.isSoundOn(), true, '音效动作应切换状态');
	await app.click(trigger);
	assert.match(doc.getElementById('topbarMenu').innerHTML, /音效：开/, '音效菜单项应反映开启状态');

	await app.click(doc.getElementById('topbarMenu-recover'));
	assert.equal(recover, 1, '恢复区动作应可达');

	await app.click(trigger);
	await app.click(doc.getElementById('topbarMenu-folder'));
	await new Promise(r => setTimeout(r, 5));
	assert.equal(folder, 'b', '打开目录动作应到达所选实例');
	app.ctx.SG.api.openInstanceDirectory = oldFolder;
});

test('T13C-4: L-05 环境摘要行为（实例/加载器/版本/Java/内存/空态）', async () => {
	const app = liveLauncher();
	const doc = app.document;
	const mk = (tag, id) => { const el = doc.createElement(tag); el.id = id; doc.body.appendChild(el); return el; };
	const crumbInst = mk('span', 'crumbInst'), crumbEnv = mk('strong', 'crumbEnv');
	const railJava = mk('span', 'railJava'), railMem = mk('strong', 'railMem');
	const railMemBar = mk('i', 'railMemBar'), shellVersion = mk('strong', 'shellVersion');
	app.T.setState({
		config: { appVersion: '9.9.9', maxMemoryMb: 4096, useAutoMemory: true, selectedInstanceId: 'b', accountMode: 'offline' },
		instances: [{ id: 'b', name: 'Instance B', version: '1.21.1', loader: 'Fabric', maxMemoryMb: 2048 }],
		accounts: [],
		java: [{ versionMajor: 21, vendor: 'Oracle', valid: true }, { versionMajor: 17, vendor: 'Oracle', valid: false }],
	});
	app.T.setSelectedInstanceId('b');
	await app.go('installations');
	assert.equal(crumbInst.textContent, 'Instance B');
	assert.equal(crumbEnv.textContent, 'Fabric · 1.21.1');
	assert.equal(railJava.textContent, 'Java 21 · Oracle');
	assert.equal(railMem.textContent, '自动 2 GB');
	assert.equal(railMemBar.style.width, '25%');
	assert.equal(shellVersion.textContent, 'v9.9.9');

	app.T.setState({
		config: { appVersion: '9.9.9', maxMemoryMb: 8192, useAutoMemory: false, selectedInstanceId: '', accountMode: 'offline' },
		instances: [], accounts: [], java: [],
	});
	app.T.setSelectedInstanceId(null);
	await app.go('installations');
	assert.equal(crumbInst.textContent, '未选择实例', '空实例态必须显示占位');
	assert.equal(crumbEnv.textContent, '—');
	assert.equal(railJava.textContent, 'Java 未检测');
	assert.equal(railMem.textContent, '8 GB');
	assert.equal(railMemBar.style.width, '100%');
});
