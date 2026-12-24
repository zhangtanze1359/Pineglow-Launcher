# t4 独立证据审计报告：关键数字、源码架构与产品结论复核

**执行：verifier（agency-evidence-collector）｜任务：t4 [verify]｜Attempt：1（attempt_id 5052d97a-aa89-4235-8b97-51205003c379）**
**审计窗口：2026-12-23 20:38–21:05 UTC+8（北京时间）｜性质：只读复核；未改动任何成员底稿、未改动任何被调研仓库源码、未改动松光源码。**

被审计材料：
- t1 市场底稿：`D:\Projects\_research\mc-launcher-study\landscape\mc-launcher-market-usage-evidence-2026-12-23.md`（含 `github-metrics-2026-12-23.csv`、`bilibili-video-signals-2026-12-23.csv`）
- t2 架构底稿：`D:\Projects\_research\mc-launcher-study\architect\mc-launcher-architecture-deep-dive.md`
- t3 产品底稿：`D:\Projects\松光启动器\docs\research\mc-launcher-study\t3-product-design.md`

本审计自身产物（全部为 verifier 新增文件）：
- 本报告：`D:\Projects\_research\mc-launcher-study\verify\t4-independent-audit.md`（另存一份到 `docs/research/mc-launcher-study/t4-independent-audit.md`）
- 机器可读断言表：`verify/audit-table.csv`（83 条）；可读审计表：`verify/audit-table.md`
- 断言源数据：`verify/claims.json`；14 仓重取明细：`verify/refetch-release-aggregate.csv`、`verify/metrics-comparison.md`、`verify/raw/*`（原始 API JSON、页面快照、Issue 元数据、B 站数据）；复现脚本：`verify/refetch/{aggregate.py,issues.py,scan.py,render_claims.py,metrics_table.py}`

---

## 0. 委托方口径校正（硬约束，写入最终报告边界）

> 以下为 captain 于本轮转达的用户校正；前半句“被举报后被迫收缩”属委托方口径，不是本审计从 GitHub Release 独立取证的因果结论（Release 原文只写“为遵守相关法律法规”）。

1. **PCL2 停止提供 MC 下载，是其自身被举报后被迫的产品收缩**，不是可供借鉴的设计趋势，不适用于松光。
2. **最终报告不得把“不再提供下载 / 移除安装链路”列为对松光的建议**；不得写成“行业必然”“合规要求”或“行业趋势”。
3. **松光继续保留完整的版本下载、安装、加载器安装与修复能力。**
4. 受影响原文：t1 §5.4“2026-10 失去原版下载功能说明合规与功能边界是国产启动器首要风险”（泛化，建议删改）；t3 开头“先校正四个事实”及 §1.1、§0 中把 PCL 移除下载作为行业变化/张力叙述处必须加“个案、被动收缩、不构成趋势或建议”；t3 X7 中“PCL 法规突变移除核心能力”改为“PCL 个案：被举报后的被迫收缩”，仅用于提示单一供应商外生冲击风险；t3 R1–R10 未建议移除下载链路（R1/R7/R8 反而建议保留完整安装与离线能力），核对通过。详见审计表 **P-04**。

---

## 1. 审计结论摘要

**共独立复核 83 条断言：confirmed 60 条、corrected 14 条、unverified 9 条。**（unverified 中多条是底稿自己已诚实标注为未核实/推断的项，本审计确认该标注应保留，而非新发现的错误。）

| 审计域 | 断言数 | confirmed | corrected | unverified | 判定 |
|---|---:|---:|---:|---:|---|
| N：数字/排名证据（含 GitHub、官方页、B站） | 26 | 23 | 3 | 0 | 所有核心计数与排名在标注口径下可复现；偏差均为实时计数向上漂移；3 条为口径/表述修正 |
| R：关键排名结论 | 6 | 2 | 3 | 1 | R-01、R-04 成立且已带限定；R-02“Modrinth 增长第一”过强须降级；R-03 属研究判断；R-05 中国座次无数据；R-06 引文须精确 |
| A：源码架构抽检（5 个源码级项目） | 24 | 22 | 2 | 0 | 技术栈、模块边界、启动/下载主链路全部回到固定 SHA 源码复核；无凭空引用；2 处重试语义需修正，另发现 ATL 一个源码级重试上界隐患 |
| P：产品结论/设计模式/争议事件 | 27 | 13 | 6 | 8 | 关键一手依据充分（PCL/GD/HMCL/Prism/Modrinth/ATL/TLauncher）；6 条事实或口径须改；8 条应保持/降级为 unverified；设计模式是可靠的“机制归纳”，不是经实证的效果因果 |
| **合计** | **83** | **60** | **14** | **9** | 三份底稿主线可信，修正后可进入最终报告；无阻断性错误 |

### 1.1 核心数字：可复现，无矛盾性偏差

- 14 个 GitHub 仓库的 **stars / forks / watchers / Release 总数 / 最新 Release 与日期 / r90 / 非元数据与元数据下载 / 仅 issue 的 open 数** 全部与 t1 快照一致或只出现**单调向上的计数漂移**（下载、star、评论、播放只增不减，幅度极小）。没有发现一个方向相反、数量级错误、或版本号/日期错配。
- 关键数重取对照（原值 → 本次重取，2026-12-23 20:39–20:52 UTC+8）：
  - Prism 非元数据下载 **14,885,980 → 14,886,561（+581）**；stars 11,462 不变；元数据 126,200→126,210。
  - GDLauncher 旧版原始 **47,814,795 → 47,814,829**，其中元数据 **43,415,610 → 43,415,642**，占比仍 **90.80%**；非元数据 4,399,185→4,399,187；v1.1.30 `latest.yml` 22,983,229→22,983,260。
  - Axolotl 原始 257,934→257,961，元数据 182,502→182,503（**70.75%**），非元数据 75,438→75,458；121 个 Release、建仓 2026-07-13 不变。
  - ATLauncher 官网累计 **19,718,180 → 19,718,221（+41）**；24h 游戏时长 1,737h 不变，派生 1,737÷24=72.4 平均在线。
  - HMCL 非元数据 1,495,888→1,495,948；稳定 v3.17.3 资产合计 34,036→34,073、exe 18,089→18,117。
  - Modrinth App 非元数据 1,108,643→1,108,744；r90=19、r365=116 精确成立。
- **逐仓完整差异表见 §3.1（14 行）；每条断言的证据与修正见 §9 全表。**

### 1.2 必须修改的 14 条（corrected 清单）

| # | 审计表 ID | 问题类型 | 原断言 → 修正版 |
|---|---|---|---|
| 1 | R-02 | **关键排名过度推断** | “Modrinth App 增长动能最强/增长第一（90天19 Release、116/年）” → **没有用户/下载时间序列，不能证明用户增长第一；按发布数它也不是最高（Axolotl 34/90天、121 条、建仓5个月；BakaXL 23）**。可保留：“头部第三方桌面中，Modrinth App 是 2026 年产品迭代/功能公告最密集、对 Prism 最具挑战性的 challenger；Axolotl 是发布更频但基数小的早期新秀；增长排名 unverified。” |
| 2 | R-05 | 无依据座次 | “可证实……BakaXL 为第三、Axolotl 为新秀” → **BakaXL 第三无用户/下载数据支撑**；改为“国产头部 HMCL/PCL2 信号强；BakaXL、Axolotl 为观察位，座次 unverified”。 |
| 3 | R-06 | 引文失真 | “官方自称 2026 是发布最多的一年” → 原文是 **“third major release of 2026, more than we've had in any other year!”**，限定为 major release，不是全部 Release 总数。 |
| 4 | N-04 | 许可证字段口径 | CSV `license_declared` 写 modrinth/code GPL-3.0-only → GitHub 仓库级 API 实为 **NOASSERTION**；GPL-3.0-only 是 `apps/app` 与 `packages/app-lib` **包级**许可。其余 NOASSERTION 仓同理（N-16）。 |
| 5 | N-11 | 数据质量陷阱 | FTB App“近一年 51 个 Release” → API `published_at` 中 **50/51 条被批量置为 2026-04-08**，`created_at` 显示 v1.29.2 等于 2025-12-02 创建。**不得把 51 当近一年真实发布节奏**。 |
| 6 | N-16 | CSV 字段混用 | `license_declared` 混合 API 原值与人工归纳值 → 最终报告逐仓注明“GitHub API 原生 SPDX”还是“作者按 LICENSE 文件归纳”。 |
| 7 | A-M4 | 重试次数语义 | Modrinth “fetch 每次 2 attempts” → `FETCH_ATTEMPTS=2`，循环 `1..=(FETCH_ATTEMPTS+1)`，**最多 3 次 HTTP 尝试（1 初始 + 2 重试）**。 |
| 8 | A-ATL2 | 重试语义 + 源码隐患 | ATL “MAX_ATTEMPTS=3 重试 / 超时最多 3 次” → `downloadRec(1)` 且 `attempt>3` 停止 = **最多 3 次总尝试（1 初始 + 2 重试）**；另 `downloadFile(tries++)` 是后置自增，递归传入旧值 0，`tries<3` 的“最多 3 次超时重试”静态语义上**永不递增、上界失效**（未运行复现，详见 A-ATL2）。 |
| 9 | P-03 | “只/仅”过强 | PCL 2.99.2.0“只新增地图下载与简介翻译” → **主要新增功能为这两项，同时包含多项优化与 Bug 修复**（更新中断下载、切版本覆盖 Mod 列表、查看输出崩溃等）。 |
| 10 | P-04 | 用户校正/泛化 | PCL 移除下载“说明合规与功能边界是国产启动器首要风险” → **个案、被举报后被迫收缩；不是趋势、不适用于松光、不得建议移除下载/安装链路**。 |
| 11 | P-05 | 日期错误 | PCL issue #3213“2022-12-04” → 实际 **created 2024-01-28，closed 2024-02-19**；60 评论与标题属实。 |
| 12 | P-06 | 日期/计数口径 | Prism #154“2022-10-18、54赞” → **created 2022-10-20，reactions 总数 54（+1 49、rocket 4、eyes 1）**；#991“45评论” → **41 评论，reactions 61**（+1 61），created 2023-04-13、closed 2024-05-09。 |
| 13 | P-18 | 计划 vs 实际许可证 | 2022 GD 博客“拟用自定义 EULA（禁商用/再分发）” → 那是历史计划；**实际当前 LICENSE 是 BUSL-1.1**（Additional Use Grant None、4 年后转 GPLv3），不是博客描述的 EULA。最终以 BUSL-1.1 为准。 |
| 14 | P-22 | 跨稿版本口径 | t3“官方启动器没有可核实的新版号” vs t1“3.47.2”表面矛盾 → **Mojang 官方渠道未取到启动器版本号；社区维护的 Minecraft Wiki 记 3.47.2（Beta 2026-12-15，Release 2026-12-17）；官方 piston manifest 只核实游戏版本 26.4.1（2026-12-17T14:36:40Z）**。t1 标“二手”成立；最终并列写清来源，不把 3.47.2 写成 Mojang 官方声明。 |

> 另：t3 §1.3 #1146 日期写成“2023-10-11”，实际 created **2023-06-10**（+1=25 正确）；该日期错归入 P-06 备注，最终引用时改为 2023-06-10。

### 1.3 关键排名裁定（最终报告可直接采用的措辞）

| 审计 ID | 排名问题 | 裁定 | 最终建议措辞 |
|---|---|---|---|
| R-01 | 综合最热门第三方桌面 | **confirmed（仅公开代理指标）** | “以 GitHub star、可量化 GitHub 二进制下载、发布节奏与教程热度等公开代理综合，Prism Launcher 是第三方桌面第一：11,462 star、非元数据下载约 1,489 万、2026 年 15 个 Release（含预发布，3 个 major）、近 90 天 3 个；均为关注/分发代理，不是 MAU。” |
| — | 最强挑战者 / 增长动能 | **R-02 corrected** | “Modrinth App 是头部产品中 2026 年迭代与产品动作最密集的挑战者：r90=19、r365=116、Spark Universe 归属与多项 2026 功能；但无下载/用户时间序列，不能证明增长第一。Axolotl 发布频率更高（r90=34、5 个月 121 条、1,031 star、75,458 下载）但基数小。” |
| — | 最好用 | **R-03 unverified as fact → 判断** | “不存在单一客观赢家；按场景的推荐（Modrinth App 生态/整合包；Prism 开源可控多实例；HMCL 中文 Windows 全功能；PCL2 存量/交互但缺下载）是**研究员基于功能与公开信号的判断**，未实机对照/满意度抽样。” |
| R-04 | 使用人数最多 | **confirmed as properly-qualified statement** | “含官方时，官方 Launcher 结构性最大是推断（无 MAU）；第三方可量化累计下载事件第一为 Prism 的 GitHub 非元数据下载；这不是唯一用户数。中国真实排名 unknown，任何一方都不得写成‘用户最多’。” |
| R-05 | 中国市场座次 | **corrected → unverified** | “HMCL 与 PCL2 同处国产头部（强信号）；BakaXL/Axolotl 是观察位；精确座次无公开数据，unknown。” |
| R-06 | Prism 年度发布 | **corrected as above** | 引用原文 “third major release of 2026…”。 |

---

## 2. 复核方法与可复现命令

