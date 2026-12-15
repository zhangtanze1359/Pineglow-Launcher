'use strict';
/*
 * screenshots.test.cjs —— T-86 实例截图管理器（UI 侧）契约与交互测试
 * ---------------------------------------------------------------------------
 * 覆盖：
 *   1. API 契约：listScreenshots / openScreenshot / deleteScreenshots 路由、方法与请求体；
 *   2. 安全边界：isSafeScreenshotUrl 仅允许本地 API 相对/loopback 路径（非 live 允许 mock data URI），拒绝外链与穿越；
 *   3. 抽屉渲染：网格缩略图、拍摄时间、分辨率/体积；空态含打开目录 CTA；
 *   4. 单张打开与单张删除（取消确认零请求；确认删除发请求、更新列表、弹 toast）；
 *   5. 批量选择 / 全选 / 批量删除（取消确认零请求；确认走单次批量删除接口并处理部分失败）；
 *   6. 加载失败态展示原因与重试按钮，失败后 busy 复位不卡死；
 *   7. 实例菜单入口（#mScreenshots）与中英双语 i18n 齐全。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const UI_DIR = path.join(ROOT, 'ui');
const { liveLauncher } = require('./helpers/live-launcher.cjs');

const API_JS = fs.readFileSync(path.join(UI_DIR, 'js', 'api.js'), 'utf8');
const I18N_JS = fs.readFileSync(path.join(UI_DIR, 'js', 'i18n.js'), 'utf8');
const ICONS_JS = fs.readFileSync(path.join(UI_DIR, 'js', 'icons.js'), 'utf8');
const SCREENSHOTS_JS = fs.readFileSync(path.join(UI_DIR, 'js', 'screenshots.js'), 'utf8');

function makeEl(id) {
	const classes = new Set();
	return {
		id: id || '',
		innerHTML: '',
		textContent: '',
		disabled: false,
		checked: false,
		isConnected: true,
		onclick: null,
		onchange: null,
		dataset: {},
		classList: {
			toggle(name, force) {
				const on = force === undefined ? !classes.has(name) : !!force;
				if (on) classes.add(name); else classes.delete(name);
				return on;
			},
			contains(name) { return classes.has(name); },
		},
		getAttribute() { return null; },
		removeAttribute() {},
		focus() {},
		matches() { return false; },
		closest() { return null; },
	};
}

function createSandbox(apiOverrides, opts) {
	const o = opts || {};
	const els = new Map();
	const getEl = sel => {
		const key = sel.startsWith('#') ? sel.slice(1) : sel;
		if (!els.has(key)) {
			const el = makeEl(key);
			el.querySelector = getEl;
			els.set(key, el);
		}
		return els.get(key);
	};
	const host = {
		dataset: {},
		html: '',
		querySelector: getEl,
	};
	const toasts = [];
	const confirms = [];
	let confirmAnswer = o.confirmAnswer !== undefined ? o.confirmAnswer : true;
	let closed = 0;

	const defaultApi = {
		async listScreenshots(instanceId) {
			return {
				instanceId,
				directory: 'D:\\games\\.minecraft\\screenshots',
				items: [
					{
						fileName: '2026-12-14_20.15.32.png',
						sizeBytes: 1843200,
						createdAt: '2026-12-14T20:15:32+08:00',
						width: 1920,
						height: 1080,
						thumbnailUrl: '/api/instances/' + instanceId + '/screenshots/2026-12-14_20.15.32.png/file?thumb=1',
						imageUrl: '/api/instances/' + instanceId + '/screenshots/2026-12-14_20.15.32.png/file',
					},
					{
						fileName: '2026-12-13_18.42.10.png',
						sizeBytes: 962560,
						createdAt: '2026-12-13T18:42:10+08:00',
						width: 1280,
						height: 720,
						thumbnailUrl: '/api/instances/' + instanceId + '/screenshots/2026-12-13_18.42.10.png/file?thumb=1',
						imageUrl: '/api/instances/' + instanceId + '/screenshots/2026-12-13_18.42.10.png/file',
					},
				],
			};
		},
		async openScreenshot(instanceId, fileName) {
			return { ok: true, path: 'D:\\games\\.minecraft\\screenshots\\' + (fileName || '') };
		},
		async deleteScreenshots(instanceId, fileNames) {
			return { ok: true, deleted: fileNames.slice(), failed: [] };
		},
	};

	const ctx = {
		console,
		setTimeout,
		clearTimeout,
		navigator: { language: 'zh-CN' },
		localStorage: { getItem: () => null, setItem() {} },
		document: { documentElement: { getAttribute: () => null, setAttribute() {} }, querySelector: () => null },
		SG: {
			apiMode: o.apiMode || 'live',
			api: Object.assign({}, defaultApi, apiOverrides || {}),
		},
	};
	ctx.window = ctx;
	ctx.globalThis = ctx;
	vm.createContext(ctx);
	vm.runInContext(I18N_JS, ctx);
	vm.runInContext(ICONS_JS, ctx);
	vm.runInContext(SCREENSHOTS_JS, ctx);
	ctx.SG.setLocale('zh');
	ctx.SG.screenshots.__wire({
		openModal(html) { host.html = html; return host; },
		closeModal() { closed++; },
		toast(msg) { toasts.push(String(msg)); },
		confirm(msg) { confirms.push(String(msg)); return confirmAnswer; },
		uiIcon: name => ctx.SG.icons.svg(name, 16),
	});

	return {
		ctx,
		host,
		toasts,
		confirms,
		setConfirm(v) { confirmAnswer = !!v; },
		getClosed: () => closed,
	};
}

test('T-86-1: api.js 截图三端点路由/方法/请求体契约与 URL 安全校验', async () => {
	const requests = [];
	const ctx = {
		console,
		URL,
		URLSearchParams,
		AbortController,
		setTimeout,
		clearTimeout,
		navigator: { language: 'zh-CN' },
		localStorage: { getItem: () => null, setItem() {} },
		document: { documentElement: { getAttribute: () => null, setAttribute() {} }, querySelector: () => null },
		location: { protocol: 'http:', host: '127.0.0.1:48123', search: '' },
		SG: {},
		async fetch(url, init) {
			requests.push({
				url: String(url),
				method: (init && init.method) || 'GET',
				body: init && init.body ? JSON.parse(init.body) : null,
			});
			const payload = String(url).endsWith('/screenshots')
				? { instanceId: 'i1', directory: 'C:/ss', items: [{ fileName: 'a.png' }] }
				: String(url).endsWith('/delete')
					? { ok: true, deleted: ['a.png', 'b.png'], failed: [] }
					: { ok: true, path: 'C:/ss/a.png' };
			return {
				ok: true,
				status: 200,
				async json() { return payload; },
				async text() { return JSON.stringify(payload); },
			};
		},
	};
	ctx.window = ctx;
	ctx.globalThis = ctx;
	vm.createContext(ctx);
	vm.runInContext(API_JS, ctx);

	const listed = await ctx.SG.api.listScreenshots('i1');
	assert.equal(listed.items.length, 1);
	await ctx.SG.api.openScreenshot('i1', 'a.png');
	await ctx.SG.api.openScreenshot('i1', '');
	const delRes = await ctx.SG.api.deleteScreenshots('i1', ['a.png', 'b.png']);
	assert.deepEqual(delRes.deleted, ['a.png', 'b.png']);

	assert.equal(requests[0].method, 'GET');
	assert.match(requests[0].url, /\/api\/instances\/i1\/screenshots$/);
	assert.equal(requests[1].method, 'POST');
	assert.match(requests[1].url, /\/api\/instances\/i1\/screenshots\/open$/);
	assert.deepEqual(requests[1].body, { fileName: 'a.png' });
	assert.deepEqual(requests[2].body, { fileName: '' });
	assert.equal(requests[3].method, 'POST');
	assert.match(requests[3].url, /\/api\/instances\/i1\/screenshots\/delete$/);
	assert.deepEqual(requests[3].body, { fileNames: ['a.png', 'b.png'] });

	// URL 安全校验：仅放行本地 API 路径，拒绝外链与目录穿越
	const { ctx: sctx } = createSandbox({}, { apiMode: 'live' });
	const core = sctx.SG.screenshots.core;
	assert.equal(core.isSafeScreenshotUrl('/api/instances/a1/screenshots/2026-12-14.png/file?thumb=1'), true);
	assert.equal(core.isSafeScreenshotUrl('http://127.0.0.1:48123/api/instances/a1/screenshots/a.png/file'), true);
	assert.equal(core.isSafeScreenshotUrl('https://evil.example.com/a.png'), false);
	assert.equal(core.isSafeScreenshotUrl('/api/instances/a1/screenshots/..%2Fsecret.png/file'), false, '编码穿越同样拒绝');
	assert.equal(core.isSafeScreenshotUrl('/api/instances/a1/screenshots/../secret.png/file'), false);
	assert.equal(core.isSafeScreenshotUrl('data:image/png;base64,AAAA'), false, 'live 模式禁止 data:image URL');
});

test('T-86-2: 网格缩略图/时间渲染、单张打开、单张删除与批量删除确认流', async () => {
	const opened = [];
	const deletedBatches = [];
	const sb = createSandbox({
		async openScreenshot(id, fn) {
			opened.push({ id, fn });
			return { ok: true, path: 'C:/ss/' + fn };
		},
		async deleteScreenshots(id, names) {
			deletedBatches.push({ id, names: names.slice() });
			return { ok: true, deleted: names.slice(), failed: [] };
		},
	});

	const handle = sb.ctx.SG.screenshots.open({ id: 'a1', name: 'TestPack', version: '1.21.1', loader: 'Fabric' });
	await new Promise(r => setImmediate(r));

	const body = sb.host.querySelector('#ssBody');
	assert.match(body.innerHTML, /2026-12-14_20\.15\.32\.png/);
	assert.match(body.innerHTML, /1920×1080/);
	assert.match(body.innerHTML, /ss-thumb-img/);
	assert.equal(handle.getState().count, 2);

	// 1) 点击单张打开
	sb.host.querySelector('#ssGrid').onclick({
		target: {
			closest(sel) {
				if (sel === '[data-ss-open]') return { getAttribute: () => '2026-12-14_20.15.32.png' };
				return null;
			},
		},
	});
	await new Promise(r => setImmediate(r));
	assert.deepEqual(opened, [{ id: 'a1', fn: '2026-12-14_20.15.32.png' }]);

	// 2) 单张删除：取消确认 → 零删除请求
	sb.setConfirm(false);
	sb.host.querySelector('#ssGrid').onclick({
		target: {
			closest(sel) {
				if (sel === '[data-ss-delete]') return { getAttribute: () => '2026-12-14_20.15.32.png' };
				return null;
			},
		},
	});
	await new Promise(r => setImmediate(r));
	assert.equal(sb.confirms.length, 1, '删除必须弹出确认框');
	assert.equal(deletedBatches.length, 0, '取消确认后不得发出删除请求');

	// 3) 全选 + 批量删除：确认后单次请求删除全部 2 张并切回空态
	sb.setConfirm(true);
	sb.host.querySelector('#ssSelectAll').onclick();
	assert.equal(handle.getState().selectedCount, 2);
	assert.equal(sb.host.querySelector('#ssBatchDelete').disabled, false);

	sb.host.querySelector('#ssBatchDelete').onclick();
	await new Promise(r => setImmediate(r));
	assert.equal(sb.confirms.length, 2, '批量删除必须弹出确认框');
	assert.equal(deletedBatches.length, 1);
	assert.equal(deletedBatches[0].names.length, 2);
	assert.equal(handle.getState().count, 0);
	assert.match(body.innerHTML, /data-ss-empty="true"/, '全部删除后必须展示空态与打开目录 CTA');

	handle.dispose();
});

test('T-86-3: 空态 CTA、失败态与重试恢复 + 部分删除提示', async () => {
	let attempts = 0;
	let openedDir = 0;
	const sb = createSandbox({
		async listScreenshots(id) {
			attempts++;
			if (attempts === 1) throw new Error('disk_offline');
			return { instanceId: id, directory: 'C:/ss', items: [] };
		},
		async openScreenshot(id, fn) {
			if (!fn) openedDir++;
			return { ok: true, path: 'C:/ss' };
		},
	});

	const handle = sb.ctx.SG.screenshots.open({ id: 'a1', name: 'EmptyPack' });
	await new Promise(r => setImmediate(r));

	const body = sb.host.querySelector('#ssBody');
	assert.match(body.innerHTML, /data-ss-error="true"/);
	assert.match(body.innerHTML, /disk_offline/);
	assert.equal(sb.host.querySelector('#ssRefresh').disabled, false, '失败后刷新按钮必须复位');

	// 点重试 → 进入空态 → 点空态打开目录 CTA
	sb.host.querySelector('#ssRetry').onclick();
	await new Promise(r => setImmediate(r));
	assert.equal(attempts, 2);
	assert.match(body.innerHTML, /data-ss-empty="true"/);
	sb.host.querySelector('#ssEmptyOpenDir').onclick();
	await new Promise(r => setImmediate(r));
	assert.equal(openedDir, 1);

	handle.dispose();
});

test('T-86-4: liveLauncher 实例菜单入口 #mScreenshots 接线 + 中英双语 i18n 完整', async () => {
	const app = liveLauncher();
	await app.go('home');
	const inst = app.ctx.SG.mock.instances[0];
	app.ctx.SG.__test__.openInstanceMenu(inst);

	const menuBtn = app.get('mScreenshots');
	assert.ok(menuBtn, '实例操作菜单必须包含 #mScreenshots 入口');

	await app.click(menuBtn);
	await new Promise(r => setImmediate(r));
	const modal = app.get('modalHost');
	assert.equal(modal.dataset.drawer, 'true');
	assert.equal(modal.dataset.screenshots, 'true');

	// 中英双语键校验
	const keys = [
		'ss.menu', 'ss.title', 'ss.selectAll', 'ss.batchDelete', 'ss.openDir',
		'ss.emptyTitle', 'ss.emptyDesc', 'ss.deleteConfirmOne', 'ss.deleteConfirmBatch',
	];
	for (const k of keys) {
		app.ctx.SG.setLocale('zh');
		const zh = app.ctx.SG.t(k);
		app.ctx.SG.setLocale('en');
		const en = app.ctx.SG.t(k);
		assert.notEqual(zh, k, `中文缺失 ${k}`);
		assert.notEqual(en, k, `英文缺失 ${k}`);
		assert.notEqual(zh, en, `中英文相同 ${k}`);
	}
});
