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
// 模组错误态用例：a2 首次读取失败、第二次成功（验证重试会重新调 getMods 并清空错误）。
let modsFailurePending = true;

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
		// 证据说明：这两个是 1×1 PNG fixture（不是游戏内截图）。尺寸/体积与真实文件一致，
		// 避免卡片元数据（如 1920×1080 / 1.8 MB）与拉伸色块自相矛盾（t7 L2）。
		{ fileName: '2026-12-21_20.15.32.png', sizeBytes: PNG_1X1.length, createdAt: '2026-12-21T20:15:32+08:00', modifiedAt: '2026-12-21T20:15:32+08:00', width: 1, height: 1, thumbnailUrl: '/api/instances/a1/screenshots/2026-12-21_20.15.32.png/file?thumb=1', imageUrl: '/api/instances/a1/screenshots/2026-12-21_20.15.32.png/file' },
		{ fileName: '2026-12-20_18.42.10.png', sizeBytes: PNG_1X1.length, createdAt: '2026-12-20T18:42:10+08:00', modifiedAt: '2026-12-20T18:42:10+08:00', width: 1, height: 1, thumbnailUrl: '/api/instances/a1/screenshots/2026-12-20_18.42.10.png/file?thumb=1', imageUrl: '/api/instances/a1/screenshots/2026-12-20_18.42.10.png/file' },
	],
};

