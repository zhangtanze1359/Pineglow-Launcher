# Minecraft 启动器市场与使用度证据底稿

**取证时点：2026-12-23（UTC+8）｜执行：landscape（t1，agency-research-synthesist）｜只读调研，未修改仓库源码**

> 标记约定：**【已核实】** = 本次直接取得一手 API / 官方页面 / 官方发布说明；**【已核实·二手】** = 取得可信二手页面但一手页面本次不可达；**【派生】** = 由已核实数字计算，非官方口径；**【未核实】** = 仅见传闻/营销/单一低等级来源；**【unknown】** = 本次无法取得。

---

## 0. 先给结论

| 问题 | 结论（2026-12-23 可得证据下） | 证据强度 | 置信度 |
|---|---|---|---|
| 综合最热门（第三方桌面启动器） | **Prism Launcher**：GitHub star、公开可量化的二进制下载量、近一年发布节奏、英文教程热度均居第三方桌面第一；**Modrinth App** 是增长动能最强挑战者（90 天 19 次发布，2026 年连续上线共享实例/服务器直连/设置同步/沙箱） | 中—强（多源一致，但均为公开代理指标） | 中高 |
| 最好用（体验/口碑） | **没有单一赢家，必须分场景**：Modrinth 生态整合包玩家 → **Modrinth App**；重度多实例/开源可控/跨平台 → **Prism Launcher**；中文 Windows 新装且仍需要「下载游戏 + 管理 Mod/整合包」→ **HMCL**（PCL2 已于 2026-10-20 因合规停止提供 MC 下载） | 中（功能事实强，体验结论来自公开评论/视频标题，未做实测） | 中 |
| 使用人数最多（可得证据下） | **含官方启动器：官方 Minecraft Launcher 结构性最大（默认分发渠道、无公开 MAU，属推断）**；**第三方中可量化的累计下载量第一：Prism Launcher（GitHub 二进制资产 14,885,980 次）**；中国桌面市场 HMCL 与 PCL2 并列头部，但两者均无公开用户数/下载数，无法给出真实排名 | 中（官方为推断；第三方下载量非唯一用户） | 官方：中；第三方排名：中；中国市场精确排名：低 |
| 面向松光启动器的核心对标短名单 | **一线 4 个：Prism Launcher、Modrinth App、HMCL、PCL2**；观察位：**BakaXL 4.0、XMCL、Axolotl Launcher**；历史/反面参照：MultiMC、ATLauncher、GDLauncher、TLauncher（仅风险，不进短名单） | — | — |

**2026 年改变格局的 6 件事（均直接影响“谁最好用/谁在增长”）：**

