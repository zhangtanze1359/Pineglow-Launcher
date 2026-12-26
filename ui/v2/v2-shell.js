(function () {
	'use strict';

	const $ = (sel, root) => (root || document).querySelector(sel);
	const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

	const esc = s => String(s == null ? '' : s)
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');

	const ico = (name, sm) => (window.SG && window.SG.icons && typeof window.SG.icons.svg === 'function')
		? window.SG.icons.svg(name, { className: sm ? 'v2-ico v2-ico-sm' : 'v2-ico' })
		: '';

	// 三态图标槽按 07 规范固定 20px（.v2-ico-lg），其余图标维持 15/13px 两档。
	const icoLg = name => {
		const svg = ico(name, false);
		return svg ? svg.replace('class="v2-ico"', 'class="v2-ico v2-ico-lg"') : '';
	};

	// 纯函数层：启停命名、加入服务器补丁、设置校验、三态判定、日志错误行、更新结果行。
	// 规则不在页签渲染里各写一遍，统一由 v2-workspace-core.js 提供（测试直接 require 它）。
	const core = window.PGV2WorkspaceCore || null;
	const tabsUi = window.PGV2TabsCommon || null;
	if (tabsUi) tabsUi.configure({ esc, icoLg, core });
	const stateBlock = input => tabsUi.stateBlock(input);
	const renderListRow = opts => tabsUi.renderListRow(opts);
	/** v1.6.7：发现资源每页条数（后端单页上限 50；列表通过「加载更多」追加）。 */
	const CONTENT_PAGE_SIZE = 24;
	/* t23：视图/页签懒建 registry —— 只物化当前视图；其余按访问创建，切回复用同一节点。 */
	const viewRegistry = core.createViewRegistry();
	const tabRegistry = core.createViewRegistry();
	/* t26 P0-2：隐藏浮层懒建缓存（palette/status dock/dock popover 首次使用才建，二次复用）。 */
	const lazyOverlays = { palette: null, statusDock: null, dockPopover: null, menu: null };

	function errText(err, fallback) {
		const msg = err && (err.message || err.error) ? String(err.message || err.error) : '';
		// api.js 的失败 message 常带 " ( /api/instances/x/launch )" 内部端点后缀，
		// 面向用户的 toast/错误态不暴露内部路径（ui/js 的根治另开任务）。
		const cleaned = msg.replace(/\s*\(\s*\/api\/[^)]*\)\s*/gi, ' ').trim();
		return cleaned || fallback || '未知错误';
	}

	/** W3-2 R9：服务端结构化错误码前缀（仅错误 toast/面板使用，不改变 errText 的通用输出）。 */
	function errCodeText(err) {
		return err && err.code ? '[' + String(err.code) + '] ' : '';
	}

	/** 只用于启动器本机接口的 POST（启停包）：与 api.js 一样带会话令牌，避免裸 fetch 丢鉴权。 */
	async function postLocalApi(path, body) {
		const res = await fetch(path, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'X-Pineglow-Token': (window.SG && window.SG.apiToken) ? String(window.SG.apiToken) : '',
			},
			body: JSON.stringify(body || {}),
		});
		let payload = null;
		try { payload = await res.json(); } catch (_) { /* 非 JSON 错误体 */ }
		if (!res.ok) {
			throw new Error((payload && (payload.message || payload.error)) || ('HTTP ' + res.status));
		}
		return payload || {};
	}

	function copyText(text) {
		const value = String(text == null ? '' : text);
		if (!value) return false;
		try {
			if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
				navigator.clipboard.writeText(value).catch(() => {});
				return true;
			}
		} catch (_) { /* 回退到 execCommand */ }
		try {
			const area = document.createElement('textarea');
			area.value = value;
			area.setAttribute('readonly', '');
			area.style.position = 'fixed';
			area.style.opacity = '0';
			document.body.appendChild(area);
			area.select();
			const ok = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
			document.body.removeChild(area);
			return !!ok;
		} catch (_) {
			return false;
		}
	}

	const PRESET_SYSTEM_ACCENTS = [
		{ name: 'Windows 蓝', hex: '#0078D4' },
		{ name: '松光绿', hex: '#2F9E78' },
		{ name: '石墨紫', hex: '#6E56CF' },
		{ name: '绯红', hex: '#D13438' },
		{ name: '琥珀金', hex: '#CA8A04' },
		{ name: '青瓷蓝', hex: '#0E8A9C' },
	];

	// 当 mock 数据源仅包含少量基础字段时，补充真实感元数据（仅在 mock 模式下使用）
	const MOCK_MOD_ENRICH = {
		'sodium-0.6.8.jar': {
			summary: '现代 OpenGL 渲染引擎优化模组，大幅降低帧时间抖动并提升区块构建速度。',
			onlineSource: 'Modrinth',
			latestVersion: '0.6.13',
			hasUpdate: true,
			dependencies: [{ modId: 'fabric-api', versionRange: '>=0.100.0', isRequired: true }],
		},
		'iris-1.8.1.jar': {
			summary: '面向 Sodium 的现代光影加载器，完整兼容主流光影包且支持实时重载。',
			onlineSource: 'Modrinth',
			latestVersion: '1.8.5',
			hasUpdate: true,
			dependencies: [{ modId: 'sodium', versionRange: '>=0.6.0', isRequired: true }],
		},
		'modmenu-13.0.0.jar': {
			summary: '在游戏主菜单和暂停菜单中提供已安装模组列表与快捷配置入口。',
			onlineSource: 'Modrinth',
			dependencies: [{ modId: 'fabric-api', versionRange: '>=0.100.0', isRequired: false }],
		},
		'continuity-3.0.0.jar': {
			summary: '为玻璃、书架与砂岩等方块提供连接纹理与发光纹理支持。',
			onlineSource: 'Modrinth',
			dependencies: [{ modId: 'fabric-api', versionRange: '>=0.100.0', isRequired: true }],
		},
	};

	const MOCK_EXTRA_MODS = [
		{
			fileName: 'lithium-mc1.21.1-0.14.7.jar',
			displayName: 'Lithium',
			version: '0.14.7',
			loader: 'Fabric',
			enabled: true,
			sizeText: '742 KB',
			summary: '通用逻辑与物理引擎优化，在不改变原版机制的前提下提升服务端与单人帧率。',
			onlineSource: 'Modrinth',
			dependencies: [],
		},
		{
			fileName: 'ferritecore-7.0.2-fabric.jar',
			displayName: 'FerriteCore',
			version: '7.0.2',
			loader: 'Fabric',
			enabled: true,
			sizeText: '138 KB',
			summary: '优化方块状态与模型缓存结构，显著降低大型整合包的堆内存占用。',
			onlineSource: 'Modrinth',
			dependencies: [],
		},
		{
			fileName: 'immediatelyfast-1.3.4+1.21.1.jar',
			displayName: 'ImmediatelyFast',
			version: '1.3.4',
			loader: 'Fabric',
			enabled: true,
			sizeText: '412 KB',
			summary: '批量合批实体、文字与 HUD 即时渲染调用，减少密集场景绘制瓶颈。',
			onlineSource: 'Modrinth',
			dependencies: [],
		},
		{
			fileName: 'entityculling-fabric-1.7.2.jar',
			displayName: 'EntityCulling',
			version: '1.7.2',
			loader: 'Fabric',
			enabled: true,
			sizeText: '196 KB',
			summary: '异步追踪遮挡关系，跳过墙体后不可见实体与方块实体的渲染计算。',
			onlineSource: 'Modrinth',
			dependencies: [],
		},
	];

	const STATE = {
		version: '',
		schemaVersion: 0,
		configSchemaVersion: 0,
		networkOnline: true,
		config: {},
		instances: [],
		accounts: [],
		java: [],
		selectedInstanceId: null,
		accountRefreshingId: null,
		accountRemovingId: null,
		pendingRemoveAccountId: null,
		accountRelogin: null,
		activeView: 'instance', // instance | settings | content | downloads | skins | playtime | news
		activeTab: 'mods',      // mods | saves | servers | packs | screenshots | logs | isettings
		instSearch: '',
		loaderFilter: 'all',
		mods: [],
		modsLoading: false,
		modsError: null,
		modSearch: '',
		modFilter: 'all', // all | enabled | disabled
		selectedModFile: null,
		inspectorOpen: true,
		modDeleteArm: null,        // 两段式删除：第一次点击只武装，第二次才真删
		instanceDeleteArm: null,   // 实例菜单同上
		modUpdates: null,          // null | { ...getModUpdates 结果 } | { error }
		modUpdatesLoading: false,
		saves: [],
		savesError: null,
		servers: [],
		serversLoading: false,
		serversError: null,
		serverSearch: '',
		packs: { shader: [], resource: [] },
		packsLoading: false,
		packsError: { shader: null, resource: null },
		screenshots: [],
		screenshotsDirectory: '',
		screenshotsLoading: false,
		screenshotsError: null,
		shotPreview: null,         // 预览中的截图文件名
		preflight: null,            // 当前实例的启动预检结果（GET /prelaunch-check）
		assetRepair: null,          // 资源修复任务进度
		logTail: '',
		logTailError: null,
		isettingsDraft: null,
		isettingsErrors: {},
		isettingsSaving: false,
		isettingsAlert: '',
		listIndex: { servers: 0, packs: 0, screenshots: 0, saves: 0, content: 0, versions: 0, news: 0 },
		running: null, // { instanceId, name, startedAt, memMb }
		dockPopOpen: false,
		// ---- Phase 2 六视图（发现资源 / 版本下载 / 皮肤 3D / 游玩统计 / 资讯 / 全局设置）----
		viewReady: {},              // view -> 是否已经拉过一次真实数据
		content: {
			items: [], loading: false, error: null, selectedId: null,
			hasMore: false, loadingMore: false,
			installPending: false, installed: {}, notice: '', installError: '',
			// 结构化错误码（如 curseforge_key_required / content.query-required），用于给可执行引导。
			errorCode: null,
			langMode: 'zh', translations: {}, translating: false, translateDegraded: false,
			expandedOrig: {}, expandedDesc: {},
		},
		contentFilters: { source: 'modrinth', category: 'mod', loader: 'all', q: '', sort: 'default', version: 'instance' },
		versions: [], versionsLoading: false, versionsError: null,
		versionFilters: { type: 'release', installedOnly: false, q: '' },
		downloads: [], contentTasks: [], downloadsLoading: false, downloadsError: null,
		dlAsideOpen: true,
		storage: null, storageLoading: false, storageError: null,
		stats: null, statsLoading: false, statsError: null,
		news: { items: [], meta: null, loading: false, error: null, selectedId: null, notice: '' },
		sources: null, sourcesLoading: false, sourcesError: null,
		updateStatus: null, updateStatusLoading: false, updateStatusError: null,
		updateCheck: null,             // 最近一次 /api/update/check 的原始结果（含 GitHub 回退字段）
		settingsGroup: 'appearance',
		storageCleanup: null,          // 存储与清理预览（GET /api/storage）
		storageCleanupLoading: false,
		storageCleanupError: null,
		storageArm: false,             // 二次确认（第一次点只武装，第二次才真删）
		settingsSaving: false, settingsAlert: '', settingsSaved: '',
		translationConfigLoaded: false, translationApiReady: false,
		translationTesting: false, translationTestStatus: '', translationTestOk: null,
		skins: { accountId: null, skinId: null, model: 'classic', modelTouched: false, capeId: null, three: 'idle', error: null, note: '' },
		skinViewer: null,
		// 主题：默认严格跟随系统；启动后由 STATE.config.appearance 恢复用户选择（v1.6.5），
		// URL 上的 ?theme=/?accent=（测试用）优先于配置。
		osSystemTheme: null,
		themeOverride: { mode: 'system', variant: null, accent: null }, // mode: 'system' | 'custom'
		themeFromUrl: false,           // ?theme=/?accent= 覆盖过：冷启动不再用配置回填
		paletteOpen: false,
		paletteQuery: '',
		paletteIdx: 0,
		paletteReturnFocus: null,
		// R1 / W1-2：零实例时的首次启动三步引导（账号 → 版本 → 安装并启动）。
		golden: {
			step: 1,
			offlineName: '',
			accountsMsg: '',
			accountsMsgError: false,
			addBusy: false,
			versions: [],
			versionsLoaded: false,
			versionsLoading: false,
			versionsError: '',
			version: '',
			loader: 'Vanilla',
			busy: false,
			instanceId: '',
			instanceName: '',
			versionPicked: '',
			loaderPicked: 'Vanilla',
			taskId: '',
			phase: 'idle',
			progress: 0,
			phaseText: '',
			error: '',
			retryAction: '',
			pollErrors: 0,
			viewLeft: false,
			completed: false,
			launching: false,
		},
		// R4 / W1-3：日志页的可解释错误卡与脱敏诊断包预览（仅本地，不上传）。
		support: { bundlePreview: null, bundleBusy: false, bundleError: '' },
		// W3-1 R8：下载来源诊断（只消费 GET /api/diagnostics/download-sources 的被动记录）。
		downloadSources: { data: null, loading: false, error: '', loaded: false },
		// W2-3：当前实例的恢复点列表与恢复中标记（只消费 /api/instances/{id}/recovery-points）。
		recoveryPoints: [],
		recoveryPointsLoaded: false,
		scopedBackups: [],
		scopedBackupsLoaded: false,
		scopedBackupsLoading: false,
		restoringScopedId: '',
		recoveryPointsLoading: false,
		recoveryPointsError: '',
		restoringSnapshotId: '',
		creatingRecoveryPoint: false,
		recoveryLeftovers: null,
		// W3-4 R6：启动器界面可访问性偏好（本机持久化，仅影响启动器 UI）。
		a11y: { fontScale: 100, density: 'comfortable', reduceMotion: false, highContrast: false },
		settingsSearch: '',
		// W2-4：日志页最近一次真实启动步骤（LaunchPipeline 快照）与进程对账摘要。
		launchPipeline: null,
		launchPipelineLoading: false,
		launchPipelineError: '',
		// W2-1：统一任务中心（仅消费者 GET /api/jobs，控制按钮严格来自 cancellable/pausable 能力位）。
		jobs: { data: null, loading: false, error: '', open: false, fetchedAt: 0, timer: null },
	};

	let tickTimer = null;
	let runningPollTimer = null;
	let toastTimer = null;
	let goldenPollTimer = null;
	let goldenPollSeq = 0;

	function toast(msg) {
		const el = $('#v2Toast');
		if (!el) return;
		el.textContent = msg;
		el.classList.add('is-open');
		clearTimeout(toastTimer);
		toastTimer = setTimeout(() => el.classList.remove('is-open'), 2600);
	}

	function postHostMessage(payload) {
		try {
			if (window.chrome && window.chrome.webview && typeof window.chrome.webview.postMessage === 'function') {
				window.chrome.webview.postMessage(JSON.stringify(payload));
				return true;
			}
		} catch (_) { /* ignore */ }
		return false;
	}

	function currentInstance() {
		return STATE.instances.find(i => i.id === STATE.selectedInstanceId) || STATE.instances[0] || null;
	}

	function loaderKey(loader) {
		const raw = String(loader || 'vanilla').toLowerCase();
		if (raw.includes('neoforge')) return 'neoforge';
		if (raw.includes('fabric')) return 'fabric';
		if (raw.includes('forge')) return 'forge';
		if (raw.includes('quilt')) return 'quilt';
		return 'vanilla';
	}

	function loaderMonogram(loader) {
		const k = loaderKey(loader);
		if (k === 'fabric') return 'F';
		if (k === 'neoforge') return 'NF';
		if (k === 'forge') return 'Fg';
		if (k === 'quilt') return 'Q';
		return 'MC';
	}

	function formatDuration(sec) {
		const s = Math.max(0, Math.floor(sec));
		const mm = String(Math.floor(s / 60)).padStart(2, '0');
		const ss = String(s % 60).padStart(2, '0');
		return `${mm}:${ss}`;
	}

	/* ================= 系统主题与 Accent 引擎 ================= */

	function getEffectiveThemeInput() {
		const base = STATE.osSystemTheme || window.PGSystemTheme.detectBrowserFallback();
		if (STATE.themeOverride.mode === 'custom') {
			return {
				variant: STATE.themeOverride.variant || base.variant,
				accent: STATE.themeOverride.accent || base.accent,
				source: 'user-override',
			};
		}
		return base;
	}

	const A11Y_STORAGE_KEY = 'pg.v2.a11y.v1';
	const A11Y_FONT_VARS = [['--v2-text-xs', 11], ['--v2-text-sm', 12], ['--v2-text-base', 13], ['--v2-text-md', 14], ['--v2-text-lg', 18]];
	const A11Y_COMPACT_VARS = { '--v2-sidebar-w': '212px', '--v2-inspector-w': '280px', '--v2-winbar-h': '34px' };
	// W3-4 R6：高对比配色（含五档表面与三档文本；审计测试读取同一常量，避免测试与实现漂移）。
	const A11Y_HC = {
		light: {
			'--v2-frame': '#ECEEF1', '--v2-canvas': '#FFFFFF', '--v2-surface': '#F7F8FA', '--v2-surface-2': '#E8EBF0', '--v2-surface-3': '#DDE1E8',
			'--v2-fg': '#000000', '--v2-fg-2': '#1F2430', '--v2-fg-3': '#343B49',
			'--v2-border-subtle': 'rgba(0,0,0,0.38)', '--v2-border': 'rgba(0,0,0,0.62)', '--v2-border-strong': 'rgba(0,0,0,0.90)', '--v2-focus-ring': '#005A9E',
		},
		dark: {
			'--v2-frame': '#0B0C0E', '--v2-canvas': '#121417', '--v2-surface': '#171A1F', '--v2-surface-2': '#242932', '--v2-surface-3': '#303745',
			'--v2-fg': '#FFFFFF', '--v2-fg-2': '#E6E9EF', '--v2-fg-3': '#C8CDD8',
			'--v2-border-subtle': 'rgba(255,255,255,0.38)', '--v2-border': 'rgba(255,255,255,0.62)', '--v2-border-strong': 'rgba(255,255,255,0.90)', '--v2-focus-ring': '#FFD84D',
		},
	};
	const A11Y_HC_KEYS = Object.keys(A11Y_HC.dark);

	/** 从 /api/a11y 或配置对象构造偏好（服务端是权威，localStorage 只做首帧缓存）。 */
	function a11yFromConfig(src) {
		if (!src) return null;
		const scale = Number(src.fontScale != null ? src.fontScale : 0);
		if (scale !== 100 && scale !== 112 && scale !== 125) return null;
		const density = src.density === 'compact' ? 'compact' : 'comfortable';
		return { fontScale: scale, density, reduceMotion: src.reduceMotion === true, highContrast: src.highContrast === true };
	}

	/** W3-3 补口：从 /api/network（被动外呼统计）判断外网是否真的可达；null 表示还没有数据，不动界面。 */
	async function hydrateNetworkFromServer() {
		try {
			const res = await sgJson('/api/network');
			if (!res || res.online === null || res.online === undefined) return;
			const online = res.online === true;
			if (STATE.networkOnline === online) return;
			STATE.networkOnline = online;
			renderBreadcrumb();
		} catch (_) { /* 本地服务不可用时保持既有判定（navigator.onLine 已兜底） */ }
	}
	async function hydrateA11yFromServer() {
		try {
			const res = await sgJson('/api/a11y');
			const prefs = a11yFromConfig(res && res.a11y);
			if (!prefs) return;
			STATE.a11y = prefs;
			applyA11yPrefs();
			renderStage();
		} catch (_) { /* 离线/被拒时沿用 localStorage 缓存 */ }
	}

	function loadA11yPrefs() {
		const defaults = { fontScale: 100, density: 'comfortable', reduceMotion: false, highContrast: false };
		try {
			const raw = window.localStorage && window.localStorage.getItem(A11Y_STORAGE_KEY);
			if (!raw) return defaults;
			const p = JSON.parse(raw) || {};
			return {
				fontScale: [100, 112, 125].includes(Number(p.fontScale)) ? Number(p.fontScale) : 100,
				density: p.density === 'compact' ? 'compact' : 'comfortable',
				reduceMotion: p.reduceMotion === true,
				highContrast: p.highContrast === true,
			};
		} catch (_) { return defaults; }
	}

	function saveA11yPrefs() {
		// localStorage 只作首帧缓存：WebView 的 origin 含随机端口，换端口后它会丢；权威值在 config.json。
		try { if (window.localStorage) window.localStorage.setItem(A11Y_STORAGE_KEY, JSON.stringify(STATE.a11y)); } catch (_) { }
		const body = JSON.stringify(STATE.a11y);
		sgJson('/api/a11y', { method: 'POST', body }).then(res => {
			const prefs = a11yFromConfig(res && res.a11y);
			if (prefs) STATE.a11y = prefs;
		}).catch(err => { toast('界面偏好未能写入配置：' + errText(err, '本地服务拒绝')); });
	}

	/** W3-4 R6：运行时把可访问性偏好映射到现有 CSS 变量/属性（仅启动器界面，不改系统或游戏）。 */
	function applyA11yPrefs() {
		const root = document.documentElement;
		const p = STATE.a11y || { fontScale: 100, density: 'comfortable', reduceMotion: false, highContrast: false };
		const scale = p.fontScale / 100;
		for (const [name, base] of A11Y_FONT_VARS) {
			if (p.fontScale === 100) root.style.removeProperty(name);
			else root.style.setProperty(name, `${(base * scale).toFixed(1).replace(/\.0$/, '')}px`);
		}
		for (const [name, value] of Object.entries(A11Y_COMPACT_VARS)) {
			if (p.density === 'compact') root.style.setProperty(name, value);
			else root.style.removeProperty(name);
		}
		if (p.highContrast) {
			const light = root.dataset.theme === 'light';
			const vars = light ? A11Y_HC.light : A11Y_HC.dark;
			for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
		} else {
			for (const name of A11Y_HC_KEYS) root.style.removeProperty(name);
		}
		if (p.reduceMotion) root.dataset.rm = '1';
		else delete root.dataset.rm;
		root.dataset.fontScale = String(p.fontScale);
		root.dataset.density = p.density;
		root.dataset.contrast = p.highContrast ? 'high' : 'normal';
	}

	function applyThemeNow() {
		const input = getEffectiveThemeInput();
		const derived = window.PGSystemTheme.applyToDocument(document, input);
		applyA11yPrefs();
		const pillText = $('#v2ThemePillText');
		if (pillText && derived) {
			// v1.6.5：已落盘的覆盖显示「外观：浅色（已保存）」，未落盘才是「自定义预览 · 浅色」，
			// 跟随系统时不带深/浅后缀 —— 三种状态必须彼此可区分。
			pillText.textContent = core.themePillLabel(STATE.themeOverride, STATE.config);
		}
		if (STATE.activeView === 'settings') {
			renderStage();
		}
		return derived;
	}

	// 供 C# WebShellWindow 实时调用
	window.__pgApplySystemTheme = function (info) {
		if (!info || typeof info !== 'object') return;
		STATE.osSystemTheme = {
			variant: info.variant === 'light' ? 'light' : 'dark',
			accent: window.PGSystemTheme.normalizeHex(info.accent) || window.PGSystemTheme.DEFAULT_ACCENT,
			source: info.source || 'avalonia',
		};
		applyThemeNow();
	};

	function initThemeFromUrlAndMedia() {
		const params = new URLSearchParams(location.search || '');
		const urlTheme = params.get('theme');
		const urlAccent = params.get('accent');
		STATE.osSystemTheme = window.PGSystemTheme.detectBrowserFallback();

		if (urlTheme === 'dark' || urlTheme === 'light' || urlAccent) {
			STATE.themeFromUrl = true;
			STATE.themeOverride = {
				mode: 'custom',
				variant: (urlTheme === 'dark' || urlTheme === 'light') ? urlTheme : null,
				accent: urlAccent ? window.PGSystemTheme.normalizeHex(urlAccent) : null,
			};
		}

		if (window.matchMedia) {
			const mq = window.matchMedia('(prefers-color-scheme: light)');
			const onChange = e => {
				if (!STATE.osSystemTheme || STATE.osSystemTheme.source === 'browser-fallback') {
					STATE.osSystemTheme = {
						variant: e.matches ? 'light' : 'dark',
						accent: (STATE.osSystemTheme && STATE.osSystemTheme.accent) || window.PGSystemTheme.DEFAULT_ACCENT,
						source: 'browser-fallback',
					};
					applyThemeNow();
				}
			};
			if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange);
		}

		applyThemeNow();
	}

	/* ================= 数据加载（复用真实 SG.api） ================= */

	async function loadInitialState() {
		try {
			const data = await window.SG.api.getState();
			STATE.version = data.version || '';
			STATE.schemaVersion = Number(data.schemaVersion) || 0;
			STATE.configSchemaVersion = Number(data.config && data.config.schemaVersion) || 0;
			STATE.config = data.config || {};
			// v1.6.5：外观（深浅 + 强调色）从配置恢复，重启不再回「跟随系统」；
			// 缺字段 = 旧配置 → 纯函数侧回落 system，不抛错。URL 测试覆盖优先。
			// 这里立刻 applyThemeNow：即使 /api/state 没带 systemTheme，恢复值也必须马上生效。
			if (!STATE.themeFromUrl) {
				STATE.themeOverride = core.appearanceOverrideFromConfig(STATE.config);
				applyThemeNow();
			}
			STATE.instances = Array.isArray(data.instances) ? data.instances : [];
			STATE.accounts = Array.isArray(data.accounts) ? data.accounts : [];
			STATE.java = Array.isArray(data.java) ? data.java : [];
			if (data.systemTheme && data.systemTheme.accent) {
				STATE.osSystemTheme = {
					variant: data.systemTheme.variant === 'light' ? 'light' : 'dark',
					accent: window.PGSystemTheme.normalizeHex(data.systemTheme.accent) || window.PGSystemTheme.DEFAULT_ACCENT,
					source: data.systemTheme.source || 'windows-registry',
				};
				applyThemeNow();
			}
			const preferredId = STATE.config.selectedInstanceId || STATE.config.SelectedInstanceId;
			STATE.selectedInstanceId = (STATE.instances.find(i => i.id === preferredId) || STATE.instances[0] || {}).id || null;
		} catch (err) {
			toast('无法连接本地服务：' + (err && err.message ? err.message : '未知错误'));
		}

		const verEl = $('#v2BrandVer');
		if (verEl) {
			verEl.textContent = STATE.version ? 'v' + String(STATE.version).replace(/^v/, '') : '—';
		}
		renderAccount();
		/*
		 * 首屏选实例不能再顺手把视图拽回工作台：启动期 /api/state 是慢请求，
		 * 用户完全可能已经点了「发现资源」（真机 2026-12-27 复现：items 已到 24 条，
		 * activeView 却被拉回 instance、content 宿主被移除，列表看不见）。
		 * 启动只负责选实例，视图由用户与 goToView 决定；未导航时默认仍是 instance，行为不变。
		 */
		await selectInstance(STATE.selectedInstanceId, { keepView: true });
		loadJobs();
	}

	function normalizeModItem(raw) {
		const fileName = raw.fileName || raw.FileName || '';
		const enrich = window.SG.apiMode !== 'live' ? (MOCK_MOD_ENRICH[fileName] || {}) : {};
		const enabled = raw.enabled !== undefined ? !!raw.enabled : (raw.isEnabled !== undefined ? !!raw.isEnabled : !!raw.IsEnabled);
		return {
			fileName,
			displayName: raw.displayName || raw.DisplayName || fileName.replace(/\.jar(\.disabled)?$/i, ''),
			version: raw.version || raw.Version || '—',
			loader: raw.loader || raw.loaderHint || raw.LoaderHint || '',
			enabled,
			sizeText: raw.sizeText || raw.SizeText || '—',
			summary: raw.summary || raw.Summary || enrich.summary || '本地已安装模组文件。',
			onlineSource: raw.onlineSource || raw.OnlineSource || enrich.onlineSource || '本地文件',
			hasUpdate: !!(raw.hasUpdate || enrich.hasUpdate),
			latestVersion: raw.latestVersion || enrich.latestVersion || null,
			dependencies: Array.isArray(raw.dependencies) ? raw.dependencies : (enrich.dependencies || []),
		};
	}

	async function loadInstanceMods(inst) {
		if (!inst) {
			STATE.mods = [];
			STATE.modsError = null;
			STATE.selectedModFile = null;
			return;
		}
		STATE.modsLoading = true;
		STATE.modsError = null;
		try {
			const res = await window.SG.api.getMods(inst.id);
			const rawList = Array.isArray(res) ? res : (Array.isArray(res && res.mods) ? res.mods : []);
			let list = rawList.map(normalizeModItem);
			// mock 模式下仅给第一个 Fabric 优化包补充常用性能 Mod 以便真实展示表格密度
			if (window.SG.apiMode !== 'live' && inst.id === 'a1' && list.length === 4) {
				list = list.concat(MOCK_EXTRA_MODS.map(normalizeModItem));
			}
			STATE.mods = list;
			if (!STATE.mods.some(m => m.fileName === STATE.selectedModFile)) {
				STATE.selectedModFile = STATE.mods[0] ? STATE.mods[0].fileName : null;
			}
		} catch (err) {
			STATE.mods = [];
			STATE.selectedModFile = null;
			STATE.modsError = errText(err, '无法读取模组列表');
		} finally {
			STATE.modsLoading = false;
		}
	}

	async function loadInstanceSaves(inst) {
		if (!inst) { STATE.saves = []; STATE.savesError = null; return; }
		STATE.savesError = null;
		try {
			const res = await window.SG.api.getWorlds(STATE.instances);
			const all = Array.isArray(res) ? res : (Array.isArray(res && res.worlds) ? res.worlds : []);
			STATE.saves = all.filter(w => !w.instance || w.instance === inst.name || w.instanceId === inst.id);
		} catch (err) {
			STATE.saves = [];
			STATE.savesError = errText(err, '无法读取存档列表');
		}
	}

	/** 服务器：真实 getServers()；接口失败时保留错误事实，不塞假列表。 */
	async function loadInstanceServers() {
		STATE.serversLoading = true;
		STATE.serversError = null;
		try {
			const list = await window.SG.api.getServers();
			STATE.servers = Array.isArray(list) ? list : [];
		} catch (err) {
			STATE.servers = [];
			STATE.serversError = errText(err, '无法读取服务器列表');
		} finally {
			STATE.serversLoading = false;
		}
	}

	/** 光影与资源包：两分组各自请求；一组失败不拖垮另一组。 */
	async function loadInstancePacks(inst) {
		if (!inst) { STATE.packs = { shader: [], resource: [] }; return; }
		STATE.packsLoading = true;
		STATE.packsError = { shader: null, resource: null };
		const mapPack = raw => ({
			fileName: String((raw && raw.fileName) || ''),
			displayName: core.packDisplayName(raw && raw.fileName, raw && raw.displayName),
			sizeText: String((raw && raw.sizeText) || '—'),
			enabled: core.isPackEnabled(raw && raw.fileName),
		});
		const [shader, resource] = await Promise.allSettled([
			window.SG.api.getShaderPacks(inst.id),
			window.SG.api.getResourcePacks(inst.id),
		]);
		STATE.packs = {
			shader: shader.status === 'fulfilled' && Array.isArray(shader.value) ? shader.value.map(mapPack) : [],
			resource: resource.status === 'fulfilled' && Array.isArray(resource.value) ? resource.value.map(mapPack) : [],
		};
		// 两个分组各自记录失败：一个目录读不到，不能连累另一个分组的空态/错误态判断。
		STATE.packsError = {
			shader: shader.status === 'rejected' ? errText(shader.reason, '无法读取光影目录') : null,
			resource: resource.status === 'rejected' ? errText(resource.reason, '无法读取资源包目录') : null,
		};
		STATE.packsLoading = false;
	}

	/** 截图：走现有 listScreenshots（真实读实例 screenshots 目录）；没有接口/没有图片时是真空态。 */
	async function loadInstanceScreenshots(inst) {
		if (!inst) { STATE.screenshots = []; STATE.screenshotsDirectory = ''; return; }
		STATE.screenshotsLoading = true;
		STATE.screenshotsError = null;
		try {
			if (!window.SG.api || typeof window.SG.api.listScreenshots !== 'function') {
				throw new Error('当前构建未提供截图接口');
			}
			const res = await window.SG.api.listScreenshots(inst.id);
			const items = Array.isArray(res && res.items) ? res.items : [];
			STATE.screenshots = items.filter(item => core.isSafeScreenshotUrl(item && (item.thumbnailUrl || item.imageUrl)));
			STATE.screenshotsDirectory = String((res && res.directory) || '');
			if (STATE.shotPreview && !STATE.screenshots.some(s => core.screenshotKey(s) === STATE.shotPreview)) {
				STATE.shotPreview = null;
			}
		} catch (err) {
			STATE.screenshots = [];
			STATE.screenshotsDirectory = '';
			STATE.screenshotsError = errText(err, '无法读取截图列表');
		} finally {
			STATE.screenshotsLoading = false;
		}
	}

	/** 检查更新：真实调用 getModUpdates，逐行结果原样保留（查询失败与已最新分开报）。 */
	async function loadModUpdates(inst) {
		if (!inst) return;
		STATE.modUpdatesLoading = true;
		STATE.modUpdates = null;
		renderStage();
		try {
			STATE.modUpdates = await window.SG.api.getModUpdates(inst.id);
		} catch (err) {
			STATE.modUpdates = { error: errText(err, '检查更新失败') };
		} finally {
			STATE.modUpdatesLoading = false;
			renderStage();
		}
	}

	/** 实例设置草稿：从实例模型与全局配置拼出可编辑字段。 */
	function buildSettingsDraft(inst) {
		if (!inst) return null;
		const globalMb = Number(STATE.config.maxMemoryMb) || 4096;
		return {
			name: String(inst.name || ''),
			useAutoMemory: inst.useAutoMemory === undefined ? true : !!inst.useAutoMemory,
			maxMemoryMb: Number(inst.maxMemoryMb) || globalMb,
			javaPath: String(inst.javaPath || ''),
			windowWidth: Number(inst.windowWidth) || Number(STATE.config.windowWidth) || 1280,
			windowHeight: Number(inst.windowHeight) || Number(STATE.config.windowHeight) || 720,
			customJvmArgs: String(inst.customJvmArgs || ''),
			customGameArgs: String(inst.customGameArgs || ''),
			autoBackupOnExit: !!inst.autoBackupOnExit,
			allowLaunchWithMissingAssets: !!inst.allowLaunchWithMissingAssets,
		};
	}

	/** 页签第一次打开时才拉数据（计数与三态都基于真实返回）。 */
	async function ensureTabData(tab, inst) {
		if (!inst) return;
		if (tab === 'servers' && !STATE.serversLoading && !STATE.serversError && !STATE.servers.length) await loadInstanceServers();
		if (tab === 'packs' && !STATE.packsLoading && !STATE.packsError.shader && !STATE.packsError.resource
			&& !STATE.packs.shader.length && !STATE.packs.resource.length) await loadInstancePacks(inst);
		if (tab === 'screenshots' && !STATE.screenshotsLoading && !STATE.screenshotsError && !STATE.screenshots.length) await loadInstanceScreenshots(inst);
		if (tab === 'logs') { await loadLogTail(); await loadDownloadSources(); }
		if (tab === 'logs') { await loadLogTail(); await loadRecoveryPoints(); await loadLaunchPipeline(); }
			if (tab === 'logs') await loadScopedBackups();
		if (tab === 'saves' && !STATE.saves.length) await loadInstanceSaves(inst);
		if (tab === 'isettings' && !STATE.isettingsDraft) STATE.isettingsDraft = buildSettingsDraft(inst);
	}

	/** 模组启停：点击与 Space 共用同一条真实路径（live 下必须落盘再翻转界面）。 */
	async function toggleModEnabled(fileName) {
		const mod = STATE.mods.find(m => m.fileName === fileName);
		const inst = currentInstance();
		if (!mod || !inst) return;
		if (window.SG.apiMode === 'live' && typeof window.SG.api.toggleMod === 'function') {
			try {
				await window.SG.api.toggleMod(inst.id, mod.fileName);
			} catch (err) {
				toast('切换失败：' + errText(err));
				return;
			}
		}
		mod.enabled = !mod.enabled;
		renderStage();
		toast(`${mod.enabled ? '已启用' : '已禁用'} ${mod.displayName}`);
	}

	async function loadLogTail() {
		STATE.logTailError = null;
		try {
			const res = await window.SG.api.getLogTail({ lines: 40 });
			if (res && Array.isArray(res.entries)) {
				STATE.logTail = res.entries.map(e => (e && (e.text || e.line)) || '').filter(line => line.length > 0).join('\n');
			} else if (res && Array.isArray(res.lines)) {
				STATE.logTail = res.lines.join('\n');
			} else if (res && typeof res.text === 'string') {
				STATE.logTail = res.text;
			} else {
				// 没有真实日志就保持空态；不许用示例日志冒充运行输出。
				STATE.logTail = '';
			}
		} catch (err) {
			// 读取失败与「确实没有日志」必须分开：失败保留错误事实，界面给 role=alert + 重试。
			STATE.logTail = '';
			STATE.logTailError = '无法读取 latest.log：' + errText(err, '本地服务没有返回日志内容');
		}
	}

	/* ================= Phase 2 六视图：真实数据加载 ================= */

	/** W3-1：读取被动记录的真实下载来源诊断（未发生下载的资源类没有记录，不主动探测）。 */
	async function loadDownloadSources() {
		STATE.downloadSources.loading = true;
		STATE.downloadSources.error = '';
		try {
			const res = await sgJson('/api/diagnostics/download-sources');
			STATE.downloadSources.data = (res && res.ok !== false) ? res : null;
			STATE.downloadSources.loaded = true;
		} catch (err) {
			STATE.downloadSources.error = errText(err, '本地服务未返回下载来源诊断');
			STATE.downloadSources.data = null;
			STATE.downloadSources.loaded = true;
		} finally {
			STATE.downloadSources.loading = false;
		}
	}

	/** W2-3：读取当前实例恢复点（真实 LocalApi 列表，逐点带完整性校验结果）。 */
	async function loadRecoveryPoints() {
		const inst = currentInstance();
		if (!inst) { STATE.recoveryPoints = []; STATE.recoveryPointsLoaded = true; return; }
		STATE.recoveryPointsLoading = true;
		STATE.recoveryPointsError = '';
		try {
			const res = await sgJson('/api/instances/' + encodeURIComponent(inst.id) + '/recovery-points');
			STATE.recoveryPoints = (res && res.ok !== false && Array.isArray(res.points)) ? res.points : [];
			STATE.recoveryLeftovers = (res && res.leftovers) ? res.leftovers : null;
			STATE.recoveryPointsLoaded = true;
		} catch (err) {
			STATE.recoveryPoints = [];
			STATE.recoveryLeftovers = null;
			STATE.recoveryPointsError = errText(err, '本地服务未返回恢复点');
		} finally {
			STATE.recoveryPointsLoading = false;
			renderStage();
		}
	}

	async function restoreRecoveryPoint(snapshotId) {
		const inst = currentInstance();
		if (!inst || !snapshotId || STATE.restoringSnapshotId) return;
		STATE.restoringSnapshotId = snapshotId;
		renderStage();
		try {
			const res = await sgJson('/api/instances/' + encodeURIComponent(inst.id) + '/recovery-points/restore', {
				method: 'POST',
				body: JSON.stringify({ snapshotId }),
			});
			const pre = res && res.preRestoreSnapshotId ? '恢复前状态已另存为 ' + res.preRestoreSnapshotId : '已恢复';
			toast('已恢复到 ' + snapshotId + '；' + pre);
		} catch (err) {
			toast('恢复失败：' + errText(err, '本地服务拒绝恢复'));
		} finally {
			STATE.restoringSnapshotId = '';
			await loadRecoveryPoints();
		}
	}

	/** W2-3 补口：读取「加载器定向备份」列表（只含 versions/ 与 launcher_profiles.json）。 */
	async function loadScopedBackups() {
		const inst = currentInstance();
		if (!inst) { STATE.scopedBackups = []; STATE.scopedBackupsLoaded = true; return; }
		STATE.scopedBackupsLoading = true;
		try {
			const res = await sgJson('/api/instances/' + encodeURIComponent(inst.id) + '/recovery-points/scoped');
			STATE.scopedBackups = (res && res.ok !== false && Array.isArray(res.backups)) ? res.backups : [];
			STATE.scopedBackupsLoaded = true;
		} catch (_) {
			STATE.scopedBackups = [];
			STATE.scopedBackupsLoaded = true;
		} finally {
			STATE.scopedBackupsLoading = false;
			renderStage();
		}
	}

	/** 回滚定向备份：只把备份里的文件写回，不删除实例中的其它文件。 */
	/** 回滚定向备份：只把备份里的文件写回，不删除实例中的其它文件。 */
	async function restoreScopedBackup(backupId) {
		const inst = currentInstance();
		if (!inst || !backupId || STATE.restoringScopedId) return;
		STATE.restoringScopedId = backupId;
		renderStage();
		try {
			const res = await sgJson('/api/instances/' + encodeURIComponent(inst.id) + '/recovery-points/' + encodeURIComponent(backupId) + '/restore-scoped', { method: 'POST', body: '{}' });
			const n = (res && typeof res.restoredFiles === 'number') ? res.restoredFiles : 0;
			toast('已回滚 ' + backupId + '：写回 ' + n + ' 个文件；实例中的其它文件未改动、未删除。');
		} catch (err) {
			toast('回滚失败：' + errText(err, '本地服务拒绝回滚'));
		} finally {
			STATE.restoringScopedId = '';
			await loadScopedBackups();
		}
	}
	/** W2-3：手动新建当前实例恢复点（只快照，不改实例文件）。 */
	async function createRecoveryPoint() {
		const inst = currentInstance();
		if (!inst || STATE.creatingRecoveryPoint || STATE.restoringSnapshotId) return;
		STATE.creatingRecoveryPoint = true;
		renderStage();
		try {
			const res = await sgJson('/api/instances/' + encodeURIComponent(inst.id) + '/recovery-points', { method: 'POST', body: '{}' });
			toast((res && res.message) || ('已新建恢复点：' + String((res && res.snapshotId) || '')));
		} catch (err) {
			toast('新建恢复点失败：' + errText(err, '本地服务拒绝创建恢复点'));
		} finally {
			STATE.creatingRecoveryPoint = false;
			await loadRecoveryPoints();
		}
	}

	/** W2-4：读取当前实例最近一次真实启动步骤快照与运行进程对账（GET /api/instances/{id}/launch-pipeline）。 */
	async function loadLaunchPipeline() {
		const inst = currentInstance();
		if (!inst) { STATE.launchPipeline = null; STATE.launchPipelineError = ''; return; }
		STATE.launchPipelineLoading = true;
		STATE.launchPipelineError = '';
		try {
			const res = await sgJson('/api/instances/' + encodeURIComponent(inst.id) + '/launch-pipeline');
			STATE.launchPipeline = (res && res.ok !== false) ? res : null;
			if (!res || res.ok === false) STATE.launchPipelineError = '无法读取启动步骤：' + String((res && (res.message || res.error)) || '本地服务未返回数据');
		} catch (err) {
			STATE.launchPipeline = null;
			STATE.launchPipelineError = '无法读取启动步骤：' + errText(err, '本地服务无响应');
		} finally {
			STATE.launchPipelineLoading = false;
		}
	}

	function markViewReady(view) {
		STATE.viewReady[view] = true;
	}

	/** 进视图前先立起 loading 态，避免「空态闪一下再变加载」的假渲染。 */
	function primeViewLoading(view) {
		if (STATE.viewReady[view]) return;
		if (view === 'content' && !STATE.content.items.length) STATE.content.loading = true;
		if (view === 'downloads') {
			STATE.versionsLoading = true;
			STATE.downloadsLoading = true;
			STATE.storageLoading = true;
		}
		if (view === 'playtime') STATE.statsLoading = true;
		if (view === 'news') STATE.news.loading = true;
		if (view === 'settings') STATE.sourcesLoading = true;
	}

	let contentLoadSeq = 0;

	/** 发现资源：searchContent 走真实接口；来源/类型/加载器/关键词/排序/版本全部作为接口参数传下去。 */
	async function loadContent(opts) {
		const append = !!(opts && opts.append);
		const f = core.contentFilters(STATE.contentFilters);
		STATE.contentFilters = f;
		if (append) {
			if (STATE.content.loading || STATE.content.loadingMore || !STATE.content.hasMore) return;
			STATE.content.loadingMore = true;
			renderStage();
		} else {
			STATE.content.loading = true;
			STATE.content.error = null;
			STATE.content.errorCode = null;
			STATE.content.loadingMore = false;
			renderStage();
		}
		const seq = ++contentLoadSeq;
		try {
			if (!window.SG.api || typeof window.SG.api.searchContent !== 'function') {
				throw new Error('当前构建未提供内容搜索接口');
			}
			const inst = currentInstance();
			const gameVersion = f.version === 'all' ? '' : ((inst && inst.version) || '');
			const items = await window.SG.api.searchContent(f.q, f.category, {
				source: f.source,
				loader: f.loader === 'all' ? '' : f.loader,
				gameVersion,
				sort: f.sort,
				offset: append ? STATE.content.items.length : 0,
				limit: CONTENT_PAGE_SIZE,
			});
			if (seq !== contentLoadSeq) return;
			const mapped = Array.isArray(items) ? items.map(core.contentDetail) : [];
			if (append) {
				const seen = new Set(STATE.content.items.map(it => it.id));
				STATE.content.items = STATE.content.items.concat(mapped.filter(it => !seen.has(it.id)));
			} else {
				STATE.content.items = mapped;
			}
			STATE.content.hasMore = mapped.length >= CONTENT_PAGE_SIZE;
			if (!STATE.content.items.some(it => it.id === STATE.content.selectedId)) {
				STATE.content.selectedId = STATE.content.items.length ? STATE.content.items[0].id : null;
			}
			STATE.content.notice = '';
			queueContentTranslation(STATE.content.items);
		} catch (err) {
			if (seq !== contentLoadSeq) return;
			// 缺 Key / 需要关键词这类「可执行的失败」要连错误码一起留住，界面才能给按钮而不是一段干文案。
			const code = (err && err.payload && err.payload.code) ? String(err.payload.code) : '';
			STATE.content.errorCode = code || null;
			if (append) {
				// 翻页失败保留已显示的列表，只在提示区给出错误，不清空用户已翻到的内容。
				STATE.content.notice = '加载更多失败：' + errText(err, '内容搜索失败');
			} else {
				STATE.content.items = [];
				STATE.content.selectedId = null;
				STATE.content.hasMore = false;
				STATE.content.error = errText(err, '内容搜索失败');
			}
		} finally {
			if (seq === contentLoadSeq) {
				STATE.content.loading = false;
				STATE.content.loadingMore = false;
				markViewReady('content');
				renderStage();
			}
		}
	}

	let contentTranslateSeq = 0;

	/** 从真实 /api/state 补读翻译配置（绕过 ui/js/api.js getState 字段白名单，不增加首屏请求）。 */
	async function ensureTranslationConfig() {
		if (STATE.translationConfigLoaded) return STATE.translationApiReady;
		STATE.translationConfigLoaded = true;
		try {
			const raw = await sgJson('/api/state');
			const rc = (raw && raw.config) || {};
			if (typeof rc.translationEnabled === 'boolean') {
				STATE.translationApiReady = true;
				STATE.config = Object.assign({}, STATE.config || {}, {
					translationEnabled: rc.translationEnabled,
					translationProvider: rc.translationProvider || 'glossary',
					translationAppId: rc.translationAppId || '',
					translationApiKeyConfigured: !!rc.translationApiKeyConfigured,
				});
			}
		} catch (_) {
			STATE.translationApiReady = false;
		}
		return STATE.translationApiReady;
	}

	/**
	 * 单条「机器翻译」（t79）：只有设置里真的配置了在线服务且开关打开时才联网；
	 * 否则明确提示未配置 —— 不用本地词典冒充机翻，也不在未配置时发请求。
	 */
	async function machineTranslateContent(id) {
		const item = (STATE.content.items || []).find(it => it.id === id);
		if (!item) return;
		const ready = await ensureTranslationConfig();
		const cfg = STATE.config || {};
		const provider = cfg.translationProvider || 'glossary';
		const configured = provider !== 'glossary' && !!cfg.translationApiKeyConfigured;
		if (!ready || cfg.translationEnabled === false || !configured) {
			toast('未配置在线翻译：请到 设置 → 翻译 选择在线服务并填写密钥（当前只使用离线词典）');
			return;
		}
		const texts = [String(item.title || '').trim(), String(item.desc || '').trim()].filter(Boolean);
		if (!texts.length) return;
		try {
			const res = await sgJson('/api/translate', {
				method: 'POST',
				body: JSON.stringify({ texts, targetLang: 'zh-CN' }),
			});
			((res && res.items) || []).forEach(entry => {
				if (!entry || typeof entry.text !== 'string') return;
				STATE.content.translations[entry.text.trim()] = {
					text: entry.text,
					translated: String(entry.translated || ''),
					source: String(entry.source || 'none'),
					machineTranslated: !!entry.machineTranslated,
				};
			});
			if (res && res.degraded) toast('在线翻译不可用，已回退到离线词典');
			renderStage();
		} catch (err) {
			toast('机器翻译失败：' + errText(err));
		}
	}

	/** 批量本地化当前搜索结果：词典/缓存/可选在线均由后端 POST /api/translate 处理；失败降级不清空列表。 */
	function queueContentTranslation(items) {
		if (!Array.isArray(items) || !items.length) return;
		const seq = ++contentTranslateSeq;
		(async () => {
			const apiReady = await ensureTranslationConfig();
			if (seq !== contentTranslateSeq) return;
			const cfg = STATE.config || {};
			if (!apiReady || cfg.translationEnabled === false) return;
			const unique = [];
			const seen = new Set();
			for (const it of items) {
				for (const raw of [it && it.title, it && it.desc]) {
					const s = String(raw || '').trim();
					if (!s || seen.has(s) || STATE.content.translations[s]) continue;
					seen.add(s);
					unique.push(s);
				}
			}
			if (!unique.length) return;
			STATE.content.translating = true;
			STATE.content.translateDegraded = false;
			try {
				for (let offset = 0; offset < unique.length; offset += 50) {
					const chunk = unique.slice(offset, offset + 50);
					const res = await sgJson('/api/translate', {
						method: 'POST',
						body: JSON.stringify({ texts: chunk, targetLang: 'zh-CN' }),
					});
					if (seq !== contentTranslateSeq) return;
					if (res && res.degraded) STATE.content.translateDegraded = true;
					const list = (res && Array.isArray(res.items)) ? res.items : [];
					list.forEach(entry => {
						if (!entry || typeof entry.text !== 'string') return;
						STATE.content.translations[entry.text.trim()] = {
							text: entry.text,
							translated: String(entry.translated || ''),
							source: String(entry.source || 'none'),
							machineTranslated: !!entry.machineTranslated,
						};
					});
				}
			} catch (_) {
				if (seq === contentTranslateSeq) STATE.content.translateDegraded = true;
			} finally {
				if (seq === contentTranslateSeq) {
					STATE.content.translating = false;
					if (STATE.activeView === 'content') renderStage();
				}
			}
		})();
	}

	/** 版本下载：远程版本列表；远程拿不到时只留本地已安装版本，并明说来源。 */
	async function loadVersions() {
		STATE.versionsLoading = true;
		STATE.versionsError = null;
		renderStage();
		try {
			if (!window.SG.api || typeof window.SG.api.getVersions !== 'function') {
				throw new Error('当前构建未提供版本列表接口');
			}
			const res = await window.SG.api.getVersions();
			const remote = (res && Array.isArray(res.remote)) ? res.remote.filter(v => v && v.id) : [];
			const local = (res && Array.isArray(res.local)) ? res.local.map(String) : [];
			STATE.versions = remote.length
				? remote
				: local.map(id => ({ id, type: 'release', releaseTime: '', sizeText: '—', installed: true }));
		} catch (err) {
			STATE.versions = [];
			STATE.versionsError = errText(err, '无法读取版本列表');
		} finally {
			STATE.versionsLoading = false;
			renderStage();
		}
	}

	/** 下载任务：版本下载队列 + 内容安装任务同栏呈现（两套接口都读）。 */
	async function loadDownloads() {
		STATE.downloadsLoading = true;
		STATE.downloadsError = null;
		renderStage();
		try {
			if (!window.SG.api || typeof window.SG.api.getDownloads !== 'function') {
				throw new Error('当前构建未提供下载任务接口');
			}
			const tasks = await window.SG.api.getDownloads();
			STATE.downloads = Array.isArray(tasks) ? tasks : [];
			STATE.contentTasks = await readContentTasks();
		} catch (err) {
			STATE.downloads = [];
			STATE.downloadsError = errText(err, '无法读取下载任务');
		} finally {
			STATE.downloadsLoading = false;
			markViewReady('downloads');
			syncDownloadPolling();
			renderStage();
		}
	}

	/** 内容安装任务单独容错：它失败不属于版本下载失败。 */
	async function readContentTasks() {
		if (!window.SG.api || typeof window.SG.api.getContentTasks !== 'function') return STATE.contentTasks || [];
		try {
			const tasks = await window.SG.api.getContentTasks();
			return Array.isArray(tasks) ? tasks : [];
		} catch (_) {
			return STATE.contentTasks || [];
		}
	}

	/**
	 * 1s 轮询只在「有运行中任务」时开：完成/失败/暂停后立即停表，
	 * 空闲时一次请求都不发（避免后台空转）。
	 */
	let dlPollTimer = null;
	let contentSearchTimer = null;

	function stopDownloadPolling() {
		if (dlPollTimer) {
			clearInterval(dlPollTimer);
			dlPollTimer = null;
		}
	}

	function syncDownloadPolling() {
		const active = STATE.activeView === 'downloads'
			&& core.downloadNeedsPolling(core.queueTasksOf(STATE.downloads, STATE.contentTasks));
		if (!active) {
			stopDownloadPolling();
			return;
		}
		if (!dlPollTimer) dlPollTimer = setInterval(pollDownloadTasks, 1000);
	}

	async function pollDownloadTasks() {
		if (STATE.activeView !== 'downloads') {
			stopDownloadPolling();
			return;
		}
		try {
			const tasks = await window.SG.api.getDownloads();
			STATE.downloads = Array.isArray(tasks) ? tasks : [];
			STATE.contentTasks = await readContentTasks();
			STATE.downloadsError = null;
		} catch (err) {
			STATE.downloadsError = errText(err, '下载任务轮询失败');
		}
		syncDownloadPolling();
		refreshDownloadDom();
	}

	/** 增量刷新下载视图：只重建队列与行内进度，不整页重绘（否则输入框每秒丢焦点）。 */
	function refreshDownloadDom() {
		if (STATE.activeView !== 'downloads') return;
		const queue = $('#v2DlQueue');
		if (queue) queue.innerHTML = renderQueueRows();
		const summary = $('#v2DlQueueSummary');
		if (summary) summary.innerHTML = renderQueueSummary();
		const map = versionTaskMap();
		$$('[data-version-progress]').forEach(cell => {
			const id = cell.getAttribute('data-version-progress');
			cell.innerHTML = map[id] ? renderInlineProgress(map[id]) : '';
		});
	}

	async function loadStorage() {
		STATE.storageLoading = true;
		STATE.storageError = null;
		renderStage();
		try {
			if (!window.SG.api || typeof window.SG.api.getStorage !== 'function') {
				throw new Error('当前构建未提供磁盘容量接口');
			}
			STATE.storage = await window.SG.api.getStorage();
		} catch (err) {
			STATE.storage = null;
			STATE.storageError = errText(err, '无法读取磁盘缓存');
		} finally {
			STATE.storageLoading = false;
			renderStage();
		}
	}

	async function loadStats() {
		STATE.statsLoading = true;
		STATE.statsError = null;
		renderStage();
		try {
			if (!window.SG.api || typeof window.SG.api.getStats !== 'function') {
				throw new Error('当前构建未提供游玩统计接口');
			}
			STATE.stats = await window.SG.api.getStats();
		} catch (err) {
			STATE.stats = null;
			STATE.statsError = errText(err, '无法读取游玩统计');
		} finally {
			STATE.statsLoading = false;
			markViewReady('playtime');
			renderStage();
		}
	}

	async function loadNews(refresh) {
		STATE.news.loading = true;
		STATE.news.error = null;
		renderStage();
		try {
			if (!window.SG.api || typeof window.SG.api.getNews !== 'function') {
				throw new Error('当前构建未提供资讯接口');
			}
			const res = await window.SG.api.getNews({ refresh: !!refresh });
			const items = (res && Array.isArray(res.items)) ? res.items.map(core.newsSummary) : [];
			const meta = (res && res.meta) || null;
			STATE.news.items = items;
			STATE.news.meta = meta;
			STATE.news.error = (meta && meta.error && !items.length) ? String(meta.error) : null;
			if (!STATE.news.items.some(it => it.id === STATE.news.selectedId)) STATE.news.selectedId = null;
			STATE.news.notice = '';
		} catch (err) {
			STATE.news.items = [];
			STATE.news.meta = null;
			STATE.news.selectedId = null;
			STATE.news.error = errText(err, '无法读取资讯');
		} finally {
			STATE.news.loading = false;
			markViewReady('news');
			renderStage();
		}
	}

	async function loadSources() {
		STATE.sourcesLoading = true;
		STATE.sourcesError = null;
		renderStage();
		try {
			if (!window.SG.api || typeof window.SG.api.getSources !== 'function') {
				throw new Error('当前构建未提供下载源接口');
			}
			STATE.sources = await window.SG.api.getSources();
		} catch (err) {
			STATE.sources = null;
			STATE.sourcesError = errText(err, '无法测速下载源');
		} finally {
			STATE.sourcesLoading = false;
			markViewReady('settings');
			renderStage();
		}
	}

	async function loadUpdateStatus() {
		STATE.updateStatusLoading = true;
		STATE.updateStatusError = null;
		renderStage();
		try {
			if (!window.SG.api || typeof window.SG.api.getUpdateStatus !== 'function') {
				throw new Error('当前构建未提供更新状态接口');
			}
			STATE.updateStatus = await window.SG.api.getUpdateStatus();
		} catch (err) {
			STATE.updateStatus = null;
			STATE.updateStatusError = errText(err, '无法读取更新状态');
		} finally {
			STATE.updateStatusLoading = false;
			renderStage();
		}
	}

	/** 视图入口：按视图拉数据；已拉过且非强制刷新就直接复用。 */
	async function ensureViewData(view, force) {
		const v = String(view || '');
		if (!force && STATE.viewReady[v]) {
			if (v === 'downloads') syncDownloadPolling();
			return;
		}
		if (v === 'content') { await loadContent(); return; }
		if (v === 'downloads') {
			await Promise.all([loadVersions(), loadDownloads(), loadStorage()]);
			syncDownloadPolling();
			return;
		}
		if (v === 'settings') {
			await ensureTranslationConfig();
			await loadSources();
			await loadUpdateStatus();
			return;
		}
		if (v === 'playtime') { await loadStats(); return; }
		if (v === 'news') { await loadNews(false); return; }
		if (v === 'skins') { ensureSkinState(); queueSkin3d(); }
	}

	/** 视图切换唯一入口：侧栏、命令面板、面包屑与自动化都走这里。 */
	function goToView(viewId, opts) {
		const id = String(viewId || 'instance');
		const options = opts || {};
		if (id !== 'downloads') stopDownloadPolling();
		// 黄金路径第三步进行中离开工作台：停止本地轮询；回来时实例已存在，直接进正常工作台。
		if (id !== 'instance' && STATE.golden.step === 3 && STATE.golden.phase !== 'idle' && STATE.instances.length > 0) {
			STATE.golden.viewLeft = true;
			stopGoldenPolling();
		}
		STATE.activeView = id;
		primeViewLoading(id);
		renderSidebarNav();
		renderSidebarInstances();
		renderBreadcrumb();
		renderStage();
		if (options.inspect) STATE.paletteReturnFocus = document.activeElement;
		ensureViewData(id, !!options.force);
	}

	async function selectInstance(id, opts) {
		const options = opts || {};
		const changed = id !== STATE.selectedInstanceId;
		STATE.selectedInstanceId = id;
		if (!options.keepView) {
			STATE.activeView = 'instance';
		}
		if (changed) {
			// 页签数据是按实例取的：切换实例时清掉上一份，避免把 A 的截图/服务器串到 B。
			STATE.modUpdates = null;
			STATE.modsError = null;
			STATE.savesError = null;
			STATE.servers = [];
			STATE.serversError = null;
			STATE.packs = { shader: [], resource: [] };
			STATE.packsError = { shader: null, resource: null };
			STATE.screenshots = [];
			STATE.screenshotsDirectory = '';
			STATE.screenshotsError = null;
			STATE.shotPreview = null;
			STATE.isettingsDraft = null;
			STATE.isettingsErrors = {};
			STATE.isettingsAlert = '';
			STATE.listIndex = { servers: 0, packs: 0, screenshots: 0, saves: 0 };
		}
		const inst = currentInstance();
		await Promise.all([loadInstanceMods(inst), loadInstanceSaves(inst)]);

		// 若为 0 Mod 原版实例，自动落到「存档」页签，避免展示空表；读取失败不当作「0 Mod」。
		if (inst && !STATE.modsError && STATE.mods.length === 0 && STATE.activeTab === 'mods') {
			STATE.activeTab = 'saves';
		} else if (inst && STATE.mods.length > 0 && !options.keepTab) {
			STATE.activeTab = 'mods';
		}

		commitSelectionRender();
	}

	/* t40：实例选择/启动的唯一渲染提交点。所有数据 await 完成后才写首屏，
	 * renderStage 只在这里调用一次；账号/版本号也从 loadInitialState 移到这里，
	 * 避免 await 之间出现「空壳+账号」的中间布局帧。 */
	function commitSelectionRender() {
		renderSidebarNav();
		renderSidebarInstances();
		renderBreadcrumb();
		renderStage();
		const inst = currentInstance();
		if (inst) setTimeout(() => refreshPreflight(inst), 0);
	}

	/* ================= 侧栏渲染 ================= */

	function renderAccount() {
		const acc = STATE.accounts.find(a => a.selected) || STATE.accounts[0];
		const name = (acc && (acc.userName || acc.name)) || STATE.config.playerName || 'Player';
		const type = acc && acc.type;
		const modeText = type === 'microsoft' ? '正版账户' : (type === 'authlib' ? '外置登录' : '离线模式');
		const sessionLabel = acc && acc.session && acc.session.label ? ' · ' + acc.session.label : '';
		$('#v2AccountName').textContent = name;
		$('#v2AccountMode').textContent = modeText + sessionLabel;
		$('#v2AccountAvatar').textContent = name.slice(0, 1).toUpperCase();
	}

	function renderSidebarNav() {
		$$('[data-v2-nav]').forEach(btn => {
			const nav = btn.getAttribute('data-v2-nav');
			const active = STATE.activeView === nav;
			btn.classList.toggle('is-active', active);
			if (active) btn.setAttribute('aria-current', 'page');
			else btn.removeAttribute('aria-current');
		});
	}

	function filteredInstances() {
		const q = STATE.instSearch.trim().toLowerCase();
		return STATE.instances.filter(inst => {
			if (STATE.loaderFilter !== 'all' && loaderKey(inst.loader) !== STATE.loaderFilter) {
				return false;
			}
			if (!q) return true;
			const hay = `${inst.name || ''} ${inst.version || ''} ${inst.loader || ''}`.toLowerCase();
			return hay.includes(q);
		});
	}

	function renderSidebarInstances() {
		const list = filteredInstances();
		$('#v2InstCount').textContent = String(STATE.instances.length);
		const container = $('#v2InstList');
		if (!list.length) {
			container.innerHTML = STATE.instances.length
				? stateBlock({ compact: true, count: 0, emptyIcon: 'box', emptyTitle: '没有匹配的实例', emptyDesc: '调整搜索关键词或加载器筛选。' })
				: stateBlock({ compact: true, count: 0, emptyIcon: 'box', emptyTitle: '还没有游戏实例', emptyDesc: '按右侧向导完成首次启动。' });
			return;
		}
		container.innerHTML = list.map(inst => {
			const selected = STATE.activeView === 'instance' && inst.id === STATE.selectedInstanceId;
			const running = STATE.running && STATE.running.instanceId === inst.id;
			const lk = loaderKey(inst.loader);
			const loaderText = inst.loader || 'Vanilla';
			return `
				<button class="v2-inst-item${selected ? ' is-selected' : ''}" type="button" role="option"
					aria-selected="${selected ? 'true' : 'false'}" data-inst-id="${esc(inst.id)}">
					${coverHtml({ url: core.instanceCoverUrl(inst), initial: loaderMonogram(inst.loader), size: 26, slot: 'instance-sidebar', loader: lk, cls: 'v2-mono' })}
					<span class="v2-inst-info">
						<span class="v2-inst-name">${esc(inst.name)}</span>
						<span class="v2-inst-meta v2-mono">${esc(inst.version || '—')} · ${esc(loaderText)}</span>
					</span>
					${running ? '<span class="v2-inst-status-dot" title="运行中"></span>' : ''}
				</button>
			`;
		}).join('');
		bindCovers(container);
	}

	/** C-1：配置由更新版本创建（schemaVersion 高于当前启动器支持）时，界面只读保护。 */
	function isFutureSchema() {
		const current = Number(STATE.schemaVersion) || 0;
		const configVersion = Number(STATE.configSchemaVersion) || 0;
		return current > 0 && configVersion > current;
	}

	function renderBreadcrumb() {
		const crumb = $('#v2Crumb');
		const inst = currentInstance();
		const futureBadge = isFutureSchema() ? `<span class="v2-chip is-warn" id="v2SchemaFutureBadge" role="status">配置只读 · schemaVersion ${esc(String(STATE.configSchemaVersion))}</span>` : '';
		const offlineBadge = STATE.networkOnline === false ? '<span class="v2-chip is-warn" id="v2OfflineBadge" role="status">离线模式 · 本地可用</span>' : '';
		const badges = futureBadge + offlineBadge;
		if (STATE.activeView === 'instance') {
			crumb.innerHTML = `<span>实例</span><span>/</span><strong id="v2CrumbCurrent">${esc(inst ? inst.name : '未选择')}</strong>${badges}`;
			return;
		}
		const names = {
			settings: '全局设置',
			content: '发现资源',
			downloads: '版本下载',
			skins: '皮肤 3D',
			playtime: '游玩统计',
			news: '资讯',
		};
		crumb.innerHTML = `<span>工作区</span><span>/</span><strong id="v2CrumbCurrent">${esc(names[STATE.activeView] || STATE.activeView)}</strong>${badges}`;
	}

	/* ================= 主画布渲染 ================= */

	/* t23 懒建：视图容器只在首次访问时创建，之后切回复用（不重复插入、不重建外壳）。
	 * 任意时刻 #v2Stage 里最多只有当前视图的一个 [data-v2-view] 容器；
	 * 未访问视图在 registry 里没有记录，DOM 中也不存在（不是「建好再隐藏」）。 */
	function ensureViewElement(id) {
		const entry = viewRegistry.ensure(id, () => {
			const el = document.createElement('div');
			el.className = 'v2-view-host';
			el.setAttribute('data-v2-view', id);
			// 与 .v2-stage 的 flex 布局衔接；用内联样式避免给 CSS 预算加字节。
			el.style.cssText = 'flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden';
			return el;
		});
		return entry.el;
	}

	function showViewElement(id) {
		const stage = $('#v2Stage');
		const entry = viewRegistry.markMounted(id, ensureViewElement(id));
		const el = entry.el;
		// 移除所有其它已缓存的视图容器（不只 firstElementChild）：
		// 同一时刻 #v2Stage 只允许一个 [data-v2-view]，避免切视图后旧容器残留。
		for (const child of Array.from(stage.children)) {
			if (child !== el && child.hasAttribute('data-v2-view')) {
				viewRegistry.markHidden(child.getAttribute('data-v2-view'));
				child.remove();
			}
		}
		if (!el.parentNode) stage.appendChild(el);
		el.hidden = false;
		return el;
	}

	let lastRenderScope = { view: null, tab: null, instanceId: null, settingsGroup: null, newsDetail: null, loading: false };

	function renderStage() {
		const stage = showViewElement(STATE.activeView);
		const viewLoading = (STATE.activeView === 'news' && !!STATE.news.loading)
			|| (STATE.activeView === 'playtime' && !!STATE.statsLoading)
			|| (STATE.activeView === 'content' && !!STATE.content.loading)
			|| (STATE.activeView === 'downloads' && !!STATE.versionsLoading);
		const sameScope = lastRenderScope.view === STATE.activeView
			&& lastRenderScope.loading === viewLoading
			&& (STATE.activeView !== 'instance'
				|| (lastRenderScope.tab === STATE.activeTab && lastRenderScope.instanceId === STATE.selectedInstanceId))
			&& (STATE.activeView !== 'settings' || lastRenderScope.settingsGroup === STATE.settingsGroup)
			&& (STATE.activeView !== 'news' || lastRenderScope.newsDetail === (STATE.news && STATE.news.selectedId));
		const scrollSnap = sameScope ? core.captureScrollMap(stage) : null;
		stage.dataset.v2Motion = sameScope ? 'steady' : 'enter';
		// 列表 stagger 序号交给 CSS 的 calc()：进入态只给前 8 个可见项编号，避免长列表整体变慢。
		if (!sameScope) {
			const staggerItems = stage.querySelectorAll('.v2-metric,.v2-news-item,.v2-set-group,.v2-mod-row,.v2-content-row,.v2-version-row,.v2-world-row,.v2-server-row,.v2-pack-row,.v2-rank-row,.v2-session-row');
			staggerItems.forEach((el, i) => { el.style.animationDelay = (Math.min(i, 7) * 30) + 'ms'; });
		}

		if (STATE.activeView === 'instance') {
			renderInstanceWorkspace(stage);
		} else if (STATE.activeView === 'settings') {
			renderSettingsView(stage);
		} else {
			renderView(STATE.activeView, stage);
		}

		lastRenderScope = {
			view: STATE.activeView,
			tab: STATE.activeTab,
			instanceId: STATE.selectedInstanceId,
			settingsGroup: STATE.settingsGroup,
			newsDetail: STATE.news ? STATE.news.selectedId : null,
			loading: viewLoading,
		};
		if (scrollSnap) core.restoreScrollMap(stage, scrollSnap);
		bindCovers(stage);
	}

	/** 六个 Phase 2 视图的分发：每个视图都有独立渲染函数与稳定选择器。 */
	function renderView(view, stage) {
		if (view === 'content') { renderContentView(stage); return; }
		if (view === 'downloads') { renderDownloadsView(stage); return; }
		if (view === 'skins') { renderSkinsView(stage); return; }
		if (view === 'playtime') { renderPlaytimeView(stage); return; }
		if (view === 'news') { renderNewsView(stage); return; }
		stage.innerHTML = `
			<div class="v2-state is-empty" role="status">
				<span class="v2-state-icon" aria-hidden="true">${icoLg('box')}</span>
				<h2 class="v2-state-title">这个视图还没有实现</h2>
				<p class="v2-state-desc">当前地址指向了未知视图（${esc(String(view))}），请从左侧导航或命令面板重新选择。</p>
			</div>`;
	}

	/** 「上次游玩」文本：只有真值才给时间；缺失显示「未取到」，不用「当前选中实例」冒充。 */
	function lastPlayedText(ts) {
		const n = Number(ts);
		if (!Number.isFinite(n) || n <= 0) return '未取到';
		const diff = Math.max(0, Date.now() - n);
		if (diff < 60 * 1000) return '刚刚';
		if (diff < 60 * 60 * 1000) return Math.floor(diff / 60000) + ' 分钟前';
		if (diff < 24 * 60 * 60 * 1000) return Math.floor(diff / 3600000) + ' 小时前';
		const d = new Date(n);
		const mm = String(d.getMonth() + 1).padStart(2, '0');
		const dd = String(d.getDate()).padStart(2, '0');
		return mm + '-' + dd + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
	}

	/** 当前实例的历史快照（stats.sessions 与会话记录同源）。 */
	function currentHistory(inst) {
		const target = inst || currentInstance();
		if (!target) return null;
		return core.instanceHistory(target, (STATE.stats && STATE.stats.sessions) || [], Date.now());
	}

	/** 空闲态 dock 用的历史：没有历史就不显示（不拿选中实例伪装）。 */
	function idleHistoryOf() {
		const inst = currentInstance();
		if (!inst) return null;
		const hist = currentHistory(inst);
		return hist && hist.hasHistory ? Object.assign({ name: inst.name }, hist) : null;
	}

	/** 实例页「最近动态」：真实历史会话；从未启动过 → 空态，不出现伪记录。
	 *  只复用既有样式类（.v2-spec-line / .v2-cell-muted / .v2-chip / .v2-spec-sep），不动 CSS。
	 */
	function instHistoryHtml(inst) {
		const hist = currentHistory(inst);
		if (!hist) return '';
		const metrics = `
			<div class="v2-spec-line" data-v2-recent="history" ${hist.hasHistory ? '' : 'data-v2-recent-empty="true"'}>
				<span class="v2-cell-muted">累计游玩 <span class="v2-mono v2-num" data-recent-total>${esc(core.formatPlaytime(hist.totalSeconds))}</span></span>
				<span class="v2-spec-sep">·</span>
				<span class="v2-cell-muted">上次游玩 <span class="v2-mono v2-num" data-recent-last>${esc(lastPlayedText(hist.lastPlayedTs))}</span></span>
				<span class="v2-spec-sep">·</span>
				<span class="v2-cell-muted">本周 <span class="v2-mono v2-num" data-recent-week>${esc(core.formatPlaytime(hist.weekSeconds))}</span></span>
			</div>`;
		const recent = hist.hasHistory
			? `<div class="v2-spec-line" data-recent-sessions>
				${hist.recent.map(x => `<span class="v2-chip" data-recent-session>
					<span class="v2-mono">${esc(lastPlayedText(Date.parse(x.startedAt)))}</span>
					<span class="v2-cell-muted">${esc(core.formatPlaytime(x.seconds))}</span>
				</span>`).join('')}
				<span class="v2-cell-muted">共 <span class="v2-num" data-recent-count>${hist.sessionCount}</span> 次会话</span>
			</div>`
			: '<div class="v2-spec-line v2-cell-muted" data-recent-empty>还没有游玩记录：启动并游玩一次后，这里会显示真实的历史会话。</div>';
		return `${metrics}${recent}`;
	}


	let statsPrimed = false;

	/** t59：首屏把统计会话也拉一次（本周游玩/最近动态来自 sessions，不能等退出后才变准）。 */
	function ensureStatsPrimed() {
		if (statsPrimed || STATE.stats || STATE.statsLoading) return;
		statsPrimed = true;
		if (!window.SG || !window.SG.api || typeof window.SG.api.getStats !== 'function') return;
		window.SG.api.getStats()
			.then(stats => { STATE.stats = stats; syncStatusDock(); renderStage(); })
			.catch(() => { /* 统计取不到就保持实例字段口径，不编造 */ });
	}

	/* ================= R1 / W1-2：零实例首次启动黄金路径 =================
	 * 空白数据根时把「添加账号（可稍后）→ 安装最新正式版（可换版本/加载器）→
	 * 进入实例并启动」做成三步引导；只调用既有真实 API，不新增遥测、不改后端。
	 * ==================================================================== */

	function goldenShowsWizard() {
		const g = STATE.golden;
		if (g.completed) return false;
		if (!STATE.instances.length) return true;
		return g.step === 3 && g.phase !== 'idle' && !g.viewLeft;
	}

	function stopGoldenPolling() {
		if (goldenPollTimer) {
			clearTimeout(goldenPollTimer);
			goldenPollTimer = null;
		}
		goldenPollSeq++;
	}

	function goldenEnsureOfflineName() {
		const g = STATE.golden;
		if (!g.offlineName) {
			g.offlineName = String(STATE.config.playerName || 'Player').slice(0, 32) || 'Player';
		}
	}

	function goldenSetStep(step) {
		const g = STATE.golden;
		const next = Math.max(1, Math.min(3, Number(step) || 1));
		if (next >= 3) return;
		g.step = next;
		g.error = '';
		g.accountsMsg = '';
		g.accountsMsgError = false;
		g.retryAction = '';
		if (next === 2) {
			g.versionsError = '';
			if (!g.versionsLoaded && !g.versionsLoading) void goldenLoadVersions();
			else renderStage();
			return;
		}
		renderStage();
	}

	async function goldenLoadVersions(force) {
		const g = STATE.golden;
		if (g.versionsLoading) return;
		if (g.versionsLoaded && !force) return;
		g.versionsLoading = true;
		g.versionsError = '';
		renderStage();
		try {
			if (!window.SG.api || typeof window.SG.api.getRemoteVersions !== 'function') {
				throw new Error('当前构建未提供版本列表接口');
			}
			// throwOnRemoteError：上游清单失败时保留错误事实，停在第 2 步给「重新读取」；
			// getRemoteVersions 在无远端时只回本地版本（localVersions 挂在 error 上），这里不使用它冒充在线清单。
			const list = await window.SG.api.getRemoteVersions({ preferRemote: true, throwOnRemoteError: true });
			g.versions = core.goldenReleaseList(list);
			g.versionsLoaded = true;
			if (!g.version || !g.versions.some(v => v.id === g.version)) g.version = core.goldenDefaultVersion(g.versions);
			if (!g.versions.length) g.versionsError = '没有可安装的正式版版本。';
		} catch (err) {
			g.versionsLoaded = false;
			g.versions = [];
			g.versionsError = errText(err, '无法读取版本列表');
		} finally {
			g.versionsLoading = false;
			renderStage();
		}
	}

	async function goldenAddOfflineAccount() {
		const g = STATE.golden;
		if (g.addBusy) return;
		const input = $('#v2GoldenOfflineName');
		const name = String((input && input.value) || g.offlineName || '').trim();
		g.offlineName = name.slice(0, 32);
		if (!name) {
			g.accountsMsg = '请先填写离线用户名。';
			g.accountsMsgError = true;
			renderStage();
			return;
		}
		g.addBusy = true;
		g.accountsMsg = '';
		g.accountsMsgError = false;
		renderStage();
		try {
			if (!window.SG.api || typeof window.SG.api.addOfflineAccount !== 'function') {
				throw new Error('当前构建未提供离线账号接口');
			}
			await window.SG.api.addOfflineAccount(name);
			const data = await window.SG.api.getAccounts();
			STATE.accounts = Array.isArray(data && data.accounts) ? data.accounts : STATE.accounts;
			const selected = STATE.accounts.find(a => a.selected) || STATE.accounts.find(a => a.userName === name) || null;
			if (selected) STATE.selectedAccountId = selected.id;
			renderAccount();
			g.addBusy = false;
			g.accountsMsg = '已添加离线账号「' + name + '」，继续选择版本。';
			g.accountsMsgError = false;
			g.step = 2;
			g.error = '';
			if (!g.versionsLoaded && !g.versionsLoading) void goldenLoadVersions();
			else renderStage();
		} catch (err) {
			g.addBusy = false;
			g.accountsMsg = '添加离线账号失败：' + errText(err, '请稍后重试');
			g.accountsMsgError = true;
			renderStage();
		}
	}

	function goldenOpenAccountSettings() {
		STATE.settingsGroup = 'account';
		STATE.settingsAlert = '';
		STATE.settingsSaved = '';
		goToView('settings');
	}

	async function goldenRefreshInstance() {
		const g = STATE.golden;
		if (!g.instanceId) return;
		try {
			const list = await window.SG.api.getInstances();
			STATE.instances = Array.isArray(list) ? list : STATE.instances;
			const actual = STATE.instances.find(i => i.id === g.instanceId);
			if (actual && actual.name) g.instanceName = actual.name;
			renderSidebarInstances();
		} catch (_) { /* 列表刷新失败不改变已经确认的安装结果 */ }
	}

	async function goldenStartInstall() {
		const g = STATE.golden;
		if (g.busy) return;
		if (g.versionsLoading) {
			g.error = '版本列表还在读取，请稍候。';
			renderStage();
			return;
		}
		const version = String(g.version || '').trim();
		if (!version) {
			g.error = '请先选择一个游戏版本。';
			renderStage();
			return;
		}
		g.busy = true;
		g.error = '';
		g.retryAction = '';
		g.step = 3;
		g.viewLeft = false;
		g.completed = false;
		g.instanceId = '';
		g.instanceName = '';
		g.versionPicked = version;
		g.loaderPicked = g.loader || 'Vanilla';
		g.taskId = '';
		g.phase = 'creating';
		g.progress = 0;
		g.phaseText = '正在创建实例…';
		g.pollErrors = 0;
		renderStage();
		try {
			if (!window.SG.api || typeof window.SG.api.createInstance !== 'function' || typeof window.SG.api.downloadVersion !== 'function') {
				throw new Error('当前构建未提供创建实例或下载接口');
			}
			const name = core.goldenInstanceName(version);
			const created = await window.SG.api.createInstance({ name, version });
			if (!created || !created.id) throw new Error('后端未返回新实例');
			g.instanceId = created.id;
			const list = await window.SG.api.getInstances();
			STATE.instances = Array.isArray(list) ? list : STATE.instances;
			STATE.selectedInstanceId = created.id;
			renderSidebarInstances();
			renderBreadcrumb();
			const actual = STATE.instances.find(i => i.id === created.id) || created;
			g.instanceName = actual.name || name;
			g.phase = 'downloading';
			g.phaseText = '正在提交下载任务…';
			renderStage();
			const task = await window.SG.api.downloadVersion(version, created.id);
			if (!task || !task.id) throw new Error('后端未返回下载任务');
			g.taskId = task.id;
			g.phase = 'downloading';
			g.phaseText = core.goldenTaskSummary(task);
			renderStage();
			goldenPollOnce();
		} catch (err) {
			g.busy = false;
			g.phase = 'error';
			g.error = '安装未能开始：' + errText(err, '请稍后重试');
			g.retryAction = g.instanceId ? 'download' : 'create';
			g.phaseText = '';
			renderStage();
		}
	}

	function goldenFailPoll(message) {
		const g = STATE.golden;
		g.busy = false;
		g.phase = 'error';
		g.error = '安装进度读取失败：' + message + '。安装可能仍在后台进行，可重试读取，或到「版本下载」页查看任务队列。';
		g.retryAction = 'poll';
		renderStage();
	}

	async function goldenInstallLoader() {
		const g = STATE.golden;
		if (!g.instanceId || !g.loaderPicked || g.loaderPicked === 'Vanilla') {
			g.phase = 'installed';
			g.busy = false;
			g.progress = 100;
			g.phaseText = '安装完成：Minecraft ' + g.versionPicked + '（原版）。可以启动游戏了。';
			renderStage();
			return;
		}
		g.phase = 'loader';
		g.error = '';
		g.retryAction = '';
		g.phaseText = 'Minecraft 下载完成，正在安装加载器 ' + g.loaderPicked + '…';
		renderStage();
		try {
			if (typeof window.SG.api.installLoader !== 'function') throw new Error('当前构建未提供加载器安装接口');
			const res = await window.SG.api.installLoader(g.instanceId, g.loaderPicked, '');
			if (res && res.ok === false) throw new Error(res.message || '加载器安装失败');
			await goldenRefreshInstance();
			g.phase = 'installed';
			g.busy = false;
			g.progress = 100;
			g.phaseText = '安装完成：Minecraft ' + g.versionPicked + ' · ' + core.goldenLoaderLabel(g.loaderPicked) + '。可以启动游戏了。';
			renderStage();
		} catch (err) {
			g.busy = false;
			g.phase = 'error';
			g.error = '加载器安装失败：' + errText(err, '请稍后重试');
			g.retryAction = 'loader';
			g.phaseText = 'Minecraft 已下载完成，但加载器尚未安装成功。';
			renderStage();
		}
	}

	async function goldenPollOnce() {
		const g = STATE.golden;
		goldenPollTimer = null;
		const seq = ++goldenPollSeq;
		if (STATE.golden !== g || g.step !== 3 || !g.taskId) return;
		if (STATE.activeView !== 'instance') return;
		try {
			const tasks = await window.SG.api.getDownloads();
			if (seq !== goldenPollSeq || STATE.golden !== g || g.step !== 3 || !g.taskId) return;
			const task = (Array.isArray(tasks) ? tasks : []).find(t => t.id === g.taskId) || null;
			if (!task) {
				g.pollErrors = (g.pollErrors || 0) + 1;
				if (g.pollErrors >= 12) { goldenFailPoll('下载任务在队列中丢失'); return; }
				g.phaseText = '等待下载队列返回任务状态…';
				renderStage();
				goldenPollTimer = setTimeout(goldenPollOnce, 700);
				return;
			}
			g.pollErrors = 0;
			const phase = core.goldenTaskPhase(task);
			g.progress = core.goldenTaskPercent(task);
			g.phaseText = core.goldenTaskSummary(task);
			if (phase === 'done') {
				g.progress = 100;
				g.phaseText = '下载完成，正在收尾…';
				renderStage();
				await goldenInstallLoader();
				return;
			}
			if (phase === 'failed') {
				g.busy = false;
				g.phase = 'error';
				g.error = '安装失败：' + String(task.message || '下载任务失败') + '。可以重试，或进入实例工作台查看任务队列。';
				g.retryAction = 'download';
				g.phaseText = '';
				renderStage();
				return;
			}
			if (phase === 'paused') {
				g.phase = 'paused';
				g.phaseText = core.goldenTaskSummary(task) + '。请点击重试重新提交下载，或到「版本下载」页继续。';
				renderStage();
				return;
			}
			g.phase = 'downloading';
			renderStage();
			goldenPollTimer = setTimeout(goldenPollOnce, 520);
		} catch (err) {
			if (seq !== goldenPollSeq || STATE.golden !== g) return;
			g.pollErrors = (g.pollErrors || 0) + 1;
			if (g.pollErrors >= 6) { goldenFailPoll(errText(err, '无法读取下载任务')); return; }
			g.phaseText = '状态读取失败，正在重试（' + g.pollErrors + '/6）：' + errText(err, '本地服务无响应');
			renderStage();
			goldenPollTimer = setTimeout(goldenPollOnce, 900);
		}
	}

	async function goldenRetryDownload() {
		const g = STATE.golden;
		if (!g.instanceId) {
			g.busy = false;
			g.step = 2;
			g.phase = 'idle';
			g.error = '';
			g.phaseText = '';
			g.retryAction = '';
			renderStage();
			if (!g.versionsLoaded && !g.versionsLoading) void goldenLoadVersions();
			return;
		}
		g.busy = true;
		g.error = '';
		g.retryAction = '';
		g.phase = 'downloading';
		g.taskId = '';
		g.progress = 0;
		g.pollErrors = 0;
		g.phaseText = '正在重新提交下载任务…';
		renderStage();
		try {
			const task = await window.SG.api.downloadVersion(g.versionPicked, g.instanceId);
			if (!task || !task.id) throw new Error('后端未返回下载任务');
			g.taskId = task.id;
			g.phaseText = core.goldenTaskSummary(task);
			renderStage();
			goldenPollOnce();
		} catch (err) {
			g.busy = false;
			g.phase = 'error';
			g.error = '重新提交下载失败：' + errText(err, '请稍后重试');
			g.retryAction = 'download';
			renderStage();
		}
	}

	function goldenRetry() {
		const g = STATE.golden;
		const action = g.retryAction;
		g.error = '';
		g.retryAction = '';
		if (action === 'versions') { g.versionsLoaded = false; void goldenLoadVersions(true); return; }
		if (action === 'loader') { void goldenInstallLoader(); return; }
		if (action === 'poll') { g.busy = true; g.phase = 'downloading'; g.pollErrors = 0; renderStage(); goldenPollOnce(); return; }
		if (action === 'download') { void goldenRetryDownload(); return; }
		if (action === 'create') { g.busy = false; g.step = 2; g.phase = 'idle'; g.phaseText = ''; renderStage(); return; }
		renderStage();
	}

	function goldenEnterWorkspace() {
		const g = STATE.golden;
		if (!g.instanceId) return;
		stopGoldenPolling();
		g.completed = true;
		g.viewLeft = false;
		selectInstance(g.instanceId, { keepView: false });
	}

	async function goldenLaunch() {
		const g = STATE.golden;
		if (!g.instanceId || g.launching) return;
		g.launching = true;
		g.error = '';
		g.retryAction = '';
		renderStage();
		try {
			if (!window.SG.api || typeof window.SG.api.launchInstance !== 'function') {
				throw new Error('当前构建未提供启动接口');
			}
			// 先做只读预检：失败留在第 3 步并显示原因，不离开引导。
			let pre = null;
			try {
				pre = await sgJson('/api/instances/' + encodeURIComponent(g.instanceId) + '/prelaunch-check');
			} catch (_) { /* 预检接口不可用时交给后端启动守卫再次拦截 */ }
			if (pre && pre.ok === false) {
				throw new Error((pre.errors && pre.errors[0]) || '启动前检查未通过，请先修复游戏文件或 Java');
			}
		} catch (err) {
			g.launching = false;
			g.error = '启动失败：' + errText(err, '请检查启动前配置') + '。可以按提示处理后重试，或进入实例工作台查看日志与诊断。';
			renderStage();
			return;
		}
		g.launching = false;
		stopGoldenPolling();
		g.completed = true;
		g.viewLeft = false;
		// 交给正常实例工作台与既有启动逻辑（含运行态、状态坞、退出轮询）。
		await selectInstance(g.instanceId, { keepView: false });
		await toggleLaunch();
	}

	function renderGoldenStepAccount() {
		const g = STATE.golden;
		const accounts = Array.isArray(STATE.accounts) ? STATE.accounts : [];
		const current = accounts.find(a => a.selected) || accounts[0] || null;
		const typeLabel = a => a.type === 'microsoft' ? '正版账户' : (a.type === 'authlib' ? '外置登录' : '离线模式');
		const currentHtml = current
			? `<p class="v2-field-hint"><span class="v2-chip is-ok">当前账号</span>　<strong>${esc(current.userName || current.name || 'Player')}</strong>（${esc(typeLabel(current))}）</p>`
			: '<p class="v2-field-hint">还没有账号：可以先填一个离线用户名，或稍后到「全局设置 → 账号」添加微软 / 外置账号。</p>';
		return `
			<h2 class="v2-update-panel-title">第 1 步 · 确认账号</h2>
			${currentHtml}
			<p class="v2-field-hint">启动游戏需要一个账号。离线账号只需要一个名字，适合本地单人游戏；连接正版服务器请使用微软登录或外置登录。</p>
			<div class="v2-field-row">
				<label class="v2-sr-only" for="v2GoldenOfflineName">离线用户名</label>
				<input class="v2-input" id="v2GoldenOfflineName" type="text" maxlength="32" autocomplete="off" value="${esc(g.offlineName)}" placeholder="离线用户名">
				<button class="v2-btn v2-btn-secondary" id="v2GoldenAddOffline" type="button" ${g.addBusy ? 'disabled' : ''}>${g.addBusy ? '正在添加…' : '添加离线账号'}</button>
			</div>
			${g.accountsMsg ? `<p class="v2-field-${g.accountsMsgError ? 'error' : 'hint'}" role="${g.accountsMsgError ? 'alert' : 'status'}">${esc(g.accountsMsg)}</p>` : ''}
			<div class="v2-golden-actions">
				<button class="v2-btn v2-btn-primary" id="v2GoldenContinueAccount" type="button">${current ? '继续使用当前账号' : '稍后添加账号，先选版本'}</button>
				<button class="v2-btn v2-btn-ghost" id="v2GoldenOpenAccountSettings" type="button">打开账号设置（微软 / 外置）</button>
			</div>`;
	}

	function renderGoldenStepVersion() {
		const g = STATE.golden;
		const busy = g.versionsLoading;
		let listHtml = '';
		if (g.versionsError && !g.versions.length) {
			listHtml = `
				<p class="v2-field-error" id="v2GoldenVersionsError" role="alert">无法读取版本列表：${esc(g.versionsError)}</p>
				<div class="v2-golden-actions">
					<button class="v2-btn v2-btn-secondary" id="v2GoldenRetryVersions" type="button">重新读取版本列表</button>
				</div>`;
		} else if (!g.versions.length) {
			listHtml = '<p class="v2-field-hint" id="v2GoldenVersionsLoading" role="status">正在读取版本列表…</p>';
		} else {
			const opts = g.versions.map(v => `<option value="${esc(v.id)}"${v.id === g.version ? ' selected' : ''}>${esc(v.id)}${v.releaseTime ? ' · ' + esc(v.releaseTime) : ''}${v.installed ? ' · 已安装' : ''}</option>`).join('');
			const loaderOpts = core.GOLDEN_LOADERS.map(l => `<option value="${esc(l.value)}"${l.value === g.loader ? ' selected' : ''}>${esc(l.label)}</option>`).join('');
			listHtml = `
				<div class="v2-golden-fields">
					<div class="v2-filter-field is-stacked">
						<label class="v2-filter-label" for="v2GoldenVersion">游戏版本（默认最新正式版）</label>
						<select class="v2-select v2-select-sm" id="v2GoldenVersion" ${busy ? 'disabled' : ''}>${opts}</select>
					</div>
					<div class="v2-filter-field is-stacked">
						<label class="v2-filter-label" for="v2GoldenLoader">加载器</label>
						<select class="v2-select v2-select-sm" id="v2GoldenLoader" ${busy ? 'disabled' : ''}>${loaderOpts}</select>
					</div>
				</div>`;
		}
		return `
			<h2 class="v2-update-panel-title">第 2 步 · 选择游戏版本</h2>
			<p class="v2-field-hint">默认已选最新正式版，可以换成其他正式版；需要模组时再选加载器（如 Fabric），原版客户端保持「原版（Vanilla）」即可。</p>
			${listHtml}
			${g.error ? `<p class="v2-field-error" role="alert">${esc(g.error)}</p>` : ''}
			<div class="v2-golden-actions">
				<button class="v2-btn v2-btn-primary" id="v2GoldenStartInstall" type="button" ${(busy || !g.version || g.busy) ? 'disabled' : ''}>创建实例并安装</button>
				<button class="v2-btn v2-btn-ghost" id="v2GoldenBackAccount" type="button">上一步：账号</button>
			</div>`;
	}

	function renderGoldenStepInstall() {
		const g = STATE.golden;
		const pct = Math.min(100, Math.max(0, Number(g.progress) || 0));
		const failed = g.phase === 'error';
		const installed = g.phase === 'installed';
		const paused = g.phase === 'paused';
		const loaderNote = g.loaderPicked && g.loaderPicked !== 'Vanilla' ? ' + ' + core.goldenLoaderLabel(g.loaderPicked) : '（原版）';
		let actions = '';
		if (installed) {
			actions = `
				<button class="v2-btn v2-btn-primary" id="v2GoldenLaunch" type="button" ${g.launching ? 'disabled' : ''}>${g.launching ? '正在启动…' : '启动游戏'}</button>
				<button class="v2-btn v2-btn-ghost" id="v2GoldenEnterWorkspace" type="button">进入实例工作台</button>`;
		} else if (failed) {
			const retryLabel = g.retryAction === 'loader' ? '重试安装加载器' : (g.retryAction === 'poll' ? '重试读取进度' : (g.retryAction === 'create' ? '返回上一步重试' : '重试安装'));
			actions = `
				<button class="v2-btn v2-btn-primary" id="v2GoldenRetry" type="button">${esc(retryLabel)}</button>
				<button class="v2-btn v2-btn-secondary" id="v2GoldenEnterWorkspace" type="button">前往实例工作台</button>`;
		} else if (paused) {
			actions = `
				<button class="v2-btn v2-btn-primary" id="v2GoldenRetry" type="button">重新提交下载</button>
				<button class="v2-btn v2-btn-secondary" id="v2GoldenEnterWorkspace" type="button">前往实例工作台</button>`;
		}
		return `
			<h2 class="v2-update-panel-title">第 3 步 · 安装并启动</h2>
			<p class="v2-field-hint">目标：<strong>${esc(g.instanceName || '我的世界')}</strong> · Minecraft ${esc(g.versionPicked || g.version)}${esc(loaderNote)}</p>
			<div class="v2-golden-progress">
				<div class="v2-progress" id="v2GoldenProgress" role="progressbar" aria-label="安装进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span class="v2-progress-fill" id="v2GoldenProgressBar" style="width:${pct}%"></span></div>
				<p class="v2-field-hint" id="v2GoldenPhaseText" role="status">${esc(g.phaseText || '正在准备…')}</p>
			</div>
			${failed ? `<p class="v2-field-error" id="v2GoldenError" role="alert">${esc(g.error)}</p>` : ''}
			${actions ? `<div class="v2-golden-actions">${actions}</div>` : ''}
			<p class="v2-field-hint">安装期间可以离开本页，下载不会中断，任务也会出现在「版本下载」的任务队列。加载器会在 Minecraft 下载完成后再安装。</p>`;
	}

	function renderGoldenPath(stage) {
		const g = STATE.golden;
		goldenEnsureOfflineName();
		const stepsHtml = core.GOLDEN_STEPS.map(s => {
			const cls = g.step === s.id ? ' is-active' : (g.step > s.id ? ' is-done' : '');
			return `<li class="v2-golden-step${cls}" data-golden-step="${s.id}"${g.step === s.id ? ' aria-current="step"' : ''}><span class="v2-golden-num v2-mono" aria-hidden="true">${g.step > s.id ? '✓' : s.id}</span><span>${esc(s.label)}</span></li>`;
		}).join('');
		const body = g.step === 1 ? renderGoldenStepAccount() : (g.step === 2 ? renderGoldenStepVersion() : renderGoldenStepInstall());
		stage.innerHTML = `
			<section class="v2-golden" id="v2GoldenPath" aria-label="首次启动引导">
				<span class="v2-chip is-accent">首次启动</span>
				<h1 class="v2-settings-h1">准备好你的第一个 Minecraft 实例</h1>
				<p class="v2-settings-sub">三步完成：确认账号 → 选择游戏版本 → 安装并启动。每一步都可以退回；不会改动你已有的文件或设置。</p>
				<ol class="v2-golden-steps" aria-label="首次启动步骤">${stepsHtml}</ol>
				<div class="v2-golden-card" id="v2GoldenCard">${body}</div>
			</section>`;
	}

	function renderInstanceWorkspace(stage) {
		const inst = currentInstance();
		if (goldenShowsWizard()) {
			renderGoldenPath(stage);
			return;
		}
		if (!inst) {
			stage.innerHTML = stateBlock({
				count: 0,
				emptyIcon: 'box',
				emptyTitle: '还没有游戏实例',
				emptyDesc: '点右上角「+」新建一个 Minecraft 实例；也可以接管本机已有的 .minecraft 目录开始使用。',
			});
			return;
		}

		const lk = loaderKey(inst.loader);
		const isRunning = STATE.running && STATE.running.instanceId === inst.id;
		const preflight = STATE.preflight && STATE.preflight.instanceId === inst.id ? STATE.preflight : null;
		const launchBlocked = !!(preflight && !preflight.ok);
		const javaInfo = (preflight && preflight.java) || null;
		const javaPath = (javaInfo && javaInfo.path) || inst.javaPath || '';
		const selectedJava = STATE.java.find(j => j.path && javaPath && j.path === javaPath)
			|| (STATE.java[0] && !javaPath ? STATE.java[0] : null);
		const javaMajor = (javaInfo && javaInfo.actualMajor) || (selectedJava && selectedJava.versionMajor) || 0;
		const firstPreflightError = preflight && preflight.errors && preflight.errors.length ? preflight.errors[0] : '';
		ensureStatsPrimed();
		const history = currentHistory(inst);
		const repair = STATE.assetRepair && STATE.assetRepair.instanceId === inst.id ? STATE.assetRepair : null;
		const repairText = repair && repair.running
			? `修复中 ${repair.completed || 0}/${repair.total || 0}${repair.failed ? ' · 失败 ' + repair.failed : ''}`
			: '修复游戏文件';
		const memText = inst.useAutoMemory
			? '自动内存'
			: core.memoryGbText(Number(inst.maxMemoryMb) || Number(STATE.config.maxMemoryMb) || 4096);
		const enabledMods = STATE.mods.filter(m => m.enabled).length;
		const tabs = [
			{ id: 'mods', label: '模组', count: STATE.mods.length },
			{ id: 'saves', label: '存档', count: STATE.saves.length },
			{ id: 'servers', label: '服务器', count: STATE.servers.length || null },
			{ id: 'packs', label: '光影与资源包', count: (STATE.packs.shader.length + STATE.packs.resource.length) || null },
			{ id: 'screenshots', label: '截图', count: STATE.screenshots.length || null },
			{ id: 'logs', label: '日志与诊断', count: null },
			{ id: 'isettings', label: '实例设置', count: null },
		];

		const headerHtml = `
				<div class="v2-inst-head-left">
					${coverHtml({ url: core.instanceCoverUrl(inst), initial: loaderMonogram(inst.loader), size: 42, slot: 'instance-header', loader: lk, cls: 'v2-mono v2-inst-emblem' })}
					<div class="v2-inst-title-block">
						<div class="v2-inst-title-row">
							<h1 class="v2-inst-title" id="v2InstTitle">${esc(inst.name)}</h1>
							<span class="v2-chip">${esc(inst.loader || 'Vanilla')}</span>
						</div>
						<div class="v2-spec-line">
							<span>MC <span class="v2-mono v2-num">${esc(inst.version || '—')}</span></span>
							<span class="v2-spec-sep">·</span>
							<span title="${esc(javaPath)}">Java <span class="v2-mono v2-num">${javaMajor || '—'}</span></span>
							<span class="v2-spec-sep">·</span>
							<span class="v2-mono v2-num">${esc(memText)}</span>
							<span class="v2-spec-sep">·</span>
							<span class="v2-spec-status" data-recent-status="${isRunning ? 'running' : (launchBlocked ? 'blocked' : (history.hasHistory ? 'idle-history' : 'ready'))}"><span class="v2-spec-status-dot"></span>${isRunning ? '运行中'
								: (launchBlocked ? '预检未通过'
									: (history.hasHistory ? '已退出 · 上次 ' + esc(lastPlayedText(history.lastPlayedTs)) : '预检就绪'))}</span>
						</div>
						${firstPreflightError ? `<p class="v2-field-error v2-preflight-note" role="alert">${esc(firstPreflightError)}</p>` : ''}
						${instHistoryHtml(inst)}
					</div>
				</div>
				<div class="v2-inst-head-right">
					<button class="v2-btn v2-btn-secondary" id="v2BtnOpenDir" type="button">
						${ico('folder', true)}目录
					</button>
					<button class="v2-btn v2-btn-secondary" id="v2BtnQuickLogs" type="button">
						${ico('file-text', true)}日志
					</button>
					<button class="v2-btn v2-btn-secondary" id="v2BtnRepairAssets" type="button" ${repair && repair.running ? 'disabled' : ''} title="${esc(firstPreflightError || '按资源索引补齐缺失文件')}">
						${ico('download', true)}${esc(repairText)}
					</button>
					<button class="v2-icon-btn is-bordered" id="v2BtnInstMore" type="button" aria-label="更多实例操作" aria-haspopup="menu">
						${ico('ellipsis', false)}
					</button>
					<div class="v2-split-cta">
						<button class="v2-btn ${isRunning ? 'v2-btn-danger-solid' : 'v2-btn-primary'} v2-split-main" id="v2BtnLaunch" type="button" ${launchBlocked ? 'disabled' : ''} title="${esc(firstPreflightError)}">
							${ico(isRunning ? 'square' : 'play', true)}
							<span>${isRunning ? '结束游戏' : '启动游戏'}</span>
						</button>
						<button class="v2-btn ${isRunning ? 'v2-btn-danger-solid' : 'v2-btn-primary'} v2-split-caret" id="v2BtnLaunchMenu" type="button" aria-label="启动选项" aria-haspopup="menu">
							${ico('chevron-right', true)}
						</button>
					</div>
				</div>`;

		const tabsHtml = tabs.map(t => `
					<button class="v2-tab" type="button" role="tab" data-v2-tab="${t.id}"
						aria-selected="${STATE.activeTab === t.id ? 'true' : 'false'}">
						<span>${t.label}</span>
						${t.count != null ? `<span class="v2-tab-count v2-mono v2-num">${t.count}</span>` : ''}
					</button>
				`).join('');

		const actionbarHtml = `
				<div class="v2-actionbar-hints">
					<span><kbd class="v2-kbd">Ctrl K</kbd> 命令面板</span>
					<span><kbd class="v2-kbd">↑↓</kbd> 选择行</span>
					<span><kbd class="v2-kbd">Space</kbd> 启停模组</span>
				</div>
				<span><span class="v2-mono v2-num">${enabledMods}/${STATE.mods.length}</span> 模组已启用</span>`;

		/* 外壳只建一次；切回工作台时只刷新动态头部/页签条/底栏，页签面板按需懒建并复用。 */
		if (!stage.querySelector('#v2SplitArea')) {
			stage.innerHTML = `
			<section class="v2-inst-header" id="v2InstHeader" aria-label="实例操作栏"></section>
			<div class="v2-tabs" id="v2TabsBar" role="tablist" aria-label="实例工作区页签"></div>
			<div class="v2-split" id="v2SplitArea"></div>
			<footer class="v2-actionbar" id="v2Actionbar"></footer>`;
		}
		$('#v2InstHeader').innerHTML = headerHtml;
		$('#v2TabsBar').innerHTML = tabsHtml;
		$('#v2Actionbar').innerHTML = actionbarHtml;
		renderTabPanel($('#v2SplitArea'), inst);
	}

	/* 页签面板懒建：首次访问某页签才创建 [data-v2-tab-panel]，切回复用同一节点并只重绘其内容。
	 * 非当前页签从 DOM 脱离（缓存节点）而不是 hidden 留在文档里 —— 否则全局选择器
	 * （.v2-toolbar-left/.v2-search 等）会先命中隐藏面板，回归真实交互。 */
	function renderTabPanel(split, inst) {
		if (!split) return;
		const tab = STATE.activeTab;
		const entry = tabRegistry.ensure(tab, () => {
			const el = document.createElement('div');
			el.className = 'v2-tabpanel';
			el.setAttribute('data-v2-tab-panel', tab);
			return el;
		});
		const panel = entry.el;
		for (const other of split.querySelectorAll('[data-v2-tab-panel]')) {
			if (other !== panel) {
				tabRegistry.markHidden(other.getAttribute('data-v2-tab-panel'));
				other.remove();
			}
		}
		if (!panel.parentNode) split.appendChild(panel);
		tabRegistry.markMounted(tab, panel);
		/* F-B1：Inspector 从页签面板移到 #v2SplitArea 的同一 flex 行（与 tabpanel 并排），
		 * 这样 .v2-tabpanel 只承载 workpane 并精确占满 split 剩余宽度（split - inspector）。 */
		for (const stale of split.querySelectorAll('#v2Inspector')) stale.remove();
		renderTabBody(panel, inst);
		const inspector = panel.querySelector('#v2Inspector');
		if (inspector) split.appendChild(inspector);
	}

	function filteredMods() {
		const q = STATE.modSearch.trim().toLowerCase();
		return STATE.mods.filter(m => {
			if (STATE.modFilter === 'enabled' && !m.enabled) return false;
			if (STATE.modFilter === 'disabled' && m.enabled) return false;
			if (!q) return true;
			return `${m.displayName} ${m.fileName} ${m.version}`.toLowerCase().includes(q);
		});
	}

	function renderTabBody(container, inst) {
		if (STATE.activeTab === 'mods') { renderModsTab(container); return; }
		if (STATE.activeTab === 'saves') { renderSavesTab(container, inst); return; }
		if (STATE.activeTab === 'servers') { renderServersTab(container, inst); return; }
		if (STATE.activeTab === 'packs') { renderPacksTab(container, inst); return; }
		if (STATE.activeTab === 'screenshots') { renderScreenshotsTab(container, inst); return; }
		if (STATE.activeTab === 'logs') { renderLogsTab(container); return; }
		if (STATE.activeTab === 'isettings') { renderInstanceSettingsTab(container, inst); return; }
	}

	/* ---------------- 服务器页签：真实 getServers() + 加入写入实例 serverAddress ---------------- */

	function renderServersTab(container, inst) {
		const joinedAddress = core.serverAddressText({ address: (inst && inst.serverAddress) || '', port: inst && inst.serverPort });
		const query = STATE.serverSearch.trim().toLowerCase();
		const list = query
			? STATE.servers.filter(s => `${s.name || ''} ${core.serverAddressText(s)} ${s.version || ''}`.toLowerCase().includes(query))
			: STATE.servers;
		const body = (STATE.serversLoading || STATE.serversError || !list.length)
			? stateBlock({
				loading: STATE.serversLoading,
				error: STATE.serversError,
				count: list.length,
				emptyIcon: 'server',
				emptyTitle: '还没有收藏的服务器',
				emptyDesc: '在游戏里加入服务器后，或从收藏列表添加后，这里会显示地址、在线人数、延迟与版本。',
				retryAction: 'retry-servers',
				actionAction: 'retry-servers',
				actionLabel: '刷新列表',
			})
			: list.map((server, idx) => {
				const joined = core.isJoinedServer(inst, server);
				return renderListRow({
					rowClass: 'v2-server-row',
					attrs: `data-server-row="${idx}" data-server-id="${esc(server.id)}" aria-selected="${idx === STATE.listIndex.servers ? 'true' : 'false'}"`,
					selected: idx === STATE.listIndex.servers,
					name: esc(server.name || '未命名服务器'),
					sub: esc(core.serverAddressText(server)),
					subClass: 'v2-mono',
					cells: [
						{ className: 'v2-cell-muted v2-num', html: esc(core.serverOnlineText(server)) },
						{ className: 'v2-cell-muted v2-mono v2-num', html: esc(core.serverLatencyText(server)) },
						{ className: 'v2-cell-muted', html: esc(server.version || '未知版本'), attrs: 'data-server-version' },
					],
					action: `<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" data-server-join="${esc(server.id)}"${joined ? ' disabled' : ''}>${joined ? '已加入' : '加入'}</button>`,
				});
			}).join('');

		container.innerHTML = `
			<div class="v2-workpane">
				<div class="v2-toolbar">
					<div class="v2-toolbar-left">
						<label class="v2-search">
							${ico('search', true)}
							<input id="v2ServerSearch" type="search" value="${esc(STATE.serverSearch)}" placeholder="筛选服务器…" aria-label="筛选服务器">
						</label>
						${joinedAddress ? `<span class="v2-chip is-accent v2-mono" title="启动时自动加入">启动服务器 ${esc(joinedAddress)}</span>` : '<span class="v2-cell-muted">尚未设置启动服务器</span>'}
					</div>
					<div class="v2-toolbar-right">
						<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2BtnRefreshServers" type="button">刷新</button>
					</div>
				</div>
				<div class="v2-table-wrap" role="grid" aria-label="服务器列表" tabindex="0">
					<div class="v2-server-head" role="row">
						<span role="columnheader">服务器</span>
						<span role="columnheader">在线</span>
						<span role="columnheader">延迟</span>
						<span role="columnheader" data-server-version>版本</span>
						<span class="v2-cell-right" role="columnheader">操作</span>
					</div>
					${body}
				</div>
			</div>`;
	}

	/* ---------------- 光影与资源包页签：两分组各自启停 + 打开目录 ---------------- */

	function renderPackGroup(kind, label, icon, packs, groupIndexBase, error) {
		const openAction = kind === 'shader' ? 'open-shader-dir' : 'open-resource-dir';
		const retryAction = kind === 'shader' ? 'retry-shader-pack' : 'retry-resource-pack';
		const rows = packs.map((pack, idx) => {
			const globalIdx = groupIndexBase + idx;
			return renderListRow({
				rowClass: 'v2-pack-row',
				attrs: `data-pack-kind="${kind}" data-pack-file="${esc(pack.fileName)}" data-pack-row="${globalIdx}"`,
				selected: globalIdx === STATE.listIndex.packs,
				disabled: !pack.enabled,
				name: esc(pack.displayName),
				sub: esc(pack.fileName),
				subClass: 'v2-mono',
				titleChip: pack.enabled ? '' : '<span class="v2-chip is-warn">已停用</span>',
				cells: [{ className: 'v2-cell-muted v2-mono v2-num', html: esc(pack.sizeText) }],
				action: `<button class="v2-switch" type="button" role="switch"
					aria-checked="${pack.enabled ? 'true' : 'false'}"
					aria-label="切换 ${esc(pack.displayName)}"
					${STATE.packsLoading ? 'disabled' : ''}
					data-pack-toggle="${kind}" data-pack-toggle-file="${esc(pack.fileName)}"></button>`,
			});
		}).join('');
		const rowsBlock = `<div class="v2-table-wrap is-group" role="grid" aria-label="${esc(label)}列表">${rows}</div>`;
		// 错误只在本分组出现；空态只有在「成功且 0 项」时成立。
		const errorBlock = stateBlock({
			compact: true,
			error,
			errorTitle: '无法读取' + label,
			retryAction,
			retryLabel: '重新读取',
			count: 0,
		});
		const emptyBlock = stateBlock({
			compact: true,
			loading: STATE.packsLoading,
			count: packs.length,
			emptyIcon: icon,
			emptyTitle: '这个分组还是空的',
			emptyDesc: '把 .zip 文件放进目录，或用导入按钮添加；停用的包会留在目录里可随时启用。',
			actionAction: openAction,
			actionLabel: '打开目录',
		});
		const body = error ? errorBlock : (packs.length ? rowsBlock : emptyBlock);
		return `
			<section class="v2-pack-group" aria-label="${esc(label)}">
				<div class="v2-pack-head">
					<span class="v2-pack-title">${ico(icon, true)}${esc(label)}<span class="v2-pack-count v2-num">${packs.length}</span></span>
					<div class="v2-toolbar-right">
						<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" data-state-action="${openAction}">打开目录</button>
					</div>
				</div>
				${body}
			</section>`;
	}

	function renderPacksTab(container, inst) {
		const shader = STATE.packs.shader;
		const resource = STATE.packs.resource;
		const errors = STATE.packsError || { shader: null, resource: null };
		const groups = `
			${renderPackGroup('shader', '光影包', 'layers', shader, 0, errors.shader)}
			${renderPackGroup('resource', '资源包', 'box', resource, shader.length, errors.resource)}`;
		container.innerHTML = `
			<div class="v2-workpane v2-packs-pane">
				<div class="v2-toolbar">
					<div class="v2-toolbar-left">
						<span class="v2-chip">${esc(inst ? (inst.loader || 'Vanilla') : '—')}</span>
						<span class="v2-cell-muted">停用即改名 .zip.disabled，文件仍留在目录里</span>
					</div>
					<div class="v2-toolbar-right">
						<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2BtnRefreshPacks" type="button">刷新</button>
					</div>
				</div>
				<div class="v2-packs-body">${groups}</div>
			</div>`;
	}

	/* ---------------- 截图页签：缩略图网格 + 大图预览（Esc 关闭）+ 打开目录 ---------------- */

	function renderScreenshotsTab(container, inst) {
		const items = STATE.screenshots;
		const preview = STATE.shotPreview ? items.find(i => core.screenshotKey(i) === STATE.shotPreview) : null;
		const grid = items.length
			? `<div class="v2-shot-grid" role="list">
				${items.map((item, idx) => {
					const key = core.screenshotKey(item);
					const selected = idx === STATE.listIndex.screenshots;
					const src = item.thumbnailUrl || item.imageUrl || '';
					return `
						<button class="v2-shot-card${selected ? ' is-selected' : ''}" type="button" role="listitem"
							data-shot-open="${esc(key)}" data-shot-row="${idx}" aria-label="预览截图 ${esc(key)}">
							<img class="v2-shot-thumb" src="${esc(src)}" alt="" loading="lazy" decoding="async">
							<span class="v2-shot-meta">
								<span class="v2-shot-name">${esc(key)}</span>
								<span class="v2-shot-sub v2-num">${esc(item.width ? item.width + '×' + item.height : '—')} · ${esc(item.sizeText || core.formatBytes(item.sizeBytes))}</span>
							</span>
						</button>`;
				}).join('')}
			</div>`
			: stateBlock({
				loading: STATE.screenshotsLoading,
				error: STATE.screenshotsError,
				count: items.length,
				emptyIcon: 'image',
				emptyTitle: '还没有游戏内截图',
				emptyDesc: STATE.screenshotsDirectory ? `截图目录：${STATE.screenshotsDirectory}` : '按 F2 在游戏内截图，或直接打开目录放入图片。',
				retryAction: 'retry-screenshots',
				actionAction: 'open-screenshots',
				actionLabel: '打开截图目录',
			});

		const previewLayer = preview ? `
			<div class="v2-shot-layer" id="v2ShotLayer" role="dialog" aria-modal="true" aria-label="截图大图预览" data-shot-close="1">
				<div class="v2-shot-layer-head">
					<span class="v2-shot-layer-title v2-mono">${esc(core.screenshotKey(preview))}</span>
					<span class="v2-cell-muted v2-num">${esc(preview.width ? preview.width + '×' + preview.height : '—')} · ${esc(preview.sizeText || core.formatBytes(preview.sizeBytes))}</span>
					<button class="v2-icon-btn" id="v2ShotClose" type="button" aria-label="关闭预览（Esc）">${ico('x', true)}</button>
				</div>
				<img class="v2-shot-full" src="${esc(preview.imageUrl || preview.thumbnailUrl || '')}" alt="${esc(core.screenshotKey(preview))}">
			</div>` : '';

		container.innerHTML = `
			<div class="v2-workpane">
				<div class="v2-toolbar">
					<div class="v2-toolbar-left">
						<span class="v2-chip"><span class="v2-num">${items.length}</span> 张截图</span>
						<span class="v2-cell-muted">↑↓ 选择 · Enter 预览 · Esc 关闭</span>
					</div>
					<div class="v2-toolbar-right">
						<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2BtnRefreshScreenshots" type="button">刷新</button>
						<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2BtnOpenScreenshotsDir" type="button">打开目录</button>
					</div>
				</div>
				<div class="v2-shot-wrap">${grid}</div>
			</div>
			${previewLayer}`;
	}

	/* ---------------- 实例设置页签：表单 + 行内校验 + 真实落盘 ---------------- */

	function settingsFieldError(errors, field) {
		const msg = errors[field];
		return `<p class="v2-field-error" role="alert" data-err-for="${esc(field)}" ${msg ? '' : 'hidden'}>${esc(msg || '')}</p>`;
	}

	function renderInstanceSettingsTab(container, inst) {
		if (!inst) {
			container.innerHTML = `<div class="v2-workpane">${stateBlock({ emptyTitle: '未选择实例', emptyDesc: '选择左侧实例后再编辑设置。', count: 0 })}</div>`;
			return;
		}
		STATE.isettingsDraft = STATE.isettingsDraft || buildSettingsDraft(inst);
		const draft = STATE.isettingsDraft;
		const errors = STATE.isettingsErrors || {};
		const javaOptions = STATE.java.map(j => ({
			path: String(j.path || ''),
			label: `Java ${j.versionMajor || '?'} · ${j.vendor || '未知厂商'} · ${j.versionText || ''}`,
		})).filter(j => j.path);
		if (draft.javaPath && !javaOptions.some(j => j.path === draft.javaPath)) {
			javaOptions.unshift({ path: draft.javaPath, label: '当前实例 Java · ' + draft.javaPath });
		}
		const mem = core.memoryRange();
		const auto = !!draft.useAutoMemory;

		container.innerHTML = `
			<div class="v2-settings-wrap">
				<div class="v2-settings-col">
					<h1 class="v2-settings-h1">实例设置</h1>
					<p class="v2-settings-sub">保存后立即写入该实例配置；Java 与启动参数在下次启动生效。</p>

					${STATE.isettingsAlert ? `<div class="v2-form-alert" role="alert">${esc(STATE.isettingsAlert)}</div>` : ''}

					<div class="v2-set-group">
						<div class="v2-field" data-field="name">
							<div class="v2-field-row">
								<label class="v2-set-row-title" for="v2SetName">实例名称</label>
								<input class="v2-input" id="v2SetName" data-set-field="name" type="text" maxlength="${core.NAME_MAX}" value="${esc(draft.name)}" autocomplete="off">
							</div>
							<p class="v2-field-hint">显示在侧栏与窗口标题，最多 ${core.NAME_MAX} 个字符。</p>
							${settingsFieldError(errors, 'name')}
						</div>

						<div class="v2-field" data-field="maxMemoryMb">
							<div class="v2-field-row">
								<label class="v2-set-row-title" for="v2SetMemory">内存分配</label>
								<button class="v2-switch" id="v2SetAutoMemory" type="button" role="switch" aria-checked="${auto ? 'true' : 'false'}" aria-label="跟随自动内存"></button>
								<span class="v2-cell-muted">自动内存</span>
								<span class="v2-mono v2-num v2-field-value" id="v2SetMemoryVal">${esc(auto ? '自动' : core.memoryGbText(draft.maxMemoryMb))}</span>
							</div>
							<input class="v2-range" id="v2SetMemory" data-set-field="maxMemoryMb" type="range"
								min="${mem.min}" max="${mem.max}" step="${mem.step}" value="${Number(draft.maxMemoryMb) || 4096}"
								aria-label="内存分配（MB）" ${auto ? 'disabled' : ''}>
							<p class="v2-field-hint">${auto ? '由启动器按实例模组与系统内存自动推荐；关闭自动后手动指定 512–65536 MB。' : `当前 ${esc(core.memoryGbText(draft.maxMemoryMb))}（${Number(draft.maxMemoryMb) || 0} MB）`}</p>
							${settingsFieldError(errors, 'maxMemoryMb')}
						</div>

						<div class="v2-field" data-field="javaPath">
							<div class="v2-field-row">
								<label class="v2-set-row-title" for="v2SetJava">Java 路径</label>
								<select class="v2-input v2-select" id="v2SetJava" data-set-field="javaPath">
									<option value=""${draft.javaPath ? '' : ' selected'}>跟随全局设置</option>
									${javaOptions.map(j => `<option value="${esc(j.path)}"${j.path === draft.javaPath ? ' selected' : ''}>${esc(j.label)}</option>`).join('')}
								</select>
								<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2BtnPickJava" type="button">浏览…</button>
							</div>
							<p class="v2-field-hint">只接受能运行 -version 的真实 Java；版本与实例 MC 不符合时后端会拒绝保存。</p>
							${settingsFieldError(errors, 'javaPath')}
						</div>

						<div class="v2-field" data-field="allowLaunchWithMissingAssets">
							<div class="v2-field-row">
								<label class="v2-set-row-title" for="v2SetAllowMissingAssets">缺少资源仍要启动</label>
								<input id="v2SetAllowMissingAssets" data-set-field="allowLaunchWithMissingAssets" type="checkbox" ${draft.allowLaunchWithMissingAssets ? 'checked' : ''}>
							</div>
							<p class="v2-field-hint">默认关闭：资源缺失会拦截启动。勾选后仅放宽资源检查（Java 版本不匹配仍会拦截），风险会写入日志。</p>
						</div>

						<div class="v2-field" data-field="windowWidth">
							<div class="v2-field-row">
								<label class="v2-set-row-title" for="v2SetWinW">窗口尺寸</label>
								<input class="v2-input v2-input-num" id="v2SetWinW" data-set-field="windowWidth" type="number" min="${core.WINDOW_MIN_W}" max="${core.WINDOW_MAX_W}" value="${Number(draft.windowWidth) || 1280}" aria-label="窗口宽度">
								<span class="v2-cell-muted">×</span>
								<input class="v2-input v2-input-num" id="v2SetWinH" data-set-field="windowHeight" type="number" min="${core.WINDOW_MIN_H}" max="${core.WINDOW_MAX_H}" value="${Number(draft.windowHeight) || 720}" aria-label="窗口高度">
							</div>
							<p class="v2-field-hint">宽度 ${core.WINDOW_MIN_W}–${core.WINDOW_MAX_W}，高度 ${core.WINDOW_MIN_H}–${core.WINDOW_MAX_H}。</p>
							${settingsFieldError(errors, 'windowWidth')}
							${settingsFieldError(errors, 'windowHeight')}
						</div>

						<div class="v2-field" data-field="customJvmArgs">
							<div class="v2-field-row is-stacked">
								<label class="v2-set-row-title" for="v2SetJvm">JVM 参数</label>
								<textarea class="v2-textarea" id="v2SetJvm" data-set-field="customJvmArgs" rows="2" spellcheck="false" placeholder="-XX:+UseG1GC -XX:MaxGCPauseMillis=50">${esc(draft.customJvmArgs)}</textarea>
							</div>
							${settingsFieldError(errors, 'customJvmArgs')}
						</div>

						<div class="v2-field" data-field="customGameArgs">
							<div class="v2-field-row is-stacked">
								<label class="v2-set-row-title" for="v2SetGameArgs">游戏参数</label>
								<textarea class="v2-textarea" id="v2SetGameArgs" data-set-field="customGameArgs" rows="2" spellcheck="false" placeholder="--width 1280 --height 720">${esc(draft.customGameArgs)}</textarea>
							</div>
							${settingsFieldError(errors, 'customGameArgs')}
						</div>
					</div>

					<div class="v2-settings-actions">
						<button class="v2-btn v2-btn-secondary" id="v2BtnResetSettings" type="button">还原</button>
					<button class="v2-btn v2-btn-primary" id="v2BtnSaveSettings" type="button" ${STATE.isettingsSaving || isFutureSchema() ? 'disabled' : ''}>
							${STATE.isettingsSaving ? '正在保存…' : '保存设置'}
						</button>
					</div>
				</div>
			</div>`;
	}

	function renderModInspectorInner(selected) {
		return STATE.inspectorOpen && selected ? `
					<div class="v2-insp-head">
						<h2 class="v2-insp-title">${esc(selected.displayName)}</h2>
						<button class="v2-icon-btn" id="v2InspClose" type="button" aria-label="关闭详情面板">
							${ico('x', true)}
						</button>
					</div>
					<div class="v2-insp-body">
						<p class="v2-insp-desc">${esc(selected.summary)}</p>

						<dl class="v2-kv-list">
							<div class="v2-kv-row"><dt>状态</dt><dd>${selected.enabled ? '已启用' : '已禁用'}</dd></div>
							<div class="v2-kv-row"><dt>当前版本</dt><dd class="v2-mono">${esc(selected.version)}</dd></div>
							${selected.hasUpdate && selected.latestVersion ? `<div class="v2-kv-row"><dt>可用更新</dt><dd class="v2-mono" style="color:var(--v2-accent-text)">${esc(selected.latestVersion)}</dd></div>` : ''}
							<div class="v2-kv-row"><dt>来源</dt><dd>${esc(selected.onlineSource)}</dd></div>
							<div class="v2-kv-row"><dt>文件体积</dt><dd class="v2-mono">${esc(selected.sizeText)}</dd></div>
							<div class="v2-kv-row"><dt>文件名</dt><dd class="v2-mono" title="${esc(selected.fileName)}">${esc(selected.fileName)}</dd></div>
						</dl>

						<div>
							<h3 class="v2-insp-sec-title">依赖关系</h3>
							<div class="v2-dep-list">
								${selected.dependencies && selected.dependencies.length
									? selected.dependencies.map(d => `<span class="v2-chip v2-mono">${esc(d.modId)} ${esc(d.versionRange || '')}</span>`).join('')
									: '<span class="v2-chip">无额外依赖</span>'}
							</div>
						</div>
					</div>
					<div class="v2-insp-foot">
						<button class="v2-btn v2-btn-danger-ghost v2-btn-sm" id="v2InspDelete" type="button">
							${ico('trash-2', true)}${STATE.modDeleteArm === selected.fileName ? '确认删除' : '删除'}
						</button>
						<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2InspCopyFile" type="button">${ico('file-text', true)}复制文件名</button>
					</div>` : '';
	}

	/** 原地更新模组选中态与右侧 Inspector，不重建模组列表 DOM，保持 scrollTop 不变。 */
	function updateModSelectionInPlace() {
		const rows = $$('.v2-mod-row[data-mod-file]');
		const inspector = $('#v2Inspector');
		if (!rows.length || !inspector) {
			renderStage();
			return;
		}
		core.syncRowSelection(rows, el => el.getAttribute('data-mod-file') === STATE.selectedModFile);
		const selected = STATE.mods.find(m => m.fileName === STATE.selectedModFile) || null;
		const open = !!(STATE.inspectorOpen && selected);
		inspector.hidden = !open;
		inspector.innerHTML = open ? renderModInspectorInner(selected) : '';
	}

	/** 原地更新按序号选中的行（存档/服务器等），只改 .is-selected 与 aria-selected。 */
	function updateIndexedRowSelectionInPlace(selector, attrName, index) {
		const rows = $$(selector);
		if (!rows.length) {
			renderStage();
			return;
		}
		const target = String(index);
		core.syncRowSelection(rows, el => el.getAttribute(attrName) === target);
	}

	function renderModsTab(container) {
		const list = filteredMods();
		const selected = STATE.mods.find(m => m.fileName === STATE.selectedModFile) || null;
		const updatableCount = STATE.mods.filter(m => m.hasUpdate).length;
		const updates = STATE.modUpdates;
		const updatesSummary = updates && !updates.error ? core.modUpdateSummary(updates) : null;
		const modsErrorBlock = STATE.modsError ? stateBlock({
			compact: true,
			error: STATE.modsError,
			errorTitle: '无法读取模组列表',
			retryAction: 'retry-mods',
			retryLabel: '重新读取',
			count: 0,
		}) : '';
		let updatesBody = '';
		if (STATE.modUpdatesLoading) {
			updatesBody = stateBlock({ compact: true, loading: true, count: 0, loadingTitle: '正在检查模组更新…', loadingDesc: '逐项向 Modrinth / CurseForge 查询兼容版本。' });
		} else if (updates && updates.error) {
			updatesBody = `<div class="v2-state is-error is-compact" role="alert">
				<span class="v2-state-icon" aria-hidden="true">${icoLg('alert-circle')}</span>
				<h2 class="v2-state-title">检查更新失败</h2>
				<p class="v2-state-desc">${esc(updates.error)}</p>
			</div>`;
		} else if (updates) {
			const lines = core.modUpdateLines(updates);
			updatesBody = `
				<div class="v2-update-summary">
					<span class="v2-chip is-accent">可更新 <span class="v2-num">${updatesSummary.candidates}</span></span>
					<span class="v2-chip">已最新 <span class="v2-num">${updatesSummary.upToDate}</span></span>
					<span class="v2-chip${updatesSummary.queryFailed ? ' is-warn' : ''}">查询失败 <span class="v2-num">${updatesSummary.queryFailed}</span></span>
					<span class="v2-cell-muted">共检查 <span class="v2-num">${updatesSummary.checked}</span> 个</span>
				</div>
				<div class="v2-update-lines">
					${lines.length ? lines.map(line => `
						<div class="v2-update-line is-${esc(line.kind)}">
							<span class="v2-update-file v2-mono">${esc(line.fileName || '（汇总）')}</span>
							<span class="v2-update-text">${esc(line.text)}</span>
						</div>`).join('') : '<div class="v2-update-line"><span class="v2-update-text">没有需要更新的模组。</span></div>'}
				</div>`;
		}

		container.innerHTML = `
			<div class="v2-workpane">
				<div class="v2-toolbar">
					<div class="v2-toolbar-left">
						<label class="v2-search">
							${ico('search', true)}
							<input id="v2ModSearch" type="search" value="${esc(STATE.modSearch)}" placeholder="筛选模组名或文件名…" aria-label="筛选模组">
						</label>
						<div class="v2-seg" role="group" aria-label="模组状态筛选">
							<button type="button" data-mod-filter="all" aria-pressed="${STATE.modFilter === 'all'}">全部</button>
							<button type="button" data-mod-filter="enabled" aria-pressed="${STATE.modFilter === 'enabled'}">已启用</button>
							<button type="button" data-mod-filter="disabled" aria-pressed="${STATE.modFilter === 'disabled'}">已禁用</button>
						</div>
					</div>
					<div class="v2-toolbar-right">
						<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2BtnCheckUpdates" type="button">
							${ico('arrow-up-circle', true)}
							<span>检查更新${updatableCount ? ` (${updatableCount})` : ''}</span>
						</button>
						<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2BtnAddMod" type="button">
							${ico('plus', true)}
							<span>添加 Mod</span>
						</button>
					</div>
				</div>
				${(STATE.modUpdatesLoading || updates) ? `
					<section class="v2-update-panel" id="v2UpdatePanel" aria-label="模组更新检查结果">
						<div class="v2-update-panel-head">
							<span class="v2-update-panel-title">检查更新结果</span>
							<button class="v2-icon-btn" id="v2BtnCloseUpdates" type="button" aria-label="关闭更新结果">
								${ico('x', true)}
							</button>
						</div>
						${updatesBody}
					</section>` : ''}

				<div class="v2-table-wrap" id="v2ModTable" role="grid" aria-label="模组列表" tabindex="0">
					<div class="v2-table-head" role="row">
						<span role="columnheader">模组</span>
						<span role="columnheader">版本</span>
						<span role="columnheader">体积</span>
						<span class="v2-col-status" role="columnheader">状态</span>
						<span class="v2-cell-right" role="columnheader">启用</span>
					</div>
					${STATE.modsError ? modsErrorBlock : (list.length ? list.map(m => {
						const isSel = selected && selected.fileName === m.fileName;
						const statusChip = !m.enabled
							? '<span class="v2-chip">已禁用</span>'
							: (m.hasUpdate
								? '<span class="v2-chip is-accent">可更新</span>'
								: '<span class="v2-chip is-ok">最新</span>');
						return renderListRow({
							rowClass: 'v2-mod-row',
							attrs: `data-mod-file="${esc(m.fileName)}" aria-selected="${isSel ? 'true' : 'false'}"`,
							selected: isSel,
							disabled: !m.enabled,
							name: esc(m.displayName),
							sub: esc(m.fileName),
							subClass: 'v2-mono',
							cells: [
								{ className: 'v2-cell-muted v2-mono', html: esc(m.version) + (m.hasUpdate && m.latestVersion ? ` → ${esc(m.latestVersion)}` : '') },
								{ className: 'v2-cell-muted v2-mono', html: esc(m.sizeText) },
								{ className: 'v2-col-status', html: statusChip },
							],
							action: `<button class="v2-switch" type="button" role="switch"
								aria-checked="${m.enabled ? 'true' : 'false'}"
								aria-label="切换 ${esc(m.displayName)}"
								data-mod-toggle="${esc(m.fileName)}"></button>`,
						});
					}).join('') : `
						${stateBlock({
							compact: true,
							error: null,
							count: 0,
							emptyIcon: 'box',
							emptyTitle: '没有匹配的模组',
							emptyDesc: '调整关键词或筛选条件，或直接从 Modrinth 安装新模组。',
						})}
					`)}
				</div>
			</div>

			<aside class="v2-inspector" id="v2Inspector" aria-label="模组详情" ${(!STATE.inspectorOpen || !selected) ? 'hidden' : ''}>
				${renderModInspectorInner(selected)}
			</aside>
		`;
	}

	function renderSavesTab(container, inst) {
		const savesErrorBlock = STATE.savesError ? stateBlock({
			error: STATE.savesError,
			errorTitle: '无法读取存档列表',
			retryAction: 'retry-saves',
			retryLabel: '重新读取',
			count: 0,
		}) : '';
		const rows = STATE.savesError ? savesErrorBlock : (STATE.saves.length ? STATE.saves.map((w, idx) => {
			const folderName = String(w.folderName || w.name || '');
			return renderListRow({
				rowClass: 'v2-world-row',
				attrs: `data-save-row="${idx}" aria-selected="${idx === STATE.listIndex.saves ? 'true' : 'false'}"`,
				selected: idx === STATE.listIndex.saves,
				name: esc(w.name || folderName),
				cells: [
					{ className: 'v2-cell-muted', html: esc(w.lastPlayed || '—') },
					{ className: 'v2-cell-muted v2-mono v2-num', html: esc(w.size || w.sizeText || '—') },
				],
				action: `<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" data-save-backup="${esc(folderName)}">备份</button>
					<button class="v2-btn v2-btn-ghost v2-btn-sm" type="button" data-save-open="${esc(folderName)}">目录</button>`,
			});
		}).join('') : stateBlock({
			emptyIcon: 'archive',
			emptyTitle: '当前实例还没有存档',
			emptyDesc: '启动游戏并创建世界后，这里会列出全部存档与备份入口。',
			actionAction: 'open-instance-dir',
			actionLabel: '打开实例目录',
			count: 0,
		}));

		container.innerHTML = `
			<div class="v2-workpane">
				<div class="v2-toolbar">
					<div class="v2-toolbar-left">
						<span class="v2-chip"><span class="v2-num">${STATE.saves.length}</span> 个存档</span>
						<span class="v2-cell-muted">备份走实例级 saves 备份接口，目录直接打开该世界文件夹</span>
					</div>
					<div class="v2-toolbar-right">
						<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2BtnRefreshSaves" type="button">刷新</button>
					</div>
				</div>
				<div class="v2-table-wrap" role="grid" aria-label="存档列表" tabindex="0">
					<div class="v2-world-head" role="row">
						<span role="columnheader">世界名称</span>
						<span role="columnheader">上次游玩</span>
						<span role="columnheader">体积</span>
						<span class="v2-cell-right" role="columnheader">操作</span>
					</div>
					${rows}
				</div>
			</div>`;
	}

	/* ---- R4 / W1-3：可解释错误卡 + 脱敏诊断包（仅本地生成/导出，零上传） ---- */

	function renderSupportErrorCard(text) {
		const card = core.supportErrorForText(text);
		if (!card) return '';
		return `
			<div class="v2-update-panel v2-support-panel" id="v2SupportErrorCard" role="alert" data-error-code="${esc(card.code)}">
				<div class="v2-update-panel-head">
					<span class="v2-update-panel-title"><span class="v2-mono">${esc(card.code)}</span> · ${esc(card.title)}</span>
					<span class="v2-chip">${esc(core.supportErrorFamilyLabel(card.family))}</span>
				</div>
				<p class="v2-field-hint">${esc(card.summary)}</p>
				<p class="v2-field-hint">可能原因：${esc(card.causes.join('；'))}</p>
				<p class="v2-field-hint">建议操作：${esc(card.actions.map(a => a.label).join(' / '))}。以上为可能原因，不是对当前环境的确定判定。</p>
				<div class="v2-state-actions">
					<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" data-support-action="copy-error">复制错误行</button>
					<button class="v2-btn v2-btn-ghost v2-btn-sm" type="button" data-support-action="open-logs">打开日志目录</button>
				</div>
			</div>`;
	}

	function renderSupportBundlePanel() {
		const s = STATE.support;
		if (s.bundleError) {
			return `
				<div class="v2-update-panel v2-support-panel" id="v2SupportBundleError" role="alert">
					<p class="v2-field-error">${esc(s.bundleError)}</p>
				</div>`;
		}
		const p = s.bundlePreview;
		if (!p) return '';
		const included = (p.included || []).map(i => i.path + '（' + (Number(i.bytes) || 0) + ' 字节）').join('、');
		const excluded = (p.excluded || []).join('；');
		return `
			<div class="v2-update-panel v2-support-panel" id="v2SupportBundlePreview" role="region" aria-label="脱敏诊断包内容预览">
				<div class="v2-update-panel-head">
					<span class="v2-update-panel-title">脱敏诊断包 · 生成前确认</span>
					<span class="v2-chip is-ok">仅本地生成 · 不上传</span>
				</div>
				<p class="v2-field-hint">将包含（白名单）：${esc(included || '白名单条目')}</p>
				<p class="v2-field-hint">不会包含：${esc(excluded || '账号令牌、API Key、聊天记录、存档与截图')}</p>
				<p class="v2-field-hint">导出文件名：<span class="v2-mono">${esc(p.fileName || 'pineglow-support.zip')}</span>。生成后保存到本机，由你决定是否发给开发者。</p>
				<div class="v2-state-actions">
					<button class="v2-btn v2-btn-primary v2-btn-sm" id="v2BtnDownloadBundle" type="button" ${s.bundleBusy ? 'disabled' : ''}>${s.bundleBusy ? '正在生成…' : '生成并下载 ZIP'}</button>
					<button class="v2-btn v2-btn-ghost v2-btn-sm" id="v2BtnCancelBundle" type="button">收起</button>
				</div>
			</div>`;
	}

	async function openSupportBundlePreview() {
		const s = STATE.support;
		if (s.bundleBusy) return;
		if (s.bundlePreview) {
			s.bundlePreview = null;
			s.bundleError = '';
			renderStage();
			return;
		}
		s.bundleBusy = true;
		s.bundleError = '';
		renderStage();
		try {
			const preview = await sgJson('/api/support/bundle/preview');
			if (!preview || preview.uploaded === true || preview.generatedLocally === false) {
				throw new Error('诊断包清单未声明「仅本地生成、不上传」');
			}
			s.bundlePreview = preview;
		} catch (err) {
			s.bundleError = '无法读取诊断包清单：' + errText(err, '请稍后重试');
		} finally {
			s.bundleBusy = false;
			renderStage();
		}
	}

	async function downloadSupportBundle() {
		const s = STATE.support;
		if (s.bundleBusy || !s.bundlePreview) return;
		s.bundleBusy = true;
		s.bundleError = '';
		renderStage();
		try {
			const token = (window.SG && window.SG.apiToken)
				|| (document.querySelector('meta[name="pineglow-session-token"]') || {}).content || '';
			const res = await fetch('/api/support/bundle', { headers: { 'X-Pineglow-Token': token } });
			if (!res.ok) throw new Error('HTTP ' + res.status);
			const blob = await res.blob();
			if (!blob || blob.size < 4) throw new Error('诊断包为空');
			const href = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = href;
			a.download = s.bundlePreview.fileName || 'pineglow-support.zip';
			document.body.appendChild(a);
			a.click();
			a.remove();
			setTimeout(() => URL.revokeObjectURL(href), 30000);
			s.bundlePreview = null;
			toast('脱敏诊断包已生成并保存到本机（未上传）');
		} catch (err) {
			s.bundleError = '生成诊断包失败：' + errText(err, '请稍后重试');
		} finally {
			s.bundleBusy = false;
			renderStage();
		}
	}

	/** W3-1 R8：下载来源诊断面板（被动记录的真实命中来源、回退、尝试次数、上次失败与更新时间）。 */
	function renderDownloadSourcesPanel() {
		const st = STATE.downloadSources;
		const head = '<div class="v2-update-panel-head"><span class="v2-update-panel-title">下载来源诊断</span>';
		if (st.loading && !st.loaded) {
			return `<div class="v2-update-panel v2-support-panel" id="v2DownloadSourcesPanel" role="status">${head}<span class="v2-chip">正在读取…</span></div></div>`;
		}
		if (st.error) {
			return `<div class="v2-update-panel v2-support-panel" id="v2DownloadSourcesPanel" role="alert">${head}<span class="v2-chip is-warn">读取失败</span></div><p class="v2-field-error">${esc(st.error)}</p></div>`;
		}
		const data = st.data;
		if (!data) return '';
		const records = Array.isArray(data.records) ? data.records : [];
		const host = url => {
			try { return new URL(String(url)).host || String(url); } catch (_) { return String(url || '—'); }
		};
		const rows = records.map(r => {
			const ok = r.succeeded === true;
			const candidates = Array.isArray(r.candidateUrls) ? r.candidateUrls : [];
			const preferred = candidates.length ? host(candidates[0]) : '—';
			const backups = candidates.slice(1).map(host).join('、') || '无';
			const hit = r.hitHost || (r.hitSourceUrl ? host(r.hitSourceUrl) : '无（未命中）');
			const attempts = (r.attempts === null || r.attempts === undefined) ? '未知' : String(r.attempts);
			return `<div class="v2-field-hint" data-source-record="${esc(r.resourceClass)}" data-source-succeeded="${ok ? 'true' : 'false'}" data-source-fallback="${r.usedFallback ? 'true' : 'false'}">
				<span class="v2-mono">${esc(r.resourceClass)}</span> · <span class="v2-chip${ok ? ' is-ok' : ' is-warn'}">${ok ? '下载成功' : '下载失败'}</span>
				· 命中来源：<strong>${esc(hit)}</strong>${r.usedFallback ? '（已回退到备选）' : '（首选）'}
				· 首选 ${esc(preferred)} → 备选 ${esc(backups)} · 尝试 <span class="v2-num">${esc(attempts)}</span> 次
				${r.lastError ? ` · 上次失败：${esc(r.lastError)}` : ''}
				${r.lastSuccessAt ? ` · 最近成功 <span class="v2-mono">${esc(r.lastSuccessAt)}</span>` : ''}
				${r.lastFailureAt ? ` · 最近失败 <span class="v2-mono">${esc(r.lastFailureAt)}</span>` : ''}
				${Number(r.consecutiveFailures) > 0 ? ` · 连续失败 <span class="v2-num">${esc(String(r.consecutiveFailures))}</span> 次` : ''}
				· 更新于 <span class="v2-mono">${esc(r.updatedAt || '—')}</span>
				${r.hitSourceUrl ? `<div class="v2-mono">${esc(r.hitSourceUrl)}</div>` : ''}
				${(() => {
					const hist = Array.isArray(r.history) ? r.history : [];
					if (!hist.length) return '';
					const last = hist.slice(-5).map(h => (h.ok ? '✓' : '✗') + (h.hitHost || h.error || '')).join(' · ');
					return `<div class="v2-mono" data-source-history="true">最近 ${hist.length} 次：${esc(last)}</div>`;
				})()}
			</div>`;
		}).join('');
		return `<div class="v2-update-panel v2-support-panel" id="v2DownloadSourcesPanel" role="status" data-source-count="${records.length}" data-source-policy="${esc(data.sourcePolicy || 'passive')}">
			${head}<span class="v2-chip">${records.length} 类资源</span>${data.downloadSource ? `<span class="v2-chip" data-source-setting="${esc(data.downloadSource)}">当前下载源：${esc(data.downloadSource)}${data.mirrorOverride ? '（用户覆盖）' : ''}</span>` : ''}<span class="v2-chip">被动记录 · 不主动探测</span></div>
			${rows || '<p class="v2-field-hint">还没有真实下载记录：完成一次更新下载后，这里会出现命中来源与回退情况。</p>'}
			<p class="v2-field-hint">来源由实际下载结果记录（含回退与失败），未下载的资源类暂无记录；不会为探测而发额外请求。</p>
		</div>`;
	}

	/** W2-3 补口：加载器定向备份面板——装完加载器发现不对，可一键回滚（只写不删）。 */
	function renderScopedBackupsPanel() {
		if (!currentInstance()) return '';
		const items = STATE.scopedBackups || [];
		const head = '<div class="v2-update-panel-head"><span class="v2-update-panel-title">加载器定向备份</span><span class="v2-chip">只写不删</span></div>';
		if (!STATE.scopedBackupsLoaded) return '';
		if (!items.length) {
			return `<div class="v2-update-panel v2-support-panel" id="v2ScopedBackupsPanel" role="status" data-scoped-count="0">${head}<span class="v2-chip">暂无（安装加载器时会自动生成）</span></div>`;
		}
		const rows = items.map(b => {
			const busy = STATE.restoringScopedId === b.backupId;
			const bytes = typeof b.totalBytes === 'number' ? `${b.totalBytes} 字节` : '空';
			return `<div class="v2-field-hint" data-scoped-backup="${esc(b.backupId)}">
				<span class="v2-mono">${esc(b.backupId)}</span> · ${esc(b.fileCount)} 个文件 · ${esc(bytes)} · ${esc((b.paths || []).join('、'))}
				<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" data-scoped-restore="${esc(b.backupId)}" ${busy || STATE.restoringScopedId ? 'disabled' : ''}>${busy ? '回滚中…' : '回滚（只写不删）'}</button>
			</div>`;
		}).join('');
		return `<div class="v2-update-panel v2-support-panel" id="v2ScopedBackupsPanel" role="status" data-scoped-count="${items.length}">
			${head}<span class="v2-chip">${items.length} 个定向备份</span>
			${rows}
			<p class="v2-field-hint">回滚只把备份里的文件写回；实例中的存档、assets、日志不会被改动或删除。</p>
		</div>`;
	}
	/** W2-3：实例恢复点面板——列出服务端校验过的恢复点；仅有效点提供一键恢复。 */
	function renderRecoveryPointsPanel() {
		if (!currentInstance()) return '';
		const createBtn = `<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" data-recovery-create="true" ${STATE.creatingRecoveryPoint || STATE.restoringSnapshotId ? 'disabled' : ''}>${STATE.creatingRecoveryPoint ? '创建中…' : '新建恢复点'}</button>`;
		const head = '<div class="v2-update-panel-head"><span class="v2-update-panel-title">实例恢复点</span>' + createBtn;
		if (STATE.recoveryPointsLoading && !STATE.recoveryPointsLoaded) {
			return `<div class="v2-update-panel v2-support-panel" id="v2RecoveryPointsPanel" role="status">${head}<span class="v2-chip">正在读取…</span></div></div>`;
		}
		if (STATE.recoveryPointsError) {
			return `<div class="v2-update-panel v2-support-panel" id="v2RecoveryPointsPanel" role="alert">${head}<span class="v2-chip is-warn">读取失败</span></div><p class="v2-field-error">${esc(STATE.recoveryPointsError)}</p></div>`;
		}
		const points = STATE.recoveryPoints;
		const lo = STATE.recoveryLeftovers || {};
		const tempFiles = Array.isArray(lo.tempFiles) ? lo.tempFiles : [];
		const staging = Array.isArray(lo.stagingDirectories) ? lo.stagingDirectories : [];
		const leftoverWarning = (tempFiles.length || staging.length)
			? `<p class="v2-field-error" data-recovery-leftovers="true" role="alert">检测到上次异常退出的残留（临时文件 ${tempFiles.length} 个、未完成暂存 ${staging.length} 个）${tempFiles.concat(staging).length ? '：' + esc(tempFiles.concat(staging).slice(0, 4).join('、')) : ''}。建议先恢复到完整性已校验的恢复点，再重新启动或更新。</p>`
			: '';
		if (!points.length) {
			if (!leftoverWarning) return `<div class="v2-update-panel v2-support-panel" id="v2RecoveryPointsPanel" role="status" data-recovery-count="0">${head}<span class="v2-chip">暂无恢复点</span><p class="v2-field-hint">可随时新建恢复点：只快照当前实例，不修改任何文件；恢复前还会另存 pre-restore 恢复点。</p></div>`;
			return `<div class="v2-update-panel v2-support-panel" id="v2RecoveryPointsPanel" role="alert" data-recovery-count="0">${head}<span class="v2-chip is-warn">有异常残留</span></div>${leftoverWarning}</div>`;
		}
		const rows = points.map(p => {
			const busy = STATE.restoringSnapshotId === p.snapshotId;
			const statusChip = p.valid ? '<span class="v2-chip is-ok">完整性已校验</span>' : '<span class="v2-chip is-warn">恢复点损坏</span>';
			const bytes = typeof p.totalBytes === 'number' && p.totalBytes > 0 ? `${p.totalBytes} 字节` : '空';
			const btn = p.valid
				? `<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" data-recovery-restore="${esc(p.snapshotId)}" ${STATE.restoringSnapshotId ? 'disabled' : ''}>${busy ? '恢复中…' : '恢复到此恢复点'}</button>`
				: '';
			return `<div class="v2-field-hint" data-recovery-point="${esc(p.snapshotId)}" data-recovery-valid="${p.valid ? 'true' : 'false'}">
				<span class="v2-mono">${esc(p.snapshotId)}</span> · ${esc(p.fileCount)} 个文件 · ${esc(bytes)} · ${statusChip}${btn}
				${!p.valid && p.error ? `<span class="v2-field-error">${esc(p.error)}</span>` : ''}
			</div>`;
		}).join('');
		return `<div class="v2-update-panel v2-support-panel" id="v2RecoveryPointsPanel" role="status" data-recovery-count="${points.length}">
			${head}<span class="v2-chip">${points.length} 个恢复点</span></div>
			${leftoverWarning}
			${rows}
			<p class="v2-field-hint">恢复前会先校验恢复点完整性并另存当前状态为 pre-restore 恢复点，可再次恢复。</p>
		</div>`;
	}

	/** W2-4：最近一次真实启动的步骤条与失败定位（读取 LaunchPipeline 快照 + running.json 对账结果）。 */
	function renderLaunchPipelinePanel() {
		const panelHead = '<div class="v2-update-panel-head"><span class="v2-update-panel-title">最近一次启动步骤</span>';
		if (STATE.launchPipelineLoading && !STATE.launchPipeline) {
			return `<div class="v2-update-panel v2-support-panel" id="v2LaunchPipelinePanel" role="status"><div class="v2-update-panel-head"><span class="v2-update-panel-title">最近一次启动步骤</span><span class="v2-chip">正在读取…</span></div></div>`;
		}
		if (STATE.launchPipelineError) {
			return `<div class="v2-update-panel v2-support-panel" id="v2LaunchPipelinePanel" role="alert"><div class="v2-update-panel-head"><span class="v2-update-panel-title">最近一次启动步骤</span><span class="v2-chip is-warn">读取失败</span></div><p class="v2-field-error">${esc(STATE.launchPipelineError)}</p></div>`;
		}
		const res = STATE.launchPipeline;
		const snap = res && res.snapshot;
		if (!snap) return '';
		const labels = { pending: '待执行', running: '进行中', succeeded: '成功', failed: '失败', skipped: '未执行' };
		const phaseText = snap.phase === 'failed' ? '失败' : (snap.phase === 'succeeded' ? '启动成功' : '进行中');
		const phaseCls = snap.phase === 'failed' ? ' is-warn' : (snap.phase === 'succeeded' ? ' is-ok' : '');
		const steps = (snap.steps || []).map(s => {
			const label = labels[s.status] || s.status;
			const code = s.errorCode ? '（' + s.errorCode + '）' : '';
			return `<span data-launch-step="${esc(s.id)}" data-launch-status="${esc(s.status)}">${esc(s.label || s.id)} · ${esc(label)}${esc(code)}</span>`;
		}).join(' → ');
		const failed = (snap.steps || []).find(s => s.status === 'failed');
		const failedMsg = failed && failed.message ? ' · ' + failed.message : '';
		const journal = res.processJournal || {};
		const alive = Array.isArray(journal.alive) ? journal.alive.length : 0;
		const stale = Array.isArray(journal.stale) ? journal.stale.length : 0;
		return `<div class="v2-update-panel v2-support-panel" id="v2LaunchPipelinePanel" role="status" data-launch-phase="${esc(snap.phase || '')}" data-launch-failed-step="${esc(snap.failedStepId || '')}" data-launch-error-code="${esc(snap.errorCode || '')}">
			${panelHead}<span class="v2-chip${phaseCls}">${esc(phaseText)}</span></div>
			<p class="v2-field-hint" data-launch-steps="true">${steps}</p>
			${snap.errorCode ? `<p class="v2-field-error" data-launch-error="true">失败步骤：${esc(snap.failedStepId || '—')} · ${esc(snap.errorCode)}${esc(failedMsg)}</p>` : ''}
			<p class="v2-field-hint">进程登记对账：<span class="v2-num">${alive}</span> 个存活 / <span class="v2-num">${stale}</span> 个已过期（pid + 启动时间精确匹配）</p>
		</div>`;
	}

	function renderLogsTab(container) {
		const lines = core.logLines(STATE.logTail);
		const errorLine = core.firstErrorLine(STATE.logTail);
		const supportCard = (errorLine && !STATE.logTailError) ? renderSupportErrorCard(errorLine) : '';
		const bundlePanel = renderSupportBundlePanel();
		const downloadSourcesPanel = renderDownloadSourcesPanel();
		const recoveryPanel = renderRecoveryPointsPanel();
		const scopedPanel = renderScopedBackupsPanel();
		const launchPanel = renderLaunchPipelinePanel();
		const body = STATE.logTailError ? stateBlock({
			error: STATE.logTailError,
			errorTitle: '无法读取运行日志',
			retryAction: 'retry-logs',
			retryLabel: '重新读取',
			count: 0,
		}) : lines.length ? `
			<div class="v2-log-box" id="v2LogBox" role="log" tabindex="0" aria-label="最近日志行">
				${lines.map(line => `<span class="v2-log-line${core.isErrorLogLine(line) ? ' is-error' : ''}">${esc(line)}</span>`).join('')}
			</div>` : stateBlock({
			loading: false,
			error: null,
			count: 0,
			emptyIcon: 'file-text',
			emptyTitle: '还没有可读的日志',
			emptyDesc: '启动一次实例后，latest.log 会写到实例目录；也可以直接打开日志目录确认文件是否存在。',
			actionAction: 'open-logs',
			actionLabel: '打开日志目录',
		});
		container.innerHTML = `
			<div class="v2-workpane">
				<div class="v2-toolbar">
					<div class="v2-toolbar-left">
						<span class="v2-chip v2-mono">latest.log</span>
						<span class="v2-cell-muted">最近 <span class="v2-num">${lines.length}</span> 行运行输出</span>
						${STATE.logTailError ? '<span class="v2-chip is-warn">读取失败</span>' : (errorLine ? '<span class="v2-chip is-warn">检测到错误行</span>' : '<span class="v2-chip is-ok">未见错误行</span>')}
					</div>
					<div class="v2-toolbar-right">
						<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2BtnRefreshLogs" type="button">刷新</button>
						<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2BtnOpenLogsDir" type="button">打开日志目录</button>
						<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2BtnCopyError" type="button" ${errorLine ? '' : 'disabled'}>复制错误行</button>
						<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2BtnSupportBundle" type="button" ${STATE.support.bundleBusy ? 'disabled' : ''}>${STATE.support.bundleBusy ? '准备诊断包…' : '脱敏诊断包'}</button>
					</div>
				</div>
				${downloadSourcesPanel}
				${recoveryPanel}
				${scopedPanel}
				${launchPanel}
				${supportCard}
				${bundlePanel}
				${body}
			</div>`;
	}

	/* ================= Phase 2 六视图公用片段 ================= */

	/** 视图标题条：标题 + 一句事实描述 + 右侧动作。 */
	function viewHead(title, desc, actions) {
		return `
			<div class="v2-view-head">
				<div class="v2-view-head-main">
					<h1 class="v2-view-title">${esc(title)}</h1>
					<p class="v2-view-sub">${esc(desc)}</p>
				</div>
				<div class="v2-view-head-actions">${actions || ''}</div>
			</div>`;
	}

	function progressTrack(pct) {
		const v = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
		return `<span class="v2-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${v}"><span class="v2-progress-fill" style="width:${v}%"></span></span>`;
	}

	function renderInlineProgress(task) {
		const t = task || {};
		return `${progressTrack(t.progress)}<span class="v2-progress-text v2-mono v2-num">${esc(core.taskProgressText(t))}</span>`;
	}

	/** 版本 → 该版本最近的一条下载任务（运行中的优先，用于行内进度与按钮态）。 */
	function versionTaskMap() {
		const map = {};
		STATE.downloads.forEach(t => {
			if (!t || !t.versionId) return;
			const active = core.ACTIVE_TASK_STATUS.includes(String(t.status || '').toLowerCase());
			const prev = map[t.versionId];
			if (!prev || (active && !core.ACTIVE_TASK_STATUS.includes(String(prev.status || '').toLowerCase()))) {
				map[t.versionId] = t;
			}
		});
		return map;
	}

	function renderQueueSummary() {
		const q = core.queueSummaryOf(STATE.downloads, STATE.contentTasks);
		return `
			<span class="v2-chip${q.active ? ' is-accent' : ''}">进行中 <span class="v2-num">${q.active}</span></span>
			<span class="v2-chip">已完成 <span class="v2-num">${q.completed}</span></span>
			<span class="v2-chip${q.failed ? ' is-warn' : ''}">失败 <span class="v2-num">${q.failed}</span></span>
			${q.paused ? `<span class="v2-chip">已暂停 <span class="v2-num">${q.paused}</span></span>` : ''}`;
	}

	function contentTaskPct(task) {
		const raw = Number((task && task.progress) || 0);
		return raw <= 1 ? Math.round(raw * 100) : Math.round(raw);
	}

	function taskRow(task, kind) {
		if (kind === 'content') {
			return `
				<div class="v2-task-row" data-task-kind="content" data-task-id="${esc(task.id)}">
					<span class="v2-task-main">
						<span class="v2-row-title-line">
							<span class="v2-row-name">${esc(STATE.content.installed[String(task.title || '')] || task.title || core.contentCategoryLabel(task.category))}</span>
							<span class="v2-chip">内容安装</span>
						</span>
						<span class="v2-row-sub">${esc(core.contentCategoryLabel(task.category))} · ${esc(core.taskStatusLabel(task.status))}</span>
					</span>
					${progressTrack(contentTaskPct(task))}
				</div>`;
		}
		const s = String(task.status || '').toLowerCase();
		return `
			<div class="v2-task-row" data-task-kind="download" data-task-id="${esc(task.id)}" data-task-status="${esc(s)}">
				<span class="v2-task-main">
					<span class="v2-row-title-line">
						<span class="v2-row-name">${esc(task.name || '版本任务')}</span>
						<span class="v2-chip">版本下载</span>
					</span>
					<span class="v2-row-sub v2-mono">${esc(core.taskStatusLabel(task.status))} · ${esc(core.taskProgressText(task))}</span>
				</span>
				${progressTrack(task.progress)}
				<span class="v2-task-actions">
					${(s === 'downloading' || s === 'queued') ? `<button class="v2-btn v2-btn-ghost v2-btn-sm" type="button" data-task-pause="${esc(task.id)}">暂停</button>` : ''}
					${s === 'paused' ? `<button class="v2-btn v2-btn-ghost v2-btn-sm" type="button" data-task-resume="${esc(task.id)}">继续</button>` : ''}
					${s === 'failed' ? `<button class="v2-btn v2-btn-ghost v2-btn-sm" type="button" data-task-retry="${esc(task.id)}">重试</button>` : ''}
				</span>
			</div>`;
	}

	function renderQueueRows() {
		const rows = core.queueTasksOf(
			(STATE.downloads || []).map(t => Object.assign({}, t, { queueKind: 'download' })),
			(STATE.contentTasks || []).map(t => Object.assign({}, t, { queueKind: 'content' }))
		).map(t => taskRow(t, t.queueKind));
		if (!rows.length) {
			return stateBlock({
				compact: true,
				loading: STATE.downloadsLoading,
				error: STATE.downloadsError,
				count: 0,
				loadingTitle: '正在读取下载任务…',
				emptyIcon: 'download',
				emptyTitle: '队列是空的',
				emptyDesc: '在左侧给某个版本点「安装」，任务会出现在这里并每秒刷新进度。',
				retryAction: 'retry-downloads',
				retryLabel: '刷新队列',
				actionAction: 'retry-downloads',
				actionLabel: '刷新队列',
			});
		}
		return rows.join('');
	}

	/* ---------------- 发现资源：左筛条 + 左列表 + 右详情，一键安装到当前实例 ---------------- */

	/**
	 * 封面位（素材层第一轮）：真实内容图标走本机受保护端点 `/api/content/icon`。
	 * 几何用内联样式而不是新 CSS 类：V2-12 契约下 v2 四表只剩 229B 预算
	 * （见 docs/handoff/HANDOFF-20261227.md §6.1），颜色仍取 token，主题切换照样生效。
	 * 加载失败一律 `img.remove()` 退回首字占位，不留破图。
	 */
	function coverHtml(opts) {
		const o = opts || {};
		const px = Number(o.size) || 30;
		const url = String(o.url || '');
		const initial = String(o.initial || '?');
		const state = url ? 'loading' : 'missing';
		const slotAttr = o.slot ? ` data-cover-slot="${esc(o.slot)}"` : '';
		const loaderAttr = o.loader ? ` data-loader="${esc(o.loader)}"` : '';
		const img = url
			? `<img data-cover-img alt="" src="${esc(url)}" loading="lazy" decoding="async"`
				+ ` style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover">`
			: '';
		return `<span class="v2-inst-glyph v2-cover${o.cls ? ' ' + o.cls : ''}" data-cover-state="${state}"${slotAttr}${loaderAttr} aria-hidden="true"`
			+ ` style="position:relative;overflow:hidden;width:${px}px;height:${px}px;font-size:${Math.max(10, Math.round(px / 2.6))}px">`
			+ `<span class="v2-cover-ph" aria-hidden="true">${esc(initial)}</span>${img}</span>`;
	}

	/** 内容列表行 / 详情用的封面：端点 + 标题首字。 */
	function contentCoverHtml(item, size, slot) {
		return coverHtml({
			url: core.contentCoverUrl(item),
			initial: core.contentCoverInitial(item),
			size,
			slot,
		});
	}

	/**
	 * 懒加载钩子：只给还没绑过的封面 `<img>` 挂 load/error（幂等，重复渲染不重复绑）。
	 * error 监听常驻：封面已成功后若 src 再失效（缓存被清、端点 401），仍然要退回首字占位
	 * 而不是留一张破图 —— 所以只有 load 在成功后自行摘除。
	 */
	function bindCovers(rootEl) {
		const scope = rootEl || document;
		const imgs = scope.querySelectorAll('img[data-cover-img]');
		for (const img of imgs) {
			if (img.getAttribute('data-cover-bound') === '1') continue;
			img.setAttribute('data-cover-bound', '1');
			const slot = img.closest('[data-cover-state]');
			const onLoad = () => {
				img.removeEventListener('load', onLoad);
				if (slot) slot.setAttribute('data-cover-state', 'loaded');
			};
			const onError = () => {
				if (slot) slot.setAttribute('data-cover-state', 'missing');
				img.remove();
			};
			img.addEventListener('load', onLoad);
			img.addEventListener('error', onError);
			// 命中缓存时 load 可能已在绑定前触发过一次。
			if (img.complete && img.naturalWidth > 0) onLoad();
		}
	}

	function renderContentDetail(item, inst) {
		const deps = core.contentDependencyLines(item);
		const installed = !!STATE.content.installed[item.id];
		const installing = STATE.content.installPending;
		const loc = core.resolveLocalizedContent(item, STATE.content.translations, STATE.content.langMode);
		const descFull = !!STATE.content.expandedDesc[item.id];
		const origOpen = !!STATE.content.expandedOrig[item.id];
		const descTrunc = core.truncateText(loc.displayDesc, 140);
		const shownDesc = descFull ? loc.displayDesc : descTrunc.text;
		return `
			<aside class="v2-content-detail" id="v2ContentDetail" aria-label="资源详情">
				<div class="v2-content-detail-head">
					<div class="v2-content-detail-hero" style="display:flex;align-items:flex-start;gap:12px">
						${contentCoverHtml(item, 52, 'content-detail')}
						<div style="min-width:0;flex:1">
							<h2 class="v2-content-detail-title">${esc(loc.displayTitle)}</h2>
							${loc.originalTitle ? `<div class="v2-cell-muted" data-content-detail-orig-title>原文：${esc(loc.originalTitle)}</div>` : ''}
							<div class="v2-content-chips">
								<span class="v2-chip is-accent">${esc(core.contentSourceLabel(item.source))}</span>
								<span class="v2-chip">${esc(core.contentCategoryLabel(item.category))}</span>
								${loc.isMachine ? '<span class="v2-chip is-accent" data-content-badge="machine">机翻</span>' : ''}
								${loc.titleMissingZh ? '<span class="v2-chip" data-content-badge="missing-zh">暂无中文</span>' : ''}
								${loc.descMissingZh ? '<span class="v2-chip is-warn" data-content-badge="desc-missing-zh">简介暂无中文</span>' : ''}
								${installed ? '<span class="v2-chip is-ok">已提交安装</span>' : ''}
							</div>
						</div>
					</div>
				</div>
				<div class="v2-content-detail-body">
					<p class="v2-insp-desc">${esc(shownDesc)}</p>
					${(descTrunc.truncated || loc.originalDesc || loc.descMissingZh) ? `
						<div class="v2-view-head-actions">
							${descTrunc.truncated ? `<button class="v2-btn v2-btn-ghost v2-btn-sm" type="button" data-content-toggle-desc="${esc(item.id)}">${descFull ? '收起简介' : '展开简介'}</button>` : ''}
							${(loc.originalDesc || loc.descMissingZh) ? `<button class="v2-btn v2-btn-ghost v2-btn-sm" type="button" data-content-toggle-orig="${esc(item.id)}" data-orig-available="true">${origOpen ? '收起原文' : '展开原文'}</button>` : ''}
							${loc.descMissingZh ? `<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" data-content-machine-translate="${esc(item.id)}">机器翻译</button>` : ''}
						</div>` : ''}
					${loc.descMissingZh ? `<p class="v2-cell-muted" data-content-desc-missing-note>简介暂无中文，以下为来源原文（可用上方「机器翻译」按设置里的在线服务翻译）。</p>` : ''}
					${(origOpen && (loc.originalDesc || loc.descMissingZh)) ? `<p class="v2-cell-muted" data-content-orig-desc>${esc(loc.originalDesc || String(item.desc || ''))}</p>` : ''}
					<dl class="v2-kv-list">
						<div class="v2-kv-row"><dt>作者</dt><dd>${esc(item.author)}</dd></div>
						<div class="v2-kv-row"><dt>下载量</dt><dd class="v2-mono v2-num">${esc(item.downloads)}</dd></div>
						<div class="v2-kv-row"><dt>来源</dt><dd>${esc(core.contentSourceLabel(item.source))}</dd></div>
						<div class="v2-kv-row"><dt>项目 ID</dt><dd class="v2-mono" title="${esc(item.id)}">${esc(item.id || '—')}</dd></div>
					</dl>
					<div>
						<h3 class="v2-insp-sec-title">适用版本</h3>
						<div class="v2-dep-list" data-content-versions>
							${item.versions.length
								? item.versions.slice(0, 12).map(v => `<span class="v2-chip v2-mono">${esc(v)}</span>`).join('')
								: '<span class="v2-chip">接口未返回版本范围</span>'}
						</div>
					</div>
					<div>
						<h3 class="v2-insp-sec-title">加载器</h3>
						<div class="v2-dep-list" data-content-loaders>
							${item.loaders.length
								? item.loaders.map(v => `<span class="v2-chip">${esc(v)}</span>`).join('')
								: '<span class="v2-chip">未声明加载器（对原版生效）</span>'}
						</div>
					</div>
					<div>
						<h3 class="v2-insp-sec-title">依赖</h3>
						<div class="v2-dep-list" data-content-deps>
							${deps.items.length
								? deps.items.map(d => `<span class="v2-chip v2-mono">${esc(d.label)} ${esc(d.range)}${d.required ? '' : '（可选）'}</span>`).join('')
								: `<span class="v2-deps-note" data-deps-note>${esc(deps.note)}</span>`}
						</div>
					</div>
				</div>
				<div class="v2-content-detail-foot">
					<span class="v2-cell-muted">安装目标：${esc(inst ? inst.name : '未选择实例')}</span>
					<div class="v2-view-head-actions">
						<button class="v2-btn v2-btn-ghost v2-btn-sm" type="button" id="v2ContentCopyId" ${item.id ? '' : 'disabled'}>复制项目 ID</button>
						<button class="v2-btn v2-btn-primary v2-btn-sm" type="button" id="v2ContentInstall" ${(!inst || installing) ? 'disabled' : ''}>
							${ico('download', true)}${installing ? '正在提交安装…' : (installed ? '再次安装到当前实例' : '安装到当前实例')}
						</button>
					</div>
				</div>
			</aside>`;
	}

	/** 原地更新右侧资源详情（不重建左侧 #v2ContentList，确保列表 scrollTop 严格不变）。 */
	function updateContentDetailInPlace(preserveDetailScroll) {
		const oldDetail = $('#v2ContentDetail');
		if (!oldDetail) {
			renderStage();
			return;
		}
		const c = STATE.content;
		const f = STATE.contentFilters;
		const list = core.filterContentItems(c.items, Object.assign({}, f, { q: '' }));
		const selected = list.find(it => it.id === c.selectedId) || list[0] || null;
		const inst = currentInstance();
		const bodyBefore = preserveDetailScroll ? oldDetail.querySelector('.v2-content-detail-body') : null;
		const detailScrollTop = bodyBefore ? bodyBefore.scrollTop : 0;
		const outerScrollTop = preserveDetailScroll ? oldDetail.scrollTop : 0;

		const html = selected
			? renderContentDetail(selected, inst)
			: `<div class="v2-content-detail" id="v2ContentDetail">
				${stateBlock({ compact: true, count: 0, emptyIcon: 'compass', emptyTitle: '选一个项目查看详情', emptyDesc: '左侧点任意一行，这里会显示简介、可用版本、下载量与依赖口径。' })}
			</div>`;
		const host = document.createElement('div');
		host.innerHTML = html.trim();
		const nextDetail = host.firstElementChild;
		if (!nextDetail) {
			renderStage();
			return;
		}
		oldDetail.replaceWith(nextDetail);
		bindCovers(nextDetail);
		if (preserveDetailScroll) {
			if (outerScrollTop > 0) nextDetail.scrollTop = outerScrollTop;
			const bodyAfter = nextDetail.querySelector('.v2-content-detail-body');
			if (bodyAfter && detailScrollTop > 0) bodyAfter.scrollTop = detailScrollTop;
		}
	}

	/** 原地更新发现资源选中行（只改 .is-selected / aria-selected + 局部替换右详情）。 */
	function updateContentSelectionInPlace(contentId) {
		const rows = $$('#v2ContentList [data-content-id]');
		const detail = $('#v2ContentDetail');
		if (!rows.length || !detail) {
			renderStage();
			return;
		}
		core.syncRowSelection(rows, el => el.getAttribute('data-content-id') === contentId);
		updateContentDetailInPlace(false);
	}

	/**
	 * 可执行失败卡：缺 CurseForge Key / CurseForge 空关键词浏览 —— 都给下一步按钮，
	 * 而不是只把上游的原话往用户脸上贴。错误码来自 /api/content/search 的 payload.code。
	 */
	function contentErrorGuide(c) {
		if (!c || !c.errorCode) return '';
		if (c.errorCode === 'curseforge_key_required') {
			return `<div class="v2-form-alert" role="alert" data-content-cf-key-guide="true">
				<span>CurseForge 搜索需要 API Key（免费申请）。填好 Key 回到这里重新搜索即可；Modrinth 不需要 Key。</span>
				<div class="v2-view-head-actions">
					<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" data-content-open-cf-settings="true">去设置填写 Key</button>
					<button class="v2-btn v2-btn-ghost v2-btn-sm" type="button" data-content-source="modrinth">先用 Modrinth 搜</button>
				</div>
			</div>`;
		}
		if (c.errorCode === 'content.query-required') {
			return `<div class="v2-form-alert" role="alert" data-content-query-guide="true">
				<span>CurseForge 不支持空关键词浏览热门：输入项目名/关键词再搜。</span>
				<div class="v2-view-head-actions">
					<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" data-content-source="modrinth">切回 Modrinth 看热门</button>
				</div>
			</div>`;
		}
		return '';
	}

	function renderContentView(stage) {
		const c = STATE.content;
		const f = STATE.contentFilters;
		// 关键词由后端搜索执行；这里只做加载器的本地交叉校验，避免把后端按标签命中的结果滤掉。
		const list = core.filterContentItems(c.items, Object.assign({}, f, { q: '' }));
		const selected = list.find(it => it.id === c.selectedId) || list[0] || null;
		const inst = currentInstance();

		const rows = list.map(it => {
			const on = selected && selected.id === it.id;
			const loc = core.resolveLocalizedContent(it, c.translations, c.langMode);
			const shortDesc = core.truncateText(loc.displayDesc, 56).text;
			return `
				<button class="v2-content-row${on ? ' is-selected' : ''}" type="button" role="option"
					aria-selected="${on ? 'true' : 'false'}" data-content-id="${esc(it.id)}">
					${contentCoverHtml(it, 30, 'content-row')}
					<span class="v2-content-row-main">
						<span class="v2-content-row-title">${esc(core.joinTitleWithOrig(loc.displayTitle, loc.originalTitle))}</span>
						<span class="v2-content-row-sub">${esc(it.author)} · <span class="v2-num">${esc(it.downloads)}</span> 次下载${shortDesc ? ' · ' + esc(shortDesc) : ''}</span>
					</span>
					${loc.isMachine ? '<span class="v2-chip is-accent" data-content-badge="machine">机翻</span>' : ''}
					${loc.titleMissingZh ? '<span class="v2-chip" data-content-badge="missing-zh">暂无中文</span>' : ''}
					${loc.descMissingZh ? '<span class="v2-chip is-warn" data-content-badge="desc-missing-zh">简介暂无中文</span>' : ''}
					<span class="v2-chip">${esc(core.contentCategoryLabel(it.category))}</span>
					${c.installed[it.id] ? '<span class="v2-chip is-ok">已提交</span>' : ''}
				</button>`;
		}).join('');

		const moreBtn = (c.hasMore && list.length && !c.loading && !c.error)
			? `<div class="v2-content-more"><button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" id="v2ContentMore" ${c.loadingMore ? 'disabled' : ''}>${c.loadingMore ? '正在加载更多…' : '加载更多（已显示 ' + c.items.length + ' 项）'}</button></div>`
			: '';
		// 有可执行引导卡（缺 Key / 需要关键词）时不再叠一层三态骨架：
		// 那一层只会把同一句话再说一遍，还把「重新搜索」摆成唯一动作。
		const listBody = c.errorCode
			? ''
			: (c.loading || c.error || !list.length)
			? stateBlock({
				loading: c.loading,
				error: c.error,
				count: list.length,
				loadingTitle: '正在从 Modrinth / CurseForge 拉取资源…',
				loadingDesc: '按当前来源、类型与加载器筛选后返回项目摘要。',
				emptyIcon: 'compass',
				emptyTitle: '没有匹配的资源',
				emptyDesc: '换关键词、切来源（Modrinth / CurseForge），或把类型切回「模组」再搜一次。',
				retryAction: 'retry-content',
				retryLabel: '重新搜索',
				actionAction: 'retry-content',
				actionLabel: '重新搜索',
			})
			: rows + moreBtn;

		const detail = selected
			? renderContentDetail(selected, inst)
			: `<div class="v2-content-detail" id="v2ContentDetail">
				${stateBlock({ compact: true, count: 0, emptyIcon: 'compass', emptyTitle: '选一个项目查看详情', emptyDesc: '左侧点任意一行，这里会显示简介、可用版本、下载量与依赖口径。' })}
			</div>`;

		stage.innerHTML = `
			<section class="v2-view" id="v2ContentView" aria-label="发现资源">
				${viewHead('发现资源', '左列表 + 右详情：按来源、类型、加载器筛选后可直接安装到当前实例。', `
					<div class="v2-seg" id="v2ContentLangToggle" role="group" aria-label="显示语言">
						<button type="button" data-content-lang="zh" aria-pressed="${c.langMode !== 'orig'}">中文</button>
						<button type="button" data-content-lang="orig" aria-pressed="${c.langMode === 'orig'}">原文</button>
					</div>
					<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2ContentRefresh" type="button">重新搜索</button>`)}
				<div class="v2-filter-bar" role="group" aria-label="资源筛选">
					<div class="v2-seg" role="group" aria-label="内容来源">
						<button type="button" data-content-source="modrinth" aria-pressed="${f.source === 'modrinth'}">Modrinth</button>
						<button type="button" data-content-source="curseforge" aria-pressed="${f.source === 'curseforge'}"${f.category !== 'mod' ? ' disabled title="整合包 / 资源包 / 光影目前仅支持 Modrinth 来源"' : ''}>CurseForge</button>
					</div>
					<label class="v2-filter-field">
						<span class="v2-filter-label">类型</span>
						<select class="v2-select v2-select-sm" id="v2ContentCategory" aria-label="资源类型">
							${core.CONTENT_CATEGORIES.map(k => `<option value="${k}"${f.category === k ? ' selected' : ''}>${esc(core.contentCategoryLabel(k))}</option>`).join('')}
						</select>
					</label>
					<label class="v2-filter-field">
						<span class="v2-filter-label">加载器</span>
						<select class="v2-select v2-select-sm" id="v2ContentLoader" aria-label="加载器"${f.category !== 'mod' ? ' disabled title="加载器筛选仅对模组生效"' : ''}>
							<option value="all"${f.loader === 'all' ? ' selected' : ''}>全部加载器</option>
							${core.CONTENT_LOADERS.filter(k => k !== 'all').map(k => `<option value="${k}"${f.loader === k ? ' selected' : ''}>${k === 'neoforge' ? 'NeoForge' : k.charAt(0).toUpperCase() + k.slice(1)}</option>`).join('')}
						</select>
					</label>
					<label class="v2-filter-field">
						<span class="v2-filter-label">排序</span>
						<select class="v2-select v2-select-sm" id="v2ContentSort" aria-label="排序方式">
							<option value="default"${f.sort === 'default' ? ' selected' : ''}>默认排序</option>
							<option value="downloads"${f.sort === 'downloads' ? ' selected' : ''}>下载最多</option>
							<option value="updated"${f.sort === 'updated' ? ' selected' : ''}>最近更新</option>
							<option value="newest"${f.sort === 'newest' ? ' selected' : ''}>最新发布</option>
						</select>
					</label>
					<label class="v2-filter-field">
						<span class="v2-filter-label">版本</span>
						<select class="v2-select v2-select-sm" id="v2ContentVersion" aria-label="游戏版本">
							<option value="instance"${f.version === 'instance' ? ' selected' : ''}>${esc('当前实例' + (inst && inst.version ? ' · ' + inst.version : ''))}</option>
							<option value="all"${f.version === 'all' ? ' selected' : ''}>全部版本</option>
						</select>
					</label>
					<label class="v2-search v2-filter-search">
						${ico('search', true)}
						<input id="v2ContentSearch" type="search" value="${esc(f.q)}" placeholder="搜索项目名、作者或关键词…" aria-label="搜索资源">
					</label>
				</div>
				${c.installError ? `<div class="v2-form-alert" role="alert">${esc(c.installError)}</div>` : ''}
				${contentErrorGuide(c)}
				${c.notice ? `<p class="v2-field-hint" role="status">${esc(c.notice)}</p>` : ''}
				<div class="v2-content-split">
					<div class="v2-content-list" id="v2ContentList" role="listbox" aria-label="资源列表" tabindex="0">
						<div class="v2-content-list-head" role="presentation">
							<span>项目</span>
							<span class="v2-cell-right">类型</span>
						</div>
						${listBody}
					</div>
					${detail}
				</div>
			</section>`;
	}

	async function installContentProject(projectId) {
		const inst = currentInstance();
		const item = STATE.content.items.find(i => i.id === projectId);
		if (!inst || !item) {
			toast('先在左侧选择一个实例');
			return;
		}
		STATE.content.installPending = true;
		STATE.content.installError = '';
		STATE.content.notice = '';
		renderStage();
		try {
			const body = core.contentInstallBody(item, inst.id);
			const res = await window.SG.api.installContent(body);
			if (res && res.ok === false) throw new Error(res.message || '安装请求被拒绝');
			STATE.content.installed[item.id] = item.title;
			STATE.content.installPending = false;
			STATE.content.notice = `已提交安装：${item.title} → ${inst.name}（任务 ${res && res.id ? res.id : '—'}），进度见「版本下载」的任务队列。`;
			STATE.contentTasks = await readContentTasks();
			renderStage();
			toast('已提交安装 ' + item.title);
		} catch (err) {
			STATE.content.installPending = false;
			STATE.content.installError = '安装失败：' + errText(err, '请检查实例配置与网络');
			renderStage();
			toast('安装失败：' + errText(err));
		}
	}

	/* ---------------- 版本下载：干净版本列表 + 行内安装进度 + 可折叠队列/缓存边栏 ---------------- */

	function renderStorageBlock() {
		const s = STATE.storage;
		if (STATE.storageLoading || STATE.storageError || !s) {
			return stateBlock({
				compact: true,
				loading: STATE.storageLoading,
				error: STATE.storageError,
				count: s ? 1 : 0,
				loadingTitle: '正在统计磁盘缓存…',
				emptyIcon: 'archive',
				emptyTitle: '没有缓存数据',
				emptyDesc: '容量接口没有返回缓存与日志体积，可先打开缓存目录核对。',
				retryAction: 'retry-storage',
				retryLabel: '重新统计',
				actionAction: 'retry-storage',
				actionLabel: '重新统计',
			});
		}
		return `
			<dl class="v2-kv-list">
				<div class="v2-kv-row"><dt>实例占用</dt><dd class="v2-mono v2-num">${esc(core.formatBytes(s.instances))}</dd></div>
				<div class="v2-kv-row"><dt>下载缓存</dt><dd class="v2-mono v2-num">${esc(core.formatBytes(s.cache))}</dd></div>
				<div class="v2-kv-row"><dt>日志</dt><dd class="v2-mono v2-num">${esc(core.formatBytes(s.logs))}</dd></div>
				<div class="v2-kv-row"><dt>缓存目录</dt><dd class="v2-mono" title="${esc(s.cacheDirectory)}">${esc(s.cacheDirectory || '未返回')}</dd></div>
			</dl>
			<div class="v2-dl-cache-actions">
				<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" id="v2BtnCleanCache">清理下载缓存</button>
			</div>`;
	}

	function renderDownloadsView(stage) {
		const f = STATE.versionFilters;
		const list = core.filterVersions(STATE.versions, f);
		const map = versionTaskMap();
		const rows = list.map(v => {
			const task = map[v.id] || null;
			return `
				<div class="v2-version-row${v.installed ? ' is-installed' : ''}" role="row" data-version-row-id="${esc(v.id)}">
					<div class="v2-row-primary">
						<span class="v2-row-name v2-mono">${esc(v.id)}</span>
						<span class="v2-row-sub">${esc(core.versionTypeLabel(v.type))}${v.releaseTime ? ' · ' + esc(v.releaseTime) : ''}</span>
					</div>
					<span class="v2-cell-muted v2-mono v2-num" role="gridcell">${esc(v.sizeText || '—')}</span>
					<span class="v2-version-progress" role="gridcell" data-version-progress="${esc(v.id)}">${task ? renderInlineProgress(task) : ''}</span>
					<span class="v2-cell-right" role="gridcell">
						${v.installed
							? '<span class="v2-chip is-ok">已安装</span>'
							: `<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" data-version-install="${esc(v.id)}">安装</button>`}
					</span>
				</div>`;
		}).join('');

		const listBody = (STATE.versionsLoading || STATE.versionsError || !list.length)
			? stateBlock({
				loading: STATE.versionsLoading,
				error: STATE.versionsError,
				count: list.length,
				loadingTitle: '正在读取版本清单…',
				loadingDesc: '本地已安装版本与远程版本清单会一起返回。',
				emptyIcon: 'download',
				emptyTitle: '没有匹配的版本',
				emptyDesc: '把类型切回「正式版」，或关掉「隐藏已安装」再筛一次。',
				retryAction: 'retry-versions',
				retryLabel: '重新读取',
				actionAction: 'retry-versions',
				actionLabel: '重新读取',
			})
			: rows;

		stage.innerHTML = `
			<section class="v2-view" id="v2DownloadsView" aria-label="版本下载">
				${viewHead('版本下载', '正式版 / 快照筛选、行内一键安装；任务队列与磁盘缓存在右侧可折叠边栏。', `
					<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2DownloadsRefresh" type="button">刷新</button>`)}
				<div class="v2-dl-split">
					<div class="v2-workpane">
						<div class="v2-filter-bar" role="group" aria-label="版本筛选">
							<div class="v2-seg" role="group" aria-label="版本类型">
								<button type="button" data-version-type="release" aria-pressed="${f.type === 'release'}">正式版</button>
								<button type="button" data-version-type="snapshot" aria-pressed="${f.type === 'snapshot'}">快照</button>
								<button type="button" data-version-type="all" aria-pressed="${f.type === 'all'}">全部</button>
							</div>
							<label class="v2-search v2-filter-search">
								${ico('search', true)}
								<input id="v2VersionSearch" type="search" value="${esc(f.q)}" placeholder="按版本号筛选…" aria-label="筛选版本号">
							</label>
							<div class="v2-version-toggle">
								<button class="v2-switch" id="v2VersionInstalledOnly" type="button" role="switch" aria-checked="${f.installedOnly ? 'true' : 'false'}" data-version-switch="installedOnly" aria-label="隐藏已安装版本"></button>
								<span class="v2-cell-muted">隐藏已安装</span>
							</div>
							<span class="v2-chip"><span class="v2-num">${list.length}</span> 个版本</span>
						</div>
						<div class="v2-table-wrap" role="grid" aria-label="版本列表" tabindex="0">
							<div class="v2-version-head" role="row">
								<span role="columnheader">版本</span>
								<span role="columnheader">体积</span>
								<span role="columnheader">安装进度</span>
								<span class="v2-cell-right" role="columnheader">操作</span>
							</div>
							${listBody}
						</div>
					</div>
					<aside class="v2-dl-aside${STATE.dlAsideOpen ? '' : ' is-collapsed'}" id="v2DlAside" aria-label="任务队列与磁盘缓存">
						<div class="v2-dl-aside-head">
							<button class="v2-dl-aside-toggle" id="v2DlAsideToggle" type="button" aria-expanded="${STATE.dlAsideOpen ? 'true' : 'false'}" aria-controls="v2DlAsideBody">
								${ico('chevron-right', true)}
								<span>任务队列</span>
							</button>
						</div>
						<div class="v2-dl-aside-body" id="v2DlAsideBody">
							<div class="v2-dl-queue-summary" id="v2DlQueueSummary">${renderQueueSummary()}</div>
							<div class="v2-dl-queue" id="v2DlQueue">${renderQueueRows()}</div>
							<section class="v2-dl-cache" id="v2DlCache" aria-label="磁盘缓存">
								<h2 class="v2-block-title">磁盘缓存</h2>
								${renderStorageBlock()}
							</section>
						</div>
					</aside>
				</div>
			</section>`;
	}

	async function installVersionById(versionId) {
		const inst = currentInstance();
		if (!inst) {
			toast('先在左侧选择一个实例');
			return;
		}
		try {
			if (!window.SG.api || typeof window.SG.api.downloadVersion !== 'function') {
				throw new Error('当前构建未提供版本下载接口');
			}
			await window.SG.api.downloadVersion(versionId, inst.id);
			toast('已提交安装：Minecraft ' + versionId + ' → ' + inst.name);
			await Promise.all([loadDownloads(), loadVersions()]);
			syncDownloadPolling();
			renderStage();
		} catch (err) {
			toast('提交安装失败：' + errText(err));
		}
	}

	/* ---------------- 皮肤 3D：2D 预览先行，three 打开本视图时按需加载，失败可点重试 ---------------- */

	function skinAccount() {
		const accounts = STATE.accounts || [];
		return accounts.find(a => a.id === STATE.skins.accountId) || accounts[0] || null;
	}

	function skinOptions() {
		const acc = skinAccount();
		return (acc && Array.isArray(acc.skins)) ? acc.skins : [];
	}

	function currentSkin() {
		const list = skinOptions();
		return list.find(s => s.id === STATE.skins.skinId) || list[0] || null;
	}

	function capeOptions() {
		const acc = skinAccount();
		return (acc && Array.isArray(acc.capes)) ? acc.capes : [];
	}

	function currentCape() {
		const list = capeOptions();
		return list.find(c => c.id === STATE.skins.capeId) || null;
	}

	function ensureSkinState() {
		const accounts = STATE.accounts || [];
		const s = STATE.skins;
		if (!s.accountId || !accounts.some(a => a.id === s.accountId)) {
			s.accountId = (accounts.find(a => a.selected) || accounts[0] || {}).id || null;
		}
		const skins = skinOptions();
		if (!s.skinId || !skins.some(x => x.id === s.skinId)) s.skinId = skins[0] ? skins[0].id : null;
		const skin = currentSkin();
		// 用户手动切换过模型就不再被皮肤自带 model 覆写（否则点「纤细」会被立刻改回经典）
		if (skin && !s.modelTouched) s.model = core.skinModelNormalize(skin.model || s.model);
	}

	/** 2D 回退预览：按皮肤配色画固定比例的方块人，任何环境都能画出来（不依赖 WebGL）。 */
	function paintSkin2d() {
		const canvas = $('#v2Skin2d');
		if (!canvas || typeof canvas.getContext !== 'function') return;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		const skin = currentSkin();
		const colors = core.skinPaletteColors(skin && skin.colors);
		const slim = core.skinModelNormalize(STATE.skins.model) === 'slim';
		const armW = slim ? 3 : 4;
		const W = canvas.width;
		const H = canvas.height;
		const unit = Math.min(W / 26, H / 34);
		const cx = W / 2;
		const top = (H - unit * 32) / 2;
		const block = (x, y, w, h, color) => {
			ctx.fillStyle = color;
			ctx.fillRect(Math.round(cx + x * unit), Math.round(top + y * unit), Math.round(w * unit), Math.round(h * unit));
		};
		ctx.clearRect(0, 0, W, H);
		block(-4, 0, 8, 8, colors.head);
		block(-4, 8, 8, 12, colors.body);
		block(-4 - armW, 8, armW, 12, colors.arm);
		block(4, 8, armW, 12, colors.arm);
		block(-4, 20, 4, 12, colors.leg);
		block(0, 20, 4, 12, colors.leg);
	}

	let threePromise = null;

	/** three 按需加载：先试动态 import（ESM 路径），失败回退 <script> 注入（UMD 全局构建）。 */
	function loadThreeLazy() {
		if (window.THREE && window.THREE.WebGLRenderer) return Promise.resolve(window.THREE);
		if (threePromise) return threePromise;
		threePromise = new Promise((resolve, reject) => {
			const fail = message => {
				threePromise = null;
				reject(new Error(message));
			};
			const viaScript = () => {
				const script = document.createElement('script');
				script.src = '../vendor/three.min.js';
				script.onload = () => {
					if (window.THREE && window.THREE.WebGLRenderer) resolve(window.THREE);
					else fail('three 已下载但未暴露 WebGLRenderer');
				};
				script.onerror = () => fail('three 脚本加载失败（离线或文件缺失）');
				document.head.appendChild(script);
			};
			// import() 在传统脚本里同样可用；文件是 UMD 全局构建，求值后挂到 window.THREE。
			import('../vendor/three.min.js').then(() => {
				if (window.THREE && window.THREE.WebGLRenderer) resolve(window.THREE);
				else viaScript();
			}, viaScript);
		});
		return threePromise;
	}

	function webglAvailable() {
		try {
			const canvas = document.createElement('canvas');
			return !!(canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl'));
		} catch (_) {
			return false;
		}
	}

	function queueSkin3d() {
		const s = STATE.skins;
		if (s.three === 'ready' || s.three === 'loading') return;
		// 先让 2D 预览上屏，再把 three 的加载排到下一个宏任务：不预加载，也不白屏。
		window.setTimeout(() => {
			if (STATE.activeView === 'skins') ensureSkin3d();
		}, 0);
	}

	async function ensureSkin3d() {
		const s = STATE.skins;
		if (s.three === 'ready' || s.three === 'loading') return;
		if (!webglAvailable()) {
			s.three = 'failed';
			s.error = '当前环境不支持 WebGL，已保留 2D 预览。';
			renderStage();
			return;
		}
		s.three = 'loading';
		s.error = null;
		renderStage();
		try {
			const THREE = await loadThreeLazy();
			if (!THREE || !THREE.WebGLRenderer) throw new Error('three 未暴露 WebGLRenderer');
			STATE.skins.three = 'ready';
			STATE.skins.error = null;
			renderStage();
		} catch (err) {
			STATE.skins.three = 'failed';
			STATE.skins.error = errText(err, 'three 加载失败，已回退到 2D 预览。');
			renderStage();
			toast('3D 预览不可用，已回退到 2D');
		}
	}

	function disposeSkinViewer() {
		if (STATE.skinViewer && typeof STATE.skinViewer.dispose === 'function') STATE.skinViewer.dispose();
		STATE.skinViewer = null;
	}

	/**
	 * 极简按需渲染的皮肤观察器：只在拖拽/缩放/换肤/换模型/尺寸变化时 render 一次，
	 * 不跑常驻 rAF 循环（空闲零动画，也不抢 GPU）。
	 */
	function createSkinViewer(host, THREE, options) {
		const opts = options || {};
		const colors = core.skinPaletteColors(opts.skin && opts.skin.colors);
		const slim = core.skinModelNormalize(opts.model) === 'slim';
		const armW = slim ? 3 : 4;

		const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
		renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
		renderer.setClearColor(0x000000, 0);
		const canvas = renderer.domElement;
		canvas.className = 'v2-skin-canvas';
		canvas.tabIndex = 0;
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '3D 皮肤预览：拖拽旋转、滚轮缩放、方向键旋转、Home 复位');
		host.appendChild(canvas);

		const scene = new THREE.Scene();
		const root = new THREE.Group();
		scene.add(root);
		const camera = new THREE.PerspectiveCamera(32, 1, 1, 900);
		camera.position.set(0, 17, 100);
		camera.lookAt(0, 16, 0);
		scene.add(camera);
		scene.add(new THREE.AmbientLight(0xffffff, 0.55));
		const keyLight = new THREE.DirectionalLight(0xffffff, 0.85);
		keyLight.position.set(70, 130, 180);
		scene.add(keyLight);
		const fillLight = new THREE.DirectionalLight(0xffffff, 0.4);
		fillLight.position.set(-90, 50, 130);
		scene.add(fillLight);

		const model = new THREE.Group();
		model.rotation.set(-0.06, 0.42, 0);
		root.add(model);
		const boxes = [];
		const addBox = (w, h, d, color, x, y, z) => {
			const mesh = new THREE.Mesh(
				new THREE.BoxGeometry(w, h, d),
				new THREE.MeshLambertMaterial({ color: new THREE.Color(color) })
			);
			mesh.position.set(x, y, z);
			model.add(mesh);
			boxes.push(mesh);
			return mesh;
		};
		addBox(8, 8, 8, colors.head, 0, 28, 0);
		addBox(8, 12, 4, colors.body, 0, 18, 0);
		addBox(armW, 12, 4, colors.arm, -(4 + armW / 2), 18, 0);
		addBox(armW, 12, 4, colors.arm, (4 + armW / 2), 18, 0);
		addBox(4, 12, 4, colors.leg, -2, 6, 0);
		addBox(4, 12, 4, colors.leg, 2, 6, 0);

		function render() {
			renderer.render(scene, camera);
		}

		function resize() {
			const w = host.clientWidth || 360;
			const h = host.clientHeight || 420;
			renderer.setSize(w, h, false);
			// setSize(updateStyle=false) 不改 CSS 尺寸：这里显式给宽高，避免按设备像素铺出画框。
			canvas.style.width = w + 'px';
			canvas.style.height = h + 'px';
			camera.aspect = w / Math.max(h, 1);
			camera.updateProjectionMatrix();
			render();
		}

		const listeners = [];
		const listen = (target, type, fn, extra) => {
			target.addEventListener(type, fn, extra);
			listeners.push([target, type, fn, extra]);
		};

		let dragging = false;
		let lastX = 0;
		let lastY = 0;
		listen(canvas, 'pointerdown', e => {
			dragging = true;
			lastX = e.clientX;
			lastY = e.clientY;
			if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
		});
		listen(canvas, 'pointermove', e => {
			if (!dragging) return;
			root.rotation.y += (e.clientX - lastX) * 0.008;
			root.rotation.x = Math.max(-0.5, Math.min(0.5, root.rotation.x + (e.clientY - lastY) * 0.005));
			lastX = e.clientX;
			lastY = e.clientY;
			render();
		});
		const endDrag = () => { dragging = false; };
		listen(canvas, 'pointerup', endDrag);
		listen(canvas, 'pointercancel', endDrag);
		listen(canvas, 'wheel', e => {
			e.preventDefault();
			camera.position.z = Math.max(56, Math.min(180, camera.position.z + e.deltaY * 0.06));
			render();
		}, { passive: false });
		listen(canvas, 'keydown', e => {
			let used = true;
			if (e.key === 'ArrowLeft') root.rotation.y -= 0.12;
			else if (e.key === 'ArrowRight') root.rotation.y += 0.12;
			else if (e.key === 'ArrowUp') root.rotation.x = Math.max(-0.5, root.rotation.x - 0.08);
			else if (e.key === 'ArrowDown') root.rotation.x = Math.min(0.5, root.rotation.x + 0.08);
			else if (e.key === '+' || e.key === '=') camera.position.z = Math.max(56, camera.position.z - 6);
			else if (e.key === '-' || e.key === '_') camera.position.z = Math.min(180, camera.position.z + 6);
			else if (e.key === 'Home' || e.key === '0') { root.rotation.set(0, 0, 0); model.rotation.set(-0.06, 0.42, 0); camera.position.set(0, 17, 100); }
			else used = false;
			if (used) {
				e.preventDefault();
				camera.lookAt(0, 16, 0);
				render();
			}
		});

		let observer = null;
		if (typeof ResizeObserver === 'function') {
			observer = new ResizeObserver(resize);
			observer.observe(host);
		}
		resize();

		return {
			canvas: canvas,
			render: render,
			resize: resize,
			dispose: () => {
				listeners.forEach(x => x[0].removeEventListener(x[1], x[2], x[3]));
				if (observer) observer.disconnect();
				boxes.forEach(mesh => {
					if (mesh.geometry) mesh.geometry.dispose();
					if (mesh.material) mesh.material.dispose();
				});
				try { renderer.dispose(); } catch (_) { /* 忽略 */ }
				if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
			},
		};
	}

	function mountSkin3dIfReady() {
		const host = $('#v2SkinHost');
		if (!host) return;
		disposeSkinViewer();
		if (STATE.skins.three !== 'ready' || !window.THREE || !window.THREE.WebGLRenderer) return;
		try {
			STATE.skinViewer = createSkinViewer(host, window.THREE, {
				skin: currentSkin(),
				model: STATE.skins.model,
				cape: currentCape(),
			});
			host.hidden = false;
			const poster = $('#v2SkinPoster');
			if (poster) poster.hidden = true;
			const badge = $('#v2SkinBadge');
			if (badge) badge.textContent = '3D 预览';
		} catch (err) {
			STATE.skins.three = 'failed';
			STATE.skins.error = errText(err, '3D 渲染初始化失败，已回退到 2D 预览。');
			disposeSkinViewer();
			host.hidden = true;
		}
	}

	function renderSkinsView(stage) {
		ensureSkinState();
		const s = STATE.skins;
		const accounts = STATE.accounts || [];
		const skins = skinOptions();
		const capes = capeOptions();
		const statusText = s.three === 'ready'
			? '3D 预览已就绪（three 在打开本视图时按需加载，不预加载）'
			: s.three === 'loading'
				? '正在按需加载 three…'
				: s.three === 'failed'
					? (s.error || '3D 不可用，已回退到 2D 预览')
					: '未加载 three：先给 2D 预览，需要时再按需加载';

		stage.innerHTML = `
			<section class="v2-view v2-skins-view" id="v2SkinsView" aria-label="皮肤 3D">
				<div class="v2-skin-stage" id="v2SkinStage">
					<div class="v2-skin-poster" id="v2SkinPoster">
						<canvas id="v2Skin2d" class="v2-skin-canvas" width="256" height="384" role="img" aria-label="皮肤 2D 预览"></canvas>
						<span class="v2-skin-badge" id="v2SkinBadge">2D 预览</span>
					</div>
					<div class="v2-skin-host" id="v2SkinHost" hidden></div>
					<div class="v2-skin-stage-foot">
						<span class="v2-cell-muted" id="v2SkinStatus">${esc(statusText)}</span>
						<div class="v2-view-head-actions">
							<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" id="v2SkinLoad3d" ${s.three === 'loading' || s.three === 'ready' ? 'disabled' : ''}>加载 3D 预览</button>
							<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" id="v2SkinRetry" ${s.three === 'failed' ? '' : 'hidden'}>重试加载 3D</button>
						</div>
					</div>
				</div>
				<aside class="v2-skin-controls" aria-label="皮肤控制列">
					<label class="v2-filter-field is-stacked" for="v2SkinAccount">
						<span class="v2-filter-label">账户</span>
						<select class="v2-select v2-select-sm" id="v2SkinAccount" aria-label="选择账户">
							${accounts.map(a => `<option value="${esc(a.id)}"${a.id === s.accountId ? ' selected' : ''}>${esc(a.userName || a.name || a.id)}</option>`).join('') || '<option value="">没有账户</option>'}
						</select>
					</label>
					<div class="v2-skin-control-group">
						<h2 class="v2-skin-control-title">皮肤</h2>
						<div class="v2-skin-list" id="v2SkinList" role="listbox" aria-label="皮肤列表">
							${skins.map(x => `
								<button class="v2-skin-item${x.id === s.skinId ? ' is-selected' : ''}" type="button" role="option"
									aria-selected="${x.id === s.skinId ? 'true' : 'false'}" data-skin-id="${esc(x.id)}">
									<span class="v2-swatch-dot" style="background:${esc(core.skinPaletteColors(x.colors).body)}"></span>
									<span class="v2-row-name">${esc(x.name || '未命名皮肤')}</span>
								</button>`).join('') || '<div class="v2-empty-inline">该账户还没有皮肤缓存</div>'}
						</div>
					</div>
					<div class="v2-skin-control-group">
						<h2 class="v2-skin-control-title">模型</h2>
						<div class="v2-seg" role="group" aria-label="皮肤模型">
							<button type="button" data-skin-model="classic" aria-pressed="${s.model === 'classic'}">经典 4px</button>
							<button type="button" data-skin-model="slim" aria-pressed="${s.model === 'slim'}">纤细 3px</button>
						</div>
					</div>
					<div class="v2-skin-control-group">
						<h2 class="v2-skin-control-title">披风</h2>
						<div class="v2-skin-list" id="v2SkinCapes" role="listbox" aria-label="披风列表">
							<button class="v2-skin-item${s.capeId ? '' : ' is-selected'}" type="button" role="option"
								aria-selected="${s.capeId ? 'false' : 'true'}" data-cape-none="1">
								<span class="v2-row-name">不显示披风</span>
							</button>
							${capes.map(c => `
								<button class="v2-skin-item${c.id === s.capeId ? ' is-selected' : ''}" type="button" role="option"
									aria-selected="${c.id === s.capeId ? 'true' : 'false'}" data-cape-id="${esc(c.id)}">
									<span class="v2-row-name">${esc(c.alias || '披风 ' + c.id)}</span>
									${c.active ? '<span class="v2-chip">已装备</span>' : ''}
								</button>`).join('')}
						</div>
					</div>
					<p class="v2-skin-note" id="v2SkinNote">${esc(s.note || '披风只有拿到真实纹理才会挂到模型上；纹理取不到时明确提示，不用纯色块冒充。')}</p>
				</aside>
			</section>`;

		// 先画 2D（任何情况下都不白屏），再挂已经就绪的 3D。
		paintSkin2d();
		mountSkin3dIfReady();
	}

	/** 原地更新皮肤/披风/模型选中态与画布预览，不重建 .v2-skin-controls 与列表 DOM。 */
	function updateSkinSelectionInPlace() {
		const view = $('#v2SkinsView');
		if (!view) {
			renderStage();
			return;
		}
		const s = STATE.skins;
		core.syncRowSelection($$('#v2SkinList [data-skin-id]'), el => el.getAttribute('data-skin-id') === s.skinId);
		core.syncRowSelection($$('#v2SkinCapes [data-cape-id], #v2SkinCapes [data-cape-none]'), el => {
			if (el.hasAttribute('data-cape-none')) return !s.capeId;
			return el.getAttribute('data-cape-id') === s.capeId;
		});
		$$('[data-skin-model]').forEach(btn => {
			btn.setAttribute('aria-pressed', btn.getAttribute('data-skin-model') === s.model ? 'true' : 'false');
		});
		const noteEl = $('#v2SkinNote');
		if (noteEl) {
			noteEl.textContent = s.note || '披风只有拿到真实纹理才会挂到模型上；纹理取不到时明确提示，不用纯色块冒充。';
		}
		paintSkin2d();
		mountSkin3dIfReady();
	}

	/* ---------------- 游玩统计：等宽指标带 + CSS 柱图 + 实例排行 + 最近会话 ---------------- */

	function renderPlaytimeBody(agg) {
		const last = agg.lastSession;
		return `
			<div class="v2-metric-band" role="group" aria-label="游玩指标">
				<div class="v2-metric" data-metric="total">
					<span class="v2-metric-label">总时长</span>
					<span class="v2-metric-val v2-mono v2-num">${esc(core.formatPlaytime(agg.totalSeconds))}</span>
				</div>
				<div class="v2-metric" data-metric="count">
					<span class="v2-metric-label">启动次数</span>
					<span class="v2-metric-val v2-mono v2-num">${agg.playCount}</span>
				</div>
				<div class="v2-metric" data-metric="daily">
					<span class="v2-metric-label">日均（${agg.spanDays} 天）</span>
					<span class="v2-metric-val v2-mono v2-num">${esc(core.formatPlaytime(agg.dailySeconds))}</span>
				</div>
				<div class="v2-metric" data-metric="recent">
					<span class="v2-metric-label">最近一次</span>
					<span class="v2-metric-val v2-mono v2-num">${esc(last ? String(last.startedAt).replace('T', ' ').slice(0, 16) : '—')}</span>
				</div>
			</div>
			<div class="v2-play-body">
				<section class="v2-chart" aria-label="近 7 日游玩时长">
					<div class="v2-chart-head">
						<h2 class="v2-block-title">近 7 日</h2>
						<span class="v2-cell-muted">柱高按当日时长占比，不引图表库</span>
					</div>
					<div class="v2-bar-chart" role="img" aria-label="近 7 日游玩时长柱图">
						${agg.bars.map(b => `
							<div class="v2-bar" data-bar-day="${esc(b.day)}">
								<span class="v2-bar-track"><span class="v2-bar-fill" style="height:${b.height}%"></span></span>
								<span class="v2-bar-value v2-mono v2-num">${esc(b.seconds ? core.formatPlaytime(b.seconds) : '—')}</span>
								<span class="v2-bar-label v2-num">${esc(b.label)}</span>
							</div>`).join('')}
					</div>
				</section>
				<section class="v2-play-rank" aria-label="实例排行">
					<h2 class="v2-block-title">实例排行</h2>
					<div class="v2-table-wrap is-inner" role="grid" aria-label="实例排行表">
						<div class="v2-rank-head" role="row">
							<span role="columnheader">实例</span>
							<span role="columnheader">次数</span>
							<span class="v2-cell-right" role="columnheader">时长</span>
						</div>
						${agg.perInstance.map((p, i) => `
							<div class="v2-rank-row" role="row" data-rank-instance="${esc(p.id)}" data-rank-index="${i}">
								<span class="v2-row-primary">
									<span class="v2-row-name">${esc(p.name)}</span>
									<span class="v2-row-sub">第 <span class="v2-num">${i + 1}</span> 名</span>
								</span>
								<span class="v2-cell-muted v2-num">${p.playCount}</span>
								<span class="v2-cell-right v2-mono v2-num">${esc(core.formatPlaytime(p.seconds))}</span>
							</div>`).join('') || '<div class="v2-empty-inline">还没有实例时长数据</div>'}
					</div>
				</section>
				<section class="v2-play-sessions" aria-label="最近会话">
					<h2 class="v2-block-title">最近会话</h2>
					<div class="v2-table-wrap is-inner" role="grid" aria-label="最近会话表">
						<div class="v2-session-head" role="row">
							<span role="columnheader">实例</span>
							<span role="columnheader">开始</span>
							<span class="v2-cell-right" role="columnheader">时长</span>
						</div>
						${agg.sessions.map((x, i) => `
							<div class="v2-session-row" role="row" data-session-idx="${i}">
								<span class="v2-row-name">${esc(x.instanceName || '—')}</span>
								<span class="v2-cell-muted v2-mono v2-num">${esc(String(x.startedAt || '').replace('T', ' ').slice(0, 16))}</span>
								<span class="v2-cell-right v2-mono v2-num">${esc(x.seconds ? core.formatPlaytime(x.seconds) : '—')}</span>
							</div>`).join('') || '<div class="v2-empty-inline">还没有结束的会话记录</div>'}
					</div>
				</section>
			</div>`;
	}

	function renderPlaytimeView(stage) {
		const stats = STATE.stats;
		const agg = core.aggregatePlaytime(stats || {});
		const hasData = !!(stats && (agg.totalSeconds > 0 || agg.sessions.length));
		const body = (STATE.statsLoading || STATE.statsError || !hasData)
			? stateBlock({
				loading: STATE.statsLoading,
				error: STATE.statsError,
				count: hasData ? 1 : 0,
				loadingTitle: '正在汇总游玩时长…',
				loadingDesc: '统计来自本机启动记录与实例累计游戏时长。',
				emptyIcon: 'clock',
				emptyTitle: '还没有游玩记录',
				emptyDesc: '启动并游玩一次实例后，这里会出现总时长、近 7 日柱图、实例排行与最近会话。',
				retryAction: 'retry-stats',
				retryLabel: '重新统计',
				actionAction: 'goto-instances',
				actionLabel: '去实例工作台',
			})
			: renderPlaytimeBody(agg);

		stage.innerHTML = `
			<section class="v2-view" id="v2PlaytimeView" aria-label="游玩统计">
				${viewHead('游玩统计', '单行等宽指标带 + 近 7 日柱图 + 实例排行 + 最近会话，全部来自本机统计接口。', `
					<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2PlaytimeRefresh" type="button">刷新</button>`)}
				<div class="v2-play-wrap">${body}</div>
			</section>`;
	}

	/* ---------------- 资讯：干净阅读流 + 详情 + 白名单外链 ---------------- */

	function renderNewsItem(item) {
		const summary = item.text.length > 120 ? item.text.slice(0, 120) + '…' : item.text;
		return `
			<button class="v2-news-item" type="button" data-news-id="${esc(item.id)}" aria-label="打开资讯：${esc(item.title)}">
				<span class="v2-news-item-head">
					<span class="v2-news-title">${esc(item.title)}</span>
					<span class="v2-news-date v2-mono v2-num">${esc(item.date || '—')}</span>
				</span>
				<span class="v2-news-summary">${esc(summary)}</span>
				<span class="v2-news-foot">
					${item.category ? `<span class="v2-chip">${esc(item.category)}</span>` : ''}
					${item.linkOk && item.linkId ? '<span class="v2-chip is-accent">含站外链接</span>' : ''}
				</span>
			</button>`;
	}

	function renderNewsDetail(item) {
		const paragraphs = String(item.text || '').split(/\n+/).filter(p => p.trim().length);
		return `
			<article class="v2-news-detail" id="v2NewsDetail" aria-label="资讯详情">
				<div class="v2-news-detail-head">
					<button class="v2-btn v2-btn-ghost v2-btn-sm" type="button" id="v2NewsBack">← 返回列表</button>
					<span class="v2-news-date v2-mono v2-num">${esc(item.date || '—')}</span>
				</div>
				<h2 class="v2-news-detail-title">${esc(item.title)}</h2>
				<div class="v2-news-chips">
					${item.category ? `<span class="v2-chip">${esc(item.category)}</span>` : ''}
					${item.linkOk && item.linkId ? '<span class="v2-chip is-accent">外链已通过白名单</span>' : '<span class="v2-chip">无可用外链</span>'}
				</div>
				<div class="v2-news-body">
					${paragraphs.length ? paragraphs.map(p => `<p>${esc(p)}</p>`).join('') : '<p>这条资讯没有正文。</p>'}
				</div>
				<div class="v2-news-detail-foot">
					${item.linkOk && item.linkId
						? `<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" data-news-open-link="${esc(item.linkId)}">${ico('globe', true)}打开原文</button>`
						: '<span class="v2-cell-muted">该条资讯没有通过白名单校验的外链，只有本地正文。</span>'}
				</div>
			</article>`;
	}

	function renderNewsView(stage) {
		const n = STATE.news;
		const selected = n.items.find(it => it.id === n.selectedId) || null;
		const body = (n.loading || n.error || !n.items.length)
			? stateBlock({
				loading: n.loading,
				error: n.error,
				count: n.items.length,
				loadingTitle: '正在读取资讯…',
				loadingDesc: '优先读本地缓存，再按需向发布源校验。',
				emptyIcon: 'newspaper',
				emptyTitle: '还没有资讯',
				emptyDesc: '发布源暂时没有返回条目，可稍后刷新；界面不会用假图占位。',
				retryAction: 'retry-news',
				retryLabel: '重新加载资讯',
				actionAction: 'retry-news',
				actionLabel: '刷新资讯',
			})
			: (selected ? renderNewsDetail(selected) : n.items.map(renderNewsItem).join(''));

		stage.innerHTML = `
			<section class="v2-view" id="v2NewsView" aria-label="资讯">
				${viewHead('资讯', '干净阅读流：标题 / 时间 / 摘要；点开看详情，外链经白名单校验后打开。', `
					<span class="v2-cell-muted" id="v2NewsMeta">${esc(core.newsMetaText(n.meta))}</span>
					<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2NewsRefresh" type="button">刷新</button>`)}
				${n.notice ? `<p class="v2-field-hint" role="status">${esc(n.notice)}</p>` : ''}
				<div class="v2-news-stream" id="v2NewsStream">${body}</div>
			</section>`;
	}

	async function openNewsLinkById(linkId) {
		try {
			if (!window.SG.api || typeof window.SG.api.openNewsLink !== 'function') {
				throw new Error('当前构建未提供外链打开接口');
			}
			await window.SG.api.openNewsLink(linkId);
			STATE.news.notice = '已请求系统打开原文（外链由本机 opener 校验后打开）。';
		} catch (err) {
			STATE.news.notice = '打开原文失败：' + errText(err, '链接可能已失效');
		}
		renderStage();
	}

	/* ---------------- 全局设置：176px 轻目录 + 680px 单列，外观为第一项 ---------------- */

	/**
	 * 设置分组（UI 层）：core 提供 7 个基础分组，「存储与清理」由本层插入在「关于」之前。
	 * 这样 core 的分组表仍保持 v1.6.3 的 7 项语义，新增入口只在视图层表达。
	 */
	const STORAGE_SETTINGS_GROUP = Object.freeze({
		key: 'storage',
		label: '存储与清理',
		desc: '数据目录占用、可清理项与一键清理',
	});

	const ACCESSIBILITY_SETTINGS_GROUP = Object.freeze({
		key: 'accessibility',
		label: '辅助功能',
		desc: '字号缩放、界面密度、减少动效与高对比',
	});

	function settingsGroupsForUi() {
		const groups = core.settingsGroups();
		const about = groups.findIndex(g => g.key === 'about');
		const head = about >= 0 ? groups.slice(0, about) : groups;
		const tail = about >= 0 ? groups.slice(about) : [];
		return head.concat([STORAGE_SETTINGS_GROUP, ACCESSIBILITY_SETTINGS_GROUP]).concat(tail);
	}

	function renderSettingsView(stage) {
		const groups = settingsGroupsForUi();
		const key = groups.some(g => g.key === STATE.settingsGroup) ? STATE.settingsGroup : 'appearance';
		STATE.settingsGroup = key;
		const group = groups.find(g => g.key === key) || groups[0];
		const query = String(STATE.settingsSearch || '').trim().toLowerCase();
		const visibleGroups = query ? groups.filter(g => `${g.label} ${g.desc} ${g.key}`.toLowerCase().includes(query)) : groups;

		stage.innerHTML = `
			<div class="v2-set-shell" id="v2SettingsView">
				<nav class="v2-set-dir" aria-label="设置目录">
					${visibleGroups.map(g => `
						<button class="v2-set-dir-item${key === g.key ? ' is-active' : ''}" type="button"
							data-set-group-key="${g.key}"${key === g.key ? ' aria-current="true"' : ''}>
							<span>${esc(g.label)}</span>
						</button>`).join('')}
					${visibleGroups.length ? '' : '<div class="v2-field-hint" role="status">没有匹配的设置分组</div>'}
					<div class="v2-set-dir-foot">
						<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" id="v2BackToWorkspace">返回实例</button>
					</div>
				</nav>
				<div class="v2-set-detail">
					<div class="v2-settings-col">
						<h1 class="v2-settings-h1">${esc(group.label)}</h1>
						<p class="v2-settings-sub">${esc(group.desc)}</p>
						<div class="v2-toolbar" role="search"><div class="v2-toolbar-left"><input class="v2-input" id="v2SettingsSearch" type="search" placeholder="搜索设置分组" value="${esc(STATE.settingsSearch || '')}" aria-label="搜索设置分组"></div><div class="v2-toolbar-right"><button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" id="v2BtnClearSettingsSearch" ${query ? '' : 'disabled'}>清除搜索</button></div></div>
						${renderSettingsQuickCard()}
						${isFutureSchema() ? `<div class="v2-form-alert" role="alert" id="v2SchemaFutureBanner">配置来自更新版本的启动器（schemaVersion ${esc(String(STATE.configSchemaVersion))}，当前仅支持 ${esc(String(STATE.schemaVersion))}）。已启用只读保护：不会保存更改，请升级启动器后再修改设置。</div>` : ''}
						${STATE.settingsAlert ? `<div class="v2-form-alert" role="alert">${esc(STATE.settingsAlert)}</div>` : ''}
						${STATE.settingsSaved ? `<p class="v2-field-hint" role="status">${esc(STATE.settingsSaved)}</p>` : ''}
						${renderSettingsGroupBody(key)}
						<div class="v2-settings-actions">
							<button class="v2-btn v2-btn-primary" type="button" id="v2BtnSaveGlobal" ${STATE.settingsSaving || isFutureSchema() ? 'disabled' : ''}>
								${STATE.settingsSaving ? '正在保存…' : '保存设置'}
							</button>
						</div>
						${key === 'appearance' ? '<p class="v2-field-hint" data-appearance-save-hint="true">外观改动会作为「自定义预览」即时生效；点「保存设置」后写入配置，重启仍生效。</p>' : ''}
					</div>
				</div>
			</div>`;
	}

	/* ================= 存储与清理（t70） ================= */

	/** 字节 → 可读文本（<1 KB 也给整数，避免「0.0 MB」误导）。 */
	function storageBytes(bytes) {
		const n = Number(bytes) || 0;
		if (n < 1024) return n + " B";
		if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
		if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + " MB";
		return (n / (1024 * 1024 * 1024)).toFixed(2) + " GB";
	}

	/** 拉存储占用与可清理预览；失败保留旧数据并显示错误，不编造数字。 */
	async function loadStorageCleanup() {
		STATE.storageCleanupLoading = true;
		STATE.storageCleanupError = null;
		STATE.storageArm = false;
		renderStage();
		try {
			STATE.storageCleanup = await sgJson("/api/storage");
		} catch (err) {
			STATE.storageCleanupError = errText(err, "读取存储占用失败");
		} finally {
			STATE.storageCleanupLoading = false;
			renderStage();
		}
	}

	/** 清理：必须已在预览页且经过二次确认（storageArm）。 */
	async function runStorageCleanup() {
		const report = STATE.storageCleanup;
		const items = (report && Array.isArray(report.cleanupItems)) ? report.cleanupItems : [];
		if (!STATE.storageArm) {
			STATE.storageArm = true;
			renderStage();
			return;
		}
		STATE.storageArm = false;
		if (!items.length) { return; }
		try {
			const res = await sgJson("/api/storage/clean", {
				method: "POST",
				body: JSON.stringify({ items: items.map(i => i.id) })
			});
			toast("已清理 " + (res.files || 0) + " 个文件 · 释放 " + storageBytes(res.freed || 0));
		} catch (err) {
			toast("清理失败：" + errText(err));
		}
		await loadStorageCleanup();
	}

	function renderStorageGroup() {
		const report = STATE.storageCleanup;
		const cats = (report && Array.isArray(report.cleanupCategories)) ? report.cleanupCategories : [];
		const items = (report && Array.isArray(report.cleanupItems)) ? report.cleanupItems : [];
		const errorBlock = STATE.storageCleanupError
			? `<div class="v2-state is-error" role="alert"><h2 class="v2-state-title">无法读取存储占用</h2><p class="v2-state-desc">${esc(STATE.storageCleanupError)}</p></div>`
			: "";
		const catRows = cats.map(c => `
			<div class="v2-set-row" data-storage-cat="${esc(c.key)}">
				<div>
					<div class="v2-set-row-title">${esc(c.label)}</div>
					<div class="v2-set-row-desc v2-mono">${esc(c.files)} 个文件</div>
				</div>
				<span class="v2-chip v2-mono v2-num" data-storage-cat-bytes>${esc(storageBytes(c.bytes))}</span>
			</div>`).join("");
		const itemRows = items.length
			? items.map(i => `
				<div class="v2-set-row" data-cleanup-item="${esc(i.id)}">
					<div>
						<div class="v2-set-row-title v2-mono">${esc(i.id)}</div>
						<div class="v2-set-row-desc">${esc(i.reason)}</div>
					</div>
					<span class="v2-chip v2-mono v2-num" data-cleanup-item-bytes>${esc(storageBytes(i.bytes))}</span>
				</div>`).join("")
			: `<div class="v2-set-row" data-cleanup-empty="true"><div><div class="v2-set-row-title">没有可清理项</div><div class="v2-set-row-desc">当前只保留最新版本与上一版 UI、最新一个更新包，暂无堆积。</div></div></div>`;
		const totalBytes = Number(report && report.reclaimableBytes) || 0;
		const armLabel = STATE.storageArm
			? `确认清理 ${items.length} 项 · 释放 ${storageBytes(totalBytes)}`
			: `清理 ${items.length} 项 · 释放 ${storageBytes(totalBytes)}`;
		return `
			<div class="v2-set-group" data-set-group-body="storage">
				<div class="v2-set-row is-stacked">
					<div>
						<div class="v2-set-row-title">数据目录</div>
						<div class="v2-set-row-desc v2-mono" data-storage-root>${esc((report && report.dataRoot) || "读取中…")}</div>
					</div>
					<div class="v2-toolbar-right">
						<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2StorageRefresh" type="button" ${STATE.storageCleanupLoading ? "disabled" : ""}>刷新占用</button>
						<button class="v2-btn v2-btn-primary v2-btn-sm" id="v2StorageClean" type="button" ${items.length ? "" : "disabled"}>${esc(armLabel)}</button>
					</div>
				</div>
				${errorBlock}
				<div class="v2-set-row is-stacked">
					<div><div class="v2-set-row-title">各类目占用</div><div class="v2-set-row-desc">UI 版本 / 更新包 / Java 运行时 / 缓存 / 日志。游戏目录与存档不计入清理范围。</div></div>
				</div>
				${catRows || `<div class="v2-set-row"><div class="v2-set-row-desc">读取中…</div></div>`}
				<div class="v2-set-row is-stacked">
					<div><div class="v2-set-row-title">可清理项（预览）</div><div class="v2-set-row-desc">保留当前 UI 版本与至多 1 个上一版、最新 1 个更新包；过期日志只清 7 天前的。绝不触碰 .minecraft / 存档 / 模组 / 资源包 / 备份。</div></div>
					<span class="v2-chip v2-mono v2-num" data-cleanup-total>${esc(storageBytes(totalBytes))}</span>
				</div>
				${itemRows}
			</div>`;
	}

	function renderAccessibilityGroup() {
		const a = STATE.a11y;
		const fontBtn = (v, label) => `<button class="v2-btn ${a.fontScale === v ? 'v2-btn-primary' : 'v2-btn-secondary'} v2-btn-sm" type="button" data-a11y-font="${v}" aria-pressed="${a.fontScale === v}">${label}</button>`;
		const densityBtn = (v, label) => `<button class="v2-btn ${a.density === v ? 'v2-btn-primary' : 'v2-btn-secondary'} v2-btn-sm" type="button" data-a11y-density="${v}" aria-pressed="${a.density === v}">${label}</button>`;
		const sw = (field, label) => `<button class="v2-switch" type="button" role="switch" data-a11y-toggle="${field}" aria-checked="${a[field] ? 'true' : 'false'}" aria-label="${esc(label)}"></button>`;
		return `
			<div class="v2-set-group" data-set-group-body="accessibility">
				<div class="v2-set-row is-nested">
					<div><div class="v2-set-row-title">字号缩放</div><div class="v2-set-row-desc">默认 100%；只缩放启动器界面文字，不修改游戏或系统设置。</div></div>
					<div class="v2-set-control">${fontBtn(100, '100%')}${fontBtn(112, '112%')}${fontBtn(125, '125%')}</div>
				</div>
				<div class="v2-set-row is-nested">
					<div><div class="v2-set-row-title">界面密度</div><div class="v2-set-row-desc">紧凑密度会收窄侧栏、检查器与顶栏高度，适合小屏幕。</div></div>
					<div class="v2-set-control">${densityBtn('comfortable', '舒适')}${densityBtn('compact', '紧凑')}</div>
				</div>
				<div class="v2-set-row is-nested">
					<div><div class="v2-set-row-title">减少动效</div><div class="v2-set-row-desc">关闭启动器界面动画与过渡；系统「减少动态效果」偏好仍独立生效。</div></div>
					<div class="v2-set-control">${sw('reduceMotion', '减少动效')}</div>
				</div>
				<div class="v2-set-row is-nested">
					<div><div class="v2-set-row-title">高对比文本与边框</div><div class="v2-set-row-desc">提高文本、边框与焦点环对比度；跟随当前深浅主题。</div></div>
					<div class="v2-set-control">${sw('highContrast', '高对比文本与边框')}</div>
				</div>
				<p class="v2-field-hint">偏好保存在本机启动器界面存储中，立即生效；不会上传或写入游戏实例配置。</p>
			</div>`;
	}

	function renderSettingsQuickCard() {
		const cfg = STATE.config || {};
		const java = Array.isArray(STATE.java) ? STATE.java : [];
		const javaText = java.length ? `${java.length} 个 Java · ${java[0].versionText || java[0].versionMajor || '可用'}` : '未检测到 Java';
		const dsKey = String(cfg.downloadSource || 'official');
		const dsText = (dsKey === 'official' ? '官方源' : dsKey) + (cfg.useMirror ? ' · 镜像回退开' : '');
		const themeText = core.themePillLabel(STATE.themeOverride, cfg);
		const update = STATE.updateStatus;
		const updateText = update && update.latestVersion ? `最新 ${update.latestVersion}` : '未检查';
		const account = STATE.accounts.find(a => a.selected) || STATE.accounts[0];
		const accountText = (account && (account.userName || account.name)) || cfg.playerName || '未设置';
		const memText = cfg.useAutoMemory ? '自动内存' : `${Number(cfg.maxMemoryMb) || 4096} MB`;
		const rows = [
			['java', 'Java 运行时', javaText, 'performance'],
			['download', '下载源', dsText, 'download'],
			['theme', '主题外观', themeText, 'appearance'],
			['update', '更新状态', updateText, 'update'],
			['account', '玩家账号', accountText, 'account'],
			['memory', '内存分配', memText, 'performance'],
		];
		return `<section class="v2-set-group" id="v2SettingsQuick" data-set-group-body="quick" aria-label="常用设置">
			<div class="v2-set-row"><div><div class="v2-set-row-title">常用设置</div><div class="v2-set-row-desc">首屏只列最常用的 6 项；完整设置按左侧分组或上方搜索查看。</div></div><span class="v2-chip">渐进披露</span></div>
			${rows.map(([key, label, value, target]) => `<div class="v2-set-row is-nested" data-quick-summary="${key}">
				<div><div class="v2-set-row-title">${esc(label)}</div><div class="v2-set-row-desc" data-quick-value="${key}">${esc(value)}</div></div>
				<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" data-quick-jump="${target}" aria-label="打开${esc(label)}设置">调整</button>
			</div>`).join('')}
		</section>`;
	}

	function renderSettingsGroupBody(key) {
		if (key === 'appearance') return renderAppearanceGroup();
		if (key === 'account') return renderAccountGroup();
		if (key === 'download') return renderDownloadGroup();
		if (key === 'performance') return renderPerformanceGroup();
		if (key === 'network') return renderNetworkGroup();
		if (key === 'update') return renderUpdateGroup();
		if (key === 'storage') return renderStorageGroup();
		if (key === 'accessibility') return renderAccessibilityGroup();
		return renderAboutGroup();
	}

	function renderAppearanceGroup() {
		const effective = getEffectiveThemeInput();
		const derived = window.PGSystemTheme.deriveAccentTokens(effective.accent, effective.variant);
		const os = STATE.osSystemTheme || window.PGSystemTheme.detectBrowserFallback();
		const isSystem = STATE.themeOverride.mode === 'system';
		return `
			<div class="v2-set-group" data-set-group-body="appearance">
				<div class="v2-set-row">
					<div>
						<div class="v2-set-row-title">当前检测到的操作系统外观</div>
						<div class="v2-set-row-desc v2-mono">模式：${os.variant === 'light' ? '浅色' : '深色'} · 主题色：${esc(os.accent)} · 来源：${esc(os.source)}</div>
					</div>
					<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2BtnResetSystemTheme" type="button" ${isSystem ? 'disabled' : ''}>恢复跟随系统</button>
				</div>
				<div class="v2-set-row">
					<div>
						<div class="v2-set-row-title">明暗模式</div>
						<div class="v2-set-row-desc">默认「跟随系统」；手动锁定只影响启动器界面，不改系统设置。</div>
					</div>
					<div class="v2-seg" role="group" aria-label="明暗模式">
						<button type="button" data-set-mode="system" aria-pressed="${isSystem}">跟随系统</button>
						<button type="button" data-set-mode="dark" aria-pressed="${!isSystem && effective.variant === 'dark'}">深色</button>
						<button type="button" data-set-mode="light" aria-pressed="${!isSystem && effective.variant === 'light'}">浅色</button>
					</div>
				</div>
				<div class="v2-set-row is-stacked">
					<div>
						<div class="v2-set-row-title">强调色预览（模拟切换不同 Windows 系统主题色）</div>
						<div class="v2-set-row-desc">对比度实测：主按钮 ${derived.metrics.buttonContrast}:1 · 强调文字 ${derived.metrics.textOnCanvasContrast}:1（均 ≥ 4.5:1）</div>
					</div>
					<div class="v2-swatch-row">
						${PRESET_SYSTEM_ACCENTS.map(p => {
							const active = effective.accent.toUpperCase() === p.hex.toUpperCase();
							return `
								<button class="v2-swatch-btn" type="button" data-set-accent="${p.hex}" aria-pressed="${active}">
									<span class="v2-swatch-dot" style="background:${p.hex}"></span>
									<span>${p.name}</span>
								</button>`;
						}).join('')}
					</div>
				</div>
			</div>`;
	}

	function renderAccountReloginBox() {
		const r = STATE.accountRelogin;
		if (!r) return '';
		const target = STATE.accounts.find(a => a.id === r.accountId);
		const label = target ? (target.userName || target.name || r.accountId) : r.accountId;
		const link = r.verificationUriComplete || r.verificationUri || '';
		return `<div class="v2-update-panel v2-support-panel" id="v2AccountRelogin" role="status" data-account-relogin="${esc(r.accountId)}" data-account-relogin-code="${esc(r.userCode || '')}">
			<div class="v2-update-panel-head"><span class="v2-update-panel-title">重新登录微软账号：${esc(label)}</span><span class="v2-chip">保留账号与存档</span></div>
			<p class="v2-field-hint">请在浏览器打开验证页并输入下方设备码；授权完成后回到这里检查状态。不会删除账号、存档或缓存文件。</p>
			<p>设备码：<strong class="v2-mono" data-account-relogin-usercode="true">${esc(r.userCode || '')}</strong></p>
			<p class="v2-field-hint">验证地址：<span class="v2-mono">${esc(r.verificationUri || '')}</span></p>
			${r.message ? `<p class="v2-field-hint" role="status">${esc(r.message)}</p>` : ''}
			<div class="v2-dock-pop-actions">
				<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" data-account-relogin-open="true" ${link ? '' : 'disabled'}>打开验证页</button>
				<button class="v2-btn v2-btn-primary v2-btn-sm" type="button" data-account-relogin-check="true" ${r.checking ? 'disabled' : ''}>${r.checking ? '检查中…' : '我已完成授权，检查状态'}</button>
				<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" data-account-relogin-cancel="true">取消</button>
			</div>
		</div>`;
	}

	function renderAccountGroup() {
		const cfg = STATE.config || {};
		const accounts = STATE.accounts || [];
		return `
			<div class="v2-set-group" data-set-group-body="account">
				${renderAccountReloginBox()}
				<div class="v2-set-row">
					<div>
						<div class="v2-set-row-title">玩家名</div>
						<div class="v2-set-row-desc">离线账户与部分整合包会读取该名称；保存即写入全局配置。</div>
					</div>
					<div class="v2-set-control">
						<input class="v2-input" id="v2SetPlayerName" data-global-field="playerName" type="text" value="${esc(cfg.playerName || '')}" aria-label="玩家名">
					</div>
				</div>
				<div class="v2-set-row">
					<div>
						<div class="v2-set-row-title">已登录账户</div>
						<div class="v2-set-row-desc">来自本机账户列表；登录与切换仍在账号入口完成。</div>
					</div>
					<span class="v2-chip"><span class="v2-num">${accounts.length}</span> 个</span>
				</div>
				${accounts.map(a => {
					const session = a.session || null;
					const sessionState = session ? String(session.state || 'unknown') : 'unknown';
					const warn = ['needs_relogin', 'expired_refreshable', 'third_party_incomplete', 'access_expiring_relogin'].includes(sessionState);
					const scope = [];
					if (session && session.canLaunchOnline) scope.push('可在线启动');
					if (session && session.canLaunchOffline) scope.push('可离线启动');
					if (session && session.canRefresh) scope.push('可刷新会话');
					if (session && session.canRelogin) scope.push('可重新登录');
					const next = session && session.nextAction ? ` · 下一步：${esc(session.nextAction)}` : '';
					return `
					<div class="v2-set-row is-nested" data-account-id="${esc(a.id || '')}" data-account-session="${esc(sessionState)}" data-account-session-label="${esc(session ? session.label || '' : '')}" data-account-next-action="${esc(session && session.nextAction ? session.nextAction : '')}">
						<div>
							<div class="v2-set-row-title">${esc(a.userName || a.name || '未命名账户')}</div>
							<div class="v2-set-row-desc v2-mono">${esc(a.type || 'offline')}${a.uuid ? ' · ' + esc(String(a.uuid).slice(0, 12)) : ''}</div>
							${session ? `<div class="v2-set-row-desc" data-account-session-summary="true"><span class="v2-chip${warn ? ' is-warn' : ' is-ok'}">${esc(session.label || sessionState)}</span> ${esc(session.summary || '')}${scope.length ? ' · 可用范围：' + esc(scope.join('、')) : ''}${next}</div>` : ''}
						</div>
						${session && session.canRefresh ? `<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" data-account-refresh="${esc(a.id || '')}" ${STATE.accountRefreshingId ? 'disabled' : ''}>${STATE.accountRefreshingId === a.id ? '刷新中…' : '刷新会话'}</button>` : ''}
						${a.type === 'microsoft' && session && session.state !== 'active' && session.state !== 'expiring' ? `<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" data-account-relogin-start="${esc(a.id || '')}" ${STATE.accountRelogin ? 'disabled' : ''}>重新登录</button>` : ''}
						${accounts.length > 1 ? `<button class="v2-btn v2-btn-danger-ghost v2-btn-sm" type="button" data-account-remove="${esc(a.id || '')}" ${STATE.accountRemovingId ? 'disabled' : ''}>${STATE.accountRemovingId === a.id ? '移除中…' : (STATE.pendingRemoveAccountId === a.id ? '再点一次确认移除' : '移除账号（保留存档）')}</button>` : ''}
						${a.selected ? '<span class="v2-chip is-accent">当前</span>' : ''}
					</div>`;
				}).join('') || '<div class="v2-empty-inline">还没有账户</div>'}
			</div>`;
	}

	function renderDownloadGroup() {
		const cfg = STATE.config || {};
		const cfKey = core.curseForgeKeyState(cfg.curseForgeApiKeySource, cfg.curseForgeApiKeyConfigured);
		const s = STATE.sources;
		const sources = (s && Array.isArray(s.sources)) ? s.sources : [];
		const sourcesBody = (STATE.sourcesLoading || STATE.sourcesError || !sources.length)
			? stateBlock({
				compact: true,
				loading: STATE.sourcesLoading,
				error: STATE.sourcesError,
				count: sources.length,
				loadingTitle: '正在测速下载源…',
				loadingDesc: '逐一请求官方源与镜像，返回真实延迟。',
				emptyIcon: 'globe',
				emptyTitle: '没有可用的下载源',
				emptyDesc: '测速接口没有返回任何来源，请检查网络后重试。',
				retryAction: 'retry-sources',
				retryLabel: '重新测速',
				actionAction: 'retry-sources',
				actionLabel: '重新测速',
			})
			: `<div class="v2-source-list" role="radiogroup" aria-label="下载源">
				${sources.map(src => {
					const selected = s && src.key === s.selected;
					const latency = Number(src.latencyMs);
					return `
						<button class="v2-source-row" type="button" role="radio" aria-checked="${selected ? 'true' : 'false'}"
							data-source-select="${esc(src.key)}">
							<span class="v2-row-primary">
								<span class="v2-row-name">${esc(src.name)}</span>
								<span class="v2-row-sub v2-mono">${esc(src.baseUrl)}</span>
							</span>
							<span class="v2-cell-muted v2-mono v2-num">${Number.isFinite(latency) && latency >= 0 ? esc(Math.round(latency) + ' ms') : '未测速'}</span>
							${selected
								? '<span class="v2-chip is-accent">在用</span>'
								: `<span class="v2-chip${src.available ? '' : ' is-warn'}">${src.available ? '可用' : '不可用'}</span>`}
						</button>`;
				}).join('')}
			</div>`;
		return `
			<div class="v2-set-group" data-set-group-body="download">
				<div class="v2-set-row is-stacked">
					<div>
						<div class="v2-set-row-title">下载源</div>
						<div class="v2-set-row-desc">点一行即立即切换并保存（POST /api/sources/select）。</div>
					</div>
					${sourcesBody}
				</div>
				<div class="v2-set-row">
					<div>
						<div class="v2-set-row-title">使用镜像</div>
						<div class="v2-set-row-desc">镜像仅在官方源不可达时作为回退使用。</div>
					</div>
					<button class="v2-switch" type="button" role="switch" data-global-switch data-global-field="useMirror" aria-checked="${cfg.useMirror ? 'true' : 'false'}" aria-label="使用镜像"></button>
				</div>
				<div class="v2-set-row is-stacked" data-settings-section="curseforge-key" data-curseforge-key-source="${esc(cfKey.source)}">
					<div>
						<div class="v2-set-row-title">CurseForge API Key</div>
						<div class="v2-set-row-desc">${esc(cfKey.label)}「发现资源」里 CurseForge 模组搜索必须带 Key，Modrinth 不需要。</div>
					</div>
					<div class="v2-set-control">
						<input class="v2-input" id="v2SetCurseForgeKey" data-global-field="curseForgeApiKey" type="password" value="" autocomplete="off"
							placeholder="${esc(cfKey.placeholder)}" aria-label="CurseForge API Key">
						<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" id="v2BtnClearCurseForgeKey" data-curseforge-clear="true"
							${cfKey.canClear ? '' : 'disabled'}
							title="${esc(cfKey.canClear ? '清除本机保存的 CurseForge Key' : '当前 Key 来自内置或环境变量，本界面无法清除')}">清除已保存的 Key</button>
					</div>
					<p class="v2-field-hint" role="status">填完点下方「保存」即写入并立即生效；留空表示保持不变。免费申请地址：curseforge.com/account/api-keys。</p>
				</div>
			</div>`;
	}

	function renderPerformanceGroup() {
		const cfg = STATE.config || {};
		const auto = !!cfg.useAutoMemory;
		const mem = core.memoryRange();
		const memValue = Number(cfg.maxMemoryMb) || 4096;
		return `
			<div class="v2-set-group" data-set-group-body="performance">
				<div class="v2-set-row is-stacked">
					<div>
						<div class="v2-set-row-title">内存分配</div>
						<div class="v2-set-row-desc">默认 4 GB；自动内存由启动器按实例模组与系统内存推荐。</div>
					</div>
					<div class="v2-set-control">
						<button class="v2-switch" type="button" role="switch" data-global-switch data-global-field="useAutoMemory" aria-checked="${auto ? 'true' : 'false'}" aria-label="自动内存"></button>
						<span class="v2-cell-muted">自动内存</span>
						<span class="v2-mono v2-num v2-field-value" id="v2SetGlobalMemoryVal">${esc(auto ? '自动' : core.memoryGbText(memValue))}</span>
					</div>
					<input class="v2-range" id="v2SetGlobalMemory" data-global-field="maxMemoryMb" type="range"
						min="${mem.min}" max="${mem.max}" step="${mem.step}" value="${memValue}"
						aria-label="全局内存分配（MB）"${auto ? ' disabled' : ''}>
				</div>
				<div class="v2-set-row">
					<div>
						<div class="v2-set-row-title">窗口尺寸</div>
						<div class="v2-set-row-desc">新建实例与未单独设置窗口尺寸的实例使用该值。</div>
					</div>
					<div class="v2-set-control">
						<input class="v2-input v2-input-num" data-global-field="windowWidth" type="number" min="${core.WINDOW_MIN_W}" max="${core.WINDOW_MAX_W}" value="${Number(cfg.windowWidth) || 1280}" aria-label="窗口宽度">
						<span class="v2-cell-muted">×</span>
						<input class="v2-input v2-input-num" data-global-field="windowHeight" type="number" min="${core.WINDOW_MIN_H}" max="${core.WINDOW_MAX_H}" value="${Number(cfg.windowHeight) || 720}" aria-label="窗口高度">
					</div>
				</div>
				<div class="v2-set-row">
					<div>
						<div class="v2-set-row-title">启动时最小化</div>
						<div class="v2-set-row-desc">游戏启动后把启动器窗口最小化到任务栏。</div>
					</div>
					<button class="v2-switch" type="button" role="switch" data-global-switch data-global-field="minimizeOnLaunch" aria-checked="${cfg.minimizeOnLaunch ? 'true' : 'false'}" aria-label="启动时最小化"></button>
				</div>
				<div class="v2-set-row">
					<div>
						<div class="v2-set-row-title">游戏退出后关闭启动器</div>
						<div class="v2-set-row-desc">只在游戏进程正常退出时生效。</div>
					</div>
					<button class="v2-switch" type="button" role="switch" data-global-switch data-global-field="autoCloseOnExit" aria-checked="${cfg.autoCloseOnExit ? 'true' : 'false'}" aria-label="游戏退出后关闭启动器"></button>
				</div>
			</div>`;
	}

	function renderNetworkGroup() {
		const cfg = STATE.config || {};
		return `
			<div class="v2-set-group" data-set-group-body="network">
				<div class="v2-set-row">
					<div>
						<div class="v2-set-row-title">启用 HTTP 代理</div>
						<div class="v2-set-row-desc">只影响启动器自身的下载与接口请求，不改系统代理。</div>
					</div>
					<button class="v2-switch" type="button" role="switch" data-global-switch data-global-field="proxyEnabled" aria-checked="${cfg.proxyEnabled ? 'true' : 'false'}" aria-label="启用 HTTP 代理"></button>
				</div>
				<div class="v2-set-row">
					<div>
						<div class="v2-set-row-title">代理地址</div>
						<div class="v2-set-row-desc">主机名或 IP；端口留 0 表示使用协议默认端口。</div>
					</div>
					<div class="v2-set-control">
						<input class="v2-input" data-global-field="proxyHost" type="text" value="${esc(cfg.proxyHost || '')}" placeholder="127.0.0.1" aria-label="代理主机">
						<input class="v2-input v2-input-num" data-global-field="proxyPort" type="number" min="0" max="65535" value="${Number(cfg.proxyPort) || 0}" aria-label="代理端口">
					</div>
				</div>
				<div class="v2-set-row">
					<div>
						<div class="v2-set-row-title">资讯图片 fake-ip 兼容</div>
						<div class="v2-set-row-desc">仅在 DNS 返回 fake-ip 导致新闻图片取不到时开启。</div>
					</div>
					<button class="v2-switch" type="button" role="switch" data-global-switch data-global-field="newsFakeIpCompat" aria-checked="${cfg.newsFakeIpCompat ? 'true' : 'false'}" aria-label="资讯图片 fake-ip 兼容"></button>
				</div>
				<div class="v2-set-row" data-settings-section="translation">
					<div>
						<div class="v2-set-row-title">启用模组中文化</div>
						<div class="v2-set-row-desc">优先命中内置离线词典（零网络）；未配置在线密钥时自动降级为仅词典模式，不会报错。</div>
					</div>
					<button class="v2-switch" type="button" role="switch" data-global-switch data-global-field="translationEnabled" aria-checked="${cfg.translationEnabled !== false ? 'true' : 'false'}" aria-label="启用模组中文化"></button>
				</div>
				<div class="v2-set-row">
					<div>
						<div class="v2-set-row-title">在线翻译服务商</div>
						<div class="v2-set-row-desc">选择「仅离线词典」时不发起任何翻译网络请求；启用百度翻译需填写 AppID 与密钥。</div>
					</div>
					<div class="v2-set-control">
						<select class="v2-select v2-select-sm" id="v2SetTranslationProvider" data-global-field="translationProvider" aria-label="在线翻译服务商">
							<option value="glossary"${(cfg.translationProvider || 'glossary') !== 'baidu' ? ' selected' : ''}>仅离线词典</option>
							<option value="baidu"${cfg.translationProvider === 'baidu' ? ' selected' : ''}>百度翻译 OPEN API</option>
						</select>
					</div>
				</div>
				<div class="v2-set-row is-stacked">
					<div>
						<div class="v2-set-row-title">百度翻译凭据（可选）</div>
						<div class="v2-set-row-desc">密钥仅存入本机安全凭据存储，不写入日志与配置文件；留空则仅使用离线词典。</div>
					</div>
					<div class="v2-set-control">
						<input class="v2-input" id="v2SetTranslationAppId" data-global-field="translationAppId" type="text" value="${esc(cfg.translationAppId || '')}" placeholder="百度翻译 AppID" aria-label="百度翻译 AppID">
						<input class="v2-input" id="v2SetTranslationApiKey" data-global-field="translationApiKey" type="password" value="" placeholder="${cfg.translationApiKeyConfigured ? '已配置密钥（留空保持不变）' : '百度翻译密钥（SecretKey）'}" aria-label="百度翻译密钥">
						<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2BtnTestTranslation" type="button" ${STATE.translationTesting ? 'disabled' : ''}>${STATE.translationTesting ? '测试中…' : '测试连接'}</button>
					</div>
					${STATE.translationTestStatus ? `<p class="${STATE.translationTestOk === false ? 'v2-form-alert' : 'v2-field-hint'}" id="v2TranslationTestStatus" role="status">${esc(STATE.translationTestStatus)}</p>` : ''}
				</div>
			</div>`;
	}

	function renderUpdateGroup() {
		const u = STATE.updateStatus;
		const chk = STATE.updateCheck || null;
		const fallbackVersion = chk ? String(chk.fallbackVersion || '') : '';
		const fallbackPage = chk ? String(chk.fallbackReleasePageUrl || chk.fallbackUrl || '') : '';
		const availableVersion = (chk && chk.updateAvailable)
			? String(chk.latestVersion || fallbackVersion || '')
			: '';
		// t97：主源不可靠时**不得**再说「当前已是最新版本」—— 那正是 v1.6.3 把用户锁死的原始故障表现。
		const unreliable = !!(chk && chk.sourceUnreliable);
		const unreliableText = unreliable
			? '更新源不可靠，已改用 GitHub 发布页'
				+ (chk.sourceUnreliableReason ? '（' + String(chk.sourceUnreliableReason) + '）' : '')
			: '';
		const channelRow = !chk ? '' : `
			<div class="v2-set-row is-stacked" data-update-channel="true">
				<div>
					<div class="v2-set-row-title">最近一次检查</div>
					<div class="v2-set-row-desc">来自本机 /api/update/check；主源给不出更高版本时自动回退到 GitHub Releases。</div>
				</div>
				${unreliable ? `<p class="v2-form-alert" data-update-source-warning="true" role="status">${esc(unreliableText)}</p>` : ''}
				${chk && chk.fromCache ? `<p class="v2-form-alert" data-update-cache="true" role="status">离线缓存：远端更新源暂不可达，当前显示 <span class="v2-mono">${esc(String(chk.cachedAt || '未知时间'))}</span> 保存的上次已验签清单；不代表当前在线，请恢复网络后重试。</p>` : ''}
				${availableVersion ? `<div class="v2-set-control" data-update-available="${esc(availableVersion)}">
					<span class="v2-mono v2-field-value">可用版本 ${esc(availableVersion)}</span>
					${fallbackPage ? `<a class="v2-btn v2-btn-secondary v2-btn-sm" data-update-github-link="true" href="${esc(fallbackPage)}" target="_blank" rel="noopener noreferrer">打开 GitHub 发布页</a>` : ''}
				</div>` : (unreliable ? '' : '<p class="v2-field-hint" data-update-uptodate="true">当前已是最新版本</p>')}
			</div>`;
		// R10：更新说明固定列出来源 tag / commit / SHA-256 与清单验签状态（仅真实验签成功的响应才带这些字段）。
		const provenanceRow = (chk && (chk.signatureVerified === true || chk.sha256 || chk.sourceCommit || chk.sourceTag)) ? `
			<div class="v2-set-row is-stacked" data-update-provenance="true">
				<div>
					<div class="v2-set-row-title">更新说明与来源</div>
					<div class="v2-set-row-desc">${esc(String(chk.notes || '本次检查没有返回更新说明。'))}</div>
				</div>
				<dl class="v2-kv-list">
					<div class="v2-kv-row"><dt>SHA-256</dt><dd class="v2-mono" data-update-sha256="true" title="${esc(String(chk.sha256 || ''))}">${esc(String(chk.sha256 || '未声明'))}</dd></div>
					<div class="v2-kv-row"><dt>来源 tag</dt><dd class="v2-mono" data-update-source-tag="true">${esc(String(chk.sourceTag || '未声明'))}</dd></div>
					<div class="v2-kv-row"><dt>来源 commit</dt><dd class="v2-mono" data-update-source-commit="true">${esc(String(chk.sourceCommit || '未声明'))}</dd></div>
					<div class="v2-kv-row"><dt>清单签名</dt><dd class="v2-mono" data-update-signature="true">${chk.signatureVerified === true ? '已验证 · ' + esc(String(chk.signatureKeyId || '未声明密钥')) : '未验证'}</dd></div>
				</dl>
			</div>` : '';
		const body = (STATE.updateStatusLoading || STATE.updateStatusError || !u)
			? stateBlock({
				compact: true,
				loading: STATE.updateStatusLoading,
				error: STATE.updateStatusError,
				count: u ? 1 : 0,
				loadingTitle: '正在读取更新状态…',
				emptyIcon: 'arrow-up-circle',
				emptyTitle: '没有更新信息',
				emptyDesc: '接口未返回更新状态；仍可点击「检查更新」重新查询。',
				retryAction: 'retry-update',
				retryLabel: '重新读取',
				actionAction: 'retry-update',
				actionLabel: '重新读取',
			})
			: `<dl class="v2-kv-list">
				<div class="v2-kv-row"><dt>当前版本</dt><dd class="v2-mono">${esc(String(STATE.version || ''))}</dd></div>
				<div class="v2-kv-row"><dt>可用版本</dt><dd class="v2-mono">${esc(String(u.version || u.latestVersion || '—'))}</dd></div>
				<div class="v2-kv-row"><dt>上次替换</dt><dd>${esc(u.lastApplyResult && u.lastApplyResult.state ? String(u.lastApplyResult.state) : '—')}</dd></div>
			</dl>
			<p class="v2-field-hint">${esc(u.trustNote || '更新包需通过签名校验后才会替换本地文件。')}</p>`;
		return `
			<div class="v2-set-group" data-set-group-body="update">
				<div class="v2-set-row is-stacked">
					<div>
						<div class="v2-set-row-title">更新状态</div>
						<div class="v2-set-row-desc">来自本机 /api/update；不会在后台自动安装。</div>
					</div>
				${body}
				</div>
				${channelRow}
				${provenanceRow}
				<div class="v2-set-row">
					<div>
						<div class="v2-set-row-title">检查更新</div>
						<div class="v2-set-row-desc">向发布源查询并保存结果，不在本次点击内替换文件。</div>
					</div>
					<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" id="v2BtnCheckUpdateNow">检查更新</button>
				</div>
				<div class="v2-set-row">
					<div>
						<div class="v2-set-row-title">离线更新缓存</div>
						<div class="v2-set-row-desc">清除本机上次已验签的更新清单缓存；不会删除已下载更新包、配置或存档。</div>
					</div>
					<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" id="v2BtnClearUpdateCache">清除离线缓存</button>
				</div>
			</div>`;
	}

	function renderAboutGroup() {
		const cfg = STATE.config || {};
		const inst = currentInstance();
		const runtime = (window.chrome && window.chrome.webview) ? 'WebView2 宿主' : '浏览器预览';
		return `
			<div class="v2-set-group" data-set-group-body="about">
				<dl class="v2-kv-list">
					<div class="v2-kv-row"><dt>启动器版本</dt><dd class="v2-mono">${esc(String(STATE.version || ''))}</dd></div>
					<div class="v2-kv-row"><dt>运行环境</dt><dd>${esc(runtime)}</dd></div>
					<div class="v2-kv-row"><dt>游戏目录</dt><dd class="v2-mono" title="${esc(cfg.gameDirectory || '')}">${esc(cfg.gameDirectory || '未设置')}</dd></div>
					<div class="v2-kv-row"><dt>当前实例目录</dt><dd class="v2-mono" title="${esc(inst && inst.gameDir ? inst.gameDir : '')}">${esc(inst && inst.gameDir ? inst.gameDir : '未返回')}</dd></div>
				</dl>
				<div class="v2-set-row">
					<div>
						<div class="v2-set-row-title">模组中文词典来源</div>
						<div class="v2-set-row-desc">部分社区映射来自 MC百科（mcmod.cn）分类页（https://www.mcmod.cn/class/category/1-1.html），按 CC BY-NC-SA 3.0 使用，抓取日期 2026-12-23；逐条页面 URL 见词典 provenance。内置词典离线可用，词典未命中时显示「暂无中文」。</div>
					</div>
					<span class="v2-chip">CC BY-NC-SA 3.0</span>
				</div>
				<div class="v2-settings-actions is-start">
					<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" id="v2BtnOpenLogsDir">打开日志目录</button>
					<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" id="v2BtnOpenInstanceDir">打开实例目录</button>
				</div>
			</div>`;
	}

	/** 读回当前分组下的全局字段（开关读 aria-checked，数字读 Number）。 */
	function readGlobalDraft() {
		const draft = Object.assign({}, STATE.config || {});
		$$('[data-global-field]').forEach(el => {
			const field = el.getAttribute('data-global-field');
			if (!field) return;
			if (el.getAttribute('role') === 'switch') {
				draft[field] = el.getAttribute('aria-checked') === 'true';
				return;
			}
			if (el.hasAttribute('data-global-switch')) {
				draft[field] = el.getAttribute('aria-checked') === 'true';
				return;
			}
			const type = String(el.getAttribute('type') || '').toLowerCase();
			draft[field] = type === 'number' || type === 'range' ? Number(el.value) || 0 : el.value;
		});
		return draft;
	}

	/** 清除本机保存的 CurseForge Key（只清 config 来源；内置/环境变量的 Key 不在这里动）。 */
	async function clearCurseForgeKey() {
		try {
			const res = await window.SG.api.updateConfig({ curseForgeApiKey: '' });
			const nextCfg = (res && res.config) ? res.config : Object.assign({}, STATE.config || {});
			nextCfg.curseForgeApiKeyConfigured = false;
			nextCfg.curseForgeApiKeySource = 'none';
			delete nextCfg.curseForgeApiKey;
			STATE.config = nextCfg;
			renderStage();
			toast('已清除 CurseForge API Key：CurseForge 搜索会提示缺 Key，Modrinth 不受影响');
		} catch (err) {
			toast('清除失败：' + errText(err, '配置接口拒绝了本次写入'));
		}
	}

	async function saveGlobalSettings() {
		const key = STATE.settingsGroup;
		const draft = readGlobalDraft();
		// 外观分组没有 DOM 字段承载主题覆盖（外观页直接改内存态），把内存态并入草稿，
		// 由纯函数归一成 appearance 补丁；仍然复用既有 saveGlobalSettings/updateConfig 路径。
		draft.appearance = STATE.themeOverride;
		const patch = core.settingsPatchFor(key, draft, STATE.config || {});
		if (!Object.keys(patch).length) {
			toast('这一组没有可保存的字段');
			return;
		}
		STATE.settingsSaving = true;
		STATE.settingsAlert = '';
		STATE.settingsSaved = '';
		renderStage();
		try {
			const res = await window.SG.api.updateConfig(patch);
			const nextCfg = (res && res.config) ? res.config : Object.assign({}, STATE.config || {}, patch);
			if (patch.translationApiKey) {
				nextCfg.translationApiKeyConfigured = true;
				delete nextCfg.translationApiKey;
			}
			STATE.config = nextCfg;
			// CurseForge Key 与翻译密钥同口径：写回后只留「已配置 + 来源」，Key 本身不留在内存态。
			if (patch.curseForgeApiKey) {
				STATE.config.curseForgeApiKeyConfigured = true;
				STATE.config.curseForgeApiKeySource = 'config';
				delete STATE.config.curseForgeApiKey;
			}
			STATE.settingsSaving = false;
			STATE.settingsSaved = '已保存并生效：' + Object.keys(patch)
				.filter(k => k !== 'translationApiKey' && k !== 'curseForgeApiKey')
				.concat(patch.translationApiKey ? ['translationApiKey(已加密存储)'] : [])
				.concat(patch.curseForgeApiKey ? ['curseForgeApiKey(已加密存储)'] : [])
				.join('、');
			renderAccount();
			renderStage();
			// 保存成功后胶囊从「自定义预览」变为「外观：…（已保存）」
			applyThemeNow();
			toast('全局设置已保存');
		} catch (err) {
			STATE.settingsSaving = false;
			STATE.settingsAlert = '保存失败：' + errText(err, '配置接口拒绝了本次写入');
			renderStage();
			toast('保存失败：' + errText(err));
		}
	}

	async function testTranslationConnection() {
		if (STATE.translationTesting) return;
		const draft = readGlobalDraft();
		STATE.translationTesting = true;
		STATE.translationTestStatus = '正在测试翻译连接…';
		STATE.translationTestOk = null;
		renderStage();
		try {
			const res = await sgJson('/api/translate/test', {
				method: 'POST',
				body: JSON.stringify({
					provider: draft.translationProvider || 'glossary',
					appId: String(draft.translationAppId || '').trim(),
					apiKey: String(draft.translationApiKey || '').trim(),
				}),
			});
			STATE.translationTestOk = !!(res && res.ok);
			STATE.translationTestStatus = (res && res.message) || (STATE.translationTestOk ? '连接成功' : '未配置在线密钥，仅词典模式可用');
		} catch (err) {
			STATE.translationTestOk = false;
			STATE.translationTestStatus = '测试失败：' + errText(err, '无法连接翻译服务');
		} finally {
			STATE.translationTesting = false;
			renderStage();
		}
	}

	async function selectDownloadSource(key) {
		try {
			if (!window.SG.api || typeof window.SG.api.selectSource !== 'function') {
				throw new Error('当前构建未提供下载源切换接口');
			}
			const res = await window.SG.api.selectSource(key);
			if (res && res.ok === false) throw new Error(res.message || '切换被拒绝');
			STATE.settingsSaved = '下载源已切换为 ' + key + '（已写入配置）';
			await loadSources();
			toast('已切换下载源：' + key);
		} catch (err) {
			STATE.settingsAlert = '切换下载源失败：' + errText(err);
			renderStage();
			toast('切换下载源失败：' + errText(err));
		}
	}

	async function runTaskAction(action, taskId) {
		const fn = { pause: 'pauseDownload', resume: 'resumeDownload', retry: 'retryDownload' }[action];
		if (!fn || !window.SG.api || typeof window.SG.api[fn] !== 'function') {
			toast('当前构建未提供任务操作接口');
			return;
		}
		try {
			await window.SG.api[fn](taskId);
			await loadDownloads();
			syncDownloadPolling();
			renderStage();
		} catch (err) {
			toast('任务操作失败：' + errText(err));
		}
	}

	async function cleanDownloadCache() {
		try {
			if (!window.SG.api || typeof window.SG.api.cleanStorage !== 'function') {
				throw new Error('当前构建未提供缓存清理接口');
			}
			const res = await window.SG.api.cleanStorage(['cache']);
			toast(res && res.ok === false ? '清理失败' : '已清理下载缓存' + (res && res.freed ? '：' + core.formatBytes(res.freed) : ''));
			await loadStorage();
			renderStage();
		} catch (err) {
			toast('清理缓存失败：' + errText(err));
		}
	}

	async function checkUpdateNow() {
		try {
			if (!window.SG.api || typeof window.SG.api.checkUpdate !== 'function') {
				throw new Error('当前构建未提供更新检查接口');
			}
			const res = await window.SG.api.checkUpdate();
			STATE.updateCheck = res || null;
			// t97：主源不可靠时提示改走 GitHub 发布页，**不得**再宣称「当前已是最新版本」。
			if (res && res.fromCache) {
				toast('远端更新源不可达：显示离线缓存清单（' + String(res.cachedAt || '未知时间') + '）' + (res.updateAvailable ? '，可用版本 ' + String(res.latestVersion || res.fallbackVersion || '') : ''));
			} else if (res && res.updateAvailable) {
				toast('发现新版本：' + (res.latestVersion || res.fallbackVersion || ''));
			} else if (res && res.sourceUnreliable) {
				toast('更新源不可靠，已改用 GitHub 发布页' + (res.fallbackVersion ? '：' + res.fallbackVersion : ''));
			} else if (res && res.error) {
				toast('检查更新失败：' + String(res.error));
			} else {
				toast('当前已是最新版本（检查结果来自发布源）');
			}
			await loadUpdateStatus();
			renderStage();
		} catch (err) {
			toast('检查更新失败：' + errText(err));
		}
	}

	/** 后端没有「运行中内存/时长」字段时的统一占位（07 之后的字面约定，禁止伪造 0 或配置值）。 */
	const RUNNING_UNKNOWN = '未取到';

	/* ===== W2-1 任务中心：v2 状态坞里的任务抽屉，只消费 /api/jobs（与后台 JobCenter 同源） ===== */
	function ensureJobsDrawer() {
		if (lazyOverlays.jobsBtn) return lazyOverlays.jobsBtn;
		const dock = $('#v2Dock');
		if (!dock) return null;
		const btn = document.createElement('button');
		btn.className = 'v2-btn v2-btn-secondary v2-btn-sm';
		btn.id = 'v2JobsBtn';
		btn.type = 'button';
		btn.setAttribute('aria-expanded', 'false');
		btn.setAttribute('aria-controls', 'v2JobsPopover');
		btn.innerHTML = '任务 <span class="v2-num" id="v2JobsBadge">0</span>';
		const pop = document.createElement('div');
		pop.className = 'v2-dock-popover';
		pop.id = 'v2JobsPopover';
		pop.setAttribute('role', 'dialog');
		pop.setAttribute('aria-label', '任务中心');
		pop.hidden = true;
		pop.innerHTML = `
			<div class="v2-dock-pop-head">
				<span class="v2-dock-pop-title-wrap"><strong id="v2JobsPopTitle">任务中心</strong></span>
				<button class="v2-icon-btn" id="v2JobsPopClose" type="button" aria-label="收起任务中心">
					<svg class="v2-ico v2-ico-sm"><use href="#i-close"/></svg>
				</button>
			</div>
			<div id="v2JobsList" class="v2-field-hint" role="status">尚未读取任务。</div>
			<div class="v2-dock-pop-actions">
				<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2JobsRefresh" type="button">刷新任务</button>
				<span class="v2-field-hint">仅消费 /api/jobs 快照</span>
			</div>`;
		const accountRow = dock.querySelector('.v2-account-row');
		dock.insertBefore(btn, lazyOverlays.statusDock || accountRow || null);
		dock.insertBefore(pop, btn.nextSibling);
		lazyOverlays.jobsBtn = btn;
		lazyOverlays.jobsPopover = pop;
		return btn;
	}

	function jobPhaseText(phase) {
		return ({ queued: '排队中', running: '进行中', paused: '已暂停', succeeded: '已完成', failed: '失败', cancelled: '已取消', interrupted: '已中断' })[phase] || String(phase || '未知');
	}

	function renderJobsDrawer() {
		const btn = ensureJobsDrawer();
		if (!btn) return;
		const pop = lazyOverlays.jobsPopover;
		const st = STATE.jobs;
		const jobs = (st.data && Array.isArray(st.data.jobs)) ? st.data.jobs : [];
		const active = jobs.filter(j => ['queued', 'running', 'paused'].includes(String(j.phase)));
		$('#v2JobsBadge').textContent = String(active.length || jobs.length);
		btn.setAttribute('aria-expanded', st.open ? 'true' : 'false');
		pop.hidden = !st.open;
		const list = $('#v2JobsList');
		if (!list) return;
		if (st.loading && !st.data) { list.innerHTML = '<p class="v2-field-hint">正在读取任务…</p>'; return; }
		if (st.error) { list.innerHTML = `<p class="v2-field-error" role="alert">无法读取任务：${esc(st.error)}</p>`; return; }
		if (!jobs.length) { list.innerHTML = '<p class="v2-field-hint">当前没有任务。下载、安装、更新或暂停时会在这里出现。</p>'; return; }
		const cls = p => p === 'failed' ? ' is-warn' : (p === 'succeeded' ? ' is-ok' : '');
		list.innerHTML = jobs.map(j => {
			const phase = String(j.phase || 'unknown');
			const progress = (j.progress === null || j.progress === undefined) ? '' : ` · <span class="v2-num">${Math.round(Number(j.progress) * 100)}</span>%`;
			const msg = j.message ? ` · ${esc(j.message)}` : '';
			const ops = [];
			if (j.pausable && phase === 'running') ops.push(`<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" data-job-action="pause" data-job-target="${esc(j.id)}">暂停</button>`);
			if (j.pausable && phase === 'paused') ops.push(`<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" data-job-action="resume" data-job-target="${esc(j.id)}">继续</button>`);
			if (j.cancellable && ['queued', 'running', 'paused'].includes(phase)) ops.push(`<button class="v2-btn v2-btn-danger-ghost v2-btn-sm" type="button" data-job-action="cancel" data-job-target="${esc(j.id)}">取消</button>`);
			return `<div class="v2-update-panel" data-job-id="${esc(j.id)}" data-job-phase="${esc(phase)}" data-job-cancellable="${j.cancellable ? 'true' : 'false'}" data-job-pausable="${j.pausable ? 'true' : 'false'}">
				<div class="v2-update-panel-head"><span class="v2-update-panel-title">${esc(j.subjectName || j.type || j.id)}</span><span class="v2-chip${cls(phase)}">${esc(jobPhaseText(phase))}</span></div>
				<p class="v2-field-hint">${esc(j.type || '')}${progress}${msg}${j.errorCode ? ` · <span class="v2-mono">${esc(j.errorCode)}</span>` : ''}</p>
				${ops.length ? `<div class="v2-dock-pop-actions">${ops.join('')}</div>` : '<p class="v2-field-hint">此任务当前无可用的暂停/取消操作。</p>'}
			</div>`;
		}).join('');
	}

	async function loadJobs() {
		const st = STATE.jobs;
		if (st.timer) { clearTimeout(st.timer); st.timer = null; }
		st.loading = true;
		st.error = '';
		renderJobsDrawer();
		try {
			const data = await sgJson('/api/jobs');
			st.data = data && typeof data === 'object' ? data : null;
			st.fetchedAt = Date.now();
		} catch (err) {
			st.error = errText(err, '本地服务未返回任务快照');
		} finally {
			st.loading = false;
			renderJobsDrawer();
			const jobs = (st.data && Array.isArray(st.data.jobs)) ? st.data.jobs : [];
			const active = jobs.some(j => ['queued', 'running', 'paused'].includes(String(j.phase)));
			if (active || st.open) st.timer = setTimeout(() => { loadJobs(); }, 3000);
		}
	}

	async function runJobAction(jobId, action) {
		try {
			await sgJson('/api/jobs/' + encodeURIComponent(jobId) + '/' + encodeURIComponent(action), { method: 'POST', body: '{}' });
			toast(action === 'pause' ? '已请求暂停' : (action === 'resume' ? '已请求继续' : '已请求取消'));
		} catch (err) {
			toast('任务操作失败：' + errText(err, '本地服务拒绝该操作'));
		}
		await loadJobs();
	}

	/* t26 P0-2：三个隐藏浮层从 v2.html 静态 markup 改为首次使用时创建、之后缓存复用。
	 * 首屏不再预置 #v2DockPopover(19)/#v2PaletteLayer(15)/#v2StatusDock(5) 共 39 个节点；
	 * status dock + popover 只在 running 时建（phase1 烟测在未展开时读 #v2DockElapsed，
	 * 因此二者随运行态一起建、保持隐藏），palette 只在首次 Ctrl+K 时建。 */
	function ensureStatusDock() {
		if (lazyOverlays.statusDock) return lazyOverlays.statusDock;
		const dock = $('#v2Dock');
		if (!dock) return null;
		const btn = document.createElement('button');
		btn.className = 'v2-status-dock';
		btn.id = 'v2StatusDock';
		btn.type = 'button';
		btn.setAttribute('aria-expanded', 'false');
		btn.setAttribute('aria-controls', 'v2DockPopover');
		btn.hidden = false;
		btn.innerHTML = `
			<span class="v2-status-pulse" aria-hidden="true"></span>
			<span class="v2-status-dock-body">
				<span class="v2-status-dock-title" id="v2StatusDockTitle">游戏中</span>
				<span class="v2-status-dock-sub v2-mono" id="v2StatusDockSub">00:00 · 4.0 GB</span>
			</span>`;
		const accountRow = dock.querySelector('.v2-account-row');
		dock.insertBefore(btn, accountRow || null);
		lazyOverlays.statusDock = btn;
		return btn;
	}

	function ensureDockPopover() {
		if (lazyOverlays.dockPopover) return lazyOverlays.dockPopover;
		const dock = $('#v2Dock');
		if (!dock) return null;
		const pop = document.createElement('div');
		pop.className = 'v2-dock-popover';
		pop.id = 'v2DockPopover';
		pop.setAttribute('role', 'dialog');
		pop.setAttribute('aria-label', '运行监控详情');
		pop.hidden = true;
		pop.innerHTML = `
			<div class="v2-dock-pop-head">
				<span class="v2-dock-pop-title-wrap">
					<span class="v2-status-pulse" aria-hidden="true"></span>
					<strong id="v2DockPopTitle">运行中</strong>
				</span>
				<button class="v2-icon-btn" id="v2DockPopClose" type="button" aria-label="收起监控详情">
					<svg class="v2-ico v2-ico-sm"><use href="#i-close"/></svg>
				</button>
			</div>
			<div class="v2-dock-pop-metrics">
				<div class="v2-dock-metric">
					<span class="v2-dock-metric-label">运行时长</span>
					<span class="v2-dock-metric-val v2-mono" id="v2DockElapsed">00:00</span>
				</div>
				<div class="v2-dock-metric">
					<span class="v2-dock-metric-label">分配内存</span>
					<span class="v2-dock-metric-val v2-mono" id="v2DockMem">4.0 GB</span>
				</div>
			</div>
			<div class="v2-dock-pop-actions">
				<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2DockBtnLogs" type="button">日志</button>
				<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2DockBtnFolder" type="button">目录</button>
				<button class="v2-btn v2-btn-danger-ghost v2-btn-sm" id="v2DockBtnStop" type="button" style="margin-left:auto">结束进程</button>
			</div>`;
		const anchor = lazyOverlays.statusDock || dock.querySelector('.v2-account-row');
		dock.insertBefore(pop, anchor || null);
		lazyOverlays.dockPopover = pop;
		return pop;
	}

	function ensurePaletteLayer() {
		if (lazyOverlays.palette) return lazyOverlays.palette;
		const layer = document.createElement('div');
		layer.className = 'v2-palette-layer';
		layer.id = 'v2PaletteLayer';
		layer.hidden = true;
		layer.innerHTML = `
			<div class="v2-palette" id="v2Palette" role="dialog" aria-modal="true" aria-label="命令面板">
				<div class="v2-palette-head">
					<svg class="v2-ico"><use href="#i-search"/></svg>
					<input id="v2PaletteInput" type="text" placeholder="搜索实例、操作、页签或主题…" aria-label="搜索命令">
					<kbd class="v2-kbd">Esc</kbd>
				</div>
				<div class="v2-palette-list" id="v2PaletteList" role="listbox"></div>
				<div class="v2-palette-foot">
					<span><kbd class="v2-kbd">↑↓</kbd> 选择</span>
					<span><kbd class="v2-kbd">Enter</kbd> 执行</span>
					<span><kbd class="v2-kbd">Esc</kbd> 关闭</span>
				</div>
			</div>`;
		const toast = $('#v2Toast');
		document.body.insertBefore(layer, toast || null);
		lazyOverlays.palette = layer;
		return layer;
	}

	function syncStatusDock() {
		const dockBtn = $('#v2StatusDock');
		const pop = $('#v2DockPopover');
		if (!STATE.running) {
			clearInterval(tickTimer);
			tickTimer = null;
			STATE.dockPopOpen = false;
			if (pop) pop.hidden = true;
			if (dockBtn) dockBtn.setAttribute('aria-expanded', 'false');
			if (dockBtn) dockBtn.hidden = true;
			// t59：顶部状态不在空闲态造节点（R22 首屏不预置），改由实例页头部的状态位显示「已退出 · 上次游玩」。
			return;
		}
		// 时长以 launch 后重新拉取的实例 lastLaunchTime（后端真值）为起点；内存后端未提供 → 未取到。
		const startedAt = core.normalizeTimestamp(STATE.running.startedAt);
		const elapsed = Number.isFinite(startedAt) && startedAt > 0
			? formatDuration((Date.now() - startedAt) / 1000)
			: RUNNING_UNKNOWN;
		const memText = STATE.running.memText || RUNNING_UNKNOWN;
		const btn = ensureStatusDock();
		if (!btn) return;
		const popEl = ensureDockPopover();
		btn.hidden = false;
		btn.setAttribute('aria-expanded', STATE.dockPopOpen ? 'true' : 'false');
		$('#v2StatusDockTitle').textContent = `运行中 · ${STATE.running.name}`;
		$('#v2StatusDockSub').textContent = `${elapsed} · ${memText}`;
		if (popEl) {
			$('#v2DockPopTitle').textContent = STATE.running.name;
			$('#v2DockElapsed').textContent = elapsed;
			$('#v2DockMem').textContent = memText;
			popEl.hidden = !STATE.dockPopOpen;
		}
	}

	function stopRunningPoll() {
		if (runningPollTimer) clearInterval(runningPollTimer);
		runningPollTimer = null;
	}

	/** 运行态由 /api/game-status 轮询驱动：runningCount=0 即收摊，不在前端自行「假装还在跑」。 */
	async function pollRunningStatus() {
		if (!STATE.running) { stopRunningPoll(); return; }
		if (!window.SG.api || typeof window.SG.api.getGameStatus !== 'function') return;
		try {
			const status = await window.SG.api.getGameStatus();
			if (!STATE.running) return;
			if (status && status.runningCount !== undefined && status.runningCount !== null && Number(status.runningCount) === 0) {
				const name = STATE.running.name;
				STATE.running = null;
				stopRunningPoll();
				// t59：退出后四处同源刷新（累计游玩 / 上次游玩 / 顶部状态 / 本周游玩）。
				await refreshPlaySurfaces();
				toast(`游戏已退出${name ? '：' + name : ''}`);
				return;
			}
			STATE.running.backendRunningCount = status ? Number(status.runningCount) : null;
			syncStatusDock();
		} catch (_) {
			// 轮询失败不改变运行态；下一次轮询继续，避免把网络抖动写成「已退出」。
		}
	}

	async function refreshInstanceFromBackend(inst) {
		if (!inst || typeof window.SG.api.getInstances !== 'function') return inst;
		try {
			const list = await window.SG.api.getInstances();
			const fresh = (Array.isArray(list) ? list : []).find(i => i.id === inst.id);
			if (fresh) {
				inst.lastPlayedTs = core.normalizeTimestamp(fresh.lastPlayedTs);
				// t59：兼容只带 lastLaunchTime 的后端形态；上一行（R15 契约）保持不变。
				if (!inst.lastPlayedTs && fresh.lastLaunchTime) inst.lastPlayedTs = core.normalizeTimestamp(fresh.lastLaunchTime);
				inst.lastPlayed = fresh.lastPlayed;
				inst.modsCount = fresh.modsCount;
				// t59：累计游玩同样来自后端字段（退出后必须跟着变，不能停在旧值）。
				inst.totalPlaySeconds = Math.max(0, Math.floor(Number(fresh.totalPlaySeconds) || 0));
				inst.playCount = Math.max(0, Math.floor(Number(fresh.playCount) || 0));
			}
		} catch (_) { /* 刷新失败不影响运行态，只是时长可能显示未取到 */ }
		return inst;
	}

	/** t59：退出后「累计游玩/上次游玩/顶部状态/本周游玩」四处从**同一份数据**刷新（不是各自补一刀）。 */
	async function refreshPlaySurfaces() {
		const inst = currentInstance();
		if (inst) await refreshInstanceFromBackend(inst);
		if (window.SG && window.SG.api && typeof window.SG.api.getStats === 'function') {
			try { STATE.stats = await window.SG.api.getStats(); } catch (_) { /* 取不到就保留上一份，不编造数字 */ }
		}
		syncStatusDock();
		renderSidebarInstances();
		renderStage();
	}

	async function sgJson(path, options) {
		const token = (window.SG && window.SG.apiToken)
			|| (document.querySelector('meta[name="pineglow-session-token"]') || {}).content || '';
		const res = await fetch(path, Object.assign({}, options || {}, {
			headers: Object.assign({ 'X-Pineglow-Token': token, 'Content-Type': 'application/json' }, (options && options.headers) || {})
		}));
		let payload = null;
		try { payload = await res.json(); } catch (_) { }
		if (!res.ok) {
			const err = new Error((payload && (payload.message || payload.error)) || ('HTTP ' + res.status));
			err.code = (payload && (payload.errorCode || payload.code)) || '';
			err.status = res.status;
			err.payload = payload;
			throw err;
		}
		return payload || {};
	}

	async function refreshPreflight(inst) {
		if (!inst) return;
		try {
			const data = await sgJson('/api/instances/' + encodeURIComponent(inst.id) + '/prelaunch-check');
			if (!data || currentInstance()?.id !== inst.id) return;
			STATE.preflight = {
				instanceId: inst.id,
				ok: !!data.ok,
				issues: Array.isArray(data.issues) ? data.issues : [],
				errors: Array.isArray(data.errors) ? data.errors : [],
				java: data.java || null,
				assets: data.assets || null,
			};
			renderStage();
		} catch (_) { /* 预检请求失败时不禁止启动，交给真正的启动错误提示 */ }
	}

	async function repairGameAssets() {
		const inst = currentInstance();
		if (!inst || STATE.assetRepair?.running) return;
		STATE.assetRepair = { instanceId: inst.id, running: true, completed: 0, total: 0, failed: 0, message: '正在创建修复任务…' };
		renderStage();
		try {
			const start = await sgJson('/api/instances/' + encodeURIComponent(inst.id) + '/repair-assets', { method: 'POST', body: '{}' });
			STATE.assetRepair.taskId = start.taskId;
			STATE.assetRepair.total = Number(start.total) || 0;
			STATE.assetRepair.message = STATE.assetRepair.total ? `正在修复 ${STATE.assetRepair.total} 个资源文件` : '正在检查资源索引…';
			renderStage();
			const taskId = start.taskId;
			for (let i = 0; i < 1200; i++) {
				await new Promise(resolve => setTimeout(resolve, 500));
				const status = await sgJson('/api/instances/' + encodeURIComponent(inst.id) + '/repair-assets?taskId=' + encodeURIComponent(taskId));
				if (STATE.assetRepair?.taskId !== taskId) return;
				STATE.assetRepair.completed = Number(status.completed) || 0;
				STATE.assetRepair.total = Number(status.total) || 0;
				STATE.assetRepair.failed = Number(status.failed) || 0;
				STATE.assetRepair.message = String(status.message || '');
				renderStage();
				if (status.done) {
					STATE.assetRepair.running = false;
					await refreshPreflight(inst);
					toast(status.state === 'completed' ? '游戏资源已修复' : `资源修复未完全完成：${status.missingAfter || 0} 个缺失、${status.failed || 0} 个失败`);
					return;
				}
			}
		} catch (err) {
			if (STATE.assetRepair) { STATE.assetRepair.running = false; STATE.assetRepair.message = '修复失败：' + errText(err); }
			renderStage();
			toast('资源修复失败：' + errText(err));
		}
	}

	async function toggleLaunch() {
		const inst = currentInstance();
		if (!inst) return;
		if (STATE.running && STATE.running.instanceId === inst.id) {
			if (typeof window.SG.api.stopInstance !== 'function') {
				toast('当前环境未提供停止接口，无法结束游戏');
				return;
			}
			try {
				const res = await window.SG.api.stopInstance(inst.id);
				if (res && res.ok === false) throw new Error(res.message || '结束失败');
			} catch (err) {
				toast('结束失败：' + errText(err));
				return;
			}
			STATE.running = null;
			stopRunningPoll();
			// t59：手动结束与自然退出共用同一条刷新路径，避免两处口径不一致。
			await refreshPlaySurfaces();
			toast(`已结束 ${inst.name}`);
			return;
		}

		if (typeof window.SG.api.launchInstance !== 'function') {
			toast('当前环境未提供启动接口，无法启动游戏');
			return;
		}
		try {
			const pre = await sgJson('/api/instances/' + encodeURIComponent(inst.id) + '/prelaunch-check');
			if (pre && !pre.ok) {
				STATE.preflight = { instanceId: inst.id, ok: false, issues: pre.issues || [], errors: pre.errors || [], java: pre.java || null, assets: pre.assets || null };
				renderStage();
				toast((pre.errors && pre.errors[0]) || '启动前检查未通过，请先修复游戏文件或 Java');
				return;
			}
			if (pre) STATE.preflight = { instanceId: inst.id, ok: true, issues: pre.issues || [], errors: [], java: pre.java || null, assets: pre.assets || null };
		} catch (_) {
			// 预检接口不可用时保持原启动路径，由后端启动守卫再次拦截。
		}
		try {
			const res = await window.SG.api.launchInstance(inst.id);
			if (res && res.ok === false) throw new Error(res.message || '启动失败');
		} catch (err) {
			toast('启动失败：' + errText(err, '请检查启动前配置'));
			return;
		}

		await refreshInstanceFromBackend(inst);
		STATE.dockPopOpen = false;
		STATE.running = {
			instanceId: inst.id,
			name: inst.name,
			pid: 0,
			// 后端 lastLaunchTime 是启动真值；没有就显示「未取到」，不要用 Date.now() 冒充。
			startedAt: core.normalizeTimestamp(inst.lastPlayedTs),
			memText: null,
			backendRunningCount: null,
		};
		clearInterval(tickTimer);
		tickTimer = setInterval(syncStatusDock, 1000);
		stopRunningPoll();
		runningPollTimer = setInterval(pollRunningStatus, 2000);
		pollRunningStatus();
		syncStatusDock();
		renderSidebarInstances();
		renderStage();
		toast(`正在运行 ${inst.name}`);
	}

	/* ================= 页签动作（三态动作 / 目录 / 设置落盘） ================= */

	/** 本机目录类动作统一入口：任何 ok=false / 异常都走失败 toast，成功后只报后端路径。 */
	async function openInstanceDirectoryAction() {
		const inst = currentInstance();
		if (!inst) return;
		try {
			const res = await window.SG.api.openInstanceDirectory(inst.id);
			if (res && res.ok === false) throw new Error(res.message || '打开失败');
			toast(res && res.path ? '已打开 ' + res.path : '已打开实例目录');
		} catch (err) {
			toast('打开实例目录失败：' + errText(err));
		}
	}

	async function backupSaveAction(folder) {
		const inst = currentInstance();
		if (!inst || !folder) return;
		try {
			const res = await window.SG.api.createSaveBackup(inst.id, folder);
			if (res && res.ok === false) throw new Error('备份失败');
			toast(`已备份存档 ${folder}${res && res.path ? ' → ' + res.path : ''}`);
		} catch (err) {
			toast('备份失败：' + errText(err));
		}
	}

	async function openSaveDirectoryAction(folder) {
		const inst = currentInstance();
		if (!inst || !folder) return;
		try {
			const res = await window.SG.api.openSaveDirectory(inst.id, folder);
			if (res && res.ok === false) throw new Error(res.message || '打开失败');
			toast(res && res.path ? '已打开 ' + res.path : '已打开存档目录');
		} catch (err) {
			toast('打开存档目录失败：' + errText(err));
		}
	}

	/* ---- 实例/模组真实动作（t4 F2：全部 await 真实 API，失败不报成功） ---- */

	async function runPrelaunchCheck(inst) {
		try {
			const res = await window.SG.api.prelaunchCheck(inst.id);
			if (res === null) throw new Error('预检接口未返回结果');
			if (!res.ok) {
				const detail = (Array.isArray(res.errors) && res.errors.length ? res.errors.join('；') : '')
					|| (Array.isArray(res.issues) && res.issues.length ? (res.issues.length + ' 项待处理') : '');
				toast('预检未通过：' + (detail || '请打开日志与诊断查看原因'));
				return;
			}
			toast('预检通过');
		} catch (err) {
			toast('预检失败：' + errText(err));
		}
	}

	async function repairInstanceAction(inst) {
		try {
			const res = await window.SG.api.repairInstance(inst.id);
			if (res && res.ok === false) throw new Error('补齐失败');
			toast('已补齐运行文件' + (res && res.versionId ? '：' + res.versionId : ''));
		} catch (err) {
			toast('补齐运行文件失败：' + errText(err));
		}
	}

	async function reloadInstanceList() {
		try {
			const list = await window.SG.api.getInstances();
			if (Array.isArray(list) && list.length) STATE.instances = list;
			if (!STATE.instances.some(i => i.id === STATE.selectedInstanceId)) {
				STATE.selectedInstanceId = STATE.instances.length ? STATE.instances[0].id : null;
			}
			await selectInstance(STATE.selectedInstanceId, { keepView: false });
		} catch (err) {
			toast('刷新实例列表失败：' + errText(err));
		}
	}

	async function duplicateInstanceAction(inst) {
		try {
			const res = await window.SG.api.duplicateInstance(inst.id, '');
			if (res && res.ok === false) throw new Error('复制失败');
			const name = (res && res.instance && res.instance.name) || '实例副本';
			toast('已复制实例配置：' + name);
			await reloadInstanceList();
		} catch (err) {
			toast('复制实例失败：' + errText(err));
		}
	}

	async function deleteInstanceAction(inst) {
		if (STATE.instanceDeleteArm !== inst.id) {
			STATE.instanceDeleteArm = inst.id;
			toast('再次点击「确认删除实例」才会执行删除');
			return;
		}
		STATE.instanceDeleteArm = null;
		try {
			const res = await window.SG.api.deleteInstance(inst.id);
			if (res && res.ok === false) throw new Error('删除失败');
			toast('已删除实例 ' + inst.name);
			await reloadInstanceList();
		} catch (err) {
			toast('删除实例失败：' + errText(err));
		}
	}

	function saveBlob(blob, fileName) {
		const url = URL.createObjectURL(blob);
		const anchor = document.createElement('a');
		anchor.href = url;
		anchor.download = fileName;
		document.body.appendChild(anchor);
		anchor.click();
		anchor.remove();
		setTimeout(() => URL.revokeObjectURL(url), 4000);
		return fileName;
	}

	async function downloadResponseBlob(res, fallbackName) {
		const blob = await res.blob();
		const cd = res.headers && typeof res.headers.get === 'function' ? (res.headers.get('Content-Disposition') || '') : '';
		const match = /filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i.exec(cd);
		const fileName = (match && (decodeURIComponent(match[1] || '') || match[2])) || fallbackName;
		return saveBlob(blob, fileName);
	}

	async function exportInstanceArchive(inst) {
		try {
			const res = await fetch('/api/instances/' + encodeURIComponent(inst.id) + '/export-mrpack', {
				headers: { 'X-Pineglow-Token': (window.SG && window.SG.apiToken) ? String(window.SG.apiToken) : '' },
			});
			if (!res.ok) throw new Error('HTTP ' + res.status);
			const fileName = await downloadResponseBlob(res, (inst.name || 'instance') + '.mrpack');
			toast('已导出 ' + fileName);
		} catch (err) {
			toast('导出整合包失败：' + errText(err));
		}
	}

	async function exportLaunchScript(inst) {
		try {
			const res = await window.SG.api.exportScript(inst.id);
			if (!res || res.ok === false) throw new Error('导出失败');
			saveBlob(res.blob, res.fileName || 'launch.bat');
			toast('已导出启动脚本 ' + res.fileName);
		} catch (err) {
			toast('导出启动脚本失败：' + errText(err));
		}
	}

	async function deleteModAction(fileName) {
		const inst = currentInstance();
		if (!inst || !fileName) return;
		try {
			const res = await window.SG.api.deleteMod(inst.id, fileName);
			if (res && res.ok === false) throw new Error('删除失败');
			STATE.selectedModFile = null;
			STATE.inspectorOpen = false;
			await loadInstanceMods(inst);
			renderStage();
			toast((res && res.recoverable) ? '已移入恢复区：' + fileName : '已删除 ' + fileName);
		} catch (err) {
			toast('删除失败：' + errText(err));
		}
	}

	let modImportInput = null;

	function readFileBase64(file) {
		return new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => {
				const text = String(reader.result || '');
				resolve(text.indexOf(',') >= 0 ? text.slice(text.indexOf(',') + 1) : text);
			};
			reader.onerror = () => reject(new Error('读取文件失败'));
			reader.readAsDataURL(file);
		});
	}

	async function importModFile(file) {
		const inst = currentInstance();
		if (!inst || !file) return;
		try {
			const base64 = await readFileBase64(file);
			const res = await window.SG.api.importLocalMod(inst.id, file.name, base64);
			if (res && res.ok === false) throw new Error(res.message || '导入失败');
			await loadInstanceMods(inst);
			renderStage();
			toast(res && res.duplicate ? '已存在同名模组：' + (res.fileName || file.name) : '已导入 ' + ((res && res.fileName) || file.name));
		} catch (err) {
			toast('导入失败：' + errText(err));
		}
	}

	function pickModFile() {
		if (!modImportInput) {
			modImportInput = document.createElement('input');
			modImportInput.type = 'file';
			modImportInput.accept = '.jar';
			modImportInput.hidden = true;
			modImportInput.addEventListener('change', async () => {
				const file = modImportInput.files && modImportInput.files[0];
				modImportInput.value = '';
				if (file) await importModFile(file);
			});
			document.body.appendChild(modImportInput);
		}
		modImportInput.click();
	}

	async function openScreenshotDirectory() {
		const inst = currentInstance();
		if (!inst) return;
		try {
			const res = await window.SG.api.openScreenshot(inst.id, '');
			if (res && res.ok === false) throw new Error(res.message || '打开失败');
			toast(res && res.path ? '已打开 ' + res.path : '已打开截图目录');
		} catch (err) {
			toast('打开截图目录失败：' + errText(err));
		}
	}

	async function openLogDirectory() {
		try {
			const res = await window.SG.api.openLogDirectory();
			if (res && res.ok === false) throw new Error(res.message || res.error || '打开失败');
			toast(res && res.path ? '已打开 ' + res.path : '已打开日志目录');
		} catch (err) {
			toast('打开日志目录失败：' + errText(err));
		}
	}

	/** 三态骨架里的统一动作分发；任何失败都回到 toast + 错误态，不静默。 */
	async function runStateAction(action) {
		const inst = currentInstance();
		// 视图级三态动作不依赖实例（统计/资讯/下载源都是全局数据）。
		if (action === 'retry-content') { await loadContent(); return; }
		if (action === 'retry-versions') { await loadVersions(); return; }
		if (action === 'retry-downloads') { await loadDownloads(); syncDownloadPolling(); return; }
		if (action === 'retry-storage') { await loadStorage(); return; }
		if (action === 'retry-stats') { await loadStats(); return; }
		if (action === 'retry-news') { await loadNews(true); return; }
		if (action === 'retry-sources') { await loadSources(); return; }
		if (action === 'retry-update') { await loadUpdateStatus(); return; }
		if (action === 'goto-instances') { goToView('instance'); return; }
		if (!inst) return;
		try {
			if (action === 'retry-servers') {
				await loadInstanceServers();
				renderStage();
				return;
			}
			if (action === 'retry-packs' || action === 'retry-shader-pack' || action === 'retry-resource-pack') {
				await loadInstancePacks(inst);
				renderStage();
				return;
			}
			if (action === 'retry-screenshots' || action === 'open-screenshots') {
				if (action === 'open-screenshots') await openScreenshotDirectory();
				await loadInstanceScreenshots(inst);
				renderStage();
				return;
			}
			if (action === 'open-shader-dir' || action === 'open-resource-dir') {
				const kind = action === 'open-shader-dir' ? 'shader' : 'resourcepack';
				const res = await window.SG.api.openPackDirectory(inst.id, kind);
				toast(res && res.ok === false ? '打开目录失败' : '已打开' + (kind === 'shader' ? '光影包' : '资源包') + '目录');
				return;
			}
			if (action === 'open-logs') {
				await openLogDirectory();
				return;
			}
			if (action === 'retry-logs') {
				await loadLogTail();
				await loadDownloadSources();
				await loadRecoveryPoints();
				await loadLaunchPipeline();
				renderStage();
				return;
			}
			if (action === 'retry-mods') {
				await loadInstanceMods(inst);
				renderStage();
				return;
			}
			if (action === 'retry-saves') {
				await loadInstanceSaves(inst);
				renderStage();
				return;
			}
			if (action === 'open-instance-dir') {
				await openInstanceDirectoryAction();
				return;
			}
		} catch (err) {
			toast('操作失败：' + errText(err));
		}
	}

	async function pickJavaForInstance() {
		const inst = currentInstance();
		if (!inst) return;
		STATE.isettingsDraft = STATE.isettingsDraft || buildSettingsDraft(inst);
		try {
			const res = await window.SG.api.pickInstanceJava(inst.id, 'file');
			if (res && res.cancelled) { toast('已取消选择 Java'); return; }
			if (res && res.ok === false) throw new Error(res.message || '所选文件不是可用的 Java');
			if (res && res.java && res.java.path) {
				STATE.isettingsDraft.javaPath = String(res.java.path);
				toast(`已选择 Java ${res.java.versionMajor || '?'} · ${res.java.versionText || res.java.path}`);
				renderStage();
			}
		} catch (err) {
			toast('选择 Java 失败：' + errText(err));
		}
	}

	async function saveInstanceSettings() {
		const inst = currentInstance();
		if (!inst || !STATE.isettingsDraft) return;
		const draft = STATE.isettingsDraft;
		const errors = core.validateInstanceDraft(draft);
		STATE.isettingsErrors = core.errorMap(errors);
		STATE.isettingsAlert = '';
		if (errors.length) {
			renderStage();
			toast(errors[0].message);
			const firstField = errors[0].field;
			const focusId = { name: 'v2SetName', maxMemoryMb: 'v2SetMemory', windowWidth: 'v2SetWinW', windowHeight: 'v2SetWinH' }[firstField];
			const el = focusId ? $('#' + focusId) : null;
			if (el && typeof el.focus === 'function') el.focus();
			return;
		}
		STATE.isettingsSaving = true;
		renderStage();
		try {
			const patch = core.settingsPatch(draft);
			const res = await window.SG.api.updateInstanceSettings(inst.id, patch);
			if (res && res.ok === false) throw new Error(res.message || res.error || '保存失败');
			inst.name = patch.name;
			inst.useAutoMemory = patch.useAutoMemory;
			if (patch.maxMemoryMb) inst.maxMemoryMb = patch.maxMemoryMb;
			inst.javaPath = draft.javaPath || '';
			inst.windowWidth = patch.windowWidth;
			inst.windowHeight = patch.windowHeight;
			inst.customJvmArgs = patch.customJvmArgs;
			inst.customGameArgs = patch.customGameArgs;
			inst.allowLaunchWithMissingAssets = !!patch.allowLaunchWithMissingAssets;
			STATE.isettingsDraft = buildSettingsDraft(inst);
			STATE.isettingsErrors = {};
			STATE.isettingsSaving = false;
			renderSidebarInstances();
			renderBreadcrumb();
			renderStage();
			toast('实例设置已保存');
		} catch (err) {
			STATE.isettingsSaving = false;
			const message = errText(err, '保存失败');
			STATE.isettingsAlert = message;
			STATE.isettingsErrors = {};
			renderStage();
			toast('保存失败：' + message);
		}
	}

	/** 设置表单输入绑定：只更新草稿，不整页重绘（避免夺焦/光标跳位）。 */
	function bindSettingsInputs() {
		const stage = $('#v2Stage');
		if (!stage || stage._settingsBound) return;
		stage._settingsBound = true;
		const readValue = (el) => {
			const field = el.getAttribute('data-set-field');
			if (!field || !STATE.isettingsDraft) return;
			let value = el.value;
			if (el.type === 'checkbox') value = !!el.checked;
			if (field === 'maxMemoryMb' || field === 'windowWidth' || field === 'windowHeight') {
				value = Number(value);
			}
			STATE.isettingsDraft[field] = value;
			if (field === 'maxMemoryMb') {
				const label = $('#v2SetMemoryVal');
				if (label) label.textContent = core.memoryGbText(value);
			}
			// 输入后立即清掉该字段的行内错误，避免旧错误黏住新值。
			if (STATE.isettingsErrors && STATE.isettingsErrors[field]) {
				delete STATE.isettingsErrors[field];
				const errEl = $('[data-err-for="' + field + '"]');
				if (errEl) { errEl.hidden = true; errEl.textContent = ''; }
			}
		};
		stage.addEventListener('input', e => {
			if (e.target && e.target.hasAttribute && e.target.hasAttribute('data-set-field')) readValue(e.target);
		});
		stage.addEventListener('change', e => {
			if (e.target && e.target.hasAttribute && e.target.hasAttribute('data-set-field')) readValue(e.target);
		});
	}

	/* ================= 列表键盘导航（↑↓ + Space/Enter） ================= */

	function activeRowCount() {
		if (STATE.activeTab === 'servers') return STATE.servers.length;
		if (STATE.activeTab === 'packs') return STATE.packs.shader.length + STATE.packs.resource.length;
		if (STATE.activeTab === 'screenshots') return STATE.screenshots.length;
		if (STATE.activeTab === 'saves') return STATE.saves.length;
		return 0;
	}

	/** 返回当前页签选中的行对象；空页签返回 null。 */
	function activeRow() {
		const idx = STATE.listIndex[STATE.activeTab] || 0;
		if (STATE.activeTab === 'servers') return STATE.servers[idx] || null;
		if (STATE.activeTab === 'packs') {
			const shader = STATE.packs.shader;
			if (idx < shader.length) return { kind: 'shader', pack: shader[idx] };
			return { kind: 'resource', pack: STATE.packs.resource[idx - shader.length] || null };
		}
		if (STATE.activeTab === 'screenshots') return STATE.screenshots[idx] || null;
		if (STATE.activeTab === 'saves') return STATE.saves[idx] || null;
		return null;
	}

	function moveActiveRow(delta) {
		const total = activeRowCount();
		if (!total) return false;
		const current = Number(STATE.listIndex[STATE.activeTab]) || 0;
		const next = Math.max(0, Math.min(total - 1, current + delta));
		STATE.listIndex[STATE.activeTab] = next;
		if (STATE.activeTab === 'servers') {
			updateIndexedRowSelectionInPlace('.v2-server-row[data-server-row]', 'data-server-row', next);
			return true;
		}
		if (STATE.activeTab === 'saves') {
			updateIndexedRowSelectionInPlace('.v2-world-row[data-save-row]', 'data-save-row', next);
			return true;
		}
		renderStage();
		return true;
	}

	/** Space/Enter 在列表页签上的主动作：模组启停 / 包启停 / 预览截图 / 加入服务器 / 存档备份。 */
	async function activateRow() {
		const row = activeRow();
		const inst = currentInstance();
		if (!row || !inst) return;
		if (STATE.activeTab === 'servers') {
			const patch = core.serverJoinPatch(row);
			try {
				const res = await window.SG.api.updateInstanceSettings(inst.id, patch);
				if (res && res.ok === false) throw new Error(res.message || '保存失败');
				inst.serverAddress = patch.serverAddress;
				inst.serverPort = patch.serverPort;
				toast(`启动时将加入 ${core.serverAddressText(row)}`);
				renderStage();
			} catch (err) {
				toast('加入服务器失败：' + errText(err));
			}
			return;
		}
		if (STATE.activeTab === 'packs' && row.pack) {
			const file = row.pack.fileName;
			const wasEnabled = !!row.pack.enabled;
			const displayName = row.pack.displayName;
			try {
				if (window.SG.apiMode !== 'live') {
					row.pack.fileName = core.packToggleNextFileName(file, !row.pack.enabled);
					row.pack.enabled = !row.pack.enabled;
				} else {
					await postLocalApi(core.packTogglePath(inst.id, row.kind), core.packToggleBody(file));
				}
				await loadInstancePacks(inst);
				renderStage();
				toast(`${wasEnabled ? '已停用' : '已启用'} ${displayName}`);
			} catch (err) {
				toast('切换失败：' + errText(err));
			}
			return;
		}
		if (STATE.activeTab === 'screenshots') {
			STATE.shotPreview = core.screenshotKey(row);
			renderStage();
			return;
		}
		if (STATE.activeTab === 'saves') {
			const folder = String(row.folderName || row.name || '');
			if (!folder) return;
			await backupSaveAction(folder);
		}
	}

	/* ================= Raycast 命令面板 ================= */

	function buildPaletteEntries() {
		const entries = [];
		const inst = currentInstance();
		if (inst) {
			entries.push({
				group: '当前实例操作',
				title: STATE.running && STATE.running.instanceId === inst.id ? `结束游戏 · ${inst.name}` : `启动游戏 · ${inst.name}`,
				sub: 'Enter',
				icon: STATE.running ? 'square' : 'play',
				run: () => toggleLaunch(),
			});
			entries.push({
				group: '当前实例操作',
				title: '检查 Mod 更新',
				sub: inst.name,
				icon: 'arrow-up-circle',
				run: () => loadModUpdates(currentInstance()),
			});
			entries.push({
				group: '当前实例操作',
				title: '查看运行日志',
				sub: 'latest.log',
				icon: 'file-text',
				run: async () => { STATE.activeView = 'instance'; STATE.activeTab = 'logs'; await loadLogTail(); renderBreadcrumb(); renderStage(); },
			});
		}

		STATE.instances.forEach(item => {
			entries.push({
				group: '切换实例',
				title: item.name,
				sub: `${item.version || ''} · ${item.loader || 'Vanilla'}`,
				icon: 'box',
				run: () => selectInstance(item.id),
			});
		});

		entries.push(
			{ group: '外观', title: '切换到深色模式', sub: 'Neutral Dark', icon: 'settings', run: () => { STATE.themeOverride.mode = 'custom'; STATE.themeOverride.variant = 'dark'; applyThemeNow(); } },
			{ group: '外观', title: '切换到浅色模式', sub: 'Neutral Light', icon: 'settings', run: () => { STATE.themeOverride.mode = 'custom'; STATE.themeOverride.variant = 'light'; applyThemeNow(); } },
			{ group: '外观', title: '恢复跟随 Windows 系统主题', sub: 'System', icon: 'settings', run: () => { STATE.themeOverride = { mode: 'system', variant: null, accent: null }; applyThemeNow(); } },
			{ group: '视图跳转', title: '返回实例工作台', sub: 'instance', icon: 'box', run: () => goToView('instance') },
		);

		// 六个 Phase 2 视图都能从 Ctrl+K 直达（与侧栏 data-v2-nav 同一入口）。
		core.viewList().forEach(v => {
			entries.push({
				group: '视图跳转',
				title: '打开' + v.label,
				sub: v.id,
				icon: v.icon,
				run: () => goToView(v.id),
			});
		});
		return entries;
	}

	function filteredPaletteEntries() {
		const q = STATE.paletteQuery.trim().toLowerCase();
		const all = buildPaletteEntries();
		if (!q) return all;
		return all.filter(e => `${e.title} ${e.sub} ${e.group}`.toLowerCase().includes(q));
	}

	function renderPalette() {
		const list = filteredPaletteEntries();
		if (STATE.paletteIdx >= list.length) STATE.paletteIdx = Math.max(0, list.length - 1);
		const container = $('#v2PaletteList');
		if (!list.length) {
			container.innerHTML = stateBlock({ compact: true, count: 0, emptyIcon: 'search', emptyTitle: '没有匹配的命令', emptyDesc: '换个关键词试试。' });
			return;
		}
		let html = '';
		let lastGroup = '';
		list.forEach((item, idx) => {
			if (item.group !== lastGroup) {
				html += `<div class="v2-palette-group">${esc(item.group)}</div>`;
				lastGroup = item.group;
			}
			html += `
				<button class="v2-palette-item${idx === STATE.paletteIdx ? ' is-active' : ''}" type="button" role="option"
					aria-selected="${idx === STATE.paletteIdx ? 'true' : 'false'}" data-pal-idx="${idx}">
					${ico(item.icon, true)}
					<span>${esc(item.title)}</span>
					<span class="v2-palette-item-sub v2-mono">${esc(item.sub)}</span>
				</button>`;
		});
		container.innerHTML = html;
	}

	function openPalette() {
		if (STATE.paletteOpen) return;
		STATE.paletteReturnFocus = document.activeElement;
		STATE.paletteOpen = true;
		STATE.paletteQuery = '';
		STATE.paletteIdx = 0;
		const layer = ensurePaletteLayer();
		layer.hidden = false;
		const input = $('#v2PaletteInput');
		input.value = '';
		input.focus();
		/* 首帧先让浮层出现，列表在下一帧绘制：4× CPU 节流下首开也不超过 100ms 感知阈值。
		 * 关闭后下一帧不再重绘，避免后台空转。 */
		window.setTimeout(() => {
			if (STATE.paletteOpen) renderPalette();
		}, 0);
	}

	function closePalette() {
		if (!STATE.paletteOpen) return;
		STATE.paletteOpen = false;
		const layer = $('#v2PaletteLayer');
		if (layer) layer.hidden = true;
		if (STATE.paletteReturnFocus && typeof STATE.paletteReturnFocus.focus === 'function') {
			STATE.paletteReturnFocus.focus();
		}
	}

	/* ================= 弹层菜单 ================= */

	/* t26 P0-2：菜单浮层同样首屏不预置，首次 openMenu 才建并缓存（空菜单 1 节点也不常驻）。 */
	function ensureMenu() {
		if (lazyOverlays.menu) return lazyOverlays.menu;
		const menu = document.createElement('div');
		menu.className = 'v2-menu';
		menu.id = 'v2Menu';
		menu.setAttribute('role', 'menu');
		menu.hidden = true;
		const toast = $('#v2Toast');
		document.body.insertBefore(menu, toast || null);
		lazyOverlays.menu = menu;
		return menu;
	}

	function closeMenu() {
		const menu = $('#v2Menu');
		if (menu) menu.hidden = true;
	}

	function openMenu(anchor, items, point) {
		const menu = ensureMenu();
		menu.innerHTML = items.map((it, i) => it === 'sep'
			? '<div class="v2-menu-sep"></div>'
			: `<button class="v2-menu-item${it.danger ? ' is-danger' : ''}${it.disabled ? ' is-disabled' : ''}" type="button" role="menuitem" data-menu-idx="${i}"${it.disabled ? ' disabled aria-disabled="true"' : ''}${it.title ? ` title="${esc(it.title)}"` : ''}>
				<span>${esc(it.label)}</span>
				${it.disabled ? `<span class="v2-menu-tag">${esc(it.tag || '未实现')}</span>` : (it.kbd ? `<kbd class="v2-kbd">${esc(it.kbd)}</kbd>` : '')}
			</button>`
		).join('');
		menu._items = items;
		menu.hidden = false;
		const mw = menu.offsetWidth || 200;
		let left;
		let top;
		if (point) {
			left = Math.min(window.innerWidth - mw - 10, Math.max(10, point.x));
			top = point.y;
			if (top + menu.offsetHeight + 10 > window.innerHeight)
				top = Math.max(10, point.y - menu.offsetHeight - 6);
			top = Math.min(window.innerHeight - menu.offsetHeight - 10, top);
		} else {
			const rect = anchor.getBoundingClientRect();
			left = Math.min(window.innerWidth - mw - 10, Math.max(10, rect.right - mw));
			top = Math.min(window.innerHeight - menu.offsetHeight - 10, rect.bottom + 6);
		}
		menu.style.left = left + 'px';
		menu.style.top = top + 'px';
	}

	/* ================= 拖入导入（t91） ================= */
	/*
	 * 拖入 = 本地导入，不是下载：document 上 dragover/drop 全部 preventDefault，
	 * 阻断 WebView2 的默认拖放（否则它会导航/下载该文件）。
	 * 分流：.zip → 分块导入整合包（自动建实例）；.jar → 当前实例 mods；其它 → 中文拒绝。
	 * 遮罩是独立节点 #v2DropOverlay（与右键菜单 #v2Menu 无关，也不抢 Esc）。
	 */

	const DROP_MOD_BASE64_LIMIT = 256 * 1024 * 1024; // jar 只能走 base64 单次上传，超过就明确拒绝
	const dropState = { depth: 0, queue: [], running: false, operationId: '', cancelled: false, hideTimer: 0 };

	function ensureDropOverlay() {
		let el = $('#v2DropOverlay');
		if (el) return el;
		el = document.createElement('div');
		el.id = 'v2DropOverlay';
		el.setAttribute('role', 'status');
		el.hidden = true;
		// 用既有 .v2-menu 的表面样式，位置用内联（不新增 CSS、不动 CSS 预算）
		el.className = 'v2-menu';
		el.style.cssText = 'position:fixed;left:50%;top:18px;transform:translateX(-50%);z-index:calc(var(--v2-z-popover) + 10);min-width:280px;max-width:min(640px,86vw);padding:10px 12px;display:flex;flex-direction:column;gap:6px;';
		const toast = $('#v2Toast');
		document.body.insertBefore(el, toast || null);
		return el;
	}

	function showDropOverlay(files) {
		const el = ensureDropOverlay();
		setTimeout(() => { if (!dropState.hovering) return; });
		dropState.hovering = true;
		clearTimeout(dropState.hideTimer);
		el.innerHTML = `<div class="v2-cell-muted" data-drop-hint>${esc(core.dropFilesLabel(files))}</div>`;
		el.hidden = false;
	}

	function hideDropOverlay() {
		dropState.hovering = false;
		const el = $('#v2DropOverlay');
		if (el) {
			el.hidden = true;
			el.innerHTML = '';
		}
	}

	/** 进度面板：已完成/总数/失败 + 取消（取消调既有 /api/instances/import/cancel）。 */
	function renderDropProgress() {
		const el = ensureDropOverlay();
		const p = core.dropProgress(dropState.queue);
		dropState.hovering = false;
		dropState.hideTimer = 0;
		clearTimeout(dropState.hideTimer);
		el.hidden = false;
		el.innerHTML = `
			<div class="v2-cell-muted" data-drop-progress="${esc(p.text)}">${esc(p.text)}</div>
			<div class="v2-cell-muted v2-mono" style="font-size:var(--v2-text-xs)">${dropState.queue.map(i => esc(i.name) + ' · ' + esc(dropStatusLabel(i.status)) + (i.bytesText ? ' · ' + esc(i.bytesText) : '') + (i.message ? '：' + esc(i.message) : '')).join('<br>')}</div>
			<div class="v2-view-head-actions">
				${p.running ? '<button class="v2-btn v2-btn-ghost v2-btn-sm" type="button" id="v2DropCancel">取消导入</button>' : ''}
			</div>`;
		if (!p.running) {
			dropState.hideTimer = setTimeout(() => hideDropOverlay(), 4000);
		}
	}

	function dropStatusLabel(status) {
		if (status === 'done') return '已完成';
		if (status === 'failed') return '失败';
		if (status === 'running') return '导入中';
		if (status === 'cancelled') return '已取消';
		if (status === 'skipped') return '已跳过';
		return '排队中';
	}

	/** 拖入入口：分流 + 串行排队。 */
	async function handleDroppedFiles(fileList) {
		const files = Array.from(fileList || []).filter(Boolean);
		if (!files.length) return;
		if (dropState.running) {
			toast('上一次导入还在进行，请等它完成或先取消');
			return;
		}
		dropState.queue = files.map(f => ({
			name: f.name,
			file: f,
			kind: core.classifyDroppedFile(f.name),
			status: 'pending',
			message: '',
			bytesText: '',
		}));
		dropState.running = true;
		dropState.cancelled = false;
		dropState.operationId = '';
		renderDropProgress();
		let failed = 0;
		for (const item of dropState.queue) {
			if (dropState.cancelled) {
				item.status = 'cancelled';
				continue;
			}
			if (item.kind.kind === 'unsupported') {
				item.status = 'failed';
				item.message = item.kind.message;
				failed++;
				renderDropProgress();
				continue;
			}
			item.status = 'running';
			renderDropProgress();
			try {
				if (item.kind.kind === 'bundle') {
					await importDroppedBundle(item);
				} else {
					await importDroppedMod(item);
				}
				item.status = 'done';
			} catch (err) {
				if ((err && err.cancelled) || dropState.cancelled) {
					item.status = 'cancelled';
				} else {
					item.status = 'failed';
					item.message = errText(err, '导入失败');
					failed++;
				}
			}
			renderDropProgress();
		}
		dropState.running = false;
		dropState.operationId = '';
		renderDropProgress();
		const p = core.dropProgress(dropState.queue);
		if (p.failed) toast('导入结束：' + p.done + ' 成功 · ' + p.failed + ' 失败');
		else toast('导入完成：' + p.done + ' 个文件');
		failed = failed;
	}

	/** 拖入进度的字节数格式（已传/总量/百分比用同一口径，避免与 api.js 的字符串混用）。 */
	function fmtDropBytes(n) {
		if (!n && n !== 0) return '—';
		if (n >= 1024 * 1024 * 1024) return (n / 1024 / 1024 / 1024).toFixed(1) + ' GB';
		if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
		if (n >= 1024) return (n / 1024).toFixed(0) + ' KB';
		return n + ' B';
	}

	/**
	 * .zip：先按整合包做分块上传（begin → chunk → finish）。
	 * 服务端判定「这不是可用的整合包」时（缺少 dependencies / 没有 modrinth.index.json 等结构类错误）
	 * 回退成资源包导入并把判定依据写进提示 —— 判定依据是**服务端返回的错误类型**（结构错误）而不是文件后缀。
	 * 网络超时/取消不触发回退（那是环境/用户行为，不是文件类型）。
	 */
	async function importDroppedBundle(item) {
		const opId = 'drop-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
		dropState.operationId = opId;
		let res;
		try {
			res = await window.SG.api.importInstanceChunked(item.file, opId, (sent, total, ratio) => {
				// 字节级进度：已传/总量/百分比。传完后服务端转后台解析，界面给出明确阶段。
				item.bytesText = fmtDropBytes(sent) + ' / ' + fmtDropBytes(total) + ' · ' + Math.round((ratio || 0) * 100) + '%';
				item.message = (ratio || 0) >= 1 ? '已上传，服务端解析元数据并生成实例…' : '';
				if (dropState.queue.length) renderDropProgress();
			});
			item.message = '';
		} catch (err) {
			const message = errText(err, '');
			const structural = /整合包|dependencies|modrinth|manifest|结构|格式|缺少|不是|无效|unsupported/i.test(message)
				&& !/超时|timeout|取消|cancel/i.test(message);
			const inst = currentInstance();
			if (structural && inst) {
				const base64 = await fileToBase64(item.file);
				const packed = await window.SG.api.importPack(inst.id, 'resource', item.file.name, base64);
				await loadInstancePacks(inst);
				parseStage();
				toast('已按资源包导入（服务端判定这不是可用的整合包：' + message + '）：' + (packed.fileName || item.file.name));
				return;
			}
			throw err;
		}
		const list = await window.SG.api.getInstances();
		STATE.instances = Array.isArray(list) ? list : STATE.instances;
		const createdId = (res && res.instanceId) || '';
		const created = STATE.instances.find(i => i.id === createdId) || STATE.instances.find(i => i.name === (res && res.name)) || null;
		if (created) {
			goToView('instance');
			await selectInstance(created.id, { keepView: true });
			toast('已导入整合包并创建实例：' + created.name);
		} else {
			parseStage();
		}
	}

	/** .jar 模组：导入到当前实例 mods；没有实例时给明确引导（不静默失败）。 */
	async function importDroppedMod(item) {
		const inst = currentInstance();
		if (!inst) {
			throw new Error('请先选择或新建一个实例，再把 .jar 模组拖进来（.zip 整合包可以直接拖入，会自动建实例）');
		}
		if (item.file.size > DROP_MOD_BASE64_LIMIT) {
			throw new Error('这个 .jar 超过 256 MB，暂不支持通过拖入导入');
		}
		const base64 = await fileToBase64(item.file);
		await window.SG.api.importLocalMod(inst.id, item.file.name, base64);
		await loadInstanceMods(inst);
		parseStage();
		toast('已导入模组：' + item.file.name);
	}

	function fileToBase64(file) {
		return new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => {
				const out = String(reader.result || '');
				const comma = out.indexOf(',');
				resolve(comma >= 0 ? out.slice(comma + 1) : out);
			};
			reader.onerror = () => reject(reader.error || new Error('读取文件失败'));
			reader.readAsDataURL(file);
		});
	}

	async function cancelDroppedImport() {
		const opId = dropState.operationId;
		dropState.cancelled = true;
		if (opId && window.SG.api.cancelImport) {
			try { await window.SG.api.cancelImport(opId); } catch { }
		}
		toast('已取消导入');
		renderDropProgress();
	}

	/** 全窗口拦截：任何 dragover/drop 都不交给 WebView2 默认处理。 */
	function setupDropZone() {
		document.addEventListener('dragenter', e => {
			e.preventDefault();
			dropState.depth++;
			const dt = e.dataTransfer;
			const files = dt && dt.files && dt.files.length ? Array.from(dt.files) : [];
			showDropOverlay(files.length ? files : []);
		}, true);
		document.addEventListener('dragover', e => {
			e.preventDefault();
			if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
		}, true);
		document.addEventListener('dragleave', e => {
			e.preventDefault();
			dropState.depth = Math.max(0, dropState.depth - 1);
			if (dropState.depth === 0 && !dropState.running) hideDropOverlay();
		}, true);
		document.addEventListener('drop', e => {
			// 必须 preventDefault：否则 WebView2 会把文件当下载/导航处理。
			e.preventDefault();
			e.stopPropagation();
			dropState.depth = 0;
			if (!dropState.running) hideDropOverlay();
			const dt = e.dataTransfer;
			const files = dt && dt.files ? Array.from(dt.files) : [];
			if (files.length) void handleDroppedFiles(files);
		}, true);
	}

	/* ================= 新建 / 导入实例（t89） ================= */

	/**
	 * 「+」菜单：新建实例（可用）+ 导入整合包（当前没有真实链路，必须 disabled 且写明「即将支持」）。
	 * 入口就是 v2.html 里既有的 #v2BtnAddInstance，这里只绑行为，不新增第二个按钮。
	 */
	function openAddInstanceMenu() {
		const anchor = $('#v2BtnAddInstance');
		if (!anchor) return;
		openMenu(anchor, [
			{ label: '新建实例', kbd: 'Enter', run: () => openCreateInstanceForm(anchor) },
			{ label: '导入整合包', disabled: true, tag: '即将支持', title: '即将支持' },
		]);
	}

	/** 新建实例表单（同一浮层里就地展开，不弹原生对话框）。 */
	function openCreateInstanceForm(anchor) {
		const menu = ensureMenu();
		menu.innerHTML = `
			<form class="v2-inst-create" data-inst-create-form autocomplete="off">
				<label class="v2-cell-muted" for="v2NewInstName">实例名称</label>
				<input class="v2-input" id="v2NewInstName" type="text" maxlength="48" placeholder="例如 生存 1.20" aria-label="实例名称">
				<label class="v2-cell-muted" for="v2NewInstVersion">游戏版本（可留空）</label>
				<input class="v2-input" id="v2NewInstVersion" type="text" placeholder="1.20.1" aria-label="游戏版本">
				<div class="v2-field-error" data-inst-create-err hidden></div>
				<div class="v2-view-head-actions">
					<button class="v2-btn v2-btn-ghost v2-btn-sm" type="button" data-inst-create-cancel>取消</button>
					<button class="v2-btn v2-btn-primary v2-btn-sm" type="submit" data-inst-create-submit>创建</button>
				</div>
			</form>`;
		menu.hidden = false;
		const rect = (anchor || { getBoundingClientRect: () => ({ right: 220, bottom: 120 }) }).getBoundingClientRect();
		const mw = menu.offsetWidth || 236;
		const left = Math.min(window.innerWidth - mw - 10, Math.max(10, rect.right - mw));
		const top = Math.min(window.innerHeight - menu.offsetHeight - 10, rect.bottom + 6);
		menu.style.left = left + 'px';
		menu.style.top = top + 'px';
		const input = $('#v2NewInstName');
		if (input) input.focus();
	}

	/** 表单内联错误（中文、原样展示后端 message）。 */
	function showCreateInstanceError(message) {
		const box = $('[data-inst-create-err]');
		if (!box) return;
		box.textContent = String(message || '');
		box.hidden = !message;
	}

	/**
	 * 提交新建：空名在本地拦下（不发请求）；400 的 message 原样显示；成功后重拉列表，
	 * 选中 id 只读后端回传的 selectedInstanceId（不自己猜）。
	 */
	async function submitCreateInstance() {
		const nameInput = $('#v2NewInstName');
		const versionInput = $('#v2NewInstVersion');
		const name = String((nameInput && nameInput.value) || '').trim();
		const version = String((versionInput && versionInput.value) || '').trim();
		// 本地校验：空名绝不发请求
		if (!name) {
			showCreateInstanceError('实例名称不能为空');
			if (nameInput) nameInput.focus();
			return false;
		}
		showCreateInstanceError('');
		const submit = $('[data-inst-create-submit]');
		if (submit) submit.disabled = true;
		try {
			const res = await sgJson('/api/instances', {
				method: 'POST',
				body: JSON.stringify({ name, version: version || null }),
			});
			// 重拉列表（后端已写 config，这里是唯一真源）
			const list = await window.SG.api.getInstances();
			STATE.instances = Array.isArray(list) ? list : STATE.instances;
			// 只读后端已设的 SelectedInstanceId：不回退、不覆盖
			const selectedId = (res && res.selectedInstanceId) || (res && res.instance && res.instance.id) || null;
			const created = STATE.instances.find(i => i.id === selectedId) || STATE.instances.find(i => i.name === name) || null;
			closeMenu();
			if (created) {
				goToView('instance');
				await selectInstance(created.id, { keepView: true });
				toast('已创建实例：' + created.name);
			} else {
				parseStage();
			}
			return true;
		} catch (err) {
			// 后端 400 的中文 message 原样展示（例如「实例名称已存在」）
			showCreateInstanceError(errText(err, '创建实例失败'));
			return false;
		} finally {
			if (submit) submit.disabled = false;
		}
	}

	/** 判断右键目标是否是可编辑控件（输入/文本域/contenteditable）。 */
	function editableContextTarget(target) {
		if (!target || typeof target.closest !== 'function') return null;
		return target.closest('input,textarea,[contenteditable="true"],[contenteditable=""]');
	}

	/** 当前是否有非空文本选区（输入框或普通文本）。 */
	function hasTextSelection(target) {
		const el = editableContextTarget(target);
		if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
			try {
				return Number(el.selectionStart || 0) < Number(el.selectionEnd || 0);
			} catch (_) {
				return false;
			}
		}
		const sel = window.getSelection && window.getSelection();
		return !!(sel && sel.rangeCount && String(sel.toString() || '').length);
	}

	function copyCurrentSelection(target) {
		try {
			const el = editableContextTarget(target);
			if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
				el.focus();
			}
			document.execCommand('copy');
		} catch (_) { /* 剪贴板被拒时保持页面可用 */ }
	}

	function cutCurrentSelection(target) {
		try {
			const el = editableContextTarget(target);
			if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
				el.focus();
				document.execCommand('cut');
			}
		} catch (_) { /* 剪贴板被拒时保持页面可用 */ }
	}

	async function pasteIntoEditable(target) {
		const el = editableContextTarget(target);
		if (!el) return;
		try {
			const hostText = await requestHostClipboardText();
			let text = hostText;
			if (!text) {
				try { text = await navigator.clipboard.readText(); } catch (_) { text = ''; }
			}
			if (!text) return;
			if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
				el.focus();
				const start = Number(el.selectionStart || 0);
				const end = Number(el.selectionEnd || start);
				el.setRangeText(text, start, end, 'end');
				el.dispatchEvent(new Event('input', { bubbles: true }));
			} else {
				document.execCommand('insertText', false, text);
			}
		} catch (_) {
			try { el.focus(); document.execCommand('paste'); } catch (_) { /* 保留原生控件可用 */ }
		}
	}

	/** 优先向 WebView2 宿主索取系统剪贴板文本；超时/非宿主环境返回 null，再由浏览器 API 兜底。 */
	function requestHostClipboardText() {
		return new Promise(resolve => {
			let settled = false;
			const finish = value => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				if (window.__pgReceiveClipboardText === receive) delete window.__pgReceiveClipboardText;
				resolve(String(value == null ? '' : value));
			};
			const receive = payload => finish(payload && payload.text);
			window.__pgReceiveClipboardText = receive;
			postHostMessage({ type: 'clipboard-read' });
			const timer = setTimeout(() => finish(''), 800);
		});
	}

	function selectAllInContext(target) {
		const el = editableContextTarget(target);
		if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
			el.focus();
			el.select();
			return;
		}
		try {
			const sel = window.getSelection();
			const range = document.createRange();
			range.selectNodeContents(document.body);
			sel.removeAllRanges();
			sel.addRange(range);
		} catch (_) { /* 选择失败不影响菜单关闭 */ }
	}

	/** 右键菜单：非输入且无选区时不弹任何菜单；其余按可编辑/仅选区给复制/粘贴/全选（输入框加剪切）。 */
	function openContextMenu(event) {
		const target = event.target;
		const editable = editableContextTarget(target);
		const selected = hasTextSelection(target);
		event.preventDefault();
		if (!editable && !selected) {
			closeMenu();
			return;
		}
		const items = [];
		if (editable) {
			items.push({ label: '剪切', disabled: !selected, tag: '无选中文本', run: () => cutCurrentSelection(target) });
			items.push({ label: '复制', disabled: !selected, tag: '无选中文本', run: () => copyCurrentSelection(target) });
			items.push({ label: '粘贴', run: () => void pasteIntoEditable(target) });
			items.push({ label: '全选', run: () => selectAllInContext(target) });
		} else {
			items.push({ label: '复制', disabled: !selected, run: () => copyCurrentSelection(target) });
			items.push({ label: '粘贴', disabled: true, tag: '请输入框内使用', title: '请输入框内使用' });
			items.push({ label: '全选', run: () => selectAllInContext(target) });
		}
		openMenu(null, items, { x: event.clientX, y: event.clientY });
	}

	/* ================= 事件绑定 ================= */

	function bindEvents() {
		document.addEventListener('contextmenu', openContextMenu);
		document.addEventListener('keydown', event => {
			const menu = $('#v2Menu');
			if (event.key === 'Escape' && menu && !menu.hidden) {
				event.preventDefault();
				event.stopImmediatePropagation();
				closeMenu();
			}
		}, true);
		// 窗口控制与原生拖拽
		// t89：实例「+」原本是死按钮（v2.html 有这个 id，但 shell 里 0 处绑定）。
		setupDropZone();
		document.addEventListener('click', e => {
			if (e.target.closest('#v2DropCancel')) {
				void cancelDroppedImport();
			}
		});
		const addInstanceBtn = $('#v2BtnAddInstance');
		if (addInstanceBtn) {
			addInstanceBtn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); openAddInstanceMenu(); });
		}
		document.addEventListener('submit', e => {
			if (!e.target.closest('[data-inst-create-form]')) return;
			e.preventDefault();
			void submitCreateInstance();
		});
		$('#v2WcMin').addEventListener('click', () => postHostMessage({ type: 'window-control', action: 'minimize' }));
		$('#v2WcMax').addEventListener('click', () => postHostMessage({ type: 'window-control', action: 'toggle-maximize' }));
		$('#v2WcClose').addEventListener('click', () => postHostMessage({ type: 'window-control', action: 'close' }));

		let draggingWin = false;
		document.addEventListener('mousedown', e => {
			if (e.button !== 0) return;
			if (!e.target.closest('[data-win-drag="true"]')) return;
			if (e.target.closest('button, input, a')) return;
			draggingWin = true;
			postHostMessage({ type: 'drag-start' });
		});
		window.addEventListener('mousemove', () => {
			if (draggingWin) postHostMessage({ type: 'drag-move' });
		});
		window.addEventListener('mouseup', () => {
			if (draggingWin) {
				draggingWin = false;
				postHostMessage({ type: 'drag-end' });
			}
		});

		// 侧栏折展与拖拽宽度
		const app = $('#v2App');
		$('#v2BtnCollapseSidebar').addEventListener('click', () => {
			app.classList.add('is-sidebar-collapsed');
			$('#v2BtnExpandSidebar').hidden = false;
		});
		$('#v2BtnExpandSidebar').addEventListener('click', () => {
			app.classList.remove('is-sidebar-collapsed');
			$('#v2BtnExpandSidebar').hidden = true;
		});

		let resizingSide = false;
		$('#v2Splitter').addEventListener('mousedown', () => { resizingSide = true; });
		window.addEventListener('mousemove', e => {
			if (!resizingSide) return;
			const next = Math.max(204, Math.min(320, e.clientX));
			document.documentElement.style.setProperty('--v2-sidebar-w', next + 'px');
		});
		window.addEventListener('mouseup', () => { resizingSide = false; });

		// 侧栏搜索与加载器筛选
		$('#v2InstSearch').addEventListener('input', e => {
			STATE.instSearch = e.target.value;
			renderSidebarInstances();
		});
		$('#v2LoaderPills').addEventListener('click', e => {
			const btn = e.target.closest('[data-loader-filter]');
			if (!btn) return;
			STATE.loaderFilter = btn.getAttribute('data-loader-filter');
			$$('[data-loader-filter]').forEach(b => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
			renderSidebarInstances();
		});

		// 点击侧栏实例
		$('#v2InstList').addEventListener('click', e => {
			const btn = e.target.closest('[data-inst-id]');
			if (!btn) return;
			selectInstance(btn.getAttribute('data-inst-id'));
		});

		// 顶栏外观快捷胶囊 + 侧栏导航
		$('#v2ThemePill').addEventListener('click', () => {
			goToView(STATE.activeView === 'settings' ? 'instance' : 'settings');
		});

		document.addEventListener('click', async e => {
			// 关闭菜单
			if (!e.target.closest('#v2Menu') && !e.target.closest('#v2BtnInstMore') && !e.target.closest('#v2BtnLaunchMenu')) {
				closeMenu();
			}

			// ---- R1 / W1-2：零实例首次启动黄金路径 ----
			if (e.target.closest('#v2GoldenContinueAccount')) { goldenSetStep(2); return; }
			if (e.target.closest('#v2GoldenBackAccount')) { goldenSetStep(1); return; }
			if (e.target.closest('#v2GoldenOpenAccountSettings')) { goldenOpenAccountSettings(); return; }
			if (e.target.closest('#v2GoldenAddOffline')) { await goldenAddOfflineAccount(); return; }
			if (e.target.closest('#v2GoldenRetryVersions')) { STATE.golden.versionsLoaded = false; void goldenLoadVersions(true); return; }
			if (e.target.closest('#v2GoldenStartInstall')) { await goldenStartInstall(); return; }
			if (e.target.closest('#v2GoldenRetry')) { goldenRetry(); return; }
			if (e.target.closest('#v2GoldenLaunch')) { await goldenLaunch(); return; }
			if (e.target.closest('#v2GoldenEnterWorkspace')) { goldenEnterWorkspace(); return; }

			// ---- R4 / W1-3：日志页错误卡动作 + 脱敏诊断包预览/下载 ----
			const supportAct = e.target.closest('[data-support-action]');
			if (supportAct) {
				const action = supportAct.getAttribute('data-support-action');
				if (action === 'copy-error') $('#v2BtnCopyError')?.click();
				else if (action === 'open-logs') $('#v2BtnOpenLogsDir')?.click();
				return;
			}
			if (e.target.closest('#v2BtnSupportBundle')) { await openSupportBundlePreview(); return; }
			if (e.target.closest('#v2BtnDownloadBundle')) { await downloadSupportBundle(); return; }
			if (e.target.closest('#v2BtnCancelBundle')) {
				STATE.support.bundlePreview = null;
				STATE.support.bundleError = '';
				renderStage();
				return;
			}

			// 新建实例表单内的取消
			if (e.target.closest('[data-inst-create-cancel]')) {
				closeMenu();
				return;
			}
			// 菜单项
			const mItem = e.target.closest('[data-menu-idx]');
			if (mItem) {
				const menu = $('#v2Menu');
				const item = menu._items && menu._items[Number(mItem.getAttribute('data-menu-idx'))];
				closeMenu();
				if (item && typeof item.run === 'function') item.run();
				return;
			}

			// 侧栏导航
			const navBtn = e.target.closest('[data-v2-nav]');
			if (navBtn) {
				goToView(navBtn.getAttribute('data-v2-nav'));
				return;
			}

			// 返回实例工作台
			if (e.target.closest('#v2BackToWorkspace')) {
				goToView('instance');
				return;
			}

			// ---- 全局设置：目录分组 / 保存 / 下载源 / 开关 / 检查更新 ----
			if (e.target.closest('#v2BtnClearSettingsSearch')) { STATE.settingsSearch = ''; renderStage(); return; }
			const quickJumpBtn = e.target.closest('[data-quick-jump]');
			if (quickJumpBtn) {
				STATE.settingsGroup = quickJumpBtn.getAttribute('data-quick-jump');
				STATE.settingsAlert = '';
				STATE.settingsSaved = '';
				renderStage();
				return;
			}
			const a11yFontBtn = e.target.closest('[data-a11y-font]');
			if (a11yFontBtn) {
				const v = Number(a11yFontBtn.getAttribute('data-a11y-font'));
				if ([100, 112, 125].includes(v)) { STATE.a11y.fontScale = v; saveA11yPrefs(); applyA11yPrefs(); renderStage(); }
				return;
			}
			const a11yDensityBtn = e.target.closest('[data-a11y-density]');
			if (a11yDensityBtn) {
				STATE.a11y.density = a11yDensityBtn.getAttribute('data-a11y-density') === 'compact' ? 'compact' : 'comfortable';
				saveA11yPrefs(); applyA11yPrefs(); renderStage();
				return;
			}
			const a11yToggleBtn = e.target.closest('[data-a11y-toggle]');
			if (a11yToggleBtn) {
				const field = a11yToggleBtn.getAttribute('data-a11y-toggle');
				if (field === 'reduceMotion' || field === 'highContrast') {
					STATE.a11y[field] = !STATE.a11y[field];
				saveA11yPrefs(); applyA11yPrefs(); renderStage();
				}
				return;
			}
			const reloginStartBtn = e.target.closest('[data-account-relogin-start]');
			if (reloginStartBtn) {
				if (STATE.accountRelogin) return;
				const id = reloginStartBtn.getAttribute('data-account-relogin-start');
				try {
					const res = await sgJson('/api/accounts/microsoft/device', { method: 'POST', body: '{}' });
					if (!res || res.ok === false) throw new Error((res && res.message) || '无法开始微软设备码登录');
					STATE.accountRelogin = {
						accountId: id || '',
						userCode: res.userCode || '',
						verificationUri: res.verificationUri || '',
						verificationUriComplete: res.verificationUriComplete || '',
						message: '',
						checking: false,
					};
					renderStage();
				} catch (err) {
					toast('无法开始重新登录：' + errCodeText(err) + errText(err, '本地服务拒绝'));
				}
				return;
			}
			if (e.target.closest('[data-account-relogin-open]')) {
				const r = STATE.accountRelogin;
				const link = r && (r.verificationUriComplete || r.verificationUri);
				if (link) window.open(link, '_blank', 'noopener,noreferrer');
				return;
			}
			if (e.target.closest('[data-account-relogin-cancel]')) {
				STATE.accountRelogin = null;
				renderStage();
				return;
			}
			if (e.target.closest('[data-account-relogin-check]')) {
				const r = STATE.accountRelogin;
				if (!r || r.checking) return;
				r.checking = true;
				renderStage();
				try {
					const res = await sgJson('/api/accounts/microsoft/device/poll', { method: 'POST', body: '{}' });
					if (res && res.ok !== false && res.status === 'completed') {
						if (res.account && res.account.id) {
							STATE.accounts = STATE.accounts.map(a => a.id === res.account.id ? Object.assign({}, a, res.account) : a);
						}
						STATE.accountRelogin = null;
						renderAccount();
						toast('重新登录成功；账号与存档保持不变');
					} else if (res && res.status === 'pending') {
						r.message = '尚未完成授权，请在浏览器完成后再检查。';
					} else {
						r.message = (res && res.message) || '登录状态未完成，请重新开始登录。';
					}
				} catch (err) {
					r.message = '检查登录状态失败：' + errCodeText(err) + errText(err, '本地服务拒绝');
				} finally {
					if (STATE.accountRelogin) STATE.accountRelogin.checking = false;
					renderStage();
				}
				return;
			}
			const refreshAccountBtn = e.target.closest('[data-account-refresh]');
			if (refreshAccountBtn) {
				const accountId = refreshAccountBtn.getAttribute('data-account-refresh');
				if (!accountId || STATE.accountRefreshingId) return;
				STATE.accountRefreshingId = accountId;
				renderStage();
				try {
					const res = await sgJson('/api/accounts/' + encodeURIComponent(accountId) + '/refresh-session', { method: 'POST', body: '{}' });
					if (res && res.account) {
						STATE.accounts = STATE.accounts.map(a => a.id === accountId ? Object.assign({}, a, res.account) : a);
					}
					renderAccount();
					toast((res && res.message) || '会话已刷新');
				} catch (err) {
					toast('刷新会话失败：' + errCodeText(err) + errText(err, '本地服务拒绝刷新') + '；账号与存档保持不变');
				} finally {
					STATE.accountRefreshingId = null;
					renderStage();
				}
				return;
			}
			const removeAccountBtn = e.target.closest('[data-account-remove]');
			if (removeAccountBtn) {
				const accountId = removeAccountBtn.getAttribute('data-account-remove');
				if (!accountId || STATE.accountRemovingId) return;
				if (STATE.pendingRemoveAccountId !== accountId) {
					STATE.pendingRemoveAccountId = accountId;
					renderStage();
					return;
				}
				STATE.pendingRemoveAccountId = null;
				STATE.accountRemovingId = accountId;
				renderStage();
				try {
					const res = await sgJson('/api/accounts/' + encodeURIComponent(accountId), { method: 'DELETE' });
					let refreshedAccounts = null;
					try {
						if (window.SG.api && typeof window.SG.api.getAccounts === 'function') {
							const data = await window.SG.api.getAccounts();
							if (data && Array.isArray(data.accounts)) refreshedAccounts = data.accounts;
						}
					} catch (_) { refreshedAccounts = null; }
					if (refreshedAccounts) {
						// 优先用完整 getAccounts 映射（capes/skins/session/selected），避免删除后账号卡退化成服务端 summary 形状。
						STATE.accounts = refreshedAccounts;
						const selected = refreshedAccounts.find(a => a.selected) || refreshedAccounts.find(a => a.id === (res && res.selectedAccountId)) || refreshedAccounts[0] || null;
						STATE.selectedAccountId = selected ? selected.id : null;
					} else if (res && Array.isArray(res.accounts)) {
						STATE.accounts = res.accounts.map(a => Object.assign({}, a, { selected: a.id === res.selectedAccountId }));
						STATE.selectedAccountId = res.selectedAccountId || (STATE.accounts[0] && STATE.accounts[0].id) || null;
					} else {
						STATE.accounts = STATE.accounts.filter(a => a.id !== accountId);
					}
					renderAccount();
					toast('已移除账号，存档与实例保持不变');
				} catch (err) {
					toast('移除账号失败：' + errText(err, '本地服务拒绝移除'));
				} finally {
					STATE.accountRemovingId = null;
					renderStage();
				}
				return;
			}
			const groupBtn = e.target.closest('[data-set-group-key]');
			if (groupBtn) {
				STATE.settingsGroup = groupBtn.getAttribute('data-set-group-key');
				STATE.settingsAlert = '';
				STATE.settingsSaved = '';
				renderStage();
				if (STATE.settingsGroup === 'update' && !STATE.updateStatus && !STATE.updateStatusLoading && !STATE.updateStatusError) loadUpdateStatus();
				if (STATE.settingsGroup === 'download' && !STATE.sources && !STATE.sourcesLoading && !STATE.sourcesError) loadSources();
				if (STATE.settingsGroup === 'storage' && !STATE.storageCleanup && !STATE.storageCleanupLoading && !STATE.storageCleanupError) loadStorageCleanup();
				return;
			}
			const gSwitch = e.target.closest('[data-global-switch]');
			if (gSwitch) {
				const on = gSwitch.getAttribute('aria-checked') === 'true';
				gSwitch.setAttribute('aria-checked', on ? 'false' : 'true');
				// 自动内存开关联动滑杆可用性（不整页重绘，避免丢焦点）
				if (gSwitch.getAttribute('data-global-field') === 'useAutoMemory') {
					const range = $('#v2SetGlobalMemory');
					const label = $('#v2SetGlobalMemoryVal');
					if (range) range.disabled = !on;
					if (label) label.textContent = !on ? core.memoryGbText(Number(range && range.value) || 4096) : '自动';
				}
				return;
			}
			if (e.target.closest('#v2BtnSaveGlobal')) {
				if (isFutureSchema()) { toast('配置来自更新版本，已启用只读保护：请升级启动器后再保存。'); return; }
				await saveGlobalSettings();
				return;
			}
			if (e.target.closest('#v2BtnClearCurseForgeKey')) {
				if (isFutureSchema()) { toast('配置来自更新版本，已启用只读保护：请升级启动器后再清除 Key。'); return; }
				await clearCurseForgeKey();
				return;
			}
			if (e.target.closest('#v2BtnTestTranslation')) {
				await testTranslationConnection();
				return;
			}
			const sourceBtn = e.target.closest('[data-source-select]');
			if (sourceBtn) {
				await selectDownloadSource(sourceBtn.getAttribute('data-source-select'));
				return;
			}
			if (e.target.closest('#v2BtnCheckUpdateNow')) {
				await checkUpdateNow();
				return;
			}
			if (e.target.closest('#v2BtnClearUpdateCache')) {
				try {
					const res = await sgJson('/api/update/cache/clear', { method: 'POST', body: '{}' });
					if (STATE.updateCheck && STATE.updateCheck.fromCache) STATE.updateCheck = null;
					toast((res && res.message) || '已清除本机离线更新清单缓存。');
					renderStage();
				} catch (err) {
					toast('清除离线缓存失败：' + errText(err, '本地服务拒绝'));
				}
				return;
			}
			if (e.target.closest('#v2BtnOpenInstanceDir')) {
				await runStateAction('open-instance-dir');
				return;
			}

			// ---- 发现资源 ----
			const contentLang = e.target.closest('[data-content-lang]');
			if (contentLang) {
				STATE.content.langMode = core.normalizeContentLangMode(contentLang.getAttribute('data-content-lang'));
				renderStage();
				return;
			}
			const toggleOrig = e.target.closest('[data-content-toggle-orig]');
			if (toggleOrig) {
				const id = toggleOrig.getAttribute('data-content-toggle-orig');
				STATE.content.expandedOrig[id] = !STATE.content.expandedOrig[id];
				updateContentDetailInPlace(true);
				return;
			}
			const mtBtn = e.target.closest('[data-content-machine-translate]');
			if (mtBtn) {
				await machineTranslateContent(mtBtn.getAttribute('data-content-machine-translate'));
				return;
			}
			const toggleDesc = e.target.closest('[data-content-toggle-desc]');
			if (toggleDesc) {
				const id = toggleDesc.getAttribute('data-content-toggle-desc');
				STATE.content.expandedDesc[id] = !STATE.content.expandedDesc[id];
				updateContentDetailInPlace(true);
				return;
			}
			if (e.target.closest('#v2ContentRefresh')) {
				await loadContent();
				return;
			}
			if (e.target.closest('#v2ContentMore')) {
				await loadContent({ append: true });
				return;
			}
			const contentSource = e.target.closest('[data-content-source]');
			if (contentSource) {
				STATE.contentFilters = core.contentFilters(Object.assign({}, STATE.contentFilters, {
					source: contentSource.getAttribute('data-content-source'),
				}));
				await loadContent();
				return;
			}
			const contentRow = e.target.closest('[data-content-id]');
			if (contentRow) {
				const id = contentRow.getAttribute('data-content-id');
				STATE.content.selectedId = id;
				const rows = $$('#v2ContentList [data-content-id]');
				STATE.listIndex.content = Math.max(0, rows.indexOf(contentRow));
				updateContentSelectionInPlace(id);
				return;
			}
			if (e.target.closest('#v2ContentInstall')) {
				await installContentProject(STATE.content.selectedId);
				return;
			}
			if (e.target.closest('#v2ContentCopyId')) {
				const id = STATE.content.selectedId;
				toast(id && copyText(id) ? '已复制项目 ID：' + id : '复制失败：剪贴板不可用');
				return;
			}
			// 缺 CurseForge Key 的失败卡：直达「全局设置 → 下载」并聚焦 Key 输入框。
			if (e.target.closest('[data-content-open-cf-settings]')) {
				STATE.settingsGroup = 'download';
				goToView('settings');
				const keyInput = $('#v2SetCurseForgeKey');
				if (keyInput) keyInput.focus();
				return;
			}

			// ---- 版本下载 ----
			if (e.target.closest('#v2DownloadsRefresh')) {
				await Promise.all([loadVersions(), loadDownloads(), loadStorage()]);
				syncDownloadPolling();
				renderStage();
				return;
			}
			const versionType = e.target.closest('[data-version-type]');
			if (versionType) {
				STATE.versionFilters.type = versionType.getAttribute('data-version-type');
				renderStage();
				return;
			}
			if (e.target.closest('[data-version-switch]')) {
				STATE.versionFilters.installedOnly = !STATE.versionFilters.installedOnly;
				renderStage();
				return;
			}
			const versionInstall = e.target.closest('[data-version-install]');
			if (versionInstall) {
				versionInstall.disabled = true;
				await installVersionById(versionInstall.getAttribute('data-version-install'));
				return;
			}
			if (e.target.closest('#v2DlAsideToggle')) {
				STATE.dlAsideOpen = !STATE.dlAsideOpen;
				const aside = $('#v2DlAside');
				const toggleBtn = $('#v2DlAsideToggle');
				if (aside && toggleBtn) {
					aside.classList.toggle('is-collapsed', !STATE.dlAsideOpen);
					toggleBtn.setAttribute('aria-expanded', STATE.dlAsideOpen ? 'true' : 'false');
				} else {
					renderStage();
				}
				return;
			}
			const taskBtn = e.target.closest('[data-task-pause], [data-task-resume], [data-task-retry]');
			if (taskBtn) {
				const action = taskBtn.hasAttribute('data-task-pause') ? 'pause'
					: taskBtn.hasAttribute('data-task-resume') ? 'resume' : 'retry';
				const id = taskBtn.getAttribute('data-task-' + action);
				taskBtn.disabled = true;
				await runTaskAction(action, id);
				return;
			}
			if (e.target.closest('#v2BtnCleanCache')) {
				await cleanDownloadCache();
				return;
			}

			// ---- 皮肤 3D ----
			if (e.target.closest('#v2SkinLoad3d') || e.target.closest('#v2SkinRetry')) {
				await ensureSkin3d();
				return;
			}
			const skinItem = e.target.closest('[data-skin-id]');
			if (skinItem) {
				STATE.skins.skinId = skinItem.getAttribute('data-skin-id');
				STATE.skins.modelTouched = false;
				const skin = currentSkin();
				if (skin) STATE.skins.model = core.skinModelNormalize(skin.model || STATE.skins.model);
				updateSkinSelectionInPlace();
				return;
			}
			const skinModel = e.target.closest('[data-skin-model]');
			if (skinModel) {
				STATE.skins.modelTouched = true;
				STATE.skins.model = core.skinModelNormalize(skinModel.getAttribute('data-skin-model'));
				updateSkinSelectionInPlace();
				return;
			}
			const capeItem = e.target.closest('[data-cape-id]');
			if (capeItem) {
				STATE.skins.capeId = capeItem.getAttribute('data-cape-id');
				const cape = currentCape();
				STATE.skins.note = (cape && cape.url)
					? '披风纹理需由本机账户代理取图；取不到时会明确提示。'
					: '该披风没有可用纹理地址，预览保持无披风（不伪造形状）。';
				updateSkinSelectionInPlace();
				return;
			}
			if (e.target.closest('[data-cape-none]')) {
				STATE.skins.capeId = null;
				STATE.skins.note = '';
				updateSkinSelectionInPlace();
				return;
			}

			// ---- 存储与清理（t70）：刷新预览 / 二次确认后清理 ----
			if (e.target.closest('#v2StorageRefresh')) {
				await loadStorageCleanup();
				return;
			}
			if (e.target.closest('#v2StorageClean')) {
				await runStorageCleanup();
				return;
			}

			// ---- 游玩统计 ----
			if (e.target.closest('#v2PlaytimeRefresh')) {
				await loadStats();
				return;
			}

			// ---- 资讯 ----
			if (e.target.closest('#v2NewsRefresh')) {
				await loadNews(true);
				return;
			}
			const newsItem = e.target.closest('[data-news-id]');
			if (newsItem) {
				STATE.news.selectedId = newsItem.getAttribute('data-news-id');
				STATE.news.notice = '';
				renderStage();
				return;
			}
			if (e.target.closest('#v2NewsBack')) {
				STATE.news.selectedId = null;
				renderStage();
				return;
			}
			const newsLink = e.target.closest('[data-news-open-link]');
			if (newsLink) {
				await openNewsLinkById(newsLink.getAttribute('data-news-open-link'));
				return;
			}

			// 实例页签
			const tabBtn = e.target.closest('[data-v2-tab]');
			if (tabBtn) {
				STATE.activeTab = tabBtn.getAttribute('data-v2-tab');
				STATE.shotPreview = null;
				await ensureTabData(STATE.activeTab, currentInstance());
				renderStage();
				return;
			}

			// 模组启停开关
			const toggleBtn = e.target.closest('[data-mod-toggle]');
			if (toggleBtn) {
				e.stopPropagation();
				await toggleModEnabled(toggleBtn.getAttribute('data-mod-toggle'));
				return;
			}

			// 点击模组行选中并展开 Inspector（原地更新选中与详情，不重建模组列表）
			const modRow = e.target.closest('[data-mod-file]');
			if (modRow) {
				STATE.selectedModFile = modRow.getAttribute('data-mod-file');
				STATE.modDeleteArm = null;
				STATE.inspectorOpen = true;
				updateModSelectionInPlace();
				return;
			}

			// Mod 状态筛选
			const mf = e.target.closest('[data-mod-filter]');
			if (mf) {
				STATE.modFilter = mf.getAttribute('data-mod-filter');
				renderStage();
				return;
			}

			// Inspector 按钮
			if (e.target.closest('#v2InspClose')) {
				STATE.inspectorOpen = false;
				updateModSelectionInPlace();
				return;
			}
			if (e.target.closest('#v2InspCopyFile')) {
				const file = STATE.selectedModFile;
				if (!file) { toast('没有选中的模组文件'); return; }
				toast(copyText(file) ? '已复制文件名：' + file : '复制失败：剪贴板不可用');
				return;
			}
			if (e.target.closest('#v2InspDelete')) {
				const mod = STATE.mods.find(m => m.fileName === STATE.selectedModFile);
				if (!mod) return;
				if (STATE.modDeleteArm !== mod.fileName) {
					STATE.modDeleteArm = mod.fileName;
					updateModSelectionInPlace();
					toast(`再次点击「确认删除」才会删除 ${mod.displayName}`);
					return;
				}
				STATE.modDeleteArm = null;
				await deleteModAction(mod.fileName);
				return;
			}

			// 三态骨架里的统一动作（重试 / 打开目录）
			const stateAction = e.target.closest('[data-state-action]');
			if (stateAction) {
				await runStateAction(stateAction.getAttribute('data-state-action'));
				return;
			}

			// 服务器：加入 = 把地址/端口写进实例配置（启动时自动进入该服务器）
			const joinBtn = e.target.closest('[data-server-join]');
			if (joinBtn) {
				const inst = currentInstance();
				const server = STATE.servers.find(s => String(s.id) === joinBtn.getAttribute('data-server-join'));
				if (!inst || !server) return;
				joinBtn.disabled = true;
				try {
					const patch = core.serverJoinPatch(server);
					const res = await window.SG.api.updateInstanceSettings(inst.id, patch);
					if (res && res.ok === false) throw new Error(res.message || res.error || '保存失败');
					inst.serverAddress = patch.serverAddress;
					inst.serverPort = patch.serverPort;
					toast(`启动时将加入 ${core.serverAddressText(server)}`);
					renderStage();
				} catch (err) {
					joinBtn.disabled = false;
					toast('加入服务器失败：' + errText(err));
				}
				return;
			}
			if (e.target.closest('#v2BtnRefreshServers')) {
				await loadInstanceServers();
				renderStage();
				return;
			}
			const serverRow = e.target.closest('.v2-server-row[data-server-row]');
			if (serverRow) {
				const idx = Number(serverRow.getAttribute('data-server-row'));
				if (Number.isFinite(idx) && idx >= 0) {
					STATE.listIndex.servers = idx;
					updateIndexedRowSelectionInPlace('.v2-server-row[data-server-row]', 'data-server-row', idx);
				}
				return;
			}

			// 光影 / 资源包：逐项启停（后端真实重命名 .zip ↔ .zip.disabled）
			const packToggle = e.target.closest('[data-pack-toggle]');
			if (packToggle) {
				const kind = packToggle.getAttribute('data-pack-toggle');
				const file = packToggle.getAttribute('data-pack-toggle-file');
				const inst = currentInstance();
				const list = kind === 'shader' ? STATE.packs.shader : STATE.packs.resource;
				const pack = list.find(p => p.fileName === file);
				if (!inst || !pack) return;
				const displayName = pack.displayName;
				const wasEnabled = !!pack.enabled;
				packToggle.disabled = true;
				try {
					if (window.SG.apiMode !== 'live') {
						// mock/file 演示：本地按同一命名规则翻转，不重算 displayName。
						pack.fileName = core.packToggleNextFileName(pack.fileName, !pack.enabled);
						pack.enabled = !pack.enabled;
					} else {
						await postLocalApi(core.packTogglePath(inst.id, kind), core.packToggleBody(file));
						// 切换后重取列表：展示名由 api 的元数据决定，packDisplayName 只做无元数据兜底。
						await loadInstancePacks(inst);
					}
					toast(`${wasEnabled ? '已停用' : '已启用'} ${displayName}`);
					renderStage();
				} catch (err) {
					packToggle.disabled = false;
					toast('切换失败：' + errText(err));
				}
				return;
			}
			if (e.target.closest('#v2BtnRefreshPacks')) {
				await loadInstancePacks(currentInstance());
				renderStage();
				return;
			}

			// 截图：缩略图 → 大图预览（预览层可点空白 / Esc 关闭）
			const shotCard = e.target.closest('[data-shot-open]');
			if (shotCard) {
				STATE.shotPreview = shotCard.getAttribute('data-shot-open');
				renderStage();
				return;
			}
			if (e.target.closest('#v2ShotClose')) {
				STATE.shotPreview = null;
				renderStage();
				return;
			}
			const shotLayer = $('#v2ShotLayer');
			if (shotLayer && e.target === shotLayer) {
				STATE.shotPreview = null;
				renderStage();
				return;
			}
			if (e.target.closest('#v2BtnRefreshScreenshots')) {
				await loadInstanceScreenshots(currentInstance());
				renderStage();
				return;
			}
			if (e.target.closest('#v2BtnOpenScreenshotsDir')) {
				await openScreenshotDirectory();
				return;
			}

			// 存档：备份与打开目录走实例级真实接口
			const saveBackup = e.target.closest('[data-save-backup]');
			if (saveBackup) {
				const folder = saveBackup.getAttribute('data-save-backup');
				if (!folder) return;
				saveBackup.disabled = true;
				await backupSaveAction(folder);
				saveBackup.disabled = false;
				return;
			}
			const saveOpen = e.target.closest('[data-save-open]');
			if (saveOpen) {
				const folder = saveOpen.getAttribute('data-save-open');
				if (!folder) return;
				await openSaveDirectoryAction(folder);
				return;
			}
			if (e.target.closest('#v2BtnRefreshSaves')) {
				await loadInstanceSaves(currentInstance());
				renderStage();
				return;
			}
			const saveRow = e.target.closest('.v2-world-row[data-save-row]');
			if (saveRow) {
				const idx = Number(saveRow.getAttribute('data-save-row'));
				if (Number.isFinite(idx) && idx >= 0) {
					STATE.listIndex.saves = idx;
					updateIndexedRowSelectionInPlace('.v2-world-row[data-save-row]', 'data-save-row', idx);
				}
				return;
			}

			// 日志：刷新 / 打开目录 / 复制错误行
			if (e.target.closest('#v2BtnRefreshLogs')) {
				await loadLogTail();
				await loadDownloadSources();
				await loadRecoveryPoints();
				await loadLaunchPipeline();
				renderStage();
				return;
			}
			if (e.target.closest('#v2BtnOpenLogsDir')) {
				await openLogDirectory();
				return;
			}
			if (e.target.closest('#v2BtnCopyError')) {
				const line = core.firstErrorLine(STATE.logTail);
				if (!line) { toast('最近日志没有错误行'); return; }
				toast(copyText(line) ? '已复制错误行' : '复制失败：剪贴板不可用');
				return;
			}

			// 模组更新结果面板
			if (e.target.closest('#v2BtnCloseUpdates')) {
				STATE.modUpdates = null;
				renderStage();
				return;
			}

			// 实例设置：自动内存 / 选择 Java / 保存 / 还原
			if (e.target.closest('#v2SetAutoMemory')) {
				STATE.isettingsDraft = STATE.isettingsDraft || buildSettingsDraft(currentInstance());
				STATE.isettingsDraft.useAutoMemory = !STATE.isettingsDraft.useAutoMemory;
				renderStage();
				return;
			}
			if (e.target.closest('#v2BtnPickJava')) {
				await pickJavaForInstance();
				return;
			}
			if (e.target.closest('#v2BtnSaveSettings')) {
				if (isFutureSchema()) { toast('配置来自更新版本，已启用只读保护：请升级启动器后再保存。'); return; }
				await saveInstanceSettings();
				return;
			}
			if (e.target.closest('#v2BtnResetSettings')) {
				STATE.isettingsDraft = buildSettingsDraft(currentInstance());
				STATE.isettingsErrors = {};
				STATE.isettingsAlert = '';
				renderStage();
				return;
			}

			// 启动游戏与操作栏
		if (e.target.closest('#v2BtnLaunch')) { toggleLaunch(); return; }
			if (e.target.closest('#v2BtnRepairAssets')) {
				await repairGameAssets();
				return;
			}
			if (e.target.closest('#v2BtnOpenDir')) {
				await openInstanceDirectoryAction();
				return;
			}
			if (e.target.closest('#v2BtnQuickLogs')) {
				STATE.activeTab = 'logs';
				await loadLogTail();
				renderStage();
				return;
			}
			if (e.target.closest('#v2BtnCheckUpdates')) {
				await loadModUpdates(currentInstance());
				return;
			}
			if (e.target.closest('#v2BtnAddMod')) {
				pickModFile();
				return;
			}
			if (e.target.closest('#v2BtnInstMore')) {
				const inst = currentInstance();
				if (!inst) return;
				openMenu(e.target.closest('#v2BtnInstMore'), [
					{ label: '启动前检查', kbd: 'C', run: () => runPrelaunchCheck(inst) },
					{ label: '复制实例配置', kbd: 'D', run: () => duplicateInstanceAction(inst) },
					{ label: '导出整合包 (.mrpack)', kbd: 'E', run: () => exportInstanceArchive(inst) },
					{ label: '模组二分排查 (Bisect)', kbd: 'B', disabled: true },
					'sep',
					{ label: STATE.instanceDeleteArm === inst.id ? '确认删除实例' : '删除实例', danger: true, run: () => deleteInstanceAction(inst) },
				]);
				return;
			}
			if (e.target.closest('#v2BtnLaunchMenu')) {
				const inst = currentInstance();
				if (!inst) return;
				openMenu(e.target.closest('#v2BtnLaunchMenu'), [
					{ label: '启动前检查', kbd: 'C', run: () => runPrelaunchCheck(inst) },
					{ label: '补齐运行文件', kbd: 'F', run: () => repairInstanceAction(inst) },
					{ label: '导出启动脚本', kbd: 'X', run: () => exportLaunchScript(inst) },
				]);
				return;
			}

			// 外观设置项
			const setMode = e.target.closest('[data-set-mode]');
			if (setMode) {
				const v = setMode.getAttribute('data-set-mode');
				if (v === 'system') {
					STATE.themeOverride = { mode: 'system', variant: null, accent: null };
				} else {
					STATE.themeOverride.mode = 'custom';
					STATE.themeOverride.variant = v;
				}
				applyThemeNow();
				return;
			}
			const setAccent = e.target.closest('[data-set-accent]');
			if (setAccent) {
				STATE.themeOverride.mode = 'custom';
				STATE.themeOverride.accent = setAccent.getAttribute('data-set-accent');
				applyThemeNow();
				return;
			}
			if (e.target.closest('#v2BtnResetSystemTheme')) {
				STATE.themeOverride = { mode: 'system', variant: null, accent: null };
				applyThemeNow();
				toast('已恢复跟随 Windows 系统外观');
				return;
			}

			const createRecoveryEl = e.target.closest('[data-recovery-create]');
			if (createRecoveryEl) {
				await createRecoveryPoint();
				return;
			}
			const scopedRestoreEl = e.target.closest('[data-scoped-restore]');
			if (scopedRestoreEl) {
				await restoreScopedBackup(scopedRestoreEl.getAttribute('data-scoped-restore'));
				return;
			}
			const restoreEl = e.target.closest('[data-recovery-restore]');
			if (restoreEl) {
				await restoreRecoveryPoint(restoreEl.getAttribute('data-recovery-restore'));
				return;
			}

			// W2-1 任务中心抽屉（状态坞旁，始终可打开；数据/能力位全部来自 /api/jobs）
			if (e.target.closest('#v2JobsBtn')) {
				STATE.jobs.open = !STATE.jobs.open;
				await loadJobs();
				return;
			}
			if (e.target.closest('#v2JobsPopClose')) {
				STATE.jobs.open = false;
				renderJobsDrawer();
				return;
			}
			if (e.target.closest('#v2JobsRefresh')) {
				await loadJobs();
				return;
			}
			const jobActionEl = e.target.closest('[data-job-action]');
			if (jobActionEl) {
				await runJobAction(jobActionEl.getAttribute('data-job-target'), jobActionEl.getAttribute('data-job-action'));
				return;
			}

			// 底部状态坞
			if (e.target.closest('#v2StatusDock')) {
				STATE.dockPopOpen = !STATE.dockPopOpen;
				syncStatusDock();
				return;
			}
			if (e.target.closest('#v2DockPopClose')) {
				STATE.dockPopOpen = false;
				syncStatusDock();
				return;
			}
			if (e.target.closest('#v2DockBtnLogs')) {
				STATE.dockPopOpen = false;
				syncStatusDock();
				STATE.activeView = 'instance';
				STATE.activeTab = 'logs';
				await loadLogTail();
				renderBreadcrumb();
				renderStage();
				return;
			}
			if (e.target.closest('#v2DockBtnFolder')) {
				await openInstanceDirectoryAction();
				return;
			}
			if (e.target.closest('#v2DockBtnStop')) {
				toggleLaunch();
				return;
			}

			// 命令面板点击
			if (e.target.closest('#v2CmdTrigger')) { openPalette(); return; }
			if (e.target === $('#v2PaletteLayer')) { closePalette(); return; }
			const palItem = e.target.closest('[data-pal-idx]');
			if (palItem) {
				const idx = Number(palItem.getAttribute('data-pal-idx'));
				const entry = filteredPaletteEntries()[idx];
				closePalette();
				if (entry && typeof entry.run === 'function') entry.run();
			}
		});

		// Mod 搜索输入（不重建输入框焦点）
		document.addEventListener('input', e => {
			if (e.target && e.target.id === 'v2GoldenOfflineName') {
				STATE.golden.offlineName = String(e.target.value || '').slice(0, 32);
			}
			if (e.target && e.target.id === 'v2ModSearch') {
				STATE.modSearch = e.target.value;
				const pos = e.target.selectionStart;
				renderStage();
				const next = $('#v2ModSearch');
				if (next) { next.focus(); next.setSelectionRange(pos, pos); }
			}
			if (e.target && e.target.id === 'v2ServerSearch') {
				STATE.serverSearch = e.target.value;
				const pos = e.target.selectionStart;
				renderStage();
				const next = $('#v2ServerSearch');
				if (next) { next.focus(); next.setSelectionRange(pos, pos); }
			}
			if (e.target && e.target.id === 'v2PaletteInput') {
				STATE.paletteQuery = e.target.value;
				STATE.paletteIdx = 0;
				renderPalette();
			}
			// 发现资源关键词：防抖后走真实搜索；只在输入框仍持有焦点时回填焦点。
			if (e.target && e.target.id === 'v2ContentSearch') {
				STATE.contentFilters.q = e.target.value;
				const input = e.target;
				clearTimeout(contentSearchTimer);
				contentSearchTimer = setTimeout(async () => {
					await loadContent();
					const next = $('#v2ContentSearch');
					if (next && document.activeElement === document.body) {
						next.focus();
						next.setSelectionRange(next.value.length, next.value.length);
					}
					if (input && !input.isConnected) input.blur();
				}, 420);
			}
			// 版本号筛选：本地过滤，不重发接口请求。
			if (e.target && e.target.id === 'v2VersionSearch') {
				STATE.versionFilters.q = e.target.value;
				const pos = e.target.selectionStart;
				renderStage();
				const next = $('#v2VersionSearch');
				if (next) { next.focus(); next.setSelectionRange(pos, pos); }
			}
			// 全局内存滑杆只更新标签，保存时再读值。
			if (e.target && e.target.id === 'v2SetGlobalMemory') {
				const label = $('#v2SetGlobalMemoryVal');
				if (label) label.textContent = core.memoryGbText(Number(e.target.value) || 4096);
				if (STATE.settingsDraft == null) STATE.settingsDraft = {};
				STATE.settingsDraft.maxMemoryMb = Number(e.target.value) || 0;
			}
		});

		// select 变更：资源的类型 / 加载器、皮肤账户——变更即重算并重绘。
		document.addEventListener('change', e => {
			if (e.target && e.target.id === 'v2GoldenVersion') {
				STATE.golden.version = e.target.value || '';
				STATE.golden.error = '';
				return;
			}
			if (e.target && e.target.id === 'v2GoldenLoader') {
				STATE.golden.loader = e.target.value || 'Vanilla';
				return;
			}
			if (e.target && e.target.id === 'v2ContentCategory') {
				STATE.contentFilters = core.contentFilters(Object.assign({}, STATE.contentFilters, { category: e.target.value }));
				loadContent();
				return;
			}
			if (e.target && e.target.id === 'v2ContentLoader') {
				STATE.contentFilters = core.contentFilters(Object.assign({}, STATE.contentFilters, { loader: e.target.value }));
				loadContent();
				return;
			}
			if (e.target && e.target.id === 'v2ContentSort') {
				STATE.contentFilters = core.contentFilters(Object.assign({}, STATE.contentFilters, { sort: e.target.value }));
				loadContent();
				return;
			}
			if (e.target && e.target.id === 'v2ContentVersion') {
				STATE.contentFilters = core.contentFilters(Object.assign({}, STATE.contentFilters, { version: e.target.value }));
				loadContent();
				return;
			}
			if (e.target && e.target.id === 'v2SkinAccount') {
				STATE.skins.accountId = e.target.value || null;
				STATE.skins.skinId = null;
				STATE.skins.modelTouched = false;
				STATE.skins.capeId = null;
				ensureSkinState();
				renderStage();
			}
		});

		// 全局键盘流（Ctrl+K、/、表格 ↑↓/Space、Esc）
		document.addEventListener('keydown', e => {
			if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
				e.preventDefault();
				if (STATE.paletteOpen) closePalette();
				else openPalette();
				return;
			}

			if (STATE.paletteOpen) {
				const list = filteredPaletteEntries();
				if (e.key === 'Escape') { e.preventDefault(); closePalette(); return; }
				if (e.key === 'ArrowDown') {
					e.preventDefault();
					STATE.paletteIdx = (STATE.paletteIdx + 1) % Math.max(1, list.length);
					renderPalette();
					return;
				}
				if (e.key === 'ArrowUp') {
					e.preventDefault();
					STATE.paletteIdx = (STATE.paletteIdx - 1 + Math.max(1, list.length)) % Math.max(1, list.length);
					renderPalette();
					return;
				}
				if (e.key === 'Enter' && list[STATE.paletteIdx]) {
					e.preventDefault();
					const run = list[STATE.paletteIdx].run;
					closePalette();
					run();
				}
				return;
			}

			if (e.key === 'Escape') {
				if (STATE.shotPreview) {
					STATE.shotPreview = null;
					renderStage();
					return;
				}
				// 资讯详情：Esc 先回列表（详情是单列覆盖，不是浮层）。
				if (STATE.activeView === 'news' && STATE.news.selectedId) {
					STATE.news.selectedId = null;
					renderStage();
					return;
				}
				if (STATE.activeView === 'instance' && STATE.activeTab === 'mods' && STATE.inspectorOpen) {
					STATE.inspectorOpen = false;
					renderStage();
					return;
				}
				closeMenu();
				if (STATE.dockPopOpen) { STATE.dockPopOpen = false; syncStatusDock(); }
				return;
			}

			const inInput = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');
			if (e.key === '/' && !inInput) {
				e.preventDefault();
				const search = $('#v2InstSearch');
				if (search) search.focus();
				return;
			}

			// 模组表格键盘上下与 Space 启停
			if (!inInput && STATE.activeView === 'instance' && STATE.activeTab === 'mods') {
				const list = filteredMods();
				if (!list.length) return;
				const idx = list.findIndex(m => m.fileName === STATE.selectedModFile);
				if (e.key === 'ArrowDown') {
					e.preventDefault();
					const next = list[Math.min(list.length - 1, idx + 1)];
					if (next) { STATE.selectedModFile = next.fileName; STATE.inspectorOpen = true; renderStage(); }
				} else if (e.key === 'ArrowUp') {
					e.preventDefault();
					const prev = list[Math.max(0, idx - 1)];
					if (prev) { STATE.selectedModFile = prev.fileName; STATE.inspectorOpen = true; renderStage(); }
				} else if (e.key === ' ' && idx >= 0) {
					e.preventDefault();
					toggleModEnabled(list[idx].fileName);
				}
				return;
			}

			// 其余列表页签：↑↓ 选择行，Space/Enter 执行该行主动作
			if (!inInput && STATE.activeView === 'instance' && STATE.activeTab !== 'mods') {
				if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
					if (moveActiveRow(e.key === 'ArrowDown' ? 1 : -1)) e.preventDefault();
					return;
				}
				if ((e.key === ' ' || e.key === 'Enter') && activeRowCount()) {
					e.preventDefault();
					activateRow();
				}
			}
		});
	}

	if (!core) {
		toast('工作台纯函数层缺失：请确认 v2-workspace-core.js 排在 v2-shell.js 之前');
		return;
	}
	STATE.a11y = loadA11yPrefs();
	setTimeout(() => { hydrateA11yFromServer(); }, 0);
	setTimeout(() => { hydrateNetworkFromServer(); }, 0);
	setInterval(() => { if (document.visibilityState === 'visible') hydrateNetworkFromServer(); }, 20000);
	initThemeFromUrlAndMedia();
	bindEvents();
	bindSettingsInputs();
	document.addEventListener('input', e => {
		if (!e.target || e.target.id !== 'v2SettingsSearch') return;
		STATE.settingsSearch = e.target.value || '';
		renderStage();
		const input = $('#v2SettingsSearch');
		if (input) { input.focus(); try { input.setSelectionRange(input.value.length, input.value.length); } catch (_) { } }
	});
	// W3-3 R7：离线/弱网优先——浏览器断网事件只更新本地状态并给出非阻塞提示，不弹窗、不阻断本地实例操作。
	STATE.networkOnline = (typeof navigator === 'undefined' || navigator.onLine !== false);
	window.addEventListener('offline', () => {
		STATE.networkOnline = false;
		renderBreadcrumb();
		toast('网络已断开：本地实例仍可启动，远端内容与更新检查暂不可用');
	});
	window.addEventListener('online', () => {
		STATE.networkOnline = true;
		renderBreadcrumb();
		toast('网络已恢复：可重试远端内容、更新检查或下载操作');
	});
	loadInitialState();

	// 供自动化烟雾与验收脚本读取当前派生对比度 / 驱动视图路由
	window.__pgV2 = {
		getState: () => STATE,
		// 真机脚本用它验封面失败回退（同 nav/openPalette 一样是显式测试入口）。
		bindCovers,
		openPalette,
		closePalette,
		toggleLaunch,
		selectTab: async tab => {
			STATE.activeTab = String(tab);
			STATE.shotPreview = null;
			await ensureTabData(STATE.activeTab, currentInstance());
			renderStage();
			return STATE.activeTab;
		},
		core: () => core,
		applyTheme: info => {
			STATE.themeOverride = { mode: 'custom', variant: info.variant, accent: info.accent };
			return applyThemeNow();
		},
		resetSystemTheme: () => {
			STATE.themeOverride = { mode: 'system', variant: null, accent: null };
			return applyThemeNow();
		},
		/** 视图路由：与侧栏 / Ctrl+K 走同一入口，返回当前 activeView。 */
		nav: async viewId => {
			goToView(String(viewId || 'instance'));
			return STATE.activeView;
		},
		views: () => core.viewList(),
	};
})();
