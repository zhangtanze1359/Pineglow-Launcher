# W2-3（Draft→Snapshot 与事务更新恢复点）第一阶段交付记录（纯变更规划）

> 工作树 `pg-w2-txn-20261225` @ `feat/w2-txn-change-plan-20261225`（从 `e5b6083` 新开独立 worktree）。状态：**仅第一阶段完成；整包未开始事务存储/回滚**。

## 已交付
- `InstanceChangePlanner.cs`（纯函数，不读写磁盘）：
  - `InstanceFileState(RelativePath, Size, Sha256)`、`InstanceChangePlan(Added, Removed, Modified, Unchanged)`（`TotalChanges`/`RequiresWrite`）；
  - `Plan(current, desired)`：按相对路径对比快照，大小或 SHA-256 不同即修改（大小不同即使哈希同也修改；SHA 大小写不敏感）；各类按路径 Ordinal 排序；空/null 列表安全；
  - 校验闸：拒绝重复路径、null 项、负大小、非 64 位十六进制 SHA-256、空/绝对/反斜杠/冒号/`..`/`.`/空段路径；`NormalizePath` 仅接受规范 POSIX 相对路径并 Trim。
- `InstanceChangePlannerTests.cs`：4 Fact + 8 条非法路径 Theory = 12 用例全过。

## 未完成 / 边界
- 未实现 Draft→commit 不可变 Snapshot、staging 暂存/原子切换、写失败 Abort 与 rollback 恢复点、索引/校验/恢复命令；无实例更新流程或 UI 集成。
- 不触网、无真实渲染/实机证据；未独立 QA。

## 门禁
见 `gates-w2-txn-stage1-baseline.txt`（待写入）。
## 第二阶段追加：InstanceTransaction 真实落盘事务（恢复点 staging + 逐文件原子写 + 失败整体回滚）

- InstanceTransaction.Apply(instanceRoot, desiredFiles, snapshotRoot, snapshotId, afterEachStep?)：
  - 校验实例目录存在、恢复点不在实例目录内、snapshotId 合法且不重复、目标文件路径走 InstanceChangePlanner.NormalizePath、拒绝 null 内容、拒绝当前实例含重解析点。
  - 先把当前实例完整拷贝到 snapshotRoot/<id>.staging 并写 manifest.json（schemaVersion/files含大小与SHA-256），staging 完整后原子改名为正式恢复点；失败清理 staging 并抛 InstanceTransactionException。
  - 按规划写入新增/修改（同目录临时 target.pg-new + Move overwrite）与删除；每步后调用故障注入钩子（测试用）。
  - 任一步失败：按已触碰文件逆序从恢复点**拷贝**还原（不是移动，恢复点保持完整；新增文件删除），抛 InstanceTransactionException(RolledBack=true)；回滚自身失败 RolledBack=false。
  - 无变更时仍留恢复点并直接返回；VerifySnapshot 逐文件校验恢复点大小/SHA-256。
- InstanceTransactionTests 5 条（临时实例目录 + 临时恢复点，真实落盘）：新增/修改/删除/不变并验证恢复点清单与原文；写入中途注入 IOException 全部回滚且恢复点未被搬空、无 .pg-new 残留；删除后注入失败把已删除的 b.txt 与新写文件/修改全部回滚；无变更仍留可校验恢复点；非法路径/恢复点在实例内/重复 id/null 内容在落盘前拒绝且实例不变。
- 定向 17（planner 12 + transaction 5）通过。仍未接入任何实例安装/更新流程或 UI；无恢复点一键恢复/索引列表 API、无并发锁、无跨卷/磁盘满/权限故障实机；未独立 QA。
## 第三阶段追加：一键恢复到历史恢复点（Restore，自身也可回滚）

