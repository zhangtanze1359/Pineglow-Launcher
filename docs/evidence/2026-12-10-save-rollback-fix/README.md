# 存档恢复：同卷「移动后校验不一致 + 回滚失败」受控故障证据

- 日期：2026-12-10（UTC+08）
- 对象：`SaveRecoveryService.cs`「快路径改名后校验 / 回滚失败」分支（架构改进计划 2026-11-25「待验证」项）
- 工作树：`D:/Projects/_worktrees/pg-save-rollback-20261210`（detached HEAD `0fab349` + 本轮两个文件改动）
- 结论：该分支原本会**删掉唯一一份数据**并报出误导文案；已修复并补上可复跑的负对照。

## 1. 问题（修复前）

`MoveDirectory` 走同卷快路径 `Directory.Move` 成功后校验副本；若校验不一致，会尝试把副本搬回原位置。搬回失败时抛普通 `IOException`，外层 `DeleteAsync` 按「源完好」路径处理，执行 `TryDeleteDirectory(dataDir)`：

- 源位置已被移走（空）；
- 恢复区副本校验不一致；
- 外层仍把 `data/` 整个删掉 → **唯一剩下的数据被清除**；
- 用户看到的错误却是「原存档已保留在原处」。

## 2. 修复

- 新增 `RecoveryCopyUnverifiedException`：表示「源位置已空、副本是唯一数据、回滚失败」。
- `DeleteAsync` 增加专用 catch：不清副本，把记录落成受保护 `failed`（`OriginalPath = StoredPath`），报错改为「副本已保留在恢复区（请人工核对）」。
- 新增测试注入点 `AfterMoveBeforeVerifyForTest`：在改名成功、校验之前破坏副本，并可占住原路径让回滚必然失败。
- 受保护记录随后：`PurgeAsync` 拒绝清理；`RestoreAsync` 因指纹不符拒绝恢复，但都不删数据。

## 3. 负对照（旧行为 + 仅注入点，证明测试有判别力）

```powershell
# 在工作树里把 SaveRecoveryService.cs 还原为旧实现，仅补注入点
dotnet test dev/PineglowLauncher.Tests/Pineglow.Launcher.Tests.csproj -c Release `
  --filter "FullyQualifiedName~DeleteAsync_WhenPostMoveVerificationFailsAndRollbackAlsoFails"
```

结果：`失败: 1 / 总计: 1`，断言失败原文：

```text
Assert.Contains() Failure: Sub-string not found
String:    "存档删除失败，原存档已保留在原处：移动到恢复区后内容校验不一致（期望 103958"…
Not found: "副本已保留在恢复区"
```

即旧实现确实走了「清副本 + 误导文案」的路径。

## 4. 正例（修复后）

```powershell
dotnet test dev/PineglowLauncher.Tests/Pineglow.Launcher.Tests.csproj -c Release `
  --filter "FullyQualifiedName~SaveRecovery"
```

结果：`已通过! - 失败: 0，通过: 37，已跳过: 0，总计: 37`。

新增测试：`SaveRecoveryServiceTests.DeleteAsync_WhenPostMoveVerificationFailsAndRollbackAlsoFails_KeepsTheOnlyCopy`，断言：

1. 报错含「副本已保留在恢复区」；
2. 操作目录下 `data/<存档名>` 仍存在；
3. 记录 `Status=failed` 且 `OriginalPath == StoredPath`；
4. `PurgeAsync` 以「最后一份完整副本」拒绝，拒绝后副本仍在；
5. `RestoreAsync` 以指纹不符「拒绝恢复」，拒绝后副本仍在。

## 5. 回归门槛（`node scripts/gates.cjs`，隔离工作树）

`D:/Projects/_worktrees/pg-save-rollback-20261210`（基于 `0fab349`，含本轮改动），exit 0：

```text
✔ csharp      PASS     (91.6s)   已通过! - 失败: 0，通过: 1573，总计: 1573
✔ inventory   PASS     (58.3s)   pass 545 / fail 0
✔ css-tokens  PASS     (0.1s)    133 个 token，无字面色值 / 未定义引用 / 死回退
✔ closure     PASS     (0.1s)
```

1573 = 基线 1572 + 本轮新增 1 条。脚本同时提示 `docs/baseline.md` 记录的是 `6610316`（当前分支 `0fab349`），属预期的基线过期，不影响本节数字——本条数字来自本轮四门原始输出。
