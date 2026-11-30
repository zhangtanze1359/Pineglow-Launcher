## Intent
为松光启动器下一版 v1.0.5 交付可审查的候选基线、逐项改动建议与验收方案。当前轮次执行只读取证和文档整理，完成后用 Orca 回报。

## Decisions
用户已确认下一版本是 v1.0.5，具体纳入范围未确定。v1.1.0 四项功能在本地 main 上，作为另一个规划跟踪。v1.0.4 当前已正式发布，本地 tag 解引用 f02184df346f34b757e9a7b7a6197f5cb06111d6。main 为 291c819c4dfed7ff2a785166bd4d0fe954ccb7ce。回灌分支 backport/v1.0.4-to-main-20261117 为 ce568c0eec9f65b25efb0b7cf59f241c6e4a95fa，仅用作差异对照。优先比较从 v1.0.4 小步推进与使用 main 的实际差异，据证据推荐，不预先裁定。OPEN-05 第二版补丁已有独立验收，保留在原 Worker worktree，仅判断它对 v1.0.5 是必需、可选还是交付工具链另行合入。OPEN-02 记录的迁移测试缺口绑定回灌分支，先检查 v1.0.4 源码和测试的实际情况。

## Boundaries
只读 D:/Projects/松光启动器、历史 worktree、OPEN-05 原工作树和 Git 引用。开工先读 AGENTS.md 和 docs/open-items.md，原样记录 pwd、git rev-parse --show-toplevel、git rev-parse HEAD、status 及相关 diff。只允许在 D:/Projects/_worktrees/ 下新建一棵自己独占的取证工作树，锚定 v1.0.4；仅在这棵树新增 docs/evidence/2026-11-19-v105-candidate-worker/、docs/handoff/HANDOFF-2026-11-19-v105-candidate-worker.md。主目录和其他工作树只读。不得应用补丁、改产品、改测试或 CI，亦不得提交、合并、推送、打 tag、发 Release、改历史证据或触发远端工作流。读不到的证据标为待核实。计划与取证不授权发版；FormalPhaseApproval=NOT_GRANTED。

## Task
1. 固化 v1.0.4、main 与回灌分支的 SHA 及祖先关系，按版本元数据、下载源迁移、登录提示、更新链路、Java 与 UI 功能核对实际差异。对照主目录 docs/项目规划进度核查-2026-11-19.md、docs/evidence/2026-11-16-v104-release/验收.md 和 OPEN-05 独立记录。未跟踪文档在主目录，按绝对路径只读。
2. 提交 v1.0.5 候选清单，逐项写用户影响、当前发布线是否已有、是否推荐纳入、来源提交或文件、依赖与验收标准。区分已发布修复、建议纳入的回归或交付缺口、范围待定项和后续功能。更新替换的历史记录只到检查更新与清单校验，实际替换重启应列为候选验收项。OPEN-04 在没有可靠复现时仅列取证。Gitee 依历史证据写待复核，独立于 GitHub 发行结论。
3. 写出可执行的发版前验收清单，覆盖同一候选上的四道门、版本/清单/附件、自 v1.0.4 真实替换重启、Windows x64 单文件冷启动和决定性用户流程。命令、输入 SHA、预期退出码和应留日志逐项列出，候选尚未生成时不要跑全量。把需要用户决定的功能纳入、镜像预期和批准点列成简短选项。
4. 原始输出存证据目录。执行过的 Git/门槛/测试/smoke 每条一行“命令 | PASS/FAIL | 日志绝对路径”，失败附一行关键错误。报告写时间/时区、cwd、预期/实际、退出码、测试数或未运行理由、输入版本。交接最后一行 RESULT: PASS|FAIL|BLOCKED。回报方案、证据目录及建议选择。
