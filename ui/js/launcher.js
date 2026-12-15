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
	// durationMs 可选：退出提示这类需要读完的消息用更长停留，其余沿用 2.2 秒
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
// 关键：stateLoadFailedLast 用于区分"未加载"与"上一次失败"。
// loadState 失败时不把失败结果写进 STATE（避免永久缓存），但记录错误消息。
// UI 据此显示"重试实例状态"入口。
let stateLoadFailedLast = null;

async function loadState(force) {
	// 关键：失败态不能永久缓存到 STATE。
	// 否则后续 `if (STATE)` 守卫把失败对象当成有效状态复用，即使服务恢复
	// 资源页也仍用空 gameVersion / loader。
	// 这里：只有成功才缓存；失败时不写 STATE，但用一个模块级标志记录
	// "上一次失败"，供 UI 区分"未加载 / 加载中 / 成功 / 失败"。
	if (STATE && !force) return STATE;
	try {
		STATE = await SG.api.getState();
		const brandVersion = document.getElementById('brandVersion');
		if (brandVersion && STATE.config && STATE.config.appVersion) {
		brandVersion.textContent = 'v' + STATE.config.appVersion;
		}
		STATE.__loadFailed = false;
		stateLoadFailedLast = null;
	} catch (e) {
		// 关键：不要把失败结果写进 STATE。STATE 保持 null，loadState 的下一次
		// 调用（无论显式 retry 还是再次进入资源页）都会重新拉取。
		const err = e && e.message ? e.message : String(e);
		stateLoadFailedLast = err;
		// 兼容：把失败状态也写入 STATE.__loadFailed 标记（不修改 STATE.instances 等）
		// 仅用于 UI 区分显示，不用于缓存。
		if (STATE) {
			STATE.__loadFailed = true;
			STATE.__loadError = err;
		}
		// 清空选中实例，避免安装使用已经查不到的对象。
		selectedInstanceId = null;
		throw e;
	}
	// 选中实例：优先 config.selectedInstanceId，其次首个
	const cfgSel = STATE.config && STATE.config.selectedInstanceId;
	if (cfgSel && STATE.instances.some(i => i.id === cfgSel)) selectedInstanceId = cfgSel;
	else if (STATE.instances.length) selectedInstanceId = STATE.instances[0].id;
	else selectedInstanceId = null;
	return STATE;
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
// PERF-01：统计异步填充。按导航代次丢弃迟到响应；首次渲染与再次进入首页都调用。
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
			invalidate('home');
			invalidate('installations');
			const home = document.getElementById('view-home');
			if (home) { home.innerHTML = await renderHomeView(); bindHome(home); }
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
		invalidate('installations');
		const host = document.getElementById('view-home');
		if (host) { host.innerHTML = await renderHomeView(); bindHome(host); }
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
	// Phase 3A：首页不等待新闻——先渲染骨架，新闻异步到位后就地刷新
	SG.news.loadNews().then(() => SG.news.refreshSection('home'));
	await loadState();
	const insts = STATE.instances || [];
	if (!insts.length) {
		refreshHomeStats();
		return renderOnboarding();
	}
	const sel = insts.find(i => i.id === selectedInstanceId) || insts[0];
	const options = insts.map(i => `<option value="${esc(i.id)}"${i.id === (sel && sel.id) ? ' selected' : ''}>${esc(i.name)} · ${esc(i.version || '—')}</option>`).join('');

	// PERF-01：统计不进首页关键路径——先用 0 渲染，到位后按导航代次就地更新两格。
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
async function renderInstallations() {
	await loadState();
	const insts = STATE.instances || [];
	const cards = insts.map(i => {
		const isSel = i.id === selectedInstanceId;
		const loaderKey = String(i.loader || 'Vanilla').toLowerCase();
		const kind = /(?:w\d+[a-z]$|snapshot|pre\d|rc\d)/i.test(i.version||'') ? 'snap' : (loaderKey !== 'vanilla') ? 'mod' : 'all';
		const playInfo = (i.totalPlaySeconds > 0 || i.playCount > 0)
			? ` · ${esc(t('inst.played', { n: i.playCount || 0, t: fmtPlayTime(i.totalPlaySeconds) }))}`
			: '';
		const sub = `Minecraft ${esc(i.version || '—')} · ${esc(i.lastPlayed || t('inst.neverPlayed'))}${playInfo}`;
		const initial = ({ fabric: 'F', forge: 'Fo', neoforge: 'N', quilt: 'Q', vanilla: 'V' })[loaderKey] || 'V';
		return `
		<div class="inst-card ${isSel ? 'selected' : ''}" data-inst="${esc(i.id)}" data-kind="${kind}" data-loader="${esc(loaderKey)}">
			<div class="inst-left">
				<div class="inst-icon inst-cover" style="background:${esc(i.iconBg || 'var(--accent-tint)')}">${esc(initial)}</div>
				<div class="inst-meta">
					<div class="inst-name-row">
						<span class="inst-name">${esc(i.name)}</span>
						<span class="inst-tag">${esc(loaderDisplayName(i.loader))}</span>${isSel?`<span class="ui-chip chip-ok">${uiText('默认','Default')}</span>`:''}${i.modsCount?`<span class="ui-chip" data-instance-mod-count="${esc(i.id)}">${i.modsCount} Mod</span>`:''}
						<span class="inst-updates" data-instance-updates="${esc(i.id)}" hidden></span>
					</div>
					<span class="inst-sub">${sub}</span>
				</div>
			</div>
			<div class="inst-actions">
				<button class="ui-button inst-mods" data-mods="${esc(i.id)}">${uiText('Mod','Mod')}</button>
				<button class="ui-button inst-folder" data-folder="${esc(i.id)}">${uiText('目录','Folder')}</button>
				<button class="inst-play ${isSel ? 'primary' : 'ghost'}" data-play="${esc(i.id)}">${esc(t('inst.play'))}</button>
				<button class="inst-more" data-more="${esc(i.id)}" aria-label="${esc(t('shell.more', { name: i.name }))}" aria-haspopup="menu" aria-expanded="false"><svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></button>
			</div>
		</div>`;
	}).join('');

	const empty = insts.length ? '' : `<div style="padding:48px;text-align:center;color:var(--muted,#8b91a1)">${esc(t('inst.empty'))}</div>`;

	return `
	<div class="installations-view ui-card">
		<div class="page-head">
			<div><h1 class="page-title">${esc(t('inst.title'))}</h1><p class="page-sub">${esc(t('inst.subtitle'))}</p></div>
			<span class="inst-count-badge" data-inst-count-badge>${esc(t('inst.countLabel'))} ${insts.length}</span>
		</div>
		<div class="top-control"><div class="list-heading"><h2>${uiText('你的游戏实例','Your game instances')}</h2><p>${insts.length} ${uiText('个实例可用 · 版本与加载器互相独立','instances · separate versions and loaders')}</p></div>${uiSearch('instanceSearch',uiText('搜索实例…','Search instances…'))}
			<div class="filters">
				<button class="filter active" data-filter="all">${esc(t('inst.all'))}</button>
				<button class="filter" data-filter="fabric">Fabric</button>
				<button class="filter" data-filter="forge">Forge</button>
				<button class="filter" data-filter="neoforge">NeoForge</button>
				<button class="filter" data-filter="quilt">Quilt</button>
				<button class="filter" data-filter="snap">${esc(t('inst.snapshots'))}</button>
			</div>
			<button class="btn-new" id="btnAddExisting">
				<svg viewBox="0 0 24 24"><path d="M3 7h6l2 2h10v10H3z"/></svg>
				<span>${esc(t('inst.addExisting'))}</span>
			</button>
			<button class="btn-new" id="btnNewInstall">
				<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>
				<span>${esc(t('inst.new'))}</span>
			</button>
		</div>
		<div class="import-panel" id="importPanel">
			<div class="import-panel-text">
				<div class="import-panel-title">${esc(t('import.panelTitle'))}</div>
				<div class="import-panel-hint">${esc(t('import.panelHint'))}</div>
			</div>
			<div class="import-panel-action">
				<input type="file" id="importFileInput" accept=".jar,.zip,.mrpack,.mcm" hidden>
				<button class="ui-button" id="importPickBtn" type="button">${esc(t('import.chooseFile'))}</button>
				<span class="import-panel-status" id="importFileStatus">${esc(t('import.noFile'))}</span>
			</div>
		</div>
		<div class="inst-list" id="instList">${cards}${empty}</div>
	</div>`;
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

// 打开弹窗前记住触发元素；关闭后把焦点还回去（键盘用户不会"丢失位置"）。
let modalReturnFocus = null;
let modalKeyHandler = null;

/** 弹窗内可聚焦元素（过滤掉禁用/不可见/显式排除项）。 */
function modalFocusable(host) {
	const out = [];
	const push = sel => {
		try {
			host.querySelectorAll(sel).forEach(el => { if (el && !out.includes(el)) out.push(el); });
		} catch (e) { /* 选择器不被支持时跳过这一类 */ }
	};
	// 刻意用多个**简单**选择器分别查询再合并：比一条带 :not() 的复合选择器兼容性更好。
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
	// 优先「取消/关闭/完成」这类安全按钮；只有它们不存在时才落到第一个可聚焦元素。
	const safe = focusables.find(el => el.classList && (
		el.classList.contains('ghost') || el.id === 'dConfirmCancel' || /close|cancel/i.test(el.id || '')));
	const target = safe || focusables[0] || dialog;
	if (target && typeof target.focus === 'function') {
		// 用 getAttribute 判空（与 hasAttribute 语义等价），兼容既有测试替身。
		if (target === dialog && dialog.getAttribute('tabindex') == null) dialog.setAttribute('tabindex', '-1');
		target.focus();
	}
}

// role="button" 但非原生 <button> 的元素（账户卡片、删除账户等）必须能用 Enter/Space 激活。
// 原生 <button> 会被排除，避免双重触发。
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
	// 只有"从页面里"打开弹窗时才更新返回焦点；弹窗内换弹窗不应把返回点设成弹窗内部元素。
	if (!host.contains(document.activeElement)) modalReturnFocus = document.activeElement;
	host.innerHTML = '<div class="modal">' + html + '</div>';
	delete host.dataset.drawer;
	delete host.dataset.logViewer;
	delete host.dataset.themeStudio;
	delete host.dataset.inspector;
	host.hidden = false;
	host.dataset.modalGeneration = String(myGen);
	// 对话框语义：屏幕阅读器会以"对话框"宣读，并知道背景不可交互。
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
	host.classList.remove('show');
	// 卸掉键盘处理并移除对话框语义，避免下一次打开时叠加监听器。
	if (modalKeyHandler) { document.removeEventListener('keydown', modalKeyHandler, true); modalKeyHandler = null; }
	host.removeAttribute('role');
	host.removeAttribute('aria-modal');
	host.removeAttribute('aria-label');
	// 把焦点还给触发元素（还在文档里才还，避免焦点落到已消失的节点）。
	const back = modalReturnFocus;
	modalReturnFocus = null;
	if (back && document.contains(back) && typeof back.focus === 'function') {
		try { back.focus(); } catch { }
	}
	if (modalCleanupTimer) { clearTimeout(modalCleanupTimer); modalCleanupTimer = null; }
	const myGen = parseInt(host.dataset.modalGeneration || '0', 10);
	// Phase 3B v2 修复 P0-1/P0-4：先调用当前代次注册的 aborter（abort pending diagnose），
	// 再排队清理 DOM。重复 closeModal 幂等。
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

// Phase 3B v2 修复 P0-1/P0-4：closeModal 优先 abort 当前代次注册的 controller。
// 其他弹窗不应受影响；只有 openAiDiagnose 显式注册。
const _modalAborters = new Map();
function registerModalAborter(gen, aborter) {
	if (typeof aborter === 'function') _modalAborters.set(gen, aborter);
}
function unregisterModalAborter(gen) { _modalAborters.delete(gen); }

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
		// S8：把"根本没配 provider"与"配了但端点不在白名单"分开 —— 两者的引导话术完全不同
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
// 内置预设模板（前端常量，纯填表；选中后仍可自由编辑 URL/模型/Key）
const AI_PRESETS = {
	deepseek: { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
	minimax_cn: { name: 'MiniMax（中国区）', baseUrl: 'https://api.minimaxi.com/v1', model: 'MiniMax-M3' },
	openai:   { name: 'OpenAI',   baseUrl: 'https://api.openai.com/v1',   model: 'gpt-4o-mini' },
	qwen:     { name: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
	zhipu:    { name: '智谱',     baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash' },
	ollama:   { name: 'Ollama',   baseUrl: 'http://localhost:11434/v1',   model: 'llama3.1' },
};

// 当前选中提供商显示名（设置区）

function aiActiveProvider(cfg) {
	const list = cfg.aiProviders || [];
	return list.find(p => p.id === cfg.selectedAiProviderId) || null;
}

// 管理弹窗：列表 + 新增/编辑/设为当前/删除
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
			if (!confirm(t('set.aiDeleteConfirm'))) return;
			const rest = (STATE.config.aiProviders || []).filter(x => x.id !== id);
			await saveAiProviders({ aiProviders: rest, selectedAiProviderId: id === STATE.config.selectedAiProviderId ? '' : STATE.config.selectedAiProviderId });
			addRowRefresh();
		};
	});
}

// 编辑/新增视图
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

	// 预设下拉选择 → 自动填充（可再手动改）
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
		// Phase 3B v2 修复 P1-3：保存前校验 baseUrl 是否在 allowlist。
		// 不在 allowlist 的自定义 URL 可以保存为非活动草稿，但绝不能成为 current。
		const isAllowed = isFrontendEndpointAllowed(baseUrl);
		const cur = (STATE.config.aiProviders || []).slice();
		const existingP = cur.find(x => x.id === p.id);
		const item = { id: p.id, name, baseUrl, model, keyConfigured: apiKey ? true : !!(existingP && existingP.keyConfigured) };
		if (apiKey) item.apiKey = apiKey;
		const idx = cur.findIndex(x => x.id === p.id);
		if (idx >= 0) cur[idx] = item; else cur.push(item);
		// 新增项若列表之前为空或未选中任何提供商，则默认选中
		let selId = STATE.config.selectedAiProviderId || '';
		if (!selId && isAllowed) selId = item.id;
		await saveAiProviders({ aiProviders: cur, selectedAiProviderId: selId });
		if (!isAllowed) {
			toast(t('diag.safetyModeBlocked') || t('diag.safetyModeNotice'));
		}
		addRowRefresh();
	};
}