- InstanceTransaction.Restore(snapshotDir, instanceRoot, preRestoreSnapshotRoot, preRestoreSnapshotId, afterEachStep?)：先 VerifySnapshot 校验清单与全部文件 SHA-256，失败抛「恢复点校验失败，拒绝恢复」且不触碰实例；校验通过后把快照文件（排除 manifest.json）作为目标快照调用 Apply，并先把恢复前当前状态保存到 preRestoreSnapshotRoot/preRestoreSnapshotId，因此「恢复」动作本身也可再回滚；写入/删除仍逐文件原子并沿用失败整体回滚。
- InstanceTransactionTests 追加 2 条（共 7）：① Apply 修改后 Restore 一次点击回到历史（a.txt/b.txt/keep 复原、新增 new/c.txt 消失），且 pre-restore 恢复点可校验并保存恢复前的新状态（new-a/new-c），历史恢复点仍完整；② 篡改历史快照文件后 Restore 在校验阶段拒绝，实例原样不变、不创建恢复点。
- 定向 19（planner 12 + transaction 7）通过。仍无恢复点列表/索引/清理 API、无 UI/安装更新流程接线、无并发锁与崩溃恢复；未独立 QA。
## 第四阶段追加：恢复点目录索引/校验列举/清理（ListSnapshots / PruneSnapshots）

- InstanceRecoveryPoint(SnapshotId, CreatedAt, FileCount, TotalBytes, Valid, Error)。
- InstanceTransaction.ListSnapshots(snapshotRoot)：枚举恢复点目录（跳过 *.staging 半截目录），逐点调用 VerifySnapshot 校验完整性，读取 manifest 的 snapshotId/createdAt/files 统计文件数与总字节，结果按创建时间倒序；损坏点仍列出但 Valid=false 且带 Error。
- InstanceTransaction.PruneSnapshots(snapshotRoot, keepNewest, protectedIds?)：保留最新 keepNewest 个（按列举顺序），protectedIds 永不删除；删除多余目录，并清理遗留 *.staging 孤儿目录；keepNewest<0 抛 ArgumentOutOfRangeException；返回删除的目录名。
- InstanceTransactionTests 追加第 8 条：Apply 生成 snap-A/B/C 并人为篡改 snap-A、留下 orphan.staging → List 返回 3 个且最新为 snap-C/Valid/FileCount=3/TotalBytes>0，snap-A 标 invalid 带 Error；Prune(keepNewest=1, protected={snap-B}) 删除 snap-A 与 orphan.staging，保留 snap-B（受保护）与 snap-C（最新）；负 keepNewest 拒绝。
- 仍未接入 LocalApi/UI/安装更新流程；清理策略仅按数量，不按磁盘配额/时间；无并发锁；未独立 QA。
## 独立复核（W2-3 第一至四阶段代码 @ 475b63a / 文档基线 0363651）

- 另起干净工作树 `pg-w2-txn-qa-20261225`（临时分支 `qa/w2-txn-verify-20261225`，从 0363651 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2182 通过 / 0 失败 / 0 跳过；前端 755 通过 / 0 失败；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 475b63a，此后只改文档）。日志：`D:/Projects/_worktrees/pg-w2-txn-20261225-evidence/gates-w2-txn-qa-independent.txt`。
- 复核范围仅自动化门禁与单元测试（真实临时文件落盘/回滚/恢复/清理测试在套件内运行）；未在独立工作树重做发布 EXE/真实渲染/真实文件占用故障；W2-3 整包仍 active（未接入 LocalApi/UI/安装更新流程，无并发锁/崩溃恢复）。
## 第五阶段追加：崩溃残留扫描与临时文件清理（ScanLeftovers / CleanupTempFiles）

- InstanceLeftovers(TempFiles, StagingDirectories)；InstanceTransaction.ScanLeftovers(instanceRoot, snapshotRoot) 只读扫描实例目录内全部 *.pg-new 临时文件与恢复点根下 *.staging 孤儿目录（排序返回相对路径/目录名），不删除任何文件。
- CleanupTempFiles(instanceRoot) 仅删除实例目录下 *.pg-new 临时文件并返回删除列表，不触碰正常文件、也不越过边界动恢复点目录；删除失败的文件保留在结果之外（下次扫描仍可见）。
- InstanceTransactionTests 追加第 9 条：手工放置 a.txt.pg-new、mods/keep.jar.pg-new 与 crash.staging/x.txt → 扫描精确找到 2+1 且只读不删；清理后临时文件清空、正常文件字节不变、crash.staging 仍在（需由 PruneSnapshots 或显式处理）。
- 仍未接入事务恢复流程/API/UI；仅扫描孤儿 .pg-new 与 .staging，不判断未完成写事务是否已部分生效（崩溃后实例仍可能混合新旧文件，需要上层用恢复点 Restore）；未独立 QA。
## 独立复核追加（含第五阶段代码 @ c00ffa6 / 基线 0bad5a1）

