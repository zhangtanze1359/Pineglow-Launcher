# W2-1（R3）统一持久 Job 中心 · 第一阶段交付记录（核心服务 + 本地 API + 测试）

> 日期：2026-12-25（Asia/Hong_Kong） · 依据：[启动器研究报告](../../research/mc-launcher-study/README.md) R3、执行计划 W2-1
> 分支：`feat/w2-job-center-20261225`（**独立新工作树** `D:/Projects/_worktrees/pg-w2-job-20261225`，从 Wave 1 验收头 `b239148` 切出）
> 状态：**第一、二阶段完成（核心/持久化/API + 既有内存任务只读投影 + 10 条新测试）；整包仍未完成**——尚无任何任务可由统一中心控制，未改既有执行器，未做灵动岛/任务抽屉/前端同源展示。看板 W2-1 保持进行中。

## 1. 本阶段交付

| 交付面 | 内容 | 位置 |
|---|---|---|
| **统一 Job 模型** | `JobRecord`：`id,type,subjectId,subjectName,phase,progress,bytes,totalBytes,speed,eta,cancellable,pausable,paused,cancelRequested,errorCode,logsRef,message,createdAt,updatedAt,startedAt,finishedAt`；`JobPhase` = queued/running/paused/succeeded/failed/cancelled/interrupted（camelCase wire）；`JobTypes` = install / content_install / update / verify / repair / import / backup / export（8 类） | `Pineglow.Launcher.Services/JobCenter.cs` |
| **持久化 Job 中心** | `JobCenter(stateDirectory)`：内存列表 + 每次变更**原子落盘** `jobs.json`（先写 `.tmp` 再覆盖移动，UTF-8 无 BOM、camelCase、缩进）；`Snapshot()` 返回 `(SchemaVersion=1, GeneratedAt, Revision, Jobs 副本)`；`Revision` 每次有效变更自增供轮询/SSE 判重；保留上限 200（优先保留活动任务 + 最近终态）；写入失败不伪装成功（`LastPersistenceError`，内存状态仍为真）。 | 同上 |
| **生命周期** | `Create`（未知 type 抛 `ArgumentException`；初始 queued、`Progress=null` 不冒充 0）；`MarkRunning`；`ReportProgress`（progress 夹取 0..1；bytes/speed 非负；eta<0→null；只在非终态生效）；`Complete`（progress=1、cancellable=false、errorCode 清空）；`Fail(errorCode 必填)`；`MarkCancelled`；终态不可被后续 Complete/Fail/进度覆盖。 | 同上 |
| **协作式取消** | `RequestCancel`：queued 且 cancellable → 直接 `cancelled`；running/paused 且 cancellable → 只置 `cancelRequested=true`，阶段不变（由执行者在安全点调查 `cancelRequested` 并调用 `MarkCancelled`，**不假装已停**）；不可取消/已终态 → `JOB-NOT-CANCELLABLE` / `JOB-ALREADY-FINISHED`；不存在 → `JOB-NOT-FOUND`。 | 同上 |
| **真实暂停语义** | `SetPaused(true/false)` 仅对 `pausable=true` 的 running/paused 任务生效；不满足（含不可暂停阶段、未暂停时 resume）返回 `JOB-NOT-PAUSABLE`，阶段与 `paused` 均不变——**不可暂停阶段不显示假暂停**。 | 同上 |
| **重启恢复** | `JobCenter` 构造时加载 `jobs.json`：所有未终态（queued/running/paused）→ `interrupted` + `errorCode=JOB-INTERRUPTED` + `cancellable=false` + `paused=false` + `finishedAt`，`RecoveredInterrupted` 计数；已终态（succeeded/failed/cancelled）原样保留；再次重启不重复计数。 | 同上 |
| **损坏恢复** | `jobs.json` 非 JSON/空 → 改名为 `jobs.json.corrupt-<UTC 时间戳>` 保留证据后以空列表恢复，`RecoveryNote` 记录原因；schemaVersion 不匹配 → 不加载旧任务并在 `RecoveryNote` 说明（不改写旧文件）。 | 同上 |
| **共享实例** | `JobStore.Shared`：默认目录 `PlatformPaths.GetConfigDirectory()/jobs`；`ResetSharedForTest(dir)` 供测试隔离（不影响生产默认）。 | 同上 |
| **本地 API** | `GET /api/jobs`（轮询快照：`schemaVersion,generatedAt,revision,activeCount,recoveredInterrupted,recoveryNote,persistenceError,jobs`）；`GET /api/jobs/{id}`（200 或 404 `JOB-NOT-FOUND`）；`GET /api/jobs/events`（SSE：`event: snapshot\ndata: <与 /api/jobs 同构 JSON>\n\n`，revision 变化才重发，5s 心跳注释，单连接最长 30s；`?once=1` 发首帧即结束）；`POST /api/jobs/{id}/cancel`（202 接受 / 404 / 409 明确 errorCode，body 带当前 job）；`POST /api/jobs/{id}/pause` 与 `/resume`（200 或 404/409 `JOB-NOT-PAUSABLE`）。 | `LocalApiService.Jobs.cs`（约 160 行）、`LocalApiService.Routing.cs`（+6 路由） |

