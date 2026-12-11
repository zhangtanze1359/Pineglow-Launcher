'use strict';
/*
 * java-pick.test.cjs —— T-28 手选 Java + T-52 设置保存失败提示 的前端接线契约。
 *
 * 验收口径（冻结文档 W3）：宿主原生选择器、选错有明确错误且不破坏原配置。
 * 前端这里只验证三层：
 *   1. 实例设置抽屉渲染两个入口（选 java.exe / 选 JDK 目录）；
 *   2. api.js 的 pickInstanceJava 打到 /api/instances/{id}/pick-java 且 mode 正确；
 *   3. 成功把新路径注入下拉框并选中；失败弹后端文案且下拉框/实例 javaPath 不动；
 *      用户取消不算失败、不弹错误。
 *   4. T-52：设置保存失败（后端 javaPath 校验拒绝）必须弹明确原因、不关抽屉、
 *      不误报成功、不改动实例模型；后端 ok:false 同样不得当成功处理。
 * 真实 WebView2 下的宿主对话框由后端弹出，本文件不声称点过真实对话框。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const API_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'api-mock.js'), 'utf8') +
	fs.readFileSync(path.join(ROOT, 'ui', 'js', 'api.js'), 'utf8');
const INSTANCE_SETTINGS_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'instance-settings.js'), 'utf8');

/* ==================== 静态契约 ==================== */

test('T-28 static scan: 抽屉有两个手选入口，分别走 file/folder 模式', () => {
	assert.ok(INSTANCE_SETTINGS_JS.includes('id="isetJavaBrowseFile"'), '必须有「选择 java.exe」入口');
	assert.ok(INSTANCE_SETTINGS_JS.includes('id="isetJavaBrowseDir"'), '必须有「选择 JDK 目录」入口');
	assert.ok(INSTANCE_SETTINGS_JS.includes("pickJava('file')"), '文件按钮必须走 file 模式');
	assert.ok(INSTANCE_SETTINGS_JS.includes("pickJava('folder')"), '目录按钮必须走 folder 模式');
	assert.ok(INSTANCE_SETTINGS_JS.includes('SG.api.pickInstanceJava('), '必须走专用 API，不能复用 updateInstanceSettings');
	assert.ok(INSTANCE_SETTINGS_JS.includes('res.cancelled'), '取消必须单独分支，不能当失败弹错');
});

/* ==================== API 契约（vm） ==================== */

function makeApiContext(fetchHandler) {
	const fetchCalls = [];
	const ctx = {
		SG: { mock: { instances: [], mods: {}, resourcePacks: {}, shaderPacks: {} } },
		location: { protocol: 'http:' },
		fetch: (url, init) => {
			fetchCalls.push({ url: String(url), init: init || {} });
			return fetchHandler ? fetchHandler(url, init) : Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true }) });
		},
		document: {
			head: { appendChild() {} }, body: { appendChild() {} },
			documentElement: { setAttribute() {}, getAttribute() { return ''; } },
			querySelector() { return null; },
			createElement() { return { style: {}, setAttribute() {}, appendChild() {} }; },
			addEventListener() {},
		},
		navigator: { language: 'en-US', userLanguage: 'en-US' },
		localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
		setTimeout, clearTimeout, console,
		URLSearchParams, Promise, JSON, Date, Object, Number, Math,
	};
	Object.defineProperty(ctx, 'window', { get() { return this; }, set() { }, configurable: true });
	return { ctx, fetchCalls };
}

test('T-28: pickInstanceJava 打 /pick-java，mode 随参数，字段映射正确', async () => {
	const { ctx, fetchCalls } = makeApiContext(() => Promise.resolve({
		ok: true, status: 200,
		json: () => Promise.resolve({ ok: true, cancelled: false, java: { path: 'C:/jdk/bin/java.exe', versionMajor: 21, versionText: 'openjdk version "21.0.8"', vendor: 'Eclipse Adoptium' } }),
	}));
	ctx.SG.apiMode = 'live';
	ctx.SG.apiToken = 'test-token';
	vm.createContext(ctx);
	vm.runInContext(API_JS, ctx);

	const res = await ctx.SG.api.pickInstanceJava('inst-1', 'folder');
	assert.match(fetchCalls[0].url, /\/api\/instances\/inst-1\/pick-java$/);
	assert.equal(JSON.parse(fetchCalls[0].init.body).mode, 'folder');
	assert.equal(res.ok, true);
	assert.equal(res.cancelled, false);
	assert.equal(res.java.path, 'C:/jdk/bin/java.exe');
	assert.equal(res.java.versionMajor, 21);

	await ctx.SG.api.pickInstanceJava('inst-1');
	assert.equal(JSON.parse(fetchCalls[1].init.body).mode, 'file', '缺省必须按 file 模式');
});

