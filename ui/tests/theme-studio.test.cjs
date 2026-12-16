'use strict';
/* T-61 主题工作室前端测试（严格对齐 docs/design/theme-studio-v1.2.md §6.2 七条与 §9 契约）：
 *   1. set-appearance 分区渲染；空态 CTA；默认卡不可删/不可编辑；
 *   2. apply 注入唯一 #pg-theme-override，只含白名单 token；重复 apply 不叠加；重渲染后覆盖层仍在；
 *   3. 预览临时覆盖；取消后 token 快照逐字还原；保存才落盘；
 *   4. 删选中项 → UI 回退默认 + toast；apply 失败保持原主题；
 *   5. 导入失败态（超大/格式/魔数）文案含上限与原因，无半截状态；取消选择无副作用；
 *   6. 冷启恢复：fixture 带 selection 启动 → 首屏前注入覆盖（模拟新 PID 序列）；
 *   7. i18n zh/en 键齐全；CSS 文件无新增字面色值（css-tokens 门槛保持绿）。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const I18N_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'i18n.js'), 'utf8');
const API_MOCK_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'api-mock.js'), 'utf8');
const API_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'api.js'), 'utf8');
const THEME_STUDIO_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'theme-studio.js'), 'utf8');
const SETTINGS_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'settings.js'), 'utf8');
const LAUNCHER_JS = ['modal-host.js','diagnostics.js','mods-packs.js','views-launch.js','launcher.js'].map(f => fs.readFileSync(path.join(ROOT, 'ui', 'js', f), 'utf8')).join('\n');
const VISUAL_OVERLAY_CSS = fs.readFileSync(path.join(ROOT, 'ui', 'css', 'visual-overlay.css'), 'utf8');

/* ==================== 轻量 DOM / 沙箱桩 ==================== */

function makeFakeDocument() {
	const headChildren = [];
	const docAttrs = {};
	const doc = {
		head: {
			children: headChildren,
			appendChild(node) {
				if (!headChildren.includes(node)) headChildren.push(node);
				return node;
			},
		},
		documentElement: {
			setAttribute(k, v) { docAttrs[k] = String(v); },
			getAttribute(k) { return docAttrs[k] !== undefined ? docAttrs[k] : null; },
			removeAttribute(k) { delete docAttrs[k]; },
		},
		createElement(tag) {
			const attrs = {};
			const node = {
				tagName: String(tag || 'div').toUpperCase(),
				id: '',
				textContent: '',
				setAttribute(k, v) {
					attrs[k] = String(v);
					if (k === 'id') node.id = String(v);
				},
				getAttribute(k) { return attrs[k] !== undefined ? attrs[k] : null; },
				remove() {
					const idx = headChildren.indexOf(node);
					if (idx >= 0) headChildren.splice(idx, 1);
				},
			};
			return node;
		},
		querySelectorAll(sel) {
			if (sel === '#pg-theme-override') {
				return headChildren.filter(n => n.id === 'pg-theme-override');
			}
			return [];
		},
		getElementById(id) {
			return headChildren.find(n => n.id === id) || null;
		},
		querySelector(sel) {
			if (sel && sel.startsWith('#')) return doc.getElementById(sel.slice(1));
			return null;
		},
	};
	return doc;
}

function makeFakeElement(id) {
	const attrs = {};
	const listeners = {};
	const el = {
		id: id || '',
		value: '',
		innerHTML: '',
		textContent: '',
		disabled: false,
		hidden: false,
		isConnected: true,
		files: [],
		dataset: {},
		onclick: null,
		onchange: null,
		oninput: null,
		click() { this._clicked = (this._clicked || 0) + 1; },
		setAttribute(k, v) { attrs[k] = String(v); },
		getAttribute(k) { return attrs[k] !== undefined ? attrs[k] : null; },
		addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
		dispatch(ev, arg) { (listeners[ev] || []).forEach(fn => fn(arg)); },
		closest() { return null; },
	};
	return el;
}

function createStudioSandbox(apiOverrides, extraOpts) {
	const opts = extraOpts || {};
	const doc = makeFakeDocument();
	const elements = new Map();
	const getEl = sel => {
		const id = sel.startsWith('#') ? sel.slice(1) : sel;
		if (!elements.has(id)) {
			const el = makeFakeElement(id);
			el.querySelector = getEl;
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
	const themeChanges = [];
	const closed = { count: 0 };
	const stateObj = { config: { selectedThemeProfileId: '' }, instances: [], java: [] };

	const defaultApi = {
		async getThemeProfiles() {
			return { profiles: [], selectedId: '', ignoredCorruptCount: 0 };
		},
		async createThemeProfile(payload) {
			return { profile: { id: 'tp-new-1', ...payload, createdAt: '2026-12-13T00:00:00Z', updatedAt: '2026-12-13T00:00:00Z' } };
		},
		async updateThemeProfile(id, payload) {
			return { profile: { id, ...payload, updatedAt: '2026-12-13T00:00:00Z' } };
		},
		async deleteThemeProfile() {
			return { deleted: true, selectionFallback: false, assetGc: [] };
		},
		async applyThemeProfile(profileId) {
			if (!profileId) return { selectedId: '', tokens: {}, backgroundUrl: '', backgroundMissing: false, fallbackReason: '' };
			return {
				selectedId: profileId,
				tokens: { '--accent': '#ff9900', '--bg': '#111214', '--surface': '#181a1f', '--text': '#ffffff' },
				backgroundUrl: '',
				backgroundMissing: false,
				fallbackReason: '',
			};
		},
		async uploadThemeAsset() {
			return { assetId: 'ta-0123456789abcdef', sha256: 'abc', size: 1234, mime: 'image/png' };
		},
	};

	const ctx = {
		console,
		setTimeout,
		clearTimeout,
		Date,
		Promise,
		URLSearchParams,
		document: doc,
		navigator: { language: 'zh-CN' },
		localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
		SG: {
			apiMode: opts.apiMode || 'live',
			apiToken: 'tok-abc123',
			api: Object.assign({}, defaultApi, apiOverrides || {}),
		},
	};
	ctx.window = ctx;
	vm.createContext(ctx);
	vm.runInContext(I18N_JS, ctx, { filename: 'i18n.js' });
	vm.runInContext(THEME_STUDIO_JS, ctx, { filename: 'theme-studio.js' });

	ctx.SG.themeStudio.__wire({
		openModal(html) { host.html = html; return host; },
		closeModal() { closed.count++; },
		toast(msg) { toasts.push(msg); },
		getState: () => stateObj,
		uiIcon: name => '<svg data-ico="' + name + '"></svg>',
		confirm: opts.confirm || (() => true),
		onThemeChanged: info => themeChanges.push(info),
		readFileBase64: opts.readFileBase64 || (async () => 'iVBORw0KGgo='),
		readFileText: opts.readFileText || (async (file) => String((file && file._text) || '')),
		downloadBlob: opts.downloadBlob || (() => {}),
	});

	return { ctx, doc, host, elements, toasts, themeChanges, closed, stateObj };
}

function loadLiveApi(fetchHandler) {
	const calls = [];
	const doc = makeFakeDocument();
	const ctx = {
		SG: { apiMode: 'live', apiToken: 'tok-live' },
		location: { protocol: 'http:' },
		URLSearchParams,
		console,
		setTimeout,
		clearTimeout,
		Promise,
		document: doc,
		navigator: { language: 'zh-CN' },
		localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
		fetch(url, init) {
			calls.push({ url: String(url), init: init || {} });
			if (fetchHandler) return fetchHandler(String(url), init || {});
			return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, profiles: [], selectedId: '' }) });
		},
	};
	ctx.window = ctx;
	vm.createContext(ctx);
	vm.runInContext(I18N_JS, ctx, { filename: 'i18n.js' });
	vm.runInContext(API_MOCK_JS, ctx, { filename: 'api-mock.js' });
	vm.runInContext(API_JS, ctx, { filename: 'api.js' });
	return { api: ctx.SG.api, calls };
}

