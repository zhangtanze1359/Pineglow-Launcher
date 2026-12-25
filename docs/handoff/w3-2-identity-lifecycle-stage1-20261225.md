# W3-2（R9 身份分层 + 令牌生命周期自助恢复）第一阶段交付记录

> 工作树 `pg-w3-r9-20261225`，分支 `feat/w3-identity-lifecycle-20261225`（从 Wave 1 验收线 `b239148` 新开）。状态：**仅账号会话状态分类与 API 摘要**；账号卡 UI、一键刷新/重新登录/移除保留存档、导出脱敏抽检未开始。

## 已交付

- `AccountSessionClassifier.cs`（纯函数，不读取/不输出令牌、邮箱）：
  - `AccountSessionStatus(State, Label, Summary, CanLaunchOnline, CanLaunchOffline, CanRefresh, CanRelogin, ExpiresAt, NextAction)`；`ExpiringWindow=10 分钟`。
  - 离线 → `offline_ready`（可离线启动，不可在线，不冒充微软登录）。
  - 第三方 authlib：信息不全（用户名/UUID/AccessToken/AuthServerUrl 任一空）→ `third_party_incomplete`（可重登、不可启动）；完整 → `third_party_ready`（可在线启动；令牌生命周期由认证服务器管理）。
  - 微软账号：无刷新/无可用访问令牌 → `needs_relogin`；仅无刷新且访问令牌未过期 → `access_only`（或 10 分钟内 `access_expiring_relogin`）；有刷新无过期时间 → `refreshable`；有过期时间已过 → `expired_refreshable`（可刷新/重登/受限离线）；10 分钟内将过期 → `expiring`；否则 `active`。
  - Summary 明确说明合法离线范围，不伪造在线身份；不包含令牌值。
- `LocalApiService.Accounts.cs`：`BuildAccountSummary` 新增 `session`（每账号按当前 UTC 分类）。`/api/accounts` 与 `/api/state` 的 accounts 自动带会话状态对象。
- 测试 `AccountSessionClassifierTests`（3 条）：
  1. 离线 ready（可离线不可在线、Summary 含「不代表已登录」）；第三方 ready（可在线，Summary/ToString 不含 AccessToken 值）与 incomplete（可重登不可启动）；
  2. 微软生命周期矩阵：无凭据 needs_relogin、仅刷新凭据 refreshable（可刷新、NextAction 刷新会话、不泄露 refresh 值）、过期 expired_refreshable、即将过期 expiring、有效 active、仅访问令牌 access_only（可在线不可刷新但可重登）；
  3. 真实 LocalApiTestHarness GET /api/accounts：离线账号返回 `session.state=offline_ready`、label「离线可用」、canLaunchOffline=true、canLaunchOnline=false；响应不含 accessToken/refreshToken 属性名（仅有 accessTokenExpiresAt 时间字段）且无 TOPSECRET。
- 定向 3 通过；全量门禁见 `gates-w3-r9-stage1-baseline.txt`。

## 未完成 / 限制

- 无 v2 账号卡状态/上次验证/可用范围 UI；状态每次计算不持久「上次验证时间」；无 `refreshing` 瞬态/并发刷新锁。
- 无一键刷新会话按钮后端动作、无一键重新登录流程接线、无移除账号并保留存档（现状未动）、无导出包脱敏抽检（导出功能未改）。
- Authlib AccessToken 在 ConfigStore 加载时从 SecretStore 读取；测试中用内存 LauncherAccount 调用纯分类；API 测试只覆盖离线账号（Authlib/Microsoft 的真实 SecretStore 凭据布局未在 API 回环测）。
- 未改前端/CSS/版本号/工作流；未推送、未合入 main、未打 tag、未发 Release；`FormalPhaseApproval=NOT_GRANTED`。## 独立复核（第一阶段 @ 16a29f6 / 基线 a702187）
- 另起干净工作树 `pg-w3-r9-qa1-20261225`（临时分支 `qa/w3-r9-verify-20261225`，从 a702187 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2118 通过 / 0 失败 / 0 跳过；前端 755 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 16a29f6）。日志：`D:/Projects/_worktrees/pg-w3-r9-20261225-evidence/gates-w3-r9-stage1-qa-independent.txt`。
- 复核范围仅自动门禁/单测；无账号 UI/刷新/重登/移除动作，未做真实微软 OAuth 刷新实机。
## 第二阶段追加：账号会话状态接入 v2 账号卡/设置页 + live api 映射保留 session

