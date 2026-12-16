'use strict';
/*
 * v15-batch-a-installations.test.cjs —— #14 页面批次 A（实例工作台）行为与契约测试
 * 覆盖：新工作台渲染与 Hero 操作、单次点击启动/状态反馈、启动/实例菜单快捷键提示与既有入口、
 * loading/empty/error+重试三态、KPI/最近动态/社区动态数据源、卡片切换实例；并锁定 W-05 未批时的保守边界。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { liveLauncher } = require('./helpers/live-launcher.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const LAUNCHER = ['modal-host.js','diagnostics.js','mods-packs.js','views-launch.js','launcher.js'].map(f => fs.readFileSync(path.join(ROOT, 'ui/js', f), 'utf8')).join('\n');
const I18N = fs.readFileSync(path.join(ROOT, 'ui/js/i18n.js'), 'utf8');
const INDEX = fs.readFileSync(path.join(ROOT, 'ui/index.html'), 'utf8');
const FEATURE_MAP = fs.readFileSync(path.join(ROOT, 'docs/feature-map.md'), 'utf8');

function addInstallationsView(app) {
	const el = app.document.createElement('div');
	el.id = 'view-installations';
	el.className = 'view';
	app.document.body.appendChild(el);
	return el;
}
function textOf(el) {
	if (!el) return '';
	let s = el.textContent || '';
	for (const c of (el.children || [])) s += textOf(c);
	return s;
}

test('T14-1: 新工作台静态契约、i18n 双语键、feature-map 与既有稳定选择器保留', () => {
	for (const id of ['instHeroTitle', 'instHeroEyebrow', 'instHeroPath', 'instBtnPlay', 'instLaunchMore', 'instMore', 'instOpenDir', 'instDetails', 'instLaunchFeedback', 'instLaunchState', 'instKpiWeek', 'instKpiWeekSub', 'instKpiMods', 'instKpiModsSub', 'instKpiSaves', 'instKpiSavesSub', 'instRecentList', 'instNewsList', 'instList', 'instRecentTasks', 'instNewsMore']) {
		assert.ok(LAUNCHER.includes(`id="${id}"`), `工作台缺少稳定 id：${id}`);
	}
	for (const cls of ['inst-workbench', 'inst-hero', 'inst-workspace-tabs', 'inst-kpi', 'inst-recent-row', 'inst-news-row', 'inst-cards']) {
		assert.ok(LAUNCHER.includes(`class="${cls}`) || LAUNCHER.includes(` ${cls}`), `工作台缺少稳定 class：${cls}`);
	}
	const keys = [...new Set([...LAUNCHER.matchAll(/instWorkspace\.[A-Za-z0-9]+/g)].map(m => m[0]))];
	assert.ok(keys.length >= 40, `应有成组的新工作台 i18n key，实际 ${keys.length}`);
	for (const k of keys) {
		assert.equal((I18N.match(new RegExp(`'${k.replace('.', '\\.')}':`, 'g')) || []).length, 2, `i18n 中英双语必须同时存在 key：${k}`);
	}
	// 既有稳定选择器/钩子不得删除
	for (const stable of ['#instMenuLayer[data-menu-open="true"]', 'data-menu-action=', '#instLaunchMore', '#instMore', '.inst-card[data-inst="<id>"] [data-more="<id>"]', '#sidebarInstSearch', 'openInstanceMenuById', '#mScreenshots', '#lmScreenshots']) {
		assert.ok(FEATURE_MAP.includes(stable), `feature-map 既有稳定选择器被删改：${stable}`);
	}
	assert.match(FEATURE_MAP, /## 11\. 实例工作台（installations，批次 A \/ #14）/, 'feature-map 必须登记新工作台选择器');
	assert.match(FEATURE_MAP, /W-05 已实施：默认路由为 `installations`/, '必须记录 W-05 默认路由已切到 installations');
	assert.match(FEATURE_MAP, /`#home` 旧 hash 别名/, '必须记录旧 #home 别名归位口径');
	const navOrder = [...INDEX.matchAll(/data-nav="([^"]+)"/g)].map(m => m[1]);
	assert.deepEqual(navOrder, ['installations', 'content', 'playtime', 'skins', 'news', 'downloads', 'settings'], '7 项导航顺序不得改变');
	assert.match(LAUNCHER, /data-menu-key="\$\{esc\(a\.shortcut\.toLowerCase\(\)\)\}"/, '实例菜单必须输出单键快捷键标记');
	assert.match(LAUNCHER, /id="lmScreenshots"[^>]*data-menu-key="p"/, '启动菜单必须保留 lmScreenshots 并给出快捷键');
	assert.match(LAUNCHER, /id="lmCheck"[^>]*data-menu-key="c"/);
	assert.ok(LAUNCHER.includes('id="btnAddExisting"'), '既有 btnAddExisting 入口必须保留');
	assert.ok(LAUNCHER.includes('id="btnNewInstall"'), '既有 btnNewInstall 入口必须保留');
	assert.match(LAUNCHER, /data-subtab="worlds" data-inst-tab="worlds"/, '存档页签需保留 data-subtab 兼容 live 脚本');
	assert.match(LAUNCHER, /data-subtab="servers" data-inst-tab="servers"/, '服务器页签需保留 data-subtab 兼容 live 脚本');
	assert.doesNotMatch(LAUNCHER, /data-subtab="home" data-inst-tab="home"/, 'W-05 后工作台不再以独立 home 页签作为入口');
	assert.match(LAUNCHER, /home:\s*\{ aliasOf: DEFAULT_VIEW/, 'W-05：home 在 VIEWS 中只保留兼容别名，不再注册独立页面');
});

test('T14-2: 就绪态渲染、单次点击启动、状态反馈、启动/实例菜单复用', async () => {
	const app = liveLauncher({
		respond: (p) => {
			if (p === '/api/news') return { items: [{ title: '探针新闻', category: 'news', date: '2026-12-15', linkOk: false }], meta: { state: 'ready' } };
			if (p === '/api/instances/b/launch') return { ok: true, pid: 4321 };
		},
	});
	const view = addInstallationsView(app);
	app.raw.instances[1].modsCount = 4;
	app.raw.instances[1].savesCount = 2;
	app.raw.instances[1].autoBackupOnExit = true;
	await app.go('installations');
	await app.flush(); await app.flush();
	const html = view.innerHTML;
	assert.match(html, /class="inst-workbench"/);
	assert.equal(textOf(view.querySelector('#instHeroTitle')), 'Instance B', '默认选中 config.selectedInstanceId 对应实例');
	assert.match(textOf(view.querySelector('#instHeroEyebrow')), /准备就绪/);
	assert.equal(view.querySelector('#instBtnPlay').classList.contains('btn-launch'), true, 'Hero 主按钮必须使用共享 .btn-launch');
	assert.equal(view.querySelector('#instBtnPlay').classList.contains('btn-pri'), true, 'Hero 主按钮是唯一填充主按钮');
	assert.equal(view.querySelectorAll('#view-installations .btn-pri').length, 1, '工作台 ready 态只能有一个填充主按钮');
	assert.equal(view.querySelectorAll('.inst-card').length, 2, '全部实例卡片保留');
	assert.ok(view.querySelector('.inst-card[data-inst] [data-more]'), '实例卡片 ⋯ 菜单触发器保留');
	assert.ok(view.querySelector('.inst-card[data-inst] [data-more]').dataset.more, 'data-more 必须指向实例 id');
	assert.match(html, /id="instLaunchMore"/);
	assert.match(html, /id="instMore"/);
	assert.match(html, /id="instOpenDir"/);
	assert.match(html, /id="instDetails"/);
	assert.doesNotMatch(html, /按住 0\.8|btnContinueLast|id="instanceSearch"|id="btnPlay"/, '工作台不得残留长按/继续入口、第二搜索框或与 home 冲突的 btnPlay');
	assert.equal(textOf(view.querySelector('#instKpiMods')), '4', '模组数来自实例字段');
	assert.match(textOf(view.querySelector('#instKpiSavesSub')), /自动备份/);

	// 启动菜单：保留 lmScreenshots/快捷键提示
	await app.click(view.querySelector('#instLaunchMore'));
	const layer = app.get('instMenuLayer');
	assert.equal(layer.dataset.menuKind, 'launch');
	assert.ok(app.get('lmScreenshots'), '启动菜单必须保留 lmScreenshots');
	assert.match(layer.innerHTML, /class="kbd"/, '启动菜单必须显示 .kbd 快捷键提示');
	app.T.closeMenuPanel();

	// 实例菜单：15 项 + 快捷键提示保留
	await app.click(view.querySelector('#instMore'));
	assert.equal(layer.dataset.menuKind, 'instance');
	for (const act of ['settings', 'mods', 'screenshots', 'logs', 'delete']) {
		assert.match(layer.innerHTML, new RegExp(`data-menu-action="${act}"`), `实例菜单缺少 ${act}`);
	}
	assert.match(layer.innerHTML, /data-menu-key="s"/, '实例菜单必须有单键快捷键标记');
	assert.match(layer.innerHTML, /class="kbd"/);
	app.T.closeMenuPanel();

	// 单次点击启动（非长按）：prelaunchCheck → launch，各一次
	const launchBtn = view.querySelector('#instBtnPlay');
	await app.click(launchBtn);
	await app.flush(); await app.flush();
	const paths = app.calls.map(c => c.path);
	assert.ok(paths.includes('/api/instances/b/prelaunch-check'), '必须走启动前检查');
	assert.ok(paths.includes('/api/instances/b/launch'), '单次点击必须触发启动');
	assert.equal(paths.filter(p => p === '/api/instances/b/launch').length, 1, '一次点击只发一次启动请求');
	assert.equal(launchBtn.classList.contains('is-running'), true, '启动后按钮进入运行态');
	assert.match(textOf(view.querySelector('#instLaunchState')), /运行中|结束游戏/, '启动成功必须更新非阻塞状态行');
	assert.equal(view.querySelector('#instLaunchFeedback').getAttribute('role'), 'status');
	assert.equal(view.querySelector('#instLaunchFeedback').getAttribute('aria-live'), 'polite');
});

test('T14-3: loading / empty / error 三态与错误重试', async () => {
	// loading：/api/state 未回来前只显示骨架，不闪空态
	let release;
	const gate = new Promise(r => { release = r; });
	const app = liveLauncher({
		respond: async (p, init, raw) => {
			if (p === '/api/state') { await gate; return structuredClone(raw); }
		},
	});
	const view = addInstallationsView(app);
	const pending = app.go('installations');
	await app.flush();
	assert.match(view.innerHTML, /data-state="loading"/, '加载中必须显示 loading 态');
	assert.match(view.innerHTML, /pg-skeleton/, '加载中应使用骨架');
	assert.doesNotMatch(view.innerHTML, /data-state="empty"|data-state="error"/, '加载完成前禁止闪空/错态');
	release();
	await pending;
	await app.flush(); await app.flush();
	assert.match(view.innerHTML, /id="instBtnPlay"/, '加载完成后进入就绪态');

	// empty：无实例 → W-05 合并后默认工作台显示首次设置（onboarding）+ 空态 CTA，不渲染 Hero
	const app2 = liveLauncher();
	app2.raw.instances = [];
	const v2 = addInstallationsView(app2);
	await app2.go('installations');
	await app2.flush();
	assert.match(v2.innerHTML, /class="new-home onboarding-home"/, 'W-05：空默认工作台必须保留原 home 的首次设置');
	assert.match(v2.innerHTML, /id="btnOnboardingInstall"/, '首次设置入口不得丢失');
	assert.ok(v2.querySelector('#btnNewInstall'), '空态必须有新建 CTA');
	assert.ok(v2.querySelector('#btnAddExisting'), '空态必须有从已有目录添加 CTA');
	assert.doesNotMatch(v2.innerHTML, /id="instBtnPlay"/, '空态不得渲染禁用 Hero');
	assert.doesNotMatch(v2.innerHTML, /按住|Avalonia \+ WebView2/);

	// error：/api/state 失败 → 错误态（原因+重试+设置出口）；重试可恢复
	const app3 = liveLauncher();
	app3.failures.add('/api/state');
	const v3 = addInstallationsView(app3);
	await app3.go('installations');
	await app3.flush();
	assert.match(v3.innerHTML, /data-state="error"/, '加载失败应进入 error 态');
	assert.match(v3.innerHTML, /pg-state--error/);
	assert.ok(v3.querySelector('[data-inst-retry]'), '错误态必须有重试');
	assert.ok(v3.querySelector('[data-inst-go-settings]'), '错误态必须有设置出口');
	assert.doesNotMatch(v3.innerHTML, /id="instBtnPlay"/, '错误态不得冒充就绪');
	app3.failures.delete('/api/state');
	await app3.click(v3.querySelector('[data-inst-retry]'));
	await app3.flush(); await app3.flush();
	assert.match(v3.innerHTML, /id="instBtnPlay"/, '重试成功后必须恢复工作台');
	assert.doesNotMatch(v3.innerHTML, /data-state="error"/);
});

test('T14-4: KPI/最近动态/社区动态使用既有接口并在就绪后填充；卡片点击切换当前实例', async () => {
	const now = Date.now();
	const app = liveLauncher({
		respond: (p, init, raw) => {
			if (p === '/api/state') return structuredClone(raw);
			if (p === '/api/stats') return {
				totalPlaySeconds: 98765, totalPlayCount: 42,
				sessions: [{ instanceId: 'b', startedAt: new Date(now - 2 * 3600 * 1000).toISOString(), endedAt: new Date(now - 3600 * 1000).toISOString() }],
			};
			if (p === '/api/instances/b/mods/updates') return { checkedCount: 1, skipped: {}, candidates: [{ fileName: 'mod-b.jar', installedVersionNumber: '1.0', latestVersionNumber: '1.1' }] };
			if (p === '/api/news') return { items: [{ title: '社区动态 A', category: 'news', date: '2026-12-15', linkOk: false }], meta: { state: 'ready' } };
		},
	});
	const view = addInstallationsView(app);
	await app.go('installations');
	await app.flush(); await app.flush(); await app.flush();
	assert.match(textOf(view.querySelector('#instKpiWeek')), /1h/, '本周游玩来自 /api/stats sessions');
	assert.match(textOf(view.querySelector('#instKpiWeekSub')), /活跃 1 天/);
	assert.match(textOf(view.querySelector('#instKpiModsSub')), /1/, 'Mod 更新数来自 getModUpdates 候选');
	assert.match(textOf(view.querySelector('#instRecentModsTitle')), /1 个 Mod 可更新/);
	assert.match(textOf(view.querySelector('#instRecentModsSub')), /mod-b\.jar/);
	assert.equal(view.querySelector('#instRecentModsBtn').dataset.modsAutocheck, '1', '有更新时管理按钮应带 autoCheck 标记');
	assert.match(view.querySelector('#instNewsList').innerHTML, /社区动态 A/, '社区精选复用 SG.news 数据');
	assert.ok(view.querySelector('.inst-news-row[data-inst-news]'));

	const cardA = [...view.querySelectorAll('.inst-card')].find(c => c.dataset.inst === 'a');
	assert.ok(cardA, '应存在 Instance A 卡片');
	await app.click(cardA);
	await app.flush(); await app.flush(); await app.flush();
	assert.equal(app.T.getSelectedInstanceId(), 'a', '点击卡片必须切换当前实例');
	assert.equal(textOf(view.querySelector('#instHeroTitle')), 'Instance A', 'Hero 必须切到新选中实例');
	assert.equal(view.querySelector('.inst-card[data-inst="a"]').classList.contains('selected'), true);
});

test('T14-5: W-05——home 别名并入 installations 默认工作台，view-home 不再作为独立入口', async () => {
	const app = liveLauncher();
	await app.go('home');
	await app.flush();
	assert.equal(app.T.getCurrentView(), 'installations', 'home 别名必须落到 installations 工作台');
	const inst = app.get('view-installations');
	assert.match(inst.innerHTML, /class="inst-workbench"/, '默认工作台渲染 installations');
	assert.match(inst.innerHTML, /id="instBtnPlay"/, '原 home 的启动能力由工作台 Hero 承接');
	assert.match(inst.innerHTML, /id="instNewsList"/, '原 home 的新闻区块由工作台社区动态承接');
	assert.match(inst.innerHTML, /id="homeDownloadQueue"/, '原 home 的下载队列并入工作台');
	assert.equal(app.get('view-home').hidden, true, 'view-home 只保留兼容容器，不再显示');
	assert.equal(app.get('view-home').innerHTML, '', 'view-home 不得再渲染独立旧首页');
	assert.match(LAUNCHER, /async function renderInstallationsView\(\) \{ return await renderInstallations\(\); \}/, 'installations 视图不再拼接旧页签/旧列表');
});
