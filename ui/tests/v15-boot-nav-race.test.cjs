'use strict';
/*
 * v15-boot-nav-race.test.cjs —— 回归：启动期（如 themeStudio.restoreOnBoot 的 await）用户先切到
 * installations，启动导航不得随后用 goTo('home') 覆盖它并把 installations 留在加载占位。
 * 背景（#23 真机间歇失败）：verify-ui-pages-live 在导航一出现就点 installations；若此时 init()
 * 还停在 await themeStudio.restoreOnBoot()，用户 goTo('installations') 先开始，随后 init 的
 * boot goTo('home') 递增 navSeq，installations 的渲染在 myseq !== navSeq 早退，留下 loading 占位；
 * home 完成后侧栏父级高亮仍是 installations，实际 currentView 却是 home。该测试用 liveLauncher
 * 夹具确定性地挡住 /api/theme/profiles 与 /api/state，复现该启动竞态。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { liveLauncher, flush } = require('./helpers/live-launcher.cjs');

async function waitFor(fn, ms = 1000) {
  const until = Date.now() + ms;
  while (Date.now() < until) { if (fn()) return true; await flush(); }
  return !!fn();
}

function setupApp() {
  let releaseTheme, releaseState;
  const themeGate = new Promise((r) => { releaseTheme = r; });
  const stateGate = new Promise((r) => { releaseState = r; });
  const state = {
    config: { selectedInstanceId: 'i1', appVersion: '1.5.0', maxMemoryMb: 4096 },
    instances: [{ id: 'i1', name: '默认实例', version: '1.21.5', loader: 'Fabric', modsCount: 0, savesCount: 0 }],
    accounts: [], java: [],
  };
  const app = liveLauncher({
    respond: async (p) => {
      if (p === '/api/theme/profiles') { await themeGate; return { profiles: [], selectedId: '', ignoredCorruptCount: 0 }; }
      if (p === '/api/state') { await stateGate; return state; }
      if (p === '/api/accounts') return { accounts: [] };
      if (p === '/api/news') return { items: [], meta: { state: 'empty' } };
      return undefined;
    },
  });
  const { document } = app;
  // 安装页 + 7 个一级导航项（updateShell 会切 .nav-item.active）
  const inst = document.createElement('div'); inst.id = 'view-installations'; inst.className = 'view'; inst.hidden = true;
  document.body.appendChild(inst);
  const nav = document.createElement('div'); nav.id = 'navigation';
  for (const n of ['installations', 'content', 'playtime', 'skins', 'news', 'downloads', 'settings']) {
    const b = document.createElement('button'); b.className = 'nav-item'; b.dataset.nav = n; nav.appendChild(b);
  }
  document.body.appendChild(nav);
  return { app, inst, nav, releaseTheme, releaseState };
}

test('G23-1 启动主题恢复等待期间用户切到 installations：启动导航不得覆盖，加载必须结算', async () => {
  const { app, inst, releaseTheme, releaseState } = setupApp();
  const initP = app.T.init();
  await flush();
  assert.equal(app.T.getNavSeq(), 0, 'init 此时应停在 theme restore await，尚未开始启动导航');

  // 用户在 init 完成前切到 installations（真实触发是点击 .nav-item；这里调用同一 goTo 生产入口）
  const navP = app.go('installations');
  await flush();
  assert.equal(app.T.getNavSeq(), 1, '用户导航已发起');

  releaseTheme();            // init 继续：若没有保护，会在这里之后调用 goTo('home')
  await flush(); await flush();
  releaseState();            // 让当前 state 请求完成
  await initP; await navP;
  await waitFor(() => app.T.getCurrentView() === 'installations', 1000);
  await flush();

  const cur = app.T.getCurrentView();
  assert.equal(cur, 'installations', '启动导航覆盖了用户的 installations 导航');
  assert.ok(inst.querySelector('.inst-hero'), 'installations 必须渲染出工作台内容（不是加载占位）');
  assert.equal(inst.querySelectorAll('.inst-workbench[aria-busy="true"]').length, 0, 'installations 不得停留在 loading 占位');
  assert.equal(inst.hidden, false, 'installations 视图应可见');
  const active = app.document.querySelectorAll('.nav-item').filter((b) => b.classList.contains('active')).map((b) => b.dataset.nav);
  assert.deepEqual([...active], ['installations'], '侧栏 active 必须与当前视图一致');
  assert.equal(app.document.getElementById('view-home').hidden, true, 'home 视图不得抢占显示');
});

test('G23-2 启动无用户导航时默认落到 installations（W-05）', async () => {
  const { app, releaseTheme, releaseState } = setupApp();
  const initP = app.T.init();
  await flush();
  releaseTheme();
  await flush();
  releaseState();
  await initP;
  await waitFor(() => app.T.getCurrentView() === 'installations', 1000);
  await flush();
  assert.equal(app.T.getCurrentView(), 'installations', 'W-05：无用户导航时启动应进入 installations 默认工作台');
  assert.equal(app.document.getElementById('view-installations').hidden, false);
  assert.equal(app.document.getElementById('view-home').hidden, true, '旧 home 容器不得作为独立默认入口显示');
  const active = app.document.querySelectorAll('.nav-item').filter((b) => b.classList.contains('active')).map((b) => b.dataset.nav);
  assert.deepEqual([...active], ['installations'], '默认工作台导航高亮必须为 installations');
});
