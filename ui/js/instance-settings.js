/* ================================================================
   松光启动器 · 单个游戏配置的设置抽屉
   ================================================================
 * 为什么要独立成模块：launcher.js 已经承载首页/实例/启动，这个设置页还要被
 * 启动前检查直接打开（按问题码定位到目录/内存/Java），放在 launcher 里会让
 * 两个调用点都依赖同一大段 DOM 字符串。这里用与 settings.js 相同的 IIFE +
 * __wire 注入模式，launcher 只负责把基础设施接进来。
 *
 * 写入面与后端 /api/instances/{id}/settings 一一对应：
 *   名称 / 游戏目录 / Java / 内存 / 窗口 / 退出后自动备份 / 备注 / JVM 与游戏参数。
 * 空字符串与 0 表示“跟随全局”，不是“删除”。
 */
(function (root) {
'use strict';
if (!root || !root.SG) return;
const SG = root.SG;

const NOOP = () => {};
const NOOP_LIST = async () => [];
const DEFAULT_DEPS = Object.freeze({
	openModal: () => null,
	closeModal: NOOP,
	toast: NOOP,
	loadState: NOOP_LIST,
	getState: () => null,
	uiIcon: () => '',
	afterSave: NOOP,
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
	return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** 启动前检查的 issue code → 设置抽屉里要聚焦的分区。 */
function sectionForPrelaunchCode(code) {
	const value = String(code || '');
	if (value === 'gamedir.missing' || value === 'disk.low-space') return 'directory';
	if (value === 'memory.near-limit') return 'runtime';
	if (value === 'java.missing' || value === 'java.resolve-failed') return 'runtime';
	return 'basic';
}

function javaLabel(j) {
	const major = j && j.versionMajor ? 'Java ' + j.versionMajor : 'Java';
	const text = j && j.versionText ? ' · ' + j.versionText : '';
	return major + text + ' · ' + ((j && j.path) || '');
}

function javaOptions(instance) {
	const java = (D.getState() && D.getState().java) || [];
	const global = (D.getState() && D.getState().config && D.getState().config.javaPath) || '';
	const rows = [`<option value="">${esc(t('iset.javaFollowGlobal', { path: global || t('iset.javaAuto') }))}</option>`];
	java.forEach(j => {
		rows.push(`<option value="${esc(j.path)}"${instance.javaPath === j.path ? ' selected' : ''}>${esc(javaLabel(j))}</option>`);
	});
	if (instance.javaPath && !java.some(j => j.path === instance.javaPath)) {
		rows.push(`<option value="${esc(instance.javaPath)}" selected>${esc(instance.javaPath)}</option>`);
	}
	return rows.join('');
}

/** T-28：把宿主对话框选中的 Java 注入下拉框并选中；不在扫描列表里就新增一个选项。 */
function applyPickedJava(host, instance, java) {
	const select = host.querySelector('#isetJava');
	if (!select || !java || !java.path) return;
	let option = null;
	const options = select.options || [];
	for (const o of options) {
		if (o.value === java.path) { option = o; break; }
	}
	if (!option) {
		option = document.createElement('option');
		option.value = java.path;
		if (typeof select.appendChild === 'function') select.appendChild(option);
		else if (select.options) select.options.push(option);
	}
	option.textContent = javaLabel(java);
	select.value = java.path;
	instance.javaPath = java.path;
}

function sectionHtml(key, titleKey, inner, focus) {
	return `<section class="iset-section${focus === key ? ' is-focus' : ''}" data-iset-section="${key}">
		<h3 class="iset-section-title">${esc(t(titleKey))}</h3>
		<div class="iset-section-body">${inner}</div>
	</section>`;
}

function renderForm(instance, focus) {
	const globalDir = (D.getState() && D.getState().config && D.getState().config.gameDirectory) || '';
	const autoMem = !!instance.useAutoMemory;
	const mem = Number(instance.maxMemoryMb) || 4096;
	const globalMem = (D.getState() && D.getState().config && D.getState().config.maxMemoryMb) || 4096;
	const java = javaOptions(instance);
	const basic = `
		<label class="iset-field"><span>${esc(t('iset.name'))}</span>
			<input class="modal-input" id="isetName" maxlength="80" value="${esc(instance.name)}"></label>
		<div class="iset-readonly"><span>${esc(t('iset.version'))}</span><b>${esc(instance.version || '—')} · ${esc(instance.loader || 'Vanilla')}</b></div>
		<p class="iset-hint">${esc(t('iset.basicHint'))}</p>`;
	const runtime = `
		<div class="iset-field iset-inline"><span>${esc(t('iset.autoMemory'))}</span>
			<button class="toggle ${autoMem ? 'on' : ''}" id="isetAutoMem" role="switch" aria-checked="${autoMem}"></button></div>
		<label class="iset-field"><span>${esc(t('iset.memory'))} <b id="isetMemValue">${(mem / 1024).toFixed(1)} GB</b></span>
			<input type="range" id="isetMemory" min="2048" max="16384" step="512" value="${Math.max(2048, Math.min(16384, mem))}"${autoMem ? ' disabled' : ''}></label>
		<label class="iset-field"><span>${esc(t('iset.java'))}</span>
			<select class="modal-select" id="isetJava">${java}</select></label>
		<div class="iset-inline-actions">
			<button class="modal-btn ghost" id="isetJavaBrowseFile" type="button">${D.uiIcon('folder')}${esc(t('iset.javaBrowseFile'))}</button>
			<button class="modal-btn ghost" id="isetJavaBrowseDir" type="button">${D.uiIcon('folder')}${esc(t('iset.javaBrowseDir'))}</button>
		</div>
		<div class="iset-grid">
			<label class="iset-field"><span>${esc(t('iset.width'))}</span><input class="modal-input" id="isetWidth" type="number" min="320" max="7680" value="${Number(instance.windowWidth) || 1280}"></label>
			<label class="iset-field"><span>${esc(t('iset.height'))}</span><input class="modal-input" id="isetHeight" type="number" min="240" max="4320" value="${Number(instance.windowHeight) || 720}"></label>
		</div>
		<p class="iset-hint">${esc(t('iset.memoryHint', { global: (globalMem / 1024).toFixed(1) }))}</p>`;
	const directory = `
		<label class="iset-field"><span>${esc(t('iset.gameDir'))}</span>
			<input class="modal-input" id="isetGameDir" value="${esc(instance.gameDir || '')}" placeholder="${esc(globalDir || t('iset.gameDirPlaceholder'))}"></label>
		<div class="iset-inline-actions">
			<button class="modal-btn ghost" id="isetUseGlobalDir" type="button">${esc(t('iset.followGlobalDir'))}</button>
			<button class="modal-btn ghost" id="isetOpenDir" type="button">${D.uiIcon('folder')}${esc(t('iset.openDir'))}</button>
		</div>
		<p class="iset-hint">${esc(t('iset.gameDirHint'))}</p>`;
	const backup = `
		<div class="iset-field iset-inline"><span>${esc(t('iset.autoBackup'))}</span>
			<button class="toggle ${instance.autoBackupOnExit ? 'on' : ''}" id="isetAutoBackup" role="switch" aria-checked="${!!instance.autoBackupOnExit}"></button></div>
		<p class="iset-hint">${esc(t('iset.autoBackupHint'))}</p>`;
	const advanced = `
		<label class="iset-field"><span>${esc(t('iset.notes'))}</span>
			<textarea class="modal-textarea" id="isetNotes" rows="2" maxlength="2000">${esc(instance.notes || '')}</textarea></label>
		<label class="iset-field"><span>${esc(t('iset.jvmArgs'))}</span>
			<input class="modal-input" id="isetJvmArgs" value="${esc(instance.customJvmArgs || '')}" placeholder="-XX:+UseG1GC"></label>
		<label class="iset-field"><span>${esc(t('iset.gameArgs'))}</span>
			<input class="modal-input" id="isetGameArgs" value="${esc(instance.customGameArgs || '')}"></label>`;
	return `
		<div class="iset-head">
			<div><div class="modal-title">${esc(t('iset.title', { name: instance.name }))}</div>
			<div class="page-sub">${esc(t('iset.subtitle'))}</div></div>
			<button class="ui-button drawer-close" id="isetClose" type="button" aria-label="${esc(t('common.close'))}">${D.uiIcon('close')}</button>
		</div>
		<div class="iset-body">
			${sectionHtml('basic', 'iset.sectionBasic', basic, focus)}
			${sectionHtml('runtime', 'iset.sectionRuntime', runtime, focus)}
			${sectionHtml('directory', 'iset.sectionDirectory', directory, focus)}
			${sectionHtml('backup', 'iset.sectionBackup', backup, focus)}
			${sectionHtml('advanced', 'iset.sectionAdvanced', advanced, focus)}
		</div>
		<div class="iset-footer">
			<button class="modal-btn ghost" id="isetCancel" type="button">${esc(t('common.cancel'))}</button>
			<button class="modal-btn primary" id="isetSave" type="button">${esc(t('common.save'))}</button>
		</div>`;
}

function readPatch(host) {
	const value = id => (host.querySelector('#' + id)?.value ?? '').trim();
	const autoMem = host.querySelector('#isetAutoMem')?.classList.contains('on') || false;
	const autoBackup = host.querySelector('#isetAutoBackup')?.classList.contains('on') || false;
	const memory = Math.max(2048, Math.min(16384, Number(value('isetMemory')) || 4096));
	return {
		name: value('isetName'),
		gameDirectory: value('isetGameDir'),
		javaPath: value('isetJava'),
		maxMemoryMb: memory,
		useAutoMemory: autoMem,
		windowWidth: Number(value('isetWidth')) || 1280,
		windowHeight: Number(value('isetHeight')) || 720,
		autoBackupOnExit: autoBackup,
		notes: value('isetNotes'),
		customJvmArgs: value('isetJvmArgs'),
		customGameArgs: value('isetGameArgs'),
	};
}

async function save(host, instance, busy) {
	if (busy.value) return;
	const patch = readPatch(host);
	if (!patch.name) { D.toast(t('iset.nameRequired')); return; }
	busy.value = true;
	const btn = host.querySelector('#isetSave');
	if (btn) btn.disabled = true;
	try {
		const res = await SG.api.updateInstanceSettings(instance.id, patch);
		// T-52：保存失败（如后端 javaPath 校验拒绝）必须明确报错，不得误报成功。
		if (!res || res.ok === false) {
			throw new Error((res && (res.message || res.error)) || '');
		}
		await D.loadState(true);
		D.toast(t('iset.saved'));
		D.closeModal();
		D.afterSave();
		instance.name = patch.name;
		instance.gameDir = patch.gameDirectory;
		instance.javaPath = patch.javaPath;
		instance.maxMemoryMb = patch.maxMemoryMb;
		instance.useAutoMemory = patch.useAutoMemory;
		instance.windowWidth = patch.windowWidth;
		instance.windowHeight = patch.windowHeight;
		instance.autoBackupOnExit = patch.autoBackupOnExit;
		instance.notes = patch.notes;
		instance.customJvmArgs = patch.customJvmArgs;
		instance.customGameArgs = patch.customGameArgs;
		void res;
	} catch (e) {
		// 优先展示后端给的具体原因（err.payload.error/message），网络层拼的
		// "HTTP xxx (/api/...)" 只作兜底，避免把路径噪声端给用户。
		const reason = (e && e.payload && (e.payload.error || e.payload.message))
			|| (e && e.message) || '';
		D.toast(reason ? t('iset.saveFailed') + reason : t('iset.saveFailed'));
	} finally {
		busy.value = false;
		if (btn && btn.isConnected) btn.disabled = false;
	}
}

function open(instanceOrId, focusOrOptions) {
	const state = D.getState() || {};
	const instance = typeof instanceOrId === 'string'
		? (state.instances || []).find(i => i.id === instanceOrId)
		: instanceOrId;
	if (!instance) { D.toast(t('iset.notFound')); return null; }
	const options = focusOrOptions || {};
	const focus = typeof focusOrOptions === 'string'
		? focusOrOptions
		: sectionForPrelaunchCode(options.code || '') || options.focus || 'basic';
	const host = D.openModal(renderForm(instance, focus));
	if (!host) return null;
	host.dataset.drawer = 'true';
	const busy = { value: false };
	const close = () => D.closeModal();
	host.querySelector('#isetClose').onclick = close;
	host.querySelector('#isetCancel').onclick = close;
	host.querySelector('#isetSave').onclick = () => save(host, instance, busy);
	host.querySelector('#isetAutoMem').onclick = () => {
		const toggle = host.querySelector('#isetAutoMem');
		const on = !toggle.classList.contains('on');
		toggle.classList.toggle('on', on);
		toggle.setAttribute('aria-checked', String(on));
		host.querySelector('#isetMemory').disabled = on;
	};
	host.querySelector('#isetAutoBackup').onclick = () => {
		const toggle = host.querySelector('#isetAutoBackup');
		const on = !toggle.classList.contains('on');
		toggle.classList.toggle('on', on);
		toggle.setAttribute('aria-checked', String(on));
	};
	const slider = host.querySelector('#isetMemory');
	const out = host.querySelector('#isetMemValue');
	if (slider && out) slider.addEventListener('input', () => { out.textContent = (Number(slider.value) / 1024).toFixed(1) + ' GB'; });
	// T-28：宿主原生对话框手选 Java。成功后注入下拉框并选中；取消静默；失败弹后端给出的具体原因。
	const pickBusy = { value: false };
	async function pickJava(mode) {
		if (pickBusy.value) return;
		pickBusy.value = true;
		try {
			const res = await SG.api.pickInstanceJava(instance.id, mode);
			if (res && res.ok && res.java) {
				applyPickedJava(host, instance, res.java);
				D.toast(t('iset.javaPicked', { major: res.java.versionMajor || '' }));
			} else if (!(res && res.cancelled)) {
				D.toast((res && res.message) || t('iset.javaPickFailed'));
			}
		} catch (e) {
			D.toast(t('iset.javaPickFailed') + (e.message || ''));
		} finally {
			pickBusy.value = false;
		}
	}
	const browseFile = host.querySelector('#isetJavaBrowseFile');
	const browseDir = host.querySelector('#isetJavaBrowseDir');
	if (browseFile) browseFile.onclick = () => pickJava('file');
	if (browseDir) browseDir.onclick = () => pickJava('folder');
	host.querySelector('#isetUseGlobalDir').onclick = () => {
		const input = host.querySelector('#isetGameDir');
		if (input) input.value = '';
	};
	host.querySelector('#isetOpenDir').onclick = async () => {
		try {
			const res = await SG.api.openInstanceDirectory(instance.id);
			if (!res.ok) D.toast(res.message || t('iset.openDirFailed'));
		} catch (e) { D.toast(t('iset.openDirFailed') + (e.message || '')); }
	};
	const target = host.querySelector(`[data-iset-section="${focus}"]`);
	if (target) {
		setTimeout(() => {
			try { target.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ }
			const first = target.querySelector('input,select,button,textarea');
			if (first) { try { first.focus(); } catch (e) { /* ignore */ } }
		}, 30);
	}
	return host;
}

SG.instanceSettings = {
	open,
	sectionForPrelaunchCode,
	__wire: wire,
	core: { sectionForPrelaunchCode, javaLabel, applyPickedJava },
};

if (typeof module === 'object' && module.exports) module.exports = SG.instanceSettings.core;
})(typeof window === 'undefined' ? null : window);
