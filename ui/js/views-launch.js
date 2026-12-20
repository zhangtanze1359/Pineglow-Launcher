(function (root) {
'use strict';
const SG = root.SG;
if (!SG) return;
let t, esc, toast, openModal, closeModal, doLaunch, fmtPlayTime, goTo, loadState, refreshInstanceSurfaces;
let getState, getAccounts, getSelectedInstanceId, setSelectedInstanceId, getCurrentView, getNavSeq;
function wire(deps) {
	t = deps.t; esc = deps.esc; toast = deps.toast; openModal = deps.openModal; closeModal = deps.closeModal;
	doLaunch = deps.doLaunch; fmtPlayTime = deps.fmtPlayTime; goTo = deps.goTo; loadState = deps.loadState; refreshInstanceSurfaces = deps.refreshInstanceSurfaces;
	getState = deps.getState; getAccounts = deps.getAccounts; getSelectedInstanceId = deps.getSelectedInstanceId; setSelectedInstanceId = deps.setSelectedInstanceId; getCurrentView = deps.getCurrentView; getNavSeq = deps.getNavSeq;
}

/* ================================================================
   视图渲染（真实数据）
   ================================================================ */
async function refreshHomeStats() {
	const statsGen = getNavSeq();
	try {
		const st = await SG.api.getStats();
		if (getCurrentView() !== 'home' || statsGen !== getNavSeq() || !st) return;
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
	const list = (typeof getAccounts() !== 'undefined' && getAccounts() && getAccounts().length)
		? getAccounts()
		: ((getState() && getState().accounts) || []);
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
	const cfg = (getState() && getState().config) || {};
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
			setSelectedInstanceId((res && res.instance && res.instance.id) || getSelectedInstanceId());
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
		setSelectedInstanceId((created && created.id) || getSelectedInstanceId());
		await refreshInstanceSurfaces();
		toast(t('onboarding.created'));
		await doLaunch(getSelectedInstanceId(), (created && created.name) || latest.version);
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
	const insts = getState().instances || [];
	if (!insts.length) {
		refreshHomeStats();
		return renderOnboarding();
	}
	const sel = insts.find(i => i.id === getSelectedInstanceId()) || insts[0];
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
 const mem = ((getState().config && getState().config.maxMemoryMb) || 4096) / 1024;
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
function instCardHtml(i, isSel, idx) {
	const loaderKey = String(i.loader || 'Vanilla').toLowerCase();
	const kind = /(?:w\d+[a-z]$|snapshot|pre\d|rc\d)/i.test(i.version || '') ? 'snap' : (loaderKey !== 'vanilla') ? 'mod' : 'all';
	const playInfo = (i.totalPlaySeconds > 0 || i.playCount > 0) ? ` · ${esc(t('inst.played', { n: i.playCount || 0, t: fmtPlayTime(i.totalPlaySeconds) }))}` : '';
	const sub = `Minecraft ${esc(i.version || '—')} · ${esc(i.lastPlayed || t('inst.neverPlayed'))}${playInfo}`;
	const initial = ({ fabric: 'F', forge: 'Fo', neoforge: 'N', quilt: 'Q', vanilla: 'V' })[loaderKey] || 'V';
	return `<div class="inst-card${isSel ? ' selected' : ''}" data-inst="${esc(i.id)}" data-kind="${kind}" data-loader="${esc(loaderKey)}" style="--i:${Number(idx) || 0}">
		<div class="inst-left"><div class="inst-icon inst-cover" style="background:${esc(i.iconBg || 'var(--accent-tint)')}">${esc(initial)}</div>
			<div class="inst-meta"><div class="inst-name-row"><span class="inst-name">${esc(i.name)}</span><span class="inst-tag">${esc(loaderDisplayName(i.loader))}</span>${isSel ? `<span class="ui-chip chip-ok">${esc(uiText('默认', 'Default'))}</span>` : ''}${i.modsCount ? `<span class="ui-chip" data-instance-mod-count="${esc(i.id)}">${i.modsCount} Mod</span>` : ''}<span class="inst-updates" data-instance-updates="${esc(i.id)}" hidden></span></div>
			<span class="inst-sub">${sub}</span></div>
		</div>
		<div class="inst-actions"><button class="btn btn-sec btn-sm inst-mods" type="button" data-mods="${esc(i.id)}">Mod</button><button class="btn btn-sec btn-sm inst-folder" type="button" data-folder="${esc(i.id)}">${esc(uiText('目录', 'Folder'))}</button><button class="btn btn-sec btn-sm inst-play" type="button" data-play="${esc(i.id)}">${esc(t('inst.play'))}</button><button class="icon-btn inst-more" type="button" data-more="${esc(i.id)}" aria-label="${esc(t('shell.more', { name: i.name }))}" aria-haspopup="menu" aria-expanded="false">${SG.icons.svg('ellipsis', { size: 14 })}</button></div>
	</div>`;
}
function instLibraryHtml(insts) {
	const cards = insts.map((i, idx) => instCardHtml(i, i.id === getSelectedInstanceId(), idx)).join('');
	return `<section class="panel inst-library" aria-labelledby="instLibraryTitle">
			<div class="panel-head"><h3 id="instLibraryTitle">${esc(t('instWorkspace.allInstances'))}</h3><div class="inst-add-actions"><button class="btn btn-sec" id="btnAddExisting" type="button">${SG.icons.svg('folder', { size: 14 })}<span>${esc(t('inst.addExisting'))}</span></button><button class="btn btn-sec" id="btnNewInstall" type="button">${SG.icons.svg('plus', { size: 14 })}<span>${esc(t('inst.new'))}</span></button><input type="file" id="importFileInput" accept=".jar,.zip,.mrpack,.mcm" hidden><button class="btn btn-ghost btn-sm" id="importPickBtn" type="button">${esc(t('import.chooseFile'))}</button><span class="inst-import-status" id="importFileStatus" role="status">${esc(t('import.noFile'))}</span></div></div>
			<div class="inst-cards" id="instList">${cards}</div>
		</section>
`;
}

function instWorkspaceHtml(inst, insts) {
	const mods = Number(inst.modsCount) || 0;
	const saves = Number(inst.savesCount) || 0;
	const mem = (((Number(inst.maxMemoryMb) || Number(getState() && getState().config && getState().config.maxMemoryMb) || 4096) / 1024)).toFixed(1).replace(/\.0$/, '');
	const lastPlayed = instHeroLastPlayed(inst);
	const dir = inst.gameDir || inst.gameDirectory || '—';
	const cards = insts.map((i, idx) => instCardHtml(i, i.id === inst.id, idx)).join('');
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
	const insts = (getState() && Array.isArray(getState().instances)) ? getState().instances : [];
	/* W-05：home 并入 installations，空实例时保留首次设置（onboarding）作为默认工作台内容。 */
	if (!insts.length) {
		SG.news.loadNews().then(() => SG.news.refreshSection('home')).catch(() => {});
		return renderOnboarding();
	}
	const sel = insts.find(i => i.id === getSelectedInstanceId()) || insts[0];
	setSelectedInstanceId(sel.id);
	return instWorkspaceHtml(sel, insts);
}

function getOnboardingLatest() { return onboardingLatest; }
SG.viewsRender = { wire, refreshHomeStats, selectedAccountForUi, isUsablePlayerName, openAccountSwitcherSafe, loaderDisplayName, renderOnboarding, updateOnboardingVersionDom, loadLatestRelease, waitForDownloadTask, takeoverKindLabel, takeoverNameFromPath, openTakeoverDialog, startOnboardingInstall, renderHome, uiText, uiPlayTime, uiIcon, uiSearch, bindListSearch, formatLastPlayedShort, redesignedHome, instWorkspaceLoadingHtml, instWorkspaceErrorHtml, instWorkspaceEmptyHtml, instHeroLastPlayed, instWeekStats, instWorkspaceKpiHtml, instRecentHtml, instNewsHtml, instCardHtml, instLibraryHtml, instWorkspaceHtml, renderInstallations, navigationCounts, getOnboardingLatest };
})(typeof window !== 'undefined' ? window : globalThis);

(function (root) {
'use strict';
const SG = root.SG;
if (!SG) return;
let t, esc, uiText, uiIcon, uiSearch, toast, openModal, closeModal, appConfirm, doLaunch, bindListSearch, goTo, invalidate, renderWorldsView, renderServersView, syncInstTabCounts, navigationCounts;
let getState, getSelectedInstanceId, getCurrentView;
function wire(deps) {
	t = deps.t; esc = deps.esc; uiText = deps.uiText; uiIcon = deps.uiIcon; uiSearch = deps.uiSearch; toast = deps.toast;
	openModal = deps.openModal; closeModal = deps.closeModal; appConfirm = deps.appConfirm; doLaunch = deps.doLaunch; bindListSearch = deps.bindListSearch;
	goTo = deps.goTo; invalidate = deps.invalidate; renderWorldsView = deps.renderWorldsView; renderServersView = deps.renderServersView; syncInstTabCounts = deps.syncInstTabCounts;
	navigationCounts = deps.navigationCounts; getState = deps.getState; getSelectedInstanceId = deps.getSelectedInstanceId; getCurrentView = deps.getCurrentView;
}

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
		if (button.disabled || getCurrentView() !== nav || !el.isConnected) return;
		button.disabled = true;
		try { invalidate(nav); await goTo(nav); }
		finally { if (button.isConnected) button.disabled = false; }
	});
}

async function renderWorlds() {
	let worlds = [];
	let error = null;
	try { worlds = await SG.api.getWorlds(getState() && Array.isArray(getState().instances) ? getState().instances : undefined); navigationCounts.worlds = worlds.length; syncInstTabCounts(); } catch (e) { error = e; }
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
	return getSelectedInstanceId() || '';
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
		const instanceId = row.dataset.inst || getSelectedInstanceId() || '';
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
		const instance = (getState().instances || []).find(i => i.id === getSelectedInstanceId());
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

SG.worldsServers = { wire, collectionErrorHtml, bindCollectionRetry, renderWorlds, renderSaveRecoveryList, instanceIdForWorlds, bindWorlds, openWorldActions, renderBackupList, serverCardHtml, renderServers, bindServers };
})(typeof window !== 'undefined' ? window : globalThis);

