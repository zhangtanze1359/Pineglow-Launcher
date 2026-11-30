## Intent
在松光启动器当前 main 基线上交付 OPEN-05 的最小修复，并只读取证厘清 OPEN-02 的分支差异。你是现有 Orca developer Worker，交付补丁和可复验证据。

## Decisions
源目录 D:/Projects/松光启动器，基线 291c819c4dfed7ff2a785166bd4d0fe954ccb7ce，Lead 取证时产品工作区干净，本地跟踪 refs 显示 main 相对 origin/main ahead 129 / behind 7。最近四道门记录绑定 dcdf056：C# 1453、skip 0，前端 508、CSS 49、资源闭包通过。当前 LocalApiService.Configuration.cs 的 LoadConfig 只有空白值回退，无 MirrorHelper.Normalize；当前树缺 DownloadSourceMigrationTests 和 docs/evidence/2026-11-17-backport-r1/05-mutation.txt。对照分支 backport/v1.0.4-to-main-20261117（ce568c0）仅作只读证据。OPEN-03 涉及发布线决策，OPEN-04 尚缺可信复现，均不改。

## Boundaries
你的会话起点是主目录且不拥有 worktree。开工先读 AGENTS.md 和 docs/open-items.md，记录 pwd、git rev-parse --show-toplevel、git rev-parse HEAD 的原始输出及 status/diff。用项目规定的 D:/Projects/_worktrees/ 下新建你独占的隔离 worktree，锚定上述 SHA，不从主目录复制未跟踪文件，不复用别人的 checkout。只允许改该树的 scripts/audit-evidence-tree.ps1、scripts/audit-plan-ledger.ps1，新增 docs/evidence/2026-11-19-open05-worker/ 和 docs/handoff/HANDOFF-2026-11-19-open05-worker.md。主目录、其他 worktree、产品代码、历史证据与 docs/open-items.md 均只读。禁止提交、合并、推送、打 tag、发版、修改 CI、关闭安全机制、篡改证据以换 exit 0。若无法正常运行取得证据，记录实际限制并完成独立项。

## Task
1. 先记录两个脚本在当前基线的默认路径行为，再将默认收敛到 -RepoRoot 下 docs/market-execution。保留显式有效 -EvidenceRoot 优先级，显式无效路径应清楚失败且不得静默回退；保留现有台账、manifest 和哈希审计规则。主树确有 docs/market-execution，旧 ed41 目录不存在。audit-evidence-tree 有现成回退，分别证明旧默认行为，勿把发现的历史内容问题误当成路径回归。
2. 使用脚本语法检查和隔离小夹具覆盖两个脚本的省略 EvidenceRoot、显式有效路径、显式无效路径，以及能证明原有校验仍触发的坏台账或坏 manifest。再尝试对仓库真实证据树执行，记录实际选中根与退出码；若缺运行权限或真实历史数据报错，原样交付，不改历史证据。Lead 曾以当前 PowerShell 默认策略直接运行 ledger，被脚本加载策略拦住，该次不是产品 RED。测试范围仅限本次 PowerShell 脚本，无需为只读项运行 .NET 或全量产品门槛。
3. 只读比较 main 与回灌分支上的生产迁移、配套测试与变异证据，为 OPEN-02 写当前是否缺生产行为、可按什么边界另开任务的结论。不给本轮引入迁移代码或测试。
4. 给出补丁（可按上述两脚本生成 git diff 文件）以及工作树路径与基线。交接写每条命令、cwd、时间/时区、预期/实际、退出码和执行用例数，原始日志放证据目录。门槛、测试、smoke、Git 检查逐条一行“命令｜PASS/FAIL｜日志绝对路径”，失败加单条关键错误。交接最后一行为 RESULT: PASS|FAIL|BLOCKED，设 FormalPhaseApproval=NOT_GRANTED。自检通过后交给 Lead 独立验收。用 Orca 回传，保留现有工作树及证据供检查。

此任务使用有真实系统访问权限的执行工具。执行前核对路径、授权范围与停止条件，发现输入或权限边界冲突就停在受影响步骤并回报。

🎯 Target: Orca developer Worker，💡 将可立即修复的路径问题和需要取证的分支差异写入同一份有明确边界的任务。
