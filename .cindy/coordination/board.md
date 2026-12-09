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

worktree 路径：`l1/l2/l4/l6` 在仓库内 `.cindy-worktrees/`（host 管理的会话工作树目录，已在 `.git/info/exclude` 忽略）；`l3/l5` 是 `bypassPermissions` 会话，可直接写 `D:/Projects/_worktrees/`，其目录正被自身进程占用、无需移动，保持在原路径。基线均为 `main@7fd101d`：

| 线 | 路径 | 分支 |
|---|---|---|
| L1 | `D:/Projects/松光启动器/.cindy-worktrees/l1-20261210` | `docs/l1-roadmap-20261210` |
| L2 | `D:/Projects/松光启动器/.cindy-worktrees/l2-20261210` | `feat/l2-20261210` |
| L3 | `D:/Projects/_worktrees/pg-l3-20261210` | `test/l3-20261210` |
| L4 | `D:/Projects/松光启动器/.cindy-worktrees/l4-20261210` | `release/l4-20261210` |
| L5 | `D:/Projects/_worktrees/pg-l5-20261210` | `docs/l5-gates-20261210` |
| L6 | `D:/Projects/松光启动器/.cindy-worktrees/l6-20261210` | `fix/l6-20261210` |

## 二、任务卡

状态口径：`backlog` 未开始 / `claimed` 已认领 / `in_progress` 进行中 / `review` 待独立复核 / `done` 已完成 / `blocked` 阻塞。

| ID | 目标 | owner | 状态 | 验收条件 | 来源 |
|---|---|---|---|---|---|
| T-01 | P0 存档可恢复删除：跨卷、占用、空间不足、中断恢复复验 | L2 | in_progress | 合成存档覆盖四类场景；失败时至少保留一份完整存档且界面能定位恢复状态 | `.cindy/todos.md` 三 |
| T-02 | P0 退出后备份：真实退出链、可见结果、超时/取消、共享目录与大体量边界 | L2 | backlog | 真宿主跑退出链；成功/失败/超时/取消四种结果可见且可重试 | `.cindy/todos.md` 三 |
| T-03 | P1 Mod 批量更新与撤销：检查、替换、取消、撤销与侧车一致性 | L2 | backlog | 从已有 Modrinth 真机证据复验全流程 | `.cindy/todos.md` 三 |
| T-04 | P1 启动前检查：Java 缺失、版本不符、文件修复、回到同一实例重试 | L2 | backlog | 真宿主串起四种情况并正常启动 | `.cindy/todos.md` 三 |
| T-05 | 主题工作室真宿主验收（自定义名称/颜色/本地图、新 PID 冷启恢复） | L3 | backlog | 有交互桌面环境实跑并留证据 | `.cindy/todos.md` 三 |
| T-06 | 多宿主域状态隔离与测试集并行排期 | L3 | backlog | 同一 instanceId 在不同 host 隔离且结果等价 | `.cindy/todos.md` 三 |
| T-07 | v1.1.0 候选冻结与 `release-notes/v1.1.0.md` | L1→L4 | backlog | 写明升级路径与已知限制，经独立复核后进阶段审批 | `.cindy/todos.md` 三 |
| T-08 | OPEN-09 旧 CurseForge Key 风险复评 | L1 | backlog | 仅按四个触发条件复评，结论写回 `docs/open-items.md` | `docs/open-items.md` |
| T-09 | v1.0.17 tag / Release 一致性修复（A2：tag 重指 642159c，接受重建） | L4 | in_progress | tag 树与发布产物版本一致，`release-notes/v1.0.17.md` 在 tag 树里，`check-release-consistency` 退出 0 | 本轮实测 |
| T-10 | update.json 镜像竞态修复后的常态验证 | L4 | blocked | 连续两次发版后 Gitee update.json 与 GitHub 清单一致 | `5f91ebf` |
| T-11 | 主工作区 `dotnet test` 假失败根因 | L6 | backlog | 定位外部规则来源或给出替代验收口径 | `.cindy/todos.md` 六 |
| T-12 | 两处 POSIX 缺口（`PathsEqual` / `IsPathInside`） | L6 | backlog | 修复或明确标注仅影响非交付平台 | `.cindy/todos.md` 六 |
| T-13 | 平台口径守卫：README 与发布说明不得写成三平台可用 | L5 | done | 有自动检查或人工证据 | `.cindy/todos.md` 六 |
| T-14 | baseline 刷新到当前 HEAD | L5 | done | 在 `_worktrees/` 跑 `gates.cjs --baseline`，四门全绿 | `docs/baseline.md` |
| T-15 | 功能缺口复核（`3d2d052`）中仍成立的 10 条分派 | L1 | backlog | 每条给出处置：进 T-0x 或明确不做 | `docs/review` 复核 |
| T-16 | 复核 L2 已提交的 `1cffd71`（导出实例 .mcm）与 `02221c0`（删除本地版本） | L3 | review | 独立工作树重跑相关测试并给 PASS/FAIL | 本轮 |
| T-17 | refs 已备份后的历史分支清理 | L6 | backlog |
| T-18 | 独立复核 v1.0.17 A2 重建后的三方一致 | L5 | blocked | 只删已合并或明确的过期分支，保留 tag 与 bundle 备份 | `317bd618` 回执 |

