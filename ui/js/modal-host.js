(function (root) {
'use strict';
const SG = root.SG;
if (!SG) return;
let closeMenuPanel, closePalette, esc, t;
function wire(deps) {
	closeMenuPanel = deps.closeMenuPanel;
	closePalette = deps.closePalette;
	esc = deps.esc;
	t = deps.t;
}

/* ================================================================
   通用弹窗 Modal
   Gate R2 修复 P0-1：使用 modalCleanupTimer + modalGeneration，
   旧延迟回调只清理属于自己代次的 modal；新 modal 不会被旧 cleanup 清空。
   ================================================================ */
let modalCleanupTimer = null;
let modalGeneration = 0;
/* ================================================================
   MR17 无障碍：弹窗的键盘与焦点契约
   ----------------------------------------------------------------
   改动前：弹窗只有鼠标路径 —— 没有 Escape、没有焦点陷阱、关闭后焦点丢失，
   而且 role="button" 的元素虽然可聚焦却**无法用键盘激活**。
   本块补上这四件事，均为最小改动，不换 UI 框架。
   ================================================================ */

let modalReturnFocus = null;
let modalKeyHandler = null;
let modalDecisionCleanup = null;
/* BUG-01: nested decision cleanup stays in this closure; consumers register/unregister via these only. */
function setDecisionCleanup(fn) {
	if (modalDecisionCleanup && modalDecisionCleanup !== fn) { try { modalDecisionCleanup(); } catch (e) { /* ignore */ } }
	modalDecisionCleanup = typeof fn === 'function' ? fn : null;
}
function clearDecisionCleanup(fn) {
	if (modalDecisionCleanup === fn) modalDecisionCleanup = null;
}

/** 弹窗内可聚焦元素（过滤掉禁用/不可见/显式排除项）。 */
function modalFocusable(host) {
	const out = [];
	const push = sel => {
		try {
			host.querySelectorAll(sel).forEach(el => { if (el && !out.includes(el)) out.push(el); });
		} catch (e) { /* 选择器不被支持时跳过这一类 */ }
	};
	push('button');
	push('a[href]');
	push('input');
	push('select');
	push('textarea');
	push('[tabindex]');
	return out.filter(el => !el.disabled
		&& el.getAttribute('tabindex') !== '-1'
		&& !el.hidden
		&& el.offsetParent !== null);
}

/** Escape 关闭 + Tab 在弹窗内循环（避免焦点跑到被遮住的页面上）。 */
function installModalKeyboard(host) {
	modalKeyHandler = e => {
		if (host.hidden || !host.classList.contains('show')) return;
		/* ST-06：嵌套决策层自己处理 Esc/Tab，避免 Esc 误关整个抽屉 */
		if (host.querySelector && host.querySelector('.mod-decision-overlay')) return;
		if (e.key === 'Escape') { e.preventDefault(); closeModal(); return; }
		if (e.key !== 'Tab') return;
		const items = modalFocusable(host);
		if (items.length === 0) return;
		const first = items[0];
		const last = items[items.length - 1];
		const active = document.activeElement;
		const inside = host.contains(active);
		if (e.shiftKey && (active === first || !inside)) { e.preventDefault(); last.focus(); }
		else if (!e.shiftKey && (active === last || !inside)) { e.preventDefault(); first.focus(); }
	};
	document.addEventListener('keydown', modalKeyHandler, true);
}

/** 危险操作不得默认获得焦点：把焦点给第一个非破坏性按钮，没有才给弹窗本身。 */
function focusModalInitial(host) {
	const dialog = host.querySelector('.modal');
	const focusables = modalFocusable(host);
	const safe = focusables.find(el => el.classList && (
		el.classList.contains('ghost') || el.id === 'dConfirmCancel' || /close|cancel/i.test(el.id || '')));
	const target = safe || focusables[0] || dialog;
	if (target && typeof target.focus === 'function') {
		if (target === dialog && dialog.getAttribute('tabindex') == null) dialog.setAttribute('tabindex', '-1');
		target.focus();
	}
}

document.addEventListener('keydown', e => {
	if (e.key !== 'Enter' && e.key !== ' ') return;
	const target = e.target;
	const el = target && target.closest ? target.closest('[role="button"]') : null;
	if (!el || el.tagName === 'BUTTON') return;
	e.preventDefault();
	el.click();
});

function openModal(html) {
	if (typeof closeMenuPanel === 'function') closeMenuPanel();
	if (typeof closePalette === 'function') closePalette();
	const host = document.getElementById('modalHost');
	if (!host) return null;
	if (modalCleanupTimer) { clearTimeout(modalCleanupTimer); modalCleanupTimer = null; }
	const myGen = ++modalGeneration;
	if (!host.contains(document.activeElement)) modalReturnFocus = document.activeElement;
	if (modalDecisionCleanup) {
		try { modalDecisionCleanup(); } catch (e) { /* ignore */ }
		modalDecisionCleanup = null;
	}
	host.innerHTML = '<div class="modal">' + html + '</div>';
	delete host.dataset.drawer;
	delete host.dataset.logViewer;
	delete host.dataset.themeStudio;
	delete host.dataset.inspector;
	delete host.dataset.inspectorId;
	host.hidden = false;
	host.dataset.modalGeneration = String(myGen);
	host.setAttribute('role', 'dialog');
	host.setAttribute('aria-modal', 'true');
	const titleEl = host.querySelector('.modal-title');
	host.setAttribute('aria-label', (titleEl && titleEl.textContent) ? titleEl.textContent.trim() : t('common.done'));
	requestAnimationFrame(() => host.classList.add('show'));
	const close = () => closeModal();
	host.onclick = e => { if (e.target === host) close(); };
	installModalKeyboard(host);
	focusModalInitial(host);
	return host;
}
function closeModal() {
	const host = document.getElementById('modalHost');
	if (!host) return;
	if (modalDecisionCleanup) {
		try { modalDecisionCleanup(); } catch (e) { /* ignore */ }
		modalDecisionCleanup = null;
	}
	host.classList.remove('show');
	/* v1.5.2 motion: keep data-drawer during the 120ms exit animation; cleared in the cleanup timer (or by openModal). */
	delete host.dataset.logViewer;
	delete host.dataset.themeStudio;
	delete host.dataset.inspector;
	delete host.dataset.inspectorId;
	if (modalKeyHandler) { document.removeEventListener('keydown', modalKeyHandler, true); modalKeyHandler = null; }
	host.removeAttribute('role');
	host.removeAttribute('aria-modal');
	host.removeAttribute('aria-label');
	const back = modalReturnFocus;
	modalReturnFocus = null;
	if (back && document.contains(back) && typeof back.focus === 'function') {
		try { back.focus(); } catch { }
	}
	if (modalCleanupTimer) { clearTimeout(modalCleanupTimer); modalCleanupTimer = null; }
	const myGen = parseInt(host.dataset.modalGeneration || '0', 10);
	const aborter = _modalAborters.get(myGen);
	if (typeof aborter === 'function') {
		try { aborter(); } catch { }
		unregisterModalAborter(myGen);
	}
	modalCleanupTimer = setTimeout(() => {
		const curGen = parseInt(host.dataset.modalGeneration || '0', 10);
		if (curGen === myGen) {
			delete host.dataset.drawer;
			host.hidden = true;
			host.innerHTML = '';
			host.onclick = null;
		}
		modalCleanupTimer = null;
	}, 180);
}

const _modalAborters = new Map();
function registerModalAborter(gen, aborter) {
	if (typeof aborter === 'function') _modalAborters.set(gen, aborter);
}
function unregisterModalAborter(gen) { _modalAborters.delete(gen); }

/* ST-07：把重点危险操作从原生 confirm 切到应用内可访问确认弹窗（复用 modal/focus trap/焦点归还、
 * 危险按钮样式；取消或 Esc/遮罩关闭都不得执行）。为兼容测试/宿主注入的同步 confirm 钩子，
 * 当 confirm 不是原生实现时保留同步路径；生产 WebView2 的 window.confirm 是原生函数 → 一律走弹窗。 */
function isCustomSyncConfirm() {
	try { return typeof confirm === 'function' && !/\[native code\]/.test(Function.prototype.toString.call(confirm)); }
	catch (e) { return false; }
}
function appConfirm(opts) {
	const o = opts || {};
	const message = String(o.message || '');
	const host = document.getElementById('modalHost');
	const canModal = !!(host && typeof host.querySelector === 'function' && typeof openModal === 'function');
	if (!canModal) {
		try { return Promise.resolve(typeof confirm === 'function' ? !!confirm(message) : false); }
		catch (e) { return Promise.resolve(false); }
	}
	if (isCustomSyncConfirm()) {
		try { return Promise.resolve(!!confirm(message)); }
		catch (e) { return Promise.resolve(false); }
	}
	return new Promise(resolve => {
		let settled = false;
		const finish = (value) => { if (settled) return; settled = true; resolve(!!value); };
		const title = o.title ? String(o.title) : t('common.confirmTitle');
		const okText = o.confirmLabel ? String(o.confirmLabel) : t('common.confirm');
		const cancelText = o.cancelLabel ? String(o.cancelLabel) : t('common.cancel');
		const inner = `<div class="modal-title" id="appConfirmTitle">${esc(title)}</div><p class="page-sub app-confirm-message" id="appConfirmMessage" style="white-space:pre-line;margin:10px 0 14px">${esc(message)}</p><div class="modal-actions"><button class="modal-btn ghost" id="dConfirmCancel" type="button">${esc(cancelText)}</button><button class="modal-btn ${o.danger ? 'danger' : 'primary'}" id="dConfirmOk" type="button">${esc(okText)}</button></div>`;
		/* ST-07 收口：已有 modal/drawer 打开时（AI 管理、诊断结果、存档操作、截图/主题抽屉等）
		 * 用 .mod-decision-overlay 嵌套层叠在它上面，不替换底层内容；取消/Esc/遮罩只关确认层并归还原焦点。 */
		const baseOpen = !!(host && !host.hidden && host.classList && host.classList.contains('show') && host.querySelector('.modal'));
		if (baseOpen) {
			const overlay = document.createElement('div');
			overlay.className = 'mod-decision-overlay';
			overlay.setAttribute('data-app-confirm', 'nested');
			overlay.innerHTML = `<div class="modal mod-decision-card" role="dialog" aria-modal="true" aria-label="${esc(title)}">${inner}</div>`;
			const returnFocus = document.activeElement;
			let closed = false;
			let closeNested = () => {};
			const onKey = (e) => {
				if (!e || closed || !overlay.isConnected) return;
				if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); closeNested(); return; }
				if (e.key !== 'Tab') return;
				const items = modalFocusable(overlay);
				if (!items.length) { e.preventDefault(); return; }
				const first = items[0], last = items[items.length - 1], active = document.activeElement;
				const inside = overlay.contains(active);
				if (e.shiftKey && (active === first || !inside)) { e.preventDefault(); last.focus(); }
				else if (!e.shiftKey && (active === last || !inside)) { e.preventDefault(); first.focus(); }
			};
			closeNested = () => {
				if (closed) return;
				closed = true;
				if (typeof document.removeEventListener === 'function') document.removeEventListener('keydown', onKey, true);
				exitGhost(overlay);
				if (typeof overlay.remove === 'function') overlay.remove(); else if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
				const baseStillOpen = !!(host && !host.hidden && host.querySelector && host.querySelector('.modal'));
				if (baseStillOpen && returnFocus && document.contains(returnFocus) && typeof returnFocus.focus === 'function') { try { returnFocus.focus(); } catch (e) { /* ignore */ } }
			};
			host.appendChild(overlay);
			overlay.onclick = (e) => { if (e && e.target === overlay) { finish(false); closeNested(); } };
			const cancelBtn = overlay.querySelector('#dConfirmCancel');
			const okBtn = overlay.querySelector('#dConfirmOk');
			if (cancelBtn) cancelBtn.onclick = () => { finish(false); closeNested(); };
			if (okBtn) okBtn.onclick = () => { finish(true); closeNested(); };
			if (typeof document.addEventListener === 'function') document.addEventListener('keydown', onKey, true);
			focusModalInitial(overlay);
			if (cancelBtn && typeof cancelBtn.focus === 'function' && document.activeElement !== cancelBtn) { try { cancelBtn.focus(); } catch (e) { /* ignore */ } }
			return;
		}
		const opened = openModal(inner);
		if (!opened) { finish(false); return; }
		const gen = parseInt(opened.dataset.modalGeneration || '0', 10);
		registerModalAborter(gen, () => finish(false));
		const cancelBtn = document.getElementById('dConfirmCancel');
		const okBtn = document.getElementById('dConfirmOk');
		if (cancelBtn) cancelBtn.onclick = () => { finish(false); closeModal(); };
		if (okBtn) okBtn.onclick = () => { finish(true); closeModal(); };
	});
}