## 2. 测试与验证（第一阶段）

新增 `dev/PineglowLauncher.Tests/JobCenterTests.cs`（**8 条**）：
- `JobCenterTests` 7 条：字段契约/落盘 camelCase JSON/8 种类型/未知类型拒绝；重启 queued→interrupted+`JOB-INTERRUPTED` 且二次重启不重复计数；生命周期与进度夹取/终态不可覆盖/Fail 必填错误码；协作式取消（排队立即取消、运行中只置请求标记、不可取消返回 `JOB-NOT-CANCELLABLE` 且无任何标记）；暂停语义（可暂停→paused→resume，不可暂停/未暂停 resume 返回 `JOB-NOT-PAUSABLE`）；重启时 running/paused 全部 interrupted 而终态保持不变；损坏文件另存 `.corrupt-*` 后空恢复并可继续持久化；保留上限 200 仍保留活动任务。
- `JobCenterApiTests` 1 条（`[Collection("LocalApiService")]`，真实回环 LocalApi + 临时目录）：`/api/jobs` 快照字段与 revision/activeCount；`/api/jobs/{id}` 200/404；取消 queued→202 cancelled、不可取消→409 且 job 仍 running；不可暂停→409 `JOB-NOT-PAUSABLE`、可暂停→200 paused→resume running；`/api/jobs/events?once=1` 返回 `text/event-stream` 且首帧 `event: snapshot` data 可解析为同构 JSON；最后用新 `JobCenter(jobsDir)` 重新加载验证落盘状态（已取消保持 cancelled，running 重载为 interrupted + `JOB-INTERRUPTED`）。

定向命令：`dotnet test dev/PineglowLauncher.Tests/Pineglow.Launcher.Tests.csproj -c Debug --filter "FullyQualifiedName~JobCenter|FullyQualifiedName~ApiRouteInventoryTests|FullyQualifiedName~LocalApiServiceSplitTests"` → **24 通过 / 0 失败**（8 条新测试 + 路由清单/拆分守卫等 16）。

全量门禁与独立复核：见 §4（提交后补记实际数字与日志路径）。

## 3. 未完成 / 已知边界（必须保留）

