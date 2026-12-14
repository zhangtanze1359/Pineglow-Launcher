'use strict';
/*
 * dynamic-island.test.cjs —— T-77 灵动岛状态胶囊行为与契约测试
 * ---------------------------------------------------------------------------
 * 覆盖 docs/design/ui-premium-glass-v1.4.md §4 全部核心约束：
 *   1. 收起/展开/悬停展开/移出 1.2s 收起/点击钉住/点空白处与 Esc 收起
 *   2. 五场景接线与展开动作（下载/启动运行+极简/更新/备份恢复/一般提示）
 *   3. 优先级仲裁与排队（error > download > game > backup > update > notice）
 *   4. 无事件 3s 自动淡出 & 新事件唤醒
 *   5. 设置→外观「显示状态胶囊」开关：关闭后彻底移除 DOM 并停 tick，重开恢复
 *   6. 统一 1s tick：visibilitychange 隐藏时暂停、可见时恢复并推进游戏时长
 *   7. 样式与架构契约：glass-elevated、backdrop-filter ≤ 6、reduced-motion、零裸 svg、零字面 hex、i18n 双语
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const UI_DIR = path.join(ROOT, 'ui');
const { liveLauncher, flush } = require('./helpers/live-launcher.cjs');

/* ---------------- 轻量可操控时钟 + DOM 夹具 ---------------- */
function makeFakeClock(startMs = 10000) {
	let now = startMs;
	let nextId = 1;
	const intervals = new Map();
	const timeouts = new Map();
	return {
		now: () => now,
		setInterval(fn, ms) {
			const id = nextId++;
			intervals.set(id, { fn, ms, nextAt: now + ms });
			return id;
		},
		clearInterval(id) { intervals.delete(id); },
		setTimeout(fn, ms) {
			const id = nextId++;
			timeouts.set(id, { fn, at: now + ms });
			return id;
		},
		clearTimeout(id) { timeouts.delete(id); },
		activeIntervals: () => intervals.size,
		activeTimeouts: () => timeouts.size,
		advance(deltaMs) {
			const target = now + deltaMs;
			while (now < target) {
				let nextAt = target;
				for (const it of intervals.values()) if (it.nextAt < nextAt) nextAt = it.nextAt;
				for (const t of timeouts.values()) if (t.at < nextAt) nextAt = t.at;
				now = nextAt;
				for (const [id, t] of [...timeouts.entries()]) {
					if (t.at <= now) {
						timeouts.delete(id);
						t.fn();
					}
				}
				for (const [id, it] of [...intervals.entries()]) {
					if (!intervals.has(id)) continue;
					if (it.nextAt <= now) {
						it.nextAt += it.ms;
						it.fn();
					}
				}
			}
		},
	};
}

function makeIslandEnv(opts = {}) {
	const store = new Map(Object.entries(opts.storage || {}));
	const fakeClock = makeFakeClock(opts.startMs || 10000);
	const fixture = fs.readFileSync(path.join(ROOT, 'ui/tests/current-version-errors.test.cjs'), 'utf8');
	const domSrc = fixture.slice(fixture.indexOf('function makeDomStub()'), fixture.indexOf('function loadLauncher(handlers)'));

	const ctx = {
		SG: {},
		console,
		setTimeout: fakeClock.setTimeout,
		clearTimeout: fakeClock.clearTimeout,
		setInterval: fakeClock.setInterval,
		clearInterval: fakeClock.clearInterval,
		localStorage: {
			getItem: k => (store.has(k) ? store.get(k) : null),
			setItem: (k, v) => { store.set(k, String(v)); },
			removeItem: k => { store.delete(k); },
		},
		navigator: { language: opts.lang || 'zh-CN' },
	};
	ctx.window = ctx;
	vm.createContext(ctx);
	vm.runInContext(domSrc, ctx);
	const { document } = ctx.makeDomStub();
	document.hidden = !!opts.hidden;
	const docListeners = new Map();
	document.addEventListener = (type, fn) => {
		if (!docListeners.has(type)) docListeners.set(type, new Set());
		docListeners.get(type).add(fn);
	};
	document.removeEventListener = (type, fn) => {
		if (docListeners.has(type)) docListeners.get(type).delete(fn);
	};
	document.dispatch = (type, evt = {}) => {
		for (const fn of [...(docListeners.get(type) || [])]) fn(evt);
	};
	const origCreate = document.createElement.bind(document);
	document.createElement = (tag) => {
		const el = origCreate(tag);
		el.contains = (node) => {
			let cur = node;
			while (cur) { if (cur === el) return true; cur = cur.parent; }
			return false;
		};
		return el;
	};
	ctx.document = document;

	for (const rel of ['js/i18n.js', 'js/icons.js', 'js/dynamic-island.js']) {
		vm.runInContext(fs.readFileSync(path.join(UI_DIR, rel), 'utf8'), ctx);
	}
	ctx.SG.island.__configure({ clock: fakeClock });

	const calls = [];
	ctx.SG.island.__wire({
		goTo: (nav) => calls.push(['goTo', nav]),
		pauseAllDownloads: async (tasks) => calls.push(['pauseAll', tasks.map(x => x.id)]),
		stopGame: async (id) => calls.push(['stopGame', id]),
		openLogs: (id) => calls.push(['openLogs', id]),
		openFolder: async (id) => calls.push(['openFolder', id]),
		openUpdate: (u) => calls.push(['openUpdate', u && u.latestVersion]),
		cancelBackup: async (b) => calls.push(['cancelBackup', b && b.currentFile]),
	});

	function emit(el, type, evt = {}) {
		if (!el) throw new Error('emit target missing');
		const e = { target: el, currentTarget: el, preventDefault() {}, stopPropagation() {}, ...evt };
		for (const entry of (el._listeners && el._listeners[type]) || []) {
			entry.fn.call(el, e);
		}
	}

	return { ctx, document, island: ctx.SG.island, clock: fakeClock, store, calls, emit, docListeners };
}

