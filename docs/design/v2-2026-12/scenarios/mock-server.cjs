#!/usr/bin/env node
/*
 * Phase 1 烟雾场景配套 mock 服（零依赖）：为 ui/v2.html 提供静态文件 + 本机 /api/* mock。
 * 只服务于 scripts/ui-smoke.mjs 的 phase1.json 场景；数据形状与 ui/js/api-mock.js 同构。
 * 截图接口只返回 1×1 PNG fixture（与 api-mock.js 的既有 mock 做法一致），不伪造游戏截图。
 *
 * 用法（仓库根或任意目录均可，UI 根按脚本位置解析）：
 *   node docs/design/v2-2026-12/scenarios/mock-server.cjs 4199
 * 注意：mock 状态在进程内存里；重复跑 dark 场景（会重命名实例）前需重启本服，保证冷启动状态。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const UI_ROOT = path.resolve(__dirname, '..', '..', '..', '..', 'ui');
const PORT = Number(process.argv[2] || 4199);
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

const instances = [
	{ id: 'a1', name: 'Fabric 优化包', loaderType: 'Fabric', minecraftVersion: '1.21.1', modsCount: 4, savesCount: 3, maxMemoryMb: 4096, useAutoMemory: true, windowWidth: 1280, windowHeight: 720, serverAddress: '', serverPort: 25565, customJvmArgs: '-XX:+UseG1GC', customGameArgs: '', javaPath: 'C:/Program Files/Java/jdk-21/bin/java.exe' },
	{ id: 'a2', name: 'Forge 生存整合', loaderType: 'Forge', minecraftVersion: '1.20.1', modsCount: 0, savesCount: 1, maxMemoryMb: 6144, useAutoMemory: false, windowWidth: 1600, windowHeight: 900, serverAddress: '', serverPort: 25565, customJvmArgs: '', customGameArgs: '', javaPath: 'C:/Program Files/Java/jdk-17/bin/java.exe' },
	{ id: 'a3', name: 'NeoForge 试验田', loaderType: 'NeoForge', minecraftVersion: '1.21.4', modsCount: 0, savesCount: 0, maxMemoryMb: 8192, useAutoMemory: false, windowWidth: 1920, windowHeight: 1080, serverAddress: '', serverPort: 25565, customJvmArgs: '', customGameArgs: '', javaPath: '' },
	{ id: 'a4', name: '原版 1.21.1', loaderType: 'Vanilla', minecraftVersion: '1.21.1', modsCount: 0, savesCount: 2, maxMemoryMb: 4096, useAutoMemory: true, windowWidth: 1280, windowHeight: 720, serverAddress: '', serverPort: 25565, customJvmArgs: '', customGameArgs: '', javaPath: '' },
];

// 运行态（t4 F1）：/api/game-status 的 runningCount 与 launch/stop 真实联动，
 // lastLaunchTime 作为后端真值供界面计算时长（内存后端不提供 → 界面显示「未取到」）。
let runningInstanceId = null;

const modsByInstance = {
	a1: [
		{ fileName: 'sodium-0.6.8.jar', displayName: 'Sodium', version: '0.6.8', loaderHint: 'Fabric', isEnabled: true, sizeText: '1.4 MB', summary: '现代 OpenGL 渲染优化。', onlineSource: 'Modrinth', hasUpdate: true, latestVersion: '0.6.13' },
		{ fileName: 'iris-1.8.1.jar', displayName: 'Iris Shaders', version: '1.8.1', loaderHint: 'Fabric', isEnabled: true, sizeText: '2.1 MB', summary: '光影加载器。', onlineSource: 'Modrinth', hasUpdate: true, latestVersion: '1.8.5' },
		{ fileName: 'modmenu-13.0.0.jar', displayName: 'Mod Menu', version: '13.0.0', loaderHint: 'Fabric', isEnabled: false, sizeText: '512 KB', summary: '模组菜单。', onlineSource: 'Modrinth' },
		{ fileName: 'continuity-3.0.0.jar', displayName: 'Continuity', version: '3.0.0', loaderHint: 'Fabric', isEnabled: true, sizeText: '318 KB', summary: '连接纹理。', onlineSource: 'Modrinth' },
	],
};

const worlds = [
	{ instanceName: 'Fabric 优化包', folderName: '新世界', displayName: '新世界', lastPlayed: '2026-12-20 21:14', sizeText: '18.4 MB' },
	{ instanceName: 'Fabric 优化包', folderName: '生存在此', displayName: '生存在此', lastPlayed: '2026-12-19 09:02', sizeText: '42.7 MB' },
	{ instanceName: 'Fabric 优化包', folderName: '一个名字特别长的测试世界用于验证省略号收口', displayName: '一个名字特别长的测试世界用于验证省略号收口', lastPlayed: '2026-12-18 22:41', sizeText: '6.2 MB' },
	{ instanceName: '原版 1.21.1', folderName: 'Vanilla World', displayName: 'Vanilla World', lastPlayed: '2026-12-21 11:30', sizeText: '9.1 MB' },
	{ instanceName: '原版 1.21.1', folderName: '第二个世界', displayName: '第二个世界', lastPlayed: '2026-12-17 08:00', sizeText: '3.4 MB' },
];

const servers = [
	{ id: 'srv-1', name: '松光官方服', host: 'mc.pineglow.local', port: 25565, statusText: 'online', motd: 'A Minecraft Server', versionName: '1.21.1', onlinePlayers: 7, maxPlayers: 20, latencyMs: 38, lastCheckedAt: '2026-12-22T06:40:00Z' },
	{ id: 'srv-2', name: 'Hypixel（离线测速）', host: 'mc.hypixel.net', port: 25565, statusText: 'online', motd: 'Hypixel', versionName: '1.21', onlinePlayers: 24000, maxPlayers: 100000, latencyMs: 212, lastCheckedAt: '2026-12-22T06:40:00Z' },
	{ id: 'srv-3', name: '本地联机', host: '192.168.1.20', port: 25570, statusText: 'offline', motd: '', versionName: '未知', onlinePlayers: -1, maxPlayers: 0, latencyMs: -1, lastCheckedAt: '2026-12-22T06:40:00Z' },
];

const packs = {
	resourcepack: [
		{ fileName: 'Pineglow_UI_1.21.zip', displayName: '松光界面包', description: '', packFormat: 34, sizeText: '3.1 MB' },
		{ fileName: 'Faithful_64x.zip', displayName: 'Faithful 64x', description: '', packFormat: 34, sizeText: '12.4 MB', isEnabled: false },
	],
	shader: [
		{ fileName: 'ComplementaryReimagined_r5.3.zip', displayName: 'Complementary Reimagined', sizeText: '18.2 MB' },
		{ fileName: 'BSL_v8.2.zip', displayName: 'BSL', sizeText: '9.8 MB', isEnabled: false },
	],
};

// 停用态在文件名后缀上表达（与 C# 启停接口同构：.zip ↔ .zip.disabled）
function packList(kind) {
	const list = packs[kind === 'shader' ? 'shader' : 'resourcepack'];
	return list.map(p => ({
		fileName: p.isEnabled === false ? p.fileName + '.disabled' : p.fileName,
		displayName: p.displayName,
		description: p.description || '',
		packFormat: p.packFormat || 0,
		sizeText: p.sizeText,
		isEnabled: p.isEnabled !== false,
	}));
}

const screenshotItems = {
	a1: [
		{ fileName: '2026-12-21_20.15.32.png', sizeBytes: 1843200, createdAt: '2026-12-21T20:15:32+08:00', modifiedAt: '2026-12-21T20:15:32+08:00', width: 1920, height: 1080, thumbnailUrl: '/api/instances/a1/screenshots/2026-12-21_20.15.32.png/file?thumb=1', imageUrl: '/api/instances/a1/screenshots/2026-12-21_20.15.32.png/file' },
		{ fileName: '2026-12-20_18.42.10.png', sizeBytes: 962560, createdAt: '2026-12-20T18:42:10+08:00', modifiedAt: '2026-12-20T18:42:10+08:00', width: 1280, height: 720, thumbnailUrl: '/api/instances/a1/screenshots/2026-12-20_18.42.10.png/file?thumb=1', imageUrl: '/api/instances/a1/screenshots/2026-12-20_18.42.10.png/file' },
	],
};

const LOG_TAIL = [
	'[14:20:01] [main/INFO]: Loading Minecraft 1.21.1 with Fabric Loader 0.16.9',
	'[14:20:02] [main/INFO]: Loaded 4 mods (Sodium 0.6.8, Iris 1.8.1, Mod Menu 13.0.0, Continuity 3.0.0)',
	'[14:20:04] [Render thread/INFO]: Backend library: LWJGL version 3.3.3+5',
	'[14:20:09] [Render thread/ERROR]: Could not load shader pack BSL_v8.2.zip',
	'   Caused by: java.nio.file.NoSuchFileException: shaderpacks/BSL_v8.2.zip',
	'[14:20:10] [Render thread/INFO]: Sound engine started (OpenAL Soft)',
];

function json(res, status, body) {
	const text = JSON.stringify(body);
	res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
	res.end(text);
}

function readBody(req) {
	return new Promise(resolve => {
		let data = '';
		req.on('data', c => { data += c; });
		req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { resolve({}); } });
	});
}

function instanceById(id) {
	return instances.find(i => i.id === id) || null;
}

function instanceSummary(inst, selectedId) {
	return Object.assign({}, inst, { lastLaunchTime: inst.lastLaunchTime || 0, gameDirectory: 'D:/games/.minecraft', selected: inst.id === selectedId });
}

function serveStatic(req, res, urlPath) {
	const rel = urlPath === '/' ? 'v2.html' : urlPath.replace(/^\//, '');
	const full = path.join(UI_ROOT, decodeURIComponent(rel.split('?')[0]));
	const root = path.resolve(UI_ROOT);
	if (!path.resolve(full).startsWith(root)) { res.writeHead(403); res.end('forbidden'); return; }
	fs.stat(full, (err, st) => {
		if (err || !st.isFile()) { res.writeHead(404); res.end('not found'); return; }
		const ext = path.extname(full).toLowerCase();
		const type = ext === '.css' ? 'text/css; charset=utf-8'
			: ext === '.js' ? 'text/javascript; charset=utf-8'
				: ext === '.html' ? 'text/html; charset=utf-8'
					: ext === '.png' ? 'image/png' : 'application/octet-stream';
		res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
		fs.createReadStream(full).pipe(res);
	});
}

const server = http.createServer(async (req, res) => {
	const u = new URL(req.url, 'http://127.0.0.1');
	const p = u.pathname;
	if (!p.startsWith('/api/')) { serveStatic(req, res, p); return; }

	// ---- read-only ----
	if (p === '/api/state' && req.method === 'GET') {
		return json(res, 200, {
			version: '2.0.0',
			config: {
				gameDirectory: 'D:/games/.minecraft', javaPath: '', playerName: 'Alex', selectedVersion: '1.21.1',
				maxMemoryMb: 4096, useAutoMemory: true, windowWidth: 1280, windowHeight: 720,
				selectedInstanceId: 'a1', selectedAccountId: 'acc-1', accountMode: 'offline',
				downloadSource: 'official',
			},
			instances: instances.map(i => instanceSummary(i, 'a1')),
			accounts: [{ id: 'acc-1', type: 'offline', userName: 'Alex', uuid: '' }],
			java: [
				{ javaPath: 'C:/Program Files/Java/jdk-21/bin/java.exe', versionMajor: 21, versionText: '21.0.5+11', vendor: 'Eclipse Adoptium', isValid: true },
				{ javaPath: 'C:/Program Files/Java/jdk-17/bin/java.exe', versionMajor: 17, versionText: '17.0.13+11', vendor: 'Eclipse Adoptium', isValid: true },
			],
			systemTheme: { variant: 'dark', accent: '#0078D4', source: 'windows-registry' },
		});
	}
	let routeMatch = null;
	if (p === '/api/game-status' && req.method === 'GET') {
		return json(res, 200, {
			runningCount: runningInstanceId ? 1 : 0,
			lastGameExit: null,
			lastAutoBackup: null,
			exits: [],
			lastEventId: 0,
			autoBackupPending: false,
		});
	}
	routeMatch = /^\/api\/instances\/([^/]+)\/launch$/.exec(p);
	if (routeMatch && req.method === 'POST') {
		const inst = instanceById(routeMatch[1]);
		if (!inst) return json(res, 404, { ok: false, error: '实例不存在' });
		// a3 故意返回失败：供 smoke 断言「启动失败不进入运行态」。
		if (inst.id === 'a3') return json(res, 500, { ok: false, error: '启动失败（mock 故障注入）' });
		runningInstanceId = inst.id;
		inst.lastLaunchTime = Date.now();
		return json(res, 200, { ok: true, pid: 4242, exitEventBase: 0 });
	}
	routeMatch = /^\/api\/instances\/([^/]+)\/stop$/.exec(p);
	if (routeMatch && req.method === 'POST') {
		runningInstanceId = null;
		return json(res, 200, { ok: true, method: 'graceful', pid: 4242 });
	}
	routeMatch = /^\/api\/instances\/([^/]+)\/prelaunch-check$/.exec(p);
	if (routeMatch && req.method === 'GET') {
		return json(res, 200, { ok: true, issues: [], errors: [], warnings: [], javaInstallMajor: 21, maxMemoryMb: 4096 });
	}
	routeMatch = /^\/api\/instances\/([^/]+)\/repair$/.exec(p);
	if (routeMatch && req.method === 'POST') return json(res, 200, { ok: true, versionId: '1.21.1' });
	routeMatch = /^\/api\/instances\/([^/]+)\/duplicate$/.exec(p);
	if (routeMatch && req.method === 'POST') return json(res, 200, { ok: true, instance: instanceSummary(instanceById(routeMatch[1]), 'a1') });
	routeMatch = /^\/api\/instances\/([^/]+)\/delete$/.exec(p);
	if (routeMatch && req.method === 'POST') return json(res, 200, { ok: true });
	routeMatch = /^\/api\/instances\/([^/]+)\/export-script$/.exec(p);
	if (routeMatch && req.method === 'GET') {
		res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': 'attachment; filename="launch.bat"' });
		res.end('@echo off\r\n');
		return;
	}
	if (p === '/api/worlds' && req.method === 'GET') return json(res, 200, { worlds });
	if (p === '/api/servers' && req.method === 'GET') return json(res, 200, { servers });

	let m = /^\/api\/instances\/([^/]+)\/mods$/.exec(p);
	if (m && req.method === 'GET') return json(res, 200, { instanceId: m[1], mods: modsByInstance[m[1]] || [] });

	m = /^\/api\/instances\/([^/]+)\/mods\/updates$/.exec(p);
	if (m && req.method === 'GET') {
		return json(res, 200, {
			ok: true, instanceId: m[1], minecraftVersion: '1.21.1', loader: 'Fabric', checkedCount: 5,
			skipped: {
				noMetadata: 0, upToDate: 2, noDownload: 0, queryFailed: 1, noCompatibleVersion: 0,
				items: [
					{ fileName: 'modmenu-13.0.0.jar', status: 'upToDate', detail: '', retryable: false },
					{ fileName: 'continuity-3.0.0.jar', status: 'queryFailed', detail: 'Modrinth 请求超时', retryable: true },
				],
			},
			candidates: [
				{ fileName: 'sodium-0.6.8.jar', projectId: 'AANobbMI', installedVersionId: 'v1', installedVersionNumber: '0.6.8', latestVersionId: 'v2', latestVersionNumber: '0.6.13', downloadUrl: '', sha1: '', version: { source: 'modrinth', projectId: 'AANobbMI', versionId: 'v2', versionNumber: '0.6.13', fileName: 'sodium-0.6.13.jar', displayName: 'Sodium', changelog: '' } },
				{ fileName: 'iris-1.8.1.jar', projectId: 'YL57xq9U', installedVersionId: 'v1', installedVersionNumber: '1.8.1', latestVersionId: 'v3', latestVersionNumber: '1.8.5', downloadUrl: '', sha1: '', version: { source: 'modrinth', projectId: 'YL57xq9U', versionId: 'v3', versionNumber: '1.8.5', fileName: 'iris-1.8.5.jar', displayName: 'Iris', changelog: '' } },
			],
		});
	}

	m = /^\/api\/instances\/([^/]+)\/(resourcepacks|shaderpacks)$/.exec(p);
	if (m && req.method === 'GET') {
		const kind = m[2] === 'shaderpacks' ? 'shader' : 'resourcepack';
		return json(res, 200, { instanceId: m[1], kind, packs: packList(kind) });
	}

	m = /^\/api\/instances\/([^/]+)\/(resourcepacks|shaderpacks)\/toggle$/.exec(p);
	if (m && req.method === 'POST') {
		const body = await readBody(req);
		const kind = m[2] === 'shaderpacks' ? 'shader' : 'resourcepack';
		const list = packs[kind === 'shader' ? 'shader' : 'resourcepack'];
		const fileName = String(body.fileName || '');
		const base = fileName.replace(/\.disabled$/i, '');
		const entry = list.find(x => x.fileName === base);
		if (!entry) return json(res, 400, { ok: false, error: 'pack_missing', message: '包不存在：' + fileName });
		const wasEnabled = entry.isEnabled !== false;
		entry.isEnabled = !fileName.endsWith('.disabled') ? false : true;
		return json(res, 200, { ok: true, kind, fileName: wasEnabled ? base + '.disabled' : base, isEnabled: !wasEnabled });
	}

	m = /^\/api\/instances\/([^/]+)\/(resourcepacks|shaderpacks)\/open$/.exec(p);
	if (m && req.method === 'POST') return json(res, 200, { ok: true, kind: m[2] === 'shaderpacks' ? 'shader' : 'resourcepack' });

	m = /^\/api\/instances\/([^/]+)\/screenshots$/.exec(p);
	if (m && req.method === 'GET') {
		const items = screenshotItems[m[1]] || [];
		return json(res, 200, { instanceId: m[1], directory: 'D:/games/.minecraft/screenshots', items });
	}
	m = /^\/api\/instances\/([^/]+)\/screenshots\/([^/]+)\/file$/.exec(p);
	if (m && req.method === 'GET') {
		res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
		res.end(PNG_1X1);
		return;
	}
	m = /^\/api\/instances\/([^/]+)\/screenshots\/open$/.exec(p);
	if (m && req.method === 'POST') return json(res, 200, { ok: true, path: 'D:/games/.minecraft/screenshots' });
	m = /^\/api\/instances\/([^/]+)\/screenshots\/delete$/.exec(p);
	if (m && req.method === 'POST') return json(res, 200, { ok: true, deleted: [], failed: [] });

	m = /^\/api\/logs\/tail$/.exec(p);
	if (m && req.method === 'GET') {
		return json(res, 200, { ok: true, source: 'game', exists: true, status: 'ok', fileName: 'latest.log', entries: LOG_TAIL.map(line => ({ line, text: line })), totalScannedLines: LOG_TAIL.length, returnedLines: LOG_TAIL.length });
	}
	if (p === '/api/logs/open' && req.method === 'POST') return json(res, 200, { ok: true, path: 'D:/games/.minecraft/logs' });

	m = /^\/api\/instances\/([^/]+)\/saves\/([^/]+)\/backup$/.exec(p);
	if (m && req.method === 'POST') return json(res, 200, { ok: true, folderName: decodeURIComponent(m[2]), path: 'D:/games/.minecraft/backups/saves' });
	m = /^\/api\/instances\/([^/]+)\/saves\/([^/]+)\/open$/.exec(p);
	if (m && req.method === 'POST') return json(res, 200, { ok: true, path: 'D:/games/.minecraft/saves/' + decodeURIComponent(m[2]) });
	m = /^\/api\/instances\/([^/]+)\/open-directory$/.exec(p);
	if (m && req.method === 'POST') return json(res, 200, { ok: true, path: 'D:/games/.minecraft' });
	m = /^\/api\/instances\/([^/]+)\/pick-java$/.exec(p);
	if (m && req.method === 'POST') {
		return json(res, 200, { ok: true, cancelled: false, java: { path: 'C:/Program Files/Java/jdk-21/bin/java.exe', versionMajor: 21, versionText: '21.0.5+11', vendor: 'Eclipse Adoptium' } });
	}

	// ---- instance settings（与 C# 边界同构：非法值 400 + message） ----
	m = /^\/api\/instances\/([^/]+)\/settings$/.exec(p);
	if (m && req.method === 'POST') {
		const inst = instanceById(m[1]);
		if (!inst) return json(res, 404, { ok: false, message: '实例不存在' });
		const body = await readBody(req);
		const errors = [];
		if (typeof body.name === 'string') {
			const name = body.name.trim();
			if (!name) errors.push('配置名称不能为空。');
			else if (name.length > 80) errors.push('配置名称不能超过 80 个字符。');
			else inst.name = name;
		}
		if (typeof body.maxMemoryMb === 'number' && body.maxMemoryMb !== 0) {
			if (body.maxMemoryMb < 512 || body.maxMemoryMb > 65536) errors.push('内存必须在 512–65536 MB 之间，或设为 0 跟随全局。');
			else inst.maxMemoryMb = body.maxMemoryMb;
		}
		if (typeof body.useAutoMemory === 'boolean') inst.useAutoMemory = body.useAutoMemory;
		if (typeof body.windowWidth === 'number') {
			if (body.windowWidth < 320 || body.windowWidth > 7680) errors.push('窗口宽度必须在 320–7680 之间。');
			else inst.windowWidth = body.windowWidth;
		}
		if (typeof body.windowHeight === 'number') {
			if (body.windowHeight < 240 || body.windowHeight > 4320) errors.push('窗口高度必须在 240–4320 之间。');
			else inst.windowHeight = body.windowHeight;
		}
		if (typeof body.serverAddress === 'string') inst.serverAddress = body.serverAddress.trim();
		if (typeof body.serverPort === 'number' && body.serverPort > 0 && body.serverPort <= 65535) inst.serverPort = body.serverPort;
		if (typeof body.javaPath === 'string') inst.javaPath = body.javaPath;
		if (typeof body.customJvmArgs === 'string') inst.customJvmArgs = body.customJvmArgs;
		if (typeof body.customGameArgs === 'string') inst.customGameArgs = body.customGameArgs;
		if (errors.length) return json(res, 400, { ok: false, message: errors.join(' ') });
		return json(res, 200, { ok: true, instanceId: inst.id, instance: instanceSummary(inst, 'a1') });
	}

	m = /^\/api\/instances\/([^/]+)\/mods\/([^/]+)\/toggle$/.exec(p);
	if (m && req.method === 'POST') {
		const list = modsByInstance[m[1]] || [];
		const mod = list.find(x => x.fileName === decodeURIComponent(m[2]));
		if (mod) mod.isEnabled = !mod.isEnabled;
		return json(res, 200, { ok: !!mod, fileName: mod && mod.fileName, isEnabled: mod && mod.isEnabled });
	}

	if (p === '/api/instances' && req.method === 'GET') return json(res, 200, { instances: instances.map(i => instanceSummary(i, 'a1')), selectedInstanceId: 'a1' });
	if (p === '/api/game-status' && req.method === 'GET') return json(res, 200, { lastGameExit: null, lastAutoBackup: null, exits: [], autoBackupPending: false, lastEventId: 0, runningCount: null });

	json(res, 404, { ok: false, error: 'not_found', message: 'mock 未实现：' + req.method + ' ' + p });
});

server.listen(PORT, '127.0.0.1', () => console.log('mock server on http://127.0.0.1:' + PORT));
