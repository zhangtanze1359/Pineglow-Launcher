'use strict';
/*
 * v151-select-instance-persist.test.cjs —— BUG-04 / IA-05（P2，core+ui）UI 侧回归：
 * 选中的实例要跨刷新持久化：真实切换路径（SG.selectInstance / 实例卡 / 侧栏 / 首页下拉）
 * 在本地切换后异步调用现有 SG.api.updateConfig({ selectedInstanceId }) 写回 /api/config；
 * 不阻塞当前会话切换；失败只 toast、不回滚本地；同值/在途不重复请求，不自触发循环。
 * 后端（fixer-core）负责 POST /api/config 校验实例存在并落盘；本文件用 liveLauncher 的
 * fetch 桩模拟「/api/config 更新 raw.config → /api/state 回读」这一现有契约。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { liveLauncher, flush } = require('./helpers/live-launcher.cjs');

const plain = v => JSON.parse(JSON.stringify(v));
const configPosts = (app) => app.calls.filter(c => c.path === '/api/config' && c.method === 'POST');

async function waitFor(predicate, ms = 1500) {
	const started = Date.now();
	while (Date.now() - started < ms) {
		try { if (await predicate()) return true; } catch (e) { /* retry */ }
		await new Promise(r => setTimeout(r, 10));
	}
	return false;
}

test('BUG-04-1: SG.selectInstance(id) 立即切换本地，并异步把 selectedInstanceId 写回 /api/config；新上下文 re-init 仍选中', async () => {
	const app = liveLauncher();
	await app.go('home');
	assert.equal(app.T.getSelectedInstanceId(), 'b', '初始默认选中后端 config.selectedInstanceId=b');
	await app.ctx.SG.selectInstance('a');
	assert.equal(app.T.getSelectedInstanceId(), 'a', '本地选择立即生效');
	assert.equal(app.T.getCurrentView(), 'installations', '切回实例工作台');
	assert.equal(await waitFor(() => configPosts(app).some(c => c.body && c.body.selectedInstanceId === 'a')), true, '应向现有 /api/config 写入 { selectedInstanceId: "a" }');
	assert.deepEqual(plain(configPosts(app)).map(c => c.body), [{ selectedInstanceId: 'a' }], '一次切换只发一次 POST /api/config');
	assert.equal(await waitFor(() => app.raw.config.selectedInstanceId === 'a'), true, '持久化后服务端（mock 存储）记住选择 a');
	await flush();

	// 模拟重启/刷新：新上下文只从 /api/state 回读已持久化的配置
	const persisted = plain(app.raw);
	const restarted = liveLauncher({ respond: (p) => (p === '/api/state' ? persisted : undefined) });
	await restarted.go('home');
	assert.equal(restarted.T.getSelectedInstanceId(), 'a', '新上下文 re-init 后仍选中 a');
	assert.match(restarted.get('view-installations').innerHTML, /Instance A/, '首屏工作台应反映持久化后的选中实例');
});

test('BUG-04-2: 持久化在途/挂起时不阻塞本地切换与首屏渲染；完成或失败都不会触发起循环请求', async () => {
	const app = liveLauncher();
	await app.go('home');
	let release;
	const gate = new Promise(r => { release = r; });
	let posts = 0;
	const origUpdate = app.ctx.SG.api.updateConfig;
	app.ctx.SG.api.updateConfig = (patch) => { posts++; return gate.then(() => origUpdate.call(app.ctx.SG.api, patch)); };
	const t0 = Date.now();
	await app.ctx.SG.selectInstance('a'); // 不得等待挂起的持久化
	assert.equal(app.T.getSelectedInstanceId(), 'a', '本地选择已生效，不等待持久化');
	assert.equal(app.T.getCurrentView(), 'installations');
	assert.ok(Date.now() - t0 < 500, 'SG.selectInstance 不得被网络阻塞');
	assert.equal(posts, 1, '持久化请求已发起且在途');
	assert.equal(app.raw.config.selectedInstanceId, 'b', '请求未完成前服务端仍是旧值（证明本地切换不等它）');
	release();
	assert.equal(await waitFor(() => app.raw.config.selectedInstanceId === 'a'), true, '放行后持久化完成');
	await flush(); await flush();
	assert.equal(posts, 1, '持久化完成不会再次发起请求/循环');
	assert.equal(app.T.getSelectedInstanceId(), 'a', '完成后本地选择仍为 a');
});

