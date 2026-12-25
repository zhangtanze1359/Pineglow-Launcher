# W3-1（R8 多下载源按域透明、可核验、可回退）第一阶段交付记录

> 工作树 `pg-w3-r8-20261225`，分支 `feat/w3-download-source-diagnostics-20261225`（从 W2-2 最新 `c598314` 切出，包含 W2-2 生产更新接入）。状态：**第一阶段完成；无 UI 诊断面板/无其他资源类生产埋点**。

## 已交付

- `DownloadSourceDiagnostics.cs`（被动记录，绝不主动探测）：
  - `DownloadSourceRecord(ResourceClass, CandidateUrls, HitSourceUrl, HitHost, UsedFallback, Attempts, LastError, Succeeded, UpdatedAt)`；
  - `RecordSuccess(resourceClass, candidates, hitUrl, attempts, lastError, at)`：计算 `HitHost`；`UsedFallback` = 命中 URL 与候选首位不相同（忽略大小写）；记录上次失败与 UTC 时间；
  - `RecordFailure(resourceClass, candidates, error, at)`：`Succeeded=false`、`HitSourceUrl/Host=null`，保留错误与时间；若已有记录尝试数 +1，否则 null；
  - `List()` 按 ResourceClass 排序；`Get`；`ResetForTest`。
- 生产更新下载 `UpdateService.DownloadUpdateAsync`：
  - 成功：`RecordSuccess("launcher-update", urls, result.SourceUrl, result.Attempts, result.LastError, now)`；
  - 失败（非取消）：`RecordFailure("launcher-update", urls, ex.Message, now)`。
- LocalApi：`GET /api/diagnostics/download-sources`（新文件 `LocalApiService.DownloadSources.cs` + Routing）返回 `{ok, generatedAt, sourcePolicy:"passive", note, records:[resourceClass,candidateUrls,hitSourceUrl,hitHost,usedFallback,attempts,lastError,succeeded,updatedAt]}`。
- 测试 `DownloadSourceDiagnosticsTests` 3 条：
  1. 纯记录：回退命中 mirror 时 `UsedFallback=true`、host、attempts、lastError、时间与 candidates 正确；首选命中 `UsedFallback=false`；失败记录 `Succeeded=false/Hit=null`；List 排序；
  2. 真实 `UpdateService.DownloadUpdateAsync`（主源 404 → 备源成功，临时 updates 目录）走生产接口后 `launcher-update` 记录为命中备源、`UsedFallback=true`、`Attempts>=2`、`Succeeded=true`；另验失败记录语义；
  3. 真实 LocalApiTestHarness GET `/api/diagnostics/download-sources` 返回 passive、候选 2 个、命中 host/回退/尝试次数/错误码与记录一致。
- 定向 3 通过；全量门禁见 `gates-w3-r8-stage1-baseline.txt`（待填）。

## 未完成 / 限制

- 无 UI「下载与网络」诊断面板；无按资源类（mojang、modrinth、curseforge、github 等）的真实记录，当前仅 `launcher-update` 生产埋点；无用户覆盖/首选恢复操作；无延迟/在线状态/主动探测（刻意被动，但 UI 也未展示在线/离线徽标）。
- 记录仅进程内内存（重启丢失）；不跨进程；无按域并发隔离/限流（仍为 W2-2 全局上限 2）。
- 测试 2 的断言在与其他更新下载测试并行时可能被同 key 覆盖（条件断言）；单独运行/顺序运行验证到真实记录。
- 未改 CSS/前端/版本号/工作流；未推送、未合入 main、未打 tag、未发 Release；`FormalPhaseApproval=NOT_GRANTED`。## 独立复核（第一阶段 @ b481b6b / 基线 c8b144c）
- 另起干净工作树 `pg-w3-r8-qa1-20261225`（临时分支 `qa/w3-r8-verify-20261225`，从 c8b144c 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2166 通过 / 0 失败 / 0 跳过；前端 755 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 b481b6b）。日志：`D:/Projects/_worktrees/pg-w3-r8-20261225-evidence/gates-w3-r8-stage1-qa-independent.txt`。
- 复核范围仅自动门禁/单测与 API 回环；无 UI 诊断面板、无其它资源类埋点、无真实网络多源探测。
## 第二阶段追加：v2 日志与诊断页「下载来源诊断」面板 + 真实 Edge 冒烟

- STATE.downloadSources{data,loading,error,loaded}；loadDownloadSources 消费 GET /api/diagnostics/download-sources（logs tab ensureTabData/刷新/retry-logs 触发）。
- renderDownloadSourcesPanel（复用 v2-update-panel/v2-support-panel，零新 CSS）：标题 + 资源类计数 + 「被动记录 · 不主动探测」；每行 data-source-record/resource-succeeded/fallback：resourceClass、成功/失败 chip、命中来源 host（或未命中）、是否回退到备选、首选→备选 host、尝试次数、上次失败（若有）、更新时间、命中完整 URL；无记录显示「还没有真实下载记录…」；底部说明未下载资源类暂无记录、不会为探测发额外请求。
- mock-server 新增 GET /api/diagnostics/download-sources 演示记录（launcher-update 回退 gitee + 上次503 + attempts3；modrinth 首选成功）；新增 download-sources.json 场景；v2-support-error-card 追加 W3-1-DIAGNOSTICS-UI 静态契约（6 通过）；真实 Edge smoke download-sources-panel 1/1 PASS（2 类资源/回退与首选差异/503/尝试3/被动说明/无横向溢出），截图 evidence/smoke-sources/01-download-sources-dark.png。
- 限制：仍只有 launcher-update 生产埋点（mock 展示 modrinth 仅为 UI 布局演示）；无在线/离线徽标、无延迟测量/主动探测、无用户覆盖/恢复自动；时间显示原始 ISO；窄屏长行折行未测；阶段2未独立 QA。
## 独立复核追加（含第二阶段诊断面板 @ fce26ff / 基线 18de29f）
- 另起干净工作树 `pg-w3-r8-qa2-20261225`（临时分支 `qa/w3-r8-2-verify-20261225`，从 18de29f 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2166 通过 / 0 失败 / 0 跳过；前端 756 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 fce26ff）。日志：`D:/Projects/_worktrees/pg-w3-r8-20261225-evidence/gates-w3-r8-stage2-qa-independent.txt`。
- 发布 EXE 实机：单文件发布 + verify-ui-pages-live → UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0。
- 真实 Edge smoke（mock diagnostics）：download-sources-panel 1/1 PASS，截图 smoke-sources/01-download-sources-dark.png；未在真实 EXE 上打开日志页验证诊断面板（EXE live 只七视图渲染），面板数据来自 mock；生产埋点仅 launcher-update。
## 第三阶段追加：来源历史（最近成功/最近失败/连续失败）与当前下载源配置展示

