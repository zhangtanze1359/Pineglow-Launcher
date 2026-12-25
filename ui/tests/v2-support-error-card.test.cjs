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