/* ==================== 1. 收起 / 展开 / 悬停 / 钉住 / 空白收起 ==================== */

test('T-77-1: 鼠标移入展开、移出 1.2s 收起；点击钉住、再点空白处或 Esc 收起', () => {
	const { document, island, clock, emit } = makeIslandEnv();
	island.mount();
	island.notify({ id: 'hint-1', title: '测试提示', detail: '详细内容' });

	const host = document.getElementById('pgIslandHost');
	const el = host.querySelector('.pg-island');
	assert.equal(el.getAttribute('data-expanded'), 'false', '默认应处于收起态');

	// 鼠标移入展开
	emit(el, 'mouseenter');
	assert.equal(island.isExpanded(), true);
	assert.equal(el.getAttribute('data-expanded'), 'true');
	assert.equal(host.querySelector('.pg-island-panel').hidden, false);

	// 移出后 1100ms 仍展开，满 1200ms 自动收起
	emit(el, 'mouseleave');
	clock.advance(1100);
	assert.equal(island.isExpanded(), true, '移出未满 1.2s 不应提前收起');
	clock.advance(100);
	assert.equal(island.isExpanded(), false, '移出满 1.2s 后应自动收起');

	// 点击胶囊触发器钉住展开，移出不会自动收起
	const pill = host.querySelector('.pg-island-pill');
	emit(host, 'click', { target: pill });
	assert.equal(island.isPinned(), true);
	assert.equal(island.isExpanded(), true);
	emit(el, 'mouseleave');
	clock.advance(2000);
	assert.equal(island.isExpanded(), true, '钉住后移出鼠标不得自动收起');

	// 点击页面空白处收起并取消钉住
	const blank = document.createElement('div');
	document.body.appendChild(blank);
	document.dispatch('click', { target: blank });
	assert.equal(island.isPinned(), false);
	assert.equal(island.isExpanded(), false);

	// 再次钉住后按 Escape 收起
	emit(host, 'click', { target: pill });
	assert.equal(island.isPinned(), true);
	document.dispatch('keydown', { key: 'Escape' });
	assert.equal(island.isPinned(), false);
	assert.equal(island.isExpanded(), false);

	island.unmount();
});

/* ==================== 2. 优先级仲裁与排队 ==================== */

