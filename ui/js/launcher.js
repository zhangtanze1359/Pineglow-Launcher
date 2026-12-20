/* ================================================================
   松光启动器 · Figma 1:1 复刻 · 视图控制器
   对接 SG.api（js/api.js）真实数据；native shell 桥接保留 C# 消息契约
   ================================================================ */
(function () {
'use strict';

/* ---------------- native shell 桥接 ---------------- */
const NATIVE_SHELL = !!(window.chrome && window.chrome.webview) || typeof window.invokeCSharpAction === 'function';
function sendNative(msg) {
	try {
		const payload = JSON.stringify(msg);
		if (window.chrome && window.chrome.webview) window.chrome.webview.postMessage(payload);
		else if (typeof window.invokeCSharpAction === 'function') window.invokeCSharpAction(payload);
	} catch (err) { console.warn('[shell] native message failed:', err); }
}

/* ---------------- toast ---------------- */
let toastTimer;
function toast(msg, durationMs, onClick) {
	const el = document.getElementById('toast');
	if (!el) return;
	el.textContent = msg;
	el.onclick = typeof onClick === 'function' ? onClick : null;
	el.classList.add('show');
	clearTimeout(toastTimer);
	const ms = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 2200;
	toastTimer = setTimeout(() => el.classList.remove('show'), ms);
	if (window.SG && SG.island && typeof SG.island.notify === 'function' && SG.island.isEnabled()) {
		SG.island.notify({
			kind: 'notice',
			title: msg,
			detail: msg,
			ttlMs: ms,
			onAction: typeof onClick === 'function' ? onClick : undefined,
		});
	}
}
window.SG = window.SG || {};
SG.toast = toast;

/* ---------------- 工具 ---------------- */
const t = (k, vars) => (window.SG && SG.t ? SG.t(k, vars) : k);
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
const LOADER_COLORS = { Fabric: '#2b6cb0', Forge: '#7a3d1a', NeoForge: '#821ed2', OptiFine: '#b45309', Quilt: '#7c3aed', Vanilla: '#1e832a' };
function loaderColor(l) { return LOADER_COLORS[l] || '#2b3040'; }
function firstLetter(s) { const t = (s || '').trim(); return t ? t[0].toUpperCase() : 'M'; }

/* ================================================================
   全局状态缓存（一次拉取，多页复用）
   ================================================================ */
let STATE = null;      // { config, instances, accounts, java }
let ACCOUNTS = [];     // getAccounts 结果（含 skins/capes）
let selectedInstanceId = null;
let stateLoadFailedLast = null;
let stateLoadPromise = null;
let stateLoadSeq = 0;
let selectionPersistTarget = null;
let selectionPersistBusy = false;

async function loadState(force) {
	if (STATE && !force) return STATE;
	if (stateLoadPromise) return stateLoadPromise;
	const seq = ++stateLoadSeq;
	stateLoadPromise = (async () => {
		try {
			const next = await SG.api.getState();
			if (seq !== stateLoadSeq) return STATE || next;
			STATE = next;
			const brandVersion = document.getElementById('brandVersion');
			if (brandVersion && STATE.config && STATE.config.appVersion) {
				brandVersion.textContent = 'v' + STATE.config.appVersion;
			}
			STATE.__loadFailed = false;
			stateLoadFailedLast = null;
		} catch (e) {
			const err = e && e.message ? e.message : String(e);
			stateLoadFailedLast = err;
			if (STATE) {
				STATE.__loadFailed = true;
				STATE.__loadError = err;
			}
			selectedInstanceId = null;
			throw e;
		}
		const cfgSel = STATE.config && STATE.config.selectedInstanceId;
		const keepSel = selectedInstanceId && STATE.instances.some(i => i.id === selectedInstanceId);
		if (!keepSel) {
			if (cfgSel && STATE.instances.some(i => i.id === cfgSel)) selectedInstanceId = cfgSel;
			else if (STATE.instances.length) selectedInstanceId = STATE.instances[0].id;
			else selectedInstanceId = null;
		}
		syncSidebarInstances();
		return STATE;
	})();
	try {
		return await stateLoadPromise;
	} finally {
		if (seq === stateLoadSeq) stateLoadPromise = null;
	}
}
async function loadAccounts(force) {
	if (ACCOUNTS.length && !force) return ACCOUNTS;
	try {
		const r = await SG.api.getAccounts();
		ACCOUNTS = r.accounts || [];
	} catch (e) { ACCOUNTS = []; }
	return ACCOUNTS;
}

/* 皮肤视觉辅助（steveSvg / skinAvatar / skinThumb / skinFace / faceThumb）
   M1-3 第三步后段：已整体拆至 js/skin-visuals.js（SG.skinVisuals）。
   单独拆一层而不是塞进 skins.js 的理由：faceThumb 同时被设置页（renderAccountCards）
   与侧栏（refreshSidebarAccount）调用，属于跨视图共享的视觉层，不是 skins 私有。
   下列五个薄委托保留旧名字，供本文件的调用点与 SG.__test__ 继续以原入口访问。 */
function steveSvg(scale, palette) { return SG.skinVisuals.steveSvg(scale, palette); }
function skinAvatar(w, url, model) { return SG.skinVisuals.skinAvatar(w, url, model); }
function skinThumb(scale, skin) { return SG.skinVisuals.skinThumb(scale, skin); }
function skinFace(w, url) { return SG.skinVisuals.skinFace(w, url); }
function faceThumb(scale, skin) { return SG.skinVisuals.faceThumb(scale, skin); }

/* 新闻子系统（Phase 3A 状态机、首页新闻区块、新闻页视图、外链二次校验）
   已拆至 js/news.js（SG.news）；launcher 经 SG.news 调用，
   toast/modal/goTo/currentView 在启动时经 SG.news.__wire 单向注入（见文件尾）。 */

/* P1-6 第二阶段：onboarding/home/installations 渲染与通用 UI 纯函数已拆至 js/views-launch.js（SG.viewsRender，三命名空间同文件）。 */
const { refreshHomeStats, isUsablePlayerName, openAccountSwitcherSafe, loaderDisplayName, renderOnboarding, loadLatestRelease, openTakeoverDialog, startOnboardingInstall, renderHome, uiText, uiPlayTime, uiIcon, uiSearch, bindListSearch, instWorkspaceLoadingHtml, instWeekStats, instNewsHtml, instLibraryHtml, renderInstallations, navigationCounts, getOnboardingLatest } = SG.viewsRender;

async function renderSkins() { return SG.skins.render(); }




/* P1-6：通用弹窗/AI 设置/Mod 与整合包管理已拆至独立模块（SG.modalHub/SG.diagnostics/SG.modsPacks），保留同名包装。 */
const { openModal, closeModal, appConfirm, focusModalInitial, registerModalAborter, unregisterModalAborter, isCustomSyncConfirm, _modalAborters } = SG.modalHub;
const { AI_PRESETS, AI_ENDPOINT_ALLOWLIST_FRONTEND, isFrontendEndpointAllowed, getActiveAiProviderInfo, mapAiErrorCodeToI18nKey, openAiManage, openAiEditor, aiActiveProvider, makeAiProviderId, addRowRefresh } = SG.diagnostics;
const { openInstallLoaderDialog, openModManager, openPackManager } = SG.modsPacks;
SG.closeModal = closeModal; SG.openModal = openModal;

/* 通用锚定菜单层：实例「⋯」与首页「更多启动选项」共用。 */
let menuAnchor = null;
let menuKeyHandler = null;
let menuResizeHandler = null;

function ensureMenuLayer() {
	let layer = document.getElementById('instMenuLayer');
	if (!layer) {
		layer = document.createElement('div');
		layer.id = 'instMenuLayer';
		layer.className = 'inst-menu-layer';
		layer.hidden = true;
		document.body.appendChild(layer);
	}
	return layer;
}

function closeMenuPanel() {
	const layer = document.getElementById('instMenuLayer');
	if (!layer || layer.hidden) return false;
	layer.hidden = true;
	layer.innerHTML = '';
	if (layer.dataset) {
		delete layer.dataset.menuOpen;
		delete layer.dataset.menuKind;
		delete layer.dataset.menuInst;
	}
	if (menuKeyHandler) { document.removeEventListener('keydown', menuKeyHandler, true); menuKeyHandler = null; }
	if (menuResizeHandler && typeof window.removeEventListener === 'function') { window.removeEventListener('resize', menuResizeHandler); }
	menuResizeHandler = null;
	const back = menuAnchor;
	menuAnchor = null;
	if (back && back.setAttribute) back.setAttribute('aria-expanded', 'false');
	if (back && typeof document.contains === 'function' && document.contains(back) && typeof back.focus === 'function') {
		try { back.focus(); } catch { }
	}
	return true;
}

function positionMenuPanel(panel, anchor) {
	if (!anchor) {
		panel.classList.add('centered');
		return;
	}
	const rect = anchor && typeof anchor.getBoundingClientRect === 'function' ? anchor.getBoundingClientRect() : null;
	if (!rect || !Number.isFinite(window.innerWidth) || !Number.isFinite(window.innerHeight)) {
		panel.classList.add('centered');
		return;
	}
	panel.classList.remove('centered');
	const pw = panel.offsetWidth || 248;
	const ph = panel.offsetHeight || 320;
	const gap = 6;
	const left = Math.min(window.innerWidth - pw - 10, Math.max(10, rect.right - pw));
	let top = rect.bottom + gap;
	if (top + ph > window.innerHeight - 10) top = Math.max(10, rect.top - ph - gap);
	panel.style.left = left + 'px';
	panel.style.top = top + 'px';
}

function openMenuPanel(anchor, html, bind, meta) {
	closeMenuPanel();
	const layer = ensureMenuLayer();
	const kind = (meta && meta.kind) || 'menu';
	const instId = (meta && meta.instanceId) || '';
	layer.hidden = false;
	if (layer.dataset) {
		layer.dataset.menuOpen = 'true';
		layer.dataset.menuKind = kind;
		if (instId) layer.dataset.menuInst = instId;
		else delete layer.dataset.menuInst;
	}
	layer.innerHTML = `<div class="inst-menu-panel" role="menu" data-menu-kind="${esc(kind)}"${instId ? ` data-menu-inst="${esc(instId)}"` : ''}>${html}</div>`;
	const panel = layer.firstElementChild || (layer.children && layer.children[0]);
	menuAnchor = anchor || null;
	if (anchor && anchor.setAttribute) anchor.setAttribute('aria-expanded', 'true');
	bind(panel);
	positionMenuPanel(panel, anchor);
	layer.onclick = e => { if (e.target === layer) closeMenuPanel(); };
	menuKeyHandler = e => {
		if (e.key === 'Escape') { e.preventDefault(); closeMenuPanel(); return; }
		if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') {
			if (!e.key || e.key.length !== 1 || e.ctrlKey || e.altKey || e.metaKey) return;
			const key = e.key.toLowerCase();
			const hit = [...panel.querySelectorAll('[role="menuitem"][data-menu-key]')].find(x => !x.disabled && (x.dataset.menuKey || '') === key);
			if (hit) { e.preventDefault(); hit.click(); }
			return;
		}
		const items = [...panel.querySelectorAll('[role="menuitem"]:not([disabled])')];
		if (!items.length) return;
		e.preventDefault();
		const at = items.indexOf(document.activeElement);
		const next = e.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
		items[next].focus();
	};
	document.addEventListener('keydown', menuKeyHandler, true);
	menuResizeHandler = () => closeMenuPanel();
	if (typeof window.addEventListener === 'function') window.addEventListener('resize', menuResizeHandler);
	const first = panel.querySelector('[role="menuitem"]');
	if (first && typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { try { first.focus(); } catch { } });
	return panel;
}

function menuHeadHtml(inst) {
	return `<div class="menu-head"><div class="menu-title">${esc(inst.name)}</div><div class="menu-sub">Minecraft ${esc(inst.version || '—')} · ${esc(inst.loader || 'Vanilla')}</div></div>`;
}

/* 导出启动脚本只允许离线账号：脚本会把 --accessToken 写进文件，在线账号等于泄露令牌。
 * 服务端 /export-script 同样拒绝（409 online_account）；这里只负责按钮置灰与原因文案。 */
function exportScriptAvailability(accountMode) {
	const mode = String(accountMode == null ? '' : accountMode).trim().toLowerCase();
	const allowed = mode === '' || mode === 'offline';
	return { allowed, reasonKey: allowed ? '' : 'inst.exportScriptOnline' };
}

/* 实例动作注册表（单一来源）：实例菜单、命令面板、实例速览共用同一份 id/文案/禁用条件/回调。 */
function instanceExportState() { return exportScriptAvailability(STATE && STATE.config ? STATE.config.accountMode : 'offline'); }
function instanceActionDisabled(action) { return action.id === 'export-script' && !instanceExportState().allowed; }
function runInstanceAction(actionId, inst, btn) {
	const action = INSTANCE_ACTIONS.find(a => a.id === actionId);
	if (!action || !inst || instanceActionDisabled(action)) return Promise.resolve(false);
	if (btn && btn.disabled) return Promise.resolve(false);
	return Promise.resolve(action.run(inst, btn)).catch(err => { toast(t('common.unknownError') + (err && err.message ? '：' + err.message : '')); });
}
const INSTANCE_ACTIONS = [
	{ id: 'settings', menuId: 'mSettings', shortcut: 'S', key: 'iset.open', icon: 'settings', run: inst => { closeMenuPanel(); openInstanceSettings(inst.id); } },
	{ id: 'duplicate', menuId: 'mDuplicate', shortcut: 'D', key: 'inst.duplicate', icon: 'git-fork', run: async (inst, btn) => {
		if (btn && btn.disabled) return;
		const dupMsg = t('inst.duplicateConfirm', { name: inst.name, dir: inst.gameDir || t('inst.defaultLabel') });
		if (!(await appConfirm({ title: t('inst.duplicate'), message: dupMsg, confirmLabel: t('common.confirm') }))) return;
		if (btn) btn.disabled = true;
		try {
			const res = await SG.api.duplicateInstance(inst.id);
await loadState(true);
			await refreshInstanceSurfaces();
			closeMenuPanel();
			toast(t('inst.duplicated', { name: (res.instance && res.instance.name) || inst.name }));
		} catch (err) { toast(t('inst.duplicateFailed') + (err.message || t('common.unknownError'))); }
		finally { if (btn && btn.isConnected) btn.disabled = false; }
	} },
	{ id: 'export', menuId: 'mExport', shortcut: 'E', key: 'inst.export', icon: 'upload', run: async (inst, btn) => {
		if (btn && btn.disabled) return;
		if (btn) { btn.disabled = true; btn.textContent = t('inst.exporting'); }
		try {
			const res = await SG.api.exportInstance(inst.id);
			const url = URL.createObjectURL(res.blob);
			const a = document.createElement('a'); a.href = url; a.download = res.fileName || (inst.name + '.mcm');
			document.body.appendChild(a); a.click(); document.body.removeChild(a);
			setTimeout(() => URL.revokeObjectURL(url), 4000);
			closeMenuPanel();
			toast(t('inst.exported', { name: res.fileName || inst.name }));
		} catch (err) { toast(t('inst.exportFailed') + (err.message || t('common.unknownError'))); }
		finally { if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = t('inst.export'); } }
	} },
	{ id: 'export-script', menuId: 'mExportScript', shortcut: 'X', key: 'inst.exportScript', icon: 'file-text', run: async (inst, btn) => {
		if (btn && btn.disabled) return;
		if (btn) btn.disabled = true;
		const label = btn ? btn.textContent : '';
		if (btn) btn.textContent = t('inst.exportScripting');
		try {
			const res = await SG.api.exportScript(inst.id);
			const url = URL.createObjectURL(res.blob);
			const a = document.createElement('a'); a.href = url; a.download = res.fileName || (inst.name + '.bat');
			document.body.appendChild(a); a.click(); document.body.removeChild(a);
			setTimeout(() => URL.revokeObjectURL(url), 4000);
			closeMenuPanel();
			toast(t('inst.exportScriptDone', { name: res.fileName || inst.name }));
		} catch (err) { toast(t('inst.exportScriptFailed') + (err.message || t('common.unknownError')), 8000); }
		finally { if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = label; } }
	} },
	{ id: 'loader', menuId: 'mLoader', shortcut: 'L', key: 'inst.installLoader', icon: 'layers', run: inst => { closeMenuPanel(); openInstallLoaderDialog(inst); } },
	{ id: 'repair', menuId: 'mRepair', shortcut: 'F', key: 'inst.repair', icon: 'play', run: async (inst, btn) => {
		if (btn && btn.disabled) return;
		if (btn) { btn.disabled = true; btn.textContent = t('inst.repairing'); }
		try { await SG.api.repairInstance(inst.id); closeMenuPanel(); toast(t('inst.repairDone')); }
		catch (err) { toast(t('inst.repairFailed') + (err.message || t('common.unknownError'))); }
		finally { if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = t('inst.repair'); } }
	} },
	{ id: 'mods', menuId: 'mMods', shortcut: 'M', key: 'inst.manageMods', icon: 'box', run: inst => { closeMenuPanel(); openModManager(inst); } },
	{ id: 'packs', menuId: 'mPacks', shortcut: 'P', key: 'inst.managePacks', icon: 'layers', run: inst => { closeMenuPanel(); openPackManager(inst); } },
	{ id: 'screenshots', menuId: 'mScreenshots', shortcut: 'C', key: 'ss.menu', icon: 'image', run: inst => { closeMenuPanel(); openScreenshots(inst); } },
	{ id: 'diagnose', menuId: 'mDiagnose', shortcut: 'A', key: 'diag.button', icon: 'alert-circle', run: inst => { closeMenuPanel(); openAiDiagnose(inst); } },
	{ id: 'logs', menuId: 'mLogs', shortcut: 'G', key: 'set.viewLogs', icon: 'file-text', run: inst => { closeMenuPanel(); openLogViewer({ source: 'game', instanceId: inst.id }); } },
	{ id: 'bisect', menuId: 'mBisect', shortcut: 'B', key: 'bisec.button', icon: 'git-fork', run: inst => { closeMenuPanel(); openModBisect(inst); } },
	{ id: 'recovery', menuId: 'mRecovery', shortcut: 'R', key: 'recovery.menu', icon: 'archive', run: inst => { closeMenuPanel(); openRecoveryPanel(inst, true); } },
	{ id: 'close', menuId: 'mCancel', shortcut: 'Esc', key: 'common.close', icon: 'x', end: true, run: () => { closeMenuPanel(); } },
	{ id: 'delete', menuId: 'mDel', key: 'inst.delete', icon: 'trash-2', danger: true, end: true, run: async (inst, btn) => {
		const delBtn = btn || document.getElementById('mDel');
		if (delBtn && delBtn.disabled) return;
		if (delBtn) delBtn.disabled = true;
		try {
			const dir = inst.gameDirectory || inst.gameDir || t('inst.defaultLabel');
			const saves = (typeof inst.savesCount === 'number') ? inst.savesCount : 0;
			let msg = t('inst.deleteConfirm', { name: inst.name, dir, saves: String(saves) });
			if (inst.sharedGameDirectory) msg += t('inst.deleteSharedWarn');
			if (saves > 0) msg += '\n\n' + t('inst.deleteSavesStrongWarn', { saves: String(saves) });
			/* ST-07：应用内确认用同一 #modalHost 时会把速览抽屉顶掉；取消/Esc/遮罩后要恢复抽屉并把焦点放回触发按钮。 */
			const mh = document.getElementById('modalHost');
			const inspectorOpen = !!(mh && mh.dataset && mh.dataset.inspector === 'true' && mh.classList && mh.classList.contains('show'));
			if (isCustomSyncConfirm()) {
				if (!confirm(msg)) return;
			} else if (!(await appConfirm({ title: t('inst.delete'), message: msg, confirmLabel: t('inst.delete'), danger: true }))) {
				if (inspectorOpen) {
					const mh2 = document.getElementById('modalHost');
					const stillOpen = !!(mh2 && mh2.dataset && mh2.dataset.inspector === 'true' && mh2.querySelector && mh2.querySelector('#inspectorTitle'));
					if (!stillOpen) {
						try { openInspector(inst); } catch (e) { /* 恢复抽屉失败时保持页面可用，不吞掉取消语义 */ }
					}
					const trigger = document.getElementById('inspectorDelete');
					if (trigger && typeof trigger.focus === 'function') { try { trigger.focus(); } catch (e) { /* ignore */ } }
				}
				return;
			}
			if (inspectorOpen) closeModal();
			closeMenuPanel();
			await SG.api.deleteInstance(inst.id);
await loadState(true);
			await refreshInstanceSurfaces();
			toast(t('inst.deleted'));
		} catch (err) { toast(t('inst.deleteFailed') + (err.message || t('common.unknownError'))); }
		finally { if (delBtn && delBtn.isConnected) delBtn.disabled = false; }
	} },
];
function instanceMenuItemsHtml(inst) {
	const render = a => {
		const dis = instanceActionDisabled(a);
		const kbd = a.shortcut ? `<span class="kbd">${esc(a.shortcut)}</span>` : '';
		const keyAttr = a.shortcut && a.shortcut.length === 1 ? ` data-menu-key="${esc(a.shortcut.toLowerCase())}"` : '';
		return `<button class="menu-item${a.danger ? ' danger' : ''}" role="menuitem" id="${a.menuId}" data-menu-action="${a.id}"${keyAttr}${dis ? ' disabled aria-disabled="true"' : ''}><span>${esc(t(a.key))}</span>${kbd}</button>` +
			(a.id === 'export-script' && dis ? `<div class="menu-sub">${esc(t(instanceExportState().reasonKey))}</div>` : '');
	};
	const main = INSTANCE_ACTIONS.filter(a => !a.end).map(render).join('');
	const end = INSTANCE_ACTIONS.filter(a => a.end).map(render).join('');
	return `<div class="menu-list">${main}</div><div class="menu-sep"></div><div class="menu-list">${end}</div>`;
}

