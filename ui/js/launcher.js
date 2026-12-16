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

/* ================================================================
   视图渲染（真实数据）
   ================================================================ */
async function refreshHomeStats() {
	const statsGen = navSeq;
	try {
		const st = await SG.api.getStats();
		if (currentView !== 'home' || statsGen !== navSeq || !st) return;
		const host = document.getElementById('view-home');
		const stats = host && host.querySelector('.home-stats');
		const values = stats && stats.querySelectorAll('b');
		if (!values || values.length < 2) return;
		values[0].innerHTML = uiPlayTime(st.totalPlaySeconds || 0);
		values[1].textContent = String(st.totalPlayCount || 0);
	} catch (e) { /* 统计失败或入口缺失都不影响首页可交互 */ }
}

/* ---------------- 首次打开：三步清单 ----------------
 * 没有配置时不再渲染一个禁用的「开始游戏」，而是把“登录（可跳过）→ 装版本 → 开加速”
 * 三步写在同一张卡上，主按钮直接完成「安装并开始」。下载阶段先不创建配置，
 * 避免首页出现一个版本文件还没下完、却可以点击启动的半成品实例。 */
let onboardingLatest = { status: 'idle', version: '', installed: false, error: '' };
let onboardingBusy = false;

function selectedAccountForUi() {
	const list = (typeof ACCOUNTS !== 'undefined' && ACCOUNTS && ACCOUNTS.length)
		? ACCOUNTS
		: ((STATE && STATE.accounts) || []);
	return list.find(a => a.selected) || list[0] || null;
}

function isUsablePlayerName(account) {
	const name = account && account.userName ? String(account.userName).trim() : '';
	return !!name && name.toLowerCase() !== 'player';
}

function openAccountSwitcherSafe() {
	if (SG.settings && typeof SG.settings.openAccountSwitcher === 'function') {
		return SG.settings.openAccountSwitcher();
	}
	return goTo('settings');
}

function loaderDisplayName(loader) {
	return (!loader || loader === 'Vanilla') ? uiText('原版', 'Vanilla') : loader;
}

function renderOnboarding() {
	const cfg = (STATE && STATE.config) || {};
	const acc = selectedAccountForUi();
	const nameOk = isUsablePlayerName(acc);
	const sourceOn = String(cfg.downloadSource || 'official') !== 'official';
	const sourceText = sourceOn ? uiText('国内镜像（BMCLAPI）已手动开启', 'China mirror (BMCLAPI) manually enabled') : uiText('官方源（默认）', 'Official source (default)');
	const accountText = nameOk
		? uiText(`将使用「${acc.userName}」`, `Playing as “${acc.userName}”`)
		: uiText('先取一个玩家名（可跳过 Microsoft 登录）', 'Choose a player name (Microsoft login optional)');
	const versionText = onboardingLatest.status === 'ready'
		? (onboardingLatest.installed
			? uiText(`已安装 ${onboardingLatest.version}`, `${onboardingLatest.version} is installed`)
			: uiText(`将安装最新正式版 ${onboardingLatest.version}`, `Will install latest release ${onboardingLatest.version}`))
		: onboardingLatest.status === 'error'
			? uiText('无法获取版本列表，请重试', 'Could not load versions. Retry.')
			: uiText('正在获取最新正式版…', 'Checking the latest release…');
	return `<div class="new-home onboarding-home">
		<section class="home-onboarding ui-card">
			<div class="onboarding-head">
				<span class="home-kicker">★ ${uiText('首次设置', 'FIRST RUN')}</span>
				<h1 class="onboarding-title">${uiText('三步就能开始玩', 'Three steps to play')}</h1>
				<p class="onboarding-sub">${uiText('登录可以跳过；装好版本后，主按钮会直接启动游戏。', 'Login is optional. Once the version is installed, the main button starts the game.')}</p>
			</div>
			<ol class="onboarding-steps">
				<li class="onboarding-step ${nameOk ? 'is-done' : ''}" data-step="account">
					<span class="onboarding-num">${nameOk ? '✓' : '1'}</span>
					<div class="onboarding-step-main"><b>${uiText('账号', 'Account')}</b><span>${esc(accountText)}</span></div>
					<button class="onboarding-link" id="onboardingAccount" type="button">${nameOk ? uiText('换号', 'Switch') : uiText('填写名字 / 登录', 'Name or login')}</button>
				</li>
				<li class="onboarding-step ${onboardingLatest.status === 'ready' ? 'is-done' : ''}" data-step="version">
					<span class="onboarding-num">${onboardingLatest.status === 'ready' ? '✓' : '2'}</span>
					<div class="onboarding-step-main"><b>${uiText('游戏版本', 'Game version')}</b><span id="onboardingVersion">${esc(versionText)}</span></div>
					<button class="onboarding-link" id="onboardingRetryVersion" type="button"${onboardingLatest.status === 'error' ? '' : ' hidden'}>${uiText('重试', 'Retry')}</button>
				</li>
				<li class="onboarding-step ${sourceOn ? 'is-done' : ''}" data-step="source">
					<span class="onboarding-num">${sourceOn ? '✓' : '3'}</span>
					<div class="onboarding-step-main"><b>${uiText('下载源（可选）', 'Download source (optional)')}</b><span id="onboardingSource">${esc(sourceText)}</span></div>
					<button class="onboarding-link" id="onboardingSourceBtn" type="button">${uiText('切换', 'Change')}</button>
				</li>
			</ol>
			<div class="onboarding-cta">
				<button class="play-btn onboarding-play" id="btnOnboardingInstall" type="button">${uiIcon('play')}<span>${uiText('安装并开始最新正式版', 'Install and play latest release')}</span></button>
				<button class="ui-button" id="btnOnboardingTakeover" type="button">${uiText('接管已有游戏', 'Use existing game')}</button>
				<button class="ui-button" id="btnOnboardingManual" type="button">${uiText('手动选择版本', 'Choose a version')}</button>
			</div>
			<div class="inst-add-actions onboarding-extra">
				<button class="btn btn-sec" id="btnNewInstall" type="button">${SG.icons.svg('plus', { size: 14 })}<span>${esc(t('inst.new'))}</span></button>
				<button class="btn btn-sec" id="btnAddExisting" type="button">${SG.icons.svg('folder', { size: 14 })}<span>${esc(t('inst.addExisting'))}</span></button>
				<input type="file" id="importFileInput" accept=".jar,.zip,.mrpack,.mcm" hidden>
				<button class="btn btn-ghost" id="importPickBtn" type="button">${esc(t('import.chooseFile'))}</button>
				<span class="inst-import-status" id="importFileStatus" role="status">${esc(t('import.noFile'))}</span>
			</div>
			<p class="onboarding-foot">${uiText('已经有游戏？到左侧「游戏配置」里用「从已有目录添加」把现有 .minecraft 挂回来。', 'Already have a game? Add your existing .minecraft from “Game profiles” on the left.')}</p>
		</section>
		<div class="home-bottom">
			<section class="ui-card"><div class="ui-card-head"><h2>${esc(t('shell.queue'))}<span class="sticker-mini sticker-mini-pink" aria-hidden="true">${uiText('下载中','LIVE')}</span></h2><button class="news-more" id="homeAllDownloads">${esc(t('shell.allTasks'))}</button></div><div id="homeDownloadQueue" class="ui-muted">${esc(t('common.loading'))}</div></section>
			<section class="ui-card news-section"><div class="ui-card-head"><h2>${esc(t('home.recentNews'))}<span class="sticker-mini" aria-hidden="true">${uiText('资讯','NEWS')}</span></h2><button class="news-more" id="newsMore">${esc(t('home.newsMore'))}</button></div><div class="news-grid" id="homeNewsSection">${SG.news.homeNewsInnerHtml()}</div></section>
		</div>
	</div>`;
}

function updateOnboardingVersionDom() {
	const el = document.getElementById('onboardingVersion');
	if (!el) return;
	if (onboardingLatest.status === 'ready') {
		el.textContent = onboardingLatest.installed
			? uiText(`已安装 ${onboardingLatest.version}`, `${onboardingLatest.version} is installed`)
			: uiText(`将安装最新正式版 ${onboardingLatest.version}`, `Will install latest release ${onboardingLatest.version}`);
	} else if (onboardingLatest.status === 'error') {
		el.textContent = uiText('无法获取版本列表，请重试', 'Could not load versions. Retry.');
	} else {
		el.textContent = uiText('正在获取最新正式版…', 'Checking the latest release…');
	}
	const retry = document.getElementById('onboardingRetryVersion');
	if (retry) retry.hidden = onboardingLatest.status !== 'error';
}

async function loadLatestRelease(force) {
	if (!force && onboardingLatest.status === 'ready') return onboardingLatest;
	onboardingLatest = { status: 'loading', version: '', installed: false, error: '' };
	updateOnboardingVersionDom();
	try {
		const versions = await SG.api.getRemoteVersions({ preferRemote: true, throwOnRemoteError: true });
		const release = (versions || []).find(v => v && v.type === 'release');
		if (!release) throw new Error(uiText('没有可用的正式版', 'No release version available'));
		onboardingLatest = { status: 'ready', version: release.id, installed: !!release.installed, error: '' };
	} catch (e) {
		onboardingLatest = { status: 'error', version: '', installed: false, error: (e && e.message) || String(e) };
	}
	updateOnboardingVersionDom();
	return onboardingLatest;
}

function waitForDownloadTask(taskId, onProgress) {
	return new Promise((resolve, reject) => {
		const tick = async () => {
			try {
				const tasks = await SG.api.getDownloads();
				const task = (tasks || []).find(x => String(x.id) === String(taskId));
				if (!task) { reject(new Error(t('onboarding.taskLost'))); return; }
				if (onProgress) onProgress(task.progress || 0, task);
				if (task.status === 'completed') { resolve(task); return; }
				if (task.status === 'failed') { reject(new Error(task.message || t('onboarding.taskFailed'))); return; }
			} catch (e) { /* 瞬时失败：继续轮询，不把一次网络抖动当成安装失败 */ }
			setTimeout(tick, 1000);
		};
		tick();
	});
}

function takeoverKindLabel(kind) {
	const map = {
		hmcl: 'HMCL',
		pcl2: 'PCL2',
		prism: 'Prism',
		multimc: 'MultiMC',
		modrinth: 'Modrinth',
		curseforge: 'CurseForge',
		minecraft: uiText('原版 .minecraft', 'Vanilla .minecraft'),
	};
	return map[kind] || kind || uiText('已有游戏', 'Existing game');
}

function takeoverNameFromPath(path) {
	const parts = String(path || '').split(/[\\/]/).filter(Boolean);
	let base = parts[parts.length - 1] || uiText('已有游戏', 'Existing game');
	if (base.toLowerCase() === '.minecraft') base = parts[parts.length - 2] || base;
	return base;
}

async function openTakeoverDialog() {
	const host = openModal(`
		<div class="modal-title">${uiText('接管已有游戏', 'Use an existing game')}</div>
		<div class="page-sub">${uiText('只登记目录，不复制、不移动任何文件。接管后仍可在「游戏配置」里单独设置内存和 Java。', 'Only registers the folder. No files are copied or moved. You can still set memory and Java per profile.')}</div>
		<div id="takeoverList"><div class="loading-state">${uiText('正在扫描本机目录…', 'Scanning this PC…')}</div></div>
		<div class="modal-field"><span class="modal-label">${uiText('没找到？手动填写 .minecraft 目录', 'Not found? Enter a .minecraft path')}</span>
			<input class="modal-input" id="takeoverManual" placeholder="D:\\Games\\.minecraft"></div>
		<div class="modal-actions">
			<button class="modal-btn ghost" id="takeoverRescan" type="button">${uiText('重新扫描', 'Scan again')}</button>
			<button class="modal-btn" id="takeoverClose" type="button">${uiText('关闭', 'Close')}</button>
			<button class="modal-btn primary" id="takeoverManualOk" type="button">${uiText('接管这个目录', 'Use this folder')}</button>
		</div>`);
	if (!host) return;
	document.getElementById('takeoverClose').onclick = closeModal;
	const list = document.getElementById('takeoverList');
	const scan = async () => {
		list.innerHTML = `<div class="loading-state">${uiText('正在扫描本机目录…', 'Scanning this PC…')}</div>`;
		try {
			const res = await SG.api.getOnboardingCandidates();
			const rows = (res.candidates || []).map(c => {
				const detected = [c.minecraftVersion, c.loaderType && (c.loaderType + (c.loaderVersion ? ' ' + c.loaderVersion : ''))]
					.filter(Boolean).join(' · ');
				let status;
				if (c.complete) {
					status = uiText(`${c.versionCount} 个版本`, `${c.versionCount} versions`);
				} else if (detected) {
					status = c.needsRuntimeFiles
						? uiText(`识别到 ${detected}；接管后需补齐运行文件`, `Detected ${detected}; runtime files need repair after takeover`)
						: uiText(`识别到 ${detected}`, `Detected ${detected}`);
				} else {
					status = uiText('文件不完整，接管后可能需要补齐', 'Incomplete; may need repair after takeover');
				}
				const dataVersion = c.minecraftVersion ? ` data-takeover-version="${esc(c.minecraftVersion)}"` : '';
				const dataLoader = c.loaderType
					? ` data-takeover-loader="${esc(c.loaderType)}" data-takeover-loader-version="${esc(c.loaderVersion || '')}"`
					: '';
				return `<div class="takeover-row">
					<div class="takeover-main"><b>${esc(takeoverKindLabel(c.kind))}</b><span>${esc(c.path)}</span>
						<small class="${c.complete ? 'is-ok' : 'is-warn'}">${esc(status)}${c.isDefault ? uiText(' · 默认目录', ' · default') : ''}</small></div>
					<button class="modal-btn primary" type="button" data-takeover-path="${esc(c.path)}" data-takeover-name="${esc(takeoverNameFromPath(c.path))}"${dataVersion}${dataLoader}>${uiText('接管', 'Use')}</button>
				</div>`;
			}).join('');
			list.innerHTML = rows || `<div class="empty-state">${uiText('没有扫描到已有游戏目录。可以手动填写路径。', 'No existing game folders found. Enter a path manually.')}</div>`;
			list.querySelectorAll('[data-takeover-path]').forEach(btn => {
				btn.addEventListener('click', () => doTakeover(btn.dataset.takeoverPath, btn.dataset.takeoverName, {
					minecraftVersion: btn.dataset.takeoverVersion || '',
					loaderType: btn.dataset.takeoverLoader || '',
					loaderVersion: btn.dataset.takeoverLoaderVersion || '',
				}));
			});
		} catch (e) {
			list.innerHTML = `<div class="empty-state">${uiText('扫描失败：', 'Scan failed: ')}${esc((e && e.message) || String(e))}</div>`;
		}
	};
	const doTakeover = async (path, name, meta) => {
		if (!path) return;
		try {
			const res = await SG.api.registerInstance(path, name || '', meta || null);
await loadState(true);
			selectedInstanceId = (res && res.instance && res.instance.id) || selectedInstanceId;
			await refreshInstanceSurfaces();
			closeModal();
			toast(uiText('已接管现有目录；缺版本或运行文件时，启动前检查和下载页会提示补齐。', 'Folder registered. If version or runtime files are missing, the preflight check will ask you to complete them.'));
		} catch (e) {
			toast(uiText('接管失败：', 'Takeover failed: ') + ((e && e.message) || t('common.unknownError')));
		}
	};
	document.getElementById('takeoverRescan').onclick = scan;
	document.getElementById('takeoverManualOk').onclick = () => {
		const input = document.getElementById('takeoverManual');
		const path = (input && input.value || '').trim();
		if (!path) { toast(uiText('请填写 .minecraft 目录', 'Enter a .minecraft folder')); return; }
		doTakeover(path, takeoverNameFromPath(path));
	};
	void scan();
}

async function startOnboardingInstall() {
	if (onboardingBusy) return;
	const acc = selectedAccountForUi();
	if (!isUsablePlayerName(acc)) {
		toast(t('onboarding.nameFirst'));
		openAccountSwitcherSafe();
		return;
	}
	onboardingBusy = true;
	const btn = document.getElementById('btnOnboardingInstall');
	const label = btn && btn.querySelector('span');
	const original = label ? label.textContent : '';
	if (btn) btn.disabled = true;
	try {
		const latest = await loadLatestRelease();
		if (latest.status !== 'ready' || !latest.version) throw new Error(latest.error || t('onboarding.versionUnavailable'));
		if (label) label.textContent = t('onboarding.installing', { version: latest.version, progress: 0 });
		if (!latest.installed) {
			const task = await SG.api.downloadVersion(latest.version, '');
			await waitForDownloadTask(task.id, (pct) => {
				if (label) label.textContent = t('onboarding.installing', { version: latest.version, progress: Math.round(pct) });
			});
		}
		if (label) label.textContent = t('onboarding.creatingInstance');
		const created = await SG.api.createInstance({
			name: t('onboarding.instanceName', { version: latest.version }),
			version: latest.version,
		});
		await loadState(true);
		selectedInstanceId = (created && created.id) || selectedInstanceId;
		await refreshInstanceSurfaces();
		toast(t('onboarding.created'));
		await doLaunch(selectedInstanceId, (created && created.name) || latest.version);
	} catch (e) {
		toast(t('onboarding.installFailed') + ((e && e.message) || t('common.unknownError')));
	} finally {
		onboardingBusy = false;
		if (btn && btn.isConnected) {
			btn.disabled = false;
			if (label) label.textContent = original;
		}
	}
}

async function renderHome() {
	SG.news.loadNews().then(() => SG.news.refreshSection('home'));
	await loadState();
	const insts = STATE.instances || [];
	if (!insts.length) {
		refreshHomeStats();
		return renderOnboarding();
	}
	const sel = insts.find(i => i.id === selectedInstanceId) || insts[0];
	const options = insts.map(i => `<option value="${esc(i.id)}"${i.id === (sel && sel.id) ? ' selected' : ''}>${esc(i.name)} · ${esc(i.version || '—')}</option>`).join('');

	refreshHomeStats();
	return redesignedHome(insts, sel, options, 0, 0);
}

function uiText(zh,en) { return SG.locale === 'en' ? en : zh; }
const navigationCounts = {};
function uiPlayTime(seconds) {
 if(SG.locale==='en')return esc(fmtPlayTime(seconds));
 const s=Math.max(0,Math.floor(Number(seconds)||0)),m=Math.floor(s/60),h=Math.floor(m/60);
 return h?`${h} <small>小时</small>${m%60?' '+m%60+' <small>分</small>':''}`:m?`${m} <small>分</small>`:`${s} <small>秒</small>`;
}
/* T-71：UI 图标统一委托本地 Lucide 子集 SG.icons（见 ui/js/icons.js） */
function uiIcon(name) {
	return SG.icons.svg(name);
}
function uiSearch(id,label,value='') { return `<label class="search-box">${uiIcon('search')}<input type="search" id="${id}" value="${esc(value)}" placeholder="${esc(label)}" aria-label="${esc(label)}"></label>`; }
function bindListSearch(el,id,selector) {
 const input=el.querySelector('#'+id);if(!input)return;
 const apply=()=>{const q=input.value.trim().toLocaleLowerCase();el.querySelectorAll(selector).forEach(row=>{const kind=row.dataset.kind;const filter=el.querySelector('[data-filter].active')?.dataset.filter||'all';const loader=row.dataset.loader;const kindOk=filter==='all'||(loader?loader===filter:kind===filter)||(filter==='snap'&&kind==='snap');row.hidden=!row.textContent.toLocaleLowerCase().includes(q)||!kindOk;});};
 input.addEventListener('input',apply);el.querySelectorAll('[data-filter]').forEach(b=>b.addEventListener('click',apply));
}

function formatLastPlayedShort(raw) {
 const s = String(raw || '').trim();
 if (!s) return uiText('从未游玩', 'Never played');
 return s.replace(/(刚刚|分钟前|小时前|今天|昨天|天前|周前|个月前)游玩$/, '$1');
}