- 另起干净工作树 `pg-w2-txn-qa5-20261225`（临时分支 `qa/w2-txn5-verify-20261225`，从 0bad5a1 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2183 通过 / 0 失败 / 0 跳过；前端 755 通过 / 0 失败；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 c00ffa6，此后只改文档）。日志：`D:/Projects/_worktrees/pg-w2-txn-20261225-evidence/gates-w2-txn-stage5-qa-independent.txt`。
- 复核范围仅自动化门禁与单测（含真实临时目录落盘/回滚/恢复/清理）；W2-3 整包仍 active（未接入 API/UI/更新流程、无实例锁/自动崩溃恢复）。
## 第六阶段追加：恢复点 LocalApi + v2 日志页恢复点面板与一键恢复

- 新增 LocalApiService.RecoveryPoints.cs + 路由：GET /api/instances/{id}/recovery-points（RequireInstance+ResolveGameDirectory；读取实例恢复点根目录 default PlatformPaths.GetConfigDirectory()/instance-recovery/{instanceId}，RecoveryPointsRootOverrideForTest 仅测试；返回 InstanceTransaction.ListSnapshots：snapshotId/createdAt/fileCount/totalBytes/valid/error）；POST /api/instances/{id}/recovery-points/restore body {snapshotId}（校验 snapshotId 仅纯文件名且无 ..；snapshot 不存在 404 RECOVERY-NOT-FOUND；恢复点哈希校验失败 409 RECOVERY-SNAPSHOT-INVALID；InstanceTransactionException 500 RECOVERY-ROLLBACK 带 rolledBack；IO/权限 500 RECOVERY-IO；实例目录缺失 400 RECOVERY-NO-INSTANCE）；恢复先另存 pre-restore-<UTC时间> 再原子应用，成功 200 返回 restoredSnapshotId/preRestoreSnapshotId/changedPaths/added/modified/removed/unchanged。
- v2 日志页新增「实例恢复点」面板（复用 v2-update-panel/v2-support-panel，零新 CSS）：loadRecoveryPoints 随 logs tab/刷新/retry-logs 拉取；列表显示 snapshotId、文件数、总字节、完整性已校验/恢复点损坏（损坏点附错误且无恢复按钮）；仅 valid 点有「恢复到此恢复点」按钮，restoringSnapshotId 标记防重复；点击 POST restore，成功 toast 含 restored ID 与 pre-restore ID，失败 toast 本地原因，之后刷新列表。mock-server 新增 GET/POST 路由演示（1 有效 1 损坏）；新增 recovery-points.json 场景。
- 测试：新增 RecoveryPointApiTests 1 条（真实 LocalApiTestHarness + 临时实例/恢复点目录：InstanceTransaction.Apply 造 3 文件恢复点→GET 列 1 个 valid→POST restore 返回 200/pre-restore id→旧 a.txt/old-b/mods keep 恢复、new/c 删除、pre-restore 保存 new-a→GET 列 2 个→snapshotId ".." 400 RECOVERY-BAD-SNAPSHOT-ID、nope 404 RECOVERY-NOT-FOUND）；v2-support-error-card 追加 W2-3-RECOVERY-UI 静态契约（6 通过）；真实 Edge smoke recovery-points-panel 1/1 PASS（完整/损坏显示差异、仅有效点可恢复、点恢复 toast、无横向溢出），截图 evidence/smoke-recovery/01-recovery-points-dark.png。
- 限制：仍无真实更新/安装流程创建恢复点（仅 API/UI/组件）；未提供手动新建恢复点/清理按钮（PruneSnapshots 仍仅单测）；恢复点根目录只在平台配置目录；恢复 API 不检查重启对账/运行中实例互斥（运行中恢复会与游戏写文件竞争，当前无锁）；无真实 EXE 上点恢复按钮的实机；阶段6未独立 QA。
## 独立复核追加（含第六阶段恢复点 API/UI @ cd06045 / 基线 d2611bb）