/* ==================== 抽屉行为（vm + 最小 DOM） ==================== */

function makeEl(id) {
	return {
		id, tagName: 'DIV', value: '', textContent: '', innerHTML: '', hidden: false,
		style: {}, dataset: {}, children: [], options: null,
		disabled: false, onclick: null,
		classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
		appendChild(c) { this.children.push(c); return c; },
		addEventListener() {}, removeEventListener() {},
		setAttribute() {}, getAttribute() { return null; }, removeAttribute() {},
		closest() { return null; }, matches() { return false; },
		focus() {}, blur() {}, click() {}, scrollIntoView() {},
	};
}

function makeDrawerContext(api) {
	const toasts = [];
	const elements = new Map();
	const host = {
		dataset: {},
		querySelector(sel) {
			if (sel && sel.charAt(0) === '#') {
				const id = sel.slice(1);
				if (!elements.has(id)) {
					const el = makeEl(id);
					if (id === 'isetJava') el.options = [];
					if (id === 'isetMemory') el.value = '4096';
					elements.set(id, el);
				}
				return elements.get(id);
			}
			return null; // [data-iset-section=...] 聚焦查询：桩返回 null 即可
		},
	};
	const document = {
		createElement: (tag) => makeEl(tag),
		querySelector() { return null; },
		querySelectorAll() { return []; },
		addEventListener() {},
	};
	const state = {
		java: [],
		config: { javaPath: '', gameDirectory: '', maxMemoryMb: 4096 },
		instances: [],
	};
	const instance = {
		id: 'inst-x', name: '实例 X', javaPath: '', version: '1.21.1', loader: 'Vanilla',
		gameDir: 'D:/games/x', useAutoMemory: false, maxMemoryMb: 4096,
		windowWidth: 1280, windowHeight: 720, autoBackupOnExit: false,
		notes: '', customJvmArgs: '', customGameArgs: '',
	};
	state.instances.push(instance);
	const ctx = {
		SG: {
			api,
			t: (k) => k,
			instanceSettings: null,
		},
		document,
		window: null,
		console,
		setTimeout, clearTimeout,
	};
	ctx.window = ctx;
	vm.createContext(ctx);
	vm.runInContext(INSTANCE_SETTINGS_JS, ctx, { filename: 'instance-settings.js' });
	const events = { closed: 0, loaded: 0, afterSave: 0 };
	ctx.SG.instanceSettings.__wire({
		openModal: () => host,
		closeModal() { events.closed++; },
		toast: (m) => toasts.push(String(m)),
		loadState: async () => { events.loaded++; },
		getState: () => state,
		uiIcon: () => '',
		afterSave() { events.afterSave++; },
	});
	return { ctx, host, elements, instance, toasts, events };
}

test('T-28: 成功选择后新路径注入下拉框并选中，instance.javaPath 同步', async () => {
	const picked = { ok: true, cancelled: false, java: { path: 'D:/portable/jdk/bin/java.exe', versionMajor: 21, versionText: 'openjdk version "21.0.8"', vendor: 'Eclipse Adoptium' } };
	const calls = [];
	const api = { pickInstanceJava: async (id, mode) => { calls.push([id, mode]); return picked; } };
	const { ctx, elements, instance, toasts } = makeDrawerContext(api);

	ctx.SG.instanceSettings.open(instance, { code: 'java.missing' });
	assert.ok(elements.has('isetJavaBrowseFile'), '抽屉必须渲染文件选择按钮');
	assert.ok(elements.has('isetJavaBrowseDir'), '抽屉必须渲染目录选择按钮');

	elements.get('isetJavaBrowseFile').onclick();
	await new Promise(r => setImmediate(r));
	assert.deepEqual(calls, [['inst-x', 'file']]);
	assert.equal(elements.get('isetJava').value, picked.java.path, '下拉框必须选中新路径');
	assert.equal(instance.javaPath, picked.java.path, '实例模型必须同步新路径');
	assert.ok(toasts.some(m => m === 'iset.javaPicked'), '成功必须有提示');
});

