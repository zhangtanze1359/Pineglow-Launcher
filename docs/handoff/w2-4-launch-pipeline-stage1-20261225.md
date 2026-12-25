# W2-4（LaunchPipeline 分步可观测 + RuntimeRepair）第一阶段交付记录（纯状态机）

> 工作树 `pg-w2-launch-20261225` @ `feat/w2-launch-pipeline-20261225`（从 `975e22b` 新开独立 worktree）。状态：**仅第一阶段完成；未接入真实启动流程/RuntimeRepair/进程对账**。

## 已交付
- `LaunchPipeline.cs`（纯内存状态机，时间由调用方传入，不启动进程/不读写磁盘）：
  - 默认步骤 preflight（启动前检查）→ java → assets → args → process；可自定义有序步骤 ID（禁止空/重复）。
  - `Start(now)` 仅 idle 一次，首步置 Running；`BeginStep(id, now)` 只允许按序（前序全部 Succeeded、无其它 Running）；`CompleteStep(id, now)` 记录 FinishedAt；`FailStep(id, errorCode必填, message, now)` 记录失败步骤/错误码/消息，并把其后所有 Pending 步骤标 Skipped（前序失败未执行），Phase=failed；`Snapshot()` 返回 LaunchPipelineSnapshot(InstanceId, Phase, FailedStepId, ErrorCode, Steps)；`Succeeded` 所有步骤成功时为 true；全部步骤成功 Sat 后 Phase 视为 succeeded。
  - 非法转移抛 InvalidOperationException/ArgumentException（重复 Start、跳步、完成未运行步骤、空 errorCode、未知步骤、失败已完成步骤）。
- `LaunchPipelineTests.cs`：5 条全过（顺序成功、Java 失败定位 PG-JAVA-001 且后续 Skipped、乱序/非法转移拒绝、自定义步骤与首步失败、构造参数校验）。

## 未完成 / 边界
- 未接入真实启动流程（Java 探测/参数/进程启动均未调用）；无事件流/持久化/JobCenter 关联；无 RuntimeRepair（只补缺失/损坏运行文件）与 `ArgumentList` 规则、running.json pid/startTime 对账；无 UI/渲染/实机/独立 QA。
## 第二阶段追加：RuntimeRepairPlanner 启动前运行文件修复规划（纯函数）

- RuntimeFileExpectation(RelativePath, Size, Sha256)；RuntimeRepairPlan(Missing, Corrupt, Healthy)（ToRepair/RequiresRepair）。
- RuntimeRepairPlanner.Plan(expected, actual)：仅把「缺失」或「大小/哈希不符（空或非法实际哈希也算损坏）」列入修复；健康文件（哈希仅大小写不同视为一致）与不在期望清单中的用户文件绝不列入修复/删除；按路径排序；expected 为空/null 安全；校验路径合法性（经 InstanceChangePlanner.NormalizePath）、非负大小、合法 SHA-256、重复路径拒绝。
- RuntimeRepairPlannerTests 4 条全过：缺失/哈希不符/大小不符/健康（大小写不同）分类；全部健康无需修复；空/ null 期望与额外用户文件被忽略；非法期望拒绝与空实际哈希判损坏。
- 仍未读写磁盘/实际下载替换；未接入启动流程或 LaunchPipeline；无 UI/实机/独立QA。
## 第三阶段追加：RunningProcessJournal 运行进程登记与 pid+startTime 对账

- RunningProcessEntry(Pid, StartTimeUtc, InstanceId)；RunningProcessReconcileResult(Alive, Stale, FileCorrupt, Note)。
- RunningProcessJournal(root).Register 条目（拒绝 pid<=0/空实例；同 pid 或同实例先移除再写；startTime 归一 UTC；原子写 running.json 含 schemaVersion=1/processes）。
- Load：损坏 JSON 另存 running.json.corrupt-* 保留证据并返回空列表；缺失字段条目跳过。
- Reconcile(probe)：probe(pid) 返回当前进程启动时间或 null；仅 pid 存在且启动时间完全相等（且登记时间非 MinValue）才算 alive，其余 stale——同 pid 但启动时间不同判定为 pid 被复用，不误认；只把 alive 写回登记。
- RunningProcessJournalTests 4 条全过：注册替换同 pid/实例并落盘 UTC 字段；alive/复用 pid/已退出/未知全部归类且仅写回 alive；零启动时间永不匹配；损坏文件另存证据后按空对账并写回空登记，非法参数拒绝。
- 仍未接入真实进程启动/退出注册/进程探测（probe 由调用方提供）；未接入启动流程或 LaunchPipeline/JobCenter/UI；无真实 EXE/渲染/独立QA。
## 独立复核（W2-4 第一至三阶段代码 @ 4ecf6ca / 基线 b1ef367）

