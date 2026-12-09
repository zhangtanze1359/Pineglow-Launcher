# 协同看板 · 松光启动器

> 唯一任务看板（2026-12-10 建立）。开工前先读本页，只接自己车道里状态为 `claimed` / `in_progress` 的卡。
> 规则见 `AGENTS.md`「多 agent 协作 · 车道与看板」。每次收尾回写「变更记录」。

## 一、车道

| 线 | owner | 职责 | worktree / 分支 | 禁止 |
|---|---|---|---|---|
| L0 协调 / 集成 | b8c10456（Cindy） | 看板、分派、冲突裁决、合并队列、向用户汇报 | 不写业务代码 |
| L1 产品 / 路线 | 516dd608 | 需求池、v1.1.0 工作包、优先级、市场方案 | 不改代码、不打 tag |
| L2 功能实现 | ca136dd8 | 按任务卡实现并提交到自己的分支 | 不直接提交 main、不发布 |
| L3 质量 / 缺陷 | 317bd618 | 测试、复现、issue、独立复核 | 不在主树直接修、不自签验收 |
| L4 发布 / 更新链 | f51b06a4 | tag、Release、CDN、update.json、版本号 | 仅按明确授权发布 |
| L5 门禁 / 证据 | e66525e9 | Carlos 门禁、回归、baseline、证据归档 | 不改业务代码 |
| L6 缺陷修复 / 主干守护 | 0fba6308 | 启动失败类缺陷、版本一致性、worktree 清理 | 不做新功能、不发布 |

worktree 路径统一在 `D:/Projects/_worktrees/`，均从 `main@7fd101d` 切出：

| 线 | 路径 | 分支 |
|---|---|---|
| L1 | `D:/Projects/_worktrees/pg-l1-20261210` | `docs/l1-roadmap-20261210` |
| L2 | `D:/Projects/_worktrees/pg-l2-20261210` | `feat/l2-20261210` |
| L3 | `D:/Projects/_worktrees/pg-l3-20261210` | `test/l3-20261210` |
| L4 | `D:/Projects/_worktrees/pg-l4-20261210` | `release/l4-20261210` |
| L5 | `D:/Projects/_worktrees/pg-l5-20261210` | `docs/l5-gates-20261210` |
| L6 | `D:/Projects/_worktrees/pg-l6-20261210` | `fix/l6-20261210` |

## 二、任务卡

状态口径：`backlog` 未开始 / `claimed` 已认领 / `in_progress` 进行中 / `review` 待独立复核 / `done` 已完成 / `blocked` 阻塞。

| ID | 目标 | owner | 状态 | 验收条件 | 来源 |
|---|---|---|---|---|---|
| T-01 | P0 存档可恢复删除：跨卷、占用、空间不足、中断恢复复验 | L2 | backlog | 合成存档覆盖四类场景；失败时至少保留一份完整存档且界面能定位恢复状态 | `.cindy/todos.md` 三 |
| T-02 | P0 退出后备份：真实退出链、可见结果、超时/取消、共享目录与大体量边界 | L2 | backlog | 真宿主跑退出链；成功/失败/超时/取消四种结果可见且可重试 | `.cindy/todos.md` 三 |
| T-03 | P1 Mod 批量更新与撤销：检查、替换、取消、撤销与侧车一致性 | L2 | backlog | 从已有 Modrinth 真机证据复验全流程 | `.cindy/todos.md` 三 |
| T-04 | P1 启动前检查：Java 缺失、版本不符、文件修复、回到同一实例重试 | L2 | backlog | 真宿主串起四种情况并正常启动 | `.cindy/todos.md` 三 |
| T-05 | 主题工作室真宿主验收（自定义名称/颜色/本地图、新 PID 冷启恢复） | L3 | backlog | 有交互桌面环境实跑并留证据 | `.cindy/todos.md` 三 |
| T-06 | 多宿主域状态隔离与测试集并行排期 | L3 | backlog | 同一 instanceId 在不同 host 隔离且结果等价 | `.cindy/todos.md` 三 |
| T-07 | v1.1.0 候选冻结与 `release-notes/v1.1.0.md` | L1→L4 | backlog | 写明升级路径与已知限制，经独立复核后进阶段审批 | `.cindy/todos.md` 三 |
| T-08 | OPEN-09 旧 CurseForge Key 风险复评 | L1 | backlog | 仅按四个触发条件复评，结论写回 `docs/open-items.md` | `docs/open-items.md` |
| T-09 | v1.0.17 tag / Release 一致性修复 | L4 | claimed | tag 树与发布产物版本一致，`release-notes/v1.0.17.md` 在 tag 树里，`check-release-consistency` 退出 0 | 本轮实测 |
| T-10 | update.json 镜像竞态修复后的常态验证 | L4 | backlog | 连续两次发版后 Gitee update.json 与 GitHub 清单一致 | `5f91ebf` |
| T-11 | 主工作区 `dotnet test` 假失败根因 | L6 | backlog | 定位外部规则来源或给出替代验收口径 | `.cindy/todos.md` 六 |
| T-12 | 两处 POSIX 缺口（`PathsEqual` / `IsPathInside`） | L6 | backlog | 修复或明确标注仅影响非交付平台 | `.cindy/todos.md` 六 |
| T-13 | 平台口径守卫：README 与发布说明不得写成三平台可用 | L5 | backlog | 有自动检查或人工证据 | `.cindy/todos.md` 六 |
| T-14 | baseline 刷新到当前 HEAD | L5 | claimed | 在 `_worktrees/` 跑 `gates.cjs --baseline`，四门全绿 | `docs/baseline.md` |
| T-15 | 功能缺口复核（`3d2d052`）中仍成立的 10 条分派 | L1 | backlog | 每条给出处置：进 T-0x 或明确不做 | `docs/review` 复核 |
| T-16 | 复核 L2 已提交的 `1cffd71`（导出实例 .mcm）与 `02221c0`（删除本地版本） | L3 | review | 独立工作树重跑相关测试并给 PASS/FAIL | 本轮 |
| T-17 | refs 已备份后的历史分支清理 | L6 | backlog | 只删已合并或明确的过期分支，保留 tag 与 bundle 备份 | `317bd618` 回执 |

统计：17 张卡；`backlog` 14、`claimed` 2（T-09、T-14）、`review` 1（T-16）、其余 0。按车道：L1 3、L2 4、L3 3、L4 2、L5 2、L6 3。

## 三、阻塞与待决策

- **高**：`v1.0.17` 轻量 tag 指向 `18b56e3`（树内版本 1.0.16、无 `release-notes/v1.0.17.md`），而 Release 产物是 1.0.17 的 exe（sha `9ae788b1…`），`check-release-consistency` 退出 1。tag 树 ≠ 发布产物。
- **中**：Gitee `update.json` 已是 1.0.17，CDN `releases/v1.0.17/` 对象 200；客户端可下载，但清单指向与 tag 不一致，回滚版本时会混乱。
- **中**：78 个 worktree 中有大量历史残留，部分属于 T3/Orca 工具（`C:/Users/Administrator/.t3/...`、`C:/Users/Administrator/orca/...`），不能按仓库自管目录清理。

## 四、变更记录

| 时间（UTC+8） | 谁 | 改了什么 |
|---|---|---|
| 2026-12-10 03:50 | L0 | 建立本看板；建 6 条车道 worktree（`main@7fd101d`）；初版 17 张任务卡 |
| 2026-12-10 03:52 | L0 | 六条分工卡已下发（`send_to_session` 均返 `wake_kind=queued`）；回执原文存 `.cindy/coordination/receipts/` |
