/* ================= API 层（live：串通 C# LocalApiService；mock：file:// 验收用） ================= */
window.SG = window.SG || {};

SG.pages = {};
SG.registerPage = (name, def) => { SG.pages[name] = def; };

// The shipped UI must never display sample accounts or simulated successes after API startup fails.
// Standalone test/demo contexts without the product marker retain their explicit mock seam.
const productUi = document.documentElement && document.documentElement.getAttribute && document.documentElement.getAttribute('data-pineglow-product') === 'true';
SG.apiMode = productUi || (typeof location !== 'undefined' && location.protocol === 'http:') ? 'live' : 'mock';
SG.apiToken = (document.querySelector('meta[name="pineglow-session-token"]') || {}).content || '';

/* ================= mock 世界已搬到 ui/js/api-mock.js（必须先于本文件加载） ================= */
// 架构评审 ⑦：数据与实现合起来占本文件的四成，而它们只在非 live 模式用得上。
// 本文件只保留：传输（fetch）+ DTO→视图模型映射 + 显式 mock 回退开关。

/* ================= FallbackApi 装饰器 =================
 * 回退策略（只读白名单 + _liveError 透传）本来嵌在 SG.api 的构造尾部，
 * 只能连着整个 transport 一起测。抽成独立函数是把它放回一个窄 seam：
 * 任何两个实现（真/假）都能单独验证"何时回退、错误怎么透传"，不依赖 fetch 或页面。
 *
 * 白名单是显式集合（不是 startsWith 前缀规则）：新增只读端点必须在这里登记，
 * 否则静默不回退；前端契约测试会断言该集合与 live 实现的方法面一致。 */
const READONLY_METHODS = new Set([
	'getState', 'getGameStatus', 'getInstances', 'getWorlds', 'getServers',
	'getNews', 'getNewsImage', 'getAccounts', 'getJava', 'getVersions',
	'getRemoteVersions', 'getMods', 'getModUpdates', 'getBatchUpdate',
	'getResourcePacks', 'getShaderPacks',
	'getContentTasks', 'getSources', 'getStats', 'getDownloads',
	'getUpdateStatus', 'searchContent', 'getOnboardingCandidates', 'getLoaders', 'getLoaderAvailability', 'getStorage', 'getLogTail', 'getThemeProfiles',
]);
function createFallbackApi(live, mock, opts) {
	const config = opts || {};
	const isLive = !!config.isLive;
	const allowMockFallback = !!config.allowMockFallback;
	const label = config.label || 'api';
	const impl = isLive ? live : mock;
	const wrapped = {};
	const isReadOnly = k => READONLY_METHODS.has(k);

	Object.keys(impl).forEach(k => {
		wrapped[k] = (...args) => {
			const p = impl[k].apply(impl, args);
			if (!p || !p.catch) return p;
			if (isLive && mock && allowMockFallback && isReadOnly(k)) {
				return p.catch(err => {
					console.warn('[' + label + '] ' + k + ' live failed, fallback to mock (opt-in):', err && err.message);
					return mock[k].apply(mock, args).then(value => {
						if (value && typeof value === 'object') {
							value._liveError = err && err.message ? String(err.message) : 'live_error';
						}
						return value;
					});
				});
			}
			return p;
		};
	});

	if (mock && typeof mock._mock === 'function') wrapped._mock = mock._mock.bind(mock);
	wrapped._implMode = isLive ? 'live' : 'mock';
	wrapped._allowMockFallback = allowMockFallback;
	return wrapped;
}
SG.createFallbackApi = createFallbackApi;

