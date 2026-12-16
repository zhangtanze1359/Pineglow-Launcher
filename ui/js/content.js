(function (root) {
'use strict';
if (!root || !root.SG) return;
const SG = root.SG;

const CONTENT_CATS = [
	{ key: 'mod', labelKey: 'content.mods' },
	{ key: 'modpack', labelKey: 'content.modpacks' },
	{ key: 'shader', labelKey: 'content.shaders' },
	{ key: 'resourcepack', labelKey: 'content.resourcepacks' },
];
const CONTENT_LOADER_FILTERS = [
	{ key: 'fabric', label: 'Fabric' },
	{ key: 'forge', label: 'Forge' },
	{ key: 'neoforge', label: 'NeoForge' },
	{ key: 'quilt', label: 'Quilt' },
];

let contentCat = 'mod';
let contentQuery = '';
let contentSource = 'modrinth'; // modrinth / curseforge
let contentLoaderFilter = 'auto'; // auto / all / fabric / forge / neoforge / quilt
let contentSearchToken = 0;
let contentLoadError = null;
let contentStateRetryInFlight = false;

let _toast = () => {};
let _getState = () => null;
let _loadState = async () => {};
let _selectedInstanceId = () => null;
let _stateLoadFailedLast = () => null;
let _pageGen = () => 0;        // 只读：-1 表示已离页
let _setDebounce = () => {};   // 挂/清 debounce 定时器（实现在 launcher，因为 goTo 也要清）
let _goTo = () => {};

function wire(deps) {
	if (!deps) return;
	if (typeof deps.toast === 'function') _toast = deps.toast;
	if (typeof deps.getState === 'function') _getState = deps.getState;
	if (typeof deps.loadState === 'function') _loadState = deps.loadState;
	if (typeof deps.selectedInstanceId === 'function') _selectedInstanceId = deps.selectedInstanceId;
	if (typeof deps.stateLoadFailedLast === 'function') _stateLoadFailedLast = deps.stateLoadFailedLast;
	if (typeof deps.pageGen === 'function') _pageGen = deps.pageGen;
	if (typeof deps.setDebounce === 'function') _setDebounce = deps.setDebounce;
	if (typeof deps.goTo === 'function') _goTo = deps.goTo;
	if (typeof deps.uiIcon === 'function') _uiIcon = deps.uiIcon;
	if (typeof deps.uiSearch === 'function') _uiSearch = deps.uiSearch;
}

const t = (k, vars) => (SG.t ? SG.t(k, vars) : k);
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function uiText(zh, en) { return SG.locale === 'en' ? en : zh; }
let _uiIcon = () => '';
let _uiSearch = (id, label, value = '') => '';


function contentCardHtml(c) {
	const hasLocalIcon = !!(c.iconUrl && c.iconUrl.indexOf && c.iconUrl.indexOf('/api/content/icon') === 0);
	const phSource = String(c.title || c.icon || '?').trim() || '?';
	const placeholder = esc(phSource.slice(0, 1).toUpperCase());
	const iconInner = hasLocalIcon
		? `<span class="mod-icon-placeholder" aria-hidden="true">${placeholder}</span>`
		+ `<img class="content-icon-img" data-icon-state="loading" src="${esc(c.iconUrl)}" alt="" width="52" height="52" loading="lazy" decoding="async" style="opacity:0">`
		: `<span class="mod-icon-placeholder" aria-hidden="true">${placeholder}</span>`;
	const tagLabel = v => { const raw = String(v == null ? '' : v); const k = raw.toLowerCase(); return ({ fabric: 'Fabric', forge: 'Forge', neoforge: 'NeoForge', quilt: 'Quilt', optifine: 'OptiFine', vanilla: 'Vanilla' })[k] || raw; };
	const badges = [...new Set([...(c.versions || []).slice(0, 2), ...(c.loaders && c.loaders.length ? c.loaders.slice(0, 2) : (c.loader ? [c.loader] : []))])].map(v => `<span class="mod-badge">${esc(tagLabel(v))}</span>`).join('');
	const cardSource = (c.source && /^(modrinth|curseforge)$/i.test(c.source)) ? c.source.toLowerCase() : 'modrinth';
	const cardCategory = (c.category && /^(mod|modpack|shader|resourcepack)$/i.test(c.category)) ? c.category.toLowerCase() : 'mod';
	return `
	<div class="mod-card" data-source="${esc(cardSource)}" data-category="${esc(cardCategory)}" data-icon-state="${hasLocalIcon ? 'loading' : 'missing'}">
		<div class="mod-icon">${iconInner}</div>
		<div class="mod-body">
			<div class="mod-top">
				<div class="mod-title-group"><span class="mod-name">${esc(c.title)}</span><span class="mod-author">${esc(t('content.by', { author: c.author || t('common.unknown') }))}</span></div>
				<button class="mod-install" type="button" data-install="${esc(c.id)}" data-source="${esc(cardSource)}" data-category="${esc(cardCategory)}">${_uiIcon('download')}${esc(t('content.install'))}</button>
			</div>
			<span class="mod-desc">${esc(c.desc || '')}</span>
			<div class="mod-meta">
				<span class="mod-dl"><svg viewBox="0 0 24 24"><path d="M12 3v12M7 10l5 5 5-5M4 20h16"/></svg>${esc(c.downloads || '0')}</span>
				${badges}
			</div>
		</div>
	</div>`;
}

function contentEmptyHtml(mode) {
	const cf = mode === 'cf';
	const searchEmpty = mode === 'search';
	const title = t(cf || searchEmpty ? 'content.emptyTitle' : 'content.emptyPopularTitle');
	const desc = t(cf ? 'content.cfNeedsQuery' : (searchEmpty ? 'content.emptyShort' : 'content.popularEmpty'));
	let actions = '';
	if (cf) {
		actions = `<button class="btn-tint" type="button" data-content-empty-action="source-modrinth">${esc(t('content.ctaModrinth'))}</button><button class="btn-sec" type="button" data-content-empty-action="downloads">${esc(t('content.ctaDownloads'))}</button>`;
	} else if (searchEmpty) {
		actions = `<button class="btn-tint" type="button" data-content-empty-action="clear-search">${esc(t('content.ctaClearSearch'))}</button><button class="btn-sec" type="button" data-content-empty-action="downloads">${esc(t('content.ctaDownloads'))}</button>`;
	} else {
		actions = `<button class="btn-tint" type="button" data-content-empty-action="downloads">${esc(t('content.ctaDownloads'))}</button><button class="btn-sec" type="button" data-content-empty-action="refresh">${esc(t('content.refresh'))}</button>`;
	}
	if (SG.ui && typeof SG.ui.state === 'function') {
		return SG.ui.state({ kind: 'empty', icon: cf ? 'compass' : (searchEmpty ? 'search' : 'archive'), title, desc, actions, className: 'content-empty-state', attrs: 'data-empty="content"' });
	}
	return `<div class="empty-state" data-state="empty" data-empty="content"><div class="es-icon">${cf ? '🔎' : (searchEmpty ? '🔍' : '📦')}</div><div class="state-main"><div class="state-title">${esc(title)}</div><p class="state-desc">${esc(desc)}</p><div class="state-actions">${actions}</div></div></div>`;
}

function contentLoaderChipsHtml() {
	const st = _getState();
	if (!st || _stateLoadFailedLast() || st.__loadError) return '';
	const chips = [
		{ key: 'auto', label: t('content.loaderAuto') },
		{ key: 'all', label: t('content.loaderAll') },
		...CONTENT_LOADER_FILTERS,
	];
	return chips.map(c => {
		const on = contentLoaderFilter === c.key;
		return `<button class="dl-chip loader-chip${on ? ' active' : ''}" type="button" data-clfilter="${esc(c.key)}" aria-pressed="${on}">${esc(c.label)}</button>`;
	}).join('');
}

function syncContentSourceButtons(el) {
	el.querySelectorAll('#contentSourceSwitch .source-btn[data-source]').forEach(x => {
		const on = x.dataset.source === contentSource;
		x.classList.toggle('active', on);
		x.setAttribute('aria-pressed', String(on));
	});
}

function contentErrorBlockHtml(errText) {
	const tech = String(errText == null ? '' : errText);
	return `<div class="content-error" data-error="1" data-state="error" role="alert">
		<div class="state-icon state-icon--danger" aria-hidden="true">!</div>
		<div class="state-main">
			<div class="state-title">${esc(t('content.errorTitle'))}</div>
			<p class="state-desc">${esc(t('content.errorDesc'))}</p>
			<div class="state-actions"><button class="content-retry-btn" type="button" data-retry-btn="1">${esc(t('content.retry'))}</button><button class="btn-sec" type="button" data-content-error-action="settings">${esc(t('content.goSettings'))}</button></div>
			${tech ? `<details class="tech-details"><summary>${esc(t('content.techDetails'))}</summary><pre class="tech-body">${esc(tech)}</pre></details>` : ''}
		</div>
	</div>`;
}

async function renderContent() {
	const token = ++contentSearchToken;
	contentLoadError = null;
	if (!_getState()) {
		try { await _loadState(); } catch (e) { /* loadState throws on failure; STATE stays null so next call retries */ }
		if (token !== contentSearchToken) return '';
	}
	if (_pageGen() === -1) return '';
	const instance = ((_getState() && _getState().instances) || []).find(i => i.id === _selectedInstanceId());
	const popular = !String(contentQuery || '').trim();
	const cfPopular = popular && contentSource === 'curseforge';
	const filterHint = instance
		? `${esc(instance.name || '')} · ${esc(instance.version || '')}${instance.loader && instance.loader !== 'Vanilla' ? ' · ' + esc(instance.loader) : ''}`
		: (popular ? t('content.popularUnfiltered') : t('content.unfiltered'));
	const filterBadge = renderContentFilterBadge(instance, filterHint);
	let results = [];
	try {
		results = await SG.api.searchContent(contentQuery, contentCat, searchContentOptions());
	} catch (e) {
		if (token !== contentSearchToken) return '';
		if (_pageGen() === -1) return '';
		contentLoadError = e && e.message ? e.message : String(e);
	}
	if (token !== contentSearchToken) return '';
	if (_pageGen() === -1) return '';
	const tabs = CONTENT_CATS.map(c => `<button class="filter ${c.key === contentCat ? 'active' : ''}" data-cat="${c.key}" aria-pressed="${c.key===contentCat}">${esc(t(c.labelKey))}</button>`).join('');
	const loaderChips = contentLoaderChipsHtml();
	const errorBlock = contentLoadError ? contentErrorBlockHtml(contentLoadError) : '';
	const emptyMode = cfPopular ? 'cf' : (popular ? 'popular' : 'search');
	const gridInner = results.length
		? results.map(contentCardHtml).join('')
		: (contentLoadError ? '' : contentEmptyHtml(emptyMode));
	const grid = errorBlock + gridInner;
	return `
	<div class="content-view content-view-v15">
		<header class="page-head content-page-head">
			<div class="content-head-main">
				<h1 class="page-title content-library-title">${esc(t('nav.content'))}</h1>
				<p class="page-sub" id="contentSubtitle">${esc(t('content.subtitle'))}</p>
			</div>
			<div class="content-head-tools">
				<span class="content-source-label">${esc(t('content.sourceLabel'))}</span>
				<div class="content-source-switch" id="contentSourceSwitch" style="display:${contentCat === 'mod' ? '' : 'none'}"><button class="source-btn ${contentSource === 'modrinth' ? 'active' : ''}" data-source="modrinth" aria-pressed="${contentSource === 'modrinth'}">Modrinth</button><button class="source-btn ${contentSource === 'curseforge' ? 'active' : ''}" data-source="curseforge" aria-pressed="${contentSource === 'curseforge'}">CurseForge</button></div>
				<span class="visually-hidden content-filter-state">${filterBadge}</span>
			</div>
		</header>
		<div class="content-filter-bar dl-filter-bar" id="contentFilterBar" role="region" aria-label="${esc(t('content.filterAria'))}">
			<div class="content-filter-row">
				<div class="content-search-wrap">${_uiSearch('contentSearch', t('content.searchPlaceholder'), contentQuery)}</div>
				<span class="dl-filter-label">${esc(t('content.categoryLabel'))}</span>
				<div class="content-tabs content-tab seg" role="group" aria-label="${esc(t('content.categoryLabel'))}">${tabs}</div>
			</div>
			<div class="content-filter-row">
				<span class="dl-filter-label">${esc(t('content.loaderLabel'))}</span>
				<div class="content-loader-chips" role="group" aria-label="${esc(t('content.loaderLabel'))}">${loaderChips}</div>
			</div>
		</div>
		<div class="content-grid mod-grid" id="contentGrid">${grid}</div>
	</div>`;
}

function renderContentFilterBadge(instance, filterHint) {
	const stateFailedMsg = _stateLoadFailedLast() || (_getState() && _getState().__loadError);
	return stateFailedMsg
		? `<span class="content-filter-warn visually-hidden" data-state="failed">${esc(t('content.stateLoadFailed'))}${stateFailedMsg ? '：' + esc(stateFailedMsg) : ''} <button class="content-state-retry-btn" data-state-retry-btn="1">${esc(t('content.retry'))}</button></span>`
		: `<span class="content-filter-hint visually-hidden" data-state="${instance ? 'filtered' : 'unfiltered'}">${filterHint}</span>`;
}

async function contentRerenderGrid(el) {
	if (!el) return;
	const token = ++contentSearchToken;
	const grid = el.querySelector('#contentGrid');
	const switchEl = el.querySelector('#contentSourceSwitch');
	if (switchEl) switchEl.style.display = contentCat === 'mod' ? '' : 'none';
	if (!_getState()) {
		try { await _loadState(); } catch (e) { /* loadState 内部已降级 */ }
		if (token !== contentSearchToken) return;
	}
	if (_pageGen() === -1) return;
	if (grid) grid.innerHTML = `<div class="loading-state" data-state="loading" role="status" aria-busy="true">${esc(t('common.loading'))}</div>`;
	const oldError = el.querySelector('.content-error[data-error="1"]');
	if (oldError) oldError.remove();
	let results = [];
	contentLoadError = null;
	const popular = !String(contentQuery || '').trim();
	const cfPopular = popular && contentSource === 'curseforge';
	try {
		results = await SG.api.searchContent(contentQuery, contentCat, searchContentOptions());
	} catch (e) {
		if (token !== contentSearchToken) return;
		if (_pageGen() === -1) return;
		const code = e && e.payload && e.payload.code;
		contentLoadError = (code === 'curseforge_key_required')
			? t('content.cfKeyRequired')
			: (e && e.message ? e.message : String(e));
	}
	if (token !== contentSearchToken) return;
	if (_pageGen() === -1) return;
	const errorBlock = contentLoadError ? contentErrorBlockHtml(contentLoadError) : '';
	const gridInner = results.length
		? results.map(contentCardHtml).join('')
		: (contentLoadError ? '' : contentEmptyHtml(cfPopular ? 'cf' : (popular ? 'popular' : 'search')));
	if (grid) grid.innerHTML = errorBlock + gridInner;
	bindContentInstalls(el);
	bindContentIcons(el);
	bindContentStateActions(el);
}

function searchContentOptions() {
	const instance = ((_getState() && _getState().instances) || []).find(i => i.id === _selectedInstanceId());
	const autoLoader = instance && instance.loader !== 'Vanilla' ? instance.loader : '';
	const picked = CONTENT_LOADER_FILTERS.find(x => x.key === contentLoaderFilter);
	const loader = contentLoaderFilter === 'auto' ? autoLoader : (contentLoaderFilter === 'all' ? '' : (picked ? picked.label : autoLoader));
	return {
		source: contentSource,
		gameVersion: instance ? instance.version : '',
		loader: loader,
	};
}

function bindContentStateActions(el) {
	if (!el) return;
	el.querySelectorAll('[data-retry-btn]').forEach(b => {
		if (b._contentActionBound) return;
		b._contentActionBound = true;
		b.addEventListener('click', (e) => { if (e && typeof e.preventDefault === 'function') e.preventDefault(); contentRerenderGrid(el); });
	});
	el.querySelectorAll('[data-state-retry-btn]').forEach(b => {
		if (b._contentActionBound) return;
		b._contentActionBound = true;
		b.addEventListener('click', (e) => { if (e && typeof e.preventDefault === 'function') e.preventDefault(); retryLoadStateAndRefresh(el); });
	});
	el.querySelectorAll('[data-content-empty-action]').forEach(b => {
		if (b._contentActionBound) return;
		b._contentActionBound = true;
		b.addEventListener('click', (e) => {
			if (e && typeof e.preventDefault === 'function') e.preventDefault();
			const action = b.dataset ? b.dataset.contentEmptyAction : '';
			if (action === 'clear-search') {
				contentQuery = '';
				const si = el.querySelector('#contentSearch');
				if (si) { si.value = ''; if (typeof si.focus === 'function') si.focus(); }
				contentRerenderGrid(el);
			} else if (action === 'downloads') {
				_goTo('downloads');
			} else if (action === 'source-modrinth') {
				contentSource = 'modrinth';
				syncContentSourceButtons(el);
				contentRerenderGrid(el);
			} else if (action === 'refresh') {
				contentRerenderGrid(el);
			}
		});
	});
	el.querySelectorAll('[data-content-error-action]').forEach(b => {
		if (b._contentActionBound) return;
		b._contentActionBound = true;
		b.addEventListener('click', (e) => { if (e && typeof e.preventDefault === 'function') e.preventDefault(); _goTo('settings'); });
	});
}

function bindContent(el) {
	const sourceButtons = el.querySelectorAll('#contentSourceSwitch .source-btn[data-source]');
	sourceButtons.forEach(b => b.addEventListener('click', () => {
		sourceButtons.forEach(x => {x.classList.remove('active');x.setAttribute('aria-pressed','false');});
		b.classList.add('active');b.setAttribute('aria-pressed','true');
		const next = b.dataset.source;
		if (!/^(modrinth|curseforge)$/i.test(next)) return;
		contentSource = next.toLowerCase();
		contentRerenderGrid(el);
	}));
	el.querySelectorAll('[data-clfilter]').forEach(b => b.addEventListener('click', () => {
		contentLoaderFilter = b.dataset.clfilter || 'auto';
		el.querySelectorAll('[data-clfilter]').forEach(x => {
			const on = x.dataset.clfilter === contentLoaderFilter;
			x.classList.toggle('active', on);
			x.setAttribute('aria-pressed', String(on));
		});
		contentRerenderGrid(el);
	}));
	el.querySelectorAll('[data-cat]').forEach(b => b.addEventListener('click', () => {
		el.querySelectorAll('[data-cat]').forEach(x => x.classList.remove('active'));
		b.classList.add('active');b.setAttribute('aria-pressed','true');
		contentCat = b.dataset.cat;
		contentRerenderGrid(el);
	}));
	const search = el.querySelector('#contentSearch');
	if (search) {
		search.addEventListener('input', () => {
			contentQuery = search.value;
			_setDebounce(() => contentRerenderGrid(el), 350);
		});
	}
	bindContentInstalls(el);
	bindContentIcons(el);
	bindContentStateActions(el);
}

function bindContentIcons(el) {
	if (!el) return;
	const grid = el.querySelector('#contentGrid');
	if (!grid) return;
	const imgs = grid.querySelectorAll('img.content-icon-img');
	imgs.forEach((img) => {
		if (img.dataset.iconBound === '1') return;
		img.dataset.iconBound = '1';

		const card = img.closest('.mod-card');
		if (card && card.dataset.iconState === 'loading') {
		}

		if (img.complete && img.naturalWidth > 0) {
			img.style.opacity = '1';
			img.dataset.iconState = 'loaded';
			const c0 = img.closest('.mod-card');
			if (c0) {
				c0.dataset.iconState = 'loaded';
				const ph0 = c0.querySelector('.mod-icon-placeholder');
				if (ph0) ph0.style.display = 'none';
			}
			return;
		}
		if (img.complete && img.naturalWidth === 0) {
			img.dataset.iconState = 'failed';
			const c1 = img.closest('.mod-card');
			if (c1) c1.dataset.iconState = 'failed';
			try { img.remove(); } catch (e) { /* ignore */ }
			return;
		}

		img.addEventListener('load', () => {
			if (!img.isConnected) return;
			img.style.opacity = '1';
			img.dataset.iconState = 'loaded';
			const c = img.closest('.mod-card');
			if (c) c.dataset.iconState = 'loaded';
			const ph = c ? c.querySelector('.mod-icon-placeholder') : null;
			if (ph) ph.style.display = 'none';
		}, { once: true });

		img.addEventListener('error', () => {
			if (!img.isConnected) return;
			img.dataset.iconState = 'failed';
			const c = img.closest('.mod-card');
			if (c) c.dataset.iconState = 'failed';
			try { img.remove(); } catch (e) { /* ignore */ }
			if (c) {
				const ph = c.querySelector('.mod-icon-placeholder');
				if (ph) ph.style.display = '';
			}
		}, { once: true });
	});
}

async function retryLoadStateAndRefresh(el) {
	const myGen = _pageGen();
	if (myGen === -1) return;  // content 已切走
	if (contentStateRetryInFlight) return;  // 防重
	contentStateRetryInFlight = true;
	const stateBadge = el.querySelector('.content-filter-warn');
	if (stateBadge) stateBadge.setAttribute('data-loading', '1');
	try {
		try { await _loadState(true); } catch (e) { /* loadState 内部已更新 stateLoadFailedLast，throw 仅用于通知调用方 */ }
		if (myGen !== _pageGen()) return;
		const instance = ((_getState() && _getState().instances) || []).find(i => i.id === _selectedInstanceId());
		const filterHint = instance
			? `${esc(instance.name || '')} · ${esc(instance.version || '')}${instance.loader && instance.loader !== 'Vanilla' ? ' · ' + esc(instance.loader) : ''}`
			: t('content.unfiltered');
		const newBadge = renderContentFilterBadge(instance, filterHint);
		const oldBadge = el.querySelector('[data-state]');
		if (oldBadge) {
			const parent = oldBadge.parentNode;
			if (parent) {
				let newNode = null;
				try {
					const tmp = document.createElement('div');
					tmp.innerHTML = newBadge;
					newNode = tmp.firstElementChild;
				} catch (e) { newNode = null; }
				if (newNode) {
					try {
						parent.replaceChild(newNode, oldBadge);
					} catch (e) {
					}
				}
			}
		}
		if (myGen !== _pageGen()) return;
		await contentRerenderGrid(el);
	} finally {
		contentStateRetryInFlight = false;
	}
}

function bindContentInstalls(el) {
	el.querySelectorAll('[data-install]').forEach(b => b.addEventListener('click', async (event) => {
		if (event) { try { event.stopPropagation(); } catch (e) { /* ignore */ } }
		if (b.isConnected === false) return;
		const projectId = b.dataset.install;
		if (!projectId || b.dataset.busy) return;
		const card = b.closest('.mod-card');
		const rawSource = (b.dataset && b.dataset.source) || (card && card.dataset && card.dataset.source) || '';
		const rawCategory = (b.dataset && b.dataset.category) || (card && card.dataset && card.dataset.category) || '';
		if (!/^(modrinth|curseforge)$/i.test(rawSource)) {
			_toast(t('content.installMissingSource'));
			return;
		}
		if (!/^(mod|modpack|shader|resourcepack)$/i.test(rawCategory)) {
			_toast(t('content.installMissingCategory'));
			return;
		}
		const category = rawCategory.toLowerCase();
		const source = rawSource.toLowerCase();
		b.dataset.busy = '1';
		b.disabled = true;
		b.textContent = t('content.installing');
		try {
			const res = await SG.api.installContent({ category, projectId, instanceId: _selectedInstanceId(), source });
			_toast(t('content.queued', { id: res.id }));
			const poll = async () => {
				let tasks = [];
				try { tasks = await SG.api.getContentTasks(); } catch (e) { tasks = []; }
				const task = tasks.find(x => x.id === res.id);
				if (!task) {
					b.textContent = t('content.installed');
					b.classList.add('installed');
					_toast(t('content.installed'));
					return;
				}
				if (task.status === 'completed' || task.status === 'failed') {
					b.textContent = task.status === 'completed' ? t('content.installed') : t('content.installFailed');
					b.classList.add(task.status === 'completed' ? 'installed' : 'failed');
					if (task.status === 'completed') {
						_toast(t('content.installed'));
						if (task.category === 'modpack') await _loadState(true);
					} else {
						_toast(t('content.installFailed') + ': ' + (task.message || t('common.unknownError')));
					}
					return;
				}
				if (card) card.setAttribute('data-progress', Math.round((task.progress || 0) * 100));
				b.textContent = t('content.installing') + ' ' + Math.round((task.progress || 0) * 100) + '%';
				setTimeout(poll, 1200);
			};
			poll();
		} catch (err) {
			b.textContent = t('content.install');
			_toast(t('content.installFailed') + ': ' + (err.message || t('common.unknownError')));
		} finally {
			delete b.dataset.busy;
			b.disabled = false;
		}
	}));
}

const SG_NS = SG;
SG_NS.content = {
	render: renderContent,
	bind: bindContent,
	rerenderGrid: contentRerenderGrid,      // goTo 回访 content 时若 grid 仍是 loading 需重搜
	retryLoadStateAndRefresh,
	bindContentInstalls,
	bindContentIcons,
	searchContentOptions,
	getState() {
		return { cat: contentCat, query: contentQuery, source: contentSource, loaderFilter: contentLoaderFilter,
			searchToken: contentSearchToken, loadError: contentLoadError };
	},
	setCat(v) { if (/^(mod|modpack|shader|resourcepack)$/i.test(v)) contentCat = v.toLowerCase(); },
	setQuery(v) { contentQuery = String(v == null ? '' : v); },
	setSource(v) { if (/^(modrinth|curseforge)$/i.test(v)) contentSource = v.toLowerCase(); },
	setLoaderFilter(v) { if (/^(auto|all|fabric|forge|neoforge|quilt)$/i.test(v)) contentLoaderFilter = String(v).toLowerCase(); },
	setLoadError(v) { contentLoadError = v == null ? null : String(v); },
	resetSearchToken() { contentSearchToken = 0; },
	__wire: wire,
	core: { contentCardHtml, contentErrorBlockHtml, CONTENT_CATS },
};

if (typeof module === 'object' && module.exports) module.exports = SG_NS.content.core;
})(typeof window === 'undefined' ? null : window);
