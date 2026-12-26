/* ==========================================================================
   Pineglow v2 Workspace Core — 实例工作台页签的纯函数层
   目的：页签里所有「可判定」的规则（启停命名、加入服务器补丁、设置校验、
   三态判定、日志错误行、数值格式）都放在这里，既不碰 DOM 也不碰网络，
   ui/tests/v2-workspace-tabs.test.cjs 可直接 require 并逐条断言。
   ========================================================================== */
(function (root, factory) {
	const api = factory();
	if (typeof module === 'object' && module.exports) {
		module.exports = api;
	}
	if (root) {
		root.PGV2WorkspaceCore = api;
	}
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null), function () {
	'use strict';

	const DISABLED_SUFFIX = '.disabled';
	const DEFAULT_PORT = 25565;
	const MEMORY_MIN_MB = 512;
	const MEMORY_MAX_MB = 65536;
	const WINDOW_MIN_W = 320;
	const WINDOW_MAX_W = 7680;
	const WINDOW_MIN_H = 240;
	const WINDOW_MAX_H = 4320;
	const NAME_MAX = 80;

	/** 光影/资源包启用态：以 .disabled 后缀为唯一定义（与后端启停接口同一口径）。 */
	function isPackEnabled(fileName) {
		return !/\.disabled$/i.test(String(fileName == null ? '' : fileName));
	}

	/** 去掉 .disabled 后缀得到「启用时」的文件名。 */
	function activePackName(fileName) {
		const raw = String(fileName == null ? '' : fileName);
		return isPackEnabled(raw) ? raw : raw.slice(0, raw.length - DISABLED_SUFFIX.length);
	}

	/** 包展示名：优先用包内元数据名，否则用去掉后缀的文件名。 */
	function packDisplayName(fileName, displayName) {
		const clean = String(displayName == null ? '' : displayName).trim();
		if (clean && clean !== String(fileName == null ? '' : fileName)) return clean;
		return activePackName(fileName);
	}

	/** 启停请求路径：两种包各自独立目录，不允许串目录。 */
	function packTogglePath(instanceId, kind) {
		const seg = kind === 'shader' ? 'shaderpacks' : 'resourcepacks';
		return '/api/instances/' + encodeURIComponent(String(instanceId || '')) + '/' + seg + '/toggle';
	}

	/** 启停请求体：只传当前文件名，由后端按后缀判方向。 */
	function packToggleBody(fileName) {
		return { fileName: String(fileName == null ? '' : fileName) };
	}

	/** 启停后的本地落点：与后端返回的文件名同构（不依赖后端往返也能先保持一致）。 */
	function packToggleNextFileName(fileName, enabled) {
		const active = activePackName(fileName);
		return enabled ? active : active + DISABLED_SUFFIX;
	}

	/** 服务器地址文本：默认端口不写出来，与游戏内地址习惯一致。 */
	function serverAddressText(server) {
		if (!server) return '';
		const host = String(server.address || server.host || '').trim();
		if (!host) return '';
		const port = Number(server.port) || DEFAULT_PORT;
		return port === DEFAULT_PORT ? host : host + ':' + port;
	}

	/** 「加入」写入实例启动服务器：地址与端口分开存，端口非法回落 25565。 */
	function serverJoinPatch(server) {
		const host = String((server && (server.address || server.host)) || '').trim();
		const port = Number(server && server.port);
		return {
			serverAddress: host,
			serverPort: port > 0 && port <= 65535 ? port : DEFAULT_PORT,
		};
	}

	/** 在线人数文本：负数/缺值不是「0 人在线」，而是「未取到」。 */
	function serverOnlineText(server) {
		if (!server) return '未取到';
		const online = Number(server.online);
		const max = Number(server.max);
		if (server.online2 === false) return '未取到';
		if (!Number.isFinite(online) || online < 0) return '未取到';
		return String(Math.trunc(online)) + '/' + (Number.isFinite(max) && max > 0 ? String(Math.trunc(max)) : '—');
	}

	/** 文件体积文本：接口只给字节时按 KB/MB 收口，避免栅格里出现「—」。 */
	function formatBytes(bytes) {
		const n = Number(bytes);
		if (!Number.isFinite(n) || n <= 0) return '—';
		if (n < 1024) return String(Math.round(n)) + ' B';
		if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
		return (n / (1024 * 1024)).toFixed(1) + ' MB';
	}

	/**
	 * CurseForge Key 的界面口径（2026-12-27）：来源、可用性、能否清除、输入占位。
	 * 后端 `/api/state` 只下来源不下 Key；这里把「内置好了」与「真要你自己填」分开，
	 * 避免出现「界面说你没配、其实内置 Key 已经在工作」这种自相矛盾的引导。
	 */
	function curseForgeKeyState(source, configured) {
		const known = ['config', 'environment', 'build', 'none'];
		const raw = String(source == null ? '' : source);
		const s = known.includes(raw) ? raw : (configured ? 'config' : 'none');
		const labels = {
			none: '未配置：CurseForge 搜索会明确提示缺 Key；Modrinth 搜索不需要 Key。',
			config: '已配置：你填的 Key 存在本机安全凭据存储，不进日志、不写配置明文。',
			environment: '来自环境变量 PINEGLOW_CURSEFORGE_API_KEY，本界面无需填写。',
			build: '本版本已内置 Key，无需填写；要在本机覆盖可填自己的 Key。',
		};
		return {
			source: s,
			usable: s !== 'none',
			canClear: s === 'config',
			label: labels[s],
			placeholder: s === 'none' ? '粘贴 CurseForge API Key（免费申请）' : '已配置（留空保持不变）',
		};
	}

	/**
	 * 后端 lastLaunchTime 兼容两种形态：数字（mock/旧序列化）与 ISO 字符串
	 * （生产 DateTimeOffset 经 System.Text.Json 输出，如 2026-12-22T09:01:23.244+00:00）。
	 * 无法解析时返回 0（界面据此显示「未取到」，不再拿 NaN 当时间）。
	 */
	function normalizeTimestamp(value) {
		if (typeof value === 'string') {
			const parsed = Date.parse(value);
			return Number.isFinite(parsed) ? parsed : 0;
		}
		const n = Number(value);
		return Number.isFinite(n) ? n : 0;
	}

	/** 延迟文本：毫秒数值；缺失时为「未测速」，不伪造 0ms。 */
	function serverLatencyText(server) {
		const ms = Number(server && server.latency);
		if (!Number.isFinite(ms) || ms < 0) return '未测速';
		return String(Math.round(ms)) + ' ms';
	}

	/** 服务器是否就是当前实例已加入的启动服务器。 */
	function isJoinedServer(instance, server) {
		if (!instance || !server) return false;
		const current = String(instance.serverAddress || '').trim().toLowerCase();
		if (!current) return false;
		const host = String(server.address || server.host || '').trim().toLowerCase();
		if (!host) return false;
		const port = Number(server.port) || DEFAULT_PORT;
		return current === host || current === host + ':' + port;
	}

	/** 内存滑杆范围：自动内存时滑杆禁用但仍保持合法区间。 */
	function memoryRange() {
		return { min: MEMORY_MIN_MB, max: MEMORY_MAX_MB, step: 512 };
	}

	/** 把 MB 显示成 GB 文本（1 位小数，不丢 512MB 粒度）。 */
	function memoryGbText(mb) {
		const value = Number(mb);
		if (!Number.isFinite(value) || value <= 0) return '自动';
		return (value / 1024).toFixed(1) + ' GB';
	}

	/**
	 * 实例设置表单校验（与 LocalApiService 的 /settings 守卫同一组边界）。
	 * 返回 [{ field, message }]；空数组 = 全部合法。
	 */
	function validateInstanceDraft(draft) {
		const d = draft || {};
		const errors = [];
		const name = String(d.name == null ? '' : d.name).trim();
		if (!name) errors.push({ field: 'name', message: '实例名称不能为空。' });
		else if (name.length > NAME_MAX) errors.push({ field: 'name', message: '实例名称不能超过 ' + NAME_MAX + ' 个字符。' });

		if (!d.useAutoMemory) {
			const mb = Number(d.maxMemoryMb);
			if (!Number.isFinite(mb) || mb < MEMORY_MIN_MB || mb > MEMORY_MAX_MB) {
				errors.push({ field: 'maxMemoryMb', message: '内存必须在 ' + MEMORY_MIN_MB + '–' + MEMORY_MAX_MB + ' MB 之间，或改用自动内存。' });
			}
		}

		const width = Number(d.windowWidth);
		if (!Number.isFinite(width) || width < WINDOW_MIN_W || width > WINDOW_MAX_W) {
			errors.push({ field: 'windowWidth', message: '窗口宽度必须在 ' + WINDOW_MIN_W + '–' + WINDOW_MAX_W + ' 之间。' });
		}
		const height = Number(d.windowHeight);
		if (!Number.isFinite(height) || height < WINDOW_MIN_H || height > WINDOW_MAX_H) {
			errors.push({ field: 'windowHeight', message: '窗口高度必须在 ' + WINDOW_MIN_H + '–' + WINDOW_MAX_H + ' 之间。' });
		}
		return errors;
	}

	/** 校验结果 → { field: message } 映射，供表单逐行渲染行内错误。 */
	function errorMap(errors) {
		const map = {};
		(Array.isArray(errors) ? errors : []).forEach(e => {
			if (e && e.field && !map[e.field]) map[e.field] = e.message;
		});
		return map;
	}

	/** 设置草稿 → 提交给 /settings 的补丁（自动内存时不写 maxMemoryMb，交由后端按全局规则取）。 */
	function settingsPatch(draft) {
		const d = draft || {};
		const patch = {
			name: String(d.name == null ? '' : d.name).trim(),
			windowWidth: Number(d.windowWidth),
			windowHeight: Number(d.windowHeight),
			useAutoMemory: !!d.useAutoMemory,
			customJvmArgs: String(d.customJvmArgs == null ? '' : d.customJvmArgs).trim(),
			customGameArgs: String(d.customGameArgs == null ? '' : d.customGameArgs).trim(),
			allowLaunchWithMissingAssets: !!d.allowLaunchWithMissingAssets,
		};
		if (!d.useAutoMemory) patch.maxMemoryMb = Number(d.maxMemoryMb);
		// 空字符串是「跟随全局」的合法值（LocalApiService 的 /settings 会把空串存回默认）。
		patch.javaPath = String(d.javaPath == null ? '' : d.javaPath);
		return patch;
	}

	/** 三态判定：loading 优先，其次 error，再 empty，最后 ready。 */
	function tabState(input) {
		const s = input || {};
		if (s.loading) return 'loading';
		if (s.error) return 'error';
		if (Number(s.count) > 0) return 'ready';
		const empty = s.empty == null ? true : !!s.empty;
		return empty ? 'empty' : 'ready';
	}

	/** 日志错误行：取第一行命中 ERROR / Exception / Caused by 的记录。 */
	const LOG_ERROR_RE = /(ERROR|Exception|Caused by)/;

	function logLines(text) {
		return String(text == null ? '' : text)
			.replace(/\r\n/g, '\n')
			.replace(/\r/g, '\n')
			.split('\n')
			.filter(line => line.length > 0);
	}

	function isErrorLogLine(line) {
		return LOG_ERROR_RE.test(String(line == null ? '' : line));
	}

	function firstErrorLine(text) {
		const lines = logLines(text);
		for (let i = 0; i < lines.length; i++) {
			if (isErrorLogLine(lines[i])) return lines[i];
		}
		return '';
	}

	/** 截图卡片唯一键：文件名；用于预览层与键盘选中。 */
	function screenshotKey(item) {
		return String((item && item.fileName) || '');
	}

	/** 截图安全 URL 白名单：只认本地实例截图接口（不加载任意外链）。 */
	function isSafeScreenshotUrl(url) {
		const raw = String(url == null ? '' : url);
		return /^\/api\/instances\/[^/?#\\]+\/screenshots\/[^/?#\\]+\/file(?:\?[^/?#\\]*)?$/.test(raw);
	}

	/** 检查更新结果 → 可逐行渲染的行集合（候选更新 + 跳过原因明细）。 */
	function modUpdateLines(result) {
		const r = result || {};
		const lines = [];
		(Array.isArray(r.candidates) ? r.candidates : []).forEach(c => {
			lines.push({
				kind: 'candidate',
				fileName: String(c.fileName || ''),
				text: String(c.installedVersionNumber || '—') + ' → ' + String(c.latestVersionNumber || '—'),
			});
		});
		const skipped = r.skipped || {};
		(Array.isArray(skipped.items) ? skipped.items : []).forEach(item => {
			const status = String(item.status || '');
			const label = status === 'queryFailed' ? '查询失败'
				: status === 'noCompatibleVersion' ? '无兼容版本'
					: status === 'noMetadata' ? '缺少元数据'
						: '已是最新';
			lines.push({
				kind: status === 'queryFailed' ? 'failed' : 'skipped',
				fileName: String(item.fileName || ''),
				text: label + (item.detail ? '：' + String(item.detail) : ''),
			});
		});
		if (!lines.length && Number(skipped.upToDate) > 0) {
			lines.push({ kind: 'skipped', fileName: '', text: '全部模组已是最新（' + Number(skipped.upToDate) + ' 个）。' });
		}
		return lines;
	}

	function modUpdateSummary(result) {
		const r = result || {};
		const skipped = r.skipped || {};
		return {
			candidates: (Array.isArray(r.candidates) ? r.candidates.length : 0),
			checked: Number(r.checkedCount) || 0,
			upToDate: Number(skipped.upToDate) || 0,
			queryFailed: Number(skipped.queryFailed) || 0,
			noCompatible: Number(skipped.noCompatibleVersion) || 0,
		};
	}

	/* ======================================================================
	   Phase 2 六视图纯函数层（发现资源 / 版本下载 / 皮肤 3D / 游玩统计 / 资讯 / 全局设置）
	   同样不碰 DOM 与网络：视图里「能判定的规则」全部落在这里，
	   ui/tests/v2-views-migration.test.cjs 直接 require 逐条断言。
	   ====================================================================== */

	const VIEWS = Object.freeze([
		{ id: 'content', label: '发现资源', icon: 'compass' },
		{ id: 'downloads', label: '版本下载', icon: 'download' },
		{ id: 'skins', label: '皮肤 3D', icon: 'user' },
		{ id: 'playtime', label: '游玩统计', icon: 'clock' },
		{ id: 'news', label: '资讯', icon: 'newspaper' },
		{ id: 'settings', label: '全局设置', icon: 'settings' },
	]);

	/** 六个视图的稳定清单（路由、面包屑、命令面板共用同一份）。 */
	function viewList() {
		return VIEWS.map(v => ({ id: v.id, label: v.label, icon: v.icon }));
	}

	function viewLabel(viewId) {
		const hit = VIEWS.find(v => v.id === String(viewId == null ? '' : viewId));
		return hit ? hit.label : '工作区';
	}

	const CONTENT_SOURCES = Object.freeze(['modrinth', 'curseforge']);
	const CONTENT_CATEGORIES = Object.freeze(['mod', 'modpack', 'resourcepack', 'shader']);
	const CONTENT_LOADERS = Object.freeze(['all', 'fabric', 'forge', 'neoforge', 'quilt']);
	const CONTENT_SORTS = Object.freeze(['default', 'downloads', 'updated', 'newest']);
	const CONTENT_VERSION_SCOPES = Object.freeze(['instance', 'all']);
	const CONTENT_FILTER_DEFAULTS = Object.freeze({ source: 'modrinth', category: 'mod', loader: 'all', q: '', sort: 'default', version: 'instance' });

	function contentSourceLabel(source) {
		const s = String(source == null ? '' : source).toLowerCase();
		return s === 'curseforge' ? 'CurseForge' : 'Modrinth';
	}

	function contentCategoryLabel(category) {
		const c = String(category == null ? '' : category).toLowerCase();
		if (c === 'modpack') return '整合包';
		if (c === 'resourcepack') return '资源包';
		if (c === 'shader') return '光影';
		return '模组';
	}

	/** 筛选状态归一：只接受白名单值，非法输入回落到默认，避免把任意字符串拼进查询。 */
	function contentFilters(patch) {
		const base = Object.assign({}, CONTENT_FILTER_DEFAULTS);
		const p = patch || {};
		if (CONTENT_SOURCES.includes(String(p.source || '').toLowerCase())) base.source = String(p.source).toLowerCase();
		if (CONTENT_CATEGORIES.includes(String(p.category || '').toLowerCase())) base.category = String(p.category).toLowerCase();
		if (CONTENT_LOADERS.includes(String(p.loader || '').toLowerCase())) base.loader = String(p.loader).toLowerCase();
		if (CONTENT_SORTS.includes(String(p.sort || '').toLowerCase())) base.sort = String(p.sort).toLowerCase();
		if (CONTENT_VERSION_SCOPES.includes(String(p.version || '').toLowerCase())) base.version = String(p.version).toLowerCase();
		if (typeof p.q === 'string') base.q = p.q;
		// v1.6.7：整合包/资源包/光影目前只有 Modrinth 来源，加载器筛选也只对模组生效；
		// 归一成后端真正支持的范围，避免 UI 选了来源/加载器却得到空列表或无效筛选。
		if (base.category !== 'mod') {
			base.source = 'modrinth';
			base.loader = 'all';
		}
		return base;
	}

	/** 加载器匹配：项目 loaders 数组与所选加载器按同一口径（大小写无关）比对。 */
	function contentLoaderMatches(item, loader) {
		const want = String(loader == null ? 'all' : loader).toLowerCase();
		if (want === 'all' || want === '') return true;
		const list = Array.isArray(item && item.loaders) ? item.loaders : [];
		const single = String((item && item.loader) || '').toLowerCase();
		const hay = list.map(x => String(x || '').toLowerCase());
		if (single) hay.push(single);
		// v1.6.7：后端已按加载器过滤；CurseForge 结果与整合包/光影不返回加载器标签（loaders=[]），
		// 本地二次筛选只做「有标签的交叉校验」，不能把未知标签当成不匹配而清空整张列表。
		if (!hay.length) return true;
		return hay.some(x => x === want || (want === 'neoforge' && x === 'neo-forge'));
	}

	/** 客户端二次筛选：来源 / 类型 / 加载器 / 关键词；空结果由三态骨架报「没有匹配」。 */
	function filterContentItems(items, filters) {
		const f = contentFilters(filters);
		const q = f.q.trim().toLowerCase();
		return (Array.isArray(items) ? items : []).filter(item => {
			if (!item) return false;
			if (String(item.source || '').toLowerCase() !== f.source) return false;
			if (String(item.category || f.category).toLowerCase() !== f.category) return false;
			if (!contentLoaderMatches(item, f.loader)) return false;
			if (!q) return true;
			const hay = `${item.title || ''} ${item.desc || ''} ${item.author || ''}`.toLowerCase();
			return hay.includes(q);
		});
	}

	/**
	 * 内容封面端点：只接受本地受保护端点 `/api/content/icon?…`（带 token）。
	 * 上游 iconUrl 一律判空 —— 远端地址不进 DOM（Phase 2 契约：外部图片不可达前端）。
	 */
	function contentCoverUrl(item) {
		const raw = String((item && (item.coverUrl || item.iconUrl)) || '');
		// 端点形状必须是 `/api/content/icon` 或 `/api/content/icon?…`（`icon-proxy` 之类不算）
		if (!/^\/api\/content\/icon(\?.*)?$/.test(raw)) return '';
		if (raw.indexOf('://') >= 0 || /[<>"\s]/.test(raw)) return '';
		return raw;
	}

	/** 封面占位首字：标题首字符大写；没有标题用「?」，不编造图标。 */
	function contentCoverInitial(item) {
		const title = String((item && item.title) || '').trim();
		if (!title) return '?';
		return title.slice(0, 1).toUpperCase();
	}

	/**
	 * 实例封面端点：实例模型目前没有封面字段；将来后端给出 `/api/content/icon` 形本地端点
	 * 时即可直接接入（同口径校验，不接受远端 URL）。
	 */
	function instanceCoverUrl(inst) {
		return contentCoverUrl(inst);
	}

	/** 详情面板模型：字段缺失一律用「—」，不编造版本/下载量。 */
	function contentDetail(item) {
		const c = item || {};
		return {
			id: String(c.id || ''),
			title: String(c.title || '未命名项目'),
			desc: String(c.desc || '该项目没有返回简介。'),
			author: String(c.author || '—'),
			downloads: String(c.downloads || '—'),
			category: String(c.category || 'mod'),
			source: String(c.source || 'modrinth'),
			versions: Array.isArray(c.versions) ? c.versions.map(x => String(x)) : [],
			loaders: Array.isArray(c.loaders) ? c.loaders.map(x => String(x)) : [],
			websiteUrl: String(c.websiteUrl || ''),
			// 封面位：本地端点 + 懒加载 + 失败回退（无端点时只留首字占位）。
			coverUrl: contentCoverUrl(c),
		};
	}

	/**
	 * 依赖行的真实口径：`/api/content/search` 只返回项目摘要（versions / loaders），
	 * 不返回依赖树；依赖在安装时由后端按版本元数据解析并自动补齐。
	 * 因此有依赖数据就逐条列出，没有就明确写「搜索阶段不返回依赖树」，不造虚假前置。
	 */
	function contentDependencyLines(item) {
		const deps = Array.isArray(item && item.dependencies) ? item.dependencies : [];
		if (deps.length) {
			return {
				items: deps.map(d => ({
					label: String((d && (d.modId || d.id || d.name)) || '未命名依赖'),
					range: String((d && (d.versionRange || d.version)) || ''),
					required: d && d.isRequired !== false,
				})),
				note: '',
			};
		}
		return {
			items: [],
			note: '搜索阶段不返回依赖树；安装时后端会按版本元数据解析并自动带上必需前置。',
		};
	}

	/** 安装请求体：与 `/api/content/install` 的字段同构（projectId 从项目 id 取）。 */
	function contentInstallBody(item, instanceId) {
		const c = item || {};
		return {
			category: String(c.category || 'mod'),
			projectId: String(c.id || c.projectId || ''),
			instanceId: String(instanceId || ''),
			source: String(c.source || 'modrinth'),
		};
	}

	const CONTENT_LANG_MODES = Object.freeze(['zh', 'orig']);
	const CONTENT_DESC_TRUNCATE_LEN = 88;

	function normalizeContentLangMode(mode) {
		return String(mode || '').toLowerCase() === 'orig' ? 'orig' : 'zh';
	}

	function truncateText(text, maxLen) {
		const raw = String(text == null ? '' : text).trim();
		const limit = Math.max(12, Number(maxLen) || CONTENT_DESC_TRUNCATE_LEN);
		if (raw.length <= limit) return { text: raw, truncated: false };
		return { text: raw.slice(0, limit).trimEnd() + '…', truncated: true };
	}

	function hasChineseChars(text) {
		return /[\u4e00-\u9fff]/.test(String(text == null ? '' : text));
	}

	/**
	 * 模组本地化视图模型（纯函数，不硬编码任何中文模组名）。
	 * 数据来自后端 `POST /api/translate` 返回的 `{ text, translated, source, machineTranslated }` 映射。
	 */
	function resolveLocalizedContent(item, translations, langMode) {
		const c = item || {};
		const mode = normalizeContentLangMode(langMode);
		const map = translations && typeof translations === 'object' ? translations : {};
		const rawTitle = String(c.title || '未命名项目');
		const rawDesc = String(c.desc || '');

		if (mode === 'orig') {
			return {
				mode: 'orig',
				displayTitle: rawTitle,
				originalTitle: '',
				displayDesc: rawDesc || '该项目没有返回简介。',
				originalDesc: '',
				titleSource: 'original',
				descSource: 'original',
				isMachine: false,
				missingZh: false,
				titleMissingZh: false,
				descMissingZh: false,
			};
		}

		const tEntry = map[rawTitle] || null;
		const dEntry = rawDesc ? (map[rawDesc] || null) : null;

		const hasTitleZh = !!(tEntry && tEntry.translated && tEntry.source !== 'none');
		const hasDescZh = !!(dEntry && dEntry.translated && dEntry.source !== 'none');

		const displayTitle = hasTitleZh ? String(tEntry.translated) : rawTitle;
		const originalTitle = (hasTitleZh && displayTitle !== rawTitle) ? rawTitle : '';

		const displayDesc = hasDescZh ? String(dEntry.translated) : (rawDesc || '该项目没有返回简介。');
		const originalDesc = (hasDescZh && displayDesc !== rawDesc) ? rawDesc : '';

		const isMachineEntry = e => !!(e && (e.machineTranslated || e.source === 'baidu' || e.source === 'machine'));
		const isMachine = isMachineEntry(tEntry) || isMachineEntry(dEntry);

		const titleAlreadyZh = hasChineseChars(rawTitle);
		const descAlreadyZh = hasChineseChars(rawDesc);
		// t79：标题与简介是两个维度。标题命中词典 ≠ 简介已翻译——简介未译时必须单独标出来，
		// 否则界面既没有中文、也没有「简介暂无中文」提示（录屏缺陷 2 的根因）。
		const titleMissingZh = !hasTitleZh && !titleAlreadyZh;
		// 没有简介（空 desc）不算「简介缺失」——只有确实有英文简介却没翻译时才标；
		const descMissingZh = !!rawDesc && !hasDescZh && !descAlreadyZh;
		const missingZh = titleMissingZh || descMissingZh;

		return {
			mode: 'zh',
			displayTitle,
			originalTitle,
			displayDesc,
			originalDesc,
			titleSource: (tEntry && tEntry.source) || (titleAlreadyZh ? 'original' : 'none'),
			descSource: (dEntry && dEntry.source) || (descAlreadyZh ? 'original' : 'none'),
			isMachine,
			missingZh,
			titleMissingZh,
			descMissingZh,
		};
	}

	/**
	 * 标题与英文原名并排展示（t79 名称去重）。
	 * 规则：译名是**纯中文**时不再追加 ` (English)`——`<纯中文译名> (English)` → `<纯中文译名>`；
	 * 译名本身含 ASCII 字母（如「品牌 + API」这类混合名）时保留括号，因为名字里确实是品牌/API 缩写，需要原文对照。
	 */
	function joinTitleWithOrig(displayTitle, originalTitle) {
		const title = String(displayTitle == null ? '' : displayTitle).trim();
		const original = String(originalTitle == null ? '' : originalTitle).trim();
		if (!title) return original;
		if (!original || title === original) return title;
		const suffix = '(' + original + ')';
		if (title.includes(suffix)) {
			// 已经带着同一个英文括号：纯中文译名把它去掉（纯中文译名去掉括号），
			// 混合中英译名保留括号（含品牌/API 缩写），因为名字里确实有品牌/API 缩写。
			const head = title.split(suffix).join('').trim();
			return /[A-Za-z]/.test(head) ? title : head;
		}
		return /[A-Za-z]/.test(title) ? title + ' (' + original + ')' : title;
	}

	/* ---------------- t91：拖入文件的分流与进度（纯函数，便于断言） ---------------- */

	/** 拖入支持的扩展名文案（拒绝时原样展示给用户）。 */
	const DROP_SUPPORTED_TEXT = '仅支持 .zip（整合包 / 资源包）与 .jar（模组）';

	/**
	 * 按扩展名分流：
	 *   .zip → bundle（先按整合包导入；服务端判定不是整合包时由调用方回退到资源包导入）
	 *   .jar → mod（导入到当前实例的 mods 目录）
	 *   其它 → unsupported（给中文提示，列出支持类型）
	 * 只依据文件名后缀，不读内容（读内容交给服务端判定，避免大文件进内存）。
	 */
	function classifyDroppedFile(name) {
		const raw = String(name == null ? '' : name).trim();
		const lower = raw.toLowerCase();
		if (lower.endsWith('.zip')) return { kind: 'bundle', label: '整合包', name: raw };
		if (lower.endsWith('.jar')) return { kind: 'mod', label: '模组', name: raw };
		return {
			kind: 'unsupported',
			label: '不支持的文件',
			name: raw,
			message: DROP_SUPPORTED_TEXT,
		};
	}

	/** 拖入提示文案：松开以导入：a.zip、b.jar（2 个） */
	function dropFilesLabel(files) {
		const list = (Array.isArray(files) ? files : []).map(f => String((f && f.name) || f || '').trim()).filter(Boolean);
		if (!list.length) return '松开以导入';
		const shown = list.slice(0, 3).join('、');
		const more = list.length > 3 ? ' 等 ' + list.length + ' 个' : '';
		return '松开以导入：' + shown + (list.length > 3 ? more : '（' + list.length + ' 个）');
	}

	/** 队列进度：{ total, done, failed, running, text }（已完成/总数/失败）。 */
	function dropProgress(items) {
		const list = Array.isArray(items) ? items : [];
		const total = list.length;
		const done = list.filter(i => i && i.status === 'done').length;
		const failed = list.filter(i => i && i.status === 'failed').length;
		const running = list.some(i => i && i.status === 'running');
		let text = '已完成 ' + done + '/' + total;
		if (failed > 0) text += ' · 失败 ' + failed;
		if (running) text += ' · 导入中…';
		return { total, done, failed, running, text };
	}

	const VERSION_TYPES = Object.freeze(['release', 'snapshot', 'all']);

	/** 版本列表筛选：正式/快照 + 隐藏已安装 + 关键词。 */
	function filterVersions(list, filters) {
		const f = filters || {};
		const type = VERSION_TYPES.includes(String(f.type || '')) ? String(f.type) : 'release';
		const q = String(f.q == null ? '' : f.q).trim().toLowerCase();
		return (Array.isArray(list) ? list : []).filter(v => {
			if (!v || !v.id) return false;
			if (type !== 'all' && String(v.type || 'release') !== type) return false;
			if (f.installedOnly && v.installed) return false;
			if (!q) return true;
			return String(v.id).toLowerCase().includes(q);
		});
	}

	function versionTypeLabel(type) {
		return String(type || '') === 'snapshot' ? '快照' : '正式版';
	}

	/** 仍在推进的任务状态：只有这些状态才需要 1s 轮询，空闲时一律不请求。 */
	const ACTIVE_TASK_STATUS = Object.freeze(['queued', 'pending', 'running', 'retrying', 'downloading']);

	function downloadNeedsPolling(tasks) {
		return (Array.isArray(tasks) ? tasks : []).some(t => ACTIVE_TASK_STATUS.includes(String((t && t.status) || '').toLowerCase()));
	}

	function taskStatusLabel(status) {
		const s = String(status || '').toLowerCase();
		if (s === 'completed') return '已完成';
		if (s === 'failed') return '失败';
		if (s === 'paused') return '已暂停';
		if (s === 'downloading') return '下载中';
		if (s === 'retrying') return '重试中';
		return '排队中';
	}

	/** 队列摘要：只统计真实状态，不把「排队中」算进完成数。 */
	function queueSummary(tasks) {
		const list = Array.isArray(tasks) ? tasks : [];
		const out = { total: list.length, active: 0, completed: 0, failed: 0, paused: 0 };
		list.forEach(t => {
			const s = String((t && t.status) || '').toLowerCase();
			if (ACTIVE_TASK_STATUS.includes(s)) out.active++;
			else if (s === 'completed') out.completed++;
			else if (s === 'failed') out.failed++;
			else if (s === 'paused') out.paused++;
		});
		return out;
	}

	/**
	 * 队列任务聚合：版本下载 + 内容安装。
	 * 「下载队列」在界面上是同一栏，两套接口的数据必须由**这一个**函数聚合，
	 * 否则摘要与行会各算一套、计数与行数对不上（F-A 回归）。
	 */
	function queueTasksOf(downloads, contentTasks) {
		const a = Array.isArray(downloads) ? downloads : [];
		const b = Array.isArray(contentTasks) ? contentTasks : [];
		return a.concat(b);
	}

	/** 摘要聚合：与队列行完全同源，`total` 恒等于行数。 */
	function queueSummaryOf(downloads, contentTasks) {
		return queueSummary(queueTasksOf(downloads, contentTasks));
	}

	/** 任务进度文本：百分比 + 已下载/总量（接口缺字节时只给百分比）。 */
	function taskProgressText(task) {
		const t = task || {};
		const pct = Math.max(0, Math.min(100, Math.round(Number(t.progress) || 0)));
		const total = Number(t.totalBytes) || 0;
		const done = Number(t.downloadedBytes) || 0;
		if (total > 0) return pct + '% · ' + formatBytes(done) + ' / ' + formatBytes(total);
		return pct + '%';
	}

	function formatPlaytime(seconds) {
		const s = Math.max(0, Math.floor(Number(seconds) || 0));
		if (s < 60) return s + ' 秒';
		const m = Math.floor(s / 60);
		if (m < 60) return m + ' 分';
		const h = Math.floor(m / 60);
		const rest = m % 60;
		return rest ? h + ' 小时 ' + rest + ' 分' : h + ' 小时';
	}

	/** 会话时长（秒）：startedAt/endAt 都是 ISO 字符串；缺 end 视为 0（未结束不猜）。 */
	function sessionSeconds(session) {
		const start = Date.parse(String((session && session.startedAt) || ''));
		const end = Date.parse(String((session && session.endedAt) || ''));
		if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
		return Math.round((end - start) / 1000);
	}

	function dayKey(iso) {
		const t = Date.parse(String(iso || ''));
		if (!Number.isFinite(t)) return '';
		const d = new Date(t);
		const mm = String(d.getMonth() + 1).padStart(2, '0');
		const dd = String(d.getDate()).padStart(2, '0');
		return `${d.getFullYear()}-${mm}-${dd}`;
	}

	/** 柱高：把数值序列映射成 4%–100% 的 CSS 高度（全 0 时全给 4%，不画假峰）。 */
	function barHeights(values) {
		const list = Array.isArray(values) ? values.map(v => Math.max(0, Number(v) || 0)) : [];
		const max = Math.max.apply(null, list.concat([0]));
		if (!list.length || max <= 0) return list.map(() => 4);
		return list.map(v => Math.max(4, Math.round((v / max) * 100)));
	}

	/**
	 * 统计聚合：总时长 / 次数 / 日均 / 最近一次 / 近 7 日柱图 / 实例排行 / 最近会话。
	 * 日均按「首次到最近一次会话的跨度天数」算（无会话时为 1 天），不夸大成 30 天平均。
	 */
	function aggregatePlaytime(stats) {
		const s = stats || {};
		const totalSeconds = Math.max(0, Math.floor(Number(s.totalPlaySeconds) || 0));
		const playCount = Math.max(0, Math.floor(Number(s.totalPlayCount) || 0));
		const sessions = (Array.isArray(s.sessions) ? s.sessions : [])
			.map(x => Object.assign({}, x, { seconds: sessionSeconds(x), day: dayKey(x && x.startedAt) }))
			.sort((a, b) => Date.parse(String(b.startedAt || '')) - Date.parse(String(a.startedAt || '')))
			.filter(x => Number.isFinite(Date.parse(String(x.startedAt || ''))));

		const times = sessions.map(x => Date.parse(String(x.startedAt || '')));
		const spanDays = times.length > 1
			? Math.max(1, Math.ceil((times[0] - times[times.length - 1]) / 86400000))
			: 1;
		const dailySeconds = Math.round(totalSeconds / spanDays);

		const series = [];
		const today = new Date();
		for (let i = 6; i >= 0; i--) {
			const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
			const mm = String(d.getMonth() + 1).padStart(2, '0');
			const dd = String(d.getDate()).padStart(2, '0');
			series.push({ day: `${d.getFullYear()}-${mm}-${dd}`, label: mm + '-' + dd, seconds: 0 });
		}
		sessions.forEach(x => {
			const hit = series.find(b => b.day === x.day);
			if (hit) hit.seconds += x.seconds;
		});
		const heights = barHeights(series.map(b => b.seconds));

		const perInstance = (Array.isArray(s.perInstance) ? s.perInstance : [])
			.map(x => ({
				id: String((x && x.id) || ''),
				name: String((x && x.name) || '未命名实例'),
				playCount: Math.max(0, Math.floor(Number(x && x.playCount) || 0)),
				seconds: Math.max(0, Math.floor(Number(x && x.totalPlaySeconds) || 0)),
			}))
			.sort((a, b) => b.seconds - a.seconds);

		return {
			totalSeconds,
			playCount,
			spanDays,
			dailySeconds,
			lastSession: sessions[0] ? {
				instanceName: String(sessions[0].instanceName || ''),
				startedAt: String(sessions[0].startedAt || ''),
				seconds: sessions[0].seconds,
			} : null,
			bars: series.map((b, i) => ({ day: b.day, label: b.label, seconds: b.seconds, height: heights[i] })),
			perInstance,
			sessions: sessions.slice(0, 12),
		};
	}

	/**
	 * 实例「最近动态」= 真实历史会话（Issue #7 #12）。
	 * 数据源：实例自身的 totalPlaySeconds / lastPlayedTs（lastLaunchTime）＋统计接口 sessions（按 instanceId 过滤）。
	 * 从未启动过的实例 hasHistory=false：界面显示空态，**绝不**把「当前选中实例」伪装成「上次游玩」。
	 * now 只用于「本周」窗口（周一 00:00 起，本地时区），便于离线断言。
	 */
	function instanceHistory(inst, sessions, now) {
		const i = inst || {};
		const totalSeconds = Math.max(0, Math.floor(Number(i.totalPlaySeconds) || 0));
		const lastPlayedTs = normalizeTimestamp(i.lastPlayedTs != null ? i.lastPlayedTs : i.lastLaunchTime);
		const list = (Array.isArray(sessions) ? sessions : [])
			.filter(x => x && String(x.instanceId || '') === String(i.id || ''))
			.map(x => ({
				instanceId: String(x.instanceId || ''),
				instanceName: String(x.instanceName || ''),
				startedAt: String(x.startedAt || ''),
				seconds: sessionSeconds(x),
			}))
			.filter(x => Number.isFinite(Date.parse(x.startedAt)))
			.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
		const ref = now == null ? new Date() : new Date(now);
		const weekStart = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - ((ref.getDay() + 6) % 7));
		const inWeek = list.filter(x => Date.parse(x.startedAt) >= weekStart.getTime());
		return {
			hasHistory: lastPlayedTs > 0 || totalSeconds > 0 || list.length > 0,
			totalSeconds,
			lastPlayedTs,
			weekSeconds: inWeek.reduce((n, x) => n + x.seconds, 0),
			weekSessions: inWeek.length,
			sessionCount: list.length,
			recent: list.slice(0, 3),
		};
	}

	const SETTINGS_GROUPS = Object.freeze([
		{ key: 'appearance', label: '外观', desc: '明暗模式、强调色与跟随系统' },
		{ key: 'account', label: '账号', desc: '玩家名与登录账户' },
		{ key: 'download', label: '下载', desc: '下载源与镜像' },
		{ key: 'performance', label: '性能', desc: '内存、窗口与启动行为' },
		{ key: 'network', label: '网络', desc: '代理与新闻连接兼容' },
		{ key: 'update', label: '更新', desc: '启动器更新检查' },
		{ key: 'about', label: '关于', desc: '版本、目录与运行环境' },
	]);

	function settingsGroups() {
		// 「外观」必须是第一项（需求：默认「跟随系统」是设置页的入口）。
		return SETTINGS_GROUPS.map(g => ({ key: g.key, label: g.label, desc: g.desc }));
	}

	function settingsGroupLabel(key) {
		const hit = SETTINGS_GROUPS.find(g => g.key === String(key || ''));
		return hit ? hit.label : '外观';
	}

	/**
	 * 分组 → `POST /api/config` 补丁：只带该分组真实拥有的字段，
	 * 不把其它分组的键混进来（避免一次保存悄悄改掉未展示的设置）。
	 */
	function settingsPatchFor(group, draft, config) {
		const d = draft || {};
		const c = config || {};
		if (group === 'account') {
			const name = String(d.playerName == null ? (c.playerName || '') : d.playerName).trim();
			return name ? { playerName: name } : {};
		}
		if (group === 'download') {
			const patch = { useMirror: d.useMirror == null ? !!c.useMirror : !!d.useMirror };
			// 2026-12-27：CurseForge Key 与百度翻译密钥同一口径 —— 只有真填了才写入，
			// 留空表示"保持不变"（清除走设置页的显式「清除」按钮，不靠空串覆盖）。
			const cfKey = typeof d.curseForgeApiKey === 'string' ? d.curseForgeApiKey.trim() : '';
			if (cfKey) patch.curseForgeApiKey = cfKey;
			return patch;
		}
		if (group === 'performance') {
			const auto = d.useAutoMemory == null ? !!c.useAutoMemory : !!d.useAutoMemory;
			const patch = {
				useAutoMemory: auto,
				windowWidth: Number(d.windowWidth == null ? c.windowWidth : d.windowWidth) || 1280,
				windowHeight: Number(d.windowHeight == null ? c.windowHeight : d.windowHeight) || 720,
				minimizeOnLaunch: d.minimizeOnLaunch == null ? !!c.minimizeOnLaunch : !!d.minimizeOnLaunch,
				autoCloseOnExit: d.autoCloseOnExit == null ? !!c.autoCloseOnExit : !!d.autoCloseOnExit,
			};
			if (!auto) {
				const mb = Number(d.maxMemoryMb == null ? c.maxMemoryMb : d.maxMemoryMb);
				patch.maxMemoryMb = Math.min(MEMORY_MAX_MB, Math.max(MEMORY_MIN_MB, Math.round(mb || 4096)));
			}
			return patch;
		}
		if (group === 'network') {
			const provider = String(d.translationProvider == null ? (c.translationProvider || 'glossary') : d.translationProvider).trim().toLowerCase() === 'baidu'
				? 'baidu'
				: 'glossary';
			const patch = {
				proxyEnabled: d.proxyEnabled == null ? !!c.proxyEnabled : !!d.proxyEnabled,
				proxyHost: String(d.proxyHost == null ? (c.proxyHost || '') : d.proxyHost).trim(),
				proxyPort: Math.max(0, Math.min(65535, Math.round(Number(d.proxyPort == null ? c.proxyPort : d.proxyPort) || 0))),
				newsFakeIpCompat: d.newsFakeIpCompat == null ? !!c.newsFakeIpCompat : !!d.newsFakeIpCompat,
				translationEnabled: d.translationEnabled == null ? (c.translationEnabled !== false) : !!d.translationEnabled,
				translationProvider: provider,
				translationAppId: String(d.translationAppId == null ? (c.translationAppId || '') : d.translationAppId).trim(),
			};
			const apiKey = typeof d.translationApiKey === 'string' ? d.translationApiKey.trim() : '';
			if (apiKey) patch.translationApiKey = apiKey;
			return patch;
		}
		if (group === 'appearance') {
			// v1.6.5：草稿里没有主题态（空对象调用）时不写配置 —— 「只带本组真实拥有的字段」这条契约不变；
			// 真正的保存路径由 saveGlobalSettings 先把 STATE.themeOverride 并入草稿再进来。
			if (!d.appearance || typeof d.appearance !== 'object') return {};
			return { appearance: appearancePatchFromOverride(d.appearance) };
		}
		if (group === 'update') {
			return { minimizeOnLaunch: d.minimizeOnLaunch == null ? !!c.minimizeOnLaunch : !!d.minimizeOnLaunch };
		}
		return {};
	}

	/** 外观分组的主题模式归一：跟随系统是默认值，锁定深浅才进 custom。 */
	function themeModeState(override) {
		const o = override || {};
		const isSystem = String(o.mode || 'system') !== 'custom';
		const variant = isSystem ? null : (o.variant === 'light' ? 'light' : 'dark');
		return { system: isSystem, variant, accent: (o.accent && String(o.accent)) || null };
	}

	const APPEARANCE_MODES = ['system', 'light', 'dark'];

	/** 强调色归一：非法值返回 null（读配置时按「无强调色」处理，绝不抛异常）。 */
	function appearanceAccent(value) {
		const raw = String(value == null ? '' : value).trim();
		const hex = raw.charAt(0) === '#' ? raw.slice(1) : raw;
		return /^[0-9a-fA-F]{6}$/.test(hex) ? '#' + hex.toUpperCase() : null;
	}

	/**
	 * 配置里的 appearance → 主题覆盖态（v1.6.5 冷启动恢复的唯一入口）。
	 *
	 * 缺字段（旧 config.json）、appearance 为 null / 非对象、mode 非法、accent 非法 —— 一律回落
	 * 「跟随系统 + 无强调色」且不抛错：配置脏只能让外观回默认，不许让首屏白屏。
	 */
	function appearanceOverrideFromConfig(config) {
		const cfg = config && typeof config === 'object' ? config : {};
		const appearance = cfg.appearance && typeof cfg.appearance === 'object' ? cfg.appearance : {};
		const rawMode = String(appearance.mode == null ? '' : appearance.mode).trim().toLowerCase();
		const mode = APPEARANCE_MODES.indexOf(rawMode) >= 0 ? rawMode : 'system';
		if (mode === 'system') return { mode: 'system', variant: null, accent: null };
		return { mode: 'custom', variant: mode, accent: appearanceAccent(appearance.accent) };
	}

	/** 主题覆盖态 → 写回配置的 appearance（跟随系统时不带 variant、也不带强调色）。 */
	function appearancePatchFromOverride(override) {
		const state = themeModeState(override);
		if (state.system) return { mode: 'system', accent: null };
		return { mode: state.variant, accent: appearanceAccent(state.accent) };
	}

	/** 当前覆盖态是否已经落盘（决定胶囊文案是「自定义预览」还是「外观：…（已保存）」）。 */
	function appearanceMatchesConfig(override, config) {
		const current = themeModeState(override);
		const saved = themeModeState(appearanceOverrideFromConfig(config));
		return saved.system === current.system
			&& saved.variant === current.variant
			&& appearanceAccent(saved.accent) === appearanceAccent(current.accent);
	}

	/**
	 * 主题胶囊文案（v1.6.5）：跟随系统 = 「跟随系统」；锁定深浅但未落盘 = 「自定义预览 · 浅色」；
	 * 已随配置落盘 = 「外观：浅色（已保存）」。三种状态必须彼此可区分，否则用户分不清「看到的是预览还是已保存」。
	 */
	function themePillLabel(override, config) {
		const current = themeModeState(override);
		if (current.system) return '跟随系统';
		const variantLabel = current.variant === 'light' ? '浅色' : '深色';
		return appearanceMatchesConfig(override, config)
			? '外观：' + variantLabel + '（已保存）'
			: '自定义预览 · ' + variantLabel;
	}

	/** 皮肤颜色板归一（接口/账户缺字段时给中性兜底色，不编造具体皮肤配色）。 */
	function skinPaletteColors(colors) {
		const c = colors || {};
		return {
			head: String(c.head || '#9EA4B0'),
			body: String(c.body || '#6D7482'),
			arm: String(c.arm || c.body || '#6D7482'),
			leg: String(c.leg || '#525866'),
		};
	}

	function skinModelNormalize(model) {
		return String(model || '').toLowerCase() === 'slim' ? 'slim' : 'classic';
	}

	/**
	 * 视图挂载 registry（t23）：首屏只物化当前视图，其余按访问懒建；切回复用同一节点。
	 * 每条记录 { id, el, mounted, mounts }；ensure 只在首次调用 createEl，
	 * 之后返回同一 entry（不重复创建）；markMounted 记录已挂载状态供断言/诊断。
	 * 纯函数工厂，不碰 DOM，便于 node:test 直接断言「切回不重复创建」。
	 */
	function createViewRegistry() {
		const entries = new Map();
		const keyOf = id => String(id);
		function ensure(id, createEl) {
			const key = keyOf(id);
			let entry = entries.get(key);
			if (!entry) {
				entry = {
					id: key,
					el: typeof createEl === 'function' ? createEl(key) : null,
					mounted: false,
					mounts: 0,
				};
				entries.set(key, entry);
			}
			entry.mounts += 1;
			return entry;
		}
		return {
			ensure,
			has: id => entries.has(keyOf(id)),
			get: id => entries.get(keyOf(id)) || null,
			markMounted(id, el) {
				const entry = ensure(id, () => el || null);
				entry.el = el || entry.el;
				entry.mounted = true;
				return entry;
			},
			markHidden: id => {
				const entry = entries.get(keyOf(id));
				if (entry) entry.mounted = false;
				return entry || null;
			},
			isMounted: id => {
				const entry = entries.get(keyOf(id));
				return !!(entry && entry.mounted);
			},
			mountedIds: () => Array.from(entries.values()).filter(e => e.mounted).map(e => e.id),
			ids: () => Array.from(entries.keys()),
			mounts: id => {
				const entry = entries.get(keyOf(id));
				return entry ? entry.mounts : 0;
			},
			size: () => entries.size,
			reset: () => entries.clear(),
		};
	}

	/** 资讯元信息行：来源 / 缓存状态 / 校验时间，全部来自接口 meta。 */
	function newsMetaText(meta) {
		const m = meta || {};
		const source = String(m.source || '').trim();
		const stateLabel = m.isStale || String(m.state || '') === 'cached' ? '本地缓存' : '在线';
		const at = String(m.validatedAt || m.fetchedAt || '');
		const atText = at ? at.replace('T', ' ').slice(0, 16) : '';
		return [source || '未知来源', stateLabel, atText].filter(Boolean).join(' · ');
	}

	function newsSummary(item) {
		const it = item || {};
		return {
			id: String(it.id || ''),
			title: String(it.title || '无标题'),
			date: String(it.date || '').slice(0, 10),
			category: String(it.category || ''),
			text: String(it.text || ''),
			linkOk: !!it.linkOk,
			linkId: it.linkId == null ? null : String(it.linkId),
		};
	}

	/* ---------------- t80：列表选中原地更新 + 必须重建时的滚动位置保存与恢复 ---------------- */

	/** 重建舞台时需要保存/恢复滚动位置的稳定容器清单（禁止用 scrollIntoView：它会把列表强行拉到目标行，破坏用户阅读位置）。 */
	const SCROLL_PRESERVE_SELECTORS = Object.freeze([
		'#v2ContentList',
		'#v2ContentDetail',
		'.v2-content-detail-body',
		'.v2-table-wrap',
		'.v2-skin-controls',
		'#v2SkinList',
		'#v2SkinCapes',
		'.v2-set-detail',
		'.v2-log-box',
		'.v2-tab-body',
	]);

	/** 原地同步列表行的选中类与 aria-selected，不重建 DOM、不动 scrollTop。 */
	function syncRowSelection(rows, isSelected) {
		const list = Array.isArray(rows) ? rows : Array.from(rows || []);
		let matched = 0;
		for (let i = 0; i < list.length; i++) {
			const el = list[i];
			if (!el) continue;
			const on = !!isSelected(el, i);
			if (on) matched++;
			if (el.classList && typeof el.classList.toggle === 'function') {
				el.classList.toggle('is-selected', on);
			}
			if (typeof el.setAttribute === 'function') {
				el.setAttribute('aria-selected', on ? 'true' : 'false');
			}
		}
		return matched;
	}

	/** 重建前快照容器内各滚动区域的 scrollTop/scrollLeft（按 selector + 同类序号定位）。 */
	function captureScrollMap(root, selectors) {
		const snap = { rootTop: 0, rootLeft: 0, entries: [] };
		if (!root) return snap;
		snap.rootTop = Number(root.scrollTop) || 0;
		snap.rootLeft = Number(root.scrollLeft) || 0;
		const list = Array.isArray(selectors) && selectors.length ? selectors : SCROLL_PRESERVE_SELECTORS;
		if (typeof root.querySelectorAll !== 'function') return snap;
		for (const sel of list) {
			const nodes = Array.from(root.querySelectorAll(sel));
			for (let idx = 0; idx < nodes.length; idx++) {
				const top = Number(nodes[idx].scrollTop) || 0;
				const left = Number(nodes[idx].scrollLeft) || 0;
				if (top > 0 || left > 0) {
					snap.entries.push({ sel, idx, top, left });
				}
			}
		}
		return snap;
	}

	/** 重建后原像素恢复各滚动区域的 scrollTop/scrollLeft（绝不调用 scrollIntoView：它会把列表强行拉到目标行，破坏用户阅读位置）。 */
	function restoreScrollMap(root, snap) {
		if (!root || !snap) return 0;
		let restored = 0;
		if (snap.rootTop > 0) { root.scrollTop = snap.rootTop; restored++; }
		if (snap.rootLeft > 0) { root.scrollLeft = snap.rootLeft; }
		if (!Array.isArray(snap.entries) || typeof root.querySelectorAll !== 'function') return restored;
		for (const entry of snap.entries) {
			const nodes = root.querySelectorAll(entry.sel);
			const node = nodes && nodes[entry.idx];
			if (!node) continue;
			node.scrollTop = entry.top;
			if (entry.left > 0) node.scrollLeft = entry.left;
			restored++;
		}
		return restored;
	}

	/* ================= R1 首次启动黄金路径（零实例）纯函数 =================
	 * 三步引导：账号 → 版本 → 安装并启动。这里只做可判定的纯规则
	 * （默认版本、实体名、任务状态/摘要），不碰 DOM、不发起请求。
	 * ==================================================================== */
	const GOLDEN_STEPS = Object.freeze([
		Object.freeze({ id: 1, key: 'account', label: '账号' }),
		Object.freeze({ id: 2, key: 'version', label: '版本' }),
		Object.freeze({ id: 3, key: 'install', label: '安装并启动' }),
	]);

	const GOLDEN_LOADERS = Object.freeze([
		Object.freeze({ value: 'Vanilla', label: '原版（Vanilla）' }),
		Object.freeze({ value: 'Fabric', label: 'Fabric' }),
		Object.freeze({ value: 'Forge', label: 'Forge' }),
		Object.freeze({ value: 'NeoForge', label: 'NeoForge' }),
		Object.freeze({ value: 'Quilt', label: 'Quilt' }),
	]);

	/** 只保留正式版（排除 snapshot），保持后端返回顺序（最新在前）。 */
	function goldenReleaseList(versions) {
		const list = Array.isArray(versions) ? versions : [];
		return list.filter(v => v && v.id && String(v.type || 'release') !== 'snapshot');
	}

	/** 默认选中最新正式版；没有正式版时回退空串。 */
	function goldenDefaultVersion(versions) {
		const releases = goldenReleaseList(versions);
		return releases.length ? String(releases[0].id) : '';
	}

	/** 新实例的默认可读名称（版本为空时用「我的世界」）。 */
	function goldenInstanceName(version) {
		const v = String(version == null ? '' : version).trim();
		return v ? '我的世界 ' + v : '我的世界';
	}

	function goldenLoaderLabel(value) {
		const hit = GOLDEN_LOADERS.find(item => item.value === String(value || ''));
		return hit ? hit.label : '原版（Vanilla）';
	}

	/** 把下载任务状态归并为黄金路径可用的四类阶段。 */
	function goldenTaskPhase(task) {
		if (!task) return 'waiting';
		const status = String(task.status || '');
		if (status === 'completed') return 'done';
		if (status === 'failed') return 'failed';
		if (status === 'paused') return 'paused';
		if (status === 'downloading' || status === 'queued' || status === 'running' || status === 'pending') return 'active';
		return 'waiting';
	}

	function goldenTaskPercent(task) {
		const raw = Number(task && task.progress);
		if (!Number.isFinite(raw)) return 0;
		return Math.min(100, Math.max(0, Math.round(raw)));
	}

	/** 第三步进度行文本：阶段 + 百分比 + 已下载/总量 + 速率（缺字段不编造）。 */
	function goldenTaskSummary(task) {
		const phase = goldenTaskPhase(task);
		if (phase === 'waiting') return '正在排队，等待下载任务…';
		if (phase === 'done') return '下载完成，正在收尾…';
		if (phase === 'failed') {
			const reason = task && (task.message || task.statusLabel);
			return '安装失败：' + (reason ? String(reason) : '下载任务未完成');
		}
		const parts = [(phase === 'paused' ? '已暂停' : '下载中') + ' ' + goldenTaskPercent(task) + '%'];
		if (task && Number(task.totalBytes) > 0) {
			parts.push(formatBytes(Number(task.downloadedBytes) || 0) + ' / ' + formatBytes(Number(task.totalBytes)));
		}
		if (task && Number(task.bytesPerSecond) > 0) parts.push(formatBytes(Number(task.bytesPerSecond)) + '/s');
		return parts.join(' · ');
	}

	/* ================= R4 / W1-3：可解释错误目录（与 C# SupportErrorCatalog 对齐） =================
	 * 只做本地规则归类：可能原因 + 至多两个恢复动作。supportErrorForText 只读文本，
	 * 无法识别时返回 null，绝不硬猜错误码。
	 * ============================================================================================== */
	const SUPPORT_ERRORS = Object.freeze([
		Object.freeze({
			code: 'PG-NET-429', family: 'network', title: '请求被下载源限流（HTTP 429）',
			summary: '下载源认为请求过于频繁，稍后重试或切换可用源通常可以恢复。',
			causes: Object.freeze(['短时间请求过于频繁', '共用出口 IP 被限流', '镜像站限速']),
			actions: Object.freeze([Object.freeze({ key: 'retry', label: '稍后重试' }), Object.freeze({ key: 'switch-source', label: '切换下载源' })]),
			retryable: true, pattern: /(?:^|\D)429(?:\D|$)|too many requests|请求(?:过于|太)频繁|被限流/i,
		}),
		Object.freeze({
			code: 'PG-NET-002', family: 'network', title: '连接或下载超时',
			summary: '限定时间内没有收到完整响应；常见于网络抖动、代理不稳定或上游拥塞。',
			causes: Object.freeze(['网络抖动或链路不稳定', '代理或加速器延迟过高', '上游服务响应慢']),
			actions: Object.freeze([Object.freeze({ key: 'retry', label: '重试当前操作' }), Object.freeze({ key: 'switch-source', label: '切换下载源' })]),
			retryable: true, pattern: /timed?\s*out|time[-\s]?out|超时/i,
		}),
		Object.freeze({
			code: 'PG-AUTH-001', family: 'auth', title: '登录状态过期或无效',
			summary: '当前启动身份无法继续使用（令牌过期、被撤销或系统时间偏差过大）；存档与设置不受影响。',
			causes: Object.freeze(['刷新令牌已过期或被撤销', '系统时间偏差过大', '账号在别处改密或注销']),
			actions: Object.freeze([Object.freeze({ key: 'relogin', label: '重新登录' }), Object.freeze({ key: 'refresh-session', label: '刷新会话' })]),
			retryable: true, pattern: /invalid\s*session|unauthori[sz]ed|token\s*(?:expired|invalid)|登录(?:已)?过期|令牌(?:已)?过期|(?:^|\D)401(?:\D|$)/i,
		}),
		Object.freeze({
			code: 'PG-MEM-001', family: 'memory', title: '内存不足',
			summary: '系统无法为游戏或当前操作分配足够内存；可能是分配上限过高或同时运行的进程太多。',
			causes: Object.freeze(['实例分配内存超过可用物理内存', '其它程序占用大量内存', '系统虚拟内存被禁用或耗尽']),
			actions: Object.freeze([Object.freeze({ key: 'lower-memory', label: '降低内存分配' }), Object.freeze({ key: 'close-apps', label: '关闭其它程序后重试' })]),
			retryable: true, pattern: /outofmemoryerror|java\.lang\.outofmemory|could not reserve enough space|内存不足|unable to create native thread/i,
		}),
		Object.freeze({
			code: 'PG-JAVA-002', family: 'java', title: 'Java 版本不匹配',
			summary: '所选版本要求更高的 Java，而当前指向的 Java 版本过旧或不符合要求。',
			causes: Object.freeze(['游戏版本要求更高版本的 Java', '手动指定的 Java 是旧版本', '多个 Java 共存时选错了一个']),
			actions: Object.freeze([Object.freeze({ key: 'pick-java', label: '切换 Java 版本' }), Object.freeze({ key: 'auto-install-java', label: '安装推荐 Java' })]),
			retryable: true, pattern: /unsupportedclassversionerror|requires\s+java|java.*version.*(?:mismatch|not supported)|java\s*版本(?:不匹配|过低|过旧)/i,
		}),
		Object.freeze({
			code: 'PG-JAVA-001', family: 'java', title: '未找到可用的 Java',
			summary: '启动或安装需要一个可用的 Java 运行时，但当前机器没有检测到。',
			causes: Object.freeze(['未安装 Java', 'Java 路径已失效', '只装了 JRE 但被手动路径覆盖为无效文件']),
			actions: Object.freeze([Object.freeze({ key: 'auto-install-java', label: '安装推荐 Java' }), Object.freeze({ key: 'pick-java', label: '手动选择 Java' })]),
			retryable: true, pattern: /java(?:\.exe)?\s*(?:not\s*found|missing)|未找到.*java|找不到.*java|no\s+java\s+runtime/i,
		}),
		Object.freeze({
			code: 'PG-MOD-001', family: 'mods', title: '模组冲突或缺少前置',
			summary: '游戏在加载模组时失败，通常是缺少前置、模组与游戏/加载器版本不匹配，或多个模组互相冲突。',
			causes: Object.freeze(['缺少前置模组或前置版本过旧', '模组与当前加载器/游戏版本不兼容', '两个模组修改了同一机制']),
			actions: Object.freeze([Object.freeze({ key: 'inspect-mods', label: '检查模组列表' }), Object.freeze({ key: 'bisect', label: '启动二分定位' })]),
			retryable: false, pattern: /incompatible\s+mod|mod\s+(?:conflict|loading)\s+error|missing\s+or\s+unsupported|缺少前置|模组冲突|mod\s+resolution\s+error|ClassNotFoundException|NoClassDefFoundError/i,
		}),
		Object.freeze({
			code: 'PG-FILE-001', family: 'filesystem', title: '文件被其他程序占用',
			summary: '目标文件正被游戏、安全软件或资源管理器等进程使用，无法写入或替换。',
			causes: Object.freeze(['游戏或另一次安装仍在运行', '杀毒软件正在扫描', '资源管理器预览占用了文件句柄']),
			actions: Object.freeze([Object.freeze({ key: 'retry', label: '稍后重试' }), Object.freeze({ key: 'restart-app', label: '关闭占用程序后重启启动器' })]),
			retryable: true, pattern: /being used by another process|process cannot access the file|sharing violation|文件.*被占用|另一个程序正在使用/i,
		}),
		Object.freeze({
			code: 'PG-DISK-001', family: 'filesystem', title: '磁盘空间不足',
			summary: '目标磁盘剩余空间小于本次操作需要的空间；删除部分文件或换一个磁盘通常可以解决。',
			causes: Object.freeze(['下载与解压需要额外空间', '缓存、日志或备份占用过多', '目标盘本身接近写满']),
			actions: Object.freeze([Object.freeze({ key: 'open-storage', label: '查看存储与清理' }), Object.freeze({ key: 'retry', label: '释放空间后重试' })]),
			retryable: true, pattern: /not enough space on the disk|no space left on device|disk\s*(?:is\s*)?full|磁盘空间不足|磁盘已满|insufficient\s+disk/i,
		}),
		Object.freeze({
			code: 'PG-INTEGRITY-001', family: 'integrity', title: '文件完整性校验失败',
			summary: '下载内容或本地文件与预期哈希不一致；可能是下载被截断、写入未完成，或文件被外部程序修改。',
			causes: Object.freeze(['下载截断或镜像返回了错误内容', '磁盘写入不完整', '文件被杀毒/清理工具修改或隔离']),
			actions: Object.freeze([Object.freeze({ key: 'repair-assets', label: '修复游戏文件' }), Object.freeze({ key: 'retry', label: '重试下载' })]),
			retryable: true, pattern: /checksum\s*(?:mismatch|failed)|integrity\s*(?:check\s*)?(?:failed|error)|hash\s*mismatch|哈希(?:校验)?(?:不匹配|失败)|完整性校验失败/i,
		}),
		Object.freeze({
			code: 'PG-WV2-002', family: 'webview2', title: '内置浏览器（WebView2）初始化失败',
			summary: '已检测到 WebView2 Runtime，但内置浏览器初始化仍然失败。',
			causes: Object.freeze(['Runtime 被策略禁用或被占用', 'Runtime 文件损坏', '初始化过程中被其他进程干扰']),
			actions: Object.freeze([Object.freeze({ key: 'retry', label: '关闭占用程序后重试' }), Object.freeze({ key: 'open-download-page', label: '修复或重装 Runtime' })]),
			retryable: true, pattern: /CoreWebView2|WebView2.*(?:failed|error|initiali[sz]e)|WebView2\s*初始化失败/i,
		}),
		Object.freeze({
			code: 'PG-WV2-001', family: 'webview2', title: '缺少 Microsoft Edge WebView2 Runtime',
			summary: '启动器界面依赖 WebView2 Runtime，但本机尚未检测到可用运行时；实例、存档与设置没有被改动。',
			causes: Object.freeze(['系统从未安装 WebView2 Runtime', 'Runtime 被误删或损坏', '固定版路径缺失']),
			actions: Object.freeze([Object.freeze({ key: 'open-download-page', label: '打开官方下载页' }), Object.freeze({ key: 'copy-repair-command', label: '复制修复命令' })]),
			retryable: true, pattern: /webview2\s*(?:runtime)?\s*(?:not\s*found|missing)|未安装.*webview2|缺少.*webview2/i,
		}),
		Object.freeze({
			code: 'PG-NET-001', family: 'network', title: '无法连接下载源或服务',
			summary: '请求没有到达目标服务；可能是网络、DNS、代理或对方临时不可达，而不是游戏文件损坏。',
			causes: Object.freeze(['网络断开或 DNS 解析失败', '代理/加速器配置不适用', '下载源临时不可达']),
			actions: Object.freeze([Object.freeze({ key: 'retry', label: '重试当前操作' }), Object.freeze({ key: 'open-network-settings', label: '检查网络与代理设置' })]),
			retryable: true, pattern: /name or service not known|no such host|unable to resolve|connection refused|network is unreachable|无法连接|网络不可达|远程服务器返回错误/i,
		}),
	]);

	const SUPPORT_FAMILY_LABELS = Object.freeze({
		network: '网络', auth: '账号', java: 'Java', memory: '内存', mods: '模组',
		filesystem: '文件与磁盘', integrity: '文件完整性', webview2: '界面运行时',
	});

	function supportErrorFamilyLabel(family) {
		return SUPPORT_FAMILY_LABELS[String(family || '')] || '其它';
	}

	/** 从日志/异常文本归类到最接近的错误码；没有把握时返回 null。 */
	function supportErrorForText(text) {
		const raw = String(text == null ? '' : text);
		if (!raw.trim()) return null;
		const hit = SUPPORT_ERRORS.find(entry => entry.pattern.test(raw));
		if (!hit) return null;
		return {
			code: hit.code, family: hit.family, title: hit.title, summary: hit.summary,
			causes: hit.causes, actions: hit.actions, retryable: hit.retryable,
		};
	}

	return {
		DISABLED_SUFFIX,
		DEFAULT_PORT,
		MEMORY_MIN_MB,
		MEMORY_MAX_MB,
		WINDOW_MIN_W,
		WINDOW_MAX_W,
		WINDOW_MIN_H,
		WINDOW_MAX_H,
		NAME_MAX,
		isPackEnabled,
		activePackName,
		packDisplayName,
		packTogglePath,
		packToggleBody,
		packToggleNextFileName,
		serverAddressText,
		serverJoinPatch,
		serverOnlineText,
		serverLatencyText,
		formatBytes,
		normalizeTimestamp,
		instanceHistory,
		createViewRegistry,
		isJoinedServer,
		memoryRange,
		memoryGbText,
		validateInstanceDraft,
		errorMap,
		settingsPatch,
		tabState,
		logLines,
		isErrorLogLine,
		firstErrorLine,
		screenshotKey,
		isSafeScreenshotUrl,
		modUpdateLines,
		modUpdateSummary,
		/* Phase 2 六视图 */
		VIEWS,
		CONTENT_SOURCES,
		CONTENT_CATEGORIES,
		CONTENT_LOADERS,
		CONTENT_SORTS,
		CONTENT_VERSION_SCOPES,
		VERSION_TYPES,
		ACTIVE_TASK_STATUS,
		viewList,
		viewLabel,
		contentSourceLabel,
		contentCategoryLabel,
		contentFilters,
		contentLoaderMatches,
		filterContentItems,
		contentDetail,
		contentCoverUrl,
		contentCoverInitial,
		instanceCoverUrl,
		contentDependencyLines,
		contentInstallBody,
		CONTENT_LANG_MODES,
		CONTENT_DESC_TRUNCATE_LEN,
		normalizeContentLangMode,
		truncateText,
		resolveLocalizedContent,
		joinTitleWithOrig,
		classifyDroppedFile,
		dropFilesLabel,
		dropProgress,
		DROP_SUPPORTED_TEXT,
		filterVersions,
		versionTypeLabel,
		downloadNeedsPolling,
		taskStatusLabel,
		queueSummary,
		queueTasksOf,
		queueSummaryOf,
		taskProgressText,
		formatPlaytime,
		sessionSeconds,
		barHeights,
		aggregatePlaytime,
		settingsGroups,
		settingsGroupLabel,
		settingsPatchFor,
		curseForgeKeyState,
		themeModeState,
		appearanceOverrideFromConfig,
		appearancePatchFromOverride,
		appearanceMatchesConfig,
		themePillLabel,
		skinPaletteColors,
		skinModelNormalize,
		newsMetaText,
		newsSummary,
		SCROLL_PRESERVE_SELECTORS,
		syncRowSelection,
		captureScrollMap,
		restoreScrollMap,
		GOLDEN_STEPS,
		GOLDEN_LOADERS,
		goldenReleaseList,
		goldenDefaultVersion,
		goldenInstanceName,
		goldenLoaderLabel,
		goldenTaskPhase,
		goldenTaskPercent,
		goldenTaskSummary,
		SUPPORT_ERRORS,
		supportErrorFamilyLabel,
		supportErrorForText,
	};
});