1. **GitHub 重新取数（20:38–20:48 UTC+8）**：`gh api repos/OWNER/REPO` 取 14 仓元数据（写入 `verify/raw/repo_*.json`、`refetch-repos.csv`）；`gh api --paginate --slurp "repos/$R/releases?per_page=100"` 拉取全量 Release 原始 JSON（`verify/raw/releases_*.json`，最大 XMCL 40MB→转 UTF-8 后 20MB），用独立脚本按资产名正则 `.yml/.blockmap/.zsync/.sha256/.txt/.json/.sig/mapping` 归类并逐资产求和；`search/issues?q=repo:R is:issue is:open` 重取仅 issue 开放数；`gh api repos/R/issues/N` 重取 40 个被引用 issue 的标题/状态/创建关闭日期/评论数/反应明细（`raw/issue-meta.json`）。
2. **时间边界修正**：初版聚合用 `timedelta.days` 截断会把 365.xx 天算成 365 天，出现 Modrinth 117、Zalith2 53 的假偏差；改用 `total_seconds() <= 365*86400` 后为 **116 / 52**，与 t1 一致（截止时刻 2026-12-23 20:45–20:07 UTC+8；边界样本 v0.10.24@2025-12-22T20:23Z、2.0.0_beta-20251222a 均超出）。此过程仅记录为本审计方法演进，**不是底稿错误**。
3. **许可证/内容一手文件**：`gh api repos/R/contents/PATH -H "Accept: application/vnd.github.raw"` 读取 PCL `LICENCE`/README、GD Carbon `LICENSE`/README、Modrinth `apps/app/LICENSE`+`COPYING.md`+`packages/app-lib/COPYING.md`、MultiMC `COPYING.md`、Axolotl `COPYING.md`+`REUSE.toml`+`LICENSES/`、HMCL 源码头 SPDX；`gh api repos/R/license` 查 API 结果（缺则 404）；GitHub 仓库网页抓归档横幅；`curl -sI` 验证 PCL 旧 URL 重定向与 GDLauncher 302。
4. **官方/社区页面快照**：`curl -L` 以普通浏览器 UA 抓取并保存到 `verify/raw/`：ATLauncher stats、Modrinth news、MultiMC a-new-start、TLauncher home/privacy、Prism troubleshooting/FAQ、HMCL FAQ/stable changelog、Modrinth invalid-session/WebView2 支持文、Axolotl 官网、XMCL 官网、GD 官网/docs(vs, offline)/2022 blog、Minecraft Wiki `Launcher_3.47.2` 与 `Minecraft_Launcher`、Mojang piston `version_manifest_v2.json`、ATLauncher 官方 wiki 仓库 raw 4 页、PCL2Help Defender 帮助页、BakaXL README 与 v4 帮助首页。均 HTTP 200（GD 下载链接为 302）。
5. **B 站**：`api.bilibili.com/x/web-interface/view?bvid=…` 重取 9 个关键视频统计（`verify/raw/refetch-bilibili.csv`）；`x/v2/reply?type=1&oid=…&sort=2&ps=20` 抽查 Axolotl 与 BakaXL 视频热评。
6. **源码复验（固定 SHA，只读）**：`git -C repos/<n> rev-parse HEAD`、`describe --tags`、`status --porcelain` 确认 5 个克隆分别位于 `hmcl b8119648…(v3.17.3)`、`prism 9e44e925…(12.0.0)`、`modrinth-code 40db6f53…(v0.25.1)`、`atlauncher fea28a18…(v3.4.43.1)`、`gdlauncher-carbon 68a3c6c5…(develop)`，工作树全部 0 改动。用 `grep`/Python 扫描源码定位到文件+行号+符号，对 t2 的 24 条高影响结论逐条核对；对 ATL/Modrinth 重试语义与 GD Range 续传做了逐行阅读。
7. **未做/不能做**：未运行任何启动器、未下载安装包/未执行其二进制、未做性能或行为实测、未实机走查 GUI/无障碍；未读取团队成员其他私有草稿；未联网重取 YouTube/Reddit/V2EX（沿用 t1 的缺口声明）；未取得 TLauncher 反病毒原始报告。

---

## 3. 数字审计

### 3.1 14 仓快照重取 vs t1 原值（2026-12-23 20:07 原值 / 20:39–20:42 重取）

> 读法：单元格“原值”表示与重取完全一致；“原值 → 重取 (±差值)”表示实时计数漂移。Watchers 与 r90 全部 14 仓一致（只列一个值）。许可证列同时列 t1 归纳值与 GitHub API 本次 `license.spdx_id`。`GDLegacy` 归档栏 True/True 为原 CSV archived 与重取 archived。

| 仓库 | Stars 原→重取 | Forks 原→重取 | Watchers | Open 仅issue 原→重取 | Open 含PR 原→重取 | Release 总数 | 最新 Release（不变） | r90 原→新 | 非元数据下载 原→重取 | 元数据下载 原→重取 | 最新版资产合计 原→重取 | 归档 | GitHub API 许可证 |
|---|---:|---:|---:|---:|---:|---:|---|---:|---:|---:|---:|---|---|
| Prism | 11,462 | 1,807 | 49 | 518 | 591 | 36 / 36 | 12.0.0 @2026-12-01 | 3 | 14,885,980 → 14,886,561 (+581) | 126,200 → 126,210 (+10) | 679,052 → 679,621 (+569) | False / False | GPL-3.0 / API:GPL-3.0 |
| Modrinth | 2,623 | 721 | 13 | 1,058 | 1,098 → 1,099 (+1) | 148 / 148 | v0.25.1 @2026-12-21 | 19 | 1,108,643 → 1,108,744 (+101) | 0 | 861 → 873 (+12) | False / False | GPL-3.0-only (apps/app; monorepo mixed) / API:NOASSERTION |
| HMCL | 11,279 | 1,316 | 103 | 459 | 548 → 547 (-1) | 367 / 367 | v3.18.0.370(预) @2026-12-09；稳定 v3.17.3 @2026-11-27 | 16 | 1,495,888 → 1,495,948 (+60) | 0 | 8,613 → 8,627 (+14) | False / False | GPL-3.0 / API:GPL-3.0 |
| PCL2 | 10,116 | 1,680 | 32 | 208 | 281 | 91 / 91 | 2.99.2.0 @2026-12-20 | 5 | 0 | 0 | 0 | False / False | Custom: PCL distribution limited license (not OSI) / API:NOASSERTION |
| BakaXL | 569 | 52 | 14 | 231 | 231 | 44 / 44 | 4.0.4 @2026-12-19 | 23 | 15,050 → 15,055 (+5) | 0 | 309 → 314 (+5) | False / False | Portal repo no license; launcher not fully open source / API:null |
| ATLauncher | 867 | 244 | 25 | 132 | 132 | 230 / 230 | v3.4.43.1 @2026-12-15 | 3 | 144,046 → 144,052 (+6) | 0 | 1,852 → 1,858 (+6) | False / False | GPL-3.0 / API:GPL-3.0 |
| GDCarbon | 249 | 45 | 8 | 54 | 56 | 0 / 0 | 无 Release（官网 2.0.40） | 0 | 0 | 0 | 0 | False / False | BUSL-1.1 (Change License GPLv3) / API:NOASSERTION |
| GDLegacy | 1,188 | 232 | 25 | 444 | 450 | 94 / 94 | v1.1.30 @2023-01-29 | 0 | 4,399,185 → 4,399,187 (+2) | 43,415,610 → 43,415,642 (+32) | 26,440,329 → 26,440,362 (+33) | True / True | GPL-3.0 / API:GPL-3.0 |
| MultiMC | 4,709 | 1,053 | 87 | 300 | 308 | 17 / 17 | 0.6.14 @2021-12-09 | 0 | 45,409 → 45,410 (+1) | 0 | 0 | False / False | Mixed (Apache-2.0/MS-PL portions; custom terms) / API:NOASSERTION |
| XMCL | 1,748 | 232 | 16 | 38 | 56 | 243 / 243 | v0.77.3 @2026-12-20 | 11 | 3,307,248 → 3,307,407 (+159) | 760,077 → 760,096 (+19) | 16,135 → 16,270 (+135) | False / False | MIT / API:MIT |
| FTBApp | 129 | 32 | 9 | 29 | 29 | 51 / 51 | v1.30.0 @2026-06-26 | 0 | 0 | 0 | 0 | False / False | LGPL-2.1 / API:LGPL-2.1 |
| FCL | 5,435 | 421 | 63 | 350 | 361 | 205 / 205 | 1.3.5.4 @2026-12-22 | 20 | 9,993,118 → 9,993,545 (+427) | 0 | 13,720 → 14,109 (+389) | False / False | GPL-3.0 / API:GPL-3.0 |
| Zalith2 | 2,483 → 2,484 (+1) | 794 | 48 | 138 | 141 | 75 / 75 | 2.9.3 @2026-12-12 | 12 | 4,127,642 → 4,127,984 (+342) | 69,049 → 69,050 (+1) | 121,529 → 121,838 (+309) | False / False | GPL-3.0 / API:GPL-3.0 |
| Axolotl | 1,031 | 103 | 1 | 116 | 147 | 121 / 121 | v1.11.6 @2026-12-18 | 34 | 75,438 → 75,458 (+20) | 182,502 → 182,503 (+1) | 未给合计 → 4,554 | False / False | GPL-3.0-only (desktop packages) / API:NOASSERTION |


**t1 github-metrics CSV 的偏差清单（全部）**：
- **下载计数（全部正向、幅度 0.0004%–0.03% 级）**：Prism 非元数据 +581、元数据 +10、最新版合计 +569；Modrinth 非元数据 +101、最新版合计 +12；HMCL 非元数据 +60、最新版合计 +14；BakaXL +5/+5；ATLauncher +6/+6；GD 旧版非元数据 +2、元数据 +32、最新版合计 +33；MultiMC +1；XMCL 非元数据 +159、元数据 +19、最新版合计 +135；FCL +427/+389；Zalith2 +342/+1/+309；Axolotl +20/+1。PCL2、FTB App、GD Carbon 均 0，无偏差。
- **仓库计数**：Zalith2 stars 2,483→2,484(+1)；Modrinth 含 PR open issue 1,098→1,099(+1)；HMCL 含 PR open issue 548→547(-1) 且 pushed_at 由 2026-12-22 更新到 2026-12-23T12:36:00Z；其余 stars/forks/watchers/仅issue/release/最新 tag 日期/归档状态全部精确一致。`GDLegacy` 的 `pushed_at=2026-08-21T21:14:37Z` 与归档横幅日期 Aug 21, 2026 一致。
- **Release 数**：14 仓 total 与 r90 全部一致；r365（t1 文内）Prism 15、Modrinth 116、HMCL 78、PCL2 23、BakaXL 44、ATL 9、GDCarbon 0、GDLegacy 0、MultiMC 0、XMCL 53、FTB 51（**见 N-11 异常**）、FCL 79、Zalith2 52、Axolotl 121 全部精确复现。
- **单资产/历史峰值**：Prism 12.0.0 五项、Prism 9.4 历史峰值 2,139,513、HMCL 3.5.5.exe 37,015→37,016(+1)、HMCL v3.18.0.370 四项、HMCL v3.17.3 合计/exe、Modrinth 最新版各项/历史 20,456、BakaXL 4.0.4 五项、ATL 3.4.43.1 三项/历史 8,553、XMCL 0.77.3 appx 11,744→11,854(+110)/历史 234,929、FCL 各项/历史 188,416、Zalith2 各项/历史 187,311→187,314(+3)、Axolotl 最新版各项/历史最高单资产、GD 旧版 latest.yml 与 win setup——全部在预期漂移范围内；无一处原值高于重取值、无数量级或字段错配。逐项见 N-17..N-23 及 `raw/details.txt`。
- **B 站 CSV**：抽查 9 条（含全部排名/结论引用的关键视频）播放、点赞、投币、收藏、UP、发布日期一致或微增；偏差逐条列于 N-26。其余 5 条（Verse、PCL2 复活测评等其他）未逐条重取，保留原快照。
- **官方页动态数**：ATL stats 19,718,180→19,718,221(+41)、1,737h 不变；XMCL 官网仍为旧构建快照 3.6M/1.7K/225/59；GD 302 目标 2.0.40 不变。
- **唯一需要“修正”的数字不是漂移，而是 FTB App 的 r365=51 口径假象（N-11）**：50 条 `published_at` 同为 2026-04-08；`created_at` 揭示它们实际是 2024–2026 老版本被批量重发。要衡量真实节奏请用 `created_at` 或注明该异常。

### 3.2 派生量与口径复核

- GD 旧版：43,415,642 ÷ 47,814,829 = **90.80%** 元数据；非元数据 4,399,187 ÷ 47,814,829 = 9.20%。原始总量若对外称“下载量”夸大 10.87 倍（47,814,829 ÷ 4,399,187），与 t1“近一个量级”一致。
- Axolotl：182,503 ÷ 257,961 = **70.75%** 元数据、29.25% 非元数据。
- ATLauncher：19,718,221 ÷ 144,052 = **136.9 倍**；1,737 ÷ 24 = **72.4 人**平均同时在线（仅 24h 游戏时长派生，假设统计覆盖全体且均匀；不可当 MAU/DAU）。
- Prism 非元数据 14,886,561 vs 第二名 FCL（Android）9,993,545；若限桌面第三方，第二为已归档 GD 旧版 4,399,187，第三 XMCL 3,307,407，第四 HMCL 1,495,948，第五 Modrinth App 1,108,744。排序稳健，不因漂移改变。
- 交叉口径：GitHub 资产下载不含官网/CDN/应用商店/Flathub/WinGet/网盘/QQ群；Modrinth App 主渠道不在 GitHub，真实量 unknown；HMCL 官网稳定版指向网盘，GitHub 只是下限；PCL/FTB 无 GitHub 资产；ATL 官网统计 19.7M 与 GitHub 144k 差 137 倍。t1 §3.3–3.4 的结论全部成立，是最终报告必须继承的核心口径纪律。

---

## 4. 架构结论抽检（每个源码级启动器：技术栈 + 模块边界 + 启动/下载主链路）

