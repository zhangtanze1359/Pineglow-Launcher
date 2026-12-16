'use strict';
/*
 * v15-batch-c-playtime-skins.test.cjs —— #16 页面批次 C（playtime + skins + O1 懒加载）
 * 覆盖：playtime 布局顺序/首屏结构/格式/三态/筛选条身份；skins 空态/单一模型入口/画布与回退/
 * 3D 资源懒加载成功、失败回退与重试；不进入 skins 时不加载/不请求 three/skin3d。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { liveLauncher, flush } = require('./helpers/live-launcher.cjs');
const { SCRIPT_ORDER, LAZY_SCRIPTS } = require('./helpers/ui-script-order.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const HTML = fs.readFileSync(path.join(ROOT, 'ui/index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'ui/css/visual-overlay.css'), 'utf8');
const PLAY = fs.readFileSync(path.join(ROOT, 'ui/js/playtime.js'), 'utf8');
const SKINS = fs.readFileSync(path.join(ROOT, 'ui/js/skins.js'), 'utf8');
const LAUNCHER = ['modal-host.js','diagnostics.js','mods-packs.js','views-launch.js','launcher.js'].map(f => fs.readFileSync(path.join(ROOT, 'ui/js', f), 'utf8')).join('\n');
const I18N = fs.readFileSync(path.join(ROOT, 'ui/js/i18n.js'), 'utf8');
const FMAP = fs.readFileSync(path.join(ROOT, 'docs/feature-map.md'), 'utf8');

function textOf(el) {
	if (!el) return '';
	let s = el.textContent || '';
	for (const c of (el.children || [])) s += textOf(c);
	return s;
}
function addView(app, id) {
	const el = app.document.createElement('div');
	el.id = 'view-' + id; el.className = 'view';
	app.document.body.appendChild(el);
	return el;
}
function mkSession(id, instanceId, instanceName, daysAgo, hour, minutes, refNow) {
	const now = refNow || new Date();
	const st = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, hour, 0, 0, 0);
	return { id, instanceId, instanceName, startedAt: st.toISOString(), endedAt: new Date(st.getTime() + minutes * 60000).toISOString() };
}
function richStats() {
	return { totalPlaySeconds: 90000, totalPlayCount: 8, perInstance: [
		{ id: 'a', name: '松光探索 · Fabric 1.21.5', playCount: 4, totalPlaySeconds: 60000, lastLaunch: new Date().toISOString() },
		{ id: 'b', name: '机械动力 · NeoForge 1.21.1', playCount: 2, totalPlaySeconds: 18000, lastLaunch: new Date().toISOString() },
		{ id: 'c', name: '纯净生存 1.21.4', playCount: 1, totalPlaySeconds: 9000, lastLaunch: new Date().toISOString() },
		{ id: 'd', name: '建筑沙盒 · Quilt 1.21.1', playCount: 1, totalPlaySeconds: 3000, lastLaunch: new Date().toISOString() },
	], sessions: [
		mkSession('s1', 'a', '松光探索 · Fabric 1.21.5', 0, 10, 120),
		mkSession('s2', 'b', '机械动力 · NeoForge 1.21.1', 1, 12, 60),
		mkSession('s3', 'c', '纯净生存 1.21.4', 2, 9, 30),
		mkSession('s4', 'a', '松光探索 · Fabric 1.21.5', 3, 11, 90),
		mkSession('s5', 'd', '建筑沙盒 · Quilt 1.21.1', 4, 15, 45),
		mkSession('s6', 'a', '松光探索 · Fabric 1.21.5', 5, 20, 60),
		mkSession('s7', 'b', '机械动力 · NeoForge 1.21.1', 6, 18, 30),
		mkSession('s8', 'a', '松光探索 · Fabric 1.21.5', 7, 19, 40),
	], daily: [] };
}

test('T16-1: 静态契约（playtime 布局/三态字面/懒加载双清单/feature-map/i18n）', () => {
	assert.ok(PLAY.includes('pt-hero-sub'), '总览应使用单行说明 .pt-hero-sub');
	assert.ok(PLAY.includes('pt-bottom-grid'), '树图与最近会话应在 .pt-bottom-grid 同排');
	assert.ok(PLAY.includes('pt-jump-label'), '排行跳转应为文字次级按钮');
	assert.ok(PLAY.includes('const INITIAL_SESSION_LIMIT = 3;'), '最近会话初始上限应为 3 以收口首屏');
	assert.ok(PLAY.includes('class="pt-empty-box" data-pt-empty="true" data-state="empty"'), '空态旧 class/data-* 字面保留');
	assert.ok(PLAY.includes('data-pt-error="true"><div class="content-error" data-state="error" role="alert">'), '错误态旧 class/role 字面保留');
	assert.match(PLAY, /SG\.ui\.state\(\{ kind: 'empty'/, 'playtime 空态需使用统一状态组件');
	assert.match(PLAY, /SG\.ui\.state\(\{ kind: 'error'/, 'playtime 错误态需使用统一状态组件');
	assert.match(LAUNCHER, /nav === 'playtime'[\s\S]{0,500}aria-busy="true"/, 'goTo 必须为 playtime 显示可见 loading 骨架');
	const filterBlock = CSS.match(/\.pt-filter-bar\s*\{[\s\S]*?\}/);
	assert.ok(filterBlock && /position:\s*sticky;/.test(filterBlock[0]) && !/backdrop-filter/i.test(filterBlock[0]), '.pt-filter-bar 保持 sticky 且无 backdrop');
	assert.match(CSS, /\.playtime-view \.pt-summary\.ui-card\{[^}]*grid-template-columns:310px repeat\(4,minmax\(0,1fr\)\)/, '#ptSummary 必须五卡一排');
	assert.match(CSS, /\.pt-bottom-grid\{[^}]*grid-template-columns:minmax\(0,1\.05fr\) minmax\(0,1\.25fr\)/, '底部两卡栅格比例 1.05/1.25');
	assert.match(CSS, /\.skin3d-loading\{[^}]*position:absolute/, 'skins 需有 3D 加载态');
	assert.match(CSS, /\.skin-empty\{/, 'skins 空态样式');
	// O1：index 不 eager 引用三件套；meta data-src 登记供闭包门扫描；JS 懒加载按顺序
	const scriptSrcs = [...HTML.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(m => m[1]);
	for (const entry of LAZY_SCRIPTS) {
		assert.ok(!scriptSrcs.includes(entry), `${entry} 不得在 index 中 eager 加载`);
		assert.ok(!SCRIPT_ORDER.includes(entry), `${entry} 不得在 eager SCRIPT_ORDER`);
		assert.ok(HTML.includes(`data-src="./${entry}"`), `${entry} 必须通过 meta[data-src="./…"] 登记给闭包门（T-106 static-audit 不把它误计入 image）`);
	}
	assert.ok(SCRIPT_ORDER.includes('js/skins.js'), 'skins.js 仍属 eager 脚本');
	const lazyOrder = ['vendor/three.min.js', 'js/skin3d-core.js', 'js/skin3d.js'].map(x => SKINS.indexOf(x));
	assert.ok(lazyOrder.every(n => n >= 0) && lazyOrder[0] < lazyOrder[1] && lazyOrder[1] < lazyOrder[2], 'skins.js 必须按 three→core→skin3d 顺序引用');
	assert.match(SKINS, /document\.createElement\('script'\)/);
	// feature-map §13 与 W-01/W-02 边界
	assert.match(FMAP, /## 13\. 游玩统计与皮肤（批次 C \/ #16）/);
	assert.match(FMAP, /W-01\/W-02[^\n]*待 Human 追认\/批准/);
	for (const sel of ['#skin3dLoading', '.skin-empty', '.skin-model-segment', 'LAZY_SCRIPTS', '#skinHeaderModel', '#ptSummary']) {
		assert.ok(FMAP.includes(sel), `feature-map §13 缺少 ${sel}`);
	}
	// i18n 新增键双语齐备
	for (const key of ['skin.loading3d', 'skin.retry3d', 'skin.fallbackTitle', 'skin.loginMicrosoft', 'skin.switchAccount', 'skin.emptyTitle', 'skin.uploadHint', 'skin.loadFailed3d', 'skin.notSignedIn']) {
		assert.equal((I18N.match(new RegExp(`'${key.replace('.', '\\.')}':`, 'g')) || []).length, 2, `i18n 双语缺少 ${key}`);
	}
	assert.equal((PLAY.match(/<svg\b/gi) || []).length, 0, 'playtime.js 不得有裸 <svg>');
});

test('T16-2: playtime 渲染顺序/五卡总览/下排布局/格式/初始会话上限', async () => {
	const app = liveLauncher();
	const viewEl = addView(app, 'playtime');
	app.ctx.SG.api.getStats = async () => richStats();
	app.ctx.SG.playtime.reset();
	await app.go('playtime');
	await flush();
	const html = viewEl.innerHTML;
	assert.ok(html.indexOf('class="pt-filter-bar"') > 0 && html.indexOf('class="pt-filter-bar"') < html.indexOf('id="ptSummary"'), '筛选条必须在结果（#ptSummary）之前');
	assert.equal(viewEl.querySelectorAll('#ptSummary [data-pt-kpi]').length, 4);
	assert.equal(viewEl.querySelectorAll('#ptSummary .pt-kpi-spark').length, 4);
	assert.ok(viewEl.querySelector('#ptSummary #ptHeroTotal'));
	assert.ok(viewEl.querySelector('.pt-bottom-grid #ptChartCard') && viewEl.querySelector('.pt-bottom-grid #ptSessionsCard'), '树图与最近会话同处 .pt-bottom-grid');
	assert.equal(viewEl.querySelectorAll('.pt-icon-jump.pt-jump-label').length, 4, '4 个排行行都有文字跳转按钮');
	assert.match(textOf(viewEl.querySelector('.pt-jump-label')), /前往实例/);
	assert.equal(viewEl.querySelectorAll('#ptSessions .pt-session-row').length, 3, '初始只展示 3 条最近会话');
	assert.ok(viewEl.querySelector('[data-pt-more-sessions]'), '超过 3 条时应有展开更多入口');
	const tmMeta = [...viewEl.querySelectorAll('.pt-tm-meta')].map(textOf);
	assert.ok(tmMeta.length > 0 && tmMeta.every(t => !/小时|分钟|秒/.test(t)), '树图数值块统一 mono 英文单位，不混中文');
	const legend = [...viewEl.querySelectorAll('.pt-legend-dur')].map(textOf);
	assert.ok(legend.every(t => !/小时|分钟|秒/.test(t)), '图例时长与树图/主数值口径一致');
	const heroSub = textOf(viewEl.querySelector('.pt-hero-sub'));
	assert.match(heroSub, /共 8 次会话 · 活跃 8 天 · 历史累计 /, '总览说明为单行中文说明');
	const filterBar = viewEl.querySelector('.pt-filter-bar');
	const rangeBtn = viewEl.querySelector('[data-pt-range="7"]');
	const rangeEv = { target: rangeBtn, preventDefault() {}, stopPropagation() {} };
	if (typeof viewEl.onclick === 'function') viewEl.onclick(rangeEv);
	await flush();
	assert.equal(viewEl.querySelector('.pt-filter-bar'), filterBar, '筛选重绘不得替换筛选条节点（焦点保留基础）');
	assert.equal(rangeBtn.getAttribute('aria-pressed'), 'true');
});

test('T16-3: playtime 可见 loading、空态（统一状态）、错误态+重试闭环', async () => {
	let release;
	const gate = new Promise(r => { release = r; });
	const app = liveLauncher();
	const viewEl = addView(app, 'playtime');
	app.ctx.SG.api.getStats = () => gate;
	app.ctx.SG.playtime.reset();
	const pending = app.go('playtime');
	await flush();
	assert.equal(viewEl.hidden, false, 'loading 期间 view 必须可见');
	assert.match(viewEl.innerHTML, /class="playtime-view"[^>]*aria-busy="true"/, 'loading 态可见');
	assert.match(viewEl.innerHTML, /data-state="loading"/);
	assert.match(viewEl.innerHTML, /pg-skeleton/);
	assert.doesNotMatch(viewEl.innerHTML, /data-pt-empty|data-pt-error/, 'loading 不得先闪空/错态');
	release(richStats());
	await pending;
	await flush();
	assert.ok(viewEl.querySelector('#ptSummary #ptHeroTotal'));

	const emptyApp = liveLauncher();
	const emptyView = addView(emptyApp, 'playtime');
	emptyApp.ctx.SG.api.getStats = async () => ({ totalPlaySeconds: 0, totalPlayCount: 0, totalInstances: 0, perInstance: [], sessions: [], daily: [] });
	emptyApp.ctx.SG.playtime.reset();
	await emptyApp.go('playtime');
	await flush();
	const sessHtml = emptyView.querySelector('#ptSessions').innerHTML;
	assert.match(sessHtml, /data-pt-empty="true"/);
	assert.match(sessHtml, /pg-state--empty/, '空态需使用统一状态组件');
	assert.ok(emptyView.querySelector('[data-pt-go-instances]'));

	let fail = true;
	const errApp = liveLauncher();
	const errView = addView(errApp, 'playtime');
	errApp.ctx.SG.api.getStats = async () => { if (fail) throw new Error('Stats backend offline'); return richStats(); };
	errApp.ctx.SG.playtime.reset();
	await errApp.go('playtime');
	await flush();
	assert.match(errView.innerHTML, /data-pt-error="true"/);
	assert.match(errView.innerHTML, /pg-state--error/);
	assert.match(errView.innerHTML, /Stats backend offline/);
	const retry = errView.querySelector('[data-pt-retry]');
	assert.ok(retry);
	fail = false;
	await errApp.click(retry);
	await flush(); await flush();
	assert.ok(errView.querySelector('#ptSummary #ptHeroTotal'), '错误后重试应恢复页面');
});

test('T16-4: skins 空态/单一模型入口/加载态/懒加载成功与重复进入不重复加载', async () => {
	const app = liveLauncher();
	const view = addView(app, 'skins');
	app.ctx.SG.api.getAccounts = async () => ({ accounts: [{ id: 'u1', type: 'offline', selected: true, userName: 'Alex', skins: [{ id: 's1', name: '皮肤一', model: 'classic', url: '/x.png', colors: {} }] }] });
	await app.go('skins');
	await flush();
	const html = view.innerHTML;
	assert.equal(view.hidden, false);
	assert.equal(view.querySelectorAll('.skin-model-segment').length, 1, '模型切换控件必须唯一');
	assert.equal(view.querySelectorAll('#skinHeaderModel').length, 1);
	assert.equal(!!view.querySelector('.skin-preview-title #skinHeaderModel'), false, '只读模型说明必须移到画布下方');
	assert.ok(view.querySelector('.canvas-details #skinHeaderModel'));
	assert.equal(view.querySelector('#btnSkinReset').disabled, true, '未就绪/无内容时必须禁用重置视角');
	assert.equal(view.querySelector('#btnSkinRotate').disabled, true);
	assert.ok(view.querySelector('#skin3dLoading') && view.querySelector('#skin3dLoading').hidden === false, '首次进入应显示 3D 加载态');
	assert.ok(view.querySelector('#skin2dFallback').hidden === true);
	assert.ok(view.querySelector('#btnSkinLogin'), '回退态需保留登录/切换账户入口');
	// 懒加载顺序：一次只注入一个，成功后才继续
	const head = app.document.head;
	let scripts = head.children.filter(c => c.tagName === 'SCRIPT');
	assert.equal(scripts.length, 1, '首次进入先只注入 three');
	assert.equal(scripts[0].src, '/vendor/three.min.js');
	if (scripts[0].onload) scripts[0].onload(); else scripts[0].dispatchEvent('load', {});
	await flush();
	scripts = head.children.filter(c => c.tagName === 'SCRIPT');
	assert.equal(scripts.length, 2);
	assert.equal(scripts[1].src, '/js/skin3d-core.js');
	if (scripts[1].onload) scripts[1].onload(); else scripts[1].dispatchEvent('load', {});
	await flush();
	scripts = head.children.filter(c => c.tagName === 'SCRIPT');
	assert.equal(scripts.length, 3);
	assert.equal(scripts[2].src, '/js/skin3d.js');
	// 用假 3D 组件完成成功路径（不依赖真实 WebGL）
	let viewerOpts = null, disposed = false, lastSkin = null;
	function FakeViewer(container, opts) {
		viewerOpts = opts; this.autoRotate = true;
	}
	FakeViewer.prototype.setSkin = function (skin) { lastSkin = skin; if (viewerOpts.onReady) viewerOpts.onReady(); };
	FakeViewer.prototype.dispose = function () { disposed = true; };
	FakeViewer.prototype.resetView = function () {};
	FakeViewer.prototype.setAutoRotate = function (v) { this.autoRotate = !!v; };
	app.ctx.THREE = {}; app.ctx.Skin3DCore = {}; app.ctx.Skin3DViewer = FakeViewer;
	if (scripts[2].onload) scripts[2].onload(); else scripts[2].dispatchEvent('load', {});
	await flush(); await flush();
	assert.equal((head.children.filter(c => c.tagName === 'SCRIPT')).length, 3, '重复加载不得重复插入 script');
	assert.equal(lastSkin && lastSkin.id, 's1');
	assert.equal(view.querySelector('#skin3dLoading').hidden, true, '加载成功后隐藏 loading');
	assert.equal(view.querySelector('#skin2dFallback').hidden, true);
	assert.equal(view.querySelector('#btnSkinReset').disabled, false, '就绪后启用重置视角');
	assert.equal(app.ctx.SG.skins.hasActiveViewer(), true);
	await app.ctx.SG.skins.ensure3DLoaded();
	assert.equal((head.children.filter(c => c.tagName === 'SCRIPT')).length, 3, '已加载后再次 ensure 不重复加载');
	// 模型切换只更新唯一控件与只读说明
	const slimBtn = view.querySelector('[data-skin-model="slim"]');
	await app.click(slimBtn);
	assert.equal(slimBtn.getAttribute('aria-pressed'), 'true');
	assert.equal(view.querySelector('#skinHeaderModel').textContent, 'Slim / Alex 模型');
	app.ctx.SG.skins.dispose();
	assert.equal(app.ctx.SG.skins.hasActiveViewer(), false, 'dispose 后释放 viewer');
	assert.equal(disposed, true);
});

test('T16-5: 不进入 skins 不加载 three/skin3d；脚本加载失败走回退并可重试', async () => {
	const app = liveLauncher();
	addView(app, 'playtime');
	app.ctx.SG.api.getStats = async () => richStats();
	app.ctx.SG.playtime.reset();
	await app.go('playtime');
	await flush();
	assert.equal(app.document.head.children.filter(c => c.tagName === 'SCRIPT').length, 0, '未进入 skins 不得插入 three/skin3d 脚本');
	assert.equal(app.document.body.children.filter(c => c.tagName === 'SCRIPT').length, 0);

	const app2 = liveLauncher();
	const view = addView(app2, 'skins');
	app2.ctx.SG.api.getAccounts = async () => ({ accounts: [] });
	await app2.go('skins');
	await flush();
	const scripts = app2.document.head.children.filter(c => c.tagName === 'SCRIPT');
	assert.equal(scripts.length, 1);
	const first = scripts[0];
	if (first.onerror) first.onerror(new Error('load failed')); else first.dispatchEvent('error', {});
	await flush(); await flush();
	assert.equal(view.querySelector('#skin3dLoading').hidden, true, '失败时隐藏 loading');
	assert.equal(view.querySelector('#skin2dFallback').hidden, false, '失败必须显示回退组件');
	assert.match(textOf(view.querySelector('#skinFallbackMessage')), /3D 资源加载失败|无法|失败/);
	assert.ok(view.querySelector('[data-skin-3d-retry]'), '回退必须有重试加载');
	assert.ok(view.querySelector('[data-skin-pick]'), '回退必须有选择本地皮肤');
	assert.ok(view.querySelector('#btnSkinLogin'), '回退必须有登录/切换账户');
	assert.equal(view.querySelector('#skin2dFallback').getAttribute('data-state'), 'error');
	const retry = view.querySelector('[data-skin-3d-retry]');
	await app2.click(retry);
	await flush();
	assert.ok(app2.document.head.children.filter(c => c.tagName === 'SCRIPT').length >= 2, '重试应重新注入加载脚本');
});
