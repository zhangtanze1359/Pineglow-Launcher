(function (root) {
'use strict';
if (!root || !root.SG) return;
const SG = root.SG;

/* T-80：玻璃质感开关（默认开，localStorage 持久化，写入 html[data-glass="on"|"off"]） */
const GLASS_STORAGE_KEY = 'pineglow.glass.enabled';
function readGlassPref() {
	try {
		const ls = root.localStorage;
		if (!ls || typeof ls.getItem !== 'function') return true;
		const raw = ls.getItem(GLASS_STORAGE_KEY);
		if (raw === '0' || raw === 'false') return false;
		return true;
	} catch (e) {
		return true;
	}
}
function writeGlassPref(enabled) {
	try {
		const ls = root.localStorage;
		if (ls && typeof ls.setItem === 'function') {
			ls.setItem(GLASS_STORAGE_KEY, enabled ? '1' : '0');
		}
	} catch (e) { /* ignore storage errors */ }
}
function applyGlassAttr(enabled) {
	const doc = root.document;
	if (doc && doc.documentElement) {
		doc.documentElement.setAttribute('data-glass', enabled ? 'on' : 'off');
	}
}
let glassEnabled = readGlassPref();
applyGlassAttr(glassEnabled);
SG.glass = {
	STORAGE_KEY: GLASS_STORAGE_KEY,
	isEnabled() { return glassEnabled; },
	setEnabled(next) {
		glassEnabled = !!next;
		writeGlassPref(glassEnabled);
		applyGlassAttr(glassEnabled);
		return glassEnabled;
	},
	apply() {
		glassEnabled = readGlassPref();
		applyGlassAttr(glassEnabled);
		return glassEnabled;
	},
};
/* settings.js — 设置视图（M1-3 拆分；依赖经 wire 注入，读写 STATE.config） */

/* ---------------- 注入的依赖上下文（一个对象，而不是 11 个可变 no-op） ----------------
 * 以前每个协作者都是模块级 `let _x = () => {}`，wire() 只覆盖传进来的那几个：
 * 漏传或重复 wire 时残留的 no-op 会静默吞掉调用，而且依赖集合没有单一形状。
 * 现在它是一个对象，wire() 用「默认 + 传入」一次性重建整个上下文；
 * 所有调用点都写 D.x(...)，依赖面因此是可枚举、可检查的。
 * uiIcon 仍由 launcher 注入：那里有一张 13 项图标总表，复刻一份就多一个漂移点。 */
const NOOP = () => {};
const NOOP_LIST = async () => [];
const DEFAULT_DEPS = Object.freeze({
	toast: NOOP,
	openModal: NOOP,
	closeModal: NOOP,
	invalidate: NOOP,
	goTo: NOOP,
	refreshSidebarAccount: NOOP,
	openAiManage: NOOP,
	addUpdateBindings: NOOP,
	loadAccounts: NOOP_LIST,
	loadState: NOOP_LIST,
	getState: () => null,
	uiIcon: () => '',
	openLogViewer: NOOP,
	openThemeStudio: NOOP,
	confirm: (msg) => (typeof root.confirm === 'function' ? root.confirm(msg) : true),
	confirmAction: null,
});

let D = DEFAULT_DEPS;

function wire(deps) {
	if (!deps) return;
	const next = { ...DEFAULT_DEPS };
	for (const key of Object.keys(DEFAULT_DEPS)) {
		if (typeof deps[key] === 'function') next[key] = deps[key];
	}
	D = Object.freeze(next);
}

async function confirmDanger(opts) {
	if (typeof D.confirmAction === 'function') return !!(await D.confirmAction(opts));
	return !!(typeof D.confirm === 'function' ? D.confirm(String((opts && opts.message) || '')) : false);
}

const t = (k, vars) => (SG.t ? SG.t(k, vars) : k);
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function uiText(zh, en) { return SG.locale === 'en' ? en : zh; }
function extractErrorReason(err) {
	if (!err) return '';
	if (err.payload && typeof err.payload === 'object') {
		if (err.payload.message) return String(err.payload.message);
		if (err.payload.error) return String(err.payload.error);
	}
	return err.message ? String(err.message) : '';
}
/* AI 设置防重锁：原在 launcher.js，随视图一起搬来（只有设置页用它） */
let aiSettingsSaving = false;
/** renderSettings 最近一次加载到的账号；bindSettings 里的切换/删除用它，避免引用 launcher 的私有变量。 */
let accountCache = [];
/** 批次 D：设置页聚焦子分区（左栏切换，rerender 后保持） */
let settingsActiveSection = 'appearance';

/* ---------------- 整页重渲染（本模块自递归） ---------------- */
async function rerenderInPlace() {
	const v = document.getElementById('view-settings');
	if (!v) return;
	const ae = document.activeElement;
	let activeSel = null;
	if (ae && v.contains && v.contains(ae)) {
		if (ae.id) activeSel = '#' + ae.id;
		else if (ae.dataset && ae.dataset.toggle) activeSel = '[data-toggle="' + ae.dataset.toggle + '"]';
		else if (ae.dataset && ae.dataset.sub) activeSel = '.settings-subnav [data-sub="' + ae.dataset.sub + '"]';
	}
	const cp = document.getElementById('contentPanel');
	const scrollTop = cp && typeof cp.scrollTop === 'number' ? cp.scrollTop : 0;
	const winScroll = (typeof window !== 'undefined' && window.scrollY) ? window.scrollY : 0;
	v.innerHTML = await renderSettings();
	bindSettings(v);
	try { if (cp) cp.scrollTop = scrollTop; } catch (e) { /* ignore */ }
	try { if (winScroll && typeof window.scrollTo === 'function') window.scrollTo(0, winScroll); } catch (e) { /* ignore */ }
	if (activeSel) {
		try {
			const target = v.querySelector(activeSel);
			if (target && typeof target.focus === 'function') target.focus();
		} catch (e) { /* ignore */ }
	}
}

/* ==================== 原文：Settings 页预设与来源选择 ==================== */

// GENSETTINGS-HEAD-BEGIN
// 外置登录皮肤站预设（LittleSkin 等，地址为 authlib-injector API 根）
const AUTH_PRESETS = [
	{ name: 'LittleSkin', url: 'https://littleskin.cn/api/yggdrasil', desc: '国内最大皮肤站' },
	{ name: 'Blessing Skin', url: 'https://skin.prinzeugen.net/api/yggdrasil', desc: 'Blessing Skin 演示站' },
	{ name: '自定地址', url: '', desc: '填写任意 authlib-injector 兼容地址' },
];
function sourceLabel(key) {
	// v1.0.4：MCBBS 镜像已下线（download.mcbbs.net 已不可用），设置页不再提供该选项。
	// 旧配置里的 downloadSource="mcbbs" 由服务端 MirrorHelper.Normalize 迁移为 bmclapi。
	const names = { official: t('set.sourceOfficial'), bmclapi: 'BMCLAPI' };
	return names[key] || key || t('set.sourceOfficial');
}
let sourceSaving = false;
async function openSourcePicker() {
	if (sourceSaving) return;
	const host = D.openModal(`<div class="modal-title">${esc(t('set.sourceName'))}</div>
		<div class="source-list"><div class="loading-state">${esc(t('common.loading'))}</div></div>
		<div class="modal-actions"><button class="modal-btn" id="scClose">${esc(t('common.close'))}</button></div>`);
	if (!host) return;
	const generation = host.dataset.modalGeneration;
	const isCurrent = () => !host.hidden && host.dataset.modalGeneration === generation;
	document.getElementById('scClose').onclick = D.closeModal;
	try {
		const response = await SG.api.getSources();
		if (!isCurrent()) return;
		const sources = response.sources || [];
		if (!sources.length) throw new Error(t('set.sourceLoadFailed'));
		const selected = response.selected || (D.getState() && D.getState().config.downloadSource) || 'official';
		host.querySelector('.source-list').innerHTML = sources.map(s => {
			const latency = s.available ? (s.latencyMs >= 0 ? Math.round(s.latencyMs) + ' ms' : '—') : t('set.sourceUnavailable');
			return `<button class="source-option" data-source="${esc(s.key)}"><span class="source-name">${esc(sourceLabel(s.key))}</span>
				<span class="source-lat">${esc(latency)}</span>${s.key === selected ? '<span class="source-check">✓</span>' : ''}</button>`;
		}).join('');
		const sourceEls = host.querySelectorAll('.source-option');
		sourceEls.forEach(opt => opt.addEventListener('click', async () => {
			if (sourceSaving || !isCurrent()) return;
			sourceSaving = true;
			sourceEls.forEach(button => { button.disabled = true; });
			try {
				const result = await SG.api.selectSource(opt.dataset.source);
				if (!result.ok) throw new Error(t('set.sourceSwitchFailed'));
				D.getState().config.downloadSource = result.selected;
				D.getState().config.useMirror = result.useMirror;
				D.toast(t('set.sourceSwitched', { name: sourceLabel(result.selected) }));
				if (isCurrent()) D.closeModal();
				D.invalidate('settings');
				const button = document.getElementById('btnSourceChange');
				if (button) button.textContent = t('set.sourceCurrent', { name: sourceLabel(result.selected) });
			} catch (error) { D.toast(t('set.sourceSwitchFailed') + (error.message || t('common.unknownError'))); }
			finally { sourceSaving = false; sourceEls.forEach(button => { button.disabled = false; }); }
		}));
	} catch (error) {
		if (!isCurrent()) return;
		host.querySelector('.source-list').innerHTML = `<div role="alert"><p>${esc(t('set.sourceLoadFailed'))}</p>
			<details class="tech-details"><summary>${esc(t('content.techDetails'))}</summary><pre class="tech-body">${esc(error.message || t('common.unknownError'))}</pre></details>
			<button class="modal-btn primary" id="scRetry">${esc(t('dl.retry'))}</button></div>`;
		document.getElementById('scRetry').onclick = openSourcePicker;
	}
}

// GENSETTINGS-HEAD-END

function aiActiveName(cfg) {
	const list = cfg.aiProviders || [];
	const cur = list.find(p => p.id === cfg.selectedAiProviderId);
	return cur ? cur.name : t('set.aiNotSet');
}

function renderAccountCards(accounts) {
	if (!accounts || !accounts.length) return '<div class="account-empty">' + esc(t('set.clickAddAccount')) + '</div>';
	return accounts.map(a => {
		const typeLabel = a.type === 'microsoft' ? t('acc.microsoft') : a.type === 'authlib' ? t('acc.authlib') : t('acc.offline');
		const badge = a.selected ? '<span class="account-current">' + esc(t('set.currentAccount')) + '</span>' : '<span class="account-use">' + esc(t('set.useAccount')) + '</span>';
		return '<div class="account-card' + (a.selected ? ' selected' : '') + '" data-account="' + esc(a.id) + '" role="button" tabindex="0">' +
			'<span class="account-card-avatar">' + SG.skinVisuals.faceThumb(40, a.skins && a.skins[0]) + '</span>' +
			'<span class="account-card-body">' +
				'<span class="account-card-name">' + esc(a.userName || 'Player') + '</span>' +
				'<span class="account-card-type">' + esc(typeLabel) + '</span>' +
				'<span class="account-card-stats">' +
					'<span class="account-stat">' + esc(t('set.skinCount', { n: a.skinCount || 0 })) + '</span>' +
					'<span class="account-stat">' + esc(t('set.capeCount', { n: a.capeCount || 0 })) + '</span>' +
				'</span>' +
			'</span>' +
			badge +
			'<span class="account-card-del" data-del="' + esc(a.id) + '" role="button" tabindex="0">' + esc(t('set.deleteAccount')) + '</span>' +
		'</div>';
	}).join('');
}

/* ==================== 披风预览（T-27） ====================
   只渲染**当前选中账号**的披风，位置在账户卡网格下方。
   图片一律走本地只读代理 /api/accounts/{id}/cape-image：前端不直接读
   capes[].url（配置是用户可写文件，直连等于把 SSRF 面交给页面）。
   这里只拼字符串；图片失败降级由 bindSettings 的事件绑定负责。 */

function capeImageUrl(accountId, index) {
	// mock / 设计预览（file://）下没有本地 API 服务，/api/... 必然 404：直接给内联 SVG
	// 数据 URI，预览同样能看到缩略图与徽章。live 仍走只读代理（<img> 带不了 header，
	// token 走查询参数，后端有等价校验）。
	if (typeof SG !== 'undefined' && SG.apiMode !== 'live') return mockCapeThumbUri(index);
	const token = SG.apiToken || '';
	return '/api/accounts/' + encodeURIComponent(accountId) +
		'/cape-image?index=' + encodeURIComponent(String(index)) +
		'&token=' + encodeURIComponent(token);
}

/* mock 模式没有 HTTP 路由可加载 /api/...，给 64×32 的披风形状 SVG（颜色按序号轮换）。
   数据 URI 经 encodeURIComponent 后不含 &/引号，过 esc() 也安全。 */
function mockCapeThumbUri(index) {
	const colors = ['#4f7cff', '#3ecf8e', '#f5a623', '#9b5de5', '#ef476f', '#06d6a0'];
	const base = colors[Math.abs(Number(index) || 0) % colors.length];
	const dark = '#1f2733';
	const svg = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 32'>" +
		"<rect width='64' height='32' fill='none'/>" +
		"<rect x='22' y='2' width='20' height='6' rx='1' fill='" + dark + "'/>" +
		"<path d='M14 8h36v16l-18 8-18-8z' fill='" + base + "'/>" +
		"<path d='M22 8h20v4l-10 3-10-3z' fill='" + dark + "'/>" +
		"</svg>";
	return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function capeLabel(cape, index) {
	const alias = cape && cape.alias ? String(cape.alias).trim() : '';
	return alias || t('set.capeItem', { n: index + 1 });
}

function renderCapeStrip(account) {
	const owner = account ? String(account.userName || 'Player') : '';
	const head = '<div class="cape-strip-head">' +
		'<span class="cape-strip-title">' + esc(t('set.capeSection')) + '</span>' +
		(account ? '<span class="cape-strip-owner">' + esc(t('set.capeOwner', { name: owner })) + '</span>' : '') +
		'</div>';

	if (!account) {
		return '<div class="cape-strip" data-cape-state="signed-out">' + head +
			'<div class="cape-empty" role="status">' + esc(t('set.capeEmptySignedOut')) + '</div></div>';
	}

	const capes = Array.isArray(account.capes) ? account.capes : [];
	if (!capes.length) {
		return '<div class="cape-strip" data-cape-state="empty">' + head +
			'<div class="cape-empty" role="status">' + esc(t('set.capeEmpty')) + '</div></div>';
	}

	const cards = capes.map((cape, index) => {
		const label = capeLabel(cape, index);
		// live 路径经 api.js 归一化成 active；mock 夹具与后端线格式一致用 isActive。
		// 两把都认，避免哪条路径漏归一化就丢「当前」徽章。
		const active = !!cape && (cape.active === true || cape.isActive === true);
		const src = cape && cape.url ? capeImageUrl(account.id, index) : '';
		return '<div class="cape-card" role="listitem">' +
			SG.skinVisuals.capeThumb({ src, label: t('set.capeThumbAlt', { name: label }) }) +
			'<span class="cape-meta">' +
				'<span class="cape-name" title="' + esc(label) + '">' + esc(label) + '</span>' +
				(active ? '<span class="cape-badge">' + esc(t('set.capeActive')) + '</span>' : '') +
			'</span>' +
		'</div>';
	}).join('');

	// authlib 只有一条、且 IsActive 恒 false（「未知」不是「未启用」）：不标「当前」，明示来源限制。
	const note = account.type === 'authlib'
		? '<div class="cape-note">' + esc(t('set.capeAuthlibNote')) + '</div>'
		: '';

	return '<div class="cape-strip" data-cape-state="ready">' + head +
		'<div class="cape-list" role="list" aria-label="' + esc(t('set.capeSection')) + '">' + cards + '</div>' + note + '</div>';
}

/* ==================== 账户入口：设置页与侧栏共用 ==================== */

/**
 * 微软设备码登录。设置页按钮、侧栏换号、启动时“登录过期”都调用同一个流程，
 * 避免三处各写一套轮询。返回 true 表示登录成功。
 */
async function openMicrosoftLogin() {
	try {
		const info = await SG.api.microsoftDeviceStart();
		if (!info || !info.ok) throw new Error((info && info.message) || '无法创建微软登录码');
		const userCode = info.userCode || '';
		const verifyUrl = info.verificationUriComplete || info.verificationUri || 'https://microsoft.com/link';
		const interval = Math.max(3, info.interval || 5);
		D.openModal([
			'<div class="modal-title">' + esc(t('set.microsoftDeviceTitle')) + '</div>',
			'<div class="page-sub">' + esc(t('set.microsoftDeviceDesc')) + '</div>',
			'<div style="text-align:center;margin:18px 0;padding:22px;background:var(--card);border:1px solid var(--border);border-radius:12px;">',
			'  <div style="font-size:13px;color:var(--muted);margin-bottom:10px;">' + esc(t('set.microsoftDeviceStep1')) + '</div>',
			'  <a href="' + esc(verifyUrl) + '" target="_blank" rel="noopener" style="color:var(--green);font-weight:600;word-break:break-all;">' + esc(verifyUrl) + '</a>',
			'  <div style="font-size:13px;color:var(--muted);margin:14px 0 8px;">' + esc(t('set.microsoftDeviceStep2')) + '</div>',
			'  <div style="font-family:var(--font-head);font-size:34px;font-weight:700;letter-spacing:8px;color:var(--text);">' + esc(userCode) + '</div>',
			'  <div style="font-size:12px;color:var(--muted);margin-top:14px;" id="msDeviceStatus">' + esc(t('set.microsoftDeviceWaiting')) + '</div>',
			'</div>',
			'<div class="modal-actions">',
			'  <button class="modal-btn" id="msDeviceCancel">' + esc(t('common.cancel')) + '</button>',
			'</div>'
		].join(''));
		document.getElementById('msDeviceCancel')?.addEventListener('click', D.closeModal);
		const deadline = Date.now() + (info.expiresIn || 900) * 1000;
		let finished = false;
		while (Date.now() < deadline) {
			await new Promise(r => setTimeout(r, interval * 1000));
			const statusEl = document.getElementById('msDeviceStatus');
			if (!statusEl) break;
			try {
				const poll = await SG.api.microsoftDevicePoll();
				if (poll && poll.ok && poll.status === 'completed') { finished = true; break; }
				if (poll && poll.status === 'failed') { statusEl.textContent = t('set.microsoftDeviceFailed') + (poll.message || ''); break; }
			} catch (pollErr) {
				statusEl.textContent = t('set.microsoftDeviceFailed') + (pollErr.message || '');
				break;
			}
		}
		D.closeModal();
		if (finished) {
			await D.loadAccounts(true);
			D.invalidate('skins');
			D.invalidate('home');
			await rerenderInPlace();
			D.refreshSidebarAccount();
			D.toast(t('set.microsoftSuccess'));
			return true;
		}
		return false;
	} catch (e) {
		D.toast(t('set.microsoftFailed') + (e.message || t('common.unknownError')));
		return false;
	}
}

function validOfflineName(name) {
	return /^[A-Za-z0-9_]{3,16}$/.test(String(name || '').trim());
}

/** 添加离线账户的小窗。设置页和侧栏换号都走这里，统一拒绝默认的 Player。 */
function openOfflineAccountDialog() {
	D.openModal(`
		<div class="modal-title">${esc(t('set.addOfflineTitle'))}</div>
		<div class="page-sub">${esc(t('set.addOfflineDesc'))}</div>
		<div class="modal-field"><span class="modal-label">${esc(t('set.playerNameLabel'))}</span>
			<input class="modal-input" id="mAccName" maxlength="16" placeholder="${esc(t('set.playerNamePlaceholder'))}"></div>
		<div class="modal-hint">${esc(t('set.playerNameHint'))}</div>
		<div class="modal-actions">
			<button class="modal-btn ghost" id="mCancel">${esc(t('common.cancel'))}</button>
			<button class="modal-btn primary" id="mOk">${esc(t('set.add'))}</button>
		</div>`);
	document.getElementById('mCancel').onclick = D.closeModal;
	document.getElementById('mOk').onclick = async () => {
		const name = (document.getElementById('mAccName').value || '').trim();
		if (!validOfflineName(name)) { D.toast(t('set.playerNameRequired')); return; }
		if (name.toLowerCase() === 'player') { D.toast(t('set.playerNameNotDefault')); return; }
		D.closeModal();
		try {
			await SG.api.addOfflineAccount(name);
			await D.loadAccounts(true);
			D.invalidate('skins');
			D.invalidate('home');
			await rerenderInPlace();
			D.refreshSidebarAccount();
			D.toast(t('set.accountAdded', { name }));
		} catch (e) { D.toast(t('set.addFailed') + (e.message || t('common.unknownError'))); }
	};
}

/** 侧栏头像：直接换号 / 添加离线 / Microsoft 登录 / 去设置管理。 */
async function openAccountSwitcher() {
	let accounts = [];
	try { accounts = await D.loadAccounts(true) || []; }
	catch (e) { accounts = (D.getState() && D.getState().accounts) || []; }
	const selected = accounts.find(a => a.selected) || accounts[0] || null;
	const rows = accounts.map(a => {
		const typeLabel = a.type === 'microsoft' ? t('acc.microsoft') : a.type === 'authlib' ? t('acc.authlib') : t('acc.offline');
		return `<button class="account-switch-row${a.selected ? ' selected' : ''}" data-switch-account="${esc(a.id)}" type="button">
			<span class="account-switch-avatar">${SG.skinVisuals.faceThumb(36, a.skins && a.skins[0])}</span>
			<span class="account-switch-main"><b>${esc(a.userName || t('shell.notSignedIn'))}</b><small>${esc(typeLabel)}</small></span>
			${a.selected ? `<span class="account-switch-check">✓</span>` : ''}
		</button>`;
	}).join('');
	const host = D.openModal(`
		<div class="modal-title">${esc(t('acc.switchTitle'))}</div>
		<div class="page-sub">${esc(t('acc.switchDesc'))}</div>
		<div class="account-switch-list">${rows || `<p class="ui-muted">${esc(t('set.clickAddAccount'))}</p>`}</div>
		<div class="account-switch-actions">
			<button class="modal-btn ghost" id="accOffline" type="button">${esc(t('set.addAccount'))}</button>
			<button class="modal-btn primary" id="accMs" type="button">${esc(t('set.microsoftLogin'))}</button>
			<button class="modal-btn ghost" id="accManage" type="button">${esc(t('acc.manage'))}</button>
		</div>
		<div class="modal-actions"><button class="modal-btn" id="accClose" type="button">${esc(t('common.close'))}</button></div>`);
	if (!host) return;
	document.getElementById('accClose').onclick = D.closeModal;
	document.getElementById('accManage').onclick = () => { D.closeModal(); D.goTo('settings'); };
	document.getElementById('accMs').onclick = async () => { D.closeModal(); await openMicrosoftLogin(); };
	document.getElementById('accOffline').onclick = () => { D.closeModal(); openOfflineAccountDialog(); };
	host.querySelectorAll('[data-switch-account]').forEach(card => {
		card.addEventListener('click', async () => {
			const id = card.dataset.switchAccount;
			const target = accounts.find(a => a.id === id);
			if (!target || target.selected) { D.closeModal(); return; }
			try {
				await SG.api.selectAccount(id);
				await D.loadAccounts(true);
				D.invalidate('home');
				D.invalidate('skins');
				await rerenderInPlace();
				D.refreshSidebarAccount();
				D.closeModal();
				D.toast(t('set.switchedTo', { name: target.userName }));
			} catch (err) { D.toast(t('set.switchFailed') + (err.message || '')); }
		});
	});
	void selected;
}

/* ==================== 原文：renderSettings ==================== */

// GENSETTINGS-RENDER-BEGIN
async function renderSettings() {
	await D.loadState();
	const cfg = D.getState().config || {};
	const java = D.getState().java || [];
	const accounts = await D.loadAccounts();
	accountCache = accounts || [];
	const acc = accounts.find(a => a.selected) || accounts[0];
	let storage = null;
	try { storage = await SG.api.getStorage(); } catch (e) { /* 存储信息失败不影响设置页 */ }
	const fmtSize = n => {
		const v = Number(n) || 0;
		if (v >= 1024 * 1024 * 1024) return (v / 1024 / 1024 / 1024).toFixed(1) + ' GB';
		if (v >= 1024 * 1024) return (v / 1024 / 1024).toFixed(0) + ' MB';
		if (v >= 1024) return (v / 1024).toFixed(0) + ' KB';
		return Math.round(v) + ' B';
	};

	const MIN = 2, MAX = 16;
	const gb = Math.max(MIN, Math.min(MAX, (cfg.maxMemoryMb || 4096) / 1024));
	const pct = ((gb - MIN) / (MAX - MIN)) * 100;
	const autoMem = !!cfg.useAutoMemory;
	const useMirror = !!cfg.useMirror;
	const dlSource = cfg.downloadSource || 'official';
	// R2-02：新闻图片 fake-ip/TUN 兼容开关（默认 false，fail closed）
	const newsFakeIp = !!cfg.newsFakeIpCompat;
	// T-77：灵动岛状态胶囊开关（默认开，存 localStorage）
	const islandEnabled = !(SG.island && typeof SG.island.isEnabled === 'function' && !SG.island.isEnabled());
	// T-80：玻璃质感开关（默认开，存 localStorage）
	const glassOn = !(SG.glass && typeof SG.glass.isEnabled === 'function' && !SG.glass.isEnabled());

	const currentJava = java.find(j => j.path === cfg.javaPath);
	const javaLabel = cfg.javaPath
		? (currentJava ? `Java ${currentJava.versionMajor} · ${currentJava.path}` : cfg.javaPath)
		: (java.length ? t('set.javaAuto', { n: java.length }) : t('set.javaBundled'));


	const navIcon = (name) => {
		try { return (SG.icons && typeof SG.icons.svg === 'function') ? SG.icons.svg(name, { size: 16 }) : ''; } catch (e) { return ''; }
	};
	const activeSub = (key) => settingsActiveSection === key ? ' aria-current="page"' : '';
	return `
	<div class="settings-view settings-view-v15">
		<div class="settings-shell">
			<aside class="settings-side">
				<div class="settings-search"><input type="search" id="settingsSearch" placeholder="${esc(t('set.searchPlaceholder'))}" aria-label="${esc(t('set.searchPlaceholder'))}"></div>
				<nav class="settings-subnav" role="navigation" aria-label="${esc(t('set.navLabel'))}">
					<button type="button" class="subnav-item set-nav-item" data-sub="appearance" data-settings-jump="set-appearance"${activeSub('appearance')}><span class="set-nav-ico" aria-hidden="true">${navIcon('gem')}</span><span class="set-nav-label">${esc(t('set.appearanceSection'))}</span></button>
					<button type="button" class="subnav-item set-nav-item" data-sub="java" data-settings-jump="set-java"${activeSub('java')}><span class="set-nav-ico" aria-hidden="true">${navIcon('layers')}</span><span class="set-nav-label">${esc(t('set.javaSection'))}</span></button>
					<button type="button" class="subnav-item set-nav-item" data-sub="download" data-settings-jump="set-download"${activeSub('download')}><span class="set-nav-ico" aria-hidden="true">${navIcon('download')}</span><span class="set-nav-label">${esc(t('set.downloadSection'))}</span></button>
					<button type="button" class="subnav-item set-nav-item" data-sub="account" data-settings-jump="set-account"${activeSub('account')}><span class="set-nav-ico" aria-hidden="true">${navIcon('user')}</span><span class="set-nav-label">${esc(t('set.accountSection'))}</span></button>
					<button type="button" class="subnav-item set-nav-item" data-sub="ai" data-settings-jump="set-ai"${activeSub('ai')}><span class="set-nav-ico" aria-hidden="true">${navIcon('bell')}</span><span class="set-nav-label">${esc(t('set.aiSection'))}</span></button>
					<button type="button" class="subnav-item set-nav-item" data-sub="update" data-settings-jump="set-update"${activeSub('update')}><span class="set-nav-ico" aria-hidden="true">${navIcon('arrow-up-circle')}</span><span class="set-nav-label">${esc(t('set.updateSection'))}</span></button>
					<button type="button" class="subnav-item set-nav-item" data-sub="storage" data-settings-jump="set-storage"${activeSub('storage')}><span class="set-nav-ico" aria-hidden="true">${navIcon('archive')}</span><span class="set-nav-label">${esc(t('set.storageName'))}</span></button>
					<button type="button" class="subnav-item set-nav-item" data-sub="logs" data-settings-jump="set-logs"${activeSub('logs')}><span class="set-nav-ico" aria-hidden="true">${navIcon('file-text')}</span><span class="set-nav-label">${esc(t('set.logsName'))}</span></button>
					<button type="button" class="subnav-item set-nav-item" data-sub="advanced" data-settings-jump="set-advanced"${activeSub('advanced')}><span class="set-nav-ico" aria-hidden="true">${navIcon('settings')}</span><span class="set-nav-label">${esc(t('set.advancedSection'))}</span></button>
				</nav>
			</aside>
			<div class="settings-main">
				<div class="page-head settings-panel-head"><div><h1 class="page-title">${esc(t('nav.settings'))}</h1><p class="page-sub">${esc(t('set.subtitle'))}</p></div></div>
				<div class="settings-sections">
		<section class="settings-section settings-appearance" id="set-appearance">
			<div class="section-heading">${esc(t('set.appearanceSection'))}</div>
			<div class="section-content">
				<div class="setting-row">
					<div class="setting-info">
						<span class="setting-name">${esc(t('set.appearanceCurrent'))}：<b id="settingsActiveThemeName">${esc((SG.themeStudio && typeof SG.themeStudio.getActiveSummary === 'function' ? SG.themeStudio.getActiveSummary().name : t('theme.builtinName')))}</b></span>
						<span class="setting-desc">${esc(t('set.appearanceDesc'))}</span>
					</div>
					<button class="setting-btn primary" id="btnOpenThemeStudio" type="button">${esc(t('set.appearanceOpen'))}</button>
				</div>
				<div class="setting-divider"></div>
				<div class="setting-row">
					<div class="setting-info">
						<span class="setting-name">${esc(t('set.islandName'))}</span>
						<span class="setting-desc">${esc(t('set.islandDesc'))}</span>
					</div>
					<button class="toggle ${islandEnabled ? 'on' : ''}" id="toggleDynamicIsland" data-toggle="dynamicIsland" aria-label="${esc(t('set.islandName'))}" role="switch" aria-checked="${islandEnabled}"></button>
				</div>
				<div class="setting-divider"></div>
				<div class="setting-row">
					<div class="setting-info">
						<span class="setting-name">${esc(t('set.glassName'))}</span>
						<span class="setting-desc">${esc(t('set.glassDesc'))}</span>
					</div>
					<button class="toggle ${glassOn ? 'on' : ''}" id="toggleGlass" data-toggle="glassEffect" aria-label="${esc(t('set.glassName'))}" role="switch" aria-checked="${glassOn}"></button>
				</div>
			</div>
		</section>
		<div class="settings-section" id="set-java">
			<div class="section-heading">${esc(t('set.javaSection'))}</div>
			<div class="section-content">
				<div class="setting-row">
					<div class="setting-info">
						<span class="setting-name">${esc(t('set.memName'))}</span>
						<span class="setting-desc">${esc(t('set.memDesc'))}</span>
					</div>
					<div class="slider-wrap">
						<input type="range" class="memory-range" id="memSlider" min="2048" max="16384" step="512" value="${Math.round(gb*1024)}" aria-label="${esc(t('set.memName'))}"${autoMem ? ' disabled' : ''}>
						<span class="setting-value" id="memValue">${gb.toFixed(1)} GB</span>
					</div>
				</div>
				<div class="setting-divider"></div>
				<div class="setting-row">
					<div class="setting-info">
						<span class="setting-name">${esc(t('set.autoMemName'))}</span>
						<span class="setting-desc">${esc(t('set.autoMemDesc'))}</span>
					</div>
					<button class="toggle ${autoMem ? 'on' : ''}" data-toggle="autoMem" aria-label="${esc(t('set.autoMemName'))}" role="switch" aria-checked="${autoMem}"></button>
				</div>
				<div class="setting-divider"></div>
				<div class="setting-row">
					<div class="setting-info">
						<span class="setting-name">${esc(t('set.javaPathName'))}</span>
						<span class="setting-desc">${esc(t('set.javaPathDesc'))}</span>
					</div>
					<button class="setting-btn" id="btnJrePath">${esc(javaLabel)}</button>
				</div>
			</div>
		</div>

		<div class="settings-section" id="set-download">
			<div class="section-heading">${esc(t('set.downloadSection'))}</div>
			<div class="section-content">
				<div class="setting-row">
					<div class="setting-info">
						<span class="setting-name">${esc(t('set.fakeIpName'))}</span>
						<span class="setting-desc">${esc(t('set.fakeIpDesc'))}</span>
					</div>
					<button class="toggle ${newsFakeIp ? 'on' : ''}" data-toggle="newsFakeIp" aria-label="${esc(t('set.fakeIpName'))}" role="switch" aria-checked="${newsFakeIp}"></button>
				</div>
				<div class="setting-divider"></div>
				<div class="setting-row">
					<div class="setting-info">
						<span class="setting-name">${esc(t('set.proxyName'))}</span>
						<span class="setting-desc">${esc(t('set.proxyDesc'))}</span>
					</div>
					<button class="setting-btn" id="btnProxy">${esc(t('set.proxyConfigure'))}</button>
				</div>

			</div>
		</div>

        <section class="settings-section settings-quick" id="set-quick"><div class="section-heading">${esc(t('set.quickName'))}</div><div class="section-content"><p class="ui-muted">${esc(t('set.quickDesc'))}</p><button class="setting-btn" id="btnQuick">${esc(t('set.quickConfigure'))}</button></div></section>
        <section class="settings-section settings-logs" id="set-logs"><div class="section-heading">${esc(t('set.logsName'))}</div><div class="section-content"><p class="ui-muted">${esc(t('set.logsDesc'))}</p><div class="settings-logs-actions"><button class="setting-btn primary" id="btnViewLogs">${esc(t('set.viewLogs'))}</button><button class="setting-btn" id="btnOpenLogs">${D.uiIcon('folder')}${esc(t('set.openLogs'))}</button></div></div></section>
		<section class="settings-section settings-storage" id="set-storage"><div class="section-heading">${esc(t('set.storageName'))}</div><div class="section-content">
			<div class="storage-rows">
				<div class="storage-row"><span>${esc(t('set.storageInstances'))}</span><b>${esc(storage ? fmtSize(storage.instances) : '—')}</b></div>
				<div class="storage-row"><span>${esc(t('set.storageCache'))}</span><b>${esc(storage ? fmtSize(storage.cache) : '—')}</b></div>
				<div class="storage-row"><span>${esc(t('set.storageLogs'))}</span><b>${esc(storage ? fmtSize(storage.logs) : '—')}</b></div>
			</div>
			<p class="ui-muted">${esc(t('set.storageHint'))}</p>
			<div class="storage-actions"><button class="setting-btn" id="btnCleanCache">${esc(t('set.cleanCache'))}</button><button class="setting-btn" id="btnCleanLogs">${esc(t('set.cleanLogs'))}</button><button class="setting-btn" id="btnStorageRefresh">${esc(t('set.refreshStorage'))}</button></div>
		</div></section>

		<div class="settings-section" id="set-update">
			<div class="section-heading">${esc(t('set.updateSection'))}</div>
			<div class="section-content">
				<div class="setting-row">
					<div class="setting-info">
						<span class="setting-name">${esc(t('set.updateVersion'))}</span>
						<span class="setting-desc" id="updateCurVer">…</span>
					</div>
					<button class="setting-btn" id="btnCheckUpdate">${esc(t('set.checkUpdate'))}</button>
				</div>
				<div class="setting-divider"></div>
				<div id="updateStatus" class="update-status"></div>
				<div id="updateTrust" class="update-trust-host"></div>
			</div>
		</div>

		<div class="settings-section" id="set-ai">
			<div class="section-heading">${esc(t('set.aiSection'))}</div>
			<div class="section-content">
				<div class="setting-row">
					<div class="setting-info">
						<span class="setting-name">${esc(t('set.aiEnableName'))}</span>
						<span class="setting-desc">${esc(t('set.aiEnableDesc'))}</span>
					</div>
					<button class="toggle ${cfg.aiDiagnosisEnabled ? 'on' : ''}" data-toggle="aiDiag" aria-label="${esc(t('set.aiEnableName'))}" role="switch" aria-checked="${!!cfg.aiDiagnosisEnabled}"${aiSettingsSaving ? ' disabled' : ''}></button>
				</div>
				<div class="setting-divider"></div>
				<div class="setting-row">
				<div class="setting-info">
					<span class="setting-name">${esc(t('set.aiSection'))}</span>
					<span class="setting-desc">${esc(aiActiveName(cfg))}</span>
				</div>
				<button class="setting-btn" id="btnAiManage">${esc(t('set.aiManage'))}</button>
			</div>
			</div>
		</div>
        </div>
		<div class="settings-section" id="set-advanced">
				<div class="section-heading">${esc(t('set.advancedSection'))}</div>
				<div class="section-content">
					<div class="setting-row">
						<div class="setting-info">
							<span class="setting-name">${esc(t('set.sourceName'))}</span>
							<span class="setting-desc">${esc(t('set.sourceDesc'))}</span>
						</div>
						<div class="source-select" id="sourceSelect">
							<button class="setting-btn" id="btnSourceChange">${esc(t('set.sourceCurrent', { name: sourceLabel(dlSource) }))}</button>
						</div>
					</div>
				</div>
			</div>
		<div class="settings-section" id="set-account">
			<div class="section-heading">${esc(t('set.accountSection'))}</div>
			<div class="section-content">
				<div class="account-login-actions">
					<button class="setting-btn" id="btnMsLogin">${esc(t('set.microsoftLogin'))}</button>
					<button class="setting-btn" id="btnAuthlibLogin">${esc(t('set.authlibLogin'))}</button>
					<button class="setting-btn" id="btnAddAccount">${esc(t('set.addAccount'))}</button>
				</div>
				<div class="account-cards" id="accountCards">${renderAccountCards(accounts)}</div>
				${renderCapeStrip(acc)}
			</div>
		</div>
		<div class="settings-section">
			<div class="section-heading">${esc(t('set.feedbackSection'))}</div>
			<div class="section-content">
				<div class="setting-row">
					<div class="setting-info">
						<span class="setting-name">${esc(t('set.feedbackName'))}</span>
						<span class="setting-desc">${esc(t('set.feedbackDesc'))}</span>
					</div>
					<button class="setting-btn" id="btnFeedback">${esc(t('set.feedbackOpen'))}</button>
				</div>
			</div>
		</div>
			</div>
		</div>
	</div>
	</div>`;
}
// GENSETTINGS-RENDER-END

/* ==================== 原文：bindSettings ==================== */

// GENSETTINGS-BIND-BEGIN
function bindSettings(el) {
	// 批次 D：左栏聚焦子分区（只展示当前分区；搜索时跨分区展示匹配行）
	const searchInput = el.querySelector('#settingsSearch');
	let emptyTip = searchInput ? el.querySelector('.settings-search-empty') : null;
	if (searchInput && !emptyTip) {
		emptyTip = document.createElement('div');
		emptyTip.className = 'settings-search-empty';
		if (emptyTip) emptyTip.hidden = true;
		emptyTip.textContent = t('set.searchEmpty');
		const host = searchInput ? searchInput.parentElement : null;
		if (host && host.parentNode) host.parentNode.insertBefore(emptyTip, host.nextSibling);
		else el.appendChild(emptyTip);
	}
	const sectionPanels = [...el.querySelectorAll('.settings-section')].filter(s => /^set-(appearance|java|download|account|ai|update|storage|logs|advanced)$/.test(s.id || ''));
	const navButtons = [...el.querySelectorAll('.settings-subnav [data-sub]')];
	const showSection = (sub) => {
		if (!navButtons.some(b => b.dataset.sub === sub)) return;
		settingsActiveSection = sub;
		navButtons.forEach(b => b.setAttribute('aria-current', b.dataset.sub === sub ? 'page' : 'false'));
		sectionPanels.forEach(p => { p.hidden = p.id !== 'set-' + sub; });
	};
	const filterRows = (q) => {
		let matched = 0;
		el.querySelectorAll('.setting-row').forEach(row => {
			const name = (row.querySelector('.setting-name') || row).textContent.toLowerCase();
			const hide = !!q && !name.includes(q);
			row.hidden = hide;
			if (!hide) matched++;
		});
		if (q) {
			navButtons.forEach(b => b.setAttribute('aria-current', 'false'));
			sectionPanels.forEach(p => { p.hidden = ![...p.querySelectorAll('.setting-row')].some(r => !r.hidden); });
		} else {
			showSection(settingsActiveSection);
		}
		if (emptyTip) emptyTip.hidden = !q || matched > 0;
	};
	if (searchInput) {
		searchInput.addEventListener('input', () => filterRows(searchInput.value.trim().toLowerCase()));
	}
	navButtons.forEach(btn => {
		btn.addEventListener('click', () => {
			if (searchInput && searchInput.value) searchInput.value = '';
			el.querySelectorAll('.setting-row').forEach(row => { row.hidden = false; });
			if (emptyTip) emptyTip.hidden = true;
			showSection(btn.dataset.sub || 'appearance');
			try { const cp = document.getElementById('contentPanel'); if (cp) cp.scrollTop = 0; } catch (e) { /* ignore */ }
		});
	});
	showSection(settingsActiveSection);
	// 内存滑块（2–16 GB）→ 真实写入 maxMemoryMb
 const slider=el.querySelector('#memSlider');
 if(slider){
  slider.addEventListener('input',()=>{el.querySelector('#memValue').textContent=(Number(slider.value)/1024).toFixed(1)+' GB';});
  slider.addEventListener('change',async()=>{const previous=D.getState().config.maxMemoryMb;try{await SG.api.updateConfig({maxMemoryMb:Number(slider.value),useAutoMemory:false});D.getState().config.maxMemoryMb=Number(slider.value);D.invalidate('home');}catch(err){slider.value=String(previous);el.querySelector('#memValue').textContent=(previous/1024).toFixed(1)+' GB';D.toast(err.message||t('common.unknownError'));}});
 }

	// 开关 → 真实写入
	// 保存期间去重；AI 分支同时保护语言重绘后的新控件，成功同步状态、失败回滚。
	// 注意：参数名用 toggle 而非 t，避免遮蔽顶层 i18n 函数 t(key)
	// 注意：必须用 contains + 显式设 on，避免依赖 DOM classList.toggle() 的返回值
	// （测试桩的 classList.toggle 不返回 boolean，会让 on 变 undefined）
	const submittingToggles = new Set();
	el.querySelectorAll('.toggle').forEach(toggle => {
		toggle.addEventListener('click', () => {
			const key = toggle.dataset.toggle;
			if (key === 'autoMem') {
				if(submittingToggles.has(key))return;
				submittingToggles.add(key);toggle.disabled=true;
				const previous=toggle.classList.contains('on');
				const on = !toggle.classList.contains('on');
				toggle.classList.toggle('on', on);
				toggle.setAttribute('aria-checked', on ? 'true' : 'false');
				SG.api.updateConfig({ useAutoMemory: on }).then(()=>{D.getState().config.useAutoMemory=on;}).catch(err=>{toggle.classList.toggle('on',previous);toggle.setAttribute('aria-checked',String(previous));if(s)s.disabled=previous;D.toast(err.message||t('common.unknownError'));}).finally(()=>{submittingToggles.delete(key);toggle.disabled=false;});
				const s = el.querySelector('#memSlider');
				if (s) s.disabled = on;
				D.invalidate('home');
			} else if (key === 'aiDiag') {
				if (aiSettingsSaving) return;
				aiSettingsSaving = true;
				const previous = !!D.getState().config.aiDiagnosisEnabled;
				const desired = !previous;
				const show = (value, busy) => document.querySelectorAll('[data-toggle="aiDiag"]').forEach(button => {
					button.classList.toggle('on', value); button.setAttribute('aria-checked', String(value)); button.disabled = busy;
				});
				show(desired, true);
				SG.api.updateConfig({ aiDiagnosisEnabled: desired }).then(result => {
					const value = result && result.config && typeof result.config.aiDiagnosisEnabled === 'boolean' ? result.config.aiDiagnosisEnabled : desired;
					D.getState().config.aiDiagnosisEnabled = value; show(value, true);
				}).catch(error => {
					D.getState().config.aiDiagnosisEnabled = previous; show(previous, true);
					D.toast(t('set.aiToggleSaveFailed') + (error.message || t('common.unknownError')));
				}).finally(() => { aiSettingsSaving = false; show(!!D.getState().config.aiDiagnosisEnabled, false); });
			} else if (key === 'newsFakeIp') {
				// R2-02：连点去重（in-flight 时第二次点击直接拒绝）
				if (submittingToggles.has(key)) return;
				submittingToggles.add(key);
				toggle.disabled = true;
				const on = !toggle.classList.contains('on');
				toggle.classList.toggle('on', on);
				toggle.setAttribute('aria-checked', on ? 'true' : 'false');
				const desired = on;
				SG.api.updateConfig({ newsFakeIpCompat: desired })
					.then((res) => {
						if (res && res.config) Object.assign(D.getState().config, res.config);
						else D.getState().config.newsFakeIpCompat = desired;
						submittingToggles.delete(key);
						toggle.disabled = false;
						D.toast(t('set.fakeIpSaved'));
					})
					.catch((err) => {
						// 失败回滚：class/ARIA/D.getState() 全部恢复为点击前的值
						const cur = !!(D.getState().config && D.getState().config.newsFakeIpCompat);
						toggle.classList.toggle('on', cur);
						toggle.setAttribute('aria-checked', cur ? 'true' : 'false');
						submittingToggles.delete(key);
						toggle.disabled = false;
						D.toast(t('set.fakeIpSaveFailed') + (err && err.message ? err.message : t('common.unknownError')));
					});
			} else if (key === 'dynamicIsland') {
				const on = !toggle.classList.contains('on');
				toggle.classList.toggle('on', on);
				toggle.setAttribute('aria-checked', on ? 'true' : 'false');
				if (SG.island && typeof SG.island.setEnabled === 'function') {
					SG.island.setEnabled(on);
				}
			} else if (key === 'glassEffect') {
				const on = !toggle.classList.contains('on');
				toggle.classList.toggle('on', on);
				toggle.setAttribute('aria-checked', on ? 'true' : 'false');
				if (SG.glass && typeof SG.glass.setEnabled === 'function') {
					SG.glass.setEnabled(on);
				}
			}
		});
	});
	// 下载源选择
	el.querySelector('#btnSourceChange')?.addEventListener('click', openSourcePicker);
	// 代理配置
	el.querySelector('#btnProxy')?.addEventListener('click', () => {
		const cfg = D.getState().config || {};
		const enabled = !!cfg.proxyEnabled;
		D.openModal(`
			<div class="modal-title">${esc(t('set.proxyName'))}</div>
			<div class="page-sub">${esc(t('set.proxyDesc'))}</div>
			<div class="modal-field" style="flex-direction:row;align-items:center;gap:10px">
				<label style="font-size:13px;color:var(--text,#e8ecf4)">${esc(t('set.proxyEnable'))}</label>
				<button class="toggle ${enabled ? 'on' : ''}" id="proxyToggle" role="switch" aria-checked="${enabled}"></button>
			</div>
			<div class="modal-field"><span class="modal-label">${esc(t('set.proxyHost'))}</span><input class="modal-input" id="pHost" value="${esc(cfg.proxyHost || '')}" placeholder="127.0.0.1"></div>
			<div class="modal-field"><span class="modal-label">${esc(t('set.proxyPort'))}</span><input class="modal-input" id="pPort" value="${esc(cfg.proxyPort || '')}" placeholder="7890" type="number"></div>
			<div class="modal-field"><span class="modal-label">${esc(t('set.proxyUser'))}</span><input class="modal-input" id="pUser" value="${esc(cfg.proxyUsername || '')}" placeholder="${esc(t('set.proxyUserOptional'))}"></div>
			<div class="modal-field"><span class="modal-label">${esc(t('set.proxyPass'))}</span><input class="modal-input" id="pPass" value="${esc(cfg.proxyPassword || '')}" type="password" placeholder="${esc(t('set.proxyPassOptional'))}"></div>
			<div class="modal-actions">
				<button class="modal-btn ghost" id="pCancel">${esc(t('common.cancel'))}</button>
				<button class="modal-btn primary" id="pOk">${esc(t('common.save'))}</button>
			</div>`);
		document.getElementById('pCancel').onclick = D.closeModal;
		document.getElementById('proxyToggle').onclick = () => {
			const t = document.getElementById('proxyToggle');
			t.classList.toggle('on');
			t.setAttribute('aria-checked', t.classList.contains('on') ? 'true' : 'false');
		};
		let proxySaving = false;
		const proxyOkBtn = document.getElementById('pOk');
		proxyOkBtn.onclick = async () => {
			if (proxySaving || proxyOkBtn.disabled) return;
			const payload = {
				proxyEnabled: document.getElementById('proxyToggle').classList.contains('on'),
				proxyHost: document.getElementById('pHost').value.trim(),
				proxyPort: parseInt(document.getElementById('pPort').value, 10) || 0,
				proxyUsername: document.getElementById('pUser').value.trim(),
				proxyPassword: document.getElementById('pPass').value,
			};
			proxySaving = true;
			proxyOkBtn.disabled = true;
			try {
				const res = await SG.api.updateConfig(payload);
				if (res && res.ok === false) {
					throw new Error(res.message || res.error || '');
				}
				const st = D.getState();
				if (st && st.config) Object.assign(st.config, payload);
				try { await D.loadState(true); } catch { /* 状态回读失败不掩盖已落盘 */ }
				D.closeModal();
				D.toast(t('set.proxySaved'));
			} catch (err) {
				D.toast(t('set.proxyFailed') + (extractErrorReason(err) || t('common.unknownError')));
			} finally {
				proxySaving = false;
				if (proxyOkBtn.isConnected !== false) proxyOkBtn.disabled = false;
			}
		};
	});
	// AI 提供商管理
	el.querySelector('#btnAiManage')?.addEventListener('click', () => D.openAiManage());
	// 快捷操作
	el.querySelector('#btnQuick')?.addEventListener('click', () => {
		const cfg = D.getState().config || {};
		// D3②：自动备份是**实例级**开关，绑当前选中实例（没有实例时禁用该行）
		const insts = D.getState().instances || [];
		const selInst = insts.find(i => i.selected) || insts[0] || null;
		const instAutoBackup = !!(selInst && selInst.autoBackupOnExit);
		D.openModal(`
			<div class="modal-title">${esc(t('set.quickName'))}</div>
			<div class="page-sub">${esc(t('set.quickDesc'))}</div>
			<div class="quick-opt">
				<button class="toggle ${cfg.minimizeOnLaunch ? 'on' : ''}" id="qMin" role="switch" aria-checked="${!!cfg.minimizeOnLaunch}"></button>
				<span class="quick-label">${esc(t('set.quickMinimize'))}</span>
			</div>
			<div class="quick-opt">
				<button class="toggle ${cfg.autoCloseOnExit ? 'on' : ''}" id="qClose" role="switch" aria-checked="${!!cfg.autoCloseOnExit}"></button>
				<span class="quick-label">${esc(t('set.quickClose'))}</span>
			</div>
			<div class="quick-opt">
				<button class="toggle ${instAutoBackup ? 'on' : ''}" id="qAutoBackup" role="switch" aria-checked="${!!instAutoBackup}" ${selInst ? '' : 'disabled'}></button>
				<span class="quick-label">${esc(t('set.quickAutoBackup'))}</span>
			</div>
			<div class="modal-actions">
				<button class="modal-btn ghost" id="qCancel">${esc(t('common.cancel'))}</button>
				<button class="modal-btn primary" id="qOk">${esc(t('common.save'))}</button>
			</div>`);
		document.getElementById('qCancel').onclick = D.closeModal;
		const bindToggle = (id) => document.getElementById(id).onclick = () => {
			const t = document.getElementById(id);
			t.classList.toggle('on');
			t.setAttribute('aria-checked', t.classList.contains('on') ? 'true' : 'false');
		};
		bindToggle('qMin'); bindToggle('qClose'); bindToggle('qAutoBackup');
		let quickSaving = false;
		const quickOkBtn = document.getElementById('qOk');
		quickOkBtn.onclick = async () => {
			if (quickSaving || quickOkBtn.disabled) return;
			const payload = {
				minimizeOnLaunch: document.getElementById('qMin').classList.contains('on'),
				autoCloseOnExit: document.getElementById('qClose').classList.contains('on'),
			};
			const wantAutoBackup = document.getElementById('qAutoBackup').classList.contains('on');
			const needsInstanceSave = !!(selInst && wantAutoBackup !== !!selInst.autoBackupOnExit);
			quickSaving = true;
			quickOkBtn.disabled = true;
			try {
				const cfgRes = await SG.api.updateConfig(payload);
				if (cfgRes && cfgRes.ok === false) {
					throw new Error(cfgRes.message || cfgRes.error || '');
				}
				const st = D.getState();
				if (st && st.config) Object.assign(st.config, payload);
				// D3②：实例级开关单独走 /api/instances/{id}/settings，不塞进全局 config
				if (needsInstanceSave) {
					const instRes = await SG.api.updateInstanceSettings(selInst.id, { autoBackupOnExit: wantAutoBackup });
					if (instRes && instRes.ok === false) {
						throw new Error(instRes.message || instRes.error || '');
					}
					selInst.autoBackupOnExit = wantAutoBackup;
				}
				try { await D.loadState(true); } catch { /* 状态回读失败不掩盖已落盘 */ }
				D.closeModal();
				D.toast(t('set.quickSaved'));
			} catch (err) {
				D.toast(t('set.quickFailed') + (extractErrorReason(err) || t('common.unknownError')));
			} finally {
				quickSaving = false;
				if (quickOkBtn.isConnected !== false) quickOkBtn.disabled = false;
			}
		};
	});
	el.querySelector('#btnJrePath')?.addEventListener('click', async () => {
		const btn = el.querySelector('#btnJrePath');
		if (!btn || btn.disabled) return;
		const java = D.getState().java || [];
		if (!java.length) { D.toast(t('set.jreNotFound')); return; }
		const cfg = D.getState().config || {};
		const idx = java.findIndex(j => j.path === cfg.javaPath);
		const next = java[(idx + 1) % java.length]; // 循环切换到下一个 JDK
		btn.disabled = true;
		try {
			const res = await SG.api.updateConfig({ javaPath: next.path });
			if (res && res.ok === false) {
				throw new Error(res.message || res.error || '');
			}
			const st = D.getState();
			if (st && st.config) st.config.javaPath = next.path;
			try { await D.loadState(true); } catch { /* 保持已更新的本地视图 */ }
			if (btn.isConnected !== false) btn.textContent = `Java ${next.versionMajor} · ${next.path}`;
			D.toast(t('set.javaSwitched', { ver: next.versionText }));
		} catch (err) {
			D.toast(t('set.switchFailed') + (extractErrorReason(err) || t('common.unknownError')));
		} finally {
			if (btn.isConnected !== false) btn.disabled = false;
		}
	});
	el.querySelector('#btnOpenThemeStudio')?.addEventListener('click', () => {
		D.openThemeStudio();
	});
	el.querySelector('#btnViewLogs')?.addEventListener('click', () => {
		D.openLogViewer({ source: 'launcher' });
	});
	el.querySelector('#btnOpenLogs')?.addEventListener('click', () => {
		SG.api.openLogDirectory().then(r => {
			if (!r.ok) D.toast(t('set.logsFailed'));
		}).catch(e => D.toast(t('set.logsFailed') + (e.message || '')));
	});
	const cleanStorage = async (target, btn) => {
		if (!btn || btn.disabled) return;
		if (typeof D.confirmAction !== 'function') { if (!D.confirm(t('set.storageCleanConfirm'))) return; } else if (!(await confirmDanger({ title: t('common.confirmTitle'), message: t('set.storageCleanConfirm'), confirmLabel: t('common.confirm'), danger: true }))) return;
		btn.disabled = true;
		try {
			const res = await SG.api.cleanStorage([target]);
			D.toast(t('set.storageCleaned', { size: (res.freed / 1024 / 1024).toFixed(0) + ' MB' }));
			await rerenderInPlace();
		} catch (e) { D.toast(t('set.storageCleanFailed') + (extractErrorReason(e) || t('common.unknownError'))); }
		finally { if (btn.isConnected !== false) btn.disabled = false; }
	};
	el.querySelector('#btnCleanCache')?.addEventListener('click', e => cleanStorage('cache', e.currentTarget));
	el.querySelector('#btnCleanLogs')?.addEventListener('click', e => cleanStorage('logs', e.currentTarget));
	el.querySelector('#btnStorageRefresh')?.addEventListener('click', () => rerenderInPlace());
	el.querySelector('#btnMsLogin')?.addEventListener('click', async () => {
		const btn = el.querySelector('#btnMsLogin');
		if (!btn || btn.disabled) return;
		btn.disabled = true;
		btn.textContent = t('set.microsoftLoggingIn');
		try { await openMicrosoftLogin(); }
		finally {
			const b = document.getElementById('view-settings')?.querySelector('#btnMsLogin');
			if (b) { b.disabled = false; b.textContent = t('set.microsoftLogin'); }
		}
	});
	// 外置登录（皮肤站预设）
	el.querySelector('#btnAuthlibLogin')?.addEventListener('click', () => {
		const presetOptions = AUTH_PRESETS.map((p, i) =>
			`<button class="auth-preset ${i === 0 ? 'active' : ''}" data-url="${esc(p.url)}" data-desc="${esc(p.desc)}">${esc(p.name)}<span class="auth-preset-desc">${esc(p.desc)}</span></button>`).join('');
		D.openModal(`
			<div class="modal-title">${esc(t('set.authlibTitle'))}</div>
			<div class="page-sub">${esc(t('set.authlibDesc'))}</div>
			<div class="auth-presets" id="authPresets">${presetOptions}</div>
			<div class="modal-field">
				<span class="modal-label">${esc(t('set.authServerLabel'))}</span>
				<input class="modal-input" id="mAuthUrl" value="https://littleskin.cn" placeholder="https://example.com">
			</div>
			<div class="modal-field">
				<span class="modal-label">${esc(t('set.authUserLabel'))}</span>
				<input class="modal-input" id="mAuthUser" placeholder="用户名 / 邮箱">
			</div>
			<div class="modal-field">
				<span class="modal-label">${esc(t('set.authPassLabel'))}</span>
				<input class="modal-input" id="mAuthPass" type="password" placeholder="••••••••">
			</div>
			<div class="modal-actions">
				<button class="modal-btn ghost" id="mCancel">${esc(t('common.cancel'))}</button>
				<button class="modal-btn primary" id="mOk">${esc(t('set.add'))}</button>
			</div>`);
		document.getElementById('mCancel').onclick = D.closeModal;
		const presetWrap = document.getElementById('authPresets');
		if (presetWrap) {
			presetWrap.querySelectorAll('.auth-preset').forEach(p => p.addEventListener('click', () => {
				presetWrap.querySelectorAll('.auth-preset').forEach(x => x.classList.remove('active'));
				p.classList.add('active');
				document.getElementById('mAuthUrl').value = p.dataset.url;
			}));
		}
		document.getElementById('mOk').onclick = async () => {
			const serverUrl = document.getElementById('mAuthUrl').value.trim();
			const userName = document.getElementById('mAuthUser').value.trim();
			const password = document.getElementById('mAuthPass').value;
			if (!serverUrl || !userName || !password) { D.toast(t('set.authFieldsRequired')); return; }
			D.closeModal();
			try {
				await SG.api.authlibLogin(serverUrl, userName, password);
				await D.loadAccounts(true);
				D.invalidate('skins');
				await rerenderInPlace();
				D.refreshSidebarAccount();
				D.toast(t('set.authlibSuccess', { name: userName }));
			} catch (e) { D.toast(t('set.authlibFailed') + (e.message || t('common.unknownError'))); }
		};
	});
	el.querySelector('#btnSignOut')?.addEventListener('click', () => {
		if (accountCache.length <= 1) { D.toast(t('set.onlyOneAccount')); return; }
		const cur = accountCache.findIndex(a => a.selected);
		const next = accountCache[(cur + 1) % accountCache.length];
		SG.api.selectAccount(next.id).then(async () => {
			await D.loadAccounts(true);
			D.invalidate('skins');
			await rerenderInPlace();
			D.refreshSidebarAccount();
			D.toast(t('set.switchedTo', { name: next.userName }));
		}).catch(err => D.toast(t('set.switchFailed') + (err.message || '')));
	});
	el.querySelector('#btnAddAccount')?.addEventListener('click', () => {
		openOfflineAccountDialog();
	});

	// 账号卡片：点击切换账户	// 账号卡片：点击切换账户
	el.querySelectorAll('.account-card').forEach(card => {
		card.addEventListener('click', async e => {
			if (e.target.closest('.account-card-del')) return;
			const id = card.dataset.account;
			const target = accountCache.find(a => a.id === id);
			if (!target || target.selected) return;
			try {
				await SG.api.selectAccount(id);
				await D.loadAccounts(true);
				D.invalidate('skins');
				await rerenderInPlace();
				D.refreshSidebarAccount();
				D.toast(t('set.switchedTo', { name: target.userName }));
			} catch (err) { D.toast(t('set.switchFailed') + (err.message || '')); }
		});
	});
	// 删除账户
	el.querySelectorAll('.account-card-del').forEach(btn => {
		btn.addEventListener('click', async e => {
			e.stopPropagation();
			if (btn.disabled) return;
			const id = btn.dataset.del;
			const target = accountCache.find(a => a.id === id);
			if (!target) return;
			if (typeof D.confirmAction !== 'function') { if (!D.confirm(t('set.deleteConfirm', { name: target.userName }))) return; } else if (!(await confirmDanger({ title: t('common.confirmTitle'), message: t('set.deleteConfirm', { name: target.userName }), confirmLabel: t('common.delete'), danger: true }))) return;
			btn.disabled = true;
			try {
				await SG.api.deleteAccount(id);
				await D.loadAccounts(true);
				D.invalidate('skins');
				await rerenderInPlace();
				D.refreshSidebarAccount();
				D.toast(t('set.accountDeleted', { name: target.userName }));
			} catch (err) {
				D.toast(t('set.deleteFailed') + (extractErrorReason(err) || t('common.unknownError')));
			} finally {
				if (btn.isConnected !== false) btn.disabled = false;
			}
		});
	});
	// 披风缩略图降级：断网 / 证书 / 非 PNG / 尺寸不符 / 404 都走同一条路——
	// 换成虚线占位块，名称与卡片保留，不弹 toast、不影响其它卡片。
	el.querySelectorAll('.cape-strip img.cape-thumb').forEach(img => {
		img.addEventListener('error', () => {
			const fallback = document.createElement('div');
			fallback.className = 'cape-thumb cape-fallback';
			fallback.setAttribute('role', 'img');
			fallback.setAttribute('aria-label', img.getAttribute('alt') || '');
			if (img.parentNode) img.parentNode.replaceChild(fallback, img);
			else if (typeof img.replaceWith === 'function') img.replaceWith(fallback);
		});
	});	D.addUpdateBindings(el);

	// 反馈入口（2026-11-24）：模态收集文本，写本地 feedback/ 目录。
	const feedbackBtn = el.querySelector('#btnFeedback');
	if (feedbackBtn) {
		feedbackBtn.onclick = () => {
			D.openModal(`
				<div class="modal-box">
					<h3 class="modal-title">${esc(t('set.feedbackTitle'))}</h3>
					<textarea id="fbText" class="modal-textarea" rows="6" maxlength="20000"
						placeholder="${esc(t('set.feedbackPlaceholder'))}"></textarea>
					<input id="fbContact" class="modal-input" maxlength="200"
						placeholder="${esc(t('set.feedbackContact'))}" />
					<div class="modal-actions">
						<button class="modal-btn setting-btn" id="fbCancel">${esc(t('common.cancel'))}</button>
						<button class="modal-btn primary setting-btn" id="fbSubmit">${esc(t('set.feedbackSubmit'))}</button>
					</div>
				</div>`);
			const box = document.querySelector('.modal-box');
			const close = () => { try { D.closeModal(); } catch { } };
			const cancelBtn = box && box.querySelector('#fbCancel');
			if (cancelBtn) cancelBtn.onclick = close;
			const submitBtn = box && box.querySelector('#fbSubmit');
			if (submitBtn) {
				submitBtn.onclick = async () => {
					if (submitBtn.disabled) return;
					const text = (box.querySelector('#fbText') || {}).value || '';
					const contact = (box.querySelector('#fbContact') || {}).value || '';
					if (!text.trim()) { D.toast(t('set.feedbackEmpty')); return; }
					submitBtn.disabled = true;
					try {
						const r = await SG.api.submitFeedback(text, contact);
						if (r && r.ok === false) {
							throw new Error(r.message || r.error || '');
						}
						close();
						D.toast(t('set.feedbackSaved') + ((r && r.path) || ''));
					} catch (err) {
						D.toast(t('set.feedbackFailed') + (extractErrorReason(err) || t('common.unknownError')));
					} finally {
						if (submitBtn.isConnected !== false) submitBtn.disabled = false;
					}
				};
			}
		};
	}
}
// GENSETTINGS-BIND-END

const SG_NS = SG;
SG_NS.settings = {
	render: renderSettings,
	bind: bindSettings,
	rerenderInPlace,
	openMicrosoftLogin,
	openAccountSwitcher,
	openOfflineAccountDialog,
	validOfflineName,
	__wire: wire,
	// 纯函数区（无 DOM / 无网络 / 无状态）：供 node:test 直接断言
	core: { AUTH_PRESETS, sourceLabel, validOfflineName, capeImageUrl, mockCapeThumbUri, capeLabel, renderCapeStrip },
};

if (typeof module === 'object' && module.exports) module.exports = SG_NS.settings.core;
})(typeof window === 'undefined' ? null : window);
