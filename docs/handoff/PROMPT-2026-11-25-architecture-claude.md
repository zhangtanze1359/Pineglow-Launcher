# Claude 执行简报｜存档恢复模块

任务：只实现首批存档恢复。入口行为变化为跨卷删源失败后仍保留的完整副本，可以从现有恢复入口取回，永久清理会拒绝处理受保护副本。

## 0. 环境及路径

- SourceRoot = `D:/Projects/松光启动器`。基线 `49b371bb39806fdc6796abc42784e09ba2af8dce`。ExecutionRoot 必须由 Orca 创建并位于 `D:/Projects/_worktrees/`，使用派发工作树。进入后原样记录 `pwd`、`git rev-parse --show-toplevel`、`git rev-parse HEAD`、`git status --short --untracked-files=all`。检查产品范围 diff、读取 AGENTS.md 与 docs/open-items.md。
- 允许写入的产品文件只有 `dev/PineglowLauncher/Pineglow.Launcher.Services/SaveRecoveryService.cs`。允许的测试文件只有 `dev/PineglowLauncher.Tests/SaveRecoveryServiceTests.cs`。证据写到自己的 `docs/evidence/2026-11-25-architecture-claude/`，回执写到自己的 `docs/handoff/HANDOFF-2026-11-25-claude-architecture.md`。构建产物及仅供本轮验证的临时存档可按仓库规则使用。
- 只读其余仓库内容，包括 `LocalApiService.Saves.cs`、`ui/`、`scripts/` 和项目历史。禁止修改 SourceRoot、真实用户目录、历史证据、其他工作树、门槛和清单。禁止提交、合并、推送、打 tag、发布或线上修改。普通失败按仓库规则做有限重试，发现路径需要扩大时报告具体阻塞。

## 1. 源码依据和目标

`SaveRecoveryService.cs:181–190` 将删源中途失败写成 `failed`，留存已校验副本，并记录 `OriginalPath = StoredPath`。 `:362–435` 恢复拒绝 `failed`，`:445–471` 清理允许 `failed`。让现有存档恢复模块集中解释失败阶段与副本处置。具体私有实现由你按仓库风格决定。复用现有业务入口、文件夹具、故障注入、路径约束和清单验证。保留已有 `failed` JSON 状态及常规记录行为，兼容上一版已有标记。让可疑、空清单或无法验证的受保护记录保留现场并给出明确错误。不能凭错误消息文字判断副本归属。

保持现有路由和 JSON 字段；沿用同名冲突生成独立恢复目录的方式。保证整条操作只使用测试临时目录。当前范围只覆盖已经留存的跨卷失败副本。报告同卷回滚、恢复写记录失败或并发方面的其他事实，避免在本任务扩大重构。

## 2. 可执行完成标准

1. 新增回归，先对原实现跑 RED，记录具体断言。已有 S1、恢复冲突与幂等断言全部保留。故障注入在可控临时数据上开展，覆盖删除已走到可能损坏源的阶段。
2. 受保护的历史失败记录在存在完整副本时可经 `RestoreAsync` 恢复。存在同名源残留时恢复到独立路径，原残留仍在；以真实文件清单哈希核对目标。恢复后再次调用得到同一结果。
3. `PurgeAsync` 拒绝清理受保护记录，即使副本后来缺失或完整性不能确认也不把该记录转为已清理。清理拒绝后副本仍存在且哈希一致。哈希异常的恢复必须拒绝，保留现场。常规可恢复记录清理与普通失败的规则维持原口径，不用一刀切放开所有 `failed` 记录。
4. 跑专项 `dotnet test dev/PineglowLauncher.Tests -c Release --filter FullyQualifiedName~SaveRecoveryServiceTests`（需要 Windows PATH 时按 AGENTS.md 前置系统目录），再 `node scripts/gates.cjs`、`git diff --check`。跑产品测试只在隔离工作树。四道门分别报告实际数量和退出码，执行现有前端清单双向核对。不得手改 baseline 或放宽旧断言。
5. 保存 scoped diff 或 patch、原始日志/TRX 及回执。每个命令注明 cwd、UTC+08 时间、预期与实际、退出码、通过/失败/跳过数、输入 SHA 和证据路径。回执最后一行 `RESULT: PASS|FAIL|BLOCKED` 只描述执行结果，正文写 `FormalPhaseApproval=NOT_GRANTED`。按 Orca 起始消息提交 `worker_done`，附回执和候选路径，保留工作树等独立复验。
