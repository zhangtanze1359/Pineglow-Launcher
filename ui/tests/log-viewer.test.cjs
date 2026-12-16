'use strict';
/* T-29 只读日志查看器前端测试：
 *   1. api.js / api-mock.js 契约（GET /api/logs/tail 参数拼接、不传自定义路径、openLogDirectory 向后兼容）；
 *   2. log-viewer.js 纯函数（状态分类、级别着色、HTML/XSS 转义、空/超大/不存在/无匹配/失败态）；
 *   3. log-viewer.js 抽屉交互（切源、改行数/级别/关键字、刷新、超大尾部 opt-in、清除筛选、并发乱序防覆盖、打开目录）；
 *   4. settings.js / launcher.js / i18n.js 入口与中英双语接线检查。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const API_MOCK_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'api-mock.js'), 'utf8');
const API_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'api.js'), 'utf8');
const I18N_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'i18n.js'), 'utf8');
const LOG_VIEWER_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'log-viewer.js'), 'utf8');
const SETTINGS_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'settings.js'), 'utf8');
const LAUNCHER_JS = ['modal-host.js','diagnostics.js','mods-packs.js','views-launch.js','launcher.js'].map(f => fs.readFileSync(path.join(ROOT, 'ui', 'js', f), 'utf8')).join('\n');

function loadApi(fetchHandler, mode) {
	const calls = [];
	const ctx = {
		SG: { apiMode: mode || 'live', apiToken: 'tok-test' },
		location: { protocol: mode === 'mock' ? 'file:' : 'http:' },
		URLSearchParams,
		console,
		setTimeout,
		clearTimeout,
		Promise,
		document: {
			documentElement: { getAttribute() { return ''; }, setAttribute() {} },
			querySelector() { return null; },
		},
		navigator: { language: 'zh-CN' },
		localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
		fetch(url, init) {
			calls.push({ url: String(url), init: init || {} });
			if (fetchHandler) return fetchHandler(String(url), init || {});
			return Promise.resolve({
				ok: true,
				status: 200,
				json: () => Promise.resolve({ ok: true, exists: true, status: 'ok', entries: [] }),
			});
		},
	};
	ctx.window = ctx;
	vm.createContext(ctx);
	vm.runInContext(I18N_JS, ctx, { filename: 'i18n.js' });
	vm.runInContext(API_MOCK_JS, ctx, { filename: 'api-mock.js' });
	vm.runInContext(API_JS, ctx, { filename: 'api.js' });
	return { api: ctx.SG.api, calls, ctx };
}

function makeFakeElement(id) {
	const attrs = {};
	const el = {
		id: id || '',
		value: '',
		innerHTML: '',
		textContent: '',
		disabled: false,
		hidden: false,
		isConnected: true,
		scrollHeight: 320,
		scrollTop: 0,
		dataset: {},
		onclick: null,
		onchange: null,
		oninput: null,
		onkeydown: null,
		setAttribute(k, v) { attrs[k] = String(v); },
		getAttribute(k) { return attrs[k] !== undefined ? attrs[k] : null; },
		querySelectorAll() { return []; },
		closest(sel) {
			if (sel === '[data-log-level]' && attrs['data-log-level']) return el;
			return null;
		},
	};
	return el;
}

function makeDrawerContext(apiOverrides, instances) {
	const elements = new Map();
	const levelButtons = ['ALL', 'INFO', 'WARN', 'ERROR'].map(lv => {
		const b = makeFakeElement('lvl-' + lv);
		b.setAttribute('data-log-level', lv);
		b.dataset.logLevel = lv;
		b.setAttribute('aria-pressed', lv === 'ALL' ? 'true' : 'false');
		return b;
	});
	const getEl = sel => {
		const id = sel.startsWith('#') ? sel.slice(1) : sel;
		if (!elements.has(id)) {
			const el = makeFakeElement(id);
			if (id === 'logViewerLevels') {
				el.querySelectorAll = () => levelButtons;
			}
			elements.set(id, el);
		}
		return elements.get(id);
	};

	const host = {
		dataset: {},
		html: '',
		querySelector: getEl,
	};
	const toasts = [];
	const closed = { count: 0 };

	const ctx = {
		console,
		setTimeout,
		clearTimeout,
		setInterval,
		clearInterval,
		Date,
		Promise,
		document: {
			documentElement: { getAttribute() { return ''; }, setAttribute() {} },
			querySelector: () => null,
		},
		navigator: { language: 'zh-CN' },
		localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
		SG: {
			api: Object.assign({
				getLogTail: async () => ({
					ok: true,
					source: 'game',
					fileName: 'latest.log',
					exists: true,
					status: 'ok',
					sizeBytes: 128,
					readBytes: 128,
					maxReadBytes: 524288,
					oversizedLimitBytes: 10485760,
					truncated: false,
					oversized: false,
					totalScannedLines: 2,
					matchedLines: 2,
					returnedLines: 2,
					entries: [
						{ level: 'INFO', text: '[12:00:00] [main/INFO]: Ready' },
						{ level: 'ERROR', text: '[12:00:01] [main/ERROR]: <script>bad()</script>' },
					],
				}),
				openLogDirectory: async () => ({ ok: true, path: 'D:/logs' }),
			}, apiOverrides || {}),
		},
	};
	ctx.window = ctx;
	vm.createContext(ctx);
	vm.runInContext(I18N_JS, ctx, { filename: 'i18n.js' });
	vm.runInContext(LOG_VIEWER_JS, ctx, { filename: 'log-viewer.js' });

	ctx.SG.logViewer.__wire({
		openModal(html) { host.html = html; return host; },
		closeModal() { closed.count++; },
		toast(msg) { toasts.push(msg); },
		getState: () => ({ instances: instances || [{ id: 'inst-1', name: '主生存服' }, { id: 'inst-2', name: '模组服' }] }),
		getSelectedInstanceId: () => 'inst-1',
		uiIcon: name => '<svg data-ico="' + name + '"></svg>',
	});

	return { ctx, host, elements, levelButtons, toasts, closed };
}

/* ==================== 1. API 契约 ==================== */

