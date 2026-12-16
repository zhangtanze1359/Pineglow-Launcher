'use strict';
/*
 * v15-batch-e-interaction-architecture.test.cjs —— #18（T-105 P0/P1 剩余项 + L-02）
 * 覆盖：灵动岛独立槽位（不压导航）；loadState 请求合并/序号/保留当前选择；
 * 实例变更统一刷新（当前页+侧栏）；PF-11 隐藏页轮询暂停；PF-12 嵌套决策层 Esc；
 * P1-4 本地化静态属性；P1-6 生命周期辅助与死接线移除；feature-map §14 登记。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { liveLauncher, flush } = require('./helpers/live-launcher.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const HTML = fs.readFileSync(path.join(ROOT, 'ui/index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'ui/css/visual-overlay.css'), 'utf8');
const LAUNCHER = ['modal-host.js','diagnostics.js','mods-packs.js','views-launch.js','launcher.js'].map(f => fs.readFileSync(path.join(ROOT, 'ui/js', f), 'utf8')).join('\n');
const SIDEBAR = fs.readFileSync(path.join(ROOT, 'ui/js/sidebar-instances.js'), 'utf8');
const SIDEBAR_RESIZE = fs.readFileSync(path.join(ROOT, 'ui/js/sidebar-resize.js'), 'utf8');
const DOWNLOADS = fs.readFileSync(path.join(ROOT, 'ui/js/downloads.js'), 'utf8');
const LOGVIEWER = fs.readFileSync(path.join(ROOT, 'ui/js/log-viewer.js'), 'utf8');
const ISLAND = fs.readFileSync(path.join(ROOT, 'ui/js/dynamic-island.js'), 'utf8');
const I18N = fs.readFileSync(path.join(ROOT, 'ui/js/i18n.js'), 'utf8');
const FMAP = fs.readFileSync(path.join(ROOT, 'docs/feature-map.md'), 'utf8');

function deferred() {
	let resolve, reject;
	const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
	return { promise, resolve, reject };
}

test('T18-1: 静态契约（L-02 槽位 / PF-11 hidden 守卫 / PF-12 决策层 / 本地化 / 生命周期 / feature-map）', () => {
	assert.match(HTML, /id="islandSlot"(?![^>]*aria-hidden)/, 'islandSlot 不得对辅助技术隐藏（host 内 role=region）');
	assert.match(ISLAND, /getElementById\('islandSlot'\)[\s\S]{0,120}slot\.appendChild\(host\)/, '灵动岛优先挂入顶栏独立槽位');
	assert.match(CSS, /#islandSlot \.pg-island-host\{[^}]*position:relative;top:auto;left:auto;transform:none/, '槽位内收起态不再 fixed 居中');
	assert.match(CSS, /#islandSlot \.pg-island-host\.is-expanded,\.title-bar\.pg-topbar #islandSlot \.pg-island-host\.is-pinned\{[^}]*position:fixed;top:60px/, '展开/钉住态浮到顶栏下方，不覆盖 7 项导航');
	// P1-1
	assert.match(LAUNCHER, /let stateLoadPromise = null;[\s\S]{0,80}let stateLoadSeq = 0;/, 'loadState 必须合并并发请求并带序号');
	assert.match(LAUNCHER, /if \(stateLoadPromise\) return stateLoadPromise;/, '并发 loadState 共享同一 Promise');
	assert.match(LAUNCHER, /const keepSel = selectedInstanceId && STATE\.instances\.some\(i => i\.id === selectedInstanceId\);/, '回读状态不得把用户当前选择打回配置旧值');
	assert.doesNotMatch(SIDEBAR, /setInterval|8000/, '侧栏实例列表不得再 8s 轮询');
	assert.match(SIDEBAR, /SG\.loadState\(false\)/, '侧栏必须消费 launcher 的共享 STATE');
	assert.match(SIDEBAR, /setInstances/, '侧栏必须提供事件驱动的 setInstances 同步入口');
	// 统一刷新生命周期 / 死接线
	assert.match(LAUNCHER, /async function refreshInstanceSurfaces\(\)/, '实例变更必须走统一刷新入口');
	assert.ok((LAUNCHER.match(/await refreshInstanceSurfaces\(\);/g) || []).length >= 8, '复制/删除/加载器/注册/创建/导入/接管等成功路径必须统一刷新');
	assert.doesNotMatch(LAUNCHER, /btnLangToggle/, '死接线 btnLangToggle 必须移除');
	// PF-11
	assert.match(DOWNLOADS, /dlTasksVisHandler[\s\S]{0,500}root\.document\.hidden/, '下载任务轮询必须响应 document.hidden 停表');
	assert.match(DOWNLOADS, /dlPillVisHandler[\s\S]{0,400}root\.document\.hidden/, '下载胶囊定时器必须响应 document.hidden 停表');
	assert.match(LOGVIEWER, /onAutoVisibility = \(\) => \{[\s\S]{0,300}root\.document\.hidden/, '日志自动 tail 必须响应 document.hidden 停表');
	// PF-12
	assert.match(LAUNCHER, /host\.querySelector\('\.mod-decision-overlay'\)\) return;/, 'modalKeyHandler 在嵌套决策层存在时不得越级关闭抽屉');
	assert.match(LAUNCHER, /const onDecisionKey = e => \{[\s\S]{0,500}closeDecision\(\);/, '批量更新决策层必须有独立 Esc 处理');
	assert.match(LAUNCHER, /if \(returnFocus && document\.contains\(returnFocus\)[\s\S]{0,80}returnFocus\.focus\(\)/, '决策层关闭后必须归还焦点');
	assert.match(LAUNCHER, /modalDecisionCleanup/, '决策层清理必须纳入 modal 生命周期');
	// P1-3 侧栏键盘/分隔条
	assert.match(SIDEBAR, /ArrowDown[\s\S]{0,300}Home[\s\S]{0,100}End/, '侧栏 listbox 必须支持方向键/Home/End');
	assert.match(SIDEBAR, /aria-activedescendant/, '侧栏 listbox 必须同步 aria-activedescendant');
	assert.match(SIDEBAR_RESIZE, /aria-valuemin[\s\S]{0,160}aria-valuemax[\s\S]{0,160}aria-valuenow/, '分隔条必须同步 aria-valuemin/max/now');
	// P1-4 本地化
	for (const [id, attr] of [['btnMinimize', 'data-i18n-aria="shell.minimize"'], ['btnMaximize', 'data-i18n-aria="shell.maximize"'], ['btnClose', 'data-i18n-aria="shell.close"'], ['btnTopbarMenu', 'data-i18n-aria="shell.moreActions"'], ['btnProfile', 'data-i18n-aria="shell.account"'], ['sidebarInstSearch', 'data-i18n-ph="sidebar.searchPh"'], ['sidebarInstList', 'data-i18n-aria="sidebar.instancesList"'], ['sidebarSplitter', 'data-i18n-aria="sidebar.resize"']]) {
		const re = new RegExp(`id="${id}"[^>]*${attr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
		assert.match(HTML, re, `${id} 缺少 ${attr}`);
	}
	assert.match(I18N, /querySelectorAll\('\[data-i18n-aria\]'\)[\s\S]{0,160}aria-label/, 'i18n 必须支持 data-i18n-aria');
	assert.match(I18N, /querySelectorAll\('\[data-i18n-title\]'\)[\s\S]{0,160}title/, 'i18n 必须支持 data-i18n-title');
	for (const s of ['还没有实例', '没有匹配的实例', '无法读取实例', '打开目录失败', '音效：']) {
		assert.ok(!SIDEBAR.includes(s), `sidebar-instances.js 不得残留硬编码中文：${s}`);
	}
	for (const key of ['shell.navAria', 'shell.collapseSidebar', 'shell.soundOff', 'shell.soundOn', 'shell.recoverArea', 'shell.openDir', 'shell.account', 'shell.minimize', 'shell.maximize', 'shell.close', 'shell.language', 'sidebar.instancesList', 'sidebar.addInstance', 'sidebar.empty', 'sidebar.noMatch', 'sidebar.loadFailed', 'sidebar.openFolderFailed', 'sidebar.resize']) {
		assert.equal((I18N.match(new RegExp(`'${key.replace('.', '\\.')}':`, 'g')) || []).length, 2, `i18n 双语缺少 ${key}`);
	}
	// feature-map §14 + W-05（已实施）边界
	assert.match(FMAP, /## 15\. 交互与前端架构重构（#18 \/ T-105 P0\/P1 收口）/);
	assert.match(FMAP, /W-05 状态\*\*：已实施（#28）/);
	assert.match(FMAP, /## 16\. W-05 默认路由与 home 并入 installations（#28）/);
	assert.match(FMAP, /L-02/);
	assert.match(FMAP, /PF-11/);
});

test('T18-2: 并发 loadState 合并为一次请求，且保留当前会话选择', async () => {
	const app = liveLauncher();
	const gate = deferred();
	let calls = 0;
	app.ctx.SG.api.getState = () => { calls++; return gate.promise; };
	const p1 = app.T.loadState(true);
	const p2 = app.T.loadState(true);
	const p3 = app.T.loadState(true);
	assert.equal(calls, 1, '并发 loadState 必须只发一次 /api/state');
	gate.resolve({ config: { selectedInstanceId: 'b' }, instances: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], accounts: [], java: [] });
	const [s1, s2, s3] = await Promise.all([p1, p2, p3]);
	assert.equal(calls, 1);
	assert.equal(s1, s2); assert.equal(s2, s3);
	assert.ok(s1 && Array.isArray(s1.instances));
	// 用户会话内改选 a 后重新 force 回读：不得被 config.selectedInstanceId=b 打回
	let reloads = 0;
	app.ctx.SG.api.getState = async () => { reloads++; return { config: { selectedInstanceId: 'b' }, instances: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], accounts: [], java: [] }; };
	app.T.setSelectedInstanceId('a');
	await app.T.loadState(true);
	assert.equal(reloads, 1);
	assert.equal(app.T.getSelectedInstanceId(), 'a', '回读状态不得覆盖用户当前会话选择');
});

test('T18-3: 侧栏消费共享状态（不重复请求）＋用户触发同步；实例删除后当前页与侧栏一起刷新', async () => {
	const app = liveLauncher();
	const list = app.document.createElement('div'); list.id = 'sidebarInstList'; app.document.body.appendChild(list);
	const count = app.document.createElement('span'); count.id = 'sidebarInstCount'; app.document.body.appendChild(count);
	assert.ok(app.ctx.SG.sidebarInstances, 'sidebar-instances.js 必须已加载');
	// 先加载一次 STATE；侧栏 load 不得再发 /api/state
	let stateCalls = 0;
	const orig = app.ctx.SG.api.getState;
	app.ctx.SG.api.getState = async () => { stateCalls++; return orig(); };
	await app.T.loadState(true);
	const afterMain = stateCalls;
	await app.ctx.SG.sidebarInstances.load();
	await flush();
	assert.equal(stateCalls, afterMain, '侧栏 load 必须复用共享 STATE，不得重复请求 /api/state');
	assert.match(count.textContent, /2/);
	// 通过 setInstances 事件驱动刷新侧栏
	app.ctx.SG.sidebarInstances.setInstances([{ id: 'b', name: 'Beta', version: '1.21.1', loader: 'Fabric' }]);
	assert.match(list.innerHTML, /Beta/);
	// 从 home 触发删除：当前可见 home 与隐藏 installations 缓存、侧栏都要同步
	app.raw.instances = [{ id: 'a', name: 'Alpha', version: '1.21.1', loader: 'Fabric' }, { id: 'b', name: 'Beta', version: '1.21.1', loader: 'Fabric' }];
	app.raw.config.selectedInstanceId = 'a';
	const instView = app.document.createElement('div'); instView.id = 'view-installations'; instView.className = 'view'; app.document.body.appendChild(instView);
	app.ctx.SG.api.deleteInstance = async id => { app.raw.instances = app.raw.instances.filter(i => i.id !== id); return { ok: true }; };
	await app.go('home');
	await flush();
	app.ctx.confirm = () => true;
	const del = app.T.INSTANCE_ACTIONS.find(a => a.id === 'delete');
	await del.run({ id: 'a', name: 'Alpha', savesCount: 0, gameDirectory: 'D:\\a' }, { disabled: false, isConnected: true });
	await flush(); await flush();
	assert.ok(!app.T.getState().instances.some(i => i.id === 'a'), '删除后 STATE 应不再含 Alpha');
	assert.doesNotMatch(app.get('view-home').innerHTML, /AlphaPack|Alpha/, '当前可见 home 必须即时刷新');
	assert.match(app.get('view-installations').innerHTML, /Beta/, '隐藏 installations 缓存同步更新');
	assert.match(list.innerHTML, /Beta/, '侧栏同步更新');
});

test('T18-4: PF-11 下载任务轮询在 document.hidden 时停表、恢复可见后重建', async () => {
	const app = liveLauncher();
	app.ctx.SG.api.getDownloads = async () => [];
	app.ctx.SG.api.getRemoteVersions = async () => [];
	const intervals = [];
	app.ctx.setInterval = (fn, ms) => { const h = { fn, ms, cleared: false }; intervals.push(h); return h; };
	app.ctx.clearInterval = h => { if (h) h.cleared = true; };
	app.document.hidden = true;
	app.ctx.SG.downloads.reset();
	await app.go('downloads');
	await flush();
	const pollers = () => intervals.filter(h => h.ms === 2000 && !h.cleared);
	assert.equal(pollers().length, 0, '隐藏状态下挂载下载页不得创建轮询定时器');
	assert.equal(pollers().filter(h => !h.cleared).length, 0);
	// 恢复可见 → visibilitychange 重建轮询；隐藏 → 清除
	const before = pollers().length;
	app.document.hidden = false;
	app.document.dispatchEvent('visibilitychange', {});
	await flush();
	assert.ok(pollers().length > before, '恢复可见后应重建 2s 任务轮询');
	app.document.hidden = true;
	app.document.dispatchEvent('visibilitychange', {});
	await flush();
	assert.equal(pollers().length, 0, '再次隐藏后任务轮询必须停表，不得定时唤醒');
});

test('T18-5: PF-12 嵌套决策层存在时 Esc 不越级关闭抽屉；无决策层时 Esc 仍关抽屉', async () => {
	const app = liveLauncher();
	await app.go('home');
	const host = app.T.openModal('<div class="modal"><button id="tClose" type="button">x</button></div>');
	assert.ok(host && host.querySelector('.modal'));
	let prevented = 0;
	const esc = { key: 'Escape', preventDefault() { prevented++; }, stopPropagation() {} };
	app.document.dispatchEvent('keydown', esc);
	await flush();
	assert.equal(host.classList.contains('show'), false, '无嵌套层时 Esc 应关闭 modal');
	// 重新打开模拟抽屉 + 嵌套决策层
	const host2 = app.T.openModal('<div class="modal"><button id="tClose2" type="button">x</button><div class="mod-decision-overlay"></div></div>');
	assert.equal(host2.classList.contains('show'), true);
	app.document.dispatchEvent('keydown', { key: 'Escape', preventDefault() {}, stopPropagation() {} });
	await flush();
	assert.equal(host2.classList.contains('show'), true, '存在嵌套决策层时 modalKeyHandler 不得越级关闭整个抽屉');
	assert.ok(prevented >= 1);
	app.T.closeModal();
});

test('T18-6: 本地化静态属性应用与语言切换（shell/sidebar）', async () => {
	const app = liveLauncher();
	const b = app.document.createElement('button'); b.id = 'tAria'; b.setAttribute('data-i18n-aria', 'shell.openDir'); b.setAttribute('data-i18n-title', 'shell.cancelTest');
	const input = app.document.createElement('input'); input.id = 'tPh'; input.setAttribute('data-i18n-ph', 'sidebar.searchPh');
	app.document.body.appendChild(b); app.document.body.appendChild(input);
	app.ctx.SG.applyStaticI18n(app.document);
	assert.equal(b.getAttribute('aria-label'), app.ctx.SG.t('shell.openDir'));
	assert.equal(input.getAttribute('placeholder'), app.ctx.SG.t('sidebar.searchPh'));
	app.ctx.SG.setLocale('en');
	assert.equal(app.ctx.SG.t('sidebar.empty'), 'No instances yet — add one first');
	assert.equal(app.ctx.SG.t('shell.close'), 'Close');
	app.ctx.SG.setLocale('zh');
	assert.equal(app.ctx.SG.t('sidebar.instancesList'), '实例列表');
});

test('T18-7: 机械扫描——index 外壳/侧栏静态中文必须带 data-i18n/双语 key（品牌与语言名白名单除外）', () => {
	const region = HTML.slice(HTML.indexOf('<header'), HTML.indexOf('</aside>') + 8)
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/<svg[\s\S]*?<\/svg>/gi, '');
	const allowText = new Set(['松', '松光启动器', '中文']);
	const voidTags = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'use', 'stop']);
	const stack = [];
	const violations = [];
	let m;
	const re = /<[^>]+>|[^<]+/g;
	while ((m = re.exec(region)) !== null) {
		const tok = m[0];
		if (tok[0] === '<') {
			if (/^<\//.test(tok)) { stack.pop(); continue; }
			const selfClose = /\/>$/.test(tok);
			const name = (tok.match(/^<\s*([a-zA-Z0-9-]+)/) || [])[1] || '';
			for (const [attr, dataAttr] of [['aria-label', 'data-i18n-aria'], ['title', 'data-i18n-title'], ['placeholder', 'data-i18n-ph']]) {
				const am = tok.match(new RegExp(attr + '="([^"]*)"'));
				if (am && /[\u4e00-\u9fff]/.test(am[1]) && !tok.includes(dataAttr)) violations.push(`${name} ${attr}="${am[1]}"`);
			}
			if (!selfClose && !voidTags.has(name.toLowerCase())) {
				const covered = /data-i18n="/.test(tok) || (stack.length > 0 && stack[stack.length - 1].covered);
				stack.push({ name, covered });
			}
		} else {
			const text = tok.trim();
			if (text && /[\u4e00-\u9fff]/.test(text)) {
				const top = stack[stack.length - 1];
				if (!(top && top.covered) && !allowText.has(text)) violations.push(`text="${text.slice(0, 30)}"`);
			}
		}
	}
	assert.deepEqual(violations, [], 'index 外壳/侧栏静态中文必须都有 data-i18n/双语 key（品牌/语言名白名单除外）：' + violations.join(' | '));
	assert.equal((I18N.match(/'sidebar\.vanilla':/g) || []).length, 2, 'sidebar.vanilla 必须中英各一份');
	assert.match(HTML, /data-inst-loader="vanilla" data-i18n="sidebar\.vanilla"/, '原版筛选按钮必须带 data-i18n');
});
