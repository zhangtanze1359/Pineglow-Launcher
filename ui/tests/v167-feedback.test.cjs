'use strict';
/*
 * v1.6.7 用户反馈三项（设置持久化 / 模组列表与筛选 / 资讯过期）回归。
 * 只断言可复核的行为与接线：api.js 的状态映射与查询参数、v2 纯函数筛选、v2 外壳的结构接线。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const API_SRC = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'api.js'), 'utf8');
const SHELL_SRC = fs.readFileSync(path.join(ROOT, 'ui', 'v2', 'v2-shell.js'), 'utf8');
const core = require(path.join(ROOT, 'ui', 'v2', 'v2-workspace-core.js'));

function loadApi(handler) {
	const calls = [];
	const fetchStub = async (url, init) => {
		calls.push({ url: String(url), init: init || {} });
		const payload = handler(String(url), init || {});
		return { ok: true, status: 200, json: async () => payload };
	};
	const ctx = {
		SG: {},
		document: {
			documentElement: { getAttribute: () => '' },
			querySelector: () => null,
		},
		location: { protocol: 'http:' },
		fetch: fetchStub,
		localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
		setTimeout,
		clearTimeout,
		console,
		URLSearchParams,
		Promise,
		AbortController,
	};
	ctx.window = ctx;
	ctx.globalThis = ctx;
	vm.createContext(ctx);
	vm.runInContext(API_SRC, ctx);
	return { api: ctx.SG.api, calls };
}

test('v167-api: getState 映射翻译设置与实例 allowLaunchWithMissingAssets', async () => {
	const { api } = loadApi(url => {
		assert.match(url, /\/api\/state$/);
		return {
			version: '1.6.7',
			config: {
				translationEnabled: false,
				translationProvider: 'baidu',
				translationAppId: 'app-123',
				translationApiKeyConfigured: true,
				useAutoMemory: false,
				maxMemoryMb: 6144,
				appearance: { mode: 'light', accent: '#2F9E78' },
			},
			instances: [{
				id: 'i1', name: 'Inst', allowLaunchWithMissingAssets: true, autoBackupOnExit: true,
				useAutoMemory: false, maxMemoryMb: 4096, windowWidth: 1600, windowHeight: 900,
			}],
			accounts: [],
			java: [],
		};
	});
	const state = await api.getState();
	assert.equal(state.config.translationEnabled, false);
	assert.equal(state.config.translationProvider, 'baidu');
	assert.equal(state.config.translationAppId, 'app-123');
	assert.equal(state.config.translationApiKeyConfigured, true);
	assert.equal(state.config.appearance.mode, 'light');
	assert.equal(state.instances[0].allowLaunchWithMissingAssets, true, '重启后实例设置的「缺少资源仍要启动」必须回显已保存值');
	assert.equal(state.instances[0].autoBackupOnExit, true);
});

test('v167-api: getState 缺失翻译字段时回落安全默认值', async () => {
	const { api } = loadApi(() => ({ config: {}, instances: [], accounts: [], java: [] }));
	const state = await api.getState();
	assert.equal(state.config.translationEnabled, true);
	assert.equal(state.config.translationProvider, 'glossary');
	assert.equal(state.config.translationAppId, '');
	assert.equal(state.config.translationApiKeyConfigured, false);
	assert.equal('allowLaunchWithMissingAssets' in state.instances, false);
});

test('v167-api: searchContent 透传 offset/limit/sort 并规整非法排序', async () => {
	const { api, calls } = loadApi(() => ({ results: [] }));
	await api.searchContent('sodium', 'mod', {
		source: 'modrinth', gameVersion: '1.21.1', loader: 'fabric',
		offset: 24, limit: 24, sort: 'downloads',
	});
	const u = new URL('http://local' + calls[0].url);
	assert.equal(u.searchParams.get('offset'), '24');
	assert.equal(u.searchParams.get('limit'), '24');
	assert.equal(u.searchParams.get('sort'), 'downloads');
	assert.equal(u.searchParams.get('loader'), 'fabric');
	assert.equal(u.searchParams.get('gameVersion'), '1.21.1');

	await api.searchContent('sodium', 'mod', { source: 'modrinth', sort: '<script>' });
	const u2 = new URL('http://local' + calls[1].url);
	assert.equal(u2.searchParams.get('sort'), '');
	assert.equal(u2.searchParams.get('offset'), '0');
	assert.equal(u2.searchParams.get('limit'), '24');
	assert.equal(u2.searchParams.get('source'), 'modrinth');
});

test('v167-core: 加载器二次筛选不误杀无加载器标签的结果（CurseForge / 整合包 / 光影）', () => {
	const cf = core.contentDetail({
		id: 'cf1', title: 'CF Mod', source: 'curseforge', category: 'mod',
		loaders: [], versions: [], downloads: '1.2K',
	});
	const known = core.contentDetail({
		id: 'm1', title: 'Known', source: 'modrinth', category: 'mod',
		loaders: ['forge'], versions: ['1.21.1'], downloads: '10K',
	});
	assert.equal(core.contentLoaderMatches(cf, 'fabric'), true, '无标签=后端已筛，不能被本地过滤清空');
	assert.equal(core.contentLoaderMatches(known, 'fabric'), false, '有标签且不匹配的仍应过滤');
	assert.equal(core.filterContentItems([cf, known], { source: 'curseforge', category: 'mod', loader: 'fabric' }).length, 1);
	assert.equal(core.filterContentItems([cf], { source: 'modrinth', category: 'mod', loader: 'fabric' }).length, 0, '来源不符仍须滤掉');
});

test('v167-core: 排序与版本范围白名单归一', () => {
	const f = core.contentFilters({ sort: 'downloads', version: 'all' });
	assert.equal(f.sort, 'downloads');
	assert.equal(f.version, 'all');
	const bad = core.contentFilters({ sort: 'evil', version: 'weird' });
	assert.equal(bad.sort, 'default');
	assert.equal(bad.version, 'instance');
	assert.ok(core.CONTENT_SORTS.includes('newest'));
	assert.ok(core.CONTENT_VERSION_SCOPES.includes('instance'));
});

test('v167-core: 非模组类型自动归一到 Modrinth 且不启用无效加载器筛选', () => {
	const pack = core.contentFilters({ source: 'curseforge', category: 'modpack', loader: 'fabric' });
	assert.equal(pack.source, 'modrinth', '整合包只有 Modrinth 来源，不能带 curseforge 把列表滤空');
	assert.equal(pack.loader, 'all', '整合包不启用加载器筛选');
	const shader = core.contentFilters({ source: 'curseforge', category: 'shader', loader: 'neoforge' });
	assert.equal(shader.source, 'modrinth');
	assert.equal(shader.loader, 'all');
	const mod = core.contentFilters({ source: 'curseforge', category: 'mod', loader: 'fabric' });
	assert.equal(mod.source, 'curseforge', '模组仍保留 CurseForge + 加载器筛选');
	assert.equal(mod.loader, 'fabric');
});

test('v167-shell: 加载更多 + 排序/版本筛选接线存在', () => {
	assert.ok(SHELL_SRC.includes('const CONTENT_PAGE_SIZE = 24;'), '每页条数常量缺失');
	assert.ok(SHELL_SRC.includes('async function loadContent(opts)'), 'loadContent 必须支持 append');
	assert.ok(SHELL_SRC.includes('sort: f.sort,'), '排序必须传给 searchContent');
	assert.ok(SHELL_SRC.includes('offset: append ? STATE.content.items.length : 0,'), '加载更多必须带累计 offset');
	assert.ok(SHELL_SRC.includes('limit: CONTENT_PAGE_SIZE,'), '必须传 limit');
	assert.ok(SHELL_SRC.includes('STATE.content.hasMore = mapped.length >= CONTENT_PAGE_SIZE;'), '必须按整页结果判定是否还有下一页');
	assert.ok(SHELL_SRC.includes('id="v2ContentMore"'), '加载更多按钮缺失');
	assert.ok(SHELL_SRC.includes('await loadContent({ append: true });'), '加载更多点击未接到追加加载');
	assert.ok(SHELL_SRC.includes('id="v2ContentSort"'), '排序选择器缺失');
	assert.ok(SHELL_SRC.includes('id="v2ContentVersion"'), '版本范围选择器缺失');
	assert.ok(SHELL_SRC.includes("STATE.contentFilters = core.contentFilters(Object.assign({}, STATE.contentFilters, { sort: e.target.value }));"));
	assert.ok(SHELL_SRC.includes("STATE.contentFilters = core.contentFilters(Object.assign({}, STATE.contentFilters, { version: e.target.value }));"));
	assert.ok(SHELL_SRC.includes('f.category !== \'mod\' ? \' disabled title="整合包 / 资源包 / 光影目前仅支持 Modrinth 来源"\''), '非模组时 CurseForge 来源按钮必须禁用');
});