test('T-29 api: getLogTail 拼出 /api/logs/tail 查询参数，绝不发自定义路径参数', async () => {
	const { api, calls } = loadApi();
	await api.getLogTail({ source: 'game', instanceId: 'inst-1', lines: 500, level: 'ERROR', q: 'sodium', path: 'C:/evil' });

	assert.equal(calls.length, 1);
	const u = new URL('http://127.0.0.1' + calls[0].url);
	assert.equal(u.pathname, '/api/logs/tail');
	assert.equal(u.searchParams.get('source'), 'game');
	assert.equal(u.searchParams.get('instanceId'), 'inst-1');
	assert.equal(u.searchParams.get('lines'), '500');
	assert.equal(u.searchParams.get('level'), 'ERROR');
	assert.equal(u.searchParams.get('q'), 'sodium');
	assert.equal(u.searchParams.get('path'), null, '不得透传自定义 path');
	assert.equal(u.searchParams.get('file'), null, '不得透传自定义 file');
});

test('T-29 api: includeOversizedTail=true 时显式附加查询标记；openLogDirectory 兼容无参与带来源', async () => {
	const { api, calls } = loadApi();
	await api.getLogTail({ source: 'launcher', lines: 200, includeOversizedTail: true });
	assert.match(calls[0].url, /includeOversizedTail=1/);

	await api.openLogDirectory();
	assert.equal(calls[1].url, '/api/logs/open');
	assert.equal(calls[1].init.body, '{}');

	await api.openLogDirectory({ source: 'game', instanceId: 'inst-2' });
	assert.equal(calls[2].url, '/api/logs/open');
	assert.deepEqual(JSON.parse(calls[2].init.body), { source: 'game', instanceId: 'inst-2' });
});

test('T-29 mock: getLogTail 支持级别与关键字筛选', async () => {
	const { api } = loadApi(null, 'mock');
	const res = await api.getLogTail({ source: 'game', level: 'ERROR', q: 'mock' });
	assert.equal(res.ok, true);
	assert.equal(res.exists, true);
	assert.equal(res.entries.length, 1);
	assert.equal(res.entries[0].level, 'ERROR');
});

/* ==================== 2. 纯函数与安全转义 ==================== */

test('T-29 core: classifyViewState 精确区分 missing / empty / oversized / no-match / lines', () => {
	const { ctx } = makeDrawerContext();
	const core = ctx.SG.logViewer.core;

	assert.equal(core.classifyViewState({ exists: false, status: 'missing', entries: [] }), 'missing');
	assert.equal(core.classifyViewState({ exists: true, status: 'empty', entries: [] }), 'empty');
	assert.equal(core.classifyViewState({ exists: true, status: 'oversized', oversized: true, entries: [] }), 'oversized');
	assert.equal(core.classifyViewState({ exists: true, status: 'ok', level: 'ERROR', query: '', entries: [] }), 'no-match');
	assert.equal(core.classifyViewState({ exists: true, status: 'ok', entries: [{ level: 'INFO', text: 'hi' }] }), 'lines');
	assert.equal(core.classifyViewState({ exists: true, status: 'oversized', entries: [{ level: 'ERROR', text: 'tail' }] }), 'lines');
});

