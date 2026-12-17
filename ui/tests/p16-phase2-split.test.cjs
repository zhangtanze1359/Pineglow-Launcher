'use strict';
/*
 * p16-phase2-split.test.cjs — P1-6 第二阶段：launcher.js ≤2,500 行 + 生命周期收口守卫。
 * 覆盖：
 *  1) launcher.js 行数 ≤2,500；views-launch.js 承载视图/存档服务器/启动生命周期真实代码；
 *  2) 加载顺序：index.html / SCRIPT_ORDER 含 modal-host→diagnostics→mods-packs→views-launch→launcher，
 *     入口脚本总数仍 ≤23（V1 预算）；
 *  3) 命名空间与同名包装：SG.viewsRender / SG.worldsServers / SG.launchLifecycle 及 launcher 接线；
 *  4) 生命周期：launchLifecycle.dispose 存在并真实清理退出监视/提示/Play 定时器，视图 render/bind 仍在；
 *  5) launcher 与 views-launch 均纯 LF。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { liveLauncher } = require('./helpers/live-launcher.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const JS_DIR = path.join(ROOT, 'ui', 'js');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const countLines = (f) => { const s = fs.readFileSync(path.join(ROOT, f), 'utf8'); return s.split('\n').length - (s.endsWith('\n') ? 1 : 0); };

test('P16-2-1: launcher.js ≤2,500 行；views-launch.js 为真实职责搬移（视图/存档服务器/启动生命周期）', () => {
	const lines = countLines('ui/js/launcher.js');
	assert.ok(lines <= 2500, `launcher.js 行数 ${lines} 必须 ≤2,500（第一阶段后 4,000）`);
	assert.ok(lines >= 1500, `launcher.js 仍应保留核心编排（实际 ${lines}）`);
	const mod = read('ui/js/views-launch.js');
	assert.ok(countLines('ui/js/views-launch.js') >= 1600, 'views-launch.js 应为真实搬运（≥1600 行）');
	for (const marker of [
		'function renderOnboarding(', 'async function renderHome(', 'async function renderInstallations(',
		'async function renderWorlds(', 'function bindWorlds(', 'async function renderServers(', 'function bindServers(',
		'async function doLaunch(', 'function doLaunchInternal(', 'function refreshPlayButton(',
		'function handleGameExitStatus(', 'function stopGameExitWatch(', 'function dispose()',
		'SG.viewsRender = {', 'SG.worldsServers = {', 'SG.launchLifecycle = {',
	]) assert.ok(mod.includes(marker), `views-launch.js 缺少真实职责 ${marker}`);
	const launcher = read('ui/js/launcher.js');
	for (const moved of ['function renderOnboarding(', 'function doLaunchInternal(', 'async function renderWorlds(', 'async function renderInstallations(']) {
		assert.ok(!launcher.includes(moved), `launcher.js 不应再定义 ${moved}`);
	}
	assert.ok(launcher.includes('function goTo(') || launcher.includes('async function goTo('), 'launcher.js 仍保留路由编排核心');
});

test('P16-2-2: 加载顺序与 entry 脚本数（V1 ≤23）和 SCRIPT_ORDER 同步', () => {
	const html = read('ui/index.html');
	const ordered = [
		'js/modal-host.js', 'js/diagnostics.js', 'js/mods-packs.js', 'js/views-launch.js', 'js/launcher.js',
	];
	let last = -1;
	for (const src of ordered) {
		const i = html.indexOf(`<script src="${src}"></script>`);
		assert.ok(i > 0, `index.html 必须加载 ${src}`);
		assert.ok(i > last, `${src} 必须按依赖顺序在 launcher 前`);
		last = i;
	}
	const scriptCount = (html.match(/<script[^>]*\bsrc=/g) || []).length;
	assert.ok(scriptCount <= 23, `入口脚本数 ${scriptCount} 必须 ≤23（v15 V1 预算）`);
	const helper = read('ui/tests/helpers/ui-script-order.cjs');
	let prev = -1;
	for (const src of ["'js/modal-host.js'", "'js/diagnostics.js'", "'js/mods-packs.js'", "'js/views-launch.js'", "'js/launcher.js'"]) {
		const i = helper.indexOf(src);
		assert.ok(i > 0, `SCRIPT_ORDER 必须包含 ${src}`);
		assert.ok(i > prev, `SCRIPT_ORDER 顺序错误：${src}`);
		prev = i;
	}
});

test('P16-2-3: 三个逻辑命名空间与 launcher 同名包装/接线保留，生命周期 dispose 真实清理资源', () => {
	const launcher = read('ui/js/launcher.js');
	for (const snippet of [
		'= SG.viewsRender;', '= SG.worldsServers;', '= SG.launchLifecycle;',
		'SG.viewsRender.wire(', 'SG.worldsServers.wire(', 'SG.launchLifecycle.wire(',
		'getOnboardingLatest', 'getGameRunningPid', 'getExitNoticeQueue', 'getExitWatchActive',
	]) assert.ok(launcher.includes(snippet), `launcher.js 缺少模块接线/契约：${snippet}`);
	const mod = read('ui/js/views-launch.js');
	const disp = mod.slice(mod.indexOf('function dispose() {'), mod.indexOf('/* 生命周期/测试钩子'));
	for (const line of ['stopGameExitWatch();', 'clearTimeout(playLaunchTimer);', 'clearTimeout(playDoneTimer);', 'clearTimeout(playSettleTimer);', 'exitNoticeQueue.length = 0;', 'launchInFlight = false;']) {
		assert.ok(disp.includes(line), `dispose() 必须清理生命周期资源：${line}`);
	}
	assert.ok(disp.includes('exitNoticeActive = false;'), 'dispose() 必须结束活动退出提示');
	assert.ok(mod.includes('SG.launchLifecycle = { wire, dispose,'), 'dispose 必须由 launchLifecycle 暴露');
});

function pureLf(file) {
	const raw = read(file);
	if (!raw.includes('\r')) return true;
	try {
		const dirty = execFileSync('git', ['status', '--porcelain', '--', file], { cwd: ROOT, encoding: 'utf8' }).trim();
		if (dirty) return false;
		const blob = execFileSync('git', ['show', 'HEAD:' + file], { cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
		return !blob.includes('\r');
	} catch (e) { return false; }
}
test('P16-2-4: launcher.js 与 views-launch.js 纯 LF', () => {
	for (const file of ['ui/js/launcher.js', 'ui/js/views-launch.js']) {
		assert.ok(pureLf(file), `${file} 不得含 CR/CRLF（须纯 LF；未提交 CRLF 或 HEAD blob 含 CR 均判红）`);
	}
});

test('P16-2-5: SG.__test__.getOnboardingLatest() 可调用，返回 onboardingLatest 的浅拷贝（BUG-02 回归）', async () => {
	const app = liveLauncher();
	const first = app.T.getOnboardingLatest();
	assert.equal(typeof first, 'object', '测试钩子必须返回对象而不是抛 ReferenceError');
	assert.deepEqual(
		{ status: first.status, version: first.version, installed: first.installed, error: first.error },
		{ status: 'idle', version: '', installed: false, error: '' },
		'初始快照应包含 status/version/installed/error 四键',
	);
	// 修改返回值不得污染 views-launch.js 闭包内的源对象（原意是浅拷贝）
	first.status = 'ready'; first.version = '9.9.9'; first.installed = true; first.error = 'boom';
	const second = app.T.getOnboardingLatest();
	assert.notEqual(first, second, '每次调用应返回新对象');
	assert.deepEqual(
		{ status: second.status, version: second.version, installed: second.installed, error: second.error },
		{ status: 'idle', version: '', installed: false, error: '' },
		'返回必须是浅拷贝，而不是源对象引用',
	);
	// 钩子读的应是 views-launch 的实时状态（与生产路径 getOnboardingLatest().status 同源）
	app.ctx.SG.api.getRemoteVersions = async () => [{ id: '1.21.4', type: 'release', installed: false }];
	await app.T.loadLatestRelease(true);
	const third = app.T.getOnboardingLatest();
	assert.equal(third.status, 'ready', '加载最新版后钩子应反映 ready');
	assert.equal(third.version, '1.21.4');
	assert.equal(third.installed, false);
	third.version = 'mutated';
	assert.equal(app.T.getOnboardingLatest().version, '1.21.4', '修改快照不得影响下一次读取');
});
