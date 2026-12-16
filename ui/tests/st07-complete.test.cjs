'use strict';
/*
 * st07-complete.test.cjs —— #29 ST-07 收口：
 *  1) 静态盘点：ui/js/** 生产路径不再直接调用原生/注入 confirm（仅保留 appConfirm 内部兼容分支与 __wire 钩子）；
 *  2) 行为：AI 提供商删除（嵌套确认）、主题删除（嵌套确认）、存档删除/恢复（嵌套确认）、服务器删除（页面级标准确认）、
 *     取消/遮罩不执行、确认执行、危险按钮样式、底层抽屉/弹窗保留；诊断禁用与恢复区永久删除由 appConfirm 分支 + 静态断言覆盖。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { liveLauncher, flush } = require('./helpers/live-launcher.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const JS_DIR = path.join(ROOT, 'ui', 'js');
const waitFor = async (fn, ms = 1200) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await flush(); } return !!fn(); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stateWith = (extraConfig = {}) => ({
  config: { selectedInstanceId: 'b', selectedAiProviderId: 'p1', accountMode: 'offline', ...extraConfig },
  instances: [
    { id: 'a', name: 'Instance A', version: '1.21.1', loader: 'Vanilla' },
    { id: 'b', name: 'Instance B', version: '1.21.1', loader: 'Fabric', savesCount: 1 },
  ],
  accounts: [], java: [],
});

test('ST07-1 静态盘点：ui/js 生产路径无裸 confirm(t(...)) 调用，所有确认走 appConfirm/confirmDanger', () => {
  const jsFiles = fs.readdirSync(JS_DIR).filter((f) => f.endsWith('.js'));
  const banned = [];
  for (const file of jsFiles) {
    const lines = fs.readFileSync(path.join(JS_DIR, file), 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      // 生产确认必须是 appConfirm / .confirm( 注入钩子 / D.confirm 兼容回退；裸 confirm(t(...)) 一律不允许
      if (/(?<![.\w$])confirm\s*\(\s*t\(/.test(line)) banned.push(`${file}:${idx + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(banned, [], '生产路径不得直接调用裸 confirm(t(...))');
  const launcher = ['modal-host.js','diagnostics.js','mods-packs.js','views-launch.js','launcher.js'].map(f => fs.readFileSync(path.join(JS_DIR, f), 'utf8')).join('\n');
  for (const key of ['set.aiDeleteConfirm', 'diag.confirmDisable', 'purgeConfirm', 'worlds.deleteConfirm', 'worlds.restoreConfirm', 'servers.deleteConfirm']) {
    assert.ok(launcher.includes(`appConfirm(`), '必须使用 appConfirm');
    assert.ok(launcher.includes(key), `缺少操作消息 key: ${key}`);
  }
  // 剩余裸 confirm( 只允许 appConfirm 的无 modal 回退、非原生注入钩子同步分支与 __wire 钩子
  const bare = launcher.split(/\r?\n/).map((line, i) => ({ line, i })).filter((x) => /(?<![.\w$])confirm\s*\(/.test(x.line));
  assert.ok(bare.length <= 6, `launcher.js 裸 confirm( 仅应剩兼容分支/接线，实际 ${bare.length} 处`);
  assert.ok(/if \(isCustomSyncConfirm\(\)\) \{\s*\n\s*if \(!confirm\(msg\)\) return;/.test(launcher), '实例移除必须保留自定义同步 confirm 兼容分支');
  assert.equal((launcher.match(/confirmAction: \(opts\) => appConfirm\(opts\)/g) || []).length >= 4, true, 'settings/downloads/themeStudio/screenshots 均需接线 confirmAction');
  // drawer 嵌套确认必须使用既有 .mod-decision-card 卡体 + 抽屉作用域覆盖（防止被 #modalHost[data-drawer] .modal 拉伸整高）
  assert.match(launcher, /overlay\.innerHTML = `<div class="modal mod-decision-card" role="dialog" aria-modal="true"/);
  const figma = fs.readFileSync(path.join(ROOT, 'ui', 'css', 'figma.css'), 'utf8');
  assert.match(figma, /#modalHost\[data-drawer="true"\] \.mod-decision-overlay \.modal\.mod-decision-card\{[^}]*height:auto;max-height:80vh;[^}]*border-radius:var\(--r-card\)/);
  const theme = fs.readFileSync(path.join(JS_DIR, 'theme-studio.js'), 'utf8');
  const shots = fs.readFileSync(path.join(JS_DIR, 'screenshots.js'), 'utf8');
  assert.match(theme, /confirmDanger\(\{ message: t\('theme\.deleteConfirm'/);
  assert.match(shots, /confirmDanger\(\{ message: msg, confirmLabel: t\('common\.delete'\), danger: true \}\)/);
  assert.match(theme, /async function confirmDanger\(opts\)/);
  assert.match(shots, /async function confirmDanger\(opts\)/);
});

test('ST07-2 AI 提供商删除：嵌套确认层保留管理弹窗；取消/遮罩不删除，确认才删除（危险按钮）', async () => {
  const app = liveLauncher({ respond: (p) => p === '/api/state' ? stateWith({ aiProviders: [{ id: 'p1', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' }] }) : undefined });
  app.ctx.confirm = undefined; // 生产 WebView2：走应用内确认（非同步注入钩子）
  const updates = [];
  app.api.updateConfig = async (patch) => { updates.push(patch); return { config: { ...stateWith({ aiProviders: [{ id: 'p1', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' }] }).config, ...patch } }; };
  await app.go('settings'); await flush();
  const aiBtn = app.document.getElementById('btnAiManage');
  assert.ok(aiBtn, 'settings 应渲染 AI 管理入口');
  await app.click(aiBtn); await flush();
  const host = app.get('modalHost');
  assert.ok(await waitFor(() => !!host.querySelector('[data-act="del"]'), 800), 'AI 管理弹窗应已打开');
  const del = () => host.querySelector('[data-act="del"]');

  // 取消 / 遮罩：嵌套层关闭、管理弹窗与残留按钮保留、不发更新
  for (const how of ['cancel', 'backdrop']) {
    const p = app.click(del());
    assert.ok(await waitFor(() => !!host.querySelector('.mod-decision-overlay[data-app-confirm="nested"] #dConfirmCancel'), 800), 'AI 删除应打开嵌套确认层');
    const overlay = host.querySelector('.mod-decision-overlay[data-app-confirm="nested"]');
    assert.ok(overlay.querySelector('.modal[role="dialog"][aria-modal="true"]'), '嵌套确认层 reuses dialog semantics');
    assert.ok(overlay.querySelector('#dConfirmOk').classList.contains('danger'), '删除 AI 提供商确认按钮为危险样式');
    assert.match(overlay.innerHTML, /删除该提供商？/, 'AI 删除确认文案');
    assert.ok(del(), '确认层打开时底层 AI 管理弹窗仍保留（未被替换）');
    if (how === 'cancel') await app.click(overlay.querySelector('#dConfirmCancel'));
    else overlay.onclick({ target: overlay });
    await p; await flush();
    assert.equal(updates.length, 0, `${how} 不得删除 AI 提供商`);
    assert.equal(host.querySelector('.mod-decision-overlay'), null, '确认层应关闭');
    assert.ok(del(), '取消后 AI 管理弹窗仍在');
  }
  // 确认
  const p3 = app.click(del());
  assert.ok(await waitFor(() => !!host.querySelector('.mod-decision-overlay #dConfirmOk'), 800));
  await app.click(host.querySelector('.mod-decision-overlay #dConfirmOk'));
  await p3; await flush();
  assert.equal(updates.length, 1, '确认后 saveAiProviders 一次');
  assert.equal(updates[0].aiProviders.length, 0, '确认后移除该 AI 提供商');
});

test('ST07-3 主题删除：主题工作室抽屉内嵌套确认；取消不删，确认才删除', async () => {
  const app = liveLauncher({ respond: (p) => p === '/api/state' ? stateWith() : undefined });
  app.ctx.confirm = undefined;
  const profile = { id: 'tp-a', name: '森林', tokens: { accent: '#33aa88', bg: '#111516', surface: '#171d1e', surface2: '#1e2628', border: '#2a373a', text: '#eef4f2', muted: '#8ca09b', danger: '#ff7788' }, background: null };
  let deleteCalls = 0;
  app.api.getThemeProfiles = async () => ({ profiles: [profile], selectedId: '', ignoredCorruptCount: 0 });
  app.api.deleteThemeProfile = async (id) => { deleteCalls++; return { ok: true, selectionFallback: false, id }; };
  await app.go('settings'); await flush();
  const themeBtn = app.document.getElementById('btnOpenThemeStudio');
  assert.ok(themeBtn, 'settings 应渲染主题工作室入口');
  await app.click(themeBtn); await flush();
  const host = app.get('modalHost');
  assert.ok(await waitFor(() => !!host.querySelector('#themeProfileList [data-theme-delete="tp-a"]'), 1000), '主题工作室内应列出可删除主题');
  const fireDelete = () => {
    const list = host.querySelector('#themeProfileList');
    const btn = list.querySelector('[data-theme-delete="tp-a"]');
    const target = { closest: (sel) => sel === '[data-theme-delete]' ? btn : null };
    list.onclick({ target });
  };
  fireDelete();
  assert.ok(await waitFor(() => !!host.querySelector('.mod-decision-overlay #dConfirmCancel'), 800), '主题删除打开嵌套确认');
  assert.equal(host.dataset.themeStudio, 'true', '嵌套确认打开时主题工作室抽屉仍保留');
  assert.ok(host.querySelector('#themeProfileList'), '主题列表未被替换');
  const overlay = host.querySelector('.mod-decision-overlay');
  assert.match(overlay.innerHTML, /删除主题「森林」/, '主题删除确认文案');
  assert.ok(overlay.querySelector('#dConfirmOk').classList.contains('danger'));
  await app.click(overlay.querySelector('#dConfirmCancel')); await flush();
  assert.equal(deleteCalls, 0, '取消不得删除主题');
  assert.equal(host.querySelector('.mod-decision-overlay'), null);
  assert.equal(host.dataset.themeStudio, 'true', '取消后主题工作室仍打开');
  fireDelete();
  assert.ok(await waitFor(() => !!host.querySelector('.mod-decision-overlay #dConfirmOk'), 800));
  await app.click(host.querySelector('.mod-decision-overlay #dConfirmOk'));
  await waitFor(() => deleteCalls === 1, 1200); await flush();
  assert.equal(deleteCalls, 1, '确认后删除主题一次');
});

test('ST07-4 存档删除/恢复：存档操作弹窗内嵌套确认；取消不调用 API，确认才执行', async () => {
  const app = liveLauncher({ respond: (p) => p === '/api/state' ? stateWith() : undefined });
  app.ctx.confirm = undefined;
  let deleteSaveCalls = 0, restoreCalls = 0;
  app.api.listSaveBackups = async () => [{ fileName: 'backup-1.zip', sizeText: '1 MB', createdAt: '2026-12-01T00:00:00Z' }];
  app.api.deleteSave = async () => { deleteSaveCalls++; return { ok: true }; };
  app.api.restoreSaveBackup = async () => { restoreCalls++; return { ok: true }; };
  await app.go('worlds'); await flush();
  assert.ok(await waitFor(() => !!app.document.querySelector('#view-worlds .world-card'), 1200), '存档页应渲染世界卡片');
  const openActions = async () => {
    app.T.goTo ? await app.T.goTo('worlds') : await app.go('worlds');
    await app.click(app.document.querySelector('#view-worlds .world-card'));
    await waitFor(() => !!app.document.getElementById('waDelete'), 1000);
  };
  const host = app.get('modalHost');

  // 删除存档：取消 → 底层操作弹窗保留、API 不调用；确认 → 删除一次
  await openActions();
  assert.ok(host.querySelector('#waDelete'), '存档操作弹窗打开');
  let p = app.click(host.querySelector('#waDelete'));
  assert.ok(await waitFor(() => !!host.querySelector('.mod-decision-overlay #dConfirmCancel'), 800), '删除存档打开嵌套确认');
  assert.match(host.querySelector('.mod-decision-overlay').innerHTML, /删除存档「World B」/, '删除存档确认文案');
  assert.ok(host.querySelector('#waDelete'), '嵌套确认期间存档操作弹窗未被销毁');
  await app.click(host.querySelector('.mod-decision-overlay #dConfirmCancel')); await p; await flush();
  assert.equal(deleteSaveCalls, 0, '取消不得删除存档');
  assert.ok(host.querySelector('#waDelete'), '取消后存档操作弹窗仍在');
  p = app.click(host.querySelector('#waDelete'));
  assert.ok(await waitFor(() => !!host.querySelector('.mod-decision-overlay #dConfirmOk'), 800));
  await app.click(host.querySelector('.mod-decision-overlay #dConfirmOk'));
  await p; await waitFor(() => deleteSaveCalls === 1, 1200); await flush();
  assert.equal(deleteSaveCalls, 1, '确认后删除存档一次');

  // 恢复备份：取消 → API 不调用、操作弹窗仍在；确认 → 恢复一次
  await sleep(250); await openActions();
  assert.ok(await waitFor(() => !!host.querySelector('#wbList [data-restore]'), 800), '备份列表应出现');
  p = app.click(host.querySelector('#wbList [data-restore]'));
  assert.ok(await waitFor(() => !!host.querySelector('.mod-decision-overlay #dConfirmCancel'), 800), '恢复备份打开嵌套确认');
  assert.match(host.querySelector('.mod-decision-overlay').innerHTML, /恢复备份「backup-1\.zip」/, '恢复确认文案');
  assert.ok(host.querySelector('#wbList'), '嵌套确认期间备份列表未被销毁');
  await app.click(host.querySelector('.mod-decision-overlay #dConfirmCancel')); await p; await flush();
  assert.equal(restoreCalls, 0, '取消不得恢复备份');
  assert.ok(host.querySelector('#wbList [data-restore]'), '取消后存档操作弹窗仍在');
  p = app.click(host.querySelector('#wbList [data-restore]'));
  assert.ok(await waitFor(() => !!host.querySelector('.mod-decision-overlay #dConfirmOk'), 800));
  await app.click(host.querySelector('.mod-decision-overlay #dConfirmOk'));
  await p; await waitFor(() => restoreCalls === 1, 1200); await flush();
  assert.equal(restoreCalls, 1, '确认后恢复备份一次');
});

test('ST07-5 服务器删除：页面级标准应用内确认（非嵌套）；取消/遮罩不删除，确认才删除', async () => {
  const app = liveLauncher({ respond: (p) => p === '/api/state' ? stateWith() : undefined });
  app.ctx.confirm = undefined;
  let delCalls = 0;
  app.api.deleteServer = async () => { delCalls++; return { ok: true }; };
  app.api.getServers = async () => [{ id: 's1', name: 'Server One', host: 'example.invalid', port: 25565, address: 'example.invalid', online2: false }];
  await app.go('servers'); await flush();
  assert.ok(await waitFor(() => !!app.document.querySelector('#view-servers [data-server-del="s1"]'), 1200), '服务器卡片应渲染');
  const host = app.get('modalHost');
  let p = app.click(app.document.querySelector('#view-servers [data-server-del="s1"]'));
  assert.ok(await waitFor(() => !!app.document.getElementById('dConfirmCancel'), 800), '服务器删除打开应用内确认');
  assert.equal(host.querySelector('.mod-decision-overlay'), null, '页面级操作用标准 modal 而非嵌套层');
  assert.equal(host.getAttribute('role'), 'dialog', '标准确认框 dialog 角色');
  assert.equal(host.getAttribute('aria-modal'), 'true', '标准确认框 aria-modal');
  assert.match(host.innerHTML, /删除该服务器？/, '服务器删除确认文案');
  assert.ok(host.querySelector('#dConfirmOk').classList.contains('danger'), '删除服务器按钮为危险样式');
  await app.click(app.document.getElementById('dConfirmCancel')); await p; await flush();
  assert.equal(delCalls, 0, '取消不得删除服务器');
  await sleep(250);
  p = app.click(app.document.querySelector('#view-servers [data-server-del="s1"]'));
  assert.ok(await waitFor(() => !!host.querySelector('#dConfirmOk'), 800));
  await app.click(host.querySelector('#dConfirmOk'));
  await p; await waitFor(() => delCalls === 1, 1200); await flush();
  assert.equal(delCalls, 1, '确认后删除服务器一次');
});

test('ST07-6 恢复区永久删除：页面级应用内确认；取消不删，确认才清理', async () => {
  const app = liveLauncher({ respond: (p) => p === '/api/state' ? stateWith() : undefined });
  app.ctx.confirm = undefined;
  let purgeCalls = 0;
  app.api.getWorlds = async () => [{ instanceId: 'b', folderName: 'World B', name: 'World B' }];
  app.api.listSaveRecoveries = async () => [{ operationId: 'op-1', instanceId: 'b', saveFolderName: 'World X', status: 'quarantined', totalBytes: 1048576, files: [{ relativePath: 'level.dat', state: 'quarantined' }], protectedCopy: false, createdAt: '2026-12-01T00:00:00Z' }];
  app.api.purgeSaveRecovery = async () => { purgeCalls++; return { ok: true }; };
  await app.go('worlds'); await flush();
  assert.ok(await waitFor(() => !!app.document.querySelector('#view-worlds [data-recovery-purge]'), 1200), '恢复区永久删除按钮应渲染');
  const host = app.get('modalHost');
  let p = app.click(app.document.querySelector('#view-worlds [data-recovery-purge]'));
  assert.ok(await waitFor(() => !!app.document.getElementById('dConfirmCancel'), 800), '永久删除打开应用内确认');
  assert.equal(host.querySelector('.mod-decision-overlay'), null, '页面级永久删除用标准 modal');
  assert.match(host.innerHTML, /永久删除「World X」的恢复副本？此操作不可撤销。/, '永久删除确认文案');
  assert.ok(host.querySelector('#dConfirmOk').classList.contains('danger'), '永久删除为危险按钮');
  await app.click(app.document.getElementById('dConfirmCancel')); await p; await flush();
  assert.equal(purgeCalls, 0, '取消不得清理恢复副本');
  await sleep(250);
  p = app.click(app.document.querySelector('#view-worlds [data-recovery-purge]'));
  assert.ok(await waitFor(() => !!host.querySelector('#dConfirmOk'), 800));
  await app.click(host.querySelector('#dConfirmOk'));
  await p; await waitFor(() => purgeCalls === 1, 1200); await flush();
  assert.equal(purgeCalls, 1, '确认后清理恢复副本一次');
});

test('ST07-7 截图删除：截图抽屉内嵌套确认；取消不删，确认才调用删除', async () => {
  const app = liveLauncher({ respond: (p) => p === '/api/state' ? stateWith() : undefined });
  app.ctx.confirm = undefined;
  const inst = { id: 'b', name: 'Instance B', version: '1.21.1', loader: 'Fabric' };
  let deleteCalls = [];
  app.api.listScreenshots = async () => ({ instanceId: 'b', directory: 'D:\\shots', items: [{ fileName: 'shot-1.png', sizeBytes: 1024, createdAt: '2026-12-01T00:00:00Z', width: 1920, height: 1080, thumbnailUrl: '/api/instances/b/screenshots/shot-1.png/file?thumb=1', imageUrl: '/api/instances/b/screenshots/shot-1.png/file' }] });
  app.api.deleteScreenshots = async (id, names) => { deleteCalls.push(names.slice()); return { ok: true, deleted: names.slice(), failed: [] }; };
  await app.go('settings'); await flush();
  app.T.openScreenshots(inst); await flush();
  const host = app.get('modalHost');
  assert.ok(await waitFor(() => !!host.querySelector('#ssGrid [data-ss-delete="shot-1.png"]'), 1200), '截图抽屉应列出可删除截图');
  const fireDelete = () => {
    const grid = host.querySelector('#ssGrid');
    const btn = grid.querySelector('[data-ss-delete="shot-1.png"]');
    grid.onclick({ target: { closest: (sel) => sel === '[data-ss-delete]' ? btn : null } });
  };
  fireDelete();
  assert.ok(await waitFor(() => !!host.querySelector('.mod-decision-overlay #dConfirmCancel'), 800), '截图删除打开嵌套确认');
  assert.equal(host.dataset.screenshots, 'true', '嵌套确认打开时截图抽屉仍保留');
  assert.match(host.querySelector('.mod-decision-overlay').innerHTML, /永久删除截图「shot-1\.png」/, '截图删除确认文案');
  assert.ok(host.querySelector('#ssGrid [data-ss-delete="shot-1.png"]'), '嵌套确认期间截图网格未被销毁');
  await app.click(host.querySelector('.mod-decision-overlay #dConfirmCancel')); await flush();
  assert.equal(deleteCalls.length, 0, '取消不得删除截图');
  assert.equal(host.dataset.screenshots, 'true', '取消后截图抽屉仍在');
  fireDelete();
  assert.ok(await waitFor(() => !!host.querySelector('.mod-decision-overlay #dConfirmOk'), 800));
  await app.click(host.querySelector('.mod-decision-overlay #dConfirmOk'));
  await waitFor(() => deleteCalls.length === 1, 1200); await flush();
  assert.deepEqual([...deleteCalls[0]], ['shot-1.png'], '确认后删除截图一次');
});
