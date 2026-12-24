# 主流 Minecraft 启动器产品设计底稿（t3）
### 它们为什么好用：定位、信息架构、关键旅程、失败教训与给松光的 10 条建议

| 项 | 内容 |
|---|---|
| 任务 | t3 · agency-product-manager |
| 取证时点 | **2026-12-23（Asia/Hong_Kong）**；文中“访问”均指该日只读抓取 |
| 覆盖 | PCL2、HMCL、Prism Launcher、Modrinth App、Minecraft 官方启动器、BakaXL、GDLauncher（旧版 + Carbon）、ATLauncher；TLauncher 只作为反模式案例 |
| 方法 | 官方站点、README、wiki/帮助中心、release notes、公开 GitHub Issues；对官方启动器补充社区维护的 Minecraft Wiki 与官方元数据 |
| 未做 | 未实机安装走查、未做截图对照/可用性测试/屏幕阅读器实测、未反编译；除 Prism 一个 UI 文案文件外，不做源码级分析（属 t2） |
| 标记 | **[事实]** 有来源；**[推断]** 由事实推导，未实测；**[建议]** 面向松光的选择。所有成本为规划粗估，不是排期承诺 |

> **先校正四个会直接影响报告口径的事实**
> 1. **PCL2 不再是任务卡假设里的“纯闭源”**：官方仓库现由 `Hex-Dragon/PCL2` 重定向到 `Meloong-Git/PCL`；README 明写“包含 PCL 的大部分源代码，包括 UI 库、动画模块、下载模块、Minecraft 启动模块等”，并说明代码随每次发布同步 [P1]。但它不是通常意义的开源许可证项目（GitHub API 许可证字段为 `NOASSERTION`）[P7]。本底稿仍不反编译，只按官方文档、发布说明与 README 分析。
> 2. **PCL2 于 2026-10-20 的 `2.99.0.0` 明确“不再提供 MC 下载功能”**，官方原话是“为遵守相关法律法规” [P2]。这会改变“装游戏”这一段旅程，任何把旧 PCL2 教程当现况的说法都过期了。
> 3. **GDLauncher 已分成旧版与 Carbon 两代**：旧仓库于 2026-08-21 归档 [G8]；官方 2026 站点主推 Carbon，但 README 仍称“currently in alpha … only available through Discord”，与官网公开下载、文档称已“feature-parity”互相矛盾 [G1][G5][G7]。
> 4. **官方启动器没有可核实的新版号**：官方页面只说明随启动自动更新、失败时去 Microsoft Store 更新；我们只能核实游戏版本 `26.4.1`（2026-12-17）[O3]，不能把游戏号当启动器号。

---

## 0. 一页结论

| 产品 | 取证时最新版本/日期 | 定位与核心设计赌注 | 最值得借鉴的一招 | 最大张力 |
|---|---|---|---|---|
| **PCL2** | 2.99.2.0 · 2026-12-20 [P2] | 面向中文玩家的高完成度单窗口启动器；赌“任务直达 + 内置帮助 + 深度个性化” | 给更新加 ECDSA 签名、增量失败自动回退完整包 [P2] | 合规骤变移除了核心“下载游戏”能力；更新/分发高度自营 |
| **HMCL** | 稳定版 3.17.3 · 2026-11-27；3.18.0.370 预发布 · 2026-12-09 [H2] | 跨平台、跨架构的“全功能型”开源启动器；赌“自动默认值 + 细粒度专家控制” | 无实例点“开始游戏”自动装最新正式版并启动 [H4]；任务标题带实例/文件名 [H8] | 功能面极广，复杂度靠持续打磨空态/文案/反馈来压 |
| **Prism Launcher** | 12.0.0 · 2026-12-01 [R13] | 多实例与整合包玩家的 Qt 开源启动器；赌“实例即一等公民，自由优先” | 实例模板、逐 Mod 锁更新、实例复制可选符号链接/CoW [R6][R7][R13] | 强大但偏极客；Windows 未签名仍靠用户“信任后仍运行” [R10] |
| **Modrinth App** | 0.25.1 · 2026-12-21 [M2] | 以 Modrinth 内容为中心的现代 modded 启动器；赌“内容—实例一体、更新一键化” | Troubleshooting 页 + 脱敏诊断 ZIP + 可粘贴内容清单 [M2] | 深度绑定单一生态；官方帮助暴露过令牌/WebView2 恢复痛点 [M11][M10] |
| **Minecraft 官方启动器** | 启动器版本不可核实；游戏 26.4.1 · 2026-12-17 [O3] | 全家桶分发中枢；赌“品牌、官方账号与低配置即玩” | 初始强制微软账号；Java 版五页签清晰分层 [O1][O2] | 离线仅限已下载内容；不解决 Java 模组增量管理 [O2] |
| **BakaXL** | 4.0.4 · 2026-12-19 [B2] | 以“笨蛋广场 + BakaXL Network 社交/联机 + 主题”差异化的中文启动器；v4 早期预览 [B1][B5] | 把联机大厅/离线皮肤共享做成社交粘性；主题可打包投递 [B3] | 强制更新与更新循环；v3 文档/主干和 v4 预览的成熟度断档 [B3][B5] |
| **GDLauncher** | Carbon 活跃（最新推送 2026-12-22），GitHub Releases 无可列正式版 [G10] | 面向“我只想一键开玩”的 modded 玩家；赌“双平台内容 + 云实例分享 + 内置服务器” | 账号状态机与离线“Launch anyway / Back to login”双选项 [G4][G3] | 两代产品、许可与广告叙事多次变化，沟通状态不一致 [G4][G5][G6][G7][G1] |
| **ATLauncher** | 3.4.43.1 · 2026-12-15 [A2] | 老牌整合包中心型启动器；赌“包发现/安装+服务器创建+厂商无关” | 实例页对 Mod“禁用而不删除”，可批量查更新/重装 [A4f] | 传统桌面交互、文档覆盖薄、平台性能改进慢（ARM、隐形子窗口 issue 仍开）[A5a][A5b] |

**为什么这些启动器“好用”？（推断，不是满意度因果证明）**
- **把复杂度吞进默认值和自动化**：Java 自动选/自动下、零实例直接装最新正式版、一键下载整合包。新手先感到“能做成一件事”，而不是先读十个选项 [H4][R5][G2][M1]。
- **把“实例”变成可理解、可复制、可隔离的对象**：Prism、ATL、GD、Modrinth 均以实例为主单位，HMCL 用版本隔离达到近似效果 [R2][A4e][G2][H5][H6]。
- **让过程可见、失败可解释、操作可撤回**：命名任务、进度条、诊断导出、备份/复制/修复/回滚，是留存与降低支持成本的共同底座 [H8][M2][R6][R7]。
- **账号与网络做“分层容错”**：本地档案/离线账号、微软许可、社区身份分开；已有实例能离线启动时明确降级，而不是整个产品不可用 [G4][G3][H4][R14]。
- **生态深度决定“装得到”，生态广度决定“迁得走”**：Modrinth App 深做自家内容，Prism/GD/ATL/HMCL 以多平台浏览或导入桥补广度 [M1][R3][G5][A4e][H5]。
- **信任是产品功能**：签名、校验、透明的更新策略、许可和退款/退出机制，与 UI 一样影响下载转化；下文反模式给出反面证据。

---

## 1. 产品逐项复盘

### 1.1 PCL2（Plain Craft Launcher）— 中文社区的高打磨单窗口派

1. **定位、用户与原则**
   - [事实] 官网只有一句“一个 MC 启动器，懒得写软件描述了，下载就完事了”，带明显社区化、去企业化的口语风格；README 放“功能投票（PCL 功能投票）”，说明开发者按票数优先处理需求 [P3][P1]。目标用户以中文 Windows 玩家为主（内置帮助库由 PCL 用户/MC 玩家共同维护）[P4]。
   - [推断] 核心原则是**“主任务不绕路、帮助就在启动器里、个性化做到极致”**。证据是其内置帮助覆盖登录、Mod、整合包、报错、资源安装、启动器主题等，且更新日志持续修微交互（弹窗文字可复制、搜索框 Tab 到版本筛选）[P4][P2]。

2. **首次启动/引导、账号与离线**
   - [事实] 官方帮助确认登录方式：正版（Microsoft）、离线、统一通行证、Authlib-Injector，且可**单独为某一版本指定登录方式**：启动页下方“版本选择”→右键版本→设置→服务器→选择登录方式 [P4a]。微软账号遇到必须输密码时可改走“使用我的密码” [P4b]。离线/外置登录与版本绑定，是典型的多账号/多身份场景。
   - [事实] 首次安装旅程已被 `2.99.0.0` 改变：该版移除 MC 下载功能 [P2]；`2.99.2.0` 仍新增“地图下载”、Mod/整合包简介自动翻译 [P2]。因此“装游戏”在 2.99+ 只能依赖既有官方安装、外部取得或后续官方指引——本轮未实测替代路径，标为**未验证**，不应沿用旧版“下载→自动下载→正式版”教程作为 2.99+ 现况 [P4c]。

3. **信息架构与导航**
   - [事实] 可由帮助文档确认的结构：**启动页**以“版本选择 + 启动”为轴；**下载**页含“自动下载 / 资源→整合包”等分类；**更多 → 帮助 → 启动器/参与完善 PCL 帮助库**；右键版本进入**设置**。缺失的“任务中心/首页全部卡片”未在文档中完整描述，不臆测 [P4c][P4d][P1]。
   - [推断] 它是“按对象右键 + 按任务进入”的混合导航，而非把所有能力平铺。

4. **关键旅程逐步复盘**
   - **装游戏**：旧帮助：下载→自动下载→正式版→选版本→安装 [P4c]；**当前 2.99+：官方明确不再提供 MC 下载 [P2]**。
   - **建实例/选加载器**：旧帮助记载：下载→自动下载→正式版→选 MC 版本→点 Forge/NeoForge→选推荐/最新→开始安装 [P4c]；该帮助条目可能早于 2.99 移除下载，仅作加载器流程参考，2.99+ 是否仍可走同一入口待实测。版本可通过启动页“版本选择”切换。
   - **装 Mod/整合包**：① 拖入既有整合包 zip→输入版本名→确定→等待完成；② 下载→资源→整合包→按名称/类型/来源/版本筛选（官方提示搜索用英文名）→选版本→输入名称→完成 [P4d]。2.99.2 起 Mod/整合包简介自动译中，悬停双语、可在“设置→其他→社区资源”关闭 [P2]。
   - **启动与反馈**：回主页→版本选择→点击启动 [P4d]；2.99.2 修复“崩溃后点查看输出可能连 PCL 一起崩” [P2]——说明其把游戏输出拉回启动器，反馈路径短但曾不安全。
   - **更新/修复**：更新流程重做为增量补丁优先、**更新前 ECDSA 验签**、增量失败回退完整包；<2.99.0.0 不再收到更新提醒/自动更新但可手动升级 [P2]。未取证独立“一键修复”入口；修复主要靠改版本/重装加载器 + 帮助库。

5. **进度、错误反馈、可恢复性**
   - [事实] 2.99.1.1 修复“部分刷新按钮缺少提示反馈”及更新服务连接；2.99.1.0 修复“检查更新时连接失败却错误提示已是最新”；2.99.2.0 修复“PCL 更新中断正在进行的下载”“更新 Mod 时切换版本，完成后覆盖当前版本列表”“崩溃后点查看输出可能连 PCL 一起崩”等 [P2][P2a]。这些是**官方自述已修复的过去式缺陷**，价值在于点出此类产品最易翻车的反馈边界。
   - [事实] 设置备份文档很诚实：`PCL` 文件夹存音乐、背景、启动器样式、自定义主页等；**注册表** `HKCU\Software\PCL` 存隐藏主题、账号密码、Java 路径等；敏感项**只能同机备份还原，不能跨电脑迁移**；提供 reg export 按钮 [P4e]。
   - [推断] 其反馈强在“内置帮助写得像人话、能自救”；弱在状态分散在文件夹与注册表，跨机恢复不是一键体验。

6. **视觉语言、信息密度、定制与可访问性**
   - [事实] 深度定制：背景图、音乐、启动器样式、自定义主页、隐藏主题；社区可维护主题类帮助 [P4e][P4]。界面为自绘卡片式（帮助文档用 `MyCard`/`MyHint` 描述其 UI），这意味着定制与动画高度自主，而非系统控件 [P4a]。
   - [事实] 可访问性微改善：2.99.2 允许选中复制弹窗文字、搜索框 Tab 切版本筛选 [P2]。无公开 WCAG 声明，未实测屏幕阅读器/缩放，标为**未验证**。

7. **生态与信任**
   - [事实] 生态含 CurseForge、Modrinth、FTB 的跳转/整合包安装，CurseForge 文件 ID/下载、Modrinth 统计参数等细节在更新日志出现；简介翻译调用 MCIM 第三方服务、可关闭 [P2][P4d]。国内可用性痛点真实存在：issue #4334 “PCL 无法访问 Modrinth，但浏览器能正常访问”（2024-07-24，80 评论，已关闭）[P6a]；#3213 “选择了官方源，却仍请求 MCBBS 源”（2022-12-04，60 评论，已关闭）[P6b]。
   - [事实] 更新渠道以 GitHub Releases + 官网/爱发电链接为主 [P1][P3]；更新校验加强（见上）[P2]。无广告/捆绑的确证；免费+赞助。但官网帮助公开指导给 PCL 目录加 Defender 排除项，称其“会联网下载程序并运行，经常被误判”，快照版未提交误报可能被静默删除 [P4f]；issue #689 亦记录“下载 PCL 显示文件包含潜在垃圾软件”（2022-12-24，60 评论，已关闭）[P6c]。这是安全软件声誉问题，不是已证实恶意行为。
   - [事实] 2026-10-20 因法规移除核心下载；2026-12 加入更积极的安全修复（ECDSA、敏感设置弹窗、默认开启正版登录 SSL 校验）[P2]。信任方向是“更可验证、更合规”，但用户能力边界被收紧。

8. **社区真实评价（方向性信号，非满意度统计）**
   - 正向信号：高互动 issue（80/60 评论级）说明用户愿意长期参与排障；功能投票 + 社区帮助库体现参与感 [P6a][P1][P4]。
   - 痛点信号：杀软误删/报毒 [P6c][P4f]；网络与镜像/修改版资源站可达性 [P6a][P6b]；文件“离奇消失”（issue #666，2022-12-21，62 评论，已关闭）[P6d]。**不把“评论多”当作好评；这些主要证明争议与关注度高。** 2.99 的移除下载与版本号跳变（2.14→2.99）引发的情绪本轮未取得足量原帖，不评价。

---

### 1.2 HMCL（Hello Minecraft! Launcher）— 开源全功能派，把“默认值”和“解释”都做到位

1. **定位、用户与原则**
   - [事实] GPLv3，JavaFX，跨 Windows/Linux/macOS/FreeBSD 及 x86/ARM/RISC-V/MIPS/LoongArch；README 自述多功能、可管 Mod/自定义/装加载器/做整合包/UI 定制；自 2015 年 150+ 贡献者 [H1]。目标：既要开箱即用的新手，也要跨平台/多加载器老手，且中文文档是一等公民。
   - [推断] 核心原则：**默认替用户做对（Java/内存/下载并发/隔离提醒），但所有高级项都可覆盖；错误要解释到“下一步做什么”。**