/* 实例操作菜单（锚定「⋯」，无锚点时居中兜底） */
function openInstanceMenu(inst, anchor) {
	if (!inst) return null;
	return openMenuPanel(anchor, `${menuHeadHtml(inst)}${instanceMenuItemsHtml(inst)}`, () => {
		for (const action of INSTANCE_ACTIONS) {
			if (action.id === 'delete') {
				const delBtn = document.getElementById('mDel');
				document.getElementById('mDel').onclick = async () => {
					if (delBtn.disabled) return;
					await runInstanceAction('delete', inst, delBtn);
				};
			} else if (!instanceActionDisabled(action)) {
				const el = document.getElementById(action.menuId);
				if (el) el.onclick = () => { void runInstanceAction(action.id, inst, el); };
			}
		}
	}, { kind: 'instance', instanceId: inst.id });
}

/* T-93：供自动化/QA 使用的稳定实例菜单测试钩子（按 ID 或当前选中实例打开，绕开气泡/锚点抖动）。 */
function openInstanceMenuById(instanceId, anchor) {
	const id = instanceId || selectedInstanceId;
	const list = (STATE && Array.isArray(STATE.instances)) ? STATE.instances : [];
	const inst = list.find(i => i.id === id) || list[0] || null;
	if (!inst) return null;
	return openInstanceMenu(inst, anchor || null);
}

/* 首页「更多启动选项」：只列真实存在的动作，不伪造离线启动/模拟崩溃。 */
function openLaunchMenu(inst, anchor) {
	if (!inst) { toast(uiText('先选择一个实例', 'Select an instance first')); return null; }
	return openMenuPanel(anchor, `
		${menuHeadHtml(inst)}
		<div class="menu-list">
<button class="menu-item" role="menuitem" id="lmCheck" data-menu-action="prelaunch-check" data-menu-key="c"><span>${esc(uiText('启动前检查', 'Pre-launch check'))}</span><span class="kbd">C</span></button>
<button class="menu-item" role="menuitem" id="lmSettings" data-menu-action="settings" data-menu-key="s"><span>${esc(t('iset.open'))}</span><span class="kbd">S</span></button>
<button class="menu-item" role="menuitem" id="lmLogs" data-menu-action="logs" data-menu-key="l"><span>${esc(t('set.viewLogs'))}</span><span class="kbd">L</span></button>
<button class="menu-item" role="menuitem" id="lmScreenshots" data-menu-action="screenshots" data-menu-key="p"><span>${esc(t('ss.menu'))}</span><span class="kbd">P</span></button>
<button class="menu-item" role="menuitem" id="lmFolder" data-menu-action="open-folder" data-menu-key="o"><span>${esc(uiText('打开游戏目录', 'Open game folder'))}</span><span class="kbd">O</span></button>
		</div>`, () => {
		document.getElementById('lmCheck').onclick = () => { closeMenuPanel(); void runPrelaunchCheckOnly(inst); };
		document.getElementById('lmSettings').onclick = () => { closeMenuPanel(); openInstanceSettings(inst.id); };
		document.getElementById('lmLogs').onclick = () => {
			closeMenuPanel();
			openLogViewer({ source: 'game', instanceId: inst.id });
		};
		document.getElementById('lmScreenshots').onclick = () => {
			closeMenuPanel();
			openScreenshots(inst);
		};
		document.getElementById('lmFolder').onclick = async () => {
			try {
				const res = await SG.api.openInstanceDirectory(inst.id);
				if (!res || res.ok) closeMenuPanel();
				else toast(res.message || t('inst.openFolderFailed'));
			} catch (err) { toast(t('inst.openFolderFailed') + (err.message || '')); }
		};
	}, { kind: 'launch', instanceId: inst.id });
}

/* 只跑启动前检查并展示结果，不启动游戏。 */
async function runPrelaunchCheckOnly(inst) {
	toast(t('launch.checking'));
	let check = null;
	try { check = await SG.api.prelaunchCheck(inst.id); } catch { check = null; }
	if (!check || typeof check.ok !== 'boolean') {
		openModal(`<div class="modal-title">${esc(t('launch.checkIncompleteTitle'))}</div>
			<p>${esc(t('launch.checkIncompleteDesc'))}</p>
			<div class="modal-actions">
				<button class="modal-btn" id="pcClose">${esc(t('common.close'))}</button>
				<button class="modal-btn primary" id="pcRetry">${esc(t('dl.retry'))}</button>
			</div>`);
		document.getElementById('pcClose').onclick = closeModal;
		document.getElementById('pcRetry').onclick = () => { closeModal(); void runPrelaunchCheckOnly(inst); };
		return;
	}
	const issues = normPrelaunchIssues(check);
	if (!check.ok) {
		const errs = issues.filter(x => x.severity === 'error')
			.map(x => `<div class="check-line err">⚠ ${esc(x.message)}</div>`).join('');
		openModal(`<div class="modal-title">${esc(t('launch.checkTitle'))}</div>
			<div class="prelaunch-issues">${errs}</div>
			<div class="modal-actions"><button class="modal-btn" id="pcClose">${esc(t('common.close'))}</button></div>`);
		document.getElementById('pcClose').onclick = closeModal;
		toast(t('launch.checkFailed'));
		return;
	}
	const warns = issues.filter(x => x.severity === 'warning');
	if (warns.length) {
		const firstWarn = warns.find(x => x.action);
		openModal(`<div class="modal-title">${esc(t('launch.checkWarnTitle'))}</div>
			<div class="prelaunch-issues">${warns.map(x => `<div class="check-line warn">⚠ ${esc(x.message)}</div>`).join('')}</div>
			<div class="modal-actions">
				${firstWarn ? `<button class="modal-btn" id="pcFix">${esc(prelaunchFixButtonLabel(firstWarn))}</button>` : ''}
				<button class="modal-btn primary" id="pcClose">${esc(t('common.close'))}</button>
			</div>`);
		document.getElementById('pcClose').onclick = closeModal;
		const warnFix = document.getElementById('pcFix');
		if (warnFix && firstWarn) {
			warnFix.onclick = () => { closeModal(); runPrelaunchAction(firstWarn.action, inst.id, firstWarn.code); };
		}
		return;
	}
	toast(uiText('启动前检查通过', 'Pre-launch check passed'));
}

const { openRecoveryForSelected, openRecoveryPanel, drawBisectPending, openModBisect, drawBisect, renderMarkdown, openDiagnoseHistory, downloadDiagnoseReport, openAiDiagnose, renderConfirmPanel } = SG.diagnostics;
SG.openRecoveryForSelected = openRecoveryForSelected;

/* ================================================================
   Content 内容中心
   ================================================================ */
/* ================================================================
   Content 资源库
   ================================================================
   M1-3 第三步收尾：本视图已整体拆至 js/content.js（SG.content）。
   与前面几个视图的关键区别：contentPageGen / contentDebTimer 的**唯一写者**是
   本文件的 goTo（导航核心：进入时分配 gen、切走时置 -1 并清定时器）。
   因此这两个状态**留在本文件**，content.js 通过 SG.content.__wire 注入的
   pageGen() 读取、setDebounce() 挂定时器；本文件不反向依赖视图模块的内部变量。
   下列薄委托保留旧名字，供 VIEWS 路由表、goTo 回访路径与 SG.__test__ 继续使用。 */

/* 关键：v4 引入 contentPageGen 区分"页面进入"与"页内请求"。
   每次 goTo 进入 content 分配一个新的 pageGen（=当时的 navSeq）。
   goTo 切走 content 时设为 -1，让任何 pending 的 renderContent / retryLoadStateAndRefresh
   短路返回。navSeq 不能区分"页面已切走"与"页面内还在"。
   M1-3：这个状态**仍然留在这里**，因为 goTo（导航核心）是它唯一的写者；
   content.js 只经 __wire 的 pageGen() 读它。 */
let contentPageGen = 0;
/* 关键：debounce 定时器提到模块级。goTo 切走 content 时清理，避免离页后
   debounce 到期还触发 searchContent。M1-3：同上，goTo 也要清它，所以句柄留在这里。 */
let contentDebTimer = null;

async function renderContent() { return SG.content.render(); }
function bindContent(el) { return SG.content.bind(el); }
function contentRerenderGrid(el) { return SG.content.rerenderGrid(el); }
function retryLoadStateAndRefresh(el) { return SG.content.retryLoadStateAndRefresh(el); }
function bindContentInstalls(el) { return SG.content.bindContentInstalls(el); }
function bindContentIcons(el) { return SG.content.bindContentIcons(el); }
function searchContentOptions() { return SG.content.searchContentOptions(); }

/* P1-6 第二阶段：存档/服务器视图渲染与绑定已拆至 js/views-launch.js（SG.worldsServers，与 SG.viewsRender/SG.launchLifecycle 同文件）。 */
const { collectionErrorHtml, bindCollectionRetry, renderWorlds, renderSaveRecoveryList, instanceIdForWorlds, bindWorlds, openWorldActions, renderBackupList, serverCardHtml, renderServers, bindServers } = SG.worldsServers;

/* ================================================================
   Downloads 下载中心
   ================================================================
   M1-3 第三步：本视图已整体拆至 js/downloads.js（SG.downloads）。
   下列三个薄委托保留旧名字，供 VIEWS 路由表与 SG.__test__ 继续以原入口调用；
   实现、状态与请求代际全部在 downloads.js，本文件不再持有下载中心的任何状态。
   （测试文件 current-version-errors.test.cjs 断言的正是这两个生产入口，未改测试。） */
async function renderDownloads() { return SG.downloads.render(); }
function bindDownloads(el) { return SG.downloads.bind(el); }


/* ================================================================
   路由 + 交互
   ================================================================ */
/* 带实例工作台子页签的渲染包装：概览 / 实例 / 存档 / 服务器 共用同一外壳。
   局部刷新也必须走这些包装，否则 innerHTML 会丢掉子页签。 */
async function renderHomeView() { return await renderHome() + instSubTabsHtml('home'); }
async function renderInstallationsView() { return await renderInstallations(); }
async function renderWorldsView() { return instSubTabsHtml('worlds') + await renderWorlds(); }
async function renderServersView() { return instSubTabsHtml('servers') + await renderServers(); }
function viewRenderErrorHtml(nav, err) {
	const reason = String((err && err.message) || t('common.unknownError'));
	return `<div class="content-view view-error-fallback"><div class="content-error" data-view-error="1" role="alert"><div class="state-icon state-icon--danger" aria-hidden="true">!</div><div class="state-main"><div class="state-title">${esc(t('view.loadFailedTitle'))}</div><p class="state-desc">${esc(t('view.loadFailedDesc'))} ${esc(reason)}</p><div class="state-actions"><button class="btn-tint" type="button" data-view-retry="${esc(nav)}">${esc(t('view.retry'))}</button><button class="btn-sec" type="button" data-view-home="1">${esc(t('view.backHome'))}</button></div></div></div></div>`;
}

/* W-05：默认工作台收口到 installations；home 只保留旧 hash/兼容别名，不再注册独立页面（VIEWS 保留 10 键）。 */
const DEFAULT_VIEW = 'installations';
const VIEWS = {
	home:          { aliasOf: DEFAULT_VIEW, titleKey: 'view.installations', render: renderInstallationsView, bind: el => { bindInstSubTabs(el); bindInstallations(el); bindHome(el); } },
	installations: { titleKey: 'view.installations', render: renderInstallationsView, bind: el => { bindInstSubTabs(el); bindInstallations(el); bindHome(el); } },
	worlds:        { titleKey: 'view.worlds',        render: renderWorldsView,        bind: el => { bindInstSubTabs(el); bindWorlds(el); } },
	servers:       { titleKey: 'view.servers',       render: renderServersView,       bind: el => { bindInstSubTabs(el); bindServers(el); } },
	content:       { titleKey: 'view.content',       render: renderContent,       bind: bindContent },
	skins:         { titleKey: 'view.skins',         render: renderSkins,         bind: bindSkins },
	downloads:     { titleKey: 'view.downloads',     render: renderDownloads,     bind: bindDownloads },
	news:          { titleKey: 'view.news',          render: () => SG.news.render(), bind: el => SG.news.bind(el) },
	settings:      { titleKey: 'view.settings',      render: renderSettings,      bind: bindSettings },
	playtime:      { titleKey: 'nav.playtime', render: () => SG.playtime.render(), bind: el => SG.playtime.bind(el) },
};
let currentView = null;
let navSeq = 0;