test('T-77-2: 优先级 error > download > game > backup > update > notice，只显 1 条其余排队递补', () => {
	const { document, island } = makeIslandEnv();
	island.mount();

	island.notify({ id: 'n1', kind: 'notice', title: '普通提示', ttlMs: 0 });
	island.setUpdateState({ latestVersion: '1.2.0', notes: '更新说明' });
	island.setBackupState({ mode: 'backup', done: 3, total: 10, currentFile: 'level.dat' });
	island.setGameState({ phase: 'running', instanceId: 'inst-1', instanceName: 'Fabulously', pid: 4321, memoryMb: 4096 });
	island.setDownloadTasks([{ id: 'dl-1', name: '1.21.1.jar', status: 'downloading', progress: 42 }]);
	island.notify({ id: 'e1', kind: 'error', title: '启动失败', ttlMs: 0 });

	const host = document.getElementById('pgIslandHost');
	const el = host.querySelector('.pg-island');

	assert.equal(island.getQueue().length, 6);
	assert.equal(island.getActiveItem().kind, 'error');
	assert.equal(el.getAttribute('data-kind'), 'error');
	assert.match(host.querySelector('.pg-island-pill').innerHTML, /\+5/, '排队数应显示 +5');

	// 依次清除高优先级，验证严格按优先级顺序递补
	island.dismiss('e1');
	assert.equal(island.getActiveItem().kind, 'download');
	assert.equal(el.getAttribute('data-kind'), 'download');

	island.setDownloadTasks([]);
	assert.equal(island.getActiveItem().kind, 'game');
	assert.equal(el.getAttribute('data-kind'), 'game');

	island.setGameState(null);
	assert.equal(island.getActiveItem().kind, 'backup');
	assert.equal(el.getAttribute('data-kind'), 'backup');

	island.setBackupState(null);
	assert.equal(island.getActiveItem().kind, 'update');
	assert.equal(el.getAttribute('data-kind'), 'update');

	island.setUpdateState(null);
	assert.equal(island.getActiveItem().kind, 'notice');
	assert.equal(el.getAttribute('data-kind'), 'notice');

	island.unmount();
});

/* ==================== 3. 五场景接线与展开动作 ==================== */

