'use strict';
/*
 * graphics-api-fix.test.cjs —— T-72（T-64 前端接线）测试
 * ---------------------------------------------------------------------------
 * 覆盖：
 *   1. 中英文 i18n 键存在：launch.fixGraphicsApi / diag.fixGraphicsApi /
 *      diag.graphicsApiCurrent / diag.graphicsApiFixed；
 *   2. live API 契约：POST /api/instances/{id}/graphics-api/prefer-opengl 无 body、带会话令牌，
 *      非法 fixPath 自动兜底不越权，4xx/5xx 保留后端 payload.message；
 *   3. 启动检查 fix-graphics-api：渲染按钮（后端 label 优先、缺省用 launch.fixGraphicsApi）、
 *      点击调用端点成功弹 diag.graphicsApiFixed、失败展示后端 message；
 *   4. 诊断抽屉 graphicsApi{current,canFix,fixPath}：
 *      - null / canFix:false / 非法 fixPath 不渲染按钮；
 *      - canFix:true 时在本地分析与 AI 路径下均渲染当前值与一键切换按钮；
 *      - 点击 POST fixPath 无 body，成功 toast diag.graphicsApiFixed 且置灰；
 *      - 失败恢复按钮可点击并 toast 后端 message。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const I18N_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'i18n.js'), 'utf8');
const API_MOCK_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'api-mock.js'), 'utf8');
const API_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'api.js'), 'utf8');
const { liveLauncher } = require('./helpers/live-launcher.cjs');

test('T-72-1: i18n 中英文均包含 launch.fixGraphicsApi 与 diag.graphicsApi* 全部键', () => {
	const ctx = {
		window: {},
		document: { documentElement: { lang: '', setAttribute() {} }, querySelectorAll: () => [] },
		navigator: { language: 'zh-CN' },
		localStorage: { getItem: () => null, setItem: () => {} },
		SG: {},
	};
	ctx.window = ctx;
	vm.createContext(ctx);
	vm.runInContext(I18N_JS, ctx, { filename: 'i18n.js' });

	const keys = ['launch.fixGraphicsApi', 'diag.fixGraphicsApi', 'diag.graphicsApiCurrent', 'diag.graphicsApiFixed'];
	for (const lang of ['zh', 'en']) {
		ctx.SG.setLocale(lang);
		for (const k of keys) {
			const val = ctx.SG.t(k, { current: 'Vulkan' });
			assert.notEqual(val, k, `${lang} 缺少 i18n 键：${k}`);
			assert.ok(val.length > 0);
		}
		assert.match(ctx.SG.t('diag.graphicsApiCurrent', { current: 'Vulkan' }), /Vulkan/);
	}
});

test('T-72-2: live fixGraphicsApiPreferOpenGl 发送 POST fixPath 无 body，非法 fixPath 拒绝越权', async () => {
	const calls = [];
	const ctx = {
		console,
		URL,
		URLSearchParams,
		encodeURIComponent,
		setTimeout: (fn) => { const t = setTimeout(fn, 0); if (t.unref) t.unref(); return t; },
		clearTimeout,
		location: { protocol: 'http:', href: 'http://127.0.0.1:48123/', hash: '' },
		document: {
			documentElement: { getAttribute: (k) => (k === 'data-pineglow-product' ? 'true' : null) },
			querySelector: (sel) => (String(sel).includes('pineglow-session-token') ? { content: 'TOK-T72' } : null),
		},
		navigator: { language: 'zh-CN' },
		localStorage: { getItem: () => null, setItem: () => {} },
		SG: { apiToken: 'TOK-T72' },
		fetch: async (url, init) => {
			calls.push({ url: String(url), method: init && init.method, body: init && init.body, headers: (init && init.headers) || {} });
			return {
				ok: true,
				status: 200,
				headers: { get: () => 'application/json' },
				json: async () => ({ ok: true, graphicsApi: 'opengl', message: '已切换' }),
			};
		},
	};
	ctx.window = ctx;
	vm.createContext(ctx);
	vm.runInContext(API_MOCK_JS, ctx, { filename: 'api-mock.js' });
	vm.runInContext(API_JS, ctx, { filename: 'api.js' });

	const res = await ctx.SG.api.fixGraphicsApiPreferOpenGl('inst-1', '/api/instances/inst-1/graphics-api/prefer-opengl');
	assert.equal(res.ok, true);
	assert.equal(calls.length, 1);
	assert.equal(calls[0].method, 'POST');
	assert.equal(calls[0].body, undefined, 'POST fixPath 必须无 body');
	assert.equal(calls[0].headers['X-Pineglow-Token'], 'TOK-T72');
	assert.match(calls[0].url, /\/api\/instances\/inst-1\/graphics-api\/prefer-opengl$/);

	// 恶意 fixPath 不得越权，必须回退到合法实例路径
	await ctx.SG.api.fixGraphicsApiPreferOpenGl('inst-1', 'https://evil.example/steal');
	assert.match(calls[1].url, /\/api\/instances\/inst-1\/graphics-api\/prefer-opengl$/);
	assert.doesNotMatch(calls[1].url, /evil\.example/);
});

test('T-72-3: 启动检查动作 fix-graphics-api 渲染按钮（支持后端 label 与 i18n 兜底），成功与失败提示正确', async () => {
	let failNext = false;
	const rawCalls = [];
	const h = liveLauncher({
		respond: async (pathname, init) => {
			if (pathname === '/api/instances/b/prelaunch-check') {
				return {
					ok: true,
					issues: [{
						code: 'renderer.graphics-api-26.4',
						severity: 'warning',
						message: '检测到 26.4 且图形 API 为 Vulkan',
						action: 'fix-graphics-api',
						actionLabel: '切到 Prefer OpenGL',
					}],
					warnings: ['检测到 26.4 且图形 API 为 Vulkan'],
					errors: [],
					javaInstallMajor: 21,
				};
			}
			if (pathname === '/api/instances/b/graphics-api/prefer-opengl') {
				rawCalls.push({ method: init.method, body: init.body });
				if (failNext) {
					return undefined; // fall through handled below
				}
				return { ok: true, graphicsApi: 'opengl', backupFile: 'options.txt.bak', message: '已切换' };
			}
			return undefined;
		},
	});

	// 拦截 fetch 以便失败分支返回真实 404 + 后端 message
	h.ctx.AbortController = AbortController;
	const origFetch = h.ctx.fetch;
	h.ctx.fetch = async (url, init = {}) => {
		const pathname = String(url).split('?')[0];
		if (pathname === '/api/instances/b/graphics-api/prefer-opengl' && failNext) {
			rawCalls.push({ method: init.method, body: init.body });
			return {
				ok: false,
				status: 404,
				json: async () => ({ ok: false, error: 'options_missing', message: '未找到 options.txt，请先启动一次游戏。' }),
			};
		}
		return origFetch(url, init);
	};

	// 触发启动前检查（弹窗渲染 #pcFix）
	await h.T.doLaunch('b', 'Instance B');
	await h.flush();
	const modalHost = h.get('modalHost');
	const fixBtn = modalHost.querySelector('#pcFix');
	assert.ok(fixBtn, '启动检查警告弹窗必须渲染 fix-graphics-api 按钮 #pcFix');
	assert.match(modalHost.innerHTML, /切到 Prefer OpenGL/);

	// 点击成功：POST 无 body + 成功 toast
	await h.click(fixBtn);
	await h.flush();
	assert.equal(rawCalls.length, 1);
	assert.equal(rawCalls[0].method, 'POST');
	assert.equal(rawCalls[0].body, undefined);
	assert.match(h.get('toast').textContent, /Prefer OpenGL/);

	// 失败场景：后端返回 404 + message → toast 展示后端 message
	failNext = true;
	await h.T.runPrelaunchAction('fix-graphics-api', 'b', 'renderer.graphics-api-26.4');
	await h.flush();
	assert.equal(rawCalls.length, 2);
	assert.match(h.get('toast').textContent, /未找到 options\.txt/);
});

test('T-72-4: 诊断抽屉按 graphicsApi{current,canFix,fixPath} 条件渲染按钮，点击成功与失败态均正确', async () => {
	let diagGraphicsApi = null;
	let fixShouldFail = false;
	const fixRequests = [];

	const h = liveLauncher({
		respond: async (pathname) => {
			if (pathname === '/api/instances/b/diagnose') {
				return {
					ok: true,
					configured: false,
					localOnly: true,
					rule: { summary: '游戏异常退出', suggestions: ['建议切到 Prefer OpenGL'] },
					graphicsApi: diagGraphicsApi,
					mods: { issues: [] },
					suspectMods: [],
				};
			}
			return undefined;
		},
	});

	h.ctx.AbortController = AbortController;
	const origFetch = h.ctx.fetch;
	h.ctx.fetch = async (url, init = {}) => {
		const pathname = String(url).split('?')[0];
		if (pathname === '/api/instances/b/graphics-api/prefer-opengl') {
			fixRequests.push({ url: String(url), method: init.method, body: init.body });
			if (fixShouldFail) {
				return {
					ok: false,
					status: 400,
					json: async () => ({ ok: false, error: 'graphics_option_missing', message: 'options.txt 中未找到 preferredGraphicsBackend 项。' }),
				};
			}
			return {
				ok: true,
				status: 200,
				json: async () => ({ ok: true, graphicsApi: 'opengl', message: '已切换' }),
			};
		}
		return origFetch(url, init);
	};

	const inst = { id: 'b', name: 'Instance B' };

	// 使用与生产一致的诊断入口（通过菜单里的诊断按钮打开 openAiDiagnose）
	async function runLocalDiag() {
		const anchor = h.document.createElement('button');
		h.T.openInstanceMenu(inst, anchor);
		await h.flush();
		const diagBtn = h.document.getElementById('mDiagnose');
		assert.ok(diagBtn, '实例菜单应有诊断入口 #mDiagnose');
		await h.click(diagBtn);
		await h.flush();
		const modalHost = h.get('modalHost');
		const localBtn = modalHost.querySelector('#dConfirmLocal');
		assert.ok(localBtn, '诊断抽屉应有仅本地分析按钮');
		await h.click(localBtn);
		await h.flush();
		return modalHost;
	}

	// ① graphicsApi 为 null → 不出现切换按钮
	diagGraphicsApi = null;
	let host = await runLocalDiag();
	assert.equal(host.querySelector('#dFixGraphicsApi'), null, 'graphicsApi=null 时不得渲染按钮');

	// ② canFix=false → 不出现切换按钮
	diagGraphicsApi = { current: 'OpenGL', canFix: false, fixPath: '/api/instances/b/graphics-api/prefer-opengl' };
	host = await runLocalDiag();
	assert.equal(host.querySelector('#dFixGraphicsApi'), null, 'canFix=false 时不得渲染按钮');

	// ③ 非法 fixPath → 不出现切换按钮
	diagGraphicsApi = { current: 'Vulkan', canFix: true, fixPath: 'https://evil.example/x' };
	host = await runLocalDiag();
	assert.equal(host.querySelector('#dFixGraphicsApi'), null, '非法 fixPath 不得渲染按钮');

	// ④ canFix=true + 合法 fixPath → 渲染当前 API 与按钮；先测失败态再测成功态
	diagGraphicsApi = { current: 'Vulkan', canFix: true, fixPath: '/api/instances/b/graphics-api/prefer-opengl' };
	fixShouldFail = true;
	host = await runLocalDiag();
	const diagContent = host.querySelector('#diagContent');
	const btn = diagContent.querySelector('#dFixGraphicsApi');
	assert.ok(btn, 'canFix=true 时必须渲染一键切换按钮');
	assert.match(diagContent.innerHTML, /Vulkan/, '必须显示当前图形 API');

	// 点击失败：按钮恢复可点 + toast 展示后端 message
	await h.click(btn);
	await h.flush();
	assert.equal(fixRequests.length, 1);
	assert.equal(fixRequests[0].method, 'POST');
	assert.equal(fixRequests[0].body, undefined, 'POST fixPath 必须无 body');
	assert.equal(btn.disabled, false, '失败后按钮必须恢复可重试');
	assert.match(h.get('toast').textContent, /preferredGraphicsBackend/, '失败必须展示后端 message');

	// 再次点击成功：toast diag.graphicsApiFixed + 按钮置灰
	fixShouldFail = false;
	await h.click(btn);
	await h.flush();
	assert.equal(fixRequests.length, 2);
	assert.equal(btn.disabled, true, '成功后按钮置灰避免重复点');
	assert.match(h.get('toast').textContent, /Prefer OpenGL/);
});