/* 侧栏 7 项结构：概览 / 存档 / 服务器 作为「实例工作台」的子页签，侧栏高亮归属实例工作台。 */
const NAV_PARENT = { home: 'installations', worlds: 'installations', servers: 'installations' };
function navParentOf(nav) { return NAV_PARENT[nav] || nav; }
/* W-05：home 是 installations 的别名；未知 hash 由调用方兜底到默认工作台。 */
function resolveView(nav) { if (nav === 'home') return DEFAULT_VIEW; return VIEWS[nav] && !VIEWS[nav].aliasOf ? nav : null; }
let instTabCountsPromise = null;

function syncInstTabCounts() {
	const inst = (STATE && STATE.instances || []).find(i => i.id === selectedInstanceId);
	const values = {
		worlds: navigationCounts.worlds,
		servers: navigationCounts.servers,
		content: inst ? inst.modsCount : undefined,
	};
	document.querySelectorAll('[data-subtab-count]').forEach(el => {
		const n = values[el.dataset.subtabCount];
		el.hidden = n == null;
		el.textContent = n == null ? '' : String(n);
	});
}

async function refreshInstTabCounts() {
	syncInstTabCounts();
	if (navigationCounts.worlds != null && navigationCounts.servers != null) return;
	if (instTabCountsPromise) return instTabCountsPromise;
	const canWorlds = SG.api && typeof SG.api.getWorlds === 'function';
	const canServers = SG.api && typeof SG.api.getServers === 'function';
	if (!canWorlds && !canServers) return;
	instTabCountsPromise = (async () => {
		const [worlds, servers] = await Promise.allSettled([
			canWorlds ? SG.api.getWorlds(STATE && Array.isArray(STATE.instances) ? STATE.instances : undefined) : Promise.resolve(null),
			canServers ? SG.api.getServers() : Promise.resolve(null),
		]);
		if (worlds.status === 'fulfilled' && Array.isArray(worlds.value)) navigationCounts.worlds = worlds.value.length;
		if (servers.status === 'fulfilled' && Array.isArray(servers.value)) navigationCounts.servers = servers.value.length;
		syncInstTabCounts();
	})().finally(() => { instTabCountsPromise = null; });
	return instTabCountsPromise;
}

function instSubTabsHtml(active) {
	const tabs = [
		['home', uiText('总览', 'Overview')],
		['worlds', uiText('存档', 'Worlds')],
		['servers', uiText('服务器', 'Servers')],
		['content', uiText('内容', 'Content')],
		['files', uiText('文件', 'Files')],
		['isettings', uiText('实例设置', 'Instance settings')],
	];
	return `<div class="filters inst-subtabs" role="tablist">${tabs.map(([k, label]) =>
		`<button class="filter ${k === active ? 'active' : ''}" role="tab" aria-selected="${k === active}" data-subtab="${k}"${k === 'files' ? ` title="${esc(uiText('打开实例目录（文件树后续提供）', 'Open the instance folder (file tree later)'))}"` : ''}>${esc(label)}<span class="tab-count" data-subtab-count="${k}" hidden></span></button>`).join('')}</div>`;
}
function bindInstSubTabs(el) {
	el.querySelectorAll('.inst-subtabs [data-subtab]').forEach(btn => {
		btn.addEventListener('click', () => {
			const k = btn.dataset.subtab;
			const inst = (STATE && STATE.instances || []).find(i => i.id === selectedInstanceId);
			if (k === 'content') { if (inst) openModManager(inst); return; }
			if (k === 'files') {
				if (!inst) return;
				SG.api.openInstanceDirectory(inst.id)
					.then(() => toast(uiText('已在资源管理器中打开实例目录', 'Opened the instance folder')))
					.catch(() => toast(t('inst.openFolderFailed')));
				return;
			}
			if (k === 'isettings') { if (inst && SG.instanceSettings) SG.instanceSettings.open(inst); return; }
			if (k && k !== currentView) goTo(k);
		});
	});
	const activeTab = el.querySelector('.inst-subtabs .filter.active')?.dataset.subtab;
	if (activeTab === 'home') void refreshInstTabCounts();
	else syncInstTabCounts();
}

function syncNavGlider() {
	const nav = document.getElementById('navigation');
	if (!nav || !nav.style || typeof nav.style.setProperty !== 'function' || typeof nav.getBoundingClientRect !== 'function') return;
	const active = nav.querySelector('.nav-item.active');
	const nr = nav.getBoundingClientRect(), ar = active && typeof active.getBoundingClientRect === 'function' ? active.getBoundingClientRect() : null;
	if (!ar || !ar.width) { nav.style.setProperty('--nav-o', '0'); return; }
	const w = Math.max(8, Math.round(ar.width - 18));
	nav.style.setProperty('--nav-w', w + 'px'); nav.style.setProperty('--nav-x', Math.round(ar.left - nr.left + (ar.width - w) / 2) + 'px'); nav.style.setProperty('--nav-o', '1');
}

function captureViewGhost() {
	try {
		if (prefersReducedMotion()) return null;
		const old = document.querySelector('.view:not([hidden])');
		if (!old || !old.children || !old.children.length || typeof old.cloneNode !== 'function' || typeof old.getBoundingClientRect !== 'function' || !document.body) return null;
		const r = old.getBoundingClientRect();
		if (!r || !r.width || !r.height) return null;
		return { el: old, r: { left: r.left, top: r.top, width: r.width, height: r.height } };
	} catch (e) { return null; }
}

function appendViewGhost(src) {
	try {
		if (!src || !src.el || !src.r) return;
		const host = document.createElement('div');
		if (typeof host.attachShadow !== 'function') return;
		const root = host.attachShadow({ mode: 'open' });
		const g = src.el.cloneNode(true);
		g.removeAttribute('id');
		if (typeof g.querySelectorAll === 'function') g.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
		g.style.height = '100%'; g.style.margin = '0';
		root.appendChild(g);
		host.className = 'pg-view-ghost-host'; host.setAttribute('aria-hidden', 'true');
		host.style.left = src.r.left + 'px'; host.style.top = src.r.top + 'px'; host.style.width = src.r.width + 'px'; host.style.height = src.r.height + 'px';
		document.body.appendChild(host);
		setTimeout(() => { if (typeof host.remove === 'function') host.remove(); else if (host.parentNode) host.parentNode.removeChild(host); }, 140);
	} catch (e) { /* decorative only */ }
}

function wirePointerEffects() {
	if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
	let reduced = prefersReducedMotion();
	try { const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null; if (mq && typeof mq.addEventListener === 'function') mq.addEventListener('change', ev => { reduced = !!(ev && ev.matches); if (reduced && document.body && document.body.classList) document.body.classList.remove('pg-glow-on'); }); } catch (e) { /* optional */ }
	let pending = 0, lastX = 0, lastY = 0;
	window.addEventListener('pointermove', e => {
		if (reduced || !e || typeof e.clientX !== 'number') return;
		lastX = e.clientX; lastY = e.clientY;
		const target = e.target;
		const card = target && typeof target.closest === 'function' ? target.closest('.inst-card') : null;
		if (card && typeof card.getBoundingClientRect === 'function') {
			const r = card.getBoundingClientRect();
			if (r && r.width && r.height) { card.style.setProperty('--tilt-y', (((e.clientX - r.left) / r.width - 0.5) * 6).toFixed(2) + 'deg'); card.style.setProperty('--tilt-x', (-((e.clientY - r.top) / r.height - 0.5) * 6).toFixed(2) + 'deg'); }
		}
		if (!pending) pending = setTimeout(() => {
			pending = 0;
			const de = document.documentElement;
			if (de && de.style) { de.style.setProperty('--pg-glow-x', lastX + 'px'); de.style.setProperty('--pg-glow-y', lastY + 'px'); }
			if (!reduced && document.body && document.body.classList) document.body.classList.add('pg-glow-on');
		}, 40);
	}, { passive: true });
	window.addEventListener('pointerout', e => {
		const target = e && e.target;
		const card = target && typeof target.closest === 'function' ? target.closest('.inst-card') : null;
		if (card && card.style) { card.style.removeProperty('--tilt-x'); card.style.removeProperty('--tilt-y'); }
	});
}

function wireUiSound() {
	if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
	let ctx = null;
	const play = () => {
		try { if (prefersReducedMotion()) return;
			if (!ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; ctx = new AC(); }
			if (ctx.state === 'suspended' && typeof ctx.resume === 'function') ctx.resume();
			const o = ctx.createOscillator(), g = ctx.createGain();
			o.type = 'sine'; o.frequency.value = 660;
			g.gain.setValueAtTime(0.0001, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.02, ctx.currentTime + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.06);
			o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.07);
		} catch (e) { /* sound is optional */ }
	};
	window.addEventListener('pointerdown', e => {
		const t = e && e.target;
		if (t && typeof t.closest === 'function' && t.closest('button, [role="button"], .nav-item')) play();
	}, { passive: true });
}

async function goTo(nav) {
	if (nav === 'home') nav = DEFAULT_VIEW;
	const def = VIEWS[nav];
	if (!def || def.aliasOf) return;
	const myseq = ++navSeq;
	try {
		const _mh = document.getElementById('modalHost');
		const _curGen = _mh ? parseInt(_mh.dataset.modalGeneration || '0', 10) : 0;
		const _ab = _modalAborters.get(_curGen);
		if (typeof _ab === 'function') {
			try { _ab(); } catch (_) { /* cleanup must not fail navigation */ }
		}
	} catch (_) { /* any lookup failure must not affect navigation */ }
	if (nav !== 'content' && contentPageGen !== -1) {
		contentPageGen = -1;
		if (contentDebTimer !== null) { clearTimeout(contentDebTimer); contentDebTimer = null; }
	}
	if (nav === 'content' && currentView !== 'content') {
		contentPageGen = myseq;
	}
	if (currentView === 'downloads' && nav !== 'downloads') {
		SG.downloads.leave();
		invalidate('downloads');
	}
	if (currentView === 'skins' && nav !== 'skins') SG.skins.dispose();
	if (currentView === 'playtime' && nav !== 'playtime' && SG.playtime) SG.playtime.dispose();
	const viewGhost = (currentView && currentView !== nav) ? captureViewGhost() : null;
	document.querySelectorAll('.view').forEach(v => { v.hidden = true; });
	const el = document.getElementById('view-' + nav);
	if (!el) return;
	const wasCachedBeforeRender = !!el.dataset.rendered;
	if (nav === 'playtime') delete el.dataset.rendered;
	let expectedPageGen = (nav === 'content') ? contentPageGen : null;
	const mountDownloads = nav === 'downloads' && !el.dataset.rendered;
	if (mountDownloads) {
		SG.downloads.mount(el);
		el.dataset.rendered = '1';
	} else if (!el.dataset.rendered) {
		el.innerHTML = nav === 'installations'
			? instWorkspaceLoadingHtml()
			: (nav === 'content'
				? '<div class="content-loading-wrap"><div class="loading-state" data-state="loading" role="status" aria-busy="true">' + esc(t('common.loading')) + '</div></div>'
				: (nav === 'playtime'
					? `<div class="playtime-view" aria-busy="true">${SG.ui.state({ kind: 'loading', title: t('common.loading'), desc: '' })}${SG.ui.skeleton({ lines: 5, label: t('common.loading') })}</div>`
					: '<div style="padding:40px;color:var(--muted,#8b91a1);font-size:13px">' + esc(t('common.loading')) + '</div>'));
		if (nav === 'installations' || nav === 'content' || nav === 'playtime') el.hidden = false;
		let renderedHtml = null;
		let renderError = null;
		try { renderedHtml = await def.render(); } catch (e) { renderError = e; }
		if (myseq !== navSeq) return;
		if (nav === 'content' && expectedPageGen !== contentPageGen) return;
		if (renderError) {
			el.innerHTML = viewRenderErrorHtml(nav, renderError);
			const retryBtn = el.querySelector('[data-view-retry]');
			if (retryBtn) retryBtn.onclick = () => { delete el.dataset.rendered; try { goTo(nav); } catch (e) { /* ignore */ } };
			const homeBtn = el.querySelector('[data-view-home]');
			if (homeBtn) homeBtn.onclick = () => { try { goTo('installations'); } catch (e) { /* ignore */ } };
		} else {
			el.innerHTML = renderedHtml;
		}
		el.dataset.rendered = '1';
		if (!renderError && def.bind) def.bind(el);
	} else if (nav === 'content') {
		const grid = el.querySelector('#contentGrid');
		if (grid && grid.querySelector('.loading-state')) {
			contentRerenderGrid(el);
		}
	}
	if (myseq !== navSeq) return;
	document.querySelectorAll('.view').forEach(v => { v.hidden = (v !== el); });
	if (viewGhost) { const gs = viewGhost; if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => appendViewGhost(gs)); else appendViewGhost(gs); }
	if (SG.themeStudio && typeof SG.themeStudio.reapplyActive === 'function') SG.themeStudio.reapplyActive();
	document.getElementById('contentPanel').scrollTop = 0;
	document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.nav === navParentOf(nav)));
	updateShell(nav);
	currentView = nav;
	if (nav === 'home') {
		/* O2：首次渲染 renderHome 内已发起 /api/stats；仅缓存页回访时在此补刷新，避免冷启双发。 */
		if (wasCachedBeforeRender) refreshHomeStats();
		/* T1：首次渲染的 renderHome 已发起新闻加载并在完成后刷新区块；仅缓存页回访时在此补刷新。 */
		if (wasCachedBeforeRender && SG.news && typeof SG.news.refreshSection === 'function') {
			SG.news.refreshSection('home');
			if (typeof SG.news.loadNews === 'function') SG.news.loadNews().then(() => SG.news.refreshSection('home')).catch(() => {});
		}
	}
	if (nav === 'installations') refreshInstWorkspacePage();
	try { if (('#' + nav) !== location.hash) history.replaceState(null, '', '#' + nav); } catch (e) { /* file:// 下忽略 */ }
	if (mountDownloads) await SG.downloads.refresh(el);
}
SG.goTo = goTo;
SG.loadState = loadState;
SG.openPalette = openPalette;
SG.closePalette = closePalette;
SG.openInspector = openInspector;
SG.getSelectedInstanceId = () => selectedInstanceId;
/* IA-05 (v1.5.1): persist selection in the background; the local switch never waits and failures only toast. */
function persistSelectedInstance(id) {
	if (!id || !(SG.api && typeof SG.api.updateConfig === 'function')) return;
	selectionPersistTarget = id;
	if (selectionPersistBusy) return;
	selectionPersistBusy = true;
	/* Serialized latest-wins: newer targets override older ones; a response never triggers another switch. */
	void (async () => {
		try {
			while (selectionPersistTarget) {
				const target = selectionPersistTarget;
				selectionPersistTarget = null;
				if (STATE && STATE.config && STATE.config.selectedInstanceId === target) continue;
				try {
					await SG.api.updateConfig({ selectedInstanceId: target });
					if (STATE && STATE.config) STATE.config.selectedInstanceId = target;
				} catch (err) {
					if (!selectionPersistTarget) toast(t('inst.selectPersistFailed') + ((err && err.message) || ''));
				}
			}
		} finally {
			selectionPersistBusy = false;
		}
	})().catch(() => {});
}
SG.selectInstance = async function (id) {
	if (!id) return;
	selectedInstanceId = id;
	persistSelectedInstance(id);
	invalidate('installations');
	await goTo('installations');
	syncSidebarInstances();
};
SG.openNewInstance = async function () {
	await goTo('installations');
	document.getElementById('btnNewInstall')?.click();
};

function invalidate(nav) {
	if (nav === 'home') nav = DEFAULT_VIEW;
	if (nav === 'skins') SG.skins.dispose();
	const el = document.getElementById('view-' + nav);
	if (el) delete el.dataset.rendered;
}

function syncSidebarInstances() {
	if (!SG.sidebarInstances) return;
	if (typeof SG.sidebarInstances.setInstances === 'function') SG.sidebarInstances.setInstances((STATE && STATE.instances) || []);
	else if (typeof SG.sidebarInstances.render === 'function') SG.sidebarInstances.render();
}

/* P0-1/P1-6：实例数据变化后的统一刷新入口——同步侧栏、失效缓存，并重渲染当前可见视图。 */
async function refreshInstanceSurfaces() {
	invalidate('home');
	invalidate('installations');
	syncSidebarInstances();
	const currentEl = currentView ? document.getElementById('view-' + currentView) : null;
	if (currentEl && (currentView === 'home' || currentView === 'installations' || currentView === 'worlds' || currentView === 'servers')) {
		await goTo(currentView);
	}
	/* 兜底：无论当前显示哪页（含测试夹具/隐藏缓存），把实例列表缓存也刷新，供下次进入与即时断言使用。 */
	const instEl = document.getElementById('view-installations');
	if (instEl && !(currentView === 'installations' && currentEl)) {
		instEl.innerHTML = await renderInstallationsView();
		VIEWS.installations.bind(instEl);
		instEl.dataset.rendered = '1';
	}
}

