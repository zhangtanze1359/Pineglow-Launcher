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

worktree 路径：`l1/l2/l4/l6` 在仓库内 `.cindy-worktrees/`（host 管理的会话工作树目录，已在 `.git/info/exclude` 忽略）；`l3` 已随构建进程释放后移到 `.cindy-worktrees/l3-20261210`（证据文件随迁）；`l5` 是 `bypassPermissions` 会话，可直接写 `D:/Projects/_worktrees/pg-l5-20261210`，保留原路径。基线均为 `main@7fd101d`：

| 线 | 路径 | 分支 |
|---|---|---|
| L1 | `D:/Projects/松光启动器/.cindy-worktrees/l1-20261210` | `docs/l1-roadmap-20261210` |
| L2 | `D:/Projects/松光启动器/.cindy-worktrees/l2-20261210` | `feat/l2-20261210` |
| L3 | `D:/Projects/松光启动器/.cindy-worktrees/l3-20261210` | `test/l3-20261210` |
| L4 | `D:/Projects/松光启动器/.cindy-worktrees/l4-20261210` | `release/l4-20261210` |
| L5 | `D:/Projects/_worktrees/pg-l5-20261210` | `docs/l5-gates-20261210` |
| L6 | `D:/Projects/松光启动器/.cindy-worktrees/l6-20261210` | `fix/l6-20261210` |

## 二、任务卡

状态口径：`backlog` 未开始 / `claimed` 已认领 / `in_progress` 进行中 / `review` 待独立复核 / `done` 已完成 / `blocked` 阻塞。

| ID | 目标 | owner | 状态 | 验收条件 | 来源 |
|---|---|---|---|---|---|
| T-01 | P0 存档可恢复删除：跨卷、占用、空间不足、中断恢复复验 | L2 | done | 合成存档覆盖四类场景；失败时至少保留一份完整存档且界面能定位恢复状态 | `.cindy/todos.md` 三 |
| T-02 | P0 退出后备份：真实退出链、可见结果、超时/取消、共享目录与大体量边界（T-34 FAIL：缺真宿主退出链与取消入口）（T-43：四态/取消/重试/大体量已过；仍缺共享目录、error 态、running 截图）（T-44 复核 `e59ed2d` PASS 有边界：四态文案与代码一致、取消无半成品、重试可用、4GB 同目录等待有 15:03:32→15:04:24 备份 + 15:04:27 启动的时间线佐证；边界＝四态截图早于最终二进制、共享目录 17.53s 无原始输出） | L2 | done | 真宿主跑退出链；成功/失败/超时/取消四种结果可见且可重试 | `.cindy/todos.md` 三 |
| T-03 | P1 Mod 批量更新与撤销：检查、替换、取消、撤销与侧车一致性（T-34 FAIL：未重跑 Modrinth 真机流程）（L2 真机重跑完成 `4fce22a`；T-38 FAIL：缺取消与侧车真机证据；T-40 补证 PASS） | L2 | done | T03c 取消三态、jar/侧车哈希、24 文件清单已核；原始 12 夹具已清理，批量侧车只能核清单 | `.cindy/todos.md` 三 |
| T-04 | P1 启动前检查：Java 缺失、版本不符、文件修复、回到同一实例重试（T-34 FAIL：缺文件修复与真实启动） | L2 | done | 真宿主串起四种情况并正常启动 | `.cindy/todos.md` 三 |
| T-05 | 主题工作室（v1.2 重做；设计稿 `468338a` 已合入；实现拆 T-60/T-61/T-62） | build/ui | done | 自定义名称/颜色/本地图保存、新 PID 冷启恢复已由 T-62 真机验证；F1/F2 转 T-63 | `docs/design/theme-studio-v1.2.md` §6.3 |
| T-60 | 主题工作室后端：ThemeProfiles/SelectedThemeProfileId、ProfileStore/AssetStore、§9 七路由、派生 token、§6.1 十一条测试 | build | done | 零落盘/幂等/删除联动/穿越与魔数防线；`3fc39ed` 合入 `5dbbbe9`，全量 1723/1723、清单 123、四门绿 | T-05 |
| T-61 | 主题工作室前端：set-appearance 分区+抽屉、8 色编辑、预览/应用注入、导入背景、§6.2 七条测试 | ui | done | 唯一 #pg-theme-override、不写 CSS 字面值、i18n 齐、取消逐字还原；`7437f61` 合入 `c43a518`，前端 612/CSS 133/closure 绿（后端路由待 T-60） | T-05 |
| T-62 | 主题工作室 L3 真机验收：新 PID 冷启恢复、图片持久化、损坏回退 | qa | done | 真宿主独立复核已完成（5dbbbe9，PID 序列 27912→27316→1584→14752→9276，哈希 73D55719…）；F1/F2 转 T-63 | T-05/T-60/T-61 |
| T-63 | 主题工作室真机发现修复：F1 抽屉会话卡死（保存后不退出/DOM 不更新，加 _req 超时/查 framing）、F2 首入编辑器被列表覆盖、F3/F4/F5 文档与计数订正 | ui/build | done | 真鼠标复现 F1 修复后连续保存/应用/删除不卡；F2 等列表稳定后进编辑器；GET /api/config 与 §2.3 口径订正 | T-62 F1/F2/F3 |
| T-06 | 多宿主域状态隔离与测试集并行排期（未实现，已转 T-30 承接） | L3 | done | 已转 T-30；由 T-30 按「同一 instanceId 在不同 host 隔离且结果等价」验收 | `.cindy/todos.md` 三 |
| T-07 | v1.1.0 候选冻结与 `release-notes/v1.1.0.md` | L1→L4 | done | 写明升级路径与已知限制，经独立复核后进阶段审批 | `.cindy/todos.md` 三 |
| T-08 | OPEN-09 旧 CurseForge Key 风险复评 | L1 | done | 仅按四个触发条件复评，结论写回 `docs/open-items.md` | `docs/open-items.md` |
| T-09 | v1.0.17 tag / Release 一致性修复（A2 已执行：tag=642159c、重建 success、产物字节一致） | L4 | done | tag 树与发布产物版本一致，`release-notes/v1.0.17.md` 在 tag 树里，`check-release-consistency` 退出 0 | 本轮实测 |
| T-10 | update.json 镜像竞态修复后的常态验证 | L4 | done | v1.1.0/v1.1.1 连续两次发版均一致（mirror --full exit 0） | `5f91ebf` |
| T-11 | 主工作区 `dotnet test` 假失败根因 | L6 | done | 定位外部规则来源或给出替代验收口径 | `.cindy/todos.md` 六 |
| T-12 | 两处 POSIX 缺口（`PathsEqual` / `IsPathInside`） | L6 | done | 修复或明确标注仅影响非交付平台 | `.cindy/todos.md` 六 |
| T-13 | 平台口径守卫：README 与发布说明不得写成三平台可用 | L5 | done | 有自动检查或人工证据 | `.cindy/todos.md` 六 |
| T-14 | baseline 刷新到当前 HEAD | L5 | done | 在 `_worktrees/` 跑 `gates.cjs --baseline`，四门全绿 | `docs/baseline.md` |
| T-15 | 功能缺口复核（`3d2d052`）中仍成立的 10 条分派 | L1 | done | 每条给出处置：进 T-0x 或明确不做 | `docs/review` 复核 |
| T-16 | 复核 L2 已提交的 `1cffd71`（导出实例 .mcm）与 `02221c0`（删除本地版本） | L3 | done | 独立工作树重跑相关测试并给 PASS/FAIL | 本轮 |
| T-17 | refs 已备份后的历史分支清理 | L6 | done | 只删已合并或明确的过期分支，保留 tag 与 bundle 备份 | `317bd618` 回执 |
| T-18 | 独立复核 v1.0.17 A2 重建后的三方一致 | L5 | done | PASS：tag 树 1.0.17、Release exe 9ae788b1…、CDN 全文 9ae788b1…、Gitee 六字段 same=True；consistency 与 --full 均 exit 0；证据 `0331857` | T-09 |
| T-24 | 本地 Mod 导入（W2）（T-35 后端 PASS；`df91c11` 补齐 API 清单/zip 路径测试，T-36 PASS；`3d1745f` 真机文件选择/拖拽导入 PASS；`5021ee8` 拖拽描边/移出/导入 PASS；已随 v1.1.0 发布） | L2 | done | 按 v1.1.0 冻结文档的验收条件 | `docs/v1.1.0-候选冻结-2026-12-10.md` |
| T-25 | 资源包 / 光影管理（W2）（`2fd2416` 已交；T-39 PASS，六条 POST/两 GET、校验/去重/分目录/真机 UI 通过；打开目录旧截图证据卫生已记录） | L2 | done | 按 v1.1.0 冻结文档的验收条件 | `docs/v1.1.0-候选冻结-2026-12-10.md` |
| T-26 | 导出启动脚本（W1）（L3 自实现自证：`ccf8cc5` 已由 `cec6da5` 合入 main，随 v1.1.0 发布；API 离线 200/在线 409、菜单置灰+原因、点击下载字节一致；L0 已复核） | L3 | done | 按 v1.1.0 冻结文档的验收条件 | `docs/v1.1.0-候选冻结-2026-12-10.md` |
| T-45 | 同步 `docs/api-reference.md` 路由清单（T-26 新增 export-script；T-27 合入后已重生成到 **115** 路由：§二表 115 条、§三口径 115；`gen-api-reference --check` 与 `gen-api-inventory --check` 均 exit 0） | L3 | done | `gen-api-inventory --check` 与文档一致 | T-26 |
| T-27 | 披风预览（W2）（`c589883` 实现 + `b90441b` 官方纹理 URL 协议升级；01:02 账号级真机 1 条真实披风通过，INACTIVE 无徽记按 01:30 口径接受；08:43 补拍降级/多披风/回归三项通过，注入数据；`a078ec7` 已合入 `956e23a` 随 v1.1.0 发布） | L2 | done | 按 v1.1.0 冻结文档的验收条件 | `docs/v1.1.0-候选冻结-2026-12-10.md` |
| T-46 | 合入 `feat/l2-20261210` 后四道门复验并刷新基线（`c6c2522` / `ce711e8`；后续 T-48/T-50 修掉导出残留断言与端口竞态，四门于 `44c8c44` 起稳定全绿，基线最终刷到 `main@0a91777`） | L5 | done | **最终 PASS**：C# 1670/1670、前端 592、CSS 133、closure 通过；导出用例时序问题由 T-48 修复，harness 端口竞态由 T-50 修复，基线已刷新 | `c6c2522` 合并 |
| T-47 | 推送本地 `main` 到 `origin/main`（fast-forward，无 force）：`18b56e3..629853b`，84 个提交；`ls-remote` 与本地 HEAD 一致、`origin/main...main` = 0/0 | L4 | done | `git push origin main` 后 `git ls-remote origin main` 与本地 `HEAD` 一致、`rev-list --left-right --count origin/main...main` = 0/0；不动 tag、不触发 Release、不用 `--force`；失败原样回传 | 用户授权 |
| T-53 | 其余三个自建 harness（AutoSelect/AiCancel/NewsFakeIp）切共享端口探测（v1.2 近期第 1 顺位，2026-12-12 开工） | build | done | 与 LocalApiTestHarness 同口径（`8fddcb5` 新增 TestPortAllocator，四个夹具统一接入）；Windows 1670/1670、三个 harness 30/30×3、四门绿 | T-50 边界 |
| T-56 | Linux CI 红：folder-mode 两条 400（5f513b6 复现）+ T-54 两条 `cmd.exe` 缺失（78c2cdc 复现） | build | done | Ubuntu CI 连跑 3 次四条全绿，且能解释根因（folder 测试用 java.exe 而 Linux 找 java；ApplyScript ctor 复制 cmd.exe）；修复带平台断言/跳过，否则维持 open | run 48800015852 / 48804695485 |
| T-55 | 监控并复核 v1.1.0 Release（run 48690730432） | release | done | 六项：tag 树/资产/CDN/Gitee/consistency/--full | v1.1.0 |
| T-54 | update-apply 测试加超时保护，避免遇到真宿主实例等 ~300s/条 | build | done | 超时即判失败并报阻塞进程，不无限等 | T-46 复验遗留 |
| T-51 | pick-java 空 body/非 JSON → 500 且回原始异常，应 400 | build | done | 对齐错误语义，补测试 | T-49 观察 A |
| T-52 | `POST /instances/{id}/settings` 只校验 File.Exists，任意 exe 可设 javaPath（后端 build + 前端 ui） | build | done | 与选择器口径一致（主版本/可执行性） | T-49 观察 C |
| T-50 | 修 `LocalApiTestHarness` 端口竞态：全量 C# 偶发 listener 起不来（52741 等），单跑通过（`a1a4e1c` 已交，qa PASS） | build | done | 不删用例、不放宽断言；改为唯一端口/重试/串行化，全量稳定通过；不得靠跳过 | T-46 复验 |
| T-49 | 独立复核 T-28 手选 Java（`5f3c277`）：路由/校验/按实例保存/选错不破坏配置 + 真机 | qa | done | 核 C# 与前端用例、native 选择器交互、失败路径；真机证据 | T-28 |
| T-48 | 修掉堵住四道门/CI 的两条红：① 导出用例残留断言时序竞态（`InstancePackTests.cs:496`，Windows 全量 + ubuntu 均红）；② 存档文件锁用例依赖 Windows `FileShare.None` 语义（仅 ubuntu 红）；③ 确认导出 `finally` 里 `catch {}` 静默吞异常是否该留日志（`e55fe98` 已合入，门禁绿） | L2 | done | 不删用例、不放宽成恒真、不改 `.github/workflows/*`；断言仍为真（导出后确实无残留 / 锁真能阻止删除），但不再靠调度运气；修完交 L5 在 `_worktrees/pg-l5-baseline-ce711e8` 重跑四门，全绿后 `--baseline` 并记合并后 `main` 的 sha | T-46 blocked |
| T-28 | 手选 Java（W3）（`f701ebb`，T-49 PASS） | build | done | 按 v1.1.0 冻结文档的验收条件 | `docs/v1.1.0-候选冻结-2026-12-10.md` |
| T-29 | 日志查看器（W3）（v1.1.0 已发布且不含，顺延 v1.2；v1.2 近期第 2 顺位） | ui | done | 只读 tail（行数/关键字/级别）+ 查看/筛选/打开目录已交付；`309df82` 合入 `be65c81`，C# 1689/前端 602/CSS 133/closure 全绿，API 116 路由 | `docs/v1.1.0-候选冻结-2026-12-10.md` |
| T-30 | 多宿主域隔离实施（① 域注册表 `643cee7`；② 请求按 host 解析 + News 三服务按 host `0eb3d78`） | build | done | ① 域注册表落地并有单测；② 两个 host 同 instanceId 真 HTTP 隔离（8 项断言）通过；Windows 1694/1694、四门绿；进程级单例留后续卡 | T-06 |
| T-31 | T-16 覆盖缺口补测（2/3：409 与中文 filename* 已完成，并发竞态待 seam） | L3 | done | 三处缺口均有确定性断言；并发项等 T-33 的 seam | T-16 |
| T-32 | 独立复核 L6 的 T-11/T-12/T-17 | L5 | done | PASS：定向 29/29、全量 1582/1582；T-17 50 分支、18 tag、bundle 330,121,455 B；复核提交 `e200127` | L5 回执 |
| T-34 | 独立复核 L2 的 T-01~T-04（含 T-02/T-04 的部分交付边界） | L3 | done | 按各自验收条件给 PASS/FAIL，单测不当真机证据（结论：T-01 PASS 附注；T-02/T-03/T-04 FAIL） | T-01~T-04 |
| T-36 | 二次复核 T-24（df91c11：API 清单/zip 路径/拖拽 CSS/测试迁移） | L3 | done | 四项 PASS：API 105 路由、9/9 路径 Theory、CSS 只描边不改布局、file-recovery 11/11 + mod-manager 2/2 + inventory 553；真实浏览器拖拽仍未验 | T-35 |
| T-40 | 复核 T-03 补充真机证据（取消 12 夹具 / jar+侧车哈希） | L3 | done | PASS（有边界）：取消三态 `T03c-cancel-visible/clicked/cancelled` 成立；初始/更新侧车 140B/8B821C 与 180B/A364 可复算；`T03-cancel-files.json` 24 条。原始夹具已清理，批量侧车只能核清单；`T03-hashes.md` 第 69 行有笔误。证据 `docs/evidence/T-40-20261210-*` | T-03 |
| T-44 | 复核 T-02/T-04 提交 `e59ed2d`（四态/取消/重试/共享目录协调门） | L3 | done | **PASS（有边界）**：T-02——四态文案与代码逐字一致；取消只落在两个存档之间（`.partial`=0、150 个 zip 全部可读）；重试路由与两次真机重试成立；4 GB 同目录门有独立时间线（备份 15:03:32→15:04:24 共 4.12 GB，游戏 15:04:27 才起）；`WaitForAutoBackupGateAsync` 在 `TryBeginLaunch` 前等待、超时保留 pending。T-04——与 T-42 一致，仅有注释修复。边界：四态截图早于 15:02 最终二进制、共享目录 17.53s 只有转述无原始输出、50.04s 无原始输出（靠时间线佐证）、无 running/error 态、全量门禁未重跑。证据 `docs/evidence/T-44-20261210-*` | T-02/T-04 |
| T-43 | 复核 T-02 补证（success toast / newbin、取消与重试覆盖） | L3 | done | **PASS（有边界）**：四态截图齐（ok 14:42:09 / cancelled 14:45:11 / timeout 14:48:06 / partial 14:50:42），与磁盘 zip 数量、`/api/game-status` 的 `lastAutoBackup` 完全对账；取消两轮分别停在 10 个中的第 4、第 5 个；重试真实执行两次（取消后补齐 10 份、partial 后 `exitEventId=0` → ok=3）。边界：无 running 态截图、失败只覆盖 partial 未覆盖 error、未拍到重试成功 toast、改动仍未提交无 sha、三张 `T02-success-toast*` 名不副实、L2 未更新 `l2-20261210.md`。T-02 整卡仍缺共享目录边界，保持 in_progress。证据 `docs/evidence/T-43-20261210-*` | T-42 |
| T-42 | 复核 T-02 退出链与 T-04 启动证据（未提交改动，HEAD 2fd2416） | L3 | done | T-02 **FAIL**：两实例 `autoBackupOnExit=False` 全程未开，无 running/取消/成功/失败/超时任何一种真机截图，取消与重试未跑（代码与 9/9 前端用例只证明实现）。T-04 **PASS（有边界）**：Java 缺失→选 Java 25、版本缺失→去安装、崩溃→重新下载运行文件、同实例重试到主菜单（latest.log 14:09:01 纹理图集→14:10:10 Stopping!）四段齐；边界=改动未提交无 sha、证据集混有 Cindy/桌面噪声截图、`PrelaunchIssueCodes` 无独立“版本不符”码（与 Java 缺失共用引导弹窗）。证据 `docs/evidence/T-42-20261210-*` | T-02/T-04 |
| T-41 | 修正 `T03-hashes.md` 第 69 行：01–03 侧车是三个不同 180 B 哈希 | L2 | done | 与 `T03-cancel-files.json` 对齐 | T-40 |
| T-38 | 独立复核 T-03 真机重跑与 `4fce22a`（Modrinth 全流程/取消/侧车） | L3 | done | FAIL：检查/替换/撤销与决策层修复有真机证据；缺取消后状态、缺 `.mcmini.json` 侧车前后证据；单测 19/19 不当真机证据。证据 `docs/evidence/T-38-20261210-*` | T-03 |
| T-39 | 独立复核 T-25 资源包/光影（`2fd2416`：校验/分目录/去重/真机 UI） | L3 | done | PASS：六条 POST/两 GET、校验/去重/分目录、真机导入/删除与 API 打开目录均通过；`PackManagerRoutesTests` 7/7、`pack-manager` 4/4、inventory 111。证据 `docs/evidence/T-39-20261210-*`；旧 open-dir 截图卫生问题已记录 | T-25 |
| T-37 | 真实 WebView2 UI 验收：Mod 导入按钮/文件选择/FileReader/拖拽 | L3 | done | FAIL：文件选择导入 PASS（按钮可见、弹系统选择器、1 Mod、API/落盘一致）；拖拽 .jar 被全局 `drop-overlay` 拦截，`mod-drop-active` 未出现、无新增 Mod。证据 `docs/evidence/T-37-20261210-*` | T-24 |
| T-37b | 真宿主复核 `3d1745f`：Mod 抽屉 `.jar` 文件选择与拖拽 | L3 | done | 文件选择 PASS；拖拽导入 PASS（0→1、1→2 Mod，API/落盘一致）；但 `mod-drop-active` 描边未观察到，视觉项 FAIL。证据 `docs/evidence/T-37b-20261210-*` | T-37 |
| T-37c | 真宿主复核 `5021ee8`：拖 .jar 进抽屉描边、移出消失、松手导入 | L3 | done | PASS：进入工作区出现绿色虚线描边；移出消失；再进入恢复；松手 `3→4 Mod`，新增 `T37c-drag-mod.jar`，API/落盘一致。证据 `docs/evidence/T-37c-20261210-*` | T-37b |
| T-35 | 独立复核 T-24 本地 Mod 导入（含 `file-recovery.test.cjs` 改动是否相关） | L3 | done | 功能 PASS 附缺口；API 清单 FAIL（T-24 新路由未登记，另含 T-02 遗留）；UI 仅静态接线，不能置 done | T-24 |
| T-33 | 为下载删除竞态加只测试生效的 seam（`AfterDownloadGateReleaseForTest`，`4d71a16`） | L2 | done | seam 默认 null、不改生产行为；合入后 L3 补并发测试 | T-31 |