function redesignedHome(insts, sel, options, totalPlaySeconds, totalPlayCount) {
 const name = esc(sel ? sel.name : t('home.noInstances'));
 const version = sel ? esc(sel.version || '—') : '—';
 const loader = sel ? esc(loaderDisplayName(sel.loader)) : '—';
 const mods = sel ? (sel.modsCount || 0) : 0;
 const lastPlayed = sel && sel.lastPlayed ? esc(formatLastPlayedShort(sel.lastPlayed)) : uiText('从未游玩', 'Never played');
 const mem = ((STATE.config && STATE.config.maxMemoryMb) || 4096) / 1024;
 const continueTitle = sel ? (uiText('继续上次：', 'Continue: ') + esc(sel.name)) : uiText('还没有实例', 'No instance yet');
 const continueSub = sel
   ? uiText('上次游玩 ', 'Last played ') + lastPlayed + uiText(' · 点一下就进，不用再找', ' · One click to jump back in')
   : uiText('先在左侧选一个实例，或添加一个新的开始', 'Select an instance on the left, or add a new one');
 return `<div class="new-home pg-workspace">
  <div class="pg-continue panel"><div class="grow"><b id="continueTitle">${continueTitle}</b><div class="sub" id="continueSub">${continueSub}</div></div><button class="btn sm ghost" id="btnContinueLast" type="button"${sel ? '' : ' disabled'}>${uiText('继续玩', 'Continue')}</button><button class="btn sm ghost" id="btnPickAnother" type="button">${uiText('换一个', 'Switch')}</button></div>
  <section class="home-hero pg-hero">
   <div class="pg-cover">
    <div class="pg-hero-scene" aria-hidden="true"><span class="pg-scene-stars"></span><span class="pg-scene-mountains"></span><span class="pg-scene-forest"></span></div>
    <div class="pg-hero-cover-top">
     <div class="pg-hero-eyebrow">${sel ? uiText('继 续 游 戏', 'CONTINUE PLAYING') : uiText('开 始 冒 险', 'GET STARTED')}</div>
     <div class="pg-hero-float"><span>${uiText('上次游玩', 'Last played')}</span><b id="heroPlay">${lastPlayed}</b></div>
    </div>
    <div class="pg-hero-grid"><span class="chip">${version} · ${loader}</span><span class="chip">${mods} Mods</span><span class="chip">${insts.length} ${uiText('个实例', 'instances')}</span></div>
   </div>
   <div class="pg-hero-body">
    <div class="pg-hero-info"><h1 class="home-game-title" id="homeTitle">${name}</h1><div class="pg-hero-meta"><span><b>${version}</b> · <span>${loader}</span></span><span>${mods} Mods · ${mem}G</span><button class="btn sm ghost pg-more" id="btnHomeInstances" type="button" aria-haspopup="menu" aria-expanded="false">${uiText('⋯ 更多', '⋯ More')}</button></div></div>
    <div class="pg-launch-box">
     <div class="pg-launch-row"><button class="btn primary play-btn" id="btnPlay"${sel ? '' : ' disabled'}><span class="hold-fill" aria-hidden="true"></span>${uiIcon('play')}<span>${esc(t('home.holdToPlay'))}</span></button><button class="btn pg-launch-more" id="launchMore" type="button" aria-label="更多启动选项" aria-haspopup="menu" aria-expanded="false">▾</button></div>
     <div class="progress pg-progress" aria-hidden="true"><i id="launchBar"></i></div>
     <div class="pg-launch-hint"><span id="launchState">${uiText('就绪 · 空闲', 'Ready · Idle')}</span><code>${mem}G · Java</code></div>
     <div class="pg-launch-hint"><span>${uiText('按住 0.8 秒启动，防误触；运行中点一下即停止', 'Hold 0.8s to launch; click once while running to stop')}</span></div>
    </div>
   </div>
  </section>
  <div id="homeTabsSlot"></div>
  <div class="home-bottom pg-overview">
   <div class="cards home-stats"><div class="card pg-stat-accent"><div class="stat-cap">${esc(t('home.statsPlayTime'))}</div><div class="stat-num"><b>${uiPlayTime(totalPlaySeconds)}</b></div><span class="pg-stat-spark" data-spark="playtime" aria-hidden="true"></span></div><div class="card pg-stat-iris"><div class="stat-cap">${esc(t('home.statsPlayCount'))}</div><div class="stat-num"><b>${totalPlayCount}</b></div><span class="pg-stat-spark" data-spark="count" aria-hidden="true"></span></div><div class="card pg-stat-amber"><div class="stat-cap">${esc(t('home.statsInstances'))}</div><div class="stat-num">${insts.length}</div><span class="pg-stat-spark" data-spark="instances" aria-hidden="true"></span></div></div>
   <section class="panel"><div class="panel-head"><h3>${esc(t('shell.queue'))}</h3><button class="news-more" id="homeAllDownloads" type="button">${esc(t('shell.allTasks'))}</button></div><div id="homeDownloadQueue" class="ui-muted">${esc(t('common.loading'))}</div></section>
   <section class="panel news-section"><div class="panel-head"><h3>${esc(t('home.recentNews'))}</h3><button class="news-more" id="newsMore" type="button">${esc(t('home.newsMore'))}</button></div><div class="news-grid" id="homeNewsSection">${SG.news.homeNewsInnerHtml()}</div></section>
  </div>
 </div>`;
}
/* ---------------- 实例工作台（installations，v1.5 批次 A） ---------------- */
function instWorkspaceLoadingHtml() {
	const label = t('common.loading');
	return `<div class="inst-workbench" aria-busy="true">${SG.ui.state({ kind: 'loading', title: label, desc: '' })}${SG.ui.skeleton({ lines: 5, label })}</div>`;
}
function instWorkspaceErrorHtml(err) {
	const reason = (err && err.message) ? err.message : t('common.unknownError');
	const actions = `<button class="btn-tint" data-inst-retry type="button">${esc(t('news.retry'))}</button><button class="btn-ghost" data-inst-go-settings type="button">${esc(t('nav.settings'))}</button>`;
	return `<div class="inst-workbench">${SG.ui.state({ kind: 'error', title: t('instWorkspace.errorTitle'), desc: t('instWorkspace.errorDesc', { reason }), actions })}</div>`;
}
function instWorkspaceEmptyHtml() {
	const actions = `<button class="btn-pri" id="btnNewInstall" type="button">${SG.icons.svg('plus', { size: 14 })}<span>${esc(t('inst.new'))}</span></button>
		<button class="btn btn-sec" id="btnAddExisting" type="button">${SG.icons.svg('folder', { size: 14 })}<span>${esc(t('inst.addExisting'))}</span></button>
		<input type="file" id="importFileInput" accept=".jar,.zip,.mrpack,.mcm" hidden>
		<button class="btn btn-ghost" id="importPickBtn" type="button">${esc(t('import.chooseFile'))}</button>
		<span class="inst-import-status" id="importFileStatus" role="status">${esc(t('import.noFile'))}</span>`;
	return `<div class="inst-workbench">${SG.ui.state({ kind: 'empty', icon: 'layout-grid', title: t('instWorkspace.emptyTitle'), desc: t('instWorkspace.emptyDesc'), actions })}</div>`;
}
function instHeroLastPlayed(inst) {
	return inst && inst.lastPlayed ? formatLastPlayedShort(inst.lastPlayed) : uiText('从未游玩', 'Never played');
}
function instWeekStats(stats, instanceId) {
	const now = Date.now();
	const weekStart = now - 7 * 86400000;
	const sessions = (stats && Array.isArray(stats.sessions)) ? stats.sessions : [];
	let seconds = 0, found = false;
	const days = new Set();
	for (const s of sessions) {
		if (!s || s.instanceId !== instanceId) continue;
		const st = Date.parse(s.startedAt || s.StartedAt || '');
		const en = Date.parse(s.endedAt || s.EndedAt || '');
		if (!Number.isFinite(st)) continue;
		found = true;
		const end = Number.isFinite(en) ? en : now;
		const from = Math.max(st, weekStart);
		const to = Math.min(end, now);
		if (to > from) { seconds += (to - from) / 1000; days.add(new Date(from).toDateString()); }
	}
	return { seconds: Math.max(0, Math.round(seconds)), days: days.size, found };
}
function instWorkspaceKpiHtml(inst) {
	const mods = Number(inst.modsCount) || 0;
	const saves = Number(inst.savesCount) || 0;
	return `<section class="inst-kpis" aria-label="${esc(t('instWorkspace.kpiLabel'))}">
		<article class="inst-kpi"><div class="inst-kpi-label">${esc(t('instWorkspace.week'))}</div><div class="inst-kpi-value" id="instKpiWeek">—</div><div class="inst-kpi-sub" id="instKpiWeekSub">${esc(t('instWorkspace.statsLoading'))}</div></article>
		<article class="inst-kpi"><div class="inst-kpi-label">${esc(t('instWorkspace.mods'))}</div><div class="inst-kpi-value" id="instKpiMods">${mods}</div><div class="inst-kpi-sub" id="instKpiModsSub">${esc(t('instWorkspace.modsChecking'))}</div></article>
		<article class="inst-kpi"><div class="inst-kpi-label">${esc(t('instWorkspace.saves'))}</div><div class="inst-kpi-value" id="instKpiSaves">${saves}</div><div class="inst-kpi-sub" id="instKpiSavesSub">${esc(inst.autoBackupOnExit ? t('instWorkspace.autoBackupOn') : t('instWorkspace.autoBackupOff'))}</div></article>
	</section>`;
}
function instRecentHtml(inst) {
	const when = instHeroLastPlayed(inst);
	const total = fmtPlayTime(inst.totalPlaySeconds || 0);
	const saves = Number(inst.savesCount) || 0;
	const backup = inst.autoBackupOnExit ? t('instWorkspace.autoBackupOn') : t('instWorkspace.autoBackupOff');
	return `<div class="inst-recent-row" role="listitem"><div class="inst-recent-main"><b>${esc(t('instWorkspace.sessionTitle', { name: inst.name }))}</b><small>${esc(t('instWorkspace.recentSessionSub', { when, time: total }))}</small></div><button class="btn btn-tint btn-sm" data-inst-act="details" type="button">${esc(t('instWorkspace.details'))}</button></div>
	<div class="inst-recent-row" role="listitem"><div class="inst-recent-main"><b id="instRecentModsTitle">${esc(t('instWorkspace.recentModsChecking'))}</b><small id="instRecentModsSub">${esc(t('instWorkspace.recentModsSub', { n: Number(inst.modsCount) || 0 }))}</small></div><button class="btn btn-tint btn-sm" id="instRecentModsBtn" data-inst-act="mods" type="button">${esc(t('instWorkspace.actionManage'))}</button></div>
	<div class="inst-recent-row" role="listitem"><div class="inst-recent-main"><b>${esc(t('instWorkspace.recentSaves'))}</b><small>${esc(t('instWorkspace.recentSavesSub', { n: saves, backup }))}</small></div><button class="btn btn-tint btn-sm" data-inst-act="saves" type="button">${esc(t('instWorkspace.actionView'))}</button></div>`;
}
function instNewsHtml() {
	const items = (SG.news && typeof SG.news.getNewsItems === 'function' ? SG.news.getNewsItems() : null) || [];
	const meta = (SG.news && typeof SG.news.getNewsMeta === 'function' ? SG.news.getNewsMeta() : null) || null;
	if (items.length) {
		return items.slice(0, 3).map(n => `<button class="inst-news-row" type="button" data-inst-news="${esc(n.title || '')}" data-link-id="${esc((n.linkOk && n.linkId) ? n.linkId : '')}" data-link-ok="${(n.linkOk && n.linkId) ? '1' : '0'}"><span class="inst-news-tag">${esc((n.category || 'NEWS').slice(0, 12))}</span><span class="inst-news-main"><b>${esc(n.title || '')}</b><small>${esc(n.date || '')}</small></span></button>`).join('');
	}
	if (meta && (meta.state === 'empty' || meta.state === 'error')) {
		const kind = meta.state === 'error' ? 'error' : 'empty';
		return SG.ui.state({ kind, icon: 'newspaper', title: kind === 'error' ? t('news.loadFailed') : t('news.empty'), desc: '', actions: `<button class="btn-tint" id="instNewsRetry" data-inst-news-retry type="button">${esc(t('news.retry'))}</button>` });
	}
	return SG.ui.skeleton({ lines: 3, label: t('common.loading') });
}
function instCardHtml(i, isSel) {
	const loaderKey = String(i.loader || 'Vanilla').toLowerCase();
	const kind = /(?:w\d+[a-z]$|snapshot|pre\d|rc\d)/i.test(i.version || '') ? 'snap' : (loaderKey !== 'vanilla') ? 'mod' : 'all';
	const playInfo = (i.totalPlaySeconds > 0 || i.playCount > 0) ? ` · ${esc(t('inst.played', { n: i.playCount || 0, t: fmtPlayTime(i.totalPlaySeconds) }))}` : '';
	const sub = `Minecraft ${esc(i.version || '—')} · ${esc(i.lastPlayed || t('inst.neverPlayed'))}${playInfo}`;
	const initial = ({ fabric: 'F', forge: 'Fo', neoforge: 'N', quilt: 'Q', vanilla: 'V' })[loaderKey] || 'V';
	return `<div class="inst-card${isSel ? ' selected' : ''}" data-inst="${esc(i.id)}" data-kind="${kind}" data-loader="${esc(loaderKey)}">
		<div class="inst-left"><div class="inst-icon inst-cover" style="background:${esc(i.iconBg || 'var(--accent-tint)')}">${esc(initial)}</div>
			<div class="inst-meta"><div class="inst-name-row"><span class="inst-name">${esc(i.name)}</span><span class="inst-tag">${esc(loaderDisplayName(i.loader))}</span>${isSel ? `<span class="ui-chip chip-ok">${esc(uiText('默认', 'Default'))}</span>` : ''}${i.modsCount ? `<span class="ui-chip" data-instance-mod-count="${esc(i.id)}">${i.modsCount} Mod</span>` : ''}<span class="inst-updates" data-instance-updates="${esc(i.id)}" hidden></span></div>
			<span class="inst-sub">${sub}</span></div>
		</div>
		<div class="inst-actions"><button class="btn btn-sec btn-sm inst-mods" type="button" data-mods="${esc(i.id)}">Mod</button><button class="btn btn-sec btn-sm inst-folder" type="button" data-folder="${esc(i.id)}">${esc(uiText('目录', 'Folder'))}</button><button class="btn btn-sec btn-sm inst-play" type="button" data-play="${esc(i.id)}">${esc(t('inst.play'))}</button><button class="icon-btn inst-more" type="button" data-more="${esc(i.id)}" aria-label="${esc(t('shell.more', { name: i.name }))}" aria-haspopup="menu" aria-expanded="false">${SG.icons.svg('ellipsis', { size: 14 })}</button></div>
	</div>`;
}
function instLibraryHtml(insts) {
	const cards = insts.map(i => instCardHtml(i, i.id === selectedInstanceId)).join('');
	return `<section class="panel inst-library" aria-labelledby="instLibraryTitle">
			<div class="panel-head"><h3 id="instLibraryTitle">${esc(t('instWorkspace.allInstances'))}</h3><div class="inst-add-actions"><button class="btn btn-sec" id="btnAddExisting" type="button">${SG.icons.svg('folder', { size: 14 })}<span>${esc(t('inst.addExisting'))}</span></button><button class="btn btn-sec" id="btnNewInstall" type="button">${SG.icons.svg('plus', { size: 14 })}<span>${esc(t('inst.new'))}</span></button><input type="file" id="importFileInput" accept=".jar,.zip,.mrpack,.mcm" hidden><button class="btn btn-ghost btn-sm" id="importPickBtn" type="button">${esc(t('import.chooseFile'))}</button><span class="inst-import-status" id="importFileStatus" role="status">${esc(t('import.noFile'))}</span></div></div>
			<div class="inst-cards" id="instList">${cards}</div>
		</section>
`;
}

function instWorkspaceHtml(inst, insts) {
	const mods = Number(inst.modsCount) || 0;
	const saves = Number(inst.savesCount) || 0;
	const mem = (((Number(inst.maxMemoryMb) || Number(STATE && STATE.config && STATE.config.maxMemoryMb) || 4096) / 1024)).toFixed(1).replace(/\.0$/, '');
	const lastPlayed = instHeroLastPlayed(inst);
	const dir = inst.gameDir || inst.gameDirectory || '—';
	const cards = insts.map(i => instCardHtml(i, i.id === inst.id)).join('');
	return `<div class="inst-workbench">
		<section class="inst-hero pg-hero" aria-labelledby="instHeroTitle">
			<div class="pg-hero-scene" aria-hidden="true"><span class="pg-scene-stars"></span><span class="pg-scene-mountains"></span><span class="pg-scene-forest"></span></div>
			<div class="inst-hero-top"><div class="pg-hero-eyebrow" id="instHeroEyebrow">${esc(t('instWorkspace.eyebrowReady', { when: lastPlayed }))}</div><div class="inst-hero-note"><span>${esc(t('instWorkspace.totalPlay'))}</span><b>${esc(fmtPlayTime(inst.totalPlaySeconds || 0))}</b></div></div>
			<div class="inst-hero-body">
				<div class="inst-hero-info"><h1 class="home-game-title" id="instHeroTitle">${esc(inst.name || t('inst.defaultLabel'))}</h1><div class="pg-hero-meta inst-hero-meta"><span><b>${esc(inst.version || '—')}</b> · ${esc(loaderDisplayName(inst.loader))}</span><span>${mods} Mods</span><span>${esc(t('instWorkspace.metaSaves', { n: saves }))}</span></div></div>
				<div class="inst-hero-actions">
					<button class="btn btn-sec" id="instOpenDir" type="button">${SG.icons.svg('folder', { size: 14 })}<span>${esc(t('instWorkspace.openDir'))}</span></button>
					<button class="btn btn-sec" id="instDetails" type="button">${SG.icons.svg('app-window', { size: 14 })}<span>${esc(t('instWorkspace.details'))}</span></button>
					<div class="inst-launch-group"><button class="btn-pri btn-launch" id="instBtnPlay" type="button" aria-label="${esc(t('instWorkspace.play'))}">${SG.icons.svg('play', { size: 16 })}<span class="inst-play-label">${esc(t('instWorkspace.play'))}</span></button><button class="btn btn-sec btn-launch-more" id="instLaunchMore" type="button" aria-label="${esc(t('instWorkspace.moreLaunch'))}" aria-haspopup="menu" aria-expanded="false">▾</button></div>
					<button class="icon-btn" id="instMore" type="button" aria-label="${esc(t('shell.more', { name: inst.name }))}" aria-haspopup="menu" aria-expanded="false">${SG.icons.svg('ellipsis', { size: 14 })}</button>
				</div>
			</div>
			<div class="inst-launch-feedback" id="instLaunchFeedback" role="status" aria-live="polite" data-state="ready"><span id="instLaunchState">${esc(t('instWorkspace.ready'))}</span><code>${mem} GB · Java</code></div>
		</section>
		<div class="inst-subnav-row">
			<div class="inst-workspace-tabs" role="tablist" aria-label="${esc(t('instWorkspace.tabsLabel'))}">
				<button class="filter active" type="button" role="tab" aria-selected="true" data-inst-tab="overview">${esc(t('instWorkspace.overview'))}</button>
				<button class="filter" type="button" role="tab" aria-selected="false" data-subtab="worlds" data-inst-tab="worlds">${esc(t('instWorkspace.worlds'))}<span class="tab-count" data-subtab-count="worlds" hidden></span></button>
				<button class="filter" type="button" role="tab" aria-selected="false" data-subtab="servers" data-inst-tab="servers">${esc(t('instWorkspace.servers'))}<span class="tab-count" data-subtab-count="servers" hidden></span></button>
				<button class="filter" type="button" role="tab" aria-selected="false" data-inst-tab="content">${esc(t('instWorkspace.content'))}<span class="tab-count" data-subtab-count="content" hidden></span></button>
				<button class="filter" type="button" role="tab" aria-selected="false" data-inst-tab="files">${esc(t('instWorkspace.files'))}</button>
				<button class="filter" type="button" role="tab" aria-selected="false" data-inst-tab="isettings">${esc(t('instWorkspace.isettings'))}</button>
			</div>
			<code class="inst-path" id="instHeroPath" title="${esc(dir)}">${esc(dir)}</code>
		</div>
		${instWorkspaceKpiHtml(inst)}
		<div class="inst-columns">
			<section class="panel inst-recent" aria-labelledby="instRecentTitle"><div class="panel-head"><h3 id="instRecentTitle">${esc(t('instWorkspace.recent'))}</h3><button class="news-more" id="instRecentTasks" type="button">${esc(t('instWorkspace.recentTasks'))}</button></div><div id="instRecentList" class="inst-recent-list" role="list">${instRecentHtml(inst)}</div><div id="homeDownloadQueue" class="ui-muted" hidden></div></section>
			<section class="panel inst-news-section" aria-labelledby="instNewsTitle"><div class="panel-head"><h3 id="instNewsTitle">${esc(t('instWorkspace.news'))}</h3><button class="news-more" id="instNewsMore" type="button">${esc(t('instWorkspace.newsMore'))}</button></div><div id="instNewsList" class="inst-news-list">${instNewsHtml()}</div></section>
		</div>
		<div id="instLibraryMount" data-inst-library-mount="1"></div>
	</div>`;
}
async function renderInstallations() {
	try { await loadState(); } catch (e) { return instWorkspaceErrorHtml(e); }
	const insts = (STATE && Array.isArray(STATE.instances)) ? STATE.instances : [];
	/* W-05：home 并入 installations，空实例时保留首次设置（onboarding）作为默认工作台内容。 */
	if (!insts.length) {
		SG.news.loadNews().then(() => SG.news.refreshSection('home')).catch(() => {});
		return renderOnboarding();
	}
	const sel = insts.find(i => i.id === selectedInstanceId) || insts[0];
	selectedInstanceId = sel.id;
	return instWorkspaceHtml(sel, insts);
}

async function renderSkins() { return SG.skins.render(); }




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
	delete host.dataset.drawer;
	delete host.dataset.logViewer;
	delete host.dataset.themeStudio;
	delete host.dataset.inspector;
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

/* ================================================================
   AI 诊断错误码显式映射（Gate R2 修复 P1-2）
   snake_case 后端错误码 → camelCase i18n 键。禁止直接拼字符串。
   ================================================================ */
function mapAiErrorCodeToI18nKey(code) {
	const map = {
		ai_auth_failed: 'diag.err.aiAuthFailed',
		ai_rate_limited: 'diag.err.aiRateLimited',
		ai_timeout: 'diag.err.aiTimeout',
		ai_response_too_large: 'diag.err.aiResponseTooLarge',
		ai_invalid_content_type: 'diag.err.aiInvalidContentType',
		ai_invalid_response: 'diag.err.aiInvalidResponse',
		ai_service_error: 'diag.err.aiServiceError',
		ai_cancelled: 'diag.err.aiCancelled',
		endpoint_not_allowed: 'diag.err.endpointNotAllowed',
		confirmation_required: 'diag.err.confirmationRequired',
		unsupported_protocol: 'diag.err.unsupportedProtocol',
		invalid_response_format: 'diag.err.aiInvalidResponse',
		ai_unavailable: 'diag.err.aiServiceError',
	};
	return Object.prototype.hasOwnProperty.call(map, code || '') ? map[code] : null;
}

/* ================================================================
   AI endpoint allowlist 前端镜像（Gate R2 修复 P1-3）
   与后端 AiEndpointPolicy 保持一致；用于 settings 页与确认面板的 UI 提示。
   ================================================================ */
const AI_ENDPOINT_ALLOWLIST_FRONTEND = ['https://api.deepseek.com/v1', 'https://api.minimaxi.com/v1'];
function isFrontendEndpointAllowed(baseUrl) {
	if (!baseUrl || typeof baseUrl !== 'string') return false;
	const normalized = baseUrl.trim().replace(/\/+$/, '');
	return AI_ENDPOINT_ALLOWLIST_FRONTEND.indexOf(normalized) !== -1;
}

/* 当前选中的 AI provider（仅显示名 + 模型，不暴露 API Key） */
function getActiveAiProviderInfo() {
	try {
		const cfg = (typeof STATE !== 'undefined' && STATE && STATE.config) ? STATE.config : (window.STATE && window.STATE.config) || null;
		if (!cfg) return { name: '—', model: '—', allowed: false, configured: false };
		const list = cfg.aiProviders || [];
		const cur = list.find(p => p.id === cfg.selectedAiProviderId);
		if (!cur) return { name: '—', model: '—', allowed: false, configured: false };
		return {
			name: cur.name || '—',
			model: cur.model || '—',
			allowed: isFrontendEndpointAllowed(cur.baseUrl),
			configured: !!(cur.baseUrl && cur.baseUrl.trim()),
		};
	} catch (_) {
		return { name: '—', model: '—', allowed: false, configured: false };
	}
}
SG.closeModal = closeModal;
SG.openModal = openModal;

/* ================================================================
   AI 提供商管理（多提供商预设）
   ================================================================ */