(function (root) {
'use strict';
const SG = root.SG;
if (!SG) return;
let t, esc, toast, openModal, closeModal, registerModalAborter, openAiDiagnose, sendNative, loadState, loadAccounts, refreshSidebarAccount, NATIVE_SHELL;
let openAccountSwitcherSafe, isUsablePlayerName, getState, getSelectedInstanceId, getAccounts, getCurrentView;
function wire(deps) {
	t = deps.t; esc = deps.esc; toast = deps.toast; openModal = deps.openModal; closeModal = deps.closeModal;
	registerModalAborter = deps.registerModalAborter; openAiDiagnose = deps.openAiDiagnose; sendNative = deps.sendNative; NATIVE_SHELL = deps.NATIVE_SHELL;
	loadState = deps.loadState; loadAccounts = deps.loadAccounts; refreshSidebarAccount = deps.refreshSidebarAccount;
	openAccountSwitcherSafe = deps.openAccountSwitcherSafe; isUsablePlayerName = deps.isUsablePlayerName;
	getState = deps.getState; getSelectedInstanceId = deps.getSelectedInstanceId; getAccounts = deps.getAccounts; getCurrentView = deps.getCurrentView;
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
		const target = inst || (getState() && getState().instances || []).find(i => i.id === getSelectedInstanceId()) || null;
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
				const inst = (getState().instances || []).find(i => i.id === instanceId);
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
		const inst = getState() && (getState().instances || []).find(i => i.id === instanceId);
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
	const accounts = (typeof getAccounts() !== 'undefined' && getAccounts() && getAccounts().length)
		? getAccounts()
		: ((getState() && getState().accounts) || []);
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
	if (typeof getCurrentView() !== 'undefined' && getCurrentView() === 'installations') { const b = document.getElementById('instBtnPlay'); if (b) return b; }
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
	const launchInst = (getState() && Array.isArray(getState().instances) ? getState().instances : []).find(i => i.id === instanceId) || null;
	const launchMemMb = (launchInst && Number(launchInst.maxMemoryMb)) || (getState() && getState().config && Number(getState().config.maxMemoryMb)) || 4096;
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
				const cfg = getState().config || {};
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
	const inst = (getState().instances || []).find(i => i.id === exit.instanceId);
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

/* 生命周期收口：停止退出监视/提示与 Play 形变定时器，清理模块持有的瞬态资源（正常交互路径仍按原逻辑运行）。 */
function dispose() {
	stopGameExitWatch();
	exitNoticeActive = false;
	exitNoticeQueue.length = 0;
	if (playLaunchTimer !== null) { clearTimeout(playLaunchTimer); playLaunchTimer = null; }
	if (playDoneTimer !== null) { clearTimeout(playDoneTimer); playDoneTimer = null; }
	if (playSettleTimer !== null) { clearTimeout(playSettleTimer); playSettleTimer = null; }
	launchInFlight = false;
}

/* 生命周期/测试钩子：读状态、结束退出提示、停止退出监视，均不改正常运行路径。 */
function getGameRunningPid() { return gameRunningPid; }
function getLaunchInFlight() { return launchInFlight; }
function finishExitNotice() { exitNoticeActive = false; pumpExitNotices(); }
function getExitNoticeQueue() { return exitNoticeQueue.map(x => typeof x === 'string' ? x : x.text); }
function getExitWatchActive() { return exitWatchTimer !== null; }
function getExitWatchBaseline() { return exitWatchBaselineId; }
function setExitWatchBaseline(v) { exitWatchBaselineId = Number(v) || 0; }
SG.launchLifecycle = { wire, dispose, setInstWorkspaceStatus, normPrelaunchIssues, openInstanceSettings, openLogViewer, openThemeStudio, openScreenshots, isSafeGraphicsFixPath, extractApiErrorMessage, prelaunchFixButtonLabel, disableVulkanMod, runPrelaunchAction, doLaunch, activePlayButton, setPlayLaunching, expandPlayBtn, doStopGame, isReauthRequired, doLaunchInternal, armAutoBackupNotice, refreshPlayButton, planGameExitNotices, pumpExitNotices, openCrashActions, recordInstanceExitCodes, getInstanceLastExitCode, handleGameExitStatus, planAutoBackupNotice, cancelExitAutoBackup, retryExitAutoBackup, gameExitNoticeText, stopGameExitWatch, scheduleGameExitTick, gameExitTick, setLaunchExitHorizon, startGameExitWatch, getGameRunningPid, getLaunchInFlight, finishExitNotice, getExitNoticeQueue, getExitWatchActive, getExitWatchBaseline, setExitWatchBaseline };
})(typeof window !== 'undefined' ? window : globalThis);
