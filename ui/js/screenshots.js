/* ================================================================
   松光启动器 · T-86 实例截图管理器抽屉（UI 侧）
   ================================================================
 * 与 log-viewer.js / theme-studio.js 共用同一套 IIFE + __wire + core 协议：
 *   - 入口：实例操作菜单 (#mScreenshots) / 启动菜单 (#lmScreenshots) / 命令面板；
 *   - 视图：网格缩略图、文件名、拍摄时间、分辨率与体积；
 *   - 操作：打开单张截图、打开截图目录、单张删除与多选批量删除（应用内确认；无 confirmAction 时兼容注入同步 confirm 钩子）；
 *   - 状态：加载态、空态（含打开目录 CTA）、失败态（含原因与重试，绝不永久 disabled）。
 */
(function (root) {
'use strict';
if (!root || !root.SG) return;
const SG = root.SG;

const NOOP = () => {};
const DEFAULT_DEPS = Object.freeze({
	openModal: () => null,
	closeModal: NOOP,
	toast: NOOP,
	confirm: () => true,
	confirmAction: null,
	uiIcon: () => '',
});
let D = DEFAULT_DEPS;

async function confirmDanger(opts) {
	if (typeof D.confirmAction === 'function') return !!(await D.confirmAction(opts));
	const msg = String((opts && opts.message) || '');
	try { return !!(typeof D.confirm === 'function' ? D.confirm(msg) : false); } catch (e) { return false; }
}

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
	if (!iso) return '—';
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return String(iso);
	const pad = n => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const SAFE_LOCAL_SS_PATH_RE = /^\/api\/instances\/[^/?#\\]+\/screenshots\/[^/?#\\]+\/file(?:\?(?:[a-zA-Z0-9_=&%-]+))?$/;
const SAFE_LOOPBACK_SS_URL_RE = /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?\/api\/instances\/[^/?#\\]+\/screenshots\/[^/?#\\]+\/file(?:\?(?:[a-zA-Z0-9_=&%-]+))?$/;
const SAFE_MOCK_DATA_URI_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

/** 截图缩略图 URL 安全校验：生产仅允许本地 API loopback / 相对路径，防任意外链。 */
function isSafeScreenshotUrl(url) {
	if (typeof url !== 'string') return false;
	const s = url.trim();
	if (!s || /[()'"\\;\r\n<>]/.test(s) || /\.\./.test(s)) return false;
	if (SAFE_LOCAL_SS_PATH_RE.test(s) || SAFE_LOOPBACK_SS_URL_RE.test(s)) return true;
	if (SG.apiMode !== 'live' && SAFE_MOCK_DATA_URI_RE.test(s)) return true;
	return false;
}

function iconHtml(name, size) {
	if (SG.icons && typeof SG.icons.svg === 'function') {
		return SG.icons.svg(name, size || 16);
	}
	return D.uiIcon(name) || '';
}

function normalizeItem(raw) {
	if (!raw || typeof raw !== 'object') return null;
	const fileName = String(raw.fileName || '').trim();
	if (!fileName) return null;
	const rawThumb = String(raw.thumbnailUrl || raw.imageUrl || '').trim();
	const rawImage = String(raw.imageUrl || raw.thumbnailUrl || '').trim();
	return {
		fileName,
		sizeBytes: Number(raw.sizeBytes) || 0,
		createdAt: String(raw.createdAt || raw.modifiedAt || ''),
		modifiedAt: String(raw.modifiedAt || raw.createdAt || ''),
		width: Number(raw.width) || 0,
		height: Number(raw.height) || 0,
		thumbnailUrl: isSafeScreenshotUrl(rawThumb) ? rawThumb : '',
		imageUrl: isSafeScreenshotUrl(rawImage) ? rawImage : '',
	};
}

function mapError(err) {
	if (!err) return t('common.unknownError');
	if (err.isTimeout || err.code === 'request_timeout') return t('theme.errRequestTimeout');
	if (err.payload && typeof err.payload === 'object') {
		if (err.payload.message) return String(err.payload.message);
		if (err.payload.error) return String(err.payload.error);
	}
	return err.message ? String(err.message) : t('common.unknownError');
}

function renderShell(inst) {
	const name = (inst && inst.name) || t('inst.defaultLabel');
	const sub = [inst && inst.version, inst && inst.loader].filter(Boolean).join(' · ') || 'Minecraft';
	return `<div class="drawer-head">
			<div>
				<div class="modal-title">${esc(t('ss.title', { name }))}</div>
				<p>${esc(sub)} · <span data-ss-count>—</span> ${esc(t('ss.unit'))}</p>
			</div>
			<button class="ui-button drawer-close" id="ssClose" type="button" aria-label="${esc(t('common.close'))}">${iconHtml('close', 16)}</button>
		</div>
		<div class="ss-workspace" id="ssWorkspace">
			<div class="ss-toolbar" id="ssToolbar">
				<button class="ui-button" id="ssSelectAll" type="button" disabled>${esc(t('ss.selectAll'))}</button>
				<span class="ss-selected-meta" data-ss-selected-count></span>
				<button class="ui-button danger" id="ssBatchDelete" type="button" disabled>${esc(t('ss.batchDelete'))}</button>
				<div class="ss-toolbar-spacer"></div>
				<button class="ui-button" id="ssOpenDir" type="button">${esc(t('ss.openDir'))}</button>
				<button class="ui-button" id="ssRefresh" type="button">${esc(t('ss.refresh'))}</button>
			</div>
			<div class="drawer-body ss-body" id="ssBody">
				<div class="loading-state" data-state="loading">${esc(t('common.loading'))}</div>
			</div>
		</div>`;
}

function renderGridHtml(items, selectedSet) {
	if (!items || !items.length) {
		return `<div class="ss-empty" data-ss-empty="true" data-state="empty">
			<div class="ss-empty-ico" aria-hidden="true">${iconHtml('image', 28)}</div>
			<b>${esc(t('ss.emptyTitle'))}</b>
			<p>${esc(t('ss.emptyDesc'))}</p>
			<button class="modal-btn primary" id="ssEmptyOpenDir" type="button">${esc(t('ss.openDir'))}</button>
		</div>`;
	}
	const cards = items.map(item => {
		const checked = selectedSet.has(item.fileName);
		const dims = (item.width > 0 && item.height > 0) ? `${item.width}×${item.height} · ` : '';
		const metaText = `${dims}${fmtBytes(item.sizeBytes)}`;
		const thumbHtml = item.thumbnailUrl
			? `<img class="ss-thumb-img" src="${esc(item.thumbnailUrl)}" alt="${esc(item.fileName)}" loading="lazy">`
			: `<div class="ss-thumb-fallback" aria-hidden="true">${iconHtml('image', 24)}</div>`;
		return `<article class="ss-card${checked ? ' is-selected' : ''}" data-ss-file="${esc(item.fileName)}">
			<div class="ss-thumb" data-ss-open="${esc(item.fileName)}" role="button" tabindex="0" aria-label="${esc(t('ss.openOne', { name: item.fileName }))}">
				${thumbHtml}
				<label class="ss-check-wrap" title="${esc(t('ss.selectItem'))}">
					<input type="checkbox" class="ss-check" data-ss-select="${esc(item.fileName)}"${checked ? ' checked' : ''} aria-label="${esc(item.fileName)}">
				</label>
			</div>
			<div class="ss-info">
				<div class="ss-name" title="${esc(item.fileName)}">${esc(item.fileName)}</div>
				<div class="ss-meta">
					<span>${esc(fmtTime(item.createdAt))}</span>
					<span>${esc(metaText)}</span>
				</div>
				<div class="ss-actions">
					<button class="ui-button" type="button" data-ss-open="${esc(item.fileName)}">${esc(t('ss.open'))}</button>
					<button class="ui-button danger" type="button" data-ss-delete="${esc(item.fileName)}">${esc(t('common.delete'))}</button>
				</div>
			</div>
		</article>`;
	}).join('');
	return `<div class="ss-grid" id="ssGrid">${cards}</div>`;
}

function open(inst) {
	if (!inst || !inst.id) {
		D.toast(t('ss.noInstance'));
		return null;
	}
	const host = D.openModal(renderShell(inst));
	if (!host) return null;
	host.dataset.drawer = 'true';
	host.dataset.screenshots = 'true';

	let items = [];
	const selected = new Set();
	let busy = false;
	let loading = true;
	let loadSeq = 0;
	let disposed = false;

	const workspace = host.querySelector('#ssWorkspace');
	const isAlive = () => !disposed && (!workspace || workspace.isConnected !== false);

	const dispose = () => {
		disposed = true;
	};

	const syncToolbar = () => {
		const countEl = host.querySelector('[data-ss-count]');
		if (countEl) countEl.textContent = loading ? '—' : String(items.length);

		const selMeta = host.querySelector('[data-ss-selected-count]');
		if (selMeta) {
			selMeta.textContent = selected.size > 0 ? t('ss.selectedCount', { n: String(selected.size) }) : '';
		}

		const selectAllBtn = host.querySelector('#ssSelectAll');
		if (selectAllBtn) {
			selectAllBtn.disabled = loading || busy || items.length === 0;
			const allSelected = items.length > 0 && selected.size === items.length;
			selectAllBtn.textContent = allSelected ? t('ss.deselectAll') : t('ss.selectAll');
		}

		const batchDelBtn = host.querySelector('#ssBatchDelete');
		if (batchDelBtn) {
			batchDelBtn.disabled = loading || busy || selected.size === 0;
			batchDelBtn.textContent = selected.size > 0
				? t('ss.batchDeleteCount', { n: String(selected.size) })
				: t('ss.batchDelete');
		}

		const refreshBtn = host.querySelector('#ssRefresh');
		if (refreshBtn) refreshBtn.disabled = loading || busy;

		const openDirBtn = host.querySelector('#ssOpenDir');
		if (openDirBtn) openDirBtn.disabled = busy;
	};

	const doOpen = async (fileName) => {
		if (busy) return;
		busy = true;
		syncToolbar();
		try {
			const res = await SG.api.openScreenshot(inst.id, fileName || '');
			if (!isAlive()) return;
			if (res && res.ok === false) {
				D.toast(t('ss.openFailed') + (res.message || t('common.unknownError')));
			}
		} catch (e) {
			if (!isAlive()) return;
			D.toast(t('ss.openFailed') + mapError(e));
		} finally {
			busy = false;
			if (isAlive()) syncToolbar();
		}
	};

	const doDelete = async (fileNames) => {
		const targets = Array.isArray(fileNames) ? fileNames.filter(Boolean) : [];
		if (busy || !targets.length) return;
		const msg = targets.length === 1
			? t('ss.deleteConfirmOne', { name: targets[0] })
			: t('ss.deleteConfirmBatch', { n: String(targets.length) });
		if (!(await confirmDanger({ message: msg, confirmLabel: t('common.delete'), danger: true }))) return;

		busy = true;
		syncToolbar();
		try {
			const res = await SG.api.deleteScreenshots(inst.id, targets);
			if (!isAlive()) return;
			const deletedList = Array.isArray(res && res.deleted) ? res.deleted : targets;
			const failedList = Array.isArray(res && res.failed) ? res.failed : [];
			const deletedSet = new Set(deletedList);
			items = items.filter(x => !deletedSet.has(x.fileName));
			for (const name of deletedList) selected.delete(name);

			if (failedList.length > 0 && deletedList.length > 0) {
				D.toast(t('ss.deletePartial', { ok: String(deletedList.length), fail: String(failedList.length) }));
			} else if (failedList.length > 0) {
				const firstErr = failedList[0] && failedList[0].error ? failedList[0].error : t('common.unknownError');
				D.toast(t('ss.deleteFailed') + firstErr);
			} else if (deletedList.length === 1) {
				D.toast(t('ss.deletedOne', { name: deletedList[0] }));
			} else {
				D.toast(t('ss.deletedBatch', { n: String(deletedList.length) }));
			}
			renderBody();
		} catch (e) {
			if (!isAlive()) return;
			D.toast(t('ss.deleteFailed') + mapError(e));
		} finally {
			busy = false;
			if (isAlive()) syncToolbar();
		}
	};

	const bindBodyEvents = (body) => {
		const emptyOpen = body.querySelector('#ssEmptyOpenDir');
		if (emptyOpen) emptyOpen.onclick = () => void doOpen('');

		const grid = body.querySelector('#ssGrid');
		if (!grid) return;

		grid.onchange = e => {
			const target = e && e.target;
			if (!target || typeof target.getAttribute !== 'function') return;
			const fileName = target.getAttribute('data-ss-select');
			if (!fileName) return;
			if (target.checked) selected.add(fileName);
			else selected.delete(fileName);
			const card = typeof target.closest === 'function' ? target.closest('.ss-card') : null;
			if (card && card.classList) card.classList.toggle('is-selected', selected.has(fileName));
			syncToolbar();
		};

		grid.onclick = e => {
			const target = e && e.target;
			if (!target || typeof target.closest !== 'function') return;
			if (target.closest('.ss-check-wrap') || target.closest('[data-ss-select]')) return;

			const delBtn = target.closest('[data-ss-delete]');
			if (delBtn) {
				const fn = delBtn.getAttribute('data-ss-delete');
				if (fn) void doDelete([fn]);
				return;
			}
			const openEl = target.closest('[data-ss-open]');
			if (openEl) {
				const fn = openEl.getAttribute('data-ss-open');
				if (fn) void doOpen(fn);
			}
		};
	};

	const renderBody = () => {
		syncToolbar();
		const body = host.querySelector('#ssBody');
		if (!body) return;
		body.innerHTML = renderGridHtml(items, selected);
		bindBodyEvents(body);
	};

	const loadList = async () => {
		const seq = ++loadSeq;
		loading = true;
		syncToolbar();
		const body = host.querySelector('#ssBody');
		if (body) body.innerHTML = '<div class="loading-state" data-state="loading">' + esc(t('common.loading')) + '</div>';
		try {
			const res = await SG.api.listScreenshots(inst.id);
			if (seq !== loadSeq || !isAlive()) return;
			const rawItems = Array.isArray(res && res.items) ? res.items : [];
			items = rawItems.map(normalizeItem).filter(Boolean);
			// 移除已不存在的选中项
			const existing = new Set(items.map(x => x.fileName));
			for (const s of [...selected]) {
				if (!existing.has(s)) selected.delete(s);
			}
			loading = false;
			renderBody();
		} catch (e) {
			if (seq !== loadSeq || !isAlive()) return;
			loading = false;
			syncToolbar();
			if (body) {
				body.innerHTML = `<div class="ss-error" data-ss-error="true" data-state="error">
					<b>${esc(t('ss.loadFailed') + mapError(e))}</b>
					<p>${esc(t('ss.loadFailedDesc'))}</p>
					<button class="modal-btn primary" id="ssRetry" type="button">${esc(t('dl.retry'))}</button>
				</div>`;
				const retryBtn = body.querySelector('#ssRetry');
				if (retryBtn) retryBtn.onclick = () => void loadList();
			}
		}
	};

	const closeBtn = host.querySelector('#ssClose');
	if (closeBtn) {
		closeBtn.onclick = () => {
			dispose();
			delete host.dataset.screenshots;
			D.closeModal();
		};
	}
	const selectAllBtn = host.querySelector('#ssSelectAll');
	if (selectAllBtn) {
		selectAllBtn.onclick = () => {
			if (loading || busy || !items.length) return;
			const allSelected = selected.size === items.length;
			selected.clear();
			if (!allSelected) items.forEach(x => selected.add(x.fileName));
			renderBody();
		};
	}
	const batchDelBtn = host.querySelector('#ssBatchDelete');
	if (batchDelBtn) {
		batchDelBtn.onclick = () => void doDelete([...selected]);
	}
	const openDirBtn = host.querySelector('#ssOpenDir');
	if (openDirBtn) {
		openDirBtn.onclick = () => void doOpen('');
	}
	const refreshBtn = host.querySelector('#ssRefresh');
	if (refreshBtn) {
		refreshBtn.onclick = () => void loadList();
	}

	syncToolbar();
	void loadList();
	return {
		host,
		dispose,
		reload: loadList,
		getState: () => ({ loading, busy, count: items.length, selectedCount: selected.size }),
	};
}

SG.screenshots = {
	open,
	__wire: wire,
	core: {
		fmtBytes,
		fmtTime,
		isSafeScreenshotUrl,
		normalizeItem,
		renderShell,
		renderGridHtml,
		mapError,
	},
};

if (typeof module === 'object' && module.exports) module.exports = SG.screenshots.core;
})(typeof window !== 'undefined' ? window : globalThis);
