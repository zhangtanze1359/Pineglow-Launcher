
(function (root) {
'use strict';
if (!root || !root.SG) return;
const SG = root.SG;

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const t = (k, vars) => (SG.t ? SG.t(k, vars) : k);

function uiIcon(name) {
	return SG.icons.svg(name || 'download');
}

let _toast = () => {};
let _currentView = () => null;
let _navigationCounts = null;
let _refreshState = () => {};
let _getState = () => null;
let _getSelectedInstanceId = () => '';
let _selectInstance = () => {};
let _confirm = (msg) => (typeof root.confirm === 'function' ? root.confirm(msg) : true);
let _confirmAction = null;

function wire(deps) {
	if (!deps) return;
	if (typeof deps.toast === 'function') _toast = deps.toast;
	if (typeof deps.currentView === 'function') _currentView = deps.currentView;
	if (deps.navigationCounts && typeof deps.navigationCounts === 'object') _navigationCounts = deps.navigationCounts;
	if (typeof deps.refreshState === 'function') _refreshState = deps.refreshState;
	if (typeof deps.getState === 'function') _getState = deps.getState;
	if (typeof deps.getSelectedInstanceId === 'function') _getSelectedInstanceId = deps.getSelectedInstanceId;
	if (typeof deps.selectInstance === 'function') _selectInstance = deps.selectInstance;
	if (typeof deps.goTo === 'function') _goTo = deps.goTo;
	if (typeof deps.confirm === 'function') _confirm = deps.confirm;
	if (typeof deps.confirmAction === 'function') _confirmAction = deps.confirmAction;
	startPillPoller();
}

let dlVersionFilter = 'release';
let dlSearchQuery = '';
let dlLoaderFilter = 'all';
let dlOnlyInstalled = false;
const emptySection = () => ({ status: 'loading', error: null, items: [] });
let dlVersions = emptySection();
let dlTasks = emptySection();
const dlRequests = { versions: 0, tasks: 0 };
const dlPending = { versions: null, tasks: null };

const LOADER_LIST = Object.freeze([
	{ key: 'fabric', label: 'Fabric' },
	{ key: 'forge', label: 'Forge' },
	{ key: 'neoforge', label: 'NeoForge' },
	{ key: 'quilt', label: 'Quilt' },
	{ key: 'optifine', label: 'OptiFine' },
]);
const INSTALLABLE_LOADERS = Object.freeze(['fabric', 'forge', 'neoforge', 'quilt']);
const MAX_LOADER_PROBE = 12;
const LOADER_PROBE_CONCURRENCY = 3;
const ONECLICK_POLL_MS = 500;

const dlLoaderCache = new Map();         // versionId -> { status: 'loading'|'ready'|'error', data, error, gen }
const dlLoaderVersionsCache = new Map(); // `${loader}:${versionId}` -> { status, versions }
const dlLoaderExpanded = new Set();      // expanded versionIds
const dlInstallSelection = new Map();    // versionId -> { loader: 'vanilla'|..., loaderVersion: '' }
const dlInstallJobs = new Map();         // versionId -> inline one-click install state
let dlLoaderGen = 0;
let dlLoaderProbeGen = 0;
let dlLoaderProbeState = { active: false, loader: '', done: 0, total: 0 };
let dlOneClickSeq = 0;
let dlRecs = { status: 'idle', items: [] };
let dlRecGen = 0;

function safeDomId(raw) {
	return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '_');
}

function loaderLabel(key) {
	if (!key || key === 'vanilla') return t('dl.install.vanilla');
	const hit = LOADER_LIST.find(x => x.key === key);
	return hit ? hit.label : key;
}

function computeLatestVersionIds(items) {
	let latestRelease = '';
	let latestPreview = '';
	for (const v of (items || [])) {
		if (!v || !v.id) continue;
		const ch = classifyVersionChannel(v);
		if (ch === 'release' && !latestRelease) latestRelease = v.id;
		if (ch !== 'release' && !latestPreview) latestPreview = v.id;
		if (latestRelease && latestPreview) break;
	}
	return { latestRelease, latestPreview };
}

function matchesBaseFilters(v, opts) {
	if (!v || !v.id) return false;
	const channelFilter = (opts && opts.channel) || 'release';
	const q = String((opts && opts.search) || '').trim().toLowerCase();
	const onlyInstalled = !!(opts && opts.onlyInstalled);
	if (onlyInstalled && !v.installed) return false;
	if (channelFilter === 'release') {
		if (v.type !== 'release') return false;
	} else if (channelFilter === 'snapshot') {
		if (v.type !== 'snapshot') return false;
	} else if (channelFilter === 'rc') {
		if (classifyVersionChannel(v) !== 'rc') return false;
	} else if (channelFilter === 'preview') {
		if (classifyVersionChannel(v) !== 'preview') return false;
	}
	if (q) {
		const hay = `${v.id} ${v.releaseTime || ''}`.toLowerCase();
		if (!hay.includes(q)) return false;
	}
	return true;
}

function filterVersions(items, opts) {
	const base = (items || []).filter(v => matchesBaseFilters(v, opts));
	const loaderFilter = (opts && opts.loader) || 'all';
	if (loaderFilter === 'all') return { base, filtered: base };
	const filtered = base.filter(v => {
		const loaders = resolveVersionLoaders(v);
		if (!loaders) return false;
		const info = normalizeLoaderStatus(loaders[loaderFilter]);
		return info.status === 'available' || info.status === 'preview';
	});
	return { base, filtered };
}

function defaultInstanceName(versionId, loaderKey) {
	if (!loaderKey || loaderKey === 'vanilla') return `Minecraft ${versionId}`;
	return `${loaderLabel(loaderKey)} ${versionId}`;
}

function getInstallSelection(versionId) {
	const cur = dlInstallSelection.get(versionId);
	if (cur) return cur;
	const init = { loader: 'vanilla', loaderVersion: '' };
	dlInstallSelection.set(versionId, init);
	return init;
}

function stopOneClickTimer(job) {
	if (job && job._timer) {
		clearTimeout(job._timer);
		job._timer = null;
	}
}

function classifyVersionChannel(v) {
	if (!v || v.type !== 'snapshot') return 'release';
	const id = String(v.id || '');
	if (/-rc\d+/i.test(id)) return 'rc';
	if (/-pre\d+/i.test(id)) return 'preview';
	return 'snapshot';
}

function versionChannelLabel(channel) {
	if (channel === 'rc') return t('dl.channel.rc');
	if (channel === 'preview') return t('dl.channel.preview');
	if (channel === 'snapshot') return t('dl.channel.snapshot');
	return t('dl.channel.release');
}

function normalizeLoaderStatus(entry) {
	if (!entry || typeof entry !== 'object') {
		return { status: 'unavailable', latestBuild: '', buildCount: 0, reason: '', sourceMissing: false };
	}
	const rawStatus = String(entry.status || '').toLowerCase();
	const status = (rawStatus === 'available' || rawStatus === 'preview' || rawStatus === 'unavailable' || rawStatus === 'error')
		? rawStatus
		: 'unavailable';
	return {
		status,
		latestBuild: String(entry.latestBuild || '').trim(),
		buildCount: Math.max(0, Number(entry.buildCount) || 0),
		reason: String(entry.reason || '').trim(),
		sourceMissing: !!entry.sourceMissing,
	};
}

function loaderStatusLabel(status) {
	if (status === 'available') return t('dl.loader.status.available');
	if (status === 'preview') return t('dl.loader.status.preview');
	if (status === 'error') return t('dl.loader.status.error');
	return t('dl.loader.status.unavailable');
}

function loaderEvidenceText(info) {
	if (info.status === 'available' || info.status === 'preview') {
		return info.latestBuild ? t('dl.loader.buildEvidence', { build: info.latestBuild }) : loaderStatusLabel(info.status);
	}
	if (info.status === 'error') {
		return info.reason || t('dl.loader.errorTitle');
	}
	return info.sourceMissing ? t('dl.loader.sourceMissing') : t('dl.loader.noBuildEvidence');
}

function loaderBadgeHtml(loader, rawEntry) {
	const info = normalizeLoaderStatus(rawEntry);
	const statusText = loaderStatusLabel(info.status);
	const buildPart = (info.status === 'available' || info.status === 'preview') && info.latestBuild
		? ` ${info.latestBuild}`
		: '';
	const evidence = loaderEvidenceText(info);
	const tooltip = `${loader.label} · ${statusText} · ${evidence}`;
	return `<span class="loader-avail-badge is-${esc(info.status)}" data-loader="${esc(loader.key)}" data-status="${esc(info.status)}" title="${esc(tooltip)}" aria-label="${esc(tooltip)}"><span class="loader-avail-name">${esc(loader.label)}</span><span class="loader-avail-state">${esc(statusText)}${buildPart ? `<code class="loader-avail-build">${esc(buildPart)}</code>` : ''}</span></span>`;
}

function resolveVersionLoaders(v) {
	const cached = dlLoaderCache.get(v.id);
	if (cached && cached.status === 'ready' && cached.data && cached.data.loaders) {
		return cached.data.loaders;
	}
	if (v && v.loaders && typeof v.loaders === 'object') {
		return v.loaders;
	}
	return null;
}

function oneClickBarHtml(v, loaders) {
	const sel = getInstallSelection(v.id);
	const job = dlInstallJobs.get(v.id) || null;
	const isRunning = !!(job && (job.stage === 'downloading' || job.stage === 'creating' || job.stage === 'installing-loader'));

	const loaderOptions = [
		{ key: 'vanilla', label: t('dl.install.vanilla'), usable: true },
		...INSTALLABLE_LOADERS.map(key => {
			const info = loaders ? normalizeLoaderStatus(loaders[key]) : null;
			const usable = !info || info.status === 'available' || info.status === 'preview';
			return { key, label: loaderLabel(key), usable };
		}),
	];
	const chosenObj = loaderOptions.find(o => o.key === sel.loader);
	const activeLoader = (chosenObj && chosenObj.usable) ? sel.loader : 'vanilla';
	if (activeLoader !== sel.loader) {
		sel.loader = activeLoader;
		sel.loaderVersion = '';
	}

	const loaderBtns = loaderOptions.map(o => `<button class="dl-chip loader-chip${activeLoader === o.key ? ' active' : ''}" type="button" data-oneclick-loader="${esc(o.key)}" data-version-target="${esc(v.id)}" aria-pressed="${activeLoader === o.key}"${(!o.usable || isRunning) ? ' disabled' : ''}>${esc(o.label)}</button>`).join('');

	let verSelectHtml = '';
	if (activeLoader !== 'vanilla') {
		const cacheKey = `${activeLoader}:${v.id}`;
		const verCache = dlLoaderVersionsCache.get(cacheKey);
		const list = (verCache && Array.isArray(verCache.versions)) ? verCache.versions : [];
		const optsHtml = `<option value="">${esc(t('dl.install.loaderVerAuto'))}</option>` +
			list.slice(0, 20).map(entry => {
				const val = String(entry.version || '');
				return `<option value="${esc(val)}"${sel.loaderVersion === val ? ' selected' : ''}>${esc(val)}${entry.stable ? '' : ' (beta)'}</option>`;
			}).join('');
		verSelectHtml = `<select class="dl-oneclick-ver-select" data-oneclick-loader-ver="${esc(v.id)}" aria-label="${esc(t('inst.loaderVersionLabel'))}"${isRunning ? ' disabled' : ''}>${optsHtml}</select>`;
	}

	let statusHtml = '';
	if (job && isRunning) {
		const stageLabel = job.stage === 'downloading'
			? t('dl.install.stageDownloading', { id: v.id })
			: (job.stage === 'creating'
				? t('dl.install.stageCreating')
				: t('dl.install.stageLoader', { loader: loaderLabel(job.loader) }));
		const pct = job.stage === 'downloading'
			? Math.max(0, Math.min(100, Number(job.progress) || 0))
			: (job.stage === 'creating' ? 88 : 95);
		const metaRight = job.stage === 'downloading'
			? [pct + '%', job.speedText || ''].filter(Boolean).join(' · ')
			: (pct + '%');
		statusHtml = `<div class="dl-oneclick-progress" data-oneclick-stage="${esc(job.stage)}" role="status" aria-live="polite">
			<div class="dl-oneclick-stage-row">
				<span>${esc(stageLabel)}</span>
				<span class="dl-oneclick-stage-meta">${esc(metaRight)}</span>
			</div>
			<div class="dl-progress"><div class="dl-progress-fill is-active" style="width:${pct}%"></div></div>
			<div class="dl-oneclick-status-actions">
				${job.stage === 'downloading' ? `<button class="ui-button" type="button" data-oneclick-cancel="${esc(v.id)}">${esc(t('dl.install.cancel'))}</button>` : ''}
			</div>
		</div>`;
	} else if (job && job.stage === 'done') {
		statusHtml = `<div class="dl-oneclick-status is-done" data-oneclick-stage="done" role="status">
			<span>${esc(t('dl.install.done', { name: job.instanceName || defaultInstanceName(v.id, job.loader) }))}</span>
			<div class="dl-oneclick-status-actions">
				<button class="btn-tint" type="button" data-oneclick-goto="home" data-instance-id="${esc(job.instanceId || '')}">${esc(t('dl.install.goLaunch'))}</button>
				<button class="ui-button" type="button" data-oneclick-goto="installations" data-instance-id="${esc(job.instanceId || '')}">${esc(t('dl.install.goInstances'))}</button>
			</div>
		</div>`;
	} else if (job && job.stage === 'cancelled') {
		statusHtml = `<div class="dl-oneclick-status is-cancelled" data-oneclick-stage="cancelled" role="status">
			<span>${esc(t('dl.install.cancelled'))}</span>
			<div class="dl-oneclick-status-actions">
				<button class="btn-tint" type="button" data-oneclick-install="${esc(v.id)}">${esc(t('dl.install.retry'))}</button>
			</div>
		</div>`;
	} else if (job && job.stage === 'error-download') {
		statusHtml = `<div class="dl-oneclick-status is-error" data-oneclick-stage="error-download" role="alert">
			<span>${esc(t('dl.install.downloadFailed') + (job.error || t('common.unknownError')))}</span>
			<div class="dl-oneclick-status-actions">
				<button class="btn-tint" type="button" data-oneclick-install="${esc(v.id)}">${esc(t('dl.install.retry'))}</button>
			</div>
		</div>`;
	} else if (job && job.stage === 'error-create') {
		statusHtml = `<div class="dl-oneclick-status is-error" data-oneclick-stage="error-create" role="alert">
			<span>${esc(t('dl.install.createFailed') + (job.error || t('common.unknownError')))}</span>
			<div class="dl-oneclick-status-actions">
				<button class="btn-tint" type="button" data-oneclick-install="${esc(v.id)}">${esc(t('dl.install.retry'))}</button>
			</div>
		</div>`;
	} else if (job && job.stage === 'error-loader') {
		statusHtml = `<div class="dl-oneclick-status is-error" data-oneclick-stage="error-loader" role="alert">
			<span>${esc(t('dl.install.loaderFailed', { name: job.instanceName || v.id, loader: loaderLabel(job.loader) }) + (job.error || t('common.unknownError')))}</span>
			<div class="dl-oneclick-status-actions">
				<button class="btn-tint" type="button" data-oneclick-retry-loader="${esc(v.id)}">${esc(t('dl.install.retryLoader'))}</button>
				<button class="ui-button" type="button" data-oneclick-goto="installations" data-instance-id="${esc(job.instanceId || '')}">${esc(t('dl.install.goInstances'))}</button>
			</div>
		</div>`;
	}

	return `<div class="dl-oneclick-bar" data-oneclick-bar="${esc(v.id)}">
		<div class="dl-oneclick-head">
			<span class="dl-oneclick-title">${esc(t('dl.install.title'))}</span>
			<div class="dl-oneclick-controls">
				${verSelectHtml}
				<button class="btn-pri dl-oneclick-cta" type="button" data-oneclick-install="${esc(v.id)}"${isRunning ? ' disabled' : ''}>${esc(t('dl.install.cta'))}</button>
			</div>
		</div>
		<div class="dl-oneclick-loaders" role="group" aria-label="${esc(t('dl.install.title'))}">${loaderBtns}</div>
		${statusHtml}
	</div>`;
}

function loaderPanelHtml(v, cacheEntry) {
	const channel = classifyVersionChannel(v);
	const isPreviewChannel = channel !== 'release';
	const inlineLoaders = v && v.loaders && typeof v.loaders === 'object' ? v.loaders : null;
	const state = cacheEntry || (inlineLoaders ? { status: 'ready', data: { loaders: inlineLoaders }, error: null } : { status: 'loading', data: null, error: null });
	const resolvedLoaders = (state.status === 'ready' && state.data && state.data.loaders) ? state.data.loaders : null;
	const sel = getInstallSelection(v.id);

	let body = '';
	if (state.status === 'loading') {
		body = `<div class="loader-avail-loading">${esc(t('dl.loader.loading'))}</div>`;
	} else if (state.status === 'error') {
		body = `<div class="loader-avail-error" role="alert">
			<div>
				<div>${esc(t('dl.loader.errorTitle'))}${state.error ? '：' + esc(state.error) : ''}</div>
				<div class="loader-avail-card-meta">${esc(t('dl.loader.errorDesc'))}</div>
			</div>
			<button class="ui-button" type="button" data-loader-refresh="${esc(v.id)}">${esc(t('dl.retry'))}</button>
		</div>`;
	} else {
		const loaders = resolvedLoaders || {};
		const normalized = LOADER_LIST.map(loader => ({ loader, info: normalizeLoaderStatus(loaders[loader.key]) }));
		const allUnavailable = normalized.every(x => x.info.status === 'unavailable');
		const cards = normalized.map(({ loader, info }) => {
			const statusText = loaderStatusLabel(info.status);
			const evidence = loaderEvidenceText(info);
			const countText = info.buildCount > 0 ? t('dl.loader.buildCount', { n: info.buildCount }) : '';
			const isInstallable = INSTALLABLE_LOADERS.includes(loader.key) && (info.status === 'available' || info.status === 'preview');
			const isChosen = isInstallable && sel.loader === loader.key;
			const readonlyHint = loader.key === 'optifine' ? `<div class="loader-avail-readonly">${esc(t('dl.loader.readonlyBadge'))}</div>` : '';
			return `<div class="loader-avail-card is-${esc(info.status)}${isInstallable ? ' is-selectable' : ''}${isChosen ? ' is-chosen' : ''}" data-loader-card="${esc(loader.key)}" data-status="${esc(info.status)}"${isInstallable ? ` data-pick-loader="${esc(loader.key)}" data-version-target="${esc(v.id)}"` : ''}>
				<div class="loader-avail-card-head">
					<span class="loader-avail-card-name">${esc(loader.label)}</span>
					<span class="loader-avail-pill is-${esc(info.status)}">${esc(statusText)}</span>
				</div>
				<div class="loader-avail-card-evidence">${esc(evidence)}</div>
				${countText ? `<div class="loader-avail-card-meta">${esc(countText)}</div>` : ''}
				${readonlyHint}
			</div>`;
		}).join('');
		const emptyNote = allUnavailable
			? `<div class="loader-avail-card-meta" data-loader-all-unavailable="1">${esc(t('dl.loader.allUnavailableHint'))}</div>`
			: '';
		body = `${emptyNote}<div class="loader-avail-grid">${cards}</div>`;
	}

	const panelId = 'loader-panel-' + safeDomId(v.id);
	return `<div class="version-loader-panel" id="${esc(panelId)}" data-loader-panel="${esc(v.id)}">
		<div class="loader-avail-panel-head">
			<span class="loader-avail-panel-title">${esc(t('dl.loader.panelTitle', { id: v.id }))}</span>
			<span class="loader-avail-panel-note">${esc(t('dl.loader.liveNote'))}</span>
			<button class="ui-button" type="button" data-loader-refresh="${esc(v.id)}">${esc(t('dl.loader.refresh'))}</button>
		</div>
		${isPreviewChannel ? `<div class="loader-avail-preview-hint">${esc(t('dl.loader.previewHint'))}</div>` : ''}
		${body}
		${oneClickBarHtml(v, resolvedLoaders)}
	</div>`;
}

function versionRowHtml(v, latestMeta) {
	const installed = v.installed;
	const channel = classifyVersionChannel(v);
	const expanded = dlLoaderExpanded.has(v.id);
	const loaders = resolveVersionLoaders(v);
	const isLatestRelease = !!(latestMeta && latestMeta.latestRelease === v.id);
	const isLatestPreview = !!(latestMeta && latestMeta.latestPreview === v.id);
	const latestBadge = isLatestRelease
		? `<span class="version-badge-latest" data-latest-badge="release">${esc(t('dl.latestRelease'))}</span>`
		: (isLatestPreview ? `<span class="version-badge-latest" data-latest-badge="preview">${esc(t('dl.latestPreview'))}</span>` : '');
	const installedBadge = installed
		? `<span class="version-badge-installed" data-installed-badge="1">${esc(t('dl.installed'))}</span>`
		: '';
	const badgesHtml = loaders
		? `<div class="version-loaders-bar" role="list" aria-label="${esc(t('dl.loader.panelTitle', { id: v.id }))}">${LOADER_LIST.map(l => loaderBadgeHtml(l, loaders[l.key])).join('')}</div>`
		: '';
	const panelId = 'loader-panel-' + safeDomId(v.id);
	const checkBtn = `<button class="ui-button version-loader-toggle" type="button" data-loader-check="${esc(v.id)}" aria-expanded="${expanded ? 'true' : 'false'}" aria-controls="${esc(panelId)}">${uiIcon('settings')}<span>${esc(expanded ? t('dl.loader.toggleHide') : t('dl.loader.toggle'))}</span></button>`;
	const action = installed
		? `<div class="version-actions">
			${checkBtn}
			<button class="version-dl-btn installed" type="button" disabled>${esc(t('dl.installed'))}</button>
			<button class="icon-btn dl-row-delete" type="button" data-delver="${esc(v.id)}" aria-label="${esc(t('dl.delete'))}" title="${esc(t('dl.delete'))}">${uiIcon('trash-2')}</button>
		</div>`
		: `<div class="version-actions">
			${checkBtn}
			<button class="version-dl-btn" type="button" data-dlver="${esc(v.id)}">${esc(t('dl.download'))}</button>
		</div>`;
	const panel = expanded ? loaderPanelHtml(v, dlLoaderCache.get(v.id)) : '';
	return `
	<div class="version-item${expanded ? ' is-expanded' : ''}" data-version-id="${esc(v.id)}" data-channel="${esc(channel)}">
		<div class="version-row">
			<div class="version-main">
				<div class="version-left">
					<span class="version-id">${esc(v.id)}</span>
					<span class="version-type ${esc(v.type)} is-${esc(channel)}">${esc(versionChannelLabel(channel))}</span>
					${latestBadge}
					${installedBadge}
					<span class="version-date">${esc(v.releaseTime || '')}</span>
				</div>
				${badgesHtml}
			</div>
			${action}
		</div>
		${panel}
	</div>`;
}
function fmtBytes(n) {
	const value = Number(n) || 0;
	if (value >= 1024 * 1024 * 1024) return (value / 1024 / 1024 / 1024).toFixed(1) + ' GB';
	if (value >= 1024 * 1024) return (value / 1024 / 1024).toFixed(0) + ' MB';
	if (value >= 1024) return (value / 1024).toFixed(0) + ' KB';
	return Math.round(value) + ' B';
}
function fmtEta(task) {
	const speed = Number(task.bytesPerSecond) || 0;
	const total = Number(task.totalBytes) || 0;
	const done = Number(task.downloadedBytes) || 0;
	if (!(speed > 0) || !(total > done)) return '';
	const seconds = Math.max(1, Math.round((total - done) / speed));
	if (seconds >= 3600) return t('dl.etaHour', { n: Math.round(seconds / 3600) });
	if (seconds >= 60) return t('dl.etaMinute', { n: Math.round(seconds / 60) });
	return t('dl.etaSecond', { n: seconds });
}
function dlTaskMetaHtml(task) {
	const hasBytes = (Number(task.totalBytes) || 0) > 0;
	if (!hasBytes) {
		return `<div class="dl-task-meta"><span>${esc(task.message || '')}</span></div>`;
	}
	const size = `${fmtBytes(task.downloadedBytes)} / ${fmtBytes(task.totalBytes)}`;
	const speed = Number(task.bytesPerSecond) || 0;
	const eta = fmtEta(task);
	const speedText = task.status === 'downloading'
		? (speed > 0 ? t('dl.speed', { speed: fmtBytes(speed) + '/s' }) : t('dl.speedZero'))
		: '';
	return `<div class="dl-task-meta"><span>${esc(size)}</span><span>${esc([speedText, eta].filter(Boolean).join(' · '))}</span></div>`;
}
function dlTaskHtml(task) {
	const key = esc(String(task.id ?? task.name ?? ''));
	const actions = [];
	if (task.canPause) actions.push(`<button class="ui-button" data-task-action="pause" data-task-id="${key}" type="button">${esc(t('dl.pause'))}</button>`);
	if (task.canResume) actions.push(`<button class="ui-button" data-task-action="resume" data-task-id="${key}" type="button">${esc(t('dl.resume'))}</button>`);
	if (task.canRetry) actions.push(`<button class="ui-button" data-task-action="retry" data-task-id="${key}" type="button">${esc(t('dl.retry'))}</button>`);
	return `
	<div class="dl-task" data-task-id="${key}" data-task-status="${esc(task.status || '')}">
		<div class="dl-task-icon">${uiIcon('download')}</div>
		<div class="dl-task-body">
			<div class="dl-task-top">
				<span class="dl-task-name">${esc(task.name)}</span>
				<span class="dl-task-status">${esc(task.statusLabel || '')} ${task.progress ? (task.progress + '%') : ''}</span>
			</div>
			<div class="dl-progress"><div class="dl-progress-fill${task.status === 'downloading' || task.status === 'queued' ? ' is-active' : ''}${task.status === 'completed' ? ' is-done' : ''}" style="width:${task.progress || 0}%"></div></div>
			${dlTaskMetaHtml(task)}
			${actions.length ? `<div class="dl-task-actions">${actions.join('')}</div>` : ''}
		</div>
	</div>`;
}

function dlSourceErrorHtml(errText) {
	const tech = String(errText == null ? '' : errText);
	return `<div class="download-source-error" data-error="1" data-state="error" role="alert">
		<div class="state-icon state-icon--danger" aria-hidden="true">!</div>
		<div class="state-main">
			<div class="state-title">${esc(t('dl.sourceErrorTitle'))}</div>
			<p class="state-desc">${esc(t('dl.sourceErrorDesc'))}</p>
			<div class="state-actions"><button class="download-retry-btn" type="button" data-dl-retry="1">${esc(t('dl.retry'))}</button></div>
			${tech ? `<details class="tech-details"><summary>${esc(t('dl.techDetails'))}</summary><pre class="tech-body">${esc(tech)}</pre></details>` : ''}
		</div>
	</div>`;
}

function dlTasksErrorHtml(errText) {
	const tech = String(errText == null ? '' : errText);
	return `<div class="download-source-error download-tasks-error" data-tasks-error="1" data-state="error" role="alert">
		<div class="state-icon state-icon--danger" aria-hidden="true">!</div>
		<div class="state-main">
			<div class="state-title">${esc(t('dl.tasksErrorTitle'))}</div>
			<p class="state-desc">${esc(t('dl.tasksErrorDesc'))}</p>
			<div class="state-actions"><button class="download-retry-btn" type="button" data-dl-tasks-retry="1">${esc(t('dl.retry'))}</button></div>
			${tech ? `<details class="tech-details"><summary>${esc(t('dl.techDetails'))}</summary><pre class="tech-body">${esc(tech)}</pre></details>` : ''}
		</div>
	</div>`;
}

async function loadSection(section, view = null) {
	const generation = ++dlRequests[section];
	const isVersions = section === 'versions';
	let state;
	try {
		const items = isVersions
			? await SG.api.getRemoteVersions({ throwOnRemoteError: true, preferRemote: true })
			: await SG.api.getDownloads();
		state = { status: 'ready', error: null, items: Array.isArray(items) ? items : [] };
	} catch (error) {
		state = {
			status: 'error',
			error: error?.message || String(error),
			items: isVersions && Array.isArray(error?.localVersions) ? error.localVersions : [],
		};
	}
	if (generation !== dlRequests[section] || (view && _currentView() !== 'downloads')) return false;
	if (isVersions) dlVersions = state;
	else {
		dlTasks = state;
		if (state.status === 'ready' && SG.island && typeof SG.island.setDownloadTasks === 'function') {
			SG.island.setDownloadTasks(state.items);
		}
	}
	if (view) paintSection(view, section);
	return true;
}

async function renderDownloads() {
	const applied = await Promise.all([loadSection('versions'), loadSection('tasks')]);
	return applied.every(Boolean) ? downloadsPageHtml() : '';
}

function mountDownloads(view) {
	leaveDownloads();
	hidePill();
	dlVersions = emptySection();
	dlTasks = emptySection();
	dlRecs = { status: 'idle', items: [] };
	view.innerHTML = downloadsPageHtml();
	bindDownloads(view);
	startTasksPoller(view);
	void loadDlRecommendations(view);
}

function refreshDownloads(view) {
	void loadDlRecommendations(view);
	return Promise.all([reloadSection(view, 'versions'), reloadSection(view, 'tasks')]);
}

function leaveDownloads() {
	dlRequests.versions++;
	dlRequests.tasks++;
	dlLoaderGen++;
	dlLoaderProbeGen++;
	dlRecGen++;
	dlLoaderProbeState = { active: false, loader: '', done: 0, total: 0 };
	for (const job of dlInstallJobs.values()) {
		stopOneClickTimer(job);
	}
	dlPending.versions = null;
	dlPending.tasks = null;
	stopTasksPoller();
}

async function loadLoaderAvailability(view, versionId, forceRefresh) {
	const id = String(versionId || '').trim();
	if (!id) return false;
	const existing = dlLoaderCache.get(id);
	if (!forceRefresh && existing && (existing.status === 'ready' || existing.status === 'loading')) {
		return true;
	}
	const gen = ++dlLoaderGen;
	dlLoaderCache.set(id, { status: 'loading', data: null, error: null, gen });
	if (view) paintSection(view, 'versions');
	try {
		if (!SG.api || typeof SG.api.getLoaderAvailability !== 'function') {
			throw new Error('getLoaderAvailability unavailable');
		}
		const data = await SG.api.getLoaderAvailability(id);
		const cur = dlLoaderCache.get(id);
		if (!cur || cur.gen !== gen || (view && _currentView() !== 'downloads')) return false;
		dlLoaderCache.set(id, { status: 'ready', data, error: null, gen });
	} catch (error) {
		const cur = dlLoaderCache.get(id);
		if (!cur || cur.gen !== gen || (view && _currentView() !== 'downloads')) return false;
		dlLoaderCache.set(id, { status: 'error', data: null, error: (error && error.message) || String(error), gen });
	}
	if (view) paintSection(view, 'versions');
	return true;
}

async function probeLoadersForFilter(view) {
	const probeGen = ++dlLoaderProbeGen;
	if (dlLoaderFilter === 'all' || dlVersions.status === 'loading') {
		dlLoaderProbeState = { active: false, loader: '', done: 0, total: 0 };
		if (view) syncFilterMeta(view);
		return;
	}
	const { base } = filterVersions(dlVersions.items, {
		channel: dlVersionFilter,
		search: dlSearchQuery,
		onlyInstalled: dlOnlyInstalled,
		loader: 'all',
	});
	const candidates = base.slice(0, MAX_LOADER_PROBE);
	const targets = candidates.filter(v => {
		if (v && v.loaders && typeof v.loaders === 'object') return false;
		const cached = dlLoaderCache.get(v.id);
		return !(cached && cached.status === 'ready');
	});
	if (!targets.length) {
		dlLoaderProbeState = { active: false, loader: dlLoaderFilter, done: candidates.length, total: candidates.length };
		if (view) {
			paintSection(view, 'versions');
			syncFilterMeta(view);
		}
		return;
	}
	dlLoaderProbeState = { active: true, loader: dlLoaderFilter, done: 0, total: targets.length };
	if (view) syncFilterMeta(view);

	let cursor = 0;
	const worker = async () => {
		while (cursor < targets.length) {
			if (probeGen !== dlLoaderProbeGen || (view && _currentView() !== 'downloads')) return;
			const ver = targets[cursor++];
			const cached = dlLoaderCache.get(ver.id);
			if (cached && cached.status === 'ready') {
				dlLoaderProbeState.done++;
				continue;
			}
			const gen = ++dlLoaderGen;
			dlLoaderCache.set(ver.id, { status: 'loading', data: null, error: null, gen });
			try {
				const data = await SG.api.getLoaderAvailability(ver.id);
				dlLoaderCache.set(ver.id, { status: 'ready', data, error: null, gen });
			} catch (error) {
				dlLoaderCache.set(ver.id, { status: 'error', data: null, error: (error && error.message) || String(error), gen });
			}
			if (probeGen !== dlLoaderProbeGen || (view && _currentView() !== 'downloads')) return;
			dlLoaderProbeState.done++;
			if (view) {
				paintSection(view, 'versions');
				syncFilterMeta(view);
			}
		}
	};
	const concurrency = Math.min(LOADER_PROBE_CONCURRENCY, targets.length);
	await Promise.all(Array.from({ length: concurrency }, () => worker()));
	if (probeGen !== dlLoaderProbeGen || (view && _currentView() !== 'downloads')) return;
	dlLoaderProbeState.active = false;
	if (view) {
		paintSection(view, 'versions');
		syncFilterMeta(view);
	}
}

async function loadLoaderVersionsForInstall(view, loaderKey, versionId) {
	if (!loaderKey || loaderKey === 'vanilla' || !versionId) return;
	const cacheKey = `${loaderKey}:${versionId}`;
	const existing = dlLoaderVersionsCache.get(cacheKey);
	if (existing && (existing.status === 'ready' || existing.status === 'loading')) return;
	if (!SG.api || typeof SG.api.getLoaders !== 'function') return;
	dlLoaderVersionsCache.set(cacheKey, { status: 'loading', versions: [] });
	try {
		const versions = await SG.api.getLoaders(loaderKey, versionId);
		dlLoaderVersionsCache.set(cacheKey, { status: 'ready', versions: Array.isArray(versions) ? versions : [] });
	} catch (e) {
		dlLoaderVersionsCache.set(cacheKey, { status: 'error', versions: [] });
	}
	if (view && _currentView() === 'downloads' && dlLoaderExpanded.has(versionId)) {
		paintSection(view, 'versions');
	}
}

function waitDownloadTaskForOneClick(view, versionId, job) {
	return new Promise((resolve, reject) => {
		const mySeq = job.jobSeq;
		const tick = async () => {
			if (job.jobSeq !== mySeq || job.cancelled) {
				resolve({ cancelled: true });
				return;
			}
			try {
				const tasks = await SG.api.getDownloads();
				if (job.jobSeq !== mySeq || job.cancelled) {
					resolve({ cancelled: true });
					return;
				}
				dlTasks = { status: 'ready', error: null, items: Array.isArray(tasks) ? tasks : [] };
				if (view && _currentView() === 'downloads') paintSection(view, 'tasks');
				const hit = dlTasks.items.find(x => String(x.id) === String(job.taskId))
					|| dlTasks.items.find(x => x.versionId === versionId);
				if (hit) {
					job.progress = Number(hit.progress) || 0;
					job.speedText = (Number(hit.bytesPerSecond) || 0) > 0 ? fmtBytes(hit.bytesPerSecond) + '/s' : '';
					if (view && _currentView() === 'downloads') paintSection(view, 'versions');
					if (hit.status === 'completed') {
						resolve({ completed: true });
						return;
					}
					if (hit.status === 'failed') {
						reject(new Error(hit.message || t('common.unknownError')));
						return;
					}
					if (hit.status === 'paused') {
						resolve({ cancelled: true });
						return;
					}
				}
			} catch (err) {
				reject(err);
				return;
			}
			job._timer = setTimeout(tick, ONECLICK_POLL_MS);
			if (job._timer && typeof job._timer.unref === 'function') job._timer.unref();
		};
		job._timer = setTimeout(tick, 40);
		if (job._timer && typeof job._timer.unref === 'function') job._timer.unref();
	});
}

async function runOneClickInstall(view, versionId) {
	const ver = (dlVersions.items || []).find(x => x.id === versionId);
	if (!ver) return;
	const existing = dlInstallJobs.get(versionId);
	if (existing && (existing.stage === 'downloading' || existing.stage === 'creating' || existing.stage === 'installing-loader')) {
		return;
	}
	const sel = getInstallSelection(versionId);
	const job = {
		versionId,
		loader: sel.loader || 'vanilla',
		loaderVersion: sel.loaderVersion || '',
		stage: ver.installed ? 'creating' : 'downloading',
		taskId: '',
		progress: ver.installed ? 100 : 0,
		speedText: '',
		instanceId: '',
		instanceName: '',
		error: '',
		cancelled: false,
		jobSeq: ++dlOneClickSeq,
		_timer: null,
	};
	dlInstallJobs.set(versionId, job);
	if (view) paintSection(view, 'versions');

	if (!ver.installed) {
		try {
			const res = await SG.api.downloadVersion(versionId, '');
			if (job.cancelled) return;
			job.taskId = (res && res.id) ? String(res.id) : '';
			if (view) {
				paintSection(view, 'versions');
				void reloadSection(view, 'tasks');
			}
			const waitRes = await waitDownloadTaskForOneClick(view, versionId, job);
			if (waitRes && waitRes.cancelled) return;
			ver.installed = true;
		} catch (error) {
			stopOneClickTimer(job);
			if (job.cancelled) return;
			job.stage = 'error-download';
			job.error = (error && error.message) || t('common.unknownError');
			if (view) paintSection(view, 'versions');
			_toast(t('dl.install.downloadFailed') + job.error);
			return;
		}
	}

	if (job.cancelled) return;

	job.stage = 'creating';
	if (view) paintSection(view, 'versions');
	let created;
	try {
		const name = defaultInstanceName(versionId, job.loader);
		created = await SG.api.createInstance({ name, version: versionId });
		if (!created || !created.id) throw new Error(t('common.unknownError'));
		job.instanceId = created.id;
		job.instanceName = created.name || name;
	} catch (error) {
		job.stage = 'error-create';
		job.error = (error && error.message) || t('common.unknownError');
		if (view) paintSection(view, 'versions');
		_toast(t('dl.install.createFailed') + job.error);
		return;
	}

	if (job.loader !== 'vanilla' && INSTALLABLE_LOADERS.includes(job.loader)) {
		job.stage = 'installing-loader';
		if (view) paintSection(view, 'versions');
		try {
			await _refreshState();
			await SG.api.installLoader(job.instanceId, job.loader, job.loaderVersion || '');
		} catch (error) {
			job.stage = 'error-loader';
			job.error = (error && error.message) || t('common.unknownError');
			if (view) paintSection(view, 'versions');
			_toast(t('dl.install.loaderFailed', { name: job.instanceName, loader: loaderLabel(job.loader) }) + job.error);
			return;
		}
	}

	await _refreshState();
	_selectInstance(job.instanceId);
	job.stage = 'done';
	if (view) paintSection(view, 'versions');
	_toast(t('dl.install.done', { name: job.instanceName }));
}

async function cancelOneClickInstall(view, versionId) {
	const job = dlInstallJobs.get(versionId);
	if (!job || job.stage !== 'downloading') return;
	job.cancelled = true;
	job.jobSeq = ++dlOneClickSeq;
	stopOneClickTimer(job);
	if (job.taskId && SG.api && typeof SG.api.pauseDownload === 'function') {
		try { await SG.api.pauseDownload(job.taskId); } catch (e) { /* 暂停失败不阻断取消提示 */ }
	}
	job.stage = 'cancelled';
	if (view) {
		paintSection(view, 'versions');
		void reloadSection(view, 'tasks');
	}
	_toast(t('dl.install.cancelled'));
}

async function retryOneClickLoader(view, versionId) {
	const job = dlInstallJobs.get(versionId);
	if (!job || job.stage !== 'error-loader' || !job.instanceId) return;
	job.stage = 'installing-loader';
	job.error = '';
	if (view) paintSection(view, 'versions');
	try {
		await SG.api.installLoader(job.instanceId, job.loader, job.loaderVersion || '');
		await _refreshState();
		_selectInstance(job.instanceId);
		job.stage = 'done';
		if (view) paintSection(view, 'versions');
		_toast(t('dl.install.done', { name: job.instanceName }));
	} catch (error) {
		job.stage = 'error-loader';
		job.error = (error && error.message) || t('common.unknownError');
		if (view) paintSection(view, 'versions');
		_toast(t('dl.install.loaderFailed', { name: job.instanceName, loader: loaderLabel(job.loader) }) + job.error);
	}
}

const DL_TASKS_POLL_MS = 2000;
let dlTasksTimer = null;
let dlTasksPollBusy = false;
let dlLastActiveCount = 0;
let dlTasksVisHandler = null;

function startTasksPoller(view) {
	stopTasksPoller();
	dlLastActiveCount = -1;
	const tick = async () => {
		if (dlTasksPollBusy || _currentView() !== 'downloads') return;
		dlTasksPollBusy = true;
		try {
			await reloadSection(view, 'tasks');
			const tasks = dlTasks.items || [];
			const active = tasks.filter(x => x.status === 'queued' || x.status === 'downloading').length;
			const hadActive = dlLastActiveCount > 0;
			if (dlLastActiveCount >= 0 && hadActive && active === 0) {
				if (tasks.some(x => x.resultInstanceId)) await _refreshState();
				stopTasksPoller();
				return;
			}
			dlLastActiveCount = active;
		} catch (e) { /* 下次轮询再试 */ }
		finally { dlTasksPollBusy = false; }
	};
	const ensureTimer = () => {
		if (dlTasksTimer !== null || (root.document && root.document.hidden)) return;
		dlTasksTimer = setInterval(tick, DL_TASKS_POLL_MS);
		if (dlTasksTimer && typeof dlTasksTimer.unref === 'function') dlTasksTimer.unref();
	};
	ensureTimer();
	if (root.document && typeof root.document.addEventListener === 'function') {
		dlTasksVisHandler = () => {
			if (!root.document) return;
			if (root.document.hidden) {
				if (dlTasksTimer !== null) { clearInterval(dlTasksTimer); dlTasksTimer = null; }
			} else ensureTimer();
		};
		root.document.addEventListener('visibilitychange', dlTasksVisHandler);
	}
}

function stopTasksPoller() {
	if (dlTasksTimer) { clearInterval(dlTasksTimer); dlTasksTimer = null; }
	if (dlTasksVisHandler && root.document && typeof root.document.removeEventListener === 'function') {
		root.document.removeEventListener('visibilitychange', dlTasksVisHandler);
	}
	dlTasksVisHandler = null;
}

function dlEmptyStateHtml(opts) {
	const o = opts || {};
	if (SG.ui && typeof SG.ui.state === 'function') {
		return SG.ui.state({ kind: 'empty', icon: o.icon || 'archive', title: o.title || '', desc: o.desc || '', actions: o.actions || '', className: o.className || '', attrs: o.attrs || '' });
	}
	return `<div class="empty-state" data-state="empty"${o.attrs ? ' ' + o.attrs : ''}><div class="es-icon">${o.icon === 'search' ? '🔍' : '📦'}</div><div class="state-main"><div class="state-title">${esc(o.title || '')}</div><div class="state-actions">${o.actions || ''}</div></div></div>`;
}

function dlRailInfo() {
	const st = _getState();
	const cfg = (st && st.config) || {};
	const sourceOn = String(cfg.downloadSource || 'official') !== 'official';
	const sourceName = sourceOn ? String(cfg.downloadSource || 'bmclapi').toUpperCase() : t('set.sourceOfficial');
	const installed = (dlVersions.items || []).filter(v => v && v.installed);
	const activeTasks = dlTasks.status === 'ready' ? (dlTasks.items || []).filter(x => x.status === 'queued' || x.status === 'downloading').length : 0;
	return { sourceName, installed, activeTasks };
}

function dlCachedCardHtml(rail) {
	const list = rail.installed.slice(0, 6).map(v => `<span class="meta-pill dl-cached-chip">${esc(v.id)}</span>`).join('');
	return `<div class="dl-rail-head">
		<div class="dl-rail-label">${esc(t('dl.cachedRailTitle'))}</div>
		<span class="ui-chip" data-dl-cached-count>${esc(t('dl.cachedRailCount', { n: String(rail.installed.length) }))}</span>
	</div>
	${rail.installed.length ? `<div class="dl-cached-list">${list}</div>` : `<div class="dl-rail-empty" data-dl-cached-empty>${esc(t('dl.cachedRailEmpty'))}</div>`}`;
}

function syncRailMeta(view) {
	if (!view) return;
	const rail = dlRailInfo();
	const cached = view.querySelector('#dlCachedCard');
	if (cached) cached.innerHTML = dlCachedCardHtml(rail);
	const qc = view.querySelector('[data-dl-queue-count]');
	if (qc) qc.textContent = t('dl.queueCount', { n: String(rail.activeTasks) });
	const sn = view.querySelector('[data-dl-source-name]');
	if (sn) sn.textContent = rail.sourceName;
}

function versionsHtml() {
	const versions = dlVersions.items || [];
	const latestMeta = computeLatestVersionIds(versions);
	const { filtered } = filterVersions(versions, {
		channel: dlVersionFilter,
		search: dlSearchQuery,
		onlyInstalled: dlOnlyInstalled,
		loader: dlLoaderFilter,
	});
	const rows = filtered.slice(0, 60).map(v => versionRowHtml(v, latestMeta)).join('');
	if (dlVersions.status === 'error') {
		const offlineBanner = versions.length
			? `<div class="dl-offline-banner" data-offline-banner="1" role="status"><span>${esc(t('dl.offlineBanner', { n: String(versions.length) }))}</span></div>`
			: '';
		return dlSourceErrorHtml(dlVersions.error) + offlineBanner + rows;
	}
	if (dlVersions.status === 'loading') return `<div class="loading-state" data-state="loading">${esc(t('common.loading'))}</div>`;
	if (rows) return rows;
	if (dlLoaderFilter !== 'all' && dlLoaderProbeState.active) {
		return `<div class="loading-state" data-state="loading">${esc(t('dl.probingLoaders', {
			done: String(dlLoaderProbeState.done),
			total: String(dlLoaderProbeState.total),
			loader: loaderLabel(dlLoaderFilter),
		}))}</div>`;
	}
	return versions.length
		? dlEmptyStateHtml({ icon: 'search', title: t('dl.noVersionsForFilter'), actions: `<button class="btn-tint" type="button" data-dl-reset-filters="1">${esc(t('dl.filterReset'))}</button>`, className: 'dl-empty-filter', attrs: 'data-empty="filter"' })
		: dlEmptyStateHtml({ icon: 'archive', title: t('dl.noVersions'), className: 'dl-empty-source', attrs: 'data-empty="source"' });
}

function tasksHtml() {
	const tasks = dlTasks.items;
	if (dlTasks.status === 'ready' && _navigationCounts) {
		_navigationCounts.downloads = tasks.filter(x => x.status === 'queued' || x.status === 'downloading').length;
	}
	if (dlTasks.status === 'error') return dlTasksErrorHtml(dlTasks.error);
	if (dlTasks.status === 'loading') return `<div class="loading-state" data-state="loading">${esc(t('common.loading'))}</div>`;
	if (tasks.length) return tasks.map(dlTaskHtml).join('');
	return dlEmptyStateHtml({ icon: 'download', title: t('dl.noTasks'), className: 'dl-tasks-empty', attrs: 'data-empty="tasks"' });
}

function filterMetaText() {
	const total = (dlVersions.items || []).length;
	const { filtered } = filterVersions(dlVersions.items || [], {
		channel: dlVersionFilter,
		search: dlSearchQuery,
		onlyInstalled: dlOnlyInstalled,
		loader: dlLoaderFilter,
	});
	const countText = dlVersions.status === 'loading' ? '' : t('dl.resultCount', { shown: String(filtered.length), total: String(total) });
	let probeText = '';
	if (dlLoaderFilter !== 'all') {
		probeText = dlLoaderProbeState.active
			? t('dl.probingLoaders', { done: String(dlLoaderProbeState.done), total: String(dlLoaderProbeState.total), loader: loaderLabel(dlLoaderFilter) })
			: t('dl.probingLimitHint', { limit: String(MAX_LOADER_PROBE) });
	}
	return { countText, probeText };
}

function syncFilterMeta(view) {
	if (!view) return;
	const { countText, probeText } = filterMetaText();
	const countEl = view.querySelector('[data-dl-result-count]');
	if (countEl) countEl.textContent = countText;
	const probeEl = view.querySelector('[data-dl-probe-status]');
	if (probeEl) {
		probeEl.textContent = probeText;
		probeEl.hidden = !probeText;
	}
	const clearBtn = view.querySelector('#dlSearchClear');
	if (clearBtn) clearBtn.hidden = !dlSearchQuery;
}

function dlRecommendCardHtml(c) {
	const title = String((c && c.title) || '?');
	const initial = esc(title.trim().slice(0, 1).toUpperCase() || '?');
	const source = (c && c.source && /^(modrinth|curseforge)$/i.test(c.source)) ? c.source.toLowerCase() : 'modrinth';
	const author = esc(t('content.by', { author: (c && c.author) || t('common.unknown') }));
	return `<div class="mod-card dl-rec-card" data-source="${source}" data-category="mod"><div class="mod-icon"><span class="mod-icon-placeholder" aria-hidden="true">${initial}</span></div><div class="mod-body"><div class="mod-top"><div class="mod-title-group"><span class="mod-name">${esc(title)}</span><span class="mod-author">${author}</span></div><button class="mod-install" type="button" data-install="${esc((c && c.id) || '')}" data-source="${source}" data-category="mod">${uiIcon('download')}${esc(t('content.install'))}</button></div><span class="mod-desc">${esc((c && c.desc) || '')}</span><div class="mod-meta"><span class="mod-dl">${uiIcon('download')}${esc((c && c.downloads) || '0')}</span><span class="mod-badge">${esc(t('content.mods'))}</span></div></div></div>`;
}

function dlRecommendInnerHtml() {
	const head = `<div class="dl-section-head"><h2 class="dl-recommend-title">${esc(t('dl.recommendTitle'))}</h2><button class="btn-ghost dl-recommend-more" type="button" data-dl-recommend-more="1">${esc(t('dl.recommendMore'))}</button></div>`;
	if (dlRecs.status === 'loading' || dlRecs.status === 'idle') return `${head}<div class="loading-state" data-state="loading" role="status" aria-busy="true">${esc(t('common.loading'))}</div>`;
	if (dlRecs.status !== 'ready' || !dlRecs.items.length) return '';
	return `${head}<div class="dl-recommend-grid">${dlRecs.items.slice(0, 3).map(dlRecommendCardHtml).join('')}</div>`;
}

function dlRecommendSectionHtml() {
	return `<section class="dl-recommend" id="dlRecommend" aria-label="${esc(t('dl.recommendTitle'))}">${dlRecommendInnerHtml()}</section>`;
}

async function loadDlRecommendations(view) {
	if (!view || !SG.api || typeof SG.api.searchContent !== 'function') return;
	if (dlRecs.status === 'loading' || dlRecs.status === 'ready') return;
	const gen = ++dlRecGen;
	dlRecs = { status: 'loading', items: [] };
	const st = _getState();
	const inst = st && st.instances && st.instances.find(i => i.id === _getSelectedInstanceId());
	let hits = [];
	try {
		hits = await SG.api.searchContent('', 'mod', {
			source: 'modrinth',
			gameVersion: (inst && inst.version) || '',
			loader: inst && inst.loader !== 'Vanilla' ? inst.loader : '',
		});
	} catch (e) {
		hits = [];
	}
	if (gen !== dlRecGen || _currentView() !== 'downloads') return;
	dlRecs = { status: 'ready', items: Array.isArray(hits) ? hits.slice(0, 3) : [] };
	const sec = view.querySelector('#dlRecommend');
	if (!sec) return;
	sec.innerHTML = dlRecommendInnerHtml();
	if (dlRecs.items.length && SG.content && typeof SG.content.bindContentInstalls === 'function') SG.content.bindContentInstalls(sec);
}

function downloadsPageHtml() {
	const vlist = versionsHtml();
	const tlist = tasksHtml();
	const { countText, probeText } = filterMetaText();
	const rail = dlRailInfo();
	const versionFilters = [
		['release', t('dl.release')],
		['snapshot', t('dl.snapshot')],
		['rc', t('dl.rc')],
		['preview', t('dl.preview')],
		['all', t('dl.all')],
	].map(([key, label]) => `<button class="filter${dlVersionFilter === key ? ' active' : ''}" type="button" data-vfilter="${key}" aria-pressed="${dlVersionFilter === key}">${esc(label)}</button>`).join('');
	const loaderChips = [
		`<button class="dl-chip loader-chip${dlLoaderFilter === 'all' ? ' active' : ''}" type="button" data-lfilter="all" aria-pressed="${dlLoaderFilter === 'all'}">${esc(t('dl.loaderFilterAll'))}</button>`,
		...LOADER_LIST.map(l => `<button class="dl-chip loader-chip${dlLoaderFilter === l.key ? ' active' : ''}" type="button" data-lfilter="${esc(l.key)}" aria-pressed="${dlLoaderFilter === l.key}">${esc(l.label)}</button>`),
	].join('');
	return `
	<div class="content-view downloads-view">
		<div class="dl-layout">
			<aside class="dl-rail" aria-label="${esc(t('dl.railAria'))}">
				<section class="dl-rail-card dl-queue-card">
					<div class="dl-rail-head">
						<h2 class="dl-rail-title">${esc(t('dl.tasks'))}</h2>
						<span class="ui-chip" data-dl-queue-count>${esc(t('dl.queueCount', { n: String(rail.activeTasks) }))}</span>
					</div>
					<div class="download-tasks" id="dlTasks">${tlist}</div>
				</section>
				<section class="dl-rail-card dl-source-card" id="dlSourceCard">
					<div class="dl-rail-label">${esc(t('dl.sourceRailTitle'))}</div>
					<div class="dl-source-name" data-dl-source-name>${esc(rail.sourceName)}</div>
					<p class="dl-rail-note">${esc(t('dl.sourceRailNote'))}</p>
				</section>
				<section class="dl-rail-card dl-cached-card" id="dlCachedCard">${dlCachedCardHtml(rail)}</section>
			</aside>
			<div class="dl-catalog-col">
				<header class="page-head downloads-head">
					<div>
						<h1 class="page-title downloads-title">${esc(t('dl.title'))}</h1>
						<p class="page-sub" id="downloadsSubtitle">${esc(t('dl.subtitle'))}</p>
					</div>
				</header>
				<div class="dl-filter-bar" id="dlFilterBar" role="region" aria-label="${esc(t('dl.available'))}">
					<div class="dl-filter-row">
						<div class="dl-search-wrap">
							<span class="dl-search-ico" aria-hidden="true">${uiIcon('search')}</span>
							<input class="dl-search-input" id="dlSearchInput" type="search" value="${esc(dlSearchQuery)}" placeholder="${esc(t('dl.searchPlaceholder'))}" aria-label="${esc(t('dl.searchPlaceholder'))}">
							<button class="dl-search-clear" id="dlSearchClear" type="button" aria-label="${esc(t('dl.searchClear'))}"${dlSearchQuery ? '' : ' hidden'}>${uiIcon('close')}</button>
						</div>
						<span class="dl-filter-label">${esc(t('dl.versionType'))}</span>
						<div class="filters seg" role="group" aria-label="${esc(t('dl.versionType'))}">${versionFilters}</div>
					</div>
					<div class="dl-filter-row">
						<span class="dl-filter-label">${esc(t('dl.loaderLabel'))}</span>
						<div class="dl-loader-chips" role="group" aria-label="${esc(t('dl.loaderFilterAll'))}">${loaderChips}</div>
						<label class="dl-installed-toggle">
							<input type="checkbox" id="dlOnlyInstalled"${dlOnlyInstalled ? ' checked' : ''}>
							<span>${esc(t('dl.onlyInstalled'))}</span>
						</label>
					</div>
					<div class="dl-filter-meta">
						<span data-dl-result-count>${esc(countText)}</span>
						<span class="dl-probe-status" data-dl-probe-status${probeText ? '' : ' hidden'}>${esc(probeText)}</span>
					</div>
				</div>
				<div class="version-list" id="versionList">${vlist}</div>
				${dlRecommendSectionHtml()}
			</div>
		</div>
	</div>`;
}

function captureListFocusSelector(list) {
	if (!root.document || !list) return '';
	const active = root.document.activeElement;
	if (!active || typeof active.getAttribute !== 'function') return '';
	if (typeof list.contains === 'function' && !list.contains(active)) return '';
	const attrs = [
		'data-loader-check',
		'data-loader-refresh',
		'data-oneclick-install',
		'data-oneclick-cancel',
		'data-oneclick-retry-loader',
		'data-dlver',
		'data-delver',
	];
	for (const attr of attrs) {
		const val = active.getAttribute(attr);
		if (val) return `[${attr}="${val.replace(/"/g, '\\"')}"]`;
	}
	const pickLoader = active.getAttribute('data-oneclick-loader');
	const targetVer = active.getAttribute('data-version-target');
	if (pickLoader && targetVer) {
		return `[data-oneclick-loader="${pickLoader.replace(/"/g, '\\"')}"][data-version-target="${targetVer.replace(/"/g, '\\"')}"]`;
	}
	return '';
}

function paintSection(view, section) {
	if (section === 'versions') {
		const list = view.querySelector('#versionList');
		if (!list) return;
		const focusSel = captureListFocusSelector(list);
		list.innerHTML = versionsHtml();
		bindVersionList(view, list);
		syncFilterMeta(view);
		syncRailMeta(view);
		if (focusSel) {
			const restored = list.querySelector(focusSel);
			if (restored && typeof restored.focus === 'function' && !restored.disabled) {
				try { restored.focus(); } catch (e) { /* ignore focus errors in headless stubs */ }
			}
		}
	} else {
		if (!paintTasksIncremental(view)) {
			const list = view.querySelector('#dlTasks');
			if (!list) return;
			list.innerHTML = tasksHtml();
			bindTaskList(view, list);
		}
		syncRailMeta(view);
	}
}

function paintTasksIncremental(view) {
	const list = view.querySelector('#dlTasks');
	if (!list || dlTasks.status !== 'ready') return false;
	const tasks = dlTasks.items || [];
	if (tasks.length === 0) return false;
	const nodes = list.querySelectorAll(':scope > .dl-task[data-task-id]');
	if (nodes.length !== tasks.length) return false;
	const byId = new Map();
	nodes.forEach(n => byId.set(n.getAttribute('data-task-id'), n));
	for (const t of tasks) {
		const node = byId.get(String(t.id ?? t.name ?? ''));
		if (!node) return false;
		if (node.getAttribute('data-task-status') !== (t.status || '')) return false;
		const fill = node.querySelector('.dl-progress-fill');
		const status = node.querySelector('.dl-task-status');
		if (!fill || !status) return false;
		fill.style.width = (t.progress || 0) + '%';
		fill.classList.toggle('is-active', t.status === 'downloading' || t.status === 'queued');
		fill.classList.toggle('is-done', t.status === 'completed');
		status.textContent = (t.statusLabel || '') + (t.progress ? ' ' + t.progress + '%' : '');
		const meta = node.querySelector('.dl-task-meta');
		if (meta) meta.innerHTML = dlTaskMetaHtml(t);
	}
	return true;
}

async function reloadSection(view, section, button) {
	if (_currentView() !== 'downloads' || dlPending[section]) return false;
	if (button) button.disabled = true;
	const request = loadSection(section, view);
	dlPending[section] = request;
	try {
		return await request;
	} finally {
		if (dlPending[section] === request) dlPending[section] = null;
		if (button) button.disabled = false;
	}
}

function applyFilterChange(view, triggerProbe) {
	paintSection(view, 'versions');
	if (triggerProbe !== false) {
		void probeLoadersForFilter(view);
	}
}

function resetAllFilters(view) {
	dlVersionFilter = 'release';
	dlSearchQuery = '';
	dlLoaderFilter = 'all';
	dlOnlyInstalled = false;
	dlLoaderProbeGen++;
	dlLoaderProbeState = { active: false, loader: '', done: 0, total: 0 };
	if (!view) return;
	const searchInput = view.querySelector('#dlSearchInput');
	if (searchInput) searchInput.value = '';
	const onlyChk = view.querySelector('#dlOnlyInstalled');
	if (onlyChk) onlyChk.checked = false;
	view.querySelectorAll('[data-vfilter]').forEach(item => {
		const on = item.dataset.vfilter === dlVersionFilter;
		item.classList.toggle('active', on);
		item.setAttribute('aria-pressed', String(on));
	});
	view.querySelectorAll('[data-lfilter]').forEach(item => {
		const on = item.dataset.lfilter === dlLoaderFilter;
		item.classList.toggle('active', on);
		item.setAttribute('aria-pressed', String(on));
	});
	paintSection(view, 'versions');
}

function bindDownloads(view) {
	view.querySelectorAll('[data-vfilter]').forEach(button => button.addEventListener('click', () => {
		dlVersionFilter = button.dataset.vfilter;
		view.querySelectorAll('[data-vfilter]').forEach(item => {
			const on = item.dataset.vfilter === dlVersionFilter;
			item.classList.toggle('active', on);
			item.setAttribute('aria-pressed', String(on));
		});
		applyFilterChange(view, true);
		return reloadSection(view, 'versions');
	}));
	view.querySelectorAll('[data-lfilter]').forEach(button => button.addEventListener('click', () => {
		dlLoaderFilter = button.dataset.lfilter || 'all';
		view.querySelectorAll('[data-lfilter]').forEach(item => {
			const on = item.dataset.lfilter === dlLoaderFilter;
			item.classList.toggle('active', on);
			item.setAttribute('aria-pressed', String(on));
		});
		applyFilterChange(view, true);
	}));
	const searchInput = view.querySelector('#dlSearchInput');
	if (searchInput) {
		searchInput.addEventListener('input', () => {
			dlSearchQuery = searchInput.value || '';
			applyFilterChange(view, true);
		});
		searchInput.addEventListener('keydown', e => {
			if (e && e.key === 'Escape' && dlSearchQuery) {
				if (typeof e.preventDefault === 'function') e.preventDefault();
				if (typeof e.stopPropagation === 'function') e.stopPropagation();
				dlSearchQuery = '';
				searchInput.value = '';
				applyFilterChange(view, true);
				if (typeof searchInput.focus === 'function') searchInput.focus();
			}
		});
	}
	const searchClear = view.querySelector('#dlSearchClear');
	if (searchClear) {
		searchClear.addEventListener('click', () => {
			dlSearchQuery = '';
			if (searchInput) {
				searchInput.value = '';
				if (typeof searchInput.focus === 'function') searchInput.focus();
			}
			applyFilterChange(view, true);
		});
	}
	const onlyChk = view.querySelector('#dlOnlyInstalled');
	if (onlyChk) {
		onlyChk.addEventListener('change', () => {
			dlOnlyInstalled = !!onlyChk.checked;
			applyFilterChange(view, true);
		});
	}
	bindVersionList(view, view.querySelector('#versionList') || view);
	bindTaskList(view, view.querySelector('#dlTasks') || view);
	const recSec = view.querySelector('#dlRecommend');
	if (recSec && !recSec._dlRecClickBound) {
		recSec._dlRecClickBound = true;
		recSec.addEventListener('click', (e) => {
			const tgt = e.target;
			const more = tgt && typeof tgt.closest === 'function' ? tgt.closest('[data-dl-recommend-more]') : (tgt && tgt.matches && tgt.matches('[data-dl-recommend-more]') ? tgt : null);
			if (more) { if (typeof e.preventDefault === 'function') e.preventDefault(); _goTo('content'); }
		});
	}
}

function bindVersionList(view, list) {
	list.querySelectorAll('[data-dl-retry]').forEach(button => button.addEventListener('click', () => {
		return reloadSection(view, 'versions', button);
	}));
	list.querySelectorAll('[data-dl-reset-filters]').forEach(button => button.addEventListener('click', () => {
		resetAllFilters(view);
	}));
	list.querySelectorAll('[data-loader-check]').forEach(button => button.addEventListener('click', () => {
		const id = button.dataset.loaderCheck;
		if (!id) return;
		if (dlLoaderExpanded.has(id)) {
			dlLoaderExpanded.delete(id);
			paintSection(view, 'versions');
			return;
		}
		dlLoaderExpanded.add(id);
		const ver = (dlVersions.items || []).find(x => x.id === id);
		const hasInline = !!(ver && ver.loaders && typeof ver.loaders === 'object');
		const cached = dlLoaderCache.get(id);
		if (cached && cached.status === 'ready') {
			paintSection(view, 'versions');
			return;
		}
		if (hasInline) {
			dlLoaderCache.set(id, { status: 'ready', data: { minecraftVersion: id, loaders: ver.loaders }, error: null, gen: dlLoaderGen });
			paintSection(view, 'versions');
			return;
		}
		return loadLoaderAvailability(view, id, false);
	}));
	list.querySelectorAll('[data-loader-refresh]').forEach(button => button.addEventListener('click', () => {
		const id = button.dataset.loaderRefresh;
		if (!id) return;
		dlLoaderExpanded.add(id);
		return loadLoaderAvailability(view, id, true);
	}));
	const selectOneClickLoader = (versionId, loaderKey) => {
		if (!versionId || !loaderKey) return;
		const sel = getInstallSelection(versionId);
		sel.loader = loaderKey;
		sel.loaderVersion = '';
		paintSection(view, 'versions');
		if (loaderKey !== 'vanilla') {
			void loadLoaderVersionsForInstall(view, loaderKey, versionId);
		}
	};
	list.querySelectorAll('[data-oneclick-loader]').forEach(button => button.addEventListener('click', () => {
		selectOneClickLoader(button.dataset.versionTarget, button.dataset.oneclickLoader);
	}));
	list.querySelectorAll('[data-pick-loader]').forEach(card => card.addEventListener('click', () => {
		selectOneClickLoader(card.dataset.versionTarget, card.dataset.pickLoader);
	}));
	list.querySelectorAll('[data-oneclick-loader-ver]').forEach(selEl => selEl.addEventListener('change', () => {
		const id = selEl.dataset.oneclickLoaderVer;
		if (!id) return;
		getInstallSelection(id).loaderVersion = selEl.value || '';
	}));
	list.querySelectorAll('[data-oneclick-install]').forEach(button => button.addEventListener('click', () => {
		const id = button.dataset.oneclickInstall;
		if (id) void runOneClickInstall(view, id);
	}));
	list.querySelectorAll('[data-oneclick-cancel]').forEach(button => button.addEventListener('click', () => {
		const id = button.dataset.oneclickCancel;
		if (id) void cancelOneClickInstall(view, id);
	}));
	list.querySelectorAll('[data-oneclick-retry-loader]').forEach(button => button.addEventListener('click', () => {
		const id = button.dataset.oneclickRetryLoader;
		if (id) void retryOneClickLoader(view, id);
	}));
	list.querySelectorAll('[data-oneclick-goto]').forEach(button => button.addEventListener('click', () => {
		const nav = button.dataset.oneclickGoto || 'installations';
		const instId = button.dataset.instanceId || '';
		if (instId) _selectInstance(instId);
		_goTo(nav);
	}));
	list.querySelectorAll('[data-delver]').forEach(button => button.addEventListener('click', () => {
		return deleteLocalVersion(view, button);
	}));
	list.querySelectorAll('[data-dlver]').forEach(button => button.addEventListener('click', async () => {
		if (button.disabled) return;
		button.disabled = true;
		const id = button.dataset.dlver;
		const full = button.offsetWidth;
		button.style.width = full + 'px';
		void button.offsetWidth;
		button.classList.add('is-queuing');
		button.style.width = '28px';
		button.setAttribute('aria-label', t('dl.queuing'));
		const minWait = new Promise(resolve => setTimeout(resolve, 900));
		try {
			const target = _getSelectedInstanceId ? _getSelectedInstanceId() : '';
			await SG.api.downloadVersion(id, target);
			await minWait;
			_toast(t('dl.queued', { id }));
			await reloadSection(view, 'tasks');
		} catch (error) {
			await minWait;
			_toast(t('dl.downloadFailed') + (error.message || t('common.unknownError')));
		} finally {
			button.disabled = false;
			button.classList.remove('is-queuing');
			button.removeAttribute('aria-label');
			button.style.width = full + 'px';
			setTimeout(() => { button.style.width = ''; }, 900);
		}
	}));
}

async function confirmDanger(opts) {
	if (typeof _confirmAction === 'function') return !!(await _confirmAction(opts));
	return !!(typeof _confirm === 'function' ? _confirm(String((opts && opts.message) || '')) : false);
}

async function deleteLocalVersion(view, button) {
	const id = button.dataset.delver;
	if (!id || button.disabled) return;
	if (!(await confirmDanger({ title: t('common.confirmTitle'), message: t('dl.deleteVersionConfirm', { id }), confirmLabel: t('common.delete'), danger: true }))) return;
	button.disabled = true;
	try {
		let result;
		try {
			result = await SG.api.deleteVersion(id, false);
		} catch (error) {
			if (error && error.status === 409 && error.payload && error.payload.code === 'version_in_use') {
				const names = (error.payload.instances || []).map(x => x.name || x.id).filter(Boolean).join('、');
				if (!(await confirmDanger({ title: t('common.confirmTitle'), message: t('dl.deleteVersionInUse', { names }), confirmLabel: t('common.delete'), danger: true }))) return;
				result = await SG.api.deleteVersion(id, true);
			} else {
				throw error;
			}
		}
		_toast(t('dl.deleteVersionDone', { id, size: fmtBytes(result.freedBytes) }));
		await reloadSection(view, 'versions');
		await _refreshState();
	} catch (error) {
		const payload = error && error.payload;
		if (payload && payload.code === 'version_has_inheritors') {
			_toast(t('dl.deleteVersionInherited', { names: (payload.inheritors || []).join('、') }));
		} else if (payload && payload.code === 'version_running') {
			_toast(t('dl.deleteVersionRunning'));
		} else if (payload && payload.code === 'version_downloading') {
			_toast(t('dl.deleteVersionDownloading'));
		} else {
			_toast(t('dl.deleteVersionFailed') + ((error && error.message) || t('common.unknownError')));
		}
	} finally {
		button.disabled = false;
	}
}

function bindTaskList(view, list) {
	list.querySelectorAll('[data-dl-tasks-retry]').forEach(button => button.addEventListener('click', () => {
		return reloadSection(view, 'tasks', button);
	}));
	list.querySelectorAll('[data-task-action]').forEach(button => button.addEventListener('click', async () => {
		if (button.disabled) return;
		button.disabled = true;
		const id = button.dataset.taskId;
		const action = button.dataset.taskAction;
		try {
			if (action === 'pause') await SG.api.pauseDownload(id);
			else if (action === 'resume') await SG.api.resumeDownload(id);
			else if (action === 'retry') await SG.api.retryDownload(id);
			await reloadSection(view, 'tasks');
		} catch (error) {
			const reason = (error && error.payload && (error.payload.message || error.payload.error))
				|| (error && error.message) || t('common.unknownError');
			_toast(t('dl.taskActionFailed') + reason);
		} finally {
			if (button.isConnected !== false) button.disabled = false;
		}
	}));
}

const DL_PILL_ACTIVE_MS = 3000;
const DL_PILL_IDLE_MS = 20000;
let _goTo = () => {};
let dlPillTimer = null;
let dlPillVisHandler = null;
let dlLastTasksSnapshot = null;
let dlLastTasksAt = 0;

/* O2：首页队列拉取结果可直接喂给胶囊，避免冷启 /api/downloads 双发。 */
function noteTasks(tasks) {
	if (!Array.isArray(tasks)) return;
	dlLastTasksSnapshot = tasks;
	dlLastTasksAt = Date.now();
}
let dlPillStarted = false;
let dlPillBusy = false;
let dlPillHideTimer = null;
let dlPillWasActive = false;

function pillEls() {
	const wrap = document.getElementById('dlPillWrap');
	if (!wrap) return null;
	return {
		wrap,
		pill: wrap.querySelector('.dl-pill'),
		title: document.getElementById('dlPillTitle'),
		meta: document.getElementById('dlPillMeta'),
		bar: document.getElementById('dlPillBar'),
		toggle: document.getElementById('dlPillToggle'),
		detail: document.getElementById('dlPillDetail'),
		rows: document.getElementById('dlPillRows'),
	};
}

function ensurePill() {
	if (!root.document || !root.document.body) return null;
	const existing = pillEls();
	if (existing) return existing;
	const wrap = document.createElement('div');
	wrap.className = 'dl-pill-wrap';
	wrap.id = 'dlPillWrap';
	wrap.hidden = false;
	wrap.innerHTML = `<div class="dl-pill is-idle" role="status" aria-live="polite">
		<b id="dlPillTitle">${esc(t('dl.pillIdle'))}</b>
		<div class="bar" aria-hidden="true"><i id="dlPillBar"></i></div>
		<small id="dlPillMeta">${esc(t('dl.pillIdleMeta'))}</small>
		<button type="button" id="dlPillToggle" aria-expanded="false" aria-controls="dlPillDetail">${esc(t('dl.pillExpand'))}</button>
	</div>
	<div class="dl-pill-detail" id="dlPillDetail" hidden>
		<div id="dlPillRows"><div class="dl-pill-empty">${esc(t('dl.pillIdleDetail'))}</div></div>
		<button type="button" class="dl-pill-open" id="dlPillOpen">${esc(t('dl.pillOpen'))}</button>
	</div>`;
	root.document.body.appendChild(wrap);
	const els = pillEls();
	els.toggle.addEventListener('click', () => {
		const open = els.detail.hidden;
		els.detail.hidden = !open;
		els.toggle.textContent = open ? t('dl.pillCollapse') : t('dl.pillExpand');
		els.toggle.setAttribute('aria-expanded', String(open));
	});
	document.getElementById('dlPillOpen').addEventListener('click', () => {
		hidePill();
		_goTo('downloads');
	});
	return els;
}

function activePillTasks(tasks) {
	return (tasks || []).filter(x => x.status === 'queued' || x.status === 'downloading' || x.status === 'paused');
}

function hidePill() {
	const els = pillEls();
	if (!els) return;
	els.wrap.hidden = true;
	els.detail.hidden = true;
	if (els.toggle) {
		els.toggle.textContent = t('dl.pillExpand');
		els.toggle.setAttribute('aria-expanded', 'false');
	}
}

function showIdlePill(els) {
	els.wrap.hidden = false;
	els.pill?.classList.add('is-idle');
	els.title.textContent = t('dl.pillIdle');
	els.meta.textContent = t('dl.pillIdleMeta');
	els.bar.style.width = '0%';
	els.rows.innerHTML = `<div class="dl-pill-empty">${esc(t('dl.pillIdleDetail'))}</div>`;
	if (els.detail) els.detail.hidden = true;
	if (els.toggle) {
		els.toggle.textContent = t('dl.pillExpand');
		els.toggle.setAttribute('aria-expanded', 'false');
	}
}

SG.refreshDownloadPill = function () {
	const els = pillEls();
	if (!els || els.wrap.hidden) return;
	if (els.pill?.classList.contains('is-idle')) showIdlePill(els);
	pillTick();
};

function renderPill(tasks) {
	if (SG.island && typeof SG.island.setDownloadTasks === 'function') {
		SG.island.setDownloadTasks(tasks);
	}
	const els = ensurePill();
	if (!els) return;
	const active = activePillTasks(tasks);
	const running = active.filter(x => x.status === 'queued' || x.status === 'downloading');
	if (!active.length) {
		if (dlPillWasActive) {
			els.wrap.hidden = false;
			els.pill?.classList.add('is-idle');
			els.title.textContent = t('dl.pillDone');
			els.meta.textContent = '';
			els.bar.style.width = '100%';
			els.rows.innerHTML = '';
			if (dlPillHideTimer) clearTimeout(dlPillHideTimer);
			dlPillHideTimer = setTimeout(() => showIdlePill(els), 3500);
		} else {
			showIdlePill(els);
		}
		dlPillWasActive = false;
		return 0;
	}
	if (dlPillHideTimer) { clearTimeout(dlPillHideTimer); dlPillHideTimer = null; }
	dlPillWasActive = true;
	els.wrap.hidden = false;
	els.pill?.classList.remove('is-idle');
	els.title.textContent = t('dl.pillActive', { n: active.length });
	const progress = Math.round(active.reduce((n, x) => n + (Number(x.progress) || 0), 0) / active.length);
	els.bar.style.width = progress + '%';
	const first = active[0];
	els.meta.textContent = [first.name, first.progress ? first.progress + '%' : first.statusLabel].filter(Boolean).join(' · ');
	els.rows.innerHTML = active.slice(0, 3).map(x => `<div class="dl-pill-row"><span>${esc(x.name)}</span><small>${esc(x.statusLabel || '')}${x.progress ? ' ' + x.progress + '%' : ''}</small></div>`).join('')
		+ (active.length > 3 ? `<div class="dl-pill-more">${esc(t('dl.pillMore', { n: active.length - 3 }))}</div>` : '');
	if (_navigationCounts) {
		_navigationCounts.downloads = running.length;
		document.querySelectorAll('[data-nav-count="downloads"]').forEach(e => {
			e.hidden = running.length === 0;
			e.textContent = String(running.length);
		});
	}
	return active.length;
}

function schedulePill(delay) {
	if (!root.document) return;
	if (dlPillTimer) clearTimeout(dlPillTimer);
	dlPillTimer = null;
	if (root.document.hidden) return;
	dlPillTimer = setTimeout(pillTick, delay);
	if (dlPillTimer && typeof dlPillTimer.unref === 'function') dlPillTimer.unref();
}

async function pillTick() {
	dlPillTimer = null;
	if (!root.document) return;
	if (dlPillBusy || root.document.hidden) return;
	if (_currentView() === 'downloads') { hidePill(); schedulePill(DL_PILL_ACTIVE_MS); return; }
	if (dlLastTasksSnapshot && (Date.now() - dlLastTasksAt) < 5000) {
		const tasks = dlLastTasksSnapshot;
		dlLastTasksSnapshot = null;
		const activeSnapshot = renderPill(tasks);
		schedulePill(activeSnapshot ? DL_PILL_ACTIVE_MS : DL_PILL_IDLE_MS);
		return;
	}
	dlPillBusy = true;
	let active = 0;
	try {
		const tasks = await SG.api.getDownloads();
		active = renderPill(tasks);
	} catch (e) { /* 静默：胶囊不是唯一的下载状态出口 */ }
	finally { dlPillBusy = false; }
	schedulePill(active ? DL_PILL_ACTIVE_MS : DL_PILL_IDLE_MS);
}

function startPillPoller() {
	if (!root.document || dlPillStarted) return;
	dlPillStarted = true;
	ensurePill();
	if (typeof root.document.addEventListener === 'function') {
		dlPillVisHandler = () => {
			if (!root.document) return;
			if (root.document.hidden) {
				if (dlPillTimer) { clearTimeout(dlPillTimer); dlPillTimer = null; }
			} else if (!dlPillTimer && !dlPillBusy) schedulePill(0);
		};
		root.document.addEventListener('visibilitychange', dlPillVisHandler);
	}
	schedulePill(1500);
}

SG.downloads = {
	render: renderDownloads,
	bind: bindDownloads,
	mount: mountDownloads,
	refresh: refreshDownloads,
	leave: leaveDownloads,
	noteTasks,
	getState() {
		return {
			versions: { status: dlVersions.status, error: dlVersions.error },
			tasks: { status: dlTasks.status, error: dlTasks.error },
		};
	},
	reset() {
		dlVersionFilter = 'release';
		dlSearchQuery = '';
		dlLoaderFilter = 'all';
		dlOnlyInstalled = false;
		leaveDownloads();
		dlVersions = emptySection();
		dlTasks = emptySection();
		dlLoaderCache.clear();
		dlLoaderVersionsCache.clear();
		dlLoaderExpanded.clear();
		dlInstallSelection.clear();
		dlInstallJobs.clear();
	},
	__wire: wire,
	core: {
		LOADER_LIST,
		INSTALLABLE_LOADERS,
		MAX_LOADER_PROBE,
		LOADER_PROBE_CONCURRENCY,
		classifyVersionChannel,
		versionChannelLabel,
		computeLatestVersionIds,
		matchesBaseFilters,
		filterVersions,
		defaultInstanceName,
		normalizeLoaderStatus,
		loaderBadgeHtml,
		oneClickBarHtml,
		loaderPanelHtml,
		versionRowHtml,
		dlTaskHtml,
		dlSourceErrorHtml,
		dlTasksErrorHtml,
		downloadsPageHtml,
		esc,
		uiIcon,
		fmtBytes,
		fmtEta,
		dlTaskMetaHtml,
	},
};

if (typeof module === 'object' && module.exports) module.exports = SG.downloads.core;
})(typeof window === 'undefined' ? null : window);