2. **首次启动/引导、账号与离线**
   - [事实] FAQ（更新于 2026-09-12）：主界面左上角“账户”→选“微软账户”或“离线登录”；也可用外置账户。**若尚无实例，直接点“开始游戏”，HMCL 自动安装最新正式版并启动** [H4]。未取证到独立多步 onboarding；首页自身承担引导。
   - [事实] 账户项显示当前头像、名称、类型，点击进账户列表，右键出快捷切换，滚轮可直接换账号 [H3]；支持外置/Authlib-Injector 账户与验证服务器 [H4][H1]；离线皮肤支持本地图片/LittleSkin/Blessing Skin（官方文档目录与更新日志）[H4][H8]。微软登录另有《使用密码登录微软账户》指南。多账号是首页一等入口，不是设置里的深巷子。

3. **信息架构与导航**（官方《界面功能介绍》更新于 2026-01-09 [H3]）
   - 顶部工具栏：返回（仅二级+）、标题（首页显示版本信息）、帮助、最小化、关闭；双击工具栏切换最大化。
   - 首页 = **侧边导航栏**〔账户组：当前账户；游戏组：**实例管理**（显示当前实例，滚轮快捷切换，点击进管理）、**实例列表**、**下载**；通用组：设置、多人联机、官方群组〕+ 提示面板（仅开发/预览版）+ 更新面板（仅在可用更新时）+ 启动游戏面板（**开始游戏**按钮 + 切换实例菜单）。
   - 设置 = 全局游戏设置、Java 管理；启动器〔通用、外观、下载〕；帮助〔帮助、反馈、关于〕 [H3]。下载页内可下游戏、整合包或安装 Mod/资源包/光影/世界 [H3]；下载→模组可切源 [H5]。

4. **关键旅程逐步复盘**
   - **装游戏**：无实例点开始游戏自动完成 [H4]；或下载→游戏→版本由新到旧→选（推荐最新正式版）→安装→回主界面点启动 [H4]。下载页还支持搜索范围、失败重试和自动选源 [H8]。
   - **建实例/选加载器**：新装客户端时直接出现该版本支持的加载器选项；选 Fabric/Quilt 建议同时装 Fabric API/QSL；已有实例：实例管理→自动安装→点加载器→选版本（推荐稳定）→安装；更新同路径，删除点 X，更换需先删后装 [H5]。支持 Forge/NeoForge/Fabric/Quilt/Cleanroom/LiteLoader/OptiFine 等 [H1][H5]。
   - **装 Mod/整合包**：下载→模组→搜索（中英文）→点详情→按游戏版本+加载器选版本→安装到当前实例，**缺前置会提示** [H5]；或实例→模组管理→添加/拖拽；下载→整合包支持现代格式与 CurseForge/Modrinth；导入本地整合包拖入有提示。版本隔离建议为装 Mod “必须开启”：设置→全局游戏设置→版本隔离→各实例独立，使每个版本各自拥有 mods/saves/resourcepacks [H6][H5]。注意这是**可选项，默认可能不是各实例独立**，文档称会改变默认文件结构 [H6]。
   - **启动与运行反馈**：主界面右下“启动游戏” [H4]；启动器可见性可选：结束后关启动器、隐藏并收集崩溃信息、保持可见、隐藏并在结束后重开；文档明说关启动器省资源但**无法很好捕捉崩溃日志** [H7]。游戏日志窗口可自动换行、字体设置；3.17.3 自动用修复版 FreeType 替换旧实例受害库 [H8]。
   - **更新/修复**：加载器自动安装页可更新/删除；模组可检查更新并批量更新；启动器更新失败会提示（GP-6286）[H8]。崩溃：新版直接提示多数常见错误，崩溃弹窗可“**导出游戏日志**”生成 `minecraft-exported-crash-info-时间戳.zip`；官方教“二分法禁用一半 Mod”排错 [H5]。下载取消/失败会清理残留，但对“取消更新整合包可能删原包”的旧缺陷已有修复记录 [H8]。

5. **进度、错误反馈、可恢复性**
   - [事实] Release 3.17.2：任务列表改为任务管理页侧边栏标签；启动任务标题显示实例名；实例安装/整合包下载/导出标题显示实例名、文件名或包名 [H8]。——**任务不是匿名进度条，而是“在做什么对象上”的作业。**
   - 3.17.1：任务可转后台；更新检查失败提示；日志自动换行；TLS 阻止泄露 CA；修复异步任务 OOM 后界面假死且无提示、帮助页加载失败可重试、取消更新删原包 [H8]。3.17.2 修复“生成启动脚本后任务无法结束” [H8]。
   - [事实] 官方承认并修复了若干解释性缺陷：版本隔离说明有歧义、下载取消提示干扰、空状态/搜索无结果缺失 [H8]。方向是**为边界态写文案**：空 Java 列表、空实例列表、搜索无结果、更新日志未上传都有提示 [H8]。
   - [事实] 账号安全：3.5.4 起默认将账户信息存用户文件夹、不再支持 Mojang 账户；3.5.5 检测 Fractureiser 感染设备则拒绝启动；3.17.1 让 OAuthServer 仅监听 localhost、缺 Client ID 时禁用登录并说明 [H8]。恢复：公开 SHA-256 校验表（release assets）[H2]。

6. **视觉、信息密度、定制与可访问性**
   - [事实] 从 3.17.1/3.17.2 看是 JavaFX 上高度定制的 Material 风：MD3 开关、涟漪改背景变色、圆角统一、平滑滚动、动画可关、高刷新屏自适应提高动画帧率、原生深色窗口装饰、背景不透明度、主题包管理/导出、`HMCL_FONT` 环境变量与同目录字体、日志字号/字体 [H8][H7]。信息密度高（每个实例/世界/Mod 的“管理”页），但空态、搜索、排序、折叠与分组持续被细化。
   - [事实] 无障碍有零散动作：双层滚动、键盘触发按钮修复、ESC 返回上一页、窗口缩放跟随系统、高对比由主题决定，但**无 WCAG conformance 声明，未实测**。

7. **生态与信任**
   - [事实] 内容：内置 CurseForge、Modrinth 搜索/下载与前置依赖提示；文档同时推荐 MC百科/CurseForge/Modrinth 查资料 [H5]；整合包支持 CurseForge/Modrinth 等格式且导出格式说明完善 [H8]。
   - [事实] 下载源：文档（2023）写 BMCLAPI 为大陆镜像，可选自动/手动源、并发推荐 8–16、可配代理 [H7]；更新日志（2026）仍有“失败重试其他下载源”“自动选择并发数”“CurseForge 请求失败重试+完整性校验缓存复用”“允许第三方修改 BMCLAPI 源/自建源”“移除已失效 MCBBS 源与鸣谢” [H8][H5]。下载源多但**可解释、可替换、失败会回退**。
   - 分发：官网/GitHub/CNB Releases [H1]；exe 文件 SHA-256 列出 [H2]。未发现广告/捆绑；靠社区与赞助。许可证为 GPLv3 附加名称/版权保留条款，仍是 OSI 开源 [H1]。

8. **社区真实评价**
   - 正向（可观察，不等于评分）：更新日志大量条目来自具体 issue/PR 与用户抱怨，空态/提示/切换/动画都在改，说明社区反馈闭环快；2026-12-09 仍有预发布，开发活跃 [H8][H2]。
   - 痛点/风险信号：历史高频问题如 Java 11 支持（#509，87 评论，2019）、Notch 皮肤 3D 错误（#1641，78 评论，2022）均显示配置/兼容性长尾 [H9]。更新日志暴露的高影响缺陷多数已修复：取消整合包更新可能删原包、OOM 后假死无提示、模组列表检查错实例、Yggdrasil 令牌重新验证缺失、微软登录错误提示未购、高分辨率模糊等 [H8]。结论：**HMCL 的“好用”是持续修边界态修出来的，不是功能清单堆出来的。**

---

### 1.3 Prism Launcher — 实例即产品，极客自由与 QoL 的长跑

1. **定位、用户与原则**
   - [事实] GPLv3、C++/Qt；由 PolyMC fork，而 PolyMC 又 fork 自 MultiMC；官网自述“免费开源，可管多账号和多实例，每个实例有各自 mods/资源包”，强调“user-freedom”和持续加新功能 [R1][R11]。用户是愿意理解 Java、版本、模组的 modded 玩家与开源拥趸。
   - [推断] 核心原则：**实例是一等对象；默认稳定，细节可拆；自由不仅指免费，也包括便携、跨平台发行、不受某家内容平台绑定。**

2. **首次启动/引导、账号与离线**
   - [事实] 安装后首次进入 **Java Wizard**，官方建议新用户同时启用 Autodetect 与 Auto-download Java，以免每个实例手动设路径 [R5]。
   - [事实] 账号入口是主窗口 Accounts 按钮/菜单；12.0.0 增加“Launch As”子菜单与“Manage Skins” [R13]。`develop` 分支 `AccountListPage.cpp` 文案：必须先添加拥有 Minecraft 的 Microsoft 账号，才能添加离线账号；没配置 Microsoft Auth client ID 时 Add Microsoft 按钮隐藏并提示 [R14]。——**离线账号存在，但绑定在“已购游戏的正版账号”之后**。该文件为 develop、非 12.0.0 tag，仅证明该分支 UI 约束。
   - [事实] 登录长尾痛苦：#2302 “Microsoft login issue” 自 2024-04-12 开放至今，92 评论、19 个 +1（取数 2026-12-23）[R15a]。无正式 onboarding 向导证据；Java Wizard 承担环境引导。

3. **信息架构与导航**
   - [事实] 主窗口中心是实例网格/列表，顶部 Add Instance；实例右键→Edit 进入编辑菜单；编辑内有 Version/Mods/Java/Settings/Worlds/Notes/Screenshots 等页签（Wiki 导航与文档）。全局 Settings：Launcher〔Folders、Mods 元数据开关、User Interface（实例排序、Icon/Color Theme、背景 Cat、菜单栏或工具栏）、Console（何时显示日志窗、历史长度、字体字号）〕、Java 等 [R2][R9]。
   - [事实] 12.0.0 支持多个实例目录、创建时可选目录、按总游玩时间排序、分组可选图标、实例窗加重启按钮 [R13]。实例、Java、主题、日志四个控制面边界清楚。

4. **关键旅程逐步复盘**
   - **装游戏/建实例**：Add Instance（或空区右键）→选 Minecraft 版本和 modloader；整合包则在左侧选平台：Import、ATLauncher、CurseForge、FTB Legacy、FTB App Import、Modrinth、Technic [R2][R3]。
   - **装 Mod/整合包**：Edit→Version 选加载器→Mods→Download Mods→选 Modrinth/CurseForge→搜索/筛选→逐项“Select mod for download”→OK 后下载队列 [R4]。CurseForge 页提示：部分整合包需通过浏览器下载某些组件 [R12]——这是平台分发限制在 UI 里的诚实体现。
   - **启动与运行反馈**：实例窗口/主窗启动，12.0 实例窗可 Restart [R13]。Console 页可设置日志窗何时出现、历史条数、字体 [R9]。新版本在仅标题上显示已启用 Mod 数、Mod 依赖 tooltip、加载器冲突提示 [R13]。
   - **更新/修复**：Mod 更新可锁单个 Mod、按发布渠道过滤、批量选择；整合包更新增加确认对话框；`modrinth://modpack` 链接可导入；模板文件夹在新建时默认勾选（可关）[R13][R6]。修复没有“一键 Repair”证据；Wiki 将常见 Forge/zlib-ng/java/IPv6/CVE 兼容原因写成可执行条目 [R10]。实例复制可作为实验前的安全副本：可选保留游玩时长、saves、options、资源包、截图、光影、服务器、Mod，支持 symlink/hardlink，以及 ReFS 等文件系统的 CoW 克隆 [R7]。

5. **进度、错误反馈、可恢复性**
   - [事实] 12.0.0 主题是 QoL，明确新增：安装加载器冲突提示、更新整合包确认、Mod 更新锁/渠道过滤、启用 Mod 数标题、实例重启、双击编辑/双击加入世界、批量选择更新资源、依赖 tooltip [R13]。这些本质是在补“可解释与防误操作”。
   - [事实] 模板默认覆盖实例内已存在的同名文件；文档直接警告若模板放了大会占双份空间，建议小文件或 symlink [R6]。**官方把可恢复性工具的副作用写在台面上。**
   - [事实] 日志/控制台可调可限长；旧系统支持到哪个版本在 troubleshooting 明确列出（Win7/8.1 最后 7.2 Qt5；macOS 各版本最后支持）[R10]。

6. **视觉、信息密度、定制与可访问性**
   - [事实] 主题生态成熟：社区主题 zip（`theme.json`+`themeStyle.css`）、图标包；内置可选 Icon Theme/Color Theme/Background Cat；设置里可关 Cat（12.0 新增）[R8][R9][R13]。控制台字体/字号可调 [R9]；`portable.txt` 可切换便携安装 [R10]；界面多语言由 Weblate 翻译 [R1]。
   - [推断] 默认信息密度偏高：主窗仍是桌面列表+右键菜单+多页签编辑，适合鼠标键盘老手；文档截图显示深/浅色主题。无 WCAG/屏幕阅读器结论，未实测。

7. **生态与信任**
   - [事实] 浏览器级平台广度：整合包可逛 ATLauncher、CurseForge、FTB（含 FTB App 导入）、Modrinth、Technic、本地 zip/mrpack [R3]；Mod 下载 Modrinth+CurseForge [R4]；有 `modrinth://modpack` 协议 [R13]。这是“广覆盖+保留各平台原生规则”的折中；不是所有包都能完全无浏览器安装 [R12]。
   - [事实] Windows 分发透明度：troubleshooting 明说 Prism **尚未购买代码签名**，所以 Windows SmartScreen 属“normal behaviour”；只有舒适且信任才点 More info→Run anyway [R10]。官方用开源可审计性做信任替代，但这是转化漏斗的硬摩擦。
   - [事实] 治理事件被写进 FAQ：2022-10-17 Lenny McLennington 在 PolyMC 仓库单方面删行为准则、移除维护者，项目称“hostile takeover”，于是 fork Prism；并建议用户迁移 [R11]。更新经应用内更新按钮或下载页 [R13]。无内置广告证据。

8. **社区真实评价（以 issue 反应为可量化信号）**
   - 好评/认可信号：12.0.0 发布说明称“third major release of 2026”，新增了长期呼唤的模板与逐 Mod 锁更新；社区主题/翻译持续活跃 [R13][R8]。
   - 痛点（开放需求，不代表 bug）：Microsoft 登录 #2302（92 评论，+1=19）[R15a]；Mod 文件夹分类 #154（2022-10-20，+1=49，41 评论）[R15b]；共享 resourcepacks/shaderpacks/symlink #38（2022-10-18，+1=49，41 评论）[R15c]；同实例多进程 #250（2022-10-23，+1=40）[R15d]；默认沙箱 #1146（2023-10-11，+1=25）[R15e]；手动加 Mod 与整合包 Mod 可视分离 #1703（2023-10-11，+1=23）[R15f]。这些显示用户既依赖其自由，也要求更高组织性、隔离与安全。