test('BUG-04-3: 同值不重复 POST；在途期间的连续切换合并到最新目标，串行落盘不被旧响应覆盖', async () => {
	const app = liveLauncher();
	await app.go('home');
	let releaseA;
	const gateA = new Promise(r => { releaseA = r; });
	const origUpdate = app.ctx.SG.api.updateConfig;
	const sent = [];
	app.ctx.SG.api.updateConfig = async (patch) => {
		sent.push(patch.selectedInstanceId);
		if (patch.selectedInstanceId === 'a') await gateA;
		return origUpdate.call(app.ctx.SG.api, patch);
	};
	await app.ctx.SG.selectInstance('a');
	await flush();
	assert.deepEqual(sent, ['a'], 'a 的持久化在途');
	assert.equal(app.raw.config.selectedInstanceId, 'b', 'a 尚未落盘');
	// 在 a 在途期间快速切到 b 又切回 a：中间目标 b 被最新目标 a 覆盖（latest-wins），不额外发请求
	await app.ctx.SG.selectInstance('b');
	await app.ctx.SG.selectInstance('a');
	await flush();
	assert.equal(app.T.getSelectedInstanceId(), 'a', '本地最终选择 a');
	assert.deepEqual(sent, ['a'], '在途期间不得并发/重复发请求');
	releaseA();
	assert.equal(await waitFor(() => app.raw.config.selectedInstanceId === 'a' && app.T.getState().config.selectedInstanceId === 'a'), true, '最新目标 a 最终落盘并同步到 STATE.config');
	await flush(); await new Promise(r => setTimeout(r, 30));
	assert.deepEqual(sent, ['a'], '合并后不再补发旧目标 b，也不重复发 a');

	// 再次选择已持久化的同一实例：不发请求
	await app.ctx.SG.selectInstance('a');
	await flush();
	assert.deepEqual(sent, ['a'], '重复选择已持久化的同一实例不得再 POST');

	// 切到不同实例 b：正常写一次；成功响应后不会回写旧值或触发循环
	await app.ctx.SG.selectInstance('b');
	assert.equal(await waitFor(() => sent.length === 2 && app.raw.config.selectedInstanceId === 'b'), true, '切到不同实例应写入 b');
	assert.deepEqual(sent, ['a', 'b']);
	await flush(); await flush();
	assert.equal(app.T.getSelectedInstanceId(), 'b');
	assert.equal(app.T.getState().config.selectedInstanceId, 'b');
	assert.equal(app.raw.config.selectedInstanceId, 'b');
	assert.deepEqual(sent, ['a', 'b'], '持久化成功不会触发循环请求');
});

test('BUG-04-4: 后端 400（非法/不存在实例）只 toast 提示，不回滚本地切换；重试与后端恢复后仍能落盘', async () => {
	const app = liveLauncher();
	await app.go('home');
	const origFetch = app.ctx.fetch;
	let rejectWith400 = true;
	const failedPosts = [];
	app.ctx.fetch = async (url, init = {}) => {
		if (rejectWith400 && String(url).startsWith('/api/config') && (init.method || '') === 'POST') {
			failedPosts.push(JSON.parse(init.body));
			return { ok: false, status: 400, json: async () => ({ error: 'invalid_selected_instance', message: '选中的实例不存在' }) };
		}
		return origFetch(url, init);
	};
	await app.ctx.SG.selectInstance('a');
	assert.equal(app.T.getSelectedInstanceId(), 'a', '持久化失败不得回滚本地选择');
	assert.equal(app.T.getCurrentView(), 'installations', '页面仍停留在工作台，可继续使用');
	const toastEl = app.get('toast');
	assert.equal(await waitFor(() => /invalid_selected_instance/.test(toastEl.textContent || '')), true, '失败必须 toast 提示原因');
	assert.equal(toastEl.textContent, `${app.ctx.SG.t('inst.selectPersistFailed')}invalid_selected_instance (/api/config)`, 'toast 沿用「动作失败：原因」口径');
	assert.equal(failedPosts.length, 1, '应对 /api/config 发出一次带 selectedInstanceId 的 POST');
	assert.deepEqual(plain(failedPosts[0]), { selectedInstanceId: 'a' });
	assert.equal(app.raw.config.selectedInstanceId, 'b', '被拒绝后服务端旧值保持不变');
	assert.equal(app.T.getSelectedInstanceId(), 'a', '等待失败返回后本地选择仍是 a');

	// 失败后不卡死在途状态：再次选择 a 会重试持久化（仍 400 → 再次提示一次）
	await app.ctx.SG.selectInstance('a');
	assert.equal(await waitFor(() => failedPosts.length === 2), true, '失败后再次切换必须重试 POST，不得被去重卡死');
	assert.equal(app.T.getSelectedInstanceId(), 'a');

	// 后端恢复（合法值 200）：重新选择 a 能成功落盘；之后切 b 也成功
	rejectWith400 = false;
	await app.ctx.SG.selectInstance('a');
	assert.equal(await waitFor(() => app.raw.config.selectedInstanceId === 'a'), true, '后端恢复后持久化成功');
	assert.equal(app.T.getSelectedInstanceId(), 'a');
	await app.ctx.SG.selectInstance('b');
	assert.equal(await waitFor(() => app.raw.config.selectedInstanceId === 'b'), true, '恢复后继续切换也能落盘');
	assert.equal(app.T.getSelectedInstanceId(), 'b');
});