- ui/js/api.js `mapAccount` 新增 `session: a.session || null`（此前 live getState 映射会丢弃服务端 session；修复后真实 webview 才能显示状态）。
- v2 侧栏 renderAccount：模式文案追加 session.label（如「离线模式 · 离线可用」）。
- 设置→账号组 renderAccountGroup：每账号行新增 data-account-id/session/session-label/next-action；有 session 时显示状态 chip（需重登/过期/不完整为 is-warn）、服务端 summary、可用范围（可在线启动/可离线启动/可刷新会话/可重新登录）与「下一步：刷新会话」等；无 session 不显示该摘要。
- Mock：api-mock.js 为 u1 离线/ u2 微软过期可刷新添加 session；mock-server goldenPath 账号也有 session；新增 account-session.json 场景（导航设置→账号，断言两账号状态/可用范围/下一步、侧栏「离线模式 · 离线可用」、无横向溢出、截图）。
- 测试：v2-support-error-card 追加 W3-2-ACCOUNT-SESSION-UI 静态契约（6 通过）；真实 Edge smoke account-session-settings-dark-1440x900 1/1 PASS，截图 smoke-account/01-account-session-dark.png（已人工查看：状态 chip、摘要、可用范围、下一步折行清晰）。
- 限制：仅展示状态；无一键刷新/重新登录按钮与真实动作；CTA 只是 NextAction 文本；无上次验证时间；窄屏长摘要折行为多行；阶段2未独立 QA。
## 独立复核追加（含第二阶段账号卡 UI @ 88cfa94 / 基线 9d5dcfd）
- 另起干净工作树 `pg-w3-r9-qa2-20261225`（临时分支 `qa/w3-r9-2-verify-20261225`，从 9d5dcfd 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2118 通过 / 0 失败 / 0 跳过；前端 756 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 88cfa94）。日志：`D:/Projects/_worktrees/pg-w3-r9-20261225-evidence/gates-w3-r9-stage2-qa-independent.txt`。
- 发布 EXE：单文件发布 + verify-ui-pages-live → UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0。
- 真实 Edge smoke（mock）：account-session-settings-dark 1/1 PASS，截图 smoke-account/01-account-session-dark.png；未在真实 EXE 打开账号组（live只七视图），未实现刷新/重登动作。
## 第三阶段追加：微软账号一键刷新会话（后端服务/API + 账号卡按钮）