test('T-29 core: renderEntriesHtml 转义日志正文中的 HTML，并给级别挂着色类', () => {
	const { ctx } = makeDrawerContext();
	const core = ctx.SG.logViewer.core;
	const html = core.renderEntriesHtml([
		{ level: 'INFO', text: 'normal line' },
		{ level: 'WARN', text: 'warn line' },
		{ level: 'ERROR', text: '<img src=x onerror=alert(1)>' },
	]);
	assert.match(html, /class="log-line is-info"/);
	assert.match(html, /class="log-line is-warn"/);
	assert.match(html, /class="log-line is-error"/);
	assert.doesNotMatch(html, /<img\b/i, '日志文本中的 HTML 标签必须被转义');
	assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
});

test('T-29 core: renderEmptyState 为缺失/空/超大/无匹配/失败提供明确文案与操作按钮', () => {
	const { ctx } = makeDrawerContext();
	const core = ctx.SG.logViewer.core;

	const missingHtml = core.renderEmptyState('missing', { source: 'game' });
	assert.match(missingHtml, /data-log-state="missing"/);
	assert.match(missingHtml, /logViewerEmptyOpenDir/);

	const emptyHtml = core.renderEmptyState('empty', { source: 'launcher' });
	assert.match(emptyHtml, /data-log-state="empty"/);

	const overHtml = core.renderEmptyState('oversized', { sizeBytes: 15 * 1024 * 1024, oversizedLimitBytes: 10 * 1024 * 1024 });
	assert.match(overHtml, /data-log-state="oversized"/);
	assert.match(overHtml, /15\.00 MB/);
	assert.match(overHtml, /logViewerForceTail/);
	assert.match(overHtml, /logViewerEmptyOpenDir/);

	const noMatchHtml = core.renderEmptyState('no-match', {});
	assert.match(noMatchHtml, /data-log-state="no-match"/);
	assert.match(noMatchHtml, /logViewerClearFilters/);

	const errHtml = core.renderEmptyState('error', null, '权限拒绝');
	assert.match(errHtml, /data-log-state="error"/);
	assert.ok(errHtml.includes('权限拒绝'));
	assert.match(errHtml, /logViewerRetry/);
});

/* ==================== 3. 抽屉交互 ==================== */

test('T-29 drawer: 过滤控件、切源、打开目录与超大尾部 opt-in 全部联通后端接口', async () => {
	const tailCalls = [];
	const openCalls = [];
	const { ctx, host, levelButtons } = makeDrawerContext({
		async getLogTail(opts) {
			tailCalls.push({ ...opts });
			if (opts.source === 'launcher' && !opts.includeOversizedTail) {
				return {
					ok: true, source: 'launcher', fileName: 'launcher.log', exists: true,
					status: 'oversized', oversized: true, truncated: true,
					sizeBytes: 12 * 1024 * 1024, oversizedLimitBytes: 10 * 1024 * 1024,
					entries: [],
				};
			}
			return {
				ok: true, source: opts.source, fileName: opts.source === 'game' ? 'latest.log' : 'launcher.log',
				exists: true, status: opts.includeOversizedTail ? 'oversized' : 'ok',
				truncated: !!opts.includeOversizedTail, oversized: !!opts.includeOversizedTail,
				sizeBytes: 1024, readBytes: 512, totalScannedLines: 10, matchedLines: 1, returnedLines: 1,
				entries: [{ level: 'ERROR', text: 'boom <tag>' }],
			};
		},
		async openLogDirectory(opts) {
			openCalls.push({ ...opts });
			return { ok: true, path: 'D:/logs' };
		},
	});

	const handle = ctx.SG.logViewer.open({ source: 'game', instanceId: 'inst-2' });
	await new Promise(r => setImmediate(r));

	assert.equal(host.dataset.drawer, 'true');
	assert.equal(host.dataset.logViewer, 'true');
	assert.equal(tailCalls[0].source, 'game');
	assert.equal(tailCalls[0].instanceId, 'inst-2');
	assert.match(host.querySelector('#logViewerOutput').innerHTML, /&lt;tag&gt;/);

	// 改行数为 1000
	host.querySelector('#logViewerLines').value = '1000';
	host.querySelector('#logViewerLines').onchange();
	await new Promise(r => setImmediate(r));
	assert.equal(tailCalls[1].lines, 1000);

	// 切级别为 ERROR
	host.querySelector('#logViewerLevels').onclick({ target: levelButtons[3] });
	await new Promise(r => setImmediate(r));
	assert.equal(tailCalls[2].level, 'ERROR');

	// 输入关键字并回车
	host.querySelector('#logViewerQuery').value = 'OutOfMemory';
	host.querySelector('#logViewerQuery').onkeydown({ key: 'Enter' });
	await new Promise(r => setImmediate(r));
	assert.equal(tailCalls[3].q, 'OutOfMemory');

	// 点击打开日志目录：应透传当前 game + inst-2
	host.querySelector('#logViewerOpenDir').onclick();
	await new Promise(r => setImmediate(r));
	assert.deepEqual(openCalls[0], { source: 'game', instanceId: 'inst-2' });

	// 切到启动器日志 → 命中超大空态 → 点击「仅查看尾部片段」
	host.querySelector('#logSourceLauncher').onclick();
	await new Promise(r => setImmediate(r));
	assert.match(host.querySelector('#logViewerOutput').innerHTML, /data-log-state="oversized"/);

	host.querySelector('#logViewerForceTail').onclick();
	await new Promise(r => setImmediate(r));
	assert.equal(tailCalls[tailCalls.length - 1].includeOversizedTail, true);
	assert.match(host.querySelector('#logViewerOutput').innerHTML, /data-log-state="lines"/);
	assert.match(host.querySelector('#logViewerNoticeWrap').innerHTML, /log-notice/);

	handle.dispose();
});