- DownloadSourceRecord 新增 LastSuccessAt / LastFailureAt / ConsecutiveFailures：
  - RecordSuccess 保留上次失败时间、写 LastSuccessAt=本次 UTC、连续失败清零；
  - RecordFailure 保留上次成功时间、写 LastFailureAt=本次 UTC、连续失败 +1、Attempts 既有 +1；不丢最近成功历史。
- GET /api/diagnostics/download-sources 顶层新增 downloadSource=config.DownloadSource 规范化值（official/bmclapi/...）与 mirrorOverride（非 official 即用户选择镜像）；每条记录新增 lastSuccessAt/lastFailureAt/consecutiveFailures。
- v2 面板新增当前下载源 chip（data-source-setting，如「当前下载源：bmclapi（用户覆盖）」）；每行显示最近成功/最近失败时间与连续失败次数。
- 测试：DownloadSourceDiagnosticsTests 3 条增强（成功后字段、失败保留成功时间/连续失败累加/记录尝试 +1、API 新字段与配置源）；W3-1-SOURCE-HISTORY 静态契约追加（v2-support-error-card 7 通过）；真实 Edge download-sources smoke 1/1 PASS（新增配置源 chip/最近成功断言）；全量门禁见 gates-w3-r8-stage3-baseline.txt。
- 限制：仍是「最近一次结果 + 时间」而非实时在线探测；无各域名延迟/并发/限流状态；无用户逐资源类覆盖/恢复自动；时间仍原始 ISO；历史仅两条时间并非时间序列；记录仍单进程内存。
## 独立复核追加（含第三阶段来源历史/配置源 @ c36ddf5 / 基线 c1ff8ca）
- 另起干净工作树 `pg-w3-r8-qa3-20261225`（临时分支 `qa/w3-r8-3-verify-20261225`，从 c1ff8ca 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2166 通过 / 0 失败 / 0 跳过；前端 757 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 c36ddf5）。日志：`D:/Projects/_worktrees/pg-w3-r8-20261225-evidence/gates-w3-r8-stage3-qa-independent.txt`。
- 发布 EXE：单文件发布 + verify-ui-pages-live → UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0。
## 第四阶段追加：MinecraftDownloader 生产来源埋点（minecraft-asset / minecraft-library / minecraft-version）

- MinecraftDownloader.DownloadFileAsync 改为 internal（测试可直接驱动，行为不变）：新增诊断局部变量；成功 File.Move 后记录 hit URL 与实际 attempt；循环内最终失败（attempt>=4 的 HttpRequestException/TaskCanceledException/IOException/InvalidDataException）新增专用 catch：记录失败并清理损坏 temp 后 rethrow；循环结束后若有 hit → DownloadSourceDiagnostics.RecordSuccess(resourceClass, candidateUrls, hitUrl, attempts, lastError, UtcNow)，否则 RecordFailure（兜底）。用户取消 OperationCanceledException when ct.IsCancellationRequested 仍原样抛出、不记失败。
- 新增 internal static ResourceClassForOutput(outputPath)：路径含 /assets/ → minecraft-asset；含 /libraries/ → minecraft-library；否则 minecraft-version。
- 新增 MinecraftDownloadSourceDiagnosticsTests（[Collection("LocalApiService")]）：①真实 DownloadFileAsync 走假 HttpClient（返回 8 字节）→ 文件写出、Diagnostics.Get("minecraft-asset") Succeeded=true/Attempts=1/UsedFallback=false/HitSourceUrl=实际请求/CandidateUrls非空/HitHost非空/LastError=null；②ResourceClassForOutput 三分支断言。定向与 DownloadSourceDiagnosticsTests 合并 5 通过。
- 全量门禁见 gates-w3-r8-stage4-baseline.txt。
- 限制：仅记录每个资源类最后结果（全局单条记录，会被后续成功覆盖）；未对版本 JSON 在线列表/Modrinth/CurseForge/内容下载/Java 安装埋点；失败路径未写单测（14s退避，仅代码覆盖，成功路径已测）；RecordFailure Attempts 语义沿用原有计数（previous+1 而非本次尝试次数）；真实公网/429/镜像回退实机未验；阶段4未独立 QA。
## 独立复核追加（含第四阶段 MinecraftDownloader 来源埋点 @ e4ad86c / 基线 4c97e2c）
- 另起干净工作树 `pg-w3-r8-qa4-20261225`（临时分支 `qa/w3-r8-4-verify-20261225`，从 4c97e2c 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2168 通过 / 0 失败 / 0 跳过；前端 757 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 e4ad86c）。日志：`D:/Projects/_worktrees/pg-w3-r8-20261225-evidence/gates-w3-r8-stage4-qa-independent.txt`。