- 另起干净工作树 `pg-w2-launch-qa-20261225`（临时分支 `qa/w2-launch-verify-20261225`，从 b1ef367 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2196 通过 / 0 失败 / 0 跳过；前端 755 通过 / 0 失败；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 4ecf6ca，此后只改文档）。日志：`D:/Projects/_worktrees/pg-w2-launch-20261225-evidence/gates-w2-launch-qa-independent.txt`。
- 复核范围仅自动化门禁与单元测试（LaunchPipeline 5 + RuntimeRepairPlanner 4 + RunningProcessJournal 4）；未接入真实启动/进程探测/渲染，W2-4 整包仍 active。
## 第四阶段追加：真实 Windows 子进程对账证据

- RunningProcessJournalRealProcessTests 1 条：真实启动 cmd.exe /c ping -n 8 127.0.0.1 >nul 子进程，用 Process.GetProcessById(pid).StartTime.ToUniversalTime 作为真实 probe；读取子进程真实启动时间并 Register 后 Reconcile → Alive 精确 1 条（pid/instanceId 正确）、Stale 空、running.json 现存 1 条；Kill 整棵进程树并 WaitForExit 后再次 Reconcile → Alive 空、Stale 为该 instanceId、登记文件写回空。测试 finally 兜底杀子进程。
- 证明的是真实 OS 进程启动时间可被登记/对账识别存活与退出；仍未接入产品真实游戏启动/退出调用（probe 与生命周期仍由调用方负责），未验证真实 Minecraft/Java 进程或 pid 复用实机；无独立QA阶段4。
## 第五阶段追加：LaunchArgumentBuilder 逐参构建（ArgumentList 语义）

- LaunchArgumentBuilder.Build(maxMemoryMb, windowWidth, windowHeight, customJvmArgs?, customGameArgs?)：依次返回 -Xmx{N}m、自定义 JVM 参数逐参、--width W --height H、自定义游戏参数逐参；不进行 shell 拼接；校验内存 1..1048576 MB、窗口宽高 >=1。
- SplitArguments(commandLine)：按空白拆分为独立参数，支持单/双引号包裹并保留引号内空格；拒绝控制字符（换行/回车/Tab 等）与未闭合引号；null/空白返回空。
- LaunchArgumentBuilderTests 6 条（4 Fact + 2 Theory 非法控制字符行）全过：顺序与引号内空格参数、空白/引号保留与空 token 丢弃、控制字符拒绝、未闭合引号与非法范围拒绝及默认参数。
- 仍未接入真实 ProcessStartInfo.ArgumentList/启动服务；未实现 RuntimeRepair 执行器；未独立 QA 阶段5。
## 独立复核追加（含第五阶段与真实子进程测试 @ f76d5cd / 基线 1e9e54f）

- 另起干净工作树 `pg-w2-launch-qa5-20261225`（临时分支 `qa/w2-launch5-verify-20261225`，从 1e9e54f 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2203 通过 / 0 失败 / 0 跳过（含运行器在真实 Windows 子进程上的 RunningProcessJournal 对账测试与 LaunchArgumentBuilder 控制字符/引号测试）；前端 755 通过 / 0 失败；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 f76d5cd，此后只改文档）。日志：`D:/Projects/_worktrees/pg-w2-launch-20261225-evidence/gates-w2-launch-stage5-qa-independent.txt`。
- 复核范围仅自动化门禁与测试；W2-4 五个组件仍未接入真实启动服务，整包 active。
## 第六阶段追加：RuntimeRepairExecutor 启动前修复执行器（校验后原子落位，失败不破坏旧文件）

- RuntimeRepairExecutor.RepairAsync(runtimeRoot, expected, fetch, ct)：扫描实际运行文件流式 SHA-256 → RuntimeRepairPlanner 计算 Missing/Corrupt/Healthy → 仅对需修复项调用 fetch(expectation, ct) 取字节；校验大小与 SHA-256 均一致后写同目录 .pg-repair 临时文件并 File.Move 覆盖落位；大小/哈希不符、取不到(null)或 IO/权限错误记 Failed 原因，不写坏字节、删除临时文件、保留原文件；健康文件不调用 fetch、不被改写；清单外用户文件不触碰；取消抛 OperationCanceledException 并清理临时文件；空/ null 期望不调用 fetch。
- RuntimeRepairExecutorTests 3 条（真实临时目录落盘）全过：只替换 missing+corrupt（健康与 saves/world.dat 用户文件字节不变，fetch 只调用 2 次，无 .pg-repair 残留）；大小不符/哈希不符/未取到分别 Failed 且坏字节不落位、旧损坏文件保留；空期望不 fetch、取消在 fetch 前中止。
- 仍未接入真实启动服务/下载器（fetch 由调用方提供，未接 ManagedDownloadClient）；未在 LaunchPipeline/UI 中调用；无独立QA阶段6。
## 独立复核追加（含第六阶段 RuntimeRepairExecutor @ 7ce35d6 / 基线 a6d9c76）