test('T-77-3: 五场景（下载/游戏运行+极简/更新/备份/一般提示）渲染与交互动作', async () => {
	const { document, island, clock, calls, emit } = makeIslandEnv();
	island.mount();
	const host = document.getElementById('pgIslandHost');
	const el = host.querySelector('.pg-island');

	// 场景 1：下载进行中（进度环 + 条数/百分比 → 任务列表 + 全部暂停 + 打开下载页）
	island.setDownloadTasks([
		{ id: 'd1', name: 'Minecraft 1.21.1', status: 'downloading', progress: 60, speedBytes: 2.5 * 1024 * 1024, etaSeconds: 18 },
		{ id: 'd2', name: 'Sodium 0.6', status: 'downloading', progress: 24, speedBytes: 512 * 1024, etaSeconds: 30 },
	]);
	assert.match(host.querySelector('.pg-island-pill').innerHTML, /pg-island-ring/);
	assert.match(host.querySelector('.pg-island-pill').innerHTML, /--island-progress:42%/);
	assert.match(host.querySelector('.pg-island-pill').innerHTML, /2 项下载 42%/);
	island.expand(true);
	const pauseBtn = host.querySelector('[data-island-action="pause-all"]');
	const openDlBtn = host.querySelector('[data-island-action="open-downloads"]');
	assert.ok(pauseBtn && openDlBtn);
	emit(host, 'click', { target: pauseBtn });
	await flush();
	emit(host, 'click', { target: openDlBtn });
	assert.deepEqual(calls.slice(0, 2), [['pauseAll', ['d1', 'd2']], ['goTo', 'downloads']]);
	island.setDownloadTasks([]);

	// 场景 2：启动中 → 运行中（v2 收起：22px 圆形图标+呼吸点+游戏中|MM:SS|内存，展开：双行头+3段ie-cell+日志/目录/结束进程）
	island.setGameState({ phase: 'launching', instanceId: 'i1', instanceName: 'FO Pack', subtitle: '1.21.1 · Fabric', memoryMb: 1843 });
	assert.equal(el.getAttribute('data-minimal'), 'false');
	assert.match(host.querySelector('.pg-island-pill').innerHTML, /启动中…/);

	island.setGameState({ phase: 'running', instanceId: 'i1', instanceName: 'FO Pack', subtitle: '1.21.1 · Fabric', pid: 9527, memoryMb: 1843, fps: 144, startedAt: clock.now() });
	assert.equal(el.getAttribute('data-minimal'), 'true', '游戏运行时收起态必须自动降为极简');
	const runPillHtml = host.querySelector('.pg-island-pill').innerHTML;
	assert.match(runPillHtml, /pg-island-ico-circle/, 'v2 左侧必须含 22px 圆形图标');
	assert.match(runPillHtml, /pg-island-sep/, 'v2 必须含渐变竖分隔线');
	assert.match(runPillHtml, /游戏中[\s\S]*00:00[\s\S]*1\.8G/);
	clock.advance(65000);
	assert.match(host.querySelector('.pg-island-pill').innerHTML, /01:05/, '1s tick 应准确推进运行时长');

	island.expand(true);
	assert.equal(el.getAttribute('data-minimal'), 'false', '展开后显示完整面板');
	const panelHtml = host.querySelector('.pg-island-panel').innerHTML;
	assert.match(panelHtml, /pg-island-ie-head/, 'v2 展开态必须含双行头部');
	assert.match(panelHtml, /pg-island-ie-chip/, 'v2 头部右侧必须含状态 chip');
	assert.equal((panelHtml.match(/pg-island-ie-cell/g) || []).length, 3, 'v2 展开态必须含三段 ie-cell（时长/内存/FPS）');
	assert.match(panelHtml, /FO Pack/);
	assert.match(panelHtml, /9527/);
	assert.match(panelHtml, /1\.8 G/);
	assert.match(panelHtml, /144/);
	emit(host, 'click', { target: host.querySelector('[data-island-action="open-logs"]') });
	emit(host, 'click', { target: host.querySelector('[data-island-action="open-folder"]') });
	await flush();
	emit(host, 'click', { target: host.querySelector('[data-island-action="stop-game"]') });
	await flush();
	assert.deepEqual(calls.slice(2, 5), [['openLogs', 'i1'], ['openFolder', 'i1'], ['stopGame', 'i1']]);
	island.setGameState(null);

	// 场景 3：更新可用（小圆点 + 有新版本 → 版本号/摘要 + 去更新）
	island.setUpdateState({ latestVersion: '1.2.0', notes: '新增灵动岛状态胶囊与玻璃材质' });
	assert.match(host.querySelector('.pg-island-pill').innerHTML, /is-update/);
	assert.match(host.querySelector('.pg-island-pill').innerHTML, /有新版本/);
	island.expand(true);
	assert.match(host.querySelector('.pg-island-panel').innerHTML, /1\.2\.0/);
	emit(host, 'click', { target: host.querySelector('[data-island-action="open-update"]') });
	assert.deepEqual(calls[5], ['openUpdate', '1.2.0']);
	island.setUpdateState(null);

	// 场景 4：备份/恢复进行中（进度条 + n/m → 当前文件/剩余 + 取消）
	island.setBackupState({ mode: 'backup', done: 3, total: 10, currentFile: 'region/r.0.0.mca', cancelable: true });
	assert.match(host.querySelector('.pg-island-pill').innerHTML, /pg-island-bar/);
	assert.match(host.querySelector('.pg-island-pill').innerHTML, /备份 3\/10/);
	island.expand(true);
	assert.match(host.querySelector('.pg-island-panel').innerHTML, /region\/r\.0\.0\.mca/);
	assert.match(host.querySelector('.pg-island-panel').innerHTML, /剩余 7 项/);
	emit(host, 'click', { target: host.querySelector('[data-island-action="cancel-backup"]') });
	await flush();
	assert.deepEqual(calls[6], ['cancelBackup', 'region/r.0.0.mca']);
	island.setBackupState(null);

	// 场景 5：一般提示（图标 + 一行 → 详情 + 跳转）
	island.notify({ id: 'n-go', title: '存档恢复完成', detail: '已将 Survival 世界恢复到原位置', route: 'worlds', actionLabel: '查看存档', ttlMs: 0 });
	assert.match(host.querySelector('.pg-island-pill').innerHTML, /存档恢复完成/);
	island.expand(true);
	assert.match(host.querySelector('.pg-island-panel').innerHTML, /已将 Survival 世界恢复到原位置/);
	emit(host, 'click', { target: host.querySelector('[data-island-action="notice-action"]') });
	assert.deepEqual(calls[7], ['goTo', 'worlds']);

	island.unmount();
});

/* ==================== 4. 无事件 3s 自动淡出 ==================== */

