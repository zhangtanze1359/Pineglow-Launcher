/* ================================================================
   松光启动器 · 下载中心（M1-3 第三步，自 launcher.js 按视图拆出）
   ================================================================
 * 拆分说明（延续 playtime.js / news.js 的先例模式）：
 *   - 本文件承载下载中心的**全部**前端逻辑：版本源与下载任务两套独立状态、
 *     请求代际、重试防连发、筛选保留、错误块与成功空态的区分。
 *   - 加载顺序在 launcher.js **之前**（见 ui/tests/helpers/ui-script-order.cjs），
 *     因此不能直接引用 launcher.js IIFE 内部的 esc/uiIcon/toast/currentView
 *     与 navigationCounts；这些由 launcher.js 在启动时经 `SG.downloads.__wire({...})`
 *     单向注入，注入前调用它们是空操作（模块加载期不触发任何渲染）。
 *   - 与 news.js 相同：模块自带的纯辅助（esc / uiIcon）与 launcher.js 内同名实现
 *     逐字符一致；任何带全局状态或 DOM 副作用的逻辑只能经 __wire 注入。
 */

(function (root) {
'use strict';
if (!root || !root.SG) return;
const SG = root.SG;

/* ---------------- 本模块自带的纯辅助 ---------------- */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const t = (k, vars) => (SG.t ? SG.t(k, vars) : k);

/* T-71：UI 图标统一委托本地 Lucide 子集 SG.icons（见 ui/js/icons.js） */
function uiIcon(name) {
	return SG.icons.svg(name || 'download');
}

/* ---------------- launcher.js 基础设施（运行时经 __wire 注入） ---------------- */
let _toast = () => {};
let _currentView = () => null;
let _navigationCounts = null;
let _refreshState = () => {};
let _getSelectedInstanceId = () => '';
let _confirm = (msg) => (typeof root.confirm === 'function' ? root.confirm(msg) : true);

function wire(deps) {
	if (!deps) return;
	if (typeof deps.toast === 'function') _toast = deps.toast;
	if (typeof deps.currentView === 'function') _currentView = deps.currentView;
	// navigationCounts 是 launcher.js 的模块级对象（同一引用，写入即生效）
	if (deps.navigationCounts && typeof deps.navigationCounts === 'object') _navigationCounts = deps.navigationCounts;
	// N10-01：下载完成后刷新全局状态（实例版本自动关联后主页/实例页要反映）
	if (typeof deps.refreshState === 'function') _refreshState = deps.refreshState;
	// N10-01：当前选中实例 id（下载完成后服务端自动关联该实例）
	if (typeof deps.getSelectedInstanceId === 'function') _getSelectedInstanceId = deps.getSelectedInstanceId;
	if (typeof deps.goTo === 'function') _goTo = deps.goTo;
	if (typeof deps.confirm === 'function') _confirm = deps.confirm;
	startPillPoller();
}

/* CV-04（本次修复）：下载中心的「版本源」与「下载任务」是**两个互相独立的状态**。
 * 原始缺陷（RED 证据 docs/current-version-audit-2026-10-13/independent-ui-red.json CV-04）：
 *   `catch (e) { versions = []; }` 把"请求失败"降级成"成功空列表"，外部源不可用时界面显示
 *   "暂无可下载版本" —— 把失败伪造成事实，用户既看不到错误也没有真实重试入口。
 * 口径（与 Cloud 状态矩阵 normal/loading/error/empty 一致）：
 *   versions.status: 'loading' | 'ready' | 'error'
 *     ready + 数据        → 版本列表
 *     ready + []          → 真正的**成功空态**（dl.noVersions）
 *     ready + 过滤后为空  → dl.noVersionsForFilter（有数据，只是当前筛选没命中）
 *     error               → .download-source-error 错误块 + 真实重试（绝不显示空态）
 *   tasks.status: 'loading' | 'ready' | 'error'
 *     error → 显式任务错误块，**不能**假装"暂无下载任务"。
 *   两者互不影响：版本源失败时，已有任务来自独立数据源，照常显示。
 *   各分区请求代际：迟到的旧响应（成功或失败）都不得覆盖较新的状态或已切走的页面。 */
let dlVersionFilter = 'release';
const emptySection = () => ({ status: 'loading', error: null, items: [] });
let dlVersions = emptySection();
let dlTasks = emptySection();
const dlRequests = { versions: 0, tasks: 0 };
const dlPending = { versions: null, tasks: null };

/* ---------------- T-66：加载器可用性一览（只读实时查询，不按日期预设） ---------------- */
const LOADER_LIST = Object.freeze([
	{ key: 'fabric', label: 'Fabric' },
	{ key: 'forge', label: 'Forge' },
	{ key: 'neoforge', label: 'NeoForge' },
	{ key: 'quilt', label: 'Quilt' },
	{ key: 'optifine', label: 'OptiFine' },
]);
const dlLoaderCache = new Map();     // versionId -> { status: 'loading'|'ready'|'error', data, error, gen }
const dlLoaderExpanded = new Set();  // expanded versionIds
let dlLoaderGen = 0;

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

function loaderPanelHtml(v, cacheEntry) {
	const channel = classifyVersionChannel(v);
	const isPreviewChannel = channel !== 'release';
	const inlineLoaders = v && v.loaders && typeof v.loaders === 'object' ? v.loaders : null;
	const state = cacheEntry || (inlineLoaders ? { status: 'ready', data: { loaders: inlineLoaders }, error: null } : { status: 'loading', data: null, error: null });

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
		const loaders = (state.data && state.data.loaders) || {};
		const normalized = LOADER_LIST.map(loader => ({ loader, info: normalizeLoaderStatus(loaders[loader.key]) }));
		const allUnavailable = normalized.every(x => x.info.status === 'unavailable');
		const cards = normalized.map(({ loader, info }) => {
			const statusText = loaderStatusLabel(info.status);
			const evidence = loaderEvidenceText(info);
			const countText = info.buildCount > 0 ? t('dl.loader.buildCount', { n: info.buildCount }) : '';
			return `<div class="loader-avail-card is-${esc(info.status)}" data-loader-card="${esc(loader.key)}" data-status="${esc(info.status)}">
				<div class="loader-avail-card-head">
					<span class="loader-avail-card-name">${esc(loader.label)}</span>
					<span class="loader-avail-pill is-${esc(info.status)}">${esc(statusText)}</span>
				</div>
				<div class="loader-avail-card-evidence">${esc(evidence)}</div>
				${countText ? `<div class="loader-avail-card-meta">${esc(countText)}</div>` : ''}
			</div>`;
		}).join('');
		const emptyNote = allUnavailable
			? `<div class="loader-avail-card-meta" data-loader-all-unavailable="1">${esc(t('dl.loader.allUnavailableHint'))}</div>`
			: '';
		body = `${emptyNote}<div class="loader-avail-grid">${cards}</div>`;
	}

	return `<div class="version-loader-panel" data-loader-panel="${esc(v.id)}">
		<div class="loader-avail-panel-head">
			<span class="loader-avail-panel-title">${esc(t('dl.loader.panelTitle', { id: v.id }))}</span>
			<span class="loader-avail-panel-note">${esc(t('dl.loader.liveNote'))}</span>
			<button class="ui-button" type="button" data-loader-refresh="${esc(v.id)}">${esc(t('dl.loader.refresh'))}</button>
		</div>
		${isPreviewChannel ? `<div class="loader-avail-preview-hint">${esc(t('dl.loader.previewHint'))}</div>` : ''}
		${body}
	</div>`;
}

function versionRowHtml(v) {
	const installed = v.installed;
	const channel = classifyVersionChannel(v);
	const expanded = dlLoaderExpanded.has(v.id);
	const loaders = resolveVersionLoaders(v);
	const badgesHtml = loaders
		? `<div class="version-loaders-bar" role="list" aria-label="${esc(t('dl.loader.panelTitle', { id: v.id }))}">${LOADER_LIST.map(l => loaderBadgeHtml(l, loaders[l.key])).join('')}</div>`
		: '';
	const checkBtn = `<button class="ui-button version-loader-toggle" type="button" data-loader-check="${esc(v.id)}" aria-expanded="${expanded ? 'true' : 'false'}">${uiIcon('layers')}<span>${esc(expanded ? t('dl.loader.toggleHide') : t('dl.loader.toggle'))}</span></button>`;
	const action = installed
		? `<div class="version-actions">
			${checkBtn}
			<button class="version-dl-btn installed" type="button" disabled>${esc(t('dl.installed'))}</button>
			<button class="ui-button danger" type="button" data-delver="${esc(v.id)}">${esc(t('dl.delete'))}</button>
		</div>`
		: `<div class="version-actions">
			${checkBtn}
			<button class="version-dl-btn" type="button" data-dlver="${esc(v.id)}">${esc(t('dl.download'))}</button>
		</div>`;
	const panel = expanded ? loaderPanelHtml(v, dlLoaderCache.get(v.id)) : '';
	return `
	<div class="version-item" data-version-id="${esc(v.id)}" data-channel="${esc(channel)}">
		<div class="version-row">
			<div class="version-main">
				<div class="version-left">
					<span class="version-id">${esc(v.id)}</span>
					<span class="version-type ${esc(v.type)} is-${esc(channel)}">${esc(versionChannelLabel(channel))}</span>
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

/* CV-04 / CV-06：版本源错误块。通俗主说明 + 可展开技术详情 + 真实重试。
 * 设计来源：pineglow-state-components.css 的 `.download-source-error` / `.download-retry-btn` /
 * `.tech-details` / `.tech-body`（integration-notes.md §4 第 1 条）。 */
function dlSourceErrorHtml(errText) {
	const tech = String(errText == null ? '' : errText);
	return `<div class="download-source-error" data-error="1" role="alert">
		<div class="state-icon state-icon--danger" aria-hidden="true">!</div>
		<div class="state-main">
			<div class="state-title">${esc(t('dl.sourceErrorTitle'))}</div>
			<p class="state-desc">${esc(t('dl.sourceErrorDesc'))}</p>
			<div class="state-actions"><button class="download-retry-btn" type="button" data-dl-retry="1">${esc(t('dl.retry'))}</button></div>
			${tech ? `<details class="tech-details"><summary>${esc(t('dl.techDetails'))}</summary><pre class="tech-body">${esc(tech)}</pre></details>` : ''}
		</div>
	</div>`;
}

/* CV-04：下载任务错误块。任务接口失败必须显式报错，绝不回落成"暂无下载任务"。 */
function dlTasksErrorHtml(errText) {
	const tech = String(errText == null ? '' : errText);
	return `<div class="download-source-error download-tasks-error" data-tasks-error="1" role="alert">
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
	view.innerHTML = downloadsPageHtml();
	bindDownloads(view);
	startTasksPoller(view);
}

function refreshDownloads(view) {
	return Promise.all([reloadSection(view, 'versions'), reloadSection(view, 'tasks')]);
}

function leaveDownloads() {
	dlRequests.versions++;
	dlRequests.tasks++;
	dlLoaderGen++;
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

/* ---------------- N10-01/N10-02：下载任务轻轮询 ----------------
 * 原始缺陷（用户反馈）：进度条要切页刷新才能看到最新进度、任务完成后实例版本
 * 已被服务端自动关联但界面不知道。现在下载页挂载期间每 2 秒拉一次任务列表：
 * 有活动任务（queued/downloading）才轮询；全部结束再补拉一次即停，不给本地 API 添负担。 */
const DL_TASKS_POLL_MS = 2000;
let dlTasksTimer = null;
let dlTasksPollBusy = false;
let dlLastActiveCount = 0;

function startTasksPoller(view) {
	stopTasksPoller();
	dlLastActiveCount = -1;
	dlTasksTimer = setInterval(async () => {
		if (dlTasksPollBusy || _currentView() !== 'downloads') return;
		dlTasksPollBusy = true;
		try {
			await reloadSection(view, 'tasks');
			const tasks = dlTasks.items || [];
			const active = tasks.filter(x => x.status === 'queued' || x.status === 'downloading').length;
			const hadActive = dlLastActiveCount > 0;
			// 活动任务从有到无：本轮收尾——任务里带 resultInstanceId 的（版本已自动
			// 关联到实例）刷新全局状态，让主页/实例页立刻可启动。
			if (dlLastActiveCount >= 0 && hadActive && active === 0) {
				if (tasks.some(x => x.resultInstanceId)) await _refreshState();
				stopTasksPoller();
				return;
			}
			dlLastActiveCount = active;
		} catch (e) { /* 下次轮询再试 */ }
		finally { dlTasksPollBusy = false; }
	}, DL_TASKS_POLL_MS);
	// node 测试夹具里不要让轮询吊住进程；浏览器里 setInterval 返回数字，无 unref
	if (dlTasksTimer && typeof dlTasksTimer.unref === 'function') dlTasksTimer.unref();
}

function stopTasksPoller() {
	if (dlTasksTimer) { clearInterval(dlTasksTimer); dlTasksTimer = null; }
}

/* 纯呈现层：只读 dlVersions / dlTasks / dlVersionFilter，不发请求。
 * 这样"失败"与"成功空态"是同一次状态判定的两个分支，不可能再退化成一个。 */
function versionsHtml() {
	const versions = dlVersions.items;
	const filtered = versions.filter(v => dlVersionFilter === 'all' || v.type === dlVersionFilter);
	const rows = filtered.slice(0, 60).map(versionRowHtml).join('');
	if (dlVersions.status === 'error') return dlSourceErrorHtml(dlVersions.error) + rows;
	if (dlVersions.status === 'loading') return `<div class="loading-state">${esc(t('common.loading'))}</div>`;
	if (rows) return rows;
	return versions.length
		? `<div class="empty-state" data-empty="filter">${esc(t('dl.noVersionsForFilter'))}</div>`
		: `<div class="empty-state" data-empty="source">${esc(t('dl.noVersions'))}</div>`;
}

function tasksHtml() {
	const tasks = dlTasks.items;
	if (dlTasks.status === 'ready' && _navigationCounts) {
		_navigationCounts.downloads = tasks.filter(x => x.status === 'queued' || x.status === 'downloading').length;
	}
	if (dlTasks.status === 'error') return dlTasksErrorHtml(dlTasks.error);
	if (dlTasks.status === 'loading') return `<div class="loading-state">${esc(t('common.loading'))}</div>`;
	if (tasks.length) return tasks.map(dlTaskHtml).join('');
	return `<div class="empty-state" style="padding:32px" data-empty="tasks"><div class="es-icon">📥</div>${esc(t('dl.noTasks'))}</div>`;
}

function downloadsPageHtml() {
	const vlist = versionsHtml();
	const tlist = tasksHtml();
	return `
	<div class="content-view">
		<div class="page-head">
			<div>
				<div class="page-title">${esc(t('dl.title'))}</div>
				<div class="page-sub">${esc(t('dl.subtitle'))}</div>
			</div>
		</div>
		<div class="dl-layout">
			<div>
				<div class="dl-section-title">
					<span>${esc(t('dl.available'))}</span>
					<div class="filters">
						<button class="filter ${dlVersionFilter === 'release' ? 'active' : ''}" data-vfilter="release">${esc(t('dl.release'))}</button>
						<button class="filter ${dlVersionFilter === 'snapshot' ? 'active' : ''}" data-vfilter="snapshot">${esc(t('dl.snapshot'))}</button>
						<button class="filter ${dlVersionFilter === 'all' ? 'active' : ''}" data-vfilter="all">${esc(t('dl.all'))}</button>
					</div>
				</div>
				<div class="version-list" id="versionList">${vlist}</div>
			</div>
			<div>
				<div class="dl-section-title"><span>${esc(t('dl.tasks'))}</span></div>
				<div class="list-grid download-tasks" id="dlTasks">${tlist}</div>
			</div>
		</div>
	</div>`;
}

function paintSection(view, section) {
	if (section === 'versions') {
		const list = view.querySelector('#versionList');
		if (!list) return;
		list.innerHTML = versionsHtml();
		bindVersionList(view, list);
	} else {
		// Wave3：任务区增量更新——只改已有节点的 width/状态文本与类，
		// 不重建整个列表，transition 不被重置，进度条肉眼连续。
		// 结构变化（新增/消失/错误/空态）才回落到整块重绘。
		if (!paintTasksIncremental(view)) {
			const list = view.querySelector('#dlTasks');
			if (!list) return;
			list.innerHTML = tasksHtml();
			bindTaskList(view, list);
		}
	}
}

/* 增量更新成功返回 true；任何结构不一致返回 false 由调用方整块重绘。 */
function paintTasksIncremental(view) {
	const list = view.querySelector('#dlTasks');
	if (!list || dlTasks.status !== 'ready') return false;
	const tasks = dlTasks.items || [];
	// 空列表必须走整块重绘：首次加载时 DOM 里是 .loading-state（不是 .dl-task），
	// 0 个节点与 0 个任务会被下面的长度相等判定误认为「结构没变」，
	// 结果 loading 占位永远留着，空态「暂无下载任务」永远不出现。
	if (tasks.length === 0) return false;
	const nodes = list.querySelectorAll(':scope > .dl-task[data-task-id]');
	if (nodes.length !== tasks.length) return false;
	const byId = new Map();
	nodes.forEach(n => byId.set(n.getAttribute('data-task-id'), n));
	for (const t of tasks) {
		const node = byId.get(String(t.id ?? t.name ?? ''));
		if (!node) return false;
		// 状态变化会改变可用的按钮（暂停/继续/重试），必须整块重绘。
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

function bindDownloads(view) {
	view.querySelectorAll('[data-vfilter]').forEach(button => button.addEventListener('click', () => {
		dlVersionFilter = button.dataset.vfilter;
		view.querySelectorAll('[data-vfilter]').forEach(item => {
			item.classList.toggle('active', item.dataset.vfilter === dlVersionFilter);
		});
		paintSection(view, 'versions');
		return reloadSection(view, 'versions');
	}));
	bindVersionList(view, view.querySelector('#versionList') || view);
	bindTaskList(view, view.querySelector('#dlTasks') || view);
}

function bindVersionList(view, list) {
	list.querySelectorAll('[data-dl-retry]').forEach(button => button.addEventListener('click', () => {
		return reloadSection(view, 'versions', button);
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
			// N10-01：带上当前选中实例——下载完成后服务端自动把实例关联到该版本，
			// 用户回主页即可直接启动，不再出现「下载了版本但启动不了」的断链。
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

/* 删除本地版本：先按「无 force」问一次服务端。
 * 只有服务端明确回 version_in_use 时才把实例名摆给用户二次确认；
 * 被加载器档案继承（version_has_inheritors）与运行中（version_running）不做 force 绕过。 */
async function deleteLocalVersion(view, button) {
	const id = button.dataset.delver;
	if (!id || button.disabled) return;
	if (!_confirm(t('dl.deleteVersionConfirm', { id }))) return;
	button.disabled = true;
	try {
		let result;
		try {
			result = await SG.api.deleteVersion(id, false);
		} catch (error) {
			if (error && error.status === 409 && error.payload && error.payload.code === 'version_in_use') {
				const names = (error.payload.instances || []).map(x => x.name || x.id).filter(Boolean).join('、');
				if (!_confirm(t('dl.deleteVersionInUse', { names }))) return;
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
			// T-74：无论 reloadSection 是否跳过重绘，都必须复位 disabled，绝不永久锁死按钮。
			if (button.isConnected !== false) button.disabled = false;
		}
	}));
}

/* ---------------- 全局下载胶囊（原型 Status Island） ----------------
 * 原型把进行中的下载挂在页面底部胶囊里，切页不用来回跳。胶囊只在存在
 * 后台任务时出现，数据来自同一个 /api/downloads；页面隐藏时不轮询，
 * 已停留在下载页时让位给页面自身的进度轮询。*/
const DL_PILL_ACTIVE_MS = 3000;
const DL_PILL_IDLE_MS = 20000;
let _goTo = () => {};
let dlPillTimer = null;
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

/* 语言切换后立即刷新常驻状态岛的文案，并重新核对一次任务状态。 */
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
		// 状态岛是常驻组件：空闲时也显示，不能把底部留给一条黑边。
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

/* 自适应轮询：有任务时 3 秒，空闲时 20 秒；下载页自身在轮询时让位。 */
function schedulePill(delay) {
	if (!root.document) return;
	if (dlPillTimer) clearTimeout(dlPillTimer);
	dlPillTimer = setTimeout(pillTick, delay);
	if (dlPillTimer && typeof dlPillTimer.unref === 'function') dlPillTimer.unref();
}

async function pillTick() {
	dlPillTimer = null;
	if (!root.document) return;
	if (dlPillBusy || document.hidden) { schedulePill(DL_PILL_ACTIVE_MS); return; }
	if (_currentView() === 'downloads') { hidePill(); schedulePill(DL_PILL_ACTIVE_MS); return; }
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
	schedulePill(1500);
}

/* ---------------- 对外表面（launcher.js / 测试经 SG.downloads 调用） ---------------- */
SG.downloads = {
	render: renderDownloads,
	bind: bindDownloads,
	mount: mountDownloads,
	refresh: refreshDownloads,
	leave: leaveDownloads,
	getState() {
		return {
			versions: { status: dlVersions.status, error: dlVersions.error },
			tasks: { status: dlTasks.status, error: dlTasks.error },
		};
	},
	reset() {
		dlVersionFilter = 'release';
		leaveDownloads();
		dlVersions = emptySection();
		dlTasks = emptySection();
		dlLoaderCache.clear();
		dlLoaderExpanded.clear();
	},
	// launcher.js 启动时注入基础设施（toast / currentView / navigationCounts），单向
	__wire: wire,
	// 纯函数区（无 DOM / 无网络 / 无状态）：供 node:test 直接断言
	core: {
		LOADER_LIST,
		classifyVersionChannel,
		versionChannelLabel,
		normalizeLoaderStatus,
		loaderBadgeHtml,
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