- 另起干净工作树 `pg-w2-launch-qa6-20261225`（临时分支 `qa/w2-launch6-verify-20261225`，从 a6d9c76 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2206 通过 / 0 失败 / 0 跳过（含 RuntimeRepairExecutor 真实临时目录落盘/坏数据不落位测试）；前端 755 通过 / 0 失败；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 7ce35d6，此后只改文档）。日志：`D:/Projects/_worktrees/pg-w2-launch-20261225-evidence/gates-w2-launch-stage6-qa-independent.txt`。
- 复核范围仅自动化门禁与单元/落盘测试；W2-4 六个组件仍未接入真实启动服务/下载器/UI，整包 active。
## 第七阶段追加：MonitoredProcessRunner 真实子进程启动原语（Pipeline + ArgumentList + Journal 首次真正联动）

- MonitoredProcessRunner.StartAsync(pipeline, journal, command, arguments, workingDirectory, now, ct)：
  - 要求 pipeline 的 process 步骤 Pending（且前序步骤全部 Succeeded，自动 BeginStep）或 Running；用 ProcessStartInfo.ArgumentList 逐参传参（UseShellExecute=false, CreateNoWindow, 重定向 stdout/stderr，不经 shell 拼接）。
  - 真实 Process.Start 后读取 StartTime UTC → RunningProcessJournal.Register(pid,startUtc,instanceId) → pipeline.CompleteStep("process")；返回 MonitoredLaunchResult(Process, Pid, StartTimeUtc)。
  - 启动失败（含命令不存在/权限）→ 杀并释放已建进程、若 process 仍 Running 则 FailStep(PG-LAUNCH-PROCESS, message)，抛 InvalidOperationException("PG-LAUNCH-PROCESS 启动进程失败：…")；不登记 journal。取消在启动前抛 OperationCanceledException。
- MonitoredProcessRunnerTests 2 条（真实 Windows 子进程）：① 驱动 LaunchPipeline 前四步后以 cmd.exe /c ping -n 8 127.0.0.1 启动 → pipeline Succeeded/Phase succeeded、pid>0、journal 条目 pid/startTime/inst-runner 一致、真实 probe Reconcile 判 Alive；Kill 进程树 WaitForExit 后 Reconcile → Stale 为该实例、journal 写回空；② 不存在命令 → 抛 PG-LAUNCH-PROCESS，pipeline FailedStepId=process/ErrorCode=PG-LAUNCH-PROCESS，journal 空。
- 仍未替换现有启动服务/启动器真实 Minecraft 启动链；未接 UI/JobCenter 事件；无实机游戏/渲染/独立QA阶段7。
## 独立复核追加（含第七阶段 MonitoredProcessRunner @ d5e6566 / 基线 80a67ec）

- 另起干净工作树 `pg-w2-launch-qa7-20261225`（临时分支 `qa/w2-launch7-verify-20261225`，从 80a67ec 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2208 通过 / 0 失败 / 0 跳过（含真实 Windows 子进程的 MonitoredProcessRunner 启动→Pipeline Succeeded→Journal 登记→Alive→Kill→Stale 测试，以及不存在命令→PG-LAUNCH-PROCESS 测试）；前端 755 通过 / 0 失败；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 d5e6566，此后只改文档）。日志：`D:/Projects/_worktrees/pg-w2-launch-20261225-evidence/gates-w2-launch-stage7-qa-independent.txt`。
- 复核范围仅自动化门禁与测试；MonitoredProcessRunner 仍未替换现有启动服务，W2-4 整包 active。
## 第八阶段追加：真实 LauncherService.LaunchAsync 接入 LaunchPipeline + Registry + MonitoredProcessRunner/Journal

