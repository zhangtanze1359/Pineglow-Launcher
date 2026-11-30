# OPEN-05 第二版独立复验

- 源目录 D:/Projects/松光启动器，基线 291c819c4dfed7ff2a785166bd4d0fe954ccb7ce。执行目录 D:/Projects/_worktrees/pineglow-open05-lead-20261119（复验结束后移除）。
- 执行者是 Orca Worker developer。复验由 Lead 在独立工作树实施，原始命令、工作目录、UTC+08 时间、预期与退出码见 docs/evidence/2026-11-19-open05-lead/verified-r2-*.log。工作树只应用第二版两支脚本的补丁。
- git apply --check 和 git diff --check 均 exit 0，日志为 r2-apply-check.log、r2-diff-check.log。独立 PowerShell 夹具和真实树样例 16/16 符合预期，逐条见 r2-verified-summary.txt。第一套复验包装器误将原始 stderr 当 CliXML，输出捕获失败。第二次用独立进程分别捕获 stdout / stderr，原日志保留。
- 两支脚本默认使用仓库内证据目录。显式存在的目录可用；空字符串、空白、缺失路径、普通文件均在审计前被相应错误拒绝。默认目录缺失也在入口失败。
- 两支真实证据树审计均 exit 1。证据树 61 个 run、609 处不一致；台账 31 个包行、4 处不一致。计数与执行者同树显式基线对照一致。本次只验收证据路径修复，未运行 .NET 或全量门槛。
- OPEN-02 当前主线缺迁移实现，回灌分支已有实现且其变异记录反映 HTTP 入口守卫缺口。回灌范围与发布线仍待确定。
- 第二版补丁独立技术验收通过，补丁仍在 Worker 隔离树中。FormalPhaseApproval=NOT_GRANTED。

RESULT: PASS