/* ==================== §6.2-1: set-appearance 分区、空态 CTA、默认卡只读 ==================== */

test('§6.2-1: 设置页渲染 set-appearance 分区与打开主题工作室入口', async () => {
	const doc = makeFakeDocument();
	let opened = 0;
	const ctx = {
		console,
		document: doc,
		navigator: { language: 'zh-CN' },
		localStorage: { getItem() { return null; }, setItem() {} },
		SG: {
			apiMode: 'live',
			api: {
				getAccounts: async () => ({ accounts: [] }),
				getStorage: async () => ({ instances: 0, cache: 0, logs: 0 }),
				getSources: async () => ({ selected: 'official', sources: [] }),
			},
			skinVisuals: {
				steveSvg: () => '',
				faceThumb: () => '',
				capeThumb: () => '',
			},
			themeStudio: {
				getActiveSummary: () => ({ id: '', name: '松光默认', isDefault: true, backgroundMissing: false }),
			},
		},
	};
	ctx.window = ctx;
	vm.createContext(ctx);
	vm.runInContext(I18N_JS, ctx, { filename: 'i18n.js' });
	vm.runInContext(SETTINGS_JS, ctx, { filename: 'settings.js' });
	ctx.SG.settings.__wire({
		getState: () => ({ config: { maxMemoryMb: 4096, downloadSource: 'official', aiProviders: [] }, java: [] }),
		uiIcon: () => '<svg></svg>',
		openThemeStudio: () => { opened++; },
	});

	const html = await ctx.SG.settings.render();
	assert.match(html, /data-settings-jump="set-appearance"/, '分组导航必须包含 set-appearance');
	assert.match(html, /id="set-appearance"/, '设置页必须渲染 set-appearance 分区');
	assert.match(html, /id="btnOpenThemeStudio"/, '分区必须包含打开主题工作室按钮');
	assert.match(html, /松光默认/, '分区应显示当前激活主题名');

	// 验证点击按钮触发 openThemeStudio
	const btn = makeFakeElement('btnOpenThemeStudio');
	const fakeView = {
		querySelector(sel) { return sel === '#btnOpenThemeStudio' ? btn : null; },
		querySelectorAll() { return []; },
	};
	ctx.SG.settings.bind(fakeView);
	btn.dispatch('click');
	assert.equal(opened, 1, '点击打开主题工作室按钮必须触发 openThemeStudio');
});

test('§6.2-1: 列表空态显示 CTA，内置默认卡不可删除且不可编辑', () => {
	const { ctx } = createStudioSandbox();
	const html = ctx.SG.themeStudio.core.renderProfileListHtml([], '', new Set());

	assert.match(html, /data-theme-id="default" data-theme-builtin="true"/, '必须渲染内置默认卡');
	assert.match(html, /data-theme-edit="default" disabled aria-disabled="true"/, '默认卡编辑按钮必须置灰');
	assert.doesNotMatch(html, /data-theme-delete="default"/, '默认卡绝不能有删除按钮');
	assert.match(html, /id="themeEmptyCta"/, '无用户 profile 时必须渲染空态 CTA');
	assert.match(html, /id="themeBtnCreateFirst"/, '空态必须提供创建第一个主题按钮');

	// 有用户卡时：色板、选中徽记唯一、缺失背景徽记与重新导入入口
	const htmlWithUser = ctx.SG.themeStudio.core.renderProfileListHtml([
		{ id: 'tp-1', name: '森夜<script>', tokens: { accent: '#91d5af', bg: '#101414', surface: '#161d1c', danger: '#ff8e86' }, background: { assetId: 'ta-1', fit: 'cover', dim: 0.35 } },
		{ id: 'tp-2', name: '雪林', tokens: { accent: '#52d1a8', bg: '#0a0f0f', surface: '#121a19', danger: '#ff7b91' }, background: null },
	], 'tp-1', new Set(['tp-1']));

	assert.equal((htmlWithUser.match(/data-theme-active-badge="true"/g) || []).length, 1, '选中徽记必须唯一');
	assert.doesNotMatch(htmlWithUser, /<script>/, '主题名称中的 HTML 必须转义');
	assert.match(htmlWithUser, /data-theme-bg-missing="true"/, '缺失背景图必须标图片缺失徽记');
	assert.match(htmlWithUser, /data-theme-reimport="tp-1"/, '缺失背景图必须给出重新导入入口');
});

/* ==================== §6.2-2: 唯一 #pg-theme-override、白名单、不叠加、重渲染保持 ==================== */