1. **未接入既有执行器**：当前 `DownloadTasks`、`ContentTasks`、`UpdateState`、`BatchUpdateJob`、`ImportJobRegistry`、`ImportUploadSessions`、备份/导出等仍走各自内存/分散状态；本阶段没有改动它们，也没有任何现有任务自动出现在 `/api/jobs`。因此「同时启动安装 + 整合包更新 + 备份，切页/缩放/重开窗口仍见全部」这一验收尚未实现——目前只有直接调用 `JobCenter`/`JobStore.Shared` 写入的任务可见。
2. **无前端**：未改 `ui/**`；灵动岛/状态坞/下载队列/设置更新状态没有改为读取 `/api/jobs`，也没有任务抽屉 UI；四表 CSS 未变。SSE 仅由 API 集成测试用 `once=1` 验证首帧，未做长时间流/断线重连/多客户端压力测试。
3. **取消是协作式契约**：`JobCenter` 无法抢占执行中的工作；未经改造的 worker 不会检查 `cancelRequested`，不会自动清理半成品。queue 中直接取消也不触发旧执行器清理。需在 W2-2/W2-3 等接入时实现安全点与回滚/清理测试。
4. **Job 类型仅是契约常量**：`pausable/cancellable` 由创建方声明；未强制某个 type 的默认策略（例如 update 写入阶段应由执行器创建 `cancellable=false, pausable=false` 的任务）。
5. `JobCenter` 写入失败只记录 `LastPersistenceError`，未做重试/降级到只读提示；多进程/多实例并发访问同一 jobs 目录未加跨进程锁（单启动器单实例假设）。`JobStore.Shared` 进程内单例，测试通过 `ResetSharedForTest` 隔离。
6. 任务保留裁剪（>200）可能裁掉最旧的活动任务（极端并发超过 200 个活动任务时）；未做过期清理/归档到日志。
7. `LocalApiService.Jobs.cs` 未新增单独权限层，沿用本地 API 的 token 鉴权；SSE 30 秒自动断开，客户端需重连或轮询 `/api/jobs`。

## 4. 下一阶段（完成 W2-1 的最小路径）

1. 将下载/内容安装、更新下载/应用、批量更新、导入、AI 修复/资源校验、备份/导出改为创建/更新/完成/失败对应 `JobRecord`（先以 adapter 包装既有状态机，保留旧 API 字段做兼容投影）。
2. v2 任务抽屉/状态坞（灵动岛）改为仅消费 `/api/jobs`（SSE + 轮询降级），不可暂停/取消阶段按 `pausable/cancellable` 隐藏或禁用对应按钮，显示 `errorCode`。
3. 补齐并发安装 + 整合包更新 + 备份、切页/重开窗口/重启恢复、取消清理半成品的真实渲染与接口证据。

## 5. 全量门禁与独立复核（仅覆盖第一阶段核心，不代表整包 W2-1 验收）

- 提交：`b177481` 核心实现 + 测试 + 交接文档；`902aca5` 基线刷新。
- 全量门禁（`node scripts/gates.cjs --baseline` @ `b177481`）：**exit 0** — C# **2123 通过 / 0 失败 / 0 跳过**（2115 + 8 新测试）；前端 **755 通过 / 0 失败**；CSS token 71；closure PASS；v15 6/6 PASS。日志：`D:/Projects/_worktrees/pg-w2-job-20261225-evidence/gates-w2-job-baseline.txt`。
- 独立 QA 工作树 `pg-w2-job-qa-20261225 @ 902aca5`（`qa/w2-job-core-verify-20261225`，验证后已移出并删临时分支）：五道门全部 PASS（C# 2123 / 前端 755 / CSS 71 / closure / v15 6/6）；基线新鲜度通过。日志：`gates-w2-job-qa-independent.txt`。
- 本阶段**未改前端/未发布 EXE/未做真实渲染**，因此没有新的 UI 截图或 live-ui 证据；真实 LocalApi 验证仅限 `JobCenterApiTests` 的回环 HTTP 调用（快照/详情/取消/暂停/继续/SSE once=1）。

## 6. 第二阶段追加：既有内存任务只读投影（可见性统一，控制未接入）

