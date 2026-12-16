'use strict';
/*
 * w05-home-merge.test.cjs —— W-05：默认工作台收口到 installations，home 仅作旧 hash 兼容别名。
 * 覆盖：无 hash 默认落 installations；#home 旧深链可用并归位 #installations；未知 hash 回退；
 * 直接 goTo('home') 也规范化；view-home 不再作为独立入口渲染；原 home 功能（onboarding/新闻/
 * 快捷动作/下载队列）并入工作台；verify 脚本覆盖口径不缩水（7 一级 + home 别名 + 2 子页 = 10）。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { liveLauncher, flush } = require('./helpers/live-launcher.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const LAUNCHER = read('ui/js/launcher.js');
const HTML = read('ui/index.html');
const FEATURE_MAP = read('docs/feature-map.md');
const VERIFY = read('scripts/verify-ui-pages-live.cjs');

async function waitFor(fn, ms = 1500) {
	const until = Date.now() + ms;
	while (Date.now() < until) { if (fn()) return true; await flush(); }
	return !!fn();
}

function bootApp(hash) {
	const app = liveLauncher({
		respond: async (p) => {
			if (p === '/api/theme/profiles') return { profiles: [], selectedId: '', ignoredCorruptCount: 0 };
		},
	});
	const hrefs = [];
	const listeners = {};
	const nav = app.document.createElement('nav');
	nav.id = 'navigation';
	for (const n of ['installations', 'content', 'playtime', 'skins', 'news', 'downloads', 'settings']) {
		const b = app.document.createElement('button');
		b.className = 'nav-item'; b.dataset.nav = n; nav.appendChild(b);
	}
	app.document.body.appendChild(nav);
	app.ctx.location.hash = hash || '';
	app.ctx.history.replaceState = (_s, _t, url) => { hrefs.push(String(url || '')); };
	app.ctx.addEventListener = (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); };
	const settle = async () => {
		await app.T.init();
		await flush();
		await waitFor(() => app.T.getCurrentView() === 'installations', 1500);
		await flush();
	};
	return { app, hrefs, listeners, settle };
}

test('W05-1: 静态 IA——默认 installations，home 仅为别名，VIEWS 保留 10 键，7 导航不含 home', () => {
	const navs = [...HTML.matchAll(/data-nav="([^"]+)"/g)].map(m => m[1]);
	assert.deepEqual(navs, ['installations', 'content', 'playtime', 'skins', 'news', 'downloads', 'settings'], '侧栏仍恰好 7 项且顺序不变');
	assert.match(HTML, /id="view-installations"/);
	assert.match(HTML, /id="view-home"/, 'view-home 兼容容器至少保留一个版本');
	assert.match(LAUNCHER, /const DEFAULT_VIEW = 'installations';/);
	assert.match(LAUNCHER, /home:\s*\{ aliasOf: DEFAULT_VIEW/, 'home 仅注册为 installations 别名');
	assert.match(LAUNCHER, /function resolveView\(nav\) \{ if \(nav === 'home'\) return DEFAULT_VIEW;/);
	assert.match(LAUNCHER, /if \(nav === 'home'\) nav = DEFAULT_VIEW;/, 'goTo(home) 必须规范化到 installations');
	assert.match(LAUNCHER, /const targetNav = resolveView\(startNav\) \|\| DEFAULT_VIEW;/, '启动/未知 hash 兜底 installations');
	assert.match(VERIFY, /const ALIAS_VIEWS = \['home'\];/);
	assert.match(VERIFY, /const SUB_VIEWS = \['worlds', 'servers'\];/);
	assert.match(VERIFY, /const VIEWS = \[\.\.\.TOP_VIEWS, \.\.\.ALIAS_VIEWS, \.\.\.SUB_VIEWS\];/);
	assert.match(VERIFY, /report\.defaultRoute = \{/, 'verify 脚本必须断言默认落点');
	assert.match(VERIFY, /location\.hash = '#home'/, 'verify 脚本必须覆盖旧 #home 别名');
	const palette = LAUNCHER.slice(LAUNCHER.indexOf('const PALETTE_VIEWS = ['), LAUNCHER.indexOf('];', LAUNCHER.indexOf('const PALETTE_VIEWS = [')));
	assert.equal((palette.match(/nav: '/g) || []).length, 7, '命令面板仅保留 7 个一级视图');
	assert.doesNotMatch(palette, /nav: 'home'/, '命令面板不得再有 home 入口');
	assert.match(FEATURE_MAP, /W-05 已实施：默认路由为 `installations`/);
	assert.match(FEATURE_MAP, /## 16\. W-05 默认路由与 home 并入 installations（#28）/);
	assert.match(FEATURE_MAP, /`#home` 旧 hash 别名/);
});

test('W05-2: 无 hash 启动默认落 installations，#home 归位 #installations，未知 hash 回退 installations', async () => {
	for (const hash of ['', '#home', '#legacy-unknown']) {
		const { app, hrefs, settle } = bootApp(hash);
		await settle();
		assert.equal(app.T.getCurrentView(), 'installations', `hash=${hash || '(空)'} 必须落 installations`);
		assert.equal(app.get('view-installations').hidden, false, '工作台必须可见');
		assert.equal(app.get('view-home').hidden, true, 'view-home 必须保持隐藏');
		assert.equal(app.get('view-home').innerHTML, '', 'view-home 不得渲染旧首页内容');
		const active = app.document.querySelectorAll('.nav-item').filter(b => b.classList.contains('active')).map(b => b.dataset.nav);
		assert.deepEqual([...active], ['installations'], 'active 必须是 installations');
		assert.ok(hrefs.some(u => u === '#installations'), `导航/深链必须归位 #installations（实际 ${JSON.stringify(hrefs)}）`);
	}
});

test('W05-3: hashchange 到 #home 立即归位 installations 并写回 hash；直接 goTo(home) 同样规范化', async () => {
	const { app, hrefs, listeners, settle } = bootApp('');
	await settle();
	const before = hrefs.length;
	app.ctx.location.hash = '#home';
	for (const fn of listeners.hashchange || []) fn();
	await flush();
	await waitFor(() => app.T.getCurrentView() === 'installations', 1000);
	await flush();
	assert.equal(app.T.getCurrentView(), 'installations');
	assert.equal(app.get('view-home').hidden, true);
	assert.ok(hrefs.slice(before).includes('#installations'), 'hashchange 到 #home 后必须回写 #installations');

	app.ctx.location.hash = '#content';
	for (const fn of listeners.hashchange || []) fn();
	await flush();
	await waitFor(() => app.T.getCurrentView() === 'content', 1000);
	await app.go('home');
	await flush();
	assert.equal(app.T.getCurrentView(), 'installations', '直接 goTo(home) 也必须规范化');
	assert.equal(app.get('view-home').hidden, true);
});

test('W05-4: home 功能并入 installations——onboarding、新闻、启动、下载队列均保留', async () => {
	// 有实例：默认工作台承接 hero 启动/新闻/队列
	const app = liveLauncher();
	app.ctx.history.replaceState = () => {};
	await app.go('home');
	await flush(); await flush(); await flush();
	const inst = app.get('view-installations');
	assert.equal(app.T.getCurrentView(), 'installations');
	for (const id of ['instBtnPlay', 'instNewsList', 'homeDownloadQueue', 'instRecentTasks', 'instMore', 'instLaunchMore']) {
		assert.ok(inst.querySelector('#' + id), `installations 必须承接 ${id}`);
	}
	assert.match(inst.innerHTML, /class="inst-workbench"/);
	assert.match(inst.innerHTML, /data-inst-tab="overview"/);
	assert.doesNotMatch(inst.innerHTML, /data-subtab="home" data-inst-tab="home"/, '不再有独立 home 页签');

	// 无实例：默认工作台显示原 home 的首次设置 + 安装/接管/导入 CTA
	const empty = liveLauncher();
	empty.raw.instances = [];
	empty.ctx.history.replaceState = () => {};
	await empty.go('installations');
	await empty.flush(); await empty.flush();
	const v = empty.get('view-installations');
	assert.match(v.innerHTML, /class="new-home onboarding-home"/, '无实例必须保留原 home 首次设置');
	for (const id of ['btnOnboardingInstall', 'btnOnboardingTakeover', 'btnOnboardingManual', 'btnNewInstall', 'btnAddExisting', 'importPickBtn', 'homeDownloadQueue']) {
		assert.ok(v.querySelector('#' + id), `onboarding 合并后必须保留 ${id}`);
	}
	assert.doesNotMatch(v.innerHTML, /id="instBtnPlay"/, '无实例不得渲染禁用 Hero');
	assert.equal(empty.get('view-home').hidden, true);
});

test('W05-5: 守卫覆盖口径不缩水——verify 脚本 10 项（7 一级 + home 别名 + 2 子页），feature-map 同步', () => {
	const vm = require('node:vm');
	const mod = { exports: {} };
	const src = fs.readFileSync(path.join(ROOT, 'scripts/verify-ui-pages-live.cjs'), 'utf8');
	// 仅取常量定义，不执行 main（require.main 守卫保持）。
	const sandbox = { module: mod, exports: mod.exports, require, __dirname: path.join(ROOT, 'scripts'), __filename: path.join(ROOT, 'scripts/verify-ui-pages-live.cjs'), process, console };
	vm.runInNewContext(src, sandbox, { filename: 'verify-ui-pages-live.cjs' });
	assert.equal(mod.exports.VIEWS.length, 10, '覆盖仍为 10 项，不能缩水');
	assert.deepEqual([...mod.exports.TOP_VIEWS], ['installations', 'content', 'playtime', 'skins', 'news', 'downloads', 'settings']);
	assert.deepEqual([...mod.exports.ALIAS_VIEWS], ['home']);
	assert.deepEqual([...mod.exports.SUB_VIEWS], ['worlds', 'servers']);
	assert.equal(new Set(mod.exports.VIEWS).size, 10);
});
