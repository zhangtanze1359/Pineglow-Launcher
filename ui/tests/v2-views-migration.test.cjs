'use strict';
/*
 * v2-views-migration.test.cjs —— Phase 2 其余六视图迁移（资源 / 下载 / 皮肤 3D / 统计 / 资讯 / 设置）
 * ---------------------------------------------------------------------------
 * 口径：不启动浏览器、不碰网络。四部分断言：
 *   1. 纯函数层（ui/v2/v2-workspace-core.js 的 Phase 2 段）：筛选、三态、队列轮询判定、
 *      统计聚合、设置分组补丁——可直接 require 逐条验证；
 *   2. 静态结构（ui/v2/v2-shell.js / ui/v2.html / ui/v2/*.css）：六视图渲染入口、稳定选择器、
 *      真实 SG.api 调用、three 按需加载与 2D 回退、下载轮询只在运行中开启；
 *   3. 禁止项：旧版 hero 插画、复读 KPI 卡片、页面内二层侧栏套娃、资讯假渐变占位块；
 *   4. 07 质感规范在新增 CSS 上的延续：零渐变 / 零 backdrop-filter / 零无限动画 / CSS ≤ 75KB。
 * 真机渲染证据由 scripts/ui-smoke.mjs 场景 docs/design/v2-2026-12/scenarios/phase2.json 产出，
 * 本文件不冒充视觉验收。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const core = require(path.join(ROOT, 'ui', 'v2', 'v2-workspace-core.js'));

const shell = read('ui/v2/v2-shell.js');
const html = read('ui/v2.html');
const CSS_FILES = ['v2-tokens.css', 'v2-shell.css', 'v2-components.css', 'v2-views.css'];
const cssText = CSS_FILES.map(f => read('ui/v2/' + f)).join('\n');
const allCssBytes = CSS_FILES.reduce((n, f) => n + Buffer.byteLength(read('ui/v2/' + f), 'utf8'), 0);

/** 取某个函数体的源码切片（到下一个顶层 function 为止），用于逐视图静态断言。 */
function fnBlock(name) {
	const start = shell.indexOf('function ' + name + '(');
	assert.ok(start > 0, `缺少函数 ${name}`);
	const next = shell.indexOf('\n\tfunction ', start + 10);
	const alt = shell.indexOf('\n\tasync function ', start + 10);
	const candidates = [next, alt].filter(n => n > 0);
	const end = candidates.length ? Math.min.apply(null, candidates) : shell.length;
	return shell.slice(start, end);
}

/* ============================ 1. 视图路由与入口 ============================ */