- LaunchProfile 新增可选 InstanceId（仅观测/进程登记，不参与参数构建）；LocalApiService.Instances.Launch.cs 的启动 profile 填 InstanceId（文件仍 ≤600 行）。
- 新增 LaunchSessionRegistry：按实例键保存最近 LaunchPipelineSnapshot；SubjectKey 优先 InstanceId 回退 VersionId；JournalFor 仅当有 InstanceId 时返回游戏目录下 logs/.pineglow/running.json 的 RunningProcessJournal（避免污染用户存档根）。
- LauncherService.LaunchAsync 真实启动流程改造：
  - 启动前创建 LaunchPipeline 并 Start；BuildCommandAsync 失败 → preflight 步骤 FailStep(PG-LAUNCH-BUILD, message) 并记录 Registry 后原样抛出；
  - BuildCommandAsync 成功 → 顺序标记 preflight/java/assets/args 步骤 Succeeded；
  - 用 MonitoredProcessRunner.StartAsync（ArgumentList 逐参启动、读取真实进程 StartTime、注册 RunningProcessJournal、完成 process 步骤）替代原 Process.Start 块；失败时 runner 标 PG-LAUNCH-PROCESS 并清理；finally 把最新 Pipeline Snapshot 写入 Registry；
  - 后续既有 stdout/stderr PipeAsync、退出快照 cell、WaitAndCacheExitAsync 逻辑保持不变。
- MonitoredProcessRunner.StartAsync 的 journal 参数改为可空：无 InstanceId 的调用（如旧脚本导出路径）仍走 Pipeline 观测但不写 running.json。
- 测试：LauncherServicePipelineIntegrationTests 2 条（真实 LauncherService 对无效版本目录 LaunchAsync → Registry 中 Phase=failed/FailedStepId=preflight/ErrorCode=PG-LAUNCH-BUILD/后续步骤 Skipped；SubjectKey 回退与 JournalFor 仅实实例、路径 logs/.pineglow/running.json）；既有 MonitoredProcessRunner/LaunchPipeline/InstanceLaunchGuard/ExportScript 测试过滤运行 15 与 1967 全通过。
- 限制：Registry 目前仅进程内静态、无 LocalApi 查询端点/UI 展示；退出清理/重启自动 Reconcile 尚未接线（RunningProcessJournal 只登记）；未做真实 Minecraft/Java 启动实机/渲染/独立 QA 阶段8；LauncherService 真实成功启动仍依赖真实版本文件未自动测试。
## 独立复核追加（含第八阶段真实 LauncherService 接入 @ 6c85823 / 基线 e7b6335）

- 另起干净工作树 `pg-w2-launch-qa8-20261225`（临时分支 `qa/w2-launch8-verify-20261225`，从 e7b6335 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2210 通过 / 0 失败 / 0 跳过；前端 755 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 6c85823，此后只改文档）。日志：`D:/Projects/_worktrees/pg-w2-launch-20261225-evidence/gates-w2-launch-stage8-qa-independent.txt`。
- 复核范围仅自动化门禁/单元测试；W2-4 仍 active：Registry 无 API/UI、退出清理/重启 Reconcile 未接、无真实 Minecraft/Java 成功启动实机或渲染证据。
## 第九阶段追加：启动管线 API + v2 日志页可观测面板 + 退出对账收口

- 退出清理：LauncherService 启动成功后保留 RunningProcessJournal 引用；后台 WaitAndCacheExitAsync 完成后调用 journal.Reconcile(LaunchSessionRegistry.ProbeProcess)，真实退出进程条目从 running.json 清除（仅保留仍同 pid 同启动时间存活者）；对账异常只记日志不影响退出流程。
- LaunchSessionRegistry.ProbeProcess(pid)：真实 Process.GetProcessById(pid).StartTime UTC，进程不存在/无权限返回 null（用于判定 stale）。
- 新增 API GET /api/instances/{id}/launch-pipeline（LocalApiService.LaunchPipeline.cs + Routing）：解析实例真实游戏目录，对 logs/.pineglow/running.json 执行 Reconcile；返回 { ok, instanceId, snapshot:{instanceId,phase,failedStepId,errorCode,steps:[id,label,status小写,errorCode,message,startedAt,finishedAt]}|null, processJournal:{alive,stale,fileCorrupt,note} }；读 journal 失败 500 JOB-RUNNING-JOURNAL。
- v2 日志页新增「最近一次启动步骤」面板（复用 v2-update-panel/v2-support-panel，零新增 CSS）：loadLaunchPipeline 随日志页 ensureTabData/刷新/retry-logs 拉取，渲染整体 phase chip、逐步骤 label·status（含错误码）、失败步骤与错误码/消息、进程登记存活/过期计数；错误显示读取失败。mock-server 新增同路由演示返回（供画面冒烟）。
- 测试：新增 LaunchPipelineApiTests 1 条（真实 LocalApiTestHarness：记录失败在 assets 的 snapshot + 注册当前进程真实启动时间 → GET 200，snapshot phase=failed/failedStepId=assets/errorCode=PG-ASSETS-MISSING/5 步骤最后一步 skipped，processJournal.alive 命中当前 pid/inst-api-1）；v2-support-error-card 追加 W2-4-LAUNCH-UI 静态契约（6 通过）；真实 Edge smoke support-error-card 仍 PASS（1/1，截图含启动步骤面板成功状态与进程对账 1 存活）；定向 API/集成测试 3 通过。
- 限制：面板仅日志页签、仅最近一次启动快照（进程内静态，重启后清空）；无历史启动步骤列表；RuntimeRepairExecutor/LaunchArgumentBuilder 未并入 LauncherService（仍走既有参数/修复路径）；无真实 Minecraft/Java 成功启动实机/发布 EXE 渲染验证（阶段9未独立 QA）。
## 独立复核追加（含第九阶段 API/UI/退出对账 @ 0ecbb51 / 基线 3736977）

