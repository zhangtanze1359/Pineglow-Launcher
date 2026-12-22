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

	function errText(err, fallback) {
		const msg = err && (err.message || err.error) ? String(err.message || err.error) : '';
		return msg || fallback || '未知错误';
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
		modDeleteArm: null,        // 两段式删除：第一次点击只武装，第二次才真删
		instanceDeleteArm: null,   // 实例菜单同上
		modUpdates: null,          // null | { ...getModUpdates 结果 } | { error }
		modUpdatesLoading: false,
		saves: [],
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
		logTail: '',
		logTailError: null,
		isettingsDraft: null,
		isettingsErrors: {},
		isettingsSaving: false,
		isettingsAlert: '',
		listIndex: { servers: 0, packs: 0, screenshots: 0, saves: 0 },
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
	let runningPollTimer = null;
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
		};
	}

	/** 页签第一次打开时才拉数据（计数与三态都基于真实返回）。 */
	async function ensureTabData(tab, inst) {
		if (!inst) return;
		if (tab === 'servers' && !STATE.serversLoading && !STATE.serversError && !STATE.servers.length) await loadInstanceServers();
		if (tab === 'packs' && !STATE.packsLoading && !STATE.packsError.shader && !STATE.packsError.resource
			&& !STATE.packs.shader.length && !STATE.packs.resource.length) await loadInstancePacks(inst);
		if (tab === 'screenshots' && !STATE.screenshotsLoading && !STATE.screenshotsError && !STATE.screenshots.length) await loadInstanceScreenshots(inst);
		if (tab === 'logs') await loadLogTail();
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
			container.innerHTML = stateBlock({ compact: true, count: 0, emptyIcon: 'box', emptyTitle: '没有匹配的实例', emptyDesc: '调整搜索关键词或加载器筛选。' });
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
			stage.innerHTML = stateBlock({
				count: 0,
				emptyIcon: 'box',
				emptyTitle: '还没有游戏实例',
				emptyDesc: '新建一个 Minecraft 实例，或接管本机已有的 .minecraft 目录开始使用（当前工作台未提供新建入口）。',
			});
			return;
		}

		const lk = loaderKey(inst.loader);
		const isRunning = STATE.running && STATE.running.instanceId === inst.id;
		const javaMajor = (STATE.java[0] && STATE.java[0].versionMajor) || 21;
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

		stage.innerHTML = `
			<section class="v2-inst-header" aria-label="实例操作栏">
				<div class="v2-inst-head-left">
					<div class="v2-inst-emblem v2-mono" data-loader="${lk}" aria-hidden="true">${esc(loaderMonogram(inst.loader))}</div>
					<div class="v2-inst-title-block">
						<div class="v2-inst-title-row">
							<h1 class="v2-inst-title" id="v2InstTitle">${esc(inst.name)}</h1>
							<span class="v2-chip">${esc(inst.loader || 'Vanilla')}</span>
						</div>
						<div class="v2-spec-line">
							<span>MC <span class="v2-mono v2-num">${esc(inst.version || '—')}</span></span>
							<span class="v2-spec-sep">·</span>
							<span>Java <span class="v2-mono v2-num">${javaMajor}</span></span>
							<span class="v2-spec-sep">·</span>
							<span class="v2-mono v2-num">${esc(memText)}</span>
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
						${t.count != null ? `<span class="v2-tab-count v2-mono v2-num">${t.count}</span>` : ''}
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
				<span><span class="v2-mono v2-num">${enabledMods}/${STATE.mods.length}</span> 模组已启用</span>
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
					attrs: `data-server-row="${idx}" data-server-id="${esc(server.id)}"`,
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
						<button class="v2-btn v2-btn-primary" id="v2BtnSaveSettings" type="button" ${STATE.isettingsSaving ? 'disabled' : ''}>
							${STATE.isettingsSaving ? '正在保存…' : '保存设置'}
						</button>
					</div>
				</div>
			</div>`;
	}

	function renderModsTab(container) {
		const list = filteredMods();
		const selected = STATE.mods.find(m => m.fileName === STATE.selectedModFile) || null;
		const updatableCount = STATE.mods.filter(m => m.hasUpdate).length;
		const updates = STATE.modUpdates;
		const updatesSummary = updates && !updates.error ? core.modUpdateSummary(updates) : null;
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
					${list.length ? list.map(m => {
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
							${ico('trash-2', true)}${STATE.modDeleteArm === selected.fileName ? '确认删除' : '删除'}
						</button>
						<button class="v2-btn v2-btn-secondary v2-btn-sm" id="v2InspCopyFile" type="button">${ico('file-text', true)}复制文件名</button>
					</div>
				` : ''}
			</aside>
		`;
	}

	function renderSavesTab(container, inst) {
		const rows = STATE.saves.length ? STATE.saves.map((w, idx) => {
			const folderName = String(w.folderName || w.name || '');
			return renderListRow({
				rowClass: 'v2-world-row',
				attrs: `data-save-row="${idx}"`,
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
		});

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

	function renderLogsTab(container) {
		const lines = core.logLines(STATE.logTail);
		const errorLine = core.firstErrorLine(STATE.logTail);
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
					</div>
				</div>
				${body}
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
		stage.innerHTML = stateBlock({
			count: 0,
			emptyIcon: 'compass',
			emptyTitle: title,
			emptyDesc: desc,
			actionAction: 'back-workspace',
			actionLabel: '返回实例工作台',
		});
	}

	/* ================= 运行态与侧栏底部状态坞 ================= */

	/** 后端没有「运行中内存/时长」字段时的统一占位（07 之后的字面约定，禁止伪造 0 或配置值）。 */
	const RUNNING_UNKNOWN = '未取到';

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
		// 时长以 launch 后重新拉取的实例 lastLaunchTime（后端真值）为起点；内存后端未提供 → 未取到。
		const startedAt = Number(STATE.running.startedAt);
		const elapsed = Number.isFinite(startedAt) && startedAt > 0
			? formatDuration((Date.now() - startedAt) / 1000)
			: RUNNING_UNKNOWN;
		const memText = STATE.running.memText || RUNNING_UNKNOWN;
		dockBtn.hidden = false;
		dockBtn.setAttribute('aria-expanded', STATE.dockPopOpen ? 'true' : 'false');
		$('#v2StatusDockTitle').textContent = `运行中 · ${STATE.running.name}`;
		$('#v2StatusDockSub').textContent = `${elapsed} · ${memText}`;
		$('#v2DockPopTitle').textContent = STATE.running.name;
		$('#v2DockElapsed').textContent = elapsed;
		$('#v2DockMem').textContent = memText;
		pop.hidden = !STATE.dockPopOpen;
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
				syncStatusDock();
				renderSidebarInstances();
				renderStage();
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
				inst.lastPlayedTs = fresh.lastPlayedTs;
				inst.lastPlayed = fresh.lastPlayed;
				inst.modsCount = fresh.modsCount;
			}
		} catch (_) { /* 刷新失败不影响运行态，只是时长可能显示未取到 */ }
		return inst;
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
			syncStatusDock();
			renderSidebarInstances();
			renderStage();
			toast(`已结束 ${inst.name}`);
			return;
		}

		if (typeof window.SG.api.launchInstance !== 'function') {
			toast('当前环境未提供启动接口，无法启动游戏');
			return;
		}
		try {
			const res = await window.SG.api.launchInstance(inst.id);
			if (res && res.ok === false) throw new Error(res.message || '启动失败');
		} catch (err) {
			toast('启动失败：' + errText(err, '请检查启动前配置'));
			return;
		}

		await refreshInstanceFromBackend(inst);
		STATE.running = {
			instanceId: inst.id,
			name: inst.name,
			pid: 0,
			// 后端 lastLaunchTime 是启动真值；没有就显示「未取到」，不要用 Date.now() 冒充。
			startedAt: Number(inst.lastPlayedTs) || 0,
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
				renderStage();
				return;
			}
			if (action === 'open-instance-dir') {
				await openInstanceDirectoryAction();
				return;
			}
			if (action === 'back-workspace') {
				STATE.activeView = 'instance';
				renderSidebarNav();
				renderSidebarInstances();
				renderBreadcrumb();
				renderStage();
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
		STATE.listIndex[STATE.activeTab] = Math.max(0, Math.min(total - 1, current + delta));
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
			: `<button class="v2-menu-item${it.danger ? ' is-danger' : ''}${it.disabled ? ' is-disabled' : ''}" type="button" role="menuitem" data-menu-idx="${i}"${it.disabled ? ' disabled aria-disabled="true"' : ''}>
				<span>${esc(it.label)}</span>
				${it.disabled ? '<span class="v2-menu-tag">未实现</span>' : (it.kbd ? `<kbd class="v2-kbd">${esc(it.kbd)}</kbd>` : '')}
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

			// 点击模组行选中并展开 Inspector
			const modRow = e.target.closest('[data-mod-file]');
			if (modRow) {
				STATE.selectedModFile = modRow.getAttribute('data-mod-file');
				STATE.modDeleteArm = null;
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
					renderStage();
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

			// 日志：刷新 / 打开目录 / 复制错误行
			if (e.target.closest('#v2BtnRefreshLogs')) {
				await loadLogTail();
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
	initThemeFromUrlAndMedia();
	bindEvents();
	bindSettingsInputs();
	loadInitialState();

	// 供自动化烟雾与验收脚本读取当前派生对比度
	window.__pgV2 = {
		getState: () => STATE,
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
	};
})();