- 另起干净工作树 `pg-w2-txn-qa6-20261225`（临时分支 `qa/w2-txn6-verify-20261225`，从 d2611bb 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2184 通过 / 0 失败 / 0 跳过（含 RecoveryPointApiTests 真实 LocalApi+落盘恢复）；前端 756 通过 / 0 失败；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 cd06045，此后只改文档）。日志：`D:/Projects/_worktrees/pg-w2-txn-20261225-evidence/gates-w2-txn-stage6-qa-independent.txt`。
- 发布 EXE 实机：单文件发布 + verify-ui-pages-live → UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0。
- 真实 Edge smoke（mock recovery-points）：recovery-points-panel 1/1 PASS，截图 smoke-recovery/01-recovery-points-dark.png；未在真实 EXE 上执行恢复点恢复（live 只七视图渲染），真实 API 恢复由 C# 测试覆盖；仍无真实更新流程自动创建恢复点/运行中互斥锁。
- 复核补充：首次 QA 运行因 C 盘临时目录占满写日志失败（非代码失败），清理 `%TEMP%` 下 pineglow/pg/mcmini 测试临时目录后重跑，五道门全部 PASS，日志已完整写入。
## 第七阶段追加：恢复 API 运行中实例互斥保护

- POST /api/instances/{id}/recovery-points/restore 在触碰任何文件/读取请求体前检查 RunningInstanceRegistry.IsRunning(instanceId)：实例正在运行时返回 409 RECOVERY-INSTANCE-RUNNING（msg「该实例正在运行，请先结束游戏进程再恢复恢复点。」）；恢复完成后由既有退出监听/注册表自然解除。
- RecoveryPointApiTests 增强：在有效恢复点存在且实例为 changed 状态时，先 MarkRunningForTest(instId, 当前真实存活 pid) → POST 恢复返回 409 且 a.txt 仍 new-a、new/c.txt 仍在（未触碰）→ finally MarkExited → 再次 POST 恢复成功返回 200 并恢复旧态。Dispose 兜底 MarkExited。定向 1 通过。
- 限制：只阻止正在运行（registry 自愈后已退出 pid 不拦）；不阻止并发两次恢复请求互相竞争（无进程内恢复锁/恢复中状态）；不阻止启动流程与恢复并发（仅启动后 registry running 才拦），真正事务级互斥仍待做。
## 独立复核追加（含第七阶段运行中互斥保护 @ 119154b / 基线 34974db）

- 另起干净工作树 `pg-w2-txn-qa7-20261225`（临时分支 `qa/w2-txn7-verify-20261225`，从 34974db 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2184 通过 / 0 失败 / 0 跳过；前端 756 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 119154b，此后只改文档）。日志：`D:/Projects/_worktrees/pg-w2-txn-20261225-evidence/gates-w2-txn-stage7-qa-independent.txt`。
## 第八阶段追加：同实例并发恢复互斥（409 RECOVERY-ALREADY-IN-PROGRESS）

- HandleRestoreRecoveryPointAsync 在运行中检查之后通过 ConcurrentDictionary RestoresInProgress.TryAdd 获取同实例互斥；已有恢复执行时第二个请求立即 409 RECOVERY-ALREADY-IN-PROGRESS（文案「该实例已有恢复操作正在进行，请等待完成后再试。」），不触碰文件；finally 必定移除，成功/校验失败/IO/回滚后都释放。BeforeRestoreExecuteForTest 仅测试钩子（在持有互斥后调用）。
- RecoveryPointApiTests 新增并发用例：真实 LocalApi + Task 并发请求，第一恢复持钩子阻塞时第二恢复 409 并含错误码，释放后第一恢复 200 并从 new-a 恢复为 old-a；钩子/屏障在 finally 清理。定向 RecoveryPointApiTests 2 通过。
- 限制：互斥为单进程内存态，不跨启动器进程；不阻止「启动预检尚未 MarkRunning」与恢复并发；重启后无持久恢复中标记；无 UI 对 RECOVERY-ALREADY-IN-PROGRESS 的专门提示（通用恢复失败 toast）。
## 独立复核追加（含第八阶段并发恢复互斥 @ 32821f9 / 基线 f931d3a）
- 另起干净工作树 `pg-w2-txn-qa8-20261225`（临时分支 `qa/w2-txn8-verify-20261225`，从 f931d3a 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2185 通过 / 0 失败 / 0 跳过；前端 756 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 32821f9）。日志：`D:/Projects/_worktrees/pg-w2-txn-20261225-evidence/gates-w2-txn-stage8-qa-independent.txt`。
## 第九阶段追加：启动流程与恢复互斥