统计：17 张卡；`backlog` 13、`claimed` 2（T-09、T-14）、`blocked` 1（T-10）、`review` 1（T-16）、其余 0。按车道：L1 3、L2 4、L3 3、L4 2、L5 2、L6 3。

## 三、阻塞与待决策

- **高**：`v1.0.17` 轻量 tag 指向 `18b56e3`（树内版本 1.0.16、无 `release-notes/v1.0.17.md`），而 Release 产物是 1.0.17 的 exe（sha `9ae788b1…`），`check-release-consistency` 退出 1。tag 树 ≠ 发布产物。
- **中**：Gitee `update.json` 已是 1.0.17，CDN `releases/v1.0.17/` 对象 200；客户端可下载，但清单指向与 tag 不一致，回滚版本时会混乱。
- **中**：78 个 worktree 中有大量历史残留，部分属于 T3/Orca 工具（`C:/Users/Administrator/.t3/...`、`C:/Users/Administrator/orca/...`），不能按仓库自管目录清理。

### T-09 核对结果与修复方案（L4，2026-12-10 03:58，待用户批准）

**只读实测**（worktree `D:/Projects/松光启动器/.cindy-worktrees/l4-20261210`，HEAD `7fd101d`）
- `v1.0.17` 是轻量 tag（`cat-file -t = commit`），指向 `18b56e3`；该树 `csproj` 为 `1.0.16`，`release-notes/v1.0.17.md` 不存在（`cat-file -e` exit 128）。
- `node scripts/check-release-consistency.cjs` exit 1：`csproj=1.0.16 · 最新说明=v1.0.16.md · 最新 tag=v1.0.17`，报错「v1.0.17 这个 tag 的树里没有 release-notes/v1.0.17.md」。
- GitHub tag ref：type `commit`、sha `18b56e3`；Release `target_commitish=main`、published `19:38:29Z`；manifest version 1.0.17、sha256 `9ae788b1…`、size 53,597,667；Gitee `update.json` 同为 1.0.17 / `9ae788b1…`。
- 原发布提交 `642159c`（含 csproj 1.0.17 与 release-notes/v1.0.17.md）是 `18b56e3` 的祖先，仍在 main 历史里。
- 注：04:01 复核时 `pg-l4-20261210` 工作树已被并行清理；分支 `release/l4-20261210` 仍在 `7fd101d`，后续执行前需从该分支重建工作树。

**影响面**
1. 任何按 tag 重跑 release 都会用 1.0.16 的 csproj 构建，覆盖现有 1.0.17 资产/清单，风险高。
2. `check-release-consistency` 持续 exit 1，发版门槛与 L4/L6 版本一致性检查被阻断。
3. GitHub Release 页面源码树显示 1.0.16，与资产/清单不符，审计不自洽；GitHub fallback 指向的 tag 树也是 1.0.16。
4. 已下载客户端不受影响：CDN `releases/v1.0.17/` 对象与 update.json 仍是 1.0.17。