const LOG_TAIL = [
	'[14:20:01] [main/INFO]: Loading Minecraft 1.21.1 with Fabric Loader 0.16.9',
	'[14:20:02] [main/INFO]: Loaded 4 mods (Sodium 0.6.8, Iris 1.8.1, Mod Menu 13.0.0, Continuity 3.0.0)',
	'[14:20:04] [Render thread/INFO]: Backend library: LWJGL version 3.3.3+5',
	'[14:20:09] [Render thread/ERROR]: java.lang.OutOfMemoryError: Java heap space',
	'   Caused by: java.lang.OutOfMemoryError: Java heap space',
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
	return instances.find(i => i.id === id) || goldenInstances.find(i => i.id === id) || null;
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

/* ================= Phase 2 六视图 mock 状态（进程内存，冷启动可复现） =================
 * 数据形状与 ui/js/api.js 的 DTO→视图模型映射同构：字段全部真实可解析，
 * 搜索只给项目摘要（不含上游 URL），资讯不含图片，都不伪造游戏截图。
 * `/api/_mock/flags` 与 `/api/_mock/reset` 只服务场景文件：让三态（错误/空）能被
 * 真实渲染一遍后再断言，并在每个场景开始时把状态复位回冷启动。
 * ============================================================== */
const contentProjects = [
	{ id: 'AANobbMI', title: 'Sodium', desc: '现代渲染引擎优化模组：降低帧时间抖动，显著提升区块构建速度。', author: 'jellysquid3', downloads: 12400000, category: 'mod', source: 'modrinth', versions: ['1.21.1', '1.21.4', '1.20.1'], loaders: ['Fabric'] },
	{ id: 'YL57xq9U', title: 'Iris Shaders', desc: '面向 Sodium 的现代光影加载器，完整兼容主流光影包。', author: 'coderbot', downloads: 8100000, category: 'mod', source: 'modrinth', versions: ['1.21.1', '1.20.1'], loaders: ['Fabric'] },
	{ id: 'LNytG2Hf', title: 'Create', desc: '以机械为主题的模组：齿轮、传送带与自动化生产线。', author: 'simibubi', downloads: 15200000, category: 'mod', source: 'modrinth', versions: ['1.20.1', '1.18.2'], loaders: ['Forge', 'Fabric'] },
	{ id: 'CFCreate01', title: 'Create（CurseForge）', desc: 'CurseForge 上的 Create 项目摘要。', author: 'simibubi', downloads: 9800000, category: 'mod', source: 'curseforge', versions: ['1.20.1'], loaders: ['Forge'] },
	{ id: 'CFJEI0001', title: 'Just Enough Items', desc: '查看物品合成表与用途的经典前置模组。', author: 'mezz', downloads: 21800000, category: 'mod', source: 'curseforge', versions: ['1.20.1', '1.19.2'], loaders: ['Forge'] },
	{ id: 'RPComplementary', title: 'Complementary Shaders', desc: '色彩鲜明、开箱即用的光影包，性能与画质平衡。', author: 'EminGT', downloads: 3600000, category: 'shader', source: 'modrinth', versions: ['1.21.1'], loaders: [] },
	{ id: 'RPFaithful', title: 'Faithful 64x', desc: '保留原版风格的高清纹理资源包。', author: 'FaithfulTeam', downloads: 2100000, category: 'resourcepack', source: 'modrinth', versions: ['1.21.1', '1.20.1'], loaders: [] },
	{ id: 'MPFabulously', title: 'Fabulously Optimized', desc: '开箱即用的客户端优化整合包。', author: 'robotkoer', downloads: 5400000, category: 'modpack', source: 'modrinth', versions: ['1.21.1'], loaders: [] },
	{ id: 'CF0FExplorer', title: 'CurseForge 探索整合包', desc: 'CurseForge 上的探索向整合包摘要。', author: 'cfpacker', downloads: 1200000, category: 'modpack', source: 'curseforge', versions: ['1.20.1'], loaders: ['Forge'] },
	{ id: 'RPBSL00001', title: 'BSL Shaders', desc: '柔和光照与体积云为主的光影包。', author: 'capttatsu', downloads: 2900000, category: 'shader', source: 'modrinth', versions: ['1.21.1', '1.20.1'], loaders: [] },
];

let contentTasks = [];
let downloadTasks = [];
// R1 / W1-2 黄金路径夹具：仅在 mockFlags.goldenPath 为 true 时启用（默认 false，不影响既有场景）。
let goldenInstances = [];
let goldenAccounts = [];
let goldenSeq = 0;
let mockRecoveryCreated = false;
let mockAccountRemoved = false;
function mockAccountFixtures() {
	const a1 = { id: 'acc-1', type: 'offline', userName: 'Alex', uuid: 'a94f5b10-2f8d-4b6e-9c1a-3d7e2f8b5c1d', capes: [], skins: [], session: { state: 'offline_ready', label: '离线可用', summary: '离线账号无需令牌，仅用于本地单人/离线服务器，不代表已登录微软服务。', canLaunchOnline: false, canLaunchOffline: true, canRefresh: false, canRelogin: true, expiresAt: null, nextAction: null } };
	const a2 = { id: 'acc-2', type: 'microsoft', userName: 'Pineglow_Dev', uuid: 'f3c2e9d1-6a7b-4c8d-9e0f-1a2b3c4d5e6f', capes: [], skins: [], session: { state: 'expired_refreshable', label: '会话已过期 · 可刷新', summary: '访问令牌已过期，但刷新凭据仍在；可一键刷新会话或重新登录。', canLaunchOnline: false, canLaunchOffline: true, canRefresh: true, canRelogin: true, expiresAt: null, nextAction: '刷新会话' } };
	return mockAccountRemoved ? [a1] : [a1, a2];
}
let mockFlags = {
	failContent: false, failVersions: false, failDownloads: false,
	failStats: false, failNews: false, failSources: false, failStorage: false, failUpdate: false,
	emptyStats: false, goldenPath: false,
};
let configState = {
	playerName: 'Alex', maxMemoryMb: 4096, useAutoMemory: true,
	windowWidth: 1280, windowHeight: 720,
	useMirror: false, downloadSource: 'official',
	proxyEnabled: false, proxyHost: '', proxyPort: 0,
	newsFakeIpCompat: false, minimizeOnLaunch: false, autoCloseOnExit: false,
};

const statsFixture = {
	totalPlaySeconds: 6 * 3600 + 25 * 60,
	totalPlayCount: 9,
	totalInstances: 4,
	perInstance: [
		{ id: 'a1', name: 'Fabric 优化包', playCount: 5, totalPlaySeconds: 4 * 3600 + 15 * 60, lastLaunch: 1766400000 },
		{ id: 'a2', name: 'Forge 生存整合', playCount: 2, totalPlaySeconds: 1 * 3600 + 40 * 60, lastLaunch: 1766200000 },
		{ id: 'a4', name: '原版 1.21.1', playCount: 1, totalPlaySeconds: 25 * 60, lastLaunch: 1766000000 },
		{ id: 'a3', name: 'NeoForge 试验田', playCount: 1, totalPlaySeconds: 5 * 60, lastLaunch: 1765900000 },
	],
	sessions: [],
};

function rebuildSessions() {
	const now = new Date();
	const rows = [
		{ days: 0, hour: 20, minutes: 95, instanceId: 'a1', instanceName: 'Fabric 优化包' },
		{ days: 1, hour: 19, minutes: 60, instanceId: 'a2', instanceName: 'Forge 生存整合' },
		{ days: 2, hour: 21, minutes: 40, instanceId: 'a1', instanceName: 'Fabric 优化包' },
		{ days: 3, hour: 18, minutes: 25, instanceId: 'a4', instanceName: '原版 1.21.1' },
		{ days: 4, hour: 22, minutes: 5, instanceId: 'a3', instanceName: 'NeoForge 试验田' },
		{ days: 5, hour: 20, minutes: 120, instanceId: 'a1', instanceName: 'Fabric 优化包' },
	];
	statsFixture.sessions = rows.map(row => {
		const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - row.days, row.hour, 0, 0);
		const end = new Date(start.getTime() + row.minutes * 60000);
		return { instanceId: row.instanceId, instanceName: row.instanceName, startedAt: start.toISOString(), endedAt: end.toISOString() };
	});
}

const newsFixture = [
	{ id: 'n1', title: '松光启动器 v2 进入质感强化阶段', category: '发布', date: '2026-12-22', text: '本次更新把实例工作台的七个页签全部接上真实接口，并把其余六个视图迁入同一套中性灰阶与系统主题色 token。\n界面不再使用渐变假图与毛玻璃，所有层深由三档阴影与 1px 发丝边框表达。', imageId: null, link: 'https://example.com/pineglow-v2', linkOk: true, linkId: 'lk-v2' },
	{ id: 'n2', title: '实例页签：光影与资源包改为真实启停', category: '功能', date: '2026-12-20', text: '停用即把 .zip 改名为 .zip.disabled，文件仍留在目录里可随时启用；游戏只会加载 .zip。\n页签内两分组各自请求，一组失败不拖垮另一组。', imageId: null, link: '', linkOk: false, linkId: null },
	{ id: 'n3', title: '下载任务队列改为运行中才轮询', category: '性能', date: '2026-12-18', text: '队列每秒刷新只在存在运行中任务时开启；任务完成后立即停表，空闲时一次请求都不发。\n进度条是确定性的宽度过渡，不使用无限旋转动画。', imageId: null, link: 'https://example.com/queue-polling', linkOk: true, linkId: 'lk-queue' },
	{ id: 'n4', title: '皮肤预览：three 按需加载 + 2D 回退', category: '说明', date: '2026-12-16', text: '打开皮肤视图时先给 2D 预览，再把 three 的加载排到下一帧；加载失败保留 2D 并给出可点击的重试。\n三维预览只在拖拽、缩放、换肤和尺寸变化时渲染一次，没有常驻动画循环。', imageId: null, link: '', linkOk: false, linkId: null },
];