- 新增 `JobProjection.cs`：把旧内存任务投影为同构 `JobRecord`，并入 `GET /api/jobs` 与 SSE 快照：
  - `DownloadTasks` → `live-download-{id}`，type `install`，subjectId=VersionId，subjectName=`Minecraft {VersionId}`，映射 queued/downloading/paused/completed/failed，含 progress/bytes/totalBytes/speed/eta（仅当 total>bytes 且 speed>0 时计算 eta）、failed 时 errorCode=`DOWNLOAD-FAILED`。
  - `ContentTasks` → `live-content-{id}`，type `content_install`，subjectId=ProjectId（缺省 Id），subjectName=Title（缺省 ProjectId），failed 时 errorCode=`CONTENT-INSTALL-FAILED`；pausable=false。
  - 更新状态 `downloading/applying/completed/failed`（非 idle）→ `live-update`，type `update`，含 version/error 映射，failed 时 errorCode=`UPDATE-FAILED`。
  - 投影任务一律 `cancellable=false, pausable=false`（**只读可见性**；取消/暂停仍由旧端点负责，不在统一 API 里提供假控制）；queued 任务 `progress=null` 不冒充进度。
- 统一 `revision` = 持久 `Revision * 1_000_003 + 活动投影指纹`（FNV-1a，变化敏感于旧任务状态/进度/字节/消息）；`/api/jobs` 与 SSE 共用同一合并结果；旧任务进度变化会改变 revision，SSE 会重发完整快照。`activeCount` 统计合并后的非终态任务。
- 测试追加（`JobCenterTests.cs` 内共 10 条新测试）：`Projection_MapsLegacyStatusesToUnifiedJobs_WithoutFakeControlOrFakeProgress`（下载运行/排队/失败、内容运行/完成、更新 idle/applying/failed、无假控制）；`Projection_MergeAndRevision_ChangeWhenLegacyProgressChanges`（持久在前、同状态 revision 不变、进度变化 revision 改变）；API 测试追加：向真实共享域注入下载任务 → `/api/jobs` 出现 `live-download-dl-live-1`（running/0.5/bytes 100/speed 10/eta>0/不可暂停取消）→ 改进度 0.75 → revision 变化且 SSE once 帧含新值 → 清理。
- 仍未做：旧 worker 不读取 JobCenter 的控制字段；新 JobCenter 任务不会驱动旧任务；投影任务不再「重启即失」由第三阶段补上；未改 UI。下一阶段仍需执行器接线、控制闭环与 v2 任务抽屉/灵动岛同源。

## 7. 第三阶段追加：旧任务只读镜像持久化（重开/重启仍可见，标中断不装活）

- `JobCenter.MirrorLegacy(live)`：`/api/jobs` 与 SSE 循环在读取实时投影后调用，把 `live-download-* / live-content-* / live-update` 镜像进持久 `jobs.json`。新 id 直接收录并强制 `cancellable=false, pausable=false`；同 id 非终态仅在「阶段变化 / 进度变动≥1% / 距上次镜像≥1s」时节流更新（避免每次快照都写盘）；已有终态不被覆盖。
- `JobProjection.Merge` 合并时按 id 去重（同 id 以实时投影为准），镜像记录不会在快照里重复。
- 重启加载时镜像的非终态记录按统一规则转为 `interrupted + JOB-INTERRUPTED`，因此旧下载/内容/更新任务在重开窗口或重启后仍能在 `/api/jobs` 看到历史，且不会假装还在运行；**控制权仍归旧端点**（统一 API 对它们仍不提供假取消/暂停）。
- 测试：扩展真实 LocalApi 集成测试——注入下载任务并两次拉取后，`/api/jobs` 仍只有 4 条（镜像去重），`jobs.json` 重载后 `live-download-dl-live-1` 存在且为 `interrupted/JOB-INTERRUPTED`、不可暂停/取消。
- 边界：镜像只在至少被 `/api/jobs` 或 SSE 观察过一次后发生；未观察过的旧任务仍不持久；镜像历史随 200 条上限被裁剪；镜像节流可能导致重启前最后一小段进度（<1% 且 <1s）未落盘；旧任务仍在运行时若进程退出，旧 worker 不会读 `cancelRequested`，镜像仅记录状态。