---

### 1.4 Modrinth App — 内容平台的“自家生态闭环”样板

1. **定位、用户与原则**
   - [事实] 官网 Beta Release 自称“unique, open source launcher… play your favorite mods, and keep them up to date, all in one neat little package”；页面卖点：Mod 一键安装/卸载/更新、Modpack 分享、活动监视器、Performat；来源 `modrinth/code` monorepo [M1][M2]。目标：Modrinth 内容消费者、想少碰文件系统的 modded 玩家、社交/服务器用户。
   - [推断] 核心原则：**内容目录与运行实例同一产品闭环**；以“已安装 Mod 列表、版本、操作”做主页级界面，降低 Mod 管理的认知负担。

2. **首次启动/引导、账号与离线**
   - [事实] 账号登录为 Microsoft/Minecraft：官方帮助解释 access token 用于向认证服务器证明拥有游戏，会过期、会 Invalid session；同类问题包括 Xbox 账号选错、登录失败 [M10][M3]。`invalid session` 帮助还提到登出 Minecraft 账号重登与删 `minecraft_auth.json` [M10]。——账号流程是正版登录，不是以社区账号替代游戏许可。
   - [事实] 未在官方帮助目录找到“离线账号/离线模式”文章；不提供自己创建的离线档案的证据不足，**标未验证**。可以推断其单人离线容错不如 HMCL/ATL/GD 显式。首次启动无逐步 onboarding 文档；Windows 上 App 以 WebView2 为专用浏览器组件，运行时损坏会导致 **app 不启动** [M11]。

3. **信息架构与导航**
   - [事实] Release 0.25.0 明确出现的页面/区域：**Library**（实例库；空态带 New instance，支持排序方向、Cloud 实例批量装）、**Discover**（可带版本选择安装）、**实例页**（Play 附近三圆点→Open folder；Content 页）、**实例设置**（Installation、Troubleshooting）、**Skins**、**Screenshots**、**Social settings/好友侧栏** [M2][M3]。
   - [事实] 实例 Content 页把 Mods/资源包/数据包/光影拆成独立页签；Vanilla 实例只显示资源包和数据包；各页签搜索/筛选/排序独立记忆；支持自定义分组（拖放、重命名、折叠、重排），“Update all”跨全部页签生效；高亮 Ctrl/Cmd 多选 [M2]。这是“内容管理器”思路而非文件管理器。

4. **关键旅程逐步复盘**
   - **装游戏/建实例**：Library 空态直接 New instance；Discover/项目页安装可下拉“Choose version”后选指定版本 [M2]；官方帮助列有 Java installations；版本/加载器可改：实例设置→Installation [M4a]。具体创建向导字段未见，标未取证。
   - **装 Mod/整合包**：从 Modrinth 页面安装；实例内 Content 页按类型浏览、分组、批量更新；`.mrpack` 可用 Modrinth 网站发布（需审核/权限）或通过 Google Drive 等直接分享（但朋友必须手动更新、无自动升级）[M6]。
   - **Modpack 的锁定模型**：从 Modrinth 安装的整合包“paired and locked”只允许包含该整合包的内容；要加自己的内容须 **Unlink instance**，代价是失去自动更新与版本切换 [M6a]；Repair 在实例选项→Installation→Repair，可能耗时 [M4]。设计上明确“可复现整合包”与“自由改造实例”两种状态。
   - **启动与运行反馈**：Play 按钮；Modrinth 帮助里的崩溃排查是“Update all→确认版本/加载器匹配→读 crash logs（Mixin 等）→二分禁用 Mod” [M5]；0.25.0 增 Troubleshooting 页、Copy content list、Export debug info（日志、崩溃、配置、内容清单；账号/IP/用户名/密码脱敏）[M2]。
   - **更新/修复**：Update all 跨 tabs；“Unlink”切断托管更新；Repair 重装实例依赖；网络错误可降 Maximum concurrent downloads [M9]；令牌问题可重登/清 auth 缓存 [M10]。0.25.1 修“删除实例后实例设置不关闭” [M2]。

5. **进度、错误、可恢复性**
   - [事实] 0.25.0 的 Troubleshooting 工具是本轮所有产品里最系统的一手“可支持性”设计：一键复制内容清单到 paste.modrinth.com（也可复制为项目名/文件名/链接）与本地 debug zip 并存；导出自动脱敏 [M2]。这降低“用户只发一张模糊截图”的沟通成本。
   - [事实] 仍有让用户手工做文件手术的恢复：invalid session 需退出重登，甚至删除 `minecraft_auth.json`（帮助承认是 0.7.0+ bug，调查中）[M10]；说明自动化恢复缺口。Repair/Unlink/export 均在 Instance options→Installation，入口合理但文档型帮助很长。
   - [推断] Content 的分组、空白态、记忆排序、Update all 是留存细节；对新手最大的风险是“锁定/解链”概念不清，需确认与后果说明。

6. **视觉、信息密度、定制与可访问性**
   - [事实] 2026 官方页与截图（home-2026/instance-2026）展示暗色、图标化的内容表格：Installed mods 表列 Name/Version/Actions；设计强调 performance、全程动效（Discover 过渡）[M1][M2]。分组/排序/文件列、可搜 Skins 是内容密集但结构化的路线。
   - [事实] 可定制性主要是“信息组织”（自定义分组、Group by 环境/自定义、每页签独立筛选）；未取得主题商城/深度皮肤/高对比/屏幕阅读器文档证据，**不把网站主题当 App 主题**。App 自身跨平台 UI 性能投诉见下（尤其 Linux）。
   - [事实] 0.25.1 release 注明 Updated analytics，另有 Social Activity status；隐私上导出 debug info 明确脱敏，但 analytics 范围未读隐私政策不展开 [M2]。

7. **生态与信任**
   - [事实] 深度绑定 Modrinth：mods/resource packs/data packs/shaders/modpacks、Modrinth Hosting、社交、云 Library；并非 CurseForge 同权浏览器。社区 issue #349 “import modpacks from curseforge” 于 2023-07-20 提出，已关闭；#2850 “Tiles or grid feature to view mods and library (Curseforge feature)” 2024-10-22 仍开（+1=3）[M12a][M12b]。跨平台导入有痕迹，但不应宣称支持 CurseForge 浏览/更新。
   - [事实] 开源 monorepo；Windows 依赖 WebView2 既有优点（系统共用）也有单点故障（被误删 WebView2 文件、运行时安装损坏→App 不启动；官方支持文章承认很多用户把 WebView2 与 Edge 浏览器混淆并误删）[M11]。这不是 Modrinth 独有，是所有 WebView2 宿主的产品风险。
   - 更新：GitHub Releases 自更新；无广告证据；变现侧为 Modrinth+、Hosting（非本任务重点）。社区报告 GitHub API 429（例 Modrinth 集成）与下载并发/网络问题 [M9]，可信恢复仍依赖网络与官方服务。

8. **社区真实评价**
   - 正向信号：发布节奏快（0.25.0 12-18、0.25.1 12-21）；官方 release 逐项面向内容管理细节，几乎每条都是用户工作流；debug 工具受到重视 [M2]。
   - 痛点：#3057 “[MEGA-ISSUE] Linux-specific performance, graphical, or crashing issues” 自 2024-12-24 开放，190 评论、+1=105（本批样本最高）[M12c]；#1216 Linux 启动器卡顿且单核 100%（2024-06-06，+1=21，已关闭）[M12d]；#2850 想要列表/网格视图 [M12b]；帮助仍保留清缓存文件步骤 [M10]。这些说明其“现代体验”主要成立在主流桌面与官方服务健康时，长尾平台与帐号恢复仍欠账。

---

### 1.5 Minecraft 官方启动器 — 全家桶中枢：品牌与低门槛，但不是模组工作台

1. **定位、用户与原则**
   - [事实] 官方下载页 FAQ：“Minecraft Launcher is your hub for accessing all of your favorite Minecraft games on PC… download new versions, access multiplayer servers, manage profile, get mod support…”；功能列“Play all your Minecraft games / Launch Mojang Studio Games / Game updates and Snapshots / 1-Click Quickplay / Settings and Features… / Manage profile… / News & Promotions / Purchase games”[O1]。Minecraft Wiki：Java/Bedrock/Dungeons/Dungeons II/Legends 的 PC 入口，Windows/macOS/Linux，但 Bedrock/Dungeons/Legends 仅 Windows [O2]。
   - [推断] 核心原则：**第一方账号与内容、默认安全与低配置、用统一品牌聚合游戏**；目标是从未装过 Mod 的广大玩家与 Bedrock 用户，而非 Modrinth/Prism 的极客核心。

2. **首次启动/引导、账号与离线**
   - [事实] Wiki：初始登录页必须用既有 Microsoft 账号登录，无则点链接新建；后续可在 Settings 登录 [O2]。官方帮助目录包含“The Minecraft Launcher Crashes on Sign In”“Can’t Connect to Minecraft Services Error After Sign in on Minecraft Launcher”[O1]——登录崩溃/连接是官方都专门出文章的常见问题。
   - [事实] 离线：Wiki 称断网时 Java/Bedrock 可离线运行，但仅当游戏已下载过 [O2]。微软账号是硬门槛，没有官方第三方/authlib 或离线档案入口的文档证据。多账号：Wiki 说多账号保存仅 Linux/macOS，Windows 仅当前账号 [O2]（社区维护 wiki，标记为二手但具体）。

3. **信息架构与导航**
   - [事实] Wiki：Home 有 Play 按钮+游戏/安装项下拉+Quick Play 链接；Minecoin 余额、Bedrock Inbox、新闻/推广；左上 Xbox gamertag 下拉（Help/Manage profile/账号切换/Log out）。Java Edition：**Play、Installations、Realms、Skins、Patch notes** 五页签；Bedrock：**Play、Realms、Creator Tools、Marketplace Pass、FAQ、Installation、Patch notes**（不支持平台隐藏 Installation）。Play 左侧按最近游玩排序安装项、右侧用户名、下方 minecraft.net 新闻；还展示最新 release/snapshot [O2]。
   - [推断] 信息架构是“按游戏分域再按任务分页”，首页偏营销/聚合；与第三方启动器把下载/实例管理做核心不同，官方把 Installing 放在 Installations，Mod 无第一方内容中心。

4. **关键旅程逐步复盘**
   - **装游戏**：官方 FAQ：通过 Microsoft Store 或页顶 Download Launcher；安装/重装都走 Store [O1]。Java 的 Play 按钮可下载并启动，无资格时显示 Buy Now [O2]。
   - **新建安装项/加载器**：Installations 新建/编辑安装项可改 Icon（128×128 PNG）、Name、Version（含旧 release/snapshot 开关）、Game directory、Resolution、Java executable（默认内嵌运行时）、JVM arguments；默认有 Latest release/Latest snapshot；可编辑/复制/删除，也有 Server jar 下载按钮 [O2]。**官方文档没有“内置 Forge/Fabric/NeoForge 一键安装器”的证据；它只列出版物版本与 Modded 筛选。** 对普通玩家意味着 Java 模组加载器仍需外部工具/整合包安装器完成（推断）。
   - **装 Mod/整合包**：无第一方 CurseForge/Modrinth/FTB 浏览/依赖解析证据；Quick Play 用于快捷直达世界/服务器，不是内容管理 [O1][O2]。
   - **启动/运行反馈**：Play；Java 可在程序运行时再点 Play 启动多实例 [O2]；Quick Play 通过快捷方式直达特定世界/服务器（官方帮助文章存在，页面 JS 渲染未取正文）[O1]。实际进度条、崩溃分析、日志导出未取证。
   - **更新/修复**：官方 FAQ：启动时应自动更新；若未更新去 Windows Store→Library 更新；打不开则检查更新或联系支持；重装用 Store [O1]。无实例级 Repair/回滚证据；恢复是 Store 重装路线 [O1][O2]。旧版本可在 Settings 开历史版本，Wiki 建议旧版单独目录并备份存档 [O2]。

5. **进度、错误反馈、可恢复性**
   - [事实] 官方支持页确认问题域：安装疑难、Quick Play、登录后连不上 Minecraft 服务、登录即崩溃 [O1]。这些标题本身说明官方产品也需要可解释错误与安装修复；但本轮因 help 正文客户端渲染，未取证具体修复步骤，不编造。
   - [推断] 用户自主恢复能力弱于第三方：安装位置/更新通道被 Store 绑定、无 Repack/Repair 文档；优点是统一官方渠道、无需用户选源。若 Store 更新延迟，官方 FAQ 也只给“检查更新/联系支持”[O1]。

6. **视觉、信息密度、定制与可访问性**
   - [事实] 官方下载页列“Settings and Features — Update language, accessibility, features, Quick Play, and more”[O1]，说明官方将语言与无障碍收进统一设置；Wiki 描述 Home 有推广/新闻、Bedrock 可播更新音乐、“可能有广告与礼物购买”[O2]；Java 可管 Skins、Patch notes、旧版开关。Launcher 自身的主题/字号/屏幕阅读器支持未取证。
   - [推断] 视觉以品牌 key art + 大 Play 按钮 + 推广卡片为主，信息密度低到中，适合休闲/首次玩家；定制上限低（换 skin、自定义安装图标/版本等），不鼓励深度改造。

7. **生态与信任**
   - [事实] 第一方分发：Microsoft Store/官方下载、自动更新、官方 Mojang 版本清单（我们取到 latest release `26.4.1`，2026-12-17）[O1][O3]。官方身份=最高信任基线、账号一站式；代价是账号锁定、无第三方登录、平台/商店依赖。
   - [事实] 推广/商业化：Home 含 News & Promotions、Purchase games、Minecoin 余额 [O1][O2]；Bedrock 可能有广告 [O2]。不提供 Java 模组生态互操作；无证据表明官方会捆绑 CurseForge/Overwolf 等第三方。对“模组启动器”竞争者而言，它不是直接替代品而是官方安装/正版渠道基线（推断）。

8. **社区真实评价（证据较弱）**
   - 公开的官方帮助标题（登录崩溃、服务连接失败、安装与 Quick Play 故障）代表官方承认的痛点域 [O1]。Reddit/论坛样本本轮未取得，无法给出定量好评/差评；不把“用户最多”或“官方”当体验最好。可确认的优点是官方来源、统一更新、自动 Java/Quick Play/无障碍入口；短板是离线限制、Windows 多账号限制与无内置模组工作台 [O2][O1][推断]。

---

### 1.6 BakaXL — “笨蛋广场 + 社交联机”的差异化，也是 WebView 迁移中的近景样本

1. **定位、用户与原则**
   - [事实] 门户 README：BakaXL **并非全部开源**，仓库只放公开内容；路线图 BakaXL 1.x/2.x EOL，3.0 仅安全维护，4.0 抢先体验；帮助文档由社区维护，本地化走 translate.Baka.zone [B1][B3]。面向中文玩家，尤其重视社区、主题、社交/联机者。
   - [推断] 核心原则是**“启动器不止启动：内容广场、好友大厅、离线皮肤共享与主题扮演留存层”**；这解释了它如何在没有跨平台/大而全功能下建立差异。

