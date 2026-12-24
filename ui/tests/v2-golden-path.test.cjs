'use strict';
/*
 * v2-golden-path.test.cjs —— R1 / W1-2：零实例首次启动黄金路径契约
 * ---------------------------------------------------------------------------
 * 锁定：
 *   1. 核心纯函数：默认最新正式版、三步/加载器、任务阶段与进度摘要；
 *   2. 页面只在零实例时出现（或第 3 步进行中），真实调用既有 API：
 *      createInstance → downloadVersion → installLoader（可选）→ launch；
 *   3. 固定 DOM 锚点与可访问角色（供 ui-smoke / verify-ui 真实验收）。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const core = require(path.join(ROOT, 'ui', 'v2', 'v2-workspace-core.js'));

const shellJs = read('ui/v2/v2-shell.js');
const viewsCss = read('ui/v2/v2-views.css');

test('GOLDEN-1: 三步与加载器选项完整且顺序固定', () => {
	assert.equal(core.GOLDEN_STEPS.length, 3);
	assert.deepEqual(core.GOLDEN_STEPS.map(s => s.label), ['账号', '版本', '安装并启动']);
	assert.deepEqual(core.GOLDEN_STEPS.map(s => s.id), [1, 2, 3]);
	const loaders = core.GOLDEN_LOADERS.map(l => l.value);
	for (const expected of ['Vanilla', 'Fabric', 'Forge', 'NeoForge', 'Quilt']) {
		assert.ok(loaders.includes(expected), `缺少加载器选项 ${expected}`);
	}
	assert.equal(core.goldenLoaderLabel('Fabric'), 'Fabric');
	assert.equal(core.goldenLoaderLabel('unknown'), '原版（Vanilla）');
});

test('GOLDEN-2: 默认版本取最新正式版并排除快照', () => {
	const versions = [
		{ id: '25w10a', type: 'snapshot', releaseTime: '2026-03-06' },
		{ id: '1.21.6', type: 'release', releaseTime: '2026-07-08' },
		{ id: '1.21.5', type: 'release', releaseTime: '2026-06-14' },
		{ id: '1.20.1', type: 'release', releaseTime: '2025-06-13' },
	];
	const releases = core.goldenReleaseList(versions);
	assert.deepEqual(releases.map(v => v.id), ['1.21.6', '1.21.5', '1.20.1']);
	assert.equal(core.goldenDefaultVersion(versions), '1.21.6');
	assert.deepEqual(core.goldenReleaseList([{ id: '25w10a', type: 'snapshot' }]), []);
	assert.equal(core.goldenDefaultVersion([]), '');
	assert.equal(core.goldenDefaultVersion(null), '');
	assert.deepEqual(core.goldenReleaseList(null), []);
});

test('GOLDEN-3: 新实例名称可读且版本为空时有兜底', () => {
	assert.equal(core.goldenInstanceName('1.21.6'), '我的世界 1.21.6');
	assert.equal(core.goldenInstanceName(' 1.20.1 '), '我的世界 1.20.1');
	assert.equal(core.goldenInstanceName(''), '我的世界');
	assert.equal(core.goldenInstanceName(null), '我的世界');
});

test('GOLDEN-4: 下载任务阶段与百分比归并正确', () => {
	assert.equal(core.goldenTaskPhase(null), 'waiting');
	assert.equal(core.goldenTaskPhase({ status: 'queued' }), 'active');
	assert.equal(core.goldenTaskPhase({ status: 'downloading' }), 'active');
	assert.equal(core.goldenTaskPhase({ status: 'completed' }), 'done');
	assert.equal(core.goldenTaskPhase({ status: 'failed' }), 'failed');
	assert.equal(core.goldenTaskPhase({ status: 'paused' }), 'paused');
	assert.equal(core.goldenTaskPhase({ status: 'something-new' }), 'waiting');

	assert.equal(core.goldenTaskPercent(null), 0);
	assert.equal(core.goldenTaskPercent({ progress: 42.6 }), 43);
	assert.equal(core.goldenTaskPercent({ progress: 0 }), 0);
	assert.equal(core.goldenTaskPercent({ progress: 100 }), 100);
	assert.equal(core.goldenTaskPercent({ progress: -5 }), 0);
	assert.equal(core.goldenTaskPercent({ progress: 150 }), 100);
});

test('GOLDEN-5: 进度摘要不编造缺失字段，失败带出真实原因', () => {
	assert.equal(core.goldenTaskSummary(null), '正在排队，等待下载任务…');
	assert.equal(core.goldenTaskSummary({ status: 'completed', progress: 100 }), '下载完成，正在收尾…');
	assert.match(core.goldenTaskSummary({ status: 'failed', message: '网络断开' }), /安装失败：网络断开/);

	const partial = core.goldenTaskSummary({ status: 'downloading', progress: 45 });
	assert.match(partial, /下载中 45%/);
	assert.doesNotMatch(partial, /\//, '没有总量字段时不得编造已下载/总量或速率');

	const full = core.goldenTaskSummary({ status: 'downloading', progress: 50, downloadedBytes: 1024 * 1024, totalBytes: 4 * 1024 * 1024, bytesPerSecond: 512 * 1024 });
	assert.match(full, /下载中 50%/);
	assert.match(full, / \/ /);
	assert.match(full, /\/s/);

	const paused = core.goldenTaskSummary({ status: 'paused', progress: 30 });
	assert.match(paused, /已暂停/);
});

test('GOLDEN-6: 页面接线真实、零遥测、只在需要的状态出现', () => {
	// 零实例时进入黄金路径，其它情况保持原空态 / 工作台
	assert.match(shellJs, /function goldenShowsWizard\(\)\s*\{[\s\S]*?!STATE\.instances\.length[\s\S]*?\n\t\}/);
	assert.match(shellJs, /function renderInstanceWorkspace\(stage\)\s*\{[\s\S]*?if \(goldenShowsWizard\(\)\) \{\s*renderGoldenPath\(stage\);/);

	// 真实 API 链：添加离线账号 / 读远端正式版 / 创建实例 / 下载 / 加载器 / 启动
	assert.ok(shellJs.includes('window.SG.api.addOfflineAccount(name)'));
	assert.ok(shellJs.includes("window.SG.api.getRemoteVersions({ preferRemote: true, throwOnRemoteError: true })"));
	assert.ok(shellJs.includes('window.SG.api.createInstance({ name, version })'));
	assert.ok(shellJs.includes('window.SG.api.downloadVersion(version, created.id)'));
	assert.ok(shellJs.includes('await window.SG.api.installLoader(g.instanceId, g.loaderPicked, \'\')'));
	assert.ok(shellJs.includes("sgJson('/api/instances/' + encodeURIComponent(g.instanceId) + '/prelaunch-check')"));
	assert.ok(shellJs.includes('await toggleLaunch();'));

	// 固定 DOM 锚点（供 ui-smoke / 真实验收）
	for (const id of ['v2GoldenPath', 'v2GoldenOfflineName', 'v2GoldenAddOffline', 'v2GoldenContinueAccount', 'v2GoldenVersion', 'v2GoldenLoader', 'v2GoldenStartInstall', 'v2GoldenBackAccount', 'v2GoldenProgress', 'v2GoldenProgressBar', 'v2GoldenPhaseText', 'v2GoldenRetry', 'v2GoldenLaunch', 'v2GoldenEnterWorkspace']) {
		assert.ok(shellJs.includes(`id="${id}"`) || shellJs.includes(`id="${id}"`), `缺少黄金路径锚点 #${id}`);
	}
	assert.ok(shellJs.includes('data-golden-step="${s.id}"'));
	assert.ok(shellJs.includes('aria-current="step"'));

	// 黄金路径自身不得新增遥测或常驻轮询（下载轮询用一次性 setTimeout，空闲即停）
	const goldenBlock = shellJs.slice(shellJs.indexOf('R1 / W1-2：零实例首次启动黄金路径'), shellJs.indexOf('function renderInstanceWorkspace(stage)'));
	assert.doesNotMatch(goldenBlock, /sendBeacon|gtag|analytics|telemetry/i);
	assert.equal(goldenBlock.includes('setInterval'), false, '黄金路径不得使用常驻 setInterval');
	assert.ok(goldenBlock.includes('clearTimeout(goldenPollTimer)'));

	// CSS 规则存在且沿用设计 token（无硬编码颜色）
	assert.ok(viewsCss.includes('.v2-golden{'));
	assert.ok(viewsCss.includes('.v2-golden-step.is-active{'));
	assert.ok(viewsCss.includes('.v2-golden-card{'));
	assert.ok(viewsCss.includes('.v2-golden-fields{'));
	assert.ok(viewsCss.includes('.v2-golden-progress{'));
});