test('BUG-04-5: 实例卡点击与侧栏点击同样触发持久化（实际切换路径）', async () => {
	const app = liveLauncher();
	await app.go('installations');
	await flush();
	const view = app.get('view-installations');
	const cardA = [...view.querySelectorAll('.inst-card')].find(c => c.dataset.inst === 'a');
	assert.ok(cardA, '工作台应渲染实例卡 A');
	await app.click(cardA);
	await flush();
	assert.equal(app.T.getSelectedInstanceId(), 'a', '点击实例卡切换选中');
	assert.equal(await waitFor(() => app.raw.config.selectedInstanceId === 'a'), true, '点击实例卡必须持久化 selectedInstanceId=a');
	assert.deepEqual(plain(configPosts(app)).map(c => c.body), [{ selectedInstanceId: 'a' }], '点击实例卡只发一次 POST /api/config');

	// 侧栏实例列表点击：走 SG.selectInstance 同一入口
	const list = app.document.createElement('div'); list.id = 'sidebarInstList'; app.document.body.appendChild(list);
	const count = app.document.createElement('span'); count.id = 'sidebarInstCount'; app.document.body.appendChild(count);
	app.ctx.SG.sidebarInstances.setInstances(app.T.getState().instances);
	const rowB = list.querySelector('[data-inst-id="b"]');
	assert.ok(rowB, '侧栏应渲染实例 b');
	await app.click(rowB);
	await flush();
	assert.equal(app.T.getSelectedInstanceId(), 'b', '点击侧栏实例切换选中');
	assert.equal(await waitFor(() => app.raw.config.selectedInstanceId === 'b'), true, '点击侧栏必须持久化 selectedInstanceId=b');
	assert.deepEqual(plain(configPosts(app)).map(c => c.body), [{ selectedInstanceId: 'a' }, { selectedInstanceId: 'b' }], '侧栏切换只追加一次 POST /api/config');
});

test('BUG-04-6: 其它切换入口统一走同一持久化（下拉 / 下载队列 / 游玩统计接线守卫）', () => {
	const launcher = fs.readFileSync(path.join(__dirname, '..', 'js', 'launcher.js'), 'utf8');
	assert.ok(/SG\.selectInstance = async function \(id\) \{\s*if \(!id\) return;\s*selectedInstanceId = id;\s*persistSelectedInstance\(id\);/.test(launcher), 'SG.selectInstance 本地赋值后必须调用 persistSelectedInstance');
	assert.ok(launcher.includes("if (selEl) selEl.addEventListener('change', async () => { await SG.selectInstance(selEl.value); });"), '首页下拉 #pfVersionSelect 必须走 SG.selectInstance');
	assert.ok(/selectedInstanceId = id;\s*persistSelectedInstance\(id\);\s*await refreshInstanceSurfaces\(\);/.test(launcher), '实例卡点击必须持久化');
	assert.ok(/selectInstance: id => \{ if \(id\) \{ selectedInstanceId = id; persistSelectedInstance\(id\); invalidate\('home'\); invalidate\('installations'\); syncSidebarInstances\(\); \} \},/.test(launcher), '下载队列的选中实例接线（downloads selectInstance）必须持久化且保持不跳页语义');
	assert.ok(/selectInstance: async id => \{ if \(id\) await SG\.selectInstance\(id\); \},/.test(launcher), '游玩统计「前往实例」接线必须复用 SG.selectInstance');
});
