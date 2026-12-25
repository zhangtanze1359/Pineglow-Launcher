# W3-3（R7 离线/弱网优先）第一阶段交付记录

> 工作树 `pg-w3-r7-20261225`，分支 `feat/w3-offline-resilience-20261225`（从 Wave 1 验收线 `b239148` 新开）。状态：**仅浏览器离线状态徽标/非阻塞提示 + 远端失败夹具基线冒烟**；远端缓存时间戳/离线徽标、更新缓存回退、真实断网启动实机等未完成。

## 已交付

- v2 STATE 新增 `networkOnline`；初始化读取 `navigator.onLine !== false`；监听 `window` 的 `offline`/`online` 事件：
  - 离线：`networkOnline=false`、重绘面包屑、非阻塞 toast「网络已断开：本地实例仍可启动，远端内容与更新检查暂不可用」；
  - 恢复：`networkOnline=true`、清除徽标、toast「网络已恢复：可重试远端内容、更新检查或下载操作」。
- renderBreadcrumb 在实例/工作区面包屑末尾追加 `#v2OfflineBadge`（复用 v2-chip is-warn，零新增 CSS）「离线模式 · 本地可用」；不弹模态、不阻断启动按钮。
- 新增 `offline-resilience.json` 场景（mock-server flags）：
  1. 注入 failContent/failVersions/failDownloads/failStats/failNews/failSources/failStorage/failUpdate 全部为 true → 重载首页仍显示实例标题与「启动游戏」按钮、无未隐藏模态、无横向溢出（截图 01-offline-home-dark.png）；
  2. 派发真实浏览器 `offline` 事件 → `networkOnline=false`、出现 `#v2OfflineBadge` 文本「离线模式 · 本地可用」、启动按钮仍可见（截图 02-offline-badge-dark.png，已人工查看：徽标位于实例名旁、toast 右下角，布局不遮挡）；
  3. 派发 `online` 事件 → 徽标消失、toast 含「网络已恢复」。
- v2-support-error-card 追加 W3-3-OFFLINE-UI 静态契约（6 通过）；真实 Edge smoke offline-flags-home-dark 1/1 PASS。
- 全量门禁见 `gates-w3-r7-stage1-baseline.txt`。

## 未完成 / 限制

- 仅监听浏览器 `offline/online` 事件并展示状态；不主动探测互联网连通性（导航器 online 不代表所有远端可用），也不改变任何远端请求超时/重试/并发策略。
- 无缓存时间戳/离线徽标（上次成功版本/Java/新闻等缓存未做）；无更新清单离线缓存回退；无断网真实启动已安装离线实例的实机证据（未点击启动/未用真实 EXE 启动游戏）。
- 远端失败夹具仅验证 mock 标志下首页/实例页可渲染；其它页面（发现资源/版本下载/资讯）的失败态未逐一在离线夹具下断言；无恢复后任务重试自动/队列提示。
- 未改后端/CSS/版本号/工作流；未推送、未合入 main、未打 tag、未发 Release；`FormalPhaseApproval=NOT_GRANTED`。## 独立复核（第一阶段 @ 2a5a33d / 基线 b2c1c6d）
- 另起干净工作树 `pg-w3-r7-qa1-20261225`（临时分支 `qa/w3-r7-verify-20261225`，从 b2c1c6d 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2115 通过 / 0 失败 / 0 跳过；前端 756 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 2a5a33d）。日志：`D:/Projects/_worktrees/pg-w3-r7-20261225-evidence/gates-w3-r7-stage1-qa-independent.txt`。
- 发布 EXE：单文件发布 + verify-ui-pages-live → UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 empty=0 errorStates=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0。
- 真实 Edge smoke（mock flags + 浏览器 offline/online 事件）：offline-flags-home-dark 1/1 PASS，截图 smoke-offline/01-offline-home-dark.png、02-offline-badge-dark.png（已人工查看）。未做真实断网启动游戏/真实 EXE 离线点击；未测远端缓存时间戳。
## 第二阶段追加：更新清单离线缓存回退（验签后才使用）+ 更新时间戳徽标

