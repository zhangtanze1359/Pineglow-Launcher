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