1. **PCL2 停止提供 MC 下载功能。** `2.99.0.0`（2026-10-20）发布说明原文：「为遵守相关法律法规，PCL 不再提供 MC 下载功能，非常抱歉 qwq……」；后续 `2.99.2.0`（2026-12-20）只新增地图下载与社区资源简介翻译，并写下「2.100.0.0 这个版本号留一留吧，万一哪天就活了呢……」。用户 issue #9650 也确认「原版游戏」下载入口已不再提供。**已核实**（[release 2.99.0.0](https://github.com/Meloong-Git/PCL/releases/tag/2.99.0.0)、[2.99.2.0](https://github.com/Meloong-Git/PCL/releases/tag/2.99.2.0)、[issue #9650](https://github.com/Meloong-Git/PCL/issues/9650)）。
2. **BakaXL 4.0 于 2026-12 正式发布。** GitHub `4.0.0` 正式版 2026-12-07、`4.0.4` 2026-12-19；官方账号 TT702 于 2026-12-11 发布 B 站视频《全新一代 BakaXL 启动器 | BakaXL 4.0》（37,641 播放）。README 仍写「4.0.0-Bunny 抢先体验」已滞后于 Release 状态，以 Release 为准。**已核实**（[release 4.0.4](https://github.com/BakaXL-Launcher/BakaXL/releases/tag/4.0.4)、[官方视频 BV1qRC4zaEQq](https://www.bilibili.com/video/BV1qRC4zaEQq)）。
3. **Modrinth 于 2026-06-15 宣布加入 Spark Universe**；Modrinth App 90 天内发布 19 个版本，2026-12-01 上线 sandboxing 测试、2026-11-02 服务器直连、2026-09-07 设置同步。**已核实**（[Modrinth News](https://modrinth.com/news)、[App v0.25.1](https://github.com/modrinth/code/releases/tag/v0.25.1)）。
4. **MultiMC 于 2026-11-15 宣布重启（“A new start”）**：新构建/发布系统、新更新器、Latest/Testing/Stable 三档、主题系统、ARM64/Qt6 计划；作者自承「单独安装 Mod、更新整合包、更多平台（尤其 CurseForge）」仍是待办。**已核实**（[MultiMC: A new start](https://multimc.org/posts/a-new-start.html)）。
5. **Axolotl Launcher 成为 2026 年新进入者**：仓库 2026-07-13 创建，到 2026-12-23 已有 1,031 star、121 个 release、最新 v1.11.6（2026-12-18），GitHub 非元数据资产下载 75,438 次；B 站推广视频 23,199 播放。**已核实**（[GitHub](https://github.com/Axolotl-Launcher/Axolotl)、[官网](https://axlmc.org/)、[B 站 BV1d1CuzyE54](https://www.bilibili.com/video/BV1d1CuzyE54)）。
6. **GDLauncher 旧版已归档，Carbon 为重写版但 GitHub 不发 Release**：官网下载实际重定向到 `GDLauncher__2.0.40__win__x64.exe`；Carbon 仓库 249 star、0 个 GitHub Release、最近 push 2026-12-22。**已核实**（`curl -I https://gdlauncher.com/download/windows` 的 Location 头；[Carbon 仓库](https://github.com/gorilla-devs/GDLauncher-Carbon)）。

> ⚠️ **风险观察（未核实但需告知用户）**：B 站 2026-12 出现多条标题为「PCL2 完美复活 / 恢复全部功能」的非官方视频（如 BV1GWSFzhEuZ，2026-12-21，1,435 播放，简介含短链），与官方 GitHub 仍持续发版、但已移除原版下载的事实并存。此类内容**不是 PCL 官方发布**，属于借用「PCL2 复活」焦虑的引流/分发，疑似仿冒或二次打包，本次未下载验证，一律标**【未核实/不建议使用】**。

---

## 1. 取证范围、方法与边界

- **对象**：Prism Launcher、Modrinth App、HMCL、Plain Craft Launcher 2（PCL2）、BakaXL、ATLauncher、GDLauncher、Minecraft 官方启动器、MultiMC、TLauncher；补充有独立热度/口碑证据的 **XMCL、FTB App、Fold Craft Launcher（FCL）、Zalith Launcher 2、Axolotl Launcher**；区分 **Lunar Client（游戏客户端，不是通用启动器）**。
- **口径**：本稿把「启动器」限定为负责账号、版本/实例、下载、Java/加载器安装与启动的通用程序；Lunar Client 是自带启动器的修改版客户端，只单列说明，不参与启动器排名。
- **实际取证渠道与时间窗（2026-12-23 UTC+8）**：
  - 20:07–20:12：`gh api`（已登录 GitHub 账号的 REST API；仓库元数据、全部 Release 分页、Search issues）。
  - 20:10–20:22：官方站点/官方新闻/发布说明直连（`curl`、`web_fetch`）。
  - 20:13–20:18：B 站搜索/视频详情/评论（`agent-reach bilibili` + `api.bilibili.com/x/web-interface/view`、`x/v2/reply`）；YouTube 搜索（`agent-reach youtube search`，仅拿到标题/作者/累计播放，**拿不到发布日期**，读取详情被机器人校验拦截）；V2EX 搜索索引 + 读帖（`sov2ex.com/api/search`、`agent-reach v2ex read`）。
- **工具故障与缺口（据实记录）**：内置 `web_search` 返回 HTTP 401；`agent-reach web` / `reddit` 返回 RATE_LIMITED 或 NEED_SETUP；Reddit 网页/JSON/镜像均被 403/登录墙/429 拦截；B 站字幕需登录未取。**因此 Reddit 与英文论坛口碑本次为零样本**，这是本稿最大覆盖缺口（见 §6）。
- **证据分级**：A = GitHub REST/官方 Release 正文/官方统计页；B = 官方站点自述、官方自选证言、第三方平台累计计数；C = 单条社区评论、视频标题推断、Wikipedia 草稿等弱证据。结论只用 A/B 支撑，C 只作定性示例。

---

## 2. 候选池表

### 2.1 桌面主线（Windows / macOS / Linux）

| 名称 | 所属 / 维护方 | 平台 | 开源与许可证 | 最新版本（发布日期） | 最近维护活跃度（至 2026-12-23） | 定位一句话 |
|---|---|---|---|---|---|---|
| **Prism Launcher** | Prism Launcher Contributors（社区团队，非 Mojang 关联） | Win / macOS / Linux / Steam Deck | **GPL-3.0**，开源 | **12.0.0**（2026-12-01） | 近 90 天 3 个 Release（2 稳定），近一年 15 个；最近 push 2026-12-23 | 从 MultiMC 血统走出的开源多实例管理标杆，面向重度 Mod/整合包玩家 |
| **Modrinth App** | Rinth, Inc.（Modrinth）；2026-06-15 起隶属 Spark Universe | Win / macOS / Linux | **GPL-3.0-only**（`apps/app` 源码；monorepo 其余组件各自许可） | **v0.25.1**（2026-12-21） | 近 90 天 **19** 个版本，近一年 116 个；最近 push 2026-12-21 | 与 Modrinth 内容平台/服务器/社交深度整合的现代 Mod 管理型启动器 |
| **HMCL**（Hello Minecraft! Launcher） | HMCL-dev 社区（作者 huangyuhui；官网版权 huangyuhui） | Win / macOS / Linux / FreeBSD | **GPL-3.0**，开源 | 稳定版 **v3.17.3**（2026-11-27）；最新开发版 v3.18.0.370（2026-12-09） | 近 90 天 16 个 Release（2 稳定），近一年 78 个；最近 push 2026-12-22 | 十二年历史的中文全功能开源启动器，稳定版仍保留游戏下载与完整安装链路 |
| **Plain Craft Launcher 2（PCL2）** | 龙腾猫跃（LTCat）/ 成都瓜皮龙科技有限公司（meloong.com 版权与备案） | Windows（.NET Framework 4.8，历史版本 VB.NET，逐步迁 C#） | **源码可见但非 OSI 开源**：仓库含大部分源码，采用自定义《PCL 分发有限许可》+ 合理使用指南，非 GPL/MIT | **2.99.2.0**（2026-12-20） | 近 90 天 5 个 Release，近一年 23 个；最近 push 2026-12-20；**2026-10-20 起不再提供 MC 原版下载** | 国内最知名的「极简好用」Windows 启动器，2026-10 因合规移除游戏下载，转为存量与社区资源管理 |
| **BakaXL** | BakaXL 项目组（公开活动账号 TT702；赞助链接 @TT702） | Win x86_64 / arm64、Linux deb/rpm、macOS universal（4.0 起） | **不完全开源**；仓库为项目门户/发布/问题跟踪，无 SPDX 许可证（GitHub license=none） | **4.0.4**（2026-12-19）；4.0 正式版 2026-12-07 | 近 90 天 23 个 Release（含 5 个稳定），均为 4.0 时代；最近 push 2026-12-22 | 2026-12 完成 4.0 大改版的二次元风格国产启动器，跨平台重启，体量较小但讨论度回升 |
| **ATLauncher** | ATLauncher 团队（官网 © 2012–2026） | Win / macOS / Linux（Java） | **GPL-3.0**，开源 | **v3.4.43.1**（2026-12-15） | 近 90 天 3 个 Release，近一年 9 个；最近 push 2026-12-20 | 老牌 Swing 整合包启动器，内置 142 个官方整合包并聚合 CurseForge/Modrinth/Technic，稳定但用户盘老化 |
| **GDLauncher** | GorillaDevs, Inc. | Win / macOS / Linux | 旧版 GPL-3.0 已归档；**Carbon 为 BUSL-1.1（Change License GPLv3，非 OSI 开源）** | 旧版 v1.1.30（2023-01-29）；Carbon 官网下载版本 **2.0.40**（发布日期 unknown） | Carbon 仓库近 90 天 0 个 GitHub Release（最近 push 2026-12-22）；旧仓库 archived | 早期以「一键 CurseForge/Modrinth + 云分享」出圈的启动器，现处于 Carbon 重写后的低调运营期 |
| **MultiMC** | MultiMC Contributors（peterix；非 Mojang 关联） | Win / macOS / Linux | **混合/自定义**：部分 Apache-2.0、部分 MS-PL，COPYING 附加条款；源码「仅供协作」，品牌/API key 不可复用，非标准 OSI 许可 | 官网**未标注**当前稳定版版本号（unknown）；GitHub 最新 Release **0.6.14（2021-12-09）**；官网 0.7.0 公告 **2023-02-03**（宣布放弃稳定版概念）；2026-11-15 重启更新器与 Stable 档 | 近 90 天/一年 GitHub Release 均 0；最近 push 2026-11-30；2026-11-15 作者发布重启长文，开发恢复中 | 多实例启动器的开创者与 Prism 的精神源头；2026 年底刚复活，功能上承认还缺 Mod 单装/整合包更新/更多平台 |
| **Minecraft 官方启动器** | Mojang Studios（Microsoft） | Win / macOS / Linux | **闭源**，不提供源代码 | **3.47.2**（2026-12-17，Beta 12-15） | 持续更新（Minecraft Wiki 版本表显示 3.4x 高频迭代）；本次未取到官方更新日志原页 | 官方默认游戏下载与启动入口，覆盖 Java/Bedrock/Dungeons 等；有正版门槛，Mod 整合能力弱 |
| **XMCL** | Voxelum（作者 ci010）及社区贡献者 | Win / macOS / Linux | **MIT**，开源 | **v0.77.3**（2026-12-20） | 近 90 天 11 个 Release，近一年 53 个；最近 push 2026-12-23 | 现代 UX 的开源多加载器/多实例启动器，支持 Forge/Fabric/Quilt/NeoForge/OptiFine/LabyMod 与实验性 Bedrock |
| **FTB App** | Feed The Beast Ltd（FTBTeam） | Win / macOS / Linux（Electron） | **LGPL-2.1**（前端仓库） | **v1.30.0**（2026-06-26）；官网安装包版本 unknown | 近 90 天 0 个 GitHub Release，近一年 51 个；最近 push 2026-12-22 | FTB 官方整合包桌面客户端，也可管理 CurseForge 整合包；靠应用内广告支持，生态封闭、体量小 |

### 2.2 补充候选、移动端、客户端与高风险对象

| 名称 | 类别 | 所属 / 维护方 | 平台 | 开源与许可 | 最新版本（日期） | 活跃度 | 定位 / 处理 |
|---|---|---|---|---|---|---|---|
| **Fold Craft Launcher（FCL）** | 启动器（Android） | FCL-Team | Android | **GPL-3.0**，开源 | **1.3.5.4**（2026-12-22） | 近 90 天 20 个 Release，近一年 79 个；push 2026-12-23 | 安卓上运行 Java 版 MC 的主流启动器之一；GitHub 下载量很大，但不与 Windows 桌面直接竞争 |
| **Zalith Launcher 2** | 启动器（Android） | ZalithLauncher 团队 | Android | **GPL-3.0**，开源 | **2.9.3**（2026-12-12） | 近 90 天 12 个 Release，近一年 52 个；push 2026-12-21 | 原 Zalith Launcher 已归档，2 代接棒；安卓端另一主流，与 FCL 同赛道 |
| **Axolotl Launcher** | 启动器（新进入者，桌面） | Axolotl Launcher 独立社区（赞助方含雨云、CodeFlow、FastAI） | Win / macOS / Linux | 桌面包 **GPL-3.0-only**（仓库 COPYING 为多许可说明，SPDX=NOASSERTION） | **v1.11.6**（2026-12-18） | 2026-07-13 建仓，121 个 Release；近 90 天 34 个；push 2026-12-23 | 「你的最后一款 MC 启动器」：Rust，Modrinth/CurseForge、国内镜像、DoH、离线模式、主题；2026 年增长最快的新秀之一 |
| **TLauncher** | 启动器（争议对象） | TLauncher Inc.（塞舌尔） | Win / macOS / Linux（官网列多平台安装包） | **闭源**；站点自称软件含广告，另有 Premium | 官网称当前 **TLauncher 2.9319**（发布日期未列） | 官网称持续开发；无可核验发布节奏 | 面向盗版/离线生态的俄语系老牌启动器；数据收集与广告模式存在明确风险，单独见 §4.3，不进主流排名 |
| **Lunar Client** | **游戏客户端，不是通用启动器** | Moonsworth / Lunar Client | Win / macOS / Linux | 闭源 | 官网未给版本号；新闻更新于约 15 天前 | 持续运营 | 自带安装/启动器的修改版客户端（65+ 修改、官方宣称 2× 帧率），只作客户端赛道参照，不参与启动器比较 |

---

## 3. 使用度指标

### 3.1 GitHub 仓库与社区规模（GitHub REST，取数 2026-12-23 20:07–20:12 UTC+8）

| 仓库 / 候选 | Stars | Forks | Watchers | Open issues（含 PR，API 原值） | Open issues（仅 issue，Search API） | 备注 |
|---|---:|---:|---:|---:|---:|---|
| [PrismLauncher/PrismLauncher](https://github.com/PrismLauncher/PrismLauncher) | **11,462** | 1,807 | 49 | 591 | **518** | 第三方桌面第一 |
| [HMCL-dev/HMCL](https://github.com/HMCL-dev/HMCL) | **11,279** | 1,316 | 103 | 548 | **459** | 与 Prism 仅差 183 star |
| [Meloong-Git/PCL](https://github.com/Meloong-Git/PCL) | **10,116** | 1,680 | 32 | 281 | **208** | fork 数高于 HMCL；仓库同时承载问题反馈 |
| [modrinth/code](https://github.com/modrinth/code) | 2,623 | 721 | 13 | 1,098 | **1,058** | **monorepo**（网站+API+App+文档），issue 数不等于 App 单独 |
| [Voxelum/x-minecraft-launcher](https://github.com/Voxelum/x-minecraft-launcher) | 1,748 | 232 | 16 | 56 | **38** | 低 open issue，维护响应好 |
| [gorilla-devs/GDLauncher](https://github.com/gorilla-devs/GDLauncher)（旧） | 1,188 | 232 | 25 | 450 | **444** | 已 archived |
| [Axolotl-Launcher/Axolotl](https://github.com/Axolotl-Launcher/Axolotl) | 1,031 | 103 | 1 | 147 | **116** | 建仓 2026-07-13，5 个月千星 |
| [ATLauncher/ATLauncher](https://github.com/ATLauncher/ATLauncher) | 867 | 244 | 25 | 132 | **132** | 老项目 |
| [BakaXL-Launcher/BakaXL](https://github.com/BakaXL-Launcher/BakaXL) | 569 | 52 | 14 | 231 | **231** | 门户/issue 仓库；open issue 几乎全是 issue |
| [MultiMC/Launcher](https://github.com/MultiMC/Launcher) | 4,709 | 1,053 | 87 | 308 | **300** | 历史影响力大，active 度低 |
| [gorilla-devs/GDLauncher-Carbon](https://github.com/gorilla-devs/GDLauncher-Carbon) | 249 | 45 | 8 | 56 | **54** | 重写版未承接旧仓库热度 |
| [FTBTeam/FTB-App](https://github.com/FTBTeam/FTB-App) | 129 | 32 | 9 | 29 | **29** | 小众官方客户端 |
| [ZalithLauncher/ZalithLauncher2](https://github.com/ZalithLauncher/ZalithLauncher2) | 2,483 | 794 | 48 | 141 | **138** | Android |
| [FCL-Team/FoldCraftLauncher](https://github.com/FCL-Team/FoldCraftLauncher) | 5,435 | 421 | 63 | 361 | **350** | Android 第一梯队 |
| TLauncher / 官方启动器 / Lunar Client | unknown | unknown | unknown | unknown | unknown | 闭源、无对应官方 GitHub 仓库 |

> 说明：`open_issues_count` 含 PR；「仅 issue」来自 `search/issues?q=repo:OWNER/REPO is:issue is:open`。Star/fork 是开发者与关注度信号，**不是用户数**；中国用户大量通过网盘/QQ 群/官网下载，GitHub star 会系统性低估国产启动器。

### 3.2 GitHub Releases、资产下载量与发布节奏（取数 2026-12-23 20:07–20:12 UTC+8）

| 候选 | Release 总数（非 draft） | 最新 Release（published_at） | 近 90 天 Release 数 | GitHub 资产下载：非元数据（二进制/安装包等） | 被剔除的元数据资产下载 | 最新版资产下载合计（含元数据） |
|---|---:|---|---:|---:|---:|---:|
| **Prism Launcher** | 36 | 12.0.0（2026-12-01 10:26 UTC） | 3（稳定 2） | **14,885,980** | 126,200 | 679,052 |
| **Modrinth App** | 148 | v0.25.1（2026-12-21 21:44 UTC） | 19 | **1,108,643** | 0 | 861 |
| **HMCL** | 367 | v3.18.0.370（2026-12-09，预发布）；稳定 v3.17.3（2026-11-27） | 16（稳定 2） | **1,495,888** | 0 | 最新预发布 8,613；最近稳定 34,036 |
| **PCL2** | 91 | 2.99.2.0（2026-12-20 09:15 UTC） | 5 | **0（无资产）** | 0 | 0 |
| **BakaXL** | 44（均为 2026-06-20 起 4.0 时代） | 4.0.4（2026-12-19 20:36 UTC） | 23（稳定 5） | **15,050** | 0 | 309 |
| **ATLauncher** | 230（2016 起） | v3.4.43.1（2026-12-15 03:58 UTC） | 3 | **144,046** | 0 | 1,852 |
| **GDLauncher Carbon** | 0 | 无 GitHub Release；官网 2.0.40 | 0 | 0 | 0 | — |
| **GDLauncher 旧版** | 94 | v1.1.30（2023-01-29） | 0 | **4,399,185** | **43,415,610** | 26,440,329（其中 22,983,229 来自 `latest.yml`） |
| **MultiMC** | 17 | 0.6.14（2021-12-09）；官网 0.7.0 为 2023-02-03 | 0 | **45,409** | 0 | 0（0.6.14 无资产；下载量来自历史 Release） |
| **XMCL** | 243 | v0.77.3（2026-12-20 04:26 UTC） | 11 | **3,307,248** | 760,077 | 16,135 |
| **FTB App** | 51 | v1.30.0（2026-06-26 11:53 UTC） | 0 | 0（无资产） | 0 | 0 |
| **FCL（Android）** | 205 | 1.3.5.4（2026-12-22 02:38 UTC） | 20 | **9,993,118** | 0 | 13,720 |
| **Zalith Launcher 2（Android）** | 75 | 2.9.3（2026-12-12 11:51 UTC） | 12 | **4,127,642** | 69,049 | 121,529 |
| **Axolotl Launcher** | 121 | v1.11.6（2026-12-18 18:02 UTC） | 34 | **75,438** | **182,502** | 最新显式资产合计见下 |

**最新版代表性资产（已核实）：**
- Prism 12.0.0：`PrismLauncher-Windows-MSVC-Setup-12.0.0.exe` **508,120**；macOS zip 50,478；MinGW 便携包 42,630；Linux AppImage 18,663；Windows arm64 安装器 12,512。历史单资产最高为 `PrismLauncher-Windows-MSVC-Setup-9.4.exe` **2,139,513**。
- HMCL v3.18.0.370（预发布）：exe 6,205、jar 1,788、deb 408、sh 212；稳定 v3.17.3：exe 18,089（该版合计 34,036）。历史单资产最高 `HMCL-3.5.5.exe` 37,015。
- Modrinth App v0.25.1：deb 680、Windows x64 setup 102、AppImage 18、dmg 14、rpm 各 13–14、arm64 setup 10；历史单资产最高 `Modrinth.App_0.19.2_amd64.deb` 20,456。
- BakaXL 4.0.4：Windows x86_64 250、Windows arm64 25、deb 17、macOS dmg 12、rpm 5。
- ATLauncher 3.4.43.1：jar 904、zip 688、exe 260。历史单资产最高 `ATLauncher-3.4.40.4.zip` 8,553。
- XMCL 0.77.3：`xmcl-0.77.3-win32-x64.appx` 11,744；其余 asar/zip/AppImage/deb 均数百。历史单资产最高 `xmcl-0.54.4-win32-x64.appx` 234,929。
- FCL 1.3.5.4：arm64-v8a apk **11,936**、all apk 1,317、armeabi-v7a 224、x86_64 159、x86 84。历史单资产最高 `FCL-release-1.1.6.1-all.apk` 188,416。
- Zalith2 2.9.3：arm64-v8a apk **99,190**、通用 apk 12,078、armeabi-v7a 3,528、x86_64 1,415、x86 1,370；mapping/校验文件数百。历史最高 `ZalithLauncher-2.3.3-arm64-v8a.apk` 187,311。
- Axolotl v1.11.6：NSIS zip 1,327、modern setup exe 935、portable zip 400、NSIS setup exe 304、AppImage 169、deb 141（其「非元数据」全历史合计 75,438）。

### 3.3 口径陷阱：为什么不能直接看「总下载量」

1. **`download_count` 是资产级下载事件，不是用户数/安装量。** 它包含同一用户重复下载、自动更新器、镜像/代理、CI、爬虫与安全扫描；无法去重，也不含 CDN/应用商店/网盘/包管理器分发。
2. **元数据文件会严重污染总量（本次实测）：**
   - GDLauncher 旧版全部资产原始总和 **47,814,795**，其中 **43,415,610（90.8%）** 是 `latest.yml` / `latest-linux.yml` 等自动更新元数据；仅 v1.1.30 的 `latest.yml` 就有 **22,983,229** 次，而同一版本 Windows 安装包只有 **1,443,461** 次。若拿 4,781 万说「用户数」会夸大近一个数量级。
   - Axolotl 原始资产总和 **257,934**，其中 **182,502（70.8%）** 是元数据，二进制相关只剩 **75,438**。
   - XMCL 原始总和 **4,067,325**，其中 760,077 是 `latest*.yml` / asar 校验类，非元数据合计 **3,307,248**。
3. **GitHub 只是分发渠道之一，且不同项目主渠道不同：**
   - ATLauncher 官网统计累计 **19,718,180** 次下载，而 GitHub 资产历史合计仅 **144,046**（相差约 137 倍）→ 主分发在官网/启动器自动更新。
   - Prism 官网 Windows 下载按钮直接指向 GitHub Release 资产，因此 GitHub 14.89M 较接近主渠道，但仍不含 Flathub、WinGet、Chocolatey、Scoop、PortableApps、MacPorts 等。
   - Modrinth App 官网提供自有下载入口，GitHub 仅 1.11M，主渠道下载数未公开 → 真实量 **unknown**。
   - PCL2、FTB App 的 GitHub Release 无任何资产；HMCL 官网「稳定版」导向 ctfile 网盘（含访问密码），GitHub 仅覆盖部分渠道；BakaXL 官网/QQ 群/可能网盘分发未计入 → 这些项目的真实下载量均 **unknown**。
4. **结论**：下表「GitHub 二进制资产下载」只能用于**同一口径下的横向下限比较**，不能当作用户规模，也不能用 star 数替代。

### 3.4 官方 / 商店 / 数据平台可得的下载量或用户数字

| 来源（URL） | 数字（原文/原值） | 口径与解读 | 取数时间 | 标记 |
|---|---|---|---|---|
| [ATLauncher Stats](https://atlauncher.com/stats) | 「**19,718,180** times in total」；「In the last 24 hours a total of **1,737** hours have been played」 | 官方自报。下载是 2013 年至今累计事件，非用户数；24h 游戏时长折合 **约 72.4 人平均同时在线**（1,737÷24，**派生**，假设统计覆盖全体且均匀分布），说明**当前日活盘子很小**、历史下载沉淀极大 | 2026-12-23 20:10 | 已核实（官方）；72.4 为派生 |
| [XMCL 官网](https://xmcl.app/en/) | 「**3.6M** Downloads / 1.7K Stars / 225 Forks / 59 Open issues」 | 官网自述为「GitHub 仓库构建快照」，非实时；本次 API 实测非元数据 GitHub 下载 3,307,248、1,748 star、232 fork、仅 issue 38 open。3.6M 与 GitHub 量级吻合，仍属下载事件 | 2026-12-23 20:11 | 官方自述 + API 交叉核实（有版本漂移） |
| [GDLauncher 下载页](https://gdlauncher.com/download/windows) | 302 → `https://cdn-raw.gdl.gg/launcher/GDLauncher__2.0.40__win__x64.exe` | 确认官网当前分发版本 **2.0.40**；下载次数与发布日期未公开 | 2026-12-23 20:20 | 已核实（HTTP 头）；用户数 unknown |
| [HMCL 官网](https://hmcl.huangyuhui.net/) / [下载页](https://hmcl.huangyuhui.net/download/) | 「十二年历史」「至少 110 位贡献者」；下载按钮指向 ctfile 网盘，无计数 | 官网未公布下载量/用户数；GitHub 1,495,888 为下限 | 2026-12-23 20:10 | 已核实（页面）；下载量 unknown |
| [HMCL 稳定版更新日志](https://docs.hmcl.net/changelog/stable.html) | v3.17.3 说明：Minecraft 26.1+ 的 FreeType 高危漏洞，新实例用修复版库，旧实例升级后自动替换 | 证明 HMCL **仍提供并修复新安装/游戏下载链路**（与 PCL 形成对比）；非用户数 | 2026-12-23 20:16 | 已核实 |
| [PCL 官网](https://meloong.com/pcl) / [GitHub Releases](https://github.com/Meloong-Git/PCL/releases) | 官网只有一个「下载」按钮指向爱发电页面，无版本/计数；GitHub Release 全为 0 资产 | 下载量、用户数、日活均 **unknown**；只能用 10,116 star、91 个 Release、B 站教程热度作间接证据 | 2026-12-23 20:10 | 已核实（无数据）；数字 unknown |
| [Modrinth API /v2/statistics](https://api.modrinth.com/v2/statistics) | `projects=173094, versions=1686989, authors=74702, files=1828894` | 平台生态规模，**不是 App 用户数**；Modrinth App 下载/MAU 未公开 | 2026-12-23 20:22 | 已核实；App 用户数 unknown |
| [Prism 官网下载页](https://prismlauncher.org/download/windows/) | 下载直链指向 GitHub Release 12.0.0 资产；无用户数 | 官网无统计页；GitHub 14.89M 非元数据资产是可得最接近的整体量，仍是下载事件 | 2026-12-23 20:10 | 已核实；用户数 unknown |
| [BakaXL README](https://github.com/BakaXL-Launcher/BakaXL) / Releases | 无官方下载/用户数字；4.0 起 GitHub 44 个 Release 共 15,050 次非元数据下载 | 官方渠道（官网/QQ群）下载未计数；真实用户 unknown | 2026-12-23 20:10 | 已核实；数字 unknown |
| [TLauncher 官网](https://tlauncher.org/) | 「TLauncher 2.9319 at the moment」「most of them use our launcher」 | 营销话术，无数字、无方法；下载量/用户数 **unknown** | 2026-12-23 20:11 | 未核实（营销声明） |
| [MultiMC 官网](https://multimc.org/) | 未给版本号；下载为 `files.multimc.org` 静态包，无计数 | 下载量/用户数 unknown；只能确认 2026-11-15 重启与更新器 | 2026-12-23 20:19 | 已核实（无数据） |
| [FTB App 官网](https://www.feed-the-beast.com/ftb-app) | 明确「directly supporting FTB via the in-app ads」 | 有广告变现；无下载/用户数 | 2026-12-23 20:19 | 已核实；数字 unknown |
| [Lunar Client 官网](https://www.lunarclient.com/) | 「The #1 Free Minecraft Client」「65+ Modifications」「More than 2x Boosted Frames」 | 客户端厂商宣传，无独立用户数；不参与启动器排名 | 2026-12-23 20:11 | 厂商声明，未独立核实 |
| [Minecraft Wiki: Minecraft Launcher](https://minecraft.wiki/w/Minecraft_Launcher) / [Launcher 3.47.2](https://minecraft.wiki/w/Launcher_3.47.2) | 最新 **3.47.2**，Release **2026-12-17**；闭源、Mojang Studios | 官方未公布启动器用户数；Wiki 为社区维护，非 Mojang 官方文档 | 2026-12-23 20:20 | 已核实·二手；用户数 unknown |

### 3.5 GitHub 非元数据资产下载排序（仅同口径比较，非用户数）

| 排名 | 候选 | 类型 | 非元数据下载量 | 备注 |
|---:|---|---|---:|---|
| 1 | Prism Launcher | 桌面 | **14,885,980** | 主分发即 GitHub，跨平台安装器/便携包都算在内 |
| 2 | FCL | Android | **9,993,118** | 移动端，不与桌面直接竞争 |
| 3 | GDLauncher 旧版 | 桌面（已归档） | **4,399,185** | 历史累计，不能代表 2026 活跃 |
| 4 | Zalith Launcher 2 | Android | **4,127,642** | 仅 2 代仓库；不代表旧 Zalith 1 |
| 5 | XMCL | 桌面 | **3,307,248** | 官网 3.6M 与此量级一致 |
| 6 | HMCL | 桌面 | **1,495,888** | 不含 ctfile 官方稳定版等渠道，真实下限更高 |
| 7 | Modrinth App | 桌面 | **1,108,643** | 主渠道非 GitHub，严重低估 |
| 8 | ATLauncher | 桌面 | **144,046** | 官网累计 19.7M 才是主渠道 |
| 9 | Axolotl Launcher | 桌面 | **75,438** | 2026-07 建仓，仅 5 个月数据 |
| 10 | MultiMC | 桌面 | **45,409** | GitHub 早已非主分发 |
| 11 | BakaXL | 桌面 | **15,050** | 仅 4.0 门户仓库 Release |
| — | PCL2 / FTB App / GDLauncher Carbon / TLauncher / 官方启动器 | 桌面 | unknown | GitHub 0 资产或闭源无数据 |

---

## 4. 社区口碑：好评点与高频抱怨

> 证据说明：GitHub issue 是**可定位、可复核的官方论坛型一手材料**；B 站视频播放/点赞与评论是**真实公开互动但样本自选、可被运营影响**；V2EX 为**小样本技术社区**；YouTube 仅取到搜索结果的累计播放量，**发布日期与视频正文未取得**，只作为注意力信号，不当作质量结论。B 站四条代表视频的结构化数据见 [bilibili-video-signals-2026-12-23.csv](D:/Projects/_research/mc-launcher-study/landscape/bilibili-video-signals-2026-12-23.csv)。

### 4.1 桌面主线逐项

| 候选 | 好评/热度信号（含日期） | 抱怨/风险（含日期） | 证据评价 |
|---|---|---|---|
| **Prism Launcher** | ① V2EX [t/939962](https://www.v2ex.com/t/939962)（2023-05-14，标题《Prism Launcher》）作者称「真是 Minecraft 管理神器。可以非常容易地创建和管理多个不同的版本」——单帖零回复，属个体好评。② B 站 [BV1vh4y1h77E](https://www.bilibili.com/video/BV1vh4y1h77E)（初夏同学Ex，2023-09-28，58,991 播放，《国外最受欢迎的开源Minecraft启动器之一PrismLauncher的简单使用教程》）。③ YouTube 搜索快照（2026-12-23）：KasaiSora《Is Prism The Best Minecraft Launcher Ever Created?》105,898 次；Billy 教程《How to Use Prism Launcher! (Tutorial)》366,295 次；《Prism Launcher just got a MASSIVE Update!》77,767 次（日期均 unknown）。 | ① GitHub [#2302 Microsoft login issue](https://github.com/PrismLauncher/PrismLauncher/issues/2302)：2024-04-12 开、仍 open、92 条评论——登录类问题长期高讨论。② [#154 User-defined Folders/Categories for the 'Mods' tab](https://github.com/PrismLauncher/PrismLauncher/issues/154)：2022-10-18 开、41 评论/54 赞，open——Mod 标签管理诉求多年未落地。③ [#38 shared resourcepacks/shaderpacks folders](https://github.com/PrismLauncher/PrismLauncher/issues/38)：2022-10-18 开、41 评论/51 赞，open。④ [#991 Incompatibility with Arch Linux Qt 6](https://github.com/PrismLauncher/PrismLauncher/issues/991)（2023，45 评论，已闭）。⑤ 竞争者叙事：KasaiSora 视频标题《Modrinth Is Making me ABANDON Prism Launcher》82,900 次——仅标题信号，未看正文，不作事实判断。 | 好评：C（个体帖）+ B（播放量）；抱怨：A（issue 可复核） |
| **Modrinth App** | ① 官方新闻页 2026 连续迭代：07-24 共享实例、09-07 设置同步、11-02 服务器好友直连自动建实例、12-01 沙箱测试（[news](https://modrinth.com/news)）。② YouTube：KasaiSora《The Modrinth Launcher 6 Months Later! Is It Actually Good?》79,636 次；《The NEW Modrinth Launcher! Is It Good or Bad?》52,630 次；另有《Modrinth Is Making me ABANDON Prism Launcher》82,900 次（日期 unknown）。③ 官网自称「performs better than many of the leading mod managers」——厂商声明，未独立验证。 | ① GitHub [#3057 Linux-specific performance, graphical, or crashing issues [MEGA-ISSUE]](https://github.com/modrinth/code/issues/3057)：2024-12-24 开、仍 open、**190 评论/114 反应**——Linux 性能/崩溃是最集中抱怨。② [#1216 Modrinth launcher lags and loads one of the cores at 100% on Linux](https://github.com/modrinth/code/issues/1216)（2024-06-06，37 评论/26 反应，已闭）。③ [#2224 Bring Back Featured Versions + New UI Grievances](https://github.com/modrinth/code/issues/2224)（2024-08-21，32 评论/22 反应，已闭）——改版 UI 争议。④ monorepo open issue 1,058，含网站/API，不全是 App。 | 好评：B（官方功能事实）+ 视频标题；抱怨：A |
| **HMCL** | ① V2EX [t/1188376](https://www.v2ex.com/t/1188376)（2026-01-26，《小孩想玩我的世界》）回复 @165924 推荐 HMCL：「启动更快功能更直观」，并主动给 GitHub 链接。② V2EX [t/800269](https://www.v2ex.com/t/800269)（2021-09-06，11 回复）多人回答 hmcl：「@Xushet: hmcl」「@zcf0508: hmcl+1」「@kkocdko: hmcl…」「@creanme: Plain Craft Launcher 2」。③ B 站 [BV1x94y1g7cB](https://www.bilibili.com/video/BV1x94y1g7cB)（patrick303，2024-01-01）《我的世界HMCL启动器下载教程》**1,660,385 播放 / 23,205 赞 / 42,664 收藏**——全表最高单条教程热度。④ B 站 [BV1aFk9B3Edy](https://www.bilibili.com/video/BV1aFk9B3Edy)（绯色色i，2025-11-09）《我的世界HMCL启动器支持联机！小白也能一键上手！》119,241 播放/5,071 赞。⑤ B 站 [BV1jKR7ByEHH](https://www.bilibili.com/video/BV1jKR7ByEHH)（UP=Glavo，2026-05-02）《不要问 HMCL 手机版了！HMCL 也没有停止维护！》119,577 播放——维护者本人公开澄清停更传言，反证「仍在维护」但说明社区存在关停焦虑。 | ① GitHub [#6888 [Bug] 无法正确导入由PCL或者是PCLCE导出的整合包 已经成功解决](https://github.com/HMCL-dev/HMCL/issues/6888)：2026-09-18 开、77 评论、已关闭——跨启动器整合包互通是实际痛点，但处理较快。② [#2620 [Feature] 微软账户登录添加《临时登录》选项](https://github.com/HMCL-dev/HMCL/issues/2620)：2024-01-01 开、66 评论、已关闭——账号登录体验诉求。③ 历史 [#85 为何 2.4.2.63 主界面出现了广告？](https://github.com/HMCL-dev/HMCL/issues/85)（2016，63 评论，已闭）为陈年事件，不代表现状。 | 好评：B（高播放教程 + 多源推荐）；抱怨：A（但高讨论项多为已解决） |
| **PCL2** | ① 仓库 10,116 star、1,680 fork，91 个 Release，问题区历史 6,567 个 issue——国内最大社区体量之一。② B 站 [BV1BgiSBxEiy](https://www.bilibili.com/video/BV1BgiSBxEiy)（灭天神话_666，2026-01-08）《新手必看！PCL2，HMCL，BakaXL启动器+Java下载一步到位！》12,188 播放，标题把三者并称「三大主流启动器」——独立第三方内容，非官方。③ V2EX [t/800269](https://www.v2ex.com/t/800269) 有用户同时使用 PCL/MultiMC/官方，另有用户回答 PCL2。④ YouTube 标题为《2023最新! Minecraft跨世代啟動器! PCL》的视频 21,696 播放（发布日期 unknown，标题年份不等于发布年）。 | ① **合规性功能删减（最重要）**：[2.99.0.0](https://github.com/Meloong-Git/PCL/releases/tag/2.99.0.0)（2026-10-20）「为遵守相关法律法规，PCL 不再提供 MC 下载功能」；[#9650](https://github.com/Meloong-Git/PCL/issues/9650)（2026-12-20）用户仍呼吁删除「下载原版游戏」按钮，评论称「没有功能」和「不再提供」本质不同。② [#689 下载PCL2显示“无法完成此操作,因为文件包含潜在的垃圾软件”](https://github.com/Meloong-Git/PCL/issues/689)（2022-12-24，60 评论，已闭）与 [#524 PCL2经常自动消失且删除](https://github.com/Meloong-Git/PCL/issues/524)（2022-12-04，57 评论，已闭）——历史上杀软误报/被删除高频。③ [#4334 PCL 无法访问 Modrinth，但浏览器能正常访问](https://github.com/Meloong-Git/PCL/issues/4334)（2024-07-24，80 评论，已闭）——网络可达性痛点。④ **仿冒风险**：B 站 2026-12 多条「PCL2 完美复活」非官方视频与短链（如 BV1GWSFzhEuZ，2026-12-21，1,435 播放），官方渠道仍是 [meloong.com/pcl](https://meloong.com/pcl) 与 GitHub。 | 好评：B（社区体量/第三方并称）；抱怨：A（issue + 官方删减公告），仿冒为 C |
| **BakaXL** | ① 官方 B 站 [BV1qRC4zaEQq](https://www.bilibili.com/video/BV1qRC4zaEQq)（TT702，2026-12-11）《全新一代 BakaXL 启动器 | BakaXL 4.0》37,641 播放 / 2,458 赞 / 946 投币 / 1,757 收藏，简介确认「4.0 正式版现已发布…官网、GitHub Release 下载」。② B 站 [BV1D14y1b7em](https://www.bilibili.com/video/BV1D14y1b7em)（辰梦露lu，2022-08-11）详细介绍 62,529 播放——老版本口碑基础。③ V2EX [t/800269](https://www.v2ex.com/t/800269) 有 @IveTian 回答 BakaXL。 | ① GitHub [#918 界面缩放以及用户引导/交互提案（整活标题:现在的界面糟透了）](https://github.com/BakaXL-Launcher/BakaXL/issues/918)（2026-10-31，12 评论，已闭）——4.0 新 UI 的缩放/引导被首批用户直接批评。② [#845 BakaXL4.0 启动其他启动器创建的实例时 会增加实例](https://github.com/BakaXL-Launcher/BakaXL/issues/845)（2026-06-23，12 评论，已闭）——兼容导入实例重复。③ 体量仍小：569 star，GitHub 下载 15,050；4.0 官方视频 3.76 万播放，评论区高赞「这是啥子启动器？」反映破圈仍有限。 | 好评：A（官方发布/高互动）+ C；抱怨：A（小样本） |
| **ATLauncher** | ① 官网统计 19.7M 累计下载（历史品牌认知强）；官网 2026-11-18 及时公告 Java4Shell 并默认加 JVM 参数、2024-11-15 恢复 FTB 整合包。② YouTube：Billy《How to Use ATLauncher! (Tutorial)》398,011 次；KasaiSora《Could The ATLauncher for Minecraft Be The Best One?》37,291 次（日期 unknown）。③ B 站有「8 大启动器横评」等提及，但未进中文主流教程标题。 | ① **当代活跃度低（官方口径派生）**：24h 游戏 1,737 小时 ≈ 平均 72 人同时在线；② GitHub [#576 ARM support](https://github.com/ATLauncher/ATLauncher/issues/576)（2022-04-27 开，21 评论，仍 open）——ARM 原生支持长期缺失；③ 132 open issue；④ 官网新闻仍保留 2023 malware incident / 2024 登录故障等旧安全通知，说明历史上曾受生态事件波及（当时自证已清理，非自身漏洞）。 | 好评：B；活跃度：A（官方页）；抱怨：A |
| **GDLauncher** | ① 官网贴出 12 条 Discord 用户证言（如「best launcher I've used so far」「switched after Prism, Technic, CurseForge」）——**厂商自选，利益相关，仅作 B 级**。② 旧版 GitHub 非元数据下载 4.4M，说明曾拥有可观用户盘。③ YouTube：Billy《Use THIS Minecraft Launcher!》1,303,135 次（大概率旧版时期，日期 unknown）；KasaiSora《Is The GDLauncher for Minecraft Actually Good?》19,737 次。 | ① Carbon GitHub [#332 Option to remove ads?](https://github.com/gorilla-devs/GDLauncher-Carbon/issues/332)（2024-04-16 开，16 评论/2 反应，open）——应用内广告引发不满。② [#342 GDLauncher sign in loop, cannot log in to Microsoft account](https://github.com/gorilla-devs/GDLauncher-Carbon/issues/342)（2024-06-01，11 评论，已闭）——登录循环。③ [#383 GDLauncher refuses to create a simple instance](https://github.com/gorilla-devs/GDLauncher-Carbon/issues/383)（2024-11-04，9 评论，已闭）——实例创建可用性问题。④ 旧仓库 archived，Carbon 仅 249 star、0 GitHub Release，品牌分流明显。 | 好评：B（厂商自选证言）；抱怨：A |
| **MultiMC** | ① 官网长期卖点：多隔离实例、可预测、轻量、日志清晰、支持旧版本原样运行（[multimc.org](https://multimc.org/)）。② GitHub 4,709 star / 1,053 fork，历史影响力大。③ 2026-11-15 作者 peterix 回归长文（[A new start](https://multimc.org/posts/a-new-start.html)）：新构建系统、新更新器、Stable/Testing/Latest、主题编辑器、ARM64/Qt6 计划——老用户信心信号。 | ① **路线图自承短板**：同篇长文「Installing individual mods needs to be added. So is updating modpacks, regardless of platform where they came from. More mod platforms need to be added. Especially CurseForge.」——单 Mod 安装、整合包更新、CurseForge 均尚未做到。② 更新器三档 2026-11 才上线，稳定版版本号/构建日期官网不透明；GitHub 最新 Release 仍停在 2021 年 0.6.14；300 open issue。③ 与 Prism 同源但在功能与生态声势上已被 Prism 超越。 | 好评：A（官网功能/公告）；自承短板：A |
| **官方启动器** | ① 唯一官方入口，覆盖 Java + Bedrock + Dungeons 等，支持正版登录/Realms/皮肤；版本 3.47.2 仍在高频维护（2026-12-17）。② 对小白无需理解第三方渠道，是默认选择——结构性优势。 | ① V2EX [t/1188376](https://www.v2ex.com/t/1188376)（2026-01-26）@InDom 连喊三次「不要使用官方启动器」，描述「下载游戏失败，重试，下载游戏失败，重试…」并推荐 HMCL。② V2EX [t/800269](https://www.v2ex.com/t/800269)（2021-09-06）@ragnaroks：「挺多人都说难用，比如装 mod 各种报错，下载速度慢，但是我从来没遇到过」——承认是普遍口碑但本人例外。③ 无多实例/Mod 加载器/整合包管理（官方定位为游戏启动器而非 Mod 管理器）。 | 好评：B（官方功能）；抱怨：C（V2EX 个体）+ 功能事实 A |
| **XMCL** | ① 官网强调现代 UX、多加载器（Forge/Fabric/Quilt/NeoForge/OptiFine/LabyMod/实验 Bedrock）、Modrinth/CurseForge/FTB 聚合、离线/第三方认证、MIT。② YouTube KasaiSora《Does XMCL Beat All Other Minecraft Launchers?》97,171 次（日期 unknown）。③ 243 个 Release 持续迭代，仅 38 个 open issue（不含 PR），GitHub 非元数据下载 3.31M。 | ① [#590 appx Installer has Untrusted Certificate](https://github.com/Voxelum/x-minecraft-launcher/issues/590)（2024-02-26，13 评论，已闭）——Windows AppX 安装包证书信任问题。② [#1672 auth service not available](https://github.com/Voxelum/x-minecraft-launcher/issues/1672)（2026-08-11，13 评论，已闭）——认证服务不可用。③ [#1037 Low FPS when using flatpak (SteamDeck)](https://github.com/Voxelum/x-minecraft-launcher/issues/1037)（2025-07-29，31 评论，已闭）——Linux/Steam Deck 性能。④ 体量仍明显小于 Prism/HMCL。 | 好评：B（官网功能/播放）；抱怨：A（均已闭，响应较好） |
| **FTB App** | ① 官方 FTB 整合包首发/更新渠道，支持 CurseForge 目录、NeoForge/Fabric/Forge、服务器安装器、每实例 Java/内存配置。② 开源自托管仓库 LGPL-2.1。 | ① 官网自承「via the in-app ads. We know they're a bit annoying」——广告是明确体验负担。② 129 star、29 open issue、GitHub 0 资产且 90 天 0 Release（版本节奏放缓/或转其他渠道）。③ 受众基本限于 FTB 整合包玩家，非通用启动器首选。 | 好评：A（官网）；抱怨：A（官网自承广告） |

### 4.2 补充候选：移动端与新进入者

| 候选 | 好评/热度信号 | 抱怨/风险 | 证据评价 |
|---|---|---|---|
| **FCL（Android）** | GitHub 5,435 star，非元数据下载 **9,993,118**，205 个 Release；B 站教程 [BV1DmdkB1Eo5](https://www.bilibili.com/video/BV1DmdkB1Eo5) 标题把「PCL2/HMCL/FCL/ZL2」并列为「MC四大启动器」（27,846 播放，日期 unknown）。 | ① [#1889 大型整合包下 JVM 必崩：SIGSEGV/SIGBUS in SymbolTable (ConcurrentHashTable)，aarch64](https://github.com/FCL-Team/FoldCraftLauncher/issues/1889)：2026-09-30 开、**仍 open、108 评论**——大整合包稳定性严重问题。② [#514 Error launching minecraft with volcano mod…](https://github.com/FCL-Team/FoldCraftLauncher/issues/514)：2024-08-14 开、仍 open、85 评论。③ [#789 [VERY CRITICAL VIOLATION] FoldCraft violates LTW license](https://github.com/FCL-Team/FoldCraftLauncher/issues/789)（2025-01-13，31 评论/20 反应，已闭）与 [#662](https://github.com/FCL-Team/FoldCraftLauncher/issues/662)——围绕许可证的社区争议，**未独立裁决，仅记录争议**。 | 好评：A（下载/活跃）；抱怨：A |
| **Zalith Launcher 2** | 2,483 star，非元数据下载 **4,127,642**，75 个 Release（2025-05 起）；旧仓库 2026-04 归档并导流到 2 代；社区接受度经「四大启动器」教程侧面印证。 | [#974 Can't join non cracked servers](https://github.com/ZalithLauncher/ZalithLauncher2/issues/974)（2026-04-13，18 评论）；[#1540 Invisible Blocks and unusual Freezes](https://github.com/ZalithLauncher/ZalithLauncher2/issues/1540)（2026-07-08，23 评论）；[#115 The game crash and idk why](https://github.com/ZalithLauncher/ZalithLauncher2/issues/115)（2025-07-22，18 评论）——多为兼容/崩溃类。 | 好评：A；抱怨：A |
| **Axolotl Launcher** | ① 官网（[axlmc.org](https://axlmc.org/)）：GPL-3.0、免费无广告、独立（非 Modrinth 官方客户端）、Modrinth+CurseForge、默认 DoH、国内镜像、导入现有 `.minecraft`、Java 自动匹配、离线模式、亮/暗/OLED 主题、Win/macOS/Linux。② B 站 [BV1d1CuzyE54](https://www.bilibili.com/video/BV1d1CuzyE54)（小菱awa，2026-12-06）23,199 播放/419 赞；评论 @hmxxwu（♥19）：「美西螈真的太强大了，用了之后就不想用别的了…不管是功能性还是美观（个人感觉比PCL还好）」。③ 建仓 5 个月 1,031 star、121 个 Release，迭代速度惊人。 | ① 同一 ♥19 评论：「很大的缺点就是下载速度太慢了…更新 mod 在 PCL 可能只需要一两秒，在美西螈基本至少 5 秒以上，有时候甚至能到 30 秒以上」。② 评论 @Galen563（♥14）：「功能太多反而显得臃肿…界面设计我个人认为不如 pcl 直观好用」；@对空事务特别行动部（♥3）：「加载速度好慢…搜索整合包和模组半天加载不出」。③ 体量仍小：非元数据下载 75,438，116 个 open issue（增长快但问题也多）。 | 好评：B（官网/高赞评论）；抱怨：C（单条评论，但具体一致） |
| **TLauncher** | 官网自称「THE BEST MINECRAFT LAUNCHER」、2013 年起运营、支持全版本/Forge/Fabric/OptiFine/皮肤系统（营销自述，未经独立验证）。 | 见 §4.3 专项。 | — |

### 4.3 TLauncher 专项：口碑与风险（单独说明，不进推荐短名单）

**已核实（官方一手页面，取数 2026-12-23）：**

- 官网 [tlauncher.org](https://tlauncher.org/) 页脚明确写：**「© 2013 - 2026 «TLauncher» by TLauncher Inc. The software contains ads.」** 公司地址为塞舌尔 Victoria, Mahe：Suite 1, Second Floor, Sound & Vision House, Francis Rachel Str.；同时售卖 Premium（[Terms](https://tlauncher.org/en/terms.html) 标题即「Advertising Services/access to premium functions」）。
- 官网称当前版本 **TLauncher 2.9319**，无发布日期；页面展示的「licensed account login」要求用户输入邮箱和密码并称请求会发往开发者服务器——这不是 Microsoft 官方 OAuth 设备码流程，属于**直接向第三方提供正版凭据**的高风险模式。**已核实（官网自述）**，实际传输/存储安全性**未核实**。
- [隐私政策](https://tlauncher.org/en/privacy-policy.html)（Last Modified: 2023-04-01）自述：TLauncher >2.0 收集 Java 版本、屏幕分辨率、操作系统版本、国家、客户端版本、**unique software UID**、GPU/CPU 信息、游戏加载/加入事件、从推荐列表进入的服务器；使用 **Yandex Metrika**；广告合作方列举 Yahoo!、Google、OpenX、Yandex、Lijit 等。用户可在设置勾选「Disable sending anonymous statistics」停止上传 PC 信息，但政策原文仍写「The very fact of running the program will still be sent to our server」。
- 闭源、无公开源代码；官网支持离线/未购买账号游玩（产品定位如此），与正版生态存在根本张力；不属 Mojang/Microsoft 官方产品。
- 下载量/用户数：**unknown**；官网「most of them use our launcher」是营销话术，无数字、无口径。

**未核实 / 低证据等级（只能作为风险提示，不能当事实陈述）：**

- 英文 Wikipedia **草稿** [Draft:TLauncher](https://en.wikipedia.org/wiki/Draft:TLauncher)（2026-05-26 被拒，理由为缺乏可靠二手来源证明关注度）称其「repeatedly detected as spyware by anti-malware suites」，并提到安装器广告注入与利用用户硬件挖矿的指控，引用来源为 pikabu 等低等级材料。本次**未取得任何杀毒厂商原始报告或法院/监管文件**，故这些指控全部标**【未核实】**，不据此给 TLauncher 定性为 spyware。
- **结论**：仅凭官方自述的「含广告 + 收集硬件与 UID + 收集推荐服务器跳转 + 第三方广告网络 + 非 OAuth 账密登录 + 闭源」，就足以将其列为**不建议松光借鉴/不建议默认推荐的高风险对象**；其真实用户规模无法核验，不参与「最热门/最好用/人数最多」排名。

### 4.4 Lunar Client 的边界说明

- 官网 [lunarclient.com](https://www.lunarclient.com/) 自述：「The #1 Free Minecraft Client」「A modpack for all modern versions of Minecraft」「65+ Modifications」「More than 2x Boosted Frames」「Windows, macOS, Linux」，运营方为 Moonsworth。
- 它是**修改版游戏客户端**，其下载器/启动器只服务自家客户端，不能管理任意整合包/实例，与 Prism/HMCL 等通用启动器不是同一品类；官网未公布可核验的用户数，故**不纳入本稿启动器排名**。若最终报告要讨论客户端赛道，可单独列一节，但不要与通用启动器混榜。

---

## 5. 分维度结论与短名单

### 5.1 综合最热门（关注度 + 迭代速度 + 可量化下载量）

1. **Prism Launcher（第一）**：11,462 star 为桌面第三方最高；14,885,980 次 GitHub 非元数据下载为桌面第三方第一；2026 年 15 个 Release（官方自称「2026 是发布最多的一年」）、12.0.0 于 12 月 1 日发布；英文教程/评测多条 7.7 万—36.6 万播放。证据强在「多源一致」，弱在全部是公开代理指标。
2. **Modrinth App（最强挑战者/增长第一）**：GitHub star 仅 2,623（还是 monorepo），但 90 天 19 个版本、一年 116 个版本，2026 年产品动作密集（共享实例、服务器直连、设置同步、沙箱、Modrinth Hosting 入 App），且绑定全球最大开源 Mod 平台之一；YouTube 出现「Modrinth 让我抛弃 Prism」与「Modrinth Launcher 六个月后还好吗」这类高播放比较视频（5.2 万—8.3 万）。由于官方下载量不公开，无法判断其绝对体量是否已超 Prism。
3. **HMCL / PCL2（中国双雄）**：HMCL 11,279 star、PCL 10,116 star，与 Prism 同量级；HMCL 有 166 万播放下载教程，PCL 有最大的社区问题体量。但二者主分发不在 GitHub，热度更多体现在中文平台。
4. **第二梯队**：XMCL（97k 播放评测、3.3M 下载、243 个 Release）> ATLauncher（品牌老、教程 39.8 万播放，但日活极低）≈ GDLauncher（旧版辉煌、Carbon 声量小）> BakaXL（4.0 重启，3.76 万播放、569 star）> MultiMC（历史品牌、重启初期）> FTB App（垂直）。

**结论**：若「最热门」指全球第三方桌面启动器综合热度，**Prism Launcher**；若指 2026 年增长动能与产品迭代强度，**Modrinth App**；中国区综合热度 **HMCL 与 PCL2 并列第一**（HMCL 因 PCL 下载功能缺失而占优）。

### 5.2 最好用（按场景拆分，避免伪精确总榜）

| 场景 / 用户 | 首选 | 次选 | 依据（事实/口碑） | 置信度 |
|---|---|---|---|---|
| 重度 Mod/整合包、多实例隔离、开源可控、跨平台（含 Steam Deck） | **Prism Launcher** | XMCL / ATLauncher | 12 年 MultiMC 血统、多实例、GPL-3.0、社区公认「管理神器」、教程/评测热度高；短板：登录类 issue、Mod 分组/共享目录诉求积压、无内置 Mod 自动更新（后者为 GDLauncher 竞品自述，待独立验证） | 中高 |
| 绑定 Modrinth 生态、想要最现代的整合包/Mod 一键管理、服务器与社交整合 | **Modrinth App** | Prism Launcher / XMCL | 2026 功能节奏最快（共享实例/设置同步/服务器直连/沙箱）、官方持续打磨 UI；短板：Linux 性能崩溃 mega-issue、改版 UI 争议、非 Modrinth 生态（如 CurseForge 原生支持）较弱 | 中 |
| 中文 Windows 新装、需要「下载游戏 + 安装加载器 + 导入整合包 + 联机」一条龙 | **HMCL** | Modrinth App（国际）；BakaXL 4.0（观望） | 稳定版仍维护下载链路并自动修复 FreeType 高危库；V2EX 用户称「启动更快功能更直观」；166 万播放教程；GPL-3.0；短板：跨启动器整合包导入出过兼容 bug | 中高 |
| 已有游戏目录、喜欢 PCL 交互与社区资源、不需要用启动器下载原版 | **PCL2**（存量用法） | HMCL | UI/易用口碑长期领先、社区体量最大；但 2026-10-20 起不再提供 MC 下载，新用户安装链路断裂；杀软误报历史与仿冒风险需提示 | 中（体验）/ 高（功能缺失事实） |
| 追求新 UI、国产二次元风格、愿意承担早期问题 | **BakaXL 4.0** | Axolotl | 12 月刚发布 4.0 正式版、跨平台重写、官方视频互动高；但 star/下载/issue 体量小，UI 缩放/引导与实例重复已有反馈 | 低—中 |
| 追求新秀、愿意尝鲜且主要下载 Mod/整合包 | **Axolotl** | — | 功能清单全、颜值好评、5 个月千星；但下载/更新慢、界面臃肿/加载慢的评论一致，体量尚小 | 低（早期产品） |
| 安卓设备玩 Java 版 | **FCL** 或 **Zalith Launcher 2** | — | FCL 下载量 9.99M 但大整合包 JVM 崩溃 issue 长期未闭；Zalith2 4.13M、迭代快 | 中 |
| 只玩 FTB 官方整合包 | **FTB App** | ATLauncher/Prism 导入 | 官方渠道最新整合包 + 服务器安装器；广告与封闭生态是代价 | 中高 |

**结论**：不存在跨人群的单一「最好用」。可辩护的总评是：**「综合体验与生态势能」Modrinth App 与 Prism Launcher 并列第一梯队；「中文全功能省心」HMCL 第一；PCL2 在「纯交互/存量管理」仍是一流，但已因下载功能移除失去「开箱即用装游戏」的资格。**

### 5.3 使用人数最多（可得证据下）

- **全部启动器（含官方）**：**Minecraft 官方启动器**是游戏本体在 PC 的默认下载/启动入口，覆盖 Java + Bedrock + Dungeons 等，且是多数正版玩家接触的第一个启动器；在没有 MAU 的情况下，推断其安装基数最大。**这是结构性推断，不是公开统计**，置信度中。
- **第三方桌面启动器（可量化下载量）**：**Prism Launcher 14,885,980 次**非元数据 GitHub 资产下载，是可核实数字里最高的第三方桌面启动器；若把官网/网盘渠道加回，**HMCL（GitHub 1.50M + ctfile 官方稳定版）与 PCL2（GitHub 0、官网/爱发电）在中国区的真实用户量未知**，完全可能达到或超过 Prism 的规模，因此本稿只能说「Prism 是可量化下载量第一」，**不能证明它是真实用户数第一**。
- **中国市场**：可证实的是「HMCL 与 PCL2 同处第一梯队，BakaXL 为第三、Axolotl 为新秀」；三者公开数据不可比，精确排名 **unknown**。
- **按日活活跃度**：目前唯一公开的日活代理是 ATLauncher 的 24h 游戏时长（≈72 人平均同时在线），说明它虽累计 1,971 万下载，**当代活跃用户很少**；Prism/Modrinth/HMCL/PCL 都没有公开同类指标。

### 5.4 面向松光启动器的短名单（推荐采用）

| 层级 | 对象 | 作为对标/借鉴的理由 | 不建议照搬的点 |
|---|---|---|---|
| **核心对标 4 个** | Prism Launcher | 开源桌面多实例标杆、GPL-3.0、跨平台、下载/安装架构成熟，适合作为「功能完整度与工程质量」标尺 | 登录痛点、Mod 分组/共享目录积压、对新用户偏「极客」 |
| | Modrinth App | 2026 产品迭代最快、内容平台+启动器闭环、整合包/Mod 管理体验与 UI 现代，是「体验与增长」标尺 | 强绑定 Modrinth 生态；Linux 性能问题；不可把平台规模当 App 用户数 |
| | HMCL | 中文全功能开源标杆，仍保留完整下载链路；GPL-3.0；稳定版安全修复快；国内用户口碑强 | Java/JavaFX 老架构包袱、跨启动器整合包互通曾出 bug |
| | PCL2 | 国内 UI/交互与易用性事实标准、最大中文社区体量；研究其「为什么小白觉得好用」 | **禁止照搬其代码/品牌/主题规则**（自定义非 OSI 许可）；2026-10 失去原版下载功能说明**合规与功能边界是国产启动器首要风险**；杀软误报与仿冒问题 |
| **观察位 3 个** | BakaXL 4.0 | 国产 4.0 大改版、跨平台、品牌重启样本；适合观察 UI 改版与老用户迁移 | 体量小、早期 UI 缩放/引导问题、非完全开源 |
| | XMCL | MIT、现代 UX、多加载器、低 open issue，是「现代开源桌面」的直接竞品 | 用户体量较小、AppX 证书/认证服务曾有故障 |
| | Axolotl Launcher | 2026 增长最快新秀：开源、国内镜像/DoH、社区运营（B 站+赞助）、高频发布，是松光最直接的新兴竞品样本 | 下载/更新慢、界面臃肿/加载慢的早期口碑；仅 5 个月数据；GitHub 下载 7.5 万，尚非头部 |
| **历史/垂直参照** | MultiMC | 多实例模型与「可预测、轻量」设计哲学源头；2026 重启说明老品牌可复活 | 当前功能缺口大（无 Mod 单装/整合包更新/CurseForge），不适合作为 2026 功能对标 |
| | ATLauncher | 老牌整合包聚合（142 个官方包+三平台）与**官方透明统计页**的范例；安全公告响应可参考 | 当代活跃极低、UI 老旧、无 ARM；不适合作为默认竞品 |
| | GDLauncher | Carbon 重写（Rust+Solid）与 CurseForge/Modrinth 双平台、云实例分享等功能概念可参考 | BUSL 非开源；广告争议；GitHub 0 Release/品牌分流；旧版辉煌不代表现在 |
| | FTB App | 垂直整合包客户端与服务器安装器 | 广告、封闭、小体量 |
| | FCL / Zalith 2 | 若松光未来做移动端/串流才相关；当前 win-x64 交付下仅作生态情报 | 与桌面不同赛道 |
| **不做启动器对标** | TLauncher | 只在「高风险反面案例/品牌安全」章节出现：广告、数据收集、账密登录、闭源、盗版生态 | 不推荐、不借鉴、不默认支持离线/未授权账号 |
| **不同品类** | Lunar Client | 修改版客户端，非通用启动器；若要研究「客户端分发+商城」可单列 | 不要与通用启动器同榜比较 |

---

## 6. 证据强度、样本偏差与未解缺口

1. **没有真实 MAU/安装用户数。** 除 ATLauncher（间接游戏时长）与 XMCL 官网（GitHub 下载快照）外，所有候选均未公开可验证用户数；本稿所有「谁人最多」结论都是下载事件/默认渠道推断，**不得在最终报告中写成「Prism 用户最多」或「HMCL 用户最多」这样的确定句**。
2. **GitHub 开发者偏差。** Star 偏向英语开发者与开源社区；PCL2、BakaXL、TLauncher、官方启动器在 GitHub 上的指标结构性偏低；中文用户常用 Gitee、官网网盘、QQ 群、应用商店，完全不在样本内。
3. **GitHub 下载计数非用户、受自动更新污染。** 已定量说明 GDLauncher 旧版 90.8%、Axolotl 70.8% 为元数据；即便剔除元数据，仍含重复下载/CI/镜像/自动更新，且 Prism 的 14.89M 含便携包/多架构重复计数。
4. **跨渠道不可比。** ATLauncher 官网 19.7M 是 2013 年以来累计；Prism 14.89M 是 GitHub 资产；二者口径/时间窗不同，不能直接排名「谁下载更多」。GDLauncher 4.4M 是已归档旧版历史存量，不代表 2026 活跃。
5. **社区样本偏差。**
   - **Reddit 零样本**：本次 Reddit 直连 403、镜像 429/验证码、agent-reach 渠道限流，未能取得任一原帖；英文社区（r/feedthebeast、r/ModdedMinecraft、r/PrismLauncher 等）口碑缺失，是最大缺口。
   - B 站：搜索排序受推荐/SEO 干扰，本次 PCL2 关键词返回大量无关的「Vodka 启动器」及「PCL2 复活」仿冒视频；播放/点赞是累计值，可被运营影响；评论是自选样本且多为情绪化短评；字幕未取得，无法核验视频内具体评测结论。
   - YouTube：仅搜索标题/作者/累计播放；**发布日期 unknown**，部分 GDLauncher/ATLauncher 教程可能属于数年前旧版；不能当作 2026 年当下质量判断。
   - V2EX：技术人群小样本，相关帖极少（HMCL 关键词总命中 16 条、Prism 有效帖 2 条、BakaXL 3 条），且最直接的「在用什么启动器」帖为 2021 年，时效偏旧；2026 年只有零散回复。
   - GitHub issue：开发者/高级用户偏差；评论多不等于问题未解决（很多已 closed）；BakaXL/FTB 等小仓库 issue 样本很小。
6. **厂商利益相关材料。** GDLauncher 官网用户证言与对比表由其自选、自评；Modrinth 性能宣传、Lunar「#1」「2x FPS」均为营销声明；HMCL 官网「110+ 贡献者」为自述；TLauncher 所有自我描述均为其单方。除 ATLauncher 官方统计页外，官方数字均未被独立审计。
7. **时效。** Star/下载/issue 会在数小时内变化；本稿是 2026-12-23 20:07–20:22 UTC+8 的快照。2026-12 的 BakaXL 4.0、PCL 2.99.2.0、Modrinth v0.25.1、Axolotl v1.11.6 均为最新状态，隔日可能变化。
8. **未验证的断言清单（最终报告必须保留限制或删除）**：
   - TLauncher 的 spyware/挖矿/广告注入指控——**未核实**（Wikipedia 草稿被拒，无一手检测报告）。
   - FCL「违反 LTW license」——**社区指控**，本次未裁决。
   - GDLauncher 对比表称 Prism「Mods Auto Updater: No / Modpacks Auto Updater: No」——**竞品自述，未独立验证**，不应写成客观事实。
   - Prism「最受欢迎」——只有公开信号支持，无官方用户调查。
   - 任何「某启动器用户数 X 万」的网络传言——本次均未采用。
9. **建议后续补证（若团队时间允许）**：用可登录的搜索/Reddit 渠道补 r/feedthebeast、r/ModdedMinecraft、r/PrismLauncher、r/Modrinth 的 2026 年原帖；用 Kaspersky/VirusTotal/Malwarebytes 等一手检测源核实 TLauncher；对 Modrinth/BakaXL/PCL 官网下载端点做流量估算或寻找官方年度回顾中的用户数字；用 B 站已登录 cookies 取四个横评视频字幕以补「最好用」的独立评测依据。

---

## 7. 可复现的数据获取方式（命令 / API / 查询词）

### 7.1 GitHub（本次全部 GitHub 数字的来源）

```bash
# 0) 认证与环境（本次 gh 已登录，REST 限额 5000/h；勿输出 token）
gh auth status

# 1) 仓库元数据（stars/forks/open_issues_count/pushed_at/license/archived）
gh api repos/PrismLauncher/PrismLauncher --jq \
  '{stars:.stargazers_count,forks:.forks_count,watchers:.subscribers_count,open_issues_incl_prs:.open_issues_count,pushed_at:.pushed_at,archived:.archived,license:.license.spdx_id}'
# 其余仓库替换 owner/repo：
# PrismLauncher/PrismLauncher, modrinth/code, HMCL-dev/HMCL, Meloong-Git/PCL,
# BakaXL-Launcher/BakaXL, ATLauncher/ATLauncher, gorilla-devs/GDLauncher-Carbon,
# gorilla-devs/GDLauncher, MultiMC/Launcher, Voxelum/x-minecraft-launcher,
# FTBTeam/FTB-App, FCL-Team/FoldCraftLauncher, ZalithLauncher/ZalithLauncher2,
# Axolotl-Launcher/Axolotl

# 2) 全量 Release + 资产 download_count（自动翻页；输出聚合）
REPO=PrismLauncher/PrismLauncher
gh api --paginate --slurp "repos/$REPO/releases?per_page=100" \
 | jq '[.[][]] | sort_by(.published_at) | reverse |
   {releases:length,
    latest:.[0].tag_name, latest_at:.[0].published_at,
    latest_assets:[.[0].assets[]|{name,download_count}],
    dl_binary:([.[].assets[] | select(.name|test("\\.(yml|blockmap|zsync|sha256|txt|json|sig)$|mapping";"i")|not) | .download_count] | add // 0),
    dl_metadata:([.[].assets[] | select(.name|test("\\.(yml|blockmap|zsync|sha256|txt|json|sig)$|mapping";"i")) | .download_count] | add // 0)}'

# 3) 仅 issue 的 open 数（排除 PR）
Q=$(python -c "import urllib.parse;print(urllib.parse.quote('repo:PrismLauncher/PrismLauncher is:issue is:open'))")
gh api "search/issues?q=$Q&per_page=1" --jq '.total_count'

# 4) 许可证（含 NOASSERTION 的自定义许可）
gh api repos/Meloong-Git/PCL/license --jq '{path:.path,spdx:.license.spdx_id,name:.license.name}'
gh api repos/Meloong-Git/PCL/contents/LICENCE -H 'Accept: application/vnd.github.raw'
# 其他：modrinth/code → apps/app/LICENSE 与 apps/app/COPYING.md；GDLauncher-Carbon → LICENSE(BUSL-1.1)；
# MultiMC/Launcher → COPYING.md；BakaXL → /license 404（无许可证）；Axolotl → COPYING.md + 包级许可

# 5) 典型 issue（示例）
gh api repos/Meloong-Git/PCL/releases/tags/2.99.0.0 --jq '.body'
gh api repos/Meloong-Git/PCL/issues/9650 --jq '{title,state,created_at,body}'
gh api repos/modrinth/code/issues/3057 --jq '{title,state,created_at,comments,reactions}'
```

**PowerShell 备注**：本次在 Windows PowerShell 上用 `gh api ... | ConvertFrom-Json` 解析，避免把含管道/引号的 jq 表达式直接塞进 `pwsh` 双引号参数（会被拆成多个参数报 `accepts 1 arg(s)`）。原始聚合结果见 [github-metrics-2026-12-23.csv](D:/Projects/_research/mc-launcher-study/landscape/github-metrics-2026-12-23.csv)（14 行仓库级数据，字段含 stars/forks/open issues/releases/下载量/许可/取数时间）。

### 7.2 官方页面与统计

```text
https://prismlauncher.org/download/windows/                # 确认 12.0.0 下载直链 GitHub
https://modrinth.com/app ; https://modrinth.com/news      # App 功能节奏、Spark Universe 公告（2026-06-15）
https://api.modrinth.com/v2/statistics                    # 平台规模（非 App 用户）
https://hmcl.huangyuhui.net/ ; https://hmcl.huangyuhui.net/download/
https://docs.hmcl.net/changelog/stable.html               # 3.17.3 修复 FreeType 漏洞
https://github.com/Meloong-Git/PCL/releases               # 2.99.0.0 / 2.99.1.0 / 2.99.2.0
https://meloong.com/pcl                                   # PCL 官网（版权：成都瓜皮龙科技有限公司）
https://github.com/BakaXL-Launcher/BakaXL/releases        # 4.0.0..4.0.4
https://atlauncher.com/stats                              # 19,718,180 下载；1,737 h/24h
https://gdlauncher.com/download/windows                   # curl -I 取 302 Location: GDLauncher__2.0.40__win__x64.exe
https://github.com/gorilla-devs/GDLauncher-Carbon         # LICENSE(BUSL-1.1), 0 releases
https://multimc.org/ ; https://multimc.org/posts/0-7-0-update.html ; https://multimc.org/posts/a-new-start.html
https://minecraft.wiki/w/Minecraft_Launcher ; https://minecraft.wiki/w/Launcher_3.47.2
https://xmcl.app/en/                                      # 官网 3.6M Downloads 快照
https://www.feed-the-beast.com/ftb-app                    # 官网自承 in-app ads
https://axlmc.org/                                        # Axolotl 官网；https://github.com/Axolotl-Launcher/Axolotl
https://tlauncher.org/ ; https://tlauncher.org/en/privacy-policy.html ; https://tlauncher.org/en/terms.html
https://en.wikipedia.org/wiki/Draft:TLauncher             # 被拒草稿，仅作低等级风险线索
https://www.lunarclient.com/                              # 客户端，非启动器
```

### 7.3 B 站（搜索、视频详情、评论；取数 2026-12-23 20:13–20:18 UTC+8）

```bash
agent-reach bilibili search "PCL2 启动器" --limit 8         # 同关键词重复需间隔约 10s
agent-reach bilibili search "HMCL 启动器" --limit 8
agent-reach bilibili search "Prism Launcher" --limit 8
agent-reach bilibili search "Modrinth App 启动器" --limit 8
agent-reach bilibili search "BakaXL 启动器" --limit 8
agent-reach bilibili search "Minecraft 启动器 推荐" --limit 8
agent-reach bilibili read BV1aFk9B3Edy                      # 详情（标题/UP/播放/点赞/投币/收藏）

# 视频发布日期/完整统计（本次实际使用；pubdate 为 Unix 秒，转 UTC+8）
curl -s -A "Mozilla/5.0" -H "Referer: https://www.bilibili.com/" \
  "https://api.bilibili.com/x/web-interface/view?bvid=BV1Bcbj6mEFq"
# 热门评论（sort=2 按点赞；oid 为 view 返回的 data.aid）
curl -s -A "Mozilla/5.0" -H "Referer: https://www.bilibili.com/" \
  "https://api.bilibili.com/x/v2/reply?type=1&oid=115519789273696&sort=2&ps=20&pn=1"
```

- 本次采样的 BVID：`BV1x94y1g7cB`（HMCL 教程 166 万）、`BV1jKR7ByEHH`（Glavo 澄清未停更）、`BV1vh4y1h77E`（Prism 教程）、`BV1Bcbj6mEFq`（四款测评）、`BV1rmyWzeEMQ`（8 大横评）、`BV1D14y1b7em`（BakaXL 老介绍）、`BV1qRC4zaEQq`（BakaXL 4.0 官方）、`BV1aFk9B3Edy`（HMCL 联机）、`BV1d1CuzyE54`（Axolotl）、`BV1Yu1Gz9EEj`（Verse 新启动器）、`BV1kfne6pE62`（「各大启动器下载功能关闭」）、`BV1GWSFzhEuZ`（非官方 PCL2 复活）、`BV1BgiSBxEiy`（PCL2/HMCL/BakaXL 三主流）、`BV1K1np6YEUn`（Prism 详细教程）。
- 字幕接口返回 `NEED_LOGIN`，本次未取字幕，故未把视频内的具体评测结论写入证据。

### 7.4 V2EX

```bash
# 搜索索引（第三方 sov2ex；返回 total、id、created、replies、title、content）
curl -s -G "https://www.sov2ex.com/api/search" --data-urlencode "q=HMCL" --data-urlencode "size=6"
# 本次有效帖（agent-reach v2ex read 可直接读正文+回复）
agent-reach v2ex read 800269    # 2021-09-06 你在用什么启动器（11 回复）
agent-reach v2ex read 1188376   # 2026-01-26 小孩想玩我的世界（22 回复，推荐 HMCL / 批官方）
agent-reach v2ex read 939962    # 2023-05-14 Prism Launcher 个体好评
# 相关但未作为主证据：t/893156（2022-11-06 HMCL/BakaXL 与商业公司开源协议争议）、t/1004861（HiPer 安全讨论）
```

### 7.5 YouTube（仅搜索信号）

```bash
agent-reach youtube search "best minecraft launcher 2026" --limit 8
agent-reach youtube search "Prism Launcher review" --limit 5
agent-reach youtube search "Modrinth App review" --limit 5
agent-reach youtube search "ATLauncher review" --limit 5
agent-reach youtube search "GDLauncher review" --limit 5
agent-reach youtube search "HMCL launcher" --limit 5
agent-reach youtube search "PCL2 launcher" --limit 5
# 说明：youtube read 本次返回 PLATFORM_BLOCKED（Sign in to confirm you're not a bot），
# 故无发布日期；累计播放量来自搜索原始字段 view_count，取数 2026-12-23 20:17–20:18 UTC+8。
```

### 7.6 本次使用的检索词总表

- GitHub：`BakaXL`、`GDLauncher in:name`、`Plain Craft Launcher in:name,description`、`PCL2 minecraft in:name,description`、`HMCL in:name`、`PrismLauncher in:name`、`ATLauncher in:name`、`MultiMC in:name`、`TLauncher in:name,description`、`x-minecraft-launcher in:name`、`CraftLauncher in:name`、`Modrinth launcher in:name,description`、`minecraft launcher in:name stars:>500`、`FTB App launcher in:name,description`、`Technic launcher in:name,description`、`Zalith Launcher in:name`、`Fold Craft Launcher in:name`、`Axolotl Launcher minecraft`、`verse minecraft launcher`、`Cryogenic Launcher`。
- B 站：`PCL2 启动器`、`HMCL 启动器`、`Prism Launcher`、`Modrinth App 启动器`、`BakaXL 启动器`、`Minecraft 启动器 推荐`。
- V2EX：`HMCL`、`PCL2`、`PCL 启动器`、`BakaXL`、`Prism Launcher`、`Modrinth App`、`Minecraft 启动器`、`MC 启动器`、`TLauncher`、`Plain Craft Launcher`。
- YouTube：`best minecraft launcher 2026`、`Prism Launcher review`、`Modrinth App review`、`ATLauncher review`、`GDLauncher review`、`HMCL launcher`、`PCL2 launcher`。

---

## 8. 本交付物清单

| 文件 | 内容 |
|---|---|
| [mc-launcher-market-usage-evidence-2026-12-23.md](D:/Projects/_research/mc-launcher-study/landscape/mc-launcher-market-usage-evidence-2026-12-23.md) | 本底稿（中文结构化，含已核实/未核实标记） |
| [github-metrics-2026-12-23.csv](D:/Projects/_research/mc-launcher-study/landscape/github-metrics-2026-12-23.csv) | 14 个仓库的 stars/forks/open issues/releases/二进制下载/元数据下载/许可/最近 push/取数时间 |
| [bilibili-video-signals-2026-12-23.csv](D:/Projects/_research/mc-launcher-study/landscape/bilibili-video-signals-2026-12-23.csv) | 14 条 B 站代表视频的 BVID、标题、UP、发布日期（UTC+8）、播放、点赞、投币、收藏、URL |

> **最终报告引用纪律**：① 不得把 star 数写成用户数；② 不得把 GitHub 资产下载写成安装用户数；③ 任何「最热门/最多人用」须带「公开信号/累计下载事件」限定语；④ PCL2 的「不再提供 MC 下载」、Modrinth 的 Spark Universe 归属、BakaXL 4.0 正式版、MultiMC 2026-11-15 重启均以本稿链接的官方原文为准；⑤ TLauncher 的未核实指控不得写成事实。
