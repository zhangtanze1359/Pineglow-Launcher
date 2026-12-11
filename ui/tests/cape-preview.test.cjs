'use strict';
/* T-27 披风预览：纯函数与 HTML 结构断言。
 *
 * 这里只测「不碰网络、不碰 WebView」的部分：capeImageUrl 的编码与 mock 数据 URI、
 * capeLabel 的 alias/编号回退、renderCapeStrip 的空态 / 有内容 / authlib 提示、
 * 线格式 isActive 与归一化 active 两种形状都能标「当前」、
 * 以及 alias 里的 HTML 必须被转义（披风名是远端字符串，不能当可信内容）。
 *
 * 真实取图（64×32 PNG、1 MiB 上限、超时/502/504）在 C# 的 CapePreviewTests
 * 与真机验收里覆盖，本文件不伪造网络结果。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');

function loadUi(token, apiMode) {
	const ctx = {
		console,
		encodeURIComponent,
		JSON,
		String,
		Array,
		Math,
		Date,
		localStorage: { getItem: () => null, setItem: () => {} },
		navigator: { language: 'zh-CN' },
		document: {
			documentElement: { setAttribute: () => {} },
			querySelector: () => null,
			createElement: () => ({}),
		},
	};
	ctx.window = ctx;
	ctx.SG = { apiToken: token, apiMode: apiMode || 'live' };
	vm.createContext(ctx);
	for (const file of ['i18n.js', 'skin-visuals.js', 'settings.js']) {
		const src = fs.readFileSync(path.join(ROOT, 'ui', 'js', file), 'utf8');
		vm.runInContext(src, ctx, { filename: file });
	}
	return ctx;
}

const ctx = loadUi('tok en/+');
const core = ctx.SG.settings.core;
const visuals = ctx.SG.skinVisuals.core;

const mockCtx = loadUi('tok', 'mock');
const mockCore = mockCtx.SG.settings.core;

test('capeImageUrl：账号 id 与 token 都被 URL 编码', () => {
	const url = core.capeImageUrl('u 2/周', 3);
	assert.match(url, /^\/api\/accounts\/u%202%2F%E5%91%A8\/cape-image\?index=3&token=/);
	assert.ok(url.endsWith('token=tok%20en%2F%2B'), url);
});

test('capeImageUrl：mock 模式给内联 SVG 数据 URI，不拼会 404 的 /api/ 路径', () => {
	const url = mockCore.capeImageUrl('u2', 0);
	assert.ok(url.startsWith('data:image/svg+xml;charset=utf-8,'), url);
	assert.doesNotMatch(url, /\/api\//);
});

test('mockCapeThumbUri：颜色按序号轮换，同一序号稳定、不同序号不同', () => {
	assert.equal(mockCore.mockCapeThumbUri(0), mockCore.mockCapeThumbUri(6), '6 个一循环');
	assert.notEqual(mockCore.mockCapeThumbUri(0), mockCore.mockCapeThumbUri(1));
});

test('capeLabel：alias 优先，空 alias 回退成「披风 N」', () => {
	assert.equal(core.capeLabel({ alias: '周年纪念披风' }, 0), '周年纪念披风');
	assert.equal(core.capeLabel({ alias: '   ' }, 1), '披风 2');
	assert.equal(core.capeLabel(null, 4), '披风 5');
});

test('capeThumb：没有纹理时给虚线占位块，不是破图', () => {
	const html = visuals.capeThumb({ src: '', label: '披风 1' });
	assert.match(html, /class="cape-thumb cape-fallback"/);
	assert.match(html, /role="img"/);
	assert.match(html, /aria-label="披风 1"/);
	assert.doesNotMatch(html, /<img/);
});

test('capeThumb：有纹理时输出 128×64、lazy、pixelated 的 img', () => {
	const html = visuals.capeThumb({ src: '/api/accounts/u2/cape-image?index=0&token=t', label: '周年纪念披风' });
	assert.match(html, /<img class="cape-thumb"/);
	assert.match(html, /width="128"/);
	assert.match(html, /height="64"/);
	assert.match(html, /loading="lazy"/);
	assert.match(html, /decoding="async"/);
	assert.match(html, /alt="周年纪念披风"/);
	assert.match(html, /src="\/api\/accounts\/u2\/cape-image\?index=0&amp;token=t"/);
});

test('renderCapeStrip：未登录时给「登录 Microsoft 后可以预览披风」的空态', () => {
	const html = core.renderCapeStrip(null);
	assert.match(html, /data-cape-state="signed-out"/);
	assert.match(html, /登录 Microsoft 后可以预览披风/);
	assert.doesNotMatch(html, /class="cape-card"/);
});

test('renderCapeStrip：账号无披风时是固定空态，不渲染列表', () => {
	const html = core.renderCapeStrip({ id: 'u1', userName: 'Alex', capes: [] });
	assert.match(html, /data-cape-state="empty"/);
	assert.match(html, /该账号没有披风/);
	assert.doesNotMatch(html, /class="cape-list"/);
});

test('renderCapeStrip：有披风时渲染缩略图、名称，只给 active 标「当前」', () => {
	const html = core.renderCapeStrip({
		id: 'u2',
		userName: 'Pineglow_Dev',
		type: 'microsoft',
		capes: [
			{ id: 'cp1', alias: '周年纪念披风', url: 'https://textures.example.com/1', active: true },
			{ id: 'cp2', alias: '', url: 'https://textures.example.com/2', active: false },
		],
	});
	assert.match(html, /data-cape-state="ready"/);
	assert.equal((html.match(/class="cape-card"/g) || []).length, 2);
	assert.match(html, /周年纪念披风/);
	assert.match(html, /披风 2/);
	assert.equal((html.match(/class="cape-badge"/g) || []).length, 1);
	assert.match(html, /\/api\/accounts\/u2\/cape-image\?index=0&amp;token=tok%20en%2F%2B/);
	assert.match(html, /\/api\/accounts\/u2\/cape-image\?index=1&amp;token=/);
	assert.doesNotMatch(html, /cape-authlib-note/);
});

test('renderCapeStrip：url 为空的披风也用占位块，且不拼出坏 src', () => {
	const html = core.renderCapeStrip({
		id: 'u9',
		userName: 'Broken',
		capes: [{ id: 'cp9', alias: '坏数据', url: '', active: false }],
	});
	assert.match(html, /class="cape-thumb cape-fallback"/);
	assert.doesNotMatch(html, /cape-image\?index=0/);
	assert.match(html, /坏数据/);
});

test('renderCapeStrip：authlib 不标「当前」，并注明皮肤站不提供启用状态', () => {
	const html = core.renderCapeStrip({
		id: 'u3',
		userName: 'LittleSkin_User',
		type: 'authlib',
		capes: [{ id: 'cp3', alias: '', url: 'https://textures.example.com/a', active: false }],
	});
	assert.match(html, /皮肤站未提供启用状态/);
	assert.doesNotMatch(html, /class="cape-badge"/);
});

test('renderCapeStrip：alias 中的 HTML 被转义，不能当标签注入', () => {
	const html = core.renderCapeStrip({
		id: 'u4',
		userName: '<b>owner</b>',
		capes: [{ id: 'cp4', alias: '<img src=x onerror=alert(1)>', url: 'https://textures.example.com/x', active: true }],
	});
	assert.doesNotMatch(html, /<img src=x/);
	assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
	assert.match(html, /&lt;b&gt;owner&lt;\/b&gt;/);
});

test('renderCapeStrip：名称有 title，长名靠 CSS 省略而不是撑宽', () => {
	const long = '这是一个非常非常长的披风名称'.repeat(4);
	const html = core.renderCapeStrip({
		id: 'u5',
		userName: 'Long',
		capes: [{ id: 'cp5', alias: long, url: 'https://textures.example.com/l', active: false }],
	});
	assert.match(html, /class="cape-name" title="/);
	assert.ok(html.includes(long), '完整名称必须保留在 title 里');
});

test('renderCapeStrip：线格式 isActive（未归一化，如 mock 夹具）也能标「当前」', () => {
	const html = core.renderCapeStrip({
		id: 'u2',
		userName: 'Pineglow_Dev',
		type: 'microsoft',
		capes: [
			{ id: 'cp1', alias: '周年纪念披风', url: 'https://textures.example.com/1', isActive: true },
			{ id: 'cp2', alias: '', url: 'https://textures.example.com/2', isActive: false },
		],
	});
	assert.equal((html.match(/class="cape-badge"/g) || []).length, 1);
});

test('renderCapeStrip：mock 模式下缩略图用数据 URI，不指向 /api/ 路由', () => {
	const html = mockCore.renderCapeStrip({
		id: 'u2',
		userName: 'Pineglow_Dev',
		type: 'microsoft',
		capes: [
			{ id: 'cp1', alias: '周年纪念披风', url: 'https://textures.example.com/1', isActive: true },
			{ id: 'cp2', alias: '', url: 'https://textures.example.com/2', isActive: false },
		],
	});
	assert.match(html, /data:image\/svg\+xml;charset=utf-8,/);
	assert.doesNotMatch(html, /\/api\/accounts\//);
	assert.equal((html.match(/class="cape-badge"/g) || []).length, 1, '徽章同时必须可见');
});