const sourcesFixture = [
	{ key: 'official', name: '官方源', baseUrl: 'https://piston-meta.mojang.com', latencyMs: 38, available: true },
	{ key: 'bmclapi', name: 'BMCLAPI', baseUrl: 'https://bmclapi2.bangbang93.com', latencyMs: 46, available: true },
];

function remoteVersionList() {
	const releases = ['1.21.6', '1.21.5', '1.21.4', '1.21.3', '1.21.1', '1.20.6', '1.20.4', '1.20.1', '1.19.4', '1.18.2', '1.17.1', '1.16.5'];
	const snaps = ['25w10a', '24w41a', '24w33b', '23w45a'];
	const installed = ['1.21.4', '1.20.1'];
	const list = [];
	releases.forEach((id, i) => {
		const d = new Date(Date.UTC(2026, 6, 8 - i * 24));
		list.push({
			id, type: 'release', releaseTime: d.toISOString().slice(0, 10),
			sizeText: String(180 + (i % 7) * 37) + ' MB', installed: installed.includes(id),
		});
	});
	snaps.forEach((id, i) => {
		const d = new Date(Date.UTC(2026, 5, 20 - i * 30));
		list.push({ id, type: 'snapshot', releaseTime: d.toISOString().slice(0, 10), sizeText: String(90 + i * 11) + ' MB', installed: false });
	});
	return list;
}

// 下载任务：每次轮询推进 25%，第 4 次轮询完成——用真实轮询证明「运行中才轮询」。
function advanceDownloads() {
	downloadTasks.forEach(task => {
		if (task.status !== 'downloading' && task.status !== 'queued') return;
		task.status = 'downloading';
		task.progress = Math.min(1, Number(task.progress || 0) + Number(task.progressStep || 0.25));
		task.downloadedBytes = Math.round(task.totalBytes * task.progress);
		task.canPause = true;
		task.canResume = false;
		if (task.progress >= 1) {
			task.progress = 1;
			task.status = 'completed';
			task.canPause = false;
		}
	});
}

function resetMockState() {
	mockRecoveryCreated = false;
	mockAccountRemoved = false;
	contentTasks = [];
	downloadTasks = [];
	goldenInstances = [];
	goldenAccounts = [];
	goldenSeq = 0;
	mockFlags = {
		failContent: false, failVersions: false, failDownloads: false,
		failStats: false, failNews: false, failSources: false, failStorage: false, failUpdate: false,
		emptyStats: false, goldenPath: false,
	};
	configState = {
		playerName: 'Alex', maxMemoryMb: 4096, useAutoMemory: true,
		windowWidth: 1280, windowHeight: 720,
		useMirror: false, downloadSource: 'official',
		proxyEnabled: false, proxyHost: '', proxyPort: 0,
		newsFakeIpCompat: false, minimizeOnLaunch: false, autoCloseOnExit: false,
	};
	rebuildSessions();
}

rebuildSessions();