> 证据根目录 `D:\Projects\_research\mc-launcher-study\repos\`，以下 `@` 后为固定提交。完整 24 条见 §9 的 A-* 行。

| 项目@commit | 技术栈/模块边界 | 启动主链路抽检 | 下载主链路抽检 | 抽检结论 |
|---|---|---|---|---|
| **HMCL** @b8119648 v3.17.3 | Java 17+(推荐21)、JavaFX、Gradle 多模块 HMCL/HMCLCore/HMCLBoot + helper；核心用 JavaFX ReadOnlyObjectProperty（边界折中已自标） | DefaultLauncher.generateCommandLine → ManagedProcess/StreamPump；HMCLGameLauncher 覆盖；Draft CAS→Snapshot | FetchTask DEFAULT_RETRY=5、attemptsLimit=6、Range+If-Range+416；并发 min(4×CPU,64)；CN BMCLAPI 优先；SHA 缓存+流式校验；SHA512withRSA 自检 | 5/5 confirmed |
| **Prism** @9e44e925 12.0.0 | C++23、Qt6 Widgets(6.8+)、CMake、meta.prismlauncher.org/v1/ | LaunchController→MinecraftLoadAndCheck→LaunchStep 链→LauncherPartLaunch stdin 脚本→NewLaunch.jar EntryPoint→StandardLauncher MethodHandle.invokeExact | Application 默认并发6/重试2；NetJob 404不重试、整体最多2轮；Request 429 指数退避≤60s/≤4次读 Retry-After；HttpMetaCache ETag/MD5；无 Range | 5/5 confirmed |
| **Modrinth App** @40db6f53 v0.25.1 | Rust theseus_gui（Tauri2）+ theseus/app-lib + Vue3/TS/Vite/Tailwind；apps/app+app-lib GPL-3.0-only | create_launcher_jar(theseus.jar agent)→RpcServerBuilder→ProcessManager；rpc set_system_property→call_method("launch") 反射；沙箱 should_sandbox | 安装并发上限3；Minecraft 下载并发8；SQLite WAL/busy_timeout30s/60迁移；64分片锁+recover；**FETCH_ATTEMPTS=2 → 总尝试最多3次（修正）**；无 HTTP Range | 6 条抽检：5 confirmed、1 corrected（A-M4 重试次数） |
| **ATLauncher** @fea28a18 v3.4.43.1 | Gradle Java 1.8、Swing/FlatLaf 3.5.4、OkHttp 4.12.0；managers+Instance/InstanceInstaller+MCLauncher+network/utils | MCLauncher.getArguments/replaceArgument→ProcessBuilder(arguments).directory(root).redirectErrorStream(true) | concurrentConnections=8 固定线程池；hash 长度识别 MD5/SHA256/SHA512/SHA1/murmur；**downloadRec 最多3总尝试（1+2），超时后置自增隐患（修正）**；重试删文件无Range | 5 条抽检：4 confirmed、1 corrected（A-ATL2） |
| **GDLauncher Carbon** @68a3c6c5 develop | ow-electron 44.11.3 + SolidJS/Kobalte；Rust carbon_app edition2024（axum/rspc/tokio/reqwest/rusqlite）；8 workspace crates；外部 daedalus 未验证 | prepare_game→run/minecraft.rs process_minecraft→launch_minecraft/generate_startup_command（L514/L724）；token 日志 <REDACTED> L802；不设 kill_on_drop L815；pidfile/孤儿接管 | DownloadManager append(true)+start_loc=len+L203 Range header+Content-Range L217-252 对齐；active_downloads DB 去重；SQLite WAL；logger 256MiB；BUSL-1.1 非OSI | 5/5 confirmed |

**架构抽检结论**：t2 的 24 条抽检结论中 22 confirmed、2 corrected（均为重试语义，非结构性错误）；未发现 t2 编造文件/行号/符号、错配许可证或把外部未验证服务端行为说成事实。t2 自己标注的边界（HMCL AdditionRef 条款未验证、Prism Forge processors 推断由 meta 服务端完成、Modrinth 加载器细节/沙箱 OS 矩阵、ATL 巨型类未逐行、GD daedalus 外部依赖未验证、静态阅读无运行实测）全部应保留到最终报告。

**独立新发现（不在底稿中，需 t2 团队知悉但不必大改）**：
- **ATL `Download.downloadFile(int tries)` 的 SocketTimeoutException 重试上界疑似失效**：`if (e instanceof SocketTimeoutException && tries < 3) { … downloadFile(tries++); return; }`（`Download.java#L618-L624`）。后置自增传入旧值，初始调用 `downloadFile(0)` 后每次递归仍收到 0，`tries` 永远到不了 3；若连接持续超时，预期“最多3次”会变成无限递归直至栈溢出或环境变化。另 `downloadRec(1)` 的 `MAX_ATTEMPTS=3` 是总尝试次数而非重试次数。这是静态语义结论、未编译/运行复现；建议由架构作者或 QA 用最小 Java 程序/单测确认。若时间不足，最终报告可采纳安全的仅事实表述：“ATL 的整文件重试次数常量为 3（含义是总尝试 1 初始+2 重试），重试前删除已下载文件、无 Range 续传；其连接超时递归重试上界存在静态可疑点，未运行验证。”
- 可顺带注意：t1 高层摘要“ATL 重试 3 次”若照抄会误导为 3 次重试，最终按上述精确表述。

---

## 5. 产品结论审计

### 5.1 优先复核项（captain 指定）逐项结果

| 优先项 | 结论 | 一手证据（本次亲自取回） |
|---|---|---|
| PCL 官方 repo 重定向、README 称含“大部分源代码”、NOASSERTION | **confirmed**（P-01） | `curl -sI https://github.com/Hex-Dragon/PCL2` → 301 Location `https://github.com/Meloong-Git/PCL`；README 原句“包含 PCL 的大部分源代码，包括 UI 库、动画模块、下载模块、Minecraft 启动模块等！”；`license.spdx_id=NOASSERTION`；LICENCE 首行《PCL 分发有限许可》。注：LTCat/PCL 是 404，不是重定向。 |
| PCL 2.99.0.0@2026-10-20 因法规移除 MC 下载；2.99.2.0 内容；2.99.1.0 ECDSA | **confirmed**（P-02）；“只新增” corrected（P-03）；泛化 corrected（P-04） | Release 原body；“为遵守相关法律法规，PCL 不再提供 MC 下载功能，非常抱歉 qwq……”。2.99.2.0 版本号留到 2.100.0.0 的原话与地图/翻译主项；“只新增”不准确；事件解读按 §0 用户校正。 |
| GD 旧仓归档日期；Carbon README alpha/Discord-only vs 官网/文档 feature-parity；广告/许可变化 | **confirmed**（P-16/P-17/P-18）、当前广告实况 **unverified** | GitHub 归档横幅“archived by the owner on Aug 21, 2026”；Carbon README #L53 原句 alpha+Discord-only；官网首页“Free, with no overlay or premium tier.”；docs vs 页“already reached and surpassed feature-parity”；2022 博客原文广告+订阅+拟用 custom EULA；实际 LICENSE 为 BUSL-1.1（不是 EULA）；#332 open 16 评论。当前是否展示广告/付费档无法从这些推出，实测未做。 |
| BakaXL v4 预览状态与 v3 文档可能过期 | **confirmed as status contradiction**（P-14）；v3 强制更新/128线程 current 适用性 **unverified**（P-15） | README roadmap 4.0.0-Bunny/Pre-Release；v4 帮助首页 WARNING“目前 BakaXL 4.0 处于早期预览，大部分功能暂不可用或经常发生变动，请勿作为主要游戏启动器”；但 GitHub Release 4.0.4 元数据 prerelease=false，正文“通道: 正式版 / Stable Channel”，另有 4.0.3/4.0.2/4.0.1/4.0.0 五个非预发布 tag。两者冲突，最终写“口径不一致、成熟度未实测”，不要只信一方；v4 帮助仍有“无限弹窗提醒更新”FAQ 标题，v3 手册条款须版本限定。 |
| 官方启动器版本号不可核实，只能核实游戏 26.4.1(2026-12-17)，help 为 JS 渲染 | **corrected/统一口径**（P-22） | piston manifest latest release **26.4.1** releaseTime 2026-12-17T14:36:40Z 官方确认；Minecraft Wiki `Minecraft_Launcher`/`Launcher_3.47.2` 两个页面 HTTP 200，明确写 Launcher 最新版本 3.47.2、Beta 2026-12-15 / Release 2026-12-17。因此“没有新版号”应改“Mojang 官方渠道未取到；社区 Wiki 二手记 3.47.2”。help.minecraft.net 正文 JS 渲染我们未重取，沿用 t3 缺口。 |
| TLauncher 指控仅未核实 | **confirmed as proper handling**（P-23/P-24） | 官网自述全部原文取回；spyware/挖矿无 AV/司法一手材料，保持 unverified，不写成事实。 |

### 5.2 其他产品结论与设计模式

- **HMCL**（P-09、P-10、A-H*）：FAQ 自动安装正式版、更改日志 GP-6593/任务对象化/FreeType 全部一手确认；150+ 贡献者与 AdditionRef 条款未独立核实，保持官方自述/未验证。
- **Prism**（P-06、P-07、P-08）：签名/SmartScreen/旧系统/PolyMC 事件全部一手确认；离线账号需先有正版 MS 账号仅 develop 分支，**unverified for 12.0.0**；issue 反应计数修正 3 处。
- **Modrinth App**（P-11、P-12、P-13）：0.25.0 的 Troubleshooting/Copy content list/脱敏 debug zip/分组/Update all、0.25.1 修复、invalid session 删 auth 文件（自认 0.7.0+ bug）、WebView2 误删致不启动全部原文确认；离线模式无官方证据保持 unverified；“性能优于领先管理器”是厂商声明。
- **ATLauncher**（P-20）：Play Offline、禁用不删盘、Check updates/Reinstall、CurseForge 搜索不准、升级加载器备份警告、(Current) 标记、issue #715/#576 全部一手确认，产品侧证据质量高于市场侧预期。
- **设计模式 D1–D14（P-25）**：作为**机制级归纳**全部有一手事实/源码支撑（D1 实例隔离、D2 零决策、D3 自动 Java、D4 渐进披露、D5 任务命名、D6 错误诊断、D7 可逆、D8 身份分层、D9 离线降级、D10 深度生态+桥、D11 镜像路由、D12 主题/可关动效、D13 可验证分发、D14 退役政策）。**但**：
  - 这些是作者从多个产品文档/源码抽取的设计模式，**不是留存率、满意度或“好用”的因果实证**；最终报告用“观察到的设计机制/分析者归纳”，不要用“数据证明这些模式让用户更喜欢”。
  - D11 的“BakaXL 默认 128 线程”只来自 v3 历史手册，当前 v4 是否沿用 **unverified**；D8 的 Prism 离线前提同 P-08；D9 Modrinth 离线 correctly unknown；D3 的 GD Java Manager 等有官网/docs but效果未测。
  - D1–D14 的“对松光的含义”是建议/推断，不是已验证收益；t3 已标 [建议]/[推断]，最终务必保留标签。
- **反模式 X1–X10**：
  - X1 签名缺位（Prism 未购签名、ATL 安装警告、PCL Defender 排除帮助与 issue #689）**全部一手确认**；但它是产品信任/转化摩擦，不等于所有开源项目必须购买签名，建议表述为“可验证分发是可投入的产品能力”。
  - X2 强制更新：BakaXL v3 文档的历史记录 + v4 仍有更新弹窗 FAQ；**当前 v4 是否强制更新未实测**，不得泛化为 BakaXL 现状全部。
  - X3 非原子/取消即破坏：HMCL GP-6593、PCL 更新中断下载、GD 官方自承旧版 buggy 确认（均为已修复过去式，报告须写“曾发生、已修”，不要写成当前缺陷）。
  - X4 文件手术恢复登录：Modrinth 官方帮助原文确认；PCL 注册表敏感项/备份说明本次未逐页重取但 issue/文档引用合理；Baka 删 `.safe` 来自 v4 文档引用，未逐字复核，建议最终保留来源限定。
  - X5 下载源名实不符/静默失败：PCL #3213/#4334 与 2.99.1.0 更新修复原文确认，Modrinth Linux 旧 issue 已闭；注意 #3213 是 2024 年，不是 2022。
  - X6 令牌状态机脆弱：Prism #2302、Modrinth invalid session、HMCL 更新日志、GD 文档确认；X7 治理风险 PolyMC/GD 2人 bus factor/PCL 个案确认但 PCL 部分按 §0；X8 商业模式漂移按 P-16/P-17/P-18（历史计划≠现状，当前广告实况 unverified）；X9 功能膨胀/信息架构债是设计判断（Baka #918 等提供存在性信号，非量化）；X10 文档漂移 PCL 旧帮助/官方 wiki/GD/Baka 全部确认，但“PCL 旧帮助仍教自动下载”只证明文档滞后（t3 P4c 自标较早），不等于官方推荐旧路径。
- **用户痛点/好评证据**：所有被抽样引用的 GitHub issue 元数据（评论、状态、反应）均核对；它们证明**问题/诉求存在且受关注**，不能证明发生频率、未解决率或整体满意度。B 站高赞评论是自选样本；Axolotl @hmxxwu ♥19 引文未在重取顶层回复中复现（Galen563 ♥14、对空事务 ♥3 已复现），最终若保留应换为已复现评论或明确“取自 t1 初始快照、重取样本未见”。Baka 官方视频高赞“这是啥子启动器？”220 赞已复现。
- **评价性断言（R-03、P-27 等）**： “最好用”“第一梯队”“八家中最好的离线文档之一”等没有用户抽样/实机对照支撑，一律是研究员判断；必须带判断标签与置信度，不能写成客观事实或满意度结论。

---

## 6. 残余风险

1. **实时计数继续变化**：审计快照与最终报告发布可能隔小时/天；Prism/HMCL star 差仅 183，任何“第一”表述都应绑定“截至 2026-12-23 20:07–20:52 UTC+8 快照”，避免绝对化。
2. **下载事件≠用户**：即便剔除元数据，download_count 仍含重复下载、自动更新器、镜像/代理/CI/爬虫；Prism 14.89M 含多架构/便携包重复计数；Modrinth/HMCL/PCL/BakaXL 真实主渠道缺失。所有规模结论只能作代理排序。
3. **增长结论不可得**：无任何启动器的用户/下载时间序列。R-02 已降级；任何“增长最快/最强”最终只能指“产品发布节奏/功能密度”而非用户增长。
4. **FTB App 时间戳异常**可能导致任何按 GitHub `published_at` 统计的活跃度/节奏结论失真；如最终报告有 FTB 横向表，应加注或改用 `created_at`。
5. **许可证解读非法律意见**：HMCL AdditionRef-HMCL 完整条款未取得；Axolotl 为 REUSE 多许可混合仓（部分上游/PCL 限制条款），直接复用代码前须逐路径核查；PCL 非 OSI、BUSL 非 OSI、MultiMC 混合限制；最终报告只做许可证标识与商业复用风险提示，不做法律结论。
6. **PCL 事件因果边界**：公开一手只证实“因遵守法律法规停止提供下载”；“被举报后才收缩”按用户校正写入，本审计未取得举报/监管原始文书。不得将个案泛化为行业趋势或松光建议。
7. **架构静态阅读局限**：未编译、未运行、未测量性能/内存/并发实效；t2 的行号可能随分支变化（GD Carbon 为 develop 非发布 tag，随时可改）；ATL 超时递归隐患为静态推断，需运行验证。
8. **产品未实机**：GUI 流程、广告实况、离线行为、Baka 4 成熟度、无障碍/屏幕阅读器/键盘/缩放、Modrinth 是否支持任何离线模式均未实测；文字评价受厂商文案与自选证言影响。

---

## 7. 证据缺口（沿用并强化 t1/t3 自述）

- **无 MAU/安装用户数**：官方与全部第三方均无公开可验证用户数；中国区尤其结构性缺失（Gitee/官网网盘/QQ群/应用商店/爱发电不计）。
- **英文社区零样本**：Reddit 403/限流未取；YouTube 仅搜索标题/累计播放、无发布日期/正文，不能作 2026 质量判断；V2EX 小样本且主帖偏 2021；B站仅标题/统计/少量热评，字幕需登录未取，无法核验横评视频内结论。本次复核未尝试补取这些渠道（非本任务范围）。
- **官方启动器**：Mojang 无公开 Launcher MAU/官方版本变更日志页面；仅以社区 Wiki 二手与官方 piston 游戏清单佐证；help 正文 JS 渲染未取。
- **GD Carbon**：当前实际版本/发布日期、广告/订阅存废、GDL Account 文档是现状还是蓝图均不清楚；无 GitHub tag/release，只能到 develop commit。
- **BakaXL**：核心非开源且旧核心归档，无法源码级审计；4.0 成熟度与当前强制更新行为未实机。
- **TLauncher**：用户规模 unknown，恶意软件指控无一手检测/司法材料；仅官网自述足以做风险提示。
- **Axolotl 口碑**：正向/负向评论为自选、部分未复现；5 个月产品、长期稳定性未知。
- **ATL 官方新闻**（Java4Shell/FTB 恢复时间线）本次未复核；产品官网页未写细致体验，X 条弱证据保留中-低。

---

## 8. 最终报告必须保留的限制说明（可直接粘贴）

