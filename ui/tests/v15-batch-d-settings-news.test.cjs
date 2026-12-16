'use strict';
/*
 * v15-batch-d-settings-news.test.cjs —— T-17 / #17 批次 D（settings + news）硬断言
 * 覆盖：settings 双栏聚焦布局/9 项子导航/左栏唯一搜索/分区切换/搜索跨分区/控件 ID 保留/
 *       焦点与滚动保持；news 唯一 H1/3 列卡/派生封面/旧占位清除/空错态 CTA/旧钩子；
 *       CSS/i18n/feature-map 载体契约。既有测试未删改。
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SETTINGS_IDS = ['btnOpenThemeStudio', 'toggleDynamicIsland', 'toggleGlass', 'memSlider', 'btnJrePath', 'btnProxy', 'btnAiManage', 'btnCheckUpdate', 'btnViewLogs', 'btnOpenLogs', 'btnSourceChange', 'btnQuick'];
const SUBS = ['appearance', 'java', 'download', 'account', 'ai', 'update', 'storage', 'logs', 'advanced'];
const LABELS = ['外观', 'Java 与内存', '下载与网络', '账号', 'AI 诊断', '更新', '存储与清理', '运行日志', '高级设置'];
const NEWS_ITEMS = [
  { id: 'n1', title: 'Minecraft 大电影预告片发布', category: '社区', date: '2026-12-15T08:00:00Z', text: '《Minecraft 大电影》首个官方预告片正式发布。', imageId: null, linkOk: true, linkId: 'news-1' },
  { id: 'n2', title: '基岩版与 Java 版皮肤互通', category: 'Java Edition', date: '2026-12-12T08:00:00Z', text: '基岩版与 Java 版玩家将可以在两个版本间共享皮肤与披风。', imageId: null, linkOk: false },
  { id: 'n3', title: '全新周边上架：苦力怕系列', category: '周边', date: '2026-12-09T08:00:00Z', text: '全新周边系列上架，包括苦力怕主题 T 恤。', imageId: null, linkOk: true, linkId: 'news-3' },
  { id: 'n4', title: '12 月游戏更新速览', category: 'Minecraft', date: '2026-12-06T08:00:00Z', text: '本月更新带来新生物、新方块与多项体验优化。', imageId: null, linkOk: true, linkId: 'news-4' },
  { id: 'n5', title: '创作者计划冬季招募开启', category: '社区', date: '2026-12-03T08:00:00Z', text: '欢迎更多内容创作者加入官方计划。', imageId: null, linkOk: false },
  { id: 'n6', title: 'Java Edition 快照 25w50a', category: 'Java Edition', date: '2026-11-30T08:00:00Z', text: '新快照测试若干技术改动与漏洞修复。', imageId: null, linkOk: true, linkId: 'news-6' },
];
const NEWS_META = { source: 'launchercontent.mojang.com', state: 'live', validatedAt: '2026-12-16T00:00:00+00:00', fetchedAt: '2026-12-16T00:00:00+00:00', isStale: false, canRetry: false, errorKind: null, error: null };
async function waitFor(fn, ms = 1200) {
  const until = Date.now() + ms;
  while (Date.now() < until) { if (fn()) return true; await sleep(15); await flush(); }
  return !!fn();
}
function newsApp(items, meta) {
  return liveLauncher({ respond: (p) => (p === '/api/news' ? { items, meta } : undefined) });
}

test('D-01 settings 双栏聚焦布局：左栏 236px 唯一搜索 + 9 项子导航，右栏只显示当前分区，搜索可跨分区', async () => {
  const app = liveLauncher();
  const html = await app.ctx.SG.settings.render();
  assert.match(html, /class="settings-view settings-view-v15"/, '页面根带批次 D 标记');
  assert.match(html, /class="settings-shell"/, '双栏壳');
  assert.match(html, /<aside class="settings-side">[\s\S]*?id="settingsSearch"[\s\S]*?<\/aside>/, '搜索框位于左栏且仅一处');
  assert.equal((html.match(/id="settingsSearch"/g) || []).length, 1, '全页仅一个设置搜索框');
  assert.doesNotMatch(html, /class="settings-grid"/, '移除旧双列 settings-grid');
  assert.match(html, /<div class="settings-main">[\s\S]*?<h1 class="page-title">全局设置<\/h1>/, '右栏唯一页头');
  assert.equal((html.match(/class="subnav-item set-nav-item"/g) || []).length, 9, '9 项垂直子导航（快捷操作独立卡）');
  assert.equal((html.match(/class="set-nav-ico"/g) || []).length, 9, '每项子导航有图标');
  for (const sub of SUBS) {
    assert.ok(html.includes(`data-sub="${sub}"`), '缺少子导航 data-sub="' + sub + '"');
    assert.ok(html.includes(`data-settings-jump="set-${sub}"`), '缺少跳转钩子 set-' + sub);
    assert.ok(html.includes(`id="set-${sub}"`), '缺少内容区 #set-' + sub);
  }
  assert.match(html, /id="set-quick"/, '快捷操作 #set-quick 保留');
  assert.match(html, /data-sub="appearance"[^>]*aria-current="page"/, '默认外观为当前分区');
  const labels = [...html.matchAll(/<span class="set-nav-label">([^<]+)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(labels, LABELS, '子分区名称/顺序符合 feature-map §3');
  for (const id of SETTINGS_IDS) assert.ok(html.includes(`id="${id}"`), '既有控件 ID 丢失：' + id);

  await app.go('settings');
  await flush();
  let view = app.get('view-settings');
  assert.equal(view.querySelectorAll('.settings-subnav [data-sub]').length, 9);
  assert.equal(view.querySelector('#set-appearance').hidden, false, '默认展示外观');
  assert.equal(view.querySelector('#set-java').hidden, true, '其余分区聚焦隐藏');
  assert.equal(view.querySelector('#set-quick').hidden, false, '快捷操作始终可见');

  await app.click(view.querySelector('.settings-subnav [data-sub="storage"]'));
  await flush();
  view = app.get('view-settings');
  assert.equal(view.querySelector('#set-storage').hidden, false, '点击切换存储分区');
  assert.equal(view.querySelector('#set-appearance').hidden, true);
  assert.equal(view.querySelector('.settings-subnav [data-sub="storage"]').getAttribute('aria-current'), 'page');
  assert.equal(view.querySelector('#set-quick').hidden, false);

  for (const n of view.querySelectorAll('.setting-row .setting-name')) n.textContent = '设置项';
  const aiName = view.querySelector('#set-ai .setting-row .setting-name');
  if (aiName) aiName.textContent = '启用 AI 崩溃诊断';
  const si = view.querySelector('#settingsSearch');
  si.value = 'AI';
  si.dispatchEvent('input', { target: si });
  await flush();
  assert.equal(view.querySelector('#set-ai').hidden, false, '搜索 AI 跨分区展示 AI 分区');
  assert.equal(view.querySelector('#set-storage').hidden, true);
  assert.equal(view.querySelector('#set-quick').hidden, false);
  assert.equal([...view.querySelectorAll('#set-ai .setting-row')].filter((r) => !r.hidden).length, 1, '仅保留 AI 相关行');
  si.value = '';
  si.dispatchEvent('input', { target: si });
  await flush();
  assert.equal(view.querySelector('#set-storage').hidden, false, '清空搜索回到跟踪的当前分区');
  assert.equal(view.querySelector('#set-ai').hidden, true);
});

test('D-02 settings 保存重渲染后焦点、滚动与当前分区保持', async () => {
  const app = liveLauncher();
  await app.go('settings');
  await flush();
  let view = app.get('view-settings');
  await app.click(view.querySelector('.settings-subnav [data-sub="java"]'));
  await flush();
  view = app.get('view-settings');
  const slider = view.querySelector('#memSlider');
  assert.ok(slider, '内存滑块存在');
  const cp = app.document.getElementById('contentPanel');
  cp.scrollTop = 77;
  slider.focus();
  await app.ctx.SG.settings.rerenderInPlace();
  await flush();
  view = app.get('view-settings');
  assert.equal(view.querySelector('.settings-subnav [data-sub="java"]').getAttribute('aria-current'), 'page', '重渲染后当前分区保持');
  assert.equal(view.querySelector('#set-java').hidden, false);
  assert.equal(view.querySelector('#set-appearance').hidden, true);
  assert.match(read('ui/js/settings.js'), /activeSel[\s\S]*?target\.focus\(\)/, '重渲染流程包含焦点恢复');
  assert.equal(app.document.getElementById('contentPanel').scrollTop, 77, '重渲染后滚动位置保持');
});

test('D-03 settings 子导航/搜索/开关保持可访问语义与既有钩子', async () => {
  const app = liveLauncher();
  const html = await app.ctx.SG.settings.render();
  assert.match(html, /role="navigation"/, '子导航语义');
  assert.match(html, /class="settings-subnav" role="navigation" aria-label="/);
  assert.ok(html.includes('set-nav-item'), '设置子导航项样式类');
  for (const sub of SUBS) assert.ok(html.includes(`data-settings-jump="set-${sub}"`), '导航跳转钩子未保留：' + sub);
  assert.match(html, /id="memSlider"[\s\S]*?type="range"|type="range"[\s\S]*?id="memSlider"/, '内存滑杆保留原生 range');
  assert.ok(html.includes('role="switch"') && html.includes('aria-checked='), '开关保留 role=switch/aria-checked');
  assert.match(html, /id="toggleDynamicIsland"/, '灵动岛开关 ID 保留');
  assert.match(html, /id="toggleGlass"/, '玻璃开关 ID 保留');
  assert.match(html, /id="btnSourceChange"/, '下载源入口 ID 保留');
  assert.match(html, /aria-label="设置[^"]*"/, '搜索框与导航有可访问名称');
  for (const id of SETTINGS_IDS) assert.ok(html.includes(`id="${id}"`), '关键控件 ID 保留：' + id);
});

test('D-04 news 页头唯一 H1 + 3 列卡片 + 派生封面，旧占位与二标题清除', async () => {
  const app = newsApp(NEWS_ITEMS, NEWS_META);
  await app.go('news');
  await flush();
  assert.ok(await waitFor(() => app.get('view-news').querySelectorAll('.news-full-card').length === 6), '异步新闻 6 卡到位');
  const view = app.get('view-news');
  const html = view.innerHTML;
  assert.match(html, /<h1 class="page-title news-page-title">新闻<\/h1>/, '唯一 H1 与导航同名');
  assert.equal(view.querySelectorAll('h1').length, 1, '全页仅一个 H1');
  assert.doesNotMatch(html, /news-library-title/, '移除 20px 二标题');
  assert.doesNotMatch(html, /<h2/, '页头不再有第二级标题');
  assert.equal(view.querySelectorAll('.news-full-card').length, 6);
  assert.equal(view.querySelectorAll('.news-full-card .news-full-title').length, 6);
  assert.equal(view.querySelectorAll('.news-full-card .btn-tint.news-details').length, 6, '卡片动作降为 btn-tint');
  assert.equal(view.querySelectorAll('.news-full-card .ui-button.primary, .news-full-card .btn-pri').length, 0, '卡片无绿色主按钮');
  const arts = [...view.querySelectorAll('.news-full-card .news-full-art')];
  assert.equal(arts.length, 6);
  const covers = arts.map((a) => (a.getAttribute('style') || ''));
  assert.ok(covers.every((s) => s.includes('--cover-from:') && s.includes('--cover-to:')), '无图卡带派生封面变量');
  assert.ok(new Set(covers).size >= 3, '连续卡片不重复同一封面');
  assert.equal(arts.filter((a) => /MINECRAFT NEWS/.test(a.getAttribute('style') || '')).length, 0, '不再有统一 MINECRAFT NEWS 占位');
  assert.match(view.querySelector('#newsViewContent').innerHTML, /data-news-state="live"/, '状态行保留 data-news-state');
  assert.ok(view.querySelector('.news-page-head .news-refresh-btn'), '页头刷新按钮保留');
  assert.ok(view.querySelector('#newsRefresh'), '#newsRefresh 保留');
});

test('D-05 news 空/错态统一：空态带说明 + btn-tint CTA，错误态原因 + 重试 + 旧钩子', async () => {
  const emptyMeta = { source: 'mock', state: 'empty', validatedAt: null, fetchedAt: '2026-12-16T00:00:00Z', isStale: true, canRetry: true, errorKind: 'empty_response', error: null };
  const emptyApp = newsApp([], emptyMeta);
  await emptyApp.go('news');
  await flush();
  assert.ok(await waitFor(() => !!emptyApp.get('view-news').querySelector('#newsViewContent .empty-state[data-news-state="empty"]')), '空态到达');
  const ev = emptyApp.get('view-news');
  const section = ev.querySelector('#newsViewContent');
  const emptyHtml = section.innerHTML;
  assert.match(emptyHtml, /class="empty-state" data-news-state="empty" data-state="empty"/, '空态保留 CS-06 字面类名');
  assert.match(emptyHtml, /暂无新闻/, '空态标题');
  assert.match(emptyHtml, /news-empty-desc/, '空态说明');
  const retry = ev.querySelector('#newsRetry');
  assert.ok(retry, '空态 CTA 存在');
  assert.ok(retry.classList.contains('btn-tint'), '空态 CTA 走 btn-tint');
  assert.equal(retry.getAttribute('data-news-retry'), '1', '空态 CTA 保留重试钩子');

  const errMeta = { source: 'mock', state: 'error', validatedAt: null, fetchedAt: '2026-12-16T00:00:00Z', isStale: true, canRetry: true, errorKind: 'network', error: 'mock failure' };
  const errApp = newsApp([], errMeta);
  await errApp.go('news');
  await flush();
  assert.ok(await waitFor(() => !!errApp.get('view-news').querySelector('#newsViewContent .content-error[data-news-state="error"]')), '错误态到达');
  const xv = errApp.get('view-news');
  const xsec = xv.querySelector('#newsViewContent');
  const errEl = xv.querySelector('#newsViewContent .content-error[data-news-state="error"]');
  const errHtml = xsec.innerHTML;
  assert.match(errHtml, /class="content-error news-error-state" data-news-state="error" data-state="error"/, '错误态保留 CS-06 字面类名');
  assert.match(errHtml, /news-error-state/, '错误态保留 news-error-state 类');
  assert.match(errHtml, /state-title/, '错误态含标题');
  assert.match(errHtml, /state-desc/, '错误态含原因');
  assert.equal(errEl.getAttribute('role'), 'alert', '错误态 role=alert');
  const retry2 = errEl.querySelector('#newsRetry');
  assert.ok(retry2, '错误态重试存在');
  assert.ok(retry2.classList.contains('btn-tint'), '错误态重试走 btn-tint');
});

test('D-06 CSS/i18n/feature-map/源码载体契约', async () => {
  assert.match(CSS_OVERLAY, /\.settings-shell\s*\{[\s\S]*?grid-template-columns:\s*236px minmax\(0, 1fr\);/, '设置左栏 236px');
  assert.match(CSS_OVERLAY, /\.settings-main\s*\{[\s\S]*?max-width:\s*780px;/, '设置右栏 780px 单列');
  assert.match(CSS_OVERLAY, /\.settings-subnav button\s*\{[\s\S]*?height:\s*34px;/, '子导航 34px 高');
  assert.match(CSS_OVERLAY, /\.settings-subnav button\[aria-current="page"\]\s*\{[\s\S]*?border-color:\s*var\(--accent-border\);/, 'active accent-border');
  assert.match(CSS_OVERLAY, /\.settings-section\[hidden\]\s*\{\s*display:\s*none;\s*\}/, 'hidden 分区真正隐藏');
  assert.match(CSS_OVERLAY, /\.settings-view \.setting-row\s*\{[\s\S]*?padding:\s*15px 20px;/, '设置行 15px 20px');
  assert.match(CSS_OVERLAY, /\.settings-view \.toggle\s*\{[\s\S]*?width:\s*40px;[\s\S]*?height:\s*22px;/, '开关 40×22');
  assert.match(CSS_OVERLAY, /\.news-full-list\s*\{[\s\S]*?grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\);/, '新闻 3 列');
  assert.match(CSS_OVERLAY, /\.news-view-v15 \.news-full-art\s*\{[\s\S]*?height:\s*128px;[\s\S]*?max-height:\s*160px;/, '新闻媒体区 ≤160px');
  assert.doesNotMatch(CSS_OVERLAY, /MINECRAFT NEWS/, 'CSS 不得再渲染统一占位文字');
  assert.doesNotMatch(CSS_OVERLAY, /\.news-library-title/, 'CSS 不再保留旧二标题样式');
  assert.match(CSS_OVERLAY, /\.news-view-v15 \.news-page-title\s*\{[\s\S]*?font-size:\s*28px;/, '新闻 H1 28px');
  const newsJs = read('ui/js/news.js');
  const settingsJs = read('ui/js/settings.js');
  assert.match(newsJs, /class="empty-state" data-news-state="empty" data-state="empty"/, 'news 空态 CS-06 字面量保留');
  assert.match(newsJs, /class="content-error news-error-state" data-news-state="error" data-state="error"/, 'news 错误态 CS-06 字面量保留');
  assert.match(newsJs, /class="news-skeleton" data-news-skeleton="1" data-state="loading"/, 'news 骨架 CS-06 字面量保留');
  assert.match(newsJs, /--cover-from:/, 'news 派生封面变量');
  assert.match(settingsJs, /settingsActiveSection/, 'settings 分区状态');
  assert.match(settingsJs, /rerenderInPlace[\s\S]*?window\.scrollTo|rerenderInPlace[\s\S]*?scrollTop/, 'settings 重渲染保存滚动');
  for (const sub of SUBS) assert.match(settingsJs, new RegExp(`data-sub="${sub}"`), 'settings.js 子导航字面量保留：' + sub);
  for (const key of ['set.subtitle', 'set.appearanceSection', 'set.javaSection', 'set.downloadSection', 'set.accountSection', 'news.viewDetails', 'news.emptyDesc']) {
    assert.ok(read('ui/js/i18n.js').includes(`'${key}'`), 'i18n key 缺失：' + key);
  }
  const app = liveLauncher();
  app.ctx.SG.setLocale('zh');
  assert.equal(app.ctx.SG.t('set.appearanceSection'), '外观');
  assert.equal(app.ctx.SG.t('set.javaSection'), 'Java 与内存');
  assert.equal(app.ctx.SG.t('news.viewDetails'), '查看详情');
  app.ctx.SG.setLocale('en');
  assert.equal(app.ctx.SG.t('set.appearanceSection'), 'Appearance');
  assert.equal(app.ctx.SG.t('news.viewDetails'), 'View details');
  app.ctx.SG.setLocale('zh');
  const i12 = FEATURE_MAP.indexOf('## 12. 下载与发现');
  const i13 = FEATURE_MAP.indexOf('## 13. 游玩统计');
  const i14 = FEATURE_MAP.indexOf('## 14. 全局设置与新闻');
  assert.ok(i12 >= 0 && i13 >= 0 && i14 >= 0, 'feature-map §12/§13/§14 均存在');
  assert.ok(i12 < i13 && i13 < i14, 'feature-map 小节顺序 §12 → §13 → §14');
  for (const sel of ['.settings-shell', '.settings-side', '.settings-main', '.settings-sections', '.set-nav-item', '.set-nav-ico', '.settings-panel-head', '.news-page-head', '.news-view-v15', '.news-full-art', '--cover-from', '--cover-to', 'data-news-state="empty"', '#newsRetry', 'set-nav-item', 'news.viewDetails', 'news.emptyDesc']) {
    assert.ok(FEATURE_MAP.slice(i14).includes(sel), 'feature-map §14 缺少：' + sel);
  }
});
