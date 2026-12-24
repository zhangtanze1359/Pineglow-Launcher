# 主流 Minecraft 启动器全景研究报告

> **调研时点：2026-12-23（Asia/Hong_Kong）｜取证窗口 20:07–20:53 UTC+8**
> **团队：** AgentTeams `mc-launcher-study` — research-synthesist（landscape，t1）、codebase-onboarding-engineer（architect，t2）、product-manager（product，t3）、evidence-collector（verifier，t4）；captain 整合。
> **证据基线：** 4 份底稿 + 独立复核 83 条断言（confirmed 60 / corrected 14 / unverified 9）。本报告已吸收全部修正；t1/t2/t3 原文作为工作底稿保留，未逐句回改，冲突处以本报告与 [独立审计报告](t4-independent-audit.md) 为准。
> **性质：** 公开资料与固定 commit 的静态源码研究；未安装运行任何启动器，未做性能、可用性或满意度实测。

---

## 0. 一页结论

### 0.1 三个直接回答

| 问题 | 本报告结论（截至取证时点） | 置信度与限定 |
|---|---|---|
| **最热门（第三方桌面）** | **Prism Launcher**。公开代理指标综合第一：11,462 stars；GitHub 非元数据资产下载约 **1,489 万次**；近一年 15 个 Release（含预发布；官方称 12.0.0 是 2026 年第三个 **major release**）；12.0.0 于 2026-12-01 发布。 | **中高，仅公开代理指标**。star、下载、发布数不是用户数或满意度；快照后计数仍会小幅上涨。 |
| **最好用** | **不存在单一客观赢家，按场景判断**：Modrinth 生态/整合包重度玩家 → **Modrinth App**；开源可控、多实例/整合包管理 → **Prism Launcher**；中文 Windows、仍要“下载游戏 + 管理加载器/Mod”全功能 → **HMCL**；PCL2 交互打磨仍有口碑，但其 App 已不再提供 MC 下载。 | **研究员判断（unverified as fact）**：来自功能事实、官方文档、issue/视频方向性信号，无实机对照与满意度抽样。 |
| **用的人最多** | 含官方时：**Minecraft 官方启动器结构性最大**（默认分发渠道；无公开 MAU，属推断）。第三方可量化的 **GitHub 非元数据累计下载事件**第一是 **Prism**，但不是唯一用户数。中国区 HMCL、PCL2 同处头部有强信号；精确座次与绝对用户数 **unknown**。 | 官方：推断；第三方下载第一：可复现；中国用户排名：无公开数据。**不得写成“Prism 用户最多”或“HMCL 用户最多”。** |

补充：**Modrinth App 是头部第三方中 2026 年产品迭代/功能发布最密集的挑战者**（近 90 天 19 个版本、一年 116 个；Spark Universe 归属；共享实例/服务器直连/设置同步/沙箱等连续上线）。但无用户/下载时间序列，**不能写“用户增长第一”**；按发布数量，新秀 Axolotl 近 90 天 34 个、5 个月 121 个更高，但基数小（1,031 stars、非元数据下载 75,458）。

### 0.2 一线对标与观察位

| 层 | 产品 | 用法 |
|---|---|---|
| **核心对标 4 个** | **Prism Launcher、Modrinth App、HMCL、PCL2** | Prism 学工程完整性与多实例；Modrinth 学持久化作业/CAS/诊断；HMCL 学默认值、镜像与事务式实例；PCL2 学交互打磨、更新验签与反馈，**不学其停止下载**。 |
| **观察位** | **BakaXL 4.0、XMCL、Axolotl Launcher** | BakaXL 看社区/社交差异化但状态口径冲突；XMCL 看 MIT 开源多实例；Axolotl 看新秀发布速度与口碑风险。 |
| **历史/垂直参照** | MultiMC、ATLauncher、GDLauncher（旧版/Carbon）、FTB App | MultiMC 是 Prism 精神源头且 2026-11 宣布重启；ATL 看老牌包中心与直白架构；GD 看下载续传/进程对账与许可/商业叙事教训；FTB 看生态绑定。 |
| **不参与桌面排名** | Official Launcher（独立维度）、Fold Craft Launcher / Zalith Launcher 2（Android）、Lunar Client（游戏客户端） | 官方是结构性默认渠道；Android 两个下载量高但不与 win-x64 桌面直接竞争；Lunar 是自带启动器的修改版客户端。 |
| **风险对象，不进短名单** | TLauncher | 官网自述含广告、闭源、账密登录、较广的数据收集；spyware/挖矿指控未核实，不写成事实。 |

### 0.3 十条最值得带走的设计原则

> 以下是多个产品反复出现、由本报告归纳的**设计机制**，不是统计证明的留存因果。

1. **默认值替用户做对，专家选项全可覆盖**：Java 自动检测/自动下载、内存推荐值、最新正式版、无实例直接“开始游戏”（HMCL/Prism/GD/官方）。
2. **实例是隔离、可复制、可理解的一等对象**：Prism/ATL/GD 独立实例，HMCL 版本隔离可配；新实例默认安全，模板/共享是显式例外。
3. **异步工作要有名字和对象，而不是匿名进度条**：HMCL 任务标题带实例/整合包/文件名；PCL 修过更新打断下载；Modrinth Update all 跨页签。
4. **安装/更新是状态机与事务，不是一串文件操作**：Modrinth `InstallJob`；HMCL Draft→Snapshot；Prism `LaunchTask` 链；GD SQLite 持久化活动下载。
5. **失败要给出下一步，而不是只给日志**：HMCL 崩溃 zip + 二分法；Modrinth Troubleshooting + 脱敏诊断包；GD 令牌过期给两个动作。
6. **可逆操作与恢复点是信任底座**：取消更新不得毁原实例；Mod“禁用而不删除”；实例复制/模板风险明示；保留上一可用版本。
7. **离线/弱网和身份分层**：本地档案、微软许可、第三方验证、可选社区账号分开；本地已装内容能离线单人启动，不被新闻/更新/云功能阻塞。
8. **生态深度决定“装得到”，导入广度决定“迁得走”**：Modrinth 深做自家生态；Prism/HMCL/GD/ATL 用多平台、`.mrpack`、zip、MultiMC 导入补广度。
9. **镜像与网络策略透明、可核验、按域回退**：展示实际命中源与失败原因；不能让“选了官方却请求另一源”成为黑盒。
10. **可信分发是产品面**：签名、清单验签、原子切换、回退、SHA-256、可复现构建、支持矩阵单一来源；不能把“让用户关闭安全软件”当成功路径。

### 0.4 硬边界（用户校正）：PCL2 停止下载不照搬

- **PCL2 停止提供 MC 下载是它自身被举报后被迫的产品收缩**，不是可供借鉴的设计趋势，不适用于松光，也不是行业必然或普遍合规要求。公开一手 Release 只能证实其自述“为遵守相关法律法规”；“被举报后被迫”的背景来自委托方/用户校正，审计未独立取得举报或监管原始文书。
- **本报告不把“不再提供下载 / 移除安装链路”列为对松光的建议。松光继续保留完整的版本下载、安装、加载器安装与修复能力。** PCL 只贡献交互、验签更新、可复制反馈等经验；它的被动收缩仅作该产品自身的事实记录。

---

## 1. 市场格局与使用度证据

### 1.1 候选池与公开代理指标

下列数字为 t1 主快照（2026-12-23 20:07–20:22）；独立重取（20:39–20:52）只出现小幅向上漂移，例如 Prism 非元数据下载 14,885,980 → 14,886,561，GD 旧版总下载 47,814,795 → 47,814,829。排名与量级不变。

| 产品 | 定位 | 技术形态 / 许可 | 最新版本（日期） | Stars | GitHub 非元数据下载（累计） | 近 90 天 / 一年 Release | 本报告定位 |
|---|---|---|---|---:|---:|---|---|
| **Prism Launcher** | 开源多实例/整合包标杆 | C++23 + Qt6；GPL-3.0（含 Apache-2.0 部分） | 12.0.0（2026-12-01） | 11,462 | **14,885,980** | 3 / 15 | 公开代理第一，核心架构对标 |
| **Modrinth App** | Modrinth 内容平台一体化 | Tauri 2 + Rust + Vue 3；`apps/app`、`packages/app-lib` 包级 GPL-3.0-only，仓库 API 为 NOASSERTION | v0.25.1（2026-12-21） | 2,623（monorepo） | 1,108,643 | 19 / 116 | 头部中迭代最密集挑战者 |
| **HMCL** | 中文全功能开源 | Java 17+ / JavaFX；源码头 GPL-3.0-or-later WITH AdditionRef-HMCL（附加条款全文未验证） | 稳定 v3.17.3（2026-11-27）；预览 v3.18.0.370（2026-12-09） | 11,279 | 1,495,888 | 16 / 78 | 国产头部、全功能对标 |
| **PCL2** | 高打磨中文单窗口派 | Windows；源码可见但自定义《PCL 分发有限许可》/非 OSI；GitHub API NOASSERTION | 2.99.2.0（2026-12-20） | 10,116 | 0（91 个 Release 均无资产，不代表无分发） | 5 / 23 | 交互/更新参考；下载事件见 §0.4 |
| **BakaXL** | 二次元/社区联机差异化 | 仓库为门户/发布/问题跟踪，核心不完全开源，无 SPDX | 4.0.4（2026-12-19）；4.0.0 正式发布 12-07 | 569 | 15,050 | 23 / 44 | 观察位；版本状态口径冲突 |
| **ATLauncher** | 老牌整合包中心 | Java 8 / Swing+FlatLaf；GPL-3.0 | v3.4.43.1（2026-12-15） | 867 | 144,046 | 3 / 9 | 老牌稳态，产品与源码参照 |
| **GDLauncher 旧版** | 早期一键整合包 | Electron/JS；GPL-3.0；2026-08-21 归档 | v1.1.30（2023-01-29） | 1,188 | 4,399,185（剔除元数据后） | 0 / 0 | 已退出主线；历史下载口径陷阱典型 |
| **GDLauncher Carbon** | GD 重写版 | Electron/SolidJS + Rust 后端；**BUSL-1.1**（非 OSI，四年后转 GPLv3）；GitHub API NOASSERTION | 无 tag/Release；官网 CDN 文件 2.0.40（日期 unknown） | 249 | 0（仅 GitHub） | 0 / 0 | 仅作架构对照，不做代码借用来源 |
| **Minecraft 官方启动器** | 全家桶分发中枢 | 闭源；Win/macOS/Linux | 官方渠道未取到启动器版本号；社区 Wiki 二手记 3.47.2（Beta 12-15 / Release 12-17） | — | — | — | 默认渠道、结构性最大（推断）；游戏版本 26.4.1（2026-12-17）由官方 piston manifest 确认 |
| **XMCL** | 现代 UX 开源多实例 | Voxelum；MIT | v0.77.3（2026-12-20） | 1,748 | 3,307,248（另有元数据 760,077） | 11 / 53 | 开源观察位 |
| **Axolotl Launcher** | 2026 新秀 | 桌面包 GPL-3.0-only；仓库 REUSE 多许可混合，API NOASSERTION | v1.11.6（2026-12-18） | 1,031 | 75,438（另有元数据 182,502＝70.75%） | 34 / 121（建仓 2026-07-13） | 发布高频、基数小；长期稳定性 unknown |
| **MultiMC** | 多实例开创者/Prism 源头 | 混合许可 Apache-2.0/MS-PL + 附加条款；API NOASSERTION | GitHub 最新 0.6.14（2021-12-09）；官网 0.7.0 公告 2023-02-03；2026-11-15 宣布重启 | 4,709 | 45,409 | 0 / 0 | 历史/治理参照，功能仍在追赶 |
| **FTB App** | FTB 官方整合包客户端 | Electron；LGPL-2.1（前端） | v1.30.0（2026-06-26） | 129 | 0 | 90d 0；**不要用“近一年 51”作节奏** | 生态垂直参照；发布数据异常见 §1.2 |
| **FCL / Zalith Launcher 2** | Android 头部启动器 | FCL：GPL-3.0；Zalith2：GPL-3.0 | FCL 1.3.5.4（12-22）；Zalith2 2.9.3（12-12） | 5,435 / 2,483 | 9,993,118 / 4,127,642 | 20/79；12/52 | 移动端另一赛道，下载量与桌面不可直接混排 |