2. **首次启动/引导、账号与离线**（以 v3 手册为主，v4 文档尚早期）
   - [事实] v3 手册：`本体设置→账户与档案→新增一个档案` 可选 **离线、Mojang、Microsoft、第三方 Authlib-Injector** 四种；Mojang 登录为历史项，现应仅作文档记录 [B3]。BakaXL Account 是另建的社区账号，用于领域/好友/大厅/皮肤共享；可不登 BakaXL Account 本地游玩 [B3]。
   - [事实] Java：建议本体内自动选；未装时直接启动游戏会自动下载并安装 Java；也可在设置获取 Java 8/17；每核心高级设置可单独指定 [B3]。v4 文档要求 Windows 10+ 装 Edge Chromium/WebView2，macOS 10.15+，Linux webkit2gtk 4.0；Win7/8 不完整支持 [B6]。v4 首页/引导细节未取，标未验证。

3. **信息架构与导航**
   - [事实] v3：主界面中央五边形按钮=安装新核心；“启动游戏”滑块右拖=选择核心/添加核心或整合包；左下头像或“开始”菜单→领域/联机大厅；**笨蛋广场**另有主界面，含 Minecraft 本体下载、Mod/整合包/主题浏览下载；本体设置分账户与档案、Java 与内存、下载、个性化、游戏目录、预览体验计划等；核心详细设置含 Mods/高级核心设置 [B3]。
   - [推断] 信息密度高且入口混合（主页、广场、设置、领域、开始菜单）；对重度用户强，对新手需要引导；issue #918 的标题也指向缩放/引导。

4. **关键旅程逐步复盘**（v3 手册）
   - **装游戏**：设置→下载→中国大陆下载源加速开（默认 128 线程）；主页五边形或笨蛋广场“Minecraft 本体下载”→选版本→可选 Mod 加载器→可选 OptiFine→开始安装 [B3]。
   - **建核心/装 Mod/整合包**：笨蛋广场搜索 Mod→介绍页→下载→过滤器选版本→点版本选目标核心自动入 mods（点右侧箭头可自选保存位置）；或核心详细设置→Mods→打开文件夹手动 [B3]。整合包：笨蛋广场搜索→获取→选版本→下载，自动装到启动器目录 `.minecraft`；本地包：右拖启动滑块→添加新核心或整合包→导入，支持 MCBBS/Modrinth/CurseForge 与多数自带启动器的传统包，**但仅最新 MCBBS v2.0，不支持 2021-08-18 前 HMCL 等导出的旧规范** [B3]。
   - **启动**：右拖“启动游戏”滑块选核心→点击启动→多档案时选档案→自动启动 [B3]。
   - **更新/修复**：联网即检查，**有更新必须更新才能继续用**；可断网绕过（官方不推荐）；无限更新 bug 可去 Jenkins 取 Parrot 构建手动修；预览通道 Parrot（代码变动即推）/Pigeon（周五固定）[B3]。v4 文档另列“无限弹窗提醒更新，删除 `.config/.BakaXL/instance/bunny.safe` 再启动”与 Linux NVIDIA 驱动 FD 泄漏时自动重建 WebView 渲染进程的保护 [B5]。无独立实例修复证据。

5. **进度、错误反馈、可恢复性**
   - [事实] v3 下载开启线程数与大陆镜像；大厅失败时在玩家列表显示状态，运行日志作为诊断手段 [B3]。v4 主动检测渲染进程健康并提示驱动问题 [B5]——在同类 WebView2 宿主里算积极可观测性。
   - [事实] 强制更新与无限更新循环是明显反模式（见 §3）；恢复靠 Jenkins 或删 `.safe` 文件，非产品内“回滚旧版”按钮 [B3][B5]。取消/重试细节未取证。

6. **视觉、信息密度、定制与可访问性**
   - [事实] 主题包 `.BakaSkin`：本体设置→个性化→打开主题文件夹放入主题→回启动器查看列表；可在笨蛋广场浏览/下载/投稿，上传通过 open.baka.zone；个人化设置可打包成主题 [B3]。v4 文档截图提到“活动面板”带渲染进程健康提示与 FD 用量 [B5]。
   - [推断] 视觉走社区/二次元“笨蛋”人格化路线，重主题与表达；但这本质是品牌推断，未做截图评估。无障碍未取证；v4 用 WebView 后字号/缩放/键盘依赖 Web 实现，issue #918 的“界面缩放以及用户引导提案”（2026-10-31，已关闭，12 评论）[B7a] 表明至少有公开反馈。

7. **生态与信任**
   - [事实] 自建 BakaPlaza 内容、BakaXL Account、Network 好友/大厅（Octo 章鱼网络提供大厅服务）、离线皮肤共享、Bilibili/社区运营 [B3]。可导入 Modrinth/CurseForge 整合包，但内容核心是自家广场。主要版本闭源、仅门户公开；最新 4.0.4 是 GitHub release [B1][B2]。收入为爱发电赞助 + Insider 标识/群 [B3]。未见广告/捆绑证据。
   - [事实] 强制更新对安全有利（用户不滞留旧漏洞），但对离线/弱网/老机器极不友好；v4 早期预览文档明说“请勿作为主要游戏启动器”，但仍以 4.0.4 发布并推新 UI [B5][B2]。老用户处于“3 仅安全维护、4 尚不成熟”的过渡期（推断风险）。

8. **社区真实评价**
   - 正向：主题广场/Network/笨蛋广场是明确差异化，且官方社区维护文档、开放翻译/投稿体现参与感 [B1][B3]。
   - 痛点：#918 用户以“现在的界面糟透了”为戏称标题提出界面缩放与用户引导提案（12 评论，已关）[B7a]；#845 v4 启动其他启动器创建的实例时会“增加实例”（2026-06-23，已关，12 评论）[B7b]，提示跨启动器实例发现/去重的兼容痛点；历史 #567 Forge/Fabric 启动即崩、#439 安装异常等（均已关）[B7c]。没有系统好评率；这些只作方向性信号。

---

### 1.7 GDLauncher（Carbon）— “一键开玩 + 双平台 + 云分享”，商业模式与许可最值得研究

1. **定位、用户与原则**
   - [事实] 官网：“The Free Modded Minecraft Launcher… one click from CurseForge and Modrinth… manages Java, dependencies, updates automatically. Free, with no overlay or premium tier.” 卖点：双平台同搜、一键整合包、云实例分享码、无限实例分组/复制/导入、内置服务器、比较表打“Modern UI/自动更新” [G1]。Docs 自述自动 Java、多账号、Potato PC Mode（低配机）、导入/导出 [G2]。目标：modded 新手、想和朋友共享配置的群体。
   - [推断] 核心原则：**把无聊的事自动化，让玩家只按 Play**；用云分享/服务器管理等增值功能差异化于 Prism 的极客工具路线。

