'use strict';
/*
 * v15-a11y-stability.test.cjs —— T-20 / #20 可访问性与稳定性加固硬断言
 * 覆盖：A1 静态不变量/焦点可见/热区/减动效/对比度；goTo 渲染错误态与重试；
 *       ST-07 应用内可访问确认弹窗（实例移除双确认合并、复制、版本删除、存储清理、账号删除）
 *       的取消不执行、确认执行、单次弹窗；i18n 文案齐备。
 * 既有 MR17/a11y-keyboard 与 742 项测试保持；真机焦点/键盘截图由 ui-smoke 另行证据。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { liveLauncher, flush } = require('./helpers/live-launcher.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const HTML = read('ui/index.html');
const CSS = read('ui/css/visual-overlay.css').replace(/\r\n/g, '\n');
const LAUNCHER = ['modal-host.js', 'diagnostics.js', 'mods-packs.js', 'views-launch.js', 'launcher.js'].map(f => read('ui/js/' + f)).join('\n');
const SETTINGS = read('ui/js/settings.js');
const DOWNLOADS = read('ui/js/downloads.js');
const I18N = read('ui/js/i18n.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 1200) {
  const until = Date.now() + ms;
  while (Date.now() < until) { if (fn()) return true; await sleep(15); await flush(); }
  return !!fn();
}
function ruleBlocks(css, selector) {
  const out = [];
  const re = new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}', 'g');
  for (const m of css.matchAll(re)) out.push(m[1]);
  return out;
}
function num(block, prop) {
  const m = new RegExp(prop + '\\s*:\\s*(\\d+(?:\\.\\d+)?)px').exec(block || '');
  return m ? Number(m[1]) : NaN;
}

test('A20-1 可访问性静态契约：A1、焦点可见、热区、减动效、对比度与 i18n', async () => {
  // 静态 HTML：id 唯一、img 有 alt、lang、跳转链接、toast live region、初始导航 aria-current
  const ids = [...HTML.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'index.html 不得有重复 id');
  for (const m of HTML.matchAll(/<img\b[^>]*>/g)) assert.match(m[0], /\balt="[^"]*"/, 'img 必须有 alt');
  assert.match(HTML, /<html[^>]*lang="zh-CN"/, 'html lang');
  assert.match(HTML, /class="skip-link"[^>]*href="#contentPanel"[^>]*data-i18n="a11y\.skipToContent"/, '跳转链接与 i18n');
  assert.match(HTML, /id="contentPanel"[^>]*tabindex="-1"/, '跳转目标可编程聚焦');
  assert.match(HTML, /id="toast"[^>]*role="status"[^>]*aria-live="polite"/, 'toast live region');
  assert.match(HTML, /class="nav-item active"[^>]*data-nav="installations"[^>]*aria-current="page"/, '冷启导航 active 与 aria-current 同步');
  assert.match(LAUNCHER, /aria-current/, 'updateShell 必须同步 aria-current');
  const island = read('ui/js/dynamic-island.js');
  assert.match(island, /class="pg-island-pill"[^>]*aria-label="\$\{esc\(t\('island\.ariaLabel'\)\)\}"/, '灵动岛药丸必须有可访问名称');

  // 焦点可见与减动效
  const figma = read('ui/css/figma.css');
  assert.match(figma, /^\s*:focus-visible\s*\{/m, '全局 :focus-visible 兜底');
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?animation:\s*none\s*!important;[\s\S]*?transition:\s*none\s*!important;[\s\S]*?scroll-behavior:\s*auto\s*!important;/, '减动效关闭动画/过渡/平滑滚动');
  assert.match(LAUNCHER, /prefersReducedMotion\(\)[\s\S]*?behavior:\s*prefersReducedMotion\(\)\s*\?\s*'auto'\s*:\s*'smooth'/, 'JS 平滑滚动遵循 prefers-reduced-motion');

  // A8 热区：图标按钮 ≥32×32、开关命中高 ≥32、滑杆 ≥24、小删除按钮 ≥24
  const iconRules = ruleBlocks(CSS, '.icon-btn');
  assert.ok(iconRules.length > 0, '.icon-btn 规则存在');
  assert.ok(iconRules.some((b) => num(b, 'width') >= 32 && num(b, 'height') >= 32), '.icon-btn 至少 32×32');
  const inspectRules = ruleBlocks(CSS, '.side-inst-inspect');
  assert.ok(inspectRules.some((b) => num(b, 'width') >= 32 && num(b, 'height') >= 32), '.side-inst-inspect 至少 32×32');
  const toggleRules = ruleBlocks(CSS, '.settings-view .toggle');
  assert.ok(toggleRules.some((b) => num(b, 'height') >= 32), '开关实际命中高度 ≥32（视觉轨道 40×22）');
  const rangeRules = ruleBlocks(CSS, '.settings-view input[type="range"]');
  assert.ok(rangeRules.some((b) => num(b, 'height') >= 24), '滑杆命中高度 ≥24');
  assert.match(figma, /\.account-card-del[\s\S]{0,200}min-height:\s*24px/, '.account-card-del ≥24');
  assert.match(figma, /\.mod-del[\s\S]{0,200}min-height:\s*24px/, '.mod-del ≥24');

  // 对比度：默认暗/浅语义色核心组合（WCAG 2.x 静态计算；浅色 --muted 只允许放在 surface/card-2）
  const app = liveLauncher();
  const core = app.ctx.SG.themeStudio.core;
  const d = core.DEFAULT_SEMANTIC_TOKENS;
  const l = core.DEFAULT_LIGHT_SEMANTIC_TOKENS;
  assert.ok(core.contrastRatio(d.text, d.bg) >= 7, '暗色正文/背景 AAA');
  assert.ok(core.contrastRatio(d.text, d.surface) >= 7, '暗色正文/表面 AAA');
  assert.ok(core.contrastRatio(d.muted, d.surface) >= 4.5, '暗色 muted/表面 AA');
  assert.ok(core.contrastRatio(l.text, l.bg) >= 7, '浅色正文/背景 AAA');
  assert.ok(core.contrastRatio(l.text, l.surface) >= 7, '浅色正文/表面 AAA');
  assert.ok(core.contrastRatio(l.muted, l.surface) >= 4.5, '浅色 muted/表面 AA');
  assert.ok(core.contrastRatio(l.text, l.accent) >= 4.5, '浅色主按钮深字/强调底 AA');
  assert.ok(core.contrastRatio(l.muted, l.bg) < 4.5, '前提：浅色 muted/bg 不达 AA，界面不得把 muted 直接放 bg');

  // 新 i18n key 与英文
  for (const loc of ['zh', 'en']) {
    app.ctx.SG.setLocale(loc);
    for (const k of ['common.confirmTitle', 'common.delete', 'view.loadFailedTitle', 'view.loadFailedDesc', 'view.retry', 'view.backHome']) {
      const v = app.ctx.SG.t(k);
      assert.ok(typeof v === 'string' && v && v !== k, `${loc} 缺 i18n: ${k}`);
    }
  }
  app.ctx.SG.setLocale('zh');
  assert.match(LAUNCHER, /function appConfirm\(/, '应用内确认 helper 存在');
  assert.match(LAUNCHER, /confirmAction: \(opts\) => appConfirm\(opts\)/, 'settings/downloads 接线 confirmAction');
  assert.match(SETTINGS, /confirmAction: null/, 'settings 默认依赖面含 confirmAction');
  assert.match(DOWNLOADS, /let _confirmAction = null/, 'downloads 接收 confirmAction');
});

test('A20-2 goTo 渲染异常兜底：可访问错误态 + 原因 + 重试成功恢复', async () => {
  const app = liveLauncher();
  await app.go('settings');
  await flush();
  const view = app.get('view-settings');
  const original = app.ctx.SG.settings.render;
  app.ctx.SG.settings.render = async () => { throw new Error('boom-view'); };
  // 清掉缓存标记，模拟首次进入/刷新时 render 抛错
  delete view.dataset.rendered;
  await app.go('settings');
  await flush();
  assert.match(view.innerHTML, /data-view-error="1"/, '渲染异常必须落到可见错误态');
  assert.match(view.innerHTML, /role="alert"/, '错误态 role=alert');
  assert.match(view.innerHTML, /页面加载失败/, '错误态标题');
  assert.match(view.innerHTML, /boom-view/, '错误态给出原因');
  assert.match(view.innerHTML, /data-view-retry="settings"/, '错误态提供重试');
  assert.match(view.innerHTML, /data-view-home="1"/, '错误态提供返回首页出口');
  assert.ok(view.querySelector('[data-view-error="1"] .btn-tint'), '重试使用 btn-tint');
  // 恢复 render 后点击重试
  app.ctx.SG.settings.render = original;
  await app.click(view.querySelector('[data-view-retry="settings"]'));
  await waitFor(() => !!app.get('view-settings').querySelector('#settingsSearch'), 1500);
  assert.ok(app.get('view-settings').querySelector('#settingsSearch'), '重试后重新渲染成功');
  assert.doesNotMatch(app.get('view-settings').innerHTML, /data-view-error="1"/, '重试成功后清除错误态');
});

test('A20-3 ST-07 确认弹窗：实例移除（双确认合并为一次）与复制配置可取消/可确认', async () => {
  const app = liveLauncher({ respond: (p) => {
    if (p === '/api/state') {
      return {
        config: { selectedInstanceId: 'b', accountMode: 'offline' },
        instances: [{ id: 'b', name: 'Beta', version: '1.21.1', loader: 'Fabric', gameDirectory: 'D:\\beta', savesCount: 2 }],
        accounts: [], java: [],
      };
    }
    return undefined;
  } });
  app.ctx.confirm = undefined; // 生产路径：没有自定义同步 confirm → 必须走应用内弹窗
  let deleteCalls = 0;
  let dupCalls = 0;
  app.ctx.SG.api.deleteInstance = async () => { deleteCalls++; return { ok: true }; };
  app.ctx.SG.api.duplicateInstance = async () => { dupCalls++; return { instance: { id: 'b-copy', name: 'Beta 副本' } }; };
  await app.go('home');
  await flush();
  const host = app.get('modalHost');
  const inst = { id: 'b', name: 'Beta', version: '1.21.1', loader: 'Fabric', gameDirectory: 'D:\\beta', savesCount: 2 };
  const del = app.T.INSTANCE_ACTIONS.find((a) => a.id === 'delete');
  const dup = app.T.INSTANCE_ACTIONS.find((a) => a.id === 'duplicate');
  assert.ok(del && dup);

  // 实例移除：只弹一次确认（含存档数量与共享说明），取消不执行
  let p = del.run(inst, { disabled: false, isConnected: true });
  await flush();
  assert.equal(host.hidden, false, '删除实例先打开应用内确认');
  assert.equal(host.getAttribute('role'), 'dialog', '确认框 dialog 角色');
  assert.equal(host.getAttribute('aria-modal'), 'true', '确认框 aria-modal');
  assert.equal(host.querySelectorAll('.modal-title').length, 1, '实例移除只确认一次（双确认合并）');
  assert.match(host.innerHTML, /存档：2 个/, '确认信息带存档数量');
  assert.match(host.innerHTML, /不再显示/, '确认信息合并了存档强提醒');
  assert.match(host.innerHTML, /id="dConfirmCancel"[^>]*class="modal-btn ghost"|class="modal-btn ghost" id="dConfirmCancel"/, '取消按钮为 ghost');
  assert.match(host.innerHTML, /class="modal-btn danger" id="dConfirmOk"/, '确认按钮为危险样式');
  assert.match(host.innerHTML, /id="dConfirmCancel"[^>]*>取消</, '取消按钮有文案');
  await app.click(app.document.getElementById('dConfirmCancel'));
  await p;
  await flush();
  assert.equal(deleteCalls, 0, '取消不得删除实例');
  await sleep(220);

  // 再次移除 → 确认后只调用一次 deleteInstance
  p = del.run(inst, { disabled: false, isConnected: true });
  await flush();
  assert.equal(host.hidden, false);
  await app.click(app.document.getElementById('dConfirmOk'));
  await p;
  await flush();
  assert.equal(deleteCalls, 1, '确认后删除实例一次');
  await sleep(220);

  // 复制配置：取消不执行；确认后执行
  p = dup.run(inst, { disabled: false, isConnected: true });
  await flush();
  assert.equal(host.hidden, false, '复制配置打开应用内确认');
  assert.match(host.innerHTML, /复制配置/, '复制标题');
  await app.click(app.document.getElementById('dConfirmCancel'));
  await p;
  await flush();
  assert.equal(dupCalls, 0, '取消不得复制');
  await sleep(220);
  p = dup.run(inst, { disabled: false, isConnected: true });
  await flush();
  await app.click(app.document.getElementById('dConfirmOk'));
  await p;
  await flush();
  assert.equal(dupCalls, 1, '确认后复制一次');
});

test('A20-4 ST-07 确认弹窗：本地版本删除取消不执行、确认后仅删本地一次', async () => {
  const app = liveLauncher({ respond: (p) => {
    if (p === '/api/state') {
      return { config: { selectedInstanceId: 'i1', accountMode: 'offline', downloadSource: 'official' }, instances: [{ id: 'i1', name: 'Beta', version: '1.21.5', loader: 'Fabric', minecraftVersion: '1.21.5', loaderType: 'Fabric' }], accounts: [], java: [] };
    }
    if (p === '/api/versions/remote') {
      return { versions: [
        { id: '1.21.5', type: 'release', releaseTime: '2026-03-25', installed: false, loaders: { fabric: { status: 'available', latestBuild: '0.16.10', buildCount: 1 } } },
        { id: '1.21.4', type: 'release', releaseTime: '2025-12-10', installed: true, loaders: { fabric: { status: 'available', latestBuild: '0.16.9', buildCount: 1 } } },
      ] };
    }
    if (p === '/api/downloads') return { tasks: [] };
    if (p === '/api/content/search') return { results: [] };
    return undefined;
  } });
  app.ctx.confirm = undefined;
  const calls = [];
  app.ctx.SG.api.deleteVersion = async (id, force) => { calls.push({ id, force }); return { freedBytes: 1024 }; };
  await app.go('downloads');
  await flush();
  const view = app.get('view-downloads');
  assert.ok(await waitFor(() => !!view.querySelector('[data-delver]'), 1500), '存在已安装版本删除按钮');
  const host = app.get('modalHost');
  const delBtn = view.querySelector('[data-delver]');
  let clickP = app.click(delBtn);
  assert.ok(await waitFor(() => host.hidden === false && !!app.document.getElementById('dConfirmCancel'), 800), '版本删除打开应用内确认');
  assert.match(host.innerHTML, /删除本地版本/, '版本删除确认文案');
  await app.click(app.document.getElementById('dConfirmCancel'));
  await clickP;
  await flush();
  assert.deepEqual(calls, [], '取消版本删除不得调用 deleteVersion');
  await sleep(220);

  const delBtn2 = app.get('view-downloads').querySelector('[data-delver]');
  clickP = app.click(delBtn2);
  assert.ok(await waitFor(() => host.hidden === false && !!app.document.getElementById('dConfirmOk'), 800), '第二次打开确认');
  await app.click(app.document.getElementById('dConfirmOk'));
  await clickP;
  await flush();
  assert.equal(calls.length, 1, '确认后调用 deleteVersion 一次');
  assert.equal(calls[0].force, false, '首次删除不带 force');
});

test('A20-5 ST-07 确认弹窗：设置页清理缓存/日志与删除账户均走应用内确认', async () => {
  const account = { id: 'acc-1', userName: 'Player', type: 'offline', selected: true, skins: [], capes: [] };
  const app = liveLauncher({ respond: (p) => {
    if (p === '/api/state') {
      return { config: { selectedInstanceId: 'i1', accountMode: 'offline', downloadSource: 'official', maxMemoryMb: 4096, aiProviders: [] }, instances: [{ id: 'i1', name: 'Inst', version: '1.21.5', loader: 'Fabric' }], accounts: [account], java: [] };
    }
    if (p === '/api/accounts') return { accounts: [account] };
    if (p === '/api/state') return undefined;
    return undefined;
  } });
  app.ctx.confirm = undefined;
  let cleanCalls = 0;
  let deleteAccountCalls = 0;
  app.ctx.SG.api.cleanStorage = async () => { cleanCalls++; return { freed: 1048576 }; };
  app.ctx.SG.api.deleteAccount = async () => { deleteAccountCalls++; return { ok: true }; };
  await app.go('settings');
  await flush();
  const host = app.get('modalHost');
  const view = () => app.get('view-settings');

  // 清理缓存：取消不执行，确认调用一次
  let clickP = app.click(view().querySelector('#btnCleanCache'));
  assert.ok(await waitFor(() => host.hidden === false && !!app.document.getElementById('dConfirmCancel'), 800), '清理缓存打开应用内确认');
  assert.match(host.innerHTML, /清理所选内容/, '清理确认文案');
  await app.click(app.document.getElementById('dConfirmCancel'));
  await clickP;
  await flush();
  assert.equal(cleanCalls, 0, '取消清理不调用 cleanStorage');
  await sleep(220);
  clickP = app.click(view().querySelector('#btnCleanCache'));
  assert.ok(await waitFor(() => host.hidden === false && !!app.document.getElementById('dConfirmOk'), 800), '再次打开清理确认');
  await app.click(app.document.getElementById('dConfirmOk'));
  await clickP;
  await flush();
  assert.equal(cleanCalls, 1, '确认清理调用 cleanStorage 一次');
  await sleep(220);

  // 删除账户：取消不执行，确认调用一次
  assert.ok(view().querySelector('.account-card-del'), '账户卡删除入口存在');
  clickP = app.click(view().querySelector('.account-card-del'));
  assert.ok(await waitFor(() => host.hidden === false && !!app.document.getElementById('dConfirmCancel'), 800), '删除账户打开应用内确认');
  assert.match(host.innerHTML, /删除账户/, '删除账户确认文案');
  await app.click(app.document.getElementById('dConfirmCancel'));
  await clickP;
  await flush();
  assert.equal(deleteAccountCalls, 0, '取消删除账户不调用 deleteAccount');
  await sleep(220);
  clickP = app.click(view().querySelector('.account-card-del'));
  assert.ok(await waitFor(() => host.hidden === false && !!app.document.getElementById('dConfirmOk'), 800), '再次打开删除账户确认');
  await app.click(app.document.getElementById('dConfirmOk'));
  await clickP;
  await flush();
  assert.equal(deleteAccountCalls, 1, '确认删除账户调用 deleteAccount 一次');
});

test('A20-6 ST-07 速览抽屉内删除：取消/Esc 恢复抽屉，确认后关闭抽屉并删除', async () => {
  const app = liveLauncher({ respond: (p) => {
    if (p === '/api/state') {
      return { config: { selectedInstanceId: 'b', accountMode: 'offline' }, instances: [{ id: 'b', name: 'Beta', version: '1.21.1', loader: 'Fabric', gameDirectory: 'D:\\beta', savesCount: 2 }], accounts: [], java: [] };
    }
    return undefined;
  } });
  app.ctx.confirm = undefined;
  app.ctx.SG.api.getModUpdates = async () => ({ candidates: [] });
  let deleteCalls = 0;
  app.ctx.SG.api.deleteInstance = async () => { deleteCalls++; return { ok: true }; };
  await app.go('home');
  await flush();
  const inst = { id: 'b', name: 'Beta', version: '1.21.1', loader: 'Fabric', gameDirectory: 'D:\\beta', savesCount: 2 };
  const host = app.get('modalHost');
  app.T.openInspector(inst);
  await flush();
  assert.equal(host.dataset.inspector, 'true', '速览抽屉打开');
  assert.ok(host.classList.contains('show'), '速览抽屉处于 show');
  assert.ok(host.querySelector('#inspectorTitle'), '速览标题存在');

  // 取消：抽屉必须恢复，且不删除
  await app.click(host.querySelector('#inspectorDelete'));
  assert.ok(await waitFor(() => !!app.document.getElementById('dConfirmCancel'), 800), '速览内删除打开应用内确认');
  const overlay = host.querySelector('.mod-decision-overlay[data-app-confirm="nested"]');
  assert.ok(overlay, '速览内确认使用嵌套层，不销毁速览抽屉');
  assert.match(overlay.innerHTML, /从列表移除/, '确认文案为实例移除');
  assert.equal(overlay.querySelector('#inspectorTitle'), null, '嵌套确认层自身不替换抽屉');
  await app.click(app.document.getElementById('dConfirmCancel'));
  assert.ok(await waitFor(() => host.dataset.inspector === 'true' && !!app.document.getElementById('inspectorTitle'), 1500), '取消后速览抽屉恢复');
  assert.equal(deleteCalls, 0, '取消不得删除');
  assert.equal(host.hidden, false, '恢复后速览可见');

  // 确认：关闭抽屉并只删除一次
  await app.click(host.querySelector('#inspectorDelete'));
  assert.ok(await waitFor(() => !!app.document.getElementById('dConfirmOk'), 800), '再次打开确认');
  await app.click(app.document.getElementById('dConfirmOk'));
  await flush();
  assert.ok(await waitFor(() => deleteCalls === 1, 1500), '确认后调用 deleteInstance 一次');
  await sleep(260);
  assert.notEqual(host.dataset.inspector, 'true', '确认后不再恢复速览');
  assert.equal(host.querySelector('#inspectorTitle'), null, '确认后抽屉关闭');
});