1. **数据时点与性质**：所有 GitHub、官网统计、B 站数字为 **2026-12-23 20:07–20:53 UTC+8 的快照**；本次独立重取（20:39–20:52）仅见小幅向上漂移。star、fork、下载、播放均是公开关注/分发代理指标，**不是用户数、活跃用户或满意度**。
2. **排名口径**：“最热门（第三方桌面）= Prism Launcher”仅基于公开代理综合；“Modrinth App 增长第一”不成立/不写，只写其 2026 年产品迭代与功能发布密集、是头部最强挑战者；Axolotl 发布更频繁但基数小。“最好用”无单一赢家，场景推荐是研究员判断，未实机/满意度验证。“用户最多”：含官方时官方最大是结构性推断（无 MAU）；第三方累计非元数据 GitHub 下载事件第一是 Prism；中国真实座次 unknown；**绝不写“Prism 用户最多”或“HMCL 用户最多”**。
3. **下载口径陷阱**：GitHub `download_count` 为资产级下载事件，含自动更新/重复/CI/镜像；GD 旧版 90.8%、Axolotl 70.7% 为元数据；ATL 官网 19.7M 与 GitHub 144k 口径不同不可与 Prism 混排；Modrinth/HMCL/PCL/BakaXL/FTB/GD Carbon 主渠道不在 GitHub，真实下载量 unknown。FTB App“近一年 51 Release”是 published_at 批量重写假象，不可当真实节奏。
4. **PCL2 事件边界（用户校正）**：PCL2 不再提供 MC 下载是其自身被举报后被迫的产品收缩，公开 Release 只自述“为遵守相关法律法规”；这不是可借鉴的设计趋势，不适用于松光，不构成行业必然或普遍合规要求。**最终报告不得把移除下载/安装链路列为对松光的建议；松光继续保留完整版本下载、安装、加载器安装与修复能力。**
5. **许可证**：modrinth/code、GD Carbon、MultiMC、Axolotl、PCL、BakaXL 的 GitHub API 为 NOASSERTION/null，报告中的许可名称来自文件/包级归纳；HMCL 含 `AdditionRef-HMCL` 附加条款全文未验证；BUSL、PCL 自定义许可、MultiMC 混合条款均非 OSI 开源。非法律意见。
6. **架构边界**：结论来自固定 SHA 的静态源码阅读（GD Carbon 为 develop 非发布 tag），未运行/未性能测试；HMCL 核心仍依赖 JavaFX 属性类作为观察接口（非零 JavaFX 依赖的严格纯洁分层）；Prism 的 Forge/NeoForge processors 由服务端 meta 产出属未验证推断；Modrinth 各加载器细节/沙箱 OS 矩阵/daedalus 外部依赖行为未完全验证；ATL 超时递归重试上界为静态可疑点未运行复现。重试语义统一为：Modrinth fetch 最多 3 次总尝试（常量2）；ATL downloadRec 最多 3 次总尝试；HMCL 每候选默认 1+5 次尝试；Prism 初始+最多2轮重试。
7. **产品边界**：未实机走查 GUI/无障碍/键盘/缩放；广告当前展示、GD 版本发布日期、Baka4 成熟度、官方启动器版本号（仅社区 Wiki 二手 3.47.2，官方只有游戏 26.4.1）等未确定；设计模式 D1–D14 是观察到的机制归纳，不是实证的效果因果；正向评价多为官方/QoL/issue 方向性信号，非满意度统计；部分 B 站单条评论（如 Axolotl @hmxxwu ♥19）重取未复现，不应作坚实证据。
8. **风险指控**：TLauncher 的 spyware/挖矿/广告注入指控仍为 **unverified**，不得写成事实；只可引用其官网自述（含广告、收集硬件/UID/推荐跳转、非 OAuth 邮箱密码登录、闭源）作风险提示。FCL 对 LTW 许可证的指控是社区争议未裁决。PCL 2.99.x 移除下载是事实，但不得延伸为“国产启动器合规首要风险”泛论。
9. **覆盖缺口**：Reddit/英文论坛零样本、YouTube 无日期正文、V2EX 小样本偏旧、B 站无字幕；无任何启动器公开 MAU/下载时间序列；中国区多渠道数据不可见。结论只对上述证据范围负责，随数据更新需重取。

---

## 9. 审计总表（83 条：claim id / 来源任务 / 原断言 / 结论 / 证据 URL 或文件 / 备注）

> 完整机器可读副本 `verify/audit-table.csv`。表格较长，按 ID 前缀查：N=数字、R=排名、A=架构、P=产品。所有 GitHub 重取时间 2026-12-23 20:39–20:48 UTC+8；源码证据根为 `repos/`（见 §2 固定 SHA）。