- 新增 AccountSessionRecoveryService：RefreshMicrosoftAsync(config, account, now, ct, exchange?) —— 非微软返回 ACCOUNT-NOT-REFRESHABLE（第三方提示认证服务器管理/离线无可刷新会话）；微软从 account.RefreshToken 或 SecretStore.AccountToken/MicrosoftAccountToken 载入刷新凭据、clientId 取账号或 config.MicrosoftClientId，缺失→ACCOUNT-REFRESH-UNAVAILABLE「缺少…请重新登录；账号与存档保持不变」；60s 超时（RefreshTimeoutForTest 可调）+ exchange 注入（ExchangeForTest 仅测试）；成功调用 MicrosoftAuthService.LoginWithRefreshTokenAsync → AccountService.UpsertMicrosoft/Select → 重新分类 session（active）；失败返回 ACCOUNT-REFRESH-FAILED/包含原因且 v2 账号仍存在（不删除账号/存档/缓存）；超时 ACCOUNT-REFRESH-TIMEOUT。
- 新增 LocalApiService.AccountSession.cs + 路由 POST /api/accounts/{id}/refresh-session：调用服务（生产 exchange = MicrosoftAuthService(Outbound.Api).LoginWithRefreshTokenAsync）；成功 SaveConfig 并 200 {ok,status,message,account(含 session),session}；400 not_refreshable/unavailable，504 timeout，502 failed，404 ACCOUNT-NOT-FOUND；响应仅汇总不含 token 值。
- v2 设置账号卡：仅 session.canRefresh 显示「刷新会话」按钮（data-account-refresh，刷新中禁用/文案）；点击 POST，成功后用响应 account 合并更新 STATE.accounts、renderAccount、toast 返回 message；失败 toast 含「刷新会话失败…；账号与存档保持不变」；无刷新凭据的离线账号无按钮。
- Mock-server 新增 POST /api/accounts/{id}/refresh-session 演示返回 active；account-session.json 场景增加按钮可见性/离线无按钮/点击/toast/状态变 active/nextAction 清空断言；真实 Edge smoke 1/1 PASS（截图更新）。
- 测试：AccountSessionClassifierTests 新增 2 条（共 5 通过）：服务成功 active/用户名更新且不泄露 token、失败/超时保留账号（两个账号仍在）、离线/无凭据 API 400 与缺失 404；v2 追加 W3-2-REFRESH-ACTION 静态契约（7 通过）。
- 限制：仅微软 refresh；成功路径在测试用 ExchangeForTest 假交换，真实 MicrosoftAuthService/OAuth 刷新未实机；未实现重新登录/移除保留存档/导出脱敏；失败 UI 只取通用 error message（丢 errorCode 结构化）；刷新未持久 lastVerifiedAt；按钮成功后 active 仍可刷新（可重复刷新）；超时/失败会保留账号但仍需重登；阶段3未独立 QA。
## 独立复核追加（含第三阶段刷新会话动作 @ 427b8b8 / 基线 c7c4a43）
- 另起干净工作树 `pg-w3-r9-qa3-20261225`（临时分支 `qa/w3-r9-3-verify-20261225`，从 c7c4a43 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2120 通过 / 0 失败 / 0 跳过；前端 757 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 427b8b8）。日志：`D:/Projects/_worktrees/pg-w3-r9-20261225-evidence/gates-w3-r9-stage3-qa-independent.txt`。
- 发布 EXE：单文件发布 + verify-ui-pages-live → UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 empty=0 errorStates=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0。
- 真实 Edge smoke（mock）：account-session-settings-dark 1/1 PASS（含点击刷新会话 toast/状态 active/nextAction 清空断言）。真实微软 OAuth 未实机，成功路径为 ExchangeForTest 假交换。
## 第四阶段追加：账号卡两步确认移除账号（保留存档）+ 真实 API 测试