const server = http.createServer(async (req, res) => {
	const u = new URL(req.url, 'http://127.0.0.1');
	const p = u.pathname;
	if (!p.startsWith('/api/')) { serveStatic(req, res, p); return; }

	if (p === '/api/accounts' && req.method === 'GET') return json(res, 200, { ok: true, selectedAccountId: 'acc-1', accounts: mockAccountFixtures() });
	// ---- read-only ----
	if (p === '/api/state' && req.method === 'GET') {
		if (mockFlags.goldenPath) {
			const gSelected = goldenInstances.length ? goldenInstances[0].id : '';
			const gAccount = goldenAccounts.find(a => a.selected) || goldenAccounts[0] || null;
			return json(res, 200, {
				version: '2.0.0',
				schemaVersion: 1,
				config: {
					schemaVersion: mockFlags.futureSchema ? 99 : 1,
					gameDirectory: 'D:/games/.minecraft', javaPath: '', playerName: configState.playerName, selectedVersion: '',
					maxMemoryMb: configState.maxMemoryMb, useAutoMemory: configState.useAutoMemory,
					windowWidth: configState.windowWidth, windowHeight: configState.windowHeight,
					useMirror: configState.useMirror, downloadSource: configState.downloadSource,
					proxyEnabled: false, proxyHost: '', proxyPort: 0,
					newsFakeIpCompat: false, minimizeOnLaunch: false, autoCloseOnExit: false,
					selectedInstanceId: gSelected, selectedAccountId: gAccount ? gAccount.id : '', accountMode: 'offline',
				},
				instances: goldenInstances.map(i => instanceSummary(i, gSelected)),
				accounts: goldenAccounts,
				java: [
					{ javaPath: 'C:/Program Files/Java/jdk-21/bin/java.exe', versionMajor: 21, versionText: '21.0.5+11', vendor: 'Eclipse Adoptium', isValid: true },
					{ javaPath: 'C:/Program Files/Java/jdk-17/bin/java.exe', versionMajor: 17, versionText: '17.0.13+11', vendor: 'Eclipse Adoptium', isValid: true },
				],
				systemTheme: { variant: 'dark', accent: '#0078D4', source: 'windows-registry' },
			});
		}
		return json(res, 200, {
			version: '2.0.0',
			schemaVersion: 1,
			config: {
				schemaVersion: mockFlags.futureSchema ? 99 : 1,
				gameDirectory: 'D:/games/.minecraft', javaPath: '', playerName: configState.playerName, selectedVersion: '1.21.1',
				maxMemoryMb: configState.maxMemoryMb, useAutoMemory: configState.useAutoMemory,
				windowWidth: configState.windowWidth, windowHeight: configState.windowHeight,
				useMirror: configState.useMirror, downloadSource: configState.downloadSource,
				proxyEnabled: configState.proxyEnabled, proxyHost: configState.proxyHost, proxyPort: configState.proxyPort,
				newsFakeIpCompat: configState.newsFakeIpCompat, minimizeOnLaunch: configState.minimizeOnLaunch, autoCloseOnExit: configState.autoCloseOnExit,
				selectedInstanceId: 'a1', selectedAccountId: 'acc-1', accountMode: 'offline',
			},
			instances: instances.map(i => instanceSummary(i, 'a1')),
			accounts: [
				{
					id: 'acc-1', type: 'offline', userName: 'Alex', uuid: 'a94f5b10-2f8d-4b6e-9c1a-3d7e2f8b5c1d',
					session: { state: 'offline_ready', label: '离线可用', summary: '离线账号无需令牌，仅用于本地单人/离线服务器，不代表已登录微软服务。', canLaunchOnline: false, canLaunchOffline: true, canRefresh: false, canRelogin: true, expiresAt: null, nextAction: null },
					skinCount: 2, capeCount: 0, capes: [],
					skins: [
						{ id: 'sk1', name: '经典 Alex', model: 'classic', url: '', colors: { head: '#f0b98a', body: '#e8714f', arm: '#e8714f', leg: '#3d5a80' } },
						{ id: 'sk2', name: '丛林行者', model: 'slim', url: '', colors: { head: '#d9a066', body: '#4d7c2f', arm: '#3d6b28', leg: '#2f4f1f' } },
					],
				},
				{
					id: 'acc-2', type: 'microsoft', userName: 'Pineglow_Dev', uuid: 'f3c2e9d1-6a7b-4c5d-8e9f-0a1b2c3d4e5f',
					session: { state: 'expired_refreshable', label: '会话已过期 · 可刷新', summary: '访问令牌已过期，但刷新凭据仍在；可一键刷新会话或重新登录。', canLaunchOnline: false, canLaunchOffline: true, canRefresh: true, canRelogin: true, expiresAt: '2026-12-25T06:00:00Z', nextAction: '刷新会话' },
					skinCount: 3, capeCount: 1,
					capes: [{ id: 'cp1', alias: '周年纪念披风', url: '', isActive: true }],
					skins: [
						{ id: 'sk3', name: '未来战士', model: 'classic', url: '', colors: { head: '#c9d4e8', body: '#3b5b8c', arm: '#2c4a77', leg: '#1f3560' } },
						{ id: 'sk4', name: '烈焰法师', model: 'classic', url: '', colors: { head: '#e8c39a', body: '#b53a2f', arm: '#8c2a22', leg: '#5c1a14' } },
						{ id: 'sk5', name: '潜行者', model: 'slim', url: '', colors: { head: '#b8b0a8', body: '#4a4642', arm: '#383430', leg: '#262320' } },
					],
				},
			],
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
		// 生产后端 LastLaunchTime 是 DateTimeOffset（System.Text.Json 输出 ISO 字符串），
		// 这里故意用 ISO 形态驱动前端 normalizeTimestamp，避免只测数字分支。
		inst.lastLaunchTime = new Date().toISOString();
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
	/* ---- R4 / W1-3：本地支持（仅 mock 供 UI 场景；真实实现见 LocalApiService.Support.cs） ---- */
	if (p === '/api/support/errors' && req.method === 'GET') return json(res, 200, []);
	if (p === '/api/support/bundle/preview' && req.method === 'GET') {
		return json(res, 200, {
			ok: true, fileName: 'pineglow-support-20261225-030000.zip', schemaVersion: 1,
			generatedLocally: true, uploaded: false,
			included: [
				{ path: 'summary.json', bytes: 420, redactions: {} },
				{ path: 'logs/log-tail.txt', bytes: 616, redactions: { token: 1, email: 1 } },
			],
			excluded: ['账号令牌、刷新令牌与邮箱', 'AI / CurseForge 等 API Key 与密码', '聊天记录与服务器地址', '截图与世界存档原文件'],
		});
	}
	if (p === '/api/support/bundle' && req.method === 'GET') {
		const zip = Buffer.from('504b03044d4f434b2d52454441435445442d42554e444c45', 'hex');
		res.writeHead(200, {
			'Content-Type': 'application/zip',
			'Content-Disposition': 'attachment; filename="pineglow-support-20261225-030000.zip"',
			'Content-Length': zip.length,
			'Cache-Control': 'no-store',
		});
		res.end(zip);
		return;
	}
	const recoveryMatch = /^\/api\/instances\/([^/]+)\/recovery-points$/.exec(p);
	if (recoveryMatch && req.method === 'GET') return json(res, 200, { ok: true, instanceId: recoveryMatch[1], points: [ { snapshotId: 'snap-20261225-120000', createdAt: '2026-12-25T04:00:00Z', fileCount: 128, totalBytes: 52428800, valid: true, error: null }, { snapshotId: 'snap-legacy-broken', createdAt: '2026-12-24T04:00:00Z', fileCount: 12, totalBytes: 4096, valid: false, error: '恢复点文件哈希不符：mods/legacy.jar' } ].concat(mockRecoveryCreated ? [ { snapshotId: 'manual-20261225-120000000', createdAt: '2026-12-25T12:00:00Z', fileCount: 3, totalBytes: 3, valid: true, error: null } ] : []), leftovers: { tempFiles: ['mods/orphan.jar.pg-new'], stagingDirectories: ['crashed-update.staging'], recoverySuggested: true } });
	if (recoveryMatch && req.method === 'POST') { mockRecoveryCreated = true; return json(res, 200, { ok: true, instanceId: recoveryMatch[1], snapshotId: 'manual-20261225-120000000', fileCount: 3, message: '已新建恢复点：manual-20261225-120000000' }); }
	const restoreMatch = /^\/api\/instances\/([^/]+)\/recovery-points\/restore$/.exec(p);
	if (restoreMatch && req.method === 'POST') return json(res, 200, { ok: true, instanceId: restoreMatch[1], restoredSnapshotId: 'snap-20261225-120000', preRestoreSnapshotId: 'pre-restore-mock', changedPaths: ['a.txt', 'mods/legacy.jar'], added: 0, modified: 2, removed: 0, unchanged: 126 });
	routeMatch = /^\/api\/instances\/([^/]+)\/launch-pipeline$/.exec(p);
	if (routeMatch && req.method === 'GET') return json(res, 200, { ok: true, instanceId: routeMatch[1], snapshot: { instanceId: routeMatch[1], phase: 'succeeded', failedStepId: null, errorCode: null, steps: [ { id: 'preflight', label: '启动前检查', status: 'succeeded', errorCode: null, message: null }, { id: 'java', label: '定位 Java 运行时', status: 'succeeded', errorCode: null, message: null }, { id: 'assets', label: '校验/补齐运行资源', status: 'succeeded', errorCode: null, message: null }, { id: 'args', label: '构建启动参数', status: 'succeeded', errorCode: null, message: null }, { id: 'process', label: '启动游戏进程', status: 'succeeded', errorCode: null, message: null } ] }, processJournal: { alive: [ { pid: 4242, instanceId: routeMatch[1] } ], stale: [], fileCorrupt: false, note: null } });
	if (p === '/api/jobs' && req.method === 'GET') return json(res, 200, { schemaVersion: 1, generatedAt: '2026-12-25T06:00:00Z', revision: 7, activeCount: 2, recoveredInterrupted: 0, persistenceError: null, jobs: [ { id: 'live-download-1', type: 'install', subjectId: '1.21.4', subjectName: 'Minecraft 1.21.4', phase: 'running', progress: 0.45, bytes: 4500, totalBytes: 10000, speed: 2048, eta: 3, cancellable: false, pausable: true, paused: false, cancelRequested: false, errorCode: null, message: '正在下载' }, { id: 'live-content-2', type: 'content_install', subjectId: 'pack-2', subjectName: '光影包 · 均衡', phase: 'paused', progress: 0.2, bytes: 200, totalBytes: 1000, speed: 0, eta: null, cancellable: false, pausable: true, paused: true, cancelRequested: false, errorCode: null, message: '已暂停，可继续下载' }, { id: 'job-backup-3', type: 'backup', subjectId: 'inst-a', subjectName: 'Fabric 优化包', phase: 'queued', progress: null, bytes: 0, totalBytes: null, speed: null, eta: null, cancellable: true, pausable: false, paused: false, cancelRequested: false, errorCode: null, message: '排队等待' } ] });
	const jobAct = /^\/api\/jobs\/([^/]+)\/(pause|resume|cancel)$/.exec(p);
	if (jobAct && req.method === 'POST') return json(res, 200, { ok: true, job: { id: decodeURIComponent(jobAct[1]) } });
	if (p === '/api/diagnostics/download-sources' && req.method === 'GET') return json(res, 200, { ok: true, generatedAt: '2026-12-25T07:02:00Z', sourcePolicy: 'passive', downloadSource: 'bmclapi', mirrorOverride: true, note: '只记录实际下载', records: [ { resourceClass: 'launcher-update', candidateUrls: [ 'https://github.com/zhangtanze1359/Pineglow-Launcher/releases/download/v2/l.exe', 'https://gitee.com/ztz1359/pineglow-launcher/raw/master/l.exe' ], hitSourceUrl: 'https://gitee.com/ztz1359/pineglow-launcher/raw/master/l.exe', hitHost: 'gitee.com', usedFallback: true, attempts: 3, lastError: '下载失败：HTTP 503', succeeded: true, updatedAt: '2026-12-25T07:00:00Z', lastSuccessAt: '2026-12-25T07:00:00Z', lastFailureAt: null, consecutiveFailures: 0 }, { resourceClass: 'modrinth', candidateUrls: [ 'https://api.modrinth.com/v2/project/iris' ], hitSourceUrl: 'https://api.modrinth.com/v2/project/iris', hitHost: 'api.modrinth.com', usedFallback: false, attempts: 1, lastError: null, succeeded: true, updatedAt: '2026-12-25T07:01:00Z', lastSuccessAt: '2026-12-25T07:01:00Z', lastFailureAt: null, consecutiveFailures: 0 } ] });
	const delAcc = /^\/api\/accounts\/([^/]+)$/.exec(p);
	if (delAcc && req.method === 'DELETE') { mockAccountRemoved = true; return json(res, 200, { ok: true, selectedAccountId: 'acc-1', accounts: mockAccountFixtures() }); }
	if (p === '/api/accounts/microsoft/device' && req.method === 'POST') return json(res, 200, { ok: true, userCode: 'ABCD-1234', verificationUri: 'https://microsoft.com/devicelogin', verificationUriComplete: 'https://microsoft.com/devicelogin?code=ABCD-1234', expiresIn: 900, interval: 5 });
	if (p === '/api/accounts/microsoft/device/poll' && req.method === 'POST') return json(res, 200, { ok: true, status: 'completed', account: { id: 'acc-2', type: 'microsoft', userName: 'Pineglow_Dev', session: { state: 'active', label: '会话有效', summary: '访问令牌未过期，刷新凭据已保存。', canLaunchOnline: true, canLaunchOffline: true, canRefresh: true, canRelogin: true, expiresAt: '2026-12-25T10:00:00Z', nextAction: null } } });
	const refreshAcc = /^\/api\/accounts\/([^/]+)\/refresh-session$/.exec(p);
	if (refreshAcc && req.method === 'POST') { if (mockFlags.refreshFail) return json(res, 502, { ok: false, status: 'failed', errorCode: 'ACCOUNT-REFRESH-FAILED', message: '刷新失败：invalid_grant；账号与存档保持不变。' }); return json(res, 200, { ok: true, status: 'refreshed', message: '会话已刷新；账号与存档保持不变。', account: { id: decodeURIComponent(refreshAcc[1]), type: 'microsoft', userName: 'Pineglow_Dev', session: { state: 'active', label: '会话有效', summary: '访问令牌未过期，刷新凭据已保存。', canLaunchOnline: true, canLaunchOffline: true, canRefresh: true, canRelogin: true, expiresAt: '2026-12-25T09:00:00Z', nextAction: null } }, session: { state: 'active', label: '会话有效', summary: '访问令牌未过期，刷新凭据已保存。', canLaunchOnline: true, canLaunchOffline: true, canRefresh: true, canRelogin: true, expiresAt: '2026-12-25T09:00:00Z', nextAction: null } }); }
	if (p === '/api/worlds' && req.method === 'GET') return json(res, 200, { worlds });
	if (p === '/api/servers' && req.method === 'GET') return json(res, 200, { servers });

	let m = /^\/api\/instances\/([^/]+)\/mods$/.exec(p);
	if (m && req.method === 'GET') {
		// a2 首次读取失败（供 mods 错误态 smoke），重试后成功返回空列表，验证「成功时清空错误」。
		if (m[1] === 'a2' && modsFailurePending) {
			modsFailurePending = false;
			return json(res, 500, { ok: false, error: '模组目录读取失败（mock 故障注入）' });
		}
		return json(res, 200, { instanceId: m[1], mods: modsByInstance[m[1]] || [] });
	}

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

	if (p === '/api/instances' && req.method === 'GET') {
		if (mockFlags.goldenPath) {
			const sel = goldenInstances.length ? goldenInstances[goldenInstances.length - 1].id : null;
			return json(res, 200, { instances: goldenInstances.map(i => instanceSummary(i, sel)), selectedInstanceId: sel });
		}
		return json(res, 200, { instances: instances.map(i => instanceSummary(i, 'a1')), selectedInstanceId: 'a1' });
	}
	if (p === '/api/instances' && req.method === 'POST' && mockFlags.goldenPath) {
		const body = await readBody(req);
		const name = String(body.name || '').trim();
		if (!name) return json(res, 400, { ok: false, message: '实例名称不能为空' });
		const id = 'g' + (++goldenSeq);
		const inst = { id, name, loaderType: 'Vanilla', minecraftVersion: String(body.version || ''), modsCount: 0, savesCount: 0, maxMemoryMb: 4096, useAutoMemory: true, windowWidth: 1280, windowHeight: 720, javaPath: '' };
		goldenInstances.push(inst);
		return json(res, 200, { ok: true, instance: instanceSummary(inst, id), selectedInstanceId: id });
	}
	if (p === '/api/accounts' && req.method === 'GET' && mockFlags.goldenPath) {
		const sel = goldenAccounts.find(a => a.selected);
		return json(res, 200, { accounts: goldenAccounts, selectedAccountId: sel ? sel.id : null });
	}
	if (p === '/api/accounts/offline' && req.method === 'POST' && mockFlags.goldenPath) {
		const body = await readBody(req);
		const userName = String(body.userName || '').trim();
		if (!userName) return json(res, 400, { ok: false, message: '离线用户名不能为空' });
		goldenAccounts.forEach(a => { a.selected = false; });
		const acc = { id: 'ga' + (++goldenSeq), type: 'offline', userName, uuid: '00000000-0000-0000-0000-' + String(goldenSeq).padStart(12, '0'), skinCount: 0, capeCount: 0, capes: [], skins: [], selected: true };
		goldenAccounts.push(acc);
		return json(res, 200, { ok: true, account: acc, selectedAccountId: acc.id });
	}
	routeMatch = /^\/api\/instances\/([^/]+)\/install-loader$/.exec(p);
	if (routeMatch && req.method === 'POST') {
		const body = await readBody(req);
		const inst = instanceById(routeMatch[1]);
		if (!inst) return json(res, 404, { ok: false, message: '实例不存在' });
		const lt = String(body.loaderType || '').trim();
		if (!lt) return json(res, 400, { ok: false, message: '缺少加载器类型' });
		inst.loaderType = lt;
		return json(res, 200, { ok: true, instance: instanceSummary(inst, null) });
	}

	/* ================= Phase 2 六视图 mock 路由（发现资源 / 版本下载 / 统计 / 资讯 / 设置） ================= */
	if (p === '/api/_mock/flags' && req.method === 'POST') {
		const body = await readBody(req);
		mockFlags = Object.assign({}, mockFlags, body && typeof body === 'object' ? body : {});
		return json(res, 200, { ok: true, flags: mockFlags });
	}
	if (p === '/api/_mock/reset' && req.method === 'POST') {
		resetMockState();
		return json(res, 200, { ok: true });
	}

	// ---- 发现资源 ----
	if (p === '/api/content/search' && req.method === 'GET') {
		if (mockFlags.failContent) return json(res, 502, { results: [], error: 'Modrinth 上游不可达（mock 故障注入）' });
		const q = (u.searchParams.get('q') || '').trim();
		const category = u.searchParams.get('category') || 'mod';
		const source = (u.searchParams.get('source') || 'modrinth').toLowerCase();
		const loader = (u.searchParams.get('loader') || '').toLowerCase();
		if (!q && source === 'curseforge') {
			return json(res, 400, { ok: false, code: 'content.query-required', results: [], error: 'CurseForge 浏览热门需要关键词，请切到 Modrinth 查看当前版本热门。' });
		}
		let list = contentProjects.filter(item => item.category === category && item.source === source);
		if (q) {
			const needle = q.toLowerCase();
			list = list.filter(item => (item.title + ' ' + item.desc + ' ' + item.author).toLowerCase().includes(needle));
		}
		if (loader) list = list.filter(item => item.loaders.some(l => l.toLowerCase() === loader));
		return json(res, 200, { results: list });
	}
	if (p === '/api/content/install' && req.method === 'POST') {
		const body = await readBody(req);
		const id = 'ct-' + (contentTasks.length + 1);
		contentTasks.unshift({
			id, category: body.category || 'mod', title: body.projectId || '内容项目',
			status: 'queued', progress: 0, message: '排队中', resultInstanceId: '',
		});
		return json(res, 200, { ok: true, id, status: 'queued' });
	}
	if (p === '/api/content/tasks' && req.method === 'GET') return json(res, 200, { tasks: contentTasks });

	// ---- 版本下载 ----
	if (p === '/api/versions' && req.method === 'GET') {
		return json(res, 200, { local: ['1.21.4', '1.20.1'] });
	}
	if (p === '/api/versions/remote' && req.method === 'GET') {
		if (mockFlags.failVersions) return json(res, 502, { ok: false, error: '版本清单上游不可达（mock 故障注入）', versions: [] });
		return json(res, 200, { ok: true, versions: remoteVersionList() });
	}
	if (p === '/api/versions/download' && req.method === 'POST') {
		const body = await readBody(req);
		const versionId = String(body.versionId || '');
		const id = 'dlv-' + (downloadTasks.length + 1);
		downloadTasks.unshift({
			id, name: 'Minecraft ' + versionId + ' 客户端', versionId,
			instanceId: body.instanceId || '', resultInstanceId: '',
			progress: 0, downloadedBytes: 0, totalBytes: 300 * 1024 * 1024, bytesPerSecond: mockFlags.goldenPath ? 4 * 1024 * 1024 : 0, progressStep: mockFlags.goldenPath ? 0.08 : 0.25,
			canPause: true, canResume: false, canRetry: true, status: 'queued',
		});
		return json(res, 200, { ok: true, id, versionId, instanceId: body.instanceId || '' });
	}
	if (p === '/api/downloads' && req.method === 'GET') {
		if (mockFlags.failDownloads) return json(res, 502, { ok: false, error: '下载队列不可读（mock 故障注入）', tasks: [] });
		advanceDownloads();
		contentTasks.forEach(task => {
			if (task.status !== 'queued' && task.status !== 'downloading') return;
			task.status = 'downloading';
			task.progress = Math.min(1, Number(task.progress || 0) + 0.5);
			if (task.progress >= 1) { task.progress = 1; task.status = 'completed'; task.message = '安装完成'; }
		});
		return json(res, 200, { tasks: downloadTasks });
	}
	m = /^\/api\/downloads\/([^/]+)\/(pause|resume|retry)$/.exec(p);
	if (m && req.method === 'POST') {
		const task = downloadTasks.find(t => t.id === m[1]);
		if (!task) return json(res, 404, { ok: false, error: 'task_missing' });
		if (m[2] === 'pause') { task.status = 'paused'; task.canResume = true; task.canPause = false; }
		if (m[2] === 'resume') { task.status = 'downloading'; task.canResume = false; task.canPause = true; }
		if (m[2] === 'retry') { task.status = 'queued'; task.progress = 0; task.downloadedBytes = 0; }
		return json(res, 200, { ok: true, status: task.status });
	}

	// ---- 游玩统计 ----
	if (p === '/api/stats' && req.method === 'GET') {
		if (mockFlags.failStats) return json(res, 502, { ok: false, error: '统计不可读（mock 故障注入）' });
		if (mockFlags.emptyStats) return json(res, 200, { totalPlaySeconds: 0, totalPlayCount: 0, totalInstances: instances.length, perInstance: [], sessions: [] });
		return json(res, 200, statsFixture);
	}

	// ---- 资讯 ----
	if (p === '/api/news' && req.method === 'GET') {
		if (mockFlags.failNews) {
			return json(res, 200, {
				items: [], fetchedAt: null, isStale: false,
				meta: { source: '官方发布源', state: 'error', errorKind: 'upstream', error: '发布源不可达（mock 故障注入）', canRetry: true },
			});
		}
		return json(res, 200, {
			items: newsFixture,
			fetchedAt: '2026-12-22T06:40:00Z',
			isStale: false,
			meta: { source: '官方发布源', state: 'live', validatedAt: '2026-12-22T06:40:00Z', fetchedAt: '2026-12-22T06:40:00Z', isStale: false, canRetry: true, errorKind: null, error: null },
		});
	}
	if (p === '/api/news-open' && req.method === 'POST') {
		const body = await readBody(req);
		const linkId = String(body.linkId || '');
		const item = newsFixture.find(n => n.linkId === linkId);
		if (!item) return json(res, 400, { ok: false, error: 'link_not_allowed' });
		return json(res, 200, { ok: true, linkId });
	}

	// ---- 存储 / 下载源 / 配置 / 更新 ----
	if (p === '/api/storage' && req.method === 'GET') {
		if (mockFlags.failStorage) return json(res, 502, { ok: false, error: '容量不可读（mock 故障注入）' });
		return json(res, 200, {
			instances: 3 * 1024 * 1024 * 1024, cache: 512 * 1024 * 1024, logs: 41 * 1024 * 1024,
			cacheDirectory: 'D:/games/.minecraft/cache', logDirectory: 'D:/games/.minecraft/logs',
		});
	}
	if (p === '/api/storage/clean' && req.method === 'POST') {
		const body = await readBody(req);
		return json(res, 200, { ok: true, freed: 512 * 1024 * 1024, cleaned: body.targets || [] });
	}
	if (p === '/api/sources' && req.method === 'GET') {
		if (mockFlags.failSources) return json(res, 502, { ok: false, error: '测速失败（mock 故障注入）' });
		return json(res, 200, { selected: configState.downloadSource, sources: sourcesFixture });
	}
	if (p === '/api/sources/select' && req.method === 'POST') {
		const body = await readBody(req);
		const key = String(body.key || 'official');
		if (!sourcesFixture.some(s => s.key === key)) return json(res, 400, { ok: false, error: 'unknown_source' });
		configState.downloadSource = key;
		configState.useMirror = key !== 'official';
		return json(res, 200, { ok: true, selected: key, useMirror: configState.useMirror });
	}
	if (p === '/api/config' && req.method === 'POST') {
		const body = await readBody(req);
		const errors = [];
		if (typeof body.playerName === 'string') {
			const name = body.playerName.trim();
			if (!name) errors.push('玩家名不能为空。');
			else configState.playerName = name;
		}
		if (typeof body.maxMemoryMb === 'number') {
			if (body.maxMemoryMb < 512 || body.maxMemoryMb > 65536) errors.push('内存必须在 512–65536 MB 之间。');
			else configState.maxMemoryMb = body.maxMemoryMb;
		}
		['useAutoMemory', 'useMirror', 'proxyEnabled', 'newsFakeIpCompat', 'minimizeOnLaunch', 'autoCloseOnExit'].forEach(key => {
			if (typeof body[key] === 'boolean') configState[key] = body[key];
		});
		['windowWidth', 'windowHeight', 'proxyPort'].forEach(key => {
			if (typeof body[key] === 'number') configState[key] = body[key];
		});
		if (typeof body.proxyHost === 'string') configState.proxyHost = body.proxyHost.trim();
		if (errors.length) return json(res, 400, { ok: false, message: errors.join(' ') });
		return json(res, 200, { ok: true });
	}
	if (p === '/api/update' && req.method === 'GET') {
		if (mockFlags.failUpdate) return json(res, 502, { ok: false, error: '更新状态不可读（mock 故障注入）' });
		return json(res, 200, { version: '2.0.0', latestVersion: '2.0.0', trustNote: '更新包需通过签名校验后才会替换本地文件。', lastApplyResult: null });
	}
	if (p === '/api/update/cache/clear' && req.method === 'POST') return json(res, 200, { ok: true, message: '已清除本机离线更新清单缓存。' });
	if (p === '/api/update/check' && (req.method === 'GET' || req.method === 'POST')) {
		if (mockFlags.updateCache) return json(res, 200, { ok: true, enabled: true, updateAvailable: false, latestVersion: '2.0.0', fallbackVersion: '', sourceUnreliable: false, fromCache: true, cachedAt: '2026-12-24T08:00:00Z', signatureVerified: true, signatureKeyId: 'pg-update-2026a', sourceTag: 'v2.0.0', sourceCommit: 'abc1234', sha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', notes: '离线缓存清单演示' });
		return json(res, 200, { ok: true, hasUpdate: false, latestVersion: '2.0.0' });
	}

	json(res, 404, { ok: false, error: 'not_found', message: 'mock 未实现：' + req.method + ' ' + p });
});

server.listen(PORT, '127.0.0.1', () => console.log('mock server on http://127.0.0.1:' + PORT));