- LocalApiService 公开 internal IsRecoveryInProgress(instanceId)；LocalApiService.Instances.Launch.cs 在 TryBeginLaunch 之前检查：若该实例有恢复在执行，立即抛 InvalidOperationException「该实例正在恢复恢复点，请等待恢复完成后再启动。」（400 error，不创建启动预约）；该文件仍为 600 行上限内。恢复结束 finally 释放后，启动恢复正常。
- RecoveryPointApiTests 并发用例增强：第一恢复持钩子时，同时 POST /api/instances/{id}/launch 返回 400 且解码 error 含「正在恢复恢复点」；释放后第一恢复 200 成功。LocalApiServiceSplitTests + RecoveryPointApiTests 定向 6 通过。
- 限制：启动方只在预约前检查一次，恢复在启动通过检查、TryBeginLaunch 成功后启动 IsRunning 检查仍会拦住（RECOVERY-INSTANCE-RUNNING）；反向极小窗口（启动检查通过后、预约前恢复 TryAdd）仍未由同一原子临界区覆盖；互斥仍单进程内存态。
## 独立复核追加（含第九阶段启动-恢复互斥 @ d18da6c / 基线 b4d7b37）
- 另起干净工作树 `pg-w2-txn-qa9-20261225`（临时分支 `qa/w2-txn9-verify-20261225`，从 b4d7b37 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2185 通过 / 0 失败 / 0 跳过；前端 756 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 d18da6c）。日志：`D:/Projects/_worktrees/pg-w2-txn-20261225-evidence/gates-w2-txn-stage9-qa-independent.txt`。
## 第十阶段追加：恢复点列表暴露异常退出残留（.pg-new / 未完成 .staging）并提示恢复

- GET /api/instances/{id}/recovery-points 响应新增 leftovers { tempFiles, stagingDirectories, recoverySuggested } —— 调用 InstanceTransaction.ScanLeftovers(gameDir, root)（只读，不删除/不改名）；有残留时 recoverySuggested=true。
- v2「实例恢复点」面板：STATE.recoveryLeftovers；当 tempFiles/stagingDirectories 非空时显示 role=alert 的 data-recovery-leftovers 警告（检测到上次异常退出的残留 N 个/未完成暂存 M 个，列出前 4 个名称，建议先恢复到完整性已校验的恢复点再启动/更新）；即使没有恢复点也显示告警面板（data-recovery-count=0、chip 有异常残留）。
- RecoveryPointApiTests 增强：Apply 后放 a.txt.pg-new 与 crash.staging → GET leftovers.recoverySuggested=true、tempFiles 含 a.txt.pg-new、stagingDirectories 含 crash.staging；定向 RecoveryPointApiTests 2 通过；v2-support-error-card 追加 W2-3-RECOVERY-LEFTOVERS 静态契约（7 通过）；真实 Edge recovery-points smoke 1/1 PASS（新增 leftovers 文本断言、截图更新）。
- 仍只是提示，不自动清理/自动恢复；.pg-new 在恢复 Apply 时可能因不在目标快照中作为 removed 删除，无用户数据保护判断（仅启动器临时命名）；不识别非标准命名的崩溃残留。
## 独立复核追加（含第十阶段异常残留告警 @ 9c92d9d / 基线 93dd12a）
- 另起干净工作树 `pg-w2-txn-qa10-20261225`（临时分支 `qa/w2-txn10-verify-20261225`，从 93dd12a 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2185 通过 / 0 失败 / 0 跳过；前端 757 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 9c92d9d）。日志：`D:/Projects/_worktrees/pg-w2-txn-20261225-evidence/gates-w2-txn-stage10-qa-independent.txt`。
- 发布 EXE 实机：单文件发布 + verify-ui-pages-live → UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0。
## 第十一阶段追加：手动新建恢复点 API + 日志页按钮（只快照不改实例）