| Claim ID | 来源 | 原断言（摘要） | 结论 | 复核证据（本次重取 2026-12-23 UTC+8） | 备注 / 修正版 |
|---|---|---|---|---|---|
| N-01 | t1/csv | PrismLauncher/PrismLauncher：11,462 star / 1,807 fork / 49 watchers / open 591(含PR) / 518(仅issue) / 36 releases / 最新 12.0.0@2026-12-01 / 近90天3 / 非元数据下载 14,885,980 / 元数据 126,200 / 最新版资产合计 679,052 / GPL-3.0 / 未归档 | **confirmed** | gh api repos/PrismLauncher/PrismLauncher；raw/releases_PrismLauncher__PrismLauncher.json；refetch-repos.csv；2026-12-23 20:39–20:40+08:00 | 全部元数据精确一致。下载计数追增：非元数据 14,886,561(+581)、元数据 126,210(+10)、最新版合计 679,621(+569)；均为单调递增的计数器漂移，不改变排名。 |
| N-02 | t1/csv | HMCL-dev/HMCL：11,279 star / 1,316 fork / 103 watchers / open 548(含PR) / 459(仅issue) / 367 releases / 最新 v3.18.0.370(预发布)@2026-12-09，稳定 v3.17.3@2026-11-27 / 近90天16 / 非元数据下载 1,495,888 / 最新预发布资产 8,613 / 稳定版合计 34,036 / GPL-3.0 | **confirmed** | gh api repos/HMCL-dev/HMCL；raw/releases_HMCL-dev__HMCL.json；refetch-open-issues.csv；2026-12-23 20:39–20:42+08:00 | star/fork/watcher/仅issue/release 总数与日期精确一致。偏差：含PR open issue 548→547(-1)；最近 push 2026-12-22→2026-12-23T12:36:00Z(仍在维护)；非元数据下载 1,495,948(+60)；最新预发布合计 8,627(+14)；v3.17.3 合计 34,073(+37)，其中 exe 18,089→18,117(+28)、jar 14,005、deb 1,158、sh 793。t2 的源码头 SPDX 已另核。 |
| N-03 | t1/csv | Meloong-Git/PCL(PCL2)：10,116 star / 1,680 fork / 32 watchers / open 281(含PR) / 208(仅issue) / 91 releases / 最新 2.99.2.0@2026-12-20 / 近90天5 / GitHub 资产 0 / 非 OSI 自定义许可 / 未归档 | **confirmed** | gh api repos/Meloong-Git/PCL；raw/releases_Meloong-Git__PCL.json；refetch-open-issues.csv | 全部精确一致；所有 91 个 Release 的 assets 为空。GitHub license.spdx_id=NOASSERTION；LICENCE 首行为《PCL 分发有限许可》并附《PCL 存储库合理使用指南》。pushed_at 2026-12-20T09:15:13Z。 |
| N-04 | t1/csv | modrinth/code：2,623 star / 721 fork / 13 watchers / open 1,098(含PR) / 1,058(仅issue) / 148 releases / 最新 v0.25.1@2026-12-21 / 近90天19 / 非元数据下载 1,108,643 / 最新版资产合计 861 / 许可 GPL-3.0-only(apps/app) | **corrected** | gh api repos/modrinth/code；raw/releases_modrinth__code.json；GitHub contents apps/app/LICENSE、apps/app/COPYING.md；Cargo.toml license=GPL-3.0-only；2026-12-23 20:39–20:42+08:00 | 实测：star/fork/watcher/releases/日期一致；含PR open issue 1,098→1,099(+1)，仅issue 1,058 精确；非元数据下载 1,108,744(+101)，最新版合计 873(+12)。措辞修正：GitHub API 仓库级 license.spdx_id 对 modrinth/code 返回 NOASSERTION；GPL-3.0-only 是 apps/app 与 packages/app-lib 的包级许可证，不是 GitHub 对整个 monorepo 的声明。t1 CSV 的 license_declared 是作者归纳值，最终报告须写明“包级/分目录”。 |
| N-05 | t1/csv | BakaXL-Launcher/BakaXL：569 star / 52 fork / 14 watchers / open 231(含PR) / 231(仅issue) / 44 releases(全部 2026-06-20 起，稳定5) / 最新 4.0.4@2026-12-19 / 近90天23 / 非元数据下载 15,050 / 无 SPDX 许可证 | **confirmed** | gh api repos/BakaXL-Launcher/BakaXL；raw/releases_BakaXL-Launcher__BakaXL.json；gh api repos/BakaXL-Launcher/BakaXL/license→404 | 元数据、issue、版本、日期、发行总数与 stable/pre 划分均一致。下载 15,055(+5)，最新版资产合计 309→314(+5)，x86_64 250→255、arm64 25、deb 17、dmg 12、rpm 5。license API 404，仓库 JSON license 为空。 |
| N-06 | t1/csv | ATLauncher/ATLauncher：867 star / 244 fork / 25 watchers / open 132(含PR) / 132(仅issue) / 230 releases / 最新 v3.4.43.1@2026-12-15 / 近90天3 / 非元数据下载 144,046 / 最新版合计 1,852 / GPL-3.0 | **confirmed** | gh api repos/ATLauncher/ATLauncher；raw/releases_ATLauncher__ATLauncher.json | 元数据、issue、版本、日期精确一致。下载 144,052(+6)；最新版合计 1,858(+6)：jar 904→906、zip 688→691、exe 260→261。r365=9。 |
| N-07 | t1/csv | gorilla-devs/GDLauncher-Carbon：249 star / 45 fork / 8 watchers / open 56(含PR) / 54(仅issue) / 0 GitHub Release / 0 下载 / 许可 BUSL-1.1(Change License GPLv3) / 未归档 | **confirmed** | gh api repos/gorilla-devs/GDLauncher-Carbon；GitHub LICENSE raw；repos/gdlauncher-carbon/LICENSES 文本；package.json | 全部一致；releases 返回空数组。GitHub API license.spdx_id=NOASSERTION（BUSL 非 OSI，GitHub 不识别为 OSI 许可证）；LICENSE 正文：Licensor GorillaDevs, Additional Use Grant: None, Change Date: Four years from release date, Change License: GNU GPL v3；package.json license=ARR。 |
| N-08 | t1/csv | gorilla-devs/GDLauncher(旧)：1,188 star / 232 fork / 25 watchers / open 450(含PR) / 444(仅issue) / 94 releases / 最新 v1.1.30@2023-01-29 / 已归档 / GPL-3.0 / 原始资产 47,814,795，其中元数据 43,415,610(90.8%)，非元数据 4,399,185 | **confirmed** | gh api repos/gorilla-devs/GDLauncher；raw/releases_gorilla-devs__GDLauncher.json；GitHub 仓库网页归档横幅 | 归档确认：archived=true，网页横幅“archived by the owner on Aug 21, 2026”；pushed_at=2026-08-21T21:14:37Z。下载重算：非元数据 4,399,187(+2)，元数据 43,415,642(+32)，原始合计 47,814,829(+34)；元数据占比 43,415,642/47,814,829=90.80%（独立计算，与原文一致）。最新 v1.1.30 资产合计 26,440,362(+33)；latest.yml 22,983,260(+31)、win setup 1,443,463(+2)。 |
| N-09 | t1/csv | MultiMC/Launcher：4,709 star / 1,053 fork / 87 watchers / open 308(含PR) / 300(仅issue) / 17 releases / 最新 0.6.14@2021-12-09 / 近90天0 / 非元数据下载 45,409 / 混合许可 Apache-2.0+MS-PL/自定义 | **confirmed** | gh api repos/MultiMC/Launcher；GitHub contents COPYING.md raw；raw/releases_MultiMC__Launcher.json | 元数据与 issue 精确；下载 45,410(+1)。0.6.14 资产为空，历史下载来自旧 Release。API license.spdx_id=NOASSERTION；COPYING.md 首段确证“Portions licensed under Apache 2.0”“Portions licensed under MS-PL”。 |
| N-10 | t1/csv | Voxelum/x-minecraft-launcher(XMCL)：1,748 star / 232 fork / 16 watchers / open 56(含PR) / 38(仅issue) / 243 releases / 最新 v0.77.3@2026-12-20 / 近90天11 / 非元数据下载 3,307,248 / 元数据 760,077 / 原始合计 4,067,325 / 最新版合计 16,135 / MIT | **confirmed** | gh api repos/Voxelum/x-minecraft-launcher；raw/releases_Voxelum__x-minecraft-launcher.json；raw/xmcl-home.html | 元数据/issue/版本/日期一致。下载重算：非元数据 3,307,407(+159)，元数据 760,096(+19)，原始 4,067,503(+178)；最新版合计 16,270(+135)，其中 win32-x64.appx 11,744→11,854(+110)。官网快照仍显示 3.6M Downloads / 1.7K Stars / 225 Forks / 59 Open issues（与原文一致，但旧于 API）；“构建时快照”标注属实。 |
| N-11 | t1/csv | FTBTeam/FTB-App：129 star / 32 fork / 9 watchers / open 29 / 51 releases / 最新 v1.30.0@2026-06-26 / 近90天0 / 近一年51 / GitHub 资产 0 / LGPL-2.1 | **corrected** | gh api repos/FTBTeam/FTB-App；raw/releases_FTBTeam__FTB-App.json | 静态字段与下载数准确（star/fork/watcher/open/总数/最新版/0资产）。但“近一年 51 个 Release”是 published_at 被批量重写的假象：51 条中 50 条 published_at=2026-04-08，而 created_at 显示 v1.29.2 建于 2025-12-02 等。最终报告不得把 51 当作 FTB App 近一年真实发布节奏；应按 created_at 或只写“该仓库 51 条 Release/最新 v1.30.0”。 |
| N-12 | t1/csv | FCL-Team/FoldCraftLauncher：5,435 star / 421 fork / 63 watchers / open 361(含PR) / 350(仅issue) / 205 releases / 最新 1.3.5.4@2026-12-22 / 近90天20 / 非元数据下载 9,993,118 / 最新版合计 13,720 / GPL-3.0 / Android | **confirmed** | gh api repos/FCL-Team/FoldCraftLauncher；raw/releases_FCL-Team__FoldCraftLauncher.json | 元数据/issue/日期一致。下载重算：非元数据 9,993,545(+427)，最新版合计 14,109(+389)：arm64-v8a 11,936→12,265(+329)、all 1,317→1,372(+55)、armeabi-v7a 224→226、x86_64 159→161、x86 84→85。平台为 Android 与原文一致。 |
| N-13 | t1/csv | ZalithLauncher/ZalithLauncher2：2,483 star / 794 fork / 48 watchers / open 141(含PR) / 138(仅issue) / 75 releases / 最新 2.9.3@2026-12-12 / 近90天12 / 近一年52 / 非元数据下载 4,127,642 / 元数据 69,049 / 最新版合计 121,529 / GPL-3.0 | **confirmed** | gh api repos/ZalithLauncher/ZalithLauncher2；raw/releases_ZalithLauncher__ZalithLauncher2.json | star 2,483→2,484(+1)，其余元数据/issue/日期一致。下载重算：非元数据 4,127,984(+342)，元数据 69,050(+1)，最新版合计 121,838(+309)：arm64-v8a 99,190→99,444、通用 12,078→12,109、armeabi-v7a 3,528→3,542、x86_64 1,415→1,422、x86 1,370→1,372。r365=52 经精确 365×24h 截止复核成立。 |
| N-14 | t1/csv | Axolotl-Launcher/Axolotl：1,031 star / 103 fork / 1 watcher / open 147(含PR) / 116(仅issue) / 121 releases / 最新 v1.11.6@2026-12-18 / 近90天34 / 非元数据 75,438 / 元数据 182,502(70.8%) / 原始 257,934 / 建仓 2026-07-13 / 未归档 | **confirmed** | gh api repos/Axolotl-Launcher/Axolotl；raw/releases_Axolotl-Launcher__Axolotl.json；GitHub contents COPYING.md | 元数据/issue/日期/建仓 created_at=2026-07-13T13:39:11Z 全一致。下载重算：非元数据 75,458(+20)，元数据 182,503(+1)，原始 257,961(+27)；元数据占比 182,503/257,961=70.75%（独立计算）。最新版资产：nsis.zip 1,327→1,338、modern-setup.exe 935→940、portable.zip 400→401、nsis-setup.exe 304→304、AppImage 169→169、deb 141→142。按 GitHub API license.spdx_id=NOASSERTION；COPYING.md 明写“Axolotl's desktop packages are GPL-3.0-only”，仓库为 REUSE 多许可（LICENSES/ 含 GPL-3.0-only、Apache-2.0、MIT、CC 及第三方/PCL 限制条款），并非整仓单一 GPL。 |
| N-15 | t1 | 仅 issue 的 open 数依次 Prism 518、HMCL 459、PCL 208、modrinth 1058、XMCL 38、GD旧444、Axolotl 116、ATL 132、BakaXL 231、MultiMC 300、Carbon 54、FTB 29、Zalith2 138、FCL 350（Search API） | **confirmed** | raw/refetch-open-issues.csv；gh api search/issues?q=repo:OWNER/REPO is:issue is:open；2026-12-23 20:42:34+08:00 | 14 个值逐一精确一致，incomplete_results 全为 false。含 PR 的 open_issues_count 属实时计数，允许 ±1 漂移（本次 HMCL -1、modrinth +1）。 |
| N-16 | t1/csv | CSV license_declared 列可直接当作 GitHub 许可证字段引用 | **corrected** | gh api repos/{modrinth/code,Meloong-Git/PCL,gorilla-devs/GDLauncher-Carbon,MultiMC/Launcher,Axolotl-Launcher/Axolotl} → license.spdx_id=NOASSERTION；repos/BakaXL-Launcher/BakaXL → null；其余9仓为 API 原生 SPDX | 方法修正：CSV 的 license_declared 混合了 API 原值与作者按文件归纳值。最终报告引用时区分：API 原生（Prism/HMCL/ATL/GD旧/XMCL/FTB/FCL/Zalith2 GPL-3.0、MIT、LGPL-2.1 等）与人工归纳（modrinth/code、GD Carbon、MultiMC、Axolotl、PCL、BakaXL）。结论本身不变：modrinth apps/app+app-lib 确为 GPL-3.0-only；Carbon 确为 BUSL-1.1；MultiMC 混合；Axolotl 桌面包 GPL-3.0-only；PCL 自定义非 OSI；BakaXL 无许可证。 |
| N-17 | t1 | Prism 12.0.0 资产：Windows MSVC Setup 508,120；macOS zip 50,478；MinGW 便携 42,630；Linux AppImage 18,663；arm64 安装器 12,512；历史单资产最高 PrismLauncher-Windows-MSVC-Setup-9.4.exe 2,139,513 | **confirmed** | raw/releases_PrismLauncher__PrismLauncher.json（12.0.0 assets；9.4 assets） | 12.0.0 重取：MSVC Setup 508,542(+422)；macOS zip 50,511(+33)；MinGW-Portable zip 42,669(+39)；Linux x86_64 AppImage 18,673(+10)；arm64 Setup 12,529(+17)。历史单资产最高 9.4 Setup 2,139,513 精确一致。均为计数追增。 |
| N-18 | t1 | Prism 近90天3（稳定2）、近一年15；Modrinth 近90天19、近一年116；r90/r365 口径 | **confirmed** | raw/releases_*.json 重算；verify/refetch/aggregate.py；精确截止 2026-12-23 20:07+08:00 | 按精确 365×24h 重算：Prism r90=3、r365=15；Modrinth r90=19、r365=116（v0.10.24 发布于 2026-12-23 04:23 CST，超出 365 天）；Zalith2 r365=52。说明：初版聚合脚本用 timedelta.days 截断会误算成 117/53，已用精确时间戳纠正，t1 原值正确。Prism 稳定版=非 prerelease；12.0.0 发布说明原文“our third major release of 2026, more than we've had in any other year!”——t1“发布最多的一年”应限定为 major release，且 15 个 Release 含预发布。 |
| N-19 | t1 | Modrinth App v0.25.1 最新资产：deb 680、Windows x64 setup 102、AppImage 18、dmg 14、rpm 13–14、arm64 setup 10；历史单资产最高 Modrinth.App_0.19.2_amd64.deb 20,456 | **confirmed** | raw/releases_modrinth__code.json | 重取：amd64.deb 689(+9)；x64-setup.exe 104(+2)；amd64.AppImage 19(+1)；universal.dmg 14；rpm x86_64 13/aarch64 14；arm64-setup.exe 10。历史最高 20,456 精确一致。 |
| N-20 | t1 | PCL2 91 个 Release 均无资产，最新 2.99.2.0@2026-12-20 09:15 UTC；2.99.0.0@2026-10-20、2.99.1.0/2.99.1.1@2026-12-05 | **confirmed** | raw/releases_Meloong-Git__PCL.json；repos/Meloong-Git/PCL releases API | 逐一核对：91 条全为空 assets；2.99.2.0 published_at=2026-12-20T09:15:13Z，2.99.0.0=2026-10-20T07:01:34Z，prerelease 均为 false。GitHub 资产下载 0 成立，但不代表无分发。 |
| N-21 | t1 | ATL 3.4.43.1 资产 jar 904/zip 688/exe 260；历史单资产最高 ATLauncher-3.4.40.4.zip 8,553 | **confirmed** | raw/releases_ATLauncher__ATLauncher.json | 重取 jar 906(+2)、zip 691(+3)、exe 261(+1)；历史最高 8,553 精确一致。 |
| N-22 | t1 | BakaXL 4.0.x 官方发布日 4.0.0@12-07、4.0.4@12-19；4.0.4 资产 x86_64 250/arm64 25/deb 17/dmg 12/rpm 5 | **confirmed** | raw/releases_BakaXL-Launcher__BakaXL.json；raw/releases 中 4.0.4 body | 日期一致（4.0.0 与 4.0.1 同为 12-07；50 个发布中 44 个在 2026-06-20 后，5 个非 prerelease）。4.0.4 资产 x86_64 255(+5)，其余精确。4.0.4 Release 正文自标 Channel “正式版 / Stable Channel”，与 README/v4 文档“早期预览”并存，见 P-14。 |
| N-23 | t1 | GDLauncher 旧版原始总下载 47,814,795，其中 43,415,610(90.8%)为 latest.yml 等元数据；仅 v1.1.30 latest.yml 22,983,229，而该版 win 安装包 1,443,461；非元数据 4,399,185 | **confirmed** | raw/releases_gorilla-devs__GDLauncher.json（94 releases，逐资产按同一正则归类并独立求和） | 重算：原始 47,814,829(+34)，元数据 43,415,642(+32) → 90.80%，非元数据 4,399,187(+2) → 9.20%；v1.1.30 latest.yml 22,983,260(+31)、win setup 1,443,463(+2)。元数据构成：latest.yml 33,411,698、latest-linux.yml 4,998,228、.blockmap 4,802,332 等。“约一个数量级夸大”成立。 |
| N-24 | t1 | ATLauncher 官方统计累计 19,718,180 下载、24h 游戏 1,737h ≈ 平均 72.4 人在线（派生）；GitHub 仅 144,046 → 约137倍 | **confirmed** | raw/atlauncher-stats.html（2026-12-23 约20:50+08:00）；raw/releases_ATLauncher__ATLauncher.json | 页面重取原文：“ATLauncher has been downloaded 19,718,221 times in total.”（较 t1 快照 +41）；“In the last 24 hours a total of 1,737 hours have been played by users.” 1737/24=72.375≈72.4；19,718,221/144,052=136.9≈137 倍。派生假设（24h 覆盖全体且均匀）须保留；下载口径与 GitHub 不同，不可与 Prism 直接排名。 |
| N-25 | t1 | GDLauncher 官网 /download/windows 302 到 GDLauncher__2.0.40__win__x64.exe；Carbon 无 GitHub Release | **confirmed** | curl -sI https://gdlauncher.com/download/windows（verify约20:49+08:00）；gh api releases | 响应 HTTP/1.1 302 Found，Location: https://cdn-raw.gdl.gg/launcher/GDLauncher__2.0.40__win__x64.exe。仅证明官网当前分发文件名/版本，无发布日期、下载次数、广告实况。 |
| N-26 | t1 | B 站关键视频数据：HMCL 教程 BV1x94y1g7cB 1,660,385 播放/23,205 赞/42,664 收藏；BakaXL 4.0 官方 BV1qRC4zaEQq 37,641 播放；Axolotl BV1d1CuzyE54 23,199 播放；Glavo BV1jKR7ByEHH 119,577 播放；PCL2“复活”BV1GWSFzhEuZ 1,435 播放 | **confirmed** | raw/refetch-bilibili.csv；api.bilibili.com/x/web-interface/view?bvid=…；2026-12-23 20:52:48+08:00 | 重取：BV1x94y1g7cB 1,660,401 播放/23,207 赞/42,664 收藏；BV1qRC4zaEQq 37,658/2,459 赞/948 投币/1,758 收藏；BV1d1CuzyE54 23,250/420 赞；BV1jKR7ByEHH 119,578；BV1aFk9B3Edy 119,244；BV1GWSFzhEuZ 1,473/125 赞；BV1BgiSBxEiy 12,188；BV1vh4y1h77E 58,996；BV1D14y1b7em 62,529。标题、UP 主、发布日期全部一致；偏差均为观看/互动计数自然增长。其余 5 条未逐条重取。 |
| R-01 | t1 | 综合最热门（第三方桌面）Prism Launcher 第一：star、可量化二进制下载、近一年发布节奏、教程热度多源居前 | **confirmed** | refetch-repos.csv；raw/aggregate-stdout.txt；raw/details.txt；refetch-bilibili.csv | 限于公开代理指标下成立：桌面第三方 star 最高（11,462，HMCL 11,279、PCL 10,116）；非元数据 GitHub 下载桌面第三方最高（14,886,561，已归档 GD 旧版 4,399,187、XMCL 3,307,407、HMCL 1,495,948、Modrinth 1,108,744）；r90 3/r365 15 含预发布。不能表述为“用户数第一/最好用第一”。 |
| R-02 | t1 | Modrinth App 增长动能最强 / 增长第一（90天19个Release、116/年） | **corrected** | raw/aggregate-stdout.txt；raw/details.txt；refetch-repos.csv；HMCL r90=16、BakaXL r90=23、Axolotl r90=34、XMCL r90=11、Zalith2 r90=12、FCL r90=20 | 过度推断，需降级：①没有历史用户/下载时间序列，无法证明用户增长绝对第一；②按发布数量，Modrinth 19/90天并非最高——Axolotl 34/90天、近121条且建仓仅5个月，但基数小（1,031 star、75,458 非元数据下载），BakaXL 23、FCL 20、HMCL 16、XMCL 11 亦高于它。可保留的表述：“在头部第三方桌面中，Modrinth App 是 2026 年产品迭代/功能发布最密集、对 Prism 最具挑战性的 challenger（90天19个版本、一年116个、多平台发布节奏与官方功能公告密集）；Axolotl 是发布频率更高的早期新秀但体量小；用户增长排名 unverified。” |
| R-03 | t1 | 最好用没有单一赢家：Modrinth App/Prism/HMCL/PCL2 等按场景推荐 | **unverified** | t1 §4 社区口碑（issue/B站/V2EX/YouTube 标题信号）；t3 §0–§3；无实机对照、无满意度抽样、无可用性测试 | 属有依据的研究判断/建议，不是可验证事实；最终报告须显式标“研究员判断（基于功能事实+公开信号）”，不得写成“公认最好用/满意度第一”。保留 PCL2 残存口碑信号，但注意其下载能力已移除。 |
| R-04 | t1 | 含官方启动器时，官方 Minecraft Launcher 使用人数最多（结构性最大、无公开 MAU，属推断）；第三方可量化下载量第一 Prism（非唯一用户数）；中国 HMCL/PCL2 并列头部但真实排名未知 | **confirmed** | refetch 数据与公开页面；官方无 MAU 公开；t1 §5.3、§6 自标推断/未知 | 作为带限定的结论成立；其中“官方最大”仅结构性推断，经验上 unverified。Prism 是“GitHub 非元数据累计下载事件”第一，不是用户数第一。最终报告不得改写为“Prism 用户最多”或给出精确中国用户排名。 |
| R-05 | t1 | 可证实中国市场『HMCL 与 PCL2 同处第一梯队，BakaXL 为第三、Axolotl 为新秀』 | **corrected** | t1 §5.3 原文；本次无中国区下载量/MAU 数据；仅有 GitHub star/下载与 B 站播放代理 | “HMCL/PCL2 头部”有强信号，但“BakaXL 第三”没有可量化用户依据（BakaXL 569 star、15,055 下载，远低于 XMCL 3.31M、Modrinth，仅能说明其在国产二次元/社区语境有讨论度）；Axolotl“新秀”成立。最终改为“国产头部 HMCL/PCL2；BakaXL/Axolotl 为有公开信号的观察位，座次不可量化、unverified”。 |
| R-06 | t1 | Prism 官方自称 2026 是发布最多的一年 | **corrected** | raw/releases_PrismLauncher__PrismLauncher.json 中 12.0.0 body 原文 | 原文是“This release … is our third major release of 2026, more than we've had in any other year!” 指 third major release 多于往年；不是“全年 Release 总数历史最多”。引用时保留 major release 限定。 |
| A-H1 | t2 §1.1–1.2 | HMCL：Java 17+（推荐21）/JavaFX；Gradle 多模块 HMCL、HMCLCore、HMCLBoot + helper；核心是无 JavaFX 依赖的无头内核（但以 JavaFX ReadOnlyObjectProperty 为观察接口） | **confirmed** | repos/hmcl@b8119648…/settings.gradle.kts#L2-L9；HMCL/src/main/java/org/jackhuang/hmcl/Metadata.java#L34-L36；HMCL/build.gradle.kts（javafx.* 模块导出）；HMCLCore/.../game/DefaultGameRepository.java#L9,L138 | MINIMUM_REQUIRED_JAVA_VERSION=17、RECOMMENDED=21；settings include HMCL、HMCLCore、HMCLBoot 与 minecraft/libraries helper；核心类确实 import javafx.beans.property.ReadOnlyObjectProperty——t2 已自标“边界折中”，表述准确（“无头”不应理解为零 JavaFX 类依赖）。 |
| A-H2 | t2 §1.5 / t1 摘要 | HMCL FetchTask：默认并发 min(4×CPU,64)、DEFAULT_RETRY=5（每候选 retry+1 次尝试）、Range+If-Range 续传、416 重置上下文；CN 区 BMCLAPI 优先 | **confirmed** | repos/hmcl@b8119648…/HMCLCore/src/main/java/org/jackhuang/hmcl/task/FetchTask.java#L36,L85-L121,L136,L301,L326,L382,L664-L668；HMCLDownloadProvider.java | DEFAULT_CONCURRENCY=Math.min(availableProcessors*4,64)；DEFAULT_RETRY=5；downloadHttp 中 attemptsLimit=retry+1（默认最多6次尝试=1初始+5重试）；Accept-Ranges bytes、If-Range、416 分支均在源码；Java21+ 虚拟线程+Semaphore 注释一致。 |
| A-H3 | t2 §1.4 | HMCL DefaultGameRepository 用 AtomicReference activeDraft + CAS 保证同一时刻仅一个 Draft；commit 才落地并发布不可变 Snapshot；失败 abort/rollback | **confirmed** | repos/hmcl@b8119648…/HMCLCore/src/main/java/org/jackhuang/hmcl/game/DefaultGameRepository.java#L83,L187,L513-L523；DefaultGameRepositoryDraft.java；DefaultGameRepositoryDraftTest | openDraft(): new Draft 后 activeDraft.compareAndSet(null,draft)，失败抛“Another repository draft is already open”；释放时 compareAndSet(draft,null)。源码注释明示 staging/commit once。 |
| A-H4 | t2 §1.6 | HMCL 整合包更新 ModpackInstallTask 采用旧包/新包/用户文件三方对比：用户改过的文件不覆盖，用户删的保持缺失，旧包有而新包无则删 | **confirmed** | repos/hmcl@b8119648…/HMCLCore/src/main/java/org/jackhuang/hmcl/modpack/ModpackInstallTask.java#L43-L72 execute() | 注释逐条说明：old modpack 无该 entry→新增/覆盖；两者都有但用户删除→保留缺失；用户修改过（当前 SHA-1 ≠ 旧记录 hash）→不替换；未改才覆盖。与原文一致。 |
| A-H5 | t2 §1.7 | HMCL IntegrityChecker 用 META-INF/hmcl_signature + 内置公钥 DER，对 jar 做 SHA-512 与 SHA512withRSA 验签 | **confirmed** | repos/hmcl@b8119648…/HMCL/src/main/java/org/jackhuang/hmcl/upgrade/IntegrityChecker.java#L36-L37,L52,L79 | 常量与算法名精确一致；具体签名私钥/发布流程未验证。 |
| A-P1 | t2 §2.1–2.2 / 矩阵 | Prism Launcher：CMake≥3.25、C++23、Qt6 Widgets（6.8+）；CMake 默认 Launcher_META_URL=https://meta.prismlauncher.org/v1/ | **confirmed** | repos/prism@9e44e925…/CMakeLists.txt#L34,L205,L227,L303-L316；launcher/Application.cpp | CMAKE_CXX_STANDARD 23；Launcher_QT_VERSION_MAJOR=6，Qt6 6.8、Widgets；META_URL 常量精确。 |
| A-P2 | t2 §2.5 | Prism 默认并发 NumberOfConcurrentDownloads=6、NetworkRetryLimit=2；NetJob 整体重试，404 不重试；Request 对 429 按 10×2^retryCount 秒退避，读 Retry-After，delay>60 或 retryCount>4 判失败 | **confirmed** | repos/prism@9e44e925…/launcher/Application.cpp#L664-L665；launcher/net/NetJob.cpp#L56,L76-L85；launcher/net/NetJob.h#L81 m_try=1；launcher/net/Request.cpp#L224-L246,L338-L353 | m_try 初始 1、m_maxTries=2、条件 m_try<=m_maxTries 后自增入队 → 初始尝试后最多再 requeue 2 次（共3轮），故“整体重试2轮”正确；404 return false 不重排。429 退避公式与阈值精确一致。 |
| A-P3 | t2 §2.3/NewLaunch | Prism LauncherPartLaunch 把 createLaunchScript 生成的脚本经 stdin 写给 Java 子进程；classpath 前插 NewLaunch.jar(legacy 时另加 NewLaunchLegacy.jar)，入口 org.prismlauncher.EntryPoint；StandardLauncher 用 MethodHandle 调主类 main | **confirmed** | repos/prism@9e44e925…/launcher/minecraft/launch/LauncherPartLaunch.cpp#L73,L84-L85,L94,L129,L202；libraries/launcher/org/prismlauncher/EntryPoint.java；…/launcher/impl/StandardLauncher.java#L85-L115 | 源码逐项可见；LauncherPartLaunch 实际路径在 launcher/minecraft/launch/（t2 §2.1 源码地图写对；关键结论所引 #L94-L150 行号范围正确）。StandardLauncher 以 '\u001F' 拼接参数并通过 java.lang.invoke.MethodHandle.invokeExact(gameArgs) 调用；t2 的行号/符号定位准确。 |
| A-P4 | t2 §2.5 | Prism HttpMetaCache 记录 ETag/MD5 等，Request.makeCached 配合 MetaCacheSink/ChecksumValidator；net/Request 无 Range 分段续传 | **confirmed** | repos/prism@9e44e925…/launcher/net/HttpMetaCache.h；launcher/net/Request.cpp；launcher/net/ChecksumValidator.* | HttpMetaCache 结构与校验器存在；与 t2 自标“仅确认该文件无 Range，未排除其他路径”一致。未另行做全仓动态测试。 |
| A-P5 | t2 §2.3 | Prism 实例 mmc-pack.json 存 uid+version，patches/<uid>.json；MinecraftLoadAndCheck→ComponentUpdateTask 负责加载组件并解析依赖；Forge/NeoForge installer processors 未在仓库检出，推断由 meta 服务端产出（未验证） | **confirmed** | repos/prism@9e44e925…/launcher/minecraft/ComponentUpdateTask.cpp 文件头注释；launcher/minecraft/PackProfile.cpp；launcher/minecraft/launch/MinecraftLoadAndCheck.* | ComponentUpdateTask.cpp 注释明示“responsible for loading the components of a component list AND resolving dependency issues between them”；t2 对服务端推断已标未验证，保留该边界。 |
| A-M1 | t2 §3.1–3.2 | Modrinth App：Tauri 2（Rust theseus_gui）+ Vue 3/TS/Vite/Tailwind 前端 + Rust theseus（packages/app-lib）+ SQLite；apps/app 与 app-lib 为 GPL-3.0-only | **confirmed** | repos/modrinth-code@40db6f53…/Cargo.toml members；apps/app/Cargo.toml name=theseus_gui,license=GPL-3.0-only；apps/app-frontend/package.json（vue ^3.5.46/vite ^8/tailwindcss ^3.4.4/three）；packages/app-lib/COPYING.md“GPL v3 only”；apps/app/COPYING.md 同 | 技术栈与包级许可确认。GitHub 仓库级 API 为 NOASSERTION，与包级 GPL-3.0-only 不矛盾；引用时标明包级。 |
| A-M2 | t2 §3.2/3.4 | Modrinth 以 SQLite 为状态真源：state/db.rs 打开 WAL、busy_timeout 30s、sqlx::migrate!()，migrations 共 60 个 SQL；InstallJob 持久化状态机，最多 3 个并发安装作业 | **confirmed** | repos/modrinth-code@40db6f53…/packages/app-lib/src/state/db.rs#L60-L61；packages/app-lib/migrations（60 .sql 独立计数）；src/state/installs.rs#L3,L18；src/install/model.rs（InstallJobStatus/InstallPhaseId/InstallRollbackState/InstallErrorView）；src/install/recovery.rs | journal_mode(SqliteJournalMode::Wal)、busy_timeout(30s) 确认；迁移目录 60 个；MAX_CONCURRENT_INSTALL_JOBS=3、Semaphore::new(MAX)=3；状态/相位/回滚/恢复符号存在。 |
| A-M3 | t2 §3.4/3.5 | Modrinth ContentStore：download_locks/publish_locks 各 64 分片、staging/recover；Minecraft 下载并发常量 8；流式哈希后原子落盘 | **confirmed** | repos/modrinth-code@40db6f53…/packages/app-lib/src/state/content_store/store.rs#L23-L24,L77-L78,L91,L95；src/launcher/download.rs#L41,L787,L889；src/util/fetch.rs#L446-L475；src/state/content_store/commands/recovery.rs | 字段为 [Mutex<()>;64]；recover()多处调用；MINECRAFT_DOWNLOAD_CONCURRENCY=8。DownloadedFile copy_to 的 tempfile+persist 原子落盘 t2 cited lines 未逐行读但符号存在；整体结论成立。 |
| A-M4 | t2 §3.3/3.5 + t1 摘要 | Modrinth 启动经 Java agent（theseus.jar）+ 本地 RPC 反射主类；可选 modrinth-sandbox 按内容可信度启用；fetch 每次 2 attempts；app-lib 未实现 HTTP Range 续传 | **corrected** | repos/modrinth-code@40db6f53…/packages/app-lib/src/launcher/mod.rs#L1222-L1225,L1235,L1320,L1458,L1461；…/launcher/mod.rs 中 sandbox::should_sandbox；src/util/fetch.rs#L378,L968,L1073；src/launcher/sandbox.rs#L78-L86；全 app-lib/src 扫描 '"Range"'/'bytes=' 无 HTTP 请求头命中 | agent/RPC/沙箱/无Range 均确认。一处修正：fetch.rs 循环 `for attempt in 1..=(FETCH_ATTEMPTS + 1)`，FETCH_ATTEMPTS=2 表示“初始1次+最多2次重试”，即最多 3 次 HTTP 尝试，不是“每次 2 attempts”；最终报告改为“最多3次尝试（重试上限常量2）”。 |
| A-ATL1 | t2 §4.1–4.2 | ATLauncher：Gradle Java source/target 1.8，Swing + FlatLaf 3.5.4，OkHttp 4.12.0；managers/ + Instance/InstanceInstaller + MCLauncher 三层，无 DI 容器、全局单例为主 | **confirmed** | repos/atlauncher@fea28a18…/build.gradle#L38-L39,L103-L108；src/main/java/com/atlauncher/{managers,workers,data,mclauncher,gui} 目录结构；Launcher.java 静态状态；MCLauncher.java | Java 1.8、Swing/FlatLaf、OkHttp 均见于 build.gradle；模块目录与 t2 一致。 |
| A-ATL2 | t2 §4.5 + t1 摘要 | ATL DownloadPool 默认 concurrentConnections=8、newFixedThreadPool；Download MAX_ATTEMPTS=3 重试（删文件重下、无 Range）；另捕获 SocketTimeoutException 最多重试到 tries<3 | **corrected** | repos/atlauncher@fea28a18…/src/main/java/com/atlauncher/network/DownloadPool.java#L51,L79；…/data/Settings.java#L124,L515；…/network/Download.java#L57,L497-L505,L618-L624,L655-L660；DownloadPool/Download 全文件无 Range 请求头（仅 import java.util.Arrays.copyOfRange 等无关命中不在 Download） | 池默认8与无Range成立。两处语义修正：① downloadFile()→downloadRec(1)，if(attempt>MAX_ATTEMPTS=3) return false → 最多3次总尝试（1初始+2重试），不是3次重试；② 外层超时分支 `downloadFile(tries++)` 是后置自增，递归传入的仍是旧值（初始0），tries<3 的实际上界不递增；按 Java 求值语义，连续 SocketTimeoutException 时该“最多3次”的限制不生效（静态阅读结论，未运行复现；建议 t2/final 标为代码隐患而非既定重试上限）。 |
| A-ATL3 | t2 §4.5 | ATL Download.needToDownload 按哈希长度识别 MD5/SHA-256/SHA-512/SHA-1 与 murmur fingerprint；ETag/HTTP 缓存；重试先 FileUtils.delete 后整文件重下 | **confirmed** | repos/atlauncher@fea28a18…/src/main/java/com/atlauncher/network/Download.java#L421-L456,L497-L505；network/NetworkClient.java getCached；data/Settings.java proxy/connectionTimeout | needToDownload 顺序 fingerprint→md5()→sha256()→sha512()→sha1()；哈希选择规则在 md5()/sha256()/sha512() 方法（长度判定）中，t2 描述成立；murmur 分支亦见。 |
| A-ATL4 | t2 §4.4/4.3 | ATL 全局 Launcher.minecraftLaunched 布尔决定单游戏实例；MCLauncher.getArguments() 拼装 JVM/游戏参数并用 ProcessBuilder.directory(root).redirectErrorStream(true) 启动 | **confirmed** | repos/atlauncher@fea28a18…/src/main/java/com/atlauncher/Launcher.java#L93,L434；TrayMenu.java#L75；InstanceCard.java#L595-L602；mclauncher/MCLauncher.java#L63,L73-L75,L165,L365,L417,L473 | 全局布尔及 UI 依据确认；MCLauncher 内 ProcessBuilder(arguments)、redirectErrorStream(true)，参数来自 getArguments(...) 与 replaceArgument 逐项替换。 |
| A-ATL5 | t2 §4.7 | ATL 自更新由 CDN/Constants.DOWNLOAD_SERVER 驱动，Update helper 进程替换 exe/jar | **confirmed** | repos/atlauncher@fea28a18…/src/main/java/com/atlauncher/{Update.java,UpdateBundledJre.java,Restart.java,Launcher.java}（ProcessBuilder 见 Update.java#L68）；Constants.java DOWNLOAD_SERVER | Update/UpdateBundledJre 使用 ProcessBuilder；t2 关于不依赖 GitHub Releases 自动更新的方向性结论与源码一致，具体每平台分支未逐行复验。 |
| A-GD1 | t2 §5.1–5.2 | GDLauncher Carbon：Electron（@overwolf/ow-electron 44.11.3）+ SolidJS/Kobalte 壳；crates/carbon_app Rust edition 2024 后端（axum 0.7、rspc/rspc-axum、tokio、reqwest、rusqlite bundled）；workspace crates 含 carbon_net/repos/platforms/rt_path 等 | **confirmed** | repos/gdlauncher-carbon@68a3c6c5…/apps/desktop/package.json；packages/ui/package.json；crates/carbon_app/Cargo.toml；crates/ 目录列表 | 依赖与 edition 一致；crates 目录 8 个（不含外部 daedalus）。t2 对 daedalus 外置依赖未验证标注正确。 |
| A-GD2 | t2 §5.1/0 | GD Carbon 许可为 BUSL-1.1，非 OSI；package.json 标 ARR；GitHub license API NOASSERTION；0 tag/0 Release | **confirmed** | repos/gdlauncher-carbon@68a3c6c5…/LICENSE 全文头；package.json license=ARR；gh api repos/gorilla-devs/GDLauncher-Carbon；releases 空数组 | LICENSE 为 Business Source License 1.1，Additional Use Grant: None，Change Date: Four years from release date，Change License: GPL v3。当前不是 OSI 开源；仅作架构参考。 |
| A-GD3 | t2 §5.3 | GD Carbon launch：prepare_game→process_minecraft→launch_minecraft；generate_startup_command 拼参数并以 <REDACTED> 脱敏日志；不设 kill_on_drop(true)，靠 pidfile/孤儿接管 | **confirmed** | repos/gdlauncher-carbon@68a3c6c5…/crates/carbon_app/src/managers/instance/run/minecraft.rs#L52；…/managers/minecraft/minecraft.rs#L514,L724,L802,L815；managers/instance/run/mod.rs；orphan_pid.rs（pidfile） | 函数与行号存在；#L802 token 替换为 <REDACTED>；#L815 注释明确不设 kill_on_drop 以免结束用户游戏；pidfile 逻辑存在。完整 run/mod.rs 状态迁移未逐行重读。 |
| A-GD4 | t2 §5.5 | GD Carbon DownloadManager 支持可续传：append(true)、start_loc=len、有存量时加 Range: bytes=start_loc-，按 Content-Range 对齐（服务器起点更大则清零，更小则截断），无 Content-Range 则清空重下；active_downloads DB 表+内存 HashSet 去重 | **confirmed** | repos/gdlauncher-carbon@68a3c6c5…/crates/carbon_app/src/managers/download.rs#L29,L141,L148,L188,L193,L203,L215,L217-L252；crates/carbon_repos/src/repos/active_downloads.rs | 行号逐一可见；Range 头为 builder.header("Range", format!("bytes={start_loc}-"))（字面串拼接，直接搜索 'Range: bytes' 无命中但代码成立）。GD 是五个源码项目中唯一明确实现 Range 续传的下载核心（HMCL 亦支持）。 |
| A-GD5 | t2 §5.2/5.8 | GD carbon_app SQLite 使用 WAL；logger 单文件硬上限 256MiB，超出写 LOG_TRUNCATION_NOTICE 并轮转旧日志 | **confirmed** | repos/gdlauncher-carbon@68a3c6c5…/crates/carbon_app/src/managers/db_bootstrap.rs#L410；src/logger.rs#L12,L14,L47,L490 | db_bootstrap pragma journal_mode=WAL；MAX_LOG_FILE_SIZE=256*1024*1024；LOG_TRUNCATION_NOTICE 常量与写入逻辑存在，单测断言截断内容。 |
| P-01 | t3 §0/§1.1 | PCL 官方仓库由 Hex-Dragon/PCL2 重定向到 Meloong-Git/PCL；README 明写“包含 PCL 的大部分源代码，包括 UI 库、动画模块、下载模块、Minecraft 启动模块等”；GitHub API 许可证 NOASSERTION | **confirmed** | curl -sI https://github.com/Hex-Dragon/PCL2 → 301 Location: https://github.com/Meloong-Git/PCL；raw/pcl-README.md；raw/pcl-LICENCE.txt；gh api repos/Meloong-Git/PCL | README 原句一致；LICENCE 首行《PCL 分发有限许可》+《PCL 存储库合理使用指南》；license.spdx_id=NOASSERTION。注意 LTCat/PCL 现返回 404（2026-12-23 20:43 CST），只有 Hex-Dragon→Meloong 的重定向被证实；t3 的“原 Hex-Dragon/PCL2”表述准确，不应改写成 LTCat/PCL。 |
| P-02 | t3 §0/§1.1 + t1 §0/§4.1 | PCL 2.99.0.0（2026-10-20）：“为遵守相关法律法规，PCL 不再提供 MC 下载功能”；2.99.2.0 保留版本号到 2.100.0.0 的表述并新增地图下载、Mod/整合包简介自动翻译；2.99.1.0 更新重做：增量补丁优先、更新前 ECDSA 验签、增量失败回退完整包、旧版不再收更新提醒 | **confirmed** | raw/releases_Meloong-Git__PCL.json：2.99.0.0、2.99.1.0、2.99.1.1、2.99.2.0 body；gh api repos/Meloong-Git/PCL/issues/9650 | 2.99.0.0 body 为原句，且“非常抱歉 qwq……”完整。2.99.2.0 开头“按理来说这应该是 2.100.0.0…万一哪天就活了呢……总之，这里是地图下载和简介翻译！”及条目均一致；2.99.1.0 ECDSA/增量完整包/旧版更新策略原文确认。issue #9650 标题“把下载原版游戏的按钮删除”，2026-12-20 开、当日 closed、4 评论。 |
| P-03 | t1 §0/摘要 + t3 §0 | 2.99.2.0（2026-12-20）“只新增地图下载与社区资源简介翻译”/“仅加地图下载/简介翻译” | **corrected** | raw/releases_Meloong-Git__PCL.json 2.99.2.0 body | 新增功能确实以地图下载、简介自动翻译为两个主项，但 Release 同时列出多项优化（Tab 切版本筛选、可复制弹窗文字、安装整合包重名自动新名称、CurseForge 可选文件显示文件名、OptiFine 与 NeoForge 共存等）与大量 Bug 修复（更新中断下载、更新 Mod 切版本覆盖列表、查看输出导致 PCL 崩溃等）。改为“主要新增功能为地图下载与简介翻译，另有优化与修复”；不能写“只/仅”。 |
| P-04 | t1 §5.4 + 委托方校正 | PCL 失去原版下载功能“说明合规与功能边界是国产启动器首要风险”；作为可借鉴/行业趋势框架使用 | **corrected** | 委托方(captain)2026-12-23转达的用户校正；PCL 2.99.0.0 官方文本只称“为遵守相关法律法规”；本审计未见公开的举报方/监管决定书一手文件 | 硬边界：PCL2 停止提供 MC 下载是其自身被举报后被迫的产品收缩（用户校正；公开 release 只验证了“遵守相关法律法规”的结果，未验证举报细节），不是可借鉴的设计趋势，不适用于松光，也不是行业必然或普遍合规要求。最终报告：①不得把“不再提供下载/移除安装链路”列为对松光的建议；②松光继续保留完整版本下载、安装、加载器安装与修复；③t1 §5.4“合规与功能边界首要风险”的泛化须删改为个案风险记录；t3 X7 中“法规突变移除核心能力”改为“PCL 个案：被举报后的被迫收缩”，只用于说明单一供应商/监管外生冲击风险，不推断其他国产启动器必然如此。 |
| P-05 | t3 §1.1/§1.7 | PCL 社区痛点：issue #4334（2024-07-24，80评论，已关）、#3213（2022-12-04，60评论，已关；选官方源仍请求 MCBBS）、#689（2022-12-24，60评论，已关）、#666（2022-12-21，62评论，已关） | **corrected** | raw/issue-meta.json（gh api repos/Meloong-Git/PCL/issues/{4334,3213,689,666}，2026-12-23 20:47–20:48+08:00） | #4334 标题、80评论、closed 均一致；#689 60评论 closed、#666 62评论 closed、#3213 60评论 closed 一致。日期修正：#3213 实际 created 2024-01-28、closed 2024-02-19，不是 2022-12-04；标题原文“我选择了下载使用官方源, 但请求的还是mcbbs 为什么?”。PCL 帮助库 Defender 排除教程已复核存在（raw/pcl2help-defender.xaml，原文“经常被杀毒软件和 Microsoft Defender 误判…快照版可能被静默删除”），t3 [P4f] 成立。 |
| P-06 | t1 §4.1/§5.3 | Prism issue #2302 自2024-04-12 open、92评论；#154 2022-10-18 开、41评论/54赞；#38 2022-10-18 开、41评论/51赞；#991（2023，45评论，已闭）；YouTube 播放量作为热度信号 | **corrected** | raw/issue-meta.json（PrismLauncher/PrismLauncher issues 2302/154/38/991/250/1146/1703） | #2302 全部一致（open，92评论，总reactions 19=+1 19）。#154 created 2022-10-20（非10-18），41评论、总reactions 54（+1 49、rocket 4、eyes 1）——“54赞”应写“54 reactions（其中+1 49）”。#38 全部一致（总reactions 51=+1 49+rocket 2，t1称51赞略宽）。#991 实际 created 2023-04-13、closed 2024-05-09、41评论、总reactions 61（+1 61），不是45评论。YouTube 数字本次未重取，仅作搜索快照信号。 |
| P-07 | t1 §4.1/§3.4 | Prism 官方 troubleshooting 明说尚未购买代码签名，Windows SmartScreen 属 normal，信任则 More info→Run anyway；旧系统 Win7/8.1 最后支持 7.2 Qt5；FAQ 记录 2022-10-17 PolyMC 事件并称 hostile takeover | **confirmed** | raw/prism-troubleshooting.html；raw/prism-faq.html（https://prismlauncher.org/wiki/overview/troubleshooting/、…/faq/，2026-12-23 取回 200） | 原文：“This is unfortunately normal behaviour… Prism Launcher has yet to purchase a signature… If you are comfortable and trust… click More info… Run anyway”。旧系统“last version … Windows 7 and Windows 8.1 was … 7.2's Qt 5 build”。FAQ：“sequence of actions by Lenny McLennington on the 17th of October, 2022… can be considered a hostile takeover”。全部有一手依据。 |
| P-08 | t3 §1.3 | Prism develop 分支 AccountListPage.cpp 文案要求先添加拥有 Minecraft 的 Microsoft 账号，才能添加离线账号；未设 client ID 时隐藏 Add Microsoft——仅证明 develop 分支 UI 约束，非 12.0.0 tag | **unverified** | t3 [R14] 指向 develop 分支；本次固定 tag 复验未单独打开该文件（t2 克隆为 12.0.0 tag，不含 develop 差异） | t3 已自标分支边界。本审计未复核，保留为 unverified/仅限 develop 分支；最终报告不得写成 12.0.0 已证事实。反例注记：t1/t3 的 D8 写“Prism 离线需先有 MS 账号”，应带 develop 限定。 |
| P-09 | t3 §1.2 | HMCL FAQ（更新 2026-09-12）：无实例直接点“开始游戏”会自动安装最新正式版并启动；主界面“账户”可选微软/离线；更新日志 3.17.3 修复 Minecraft 26.1+ FreeType 高危漏洞、3.17.2 任务列表改侧栏标签/任务标题显示实例名或文件名、3.17.1 修取消更新整合包可能删原包(GP-6593)等 | **confirmed** | raw/hmcl-faq.html；raw/hmcl-stable-changelog.html（2026-12-23 取回） | FAQ 原句一致。Changelog：3.17.3 详述 FreeType 漏洞与新/旧实例处理；3.17.2 GP-7296/7288/7308/7287 等任务命名；3.17.1 GP-6593 取消更新整合包可能删除原整合包；3.5.5 拒绝在 Fractureiser 感染设备启动、3.5.4 默认用户文件夹存账户/不再支持 Mojang 账户亦可见。t3 对更新日志的引用可靠。 |
| P-10 | t3 §1.2 | HMCL README 自述 GPLv3、多功能、自 2015 年 150+ 贡献者 | **unverified** | t3 [H1] docs/README.md；本次仅核对源码 SPDX 头 GPL-3.0-or-later WITH AdditionRef-HMCL 与 HMCL 源码/changelog，未逐页复核 README 贡献者数字 | GPL 及开源事实成立；150+ 贡献者为官方自述、非独立审计，且精确条款 AdditionRef-HMCL 文本仍未取到。保留官方自述限定。 |
| P-11 | t3 §1.4 | Modrinth App 0.25.0 新增 Troubleshooting 页、Copy content list（可复制为项目名/文件名/链接）、Export debug info 自动脱敏账号/IP/用户名/密码、自定义分组/每页签记忆/Update all 跨全部页签；0.25.1 修复删除实例后设置不关闭 | **confirmed** | raw/releases_modrinth__code.json：v0.25.0 body（Published 2026-12-18T19:18:27Z，13325 chars）、v0.25.1 body | v0.25.0 原文逐项包含：Troubleshooting tab；Copy content list uploads to paste.modrinth.com & dropdown project names/file names/links；“Export debug info saves a zip with … account details, IPs, usernames and passwords redacted”；分组、每tab筛选记忆、Update all updates every tab；Vanilla仅Resource packs/Data packs。v0.25.1 “Instance settings will once again close when an instance is deleted.” 完全一致。 |
| P-12 | t3 §1.4/§3 X3/X4 | Modrinth 官方帮助仍指导 sign out/in，甚至删除 caches/metadata/minecraft_auth.json 解 token 不刷新 bug（0.7.0+，调查中）；官方承认是 App 问题；WebView2 专文承认用户误把它当 Edge 删除文件导致 App 不启动 | **confirmed** | raw/modrinth-invalid-session.html；raw/modrinth-webview2.html（support.modrinth.com 两文，2026-12-23 取回 200） | Invalid session 原文：“due to a bug in Modrinth App 0.7.0 and above, the app will sometimes refuse to refresh your token completely… We're currently investigating…”；指引 Settings 复制 App directory→caches→metadata→delete minecraft_auth.json，并说明会彻底删除授权数据。WebView2 文：“Many users confuse it with the actual browser and mistakenly remove its files, which, unfortunately, breaks Modrinth App.” 标题 Why doesn't the app boot on Windows? t3 引用属实；t3 R2“需管理员重装运行时”的具体操作细节本次未取到全文，不单独确认。 |
| P-13 | t3 §1.4/§1.5 | Modrinth 社区痛点：#3057 Linux MEGA-ISSUE 自2024-12-24开、190评论、+1=105（总反应114）；#1216 37评论/26反应已闭；#2224 32评论/22反应已闭；#2850 open、+1=3；#349 2023-07-20 已闭 | **confirmed** | raw/issue-meta.json | 全部逐项一致：#3057 open 190 comments reactions_total 114 (+1 105, confused 6, rocket 3)；#1216 closed 37/26；#2224 closed 32/22；#2850 open 1 comment reactions_total3；#349 closed created 2023-07-20。t1 的 #3057“190评论/114反应”与 t3“190评论、+1=105”是同一数据的不同口径，均正确。 |
| P-14 | t3 §1.6 + 提示词 | BakaXL v4 文档标早期预览“大部分功能暂不可用…请勿作为主要游戏启动器”，README 路线图仍写 4.0.0-Bunny 抢先体验，但 GitHub 最新 release 4.0.4（2026-12-19）标正式版 | **confirmed** | raw/bakaxl-README.md（Roadmap 4.0 最新 4.0.0-Bunny / 抢先体验中 Pre-Release）；raw/bakaxl-v4-index.md（WARNING 原句）；raw/releases_BakaXL-Launcher__BakaXL.json 4.0.4 body“通道 / Channel: 正式版 / Stable Channel”“Version: 4.0.4”；GitHub prerelease=false | 不是某一份文档过期那么简单，而是两份一手来源互相矛盾：GitHub Release 元数据/正文自标正式稳定通道；README 与 v4 帮助仍称 Pre-Release/早期预览。最终报告写“状态口径冲突”，不要单方断言‘已成熟正式版’或‘仍是早期预览’；实际成熟度未实测。v4 index 亦可见“无限弹窗提醒更新”FAQ 小节。 |
| P-15 | t1 §0/§5.4 + t3 §1.6/§3 X2 | BakaXL v3 官方手册：有更新必须更新；无限更新 bug 去 Jenkins 取 Parrot；默认大陆下载源 128 线程；X2 将其列为强制更新反模式 | **unverified** | t3 [B3][B5] v3/v4 文档仓库；本次仅复核 v4 index WARNING 与“无限弹窗提醒更新”小节标题存在，未取 v3 手册全文（t3 自述 v3 手册可能落后 v4） | v3 的强制更新/128线程是历史文档条款，v4 是否仍强制更新本轮未实测；不能把 v3 行为直接当 2026 当前 v4 行为。X2 可保留为“v3 文档记录过的历史失败模式 + v4 仍有更新弹窗清理 FAQ”，措辞须带版本限定。t1“强制更新”未单列，Baka 体量结论不受影响。 |
| P-16 | t3 §0/§1.7/§3 X8/X10 | GD 旧仓 2026-08-21 归档；Carbon README 仍称“currently in alpha … only available for download through our discord server”；官网 Docs称已 reached and surpassed feature-parity；官网 2026 称 Free, no overlay or premium tier；2022-11-01 官方博客宣布 CurseForge/Overwolf 合作、将引入 non-intrusive ads、付费订阅去广告、拟用限制商用的自定义 EULA | **confirmed** | GitHub 归档横幅与 gh api；“raw/carbon-README.md”#L53；raw/gd-home.html；raw/gd-vs.html；raw/gd-blog-2022.html（均 200 取回） | 逐条确认：old repo banner“archived by the owner on Aug 21, 2026”；Carbon README 原句“currently in alpha and is only available for download through our discord server”；docs 原文“We have already reached and surpassed feature-parity with the old versions”；homepage 原文“Free, with no overlay or premium tier.”；2022 blog 原文有 non-intrusive advertisements、monthly subscription to access premium non-essential features and disable ads、custom EULA allow personal use/contributions prevent commercial use/redistribution。也提到 old version buggy/heavy 与推荐换 Carbon。 |
| P-17 | t3 §1.7/§5 | GD 当前到底是否仍展示广告、付费档是否存在、GDL Account 文档是否描述已发版功能——官方信号不一致，未安装实测，标待核实 | **unverified** | t3 自标；raw/gd-home.html；raw/issue-meta.json #332 open、16 comments、+1=2 | Correctly flagged as unverified。一手证据仅：2022 博客将引入广告/订阅；2026 官网否认 overlay/premium tier；Carbon README alpha+Discord-only；docs 称 feature-parity；#332 “Option to remove ads?” 自2024-04-16 open。无法据此断言当前版本实际展示或不展示广告；GDL Account 四态、7天冷静期等本次未重取 docs 页面，保留为官方文档自述。t3“最好用的离线文档之一”属主观评价。 |
| P-18 | t3 §1.7/§5 X8 | Carbon 2022 博客拟用自定义 EULA；t3 据此与 GPL/广告叙事一起讨论；current 许可实际为 BUSL-1.1 | **corrected** | raw/gd-blog-2022.html；repos/gdlauncher-carbon@68a3c6c5…/LICENSE；package.json license=ARR | 2022 博客写的是当时“拟用 custom EULA（禁商用/再分发）”计划；实际落地的当前 LICENSE 是 Business Source License 1.1（Additional Use Grant: None，Change Date four years from release date，Change License GPLv3），并非博客描述的自定义 EULA。t3 已写 Carbon 为 BUSL 但 X8 并列时易混淆；最终报告以 t2 的 BUSL-1.1 为准，博客仅作历史计划。 |
| P-19 | t3 §1.7 | GD Docs 离线模式：已装实例+缓存令牌通常可离线单人；Account Expired 弹窗两按钮 Launch anyway（缓存令牌，单人）/ Back to login（需网络）；多人需有效令牌；下载/新装/云功能离线失败 | **confirmed** | raw/gd-offline.html（gdlauncher.com/docs/offline-mode/，200） | 原文确认两按钮语义、单人与多人差异、token 刷新需网络；其余如下载/新装失败等细节在同页，但本次只摘录核心两按钮与单人结论。t3 自称未实测，保留文档依据限定。 |
| P-20 | t3 §1.8/§3 | ATL wiki：Play 右侧下拉可选 Play Offline；Edit Mods 中禁用 Mod 不删磁盘、可启用/禁用/删除/Check for Updates/Reinstall；CurseForge 搜索可能不准建议切 Modrinth；更新加载器标(Current)并提醒备份；#715 invisible subwindow 与 #576 ARM 自2022/2023 open 各21评论 | **confirmed** | raw/atl-wiki-getting-started__launching-minecraft.md；…__managing-content.md（“Disabling a mod will not remove it from the disk…”）；…__downloading-content.md；raw/atl-wiki-guides__updating-mod-loader-version.mdx；raw/issue-meta.json | Play Offline、禁用不删、Check for Updates/Reinstall、CurseForge 搜索不准、备份提示、备份前警告、当前版本 (Current) 均见于官方 wiki 仓库原文；#715 open created 2023-01-22 21评论；#576 open created 2022-04-27 21评论。t3 的 ATL 产品结论有一手依据。 |
| P-21 | t1 §4.1 | ATL 官网统计公告 2026-11-18 及时响应 Java4Shell、默认加 JVM 参数；2024-11-15 恢复 FTB 整合包；历史 malware/登录故障旧公告 | **unverified** | t1 未给出逐条 URL；本次仅访问 atlauncher.com/stats 并取回下载/时长两数字 | 非关键结论；本审计未复核新闻时间线，最终报告若要写“及时响应/恢复”应补官网新闻原链接或删除。 |
| P-22 | t3 §1.5 + t1 §3.4 | 官方 Minecraft Launcher：版本号不可核实/或社区 Wiki 记 3.47.2；官方仅可核实游戏版本 26.4.1（2026-12-17 14:36:40Z）；Wiki 描述 Java 五页签 Play/Installations/Realms/Skins/Patch notes、Bedrock 含 Creator Tools/Marketplace Pass 等、离线仅限已下载游戏、多账号仅 Linux/macOS 保存、Play 时可再点启动多实例 | **corrected** | raw/wiki-launcher-3472.html；raw/wiki-launcher.html（minecraft.wiki/w/Launcher_3.47.2、…/Minecraft_Launcher，curl -L 200）；piston-meta.mojang.com/mc/game/version_manifest_v2.json | 跨稿口径校正：t3“官方启动器没有可核实的新版号”应改为“Mojang 官方渠道未公布/未取到官方启动器版本号；社区维护的 Minecraft Wiki 记最新版本 3.47.2，页面称 Beta 2026-12-15、Release 2026-12-17”。t1 把 3.47.2 标“已核实·二手（社区 Wiki）”成立，但不得写成官方发布声明。官方 manifest 只证实游戏 release 26.4.1、releaseTime 2026-12-17T14:36:40Z。Wiki 为社区维护二手来源，五页签/离线/多账号/QuickPlay 文本均可见，但不等于官方 docs；最终报告版本处并列写清来源。两稿不矛盾，矛盾在措辞。 |
| P-23 | t1 §4.3/§5.4 | TLauncher 官网自述：©2013-2026 TLauncher Inc.，软件含广告，塞舌尔地址；当前 TLauncher 2.9319；licensed account 登录要输入邮箱密码、请求直接发往开发者服务器；隐私政策 Last modified 2023-04-01 收集 Java/分辨率/OS/国家/版本/unique software UID/GPU/CPU/游戏加载与加入事件/推荐服务器跳转，使用 Yandex Metrika，广告合作方 Yahoo/Google/OpenX/Yandex/Lijit，可勾 Disable sending anonymous statistics 但运行事实仍上传；闭源 | **confirmed** | raw/tlauncher-home.html；raw/tlauncher-privacy.html（tlauncher.org/en/、/en/privacy-policy.html，200 取回） | 逐项原文确认：页脚“© 2013 - 2026 «TLauncher» by TLauncher Inc. The software contains ads.”及 Seychelles 地址；“TLauncher 2.9319 at the moment”；licensed account 段“just log in with your email and password. The requests are, of course, sent directly to the developers' servers and in encrypted form…”；隐私政策含 unique software UID/硬件/推荐列表跳转/Yandex Metrika/第三方广告商名单/统计关闭后仍发送运行事实。这些仅是官网自述，实际传输/存储安全未测。 |
| P-24 | t1 §4.3 | TLauncher 被指 spyware/广告注入/挖矿；Wikipedia Draft:TLauncher 被拒；无杀毒厂商原始报告或法院/监管文件，故标未核实、不写成事实 | **unverified** | t1 自标；本次未取得任何 AV 原始报告，亦未复核 Wikipedia 草稿历史（非关键） | 正确处理：指控保持 unverified，不得定性为 spyware/挖矿。风险结论仅基于已核实的官方自述（广告+数据收集+非 OAuth 账密登录+闭源）与产品定位，足够“不进推荐短名单/不借鉴”，但不等同恶意软件认定。 |
| P-25 | t1 §5.2 + t3 §0/§2 D-系列 | 14 条设计模式 D1–D14（实例隔离、零决策金路径、环境自检、渐进披露、任务对象化、可解释错误+脱敏诊断、可逆操作、身份分层、本地优先降级、深度生态+导入桥、镜像透明路由、主题token+可关动效、可验证分发、退役政策）与 10 条反模式 X1–X10 | **confirmed** | t3 §2–§3 引用的原始来源：经本审计复核者见 P-01..P-22：Prism docs/release/issue、HMCL FAQ/changelog、Modrinth release/help、ATL wiki、GD docs/site/blog、PCL release/help、官方 Wiki | 作为“机制级模式归纳/设计判断”成立，且每条有对应一手事实支撑；但它们不是经统计检验的留存/满意度因果因子，也不是所有产品普遍采用。最终报告须以“观察到的设计机制/分析者归纳”呈现；其中 D11“BakaXL 默认128线程”仅 v3 历史文档 unverified current；D8 Prism 离线条件为 develop 未复验；D5/D6 等模式的效果收益属推断。反模式 X1–X10 除 PCL 事件泛化（见 P-04）与 Baka v3 强制更新限定（P-15）外，事实底座成立。 |
| P-26 | t1 §4.2/§5.4 | Axolotl B站视频 BV1d1CuzyE54（小菱awa，2026-12-06）高赞评论：@hmxxwu（♥19）“美西螈真的太强大了…下载速度太慢…”；@Galen563（♥14）“功能太多反而显得臃肿…界面不如pcl直观”；@对空事务特别行动部（♥3）“加载速度好慢…”；官网赞助方含雨云/CodeFlow/FastAI，GPL-3.0、免费无广告、非Modrinth官方、默认DoH、国内镜像、离线模式、亮暗OLED主题 | **unverified** | api.bilibili.com/x/web-interface/reply?type=1&oid=117738156595885&sort=2&ps=20（2026-12-23 20:54+08:00）；raw/axlmc-home.html | 部分确认：官网文本逐项证实 GPL-3.0、免费且无广告、非 Modrinth 官方、默认开启 DoH、国内镜像、离线模式、亮暗/OLED三主题、赞助商 Rainyun/CodeFlow/FastAI（页面可见）。B站重取热评前20仅返回3条顶层：Galen563 ♥14 原句确认、对空… ♥3 原句确认；@hmxxwu ♥19 未出现在重取顶层回复（可能为楼中楼/被折叠/被删，API样本会变），故该条引文 unverified，不应当作已核实的平衡口碑证据；其余正向体验评论亦为自选样本。 |
| P-27 | t1 §5.4 + t3 §0 | t1“综合体验与生态势能 Modrinth App 与 Prism 并列第一梯队；中文全功能省心 HMCL 第一；PCL2 纯交互/存量仍一流”；t3“八家中最好的离线文档之一”等评价 | **unverified** | 无用户满意度抽样、无实机可用性对照；均为官方功能文档/issue反应/视频标题推断 | 属研究判断/意见，非事实测量。可以保留为“本报告判断”并说明依据与置信度，不能写成“用户普遍认为/实测最佳”。t3 已在 §0/§5 自标推断，请最终转述时不丢标签。 |


