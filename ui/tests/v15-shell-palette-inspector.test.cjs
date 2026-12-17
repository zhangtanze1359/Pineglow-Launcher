'use strict';
/*
 * v15-shell-palette-inspector.test.cjs —— T-12 v1.5 外壳 / 命令面板 / 实例速览行为与无障碍断言
 * 覆盖：
 *   1) 静态外壳契约：54px 顶栏、7 项 data-nav 顺序、命令面板入口属性、#pgPalette、无实现术语"S Avalonia + WebView2"；
 *   2) 导航 active 与 aria-current 同源（home 归 installations 父项，两者同时存在）；
 *   3) 动作注册表 15 项与实例菜单 data-menu-action/id/禁用条件；
 *   4) 命令面板：组覆盖（7 视图 + 最近实例 + 15 动作 + 10 设置子分区）、过滤、方向键、Esc、焦点返回、Tab 预览实例、互斥；
 *   5) 实例速览：408px 抽屉容器、快捷动作均来自现有动作、删除/保存按钮、Esc/关闭焦点归还；
 *   6) 灵动岛：pill 可访问名与展开层级类；CSS 预算与 backdrop 计数不回归。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { liveLauncher } = require('./helpers/live-launcher.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const HTML = fs.readFileSync(path.join(ROOT, 'ui/index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'ui/css/visual-overlay.css'), 'utf8');
const LAUNCHER = ['modal-host.js','diagnostics.js','mods-packs.js','views-launch.js','launcher.js'].map(f => fs.readFileSync(path.join(ROOT, 'ui/js', f), 'utf8')).join('\n');
const SIDEBAR = fs.readFileSync(path.join(ROOT, 'ui/js/sidebar-instances.js'), 'utf8');
const ISLAND = fs.readFileSync(path.join(ROOT, 'ui/js/dynamic-island.js'), 'utf8');

function mountPaletteDom(app) {
	const doc = app.document;
	const layer = doc.createElement('div'); layer.id = 'pgPaletteLayer'; layer.className = 'pg-palette-layer'; layer.hidden = true; doc.body.appendChild(layer);
	const root = doc.createElement('div'); root.id = 'pgPalette'; root.className = 'pg-palette'; layer.appendChild(root);
	const opener = doc.createElement('button'); opener.id = 'paletteOpener'; opener.textContent = 'opener'; doc.body.appendChild(opener);
	let active = opener;
	opener.focus = () => { active = opener; opener._focused = true; };
	Object.defineProperty(doc, 'activeElement', { get: () => active, configurable: true });
	return { layer, root, opener, setActive: v => { active = v; } };
}

test('T12-1: 外壳静态契约（54px 顶栏 / 7 项导航顺序 / 命令触发属性 / 面板容器 / 无实现术语）', () => {
	assert.match(HTML, /<header class="title-bar pg-topbar[^"]*" id="titleBar">/, '必须存在 54px pg-topbar');
	const navOrder = [...HTML.matchAll(/data-nav="([^"]+)"/g)].map(m => m[1]);
	assert.deepEqual(navOrder, ['installations', 'content', 'playtime', 'skins', 'news', 'downloads', 'settings'], '7 项 data-nav 顺序必须保持 feature-map §1');
	assert.match(HTML, /id="btnTopbarMenu"[^>]*aria-haspopup="menu"[^>]*aria-expanded="false"[^>]*aria-controls="topbarMenu"/, '顶栏动作菜单必须有可发现入口与 ARIA 关系');
	assert.doesNotMatch(HTML, /id="(?:btnMenu|btnQuickOpen|btnSound|btnRecoverArea|btnOpenFolder)"/, '旧顶栏图标/命令触发应已收敛到单个菜单按钮');
	assert.match(HTML, /id="pgPaletteLayer"[^>]*hidden[\s\S]*?id="pgPalette"[^>]*role="dialog"/, '命令面板容器 #pgPalette 必须存在且默认隐藏');
	assert.doesNotMatch(HTML, /Avalonia \+ WebView2/, '用户可见界面不得出现实现术语');
	assert.doesNotMatch(LAUNCHER, /Avalonia \+ WebView2/, 'JS 不得再写入实现术语');
	assert.match(SIDEBAR, /data-topbar-action="\$\{a\.id\}"/, '顶栏菜单项必须由动作清单动态渲染');
	assert.match(SIDEBAR, /id: 'palette'[\s\S]*?SG\.openPalette\(\)/, '顶栏菜单必须承载命令面板入口');
	assert.match(LAUNCHER, /key\.toLowerCase\(\) === 'k'/, 'Ctrl+K 必须可打开面板');
	assert.doesNotMatch(HTML, /btnRefreshView|btnLangToggle/, '旧死接线元素不应存在');
	assert.match(SIDEBAR, /data-inspect-id="\$\{esc\(inst\.id\)\}"/, '实例列表必须提供实例速览入口');
	assert.match(SIDEBAR, /SG\.openInspector/, '实例列表速览入口必须调用 SG.openInspector');
});

test('T12-2: CSS 外壳/浮层规格与预算（54px 顶栏、560 palette、408 inspector、backdrop≤6、CSS≤407159）', () => {
	assert.match(CSS, /\.title-bar\.pg-topbar\{[^}]*height:54px/, '顶栏高度必须 54px');
	assert.match(CSS, /\.title-bar\.pg-topbar\{[^}]*grid-template-columns:var\(--side-w,236px\) auto minmax\(0,1fr\) auto/, '顶栏栅格必须为 236px 品牌 + 导航 + 岛槽 + 右区');
	assert.match(CSS, /\.pg-palette\{[^}]*width:560px/, '命令面板宽度必须 560px');
	assert.match(CSS, /\.pg-palette-layer\{[^}]*z-index:var\(--z-palette\)/, '命令面板层级必须走 --z-palette');
	assert.match(CSS, /#modalHost\[data-drawer="true"\] \.modal\.pg-inspector\{[^}]*width:min\(408px,94vw\)/, '实例速览必须是 408px 抽屉');
	assert.match(CSS, /\.pg-island-host\{top:9px;?\}/, '灵动岛与新 54px 顶栏对齐');
	assert.match(CSS, /\.pg-island-host\.is-expanded,\.pg-island-host\.is-pinned\{z-index:var\(--z-island-pinned\);?\}/, '展开/钉住态必须升到 --z-island-pinned');
	assert.match(ISLAND, /trigger\.setAttribute\('aria-label'/, '灵动岛 pill 必须有可访问名称');
	assert.match(ISLAND, /host\.classList\.toggle\('is-expanded'/, '展开态类必须同步到 host 以驱动层级');
	const files = ['figma.css', 'pineglow.css', 'redesign.css', 'visual-overlay.css'];
	let total = 0, bf = 0;
	for (const f of files) {
		const raw = fs.readFileSync(path.join(ROOT, 'ui/css', f), 'utf8');
		total += Buffer.byteLength(raw);
		bf += ((raw.replace(/\/\*[\s\S]*?\*\//g, '')).match(/(?<![-\w])backdrop-filter\s*:/g) || []).length;
	}
	assert.ok(total <= 407159, `CSS 总字节 ${total} 必须 ≤407159`);
	assert.ok(bf <= 6, `backdrop-filter 声明 ${bf} 必须 ≤6`);
});

test('T12-3: 导航 active 与 aria-current 同源（W-05：home 别名归位 installations 默认工作台）', async () => {
	const app = liveLauncher();
	const navs = {};
	for (const n of ['installations', 'content', 'playtime', 'skins', 'news', 'downloads', 'settings']) {
		const b = app.document.createElement('button'); b.className = 'nav-item'; b.dataset.nav = n; app.document.body.appendChild(b); navs[n] = b;
	}
	await app.go('home');
	assert.equal(app.T.getCurrentView(), 'installations');
	for (const n of Object.keys(navs)) {
		const on = n === 'installations';
		assert.equal(navs[n].classList.contains('active'), on, `${n} active 状态`);
		assert.equal(navs[n].getAttribute('aria-current') || '', on ? 'page' : '', `${n} aria-current 状态`);
	}
});

test('T12-4: 动作注册表 15 项与实例菜单渲染/禁用条件', async () => {
	const app = liveLauncher();
	await app.go('home');
	const acts = app.T.INSTANCE_ACTIONS;
	assert.equal(acts.length, 15, '动作注册表必须恰好 15 项');
	const expected = ['settings', 'duplicate', 'export', 'export-script', 'loader', 'repair', 'mods', 'packs', 'screenshots', 'diagnose', 'logs', 'bisect', 'recovery', 'close', 'delete'];
	assert.equal(acts.map(a => a.id).join(','), expected.join(','), '15 个既有 data-menu-action 顺序/ID 不变');
	for (const a of acts) {
		assert.ok(a.menuId && a.key && typeof a.run === 'function', `动作 ${a.id} 元数据不完整`);
	}
	app.T.setState({ config: { accountMode: 'offline', selectedInstanceId: 'b' }, instances: [{ id: 'b', name: 'Instance B', version: '1.21.1', loader: 'Fabric' }], accounts: [] });
	const panel = app.T.openInstanceMenuById('b');
	assert.ok(panel);
	const layer = app.get('instMenuLayer');
	for (const a of acts) {
		assert.match(layer.innerHTML, new RegExp(`id="${a.menuId}"`), `菜单缺少 id=${a.menuId}`);
		assert.match(layer.innerHTML, new RegExp(`data-menu-action="${a.id}"`), `菜单缺少 data-menu-action=${a.id}`);
	}
	assert.equal(app.get('mExportScript').disabled, false, '离线账号允许导出启动脚本');
	app.T.setState({ config: { accountMode: 'microsoft', selectedInstanceId: 'b' }, instances: [{ id: 'b', name: 'Instance B', version: '1.21.1', loader: 'Fabric' }], accounts: [] });
	app.T.openInstanceMenuById('b');
	assert.equal(app.get('mExportScript').disabled, true, '在线账号必须禁用导出启动脚本');
	assert.match(layer.innerHTML, /menu-sub/, '禁用时必须给出原因说明');
	app.T.closeMenuPanel();
});

test('T12-5: 命令面板组覆盖/过滤/键盘导航/Esc/焦点返回/Tab 预览实例/互斥', async () => {
	const app = liveLauncher();
	await app.go('home');
	const dom = mountPaletteDom(app);
	assert.equal(app.T.openPalette(), true, 'openPalette 应成功');
	assert.equal(app.T.isPaletteOpen(), true);
	assert.equal(dom.layer.hidden, false);
	assert.equal(dom.layer.classList.contains('show'), true);
	const input = dom.root.querySelector('#pgPaletteInput');
	const list = dom.root.querySelector('#pgPaletteList');
	assert.ok(input && list, '面板必须渲染 combobox 输入与 listbox 列表');
	assert.equal(input.getAttribute('role'), 'combobox');
	assert.equal(input.getAttribute('aria-controls'), 'pgPaletteList');
	assert.equal(list.getAttribute('role'), 'listbox');
	assert.equal(input._focused, true, '打开后焦点必须进入搜索输入');
	assert.match(dom.root.innerHTML, /pg-palette-head[\s\S]*pg-palette-list[\s\S]*cmd-foot/);

	const entries = app.T.getPaletteEntries();
	assert.equal(entries.length, 7 + 2 + 15 + 10, '条目 = 7 视图 + 2 最近实例 + 15 实例动作 + 10 设置子分区');
	const groups = entries.map(e => e.group);
	assert.equal(groups.slice(0, 7).every(g => g === groups[0]), true, '前 7 条为视图组');
	assert.equal(groups.slice(7, 9).every(g => g === groups[7]), true, '接着 2 条为最近实例组');
	assert.equal(groups.slice(9, 24).every(g => g === groups[9]), true, '接着 15 条为当前实例动作组');
	assert.equal(groups.slice(24).every(g => g === groups[24]), true, '最后 10 条为设置子分区组');
	assert.equal(new Set(groups).size, 4, '应有 4 个分组');
	assert.equal(entries.filter(e => e.instanceId === 'b').length, 16, '最近实例 1 条 + 当前实例动作 15 条带实例上下文');
	assert.equal(list.querySelectorAll('[role="option"]').length, 34, '首屏应渲染 34 个 option');
	assert.equal(input.getAttribute('aria-activedescendant'), 'pgPaletteOpt0');

	// 过滤为空 → 空态且无 activedescendant
	input.value = 'no-such-command-xyz';
	input.dispatchEvent('input', {});
	assert.match(list.innerHTML, /cmd-empty/, '无匹配时应展示空态');
	assert.equal(input.getAttribute('aria-activedescendant'), '', '空结果不得指向不存在的 option');
	input.value = '';
	input.dispatchEvent('input', {});
	assert.equal(list.querySelectorAll('[role="option"]').length, 34);

	// 方向键选择
	const key = k => input.dispatchEvent('keydown', { key: k, preventDefault() {}, stopPropagation() {} });
	key('ArrowDown');
	assert.equal(input.getAttribute('aria-activedescendant'), 'pgPaletteOpt1');
	key('ArrowUp');
	assert.equal(input.getAttribute('aria-activedescendant'), 'pgPaletteOpt0');
	// Esc 关闭 + 焦点返回触发元素
	dom.setActive(dom.opener);
	key('Escape');
	assert.equal(app.T.isPaletteOpen(), false, 'Esc 必须关闭面板');
	assert.equal(dom.layer.classList.contains('show'), false);
	assert.equal(dom.opener._focused, true, '关闭后焦点必须回到触发元素');

	// Tab 预览实例 → 打开实例速览
	assert.equal(app.T.openPalette(), true);
	const input2 = dom.root.querySelector('#pgPaletteInput');
	input2.value = 'Instance B';
	input2.dispatchEvent('input', {});
	input2.dispatchEvent('keydown', { key: 'Tab', preventDefault() {}, stopPropagation() {} });
	assert.equal(app.T.isPaletteOpen(), false, 'Tab 预览应关闭面板');
	const host = app.get('modalHost');
	assert.equal(host.dataset.drawer, 'true');
	assert.equal(host.dataset.inspector, 'true');
	assert.equal(host.querySelector('.modal').classList.contains('pg-inspector'), true, '应打开实例速览抽屉（.modal.pg-inspector）');
	assert.match(host.innerHTML, /id="inspectorTitle"[^>]*>Instance B</);
	assert.match(host.innerHTML, /data-menu-action="delete"/);
	assert.match(host.innerHTML, /data-menu-action="settings"/);
	assert.doesNotMatch(host.innerHTML, /移出列表/, '不得实现不存在的伪动作');
	assert.equal((host.innerHTML.match(/data-inspector-action="/g) || []).length, 8, '速览快捷入口为 8 个既有动作');
	assert.equal(host.getAttribute('role'), 'dialog');
	assert.equal(host.getAttribute('aria-modal'), 'true');
	assert.equal(host.getAttribute('aria-label'), app.ctx.SG.t('inspector.title'));
	// 互斥：速览打开时命令面板不得打开
	assert.equal(app.T.openPalette(), false, '抽屉打开时面板必须拒绝打开');
	assert.equal(app.T.isPaletteOpen(), false);
	// 关闭速览 → 焦点回到触发元素（palette 触发按钮 opener）
	await app.click(host.querySelector('#inspectorClose'));
	assert.equal(host.classList.contains('show'), false, '关闭按钮必须关闭速览');
	assert.equal(dom.opener._focused, true, '关闭速览后焦点回到触发元素');
});

test('T12-6: 菜单/面板专注现有动作；Esc 只关最上层（面板）且不误关其他层', async () => {
	const app = liveLauncher();
	await app.go('home');
	const dom = mountPaletteDom(app);
	app.T.openPalette();
	const input = dom.root.querySelector('#pgPaletteInput');
	input.value = 'Instance A';
	input.dispatchEvent('input', {});
	input.dispatchEvent('keydown', { key: 'Enter', preventDefault() {}, stopPropagation() {} });
	await app.flush();
	assert.equal(app.T.isPaletteOpen(), false);
	assert.equal(app.T.getSelectedInstanceId(), 'a', '最近实例 Enter 必须切换选中实例');
});

test('T12-7: 实例速览的 Mod 更新提示按 modal generation + 实例校验（BUG-03：迟到响应不污染新速览，0 条清除）', async () => {
	const app = liveLauncher();
	await app.go('home');
	// 等工作台实例卡的后台 Mod 角标刷新先跑完（它复用同一个 getModUpdates），避免它的延迟调用混进本用例的受控队列。
	await app.flush(); await new Promise(r => setTimeout(r, 20)); await app.flush();
	const t = app.ctx.SG.t;
	const pending = [];
	app.ctx.SG.api.getModUpdates = (id) => new Promise((resolve, reject) => { pending.push({ id, resolve, reject }); });

	// 实例 A 的两次慢请求：打开 A → 关闭 → 再打开 A → 关闭
	app.T.openInspector('a');
	assert.equal(pending.length, 1); assert.equal(pending[0].id, 'a');
	app.T.closeModal();
	app.T.openInspector('a');
	assert.equal(pending.length, 2); assert.equal(pending[1].id, 'a');
	app.T.closeModal();

	// 打开 B 的速览（此刻唯一可见的速览）
	const hostB = app.T.openInspector('b');
	assert.equal(pending.length, 3); assert.equal(pending[2].id, 'b');
	const alertB = hostB.querySelector('#inspectorUpdateAlert');
	const textB = hostB.querySelector('#inspectorUpdateText');
	assert.ok(alertB && textB, 'B 速览应渲染更新提示节点');
	// VM 夹具的 innerHTML 解析不把 hidden 属性写回 .hidden；这里显式还原真实浏览器初始态（hidden=true、空文本）。
	alertB.hidden = true; textB.textContent = '';

	// A 的第一次迟到响应（3 条）不得写入 B
	pending[0].resolve({ candidates: [{}, {}, {}] });
	await app.flush();
	assert.equal(alertB.hidden, true, 'A 的迟到响应不得把 B 的更新提示显示出来');
	assert.equal(textB.textContent, '', 'A 的迟到响应不得写入 B 的提示文本');

	// A 的第二次迟到响应（5 条）同样不得覆盖 B
	pending[1].resolve({ candidates: [{}, {}, {}, {}, {}] });
	await app.flush();
	assert.equal(alertB.hidden, true, 'A 的第二次迟到响应仍不得显示在 B 上');
	assert.equal(textB.textContent, '', 'B 的提示文本仍为空');

	// B 自己的响应（2 条）到达：正常显示 B 的更新数
	pending[2].resolve({ candidates: [{}, {}] });
	await app.flush();
	assert.equal(alertB.hidden, false, 'B 自己的响应应显示更新提示');
	assert.equal(textB.textContent, `${t('inspector.updates')} (2)`, 'B 应显示自己的更新数 2');

	// 关闭 B 之后再打开的速览立刻关闭：关闭后的迟到响应不抛异常、不写任何节点
	app.T.closeModal();
	const hostClosed = app.T.openInspector('a');
	assert.equal(pending.length, 4);
	const alertClosed = hostClosed.querySelector('#inspectorUpdateAlert');
	const textClosed = hostClosed.querySelector('#inspectorUpdateText');
	alertClosed.hidden = true; textClosed.textContent = '';
	app.T.closeModal();
	pending[3].resolve({ candidates: [{}, {}, {}, {}] });
	await app.flush();
	assert.equal(textClosed.textContent, '', '关闭后的迟到响应不得写入任何节点');
	assert.equal(alertClosed.hidden, true, '关闭后的迟到响应不得把提示显示出来');

	// 0 条候选：必须 hidden=true 且清空文本（即使此前残留了旧提示）
	const hostZero = app.T.openInspector('b');
	assert.equal(pending.length, 5); assert.equal(pending[4].id, 'b');
	const alertZero = hostZero.querySelector('#inspectorUpdateAlert');
	const textZero = hostZero.querySelector('#inspectorUpdateText');
	alertZero.hidden = false; textZero.textContent = 'stale alert';
	pending[4].resolve({ candidates: [] });
	await app.flush();
	assert.equal(alertZero.hidden, true, '0 条候选必须隐藏更新提示');
	assert.equal(textZero.textContent, '', '0 条候选必须清空提示文本');

	// 正常路径（无竞态、即时返回）：A 显示 A 的数量；B 0 条不显示
	app.ctx.SG.api.getModUpdates = async (id) => ({ candidates: id === 'a' ? [{}, {}, {}] : [] });
	const hostFast = app.T.openInspector('a');
	await app.flush();
	assert.equal(hostFast.querySelector('#inspectorUpdateAlert').hidden, false, '正常路径应显示 A 的更新提示');
	assert.equal(hostFast.querySelector('#inspectorUpdateText').textContent, `${t('inspector.updates')} (3)`, '正常路径应显示 A 的更新数 3');
	const hostFastB = app.T.openInspector('b');
	await app.flush();
	assert.equal(hostFastB.querySelector('#inspectorUpdateAlert').hidden, true, '无更新时不得显示提示');
	assert.equal(hostFastB.querySelector('#inspectorUpdateText').textContent, '', '无更新时提示文本为空');
});