- v2 设置账号卡：当账号数 >1 时每账号显示「移除账号（保留存档）」data-account-remove 按钮；第一次点击进入待确认（STATE.pendingRemoveAccountId，按钮文案「再点一次确认移除」），第二次点击 DELETE /api/accounts/{id}；移除中禁用/文案「移除中…」；成功用响应 accounts+selectedAccountId 合并 STATE（保留 selected 标志），toast「已移除账号，存档与实例保持不变」；失败 toast 原因；最后账号时按钮不显示（后端仍拒绝删除唯一账号）。
- Mock-server 新增 DELETE /api/accounts/{id} 演示返回剩余 acc-1；account-session 场景追加两步确认移除/toast/acc-2 消失/acc-1 保留断言，真实 Edge smoke 1/1 PASS（新增截图 smoke-account/01-account-session-after-remove-dark.png，原截图保留）。
- 测试：AccountSessionClassifierTests 新增 DeleteAccountApi_RemovesAccountButPreservesInstanceSaves（真实 LocalApiTestHarness：临时游戏目录含 saves/world/level.dat 7 字节、两个账号+实例；DELETE acc-drop 200 返回仅 acc-keep 且无 refreshToken；存档字节不变；/api/state 实例仍在、实例数 1）→ 定向 6 通过；v2 追加 W3-2-REMOVE-ACCOUNT 静态契约（8 通过）。
- 限制：移除按钮在设置页，真实 EXE live 只七视图未实机点击；UI 合并删除响应 account summaries（非 mapAccount 完整形状，capes/skins 未重映射，仅本页账号摘要显示；重开/刷新后恢复完整数据）；SecretStore 删除语义由现有 AccountService/路由负责，测试未验证真实凭据存储键已清除；无重新登录动作/导出脱敏抽检；阶段4未独立 QA。
## 独立复核追加（含第四阶段移除账号保留存档 @ b4a00d8 / 基线 4e71525）
- 另起干净工作树 `pg-w3-r9-qa4-20261225`（临时分支 `qa/w3-r9-4-verify-20261225`，从 4e71525 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2121 通过 / 0 失败 / 0 跳过；前端 758 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 b4a00d8）。日志：`D:/Projects/_worktrees/pg-w3-r9-20261225-evidence/gates-w3-r9-stage4-qa-independent.txt`。
- 发布 EXE：单文件发布 + verify-ui-pages-live → UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 empty=0 errorStates=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0。
- 真实 Edge smoke（mock）：account-session-settings-dark 1/1 PASS（新增两步确认移除/toast/账号消失/保留断言）；真实本地 API 删除保留存档由 C# 测试覆盖，真实 EXE 未实机点击。
## 第五阶段追加：微软账号重新登录入口（现有设备码流程接入）

- v2 账号卡：非 active/expiring 的微软账号（needs_relogin/refreshable/access_only/expired_refreshable等）显示「重新登录」data-account-relogin-start；已有登录会话时禁用；离线/第三方/active 不显示。
- 点击 POST /api/accounts/microsoft/device 开始现有设备码流程：STATE.accountRelogin 保存目标账号/deviceCode 展示信息；设置页顶部渲染 #v2AccountRelogin 面板（data-account-relogin/account-relogin-code）：标题「重新登录微软账号：<名>」+ chip「保留账号与存档」、设备码 data-account-relogin-usercode（如 ABCD-1234）、验证地址、提示不删账号/存档/缓存；按钮「打开验证页」window.open（noopener,noreferrer）、「我已完成授权，检查状态」POST /api/accounts/microsoft/device/poll、「取消」清除会话。
- 检查：poll {status:completed, account} → 合并响应 account 到 STATE.accounts（按 id）、清理 relogin、renderAccount、toast「重新登录成功；账号与存档保持不变」；pending → 面板提示尚未完成授权；其它/错误 → 面板 message 或错误文案；检查中禁用按钮。
- Mock-server 新增 POST /api/accounts/microsoft/device（返回 userCode ABCD-1234/verificationUri/complete/expiresIn/interval）与 /poll（completed + acc-2 active 账号摘要）；account-session.json 场景在刷新/移除前插入重新登录步骤（按钮可见、离线无按钮、点击展开面板、设备码/保留账号与存档文本、截图 account-relogin-box、检查后 toast/面板消失/状态 active/按钮消失、再继续刷新与两步移除）；真实 Edge smoke 1/1 PASS，新截图 evidence/smoke-account/01-account-session-after-relogin-dark.png 与 01-account-relogin-box-dark.png。
- 测试：v2 追加 W3-2-RELOGIN-ACTION 静态契约（9 通过）；未新增 C# 测试（设备码后端已有路线未改；真实客户端需 Microsoft ClientId+网络）。
- 限制：仅复用现有开始/单次检查（不自动按 interval 轮询；无倒计时/过期自动处理）；打开验证页真实窗口外链未在冒烟点击；重新登录成功后不强制切换为当前选中账号（按既有 DevicePoll 行为）；真实微软 OAuth 设备码流程未实机；导出脱敏抽检仍未做；阶段5未独立QA。
## 独立复核追加（含第五阶段重新登录设备码面板 @ afd2abc / 基线 9a6f7ad）
- 另起干净工作树 `pg-w3-r9-qa5-20261225`（临时分支 `qa/w3-r9-5-verify-20261225`，从 9a6f7ad 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2121 通过 / 0 失败 / 0 跳过；前端 759 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 afd2abc）。日志：`D:/Projects/_worktrees/pg-w3-r9-20261225-evidence/gates-w3-r9-stage5-qa-independent.txt`。
- 发布 EXE：单文件发布 + verify-ui-pages-live → UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 empty=0 errorStates=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0。
- 真实 Edge smoke（mock）：account-session-settings-dark 1/1 PASS（含重新登录面板/检查/toast/active/面板消失；人工查看 01-account-relogin-box-dark.png 面板与按钮可读）；未点击打开验证页外链，真实微软 OAuth 设备码流程未实机。
## 第六阶段追加：实例导出凭据脱敏（.mcm/.mrpack 跳过敏感文件）+ 导出包审计测试

