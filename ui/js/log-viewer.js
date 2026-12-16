/* ================================================================
   松光启动器 · T-29 只读日志查看器抽屉
   ================================================================
 * 与 instance-settings.js 共用同一套 IIFE + __wire + core 纯函数协议：
 *   - 走后端只读端点 GET /api/logs/tail（路径限定在已知日志目录，不传自定义路径）；
 *   - 支持启动器日志 / 游戏实例 latest.log 切换、行数（200/500/1000）、
 *     级别（ALL/INFO/WARN/ERROR）、关键字过滤、手动刷新与可选自动跟随；
 *   - 保留「打开日志目录」入口，空/超大/不存在/无匹配/请求失败均有明确状态。
 */
(function (root) {
'use strict';
if (!root || !root.SG) return;
const SG = root.SG;

const LINE_OPTIONS = Object.freeze([200, 500, 1000]);
const LEVEL_OPTIONS = Object.freeze(['ALL', 'INFO', 'WARN', 'ERROR']);
const AUTO_TAIL_MS = 2500;

const NOOP = () => {};
const DEFAULT_DEPS = Object.freeze({
	openModal: () => null,
	closeModal: NOOP,
	toast: NOOP,
	getState: () => null,
	getSelectedInstanceId: () => '',
	uiIcon: () => '',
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

const t = (k, vars) => (SG.t ? SG.t(k, vars) : k);

function esc(s) {
	return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
		'&': '&amp;',
		'<': '&lt;',
		'>': '&gt;',
		'"': '&quot;',
		"'": '&#39;',
	}[c]));
}

function fmtBytes(bytes) {
	const n = Number(bytes) || 0;
	if (n <= 0) return '0 B';
	if (n < 1024) return n + ' B';
	if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
	return (n / (1024 * 1024)).toFixed(2) + ' MB';
}

function fmtTime(iso) {
	if (!iso) return '';
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return '';
	const pad = v => String(v).padStart(2, '0');
	return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}

function normalizeLevel(raw) {
	const v = String(raw || 'ALL').trim().toUpperCase();
	return LEVEL_OPTIONS.includes(v) ? v : 'ALL';
}

function normalizeLines(raw) {
	const n = Number(raw);
	return LINE_OPTIONS.includes(n) ? n : 200;
}

/** 判定当前数据应展示哪种视图态（纯函数，供测试与渲染共用）。 */
function classifyViewState(data) {
	if (!data) return 'missing';
	if (!data.exists || data.status === 'missing') return 'missing';
	const entries = Array.isArray(data.entries) ? data.entries : [];
	if (data.status === 'oversized' && entries.length === 0) return 'oversized';
	if (data.status === 'empty' && entries.length === 0) return 'empty';
	if (entries.length === 0) {
		const hasFilter = (data.level && data.level !== 'ALL') || !!(data.query && String(data.query).trim());
		return hasFilter ? 'no-match' : 'empty';
	}
	return 'lines';
}

function renderMeta(data) {
	if (!data || !data.exists) {
		return t('logs.subtitle');
	}
	const file = data.fileName || (data.source === 'game' ? 'latest.log' : 'launcher.log');
	const shown = Array.isArray(data.entries) ? data.entries.length : 0;
	const parts = [
		t('logs.metaLine', {
			file,
			size: fmtBytes(data.sizeBytes),
			shown: String(shown),
			matched: String(data.matchedLines || shown),
			scanned: String(data.totalScannedLines || 0),
		}),
	];
	const ts = fmtTime(data.lastModifiedUtc);
	if (ts) parts.push(t('logs.metaUpdated', { time: ts }));
	return parts.join(' · ');
}

function renderNotice(data) {
	if (!data || !data.exists || !data.truncated) return '';
	const entries = Array.isArray(data.entries) ? data.entries : [];
	if (entries.length === 0) return '';
	return '<div class="log-notice" role="status">' +
		esc(t('logs.truncatedNotice', {
			size: fmtBytes(data.sizeBytes),
			read: fmtBytes(data.readBytes || data.maxReadBytes),
		})) + '</div>';
}

function renderEntriesHtml(entries) {
	const list = Array.isArray(entries) ? entries : [];
	return list.map(entry => {
		const rawLevel = String((entry && entry.level) || 'OTHER').toUpperCase();
		const cls = rawLevel === 'ERROR' ? 'error'
			: rawLevel === 'WARN' ? 'warn'
				: rawLevel === 'INFO' ? 'info' : 'other';
		const badge = cls === 'other'
			? '<span class="log-badge is-other" aria-hidden="true">·</span>'
			: '<span class="log-badge is-' + cls + '">' + esc(rawLevel) + '</span>';
		return '<div class="log-line is-' + cls + '">' + badge +
			'<span class="log-text">' + esc((entry && entry.text) || '') + '</span></div>';
	}).join('');
}

function renderEmptyState(kind, data, errorMessage) {
	if (kind === 'loading') {
		return '<div class="log-empty" data-log-state="loading"><p>' + esc(t('logs.loading')) + '</p></div>';
	}
	if (kind === 'error') {
		return '<div class="log-empty is-error" data-log-state="error">' +
			'<b>' + esc(t('logs.loadFailed') + (errorMessage || t('common.unknownError'))) + '</b>' +
			'<p>' + esc(t('logs.loadFailedDesc')) + '</p>' +
			'<div class="log-empty-actions">' +
			'<button class="modal-btn primary" id="logViewerRetry" type="button">' + esc(t('logs.retry')) + '</button>' +
			'<button class="modal-btn ghost" id="logViewerEmptyOpenDir" type="button">' + D.uiIcon('folder') + esc(t('logs.openDir')) + '</button>' +
			'</div></div>';
	}
	if (kind === 'missing') {
		const desc = data && data.source === 'game' ? t('logs.missingGameDesc') : t('logs.missingLauncherDesc');
		return '<div class="log-empty" data-log-state="missing">' +
			'<b>' + esc(t('logs.missingTitle')) + '</b>' +
			'<p>' + esc(desc) + '</p>' +
			'<div class="log-empty-actions">' +
			'<button class="modal-btn ghost" id="logViewerRetry" type="button">' + esc(t('logs.refresh')) + '</button>' +
			'<button class="modal-btn ghost" id="logViewerEmptyOpenDir" type="button">' + D.uiIcon('folder') + esc(t('logs.openDir')) + '</button>' +
			'</div></div>';
	}
	if (kind === 'empty') {
		return '<div class="log-empty" data-log-state="empty">' +
			'<b>' + esc(t('logs.emptyTitle')) + '</b>' +
			'<p>' + esc(t('logs.emptyDesc')) + '</p>' +
			'<div class="log-empty-actions">' +
			'<button class="modal-btn ghost" id="logViewerRetry" type="button">' + esc(t('logs.refresh')) + '</button>' +
			'<button class="modal-btn ghost" id="logViewerEmptyOpenDir" type="button">' + D.uiIcon('folder') + esc(t('logs.openDir')) + '</button>' +
			'</div></div>';
	}
	if (kind === 'oversized') {
		const sizeText = fmtBytes(data && data.sizeBytes);
		const limitText = fmtBytes((data && data.oversizedLimitBytes) || (10 * 1024 * 1024));
		return '<div class="log-empty is-warn" data-log-state="oversized">' +
			'<b>' + esc(t('logs.oversizedTitle', { size: sizeText })) + '</b>' +
			'<p>' + esc(t('logs.oversizedDesc', { limit: limitText })) + '</p>' +
			'<div class="log-empty-actions">' +
			'<button class="modal-btn primary" id="logViewerEmptyOpenDir" type="button">' + D.uiIcon('folder') + esc(t('logs.openDir')) + '</button>' +
			'<button class="modal-btn ghost" id="logViewerForceTail" type="button">' + esc(t('logs.loadTailAnyway')) + '</button>' +
			'</div></div>';
	}
	return '<div class="log-empty" data-log-state="no-match">' +
		'<b>' + esc(t('logs.noMatchTitle')) + '</b>' +
		'<p>' + esc(t('logs.noMatchDesc')) + '</p>' +
		'<div class="log-empty-actions">' +
		'<button class="modal-btn primary" id="logViewerClearFilters" type="button">' + esc(t('logs.clearFilters')) + '</button>' +
		'<button class="modal-btn ghost" id="logViewerEmptyOpenDir" type="button">' + D.uiIcon('folder') + esc(t('logs.openDir')) + '</button>' +
		'</div></div>';
}

function renderShell(state, instances) {
	const instOptions = instances.length
		? instances.map(i => '<option value="' + esc(i.id) + '"' + (i.id === state.instanceId ? ' selected' : '') + '>' + esc(i.name || i.id) + '</option>').join('')
		: '<option value="">' + esc(t('logs.instanceEmpty')) + '</option>';
	const lineOptions = LINE_OPTIONS.map(n =>
		'<option value="' + n + '"' + (n === state.lines ? ' selected' : '') + '>' + esc(t('logs.linesOption', { n })) + '</option>').join('');
	const levelLabel = lv => lv === 'ALL' ? t('logs.levelAll')
		: lv === 'INFO' ? t('logs.levelInfo')
			: lv === 'WARN' ? t('logs.levelWarn') : t('logs.levelError');
	const levelBtns = LEVEL_OPTIONS.map(lv =>
		'<button type="button" data-log-level="' + lv + '" aria-pressed="' + (state.level === lv ? 'true' : 'false') + '">' + esc(levelLabel(lv)) + '</button>').join('');

	return `
		<div class="drawer-head log-drawer-head">
			<div>
				<div class="modal-title">${esc(t('logs.title'))}</div>
				<p id="logViewerMeta">${esc(t('logs.subtitle'))}</p>
			</div>
			<button class="ui-button drawer-close" id="logViewerClose" type="button" aria-label="${esc(t('common.close'))}">${D.uiIcon('close')}</button>
		</div>
		<div class="log-workspace" id="logViewerWorkspace">
			<div class="log-source-bar">
				<div class="drawer-tabs" role="group" aria-label="${esc(t('logs.title'))}">
					<button type="button" id="logSourceGame" data-log-source="game" aria-pressed="${state.source === 'game' ? 'true' : 'false'}">${esc(t('logs.sourceGame'))}</button>
					<button type="button" id="logSourceLauncher" data-log-source="launcher" aria-pressed="${state.source === 'launcher' ? 'true' : 'false'}">${esc(t('logs.sourceLauncher'))}</button>
				</div>
				<label class="log-instance-pick" id="logViewerInstanceWrap"${state.source === 'game' ? '' : ' hidden'}>
					<span>${esc(t('logs.instanceLabel'))}</span>
					<select class="modal-select" id="logViewerInstance">${instOptions}</select>
				</label>
			</div>
			<div class="log-toolbar">
				<div class="drawer-tabs log-level-tabs" id="logViewerLevels" role="group" aria-label="${esc(t('logs.levelLabel'))}">${levelBtns}</div>
				<select class="modal-select log-lines-select" id="logViewerLines" aria-label="${esc(t('logs.linesLabel'))}">${lineOptions}</select>
				<input class="modal-input log-search-input" id="logViewerQuery" type="search" value="${esc(state.q)}" placeholder="${esc(t('logs.searchPlaceholder'))}" aria-label="${esc(t('logs.searchAria'))}">
			</div>
			<div class="log-actions">
				<button class="modal-btn ghost" id="logViewerRefresh" type="button">${esc(t('logs.refresh'))}</button>
				<button class="modal-btn ghost" id="logViewerAutoTail" type="button" aria-pressed="false">${esc(t('logs.autoTail'))}</button>
				<button class="modal-btn ghost" id="logViewerOpenDir" type="button">${D.uiIcon('folder')}${esc(t('logs.openDir'))}</button>
			</div>
			<div id="logViewerNoticeWrap"></div>
			<div class="log-viewport" id="logViewerOutput" role="log" aria-live="polite" tabindex="0">${renderEmptyState('loading')}</div>
		</div>`;
}

function open(options) {
	const opts = options && typeof options === 'object' ? options : {};
	const appState = D.getState() || {};
	const instances = Array.isArray(appState.instances) ? appState.instances : [];
	const defaultInstId = opts.instanceId
		|| D.getSelectedInstanceId()
		|| (instances[0] && instances[0].id)
		|| '';

	const state = {
		source: opts.source === 'game' ? 'game' : (opts.source === 'launcher' ? 'launcher' : (opts.instanceId ? 'game' : 'launcher')),
		instanceId: defaultInstId,
		lines: normalizeLines(opts.lines),
		level: normalizeLevel(opts.level),
		q: String(opts.q || ''),
		includeOversizedTail: false,
		autoTail: false,
	};

	const host = D.openModal(renderShell(state, instances));
	if (!host) return null;
	host.dataset.drawer = 'true';
	host.dataset.logViewer = 'true';

	let reqSeq = 0;
	let autoTimer = null;
	let autoVisHandler = null;
	let queryTimer = null;
	let disposed = false;

	const workspace = host.querySelector('#logViewerWorkspace');
	const isAlive = () => !disposed && (!workspace || workspace.isConnected !== false);

	const stopAutoTail = () => {
		if (autoTimer !== null) {
			clearInterval(autoTimer);
			autoTimer = null;
		}
		state.autoTail = false;
		const btn = host.querySelector('#logViewerAutoTail');
		if (btn) {
			btn.setAttribute('aria-pressed', 'false');
			btn.textContent = t('logs.autoTail');
		}
	};

	const cleanup = () => {
		disposed = true;
		stopAutoTail();
		if (autoVisHandler && root.document && typeof root.document.removeEventListener === 'function') {
			root.document.removeEventListener('visibilitychange', autoVisHandler);
		}
		autoVisHandler = null;
		if (queryTimer !== null) {
			clearTimeout(queryTimer);
			queryTimer = null;
		}
	};

	const openDir = async () => {
		try {
			const res = await SG.api.openLogDirectory({
				source: state.source,
				instanceId: state.source === 'game' ? state.instanceId : '',
			});
			if (res && res.ok === false) {
				D.toast(t('set.logsFailed') + (res.message || ''));
			}
		} catch (e) {
			D.toast(t('set.logsFailed') + ((e && e.message) || ''));
		}
	};

	const bindEmptyActions = () => {
		const retry = host.querySelector('#logViewerRetry');
		if (retry) retry.onclick = () => void fetchTail(false);
		const emptyDir = host.querySelector('#logViewerEmptyOpenDir');
		if (emptyDir) emptyDir.onclick = () => void openDir();
		const forceTail = host.querySelector('#logViewerForceTail');
		if (forceTail) forceTail.onclick = () => {
			state.includeOversizedTail = true;
			void fetchTail(false);
		};
		const clearBtn = host.querySelector('#logViewerClearFilters');
		if (clearBtn) clearBtn.onclick = () => {
			state.level = 'ALL';
			state.q = '';
			const qEl = host.querySelector('#logViewerQuery');
			if (qEl) qEl.value = '';
			syncFilterButtons();
			void fetchTail(false);
		};
	};

	const syncSourceUi = () => {
		const gameBtn = host.querySelector('#logSourceGame');
		const launcherBtn = host.querySelector('#logSourceLauncher');
		const instWrap = host.querySelector('#logViewerInstanceWrap');
		if (gameBtn) gameBtn.setAttribute('aria-pressed', state.source === 'game' ? 'true' : 'false');
		if (launcherBtn) launcherBtn.setAttribute('aria-pressed', state.source === 'launcher' ? 'true' : 'false');
		if (instWrap) instWrap.hidden = state.source !== 'game';
	};

	const syncFilterButtons = () => {
		const levelsWrap = host.querySelector('#logViewerLevels');
		if (!levelsWrap || typeof levelsWrap.querySelectorAll !== 'function') return;
		for (const btn of levelsWrap.querySelectorAll('[data-log-level]')) {
			const lv = btn.getAttribute('data-log-level') || (btn.dataset && btn.dataset.logLevel) || '';
			btn.setAttribute('aria-pressed', lv === state.level ? 'true' : 'false');
		}
	};

	const fetchTail = async (silent) => {
		if (!isAlive()) {
			cleanup();
			return;
		}
		const mySeq = ++reqSeq;
		const output = host.querySelector('#logViewerOutput');
		const noticeWrap = host.querySelector('#logViewerNoticeWrap');
		const meta = host.querySelector('#logViewerMeta');
		const refreshBtn = host.querySelector('#logViewerRefresh');

		if (!silent && output) {
			output.innerHTML = renderEmptyState('loading');
		}
		if (refreshBtn) refreshBtn.disabled = true;

		try {
			const data = await SG.api.getLogTail({
				source: state.source,
				instanceId: state.source === 'game' ? state.instanceId : '',
				lines: state.lines,
				level: state.level,
				q: state.q,
				includeOversizedTail: state.includeOversizedTail,
			});
			if (mySeq !== reqSeq || !isAlive()) return;
			if (meta) meta.textContent = renderMeta(data);
			if (noticeWrap) noticeWrap.innerHTML = renderNotice(data);
			const kind = classifyViewState(data);
			if (output) {
				if (kind === 'lines') {
					output.innerHTML = '<div class="log-lines" data-log-state="lines">' + renderEntriesHtml(data.entries) + '</div>';
					if (typeof output.scrollHeight === 'number') {
						output.scrollTop = output.scrollHeight;
					}
				} else {
					output.innerHTML = renderEmptyState(kind, data);
					bindEmptyActions();
				}
			}
		} catch (e) {
			if (mySeq !== reqSeq || !isAlive()) return;
			if (silent) stopAutoTail();
			if (noticeWrap) noticeWrap.innerHTML = '';
			const reason = (e && e.payload && (e.payload.error || e.payload.message))
				|| (e && e.message) || '';
			if (output) {
				output.innerHTML = renderEmptyState('error', null, reason);
				bindEmptyActions();
			}
		} finally {
			if (refreshBtn && refreshBtn.isConnected !== false) refreshBtn.disabled = false;
		}
	};

	const closeBtn = host.querySelector('#logViewerClose');
	if (closeBtn) closeBtn.onclick = () => {
		cleanup();
		delete host.dataset.logViewer;
		D.closeModal();
	};

	const gameBtn = host.querySelector('#logSourceGame');
	if (gameBtn) gameBtn.onclick = () => {
		if (state.source === 'game') return;
		state.source = 'game';
		state.includeOversizedTail = false;
		syncSourceUi();
		void fetchTail(false);
	};

	const launcherBtn = host.querySelector('#logSourceLauncher');
	if (launcherBtn) launcherBtn.onclick = () => {
		if (state.source === 'launcher') return;
		state.source = 'launcher';
		state.includeOversizedTail = false;
		syncSourceUi();
		void fetchTail(false);
	};

	const instSel = host.querySelector('#logViewerInstance');
	if (instSel) instSel.onchange = () => {
		state.instanceId = instSel.value || '';
		state.includeOversizedTail = false;
		void fetchTail(false);
	};

	const linesSel = host.querySelector('#logViewerLines');
	if (linesSel) linesSel.onchange = () => {
		state.lines = normalizeLines(linesSel.value);
		void fetchTail(false);
	};

	const levelsWrap = host.querySelector('#logViewerLevels');
	if (levelsWrap) {
		levelsWrap.onclick = e => {
			const btn = e && e.target && typeof e.target.closest === 'function'
				? e.target.closest('[data-log-level]')
				: null;
			if (!btn) return;
			const next = normalizeLevel(btn.getAttribute('data-log-level') || (btn.dataset && btn.dataset.logLevel));
			if (next === state.level) return;
			state.level = next;
			syncFilterButtons();
			void fetchTail(false);
		};
	}

	const queryInput = host.querySelector('#logViewerQuery');
	if (queryInput) {
		queryInput.oninput = () => {
			state.q = queryInput.value || '';
			if (queryTimer !== null) clearTimeout(queryTimer);
			queryTimer = setTimeout(() => {
				queryTimer = null;
				void fetchTail(false);
			}, 220);
			if (queryTimer && typeof queryTimer.unref === 'function') queryTimer.unref();
		};
		queryInput.onkeydown = e => {
			if (e && e.key === 'Enter') {
				if (queryTimer !== null) { clearTimeout(queryTimer); queryTimer = null; }
				state.q = queryInput.value || '';
				void fetchTail(false);
			}
		};
	}

	const refreshBtn = host.querySelector('#logViewerRefresh');
	if (refreshBtn) refreshBtn.onclick = () => void fetchTail(false);

	const startAutoTimer = () => {
		if (autoTimer !== null || disposed || !state.autoTail) return;
		if (root.document && root.document.hidden) return;
		autoTimer = setInterval(() => {
			if (!isAlive()) { cleanup(); return; }
			if (root.document && root.document.hidden) return;
			void fetchTail(true);
		}, AUTO_TAIL_MS);
		if (autoTimer && typeof autoTimer.unref === 'function') autoTimer.unref();
	};
	const onAutoVisibility = () => {
		if (!root.document || !state.autoTail || disposed) return;
		if (root.document.hidden) {
			if (autoTimer !== null) { clearInterval(autoTimer); autoTimer = null; }
		} else {
			startAutoTimer();
			void fetchTail(true);
		}
	};
	const autoBtn = host.querySelector('#logViewerAutoTail');
	if (autoBtn) autoBtn.onclick = () => {
		if (state.autoTail) {
			stopAutoTail();
		} else {
			state.autoTail = true;
			autoBtn.setAttribute('aria-pressed', 'true');
			autoBtn.textContent = t('logs.autoTailOn');
			startAutoTimer();
			if (!autoVisHandler && root.document && typeof root.document.addEventListener === 'function') {
				autoVisHandler = onAutoVisibility;
				root.document.addEventListener('visibilitychange', autoVisHandler);
			}
			void fetchTail(true);
		}
	};

	const openDirBtn = host.querySelector('#logViewerOpenDir');
	if (openDirBtn) openDirBtn.onclick = () => void openDir();

	void fetchTail(false);
	return { host, refresh: () => fetchTail(false), dispose: cleanup };
}

SG.logViewer = {
	open,
	__wire: wire,
	core: {
		LINE_OPTIONS,
		LEVEL_OPTIONS,
		fmtBytes,
		normalizeLevel,
		normalizeLines,
		classifyViewState,
		renderMeta,
		renderNotice,
		renderEntriesHtml,
		renderEmptyState,
	},
};

if (typeof module === 'object' && module.exports) module.exports = SG.logViewer.core;
})(typeof window !== 'undefined' ? window : globalThis);
