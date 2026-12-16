'use strict';
/*
 * T-26（W1）：导出启动脚本的前端契约测试
 * --------------------------------------------------------------------------
 * 覆盖：
 *   A. i18n：中英两侧都有新键，非空；在线账号说明必须点明"令牌/token"。
 *   B. api.js live：GET /api/instances/{id}/export-script，带 token，
 *      非 ok 必须抛错（带后端 code），成功时解析 Content-Disposition 文件名。
 *   C. 静态接线（补充防线）：实例菜单必须有入口、在线账号置灰并给出原因、
 *      点击后调用 SG.api.exportScript 并触发下载。
 *
 * 不覆盖：真实 WebView2 里菜单的实际呈现与浏览器下载行为（真机验收另记）。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const I18N_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'i18n.js'), 'utf8');
const API_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'api-mock.js'), 'utf8') +
	fs.readFileSync(path.join(ROOT, 'ui', 'js', 'api.js'), 'utf8');
const LAUNCHER_JS = ['modal-host.js','diagnostics.js','mods-packs.js','views-launch.js','launcher.js'].map(f => fs.readFileSync(path.join(ROOT, 'ui', 'js', f), 'utf8')).join('\n');

function makeStubBrowser(opts) {
	opts = opts || {};
	const document = {
		head: { appendChild() {} },
		body: { appendChild() {} },
		documentElement: { setAttribute() {}, getAttribute() { return ''; } },
		querySelector() { return null; },
		createElement() { return { style: {}, setAttribute() {}, appendChild() {} }; },
		addEventListener() {},
	};
	const fetchCalls = [];
	const fetchStub = (url, init) => {
		fetchCalls.push({ url: String(url), init: init || {} });
		if (opts.fetchHandler) return opts.fetchHandler(url, init);
		return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true }) });
	};
	const ctx = {
		SG: {},
		location: { protocol: 'http:' },
		fetch: fetchStub,
		document,
		navigator: { language: 'en-US', userLanguage: 'en-US' },
		localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
		setTimeout, clearTimeout, console,
		URLSearchParams, Promise, JSON,
		fetchCalls,
	};
	Object.defineProperty(ctx, 'window', {
		get() { return this; },
		set() { },
		configurable: true,
	});
	return { ctx, document, fetchCalls };
}

function loadI18n() {
	const stub = makeStubBrowser();
	vm.createContext(stub.ctx);
	vm.runInContext(I18N_JS, stub.ctx);
	return stub.ctx.SG;
}

/* ============== A. i18n ============== */

const NEW_KEYS = [
	'inst.exportScript',
	'inst.exportScripting',
	'inst.exportScriptOnline',
	'inst.exportScriptDone',
	'inst.exportScriptFailed',
];

test('T-26: i18n 中英两侧都有导出启动脚本相关键且非空', () => {
	const sg = loadI18n();
	for (const loc of ['zh', 'en']) {
		sg.setLocale(loc);
		for (const key of NEW_KEYS) {
			const value = sg.t(key);
			assert.equal(typeof value, 'string', `${loc} 的 ${key} 应当是字符串`);
			assert.ok(value.length > 0, `${loc} 的 ${key} 不能为空`);
			assert.notEqual(value, key, `${loc} 缺少键 ${key}`);
		}
	}
});

test('T-26: 在线账号说明必须点明令牌风险，导出成功文案必须带文件名占位符', () => {
	const sg = loadI18n();
	sg.setLocale('zh');
	assert.ok(sg.t('inst.exportScriptOnline').includes('令牌'), '中文说明必须点明"令牌"');
	assert.ok(sg.t('inst.exportScriptDone', { name: 'demo.bat' }).includes('demo.bat'), '中文完成文案必须带文件名');

	sg.setLocale('en');
	assert.ok(/token/i.test(sg.t('inst.exportScriptOnline')), '英文说明必须点明 token');
	assert.ok(sg.t('inst.exportScriptDone', { name: 'demo.bat' }).includes('demo.bat'), '英文完成文案必须带文件名');
});

/* ============== B. api.js live ============== */

