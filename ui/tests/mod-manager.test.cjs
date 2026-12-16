'use strict';
/*
 * T-24：本地 Mod 导入的前端接线契约。
 * 只验证「抽屉入口存在、请求路由/字段正确」，不声称在真实 WebView2 中点击过。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const API_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'api-mock.js'), 'utf8') +
	fs.readFileSync(path.join(ROOT, 'ui', 'js', 'api.js'), 'utf8');
const LAUNCHER_JS = ['modal-host.js','diagnostics.js','mods-packs.js','views-launch.js','launcher.js'].map(f => fs.readFileSync(path.join(ROOT, 'ui', 'js', f), 'utf8')).join('\n');
const FIGMA_CSS = fs.readFileSync(path.join(ROOT, 'ui', 'css', 'figma.css'), 'utf8');

function makeStubBrowser(fetchHandler) {
	const fetchCalls = [];
	const document = {
		head: { appendChild() {} },
		body: { appendChild() {} },
		documentElement: { setAttribute() {}, getAttribute() { return ''; } },
		querySelector() { return null; },
		createElement() { return { style: {}, setAttribute() {}, appendChild() {} }; },
		addEventListener() {},
	};
	const ctx = {
		SG: { mock: { instances: [], mods: {}, servers: [], contentTasks: [] } },
		location: { protocol: 'http:' },
		fetch: (url, init) => {
			fetchCalls.push({ url: String(url), init: init || {} });
			return fetchHandler ? fetchHandler(url, init) : Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true }) });
		},
		document,
		navigator: { language: 'en-US', userLanguage: 'en-US' },
		localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
		setTimeout, clearTimeout, console,
		URLSearchParams, Promise, JSON, Date, Object, Number, Math,
	};
	Object.defineProperty(ctx, 'window', { get() { return this; }, set() { }, configurable: true });
	return { ctx, fetchCalls };
}

function loadApi(fetchHandler) {
	const stub = makeStubBrowser(fetchHandler);
	stub.ctx.SG.apiMode = 'live';
	stub.ctx.SG.apiToken = 'test-token';
	vm.createContext(stub.ctx);
	vm.runInContext(API_JS, stub.ctx);
	return { api: stub.ctx.SG.api, stub };
}

test('T-24 static scan: Mod 抽屉有本地导入按钮、文件选择与拖拽入口', () => {
	const start = LAUNCHER_JS.indexOf('async function openModManager(');
	const block = LAUNCHER_JS.slice(start, LAUNCHER_JS.indexOf('async function openRecoveryPanel(', start));
	assert.ok(block.includes('id="modImportBtn"'), '必须有导入按钮');
	assert.ok(block.includes('id="modImportFile"'), '必须有隐藏的 file input');
	assert.ok(block.includes('accept=".jar"'), '文件选择只收 .jar');
	assert.ok(block.includes('SG.api.importLocalMod('), '导入必须走专用 API');
	assert.ok(block.includes("addEventListener('drop'"), '必须支持拖拽 .jar');
	assert.ok(block.includes("addEventListener('dragover'"), '拖拽时要有可投放反馈');
	assert.ok(block.includes('application/java-archive'), 'dragover 必须按 MIME 识别 .jar');
	assert.ok(block.includes("includes('Files')"), 'WebView2 不暴露文件名时要按 Files 类型给反馈');
	assert.ok(block.includes('relatedTarget'), 'dragleave 不能因进入子元素就清掉描边');
	assert.ok(block.includes('dragDepth'), 'dragleave 必须用计数抵消子元素冒泡');
});

test('T-37 static scan: 全局拖拽遮罩给 Mod 抽屉让路，且遮罩不吞掉事件', () => {
	const start = LAUNCHER_JS.indexOf('function isModDrawerDropTarget(');
	const block = LAUNCHER_JS.slice(start, LAUNCHER_JS.indexOf('function showDropOverlay()', start));
	assert.ok(block.includes('isModDrawerDropTarget'), '全局拖拽必须识别 Mod 抽屉');
	assert.ok(block.includes('#modalHost[data-drawer="true"] #modWorkspace'), '识别范围限定在打开的 Mod 抽屉');
	assert.ok(block.includes('hideDropOverlay()'), '进入 Mod 抽屉后必须隐藏整合包遮罩');

	const active = FIGMA_CSS.match(/\.drop-overlay\.active\s*\{[^}]*\}/);
	assert.ok(active, '必须找到 drop-overlay 激活规则');
	assert.ok(active[0].includes('pointer-events: none'), '遮罩不得拦截拖放事件');
});

test('T-03 static scan: 批量更新决策层不替换已打开的 Mod 抽屉', () => {
	const start = LAUNCHER_JS.indexOf('upd.all.onclick');
	const block = LAUNCHER_JS.slice(start, LAUNCHER_JS.indexOf('upd.cancel.onclick', start));
	assert.ok(block.includes('mod-decision-overlay'), '决策层要有独立的覆盖层类名');
	assert.ok(block.includes('host.appendChild(overlay)'), '决策层必须叠在抽屉 host 内');
	assert.ok(!block.includes('openModal('), '不能再用 openModal 替换抽屉 DOM');
	assert.ok(block.includes("overlay.querySelector('#mudOk')"), '确认按钮必须落在决策层内');

	const rule = FIGMA_CSS.match(/\.mod-decision-overlay\s*\{[^}]*\}/);
	assert.ok(rule, '必须找到决策层样式');
	assert.ok(rule[0].includes('position: absolute'), '决策层要绝对定位覆盖抽屉');
});

test('T-24: live importLocalMod 把文件名与 base64 发到 mods/import', async () => {
	const { api, stub } = loadApi(() => Promise.resolve({
		ok: true, status: 200,
		json: () => Promise.resolve({ ok: true, duplicate: false, fileName: 'x.jar', sha256: 'abc', sizeBytes: 3 }),
	}));

	const result = await api.importLocalMod('inst-1', 'x.jar', 'QUJD');
	const call = stub.fetchCalls[0];
	assert.match(call.url, /\/api\/instances\/inst-1\/mods\/import$/);
	const body = JSON.parse(call.init.body);
	assert.equal(body.fileName, 'x.jar');
	assert.equal(body.base64, 'QUJD');
	assert.equal(result.fileName, 'x.jar');
});