## 8. 第四阶段追加：live-download 暂停/继续控制桥（统一 API → 旧下载状态机）

- 投影：`DownloadTaskEntry` 投影任务的 `pausable` 改为 `active`（queued/running/paused 时为 true；completed/failed 为 false）；`cancellable` 仍为 false（旧下载没有统一取消端点，不显示假取消）。
- 控制桥：`POST /api/jobs/live-download-{taskId}/pause` 与 `/resume` 由 `LocalApiService.Jobs.cs` 的 `TryControlLiveDownload` 转交给旧下载状态机，与旧 `/api/downloads/{id}/pause|resume` 使用同一组字段与辅助函数：
  - 暂停：仅 `downloading/queued` → `PauseRequested=true`、`Status="paused"`、`BytesPerSecond=0`、`Message="已暂停，可继续下载"`、取消旧 `Cancellation`、`UpsertQueuedDownload(Paused)`；其他阶段返回 `409 JOB-NOT-PAUSABLE`（已暂停再暂停也是 409，不重复取消、不伪装成功）。
  - 继续：仅 `paused` → 清 `PauseRequested`、`Status="queued"`、新 `Cancellation`、`RemoveQueuedDownload`、必要时按实例重建 `GameDirectory`，`Task.Run(RunDownloadTaskAsync)` 启动旧执行器；其他阶段 409。
  - 成功统一返回 `200 {ok:true, job}`（`job` 为最新只读投影）；不存在的 taskId → `404 JOB-NOT-FOUND`。其它 `live-content-*/live-update/live-update` 或普通 id 仍走 `JobCenter.SetPaused`（非 pausable → 409/404）。
- 测试更新：投影测试改断言 running 下载 `Pausable=true`、failed 下载 `Pausable=false`；API 集成在注入假下载任务后调统一 pause → 200 job phase=paused/paused=true，并回读旧条目 `Status=paused, PauseRequested=true, BytesPerSecond=0`；再次 pause → 409 `JOB-NOT-PAUSABLE`；未知 id → 404。
- 仍未验证/未完成：**resume 桥未在自动测试中执行**（它会真实调用 `RunDownloadTaskAsync` 触发下载任务，需真实网络/完整夹具；代码路径与旧端点同源但未实跑）；其它旧任务（内容安装、更新、备份、导入）尚无控制桥；`live-` 控制桥仍不写入 JobCenter 的 `cancelRequested`；前端任务抽屉/灵动岛同源仍缺失；第四阶段未另做独立 QA。
## 第五阶段追加：v2 任务中心抽屉（只消费 /api/jobs，能力位驱动控制）