/* P1-6 第二阶段：启动/Play/退出监视/自动备份生命周期已拆至 js/views-launch.js（SG.launchLifecycle，与 SG.viewsRender/SG.worldsServers 同文件）。 */
const { normPrelaunchIssues, openInstanceSettings, openLogViewer, openThemeStudio, openScreenshots, isSafeGraphicsFixPath, extractApiErrorMessage, prelaunchFixButtonLabel, runPrelaunchAction, doLaunch, doStopGame, doLaunchInternal, armAutoBackupNotice, refreshPlayButton, planGameExitNotices, pumpExitNotices, getInstanceLastExitCode, handleGameExitStatus, cancelExitAutoBackup, gameExitNoticeText, stopGameExitWatch, gameExitTick, setLaunchExitHorizon, startGameExitWatch, getGameRunningPid, getLaunchInFlight, finishExitNotice, getExitNoticeQueue, getExitWatchActive, getExitWatchBaseline, setExitWatchBaseline } = SG.launchLifecycle;

/* ---------------- Play 页 ---------------- */
function bindHome(el) {
	const tabsSlot = el.querySelector('#homeTabsSlot');
	const tabsBar = el.querySelector('.inst-subtabs');
	if (tabsSlot && tabsBar) tabsSlot.appendChild(tabsBar);
	SG.news.bindHomeNewsCards(el);
	SG.news.bindArt(el);
	SG.news.bindRetry(el);

	if (el.querySelector('#btnOnboardingInstall')) {
		el.querySelector('#onboardingAccount')?.addEventListener('click', openAccountSwitcherSafe);
		el.querySelector('#onboardingRetryVersion')?.addEventListener('click', () => loadLatestRelease(true));
		el.querySelector('#onboardingSourceBtn')?.addEventListener('click', () => goTo('settings'));
		el.querySelector('#btnOnboardingTakeover')?.addEventListener('click', openTakeoverDialog);
		el.querySelector('#btnOnboardingManual')?.addEventListener('click', () => goTo('downloads'));
		el.querySelector('#btnOnboardingInstall')?.addEventListener('click', startOnboardingInstall);
		if (getOnboardingLatest().status === 'idle') void loadLatestRelease();
	}

	const newsMore = el.querySelector('#newsMore');
	if (newsMore) newsMore.addEventListener('click', () => goTo('news'));
	const selEl = el.querySelector('#pfVersionSelect');
	if (selEl) selEl.addEventListener('change', async () => { await SG.selectInstance(selEl.value); });
	el.querySelector('#btnHomeInstances')?.addEventListener('click', e => {
		if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
		const inst = (STATE.instances || []).find(i => i.id === selectedInstanceId);
		if (inst) openInstanceMenu(inst, e.currentTarget);
		else goTo('installations');
	});
	el.querySelector('#btnPickAnother')?.addEventListener('click', () => goTo('installations'));
	el.querySelector('#launchMore')?.addEventListener('click', e => {
		if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
		const inst = (STATE.instances || []).find(i => i.id === selectedInstanceId);
		openLaunchMenu(inst, e.currentTarget);
	});
	el.querySelector('#homeAllDownloads')?.addEventListener('click', () => goTo('downloads'));
	el.querySelector('#btnContinueLast')?.addEventListener('click', () => {
		const inst = (STATE.instances || []).find(i => i.id === selectedInstanceId);
		if (!inst) { goTo('installations'); return; }
		doLaunch(inst.id, inst.name, { continueLast: true });
	});
	refreshHomeQueue(el);
	const playBtn = el.querySelector('#btnPlay');
	if (playBtn) {
		const runPlayAction = () => {
			if (playBtn.classList.contains('is-launching')) return;
			if (getGameRunningPid() > 0) { void doStopGame(selectedInstanceId); return; }
			const inst = (STATE.instances || []).find(i => i.id === selectedInstanceId);
			doLaunch(selectedInstanceId, inst ? inst.name : t('launch.game'));
		};
		const HOLD_MS = 800;
		let holdTimer = null, holdRaf = 0, holdStart = 0, holdDone = false;
		const resetHold = () => {
			if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
			if (holdRaf) { cancelAnimationFrame(holdRaf); holdRaf = 0; }
			playBtn.classList.remove('is-holding');
			playBtn.style.setProperty('--hold', '0');
		};
		const tickHold = () => {
			const p = Math.min(1, (performance.now() - holdStart) / HOLD_MS);
			playBtn.style.setProperty('--hold', String(p));
			if (p < 1) holdRaf = requestAnimationFrame(tickHold);
		};
		const cancelHold = () => {
			if (!holdTimer && !playBtn.classList.contains('is-holding')) return;
			const finished = holdDone;
			resetHold();
			holdDone = false;
			if (!finished) {
				playBtn.dataset.holdSuppress = '1';
				toast(uiText('按住 0.8 秒启动，防误触；运行中点一下即停止', 'Hold 0.8s to launch; click once while running to stop.'));
			}
		};
		playBtn.addEventListener('pointerdown', e => {
			if (e.button !== 0 || playBtn.disabled || playBtn.classList.contains('is-launching') || getGameRunningPid() > 0) return;
			holdDone = false;
			holdStart = performance.now();
			playBtn.classList.add('is-holding');
			delete playBtn.dataset.holdSuppress;
			tickHold();
			holdTimer = setTimeout(() => {
				holdDone = true;
				playBtn.dataset.holdSuppress = '1';
				resetHold();
				runPlayAction();
			}, HOLD_MS);
		});
		playBtn.addEventListener('pointerup', cancelHold);
		playBtn.addEventListener('pointercancel', cancelHold);
		playBtn.addEventListener('pointerleave', cancelHold);
		playBtn.addEventListener('click', () => {
			if (playBtn.dataset.holdSuppress === '1') { delete playBtn.dataset.holdSuppress; return; }
			runPlayAction();
		});
	}
	refreshPlayButton();
}

async function refreshHomeQueue(el) {
	const host = el.querySelector('#homeDownloadQueue');
	if (!host) return;
	try {
		const rawTasks = await SG.api.getDownloads();
		/* O2：把首页队列结果共享给下载胶囊，避免 1.5s 后胶囊再拉一次 /api/downloads。 */
		if (SG.downloads && typeof SG.downloads.noteTasks === 'function') SG.downloads.noteTasks(rawTasks);
		const tasks = rawTasks.filter(task=>task.status==='queued'||task.status==='downloading');
		if (!host.isConnected) return;
		const step3 = el.querySelector('#step3');
		if (step3) step3.textContent = tasks.length ? `3 ${uiText('后台', 'Background')} ${tasks.length}` : `3 ${uiText('后台空闲', 'Idle')}`;
		if (el.id === 'view-installations') { host.hidden = !tasks.length; if (!tasks.length) { host.innerHTML = ''; return; } }
		host.innerHTML = tasks.length ? tasks.slice(0, 4).map(task => {
			const pct = Math.min(100, Math.max(0, Number(task.progress) || 0));
			return `<div class="home-task"><div class="home-task-line"><span>${esc(task.name || task.id)}</span><span class="home-task-state">${esc(t('shell.task.' + (task.status || 'queued')))} · ${Math.round(pct)}%</span></div><div class="home-task-track"><span class="is-active" style="width:${pct}%"></span></div></div>`;
		}).join('') : `<p class="ui-muted">${esc(t('shell.noTasks'))}</p>`;
	} catch (e) { host.textContent = t('shell.queueFailed'); }
}

const SHELL_PAGES = {
	installations:['nav.installations','inst.subtitle'],
	worlds:['nav.worlds','worlds.subtitle'], servers:['nav.servers','servers.subtitle'],
	playtime:['nav.playtime','pt.subtitle'], content:['nav.content','content.subtitle'],
	skins:['nav.skins','skin.previewFirst'], downloads:['nav.downloads','dl.subtitle'],
	news:['nav.news','news.subtitle'], settings:['nav.settings','shell.settingsSub'],
};
function updateShell(nav) {
	const keys = SHELL_PAGES[nav] || SHELL_PAGES.installations;
	const title = document.getElementById('workspaceTitle'), sub = document.getElementById('workspaceSubtitle');
	if (title) title.textContent = t(keys[0]);
	if (sub) sub.textContent = t(keys[1]);
	const crumb = document.getElementById('crumbInst'), env = document.getElementById('crumbEnv');
	const inst = STATE && STATE.instances && STATE.instances.find(i => i.id === selectedInstanceId);
	if (crumb) crumb.textContent = inst ? (inst.name || t('shell.noInstance')) : t('shell.noInstance');
	if (env) env.textContent = inst ? `${loaderDisplayName(inst.loader)} · ${inst.version || '—'}` : '—';
	const java = (STATE && Array.isArray(STATE.java) ? STATE.java : []).find(j => j && j.valid !== false && Number(j.versionMajor) > 0);
	const javaEl = document.getElementById('railJava');
	if (javaEl) javaEl.textContent = java ? `Java ${java.versionMajor}${java.vendor ? ' · ' + java.vendor : ''}` : t('shell.noJava');
	const memMb = Number(inst && inst.maxMemoryMb) || Number(STATE && STATE.config && STATE.config.maxMemoryMb) || 4096;
	const memGb = (memMb / 1024).toFixed(1).replace(/\.0$/, '');
	const memEl = document.getElementById('railMem');
	if (memEl) memEl.textContent = (STATE && STATE.config && STATE.config.useAutoMemory) ? t('shell.memoryAuto', { n: memGb }) : t('shell.memoryFixed', { n: memGb });
	const memBar = document.getElementById('railMemBar');
	if (memBar) memBar.style.width = Math.max(6, Math.min(100, Math.round(memMb / 8192 * 100))) + '%';
 if(STATE&&STATE.instances)navigationCounts.installations=STATE.instances.length;
	document.querySelectorAll('[data-nav-count]').forEach(e=>{const n=navigationCounts[e.dataset.navCount];e.hidden=!(n>0);if(n>0)e.textContent=String(n);});
	document.querySelectorAll('.nav-item').forEach(b => {
		const on = b.dataset.nav === navParentOf(nav);
		b.classList.toggle('active', on);
		if (on) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current');
	});
	syncNavGlider();
	const zh = document.getElementById('btnLangZh'), en = document.getElementById('btnLangEn');
	if (zh) zh.setAttribute('aria-pressed', String(SG.locale === 'zh'));
	if (en) en.setAttribute('aria-pressed', String(SG.locale === 'en'));
	const version = document.getElementById('shellVersion');
	if (version && STATE && STATE.config && STATE.config.appVersion) version.textContent = 'v' + STATE.config.appVersion;
	const brandVersion = document.getElementById('brandVersion');
	if (brandVersion && STATE && STATE.config && STATE.config.appVersion) brandVersion.textContent = 'v' + STATE.config.appVersion;
}