- 另起干净工作树 `pg-w2-launch-qa9-20261225`（临时分支 `qa/w2-launch9-verify-20261225`，从 3736977 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2211 通过 / 0 失败 / 0 跳过；前端 756 通过 / 0 失败；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 0ecbb51，此后只改文档）。日志：`D:/Projects/_worktrees/pg-w2-launch-20261225-evidence/gates-w2-launch-stage9-qa-independent.txt`。
- 发布 EXE 实机：`dotnet publish` 单文件 + `verify-ui-pages-live.cjs` → UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0。
- 真实 Edge smoke（mock）：support-error-card 1/1 PASS，截图 01-logs-error-card-dark.png 显示日志页顶部「最近一次启动步骤 · 启动成功」面板、五步骤成功、进程登记对账 1 存活待过期；未在真实 EXE 上触发真实启动验证该面板（live 验收仅七视图渲染）。
- 仍 active 的限制：无历史启动列表（仅最近一次，重启清空）；RuntimeRepairExecutor/LaunchArgumentBuilder 未并入真实启动；无真实 Minecraft/Java 成功启动实机。
## 第十阶段追加：最近一次启动快照持久化（重启后仍可回读失败步骤）

- LaunchSessionRegistry 新增 JsonOpts(camelCase+JsonStringEnumConverter)、SnapshotFileName=launch-pipeline-last.json、Persist(gameDirectory, snapshot)（实例 logs/.pineglow/ 下原子写，失败仅忽略不影响启动）、GetOrLoad(key, gameDirectory)（先内存，没有则从日志目录回读并缓存；损坏/缺失/IO返回 null）。ClearForTest 仍只清内存，便于模拟重启。
- LauncherService.LaunchAsync 在 BuildCommand 失败 preflight 分支与 runner finally 记录 Snapshot 时，对带 InstanceId 的 profile 同步 Persist（失败/成功均保存最近一次）；保持既有内存 Registry 行为。
- GET /api/instances/{id}/launch-pipeline 快照改用 GetOrLoad(instanceId, gameDir)：进程内重启清空后仍能返回上次启动步骤/失败步骤/错误码；journal 仍实时 Reconcile。
- LaunchPipelineApiTests 增强：记录失败 assets 的 pipeline 后 Persist 到 temp gameDir → 确认 logs/.pineglow/launch-pipeline-last.json 存在 → ClearForTest 内存清空 → GET 仍 200 返回 phase=failed/failedStepId=assets/errorCode=PG-ASSETS-MISSING/5 步骤。与 LauncherService 集成测试定向 3 通过。
- 限制：只保留最近一次（无历史多份）；仅带 InstanceId 的启动写入；文件在实例 logs 内，若实例目录不可写仅失去持久观测；重启回读的快照不表示进程仍在运行（仍以实时 journal 对账为准）；阶段10未独立 QA。
## 独立复核追加（含第十阶段持久化最近启动快照 @ db4b7db / 基线 1eb2560）
- 另起干净工作树 `pg-w2-launch-qa10-20261225`（临时分支 `qa/w2-launch10-verify-20261225`，从 1eb2560 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2211 通过 / 0 失败 / 0 跳过；前端 756 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 db4b7db）。日志：`D:/Projects/_worktrees/pg-w2-launch-20261225-evidence/gates-w2-launch-stage10-qa-independent.txt`。
