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
	const menu = document.getElementById('btnMenu');
	if (menu && app) {
		const apply = collapsed => {
			app.classList.toggle('nav-collapsed', collapsed);
			menu.setAttribute('aria-expanded', String(!collapsed));
			menu.textContent = '☰';
		};
		try { apply(localStorage.getItem('pineglow.sidebarCollapsed') === '1'); } catch (e) {}
		menu.addEventListener('click', () => {
			const next = !app.classList.contains('nav-collapsed');
			apply(next);
			try { localStorage.setItem('pineglow.sidebarCollapsed', next ? '1' : '0'); } catch (e) {}
		});
	}

	const sound = document.getElementById('btnSound');
	if (sound) sound.addEventListener('click', () => {
		const on = sound.getAttribute('aria-pressed') !== 'true';
		sound.setAttribute('aria-pressed', String(on));
		const label = t(on ? 'shell.soundOn' : 'shell.soundOff');
		sound.setAttribute('aria-label', label);
		sound.setAttribute('title', label);
	});

	document.getElementById('btnRecoverArea')?.addEventListener('click', () => {
		if (typeof SG.openRecoveryForSelected === 'function') SG.openRecoveryForSelected();
		else if (SG.goTo) SG.goTo('installations');
	});
	document.getElementById('btnOpenFolder')?.addEventListener('click', async () => {
		const id = selectedId();
		if (!id || !SG.api || typeof SG.api.openInstanceDirectory !== 'function') return;
		try { await SG.api.openInstanceDirectory(id); }
		catch (e) { if (SG.toast) SG.toast(t('sidebar.openFolderFailed')); }
	});
}

SG.sidebarInstances = { render, load, setInstances };

if (document.readyState === 'loading') {
	document.addEventListener('DOMContentLoaded', () => { wire(); load(); });
} else {
	wire();
	load();
}
})();
