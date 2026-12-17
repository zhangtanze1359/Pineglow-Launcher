'use strict';
/*
 * v151-mod-update-decision.test.cjs —— BUG-01（P1）运行时回归：
 * Mod 批量更新「选择要更新的 Mod」决策层在 P1-6 拆分（9628236）后，清理槽位
 * modalDecisionCleanup 留在 modal-host.js 闭包内、消费方 mods-packs.js 直接赋值会抛
 * ReferenceError → 取消 / Esc / 遮罩 / 确认全部失灵、弹层卡死。
 * 本文件真实走 实例菜单 → openModManager → #modCheckUpdates → #modUpdateAll 的点击路径
 * （不是源码字符串断言），覆盖：打开不抛异常、取消/Esc/遮罩关闭并归还焦点、
 * 不勾选/勾选确认、closeModal 同步清理。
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

async function waitFor(predicate, ms = 1500) {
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

test('BUG-01-1: 点「全部更新」不抛异常，决策层挂载且取消/确认处理器已绑定', async () => {
	const app = liveLauncher();
	const host = await openModDrawer(app);
	assert.equal(typeof app.ctx.SG.modalHub.setDecisionCleanup, 'function', 'modalHub 必须暴露 setDecisionCleanup');
	assert.equal(typeof app.ctx.SG.modalHub.clearDecisionCleanup, 'function', 'modalHub 必须暴露 clearDecisionCleanup');
	let thrown = null;
	try { await app.click(app.get('modUpdateAll')); } catch (e) { thrown = e; }
	assert.equal(thrown, null, `点击「全部更新」不得抛异常（实际：${thrown && thrown.message}）`);
	const overlay = host.querySelector('.mod-decision-overlay');
	assert.ok(overlay, '决策层 overlay 应叠在 #modalHost 内');
	const cancel = overlay.querySelector('#mudCancel');
	const ok = overlay.querySelector('#mudOk');
	assert.ok(cancel && ok, '决策层应渲染取消/更新选中项按钮');
	assert.equal(typeof cancel.onclick, 'function', '#mudCancel.onclick 必须是函数');
	assert.equal(typeof ok.onclick, 'function', '#mudOk.onclick 必须是函数');
	assert.equal(overlay.querySelectorAll('[data-update-pick]').length, 1, '决策层应渲染 1 个候选勾选框');
	assert.equal(host.dataset.drawer, 'true', '决策层不得替换已打开的 Mod 抽屉');
	assert.ok(host.querySelector('#modCheckUpdates'), '抽屉内容仍在 DOM 中');
	assert.equal(host.classList.contains('show'), true, '抽屉保持可见');
	await app.click(cancel);
	assert.ok(!host.querySelector('.mod-decision-overlay'), '取消后决策层应移除');
	assert.ok(host.querySelector('#modCheckUpdates'), '取消只关决策层，不关抽屉');
});

test('BUG-01-2: 取消 / Esc / 遮罩都只关闭决策层并归还焦点，抽屉保持打开且不发起批量更新', async () => {
	const app = liveLauncher();
	const host = await openModDrawer(app);
	const updAll = app.get('modUpdateAll');
	let active = updAll;
	Object.defineProperty(app.document, 'activeElement', { get: () => active, configurable: true });
	updAll.focus = () => { updAll._focused = true; };
	let startCalls = 0;
	app.ctx.SG.api.startBatchUpdate = async () => { startCalls++; return { jobId: 'never', items: [] }; };

	for (const how of ['cancel', 'escape', 'scrim']) {
		updAll._focused = false;
		active = updAll;
		await app.click(updAll);
		const overlay = host.querySelector('.mod-decision-overlay');
		assert.ok(overlay, `${how}: 决策层应已打开`);
		if (how === 'cancel') await app.click(overlay.querySelector('#mudCancel'));
		else if (how === 'escape') app.document.dispatchEvent('keydown', { key: 'Escape', preventDefault() {}, stopPropagation() {} });
		else await app.click(overlay);
		await flush();
		assert.ok(!host.querySelector('.mod-decision-overlay'), `${how}: 决策层应被移除`);
		assert.equal(host.classList.contains('show'), true, `${how}: Mod 抽屉必须仍在`);
		assert.equal(host.dataset.drawer, 'true', `${how}: 抽屉标记不变`);
		assert.ok(host.querySelector('#modCheckUpdates'), `${how}: 抽屉内容保留`);
		assert.equal(updAll._focused, true, `${how}: 焦点应回到触发元素 #modUpdateAll`);
		assert.equal(startCalls, 0, `${how}: 未确认不得调用 startBatchUpdate`);
	}
});

test('BUG-01-3: 取消勾选确认 → 不调用 startBatchUpdate 并提示未选择；勾选确认 → 只提交勾选项并走轮询', async () => {
	const app = liveLauncher();
	const startCalls = [];
	const snapshots = [];
	app.ctx.SG.api.startBatchUpdate = async (instId, items) => { startCalls.push({ instId, items }); return { jobId: 'job-1', items: items.map(() => ({ status: 'pending' })) }; };
	app.ctx.SG.api.getBatchUpdate = async (instId, jobId) => { snapshots.push({ instId, jobId }); return { state: 'ok', items: [{ status: 'applied' }], failedFile: null }; };
	app.ctx.SG.api.cancelBatchUpdate = async () => ({ ok: true });
	app.ctx.SG.api.undoBatchUpdate = async () => ({ undoed: [], conflicts: [] });
	const host = await openModDrawer(app);
	const updAll = app.get('modUpdateAll');
	const status = host.querySelector('[data-updates-status]');
	const undo = app.get('modUndoUpdates');
	const t = app.ctx.SG.t;
	assert.ok(status && undo, '抽屉应渲染状态栏与撤销按钮');

	// —— 取消勾选唯一候选 → 不调用 startBatchUpdate，走 mod.updateNoneSelected 提示
	await app.click(updAll);
	let overlay = host.querySelector('.mod-decision-overlay');
	assert.ok(overlay, '第一次确认：决策层应打开');
	let checkbox = overlay.querySelector('[data-update-pick]');
	assert.ok(checkbox, '决策层应渲染候选勾选框');
	// VM DOM 桩只解析属性，不模拟 checked 属性与 attribute 的双向联动；这里显式模拟用户取消勾选。
	checkbox.checked = false;
	await app.click(overlay.querySelector('#mudOk'));
	await flush();
	assert.ok(!host.querySelector('.mod-decision-overlay'), '确认后决策层应关闭');
	assert.equal(startCalls.length, 0, '未勾选任何项时不得调用 startBatchUpdate');
	assert.equal(status.textContent, t('mod.updateNoneSelected'), '应提示未选择任何项');
	assert.equal(undo.hidden, true, '未启动任务不得显示撤销');

	// —— 重新打开决策层，勾选唯一候选 → 只提交勾选项，随后状态栏/撤销按轮询快照更新
	await app.click(updAll);
	overlay = host.querySelector('.mod-decision-overlay');
	assert.ok(overlay, '第二次确认：决策层应重新打开');
	checkbox = overlay.querySelector('[data-update-pick]');
	checkbox.checked = true;
	await app.click(overlay.querySelector('#mudOk'));
	assert.equal(await waitFor(() => startCalls.length === 1 && snapshots.length >= 1), true, '确认应调用 startBatchUpdate 并轮询 getBatchUpdate');
	assert.ok(!host.querySelector('.mod-decision-overlay'), '确认后决策层关闭');
	assert.equal(startCalls[0].instId, 'a', '批量更新必须绑定当前实例');
	assert.deepEqual(plain(startCalls[0].items), [{ fileName: CANDIDATE.fileName, downloadUrl: CANDIDATE.downloadUrl, expectedSha1: CANDIDATE.sha1, version: CANDIDATE.version }], 'picks 只含勾选的候选（fileName/downloadUrl/expectedSha1/version）');
	assert.deepEqual(plain(snapshots[0]), { instId: 'a', jobId: 'job-1' }, '应轮询刚创建的任务');
	assert.equal(await waitFor(() => status.textContent === t('mod.updateDone', { n: 1 })), true, '状态栏应显示更新完成');
	assert.equal(undo.hidden, false, '有 applied 项时应显示撤销');
	assert.equal(updAll.hidden, true, '完成后隐藏「全部更新」');
});

test('BUG-01-4: 决策层打开时 closeModal() / 点抽屉关闭按钮同步回收 overlay，不残留', async () => {
	const app = liveLauncher();
	let startCalls = 0;
	app.ctx.SG.api.startBatchUpdate = async () => { startCalls++; return { jobId: 'never', items: [] }; };

	const host = await openModDrawer(app);
	await app.click(app.get('modUpdateAll'));
	assert.ok(host.querySelector('.mod-decision-overlay'), '决策层应打开');
	app.T.closeModal();
	await flush();
	assert.ok(!host.querySelector('.mod-decision-overlay'), 'closeModal 必须触发决策层清理，overlay 不得残留');
	assert.equal(host.classList.contains('show'), false, '抽屉已关闭');

	// 再次打开抽屉与决策层；点抽屉自带关闭按钮 #mCancel（onclick = closeModal）同样清理
	const host2 = await openModDrawer(app);
	await app.click(app.get('modUpdateAll'));
	assert.ok(host2.querySelector('.mod-decision-overlay'), '决策层应再次打开');
	await app.click(app.get('mCancel'));
	await flush();
	assert.ok(!host2.querySelector('.mod-decision-overlay'), '点抽屉关闭按钮同样必须清理 overlay，不得残留');
	assert.equal(host2.classList.contains('show'), false, '抽屉已关闭');
	assert.equal(startCalls, 0, '关闭不得发起批量更新');
});

test('BUG-05-1: 批量更新进行中「全部更新」disabled 防重复；完成后复位，重新检查出候选后按钮可点并能再次打开决策层', async () => {
	const app = liveLauncher();
	let releaseStart, releaseSnap;
	let startCount = 0, snapCount = 0;
	const startGate = new Promise(r => { releaseStart = r; });
	const snapGate = new Promise(r => { releaseSnap = r; });
	app.ctx.SG.api.startBatchUpdate = async (instId, items) => { startCount++; await startGate; return { jobId: 'job-ok', items: items.map(() => ({ status: 'pending' })) }; };
	app.ctx.SG.api.getBatchUpdate = async () => { snapCount++; await snapGate; return { state: 'ok', items: [{ status: 'applied' }], failedFile: null }; };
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
	assert.equal(startCount, 1, '确认后发起 startBatchUpdate');
	assert.equal(updAll.disabled, true, '批量更新进行中（startBatchUpdate 未返回）「全部更新」必须 disabled 防重复');
	releaseStart();
	assert.equal(await waitFor(() => snapCount === 1), true, 'startBatchUpdate 成功后应开始轮询 getBatchUpdate');
	assert.equal(updAll.disabled, true, '轮询进行中（终态未到）仍必须 disabled');
	releaseSnap();
	assert.equal(await waitFor(() => status.textContent === t('mod.updateDone', { n: 1 })), true, '应进入完成态');
	assert.equal(updAll.hidden, true, '完成后隐藏按钮');
	assert.equal(updAll.disabled, false, '完成后必须复位 disabled（BUG-05）');
	assert.equal(app.get('modUndoUpdates').hidden, false, '有 applied 项应显示撤销');

	// 再检查更新：仍有候选 → 按钮重新出现且可点
	await app.click(app.get('modCheckUpdates'));
	assert.equal(updAll.hidden, false, '重新检查出候选后按钮可见');
	assert.equal(updAll.disabled, false, '重新检查出候选后按钮必须可点（BUG-05 核心断言）');
	assert.equal(updAll.textContent, t('mod.updateAll', { n: 1 }));
	await app.click(updAll);
	overlay = host.querySelector('.mod-decision-overlay');
	assert.ok(overlay, '完成一轮后再点「全部更新」必须能再次打开决策层');
	assert.equal(typeof overlay.querySelector('#mudOk').onclick, 'function', '重新打开的决策层确认按钮可用');
	await app.click(overlay.querySelector('#mudCancel'));
	assert.ok(!host.querySelector('.mod-decision-overlay'), '取消后决策层关闭');
});

test('BUG-05-2: 已取消 / partial / 启动失败（catch）终态都复位「全部更新」，可重新检查并再次打开决策层', async () => {
	const app = liveLauncher();
	let mode = 'cancelled';
	const starts = [];
	app.ctx.SG.api.startBatchUpdate = async (instId, items) => {
		starts.push(mode);
		if (mode === 'fail') throw new Error('backend exploded');
		return { jobId: 'job-' + mode, items: items.map(() => ({ status: 'pending' })) };
	};
	app.ctx.SG.api.getBatchUpdate = async () => {
		if (mode === 'cancelled') return { state: 'cancelled', items: [{ status: 'applied' }, { status: 'cancelled' }] };
		return { state: 'partial', failedFile: 'broken.jar', items: [{ status: 'applied' }, { status: 'failed' }] };
	};
	const host = await openModDrawer(app);
	const updAll = app.get('modUpdateAll');
	const status = host.querySelector('[data-updates-status]');
	const t = app.ctx.SG.t;
	const confirmChecked = async () => {
		const overlay = host.querySelector('.mod-decision-overlay');
		assert.ok(overlay, '应能打开决策层');
		overlay.querySelector('[data-update-pick]').checked = true;
		await app.click(overlay.querySelector('#mudOk'));
	};

	// —— 已取消（cancelling → cancelled）：终态复位 disabled，已应用项仍可撤销
	await app.click(updAll);
	await confirmChecked();
	assert.equal(await waitFor(() => status.textContent === t('mod.updateCancelled', { n: 1 })), true, 'cancelled 终态应更新状态栏');
	assert.equal(updAll.disabled, false, 'cancelled 终态后必须复位 disabled');
	assert.equal(updAll.hidden, true, 'cancelled 终态后隐藏按钮');
	assert.equal(app.get('modUndoUpdates').hidden, false, 'cancelled 时已应用项仍可撤销');

	// —— partial：再检查出候选 → 按钮可见可点 → 再次提交 → partial 终态复位
	mode = 'partial';
	await app.click(app.get('modCheckUpdates'));
	assert.equal(updAll.hidden, false, 'cancelled 后再检查按钮可见');
	assert.equal(updAll.disabled, false, 'cancelled 后再检查按钮可点');
	await app.click(updAll);
	await confirmChecked();
	assert.equal(await waitFor(() => status.textContent === t('mod.updatePartial', { file: 'broken.jar' })), true, 'partial 终态应显示失败文件');
	assert.equal(updAll.disabled, false, 'partial 终态后必须复位 disabled');
	assert.equal(updAll.hidden, true, 'partial 终态后隐藏按钮');
	assert.equal(app.get('modUndoUpdates').hidden, false, 'partial 时已应用项仍可撤销');

	// —— startBatchUpdate 抛错（catch 路径）：复位 disabled 且按钮保持可见可重试
	mode = 'fail';
	await app.click(app.get('modCheckUpdates'));
	assert.equal(updAll.hidden, false, 'partial 后再检查按钮可见');
	assert.equal(updAll.disabled, false, 'partial 后再检查按钮可点');
	await app.click(updAll);
	await confirmChecked();
	assert.equal(await waitFor(() => status.textContent === t('mod.updateStartFailed') + 'backend exploded'), true, 'startBatchUpdate 失败应提示原因');
	assert.equal(updAll.disabled, false, '启动失败后必须保持可重试（disabled=false）');
	assert.equal(updAll.hidden, false, '启动失败后按钮仍可见以便重试');
	assert.equal(starts.join(','), 'cancelled,partial,fail', '三次提交都应真正调用 startBatchUpdate');
	// 失败后可再次点击并打开决策层（按钮确实可重试）
	await app.click(updAll);
	assert.ok(host.querySelector('.mod-decision-overlay'), '启动失败后再次点击能打开决策层');
});
