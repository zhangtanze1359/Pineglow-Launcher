'use strict';
/*
 * v15-batch-b-downloads-content.test.cjs —— T-15 / #15 批次 B（downloads + content）硬断言
 * 覆盖：下载页新结构/左 236px 队列栏/推荐 Mod/筛选分组（preview)/动作层级/一键安装；
 *       content 页头与筛选条/3 列卡/首字母占位/加载器筛选/焦点节点保留/空态 CTA/错误重试；
 *       CSS/i18n/feature-map 载体契约。既有测试未删改，保留 T-97/T-66/CV-06 等全部回归。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { liveLauncher, flush } = require('./helpers/live-launcher.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const CSS_OVERLAY = read('ui/css/visual-overlay.css').replace(/\r\n/g, '\n');
const FEATURE_MAP = read('docs/feature-map.md');
const INDEX_HTML = read('ui/index.html');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const INSTANCE = { id: 'i1', name: 'Fabric Test', instanceName: 'Fabric Test', version: '1.21.5', loader: 'Fabric', minecraftVersion: '1.21.5', loaderType: 'Fabric', modsCount: 2, savesCount: 1 };
const LOADERS = {
  fabric: { status: 'available', latestBuild: '0.16.10', buildCount: 12 },
  forge: { status: 'preview', latestBuild: '54.0.1-beta', buildCount: 8 },
  neoforge: { status: 'available', latestBuild: '21.5.14', buildCount: 5 },
  quilt: { status: 'available', latestBuild: '0.28.0', buildCount: 3 },
  optifine: { status: 'unavailable', latestBuild: '', buildCount: 0 },
};
function versions() {
  return [
    { id: '1.21.5', type: 'release', releaseTime: '2026-03-25', installed: false, loaders: { ...LOADERS } },
    { id: '1.21.4', type: 'release', releaseTime: '2025-12-10', installed: true, loaders: { ...LOADERS } },
    { id: '1.21.1', type: 'release', releaseTime: '2024-08-08', installed: true, loaders: { ...LOADERS } },
    { id: '1.21.6-rc1', type: 'snapshot', releaseTime: '2026-06-12', installed: false, loaders: { ...LOADERS } },
    { id: '1.21.6-pre2', type: 'snapshot', releaseTime: '2026-06-02', installed: false, loaders: { ...LOADERS } },
    { id: '25w14a', type: 'snapshot', releaseTime: '2025-04-02', installed: false, loaders: { ...LOADERS } },
  ];
}
function contentHits() {
  return [
    { id: 'sodium', title: 'Sodium', desc: 'Sodium desc', author: 'jellysquid3', downloads: 98200000, versions: ['1.21.5'], loaders: ['fabric', 'forge'], category: 'mod', source: 'modrinth' },
    { id: 'iris', title: 'Iris Shaders', desc: 'Iris desc', author: 'coderbot', downloads: 64500000, versions: ['1.21.5'], loaders: ['fabric', 'neoforge'], category: 'mod', source: 'modrinth' },
    { id: 'lithium', title: 'Lithium', desc: 'Lithium desc', author: 'jellysquid3', downloads: 57100000, versions: ['1.21.5'], loaders: ['fabric', 'forge'], category: 'mod', source: 'modrinth' },
    { id: 'culling', title: 'Entity Culling', desc: 'Culling desc', author: 'tr7zw', downloads: 19950000, versions: ['1.21.5'], loaders: ['fabric'], category: 'mod', source: 'modrinth' },
    { id: 'cloth', title: 'Cloth Config API', desc: 'Cloth desc', author: 'shedaniel', downloads: 19450000, versions: ['1.21.5'], loaders: ['fabric'], category: 'mod', source: 'modrinth' },
    { id: 'ferrite', title: 'FerriteCore', desc: 'Ferrite desc', author: 'malte0811', downloads: 17500000, versions: ['1.21.5'], loaders: ['fabric'], category: 'mod', source: 'modrinth' },
    { id: 'bsl', title: 'BSL Shaders', desc: 'BSL desc', author: 'capttatsu', downloads: 6100000, versions: ['1.21.5'], loaders: ['fabric', 'forge'], category: 'shader', source: 'modrinth' },
    { id: 'complementary', title: 'Complementary Reimagined', desc: 'Comp desc', author: 'EminGT', downloads: 8200000, versions: ['1.21.5'], loaders: ['fabric', 'forge'], category: 'shader', source: 'modrinth' },
  ];
}
function stateBody() {
  return { config: { selectedInstanceId: 'i1', downloadSource: 'official', appVersion: '1.5.0' }, instances: [INSTANCE], accounts: [], java: [] };
}
function addContentView(app) {
  const v = app.document.createElement('div'); v.id = 'view-content'; v.className = 'view'; app.document.body.appendChild(v); return v;
}
function respondDownloads(extra) {
  return (p) => {
    if (p === '/api/state') return stateBody();
    if (p === '/api/versions/remote') return { versions: versions() };
    if (p === '/api/versions') return { local: ['1.21.4', '1.21.1'] };
    if (p === '/api/downloads') return { tasks: [{ id: 't1', name: 'Minecraft 1.21.4 客户端', versionId: '1.21.4', status: 'downloading', progress: 0.64, bytesPerSecond: 8400000 }] };
    if (p === '/api/content/search') return { results: contentHits(), total: contentHits().length };
    if (p === '/api/loaders/availability') return { minecraftVersion: '', loaders: LOADERS, source: 'mock' };
    return extra ? extra(p) : undefined;
  };
}

test('V15-B-01 下载页结构：H1/导航同名、236px 队列栏、分组标签、推荐 Mod 与动作层级', async () => {
  const app = liveLauncher({ config: { downloadSource: 'official' }, respond: respondDownloads() });
  app.ctx.SG.setLocale('zh');
  assert.equal(app.ctx.SG.t('nav.downloads'), '下载', '导航名统一为「下载」');
  app.ctx.SG.setLocale('en');
  assert.equal(app.ctx.SG.t('nav.downloads'), 'Downloads');
  app.ctx.SG.setLocale('zh');
  app.ctx.SG.downloads.reset();
  await app.go('downloads');
  await flush();
  for (let i = 0; i < 20 && app.get('view-downloads').querySelectorAll('#dlRecommend .mod-card').length < 3; i++) await sleep(20);
  await flush();
  const view = app.get('view-downloads');
  assert.match(INDEX_HTML, /data-i18n="nav\.downloads">下载<\/span>/, 'index 静态导航文案同步为「下载」');
  assert.match(view.innerHTML, /<h1[^>]*>下载<\/h1>/, 'H1 与导航同名');
  assert.ok(view.querySelector('#downloadsSubtitle'), '保留副标题');

  assert.ok(view.querySelector('.dl-layout'), '下载页双栏布局');
  assert.ok(view.querySelector('.dl-rail'), '左侧 236px 队列栏');
  assert.ok(view.querySelector('#dlSourceCard'), '当前下载源卡');
  assert.match(view.innerHTML, /data-dl-source-name[^>]*>官方源</);
  assert.ok(view.querySelector('#dlCachedCard'), '已缓存版本卡');
  assert.match(view.querySelector('#dlCachedCard').innerHTML, /data-dl-cached-count[^>]*>2 个</);
  assert.equal(view.querySelectorAll('#dlCachedCard .dl-cached-chip').length, 2);
  assert.equal(view.querySelector('[data-dl-queue-count]').textContent.trim(), '1 项进行中');
  assert.equal(view.querySelectorAll('#dlTasks .dl-task').length, 1);
  assert.ok(view.querySelector('.dl-filter-label'), '筛选组标签');
  const labelHtml = [...view.querySelectorAll('.dl-filter-label')].map((e) => e.outerHTML || e.innerHTML).join('');
  assert.ok(view.innerHTML.includes('版本类型') && view.innerHTML.includes('加载器'), '筛选组标签齐全');
  assert.equal(view.querySelectorAll('.dl-filter-label').length, 2);
  void labelHtml;
  assert.equal(view.querySelectorAll('[data-vfilter]').length, 5, '版本类型 5 段（含 preview）');
  assert.equal(view.querySelectorAll('[data-lfilter]').length, 6, '加载器筛选 6 项');
  assert.equal(view.querySelectorAll('.dl-filter-bar .loader-chip').length, 6);
  assert.ok(view.querySelector('[data-vfilter="preview"]'), '新增 preview 筛选');
  assert.ok(view.querySelector('#dlSearchInput'));
  assert.ok(view.querySelector('#dlOnlyInstalled'));
  assert.equal(view.querySelectorAll('[data-vfilter].active').length, 1);
  assert.equal(view.querySelectorAll('[data-lfilter].active').length, 1);

  assert.equal(view.querySelectorAll('#versionList .version-item').length, 3, '默认 release 3 条');
  assert.equal(view.querySelectorAll('#versionList [data-latest-badge]').length, 1);
  assert.equal(view.querySelectorAll('#versionList [data-installed-badge="1"]').length, 2);
  assert.equal(view.querySelectorAll('.version-dl-btn').length, 3);
  assert.equal(view.querySelectorAll('.version-dl-btn.installed').length, 2);
  assert.equal(view.querySelectorAll('.dl-row-delete').length, 2);
  assert.ok(view.querySelector('.dl-row-delete').classList.contains('icon-btn'), '删除动作为中性图标按钮');
  assert.ok(!view.querySelector('.dl-row-delete').classList.contains('danger'));
  assert.equal(view.querySelectorAll('.btn-pri').length, 0, '未展开时无主按钮');
  assert.equal(view.querySelectorAll('.ui-button.primary').length, 0, '列表行不再使用绿色主按钮');

  assert.equal(view.querySelectorAll('#dlRecommend .mod-card').length, 3, '推荐 Mod 3 卡');
  const rec = view.querySelector('#dlRecommend');
  const recHtml = rec ? rec.innerHTML : '';
  assert.match(recHtml, /dl-recommend-title[^>]*>[^<]*热门模组</);
  assert.ok(view.querySelector('[data-dl-recommend-more]'));
  assert.equal(view.querySelectorAll('#dlRecommend .mod-install').length, 3);
  for (const nm of ['Sodium', 'Iris Shaders', 'Lithium']) assert.ok(recHtml.includes(nm), '推荐卡缺失 ' + nm);
  assert.equal(view.querySelectorAll('#dlRecommend .mod-name').length, 3);
  app.ctx.SG.downloads.leave();
});

test('V15-B-02 下载筛选：preview/rc 分离、每组唯一 active、筛选条节点不被重建', async () => {
  const app = liveLauncher({ respond: respondDownloads((p) => (p === '/api/downloads' ? { tasks: [] } : undefined)) });
  app.ctx.SG.downloads.reset();
  await app.go('downloads');
  await flush();
  const view = app.get('view-downloads');
  const list = view.querySelector('#versionList');
  const bar = view.querySelector('#dlFilterBar');
  const search = view.querySelector('#dlSearchInput');

  await app.click(view.querySelector('[data-vfilter="preview"]'));
  await flush();
  assert.deepEqual([...view.querySelectorAll('[data-vfilter].active')].map((b) => b.dataset.vfilter), ['preview']);
  assert.match(list.innerHTML, /1\.21\.6-pre2/);
  assert.doesNotMatch(list.innerHTML, /1\.21\.6-rc1/);
  assert.equal(view.querySelector('#dlFilterBar'), bar, '筛选后筛选条不重建');
  assert.equal(view.querySelector('#dlSearchInput'), search, '搜索输入节点不被重建');

  await app.click(view.querySelector('[data-vfilter="rc"]'));
  await flush();
  assert.match(list.innerHTML, /1\.21\.6-rc1/);
  assert.doesNotMatch(list.innerHTML, /1\.21\.6-pre2/, '候选筛选只保留 RC');

  await app.click(view.querySelector('[data-vfilter="all"]'));
  await app.click(view.querySelector('[data-lfilter="fabric"]'));
  await flush();
  assert.equal(view.querySelectorAll('[data-vfilter].active').length, 1);
  assert.equal(view.querySelectorAll('[data-lfilter].active').length, 1);
  assert.deepEqual([...view.querySelectorAll('[data-lfilter].active')].map((b) => b.dataset.lfilter), ['fabric']);
  assert.equal(view.querySelector('#dlFilterBar'), bar);
  app.ctx.SG.downloads.leave();
});

test('V15-B-03 下载动作层级与一键安装：仅展开 CTA 为主按钮，状态动作不用 primary', async () => {
  const app = liveLauncher({ respond: respondDownloads((p) => {
    if (p === '/api/downloads') return { tasks: [] };
    return undefined;
  }) });
  const order = [];
  let progress = 40;
  app.ctx.SG.api.getDownloads = async () => {
    if (!order.includes('download')) return [];
    if (progress < 100) { progress = 100; return [{ id: 'task-1', versionId: '1.21.5', status: 'downloading', progress: 40 }]; }
    return [{ id: 'task-1', versionId: '1.21.5', status: 'completed', progress: 100 }];
  };
  app.ctx.SG.api.downloadVersion = async (id) => { order.push('download'); return { id: 'task-1', versionId: id, status: 'downloading' }; };
  app.ctx.SG.api.createInstance = async (payload) => { order.push('create'); return { id: 'inst-new', name: payload.name, version: payload.version }; };
  app.ctx.SG.api.installLoader = async () => { order.push('loader'); return { ok: true }; };
  app.ctx.SG.downloads.reset();
  await app.go('downloads');
  await flush();
  const view = app.get('view-downloads');
  const list = view.querySelector('#versionList');

  await app.click(list.querySelector('[data-loader-check="1.21.5"]'));
  await flush();
  assert.equal(list.querySelectorAll('[data-oneclick-loader]').length, 5);
  assert.equal(list.querySelector('[data-oneclick-loader="optifine"]'), null, 'OptiFine 不提供自动安装按钮');
  assert.equal(view.querySelectorAll('.btn-pri').length, 1, '展开安装条唯一主按钮');
  assert.equal(list.querySelectorAll('.dl-oneclick-cta.btn-pri').length, 1);
  assert.equal(view.querySelectorAll('.ui-button.primary').length, 0, '加载器展开/状态按钮不使用 primary');
  assert.equal(list.querySelectorAll('.version-dl-btn.ui-button').length, 0, '下载按钮不再复用主按钮类');

  await app.click(list.querySelector('[data-oneclick-loader="fabric"]'));
  await flush();
  await app.click(list.querySelector('[data-oneclick-install="1.21.5"]'));
  await sleep(150);
  await flush();
  for (let i = 0; i < 30 && !/data-oneclick-stage="done"/.test(list.innerHTML); i++) { await sleep(30); await flush(); }
  assert.match(list.innerHTML, /data-oneclick-stage="done"/);
  assert.deepEqual(order, ['download', 'create', 'loader']);
  assert.equal(view.querySelectorAll('.btn-pri').length, 1, '完成态后仍只有安装 CTA 一个主按钮');
  assert.equal(list.querySelectorAll('.dl-oneclick-status .btn-tint').length, 1, '完成态的动作使用 tint');
  assert.equal(list.querySelectorAll('.dl-oneclick-status .ui-button.primary').length, 0);
  app.ctx.SG.downloads.leave();
});

test('V15-B-04 content 页头/筛选条/3 列卡与首字母占位、加载器筛选参数', async () => {
  const app = liveLauncher({ respond: (p) => (p === '/api/state' ? stateBody() : undefined) });
  addContentView(app);
  const calls = [];
  app.ctx.SG.api.searchContent = async (query, category, options) => {
    calls.push({ query, category, options });
    let list = contentHits().filter((h) => h.category === category);
    if (options && options.loader) {
      const l = String(options.loader).toLowerCase();
      list = list.filter((h) => (h.loaders || []).map((x) => x.toLowerCase()).includes(l));
    }
    if (query) list = list.filter((h) => (h.title + ' ' + h.desc).toLowerCase().includes(String(query).toLowerCase()));
    return list;
  };
  await app.T.goTo('content');
  await flush();
  const view = app.get('view-content');
  assert.match(view.innerHTML, /<h1[^>]*>发现 Mod<\/h1>/, 'H1 与导航同名');
  assert.match(view.innerHTML, /id="contentSubtitle"[^>]*>搜索并安装模组、整合包、光影与资源包</);
  assert.equal(view.querySelectorAll('#contentSearch').length, 1, '单搜索框');
  assert.ok(view.querySelector('.content-filter-bar.dl-filter-bar'));
  assert.ok(view.querySelector('#contentFilterBar'));
  assert.equal(view.querySelectorAll('.content-tabs .filter').length, 4);
  assert.deepEqual([...view.querySelectorAll('.content-tabs .filter.active')].map((b) => b.dataset.cat), ['mod']);
  assert.equal(view.querySelectorAll('.content-loader-chips .loader-chip').length, 6);
  assert.deepEqual([...view.querySelectorAll('.content-loader-chips .loader-chip.active')].map((b) => b.dataset.clfilter), ['auto']);
  assert.ok(view.querySelector('.content-tab'), '保留 .content-tab 钩子');
  assert.equal(view.querySelectorAll('#contentSourceSwitch .source-btn.active').length, 1);
  assert.equal(view.querySelector('.content-toolbar'), null, '旧重复工具栏移除');
  assert.ok(view.querySelector('.content-filter-hint').classList.contains('visually-hidden'), '旧实例提示仅保留可访问性隐藏节点');
  const cards = [...view.querySelectorAll('#contentGrid .mod-card')];
  assert.equal(cards.length, 6, '默认热门 6 卡');
  for (const ch of ['S', 'I', 'L']) assert.match(view.innerHTML, new RegExp('mod-icon-placeholder[^>]*>' + ch + '<'), '每卡占位按标题首字母区分');
  assert.match(cards[0].querySelector('.mod-install').className, /mod-install/);
  assert.ok(cards[0].querySelector('.mod-install').getAttribute('data-source'));
  assert.equal(cards[0].querySelector('.mod-install').getAttribute('data-category'), 'mod');

  const firstCall = calls[0];
  assert.equal(firstCall.category, 'mod');
  assert.equal(firstCall.options.source, 'modrinth');
  assert.equal(firstCall.options.gameVersion, '1.21.5');
  assert.equal(firstCall.options.loader, 'Fabric');
  const bar = view.querySelector('#contentFilterBar');
  const search = view.querySelector('#contentSearch');

  await app.click(view.querySelector('[data-cat="shader"]'));
  await flush();
  assert.equal(view.querySelector('#contentFilterBar'), bar, '分类重绘不重建筛选条');
  assert.equal(view.querySelector('#contentSearch'), search, '分类重绘不销毁搜索框');
  assert.deepEqual([...view.querySelectorAll('.content-tabs .filter.active')].map((b) => b.dataset.cat), ['shader']);
  assert.equal(view.querySelector('#contentSourceSwitch').style.display, 'none', 'shader 时来源切换隐藏');
  assert.equal(view.querySelectorAll('#contentGrid .mod-card[data-category="shader"]').length, 2);
  assert.equal(calls[calls.length - 1].category, 'shader');

  await app.click(view.querySelector('[data-clfilter="forge"]'));
  await flush();
  assert.deepEqual([...view.querySelectorAll('.content-loader-chips .loader-chip.active')].map((b) => b.dataset.clfilter), ['forge']);
  assert.equal(calls[calls.length - 1].options.loader, 'Forge', '加载器筛选透传到 searchContentOptions');
  assert.equal(view.querySelectorAll('#contentGrid .mod-card').length, 2, 'forge 过滤后仍匹配 BSL/Complementary');
});

test('V15-B-05 content 空态 CTA：主/次动作存在且可操作（清空搜索、跳下载页）', async () => {
  const app = liveLauncher({ respond: (p) => {
    if (p === '/api/state') return stateBody();
    if (p === '/api/versions/remote') return { versions: [] };
    if (p === '/api/versions') return { local: [] };
    if (p === '/api/downloads') return { tasks: [] };
    if (p === '/api/content/search') return { results: [], total: 0 };
    return undefined;
  } });
  addContentView(app);
  let searchCalls = 0;
  app.ctx.SG.api.searchContent = async () => { searchCalls++; return []; };
  await app.T.goTo('content');
  await flush();
  const view = app.get('view-content');
  let empty = view.querySelector('#contentGrid .pg-state[data-state="empty"]');
  assert.ok(empty, '空结果显示 pg-state 空态');
  assert.match(view.innerHTML, /pg-state-title[^>]*>暂无热门内容</);
  assert.deepEqual([...view.querySelectorAll('[data-content-empty-action]')].map((b) => b.dataset.contentEmptyAction), ['downloads', 'refresh']);
  assert.equal(view.querySelectorAll('#contentGrid .btn-tint').length, 1);
  assert.equal(view.querySelectorAll('#contentGrid .btn-sec').length, 1);

  app.T.setContentQuery('zzz');
  await app.ctx.SG.content.rerenderGrid(view);
  await flush();
  empty = view.querySelector('#contentGrid .pg-state[data-state="empty"]');
  assert.match(view.querySelector('#contentGrid').innerHTML, /pg-state-title[^>]*>没有找到内容</);
  assert.deepEqual([...view.querySelectorAll('[data-content-empty-action]')].map((b) => b.dataset.contentEmptyAction), ['clear-search', 'downloads']);

  await app.click(view.querySelector('[data-content-empty-action="clear-search"]'));
  await flush();
  await sleep(20); await flush();
  assert.equal(app.T.getContentQuery(), '');
  empty = view.querySelector('#contentGrid .pg-state[data-state="empty"]');
  assert.match(view.querySelector('#contentGrid').innerHTML, /pg-state-title[^>]*>暂无热门内容</, '清空搜索后回到热门空态');

  await app.click(view.querySelector('[data-content-empty-action="downloads"]'));
  for (let i = 0; i < 50 && app.T.getCurrentView() !== 'downloads'; i++) { await sleep(20); await flush(); }
  assert.equal(app.T.getCurrentView(), 'downloads', '空态主 CTA 可跳转下载页');
  assert.ok(searchCalls >= 2);
});

test('V15-B-06 content 错误态保留旧钩子与重试，且不给空态；下载页错误态保留任务/源错误与离线行', async () => {
  const app = liveLauncher({ respond: (p) => (p === '/api/state' ? stateBody() : undefined) });
  addContentView(app);
  let n = 0;
  app.ctx.SG.api.searchContent = async () => { n++; throw new Error('boom-content'); };
  await app.T.goTo('content');
  await flush();
  const view = app.get('view-content');
  assert.equal(view.querySelectorAll('#contentGrid .content-error[data-error="1"]').length, 1);
  assert.equal(view.querySelectorAll('#contentGrid .content-error[data-state="error"]').length, 1);
  assert.ok(view.querySelector('#contentGrid [data-retry-btn="1"]'));
  assert.ok(view.querySelector('#contentGrid [data-content-error-action="settings"]'));
  assert.match(view.innerHTML, /state-title[^>]*>内容加载失败</);
  assert.ok(view.querySelector('#contentGrid .tech-body'));
  assert.ok(view.innerHTML.includes('boom-content'));
  assert.equal(view.querySelectorAll('#contentGrid .pg-state[data-state="empty"]').length, 0);
  await app.click(view.querySelector('#contentGrid [data-retry-btn="1"]'));
  await flush();
  assert.equal(n, 2, '重试会再次请求');
  assert.equal(view.querySelectorAll('#contentGrid .content-error[data-error="1"]').length, 1);

  const d = liveLauncher({ respond: (p) => {
    if (p === '/api/state') return stateBody();
    if (p === '/api/downloads') return { tasks: [] };
    return undefined;
  } });
  d.ctx.SG.api.getRemoteVersions = async () => { const e = new Error('remote down'); e.localVersions = [{ id: '1.21.4', type: 'release', installed: true }]; throw e; };
  d.ctx.SG.downloads.reset();
  await d.go('downloads');
  await flush();
  const dv = d.get('view-downloads');
  assert.ok(dv.querySelector('#versionList .download-source-error[data-error="1"]'));
  assert.ok(dv.querySelector('#versionList [data-offline-banner="1"]'));
  assert.ok(dv.querySelector('#versionList [data-dl-retry="1"]'));
  assert.equal(dv.querySelectorAll('#versionList .version-item').length, 1);
  assert.equal(dv.querySelectorAll('#versionList .pg-state[data-state="empty"]').length, 0);
  d.ctx.SG.downloads.leave();
});

test('V15-B-07 CSS/i18n/feature-map/源码载体契约', async () => {
  for (const sel of ['.dl-rail', '.dl-rail-card', '.dl-recommend', '.dl-recommend-grid', '.dl-filter-label', '.loader-chip.active', '.dl-row-delete', '.downloads-head']) {
    assert.ok(CSS_OVERLAY.includes(sel), '下载页 CSS 缺少 ' + sel);
  }
  for (const sel of ['.content-filter-bar.dl-filter-bar', '.content-filter-row', '.content-head-tools', '.content-search-wrap', '.content-grid,\n.mod-grid', '.content-grid > .pg-state', '.content-tabs .filter.active', '.content-loader-chips']) {
    assert.ok(CSS_OVERLAY.includes(sel), '资源页 CSS 缺少 ' + sel);
  }
  assert.match(CSS_OVERLAY, /\.mod-install\s*\{[\s\S]*?background:\s*var\(--accent-dim\);/, '.mod-install 走 tint 视觉');
  assert.match(CSS_OVERLAY, /\.version-dl-btn:not\(\.installed\)\s*\{[\s\S]*?background:\s*var\(--card-2\);/, '版本下载按钮降为次按钮');
  const dlCss = CSS_OVERLAY.slice(CSS_OVERLAY.indexOf('13. Downloads'), CSS_OVERLAY.indexOf('14. Settings'));
  assert.doesNotMatch(dlCss, /#[0-9a-fA-F]{3,8}\b/, 'Downloads 样式零字面 hex');
  assert.doesNotMatch(dlCss, /backdrop-filter\s*:/, 'Downloads 样式不得使用 backdrop-filter');

  const contentJs = read('ui/js/content.js');
  const downloadsJs = read('ui/js/downloads.js');
  assert.match(contentJs, /contentFilterBar/);
  assert.match(contentJs, /data-clfilter/);
  assert.match(contentJs, /data-content-empty-action/);
  assert.match(contentJs, /data-content-error-action/);
  assert.match(contentJs, /contentSourceSwitch/);
  assert.match(contentJs, /content-tab/);
  assert.match(contentJs, /<div class="mod-card"/);
  assert.match(contentJs, /<button class="mod-install"/);
  assert.match(contentJs, /class="content-error" data-error="1" data-state="error"/);
  assert.match(contentJs, /class="empty-state" data-state="empty"/);
  assert.match(downloadsJs, /dlFilterBar/);
  assert.match(downloadsJs, /data-vfilter=/);
  assert.match(downloadsJs, /data-lfilter=/);
  assert.match(downloadsJs, /id="dlSearchInput"/);
  assert.match(downloadsJs, /id="dlOnlyInstalled"/);
  assert.match(downloadsJs, /id="dlTasks"/);
  assert.match(downloadsJs, /data-oneclick-install=/);
  assert.match(downloadsJs, /data-dl-recommend-more/);
  assert.match(downloadsJs, /dl-row-delete/);
  assert.match(downloadsJs, /class="empty-state" data-state="empty"/);

  const i18nSrc = read('ui/js/i18n.js');
  const fmKeys = ['dl.versionType', 'dl.loaderLabel', 'dl.preview', 'dl.railAria', 'dl.sourceRailTitle', 'dl.sourceRailNote', 'dl.cachedRailTitle', 'dl.cachedRailCount', 'dl.cachedRailEmpty', 'dl.queueCount', 'dl.recommendTitle', 'dl.recommendMore', 'content.sourceLabel', 'content.categoryLabel', 'content.loaderLabel', 'content.loaderAuto', 'content.loaderAll', 'content.filterAria', 'content.emptyTitle', 'content.emptyPopularTitle', 'content.ctaDownloads', 'content.ctaClearSearch', 'content.ctaModrinth', 'content.refresh', 'content.goSettings'];
  const app = liveLauncher();
  for (const key of fmKeys) {
    assert.ok(i18nSrc.includes("'" + key + "'"), 'i18n 源缺少 key: ' + key);
    app.ctx.SG.setLocale('zh');
    const zh = app.ctx.SG.t(key);
    app.ctx.SG.setLocale('en');
    const en = app.ctx.SG.t(key);
    assert.notEqual(zh, key, '中文缺少 ' + key);
    assert.notEqual(en, key, '英文缺少 ' + key);
    assert.notEqual(zh, en, '中英文相同 ' + key);
  }
  for (const sel of ['.downloads-view', '.dl-rail', '#dlSourceCard', '#dlCachedCard', '.dl-recommend', '#dlRecommend', '.dl-recommend-grid', '[data-dl-recommend-more]', '.loader-chip', '.dl-row-delete', '.content-filter-bar.dl-filter-bar', '#contentFilterBar', '.content-loader-chips', 'data-clfilter=', '.mod-grid', '.content-empty-state', 'data-content-empty-action=', 'data-content-error-action=']) {
    assert.ok(FEATURE_MAP.includes(sel), 'feature-map §12 缺少新选择器登记: ' + sel);
  }
  for (const sel of ['.dl-filter-bar', '#dlSearchInput', '[data-vfilter]', '[data-lfilter]', '#dlOnlyInstalled', '#versionList .version-item', '[data-latest-badge]', '[data-oneclick-install]', '#dlTasks', '.content-tab', '.mod-card', '#contentSourceSwitch', '.content-tabs', '.filter']) {
    assert.ok(FEATURE_MAP.includes(sel), 'feature-map 既有选择器丢失: ' + sel);
  }
});
