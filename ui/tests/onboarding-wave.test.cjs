'use strict';
/*
 * onboarding-wave.test.cjs —— 首次打开 / 配置设置 / 下载任务三块的接线守卫。
 *
 * 这些是跨文件契约（HTML 顺序、i18n 双语、API 路径、下载卡动作），
 * 用静态断言钉住"模块真的接上了"，行为细节由 launcher-v*、downloads 与
 * C# loopback 测试覆盖。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('首次清单/配置设置/下载任务的 i18n 键在中英两侧都存在', () => {
	const src = read('ui/js/i18n.js');
	const keys = [
		'onboarding.nameFirst', 'onboarding.installing', 'onboarding.autoMirrorEnabled',
		'iset.open', 'iset.sectionRuntime', 'iset.javaFollowGlobal',
		'dl.pause', 'dl.resume', 'dl.speedZero', 'servers.joining',
	];
	const zh = src.slice(src.indexOf('Object.assign(DICT.zh'), src.indexOf('Object.assign(DICT.en'));
	const en = src.slice(src.indexOf('Object.assign(DICT.en'));
	for (const key of keys) {
		assert.ok(zh.includes(`"${key}"`), '中文词典缺键：' + key);
		assert.ok(en.includes(`"${key}"`), '英文词典缺键：' + key);
	}
});

test('首页清单与侧栏七项导航：HTML 接线与脚本顺序', () => {
	const html = read('ui/index.html');
	assert.ok(!/id="btnNavMore"/.test(html), '侧栏已改为七项结构，不应再有「更多」折叠按钮');
	assert.equal((html.match(/data-nav-secondary="1"/g) || []).length, 0,
		'七项结构下不再有次要入口标记');
	assert.equal((html.match(/data-nav="/g) || []).length, 7, '侧栏必须恰好 7 个导航项');
	const scripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m => m[1]);
	assert.ok(scripts.indexOf('js/instance-settings.js') > scripts.indexOf('js/content.js'), '配置设置模块应在内容库之后');
	assert.ok(scripts.indexOf('js/instance-settings.js') < scripts.indexOf('js/launcher.js'), '配置设置模块应在主壳之前');
});

test('首次安装顺序：先下载、再创建配置、最后启动', () => {
	const src = read('ui/js/views-launch.js');
	const start = src.indexOf('async function startOnboardingInstall');
	const end = src.indexOf('async function renderHome', start);
	assert.ok(start > 0 && end > start, '必须存在 startOnboardingInstall');
	const body = src.slice(start, end);
	const download = body.indexOf('SG.api.downloadVersion');
	const create = body.indexOf('SG.api.createInstance');
	const launch = body.indexOf('doLaunch(');
	assert.ok(download > 0 && create > download, '必须先下载版本，再创建配置（避免半成品实例）');
	assert.ok(launch > create, '创建配置后才能启动');
});

test('配置设置的预检定位映射：目录 / 内存 / Java', () => {
	const src = read('ui/js/instance-settings.js');
	assert.match(src, /gamedir\.missing[^\n]*'directory'/);
	assert.match(src, /disk\.low-space[^\n]*'directory'/);
	assert.match(src, /memory\.near-limit[^\n]*'runtime'/);
	assert.match(src, /java\.missing[^\n]*'runtime'/);
	assert.match(src, /data-iset-section/, '抽屉分区必须带可定位的 data 属性');
});

test('设置页有分组跳转与存储清理入口', () => {
	const src = read('ui/js/settings.js');
	assert.match(src, /settings-subnav/, '设置页必须有分组导航');
	assert.match(src, /data-settings-jump="set-download"/, '下载线路必须归入下载与网络组');
	assert.match(src, /id="btnCleanCache"/, '缓存清理入口');
	assert.match(src, /id="btnCleanLogs"/, '日志清理入口');
});

test('新建配置：版本分组 + 模组加载器选择', () => {
	const src = read('ui/js/launcher.js');
	assert.match(src, /optgroup label="\$\{esc\(t\('inst.releaseGroup'\)\)\}/, '正式版分组');
	assert.match(src, /optgroup label="\$\{esc\(t\('inst.snapshotGroup'\)\)\}/, '快照分组');
	assert.match(src, /id="mLoaderType"/, '模组预设必须能选加载器');
	assert.match(src, /SG\.api\.installLoader/, '创建后要真的安装加载器');
	assert.match(src, /menuId: 'mLoader'/, '实例菜单必须有安装加载器入口（动作注册表）');
});

test('Mod 更新弹窗：逐项勾选 + 变更日志', () => {
	const src = read('ui/js/mods-packs.js');
	assert.match(src, /data-update-pick=/, '每个 Mod 必须可单独勾选/跳过');
	assert.match(src, /installedVersionNumber.*latestVersionNumber/s, '显示当前版本 → 新版本');
	assert.match(src, /mod\.changelog/, '有 changelog 时展示更新日志');
});

test('渲染器冲突：预检动作与崩溃处理入口', () => {
	const src = read('ui/js/views-launch.js');
	assert.match(src, /disable-vulkanmod/, '预检必须能一键禁用 VulkanMod');
	assert.match(src, /function openCrashActions/, '异常退出提示必须能打开处理弹窗');
	assert.match(src, /launch\.crashRepair/, '崩溃弹窗要有重新下载运行文件');
	assert.match(src, /launch\.crashDiagnose/, '崩溃弹窗要有 AI 诊断');
});

test('更新提示：版本 + 时间 + 发布说明链接', () => {
	const src = read('ui/js/launcher.js');
	assert.match(src, /result\.publishedAt/, '有发布时间时展示');
	assert.match(src, /releaseNotesUrl/, '有发布说明链接时展示');
});

test('下载任务卡：速度/剩余时间与暂停续传入口', () => {
	const src = read('ui/js/downloads.js');
	assert.match(src, /bytesPerSecond/, '任务模型必须消费服务端速度');
	assert.match(src, /dl\.etaSecond/, '应显示剩余时间');
	assert.match(src, /data-task-action="pause"/, '下载中任务必须有暂停按钮');
	assert.match(src, /data-task-action="resume"/, '暂停任务必须有继续按钮');
	assert.match(src, /data-task-action="retry"/, '失败任务必须有重试按钮');
	assert.match(src, /dl\.speedZero/, '速度为 0 不能假装进行中');
});

test('新端点：扫描接管 / 复制配置 / 下载暂停续传', () => {
	const api = read('ui/js/api.js');
	assert.match(api, /\/api\/onboarding\/scan/);
	assert.match(api, /\/api\/instances\/.+\/duplicate/);
	assert.match(api, /\/api\/loaders\?/);
	assert.match(api, /\/api\/storage/);
	assert.match(api, /\/api\/downloads\/\$\{encodeURIComponent\(taskId\)\}\/pause/);
	assert.match(api, /\/api\/downloads\/\$\{encodeURIComponent\(taskId\)\}\/resume/);
	const routing = read('dev/PineglowLauncher/Pineglow.Launcher.Services/LocalApiService.Routing.cs');
	assert.match(routing, /"onboarding"\), \(2, "scan"\)/);
	// auto-select 路由保留只为兼容旧前端，v1.0.11 起不再应用到配置。
	assert.match(routing, /"auto-select"/);
	assert.match(routing, /"duplicate"/);
	assert.match(routing, /"pause"/);
});

test('下载源：默认官方，启动不再自动换源，BMCLAPI 只留高级设置手动选', () => {
	const launcher = read('ui/js/launcher.js');
	assert.ok(!/autoSelectSource|autoSelectDownloadSource/.test(launcher), '启动流程不得再调用自动换源');
	const settings = read('ui/js/settings.js');
	assert.match(settings, /id="set-advanced"/, '下载源入口必须在高级设置分区');
	assert.match(settings, /id="btnSourceChange"/, '高级设置里必须保留手动切换入口');
	const i18n = read('ui/js/i18n.js');
	assert.match(i18n, /'set\.advancedSection': '高级设置'/);
	assert.match(i18n, /'set\.advancedSection': 'Advanced'/);
});