// 保存提供商配置并刷新设置区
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
		if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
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
	{ id: 'settings', menuId: 'mSettings', key: 'iset.open', icon: 'settings', run: inst => { closeMenuPanel(); openInstanceSettings(inst.id); } },
	{ id: 'duplicate', menuId: 'mDuplicate', key: 'inst.duplicate', icon: 'git-fork', run: async (inst, btn) => {
		if (btn && btn.disabled) return;
		if (!confirm(t('inst.duplicateConfirm', { name: inst.name, dir: inst.gameDir || t('inst.defaultLabel') }))) return;
		if (btn) btn.disabled = true;
		try {
			const res = await SG.api.duplicateInstance(inst.id);
			await loadState(true);
			invalidate('home');
			const v = document.getElementById('view-installations');
			if (v) { v.innerHTML = await renderInstallationsView(); bindInstallations(v); }
			closeMenuPanel();
			toast(t('inst.duplicated', { name: (res.instance && res.instance.name) || inst.name }));
		} catch (err) { toast(t('inst.duplicateFailed') + (err.message || t('common.unknownError'))); }
		finally { if (btn && btn.isConnected) btn.disabled = false; }
	} },
	{ id: 'export', menuId: 'mExport', key: 'inst.export', icon: 'upload', run: async (inst, btn) => {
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
	{ id: 'export-script', menuId: 'mExportScript', key: 'inst.exportScript', icon: 'file-text', run: async (inst, btn) => {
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
	{ id: 'loader', menuId: 'mLoader', key: 'inst.installLoader', icon: 'layers', run: inst => { closeMenuPanel(); openInstallLoaderDialog(inst); } },
	{ id: 'repair', menuId: 'mRepair', key: 'inst.repair', icon: 'play', run: async (inst, btn) => {
		if (btn && btn.disabled) return;
		if (btn) { btn.disabled = true; btn.textContent = t('inst.repairing'); }
		try { await SG.api.repairInstance(inst.id); closeMenuPanel(); toast(t('inst.repairDone')); }
		catch (err) { toast(t('inst.repairFailed') + (err.message || t('common.unknownError'))); }
		finally { if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = t('inst.repair'); } }
	} },
	{ id: 'mods', menuId: 'mMods', key: 'inst.manageMods', icon: 'box', run: inst => { closeMenuPanel(); openModManager(inst); } },
	{ id: 'packs', menuId: 'mPacks', key: 'inst.managePacks', icon: 'layers', run: inst => { closeMenuPanel(); openPackManager(inst); } },
	{ id: 'screenshots', menuId: 'mScreenshots', key: 'ss.menu', icon: 'image', run: inst => { closeMenuPanel(); openScreenshots(inst); } },
	{ id: 'diagnose', menuId: 'mDiagnose', key: 'diag.button', icon: 'alert-circle', run: inst => { closeMenuPanel(); openAiDiagnose(inst); } },
	{ id: 'logs', menuId: 'mLogs', key: 'set.viewLogs', icon: 'file-text', run: inst => { closeMenuPanel(); openLogViewer({ source: 'game', instanceId: inst.id }); } },
	{ id: 'bisect', menuId: 'mBisect', key: 'bisec.button', icon: 'git-fork', run: inst => { closeMenuPanel(); openModBisect(inst); } },
	{ id: 'recovery', menuId: 'mRecovery', key: 'recovery.menu', icon: 'archive', run: inst => { closeMenuPanel(); openRecoveryPanel(inst, true); } },
	{ id: 'close', menuId: 'mCancel', key: 'common.close', icon: 'x', end: true, run: () => { closeMenuPanel(); } },
	{ id: 'delete', menuId: 'mDel', key: 'inst.delete', icon: 'trash-2', danger: true, end: true, run: async (inst, btn) => {
		const delBtn = btn || document.getElementById('mDel');
		if (delBtn && delBtn.disabled) return;
		if (delBtn) delBtn.disabled = true;
		try {
			const dir = inst.gameDirectory || inst.gameDir || t('inst.defaultLabel');
			const saves = (typeof inst.savesCount === 'number') ? inst.savesCount : 0;
			let msg = t('inst.deleteConfirm', { name: inst.name, dir, saves: String(saves) });
			if (inst.sharedGameDirectory) msg += t('inst.deleteSharedWarn');
			if (!confirm(msg)) return;
			if (saves > 0 && !confirm(t('inst.deleteSavesStrongWarn', { saves: String(saves) }))) return;
			if (document.getElementById('modalHost')?.dataset.inspector === 'true') closeModal();
			closeMenuPanel();
			await SG.api.deleteInstance(inst.id);
			await loadState(true);
			invalidate('home');
			const v = document.getElementById('view-installations');
			if (v) { v.innerHTML = await renderInstallationsView(); bindInstallations(v); }
			toast(t('inst.deleted'));
		} catch (err) { toast(t('inst.deleteFailed') + (err.message || t('common.unknownError'))); }
		finally { if (delBtn && delBtn.isConnected) delBtn.disabled = false; }
	} },
];
function instanceMenuItemsHtml(inst) {
	const render = a => {
		const dis = instanceActionDisabled(a);
		return `<button class="menu-item${a.danger ? ' danger' : ''}" role="menuitem" id="${a.menuId}" data-menu-action="${a.id}"${dis ? ' disabled aria-disabled="true"' : ''}>${esc(t(a.key))}</button>` +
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
			<button class="menu-item" role="menuitem" id="lmCheck" data-menu-action="prelaunch-check">${esc(uiText('启动前检查', 'Pre-launch check'))}</button>
			<button class="menu-item" role="menuitem" id="lmSettings" data-menu-action="settings">${esc(t('iset.open'))}</button>
			<button class="menu-item" role="menuitem" id="lmLogs" data-menu-action="logs">${esc(t('set.viewLogs'))}</button>
			<button class="menu-item" role="menuitem" id="lmScreenshots" data-menu-action="screenshots">${esc(t('ss.menu'))}</button>
			<button class="menu-item" role="menuitem" id="lmFolder" data-menu-action="open-folder">${esc(uiText('打开游戏目录', 'Open game folder'))}</button>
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
			invalidate('home');
			const v = document.getElementById('view-installations');
			if (v) { v.innerHTML = await renderInstallationsView(); bindInstallations(v); }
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
   // 拖拽期间 WebView2/Explorer 可能不暴露文件名；types 里有 Files 就先给出可投放反馈，
   // 真正的 .jar 校验在 drop 和 importLocalModFile 里做。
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
   // dragleave 会从子元素冒泡；relatedTarget 仍在抽屉内时不能清掉描边。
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
       // Existing API returns the source filename. ModService renames .jar <-> .jar.disabled.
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
     // 架构评审 ⑥：查询失败与"无元数据/无兼容版本"必须分开说。
     // 修复前一律显示"全部已是最新"——40 个 Mod 里 12 个其实查失败也照样这么说。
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
         // "已应用 N 个"只能数 applied：done 里还混着 skipped（被取消/被失败停掉的项）
         const applied = (snap.items || []).filter(x => x.status === 'applied').length;
         if (snap.state === 'running') {
           upd.cancel.hidden = false;
           setStatus(t('mod.updateRunning', { done, total }));
           setTimeout(poll, 1200);
           return;
         }
         if (snap.state === 'cancelling') {
           // 取消是"当前项跑完就停"，所以这里继续轮询等它落到终态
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
         // 真机实测：终态那一刻列表偶尔还是旧快照（文件已落盘但渲染早了一拍），补一拍
         setTimeout(() => { if (alive()) load(); }, 600);
       } catch (err) { setStatus(t('mod.updateCheckFailed') + (err.message || '')); }
     };
     upd.pollFn = poll;
     await poll();
   } catch (err) { setStatus(t('mod.updateStartFailed') + (err.message || '')); upd.all.disabled = false; }
 };
 upd.all.onclick = () => {
   if (!alive() || !upd.candidates.length) return;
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
   // 决策层必须叠在已打开的抽屉里；用 openModal 会替换 #modalHost 的抽屉 DOM，
   // 点「更新选中项」后 closeModal() 会把进度、取消和撤销入口一起清掉。
   host.appendChild(overlay);
   const closeDecision = () => { overlay.remove(); };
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
     // 不自己写文案：交给轮询按服务端真实状态来落（否则批次刚好结束时会留下一条假的"正在取消"）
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
   // WebView2 拖拽时文件名可能拿不到；types 里有 Files 就先给可投放反馈，真正校验在 drop。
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
		// G2/RECOVERY-01（有效 RED）：读取失败时原来只丢一句错误就结束——用户既不知道
		// 有哪些文件可恢复，也没有任何重试入口。这里保留真实原因并给出显式重试动作，
		// 重试走同一条生产路径（不新增业务入口）。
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
		// MR05：替换/更新产生的记录带"撤销本次更新"语义（显式覆盖回旧版本）。
		const isReplace = op.reason === 'mod-replace';
		const reasonLabel = isReplace ? ' · ' + esc(t('recovery.reasonReplace')) : '';
		// A14：替换类记录展示「旧版本 → 新版本」（服务端从侧车读出；缺失则不显示这一行）。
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

	// A6：安全引导 —— **常驻**在面板顶部（所有状态都可见，包括"未完成会话"与"需要恢复"）。
	// 计划要求「UI 要求在临时测试世界/实例副本运行」并给出存档备份/副本指引；此前完全没有这段文案。
	const safety = document.getElementById('bisectSafety');
	if (safety) {
		safety.innerHTML = `<div class="bisect-safety-title">${esc(t('bisec.safetyTitle'))}</div>` +
			`<div class="bisect-safety-body">${esc(t('bisec.safety'))}</div>`;
	}

	const content = document.getElementById('bisectContent');
	if (!content) return;
	// MR07：上一次没走完的定位会留有落盘记录 —— 先让用户决定"恢复原状态"还是"继续上一有效轮"。
	try {
		const pending = await SG.api.bisectPending(inst.id);
		if (pending && pending.pending) { drawBisectPending(content, inst, pending); return; }
	} catch (err) {
		// G2/BISECT-03（有效 RED）：查询失败时原来直接忽略错误并显示"正常开始"。
		// 那等于在不知道是否存在待恢复会话的情况下让用户开新一轮，可能覆盖掉落盘记录。
		// 现在显式报错，并且只提供重试查询（不新增业务入口、不改服务端恢复安全实现）。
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
	// MR06：文件操作失败 / 恢复未完成 —— 必须与"定位完成且已恢复"明确区分开。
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
			// MR06：把本轮轮次一起提交，服务端据此拒绝过期轮次的重复提交（双击）。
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
			// 行内代码 + 加粗（先转义再回归）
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
		// G2/DIAGNOSIS-03（有效 RED）：读取历史失败原来只有一句错误文本，没有重试入口。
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
	// Phase 3B A-03/A-05 + Gate R2 修复 P1-1：先展示确认面板，让用户选择「发送给 AI」「仅本地分析」「取消」；
	// 仅在明确 confirmAiSend=true 时才真正调用 AI handler。Provider/Model 必须从 STATE.config 读取。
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
	// MR08：随时查看本地诊断历史（只读，不触发任何外部请求）。
	const historyBtn = document.getElementById('dHistory');
	if (historyBtn) historyBtn.onclick = () => { closeModal(); openDiagnoseHistory(inst); };
	const explicitExitCode = arguments[1] && arguments[1].exitCode;
	let mode = null; // 'ai' | 'local' | null

	// Phase 3B A-07：AbortController + token 校验，关闭弹窗/切换 mode 时中止未完成请求。
	const controller = new AbortController();
	let token = 0;
	let closed = false; // v2 幂等 teardown 标志

	// Phase 3B v4 步骤 3 P0 修复：当前 operation 状态。cancelOnce 必须看到 started=true 且
	// settled=false 且 cancelSent=false 才发 cancel；cancelSent 必须原子式置 true 再异步发，
	// 避免遮罩 / 按钮 / beforeunload 并发造成重复 cancel 请求。
	let currentOp = null;

	// 安全 operationId 生成：crypto.randomUUID 优先；fallback 必须用 crypto.getRandomValues；
	// 严禁 Math.random（v4 prompt §3 第 2 条）。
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
			// RFC4122 v4 标记位
			buf[6] = (buf[6] & 0x0f) | 0x40;
			buf[8] = (buf[8] & 0x3f) | 0x80;
			const hex = [];
			for (let i = 0; i < 16; i++) hex.push(buf[i].toString(16).padStart(2, '0'));
			return (hex.slice(0, 4).join('') + '-' + hex.slice(4, 6).join('') + '-' + hex.slice(6, 8).join('') + '-' + hex.slice(8, 10).join('') + '-' + hex.slice(10, 16).join(''));
		}
		// 末条兜底：vm / 隔离沙箱等无 crypto 的环境走到这里。Date.now + 单调计数器，
		// 不使用 Math.random（v4 prompt §3 第 2 条），session 内唯一即可（不是密码学强度）；
		// 任何 release 浏览器 / WebView2 / 桌面 app 宿主都提供 crypto，不会走到这条路径。
		_newOperationIdCounter = (typeof _newOperationIdCounter === 'number' ? _newOperationIdCounter : 0) + 1;
		const ts = (typeof Date !== 'undefined' && typeof Date.now === 'function') ? Date.now().toString(36) : '0';
		return 'op-ts-' + ts + '-' + _newOperationIdCounter.toString(36);
	}

	// 统一 cancelOnce：仅当 started && !settled && !cancelSent 时执行；
	// 先原子式置 cancelSent=true 再异步发 cancel，防止并发路径造成重复请求。
	function cancelOnce() {
		const op = currentOp;
		if (!op) return;
		if (!op.started || op.settled || op.cancelSent) return;
		op.cancelSent = true;
		const id = op.id;
		const targetInstanceId = inst.id;
		// 异步 fire-and-forget；api 层会自己 throw，不会影响 UI 主流程
		try {
			Promise.resolve()
				.then(() => SG.api.cancelDiagnoseInstance(targetInstanceId, id))
				.catch(() => { /* logged in api layer; UI 不需要显式 toast */ });
		} catch (_) {
			// 同步路径异常也不影响 teardown 后续步骤
		}
	}

	// Phase 3B v4 步骤 3 P1-2：cancel 请求必须带 token。本地 best-effort：
	// 在 beforeunload/pagehide 期间浏览器可能丢弃 fetch，所以退化为同步 XHR
	// 并把 X-Pineglow-Token 作为 header 显式带上（不得用无认证方案绕过）。
	function bestEffortCancelOnUnload(id) {
		try {
			const g = (typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null));
			const XHR = g && g.XMLHttpRequest;
			const tokenVal = (typeof window !== 'undefined' && window.SG && window.SG.apiToken) ? String(window.SG.apiToken) : '';
			if (typeof XHR !== 'function') return;
			const xhr = new XHR();
			// 同步：unload 期间只有同步请求最稳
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

	// v2 修复 P0-1：注册 aborter 到当前 modal 代次；closeModal 触发时先 abort 再隐藏 DOM。
	// 单次 modal 最多 1 个 aborter（openAiDiagnose 不嵌套）。
	const myGen = parseInt(document.getElementById('modalHost').dataset.modalGeneration || '0', 10);
	registerModalAborter(myGen, () => {
		try { controller.abort(); } catch (_) { }
		try { teardown(); } catch (_) { }
	});

	// v2 修复 P0-1 + Phase 3B v4 步骤 3 P1-2：window beforeunload 关闭页面/刷新时 abort pending
	// diagnose，并通过带 token 的同步 best-effort 请求通知服务端取消；unload 期间浏览器会丢弃
	// 异步 fetch，不得用无认证方案绕过。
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

	// 幂等 teardown：注册一次，所有关闭路径都安全可重复调用。
	// Phase 3B v4 步骤 3 P1-2 规定的顺序：UI token 失效 → abort diagnose fetch → cancelOnce →
	// 解绑 beforeunload / pagehide / modal aborter。
	function teardown() {
		if (closed) return;
		closed = true;
		// 1) UI token 失效——阻止已发出的诊断结果继续覆盖 UI。
		try { token += 1; } catch (_) {}
		// 2) abort 当前 diagnose fetch（若是 pending 状态）。
		try { controller.abort(); } catch (_) { }
		// 3) 统一 cancelOnce：若 operation 已 started 且未 settled 且未发过 cancel，则发 cancel。
		try { cancelOnce(); } catch (_) { }
		// 4) 解绑 beforeunload / pagehide / modal aborter。
		try { window.removeEventListener('beforeunload', onBeforeUnload); } catch (_) { }
		try { window.removeEventListener('pagehide', onBeforeUnload); } catch (_) { }
		try { unregisterModalAborter(myGen); } catch (_) { }
	}

	sendBtn.onclick = () => { mode = 'ai'; runDiag('ai'); };
	localBtn.onclick = () => { mode = 'local'; runDiag('local'); };

	async function runDiag(selectedMode) {
		// Phase 3B v4 步骤 3 P0：每次 runDiag 开始前生成新 operationId，并写入 currentOp 状态。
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
			// Phase 3B v4 步骤 3 P1-2：运行中取消按钮必须走统一 teardown，不能只 controller.abort()。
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
				// Phase 3B LANG 透传：把当前 UI locale 一起交给 api 层，由其统一做 zh/en 白名单校验。
				locale: SG.locale,
				// T-75：透传该实例最近一次退出码（无记录时为 0），供后端崩溃归因与图形 API 判定。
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
		// Phase 3B v4 步骤 3 P1-2：自然成功 → 先 settled=true 再解绑，不发多余 cancel。
		if (currentOp && currentOp.id === operationId) {
			currentOp.settled = true;
		}
		if (!data || !data.ok) {
			content.innerHTML = `<div class="empty-state" style="padding:24px">${esc(t('diag.failed'))}</div><div class="modal-actions"><button class="modal-btn primary" id="dClose">${esc(t('common.done'))}</button></div>`;
			document.getElementById('dClose').onclick = closeModal;
			return;
		}
		// Phase 3C-1：把用户在前端选择的 mode 传给 renderResult，确保"仅本地分析"路径不会被当作 AI 结果展示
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
		// Phase 3C-1：可解释性 + 诚实状态
		// - cause.kind 本地化：fact/inference 用本地化标签；任何未识别枚举一律降级为 "未确定"，绝不原样输出未受控文本
		// - 置信度仅在有效（有限数 ∈ [0,1]）且来自真实 AI 响应时显示；低置信度（< 0.4）突出"信息不足"而非给出确定结论
		// - 证据列表与"信息不足"列表分别承载视觉样式；missingInformation 必须独立可识别
		// - actionType 必须在 allowlist 内（disable_mod 是当前唯一会被执行的动作）；未知 actionType 不再渲染可点击按钮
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
		// Phase 3C-1 (second pass)：后端 insufficient_information 即使 confidence=1.0 也必须显式标记；
		// 高置信度不能掩盖"信息不足"。本地规则块无 confidence 概念，绝不出 AI 置信度。
		function confidenceBlockHtml(conf, status) {
			if (!isValidConfidence(conf)) return '';
			const pct = Math.round(conf * 100);
			const insufficient = status === 'insufficient_information';
			// 信息不足一律按低置信度样式处理，避免"100% 确定"误导
			const lowClass = (conf < 0.4 || insufficient) ? ' diag-confidence-low' : '';
			const lowBlock = (conf < 0.4 || insufficient) ? `<div class="diag-low-confidence">${esc(insufficient ? t('diag.insufficientInfoNote') : t('diag.lowConfidence'))}</div>` : '';
			return `<div class="diag-confidence${lowClass}"><span class="diag-confidence-value">${esc(t('diag.confidence'))}: ${pct}%</span><span class="diag-confidence-note">${esc(t('diag.confidenceNote'))}</span></div>${lowBlock}`;
		}
		// 已知可点击执行的动作白名单；未知 actionType 即使带 risk/title 也不出按钮
		const KNOWN_ACTION_TYPES = { disable_mod: true };
		function isKnownAction(action) {
			return action && typeof action.actionType === 'string' && Object.prototype.hasOwnProperty.call(KNOWN_ACTION_TYPES, action.actionType);
		}
		// Phase 3C-1 (second pass)：
		// - configured=false（用户未配置 AI）：整段 AI 块不渲染。
		// - 用户明确选 "仅本地分析"（localOnly=true）：即使后端返回 status=insufficient_information / confidence=1.0 / causes[].kind='fact'，
		//   也不能展示"AI 分析"标题、AI 置信度、AI 操作按钮；这条路径整段 AI 块不渲染，并显示"未发送至 AI"提示。
		const aiConfigured = data.configured !== false;
		const isLocalOnly = selectedMode === 'local' || data.localOnly === true;
		const showAiBlock = aiConfigured && !isLocalOnly;

		// Phase 3C-2：真实发送元数据 badge。
		// - data.aiDispatch 来自服务端 /api/instances/{id}/diagnose。
		// - 仅当 sentAtUtc 是合法 ISO-8601 UTC/offset 时间（Date 能解析）时才显示 badge；
		//   缺时间 / 无效时间 / 本地模式 / 旧服务器（无 aiDispatch）一律不出 badge，绝不降级到 "sentNoTime"。
		// - providerName/model 可为空字符串时显示安全占位 "?"。
		// - 时间显示必须带明确时区（GMT±hh:mm 或 IANA 名）；只用 toLocaleString() 不够。
		function dispatchBlockHtml() {
			// 本地分析路径不出 "sent" badge
			if (isLocalOnly) return '';
			const dispatch = data.aiDispatch;
			// 没有 aiDispatch 字段或为空：服务端未真正发起发送（或旧服务器）→ 不出 badge
			if (!dispatch || typeof dispatch !== 'object') return '';
			const provider = typeof dispatch.providerName === 'string' ? dispatch.providerName : '';
			const model = typeof dispatch.model === 'string' ? dispatch.model : '';
			const sentAtUtc = typeof dispatch.sentAtUtc === 'string' ? dispatch.sentAtUtc : '';
			// 关键：sentAtUtc 必须存在且是合法 UTC/offset ISO 时间
			if (!sentAtUtc) return '';
			const parsed = new Date(sentAtUtc);
			if (isNaN(parsed.getTime())) return '';
			// 必须明确是 UTC 或带 offset（不允许裸本地时间格式）
			const looksIsoUtc = /(Z|[+-]\d{2}:?\d{2})$/i.test(sentAtUtc);
			if (!looksIsoUtc) return '';
			// 构造带时区的时间字符串；优先使用本机时区（Intl 仓库兼容）。
			let timeZone = '';
			try {
				timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
			} catch (e) {
				timeZone = '';
			}
			// 用 UTC 字符串 + GMT offset 拼出明确时区表示，不依赖 toLocaleString 隐式行为。
			// 公式：offset = (Date 返回的 minutes - 实际 UTC minutes)
			const tzOffsetMinutes = parsed.getTimezoneOffset(); // 本地相对 UTC 的分钟数（西正东负）
			const sign = tzOffsetMinutes > 0 ? '-' : '+';
			const absMin = Math.abs(tzOffsetMinutes);
			const offsetStr = `GMT${sign}${String(Math.floor(absMin / 60)).padStart(2, '0')}:${String(absMin % 60).padStart(2, '0')}`;
			const dateStr = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')} ${String(parsed.getHours()).padStart(2, '0')}:${String(parsed.getMinutes()).padStart(2, '0')}:${String(parsed.getSeconds()).padStart(2, '0')}`;
			const timeStr = `${dateStr} ${timeZone ? timeZone + ' ' : ''}${offsetStr}`;
			// provider / model 可以为空 → 占位 "?"（不在 badge 内泄露 "?" 之外的占位）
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
		// T-64 / T-72：诊断命中 26.4 图形 API 归因时渲染一键切 Prefer OpenGL 按钮（与 AI 配置无关，本地分析同样可用）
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
		// 仅本地分析：显式标注模式，避免用户把本地结果误认为 AI 结论
		if (isLocalOnly) {
			html += `<div class="diag-block diag-local-only-hint"><div class="diag-local-only-banner">${esc(t('diag.localOnlyHint'))}</div></div>`;
		}
		// Phase 3C-2：AI 块存在但 aiDispatch 可能缺失（例如 structured.summary 为空但服务端 error 标记），
		// 仍然要把 dispatch badge 渲染出来（只要服务端确认发起过发送）。这里 showAiBlock 必须为 true 且 isLocalOnly=false。
		// dispatchBlockHtml 内部已做 isLocalOnly 短路。
		if (showAiBlock) {
			const preBadge = dispatchBlockHtml();
			if (preBadge) html += `<div class="diag-block diag-dispatch-block">${preBadge}</div>`;
		}
		if (structured.summary && showAiBlock && (structured.ok !== false && !structured.errorCode || structured.status === 'confirmation_required')) {
			html += `<div class="diag-block"><div class="diag-label">${esc(t('diag.aiTitle'))}</div>`;
			html += `<div class="diag-rule-summary">${esc(structured.summary)}</div>`;
			// 仅当存在有效 AI 响应（status 不是 confirmation_required）时才显示置信度；本地规则本身不带置信度概念
			if (structured.status !== 'confirmation_required') {
				html += confidenceBlockHtml(structured.confidence, structured.status);
			}
			if (structured.status === 'confirmation_required') {
				html += `<div style="color:var(--warn,#fbbf24);font-size:13px;margin-top:6px">${esc(errorMsg || t('diag.err.confirmationRequired'))}</div>`;
			}
			// Phase 3C-1 (second pass)：status=insufficient_information 即使 confidence=1.0 也必须显式标记"信息不足"
			if (structured.status === 'insufficient_information') {
				html += `<div class="diag-insufficient-info"><div class="diag-insufficient-info-title">${esc(t('diag.insufficientInfoTitle'))}</div><div class="diag-insufficient-info-note">${esc(t('diag.insufficientInfoNote'))}</div></div>`;
			}
			if (causes.length && structured.status !== 'confirmation_required') {
				html += '<div class="diag-mods-title">' + esc(t('diag.causes')) + '</div>';
				causes.forEach(cause => {
					const evidence = cause.evidence || [];
					html += '<details class="diag-cause" data-diag-cause-kind="' + esc(normalizeKind(cause.kind)) + '"><summary>' + esc(cause.title || t('diag.unknownCause')) + ' ' + kindBadgeHtml(cause.kind) + '</summary>';
					html += '<p>' + esc(cause.description || '') + '</p>';
					// 证据与正文分别呈现；空证据列表不画空 <ul>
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
						// 未知 actionType 或缺 target → 不渲染可点击按钮；只展示只读文本与"未知/不允许"标签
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
			// Phase 3B A-05：structured 路径同样必须 confirm。
			if (!confirm(t('diag.confirmDisable', { name: target }))) return;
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
			// Phase 3B A-05：旧 suspectMods 路径也必须 confirm。
			if (!confirm(t('diag.confirmDisable', { name }))) return;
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
	// S8 导览：没配 AI 时告诉用户"现在就能用本地分析"；配了但端点被拒才提安全模式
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
	try { worlds = await SG.api.getWorlds(); navigationCounts.worlds = worlds.length; syncInstTabCounts(); } catch (e) { error = e; }
	// M2-1①：「已删除的存档」与存档列表**同页**展示。分开一页会让用户以为删掉就是没了，
	// 而这一版的核心承诺恰恰是"删了还能找回"——入口必须就在删除发生的那个页面。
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

	// M2-1①：已删除存档的恢复 / 永久清理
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
			if (!confirm(t('purgeConfirm', { name }))) return;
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
		if (!confirm(t('worlds.deleteConfirm', { name }))) return;
		try {
			// M2-1①：删除已改为"移入恢复区"，后端返回 recoveryId，文案如实说"可找回"。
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
			if (!confirm(t('worlds.restoreConfirm', { name: backupName }))) return;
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
		if (!confirm(t('servers.deleteConfirm'))) return;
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
async function renderInstallationsView() { return instSubTabsHtml('installations') + await renderInstallations(); }
async function renderWorldsView() { return instSubTabsHtml('worlds') + await renderWorlds(); }
async function renderServersView() { return instSubTabsHtml('servers') + await renderServers(); }
const VIEWS = {
	home:          { titleKey: 'view.home',          render: renderHomeView,          bind: el => { bindInstSubTabs(el); bindHome(el); } },
	installations: { titleKey: 'view.installations', render: renderInstallationsView, bind: el => { bindInstSubTabs(el); bindInstallations(el); } },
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
			canWorlds ? SG.api.getWorlds() : Promise.resolve(null),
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
	const def = VIEWS[nav];
	if (!def) return;
	const myseq = ++navSeq;
	// Phase 3B v4 NEW green（Codex gpt-5.6-sol 裁决）：导航开始时按当前 modal 代次
	// 触发现有 modal aborter，强制 pending diagnose 走与 closeModal 同一条 UI-token →
	// abort fetch → cancelOnce(instanceId/operationId) → 解绑路径。复用 _modalAborters
	// 与现有 teardown 生命周期，不创建第二套 operation 状态、不关闭无关弹窗。
	// 销毁钩子必须永不阻塞导航，所有内部异常吞掉。
	try {
		const _mh = document.getElementById('modalHost');
		const _curGen = _mh ? parseInt(_mh.dataset.modalGeneration || '0', 10) : 0;
		const _ab = _modalAborters.get(_curGen);
		if (typeof _ab === 'function') {
			try { _ab(); } catch (_) { /* cleanup must not fail navigation */ }
		}
	} catch (_) { /* any lookup failure must not affect navigation */ }
	// 关键（v4 + v5）：切走 content 时清理 debounce + 标记 pageGen 失效。
	// 切走时不清父容器 click 监听器（那是 bindContent 的幂等标记，
	// 下次进入仍能复用），但要清理模块级资源：
	//   - contentDebTimer 防止离页后到期触发 searchContent
	//   - contentPageGen = -1 让任何 pending renderContent / contentRerenderGrid 短路
	// v5 关键：即使 currentView 仍为 null（首次 goTo content 还在 renderContent 中），
	// 用户调用 goTo('home') 也必须立刻标记 pageGen=-1，否则旧 renderContent
	// 在 getState 完成后会继续写 el.innerHTML、设置 rendered、绑定事件。
	if (nav !== 'content' && contentPageGen !== -1) {
		contentPageGen = -1;
		if (contentDebTimer !== null) { clearTimeout(contentDebTimer); contentDebTimer = null; }
	}
	// 关键（v4 + v5）：进入 content 时分配新的 pageGen。
	// 用 myseq（本次 goTo 的 navSeq）作为 pageGen，足以在同一 pageGen 内
	// 区分"这次进入的资源页"与"之前进入的资源页"——goTo 重新进入 content 时
	// myseq 必然变大。同时 pageGen 也用于 retryLoadStateAndRefresh 的
	// "我启动时的 pageGen" 校验：await loadState 期间用户切走再回来，
	// pageGen 会变化，retry 失效。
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
	if (nav === 'playtime') delete el.dataset.rendered;
	// 关键（v5）：进入 content 时记录本次 goTo 的 pageGen。提交结果前再校验，
	// 避免"旧 renderContent 写空 innerHTML + 设置 rendered + 绑定事件"。
	let expectedPageGen = (nav === 'content') ? contentPageGen : null;
	const mountDownloads = nav === 'downloads' && !el.dataset.rendered;
	if (mountDownloads) {
		SG.downloads.mount(el);
		el.dataset.rendered = '1';
	} else if (!el.dataset.rendered) {
		el.innerHTML = '<div style="padding:40px;color:var(--muted,#8b91a1);font-size:13px">' + esc(t('common.loading')) + '</div>';
		// 关键：把 render 结果存到局部变量，提交 DOM 前再检查 navSeq。
		// 否则过期请求的 render() 结果（可能为空字符串）会先写入 el.innerHTML，
		// 再标记 el.dataset.rendered = '1' 并绑定事件，最后才被 navSeq 短路返回 —
		// 期间已对当前页面造成不可逆的清空与重复绑定。
		let renderedHtml = null;
		let renderError = null;
		try { renderedHtml = await def.render(); } catch (e) { renderError = e; }
		if (myseq !== navSeq) return;
		// 关键（v5）：资源页的 pageGen 已被 -1 标记（用户已切走或被新生命周期取代），
		// renderContent/重渲返回的是空字符串。这种情况下不能写 innerHTML、不能
		// 设置 rendered、不能绑事件；返回后由新 goTo 重新渲染。
		if (nav === 'content' && expectedPageGen !== contentPageGen) return;
		if (renderError) {
			el.innerHTML = '<div style="padding:40px;color:#e06">' + esc(t('common.loadFailed')) + esc(renderError.message) + '</div>';
		} else {
			el.innerHTML = renderedHtml;
		}
		el.dataset.rendered = '1';
		if (def.bind) def.bind(el);
	} else if (nav === 'content') {
		// 关键（v5）：返回资源页时如果 grid 仍含 loading-state（说明离页时
		// 有 in-flight 的搜索 A 还未完成），自动按当前 source/cat/keyword 重新搜索，
		// 避免页面永久停留在 loading 状态。
		const grid = el.querySelector('#contentGrid');
		if (grid && grid.querySelector('.loading-state')) {
			// 用 fire-and-forget：不让 goTo 阻塞；contentRerenderGrid 自己有 token + pageGen 校验。
			contentRerenderGrid(el);
		}
	}
	// 异步渲染期间若已发生更新的导航，放弃本次显示，避免两个视图叠加
	if (myseq !== navSeq) return;
	// 再次断言：只有目标视图可见（消除 async 竞态导致的页面串叠）
	document.querySelectorAll('.view').forEach(v => { v.hidden = (v !== el); });
	if (SG.themeStudio && typeof SG.themeStudio.reapplyActive === 'function') SG.themeStudio.reapplyActive();
	document.getElementById('contentPanel').scrollTop = 0;
	document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.nav === navParentOf(nav)));
	updateShell(nav);
	currentView = nav;
	// 返回已缓存的首页时 renderHome 不会再跑，统计在这里补刷新（同样不阻塞导航）。
	if (nav === 'home') refreshHomeStats();
	try { if (('#' + nav) !== location.hash) history.replaceState(null, '', '#' + nav); } catch (e) { /* file:// 下忽略 */ }
	if (mountDownloads) await SG.downloads.refresh(el);
}
SG.goTo = goTo;
SG.openPalette = openPalette;
SG.closePalette = closePalette;
SG.openInspector = openInspector;
SG.getSelectedInstanceId = () => selectedInstanceId;
SG.selectInstance = async function (id) {
	if (!id) return;
	selectedInstanceId = id;
	invalidate('home');
	invalidate('installations');
	await goTo('home');
	if (SG.sidebarInstances && typeof SG.sidebarInstances.render === 'function') SG.sidebarInstances.render();
};
SG.openNewInstance = async function () {
	await goTo('installations');
	document.getElementById('btnNewInstall')?.click();
};

function invalidate(nav) {
	if (nav === 'skins') SG.skins.dispose();
	const el = document.getElementById('view-' + nav);
	if (el) delete el.dataset.rendered;
}

/* ---------------- 启动 ---------------- */
let launchInFlight = false;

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
	// 测试夹具可能没有加载 instance-settings.js；真实运行时该模块一定在。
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
		// 实例自己配了 Java 时，问题就出在这个覆盖值上；否则才去全局设置选。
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
		// 打开该配置自己的设置页，并按 issue code 定位到目录/内存/Java 分区。
		openInstanceSettings(instanceId, { code: code || '' });
		return;
	}
	toast(t('launch.fixHint'));
}

async function doLaunch(instanceId, label, options) {
	if (!instanceId) { toast(t('launch.selectFirst')); return; }
	if (launchInFlight) return;
	// 离线启动不再静默用默认名 Player。只在实际存在账号列表时检查（测试夹具没有时跳过）。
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
	// 启动前环境检查
	let check;
	toast(t('launch.checking'));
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
		return;
	}
	if (check && !check.ok) {
		const issues = normPrelaunchIssues(check);
		// 主按钮是「去处理」：直接跳到该问题的处理入口，不再让用户自己去翻设置页。
		// 只取**第一条带 action 的错误**——引导必须唯一，给三个按钮等于没给。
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
			try { closeModal(); await doLaunchInternal(instanceId, label, check.javaInstallMajor, true, options); }
			finally { launchInFlight = false; }
		};
		return;
	}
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
// 形变链：宽按钮 → 圆形加载 → (成功)圆形对勾 → 宽按钮
// 宽度必须在两个像素值之间过渡（auto 无法过渡），因此收缩前记录实际宽度，展开后再清除内联宽度
function setPlayLaunching(on, ok, label = t('home.play')) {
	clearTimeout(playLaunchTimer);
	clearTimeout(playDoneTimer);
	clearTimeout(playSettleTimer);
	const btn = document.getElementById('btnPlay');
	if (!btn) return;
	if (on) {
		playLaunchStartedAt = Date.now();
		// 若上一轮对勾尚未收起，当前宽度是 44px，应沿用已记录的原宽度
		const shrunk = btn.classList.contains('is-done') || btn.classList.contains('is-launching');
		const full = (shrunk && Number(btn.dataset.fullW)) || btn.offsetWidth;
		btn.dataset.fullW = full;
		btn.style.width = full + 'px';
		void btn.offsetWidth; // 先固定当前宽度，再开始收缩
		btn.classList.remove('is-done');
		btn.classList.add('is-launching');
		btn.style.width = '44px';
		// 文字在加载/完成态被隐藏，这里保留可访问名称并标记忙碌状态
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
	const btn = document.getElementById('btnPlay');
	if (!btn) return;
	btn.classList.remove('is-done');
	btn.removeAttribute('aria-label');
	btn.style.width = (btn.dataset.fullW || '') + 'px';
	playSettleTimer = setTimeout(() => { btn.style.width = ''; }, PLAY_MORPH_MS);
	// 加载/完成态期间文案是不更新的（会被隐藏），收起后按运行态补正
	refreshPlayButton();
}

// 2026-11-30（实机验证 D3）：结束运行中的游戏。
// 服务端优先请求关窗（正常存档退出），10 秒未退才强杀；这里只负责提示与状态回收，
// 游玩时长由服务端既有的退出监听记账，前端不重复累加。
function doStopGame(instanceId) {
	if (!instanceId) return Promise.resolve(false);
	toast(t('home.stopping'));
	setPlayLaunching(true, false, t('home.stopping'));
	return SG.api.stopInstance(instanceId)
		.then(r => {
			setPlayLaunching(false, !!(r && r.ok));
			if (r && r.ok) {
				toast(t('launch.stopped'));
				gameRunningPid = 0;
				refreshPlayButton();
				if (SG.island && typeof SG.island.setGameState === 'function') SG.island.setGameState(null);
				// 立刻查一次退出状态，让观察窗口尽早收摊（正常退出通知仍由既有逻辑发出）
				void gameExitTick();
				return true;
			}
			toast(t('launch.stopFailed') + ((r && r.message) || t('common.unknownError')));
			return false;
		})
		.catch(err => {
			setPlayLaunching(false);
			toast(t('launch.stopFailed') + ((err && err.message) || t('common.unknownError')));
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
				// 退出归属：先采纳服务端给的历史分界（只采纳一次），再开观察窗口
				setLaunchExitHorizon(r.exitEventBase);
				armAutoBackupNotice(r.exitEventBase);
				toast(t('launch.sent'));
				startGameExitWatch();
				// D3：记下运行态，首页按钮切成「结束游戏」（pid 缺失时用 -1 表示"在跑但没拿到号"）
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
				// 快捷操作：启动后最小化启动器
				const cfg = STATE.config || {};
				if (cfg.minimizeOnLaunch) {
					if (NATIVE_SHELL) sendNative({ type: 'window-control', action: 'minimize' });
					else { try { if (window.parent && window.parent.minimizeWindow) window.parent.minimizeWindow(); } catch (e) {} }
				}
			} else {
				const errText = (r && r.message) || t('launch.failed');
				toast(errText);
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
// 退出备份状态同样按 updateId 去重；首次拿到状态只采纳基线，避免把上次启动的旧结果弹出来。
// 但“首次”不能无条件吞掉第一条状态：快速备份可能在观察窗口第一次轮询前就已完成，
// 那样成功结果会被当成历史。启动成功时用服务端 exitEventBase 预先钉住本次启动的退出分界，
// 之后只提示 exitEventId 大于该分界的备份结果（T-02 真机反例，2026-12-10）。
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
// 2026-11-30（实机验证 D3）：游戏运行态。>0 表示"本会话看到有游戏在跑"，
// 此时首页同一个按钮变成「结束游戏」。0 表示没有（退出观察窗口收摊时归零）。
let gameRunningPid = 0;

// 把首页按钮在「开始游戏 / 结束游戏」之间切换。只改文案与状态类，不重建 DOM——
// 既有用例按 id 取 btnPlay 并点击，重建会让它们拿到旧节点。
function refreshPlayButton() {
	const btn = document.getElementById('btnPlay');
	if (!btn) return;
	const label = btn.querySelector('span:not(.hold-fill)');
	const running = gameRunningPid > 0;
	btn.classList.toggle('is-running', running);
	btn.setAttribute('aria-label', running ? t('home.stop') : t('home.holdToPlay'));
	if (label && !btn.classList.contains('is-launching')) {
		label.textContent = running ? t('home.stop') : t('home.holdToPlay');
	}
}

// 判定（纯逻辑）：一批退出事件 → 要显示的提示文案与新基线。升序逐条处理，
// 两次退出都发生在两次轮询之间时两条各提示一次、一条都不丢
// （第七轮独立复验反例：旧实现只看最近一条，第一条的提示会丢）。
// 事件号不大于基线 = 已见过；needsNotice=false（正常长会话结束）只静默推进基线。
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

// 退出提示队列：一批多条退出逐条各显示 EXIT_NOTICE_MS，一条都不丢。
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
	// node 测试夹具里不要让提示计时器吊住进程；浏览器里 setTimeout 返回数字，无 unref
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
		// 运行中的取消入口、失败/超时/取消后的重试入口、成功只报一声。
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

// 纯判定：退出备份状态 → 是否提示。updateId 只推进基线，旧结果（上次启动）不弹。
function planAutoBackupNotice(backup) {
	if (!backup || !Number(backup.updateId)) return null;
	const updateId = Number(backup.updateId);
	const exitEventId = Number(backup.exitEventId) || 0;
	if (!autoBackupArmed) {
		// 页面加载后的第一条状态只采纳基线：不知道本次启动分界时不能把旧结果弹出来。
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
	// skipped / disabled：没有需要备份的内容，或用户关掉了开关，不打扰。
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

// 文案（纯函数）：退出码 + 运行时长，并把用户引到日志入口。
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
	// D3：观察窗口收摊 = 没有游戏在跑，按钮恢复「开始游戏」
	gameRunningPid = 0;
	refreshPlayButton();
	if (SG.island && typeof SG.island.setGameState === 'function') SG.island.setGameState(null);
}

function scheduleGameExitTick(delayMs) {
	clearTimeout(exitWatchTimer);
	exitWatchTimer = setTimeout(gameExitTick, delayMs);
	// node 测试夹具里不要让观察窗口的定时器吊住进程；浏览器里 setTimeout 返回数字，无 unref
	if (exitWatchTimer && typeof exitWatchTimer.unref === 'function') exitWatchTimer.unref();
}

async function gameExitTick() {
	const gen = exitWatchGen;
	let result = 'none';
	try {
		const status = await SG.api.getGameStatus(Number(exitWatchBaselineId || 0));
		result = handleGameExitStatus(status);
		// 第十轮（复验在途反例）：旧响应不许取消新启动的观察窗口——
		// A 退出后的旧快照（runningCount=0）晚于 B 的启动成功到达时，
		// 收摊/改排只允许当前纪元执行；事件照常处理（全局去重，不丢提示）。
		if (gen !== exitWatchGen) return result;
		// 第九轮（架构审查反例）：只有「没有任何游戏在跑」才收摊观察窗口。
		// 双开时 A 的退出提示显示后不能停表——B 的秒退还要接着报；
		// 旧实现一见任何退出（含正常退出）就停，第二个实例的退出永远没人读。
		// 无 runningCount 字段（旧服务端/旧夹具）时退回旧语义：见过退出即收摊。
		const rc = status ? status.runningCount : undefined;
		const backupState = status && status.lastAutoBackup ? String(status.lastAutoBackup.state || '') : '';
		const backupActive = backupState === 'running' || backupState === 'cancelling';
		// 退出事件已登记但备份任务还没写出 running 状态的缝隙也要继续轮询：
		// 快速备份可能在 runningCount 归零后的下一拍才落结果，提前收摊会把结果吞掉。
		const backupPending = !!(status && status.autoBackupPending);
		const idle = (rc === null || rc === undefined) ? result !== 'none' : (Number(rc) === 0 && !backupActive && !backupPending);
		if (idle) { stopGameExitWatch(); return result; }
	} catch (e) {
		// 查询失败不打断观察窗口：下次轮询再试（纪元已更替则不接管排程）
		if (gen !== exitWatchGen) return result;
	}
	scheduleGameExitTick(Date.now() < exitWatchFastUntil ? EXIT_WATCH_FAST_MS : EXIT_WATCH_SLOW_MS);
	return result;
}

// 退出归属（第七轮，决定性方案）：历史分界来自**服务端启动预约时刻**的退出事件号
// （启动成功响应携带的 exitEventBase），本会话**只采纳一次**。分界之后记录的退出
// 才可能属于本次启动或更晚，之前的一律是历史。前端**不做任何历史读取**——
// 第四~六轮的漏报（响应后才读、双读取重叠、读取失败后重试再吞）全部源于读取时序，
// 改为服务端分界后从结构上消失；后来的启动也不许抬高分界，尚未提示的秒退不会被吞。
function setLaunchExitHorizon(exitEventBase) {
	if (exitWatchHorizonSet) return;
	const base = Number(exitEventBase);
	if (!Number.isFinite(base)) return;
	exitWatchBaselineId = Math.max(Number(exitWatchBaselineId || 0), base);
	exitWatchHorizonSet = true;
}

// 启动成功后调用：开启新纪元的观察窗口；没有任何游戏在跑才收摊，下次启动重新开窗。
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
	// Phase 3A：只有 linkOk=1 的官方链接才打开，否则跳转到 News 页（实现见 js/news.js）
	SG.news.bindHomeNewsCards(el);
	SG.news.bindArt(el);
	SG.news.bindRetry(el);

	// 首次清单：只在无配置时存在。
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
	if (selEl) selEl.addEventListener('change', async () => { selectedInstanceId = selEl.value; invalidate('installations'); invalidate('home'); await goTo('home'); });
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
			// D3：游戏运行中同一个按钮执行「结束游戏」
			if (gameRunningPid > 0) { void doStopGame(selectedInstanceId); return; }
			const inst = (STATE.instances || []).find(i => i.id === selectedInstanceId);
			doLaunch(selectedInstanceId, inst ? inst.name : t('launch.game'));
		};
		// 设计系统：启动按钮按住 0.8 秒确认；键盘/程序化 click 仍可直接触发。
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
	// 视图重渲染后拿到的是新 DOM（例如从设置页返回首页），把运行态外观补回来
	refreshPlayButton();
}

async function refreshHomeQueue(el) {
	const host = el.querySelector('#homeDownloadQueue');
	if (!host) return;
	try {
		const tasks = (await SG.api.getDownloads()).filter(task=>task.status==='queued'||task.status==='downloading');
		if (!host.isConnected) return;
		const step3 = el.querySelector('#step3');
		if (step3) step3.textContent = tasks.length ? `3 ${uiText('后台', 'Background')} ${tasks.length}` : `3 ${uiText('后台空闲', 'Idle')}`;
		host.innerHTML = tasks.length ? tasks.slice(0, 4).map(task => {
			const pct = Math.min(100, Math.max(0, Number(task.progress) || 0));
			return `<div class="home-task"><div class="home-task-line"><span>${esc(task.name || task.id)}</span><span class="home-task-state">${esc(t('shell.task.' + (task.status || 'queued')))} · ${Math.round(pct)}%</span></div><div class="home-task-track"><span class="is-active" style="width:${pct}%"></span></div></div>`;
		}).join('') : `<p class="ui-muted">${esc(t('shell.noTasks'))}</p>`;
	} catch (e) { host.textContent = t('shell.queueFailed'); }
}

const SHELL_PAGES = {
	home:['nav.home','shell.homeSub'], installations:['nav.installations','inst.subtitle'],
	worlds:['nav.worlds','worlds.subtitle'], servers:['nav.servers','servers.subtitle'],
	playtime:['nav.playtime','pt.subtitle'], content:['nav.content','content.subtitle'],
	skins:['nav.skins','skin.previewFirst'], downloads:['nav.downloads','dl.subtitle'],
	news:['nav.news','news.subtitle'], settings:['nav.settings','shell.settingsSub'],
};
function updateShell(nav) {
	const keys = SHELL_PAGES[nav] || SHELL_PAGES.home;
	const title = document.getElementById('workspaceTitle'), sub = document.getElementById('workspaceSubtitle');
	if (title) title.textContent = t(keys[0]);
	if (sub) sub.textContent = t(keys[1]);
	const crumb = document.getElementById('crumbInst'), env = document.getElementById('crumbEnv');
	const inst = STATE && STATE.instances && STATE.instances.find(i => i.id === selectedInstanceId);
	const instancePage = nav === 'home' || nav === 'installations' || nav === 'worlds' || nav === 'servers';
	if (crumb) crumb.textContent = instancePage && inst ? inst.name : t(keys[0]);
	if (env) env.textContent = instancePage && inst ? `${loaderDisplayName(inst.loader)} · ${inst.version || '—'}` : 'Pineglow';
 if(STATE&&STATE.instances)navigationCounts.installations=STATE.instances.length;
	document.querySelectorAll('[data-nav-count]').forEach(e=>{const n=navigationCounts[e.dataset.navCount];e.hidden=n==null;if(n!=null)e.textContent=String(n);});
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
			// 游戏运行中 / 网络失败：不显示角标，不把卡片变成错误态。
		}
	}
}

function bindInstallations(el) {
  bindListSearch(el,'instanceSearch','.inst-card');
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
	el.querySelectorAll('.filter').forEach(f => {
		f.addEventListener('click', () => {
			el.querySelectorAll('.filter').forEach(x => x.classList.remove('active'));
			f.classList.add('active');
			const kind = f.dataset.filter;
			el.querySelectorAll('.inst-card').forEach(card => {
				let show = true;
				if (kind === 'snap') show = card.dataset.kind === 'snap';
				else if (kind !== 'all') show = card.dataset.loader === kind;
                const query=el.querySelector('#instanceSearch')?.value.trim().toLocaleLowerCase()||'';
                card.hidden=!show||!card.textContent.toLocaleLowerCase().includes(query);
			});
		});
	});
	// MR03：从已有目录添加 —— "从列表移除"的逆操作，只写配置记录，不创建/移动/删除文件。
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
				invalidate('home');
				const v = document.getElementById('view-installations');
				v.innerHTML = await renderInstallationsView(); bindInstallations(v);
				toast(t('inst.addExistingAdded'));
			} catch (err) { toast(t('inst.addExistingFailed') + (err.message || t('common.unknownError'))); }
		};
	});
	el.querySelector('#btnNewInstall')?.addEventListener('click', async () => {
		let localVersions = [];
		try { const vs = await SG.api.getVersions(); localVersions = vs.local || []; } catch (e) { /* ignore */ }
		// N10-03（用户反馈「创建实例不智能」）：本地一个版本都没有时，不再放一个
		// 假的 1.21.1 选项（建出来的实例必然启动失败），而是明确引导先去下载版本。
		const noVersions = !localVersions.length;
		const isSnapshot = v => /(?:w\d+[a-z]$|snapshot|pre\d|rc\d)/i.test(String(v || ''));
		const releaseVersions = localVersions.filter(v => !isSnapshot(v));
		const snapshotVersions = localVersions.filter(isSnapshot);
		const opts = noVersions
			? `<option value="" disabled selected>${esc(t('inst.noVersionsHint'))}</option>`
			: `${releaseVersions.length ? `<optgroup label="${esc(t('inst.releaseGroup'))}">${releaseVersions.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join('')}</optgroup>` : ''}${snapshotVersions.length ? `<optgroup label="${esc(t('inst.snapshotGroup'))}">${snapshotVersions.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join('')}</optgroup>` : ''}`;
		// N10-06b：智能默认命名 + 重名去重 + 空名兜底；预设卡只表达意图，
		// 后端仍按 (name, version) 创建，内存/Java 由 InstanceService 自动推荐。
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
			// 空名按建议名兜底，不再拦截；重名自动加 (2)/(3)。
			const name = dedupeName(nameInput.value.trim() || suggestedName() || t('inst.defaultLabel'));
			const version = versionSelect.value;
			// N10-03：没有选到真实版本就不许创建——避免必然启动失败的空实例。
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
				invalidate('home');
				const v = document.getElementById('view-installations');
				v.innerHTML = await renderInstallationsView(); bindInstallations(v);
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
		card.addEventListener('click', e => {
			if (e.target.closest('[data-play],[data-more],[data-mods]')) return;
			selectedInstanceId = card.dataset.inst;
			el.querySelectorAll('.inst-card').forEach(c => {
				const on = c === card;
				c.classList.toggle('selected', on);
				const pb = c.querySelector('.inst-play');
				if (pb) { pb.classList.toggle('primary', on); pb.classList.toggle('ghost', !on); }
			});
			invalidate('home');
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
		// MR20：先展示"上次替换到底成没成"，再谈状态。
		renderUpdateTrust(el, s);
		if (s.state === 'downloading') pollUpdateProgress(el, s);
		else if (s.state === 'completed') renderUpdateReady(el, s);
		else if (s.state === 'failed') statusEl.textContent = '❌ ' + (s.error || t('set.updateCheckFailed'));
	}).catch(() => {});
}

// MR20：把「上次替换结果」与「信任链声明」显示给用户。
//
// 为什么必须有：替换脚本是**退出启动器之后**才跑的，界面当时只能知道"脚本已启动"。
// 如果脚本失败了（备份失败/替换失败/校验失败），用户下次打开启动器看到的仍是旧版本 ——
// 若不告诉他"上次没成"，他会以为更新完成了。这里把脚本写下的结果如实展示出来。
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
		// 新版侧栏头像为 30px；按容器内宽生成图标及皮肤图集，避免沿用 40px 后被裁切。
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

/* ---------------- 语言切换 ---------------- */
function wireLangToggle() {
	document.getElementById('btnLangToggle')?.addEventListener('click', () => {
		SG.setLocale(SG.locale === 'zh' ? 'en' : 'zh');
	});
}

// 语言切换后：刷新静态文案 + 侧栏账户 + 丢弃所有已渲染视图缓存并重渲染当前页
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
	wireWindowControls();
	wireRedesignedShell();
	wireNav();
	wireLangToggle();
	startUpdateMonitor();
	document.documentElement.setAttribute('lang', SG.locale === 'zh' ? 'zh-CN' : 'en');
	if (SG.applyStaticI18n) SG.applyStaticI18n(document);
	// 预取账户用于侧栏
	loadAccounts().then(refreshSidebarAccount).catch(() => {});
	const startNav = (location.hash || '').replace('#', '');
	// 资源页或新闻页等依赖 STATE 的视图必须先于首次渲染加载实例状态；
	// 否则 #content 直进时 searchContentOptions 拿不到 gameVersion/loader。
	if (startNav === 'content') {
		try { await loadState(); } catch (e) { /* loadState 内部已降级 */ }
	}
	// T-61 冷启恢复：在首屏视图渲染前注入已保存的主题覆盖层（§3.3 / §6.2-6）。
	if (SG.glass && typeof SG.glass.apply === 'function') {
		SG.glass.apply();
	}
	if (SG.themeStudio && typeof SG.themeStudio.restoreOnBoot === 'function') {
		await SG.themeStudio.restoreOnBoot();
	}
	if (SG.island && typeof SG.island.mount === 'function') {
		SG.island.mount();
	}
	if (startNav === 'downloads') void goTo(startNav);
	else await goTo(VIEWS[startNav] ? startNav : 'home');
	window.addEventListener('hashchange', () => {
		const nav = (location.hash || '').replace('#', '');
		if (VIEWS[nav] && nav !== currentView) goTo(nav);
	});
	wireDragImport();
}

/* ---------------- 拖拽导入整合包 ---------------- */
function isModDrawerDropTarget(e) {
	const target = e.target;
	if (!target || !target.closest) return false;
	// Mod 抽屉和资源包/光影抽屉都自己接收文件；全局整合包遮罩必须给它们让路。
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
		// Mod 抽屉自己接收 .jar；全局整合包遮罩此时不能抢事件，也不能显示。
		if (isModDrawerDropTarget(e)) { counter = 0; hideDropOverlay(); return; }
		counter++;
		showDropOverlay();
	});
	window.addEventListener('dragover', (e) => {
		e.preventDefault();
		// 从抽屉外拖进来时遮罩可能已经显示；进入抽屉后立即让位。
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
	// MR11：导入是可取消的——上传/安装阶段都能取消，取消后不留半成品实例。
	const operationId = (window.crypto && crypto.randomUUID) ? crypto.randomUUID().replace(/-/g, '') : ('imp' + Date.now() + Math.random().toString(36).slice(2));
	// LQ-01：把「用户点击取消的意图」和「服务端确认取消」分开保存。点击取消只是意图——
	// 取消接口失败、或只回 pendingCancel 时，服务端都没有确认取消，不能据此宣称导入已中止。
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
		// 2026-11-24 用户反馈：>24 MiB 的整合包走整包 base64 会被 32 MiB 请求体上限拒绝，
		// 用户看到的是莫名其妙的「fileBase64 不能为空」。base64 膨胀 4/3，
		// 所以阈值定在 24 MiB（24 × 4/3 = 32，恰好顶到上限）。
		// 大于等于 18 MiB 就改走分块（留出余量）；更小的包仍走原单请求路径（少 2 次往返）。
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
		// 刷新首页与实例页
		invalidate('home');
		invalidate('installations');
		const v = document.getElementById('view-home');
		if (v) { v.innerHTML = await renderHomeView(); bindHome(v); }
	} catch (err) {
		// LQ-01：只有服务端明确确认取消（取消接口回了 cancelled，或导入错误自身带 cancelled 信号）
		// 才允许显示"已取消/未生成实例"。
		if ((err && err.cancelled) || cancelConfirmed) {
			// 取消不是失败：明确告诉用户"没有生成实例"，而不是丢一句导入失败。
			toast(t('import.cancelled'));
			const stc = document.querySelector('.modal .loading-state');
			if (stc) stc.textContent = t('import.cancelledHint');
			return;
		}
		// LQ-01：普通失败不能被当成"已取消"。点过取消但服务端未确认时，如实报失败并说明
		// 结果尚未确认，让用户可以去实例列表核对，而不是相信"没有生成实例"。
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
	// N10-01：下载完成后让 launcher 重新拉全局状态（实例版本已自动关联）。
	refreshState: () => loadState(true),
	// 45 行的模块级变量直接读，不经 __test__
	getSelectedInstanceId: () => selectedInstanceId,
	selectInstance: id => { if (id) { selectedInstanceId = id; invalidate('home'); invalidate('installations'); } },
	confirm: (msg) => (typeof confirm === 'function' ? confirm(msg) : true),
});

if (SG.playtime && typeof SG.playtime.__wire === 'function') SG.playtime.__wire({
	goTo,
	selectInstance: async id => {
		if (!id) return;
		if (!STATE) { try { await loadState(); } catch (_) {} }
		selectedInstanceId = id;
		invalidate('home');
		invalidate('installations');
		await goTo('home');
		if (SG.sidebarInstances && typeof SG.sidebarInstances.render === 'function') SG.sidebarInstances.render();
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
});

if (SG.themeStudio) {
	SG.themeStudio.__wire({
		openModal,
		closeModal,
		toast,
		getState: () => STATE,
		uiIcon,
		onThemeChanged: () => {
			// T-63 F1 根因修复：
			// 先前在设置页上调用 `goTo('settings')` 刷新当前主题名，而 goTo() 顶部会触发当前
			// modal 代次的 `_modalAborters`（即 `handle.dispose()`），把仍在打开的抽屉闭包标成
			// `disposed = true`。结果首次保存看似正常（renderList 在同步回调后执行），但从第 2 次
			// 编辑保存 / 创建 / 应用 / 删除起，await 返回后 `if (!isAlive()) return` 直接短路，
			// 导致服务端已落盘、编辑器不退出、保存按钮永久 disabled、DOM 滞留旧态。
			// 修复：设置页内就地更新激活主题名，不在抽屉打开期间重跑 goTo('settings')；
			// 仅当当前不在设置页时才 invalidate('settings')。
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
			invalidate('home');
			invalidate('installations');
			if (currentView === 'home' || currentView === 'installations') goTo(currentView);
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
	// 视图渲染与事件绑定
	renderContent,
	bindContent,
	bindContentInstalls,
	// M1-3：contentCardHtml 是纯函数，已随视图拆到 js/content.js 的 core 面上
	contentCardHtml: SG.content.core.contentCardHtml,
	searchContentOptions,
	loadState,
	// CV-04：下载中心（版本源 / 下载任务两套独立状态，行为测试需要生产入口）
	renderDownloads,
	bindDownloads,
	getDownloadsState() { return SG.downloads.getState(); },   // M1-3：状态在 js/downloads.js
	// CV-05：验证时间判定（"未验证"口径），测试用渲染路径为主，这里供边界断言
	newsValidatedDate() { return SG.news.newsValidatedDate(); },
	// R2-02：设置页（fake-ip 兼容开关测试需要）
	renderSettings,
	bindSettings,
	// 导航（用于竞态测试）
	goTo,
	bindGoTo(nav) { return () => goTo(nav); },
	getNavSeq() { return navSeq; },
	getCurrentView() { return currentView; },
	getState() { return STATE; },
	setState(s) { STATE = s; },
	resetState() { STATE = null; },
	getSelectedInstanceId() { return selectedInstanceId; },
	setSelectedInstanceId(id) { selectedInstanceId = id; },
	// M1-3：content 视图状态已移到 js/content.js；这里全部委托过去。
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
	// Phase 3A 新闻测试钩子（生产路径不引用；新闻子系统已拆至 js/news.js，这里做委托转发）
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
	// 纯函数区（无 DOM / 无网络 / 无状态）：一个字符改错就静默出错，必须能直测。
	// 仅在同一 __test__ 对象里增加引用，不改任何运行时行为；生产路径不引用 SG.__test__。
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
	// M2-1④：启动前检查的结构化引导（纯函数 + 一个按 action 跳转的动作分发）。
	// 同样只在 __test__ 上挂引用，生产路径不引用 SG.__test__。
	normPrelaunchIssues,
	runPrelaunchAction,
	doLaunch,
	getLaunchInFlight() { return launchInFlight; },
	// M2-1①：已删除存档（可恢复）区块的渲染与实例锚点选择。
	renderSaveRecoveryList,
	instanceIdForWorlds,
	renderWorlds,
	bindWorlds,
	// LONG-QUALITY-GOAL / G2：六条普通用户流程的行为测试入口。
	// 只导出既有内部函数，不改变任何运行时行为；生产路径不引用 SG.__test__。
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
	// N09-09 补充（游戏退出显式提示）：判定与文案是纯逻辑，直测防字错；
	// 观察窗口生命周期供行为测试驱动。生产路径不引用 SG.__test__。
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