/* ================= 统一异步接口（live：fetch 真实 API；mock：内存数据） ================= */
SG.api = (() => {
	const BASE = '';
	const delay = 60;
	const DEFAULT_REQ_TIMEOUT_MS = 15000;
	const isLive = SG.apiMode === 'live';

	const _mock = async value => { await new Promise(r => setTimeout(r, delay)); return value; };

	/* T-63 F1：给本地 API 请求加默认 15s 超时中止，防止连接挂起或响应体卡死导致
	 * 调用方按钮永久 disabled。优先使用原生 AbortController / AbortSignal.timeout；
	 * 对需要等待用户交互或长耗时流式响应的端点（如原生选文件/AI 诊断）可传 timeoutMs: 0 关闭。 */
	const _req = async (path, options) => {
		const rawOpts = options || {};
		const timeoutMs = typeof rawOpts.timeoutMs === 'number' ? rawOpts.timeoutMs : DEFAULT_REQ_TIMEOUT_MS;
		const userSignal = rawOpts.signal || null;
		const fetchOpts = Object.assign({}, rawOpts);
		delete fetchOpts.timeoutMs;
		fetchOpts.headers = Object.assign({}, rawOpts.headers || {}, { 'X-Pineglow-Token': SG.apiToken });

		let timer = null;
		let timedOut = false;
		let timeoutSignal = null;
		let onUserAbort = null;

		if (timeoutMs > 0) {
			if (typeof AbortController === 'function') {
				const ctrl = new AbortController();
				timeoutSignal = ctrl.signal;
				if (userSignal) {
					if (userSignal.aborted) ctrl.abort();
					else {
						onUserAbort = () => ctrl.abort();
						userSignal.addEventListener('abort', onUserAbort, { once: true });
					}
				}
				timer = setTimeout(() => {
					timedOut = true;
					ctrl.abort();
				}, timeoutMs);
				if (timer && typeof timer.unref === 'function') timer.unref();
				fetchOpts.signal = ctrl.signal;
			} else if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
				timeoutSignal = AbortSignal.timeout(timeoutMs);
				fetchOpts.signal = (userSignal && typeof AbortSignal.any === 'function')
					? AbortSignal.any([userSignal, timeoutSignal])
					: timeoutSignal;
			}
		}

		const makeTimeoutError = () => {
			const err = new Error('请求超时 (' + path + ')');
			err.code = 'request_timeout';
			err.isTimeout = true;
			err.payload = { error: 'request_timeout', message: '请求超时，未收到服务响应，请重试' };
			return err;
		};

		const raceBody = (promise) => {
			if (!timeoutSignal || typeof timeoutSignal.addEventListener !== 'function') return promise;
			if (timeoutSignal.aborted && (!userSignal || !userSignal.aborted)) {
				return Promise.reject(makeTimeoutError());
			}
			return new Promise((resolve, reject) => {
				const onAbort = () => reject(timedOut || (!userSignal || !userSignal.aborted) ? makeTimeoutError() : new Error('aborted'));
				timeoutSignal.addEventListener('abort', onAbort, { once: true });
				Promise.resolve(promise).then(
					v => { timeoutSignal.removeEventListener('abort', onAbort); resolve(v); },
					e => { timeoutSignal.removeEventListener('abort', onAbort); reject(e); },
				);
			});
		};

		try {
			const res = await fetch(BASE + path, fetchOpts);
			if (!res.ok) {
				let msg = 'HTTP ' + res.status;
				let payload = null;
				try {
					const j = await raceBody(res.json());
					payload = j;
					if (j && (j.error || j.message)) msg = j.error || j.message;
				} catch (e) { /* 非 JSON 错误体 */ }
				// MR06：把结构化错误体一起抛出——调用方（如二分定位）需要 needsRecovery/逐文件原因。
				const err = new Error(msg + ' (' + path + ')');
				err.status = res.status;
				err.payload = payload;
				throw err;
			}
			return await raceBody(res.json());
		} catch (e) {
			if (timedOut || (timeoutSignal && timeoutSignal.aborted && (!userSignal || !userSignal.aborted))) {
				throw makeTimeoutError();
			}
			throw e;
		} finally {
			if (timer !== null) clearTimeout(timer);
			if (userSignal && onUserAbort && typeof userSignal.removeEventListener === 'function') {
				userSignal.removeEventListener('abort', onUserAbort);
			}
		}
	};

	const _post = (path, body, options) => {
		const opts = Object.assign({}, options || {});
		opts.method = 'POST';
		opts.headers = Object.assign({}, opts.headers || {}, { 'Content-Type': 'application/json' });
		opts.body = JSON.stringify(body || {});
		return _req(path, opts);
	};

	const fmtBytes = n => {
		if (!n && n !== 0) return '—';
		if (n >= 1024 * 1024 * 1024) return (n / 1024 / 1024 / 1024).toFixed(1) + ' GB';
		if (n >= 1024 * 1024) return Math.round(n / 1024 / 1024) + ' MB';
		if (n >= 1024) return (n / 1024).toFixed(0) + ' KB';
		return n + ' B';
	};

	const fmtCount = n => {
		if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
		if (n >= 1000) return (n / 1000).toFixed(1) + 'K';
		return String(n);
	};

	const fmtLastPlayed = iso => {
		if (!iso) return '从未游玩';
		const t = new Date(iso);
		if (isNaN(t.getTime())) return '从未游玩';
		const diff = Math.max(0, Date.now() - t.getTime());
		const min = 60000;
		const hour = 3600000;
		const day = 86400000;
		if (diff < 5 * min) return '刚刚';
		if (diff < hour) return Math.floor(diff / min) + ' 分钟前';
		if (diff < day) return Math.floor(diff / hour) + ' 小时前';
		if (diff < 2 * day) return '昨天';
		if (diff < 7 * day) return Math.floor(diff / day) + ' 天前';
		if (diff < 30 * day) return Math.floor(diff / (7 * day)) + ' 周前';
		return Math.floor(diff / (30 * day)) + ' 个月前';
	};

	const LOADER_GRADIENTS = {
		Fabric: 'linear-gradient(135deg,#4db6ac,#2e7d6b)',
		Forge: 'linear-gradient(135deg,#f9a8d4,#be185d)',
		NeoForge: 'linear-gradient(135deg,#dab2ff,#821ed2)',
		Vanilla: 'linear-gradient(135deg,#81f4af,#0faa4f)',
	};
	const defaultGradient = loader => LOADER_GRADIENTS[loader] || 'linear-gradient(135deg,#90c4ff,#1f5ff1)';

	const mapInstance = (i, selectedId) => ({
		id: i.id,
		name: i.name,
		loader: i.loaderType || 'Vanilla',
		version: i.minecraftVersion || '',
		icon: '⛏️',
		iconBg: defaultGradient(i.loaderType),
		lastPlayed: fmtLastPlayed(i.lastLaunchTime),
		lastPlayedTs: i.lastLaunchTime || 0,
		recent: false,
		modsCount: i.modsCount || 0,
		savesCount: i.savesCount || 0,
		gameDir: i.gameDirectory || '',
		javaPath: i.javaPath || '',
		maxMemoryMb: Number(i.maxMemoryMb) || 0,
		useAutoMemory: !!i.useAutoMemory,
		windowWidth: Number(i.windowWidth) || 0,
		windowHeight: Number(i.windowHeight) || 0,
		serverAddress: i.serverAddress || '',
		serverPort: Number(i.serverPort) || 25565,
		notes: i.notes || '',
		customJvmArgs: i.customJvmArgs || '',
		customGameArgs: i.customGameArgs || '',
		sharedGameDirectory: !!i.sharedGameDirectory,
		totalPlaySeconds: i.totalPlaySeconds || 0,
		playCount: i.playCount || 0,
		// D3②：实例级「退出后自动备份」开关（旧配置没有该字段 → false）
		autoBackupOnExit: !!i.autoBackupOnExit,
		// v1.6.7：实例设置「缺少资源仍要启动」重启后必须回显真实值（后端 /api/state 已返回）。
		allowLaunchWithMissingAssets: !!i.allowLaunchWithMissingAssets,
		selected: i.id === selectedId,
	});

	const mapAccount = (a, selectedId) => ({
		id: a.id,
		type: a.type || 'offline',
		userName: a.userName || 'Player',
		uuid: a.uuid || '',
		skinCount: a.skinCount || 0,
		capeCount: a.capeCount || 0,
		skinUrl: a.skinUrl || '',
		skinModel: a.skinModel || 'classic',
		// T-27：披风预览要原始 url（由本地代理取图）与启用状态；alias 为空时前端自己编号。
		capes: (a.capes || []).map(c => ({
			id: c.id || c.capeId || '',
			alias: c.alias || '',
			url: c.url || '',
			active: !!c.isActive,
		})),
		selected: a.id === selectedId,
		// W3-2 R9：保留服务端给出的账号会话状态（只含状态/能力/时间，不引入令牌字段）。
		session: a.session || null,
		skins: (a.skins && a.skins.length ? a.skins : (a.skinUrl ? [{ id: a.id + '-skin', name: a.userName + ' 的皮肤', url: a.skinUrl, model: a.skinModel || 'classic', colors: { head: '#f0b98a', body: '#e8714f', arm: '#e8714f', leg: '#3d5a80' } }] : [])).map(s => ({
			id: s.id || s.skinId,
			name: s.name || '皮肤',
			url: s.url || s.skinUrl || '',
			model: s.model || a.skinModel || 'classic',
			colors: s.colors || { head: '#f0b98a', body: '#e8714f', arm: '#e8714f', leg: '#3d5a80' },
		})),
	});

	const mapCapes = accounts => {
		const capes = [];
		(accounts || []).forEach(a => (a.capes || []).forEach(c => capes.push({
			id: c.id || c.capeId,
			name: c.alias || c.name || '披风',
			alias: c.alias || '',
			// T-27：url 一并带出。前端不直接用它做 <img src>，只作为「有没有纹理」的判据。
			url: c.url || '',
			active: !!c.isActive,
		})));
		return capes;
	};

	const mapServer = s => ({
		id: s.id,
		name: s.name || '服务器',
		address: s.host || '',
		port: s.port || 25565,
		online: s.onlinePlayers >= 0 ? s.onlinePlayers : 0,
		max: s.maxPlayers || 0,
		online2: s.onlinePlayers >= 0,
		icon: '🏳️',
		iconBg: 'linear-gradient(135deg,#81f4af,#0a7141)',
		version: s.versionName || '未知',
		latency: s.latencyMs,
	});

	const mapWorld = (w, instances) => {
		const inst = instances.find(x => x.id === w.instanceId);
		return {
			instanceId: w.instanceId || '',
			folderName: w.folderName || w.displayName || w.name || '',
			name: w.displayName || w.folderName || '存档',
			instance: w.instanceName || (inst ? inst.name : '未知实例'),
			icon: '🌍',
			iconBg: 'linear-gradient(135deg,#b8fad2,#0f8642)',
			lastPlayed: fmtLastPlayed(w.lastPlayed),
			size: w.sizeText || '—',
		};
	};

	// Phase 2：构造受保护的本地资源图标端点。
	// 客户端只接受 source/category/projectId 三元组，绝不写入任何上游 URL。
	// 缺少 token 时返回空串（让前端直接走 missing 占位，避免无 token 仍发起请求）。
	const buildContentIconUrl = (source, category, projectId) => {
		const src = (source && /^(modrinth|curseforge)$/i.test(source)) ? source.toLowerCase() : 'modrinth';
		const cat = (category && /^(mod|modpack|shader|resourcepack)$/i.test(category)) ? category.toLowerCase() : 'mod';
		const pid = (projectId == null) ? '' : String(projectId);
		// projectId 必须是 [a-zA-Z0-9_-] 才合法；其它字符（防止被注入路径）一律视为无效
		if (!/^[a-zA-Z0-9_-]{1,80}$/.test(pid)) return '';
		const token = (window.SG && window.SG.apiToken) ? String(window.SG.apiToken) : '';
		if (!token) return '';
		return '/api/content/icon?source=' + encodeURIComponent(src)
			+ '&category=' + encodeURIComponent(cat)
			+ '&projectId=' + encodeURIComponent(pid)
			+ '&token=' + encodeURIComponent(token);
	};

	// 后端导出响应带 filename*，这里只解析一次；解析失败回退调用方给的默认名。
	const fileNameFromDisposition = value => {
		const text = String(value || '');
		const star = /filename\*=UTF-8''([^;]+)/i.exec(text);
		if (star) {
			try { return decodeURIComponent(star[1]); } catch (e) { /* 继续尝试普通 filename */ }
		}
		const plain = /filename="?([^";]+)"?/i.exec(text);
		return plain ? plain[1] : '';
	};

	const mapContent = c => ({
		id: c.id || c.projectId,
		title: c.title || '未知项目',
		desc: c.desc || c.description || '',
		author: c.author || '',
		downloads: fmtCount(c.downloads),
		// icon 字段：仅用于 emoji 占位，不写入 <img src>。上游 iconUrl 不再透传给 DOM。
		icon: '📦',
		iconBg: 'linear-gradient(135deg,#90c4ff,#1f5ff1)',
		versions: c.versions || [],
		loaders: c.loaders || (c.loader ? [c.loader] : []),
		loader: c.loader || '',
		category: c.category || 'mod',
		source: (c.source && /^(modrinth|curseforge)$/i.test(c.source)) ? c.source.toLowerCase() : 'modrinth',
		rating: c.rating || 4.5,
		// Phase 2：iconUrl 始终是本地受保护端点；上游 URL 不可达前端
		iconUrl: (c.iconUrl && c.iconUrl.startsWith && c.iconUrl.startsWith('/api/content/icon'))
			? c.iconUrl + (c.iconUrl.indexOf('token=') >= 0 ? '' : ('&token=' + encodeURIComponent((window.SG && window.SG.apiToken) || '')))
			: buildContentIconUrl(c.source, c.category, c.id || c.projectId),
		websiteUrl: c.websiteUrl || '',
	});

	const LOADER_AVAILABILITY_KEYS = ['fabric', 'forge', 'neoforge', 'quilt', 'optifine'];
	const LIVE_FALLBACK_LOADERS = ['fabric', 'forge', 'neoforge', 'quilt'];
	const PREVIEW_BUILD_RE = /(?:^|[-._\s])(alpha|beta|pre\d*|rc\d*|snapshot|dev\d*)(?:$|[-._\s])/i;

	function classifyLoaderEntries(entries) {
		const list = Array.isArray(entries) ? entries.filter(x => x && x.version) : [];
		if (!list.length) {
			return { status: 'unavailable', latestBuild: '', stable: false, buildCount: 0, reason: '', sourceMissing: false };
		}
		const stableItem = list.find(v => v.stable === true && !PREVIEW_BUILD_RE.test(String(v.version)));
		if (stableItem) {
			return {
				status: 'available',
				latestBuild: String(stableItem.version),
				stable: true,
				buildCount: list.length,
				reason: '',
				sourceMissing: false,
			};
		}
		return {
			status: 'preview',
			latestBuild: String(list[0].version),
			stable: false,
			buildCount: list.length,
			reason: '',
			sourceMissing: false,
		};
	}

	function normalizeLoaderAvailabilityEntry(raw) {
		if (!raw || typeof raw !== 'object') {
			return { status: 'unavailable', latestBuild: '', stable: false, buildCount: 0, reason: '', sourceMissing: false };
		}
		const latestBuild = String(raw.latestBuild || raw.latestVersion || raw.version || '').trim();
		const buildCount = Math.max(0, Number(raw.buildCount) || (latestBuild ? 1 : 0));
		const rawStatus = String(raw.status || '').trim().toLowerCase();
		let status;
		if (rawStatus === 'available' || rawStatus === 'preview' || rawStatus === 'unavailable' || rawStatus === 'error') {
			status = rawStatus;
		} else if (!latestBuild && buildCount === 0) {
			status = 'unavailable';
		} else if (raw.stable === true && !PREVIEW_BUILD_RE.test(latestBuild)) {
			status = 'available';
		} else {
			status = 'preview';
		}
		return {
			status,
			latestBuild,
			stable: status === 'available',
			buildCount,
			reason: String(raw.reason || raw.error || '').trim(),
			sourceMissing: !!raw.sourceMissing,
		};
	}

	function normalizeLoaderAvailabilityMap(rawMap) {
		const src = rawMap && typeof rawMap === 'object' ? rawMap : {};
		const lowered = {};
		for (const k of Object.keys(src)) lowered[k.toLowerCase()] = src[k];
		const out = {};
		for (const key of LOADER_AVAILABILITY_KEYS) {
			out[key] = normalizeLoaderAvailabilityEntry(lowered[key]);
		}
		return out;
	}

	const mapVersion = (v, local) => ({
		id: v.id,
		type: v.type === 'snapshot' ? 'snapshot' : 'release',
		releaseTime: (v.releaseTime || '').slice(0, 10),
		sizeText: v.sizeText || '—',
		installed: v.installed !== undefined ? v.installed : (local || []).includes(v.id),
		...(v.loaders && typeof v.loaders === 'object' ? { loaders: normalizeLoaderAvailabilityMap(v.loaders) } : {}),
	});

	const mapTask = t => ({
		id: t.id,
		name: t.name || ('Minecraft ' + t.versionId + ' 客户端'),
		versionId: t.versionId,
		instanceId: t.instanceId || '',
		resultInstanceId: t.resultInstanceId || '',
		icon: '⛏️',
		iconBg: 'linear-gradient(135deg,#5eead4,#0f766e)',
		size: '—',
		progress: Math.round(Math.min(1, Math.max(0, Number(t.progress) || 0)) * 100),
		downloadedBytes: Number(t.downloadedBytes) || 0,
		totalBytes: Number(t.totalBytes) || 0,
		bytesPerSecond: Number(t.bytesPerSecond) || 0,
		canPause: !!t.canPause,
		canResume: !!t.canResume,
		canRetry: !!t.canRetry,
		status: t.status || 'queued',
		statusLabel: t.status === 'completed' ? '已完成' : t.status === 'failed' ? '失败' : t.status === 'paused' ? '已暂停' : t.status === 'downloading' ? '下载中' : '排队中',
		message: t.message || '',
	});

	const live = {
		async getState() {
			const data = await _req('/api/state');
			return {
				schemaVersion: Number(data.schemaVersion) || 0,
				config: {
					schemaVersion: Number(data.config.schemaVersion) || 0,
					gameDirectory: data.config.gameDirectory || '',
					javaPath: data.config.javaPath || '',
					playerName: data.config.playerName || 'Player',
					selectedVersion: data.config.selectedVersion || '',
					maxMemoryMb: data.config.maxMemoryMb || 4096,
					useAutoMemory: !!data.config.useAutoMemory,
					windowWidth: data.config.windowWidth || 1280,
					windowHeight: data.config.windowHeight || 720,
					serverHost: data.config.serverHost || '',
					serverPort: String(data.config.serverPort || '25565'),
					accountMode: data.config.accountMode || 'offline',
					useMirror: !!data.config.useMirror,
					// v1.6.5：外观（深浅 + 强调色）必须随 state 一起下发，否则启动时无法恢复。
					appearance: data.config.appearance || null,
					selectedInstanceId: data.config.selectedInstanceId || '',
					selectedAccountId: data.config.selectedAccountId || '',
					downloadSource: data.config.downloadSource || 'official',
					proxyEnabled: !!data.config.proxyEnabled,
					proxyHost: data.config.proxyHost || '',
					proxyPort: Number.isFinite(data.config.proxyPort) ? data.config.proxyPort : 0,
					proxyUsername: data.config.proxyUsername || '',
					proxyPasswordConfigured: !!data.config.proxyPasswordConfigured,
					newsFakeIpCompat: !!data.config.newsFakeIpCompat,
					// v1.6.7：翻译/中文化设置随 state 下发；缺这四项时设置页重启后回默认，
					// 保存后 updateConfig → getState 也会把注入的字段冲掉。
					translationEnabled: data.config.translationEnabled !== false,
					translationProvider: data.config.translationProvider || 'glossary',
					translationAppId: data.config.translationAppId || '',
					translationApiKeyConfigured: !!data.config.translationApiKeyConfigured,
					minimizeOnLaunch: !!data.config.minimizeOnLaunch,
					autoCloseOnExit: !!data.config.autoCloseOnExit,
					modSource: 'Modrinth',
					curseForgeApiKeyConfigured: !!data.config.curseForgeApiKeyConfigured,
					// 2026-12-27：Key 来源（config / environment / build / none）。只下来源，不下 Key 本身。
					curseForgeApiKeySource: ['config', 'environment', 'build'].includes(data.config.curseForgeApiKeySource)
						? data.config.curseForgeApiKeySource
						: 'none',
					aiDiagnosisEnabled: !!data.config.aiDiagnosisEnabled,
					selectedAiProviderId: data.config.selectedAiProviderId || '',
					selectedThemeProfileId: data.config.selectedThemeProfileId || '',
					aiProviders: (data.config.aiProviders || []).map(p => ({
						id: p.id, name: p.name, baseUrl: p.baseUrl, model: p.model, keyConfigured: !!p.keyConfigured,
					})),
				},
				instances: (data.instances || []).map(i => mapInstance(i, data.config.selectedInstanceId)),
				accounts: (data.accounts || []).map(a => mapAccount(a, data.config.selectedAccountId)),
				java: (data.java || []).map(j => ({ path: j.javaPath, versionMajor: j.versionMajor, versionText: j.versionText, vendor: j.vendor, valid: !!j.isValid })),
				version: data.version || '',
				systemTheme: data.systemTheme || null,
			};
		},
		/** N09-09 补充（游戏退出显式提示）：轻量「退出事件」状态。
		 *  只读运行注册表，不含配置与 Java 扫描。since 之后的退出按批次逐条返回，
		 *  两次退出都发生在两次轮询之间时一条都不丢（第七轮反例）。 */
		async getGameStatus(since) {
			const path = '/api/game-status';
			const data = await _req(Number.isFinite(since) ? path + '?since=' + Math.floor(since) : path);
			const mapExit = e => ({
				eventId: Number(e.eventId) || 0,
				instanceId: e.instanceId || '',
				exitCode: (e.exitCode === null || e.exitCode === undefined) ? null : Number(e.exitCode),
				durationMs: Number(e.durationMs) || 0,
				quickExit: !!e.quickExit,
				needsNotice: !!e.needsNotice,
			});
			const exits = Array.isArray(data.exits) ? data.exits.map(mapExit) : [];
			const e = data && data.lastGameExit;
			const b = data && data.lastAutoBackup;
			return {
				lastGameExit: e ? mapExit(e) : null,
				lastAutoBackup: b ? {
					updateId: Number(b.updateId) || 0,
					exitEventId: Number(b.exitEventId) || 0,
					instanceId: b.instanceId || '',
					state: b.state || '',
					message: b.message || '',
					retryable: !!b.retryable,
					backedUpCount: Number(b.backedUpCount) || 0,
					failedCount: Number(b.failedCount) || 0,
				} : null,
				exits,
				autoBackupPending: !!data.autoBackupPending,
				lastEventId: Number(data.lastEventId) || 0,
				runningCount: (data.runningCount === null || data.runningCount === undefined) ? null : Number(data.runningCount),
			};
		},
		async updateConfig(patch) {
			await _post('/api/config', patch);
			const s = await this.getState();
			return { ok: true, config: s.config };
		},
		/** 实例级设置：名称 / 目录 / Java / 内存 / 窗口 / 退出后自动备份。 */
		async updateInstanceSettings(instanceId, patch) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/settings', patch || {});
			return {
				ok: !!res.ok,
				instanceId: res.instanceId,
				autoBackupOnExit: !!res.autoBackupOnExit,
				instance: res.instance ? mapInstance(res.instance, res.instance.id) : null,
				// T-52：失败原因透传（HTTP 非 2xx 走 _req 的 err.payload，这里只透传 200 体内的）
				message: res.message || '',
				error: res.error || '',
			};
		},
		/**
		 * T-28 手选 Java：由宿主弹出原生对话框（mode='file' 选 java.exe/javaw.exe，
		 * mode='folder' 选 JDK 目录），后端校验后按实例保存。用户取消时 ok=true 且 cancelled=true。
		 */
		async pickInstanceJava(instanceId, mode) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/pick-java', { mode: mode || 'file' }, { timeoutMs: 0 });
			return {
				ok: !!res.ok,
				cancelled: !!res.cancelled,
				java: res.java ? {
					path: res.java.path || '',
					versionMajor: Number(res.java.versionMajor) || 0,
					versionText: res.java.versionText || '',
					vendor: res.java.vendor || '',
				} : null,
				message: res.message || '',
			};
		},
		/** 复制配置：只复制配置项，共用原配置的游戏目录。 */
		async duplicateInstance(instanceId, name) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/duplicate', { name: name || '' });
			return { ok: !!res.ok, instance: mapInstance(res.instance, res.instance && res.instance.id), sourceInstanceId: res.sourceInstanceId || '' };
		},
		async openInstanceDirectory(instanceId) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/open-directory', {});
			return { ok: !!res.ok, path: res.path || '', message: res.message || '' };
		},
		async repairInstance(instanceId) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/repair', {}, { timeoutMs: 0 });
			return { ok: !!res.ok, versionId: res.versionId || '' };
		},
		/** 导出实例为 .mcm：返回 Blob 与后端给的文件名，由界面触发浏览器下载。 */
		async exportInstance(instanceId) {
			const path = '/api/instances/' + encodeURIComponent(instanceId) + '/export';
			const res = await fetch(BASE + path, {
				headers: { 'X-Pineglow-Token': SG.apiToken },
			});
			if (!res.ok) {
				let msg = 'HTTP ' + res.status;
				let payload = null;
				try {
					const j = await res.json();
					payload = j;
					if (j && (j.error || j.message)) msg = j.error || j.message;
				} catch (e) { /* 非 JSON 错误体 */ }
				const err = new Error(msg + ' (' + path + ')');
				err.status = res.status;
				err.payload = payload;
				throw err;
			}
			const blob = await res.blob();
			const fallbackName = String(instanceId || 'instance') + '.mcm';
			return {
				ok: true,
				blob,
				fileName: fileNameFromDisposition(res.headers.get('Content-Disposition')) || fallbackName,
				sizeBytes: blob.size,
			};
		},
		/** T-26：导出启动脚本（只允许离线账号）：返回 Blob 与后端给的文件名。 */
		async exportScript(instanceId) {
			const path = '/api/instances/' + encodeURIComponent(instanceId) + '/export-script';
			const res = await fetch(BASE + path, {
				headers: { 'X-Pineglow-Token': SG.apiToken },
			});
			if (!res.ok) {
				let msg = 'HTTP ' + res.status;
				let payload = null;
				try {
					const j = await res.json();
					payload = j;
					if (j && (j.error || j.message)) msg = j.error || j.message;
				} catch (e) { /* 非 JSON 错误体 */ }
				const err = new Error(msg + ' (' + path + ')');
				err.status = res.status;
				err.payload = payload;
				throw err;
			}
			const blob = await res.blob();
			const fallbackName = String(instanceId || 'instance') + '.bat';
			return {
				ok: true,
				blob,
				fileName: fileNameFromDisposition(res.headers.get('Content-Disposition')) || fallbackName,
				sizeBytes: blob.size,
			};
		},
		async getLoaders(type, minecraftVersion) {
			const params = new URLSearchParams({ type: type || 'fabric', minecraftVersion: minecraftVersion || '' });
			const data = await _req('/api/loaders?' + params.toString());
			return (data.versions || []).map(v => ({ version: v.version, stable: !!v.stable, mavenVersion: v.mavenVersion || v.version }));
		},
		/**
		 * T-66：按 Minecraft 版本查询 5 大加载器（Fabric/Forge/NeoForge/Quilt/OptiFine）实时可用状态。
		 * 优先走聚合接口 GET /api/loaders/availability?minecraftVersion=<ver>；
		 * 若当前后端尚未实现该端点（404/405/501），则回退并行查询已有 GET /api/loaders
		 * （Fabric/Forge/NeoForge/Quilt），OptiFine 显式标记 sourceMissing（不按日期猜测）。
		 */
		async getLoaderAvailability(minecraftVersion) {
			const mc = String(minecraftVersion || '').trim();
			if (!mc) {
				return { minecraftVersion: '', checkedAt: '', source: 'empty', loaders: normalizeLoaderAvailabilityMap(null) };
			}
			const params = new URLSearchParams({ minecraftVersion: mc });
			try {
				const data = await _req('/api/loaders/availability?' + params.toString());
				return {
					minecraftVersion: (data && data.minecraftVersion) || mc,
					checkedAt: (data && data.checkedAt) || '',
					source: 'aggregated',
					loaders: normalizeLoaderAvailabilityMap(data && data.loaders),
				};
			} catch (err) {
				const st = err && Number(err.status);
				if (st !== 404 && st !== 405 && st !== 501) throw err;
				const settled = await Promise.allSettled(
					LIVE_FALLBACK_LOADERS.map(kind => live.getLoaders(kind, mc))
				);
				const loaders = {};
				LIVE_FALLBACK_LOADERS.forEach((kind, idx) => {
					const r = settled[idx];
					if (r.status === 'fulfilled') {
						loaders[kind] = classifyLoaderEntries(r.value);
					} else {
						loaders[kind] = {
							status: 'error',
							latestBuild: '',
							stable: false,
							buildCount: 0,
							reason: (r.reason && r.reason.message) ? String(r.reason.message) : '',
							sourceMissing: false,
						};
					}
				});
				loaders.optifine = {
					status: 'unavailable',
					latestBuild: '',
					stable: false,
					buildCount: 0,
					reason: '',
					sourceMissing: true,
				};
				return {
					minecraftVersion: mc,
					checkedAt: new Date().toISOString(),
					source: 'per-loader-fallback',
					loaders,
				};
			}
		},
		async installLoader(instanceId, loaderType, loaderVersion) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/install-loader', {
				loaderType: loaderType || '',
				loaderVersion: loaderVersion || '',
			}, { timeoutMs: 0 });
			return { ok: !!res.ok, instance: res.instance ? mapInstance(res.instance, res.instance.id) : null };
		},
		async scanJava() {
			const data = await _req('/api/java');
			return (data.installations || []).map(j => ({ path: j.javaPath, versionMajor: j.versionMajor, versionText: j.versionText, vendor: j.vendor, valid: !!j.isValid }));
		},
		async getInstances() {
			const data = await _req('/api/instances');
			return (data.instances || []).map(i => mapInstance(i, data.selectedInstanceId));
		},
		/** 首次打开：扫描本机已有 .minecraft / PCL2 / HMCL 目录。 */
		async getOnboardingCandidates() {
			const data = await _req('/api/onboarding/scan');
			return {
				defaultDirectory: data.defaultDirectory || '',
				candidates: (data.candidates || []).map(c => ({
					path: c.path || '',
					kind: c.kind || 'minecraft',
					versionCount: Number(c.versionCount) || 0,
					hasAssets: !!c.hasAssets,
					hasLibraries: !!c.hasLibraries,
					isDefault: !!c.isDefault,
					complete: !!c.complete,
				})),
			};
		},
	async getWorlds(instances) {
		const data = await _req('/api/worlds');
		const list = Array.isArray(instances) ? instances : await this.getInstances();
		return (data.worlds || []).map(w => mapWorld(w, list));
	},
		async getServers() {
			const data = await _req('/api/servers');
			return (data.servers || []).map(mapServer);
		},
		async getNews(options) {
			const data = await _req('/api/news?refresh=' + (options && options.refresh ? '1' : '0'));
			if (data && data.error) throw new Error(data.error);
			// Phase 3A 契约：items 携带服务端注册的 imageId / linkOk / linkId；meta 提供稳定状态元数据
			return {
				items: (data.items || []).map(n => ({
					id: n.id || '',
					title: n.title || '',
					category: n.category || '',
					date: n.date || '',
					text: n.text || '',
					imageId: n.imageId || null,
					link: n.link || '',
					linkOk: n.linkOk === true,
					linkId: (n.linkId && typeof n.linkId === 'string') ? n.linkId : null,
				})),
				meta: {
					source: (data.meta && data.meta.source) || data.source || '',
					state: (data.meta && data.meta.state) || (data.isStale ? 'cached' : 'live'),
					validatedAt: (data.meta && data.meta.validatedAt) || data.fetchedAt || null,
					fetchedAt: (data.meta && data.meta.fetchedAt) || data.fetchedAt || null,
					isStale: (data.meta && data.meta.isStale) != null ? data.meta.isStale : !!data.isStale,
					canRetry: (data.meta && data.meta.canRetry) != null ? data.meta.canRetry : true,
					errorKind: (data.meta && data.meta.errorKind) || null,
					error: (data.meta && data.meta.error) || data.error || null,
				},
			};
		},
		// R2-03：客户端只传 linkId，服务端取回 URL 并二次白名单校验后经受控 opener 打开。
		// 不得在 body 中携带 raw URL / href / link 字段。
		async openNewsLink(linkId) {
			if (!linkId || typeof linkId !== 'string') {
				throw new Error('openNewsLink: linkId must be a non-empty string');
			}
			const data = await _req('/api/news-open', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ linkId }),
			});
			if (data && data.error) {
				const err = new Error('news-open: ' + data.error);
				err.code = data.error;
				throw err;
			}
			return data || { ok: true };
		},
		async getNewsImage(id) {
			// <img src> 无法携带自定义认证头（真实 WebView 实测 401）：
			// 图片统一经 fetch+blob 加载，令牌仅存在于请求头，不进 URL/日志
			const res = await fetch('/api/news-image?id=' + encodeURIComponent(id), {
				headers: { 'X-Pineglow-Token': SG.apiToken },
			});
			if (!res.ok) throw new Error('HTTP ' + res.status);
			return URL.createObjectURL(await res.blob());
		},
		async searchContent(query, category, options) {
			const opt = options || {};
			const cat = category && category !== 'all' ? category : 'mod';
			// 空 query 交给后端做“当前版本热门”（index=downloads），
			// 不再用 sodium/fabulously 这类假热词冒充热门内容。
			const q = (query && query.trim()) ? query.trim() : '';
			// 只使用调用方显式传入的 source；api.js 不读取其他脚本的私有变量。
			// 调用方必须负责从 UI 状态传入 source（launcher.js → searchContentOptions）。
			const source = (opt.source && /^(modrinth|curseforge)$/i.test(opt.source))
				? opt.source.toLowerCase()
				: 'modrinth';
			const params = new URLSearchParams({
				q,
				category: cat,
				source,
				gameVersion: opt.gameVersion || '',
				loader: opt.loader || '',
				// v1.6.7：分页与排序；默认值保持旧调用方行为（24 条、默认排序）。
				offset: String(Math.max(0, Math.floor(Number(opt.offset) || 0))),
				limit: String(Math.min(50, Math.max(1, Math.floor(Number(opt.limit) || 24)))),
				sort: /^(default|downloads|updated|newest|relevance)$/i.test(String(opt.sort || '')) ? String(opt.sort).toLowerCase() : '',
			});
			const data = await _req('/api/content/search?' + params.toString());
			if (data && data.error) throw new Error(data.error);
			return (data.results || []).map(mapContent);
		},
		async getAccounts() {
			const data = await _req('/api/accounts');
			return { accounts: (data.accounts || []).map(a => mapAccount(a, data.selectedAccountId)), capes: mapCapes(data.accounts || []) };
		},
		async getJava() {
			const data = await _req('/api/java');
			return (data.installations || []).map(j => ({ path: j.javaPath, versionMajor: j.versionMajor, versionText: j.versionText, vendor: j.vendor, valid: !!j.isValid }));
		},
		async getVersions() {
			const data = await _req('/api/versions');
			let remote = [];
			try {
				const r = await _req('/api/versions/remote');
				remote = (r.versions || []).map(v => mapVersion(v, data.local));
			} catch (e) { /* 远程列表失败，仅本地 */ }
			return { local: data.local || [], remote };
		},
		async getMods(instanceId) {
			const data = await _req('/api/instances/' + encodeURIComponent(instanceId) + '/mods');
			return (data.mods || []).map(m => ({
				fileName: m.fileName,
				displayName: m.displayName || m.fileName,
				version: m.version || '',
				loader: m.loaderHint || '',
				enabled: !!m.isEnabled,
				sizeText: m.sizeText || fmtBytes(m.sizeBytes),
				summary: m.summary || '',
				onlineSource: m.onlineSource || '',
				hasUpdate: !!m.hasUpdate,
				latestVersion: m.latestVersion || m.onlineVersionNumber || '',
				dependencies: Array.isArray(m.dependencies) ? m.dependencies : [],
			}));
		},
		async toggleMod(instanceId, fileName) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/mods/' + encodeURIComponent(fileName) + '/toggle', {});
			return { ok: !!res.ok, fileName: res.fileName, enabled: !!res.isEnabled };
		},
		async deleteMod(instanceId, fileName) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/mods/' + encodeURIComponent(fileName) + '/delete', {});
			return { ok: !!res.ok, operationId: res.operationId || '', recoverable: !!res.recoverable };
		},
		async importLocalMod(instanceId, fileName, base64) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/mods/import', { fileName, base64 });
			return {
				ok: !!res.ok,
				duplicate: !!res.duplicate,
				fileName: res.fileName || fileName,
				sha256: res.sha256 || '',
				sizeBytes: Number(res.sizeBytes) || 0,
			};
		},
		// T-25：资源包 / 光影包分目录管理
		async getResourcePacks(instanceId) {
			const data = await _req('/api/instances/' + encodeURIComponent(instanceId) + '/resourcepacks');
			return (data.packs || []).map(p => ({
				fileName: p.fileName,
				displayName: p.displayName || p.fileName,
				description: p.description || '',
				packFormat: Number(p.packFormat) || 0,
				sizeText: p.sizeText || '',
				cover: p.cover || '',
			}));
		},
		async getShaderPacks(instanceId) {
			const data = await _req('/api/instances/' + encodeURIComponent(instanceId) + '/shaderpacks');
			return (data.packs || []).map(p => ({
				fileName: p.fileName,
				displayName: p.fileName,
				sizeText: p.sizeText || '',
			}));
		},
		async importPack(instanceId, kind, fileName, base64) {
			const seg = kind === 'shader' ? 'shaderpacks' : 'resourcepacks';
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/' + seg + '/import', { fileName, base64 });
			return {
				ok: !!res.ok,
				duplicate: !!res.duplicate,
				fileName: res.fileName || fileName,
				kind: res.kind || kind,
				sha256: res.sha256 || '',
				sizeBytes: Number(res.sizeBytes) || 0,
			};
		},
		async deletePack(instanceId, kind, fileName) {
			const seg = kind === 'shader' ? 'shaderpacks' : 'resourcepacks';
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/' + seg + '/delete', { fileName });
			return { ok: !!res.ok, fileName: res.fileName || fileName };
		},
		async openPackDirectory(instanceId, kind) {
			const seg = kind === 'shader' ? 'shaderpacks' : 'resourcepacks';
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/' + seg + '/open', {});
			return { ok: !!res.ok };
		},
		// D3③：更新检查 + 批量更新（任务式：建任务 → 轮询 → 撤销）
		async getModUpdates(instanceId) {
			const data = await _req('/api/instances/' + encodeURIComponent(instanceId) + '/mods/updates');
			return {
				checkedCount: data.checkedCount || 0,
				skipped: data.skipped || {},
				candidates: data.candidates || [],
			};
		},
		async startBatchUpdate(instanceId, items) {
			const data = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/mods/batch-update', { items });
			return data;
		},
		async getBatchUpdate(instanceId, jobId) {
			return await _req('/api/instances/' + encodeURIComponent(instanceId) + '/mods/batch-update/' + encodeURIComponent(jobId));
		},
		async cancelBatchUpdate(instanceId, jobId) {
			return await _post('/api/instances/' + encodeURIComponent(instanceId) + '/mods/batch-update/' + encodeURIComponent(jobId) + '/cancel', {});
		},
		async undoBatchUpdate(instanceId, jobId) {
			return await _post('/api/instances/' + encodeURIComponent(instanceId) + '/mods/batch-update/' + encodeURIComponent(jobId) + '/undo', {});
		},
		// MR04：恢复区 —— 列出可还原的移除操作
		async listRecoveries(instanceId) {
			const data = await _req('/api/instances/' + encodeURIComponent(instanceId) + '/recovery');
			return {
				retentionDays: data.retentionDays || 30,
				recoveries: (data.recoveries || []).map(r => ({
					operationId: r.operationId,
					reason: r.reason || '',
					status: r.status || '',
					createdAt: r.createdAt || '',
					expiresAt: r.expiresAt || '',
					totalBytes: r.totalBytes || 0,
					files: (r.files || []).map(f => ({
						relativePath: f.relativePath,
						state: f.state,
						sizeBytes: f.sizeBytes,
						error: f.error || '',
					})),
				})),
			};
		},
		// MR05：overwrite=true 用于"撤销本次更新"（把旧版本覆盖回去）；默认 false 不覆盖。
		async restoreRecovery(instanceId, operationId, overwrite) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/recovery/' + encodeURIComponent(operationId) + '/restore', { overwrite: !!overwrite });
			return {
				ok: !!(res && res.ok),
				status: (res && res.status) || '',
				overwrite: !!(res && res.overwrite),
				conflicts: (res && res.conflicts) || 0,
				files: (res && res.files) || [],
			};
		},
		async installContent(data) {
			const res = await _post('/api/content/install', {
				category: data.category || 'mod',
				projectId: data.projectId,
				instanceId: data.instanceId || '',
				source: data.source || 'modrinth',
			});
			return { ok: !!res.ok, id: res.id || '', status: res.status || 'queued' };
		},
		async getContentTasks() {
			const data = await _req('/api/content/tasks');
			return (data.tasks || []).map(t => ({
				id: t.id,
				category: t.category || 'mod',
				title: t.title || '',
				status: t.status || 'queued',
				progress: t.progress || 0,
				message: t.message || '',
				resultInstanceId: t.resultInstanceId || '',
			}));
		},
		async pingServer(serverId) {
			const data = await _post('/api/servers/' + encodeURIComponent(serverId) + '/ping');
			return mapServer(data.server);
		},
		async addServer(data) {
			const res = await _post('/api/servers', { name: data.name, host: data.host, port: String(data.port || 25565) });
			return mapServer(res.server);
		},
		async createInstance(data) {
			const res = await _post('/api/instances', { name: data.name, version: data.version || '' });
			return mapInstance(res.instance, res.instance.id);
		},
		async setMirror(enabled) {
			await _post('/api/config', { useMirror: enabled });
			return { ok: true };
		},
		async getSources() {
			const data = await _req('/api/sources');
			return {
				selected: data.selected || 'official',
				sources: (data.sources || []).map(s => ({
					key: s.key,
					name: s.name || s.key,
					baseUrl: s.baseUrl || '',
					latencyMs: s.latencyMs,
					available: !!s.available,
				})),
			};
		},
		async getStats() {
			return await _req('/api/stats');
		},
		async getStorage() {
			const data = await _req('/api/storage');
			// v1.6.5：后端早已返回「可清理项」字段，这里之前只映射了四项旧字段，
			// 导致设置页「存储与清理」永远显示 0 项。补齐透传。
			return {
				instances: Number(data.instances) || 0,
				cache: Number(data.cache) || 0,
				logs: Number(data.logs) || 0,
				cacheDirectory: data.cacheDirectory || '',
				logDirectory: data.logDirectory || '',
				dataRoot: data.dataRoot || '',
				cleanupCategories: Array.isArray(data.cleanupCategories) ? data.cleanupCategories : [],
				cleanupItems: Array.isArray(data.cleanupItems) ? data.cleanupItems : [],
				reclaimableBytes: Number(data.reclaimableBytes) || 0,
				reclaimableFiles: Number(data.reclaimableFiles) || 0,
			};
		},
		async cleanStorage(targets) {
			const res = await _post('/api/storage/clean', { targets: targets || [] });
			return { ok: !!res.ok, freed: Number(res.freed) || 0, cleaned: res.cleaned || [] };
		},
		async selectSource(key) {
			const res = await _post('/api/sources/select', { key });
			return { ok: !!res.ok, selected: res.selected || '', useMirror: !!res.useMirror };
		},
		async getRemoteVersions(options) {
			let local = options?.preferRemote ? null : (await _req('/api/versions')).local || [];
			try {
				const remote = await _req('/api/versions/remote');
				const versions = remote.versions || [];
				if (!local && versions.some(version => version.installed === undefined)) {
					local = (await _req('/api/versions')).local || [];
				}
				return versions.map(version => mapVersion(version, local));
			} catch (e) {
				local ??= await _req('/api/versions').then(data => data.local || [], () => []);
				const localVersions = local.map(id => ({ id, type: 'release', releaseTime: '', sizeText: '已安装', installed: true }));
				if (options?.throwOnRemoteError) {
					const error = new Error((e && e.message) || String(e));
					error.localVersions = localVersions;
					throw error;
				}
				return localVersions;
			}
		},
		async downloadVersion(versionId, instanceId) {
			const res = await _post('/api/versions/download', instanceId ? { versionId, instanceId } : { versionId });
			return {
				id: res.id,
				name: 'Minecraft ' + res.versionId + ' 客户端',
				versionId: res.versionId,
				instanceId: res.instanceId || '',
				icon: '⛏️',
				iconBg: 'linear-gradient(135deg,#5eead4,#0f766e)',
				size: '—',
				progress: 0,
				status: 'queued',
				statusLabel: '排队中',
			};
		},
		async deleteVersion(versionId, force) {
			const path = '/api/versions/' + encodeURIComponent(versionId) + (force ? '?force=1' : '');
			const res = await _req(path, { method: 'DELETE' });
			return { ok: !!res.ok, id: res.id || versionId, freedBytes: Number(res.freedBytes) || 0 };
		},
		async getDownloads() {
			const data = await _req('/api/downloads');
			return (data.tasks || []).map(mapTask);
		},
		async pauseDownload(taskId) {
			const res = await _post(`/api/downloads/${encodeURIComponent(taskId)}/pause`, {});
			return { ok: !!res.ok, status: res.status || '' };
		},
		async resumeDownload(taskId) {
			const res = await _post(`/api/downloads/${encodeURIComponent(taskId)}/resume`, {});
			return { ok: !!res.ok, status: res.status || '' };
		},
		async retryDownload(taskId) {
			const res = await _post(`/api/downloads/${encodeURIComponent(taskId)}/retry`, {});
			return { ok: !!res.ok, status: res.status || '' };
		},
		async selectAccount(accountId) {
			await _post('/api/accounts/select', { accountId });
			const a = await this.getAccounts();
			return { ok: true, accounts: a.accounts };
		},
		async addOfflineAccount(userName) {
			const res = await _post('/api/accounts/offline', { userName });
			const acc = mapAccount(res.account, res.account.id);
			const a = await this.getAccounts();
			return { ok: true, account: acc, accounts: a.accounts };
		},
		async microsoftDeviceStart() {
			const res = await _post('/api/accounts/microsoft/device', {});
			if (!res || !res.ok) throw new Error((res && res.message) || '无法创建微软登录码');
			return res;
		},
		async microsoftDevicePoll() {
			const res = await _post('/api/accounts/microsoft/poll', {});
			if (!res) throw new Error('微软登录轮询失败');
			return res;
		},
		async deleteAccount(accountId) {
			await _req('/api/accounts/' + encodeURIComponent(accountId), { method: 'DELETE' });
			const a = await this.getAccounts();
			return { ok: true, selectedAccountId: a.accounts.find(x => x.selected) && a.accounts.find(x => x.selected).id, accounts: a.accounts };
		},		async microsoftLogin() {
			const res = await _post('/api/accounts/microsoft', {});
			if (!res || !res.ok) throw new Error((res && res.message) || '微软登录失败');
			const acc = mapAccount(res.account, res.account.id);
			const a = await this.getAccounts();
			return { ok: true, account: acc, accounts: a.accounts };
		},
		async refreshSkin(accountId) {
			const res = await _post('/api/accounts/refresh-skin', { accountId });
			if (!res || !res.ok) throw new Error((res && res.message) || 'refresh skin failed');
			return { ok: true, account: mapAccount(res.account, res.account && res.account.id) };
		},
		async authlibLogin(serverUrl, userName, password) {
			const res = await _post('/api/accounts/authlib', { serverUrl, userName, password });
			if (!res || !res.ok) throw new Error((res && res.message) || '外置登录失败');
			const acc = mapAccount(res.account, res.account.id);
			const a = await this.getAccounts();
			return { ok: true, account: acc, accounts: a.accounts };
		},
		async openLogDirectory(options) {
			const payload = options && typeof options === 'object' ? {
				source: options.source === 'game' ? 'game' : 'launcher',
				instanceId: options.instanceId || '',
			} : {};
			const res = await _post('/api/logs/open', payload);
			return { ok: !!res.ok, path: res.path || '' };
		},
		/** T-29：只读读取启动器或游戏实例日志尾部（仅限已知日志目录，不支持自定义路径）。 */
		async getLogTail(options) {
			const opts = options && typeof options === 'object' ? options : {};
			const source = opts.source === 'game' ? 'game' : 'launcher';
			const lines = Number(opts.lines) > 0 ? Math.floor(Number(opts.lines)) : 200;
			const level = String(opts.level || 'ALL').trim().toUpperCase() || 'ALL';
			const q = String(opts.q || '').trim();
			const params = new URLSearchParams();
			params.set('source', source);
			params.set('lines', String(lines));
			params.set('level', level);
			if (source === 'game' && opts.instanceId) params.set('instanceId', String(opts.instanceId));
			if (q) params.set('q', q);
			if (opts.includeOversizedTail) params.set('includeOversizedTail', '1');
			const res = await _req('/api/logs/tail?' + params.toString());
			const entries = Array.isArray(res && res.entries)
				? res.entries.map(e => ({
					level: String((e && e.level) || 'OTHER'),
					text: String((e && e.text) || ''),
				}))
				: [];
			return {
				ok: !!(res && res.ok !== false),
				source: (res && res.source) || source,
				instanceId: (res && res.instanceId) || '',
				instanceName: (res && res.instanceName) || '',
				fileName: (res && res.fileName) || '',
				exists: !!(res && res.exists),
				status: (res && res.status) || ((res && res.exists) ? 'ok' : 'missing'),
				sizeBytes: Number(res && res.sizeBytes) || 0,
				readBytes: Number(res && res.readBytes) || 0,
				maxReadBytes: Number(res && res.maxReadBytes) || 0,
				oversizedLimitBytes: Number(res && res.oversizedLimitBytes) || 0,
				truncated: !!(res && res.truncated),
				oversized: !!(res && res.oversized),
				lastModifiedUtc: (res && res.lastModifiedUtc) || '',
				totalScannedLines: Number(res && res.totalScannedLines) || 0,
				matchedLines: Number(res && res.matchedLines) || 0,
				returnedLines: Number(res && res.returnedLines) || entries.length,
				limit: Number(res && res.limit) || lines,
				level: (res && res.level) || level,
				query: (res && res.query) || q,
				entries,
			};
		},
		/** T-61 主题工作室：读取 profile 列表与当前选中项（§9 契约 #1）。 */
		async getThemeProfiles(options) {
			const res = await _req('/api/theme/profiles', options);
			return {
				profiles: Array.isArray(res && res.profiles) ? res.profiles : [],
				selectedId: (res && res.selectedId) || '',
				ignoredCorruptCount: Number(res && res.ignoredCorruptCount) || 0,
			};
		},
		/** T-61 主题工作室：创建用户 profile（§9 契约 #2）。 */
		async createThemeProfile(payload, options) {
			const res = await _post('/api/theme/profiles', payload || {}, options);
			return { profile: (res && res.profile) || res };
		},
		/** T-61 主题工作室：编辑用户 profile（§9 契约 #3）。 */
		async updateThemeProfile(id, payload, options) {
			const reqOpts = Object.assign({}, options || {}, {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload || {}),
			});
			const res = await _req('/api/theme/profiles/' + encodeURIComponent(id), reqOpts);
			return { profile: (res && res.profile) || res };
		},
		/** T-61 主题工作室：删除用户 profile（§9 契约 #4）。 */
		async deleteThemeProfile(id, options) {
			const reqOpts = Object.assign({}, options || {}, { method: 'DELETE' });
			const res = await _req('/api/theme/profiles/' + encodeURIComponent(id), reqOpts);
			return {
				deleted: !res || res.deleted !== false,
				selectionFallback: !!(res && res.selectionFallback),
				assetGc: Array.isArray(res && res.assetGc) ? res.assetGc : [],
			};
		},
		/** T-61 / T-89 主题工作室：应用指定 profile 或恢复内置默认（""），成对模式支持可选 variant（dark/light）。 */
		async applyThemeProfile(profileId, options) {
			const body = { profileId: profileId || '' };
			if (options && (options.variant === 'light' || options.variant === 'dark')) {
				body.variant = options.variant;
			}
			const res = await _post('/api/theme/apply', body, options);
			return {
				selectedId: (res && res.selectedId) || '',
				variant: (res && (res.variant === 'light' || res.variant === 'dark')) ? res.variant : '',
				tokens: (res && res.tokens && typeof res.tokens === 'object') ? res.tokens : {},
				backgroundUrl: (res && res.backgroundUrl) || '',
				backgroundFit: (res && res.backgroundFit) || '',
				backgroundDim: (res && typeof res.backgroundDim === 'number') ? res.backgroundDim : null,
				backgroundMissing: !!(res && res.backgroundMissing),
				fallbackReason: (res && res.fallbackReason) || '',
			};
		},
		/** T-61 主题工作室：导入本地背景图（png/jpg/webp，§9 契约 #6）。 */
		async uploadThemeAsset(fileName, base64, options) {
			const res = await _post('/api/theme/assets', { fileName, base64 }, options);
			return {
				assetId: (res && res.assetId) || '',
				sha256: (res && res.sha256) || '',
				size: Number(res && res.size) || 0,
				mime: (res && res.mime) || '',
			};
		},
		/** T-89 主题二期：导出 .pgtheme 主题包（Blob + 文件名）。 */
		async exportThemePackage(profileId, options) {
			const path = '/api/theme/profiles/' + encodeURIComponent(profileId) + '/export';
			const res = await fetch(BASE + path, Object.assign({
				headers: { 'X-Pineglow-Token': SG.apiToken },
			}, options || {}));
			if (!res.ok) {
				let msg = 'HTTP ' + res.status;
				let payload = null;
				try {
					const j = await res.json();
					payload = j;
					if (j && (j.message || j.error)) msg = j.message || j.error;
				} catch (e) { /* 非 JSON 错误体 */ }
				const err = new Error(msg + ' (' + path + ')');
				err.status = res.status;
				err.payload = payload;
				throw err;
			}
			const blob = await res.blob();
			const cd = res.headers && typeof res.headers.get === 'function' ? res.headers.get('Content-Disposition') : '';
			const fileName = fileNameFromDisposition(cd) || (profileId + '.pgtheme');
			return { blob, fileName };
		},
		/** T-89 主题二期：导入 .pgtheme 主题包（JSON 文本，服务端校验并创建 profile）。 */
		async importThemePackage(fileName, content, options) {
			const res = await _post('/api/theme/import', { fileName, content }, options);
			return { profile: (res && res.profile) || res };
		},
		async uploadSkin(accountId, pngBase64, slim) {
			const res = await _post('/api/accounts/skin', { accountId: accountId || '', pngBase64, slim: !!slim });
			return { ok: !!res.ok, account: mapAccount(res.account, res.account && res.account.id) };
		},
		async createSaveBackup(instanceId, folderName) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/saves/' + encodeURIComponent(folderName) + '/backup', {});
			return { ok: !!res.ok, path: res.path || '', folderName: res.folderName || '' };
		},
		/** 退出后自动备份失败/超时后的手动重试（只备份，不启动游戏）。 */
		async retryAutoBackup(instanceId) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/auto-backup/retry', {});
			return {
				ok: !!res.ok,
				state: res.state || '',
				message: res.message || '',
				retryable: res.retryable === true,
				backedUpCount: Number(res.backedUpCount) || 0,
				failedCount: Number(res.failedCount) || 0,
				updateId: Number(res.updateId) || 0,
			};
		},
		/** 取消当前正在运行的退出后自动备份；updateId 必须来自同一条 running 状态。 */
		async cancelAutoBackup(instanceId, updateId) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/auto-backup/cancel', { updateId: Number(updateId) || 0 });
			return {
				ok: !!res.ok,
				state: res.state || '',
				message: res.message || '',
				updateId: Number(res.updateId) || 0,
			};
		},
		async listSaveBackups(instanceId, folderName) {
			const data = await _req('/api/instances/' + encodeURIComponent(instanceId) + '/saves/' + encodeURIComponent(folderName) + '/backups');
			return (data.backups || []).map(b => ({
				fileName: b.fileName,
				groupName: b.groupName || '',
				sizeText: b.sizeText || '',
				createdAt: b.createdAt || '',
			}));
		},
		async restoreSaveBackup(instanceId, folderName, backupName) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/saves/' + encodeURIComponent(folderName) + '/backups/' + encodeURIComponent(backupName) + '/restore', {});
			return { ok: !!res.ok, path: res.path || '' };
		},
		async deleteSave(instanceId, folderName) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/saves/' + encodeURIComponent(folderName) + '/delete', {});
			// M2-1①：删除已改为"移入恢复区"，后端返回 recoveryId 供"已删除存档"列表使用。
			return {
				ok: !!res.ok,
				recoveryId: res.recoveryId || '',
				sizeBytes: Number(res.sizeBytes) || 0,
				recoverable: res.recoverable === true,
				retentionDays: Number(res.retentionDays) || 0,
			};
		},
		async listSaveRecoveries(instanceId) {
			const res = await _req('/api/instances/' + encodeURIComponent(instanceId) + '/saves/recoveries');
			return Array.isArray(res.recoveries) ? res.recoveries : [];
		},
		async restoreSaveRecovery(instanceId, operationId) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/saves/recoveries/' + encodeURIComponent(operationId) + '/restore', {});
			return { ok: !!res.ok, restoredPath: res.restoredPath || '', saveFolderName: res.saveFolderName || '' };
		},
		async purgeSaveRecovery(instanceId, operationId) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/saves/recoveries/' + encodeURIComponent(operationId) + '/purge', {});
			return { ok: !!res.ok };
		},
		async openSaveDirectory(instanceId, folderName) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/saves/' + encodeURIComponent(folderName) + '/open', {});
			return { ok: !!res.ok, path: res.path || '' };
		},
		/** T-86 截图管理器：列出实例 screenshots 目录下的截图。 */
		async listScreenshots(instanceId, options) {
			const data = await _req('/api/instances/' + encodeURIComponent(instanceId) + '/screenshots', options);
			return {
				instanceId: (data && data.instanceId) || instanceId,
				directory: (data && data.directory) || '',
				items: Array.isArray(data && data.items) ? data.items : [],
			};
		},
		/** T-86 截图管理器：打开单张截图（传 fileName）或打开截图目录（fileName 为空）。 */
		async openScreenshot(instanceId, fileName, options) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/screenshots/open', { fileName: fileName || '' }, options);
			return { ok: !res || res.ok !== false, path: (res && res.path) || '', message: (res && res.message) || '' };
		},
		/** T-86 截图管理器：单张或批量删除实例截图。 */
		async deleteScreenshots(instanceId, fileNames, options) {
			const list = Array.isArray(fileNames) ? fileNames.filter(Boolean) : [];
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/screenshots/delete', { fileNames: list }, options);
			return {
				ok: !res || res.ok !== false,
				deleted: Array.isArray(res && res.deleted) ? res.deleted : [],
				failed: Array.isArray(res && res.failed) ? res.failed : [],
			};
		},
		async checkUpdate() {
			return await _req('/api/update/check');
		},
		async startUpdateDownload() {
			return await _post('/api/update/download', {});
		},
		async getUpdateStatus() {
			const data = await _req('/api/update');
			// MR20：信任链声明与"上次替换结果"必须透给界面 ——
			// 界面不能因为"脚本已启动"就显示更新完成，只有 applied 才算替换成功。
			return Object.assign({ trustNote: '', lastApplyResult: null }, data || {});
		},
		async applyUpdate() {
			return await _post('/api/update/apply', {});
		},
		async launchInstance(instanceId, options) {
			const body = options && options.skipServer ? { skipServer: true } : {};
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/launch', body);
			return {
				ok: !!res.ok,
				launched: !!res.ok,
				pid: res.pid || 0,
				message: res.error || '',
				// N09-09（退出归属）：服务端启动预约时刻的退出事件号，用作界面的历史分界
				exitEventBase: (res.exitEventBase === null || res.exitEventBase === undefined) ? null : Number(res.exitEventBase),
			};
		},
		// 2026-11-30（实机验证 D3）：结束运行中的游戏。服务端先请求关窗（游戏正常存档退出），
		// 10 秒内没退才强杀；method 回显用了哪条路径，界面据此提示。
		async stopInstance(instanceId) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/stop', {});
			return {
				ok: !!res.ok,
				pid: res.pid || 0,
				method: res.method || '',
				message: res.error || '',
			};
		},
		async diagnoseInstance(instanceId, options) {
			const opts = options || {};
			const reqOpts = { timeoutMs: 0 };
			if (opts.signal) reqOpts.signal = opts.signal;
			// Phase 3B LANG 透传：locale 只允许 'zh' / 'en'，缺失或非法一律回落到安全默认 'zh'。
			// 优先采纳 launcher 显式传入的 opts.locale；未提供时回退读 SG.locale；
			// 任何不可信任字符串绝不直接透传到后端，避免污染 AiDiagnoseService 的指令语言。
			const candidate = (typeof opts.locale === 'string' && opts.locale)
				? opts.locale
				: (typeof SG !== 'undefined' && SG ? SG.locale : undefined);
			const safeLocale = (candidate === 'zh' || candidate === 'en') ? candidate : 'zh';
			// T-75：透传实例最近一次退出码（仅接受有限整数，缺失/非法默认 0）。
			const rawExitCode = opts.exitCode;
			const exitCode = (typeof rawExitCode === 'number' && Number.isInteger(rawExitCode)) ? rawExitCode : 0;
			return await _post('/api/instances/' + encodeURIComponent(instanceId) + '/diagnose', {
				// Phase 3B v4 步骤 3 P0 修复：把客户端生成的 operationId 一并写入 diagnose body，
				// 否则后端按 v3 报告对缺 ID 请求返回 400。
				operationId: typeof opts.operationId === 'string' ? opts.operationId : '',
				confirmAiSend: !!opts.confirmAiSend,
				localOnly: !!opts.localOnly,
				locale: safeLocale,
				exitCode,
			}, reqOpts);
		},
		async cancelDiagnoseInstance(instanceId, operationId, options) {
			const opts = options || {};
			const reqOpts = {};
			// Phase 3B v4 步骤 3 P1-2 修复：cancel 请求**绝不**复用已 abort 的 diagnose signal。
			// 故意不把 opts.signal 透传到 fetch——唯一在作用域里的 signal 就是已被 abort 的 diagnose
			// signal，一旦透传，cancel 自己会被立即 abort 而永远到不了后端，等于把"已调用 fetch"
			// 冒充"服务端已收到"，违反 v4 prompt §3 第 6 条（不得用无认证方案绕过）。
			// 如果将来需要给 cancel 加独立的可取消信号，由调用方在 opts 中提供**新的** signal，
			// api 层仅在不破坏上述契约的前提下透传；当前契约要求 cancel 始终真正抵达服务端。
			return await _post('/api/instances/' + encodeURIComponent(instanceId) + '/diagnose/cancel', {
				operationId: typeof operationId === 'string' ? operationId : '',
			}, reqOpts);
		},
		async bisectStart(instanceId) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/bisect/start', {});
			return this._normalizeBisect(res);
		},
		async bisectTest(instanceId, crashed, step) {
			const body = { crashed: !!crashed };
			// MR06：带上所回答的轮次，服务端据此拒绝"过期轮次"的重复提交。
			if (typeof step === 'number') body.step = step;
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/bisect/test', body);
			return this._normalizeBisect(res);
		},
		async bisectGiveUp(instanceId) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/bisect/giveup', {});
			return this._normalizeBisect(res);
		},
		// MR07：查询是否有未完成的二分定位会话（重启后）
		async bisectPending(instanceId) {
			const data = await _req('/api/instances/' + encodeURIComponent(instanceId) + '/bisect');
			return Object.assign({ pending: !!(data && data.pending) }, data || {});
		},
		// MR07：action = 'restore' | 'continue'
		async bisectResume(instanceId, action) {
			const res = await _post('/api/instances/' + encodeURIComponent(instanceId) + '/bisect/resume', { action: action || 'restore' });
			return this._normalizeBisect(res);
		},
		// MR08：诊断历史（只读本地）
		async diagnoseHistory(instanceId) {
			const data = await _req('/api/instances/' + encodeURIComponent(instanceId) + '/diagnose/history');
			return {
				limit: (data && data.limit) || 50,
				retentionDays: (data && data.retentionDays) || 30,
				overLimitCount: (data && data.overLimitCount) || 0,
				olderThanRetentionCount: (data && data.olderThanRetentionCount) || 0,
				notice: (data && data.notice) || '',
				reports: (data && data.reports) || [],
			};
		},
		// MR08：导出报告。返回 { ok, status, text }，不抛错，便于界面直接展示失败原因。
		async diagnoseExport(instanceId, reportId, format, includeEvidence) {
			const qs = '?reportId=' + encodeURIComponent(reportId)
				+ '&format=' + encodeURIComponent(format || 'md')
				+ '&includeEvidence=' + (includeEvidence ? '1' : '0');
			const res = await fetch(BASE + '/api/instances/' + encodeURIComponent(instanceId) + '/diagnose/export' + qs, {
				headers: { 'X-Pineglow-Token': SG.apiToken },
			});
			const text = await res.text();
			return { ok: res.ok, status: res.status, text };
		},
		_normalizeBisect(data) {
			return {
				enabledAtStart: (data && data.enabledAtStart) || [],
				candidates: (data && data.candidates) || [],
				step: (data && data.step) || 0,
				waitingForReport: !!(data && data.waitingForReport),
				disabledHalf: (data && data.disabledHalf) || [],
				culprit: (data && data.culprit) || null,
				finished: !!(data && data.finished),
				finishReason: (data && data.finishReason) || null,
				// MR06：文件操作失败时的恢复上下文，UI 必须能区分"定位完成/恢复完成/恢复未完成"。
				needsRecovery: !!(data && data.needsRecovery),
				recoveryError: (data && data.recoveryError) || null,
				lastResults: (data && data.lastResults) || [],
				version: (data && data.version) || 0,
				// MR07：依赖有效性与会话标识
				sessionId: (data && data.sessionId) || '',
				roundInvalid: !!(data && data.roundInvalid),
				roundValidity: (data && data.roundValidity) || 'ok',
				roundIssues: (data && data.roundIssues) || [],
			};
		},
		async deleteInstance(instanceId) {
			await _post('/api/instances/' + encodeURIComponent(instanceId) + '/delete', {});
			return { ok: true };
		},
		// MR03：把已存在的游戏目录挂回实例列表；只写配置，不触碰文件。
		// S1-02：可带上他家启动器识别出的版本 / 加载器，接管后实例配置与之一致。
		async registerInstance(gameDirectory, name, meta) {
			const payload = { gameDirectory: gameDirectory || '', name: name || '' };
			if (meta && meta.minecraftVersion) payload.minecraftVersion = meta.minecraftVersion;
			if (meta && meta.loaderType) {
				payload.loaderType = meta.loaderType;
				payload.loaderVersion = meta.loaderVersion || '';
			}
			const res = await _post('/api/instances/register', payload);
			if (!res || !res.ok) throw new Error((res && res.message) || (res && res.error) || '添加失败');
			return { ok: true, instance: res.instance || null };
		},
		// 反馈入口（2026-11-24）：写到本地数据目录，界面提示文件位置。
		async submitFeedback(message, contact) {
			const res = await _post('/api/feedback', { message: message || '', contact: contact || '' });
			if (!res || !res.ok) throw new Error((res && res.error) || '提交失败');
			return { ok: true, path: res.path || '' };
		},
		async lastFeedback() {
			const res = await _req('/api/feedback/last');
			return { ok: !!(res && res.ok), path: (res && res.path) || '' };
		},
		async importInstance(fileName, fileBase64, operationId) {
			try {
				const res = await _post('/api/instances/import', { fileName, fileBase64, operationId: operationId || '' });
				if (!res || !res.ok) {
					const err = new Error((res && res.message) || (res && res.error) || '导入失败');
					err.cancelled = !!(res && res.cancelled);
					throw err;
				}
				return { ok: true, instanceId: res.instanceId || '', name: res.name || '' };
			} catch (err) {
				// _post 在非 2xx 时会自己抛错，服务端 payload 挂在 err.payload 上。
				// MR11：取消（409 + cancelled）必须能被界面识别，不能混成"导入失败"。
				if (err && err.payload && err.payload.cancelled) {
					err.cancelled = true;
					err.message = err.payload.error || err.message;
				}
				throw err;
			}
		},
		// 分块导入（2026-11-24；v1.6.5 改为字节级进度 + finish 非阻塞 + 状态轮询）。
		// begin 拿 uploadId → 逐块发（每块 ≤ chunkBytes）→ finish 只做落盘校验并返回 operationId，
		// 元数据解析/建实例在服务端后台跑；这里轮询 /api/instances/import/status 直到实例出现。
		// onProgress(received, total, ratio) 可选，用于把字节级进度反馈给界面。
		async importInstanceChunked(file, operationId, onProgress) {
			// PERF-02：按块从 File 读取，不再一次性 arrayBuffer() 把整包读进内存。
			// 大整合包的峰值内存从 O(整包) 降为 O(单块)，fetch 仍是逐块上传。
			const sizeBytes = file.size;
			// v1.6.5：开始上传前把 operationId 与 sizeBytes 一起交给服务端（磁盘预检与取消都需要）。
			const opId = operationId || ('imp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10));
			const begin = await _post('/api/instances/import/upload-begin', {
				fileName: file.name,
				sizeBytes,
				operationId: opId,
			});
			if (!begin || !begin.ok) throw new Error((begin && begin.error) || '无法开始上传');
			const uploadId = begin.uploadId;
			const chunkBytes = begin.chunkBytes || (2 * 1024 * 1024);

			const toB64 = (u8) => {
				let s = '';
				const step = 0x8000; // 分段拼接，避免 apply 参数个数上限
				for (let i = 0; i < u8.length; i += step) {
					s += String.fromCharCode.apply(null, u8.subarray(i, i + step));
				}
				return btoa(s);
			};

			let sent = 0;
			for (let offset = 0; offset < sizeBytes; offset += chunkBytes) {
				const end = Math.min(offset + chunkBytes, sizeBytes);
				const slice = new Uint8Array(await file.slice(offset, end).arrayBuffer());
				const r = await _post('/api/instances/import/upload-chunk', {
					uploadId,
					offset,
					dataBase64: toB64(slice),
				});
				if (!r || !r.ok) throw new Error((r && r.error) || '分块上传失败');
				sent = typeof r.received === 'number' ? r.received : end;
				if (onProgress) { try { onProgress(sent, sizeBytes, sizeBytes > 0 ? sent / sizeBytes : 1); } catch { /* 进度回调失败不影响上传 */ } }
			}

			const readStatus = async () => {
				try {
					const st = await _req('/api/instances/import/status?operationId=' + encodeURIComponent(opId));
					return st && typeof st === 'object' ? st : null;
				} catch {
					return null; // 一次状态查询失败不代表导入失败，交给轮询继续
				}
			};

			// finish 只做落盘 + 完整性校验，服务端保证 5 秒内返回；仍保留 timeoutMs:0，
			// 避免慢磁盘/大 SHA 计算把请求判成超时。
			const finishOnce = () => _post('/api/instances/import/upload-finish', { uploadId, operationId: opId }, { timeoutMs: 0 });
			let fin = null;
			try {
				fin = await finishOnce();
			} catch (err) {
				// 取消要如实透出；其它失败先查状态（请求可能在服务端已完成，只是响应丢了），再重试 1 次。
				if (err && err.payload && err.payload.cancelled) { err.cancelled = true; throw err; }
				const st = await readStatus();
				if (st && st.status === 'succeeded') return { ok: true, instanceId: st.instanceId || '', name: st.name || '' };
				try { fin = await finishOnce(); } catch (retryErr) { err.retryError = retryErr; throw err; }
			}
			if (!fin || !fin.ok) {
				const err = new Error((fin && fin.error) || '导入失败');
				err.cancelled = !!(fin && fin.cancelled);
				throw err;
			}

			// 轮询后台任务：succeeded 才算实例出现；failed 按 code 分流「上游超时 / 导入失败」。
			const deadline = Date.now() + 30 * 60 * 1000;
			let delay = 300;
			let unknownPolls = 0;
			for (;;) {
				const st = await readStatus();
				if (st && st.status === 'succeeded') {
					return { ok: true, instanceId: st.instanceId || '', name: st.name || '' };
				}
				if (st && st.status === 'cancelled') {
					const err = new Error(st.message || '导入已取消，未生成实例。');
					err.cancelled = true;
					throw err;
				}
				if (st && st.status === 'failed') {
					const err = new Error(st.message || '导入失败');
					err.code = st.code || 'import_failed';
					throw err;
				}
				if (st && st.status === 'unknown') {
					unknownPolls++;
					// finish 已登记任务，正常不会出现 unknown；连续 3 次才判定任务丢失（服务重启/过期）。
					if (unknownPolls >= 3) throw new Error(st.message || '找不到该导入任务，请重新导入。');
				} else {
					unknownPolls = 0;
				}
				if (Date.now() > deadline) {
					const err = new Error('导入等待超时：服务端仍在解析，请稍后在实例列表查看，或重新导入。');
					err.code = 'status_timeout';
					throw err;
				}
				await new Promise((resolve) => setTimeout(resolve, delay));
				delay = Math.min(2000, Math.round(delay * 1.5));
			}
		},
		// MR11：取消进行中的导入。必须总是调用（服务端也靠它登记"取消先到"的墓碑）。
		async cancelImport(operationId) {
			const res = await _post('/api/instances/import/cancel', { operationId: operationId || '' });
			return {
				ok: !!(res && res.ok),
				cancelled: !!(res && res.cancelled),
				pendingCancel: !!(res && res.pendingCancel),
				message: (res && res.message) || '',
			};
		},
		async prelaunchCheck(instanceId) {
			const data = await _req('/api/instances/' + encodeURIComponent(instanceId) + '/prelaunch-check');
			if (!data || typeof data.ok !== 'boolean') return null;
			return {
				ok: data.ok,
				issues: Array.isArray(data.issues) ? data.issues : [],
				javaInstallMajor: data.javaInstallMajor || 0,
				errors: data.errors || [],
				warnings: data.warnings || [],
				maxMemoryMb: data.maxMemoryMb || 0,
				gameDir: data.gameDir || '',
			};
		},
		/** T-64 / T-72：一键将实例 options.txt 图形 API 切到 Prefer OpenGL（POST 无 body）。 */
		async fixGraphicsApiPreferOpenGl(instanceId, fixPath) {
			const safePath = (typeof fixPath === 'string' && /^\/api\/instances\/[^/?#]+\/graphics-api\/prefer-opengl$/.test(fixPath.trim()))
				? fixPath.trim()
				: '/api/instances/' + encodeURIComponent(instanceId || '') + '/graphics-api/prefer-opengl';
			return await _req(safePath, { method: 'POST' });
		},
		/** T-65 / T-74：自动下载目标要求的 Java 主版本并应用到本实例（POST 无 body，长操作不设 15s 超时）。 */
		async installRequiredJava(instanceId) {
			return await _req('/api/instances/' + encodeURIComponent(instanceId || '') + '/java/install-required', {
				method: 'POST',
				timeoutMs: 0,
			});
		},
		async deleteServer(serverId) {
			await _post('/api/servers/' + encodeURIComponent(serverId) + '/delete', {});
			return { ok: true };
		},
	};

// ⑦ / O5：live 模式默认不加载也不构造 api-mock；仅在 mock 模式或显式 apiAllowMockFallback 时构造。
	const allowMockFallback = !!(window.SG && window.SG.apiAllowMockFallback);
	const mock = (!isLive || allowMockFallback) && typeof SG.createMockApi === 'function' ? SG.createMockApi(delay) : null;
	if (!isLive && !mock) {
		throw new Error('mock 模式需要 ui/js/api-mock.js（必须先于 api.js 加载）');
	}


	// 显式开关：默认 false（正式模式绝不静默回退到 mock）。
	// 策略本身住在 createFallbackApi，这里只负责把两个 adapter 交给它。
	const wrapped = createFallbackApi(live, mock, {
		isLive,
		allowMockFallback,
		label: 'api',
	});
	// token 拼进 URL 的规则只在这里实现一次（安全相关：复制第二份就等于给了第二条入口）
	wrapped.buildContentIconUrl = buildContentIconUrl;
	return wrapped;
})();

// Phase 2：对外只暴露 **同一个** 构造器实例（原来是两份一字不差的实现）。
// content-icon.test.cjs 断言两者是同一个函数：复制第二份会立刻变红。
SG.buildContentIconUrl = SG.api.buildContentIconUrl;