test('T-28: 失败弹后端原因，下拉框与实例 javaPath 保持原值', async () => {
	const api = { pickInstanceJava: async () => { throw new Error('所选文件不是可用的 Java：无法运行或识别不出版本。请选择 java.exe / javaw.exe。'); } };
	const { ctx, host, elements, instance, toasts } = makeDrawerContext(api);

	ctx.SG.instanceSettings.open(instance, {});
	const select = host.querySelector('#isetJava');
	select.value = '';

	elements.get('isetJavaBrowseDir').onclick();
	await new Promise(r => setImmediate(r));
	assert.equal(select.value, '', '失败不能改动下拉框');
	assert.equal(instance.javaPath, '', '失败不能改动实例 javaPath');
	assert.ok(toasts.some(m => m.includes('iset.javaPickFailed') && m.includes('所选文件不是可用的 Java')), '必须展示后端给出的具体原因');
});

test('T-28: 用户取消不弹错误，配置不动', async () => {
	const api = { pickInstanceJava: async () => ({ ok: true, cancelled: true, java: null, message: '' }) };
	const { ctx, elements, instance, toasts } = makeDrawerContext(api);

	ctx.SG.instanceSettings.open(instance, {});
	elements.get('isetJavaBrowseFile').onclick();
	await new Promise(r => setImmediate(r));
	assert.equal(instance.javaPath, '', '取消不能改动实例 javaPath');
	assert.equal(toasts.length, 0, '取消不算失败，不得弹任何提示');
});

/* ==================== T-52：设置保存失败必须明确报错 ==================== */

test('T-52 static scan: 保存必须检查 ok，不得把后端 ok:false 当成功', () => {
	assert.ok(INSTANCE_SETTINGS_JS.includes('res.ok === false'), '保存路径必须有 ok:false 守卫');
	assert.ok(INSTANCE_SETTINGS_JS.includes('e.payload'), '必须优先读后端结构化错误体（payload）');
	assert.ok(INSTANCE_SETTINGS_JS.includes("t('iset.saveFailed')"), '失败提示必须带明确文案');
});

test('T-52: 后端 400（payload.error）时弹具体原因，不关抽屉、不刷新状态、不改实例模型', async () => {
	const err = new Error('HTTP 400 (/api/instances/inst-x/settings)');
	err.payload = { error: 'Java 可执行文件不存在：C:\\fake\\java.exe' };
	const api = { updateInstanceSettings: async () => { throw err; } };
	const { ctx, host, instance, toasts, events } = makeDrawerContext(api);

	instance.name = '旧名';
	ctx.SG.instanceSettings.open(instance, {});
	host.querySelector('#isetName').value = '新名';
	host.querySelector('#isetSave').onclick();
	await new Promise(r => setImmediate(r));

	assert.ok(toasts.some(m => m.includes('iset.saveFailed') && m.includes('Java 可执行文件不存在')), '必须展示后端给的具体原因');
	assert.ok(!toasts.some(m => m.includes('(/api/')), '不得把网络层路径噪声端给用户');
	assert.equal(events.closed, 0, '失败不得关抽屉');
	assert.equal(events.loaded, 0, '失败不得刷新状态');
	assert.equal(events.afterSave, 0, '失败不得走保存后回调');
	assert.equal(instance.name, '旧名', '失败不得改动实例模型');
});

test('T-52: 后端 200 但 ok:false 同样算失败，弹 message 且不误报成功', async () => {
	const api = { updateInstanceSettings: async () => ({ ok: false, message: '所选 Java 与实例所需主版本不符：需要 Java 17。' }) };
	const { ctx, host, instance, toasts, events } = makeDrawerContext(api);

	instance.name = '旧名';
	ctx.SG.instanceSettings.open(instance, {});
	host.querySelector('#isetName').value = '新名';
	host.querySelector('#isetSave').onclick();
	await new Promise(r => setImmediate(r));

	assert.ok(toasts.some(m => m.includes('iset.saveFailed') && m.includes('需要 Java 17')), '必须把后端 message 亮出来');
	assert.ok(!toasts.some(m => m.includes('iset.saved')), '不得出现成功提示');
	assert.equal(events.closed, 0, '失败不得关抽屉');
	assert.equal(instance.name, '旧名', '失败不得改动实例模型');
});

test('T-52: 保存成功仍走原链路（成功提示、关抽屉、刷新、模型同步）', async () => {
	const api = { updateInstanceSettings: async () => ({ ok: true, instanceId: 'inst-x' }) };
	const { ctx, host, instance, toasts, events } = makeDrawerContext(api);

	ctx.SG.instanceSettings.open(instance, {});
	host.querySelector('#isetName').value = '新名';
	host.querySelector('#isetSave').onclick();
	await new Promise(r => setImmediate(r));

	assert.ok(toasts.some(m => m === 'iset.saved'), '成功必须有提示');
	assert.equal(events.closed, 1, '成功关抽屉');
	assert.equal(events.loaded, 1, '成功刷新状态');
	assert.equal(instance.name, '新名', '成功同步实例模型');
});