- InstancePackService 新增 internal static IsSensitiveExportFile(relativePath)：按文件名（不区分大小写）跳过 accounts.json / account.json / credentials.json / tokens.json / token.json / secrets.json / authlib-injector.json / launcher_accounts.json / launcher_accounts.json.bak 及 *.token/*.key/*.pfx/*.p12；用于 AddFolderToArchive（.mcm）与 AddFolderToArchiveFiltered（.mrpack overrides），防止账号/令牌文件随实例包导出。
- 测试 AccountSessionClassifierTests 新增 InstanceExports_OmitCredentialFilesAndContainNoTokenOrEmail（真实临时游戏目录导出 .mcm 与 .mrpack 并用 ZipArchive 检查）：
  - 保留 saves/world/level.dat、config/keep.txt（mrpack overrides 对应路径）、instance.json；
  - 敏感文件 accounts.json（根与 config）、tokens.json、authlib-injector.json、credentials.json、private.key、mods/token.token 全部不在包内；
  - 遍历每个条目文本断言不含 SECRET-TOKEN-XYZ / player@example.com；IsSensitiveExportFile 大小写与普通文件判断正确。定向 7 通过。
- 限制：仅按文件名/扩展名过滤导出内容，不扫描普通配置/存档文本内用户自行写入的邮箱或密钥；instance.json 仍导出白名单字段（含 CustomJvmArgs/CustomGameArgs，若用户自行把 token 写进 JVM 参数则不会被脱敏）；未验证通过 HTTP GET export 的下载路径（直接调用服务）；未实际检查外部 launcher 文件如 .mcm 旧格式；阶段6未独立 QA。
## 独立复核追加（含第六阶段导出脱敏 @ 78b3212 / 基线 ec67554）
- 另起干净工作树 `pg-w3-r9-qa6-20261225`（临时分支 `qa/w3-r9-6-verify-20261225`，从 ec67554 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2122 通过 / 0 失败 / 0 跳过；前端 759 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 78b3212）。日志：`D:/Projects/_worktrees/pg-w3-r9-20261225-evidence/gates-w3-r9-stage6-qa-independent.txt`。
## 第七阶段追加：移除账号后改用完整 getAccounts 映射刷新 + mock 有状态删除/GET accounts

- v2 删除账号成功处理：先尝试 `window.SG.api.getAccounts()` 取得完整 mapAccount 形状（capes/skins/session/selected）；成功则 STATE.accounts=refreshed、按 selected→res.selectedAccountId→首个选出 STATE.selectedAccountId；若 getAccounts 失败/不可用再回退原 DELETE 响应 summaries 合并逻辑。
- Mock-server：新增 `let mockAccountRemoved=false` 与 `mockAccountFixtures()`（完整 acc-1 offline_ready / acc-2 expired_refreshable，含 capes/skins/session）；`resetMockState` 复位；DELETE `/api/accounts/{id}` 置 removed=true 返回剩余 acc-1；新增 GET `/api/accounts` 返回 `{ok:true,selectedAccountId:'acc-1',accounts:mockAccountFixtures()}`，删除后只返回 acc-1。
- 测试：v2-support-error-card 追加 W3-2-REMOVE-REFRESH-MAP 静态契约（共 10 通过）；account-session.json 真实 Edge 冒烟重跑 1/1 PASS（删除后 acc-1 仍显示完整卡片/选中项，截图更新）。
- 全量门禁见 gates-w3-r9-stage7-baseline.txt。
- 限制：getAccounts 刷新失败时仍回退 summary 形状（已知旧限制）；mock GET accounts 静态 fixtures 不反映 refresh/relogin 后动态状态，仅服务删除场景；真实 EXE 未实机点击删除；阶段7未独立 QA。
## 独立复核追加（含第七阶段删除后完整映射刷新 @ e7cc346 / 基线 12b635a）
- 另起干净工作树 `pg-w3-r9-qa7-20261225`（临时分支 `qa/w3-r9-7-verify-20261225`，从 12b635a 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2122 通过 / 0 失败 / 0 跳过；前端 760 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 e7cc346）。日志：`D:/Projects/_worktrees/pg-w3-r9-20261225-evidence/gates-w3-r9-stage7-qa-independent.txt`。
- 发布 EXE：单文件发布 + verify-ui-pages-live → UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 empty=0 errorStates=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0。
- 真实 Edge smoke（mock）：account-session-settings-dark 1/1 PASS（重跑，删除后 acc-1 完整映射卡片/选中项）；真实 EXE 未实机点击删除。
## 第八阶段追加：sgJson 保留结构化 errorCode + 刷新/重登失败 toast 显示 [错误码]

- v2 sgJson 在 !res.ok 时创建 Error 并附加 err.code = payload.errorCode||payload.code||''、err.status=res.status、err.payload=payload；新增 errCodeText(err) 返回 "[CODE] " 前缀（不改 errText 通用输出）。
- 刷新失败 toast：'刷新会话失败：' + errCodeText(err) + errText(...) + '；账号与存档保持不变'；重新登录开始失败 toast 与检查登录状态失败面板 message 同样加 errCodeText。
- Mock-server refresh-session 路由支持 mockFlags.refreshFail → 502 {ok:false,status:'failed',errorCode:'ACCOUNT-REFRESH-FAILED',message:'刷新失败：invalid_grant；账号与存档保持不变。'}；修复该路由新增分支的花括号位置（node --check 通过）。
- 新增 account-refresh-failure.json 场景（flags refreshFail=true→进入设置→账号分组→点击 acc-2 刷新会话→toast 含 [ACCOUNT-REFRESH-FAILED] 与「账号与存档保持不变」→acc-2 仍在且 data-account-session 仍为 expired_refreshable→截图 smoke-account/01-account-refresh-failure-dark.png）；真实 Edge smoke 1/1 PASS。
- v2-support-error-card 追加 W3-2-ERROR-CODE-TOAST 静态契约（共 11 通过）。
- 全量门禁见 gates-w3-r9-stage8-baseline.txt。
- 限制：仅刷新/重登错误使用 errCodeText；其它 sgJson 调用方仍只用 errText；错误码为字符串前缀展示，未做可点击错误目录跳转；真实 OAuth 失败未实机（mock 注入）；阶段8未独立 QA。
## 独立复核追加（含第八阶段结构化错误码 @ 0afc00d / 基线 9683125）
- 另起干净工作树 `pg-w3-r9-qa8-20261225`（临时分支 `qa/w3-r9-8-verify-20261225`，从 9683125 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2122 通过 / 0 失败 / 0 跳过；前端 761 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 0afc00d）。日志：`D:/Projects/_worktrees/pg-w3-r9-20261225-evidence/gates-w3-r9-stage8-qa-independent.txt`。
- 发布 EXE：单文件发布 + verify-ui-pages-live → UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 empty=0 errorStates=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0。
- 真实 Edge smoke（mock）：account-refresh-failure-dark 1/1 PASS（[ACCOUNT-REFRESH-FAILED] toast/保持不变/账号仍 expired_refreshable）；account-session 成功场景沿用上阶段证据；真实 EXE 未实机点击；真实 OAuth 失败未实机。