test('T-29 drawer: 迟到响应不得覆盖更新的筛选结果', async () => {
	let resolveSlow;
	let callIndex = 0;
	const { ctx, host } = makeDrawerContext({
		getLogTail(opts) {
			callIndex++;
			if (callIndex === 1) {
				return new Promise(r => { resolveSlow = r; });
			}
			return Promise.resolve({
				ok: true, source: opts.source, fileName: 'latest.log', exists: true, status: 'ok',
				entries: [{ level: 'INFO', text: 'FRESH_SECOND_RESULT' }],
			});
		},
	});

	const handle = ctx.SG.logViewer.open({ source: 'game', instanceId: 'inst-1' });
	// 立刻触发第二次刷新（先返回）
	host.querySelector('#logViewerRefresh').onclick();
	await new Promise(r => setImmediate(r));
	assert.ok(host.querySelector('#logViewerOutput').innerHTML.includes('FRESH_SECOND_RESULT'));

	// 第一次慢请求后返回：不得覆盖
	resolveSlow({
		ok: true, source: 'game', fileName: 'latest.log', exists: true, status: 'ok',
		entries: [{ level: 'ERROR', text: 'STALE_FIRST_RESULT' }],
	});
	await new Promise(r => setImmediate(r));
	assert.ok(host.querySelector('#logViewerOutput').innerHTML.includes('FRESH_SECOND_RESULT'));
	assert.ok(!host.querySelector('#logViewerOutput').innerHTML.includes('STALE_FIRST_RESULT'));

	handle.dispose();
});

/* ==================== 4. 入口接线与双语键完整性 ==================== */

test('T-29 wiring: 设置页、启动菜单、实例菜单、崩溃弹窗与命令面板均接入查看器且保留打开目录', () => {
	assert.match(SETTINGS_JS, /id="btnViewLogs"/, '设置页必须有查看日志按钮');
	assert.match(SETTINGS_JS, /id="btnOpenLogs"/, '设置页必须保留打开日志目录按钮');
	assert.match(SETTINGS_JS, /D\.openLogViewer/, '设置页查看日志必须调用注入的 openLogViewer');

	assert.match(LAUNCHER_JS, /SG\.logViewer\.__wire\(/, 'launcher 必须注入 SG.logViewer 依赖');
	assert.match(LAUNCHER_JS, /function openLogViewer\(/, 'launcher 必须提供 openLogViewer 入口');
	assert.match(LAUNCHER_JS, /menuId: 'mLogs'/, '实例菜单应提供查看日志入口（动作注册表）');
	assert.match(LAUNCHER_JS, /getElementById\('lmLogs'\)\.onclick[\s\S]{0,120}openLogViewer\(/, '启动菜单 lmLogs 应打开日志查看器');
	assert.match(LAUNCHER_JS, /getElementById\('crashLog'\)\.onclick[\s\S]{0,160}openLogViewer\(/, '崩溃弹窗应打开日志查看器');
});

test('T-29 i18n: logs.* 与 set.viewLogs 在中英双语中全部存在且互不相同', () => {
	const ctx = { SG: {}, localStorage: { getItem() { return null; }, setItem() {} }, navigator: { language: 'zh-CN' }, document: { documentElement: { setAttribute() {} }, querySelectorAll() { return []; } } };
	ctx.window = ctx;
	vm.createContext(ctx);
	vm.runInContext(I18N_JS, ctx, { filename: 'i18n.js' });

	const keys = [
		'set.viewLogs', 'logs.title', 'logs.subtitle', 'logs.sourceGame', 'logs.sourceLauncher',
		'logs.refresh', 'logs.autoTail', 'logs.openDir', 'logs.missingTitle', 'logs.emptyTitle',
		'logs.oversizedTitle', 'logs.loadTailAnyway', 'logs.noMatchTitle', 'logs.clearFilters',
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