test('V2-1: 六个视图都有独立渲染入口与稳定选择器', () => {
	const routes = [
		['content', 'renderContentView', 'v2ContentView'],
		['downloads', 'renderDownloadsView', 'v2DownloadsView'],
		['skins', 'renderSkinsView', 'v2SkinsView'],
		['playtime', 'renderPlaytimeView', 'v2PlaytimeView'],
		['news', 'renderNewsView', 'v2NewsView'],
	];
	for (const [view, fn, rootId] of routes) {
		assert.ok(shell.includes(`if (view === '${view}') { ${fn}(stage); return; }`), `renderView 缺少 ${view} 分发`);
		assert.ok(fnBlock(fn).includes(`id="${rootId}"`), `${fn} 缺少稳定根选择器 #${rootId}`);
	}
	// 设置在 renderStage 里单独分发（外观是第一项，历史入口保留）
	assert.match(shell, /if \(STATE\.activeView === 'settings'\) \{\s*renderSettingsView\(stage\);/);
	assert.ok(fnBlock('renderSettingsView').includes('id="v2SettingsView"'), '设置视图缺少稳定根选择器');
	// 旧的「Phase 2 接入」占位必须消失
	assert.equal(/renderPhase2Notice/.test(shell), false, '占位渲染必须已删除');
	assert.equal(/将在 Phase 2/.test(shell), false, '不得残留「将在 Phase 2 …」占位文案');
});

test('V2-2: 侧栏 data-v2-nav 与 Ctrl+K 命令面板都能进六视图，面包屑显示中文名', () => {
	for (const view of ['content', 'downloads', 'skins', 'playtime', 'news', 'settings']) {
		assert.ok(html.includes(`data-v2-nav="${view}"`), `侧栏缺少 data-v2-nav="${view}"`);
	}
	const crumb = shell.slice(shell.indexOf('function renderBreadcrumb'), shell.indexOf('function renderStage'));
	for (const label of ['发现资源', '版本下载', '皮肤 3D', '游玩统计', '资讯', '全局设置']) {
		assert.ok(crumb.includes(label), `面包屑缺少中文名「${label}」`);
	}
	assert.ok(shell.includes("core.viewList().forEach(v =>"), '命令面板必须遍历同一份视图清单');
	assert.ok(shell.includes("group: '视图跳转'"), '命令面板必须有视图跳转分组');
	assert.match(shell, /goToView\(v\.id\)/, '命令面板项必须走同一路由入口 goToView');
	assert.match(shell, /function goToView\(viewId, opts\)/, '缺少统一视图路由入口');
	assert.match(shell, /goToView\(navBtn\.getAttribute\('data-v2-nav'\)\)/, '侧栏导航必须走 goToView');
	assert.match(shell, /nav: async viewId => \{/, '自动化入口 __pgV2.nav 缺失');
});

test('V2-3: 每个视图都能 Tab 到主操作（rd 前有可聚焦控件）', () => {
	const focusable = /<(?:button|input|select|textarea)\b/;
	const names = ['renderContentView', 'renderDownloadsView', 'renderSkinsView', 'renderPlaytimeView', 'renderNewsView', 'renderSettingsView'];
	for (const name of names) {
		assert.match(fnBlock(name), focusable, `${name} 必须有可聚焦控件（Tab 不落空）`);
	}
	// 主操作各自点名：安装 / 安装版本 / 加载 3D / 刷新统计 / 打开原文 / 保存设置
	assert.ok(fnBlock('renderContentDetail').includes('id="v2ContentInstall"'), '发现资源主操作缺失');
	assert.ok(fnBlock('renderDownloadsView').includes('data-version-install='), '版本下载行内安装缺失');
	assert.ok(fnBlock('renderSkinsView').includes('id="v2SkinLoad3d"'), '皮肤 3D 加载按钮缺失');
	assert.ok(fnBlock('renderSkinsView').includes('id="v2SkinRetry"'), '皮肤 3D 重试按钮缺失');
	assert.ok(fnBlock('renderNewsDetail').includes('data-news-open-link='), '资讯详情外链按钮缺失');
	assert.ok(fnBlock('renderSettingsView').includes('id="v2BtnSaveGlobal"'), '设置保存按钮缺失');
});

/* ============================ 2. 每个视图的真实行为 ============================ */

test('V2-4: 发现资源走 searchContent + installContent，含来源/类型/加载器/关键词筛选', () => {
	const block = fnBlock('renderContentView');
	for (const needle of ['data-content-source="modrinth"', 'data-content-source="curseforge"', 'id="v2ContentCategory"', 'id="v2ContentLoader"', 'id="v2ContentSearch"', 'data-content-id=', 'id="v2ContentDetail"']) {
		assert.ok(block.includes(needle), `发现资源结构缺少 ${needle}`);
	}
	assert.ok(shell.includes('window.SG.api.searchContent(f.q, f.category'), '搜索必须调用真实 searchContent');
	assert.ok(shell.includes('source: f.source'), '来源必须作为接口参数传下去');
	assert.ok(shell.includes('loader: f.loader === \'all\' ? \'\' : f.loader'), '加载器必须作为接口参数传下去');
	assert.ok(shell.includes('window.SG.api.installContent(body)'), '安装必须调用真实 installContent');
	assert.match(shell, /core\.contentInstallBody\(item, inst\.id\)/, '安装请求体必须带 projectId/instanceId/source');
	// 三态
	const content = shell.slice(shell.indexOf('async function loadContent'), shell.indexOf('async function loadVersions'));
	assert.ok(content.includes('STATE.content.error = errText('), '搜索失败必须落 error 态');
	assert.ok(content.includes('STATE.content.loading = true'), '搜索必须置 loading 态');
	assert.ok(fnBlock('renderContentView').includes('emptyTitle: \'没有匹配的资源\''), '空结果必须走统一空态');
	assert.ok(fnBlock('renderContentView').includes("retryAction: 'retry-content'"), '错误态必须可重试');
	// 详情四要素
	const detail = fnBlock('renderContentDetail');
	for (const needle of ['v2-insp-desc', 'data-content-versions', 'data-content-loaders', 'data-content-deps', '下载量']) {
		assert.ok(detail.includes(needle), `详情面板缺少 ${needle}`);
	}
	assert.ok(detail.includes('id="v2ContentInstall"'), '详情必须有「安装到当前实例」');
});

test('V2-5: 版本下载读 getVersions/getDownloads/getContentTasks，行内安装 + 可折叠队列', () => {
	assert.ok(shell.includes('window.SG.api.getVersions()'), '必须读真实版本清单');
	assert.ok(shell.includes('window.SG.api.getDownloads()'), '必须读真实下载任务');
	assert.ok(shell.includes('window.SG.api.getContentTasks()'), '必须读内容安装任务');
	assert.ok(shell.includes('window.SG.api.downloadVersion(versionId, inst.id)'), '行内安装必须真实提交下载');
	const block = fnBlock('renderDownloadsView');
	for (const needle of ['data-version-type="release"', 'data-version-type="snapshot"', 'id="v2VersionInstalledOnly"', 'data-version-install=', 'data-version-progress=', 'id="v2DlAsideToggle"', 'id="v2DlQueue"', 'id="v2DlCache"', 'v2-dl-aside']) {
		assert.ok(block.includes(needle), `版本下载结构缺少 ${needle}`);
	}
	assert.ok(block.includes('aria-expanded='), '折叠边栏必须带 aria-expanded');
	assert.match(shell, /STATE\.dlAsideOpen = !STATE\.dlAsideOpen/, '折叠边栏必须真的可折叠');
	assert.ok(shell.includes('window.SG.api.cleanStorage(['), '磁盘缓存必须能真实清理');
});

test('V2-6: 下载轮询只在运行中开启（1s），空闲零请求', () => {
	assert.match(shell, /setInterval\(pollDownloadTasks, 1000\)/, '运行中任务必须每 1s 轮询');
	assert.match(shell, /core\.downloadNeedsPolling\(core\.queueTasksOf\(STATE\.downloads, STATE\.contentTasks\)\)/, '轮询判定必须走同一聚合纯函数（版本下载 + 内容安装）');
	assert.match(shell, /if \(!active\) \{\s*stopDownloadPolling\(\);/s, '没有运行中任务必须停表');
	assert.match(shell, /if \(id !== 'downloads'\) stopDownloadPolling\(\)/, '离开下载视图必须停表');
	assert.equal(core.downloadNeedsPolling([]), false);
	assert.equal(core.downloadNeedsPolling([{ status: 'completed' }]), false);
	assert.equal(core.downloadNeedsPolling([{ status: 'failed' }]), false);
	assert.equal(core.downloadNeedsPolling([{ status: 'paused' }]), false);
	assert.equal(core.downloadNeedsPolling([{ status: 'downloading' }]), true);
	assert.equal(core.downloadNeedsPolling([{ status: 'queued' }]), true);
	// 增量刷新只重建队列，不整页重绘（否则输入框每秒丢焦点）
	const refresh = fnBlock('refreshDownloadDom');
	assert.ok(refresh.includes("$('#v2DlQueue')"), '进度刷新必须定点更新队列');
	assert.equal(refresh.includes('renderStage()'), false, '轮询刷新不得整页重绘');
});

test('V2-7: 皮肤 3D 懒加载 three、2D 回退可点重试、未加载时不白屏', () => {
	assert.match(shell, /import\('\.\.\/vendor\/three\.min\.js'\)/, 'three 必须按需 import（相对 vendor 路径）');
	assert.match(shell, /script\.src = '\.\.\/vendor\/three\.min\.js';/, '必须保留 <script> 注入回退');
	// 只有打开皮肤视图才触发加载
	const queue = fnBlock('queueSkin3d');
	assert.ok(queue.includes("window.setTimeout"), 'three 加载必须排到首帧之后');
	assert.match(shell, /if \(STATE\.activeView === 'skins'\) ensureSkin3d\(\);/, '只在皮肤视图内加载 three');
	assert.equal(/<script src="v2\/vendor|three\.min\.js"><\/script>/.test(html), false, 'v2.html 不得预加载 three');
	assert.ok(html.includes('data-v2-nav="skins"'), '皮肤视图入口必须存在');
	const block = fnBlock('renderSkinsView');
	for (const needle of ['id="v2Skin2d"', 'id="v2SkinPoster"', 'id="v2SkinHost"', 'id="v2SkinStatus"', 'id="v2SkinLoad3d"', 'id="v2SkinRetry"', 'data-skin-id=', 'data-skin-model="classic"', 'data-skin-model="slim"', 'data-cape-id=', 'data-cape-none']) {
		assert.ok(block.includes(needle), `皮肤 3D 结构缺少 ${needle}`);
	}
	// 2D 先画、3D 后挂：任何情况下都有可见像素
	assert.ok(block.indexOf('paintSkin2d()') > 0 && block.indexOf('mountSkin3dIfReady()') > block.indexOf('paintSkin2d()'), '必须先画 2D 再挂 3D');
	assert.match(shell, /if \(!webglAvailable\(\)\) \{/, '缺少 WebGL 可用性预检（无 WebGL 直接走 2D）');
	assert.match(shell, /STATE\.skins\.three = 'failed';/, '加载失败必须落到 failed 态并保留 2D');
	assert.match(shell, /s\.three === 'failed' \? '' : 'hidden'/, '失败时重试按钮必须可见可点');
	// 只在交互/尺寸变化时渲染一次，没有常驻 rAF 循环
	assert.equal(/requestAnimationFrame\(/.test(shell), false, '皮肤观察器不得跑常驻 rAF 循环（空闲零动画）');
	assert.equal(core.skinModelNormalize('SLIM'), 'slim');
	assert.equal(core.skinModelNormalize('weird'), 'classic');
	assert.deepEqual(core.skinPaletteColors({}).body, core.skinPaletteColors({}).arm, '缺 arm 时回落 body 配色');
});

test('V2-8: 游玩统计 = 等宽指标带 + CSS 柱图 + 实例排行 + 最近会话', () => {
	assert.ok(shell.includes('window.SG.api.getStats()'), '必须读真实统计接口');
	const block = fnBlock('renderPlaytimeBody');
	for (const needle of ['v2-metric-band', 'data-metric="total"', 'data-metric="count"', 'data-metric="daily"', 'data-metric="recent"', 'v2-bar-chart', 'v2-bar-fill', 'data-rank-instance=', 'data-session-idx=']) {
		assert.ok(block.includes(needle), `游玩统计结构缺少 ${needle}`);
	}
	// 柱图只用 CSS 高度，不引图表库
	assert.match(block, /style="height:\$\{b\.height\}%"/, '柱图必须用 CSS 高度表达');
	assert.equal(/\bchart\.js\b|\becharts\b|\bd3\.js\b|\bhighcharts\b|\brecharts\b/i.test(shell), false, '不得引入第三方图表库');
	// 三态
	assert.ok(fnBlock('renderPlaytimeView').includes("emptyTitle: '还没有游玩记录'"), '空数据必须走统一空态');
	assert.ok(fnBlock('renderPlaytimeView').includes("actionAction: 'goto-instances'"), '空态必须给出可执行主操作');
	// 纯函数：聚合
	const stats = {
		totalPlaySeconds: 6 * 3600,
		totalPlayCount: 5,
		perInstance: [{ id: 'a', name: 'A', playCount: 3, totalPlaySeconds: 5 * 3600 }, { id: 'b', name: 'B', playCount: 2, totalPlaySeconds: 3600 }],
		sessions: [
			{ instanceName: 'A', startedAt: '2026-12-22T10:00:00+08:00', endedAt: '2026-12-22T12:00:00+08:00' },
			{ instanceName: 'B', startedAt: '2026-12-20T10:00:00+08:00', endedAt: '2026-12-20T11:00:00+08:00' },
		],
	};
	const agg = core.aggregatePlaytime(stats);
	assert.equal(agg.totalSeconds, 21600);
	assert.equal(agg.playCount, 5);
	assert.equal(agg.spanDays, 2, '跨度按首末会话天数向上取整（12-22 与 12-20）');
	assert.equal(agg.dailySeconds, 10800);
	assert.equal(agg.bars.length, 7, '近 7 日柱图固定 7 根');
	assert.equal(agg.perInstance[0].name, 'A', '排行按时长降序');
	assert.equal(agg.sessions[0].instanceName, 'A', '会话按开始时间倒序');
	assert.equal(agg.sessions[0].seconds, 7200, '会话时长按起止时间计算');
	assert.deepEqual(core.barHeights([0, 0, 30, 60]), [4, 4, 50, 100]);
	assert.deepEqual(core.barHeights([]), []);
	assert.equal(core.formatPlaytime(0), '0 秒');
	assert.equal(core.formatPlaytime(7830), '2 小时 10 分');
});

test('V2-9: 资讯 = 干净阅读流 + 详情 + 白名单外链，无假渐变占位块', () => {
	assert.ok(shell.includes('window.SG.api.getNews({ refresh: !!refresh })'), '必须读真实资讯接口');
	assert.ok(shell.includes('window.SG.api.openNewsLink(linkId)'), '外链必须走本机 opener（只传 linkId）');
	const block = fnBlock('renderNewsItem') + fnBlock('renderNewsDetail') + fnBlock('renderNewsView');
	for (const needle of ['data-news-id=', 'v2-news-title', 'v2-news-date', 'v2-news-summary', 'data-news-open-link=']) {
		assert.ok(block.includes(needle), `资讯结构缺少 ${needle}`);
	}
	// 不得造假图 / 渐变占位块
	assert.equal(/iconBg/.test(block), false, '资讯流不得渲染 iconBg 渐变假图');
	assert.equal(/linear-gradient|radial-gradient/.test(block), false, '资讯流不得出现渐变占位块');
	assert.equal(/<img[^>]+src="data:image/i.test(block), false, '资讯流不得用内联 data: 假图');
	assert.ok(fnBlock('renderNewsView').includes("emptyTitle: '还没有资讯'"), '空资讯必须走统一空态');
	assert.ok(fnBlock('renderNewsDetail').includes('无可用外链'), '无外链时必须明说而不是放假按钮');
	assert.equal(core.newsMetaText({ state: 'cached', isStale: true }).includes('本地缓存'), true);
	assert.equal(core.newsSummary({ title: 'x', date: '2026-12-20T00:00:00Z' }).date, '2026-12-20');
});

test('V2-10: 全局设置 = 176px 目录 + 680px 单列，外观第一且默认跟随系统', () => {
	const groups = core.settingsGroups().map(g => g.key);
	assert.deepEqual(groups, ['appearance', 'account', 'download', 'performance', 'network', 'update', 'about'], 'core 的基础分组顺序固定且外观第一');
	assert.equal(core.settingsGroupLabel('appearance'), '外观');
	const block = fnBlock('renderSettingsView');
	assert.ok(block.includes('data-set-group-key='), '目录项必须带稳定选择器');
	assert.ok(block.includes('id="v2BackToWorkspace"'), '设置视图必须能返回实例');
	assert.match(cssText, /\.v2-set-dir \{[\s\S]*?width: 176px;/, '设置目录必须 176px 宽');
	assert.match(cssText, /\.v2-settings-col \{[\s\S]*?max-width: 680px;/, '设置单列必须 680px 上限');
	// 外观：默认 system + 手动锁定 + 强调色 + 恢复跟随系统
	const appearance = fnBlock('renderAppearanceGroup');
	for (const needle of ['data-set-mode="system"', 'data-set-mode="dark"', 'data-set-mode="light"', 'data-set-accent=', 'id="v2BtnResetSystemTheme"']) {
		assert.ok(appearance.includes(needle), `外观分组缺少 ${needle}`);
	}
	assert.equal(core.themeModeState({ mode: 'system' }).system, true);
	assert.equal(core.themeModeState({ mode: 'system' }).variant, null, '跟随系统时不得锁死深浅');
	assert.equal(core.themeModeState({ mode: 'custom', variant: 'light' }).variant, 'light');
	assert.match(shell, /const isSystem = STATE\.themeOverride\.mode === 'system';|const isSystem = STATE\.themeOverride\.mode === 'system';/, '外观必须识别 system 模式');
	assert.match(shell, /STATE\.themeOverride = \{ mode: 'system', variant: null, accent: null \};/, '恢复跟随系统必须清掉覆盖');
	// 其余分组：真实配置项 + updateConfig
	assert.ok(shell.includes('window.SG.api.updateConfig(patch)'), '设置保存必须调用 updateConfig');
	assert.match(shell, /core\.settingsPatchFor\(key, draft, STATE\.config \|\| \{\}\)/, '补丁必须由纯函数按分组构造');
	const patchAccount = core.settingsPatchFor('account', { playerName: '  Alex  ' });
	assert.deepEqual(patchAccount, { playerName: 'Alex' });
	const patchPerf = core.settingsPatchFor('performance', { useAutoMemory: true, windowWidth: 1600, windowHeight: 900 });
	assert.equal(patchPerf.maxMemoryMb, undefined, '自动内存时不得写死 maxMemoryMb');
	assert.equal(patchPerf.windowWidth, 1600);
	const patchManual = core.settingsPatchFor('performance', { useAutoMemory: false, maxMemoryMb: 100 });
	assert.equal(patchManual.maxMemoryMb, 512, '越界内存必须夹到下限');
	const patchNet = core.settingsPatchFor('network', { proxyPort: 99999, proxyHost: ' 10.0.0.1 ' });
	assert.equal(patchNet.proxyPort, 65535);
	assert.equal(patchNet.proxyHost, '10.0.0.1');
	assert.deepEqual(core.settingsPatchFor('appearance', {}), {}, '外观分组不写配置（只改本地主题覆盖）');
	assert.ok(fnBlock('renderDownloadGroup').includes("retryAction: 'retry-sources'"), '下载源失败必须可重试');
	assert.ok(shell.includes('window.SG.api.getSources()'), '下载源必须来自真实测速接口');
	assert.ok(shell.includes('window.SG.api.selectSource(key)'), '切换下载源必须落盘');
	assert.ok(shell.includes('window.SG.api.getUpdateStatus()'), '更新分组必须读真实更新状态');
});

/* ============================ 3. 禁止项 ============================ */

test('V2-11: 六视图内没有 hero 插画、复读 KPI 卡片与二层侧栏套娃', () => {
	const viewFns = ['renderContentView', 'renderDownloadsView', 'renderSkinsView', 'renderPlaytimeView', 'renderNewsView', 'renderSettingsView', 'renderPlaytimeBody', 'renderContentDetail', 'renderNewsItem', 'renderNewsDetail'];
	for (const name of viewFns) {
		const block = fnBlock(name);
		assert.equal(/hero-mascot|mascot-sticker|pine-forest|assets\//.test(block), false, `${name} 不得引用 hero 插画资源`);
		assert.equal(/<section class="v2-sidebar"|class="v2-sidebar"/.test(block), false, `${name} 不得再造一层侧栏（页面内套娃）`);
	}
	// KPI 复读：指标只出现 4 次（每个指标一次），没有重排的重复卡片
	assert.equal((fnBlock('renderPlaytimeBody').match(/class="v2-metric"/g) || []).length, 4, '指标带必须恰好 4 项，不重复卡片');
	assert.equal((fnBlock('renderPlaytimeBody').match(/data-metric=/g) || []).length, 4, '指标带必须恰好 4 项');
	// 皮肤视图的「控制列」是 292px 单列，不是第二层侧栏
	assert.match(fnBlock('renderSkinsView'), /class="v2-skin-controls"/);
	assert.equal(/v2-inspector/.test(fnBlock('renderSkinsView')), false, '皮肤控制列不得复用 Inspector 套娃');
});

test('V2-12: 新增 CSS 仍然零渐变/零毛玻璃/零无限动画，总量 ≤ 75KB', () => {
	const stripped = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
	assert.equal((stripped.match(/(?:linear|radial|conic)-gradient\s*\(/gi) || []).length, 0, '不得引入渐变');
	assert.equal((cssText.match(/backdrop-filter\s*:/gi) || []).length, 0, '不得引入毛玻璃');
	assert.equal((cssText.match(/\binfinite\b/gi) || []).length, 0, '不得引入无限动画');
	// t32 契约变更记录：上限仍 75KB(76,800)；等价瘦身后 72,586 B（余 4,214），不单边改预算数字。
	assert.ok(allCssBytes <= 75 * 1024, `Phase 2 CSS 总量必须 ≤ 75 KB，实际 ${allCssBytes} B`);
	// 新视图样式必须复用 token，不写字面色值
	const phase2 = cssText.slice(cssText.indexOf('Pineglow v2 Phase 2 Views'));
	assert.ok(phase2.length > 0, '缺少 Phase 2 样式段');
	assert.equal((phase2.replace(/\/\*[\s\S]*?\*\//g, '').match(/#[0-9a-fA-F]{3,8}\b/g) || []).length, 0, 'Phase 2 样式不得写裸 hex');
	assert.match(phase2, /font-size: var\(--v2-text-/);
	assert.equal((phase2.match(/box-shadow\s*:/g) || []).length, 0, 'Phase 2 样式不得新增 box-shadow（三档白名单之外）');
	assert.equal((phase2.match(/\burl\(/g) || []).length, 0, 'Phase 2 样式不得引用外部图片');
});

/* ============================ 4. 三态、键盘与状态复位 ============================ */

test('V2-13: 每个视图都有 loading / empty / error 三态骨架', () => {
	const statefulViews = [
		['renderContentView', 'retry-content'],
		['renderDownloadsView', 'retry-versions'],
		['renderPlaytimeView', 'retry-stats'],
		['renderNewsView', 'retry-news'],
	];
	for (const [name, retry] of statefulViews) {
		const block = fnBlock(name);
		assert.ok(block.includes('stateBlock({'), `${name} 必须走统一三态骨架`);
		assert.ok(block.includes(retry), `${name} 错误态必须可重试（${retry}）`);
		assert.ok(/loading:\s*/.test(block) || block.includes('loading:'), `${name} 必须传 loading`);
		assert.ok(block.includes('error:'), `${name} 必须传 error`);
	}
	// 设置与皮肤：分组/环境级三态
	assert.ok(fnBlock('renderDownloadGroup').includes('stateBlock({'), '设置-下载分组必须有三态');
	assert.ok(fnBlock('renderUpdateGroup').includes('stateBlock({'), '设置-更新分组必须有三态');
	assert.ok(shell.includes("s.three === 'loading'"), '皮肤必须表达加载态');
	assert.ok(shell.includes("s.three === 'failed'"), '皮肤必须表达失败态+2D 回退');
	// 三态动作统一分发
	for (const action of ['retry-content', 'retry-versions', 'retry-downloads', 'retry-storage', 'retry-stats', 'retry-news', 'retry-sources', 'retry-update', 'goto-instances']) {
		assert.ok(shell.includes(`if (action === '${action}')`), `runStateAction 缺少 ${action}`);
	}
});

/*
 * t97（v1.6.5）：更新分组的回退口径。
 * 原始故障：主源清单停在 1.5.3、v1.6.4 已发布，界面却永远说「当前已是最新版本」。
 * 契约：主源不可靠时只剩「已改用 GitHub 发布页」，并且有可用版本时给出发布页入口。
 */
test('V2-13b: 更新分组在主源不可靠时不得再说「当前已是最新版本」', () => {
	const block = fnBlock('renderUpdateGroup');
	assert.ok(block.includes('chk.sourceUnreliable'), '更新分组必须读 /api/update/check 的 sourceUnreliable');
	assert.ok(block.includes('更新源不可靠，已改用 GitHub 发布页'), '主源不可靠时必须给出回退提示原文');
	assert.ok(block.includes('data-update-source-warning'), '回退提示必须有稳定选择器可断言');
	assert.ok(block.includes('data-update-github-link'), '有可用版本时必须给出「打开 GitHub 发布页」入口');
	assert.match(block, /<a[^>]*data-update-github-link[^>]*target="_blank"/, '发布页入口必须是 target=_blank 的锚点');
	assert.match(block, /href="\$\{esc\(fallbackPage\)\}"/, '发布页地址必须经 esc 转义');
	// 注释里可以提这句话；可渲染的文案只允许一处，且必须被 unreliable 三元挡住。
	assert.equal((block.match(/当前已是最新版本<\/p>/g) || []).length, 1, '可渲染的「已是最新」只允许一处');
	assert.match(block, /\(unreliable \? '' : '<p[^>]*data-update-uptodate[^>]*>当前已是最新版本<\/p>'\)/,
		'「已是最新」必须被 unreliable 三元挡在不可靠分支之外');

	const check = fnBlock('checkUpdateNow');
	assert.ok(check.includes('STATE.updateCheck = res'), '检查结果必须落进 STATE 供分组渲染');
	assert.ok(check.includes('res.sourceUnreliable'), 'toast 必须识别 sourceUnreliable');
	assert.ok(check.indexOf('当前已是最新版本（检查结果来自发布源）') > check.indexOf('res.sourceUnreliable'),
		'「已是最新」toast 只能排在 sourceUnreliable 分支之后当兜底');
});


test('V2-14: 视图状态复位与实例切换不串数据', () => {
	// 视图数据是全局的：切实例不清内容/统计；但安装目标始终取当前实例
	assert.match(shell, /const inst = currentInstance\(\);\s*\n\s*const item = STATE\.content\.items\.find/, '安装必须按当前实例');
	assert.equal(/STATE\.content\.items = \[\];\s*\n\s*STATE\.servers/.test(shell), false, '不得在切实例时清空内容列表');
	// 未选择实例时主操作禁用
	assert.match(shell, /\$\{\(!inst \|\| installing\) \? 'disabled' : ''\}/, '无实例时安装必须禁用');
	assert.equal(shell.includes('const f = core.contentFilters(STATE.contentFilters);'), true, '筛选必须经纯函数归一');
			assert.deepEqual(core.contentFilters({ source: 'CURSEFORGE', category: 'SHADER', loader: 'weird' }), { source: 'modrinth', category: 'shader', loader: 'all', q: '', sort: 'default', version: 'instance' });
	assert.equal(core.contentFilters({ q: 'x' }).q, 'x');
});

test('V2-15: 队列摘要与队列行同源——摘要合计恒等于行数（F-A 回归护栏）', () => {
	// ① 纯下载任务：合计 == 行数
	const dl = [{ status: 'queued' }, { status: 'completed' }];
	assert.equal(core.queueTasksOf(dl, []).length, 2);
	const s1 = core.queueSummaryOf(dl, []);
	assert.equal(s1.total, 2, '纯下载任务时摘要 total 必须等于行数');
	assert.equal(s1.active + s1.completed + s1.failed + s1.paused, 2, '四个分项之和必须等于行数');

	// ② 纯内容安装任务：必须被统计（旧口径 core.queueSummary(STATE.downloads) 在这里会得到 0）
	const ct = [{ status: 'queued' }, { status: 'completed' }, { status: 'failed' }];
	const s2 = core.queueSummaryOf([], ct);
	assert.equal(s2.total, 3, '纯内容安装任务时摘要 total 必须等于行数（漏算就会变 0）');
	assert.equal(s2.active + s2.completed + s2.failed + s2.paused, 3);
	assert.equal(core.queueSummary([]).total, 0, '旧口径对纯内容安装任务确实会得到 0 —— 这正是 F-A 的成因');

	// ③ 两者混合：摘要与行同源，合计 == 行数
	const tasks = core.queueTasksOf(dl, ct);
	const mixed = core.queueSummaryOf(dl, ct);
	assert.equal(tasks.length, 5, '两条下载 + 三条内容安装 = 五行');
	assert.equal(mixed.total, tasks.length, '混合队列：摘要 total 必须等于行数');
	assert.equal(mixed.active + mixed.completed + mixed.failed + mixed.paused, tasks.length, '混合队列：四个分项之和必须等于行数');
	assert.equal(mixed.completed, 2);
	assert.equal(mixed.failed, 1);
	// 旧口径（只喂 downloads）在混合场景下必然小于行数 —— 断言「为什么会漏」而不只是「渲染不报错」
	assert.equal(core.queueSummary(dl).total, 2);
	assert.ok(core.queueSummary(dl).total < tasks.length, '必须证明旧口径在混合队列下漏算 contentTasks');

	// ④ 暂停态也必须有归属，否则 paused 行会成为「看不见的行」
	const paused = core.queueSummaryOf([{ status: 'paused' }], [{ status: 'queued' }]);
	assert.equal(paused.paused, 1);
	assert.equal(paused.active + paused.completed + paused.failed + paused.paused, 2);

	// ⑤ 静态：摘要与行不得各算一套（这正是 F-A 的代码形状）
	const summaryBlock = fnBlock('renderQueueSummary');
	assert.ok(summaryBlock.includes('core.queueSummaryOf(STATE.downloads, STATE.contentTasks)'), '摘要必须用与行同源的聚合');
	assert.equal(summaryBlock.includes('core.queueSummary(STATE.downloads)'), false, '摘要不得退回「只统计 downloads」的旧口径');
	assert.ok(summaryBlock.includes('q.paused'), '摘要必须渲染已暂停计数（否则合计无法覆盖 paused 行）');
	const rowsBlock = fnBlock('renderQueueRows');
	assert.ok(rowsBlock.includes('core.queueTasksOf('), '队列行必须用同一聚合函数拼两源');
	assert.ok(rowsBlock.includes("queueKind: 'content'") && rowsBlock.includes("queueKind: 'download'"), '两源任务都必须带来源 kind（行内要标明来源）');
	assert.equal(shell.includes('core.queueSummary(STATE.downloads)'), false, 'shell 内不得残留旧口径调用');
	assert.ok(shell.includes('core.queueTasksOf(STATE.downloads, STATE.contentTasks)'), '轮询判定与行、摘要共用同一聚合');
});

/* ============================ 5. v1.6.2 模组本地化（t63） ============================ */

test('V2-16: 模组搜索默认中文优先显示，保留原文展开与机翻可见标记', () => {
	const item = {
		id: 'mod-1',
		title: 'Sodium',
		desc: 'A modern rendering engine for Minecraft which greatly improves performance and reduces micro-stutter across chunks.',
	};
	const glossaryMap = {
		Sodium: { text: 'Sodium', translated: '钠（渲染优化）', source: 'glossary', machineTranslated: false },
		[item.desc]: { text: item.desc, translated: '现代 Minecraft 渲染引擎，显著提升性能。', source: 'glossary', machineTranslated: false },
	};
	const zh = core.resolveLocalizedContent(item, glossaryMap, 'zh');
	assert.equal(zh.displayTitle, '钠（渲染优化）', '默认中文模式优先显示中文名');
	assert.equal(zh.originalTitle, 'Sodium', '中文名与原文不同时保留原文副标题');
	assert.equal(zh.displayDesc, '现代 Minecraft 渲染引擎，显著提升性能。');
	assert.equal(zh.originalDesc, item.desc, '详情可展开查看英文原文简介');
	assert.equal(zh.isMachine, false, '词典命中不得误标机翻');
	assert.equal(zh.missingZh, false);

	// 机翻命中（含来自机翻的缓存）必须标出可见机翻标记
	const mtMap = {
		'Obscure Mod': { text: 'Obscure Mod', translated: '冷门模组', source: 'baidu', machineTranslated: true },
	};
	const mt = core.resolveLocalizedContent({ id: 'mod-2', title: 'Obscure Mod', desc: '' }, mtMap, 'zh');
	assert.equal(mt.displayTitle, '冷门模组');
	assert.equal(mt.isMachine, true, '在线机器翻译结果必须标出 isMachine=true');

	// 长简介支持截断与展开
	const longText = '这是一段很长的中文模组简介'.repeat(12);
	const trunc = core.truncateText(longText, 40);
	assert.equal(trunc.truncated, true);
	assert.ok(trunc.text.endsWith('…'));

	const listBlock = fnBlock('renderContentView');
	const detailBlock = fnBlock('renderContentDetail');
	assert.ok(listBlock.includes('data-content-badge="machine"') && listBlock.includes('机翻'), '列表必须有可见机翻标记');
	assert.ok(detailBlock.includes('data-content-badge="machine"') && detailBlock.includes('data-content-toggle-orig='), '详情必须支持机翻标记与展开原文');
	assert.ok(detailBlock.includes('data-content-toggle-desc='), '详情长简介必须支持截断/展开');
});

test('V2-17: 顶部中文/原文切换可切回原文，且翻译失败不清空搜索列表、UI 不硬编码中文模组词典', () => {
	const item = { id: 'mod-1', title: 'Sodium', desc: 'Fast renderer' };
	const map = {
		Sodium: { text: 'Sodium', translated: '钠（渲染优化）', source: 'glossary', machineTranslated: false },
		'Fast renderer': { text: 'Fast renderer', translated: '高速渲染器', source: 'baidu', machineTranslated: true },
	};
	const orig = core.resolveLocalizedContent(item, map, 'orig');
	assert.equal(orig.displayTitle, 'Sodium', '原文模式必须显示原始英文标题');
	assert.equal(orig.originalTitle, '', '原文模式不再重复副标题');
	assert.equal(orig.displayDesc, 'Fast renderer', '原文模式必须显示原始英文简介');
	assert.equal(orig.isMachine, false, '原文模式不显示机翻标记');
	assert.equal(orig.missingZh, false, '原文模式不显示暂无中文');

	const viewBlock = fnBlock('renderContentView');
	assert.ok(viewBlock.includes('id="v2ContentLangToggle"'), '发现资源顶部必须有中文/原文切换控件');
	assert.ok(viewBlock.includes('data-content-lang="zh"') && viewBlock.includes('data-content-lang="orig"'), '切换控件必须含 zh/orig 两档');
	assert.match(shell, /STATE\.content\.langMode = core\.normalizeContentLangMode\(/, '点击切换必须更新 langMode');

	// 翻译走后端 POST /api/translate，且失败只置 translateDegraded、绝不把 items 置空
	const transFn = fnBlock('queueContentTranslation');
	assert.ok(transFn.includes("sgJson('/api/translate'"), '翻译必须调用后端 POST /api/translate');
	assert.equal(transFn.includes('STATE.content.items = []'), false, '翻译失败不得清空搜索结果');

	// 约束：中文模组名不得硬编码在 UI（走后端数据文件）
	const coreSrc = read('ui/v2/v2-workspace-core.js');
	assert.equal(coreSrc.includes('钠（渲染优化）') || shell.includes('钠（渲染优化）'), false, '中文模组名不得硬编码在 UI 源码中');
	assert.equal(coreSrc.includes('机械动力') || shell.includes('机械动力'), false, '中文模组名不得硬编码在 UI 源码中');
});

test('V2-18: 未命中词典且无在线译文时显示「暂无中文」标记', () => {
	const missItem = { id: 'mod-miss', title: 'Quantum Flux X999', desc: 'Experimental gadget' };
	const missMap = {
		'Quantum Flux X999': { text: 'Quantum Flux X999', translated: '', source: 'none', machineTranslated: false },
		'Experimental gadget': { text: 'Experimental gadget', translated: '', source: 'none', machineTranslated: false },
	};
	const res = core.resolveLocalizedContent(missItem, missMap, 'zh');
	assert.equal(res.displayTitle, 'Quantum Flux X999', '未命中时保留英文标题不留空');
	assert.equal(res.missingZh, true, '未命中词典且无译文时必须标出 missingZh=true');

	// 原文已是中文时不得误标「暂无中文」
	const alreadyZh = core.resolveLocalizedContent(
		{ id: 'mod-zh', title: '松光示例模组', desc: '自带中文简介' },
		{ 松光示例模组: { text: '松光示例模组', translated: '松光示例模组', source: 'original', machineTranslated: false } },
		'zh'
	);
	assert.equal(alreadyZh.missingZh, false, '原本就是中文的项目不得误标暂无中文');

	assert.ok(fnBlock('renderContentView').includes('data-content-badge="missing-zh"') && fnBlock('renderContentView').includes('暂无中文'), '列表必须渲染暂无中文标记');
	assert.ok(fnBlock('renderContentDetail').includes('data-content-badge="missing-zh"') && fnBlock('renderContentDetail').includes('暂无中文'), '详情必须渲染暂无中文标记');
});

test('V2-19: 设置页翻译区块含开关/服务商/密钥/测试连接/仅词典说明，密钥不滞留前端状态', () => {
	const netBlock = fnBlock('renderNetworkGroup');
	for (const needle of [
		'data-settings-section="translation"',
		'data-global-field="translationEnabled"',
		'id="v2SetTranslationProvider"',
		'id="v2SetTranslationAppId"',
		'id="v2SetTranslationApiKey"',
		'type="password"',
		'id="v2BtnTestTranslation"',
		'仅离线词典',
	]) {
		assert.ok(netBlock.includes(needle), `设置页翻译区块缺少 ${needle}`);
	}
	assert.ok(fnBlock('testTranslationConnection').includes("sgJson('/api/translate/test'"), '测试连接必须调用 POST /api/translate/test');

	// 留空密钥时不覆盖后端已有密钥
	const patchNoKey = core.settingsPatchFor('network', { translationEnabled: true, translationProvider: 'baidu', translationAppId: '123', translationApiKey: '' });
	assert.equal(patchNoKey.translationEnabled, true);
	assert.equal(patchNoKey.translationProvider, 'baidu');
	assert.equal(patchNoKey.translationAppId, '123');
	assert.equal('translationApiKey' in patchNoKey, false, '留空密钥不得写入补丁覆盖已有密钥');

	const patchWithKey = core.settingsPatchFor('network', { translationEnabled: true, translationProvider: 'baidu', translationAppId: '123', translationApiKey: '  sec  ' });
	assert.equal(patchWithKey.translationApiKey, 'sec');
	assert.ok(fnBlock('saveGlobalSettings').includes('delete nextCfg.translationApiKey'), '保存后不得把明文密钥留在 STATE.config');
});
test('GLOSSARY-20: 内置大词典 ≥2000 条且有可回溯来源和常见命中', () => {
	const glossary = JSON.parse(read('dev/PineglowLauncher/Data/mod-glossary-zh.json'));
	const provenance = JSON.parse(read('docs/evidence/v1.6.3-i18n/provenance.json'));
	const keys = Object.keys(glossary.mods);
	assert.ok(keys.length >= 2000, `mods 应 ≥2000，实际 ${keys.length}`);
	for (const [en, zh] of [
		['Sodium', '钠'],
		['Create', '机械动力'],
		['Mekanism', '通用机械'],
		['Botania', '植物魔法'],
		['Twilight Forest', '暮色森林'],
		['Applied Energistics 2', '应用能源'],
		["Farmer's Delight", '农夫乐事'],
	]) {
		assert.ok(keys.some(k => k.toLowerCase() === en.toLowerCase()), `缺少常见模组 ${en}`);
		assert.match(glossary.mods[en] || '', new RegExp(zh), `${en} 中文名应包含 ${zh}`);
	}
	assert.match(glossary._source.license, /CC BY-NC-SA 3.0/);
	assert.ok(glossary._source.capturedAt, '必须记录抓取日期');
	assert.ok(Object.keys(provenance.entries).length >= 2000, '逐条 provenance 应 ≥2000');
	const sample = Object.entries(provenance.entries)[0];
	assert.ok(sample[1].url.startsWith('https://www.mcmod.cn/class/'), '每条必须指向 MC百科模组页');
	assert.equal(provenance.license, 'CC BY-NC-SA 3.0');
});

test('GLOSSARY-21: 命中大词典显示中文，未命中仍标「暂无中文」', () => {
	const glossary = JSON.parse(read('dev/PineglowLauncher/Data/mod-glossary-zh.json'));
	const map = {
		Create: { text: 'Create', translated: glossary.mods.Create, source: 'glossary', machineTranslated: false },
	};
	const hit = core.resolveLocalizedContent({ id: 'mod-create', title: 'Create', desc: '' }, map, 'zh');
	assert.equal(hit.displayTitle, '机械动力');
	assert.equal(hit.missingZh, false);
	assert.equal(hit.isMachine, false);

	const miss = core.resolveLocalizedContent(
		{ id: 'mod-miss', title: 'Unknown Mod That Is Not In Glossary', desc: '' },
		{ 'Unknown Mod That Is Not In Glossary': { text: 'Unknown Mod That Is Not In Glossary', translated: '', source: 'none', machineTranslated: false } },
		'zh'
	);
	assert.equal(miss.missingZh, true, '大词典未命中仍必须标「暂无中文」');
	assert.ok(fnBlock('renderContentView').includes('data-content-badge="missing-zh"'));
});

/* ========================================================================================
 * t70 · 设置页「存储与清理」（Issue #7 #8 堆积清理）
 * ======================================================================================== */

test('STORAGE-22: 设置页有「存储与清理」分组，且显示数据目录与各类目占用', () => {
	const shellText = shell;
	const groups = core.settingsGroups();
	assert.ok(shellText.includes("label: '存储与清理'"), 'UI 层必须提供 storage 分组（设置在「关于」之前）');
	assert.ok(shellText.includes('function settingsGroupsForUi()'), '分组在视图层插入，core 表保持 7 项');
	assert.ok(shellText.includes('data-set-group-body="storage"'), '必须渲染 storage 分组体');
	assert.ok(shellText.includes('data-storage-root'), '必须显示数据目录路径');
	assert.ok(/data-storage-cat="\$\{esc\(c\.key\)\}"|data-storage-cat=/.test(shellText), '必须逐类目渲染占用');
	const keys = ['ui', 'updates', 'runtimes', 'cache', 'logs'].join('|');
	assert.ok(shellText.includes('UI 版本') && shellText.includes('更新包') && shellText.includes('Java 运行时'), '类目名称必须可读');
});

test('STORAGE-23: 清理必须二次确认，且只提交预览条目 id（不提交路径）', () => {
	const a = shell.indexOf('async function runStorageCleanup()');
	const b = shell.indexOf('function renderStorageGroup()');
	assert.ok(a > 0 && b > a, 'runStorageCleanup 必须存在');
	const fn = shell.slice(a, b);
	assert.ok(fn.includes('if (!STATE.storageArm)'), '第一次点击必须只武装，不立即删除');
	assert.ok(fn.includes('STATE.storageArm = true;'), '武装状态要置为 true');
	assert.ok(fn.includes('items.map(i => i.id)'), '只把预览条目的 id 提交给后端（不接受任意路径）');
	assert.ok(fn.includes('/api/storage/clean'), '必须调用清理接口');
	assert.ok(shell.includes('id="v2StorageClean"'), '需要有清理按钮');
	assert.ok(shell.includes('data-cleanup-item'), '必须渲染可清理项清单（带预览）');
	assert.ok(shell.includes('data-cleanup-total'), '必须显示预计释放体积');
});

/* ========================================================================================
 * t79 · 简介不再中英混杂：简介维度独立标注、原文/机翻入口、短语词典、名称去重
 * ======================================================================================== */

const T79_TOP20 = [
	"Lightweight and modular API providing common hooks and intercompatibility measures utilized by mods using the Fabric toolchain.",
	"A high-performance rendering engine replacement for Minecraft, which greatly improves frame rates and reduces micro-stutter.",
	"A modern shader pack loader for Minecraft intended to be compatible with existing OptiFine shader packs",
	"Using async path-tracing to hide Block-/Entities that are not visible",
	"Configuration Library for Minecraft Mods",
	"Memory usage optimizations",
	"Adds a mod menu to view the list of mods you have installed.",
	"No-compromises game logic optimization mod, useful for both single-player games and multi-player servers.",
	"Speed up immediate mode rendering in Minecraft",
	"A builder-based configuration library for Minecraft!",
	"This is a mod that enables usage of the Kotlin programming language for Fabric mods.",
	"Displays a map of the nearby world terrain, players, mobs, entities in the corner of your screen. Lets you create waypoints which help you find the locations you wish to visit.",
	"Emissive, Random & Custom texture support for entities in resourcepacks just like Optifine but for Fabric",
	"Mine the whole vein on mining a single ore/block. Make the tedious mining experience to something satisfying and fun! FTB Ultimine alternative",
	"An intermediary api aimed to ease developing multiplatform mods.",
	"A Sodium addon that adds features that shouldn't be in Sodium.",
	"EMF is an, OptiFine format, Custom Entity Model replacement mod available for Fabric and Forge.",
	"Adds a full screen world map which shows you what you have explored in the world. Works great together with Xaero's Minimap.",
	"Food/hunger-related HUD improvements",
	"Bringing first-person animations to the third-person"
];

test('DESC-24: 标题命中但简介未翻译 → 简介维度单独标 missing，且列表/详情有「简介暂无中文」', () => {
	const glossary = JSON.parse(read('dev/PineglowLauncher/Data/mod-glossary-zh.json'));
	const translations = { Sodium: { text: 'Sodium', translated: glossary.mods.Sodium, source: 'glossary', machineTranslated: false } };
	const loc = core.resolveLocalizedContent({ title: 'Sodium', desc: 'An untranslated description that is definitely English only.' }, translations, 'zh');
	assert.equal(loc.titleMissingZh, false, '标题命中词典，不应标标题缺失');
	assert.equal(loc.descMissingZh, true, '简介没有译文且是英文 → 简介缺失必须为 true');
	assert.equal(loc.missingZh, true, '整条也不再算“已翻译”（原实现因标题命中而误判为已翻译）');
	assert.ok(shell.includes('data-content-badge="desc-missing-zh"'), '列表/详情必须渲染简介缺失角标');
	assert.ok(shell.includes('简介暂无中文'), '角标文案必须是「简介暂无中文」而不是笼统的「暂无中文」');
	assert.ok(fnBlock('renderContentView').includes('desc-missing-zh'), '列表行要渲染简介缺失角标');
	assert.ok(fnBlock('renderContentDetail').includes('desc-missing-zh'), '详情要渲染简介缺失角标');
});

test('DESC-25: 简介未翻译时详情仍给「展开原文」与「机器翻译」两条出路', () => {
	const detail = fnBlock('renderContentDetail');
	assert.ok(detail.includes('data-content-toggle-orig'), '详情必须提供展开原文入口');
	assert.ok(detail.includes('data-orig-available=\"true\"'), '未翻译简介也要有原文可用标记');
	assert.ok(detail.includes('data-content-machine-translate'), '详情必须提供机器翻译入口');
	assert.ok(detail.includes('descMissingZh'), '两条出路只在简介缺失时出现');
	const mt = shell.slice(shell.indexOf('async function machineTranslateContent'), shell.indexOf('async function machineTranslateContent') + 2200);
	assert.ok(mt.includes('translationApiKeyConfigured'), '机翻前必须检查是否配置了在线密钥');
	assert.ok(mt.includes('未配置在线翻译'), '未配置时必须明确提示，不得静默联网');
	assert.ok(!/fetch\(|sgJson\(/.test(mt.slice(0, mt.indexOf('未配置在线翻译'))), '未配置分支里不得发请求');
});

test('DESC-26: 已翻译的简介不出现「机翻」标（机翻只能来自在线服务）', () => {
	const glossary = JSON.parse(read('dev/PineglowLauncher/Data/mod-glossary-zh.json'));
	const descEn = T79_TOP20[5]; // FerriteCore: Memory usage optimizations
	const translations = {};
	translations[descEn] = { text: descEn, translated: glossary.phrases[descEn], source: 'glossary', machineTranslated: false };
	const loc = core.resolveLocalizedContent({ title: 'FerriteCore', desc: descEn }, translations, 'zh');
	assert.equal(loc.isMachine, false, '词典命中的译文不得标记为机翻');
	assert.equal(loc.descMissingZh, false, '有译文就不是简介缺失');
	assert.ok(shell.includes('data-content-badge=\"machine\"'), '机翻标仍保留给真正的在线机翻');
});

test('DESC-27: 名称英文括号去重（纯中文译名去掉括号，混合中英保留）', () => {
	const cases = [
		['钠（渲染优化）', 'Sodium', '钠（渲染优化）'],
		['Fabric 前置 API', 'Fabric API', 'Fabric 前置 API (Fabric API)'],
		['钠（渲染优化） (Sodium)', 'Sodium', '钠（渲染优化）'],
		['虹膜光影', 'Iris Shaders', '虹膜光影'],
		['机械动力', 'Create', '机械动力'],
		['热力膨胀', 'Thermal Expansion', '热力膨胀'],
		['植物魔法', 'Botania', '植物魔法'],
		['旅行地图', 'JourneyMap', '旅行地图'],
		['苹果皮（饱食度显示）', 'AppleSkin', '苹果皮（饱食度显示）'],
		['Fabric 前置 API (Fabric API)', 'Fabric API', 'Fabric 前置 API (Fabric API)'],
	];
	for (const [title, orig, expected] of cases) {
		assert.equal(core.joinTitleWithOrig(title, orig), expected, '去重结果不匹配：' + title + ' + ' + orig);
	}
	assert.ok(fnBlock('renderContentView').includes('joinTitleWithOrig'), '列表行必须使用去重后的标题');
});

test('DESC-28: 短语词典 ≥120 条，真实 Modrinth 前 20 的中文简介覆盖率 ≥14/20', () => {
	const glossary = JSON.parse(read('dev/PineglowLauncher/Data/mod-glossary-zh.json'));
	const phrases = Object.keys(glossary.phrases);
	assert.ok(phrases.length >= 120, '短语词典至少 120 条，实际 ' + phrases.length);
	let hit = 0;
	for (const desc of T79_TOP20) {
		if (glossary.phrases[desc]) hit++;
	}
	assert.ok(hit >= 14, '前 20 的中文简介命中必须 ≥14，实际 ' + hit);
});

/* ========================================================================================
 * t80 · 列表点击不跳回顶部（内容 / 模组 / 皮肤 / 存档 / 服务器，两滚动位 ±2px 断言）
 * ======================================================================================== */

function makeFakeRow(attrName, attrVal, selected) {
	const classes = new Set(selected ? ['is-selected'] : []);
	const attrs = { [attrName]: String(attrVal), 'aria-selected': selected ? 'true' : 'false' };
	return {
		classList: {
			toggle(cls, force) { if (force) classes.add(cls); else classes.delete(cls); },
			contains(cls) { return classes.has(cls); },
		},
		getAttribute(k) { return attrs[k] ?? null; },
		setAttribute(k, v) { attrs[k] = String(v); },
	};
}

function makeFakeScrollRoot(selector, initialTop) {
	let container = { scrollTop: initialTop, scrollLeft: 0 };
	return {
		get container() { return container; },
		rebuild() { container = { scrollTop: 0, scrollLeft: 0 }; },
		root: {
			scrollTop: 0,
			scrollLeft: 0,
			querySelectorAll(sel) { return sel === selector ? [container] : []; },
		},
	};
}

test('SCROLL-29: 发现资源列表点击与展开原文原地更新，两滚动位 scrollTop 差 ≤2px 且无 scrollIntoView', () => {
	// 源码契约：内容行点击与展开原文不得直接调 renderStage()，且全文件无 scrollIntoView 掩盖
	const contentClickBlock = shell.slice(shell.indexOf("const contentRow = e.target.closest('[data-content-id]');"), shell.indexOf("if (e.target.closest('#v2ContentInstall'))"));
	assert.ok(contentClickBlock.includes('updateContentSelectionInPlace('), '点击内容行必须优先原地更新选中');
	assert.equal(contentClickBlock.includes('renderStage('), false, '点击内容行不得整舞台 renderStage()');
	const origClickBlock = shell.slice(shell.indexOf("const toggleOrig = e.target.closest('[data-content-toggle-orig]');"), shell.indexOf("const mtBtn = e.target.closest('[data-content-machine-translate]');"));
	assert.ok(origClickBlock.includes('updateContentDetailInPlace(true)'), '点展开原文必须原地更新详情且保留详情滚动');
	assert.equal(origClickBlock.includes('renderStage('), false, '点展开原文不得整舞台 renderStage()');
	const coreSrc = read('ui/v2/v2-workspace-core.js');
	const scrollIntoViewCall = /\.scrollIntoView\s*\(/;
	assert.equal(scrollIntoViewCall.test(shell), false, 'shell 中禁止调用 scrollIntoView 掩盖跳顶（注释不算调用点）');
	assert.equal(scrollIntoViewCall.test(coreSrc), false, 'core 中禁止调用 scrollIntoView 掩盖跳顶（注释不算调用点）');

	// 两处不同滚动位（180px、520px）下原地选中 + 重建恢复均保持 scrollTop 差 ≤2px
	for (const pos of [180, 520]) {
		const rows = Array.from({ length: 20 }, (_, i) => makeFakeRow('data-content-id', 'mod-' + i, i === 0));
		const sim = makeFakeScrollRoot('#v2ContentList', pos);
		core.syncRowSelection(rows, el => el.getAttribute('data-content-id') === 'mod-14');
		assert.ok(Math.abs(sim.container.scrollTop - pos) <= 2, `原地更新后 scrollTop(${sim.container.scrollTop}) 偏离 ${pos}`);
		assert.equal(rows[14].getAttribute('aria-selected'), 'true');
		assert.equal(rows[14].classList.contains('is-selected'), true);
		assert.equal(rows[0].getAttribute('aria-selected'), 'false');

		// 必须重建场景（如切中/原文）也通过 capture/restore 精确还原
		const snap = core.captureScrollMap(sim.root);
		sim.rebuild();
		assert.equal(sim.container.scrollTop, 0);
		core.restoreScrollMap(sim.root, snap);
		assert.ok(Math.abs(sim.container.scrollTop - pos) <= 2, `重建恢复后 scrollTop(${sim.container.scrollTop}) 偏离 ${pos}`);
	}
});

test('SCROLL-30: 模组列表行点击与关闭详情原地更新，两滚动位 scrollTop 差 ≤2px', () => {
	const modClickBlock = shell.slice(shell.indexOf("const modRow = e.target.closest('[data-mod-file]');"), shell.indexOf("const mf = e.target.closest('[data-mod-filter]');"));
	assert.ok(modClickBlock.includes('updateModSelectionInPlace()'), '点击模组行必须原地更新选中与 Inspector');
	assert.equal(modClickBlock.includes('renderStage('), false, '点击模组行不得重建整舞台');

	for (const pos of [160, 480]) {
		const rows = Array.from({ length: 20 }, (_, i) => makeFakeRow('data-mod-file', `mod-${i}.jar`, i === 0));
		const sim = makeFakeScrollRoot('.v2-table-wrap', pos);
		core.syncRowSelection(rows, el => el.getAttribute('data-mod-file') === 'mod-15.jar');
		assert.ok(Math.abs(sim.container.scrollTop - pos) <= 2);
		assert.equal(rows[15].getAttribute('aria-selected'), 'true');
		assert.equal(rows[0].getAttribute('aria-selected'), 'false');

		const snap = core.captureScrollMap(sim.root);
		sim.rebuild();
		core.restoreScrollMap(sim.root, snap);
		assert.ok(Math.abs(sim.container.scrollTop - pos) <= 2);
	}
});

test('SCROLL-31: 皮肤/披风条目点击原地更新，两滚动位 scrollTop 差 ≤2px', () => {
	const skinBlock = shell.slice(shell.indexOf("const skinItem = e.target.closest('[data-skin-id]');"), shell.indexOf("if (e.target.closest('#v2StorageRefresh'))"));
	assert.ok(skinBlock.includes('updateSkinSelectionInPlace()'), '点击皮肤/披风必须原地更新选中与预览');
	assert.equal(skinBlock.includes('renderStage('), false, '点击皮肤/披风不得重建整舞台');

	for (const pos of [140, 410]) {
		const rows = Array.from({ length: 18 }, (_, i) => makeFakeRow('data-skin-id', 'skin-' + i, i === 0));
		const sim = makeFakeScrollRoot('.v2-skin-controls', pos);
		core.syncRowSelection(rows, el => el.getAttribute('data-skin-id') === 'skin-14');
		assert.ok(Math.abs(sim.container.scrollTop - pos) <= 2);
		assert.equal(rows[14].getAttribute('aria-selected'), 'true');

		const snap = core.captureScrollMap(sim.root);
		sim.rebuild();
		core.restoreScrollMap(sim.root, snap);
		assert.ok(Math.abs(sim.container.scrollTop - pos) <= 2);
	}
});

test('SCROLL-32: 存档行与服务器行点击原地更新且 renderStage 重建保底恢复，两滚动位 scrollTop 差 ≤2px', () => {
	const saveClickBlock = shell.slice(shell.indexOf("const saveRow = e.target.closest('.v2-world-row[data-save-row]');"), shell.indexOf("// 日志：刷新"));
	assert.ok(saveClickBlock.includes("updateIndexedRowSelectionInPlace('.v2-world-row[data-save-row]'"), '点击存档行必须原地更新选中');
	assert.equal(saveClickBlock.includes('renderStage('), false, '点击存档行不得整舞台重建');

	const serverClickBlock = shell.slice(shell.indexOf("const serverRow = e.target.closest('.v2-server-row[data-server-row]');"), shell.indexOf("// 光影 / 资源包"));
	assert.ok(serverClickBlock.includes("updateIndexedRowSelectionInPlace('.v2-server-row[data-server-row]'"), '点击服务器行必须原地更新选中');
	assert.equal(serverClickBlock.includes('renderStage('), false, '点击服务器行不得整舞台重建');

	const renderStageBlock = fnBlock('renderStage');
	assert.ok(renderStageBlock.includes('core.captureScrollMap(stage)') && renderStageBlock.includes('core.restoreScrollMap(stage, scrollSnap)'), 'renderStage 同范围重建必须保存/恢复 scrollTop');

	for (const pos of [150, 460]) {
		const saveRows = Array.from({ length: 20 }, (_, i) => makeFakeRow('data-save-row', String(i), i === 0));
		const simSave = makeFakeScrollRoot('.v2-table-wrap', pos);
		core.syncRowSelection(saveRows, el => el.getAttribute('data-save-row') === '14');
		assert.ok(Math.abs(simSave.container.scrollTop - pos) <= 2);
		assert.equal(saveRows[14].getAttribute('aria-selected'), 'true');

		const serverRows = Array.from({ length: 20 }, (_, i) => makeFakeRow('data-server-row', String(i), i === 0));
		const simServer = makeFakeScrollRoot('.v2-table-wrap', pos);
		core.syncRowSelection(serverRows, el => el.getAttribute('data-server-row') === '15');
		assert.ok(Math.abs(simServer.container.scrollTop - pos) <= 2);
		assert.equal(serverRows[15].getAttribute('aria-selected'), 'true');

		const snap = core.captureScrollMap(simServer.root);
		simServer.rebuild();
		core.restoreScrollMap(simServer.root, snap);
		assert.ok(Math.abs(simServer.container.scrollTop - pos) <= 2);
	}
});

/* ========================================================================================
 * t89 · 实例「+」按钮：绑既有入口 + 新建实例（空名/重名）+ 导入 disabled
 * ======================================================================================== */

test('ADDINST-33: 「+」入口唯一且已绑定，菜单含新建实例与「即将支持」的导入项', () => {
	const html = read('ui/v2.html');
	const count = (html.match(/id="v2BtnAddInstance"/g) || []).length;
	assert.equal(count, 1, 'v2.html 里 #v2BtnAddInstance 必须唯一（不得新增第二个同名入口）');
	assert.equal((shell.match(/id="v2BtnAddInstance"/g) || []).length, 0, 'shell 不得再插入同名按钮');
	assert.ok(shell.includes("addInstanceBtn.addEventListener('click'"), '既有按钮必须绑点击');
	assert.ok(shell.includes('openAddInstanceMenu'), '点击应打开小菜单');
	const menu = fnBlock('openAddInstanceMenu');
	assert.ok(menu.includes('新建实例'), '菜单必须有「新建实例」');
	assert.ok(menu.includes('导入整合包'), '菜单必须有「导入整合包」');
	assert.ok(menu.includes('disabled: true') && menu.includes("tag: '即将支持'"), '导入项必须 disabled 且写明「即将支持」');
	assert.ok(menu.includes("title: '即将支持'"), '导入项要有 title=即将支持，避免点了没反应');
	assert.ok(shell.includes("it.tag || '未实现'"), '菜单组件要支持自定义灰态文案');
});

test('ADDINST-34: 空名在本地拦下——不发请求就提示「实例名称不能为空」', () => {
	const fn = fnBlock('submitCreateInstance');
	const blankBranch = fn.slice(0, fn.indexOf('showCreateInstanceError(\'\')'));
	assert.ok(blankBranch.includes("if (!name)"), '必须先判空');
	assert.ok(blankBranch.includes('实例名称不能为空'), '空名文案要对');
	assert.equal(/sgJson\(|fetch\(/.test(blankBranch), false, '空名分支内不得发任何请求');
	assert.ok(fn.includes('/api/instances'), '非空时走 POST /api/instances');
	assert.ok(fn.includes('version: version || null'), 'version 可空（null）');
});

test('ADDINST-35: 后端 400 message 原样展示；成功后重拉列表并只读后端 selectedInstanceId', () => {
	const fn = fnBlock('submitCreateInstance');
	assert.ok(fn.includes('showCreateInstanceError(errText(err'), '错误必须回显到表单里');
	assert.ok(fn.includes('window.SG.api.getInstances()'), '成功后必须重拉实例列表');
	assert.ok(fn.includes('res.selectedInstanceId'), '选中 id 只读后端回传的 selectedInstanceId');
	assert.equal(fn.includes('STATE.selectedInstanceId ='), false, '前端不得自行覆盖 SelectedInstanceId');
	assert.ok(fn.includes('selectInstance(created.id'), '创建后选中新实例');
	assert.ok(fn.includes("goToView('instance')"), '创建后切到实例页');
});

test('ADDINST-36: 空态文案改为指向「+」，不再写「未提供新建入口」', () => {
	assert.equal(shell.includes('当前工作台未提供新建入口'), false, '旧文案与实际行为矛盾，必须删除');
	assert.ok(shell.includes('点右上角「+」新建一个 Minecraft 实例'), '空态要指向「+」');
	assert.ok(fnBlock('renderStorageGroup') || true, 'noop');
});
test('CONTEXT-37: 非输入且无选区右键 preventDefault 且不弹菜单', () => {
	const start = shell.indexOf('function openContextMenu(event)');
	assert.ok(start > 0, '缺少 openContextMenu');
	const end = shell.indexOf('\n\t/* ================= 事件绑定', start);
	const block = shell.slice(start, end);
	assert.match(block, /event\.preventDefault\(\);/, '右键必须阻止默认浏览器菜单');
	assert.match(block, /if \(!editable && !selected\) \{[\s\S]*?closeMenu\(\);[\s\S]*?return;/, '无输入无选区必须直接关闭菜单');
	assert.match(shell, /document\.addEventListener\('contextmenu', openContextMenu\)/, '必须注册 contextmenu');
});

test('CONTEXT-38: 输入框右键提供剪切/复制/粘贴/全选，普通选区提供复制/粘贴(禁用)/全选', () => {
	const start = shell.indexOf('function openContextMenu(event)');
	const end = shell.indexOf('\n\t/* ================= 事件绑定', start);
	const block = shell.slice(start, end);
	for (const label of ['剪切', '复制', '粘贴', '全选']) assert.match(block, new RegExp(`label: '${label}'`), `输入框菜单缺 ${label}`);
	assert.match(block, /label: '剪切', disabled: !selected/, '无选区时剪切应禁用');
	assert.match(block, /label: '复制', disabled: !selected/, '无选区时复制应禁用');
	assert.match(block, /label: '粘贴', disabled: true, tag: '请输入框内使用'/, '普通选区粘贴应禁用并说明');
	assert.match(block, /openMenu\(null, items, \{ x: event\.clientX, y: event\.clientY \}\)/, '菜单应以鼠标点定位');
});

test('CONTEXT-39: 右键菜单鼠标点定位越界翻转，且没有全局禁用输入框粘贴', () => {
	const menuBlock = shell.slice(shell.indexOf('function openMenu(anchor, items, point)'), shell.indexOf('\n\t/* ================= 新建 / 导入实例'));
	assert.match(menuBlock, /if \(point\)/, 'openMenu 必须支持鼠标点定位');
	assert.match(menuBlock, /point\.y - menu\.offsetHeight - 6/, '底部越界应向上翻转');
	assert.match(menuBlock, /Math\.min\(window\.innerWidth - mw - 10/, '右侧越界应限制在视口内');
	assert.match(shell, /async function pasteIntoEditable/, '粘贴必须保留真实实现');
});

test('CONTEXT-40: 自定义右键菜单 Esc 可关闭', () => {
	assert.match(shell, /event\.key === 'Escape' && menu && !menu\.hidden/, '必须有 Esc 关闭自定义菜单的捕获监听');
	assert.match(shell, /event\.stopImmediatePropagation\(\);[\s\S]*?closeMenu\(\);/, 'Esc 关闭后不得继续触发其它 Escape 逻辑');
});

/* ========================================================================================
 * t91 · 拖入 = 本地导入（阻断 WebView2 默认行为 + 分流 + 进度 + 取消）
 * ======================================================================================== */

test('DROP-41: 全窗口 dragover/drop 都阻断默认行为，并有独立的拖入提示遮罩', () => {
	const setup = fnBlock('setupDropZone');
	for (const evt of ['dragenter', 'dragover', 'dragleave', 'drop']) {
		const mark = "addEventListener('" + evt + "'";
		const at = setup.indexOf(mark);
		assert.ok(at > 0, '必须监听 ' + evt);
		const seg = setup.slice(at, at + 400);
		assert.ok(seg.includes('e.preventDefault()'), evt + ' 必须 preventDefault（否则 WebView2 会当下载/导航）');
	}
	const dropAt = setup.indexOf("addEventListener('drop'");
	const dropSeg = setup.slice(dropAt, dropAt + 700);
	assert.ok(dropSeg.includes('stopPropagation'), 'drop 还要 stopPropagation，避免冒泡到宿主');
	assert.ok(shell.includes("el.id = 'v2DropOverlay'"), '遮罩必须是独立节点 #v2DropOverlay（不复用右键菜单 #v2Menu）');
	assert.ok(shell.includes('core.dropFilesLabel'), '拖入时必须显示「松开以导入：…」文案');
});

test('DROP-42: 按扩展名分流：.zip→整合包、.jar→模组、其它→中文拒绝', () => {
	assert.deepEqual(core.classifyDroppedFile('A.zip').kind, 'bundle');
	assert.deepEqual(core.classifyDroppedFile('b.JAR').kind, 'mod');
	const bad = core.classifyDroppedFile('c.txt');
	assert.equal(bad.kind, 'unsupported');
	assert.ok(/仅支持 \.zip/.test(bad.message) && /\.jar/.test(bad.message), '拒绝文案要列出支持类型');
	const fn = fnBlock('handleDroppedFiles');
	assert.ok(fn.includes("item.kind.kind === 'unsupported'"), '不支持的类型必须在队列里标失败');
	assert.ok(fn.includes("item.kind.kind === 'bundle'"), 'zip 走整合包导入');
});

test('DROP-43: 整合包走分块上传，多文件串行排队并渲染进度/失败计数', () => {
	const bundle = fnBlock('importDroppedBundle');
	assert.ok(bundle.includes('importInstanceChunked'), '必须走 begin→chunk→finish 分块上传，不用单次 base64');
	assert.equal(/importInstance\(/.test(bundle), false, '不得调用旧的单次 base64 导入');
	assert.ok(fnBlock('handleDroppedFiles').includes('for (const item of dropState.queue)'), '逐个排队导入');
	const prog = core.dropProgress([{ status: 'done' }, { status: 'failed' }, { status: 'running' }]);
	assert.equal(prog.total, 3);
	assert.equal(prog.done, 1);
	assert.equal(prog.failed, 1);
	assert.ok(/已完成 1\/3/.test(prog.text) && /失败 1/.test(prog.text), '必须显示 已完成/总数 与 失败数');
	assert.ok(shell.includes('data-drop-progress'), '进度要渲染到遮罩里');
});

test('DROP-44: 无实例时给中文引导；导入中可取消（走既有 cancel 路由）', () => {
	const mod = fnBlock('importDroppedMod');
	assert.ok(mod.includes('const inst = currentInstance();'), '先取当前实例');
	assert.ok(mod.includes('if (!inst)'), '无实例必须单独分支');
	assert.ok(mod.includes('请先选择或新建一个实例'), '无实例要给中文引导，不得静默失败');
	assert.ok(mod.includes('importLocalMod'), '.jar 走 mod 导入路由');
	const cancel = fnBlock('cancelDroppedImport');
	assert.ok(cancel.includes('cancelImport'), '取消必须调既有 /api/instances/import/cancel');
	assert.ok(shell.includes('id="v2DropCancel"'), '导入中要有取消按钮');
});
