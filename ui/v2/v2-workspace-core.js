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
	};
});