2. **首次启动/引导、账号与离线**
   - [事实] Docs：需要至少一个登录的 Microsoft 账号才能玩；GDL 账号可选（邮箱+显示名+friend code），用于云分享、资料编辑、显示名历史；账户页在 Settings→Accounts 上方 GDL 卡片、下方 Microsoft 表格（Active/Username/Type/Status/UUID/Actions）；状态 ok/expired/refreshing/invalid，Active 列点选切换，删除唯一微软账号会退出登录；GDL 账号删除有 7 天冷静期可取消 [G4]。
   - [事实] 离线（官方文档，未实测）：已安装实例+缓存令牌通常可离线进单人；过期时弹 **Account Expired** 模态，两按钮 **Launch anyway**（缓存令牌，适合单人）/**Back to login**（需网络）；多人要有效令牌；任何下载/新装/GDL 云功能离线失败，在创建模态或 Tasks 面板显示失败 [G3]。这套“按依赖拆开讲清楚”的离线文档是八家中最好的之一（推断）。
   - 首次引导未取得专门文章；Java 由自动 Java Manager 负责 [G2]。

3. **信息架构与导航**
   - [事实] 官方资料确认的概念/页面：Instances（可分组/复制/导入）、Addons（可加 Mod）、Modpacks、Tasks 面板、Settings→Accounts、实例右键 Share、Servers（建/管服）、Troubleshooting/Auth Errors 文档、版本/实例锁定/Locked Modpack Instances [G1][G2][G3][G4]。Carbon 重新设计 UI/UX，保留旧版 look & feel，对外观未给完整控件清单 [G5]。
   - [推断] 以实例卡片/列表为主、内容发现与服务管理并列（服务器是同类中少见的并入主启动器范围）。

4. **关键旅程逐步复盘**
   - **装游戏/建实例/加载器**：支持任意 MC 版本与 Forge/Fabric/Quilt/NeoForge；可在同一搜索装 CurseForge/Modrinth 资源；自动 Java [G1][G2][G5]。
   - **装 Mod/整合包**：官网：从任一平台选包点 install，自动处理依赖、加载器、Java，并行下载 [G1]；Carbon 的 Modpack Updater 可换版本并给“精确变更日志（precise changelog of applied changes）”[G5]；导出 `.gdlpack`/`.zip`/`.mrpack`，导入覆盖旧 GDLauncher/MultiMC/ATLauncher/Prism/Technic/FTB/CurseForge App/Modrinth App（WIP）；“Locked Modpack Instances”专文（仅目录证据，正文未读，不断言锁定规则）[G2][G5]。
   - **启动/反馈**：未取得 Play 周边/游戏日志界面细节；Tasks 面板确认存在 [G3]；有内置服务器管理，含实时控制台/CPU/内存监控、白名单/OP/BAN、从两平台装服务器 Mod（官网营销）[G1]。
   - **更新/修复**：内置 auto updater（README/docs）[G2][G7]；整合包换版本；Troubleshooting 与 Authentication Errors 专页 [G2]；离线失败在模态/Tasks 显示 [G3]。未取得一键实例 Repair 文档。

5. **进度、错误反馈、可恢复性**
   - [事实] 状态可见性佳：账户四态、Tokens 主动提前刷新（文档称 MC token 约 24h、提前约 12h 在线刷新；Microsoft OAuth access 约1h），过期弹窗两选项；刷新 token 被服务器吊销时明确需重新认证 [G3][G4]。——把“为什么失败/还能做什么”写进 UI 与文档。
   - [事实] 可逆性：GDL 账号删除 7 天冷静期；移除微软账号若正绑定 GDL 会二次确认 [G4]。旧版官方自己评价“average at best, somewhat buggy, heavy…”，并称因极高数量 game-breaking bugs 建议尽快换 Carbon [G5][G6]——老版可恢复性口碑差是官方自述。
   - 本轮未取得 Tasks 进度细化、暂停/重试/断点续传证据，标未验证。

6. **视觉、信息密度、定制与可访问性**
   - [事实] Carbon 是“ground up”重写并完全重设计 UI/UX，更 modern、user-friendly，同时保留旧版 look & feel；强调 Potato PC Mode、翻译第一等公民（2022 博客计划英德意日法，后续 Crowdin 文件可见）[G5][G6][G7]。官网图展示 modpack 管理界面 [G1]。
   - [推断] 视觉偏现代 Web 面板（Electron+SolidJS，Rust core），信息密度中等、强调运营化卡片与一键动作。主题、高对比、屏幕阅读器未取证，不评价。

7. **生态与信任：本报告最重要的商业案例**
   - [事实] 2022-11-01 官方博客：与 **CurseForge/Overwolf** 合作；Carbon 可用其 API 含 opted-out Mod；明确将引入**非侵入式广告**，并计划付费订阅以去广告/解锁非必需功能；收入用于开发者、作者、基础设施；称 GDL 将保持独立、不依赖 Overwolf App、不归 Overwolf 所有；数据用于改进产品可 opt-out [G6]。
   - [事实] 2026 官网改为“Free, with no overlay or premium tier”，并把“自动 Mod/整合包更新、现代 UI”等作卖点；未见广告说明 [G1]。GitHub #332 “Option to remove ads?” 2024-04-16 起仍开，16 评论、+1=2 [G9a]。**当前到底是否还展示广告、付费档是否存在，官方信号不一致，本次未安装实测，标待核实。**
   - [事实] 许可：旧 GD 仓 GPL-3.0，已归档；Carbon 仓库 GitHub API 许可证 `NOASSERTION`；2022 博客明确拟用自定义 EULA（允许个人使用/贡献，禁止商用/再分发），资产 All Rights Reserved、翻译 CC0 [G8][G10][G6]。这是“源码可见”而非等价于 GPL 开源，宣传时应避免混淆。
   - [事实] 合作背景：博客称 CurseForge 被 Overwolf 收购后允许 Mod 退出第三方，社区 modded 体验变差，尤其 Linux；GDL 以合作换取 API 与资金 [G6]。这说明内容平台条款会直接决定启动器功能与用户信任（Prism 的 CurseForge 浏览器回退也是另一侧证据 [R12]）。

8. **社区真实评价**
   - 正向：官网引用 Discord 社区评价（vendor-selected）：自动 Java、实例隔离、换启动器后不再回到 Prism/Technic/CurseForge、对“noob friend”友好、Linux 可用等 [G1]。属于官方精选证言，**不是独立抽样**。
   - 痛点：广告去留 #332 [G9a]；Modrinth API 429 Too Many Requests（#348，2024-06-28，已关，11 评论）[G9b]；macOS 启动崩溃（#323，17 评论，已关）[G9c]（样本说明不稳定长尾）。旧版被官方承认 buggy、更新不规律 [G6][G5]；Carbon 当前版本状态文档矛盾（见开头）增加用户决策成本 [G5][G7][G1]。

---

### 1.8 ATLauncher — 老牌“整合包平台”的稳态与温和保守

1. **定位、用户与原则**
   - [事实] GPLv3（GitHub API）、Java 桌面，仓库自 2013；README/官网 wiki 定位为 “all in one launcher… installation and management of existing modpacks as well as creation of custom modpacks”[A1][A4a]。目标：偏好 ATLauncher 平台包、CurseForge/Modrinth 包、也想自建整合包/开服的玩家。最新 3.4.43.1（2026-12-15）说明仍是活跃维护的小团队工具 [A2]。
   - [推断] 核心原则：**包为中心 + 明确操作 + 可预期兼容**；不追潮流 UI/社交，重可靠和功能完整。

2. **首次启动/引导、账号与离线**
   - [事实] Windows 安装器向导中选择是否安装 Java（推荐保留）、桌面快捷方式；文档坦承 Edge/SmartScreen 可能因未认证拦安装器，建议看开源源码自行判断后 Keep/Run anyway [A3][A4b]。
   - [事实] 登录：Accounts 页签→“Login With Microsoft”→打开浏览器登录→关闭浏览器返回→底部 account switcher 出现账号；必须拥有 Minecraft Java 账号，不提供 cracked、不支持 Bedrock；删除账号在 Accounts 下拉选择后 Delete，删除后不能再玩任何实例直到重登 [A4c]。
   - [事实] 离线：已登录/已建实例时，实例 Play 按钮右侧下拉可选 **Play Offline**，用于无网或微软登录服务器故障 [A4d]。这与 ATL 强制微软登录看似矛盾但实际实用：许可验证后允许已安装实例降级。未取得离线账号创建证据。

3. **信息架构与导航**
   - [事实] 创建入口为 **Create Pack** 页签（可用于新建普通实例、整合包自定义、服务器）；**Instances** 列出实例，实例有 Play（含下拉离线）、“Add Mods”、“Edit Mods”、Edit Instance；**Packs** 可搜索并浏览 ATLauncher/CurseForge/Modrinth，默认展示 popular；**Accounts** 页；底部 account switcher；**Servers** 列出服务器 [A4d][A4e][A4f][A4g]。设置中有 Mods 默认平台选项 [A4g]。
   - [推断] 是典型“操作型标签页”桌面的信息架构：创建、实例、发现、账号、服务器分立，概念直白、信息密度中等，偏经理人式表单而非营销页面。

4. **关键旅程逐步复盘**
   - **装游戏/建实例**：Create Pack→选 MC 版本→填 name/description→可选 modloader 并选版本→Install→出现在 Instances [A4e]。
   - **整合包**：Packs→搜/按左平台浏览→找到点 New Instance→输入实例名+选包版本→Install→出现在 Instances [A4e]；ATL/CurseForge/Modrinth 三种来源（wiki/README [A1][A4a]）。
   - **装 Mod/资源**：先有带加载器实例→点 Add Mods→左上下拉切换平台、内容类型（Mods/Plugins/Resource Packs/Shader Packs/Worlds）与类别；右上搜索；默认平台可在设置改；官方提醒 CurseForge 搜索可能不准，建议更具体词或切 Modrinth [A4g]。
   - **管理/启动**：Edit Mods 页右键看详情/官网链接，可启用/禁用（禁用不删磁盘）、删除、Check for Updates/Reinstall，或复选批量操作 [A4f]；点击实例 Play；服务器需另建（Create Pack 中 Create Server，或支持服务器导出的整合包）[A4d][A4h]。
   - **更新/修复**：加载器更新：Instances→Edit Instance→Change X Version→列表当前标记 `(Current)`→选新版本→OK；官方提示**可能弄坏 Mod，先备份实例** [A4i]。修改游戏本体/库/启动属性：3.4.43.0 起若 Mojang 定义更新，启动时自动从 Mojang definitions 更新 [A2a]；Mod 可 Check for Updates/Reinstall [A4f]；未取证一键实例修复/回滚。

5. **进度、错误反馈、可恢复性**
   - [事实] 近期 release 修的是系统可靠性：3.4.43.0 修导出实例到 Modrinth 格式卡死、DownloadPool 下大量文件（如 FTB 配置）可能失败、用新 Java 扫描 Mod 时 fracturiser 检查报错 [A2a]；3.4.43.1 修 unzip/Download 某些路径遍历风险并让构建产物 reproducible [A2b]。对安全响应积极。
   - [事实] 可恢复性靠保守操作：禁用 Mod 不删文件（减弱不可逆）、更新提醒备份；官方不夸大支持范围（服务器“并非所有整合包支持”）[A4f][A4i][A4h]。UI 错误/进度证据少，无法确认是否有统一任务中心/自动重试（未验证）。

6. **视觉、信息密度、定制与可访问性**
   - [事实] 官方文档是标准菜单截图：Create Pack/Packs/Instances/Add Mods/Edit Mods/Accounts/底部切换器；未见主题、字号、色板、动效个性化文档 [A4d][A4f][A4g]。
   - [推断] 传统桌面工具外观、以表单/表格/右键为主，信息密度中高、定制弱；没有足够证据评美丑或可访问性。对 Pineglow 的启示主要不在视觉，而在**禁用不删除、默认平台可改、备份提示**。

7. **生态与信任**
   - [事实] 平台广度：自有 ATLauncher 包平台 + CurseForge + Modrinth 内容浏览/安装，并支持 ATL/CF/Modrinth 整合包与从 Modrinth 格式导出（3.4.43.0 修复）[A1][A4e][A4g][A2a]；从官方 API 文档另见自有分享码机制（wiki repo [A4a]）。注意第三方平台的限制会被前台化：CurseForge 搜索不准提示切 Modrinth [A4g]。
   - [事实] 分发透明：GitHub Releases 提供 exe/jar/zip，版本号/日期可查；构建 reproducibility 修复、路径遍历安全修复 [A2][A2b]。广告/捆绑未发现证据；未见主题商店/内容平台强制登录。
   - [事实] Windows 无签名警告直接写在安装文档，并用 GPL 开源可审计回应 [A4b]；这与 Prism 的“未购买签名”是同类转化摩擦。

8. **社区真实评价**
   - 正向：2013 年至今仍活跃；2026-12-15 仍安全修复、11-26 功能更新，体现稳定维护；文档直白、边界说明诚实 [A1][A2][A4a]。
   - 痛点：issue #715 “Program demands interaction with invisible subwindow” 自 2023-01-22 起 open，21 评论，影响屏幕阅读/自动化交互并直指可访问性 [A5a]；#576 ARM 支持自 2022-04-27 open，21 评论 [A5b]；评论最多历史项包含 invisible window 与 ARM，说明其维护节奏/平台覆盖落后于 Prism/HMCL [A5a][A5b]。正面口碑证据弱（缺独立抽样），不把长寿命等同好评。

---

## 2. 横向：设计模式目录（每条含采用者与证据）

| 编号 | 模式 | 机制与取舍 | 采用者与证据 | 对松光的含义 |
|---|---|---|---|---|
| D1 | **实例隔离，默认安全** | 每个实例/档案独立 saves/mods/config；共享 libraries/assets 节省重复 | Prism：每实例独立 mods/resource packs，支持模板共享 options [R1][R6]；ATL：“each instance completely separate”[A4e]；GD：多实例分离/分组 [G1]；HMCL“版本隔离”：各实例独立但需在设置开启，文档承认默认结构会变且新手困惑 [H6][H5]；BakaXL v3 同样解释隔离利弊与 symlink 补救 [B4]；官方 Launcher Installations 每项可选 game directory [O2] | 松光已有独立实例管理；坚持“新实例默认隔离，模板/链接为显式例外”，并在 UI 标明真实路径 |
| D2 | **零决策黄金路径** | 无配置先完成首个成功；能自动则自动 | HMCL：无实例点开始游戏自动装最新正式版并启动 [H4]；Modrinth App：一键装 Mod/包/更新 [M1]；GD：“你只需按 Play”自动 Java/依赖 [G1]；官方：大 Play 按钮 [O2]；ATL Create Pack 默认值简洁 [A4e] | 首屏已有 Hero+灵动岛；补“无实例空态”三步金路径与最强 CTA，保留可改版本 |
| D3 | **环境自检与自动供给** | Java/运行时检测-下载-按版本匹配，避免把环境配置外包给用户 | Prism Java Wizard：新用户同时开 Autodetect+Auto-download [R5]；ATL 安装器安装 Java [A4b]；HMCL 自动选 Java/缺时提示下载/实例级覆盖 [H4]；GD Java Manager [G2]；BakaXL 自动装 Java8/17 [B3]；Modrinth App 有 Java installations 帮助 [M3] | 松光已有 Java 检测/安装；把“Java 推荐值+原因+一键修复”做成与 WebView2 同样的一等启动前检查 |
| D4 | **渐进式披露** | 常用面上只留 1 个主动作；高级项按对象/情境展开 | ATL Play 下拉才显示 Play Offline [A4d]；HMCL 首页三组精简、设置分四组 [H3]；PCL 右键版本进设置 [P4a]；Modrinth：Vanilla 实例仅显示资源包/数据包页签 [M2]；Prism Edit 多页签而不是所有设置塞主窗 [R9] | 松光功能面很宽（统计/皮肤/新闻/AI诊断/主题等）；必须按“新手/常用/高级”分层，否则功能多反成负担 |
| D5 | **任务对象化、可读命名** | 每个异步作业有名称、对象、阶段、可取消/后台/失败重试 | HMCL：任务列表侧栏标签、标题带实例/整合包/文件名、可转后台、取消清理 [H8]；PCL：下载任务不因更新中断（已修）[P2]；Modrinth：Update all 跨 tabs、Maximum concurrent downloads [M2][M9]；BakaXL 下载线程设置 [B3] | 松光已有下载队列+灵动岛下载态；“统一”要扩到安装/修复/更新/备份/导入全部 job，而非只下载 |
| D6 | **可解释错误 + 可脱敏诊断** | 检测→原因→下一步；导出用户能直接发给支持者的材料 | HMCL：新版提示常见错误、崩溃分析规则（Fabric警告/Forge重复/堆不足/Java不兼容）、导出 crash zip、二分法 [H5][H8]；Modrinth：Troubleshooting tab、Copy content list、Export debug info 自动脱敏 [M2]、崩溃排查文档 [M5]；GD Account Expired 两按钮 [G3]；Prism Wiki 症状→命令/版本表 [R10]；PCL 内置帮助与报错自查 [P4] | 松光已有日志/崩溃分析/诊断包；建议统一成一张错误卡与“下一次动作”，并像 Modrinth 明确脱敏范围 |
| D7 | **可逆/可恢复操作** | 可复制、快照、回滚、延迟删除、禁用而非删除 | Prism：实例复制细粒度选项+symlink/hardlink/CoW；模板覆盖风险明示 [R7][R6]；Modrinth：Repair/Unlink 边界写明 [M4][M6a]；ATL：禁用不删 Mod、更新前提示备份 [A4f][A4i]；GD 删除 GDL 账号 7 天可取消 [G4]；PCL 有配置备份说明但敏感项不可跨机 [P4e] | 松光已有恢复入口（recovery）/二分/备份；补“取消更新不损坏原实例”事务保证与用户可见的回滚点 |
| D8 | **身份分层** | 游戏许可（Microsoft）、本地档案、第三方验证、社区账号各司其职 | GD：Microsoft 必要，GDL 可选仅云分享/资料 [G4]；BakaXL：四个游戏档案 + 可选 BakaXL Account [B3]；HMCL：微软/离线/外置并列于账户菜单 [H4]；PCL 可按版本切换登录方式 [P4a]；Prism 离线需先有拥有游戏的 MS 账号 [R14] | 松光已支持离线/微软/Authlib；若加社区/云功能，勿把社区登录变本地游玩前提 |
| D9 | **本地优先、按依赖降级** | 已安装内容可离线启动；联网功能明确失败边界 | GD 离线文档逐项说明可/不可 [G3]；ATL Play Offline [A4d]；官方 Launcher 已下载过可离线（但无离线账号）[O2]；HMCL 离线账户+离线皮肤 [H4]；PCL 离线登录 [P4a]；Modrinth App 离线未证实 | 松光可借 GD 的“分三件事讲离线”：登录许可/下载/社区服务；把缓存元数据、离线启动、更新不阻塞做成可测试场景 |
| D10 | **深度第一生态 + 导入桥** | 对一个内容平台做极致，其他平台用导入/浏览桥补广度 | Modrinth App：自家内容一键化+`.mrpack` [M1][M6]；Prism：六种包来源+zip/mrpack，但 CurseForge 部分组件需浏览器 [R3][R12]；GD：CF+Modrinth 同搜+多启动器导入导出 [G1][G5]；HMCL：CF/Modrinth 内置+现代/CF 整合包；ATL：三平台 [A4a][A4e][A4g]；BakaXL：自家广场+导入 CF/Modrinth/BBS 包 [B3] | 松光已浏览 Modrinth、导入 Modrinth 包；不建议立刻承诺全平台写入/更新；先做可靠导入+来源标签，CurseForge 受条款约束需单独立项 |
| D11 | **社区镜像透明路由** | 大陆加速/镜像按资源域选择，失败回退且可核查 | HMCL：BMCLAPI、并发建议 8–16、失败重试其他源、自动选源、可改第三方源 [H7][H5][H8]；BakaXL：中国大陆下载源加速，默认 128 线程 [B3]；PCL：资源源切换、翻译 MCIM、CurseForge/Modrinth 细节；历史 #3213 选择官方仍请求 MCBBS [P2][P6b] | 松光已有下载源切换/代理；建议在任务详情显示“当前域名/原因/最近探测”，镜像按域名而非全局谎言式切换 |
| D12 | **主题 token 化 + 可关动效/字体** | 定制有边界：数据驱动主题、可读性选项；避免任意可执行自定义 | Prism：theme.json/css+图标包、背景 Cat、控制台字体/字号、可关 Cat [R8][R13][R9]；HMCL：主题色/背景图/字体/动画开关/背景透明度/主题包导入导出 [H7][H8]；BakaXL `.BakaSkin` 可分享 [B3]；PCL 音乐/背景/自定义主页/隐藏主题 [P4e] | 松光已有 Theme Studio 8 色/亮暗成对/导入校验；继续把字号、密度、动效、对比度纳入同一主题/无障碍规范，避免 PCL 式配置散落与 Baka 式缩放抱怨 |
| D13 | **可验证分发链路** | 校验和、签名、可复现构建、内置更新回退 | PCL：发布 SHA 表+更新前 ECDSA 验签+增量失败回退完整包 [P2][H2]；HMCL：exe SHA-256、GPL 可审计、默认 SSL 验证 [H2][P2]；ATL：构建 reproducible、路径遍历安全修复 [A2b]；官方：Store 签名更新 [O1]；反面：Prism/PCL/ATL 的 SmartScreen/杀软体验 [R10][P4f][A4b] | 松光单文件 EXE 自更新必走此路；否则用户“信任成本”会吞掉所有 UI 打磨 |
| D14 | **版本支持与退役政策明示** | 告诉用户旧系统最后一版、旧版是否继续升级、为何不再支持 | Prism Troubleshooting 列出 Win7/8.1/macOS 各最后支持版本 [R10]；PCL：<2.99.0.0 停止推送更新但仍可手动升 [P2]；BakaXL roadmap 标 EOL/仅安全维护/预览 [B1]；GD 旧版归档但下载仍在官网 [G5][G8]；ATL 明说旧 OS 不管 [R10] | 松光只支持 win-x64，应把支持矩阵与旧版更新策略公开成单一来源；避免代码/README/发布说明三套口径 |

---

## 3. 横向：反模式与失败教训（均附证据）

| 编号 | 反模式/失败模式 | 证据案例 | 教训（建议） |
|---|---|---|---|
| X1 | **签名缺位，把安全警告转嫁给用户** | Prism 官方 troubleshooting：尚未购买 Windows 签名，SmartScreen 是“normal”，请用户 Run anyway [R10]；ATL 安装文档教 Edge/SmartScreen “Keep/Run anyway”，以开源源码为信任依据 [A4b]；PCL 官方帮助为 Defender 误报写排除教程，快照版可能被静默删除 [P4f]；PCL issue #689 下载被判“潜在垃圾软件”（2022-12-24，已关）[P6c] | 代码签名、SHA-256、可复现构建、杀软误报申诉是产品功能；**绝不把“关闭/排除安全软件”当默认成功路径**。开源可审计不能替代普通用户需要的签名声誉。 |
| X2 | **强制更新/更新循环阻断使用** | BakaXL v3 官方手册：联网有更新*必须*更新才能用；无限更新 bug 只能去 Jenkins 取构建；v4 文档保留删 `.safe` 解“无限弹窗提醒更新” [B3][B5] | 更新应为可恢复状态机：后台下载、校验、原子切换、失败回退、离线可用；至少给“跳过本次/稍后”与回滚上一可用版，强制安全升级应区分原因和离线边界。 |
| X3 | **非原子变更/取消即破坏** | HMCL 3.17.1 修“取消更新整合包时可能删除原整合包” GP-6593、更新整合包中途退出等 [H8]；PCL 2.99.2 修“更新 PCL 会导致正在下载任务中断”、修“更新 Mod 时切版本覆盖当前列表” [P2]；GD 官方称旧版有大量 game-breaking bugs [G5] | 把 install/update/remove 当事务：临时目录→校验→原子替换→失败保留旧版；取消/断电/切实例都不得损坏原数据。 |
| X4 | **让用户做文件手术恢复登录** | Modrinth 官方帮助仍指导 sign out/in，甚至删除 `caches/metadata/minecraft_auth.json` 解 token 不刷新 bug（0.7.0+），并承认是 App 问题 [M10]；PCL 敏感设置/账号在注册表，跨机不可迁 [P4e]；BakaXL 删 `.safe` [B5] | 提供显式“重置登录会话/修复更新状态/安全模式”按钮，带后果说明与自动备份；令牌可刷新则后台刷新，不能刷新时引导重新登录而非删文件。 |
| X5 | **下载源“名实不符”与静默失败/误报** | PCL #3213 选官方源仍请求 MCBBS（60 评论，已关）[P6b]；#4334 PCL 不能访问 Modrinth 但浏览器正常（80 评论，已关）[P6a]；2.99.1.0 修“检查更新连接失败却提示已是最新版” [P2]；Modrinth 卡顿/单核100% Linux 旧 issue [M12d] | 每个任务记录实际来源与最近失败原因；源切换要按资源域生效并可验证；未知/失败绝不显示成“已是最新/已完成”；对镜像做主动健康探测与回退。 |
| X6 | **登录令牌/账号状态机脆弱** | Prism #2302 Microsoft login issue 开放 2 年+，92 评论 [R15a]；GD 文档详列 expired/invalid/refreshing 状态与提前刷新策略，说明复杂但把 UX 做清 [G4]；HMCL 修微软 OAuth 轮询过频、token 刷新、Profile 缓存、缺 Client ID 静默 [H8]；Modrinth invalid session [M10] | 建立账号状态机与可解释的刷新流程；对“过期但本地可玩”的情况可给受限离线选项（遵守平台规则）；客户端 ID 缺失等应为可视错误。 |
| X7 | **治理/供应链集中风险：好产品也会被接管或负责人单点摧毁** | Prism FAQ 记录 PolyMC 2022-10-17 单方面删行为准则/移除维护者，导致 fork [R11]；GD 创始人承认绝大部分代码长期仅 2 人开发、bus factor 低 [G6]；BakaXL 非全开源 + v4 重写过渡 [B1]；PCL 法规突变移除核心能力 [P2] | 许可证、治理文件、贡献者接班、发布签名密钥托管、公开 changelog/退役政策要像代码一样被设计；对用户透明说明谁控制更新与服务。 |
| X8 | **商业模式漂移与许可模糊消耗信任** | GD 2022 官方宣布 CF/Overwolf 合作、广告+可选订阅去广告，并明示拟用限制商用的自定义 EULA [G6][G8]；2026 官网却称 free,no overlay/premium tier，GitHub 许可证 NOASSERTION，README 仍称 alpha only Discord [G1][G10][G7]；TLauncher 官网页脚自陈“The software contains ads”，其“间谍软件”指控在社区有争议且本轮无独立安全厂商报告证实，不能当定论，但其非官方/广告/闭源组合本身即足以构成信任风险 [T1]；PolyMC/CurseForge opted-out 事件显示上游政策可改变产品能力 [G6] | 从第一天讲清变现、数据、许可；商业模式改变要有公告、版本对比与迁移窗口。**不要以“开源”营销源码可见但带非 OSI 限制的产品；也不要把未经证实的 malware 指控当证据，要用可核查的官方披露。** |
| X9 | **功能膨胀/信息架构债（体验型反模式）** | BakaXL v3 把内容广场、社交大厅、群组、多种设置混于多入口；issue #918 以戏称“现在的界面糟透了”提缩放/引导（2026-10-31，已关）[B3][B7a]；HMCL 持续修空态/菜单/文案歧义才维持全功能不压垮新人 [H8]；Prism #154/#38/#1703 显示即使成熟也缺组织/共享功能 [R15b][R15c][R15f] | “更多功能”必须有信息架构预算：每加一项，同步定义默认值、空态、错误态、进度、解释、可关闭；否则走向设置迷宫。 |
| X10 | **文档/状态漂移误导用户** | GD README（alpha/Discord only）vs 官网（公开下载/no premium）vs docs（feature-parity）[G7][G1][G5]；BakaXL v4 docs 称早期预览大多功能不可用但仍发 4.0.4 [B5][B2]；PCL 旧帮助仍在教 2.99 已移除的“自动下载正式版” [P4c][P2]；官方启动器 wiki 多账号行为来自社区 wiki 而非官方 [O2] | 单一事实源 + 文档版本化/日期 + 发布门禁：README/帮助/下载页/更新日志互相断言；过期教程要给“适用于 ≤2.98”等醒目标记。 |

---

## 4. 面向松光启动器的 10 条可落地设计建议

**当前基线（内部现状，用于避免“从零建轮子”的建议）**：README：Avalonia+WebView2 宿主、纯 Web UI、LocalApiService→.NET 10 服务层；仅支持 win-x64；READ 列账号（离线/微软/Authlib）、安装与校验修复、独立实例/Java/Modrinth 导入、Modrinth 浏览、Java/内存、日志/崩溃分析/诊断包；明确 WebView2 Runtime 必需，缺失界面起不来 [PG1]。`docs/feature-map.md`：默认首页“实例”Hero+最近动态；一级导航含实例/资源/游玩统计/皮肤/新闻/下载/设置；已有**灵动岛**（运行状态、下载百分比/暂停、更新、备份恢复、日志/目录/结束进程）、**Theme Studio**（8 语义色/亮暗成对/导入校验）、实例菜单的修复/诊断/日志/二分/恢复/截图等 [PG2]。因此下面的建议是**补强与规格化**，不是假设这些能力不存在。

> 成本口径：**S** 约 1–3 人日、**M** 约 1–2 人周、**L** >2 人周或跨宿主/服务层改造（[推断]粗估，需工程复核）。风险等级=产品/信任/工程综合。

### R1. 把“第一次打开且没有实例”设计成唯一的黄金路径（Zero-state Golden Path）
- **证据**：HMCL 无实例点开始游戏自动装最新正式版并启动，FAQ 把它写成最简单的官方路径 [H4]；GD 卖点“选包→安装→只需 Play” [G1]；官方 Launcher 用大 Play 统一入口 [O2]；松光默认首页已有 Hero/最近动态，下载页却是版本卡片筛选+任务队列 [PG2][PG1]。
- **推断**：松光首页对已有实例用户很高效，但新用户要自己理解账号、官方版本、加载器、Java 四层概念，首个“成功启动”前认知负荷高；安装与修复已具备 → 差的是一条有主角色的向导。
- **建议**：首页增加条件渲染的 3 步“现在开始”：① 添加账号（微软/离线/第三方三选一，可稍后；文案说明各自能做什么）→② “安装最新正式版”默认（可点开换版本/加载器）→③ 进入实例并启动；无实例时主 CTA 就是“安装并开始游戏”，有实例时保持“启动”。每步有可返回、失败留在此步并给原因；不要自动帮用户选第三方登录或跳过许可提示。验收：空白状态新用户不进入“下载”筛选页即可完成装游戏；周级指标看首日安装→启动转化与步骤放弃率。
- **成本/风险**：**M**（主要是前端状态编排+复用现有安装 API）。风险：自动选最新版本/内存可能在低配或快照需求下不合意 → 主 CTA 旁保留“选择其他版本”；不要把向导做成长模态。

### R2. 宿主层增加“WebView2 运行时预检 + 原生降级说明页”
- **证据**：松光 README 明说 WebView2 必需、缺失时窗口起不来界面 [PG1]；Modrinth 官方支持页专门处理“误删 WebView2 文件/安装损坏导致 App 不启动”，需管理员重装运行时 [M11]；BakaXL 4 文档专列 WebView2/Edge/WebKit2GTK 依赖与渲染进程健康保护 [B6][B5]。
- **推断**：松光纯 Web UI 把宿主运行时变成“全部体验的单点”；.NET 服务层的诊断包/日志此时也不可被 UI 读取，若无原生对话框，用户看到的是无解释的闪退/空白窗。
- **建议**：Avalonia `Program`/启动窗口在创建 WebView 前用 WebView2 官方可用性 API 检测 Runtime（含固定版/环境变量覆盖情形），失败时显示纯 Avalonia 原生窗口：错误码、所需组件、打开微软 Evergreen 安装页/复制诊断命令、打开日志目录；检测到旧版本或进程启动失败（WebView2 初始化异常）给出“重试/修复/查看日志”。在设置-关于保留“环境检查”与版本一键复制。验收矩阵：无 Runtime、Runtime 被误删、初始化异常、正常四场景在干净 win-x64 机（或隔离 VM）可解释。
- **成本/风险**：**M**（原生 host 检测+fallback 窗，发布/构建链要确认 Runtime 续期）。风险：过早捆绑固定版 WebView2 增大包体与更新责任；检测 API 对每用户/全机注册视图差异导致假阴性 → 以启动实测异常兜底；**不要静默下载安装器**，给用户知情选择。

### R3. 把灵动岛从“下载/运行提示”升级为统一作业中心（Job Center）
- **证据**：松光灵动岛已经覆盖下载进度/暂停、更新、备份恢复、运行游戏与打开日志，属于好起点 [PG2]；HMCL 把任务管理做成侧栏标签，任务标题带实例/整合包/文件名，可转后台，取消/失败清理 [H8]；PCL 把“更新打断下载/切版本串列表”当 bug 修 [P2]；Modrinth Update all 跨内容 tabs、限制并发、修复删除实例后设置不关闭 [M2]。
- **推断**：当前岛按场景显示，但若安装、校验、修复、导入、导出、更新、备份各自私有进度，用户切页/重启后无法统一查看“还在做什么/刚才为何失败”；入口割裂也会增加前端状态分叉。
- **建议**：服务层定义统一 `Job {id,type,subjectId,subjectName,phase,progress,bytes/speed,eta,cancellable,paused,errorCode,logsRef}`，LocalApi 提供 SSE/轮询快照；UI 上一个任务抽屉+灵动岛同源投影。命名必须含对象（如“安装 Fabric 1.21.1 → 生存服”）；支持后台继续、取消确认、失败重试/打开日志；对不可暂停阶段（校验/写盘）不显示假暂停。验收：启动一次安装+一次整合包更新+一次备份，切页/缩放/重开窗口后仍能看到全部任务且取消任一不损坏旧实例。
- **成本/风险**：**L**（服务层任务宿主/持久化/事件流；若已有部分 Job/队列可降 M）。风险：暂停=假功能或取消留下半成品 → 先做可靠取消/资源清理再谈暂停；进度 ETA 误差避免焦虑 → 显示阶段+已传/total 为主。

### R4. 统一“可解释错误卡”：原因候选 + 下一步动作 + 一键脱敏诊断包
- **证据**：松光已有日志/崩溃分析/诊断包与恢复/二分入口 [PG1][PG2]；HMCL 自动提示常见错误、导出 crash zip，官方教二分法，并用日志规则识别 Fabric 警告、Forge 重复/安装不完整、堆不足、Java 不兼容 [H5][H8]；Modrinth 0.25.0 加 Troubleshooting 页、Copy content list、Export debug info（自动脱敏）[M2]；GD 过期弹窗只给两个选择 [G3]。
- **推断**：松光“有诊断工具”≠“每个失败任务顺手给出下一步”；若错误只进日志/独立诊断页，新手仍不知道点哪。产品化错误是降低支持与流失的高杠杆。
- **建议**：为常见错误族做错误码与错误卡：网络/DNS/代理、来源 429/超时、认证过期/token、Java 缺失/版本不匹配、内存不足、Mod 冲突/缺前置、文件占用、磁盘空间、WebView2、完整性校验失败。每张卡包含：用户语言说明（“哪个对象、哪一步失败”）、可能原因候选与置信提示、最多 2 个主操作（重试/换源/重新登录/修复/禁用可疑组/打开实例目录）、可展开技术细节、复制诊断。诊断包默认脱敏（账号、UUID、令牌、IP、路径用户名可配），导出前显示将包含内容与本地生成、不上传；若需上报须显式同意。验收：每个错误码至少 1 条正常恢复路径的夹具测试，导出包人工抽检无令牌/邮箱，错误卡不把猜测写成确定原因。
- **成本/风险**：**M**（错误 taxonomy+前端组件+规则映射；复用现有后端诊断）。风险：归因错误会误导用户强删文件 → 原因用“可能”，主操作必须可撤销；脱敏漏项是隐私风险 → 采用 allowlist 打包日志/配置，上线前渗透式检查。

### R5. 更新与整合包变更为“可回滚事务”，取消永不破坏旧状态
- **证据**：HMCL 曾被取消更新删原包（已修 GP-6593）[H8]；PCL 更新打断下载/错实例列表（已修）[P2]；Prism 模板覆盖已有文件风险明示 + 实例复制可细粒度/硬链/CoW [R6][R7]；Modrinth Unlink 明确“失去自动更新”代价 [M6a]；ATL 官方提醒改加载器前备份 [A4i]；松光已有恢复入口（recovery）/二分/自动备份与恢复进度提示 [PG2]。
- **推断**：松光支持安装、校验修复、Modrinth 导入、加载器/Mod 更新；写操作越多，最危险的故障是**更新中替换了用户改过的 mods/configs/存档**。已有备份若不与更新事务绑定，用户仍可能不知何时回滚到哪。
- **建议**：每个变更先在暂存区完成下载/校验，成功后原子切换到新版本；替换旧文件时写入版本化回收站/快照（至少保存被覆盖的 mods/config/版本 JSON，不复制整个存档除非用户选）；UI 显示“已创建恢复点”并可一键回到变更前，取消/失败自动保留旧状态；整合包更新前显示将增删改的文件/Mod 列表（像 GD 的 precise changelog [G5]），明确可选文件。日志/备份清理有保留策略；盘空间不足预检。验收：故障注入（断电/取消/写盘失败/文件占用）在每次合并前确认旧实例仍可启动；恢复点恢复后哈希/可启动校验。
- **成本/风险**：**L**（服务层事务/索引/回收站，前端范围展示）。风险：磁盘翻倍与性能；对超大存档不做全量 CoW/硬链（NTFS 硬链不适合跨盘/部分文件系统）；要处理杀软锁文件，回滚失败要给手工恢复路径。

### R6. 默认值策略 + 渐进式披露 + 可访问性偏好统一在一处
- **证据**：HMCL 自动选 Java/内存、推荐最新正式版，同时高级设置可覆盖 [H4][H7]；Prism 首启 Java Wizard 建议开自动检测+自动下载 [R5]；Modrinth 按实例类型隐藏不适用页签、排序分组记忆 [M2]；HMCL 3.17.1 明确修“版本隔离说明歧义” [H8]；松光 Theme Studio 已有亮/暗成对 8 色、导入校验、背景图大小限制 [PG2]。
- **推断**：松光设置面有 AI 诊断、TUN/fake-IP、下载源、更新信任状态、主题工作室、游玩统计等；对老手是有力工具，但首用同时看见会稀释“启动游戏”。建议将“外观/操作/可访问性”合成一组持久偏好：主题模式、密度（舒适/紧凑）、界面字号/缩放、减少动效、高对比、键盘焦点可见，并与 Theme Studio token 一并校验。
- **建议**：① 每类新实例用推荐默认：最新正式版、自动 Java、自动内存、实例隔离、按内容平台记忆筛选与排序；所有默认在创建页或“高级”一栏可见并可改。② 设置首屏只展示常用 5–6 项（Java 已就绪状态、下载源摘要、主题、更新状态），AI/TUN/自定义源等放高级并给风险说明；用搜索直达。③ 主题色对比度自动检查/WCAG AA 提示，支持 `prefers-reduced-motion`，动画可关；焦点管理：弹窗焦点圈定、Esc 关、键盘可达任务/实例菜单。验收：键盘-only 完成“新建实例→启动”，颜色自动审计无 AA 失败；首用用户 5 秒内能找到“开始游戏/安装游戏”。
- **成本/风险**：**M**（前端重构 IA+token 扩展+a11y 测试；无新后端）。风险：藏太深惹老手烦 → 保留搜索、最近常用、键盘快捷键；不要用低对比品牌色做正文；密度切换可能破坏布局 → 视觉快照+硬断言（呼应松光 verify-ui 规则）。

### R7. 离线/弱网优先：本地可玩的永远不被在线服务或更新阻塞
- **证据**：GD 官方文档拆清三类依赖并给出过期令牌两选项 [G3][G4]；ATL Play Offline [A4d]；官方 Launcher 已下载可离线 [O2]；HMCL 离线账号/皮肤、自动下载失败提示 [H4][H2]；Modrinth 网络错误靠降并发/VPN，新装/下载都需服务 [M9]；BakaXL 强制更新反例 [B3]。
- **推断**：松光用户可能处于校园网/无代理/Modrinth 不稳定环境（PCL #4334 为佐证）[P6a]；松光 README 也提醒“下载、登录和在线内容依赖相应网络与第三方服务” [PG1]。若网络抖动时启动器自己卡更新、新闻/皮肤/统计拉取拖慢或报错，用户会觉得“本地游戏被云功能绑架”。
- **建议**：启动器更新与所有非必要远端请求**永不阻塞**本地 UI/已装实例启动；元数据/图标/新闻/皮肤加载失败用占位+稍后重试；下载任务按域显示在线/离线状态，离线时清空队列提示而非反复转圈。已安装且本地档案的离线启动必须通过（单人）；微软账号沿用 GD 式状态提示：缓存有效直接启动，过期时说明可尝试的受限离线选项并引导重登（严格遵守 Microsoft/Minecraft 规则，不伪造在线身份）。缓存上次成功获取的版本清单/Java 清单供“仅浏览已安装”使用，过期数据有明确标记。验收：断网启动已安装离线实例成功；断网只开首页不出现阻塞弹窗；网络恢复后任务可重试。
- **成本/风险**：**M–L**（离线缓存/请求降级/前端超时与重试策略）。风险：过期缓存展示不存在版本/假在线状态 → 加时间戳/离线徽标；离线启动别承诺多人可用；微软访问令牌刷新机制不因离线需求弱化安全。

### R8. 多下载源“可见、可核验、按域回退”，别让镜像选择成为黑盒
- **证据**：HMCL 文档 BMCLAPI+自动/手动源+推荐并发8–16；更新日志失败重试其他源、自动选并发、CF 重试与完整性缓存 [H7][H8]；BakaXL 大陆加速默认128线程 [B3]；PCL #3213 官方源却请求 MCBBS [P6b]、2.99.2 修“从其他源下载资源却错误添加 Modrinth 统计参数” [P2]；ATL 明说 CurseForge 搜索可能不准 [A4g]。
- **推断**：松光设置已有“下载源切换/TUN/fake-IP/代理”，下载任务队列可见 [PG2]；若源选择只存一个全局开关而未显示实际命中域名，遇到部分资源 200/部分 403 时支持成本高；“统计参数”虽不敏感，却揭示镜像/回退实现若随意拼接 URL 会破坏隐私预期与源策略。
- **建议**：给用户“下载与网络”诊断面板：每类资源（Mojang 版本清单/客户端/库/资源、Fabric/Forge/NeoForge、Modrinth、CurseForge 等）当前首选域、备选、最近一次延迟/状态/时间、是否被用户覆盖；视觉上每个任务显示“来源：官方/镜像/回退”。自动选择应探测健康度与速率并考虑并发/限流（Modrinth 官方建议降最大并发解决网络错 [M9]），失败给出明确回退原因；**不向非目标源注入 Modrinth 参数/不静默改写主机**；第三方翻译/遥测默认关闭或明示。镜像白名单与 HTTPS 校验、许可证条款纳入配置治理。验收：模拟首选超时能自动降级并在 UI 标注；阻断首选后任务日志证明未请求失效源（如 PCL #3213 回归）；用户可一键“恢复自动”。
- **成本/风险**：**M**（域策略/探测缓存/前端可视化；已有源切换可复用）。风险：频繁探测增加流量与隐私暴露 → 结果缓存、被动失败计数优先；社区镜像可能宕机或合规风险 → 默认官方+可移除镜像，不做强制。

### R9. 身份分层 + 令牌生命周期可自助恢复，别让账号问题锁死本地游戏
- **证据**：GD 将 Microsoft（许可证）与可选 GDL（云分享/资料）明确拆分并显示 token 状态 ok/expired/refreshing/invalid [G4]；Modrinth invalid session 需注销重登甚至删 auth 文件（官方承认 bug）[M10]；Prism Microsoft login 长期 issue [R15a]；PCL 敏感账号在注册表不可跨机 [P4e]；松光已支持离线/微软/Authlib 三种账号 [PG1]。
- **推断**：松光若后续增加云同步、社区/好友、AI 远程诊断等，最易犯的错是做出第二套“松光账号”并把它混进启动许可；此外 WebView UI 的账号页若只显示“已登录”无过期/状态，失败时才暴露。
- **建议**：概念模型明确三类：**Launch identity**（离线档案/微软/Authlib，决定能否启动及进何服务器）、**Service account**（若将来有，仅用于分享/同步/社区，永远可选）、**本地设置/机密**（令牌不随主题/实例导出，不写普通配置文件明文；日志/诊断自动脱敏）。账号卡片显示状态、上次验证、可用范围；提供“重新登录/刷新会话/移除并保留存档”按钮；令牌刷新失败自动状态转移不挂起启动；移除微软账号用明确二次确认但不对离线存档做任何删除。验收：令牌过期时用有效期缓存仍能离线启动（按平台规则）；无需删除任何缓存文件即可通过 UI 重新登录恢复；导出 `.pgtheme`/实例包/诊断不含任何 token/账号邮箱。
- **成本/风险**：**M**（前端状态+服务层令牌状态机/安全存储；可能已有 DPAPI/CredStore）。风险：错误地放宽离线可能违反微软验证预期 → 只对合法拥有的已安装内容做受限单人启动，不绕过在线服务器验证；凭据落盘位置/加密需安全评审；别把“记住账号”默认开成共享机器风险。

### R10. 把“可信分发与更新治理”做成可验收的产品面，而不是只写 changelog
- **证据**：PCL 2.99.1.0 为更新/CDN 加 ECDSA 签名校验、增量失败回退完整包、敏感设置弹窗、正版登录 SSL 默认开；2.99.1.1 还专门修更新服务连接 [P2]；HMCL 列 SHA-256、GPL 审计、3.17.3 替旧实例修漏洞库 [H2][H8]；ATL 构建可复现 [A2b]；反例：Prism/PCL/ATL 均因缺签名/误报要求用户“信任后照常运行” [R10][P4f][A4b]；GD 广告/许可/版本状态前后不一 [G6][G1][G7][G10]；官方 Store 自动更新则省心但依赖商店 [O1]。
- **推断**：松光是自包含单文件 EXE 自更新，win-x64 新下载最可能先遭遇 SmartScreen “未知发布者/低信誉”而非界面审美；更新本身又是攻击面最高环节，一旦被篡改或更新失败，信任恢复成本远高于一次 UI 缺陷。
- **建议**：① 所有正式附件代码签名（EV/OV 或 Azure Trusted Signing 等可验证方案；预算允许优先），并以真实积累的下载声誉+提交微软误报申诉降低拦截；发布页固定列 SHA-256、源 commit/tag、变更摘要。② 更新清单独立签名，客户端下载后验签再原子替换；增量失败回退完整包；保留上一可用版本、失败自动回滚、断网/写入失败给可恢复提示（PCL 2.99.1.x/1.1 模板）。③ 灰度发布（如按现有版本指纹/小比例→全量，不收集不必要 PII）+更新可延迟但安全更新有醒目标识与截止理由；若某版本需强制安全升级，先公告并给离线路径。④ 公开支持矩阵（Windows x64、WebView2 要求、旧版政策）与单一事实源；公开承诺无广告/无捆绑/无静默遥测（如有遥测先 opt-in 并披露）。⑤ 变现如未来改变，先公告并保持旧功能不被削减。验收：CI 检查发布附件全部有签名与哈希；更新故障注入（截断/错签名/写失败）全部回退旧版且数据无损；README/下载页/更新日志版本号一致校验通过。
- **成本/风险**：**M–L**（签名证书/托管成本与流程、更新回滚状态机；哈希/CI 已有基础可降）。风险：证书私钥/CI 泄露=灾难 → HSM/托管签名、最小权限、两步验证；签名不保证杀软不报毒，需持续申诉与声誉；灰度遥测隐私需最小化。

---

## 5. 证据缺口、置信度与复核建议

| 产品 | 证据强度 | 主要缺口/必须保留的限制 |
|---|---|---|
| PCL2 | 中-高（官方 release/help 丰富） | 无 GUI 截图逐页实测；2.99.0 移除下载后新装流程未证实；主题解锁文档 404 未读到；“社区好评”无系统样本；PCL 源码可见但非 OSI 确认，不得写成“完全开源”或继续称“纯闭源”。 |
| HMCL | 高（官方 GUI/FAQ/changelog 极详尽） | 仅文档分析未点界面；无障碍未实测；任务管理截图仅见文档描述；社区 issue 只抽头条，不代表当前未解决缺陷。 |
| Prism | 高（wiki/release/source） | 账号文件是 develop 非 12.0.0 tag；视觉/a11y 未实测；issue 反应是 2026-12-23 快照，会变；未核实是否有 Repair 入口（可能存在于 UI 但未文档化）。 |
| Modrinth App | 中-高 | 离线/首次向导未取证；营销性能宣称未独立测试；Linux 痛点 issue 不代表所有平台；Managing Backups 是 Modrinth Hosting（服务器）不是 App 功能，未纳入 App 结论。 |
| 官方启动器 | 中（官方 URL/FAQ + 社区 wiki） | help.minecraft.net 正文 JS 渲染难抓取，只用了官方下载页文本/帮助文章标题；社区 wiki 非官方，账号/离线细节需真机复核；视觉/进度未实测。 |
| BakaXL | 中（v3 手册可能落后 v4） | v4 文档自认 WIP；v3 强制更新/128线程可能已变；无实机；issue #918 标题戏称不等于整体差评；GitHub 最新 tag 与 README 状态不同步。 |
| GDLauncher | 中 | 当前正式状态/最新版本号不明；README 与官网矛盾；广告当前实际展示未验证；#332 仅读标题/状态/计数未读委员评论；GDL Account 文档可能描述未来蓝图而非已发版；离线细节未实测。 |
| ATLauncher | 中-低（文档偏入门，缺体验细节） | 无可用社区评分；进度/错误 UI/a11y 未证实；docs 页面 host 直连失败改用官方 wiki repo；#715/#576 仅 issue 元数据，未读全部讨论了解现状。 |
| 社区好评 | 低-中 | Reddit/V2EX 等实时抓取受限或限流，未形成多源定性编码；本文正向信号来自官方自述/QoL 变化/功能投票/issue 反应，**不是满意度调查，不可写“用户普遍认为”**。 |

**给独立复核者（t4 verifier）的优先抽查清单**
1. 核对易变数字：各产品最新版/日期（PCL 2.99.2.0、GD no release、Baka 4.0.4、Prism 12.0.0、Modrinth 0.25.1）；issue 反应/评论数会实时变动，可允许 ± 变化但要标取数时点。
2. 核对争议性断言：PCL 官方 README 是否仍声明含大部分源代码、2.99.0.0 移除下载原文；GD 2022 博客广告/EULA 与 2026 官网“no premium tier”是否同时存在；Modrinth WebView2/删 auth 文件帮助是否仍在线。
3. 核对推断标签：所有“好用原因”“最大张力”“成本估算”属分析/建议；不要把 R1–R10 当已验证收益。 
4. 需真机 demo 才能升级为事实的项目：PCL 2.99+ 安装路径；GD 当前是否展示广告及版本号；Modrinth App 是否提供任何离线模式；ATL/Prism 是否有未文档化 Repair；Baka v4 可用程度；各产品屏幕阅读器/键盘/缩放实测。

---

## 6. 来源索引（全部只读；访问日期均为 2026-12-23，除非另注）

**PCL2 / PCL**
- [P1] PCL README（现仓库 `Meloong-Git/PCL`，原 `Hex-Dragon/PCL2` 重定向；含“大部分源代码”声明）— https://github.com/Meloong-Git/PCL/blob/main/README.md
- [P2] PCL Releases 索引/各 tag 原始正文（读取 GitHub API `repos/Meloong-Git/PCL/releases`）：2.99.2.0（2026-12-20）https://github.com/Meloong-Git/PCL/releases/tag/2.99.2.0 ；2.99.1.1（2026-12-05）https://github.com/Meloong-Git/PCL/releases/tag/2.99.1.1 ；2.99.1.0（2026-12-05）https://github.com/Meloong-Git/PCL/releases/tag/2.99.1.0 ；2.99.0.0（2026-10-20）https://github.com/Meloong-Git/PCL/releases/tag/2.99.0.0 ；2.14.0.0 等见 https://github.com/Meloong-Git/PCL/releases
  - [P2a] 注：2.99.1.1 条目含“修复部分刷新按钮缺少提示反馈、修复无法连接到更新服务”；2.99.1.0 条目含“修复检查更新时连接失败却错误提示已是最新版”；同为 P2 发布页。
- [P3] PCL 官网 — https://meloong.com/pcl
- [P4] PCL2Help 内置帮助仓库 README — https://github.com/LTCatt/PCL2Help
  - [P4a] 启动器/指定登录方式.xaml — https://github.com/LTCatt/PCL2Help/blob/master/启动器/指定登录方式.xaml
  - [P4b] 启动器/密码登录正版.xaml — https://github.com/LTCatt/PCL2Help/blob/master/启动器/密码登录正版.xaml
  - [P4c] Minecraft/安装 Mod.xaml（加载器安装与下载→自动下载→正式版路径；文档较早）— https://github.com/LTCatt/PCL2Help/blob/master/Minecraft/安装%20Mod.xaml
  - [P4d] Minecraft/整合包安装.xaml — https://github.com/LTCatt/PCL2Help/blob/master/Minecraft/整合包安装.xaml
  - [P4e] 启动器/备份设置.xaml（PCL文件夹 vs 注册表、敏感项不可跨机）— https://github.com/LTCatt/PCL2Help/blob/master/启动器/备份设置.xaml
  - [P4f] 启动器/Microsoft Defender 添加排除项.xaml — https://github.com/LTCatt/PCL2Help/blob/master/启动器/Microsoft%20Defender%20添加排除项.xaml
- [P6a] issue #4334（2024-07-24，80 评论，closed）— https://github.com/Meloong-Git/PCL/issues/4334
- [P6b] issue #3213（2022-12-04，60 评论，closed）— https://github.com/Meloong-Git/PCL/issues/3213
- [P6c] issue #689（2022-12-24，60 评论，closed）— https://github.com/Meloong-Git/PCL/issues/689
- [P6d] issue #666（2022-12-21，62 评论，closed）— https://github.com/Meloong-Git/PCL/issues/666
- [P7] GitHub API 仓库元数据 `repos/Meloong-Git/PCL`（读取时 stars 10116、license NOASSERTION、pushed_at 2026-12-20T09:15:13Z、archived false）

**HMCL**
- [H1] HMCL README — https://github.com/HMCL-dev/HMCL/blob/main/docs/README.md （GPLv3、支持平台/功能/源）
- [H2] HMCL Release v3.17.3（2026-11-27，含各附件 SHA-256）— https://github.com/HMCL-dev/HMCL/releases/tag/v3.17.3 （另有预发布 v3.18.0.370，2026-12-09，见 https://github.com/HMCL-dev/HMCL/releases）
- [H3] 界面功能介绍（更新时间 2026-01-09）— https://docs.hmcl.net/launcher/gui-features.html
- [H4] FAQ（更新时间 2026-09-12）— https://docs.hmcl.net/faq.html
- [H5] 自动安装与模组下载简介（2025-11-02）— https://docs.hmcl.net/launcher/auto-installing.html
- [H6] 全局版本隔离（2021-10-09，页面更新 2025-12-03）— https://docs.hmcl.net/launcher/isolation.html
- [H7] 设置项详解（2023-06-09）— https://docs.hmcl.net/launcher/set-item-details.html
- [H8] 稳定版更新日志（抓取含 3.17.3/3.17.2/3.17.1 等条目；条目日期以 release/文档为准）— https://docs.hmcl.net/changelog/stable.html
- [H9] HMCL issues #509 https://github.com/HMCL-dev/HMCL/issues/509 ；#1641 https://github.com/HMCL-dev/HMCL/issues/1641

**Prism Launcher**
- [R1] Wiki 首页 — https://prismlauncher.org/wiki/
- [R2] Creating an Instance — https://prismlauncher.org/wiki/getting-started/create-instance/
- [R3] Downloading Modpacks — https://prismlauncher.org/wiki/getting-started/download-modpacks/
- [R4] Downloading Mods — https://prismlauncher.org/wiki/getting-started/download-mods/
- [R5] Java Wizard — https://prismlauncher.org/wiki/help-pages/java-wizard/
- [R6] Using an instance template — https://prismlauncher.org/wiki/getting-started/instance-template/
- [R7] Instance Copy — https://prismlauncher.org/wiki/help-pages/instance-copy/
- [R8] Change Themes — https://prismlauncher.org/wiki/getting-started/change-themes/
- [R9] Launcher Settings — https://prismlauncher.org/wiki/help-pages/launcher-settings/
- [R10] Troubleshooting — https://prismlauncher.org/wiki/overview/troubleshooting/
- [R11] FAQ（PolyMC 事件）— https://prismlauncher.org/wiki/overview/faq/
- [R12] CurseForge — https://prismlauncher.org/wiki/help-pages/flame-platform/
- [R13] Release 12.0.0（2026-12-01）— https://github.com/PrismLauncher/PrismLauncher/releases/tag/12.0.0
- [R14] AccountListPage.cpp（develop 分支只读）— https://github.com/PrismLauncher/PrismLauncher/blob/develop/launcher/ui/pages/global/AccountListPage.cpp
- [R15a] #2302 Microsoft login issue — https://github.com/PrismLauncher/PrismLauncher/issues/2302
- [R15b] #154 User-defined Folders/Categories for Mods — https://github.com/PrismLauncher/PrismLauncher/issues/154
- [R15c] #38 shared resourcepaks/shaders symlink — https://github.com/PrismLauncher/PrismLauncher/issues/38
- [R15d] #250 multiple processes same instance — https://github.com/PrismLauncher/PrismLauncher/issues/250
- [R15e] #1146 sandboxing default RFC — https://github.com/PrismLauncher/PrismLauncher/issues/1146
- [R15f] #1703 visually separate manual vs modpack mods — https://github.com/PrismLauncher/PrismLauncher/issues/1703

**Modrinth App**
- [M1] 官网 App 营销页 — https://modrinth.com/app
- [M2] Releases：0.25.1（2026-12-21）https://github.com/modrinth/code/releases/tag/v0.25.1 ；0.25.0（2026-12-18）https://github.com/modrinth/code/releases/tag/v0.25.0
- [M3] Modrinth Help Center · Modrinth App 合集 — https://support.modrinth.com/en/collections/7804910-modrinth-app
- [M4] Repairing an instance（Emma，2026-10-13）— https://support.modrinth.com/en/articles/8797637-repairing-an-instance
- [M4a] Installing/updating mod loaders and game versions（2026-10-13）— https://support.modrinth.com/en/articles/8827653-installing-updating-mod-loaders-and-game-versions
- [M5] Debugging Minecraft crashes（Fen，2026-10-07）— https://support.modrinth.com/en/articles/8792916-debugging-minecraft-crashes
- [M6] Sharing modpacks（2026-10-13）— https://support.modrinth.com/en/articles/8797522-sharing-modpacks
- [M6a] Unlinking an instance（2026-10-13）— https://support.modrinth.com/en/articles/8797558-unlinking-an-instance
- [M9] Troubleshooting network errors（2026-10-07）— https://support.modrinth.com/en/articles/8797363-troubleshooting-network-errors
- [M10] Invalid session（2026-10-07）— https://support.modrinth.com/en/articles/8797761-invalid-session
- [M11] Corrupted Microsoft Edge WebView2 installation（2026-10-07）— https://support.modrinth.com/en/articles/8797765-corrupted-microsoft-edge-webview2-installation
- [M12a] #349 import modpacks from curseforge — https://github.com/modrinth/code/issues/349
- [M12b] #2850 Tiles or grid feature — https://github.com/modrinth/code/issues/2850
- [M12c] #3057 Linux-specific performance/graphical/crashing MEGA-ISSUE — https://github.com/modrinth/code/issues/3057
- [M12d] #1216 Modrinth launcher lags 100% core on Linux — https://github.com/modrinth/code/issues/1216

**Minecraft 官方启动器**
- [O1] 官方下载页（含 Launcher Features、FAQ、官方帮助文章标题与链接）— https://www.minecraft.net/en-us/download （同页 FAQ：启动时自动更新；Microsoft Store/Library 手动更新；安装/重装走 Store）
  - 官方帮助链接示例：How to Download and Install the Minecraft Launcher https://help.minecraft.net/hc/en-us/articles/23907917790093-How-to-Download-and-Install-the-Minecraft-Launcher ；The Minecraft Launcher Crashes on Sign In https://help.minecraft.net/hc/en-us/articles/23430310790413 ；How to Use Quick Play https://help.minecraft.net/hc/en-us/articles/18511975781645-How-to-Use-Quick-Play-in-the-Minecraft-Launcher ；Troubleshooting Can’t Connect to Minecraft Services Error After Sign in on Minecraft Launcher https://help.minecraft.net/hc/en-us/articles/34616951925389-Troubleshooting-Can-t-Connect-to-Minecraft-Services-Error-After-Sign-in-on-Minecraft-Launcher
- [O2] Minecraft Wiki · Minecraft Launcher（社区维护，最后一次抓取 2026-12-23）— https://minecraft.wiki/w/Minecraft_Launcher
- [O3] 官方版本清单 `version_manifest_v2.json`：latest release 26.4.1、releaseTime 2026-12-17T14:36:40Z — https://piston-meta.mojang.com/mc/game/version_manifest_v2.json

**BakaXL**
- [B1] BakaXL 门户 README（路线图、非全开源、帮助/本地化入口）— https://github.com/BakaXL-Launcher/BakaXL/blob/main/README.md
- [B2] Release 4.0.4（2026-12-19）— https://github.com/BakaXL-Launcher/BakaXL/releases/tag/4.0.4
- [B3] BakaXL 使用手册 v3（官方社区文档仓库 `docs/src/v3/index.md`）— https://github.com/BakaXL-Support/BakaXL-Document/blob/main/docs/src/v3/index.md ；帮助站点 https://help.bakaxl.com/
- [B4] 有关版本隔离（v3）— https://github.com/BakaXL-Support/BakaXL-Document/blob/main/docs/src/v3/minecraft-version-seperation.md
- [B5] 欢迎使用下一代 BakaXL（v4 index，早期预览警告/WebKit 驱动问题/无限更新提示处理）— https://github.com/BakaXL-Support/BakaXL-Document/blob/main/docs/src/v4/index.md
- [B6] v4 运行指南/依赖要求（runguide）— https://github.com/BakaXL-Support/BakaXL-Document/blob/main/docs/src/v4/runguide.md
- [B7a] #918 界面缩放以及用户引导/交互提案 — https://github.com/BakaXL-Launcher/BakaXL/issues/918
- [B7b] #845 BakaXL4.0 启动其他启动器创建的实例时会增加实例 — https://github.com/BakaXL-Launcher/BakaXL/issues/845
- [B7c] #567/#439 历史问题 — https://github.com/BakaXL-Launcher/BakaXL/issues/567 、https://github.com/BakaXL-Launcher/BakaXL/issues/439

**GDLauncher**
- [G1] 官网首页（2026，含社区引用证言、free/no overlay/no premium tier 字样）— https://gdlauncher.com/
- [G2] Docs 首页 — https://gdlauncher.com/docs/
- [G3] Offline Mode — https://gdlauncher.com/docs/offline-mode/
- [G4] GDL Account vs Microsoft Account — https://gdlauncher.com/docs/gdl-account-vs-microsoft-account/
- [G5] GDLauncher vs GDLauncher Carbon — https://gdlauncher.com/docs/gdlauncher-vs-gdlauncher-carbon/
- [G6] 官方博客 “GDLauncher: A new journey - App rewrite, new partnership and more”（2022-11-01）— https://gdlauncher.com/blog/curseforge-partnership-announcement/
- [G7] GDLauncher-Carbon README（develop）— https://github.com/gorilla-devs/GDLauncher-Carbon/blob/develop/README.md
- [G8] 旧 GDLauncher 仓库（archived，GPL-3.0）— https://github.com/gorilla-devs/GDLauncher
- [G9a] #332 Option to remove ads?（2024-04-16，open，16 评论）— https://github.com/gorilla-devs/GDLauncher-Carbon/issues/332
- [G9b] #348 Modrinth API 429 Too Many Requests（2024-06-28，closed，11 评论）— https://github.com/gorilla-devs/GDLauncher-Carbon/issues/348
- [G9c] #323 macOS crash（2024-04-03，closed，17 评论）— https://github.com/gorilla-devs/GDLauncher-Carbon/issues/323
- [G10] GitHub API `repos/gorilla-devs/GDLauncher-Carbon`：active，pushed_at 2026-12-22T21:48:21Z，license NOASSERTION，releases 接口未列出正式版；`repos/gorilla-devs/GDLauncher` archived=true、pushed_at 2026-08-21T21:14:37Z

**ATLauncher**
- [A1] ATLauncher 仓库（README/许可证/Release 入口）— https://github.com/ATLauncher/ATLauncher
- [A2] Release v3.4.43.1（2026-12-15）— https://github.com/ATLauncher/ATLauncher/releases/tag/v3.4.43.1
- [A2a] Release v3.4.43.0（2026-11-26）— https://github.com/ATLauncher/ATLauncher/releases/tag/v3.4.43.0
- [A2b] v3.4.43.1 内容：Modrinth 解压/下载路径遍历修复、可复现 jar（见 A2）
- [A3] Release v3.4.42.0（2026-11-18）— https://github.com/ATLauncher/ATLauncher/releases/tag/v3.4.42.0
- [A4a] 官方 Wiki 仓库（`src/content/docs/index.mdx` 等）— https://github.com/ATLauncher/wiki/tree/master/src/content/docs
- [A4b] Downloading and Installing — https://github.com/ATLauncher/wiki/blob/master/src/content/docs/getting-started/downloading-and-installing.md
- [A4c] Logging In — https://github.com/ATLauncher/wiki/blob/master/src/content/docs/getting-started/logging-in.mdx
- [A4d] Launching Minecraft（Play 下拉 Play Offline）— https://github.com/ATLauncher/wiki/blob/master/src/content/docs/getting-started/launching-minecraft.md
- [A4e] Creating an Instance — https://github.com/ATLauncher/wiki/blob/master/src/content/docs/getting-started/creating-an-instance.md
- [A4f] Managing Mods… — https://github.com/ATLauncher/wiki/blob/master/src/content/docs/getting-started/managing-content.md
- [A4g] Downloading Mods…（CF 搜索不准提示）— https://github.com/ATLauncher/wiki/blob/master/src/content/docs/getting-started/downloading-content.md
- [A4h] Creating a Server — https://github.com/ATLauncher/wiki/blob/master/src/content/docs/getting-started/creating-a-server.mdx
- [A4i] Updating Mod Loader Version — https://github.com/ATLauncher/wiki/blob/master/src/content/docs/guides/updating-mod-loader-version.mdx
- [A5a] #715 Program demands interaction with invisible subwindow — https://github.com/ATLauncher/ATLauncher/issues/715
- [A5b] #576 ARM support — https://github.com/ATLauncher/ATLauncher/issues/576
- 备注：`docs.atlauncher.com` 直接抓取 TLS 连接被重置，官方 wiki 仓库内容通过 GitHub raw 读取；A3 仅用于版本连续性背景。

**TLauncher（仅反模式）**
- [T1] TLauncher 官网首页（页脚：“The software contains ads.”；抓取文本 2026-12-23）— https://tlauncher.org/en/
- 说明：关于 TLauncher 的“间谍软件/广告软件”社区指控争议大（Reddit 2022-12-15 帖在搜索摘要中称其 not spyware，双方均未作为可靠取证）；本报告不裁定恶意软件与否，只使用官网广告披露+未获证实的安全争议作为“信任风险”案例。第三方目录 SourceForge（https://sourceforge.net/projects/tlauncher/ ，Snap/搜索显示 2025-04-16）称其“unofficial”，正文 403 未读取，仅作旁证。

**松光当前状态（内部资料）**
- [PG1] 仓库 `README.md`（2026-12-23 当前工作副本）— 开源 GPLv3、Avalonia WebView2、win-x64、WebView2 Runtime 必需、账号/安装/修复/Modrinth 浏览/日志诊断包等。
- [PG2] 仓库 `docs/feature-map.md`（2026-12-23 当前工作副本）— 默认首页实例、一级导航、灵动岛、Theme Studio、实例菜单的修复/诊断/日志/二分/恢复/截图等稳定选择器与预期状态。
