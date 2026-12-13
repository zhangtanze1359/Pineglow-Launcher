'use strict';
/*
 * interaction-polish-t74.test.cjs —— T-74 交互打磨批前端测试
 * ---------------------------------------------------------------------------
 * 覆盖三项：
 *   ① T-65 前端补齐：launch.javaTooOld / launch.installRequiredJava 中英双键、
 *      POST /api/instances/{id}/java/install-required 无 body、启动检查按钮渲染、
 *      成功回读状态 + toast、失败展示后端 message；
 *   ② 慢操作统一：下载任务动作按钮 finally 复位不永久 disabled；
 *      设置页代理/快捷保存失败时不提前关窗且可重试、成功先回读服务端状态再关窗；
 *   ③ 空态/危险确认统一：下载加载器面板 / 日志查看器 / 主题抽屉空态与失败态含原因+去向+CTA；
 *      downloads.js / settings.js / theme-studio.js 删除类确认统一走 D.confirm/_confirm 口径。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const I18N_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'i18n.js'), 'utf8');
const DOWNLOADS_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'downloads.js'), 'utf8');
const SETTINGS_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'settings.js'), 'utf8');
const LOG_VIEWER_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'log-viewer.js'), 'utf8');
const THEME_STUDIO_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'theme-studio.js'), 'utf8');
const { liveLauncher } = require('./helpers/live-launcher.cjs');

test('T-74-1: T-65 中英文 i18n 双键（launch.javaTooOld / launch.installRequiredJava）完整且支持插值', () => {
	const ctx = {
		window: {},
		document: { documentElement: { lang: '', setAttribute() {} }, querySelectorAll: () => [] },
		navigator: { language: 'zh-CN' },
		localStorage: { getItem: () => null, setItem: () => {} },
		SG: {},
	};
	ctx.window = ctx;
	vm.createContext(ctx);
	vm.runInContext(I18N_JS, ctx, { filename: 'i18n.js' });

	for (const lang of ['zh', 'en']) {
		ctx.SG.setLocale(lang);
		const msg = ctx.SG.t('launch.javaTooOld', { actual: 17, required: 21 });
		assert.notEqual(msg, 'launch.javaTooOld');
		assert.match(msg, /17/);
		assert.match(msg, /21/);
		const btn = ctx.SG.t('launch.installRequiredJava');
		assert.notEqual(btn, 'launch.installRequiredJava');
		assert.ok(btn.length > 0);
	}
});

test('T-74-2: 启动检查动作 install-required-java 渲染按钮并调用 POST /java/install-required（成功回读状态、失败显后端 message）', async () => {
	let failNext = false;
	const javaCalls = [];
	const h = liveLauncher({
		respond: async (pathname) => {
			if (pathname === '/api/instances/b/prelaunch-check') {
				return {
					ok: true,
					issues: [{
						code: 'java.too-old',
						severity: 'warning',
						message: '当前 Java 17 低于该版本要求的 Java 21',
						action: 'install-required-java',
						actionLabel: '下载并使用 Java 21',
					}],
					warnings: ['当前 Java 17 低于该版本要求的 Java 21'],
					errors: [],
					javaInstallMajor: 17,
				};
			}
			return undefined;
		},
	});

	const origFetch = h.ctx.fetch;
	h.ctx.fetch = async (url, init = {}) => {
		const pathname = String(url).split('?')[0];
		if (pathname === '/api/instances/b/java/install-required') {
			javaCalls.push({ method: init.method, body: init.body });
			if (failNext) {
				return {
					ok: false,
					status: 500,
					json: async () => ({ ok: false, error: 'java_install_failed', message: '自动安装 Java 21 失败：网络不可达。' }),
				};
			}
			return {
				ok: true,
				status: 200,
				json: async () => ({ ok: true, instanceId: 'b', requiredMajor: 21, versionMajor: 21, javaPath: 'C:/java21/bin/javaw.exe' }),
			};
		}
		return origFetch(url, init);
	};

	await h.T.doLaunch('b', 'Instance B');
	await h.flush();
	const modalHost = h.get('modalHost');
	const fixBtn = modalHost.querySelector('#pcFix');
	assert.ok(fixBtn, '启动检查必须为 install-required-java 渲染按钮 #pcFix');
	assert.match(modalHost.innerHTML, /下载并使用 Java 21/);

	const stateBefore = h.calls.filter(c => c.path === '/api/state').length;
	await h.click(fixBtn);
	await h.flush();
	assert.equal(javaCalls.length, 1);
	assert.equal(javaCalls[0].method, 'POST');
	assert.equal(javaCalls[0].body, undefined, 'POST /java/install-required 必须无 body');
	assert.ok(h.calls.filter(c => c.path === '/api/state').length > stateBefore, '安装成功后应回读服务端状态');
	assert.match(h.get('toast').textContent, /Java 21/);

	// 失败场景：toast 展示后端 message
	failNext = true;
	await h.T.runPrelaunchAction('install-required-java', 'b', 'java.too-old');
	await h.flush();
	assert.equal(javaCalls.length, 2);
	assert.match(h.get('toast').textContent, /网络不可达/);
});

test('T-74-3: 慢操作统一——设置页代理弹窗保存失败时不提前关窗且按钮复位可重试，成功回读状态再关窗', async () => {
	let failConfig = true;
	const h = liveLauncher();
	const origFetch = h.ctx.fetch;
	h.ctx.fetch = async (url, init = {}) => {
		const pathname = String(url).split('?')[0];
		if (pathname === '/api/config' && init.method === 'POST' && failConfig) {
			return {
				ok: false,
				status: 400,
				json: async () => ({ ok: false, error: 'invalid_proxy', message: '代理端口必须在 1–65535 之间' }),
			};
		}
		return origFetch(url, init);
	};

	await h.go('settings');
	await h.flush();
	const view = h.get('view-settings');
	const proxyBtn = view.querySelector('#btnProxy');
	assert.ok(proxyBtn, '设置页应有代理入口按钮');
	await h.click(proxyBtn);
	await h.flush();

	const modalHost = h.get('modalHost');
	const saveBtn = modalHost.querySelector('#pOk');
	assert.ok(saveBtn, '代理弹窗应有保存按钮 #pOk');

	// ① 失败：不关窗、按钮恢复可点、toast 展示后端 message
	await h.click(saveBtn);
	await h.flush();
	assert.equal(modalHost.hidden, false, '保存失败不得提前关窗');
	assert.equal(modalHost.classList.contains('show'), true, '保存失败时弹窗仍保持显示态');
	assert.equal(saveBtn.disabled, false, '保存失败后按钮必须复位以支持重试');
	assert.match(h.get('toast').textContent, /代理端口必须在 1–65535 之间/);

	// ② 重试成功：回读 /api/state 后关闭弹窗并提示成功
	failConfig = false;
	const stateBefore = h.calls.filter(c => c.path === '/api/state').length;
	await h.click(saveBtn);
	await h.flush();
	assert.ok(h.calls.filter(c => c.path === '/api/state').length > stateBefore, '保存成功后应回读服务端状态');
	assert.equal(modalHost.classList.contains('show'), false, '保存成功后应关闭弹窗');
	assert.match(h.get('toast').textContent, /代理设置已保存/);
});

test('T-74-4: 慢操作与危险确认静态契约——下载任务按钮 finally 复位、三模块删除确认统一走注入 confirm 口径', () => {
	// 下载任务操作按钮必须在 finally 复位 disabled（防永久锁死）
	assert.match(DOWNLOADS_JS, /finally\s*\{[\s\S]*?button\.disabled\s*=\s*false/, 'downloads.js 任务操作必须在 finally 中复位 disabled');

	// downloads.js / settings.js / theme-studio.js 中不允许绕开注入 confirm 直接调裸 confirm(
	assert.doesNotMatch(DOWNLOADS_JS, /(?<![._A-Za-z0-9$])confirm\s*\(\s*t\(/, 'downloads.js 不得绕开 _confirm 直接调用裸 confirm()');
	assert.doesNotMatch(SETTINGS_JS, /(?<![._A-Za-z0-9$])confirm\s*\(\s*t\(/, 'settings.js 不得绕开 D.confirm 直接调用裸 confirm()');
	assert.doesNotMatch(THEME_STUDIO_JS, /(?<![._A-Za-z0-9$])confirm\s*\(\s*t\(/, 'theme-studio.js 不得绕开 D.confirm 直接调用裸 confirm()');
	assert.match(SETTINGS_JS, /D\.confirm\(t\('set\.storageCleanConfirm'\)\)/);
	assert.match(SETTINGS_JS, /D\.confirm\(t\('set\.deleteConfirm'/);
});

test('T-74-5: 空态与失败态文案对齐（原因 + 上限/去向 + CTA）覆盖加载器面板、日志查看器与主题抽屉', () => {
	// 下载行内加载器面板：失败态含原因+去向+重试，全无构建含指引
	assert.match(DOWNLOADS_JS, /dl\.loader\.errorDesc/);
	assert.match(DOWNLOADS_JS, /dl\.loader\.allUnavailableHint/);
	// 日志查看器：失败态含去向说明+重试/打开目录，无匹配含清除筛选+打开目录
	assert.match(LOG_VIEWER_JS, /logs\.loadFailedDesc/);
	assert.match(LOG_VIEWER_JS, /data-log-state="no-match"[\s\S]*?logViewerClearFilters[\s\S]*?logViewerEmptyOpenDir/);
	// 主题抽屉：列表加载失败态含去向说明+重试 CTA
	assert.match(THEME_STUDIO_JS, /theme\.loadFailedDesc/);
	assert.match(THEME_STUDIO_JS, /themeBtnReload/);
});