test('T-77-4: 冷启无事件直接隐藏不显占位文案；新事件到达唤醒，结束后收为极简圆点并 3s 自动淡出', () => {
	const { document, island, clock } = makeIslandEnv();
	island.mount();
	const el = document.getElementById('pgIslandHost').querySelector('.pg-island');

	// 冷启无事件：直接隐藏（faded），且不得出现「状态空闲」占位文案
	assert.equal(island.isFaded(), true, '冷启无事件时必须直接隐藏待命');
	assert.equal(el.getAttribute('data-state'), 'faded');
	assert.equal(el.getAttribute('aria-hidden'), 'true');
	assert.doesNotMatch(el.innerHTML, /状态空闲|Idle/, '无事件时不得渲染占位文案');

	// 新事件到达立即唤醒
	island.notify({ id: 'wake-1', title: '新事件唤醒', ttlMs: 2000 });
	assert.equal(island.isFaded(), false);
	assert.equal(el.getAttribute('data-state'), 'active');

	// 通知过期（2s）后收为极简圆点（无占位文字），未满 3s 不提前淡出，满 3s 自动淡出
	clock.advance(2000);
	assert.equal(island.getActiveItem(), null);
	assert.equal(island.isFaded(), false);
	assert.doesNotMatch(el.innerHTML, /状态空闲|Idle/, '空闲缓冲期只能收为极简圆点，不得显示占位文字');
	clock.advance(2000);
	assert.equal(island.isFaded(), false, '未满 3s 不应提前淡出');
	clock.advance(1000);
	assert.equal(island.isFaded(), true, '无事件满 3s 后必须淡出');
	assert.equal(el.getAttribute('data-state'), 'faded');
	assert.equal(el.getAttribute('aria-hidden'), 'true');

	island.unmount();
});

/* ==================== 5. 页面隐藏暂停与恢复 1s tick ==================== */

test('T-77-5: 统一 1s tick 在页面隐藏时暂停，切回可见后恢复并推进状态', () => {
	const { document, island, clock } = makeIslandEnv();
	island.mount();
	assert.equal(island.isTickRunning(), true);
	assert.equal(clock.activeIntervals(), 1, '全组件只允许 1 个统一 1s 定时器');

	island.setGameState({ phase: 'running', instanceId: 'i1', instanceName: 'Demo', pid: 100, startedAt: clock.now() });

	// 页面隐藏 → 立即暂停 tick，释放 interval
	document.hidden = true;
	document.dispatch('visibilitychange');
	assert.equal(island.isTickRunning(), false);
	assert.equal(island.isTickPaused(), true);
	assert.equal(clock.activeIntervals(), 0, '页面隐藏时必须暂停 1s tick');

	// 经过 10s，页面切回可见 → 立即恢复 tick 并补刷最新时长
	clock.advance(10000);
	document.hidden = false;
	document.dispatch('visibilitychange');
	assert.equal(island.isTickRunning(), true);
	assert.equal(island.isTickPaused(), false);
	assert.equal(clock.activeIntervals(), 1);
	assert.match(document.getElementById('pgIslandHost').querySelector('.pg-island-pill').innerHTML, /00:10/);

	island.unmount();
});

/* ==================== 6. 关闭开关移除 DOM + 清 tick（含设置页端到端） ==================== */

test('T-77-6: 关闭开关移除 DOM 并清空 tick 与监听，重开恢复；设置→外观开关联动生效', async () => {
	const { document, island, clock, store, docListeners } = makeIslandEnv();
	island.mount();
	assert.ok(document.getElementById('pgIslandHost'));
	assert.equal(island.isEnabled(), true);
	assert.equal(clock.activeIntervals(), 1);

	// 关闭：DOM 完全移除、tick 清零、document 监听器清空、持久化写入 '0'
	island.setEnabled(false);
	assert.equal(document.getElementById('pgIslandHost'), null, '关闭后必须完全移除 DOM');
	assert.equal(island.isTickRunning(), false);
	assert.equal(clock.activeIntervals(), 0, '关闭后必须清除 1s tick');
	assert.equal((docListeners.get('visibilitychange') || new Set()).size, 0);
	assert.equal(store.get('pineglow.island.enabled'), '0');

	// 重新开启：恢复 DOM 与 tick
	island.setEnabled(true);
	assert.ok(document.getElementById('pgIslandHost'));
	assert.equal(island.isTickRunning(), true);
	assert.equal(clock.activeIntervals(), 1);
	assert.equal(store.get('pineglow.island.enabled'), '1');
	island.unmount();

	// 在完整 liveLauncher 设置页里验证「显示状态胶囊」开关端到端联动
	const app = liveLauncher();
	app.ctx.SG.island.mount();
	await app.go('settings');
	const appearance = app.get('set-appearance');
	assert.ok(appearance, '设置页必须渲染 set-appearance 分区');
	const toggle = app.get('toggleDynamicIsland');
	assert.ok(toggle, '外观分区必须包含 #toggleDynamicIsland 开关');
	assert.equal(toggle.getAttribute('aria-checked'), 'true', '默认必须为开启');
	assert.ok(app.get('pgIslandHost'), '默认开启时灵动岛 DOM 必须已挂载');

	await app.click(toggle);
	assert.equal(toggle.getAttribute('aria-checked'), 'false');
	assert.equal(app.get('pgIslandHost'), null, '点击关闭后灵动岛 DOM 必须立即移除');
	assert.equal(app.ctx.SG.island.isTickRunning(), false, '点击关闭后必须停止 tick');

	await app.click(toggle);
	assert.equal(toggle.getAttribute('aria-checked'), 'true');
	assert.ok(app.get('pgIslandHost'), '再次开启后灵动岛 DOM 必须重新挂载');
	app.ctx.SG.island.unmount();
});

