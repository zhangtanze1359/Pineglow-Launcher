'use strict';
/*
 * v153-open13-poll-recovery.test.cjs —— OPEN-13 回归：
 * Mod 批量更新轮询 getBatchUpdate 自身 reject 后，状态栏报错但「全部更新」曾保持 disabled，
 * 重新检查出候选后按钮可见却点不动。修复后：poll catch 复位 disabled，重新检查出候选也复位；
 * 按钮可再次打开决策层并发起批量更新。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { liveLauncher, flush } = require('./helpers/live-launcher.cjs');

const CANDIDATE = {
	fileName: 'example-mod.jar',
	downloadUrl: 'https://example.invalid/example-mod.jar',
	sha1: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
	installedVersionNumber: '1.0.0',
	latestVersionNumber: '2.0.0',
	version: { versionNumber: '2.0.0', changelog: 'bugfix release' },
};
const plain = v => JSON.parse(JSON.stringify(v));

async function waitFor(predicate, ms = 2000) {
	const started = Date.now();
	while (Date.now() - started < ms) {
		try { if (await predicate()) return true; } catch (e) { /* retry */ }
		await new Promise(r => setTimeout(r, 10));
	}
	return false;
}

async function openModDrawer(app, instId = 'a') {
	app.ctx.SG.api.getMods = async () => ([{ fileName: 'example-mod.jar', displayName: 'Example Mod', version: '1.0.0', enabled: true, sizeText: '1 KB' }]);
	app.ctx.SG.api.listRecoveries = async () => ({ recoveries: [], retentionDays: 30 });
	app.ctx.SG.api.getModUpdates = async () => ({ candidates: [plain(CANDIDATE)], skipped: {}, checkedCount: 1 });
	await app.go('home');
	assert.ok(app.T.openInstanceMenuById(instId), '实例菜单应可打开');
	const mMods = app.get('mMods');
	assert.ok(mMods, '实例菜单应渲染 #mMods');
	await app.click(mMods);
	for (let i = 0; i < 4; i++) await flush();
	const host = app.get('modalHost');
	assert.equal(host.dataset.drawer, 'true', 'Mod 抽屉应已打开');
	assert.ok(app.get('modCheckUpdates'), 'Mod 抽屉应渲染 #modCheckUpdates');
	await app.click(app.get('modCheckUpdates'));
	assert.equal(app.get('modUpdateAll').hidden, false, '有候选时「全部更新」必须显示');
	return host;
}

test('OPEN-13-1: getBatchUpdate 自身 reject 后按钮复位；重新检查候选可点并可再次发起批量更新', async () => {
	const app = liveLauncher();
	let pollMode = 'reject';
	let pollCount = 0, startCount = 0;
	app.ctx.SG.api.startBatchUpdate = async (instId, items) => {
		startCount++;
		return { jobId: 'job-' + startCount, items: items.map(() => ({ status: 'pending' })) };
	};
	app.ctx.SG.api.getBatchUpdate = async () => {
		pollCount++;
		if (pollMode === 'reject') throw new Error('network down');
		return { state: 'ok', items: [{ status: 'applied' }], failedFile: null };
	};
	const host = await openModDrawer(app);
	const updAll = app.get('modUpdateAll');
	const status = host.querySelector('[data-updates-status]');
	const t = app.ctx.SG.t;

	assert.equal(updAll.disabled, false, '批量开始前按钮可用');
	await app.click(updAll);
	let overlay = host.querySelector('.mod-decision-overlay');
	assert.ok(overlay, '首次点「全部更新」应打开决策层');
	overlay.querySelector('[data-update-pick]').checked = true;
	await app.click(overlay.querySelector('#mudOk'));
	assert.equal(await waitFor(() => pollCount >= 1), true, '应进入轮询 getBatchUpdate');
	assert.equal(await waitFor(() => status.textContent.includes('network down')), true, '轮询失败应提示 network down');
	assert.equal(updAll.disabled, false, 'OPEN-13：轮询自身失败后「全部更新」必须复位可点');
	assert.equal(updAll.hidden, false, 'OPEN-13：轮询失败后按钮仍可见（等用户重试）');

	// 重新检查出候选 → 按钮可点
	await app.click(app.get('modCheckUpdates'));
	assert.equal(updAll.hidden, false, '重新检查出候选后按钮可见');
	assert.equal(updAll.disabled, false, '重新检查出候选后按钮可点');

	// 再次打开决策层并成功走完一轮
	pollMode = 'ok';
	await app.click(updAll);
	overlay = host.querySelector('.mod-decision-overlay');
	assert.ok(overlay, '轮询失败恢复后必须能再次打开决策层');
	overlay.querySelector('[data-update-pick]').checked = true;
	await app.click(overlay.querySelector('#mudOk'));
	assert.equal(startCount, 2, '应第二次发起 startBatchUpdate');
	assert.equal(await waitFor(() => status.textContent === t('mod.updateDone', { n: 1 })), true, '第二次批量更新应正常完成');
	assert.equal(updAll.hidden, true, '完成后隐藏按钮');
	assert.equal(updAll.disabled, false, '完成后按钮复位');
});

test('OPEN-13-2: 即使状态残留 disabled，重新检查出候选时也会复位', async () => {
	const app = liveLauncher();
	app.ctx.SG.api.startBatchUpdate = async (instId, items) => ({ jobId: 'job-x', items: items.map(() => ({ status: 'pending' })) });
	app.ctx.SG.api.getBatchUpdate = async () => { throw new Error('network down'); };
	const host = await openModDrawer(app);
	const updAll = app.get('modUpdateAll');
	updAll.disabled = true; // 模拟历史遗留的禁用状态
	await app.click(app.get('modCheckUpdates'));
	assert.equal(updAll.hidden, false, '候选显示');
	assert.equal(updAll.disabled, false, '重新检查出候选时必须清除历史 disabled');
	await app.click(updAll);
	assert.ok(host.querySelector('.mod-decision-overlay'), '可重新打开决策层');
	await app.click(host.querySelector('.mod-decision-overlay #mudCancel'));
	assert.ok(!host.querySelector('.mod-decision-overlay'), '取消后关闭决策层');
});