- InstanceTransaction 新增 public static CreateSnapshot(instanceRoot,snapshotRoot,snapshotId)：读取当前实例全部文件为 desired（与现状相同），复用 Apply 的完整拷贝/manifest/原子改名/路径校验；plan 无需写→只创建恢复点，不修改任何实例文件。
- 新增 partial LocalApiService.RecoveryPoints.Create.cs：POST /api/instances/{id}/recovery-points → 校验实例/目录存在→运行中 409 RECOVERY-INSTANCE-RUNNING→RestoresInProgress 互斥 409 RECOVERY-ALREADY-IN-PROGRESS→snapshotId manual-yyyyMMdd-HHmmssfff（冲突加 -n）→Task.Run CreateSnapshot→200 {ok,snapshotId,fileCount=result.Unchanged,message}；异常 500 RECOVERY-CREATE-FAILED；finally 释放互斥。Routing.cs 注册 POST Exact 4 recovery-points。
- v2：STATE.creatingRecoveryPoint；renderRecoveryPointsPanel head 始终带 data-recovery-create 按钮「新建恢复点」（创建中/恢复中 disabled）；无恢复点时也渲染面板（「暂无恢复点」+说明）便于首次创建；createRecoveryPoint() POST → toast 服务端 message（已新建恢复点：…）→ finally loadRecoveryPoints；点击处理接入。
- Mock-server：mockRecoveryCreated 状态+reset；POST recovery-points 置 true 返回 manual-20261225-120000000；GET points concat 手动恢复点；recovery-points.json 场景追加按钮可见/点击/toast/新点出现 valid=true/截图 02-recovery-created-dark.png；真实 Edge smoke 1/1 PASS。
- 测试：RecoveryPointApiTests 新增 CreateRecoveryPoint_PostSnapshotsCurrentFilesWithoutModifyingInstance_AndRefusesWhileRunning（真实 LocalApiHarness：POST 200 manual-/fileCount3→GET 含该点 valid/fileCount3→a.txt/b.txt/mods/keep.jar 字节不变；MarkRunningForTest 后 POST 409 RECOVERY-INSTANCE-RUNNING）→定向 3 通过；W2-3-RECOVERY-CREATE-UI 静态契约（v2-support-error-card 追加，测试总数 12）。
- 全量门禁见 gates-w2-txn-stage11-baseline.txt。
- 限制：手动创建恢复点在实例运行中/正在恢复时被拒，无进度条/取消；快照读取全部文件到内存（大实例占用高，与 Apply 相同）；不自动清理旧恢复点；真实更新/安装流程仍未自动调用 CreateSnapshot/Apply；真实 EXE 未实机点击新建；阶段11未独立 QA。
## 独立复核追加（含第十一阶段手动新建恢复点 @ cc49a2e / 基线 6e7506f）
- 另起干净工作树 `pg-w2-txn-qa11-20261225`（临时分支 `qa/w2-txn-11-verify-20261225`，从 6e7506f 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2186 通过 / 0 失败 / 0 跳过；前端 758 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 cc49a2e）。日志：`D:/Projects/_worktrees/pg-w2-txn-20261225-evidence/gates-w2-txn-stage11-qa-independent.txt`。
- 发布 EXE：单文件发布 + verify-ui-pages-live → UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 empty=0 errorStates=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0。
- 真实 Edge smoke（mock）：recovery-points-panel-dark 1/1 PASS（含新建恢复点按钮/点击/toast/新点出现 valid=true/截图 smoke-recovery/02-recovery-created-dark.png）；真实落盘与运行中拒绝由 C# 测试覆盖；真实 EXE 未实机点击新建。
## 第十二阶段追加：往已有实例安装版本前自动创建恢复点

