'use strict';
/*
 * loader-availability.test.cjs —— T-66 下载/版本页加载器可用性一览前端测试
 * ---------------------------------------------------------------------------
 * 覆盖：
 *   1. 渠道识别：正式版 / 候选版 RC / 预发布 / 快照同等展示（快照与 RC 在测试筛选与全部中并列）；
 *   2. 三态呈现：可用（含稳定构建号）、预览（含预览构建号）、暂无构建（含依据）覆盖 5 大加载器
 *      （Fabric / Forge / NeoForge / Quilt / OptiFine）；
 *   3. 绝不自动安装：查看/刷新任何版本（含快照与 RC）的加载器状态均只读查询，
 *      downloadVersion / installLoader 调用次数严格为 0；
 *   4. live 通道契约与回退：
 *      - 聚合端点 GET /api/loaders/availability 200 时直出 5 加载器三态；
 *      - 当前后端返回 404 时自动并行回退已有 GET /api/loaders（Fabric/Forge/NeoForge/Quilt），
 *        能从版本串识别 -beta/-rc/-pre 预览态、隔离单加载器失败，并将 OptiFine 诚实标为 sourceMissing；
 *      - 聚合端点 500/网络异常时显式报错并提供重试，绝不假装"暂无构建"；
 *   5. 实时数据驱动（不按日期预设）与构建号 HTML 转义防注入。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const I18N_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'i18n.js'), 'utf8');
const ICONS_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'icons.js'), 'utf8');
const API_MOCK_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'api-mock.js'), 'utf8');
const API_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'api.js'), 'utf8');
const DOWNLOADS_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'downloads.js'), 'utf8');

function createEnv({ mode = 'mock', fetchImpl = null } = {}) {
	const ctx = {
		console,
		URL,
		URLSearchParams,
		encodeURIComponent,
		decodeURIComponent,
		setTimeout: (fn) => { const t = setTimeout(fn, 0); if (t.unref) t.unref(); return t; },
		clearTimeout,
		setInterval: () => ({ unref() {} }),
		clearInterval: () => {},
		navigator: { language: 'zh-CN' },
		localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
		location: { protocol: mode === 'live' ? 'http:' : 'file:', href: mode === 'live' ? 'http://127.0.0.1:48123/' : 'file:///index.html', hash: '' },
		document: {
			hidden: true,
			documentElement: {
				getAttribute: (k) => (k === 'data-pineglow-product' ? (mode === 'live' ? 'true' : null) : null),
				setAttribute: () => {},
			},
			querySelector: (sel) => (String(sel).includes('pineglow-session-token') ? { content: 'TEST-TOKEN-T66' } : null),
			querySelectorAll: () => [],
			getElementById: () => null,
			createElement: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} }),
			body: null,
			addEventListener() {},
		},
		SG: { apiToken: 'TEST-TOKEN-T66' },
	};
	if (fetchImpl) ctx.fetch = fetchImpl;
	ctx.window = ctx;
	ctx.globalThis = ctx;
	vm.createContext(ctx);
	vm.runInContext(I18N_JS, ctx, { filename: 'i18n.js' });
	vm.runInContext(ICONS_JS, ctx, { filename: 'icons.js' });
	vm.runInContext(API_MOCK_JS, ctx, { filename: 'api-mock.js' });
	vm.runInContext(API_JS, ctx, { filename: 'api.js' });
	vm.runInContext(DOWNLOADS_JS, ctx, { filename: 'downloads.js' });
	ctx.SG.downloads.__wire({
		toast: () => {},
		currentView: () => 'downloads',
		navigationCounts: {},
		refreshState: () => {},
		getSelectedInstanceId: () => '',
	});
	return ctx;
}

test('T-66-1: 渠道分类正确区分正式版 / 候选版 RC / 预发布 / 快照，且快照与 RC 在测试筛选和全部中同等展示', async () => {
	const ctx = createEnv({ mode: 'mock' });
	const core = ctx.SG.downloads.core;

	assert.equal(core.classifyVersionChannel({ id: '1.21.6', type: 'release' }), 'release');
	assert.equal(core.classifyVersionChannel({ id: '1.21.6-rc1', type: 'snapshot' }), 'rc');
	assert.equal(core.classifyVersionChannel({ id: '1.21.6-pre2', type: 'snapshot' }), 'preview');
	assert.equal(core.classifyVersionChannel({ id: '25w10a', type: 'snapshot' }), 'snapshot');

	const htmlRc = core.versionRowHtml({
		id: '1.21.6-rc1',
		type: 'snapshot',
		releaseTime: '2026-06-10',
		installed: false,
	});
	assert.match(htmlRc, /data-channel="rc"/);
	assert.match(htmlRc, /候选版（RC）/);

	const htmlSnap = core.versionRowHtml({
		id: '25w10a',
		type: 'snapshot',
		releaseTime: '2026-03-05',
		installed: false,
	});
	assert.match(htmlSnap, /data-channel="snapshot"/);
	assert.match(htmlSnap, /快照（预览）/);

	// mock remoteVersions 包含正式版、RC、预发布、快照，全部可枚举
	const list = await ctx.SG.api.getRemoteVersions();
	assert.ok(list.some(v => v.id === '1.21.6-rc1' && v.type === 'snapshot'), 'mock 应含 RC 版本');
	assert.ok(list.some(v => v.id === '1.21.6-pre2' && v.type === 'snapshot'), 'mock 应含预发布版本');
	assert.ok(list.some(v => v.id === '25w10a' && v.type === 'snapshot'), 'mock 应含快照版本');
});

test('T-66-2: mock 契约覆盖 5 大加载器与三态（可用/预览/暂无构建），徽记与详情卡含构建号依据', async () => {
	const ctx = createEnv({ mode: 'mock' });
	const core = ctx.SG.downloads.core;

	const res = await ctx.SG.api.getLoaderAvailability('1.21.6');
	assert.equal(res.minecraftVersion, '1.21.6');
	assert.deepEqual(Object.keys(res.loaders), ['fabric', 'forge', 'neoforge', 'quilt', 'optifine']);
	assert.equal(res.loaders.fabric.status, 'available');
	assert.equal(res.loaders.forge.status, 'preview');
	assert.equal(res.loaders.optifine.status, 'unavailable');

	// 行内徽记覆盖 5 加载器与三态 + 构建号依据
	const rowHtml = core.versionRowHtml({
		id: '1.21.6',
		type: 'release',
		releaseTime: '2026-06-20',
		installed: false,
		loaders: res.loaders,
	});
	assert.match(rowHtml, /data-loader="fabric" data-status="available"/);
	assert.match(rowHtml, /0\.16\.14/);
	assert.match(rowHtml, /data-loader="forge" data-status="preview"/);
	assert.match(rowHtml, /56\.0\.1-beta/);
	assert.match(rowHtml, /data-loader="neoforge" data-status="available"/);
	assert.match(rowHtml, /data-loader="quilt" data-status="preview"/);
	assert.match(rowHtml, /data-loader="optifine" data-status="unavailable"/);
	assert.match(rowHtml, /暂无构建/);

	// 详情面板展示完整三态与构建数
	const panelHtml = core.loaderPanelHtml(
		{ id: '1.21.6', type: 'release' },
		{ status: 'ready', data: res, error: null }
	);
	assert.match(panelHtml, /data-loader-card="fabric" data-status="available"/);
	assert.match(panelHtml, /构建 0\.16\.14/);
	assert.match(panelHtml, /共 18 个构建/);
	assert.match(panelHtml, /data-loader-card="forge" data-status="preview"/);
	assert.match(panelHtml, /构建 56\.0\.1-beta/);
	assert.match(panelHtml, /data-loader-card="optifine" data-status="unavailable"/);
	assert.match(panelHtml, /当前清单未找到兼容构建/);
});

test('T-66-3: 快照与 RC 展开加载器面板带不自动安装提示，且全程只读查询、不触发下载或安装', async () => {
	const ctx = createEnv({ mode: 'mock' });
	const core = ctx.SG.downloads.core;

	let downloadCalls = 0;
	let installCalls = 0;
	let availabilityCalls = 0;
	const origAvail = ctx.SG.api.getLoaderAvailability.bind(ctx.SG.api);
	ctx.SG.api.downloadVersion = async () => { downloadCalls++; return { ok: true }; };
	ctx.SG.api.installLoader = async () => { installCalls++; return { ok: true }; };
	ctx.SG.api.getLoaderAvailability = async (ver) => { availabilityCalls++; return origAvail(ver); };

	const rcAvail = await ctx.SG.api.getLoaderAvailability('1.21.6-rc1');
	const panelHtml = core.loaderPanelHtml(
		{ id: '1.21.6-rc1', type: 'snapshot' },
		{ status: 'ready', data: rcAvail, error: null }
	);
	assert.match(panelHtml, /loader-avail-preview-hint/, 'RC 版本必须展示不自动安装提示');
	assert.match(panelHtml, /不会自动安装/);
	assert.equal(availabilityCalls, 1);
	assert.equal(downloadCalls, 0, '查看加载器可用性绝不能自动下载版本');
	assert.equal(installCalls, 0, '查看加载器可用性绝不能自动安装加载器');
});

test('T-66-4: live 聚合接口 200 时直出 5 加载器三态（含 OptiFine 预览态）', async () => {
	const calls = [];
	const ctx = createEnv({
		mode: 'live',
		fetchImpl: async (url) => {
			calls.push(String(url));
			return {
				ok: true,
				status: 200,
				headers: { get: () => 'application/json' },
				json: async () => ({
					ok: true,
					minecraftVersion: '1.21.5',
					checkedAt: '2026-12-13T06:00:00Z',
					loaders: {
						fabric: { status: 'available', latestBuild: '0.16.14', stable: true, buildCount: 10 },
						forge: { status: 'available', latestBuild: '55.0.21', stable: true, buildCount: 5 },
						neoforge: { status: 'preview', latestBuild: '21.5.0-beta', stable: false, buildCount: 2 },
						quilt: { status: 'unavailable', latestBuild: '', stable: false, buildCount: 0 },
						optifine: { status: 'preview', latestBuild: 'HD_U_J5_pre4', stable: false, buildCount: 1 },
					},
				}),
			};
		},
	});

	const res = await ctx.SG.api.getLoaderAvailability('1.21.5');
	assert.equal(res.source, 'aggregated');
	assert.equal(calls.length, 1);
	assert.match(calls[0], /\/api\/loaders\/availability\?minecraftVersion=1\.21\.5$/);
	assert.equal(res.loaders.fabric.status, 'available');
	assert.equal(res.loaders.neoforge.status, 'preview');
	assert.equal(res.loaders.quilt.status, 'unavailable');
	assert.equal(res.loaders.optifine.status, 'preview');
	assert.equal(res.loaders.optifine.latestBuild, 'HD_U_J5_pre4');
});

test('T-66-5: live 聚合接口 404 时自动并行回退已有 /api/loaders，识别预览构建号、隔离单加载器错误、诚实标注 OptiFine 缺源', async () => {
	const calls = [];
	const ctx = createEnv({
		mode: 'live',
		fetchImpl: async (url) => {
			const u = String(url);
			calls.push(u);
			if (u.includes('/api/loaders/availability')) {
				return {
					ok: false,
					status: 404,
					headers: { get: () => 'application/json' },
					json: async () => ({ error: 'not found' }),
				};
			}
			if (u.includes('type=fabric')) {
				return {
					ok: true, status: 200, headers: { get: () => 'application/json' },
					json: async () => ({ ok: true, versions: [{ version: '0.16.14', stable: true }] }),
				};
			}
			if (u.includes('type=neoforge')) {
				// 即使后端 InstallerLoaderService 硬编码 stable:true，构建号带 -beta 仍判 preview
				return {
					ok: true, status: 200, headers: { get: () => 'application/json' },
					json: async () => ({ ok: true, versions: [{ version: '21.5.0-beta', stable: true }] }),
				};
			}
			if (u.includes('type=forge')) {
				return {
					ok: true, status: 200, headers: { get: () => 'application/json' },
					json: async () => ({ ok: true, versions: [] }),
				};
			}
			// quilt 模拟上游 503
			return {
				ok: false, status: 503, headers: { get: () => 'application/json' },
				json: async () => ({ error: 'quilt meta down' }),
			};
		},
	});

	const res = await ctx.SG.api.getLoaderAvailability('1.21.5-rc1');
	assert.equal(res.source, 'per-loader-fallback');
	assert.equal(calls.length, 5, '1 次聚合探测 + 4 次已有 /api/loaders 并行回退');
	assert.equal(res.loaders.fabric.status, 'available');
	assert.equal(res.loaders.fabric.latestBuild, '0.16.14');
	assert.equal(res.loaders.neoforge.status, 'preview');
	assert.equal(res.loaders.neoforge.latestBuild, '21.5.0-beta');
	assert.equal(res.loaders.forge.status, 'unavailable');
	assert.equal(res.loaders.quilt.status, 'error');
	assert.equal(res.loaders.optifine.status, 'unavailable');
	assert.equal(res.loaders.optifine.sourceMissing, true);

	// 渲染详情卡时 OptiFine 显式提示待后端接入清单源，而非伪造状态
	const panelHtml = ctx.SG.downloads.core.loaderPanelHtml(
		{ id: '1.21.5-rc1', type: 'snapshot' },
		{ status: 'ready', data: res, error: null }
	);
	assert.match(panelHtml, /待后端接入清单源/);
});

test('T-66-6: 聚合接口 500 必须抛错（不假装暂无构建），且构建号 HTML 必须转义、结果不受 releaseTime 日期影响', async () => {
	const ctx = createEnv({
		mode: 'live',
		fetchImpl: async () => ({
			ok: false,
			status: 500,
			headers: { get: () => 'application/json' },
			json: async () => ({ error: 'loader-index-failed' }),
		}),
	});
	await assert.rejects(() => ctx.SG.api.getLoaderAvailability('1.21.4'), /loader-index-failed|HTTP 500/);

	const core = ctx.SG.downloads.core;
	const xssEntry = { status: 'preview', latestBuild: '<img src=x onerror=alert(1)>', buildCount: 1 };
	const badge = core.loaderBadgeHtml({ key: 'fabric', label: 'Fabric' }, xssEntry);
	assert.doesNotMatch(badge, /<img /i, '构建号不得作为原始 HTML 注入');
	assert.match(badge, /&lt;img src=x onerror=alert\(1\)&gt;/);

	// 实时数据驱动：同一版本无论 releaseTime 是过去还是未来，只要接口返回相同 loaders，渲染状态完全一致
	const loaders = {
		fabric: { status: 'available', latestBuild: '0.16.10', buildCount: 3 },
		forge: { status: 'unavailable', latestBuild: '', buildCount: 0 },
		neoforge: { status: 'unavailable', latestBuild: '', buildCount: 0 },
		quilt: { status: 'unavailable', latestBuild: '', buildCount: 0 },
		optifine: { status: 'unavailable', latestBuild: '', buildCount: 0 },
	};
	const oldDateRow = core.versionRowHtml({ id: '99w01a', type: 'snapshot', releaseTime: '2015-01-01', installed: false, loaders });
	const futureDateRow = core.versionRowHtml({ id: '99w01a', type: 'snapshot', releaseTime: '2035-12-31', installed: false, loaders });
	assert.equal(
		oldDateRow.replace('2015-01-01', 'DATE'),
		futureDateRow.replace('2035-12-31', 'DATE'),
		'加载器可用性必须完全由实时接口决定，不得按日期预设'
	);
});

test('T-66-7: 交互链路——点击展开加载器按钮触发只读实时查询、支持失败重试与刷新，且全程不触发下载', async () => {
	const { liveLauncher } = require('./helpers/live-launcher.cjs');
	let availCalls = 0;
	let failFirst = true;
	const h = liveLauncher({
		respond: async (pathname) => {
			if (pathname === '/api/versions/remote') {
				return {
					versions: [
						{ id: '1.21.6', type: 'release', releaseTime: '2026-06-20', installed: false },
						{ id: '1.21.6-rc1', type: 'snapshot', releaseTime: '2026-06-10', installed: false },
					],
				};
			}
			if (pathname === '/api/loaders/availability') {
				availCalls++;
				if (failFirst) {
					failFirst = false;
					throw new Error('loader-upstream-timeout');
				}
				return {
					ok: true,
					minecraftVersion: '1.21.6-rc1',
					loaders: {
						fabric: { status: 'available', latestBuild: '0.16.14', stable: true, buildCount: 4 },
						forge: { status: 'unavailable', latestBuild: '', stable: false, buildCount: 0 },
						neoforge: { status: 'preview', latestBuild: '21.6.0-rc.1', stable: false, buildCount: 1 },
						quilt: { status: 'unavailable', latestBuild: '', stable: false, buildCount: 0 },
						optifine: { status: 'unavailable', latestBuild: '', stable: false, buildCount: 0 },
					},
				};
			}
			return undefined;
		},
	});

	await h.go('downloads');
	await h.flush();
	const view = h.get('view-downloads');
	const vlist = () => view.querySelector('#versionList');
	// 切到「全部」，确认正式版与 RC 同等展示
	const allBtn = view.querySelector('[data-vfilter="all"]');
	assert.ok(allBtn, '应有全部筛选按钮');
	await h.click(allBtn);
	await h.flush();
	assert.match(vlist().innerHTML, /1\.21\.6-rc1/, '全部筛选必须展示 RC 版本');
	assert.match(vlist().innerHTML, /候选版（RC）/);

	// 首次点击展开 RC 的加载器面板：模拟失败 → 显式错误与重试按钮
	const toggleBtn = vlist().querySelector('[data-loader-check="1.21.6-rc1"]');
	assert.ok(toggleBtn, '应有加载器展开按钮');
	await h.click(toggleBtn);
	await h.flush();
	assert.equal(availCalls, 1);
	assert.match(vlist().innerHTML, /loader-avail-error/, '失败时必须显式报错');

	// 点击重试 → 成功拉回 5 加载器三态（含构建号依据与不自动安装提示）
	const retryBtn = vlist().querySelector('[data-loader-refresh="1.21.6-rc1"]');
	assert.ok(retryBtn, '失败块必须提供真实重试按钮');
	await h.click(retryBtn);
	await h.flush();
	assert.equal(availCalls, 2);
	assert.match(vlist().innerHTML, /0\.16\.14/);
	assert.match(vlist().innerHTML, /21\.6\.0-rc\.1/);
	assert.match(vlist().innerHTML, /不会自动安装/);
	assert.equal(
		h.calls.filter(c => c.path === '/api/versions/download' || c.path.includes('/install-loader')).length,
		0,
		'展开与刷新加载器状态全程不得触发任何下载或安装'
	);
});