- STATE.jobs(data/loading/error/open/fetchedAt/timer)；loadInitialState 完成后 fire-and-forget loadJobs()；仅 GET /api/jobs（localApi 同源），不伪造任务；有 queued/running/paused 任务或抽屉打开时每 3s 轮询，否则停止；失败保留错误并显示 role=alert。
- ensureJobsDrawer 在底部状态坞动态插「任务 N」按钮（#v2JobsBtn）与复用 .v2-dock-popover 的任务抽屉（#v2JobsPopover）：关闭按钮 #v2JobsPopClose、#v2JobsList、刷新 #v2JobsRefresh；列表每行显示 subjectName、phase 中文 chip（排队中/进行中/已暂停/已完成/失败/已取消/已中断）、type、progress 百分比（null 不显示）、message、errorCode、能力位 data-job-cancellable/pausable。
- 控制按钮严格按 API 字段：pausable && running → 暂停；pausable && paused → 继续；cancellable && queued/running/paused → 取消；否则显示「此任务当前无可用的暂停/取消操作。」（不展示假按钮）；点击调用 POST /api/jobs/{id}/{pause|resume|cancel}，toast 成功/本地拒绝原因，然后重新拉取快照。
- mock-server 新增 GET /api/jobs（任务形状与真实一致，3 个演示 job：running 可暂停不可取消的 install、paused 可继续的 content_install、queued 可取消的 backup）及 POST /api/jobs/{id}/{pause|resume|cancel}；新增 jobs-drawer.json 场景。
- 验证：v2-support-error-card 追加 W2-1-JOBS-DRAWER 静态契约（6 通过）；真实 Edge smoke jobs-drawer 1/1 PASS（3 个任务/能力按钮断言、点取消 toast「已请求取消」、无横向溢出），截图 evidence/smoke-jobs/01-jobs-drawer-dark.png。
- 限制：面板复用窄侧栏抽屉宽度（约 218px），长标题会折行；未实现按任务类型的详情跳转/日志入口；live-download 暂停/继续仍走真实后端（smoke 为 mock，后端 pause 由 C# API 测试覆盖，resume 桥仍无自动测试）；抽屉渲染/轮询的交互由真实 Edge smoke 覆盖，未新增组件层单测。
## 独立复核追加（含第五阶段任务抽屉 @ d9b1b05 / 基线 2556adc）

- 另起干净工作树 `pg-w2-job-qa5-20261225`（临时分支 `qa/w2-job5-verify-20261225`，从 2556adc 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2125 通过 / 0 失败 / 0 跳过；前端 756 通过 / 0 失败；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 d9b1b05，此后只改文档）。日志：`D:/Projects/_worktrees/pg-w2-job-20261225-evidence/gates-w2-job-stage5-qa-independent.txt`。
- 发布 EXE 实机：单文件发布 + `verify-ui-pages-live.cjs` → UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0。
- 真实 Edge smoke（mock /api/jobs）：jobs-drawer 1/1 PASS（3 任务、能力按钮按字段出现、取消触发 toast、无横向溢出）；截图 smoke-jobs/01-jobs-drawer-dark.png。未在真实 EXE 上开抽屉点暂停/继续（live 验收只渲染七视图）；后端 pause API 已有真实测试，resume 仍无自动化实测。
## 第六阶段追加：live-download resume 桥自动化测试（不再只有 pause 实测）

- LocalApiService.Jobs.cs 增加 internal ResumeDownloadStarterForTest 可注入启动器（仅测试替换；生产为 null 时仍 Task.Run(RunDownloadTaskAsync)）。
- JobCenterTests API 回环测试在 pause 断言后新增 resume 分支：注入捕获启动器 → POST /api/jobs/live-download-dl-live-1/resume 返回 200 {ok:true, job.phase=queued, paused=false}；旧条目 Status=queued、PauseRequested=false、BytesPerSecond=0、Message=继续下载、Cancellation 新且未取消；启动器恰好收到同一 entry/游戏目录/token；紧接着再次 resume 返回 409 JOB-NOT-PAUSABLE（不重复启动）；测试 finally 重置注入钩子。
- 运行 JobCenterTests 过滤（含 API 回环集成）9 通过 / 0 失败。真实下载执行器未被启动（测试注入）；生产实际 resume 下载恢复仍需真实/回环下载执行证据。
## 独立复核追加（含第六阶段 resume 桥测试 @ 8b5d925 / 基线 a029b28）

- 另起干净工作树 `pg-w2-job-qa6-20261225`（临时分支 `qa/w2-job6-verify-20261225`，从 a029b28 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2125 通过 / 0 失败 / 0 跳过；前端 756；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 8b5d925，此后只改文档）。日志：`D:/Projects/_worktrees/pg-w2-job-20261225-evidence/gates-w2-job-stage6-qa-independent.txt`。
