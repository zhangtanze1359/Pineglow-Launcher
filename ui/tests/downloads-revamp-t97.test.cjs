'use strict';
/*
 * downloads-revamp-t97.test.cjs —— T-97 下载页革新契约与行为测试
 * ---------------------------------------------------------------------------
 * 覆盖四条硬约束与六大目标：
 *   1. 顶部 sticky 筛选栏：版本号搜索 + Esc 清空、频道 release/snapshot/rc/all、
 *      只看已安装、最新正式/最新预览标识、搜索重绘不丢焦点；
 *   2. 约束 ① 加载器按需探测：并发上限 ≤ 3、只探测前 12 个禁止全量扫、
 *      会话内缓存命中零重复请求、筛选变更立即取消在途剩余任务；
 *   3. 约束 ② 一键安装三阶段：下载 → 建实例 → 装加载器 → 完成态选中并跳转主页；
 *   4. 约束 ② 防半成品：下载取消调用 pauseDownload 且提示「已暂停下载、未创建实例」且零建实例；
 *      createInstance 失败提示重试；installLoader 失败保留实例并支持内联「重试安装加载器」；
 *   5. 离线态（error + localVersions）、筛选空态重置、展开按钮 aria-expanded 与焦点恢复、
 *      OptiFine 仅展示不可自动安装、中英 i18n 与零新增 backdrop/裸色守卫。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { liveLauncher, flush } = require('./helpers/live-launcher.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const CSS_OVERLAY = fs.readFileSync(path.join(ROOT, 'ui', 'css', 'visual-overlay.css'), 'utf8');

function makeVersions(count, extra) {
	const out = [];
	for (let i = 0; i < count; i++) {
		out.push({
			id: `1.21.${count - i}`,
			type: 'release',
			releaseTime: `2026-03-${String((i % 28) + 1).padStart(2, '0')}`,
			installed: i === 2,
		});
	}
	if (extra) out.push(...extra);
	return out;
}

test('T-97-1: 顶部筛选栏（搜索 + Esc 清空、频道 release/snapshot/rc/all、只看已安装、最新标识、搜索重绘保焦点）', async () => {
	const app = liveLauncher();
	const versions = [
		{ id: '1.21.5', type: 'release', releaseTime: '2026-03-25', installed: false },
		{ id: '1.21.1', type: 'release', releaseTime: '2024-08-08', installed: true },
		{ id: '1.21.6-rc1', type: 'snapshot', releaseTime: '2026-06-12', installed: false },
		{ id: '25w14a', type: 'snapshot', releaseTime: '2025-04-02', installed: false },
	];
	app.ctx.SG.api.getRemoteVersions = async () => versions.map(v => ({ ...v }));
	app.ctx.SG.api.getDownloads = async () => [];

	app.ctx.SG.downloads.reset();
	await app.go('downloads');
	await flush();

	const view = app.get('view-downloads');
	const list = view.querySelector('#versionList');
	assert.ok(view.querySelector('#dlFilterBar'), '必须渲染顶部筛选栏 #dlFilterBar');
	assert.match(list.innerHTML, /data-latest-badge="release"/, '首个正式版必须标注「最新正式」');
	assert.match(list.innerHTML, /data-installed-badge="1"/, '已安装版本必须带已安装徽记');

	// 1) 切到 RC 频道：只保留 RC/Pre，带最新预览标识
	const rcBtn = view.querySelector('[data-vfilter="rc"]');
	assert.ok(rcBtn, '必须包含 RC 频道筛选按钮');
	await app.click(rcBtn);
	await flush();
	assert.match(list.innerHTML, /1\.21\.6-rc1/);
	assert.doesNotMatch(list.innerHTML, /25w14a/);
	assert.match(list.innerHTML, /data-latest-badge="preview"/, '首个预览版必须标注「最新预览」');

	// 2) 切到 all + 搜索过滤 + 验证 #dlSearchInput DOM 节点未被重建且焦点保留 + Esc 清空
	await app.click(view.querySelector('[data-vfilter="all"]'));
	await flush();
	const search = view.querySelector('#dlSearchInput');
	app.document.activeElement = search;
	search.value = '1.21.1';
	for (const l of (search._listeners.input || [])) l.fn.call(search, { target: search });
	assert.equal(view.querySelector('#dlSearchInput'), search, '搜索重绘绝不能重建筛选栏导致丢焦点');
	assert.equal(app.document.activeElement, search, '搜索后焦点必须保留在输入框');
	assert.match(list.innerHTML, /1\.21\.1/);
	assert.doesNotMatch(list.innerHTML, /1\.21\.5/);

	// Esc 清空搜索并恢复完整列表
	let focusCalls = 0;
	search.focus = () => { focusCalls++; app.document.activeElement = search; };
	for (const l of (search._listeners.keydown || [])) {
		l.fn.call(search, { key: 'Escape', preventDefault() {}, stopPropagation() {} });
	}
	assert.equal(search.value, '', '按 Esc 必须清空搜索框');
	assert.ok(focusCalls >= 1 && app.document.activeElement === search, 'Esc 清空后焦点必须留在搜索框');
	assert.match(list.innerHTML, /1\.21\.5/);

	// 3) 只看已安装开关
	const onlyChk = view.querySelector('#dlOnlyInstalled');
	onlyChk.checked = true;
	for (const l of (onlyChk._listeners.change || [])) l.fn.call(onlyChk, { target: onlyChk });
	assert.match(list.innerHTML, /1\.21\.1/);
	assert.doesNotMatch(list.innerHTML, /1\.21\.5/);

	app.ctx.SG.downloads.leave();
});

test('T-97-2: 约束 ① 加载器按需探测（并发 ≤ 3、仅探测前 12 个、会话缓存零重复、筛选变更取消在途）', async () => {
	const app = liveLauncher();
	const versions = makeVersions(20); // 20 个正式版，必须只探测前 12 个，绝不全量扫
	let activeCount = 0;
	let maxActive = 0;
	const probed = [];
	const deferreds = [];

	app.ctx.SG.api.getRemoteVersions = async () => versions.map(v => ({ ...v }));
	app.ctx.SG.api.getDownloads = async () => [];
	app.ctx.SG.api.getLoaderAvailability = async (mc) => {
		probed.push(mc);
		activeCount++;
		if (activeCount > maxActive) maxActive = activeCount;
		return await new Promise(resolve => {
			deferreds.push(() => {
				activeCount--;
				resolve({
					minecraftVersion: mc,
					loaders: {
						fabric: { status: mc === '1.21.20' || mc === '1.21.19' ? 'available' : 'unavailable', latestBuild: '0.16.10', buildCount: 8 },
						forge: { status: 'unavailable', latestBuild: '', buildCount: 0 },
						neoforge: { status: 'unavailable', latestBuild: '', buildCount: 0 },
						quilt: { status: 'unavailable', latestBuild: '', buildCount: 0 },
						optifine: { status: 'unavailable', latestBuild: '', buildCount: 0 },
					},
				});
			});
		});
	};

	app.ctx.SG.downloads.reset();
	await app.go('downloads');
	await flush();

	const view = app.get('view-downloads');
	// 点击 Fabric 加载器筛选 → 启动并发探测（上限 3）
	const fabricBtn = view.querySelector('[data-lfilter="fabric"]');
	await app.click(fabricBtn);
	assert.equal(maxActive, 3, '加载器探测并发数必须严格 ≤ 3');
	assert.equal(probed.length, 3, '首批仅应并发启动 3 个探测');

	// 逐批放行全部前 12 个探测
	while (deferreds.length) {
		const fn = deferreds.shift();
		fn();
		await flush();
	}
	assert.equal(maxActive, 3, '全过程峰值并发不得超过 3');
	assert.equal(probed.length, 12, '20 个版本下必须严格只探测前 12 个，禁止全量扫');
	const list = view.querySelector('#versionList');
	assert.match(list.innerHTML, /1\.21\.20/);
	assert.match(list.innerHTML, /1\.21\.19/);
	assert.doesNotMatch(list.innerHTML, /1\.21\.18/);

	// 切回「全部加载器」再切回「Fabric」：命中会话缓存，零新增请求！
	const beforeCacheHit = probed.length;
	await app.click(view.querySelector('[data-lfilter="all"]'));
	await app.click(view.querySelector('[data-lfilter="fabric"]'));
	await flush();
	assert.equal(probed.length, beforeCacheHit, '同一版本已缓存时二次切换加载器筛选必须零重复探测');

	// 验证筛选变更取消在途探测：切到 all 频道并搜出全新未缓存的快照，触发 forge 探测后立刻切回 all 取消
	versions.push(...Array.from({ length: 8 }, (_, i) => ({
		id: `25w${20 + i}a`,
		type: 'snapshot',
		releaseTime: '2026-04-01',
		installed: false,
	})));
	await app.click(view.querySelector('[data-vfilter="snapshot"]'));
	await flush();
	const beforeCancelTest = probed.length;
	await app.click(view.querySelector('[data-lfilter="forge"]'));
	assert.equal(probed.length - beforeCancelTest, 3, '刚启动时仅派发 3 个在途请求');
	// 立刻切回全部加载器取消在途批次，再放行已有 3 个请求 → 不得继续派发第 4~8 个！
	await app.click(view.querySelector('[data-lfilter="all"]'));
	while (deferreds.length) {
		deferreds.shift()();
		await flush();
	}
	assert.equal(probed.length - beforeCancelTest, 3, '筛选变更后必须取消后续排队探测，绝不继续扫剩余版本');

	app.ctx.SG.downloads.leave();
});

test('T-97-3: 约束 ② 一键安装成功三阶段（下载 → 建实例 → 装加载器 → 完成态跳转主页）', async () => {
	const app = liveLauncher();
	const callOrder = [];
	let dlStatus = 'downloading';
	let dlProgress = 40;

	app.ctx.SG.api.getRemoteVersions = async () => [
		{ id: '1.21.5', type: 'release', releaseTime: '2026-03-25', installed: false },
	];
	app.ctx.SG.api.getLoaderAvailability = async (mc) => ({
		minecraftVersion: mc,
		loaders: {
			fabric: { status: 'available', latestBuild: '0.16.10', buildCount: 10 },
			forge: { status: 'unavailable', latestBuild: '', buildCount: 0 },
			neoforge: { status: 'unavailable', latestBuild: '', buildCount: 0 },
			quilt: { status: 'unavailable', latestBuild: '', buildCount: 0 },
			optifine: { status: 'available', latestBuild: 'HD_U_J3', buildCount: 2 },
		},
	});
	app.ctx.SG.api.getLoaders = async () => [{ version: '0.16.10', stable: true }];
	app.ctx.SG.api.downloadVersion = async (versionId) => {
		callOrder.push('download:' + versionId);
		return { id: 'task-97-1', versionId, status: 'downloading' };
	};
	app.ctx.SG.api.getDownloads = async () => {
		if (!callOrder.includes('download:1.21.5')) return [];
		if (dlProgress < 100) {
			dlProgress = 100;
			dlStatus = 'completed';
		}
		return [{ id: 'task-97-1', versionId: '1.21.5', name: 'Minecraft 1.21.5', status: dlStatus, progress: dlProgress }];
	};
	app.ctx.SG.api.createInstance = async (payload) => {
		callOrder.push('create:' + payload.version);
		return { id: 'inst-new-97', name: payload.name, version: payload.version };
	};
	app.ctx.SG.api.installLoader = async (instId, loaderType) => {
		callOrder.push('loader:' + instId + ':' + loaderType);
		return { ok: true };
	};

	app.ctx.SG.downloads.reset();
	await app.go('downloads');
	await flush();

	const view = app.get('view-downloads');
	const list = view.querySelector('#versionList');

	// 展开 1.21.5 卡片：OptiFine 标为仅展示清单（不作为一键安装按钮出现）
	await app.click(list.querySelector('[data-loader-check="1.21.5"]'));
	await flush();
	assert.equal(list.querySelector('[data-oneclick-loader="optifine"]'), null, 'OptiFine 仅展示清单，不得提供自动安装按钮');
	assert.match(list.innerHTML, /仅展示清单/);

	// 选中 Fabric 并点击「安装」主按钮
	await app.click(list.querySelector('[data-oneclick-loader="fabric"]'));
	await flush();
	await app.click(list.querySelector('[data-oneclick-install="1.21.5"]'));
	await new Promise(r => setTimeout(r, 120));
	await flush();

	assert.deepEqual(callOrder, ['download:1.21.5', 'create:1.21.5', 'loader:inst-new-97:fabric']);
	assert.match(list.innerHTML, /data-oneclick-stage="done"/);
	assert.ok(list.querySelector('[data-oneclick-goto="home"]'), '完成态必须提供「前往启动」跳转按钮');

	app.ctx.SG.downloads.leave();
});

test('T-97-4: 约束 ② 防半成品（取消下载零建实例 / createInstance 失败重试 / installLoader 失败保留实例可内联重试）', async () => {
	const app = liveLauncher();
	const pausedTasks = [];
	let createCalls = 0;
	let loaderCalls = 0;
	let failCreateOnce = true;
	let failLoaderOnce = true;

	app.ctx.SG.api.getRemoteVersions = async () => [
		{ id: '1.21.5', type: 'release', releaseTime: '2026-03-25', installed: false },
		{ id: '1.21.1', type: 'release', releaseTime: '2024-08-08', installed: true },
	];
	app.ctx.SG.api.getLoaderAvailability = async (mc) => ({
		minecraftVersion: mc,
		loaders: {
			fabric: { status: 'available', latestBuild: '0.16.10', buildCount: 5 },
			forge: { status: 'unavailable', latestBuild: '', buildCount: 0 },
			neoforge: { status: 'unavailable', latestBuild: '', buildCount: 0 },
			quilt: { status: 'unavailable', latestBuild: '', buildCount: 0 },
			optifine: { status: 'unavailable', latestBuild: '', buildCount: 0 },
		},
	});
	app.ctx.SG.api.getLoaders = async () => [{ version: '0.16.10', stable: true }];
	app.ctx.SG.api.downloadVersion = async (versionId) => ({ id: 'task-cancel-1', versionId, status: 'downloading' });
	app.ctx.SG.api.getDownloads = async () => [{ id: 'task-cancel-1', versionId: '1.21.5', name: 'MC 1.21.5', status: 'downloading', progress: 25 }];
	app.ctx.SG.api.pauseDownload = async (tid) => { pausedTasks.push(tid); return { ok: true, status: 'paused' }; };
	app.ctx.SG.api.createInstance = async (payload) => {
		createCalls++;
		if (failCreateOnce) {
			failCreateOnce = false;
			throw new Error('disk_full');
		}
		return { id: 'inst-kept-1', name: payload.name, version: payload.version };
	};
	app.ctx.SG.api.installLoader = async () => {
		loaderCalls++;
		if (failLoaderOnce) {
			failLoaderOnce = false;
			throw new Error('fabric_meta_502');
		}
		return { ok: true };
	};

	app.ctx.SG.downloads.reset();
	await app.go('downloads');
	await flush();

	const view = app.get('view-downloads');
	const list = view.querySelector('#versionList');

	// 1) 未安装版本 1.21.5：点安装进入下载阶段 → 点取消 → 调 pauseDownload、文案明确「已暂停下载、未创建实例」、零 createInstance
	await app.click(list.querySelector('[data-loader-check="1.21.5"]'));
	await flush();
	await app.click(list.querySelector('[data-oneclick-install="1.21.5"]'));
	await flush();
	assert.ok(list.querySelector('[data-oneclick-cancel="1.21.5"]'), '下载阶段必须提供取消按钮');
	await app.click(list.querySelector('[data-oneclick-cancel="1.21.5"]'));
	await flush();
	assert.deepEqual(pausedTasks, ['task-cancel-1'], '取消必须调用 pauseDownload 暂停在途任务');
	assert.equal(createCalls, 0, '取消下载后绝不得创建实例');
	assert.match(list.innerHTML, /已暂停下载、未创建实例/);

	// 2) 已安装版本 1.21.1 + Fabric：第一次 createInstance 失败 → 提示重试
	await app.click(list.querySelector('[data-loader-check="1.21.1"]'));
	await flush();
	await app.click(list.querySelector('[data-oneclick-loader="fabric"][data-version-target="1.21.1"]'));
	await flush();
	await app.click(list.querySelector('[data-oneclick-install="1.21.1"]'));
	await flush();
	assert.equal(createCalls, 1);
	assert.match(list.innerHTML, /data-oneclick-stage="error-create"/);
	assert.match(list.innerHTML, /disk_full/);

	// 3) 点击重试：createInstance 成功但 installLoader 失败 → 保留实例 + 内联「重试安装加载器」，不静默不自动删
	await app.click(list.querySelector('[data-oneclick-install="1.21.1"]'));
	await flush();
	assert.equal(createCalls, 2);
	assert.equal(loaderCalls, 1);
	assert.match(list.innerHTML, /data-oneclick-stage="error-loader"/);
	assert.match(list.innerHTML, /fabric_meta_502/);
	const retryLoaderBtn = list.querySelector('[data-oneclick-retry-loader="1.21.1"]');
	assert.ok(retryLoaderBtn, '加载器安装失败后必须提供内联「重试安装加载器」按钮');

	// 4) 点击「重试安装加载器」：只重试 installLoader，不重复 createInstance，最终成功进 done
	await app.click(retryLoaderBtn);
	await flush();
	assert.equal(createCalls, 2, '重试安装加载器不得重复创建实例');
	assert.equal(loaderCalls, 2);
	assert.match(list.innerHTML, /data-oneclick-stage="done"/);

	app.ctx.SG.downloads.leave();
});

test('T-97-5: 离线态（error+localVersions）、展开焦点恢复/aria-expanded、零新增 backdrop/裸色、中英 i18n', async () => {
	const app = liveLauncher();
	app.ctx.SG.api.getRemoteVersions = async () => {
		const err = new Error('network_offline');
		err.localVersions = [{ id: '1.21.1', type: 'release', releaseTime: '', installed: true }];
		throw err;
	};
	app.ctx.SG.api.getDownloads = async () => [];

	app.ctx.SG.downloads.reset();
	await app.go('downloads');
	await flush();

	const view = app.get('view-downloads');
	const list = view.querySelector('#versionList');
	assert.match(list.innerHTML, /data-error="1"/, '远端失败必须显示错误块');
	assert.match(list.innerHTML, /data-offline-banner="1"/, '带本地已安装版本时必须显示离线模式提示条');
	assert.match(list.innerHTML, /1\.21\.1/, '离线态仍应展示本地已安装版本');

	// 展开按钮维护 aria-expanded 与 aria-controls，重绘后恢复焦点
	const toggleBtn = list.querySelector('[data-loader-check="1.21.1"]');
	assert.equal(toggleBtn.getAttribute('aria-expanded'), 'false');
	assert.ok(toggleBtn.getAttribute('aria-controls'));
	let focusedRestored = false;
	app.document.activeElement = toggleBtn;
	list.contains = () => true;
	const origQuery = list.querySelector.bind(list);
	list.querySelector = (sel) => {
		const el = origQuery(sel);
		if (el && sel.includes('data-loader-check')) {
			el.focus = () => { focusedRestored = true; };
		}
		return el;
	};
	await app.click(toggleBtn);
	await flush();
	assert.equal(list.querySelector('[data-loader-check="1.21.1"]').getAttribute('aria-expanded'), 'true');
	assert.equal(focusedRestored, true, '版本列表重绘后必须把焦点还原回展开按钮');

	// CSS 契约：Downloads 区域新增样式零 #hex、零额外 backdrop-filter
	const dlCss = CSS_OVERLAY.slice(CSS_OVERLAY.indexOf('13. Downloads'), CSS_OVERLAY.indexOf('14. Settings'));
	assert.doesNotMatch(dlCss, /#[0-9a-fA-F]{3,8}\b/, 'Downloads 样式不得包含字面 #hex');
	assert.doesNotMatch(dlCss, /backdrop-filter\s*:/, 'Downloads 样式不得新增 backdrop-filter');

	// 中英 i18n 键齐全
	const keys = [
		'dl.searchPlaceholder', 'dl.rc', 'dl.onlyInstalled', 'dl.latestRelease',
		'dl.offlineBanner', 'dl.install.cta', 'dl.install.cancelled', 'dl.install.retryLoader', 'dl.install.goLaunch',
	];
	for (const k of keys) {
		app.ctx.SG.setLocale('zh');
		const zh = app.ctx.SG.t(k);
		app.ctx.SG.setLocale('en');
		const en = app.ctx.SG.t(k);
		assert.notEqual(zh, k, `中文缺失 ${k}`);
		assert.notEqual(en, k, `英文缺失 ${k}`);
		assert.notEqual(zh, en, `中英文相同 ${k}`);
	}

	app.ctx.SG.downloads.leave();
});