/* 命令面板 (#pgPalette) 与实例速览抽屉：条目来自统一动作注册表 / 视图表 / 设置表。 */
const PALETTE_VIEWS = [
	{ nav: 'installations', icon: 'layout-grid', shortcut: 'Alt+1' },
	{ nav: 'content', icon: 'compass', shortcut: 'Alt+2' },
	{ nav: 'playtime', icon: 'clock', shortcut: 'Alt+3' },
	{ nav: 'skins', icon: 'gem', shortcut: 'Alt+4' },
	{ nav: 'news', icon: 'newspaper', shortcut: 'Alt+5' },
	{ nav: 'downloads', icon: 'download', shortcut: 'Alt+6' },
	{ nav: 'settings', icon: 'settings', shortcut: 'Alt+7' },
];
const PALETTE_SETTINGS = [
	{ target: 'set-appearance', key: 'set.appearanceSection' },
	{ target: 'set-java', key: 'set.javaSection' },
	{ target: 'set-download', key: 'set.downloadSection' },
	{ target: 'set-account', key: 'set.accountSection' },
	{ target: 'set-ai', key: 'set.aiSection' },
	{ target: 'set-update', key: 'set.updateSection' },
	{ target: 'set-storage', key: 'set.storageName' },
	{ target: 'set-logs', key: 'set.logsName' },
	{ target: 'set-advanced', key: 'set.advancedSection' },
	{ target: 'set-quick', key: 'set.quickName' },
];
let paletteOpen = false, paletteReturnFocus = null, paletteEntries = [], paletteVisible = [], paletteIndex = 0, paletteHideTimer = null, paletteBusy = false;
function prefersReducedMotion() { try { return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } }
function paletteEls() { return { layer: document.getElementById('pgPaletteLayer'), root: document.getElementById('pgPalette') }; }
function paletteRecentInstances() {
	return ((STATE && Array.isArray(STATE.instances)) ? STATE.instances.slice() : [])
		.sort((a, b) => (Number(b.lastPlayedTs) || 0) - (Number(a.lastPlayedTs) || 0)).slice(0, 5);
}
function buildPaletteEntries() {
	const entries = [];
	PALETTE_VIEWS.forEach(v => entries.push({ group: t('palette.group.views'), title: t(SHELL_PAGES[v.nav][0]), sub: '', icon: v.icon, shortcut: v.shortcut, run: () => goTo(v.nav) }));
	paletteRecentInstances().forEach(inst => entries.push({ group: t('palette.group.recent'), instanceId: inst.id, title: inst.name, sub: `${inst.version || '—'} · ${loaderDisplayName(inst.loader)}`, icon: 'app-window', shortcut: '', run: () => { if (SG.selectInstance) SG.selectInstance(inst.id); else goTo('home'); } }));
	const insts = (STATE && Array.isArray(STATE.instances)) ? STATE.instances : [];
	const current = insts.find(i => i.id === selectedInstanceId) || insts[0] || null;
	if (current) {
		INSTANCE_ACTIONS.forEach(a => entries.push({ group: t('palette.group.instance'), instanceId: current.id, title: t(a.key), sub: current.name, icon: a.icon || 'box', shortcut: '', disabled: instanceActionDisabled(a), run: () => runInstanceAction(a.id, current, null) }));
	}
	PALETTE_SETTINGS.forEach(s => entries.push({ group: t('palette.group.settings'), title: t(s.key), sub: '', icon: 'settings', shortcut: '', run: async () => {
		await goTo('settings');
		const jump = document.querySelector(`.settings-subnav [data-settings-jump="${s.target}"]`);
		if (jump) jump.click();
		else document.getElementById(s.target)?.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
	} }));
	return entries;
}
function renderPalette() {
	const { root } = paletteEls(); if (!root) return;
	const input = root.querySelector('#pgPaletteInput'); const list = root.querySelector('#pgPaletteList');
	if (!input || !list) return;
	const q = input.value.trim().toLowerCase();
	paletteVisible = paletteEntries.filter(e => !q || (e.title + ' ' + (e.sub || '') + ' ' + e.group).toLowerCase().includes(q));
	if (paletteIndex >= paletteVisible.length || paletteIndex < 0) paletteIndex = paletteVisible.length ? 0 : -1;
	const html = []; let lastGroup = '';
	paletteVisible.forEach((e, i) => {
		if (e.group !== lastGroup) { html.push(`<div class="cmd-group" role="presentation">${esc(e.group)}</div>`); lastGroup = e.group; }
		html.push(`<button type="button" class="cmd-row${i === paletteIndex ? ' selected' : ''}" role="option" id="pgPaletteOpt${i}" data-pal-index="${i}" aria-selected="${i === paletteIndex}"${e.disabled ? ' aria-disabled="true"' : ''} tabindex="-1"><span class="cmd-ico" aria-hidden="true">${SG.icons.svg(e.icon, { size: 14 })}</span><span class="cmd-row-main"><span class="cmd-row-title">${esc(e.title)}</span>${e.sub ? `<span class="cmd-row-sub">${esc(e.sub)}</span>` : ''}</span>${e.shortcut ? `<span class="kbd">${esc(e.shortcut)}</span>` : '<span class="kbd">↵</span>'}</button>`);
	});
	list.innerHTML = html.join('') || `<div class="cmd-empty" role="status">${esc(t('palette.empty'))}</div>`;
	input.setAttribute('aria-activedescendant', paletteIndex >= 0 ? 'pgPaletteOpt' + paletteIndex : '');
}
function runPaletteIndex(i) {
	const entry = paletteVisible[i];
	if (!entry || entry.disabled || paletteBusy) return;
	paletteBusy = true;
	closePalette();
	Promise.resolve(entry.run()).catch(e => toast((e && e.message) || String(e))).finally(() => { paletteBusy = false; });
}
function onPaletteKeydown(e) {
	if (!paletteOpen || !e) return;
	if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePalette(); return; }
	if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
		e.preventDefault();
		if (!paletteVisible.length) return;
		const dir = e.key === 'ArrowDown' ? 1 : -1; let i = paletteIndex;
		for (let n = 0; n < paletteVisible.length; n++) { i = (i + dir + paletteVisible.length) % paletteVisible.length; if (!paletteVisible[i].disabled) { paletteIndex = i; break; } }
		renderPalette(); return;
	}
	if (e.key === 'Enter') { e.preventDefault(); if (paletteIndex >= 0) runPaletteIndex(paletteIndex); return; }
	if (e.key === 'Tab') {
		e.preventDefault();
		const entry = paletteVisible[paletteIndex];
		if (entry && entry.instanceId) { closePalette(); openInspector(entry.instanceId); }
	}
}
function openPalette() {
	const { layer, root } = paletteEls();
	if (!layer || !root) return false;
	const host = document.getElementById('modalHost');
	if (host && !host.hidden && host.classList.contains('show')) return false;
	if (paletteOpen) { root.querySelector('#pgPaletteInput')?.focus(); return true; }
	if (paletteHideTimer) { clearTimeout(paletteHideTimer); paletteHideTimer = null; }
	paletteReturnFocus = document.activeElement;
	paletteEntries = buildPaletteEntries();
	paletteIndex = 0; paletteBusy = false; paletteOpen = true;
	root.classList.add('pg-palette');
	root.innerHTML = `<div class="pg-palette-head">${SG.icons.svg('search', { size: 16 })}<input id="pgPaletteInput" class="pg-palette-input" type="text" role="combobox" aria-expanded="true" aria-controls="pgPaletteList" aria-autocomplete="list" aria-label="${esc(t('palette.label'))}" placeholder="${esc(t('palette.placeholder'))}" autocomplete="off" spellcheck="false"><span class="kbd">Esc</span></div><div class="pg-palette-list" id="pgPaletteList" role="listbox" aria-label="${esc(t('palette.label'))}"></div><div class="cmd-foot"><span>${esc(t('palette.hint'))}</span><span>${esc(t('palette.footRight'))}</span></div>`;
	layer.hidden = false;
	renderPalette();
	if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { if (paletteOpen) layer.classList.add('show'); }); else layer.classList.add('show');
	const input = root.querySelector('#pgPaletteInput');
	input.addEventListener('input', () => { paletteIndex = 0; renderPalette(); });
	const list = root.querySelector('#pgPaletteList');
	list.addEventListener('mousedown', e => { e.preventDefault(); });
	list.addEventListener('click', e => { const row = e.target.closest('[data-pal-index]'); if (row) runPaletteIndex(Number(row.dataset.palIndex)); });
	layer.addEventListener('keydown', onPaletteKeydown);
	layer.addEventListener('click', onPaletteLayerClick);
	input.focus();
	return true;
}
function onPaletteLayerClick(e) { if (!paletteOpen || !e) return; if (e.target && e.target.id === 'pgPaletteLayer') closePalette(); }
function closePalette(restore = true) {
	const { layer, root } = paletteEls();
	if (!paletteOpen) return false;
	paletteOpen = false;
	if (layer) {
		layer.classList.remove('show');
		layer.removeEventListener('keydown', onPaletteKeydown);
		layer.removeEventListener('click', onPaletteLayerClick);
	}
	/* v1.5.2 motion: keep .pg-palette on the root while closing so the panel keeps its styled box and
	   runs its own opacity/translateY exit (removing the class here collapsed it to unstyled content). */
	const finish = () => { if (paletteOpen) return; if (layer) layer.hidden = true; if (root) root.innerHTML = ''; };
	if (typeof setTimeout === 'function') {
		if (paletteHideTimer) clearTimeout(paletteHideTimer);
		paletteHideTimer = setTimeout(() => { paletteHideTimer = null; finish(); }, prefersReducedMotion() ? 0 : 120);
		if (paletteHideTimer && typeof paletteHideTimer.unref === 'function') paletteHideTimer.unref();
	} else finish();
	if (restore) {
		const back = paletteReturnFocus; paletteReturnFocus = null;
		if (back && document.contains(back) && typeof back.focus === 'function') { try { back.focus(); } catch (e) { /* ignore */ } }
	}
	return true;
}
function openCommandPalette() { return openPalette(); }
function renderInspectorHtml(inst) {
	const mem = (((Number(inst.maxMemoryMb) || Number(STATE && STATE.config && STATE.config.maxMemoryMb) || 4096) / 1024)).toFixed(1).replace(/\.0$/, '');
	const sub = `Minecraft ${esc(inst.version || '—')} · ${esc(loaderDisplayName(inst.loader))} · ${mem} GB`;
	const dir = inst.gameDir || inst.gameDirectory || '—';
	const play = `${fmtPlayTime(inst.totalPlaySeconds || 0)} · ${Number(inst.playCount) || 0}`;
	const acts = ['settings', 'logs', 'screenshots', 'mods', 'packs', 'diagnose', 'bisect', 'recovery'].map(id => {
		const a = INSTANCE_ACTIONS.find(x => x.id === id);
		return `<button type="button" class="ins-act" data-inspector-action="${id}">${SG.icons.svg((a && a.icon) || 'box', { size: 14 })}<span>${esc(t(a ? a.key : id))}</span></button>`;
	}).join('');
	return `		<div class="ins-head"><span class="ins-badge" aria-hidden="true">${esc(String(inst.name || '?').trim().slice(0, 1).toUpperCase() || '?')}</span><div class="ins-head-main"><h2 class="ins-title" id="inspectorTitle">${esc(inst.name || t('inst.defaultLabel'))}</h2><div class="ins-sub">${sub}</div></div><span class="ins-chip">${esc(t('inspector.ready'))}</span><button class="ins-close" id="inspectorClose" type="button" aria-label="${esc(t('common.close'))}">${SG.icons.svg('x', { size: 14 })}</button></div>
		<div class="ins-body">
			<div class="ins-alert" id="inspectorUpdateAlert" role="status" hidden><span id="inspectorUpdateText"></span><button class="btn-tint" id="inspectorViewMods" type="button">${esc(t('inst.manageMods'))}</button></div>
			<section class="ins-sec" aria-labelledby="inspectorInfoTitle"><h3 class="ins-sec-title" id="inspectorInfoTitle">${esc(t('inspector.info'))}</h3>
				<div class="ins-kv"><span>${esc(t('inspector.version'))}</span><code>${esc(inst.version || '—')} · ${esc(loaderDisplayName(inst.loader))}</code></div>
				<div class="ins-kv"><span>${esc(t('inspector.dir'))}</span><code title="${esc(dir)}">${esc(dir)}</code></div>
				<div class="ins-kv"><span>${esc(t('inspector.lastPlayed'))}</span><code>${esc(inst.lastPlayed || t('inst.neverPlayed'))}</code></div>
				<div class="ins-kv"><span>${esc(t('inspector.play'))}</span><code>${esc(play)}</code></div>
			</section>
			<section class="ins-sec" aria-labelledby="inspectorActionsTitle"><h3 class="ins-sec-title" id="inspectorActionsTitle">${esc(t('inspector.actions'))}</h3><div class="ins-grid-acts">${acts}</div></section>
		</div>
		<div class="ins-foot"><button class="ui-button btn-danger-ghost" id="inspectorDelete" type="button" data-menu-action="delete">${SG.icons.svg('trash-2', { size: 14 })}<span>${esc(t('inspector.delete'))}</span></button><button class="ui-button btn-pri" id="inspectorSave" type="button" data-menu-action="settings">${esc(t('inspector.save'))}</button></div>`;
}
function openInspector(instanceOrId) {
	if (paletteOpen) closePalette();
	const id = typeof instanceOrId === 'string' ? instanceOrId : (instanceOrId && instanceOrId.id);
	const list = (STATE && Array.isArray(STATE.instances)) ? STATE.instances : [];
	const inst = list.find(i => i.id === id) || (instanceOrId && typeof instanceOrId === 'object' ? instanceOrId : null);
	if (!inst) { toast(t('iset.notFound')); return null; }
	const host = openModal(renderInspectorHtml(inst));
	if (!host) return null;
	host.querySelector('.modal')?.classList.add('pg-inspector');
	host.dataset.drawer = 'true';
	host.dataset.inspector = 'true';
	host.dataset.inspectorId = inst.id;
	host.setAttribute('aria-label', t('inspector.title'));
	host.querySelector('#inspectorClose')?.addEventListener('click', closeModal);
	host.querySelector('#inspectorDelete')?.addEventListener('click', () => { void runInstanceAction('delete', inst, null); });
	host.querySelector('#inspectorSave')?.addEventListener('click', () => { closeModal(); void runInstanceAction('settings', inst, null); });
	host.querySelector('#inspectorViewMods')?.addEventListener('click', () => { closeModal(); void runInstanceAction('mods', inst, null); });
	host.querySelectorAll('[data-inspector-action]').forEach(btn => btn.addEventListener('click', () => { const actionId = btn.dataset.inspectorAction; closeModal(); void runInstanceAction(actionId, inst, null); }));
	if (SG.api && typeof SG.api.getModUpdates === 'function') {
		const generation = host.dataset.modalGeneration;
		SG.api.getModUpdates(inst.id).then(data => {
			/* BUG-03: only the same modal generation + same inspector instance may write the alert. */
			if (host.hidden || host.dataset.inspector !== 'true' || host.dataset.modalGeneration !== generation || host.dataset.inspectorId !== inst.id) return;
			const n = (data && Array.isArray(data.candidates)) ? data.candidates.length : 0;
			const alert = host.querySelector('#inspectorUpdateAlert'), txt = host.querySelector('#inspectorUpdateText');
			if (!alert) return;
			if (txt) txt.textContent = n > 0 ? `${t('inspector.updates')} (${n})` : '';
			alert.hidden = n === 0;
		}).catch(() => {});
	}
	return host;
}

function wireRedesignedShell() {
	document.getElementById('btnQuickOpen')?.addEventListener('click', () => openPalette());
	document.getElementById('btnProfile')?.addEventListener('click', openAccountSwitcherSafe);
	document.getElementById('btnLangZh')?.addEventListener('click',()=>SG.setLocale('zh'));
	document.getElementById('btnLangEn')?.addEventListener('click',()=>SG.setLocale('en'));
	document.addEventListener('keydown', e => {
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
			e.preventDefault();
			if (paletteOpen) closePalette(); else openPalette();
			return;
		}
		if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && /^[1-7]$/.test(e.key || '')) {
			const host = document.getElementById('modalHost');
			if (host && !host.hidden && host.classList.contains('show')) return;
			const nav = PALETTE_VIEWS[Number(e.key) - 1]?.nav;
			if (nav) { e.preventDefault(); closePalette(false); goTo(nav); }
		}
	});
}

/* ================================================================ */
function fmtPlayTime(seconds) {
	seconds = Math.max(0, Math.floor(seconds || 0));
	if (seconds < 60) return seconds + 's';
	const m = Math.floor(seconds / 60);
	if (m < 60) return m + 'm';
	const h = Math.floor(m / 60);
	if (h < 24) return h + 'h ' + (m % 60) + 'm';
	const d = Math.floor(h / 24);
	return d + 'd ' + (h % 24) + 'h';
}

/* ---------------- Installations 页 ---------------- */
/* Mod 更新角标：进入实例页后异步检查，5 分钟缓存；不阻塞卡片渲染。 */
const instanceUpdateBadgeCache = new Map();
async function refreshInstanceModBadges(el) {
	const now = Date.now();
	const nodes = [...el.querySelectorAll('[data-instance-updates]')];
	for (const node of nodes) {
		const id = node.dataset.instanceUpdates;
		const cached = instanceUpdateBadgeCache.get(id);
		if (cached && now - cached.at < 5 * 60 * 1000) {
			node.textContent = cached.count ? t('inst.updatesAvailable', { n: cached.count }) : '';
			node.hidden = !cached.count;
			continue;
		}
		try {
			const data = await SG.api.getModUpdates(id);
			if (!node.isConnected) continue;
			const count = (data.candidates || []).length;
			instanceUpdateBadgeCache.set(id, { count, at: Date.now() });
			node.textContent = count ? t('inst.updatesAvailable', { n: count }) : '';
			node.hidden = !count;
		} catch (e) {
		}
	}
}

function instApplyModsData(el, inst, data, failed) {
	const sub = el.querySelector('#instKpiModsSub');
	const title = el.querySelector('#instRecentModsTitle');
	const sub2 = el.querySelector('#instRecentModsSub');
	const btn = el.querySelector('#instRecentModsBtn');
	const mods = Number(inst && inst.modsCount) || 0;
	if (failed) {
		if (sub) sub.textContent = t('instWorkspace.modsUnavailable');
		if (title) title.textContent = t('instWorkspace.modsUnavailable');
		if (sub2) sub2.textContent = t('instWorkspace.recentModsSub', { n: mods });
		if (btn) btn.dataset.modsAutocheck = '0';
		return;
	}
	const cands = (data && Array.isArray(data.candidates)) ? data.candidates : [];
	const n = cands.length;
	if (sub) sub.textContent = n ? t('inst.updatesAvailable', { n }) : t('instWorkspace.modsCurrent');
	if (title) title.textContent = n ? t('instWorkspace.recentModsSome', { n }) : t('instWorkspace.recentModsNone');
	if (sub2) {
		if (n && cands[0]) {
			const c = cands[0];
			sub2.textContent = `${c.fileName || ''} ${c.installedVersionNumber || '—'} → ${c.latestVersionNumber || '—'}`;
		} else sub2.textContent = t('instWorkspace.recentModsSub', { n: mods });
	}
	if (btn) btn.dataset.modsAutocheck = n ? '1' : '0';
}
async function refreshInstWorkspaceData(el, inst) {
	if (!el || !inst || currentView !== 'installations') return;
	const instId = inst.id;
	const [statsRes, modsRes] = await Promise.allSettled([
		(SG.api && typeof SG.api.getStats === 'function') ? SG.api.getStats() : Promise.resolve(null),
		(SG.api && typeof SG.api.getModUpdates === 'function') ? SG.api.getModUpdates(instId) : Promise.resolve(null),
	]);
	if (!el.isConnected || currentView !== 'installations') return;
	if (!STATE || !(STATE.instances || []).some(i => i.id === instId) || selectedInstanceId !== instId) return;
	const week = el.querySelector('#instKpiWeek');
	const weekSub = el.querySelector('#instKpiWeekSub');
	if (week && weekSub) {
		if (statsRes.status === 'fulfilled' && statsRes.value) {
			const w = instWeekStats(statsRes.value, instId);
			week.textContent = fmtPlayTime(w.seconds || 0);
			weekSub.textContent = w.found ? t('instWorkspace.weekActive', { days: w.days }) : t('instWorkspace.weekEmpty');
		} else {
			week.textContent = '—';
			weekSub.textContent = t('instWorkspace.statsUnavailable');
		}
	}
	if (modsRes.status === 'fulfilled' && modsRes.value) instApplyModsData(el, inst, modsRes.value, false);
	else instApplyModsData(el, inst, null, true);
}
function bindInstNews(el) {
	el.querySelectorAll('[data-inst-news]').forEach(btn => {
		if (btn._instNewsBound) return;
		btn._instNewsBound = true;
		btn.addEventListener('click', () => {
			const linkId = btn.dataset.linkId || '';
			const linkOk = btn.dataset.linkOk === '1';
			if (linkOk && linkId && SG.news && typeof SG.news.isFrontendAllowedNewsLinkId === 'function' && SG.news.isFrontendAllowedNewsLinkId(linkId)) {
				if (typeof SG.news.openNewsLinkWithDedup === 'function') SG.news.openNewsLinkWithDedup(linkId, btn);
			} else {
				goTo('news');
			}
		});
	});
	const retry = el.querySelector('[data-inst-news-retry]');
	if (retry && !retry._instNewsBound) {
		retry._instNewsBound = true;
		retry.addEventListener('click', async () => {
			if (retry.disabled) return;
			retry.disabled = true;
			try { await SG.news.refreshNews(); } catch (e) { /* ignore */ }
			if (currentView === 'installations') {
				const host = el.querySelector('#instNewsList');
				if (host) { host.innerHTML = instNewsHtml(); bindInstNews(el); }
			} else toast(t('news.refreshFailed'));
		});
	}
}
async function refreshInstNews(el) {
	if (!el || !el.isConnected || currentView !== 'installations') return;
	if (!SG.news || typeof SG.news.loadNews !== 'function') return;
	try { await SG.news.loadNews(); } catch (e) { /* ignore */ }
	if (!el.isConnected || currentView !== 'installations') return;
	const host = el.querySelector('#instNewsList');
	if (!host) return;
	host.innerHTML = instNewsHtml();
	bindInstNews(el);
}
function refreshInstWorkspacePage() {
	const view = document.getElementById('view-installations');
	if (!view || currentView !== 'installations') return;
	const inst = (STATE && (STATE.instances || []).find(i => i.id === selectedInstanceId)) || (STATE && STATE.instances && STATE.instances[0]) || null;
	if (!inst) return;
	void refreshInstWorkspaceData(view, inst);
	void refreshInstNews(view);
}

