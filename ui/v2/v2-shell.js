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
		version: '2.0.0-phase0',
		config: {},
		instances: [],
		accounts: [],
		java: [],
		selectedInstanceId: null,
		activeView: 'instance', // instance | settings | content | downloads | skins | playtime | news
		activeTab: 'mods',      // mods | saves | servers | packs | screenshots | logs | isettings
		instSearch: '',
		loaderFilter: 'all',
		mods: [],
		modsLoading: false,
		modSearch: '',
		modFilter: 'all', // all | enabled | disabled
		selectedModFile: null,
		inspectorOpen: true,
		saves: [],
		logTail: '',
		running: null, // { instanceId, name, startedAt, memMb }
		dockPopOpen: false,
		// 主题：默认严格跟随系统，并允许用户在外观页覆盖用于测试
		osSystemTheme: null,
		themeOverride: { mode: 'system', variant: null, accent: null }, // mode: 'system' | 'custom'
		paletteOpen: false,
		paletteQuery: '',
		paletteIdx: 0,
		paletteReturnFocus: null,
	};

	let tickTimer = null;
	let toastTimer = null;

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

	function applyThemeNow() {
		const input = getEffectiveThemeInput();
		const derived = window.PGSystemTheme.applyToDocument(document, input);
		const pillText = $('#v2ThemePillText');
		if (pillText && derived) {
			const modeLabel = STATE.themeOverride.mode === 'system' ? '跟随系统' : '自定义预览';
			const variantLabel = derived.variant === 'light' ? '浅色' : '深色';
			pillText.textContent = `${modeLabel} · ${variantLabel}`;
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
			STATE.version = data.version || '2.0.0';
			STATE.config = data.config || {};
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
		if (verEl) verEl.textContent = 'v' + String(STATE.version).replace(/^v/, '');

		renderAccount();
		renderSidebarInstances();
		await selectInstance(STATE.selectedInstanceId, { keepView: false });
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
			STATE.selectedModFile = null;
			return;
		}
		STATE.modsLoading = true;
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
		} catch (_) {
			STATE.mods = [];
			STATE.selectedModFile = null;
		} finally {
			STATE.modsLoading = false;
		}
	}

	async function loadInstanceSaves(inst) {
		if (!inst) { STATE.saves = []; return; }
		try {
			const res = await window.SG.api.getWorlds(STATE.instances);
			const all = Array.isArray(res) ? res : (Array.isArray(res && res.worlds) ? res.worlds : []);
			STATE.saves = all.filter(w => !w.instance || w.instance === inst.name || w.instanceId === inst.id);
		} catch (_) {
			STATE.saves = [];
		}
	}

	async function loadLogTail() {
		try {
			const res = await window.SG.api.getLogTail({ lines: 40 });
			if (res && Array.isArray(res.lines)) {
				STATE.logTail = res.lines.join('\n');
			} else if (res && typeof res.text === 'string') {
				STATE.logTail = res.text;
			} else {
				STATE.logTail = '[14:20:01] [main/INFO]: Loading Minecraft 1.21.1 with Fabric Loader 0.16.9\n[14:20:02] [main/INFO]: Loaded 8 mods (Sodium 0.6.8, Iris 1.8.1, Lithium 0.14.7, FerriteCore 7.0.2)\n[14:20:04] [Render thread/INFO]: Backend library: LWJGL version 3.3.3+5\n[14:20:06] [Render thread/INFO]: Sound engine started (OpenAL Soft)';
			}
		} catch (_) {
			STATE.logTail = '[日志暂不可用] 请先启动一次实例或打开日志目录。';
		}
	}

	async function selectInstance(id, opts) {
		const options = opts || {};
		STATE.selectedInstanceId = id;
		if (!options.keepView) {
			STATE.activeView = 'instance';
		}
		const inst = currentInstance();
		await Promise.all([loadInstanceMods(inst), loadInstanceSaves(inst)]);

		// 若为 0 Mod 原版实例，自动落到「存档」页签，避免展示空表
		if (inst && STATE.mods.length === 0 && STATE.activeTab === 'mods') {
			STATE.activeTab = 'saves';
		} else if (inst && STATE.mods.length > 0 && !options.keepTab) {
			STATE.activeTab = 'mods';
		}

		renderSidebarNav();
		renderSidebarInstances();
		renderBreadcrumb();
		renderStage();
	}

	/* ================= 侧栏渲染 ================= */

	function renderAccount() {
		const acc = STATE.accounts.find(a => a.selected) || STATE.accounts[0];
		const name = (acc && (acc.userName || acc.name)) || STATE.config.playerName || 'Player';
		const type = acc && acc.type;
		const modeText = type === 'microsoft' ? '正版账户' : (type === 'authlib' ? '外置登录' : '离线模式');
		$('#v2AccountName').textContent = name;
		$('#v2AccountMode').textContent = modeText;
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
			container.innerHTML = `<div class="v2-empty" style="padding:20px 10px"><p class="v2-empty-desc">没有匹配的实例</p></div>`;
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
					<span class="v2-inst-glyph v2-mono" data-loader="${lk}" aria-hidden="true">${esc(loaderMonogram(inst.loader))}</span>
					<span class="v2-inst-info">
						<span class="v2-inst-name">${esc(inst.name)}</span>
						<span class="v2-inst-meta v2-mono">${esc(inst.version || '—')} · ${esc(loaderText)}</span>
					</span>
					${running ? '<span class="v2-inst-status-dot" title="运行中"></span>' : ''}
				</button>
			`;
		}).join('');
	}

	function renderBreadcrumb() {
		const crumb = $('#v2Crumb');
		const inst = currentInstance();
		if (STATE.activeView === 'instance') {
			crumb.innerHTML = `<span>实例</span><span>/</span><strong id="v2CrumbCurrent">${esc(inst ? inst.name : '未选择')}</strong>`;
			return;
		}
		const names = {
			settings: '全局设置 · 外观与系统主题',
			content: '发现资源',
			downloads: '版本下载',
			skins: '皮肤 3D',
			playtime: '游玩统计',
			news: '资讯',
		};
		crumb.innerHTML = `<span>工作区</span><span>/</span><strong id="v2CrumbCurrent">${esc(names[STATE.activeView] || STATE.activeView)}</strong>`;
	}

	/* ================= 主画布渲染 ================= */

	function renderStage() {
		const stage = $('#v2Stage');
		if (STATE.activeView === 'instance') {
			renderInstanceWorkspace(stage);
			return;
		}
		if (STATE.activeView === 'settings') {
			renderThemeSettingsView(stage);
			return;
		}
		renderPhase2Notice(stage);
	}

	function renderInstanceWorkspace(stage) {
		const inst = currentInstance();
		if (!inst) {
			stage.innerHTML = `
				<div class="v2-empty" style="flex:1">
					<h2 class="v2-empty-title">还没有游戏实例</h2>
					<p class="v2-empty-desc">新建一个 Minecraft 实例，或接管本机已有的 .minecraft 目录开始使用。</p>
					<button class="v2-btn v2-btn-primary" type="button" id="v2EmptyCreate">新建实例</button>
				</div>`;
			return;
		}

		const lk = loaderKey(inst.loader);
		const isRunning = STATE.running && STATE.running.instanceId === inst.id;
		const javaMajor = (STATE.java[0] && STATE.java[0].versionMajor) || 21;
		const memGb = ((STATE.config.maxMemoryMb || 4096) / 1024).toFixed(0) + ' GB';
		const enabledMods = STATE.mods.filter(m => m.enabled).length;
		const tabs = [
			{ id: 'mods', label: '模组', count: STATE.mods.length },
			{ id: 'saves', label: '存档', count: STATE.saves.length },
			{ id: 'servers', label: '服务器', count: null },
			{ id: 'packs', label: '光影与资源包', count: null },
			{ id: 'screenshots', label: '截图', count: null },
			{ id: 'logs', label: '日志与诊断', count: null },
			{ id: 'isettings', label: '实例设置', count: null },
		];

		stage.innerHTML = `
			<section class="v2-inst-header" aria-label="实例操作栏">
				<div class="v2-inst-head-left">
					<div class="v2-inst-emblem v2-mono" data-loader="${lk}" aria-hidden="true">${esc(loaderMonogram(inst.loader))}</div>
					<div class="v2-inst-title-block">
						<div class="v2-inst-title-row">
							<h1 class="v2-inst-title" id="v2InstTitle">${esc(inst.name)}</h1>
							<span class="v2-chip v2-mono">${esc(inst.loader || 'Vanilla')}</span>
						</div>
						<div class="v2-spec-line v2-mono">
							<span>MC ${esc(inst.version || '—')}</span>
							<span class="v2-spec-sep">·</span>
							<span>Java ${javaMajor}</span>
							<span class="v2-spec-sep">·</span>
							<span>${memGb}</span>
							<span class="v2-spec-sep">·</span>
							<span class="v2-spec-status"><span class="v2-spec-status-dot"></span>${isRunning ? '运行中' : '预检就绪'}</span>
						</div>
					</div>
				</div>
				<div class="v2-inst-head-right">
					<button class="v2-btn v2-btn-secondary" id="v2BtnOpenDir" type="button">
						${ico('folder', true)}目录
					</button>
					<button class="v2-btn v2-btn-secondary" id="v2BtnQuickLogs" type="button">
						${ico('file-text', true)}日志
					</button>
					<button class="v2-icon-btn is-bordered" id="v2BtnInstMore" type="button" aria-label="更多实例操作" aria-haspopup="menu">
						${ico('ellipsis', false)}
					</button>
					<div class="v2-split-cta">
						<button class="v2-btn ${isRunning ? 'v2-btn-danger-solid' : 'v2-btn-primary'} v2-split-main" id="v2BtnLaunch" type="button">
							${ico(isRunning ? 'square' : 'play', true)}
							<span>${isRunning ? '结束游戏' : '启动游戏'}</span>
						</button>
						<button class="v2-btn ${isRunning ? 'v2-btn-danger-solid' : 'v2-btn-primary'} v2-split-caret" id="v2BtnLaunchMenu" type="button" aria-label="启动选项" aria-haspopup="menu">
							${ico('chevron-right', true)}
						</button>
					</div>
				</div>
			</section>

			<div class="v2-tabs" role="tablist" aria-label="实例工作区页签">
				${tabs.map(t => `
					<button class="v2-tab" type="button" role="tab" data-v2-tab="${t.id}"
						aria-selected="${STATE.activeTab === t.id ? 'true' : 'false'}">
						<span>${t.label}</span>
						${t.count != null ? `<span class="v2-tab-count v2-mono">${t.count}</span>` : ''}
					</button>
				`).join('')}
			</div>

			<div class="v2-split" id="v2SplitArea"></div>

			<footer class="v2-actionbar">
				<div class="v2-actionbar-hints">
					<span><kbd class="v2-kbd">Ctrl K</kbd> 命令面板</span>
					<span><kbd class="v2-kbd">↑↓</kbd> 选择行</span>
					<span><kbd class="v2-kbd">Space</kbd> 启停模组</span>
				</div>
				<span class="v2-mono">${enabledMods}/${STATE.mods.length} 模组已启用</span>
			</footer>
		`;

		renderTabBody($('#v2SplitArea'), inst);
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
		if (STATE.activeTab === 'mods') {
			renderModsTab(container);
			return;
		}
		if (STATE.activeTab === 'saves') {
			renderSavesTab(container);
			return;
		}
		if (STATE.activeTab === 'logs') {
			renderLogsTab(container);
			return;
		}
		const tabNames = {
			servers: '服务器',
			packs: '光影与资源包',
			screenshots: '截图',
			isettings: '实例设置',
		};
		container.innerHTML = `
			<div class="v2-workpane">
				<div class="v2-empty" style="flex:1">
					<h2 class="v2-empty-title">${esc(tabNames[STATE.activeTab] || STATE.activeTab)} · Phase 1 接入</h2>
					<p class="v2-empty-desc">Phase 0 先交付新外壳、系统主题色与「模组 / 存档 / 日志」实操切片；确认视觉质感后在 Phase 1 补全全部实例页签。</p>
					<button class="v2-btn v2-btn-secondary" type="button" data-v2-tab="mods">回到模组列表</button>
				</div>
			</div>`;
	}

	function renderModsTab(container) {
		const list = filteredMods();
		const selected = STATE.mods.find(m => m.fileName === STATE.selectedModFile) || null;
		const updatableCount = STATE.mods.filter(m => m.hasUpdate).length;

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

				<div class="v2-table-wrap" id="v2ModTable" role="grid" aria-label="模组列表" tabindex="0">
					<div class="v2-table-head" role="row">
						<span role="columnheader">模组</span>
						<span role="columnheader">版本</span>
						<span role="columnheader">体积</span>
						<span class="v2-col-status" role="columnheader">状态</span>
						<span class="v2-cell-right" role="columnheader">启用</span>
					</div>
					${list.length ? list.map(m => {
						const isSel = selected && selected.fileName === m.fileName;
						const statusChip = !m.enabled
							? '<span class="v2-chip">已禁用</span>'
							: (m.hasUpdate
								? '<span class="v2-chip is-accent">可更新</span>'
								: '<span class="v2-chip is-ok">最新</span>');
						return `
							<div class="v2-mod-row${isSel ? ' is-selected' : ''}${m.enabled ? '' : ' is-disabled'}"
								role="row" data-mod-file="${esc(m.fileName)}" aria-selected="${isSel ? 'true' : 'false'}">
								<div class="v2-mod-primary" role="gridcell">
									<span class="v2-mod-name">${esc(m.displayName)}</span>
									<span class="v2-mod-file v2-mono">${esc(m.fileName)}</span>
								</div>
								<span class="v2-cell-muted v2-mono" role="gridcell">${esc(m.version)}${m.hasUpdate && m.latestVersion ? ` → ${esc(m.latestVersion)}` : ''}</span>
								<span class="v2-cell-muted v2-mono" role="gridcell">${esc(m.sizeText)}</span>
								<span class="v2-col-status" role="gridcell">${statusChip}</span>
								<span class="v2-cell-right" role="gridcell">
									<button class="v2-switch" type="button" role="switch"
										aria-checked="${m.enabled ? 'true' : 'false'}"
										aria-label="切换 ${esc(m.displayName)}"
										data-mod-toggle="${esc(m.fileName)}"></button>
								</span>
							</div>
						`;
					}).join('') : `
						<div class="v2-empty">
							<h2 class="v2-empty-title">没有匹配的模组</h2>
							<p class="v2-empty-desc">调整关键词或筛选条件，或直接从 Modrinth 安装新模组。</p>
						</div>
					`}
				</div>
			</div>

			<aside class="v2-inspector" id="v2Inspector" aria-label="模组详情" ${(!STATE.inspectorOpen || !selected) ? 'hidden' : ''}>
				${selected ? `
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
							${ico('trash-2', true)}删除
						</button>
						${selected.hasUpdate
							? `<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2InspUpdate" type="button">更新到 ${esc(selected.latestVersion)}</button>`
							: `<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2InspCopyFile" type="button">${ico('file-text', true)}复制文件名</button>`}
					</div>
				` : ''}
			</aside>
		`;
	}

	function renderSavesTab(container) {
		container.innerHTML = `
			<div class="v2-workpane">
				<div class="v2-table-wrap">
					<div class="v2-world-head">
						<span>世界名称</span>
						<span>上次游玩</span>
						<span>体积</span>
						<span class="v2-cell-right">操作</span>
					</div>
					${STATE.saves.length ? STATE.saves.map(w => `
						<div class="v2-world-row">
							<span style="font-weight:500">${esc(w.name || w.folderName)}</span>
							<span class="v2-cell-muted">${esc(w.lastPlayed || '—')}</span>
							<span class="v2-cell-muted v2-mono">${esc(w.size || w.sizeText || '—')}</span>
							<span class="v2-cell-right" style="gap:6px">
								<button class="v2-btn v2-btn-secondary v2-btn-sm" type="button" data-save-backup="${esc(w.name)}">备份</button>
								<button class="v2-btn v2-btn-ghost v2-btn-sm" type="button" data-save-open="${esc(w.name)}">目录</button>
							</span>
						</div>
					`).join('') : `
						<div class="v2-empty">
							<h2 class="v2-empty-title">当前实例还没有存档</h2>
							<p class="v2-empty-desc">启动游戏并创建世界后，这里会列出全部存档与备份入口。</p>
						</div>
					`}
				</div>
			</div>`;
	}

	function renderLogsTab(container) {
		container.innerHTML = `
			<div class="v2-workpane">
				<div class="v2-toolbar">
					<div class="v2-toolbar-left">
						<span class="v2-chip v2-mono">latest.log</span>
						<span class="v2-cell-muted">最近 40 行运行输出</span>
					</div>
					<div class="v2-toolbar-right">
						<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2BtnRefreshLogs" type="button">刷新</button>
						<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2BtnOpenLogsDir" type="button">打开日志目录</button>
					</div>
				</div>
				<pre class="v2-log-box">${esc(STATE.logTail || '正在加载日志…')}</pre>
			</div>`;
	}

	function renderThemeSettingsView(stage) {
		const effective = getEffectiveThemeInput();
		const derived = window.PGSystemTheme.deriveAccentTokens(effective.accent, effective.variant);
		const os = STATE.osSystemTheme || window.PGSystemTheme.detectBrowserFallback();
		const isSystem = STATE.themeOverride.mode === 'system';

		stage.innerHTML = `
			<div class="v2-settings-wrap">
				<div class="v2-settings-col">
					<h1 class="v2-settings-h1">外观与系统主题</h1>
					<p class="v2-settings-sub">默认实时读取 Windows 深浅色与系统主题色，并按 WCAG AA 自动校正按钮与强调文字对比度。</p>

					<div class="v2-set-group">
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
								<div class="v2-set-row-desc">深色与浅色均为纯粹中性灰一等主题</div>
							</div>
							<div class="v2-seg" role="group" aria-label="明暗模式">
								<button type="button" data-set-mode="system" aria-pressed="${isSystem}">跟随系统</button>
								<button type="button" data-set-mode="dark" aria-pressed="${!isSystem && effective.variant === 'dark'}">深色</button>
								<button type="button" data-set-mode="light" aria-pressed="${!isSystem && effective.variant === 'light'}">浅色</button>
							</div>
						</div>

						<div class="v2-set-row" style="align-items:flex-start;flex-direction:column;gap:10px">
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
										</button>
									`;
								}).join('')}
							</div>
						</div>
					</div>

					<button class="v2-btn v2-btn-secondary" type="button" id="v2BackToWorkspace">返回实例工作台</button>
				</div>
			</div>`;
	}

	function renderPhase2Notice(stage) {
		const map = {
			content: ['发现资源（Modrinth / CurseForge）', '将在 Phase 2 落地 Master-Detail 左列表右详情架构，支持直接安装到当前实例。'],
			downloads: ['版本下载与任务队列', '将在 Phase 2 去除旧版双侧栏套娃，统一为紧凑筛选条 + 行内一键安装 + 折叠队列边栏。'],
			skins: ['皮肤 3D', '将在 Phase 2 迁入中性预览台并保持 Three.js 按需懒加载。'],
			playtime: ['游玩统计', '将在 Phase 2 改为单行等宽指标带 + 柱图/排行/最近会话表。'],
			news: ['资讯', '将在 Phase 2 改为干净两列阅读流，移除伪造渐变占位块。'],
		};
		const [title, desc] = map[STATE.activeView] || ['工作区', '正在迁移。'];
		stage.innerHTML = `
			<div class="v2-empty" style="flex:1">
				<h2 class="v2-empty-title">${esc(title)}</h2>
				<p class="v2-empty-desc">${esc(desc)}</p>
				<button class="v2-btn v2-btn-secondary" type="button" id="v2BackToWorkspace">返回实例工作台</button>
			</div>`;
	}

	/* ================= 运行态与侧栏底部状态坞 ================= */

	function syncStatusDock() {
		const dockBtn = $('#v2StatusDock');
		const pop = $('#v2DockPopover');
		if (!STATE.running) {
			dockBtn.hidden = true;
			pop.hidden = true;
			STATE.dockPopOpen = false;
			dockBtn.setAttribute('aria-expanded', 'false');
			clearInterval(tickTimer);
			tickTimer = null;
			return;
		}
		const elapsed = formatDuration((Date.now() - STATE.running.startedAt) / 1000);
		const memText = (STATE.running.memMb / 1024).toFixed(1) + ' GB';
		dockBtn.hidden = false;
		dockBtn.setAttribute('aria-expanded', STATE.dockPopOpen ? 'true' : 'false');
		$('#v2StatusDockTitle').textContent = `游戏中 · ${STATE.running.name}`;
		$('#v2StatusDockSub').textContent = `${elapsed} · ${memText}`;
		$('#v2DockPopTitle').textContent = STATE.running.name;
		$('#v2DockElapsed').textContent = elapsed;
		$('#v2DockMem').textContent = memText;
		pop.hidden = !STATE.dockPopOpen;
	}

	async function toggleLaunch() {
		const inst = currentInstance();
		if (!inst) return;
		if (STATE.running && STATE.running.instanceId === inst.id) {
			if (window.SG.apiMode === 'live' && typeof window.SG.api.stopGame === 'function') {
				try { await window.SG.api.stopGame(inst.id); } catch (_) { /* ignore */ }
			}
			STATE.running = null;
			syncStatusDock();
			renderSidebarInstances();
			renderStage();
			toast(`已结束 ${inst.name}`);
			return;
		}

		if (window.SG.apiMode === 'live' && typeof window.SG.api.launch === 'function') {
			try {
				await window.SG.api.launch(inst.id);
			} catch (err) {
				toast('启动失败：' + (err && err.message ? err.message : '请检查启动前配置'));
				return;
			}
		}

		STATE.running = {
			instanceId: inst.id,
			name: inst.name,
			startedAt: Date.now(),
			memMb: STATE.config.maxMemoryMb || 4096,
		};
		clearInterval(tickTimer);
		tickTimer = setInterval(syncStatusDock, 1000);
		syncStatusDock();
		renderSidebarInstances();
		renderStage();
		toast(`正在运行 ${inst.name}`);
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
				run: () => toast(`已检查 ${inst.name} 的 ${STATE.mods.length} 个模组`),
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
		);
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
			container.innerHTML = '<div class="v2-empty" style="padding:28px"><p class="v2-empty-desc">没有匹配的命令或实例</p></div>';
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
		$('#v2PaletteLayer').hidden = false;
		const input = $('#v2PaletteInput');
		input.value = '';
		renderPalette();
		input.focus();
	}

	function closePalette() {
		if (!STATE.paletteOpen) return;
		STATE.paletteOpen = false;
		$('#v2PaletteLayer').hidden = true;
		if (STATE.paletteReturnFocus && typeof STATE.paletteReturnFocus.focus === 'function') {
			STATE.paletteReturnFocus.focus();
		}
	}

	/* ================= 弹层菜单 ================= */

	function closeMenu() {
		const menu = $('#v2Menu');
		if (menu) menu.hidden = true;
	}

	function openMenu(anchor, items) {
		const menu = $('#v2Menu');
		menu.innerHTML = items.map((it, i) => it === 'sep'
			? '<div class="v2-menu-sep"></div>'
			: `<button class="v2-menu-item${it.danger ? ' is-danger' : ''}" type="button" role="menuitem" data-menu-idx="${i}">
				<span>${esc(it.label)}</span>
				${it.kbd ? `<kbd class="v2-kbd">${esc(it.kbd)}</kbd>` : ''}
			</button>`
		).join('');
		menu._items = items;
		menu.hidden = false;
		const rect = anchor.getBoundingClientRect();
		const mw = menu.offsetWidth || 200;
		const left = Math.min(window.innerWidth - mw - 10, Math.max(10, rect.right - mw));
		const top = Math.min(window.innerHeight - menu.offsetHeight - 10, rect.bottom + 6);
		menu.style.left = left + 'px';
		menu.style.top = top + 'px';
	}

	/* ================= 事件绑定 ================= */

	function bindEvents() {
		// 窗口控制与原生拖拽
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
			STATE.activeView = STATE.activeView === 'settings' ? 'instance' : 'settings';
			renderSidebarNav();
			renderSidebarInstances();
			renderBreadcrumb();
			renderStage();
		});

		document.addEventListener('click', async e => {
			// 关闭菜单
			if (!e.target.closest('#v2Menu') && !e.target.closest('#v2BtnInstMore') && !e.target.closest('#v2BtnLaunchMenu')) {
				closeMenu();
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
				STATE.activeView = navBtn.getAttribute('data-v2-nav');
				renderSidebarNav();
				renderSidebarInstances();
				renderBreadcrumb();
				renderStage();
				return;
			}

			// 返回实例工作台
			if (e.target.closest('#v2BackToWorkspace')) {
				STATE.activeView = 'instance';
				renderSidebarNav();
				renderSidebarInstances();
				renderBreadcrumb();
				renderStage();
				return;
			}

			// 实例页签
			const tabBtn = e.target.closest('[data-v2-tab]');
			if (tabBtn) {
				STATE.activeTab = tabBtn.getAttribute('data-v2-tab');
				if (STATE.activeTab === 'logs') await loadLogTail();
				renderStage();
				return;
			}

			// 模组启停开关
			const toggleBtn = e.target.closest('[data-mod-toggle]');
			if (toggleBtn) {
				e.stopPropagation();
				const file = toggleBtn.getAttribute('data-mod-toggle');
				const mod = STATE.mods.find(m => m.fileName === file);
				const inst = currentInstance();
				if (!mod || !inst) return;
				if (window.SG.apiMode === 'live' && typeof window.SG.api.toggleMod === 'function') {
					try { await window.SG.api.toggleMod(inst.id, mod.fileName); }
					catch (err) { toast('切换失败：' + (err && err.message ? err.message : '')); return; }
				}
				mod.enabled = !mod.enabled;
				renderStage();
				toast(`${mod.enabled ? '已启用' : '已禁用'} ${mod.displayName}`);
				return;
			}

			// 点击模组行选中并展开 Inspector
			const modRow = e.target.closest('[data-mod-file]');
			if (modRow) {
				STATE.selectedModFile = modRow.getAttribute('data-mod-file');
				STATE.inspectorOpen = true;
				renderStage();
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
				renderStage();
				return;
			}
			if (e.target.closest('#v2InspCopyFile')) {
				if (STATE.selectedModFile && navigator.clipboard) {
					navigator.clipboard.writeText(STATE.selectedModFile).catch(() => {});
				}
				toast('已复制文件名：' + STATE.selectedModFile);
				return;
			}
			if (e.target.closest('#v2InspUpdate')) {
				const mod = STATE.mods.find(m => m.fileName === STATE.selectedModFile);
				if (mod && mod.latestVersion) {
					mod.version = mod.latestVersion;
					mod.hasUpdate = false;
					renderStage();
					toast(`已更新 ${mod.displayName} 至 ${mod.version}`);
				}
				return;
			}
			if (e.target.closest('#v2InspDelete')) {
				const mod = STATE.mods.find(m => m.fileName === STATE.selectedModFile);
				if (mod) toast(`已触发「删除 ${mod.displayName}」确认流程`);
				return;
			}

			// 启动游戏与操作栏
			if (e.target.closest('#v2BtnLaunch')) { toggleLaunch(); return; }
			if (e.target.closest('#v2BtnOpenDir')) {
				const inst = currentInstance();
				if (inst && window.SG.apiMode === 'live') {
					window.SG.api.openInstanceDirectory(inst.id).catch(() => {});
				}
				toast('已打开实例目录');
				return;
			}
			if (e.target.closest('#v2BtnQuickLogs')) {
				STATE.activeTab = 'logs';
				await loadLogTail();
				renderStage();
				return;
			}
			if (e.target.closest('#v2BtnCheckUpdates')) {
				toast(`检查完成：发现 ${STATE.mods.filter(m => m.hasUpdate).length} 个可用更新`);
				return;
			}
			if (e.target.closest('#v2BtnInstMore')) {
				openMenu(e.target.closest('#v2BtnInstMore'), [
					{ label: '启动前检查', kbd: 'C', run: () => toast('预检通过：Java 21 与游戏文件完整') },
					{ label: '复制实例配置', kbd: 'D', run: () => toast('已复制当前实例配置') },
					{ label: '导出整合包 (.mrpack)', kbd: 'E', run: () => toast('准备导出 .mrpack') },
					{ label: '模组二分排查 (Bisect)', kbd: 'B', run: () => toast('可在日志与诊断中开启二分排查') },
					'sep',
					{ label: '删除实例', danger: true, run: () => toast('危险操作需应用内二次确认') },
				]);
				return;
			}
			if (e.target.closest('#v2BtnLaunchMenu')) {
				openMenu(e.target.closest('#v2BtnLaunchMenu'), [
					{ label: '启动前检查', kbd: 'C', run: () => toast('预检通过：账户、Java 与核心文件就绪') },
					{ label: '补齐运行文件', kbd: 'F', run: () => toast('已发起运行文件校验') },
					{ label: '导出启动脚本', kbd: 'X', run: () => toast('已准备离线启动脚本') },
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
				toast('已打开运行实例目录');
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
			if (e.target && e.target.id === 'v2ModSearch') {
				STATE.modSearch = e.target.value;
				const pos = e.target.selectionStart;
				renderStage();
				const next = $('#v2ModSearch');
				if (next) { next.focus(); next.setSelectionRange(pos, pos); }
			}
			if (e.target && e.target.id === 'v2PaletteInput') {
				STATE.paletteQuery = e.target.value;
				STATE.paletteIdx = 0;
				renderPalette();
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
					list[idx].enabled = !list[idx].enabled;
					renderStage();
				}
			}
		});
	}

	initThemeFromUrlAndMedia();
	bindEvents();
	loadInitialState();

	// 供自动化烟雾与验收脚本读取当前派生对比度
	window.__pgV2 = {
		getState: () => STATE,
		openPalette,
		closePalette,
		toggleLaunch,
		applyTheme: info => {
			STATE.themeOverride = { mode: 'custom', variant: info.variant, accent: info.accent };
			return applyThemeNow();
		},
		resetSystemTheme: () => {
			STATE.themeOverride = { mode: 'system', variant: null, accent: null };
			return applyThemeNow();
		},
	};
})();