const AI_PRESETS = {
	deepseek: { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
	minimax_cn: { name: 'MiniMax（中国区）', baseUrl: 'https://api.minimaxi.com/v1', model: 'MiniMax-M3' },
	openai:   { name: 'OpenAI',   baseUrl: 'https://api.openai.com/v1',   model: 'gpt-4o-mini' },
	qwen:     { name: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
	zhipu:    { name: '智谱',     baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash' },
	ollama:   { name: 'Ollama',   baseUrl: 'http://localhost:11434/v1',   model: 'llama3.1' },
};


function aiActiveProvider(cfg) {
	const list = cfg.aiProviders || [];
	return list.find(p => p.id === cfg.selectedAiProviderId) || null;
}

function makeAiProviderId() {
	return 'ai-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

function openAiManage() {
	const cfg = STATE.config || {};
	const list = cfg.aiProviders || [];
	const rows = list.length ? list.map(p => {
		const active = p.id === cfg.selectedAiProviderId;
		const supported = isFrontendEndpointAllowed(p.baseUrl);
		const unsupportedBadge = supported ? '' : ' <span class="ai-unsupported">' + esc(t('diag.safetyModeBlocked') || t('diag.safetyModeNotice')) + '</span>';
		const activeBtn = active ? '' : (supported
			? `<button class="modal-btn ghost small" data-act="active">${esc(t('set.aiSetActive'))}</button>`
			: `<button class="modal-btn ghost small" data-act="active" disabled title="${esc(t('diag.safetyModeBlocked') || t('diag.safetyModeNotice'))}">${esc(t('set.aiSetActive'))}</button>`);
		return `
			<div class="ai-row" data-id="${esc(p.id)}">
				<div class="ai-info">
					<div class="ai-name">${esc(p.name)}${active ? ' <span class="ai-active">' + esc(t('set.aiActive')) + '</span>' : ''}${unsupportedBadge}</div>
					<div class="ai-sub">${esc(p.baseUrl || '—')} · ${esc(p.model || '—')} · ${p.keyConfigured ? '🔑' : ''}</div>
				</div>
				<div class="ai-actions">
					<button class="modal-btn ghost small" data-act="edit">${esc(t('set.aiEdit'))}</button>
					${activeBtn}
					<button class="modal-btn ghost small danger" data-act="del">${esc(t('set.aiDelete'))}</button>
				</div>
			</div>`;
	}).join('') : `<div class="ai-empty">${esc(t('set.aiNoProviders'))}</div>`;

	openModal(`
		<div class="modal-title">${esc(t('set.aiSection'))}</div>
		<div class="page-sub">${esc(t('set.aiEnableDesc'))}</div>
		<div class="ai-list">${rows}</div>
		<div class="modal-actions">
			<button class="modal-btn ghost" id="aiClose">${esc(t('common.close'))}</button>
			<button class="modal-btn primary" id="aiAdd">${esc(t('set.aiAdd'))}</button>
		</div>`);

	document.getElementById('aiClose').onclick = closeModal;
	document.getElementById('aiAdd').onclick = () => openAiEditor(null);
	document.querySelectorAll('.ai-row').forEach(row => {
		const id = row.dataset.id;
		row.querySelector('[data-act="edit"]').onclick = () => {
			const p = (STATE.config.aiProviders || []).find(x => x.id === id);
			if (p) openAiEditor(p);
		};
		const activeBtn = row.querySelector('[data-act="active"]');
		if (activeBtn) activeBtn.onclick = async () => {
			await saveAiProviders({ selectedAiProviderId: id });
			addRowRefresh();
		};
		const delBtn = row.querySelector('[data-act="del"]');
		if (delBtn) delBtn.onclick = async () => {
			if (!(await appConfirm({ message: t('set.aiDeleteConfirm'), confirmLabel: t('common.delete'), danger: true }))) return;
			const rest = (STATE.config.aiProviders || []).filter(x => x.id !== id);
			await saveAiProviders({ aiProviders: rest, selectedAiProviderId: id === STATE.config.selectedAiProviderId ? '' : STATE.config.selectedAiProviderId });
			addRowRefresh();
		};
	});
}

function openAiEditor(profile) {
	const cfg = STATE.config || {};
	const isNew = !profile;
	const p = profile || { id: makeAiProviderId(), name: '', baseUrl: '', model: '', apiKey: '' };
	const presets = Object.entries(AI_PRESETS).map(([k, v]) => {
		const fill = v.baseUrl === p.baseUrl && v.model === p.model;
		const supported = isFrontendEndpointAllowed(v.baseUrl);
		const label = supported ? esc(v.name) : `${esc(v.name)} (${esc(t('diag.safetyModeBlocked') || t('diag.safetyModeNotice'))})`;
		return `<option value="${k}" ${fill ? 'selected' : ''}${supported ? '' : ' disabled'}>${label}</option>`;
	}).join('') + `<option value="_custom">${esc(t('set.aiPresetCustom'))}</option>`;

	openModal(`
		<div class="modal-title">${isNew ? esc(t('set.aiAdd')) : esc(t('set.aiEdit'))}</div>
		<div class="modal-field"><span class="modal-label">${esc(t('set.aiNameName'))}</span><input class="modal-input" id="aiName" value="${esc(p.name)}" placeholder="DeepSeek"></div>
		<div class="modal-field"><span class="modal-label">${esc(t('set.aiPresetName'))}</span><select class="modal-input" id="aiPreset">${presets}</select></div>
		<div class="modal-field"><span class="modal-label">${esc(t('set.aiUrlName'))}</span><input class="modal-input" id="aiUrl" value="${esc(p.baseUrl)}" placeholder="https://api.deepseek.com/v1"></div>
		<div class="modal-field"><span class="modal-label">${esc(t('set.aiModelName'))}</span><input class="modal-input" id="aiModel" value="${esc(p.model)}" placeholder="deepseek-chat"></div>
		<div class="modal-field"><span class="modal-label">${esc(t('set.aiKeyName'))}</span><input class="modal-input" id="aiKey" type="password" placeholder="${isNew ? esc(t('set.aiKeyForNew')) : esc(t('set.aiKeyPlaceholder'))}"></div>
		<div class="modal-actions">
			<button class="modal-btn ghost" id="aiCancel">${esc(t('common.cancel'))}</button>
			<button class="modal-btn primary" id="aiOk">${esc(t('common.save'))}</button>
		</div>`);

	const sel = document.getElementById('aiPreset');
	sel.addEventListener('change', () => {
		const key = sel.value;
		if (key === '_custom' || !AI_PRESETS[key]) return;
		const pr = AI_PRESETS[key];
		document.getElementById('aiName').value = pr.name;
		document.getElementById('aiUrl').value = pr.baseUrl;
		document.getElementById('aiModel').value = pr.model;
	});

	document.getElementById('aiCancel').onclick = closeModal;
	document.getElementById('aiOk').onclick = async () => {
		const name = document.getElementById('aiName').value.trim();
		const baseUrl = document.getElementById('aiUrl').value.trim();
		const model = document.getElementById('aiModel').value.trim();
		const apiKey = document.getElementById('aiKey').value;
		if (!name || !baseUrl) { toast(t('set.aiNameRequired')); return; }
		const isAllowed = isFrontendEndpointAllowed(baseUrl);
		const cur = (STATE.config.aiProviders || []).slice();
		const existingP = cur.find(x => x.id === p.id);
		const item = { id: p.id, name, baseUrl, model, keyConfigured: apiKey ? true : !!(existingP && existingP.keyConfigured) };
		if (apiKey) item.apiKey = apiKey;
		const idx = cur.findIndex(x => x.id === p.id);
		if (idx >= 0) cur[idx] = item; else cur.push(item);
		let selId = STATE.config.selectedAiProviderId || '';
		if (!selId && isAllowed) selId = item.id;
		await saveAiProviders({ aiProviders: cur, selectedAiProviderId: selId });
		if (!isAllowed) {
			toast(t('diag.safetyModeBlocked') || t('diag.safetyModeNotice'));
		}
		addRowRefresh();
	};
}

async function saveAiProviders(extra) {
	const cfg = STATE.config || {};
	const payload = Object.assign({
		aiProviders: cfg.aiProviders || [],
		selectedAiProviderId: cfg.selectedAiProviderId || '',
	}, extra || {});
	try {
		const res = await SG.api.updateConfig(payload);
		if (res && res.config) Object.assign(STATE.config, res.config);
		else Object.assign(STATE.config, payload);
		toast(t('set.aiSaved'));
		invalidate('settings');
		const v = document.getElementById('view-settings');
		if (v) { v.innerHTML = await renderSettings(); bindSettings(v); }
	} catch (err) { toast(t('set.aiSaveFailed') + (err.message || t('common.unknownError'))); }
}

function addRowRefresh() { openAiManage(); }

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

/* 安装/更换加载器：创建时失败、或旧配置想从 Vanilla 升到 Fabric/Forge 时用。 */
async function openInstallLoaderDialog(inst) {
	if (!inst || !inst.version) { toast(t('inst.versionRequired')); return; }
	const host = openModal(`
		<div class="modal-title">${esc(t('inst.installLoader'))}</div>
		<div class="page-sub">${esc(t('inst.loaderDialogDesc', { version: inst.version }))}</div>
		<div class="iset-grid">
			<label class="iset-field"><span>${esc(t('inst.loaderLabel'))}</span>
				<select class="modal-select" id="miLoaderType">
					<option value="Fabric"${inst.loader === 'Fabric' ? ' selected' : ''}>Fabric</option>
					<option value="Forge"${inst.loader === 'Forge' ? ' selected' : ''}>Forge</option>
					<option value="NeoForge"${inst.loader === 'NeoForge' ? ' selected' : ''}>NeoForge</option>
					<option value="Quilt"${inst.loader === 'Quilt' ? ' selected' : ''}>Quilt</option>
				</select></label>
			<label class="iset-field"><span>${esc(t('inst.loaderVersionLabel'))}</span>
				<select class="modal-select" id="miLoaderVersion"><option value="">${esc(t('common.loading'))}</option></select></label>
		</div>
		<div class="modal-actions">
			<button class="modal-btn ghost" id="miCancel" type="button">${esc(t('common.cancel'))}</button>
			<button class="modal-btn primary" id="miOk" type="button">${esc(t('inst.installLoader'))}</button>
		</div>`);
	if (!host) return;
	const typeEl = document.getElementById('miLoaderType');
	const verEl = document.getElementById('miLoaderVersion');
	const load = async () => {
		verEl.innerHTML = `<option value="">${esc(t('common.loading'))}</option>`;
		try {
			const list = await SG.api.getLoaders(typeEl.value, inst.version);
			verEl.innerHTML = `<option value="">${esc(t('inst.loaderLatest'))}</option>` +
				(list || []).map(v => `<option value="${esc(v.version)}">${esc(v.version)}${v.stable ? '' : ' (beta)'}</option>`).join('');
		} catch (e) { verEl.innerHTML = `<option value="">${esc(t('inst.loaderVersionFailed'))}</option>`; }
	};
	typeEl.onchange = load;
	document.getElementById('miCancel').onclick = closeModal;
	document.getElementById('miOk').onclick = async () => {
		const ok = document.getElementById('miOk');
		ok.disabled = true;
		try {
			toast(t('inst.installingLoader', { loader: typeEl.value }));
			await SG.api.installLoader(inst.id, typeEl.value, verEl.value || '');
await loadState(true);
			await refreshInstanceSurfaces();
			closeModal();
			toast(t('inst.loaderInstalled', { loader: typeEl.value }));
		} catch (e) {
			toast(t('inst.loaderInstallFailed') + (e.message || t('common.unknownError')));
		} finally { if (ok.isConnected) ok.disabled = false; }
	};
	void load();
}

/* Mod 管理弹窗 */
async function openModManager(inst, options) {
 const host = openModal(`<div class="drawer-head"><div><div class="modal-title">${esc(t('mod.manageTitle', { name: inst.name }))}</div><p>${esc(inst.version||'—')} · ${esc(inst.loader||'Vanilla')} · <span data-mod-count>—</span> Mod · ${uiText('恢复区','Recovery')} <span data-recovery-count>—</span></p></div><button class="ui-button drawer-close" id="mCancel" aria-label="${esc(t('common.close'))}">${uiIcon('close')}</button></div><div class="drawer-tabs" role="group" aria-label="${uiText('管理视图','Manage view')}"><button id="modsListTab" aria-pressed="true">${uiText('模组列表','Mod list')} (<span data-mod-count>—</span>)</button><button id="modsRecovery" aria-pressed="false">${esc(t('mod.recoveryOpen'))} (<span data-recovery-count>—</span>)</button></div><div id="modWorkspace" class="mod-workspace"><div class="drawer-tools"><input type="search" id="modSearch" placeholder="${esc(t('mod.search'))}" aria-label="${esc(t('mod.search'))}"><button class="ui-button" id="modImportBtn" type="button" title="${esc(t('mod.importLocalHint'))}">${esc(t('mod.importLocal'))}</button><input type="file" id="modImportFile" accept=".jar" hidden><div class="mod-filters" role="group" aria-label="${esc(t('mod.filter.all'))}">${['all','enabled','disabled'].map(k=>`<button data-mod-filter="${k}" aria-pressed="${k==='all'}">${esc(t('mod.filter.'+k))} <span data-mod-filter-count="${k}">—</span></button>`).join('')}</div>
<div class="mod-updates" role="group" aria-label="${esc(t('mod.checkUpdates'))}"><button class="ui-button" id="modCheckUpdates">${esc(t('mod.checkUpdates'))}</button><button class="ui-button primary" id="modUpdateAll" hidden></button><button class="ui-button" id="modCancelUpdate" hidden>${esc(t('mod.cancelUpdate'))}</button><button class="ui-button" id="modUndoUpdates" hidden>${esc(t('mod.undoUpdates'))}</button><span class="mod-updates-status" data-updates-status></span></div></div><div class="drawer-body mod-manage-list" id="modList"><div class="loading-state">${esc(t('common.loading'))}</div></div></div><div class="drawer-body" id="modRecoveryBody" hidden></div>`);
 if (!host) return;
 host.dataset.drawer = 'true';
 const generation = host.dataset.modalGeneration;
 const alive = () => !host.hidden && host.dataset.modalGeneration === generation && host.classList.contains('show');
 document.getElementById('mCancel').onclick = closeModal;
 const workspace=document.getElementById('modWorkspace'),recoveryBody=document.getElementById('modRecoveryBody');
 const setCount=(selector,count)=>host.querySelectorAll(selector).forEach(e=>e.textContent=String(count));
 const context={alive,onCount:n=>setCount('[data-recovery-count]',n),reloadMods:()=>load()};
 const selectTab=async recovery=>{workspace.hidden=recovery;recoveryBody.hidden=!recovery;host.querySelector('#modsListTab').setAttribute('aria-pressed',String(!recovery));host.querySelector('#modsRecovery').setAttribute('aria-pressed',String(recovery));if(recovery)await openRecoveryPanel(inst,true,context);};
 document.getElementById('modsRecovery').onclick=()=>selectTab(true);
 document.getElementById('modsListTab').onclick=()=>selectTab(false);
 const list = document.getElementById('modList');
 let mods=[], filter='all', query='';
 const draw = () => {
   setCount('[data-mod-count]',mods.length);
   const instance=((STATE&&STATE.instances)||[]).find(i=>i.id===inst.id);if(instance)instance.modsCount=mods.length;
   document.querySelectorAll('[data-instance-mod-count]').forEach(e=>{if(e.dataset.instanceModCount===inst.id)e.textContent=mods.length+' Mod';});
   syncInstTabCounts();
   invalidate('home');
   for(const key of ['all','enabled','disabled'])setCount(`[data-mod-filter-count="${key}"]`,mods.filter(m=>key==='all'||!!m.enabled===(key==='enabled')).length);
   const visible=mods.filter(m=>(filter==='all'||!!m.enabled===(filter==='enabled'))&&String(m.displayName||m.fileName).toLowerCase().includes(query.toLowerCase()));
   list.innerHTML=visible.length?visible.map(m=>`<div class="mod-row ${m.enabled?'':'disabled'}"><div class="mod-row-left"><span class="mod-row-name">${esc(m.fileName)}</span><span class="mod-row-sub">${esc(m.displayName||'')} ${esc(m.version||'')} · ${esc(m.sizeText||'')}</span><span class="mod-disabled-label" ${m.enabled?'hidden':''}>${esc(t('mod.filter.disabled'))}</span></div><div class="mod-row-actions"><button class="mod-del ui-button" aria-label="${esc(t('mod.delete'))}" data-del="${esc(m.fileName)}">×</button><button class="toggle ${m.enabled?'on':''}" role="switch" aria-label="${esc(m.displayName||m.fileName)}" aria-checked="${!!m.enabled}" data-mod="${esc(m.fileName)}"></button></div></div>`).join(''):`<div class="empty-state">${esc(t(mods.length?'mod.noMatch':'mod.empty'))}</div>`;
 };
 const load = async () => {
   try { const result=await SG.api.getMods(inst.id); if(!alive())return; mods=result;draw(); }
   catch(err){if(!alive())return;list.innerHTML=`<div class="content-error" role="alert"><div class="state-icon state-icon--danger" aria-hidden="true">!</div><div class="state-main"><div class="state-title">${esc(t('mod.queryFailed'))}</div><p class="state-desc">${esc(err.message)}</p><div class="state-actions"><button class="ui-button" data-mod-retry>${esc(t('content.retry'))}</button></div></div></div>`;}
 };
 document.getElementById('modSearch').oninput=e=>{query=e.target.value;draw();};
 const importInput=document.getElementById('modImportFile'), importButton=document.getElementById('modImportBtn');
 let importingMod=false;
 const readFileBase64=file=>new Promise((resolve,reject)=>{
   const reader=new FileReader();
   reader.onload=()=>{const result=String(reader.result||'');resolve(result.slice(result.indexOf(',')+1));};
   reader.onerror=()=>reject(reader.error||new Error('读取文件失败'));
   reader.readAsDataURL(file);
 });
 const importLocalModFile=async file=>{
   if(importingMod) return;
   if(!file||!/\.jar$/i.test(file.name)){toast(t('mod.importOnlyJar'));return;}
   if(file.size>20*1024*1024){toast(t('mod.importTooLarge'));return;}
   importingMod=true; if(importButton) importButton.disabled=true;
   try{
     const base64=await readFileBase64(file);
     const res=await SG.api.importLocalMod(inst.id,file.name,base64);
     if(!alive())return;
     if(res.duplicate) toast(t('mod.importDuplicate',{name:res.fileName}));
     else { toast(t('mod.imported',{name:res.fileName})); await load(); }
   }catch(err){ if(alive()) toast(t('mod.importFailed')+(err.message||'')); }
   finally{ importingMod=false; if(importButton) importButton.disabled=false; if(importInput) importInput.value=''; }
 };
 if(importButton&&importInput){
   importButton.onclick=()=>importInput.click();
   importInput.onchange=()=>{const file=importInput.files&&importInput.files[0];if(file)importLocalModFile(file);};
 }
 if(workspace){
   const isFileDrag=e=>{
     const dt=e.dataTransfer;
     if(!dt)return false;
     const items=Array.from(dt.items||[]);
     if(items.some(i=>i.kind==='file'&&(/\.jar$/i.test((i.getAsFile&&i.getAsFile()||{}).name||'')||i.type==='application/java-archive'||i.type==='application/x-java-archive')))return true;
     if(Array.from(dt.files||[]).some(f=>/\.jar$/i.test(f.name||'')))return true;
     return Array.from(dt.types||[]).includes('Files');
   };
   let dragDepth=0;
   const clearDrop=()=>{dragDepth=0;workspace.classList.remove('mod-drop-active');};
   workspace.addEventListener('dragenter',e=>{if(!isFileDrag(e))return;e.preventDefault();dragDepth++;workspace.classList.add('mod-drop-active');});
   workspace.addEventListener('dragover',e=>{if(!isFileDrag(e))return;e.preventDefault();e.dataTransfer.dropEffect='copy';workspace.classList.add('mod-drop-active');});
   workspace.addEventListener('dragleave',e=>{dragDepth=Math.max(0,dragDepth-1);if(dragDepth===0||(e.relatedTarget&&!workspace.contains(e.relatedTarget)))clearDrop();});
   workspace.addEventListener('drop',e=>{clearDrop();const file=e.dataTransfer&&e.dataTransfer.files&&e.dataTransfer.files[0];if(file&&/\.jar$/i.test(file.name)){e.preventDefault();importLocalModFile(file);}});
 }
 host.querySelectorAll('[data-mod-filter]').forEach(b=>b.onclick=()=>{filter=b.dataset.modFilter;host.querySelectorAll('[data-mod-filter]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));draw();});
 list.onclick=async e=>{
   const b=e.target.closest('button');if(!b||b.disabled)return;
   if(b.hasAttribute('data-mod-retry')){await load();return;}
   if(b.hasAttribute('data-cancel-remove')){b.closest('.mod-inline-confirm').remove();return;}
   const row=b.closest('.mod-row');
   if(b.dataset.del){
     list.querySelectorAll('.mod-inline-confirm').forEach(x=>x.remove());
     const strip=document.createElement('div');strip.className='mod-inline-confirm';
     strip.innerHTML=`<p>${esc(t('mod.inlineRemove'))} ${esc(b.dataset.del)}</p><button class="ui-button" data-cancel-remove>${esc(t('common.cancel'))}</button><button class="ui-button confirm-remove" data-remove-file="${esc(b.dataset.del)}">${esc(t('mod.confirmRemove'))}</button>`;
     row.appendChild(strip);strip.querySelector('[data-cancel-remove]').focus();return;
   }
   if(b.dataset.mod){
     b.disabled=true;
     try{const res=await SG.api.toggleMod(inst.id,b.dataset.mod);if(!alive())return;const m=mods.find(x=>x.fileName===b.dataset.mod);
       const originalFile=b.dataset.mod;
       const nextFile=res.fileName&&res.fileName!==originalFile?res.fileName:(res.enabled?originalFile.replace(/\.disabled$/i,''):(/\.disabled$/i.test(originalFile)?originalFile:originalFile+'.disabled'));
       if(m){m.enabled=!!res.enabled;m.fileName=nextFile;}
       b.dataset.mod=nextFile;row.querySelector('.mod-row-name').textContent=nextFile;const remove=row.querySelector('[data-del]');if(remove)remove.dataset.del=nextFile;
       b.classList.toggle('on',!!res.enabled);b.setAttribute('aria-checked',String(!!res.enabled));row.classList.toggle('disabled',!res.enabled);row.querySelector('.mod-disabled-label').hidden=!!res.enabled;
       toast(t(res.enabled?'mod.enabled':'mod.disabled',{name:''}));
       for(const key of ['all','enabled','disabled'])setCount(`[data-mod-filter-count="${key}"]`,mods.filter(m=>key==='all'||!!m.enabled===(key==='enabled')).length);
       if(filter!=='all'&&!!res.enabled!==(filter==='enabled')){row.remove();document.getElementById('modSearch')?.focus();}
     }catch(err){toast(t('mod.toggleFailed')+(err.message||''));}finally{b.disabled=false;}
   }
   if(b.dataset.removeFile){
     b.disabled=true;
     try{await SG.api.deleteMod(inst.id,b.dataset.removeFile);if(!alive())return;mods=mods.filter(x=>x.fileName!==b.dataset.removeFile);draw();SG.api.listRecoveries(inst.id).then(data=>{if(alive())context.onCount((data.recoveries||[]).length);}).catch(()=>{});toast(t('mod.deleted'));document.getElementById('modSearch')?.focus();}
     catch(err){toast(t('mod.deleteFailed')+(err.message||''));b.disabled=false;}
   }
 };
 /* D3③：更新检查 + 批量更新（任务式：检查 → 建任务 → 轮询 → 撤销） */
 const upd = {
   check: document.getElementById('modCheckUpdates'),
   all: document.getElementById('modUpdateAll'),
   cancel: document.getElementById('modCancelUpdate'),
   undo: document.getElementById('modUndoUpdates'),
   pollFn: null,
   status: host.querySelector('[data-updates-status]'),
   jobId: null,
   candidates: [],
 };
 const setStatus = (text) => { if (alive()) upd.status.textContent = text; };
 upd.check.onclick = async () => {
   upd.check.disabled = true; upd.all.hidden = true; upd.undo.hidden = true;
   setStatus(t('mod.checking'));
   try {
     const data = await SG.api.getModUpdates(inst.id);
     if (!alive()) return;
     upd.candidates = data.candidates || [];
     const skipped = data.skipped || {};
     const failed = Number(skipped.queryFailed || 0);
     const noCompatible = Number(skipped.noCompatibleVersion || 0);
     if (!upd.candidates.length) {
       if (failed > 0) { setStatus(t('mod.upToDateWithFailures', { n: failed })); return; }
       if (noCompatible > 0) { setStatus(t('mod.upToDateNoCompatible', { n: noCompatible })); return; }
       setStatus(t('mod.upToDate')); return;
     }
     if (failed > 0 || noCompatible > 0) {
       setStatus(t('mod.updatesFoundWithSkips', { n: upd.candidates.length, failed, noCompatible }));
     } else {
       setStatus(t('mod.updatesFound', { n: upd.candidates.length }));
     }
     upd.all.textContent = t('mod.updateAll', { n: upd.candidates.length });
     upd.all.hidden = false;
   } catch (err) { setStatus(t('mod.updateCheckFailed') + (err.message || '')); }
   finally { upd.check.disabled = false; }
 };
 const startBatch = async (items) => {
   if (!items.length) { setStatus(t('mod.updateNoneSelected')); return; }
   upd.all.disabled = true;
   try {
     const job = await SG.api.startBatchUpdate(inst.id, items);
     if (!alive()) return;
     upd.jobId = job.jobId;
     const total = (job.items || []).length;
     const poll = async () => {
       if (!alive()) return;
       try {
         const snap = await SG.api.getBatchUpdate(inst.id, upd.jobId);
         const done = (snap.items || []).filter(x => x.status !== 'pending').length;
         const applied = (snap.items || []).filter(x => x.status === 'applied').length;
         if (snap.state === 'running') {
           upd.cancel.hidden = false;
           setStatus(t('mod.updateRunning', { done, total }));
           setTimeout(poll, 1200);
           return;
         }
         if (snap.state === 'cancelling') {
           setStatus(t('mod.updateCancelling', { done, total }));
           setTimeout(poll, 1200);
           return;
         }
         upd.all.hidden = true;
         upd.cancel.hidden = true;
         if (snap.state === 'ok') setStatus(t('mod.updateDone', { n: applied }));
         else if (snap.state === 'cancelled') setStatus(t('mod.updateCancelled', { n: applied }));
         else setStatus(t('mod.updatePartial', { file: snap.failedFile || '—' }));
         if (applied > 0) upd.undo.hidden = false;
         await load();
         setTimeout(() => { if (alive()) load(); }, 600);
       } catch (err) { setStatus(t('mod.updateCheckFailed') + (err.message || '')); }
     };
     upd.pollFn = poll;
     await poll();
   } catch (err) { setStatus(t('mod.updateStartFailed') + (err.message || '')); upd.all.disabled = false; }
 };
 upd.all.onclick = () => {
 if (!alive() || !upd.candidates.length) return;
   const returnFocus = document.activeElement;
   const overlay = document.createElement('div');
   overlay.className = 'mod-decision-overlay';
   overlay.innerHTML = `<div class="modal mod-decision-card" role="dialog" aria-modal="true" aria-label="${esc(t('mod.updateDecisionTitle', { n: upd.candidates.length }))}">
     <div class="modal-title">${esc(t('mod.updateDecisionTitle', { n: upd.candidates.length }))}</div>
     <div class="page-sub">${esc(t('mod.updateDecisionDesc'))}</div>
     <div class="mod-update-decisions">${upd.candidates.map((c, i) => `
       <label class="mod-update-row">
         <input type="checkbox" data-update-pick="${i}" checked>
         <span class="mod-update-main"><b>${esc(c.fileName)}</b>
           <small>${esc(c.installedVersionNumber || '—')} → ${esc(c.latestVersionNumber || '—')}</small>
           ${c.version && c.version.changelog ? `<details><summary>${esc(t('mod.changelog'))}</summary><p>${esc(String(c.version.changelog).slice(0, 600))}</p></details>` : ''}
         </span>
       </label>`).join('')}</div>
     <div class="modal-actions"><button class="modal-btn ghost" id="mudCancel" type="button">${esc(t('common.cancel'))}</button>
       <button class="modal-btn primary" id="mudOk" type="button">${esc(t('mod.updateSelected'))}</button></div></div>`;
   host.appendChild(overlay);
   let decisionClosed = false;
   const decisionFocusables = () => [...overlay.querySelectorAll('button,input,select,textarea,a[href],[tabindex]:not([tabindex="-1"])')]
     .filter(el => !el.disabled && el.getAttribute('tabindex') !== '-1' && !el.hidden && el.offsetParent !== null);
   const onDecisionKey = e => {
     if (!e || decisionClosed || !overlay.isConnected) return;
     if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeDecision(); return; }
     if (e.key !== 'Tab') return;
     const items = decisionFocusables();
     if (!items.length) { e.preventDefault(); return; }
     const first = items[0], last = items[items.length - 1], active = document.activeElement;
     const inside = overlay.contains(active);
     if (e.shiftKey && (active === first || !inside)) { e.preventDefault(); last.focus(); }
     else if (!e.shiftKey && (active === last || !inside)) { e.preventDefault(); first.focus(); }
   };
   const closeDecision = () => {
     if (decisionClosed) return;
     decisionClosed = true;
     if (typeof document.removeEventListener === 'function') document.removeEventListener('keydown', onDecisionKey, true);
     overlay.remove();
     if (modalDecisionCleanup === closeDecision) modalDecisionCleanup = null;
     if (returnFocus && document.contains(returnFocus) && typeof returnFocus.focus === 'function') {
       try { returnFocus.focus(); } catch (e) { /* ignore */ }
     }
   };
   modalDecisionCleanup = closeDecision;
   if (typeof document.addEventListener === 'function') document.addEventListener('keydown', onDecisionKey, true);
   overlay.querySelector('#mudCancel').onclick = closeDecision;
   overlay.querySelector('#mudOk').onclick = () => {
     const picks = [...overlay.querySelectorAll('[data-update-pick]')]
       .filter(x => x.checked)
       .map(x => upd.candidates[Number(x.dataset.updatePick)])
       .filter(Boolean)
       .map(c => ({ fileName: c.fileName, downloadUrl: c.downloadUrl, expectedSha1: c.sha1, version: c.version }));
     closeDecision();
     void startBatch(picks);
   };
   focusModalInitial(overlay);
 };
 upd.cancel.onclick = async () => {
   if (!upd.jobId) return;
   upd.cancel.disabled = true;
   try {
     await SG.api.cancelBatchUpdate(inst.id, upd.jobId);
     if (upd.pollFn) upd.pollFn();
   } catch (err) { setStatus(t('mod.updateStartFailed') + (err.message || '')); }
   finally { upd.cancel.disabled = false; }
 };
 upd.undo.onclick = async () => {
   if (!upd.jobId) return;
   upd.undo.disabled = true;
   try {
     const res = await SG.api.undoBatchUpdate(inst.id, upd.jobId);
     if (!alive()) return;
     const n = (res.undoed || []).length;
     const conflicts = (res.conflicts || []).length;
     setStatus(t('mod.undoDone', { n }) + (conflicts ? ' · ' + t('mod.undoConflict', { n: conflicts }) : ''));
     upd.undo.hidden = true;
     await load();
   } catch (err) { setStatus(t('mod.updateStartFailed') + (err.message || '')); }
   finally { upd.undo.disabled = false; }
 };

 await new Promise(resolve => requestAnimationFrame(resolve));
 await load();
 if (options && options.autoCheck && alive()) upd.check.click();
 SG.api.listRecoveries(inst.id).then(data=>{if(alive())context.onCount((data.recoveries||[]).length);}).catch(()=>{});
}

/* T-25：资源包 / 光影包管理
 * 两类包分开走各自的列表、导入、删除与打开目录；绝不把 .zip 写到另一类目录。 */
async function openPackManager(inst) {
 const host = openModal(`<div class="drawer-head"><div><div class="modal-title">${esc(t('pack.manageTitle', { name: inst.name }))}</div><p>${esc(inst.version||'—')} · ${esc(inst.loader||'Vanilla')} · ${esc(uiText('按类型分开管理','Separate by type'))}</p></div><button class="ui-button drawer-close" id="pCancel" aria-label="${esc(t('common.close'))}">${uiIcon('close')}</button></div><div class="drawer-tabs" role="group" aria-label="${esc(t('pack.manageTitle', { name: inst.name }))}"><button id="packTabResource" aria-pressed="true">${esc(t('pack.resourcePacks'))} (<span data-pack-count="resource">—</span>)</button><button id="packTabShader" aria-pressed="false">${esc(t('pack.shaders'))} (<span data-pack-count="shader">—</span>)</button></div><div id="packWorkspace" class="pack-workspace"><div class="drawer-tools"><div class="pack-toolbar"><button class="ui-button" id="packImportBtn" type="button"></button><input type="file" id="packImportFile" accept=".zip" hidden><button class="ui-button" id="packOpenBtn" type="button">${esc(t('pack.openDir'))}</button></div><div class="page-sub pack-kind-hint" data-pack-hint></div></div><div class="drawer-body pack-manage-list" id="packList"><div class="loading-state">${esc(t('common.loading'))}</div></div></div>`);
 if (!host) return;
 host.dataset.drawer = 'true';
 const generation = host.dataset.modalGeneration;
 const alive = () => !host.hidden && host.dataset.modalGeneration === generation && host.classList.contains('show');
 document.getElementById('pCancel').onclick = closeModal;
 const list = document.getElementById('packList');
 const workspace = document.getElementById('packWorkspace');
 const importBtn = document.getElementById('packImportBtn');
 const importInput = document.getElementById('packImportFile');
 const openBtn = document.getElementById('packOpenBtn');
 const hint = host.querySelector('[data-pack-hint]');
 let kind = 'resource';
 let packs = null;
 const counts = { resource: null, shader: null };
 const emptyText = () => kind === 'shader' ? t('pack.emptyShader') : t('pack.emptyResource');
 const syncChrome = () => {
   const shader = kind === 'shader';
   host.querySelector('#packTabResource').setAttribute('aria-pressed', String(!shader));
   host.querySelector('#packTabShader').setAttribute('aria-pressed', String(shader));
   importBtn.textContent = shader ? t('pack.importShader') : t('pack.importResourcePack');
   hint.textContent = shader ? t('pack.shaderHint') : t('pack.resourceHint');
   openBtn.textContent = t('pack.openDir');
   for (const k of ['resource','shader']) {
     const el = host.querySelector(`[data-pack-count="${k}"]`);
     if (el) el.textContent = counts[k] == null ? '—' : String(counts[k]);
   }
 };
 const draw = () => {
   if (!alive()) return;
   syncChrome();
   if (!Array.isArray(packs)) { list.innerHTML = `<div class="loading-state">${esc(t('common.loading'))}</div>`; return; }
   if (!packs.length) { list.innerHTML = `<div class="empty-state">${esc(emptyText())}</div>`; return; }
   list.innerHTML = packs.map(p => `<div class="pack-row"><div class="pack-row-left"><span class="pack-row-name">${esc(p.displayName || p.fileName)}</span><span class="pack-row-sub">${esc(p.fileName)} · ${esc(p.sizeText || '')}${p.packFormat ? ' · pack_format ' + esc(String(p.packFormat)) : ''}</span>${p.description ? `<span class="pack-row-desc">${esc(String(p.description).slice(0, 160))}</span>` : ''}</div><div class="pack-row-actions"><button class="pack-del ui-button" aria-label="${esc(t('pack.delete'))}" data-pack-delete="${esc(p.fileName)}">×</button></div></div>`).join('');
 };
 const load = async (targetKind) => {
   const requested = targetKind || kind;
   try {
     const result = requested === 'shader' ? await SG.api.getShaderPacks(inst.id) : await SG.api.getResourcePacks(inst.id);
     if (!alive()) return;
     counts[requested] = result.length;
     if (requested === kind) { packs = result; draw(); }
     else syncChrome();
   } catch (err) {
     if (!alive() || requested !== kind) return;
     packs = null;
     list.innerHTML = `<div class="content-error" role="alert"><div class="state-icon state-icon--danger" aria-hidden="true">!</div><div class="state-main"><div class="state-title">${esc(t('pack.queryFailed'))}</div><p class="state-desc">${esc(err.message)}</p><div class="state-actions"><button class="ui-button" data-pack-retry>${esc(t('content.retry'))}</button></div></div></div>`;
   }
 };
 const switchKind = async (next) => {
   if (next === kind) return;
   kind = next;
   packs = null;
   syncChrome();
   list.innerHTML = `<div class="loading-state">${esc(t('common.loading'))}</div>`;
   await load(kind);
 };
 document.getElementById('packTabResource').onclick = () => { void switchKind('resource'); };
 document.getElementById('packTabShader').onclick = () => { void switchKind('shader'); };
 const readFileBase64 = file => new Promise((resolve, reject) => {
   const reader = new FileReader();
   reader.onload = () => { const result = String(reader.result || ''); resolve(result.slice(result.indexOf(',') + 1)); };
   reader.onerror = () => reject(reader.error || new Error('读取文件失败'));
   reader.readAsDataURL(file);
 });
 let importing = false;
 const importPackFile = async file => {
   if (importing) return;
   if (!file || !/\.zip$/i.test(file.name)) { toast(t('pack.importOnlyZip')); return; }
   if (file.size > 20 * 1024 * 1024) { toast(t('pack.importTooLarge')); return; }
   const targetKind = kind;
   importing = true;
   importBtn.disabled = true;
   try {
     const base64 = await readFileBase64(file);
     const res = await SG.api.importPack(inst.id, targetKind, file.name, base64);
     if (!alive()) return;
     if (res.duplicate) toast(t('pack.importDuplicate', { name: res.fileName }));
     else toast(t('pack.imported', { name: res.fileName }));
     await load(targetKind);
   } catch (err) {
     if (alive()) toast(t('pack.importFailed') + (err.message || ''));
   } finally {
     importing = false;
     if (importBtn) importBtn.disabled = false;
     if (importInput) importInput.value = '';
   }
 };
 if (importBtn && importInput) {
   importBtn.onclick = () => importInput.click();
   importInput.onchange = () => { const file = importInput.files && importInput.files[0]; if (file) void importPackFile(file); };
 }
 openBtn.onclick = async () => {
   if (openBtn.disabled) return;
   openBtn.disabled = true;
   try {
     await SG.api.openPackDirectory(inst.id, kind);
     if (alive()) toast(t('pack.opened'));
   } catch (err) {
     if (alive()) toast(t('pack.openFailed') + (err.message || ''));
   } finally {
     if (openBtn) openBtn.disabled = false;
   }
 };
 if (workspace) {
   const isZipDrag = e => {
     const dt = e.dataTransfer;
     if (!dt) return false;
     const items = Array.from(dt.items || []);
     if (items.some(i => i.kind === 'file' && (/\.zip$/i.test((i.getAsFile && i.getAsFile() || {}).name || '') || i.type === 'application/zip' || i.type === 'application/x-zip-compressed'))) return true;
     if (Array.from(dt.files || []).some(f => /\.zip$/i.test(f.name || ''))) return true;
     return Array.from(dt.types || []).includes('Files');
   };
   let dragDepth = 0;
   const clearDrop = () => { dragDepth = 0; workspace.classList.remove('pack-drop-active'); };
   workspace.addEventListener('dragenter', e => { if (!isZipDrag(e)) return; e.preventDefault(); dragDepth++; workspace.classList.add('pack-drop-active'); });
   workspace.addEventListener('dragover', e => { if (!isZipDrag(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; workspace.classList.add('pack-drop-active'); });
   workspace.addEventListener('dragleave', e => { dragDepth = Math.max(0, dragDepth - 1); if (dragDepth === 0 || (e.relatedTarget && !workspace.contains(e.relatedTarget))) clearDrop(); });
   workspace.addEventListener('drop', e => {
     clearDrop();
     const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
     if (!file) return;
     e.preventDefault();
     e.stopPropagation();
     if (/\.zip$/i.test(file.name)) void importPackFile(file);
     else toast(t('pack.importOnlyZip'));
   });
 }
 list.onclick = async e => {
   const b = e.target.closest('button');
   if (!b || b.disabled) return;
   if (b.hasAttribute('data-pack-retry')) { await load(kind); return; }
   if (b.hasAttribute('data-pack-cancel')) { b.closest('.pack-inline-confirm')?.remove(); return; }
   if (b.dataset.packDelete) {
     list.querySelectorAll('.pack-inline-confirm').forEach(x => x.remove());
     const row = b.closest('.pack-row');
     if (!row) return;
     const strip = document.createElement('div');
     strip.className = 'pack-inline-confirm';
     strip.innerHTML = `<p>${esc(t('pack.deleteConfirm', { name: inst.name, file: b.dataset.packDelete }))}</p><button class="ui-button" data-pack-cancel>${esc(t('common.cancel'))}</button><button class="ui-button confirm-remove" data-pack-confirm="${esc(b.dataset.packDelete)}">${esc(t('pack.delete'))}</button>`;
     row.appendChild(strip);
     strip.querySelector('[data-pack-cancel]').focus();
     return;
   }
   if (b.dataset.packConfirm) {
     b.disabled = true;
     try {
       await SG.api.deletePack(inst.id, kind, b.dataset.packConfirm);
       if (!alive()) return;
       toast(t('pack.deleted', { name: b.dataset.packConfirm }));
       await load(kind);
     } catch (err) {
       if (alive()) toast(t('pack.deleteFailed') + (err.message || ''));
       b.disabled = false;
     }
   }
 };
 syncChrome();
 await load('resource');
 await load('shader');
}

/* 顶栏「恢复区」：优先打开当前选中实例的恢复区；没有选中实例时给明确提示。 */
function openRecoveryForSelected() {
	const inst = (STATE && STATE.instances || []).find(i => i.id === selectedInstanceId);
	if (!inst) { toast(uiText('先选择一个实例', 'Select an instance first')); return; }
	openRecoveryPanel(inst);
}
SG.openRecoveryForSelected = openRecoveryForSelected;

/* MR04：恢复区面板 —— 列出可还原的移除操作，并逐项恢复 */
async function openRecoveryPanel(inst, drawer = true, context) {
 const embedded=!!(drawer&&context);
 const requestGeneration=embedded?(context.recoverySeq=(context.recoverySeq||0)+1):0;
 const stillHere=()=>!embedded||context.alive()&&context.recoverySeq===requestGeneration&&document.getElementById('modRecoveryBody')&&!document.getElementById('modRecoveryBody').hidden;
 if(!stillHere())return;
	const fmtStamp = (v) => { try { return v ? new Date(v).toLocaleString() : '—'; } catch (e) { return '—'; } };
	const fmtSize = (n) => {
		const b = Number(n) || 0;
		if (b < 1024) return b + ' B';
		if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
		return (b / 1048576).toFixed(1) + ' MB';
	};
 const panelHtml=`
		<div class="drawer-head" ${embedded?'hidden':''}>
			<div>
				<div class="modal-title">${esc(t('recovery.title', { name: inst.name }))}</div>
				<div class="page-sub">${esc(uiText('删除不会清空文件，恢复后原样回到实例。', 'Delete does not erase files; restore puts the instance back.'))}</div>
			</div>
			<button class="ui-button drawer-close" id="rX" type="button" aria-label="${esc(t('common.close'))}">${uiIcon('close')}</button>
		</div>
		<div style="font-size:12px;color:var(--muted,#8b91a1);margin-top:6px" id="recoveryIntro"></div>
		<div id="recoveryContent" style="margin-top:10px"><div class="loading-state">${esc(t('common.loading'))}</div></div>
		<div class="modal-actions" ${embedded?'hidden':''}><button class="modal-btn primary" id="rClose">${esc(t('common.done'))}</button></div>`;
 if(embedded)document.getElementById('modRecoveryBody').innerHTML=panelHtml;else openModal(panelHtml);
	if (drawer) document.getElementById('modalHost').dataset.drawer = 'true';
	document.getElementById('rClose').onclick = closeModal;
	document.getElementById('rX')?.addEventListener('click', closeModal);
	const content = document.getElementById('recoveryContent');
	if (!content) return;
	let data;
	try {
		data = await SG.api.listRecoveries(inst.id);
        if(!stillHere())return;
	} catch (err) {
        if(!stillHere())return;
		content.innerHTML = `
			<div class="empty-state" style="padding:20px;text-align:left;gap:10px">
				<div style="font-size:13px;line-height:1.7">${esc(t('recovery.queryFailed'))}${esc((err && err.message) || t('common.unknownError'))}</div>
				<button class="modal-btn primary retry-action" id="rRetry">${esc(t('recovery.queryRetry'))}</button>
			</div>`;
		const retry = document.getElementById('rRetry');
		if (retry) { retry.onclick = () => { openRecoveryPanel(inst, drawer, context); }; retry.focus(); }
		return;
	}
	const intro = document.getElementById('recoveryIntro');
	if (intro) intro.textContent = t('recovery.intro', { days: (data && data.retentionDays) || 30 });
	const ops = (data && data.recoveries) || [];
 if(embedded)context.onCount(ops.length);
	if (!ops.length) {
		content.innerHTML = `<div class="empty-state" style="padding:28px">${esc(t('recovery.empty'))}</div>`;
		return;
	}
	const stateText = (s) => t('recovery.status.' + (s || 'quarantined'));
	content.innerHTML = ops.map(op => {
		const isReplace = op.reason === 'mod-replace';
		const reasonLabel = isReplace ? ' · ' + esc(t('recovery.reasonReplace')) : '';
		const versionLine = (isReplace && (op.oldVersion || op.newVersion))
			? `<div class="rec-versions">${esc(t('recovery.versions', { from: op.oldVersion || t('recovery.unknownVersion'), to: op.newVersion || t('recovery.unknownVersion') }))}</div>`
			: '';
		return `
		<div class="rec-row">
			<div class="rec-row-head">
				<span class="rec-status">${esc(stateText(op.status))}${reasonLabel}</span>
			${versionLine}
				<span class="rec-meta">${esc(t('recovery.at', { time: fmtStamp(op.createdAt) }))} · ${esc(t('recovery.items', { n: op.files.length, size: fmtSize(op.totalBytes) }))}</span>
			</div>
			<div class="rec-files">${op.files.map(f => `<div class="rec-file">${esc(f.relativePath)} <span class="rec-file-state">${esc(stateText(f.state))}</span>${f.error ? ' · ' + esc(f.error) : ''}</div>`).join('')}</div>
			<button class="modal-btn primary rec-restore" data-op="${esc(op.operationId)}" data-overwrite="${isReplace ? '1' : '0'}" ${op.status==='restored'?'disabled':''}>${esc(op.status==='restored'?stateText('restored'):isReplace ? t('recovery.undoReplace') : t('recovery.restore'))}</button>
		</div>`;
	}).join('');
	content.querySelectorAll('.rec-restore').forEach(btn => btn.addEventListener('click', async () => {
		const operationId = btn.dataset.op;
		const overwrite = btn.dataset.overwrite === '1';
		if (!operationId || btn.disabled) return;
		btn.disabled = true;
		try {
			const res = await SG.api.restoreRecovery(inst.id, operationId, overwrite);
			if (res.conflicts > 0) toast(t('recovery.conflictNote'));
			else if (res.ok) toast(overwrite ? t('recovery.undone') : t('recovery.restored'));
			else toast(t('recovery.partial'));
            if(embedded){if(!stillHere())return;await context.reloadMods();await openRecoveryPanel(inst,true,context);}
            else {closeModal();openRecoveryPanel(inst,drawer);}
		} catch (err) {
			toast(t('recovery.failed') + (err.message || t('common.unknownError')));
			btn.disabled = false;
		}
	}));
}

/* MR07：未完成的二分定位 —— 恢复原状态 / 继续上一有效轮 */
function drawBisectPending(content, inst, pending) {
	const conflicts = (pending.conflicts || []).map(c =>
		`<li>${esc(c.fileName)} · ${esc(c.detail || '')}</li>`).join('');
	const rounds = (pending.rounds || []).length;
	content.innerHTML = `
		<div class="diag-block">
			<div class="diag-label" style="color:var(--warn,#fbbf24)">${esc(t('bisec.pendingTitle'))}</div>
			<div style="font-size:13px;margin-top:6px">${esc(t('bisec.pendingHint', { n: rounds, time: pending.createdAt || '—' }))}</div>
			${conflicts ? `<div style="font-size:13px;margin-top:8px">${esc(t('bisec.pendingConflicts'))}</div><ul class="diag-list">${conflicts}</ul>` : ''}
			<div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap">
				<button class="modal-btn primary" id="bResumeRestore">${esc(t('bisec.resumeRestore'))}</button>
				<button class="modal-btn" id="bResumeContinue"${pending.canContinue ? '' : ' disabled'}>${esc(t('bisec.resumeContinue'))}</button>
				<button class="modal-btn ghost" id="bPendingClose">${esc(t('common.close'))}</button>
			</div>
		</div>`;
	document.getElementById('bPendingClose').onclick = closeModal;
	const run = async (action) => {
		try {
			const data = await SG.api.bisectResume(inst.id, action);
			drawBisect(content, inst, data);
		} catch (err) {
			if (err && err.payload) { drawBisectPending(content, inst, err.payload); return; }
			toast(t('bisec.failed') + (err.message || t('common.unknownError')));
		}
	};
	document.getElementById('bResumeRestore').onclick = () => run('restore');
	document.getElementById('bResumeContinue').onclick = () => run('continue');
}

async function openModBisect(inst) {
	openModal(`
		<div class="modal-title">${esc(t('bisec.title'))} · ${esc(inst.name)}</div>
		<div class="page-sub">Minecraft ${esc(inst.version || '—')} · ${esc(inst.loader || 'Vanilla')}</div>
		<div class="bisect-safety" id="bisectSafety"></div>
		<div id="bisectContent" style="margin-top:14px"><div class="loading-state">${esc(t('common.loading'))}</div></div>
		<div class="modal-actions"><button class="modal-btn primary" id="bClose">${esc(t('common.done'))}</button></div>`);
	document.getElementById('bClose').onclick = closeModal;

	const safety = document.getElementById('bisectSafety');
	if (safety) {
		safety.innerHTML = `<div class="bisect-safety-title">${esc(t('bisec.safetyTitle'))}</div>` +
			`<div class="bisect-safety-body">${esc(t('bisec.safety'))}</div>`;
	}

	const content = document.getElementById('bisectContent');
	if (!content) return;
	try {
		const pending = await SG.api.bisectPending(inst.id);
		if (pending && pending.pending) { drawBisectPending(content, inst, pending); return; }
	} catch (err) {
		content.innerHTML = `
			<div class="empty-state" style="padding:24px;text-align:left;gap:10px">
				<div style="font-size:13px;line-height:1.7">${esc(t('bisec.pendingQueryFailed'))}${esc((err && err.message) || t('common.unknownError'))}</div>
				<button class="modal-btn primary retry-action" id="bPendingRetry">${esc(t('bisec.pendingRetry'))}</button>
			</div>`;
		const retry = document.getElementById('bPendingRetry');
		if (retry) { retry.onclick = () => { openModBisect(inst); }; retry.focus(); }
		return;
	}
	content.innerHTML = `<div class="empty-state" style="padding:24px;text-align:left;gap:10px"><div style="font-size:13px;line-height:1.7">${esc(t('bisec.intro'))}</div><button class="modal-btn primary" id="bStart">${esc(t('bisec.startBtn'))}</button></div>`;
	document.getElementById('bStart').onclick = async () => {
		const startBtn = document.getElementById('bStart');
		if (startBtn) startBtn.disabled = true;
		try {
			const data = await SG.api.bisectStart(inst.id);
			drawBisect(content, inst, data);
		} catch (err) {
			content.innerHTML = `<div class="empty-state empty-state--danger" style="padding:24px">${esc(t('bisec.failed'))} ${esc(err.message || t('common.unknownError'))}</div>`;
		}
	};
}

function drawBisect(content, inst, data) {
	if (!data || !data.enabledAtStart || !data.enabledAtStart.length) {
		content.innerHTML = `<div class="empty-state" style="padding:24px">${esc(t('bisec.empty'))}</div>`;
		return;
	}
	if (data.needsRecovery) {
		const files = (data.lastResults || []).map(f => `<li>${esc(f.fileName)} · ${esc(f.state)}${f.error ? ' — ' + esc(f.error) : ''}</li>`).join('');
		content.innerHTML = `
			<div class="diag-block">
				<div class="diag-label" style="color:var(--danger,#f87171)">${esc(t('bisec.needsRecoveryTitle'))}</div>
				<div style="font-size:13px;margin-top:6px">${esc(data.recoveryError || t('bisec.needsRecoveryHint'))}</div>
				${files ? `<ul class="diag-list">${files}</ul>` : ''}
				<div style="display:flex;gap:10px;margin-top:12px">
					<button class="modal-btn primary" id="bRetryRecover">${esc(t('bisec.retryRecover'))}</button>
					<button class="modal-btn ghost" id="bCloseRecovery">${esc(t('common.close'))}</button>
				</div>
			</div>`;
		document.getElementById('bCloseRecovery').onclick = closeModal;
		document.getElementById('bRetryRecover').onclick = async () => {
			try {
				const next = await SG.api.bisectGiveUp(inst.id);
				drawBisect(content, inst, next);
			} catch (err) {
				if (err && err.payload) { drawBisect(content, inst, err.payload); return; }
				toast(t('bisec.failed') + (err.message || t('common.unknownError')));
			}
		};
		return;
	}
	if (data.finished) {
		let reason = data.finishReason ? esc(t('bisec.finishedReason')) + ' ' + esc(data.finishReason) : '';
		const culprit = data.culprit;
		content.innerHTML = `
			<div class="diag-block">
				<div class="diag-label">${esc(t('bisec.title'))}</div>
				${culprit ? `<div class="diag-rule-summary">${esc(t('bisec.finishedCulprit'))} <b>${esc(culprit)}</b></div>` : ''}
				${reason ? `<div style="color:var(--muted,#8b91a1);font-size:13px;margin-top:6px">${reason}</div>` : ''}
				<div style="color:var(--muted,#8b91a1);font-size:13px;margin-top:6px">${esc(t('bisec.restored'))}</div>
			</div>`;
		return;
	}
	const list = (data.disabledHalf || []).map(n => `<li>${esc(n)}</li>`).join('');
	content.innerHTML = `
		<div class="diag-block">
			<div class="diag-label">${esc(t('bisec.step', { n: data.step || 1 }))} · ${esc(t('bisec.candidates', { n: (data.candidates || []).length }))}</div>
			${list ? `<div style="font-size:13px;margin:8px 0 6px">${esc(t('bisec.disabledTitle'))}</div><ul class="diag-list">${list}</ul>` : ''}
			<div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap">
				<button class="modal-btn" id="bCrashed" style="background:#e0463c;color:#fff">${esc(t('bisec.crashed'))}</button>
				<button class="modal-btn primary" id="bOk">${esc(t('bisec.notCrashed'))}</button>
				<button class="modal-btn ghost" id="bGiveUp">${esc(t('bisec.giveUp'))}</button>
			</div>
		</div>`;
	const act = async (crashed) => {
		try {
			const next = await SG.api.bisectTest(inst.id, crashed, data.step);
			drawBisect(content, inst, next);
		} catch (err) {
			if (err && err.payload && err.payload.needsRecovery) { drawBisect(content, inst, err.payload); return; }
			content.innerHTML = `<div class="empty-state empty-state--danger" style="padding:24px">${esc(t('bisec.failed'))} ${esc(err.message || t('common.unknownError'))}</div>`;
		}
	};
	document.getElementById('bCrashed').onclick = () => act(true);
	document.getElementById('bOk').onclick = () => act(false);
	document.getElementById('bGiveUp').onclick = async () => {
		try {
			const next = await SG.api.bisectGiveUp(inst.id);
			drawBisect(content, inst, next);
		} catch (err) {
			if (err && err.payload && err.payload.needsRecovery) { drawBisect(content, inst, err.payload); return; }
			content.innerHTML = `<div class="empty-state empty-state--danger" style="padding:24px">${esc(t('bisec.failed'))} ${esc(err.message || t('common.unknownError'))}</div>`;
		}
	};
}
/* ================================================================
   AI 崩溃诊断
   ================================================================ */
function renderMarkdown(text) {
	const s = String(text == null ? '' : text);
	const lines = s.split('\n');
	let html = '';
	let inList = false, inOl = false;
	const closeList = () => { if (inList) { html += '</ul>'; inList = false; } if (inOl) { html += '</ol>'; inOl = false; } };
	lines.forEach(line => {
		if (/^#{1,3}\s/.test(line)) {
			closeList();
			const level = line.match(/^#+/)[0].length;
			html += `<h${Math.min(level, 3)}>${esc(line.replace(/^#{1,3}\s*/, ''))}</h${Math.min(level, 3)}>`;
		} else if (/^\s*-\s+/.test(line) || /^\s*\*\s+/.test(line)) {
			if (!inList) { closeList(); html += '<ul>'; inList = true; }
			html += `<li>${esc(line.replace(/^\s*[-*]\s+/, ''))}</li>`;
		} else if (/^\s*\d+\.\s+/.test(line)) {
			if (!inOl) { closeList(); html += '<ol>'; inOl = true; }
			html += `<li>${esc(line.replace(/^\s*\d+\.\s+/, ''))}</li>`;
		} else if (!line.trim()) {
			closeList();
		} else {
			closeList();
			let t = esc(line);
			t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
			t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
			html += `<p>${t}</p>`;
		}
	});
	closeList();
	return html;
}

/* MR08：诊断历史与导出（本地报告，已脱敏） */
async function openDiagnoseHistory(inst) {
	const fmtStamp = (v) => { try { return v ? new Date(v).toLocaleString() : '—'; } catch (e) { return '—'; } };
	openModal(`
		<div class="modal-title">${esc(t('diag.historyTitle', { name: inst.name }))}</div>
		<div id="diagHistoryContent" style="margin-top:10px"><div class="loading-state">${esc(t('common.loading'))}</div></div>
		<div class="modal-actions"><button class="modal-btn primary" id="dhClose">${esc(t('common.close'))}</button></div>`);
	document.getElementById('dhClose').onclick = closeModal;
	const content = document.getElementById('diagHistoryContent');
	if (!content) return;

	let data;
	try {
		data = await SG.api.diagnoseHistory(inst.id);
	} catch (err) {
		content.innerHTML = `
			<div class="empty-state" style="padding:20px;text-align:left;gap:10px">
				<div style="font-size:13px;line-height:1.7">${esc(t('diag.historyFailed'))}${esc((err && err.message) || t('common.unknownError'))}</div>
				<button class="modal-btn primary retry-action" id="dhRetry">${esc(t('diag.historyRetry'))}</button>
			</div>`;
		const retry = document.getElementById('dhRetry');
		if (retry) { retry.onclick = () => { openDiagnoseHistory(inst); }; retry.focus(); }
		return;
	}

	const reports = (data && data.reports) || [];
	const notice = (data && data.notice)
		? `<div style="font-size:12px;color:var(--warn,#fbbf24);margin-bottom:8px">${esc(data.notice)}</div>`
		: '';
	if (!reports.length) {
		content.innerHTML = notice + `<div class="empty-state" style="padding:24px">${esc(t('diag.historyEmpty'))}</div>`;
		return;
	}

	const statusText = (s) => t('diag.status.' + (s || 'completed'));
	content.innerHTML = notice + `
		<label style="display:flex;align-items:center;gap:8px;font-size:12px;margin-bottom:10px">
			<input type="checkbox" id="dhIncludeEvidence"> ${esc(t('diag.includeEvidence'))}
		</label>` + reports.map(r => `
		<div class="rec-row">
			<div class="rec-row-head">
				<span class="rec-status">${esc(statusText(r.status))}</span>
				<span class="rec-meta">${esc(fmtStamp(r.createdAt))} · ${esc(t('diag.redactionCount', { n: r.redactionTotal || 0 }))}</span>
			</div>
			<div class="rec-files">${esc(r.summary || '')}</div>
			<div style="display:flex;gap:8px">
				<button class="modal-btn small" data-export="md" data-report="${esc(r.reportId)}">${esc(t('diag.exportMd'))}</button>
				<button class="modal-btn small" data-export="json" data-report="${esc(r.reportId)}">${esc(t('diag.exportJson'))}</button>
			</div>
		</div>`).join('');

	content.querySelectorAll('[data-export]').forEach(btn => btn.addEventListener('click', async () => {
		const cb = document.getElementById('dhIncludeEvidence');
		await downloadDiagnoseReport(inst, btn.dataset.report, btn.dataset.export, !!(cb && cb.checked));
	}));
}

async function downloadDiagnoseReport(inst, reportId, format, includeEvidence) {
	try {
		const res = await SG.api.diagnoseExport(inst.id, reportId, format, includeEvidence);
		if (!res.ok) { toast(t('diag.exportFailed') + 'HTTP ' + res.status); return; }
		const blob = new Blob([res.text], { type: format === 'json' ? 'application/json' : 'text/markdown' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = 'pineglow-diagnose-' + reportId + (format === 'json' ? '.json' : '.md');
		document.body.appendChild(a);
		a.click();
		document.body.removeChild(a);
		setTimeout(() => URL.revokeObjectURL(url), 4000);
		toast(t('diag.exported'));
	} catch (err) {
		toast(t('diag.exportFailed') + (err.message || t('common.unknownError')));
	}
}

async function openAiDiagnose(inst) {
	const provider = getActiveAiProviderInfo();
	const providerName = provider.name;
	const modelName = provider.model;

	openModal(`
		<div class="modal-title">${esc(t('diag.title'))}</div>
		<div class="page-sub">Minecraft ${esc(inst.version || '—')} · ${esc(inst.loader || 'Vanilla')}</div>
		<div id="diagContent" style="margin-top:14px">${renderConfirmPanel(providerName, modelName, provider.allowed, provider.configured)}</div>
		<div class="modal-actions">
			<button class="modal-btn primary" id="dConfirmSend"${provider.allowed ? '' : ' disabled title="' + esc(t('diag.safetyModeBlocked')) + '"'}>${esc(t('diag.confirmSendAi'))}</button>
			<button class="modal-btn ghost" id="dConfirmLocal">${esc(t('diag.confirmLocalOnly'))}</button>
			<button class="modal-btn ghost" id="dHistory">${esc(t('diag.history'))}</button>
			<button class="modal-btn" id="dConfirmCancel">${esc(t('diag.confirmCancel'))}</button>
		</div>`);

	const content = document.getElementById('diagContent');
	if (!content) return;

	const sendBtn = document.getElementById('dConfirmSend');
	const localBtn = document.getElementById('dConfirmLocal');
	const cancelBtn = document.getElementById('dConfirmCancel');
	const historyBtn = document.getElementById('dHistory');
	if (historyBtn) historyBtn.onclick = () => { closeModal(); openDiagnoseHistory(inst); };
	const explicitExitCode = arguments[1] && arguments[1].exitCode;
	let mode = null; // 'ai' | 'local' | null

	const controller = new AbortController();
	let token = 0;
	let closed = false; // v2 幂等 teardown 标志

	let currentOp = null;

	let _newOperationIdCounter = 0;
	function newOperationId() {
		const g = (typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null));
		const c = g && g.crypto;
		try {
			if (c && typeof c.randomUUID === 'function') return c.randomUUID();
		} catch (_) { /* fallthrough */ }
		if (c && typeof c.getRandomValues === 'function') {
			const buf = new Uint8Array(16);
			c.getRandomValues(buf);
			buf[6] = (buf[6] & 0x0f) | 0x40;
			buf[8] = (buf[8] & 0x3f) | 0x80;
			const hex = [];
			for (let i = 0; i < 16; i++) hex.push(buf[i].toString(16).padStart(2, '0'));
			return (hex.slice(0, 4).join('') + '-' + hex.slice(4, 6).join('') + '-' + hex.slice(6, 8).join('') + '-' + hex.slice(8, 10).join('') + '-' + hex.slice(10, 16).join(''));
		}
		_newOperationIdCounter = (typeof _newOperationIdCounter === 'number' ? _newOperationIdCounter : 0) + 1;
		const ts = (typeof Date !== 'undefined' && typeof Date.now === 'function') ? Date.now().toString(36) : '0';
		return 'op-ts-' + ts + '-' + _newOperationIdCounter.toString(36);
	}

	function cancelOnce() {
		const op = currentOp;
		if (!op) return;
		if (!op.started || op.settled || op.cancelSent) return;
		op.cancelSent = true;
		const id = op.id;
		const targetInstanceId = inst.id;
		try {
			Promise.resolve()
				.then(() => SG.api.cancelDiagnoseInstance(targetInstanceId, id))
				.catch(() => { /* logged in api layer; UI 不需要显式 toast */ });
		} catch (_) {
		}
	}

	function bestEffortCancelOnUnload(id) {
		try {
			const g = (typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null));
			const XHR = g && g.XMLHttpRequest;
			const tokenVal = (typeof window !== 'undefined' && window.SG && window.SG.apiToken) ? String(window.SG.apiToken) : '';
			if (typeof XHR !== 'function') return;
			const xhr = new XHR();
			xhr.open('POST', '/api/instances/' + encodeURIComponent(inst.id) + '/diagnose/cancel', false);
			try { xhr.setRequestHeader('Content-Type', 'application/json'); } catch (_) {}
			try { xhr.setRequestHeader('X-Pineglow-Token', tokenVal); } catch (_) {}
			xhr.send(JSON.stringify({ operationId: id || '' }));
		} catch (_) { /* unload 期间任何异常都吞掉 */ }
	}

	cancelBtn.onclick = () => {
		try { controller.abort(); } catch (_) {}
		try { teardown(); } catch (_) {}
		try { closeModal(); } catch (_) {}
	};

	const myGen = parseInt(document.getElementById('modalHost').dataset.modalGeneration || '0', 10);
	registerModalAborter(myGen, () => {
		try { controller.abort(); } catch (_) { }
		try { teardown(); } catch (_) { }
	});

	const onBeforeUnload = () => {
		try { controller.abort(); } catch (_) { }
		const op = currentOp;
		if (op && op.started && !op.settled && !op.cancelSent) {
			op.cancelSent = true;
			bestEffortCancelOnUnload(op.id);
		}
	};
	window.addEventListener('beforeunload', onBeforeUnload);
	window.addEventListener('pagehide', onBeforeUnload);

	function teardown() {
		if (closed) return;
		closed = true;
		try { token += 1; } catch (_) {}
		try { controller.abort(); } catch (_) { }
		try { cancelOnce(); } catch (_) { }
		try { window.removeEventListener('beforeunload', onBeforeUnload); } catch (_) { }
		try { window.removeEventListener('pagehide', onBeforeUnload); } catch (_) { }
		try { unregisterModalAborter(myGen); } catch (_) { }
	}

	sendBtn.onclick = () => { mode = 'ai'; runDiag('ai'); };
	localBtn.onclick = () => { mode = 'local'; runDiag('local'); };

	async function runDiag(selectedMode) {
		const operationId = newOperationId();
		token += 1;
		const myToken = token;
		currentOp = { id: operationId, started: true, settled: false, cancelSent: false };
		sendBtn.disabled = true;
		localBtn.disabled = true;
		cancelBtn.disabled = true;
		content.innerHTML = `<div class="loading-state">${esc(t('diag.analyzing'))}</div><div style="margin-top:10px"><button class="modal-btn ghost" id="dCancelRequest">${esc(t('diag.cancelButton'))}</button></div>`;
		const cancelReqBtn = document.getElementById('dCancelRequest');
		if (cancelReqBtn) cancelReqBtn.onclick = () => {
			try { teardown(); } catch (_) { }
			try { closeModal(); } catch (_) { }
		};

		let data;
		try {
			const diagExitCode = getInstanceLastExitCode(inst && inst.id, explicitExitCode);
			data = await SG.api.diagnoseInstance(inst.id, {
				operationId: operationId,
				confirmAiSend: selectedMode === 'ai',
				localOnly: selectedMode === 'local',
				signal: controller.signal,
				locale: SG.locale,
				exitCode: diagExitCode,
			});
		} catch (e) {
			if (myToken !== token) return;
			const msg = e && e.name === 'AbortError' ? t('diag.err.aiCancelled') : (e && e.message) || t('diag.failed');
			content.innerHTML = `<div class="empty-state empty-state--danger" style="padding:24px">${esc(msg)}</div><div class="modal-actions"><button class="modal-btn primary" id="dClose">${esc(t('common.done'))}</button></div>`;
			document.getElementById('dClose').onclick = closeModal;
			return;
		}

		if (myToken !== token) return; // 已过期 / 弹窗已关闭
		if (currentOp && currentOp.id === operationId) {
			currentOp.settled = true;
		}
		if (!data || !data.ok) {
			content.innerHTML = `<div class="empty-state" style="padding:24px">${esc(t('diag.failed'))}</div><div class="modal-actions"><button class="modal-btn primary" id="dClose">${esc(t('common.done'))}</button></div>`;
			document.getElementById('dClose').onclick = closeModal;
			return;
		}
		renderResult(data, myToken, controller, selectedMode);
	}

	function renderResult(data, myToken, controller, selectedMode) {
		const rule = data.rule || {};
		const structured = data.aiResult || {};
		const causes = structured.causes || [];
		const actions = structured.actions || [];
		const mods = data.mods || { issues: [] };
		const issues = (mods.issues || []).map(i => `<li>${esc(i.title)}：${esc(i.description)}</li>`).join('');
		const errorKey = structured.errorCode ? mapAiErrorCodeToI18nKey(structured.errorCode) : null;
		const errorMsg = errorKey ? t(errorKey) : (structured.summary || structured.errorCode || '');
		const KIND_KEYS = { fact: 'diag.kind.fact', inference: 'diag.kind.inference' };
		function normalizeKind(rawKind) {
			const k = typeof rawKind === 'string' ? rawKind : '';
			if (Object.prototype.hasOwnProperty.call(KIND_KEYS, k)) return k;
			return 'unknown';
		}
		function kindBadgeHtml(rawKind) {
			const safe = normalizeKind(rawKind);
			const labelKey = KIND_KEYS[safe] || 'diag.kind.unknown';
			return `<span class="diag-kind-badge diag-kind-${safe}" data-diag-kind="${esc(safe)}" title="${esc(t('diag.kind.source.' + safe))}">${esc(t(labelKey))}</span>`;
		}
		function isValidConfidence(v) {
			return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
		}
		function confidenceBlockHtml(conf, status) {
			if (!isValidConfidence(conf)) return '';
			const pct = Math.round(conf * 100);
			const insufficient = status === 'insufficient_information';
			const lowClass = (conf < 0.4 || insufficient) ? ' diag-confidence-low' : '';
			const lowBlock = (conf < 0.4 || insufficient) ? `<div class="diag-low-confidence">${esc(insufficient ? t('diag.insufficientInfoNote') : t('diag.lowConfidence'))}</div>` : '';
			return `<div class="diag-confidence${lowClass}"><span class="diag-confidence-value">${esc(t('diag.confidence'))}: ${pct}%</span><span class="diag-confidence-note">${esc(t('diag.confidenceNote'))}</span></div>${lowBlock}`;
		}
		const KNOWN_ACTION_TYPES = { disable_mod: true };
		function isKnownAction(action) {
			return action && typeof action.actionType === 'string' && Object.prototype.hasOwnProperty.call(KNOWN_ACTION_TYPES, action.actionType);
		}
		const aiConfigured = data.configured !== false;
		const isLocalOnly = selectedMode === 'local' || data.localOnly === true;
		const showAiBlock = aiConfigured && !isLocalOnly;

		function dispatchBlockHtml() {
			if (isLocalOnly) return '';
			const dispatch = data.aiDispatch;
			if (!dispatch || typeof dispatch !== 'object') return '';
			const provider = typeof dispatch.providerName === 'string' ? dispatch.providerName : '';
			const model = typeof dispatch.model === 'string' ? dispatch.model : '';
			const sentAtUtc = typeof dispatch.sentAtUtc === 'string' ? dispatch.sentAtUtc : '';
			if (!sentAtUtc) return '';
			const parsed = new Date(sentAtUtc);
			if (isNaN(parsed.getTime())) return '';
			const looksIsoUtc = /(Z|[+-]\d{2}:?\d{2})$/i.test(sentAtUtc);
			if (!looksIsoUtc) return '';
			let timeZone = '';
			try {
				timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
			} catch (e) {
				timeZone = '';
			}
			const tzOffsetMinutes = parsed.getTimezoneOffset(); // 本地相对 UTC 的分钟数（西正东负）
			const sign = tzOffsetMinutes > 0 ? '-' : '+';
			const absMin = Math.abs(tzOffsetMinutes);
			const offsetStr = `GMT${sign}${String(Math.floor(absMin / 60)).padStart(2, '0')}:${String(absMin % 60).padStart(2, '0')}`;
			const dateStr = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')} ${String(parsed.getHours()).padStart(2, '0')}:${String(parsed.getMinutes()).padStart(2, '0')}:${String(parsed.getSeconds()).padStart(2, '0')}`;
			const timeStr = `${dateStr} ${timeZone ? timeZone + ' ' : ''}${offsetStr}`;
			const failedOrCancelled = !!structured.errorCode && structured.status !== 'confirmation_required'
				|| data.aiError;
			const i18nKey = failedOrCancelled ? 'diag.dispatch.failed' : 'diag.dispatch.sent';
			const cls = failedOrCancelled ? 'diag-dispatch diag-dispatch-failed' : 'diag-dispatch';
			return `<div class="${cls}"><span class="diag-dispatch-dot" aria-hidden="true"></span><span class="diag-dispatch-text">${esc(t(i18nKey, { provider: provider || '?', model: model || '?', time: timeStr }))}</span></div>`;
		}
		let html = '';
		html += `<div class="diag-block"><div class="diag-label">${esc(t('diag.ruleTitle'))}</div>`;
		html += `<div class="diag-rule-summary">${esc(rule.summary || t('diag.noTail'))}</div>`;
		if ((rule.suggestions || []).length) {
			html += `<ul class="diag-list">${(rule.suggestions || []).map(s => `<li>${esc(s)}</li>`).join('')}</ul>`;
		}
		const ga = data.graphicsApi;
		if (ga && typeof ga === 'object' && ga.canFix === true && isSafeGraphicsFixPath(ga.fixPath)) {
			const currentLabel = ga.current || 'Default';
			html += `<div class="diag-suspect-row diag-graphics-api" data-graphics-api-row="1"><span>${esc(t('diag.graphicsApiCurrent', { current: currentLabel }))}</span><button class="modal-btn small primary" type="button" id="dFixGraphicsApi" data-fix-graphics-api="${esc(ga.fixPath.trim())}">${esc(t('diag.fixGraphicsApi'))}</button></div>`;
		}
		if (!aiConfigured) {
			html += `<div class="diag-local-only-hint"><div class="diag-local-only-banner">${esc(t('diag.localOnlyUpsell'))}</div></div>`;
		}
		if (issues) html += `<div class="diag-mods-title">${esc(t('diag.modsTitle'))}</div><ul class="diag-list">${issues}</ul>`;
		html += `</div>`;
		if (isLocalOnly) {
			html += `<div class="diag-block diag-local-only-hint"><div class="diag-local-only-banner">${esc(t('diag.localOnlyHint'))}</div></div>`;
		}
		if (showAiBlock) {
			const preBadge = dispatchBlockHtml();
			if (preBadge) html += `<div class="diag-block diag-dispatch-block">${preBadge}</div>`;
		}
		if (structured.summary && showAiBlock && (structured.ok !== false && !structured.errorCode || structured.status === 'confirmation_required')) {
			html += `<div class="diag-block"><div class="diag-label">${esc(t('diag.aiTitle'))}</div>`;
			html += `<div class="diag-rule-summary">${esc(structured.summary)}</div>`;
			if (structured.status !== 'confirmation_required') {
				html += confidenceBlockHtml(structured.confidence, structured.status);
			}
			if (structured.status === 'confirmation_required') {
				html += `<div style="color:var(--warn,#fbbf24);font-size:13px;margin-top:6px">${esc(errorMsg || t('diag.err.confirmationRequired'))}</div>`;
			}
			if (structured.status === 'insufficient_information') {
				html += `<div class="diag-insufficient-info"><div class="diag-insufficient-info-title">${esc(t('diag.insufficientInfoTitle'))}</div><div class="diag-insufficient-info-note">${esc(t('diag.insufficientInfoNote'))}</div></div>`;
			}
			if (causes.length && structured.status !== 'confirmation_required') {
				html += '<div class="diag-mods-title">' + esc(t('diag.causes')) + '</div>';
				causes.forEach(cause => {
					const evidence = cause.evidence || [];
					html += '<details class="diag-cause" data-diag-cause-kind="' + esc(normalizeKind(cause.kind)) + '"><summary>' + esc(cause.title || t('diag.unknownCause')) + ' ' + kindBadgeHtml(cause.kind) + '</summary>';
					html += '<p>' + esc(cause.description || '') + '</p>';
					if (evidence.length) html += '<div class="diag-evidence-title">' + esc(t('diag.evidenceTitle')) + '</div><ul class="diag-evidence">' + evidence.map(item => '<li>' + esc(item) + '</li>').join('') + '</ul>';
					html += '</details>';
				});
			}
			if (structured.missingInformation?.length) html += '<div class="diag-mods-title diag-missing-info-title">' + esc(t('diag.missingInfoTitle')) + '</div><ul class="diag-list diag-missing-info">' + structured.missingInformation.map(item => '<li>' + esc(item) + '</li>').join('') + '</ul>';
			if (structured.warnings?.length) html += '<div class="diag-mods-title">' + esc(t('diag.warnings')) + '</div><ul class="diag-list">' + structured.warnings.map(item => '<li>' + esc(item) + '</li>').join('') + '</ul>';
			if (actions.length && structured.status !== 'confirmation_required') {
				html += '<div class="diag-mods-title">' + esc(t('diag.actions')) + '</div>';
				actions.forEach(action => {
					if (!isKnownAction(action) || !action.target) {
						html += '<div class="diag-suspect-row diag-action-unknown"><span>' + esc(action.title || '') + '</span><span class="diag-action-note">' + esc(t('diag.actionUnknown')) + '</span></div>';
						return;
					}
					const risky = action.risk === 'high';
					const modifyLabel = esc(t('diag.actionModify'));
					html += '<div class="diag-suspect-row diag-action-modify"><span>' + esc(action.title) + ' <span class="diag-action-modify-label">(' + modifyLabel + ')</span></span><button class="modal-btn small' + (risky ? ' ghost' : '') + '" data-action="' + esc(action.actionType) + '" data-target="' + esc(action.target || '') + '">' + esc(risky ? t('diag.confirmAction') : t('diag.doAction')) + '</button></div>';
				});
			}
			html += '</div>';
		}
		const suspects = data.suspectMods || [];
		if (suspects.length && structured.status !== 'confirmation_required' && showAiBlock) {
			html += '<div class="diag-block"><div class="diag-label">' + esc(t('diag.suspectTitle')) + '</div>';
			suspects.forEach(name => {
				const modifyLabel = esc(t('diag.actionModify'));
				html += '<div class="diag-suspect-row diag-action-modify"><span>' + esc(name) + ' <span class="diag-action-modify-label">(' + modifyLabel + ')</span></span><button class="modal-btn small" data-suspect="' + esc(name) + '">' + esc(t('diag.disableMod')) + '</button></div>';
			});
			html += '</div>';
		}
		if (structured.errorCode && structured.status !== 'confirmation_required' && showAiBlock) {
			html += `<div class="diag-block"><div class="diag-label">${esc(t('diag.aiTitle'))}</div><div style="color:var(--warn,#fbbf24);font-size:13px">${esc(errorMsg || t('diag.aiFailed'))} ${esc(structured.errorCode)}</div></div>`;
		} else if (!aiConfigured) {
			html += `<div class="diag-block"><div class="diag-label">${esc(t('diag.aiTitle'))}</div><div style="color:var(--muted,#8b91a1);font-size:13px">${esc(t('diag.notConfigured'))}</div></div>`;
		}
		html += `<div class="diag-privacy">${esc(t('diag.privacy'))}</div>`;
		content.innerHTML = html;
		bindActionButtons();
	}

	function bindActionButtons() {
		content.querySelectorAll('[data-action]').forEach(btn => btn.addEventListener('click', async () => {
			const actionType = btn.dataset.action;
			const target = btn.dataset.target;
			if (actionType !== 'disable_mod' || !target) return;
			if (!(await appConfirm({ message: t('diag.confirmDisable', { name: target }), confirmLabel: t('diag.disableMod'), danger: true }))) return;
			btn.disabled = true;
			try {
				await SG.api.toggleMod(inst.id, target);
				toast(t('diag.modDisabled', { name: target }));
				btn.textContent = t('diag.disabled');
			} catch (err) {
				btn.disabled = false;
				toast(t('diag.modDisableFailed') + (err.message || ''));
			}
		}));
		content.querySelectorAll('[data-fix-graphics-api]').forEach(btn => btn.addEventListener('click', async () => {
			const fixPath = btn.dataset.fixGraphicsApi;
			if (!isSafeGraphicsFixPath(fixPath) || btn.disabled) return;
			btn.disabled = true;
			try {
				const res = await SG.api.fixGraphicsApiPreferOpenGl(inst.id, fixPath);
				if (!res || res.ok === false) {
					throw new Error((res && (res.message || res.error)) || '');
				}
				toast(t('diag.graphicsApiFixed'));
				btn.textContent = t('diag.graphicsApiFixed');
			} catch (err) {
				btn.disabled = false;
				const msg = extractApiErrorMessage(err);
				toast(msg || t('common.unknownError'));
			}
		}));
		content.querySelectorAll('[data-suspect]').forEach(btn => btn.addEventListener('click', async () => {
			const name = btn.dataset.suspect;
			if (!name) return;
			if (!(await appConfirm({ message: t('diag.confirmDisable', { name }), confirmLabel: t('diag.disableMod'), danger: true }))) return;
			btn.disabled = true;
			try {
				await SG.api.toggleMod(inst.id, name);
				toast(t('diag.modDisabled', { name }));
				btn.textContent = t('diag.disabled');
			} catch (err) {
				btn.disabled = false;
				toast(t('diag.modDisableFailed') + (err.message || ''));
			}
		}));
	}
}

function renderConfirmPanel(providerName, modelName, allowed, configured) {
	const safeProvider = esc(providerName || '—');
	const safeModel = esc(modelName || '—');
	const blockedNotice = configured === false
		? `<div class="diag-confirm-blocked">${esc(t('diag.aiNotConfigured'))}</div>`
		: (allowed === false ? `<div class="diag-confirm-blocked">${esc(t('diag.safetyModeBlocked') || t('diag.safetyModeNotice'))}</div>` : '');
	return `
		<div class="diag-confirm-panel">
			<div class="diag-confirm-title">${esc(t('diag.confirmPanelTitle'))}</div>
			<div class="diag-confirm-intro">${esc(t('diag.confirmPanelIntro'))}</div>
			<div class="diag-confirm-row"><span class="diag-confirm-label">${esc(t('diag.confirmPanelProvider'))}</span><span class="diag-confirm-value">${safeProvider}</span></div>
			<div class="diag-confirm-row"><span class="diag-confirm-label">${esc(t('diag.confirmPanelModel'))}</span><span class="diag-confirm-value">${safeModel}</span></div>
			<div class="diag-confirm-row"><span class="diag-confirm-label">${esc(t('diag.confirmPanelData'))}</span><span class="diag-confirm-value">${esc(t('diag.confirmPanelDataSummary'))}</span></div>
			<div class="diag-confirm-notice">${esc(t('diag.safetyModeNotice'))}</div>
			${blockedNotice}
		</div>`;
}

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

/* ================================================================
   Worlds 世界
   ================================================================ */
function collectionErrorHtml(nav, error) {
	return `<div class="download-source-error" data-list-error="${esc(nav)}" role="alert" style="grid-column:1 / -1">
		<div class="state-main"><div class="state-title">${esc(t(nav + '.loadFailed'))}</div>
		<p class="state-desc">${esc(t('collection.loadFailedDesc'))}</p>
		<details class="tech-details"><summary>${esc(t('content.techDetails'))}</summary><pre class="tech-body">${esc(error && error.message || error || t('common.unknownError'))}</pre></details>
		<div class="state-actions"><button class="download-retry-btn" data-list-retry="${esc(nav)}">${esc(t('dl.retry'))}</button></div></div></div>`;
}

function bindCollectionRetry(el, nav) {
	el.querySelector('[data-list-retry]')?.addEventListener('click', async e => {
		const button = e.currentTarget;
		if (button.disabled || currentView !== nav || !el.isConnected) return;
		button.disabled = true;
		try { invalidate(nav); await goTo(nav); }
		finally { if (button.isConnected) button.disabled = false; }
	});
}

async function renderWorlds() {
	let worlds = [];
	let error = null;
	try { worlds = await SG.api.getWorlds(STATE && Array.isArray(STATE.instances) ? STATE.instances : undefined); navigationCounts.worlds = worlds.length; syncInstTabCounts(); } catch (e) { error = e; }
	let recoveries = [];
	let recoveryError = null;
	try {
		recoveries = typeof SG.api.listSaveRecoveries === 'function' ? await SG.api.listSaveRecoveries(instanceIdForWorlds(worlds)) : [];
	} catch (e) { recoveryError = e; }
	const cards = error ? collectionErrorHtml('worlds', error) : worlds.length ? worlds.map(w => `
		<div class="world-card" data-inst="${esc(w.instanceId)}" data-folder="${esc(w.folderName)}">
			<div class="world-icon">${uiIcon('world')}</div>
			<div class="world-meta">
				<span class="world-name">${esc(w.name)}</span>
				<span class="world-sub">${esc(w.instance || t('worlds.unknownInstance'))} · ${esc(w.lastPlayed || '')}</span>
			</div>
			<span class="world-size">${esc(w.size || '—')}</span><button class="world-btn" data-world-manage>${uiText('管理存档','Manage world')}</button>
		</div>`).join('')
		: `<div class="empty-state"><div class="es-icon">🗺️</div>${esc(t('worlds.empty'))}</div>`;
	const recoveryHtml = renderSaveRecoveryList(recoveries, recoveryError);
	return `
	<div class="content-view">
		<div class="list-panel-head">
			<div class="list-heading"><h2>${esc(t('worlds.title'))}</h2><p>${esc(t('worlds.subtitle'))}</p></div>
			${uiSearch('worldSearch',uiText('搜索存档…','Search worlds…'))}
		</div>
		<div class="list-grid">${cards}</div>
		${recoveryHtml}
	</div>`;
}

/* M2-1①：已删除存档列表。**查询失败必须显示错误与重试入口**，不能显示成空列表 ——
 * 那会让用户以为"没东西可恢复"，从而放弃本该能找回的存档。 */
function renderSaveRecoveryList(recoveries, error) {
	if (error) {
		return `<div class="recovery-panel"><div class="wb-label">${esc(t('worlds.deletedList'))}</div>
			<div class="content-error" role="alert"><div class="state-icon state-icon--danger" aria-hidden="true">!</div><div class="state-main"><div class="state-title">${esc(t('worlds.loadFailed'))}</div>
			<div class="state-actions"><button class="ui-button" data-recovery-retry>${esc(t('content.retry'))}</button></div></div></div></div>`;
	}
	if (!recoveries || !recoveries.length) {
		return `<div class="recovery-panel"><div class="wb-label">${esc(t('worlds.deletedList'))}</div>
			<p class="ui-muted">${esc(t('worlds.deletedEmpty'))}</p></div>`;
	}
	const days = recoveries[0].retentionDays || 30;
	const rows = recoveries.map(r => {
		const status = r.status || 'quarantined';
		const canRestore = status === 'quarantined' || status === 'quarantining'
			|| (status === 'failed' && !!r.protectedCopy);
		const canPurge = status === 'quarantined' || (status === 'failed' && !r.protectedCopy);
		const statusText = t('recovery.status.' + status);
		return `
			<div class="recovery-row" data-op="${esc(r.operationId)}" data-inst="${esc(r.instanceId || '')}" data-name="${esc(r.saveFolderName)}">
				<span class="recovery-name">${esc(r.saveFolderName)}</span>
				<span class="recovery-meta">${esc(r.sizeText || '')}${r.fileCount ? ' · ' + r.fileCount + ' 个文件' : ''}</span>
				<span class="recovery-state">${esc(statusText)}${r.protectedCopy ? ' · ' + esc(t('recovery.protectedCopy')) : ''}</span>
				<button class="world-btn" data-recovery-restore${canRestore ? '' : ' disabled'}>${esc(t('restoreDeleted'))}</button>
				<button class="world-btn danger" data-recovery-purge${canPurge ? '' : ' disabled'}>${esc(t('purgeDeleted'))}</button>
			</div>`;
	}).join('');
	return `<div class="recovery-panel"><div class="wb-label">${esc(t('worlds.deletedList'))}</div>
		<p class="ui-muted">${esc(t('worlds.deletedHint', { days }))}</p>
		<div class="recovery-list">${rows}</div></div>`;
}

/* 存档列表跨实例，但恢复接口是实例级的。取第一条的 instanceId 作为查询锚点；
 * 没有任何存档时退化为当前选中实例（仍能列出该实例的已删除项）。 */
function instanceIdForWorlds(worlds) {
	if (worlds && worlds.length && worlds[0].instanceId) return worlds[0].instanceId;
	return selectedInstanceId || '';
}

function bindWorlds(el) {
 bindCollectionRetry(el, 'worlds');
 bindListSearch(el,'worldSearch','.world-card');
	el.querySelectorAll('.world-card').forEach(c => c.addEventListener('click', async () => {
		const instanceId = c.dataset.inst;
		const folderName = c.dataset.folder;
		const name = c.querySelector('.world-name')?.textContent || folderName;
		if (!instanceId || !folderName) return;
		openWorldActions(instanceId, folderName, name);
	}));

	el.querySelector('[data-recovery-retry]')?.addEventListener('click', async () => {
		const v = document.getElementById('view-worlds');
		if (v) { v.innerHTML = await renderWorldsView(); bindWorlds(v); }
	});
	el.querySelectorAll('.recovery-row').forEach(row => {
		const operationId = row.dataset.op;
		const instanceId = row.dataset.inst || selectedInstanceId || '';
		const name = row.dataset.name || '';
		row.querySelector('[data-recovery-restore]')?.addEventListener('click', async (ev) => {
			ev.stopPropagation();
			const btn = ev.currentTarget;
			btn.disabled = true;
			try {
				const res = await SG.api.restoreSaveRecovery(instanceId, operationId);
				toast(res && res.restoredPath && res.restoredPath !== name
					? t('restoredFromRecovery') + ' → ' + res.restoredPath
					: t('restoredFromRecovery'));
				const v = document.getElementById('view-worlds');
				if (v) { v.innerHTML = await renderWorldsView(); bindWorlds(v); }
			} catch (err) {
				toast(t('recoveryFailed') + (err.message || t('common.unknownError')));
				btn.disabled = false;
			}
		});
		row.querySelector('[data-recovery-purge]')?.addEventListener('click', async (ev) => {
			ev.stopPropagation();
			if (!(await appConfirm({ message: t('purgeConfirm', { name }), confirmLabel: t('common.delete'), danger: true }))) return;
			const btn = ev.currentTarget;
			btn.disabled = true;
			try {
				await SG.api.purgeSaveRecovery(instanceId, operationId);
				toast(t('purged'));
				const v = document.getElementById('view-worlds');
				if (v) { v.innerHTML = await renderWorldsView(); bindWorlds(v); }
			} catch (err) {
				toast(t('recoveryFailed') + (err.message || t('common.unknownError')));
				btn.disabled = false;
			}
		});
	});
}

/* 存档操作弹窗：备份 / 查看备份 / 打开目录 / 删除 */
async function openWorldActions(instanceId, folderName, name) {
	const backupsHtml = await renderBackupList(instanceId, folderName);
	openModal(`
		<div class="modal-title">${esc(name)}</div>
		<div class="world-actions">
			<button class="modal-btn primary" id="waBackup">${esc(t('worlds.backup'))}</button>
			<button class="modal-btn ghost" id="waOpen">${esc(t('worlds.openFolder'))}</button>
			<button class="modal-btn danger" id="waDelete">${esc(t('worlds.delete'))}</button>
		</div>
		<div class="world-backups">
			<div class="wb-label">${esc(t('worlds.backups'))}</div>
			<div id="wbList">${backupsHtml}</div>
		</div>
		<div class="modal-actions"><button class="modal-btn" id="waClose">${esc(t('common.close'))}</button></div>
	`);
	document.getElementById('waClose').onclick = closeModal;
	document.getElementById('waBackup').onclick = async () => {
		const btn = document.getElementById('waBackup');
		btn.disabled = true;
		btn.textContent = t('worlds.backingUp');
		if (SG.island && typeof SG.island.setBackupState === 'function') {
			SG.island.setBackupState({ mode: 'backup', done: 0, total: 1, currentFile: folderName, instanceId, cancelable: false });
		}
		try {
			await SG.api.createSaveBackup(instanceId, folderName);
			toast(t('worlds.backupDone'));
			closeModal();
		} catch (err) {
			toast(t('worlds.backupFailed') + (err.message || t('common.unknownError')));
		} finally {
			if (SG.island && typeof SG.island.setBackupState === 'function') SG.island.setBackupState(null);
			btn.disabled = false;
			btn.textContent = t('worlds.backup');
		}
	};
	document.getElementById('waOpen').onclick = async () => {
		try {
			await SG.api.openSaveDirectory(instanceId, folderName);
			toast(t('worlds.openFolder'));
		} catch (err) { toast(t('worlds.openFailed') + (err.message || t('common.unknownError'))); }
	};
	document.getElementById('waDelete').onclick = async () => {
		if (!(await appConfirm({ title: t('worlds.delete'), message: t('worlds.deleteConfirm', { name }), confirmLabel: t('common.delete'), danger: true }))) return;
		try {
			await SG.api.deleteSave(instanceId, folderName);
			toast(t('worlds.deleted'));
			closeModal();
			const v = document.getElementById('view-worlds');
			v.innerHTML = await renderWorldsView(); bindWorlds(v);
		} catch (err) { toast(t('worlds.deleteFailed') + (err.message || t('common.unknownError'))); }
	};
	const listEl = document.getElementById('wbList');
	if (listEl) {
		listEl.querySelectorAll('[data-restore]').forEach(b => b.addEventListener('click', async () => {
			const backupName = b.dataset.restore;
			if (!(await appConfirm({ message: t('worlds.restoreConfirm', { name: backupName }), confirmLabel: t('worlds.restore') }))) return;
			b.disabled = true;
			if (SG.island && typeof SG.island.setBackupState === 'function') {
				SG.island.setBackupState({ mode: 'restore', done: 0, total: 1, currentFile: backupName, instanceId, cancelable: false });
			}
			try {
				await SG.api.restoreSaveBackup(instanceId, folderName, backupName);
				toast(t('worlds.restored'));
				closeModal();
			} catch (err) {
				toast(t('worlds.restoreFailed') + (err.message || t('common.unknownError')));
				b.disabled = false;
			} finally {
				if (SG.island && typeof SG.island.setBackupState === 'function') SG.island.setBackupState(null);
			}
		}));
	}
}

async function renderBackupList(instanceId, folderName) {
	let backups = [];
	try { backups = await SG.api.listSaveBackups(instanceId, folderName); } catch (e) { backups = []; }
	if (!backups.length) return `<div style="padding:8px;color:var(--muted,#8b91a1);font-size:12px">${esc(t('worlds.noBackups'))}</div>`;
	return backups.map(b => `
		<div class="wb-row">
			<div class="wb-info">
				<span class="wb-name">${esc(b.fileName)}</span>
				<span class="wb-sub">${esc(b.sizeText || '')} · ${esc(String(b.createdAt || '').slice(0, 19).replace('T', ' ') || '')}</span>
			</div>
			<button class="modal-btn ghost" data-restore="${esc(b.fileName)}">${esc(t('worlds.restore'))}</button>
		</div>`).join('');
}

/* ================================================================
   Servers 服务器
   ================================================================ */
function serverCardHtml(s) {
	const online = s.online2;
	const pingCls = s.latency == null ? 'ping-off' : s.latency < 60 ? 'ping-good' : 'ping-mid';
	const pingTxt = s.latency == null ? t('servers.offline') : s.latency + ' ms';
	return `
	<div class="server-card" data-server="${esc(s.id)}">
		<div class="server-icon">${uiIcon('server')}</div>
		<div class="server-meta">
			<span class="server-name">${esc(s.name)}</span>
			<span class="server-sub">${esc(s.address)}${s.port && s.port !== 25565 ? ':' + s.port : ''} · ${esc(s.version || t('common.unknown'))}</span>
		</div>
		<div class="server-status">
			<div class="server-players">
				<span class="server-count ${online ? '' : 'offline'}">${online ? (s.online + ' / ' + s.max) : '—'}</span>
				<span class="server-ping ${pingCls}">${pingTxt}</span>
			</div>
			<button class="server-btn" data-server-ping>${uiText('刷新延迟','Refresh ping')}</button>
			<button class="server-btn" data-server-join="${esc(s.id)}">${uiText('进入服务器','Join server')}</button>
			<button class="inst-more" data-server-del="${esc(s.id)}" aria-label="${esc(t('servers.deleteConfirm'))}"><svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></button>
		</div>
	</div>`;
}
async function renderServers() {
	let servers = [];
	let error = null;
	try { servers = await SG.api.getServers(); navigationCounts.servers = servers.length; syncInstTabCounts(); } catch (e) { error = e; }
	const cards = error ? collectionErrorHtml('servers', error) : servers.length ? servers.map(serverCardHtml).join('')
		: `<div class="empty-state"><div class="es-icon">🖥️</div>${esc(t('servers.empty'))}</div>`;
	return `
	<div class="content-view">
		<div class="list-panel-head">
			<div class="list-heading"><h2>${esc(t('servers.title'))}</h2><p>${esc(t('servers.subtitle'))}</p></div>
			<div class="list-panel-actions">
				${uiSearch('serverSearch',uiText('搜索服务器…','Search servers…'))}
				<button class="btn-new" id="btnAddServer">
					<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>
					<span>${esc(t('servers.add'))}</span>
				</button>
			</div>
		</div>
		<div class="list-grid" id="serverList">${cards}</div>
	</div>`;
}
function bindServers(el) {
 bindCollectionRetry(el, 'servers');
 bindListSearch(el,'serverSearch','.server-card');
	el.querySelector('#btnAddServer')?.addEventListener('click', () => {
		openModal(`
			<div class="modal-title">${esc(t('servers.addTitle'))}</div>
			<div class="modal-field"><span class="modal-label">${esc(t('servers.nameLabel'))}</span><input class="modal-input" id="mSvName" placeholder="${esc(t('servers.namePlaceholder'))}"></div>
			<div class="modal-field"><span class="modal-label">${esc(t('servers.hostLabel'))}</span><input class="modal-input" id="mSvHost" placeholder="play.example.com"></div>
			<div class="modal-field"><span class="modal-label">${esc(t('servers.portLabel'))}</span><input class="modal-input" id="mSvPort" value="25565"></div>
			<div class="modal-actions">
				<button class="modal-btn ghost" id="mCancel">${esc(t('common.cancel'))}</button>
				<button class="modal-btn primary" id="mOk">${esc(t('servers.add'))}</button>
			</div>`);
		document.getElementById('mCancel').onclick = closeModal;
		document.getElementById('mOk').onclick = async () => {
			const name = document.getElementById('mSvName').value.trim();
			const host = document.getElementById('mSvHost').value.trim();
			const port = document.getElementById('mSvPort').value.trim() || '25565';
			if (!name || !host) { toast(t('servers.nameHostRequired')); return; }
			closeModal();
			try {
				await SG.api.addServer({ name, host, port });
				const v = document.getElementById('view-servers');
				v.innerHTML = await renderServersView(); bindServers(v);
				toast(t('servers.added'));
			} catch (e) { toast(t('servers.addFailed') + (e.message || t('common.unknownError'))); }
		};
	});
	el.querySelectorAll('[data-server-del]').forEach(b => b.addEventListener('click', async e => {
		e.stopPropagation();
		const id = b.dataset.serverDel;
		if (!(await appConfirm({ message: t('servers.deleteConfirm'), confirmLabel: t('common.delete'), danger: true }))) return;
		try {
			await SG.api.deleteServer(id);
			const v = document.getElementById('view-servers');
			v.innerHTML = await renderServersView(); bindServers(v);
			toast(t('servers.deleted'));
		} catch (err) { toast(t('servers.deleteFailed') + (err.message || t('common.unknownError'))); }
	}));
	el.querySelectorAll('[data-server-join]').forEach(b => b.addEventListener('click', async e => {
		e.stopPropagation();
		const instance = (STATE.instances || []).find(i => i.id === selectedInstanceId);
		if (!instance) { toast(t('servers.noInstance')); goTo('installations'); return; }
		const serverId = b.dataset.serverJoin;
		b.disabled = true;
		try {
			const servers = await SG.api.getServers();
			const server = (servers || []).find(s => s.id === serverId);
			const address = server ? server.address : '';
			const port = server ? server.port : 25565;
			if (!address) { toast(t('servers.pingFailed')); return; }
			await SG.api.updateInstanceSettings(instance.id, { serverAddress: address, serverPort: port });
			instance.serverAddress = address;
			instance.serverPort = port;
			toast(t('servers.joining', { name: server ? server.name : address }));
			await doLaunch(instance.id, instance.name, { continueLast: true });
		} catch (err) {
			toast(t('servers.joinFailed') + (err.message || t('common.unknownError')));
		} finally {
			if (b.isConnected) b.disabled = false;
		}
	}));
	el.querySelectorAll('.server-card').forEach(c => c.addEventListener('click', async e => {
		if (e.target.closest('[data-server-del],[data-server-join]')) return;
		const id = c.dataset.server;
		toast(t('servers.pinging'));
		try {
			await SG.api.pingServer(id);
			const v = document.getElementById('view-servers');
			v.innerHTML = await renderServersView(); bindServers(v);
		} catch (err) { toast(t('servers.pingFailed')); }
	}));
}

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
SG.selectInstance = async function (id) {
	if (!id) return;
	selectedInstanceId = id;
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

/* ---------------- 启动 ---------------- */
let launchInFlight = false;
function setInstWorkspaceStatus(state, text) {
	const fb = document.getElementById('instLaunchFeedback');
	if (!fb) return;
	fb.dataset.state = state || 'ready';
	const label = fb.querySelector('#instLaunchState');
	if (label) label.textContent = text || '';
}

/* M2-1④：把后端的结构化问题归一成前端可用的形状。
 *
 * 为什么要归一而不是直接用 check.issues：
 *   老后端（或降级到 mock 的 `_mock` 通道）只返回 errors/warnings 两个字符串数组。
 *   如果不兜底，界面在旧内核上会变成"有问题但不显示任何内容"——比现在更糟。
 *   所以：**issues 优先，缺失时用 errors/warnings 合成**，并统一补上 severity。
 * 刻意不给合成项补 action：旧数据里没有动作信息，硬猜一个跳转是错的。 */
function normPrelaunchIssues(check) {
	if (Array.isArray(check.issues) && check.issues.length) {
		return check.issues.map(x => ({
			code: x.code || '',
			severity: x.severity === 'warning' ? 'warning' : 'error',
			message: x.message == null ? '' : String(x.message),
			action: x.action || null,
			actionLabel: x.actionLabel || null,
		}));
	}
	const out = [];
	(check.errors || []).forEach(m => out.push({ code: '', severity: 'error', message: String(m), action: null, actionLabel: null }));
	(check.warnings || []).forEach(m => out.push({ code: '', severity: 'warning', message: String(m), action: null, actionLabel: null }));
	return out;
}

/* M2-1④：按后端的 action 标识跳转到处理入口。
 *
 * 只认白名单里的三个值，其余一律 toast 提示"请到设置页处理"——
 * 不认识的 action 静默无反应是最糟的，用户会以为按钮坏了。 */
function openInstanceSettings(instanceId, options) {
	if (SG.instanceSettings && typeof SG.instanceSettings.open === 'function') {
		return SG.instanceSettings.open(instanceId, options);
	}
	SG.goTo('settings');
	return null;
}

function openLogViewer(options) {
	if (SG.logViewer && typeof SG.logViewer.open === 'function') {
		const handle = SG.logViewer.open(options);
		if (handle && handle.host && typeof handle.dispose === 'function') {
			const gen = parseInt(handle.host.dataset.modalGeneration || '0', 10);
			if (gen > 0) registerModalAborter(gen, handle.dispose);
		}
		return handle;
	}
	return SG.api.openLogDirectory(options).catch(() => {});
}

function openThemeStudio(options) {
	if (SG.themeStudio && typeof SG.themeStudio.open === 'function') {
		const handle = SG.themeStudio.open(options);
		if (handle && handle.host && typeof handle.dispose === 'function') {
			const gen = parseInt(handle.host.dataset.modalGeneration || '0', 10);
			if (gen > 0) registerModalAborter(gen, handle.dispose);
		}
		return handle;
	}
	return null;
}

function openScreenshots(inst) {
	if (SG.screenshots && typeof SG.screenshots.open === 'function') {
		const target = inst || (STATE && STATE.instances || []).find(i => i.id === selectedInstanceId) || null;
		const handle = SG.screenshots.open(target);
		if (handle && handle.host && typeof handle.dispose === 'function') {
			const gen = parseInt(handle.host.dataset.modalGeneration || '0', 10);
			if (gen > 0) registerModalAborter(gen, handle.dispose);
		}
		return handle;
	}
	return null;
}

function isSafeGraphicsFixPath(p) {
	return typeof p === 'string' && /^\/api\/instances\/[^/?#]+\/graphics-api\/prefer-opengl$/.test(p.trim());
}

function extractApiErrorMessage(err) {
	if (!err) return '';
	if (err.payload && typeof err.payload === 'object') {
		if (err.payload.message) return String(err.payload.message);
		if (err.payload.error) return String(err.payload.error);
	}
	return err.message ? String(err.message) : '';
}

function prelaunchFixButtonLabel(issue) {
	if (issue && issue.actionLabel) return issue.actionLabel;
	if (issue && issue.action === 'fix-graphics-api') return t('launch.fixGraphicsApi');
	if (issue && issue.action === 'install-required-java') return t('launch.installRequiredJava');
	return t('launch.fix');
}

const javaInstallInFlight = new Set();

async function disableVulkanMod(instanceId) {
	const mods = await SG.api.getMods(instanceId);
	const target = (mods || []).find(m => m && m.enabled && /vulkan/i.test(String(m.fileName || '') + ' ' + String(m.displayName || '')));
	if (!target) throw new Error(t('launch.vulkanNotFound'));
	await SG.api.toggleMod(instanceId, target.fileName);
	return target.fileName;
}

function runPrelaunchAction(action, instanceId, code) {
	if (action === 'install-required-java') {
		const key = String(instanceId || '');
		if (!key || javaInstallInFlight.has(key)) return;
		javaInstallInFlight.add(key);
		return (async () => {
			toast(t('launch.installRequiredJavaStarted'));
			try {
				const res = await SG.api.installRequiredJava(key);
				if (!res || res.ok === false) {
					throw new Error((res && (res.message || res.error)) || '');
				}
				try { await loadState(true); } catch { /* 状态刷新失败不掩盖安装成功 */ }
				const major = res.versionMajor || res.requiredMajor || '';
				toast(major ? t('launch.installRequiredJavaDone', { major }) : t('launch.installRequiredJava'));
			} catch (e) {
				const msg = extractApiErrorMessage(e);
				toast(msg || t('launch.fixHint'));
			} finally {
				javaInstallInFlight.delete(key);
			}
		})();
	}
	if (action === 'fix-graphics-api') {
		return (async () => {
			try {
				const res = await SG.api.fixGraphicsApiPreferOpenGl(instanceId);
				if (!res || res.ok === false) {
					throw new Error((res && (res.message || res.error)) || '');
				}
				toast(t('diag.graphicsApiFixed'));
			} catch (e) {
				const msg = extractApiErrorMessage(e);
				toast(msg || t('launch.fixHint'));
			}
		})();
	}
	if (action === 'disable-vulkanmod') {
		(async () => {
			try {
				const file = await disableVulkanMod(instanceId);
				toast(t('launch.vulkanDisabled', { file }));
				const inst = (STATE.instances || []).find(i => i.id === instanceId);
				await doLaunch(instanceId, inst ? inst.name : t('launch.game'));
			} catch (e) {
				toast(t('launch.vulkanDisableFailed') + (e.message || ''));
			}
		})();
		return;
	}
	if (action === 'install-version') {
		SG.goTo('downloads');
		return;
	}
	if (action === 'select-java') {
		const inst = STATE && (STATE.instances || []).find(i => i.id === instanceId);
		if (inst && inst.javaPath) {
			openInstanceSettings(instanceId, { code: code || 'java.missing' });
			return;
		}
		Promise.resolve(SG.goTo('settings')).then(() => {
			const btn = document.getElementById('btnJrePath');
			if (btn) { btn.scrollIntoView({ block: 'center' }); btn.focus(); }
		}).catch(() => { /* 导航失败不影响用户手动去设置页 */ });
		return;
	}
	if (action === 'open-instance-settings') {
		openInstanceSettings(instanceId, { code: code || '' });
		return;
	}
	toast(t('launch.fixHint'));
}

async function doLaunch(instanceId, label, options) {
	if (!instanceId) { toast(t('launch.selectFirst')); return; }
	if (launchInFlight) return;
	const accounts = (typeof ACCOUNTS !== 'undefined' && ACCOUNTS && ACCOUNTS.length)
		? ACCOUNTS
		: ((STATE && STATE.accounts) || []);
	if (accounts.length && !isUsablePlayerName(accounts.find(a => a.selected) || accounts[0])) {
		toast(t('launch.playerNameRequired'));
		openAccountSwitcherSafe();
		return;
	}
	launchInFlight = true;
	try {
	let check;
	toast(t('launch.checking'));
	setInstWorkspaceStatus('busy', t('launch.checking'));
	setPlayLaunching(true, false, t('launch.checking'));
	try {
		check = await SG.api.prelaunchCheck(instanceId);
	} catch (e) { check = null; }
	finally { setPlayLaunching(false); }
	if (!check || typeof check.ok !== 'boolean') {
		openModal(`<div class="modal-title">${esc(t('launch.checkIncompleteTitle'))}</div>
			<p>${esc(t('launch.checkIncompleteDesc'))}</p>
			<div class="modal-actions">
				<button class="modal-btn" id="pcClose">${esc(t('common.close'))}</button>
				<button class="modal-btn primary" id="pcRetry">${esc(t('dl.retry'))}</button>
			</div>`);
		document.getElementById('pcClose').onclick = closeModal;
		document.getElementById('pcRetry').onclick = () => { closeModal(); return doLaunch(instanceId, label); };
		setInstWorkspaceStatus('error', t('launch.checkIncompleteTitle'));
		return;
	}
	if (check && !check.ok) {
		const issues = normPrelaunchIssues(check);
		const first = issues.find(x => x.severity === 'error' && x.action);
		const errs = issues.filter(x => x.severity === 'error')
			.map(x => `<div class="check-line err">⚠ ${esc(x.message)}</div>`).join('');
		openModal(`
			<div class="modal-title">${esc(t('launch.checkTitle'))}</div>
			<div class="prelaunch-issues">${errs}</div>
			${first ? `<p class="ui-muted">${esc(t('launch.fixHint'))}</p>` : ''}
			<div class="modal-actions">
				<button class="modal-btn" id="pcClose">${esc(t('common.close'))}</button>
				${first ? `<button class="modal-btn primary" id="pcFix">${esc(prelaunchFixButtonLabel(first))}</button>` : ''}
			</div>`);
		document.getElementById('pcClose').onclick = closeModal;
		const fixBtn = document.getElementById('pcFix');
		if (fixBtn && first) {
			fixBtn.onclick = () => { closeModal(); runPrelaunchAction(first.action, instanceId, first.code); };
		}
		toast(t('launch.checkFailed'));
		setInstWorkspaceStatus('error', t('launch.checkFailed'));
		return;
	}
	const allIssues = check ? normPrelaunchIssues(check) : [];
	if (check && allIssues.some(x => x.severity === 'warning')) {
		const issues = allIssues;
		const firstWarn = issues.find(x => x.severity === 'warning' && x.action);
		const warns = issues.filter(x => x.severity === 'warning')
			.map(x => `<div class="check-line warn">⚠ ${esc(x.message)}</div>`).join('');
		openModal(`
			<div class="modal-title">${esc(t('launch.checkWarnTitle'))}</div>
			<div class="prelaunch-issues">${warns}</div>
			<div class="modal-actions">
				<button class="modal-btn" id="pcCancel">${esc(t('common.cancel'))}</button>
				${firstWarn ? `<button class="modal-btn" id="pcFix">${esc(prelaunchFixButtonLabel(firstWarn))}</button>` : ''}
				<button class="modal-btn primary" id="pcOk">${esc(t('launch.continue'))}</button>
			</div>`);
		document.getElementById('pcCancel').onclick = closeModal;
		const warnFix = document.getElementById('pcFix');
		if (warnFix && firstWarn) {
			warnFix.onclick = () => { closeModal(); runPrelaunchAction(firstWarn.action, instanceId, firstWarn.code); };
		}
		document.getElementById('pcOk').onclick = async () => {
			if (launchInFlight) return;
			launchInFlight = true;
			try { closeModal(); setInstWorkspaceStatus('busy', t('instWorkspace.launching')); await doLaunchInternal(instanceId, label, check.javaInstallMajor, true, options); }
			finally { launchInFlight = false; }
		};
		setInstWorkspaceStatus('warn', t('launch.checkWarnTitle'));
		return;
	}
	setInstWorkspaceStatus('busy', t('instWorkspace.launching'));
	const started = await doLaunchInternal(instanceId, label, check.javaInstallMajor, true, options);
	if (!started && options && options.continueLast) {
		toast(t('launch.serverFallback'));
		await doLaunchInternal(instanceId, label, check.javaInstallMajor, true, { skipServer: true });
	}
	} finally { launchInFlight = false; }
}

let playLaunchStartedAt = 0;
let playLaunchTimer = null;
let playDoneTimer = null;
let playSettleTimer = null;
const PLAY_LAUNCH_MIN_MS = 1200; // 保证加载形变至少可见，启动请求很快返回时也不会一闪而过
const PLAY_DONE_MS = 1500;        // 成功对勾停留时长，之后按钮展开回原宽度
const PLAY_MORPH_MS = 500;        // 与 CSS 中宽度过渡时长保持一致
function activePlayButton() {
	if (typeof currentView !== 'undefined' && currentView === 'installations') { const b = document.getElementById('instBtnPlay'); if (b) return b; }
	return document.getElementById('btnPlay');
}
function setPlayLaunching(on, ok, label = t('home.play')) {
	clearTimeout(playLaunchTimer);
	clearTimeout(playDoneTimer);
	clearTimeout(playSettleTimer);
	const btn = activePlayButton();
	if (!btn) return;
	if (on) {
		playLaunchStartedAt = Date.now();
		const shrunk = btn.classList.contains('is-done') || btn.classList.contains('is-launching');
		const full = (shrunk && Number(btn.dataset.fullW)) || btn.offsetWidth;
		btn.dataset.fullW = full;
		btn.style.width = full + 'px';
		void btn.offsetWidth; // 先固定当前宽度，再开始收缩
		btn.classList.remove('is-done');
		btn.classList.add('is-launching');
		btn.style.width = '44px';
		btn.setAttribute('aria-busy', 'true');
		btn.setAttribute('aria-label', label);
		return;
	}
	const wait = Math.max(0, PLAY_LAUNCH_MIN_MS - (Date.now() - playLaunchStartedAt));
	playLaunchTimer = setTimeout(() => {
		btn.classList.remove('is-launching');
		btn.removeAttribute('aria-busy');
		if (ok) {
			btn.classList.add('is-done');
			playDoneTimer = setTimeout(expandPlayBtn, PLAY_DONE_MS);
		} else {
			expandPlayBtn();
		}
	}, wait);
}
function expandPlayBtn() {
	const btn = activePlayButton();
	if (!btn) return;
	btn.classList.remove('is-done');
	btn.removeAttribute('aria-label');
	btn.style.width = (btn.dataset.fullW || '') + 'px';
	playSettleTimer = setTimeout(() => { btn.style.width = ''; }, PLAY_MORPH_MS);
	refreshPlayButton();
}

function doStopGame(instanceId) {
	if (!instanceId) return Promise.resolve(false);
	toast(t('home.stopping'));
	setInstWorkspaceStatus('busy', t('home.stopping'));
	setPlayLaunching(true, false, t('home.stopping'));
	return SG.api.stopInstance(instanceId)
		.then(r => {
			setPlayLaunching(false, !!(r && r.ok));
			if (r && r.ok) {
				toast(t('launch.stopped'));
				gameRunningPid = 0;
				refreshPlayButton();
				if (SG.island && typeof SG.island.setGameState === 'function') SG.island.setGameState(null);
				void gameExitTick();
				return true;
			}
			toast(t('launch.stopFailed') + ((r && r.message) || t('common.unknownError')));
			setInstWorkspaceStatus('error', t('launch.stopFailed'));
			return false;
		})
		.catch(err => {
			setPlayLaunching(false);
			toast(t('launch.stopFailed') + ((err && err.message) || t('common.unknownError')));
			setInstWorkspaceStatus('error', t('launch.stopFailed'));
			return false;
		});
}

function isReauthRequired(err) {
	return !!(err && err.payload && err.payload.code === 'account.reauth-required');
}

function doLaunchInternal(instanceId, label, javaInstallMajor, allowReauth = true, options) {
	const message = Number.isInteger(javaInstallMajor) && javaInstallMajor > 0
		? t('launch.preparingJava', { major: javaInstallMajor })
		: t('launch.starting', { name: label || t('launch.game') });
	toast(message);
	setPlayLaunching(true, false, message);
	const launchInst = (STATE && Array.isArray(STATE.instances) ? STATE.instances : []).find(i => i.id === instanceId) || null;
	const launchMemMb = (launchInst && Number(launchInst.maxMemoryMb)) || (STATE && STATE.config && Number(STATE.config.maxMemoryMb)) || 4096;
	const launchName = label || (launchInst && launchInst.name) || instanceId;
	const launchSubtitle = launchInst ? [launchInst.minecraftVersion, launchInst.loaderType].filter(Boolean).join(' · ') : '';
	if (SG.island && typeof SG.island.setGameState === 'function') {
		SG.island.setGameState({ phase: 'launching', instanceId, instanceName: launchName, subtitle: launchSubtitle, memoryMb: launchMemMb });
	}
	return SG.api.launchInstance(instanceId, options)
		.then(r => {
			setPlayLaunching(false, !!(r && r.ok));
			if (r && r.ok) {
				setLaunchExitHorizon(r.exitEventBase);
				armAutoBackupNotice(r.exitEventBase);
				toast(t('launch.sent'));
				startGameExitWatch();
				gameRunningPid = Number(r.pid) || -1;
				refreshPlayButton();
				if (SG.island && typeof SG.island.setGameState === 'function') {
					SG.island.setGameState({
						phase: 'running',
						instanceId,
						instanceName: launchName,
						subtitle: launchSubtitle,
						pid: Number(r.pid) || 0,
						memoryMb: launchMemMb,
						startedAt: Date.now(),
					});
				}
				const cfg = STATE.config || {};
				if (cfg.minimizeOnLaunch) {
					if (NATIVE_SHELL) sendNative({ type: 'window-control', action: 'minimize' });
					else { try { if (window.parent && window.parent.minimizeWindow) window.parent.minimizeWindow(); } catch (e) {} }
				}
			} else {
				const errText = (r && r.message) || t('launch.failed');
				toast(errText);
				setInstWorkspaceStatus('error', errText);
				if (SG.island) {
					if (typeof SG.island.setGameState === 'function') SG.island.setGameState(null);
					if (typeof SG.island.notify === 'function') {
						SG.island.notify({
							kind: 'error',
							title: errText,
							actionLabel: t('island.gameLogs'),
							onAction: () => openLogViewer({ source: 'game', instanceId }),
						});
					}
				}
			}
			return !!(r && r.ok);
		})
		.catch(async err => {
			if (isReauthRequired(err) && allowReauth) {
				setPlayLaunching(false);
				if (SG.island && typeof SG.island.setGameState === 'function') SG.island.setGameState(null);
				toast(t('launch.reauthRequired'));
				const ok = await SG.settings.openMicrosoftLogin();
				if (ok) {
					await loadAccounts(true);
					refreshSidebarAccount();
					return doLaunchInternal(instanceId, label, javaInstallMajor, false, options);
				}
				return false;
			}
			setPlayLaunching(false);
			const errMsg = t('launch.failedPrefix') + ((err && err.message) || t('common.unknownError'));
			toast(errMsg);
			setInstWorkspaceStatus('error', errMsg);
			if (SG.island) {
				if (typeof SG.island.setGameState === 'function') SG.island.setGameState(null);
				if (typeof SG.island.notify === 'function') {
					SG.island.notify({
						kind: 'error',
						title: errMsg,
						actionLabel: t('island.gameLogs'),
						onAction: () => openLogViewer({ source: 'game', instanceId }),
					});
				}
			}
			return false;
		});
}

/* ---------------- 游戏退出显式提示（N09-09 补充） ----------------
 * 背景：用户反馈「启动不了游戏、点了没反应」——游戏秒退时退出码只进日志，
 * 界面无任何提示。现在启动成功后开一个观察窗口轮询轻量端点 /api/game-status，
 * 发现「秒退（<15 秒）或退出码非 0」的退出就给一条持久 toast；
 * 正常长会话结束不打扰。同一退出事件只提示一次（按事件号去重）。 */
const EXIT_NOTICE_MS = 10000;           // 退出提示停留时长：比普通 toast 持久，足够读完
const EXIT_WATCH_FAST_MS = 2000;        // 启动后快轮询：秒退发生在头几秒
const EXIT_WATCH_SLOW_MS = 10000;       // 一分钟后降频：覆盖运行中崩溃
const EXIT_WATCH_FAST_WINDOW_MS = 60000;
let exitWatchBaselineId = 0;   // 历史分界 + 已处理事件号；更早的退出不再提示
let exitWatchHorizonSet = false;  // 历史分界是否已采纳（本会话只采纳一次）
let exitWatchTimer = null;
let exitWatchFastUntil = 0;
let exitWatchGen = 0;  // 观察窗口纪元：每次启动开窗/收摊都递增，在途查询按纪元判断归属
let autoBackupBaselineId = null;
let autoBackupExitBaselineId = 0;
let autoBackupArmed = false;

function armAutoBackupNotice(exitEventBase) {
	const base = Number(exitEventBase);
	if (!Number.isFinite(base)) return;
	autoBackupExitBaselineId = Math.max(0, base);
	autoBackupBaselineId = 0;
	autoBackupArmed = true;
}
let gameRunningPid = 0;

function refreshPlayButton() {
	const running = gameRunningPid > 0;
	for (const id of ['btnPlay', 'instBtnPlay']) {
		const btn = document.getElementById(id);
		if (!btn) continue;
		const label = btn.querySelector('.inst-play-label, span:not(.hold-fill)');
		btn.classList.toggle('is-running', running);
		const idle = id === 'instBtnPlay' ? t('instWorkspace.play') : t('home.holdToPlay');
		btn.setAttribute('aria-label', running ? t('home.stop') : idle);
		if (label && !btn.classList.contains('is-launching')) {
			label.textContent = running ? t('home.stop') : idle;
		}
	}
	const fb = document.getElementById('instLaunchFeedback');
	if (fb) {
		if (running) setInstWorkspaceStatus('running', t('instWorkspace.running'));
		else if (fb.dataset.state !== 'busy' && !document.querySelector('#modalHost.show')) setInstWorkspaceStatus('ready', t('instWorkspace.ready'));
	}
}

function planGameExitNotices(status, baselineId) {
	let baseline = Number(baselineId) || 0;
	const raw = status && Array.isArray(status.exits)
		? status.exits
		: (status && status.lastGameExit ? [status.lastGameExit] : []);
	const sorted = raw.slice().sort((a, b) => (Number(a && a.eventId) || 0) - (Number(b && b.eventId) || 0));
	const notices = [];
	for (const exit of sorted) {
		const eventId = Number(exit && exit.eventId) || 0;
		if (!exit || eventId <= baseline) continue;
		baseline = eventId;
		if (exit.needsNotice) notices.push({ text: gameExitNoticeText(exit), exit });
	}
	return { notices, baseline };
}

const exitNoticeQueue = [];
let exitNoticeActive = false;

function pumpExitNotices() {
	if (exitNoticeActive || exitNoticeQueue.length === 0) return;
	exitNoticeActive = true;
	const notice = exitNoticeQueue.shift();
	const text = typeof notice === 'string' ? notice : notice.text;
	const exit = typeof notice === 'string' ? null : notice.exit;
	toast(text + ' ' + t('launch.exitNoticeAction'), EXIT_NOTICE_MS, exit ? () => openCrashActions(exit) : null);
	const timer = setTimeout(() => { exitNoticeActive = false; pumpExitNotices(); }, EXIT_NOTICE_MS);
	if (timer && typeof timer.unref === 'function') timer.unref();
}

/* 崩溃处理弹窗：把“看日志”升级成可执行动作（修文件 / 禁 VulkanMod / AI 诊断）。 */
function openCrashActions(exit) {
	const inst = (STATE.instances || []).find(i => i.id === exit.instanceId);
	const host = openModal(`
		<div class="modal-title">${esc(t('launch.crashTitle'))}</div>
		<div class="page-sub">${esc(gameExitNoticeText(exit))}</div>
		<div class="modal-actions" style="flex-wrap:wrap;justify-content:flex-start">
			<button class="modal-btn ghost" id="crashLog" type="button">${esc(t('launch.crashOpenLog'))}</button>
			${inst ? `<button class="modal-btn ghost" id="crashRepair" type="button">${esc(t('launch.crashRepair'))}</button>` : ''}
			${inst ? `<button class="modal-btn ghost" id="crashVulkan" type="button">${esc(t('launch.crashDisableVulkan'))}</button>` : ''}
			${inst ? `<button class="modal-btn primary" id="crashDiag" type="button">${esc(t('launch.crashDiagnose'))}</button>` : ''}
			<button class="modal-btn" id="crashClose" type="button">${esc(t('launch.crashClose'))}</button>
		</div>`);
	if (!host) return;
	const close = () => closeModal();
	document.getElementById('crashClose').onclick = close;
	document.getElementById('crashLog').onclick = () => {
		close();
		openLogViewer({ source: inst ? 'game' : 'launcher', instanceId: inst ? inst.id : '' });
	};
	const repair = document.getElementById('crashRepair');
	if (repair) repair.onclick = async () => {
		repair.disabled = true;
		try { await SG.api.repairInstance(inst.id); toast(t('launch.crashRepairDone')); }
		catch (e) { toast(t('inst.repairFailed') + (e.message || '')); }
		finally { if (repair.isConnected) repair.disabled = false; }
	};
	const vulkan = document.getElementById('crashVulkan');
	if (vulkan) vulkan.onclick = async () => {
		vulkan.disabled = true;
		try { const file = await disableVulkanMod(inst.id); toast(t('launch.vulkanDisabled', { file })); }
		catch (e) { toast(t('launch.vulkanDisableFailed') + (e.message || '')); }
		finally { if (vulkan.isConnected) vulkan.disabled = false; }
	};
	const diag = document.getElementById('crashDiag');
	if (diag) diag.onclick = () => { close(); openAiDiagnose(inst, { exitCode: exit && exit.exitCode }); };
}

/* T-75：记录各实例最近一次观察到的游戏退出码（供手动/崩溃打开诊断抽屉透传，未记录默认 0）。 */
const lastExitCodeByInstance = new Map();

function recordInstanceExitCodes(status) {
	if (!status || typeof status !== 'object') return;
	const raw = Array.isArray(status.exits)
		? status.exits
		: (status.lastGameExit ? [status.lastGameExit] : []);
	const sorted = raw.slice().sort((a, b) => (Number(a && a.eventId) || 0) - (Number(b && b.eventId) || 0));
	for (const exit of sorted) {
		if (!exit || !exit.instanceId) continue;
		const code = exit.exitCode;
		if (typeof code === 'number' && Number.isInteger(code)) {
			lastExitCodeByInstance.set(String(exit.instanceId), code);
		}
	}
}

function getInstanceLastExitCode(instanceId, explicitExitCode) {
	if (typeof explicitExitCode === 'number' && Number.isInteger(explicitExitCode)) {
		return explicitExitCode;
	}
	const key = String(instanceId || '');
	if (key && lastExitCodeByInstance.has(key)) {
		return lastExitCodeByInstance.get(key);
	}
	return 0;
}

function handleGameExitStatus(status) {
	recordInstanceExitCodes(status);
	const rawBackup = status ? status.lastAutoBackup : null;
	if (SG.island && typeof SG.island.setBackupState === 'function' && rawBackup) {
		const bState = String(rawBackup.state || '');
		if (bState === 'running' || bState === 'cancelling') {
			SG.island.setBackupState({
				mode: 'backup',
				done: Number(rawBackup.backedUpCount) || 0,
				total: Number(rawBackup.totalCount) || 0,
				currentFile: rawBackup.currentWorld || rawBackup.message || '',
				instanceId: rawBackup.instanceId || '',
				updateId: Number(rawBackup.updateId) || 0,
				cancelable: bState === 'running',
				onCancel: () => cancelExitAutoBackup(rawBackup.instanceId, rawBackup.updateId),
			});
		} else if (bState) {
			SG.island.setBackupState(null);
		}
	}
	const autoBackup = planAutoBackupNotice(rawBackup);
	if (autoBackup) {
		if (autoBackup.cancelable) {
			toast(autoBackup.text + ' ' + t('launch.autoBackupCancel'), EXIT_NOTICE_MS,
				() => cancelExitAutoBackup(autoBackup.instanceId, autoBackup.updateId));
		} else if (autoBackup.retryable) {
			toast(autoBackup.text + ' ' + t('launch.autoBackupRetry'), EXIT_NOTICE_MS,
				() => retryExitAutoBackup(autoBackup.instanceId));
		} else {
			toast(autoBackup.text, 5000);
		}
	}
	const { notices, baseline } = planGameExitNotices(status, exitWatchBaselineId);
	const advanced = baseline > Number(exitWatchBaselineId || 0);
	exitWatchBaselineId = baseline;
	if (notices.length === 0) return advanced ? 'seen' : 'none';
	for (const notice of notices) exitNoticeQueue.push(notice);
	pumpExitNotices();
	return 'notified';
}

function planAutoBackupNotice(backup) {
	if (!backup || !Number(backup.updateId)) return null;
	const updateId = Number(backup.updateId);
	const exitEventId = Number(backup.exitEventId) || 0;
	if (!autoBackupArmed) {
		autoBackupExitBaselineId = Math.max(autoBackupExitBaselineId, exitEventId);
		autoBackupBaselineId = updateId;
		autoBackupArmed = true;
		return null;
	}
	if (exitEventId <= autoBackupExitBaselineId) return null;
	if (autoBackupBaselineId !== null && updateId <= autoBackupBaselineId) return null;
	autoBackupBaselineId = updateId;
	const state = String(backup.state || '');
	const instanceId = backup.instanceId;
	if (state === 'running') {
		return { text: t('launch.autoBackupRunning'), cancelable: true, retryable: false, instanceId, updateId };
	}
	if (state === 'cancelling') {
		return { text: t('launch.autoBackupCancelling'), cancelable: false, retryable: false, instanceId, updateId };
	}
	if (state === 'ok') {
		return { text: t('launch.autoBackupDone', { count: Number(backup.backedUpCount) || 0 }), cancelable: false, retryable: false, instanceId, updateId };
	}
	if (state === 'partial' || state === 'timeout' || state === 'error' || state === 'cancelled') {
		if (state === 'cancelled') {
			return {
				text: t('launch.autoBackupCancelled', { count: Number(backup.backedUpCount) || 0 }),
				cancelable: false,
				retryable: true,
				instanceId,
				updateId,
			};
		}
		return {
			text: t('launch.autoBackupFailed', { message: backup.message || state }),
			cancelable: false,
			retryable: true,
			instanceId,
			updateId,
		};
	}
	return null;
}

async function cancelExitAutoBackup(instanceId, updateId) {
	if (!instanceId || !updateId) return;
	try {
		const res = await SG.api.cancelAutoBackup(instanceId, updateId);
		if (Number(res.updateId)) autoBackupBaselineId = Math.max(Number(autoBackupBaselineId || 0), Number(res.updateId));
		if (res.ok) {
			toast(t('launch.autoBackupCancelling'), EXIT_NOTICE_MS);
		} else {
			toast(res.message || t('launch.autoBackupCancelled', { count: 0 }), 5000);
		}
	} catch (e) {
		toast((e && e.message) || t('common.unknownError'), 5000);
	}
}

async function retryExitAutoBackup(instanceId) {
	if (!instanceId) return;
	try {
		const res = await SG.api.retryAutoBackup(instanceId);
		if (Number(res.updateId)) autoBackupBaselineId = Math.max(Number(autoBackupBaselineId || 0), Number(res.updateId));
		if (res.ok) toast(t('launch.autoBackupDone', { count: res.backedUpCount || 0 }));
		else toast(t('launch.autoBackupFailed', { message: res.message || t('common.unknownError') }), EXIT_NOTICE_MS,
			() => retryExitAutoBackup(instanceId));
	} catch (e) {
		toast(t('launch.autoBackupFailed', { message: (e && e.message) || t('common.unknownError') }), EXIT_NOTICE_MS,
			() => retryExitAutoBackup(instanceId));
	}
}

function gameExitNoticeText(exit) {
	const code = (exit.exitCode === null || exit.exitCode === undefined)
		? t('launch.exitUnknownCode')
		: String(exit.exitCode);
	const seconds = Math.max(0, Math.round((Number(exit.durationMs) || 0) / 1000));
	return t('launch.exitNotice', { code, seconds });
}

function stopGameExitWatch() {
	exitWatchGen++;
	clearTimeout(exitWatchTimer);
	exitWatchTimer = null;
	gameRunningPid = 0;
	refreshPlayButton();
	if (SG.island && typeof SG.island.setGameState === 'function') SG.island.setGameState(null);
}

function scheduleGameExitTick(delayMs) {
	clearTimeout(exitWatchTimer);
	exitWatchTimer = setTimeout(gameExitTick, delayMs);
	if (exitWatchTimer && typeof exitWatchTimer.unref === 'function') exitWatchTimer.unref();
}

async function gameExitTick() {
	const gen = exitWatchGen;
	let result = 'none';
	try {
		const status = await SG.api.getGameStatus(Number(exitWatchBaselineId || 0));
		result = handleGameExitStatus(status);
		if (gen !== exitWatchGen) return result;
		const rc = status ? status.runningCount : undefined;
		const backupState = status && status.lastAutoBackup ? String(status.lastAutoBackup.state || '') : '';
		const backupActive = backupState === 'running' || backupState === 'cancelling';
		const backupPending = !!(status && status.autoBackupPending);
		const idle = (rc === null || rc === undefined) ? result !== 'none' : (Number(rc) === 0 && !backupActive && !backupPending);
		if (idle) { stopGameExitWatch(); return result; }
	} catch (e) {
		if (gen !== exitWatchGen) return result;
	}
	scheduleGameExitTick(Date.now() < exitWatchFastUntil ? EXIT_WATCH_FAST_MS : EXIT_WATCH_SLOW_MS);
	return result;
}

function setLaunchExitHorizon(exitEventBase) {
	if (exitWatchHorizonSet) return;
	const base = Number(exitEventBase);
	if (!Number.isFinite(base)) return;
	exitWatchBaselineId = Math.max(Number(exitWatchBaselineId || 0), base);
	exitWatchHorizonSet = true;
}

function startGameExitWatch() {
	if (!SG.api || typeof SG.api.getGameStatus !== 'function') return;
	exitWatchGen++;
	exitWatchFastUntil = Date.now() + EXIT_WATCH_FAST_WINDOW_MS;
	scheduleGameExitTick(EXIT_WATCH_FAST_MS);
}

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
		if (onboardingLatest.status === 'idle') void loadLatestRelease();
	}

	const newsMore = el.querySelector('#newsMore');
	if (newsMore) newsMore.addEventListener('click', () => goTo('news'));
	const selEl = el.querySelector('#pfVersionSelect');
	if (selEl) selEl.addEventListener('change', async () => { selectedInstanceId = selEl.value; invalidate('installations'); await goTo('installations'); syncSidebarInstances(); });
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
			if (gameRunningPid > 0) { void doStopGame(selectedInstanceId); return; }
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
			if (e.button !== 0 || playBtn.disabled || playBtn.classList.contains('is-launching') || gameRunningPid > 0) return;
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
	if (root) root.classList.remove('pg-palette');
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
	host.setAttribute('aria-label', t('inspector.title'));
	host.querySelector('#inspectorClose')?.addEventListener('click', closeModal);
	host.querySelector('#inspectorDelete')?.addEventListener('click', () => { void runInstanceAction('delete', inst, null); });
	host.querySelector('#inspectorSave')?.addEventListener('click', () => { closeModal(); void runInstanceAction('settings', inst, null); });
	host.querySelector('#inspectorViewMods')?.addEventListener('click', () => { closeModal(); void runInstanceAction('mods', inst, null); });
	host.querySelectorAll('[data-inspector-action]').forEach(btn => btn.addEventListener('click', () => { const actionId = btn.dataset.inspectorAction; closeModal(); void runInstanceAction(actionId, inst, null); }));
	if (SG.api && typeof SG.api.getModUpdates === 'function') {
		SG.api.getModUpdates(inst.id).then(data => {
			const n = (data && data.candidates || []).length;
			const alert = host.querySelector('#inspectorUpdateAlert');
			if (alert && n > 0) { const txt = host.querySelector('#inspectorUpdateText'); if (txt) txt.textContent = `${t('inspector.updates')} (${n})`; alert.hidden = false; }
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
			if (gameRunningPid > 0) { void doStopGame(currentInst.id); return; }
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
	startUpdateMonitor();
	document.documentElement.setAttribute('lang', SG.locale === 'zh' ? 'zh-CN' : 'en');
	if (SG.applyStaticI18n) SG.applyStaticI18n(document);
	loadAccounts().then(refreshSidebarAccount).catch(() => {});
	const startNav = (location.hash || '').replace('#', '');
	/* W-05：无 hash / #home / 未知 hash 一律落默认工作台 installations。 */
	const targetNav = resolveView(startNav) || DEFAULT_VIEW;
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
	selectInstance: id => { if (id) { selectedInstanceId = id; invalidate('home'); invalidate('installations'); syncSidebarInstances(); } },
	confirm: (msg) => (typeof confirm === 'function' ? confirm(msg) : true),
	confirmAction: (opts) => appConfirm(opts),
});

if (SG.playtime && typeof SG.playtime.__wire === 'function') SG.playtime.__wire({
	goTo,
	selectInstance: async id => {
		if (!id) return;
		selectedInstanceId = id;
		invalidate('installations');
		await goTo('installations');
		syncSidebarInstances();
	},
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
	getOnboardingLatest() { return { ...onboardingLatest }; },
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
	getLaunchInFlight() { return launchInFlight; },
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
	getExitNoticeQueue() { return exitNoticeQueue.map(x => typeof x === 'string' ? x : x.text); },
	finishExitNotice() { exitNoticeActive = false; pumpExitNotices(); },
	getExitWatchActive() { return exitWatchTimer !== null; },
	startGameExitWatch,
	stopGameExitWatch,
	setLaunchExitHorizon,
	armAutoBackupNotice,
	gameExitTick,
	doLaunchInternal,
	getExitWatchBaseline() { return exitWatchBaselineId; },
	setExitWatchBaseline(v) { exitWatchBaselineId = Number(v) || 0; },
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