- 新增 UpdateManifestCache：保存上次成功验签的 UpdateManifest 到配置目录 update-cache/manifest.json（schemaVersion=1/fetchedAtUtc/sourceUrl/manifest，原子写；失败不影响在线结果）；TryLoad 重新执行 UpdateSignatureVerifier.Verify（篡改/未签/损坏 JSON 一律拒绝），返回 cachedAt。DirectoryOverrideForTest 仅测试。
- UpdateService.ManifestFetchResult 新增可选 FromCache/CachedAt（默认 false/null，既有四参构造/with 兼容）。
- FetchManifestFirstAsync：仅当 ManifestFetcherForTest==null 且链包含生产清单主机（gitee.com/github.com）时，成功保存缓存；全部源失败时若缓存存在且通过验签 → 返回缓存清单 FromCache=true/CachedAt（日志标注）；非生产链/测试注入 fetcher 不读写缓存；缓存拒绝时保持原失败路径。
- LocalApiService.Update.cs 更新检查成功 JSON 在同一行追加 fromCache/cachedAt（保持 600 行内）；v2 checkUpdateNow：fromCache 时 toast「远端更新源不可达：显示离线缓存清单（cachedAt）」；renderUpdateGroup 在 channelRow 显示 data-update-cache 警告「离线缓存：远端更新源暂不可达，当前显示 <cachedAt> 保存的上次已验签清单；不代表当前在线，请恢复网络后重试。」
- 测试：新增 UpdateManifestCacheTests 2 条（真实 HttpClient+假 handler+测试签名清单）：①生产链 gitee URL 在线成功 → 缓存文件存在；改用全 404 handler → FetchManifestFirstAsync 返回 Ok/FromCache=true/CachedAt非空/版本9.9.9/SourceUrl 原值/含失败 attempts；②篡改缓存 version 不重签 → TryLoad false 且离线 Fetch 返回失败；损坏 JSON 拒绝；非生产链不读缓存仍失败。定向2通过。
- 前端静态契约 W3-3-UPDATE-CACHE-UI（v2-support-error-card 7通过）；新增 offline-cache-update.json 场景（mock flags updateCache true→GET/POST /api/update/check 返回 fromCache/cachedAt；设置→更新→检查更新→断言 data-update-cache 文本含离线缓存/2026-12-24T08:00:00Z/不代表当前在线、toast 含离线缓存清单、无横向溢出、截图 smoke-offline/01-offline-update-cache-dark.png），真实 Edge smoke 1/1 PASS。
- 全量门禁见 gates-w3-r7-stage2-baseline.txt。
- 限制：缓存单一全局清单（未按 URL/渠道分键），只对默认生产主机链生效（自定义/内网源无缓存回退）；缓存写失败静默；缓存保留期限不设（只要签名有效）；无缓存大小/版本清理；API 仍标记 signatureVerified=true（缓存加载已重新验签）；无真实断网/离线更新检查实机（仅 mock 与假 handler）；更新下载/安装仍需在线；无恢复后自动重试（用户可点检查更新）；阶段2未独立 QA。
## 独立复核追加（含第二阶段更新清单离线缓存 @ b6133d7 / 基线 bab9d62）
- 另起干净工作树 `pg-w3-r7-qa2-20261225`（临时分支 `qa/w3-r7-2-verify-20261225`，从 bab9d62 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2117 通过 / 0 失败 / 0 跳过；前端 757 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 b6133d7）。日志：`D:/Projects/_worktrees/pg-w3-r7-20261225-evidence/gates-w3-r7-stage2-qa-independent.txt`。
- 发布 EXE：单文件发布 + verify-ui-pages-live → UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 empty=0 errorStates=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0。
- 真实 Edge smoke（mock）：offline-cache-update-dark 1/1 PASS（更新检查离线缓存徽标/时间戳/不代表当前在线/toast）；offline-flags-home-dark 1/1 PASS（重跑）；截图 smoke-offline/01-offline-update-cache-dark.png 未人工细查但报告通过。真实签名/缓存落盘由 C# 测试覆盖；无真实断网/真实 EXE 更新检查实机。
## 第三阶段追加：离线更新清单缓存有效期（默认 30 天）+ 过期拒绝测试

- UpdateManifestCache 新增 internal static TimeSpan MaxAge = TimeSpan.FromDays(30)；TryLoad 在验签后检查 fetchedAtUtc 非默认且 UtcNow - fetchedAtUtc <= MaxAge，否则返回 false（离线 Fetch 走原失败路径）；缓存过期不删除文件（保留诊断/可被后续成功覆盖）。
- UpdateManifestCacheTests 新增 Cache_ExpiredBeyondMaxAge_IsRejected：保存 31 天前的已签名清单 → TryLoad false；全 404 离线 FetchFirst 返回失败/非缓存；把 MaxAge 调到 60 天后同缓存可读且 fetchedAt 超 30 天；构造/Dispose 保存恢复原 MaxAge。定向 3 通过。
- 全量门禁见 gates-w3-r7-stage3-baseline.txt。
- 限制：仅固定 30 天常量（测试可调），无用户配置/按版本号/下载地址变化主动失效；过期缓存文件不清理；无后台定时清理；仍只对生产主机链生效；阶段3未独立 QA。
## 独立复核追加（含第三阶段缓存有效期 @ 891cc97 / 基线 2f51ced）
- 另起干净工作树 `pg-w3-r7-qa3-20261225`（临时分支 `qa/w3-r7-3-verify-20261225`，从 2f51ced 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2118 通过 / 0 失败 / 0 跳过；前端 757 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 891cc97）。日志：`D:/Projects/_worktrees/pg-w3-r7-20261225-evidence/gates-w3-r7-stage3-qa-independent.txt`。
## 第四阶段追加：过期离线清单缓存自动清理 + Clear()