**Reading notes**

- 上表“非元数据”已剔除 `.yml`、`.blockmap`、`.zsync`、`.sha256`、`.txt`、`.json`、`.sig`、mapping 等更新/校验元数据资产；它们会被更新器频繁拉取，不是安装包下载。GDLauncher 旧版原始总下载 **47,814,829** 中元数据 **43,415,642（90.80%）**；Axolotl 原始 257,961 中元数据 182,503（70.75%）。
- 下载主渠道不在 GitHub 时，GitHub 数字只是下限：Modrinth App 主分发在自家渠道，HMCL 稳定版官网指向网盘，PCL/BakaXL/FTB 等也不能用 GitHub 资产衡量全部用户；官方、GD Carbon 无公开代码仓下载。
- ATLauncher 官网统计（快照 19,718,180，重取 19,718,221）与 GitHub 144k 是不同口径，**不可与 Prism 混排**。官网称过去 24h 总游戏时长 1,737h，折算平均约 72.4 人在线（假设统计覆盖全体且均匀，仅是派生量，不是 MAU/DAU）；它提醒“历史累计下载大 ≠ 当代活跃”。
- FTB App 的“近一年 51 个 Release”是 GitHub `published_at` 被批量放的假象：51 条中 50 条发布时间同为 2026-04-08，而 `created_at` 显示 v1.29.2 建于 2025-12-02 等。**不得当作真实发布节奏。**
- 许可证列不混同于 GitHub API：Prism/HMCL/ATL/GD 旧版/XMCL/FTB/FCL/Zalith2 为 API 原生 SPDX；Modrinth、GD Carbon、MultiMC、Axolotl、PCL、BakaXL 在 API 为 NOASSERTION/null，表中为按 LICENSE/包级文件归纳。非法律意见；BUSL、PCL 自定义、MultiMC 混合条款均非 OSI 开源。

### 1.2 中国市场与口碑信号（只作方向性证据）

- **HMCL 与 PCL2 同处国产头部**有强信号：两者 star 均约 1 万，B 站 HMCL 教程 BV1x94y1g7cB 快照 166 万+播放；HMCL 在 V2EX 少量帖中被称“启动更快、功能更直观”。但中国用户大量经官网/网盘/QQ 群/爱发电分发，GitHub 数据系统性低估，**精确排名与真实用户数 unknown**。BakaXL 4.0 官方 B 站发布视频约 3.76 万播放，讨论度回升但下载/star 体量仍小；把它写成“中国第三”没有数据依据，应降为观察位。
- **Axolotl** 官网自述免费无广告、非 Modrinth 官方、国内镜像、离线模式、DoH、亮暗/OLED 主题；官方视频/社区热度高。B 站自选评论有“功能太多显臃肿、下载/更新/加载慢”的负向信号，但其中一条引文重取未复现，只作弱信号，不能当系统满意度。
- **英文社区覆盖缺口**：Reddit 本次 403/限流为零样本；`web_search` 返回 401；YouTube 只能拿标题/累计播放、拿不到发布日期与正文（机器人校验拦截）；B 站字幕需登录未取，V2EX 样本小且旧。因此本报告的“口碑”多为官方自述、issue 反应、B 站标题/少量热评与 V2EX 小样本；**不是满意度调查**。
- 2026-12 B 站出现“PCL2 完美复活/恢复全部功能”的非官方视频，与官方 GitHub 仍停下载的事实并存，疑似借焦虑引流/二次打包，本报告未下载验证，不建议使用。

### 1.3 2026 年改变格局的关键动态

