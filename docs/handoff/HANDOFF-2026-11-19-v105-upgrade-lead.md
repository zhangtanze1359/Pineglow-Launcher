# v1.0.5 在线升级第二版独立验收 · 2026-11-19

实施执行渠道为 Orca Worker developer。取证目录与补丁位于 D:/Projects/_worktrees/pineglow-v105-upgrade-20261119/docs/evidence/2026-11-19-v105-online-upgrade-worker/r2/。复验在 D:/Projects/_worktrees/pineglow-v105-upgrade-lead-20261119，独立检出 f02184df346f34b757e9a7b7a6197f5cb06111d6 后应用 r2，复验结束已移除。

- git apply --check | PASS | D:/Projects/松光启动器/docs/evidence/2026-11-19-v105-upgrade-lead/apply-check.log
- dotnet test 更新并发与替换 | PASS | D:/Projects/松光启动器/docs/evidence/2026-11-19-v105-upgrade-lead/focused-readable.txt（17 通过，0 失败，0 跳过）
- node --test 更新界面 | PASS | D:/Projects/松光启动器/docs/evidence/2026-11-19-v105-upgrade-lead/frontend-readable.txt（18 通过，0 失败，0 跳过）

原始测试输出、命令、cwd、UTC+08:00 时间与退出码见同目录 focused.log 和 frontend.log。PowerShell 5.1 合并输出混用编码，可读副本保留对应原始日志。未独立重跑全量和真机 UI。

Worker 的官方 v1.0.4 真实 UI 取证已核对。下载并触发了自身替换流程，但默认长文件名的进程名比对未正确等待退出，实际为 replace_failed。官方 EXE 哈希保持旧版，旧版进程退出、未自动重启。此结果只绑定该实测文件名及环境。候选的修正不能改变已发布 v1.0.4 由自身生成的脚本。

Worker 的候选 GUI 取证验证下载、校验、替换、自动重启和便携数据保留。由于人为把同一 1.0.5 产物标为 1.0.6，未证明实际切换到更高程序集版本。后续以清单与产物版本一致的测试夹具复验。

决定待用户：是否采用 v1.0.4 用户一次手动升级至 v1.0.5，之后由修复后的启动器承担在线升级。手动步骤需要独立验证。若坚持提供 v1.0.4 到 v1.0.5 的一键在线过渡，需要另定可验证的迁移方案。FormalPhaseApproval=NOT_GRANTED。

RESULT: BLOCKED