---

## 10. 给 captain / 最终报告执笔的落地顺序

1. 先按 §0 与 §8 固化限制说明与 PCL 口径（硬约束）。
2. 用 §1.2 的 14 条修正替换底稿相应表述；其中事实错误只有日期/计数口径（P-05、P-06、P-03、P-18、P-22），其余是过度推断/语义精度。
3. 排名章节只保留 R-01/R-04 的限定版措辞；R-02 改为“迭代最密集的头部挑战者（非用户增长第一）”；R-03 明确标注研究判断；R-05 降级为观察位；删除任何“BakaXL 中国第三/Prism 用户最多/Modrinth 增长第一”的绝对句。
4. 架构章节采用 §4 的表格与两处重试语义修正；ATL 超时隐患列为“源码静态发现，待 QA/作者复验”，不要写成已复现缺陷。
5. 产品章节保留设计模式但标注“机制归纳”；GD 广告现况、Prism develop 离线、Baka v3 强制更新、@hmxxwu 评论等保留 unverified，不升级为论据。
6. 引用数字时优先写“原快照值（截至…）+ 本次重取微增”或直接取整（如 Prism 非元数据下载约 1,489 万、GD 元数据约 90.8%、Axolotl 元数据约 70.7%），避免读者把秒级计数当静态常量。

**审计完成时间：2026-12-23 约 21:05 UTC+8。**
