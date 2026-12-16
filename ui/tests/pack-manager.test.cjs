'use strict';
/*
 * T-25：资源包 / 光影包管理的前端接线契约。
 * 只验证「实例菜单入口、抽屉分栏、请求路由与字段」，不声称在真实 WebView2 中点击过。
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
const REDESIGN_CSS = fs.readFileSync(path.join(ROOT, 'ui', 'css', 'redesign.css'), 'utf8');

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
		SG: { mock: { instances: [], mods: {}, resourcePacks: {}, shaderPacks: {} } },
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

test('T-25 static scan: 实例菜单有资源包/光影入口，抽屉分两个类型', () => {
	assert.ok(LAUNCHER_JS.includes("menuId: 'mPacks'"), '实例菜单必须有资源包/光影入口（动作注册表）');
	assert.ok(LAUNCHER_JS.includes('openPackManager(inst)'), '入口必须打开专用抽屉');

	const start = LAUNCHER_JS.indexOf('async function openPackManager(');
	assert.ok(start >= 0, '必须找到 openPackManager');
	const block = LAUNCHER_JS.slice(start, LAUNCHER_JS.indexOf('async function openRecoveryPanel(', start));
	assert.ok(block.includes('id="packTabResource"'), '资源包分栏必须存在');
	assert.ok(block.includes('id="packTabShader"'), '光影分栏必须存在');
	assert.ok(block.includes('SG.api.getResourcePacks('), '资源包列表必须走资源包接口');
	assert.ok(block.includes('SG.api.getShaderPacks('), '光影列表必须走光影接口');
	assert.ok(block.includes('SG.api.importPack('), '导入必须走专用 API');
	assert.ok(block.includes('SG.api.deletePack('), '删除必须走专用 API');
	assert.ok(block.includes('SG.api.openPackDirectory('), '打开目录必须走专用 API');
	assert.ok(block.includes('accept=".zip"'), '文件选择只收 .zip');
	assert.ok(!block.includes('accept=".jar"'), '资源包/光影抽屉不得接收 .jar');
	assert.ok(block.includes("addEventListener('drop'"), '必须支持拖拽 .zip');
	assert.ok(block.includes("addEventListener('dragover'"), '拖拽时要有可投放反馈');
	assert.ok(block.includes('pack-drop-active'), '拖拽要有独立描边类');
	assert.ok(block.includes('relatedTarget'), 'dragleave 不能因进入子元素就清掉描边');
});

test('T-25 static scan: 资源包与光影行使用独立样式，不复用 Mod 行', () => {
	assert.ok(FIGMA_CSS.includes('.pack-row'), '必须有资源包行样式');
	assert.ok(FIGMA_CSS.includes('.pack-inline-confirm'), '删除确认必须在行内展示');
	assert.ok(REDESIGN_CSS.includes('.pack-workspace'), '抽屉必须有 pack-workspace 布局');
	assert.ok(REDESIGN_CSS.includes('.pack-workspace.pack-drop-active'), '拖拽反馈必须挂在 pack-workspace 上');
	assert.ok(REDESIGN_CSS.includes('.pack-manage-list'), '列表必须可滚动');
});

test('T-25: 列表接口分别请求 resourcepacks 与 shaderpacks', async () => {
	const { api, stub } = loadApi(() => Promise.resolve({
		ok: true, status: 200,
		json: () => Promise.resolve({ packs: [{ fileName: 'x.zip', displayName: 'X', sizeText: '1 MB', packFormat: 34 }] }),
	}));

	const resource = await api.getResourcePacks('inst-1');
	assert.match(stub.fetchCalls[0].url, /\/api\/instances\/inst-1\/resourcepacks$/);
	assert.equal(resource[0].fileName, 'x.zip');
	assert.equal(resource[0].packFormat, 34);
	await api.getShaderPacks('inst-1');
	assert.match(stub.fetchCalls[1].url, /\/api\/instances\/inst-1\/shaderpacks$/);
});

test('T-25: 导入/删除/打开目录按 kind 路由到对应目录', async () => {
	const { api, stub } = loadApi(() => Promise.resolve({
		ok: true, status: 200,
		json: () => Promise.resolve({ ok: true, duplicate: false, fileName: 's.zip' }),
	}));

	await api.importPack('inst-1', 'shader', 's.zip', 'QUJD');
	assert.match(stub.fetchCalls[0].url, /\/api\/instances\/inst-1\/shaderpacks\/import$/);
	let body = JSON.parse(stub.fetchCalls[0].init.body);
	assert.equal(body.fileName, 's.zip');
	assert.equal(body.base64, 'QUJD');

	await api.deletePack('inst-1', 'resource', 'r.zip');
	assert.match(stub.fetchCalls[1].url, /\/api\/instances\/inst-1\/resourcepacks\/delete$/);
	body = JSON.parse(stub.fetchCalls[1].init.body);
	assert.equal(body.fileName, 'r.zip');

	await api.openPackDirectory('inst-1', 'shader');
	assert.match(stub.fetchCalls[2].url, /\/api\/instances\/inst-1\/shaderpacks\/open$/);
});