统计：83 张卡；`done` 83、`in_progress` 0、其余 0。全部卡片完成。当前 main=da6e925（2026-12-17 回写基线时点；其后提交见变更记录）。

> **整体进度（v1.3/UI 质量阶段）**：阶段共 6 项（T-67 审计 → T-59 → T-64 → T-65 → T-66 → 视觉/交互打磨批），6 项全部完成；审计附带 T-70 token 漂移已修复完成。剩余收尾：L5 全量四门+刷基线、qa 终验 spot-check。
> ████████████████████ 100%（6/6 项完成；上一阶段 v1.2.0 已发布）
>
> | # | 阶段工作 | 卡 | 状态 |
> |---|---|---|---|
> | 1 | UI 基底审计（daisyUI/Lucide/圆角/tokens） | T-67 | done |
> | 2 | 多宿主 P2（News 缓存、MirrorHelper 按 host） | T-59 | done |
> | 3 | 26.4 渲染兼容（Vulkan/Iris/OpenGL 一键回退） | T-64 | done |
> | 4 | Java 版本不足提示（26.4 需 25） | T-65 | done |
> | 5 | 加载器可用性一览 | T-66 | done |
> | 6 | 视觉收敛 + 交互打磨批（token/圆角/图标、加载/错误/空态统一） | T-71/T-74 | done |
>
> 注：T-69 为阶段伞卡，不计入分母。历史完成数以「统计」行卡数口径为准。

## 三、阻塞与待决策

- **已解决（历史，2026-12-17 回写清理）**：`v1.0.17` tag 一致性阻塞已由 A2 关闭（tag→`642159c`、run `48394074325`、T-18 PASS），旧「高/中」阻塞条目已删除。2026-12-17 只读复核：本地与远端 tag 均为 `642159c9871786ea44f4d123366dbfb801f726b8`（`git ls-remote --tags origin v1.0.17` exit 0），tag 树 csproj 为 `1.0.17`。
- **中**：`git worktree` 登记数订正——2026-12-17 回写基线时点（执行工作树创建前）`git worktree list --porcelain` 计数 **28**（含主仓）；旧「78」为含他工具目录的历史口径，已废。磁盘 `pg-t*` 目录甄别与清理待 G 组执行，本行只登记计数、不预判去留；他工具目录（T3/Orca）只登记不删。

### T-09 历史摘要（已关闭，2026-12-17 回写压缩）

- 核对结论（2026-12-10）：`v1.0.17` 轻量 tag 原指向 `18b56e3`（树内版本 1.0.16、无 `release-notes/v1.0.17.md`），与 1.0.17 发布产物不一致，`check-release-consistency` exit 1（旧阻塞快照，见 §三已解决条）。
- 修复决策：采用 A2——tag 指回 `642159c` 并接受重建复核；A1/B/C 方案、前置备份与回滚点原文见本文件 git 历史（2026-12-17 回写前版本）及 `docs/evidence/2026-12-10-t09/`、`docs/evidence/2026-12-10-t09-a2/`。
- 收口：A2 执行结果见下段；T-18 独立复核 PASS 后 T-09 转 done（见任务卡 T-09/T-18）。