function bindInstallations(el) {
	el.querySelector('[data-inst-retry]')?.addEventListener('click', async e => {
		const b = e.currentTarget; if (b.disabled) return; b.disabled = true;
		try { await loadState(true); } catch (err) { /* renderInstallations 会再次给出 error 态 */ }
		await refreshInstanceSurfaces();
	});
	el.querySelector('[data-inst-go-settings]')?.addEventListener('click', () => goTo('settings'));
	const insts = (STATE && Array.isArray(STATE.instances)) ? STATE.instances : [];
	const currentInst = insts.find(i => i.id === selectedInstanceId) || insts[0] || null;
	if (currentInst) {
		const play = el.querySelector('#instBtnPlay');
		if (play) play.addEventListener('click', () => {
			if (play.classList.contains('is-launching')) return;
			if (getGameRunningPid() > 0) { void doStopGame(currentInst.id); return; }
			void doLaunch(currentInst.id, currentInst.name);
		});
		el.querySelector('#instLaunchMore')?.addEventListener('click', e => {
			if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
			openLaunchMenu(currentInst, e.currentTarget);
		});
		el.querySelector('#instMore')?.addEventListener('click', e => {
			if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
			openInstanceMenu(currentInst, e.currentTarget);
		});
		el.querySelector('#instOpenDir')?.addEventListener('click', async e => {
			const b = e.currentTarget; if (b.disabled) return; b.disabled = true;
			try { const res = await SG.api.openInstanceDirectory(currentInst.id); if (res && res.ok === false) toast(res.message || t('inst.openFolderFailed')); }
			catch (err) { toast(t('inst.openFolderFailed') + (err.message || '')); }
			finally { if (b.isConnected) b.disabled = false; }
		});
		el.querySelector('#instDetails')?.addEventListener('click', () => openInspector(currentInst.id));
		el.querySelector('#instRecentTasks')?.addEventListener('click', () => goTo('downloads'));
		el.querySelector('#instNewsMore')?.addEventListener('click', () => goTo('news'));
		el.querySelectorAll('[data-inst-act]').forEach(btn => btn.addEventListener('click', () => {
			const act = btn.dataset.instAct;
			if (act === 'details') openInspector(currentInst.id);
			else if (act === 'mods') openModManager(currentInst, { autoCheck: btn.dataset.modsAutocheck === '1' });
			else if (act === 'saves') goTo('worlds');
		}));
		el.querySelectorAll('[data-inst-tab]').forEach(btn => btn.addEventListener('click', () => {
			const k = btn.dataset.instTab;
			if (!k || k === 'overview') return;
			if (k === 'worlds' || k === 'servers') { goTo(k); return; }
			if (k === 'content') { openModManager(currentInst); return; }
			if (k === 'files') { SG.api.openInstanceDirectory(currentInst.id).catch(() => toast(t('inst.openFolderFailed'))); return; }
			if (k === 'isettings') { if (SG.instanceSettings && typeof SG.instanceSettings.open === 'function') SG.instanceSettings.open(currentInst); else openInstanceSettings(currentInst.id); return; }
		}));
		syncInstTabCounts();
		void refreshInstTabCounts();
		bindInstNews(el);
	}
	/* W-05/T1：全部实例区在首屏之下，按需渲染（IntersectionObserver；不支持时立即渲染）以减少首屏 DOM。 */
	bindInstLibrary(el);
	const libMount = el.querySelector('[data-inst-library-mount]');
	if (libMount) {
		const renderLibrary = () => {
			if (libMount.dataset.libraryRendered === '1') return;
			libMount.dataset.libraryRendered = '1';
			const insts = (STATE && Array.isArray(STATE.instances)) ? STATE.instances : [];
			libMount.innerHTML = instLibraryHtml(insts);
			bindInstLibrary(el);
		};
		if (typeof IntersectionObserver === 'function') {
			const io = new IntersectionObserver((entries) => {
				if (entries.some(en => en.isIntersecting)) { io.disconnect(); renderLibrary(); }
			}, { rootMargin: '0px 0px -120px 0px' });
			io.observe(libMount);
		} else renderLibrary();
	}
}

function bindInstLibrary(el) {
	const importInput = el.querySelector('#importFileInput');
	const importBtn = el.querySelector('#importPickBtn');
	const importStatus = el.querySelector('#importFileStatus');
	if (importInput && importBtn) {
		importBtn.addEventListener('click', () => importInput.click());
		importInput.addEventListener('change', () => {
			const f = importInput.files && importInput.files[0];
			if (importStatus) importStatus.textContent = f ? f.name : t('import.noFile');
			if (f) handleImportFiles(importInput.files);
			importInput.value = '';
		});
	}
	el.querySelector('#btnAddExisting')?.addEventListener('click', () => {
		openModal(`
			<div class="modal-title">${esc(t('inst.addExistingTitle'))}</div>
			<div style="font-size:12px;color:var(--muted,#8b91a1);margin-bottom:10px">${esc(t('inst.addExistingHint'))}</div>
			<div class="modal-field"><span class="modal-label">${esc(t('inst.addExistingDirLabel'))}</span><input class="modal-input" id="mRegDir" placeholder="${esc(t('inst.addExistingDirPlaceholder'))}"></div>
			<div class="modal-field"><span class="modal-label">${esc(t('inst.addExistingNameLabel'))}</span><input class="modal-input" id="mRegName"></div>
			<div class="modal-actions">
				<button class="modal-btn ghost" id="mCancel">${esc(t('common.cancel'))}</button>
				<button class="modal-btn primary" id="mOk">${esc(t('inst.addExistingSubmit'))}</button>
			</div>`);
		document.getElementById('mCancel').onclick = closeModal;
		document.getElementById('mOk').onclick = async () => {
			const dir = (document.getElementById('mRegDir').value || '').trim();
			const nm = (document.getElementById('mRegName').value || '').trim();
			if (!dir) { toast(t('inst.addExistingDirRequired')); return; }
			try {
await SG.api.registerInstance(dir, nm);
				closeModal();
				await loadState(true);
				await refreshInstanceSurfaces();
				toast(t('inst.addExistingAdded'));
			} catch (err) { toast(t('inst.addExistingFailed') + (err.message || t('common.unknownError'))); }
		};
	});
	el.querySelector('#btnNewInstall')?.addEventListener('click', async () => {
		let localVersions = [];
		try { const vs = await SG.api.getVersions(); localVersions = vs.local || []; } catch (e) { /* ignore */ }
		const noVersions = !localVersions.length;
		const isSnapshot = v => /(?:w\d+[a-z]$|snapshot|pre\d|rc\d)/i.test(String(v || ''));
		const releaseVersions = localVersions.filter(v => !isSnapshot(v));
		const snapshotVersions = localVersions.filter(isSnapshot);
		const opts = noVersions
			? `<option value="" disabled selected>${esc(t('inst.noVersionsHint'))}</option>`
			: `${releaseVersions.length ? `<optgroup label="${esc(t('inst.releaseGroup'))}">${releaseVersions.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join('')}</optgroup>` : ''}${snapshotVersions.length ? `<optgroup label="${esc(t('inst.snapshotGroup'))}">${snapshotVersions.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join('')}</optgroup>` : ''}`;
		const suggestedName = () => {
			const v = document.getElementById('mInstVer')?.value || '';
			if (!v) return '';
			const preset = document.querySelector('input[name="preset"]:checked')?.value || 'vanilla';
			if (preset === 'modded') {
				const loader = document.getElementById('mLoaderType')?.value || 'Fabric';
				return `${v} ${loader}`;
			}
			if (preset === 'smooth') return SG.locale === 'en' ? `${v} Optimized` : `${v} 流畅优化`;
			return SG.locale === 'en' ? `${v} Vanilla` : `${v} 原版`;
		};
		const dedupeName = base => {
			const taken = (STATE.instances || []).map(i => i.name);
			if (!taken.includes(base)) return base;
			for (let i = 2; i < 1000; i++) {
				const candidate = `${base} (${i})`;
				if (!taken.includes(candidate)) return candidate;
			}
			return base;
		};
		openModal(`
			<div class="modal-title">${esc(t('inst.createTitle'))}</div>
			<div class="modal-field"><span class="modal-label">${esc(t('inst.nameLabel'))}</span><input class="modal-input" id="mInstName" placeholder="${esc(t('inst.namePlaceholder'))}"></div>
			<div class="modal-field"><span class="modal-label">${esc(t('inst.versionLabel'))}</span><select class="modal-select" id="mInstVer" ${noVersions ? 'data-no-versions="1"' : ''}>${opts}</select>
			${noVersions ? `<button class="modal-btn ghost" id="mGoDownload" type="button">${esc(t('inst.goDownload'))}</button>` : ''}</div>
			<div class="modal-field"><span class="modal-label">${esc(t('inst.presetTitle'))}</span>
				<div class="preset-cards">
					<label class="preset-card"><input type="radio" name="preset" value="vanilla" checked><span>${esc(t('inst.presetVanilla'))}</span></label>
					<label class="preset-card"><input type="radio" name="preset" value="smooth"><span>${esc(t('inst.presetSmooth'))}</span></label>
					<label class="preset-card"><input type="radio" name="preset" value="modded"><span>${esc(t('inst.presetModded'))}</span></label>
				</div>
				<div class="modal-hint">${esc(t('inst.presetHint'))}</div>
			</div>
			<div class="modal-field" id="mLoaderField" hidden>
				<span class="modal-label">${esc(t('inst.loaderLabel'))}</span>
				<div class="iset-grid">
					<select class="modal-select" id="mLoaderType">
						<option value="Fabric">Fabric</option>
						<option value="Forge">Forge</option>
						<option value="NeoForge">NeoForge</option>
						<option value="Quilt">Quilt</option>
					</select>
					<select class="modal-select" id="mLoaderVersion"><option value="">${esc(t('inst.loaderLatest'))}</option></select>
				</div>
				<div class="modal-hint">${esc(t('inst.loaderHint'))}</div>
			</div>
			<div class="modal-actions">
				<button class="modal-btn ghost" id="mCancel">${esc(t('common.cancel'))}</button>
				<button class="modal-btn primary" id="mOk">${esc(t('inst.create'))}</button>
			</div>`);
		document.getElementById('mCancel').onclick = closeModal;
		const goDownload = document.getElementById('mGoDownload');
		if (goDownload) goDownload.onclick = () => { closeModal(); SG.goTo('downloads'); };
		const nameInput = document.getElementById('mInstName');
		const versionSelect = document.getElementById('mInstVer');
		let lastNameSuggestion = '';
		const fillSuggestedName = () => {
			const suggestion = suggestedName();
			if (suggestion && (!nameInput.value.trim() || nameInput.value.trim() === lastNameSuggestion)) {
				nameInput.value = suggestion;
			}
			lastNameSuggestion = suggestion;
		};
		versionSelect.addEventListener('change', fillSuggestedName);
		const loaderField = document.getElementById('mLoaderField');
		const loaderType = document.getElementById('mLoaderType');
		const loaderVersion = document.getElementById('mLoaderVersion');
		let loaderRequest = 0;
		const loadLoaderVersions = async () => {
			if (!loaderType || !loaderVersion || loaderField.hidden) return;
			const token = ++loaderRequest;
			const version = versionSelect.value;
			loaderVersion.innerHTML = `<option value="">${esc(t('inst.loaderLatest'))}</option>`;
			if (!version) return;
			try {
				const list = await SG.api.getLoaders(loaderType.value, version);
				if (token !== loaderRequest) return;
				loaderVersion.innerHTML = `<option value="">${esc(t('inst.loaderLatest'))}</option>` +
					(list || []).map(v => `<option value="${esc(v.version)}">${esc(v.version)}${v.stable ? '' : ' (beta)'}</option>`).join('');
			} catch (e) {
				if (token !== loaderRequest) return;
				loaderVersion.innerHTML = `<option value="">${esc(t('inst.loaderVersionFailed'))}</option>`;
			}
		};
		const syncPreset = () => {
			const preset = document.querySelector('input[name="preset"]:checked')?.value || 'vanilla';
			loaderField.hidden = preset !== 'modded';
			if (!loaderField.hidden) void loadLoaderVersions();
			fillSuggestedName();
		};
		document.querySelectorAll('input[name="preset"]').forEach(r => r.addEventListener('change', syncPreset));
		loaderType?.addEventListener('change', () => { void loadLoaderVersions(); fillSuggestedName(); });
		versionSelect.addEventListener('change', () => { if (!loaderField.hidden) void loadLoaderVersions(); });
		syncPreset();
		fillSuggestedName();
		document.getElementById('mOk').onclick = async () => {
			const name = dedupeName(nameInput.value.trim() || suggestedName() || t('inst.defaultLabel'));
			const version = versionSelect.value;
			if (!version) { toast(t('inst.versionRequired')); return; }
			const preset = document.querySelector('input[name="preset"]:checked')?.value || 'vanilla';
			const wantLoader = preset === 'modded';
			const chosenLoader = wantLoader ? (loaderType.value || 'Fabric') : '';
			const chosenLoaderVersion = wantLoader ? (loaderVersion.value || '') : '';
			closeModal();
			toast(t('inst.creating', { name }));
			try {
				const created = await SG.api.createInstance({ name, version });
				if (wantLoader) {
					toast(t('inst.installingLoader', { loader: chosenLoader }));
					try {
						await SG.api.installLoader(created.id, chosenLoader, chosenLoaderVersion);
						toast(t('inst.loaderInstalled', { loader: chosenLoader }));
					} catch (loaderErr) {
						toast(t('inst.loaderInstallFailed') + (loaderErr.message || t('common.unknownError')));
					}
				}
await loadState(true);
				await refreshInstanceSurfaces();
				toast(t('inst.created') + ' ' + t('inst.createdHint'));
			} catch (e) { toast(t('inst.createFailed') + (e.message || t('common.unknownError'))); }
		};
	});
	el.querySelectorAll('[data-play]').forEach(b => {
		b.addEventListener('click', e => {
			e.stopPropagation();
			const inst = (STATE.instances || []).find(i => i.id === b.dataset.play);
			doLaunch(b.dataset.play, inst ? inst.name : t('inst.defaultLabel'));
		});
	});
	el.querySelectorAll('[data-more]').forEach(b => {
		b.addEventListener('click', e => {
			e.stopPropagation();
			const id = b.dataset.more;
			const inst = (STATE.instances || []).find(i => i.id === id);
			if (!inst) return;
			openInstanceMenu(inst, b);
		});
	});
	el.querySelectorAll('[data-mods]').forEach(b => b.addEventListener('click', e => {
		e.stopPropagation(); const inst = (STATE.instances || []).find(i => i.id === b.dataset.mods); if (inst) openModManager(inst);
	}));
	el.querySelectorAll('[data-folder]').forEach(b => b.addEventListener('click', async e => {
		e.stopPropagation();
		const inst = (STATE.instances || []).find(i => i.id === b.dataset.folder);
		if (!inst) return;
		b.disabled = true;
		try {
			const res = await SG.api.openInstanceDirectory(inst.id);
			if (!res.ok) toast(res.message || t('inst.openFolderFailed'));
		} catch (err) {
			toast(t('inst.openFolderFailed') + (err.message || ''));
		} finally { if (b.isConnected) b.disabled = false; }
	}));
	el.querySelectorAll('[data-instance-updates]').forEach(b => b.addEventListener('click', e => {
		e.stopPropagation();
		const inst = (STATE.instances || []).find(i => i.id === b.dataset.instanceUpdates);
		if (inst) openModManager(inst, { autoCheck: true });
	}));
	void refreshInstanceModBadges(el);
	el.querySelectorAll('.inst-card').forEach(card => {
		card.addEventListener('click', async e => {
			if (e.target.closest('[data-play],[data-more],[data-mods],[data-folder]')) return;
			const id = card.dataset.inst;
			if (!id || id === selectedInstanceId) return;
			selectedInstanceId = id;
			persistSelectedInstance(id);
			await refreshInstanceSurfaces();
		});
	});
}

/* ---------------- Skins 页 ---------------- */
/* M1-3 第三步后段：皮肤视图已整体拆至 js/skins.js（SG.skins）。
   activeSkinViewer 的生命周期也归 skins.js 所有，本文件不再持有该变量；
   需要销毁时调用 SG.skins.dispose()（goTo 切走、invalidate 两处）。 */
function bindSkins(el) { return SG.skins.bind(el); }

/* ---------------- Settings 页 ----------------
   M1-3 第三步收尾：本视图已整体拆至 js/settings.js（SG.settings）。
   与 content 的差别：settings 没有导航级状态，它读写的是 STATE.config 的属性，
   所以注入的是 getState() 取值函数（STATE 是对象引用，改属性作用于同一对象）。
   设置页内部 6 处「改完整页刷新」抽成了模块内的 rerenderInPlace()。
   下列薄委托保留旧名字，供 VIEWS 路由表、openAiManage 的回调与 SG.__test__ 使用。
   ---- 未拆：Settings 更新区（updateMonitor 等）仍在本文件，其后紧接。 --- */
async function renderSettings() { return SG.settings.render(); }
function bindSettings(el) { return SG.settings.bind(el); }

/* ---------------- Settings 更新区 ---------------- */
let updateMonitor = null;
let latestUpdateInfo = null;

function renderUpdateNotice(result) {
	if (!result || result.error) return;
	latestUpdateInfo = result.enabled && result.updateAvailable ? result : null;
	if (SG.island && typeof SG.island.setUpdateState === 'function') {
		SG.island.setUpdateState(latestUpdateInfo);
	}
	let banner = document.getElementById('updateNotice');
	if (!latestUpdateInfo) { if (banner) banner.remove(); return; }
	if (!banner) {
		const main = document.querySelector('.workspace-main');
		if (!main) return;
		banner = document.createElement('button');
		banner.type = 'button';
		banner.id = 'updateNotice';
		banner.className = 'update-notice';
		banner.addEventListener('click', () => showUpdateAnnouncement(latestUpdateInfo));
		main.insertBefore(banner, document.getElementById('contentPanel'));
	}
	banner.textContent = t('set.updateNotice', { ver: result.latestVersion });
}

