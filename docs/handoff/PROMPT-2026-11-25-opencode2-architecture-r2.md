# OpenCode 2 返工简报 · 存档恢复副本保护

继续原 Orca 任务 `task_55bb6ce3405c`。ExecutionRoot `D:/Projects/_worktrees/松光启动器/pg-oc2`；基线 `49b371bb39806fdc6796abc42784e09ba2af8dce`。保留现有两文件改动。写入范围仍只含 `dev/PineglowLauncher/Pineglow.Launcher.Services/SaveRecoveryService.cs`、`dev/PineglowLauncher.Tests/SaveRecoveryServiceTests.cs`，另将本轮新证据写进执行树 `docs/evidence/2026-11-25-architecture-oc2-r2/`，回执 `docs/handoff/HANDOFF-2026-11-25-opencode2-architecture-r2.md`。原回执和日志只读。禁止动主工作区、历史证据、真实用户存档、门槛与清单，禁止提交、合并或发布。

独立验收确认原专项 37/0/0，但搬迁探针 0/1/0，退出 1。旧失败记录两条绝对路径相等，目录整体搬到新恢复根后，当前目录仍有哈希验证过的原副本。候选永久清理返回成功，副本消失且记录变 `purged`。读 `D:/Projects/松光启动器/docs/evidence/2026-11-25-architecture-independent/IndependentRelocatedSaveRecoveryProbe.cs` 与同目录 `relocation-probe.log`。

把搬迁场景带入原测试文件，先在当前实现跑出业务 RED。之后将受保护身份和恢复放行校验分别建模。永久清理对受保护记录即使路径过期也必须拒绝，保留当前副本及 failed 记录。恢复仍要证明路径归属和非空清单哈希，保留旧记录和正常恢复、清理、幂等语义。尽量复用已有完整性检查，避免同一路径重复算哈希。测试覆盖搬迁、既有健康及异常副本、普通失败与常规记录。全程使用测试自建临时目录。

验证用原简报的专项、`node scripts/gates.cjs` 与 `git diff --check`。交付带实际退出码/数量的 RED、GREEN 和门槛原始证据，UTF-8 scoped patch（可用 `git diff --output=<绝对证据路径> -- <两个文件>`）与 SHA256，回执写实际执行者 OpenCode 2。保留候选工作树并通过 Orca `worker_done` 回报。 `FormalPhaseApproval=NOT_GRANTED`。