### T-09 A2 执行结果（L4，2026-12-10 04:21，证据 commit `5598249`）

- 执行：`PATCH git/refs/tags/v1.0.17` → `642159c9871786ea44f4d123366dbfb801f726b8`，触发 run `48394074325`（event `push`，created `20:08:04Z`）。
- `verify` job `20:13:59Z`–`20:18:12Z` success；`release` job `20:18:15Z`–`20:20:27Z` success，全部步骤 success（含 CDN 上传、Gitee 镜像、manifest 校验、Create GitHub Release）。
- tag 树：csproj `<Version>1.0.17</Version>`，`release-notes/v1.0.17.md` 存在（`cat-file -e` exit 0）。
- Release 三资产 `updated_at` `20:20:21Z`–`20:20:23Z`，exe sha256 仍为 `9ae788b1…`（重建产物与旧版字节一致）；CDN ETag 仍为 `61decb23…`；Gitee `update.json` 仍为 1.0.17 / `9ae788b1…` / 53,597,667。
- `check-release-consistency` exit 0（仅 v1.0.0 历史 warning）；`check-gitee-mirror --tag v1.0.17 --cdn-base <CDN>/releases/v1.0.17 --full` 七项全绿 exit 0。
- 证据：`docs/evidence/2026-12-10-t09-a2/`（7 个文件，结果 commit `5598249`）与 `docs/evidence/2026-12-10-t09/`（备份清单与快照，commit `e64d30f`）；分支 `release/l4-20261210`，均未推送。执行前大体积 exe 备份在 `C:/Users/Administrator/AppData/Local/doubao_cli/agent_mode/4484270918741546/workspace/t09-20261210-backup/`。
- 结论：A2 完成，T-09 三条验收均满足；按“执行者 ≠ 裁判”，等待 L5 的 T-18 独立复核后转 done。

### T-10 收口记录（历史，2026-12-17 回写）

- 原 2026-12-10 04:00 快照称「待第二次发版」（当时 blocked）：竞态修复 `362f4c7` 后仅一次发版，结论待 T-09 拍板。
- 收口依据：04:21 A2 重建为修复后第二次 Release 运行且 `--full` 七项全绿；其后 v1.1.0（run `48690730432`）、v1.1.1 连续两次发版三方一致，T-10 已转 done（见任务卡 T-10 与变更记录 2026-12-11 23:16）。

## 四、变更记录

