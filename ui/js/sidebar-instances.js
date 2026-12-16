(function () {
'use strict';

const PALETTE = [
	['#8FF0C8', '#1E5C48'],
	['#A0C4FF', '#2B3F66'],
	['#FFD38A', '#5C3F1A'],
	['#D7B6FF', '#4A3766'],
];

let instances = [];
let query = '';
let loaderFilter = 'all';

function esc(s) {
	return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function t(key, vars) { return typeof SG.t === 'function' ? SG.t(key, vars) : key; }

function loaderKey(v) {
	const s = String(v || 'Vanilla').toLowerCase();
	if (s.includes('neo')) return 'neoforge';
	if (s.includes('fabric')) return 'fabric';
	if (s.includes('forge')) return 'forge';
	if (s.includes('quilt')) return 'quilt';
	return 'vanilla';
}

function initialOf(inst) {
	const key = loaderKey(inst.loader);
	return ({ fabric: 'F', forge: 'G', neoforge: 'N', quilt: 'Q', vanilla: 'V' })[key] || 'V';
}

function selectedId() {
	return typeof SG.getSelectedInstanceId === 'function' ? SG.getSelectedInstanceId() : '';
}

function render() {
	const host = document.getElementById('sidebarInstList');
	if (!host) return;
	const selected = selectedId();
	const list = instances.filter(inst => {
		const okLoader = loaderFilter === 'all' || loaderKey(inst.loader) === loaderFilter;
		const okQuery = !query || String(inst.name || '').toLowerCase().includes(query);
		return okLoader && okQuery;
	});
	const count = document.getElementById('sidebarInstCount');
	if (count) count.textContent = String(instances.length);
	if (!instances.length) {
		host.innerHTML = '<div class="pg-empty">' + esc(t('sidebar.empty')) + '</div>';
		return;
	}
	if (!list.length) {
		host.innerHTML = '<div class="pg-empty">' + esc(t('sidebar.noMatch')) + '</div>';
		return;
	}
	host.innerHTML = list.map((inst, i) => {
		const color = PALETTE[i % PALETTE.length];
		const isSel = inst.id === selected;
		const inspectLabel = (typeof SG.t === 'function' ? SG.t('inspector.open', { name: inst.name }) : '实例速览') || '实例速览';
		const icon = SG.icons && typeof SG.icons.svg === 'function' ? SG.icons.svg('search', { size: 14 }) : '';
		return `<div class="side-inst-row"><button class="inst" type="button" role="option" id="sidebarInst-${esc(inst.id)}" data-inst-id="${esc(inst.id)}" aria-selected="${isSel}">
			<div class="avatar" style="background:linear-gradient(145deg,${color[0]},${color[1]})">${esc(initialOf(inst))}</div>
			<div class="pg-inst-text"><b>${esc(inst.name)}</b><small>${esc(inst.version || '—')} · <span class="pv">${esc(inst.loader || 'Vanilla')}</span></small></div>
			<span class="dot${isSel ? ' run' : ''}" aria-hidden="true"></span>
		</button><button class="side-inst-inspect" type="button" data-inspect-id="${esc(inst.id)}" aria-label="${esc(inspectLabel)}" title="${esc(inspectLabel)}">${icon}</button></div>`;
	}).join('');
	host.querySelectorAll('[data-inst-id]').forEach(btn => {
		btn.addEventListener('click', () => {
			const id = btn.dataset.instId;
			if (!id || id === selectedId()) return;
			if (SG.selectInstance) SG.selectInstance(id);
		});
	});
	host.querySelectorAll('[data-inspect-id]').forEach(btn => {
		btn.addEventListener('click', (e) => {
			e.stopPropagation();
			if (typeof SG.openInspector === 'function') SG.openInspector(btn.dataset.inspectId);
		});
	});
}

async function load() {
	try {
		let state = null;
		if (typeof SG.loadState === 'function') state = await SG.loadState(false);
		else if (SG.api && typeof SG.api.getState === 'function') state = await SG.api.getState();
		else return;
		instances = (state && state.instances) || [];
		render();
	} catch (e) {
		const host = document.getElementById('sidebarInstList');
		if (host) host.innerHTML = '<div class="pg-empty">' + esc(t('sidebar.loadFailed')) + '</div>';
	}
}

function setInstances(list) {
	instances = Array.isArray(list) ? list.slice() : [];
	render();
}

function onListKeydown(e) {
	if (!e || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
	const host = e.currentTarget;
	const btns = [...host.querySelectorAll('[data-inst-id]')];
	if (!btns.length) return;
	e.preventDefault();
	const cur = btns.indexOf(document.activeElement);
	let next;
	if (e.key === 'Home') next = 0;
	else if (e.key === 'End') next = btns.length - 1;
	else if (cur < 0) next = e.key === 'ArrowDown' ? 0 : btns.length - 1;
	else next = e.key === 'ArrowDown' ? (cur + 1) % btns.length : (cur - 1 + btns.length) % btns.length;
	host.setAttribute('aria-activedescendant', btns[next].id || '');
	if (typeof btns[next].focus === 'function') btns[next].focus();
}

function wire() {
	const search = document.getElementById('sidebarInstSearch');
	if (search) search.addEventListener('input', () => {
		query = search.value.trim().toLowerCase();
		render();
	});
	const seg = document.getElementById('sidebarInstSeg');
	if (seg) seg.addEventListener('click', e => {
		const btn = e.target.closest('[data-inst-loader]');
		if (!btn) return;
		seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
		loaderFilter = btn.dataset.instLoader || 'all';
		render();
	});
	const listHost = document.getElementById('sidebarInstList');
	if (listHost) listHost.addEventListener('keydown', onListKeydown);
	document.getElementById('btnSidebarAdd')?.addEventListener('click', () => {
		if (SG.openNewInstance) SG.openNewInstance();
	});

	const app = document.getElementById('appShell');
	const applyCollapsed = collapsed => {
		if (!app) return;
		app.classList.toggle('nav-collapsed', collapsed);
	};
	try { applyCollapsed(localStorage.getItem('pineglow.sidebarCollapsed') === '1'); } catch (e) {}
	function toggleCollapse() {
		if (!app) return false;
		const next = !app.classList.contains('nav-collapsed');
		applyCollapsed(next);
		try { localStorage.setItem('pineglow.sidebarCollapsed', next ? '1' : '0'); } catch (e) {}
		return next;
	}
	let soundOn = false;
	function toggleSound() {
		soundOn = !soundOn;
		return soundOn;
	}
	function openRecovery() {
		if (typeof SG.openRecoveryForSelected === 'function') SG.openRecoveryForSelected();
		else if (SG.goTo) SG.goTo('installations');
	}
	async function openFolder() {
		const id = selectedId();
		if (!id || !SG.api || typeof SG.api.openInstanceDirectory !== 'function') return;
		try { await SG.api.openInstanceDirectory(id); }
		catch (e) { if (SG.toast) SG.toast(t('sidebar.openFolderFailed')); }
	}

	/* L-01：顶栏右侧动作收敛为单个菜单按钮；菜单 DOM 仅在打开时动态创建（N1 冷启 DOM 不增反降）。 */
	let trigger = null, menuEl = null, menuItems = [], menuIndex = 0;
	let docClickHandler = null;
	const ACTIONS = [
		{ id: 'palette', icon: 'search', label: () => t('shell.quick'), kbd: 'Ctrl K', run: () => { if (typeof SG.openPalette === 'function') SG.openPalette(); } },
		{ id: 'collapse', icon: 'panel-left', label: () => t(app && app.classList.contains('nav-collapsed') ? 'shell.expandSidebar' : 'shell.collapseSidebar'), run: toggleCollapse },
		{ id: 'sound', icon: 'bell', label: () => t(soundOn ? 'shell.soundOn' : 'shell.soundOff'), run: toggleSound },
		{ id: 'recover', icon: 'archive', label: () => t('shell.recoverArea'), run: openRecovery },
		{ id: 'folder', icon: 'folder', label: () => t('shell.openDir'), run: openFolder },
	];

	function focusItem(index) {
		if (!menuItems.length) return;
		menuIndex = (index + menuItems.length) % menuItems.length;
		const item = menuItems[menuIndex];
		if (item && typeof item.focus === 'function') item.focus();
	}

	function placeMenu() {
		if (!menuEl || !menuEl.style || !trigger || typeof trigger.getBoundingClientRect !== 'function') return;
		const rect = trigger.getBoundingClientRect();
		if (!rect || !rect.width) return;
		menuEl.style.top = Math.round(rect.bottom + 8) + 'px';
		const vw = (typeof window !== 'undefined' && window.innerWidth) || 0;
		if (vw) menuEl.style.right = Math.max(8, Math.round(vw - rect.right)) + 'px';
	}

	function closeMenu(restoreFocus) {
		if (!menuEl) return false;
		menuEl.removeEventListener('keydown', onMenuKeydown);
		menuEl.removeEventListener('click', onMenuClick);
		if (docClickHandler) {
			document.removeEventListener('click', docClickHandler, true);
			docClickHandler = null;
		}
		menuEl.remove();
		menuEl = null;
		menuItems = [];
		menuIndex = 0;
		if (trigger) trigger.setAttribute('aria-expanded', 'false');
		if (restoreFocus && trigger && typeof trigger.focus === 'function') trigger.focus();
		return true;
	}

	function activate(id) {
		const action = ACTIONS.find(a => a.id === id);
		if (!action) return false;
		closeMenu(true);
		try { action.run(); } catch (e) { if (SG.toast) SG.toast(t('sidebar.openFolderFailed')); }
		return true;
	}

	function onMenuClick(e) {
		const item = e && e.target && e.target.closest ? e.target.closest('[data-topbar-action]') : null;
		if (!item) return;
		const action = item.getAttribute('data-topbar-action');
		if (action && action !== 'folder') activate(action);
		else if (action === 'folder') {
			closeMenu(true);
			Promise.resolve(openFolder()).catch(() => {});
		}
	}

	function onMenuKeydown(e) {
		const key = e && e.key;
		if (key === 'Escape') { if (e.preventDefault) e.preventDefault(); if (e.stopPropagation) e.stopPropagation(); closeMenu(true); return; }
		if (key === 'Tab') { closeMenu(false); return; }
		if (key === 'ArrowDown') { if (e.preventDefault) e.preventDefault(); focusItem(menuIndex + 1); }
		else if (key === 'ArrowUp') { if (e.preventDefault) e.preventDefault(); focusItem(menuIndex - 1); }
		else if (key === 'Home') { if (e.preventDefault) e.preventDefault(); focusItem(0); }
		else if (key === 'End') { if (e.preventDefault) e.preventDefault(); focusItem(menuItems.length - 1); }
	}

	function openMenu(index = 0) {
		if (!trigger) return false;
		if (menuEl) return true;
		menuEl = document.createElement('div');
		menuEl.id = 'topbarMenu';
		menuEl.className = 'pg-top-menu';
		menuEl.setAttribute('role', 'menu');
		menuEl.setAttribute('aria-label', t('shell.topMenu'));
		menuEl.innerHTML = ACTIONS.map(a => `<button type="button" class="pg-top-menu-item" role="menuitem" tabindex="-1" id="topbarMenu-${a.id}" data-topbar-action="${a.id}">${SG.icons && SG.icons.svg ? SG.icons.svg(a.icon, { size: 14 }) : ''}<span>${esc(a.label())}</span>${a.kbd ? `<kbd class="kbd">${esc(a.kbd)}</kbd>` : ''}</button>`).join('');
		document.body.appendChild(menuEl);
		menuItems = Array.from(menuEl.querySelectorAll('[data-topbar-action]'));
		menuItems.forEach(item => item.addEventListener('click', onMenuClick));
		menuEl.addEventListener('keydown', onMenuKeydown);
		trigger.setAttribute('aria-expanded', 'true');
		trigger.setAttribute('aria-controls', 'topbarMenu');
		placeMenu();
		focusItem(index);
		docClickHandler = e => {
			if (!menuEl) return;
			const target = e && e.target;
			if (target === trigger || (menuEl.contains && target && menuEl.contains(target))) return;
			closeMenu(false);
		};
		document.addEventListener('click', docClickHandler, true);
		return true;
	}

	function onTriggerClick() {
		if (menuEl) closeMenu(true);
		else openMenu(0);
	}
	function onTriggerKeydown(e) {
		if (e && e.key === 'ArrowDown') {
			if (e.preventDefault) e.preventDefault();
			if (menuEl) focusItem(menuIndex + 1);
			else openMenu(0);
		} else if (e && e.key === 'Escape' && menuEl) {
			closeMenu(true);
		}
	}
	function initTopbarMenu(el) {
		if (trigger === el) return;
		if (trigger) {
			trigger.removeEventListener('click', onTriggerClick);
			trigger.removeEventListener('keydown', onTriggerKeydown);
		}
		trigger = el || null;
		if (!trigger) return;
		trigger.setAttribute('aria-haspopup', 'menu');
		trigger.setAttribute('aria-controls', 'topbarMenu');
		trigger.setAttribute('aria-expanded', menuEl ? 'true' : 'false');
		trigger.addEventListener('click', onTriggerClick);
		trigger.addEventListener('keydown', onTriggerKeydown);
	}

	SG.topbarMenu = {
		init: initTopbarMenu,
		open: openMenu,
		close: closeMenu,
		toggle: onTriggerClick,
		isOpen: () => !!menuEl,
		actions: () => ACTIONS.map(a => a.id),
		isSoundOn: () => soundOn,
		isCollapsed: () => !!(app && app.classList.contains('nav-collapsed')),
	};
	initTopbarMenu(document.getElementById('btnTopbarMenu'));
}

SG.sidebarInstances = { render, load, setInstances, wire };

if (document.readyState === 'loading') {
	document.addEventListener('DOMContentLoaded', () => { wire(); load(); });
} else {
	wire();
	load();
}
})();