function showUpdateAnnouncement(result) {
	const host = document.getElementById('modalHost');
	if (!result || !host || !host.hidden || document.hidden) return false;
	const notesUrl = (() => {
		try {
			const u = new URL(result.releaseNotesUrl || '');
			return u.protocol === 'https:' && !u.username && !u.password ? u.toString() : '';
		} catch (e) { return ''; }
	})();
	openModal(`<div class="modal-title">${esc(t('set.updateAvailable', { ver: result.latestVersion }))}</div>
		<p class="page-sub">${esc(t('set.updateFromVersion', { ver: result.currentVersion }))}</p>
		${result.publishedAt ? `<p class="page-sub">${esc(t('set.updatePublished', { date: result.publishedAt }))}</p>` : ''}
		<div class="update-release-label">${esc(t('set.releaseNotes'))}</div>
		<div class="update-release-notes">${esc(result.notes || t('set.noReleaseNotes'))}</div>
		${notesUrl ? `<p class="page-sub"><button class="onboarding-link" id="updateNotesLink" type="button">${esc(t('set.updateNotesLink'))}</button></p>` : ''}
		<div class="modal-actions"><button class="modal-btn ghost" id="updateLater">${esc(t('set.updateLater'))}</button>
		<button class="modal-btn primary" id="updateOpenSettings">${esc(t('set.updateOpenSettings'))}</button></div>`);
	document.getElementById('updateLater').onclick = closeModal;
	const notesLink = document.getElementById('updateNotesLink');
	if (notesLink && notesUrl) notesLink.onclick = () => { try { window.open(notesUrl, '_blank', 'noopener,noreferrer'); } catch (e) { /* ignore */ } };
	document.getElementById('updateOpenSettings').onclick = async () => {
		closeModal();
		await goTo('settings');
		document.getElementById('btnCheckUpdate')?.click();
	};
	return true;
}

function startUpdateMonitor() {
	if (updateMonitor || SG.apiMode !== 'live' || !SG.createUpdateMonitor) return;
	updateMonitor = SG.createUpdateMonitor({
		check: () => SG.api.checkUpdate(),
		onResult: renderUpdateNotice,
		notify: showUpdateAnnouncement,
	});
	updateMonitor.start();
	window.addEventListener('pagehide', () => updateMonitor.stop(), { once: true });
}

function addUpdateBindings(el) {
	initUpdateSection(el);
	el.querySelector('#btnCheckUpdate')?.addEventListener('click', async () => {
		const btn = el.querySelector('#btnCheckUpdate');
		const statusEl = el.querySelector('#updateStatus');
		const verEl = el.querySelector('#updateCurVer');
		if (!btn || btn.disabled) return;
		btn.disabled = true;
		const oldText = btn.textContent;
		btn.textContent = '…';
		try {
			const r = await (updateMonitor ? updateMonitor.check({ notify: false }) : SG.api.checkUpdate());
			renderUpdateNotice(r);
			if (verEl && r.currentVersion) verEl.textContent = r.currentVersion;
			if (!r.enabled) { if (statusEl) statusEl.textContent = t('set.updateNotConfigured'); return; }
			if (r.error) { if (statusEl) statusEl.textContent = '❌ ' + r.error; return; }
			if (!r.updateAvailable) {
				if (statusEl) statusEl.textContent = '✅ ' + t('set.upToDate');
			} else {
				if (!statusEl) return;
				statusEl.innerHTML = `
					<div class="update-available">
						<span class="update-title">${esc(t('set.updateAvailable', { ver: r.latestVersion }))}</span>
						<div class="update-release-label">${esc(t('set.releaseNotes'))}</div>
						<div class="update-notes">${esc(r.notes || t('set.noReleaseNotes'))}</div>
						<button class="setting-btn" id="btnDownloadUpdate">${esc(t('set.downloadUpdate'))}</button>
					</div>`;
				el.querySelector('#btnDownloadUpdate')?.addEventListener('click', async () => {
					const db = el.querySelector('#btnDownloadUpdate');
					if (db) { db.disabled = true; db.textContent = '…'; }
					try {
						await SG.api.startUpdateDownload();
						pollUpdateProgress(el, { progress: 0 });
					} catch (e) {
						if (statusEl) statusEl.textContent = '❌ ' + (e.message || '');
					}
				});
			}
		} catch (e) {
			if (statusEl) statusEl.textContent = '❌ ' + t('set.updateCheckFailed') + (e.message || '');
		} finally {
			btn.disabled = false;
			btn.textContent = oldText;
		}
	});
}

function initUpdateSection(el) {
	const verEl = el.querySelector('#updateCurVer');
	const statusEl = el.querySelector('#updateStatus');
	if (!statusEl) return;
	SG.api.getUpdateStatus().then(s => {
		if (!s) return;
		if (verEl && s.currentVersion) verEl.textContent = s.currentVersion;
		renderUpdateTrust(el, s);
		if (s.state === 'downloading') pollUpdateProgress(el, s);
		else if (s.state === 'completed') renderUpdateReady(el, s);
		else if (s.state === 'failed') statusEl.textContent = '❌ ' + (s.error || t('set.updateCheckFailed'));
	}).catch(() => {});
}

function renderUpdateTrust(el, s) {
	const host = el.querySelector('#updateTrust');
	if (!host) return;
	const parts = [];
	const last = s.lastApplyResult;
	if (last && last.applied === false) {
		parts.push(
			`<div class="update-warn">⚠️ ${esc(t('set.lastApplyFailed', { result: last.result || 'unknown' }))}` +
			`${last.version ? ' · ' + esc(t('set.lastApplyVersion', { version: last.version })) : ''}` +
			`<div class="update-warn-hint">${esc(t('set.lastApplyFailedHint'))}</div></div>`);
	}
	if (s.trustNote) {
		parts.push(`<div class="update-trust">${esc(t('set.updateTrustNote', { note: s.trustNote }))}</div>`);
	}
	host.innerHTML = parts.join('');
}

function renderUpdateReady(el, s) {
	const statusEl = el.querySelector('#updateStatus');
	if (!statusEl) return;
	statusEl.innerHTML = `
		<div class="update-available">
			<span class="update-title">${esc(t('set.updateDownloaded'))}${s.version ? ' v' + esc(s.version) : ''}</span>
			<button class="setting-btn" id="btnApplyUpdate">${esc(t('set.restartToApply'))}</button>
		</div>`;
	el.querySelector('#btnApplyUpdate')?.addEventListener('click', () => {
		SG.api.applyUpdate().then(r => {
			toast((r && r.message) || t('set.updateReady'));
		}).catch(e => toast(t('set.updateCheckFailed') + (e.message || '')));
	});
}

function pollUpdateProgress(el, s) {
	const statusEl = el.querySelector('#updateStatus');
	if (!statusEl) return;
	const pct = Math.round((s.progress || 0) * 100);
	statusEl.innerHTML = `<div class="update-downloading">${esc(t('set.downloading', { pct }))}</div>`;
	const timer = setInterval(async () => {
		try {
			const st = await SG.api.getUpdateStatus();
			const se = el.querySelector('#updateStatus');
			if (!se) { clearInterval(timer); return; }
			if (st.state === 'downloading') {
				se.textContent = t('set.downloading', { pct: Math.round((st.progress || 0) * 100) });
			} else {
				clearInterval(timer);
				if (st.state === 'completed') renderUpdateReady(el, st);
				else se.textContent = '❌ ' + (st.error || t('set.updateCheckFailed'));
			}
		} catch (e) { clearInterval(timer); }
	}, 1000);
}

/* ================================================================
   窗口控制 + 拖拽
   ================================================================ */
function wireWindowControls() {
	document.getElementById('btnMinimize')?.addEventListener('click', () => {
		if (NATIVE_SHELL) sendNative({ type: 'window-control', action: 'minimize' });
	});
	document.getElementById('btnMaximize')?.addEventListener('click', () => {
		if (NATIVE_SHELL) sendNative({ type: 'window-control', action: 'toggle-maximize' });
	});
	document.getElementById('btnClose')?.addEventListener('click', () => {
		if (NATIVE_SHELL) sendNative({ type: 'window-control', action: 'close' });
	});

	const bar = document.getElementById('titleBar');
	if (bar) {
		let drag = null;
		bar.addEventListener('pointerdown', e => {
			if (e.button !== 0 || e.target.closest('button')) return;
			drag = { sx: e.clientX, sy: e.clientY, started: false };
			try { bar.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
		});
		bar.addEventListener('pointermove', e => {
			if (!drag) return;
			if (!drag.started && (Math.abs(e.clientX - drag.sx) > 4 || Math.abs(e.clientY - drag.sy) > 4)) {
				drag.started = true;
				if (NATIVE_SHELL) sendNative({ type: 'drag-start' });
			}
			if (drag.started && NATIVE_SHELL) sendNative({ type: 'drag-move' });
		});
		const end = () => { if (drag && drag.started && NATIVE_SHELL) sendNative({ type: 'drag-end' }); drag = null; };
		bar.addEventListener('pointerup', end);
		bar.addEventListener('pointercancel', end);
		bar.addEventListener('dblclick', () => { if (NATIVE_SHELL) sendNative({ type: 'window-control', action: 'toggle-maximize' }); });
	}
}

/* ================================================================
   侧栏账户
   ================================================================ */
function refreshSidebarAccount() {
	const acc = ACCOUNTS.find(a => a.selected) || ACCOUNTS[0];
	if (!acc) {
		const name = document.getElementById('profileName'), status = document.getElementById('profileStatus');
		if (name) name.textContent = t('shell.notSignedIn');
		if (status) status.textContent = t('sidebar.offlineMode');
		return;
	}
	const nameEl = document.getElementById('profileName');
	if (nameEl) nameEl.textContent = acc.userName || 'Player';
	const statusEl = document.getElementById('profileStatus');
	if (statusEl) statusEl.textContent = acc.type === 'microsoft' ? t('sidebar.microsoft') : acc.type === 'authlib' ? t('sidebar.authlib') : t('sidebar.offlineMode');
	const avatarEl = document.getElementById('profileAvatar');
	if (avatarEl) {
		const style = getComputedStyle(avatarEl);
		const size = Math.floor(parseFloat(style.width) - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth));
		avatarEl.innerHTML = faceThumb(size, acc.skins && acc.skins[0]);
	}
}

/* ================================================================
   初始化
   ================================================================ */
function wireNav() {
	document.getElementById('navigation')?.addEventListener('click', e => {
		const item = e.target.closest('.nav-item');
		if (!item || !item.dataset.nav || item.dataset.nav === currentView) return;
		goTo(item.dataset.nav);
	});
	window.addEventListener('resize', () => { try { syncNavGlider(); } catch (e) { /* decorative only */ } });
}

SG.onLocaleChange = () => {
	if (SG.applyStaticI18n) SG.applyStaticI18n(document);
	refreshSidebarAccount();
	if (latestUpdateInfo) renderUpdateNotice(latestUpdateInfo);
	if (SG.refreshDownloadPill) SG.refreshDownloadPill();
	if (SG.island && typeof SG.island.refreshLocale === 'function') SG.island.refreshLocale();
	Object.keys(VIEWS).forEach(invalidate);
	if (currentView) {
		const nav = currentView;
		currentView = null; // 强制 goTo 重新渲染
		goTo(nav);
	}
};

async function init() {
	const bootNavSeq = navSeq;
	/* T1：首帧只布局顶栏，侧栏在首屏渲染完成后下一帧再显示，避免首帧一次性布局全部外壳文本形成长任务。 */
	const revealBootSidebar = () => {
		const bootBody = document.body;
		if (!bootBody || !bootBody.classList || !bootBody.classList.contains('sidebar-boot-pending')) return;
		const reveal = () => { if (bootBody.classList.contains('sidebar-boot-pending')) bootBody.classList.remove('sidebar-boot-pending'); };
		if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(reveal));
		else setTimeout(reveal, 0);
	};
	setTimeout(revealBootSidebar, 400);
	wireWindowControls();
	wireRedesignedShell();
	wireNav();
	wirePointerEffects();
	wireUiSound();
	startUpdateMonitor();
	document.documentElement.setAttribute('lang', SG.locale === 'zh' ? 'zh-CN' : 'en');
	if (SG.applyStaticI18n) SG.applyStaticI18n(document);
	loadAccounts().then(refreshSidebarAccount).catch(() => {});
	const startNav = (location.hash || '').replace('#', '');
	/* W-05：无 hash / #home / 未知 hash 一律落默认工作台 installations。 */
	const targetNav = resolveView(startNav) || DEFAULT_VIEW;
	/* N-02：冷启在主题恢复/状态读取 await 前先露出空视图，由 CSS :empty 骨架占位，state 返回后即被真实内容替换 */
	{ const bootView = document.getElementById('view-' + targetNav); if (bootView && !bootView.dataset.rendered) bootView.hidden = false; }
	if (startNav === 'content') {
		try { await loadState(); } catch (e) { /* loadState 内部已降级 */ }
	}
	if (SG.glass && typeof SG.glass.apply === 'function') {
		SG.glass.apply();
	}
	if (SG.themeStudio && typeof SG.themeStudio.restoreOnBoot === 'function') {
		await SG.themeStudio.restoreOnBoot();
	}
	if (SG.island && typeof SG.island.mount === 'function') {
		SG.island.mount();
	}
	/* 启动期（如主题恢复 await）用户可能已经点了导航；启动导航不得覆盖用户导航并留下加载占位。 */
	if (navSeq === bootNavSeq) {
		if (targetNav === 'downloads') void goTo(targetNav);
		else await goTo(targetNav);
	}
	revealBootSidebar();
	window.addEventListener('hashchange', () => {
		const raw = (location.hash || '').replace('#', '');
		const nav = resolveView(raw) || DEFAULT_VIEW;
		if (nav !== currentView) goTo(nav);
		else if (raw !== nav) { try { history.replaceState(null, '', '#' + nav); } catch (e) { /* file:// 下忽略 */ } }
	});
	wireDragImport();
}

/* ---------------- 拖拽导入整合包 ---------------- */
function isModDrawerDropTarget(e) {
	const target = e.target;
	if (!target || !target.closest) return false;
	return !!(target.closest('#modalHost[data-drawer="true"] #modWorkspace')
		|| target.closest('#modalHost[data-drawer="true"] #packWorkspace'));
}

function isPackDrawerDropTarget(e) {
	const target = e.target;
	return !!(target && target.closest && target.closest('#modalHost[data-drawer="true"] #packWorkspace'));
}

function wireDragImport() {
	let counter = 0;
	window.addEventListener('dragenter', (e) => {
		e.preventDefault();
		if (isModDrawerDropTarget(e)) { counter = 0; hideDropOverlay(); return; }
		counter++;
		showDropOverlay();
	});
	window.addEventListener('dragover', (e) => {
		e.preventDefault();
		if (isModDrawerDropTarget(e)) { counter = 0; hideDropOverlay(); }
	});
	window.addEventListener('dragleave', (e) => {
		e.preventDefault();
		if (--counter <= 0) { counter = 0; hideDropOverlay(); }
	});
	window.addEventListener('drop', (e) => {
		e.preventDefault();
		counter = 0;
		hideDropOverlay();
		const files = e.dataTransfer && e.dataTransfer.files;
		if (isPackDrawerDropTarget(e)) return;
		if (isModDrawerDropTarget(e) && (!files || !files.length || /\.jar$/i.test(files[0].name || ''))) return;
		if (!files || !files.length) return;
		handleImportFiles(files);
	});
}

function showDropOverlay() {
	let el = document.getElementById('dropOverlay');
	if (!el) {
		el = document.createElement('div');
		el.id = 'dropOverlay';
		el.className = 'drop-overlay';
		el.innerHTML = `<div class="drop-box"><div class="drop-icon">📦</div><div class="drop-text">${esc(t('import.dropHint'))}</div></div>`;
		document.body.appendChild(el);
	}
	el.classList.add('active');
}

function hideDropOverlay() {
	const el = document.getElementById('dropOverlay');
	if (el) el.classList.remove('active');
}

async function handleImportFiles(files) {
	const file = files[0];
	if (!file) return;
	const okExt = /\.(zip|mrpack|mcm)$/i;
	if (!okExt.test(file.name)) {
		toast(t('import.badType'));
		return;
	}
	const ext = (file.name.match(/\.([^.]+)$/) || [])[1]?.toLowerCase() || '';
	const sourceLabel = ext === 'mrpack' ? t('import.sourceModrinth')
		: ext === 'mcm' ? t('import.sourceMcm')
		: t('import.sourceZip');
	openModal(`
		<div class="modal-title">${esc(t('import.importing', { name: file.name }))}</div>
		<div class="page-sub">${esc(t('import.importingSub'))} · ${esc(sourceLabel)}</div>
		<div class="loading-state" style="padding:16px">${esc(t('common.loading'))}</div>
		<div class="modal-actions">
			<button class="modal-btn ghost" id="impCancel">${esc(t('import.cancel'))}</button>
			<button class="modal-btn" id="impClose">${esc(t('common.close'))}</button>
		</div>
	`);
	document.getElementById('impClose').onclick = closeModal;
	const operationId = (window.crypto && crypto.randomUUID) ? crypto.randomUUID().replace(/-/g, '') : ('imp' + Date.now() + Math.random().toString(36).slice(2));
	let cancelRequested = false;
	let cancelConfirmed = false;
	const cancelBtn = document.getElementById('impCancel');
	if (cancelBtn) {
		cancelBtn.onclick = async () => {
			if (cancelRequested) return;
			cancelRequested = true;
			cancelBtn.disabled = true;
			cancelBtn.textContent = t('import.cancelling');
			try {
				const r = await SG.api.cancelImport(operationId);
				if (r && r.cancelled === true) { cancelConfirmed = true; toast(t('import.cancelled')); }
				else { toast(t('import.cancelRecorded')); }
			} catch (e) {
				toast(t('import.cancelFailed') + ((e && e.message) || ''));
			}
		};
	}
	try {
		const CHUNK_THRESHOLD = 18 * 1024 * 1024;
		let res;
		if (file.size >= CHUNK_THRESHOLD) {
			const pct = document.getElementById('impProgress');
			res = await SG.api.importInstanceChunked(file, operationId, (received, total) => {
				if (pct) { pct.textContent = Math.round((received / total) * 100) + '%'; }
			});
		} else {
			const b64 = await readFileAsBase64(file);
			res = await SG.api.importInstance(file.name, b64, operationId);
		}
		toast(t('import.done', { name: res.name || file.name }));
		closeModal();
		await loadState(true);
		selectedInstanceId = res.instanceId || selectedInstanceId;
		await refreshInstanceSurfaces();
	} catch (err) {
		if ((err && err.cancelled) || cancelConfirmed) {
			toast(t('import.cancelled'));
			const stc = document.querySelector('.modal .loading-state');
			if (stc) stc.textContent = t('import.cancelledHint');
			return;
		}
		const why = (err && err.message) || t('common.unknownError');
		const failedText = t('import.failed') + why + (cancelRequested ? ' ' + t('import.outcomeUnconfirmed') : '');
		toast(failedText);
		const st = document.querySelector('.modal .loading-state');
		if (st) st.textContent = failedText;
	}
}