| 时间（UTC+8） | 谁 | 改了什么 |
|---|---|---|
| 2026-12-21 01:15 | L0（captain，代 L4） | **v1.5.3 已发布**：`main`/`tag v1.5.3` → `a83ec38`（annotated tag 对象 `79b25313…`）；Build run `50652095288` attempt 1 三矩阵 success；Release run `50652678907` attempt 1 verify 因 `AiCancelAndRedirectStep3Tests.Step3_02…` 测试隔离 flake 失败 → `gh run rerun --failed` 后 attempt 2 success（verify+release，六关键步骤全 success）；GitHub Release `v1.5.3`（id `490225791`，published 17:07:11Z）exe 53,847,521 B sha256 `ab72f651…cd4dd` / manifest.json / LICENSE；CDN `releases/v1.5.3/` uploaded=true；Gitee `update.json` 1.5.3（短暂缓存后）与 manifest 一致；`check-gitee-mirror --full` exit 0；独立复核（v153-release-verifier）**PASS 5/5**。证据 `docs/handoff/v1.5.3-release-record-2026-12-21.md` |
| 2026-12-21 00:40 | L0（captain，代 L4） | **v1.5.3 发版授权与抬版**：用户回复「发v1.5.3」→ `FormalPhaseApproval=GRANTED_FOR_V1.5.3_ONLY`（五项全勾）；授权记录 `docs/handoff/v1.5.3-release-record-2026-12-21.md`；csproj 抬至 1.5.3 + 新增 `release-notes/v1.5.3.md`；发布结果回填同记录 |
| 2026-12-21 00:34 | L0（captain） | **v1.5.3 修复完成（待发）**：分支 `fix/v1.5.3-20261221`：① OPEN-13 修复（`mods-packs.js` poll catch 与 check 显示候选复位 `upd.all.disabled=false`；新增 `v153-open13-poll-recovery.test.cjs` 2 条）；② 新闻超时 flaky 修复（`MinecraftNewsService.FetchCoreAsync` `.WaitAsync(timeout.Token)`；测试 `SlowContent` 支持取消令牌）；③ 迁移测试 flake 修复（`UncoveredPureLogicTests` 加入 `LocalApiService` collection，避免并行改写全局 `MirrorHelper.SelectedKey`）；④ 动效边界：reduce 动态监听、reduce 静音、冷启骨架扩展到任意目标视图（`.view:empty::before` + init 通用露出）。gates 全绿 C#1951/前端822/CSS235/v15 6/6。文档 `docs/handoff/v1.5.3-fixes-2026-12-21.md` |
| 2026-12-20 23:30 | L0（captain，代 L4） | **v1.5.2 已发布**：`main`/`tag v1.5.2` → `48fa748`（annotated tag 对象 `e9dd50d0…`）；Build run `50640070430` attempt 1 Windows 时序测试 `MinecraftNewsServiceTests.Service_TimeoutClassifiedAsTimeout` 失败 → `gh run rerun --failed` 后 attempt 2 三矩阵 success；Release run `50641131284` success（verify + release，步骤 1–21 全 success）；GitHub Release `v1.5.2`（id `490142452`，published 15:24:33Z）资产 exe 53,847,521 B sha256 `44d182ac…c7c04` / manifest.json / LICENSE；CDN `releases/v1.5.2/` uploaded=true；Gitee `update.json` 1.5.2 与 manifest 一致；`check-gitee-mirror --full` exit 0 七项全绿；独立复核（v152-release-verifier 子代理）**PASS 5/5**。证据 `docs/handoff/v1.5.2-release-record-2026-12-20.md` |
| 2026-12-20 22:49 | L0（captain） | **v1.5.2 动效补全完成并抬版**：合入 `feat/v152-complete-20261220` @ `b46bb8e` → merge `f9ec141`（N-01 灵动岛尺寸/退场/内容淡入；N-02 冷启 shimmer 骨架；N-03 字面量 token 化 222→235；N-04 清理 filter/width/top/visibility/grid 过渡、无限进度条纹、死 keyframe pillIn；N-05 嵌套确认退场 ghost；N-06 导航滑块/视图退场(Shadow DOM ghost)/Hero 萤火/主题过渡/列表 stagger/卡片 3D 倾斜/指针光晕/WebAudio 轻点击音；N-07 pg-view-in backwards）。新增 `ui/tests/v152-motion-complete.test.cjs`(7条)；gates 全绿 C#1951/前端820/CSS235/v15 6/6；运行时 coldStyleRules 2879、coldDom 313、finalElements 885、animatedInfinite 0（2轮）；ui-smoke 7/7。用户授权「做完了发v1.5.2」→ 抬版 1.5.2，见 `docs/handoff/v1.5.2-release-record-2026-12-20.md` |
| 2026-12-18 22:06 | L5（integrator，t5） | **v1.5.2 集成基线刷新 + 变更记录回写（提交 `473ea18`、`4434e20`）**：① 文档入仓提交 `473ea18`：显式 `git add` 三份交接文档原样入仓（`docs/handoff/v1.5.2-motion-audit-2026-12-18.md` 355 行、sha256 `C7CA9068…1847760E`；`docs/handoff/v1.5.2-motion-spec-2026-12-18.md` 479 行、sha256 `C895224D…61BE9FF4`；`docs/handoff/v1.5.2-motion-verification-2026-12-18.md` 184 行、sha256 `E9C92BE1…04D907`）并回写本看板；`.agent-teams/`、`.claude/`、`cindy-default-workspace/` 未入仓。② 新建干净工作树 `D:/Projects/_worktrees/pg-integrate-motion-20261218`（detached @ `473ea18`，`git status --short` 空；`ui` 文本 111 个 `w/lf`、3 个 PNG 哈希=main）跑 `node scripts/gates.cjs --baseline` **exit 0**（139s）：C# **1951 通过 / 0 失败 / 跳过 0**、前端 **813 通过 / 0 失败 / 跳过 0**（805+8）、CSS **222** token、closure **PASS**、v15 **6/6 PASS / 0 FAIL**；v15 静态实测 `scriptBytes=978,260`（余 21,740）、`cssRaw=396,231`（余 10,928）、`totalRaw=1,421,035`、`imageRaw=46,544`、`threeRaw=682,699`、`scriptCount=23`、`tokens=222`、`backdrop=6`、`nodeTests=79`；`docs/baseline.md` 记 `HEAD @ 473ea18`（生成时间 2026-12-18T14:05:32.517Z），拷回主树显式提交 `4434e20`（仅 `docs/baseline.md`，3+/3−）。日志：`D:/Projects/_worktrees/pg-integrate-motion-20261218-evidence/gates-baseline.log`、`v15-static.txt`。临时工作树已 `git worktree remove --force` 删除、目录不存在；本地 `main` 领先 `origin/main` 6 个提交，**未 push、未打 tag、未发 Release、未改版本号**；`HEAD` 相对 `5974807` 变更 11 文件（实现 6 + 文档 3 + board + baseline），`.github/workflows` 与 `dev/**` 零改动。未验证项：真实 EXE/WebView2（`verify-ui-pages-live` 未跑）与 v15 运行时 7 轮门（沿 t3/t4 边界，不在本轮集成范围） |
| 2026-12-18 22:03 | L5（integrator，t5） | **v1.5.2 UI 动效合入本地 main（未推送 / 未打 tag / 未改版本号）**：在 `main@5974807` 上 `git merge --no-ff feat/motion-v152-20261218`（tip `a32d40b`；原始 3 提交 `2cf1b8f`→`5fbb8fa`→`a32d40b` 保留为祖先）→ merge `72c688e`，ort 无冲突。实现 6 文件：`.gitattributes`（+5；`ui/** text eol=lf` + `ui/**/*.png binary`）、`ui/css/visual-overlay.css`（+45；M-01..M-05）、`ui/js/launcher.js`（+2/−1）、`ui/js/modal-host.js`（+2/−1）、新建 `ui/tests/v152-motion.test.cjs`（151 行）、`scripts/test-inventory.txt`（+1 行，nodeTests 79）。合入后主树 ui 按 .gitattributes 重新落盘：`git ls-files --eol -- ui` 文本 111 个全部 `w/lf`、`w/crlf=0`、`w/mixed=0`；3 个 PNG `-text` 且 SHA-256 与合入前逐一相同；`git write-tree` = `HEAD^{tree}` = `9eca0d89…`，工作区干净（仅余 `.agent-teams/`、`.claude/`、`cindy-default-workspace/` 未跟踪未入仓）。独立复核（ui-verifier，t4）**PASS、无阻断 finding**：Edge 探针 77 PASS / 0 FAIL / 18 INFO（V-01..V-09），干净树全量 gates exit 0（C# 1951/0/0、前端 813/0/0、CSS 222、closure PASS、v15 6/6）。详报 `docs/handoff/v1.5.2-motion-verification-2026-12-18.md`（184 行，sha256 `E9C92BE1…04D907`） |
| 2026-12-18 20:53 | L0（captain，代 L4） | **v1.5.1 已发布**：`main`/`tag v1.5.1` 指向 `2cb71a0`（annotated tag 对象 `997d2f44…`）；Build run `50293384790` attempt 1 三矩阵全 success；Release run `50294505414` success（verify + release，#1–#21 全 success）；GitHub Release `v1.5.1` published（id `487885911`，assets exe 53,843,425 B / manifest.json / LICENSE，exe sha256 `730687b9…`）；CDN `releases/v1.5.1/` uploaded=true；Gitee `update.json` version=1.5.1 与 manifest 7 字段一致；`check-gitee-mirror.mjs --full` exit 0 七项全绿；独立复核（v151-release-verifier 子代理，只读）**PASS 5/5**。证据 `docs/handoff/v1.5.1-release-record-2026-12-18.md`。已知遗留 OPEN-13 未修已披露，非阻塞 |
| 2026-12-18 20:13 | L0（captain，代 L4） | **v1.5.1 发版授权**：用户回复「授权了，发吧」→ `FormalPhaseApproval=GRANTED_FOR_V1.5.1_ONLY`，五项范围全勾（push main / tag v1.5.1 / GitHub Release / CDN releases/v1.5.1/ / Gitee update.json）。授权记录 `docs/handoff/v1.5.1-release-record-2026-12-18.md`。同时 ff-only 落地 `release-prep/v1.5.1-20261217` 到本地 main（`beec7c9`→`80e231d`，含抬版 `9ac5be8`）；发版执行结果回填同记录 |
| 2026-12-17 18:43 | L5（integrator，t6） | **v1.5.1 修复合入本地 main（未推送/未打 tag/未改版本号）**：在 `main@5f987ca` 上两次 `--no-ff` 合并通过独立复核的两车道——core `fix/v1.5.1-core-20261217`（`d4f10ff`）→ merge `01bfd09`；ui `fix/v1.5.1-ui-20261217`（`0224661`→`f931df5`）→ merge `6ef9cde`；均无冲突、原始提交保留为祖先，合并后树与 verifier 复核树 `7a5c30a` 完全一致（tree `4af7e2d0…`）。修复入 main：**BUG-01**（P1，ui，`0224661`：`modal-host.js` 决策清理槽位导出 `setDecisionCleanup/clearDecisionCleanup` + `mods-packs.js` 经 `__wire` 登记/注销 `closeDecision`，不再裸引用 `modalDecisionCleanup`；含遮罩关闭）；**BUG-05**（P2，ui，`0224661`：批量更新终态 ok/cancelled/partial 复位 `#modUpdateAll.disabled`，进行中保持 disabled）；**BUG-02**（P3，ui，`f931df5`：`SG.__test__.getOnboardingLatest` 委托 `SG.viewsRender.getOnboardingLatest()` 并浅拷贝）；**BUG-03**（P3，ui，`f931df5`：实例速览更新提示按 `dataset.inspectorId`+`dataset.modalGeneration` 守卫迟到响应、0 条隐藏清空）；**BUG-04**（P2，core+ui，`d4f10ff` core `POST /api/config` 严格校验并落盘 `selectedInstanceId`、非法/不存在 400 且原子不落盘，新增 `SelectedInstanceConfigTests` 11 条；`f931df5` ui `persistSelectedInstance` 后台串行 latest-wins 持久化、失败只 toast 不回滚本地，新增 `v151-select-instance-persist.test.cjs` 6 条）。独立复核（verifier，t5）**PASS 5/5、无 FAIL**：全量 gates @ `7a5c30a` exit 0（C# 1951/0/0、前端 805/0/0、CSS 222、closure PASS、v15 6/6）；真实 Edge ui-smoke 4/4（基线 0/4）；报告 `docs/handoff/v1.5.1-verification-2026-12-17.md`（sha256 `96f094ef…`） |
| 2026-12-17 18:45 | L5（integrator，t6） | **v1.5.1 文档入仓 + 文档订正（提交 `3abc010`）**：显式 `git add` 入仓三份交接文档（内容未改：`docs/handoff/v1.5.1-bug-inventory-2026-12-17.md` sha256 `b0fc0946…`、`docs/handoff/v1.5.1-decision-pack-2026-12-17.md` sha256 `040a8b23…`、`docs/handoff/v1.5.1-verification-2026-12-17.md` sha256 `96f094ef…`）；`docs/feature-map.md` 按 verifier DOC-01 订正必要段——§15 IA-05 改为 v1.5.1 已实施（`POST /api/config` `selectedInstanceId` + `persistSelectedInstance`；对应回归 `SelectedInstanceConfigTests` 11 条 + `v151-select-instance-persist.test.cjs` 6 条）、决策层清理归属改为 `modal-host.js` `modalKeyHandler`/槽位接口 `SG.modalHub.setDecisionCleanup/clearDecisionCleanup`（槽位 `modalDecisionCleanup`）与 `mods-packs.js` `onDecisionKey/closeDecision`、§17 `SG.modalHub` 导出与 `SG.modsPacks` 依赖补清理接口并加 v1.5.1 修复登记、行数按实测更新（`modal-host.js` 259、`mods-packs.js` 503、`launcher.js` 2,397）；`docs/open-items.md` 新增 **OPEN-13**（已知低危遗留、**未修**：verifier OBS-01——`getBatchUpdate` 轮询自身 reject 时 `poll()` catch 只写状态栏、`#modUpdateAll` 保持 disabled，再检查出候选也点不动，需关抽屉重开；captain 裁决不纳入本轮、留待下一补丁，记现象/根因行 `ui/js/mods-packs.js:243`/证据/本轮不修原因/建议处置）。未改任何业务代码/测试/门禁/版本号 |
| 2026-12-17 18:47 | L5（integrator，t6） | **v1.5.1 集成基线刷新（提交 `e754712`）**：新建干净工作树 `D:/Projects/_worktrees/pg-integrate-v151-20261217`（detached @ `3abc010`，已含两车道合并与文档订正）跑 `node scripts/gates.cjs --baseline` **exit 0**——C# **1951 通过 / 0 失败 / 跳过 0**、前端 **805 通过 / 0 失败 / 跳过 0**、CSS **222** token、closure PASS、v15 **6/6 PASS 0 FAIL**；`docs/baseline.md` 记 `HEAD @ 3abc010`（生成时间 2026-12-17T10:47:27Z；较旧基线 `5c5a228`：C# +11 = `SelectedInstanceConfigTests`，前端 +14 = v1.5.1 新回归），已从工作树拷回主树并显式提交 `e754712`（仅 `docs/baseline.md`）。原始日志 `D:/Projects/_worktrees/pg-integrate-v151-20261217-evidence/gates-baseline.log`（exit/HEAD 记录同目录 `gates-baseline.exit.txt`）。补充校验同工作树 exit 0：`gen-api-inventory --check`（135 routes）、`gen-api-reference --check`（135 routes, carried 135, fresh 0）、`check-release-consistency`（csproj=1.5.0 · 最新说明=v1.5.0.md · 最新 tag=v1.5.0，未改版本号）。`docs/open-items.md` §三基线引用同步订正为 `3abc010` / 1951·805·222；临时工作树已删除；主树相对复核树 `7a5c30a` 仅 docs 差异（dev/ui/scripts 零差异）。未 push/tag/Release；`FormalPhaseApproval` 仍 `NOT_GRANTED`，发布准备（抬版/Release notes）交 release-manager 并待 Human 另行授权 |
| 2026-12-17 17:13 | L0（captain，代 L4） | **v1.5.0 已发布**：抬版提交 `54eef89`（csproj 1.5.0）；main push `3f64f5f..91cb704`（48 提交）；Build run `50010784794` attempt 2 三矩阵全 success（attempt 1 macOS 因 hosted runner 容量排队 15 分钟被取消，`gh run rerun --failed` 后成功）；annotated tag `v1.5.0` → `91cb7043e6c23218b6b9a9551b93212e2bce3368`；Release run `50013906108` success（verify + release，21 业务步骤全 success）；GitHub Release `v1.5.0` published（`https://github.com/zhangtanze1359/Pineglow-Launcher/releases/tag/v1.5.0`，资产 exe 53,843,425 B / manifest.json / LICENSE，sha256 `ae292f04…`）；CDN `releases/v1.5.0/` `uploaded=true`；`check-gitee-mirror.mjs --full` exit 0 七项全绿（全文 SHA256 复算一致）；Gitee `update.json` version=1.5.0、CDN url、GitHub fallback 与 manifest 一致。证据：`docs/handoff/v1.5.0-release-record-2026-12-17.md`；发版后独立复核由 release-verifier 子代理执行 |
| 2026-12-17 16:26 | L0（captain） | 用户回复「授权发版」→ `FormalPhaseApproval=GRANTED_FOR_V1.5.0_ONLY`（H-1=B 二次授权），范围 push main / tag v1.5.0 / GitHub Release / CDN releases/v1.5.0/ / Gitee update.json；授权记录 `docs/handoff/v1.5.0-release-record-2026-12-17.md`。集成后 main=`a8865df`（三分支 a091178/a94c12b/3a8fdd7 已合入，工作清单 789e763 入仓，集成点 gates --baseline exit 0 数字 1940/791/222）。发版执行结果见同记录 |
| 2026-12-17 15:57 | L5（executor-docs） | A 组回写（基线 `da6e925`，分支 `docs/exec-docs-a-20261217`）：T-77 置 done（依据 `dynamic-island.test.cjs` T-77-1~7 + #12/#18 + #34；T-79 一行记录未逐项覆盖关闭开关/无事件，以测试为准；#34 证据仅存 `_worktrees/pg-t34-impl`，主仓未归档）；T-103~T-109 置 done（`32f67f5`/`4350a3e`/`7da29c5`/`5e663a4`/`d51908e`/`726beb7`/`58d8bef`，汇总卡 `96bf314`，均已核为 main 祖先）；§三删 v1.0.17 旧阻塞（只读复核本地/远端 tag 均 `642159c9871786ea44f4d123366dbfb801f726b8`、`git ls-remote --tags origin v1.0.17` exit 0、tag 树 csproj=`1.0.17`、T-18 PASS）、T-09 三段压为历史摘要、T-10 现状段改收口记录；统计行按实测 83 张（done 83 / in_progress 0）、main=`da6e925`（回写基线时点）；worktree 登记数订正为基线时点实测 28（执行树创建前）。H 组决定登记（2026-12-17，captain 按用户委托定夺）：H-2=A 追认 W-01/W-02（仅 O1/O5 eager/lazy 清单与闭包静态扫描口径），B-1 状态回写解锁（交付报告正文回写未在本卡执行）；H-3=B，W-03/W-06/W-07 保留待批不动，W-04 待 L5 核对（t6 verifier 附核对表）定性、未追认、状态回写仍 BLOCKED；H-4=A 仅静态门进 CI、运行时门维持独立命令，实施另开卡、本轮未改 workflow；H-5=A/C 方向 B 与 B4~B14 维持范围外仅登记，任何 B 项实施不派工；H-6=A OPEN-09 维持风险接受口径不变。执行者不自签验收，待独立复核 |
| 2026-12-17 15:57 | L5（executor-docs） | 基线刷新（A-5a）：在新建干净工作树 `_worktrees/pg-exec-docs-a-20261217`（基线 `da6e925`，未用有未提交改动的 `pg-ux-closeout`）跑 `node scripts/gates.cjs --baseline` exit 0——C# 1940 通过/跳过 0、前端 791、CSS 222、closure PASS、v15 6/6；数字与 `a48ac5b` 基线一致，仅记 HEAD 由 `a48ac5b`→`da6e925`（差 `c5a5fa3` 测试单行修复 + `da6e925` docs，过期警告为已知口径差，本次刷新收口）；原始日志在执行树外 `D:/Projects/_worktrees/exec-docs-gates-baseline-20261217.log`。`docs/open-items.md` 同步订正：头注保留 1 项（OPEN-09）、总览补 OPEN-11 销项行、§三验证段基线引用改绑 `da6e925` 现行值 |
| 2026-12-11 08:45 | L2 | T-27 补拍三项通过（本地注入数据，非真实账号）：① 坏 URL 降级 index0=400 / index1=502 / index2–7=200，虚线占位 + 名称保留 + 无 toast；② 8 披风横向滚动（list 853/1108，page 1280/1280），55 字超长名 title + 省略号；③ 皮肤工作室 3D（WebGL canvas 423×489）与 skin-image 64×64 回归，`/api/accounts` 字段与 T-27 前逐字段相同。运行构建 `b90441b`（exe 01:21:05），证据 `docs/evidence/2026-12-11-t27/T27-final-*`（本地，按 .gitignore 不入库）；记录 `a078ec7`；T-27 置 review |
| 2026-12-10 10:55 | L3 | T-38 复核 `feat/l2-20261210@4fce22a` FAIL（真机证据不完整）：检查/替换/撤销和决策层修复有截图；缺“取消”后状态与 `.mcmini.json` 侧车前后证据。`BatchUpdateTests` 19/19、`mod-manager.test.cjs` 4/4 通过，但不替代真机。证据 `docs/evidence/T-38-20261210-*`；T-03 退回 L2 in_progress |
| 2026-12-10 12:56 | L3 | T-40 复核 T-03 补证 PASS（有边界）：`T03c-cancel-visible/clicked/cancelled` 三态成立；初始/更新侧车 140 B `8B821C...`、180 B `A364CC...` 可复算；`T03-cancel-files.json` 24 条与截图一致。边界：原始 12 夹具已清理，批量侧车只能核清单；`T03-hashes.md` 第 69 行有笔误。测试 `BatchUpdateTests` 19/19、`mod-manager` 4/4；T-03 done |
| 2026-12-10 11:35 | L3 | T-39 复核 `feat/l2-20261210@2fd2416` PASS：六条 POST/两个 GET、zip 校验/去重、资源包/光影分目录与真机 UI 均通过；`PackManagerRoutesTests` 7/7、`pack-manager` 4/4、API inventory 111。真机 API 导入/重复/非法/缺 mcmeta/坏 shader/删除/打开目录均复验；旧 `T25-open-dir.png` 停在 game 根，已用真实 open 端点补证。证据 `docs/evidence/T-39-20261210-*`；T-25 完成 |
| 2026-12-11 01:30 | 用户 | T-27 真机口径：INACTIVE 披风接受「无徽记+数据原文」；降级、多披风/超长名、回归三档都补真机 |
| 2026-12-11 00:40 | 用户 | T-27 拍板：提供带披风的 Microsoft 账号；只显示当前选中账号；同意新增只读 cape-image，api-reference 本轮同步。L0 审完方案，放行实现 |
| 2026-12-10 17:34 | 用户 | T-27 披风预览开工，要求先出方案再动手 |
| 2026-12-10 17:28 | L0 | T-45 复核：`96b05a5` 仅 doc，`gen-api-reference --check` = 104 routes carried 104 fresh 0 exit 0，inventory 104 exit 0；置 done |
| 2026-12-10 17:20 | L0 | T-26 独立抽查：C# ExportScriptTests 4/4、node 6/6、inventory 104 exit 0、证据 bat sha 127B6D97 与回执一致；置 done。边界：WebView2 下载需手动保存、Unix chmod 未验、api-reference 未同步（开 T-45） |
| 2026-12-10 16:28 | 用户 | T-26 导出启动脚本改交 L3，board 置 in_progress |
| 2026-12-10 16:22 | L3 | T-44：T-02 PASS（有边界）四态/取消无半成品/重试/4.12 GB 同目录协调门均核；T-04 PASS 无回归。T-02、T-44 置 done。边界：共享目录仅 L2 README 转述、重试未复跑、二进制为源码推断 |
| 2026-12-10 15:20 | L2 | T-02/T-04 提交 `e59ed2d`：四态可见可重试、取消无半成品、按实际游戏目录协调启动（4GB 备份中启动等待 50.04s；同目录另一实例等 17.53s）；T-04 修 fmtPlayTime 注释；门禁 C# 1618/前端 562/CSS 133/closure；开 T-44 复核 |
| 2026-12-10 15:02 | L3 | T-43 PASS（有边界）：成功/取消/超时/partial 四态与 API/磁盘双向对得上；取消停在批次中途、重试确被执行；大体量 3.3 GB 触发 timeout 并保留窗口。缺 running 截图、error 态与共享目录证据，T-02 仍 in_progress；T-43 置 done |
| 2026-12-10 14:42 | L0 | 检测到 T02 新证据（success toast/newbin，14:22 后），已唤醒 L3 派 T-43 复核 |
| 2026-12-10 14:22 | L3 | T-42：T-04 PASS（四种情况真机、修复后同实例重试至主菜单并正常退出，有边界）；T-02 FAIL（真机全程 autoBackupOnExit=False，四态零证据）。T-04/T-42 置 done，T-02 保持 in_progress |
| 2026-12-10 14:02 | L0 | 按新证据触发 T-42：L2 未提交（HEAD 2fd2416，13 文件），证据 `T04-restart-home/file-crash/exit-suggestion`（13:56–13:59）；已短唤醒 L3 并派复核 |
| 2026-12-10 13:08 | L2 | T-41 修正完成：`T03-hashes.md:69` 改为 01–03 三个独立侧车哈希，04–12 仍同哈希；L2 转 T-02/T-04 |
| 2026-12-10 13:02 | L3 | T-40 PASS（附边界）：取消三态与 jar/侧车哈希链可复核；`T03-hashes.md:69` 把 01–03 侧车写成同一哈希，与 JSON 不符，属文档错误；开 T-41 给 L2 修正。T-03 与 T-40 置 done |
| 2026-12-10 11:52 | L2 | T-03 补证完成：取消 12 夹具（已应用 3、其余未动）与 jar/侧车三段哈希（初始→更新→撤销逐字回初）；证据 T03c-*.png、T03-hashes.md、T03-cancel-files.json；开 T-40 复核 |
| 2026-12-10 11:36 | L3 | T-39 PASS：111 路由、PackManagerRoutesTests 7/7、pack-manager 4/4、真机 import/delete/open 两端点均验；L2 的 open-dir 截图停在游戏根目录属证据卫生问题，已重验。T-25 置 done |
| 2026-12-10 11:15 | L2 | T-25 完成到 review：`2fd2416`（14 文件 +1020/-11，工作树 clean），六条 POST + 两个 GET、zip 校验/去重/压缩炸弹防护，前端两分栏；真机 WebView2 导入/删除/打开目录已验；四门 C# 1609/前端 559/CSS 133/closure；新增 T-39 复核 |
| 2026-12-10 11:02 | L3 | T-38 FAIL：`4fce22a` UI 修复有效，但 T-03 真机证据缺「取消」（开始前/首项中）与「侧车 `.mcmini.json` 与 jar 同步替换/撤销」；检查/替换/撤销已有真机证据。BatchUpdateTests 19/19、mod-manager 4/4 仅作支持 |
| 2026-12-10 08:30 | L2 | T-03 真机重跑完成并修 UI 缺陷：`4fce22a`（3 文件 +39/-7，工作树 clean），WebView2 + Modrinth 实下载；开 T-38 给 L3 复核 |
| 2026-12-10 08:20 | L3 | T-37c 真宿主复核 `5021ee8` PASS：真实 Windows/WebView2 中，拖 `.jar` 进入 `#modWorkspace` 出现绿色虚线描边；移出消失；再进入恢复；松手 `3→4 Mod`，新增 `T37c-drag-mod.jar`（260 B），API `modsCount=4`、落盘 SHA-256 与 fixture 一致。证据 `docs/evidence/T-37c-20261210-*`；未改 L2 分支 |
| 2026-12-10 08:20 | L3 | T-37c PASS：`5021ee8` 真机 WebView2 下描边出现、拖出消失、再拖回重现，松手导入 3→4；证据 `T-37c-20261210-README.md`。T-37 置 done，T-24 的真实 UI 边界销项 |
| 2026-12-10 08:02 | L2 | T-37c 修复提交 `5021ee8`（2 文件 +21/-5）：dragover 用 Files 兜底判 .jar 加 `mod-drop-active`，移出清除；真机 WebView2 已见描边出现/消失/导入成功（3 Mods）。C# 因 MSB4018 未重跑（仅改 UI JS，上一条 3d1745f 为 1602/0/0） |
| 2026-12-10 07:35 | L3 | T-37b 真宿主复核 `3d1745f`：文件选择 PASS（`T37b-file-mod.jar` 0→1 Mod，API/落盘哈希一致）；拖拽导入 PASS（`T37b-drag-mod.jar` 1→2 Mod，出现导入提示，API/落盘一致，全局整合包遮罩不再拦截）；但真实拖拽悬停未观察到 `mod-drop-active` 描边，视觉项 FAIL。证据 `docs/evidence/T-37b-20261210-*`；未改 L2 分支 |
| 2026-12-10 06:05 | L3 | T-37 真宿主验收 `df91c11`：文件选择导入 PASS（`T37-test-mod.jar` 0→1 Mod，API 返回 modId/418 B，落盘 SHA-256 与 fixture 一致）；拖拽 `.jar` FAIL（全局 `drop-overlay` 显示“松开以导入整合包”、抽屉被压暗、`mod-drop-active` 未出现、无新增 Mod；拖拽后 API 仍 1 Mod）。根因 `launcher.js:4225` 对所有拖拽显示 `drop-overlay`，`figma.css:782` `z-index:9999;pointer-events:all` 截走 `mod-workspace` 的 dragover/drop。T-37 done（FAIL），T-24 回退 in_progress；证据 `docs/evidence/T-37-20261210-*` |
| 2026-12-10 07:35 | L3 | T-37b：功能 PASS（文件选择 0→1、拖拽 1→2，API/落盘哈希一致，全局遮罩不再拦截）；但真实拖拽悬停无 `mod-drop-active` 描边，视觉项 FAIL。证据 `T-37b-20261210-README.md`；待 L2 查 dragover 的 hasJar 与 dragleave 清 class |
| 2026-12-10 06:30 | L2 | T-37 拖拽修复提交 `3d1745f`：`hasJar` 识别 `application/java-archive` 与文件名，抽屉打开时全局遮罩不抢事件；同步 CSS 与 mod-manager 测试；已发 L3 二次真机验收 |
| 2026-12-10 06:12 | L3 | T-37 真机结果：文件选择 PASS（导入成功、哈希一致）；拖拽 FAIL（全局 `drop-overlay` 拦截 `.jar`，`mod-drop-active` 未出现，松手未导入）。根因 `launcher.js:4225-4242` 全局 dragenter + `figma.css:782-788` z-index 9999；修复后需真机重验 |
| 2026-12-10 06:02 | 用户 | 开 T-37 真宿主 UI 验收：重点验 WebView2 下拖拽导入与文件选择 |
| 2026-12-10 05:58 | L3 | T-36 二次复核 `df91c11`：LocalModImport 9/9（`../evil.txt` `/evil.txt` 两条 Theory 均断言非 200/错误含非法路径/无落盘）、file-recovery 11/11、mod-manager 2/2、四门 C# 1602/前端 553/CSS 133/closure exit 0、`gen-api-inventory --check` OK 105 routes。CSS `mod-drop-active` 只描边不改布局；真实浏览器拖拽仍未验。T-24 技术 PASS 附该边界；证据 `docs/evidence/T-36-20261210-*` |
| 2026-12-10 05:36 | L3 | T-35 复核 `feat/l2-20261210@6ffb637`：定向 30/30（LocalModImport 7/7）、file-recovery 13/13、四门 C# 1600/前端 553/CSS 133/closure exit 0；`gen-api-inventory --check` exit 1（缺 T-02 重试退出后备份、T-24 导入本地 Mod）。T-24 功能 PASS 但有缺口：7 条中路径穿越只测请求 fileName；UI 仅静态接线，`mod-drop-active` 无 CSS。T-24 不置 done，建议补 API 清单 + zip 条目路径测试 + 真 UI 验收。证据 `docs/evidence/T-35-20261210-*` |
| 2026-12-10 05:20 | L5 | T-18 PASS：tag 本地/远端均 `642159c`（轻量 tag），tag 树 csproj 1.0.17、`release-notes/v1.0.17.md` 存在；A2 run `48394074325` headSha `642159c`、verify/release 均 success；Release exe 53,597,667 B / sha256 `9ae788b1…`；CDN 全文同 sha、ETag `61decb23…`；Gitee update.json 六字段与 Release manifest 全同；`check-release-consistency` exit 0、`check-gitee-mirror --full` exit 0；证据 `0331857`（`verify/t18-20261210`） |
| 2026-12-10 05:15 | L3 | T-34 复核 `feat/l2-20261210@dd492ff`：定向 86/86、前端 8/8、四门 1593/551/133/closure exit 0。T-01 PASS（附浏览器点击级未验）；T-02 FAIL（取消入口/真退出链未做）；T-03 FAIL（未复验 Modrinth 真机全流程）；T-04 FAIL（无真宿主启动与文件修复场景）。证据 `docs/evidence/T-34-20261210-*` |
| 2026-12-10 05:58 | L3 | T-36 PASS：API 清单 105 路由 exit 0、jar 路径 Theory 9/9、CSS 静态核过、测试迁移 11+2 全过；四门 C# 1602/前端 553/CSS 133/closure exit 0。T-24 技术 PASS，真实 WebView2 未验，开 T-37 |
| 2026-12-10 05:50 | L2 | T-24 四项补完：`df91c11`（API 清单 105 路由 --check exit 0；jar 内 `../evil.txt`/`/evil.txt` Theory 9/9；`mod-drop-active` CSS；两条测试迁至 `mod-manager.test.cjs`）；四门 C# 1602/前端 553/CSS 133/closure exit 0 |
| 2026-12-10 05:40 | L3 | T-35 结论：T-24 后端 PASS（定向 30/30、file-recovery 13/13、四门 exit 0），但 `gen-api-inventory --check` exit 1（缺 T-02/T-24 两条 POST 登记）、zip 条目路径穿越无用例、UI 仅静态且 `mod-drop-active` 无 CSS；T-24 转 in_progress 待补，T-35 置 done |
| 2026-12-10 05:32 | L2 | 解释 T-24 中 `file-recovery.test.cjs` +26 行：该文件本是 Mod 抽屉静态接线测试归属地，新增 modImportBtn/accept=.jar/drop 静态扫描与 live importLocalMod URL/请求体断言，未改原用例 |
| 2026-12-10 05:28 | L2 | T-24 完成到 review（`6ffb637`：本地 .jar 导入 + 结构校验/去重/原子写入，7 条新用例；四门 C# 1600/前端 553/CSS 133/closure）；UI 仅静态接线；新增 T-35 给 L3 独立复核 |
| 2026-12-10 05:22 | L5 | T-18 PASS：tag=642159c、csproj=1.0.17、notes 存在；run 48394074325 两 job success；consistency exit 0；--full 六项/七项全绿；Release/CDN/Gitee 四方 sha 一致。证据 `docs/evidence/2026-12-10-t18.md`（`0331857`，已合并 `22bb0cc`）。T-09 随之转 done |
| 2026-12-10 05:16 | L3 | T-34 结论：T-01 PASS（附注：缺浏览器点击级验证）；T-02/T-03/T-04 FAIL（缺真宿主退出链/取消入口、未重跑 Modrinth 真机、缺文件修复与真实启动）。L0 将 T-01 转 done，其余三张退回 L2 补交付 |
| 2026-12-10 05:10 | L0 | T-31 3/3 收口：`8113633` 用 seam 做 `Delete_ConcurrentDownloadAfterGateRelease_LeavesNoActiveTaskOrFiles`，1/1 通过；相关类 28/28、前端 550/550，exit 0；T-31/T-33 置 done |
| 2026-12-10 05:05 | L2 | T-01~T-04 完成到 review（`a3eb7fd`/`49808a5`/`48660a9`/`dd492ff`，分支 feat/l2-20261210@dd492ff；四门 C# 1593/前端 551/CSS 133/closure；T-02 取消入口与真游戏退出链未做、T-04 真游戏启动未验）；T-33 seam 已在 `4d71a16` |
| 2026-12-10 04:50 | 用户 | 依据 L5 独立复核 PASS，T-11/T-12/T-17 三张全部转 done；T-11 保留「testhost 令牌末环未捕获」残余注明 |
| 2026-12-10 04:47 | L0 | A2 完成：run 48394074325 attempt 2 success，tag=642159c，重建产物与旧版字节一致（sha 仍 9ae788b1…），CDN 已重传；T-09 转 review，T-18 开跑 |
| 2026-12-10 04:45 | L0 | 修复看板表格错列与统计（T-17~T-31 曾因替换切断行、统计停在上版）；重建 28 张卡表 |
| 2026-12-10 04:45 | L5 | T-32 PASS：`verify/l6-20261210` 基于 `ebcac64` 独立复核；定向 29/29、全量 1582/1582（0 失败 0 跳过，exit 0）；T-17 分支 50（不含临时复核分支）、tag 18、bundle 330,121,455 B / `git bundle verify` 351 refs exit 0；证据提交 `e200127` |
| 2026-12-10 04:36 | L3 | T-31 2/3：409 三状态 10/10、中文 filename* 2/2、相关类合计 27/27 exit 0（`b35b2ef`）；并发竞态缺测试缝，待 T-33 |
| 2026-12-10 04:34 | L6 | T-11/T-12/T-17 完成到 review（`e4f583c` 代码、`ebcac64` 证据）；L0 核过提交、工作树、分支 50、tag 18、bundle 330,121,455 B |
| 2026-12-10 04:30 | L0 | L3 关闭 build server 后，工作树成功移到 `.cindy-worktrees/l3-20261210`；T-16 证据随迁 |
| 2026-12-10 04:26 | L3 | T-16 PASS（C# 24/24、路由/守卫 32/32、前端 34/34、inventory 550/550），附 3 个覆盖缺口；T-05 blocked（仓库全部 refs 无 ThemeStudio 源码）、T-06 blocked（仍进程级静态 _host，未实现多宿主） |
| 2026-12-10 04:21 | L4 | T-09 A2 执行完成：tag→642159c，run 48394074325 success，重建产物与旧版字节一致（sha 仍 9ae788b1…）；consistency exit 0、`--full` 7/7；证据 commit `5598249`（分支 `release/l4-20261210`，未推送） |
| 2026-12-10 04:20 | L1 | T-15/T-07/T-08 完成并提交 `2f717dc`；L0 已合并为 `4c4179e`，卡号重排为 T-24～T-29，并清理重复的 l1 worktree |
| 2026-12-10 04:18 | L2 | 确认新工作树 `.cindy-worktrees/l2-20261210` 可写，从 T-01 开工 |
| 2026-12-10 04:16 | L5 | T-14 PASS（`cebaa2c`：C# 1582/0、前端 550、CSS 133、closure PASS，baseline 刷到 7fd101d）；T-13 PASS（人工核对三平台口径）。证据 `docs/evidence/2026-12-10-l5-gates.md` |
| 2026-12-10 04:12 | 用户 | 选定 A2：tag 指回 642159c，接受 release workflow 重建并复核；L4 已授权执行 |
| 2026-12-10 04:02 | L0 | L2 反馈 `_worktrees/` 写入被目录授权拒绝（其权限模式为 `auto`）；已把 l1/l2/l4/l6 移到仓库内 `.cindy-worktrees/`。l3/l5 为 `bypassPermissions`，可写原路径且目录被自身占用，保留不动 |
| 2026-12-10 03:50 | L0 | 建立本看板；建 6 条车道 worktree（`main@7fd101d`）；初版 17 张任务卡 |
| 2026-12-10 03:52 | L0 | 第一轮六条分工卡已下发（均返 `queued`，但队列清空、历史无记录，判定未落库） |
| 2026-12-10 03:55–03:57 | L0 | 逐条重发并核对落库；六条会话均已进入 `running`（L2 03:55:38，其余 03:56:51）；12 份回执原文存 `.cindy/coordination/receipts/` |
| 2026-12-10 03:58 | L4 | T-09 只读核对完成；修复方案 A/B/C 与影响面写入看板，等待用户批准（未执行 tag/Release 变更） |
| 2026-12-10 04:00 | L4 | T-10 核对：竞态修复后仅 1 次发版，当前 update.json 与 v1.0.17 清单一致；标 `blocked`，待第二次发版 |
| 2026-12-10 04:05 | L4 | 补 T-09 执行子路径 A1/A2、B/C 前置与回滚点（只读；未执行 tag/Release/版本号变更） |
| 2026-12-10 14:16 | L3 | T-42 复核（快照 14:15）：T-02 FAIL（两实例 `autoBackupOnExit=False`，无四态/取消/重试真机证据；实现与前端 9/9 只证明代码路径）；T-04 PASS（有边界）：Java 缺失/版本缺失/文件修复/同实例重试到主菜单四段齐，latest.log 14:09:01→14:10:10 正常 Stopping；边界=改动未提交无 sha、噪声截图、`PrelaunchIssueCodes` 无独立“版本不符”码（与 Java 缺失共用引导弹窗）。证据 `docs/evidence/T-42-20261210-*`；顺带修复被合并的 T-40/T-42 行与多余空行 |
| 2026-12-10 14:57 | L3 | T-43 复核 PASS（有边界）：T-02 四态齐——ok/cancelled/timeout/partial 四张截图与 `/api/game-status`、备份 zip 数量三方对账一致；取消停在 10 个中的第 4/第 5 个，重试真实执行两次（取消后补齐 10 份、partial 后 exitEventId=0→ok=3）。边界：无 running 态截图、无 error 态、重试成功 toast 未拍、改动未提交无 sha、三张 `T02-success-toast*` 无 toast、L2 未更新书面记录；T-02 仍缺共享目录边界，保持 in_progress。证据 `docs/evidence/T-43-20261210-*` |
| 2026-12-10 16:13 | L3 | T-44 复核 PASS（有边界）：`e59ed2d` 的 T-02 四态文案与代码逐字一致、取消无半成品（`.partial`=0、150 个 zip 全部可读）、重试可用、4 GB 同目录门有独立时间线（15:03:32→15:04:24 写 4.12 GB，游戏 15:04:27 才起，晚于备份 3 秒）；单测 18/18 + 前端 11/11 在独立工作树重跑。T-04 PASS。边界：四态截图早于 15:02 二进制、共享目录 17.53s 与 50.04s 无原始输出（50.04s 靠时间线佐证）、无 running/error 态、全量门禁未重跑；另提醒清理 `backups` 26.78 GB 与 10×400 MB 夹具。证据 `docs/evidence/T-44-20261210-*` |
| 2026-12-10 22:05 | L3 | T-26 导出启动脚本（W1）实现完成，提交 `ccf8cc5`（`test/l3-20261210`，10 文件，未推送）：复用 `ExportScriptAsync` 并改 `.partial` 原子写；新路由 `GET /api/instances/{id}/export-script`（404/409 version_missing/409 online_account/409 java_unavailable/400 export_failed）；前端菜单项按账号模式置灰并给原因。验证：服务层+路由 7/7、路由守卫 29/29、全量 node 556/0、API 清单 104 exit 0；真机离线 200（427 B，`attachment; filename="a-…bat"`）在线 409；界面两张截图（置灰+原因 / 可点），真实点击后下载管道收到 427 B，SHA-256 与 API 产物一致。边界：WebView2 下载确认栏需用户点「保存」（与既有导出实例同路径）；Unix chmod 未验；`docs/api-reference.md` 未同步 104 条。属 L3 自实现自证，T-26 置 review，待 L0/他人独立复核。证据 `docs/evidence/T-26-20261210-*` |
| 2026-12-10 22:26 | L3 | T-45 完成：`docs/api-reference.md` 由 `scripts/gen-api-reference.cjs` 重生成，§二端点表 104 条（新增 `GET /api/instances/{p2}/export-script`，用途写明离线限定与 409 码），§三口径 101→104；`gen-api-reference --check` 与 `gen-api-inventory --check` 均 exit 0。提交 `96b05a5`（`test/l3-20261210`，未推送）。T-45 置 review |
| 2026-12-11 00:15 | L0 | T-45 抽查通过：\gen-api-reference --check\ 与 \gen-api-inventory --check\ 均 exit 0，文档口径 104 一致；T-45 置 done |
| 2026-12-11 00:33 | L0 | 用户授权的本地集成：`feat/l2-20261210` → `main` 合并提交 `c6c2522`（32 文件 +3257/−54，未推送）；`.cindy/project-knowledge/architecture.md` 与 `terms.md` 依据改到 `main@c6c2522`（`ce711e8`）。开 T-46 交 L5：在 `_worktrees/pg-l5-baseline-ce711e8` 跑四道门并刷基线（旧基线 `712c316` 的 1573 条已失效）。inventory 562 / closure 已由本会话预跑通过，C# 全量待 L5 |
| 2026-12-11 00:46 | L0 | 用户授权推送：本地 `main` 领先 `origin/main` 83 个提交、且 `origin/main` 是 `main` 祖先（可 fast-forward，无需 force）；开 T-47 交 L4 执行 `git push origin main`，明确不动 18 个本地 tag、不触发 Release、不改 CDN/update.json |
| 2026-12-11 00:34（本机时钟，早于上条 L0 的 00:46 戳，属会话间时钟偏差） | L4 | T-47 完成并置 review：`git push origin main` 输出 `18b56e3..629853b  main -> main`（exit 0，本地实际领先 84 个提交，比开卡时多一个）。验证：`git ls-remote origin main` = `629853b30529aa2da8beaef822f1d44ba351d589` 与本地 HEAD 相同；`git fetch origin main` 后 `rev-list --left-right --count origin/main...main` = `0	0`。未推 tag（仍 18 个本地 tag）、未 force、未触发 Release、未动 CDN/update.json/版本号 |
| 2026-12-11 01:05 | L5 | T-46 复验：**四道门未全绿，按规则未刷基线、无提交**。C# 失败 1 / 通过 1617 / 跳过 0 / 总计 1618（1 m 30 s），失败用例 `InstanceExportRouteTests.Export_ExistingInstance_ReturnsReadableMcmArchive`（`InstancePackTests.cs:496`，`Assert.Equal` Collections differ：Expected `[]`、Actual 残留一个 `pineglow-export-*.mcm`）；前端 562 / CSS 133 / closure PASS。两次全量跑均复现同一行，单跑该用例 1/1 通过且 TEMP 无残留，判定为「断言快照早于服务端 finally 删除」的时序竞态，非永久泄漏。`docs/baseline.md` 仍停 `712c316`。证据 `_worktrees/pg-l5-baseline-ce711e8/docs/evidence/2026-12-11-t46*.{md,log}`。T-46 置 blocked（原卡要求置 review，但红线无交付可审，改记 blocked 待 L2 修测试时序） |
| T-57 | AI 测试静态 seam 并行互污：三个类共用 `SendWithRetryOverrideForTest` 且无 [Collection] | build | done | 三个类串行隔离（或 seam 改注入），加防回归断言；全量连跑 2 次绿，不删用例/不放宽断言 | T-30 门禁发现 |
| T-58 | 多宿主收口（qa P1/P2/P3）：① Port/health/Origin 已绑当前 host `8d97eb7`；② P2 磁盘缓存/MirrorHelper 留 T-59；③ T-57 守卫已收紧 | build | done | ① 多 host 生产入口的端口/health/Origin 正确；② 磁盘缓存与单例按 host 或明确文档化边界；③ 守卫覆盖已知文件与串行属性 | qa 复核 64796fb |
| T-59 | 多宿主 P2 收口：新闻/图片磁盘缓存按 host 根、MirrorHelper.SelectedKey 按 host | build | done | 两 host 新闻/下载源不互覆盖；缓存目录随 host 依赖根；`8284807` 合入 `d745d1c`，新增 5 条隔离测试，全量 1733/1733 | qa 复核 P2 |
| 2026-12-13 03:10 | L0 | T-62 真机验收完成（5dbbbe9）：创建/冷启恢复/哈希三方/损坏回退全过；F1 会话卡死、F2 首入竞态转 T-63，F3/F4/F5 纸面订正；T-05 三卡收口 |
| T-64 | 26.4 渲染兼容：26.4+Vulkan 默认/Iris 提示 Prefer OpenGL、崩溃一键切 OpenGL（代改 options.txt）、图形设置跟随原版 options | build | done | 后端 `9ac4321` + 前端接线 T-72 `8e8b615` 均已合入（`119b7db`）；30 条后端新测、5 例前端测试；全量 1764 | 市场调研 12-12 |
| T-65 | Java 版本不足提示：已装 Java < 目标要求（如 26.4 需 25）时提示更新/自动更新 | build | done | `java.too-old` 软提示+install-required-java 动作，自动下载正确主版本并 pin 实例（T-28手选不变）；`0d2d96e` 合入 `dfe64aa`，新增10条、全量 1774/1774；端点成功路径未做真实下载集成测（诚实标注） | 市场调研 12-09 |
| T-66 | 加载器可用性一览：按游戏版本标注各加载器当前状态，RC/快照同等展示 | ui | done | 前端 `dc61e3e` + 后端聚合端点 T-73 `983e8a2` 均已合入（清单 126）；五加载器三态、单源隔离、OptiFine 官网清单、Stable 对齐 | 市场调研 12-10 |
| T-67 | UI 基底审计：daisyUI 引入方式（类名/token/圆角碰撞）、Lucide 本地化与离线兜底；结论前不改三层 CSS | ui | done | 审计 `6f5fea0` 已合入：daisyUI 整库不引入仅借片段；Lucide 本地子集；圆角单基底 10px；字体保留系统栈；框架保留纯HTML（Lead 裁定，见 phase 方案 §7） | UI 清单 v4 |
| T-68 | UpdateApplyScriptPathTests 两条在真实启动器进程下假失败：改用唯一镜像名（仿 pgt54blk*），不依赖本机进程状态 | build | done | 关掉用户进程也能稳定绿；本机有人开启动器时不因镜像名被占而红 | T-63 全量 1726/2 |
| 2026-12-13 03:55 | L0 | T-63 前端完成合入 `8d90a48`（真因是 onThemeChanged→goTo 误销毁抽屉闭包，非 fetch 挂起；_req 15s 超时、F2 竞态修复，前端 615）；CI 仅 ThemeFramingTests 在 Ubuntu 红，交 build 修探针读逻辑 |
| 2026-12-13 04:15 | L0 | T-63 收口：前后端修复合入，四门两次 1728/615/133/closure；基线刷到 f233193（提交 9f3015a）并推送；F1/F2 真鼠标复验由 qa 补证 |
| 2026-12-13 04:05 | L0 | ThemeFraming+T-68 完成合入 `9b5f53c`：Linux 分包读/断连重连、唯一镜像名；本机定向 10/10；qa 复验 F1/F2、L5 刷基线 |
| 2026-12-13 13:13 | L0 | v1.2.0 发布完成（attempt 2）：tag 2a8d649、exe 53,691,873 B sha c95a15bf…；CDN 200 ETag 673f8a04…；Gitee 1.2.0 同 sha；consistency/mirror --full exit 0 |
| T-69 | 下一阶段（UI 质量与交互）：按 phase-ui-quality-v1.3 方案排期 T-67→T-59→T-64→T-65→T-66→视觉收敛→交互打磨批 | ui/build | done | 六项全部完成并合入 main（最新 `cd0b203`）；余收尾：L5 全量四门+刷基线、qa 终验；发版另行授权 | docs/design/phase-ui-quality-v1.3.md |
| T-76 | 玻璃与简约基底（批A）：玻璃三档 token+不透明回退、阴影两级、间距阶梯、去线条首轮 | ui | done | css-tokens绿（新增token登记）、backdrop≤6、真机前后对比无掉帧 | docs/design/ui-premium-glass-v1.4.md |
| T-77 | 灵动岛（批B）：顶部悬浮胶囊，下载/启动运行/更新/备份/提示五场景+优先级与关闭开关 | ui | done | 五场景截图、关闭开关生效、无事件不打扰、前端全量不降；依据：`dynamic-island.test.cjs` T-77-1~7（五场景 T-77-3、无事件直接隐藏淡出 T-77-4、关闭开关移除 DOM T-77-6）随前端门复跑；#12+#18 落地与 L-02 修复（`78e8d78`/`209fcc6`）；#34 真机下载收起 36px/展开 384px/通知态不重叠 23/23（证据仅存 `_worktrees/pg-t34-impl`，主仓未归档；`T-12/交付说明.md`、`batch-e/after` 截图同为 gitignored 未入库证据，仅存主工作区磁盘，转引见交付报告 §2.4）；T-79 仅一行对账记录未逐项覆盖关闭/无事件两项，以前述测试为准（见变更记录 2026-12-17）；五场景真机仅下载+通知态，启动/更新/备份以测试覆盖（G10 边界） | 同上 §4 |
| T-78 | 细节打磨（批C）：焦点/悬浮统一、按钮输入框质感、图标线宽1.6、深浅对比复核 | ui | done | 视觉抽查项逐项过 | 同上 §5 |
| T-79 | 视觉终验（批D）：qa真机抽查玻璃档位/灵动岛/动效开关/对比度/掉帧 | qa | done | 对账记录，Lead裁定 | 同上 §6 |
| T-72 | T-64 前端接线：启动检查 fix-graphics-api 动作按钮、诊断抽屉一键切 OpenGL（graphicsApi 字段）、i18n 新键与前端测试 | ui | done | 启动检查与诊断抽屉双入口接线（fixPath 白名单校验、POST无body）；`8e8b615` 合入 `119b7db`，inventory 632、css/closure 绿 | T-64 后端 `9ac4321` |
| T-74 | 交互打磨批：T-65 的 javaTooOld 动作渲染与 i18n 双键补齐；统一加载/错误/空态与危险确认（下载/日志/设置抽屉）；长列表与日志性能抽查 | ui | done | `c84d80f` 合入 `cd0b203`：Java一键安装前端接线、慢操作统一、空态/危险确认对齐；合并树三门复验 inventory 638 PASS | phase-ui-quality-v1.3 §3 |
| T-75 | 诊断抽屉图形按钮不可达修复：后端 graphicsApi 在26.4+Default/Vulkan时不依赖exitCode返回canFix，前端透传最近退出码 | build/ui | done | 双侧已合入（后端 `ef1492c`、前端 `0fff83e`→`fc5b56c`，inventory 641）；qa 复验④通过（`fc5b56c` 全新隔离构建）：抽屉按钮出现、点击后仅改一行+.bak逐字节一致+复查零警告；证据 T-75复验-2026-12-13 | T-69 终验④ |
| T-73 | 加载器可用性后端：聚合端点 GET /api/loaders/availability（五加载器三态+单源隔离+缓存）、OptiFine 清单接入、Forge/NeoForge Stable 修正 | build | done | GET /api/loaders/availability（五源并发+单源隔离+4分钟缓存）、OptiFine 官网清单接入、Stable 标签判定；`983e8a2` 合入 `c31f0f8`，新增18条；主线复验全量 1793/1793 | T-66 前端 `dc61e3e` |
| T-70 | 主题 token 漂移修复：后端 DeriveTokens 补齐至与前端预览 69 token 同口径，移除 --input-bg/--log-bg 死键，预览=应用=冷启逐字一致 | build | done | 后端扩至 72 键与前端白名单对齐（4 个 bg 键由前端补、backgroundUrl 分离，Lead 裁定保持）；`143773e` 合入 `d0a7e2e`，主题组 29/29、全量 1734/1734 | T-67 审计 §2.3 |
| T-71 | 视觉收敛批：圆角单基底 10px 梯队、字号7档/字重3档、字体死声明清理、backdrop-filter 压减、Lucide 本地子集 icons.js | ui | done | 三批合入 `1e059ba`：圆角 240 字面量清零、backdrop 28→3、字体统一系统栈字号7档字重3档、icons.js 本地子集+守卫；inventory 619、css-tokens 131 token PASS、closure PASS | T-67 审计 §3-§6 |
| 2026-12-15 01:45 | L0 | 新增发版前视觉升级：方案 docs/design/ui-premium-glass-v1.4.md，开 T-76（玻璃基底）/T-77（灵动岛）/T-78（细节）/T-79（视觉终验） |
| 2026-12-15 13:25 | L0 | v1.4.0 发布完成：run 49466873225 success；tag 3c14370；exe 53,786,081 B sha 2d053e51…；CDN 200 ETag 90edc765…；Gitee 1.4.0 同 sha；consistency/mirror --full exit 0（Gitee raw 首次读有短暂缓存，缓存穿透后一致） |
| 2026-12-15 09:30 | L0 | 全量修复批 T-81~T-95 全部完成并合入 main@843adf2；全量 1859/1859、三门绿；交 qa 统一验收 |
| 2026-12-15 07:55 | L0 | v1.3.0 发布完成：run 49422609196 success；tag 01ad122；exe 53,741,025 B sha 5ab72ae7…；CDN 200 ETag b94563a3…；Gitee 1.3.0 同 sha；consistency/mirror --full exit 0 |
| 2026-12-13 13:30 | L0 | 下一阶段方案定稿：`docs/design/phase-ui-quality-v1.3.md`（审计先行→T-59/T-64/T-65/T-66→视觉与交互打磨）；开 T-69 伞卡 |
| 2026-12-13 04:35 | L0 | Gitee 清单恢复：sync run 49021692437 POST 重建 1.1.1 并读回（sha d10ae57d…），mirror 并发竞态已由 concurrency 组（c445ec6）堵住；v1.2.0 待 COS 充值后 rerun |
| 2026-12-13 04:25 | L0 | v1.2.0 Release 失败：COS 账户欠费 HTTP 451（存量 v1.1.x 读不受影响）；下游无资产不回滚、tag 保留；已手动恢复 Gitee 1.1.1 清单 run 49021692437；充值+加 concurrency 后 rerun |
| 2026-12-13 04:20 | L0 | v1.2.0 抬版并触发发版：csproj 1.2.0、`release-notes/v1.2.0.md`，基线记 cfa1a88（`2a8d649`），annotated tag v1.2.0 推送，Release run 49020536976 在跑；T-64/T-65/T-66 未进本版 |
| 2026-12-13 03:30 | L0 | T-63 后端完成：`a2d487f` 合入 `1175c70`；framing 回归/F4/F5/F3 订正；T-59 方案已出；本地 2 红为真实进程占镜像名，开 T-68 |
| 2026-12-13 03:45 | L0 | T-63 开修（ui F1/F2 + build 查 framing/订正 F3-F5）；T-59 先出方案 |
| 2026-12-13 03:30 | L0 | 并入 UI 设计清单（roadmap §8.6）：纯 HTML 栈，daisyUI 审计 T-67，React 栈不引入 |
| 2026-12-13 03:20 | L0 | 并入市场调研合集到 roadmap §八；开 T-64（26.4 渲染）、T-65（Java 不足提示）、T-66（加载器一览） |
| 2026-12-12 22:45 | L0 | T-60 后端完成：`3fc39ed` 合入 `5dbbbe9`；7 路由 116→123、27 条新用例、全量 1723；L5 跑四门，qa 准备 T-62 真机 |
| 2026-12-12 22:35 | L0 | T-61 前端完成：`7437f61` 合入 `c43a518` 并推送；前端 612/612、CSS 133、closure 绿；后端 T-60 进行中 |
| 2026-12-12 22:20 | L0 | T-05 实现开工：后端 T-60（build）、前端 T-61（ui）并行，L3 验收 T-62 待实现合入 |
| 2026-12-12 21:48 | L0 | T-58 完成：`8d97eb7` 合入 `4d61cd0`；Port/health/Origin 绑 host、守卫收紧；CI 48980419346 success；P2 开 T-59 |
| 2026-12-12 19:55 | L0 | T-58 开工（P1 Port/health/Origin、P3 守卫、P2 评估），截止 21:15 |
| 2026-12-12 19:45 | L0 | qa 复核 T-30②/T-57：PASS（有边界），定向 6/6、全量 1696；P1/P2/P3 开 T-58 收口 |
| 2026-12-12 19:30 | L0 | T-57 完成：`fa4dbb0` 合入 `64796fb`，三个 seam 类并入 LocalApiService 串行集合 + 2 条守卫；四门三次全量 1696/602/133/closure；基线刷到 64796fb（提交 18c00ff）并推送 |
| 2026-12-12 19:10 | L0 | T-30 完成：步② `0eb3d78` 合入 `8edb90c`；AsyncLocal 绑 host + News 三服务按 host + 双 host 真 HTTP 隔离；1694/1694、四门绿 |
| 2026-12-12 18:55 | L0 | a5b6ef4 首跑 C# 2 红（AI 静态 seam 并行互污），定向/两次全量复绿；不开偶发例外，开 T-57 交 build 修隔离，基线等最终 main |
| 2026-12-12 18:45 | L0 | T-05 设计定稿：`docs/design/theme-studio-v1.2.md`（233 行，含 §9 API 契约）合入 `5f6d408`；MVP=8 语义色+本地图+冷启恢复，实现待派卡 |
| 2026-12-12 18:15 | L0 | T-30 步①合入 main `a5b6ef4`（1692/1692），L5 跑门禁刷基线；步②交 build、T-05 设计交 product，夜间自动盯梢 |
| 2026-12-12 18:00 | L0 | T-30 拆两步开工：① 域注册表 ② 下载任务按 host 实例化；owner build，状态 in_progress |
| 2026-12-12 17:42 | L0 | T-29 完成：`309df82` 合入 `be65c81`；四门 C# 1689/前端 602/CSS 133/closure 绿；基线刷到 be65c81（提交 98d945c）并推送 |
| 2026-12-12 02:15 | L0 | T-29 开工（2026-12-12），ui 承接只读 tail + 日志查看页 |
| 2026-12-12 02:05 | L0 | T-53 完成：`8fddcb5` 新增 TestPortAllocator，四个夹具统一；合入 main `77084ec` 并推送 |
| 2026-12-12 01:45 | L0 | T-53 开工（2026-12-12），build 承接 |
| 2026-12-12 01:35 | L0 | v1.2 近期排期：T-53（build）第 1、T-29（ui）第 2，均转 planned；T-05/T-30 留 backlog |
| 2026-12-12 01:20 | L0 | blocked 清零：T-06 转 T-30 销项（done）；T-05/T-29 顺延 v1.2 转 backlog，owner 改 TBD |
| 2026-12-12 00:45 | L0 | T-56 收口：205f47a 上 3 个 build.yml run 全 success（folder-mode/apply-script 均绿）；Unix 改 /proc 扫描，Windows 1670 不降 |
| 2026-12-11 23:45 | L0 | T-56 确认复现：main@78c2cdc run 48804695485 在 Ubuntu 红 4 条——folder-mode 两条 400 + T-54 两条 cmd.exe 缺失；补 owner/验收并交 build |
| 2026-12-11 23:16 | L0 | v1.1.1 发布完成：tag 78c2cdc、run 48804702303 success（verify/release）；exe 53,638,625 B sha d10ae57d…；CDN 200 ETag a4b73902…；Gitee 1.1.1 同 sha；consistency/mirror --full exit 0。T-10 两次发版验证收口；T-51/T-52/T-54 done；开 T-56 记 Linux CI 偶发 |
| 2026-12-11 22:30 | L0 | 合并 v1.1.1 收尾：cdcf5d5（T-51/T-52/T-54）+ 1059b45（UI 收尾）；交 L5 四门，先不刷 baseline |
| 2026-12-11 10:05 | L0 | 推送 main fcc4848..5f513b6（docs）；开 T-54/T-51/T-52 交 build，T-52 前端与 T-29 清理、T-27 mock 修正交 ui，按 v1.1.1 收尾 |
| 2026-12-11 09:52 | L0 | v1.1.0 Release 完成：run 48690730432 success（verify/release 均 success）；tag fcc4848、csproj 1.1.0、notes 在；Release exe 53,634,529 B sha256 c2cb88ce…；CDN 200 ETag 91701af5…；Gitee update.json 1.1.0 同 sha；consistency exit 0；mirror --full 七项 exit 0。T-55 done |
| 2026-12-11 09:31 | L0 | 用户授权发版：main 推送 b47096b..fcc4848；annotated tag v1.1.0 推送；Release run 48690730432 触发。开 T-55 交 release 监控复核 |
| 2026-12-11 09:05 | L0 | T-27 合入 main `956e23a`（API 115 路由）；L5 四门两次 exit 0（C# 1660/1660、前端 584、CSS 133、closure），`--baseline` 提交 `8741d27` 记 main@956e23a；main ahead 39，未推送。开 T-54（update-apply 测试超时保护） |
| 2026-12-11 03:40 | qa | 合并后复核 PASS：44c8c44 四门复跑与 baseline 逐项一致（1630/567/133/closure）；44c8c44..68cba9f 仅 board+baseline；无夹带。环境：C 盘仅 72MB，disk.low-space 会误红 JavaLocator 两例，TEMP 指 D 后 16/16 |
| 2026-12-11 03:32 | L5 | main@44c8c44 四门两次 exit 0（C# 1630/1630、前端 567、CSS 133、closure）；`--baseline` 提交 `f3c859f` 仅 docs/baseline.md，记 main@44c8c44；未推送，main ahead 23。T-46/T-48 置 done |
| 2026-12-11 03:18 | qa | T-50 PASS：新探测有判别力，集成 95f20dc 全量 3×1630/1630；边界：另三个自建 harness 仍旧逻辑，开 T-53 |
| 2026-12-11 03:10 | L0 | 建集成分支 integ/t48-t50@95f20dc：合入 T-48（e55fe98）、T-28（f701ebb）、T-50（a1a4e1c）；不计 board 冲突（以 Lead 版为准）。交 L5 跑四门、qa 复核 T-50 |
| 2026-12-11 02:50 | qa | T-49 PASS：T-28 六项全过（9 次真机对话框、6 条 API 探针、干净 main 对照证实端口竞态）；观察 A 空 body 500、C settings 校验不一致，开 T-51/T-52；T-28/T-49 置 done |
| 2026-12-11 02:35 | gates | e55fe98 四门 exit1：C# 1617/1618，唯一红是 `VersionDeleteRouteTests` 的 harness listener 起不来（端口 52741），非断言；父提交 5d25653 同因失败，单跑均过 → 与 T-48 无关。T-48 两个目标全量均 Pass。开 T-50 修端口竞态 |
| 2026-12-11 02:28 | build | T-28 补强 `f701ebb`：javaw.exe 直选用例（兄弟 java.exe 探针、保存 javaw 路径），9/9；分支 head 更新，仍待 T-49 |
| 2026-12-11 02:20 | build | T-28 完成 `5f3c277`：pick-java 路由 + 原生选择器 + 主版本/可执行校验 + 按实例保存；定向 C# 8/8、前端 5/5、inventory 567；声称 C# 全量 1 红为基线端口竞态，待 qa 复核 |
| 2026-12-11 02:05 | 用户 | W3 拍板方案 A：保留 T-28 手选 Java，裁 T-29 日志查看器（顺延 v1.2）；T-29 标 blocked，T-28 交 Orca build 开工 |
| 2026-12-11 01:12 | L0 | 按 L5 的 T-46 结论开 T-48 交 L2（工作树 `.cindy-worktrees/l2-ci-red-20261211`，分支 `fix/l2-ci-red-20261211`，基线 `b46c8ad`）：导出用例改为有界轮询等文件消失（不删断言）、文件锁用例平台感知（Linux 换真正能阻止删除的手段或断言该平台真实行为）、确认 `catch {}` 是否需要日志；修完由 L5 在 `pg-l5-baseline-ce711e8` 重跑四道门并刷基线。更正：本会话 00:52 对导出残留的判断（“真实临时文件泄漏”）被 L5 证据推翻，实为断言快于服务端 `finally` 的时序竞态 |

