# v1.0.9 架构审查与返工流程

**当前候选架构审查 FAIL，暂不进入合入、打标签和发布。** 两个实例均成功启动且保持启动器打开，A 在第一轮查询前退出，B 在其后秒退。A 的退出码 11 显示后，界面停止查询，B 的退出码 22 没有显示。此次发布授权仍以团队既定验收为条件。`FormalPhaseApproval=NOT_GRANTED`。

## 冻结输入与独立证据

- 审查窗口为 2026-11-27 00:48 至 00:52（UTC+08:00）。主树 `D:/Projects/松光启动器`。以下本地命令除远端标签查询外均运行于独立树。

```text
D:\Projects\_worktrees\pg-v109-arch
D:/Projects/_worktrees/pg-v109-arch
49b371bb39806fdc6796abc42784e09ba2af8dce
```

- 最终输入 `docs/evidence/2026-11-26-n09-r8-recovered/n09-start-download-r8-v109.patch`，23 文件，102,674 字节，SHA-256 `8D1D94FB5EE7DCEFCC865509848597D0674461DD3904E1E80761C3915AB02C8D`。较早的 22 文件交接记录已被这份输入替代。
- 实测候选 `candidate-v109-1.0.9.exe` 为 53,429,554 字节，`FileVersion` 为 `1.0.9.0`，SHA-256 `3C1F250C492D2D19670E47BDFF00E92E3092F35A4FED1ADD859215D83733EDB2`。此次核对的是冻结文件本身。
- 原始证据目录 `docs/evidence/2026-11-27-v109-architecture/`。

| 命令或检查 | 预期 | 实际 | 证据 |
| --- | --- | --- | --- |
| `git apply --check`、`git apply`、`git diff --check` | 干净基线可应用，差异无空白错误 | 均退出 0 | `input.txt` |
| `node scripts/gates.cjs` | 四门通过 | 退出 0，C# 1525、前端 519，均零失败、零跳过，CSS 78 个变量及资源引用检查通过 | `gates.txt` |
| `node --test ui/tests/game-exit-notice.test.cjs` | 既有前端专项通过 | 退出 0，4/4，无跳过 | `focused-ui.txt` |
| `node <证据目录>/probe-staggered-exits.cjs` | 两次成功启动各产生一次提示 | 退出 1，A 显示，B 漏报。A 退出后查询计数为 1，待执行查询为 0，已处理事件号为 1。B 退出后查询计数和已处理事件号仍为 1 | `probe-staggered-exits.txt` |
| `node scripts/check-release-consistency.cjs` | 版本与说明一致 | 退出 0，`1.0.9` 与说明一致，仍有 `v1.0.0` 历史说明缺口 | `release-consistency.txt` |
| `git ls-remote --exit-code --tags origin refs/tags/v1.0.9`，主树 | 返工期间远端无标签 | 退出 2，无匹配。GitHub 按标签查询 Release 返回 HTTP 404 | `remote-tag.txt` |

## 根因与返工判据

`ui/js/launcher.js` 的 `startGameExitWatch()` 为所有启动共享一个计时器。启动 A、B 均成功后，共用的 `gameExitTick()` 一收到任一退出就停止计时，包括正常退出。只要第二次退出尚未进入当次状态响应，后端即使正确保留事件，前端也不会在下一轮读取。既有专项覆盖同一响应里两次退出，跨两次响应需要补充独立回归。

1. 团队先确认最小修复，并在独立实施树完成。保留按事件号读取批次、前端去重和提示队列。观察何时结束应取决于仍受观察的进程。若选择启动成功后维持低频查询的补丁，明确测量空闲时的本地查询频率，并检查计时器单实例和在途请求；若选择按进程追踪，正确处理同一实例重启和迟到退出，避免只靠实例名或以一次空响应判定已退出。
2. 把跨查询回归纳入测试清单。两次启动成功后，先让 A 退出并完成第一轮查询，再让 B 退出，依靠生产代码安排下一轮查询。校验异常退出各提示一次，正常 A 退出保持静默且 B 的异常退出仍提示。再核对同批两条、单实例重启、查询在途时再次成功启动，以及一次读取失败后可重试。覆盖历史事件、去重和 15 秒阈值的既有回归继续运行。
3. 重新冻结含版本说明的候选，记录补丁及 Windows 单文件候选指纹。独立树重跑关键时序和四门，检查测试数增量与清单一致。复验 PASS 和架构签字齐备后，由发布负责人继续既定链路。发布后核对 GitHub/Gitee 附件、更新清单的版本、字节数、下载地址和 SHA-256，并用 v1.0.8 实包验证在线升级到 v1.0.9。

本轮新增了独立审查树、取证脚本和日志，以及本回执和执行提示词。未改产品源文件、既有补丁和候选。未独立重建被拒候选的 EXE，未做真实桌面复验、Gitee 附件核对或在线升级。

RESULT: FAIL