- UpdateManifestCache.TryLoad 发现 fetchedAtUtc 默认或超过 MaxAge 时调用 TryDelete(path) 后返回 false（不再保留过期文件）；新增 public static Clear() 删除本机离线清单缓存（不存在/IO 异常静默）；TryDelete 仅忽略 IO/Unauthorized/NotSupported。
- UpdateManifestCacheTests Cache_ExpiredBeyondMaxAge_IsRejected 增强：TryLoad 过期拒绝后断言 manifest.json 已被删除；重新保存旧日期后自定义 MaxAge=60 天可读；最后 Clear() 后文件不存在。定向 3 通过。
- 全量门禁见 gates-w3-r7-stage4-baseline.txt。
- 限制：Clear() 尚无 UI/API 入口；签名无效/损坏 JSON 的缓存文件仍不自动删除（保留诊断/后续覆盖）；过期检查仍用 UtcNow 无时钟注入（测试通过保存旧日期）；阶段4未独立 QA。
## 独立复核追加（含第四阶段过期缓存清理 @ 4f519ca / 基线 c617115）
- 另起干净工作树 `pg-w3-r7-qa4-20261225`（临时分支 `qa/w3-r7-4-verify-20261225`，从 c617115 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2118 通过 / 0 失败 / 0 跳过；前端 757 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 4f519ca）。日志：`D:/Projects/_worktrees/pg-w3-r7-20261225-evidence/gates-w3-r7-stage4-qa-independent.txt`。
## 第五阶段追加：清除离线更新清单缓存 API + 更新页按钮

- 新增 LocalApiService.UpdateCache.cs（partial 新文件，LocalApiServiceSplit 守卫按磁盘枚举）：POST /api/update/cache/clear → UpdateManifestCache.Clear() → 200 {ok:true,message:"已清除本机离线更新清单缓存。"}；Routing.cs 在检查更新路由后注册 Exact("POST",4,... update/cache/clear)；只删 update-cache/manifest.json，不删下载包/配置/存档。
- v2 renderUpdateGroup 新增「离线更新缓存」行 + #v2BtnClearUpdateCache「清除离线缓存」按钮（说明不会删已下载更新包/配置/存档）；点击 POST /api/update/cache/clear → 成功若 STATE.updateCheck.fromCache 则清为 null、toast 服务端 message、renderStage；失败 toast「清除离线缓存失败：…」。
- Mock-server 新增 POST /api/update/cache/clear 演示路由；offline-cache-update.json 场景追加按钮可见/点击/成功 toast/fromCache 警告消失/updateCheck===null 断言；真实 Edge smoke 1/1 PASS（截图 01-offline-update-cache-dark.png 更新）。
- 测试：新增 UpdateCacheApiTests（真实 LocalApiTestHarness：保存已签名清单→TryLoad true→POST /api/update/cache/clear→200 ok=true/message→缓存文件删除/TryLoad false）1 通过；W3-3-CLEAR-CACHE-UI 静态契约（v2-support-error-card 8通过）；与 UpdateManifestCacheTests 合并定向 4 通过。
- 全量门禁见 gates-w3-r7-stage5-baseline.txt。
- 限制：Clear() 仍只删清单缓存，不清浏览器 localStorage/其它资源缓存；无二次确认（直接清除可恢复缓存，不影响已下载文件）；无 API 鉴权/CSRF 现状同本地其它 POST 路由；真实 EXE 未实机点击；阶段5未独立 QA。
## 独立复核追加（含第五阶段清除离线缓存 API/UI @ c8bcc65 / 基线 aa701d5）
- 另起干净工作树 `pg-w3-r7-qa5-20261225`（临时分支 `qa/w3-r7-5-verify-20261225`，从 aa701d5 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2119 通过 / 0 失败 / 0 跳过；前端 758 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 c8bcc65）。日志：`D:/Projects/_worktrees/pg-w3-r7-20261225-evidence/gates-w3-r7-stage5-qa-independent.txt`。
- 发布 EXE：单文件发布 + verify-ui-pages-live → UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 empty=0 errorStates=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0。
- 真实 Edge smoke（mock）：offline-cache-update-dark 1/1 PASS（含点击清除离线缓存/toast/警告消失/updateCheck null）；真实 EXE 未实机点击；真实断网启动未验。