## 五、Orca 团队（2026-12-11 组建）

Team id：`pv9p99ec1903fz4gijvlr76v`（session 级协同，Lead = b8c10456）。
Worker 权限：`bypassPermissions`；每人独立 worktree，均从 `main` 切出。

| 车道 | label | 角色 | worker_id | worktree |
|---|---|---|---|---|
| L1 | `product` | 产品/路线 | `ur9b2tqulvl3tk2pvj4x3jcv` | `.cindy-worktrees/tranquil-galileo` |
| L2 | `build` | 功能实现 | `lj68yjpguanvbq83c1aneg1c` | `.cindy-worktrees/wise-edison` |
| UI | `ui` | UI/前端 | `gyblgklh9p1af5g08w0o04mk` | `.cindy-worktrees/sturdy-kepler` |
| L3 | `qa` | 质量/复核 | `vzsepljoiow8uw84ss7b8plf` | `.cindy-worktrees/witty-mendel` |
| L4 | `release` | 发布/更新链 | `ivttpy3ctxwikr1gvtv3y4qo` | `.cindy-worktrees/humble-knuth` |
| L5 | `gates` | 门禁/证据 | `kzk0d3n4exy0av3ywyrk9a52` | `.cindy-worktrees/elegant-hopper` |

规则：首轮只做只读侦察/方案，不改代码；等 Lead 派卡。旧 6 条临时会话在 T-27 收尾后归档，不再新派活。