function exitGhost(overlay) {
	try {
		if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		if (!overlay || typeof overlay.cloneNode !== 'function' || typeof overlay.getBoundingClientRect !== 'function' || !document.body || typeof document.body.appendChild !== 'function') return;
		const r = overlay.getBoundingClientRect();
		if (!r || !r.width || !r.height) return;
		const g = overlay.cloneNode(true);
		if (typeof g.querySelectorAll === 'function') g.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
		g.classList.add('pg-exit-ghost');
		g.setAttribute('aria-hidden', 'true');
		g.style.position = 'fixed';
		g.style.left = r.left + 'px';
		g.style.top = r.top + 'px';
		g.style.width = r.width + 'px';
		g.style.height = r.height + 'px';
		g.style.margin = '0';
		g.style.pointerEvents = 'none';
		g.style.zIndex = '9500';
		document.body.appendChild(g);
		setTimeout(() => { if (typeof g.remove === 'function') g.remove(); else if (g.parentNode) g.parentNode.removeChild(g); }, 160);
	} catch (e) { /* ghost is decoration only */ }
}

SG.modalHub = { wire, openModal, closeModal, appConfirm, focusModalInitial, registerModalAborter, unregisterModalAborter, isCustomSyncConfirm, _modalAborters, setDecisionCleanup, clearDecisionCleanup, exitGhost };
})(typeof window !== 'undefined' ? window : globalThis);
