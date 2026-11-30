# 存档恢复模块独立验收回执

- 输入基线 `49b371bb39806fdc6796abc42784e09ba2af8dce`；执行者 OpenCode 2，候选派工 `ctx_21644e5ea118`；候选目录 `D:/Projects/_worktrees/松光启动器/pg-oc2`。
- Codex 独立复验目录 `D:/Projects/_worktrees/松光启动器/pg-archv`。取证时间、命令、预期、输出、退出码及输入哈希在 `docs/evidence/2026-11-25-architecture-independent/`。
- 已复现基线专项 RED：32 通过、5 失败、0 跳过、退出 1。候选清理增量产物后 GREEN：37 通过、0 失败、0 跳过、退出 0。首次 GREEN 使用缓存的基线二进制，已用 clean 后结果替换判定，旧日志保留。原补丁为 UTF-16LE，直接应用失败，使用两个范围内源文件的等哈希副本复验。
- 账面四门结果来自执行者。本轮独立探针 0 通过、1 失败、0 跳过、退出 1。搬迁后的已验证受保护副本仍会被清理，记录变成 `purged`。原始结果 `relocation-probe.trx` 与 `relocation-probe.log`。
- 返工计划 `docs/架构改进返工方案-2026-11-25.md`，执行简报 `docs/handoff/PROMPT-2026-11-25-opencode2-architecture-r2.md`。
- `FormalPhaseApproval=NOT_GRANTED`。

RESULT: FAIL
