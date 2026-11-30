# v1.0.5 发布前独立验收

基线 f02184df346f34b757e9a7b7a6197f5cb06111d6。对 Orca Worker developer 的 r4 补丁独立检出与复验，补丁 SHA256 a8dd85f78f7cb175f197b373a4fccfb583004d4594606dced41c7a50afc786c4，范围 11 个文件。独立工作树 D:/Projects/_worktrees/pineglow-v105-release-lead-20261119 已清理。命令、时间、输入、退出码和原始输出在 docs/evidence/2026-11-19-v105-release-lead/。

- git apply --check | PASS | D:/Projects/松光启动器/docs/evidence/2026-11-19-v105-release-lead/apply-check.log
- dotnet test 更新相关 | PASS，24 通过、0 失败、0 跳过 | D:/Projects/松光启动器/docs/evidence/2026-11-19-v105-release-lead/dotnet.log
- node --test 更新相关 | PASS，20 通过、0 失败、0 跳过 | D:/Projects/松光启动器/docs/evidence/2026-11-19-v105-release-lead/frontend.log

核对 Worker 原始真机证据：最终候选 bdeae3d8… 的 v1.0.4 手动过渡实测保留数据，同一 EXE 通过 3 次版本一致的 1.0.6 测试升级。坏包拒绝与重试证据通过。Worker 全量 999/386；本轮 Lead 独立重跑更新关键回归，未重复真机测试或全量。CSS token 脚本原发布线缺失，Gitee 未核实，过往一次旧程序回滚后的 API 启动观察未归因。正式线上产物与冷启动需发布流水线完成后确认。

用户确认旧版手动过渡一次、通过后直接发布，并指定 Orca Worker 执行。独立复验通过，发布只限 r4 精确范围及 v1.0.5 标签。禁止动 main 或替换已有标签。

RESULT: PASS