**修复选项（均需用户批准，L4 未执行任何 tag/Release/版本号变更）**
- **A 最小修复**：把 tag ref 指回 `642159c`（GitHub API PATCH ref）。注意 `release.yml` 监听 `push tags: v*`，ref 更新可能触发一次从 `642159c`（1.0.17 正确源）的完整重建；执行时要么立即取消该 run，要么接受重建并复核资产。保留/重建后 update.json 仍应为 1.0.17，`check-release-consistency`（本地 `fetch --tags --force` 后）预期 exit 0。风险是 force-move tag 影响已 fetch 的引用。
- **B 正式重切**：从 `642159c` 重打 tag，删旧 Release 后重跑发布，重建资产/清单；工作量与风险最大。
- **C 撤销 v1.0.17**：删 Release/tag，跑 `sync-update-json` 把 update.json 回 1.0.16，CDN 对象可保留；与 `18b56e3` 回退意图一致，但放弃 save-recovery 修复发布。
- 建议：确认仍要发 1.0.17 → A；确认跟随 `18b56e3` 回退 → C。

### T-10 现状（L4，2026-12-10 04:00）

- 镜像竞态修复 `362f4c7` 于 03:09:34 落地；此后只有一次发版：v1.0.17 重建（published `19:38:29Z`）。v1.0.16 重发（`19:06:54Z`）在修复前，不计入。
- 当前 Gitee `update.json` 与 GitHub `v1.0.17` manifest 三项一致：version 1.0.17、sha256 `9ae788b1…`、size 53,597,667（`match=True`）。
- 验收要求「连续两次发版后一致」还差第二次；且 T-09 未决前不应再发版。
- 结论：T-10 阻塞，待 T-09 拍板并完成下一次授权发版后复验关闭。

## 四、变更记录

| 时间（UTC+8） | 谁 | 改了什么 |
|---|---|---|
| 2026-12-10 04:18 | L2 | 确认新工作树 `.cindy-worktrees/l2-20261210` 可写，从 T-01 开工 |
| 2026-12-10 04:16 | L5 | T-14 PASS（`cebaa2c`：C# 1582/0、前端 550、CSS 133、closure PASS，baseline 刷到 7fd101d）；T-13 PASS（人工核对三平台口径）。证据 `docs/evidence/2026-12-10-l5-gates.md` |
| 2026-12-10 04:12 | 用户 | 选定 A2：tag 指回 642159c，接受 release workflow 重建并复核；L4 已授权执行 |
| 2026-12-10 04:02 | L0 | L2 反馈 `_worktrees/` 写入被目录授权拒绝（其权限模式为 `auto`）；已把 l1/l2/l4/l6 移到仓库内 `.cindy-worktrees/`。l3/l5 为 `bypassPermissions`，可写原路径且目录被自身占用，保留不动 |
| 2026-12-10 03:50 | L0 | 建立本看板；建 6 条车道 worktree（`main@7fd101d`）；初版 17 张任务卡 |
| 2026-12-10 03:52 | L0 | 第一轮六条分工卡已下发（均返 `queued`，但队列清空、历史无记录，判定未落库） |
| 2026-12-10 03:55–03:57 | L0 | 逐条重发并核对落库；六条会话均已进入 `running`（L2 03:55:38，其余 03:56:51）；12 份回执原文存 `.cindy/coordination/receipts/` |
| 2026-12-10 03:58 | L4 | T-09 只读核对完成；修复方案 A/B/C 与影响面写入看板，等待用户批准（未执行 tag/Release 变更） |
| 2026-12-10 04:00 | L4 | T-10 核对：竞态修复后仅 1 次发版，当前 update.json 与 v1.0.17 清单一致；标 `blocked`，待第二次发版 |