/* ==================== 7. 样式、动效、零裸 SVG 与双语 i18n 契约 ==================== */

test('T-77-7: 样式走 glass-elevated、backdrop-filter ≤ 6、reduced-motion 全关、零裸 <svg>、中英 i18n 完整', () => {
	const islandJs = fs.readFileSync(path.join(UI_DIR, 'js/dynamic-island.js'), 'utf8');
	assert.doesNotMatch(islandJs, /<svg\b/i, 'dynamic-island.js 禁止出现裸 <svg>');

	const css = fs.readFileSync(path.join(UI_DIR, 'css/visual-overlay.css'), 'utf8');
	const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
	const bfProps = (noComments.match(/(?<![-\w])backdrop-filter\s*:/g) || []).length;
	assert.ok(bfProps <= 6, `backdrop-filter 出现 ${bfProps} 次（含 @supports），必须 ≤ 6`);
	assert.match(css, /\.pg-island\s*\{[\s\S]*?var\(--glass-elevated-blur\)|\.dl-pill,[\s\S]*?\.pg-island\s*\{[\s\S]*?var\(--glass-elevated-blur\)/, '灵动岛必须使用 glass-elevated 档位');
	assert.match(css, /@supports not \(backdrop-filter: blur\(1px\)\)[\s\S]*?\.pg-island/, '灵动岛必须包含不透明纯色回退');
	assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.pg-island/, 'prefers-reduced-motion 必须显式关闭灵动岛动效');

	const tail = css.slice(css.indexOf('T-77 Dynamic Island'));
	assert.ok(tail.length > 0);
	assert.doesNotMatch(tail, /#[0-9a-fA-F]{3,8}\b/, 'T-77 新增样式不得出现任何字面 #hex 色值');
	assert.match(tail, /height:\s*36px;/, 'v2 收起胶囊高度必须为 36px');
	assert.match(tail, /width:\s*384px;/, 'v2 展开面板宽度必须为 384px');
	assert.match(tail, /border-radius:\s*var\(--r-island\);/, 'v2 展开面板圆角必须走 --r-island (22px)');
	assert.match(tail, /conic-gradient\(/, 'v2 下载进度环必须使用 conic-gradient');

	// 中英 i18n 全键检查
	const { ctx } = makeIslandEnv();
	const keys = [
		'set.islandName', 'set.islandDesc',
		'island.ariaLabel', 'island.dlTitle', 'island.dlPauseAll', 'island.dlOpen',
		'island.gameLaunching', 'island.gameRunning', 'island.gameStop', 'island.gameLogs',
		'island.updateBadge', 'island.updateTitle', 'island.updateGo',
		'island.backupTitle', 'island.restoreTitle', 'island.backupCancel',
		'island.noticeOpen', 'island.dismiss', 'island.errorTitle',
	];
	for (const k of keys) {
		ctx.SG.setLocale('zh');
		const zh = ctx.SG.t(k);
		ctx.SG.setLocale('en');
		const en = ctx.SG.t(k);
		assert.notEqual(zh, k, '中文缺少键: ' + k);
		assert.notEqual(en, k, '英文缺少键: ' + k);
		assert.notEqual(zh, en, '中英文案不应相同: ' + k);
	}
});
