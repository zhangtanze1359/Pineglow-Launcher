# Codex 交接 · 技能安装与性能分析 · 2026-11-25

完成判据为安装并校验上游发布的技能，通过合适的技能完成当前项目的只读性能分析，交付可执行方案与可重放证据。分析基线的现场命令原始输出见 [初始现场](../evidence/2026-11-25-performance-plan/source-status-before.txt)。

```text
pwd
D:\Projects\松光启动器
git rev-parse --show-toplevel
D:/Projects/松光启动器
git rev-parse HEAD
49b371bb39806fdc6796abc42784e09ba2af8dce
```

| 工作 | 环境与命令 | 预期及实际 |
| --- | --- | --- |
| 安装和回读 | Windows PowerShell，从项目根调用 `install-skill-from-github.py --repo mattpocock/skills --ref d65391149dbb5fe76478e76fa8d5122b2aa5a70e --dest <用户级 skills> --method download --path <正式清单目录>` | 安装器退出 0。按固定清单核对 27 个技能名称和 79 个文件 Git blob 哈希。上游清单外 12 个实验或杂项技能目录未纳入。见 [安装清单](../evidence/2026-11-25-performance-plan/skill-installation.json) |
| MR21 | `D:/Projects/_worktrees/pineglow-perf-plan-20261125`，2026-11-25 15:34:49–15:35:14 UTC+08，`& .\scripts\measure-mr21.ps1 -OutDir <本轮证据/mr21> -Runs 3 -Iterations 20` | 每次 5 通过、0 失败、0 跳过。实际采到 6 指标，每个 60 个样本，复算匹配。退出 0。初次日志包装中的 PowerShell 参数错误发生在脚本启动前，重试已纠正。见 [成功日志](../evidence/2026-11-25-performance-plan/mr21-run-retry.log) 与 [初次日志](../evidence/2026-11-25-performance-plan/mr21-run.log) |
| Java 取样 | 同一隔离工作树，`dotnet test ... -c Release --no-build --no-restore --filter FullyQualifiedName~JavaDiscoveryTimingTests` | 3 次观察均退出 0，每次 1 通过、0 失败、0 跳过。TRX 计数一致。见 [运行记录](../evidence/2026-11-25-performance-plan/java-observation-1.log) 与 [TRX](../evidence/2026-11-25-performance-plan/java-observation-1.trx) |
| UI 探针 | 同一隔离工作树，`node <证据目录>/inspect-ui.cjs` | 整文件读取在两次有效探针中均得到退出码 2。两个夹具分别为 18 MiB 发送、25 MiB 模拟早期拒绝，均观察到 begin 前整文件读取。首个探针退出 1 由缺少 `SG` 夹具对象引起。见 [有效运行](../evidence/2026-11-25-performance-plan/ui-probe-2.txt) 与 [复跑](../evidence/2026-11-25-performance-plan/ui-probe-3.txt) |

技能以 Codex 用户目录的固定快照部署。本次从磁盘读取 `diagnosing-bugs` 并应用。新会话自动发现仍待 Codex 在下一会话加载确认。本轮诊断所需上下文来自现有项目文档。上游可选 `setup-matt-pocock-skills` 仓库初始化会涉及工单、标签和约定文件，因此未运行其写入流程。

本轮新建分析文档、执行提示词、交接及证据。主工作区跟踪文件和 28 条既有未跟踪记录经核对保留。临时隔离工作树在确认状态干净后移除，证据保留在主工作区文档目录。见 [完工现场](../evidence/2026-11-25-performance-plan/source-status-after.txt) 和 [性能优化方案](../性能优化方案-2026-11-25.md)。测试结果仅涵盖本次过滤器、探针与固定环境。正式候选性能验收和真实桌面场景尚待实施与独立复验。未取得实施、提交或发布批准。

`FormalPhaseApproval=NOT_GRANTED`

RESULT: PASS