test('§6.2-2: apply 注入唯一 #pg-theme-override、仅含白名单 token、重复 apply 不叠加、重渲染后仍在', () => {
	const { ctx, doc } = createStudioSandbox();
	const core = ctx.SG.themeStudio.core;

	// 混入非法 token 与危险值，必须全部过滤
	const css = core.buildOverrideCss({
		'--accent': '#91d5af',
		'--bg': '#101414',
		'--unknown-custom': '#123456',
		'--surface': '#161d1c; } body { background: red; }',
		'--pg-theme-bg-image': 'url(https://evil.example.com/x.png)',
	}, {
		url: 'http://127.0.0.1:48123/api/theme/assets/ta-abcdef123456',
		fit: 'cover',
		dim: 0.4,
		missing: false,
	});

	assert.match(css, /--accent:\s*#91d5af;/);
	assert.match(css, /--bg:\s*#101414;/);
	assert.doesNotMatch(css, /--unknown-custom/, '非白名单 token 不得注入');
	assert.doesNotMatch(css, /body\s*\{/, '包含注入符号的值必须被拒绝');
	assert.doesNotMatch(css, /evil\.example\.com/, '非本地 loopback 背景 URL 必须被拒绝');
	assert.match(css, /--pg-theme-bg-image:\s*url\(http:\/\/127\.0\.0\.1:48123\/api\/theme\/assets\/ta-abcdef123456\);/);

	// 多次 apply 只替换唯一 #pg-theme-override，不叠加
	ctx.SG.themeStudio.applyResponseToDom({
		selectedId: 'tp-1',
		tokens: { '--accent': '#91d5af', '--bg': '#101414', '--evil': '#ffffff' },
		backgroundUrl: '',
		backgroundMissing: false,
	});
	ctx.SG.themeStudio.applyResponseToDom({
		selectedId: 'tp-2',
		tokens: { '--accent': '#ffaa44', '--bg': '#141110' },
		backgroundUrl: '',
		backgroundMissing: false,
	});

	const nodes = doc.querySelectorAll('#pg-theme-override');
	assert.equal(nodes.length, 1, '重复 apply 后文档内只能有唯一一个 #pg-theme-override');
	assert.match(nodes[0].textContent, /--accent:\s*#ffaa44;/);
	assert.doesNotMatch(nodes[0].textContent, /#91d5af/, '旧主题值必须被替换而不是叠加');
	assert.doesNotMatch(nodes[0].textContent, /--evil/);

	// 模拟视图重渲染意外清空样式节点 → reapplyActive 必须补回
	nodes[0].remove();
	assert.equal(doc.querySelectorAll('#pg-theme-override').length, 0);
	ctx.SG.themeStudio.reapplyActive();
	const restored = doc.querySelectorAll('#pg-theme-override');
	assert.equal(restored.length, 1, '重渲染后 reapplyActive 必须补回唯一覆盖层');
	assert.match(restored[0].textContent, /--accent:\s*#ffaa44;/);

	// launcher.js goTo 必须调用 reapplyActive
	assert.match(LAUNCHER_JS, /SG\.themeStudio\.reapplyActive\(\)/, 'launcher.js 视图切换后必须补回主题覆盖层');
});

/* ==================== §6.2-3: 预览临时覆盖、取消逐字还原、保存才落盘 ==================== */

test('§6.2-3: 编辑器实时预览不落盘，取消逐字还原进入前快照，保存才调创建并应用', async () => {
	let createCalls = 0;
	let applyCalls = 0;
	const { ctx, doc, host } = createStudioSandbox({
		async getThemeProfiles() {
			return {
				profiles: [{ id: 'tp-existing', name: '旧主题', tokens: { accent: '#33aa88', bg: '#111516', surface: '#171d1e', surface2: '#1e2628', border: '#2a373a', text: '#eef4f2', muted: '#8ca09b', danger: '#ff7788' }, background: null }],
				selectedId: 'tp-existing',
				ignoredCorruptCount: 0,
			};
		},
		async createThemeProfile(payload) {
			createCalls++;
			return { profile: { id: 'tp-created', ...payload } };
		},
		async applyThemeProfile(id) {
			applyCalls++;
			return {
				selectedId: id,
				tokens: { '--accent': '#aa66ff', '--bg': '#0c0a14', '--surface': '#151224', '--text': '#f5f2ff' },
				backgroundUrl: '',
				backgroundMissing: false,
			};
		},
	});

	// 先建立进入抽屉前的既有激活态快照
	ctx.SG.themeStudio.applyResponseToDom({
		selectedId: 'tp-existing',
		tokens: { '--accent': '#33aa88', '--bg': '#111516' },
		backgroundUrl: '',
		backgroundMissing: false,
	});
	const beforeSnapshot = doc.getElementById('pg-theme-override').textContent;

	const handle = ctx.SG.themeStudio.open();
	await new Promise(r => setImmediate(r));

	// 点「新建主题」进入编辑态
	host.querySelector('#themeBtnCreate').onclick();
	const accentPicker = host.querySelector('#themeColorPicker_accent');
	accentPicker.value = '#aa66ff';
	accentPicker.oninput();

	const previewText = doc.getElementById('pg-theme-override').textContent;
	assert.notEqual(previewText, beforeSnapshot, '预览必须实时修改覆盖层');
	assert.match(previewText, /--accent:\s*#aa66ff;/);
	assert.equal(createCalls, 0, '预览期间不得调用创建接口');
	assert.equal(applyCalls, 0, '预览期间不得调用 apply 落盘');

	// 点取消 → 逐字还原进入前快照
	host.querySelector('#themeBtnCancel').onclick();
	assert.equal(doc.getElementById('pg-theme-override').textContent, beforeSnapshot, '取消必须逐字还原进入前 token 快照');
	assert.equal(createCalls, 0);
	assert.equal(applyCalls, 0);

	// 再次进入新建 → 填名称并改色 → 点保存才落盘 + apply
	host.querySelector('#themeBtnCreate').onclick();
	host.querySelector('#themeEditName').value = '暮紫新主题';
	host.querySelector('#themeEditName').oninput();
	host.querySelector('#themeColorHex_accent').value = '#aa66ff';
	host.querySelector('#themeColorHex_accent').oninput();
	assert.equal(host.querySelector('#themeBtnSave').disabled, false, '合法草稿应启用保存按钮');

	host.querySelector('#themeBtnSave').onclick();
	await new Promise(r => setImmediate(r));
	assert.equal(createCalls, 1, '保存时必须调用 createThemeProfile');
	assert.equal(applyCalls, 1, '保存成功后必须调用 applyThemeProfile 生效');
	assert.match(doc.getElementById('pg-theme-override').textContent, /--accent:\s*#aa66ff;/);

	handle.dispose();
});

/* ==================== §6.2-4: 删选中项回退默认 + toast；apply 失败保持原主题 ==================== */

test('§6.2-4: 删选中项自动回退内置默认并弹 toast；apply 失败保持原覆盖层不变', async () => {
	const profileA = {
		id: 'tp-a', name: '森林',
		tokens: { accent: '#91d5af', bg: '#101414', surface: '#161d1c', surface2: '#1a2321', border: '#2c3e42', text: '#f0f4f2', muted: '#97a8a2', danger: '#ff8e86' },
		background: null,
	};
	const profileB = { ...profileA, id: 'tp-b', name: '坏掉的备选' };
	const { ctx, doc, host, toasts } = createStudioSandbox({
		async getThemeProfiles() {
			return { profiles: [profileA, profileB], selectedId: 'tp-a', ignoredCorruptCount: 0 };
		},
		async applyThemeProfile(id) {
			if (id === 'tp-b') {
				const err = new Error('apply failed');
				err.status = 500;
				err.payload = { error: 'storage_unavailable', message: '存储不可用' };
				throw err;
			}
			return { selectedId: id, tokens: { '--accent': '#91d5af' }, backgroundUrl: '', backgroundMissing: false };
		},
		async deleteThemeProfile(id) {
			assert.equal(id, 'tp-a');
			return { deleted: true, selectionFallback: true, assetGc: [] };
		},
	});

	ctx.SG.themeStudio.applyResponseToDom({
		selectedId: 'tp-a',
		tokens: { '--accent': '#91d5af', '--bg': '#101414' },
		backgroundUrl: '',
		backgroundMissing: false,
	});
	const originalCss = doc.getElementById('pg-theme-override').textContent;

	const handle = ctx.SG.themeStudio.open();
	await new Promise(r => setImmediate(r));

	// 1) apply 失败：保持原主题与覆盖层逐字不变 + toast
	const listEl = host.querySelector('#themeProfileList');
	listEl.onclick({
		target: {
			closest(sel) {
				if (sel === '[data-theme-select]') return { getAttribute: () => 'tp-b' };
				return null;
			},
		},
	});
	await new Promise(r => setImmediate(r));
	assert.equal(doc.getElementById('pg-theme-override').textContent, originalCss, 'apply 失败不得破坏原主题覆盖层');
	assert.ok(toasts.some(m => m.includes('存储不可用')), 'apply 失败必须给出可操作错误 toast');

	// 2) 删除当前选中项 tp-a：覆盖层移除（回退内置默认）+ toast
	listEl.onclick({
		target: {
			closest(sel) {
				if (sel === '[data-theme-delete]') return { getAttribute: () => 'tp-a' };
				return null;
			},
		},
	});
	await new Promise(r => setImmediate(r));
	assert.equal(doc.getElementById('pg-theme-override'), null, '删除当前选中项必须移除覆盖层回退默认');
	assert.ok(toasts.some(m => m.includes('森林') && m.includes('默认')), '删除选中项必须弹回退默认 toast');

	handle.dispose();
});

/* ==================== §6.2-5: 导入失败态（超大/格式/魔数）与取消无副作用 ==================== */

test('§6.2-5: 图片导入拒绝超大/SVG/魔数不符并展示上限与原因，取消选择零副作用', async () => {
	let uploadCalls = 0;
	const { ctx, host, toasts } = createStudioSandbox({
		async uploadThemeAsset(fileName) {
			uploadCalls++;
			if (fileName === 'fake.png') {
				const err = new Error('bad magic');
				err.status = 400;
				err.payload = { error: 'invalid_image_format', message: '魔数不符' };
				throw err;
			}
			return { assetId: 'ta-good1234', sha256: 'hash', size: 2048, mime: 'image/png' };
		},
	});

	const handle = ctx.SG.themeStudio.open();
	await new Promise(r => setImmediate(r));
	host.querySelector('#themeBtnCreate').onclick();

	const bgInput = host.querySelector('#themeBgFileInput');
	const bgErr = host.querySelector('#themeBgError');
	const clearBtn = host.querySelector('#themeBtnClearBg');
	clearBtn.disabled = true;

	// 1) 取消选择：files 为空，零请求、零报错、零副作用
	bgInput.files = [];
	bgInput.onchange();
	await new Promise(r => setImmediate(r));
	assert.equal(uploadCalls, 0);
	assert.equal(bgErr.textContent, '');
	assert.equal(toasts.length, 0);

	// 2) SVG 格式：前端直接拦截，含格式与 10 MB 上限文案，无半截状态
	bgInput.files = [{ name: 'evil.svg', type: 'image/svg+xml', size: 1024 }];
	bgInput.onchange();
	await new Promise(r => setImmediate(r));
	assert.equal(uploadCalls, 0, 'SVG 不得进入上传');
	assert.match(bgErr.textContent, /PNG \/ JPG \/ WebP/);
	assert.match(bgErr.textContent, /10 MB/);
	assert.equal(clearBtn.disabled, true, '失败不得留下半截背景态');

	// 3) 超大图片（>10 MiB）：拦截且含 10 MB 上限
	bgInput.files = [{ name: 'huge.png', type: 'image/png', size: 11 * 1024 * 1024 }];
	bgInput.onchange();
	await new Promise(r => setImmediate(r));
	assert.equal(uploadCalls, 0, '超大图片不得上传');
	assert.match(bgErr.textContent, /10 MB/);
	assert.equal(clearBtn.disabled, true);

	// 4) 魔数不符（后端 400 invalid_image_format）：提示格式错误，无半截状态
	bgInput.files = [{ name: 'fake.png', type: 'image/png', size: 512 }];
	bgInput.onchange();
	await new Promise(r => setImmediate(r));
	assert.equal(uploadCalls, 1);
	assert.match(bgErr.textContent, /PNG \/ JPG \/ WebP/);
	assert.equal(clearBtn.disabled, true, '魔数被拒后不得残留半截资产状态');

	handle.dispose();
});

/* ==================== §6.2-6: 冷启恢复（新 PID 序列） ==================== */

test('§6.2-6: 冷启 restoreOnBoot 在首屏渲染前按服务端 selection 注入覆盖层，并处理损坏/缺失背景回退', async () => {
	const callOrder = [];
	const { ctx, doc, toasts } = createStudioSandbox({
		async getThemeProfiles() {
			callOrder.push('getThemeProfiles');
			return {
				profiles: [{ id: 'tp-cold-1', name: '冷启主题', tokens: { accent: '#77ddbb' }, background: { assetId: 'ta-bg1', fit: 'cover', dim: 0.45 } }],
				selectedId: 'tp-cold-1',
				ignoredCorruptCount: 2,
			};
		},
		async applyThemeProfile(id) {
			callOrder.push('applyThemeProfile:' + id);
			return {
				selectedId: id,
				tokens: { '--accent': '#77ddbb', '--bg': '#0c1211' },
				backgroundUrl: 'http://127.0.0.1:48123/api/theme/assets/ta-bg1',
				backgroundFit: 'cover',
				backgroundDim: 0.45,
				backgroundMissing: false,
				fallbackReason: '',
			};
		},
	});

	await ctx.SG.themeStudio.restoreOnBoot();
	callOrder.push('goTo:home');

	assert.deepEqual(callOrder, ['getThemeProfiles', 'applyThemeProfile:tp-cold-1', 'goTo:home']);
	const style = doc.getElementById('pg-theme-override');
	assert.ok(style, '冷启必须在首屏前注入 #pg-theme-override');
	assert.match(style.textContent, /--accent:\s*#77ddbb;/);
	assert.match(style.textContent, /--pg-theme-bg-image:\s*url\(http:\/\/127\.0\.0\.1:48123\/api\/theme\/assets\/ta-bg1\);/);
	assert.equal(doc.documentElement.getAttribute('data-pg-theme-bg'), 'true');
	assert.ok(toasts.some(m => m.includes('2') && m.includes('损坏')), '损坏条目计数 >0 必须一次性提示');

	// 背景缺失态：应用仍成功，回退纯色（不设 data-pg-theme-bg）并 toast 一次
	const missingBox = createStudioSandbox({
		async getThemeProfiles() {
			return {
				profiles: [{ id: 'tp-miss', name: '缺图主题', tokens: { accent: '#99ccff' }, background: { assetId: 'ta-gone', fit: 'cover', dim: 0.35 } }],
				selectedId: 'tp-miss',
				ignoredCorruptCount: 0,
			};
		},
		async applyThemeProfile(id) {
			return {
				selectedId: id,
				tokens: { '--accent': '#99ccff', '--bg': '#101418' },
				backgroundUrl: '',
				backgroundMissing: true,
				fallbackReason: '',
			};
		},
	});
	await missingBox.ctx.SG.themeStudio.restoreOnBoot();
	const missStyle = missingBox.doc.getElementById('pg-theme-override');
	assert.ok(missStyle && missStyle.textContent.includes('#99ccff'), '缺图主题的配色仍须生效');
	assert.equal(missingBox.doc.documentElement.getAttribute('data-pg-theme-bg'), null, '缺图时回退纯色不得挂背景层');
	assert.ok(missingBox.toasts.some(m => m.includes('缺失')), '缺图必须提示一次');

	// 核对 launcher.js init() 确实在首次 goTo 前 await restoreOnBoot()
	const initBlock = LAUNCHER_JS.slice(LAUNCHER_JS.indexOf('async function init()'), LAUNCHER_JS.indexOf('function isModDrawerDropTarget'));
	assert.ok(initBlock.indexOf('restoreOnBoot()') > 0 && initBlock.indexOf('restoreOnBoot()') < initBlock.indexOf('goTo('),
		'launcher.js init() 必须在首屏 goTo 前完成 restoreOnBoot');
});

/* ==================== §6.2-7: i18n zh/en 键齐全 & CSS 无新增字面色值 ==================== */

test('§6.2-7: set.appearance* 与 theme.* 中英双语键齐全且互不相同', () => {
	const ctx = {
		SG: {},
		localStorage: { getItem() { return null; }, setItem() {} },
		navigator: { language: 'zh-CN' },
		document: { documentElement: { setAttribute() {} }, querySelectorAll() { return []; } },
	};
	ctx.window = ctx;
	vm.createContext(ctx);
	vm.runInContext(I18N_JS, ctx, { filename: 'i18n.js' });

	const keys = [
		'set.appearanceSection', 'set.appearanceDesc', 'set.appearanceCurrent', 'set.appearanceOpen',
		'theme.title', 'theme.subtitle', 'theme.builtinName', 'theme.builtinDesc',
		'theme.badgeDefault', 'theme.badgeActive', 'theme.badgeBgMissing', 'theme.builtinReadonlyHint',
		'theme.create', 'theme.createFirst', 'theme.resetDefault', 'theme.emptyTitle', 'theme.emptyDesc',
		'theme.edit', 'theme.delete', 'theme.reimportBg', 'theme.createTitle', 'theme.editTitle',
		'theme.previewLiveHint', 'theme.nameLabel', 'theme.contrastLow',
		'theme.token.accent', 'theme.token.bg', 'theme.token.surface', 'theme.token.surface2',
		'theme.token.border', 'theme.token.text', 'theme.token.muted', 'theme.token.danger',
		'theme.bgTitle', 'theme.importBg', 'theme.clearBg', 'theme.applied', 'theme.restoredDefault',
		'theme.deletedFallback', 'theme.corruptIgnored', 'theme.bgMissingToast',
		'theme.errNameRequired', 'theme.errInvalidColor', 'theme.errInvalidFormat', 'theme.errImageTooLarge',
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

test('§6.2-7: CSS token 审计门槛保持绿，且 visual-overlay 新增规则无选择器字面色值', () => {
	const res = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'check-css-tokens.cjs')], { encoding: 'utf8' });
	assert.equal(res.status, 0, 'check-css-tokens.cjs 必须退出 0：\n' + res.stdout + res.stderr);

	const tail = VISUAL_OVERLAY_CSS.slice(VISUAL_OVERLAY_CSS.indexOf('T-61 Theme Studio runtime background'));
	assert.ok(tail.length > 0, 'visual-overlay.css 应包含主题背景层规则');
	assert.doesNotMatch(tail, /#[0-9a-fA-F]{3,8}\b/, 'visual-overlay.css 新增背景规则不得含字面色值');
});

/* ==================== §9 API 契约核对 ==================== */

test('§9 API 契约: api.js 六个主题方法路由、方法与请求体形状完全对齐设计文档', async () => {
	const { api, calls } = loadLiveApi();

	await api.getThemeProfiles();
	assert.equal(calls[0].url, '/api/theme/profiles');
	assert.equal(calls[0].init.method || 'GET', 'GET');

	await api.createThemeProfile({ name: '森夜', schemaVersion: 1, mode: 'single', tokens: { accent: '#91d5af' } });
	assert.equal(calls[1].url, '/api/theme/profiles');
	assert.equal(calls[1].init.method, 'POST');

	await api.updateThemeProfile('tp-1', { name: '森夜2' });
	assert.equal(calls[2].url, '/api/theme/profiles/tp-1');
	assert.equal(calls[2].init.method, 'PUT');

	await api.deleteThemeProfile('tp-1');
	assert.equal(calls[3].url, '/api/theme/profiles/tp-1');
	assert.equal(calls[3].init.method, 'DELETE');

	await api.applyThemeProfile('tp-1');
	assert.equal(calls[4].url, '/api/theme/apply');
	assert.equal(calls[4].init.method, 'POST');
	assert.deepEqual(JSON.parse(calls[4].init.body), { profileId: 'tp-1' });

	await api.uploadThemeAsset('bg.png', 'AAAA');
	assert.equal(calls[5].url, '/api/theme/assets');
	assert.equal(calls[5].init.method, 'POST');
	assert.deepEqual(JSON.parse(calls[5].init.body), { fileName: 'bg.png', base64: 'AAAA' });
});

/* ==================== T-63 F1 / F2 专项回归测试 ==================== */

test('T-63 F1 api: _req 默认带超时中止，挂起 fetch 或挂起响应体均抛出 request_timeout', async () => {
	let capturedSignal = null;
	const doc = makeFakeDocument();
	const ctx = {
		SG: { apiMode: 'live', apiToken: 'tok-live' },
		location: { protocol: 'http:' },
		URLSearchParams,
		AbortController,
		AbortSignal,
		console,
		setTimeout,
		clearTimeout,
		Promise,
		document: doc,
		navigator: { language: 'zh-CN' },
		localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
		fetch(url, init) {
			capturedSignal = init && init.signal;
			if (String(url).includes('/api/theme/apply')) {
				// 响应头回来 200，但响应体 res.json() 挂起
				return Promise.resolve({
					ok: true,
					status: 200,
					json: () => new Promise(() => {}),
				});
			}
			// 整条 fetch 挂起，直到 AbortSignal 触发中止
			return new Promise((_, reject) => {
				if (capturedSignal) {
					capturedSignal.addEventListener('abort', () => {
						const err = new Error('The operation was aborted');
						err.name = 'AbortError';
						reject(err);
					}, { once: true });
				}
			});
		},
	};
	ctx.window = ctx;
	vm.createContext(ctx);
	vm.runInContext(I18N_JS, ctx, { filename: 'i18n.js' });
	vm.runInContext(API_MOCK_JS, ctx, { filename: 'api-mock.js' });
	vm.runInContext(API_JS, ctx, { filename: 'api.js' });

	// 1) fetch 本身挂起 → 超时中止
	await assert.rejects(
		() => ctx.SG.api.createThemeProfile({ name: '超时测试' }, { timeoutMs: 25 }),
		err => err && err.isTimeout === true && err.code === 'request_timeout',
		'挂起 fetch 必须在超时后抛 request_timeout'
	);
	assert.equal(capturedSignal && capturedSignal.aborted, true, '超时必须真正 abort 底层 signal');

	// 2) 响应体 res.json() 挂起 → 同样在超时后中止
	await assert.rejects(
		() => ctx.SG.api.applyThemeProfile('tp-1', { timeoutMs: 25 }),
		err => err && err.isTimeout === true && err.code === 'request_timeout',
		'挂起响应体也必须在超时后抛 request_timeout'
	);
});

test('T-63 F1 drawer: 保存/应用超时后展示明确可重试错误、按钮复位可再点；连续两次编辑保存不卡死且工具栏恢复可用', async () => {
	let updateAttempts = 0;
	let applyAttempts = 0;
	const profile = {
		id: 'tp-edit',
		name: '连保测试',
		tokens: { accent: '#12d18b', bg: '#0b1026', surface: '#1b2340', surface2: '#232c52', border: '#3b4a8a', text: '#f2f5ff', muted: '#9aa7d6', danger: '#ff5c7a' },
		background: null,
	};
	const { ctx, host, toasts } = createStudioSandbox({
		async getThemeProfiles() {
			return { profiles: [profile], selectedId: profile.id, ignoredCorruptCount: 0 };
		},
		async updateThemeProfile(id, payload) {
			updateAttempts++;
			if (updateAttempts === 1) {
				const err = new Error('timeout');
				err.isTimeout = true;
				err.code = 'request_timeout';
				throw err;
			}
			profile.tokens = { ...payload.tokens };
			profile.name = payload.name;
			return { profile: { ...profile } };
		},
		async applyThemeProfile(id) {
			applyAttempts++;
			return {
				selectedId: id,
				tokens: { '--accent': profile.tokens.accent, '--bg': profile.tokens.bg },
				backgroundUrl: '',
				backgroundMissing: false,
			};
		},
	});

	const handle = ctx.SG.themeStudio.open();
	await new Promise(r => setImmediate(r));

	// 进入编辑 → 第一次保存模拟超时
	host.querySelector('#themeProfileList').onclick({
		target: { closest: sel => sel === '[data-theme-edit]' ? { getAttribute: () => profile.id, disabled: false } : null },
	});
	host.querySelector('#themeColorHex_accent').value = '#ffb020';
	host.querySelector('#themeColorHex_accent').oninput();
	host.querySelector('#themeBtnSave').onclick();
	await new Promise(r => setImmediate(r));

	assert.equal(updateAttempts, 1);
	assert.equal(host.querySelector('#themeBtnSave').disabled, false, '超时后保存按钮必须复位为可重试，绝不永久 disabled');
	assert.match(host.querySelector('#themeSaveError').textContent, /超时/, '超时后必须展示明确错误文案');
	assert.ok(toasts.some(m => m.includes('超时')));

	// 立即重试保存（第 2 次 attempt 成功）→ 退出编辑回列表，工具栏按钮必须恢复可用
	host.querySelector('#themeBtnSave').onclick();
	await new Promise(r => setImmediate(r));
	assert.equal(updateAttempts, 2);
	assert.equal(applyAttempts, 1);
	assert.equal(host.querySelector('#themeBtnCreate').disabled, false, '保存回列表后新建按钮必须可用');
	assert.equal(host.querySelector('#themeBtnResetDefault').disabled, false, '保存回列表后恢复默认按钮必须可用');

	// 同会话连续第 2 轮「编辑改回 → 保存」：不得卡死
	host.querySelector('#themeProfileList').onclick({
		target: { closest: sel => sel === '[data-theme-edit]' ? { getAttribute: () => profile.id, disabled: false } : null },
	});
	host.querySelector('#themeColorHex_accent').value = '#12d18b';
	host.querySelector('#themeColorHex_accent').oninput();
	host.querySelector('#themeBtnSave').onclick();
	await new Promise(r => setImmediate(r));
	assert.equal(updateAttempts, 3, '连续第 2 轮编辑保存必须正常抵达服务端');
	assert.equal(applyAttempts, 2, '连续第 2 轮编辑保存后必须正常 apply');
	assert.equal(host.querySelector('#themeBtnCreate').disabled, false);

	// 核对 launcher.js onThemeChanged 不再在设置页调用 goTo('settings')（避免误触发 _modalAborters 销毁抽屉）
	const wireIdx = LAUNCHER_JS.indexOf('SG.themeStudio.__wire(');
	const wireBlock = LAUNCHER_JS.slice(wireIdx, wireIdx + 900);
	assert.doesNotMatch(wireBlock, /void\s+goTo\(\s*'settings'\s*\)/, 'onThemeChanged 不得调用 goTo(settings) 误销毁打开中的抽屉');

	handle.dispose();
});

test('T-63 F2 drawer: 列表加载完成前禁用创建/恢复默认入口，且列表到达时清除任何残留预览覆盖', async () => {
	let resolveProfiles;
	const { ctx, doc, host } = createStudioSandbox({
		getThemeProfiles() {
			return new Promise(r => { resolveProfiles = r; });
		},
	});

	const handle = ctx.SG.themeStudio.open();
	const createBtn = host.querySelector('#themeBtnCreate');
	const resetBtn = host.querySelector('#themeBtnResetDefault');

	// 1) 列表加载中：创建与恢复默认按钮必须禁用，点击不会抢跑进编辑器或注入预览
	assert.equal(createBtn.disabled, true, '列表未加载完成前「新建主题」必须禁用');
	assert.equal(resetBtn.disabled, true, '列表未加载完成前「恢复默认」必须禁用');
	createBtn.onclick();
	assert.equal(doc.getElementById('pg-theme-override'), null, '加载中点击新建不得注入预览覆盖层');

	// 2) 列表到达：按钮解除禁用，列表渲染完成且无任何预览覆盖残留
	resolveProfiles({ profiles: [], selectedId: '', ignoredCorruptCount: 0 });
	await new Promise(r => setImmediate(r));
	assert.equal(createBtn.disabled, false, '列表到达后「新建主题」必须启用');
	assert.equal(doc.getElementById('pg-theme-override'), null, '列表到达后默认主题不应有任何残留预览覆盖层');

	// 3) i18n 超时文案中英双语均存在
	ctx.SG.setLocale('zh');
	const zh = ctx.SG.t('theme.errRequestTimeout');
	ctx.SG.setLocale('en');
	const en = ctx.SG.t('theme.errRequestTimeout');
	assert.notEqual(zh, 'theme.errRequestTimeout');
	assert.notEqual(en, 'theme.errRequestTimeout');
	assert.notEqual(zh, en);

	handle.dispose();
});

test('T-81 快路径竞态：0ms 快速点击创建强制 await 列表就绪 + 防重入，晚到列表绝不覆盖编辑器', async () => {
	let resolveInitial;
	let resolveLateReload;
	let calls = 0;
	const { ctx, doc, host } = createStudioSandbox({
		getThemeProfiles() {
			calls++;
			if (calls === 1) return new Promise(r => { resolveInitial = r; });
			return new Promise(r => { resolveLateReload = r; });
		},
	});

	const handle = ctx.SG.themeStudio.open();
	const body = host.querySelector('#themeStudioBody');
	const toolbar = host.querySelector('#themeListToolbar');

	// 1) 0ms 极快路径：列表仍在途时直接触发 enterEditor，连续触发两次验证防重入
	const firstOpen = handle.enterEditor(null, false);
	const secondOpen = handle.enterEditor(null, false);
	assert.equal(await secondOpen, false, '排队等待列表就绪期间的并发重入必须返回 false');
	assert.equal(handle.getState().hasPendingOpen, true, '必须记录 pendingEditorOpen 等待列表就绪');
	assert.equal(handle.getState().mode, 'list', '列表未就绪前不得抢跑切入编辑态');
	assert.equal(doc.getElementById('pg-theme-override'), null, '列表未就绪前不得提前注入预览覆盖');

	// 列表到达：必须无缝进入编辑器而非被 renderList() 覆盖
	resolveInitial({ profiles: [], selectedId: '', ignoredCorruptCount: 0 });
	assert.equal(await firstOpen, true, '列表就绪后排队中的 enterEditor 必须成功进入编辑器');
	assert.equal(handle.getState().mode, 'editor', '列表到达后应停留在编辑态');
	assert.equal(handle.getState().hasPendingOpen, false);
	assert.equal(toolbar.hidden, true, '编辑态工具栏应隐藏');
	assert.match(body.innerHTML, /id="themeEditName"/, '编辑器 DOM 必须保持存在，不得被列表渲染覆盖');

	// 2) 编辑期间发生晚到 reload() 完成：绝对不能覆盖正在编辑的表单
	const latePromise = handle.reload();
	resolveLateReload({ profiles: [{ id: 'tp-other', name: '远端新增', tokens: {} }], selectedId: '', ignoredCorruptCount: 0 });
	await latePromise;
	assert.equal(handle.getState().mode, 'editor', '晚到的列表刷新不得把编辑态打回列表');
	assert.match(body.innerHTML, /id="themeEditName"/, '晚到的列表刷新不得覆盖编辑器内容');

	// 3) 退出编辑回到列表后，对 #themeBtnCreate 0ms 连续双击：防重入保证预览快照不被二次覆盖，取消后精准还原
	host.querySelector('#themeBtnCancel').onclick();
	assert.equal(handle.getState().mode, 'list');
	assert.equal(doc.getElementById('pg-theme-override'), null, '取消后默认主题无残留覆盖');

	const createBtn = host.querySelector('#themeBtnCreate');
	assert.equal(createBtn.disabled, false);
	createBtn.onclick();
	createBtn.onclick();
	await new Promise(r => setImmediate(r));
	assert.equal(handle.getState().mode, 'editor');
	assert.ok(doc.getElementById('pg-theme-override'), '进入编辑器后应注入预览覆盖');

	host.querySelector('#themeBtnCancel').onclick();
	assert.equal(handle.getState().mode, 'list');
	assert.equal(doc.getElementById('pg-theme-override'), null, '0ms 双击新建后取消仍必须逐字还原进入前快照');

	handle.dispose();

	// 4) 排队等待期间抽屉关闭（dispose）→ 晚到列表不得把编辑器复活
	let resolveDisposed;
	const sb2 = createStudioSandbox({
		getThemeProfiles() {
			return new Promise(r => { resolveDisposed = r; });
		},
	});
	const h2 = sb2.ctx.SG.themeStudio.open();
	const pendingP = h2.enterEditor(null, false);
	h2.dispose();
	resolveDisposed({ profiles: [], selectedId: '', ignoredCorruptCount: 0 });
	assert.equal(await pendingP, false, '抽屉销毁后排队中的 enterEditor 必须中止');
	assert.equal(sb2.doc.getElementById('pg-theme-override'), null);
});

test('T-89-1: 亮/暗成对模式最小 UI（模式切换、双套 8 色独立编辑预览、跨方案校验与保存契约）', async () => {
	let savedPayload = null;
	const applyCalls = [];
	const { ctx, doc, host } = createStudioSandbox({
		async getThemeProfiles() {
			return { profiles: [], selectedId: '', ignoredCorruptCount: 0 };
		},
		async createThemeProfile(payload) {
			savedPayload = payload;
			return { profile: { id: 'tp-pair-1', ...payload } };
		},
		async applyThemeProfile(id, opts) {
			applyCalls.push({ id, opts: opts || null });
			const isLight = opts && opts.variant === 'light';
			return {
				selectedId: id,
				variant: isLight ? 'light' : 'dark',
				tokens: isLight ? { '--accent': '#0a7c5a', '--bg': '#f4f7f6' } : { '--accent': '#12d18b', '--bg': '#0a0f0f' },
				backgroundUrl: '',
				backgroundMissing: false,
			};
		},
	});

	const handle = ctx.SG.themeStudio.open();
	await new Promise(r => setImmediate(r));
	await handle.enterEditor(null, false);

	const nameInput = host.querySelector('#themeEditName');
	nameInput.value = '晨雾松林';
	nameInput.oninput();

	// 1) 切换到亮/暗成对模式：显示暗/亮切换页签
	const pairBtn = host.querySelector('#themeModePair');
	const variantTabs = host.querySelector('#themeVariantTabs');
	pairBtn.onclick();
	assert.equal(variantTabs.hidden, false, '切到 pair 模式后必须显示暗/亮方案切换栏');

	// 2) 在暗色方案修改主色，切到亮色方案应独立显示亮色默认并设置 html[data-theme-variant="light"]
	host.querySelector('#themeColorHex_accent').value = '#12d18b';
	host.querySelector('#themeColorHex_accent').oninput();

	host.querySelector('#themeVariantLight').onclick();
	assert.equal(doc.documentElement.getAttribute('data-theme-variant'), 'light', '预览亮色方案时必须标记 data-theme-variant="light"');
	assert.equal(host.querySelector('#themeColorHex_accent').value, ctx.SG.themeStudio.core.DEFAULT_LIGHT_SEMANTIC_TOKENS.accent);

	// 3) 亮色方案填非法 hex 后切回暗色页签：跨方案校验必须阻断保存并提示另一套存在错误
	host.querySelector('#themeColorHex_accent').value = 'not-a-hex';
	host.querySelector('#themeColorHex_accent').oninput();
	host.querySelector('#themeVariantDark').onclick();
	assert.equal(host.querySelector('#themeBtnSave').disabled, true, '亮色方案含非法颜色时切回暗色页签也不得允许保存');
	assert.equal(host.querySelector('#themeOtherVariantError').hidden, false);

	// 4) 切回亮色修正合法 hex 并保存：payload 携带 schemaVersion=2, mode="pair", tokens + lightTokens
	host.querySelector('#themeVariantLight').onclick();
	host.querySelector('#themeColorHex_accent').value = '#0a7c5a';
	host.querySelector('#themeColorHex_accent').oninput();
	assert.equal(host.querySelector('#themeBtnSave').disabled, false);

	host.querySelector('#themeBtnSave').onclick();
	await new Promise(r => setImmediate(r));
	assert.ok(savedPayload);
	assert.equal(savedPayload.schemaVersion, 2);
	assert.equal(savedPayload.mode, 'pair');
	assert.equal(savedPayload.tokens.accent, '#12d18b');
	assert.equal(savedPayload.lightTokens.accent, '#0a7c5a');

	// 5) 列表卡展示成对徽记与快捷切换按钮，点击透传 variant
	const body = host.querySelector('#themeStudioBody');
	assert.match(body.innerHTML, /data-theme-pair-badge="true"/);
	assert.match(body.innerHTML, /data-theme-toggle-variant="tp-pair-1"/);
	host.querySelector('#themeProfileList').onclick({
		target: {
			closest(sel) {
				if (sel === '[data-theme-toggle-variant]') {
					return {
						getAttribute(k) {
							if (k === 'data-theme-toggle-variant') return 'tp-pair-1';
							if (k === 'data-next-variant') return 'light';
							return null;
						},
					};
				}
				return null;
			},
		},
	});
	await new Promise(r => setImmediate(r));
	assert.equal(applyCalls[applyCalls.length - 1].id, 'tp-pair-1');
	assert.equal(applyCalls[applyCalls.length - 1].opts && applyCalls[applyCalls.length - 1].opts.variant, 'light');

	handle.dispose();
});

test('T-89-2: .pgtheme 导出下载与导入严格校验（失败明确提示零请求，合法包正常导入）', async () => {
	const downloads = [];
	const importCalls = [];
	const existing = {
		id: 'tp-exp-1',
		name: '松林夜色',
		schemaVersion: 2,
		mode: 'pair',
		activeVariant: 'dark',
		tokens: { accent: '#4dd8a8', bg: '#0a0f0f', surface: '#121a19', surface2: '#172120', border: '#25302e', text: '#f1f6f4', muted: '#849a93', danger: '#ff7b91' },
		lightTokens: { accent: '#0f9f75', bg: '#f4f7f6', surface: '#ffffff', surface2: '#ebf1ef', border: '#cbd8d4', text: '#10211d', muted: '#556e67', danger: '#d93855' },
		background: null,
	};
	const { ctx, host, toasts } = createStudioSandbox({
		async getThemeProfiles() {
			return { profiles: [existing], selectedId: '', ignoredCorruptCount: 0 };
		},
		async exportThemePackage() {
			const err = new Error('not_found');
			err.status = 404;
			throw err;
		},
		async importThemePackage(fileName, content) {
			importCalls.push({ fileName, content });
			const parsed = JSON.parse(content);
			return { profile: { id: 'tp-imp-1', ...parsed } };
		},
	}, {
		downloadBlob(blob, fileName) { downloads.push({ blob, fileName }); },
	});

	const handle = ctx.SG.themeStudio.open();
	await new Promise(r => setImmediate(r));

	// 1) 点击卡片导出：后端 404 时优雅降级为前端 serializePgTheme 下载，且内容可 round-trip 通过校验
	host.querySelector('#themeProfileList').onclick({
		target: { closest: sel => sel === '[data-theme-export]' ? { getAttribute: () => 'tp-exp-1' } : null },
	});
	await new Promise(r => setImmediate(r));
	assert.equal(downloads.length, 1);
	assert.match(downloads[0].fileName, /\.pgtheme$/);
	const exportedText = ctx.SG.themeStudio.core.serializePgTheme(existing);
	const roundTrip = ctx.SG.themeStudio.core.parseAndValidatePgTheme(exportedText);
	assert.equal(roundTrip.ok, true);
	assert.equal(roundTrip.payload.mode, 'pair');
	assert.equal(roundTrip.payload.lightTokens.accent, '#0f9f75');

	// 2) 导入非法扩展名 → 前端直接拦截，显示 #themePkgError 且零请求
	const pkgInput = host.querySelector('#themePkgFileInput');
	const pkgErr = host.querySelector('#themePkgError');
	pkgInput.files = [{ name: 'bad.txt', size: 120, _text: exportedText }];
	pkgInput.onchange();
	await new Promise(r => setImmediate(r));
	assert.equal(importCalls.length, 0);
	assert.equal(pkgErr.hidden, false);
	assert.match(pkgErr.textContent, /\.pgtheme/);

	// 3) 导入损坏 JSON / 注入非法 token → 前端直接拦截，零请求
	pkgInput.files = [{ name: 'broken.pgtheme', size: 100, _text: '{broken json' }];
	pkgInput.onchange();
	await new Promise(r => setImmediate(r));
	assert.equal(importCalls.length, 0);
	assert.match(pkgErr.textContent, /JSON/);

	const evilPkg = JSON.stringify({
		format: 'pineglow-theme',
		schemaVersion: 1,
		name: '恶意包',
		mode: 'single',
		tokens: { accent: '#4dd8a8', bg: '#0a0f0f', surface: '#121a19', surface2: '#172120', border: '#25302e', text: '#f1f6f4', muted: '#849a93', evil: 'url(http://evil)' },
	});
	pkgInput.files = [{ name: 'evil.pgtheme', size: evilPkg.length, _text: evilPkg }];
	pkgInput.onchange();
	await new Promise(r => setImmediate(r));
	assert.equal(importCalls.length, 0, '含未知键或非法值的 .pgtheme 绝不能发往服务端');
	assert.equal(pkgErr.hidden, false);

	// 4) 导入合法 .pgtheme → 调 importThemePackage、清空错误并入列表
	pkgInput.files = [{ name: 'forest.pgtheme', size: exportedText.length, _text: exportedText }];
	pkgInput.onchange();
	await new Promise(r => setImmediate(r));
	assert.equal(importCalls.length, 1);
	assert.equal(pkgErr.hidden, true);
	assert.ok(toasts.some(m => m.includes('松林夜色')));

	handle.dispose();
});

test('T-89-3: api.js 主题二期端点契约（export/import/apply variant）与中英 i18n 完整', async () => {
	const { api, calls } = loadLiveApi(async (url) => {
		if (String(url).endsWith('/export')) {
			return {
				ok: true,
				status: 200,
				headers: { get: k => k === 'Content-Disposition' ? 'attachment; filename="forest.pgtheme"' : '' },
				async blob() { return { size: 123 }; },
			};
		}
		return {
			ok: true,
			status: 200,
			async json() {
				if (String(url).endsWith('/import')) return { profile: { id: 'tp-i', name: 'Forest' } };
				return { selectedId: 'tp-1', variant: 'light', tokens: { '--accent': '#0f9f75' } };
			},
		};
	});

	const exp = await api.exportThemePackage('tp-1');
	assert.equal(exp.fileName, 'forest.pgtheme');
	const imp = await api.importThemePackage('forest.pgtheme', '{"format":"pineglow-theme"}');
	assert.equal(imp.profile.id, 'tp-i');
	const applied = await api.applyThemeProfile('tp-1', { variant: 'light' });
	assert.equal(applied.variant, 'light');

	assert.match(calls[0].url, /\/api\/theme\/profiles\/tp-1\/export$/);
	assert.equal(calls[1].init.method, 'POST');
	assert.match(calls[1].url, /\/api\/theme\/import$/);
	assert.deepEqual(JSON.parse(calls[1].init.body), { fileName: 'forest.pgtheme', content: '{"format":"pineglow-theme"}' });
	assert.deepEqual(JSON.parse(calls[2].init.body), { profileId: 'tp-1', variant: 'light' });

	// 中英 i18n 键齐全
	const sb = createStudioSandbox();
	const keys = [
		'theme.modeLabel', 'theme.modeSingle', 'theme.modePair',
		'theme.variantDark', 'theme.variantLight', 'theme.badgePair',
		'theme.exportPkg', 'theme.importPkg', 'theme.errPkgFormat', 'theme.errPkgTokens',
	];
	for (const k of keys) {
		sb.ctx.SG.setLocale('zh');
		const zh = sb.ctx.SG.t(k);
		sb.ctx.SG.setLocale('en');
		const en = sb.ctx.SG.t(k);
		assert.notEqual(zh, k, `中文缺失 ${k}`);
		assert.notEqual(en, k, `英文缺失 ${k}`);
		assert.notEqual(zh, en, `中英文相同 ${k}`);
	}
});