1. **PCL2 2.99 系列（2026-10-20 / 12-05 / 12-20）**：2.99.0.0 官方称“为遵守相关法律法规，PCL 不再提供 MC 下载功能”；2.99.1.0 为更新/CDN 加 ECDSA 验签、增量失败回退完整包、旧版不再收更新提醒；2.99.2.0 主要新增地图下载与社区资源简介翻译，同时修更新中断下载、切版本覆盖 Mod 列表、查看输出导致崩溃等多项问题。官方仓库已重定向到 [Meloong-Git/PCL](https://github.com/Meloong-Git/PCL)，README 称包含“大部分源代码”，但采用自定义《PCL 分发有限许可》，不是标准开源。**事件边界见 §0.4。**
2. **Modrinth App 加快迭代**：2026-06-15 加入 Spark Universe；v0.25.0（12-18）新增 Troubleshooting 页、Copy content list、自动脱敏 Export debug info、分组/Update all；v0.25.1（12-21）快速修复。是头部挑战者，不是已证明的用户增长冠军。
3. **BakaXL 4.0 发布但口径冲突**：GitHub 4.0.4（12-19）元数据 `prerelease=false`、Release 正文自标“正式版 / Stable Channel”；同时 README 路线图写 4.0.0-Bunny 抢先体验，v4 帮助首页警告“早期预览…请勿作为主要游戏启动器”。成熟度未实测，不单方定性。
4. **MultiMC 重启**（2026-11-15 “A new start”）：新构建/更新器、三档通道、主题、ARM64/Qt6 计划；作者承认单 Mod 安装、整合包更新、更多平台尤其 CurseForge 仍待补齐。
5. **Axolotl 崛起**：2026-07-13 建仓，到取证日 121 个 Release、1,031 stars、75,458 非元数据下载；发布频率与关注度亮眼，但 5 个月产品长期稳定性 unknown。
6. **GDLauncher 两代并存**：旧仓 2026-08-21 归档；Carbon README 仍称 alpha/Discord-only，官网公开下载 2.0.40、docs 称已 feature-parity；官网写无广告/无付费档，2022 博客却宣布广告/订阅计划；当前实际是否展示广告未实测。实际 LICENSE 是 BUSL-1.1，不是 2022 博客拟议的 custom EULA。

### 1.4 风险案例：TLauncher 的可核实事实与未核实指控

- **已核实（官网自述）**：[tlauncher.org](https://tlauncher.org/en/) 页脚写软件含广告、版权方 TLauncher Inc.（塞舌尔地址）、当前版本 2.9319、闭源。隐私政策写收集软件唯一 UID、硬件/GPU/CPU、游戏加载/加入事件、推荐服务器跳转，使用 Yandex Metrika，列广告合作方（Yahoo/Google/OpenX/Yandex/Lijit 等）；即使关闭“发送匿名统计”，仍会发送运行事实。所谓 licensed account 登录要求把邮箱密码直接发到开发者服务器（加密传输），不是 OAuth。
- **未核实**：spyware/广告注入/挖矿等社区指控未取得杀毒厂商原始报告、司法或监管文书，**不得写成事实**。仅据官方自述的广告+数据收集+非 OAuth 账密登录+闭源组合，已足以不推荐、不进入短名单、不作为松光借鉴对象。

---

## 2. 整体架构：五个开源实现的共同骨架与差异

五个源码级项目（HMCL v3.17.3、Prism 12.0.0、Modrinth App v0.25.1、ATLauncher v3.4.43.1、GDLauncher Carbon develop）共享一条大骨架：

```
UI（JavaFX / Qt Widgets / Swing / Vue / SolidJS）
   ↓ 命令/事件
应用服务与编排（任务、安装器、启动控制器、账户、Java 管理）
   ↓
领域模型（实例/版本/加载器补丁/账户/下载计划）
   ↓
基础设施（网络/镜像/校验、文件系统与锁、进程/日志、数据库/配置、生命周期）
   ↓
Minecraft JVM 子进程
```

真正的架构差异不在 UI 框架，而在 **状态放哪、怎样保证写入不毁数据、下载如何调度、启动如何分步**：

| 维度 | HMCL 3.17.3 | Prism 12.0.0 | Modrinth App 0.25.1 | ATLauncher 3.4.43.1 | GDLauncher Carbon（develop） |
|---|---|---|---|---|---|
| 基线与许可 | `b8119648`；GPL-3.0-or-later WITH AdditionRef-HMCL | `9e44e925`；GPL-3.0（含 Apache-2.0 部分） | `40db6f53`；apps/app 与 app-lib 包级 GPL-3.0-only | `fea28a18`；GPL-3.0 | `68a3c6c5`；**BUSL-1.1 非 OSI**，仅对照 |
| 技术栈 | Java 17+（推荐 21）JavaFX，Gradle 多模块 | C++23、Qt6 Widgets 6.8+、CMake | Rust `theseus_gui`（Tauri 2）+ Vue3/TS/Vite/Tailwind + Rust `theseus` app-lib | Java 8 目标、Swing + FlatLaf 3.5.4、OkHttp | Electron ow-electron 44 + SolidJS/Kobalte；独立 Rust `carbon_app`（tokio/axum/rspc/rusqlite） |
| 核心分层 | UI/服务 `HMCL` + 领域/基础设施 `HMCLCore` + `HMCLBoot`/helper jar | Qt UI、Application 组合根、LaunchController/MinecraftInstance/PackProfile、net/tasks/meta/modplatform/java/updater | Vue 前端 → Tauri commands/events → app-lib `api/install/launcher/state/util` + sandbox 等支撑包 | GUI → 全局 `managers/*` → `data/*` 与超大 `Instance`/`InstanceInstaller` → `network`/`mclauncher` | Electron 壳只做窗口/更新；Rust 后端经本地 HTTP/rspc WS 暴露强类型 API 给前端；基础设施拆成 carbon_net/repos/platforms 等 crates |
| 实例/状态模型 | `versions/<id>` + `inheritsFrom`/patches；隔离 ALWAYS/MODDED 默认/NEVER；`config/*.json` + `.hmcl` | 每实例独立目录，`instance.cfg`、`mmc-pack.json`、`patches/`、`minecraft/`、`natives/`；全局 INI 兼容 MultiMC/PolyMC | SQLite（WAL、busy_timeout 30s、60 迁移）为状态真源；`profiles/` + 共享 metadata + CAS `store/` | 每实例 `<base>/instances/<dir>/`，`instance.json` + 游戏目录；共享 libraries/assets/runtimes；`configs/ATLauncher.json` | `instance.json` + SQLite（WAL）；共享 libraries/assets/natives；每实例操作锁 + pidfile 运行状态 |
| 写入/并发一致性 | 独占 Draft：`AtomicReference` CAS 只允许一个活动草稿；`commit()` 发布不可变 Snapshot；失败 abort | `LaunchTask` 步骤状态机；`LocalPeer` 单实例；每实例 `m_launchProcess` 互斥 | `InstallJob` 持久状态机，最多 3 并发安装；实例/目标锁、进程互斥、`store.lock` 进程锁 | 全局 `Launcher.minecraftLaunched` 布尔，同时只允许一个游戏运行 | 每实例操作锁；pidfile 启动对账接管孤儿游戏进程；运行时生命周期锁；DB 快照读 |
| 下载并发与重试 | 默认 `min(4×CPU,64)`（上限 64）；`FetchTask` 每候选默认最多 **6 次总尝试（1 初始+5 重试）**；多候选链 | 默认并发 6；整体失败任务最多重排 2 轮（404 不重排）；429 按 `10×2^retryCount` 秒退避、读 `Retry-After`、超 60s 或重试计数>4 失败 | Minecraft 下载并发 8；fetch **最多 3 次总尝试（1 初始+2 重试，常量 FETCH_ATTEMPTS=2）**；镜像回退；全局 API 限流窗口 | `DownloadPool` 默认固定池 8；`downloadRec` 最多 **3 次总尝试（1 初始+2 重试）**；外层超时递归另有静态可疑点（见 §3.4） | 单次下载独立任务，批量并发由 `DownloadOptions.concurrency(n)` 指定；下载器本身不重试，上层/外部 daedalus 未完全验证 |
| 断点续传 | **支持**：`Range` + `If-Range`，缓存 ETag/Last-Modified，处理 416 | `net/Request` 路径未检出 Range；`HttpMetaCache` ETag/MD5 校验缓存 | `packages/app-lib/src` 未检出 HTTP Range；作业级排队/恢复/回滚/ContentStore 恢复存在 | **不支持**：重试先删文件再整包重下；无 Range 请求头 | **明确支持**：`Range: bytes=start-` + `Content-Range` 对齐，SQLite `active_downloads` 跨重启持久化 |
| 校验/缓存 | 流式摘要 + SHA-1 库缓存；jar 自校验 SHA-512/RSA（`SHA512withRSA`） | `ChecksumValidator` MD5/SHA + `HttpMetaCache` ETag | 流式 SHA-1/SHA-512，ContentStore 哈希去重与复用，staging/recover | 按长度识别 MD5/SHA-1/SHA-256/SHA-512/murmur fingerprint + ETag 缓存 | 库 SHA-1（`carbon_net::Checksum::Sha1`）；下载器本身不校验；完整文件校验依赖上游未全验证 |
| 加载器/组件 | 独立 `InstallTask`：Forge/NeoForge/Fabric/Quilt/LiteLoader/OptiFine/Cleanroom/LegacyFabric 等；manifest 补丁重建 | 自建 meta 服务驱动组件；选 uid+version，`ComponentUpdateTask` 解析依赖；本仓未检出 Forge/NeoForge processors（推断服务端生成，未验证） | `install` 流水线含 `RunningLoaderProcessors` 阶段；mrpack/整合包与内容管理 | `InstanceInstaller` + loaders 继承体系；多平台 pack 适配 | `managers/minecraft/{forge,neoforge,fabric,quilt}` + daedalus 合并 + processors |
| 启动方式 | `DefaultLauncher.generateCommandLine` 直接拼 JVM/classpath/游戏参数；`ManagedProcess` + StreamPump；pre/post 命令 | `LaunchController` → `LaunchTask` 步骤链；`LauncherPartLaunch` 经 stdin 把 launch script 交给 **NewLaunch.jar** 的 EntryPoint，StandardLauncher 用 `MethodHandle.invokeExact` 调主类 | `theseus.jar` Java agent + 本地 RPC：set_system_property → call_method("launch") 反射调用；可选 `modrinth-sandbox` | `Instance.launch()` → `prepareForLaunch()` → `MCLauncher.getArguments()` → `replaceArgument` → `ProcessBuilder`（同目录、stderr 合并） | `prepare_game` → `process_minecraft` → `launch_minecraft/generate_startup_command`；日志 token 显示 `<REDACTED>`；不设 `kill_on_drop` 以免误杀用户游戏；pidfile 对账 |
| 更新分发 | 自更新 + `UpdateChecker` 多频道；`IntegrityChecker` 验签；CI 产 jar/exe/sh | 外部 `PrismUpdater` 进程；macOS Sparkle；多平台构建 | `tauri-plugin-updater` + Tauri bundles | 自更新 CDN + `Update` helper 进程替换 exe/jar | `electron-updater` generic feed + 各平台包 |
| 扩展风格 | 无通用插件 API；Task 图、DownloadProvider、ModpackProvider、authlib-injector、helper jar 等源码级扩展 | 无通用插件 API；meta 组件、`LaunchStep`、`ResourceAPI` 为源码级扩展点 | 无通用插件系统；workspace crates、命令/事件、Java agent 变换、自动生成 TS bindings | 无插件 API；loader 继承、多平台枚举；全局单例为主 | 无插件系统；rspc API + 独立 crates + 数据库迁移；前后端类型共享 |
| 测试/CI（静态计数） | Gradle，约 94 个 Java 测试文件，xvfb CI | Qt Test 约 23 个测试源、clang-tidy/CodeQL、多平台构建 | app-lib 约 83 处 Rust 单测、nextest/clippy；前端类型检查 | 约 22 个测试/支撑 Java 文件（含 AssertJ Swing UI）；Gradle CI | 大量 Rust 生命周期/暂存测试 + Playwright + Vitest；`all_os.yml` |
| 架构关键词 | 无头核心 + Task 组合 + 事务 Draft/Snapshot | 元数据组件 + LaunchStep 流水线 + 外部 Java 引导器 | 持久化 InstallJob + CAS ContentStore + Java agent/沙箱 | 大 Service + DownloadPool + pack 适配器 | 独立 Rust 后端 + 强类型 RPC + 可续传下载 + 进程对账 |

> 表内重试语义均已按独立审计修正（Modrinth 与 ATL 的常量不是“总尝试次数=2/3 重试”）。表中“测试文件数”是目录/源码计数，不是断言数或覆盖率；未运行测试。

---

## 3. 五个源码实现深拆

> 固定 commit 的源码链接、行号、10 张 Mermaid 原图见 [t2 架构深拆底稿](t2-architecture-deep-dive.md)。以下为整合后的要点与取舍。

### 3.1 HMCL v3.17.3 — 无头核心 + Task 图 + 事务式实例仓储

**基线：** `v3.17.3` @ `b81196481bdbc4d1efe5c7dcb5fe5ab0dc35d6ce`，2026-11-27；许可证源码头 `GPL-3.0-or-later WITH AdditionRef-HMCL`，根 LICENSE 为 GPLv3，附加条款全文未在仓库检到（**未验证**）。

**模块与分层**

- Gradle 多模块：`HMCL`（JavaFX 应用/UI 服务）、`HMCLCore`（领域/基础设施）、`HMCLBoot` + `minecraft/libraries/HMCLTransformerDiscoveryService`、`HMCLMultiMCBootstrap`。
- `HMCLCore` 可脱离 JavaFX 运行，但并非“零 JavaFX 类依赖”：`DefaultGameRepository` 仍以 JavaFX `ReadOnlyObjectProperty` 作观察接口，属务实边界折中。
- 应用服务：`HMCLGameRepository`、`HMCLGameBuilder`、`HMCLDependencyManager`、`HMCLGameLauncher`、`ModpackHelper`、`SettingsManager`、`upgrade/*`。领域记录 `GameInstanceManifest` 含 id/args/mainClass/inheritsFrom/jar/assetIndex/libraries/rules/patches 等。

**启动链路**

`auth`（微软 OAuth 授权码+PKCE 本地回环 `state`+`codeVerifier`，或设备码轮询）→ `DefaultDependencyManager.checkGameCompletionAsync`（`Task.allOf` 组合游戏/库/资源/补丁检查）→ `HMCLGameLauncher(instance, manifest, authInfo, options).launch()` → `generateCommandLine()` 依 OS/JVM/库/游戏/认证/代理/QuickPlay 规则拼装 → 原生库解压、Log4j 配置抽取 → `ProcessBuilder` 启动 → `ManagedProcess` + `StreamPump` 双线程泵日志 → exit 回调 + postExit 命令。

- 微软链：Live → Xbox(user.auth) → XSTS → Minecraft `login_with_xbox` → entitlements → profile；刷新走 refresh_token。离线账号仅 name/UUID/Skin，配套内置本地 YggdrasilServer 与 authlib-injector 第三方验证。

**实例仓储：最值得学的事务设计**

- 布局 `versions/<id>/<id>.json|jar` + 共享 `libraries/`、`assets/`；`.hmcl/config/instance-game-settings.json`、`.hmcl/state/` 存实例配置/状态。隔离模式 `ALWAYS / MODDED（默认）/ NEVER`，整合包始终实例根为运行目录。
- `DefaultGameRepository` 用 `AtomicReference<activeDraft>` + CAS：同一时刻只允许一个 `Draft`；`DefaultGameRepositoryDraft` 在内存暂存 manifest 修改、主 jar 来源、创建/删除/重命名集合；`commit()` 才把最终 manifest/主 jar 落地并发布**新的不可变 Snapshot**，失败 `abort()` 保留旧状态。
- `updateInstanceAsync()` 将 manifest 更新与可能的主 client jar 替换放入同一 Draft；一处失败回滚。**边界：共享库/资源缓存的写入在实例回滚边界之外**，不要把它当全磁盘事务。

**下载子系统**

- `DownloadProvider` / `DownloadCandidates` / `DownloadCandidate`：每候选可有独立重试/连接/读取超时；`HMCLDownloadProvider` 在 CN 区 `DEFAULT/OFFICIAL` 给 `[官方, BMCLAPI]`、`MIRROR` 给 `[BMCLAPI, 官方]`，BMCLAPI 根可 `hmcl.bmclapi.override` 覆盖；另支持 Modrinth/CurseForge 等 URL 的 `MirrorRule` 映射。
- `FetchTask`：默认并发 `min(4×CPU,64)`，每候选默认重试 5 → **最多 6 次总尝试（1 初始+5 重试）**；支持 `Range` + `If-Range`、416 重置上下文、ETag/Last-Modified 缓存。Java 21+ 路径用虚拟线程 + Semaphore。
- `FileDownloadTask`：先查哈希缓存，写临时文件边写边摘要，校验后 `Files.move(..., REPLACE_EXISTING)` 原子发布并写内容缓存索引。`IntegrityChecker`：读 `META-INF/hmcl_signature` + 内置公钥 DER，校验 jar 摘要与 `SHA512withRSA`。

**加载器、整合包、更新**

- 各加载器有独立 `InstallTask`；`GameInstanceManifest.reconstructByPatches()` 合并组件补丁；缺库/坏文件按组件补装。
- `ModpackInstallTask` 做**旧包记录/当前文件/新包三方哈希对比**：用户修改过的文件不覆盖，用户删除的保留缺失，旧包有而新包无的删除——是保护用户改动的极佳模板。
- 自更新 `UpdateChecker` 多频道 + jar 验签，`IntegrityChecker` 防线；CI 产 jar/exe/sh 等。任务系统 `Task` 可组合、可取消、可转后台。

**取舍：** 强在模块清晰、下载候选链与续传成熟、状态事务化；弱点是无通用插件 API、核心仍依赖 JavaFX 属性类、共享缓存写入不在实例回滚内、代码历史长且功能面很广。适合学习后端结构而非照搬 JavaFX。

### 3.2 Prism Launcher 12.0.0 — 元数据组件 + LaunchStep 流水线 + NewLaunch 引导器

**基线：** `12.0.0` @ `9e44e925e7c8b16e2935de3e6878483afef8b032`，2026-12-01；GPL-3.0（含 MultiMC Apache-2.0 部分）。

**模块与分层**

- C++23、CMake ≥3.25、Qt6 Widgets（6.8+）；`Application` 是组合根（设置、网络、Meta::Index、InstanceList、LocalPeer 单实例、代理）。
- `MinecraftInstance` 负责布局/classpath/参数/环境；`PackProfile` + Component + VersionFile 是声明式组件模型；`LaunchController`、`LaunchTask`、`MinecraftLoadAndCheck`、`ComponentUpdateTask` 编排；`net/`（Request/NetJob/HttpMetaCache/Sink）、`tasks/`、`meta/`、`modplatform/`（Modrinth/Flame/FTB/ATL/Technic/packwiz）、`java/`、`updater/`。
- `meta.prismlauncher.org/v1` 驱动组件选择与版本元数据；实例 `mmc-pack.json` 存 `uid+version` 列表，`patches/<uid>.json` 存补丁；`ComponentUpdateTask` 加载组件并解析依赖。

**启动链路**

`LaunchController` 做账号/模式决策生成 `LaunchTask`，由 `LaunchStep` 子类顺序执行：`CreateGameFolders → MinecraftLoadAndCheck → AutoInstallJava/CheckJava/VerifyJavaInstall → preLaunch → ClaimAccount → Folders/Libraries/LegacyFML/AssetUpdate → ModJar/ScanMods → EnsureAvailableMemory → ExtractNatives → ReconstructAssets → LauncherPartLaunch → postExit`。

- `LauncherPartLaunch` 生成 launch script，经 **stdin** 写给 Java 子进程；classpath 前插 `NewLaunch.jar`（legacy 另加 `NewLaunchLegacy.jar`），入口 `org.prismlauncher.EntryPoint`，`StandardLauncher` 用 `\u001F` 分隔参数并 `MethodHandle.invokeExact` 调游戏主类——隔离旧版兼容/参数注入细节。另有 `LaunchTask` 的 censor filter 脱敏日志。
- `LaunchStep` 天然可观测：每步失败可定位，账号/Java/资源/原生库相互独立。

**下载子系统**

- 默认并发 `NumberOfConcurrentDownloads=6`、`NetworkRetryLimit=2`；`NetJob` 以 `m_try` 初始 1、`m_maxTries=2` 控制整体最多重排 2 轮（初始+2 轮，404 不重排）；Request 对 429 以 `10×2^retryCount` 秒退避，读取 `Retry-After`，delay>60s 或 retryCount>4 失败。
- `HttpMetaCache` 存 ETag/MD5 等校验/元数据缓存，`ChecksumValidator` 验证；`net/Request` 路径未检出 Range 续传（未排除全仓其他路径，不宣称绝对无续传）。
- Java 管理：`JavaInstallList` 检测 + 自动下载/JDK 选择向导；包平台支持 Modrinth、CurseForge(Flame)、FTB、ATL、Technic、packwiz、MultiMC 导入；部分 CurseForge 组件仍受 API/条款限制需浏览器。

**更新与边界**

- 外部 `PrismUpdater` 进程更新（macOS Sparkle）；多平台 CI 构建。无通用插件 API，扩展在源码级：meta 组件、`LaunchStep`、`ResourceAPI`。
- 边界：Forge/NeoForge installer processors 未在本仓检出，推断由 meta 服务端预生成，**未验证**；`LaunchProfile` 规则求值/legacy 路径仅确认主线；产品上 Windows 未签名导致 SmartScreen 提示（见反模式）；Prism 的离线账号 UI 约束仅 develop 源码观察，12.0.0 未复验。

**取舍：** 强在声明式组件、清晰启动链、跨平台成熟度与社区规范治理；C++/Qt 工程门槛高、无运行时插件体系、部分生态功能依赖外部服务端/API，体积与交互偏极客。

### 3.3 Modrinth App 0.25.1 — 持久化 InstallJob + CAS ContentStore + Java agent/沙箱

**基线：** `v0.25.1` @ `40db6f53103793ff08b8b725e09094a7091bba91`，2026-12-21；`apps/app` 与 `packages/app-lib` 包级 `GPL-3.0-only`；monorepo 各包许可不同，GitHub 仓库 API 为 NOASSERTION；品牌资产另有条款。2026-06-15 加入 Spark Universe。

**模块与分层**

- 前端 `apps/app-frontend`：Vue 3 + TypeScript + Vite + Tailwind（vue-query/ofetch/motion-v/three 等）；Tauri 2 Rust 宿主 `apps/app`（`theseus_gui`）命令层 `api/*`、事件、updater 插件；核心库 `packages/app-lib`（Rust `theseus`）分 `api/install/launcher/state/util/event`；支撑 crates：`modrinth-sandbox`（Rust FFI + Java agent `theseus.jar`）、content-management（diff/install）、minecraft-meta、modrinth-log、path-util。
- 状态真源 SQLite（sqlx）：`journal_mode=WAL`、`busy_timeout(30s)`、`sqlx::migrate!()`，60 个 SQL 迁移。

**安装/更新：全项目最工程化的部分**

- `InstallJob` 持久状态机：`Queued / Running / Succeeded / Failed / Interrupted / Canceled`；阶段 `ResolvingPack → DownloadingContent → RunningLoaderProcessors → Finalizing → RollingBack`（模型还含 `InstallRollbackState`、`InstallErrorView` 等）。`runner.rs` 负责准入、目标预留、SQLite 落盘、事件与恢复；`recovery.rs` 对中断/回滚实例处理；`MAX_CONCURRENT_INSTALL_JOBS=3` + Semaphore。
- **ContentStore 内容寻址**：`root/staging/profiles`；`download_locks`、`publish_locks` 各 64 个 `Mutex` 分片 + `files_lock`、`runtime_cache_lock`、进程锁；同一内容哈希复用，流式哈希写入临时文件后原子发布；启动/恢复调用 `recover()`。
- 下载：Minecraft 文件并发 `MINECRAFT_DOWNLOAD_CONCURRENCY=8`；`fetch.rs` 循环 `1..=(FETCH_ATTEMPTS+1)`、`FETCH_ATTEMPTS=2` → **最多 3 次总 HTTP 尝试（1 初始+2 重试）**；镜像回退；429 全局 API 限速窗口尊重 Retry-After。`packages/app-lib/src` 未检出 HTTP Range；≠ 无作业级恢复，作业可排队/取消/回滚/从 ContentStore 恢复已完成内容。
- 加载器：安装流水线包含 `RunningLoaderProcessors` 阶段；内容管理 crate 做 diff/install；mrpack 与 Modrinth 平台深度集成。各加载器逐行细节/沙箱各 OS 支持矩阵**未全部验证**。

**启动链路**

`create_launcher_jar` 生成 `theseus.jar` → `RpcServerBuilder` 本地 RPC → `ProcessManager` 启 Java 子进程；RPC `set_system_property` → `call_method("launch")` 通过反射调用主类；`sandbox::should_sandbox` 按内容可信度决定是否启用 `modrinth-sandbox`；启动前有运行时文件修复（`repair_runtime_files`、缺失/过期 assets index 处理）。可选沙箱是差异化安全设计，但底层 OS 隔离细节未审全。

**更新、诊断、边界**

- `tauri-plugin-updater` 更新 Tauri bundles；无通用插件系统，靠 workspace crates、命令/事件、Java agent 变换、自动生成 TS bindings。
- 产品诊断：Troubleshooting 页、Copy content list、Export debug info 自动脱敏账户/IP/用户名/密码（v0.25.0 原文确认）。但官方帮助也暴露过令牌不刷新要删 `minecraft_auth.json` bug（0.7.0+，自认 App 问题），以及 WebView2 被误删致不启动的支持文——说明“诊断透明 + 可自助恢复”仍是持续工程。
- 边界：没有官方证据证明 App 支持完整离线模式；沙箱底层、性能营销宣称未独立实测；对单生态绑定深，但导入器补广度。
- 许可注意：monorepo 不是整仓 GPL-3.0-only，引用必须写“apps/app 与 packages/app-lib 包级”。

**取舍：** 作业持久化/CAS/锁/恢复是五者最高工程化范式，值得直接借思想；强绑定 Modrinth 生态；无字节 Range；Rust/Tokio/SQLite/Tauri 栈对 .NET 松光是移植机制而非替换技术栈。

### 3.4 ATLauncher v3.4.43.1 — 大 Service + DownloadPool + 多平台包适配

**基线：** `v3.4.43.1` @ `fea28a18d7d920b51848aef1fd59bd1404a17f8f`，2026-12-15；GPL-3.0。Java source/target 1.8、Gradle、Swing + FlatLaf 3.5.4、OkHttp 4.12.0、Gson/Guava/JNA/OSHI/commons-compress 等。

**模块与分层**

- 三层：`gui/*` Swing 视图、启动画面、托盘/控制台 → `managers/*` 全局服务（AccountManager、InstanceManager、CurseForge/Modrinth/FTB/Technic 更新管理器、PackManager、MinecraftManager、LWJGLManager、ServerManager、NewsManager、ConfigManager、LogManager、PerformanceManager 等）→ `data/*` 模型/持久化 + `workers/InstanceInstaller` → `network/*`/`utils/*`；无 DI 容器，`App.settings`、`App.launcher`、`App.TASKPOOL` 等全局单例为主，少量新闻页 MVVM。
- 大文件：`workers/InstanceInstaller.java` 约 3,699 行；`data/Instance.java` 约 3,193 行；只看主线与关键分支，未逐行覆盖全部边界。

**实例与启动**

- 每实例 `<base>/instances/<dir>/` 独立，`instance.json` + 游戏目录，共享 libraries/assets/runtimes；配置 `configs/ATLauncher.json`、`accounts.json`、`instance.json`。全局 `Launcher.minecraftLaunched` 只允许一个游戏实例运行。
- `Instance.launch()` → `prepareForLaunch()` 检查/补下载并复核 `needToDownload()` → `MCLauncher.getArguments()`/`replaceArgument` 拼 JVM/游戏参数 → `ProcessBuilder(arguments).directory(root).redirectErrorStream(true)`。同步、直接、无 Java 引导 jar。
- 下载池：`DownloadPool` 默认 `concurrentConnections=8`，固定线程池；`DownloadPool` 调 `downloadFile()` → `downloadRec(1)`；`attempt>MAX_ATTEMPTS=3` 停止 → **最多 3 次总尝试（1 初始+2 重试）**，每次重试先 `FileUtils.delete` 已下文件再整包重下，无 Range。
- **独立新发现（静态，未运行复现）**：`Download.java#L618-L624` 捕获 `SocketTimeoutException` 时 `downloadFile(tries++)`；Java 后置自增把旧值（初始 0）传给递归，`tries<3` 永不递增——按静态语义该“最多 3 次”超时重试上界失效，持续超时可能无限递归。审计将其列为**源码静态可疑点，待 QA/作者最小复现**，不写成已复现缺陷。
  - 校验：`needToDownload` 先 fingerprint→md5→sha256→sha512→sha1 判定，哈希算法按字符串长度选择，另有 murmur；`NetworkClient.getCached` ETag 缓存。
- 更新：自更新由 CDN/`Constants.DOWNLOAD_SERVER` 驱动，`Update`/`UpdateBundledJre`/`Restart` 用 ProcessBuilder 替换 exe/jar。
- 包平台：CurseForge、Modrinth、FTB、Technic、MultiMC 导入、自有 CDN；`loaders/*` 继承体系；自动下载 Java Runtime；CurseForge 搜索可能不准，官方建议切 Modrinth（产品文档确认）。

**取舍：** 优点是非常直白、容易理解的小型/中型启动器骨架；整合包来源广、产品功能实在（禁用 Mod 不删盘、Check updates/Reinstall、备份提醒）。代价是巨型类、全局静态、没有 DI/事务/持久作业，下载无续传且存在静态重试上界隐患；维护者/用户盘老化。

### 3.5 GDLauncher Carbon（develop）— Electron 壳 + 独立 Rust 后端 + 可续传/进程对账

**基线：** `develop` HEAD `68a3c6c5d7661e63a775dc06910c091ac05c2c17`（无 tag/无 GitHub Release；官方下载文件名 2.0.40，日期未知）。许可证 **BUSL-1.1**：Licensor GorillaDevs，Additional Use Grant: None，Change Date: four years from release date，Change License: GNU GPLv3；`package.json` 标 `ARR`；GitHub API NOASSERTION。**当前不是 OSI 开源；仅作机制/架构对照，引用或复用代码前必须单独评估授权。**

**模块与分层**

- 前端：Electron `@overwolf/ow-electron` 44.11.3 + SolidJS/Kobalte + Rive 动画 + Sentry；主进程管窗口/自动更新/系统集成；renderer 通过 rspc/HTTP/WS 调后端。
- 后端：独立进程 `crates/carbon_app`（Rust edition 2024；axum 0.7、rspc/rspc-axum、tokio、reqwest 0.13 + middleware、rusqlite bundled、openssl vendored）。`api/*` 命令层用 `router!` 宏记录 mutation 耗时/错误链并导出 `bindings.d.ts`；`managers/*`（instance、minecraft、account、java、modplatforms、metadata、settings、themes、server、runtime_lifecycle 等）；`domain/*`；基础设施拆 `carbon_net`、`carbon_repos`、`carbon_platforms`、`carbon_parsing`、`carbon_compression`、`carbon_rt_path` 等。
- 外部 `daedalus` git 依赖（rev `d795a9de…`）提供 Minecraft 元数据/合并；本仓外实现未完全验证。日志 `tracing` + `tracing-appender`，单文件硬上限 256MiB 写截断通知并轮转旧日志；DB `journal_mode=WAL`。

**启动链路与进程对账**

`prepare_game → process_minecraft → launch_minecraft/generate_startup_command`；启动命令日志中 token 替换 `<REDACTED>`；明确**不设置 `kill_on_drop(true)`**，避免启动器进程结束误杀用户游戏；用 pidfile/孤儿进程对账，在启动器重启后识别仍在运行的实例并接管状态。对“WebView/启动器崩了但游戏还在跑”的场景尤其有参考价值。

**下载子系统（最强项：跨重启续传）**

- `DownloadManager`：文件以 `append(true)` 打开，`start_loc = 本地长度`；有存量时加 `Range: bytes=start_loc-`；收到 `Content-Range` 时对齐：服务器起点更大则清空本地重下，更小则截断到匹配位置；无 `Content-Range` 则清空重下。SQLite `active_downloads` 表与内存 HashSet 去重/持久化 file_id，**跨启动器重启恢复**。
- 库 SHA-1 校验（`carbon_net::Checksum::Sha1`）；下载器本身不重试，上层/中间件（TransientRetryMiddleware 等）与外部 daedalus 行为未完全验证。原生库硬链接缓存、`DownloadOptions.concurrency(n)` 批量并发。
- 这是五个项目中唯一在下载核心明确用 Range 的实现（HMCL 的 FetchTask 亦支持）；机制可直接学，**代码许可不适用**。

**产品状态/取舍**

- 旧仓 2026-08-21 归档，Carbon 作为重写但对外状态不一致（README alpha/Discord-only vs 官网公开下载/docs feature-parity）。产品文档有账号四态（ok/expired/invalid/refreshing）与过期两按钮的清晰设计，适合研究状态 UX；但实际是否仍展示广告/付费档未实测。
- 工程化程度高（大量 Rust 单测、Playwright/Vitest），但代码体量巨大、外部依赖未全审、非 OSI 许可与产品状态模糊是采用前必须考虑的代价。

---

## 4. 从五个架构提炼的 12 条可复用模式

> 所有建议均为机制借鉴；括号内是证据来源。落地松光时采用 .NET/C# 等价实现，不需要换语言/框架。

1. **持久化安装/更新 Job 状态机**（Modrinth `InstallJob`）：把排队、运行、暂停/取消、失败、中断恢复、回滚都建模；SQLite 或原子 JSON 保存 job 状态与阶段；启动时 `recover()` 恢复中断项，而不是静默丢进度。
2. **内容寻址 + 分片锁 + staging→原子发布**（Modrinth ContentStore、HMCL 哈希缓存）：先写临时文件、边写边哈希、校验后 rename；同哈希跨实例复用；并发写按哈希/路径分片锁；索引持久化并能在启动前校验/修坏。
3. **下载候选链 + 每候选独立策略 + Range 续传**（HMCL FetchTask + GD `download.rs`）：候选按地区/配置排序；每候选独立超时/重试；实现 `Range/If-Range` 或 `Range+Content-Range` 对齐；处理 200/206/416、服务器不支持续传时清零重下。
4. **集中网络传输配置**（Prism/ATL/Modrinth）：`NetworkOptions { MaxConcurrentDownloads, RetryLimit, Connect/ReadTimeout, ProxyMode, MirrorPreference, ApiRateLimit }` 单一来源；统一 `DownloadClient`（.NET `HttpClient` + `SocketsHttpHandler` + 重试/限流策略）；全局 429 `Retry-After` 退避，避免各下载器重试风暴。
5. **事务式实例元数据：独占 Draft → 不可变 Snapshot**（HMCL 3.17）：`InstanceRepository.BeginDraft()`，创建/改版本/装加载器/装整合包在 Draft 暂存；`Commit()` 发布新快照，失败 `Abort()`；明确普通文件（存档/配置）与受管缓存回滚边界。
6. **启动流水线 LaunchPipeline**（Prism LaunchTask）：`CheckInstance → PrepareFolders → LoadMeta → EnsureJava → PreLaunch → EnsureAccount → EnsureAssetsLibraries → ExtractNatives → ApplyGameOptions → Spawn → Monitor/PostExit`；每步可中止/发事件/报错误定位；把“哪一步失败”带给 UI。
7. **参数规则构建器**（Prism LaunchProfile / Modrinth args）：把 OS/架构/features 规则求值、JVM/游戏参数、QuickPlay/代理等做成 `MinecraftArgumentBuilder`；.NET 用 `ProcessStartInfo.ArgumentList` 逐参避免转义/命令过长；纯参数直启优先，非必要不上 Java agent。
8. **启动前自修复运行时**（Modrinth `repair_runtime_files`、ATL `prepareForLaunch`）：只查/补缺失或损坏的 client jar、libraries 清单、assets index、natives；带版本戳避免每次全量哈希；失败给明确一键修复动作，而不是等崩溃日志。
9. **整合包更新三方哈希**（HMCL `ModpackInstallTask`）：记录受管文件相对路径+哈希，更新时比对旧清单/当前文件/新包；用户改过或删除的不覆盖，新包新增才写；冲突可选而非静默覆盖；更新前恢复点。
10. **PackProvider / LoaderInstaller 适配器**（Prism ResourceAPI/Components、ATL loaders）：`IPackProvider`（探测→解析→统一 `PackManifest` + 下载计划）与 `IModLoaderInstaller`（返回统一补丁）；启动/classpath 只消费统一模型，隔离平台差异。
11. **进程生命周期对账 + 日志脱敏/限容**（GD pidfile/<REDACTED>、Modrinth 日志环、Prism censor filter）：登记 `pid + startTime + instanceId` 到 `running.json`；启动器重启后识别仍运行游戏并接管状态；access/refresh token、session 永不入日志/导出；日志环形缓冲 + 按实例滚动 + 单文件大小上限。
12. **单一状态源 + schemaVersion 事件 + 版本化迁移**（Modrinth SQLite/TS bindings、GD rspc、HMCL config migrator）：实例/作业/下载/进程/设置统一为服务层状态；`LocalApiService` 输出带 `schemaVersion` 的 DTO 与 SSE/轮询快照；配置 JSON 带 version 并在启动迁移，避免升级丢配置；前端与后端对事件契约做测试。

**反例教训同样值得记：**

- ATL 的 `tries++` 后置自增静态隐患提示：重试计数必须用最小单测覆盖“连续失败/超时达到上限”路径，别只靠代码审阅。
- HMCL 事务边界外共享缓存、Prism 元数据 dependent on external server、Modrinth 删 auth 文件支持文：架构要显式写“回滚范围/外部依赖边界/自助恢复状态机”，否则用户仍会承担遗留状态。

---

## 5. 产品设计：它们为什么“好用”

### 5.1 八个产品的核心赌注与张力

| 产品 | 定位与核心设计赌注 | 最值得借鉴的一招 | 最大张力 |
|---|---|---|---|
| **PCL2** | 中文 Windows 高完成度单窗口；赌“任务直达 + 内置帮助 + 深度个性化” | 更新前 ECDSA 验签、增量失败回退完整包；内置帮助可复制/有反馈 | 产品命运受外部因素强影响；下载已移除（个案见 §0.4）；更新/分发自营、设置分散在目录/注册表 |
| **HMCL** | 跨平台全功能开源；赌“自动默认值 + 细粒度专家控制” | 无实例点“开始游戏”自动装最新正式版并启动；任务标题带实例/文件名 | 功能极广，需要持续打磨空态/文案/反馈压复杂度 |
| **Prism** | 多实例/整合包极客向 Qt 开源；赌“实例一等公民、自由优先” | 实例模板、逐 Mod 锁更新、实例复制可选符号链接/硬链/CoW | 强大但偏极客；Windows 未签名与 SmartScreen 摩擦 |
| **Modrinth App** | 以 Modrinth 内容为中心的现代 modded 启动器；赌“内容—实例一体、更新一键化” | Troubleshooting 页 + 自动脱敏诊断 ZIP + 可复制内容清单 | 深度绑定单生态；官方支持文暴露 token/WebView2 恢复痛点 |
| **官方启动器** | 全家桶分发中枢；赌“品牌、官方账号、低配置即玩” | 初始账号/许可清晰流程；Java 版 Play/Installations/Realms/Skins/Patch notes 分层；大 Play 入口 | 离线限于已下载内容；不解决 Java 模组增量管理；版本号官方渠道难核实 |
| **BakaXL** | 笨蛋广场 + 社交联机 + 主题差异化；v4 早期预览/正式状态口径矛盾 | 把联机大厅/离线皮肤共享做成社交粘性；可分享主题包 | Release 自标稳定但 README/v4 文档称早期预览；历史强制更新/更新循环记录（仅 v3 文档/未验当前） |
| **GDLauncher Carbon** | “一键开玩” + 双平台内容 + 云分享/服务器；赌托管式体验 | 账号过期状态机（ok/expired/invalid/refreshing）与离线两按钮；离线文档逐项说明能力边界 | 两代产品、BUSL/广告/文档状态多次变化且互不一致；当前广告/功能实况未实测 |
| **ATLauncher** | 老牌整合包中心；赌“包发现/安装 + 服务器 + 厂商无关” | Mod 禁用不删除、可批量 Check updates/Reinstall；升级加载器备份提醒；Play Offline 明确入口 | 传统 Swing 交互、文档体验细节少、部分旧平台/ARM 性能问题 issue 仍开 |

> 上述“核心赌注/张力/最值得借鉴”包含分析者归纳，不是实证的留存因果。

### 5.2 好用的六个机制（分析归纳）

1. **把复杂度吞进默认值与自动化**：HMCL 空态自动安装；Prism 首启 Java 向导默认 AutoDetect + AutoDownload；GD “选包→安装→按 Play”；Modrinth 一键更新。
2. **实例成为可理解、可复制、可隔离的对象**：Prism/ATL/GD/Modrinth 以实例为主单位；HMCL 用可开版本隔离达到近似效果，并持续改进空态/说明；避免“全共享 `.minecraft` 一堆冲突”。
3. **过程可见、失败可解释、操作可撤回**：命名任务、进度、诊断导出、备份/复制/修复/回滚是共同底座；错误卡给下一步，不只给堆栈。
4. **账号与网络分层容错**：本地档案、微软许可、第三方验证、社区账号分开；已有实例可离线启动时明确降级，而不是整个产品不可用。
5. **生态深度 + 导入广度**：Modrinth 深做自家内容（.mrpack、更新）；Prism/GD/ATL/HMCL 以多平台浏览/导入桥补广度。先让用户“装得到”，再让用户“迁得走”。
6. **信任本身是产品功能**：签名/验签/校验、透明更新策略、许可与退款（若有）和退出机制，与 UI 一样影响下载转化与长期口碑。

### 5.3 14 条设计模式（机制归纳，有采用者与一手依据）

| # | 模式 | 机制/采用者证据 | 对松光的含义（建议） |
|---|---|---|---|
| D1 | 实例隔离，默认安全 | Prism 每实例独立 mods/resourcepacks；ATL 完全独立；GD 分组；HMCL 版本隔离可配；官方 Installations 自选目录；Baka v3 也解释隔离利弊 | 已有独立实例；坚持新实例默认隔离，共享模板/链接为显式例外并显示真实路径 |
| D2 | 零决策黄金路径 | HMCL 无实例点开始游戏自动装正式版；GD 只需 Play；官方大按钮；Modrinth 一键装/更新 | 首屏 Hero 之外补无实例三步金路径；保留可改版本 |
| D3 | 环境自检与自动供给 | Prism Java 向导自动检测+下载；ATL 安装器 Java；HMCL 自动选 Java 并可下载；GD Java Manager；Baka v3 自动装 Java8/17（历史文档） | 已有 Java 检测；把推荐 Java+原因+一键修复做成启动前与 WebView2 同级 checks |
| D4 | 渐进式披露 | ATL Play 下拉才显示 Play Offline；HMCL 首页三组+设置四组；PCL 右键版本设置；Modrinth Vanilla 只显示适用页签；Prism 多页签编辑 | 功能面宽（AI诊断/主题/统计等）须按新手/常用/高级分层 |
| D5 | 任务对象化、可读命名 | HMCL 任务列表侧栏标签+实例/包/文件名可后台可清理；PCL 修更新打断下载/错列表；Modrinth Update all 跨 tabs+并发限制；Baka v3 下载线程设置 | 灵动岛/队列扩成所有 Job 的统一投影；命名含对象 |
| D6 | 可解释错误+可脱敏诊断 | HMCL 常见错误规则+crash zip+二分法；Modrinth Troubleshooting/Copy content list/脱敏 debug ZIP；GD 过期两按钮；PCL 内置帮助 | 把已有日志/诊断能力前置为错误卡：原因候选+最多两个动作+复制脱敏包 |
| D7 | 可逆/可恢复操作 | Prism 实例复制细粒度+模板覆盖风险；Modrinth Repair/Unlink 代价明示；ATL 禁用不删；GD 删除 GDL 账号 7 天可取消；PCL 配置备份说明 | 已有恢复/二分/备份；补“取消更新不损坏原实例”事务保证与可见恢复点 |
| D8 | 身份分层 | GD Microsoft 与 GDL 分开；BakaXL 本地四档案+可选社区账号；HMCL 微软/离线/外置并列；PCL 可按版本切登录；Prism 离线需正版 MS 仅 develop 未验 12.0.0 | 保持离线/微软/Authlib 游戏身份独立；若加云/社区服务永不作游玩前提 |
| D9 | 本地优先、按依赖降级 | GD 离线文档逐项说明单/多人/下载；ATL Play Offline；官方已下载内容可离线；HMCL 离线账户/皮肤；Modrinth 离线无证据 | 可借 GD 把离线拆成登录许可/下载/社区服务三件事；缓存元数据与离线启动可测试 |
| D10 | 深度第一生态+导入桥 | Modrinth 自家内容+mrpack；Prism 六种来源+zip/mrpack；GD CF+Modrinth 同搜；HMCL 内置 CF/Modrinth+现代/CF 整合包；ATL 三平台；Baka 自家广场+导入 | 已有 Modrinth 浏览/导入；先做可靠导入+来源标签，不贸然承诺全平台写回；CurseForge 条款另评估 |
| D11 | 社区镜像透明路由 | HMCL BMCLAPI/自动选源/失败切换；Baka 大陆加速 128 线程仅 v3 文档未验当前；PCL 历史 #3213 选择官方仍请求 MCBBS（2024年 issue）、资源源切换 | 已有下载源/代理；任务详情显示实际命中域名/原因/最近探测；按域回退而非全局黑盒 |
| D12 | 主题 token 化+可关动效/字体 | Prism theme.json/css+控制台字体/可关 Cat；HMCL 主题色/背景/字体/动画开关/导出；Baka `.BakaSkin` 可分享；PCL 深度主题 | Theme Studio 已有 8 色/亮暗/导入校验；把字号/密度/减少动效/高对比纳入同一规范 |
| D13 | 可验证分发链路 | PCL SHA 表+ECDSA+增量回退完整包（已核实）；HMCL SHA-256/GPL 审计/自验签；ATL reproducible；反例 Prism/PCL/ATL 的 SmartScreen/杀软摩擦 | 单文件 EXE 自更新：代码签名+清单验签+原子切换+保留上一可用版本+故障回滚 |
| D14 | 版本支持与退役政策明示 | Prism 列 Win7/8.1/macOS 最后支持版；PCL <2.99 停更新提醒但可手动升；Baka roadmap 标预览/EOL；GD 旧版归档；ATL 不管旧 OS | 仅 win-x64，更要把支持矩阵、旧版更新/退役策略、README/发布说明对齐成单一来源 |

### 5.4 10 条反模式与失败教训（带版本与时间限定）

| # | 反模式 | 证据与必要限定 | 教训 |
|---|---|---|---|
| X1 | 签名缺位，把安全警告转嫁给用户 | Prism 官方 troubleshooting 明说尚未购买 Windows 代码签名、SmartScreen 属 normal、让用户 Run anyway；ATL 安装文档教 Edge/SmartScreen 仍运行；PCL 官方帮助教给目录加 Defender 排除（快照可能被静默删）、issue #689 下载被判潜在垃圾软件（历史，已关） | 签名/哈希/可复现/误报申诉是产品能力；不把“关闭或排除安全软件”当默认成功路径。开源审计不替代普通用户需要的签名声誉 |
| X2 | 强制更新/更新循环阻断使用 | **BakaXL v3 官方手册历史记录**（联网必须更新、无限循环 bug）；v4 index 仍有“无限弹窗提醒更新”FAQ 标题存在；v4 当前是否强制更新**未实测**，不可泛化为现状 | 更新是可恢复状态机：后台下载/校验/原子切换/失败回退/离线边界；至少可跳过本次/稍后/回滚，强制安全升级另说明理由与离线方案 |
| X3 | 非原子变更，取消/更新即破坏 | HMCL 3.17.1 修 GP-6593 取消更新整合包可能删原包；PCL 2.99.2 修更新打断下载、更新 Mod 切版本覆盖当前列表、查看输出致 PCL 崩（均**已修复的过去式**）；GD 官方承认旧版有 game-breaking bugs | install/update/remove 用事务：暂存→校验→原子替换→失败保留旧版；取消/断电/切换版本不得损坏原数据；故障注入必须含“取消中”和“重启后” |
| X4 | 让用户做文件手术恢复登录 | Modrinth 官方 `Invalid session` 支持文承认 0.7.0+ token 不刷新 bug，指导改 App 目录删除 `caches/metadata/minecraft_auth.json`；PCL 账号/敏感设置在注册表，备份不能跨机；Baka v4 帮助有删 `.safe` 解更新弹窗提示（未逐字重取） | 显式“刷新会话/重新登录/重置更新状态/安全模式”按钮，说明后果并自动备份；别让用户删缓存或注册表 |
| X5 | 下载源名实不符、静默失败或误报 | PCL #3213（实际 created 2024-01-28、closed 2024-02-19，60 评论）选官方却请求 MCBBS；#4334 Modrinth 浏览器可达但 PCL 不可达（2024-07-24，80 评论，已关）；2.99.1.0 修连接失败却提示“已是最新版” | 每任务记录实际源/最近失败原因；源策略按资源域生效可验证；失败绝不显示成最新/已完成 |
| X6 | 登录令牌/账号状态机脆弱 | Prism #2302 微软登录 issue 长期 open（92 评论）；Modrinth invalid session；HMCL 更新日志多次修 OAuth 轮询/Token 刷新/Profile 缓存/缺 Client ID 静默；GD 文档详列过期/刷新态 | 明确账号状态机、提前刷新、可视错误；过期但本地可玩时说明受限离线选项（遵守平台规则），不能伪造在线身份 |
| X7 | 治理/供应链集中风险 | Prism FAQ 记录 PolyMC 2022-10-17 单方面移除维护者/行为准则导致 fork；GD 创始人承认长期绝大部分代码仅约 2 人开发、bus factor 低；Baka 核心不全开源且 v4 重写过渡 | 许可证/治理文件/贡献者接班/签名密钥托管/公开退役政策要像代码一样设计；向用户透明说明谁控制更新与服务 |
| X8 | 商业模式漂移与许可模糊 | GD 2022 博客宣布 CF/Overwolf 合作、广告、付费去广告，拟用自定义 EULA；2026 官网写 no overlay/no premium；README 仍 alpha/Discord-only；docs 称 feature-parity；实际 LICENSE 是 BUSL-1.1 不是 EULA；#332 “Option to remove ads?” 仍 open（16 评论）；当前广告实况 unverified。TLauncher 则用官方自述风险（广告/闭源/账密/数据收集）单独处理 | 第一天讲清变现/数据/许可；变更要公告、版本对比、迁移窗口；历史计划≠当前实现；不要把未证实 malware 指控当证据，用可核查官方披露 |
| X9 | 功能膨胀/信息架构债（体验判断） | Baka v3 内容广场/社交/群组/设置混多入口；issue #918 戏称界面糟、提缩放引导（2026-10-31，已关，仅存在性信号）；HMCL 持续修空态/菜单/文案歧义才维持全功能；Prism 多项交互 issue | 每加一项功能，同步定义默认值、空态、错误态、进度、解释、可关闭；用信息架构预算防止设置迷宫 |
| X10 | 文档/状态漂移误导用户 | GD README/官网/docs 三方互不一致；Baka Release 自标稳定 vs README/v4 帮助早期预览；PCL 旧帮助仍教 2.99 已移除的自动下载（仅说明滞后，不代表推荐旧路径）；官方启动器多账号细节来自社区 Wiki 非官方 | 单一事实源+文档版本化/日期+发布门禁互相断言；过期教程醒目标注适用版本；示例与支持矩阵同源 |

---

## 6. 面向松光启动器的落地建议

### 6.1 松光现状基线

依据仓库 `README.md`、`docs/architecture.md` 与 t3 对 `docs/feature-map.md` 的整理（截至调研时）：

- 开源 GPLv3；**Avalonia 12 只做 WebView2 宿主**，UI 是 `ui/` 纯 HTML/CSS/JS；.NET 10；`LocalApiService`（HttpListener，`127.0.0.1:48123`，进程内令牌 `X-Pineglow-Token`、Origin/CORS 校验）桥接；C# 服务层 JSON/文件持久化；交付仅 **win-x64 单文件自包含**，运行需 WebView2 Runtime；Linux/macOS 仅构建验证、非正式支持。
- 已有能力：离线/微软/Authlib 账号；安装/校验/修复官方版本与 Forge/Fabric/NeoForge/Quilt/OptiFine；独立实例（游戏目录/Java/模组）；导入 Modrinth 整合包；浏览 Modrinth；资源包/光影/存档/收藏服务器；Java 检测/安装、内存设置；日志/崩溃分析/诊断包。
- t3 整理的 `feature-map` 现状：默认首页实例 Hero+最近动态；一级导航实例/资源/游玩统计/皮肤/新闻/下载/设置；已有**灵动岛**（运行状态、下载百分比/暂停、更新、备份恢复、日志/目录/结束进程）、**Theme Studio**（8 语义色/亮暗成对/导入校验）、实例菜单修复/诊断/日志/二分/恢复/截图等。以下建议是**补强与规格化**，不是假设松光从零开始。

### 6.2 产品侧 10 条建议（R1–R10）

> 成本 S≈1–3 人日、M≈1–2 人周、L≈>2 人周或跨宿主/服务层改造，均为规划粗估、需工程复核；不是排期承诺。收益为推断，未经松光实机验证。

| ID | 建议 | 借鉴证据 | 松光落点与验收 | 粗估成本/主要风险 |
|---|---|---|---|---|
| **R1** | **零状态黄金路径** | HMCL 无实例点开始游戏自动装正式版；GD 选包→Play；官方大 Play；松光首页偏实例现状 | 无实例时主 CTA「安装并开始游戏」驱动 3 步：添加账号（微软/离线/第三方，可稍后）→安装最新正式版（可换版本/加载器）→进入实例启动；每步可退回，失败留原步并给原因。验收：空白新用户不进“下载”筛选页即可完成首次启动；跟踪步骤放弃率（若引入最小遥测须 opt-in） | M；自动默认低配未必合意 → 保留选择其他版本；别做长模态 |
| **R2** | **WebView2 预检 + 原生降级说明页** | 松光 WebView2 必需、缺失界面起不来；Modrinth 官方文用户误删 WebView2 致 App 不启动；Baka 4 文档列 WebView2/Edge 依赖与渲染进程健康 | Avalonia 启动早期用官方可用性 API 检 Runtime（含固定版/环境变量），失败时显示纯 Avalonia 原生页：错误码、所需组件、打开 Evergreen 页、复制诊断命令、打开日志目录；初始化异常给重试/修复/日志。验收矩阵：无 Runtime、Runtime 被误删、初始化异常、正常四场景于干净 win-x64/隔离 VM 可解释。不静默下载安装器 | M；固定版增大包体/更新责任；检测 API 注册视图差异致假阴性 → 以实际启动异常兜底 |
| **R3** | **统一持久化 Job 中心**，灵动岛是其投影 | 松光灵动岛已有下载/更新/备份状态；HMCL 命名任务可后台清理；Modrinth Update all 跨 tabs/并发限制 + SQLite InstallJob | 服务层 `Job {id,type,subjectId,subjectName,phase,progress,bytes,speed,eta,cancellable,paused,errorCode,logsRef}` 持久化；LocalApi 提供 SSE/轮询快照；UI 任务抽屉与灵动岛同源。覆盖安装、校验、修复、导入、更新、备份、导出。验收：同时启动安装+整合包更新+备份，切页/缩放/重开窗口仍见全部；取消任一不损坏旧实例；不可暂停阶段不显示假暂停 | L（已有 Job/队列可降 M）；暂停/取消半成品 → 先做可靠取消+清理；ETA 以阶段/已传总量为主 |
| **R4** | **可解释错误卡 + 一键脱敏诊断包** | 松光已有日志/崩溃分析/诊断包/二分恢复；HMCL 错误规则+crash zip；Modrinth Troubleshooting/脱敏 debug ZIP；GD 过期两按钮 | 建错误码族：网络/DNS/代理、429/超时、认证过期/token、Java 缺失/不匹配、内存不足、Mod 冲突/缺前置、文件占用、磁盘、WebView2、完整性失败。每卡：对象+步骤失败→可能原因（标“可能”，非确定归因）→≤2 个主操作（重试/换源/重新登录/修复/禁用可疑组/打开目录）→可展开详情→复制脱敏诊断。允许清单打包日志/配置，导出前展示包含项并本地生成，不上传；上报需显式同意。验收：每错误码至少一条正常恢复夹具测试；人工抽检无令牌/邮箱 | M；归因错误导致误删 → 可撤销主操作；脱敏漏项 → allowlist + 上线前检查 |
| **R5** | **更新/整合包变更为可回滚事务** | HMCL 曾修取消更新删原包；PCL 修更新/切版本覆盖；Prism 模板覆盖风险+复制硬链/CoW；ATL 改加载器前备份；松光已有恢复/自动备份 | 暂存区下载校验后原子切换；替换前写版本化回收站/快照（至少受管 mods/config/版本 JSON，不强复制整个存档）；UI 显示“已创建恢复点”并一键回到变更前；整合包更新前显示将增删改文件/Mod；取消/失败/写盘失败/文件占用旧实例仍可启动；恢复点校验哈希。验收：故障注入后再启动旧实例成功 | L；磁盘翻倍与性能；NTFS 硬链/跨盘限制；杀软锁文件 → 回滚失败给手工恢复路径 |
| **R6** | **默认值 + 渐进式披露 + 可访问性/主题统一** | HMCL 自动 Java/内存+高级覆盖；Prism Java Wizard；Modrinth 按类型隐藏页签；松光 Theme Studio 已有 8 色/亮暗成对；AI诊断/TUN/下载源等设置面宽 | 新实例默认最新正式版/自动 Java/自动内存/隔离；默认可展开看到可改；设置首屏常用 5–6 项（Java 状态、下载源摘要、主题、更新状态），AI/TUN/自定义源放高级并可搜索；外观/操作/可访问性统一：主题、密度、字号缩放、减少动效、高对比、可见焦点；预安检对比度与 `prefers-reduced-motion`。验收：键盘-only 新建实例→启动；颜色审计无 AA 失败；新用户 5s 内找到开始/安装 | M（前端 IA+token+a11y 测试）；藏太深惹老手 → 搜索/最近用/快捷；密度切换破布局 → 视觉快照硬断言 |
| **R7** | **离线/弱网优先** | GD 离线文档拆三类依赖；ATL Play Offline；官方已下载可离线；HMCL 离线账户/皮肤；Modrinth 离线无证据；PCL #4334 说明网络可达性痛点 | 启动器更新与非必要远端请求不阻塞本地 UI/已装实例启动；元数据/图标/新闻/皮肤失败用占位+稍后重试；下载按域显示在线/离线状态，离线清队列提示不转圈；缓存上次成功版本/Java 清单仅浏览已安装并标时间戳/离线徽标；微软账号过期提示受限离线单人选项，遵平台规则不伪造在线身份。验收：断网启动已安装离线实例成功；断网首页无阻塞弹窗；恢复后任务可重试 | M–L；过期缓存假在线 → 标时间戳；不承诺离线多人；不削弱令牌刷新安全 |
| **R8** | **多下载源按域透明、可核验、可回退** | 松光已有下载源/代理/TUN；HMCL BMCLAPI/自动源/失败重试/并发；PCL #3213 选官方却请求 MCBBS；2.99.2 修“他源下载却带 Modrinth 统计参数”；ATL 说明 CF 搜索可能不准 | “下载与网络”诊断面板：每类资源当前首选域、备选、最近延迟/状态/时间、是否用户覆盖；任务显示“来源：官方/镜像/回退”；健康探测考虑并发/限流（避免探测伤害）；不改写主机或向非目标源注入参数；第三方翻译/遥测默认关或明示；镜像白名单/HTTPS/许可治理。验收：模拟首选超时自动降级且 UI 标注；阻断首选日志证明未请求已禁用源；一键恢复自动 | M；探测增流量/隐私 → 缓存与被动失败计数优先；社区镜像可用性/合规风险 → 默认官方+可移除镜像，不强制 |
| **R9** | **身份分层 + 令牌生命周期自助恢复** | GD 拆 Microsoft/GDL 并显示 token 态；Modrinth 删 auth 文件 bug；Prism #2302；HMCL 多次修 OAuth；松光已有离线/微软/Authlib | Launch identity（离线/微软/Authlib 决定启动与进服）≠ Service account（若未来云分享可选）≠ 本地设置/机密（令牌不进主题/实例导出/普通明文配置；日志诊断脱敏）；账号卡显示状态/上次验证/可用范围；一键刷新会话/重新登录/移除并保留存档；刷新失败自动状态转移不挂起启动。验收：过期有缓存按规则受限离线；无需删缓存文件即可重登；导出包无 token/邮箱 | M；错误放宽离线违反平台预期 → 只对合法已有内容受限单人；凭据落盘需安全评审（DPAPI/CredMan 若现状未确认则评估），共享机默认不记住 |
| **R10** | **可信分发与更新治理产品化** | PCL 2.99.1.0 ECDSA/增量回退完整包已核实；HMCL SHA-256/GPL/自验签；ATL 可复现构建；Prism/PCL/ATL 签名/误报摩擦 | 正式附件代码签名（EV/OV/Azure Trusted Signing 等可验证方案；预算允许优先）+ 真实下载声誉/误报申诉；发布页固定 SHA-256、源 commit/tag、变更摘要；更新清单独立签名、下载后验签再原子替换、增量失败回退完整包、保留上一可用版、失败自动回滚；灰度/延迟策略若用遥测须最小隐私；公开支持矩阵/旧版政策/无广告无捆绑无静默遥测承诺单一事实源。验收：CI 检附件签名+哈希；更新故障注入（截断/错签/写失败）全部回退旧版数据无损；README/下载页/release notes 版本一致 | M–L；签名证书/CI 私钥泄露高危 → HSM/托管签名/最小权限；签名不保证杀毒不误报，持续维护声誉；灰度遥测最小化 |

**建议推进顺序（仅为规划推理，不是承诺）：** 先做 **R2**（WebView2 是纯 Web UI 单点，失败时连诊断界面都看不到）、**R1**（首次成功启动转化）、**R4**（已有诊断能力的低风险产品化）与 **R10** 的签名/SHA/回滚基础；并行架构底座优先 **Job 状态机 + LaunchPipeline + Draft/Snapshot + 事务更新**；随后 **R3/R5/R7/R8/R9**；**R6** 可随主题/可访问性演进持续做。不要同时大改所有服务，先把安装/更新/备份这些写路径纳入统一事务与事件模型。

### 6.3 建议的松光参考架构（.NET 等价物，不换技术栈）

```
┌──────────────────────────── Avalonia 12 宿主（保持极简） ────────────────────────────┐
│  WebView2 可用性预检 ──失败──▶ 原生降级说明页（错误码/安装页/日志/复制诊断命令）        │
│  WebShellWindow：加载 http://127.0.0.1:48123/ui，窗口消息桥不承载业务                  │
└───────────────────────────────────┬──────────────────────────────────────────────────┘
                                    │ 加载 / fetch / SSE（本地令牌 + Origin 校验）
┌───────────────────────────────────▼──────────────────────────────────────────────────┐
│ ui/ 纯 Web 前端：实例、下载/内容、设置、主题、诊断、统一任务抽屉/灵动岛（同源 Job 投影）     │
└───────────────────────────────────┬──────────────────────────────────────────────────┘
                                    │ LocalApiService（HttpListener 网关，DTO+事件 schemaVersion）
┌───────────────────────────────────▼──────────────────────────────────────────────────┐
│ C# .NET 10 服务层：应用服务/领域/基础设施（不把业务写进宿主或前端）                         │
│  JobCenter/InstallJob 持久状态机  │ InstanceRepository Draft→Snapshot │ LaunchPipeline       │
│  DownloadClient（候选链/镜像/Range/校验）│ ContentStore（哈希寻址/分片锁/staging）             │
│  PackProvider & LoaderInstaller 适配器  │ RuntimeRepair/ArgumentBuilder                         │
│  ProcessRegistry（pidfile/孤儿对账/日志脱敏/限容）│ Updater（验签/原子切换/回滚）         │
│  ErrorCatalog+RedactingDiagnostics（按错误码→动作→脱敏包）                                  │
└───────────────┬───────────────────────────┬───────────────────────────┬──────────────────┘
                ▼                           ▼                           ▼
     JSON 配置/设置（version+schema 迁移）   SQLite/原子 JSON（Job/实例索引）   content store + libraries/assets/natives
```

**落地要点：**

- `LocalApiService` 已有拆分与单文件≤600 行约束；新任务中心/下载器建议作为域服务 partial 或独立服务类接入现有网关，不把长逻辑堆进 HTTP 端点或 `ui/launcher.js`。前端仍只消费 API/事件，禁止重复实现核心逻辑。
- 事件协议建议增量：保留现有 fetch API，新增 SSE（同源 127.0.0.1:48123）推送 Job/LaunchStep 快照；DTO 带 `schemaVersion`，前端契约测试守护；不用把整个本地通信改成复杂框架。
- 事务范围先聚焦“受管文件”：实例 manifest/版本 JSON/加载器补丁/Mods 清单/配置；用户存档不强纳入全量复制，至少不被误删；恢复点绑定 Job，可索引/清理/校验。

---

## 7. 独立复核结果与必须保留的限制

### 7.1 审计总览

- 复核 **83 条**：**confirmed 60 / corrected 14 / unverified 9**；按域：数字/排名证据 N 26（confirmed 23 / corrected 3）、关键排名 R 6（confirmed 2 / corrected 3 / unverified 1）、源码架构 A 24（confirmed 22 / corrected 2）、产品结论 P 27（confirmed 13 / corrected 6 / unverified 8）。
- **核心数字可复现**：14 仓 stars/forks/Release/日期/归档/仅 issue 数与 t1 一致或单调向上漂移；无方向或数量级错。t2 源码抽检无编造文件/行号/符号；两处重试语义修正；1 个新增静态隐患（ATL `tries++`，未运行复现）。t1/t2/t3 主线可信，修正后可进入最终报告，无阻断性错误。
- **14 条修正已在 §1–§6 吸收：**
  1. R-02 Modrinth“增长第一”降级为“头部中迭代/动作最密集挑战者”；Axolotl 发布更密但基数小；用户增长 unknown。
  2. R-05 BakaXL“中国第三”无数据依据 → 观察位；中国精确座次 unknown。
  3. R-06 Prism 官方原句是“third major release of 2026…”，仅指 major release，不是全年 Release 总数历史最多。
  4. N-04/N-16 许可证区分 GitHub API 原生 SPDX 与包级/文件归纳；Modrinth 是 apps/app+app-lib 包级 GPL。
  5. N-11 FTB App `published_at` 批量重写，不能当真实发布节奏。
  6. A-M4 Modrinth fetch 常量 2 对应最多 3 次总尝试（1 初始+2 重试）。
  7. A-ATL2 ATL `downloadRec` 最多 3 次总尝试；`tries++` 后置自增为静态可疑点待复验。
  8. P-03 PCL 2.99.2.0 主要新增两项，但还有多项优化/修复，“只新增”改。
  9. P-04 PCL 移除下载的泛化改为个案边界（§0.4）。
  10. P-05 PCL #3213 实际 created 2024-01-28 / closed 2024-02-19，非 2022-12-04。
  11. P-06 Prism #154 created 2022-10-20 reactions 54；#991 41 评论、reactions 61；#38 51 reactions；#2302 等；#1146 created 2023-06-10（非 2023-10-11）。
  12. P-18 GD 2022 博客 custom EULA 是历史计划；实际当前 LICENSE 为 BUSL-1.1。
  13. P-22 官方启动器版本：Mojang 官方渠道未取到；社区维护 Minecraft Wiki 二手记 3.47.2（Beta 12-15/Release 12-17）；官方 piston manifest 仅核实游戏版本 26.4.1（releaseTime 2026-12-17T14:36:40Z）。不把 Wiki 写成官方声明。
  14. 其他产品口径：BakaXL v3 强制更新/128 线程仅历史文档未验当前；GD 当前广告实况 unverified；Prism 离线条件仅 develop；Axolotl @hmxxwu 评论重取未复现已降 unverified；PCL 2.99.2“只新增”等已按上。设计模式 D1–D14 保留为机制归纳；反模式 X1–X10 事实底座成立但已带限定。

### 7.2 必须保留的九条限制

1. **数据时点与代理性质**：数字是 2026-12-23 20:07–20:53 UTC+8 快照（重取 20:39–20:52 见微幅上升）；star/fork/下载/播放是关注或分发代理，不是用户数、活跃或满意度。
2. **排名口径**：最热门第三方 Prism 仅基于公开代理综合；不写 Modrinth 增长第一；Axolotl 发布更频但小；最好用无客观单一赢家，场景选择是研究员判断；用户最多不写 Prism/HMCL；中国真实座次 unknown。
3. **下载/发布口径陷阱**：资产级 `download_count` 含自动更新/重复/镜像/CI；GD 旧版 90.8%、Axolotl 70.7% 是元数据；ATL 官网与 GitHub 不可混排；Modrinth/HMCL/PCL/Baka/FTB/GD Carbon 主渠道不公开；FTB `published_at` 异常不可当节奏。
4. **PCL2 个案边界**：停止提供下载是其自身被举报后被迫收缩（用户校正；公开 Release 只证自述“遵守法律法规”）；不是趋势、不适用于松光；不把移除下载/安装链路列为建议；松光保留完整下载/安装/加载器/修复能力。
5. **许可证非法律意见**：多仓 API 为 NOASSERTION/null，表中许可来自文件/包级归纳；HMCL AdditionRef 全文未取得、BUSL/PCL 自定义/MultiMC 混合非 OSI；代码复用前逐路径法务评估。
6. **架构仅静态阅读**：基于固定 SHA（GD Carbon 为 develop 非发布 tag），未编译/运行/性能实测；HMCL 核心依赖 JavaFX 属性类折中；Prism Forge/NeoForge processors 推断在服务端未验证；Modrinth 加载器细节/沙箱 OS 矩阵、GD 外部 daedalus 未完全验证；ATL `tries++` 为静态可疑点未运行复现；重试语义以本报告表格为准。
7. **产品未实机**：未点击 GUI、未测无障碍/键盘/缩放；GD 广告现况、版本发布日期、BakaXL 4 成熟度、官方启动器版本号未定；设计模式是机制归纳非效果因果；正向口碑多官方/QoL/issue 方向性信号非满意度统计；未复现的单条评论不作坚实论据。
8. **风险指控**：TLauncher spyware/挖矿/广告注入未核实，不写事实；仅引用其官网自述的风险；其他未裁决社区争议不作定论。
9. **覆盖缺口**：Reddit/英文论坛零样本、YouTube 无日期正文、V2EX 小样本偏旧、B 站无字幕；无公开 MAU/下载时间序列；中国区 Gitee/官网/网盘/QQ群/应用商店等不可见。结论只对证据范围负责，数据更新须重取。

---

## 8. 交付物索引与复现

> 包目录：`D:\Projects\松光启动器\docs\research\mc-launcher-study\`（git 尚未提交；仅新增文档，未改源码/测试/工作流）。原始只读源码克隆、API 原始 JSON/页面快照/复现脚本仍在 `D:\Projects\_research\mc-launcher-study\`，未搬入仓库。

| 文件 | 内容 | 备注 |
|---|---|---|
| [README.md](README.md) | **本报告：整合后的最终版** | 以本报告与审计修正为准 |
| [t1-market-usage-evidence-2026-12-23.md](t1-market-usage-evidence-2026-12-23.md) | 市场格局与使用度取证底稿（444 行） | 工作底稿；数字快照；泛化处按 §0.4 修正 |
| [t1-github-metrics-2026-12-23.csv](t1-github-metrics-2026-12-23.csv) | 14 仓星标/复刻/问题/发行/下载原始表 | `license_declared` 混归纳值，见审计 N-16 |
| [t1-bilibili-video-signals-2026-12-23.csv](t1-bilibili-video-signals-2026-12-23.csv) | B 站视频/播放/点赞信号 | 自选样本，非满意度 |
| [t2-architecture-deep-dive.md](t2-architecture-deep-dive.md) | 5 个源码项目深拆（742 行、10 张 Mermaid、固定 SHA 链接、矩阵、12 条架构建议、边界附录） | 工作底稿；重试语义以本报告/审计修正为准 |
| [t3-product-design.md](t3-product-design.md) | 8 产品 × 8 维、14 模式、10 反模式、R1–R10、103 来源 | 工作底稿；日期/计数/口径处按本报告与审计修正 |
| [t4-independent-audit.md](t4-independent-audit.md) | 独立审计主报告（83 条、修正表、残余风险） | 审计结论；可直接复核 |
| [t4-audit-table.csv](t4-audit-table.csv) | 83 条机器可读断言表（N26/R6/A24/P27） | 附表 |
| [t4-metrics-comparison.md](t4-metrics-comparison.md)、[t4-refetch-release-aggregate.csv](t4-refetch-release-aggregate.csv) | 重取对照与发行聚合 | 附表 |

外部原始证据与复现：`D:\Projects\_research\mc-launcher-study\repos\{hmcl,prism,modrinth-code,atlauncher,gdlauncher-carbon}`（浅克隆，工作树 0 改动）；`...\verify\raw\`（69 个 API JSON/页面快照/issue 元数据/评论）；`...\verify\refetch\{aggregate.py,issues.py,scan.py,render_claims.py,metrics_table.py}`；`...\verify\claims.json`。

### 主要一手来源

- **仓库/Release：** [PrismLauncher](https://github.com/PrismLauncher/PrismLauncher)（[12.0.0](https://github.com/PrismLauncher/PrismLauncher/releases/tag/12.0.0)）；[HMCL](https://github.com/HMCL-dev/HMCL)（稳定 [v3.17.3](https://github.com/HMCL-dev/HMCL/releases/tag/v3.17.3)）；[modrinth/code](https://github.com/modrinth/code)（[v0.25.1](https://github.com/modrinth/code/releases/tag/v0.25.1)）；[ATLauncher](https://github.com/ATLauncher/ATLauncher)（v3.4.43.1）；[GDLauncher legacy](https://github.com/gorilla-devs/GDLauncher) / [GDLauncher-Carbon](https://github.com/gorilla-devs/GDLauncher-Carbon)；[Meloong-Git/PCL](https://github.com/Meloong-Git/PCL)（[2.99.0.0](https://github.com/Meloong-Git/PCL/releases/tag/2.99.0.0)、[2.99.1.0](https://github.com/Meloong-Git/PCL/releases/tag/2.99.1.0)、[2.99.2.0](https://github.com/Meloong-Git/PCL/releases/tag/2.99.2.0)）；[BakaXL](https://github.com/BakaXL-Launcher/BakaXL)（[4.0.4](https://github.com/BakaXL-Launcher/BakaXL/releases/tag/4.0.4)）；[XMCL](https://github.com/Voxelum/x-minecraft-launcher)；[Axolotl](https://github.com/Axolotl-Launcher/Axolotl)；[MultiMC](https://github.com/MultiMC/Launcher)（[重启公告](https://multimc.org/posts/a-new-start.html)）。
- **官方/产品页：** HMCL FAQ/稳定版更新日志；Prism [troubleshooting](https://prismlauncher.org/wiki/overview/troubleshooting/) / [FAQ](https://prismlauncher.org/wiki/overview/faq/) / meta `https://meta.prismlauncher.org/v1/`；Modrinth [news](https://modrinth.com/news) 与 `support.modrinth.com` 的 Invalid session / WebView2 帮助；GD 官网/docs/2022-11-01 blog；[ATLauncher stats](https://www.atlauncher.com/stats) 与其官方 wiki 仓库；PCL2Help Defender 页；BakaXL v4 帮助；[Minecraft Wiki Launcher_3.47.2](https://minecraft.wiki/w/Launcher_3.47.2)；Mojang piston [version_manifest_v2.json](https://piston-meta.mojang.com/mc/game/version_manifest_v2.json)；[TLauncher](https://tlauncher.org/en/) / [隐私政策](https://tlauncher.org/en/privacy-policy.html)。
- 全部逐条 URL/日期/引文与源码行号见 t1–t4 底稿及审计表；本报告只在易变数字与高影响结论处内联摘要。

---

**最终整合时点：2026-12-23（UTC+8）｜结论随快照与修复修正而变；复核证据存档见 t4。**