function loadApiLive(fetchHandler) {
	const stub = makeStubBrowser({ fetchHandler });
	stub.ctx.SG.apiMode = 'live';
	vm.createContext(stub.ctx);
	vm.runInContext(API_JS, stub.ctx);
	// api.js 顶部会用 meta 标签重置 SG.apiToken；测试在加载后覆盖，模拟真实页面注入的会话令牌。
	stub.ctx.SG.apiToken = 'test-token';
	return { api: stub.ctx.SG.api, stub };
}

function downloadResponse(disposition, bodySize) {
	return {
		ok: true,
		status: 200,
		headers: { get: name => (String(name).toLowerCase() === 'content-disposition' ? disposition : null) },
		blob: () => Promise.resolve({ size: bodySize === undefined ? 12 : bodySize }),
		json: () => Promise.resolve({ ok: false }),
	};
}

test('T-26: live 模式 exportScript 请求正确路由、带 token，并解析 filename*', async () => {
	const { api, stub } = loadApiLive(() => Promise.resolve(
		downloadResponse("attachment; filename=\"demo.bat\"; filename*=UTF-8''%E5%AF%BC%E5%87%BA-%E6%B5%8B%E8%AF%95.bat", 42)
	));

	const res = await api.exportScript('inst 1');
	assert.equal(res.ok, true);
	assert.equal(res.sizeBytes, 42);
	assert.equal(res.fileName, '导出-测试.bat');

	assert.equal(stub.fetchCalls.length, 1);
	const call = stub.fetchCalls[0];
	assert.ok(call.url.includes('/api/instances/inst%201/export-script'), `URL 必须是 export-script 路由，实际：${call.url}`);
	assert.equal((call.init.method || 'GET').toUpperCase(), 'GET');
	assert.equal(call.init.headers['X-Pineglow-Token'], 'test-token');
});

test('T-26: live 模式 409 必须抛错并带回后端 code 与文案', async () => {
	const { api } = loadApiLive(() => Promise.resolve({
		ok: false,
		status: 409,
		headers: { get: () => null },
		json: () => Promise.resolve({ ok: false, code: 'online_account', error: '已登录账号不能导出启动脚本' }),
		blob: () => Promise.resolve({ size: 0 }),
	}));

	await assert.rejects(() => api.exportScript('i1'), err => {
		assert.equal(err.status, 409);
		assert.equal(err.payload && err.payload.code, 'online_account');
		assert.ok(err.message.includes('已登录账号不能导出启动脚本'), `错误文案应来自后端，实际：${err.message}`);
		return true;
	});
});

/* ============== C. 静态接线 ============== */

test('T-26: 实例菜单有导出入口，在线账号置灰并给出原因', () => {
	assert.ok(LAUNCHER_JS.includes("menuId: 'mExportScript'"), '实例菜单必须有 mExportScript 入口（动作注册表）');
	assert.ok(LAUNCHER_JS.includes('exportScriptAvailability'), '必须有账号模式的纯判定');
	assert.ok(LAUNCHER_JS.includes('inst.exportScriptOnline'), '必须显示在线账号不可用的原因');
	assert.ok(LAUNCHER_JS.includes('disabled aria-disabled="true"'), '在线账号必须渲染为 disabled');

	const fn = (LAUNCHER_JS.match(/function exportScriptAvailability\([\s\S]*?\n\}/) || [''])[0];
	assert.ok(fn, 'exportScriptAvailability 必须存在');
	assert.ok(fn.includes("mode === 'offline'") || fn.includes('mode === \'\''), '离线模式才允许导出');
});

test('T-26: 点击导出调用 SG.api.exportScript 并触发下载', () => {
	assert.ok(LAUNCHER_JS.includes('SG.api.exportScript(inst.id)'), '菜单必须调用 exportScript');
	assert.ok(LAUNCHER_JS.includes('a.download = res.fileName'), '必须触发浏览器下载并沿用后端文件名');
	assert.ok(LAUNCHER_JS.includes("inst.exportScriptFailed"), '失败必须提示可操作错误');
});