- LocalApiService 新增 TryCreateAutoRecoveryPoint(instanceId, gameDir, reason)（在 RecoveryPoints.Create.cs）：非致命自动恢复点——实例目录不存在/实例运行中/已有恢复在执行 → 跳过；预估 files/size 超上限（AutoRecoveryPointMaxBytes 默认 512MB、AutoRecoveryPointMaxFiles 默认 20000，internal 可测）→ 记日志跳过；否则 manual 同款 CreateSnapshot 生成 `auto-yyyyMMdd-HHmmssfff`（冲突加 -n）并记日志；异常（IO/权限/InvalidOperation/InstanceTransactionException/Argument）只 Warn 返回 null，不改安装结果。
- LocalApiService.Downloads.cs：版本下载任务在 `InstallVersionAsync` 之前，若 `entry.InstanceId` 非空（=往已有实例安装，会改实例目录）调用 TryCreateAutoRecoveryPoint；结果写入新字段 DownloadTaskEntry.RecoveryPointId 并在 GET /api/downloads/tasks 投影为 recoveryPointId（空字符串表示未创建/不适用）。
- 测试 RecoveryPointApiTests 新增 AutoRecoveryPoint_CreatesSnapshotBeforeMutation_AndSkipsWhenOverCaps：自动点 id 以 auto- 开头、ListSnapshots 中 valid 且 fileCount=3、安装前实例 a.txt 未变；AutoRecoveryPointMaxBytes=1 → 返回 null（超限跳过）；MarkRunningForTest → null；不存在目录 → null；finally 恢复上限。定向 4 通过。
- 全量门禁见 gates-w2-txn-stage12-baseline.txt。
- 限制：自动点只接在「版本下载安装进已有实例」这一条路径；内容安装（mod/整合包）、加载器安装、真实更新包替换仍不自动快照；超限直接跳过不留提示给用户（仅日志）；未接 UI（下载任务只透出 recoveryPointId，界面未展示/未提供一键回滚）；真实大实例未实测；阶段12未独立 QA。
## 独立复核追加（含第十二阶段自动恢复点 @ 3508d46 / 基线 a7914a5）
- 另起干净工作树 `pg-w2-txn-qa12-20261225`（临时分支 `qa/w2-txn-12-verify-20261225`，从 a7914a5 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2187 通过 / 0 失败 / 0 跳过；前端 758 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 3508d46）。日志：`D:/Projects/_worktrees/pg-w2-txn-20261225-evidence/gates-w2-txn-stage12-qa-independent.txt`。
- 本轮未改 UI/CSS，未重新发布 EXE；真实大实例安装与真实更新包替换未实机验证。
## 第十三阶段追加：自动恢复点扩展到内容（Mod/资源包/光影）安装 + 接线源码契约测试

- ContentTaskEntry 新增 RecoveryPointId 字段（LocalApiDomains）；GET /api/content/tasks 投影 recoveryPointId。
- LocalApiService.Content.cs：InstallModContentAsync 在构造 ModContentService/InstallWithDependenciesAsync 之前、InstallResourceContentAsync 在构造 ResourceContentService 之前，各调用一次 TryCreateAutoRecoveryPoint(entry.InstanceId, gameDir, "内容安装前自动恢复点" / "资源安装前自动恢复点")，失败仅日志，不阻断安装。
- 新增 RecoveryAutoSnapshotWiringTests（2 条源码契约，防后续改动删接线）：
  ① 版本安装路径 snapshot 调用早于 InstallVersionAsync、entry.RecoveryPointId 赋值存在；内容路径恰好两处 TryCreateAutoRecoveryPoint 且分别早于 InstallWithDependenciesAsync / GetVersionsAsync；两类任务 DTO 各有 RecoveryPointId 且下载/内容列表都投影 recoveryPointId；
  ② 自动恢复点助手仍是非致命+带守卫（internal 方法、体积/文件数上限常量、运行中与恢复中提前 return null、CreateSnapshot 调用、失败仅 Warn），并校验默认上限 512MB/20000。
- 测试：与 RecoveryPointApiTests 合并定向 6 通过。
- 全量门禁见 gates-w2-txn-stage13-baseline.txt。
- 限制：加载器安装（LoaderInstallHelper.EnsureVanillaInstalledAsync / LoaderInstallHelper 无 instanceId 上下文）与真实更新包替换仍未自动快照；界面仍未展示 recoveryPointId/一键回滚；超限仍只记日志；真实大实例/真实内容安装未实机；阶段13未独立 QA。
## 独立复核追加（含第十三阶段内容安装自动恢复点 @ 576bdd8 / 基线 53f837a）
- 另起干净工作树 `pg-w2-txn-qa13-20261225`（临时分支 `qa/w2-txn-13-verify-20261225`，从 53f837a 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2189 通过 / 0 失败 / 0 跳过；前端 758 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 576bdd8）。日志：`D:/Projects/_worktrees/pg-w2-txn-20261225-evidence/gates-w2-txn-stage13-qa-independent.txt`。
- 本轮未改 UI/CSS，未重新发布 EXE；真实内容安装与真实更新包替换未实机。
