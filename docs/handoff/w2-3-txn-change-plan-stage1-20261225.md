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
