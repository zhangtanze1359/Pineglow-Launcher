'use strict';
/*
 * v15-perf-budget-requests.test.cjs —— #19 性能轻量（O1 复测 / O2 请求收敛 / O5 live 不加载 mock）
 * 覆盖：首屏 eager 脚本 ≤1,000,000 B 且不含 three/skin3d/api-mock；api-mock 仅非 live 条件加载；
 * api.js live 不构造 mock；getWorlds 传入实例表时不再附带 /api/instances；
 * 首页 /api/stats 冷启只发 1 次、回访缓存页再刷新；首页队列结果喂给下载胶囊后不再 1.5s 重复拉取。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { liveLauncher, flush } = require('./helpers/live-launcher.cjs');
const { SCRIPT_ORDER, LAZY_SCRIPTS, CONDITIONAL_SCRIPTS } = require('./helpers/ui-script-order.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const HTML = fs.readFileSync(path.join(ROOT, 'ui/index.html'), 'utf8');
const LAUNCHER = ['modal-host.js','diagnostics.js','mods-packs.js','views-launch.js','launcher.js'].map(f => fs.readFileSync(path.join(ROOT, 'ui/js', f), 'utf8')).join('\n');
const DOWNLOADS = fs.readFileSync(path.join(ROOT, 'ui/js/downloads.js'), 'utf8');
const API = fs.readFileSync(path.join(ROOT, 'ui/js/api.js'), 'utf8');
const scriptSrcs = [...HTML.matchAll(/<script\b[^>]*\bsrc="([^"]+\.js)"/g)].map(m => m[1]);
const eagerBytes = scriptSrcs.reduce((n, rel) => n + fs.statSync(path.join(ROOT, 'ui', rel)).size, 0);

test('P19-1: V1 首屏脚本预算（≤1,000,000 B，无 three/skin3d/api-mock）与 O5 静态登记', () => {
	assert.ok(eagerBytes <= 1000000, `eager 脚本 ${eagerBytes} 必须 ≤1,000,000 B`);
	for (const entry of ['vendor/three.min.js', 'js/skin3d-core.js', 'js/skin3d.js', 'js/api-mock.js']) {
		assert.ok(!scriptSrcs.includes(entry), `${entry} 不得作为 index 静态首屏脚本`);
	}
	for (const entry of [...LAZY_SCRIPTS, ...CONDITIONAL_SCRIPTS]) {
		assert.ok(!SCRIPT_ORDER.includes(entry), `${entry} 不得留在 eager SCRIPT_ORDER`);
		assert.ok(HTML.includes(`data-src="./${entry}"`), `${entry} 必须用 meta[data-src="./…"] 登记给闭包门`);
		assert.ok(fs.existsSync(path.join(ROOT, 'ui', entry)), `${entry} 必须仍随 ui/ 打包`);
	}
	assert.equal(SCRIPT_ORDER.length, scriptSrcs.length, 'eager 清单必须与 index 静态脚本数量一致');
	assert.match(API, /const mock = \(!isLive \|\| allowMockFallback\) && typeof SG\.createMockApi === 'function'/, 'live 且未显式允许时不得构造 mock');
});

test('P19-2: O5 live 模式不构造 mock（显式 fallback 之外），api-mock 仍保留给 file://', async () => {
	const app = liveLauncher();
	assert.equal(app.api._implMode, 'live');
	assert.equal(typeof app.api._mock, 'undefined', 'live 且未开 apiAllowMockFallback 时不得持有 mock 实例');
	const html = fs.readFileSync(path.join(ROOT, 'ui/index.html'), 'utf8');
	assert.match(html, /location\.protocol!=='http:'\|\|!document\.documentElement\.hasAttribute\('data-pineglow-product'\)/, 'file:///非产品上下文仍要条件加载 api-mock');
	assert.ok(fs.existsSync(path.join(ROOT, 'ui/js/api-mock.js')));
});

test('P19-3: O2 getWorlds(instances) 不再附带 /api/instances；冷启 /api/stats 只发 1 次，缓存页回访才刷新', async () => {
	const app = liveLauncher();
	const instances = [{ id: 'b', name: 'Instance B', version: '1.21.1', loader: 'Fabric' }];
	const before = app.calls.filter(c => c.path === '/api/instances').length;
	const worlds = await app.api.getWorlds(instances);
	assert.equal(app.calls.filter(c => c.path === '/api/instances').length, before, '传入实例表时 getWorlds 不得再请求 /api/instances');
	assert.ok(Array.isArray(worlds) && worlds.length >= 1);
	const inst = app.document.createElement('div'); inst.id = 'view-playtime'; app.document.body.appendChild(inst);
	await app.go('home');
	await flush();
	const statsAfterCold = app.calls.filter(c => c.path === '/api/stats').length;
	assert.equal(statsAfterCold, 1, `冷启 home 只应请求 1 次 /api/stats，实际 ${statsAfterCold}`);
	await app.go('settings');
	await flush();
	await app.go('home');
	await flush();
	const statsAfterRevisit = app.calls.filter(c => c.path === '/api/stats').length;
	assert.ok(statsAfterRevisit >= 2, '缓存页回访必须重新刷新统计');
});

test('P19-4: O2 首页队列结果供下载胶囊复用，冷启 /api/downloads 只请求 1 次', async () => {
	const app = liveLauncher();
	await app.go('home');
	await flush();
	const afterHome = app.calls.filter(c => c.path === '/api/downloads').length;
	assert.ok(afterHome >= 1, '首页队列应已请求 /api/downloads');
	await new Promise(resolve => setTimeout(resolve, 1750));
	const afterPill = app.calls.filter(c => c.path === '/api/downloads').length;
	assert.equal(afterPill, afterHome, '胶囊初始 tick 应复用首页队列快照，不得再请求 /api/downloads');
	assert.match(DOWNLOADS, /function noteTasks\(tasks\)/, 'downloads 必须提供 noteTasks 共享入口');
	assert.match(LAUNCHER, /SG\.downloads\.noteTasks\(rawTasks\)/, 'refreshHomeQueue 必须把队列结果共享给胶囊');
});

test('P19-5: T1 首屏优化——首页区块布局隔离 + 冷启 /api/news 只请求 1 次', async () => {
	const css = fs.readFileSync(path.join(ROOT, 'ui/css/visual-overlay.css'), 'utf8');
	assert.match(css, /\.new-home>\*\{contain:layout style;\}/, '首屏主要区块必须做 layout/style containment 以降低重排成本');
	assert.ok(!/\.pg-topbar,\s*\.pg-hero-float\s*\{[^}]*backdrop-filter/.test(css), 'hero-float 不得再与 topbar 共享 backdrop-filter（首屏玻璃重绘热点）');
	assert.match(css, /\.pg-topbar \{\s*backdrop-filter: blur\(var\(--glass-subtle-blur\)\);/, 'topbar 保留原有玻璃模糊（其余玻璃浮层不变）');
	assert.match(LAUNCHER, /if \(wasCachedBeforeRender && SG\.news && typeof SG\.news\.refreshSection === 'function'\)/, '首次进入 home 不得在 goTo 末再次触发新闻刷新（renderHome 已触发）');
	const app = liveLauncher();
	await app.go('home');
	await flush();
	const newsCalls = app.calls.filter(c => c.path === '/api/news').length;
	assert.equal(newsCalls, 1, `冷启 home 只应请求 1 次 /api/news，实际 ${newsCalls}`);
	assert.equal(app.calls.filter(c => c.path === '/api/stats').length, 1, '冷启 home 只应请求 1 次 /api/stats');
});

test('P19-6: T1 首帧只布局顶栏，侧栏在首屏渲染后下一帧再显示（避免首帧外壳长任务）', () => {
	const html = fs.readFileSync(path.join(ROOT, 'ui/index.html'), 'utf8');
	const css = fs.readFileSync(path.join(ROOT, 'ui/css/visual-overlay.css'), 'utf8');
	assert.match(html, /<body class="sidebar-boot-pending">/, '初始 body 必须标记侧栏待显示（首帧不参与布局/文字成型）');
	assert.match(css, /\.sidebar-boot-pending \.sidebar\{content-visibility:hidden;\}/, '待显示态必须跳过侧栏内容的样式/布局');
	assert.match(LAUNCHER, /const revealBootSidebar = \(\) => \{/, 'launcher 必须在首屏渲染后移除待显示态');
	assert.match(LAUNCHER, /requestAnimationFrame\(\(\) => requestAnimationFrame\(reveal\)\)/, '侧栏应在首屏渲染后的下一帧 reveal（与首屏布局分属不同任务）');
	assert.match(LAUNCHER, /setTimeout\(revealBootSidebar, 400\)/, '必须有兜底定时 reveal，初始化异常时侧栏不会永久隐藏');
});
