'use strict';
/*
 * v2-support-error-card.test.cjs —— R4 / W1-3 前端契约：
 *   可解释错误目录（与 C# SupportErrorCatalog 同码） + 日志页错误卡 + 脱敏诊断包本地预览/下载接线。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const core = require(path.join(ROOT, 'ui', 'v2', 'v2-workspace-core.js'));

const shellJs = read('ui/v2/v2-shell.js');
const viewsCss = read('ui/v2/v2-views.css');
const csharpCatalog = read('dev/PineglowLauncher/Pineglow.Launcher.Services/SupportErrorCatalog.cs');

test('SUPPORT-1: 错误目录结构完整，且每条最多两个主操作', () => {
	const all = core.SUPPORT_ERRORS;
	assert.ok(all.length >= 12, '至少 12 个错误码');
	const codes = all.map(e => e.code);
	assert.equal(new Set(codes).size, codes.length, '错误码唯一');
	for (const entry of all) {
		assert.match(entry.code, /^PG-[A-Z0-9]+-\d{3}$/);
		assert.ok(entry.title && entry.summary);
		assert.ok(Array.isArray(entry.causes) && entry.causes.length >= 1 && entry.causes.length <= 3, entry.code + ' 可能原因 1-3 条');
		assert.ok(Array.isArray(entry.actions) && entry.actions.length >= 1 && entry.actions.length <= 2, entry.code + ' 恢复动作 1-2 条');
		assert.equal(new Set(entry.actions.map(a => a.key)).size, entry.actions.length, entry.code + ' 动作 key 唯一');
		for (const action of entry.actions) assert.ok(action.key && action.label);
		assert.ok(core.supportErrorFamilyLabel(entry.family) !== '其它', entry.code + ' 错误族有中文标签');
		assert.equal(typeof entry.retryable, 'boolean');
	}
	for (const code of ['PG-NET-001', 'PG-NET-429', 'PG-NET-002', 'PG-AUTH-001', 'PG-JAVA-001', 'PG-JAVA-002', 'PG-MEM-001', 'PG-MOD-001', 'PG-FILE-001', 'PG-DISK-001', 'PG-INTEGRITY-001', 'PG-WV2-001', 'PG-WV2-002']) {
		assert.ok(codes.includes(code), '缺少错误码 ' + code);
	}
});

test('SUPPORT-2: 前后端错误码目录保持同一集合（防两边漂移）', () => {
	const csharpCodes = new Set([...csharpCatalog.matchAll(/"(PG-[A-Z0-9]+-\d{3})"/g)].map(m => m[1]));
	const jsCodes = new Set(core.SUPPORT_ERRORS.map(e => e.code));
	assert.deepEqual([...jsCodes].sort(), [...csharpCodes].sort());
});

test('SUPPORT-3: 日志文本归类命中相近错误码，不确定时返回 null', () => {
	const cases = [
		['HTTP 429 Too Many Requests', 'PG-NET-429'],
		['System.Net.Http.HttpRequestException: 请求超时', 'PG-NET-002'],
		['java.lang.OutOfMemoryError: Java heap space', 'PG-MEM-001'],
		['java.lang.UnsupportedClassVersionError: requires Java 21', 'PG-JAVA-002'],
		['未找到可用的 Java 运行时', 'PG-JAVA-001'],
		['Missing or unsupported mod dependency: fabric-api', 'PG-MOD-001'],
		['The process cannot access the file because it is being used by another process', 'PG-FILE-001'],
		['There is not enough space on the disk.', 'PG-DISK-001'],
		['SHA-1 checksum mismatch for libraries/foo.jar', 'PG-INTEGRITY-001'],
		['CoreWebView2 initialization failed with 0x80070002', 'PG-WV2-002'],
		['WebView2 runtime not found on this machine', 'PG-WV2-001'],
		['invalid session token expired', 'PG-AUTH-001'],
		['Name or service not known (api.example.invalid)', 'PG-NET-001'],
		['[14:20:09] [Render thread/ERROR]: java.lang.OutOfMemoryError: Java heap space', 'PG-MEM-001'],
	];
	for (const [text, expected] of cases) {
		const hit = core.supportErrorForText(text);
		assert.ok(hit, '未归类: ' + text);
		assert.equal(hit.code, expected, text);
		assert.ok(hit.actions.length >= 1 && hit.actions.length <= 2);
	}
	for (const text of [null, undefined, '', '   ', 'Everything is fine; player joined the world.']) {
		assert.equal(core.supportErrorForText(text), null, '不得对无信号文本硬猜错误码');
	}
});

test('SUPPORT-4: 日志页错误卡 + 脱敏诊断包预览/下载接线完整，且不上传', () => {
	const start = shellJs.indexOf('R4 / W1-3：可解释错误卡 + 脱敏诊断包');
	assert.ok(start > 0, '缺少支持面板实现块');
	const block = shellJs.slice(start, shellJs.indexOf('function renderLogsTab(container)', start));

	assert.ok(shellJs.includes('id="v2SupportErrorCard" role="alert" data-error-code="${esc(card.code)}"'));
	assert.ok(shellJs.includes('可能原因：${esc(card.causes.join'));
	assert.ok(shellJs.includes('建议操作：${esc(card.actions.map(a => a.label).join'));
	assert.ok(shellJs.includes('以上为可能原因，不是对当前环境的确定判定'));
	assert.ok(shellJs.includes('data-support-action="copy-error"'));
	assert.ok(shellJs.includes('data-support-action="open-logs"'));
	assert.ok(shellJs.includes("const supportCard = (errorLine && !STATE.logTailError) ? renderSupportErrorCard(errorLine) : '';"));

	assert.ok(shellJs.includes('id="v2BtnSupportBundle"'));
	assert.ok(shellJs.includes('id="v2SupportBundlePreview" role="region" aria-label="脱敏诊断包内容预览"'));
	assert.ok(shellJs.includes('仅本地生成 · 不上传'));
	assert.ok(shellJs.includes('将包含（白名单）：'));
	assert.ok(shellJs.includes('不会包含：'));
	assert.ok(shellJs.includes('id="v2BtnDownloadBundle"'));
	assert.ok(shellJs.includes("sgJson('/api/support/bundle/preview')"));
	assert.ok(shellJs.includes("fetch('/api/support/bundle', { headers: { 'X-Pineglow-Token': token } })"));
	assert.ok(shellJs.includes("preview.uploaded === true || preview.generatedLocally === false"));
	assert.ok(shellJs.includes('脱敏诊断包已生成并保存到本机（未上传）'));
	assert.ok(shellJs.includes("if (e.target.closest('#v2BtnSupportBundle')) { await openSupportBundlePreview(); return; }"));
	assert.ok(shellJs.includes("if (e.target.closest('#v2BtnDownloadBundle')) { await downloadSupportBundle(); return; }"));
	assert.doesNotMatch(block, /sendBeacon|FormData|XMLHttpRequest|https?:\/\//i, '诊断包只在本地 API 生成，不得上传或外发');
	assert.equal((block.match(/fetch\(/g) || []).length, 1, '仅允许下载 ZIP 的一次本地 fetch');

	assert.ok(viewsCss.includes('.v2-update-panel,\n.v2-support-panel {'), '支持面板复用 update-panel 样式（不新增预算）');
});

test('R10-UPDATE: 更新说明固定展示 SHA-256 / 来源 commit / tag / 验签状态，且只信后端验签结果', () => {
	const updateApi = read('dev/PineglowLauncher/Pineglow.Launcher.Services/LocalApiService.Update.cs');
	assert.ok(updateApi.includes('sha256 = manifest.Sha256, sourceCommit = manifest.SourceCommit, sourceTag = manifest.SourceTag'));
	assert.ok(updateApi.includes('signatureVerified = true, signatureKeyId = manifest.KeyId'));
	assert.ok(updateApi.includes('fallbackReleasePageUrl = assess.FallbackReleasePageUrl, sourceUnreliable = assess.SourceUnreliable'));

	assert.ok(shellJs.includes('data-update-provenance="true"'));
	assert.ok(shellJs.includes('data-update-sha256="true"'));
	assert.ok(shellJs.includes('data-update-source-tag="true"'));
	assert.ok(shellJs.includes('data-update-source-commit="true"'));
	assert.ok(shellJs.includes('data-update-signature="true"'));
	assert.ok(shellJs.includes('清单签名'));
	assert.ok(shellJs.includes('已验证 · '));
	assert.ok(shellJs.includes("chk.signatureVerified === true ? '已验证 · '"));
	assert.ok(shellJs.includes('${provenanceRow}'));

	// 不静默信任：只有通过强制验签的清单才进入 update/check 成功响应（失败只有 error/attempts）。
	const fetchBlock = updateApi.slice(updateApi.indexOf('if (!fetch.Ok || fetch.Manifest == null || string.IsNullOrWhiteSpace(fetch.Manifest.Version))'), updateApi.indexOf('UpdateManifest manifest = fetch.Manifest;'));
	assert.ok(fetchBlock.includes('updateAvailable = assess.UpdateAvailable'), '失败分支不返回 sha256/tag/验签成功字段');
	assert.equal(fetchBlock.includes('signatureVerified'), false);
});

test('W2-3-RECOVERY-UI: v2 日志页列出恢复点，仅完整性校验通过的点可一键恢复并提示 pre-restore', () => {
	const js = read('ui/v2/v2-shell.js');
	const mock = read('docs/design/v2-2026-12/scenarios/mock-server.cjs');
	for (const anchor of ['async function loadRecoveryPoints()', 'async function restoreRecoveryPoint(snapshotId)', 'function renderRecoveryPointsPanel()', "sgJson('/api/instances/' + encodeURIComponent(inst.id) + '/recovery-points')", '/recovery-points/restore', 'data-recovery-restore=', 'data-recovery-valid=', 'data-recovery-point=', '恢复前会先校验恢复点完整性并另存当前状态为 pre-restore 恢复点', "if (tab === 'logs') { await loadLogTail(); await loadRecoveryPoints(); await loadLaunchPipeline(); }", "const restoreEl = e.target.closest('[data-recovery-restore]')"]) {
		assert.ok(js.includes(anchor), anchor);
	}
	assert.ok(js.includes("const btn = p.valid"));
	assert.ok(js.includes("? `${busy ? '恢复中…' : '恢复到此恢复点'}`") || js.includes("'恢复到此恢复点'"));
	assert.ok(js.includes("${recoveryPanel}"));
	assert.ok(mock.includes('/recovery-points$/.exec(p)'));
	assert.ok(mock.includes('/recovery-points\\/restore$/.exec(p)'));
});

test('W2-3-RECOVERY-LEFTOVERS: 恢复点面板展示异常退出残留并建议恢复', () => {
	const js = read('ui/v2/v2-shell.js');
	const mock = read('docs/design/v2-2026-12/scenarios/mock-server.cjs');
	for (const anchor of ['STATE.recoveryLeftovers', 'data-recovery-leftovers="true"', '检测到上次异常退出的残留', '建议先恢复到完整性已校验的恢复点', 'tempFiles.concat(staging)', 'stagingDirectories']) {
		assert.ok(js.includes(anchor), anchor);
	}
	assert.ok(mock.includes('leftovers: { tempFiles:'));
	assert.ok(mock.includes('crashed-update.staging'));
});

test('W2-3-RECOVERY-CREATE-UI: 恢复点面板提供新建恢复点按钮（只快照），成功 toast 并刷新列表', () => {
	const js = read('ui/v2/v2-shell.js');
	const mock = read('docs/design/v2-2026-12/scenarios/mock-server.cjs');
	for (const anchor of ['data-recovery-create="true"', '新建恢复点', 'async function createRecoveryPoint()', 'creatingRecoveryPoint', "'/recovery-points', { method: 'POST', body: '{}' }", '已新建恢复点：', '暂无恢复点']) assert.ok(js.includes(anchor), anchor);
	assert.ok(mock.includes("recoveryMatch && req.method === 'POST'"));
	assert.ok(mock.includes('manual-20261225-120000000'));
});

test('W2-4-LAUNCH-UI: 日志页读取最近一次启动步骤并对账，失败可定位步骤与错误码', () => {
	const js = read('ui/v2/v2-shell.js');
	const mock = read('docs/design/v2-2026-12/scenarios/mock-server.cjs');
	assert.ok(js.includes("sgJson('/api/instances/' + encodeURIComponent(inst.id) + '/launch-pipeline')"));
	assert.ok(js.includes('async function loadLaunchPipeline()'));
	assert.ok(js.includes("if (tab === 'logs') { await loadLogTail(); await loadRecoveryPoints(); await loadLaunchPipeline(); }"));
	assert.ok(js.includes('function renderLaunchPipelinePanel()'));
	for (const anchor of ['id="v2LaunchPipelinePanel"', 'data-launch-step=', 'data-launch-status=', 'data-launch-error-code=', 'data-launch-failed-step=', 'data-launch-error="true"', '进程登记对账']) assert.ok(js.includes(anchor), anchor);
	assert.ok(js.includes("failedStepId || '—'"));
	assert.ok(js.includes('pid + 启动时间精确匹配'));
	assert.ok(js.includes("await loadLaunchPipeline();") && js.includes('${launchPanel}'));
	assert.ok(mock.includes('/launch-pipeline$/.exec(p)'));
});

test('W2-1-JOBS-DRAWER: v2 状态坞任务抽屉只消费 /api/jobs，按 cancellable/pausable 能力显示控制', () => {
	const js = read('ui/v2/v2-shell.js');
	const mock = read('docs/design/v2-2026-12/scenarios/mock-server.cjs');
	for (const anchor of ['function ensureJobsDrawer()', 'function renderJobsDrawer()', 'async function loadJobs()', 'async function runJobAction(', "sgJson('/api/jobs')", "data-job-action=\"pause\"", "data-job-action=\"resume\"", "data-job-action=\"cancel\"", 'data-job-cancellable="${j.cancellable', 'data-job-pausable="${j.pausable', '此任务当前无可用的暂停/取消操作。', "await runJobAction(jobActionEl.getAttribute('data-job-target'), jobActionEl.getAttribute('data-job-action'))", "loadJobs();\n\t}"]) {
		assert.ok(js.includes(anchor), anchor);
	}
	assert.ok(js.includes("if (j.pausable && phase === 'running')"));
	assert.ok(js.includes("if (j.pausable && phase === 'paused')"));
	assert.ok(js.includes("if (j.cancellable && ['queued', 'running', 'paused'].includes(phase))"));
	assert.ok(mock.includes("p === '/api/jobs' && req.method === 'GET'"));
	assert.ok(mock.includes('jobAct && req.method === \'POST\''));
});

test('W3-1-DIAGNOSTICS-UI: 日志页下载来源诊断面板消费被动记录并显示命中/回退/尝试/失败/时间', () => {
	const js = read('ui/v2/v2-shell.js');
	const mock = read('docs/design/v2-2026-12/scenarios/mock-server.cjs');
	for (const anchor of ['async function loadDownloadSources()', 'function renderDownloadSourcesPanel()', "sgJson('/api/diagnostics/download-sources')", 'id="v2DownloadSourcesPanel"', 'data-source-count=', 'data-source-policy=', 'data-source-record=', 'data-source-succeeded=', 'data-source-fallback=', '已回退到备选', '首选 ${esc(preferred)} → 备选', '被动记录 · 不主动探测', '不会为探测而发额外请求', "if (tab === 'logs') { await loadLogTail(); await loadDownloadSources(); }"]) {
		assert.ok(js.includes(anchor), anchor);
	}
	assert.ok(js.includes('未下载的资源类暂无记录'));
	assert.ok(mock.includes("p === '/api/diagnostics/download-sources'"));
});

test('W3-1-SOURCE-HISTORY: 下载来源面板显示配置源/用户覆盖/最近成功失败/连续失败', () => {
	const js = read('ui/v2/v2-shell.js');
	const mock = read('docs/design/v2-2026-12/scenarios/mock-server.cjs');
	for (const anchor of ['data-source-setting=', '当前下载源：', '（用户覆盖）', 'r.lastSuccessAt', 'r.lastFailureAt', 'r.consecutiveFailures', '连续失败', '最近成功', '最近失败']) assert.ok(js.includes(anchor), anchor);
	assert.ok(mock.includes('downloadSource: \'bmclapi\''));
	assert.ok(mock.includes('consecutiveFailures: 0'));
});

test('W3-2-ACCOUNT-SESSION-UI: 账号卡与设置页渲染服务端 session 状态/摘要/可用范围/下一步', () => {
	const js = read('ui/v2/v2-shell.js');
	const mock = read('docs/design/v2-2026-12/scenarios/mock-server.cjs');
	for (const anchor of ['data-account-session=', 'data-account-session-label=', 'data-account-next-action=', 'data-account-session-summary="true"', '可用范围：', '下一步：', 'const sessionLabel = acc && acc.session', "modeText + sessionLabel", "'needs_relogin', 'expired_refreshable', 'third_party_incomplete', 'access_expiring_relogin'", 'session.canLaunchOnline', 'session.canLaunchOffline', 'session.canRefresh', 'session.canRelogin']) assert.ok(js.includes(anchor), anchor);
	assert.ok(mock.includes("state: 'offline_ready', label: '离线可用'"));
	assert.ok(mock.includes("state: 'expired_refreshable', label: '会话已过期 · 可刷新'"));
	assert.ok(mock.includes("nextAction: '刷新会话'"));
	assert.ok(read('ui/js/api.js').includes('session: a.session || null'));
});

test('W3-2-REFRESH-ACTION: 账号卡仅对可刷新会话显示刷新按钮，调用 POST refresh-session 并更新状态', () => {
	const js = read('ui/v2/v2-shell.js');
	const mock = read('docs/design/v2-2026-12/scenarios/mock-server.cjs');
	for (const anchor of ['data-account-refresh=', "STATE.accountRefreshingId === a.id ? '刷新中…' : '刷新会话'", "session && session.canRefresh", "closest('[data-account-refresh]')", "'/refresh-session', { method: 'POST', body: '{}' }", "toast('刷新会话失败：'", '账号与存档保持不变', 'Object.assign({}, a, res.account)']) assert.ok(js.includes(anchor), anchor);
	assert.ok(mock.includes("/refresh-session$/.exec(p)"));
	assert.ok(mock.includes("message: '会话已刷新；账号与存档保持不变。'"));
});

test('W3-2-REMOVE-ACCOUNT: 账号卡两步确认移除账号（保留存档），成功后刷新账号列表与提示', () => {
	const js = read('ui/v2/v2-shell.js');
	const mock = read('docs/design/v2-2026-12/scenarios/mock-server.cjs');
	for (const anchor of ['data-account-remove=', "accounts.length > 1 ?", '移除账号（保留存档）', '再点一次确认移除', 'STATE.pendingRemoveAccountId', 'STATE.accountRemovingId', "closest('[data-account-remove]')", "'/api/accounts/' + encodeURIComponent(accountId), { method: 'DELETE' }", "toast('已移除账号，存档与实例保持不变')", "toast('移除账号失败：'"]) assert.ok(js.includes(anchor), anchor);
	assert.ok(mock.includes("delAcc && req.method === 'DELETE'"));
});

test('W3-2-RELOGIN-ACTION: 非 active 微软账号提供重新登录，设备码面板可打开授权页/检查状态/取消', () => {
	const js = read('ui/v2/v2-shell.js');
	const mock = read('docs/design/v2-2026-12/scenarios/mock-server.cjs');
	for (const anchor of ['function renderAccountReloginBox()', 'data-account-relogin-start=', 'data-account-relogin=', 'data-account-relogin-code=', "session.state !== 'active' && session.state !== 'expiring'", '重新登录', '设备码：', '保留账号与存档', '打开验证页', '我已完成授权，检查状态', "sgJson('/api/accounts/microsoft/device', { method: 'POST', body: '{}' })", "sgJson('/api/accounts/microsoft/device/poll', { method: 'POST', body: '{}' })", "toast('重新登录成功；账号与存档保持不变')", "data-account-relogin-cancel"]) assert.ok(js.includes(anchor), anchor);
	assert.ok(mock.includes("p === '/api/accounts/microsoft/device'"));
	assert.ok(mock.includes("p === '/api/accounts/microsoft/device/poll'"));
	assert.ok(mock.includes('ABCD-1234'));
});

test('W3-2-REMOVE-REFRESH-MAP: 移除账号成功后优先用完整 getAccounts 映射刷新账号/选中项，mock GET /api/accounts 有状态', () => {
	const js = read('ui/v2/v2-shell.js');
	const mock = read('docs/design/v2-2026-12/scenarios/mock-server.cjs');
	for (const anchor of ['let refreshedAccounts = null;', 'typeof window.SG.api.getAccounts === \'function\'', 'const data = await window.SG.api.getAccounts();', 'if (refreshedAccounts) {', '优先用完整 getAccounts 映射', 'STATE.selectedAccountId = selected ? selected.id : null;']) assert.ok(js.includes(anchor), anchor);
	for (const anchor of ['let mockAccountRemoved = false;', 'function mockAccountFixtures()', "if (p === '/api/accounts' && req.method === 'GET')", 'mockAccountRemoved = true;']) assert.ok(mock.includes(anchor), anchor);
});

test('W3-2-ERROR-CODE-TOAST: sgJson 保留服务端 errorCode，刷新/重登失败 toast 显示 [错误码]', () => {
	const js = read('ui/v2/v2-shell.js');
	const mock = read('docs/design/v2-2026-12/scenarios/mock-server.cjs');
	for (const anchor of ['function errCodeText(err)', "err.code = (payload && (payload.errorCode || payload.code)) || '';", "err.status = res.status;", 'err.payload = payload;', "'刷新会话失败：' + errCodeText(err)", "'检查登录状态失败：' + errCodeText(err)", "'无法开始重新登录：' + errCodeText(err)"]) assert.ok(js.includes(anchor), anchor);
	assert.ok(mock.includes('mockFlags.refreshFail'));
	assert.ok(mock.includes("errorCode: 'ACCOUNT-REFRESH-FAILED'"));
});

test('W3-3-OFFLINE-UI: 浏览器离线事件显示非阻塞离线徽标与本地可用提示，恢复后清除', () => {
	const js = read('ui/v2/v2-shell.js');
	for (const anchor of ['networkOnline: true', "addEventListener('offline'", "addEventListener('online'", 'STATE.networkOnline = false;', 'STATE.networkOnline = true;', 'id="v2OfflineBadge"', '离线模式 · 本地可用', '本地实例仍可启动，远端内容与更新检查暂不可用', '网络已恢复：可重试远端内容、更新检查或下载操作', 'renderBreadcrumb();']) assert.ok(js.includes(anchor), anchor);
});

test('W3-3-UPDATE-CACHE-UI: 更新检查缓存回退显示时间戳并明确不代表当前在线', () => {
	const js = read('ui/v2/v2-shell.js');
	for (const anchor of ['data-update-cache="true"', '离线缓存：远端更新源暂不可达', '不代表当前在线，请恢复网络后重试', 'chk.fromCache', 'res.fromCache', '显示离线缓存清单', 'res.cachedAt']) assert.ok(js.includes(anchor), anchor);
});

test('W3-3-CLEAR-CACHE-UI: 更新页提供清除离线缓存按钮，调用 POST /api/update/cache/clear 并清理缓存提示', () => {
	const js = read('ui/v2/v2-shell.js');
	const mock = read('docs/design/v2-2026-12/scenarios/mock-server.cjs');
	for (const anchor of ['id="v2BtnClearUpdateCache"', '清除离线缓存', '离线更新缓存', "sgJson('/api/update/cache/clear', { method: 'POST', body: '{}' })", '已清除本机离线更新清单缓存', 'STATE.updateCheck = null;']) assert.ok(js.includes(anchor), anchor);
	assert.ok(mock.includes("p === '/api/update/cache/clear' && req.method === 'POST'"));
});

test('C-1-STATE-SCHEMA: /api/state 与服务端配置带 schemaVersion，v2 加载时记录顶层与配置版本', () => {
	const js = read('ui/v2/v2-shell.js');
	// 2026-12-27：config 投影拆到 LocalApiService.StateView.cs（Instances.cs 顶到 600 行上限），
	// 两处都是同一个 /api/state 响应，断言口径不变、读取的文件跟着拆。
	const api = read('dev/PineglowLauncher/Pineglow.Launcher.Services/LocalApiService.Instances.cs')
		+ '\n' + read('dev/PineglowLauncher/Pineglow.Launcher.Services/LocalApiService.StateView.cs');
	const model = read('dev/PineglowLauncher/Pineglow.Launcher.Models/AppConfig.cs');
	const apiJs = read('ui/js/api.js');
	assert.ok(js.includes("STATE.schemaVersion = Number(data.schemaVersion) || 0;"));
	assert.ok(js.includes("STATE.configSchemaVersion = Number(data.config && data.config.schemaVersion) || 0;"));
	assert.ok(js.includes('schemaVersion: 0,'));
	assert.ok(api.includes('schemaVersion = AppConfig.CurrentSchemaVersion,'));
	assert.ok(api.includes('schemaVersion = config.SchemaVersion,'));
	assert.ok(model.includes('public const int CurrentSchemaVersion = 1;'));
	assert.ok(model.includes('[JsonPropertyName("schemaVersion")]'));
	assert.ok(apiJs.includes('schemaVersion: Number(data.schemaVersion) || 0,'));
	assert.ok(apiJs.includes('schemaVersion: Number(data.config.schemaVersion) || 0,'));
});

test('C-1-FUTURE-READONLY: 未来 schemaVersion 配置显示只读徽标/警示并禁用保存', () => {
	const js = read('ui/v2/v2-shell.js');
	for (const anchor of ['function isFutureSchema()', 'configVersion > current', 'id="v2SchemaFutureBadge"', '配置只读 · schemaVersion', 'id="v2SchemaFutureBanner"', '已启用只读保护：不会保存更改，请升级启动器后再修改设置', 'STATE.settingsSaving || isFutureSchema()', 'STATE.isettingsSaving || isFutureSchema()', "if (isFutureSchema()) { toast('配置来自更新版本，已启用只读保护：请升级启动器后再保存。'); return; }"]) assert.ok(js.includes(anchor), anchor);
});

test('W3-4-QUICK-SETTINGS: 设置首屏常用 6 项渐进披露并跳转到对应分组', () => {
	const js = read('ui/v2/v2-shell.js');
	for (const anchor of ['function renderSettingsQuickCard()', 'id="v2SettingsQuick"', 'data-set-group-body="quick"', 'data-quick-summary=', 'data-quick-value=', 'data-quick-jump=', '常用设置', '渐进披露', 'Java 运行时', '主题外观', '更新状态', '内存分配', '${renderSettingsQuickCard()}', "closest('[data-quick-jump]')", "STATE.settingsGroup = quickJumpBtn.getAttribute('data-quick-jump');"]) assert.ok(js.includes(anchor), anchor);
});

test('W3-4-SETTINGS-SEARCH: 设置分组搜索只过滤目录、保持输入与清除', () => {
	const js = read('ui/v2/v2-shell.js');
	for (const anchor of ["settingsSearch: ''", 'id="v2SettingsSearch"', 'aria-label="搜索设置分组"', 'visibleGroups', '没有匹配的设置分组', "e.target.id !== 'v2SettingsSearch'", "STATE.settingsSearch = e.target.value || '';", "closest('#v2BtnClearSettingsSearch')", 'v2BtnClearSettingsSearch']) assert.ok(js.includes(anchor), anchor);
});

test('W3-4-A11Y-PREFS: 字号缩放/紧凑密度/减少动效/高对比运行时生效并本机持久化', () => {
	const js = read('ui/v2/v2-shell.js');
	const css = read('ui/v2/v2-tokens.css');
	for (const anchor of ["A11Y_STORAGE_KEY = 'pg.v2.a11y.v1'", 'function loadA11yPrefs()', 'function saveA11yPrefs()', 'function applyA11yPrefs()', 'A11Y_FONT_VARS', 'A11Y_COMPACT_VARS', 'A11Y_HC_KEYS', 'root.dataset.rm = \'1\'', 'function renderAccessibilityGroup()', "key: 'accessibility'", 'data-a11y-font=', 'data-a11y-density=', 'data-a11y-toggle=', '字号缩放', '高对比文本与边框', '偏好保存在本机', 'applyA11yPrefs();', "closest('[data-a11y-font]')", "closest('[data-a11y-density]')", "closest('[data-a11y-toggle]')"]) assert.ok(js.includes(anchor), anchor);
	assert.ok(css.includes('[data-rm="1"] *{animation:none!important;transition:none!important}'));
});

test('W3-4-CONTRAST-AUDIT: 深/浅主题 fg/fg-2/fg-3 在 frame/canvas/surface/surface-2/surface-3 上均达 WCAG AA >=4.5', () => {
	const css = read('ui/v2/v2-tokens.css');
	const darkStart = css.indexOf(':root {');
	const lightStart = css.indexOf(':root[data-theme="light"]');
	const restStart = css.indexOf('*, *::before');
	assert.ok(darkStart >= 0 && lightStart > darkStart && restStart > lightStart, 'tokens 结构应包含 dark/light 两套变量');
	const parse = (block) => { const out = {}; for (const m of block.matchAll(/--v2-([a-z0-9-]+):\s*(#[0-9A-Fa-f]{6})/g)) out[m[1]] = m[2]; return out; };
	const themes = { dark: parse(css.slice(darkStart, lightStart)), light: parse(css.slice(lightStart, restStart)) };
	const lum = (hex) => { const c = [0, 2, 4].map(i => parseInt(hex.slice(1 + i, 3 + i), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
	const ratio = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
	for (const [name, vars] of Object.entries(themes)) {
		for (const fg of ['fg', 'fg-2', 'fg-3']) {
			for (const bg of ['frame', 'canvas', 'surface', 'surface-2', 'surface-3']) {
				assert.ok(vars[fg] && vars[bg], `${name}: 缺少 ${fg}/${bg}`);
				const r = ratio(vars[fg], vars[bg]);
				assert.ok(r >= 4.5, `${name} ${fg}(${vars[fg]}) on ${bg}(${vars[bg]}) 对比度 ${r.toFixed(2)} < 4.5`);
			}
		}
	}
});

test('W3-4-HC-CONTRAST: 高对比配色常量三档文本对五档表面均 >=4.5，焦点环 >=3.0（深浅两套）', () => {
	const js = read('ui/v2/v2-shell.js');
	const m = js.match(/const A11Y_HC = (\{[\s\S]*?\n\t\});/);
	assert.ok(m, '应能读取 A11Y_HC 常量');
	const palettes = Function('return (' + m[1] + ');')();
	const lum = (hex) => { const h = hex.replace('#', ''); const c = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
	const ratio = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
	for (const name of ['light', 'dark']) {
		const vars = palettes[name];
		for (const fg of ['--v2-fg', '--v2-fg-2', '--v2-fg-3']) {
			for (const bg of ['--v2-frame', '--v2-canvas', '--v2-surface', '--v2-surface-2', '--v2-surface-3']) {
				assert.match(vars[fg], /^#[0-9A-Fa-f]{6}$/, `${name} ${fg}`);
				const r = ratio(vars[fg], vars[bg]);
				assert.ok(r >= 4.5, `高对比 ${name} ${fg}(${vars[fg]}) on ${bg}(${vars[bg]}) = ${r.toFixed(2)} < 4.5`);
			}
		}
		for (const bg of ['--v2-frame', '--v2-canvas', '--v2-surface']) {
			const r = ratio(vars['--v2-focus-ring'], vars[bg]);
			assert.ok(r >= 3.0, `高对比 ${name} 焦点环 on ${bg} = ${r.toFixed(2)} < 3.0`);
		}
	}
});


test('W3-4-LAYOUT-LIMITS: 紧凑+125% 下账号卡第二行与设置搜索框不折行/不截断提示', () => {
	const css = read('ui/v2/v2-shell.css');
	const js = read('ui/v2/v2-shell.js');
	// 账号名与模式行共用省略号规则：任何一档字号/密度都不允许把「离线可用」拆成两行
	assert.ok(css.includes('.v2-account-name,.v2-account-mode{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'), '账号名/模式行必须共用 nowrap + ellipsis 规则');
	// 搜索框提示语要短到在紧凑侧栏里读得完，且仍能被用户理解
	assert.ok(js.includes('placeholder="搜索设置分组"'), '设置搜索框 placeholder 必须是短文案');
	assert.ok(!js.includes('placeholder="搜索设置分组（如 Java、下载源、主题）"'), '不允许回到会被截断的长提示');
});


test('W3-4-APPEARANCE-SAVE: 外观分组也必须有「保存设置」，否则浅色只是预览、重启丢失', () => {
	const js = read('ui/v2/v2-shell.js');
	// 外观页曾经刻意不渲染保存按钮，导致用户点了「浅色」却没有落盘入口（真机重启验证时发现）。
	assert.ok(js.includes('data-appearance-save-hint="true"'), '外观分组需要保存说明');
	assert.ok(js.includes('外观改动会作为「自定义预览」即时生效；点「保存设置」后写入配置，重启仍生效。'), '需要明确告知预览与保存的区别');
	assert.ok(!js.includes("${key === 'appearance' ? '' : `"), '不允许再让外观分组跳过保存按钮');
	assert.ok(js.includes('draft.appearance = STATE.themeOverride;'), '保存草稿要带上主题覆盖');
});


test('W3-4-MOTION: 交互动效到位——行按压/指标卡 hover/列表 stagger 用 JS 序号 + calc 驱动', () => {
	const views = read('ui/v2/v2-views.css');
	const shell = read('ui/v2/v2-shell.js');
	const audit = read('scripts/check-css-tokens.cjs');
	assert.ok(views.includes(':is(.v2-mod-row,.v2-world-row,.v2-content-row,.v2-version-row,.v2-news-item,.v2-server-row,.v2-pack-row):active{transform:translateY(1px)}'), '列表行按压反馈');
	assert.ok(views.includes('.v2-metric:hover{transform:translateY(-1px);border-color:var(--v2-border-strong)}'), '指标卡 hover 上浮');
	assert.ok(views.includes('animation:v2-stagger-in var(--v2-dur-medium) var(--v2-ease-entry) both'), 'stagger 基础动画规则');
	assert.ok(!views.includes(':nth-child(2) { animation-delay: 30ms'), '旧的逐条 delay 规则应已移除');
	assert.ok(shell.includes("el.style.animationDelay = (Math.min(i, 7) * 30) + 'ms';"), 'JS 按序号写 animation-delay（不引入运行时 token）');
	assert.ok(audit.includes('const RUNTIME_ONLY_TOKENS = new Set();'), '审计无运行态豁免（CT-02 契约）');
	assert.ok(read('ui/v2/v2-tokens.css').includes('animation-name: none !important'), '减少动效守卫仍在');
});


test('W3-3-ONLINE-SIGNAL: 离线判定必须结合后端被动外呼统计，navigator.onLine 只做兜底', () => {
	const js = read('ui/v2/v2-shell.js');
	assert.ok(js.includes("sgJson('/api/network')"), '必须从 /api/network 读取被动外呼统计');
	assert.ok(js.includes('res.online === null || res.online === undefined'), 'online=null（尚无数据）时不得擅自杀成离线');
	assert.ok(js.includes("if (STATE.networkOnline === online) return;"), '状态未变时不重复渲染');
	assert.ok(js.includes("document.visibilityState === 'visible'"), '定时刷新只在页面可见时执行');
	assert.ok(js.includes("const offlineBadge = STATE.networkOnline === false"), '离线徽标仍由 STATE.networkOnline 驱动');
});


// C# 侧的契约在 dev/PineglowLauncher.Tests 里，这里只钉前端约定：加载器安装结果要能显示「自动恢复点是否落成功」。
test('W2-3-LOADER-RECOVERY-API: 加载器安装返回必须区分「已落恢复点」与「跳过及原因」', () => {
	const loaders = read('dev/PineglowLauncher/Pineglow.Launcher.Services/LocalApiService.Loaders.cs');
	const rp = read('dev/PineglowLauncher/Pineglow.Launcher.Services/LocalApiService.RecoveryPoints.Create.cs');
	assert.ok(loaders.includes('ScopedBackup.Create('), '安装加载器前要做定向备份');
	assert.ok(loaders.includes('new[] { "versions", "launcher_profiles.json" }'), '备份范围必须是加载器真正会改的文件');
	assert.ok(loaders.includes('recoveryPointSkipReason = loaderRecoverySkipReason'), '跳过时必须把原因回给界面');
	assert.ok(rp.includes('实例超过自动恢复点上限'), '整份快照超限的原因仍要写明（供其它路径复用）');
	assert.ok(read('dev/PineglowLauncher/Pineglow.Launcher.Services/ScopedBackup.cs').includes('只写不删'), '定向回滚必须只写不删');
});


test('W2-3-SCOPED-UI: 日志页列出加载器定向备份，一键回滚并明确「只写不删」', () => {
	const js = read('ui/v2/v2-shell.js');
	for (const anchor of ['async function loadScopedBackups()', 'async function restoreScopedBackup(backupId)', 'function renderScopedBackupsPanel()']) {
		assert.ok(js.includes(anchor), anchor);
	}
	assert.ok(js.includes("sgJson('/api/instances/' + encodeURIComponent(inst.id) + '/recovery-points/scoped')"), '必须读定向备份列表');
	assert.ok(js.includes("data-scoped-restore="), '每条要有回滚按钮');
	assert.ok(js.includes("'/restore-scoped'"), '回滚打到 restore-scoped');
	assert.ok(js.includes('实例中的其它文件未改动、未删除'), '必须明确告知只写不删');
	assert.ok(js.includes('${scopedPanel}'), '面板要渲染到日志页');
});