## 六、v1.5 UI/UX 全面革新（2026-12-15 起）

用户指令：UI 整体再革新 + 交互逻辑优化；先对标优秀启动器产品并制定方案；可加人手；产品级质量、高稳定、性能优化、轻量。

| 卡 | 目标 | owner | 状态 | 验收 |
|---|---|---|---|---|
| T-103 | 对标研究：优秀启动器产品设计与交互逻辑 | product | done | 对标报告 + 可落地 Keep/Borrow/Avoid + 优先级建议；交付 `32f67f5`（独立复核通过） |
| T-104 | 现状视觉体检 + 新视觉语言方案 + 核心页 mockup | ui | done | 体检清单 + token/组件规范 + ≥4 页高保真 mockup PNG；交付 `4350a3e`（独立复核通过） |
| T-105 | 交互逻辑/前端架构审计 + 轻量/性能改造方案 | build | done | 缺陷清单（文件行号）+ P0/P1 重构方案 + 性能目标；交付 `7da29c5`（独立复核通过） |
| T-106 | 性能/稳定性/可访问性基线 + 革新验收门设计 | qa | done | 量化基线（体积/节点/耗时/错误）+ 自动验收门方案；交付 `5e663a4`（独立复核通过） |
| T-107 | 门禁约束清单 + 风险 | gates | done | token/backdrop/icon/selector/inventory 约束与放宽口；交付 `d51908e`（独立复核通过） |
| T-108 | 第二视觉方向：设计语言、动效与组件规范 + mockup | design | done | 独立概念稿 + 组件/动效规范；交付 `726beb7`（独立复核通过） |
| T-109 | 性能与轻量专项预研（冷启/资源/渲染） | perf | done | 热点定位 + 实验数据 + 优化清单；交付 `58d8bef`（独立复核通过） |

阶段 1 只做只读审计/设计稿，不改 ui/** 业务代码；Lead 汇总成总方案并先给用户看 mockup，批准后分批实施。注记（2026-12-17 回写）：上列七卡 + 汇总卡总方案（`96bf314`）已收口，后续实施 #10~#36 见 `docs/handoff/v1.5-overhaul-delivery-2026-12-16.md` §2.1。