function readFileAsBase64(file) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => {
			const str = String(reader.result || '').replace(/^data:[^;]+;base64,/, '');
			resolve(str);
		};
		reader.onerror = () => reject(reader.error || new Error('读取文件失败'));
		reader.readAsDataURL(file);
	});
}

/* P1-6 第二阶段：viewsRender / worldsServers / launchLifecycle 单向注入（在全部 launcher 依赖定义之后、运行期调用之前）。 */
SG.viewsRender.wire({ t, esc, toast, openModal, closeModal, doLaunch, fmtPlayTime, goTo, loadState, refreshInstanceSurfaces, getState: () => STATE, getAccounts: () => ACCOUNTS, getSelectedInstanceId: () => selectedInstanceId, setSelectedInstanceId: v => { selectedInstanceId = v; }, getCurrentView: () => currentView, getNavSeq: () => navSeq });
SG.worldsServers.wire({ t, esc, uiText, uiIcon, uiSearch, toast, openModal, closeModal, appConfirm, doLaunch, bindListSearch, goTo, invalidate, renderWorldsView, renderServersView, syncInstTabCounts, navigationCounts, getState: () => STATE, getSelectedInstanceId: () => selectedInstanceId, getCurrentView: () => currentView });
SG.launchLifecycle.wire({ t, esc, toast, openModal, closeModal, registerModalAborter, openAiDiagnose, sendNative, NATIVE_SHELL, loadState, loadAccounts, refreshSidebarAccount, openAccountSwitcherSafe, isUsablePlayerName, getState: () => STATE, getSelectedInstanceId: () => selectedInstanceId, getAccounts: () => ACCOUNTS, getCurrentView: () => currentView });

/* P1-6：三个模块单向注入（位于全部 launcher 依赖定义之后、运行期调用之前）。 */
SG.modalHub.wire({ closeMenuPanel, closePalette, esc, t });
SG.diagnostics.wire({ t, esc, uiIcon, uiText, toast, openModal, closeModal, appConfirm, registerModalAborter, unregisterModalAborter, bindSettings, renderSettings, invalidate, extractApiErrorMessage, getInstanceLastExitCode, isSafeGraphicsFixPath, getState: () => STATE, getSelectedInstanceId: () => selectedInstanceId });
SG.modsPacks.wire({ t, esc, uiIcon, uiText, toast, openModal, closeModal, focusModalInitial, invalidate, loadState, openRecoveryPanel, refreshInstanceSurfaces, syncInstTabCounts, getState: () => STATE, registerModalAborter, unregisterModalAborter, appConfirm, closeMenuPanel, setDecisionCleanup: SG.modalHub.setDecisionCleanup, clearDecisionCleanup: SG.modalHub.clearDecisionCleanup });

/* M1-3：新闻子系统已拆至 js/news.js（SG.news）。本文件加载在其后，news.js
 * 加载期无法引用 IIFE 内部函数，故在任何渲染发生前把基础设施单向注入给它。
 * 缺失注入时新闻交互为空操作（不会抛错），渲染依赖的 SG.news 本体缺失则直接抛错暴露接线问题。 */
SG.news.__wire({
	toast,
	openModal,
	closeModal,
	goTo,
	currentView: () => currentView,
});

/* M1-3 第三步：下载中心已拆至 js/downloads.js（SG.downloads），同样在加载期
 * 无法引用本 IIFE 内部函数，故在任何渲染发生前把基础设施单向注入。
 * navigationCounts 传的是**对象引用**，downloads.js 写入的下载计数会直接反映到
 * 本文件的 updateShell，与拆分前是同一份数据。 */
SG.downloads.__wire({
	toast,
	currentView: () => currentView,
	goTo,
	navigationCounts,
	refreshState: () => loadState(true),
	getSelectedInstanceId: () => selectedInstanceId,
	getState: () => STATE,
	selectInstance: id => { if (id) { selectedInstanceId = id; persistSelectedInstance(id); invalidate('home'); invalidate('installations'); syncSidebarInstances(); } },
	confirm: (msg) => (typeof confirm === 'function' ? confirm(msg) : true),
	confirmAction: (opts) => appConfirm(opts),
});

if (SG.playtime && typeof SG.playtime.__wire === 'function') SG.playtime.__wire({
	goTo,
	selectInstance: async id => { if (id) await SG.selectInstance(id); },
});

/* M1-3 第三步后段：皮肤视图已拆至 js/skins.js（SG.skins）。同样的单向注入。
 * accounts 传的是**取值函数**而不是数组本身：launcher 的 loadAccounts 会整体替换
 * ACCOUNTS 变量（不能传引用），取函数保证 skins 每次拿到的是最新一份。
 * invalidate/goTo 用于"应用皮肤后刷新本页"，与拆分前是同一组调用。 */
SG.skins.__wire({
	toast,
	currentView: () => currentView,
	accounts: () => ACCOUNTS,
	loadAccounts,
	invalidate,
	goTo,
});

/* M1-3 第三步收尾：资源库已拆至 js/content.js（SG.content）。
 * ★ 本视图的注入面与其它视图不同：contentPageGen / contentDebTimer 的**所有权仍在
 *   本文件**（goTo 是唯一写者），所以这里注入的是**访问器**而不是值：
 *     pageGen:      () => contentPageGen      —— content.js 只读，用于代际校验
 *     setDebounce:  (fn, ms) => {...}         —— 挂 debounce；先清旧再挂新，
 *                                                句柄写入本文件的 contentDebTimer，
 *                                                这样 goTo 切走时才能清掉它
 *   STATE / stateLoadFailedLast / selectedInstanceId 同样传取值函数：它们都会被
 *   本文件整体重新赋值，传快照会拿到过期值。 */
SG.content.__wire({
	toast,
	getState: () => STATE,
	loadState,
	selectedInstanceId: () => selectedInstanceId,
	stateLoadFailedLast: () => stateLoadFailedLast,
	pageGen: () => contentPageGen,
	setDebounce: (fn, ms) => {
		if (contentDebTimer !== null) { clearTimeout(contentDebTimer); contentDebTimer = null; }
		contentDebTimer = setTimeout(fn, ms);
	},
	uiIcon,
	uiSearch,
	goTo,
});

/* M1-3 第三步收尾：设置页已拆至 js/settings.js（SG.settings）。
 * settings 没有导航级状态，全部读写都落在 STATE.config 的属性上，所以这里传
 * getState() 取值函数——STATE 是对象引用，视图侧的 `_getState().config.x = v`
 * 与本文件的 `STATE.config.x = v` 作用于同一个对象。
 * addUpdateBindings / refreshSidebarAccount 仍在本文件（更新区未拆），传给它是
 * 为了让设置页在账户操作后仍能刷新侧栏与更新区。 */
SG.settings.__wire({
	toast,
	openModal,
	closeModal,
	invalidate,
	goTo,
	refreshSidebarAccount,
	openAiManage,
	addUpdateBindings,
	loadAccounts,
	loadState,
	getState: () => STATE,
	uiIcon,
	openLogViewer,
	openThemeStudio,
	confirm: (msg) => (typeof confirm === 'function' ? confirm(msg) : true),
	confirmAction: (opts) => appConfirm(opts),
});

if (SG.themeStudio) {
	SG.themeStudio.__wire({
		openModal,
		closeModal,
		toast,
		getState: () => STATE,
		uiIcon,
		confirmAction: (opts) => appConfirm(opts),
		onThemeChanged: () => {
			const nameEl = document.getElementById('settingsActiveThemeName');
			if (nameEl && SG.themeStudio && typeof SG.themeStudio.getActiveSummary === 'function') {
				nameEl.textContent = SG.themeStudio.getActiveSummary().name;
			}
			if (currentView !== 'settings') invalidate('settings');
		},
	});
}

if (SG.logViewer) {
	SG.logViewer.__wire({
		openModal,
		closeModal,
		toast,
		getState: () => STATE,
		getSelectedInstanceId: () => selectedInstanceId,
		uiIcon,
	});
}

if (SG.screenshots) {
	SG.screenshots.__wire({
		openModal,
		closeModal,
		toast,
		confirm: (msg) => (typeof confirm === 'function' ? confirm(msg) : true),
		confirmAction: (opts) => appConfirm(opts),
		uiIcon,
	});
}

if (SG.island) {
	SG.island.__wire({
		goTo,
		pauseAllDownloads: async (tasks) => {
			for (const task of (tasks || [])) {
				if (task && task.id) await SG.api.pauseDownload(task.id);
			}
			if (SG.refreshDownloadPill) SG.refreshDownloadPill();
			if (currentView === 'downloads' && SG.downloads && SG.downloads.refresh) {
				const v = document.getElementById('view-downloads');
				if (v) SG.downloads.refresh(v);
			}
		},
		stopGame: (instanceId) => doStopGame(instanceId),
		openLogs: (instanceId) => openLogViewer({ source: instanceId ? 'game' : 'launcher', instanceId: instanceId || '' }),
		openFolder: async (instanceId) => {
			const id = instanceId || selectedInstanceId;
			if (!id || !SG.api || typeof SG.api.openInstanceDirectory !== 'function') return;
			try {
				const res = await SG.api.openInstanceDirectory(id);
				if (res && res.ok === false) toast(res.message || t('inst.openFolderFailed'));
			} catch (err) {
				toast(t('inst.openFolderFailed') + ((err && err.message) || ''));
			}
		},
		openUpdate: (info) => {
			if (info && showUpdateAnnouncement(info) !== false) return;
			void goTo('settings').then(() => { document.getElementById('btnCheckUpdate')?.click(); });
		},
		cancelBackup: (b) => (b && b.instanceId && b.updateId ? cancelExitAutoBackup(b.instanceId, b.updateId) : undefined),
		getState: () => STATE,
		getSelectedInstanceId: () => selectedInstanceId,
		toast,
	});
}

/* 单配置设置抽屉（instance-settings.js）。启动前检查的 “open-instance-settings”
 * 会直接调 SG.instanceSettings.open(instanceId, { code })，因此这里注入与设置页相同的
 * 弹窗/状态基础设施。 */
if (SG.instanceSettings) {
	SG.instanceSettings.__wire({
		openModal,
		closeModal,
		toast,
		loadState,
		getState: () => STATE,
		uiIcon,
		afterSave: () => {
			invalidate('installations');
			syncSidebarInstances();
			if (currentView === 'installations') goTo(currentView);
		},
	});
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();

/* ---------------- 测试钩子（生产路径不引用 SG.__test__） ----------------
 * 暴露内部函数与状态给 node:test 行为测试用。任何测试代码都不应修改
 * SG.__test__ 中的引用，调用方也只能调用下面列出的方法。
 */
window.SG = window.SG || {};
SG.__test__ = {
	renderContent,
	bindContent,
	bindContentInstalls,
	contentCardHtml: SG.content.core.contentCardHtml,
	searchContentOptions,
	loadState,
	renderDownloads,
	bindDownloads,
	getDownloadsState() { return SG.downloads.getState(); },   // M1-3：状态在 js/downloads.js
	newsValidatedDate() { return SG.news.newsValidatedDate(); },
	renderSettings,
	bindSettings,
	goTo,
	bindGoTo(nav) { return () => goTo(nav); },
	getNavSeq() { return navSeq; },
	getCurrentView() { return currentView; },
	init,
	getState() { return STATE; },
	setState(s) { STATE = s; },
	resetState() { STATE = null; },
	getSelectedInstanceId() { return selectedInstanceId; },
	setSelectedInstanceId(id) { selectedInstanceId = id; },
	getContentSource() { return SG.content.getState().source; },
	setContentSource(v) { SG.content.setSource(v); },
	getContentCat() { return SG.content.getState().cat; },
	setContentCat(v) { SG.content.setCat(v); },
	getContentQuery() { return SG.content.getState().query; },
	setContentQuery(v) { SG.content.setQuery(v); },
	getContentLoadError() { return SG.content.getState().loadError; },
	setContentLoadError(v) { SG.content.setLoadError(v); },
	getContentSearchToken() { return SG.content.getState().searchToken; },
	resetContentSearchToken() { SG.content.resetSearchToken(); },
	getContentPageGen() { return contentPageGen; },
	loadNews: (...a) => SG.news.loadNews(...a),
	refreshNews: (...a) => SG.news.refreshNews(...a),
	isFrontendAllowedNewsLink: SG.news.isFrontendAllowedNewsLink,
	isFrontendAllowedNewsLinkId: SG.news.isFrontendAllowedNewsLinkId,
	openNewsLinkWithDedup: (...a) => SG.news.openNewsLinkWithDedup(...a),
	bindHomeNewsCards: (...a) => SG.news.bindHomeNewsCards(...a),
	bindHome,
	newsModalAnchorAllowed: n => SG.news.newsModalAnchorAllowed(n),
	renderNews: (...a) => SG.news.render(...a),
	renderHome,
	renderOnboarding,
	loadLatestRelease,
	startOnboardingInstall,
	isUsablePlayerName,
	loaderDisplayName,
	getOnboardingLatest() { return { ...SG.viewsRender.getOnboardingLatest() }; },
	bindNews: (...a) => SG.news.bind(...a),
	resetNews() { SG.news.resetNews(); },
	getNewsMeta() { return SG.news.getNewsMeta(); },
	getNewsItems() { return SG.news.getNewsItems(); },
	esc,
	exportScriptAvailability,
	loaderColor,
	firstLetter,
	uiText,
	uiIcon,
	uiPlayTime,
	parseValidatedAt: SG.news.core.parseValidatedAt,
	steveSvg,
	skinAvatar,
	newsStateText() { return SG.news.newsStateText(); },
	newsErrorText() { return SG.news.newsErrorText(); },
	normPrelaunchIssues,
	runPrelaunchAction,
	doLaunch,
	getLaunchInFlight,
	renderSaveRecoveryList,
	instanceIdForWorlds,
	renderWorlds,
	bindWorlds,
	openModal,
	closeModal,
	openRecoveryPanel,
	openModBisect,
	drawBisect,
	drawBisectPending,
	openDiagnoseHistory,
	handleImportFiles,
	initUpdateSection,
	renderUpdateTrust,
	renderUpdateReady,
	renderInstallations,
	openInstanceMenu,
	openInstanceMenuById,
	closeMenuPanel,
	openPalette,
	closePalette,
	openInspector,
	INSTANCE_ACTIONS,
	isPaletteOpen() { return paletteOpen; },
	getPaletteEntries() { return paletteEntries.map(e => ({ group: e.group, title: e.title, disabled: !!e.disabled, instanceId: e.instanceId || '' })); },
	openScreenshots,
	handleGameExitStatus,
	getInstanceLastExitCode,
	gameExitNoticeText,
	planGameExitNotices,
	getExitNoticeQueue,
	finishExitNotice,
	getExitWatchActive,
	startGameExitWatch,
	stopGameExitWatch,
	setLaunchExitHorizon,
	armAutoBackupNotice,
	gameExitTick,
	doLaunchInternal,
	getExitWatchBaseline,
	setExitWatchBaseline,
};

/* ---------------- Gate R2 测试导出（仅在测试环境暴露） ----------------
 * 单元测试需命中生产路径（openAiDiagnose、closeModal、mapAiErrorCodeToI18nKey 等），
 * 因此在 IIFE 结束后把关键函数挂到 window.__aiDiagnostics 供 vm 测试访问。
 * 生产环境无副作用：仅挂属性，不改变任何运行时行为。
 */
if (typeof window !== 'undefined' && window.__TEST_DIAG__ === true) {
	window.__aiDiagnostics = {
		closeModal, openModal, openAiDiagnose, renderConfirmPanel,
		goTo,
		mapAiErrorCodeToI18nKey, getActiveAiProviderInfo,
		AI_PRESETS, AI_ENDPOINT_ALLOWLIST_FRONTEND, isFrontendEndpointAllowed,
	};
}

})();
