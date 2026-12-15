# v1.5 UI/UX 革新 · 01 外部产品对标与松光方向建议（T-103 阶段1 · 收口稿）

> 状态：**只读研究交付（收口可提交版）**，2026-12-16。原稿在只读分支 `docs/l1-t103-benchmark-20261215` @ `dd3dcaf`；本稿收编进主工作区同一路径，由观澜按 T-103 原验收口径补齐并复核来源，**不改动原工作树**。
> 基线：`main@45b914d`（收口时主工作区 HEAD；原稿基线 `3f64f5f`）。
> 方法：原稿基于 7 轮实时检索（官方页面 / changelog / 发布说明 / 评测）；收口时对关键外部结论重新抓取核验（2026-12-16，见 §9），把「已核实（一手）」「二手待核实」「未验证」分开标注。未做实机操作任何竞品。
> 来源编号：[S1]–[S20] 见 §8；`⚠` = 低置信或未核实。无 ⚠ 也不都等于一手核实，具体置信度以 §8 为准。
> 对照物：`docs/feature-map.md`（一级导航 7 视图 + 灵动岛 + 抽屉/菜单浮层；`ui/js/launcher.js:3015-3026` 的 `VIEWS` 共 10 条目，home/worlds/servers 经实例子页签到达，`NAV_PARENT` 见 `launcher.js:3030-3031`）、`docs/design/ui-premium-glass-v1.4.md`、`docs/design/phase-ui-quality-v1.3.md`、`docs/design/platform-decision-2026-12.md`。
> 本文只写文档：不改业务代码、不改原工作树、不 commit/push。改进点分级 P0/P1/P2 是**建议**，排期与立项由 L0 / Human 裁决。

**本稿相对原稿的修订**

1. 修正 GDLauncher（Carbon）技术栈：官方 README 明写 Rust + SolidJS 重写，**不是 Electron**；§1 矩阵与 §3.3 Avoid 同步改写〔S9〕。
2. 补齐 Modrinth Worlds 对齐来源（v0.12.5）〔S3〕与官方 Theseus 架构来源（Tauri：Rust 后端 + Vue.js 前端）〔S4〕。
3. 更正 T-90 口径：`platform-decision-2026-12.md` 是「决策建议，供 L0 / 用户裁决」，共享实例协作写为「T-90 建议不做（待裁决）」；下载源合规决议以 `docs/features.md:89` 与 `docs/api-reference.md:181` 为准。
4. Raycast / Linear 只保留 `power-user-patterns.md` 能直接支持的结论；「输入结果不重排动画」「关闭后焦点回触发元素」「Linear 设置搜索」改为松光设计约束或标「未核实」。
5. Keep / Avoid 补齐「松光落点」与「具体动作」列，Borrow 补齐「具体动作」列与来源核验标记。
6. 新增 §4「优先级排序依据与下游输入映射」（直接供 T-104 / T-105 / T-108 与总方案取用）与 §9「收口核验记录」。

## 1. 对标矩阵（6 启动器 + 3 交互参照）

评分口径：◎ 行业标杆 / ○ 具备且可用 / △ 部分或有短板 / ✗ 缺失或明确负面；`⚠` = 低置信或未核实。`〔Sn〕` 为来源编号（见 §8）。

| 维度 | Modrinth App〔S1–S6〕 | Prism Launcher〔S7–S8〕 | HMCL〔S17/S18⚠〕 | PCL2〔S19⚠〕 | GDLauncher (Carbon)〔S9〕 | ATLauncher〔S13/S14〕 / CurseForge App〔S14〕 |
|---|---|---|---|---|---|---|
| 主流程（到开玩的点击数） | ◎ Play 页统一入口（v0.18 用 Play 替换 Home+Library），创建实例菜单内直接搜项目〔S1〕；支持 Quick Play（v0.10.5/v0.10.7）〔S5〕 | ○ 实例列表为中心，双击即玩；12.0 双击实例列表可进服务器/存档〔S7〕；创建向导分步 | ⚠ ○ 版本列表+一键启动；自动安装链长但顺（低置信） | ⚠ ○ 启动页主页化，版本智能分类+收藏夹（低置信） | ○ 实例卡片化；Carbon 以 Rust+SolidJS 重写〔S9〕 | AT ○ 一键装包即玩 / CF ⚠ 一键安装，广告支持、可选 Overwolf 版〔S14 二手〕 |
| 实例管理 | ◎ 实例图标生成器〔S1〕；共享实例卡 “Shared by” 标签、Library 安装状态/所有者筛选〔S2〕；实例分组（原稿称重做，本轮 changelog 未定位到 ⚠） | ◎ 每实例独立目录/Java/内存/加载器；12.0 模板文件夹、创建时选目录、多实例目录〔S7〕 | ⚠ ○ 多实例多硬盘位置、版本隔离（低置信） | ⚠ ○ 沙盒式隔离（CE）、版本收藏（低置信） | ○ 分组、导入导出（Carbon 进行中，⚠ 原稿判断未核实） | AT ○ 实例+备份+服务器包〔S14 二手〕 / CF ⚠ 封闭格式（待核实） |
| 下载/内容发现 | ◎ 与 Modrinth 网站集成；Worlds 页搜索/筛选语法与 Content 页对齐〔S3〕 | ◎ 应用内 Modrinth+CurseForge 搜装、按实例更新；12.0 单 Mod 锁定更新、modrinth:// 深链〔S7〕 | ⚠ ○ Mod 搜索、资源包/光影预览后应用；加载器覆盖最全（含 Cleanroom/Legacy Fabric/OptiFine）〔S18 低置信〕 | ⚠ ◎ 自制下载引擎百线程并行、四源自动切换、CurseForge 内置搜装、.zip/.mrpack 导入导出（均低置信/待核实）〔S19〕 | ⚠ ○ CurseForge+Modrinth 双源直装、Java/依赖/更新自动（原稿判断，未核实） | AT ○ 多源（自家+CF+Modrinth+Technic）〔S14 二手〕、安装时可勾选 Mod（源码 `showModsChooser` 已核实）〔S13〕 / CF ⚠ 仅 CurseForge 源、广告支持〔S14 二手〕 |
| 任务反馈 | ⚠ ○ 进度与状态入实例卡（原稿判断） | ○ 任务对话框传统但信息全（原稿，未逐项核实） | ⚠ △ 传统进度条（低置信） | ⚠ ○ 下载速度可视化（低置信） | ⚠ ○ 常规进度（原稿判断） | AT ○ 安装时可选择 Mod〔S13〕；逐文件清单为二手（⚠ 待核实） / CF ⚠ |
| 设置与主题 | ○ 简洁设置，外观跟随系统（原稿，未逐项核实） | ○ 主题系统+图标/猫彩蛋，Qt 原生（Qt 6.11.2〔S7〕） | ⚠ ◎ 深度自定义：主题/背景/字体/布局（低置信） | ⚠ ◎ XAML 高度自定义：背景/色调/布局/动画（低置信） | ⚠ ○ Carbon 全新视觉（原稿） | AT ⚠ △ 朴素 / CF ⚠ 不可定制+广告〔S14 二手〕 |
| 命令面板/快捷键 | ⚠ ✗ 无全局面板（检索判断，未实机穷举） | ⚠ △ 传统菜单快捷键（检索判断） | ⚠ ✗ 无全局面板（检索判断） | ⚠ ✗ 无全局面板（检索判断） | ⚠ ✗ 无全局面板（检索判断） | AT ⚠ ✗ / CF ⚠ ✗（检索判断） |
| 空态错态 | ◎ v0.12.5 给 Worlds 页加了与 Content 对齐的空态，带添加/浏览入口〔S3〕；v0.18「Improved the empty states」〔S1〕 | ○ 常规（⚠ 未逐项核实） | ⚠ △（低置信） | ⚠ △（低置信） | ⚠ △（原稿） | AT ⚠ 安装失败可定位（二手） / CF ⚠ 通用错误（二手） |
| 性能感知/轻量 | ◎ Tauri：Rust 后端 + Vue.js 前端（官方文档，非 Electron）〔S4〕 | ◎ Qt 原生（Qt 6.11.2〔S7〕）、无内嵌浏览器、低开销（⚠ 开销为定性判断） | ⚠ △ JavaFX 启动偏重（低置信） | ⚠ △ WPF+动画，流畅但内存不低（低置信） | ○ Rust + SolidJS 重写〔S9〕（性能未实测） | AT ○ 轻（Java，成本低）/ CF ⚠ 广告支持、可选 Overwolf 版〔S14 二手〕 |

**交互参照（非 MC 启动器，借模式不借形态）**

| 参照 | 可借模式 | 来源与核验状态 |
|---|---|---|
| Raycast / Linear | Ctrl+K 命令面板 = 全产品统一入口（动作/导航/设置/最近项/实体）；「Speed is the feature」；面板结果显示快捷键提示；可逆操作以 undo 替代确认框；方向键/Enter/Esc 导航 | `power-user-patterns.md`〔S12〕原文已核对。**另两条不归因于外部来源**：输入时结果列表不做重排动画、关闭后焦点回触发元素——本轮未检索到一手出处，列为松光设计约束（见 §3.3 与 §5-2） |
| Playnite | 双界面分工：Desktop 模式做配置、Fullscreen 模式做消费（Fullscreen 模式官网确认〔S11〕；双界面分工为二手指南〔S15〕）；**反面教材**：数据库未加载完就闪 “No games found ...” 空态（issue #3396 原文已核对，状态 open）〔S10〕——空态必须在加载完成后才允许出现 | 见〔S10〕〔S11〕〔S15〕 |
| Steam（常识级参照，未检索） | 最近游玩优先、下载页逐任务速度/磁盘曲线 | 本轮未单独检索，不作为结论依据 |

## 2. 十二条设计原则（松光 v1.5 建议宪法）

1. **速度即功能**：冷启动到开玩 ≤2 次点击；任何动作 ≤3 次交互可达；Ctrl+K 兜底一切（速度理念与统一入口参考〔S12〕）。衡量口径是「击键/点击/上下文切换数」，不只是帧率。
2. **状态不说谎**：写后必回读服务端再渲染（`phase-ui-quality-v1.3.md` §3.1，T-63 教训）；无永久 disabled、无静默失败；UI 显示的就是磁盘/接口的事实。
3. **空≠加载≠错误**：三态严格分离；**加载完成前禁止出现空态**（Playnite #3396 反面教材〔S10〕；Modrinth v0.12.5 Worlds 空态对齐是正面样本〔S3〕）；每个空态带 CTA、每个错误带原因+重试。
4. **一屏一个记忆点**：灵动岛是唯一环境状态面；每屏至多一处亮点动效；blur 预算 ≤6 处只给浮层（继承 glass-v1.4，不放宽）。
5. **渐进披露**：新手默认一键（一键安装/自动 Java/自动内存），高级深度（按实例 Java/JVM、模板、Mod 锁更新）收进次级入口，不堆在主界面。
6. **可逆用 undo，不可逆才确认**：启停/切换/筛选不打断；删除实例/版本/存档保留确认框（现有口径）；「有撤销就不弹确认」模式参考〔S12〕；给 power user 留「不再询问」类出口但危险操作除外。
7. **键盘平权**：每个鼠标动作有键盘路径；菜单项/命令面板结果显示快捷键（〔S12〕）；Esc 只关最上层浮层，关闭后焦点回触发元素（松光无障碍约束，待 T-106 验收）。
8. **同一语法贯穿全站**：筛选栏/搜索/空态/卡片在 content、downloads、worlds、playtime 用同一套结构与选择器语法（先例：Modrinth v0.12.5 Worlds 对齐 Content〔S3〕；松光已有 `.dl-filter-bar` / `.pt-filter-bar` 基础）。
9. **性能预算是契约**：长列表虚拟化/分片；高频刷新区（日志 tail/下载进度/滚动）零动画；页面隐藏暂停 tick；动效全走 transform/opacity + reduced-motion 全关。
10. **离线优先、轻量发行**：零构建、零 CDN、单文件 EXE；不引外部 UI 库/框架；无广告、无账号门槛、无遥测（与 CurseForge 广告支持模式划清界限〔S14〕）。
11. **主题=token 不是换肤**：一切颜色走语义 token 与派生映射；对比度提示不阻断；主题三态（预览/应用/冷启）一致（v1.3.0 已达成，保持）。
12. **错误可操作**：文案含「发生了什么+上限值/原因+去哪改+重试」；崩溃诊断（AI 诊断 + Mod 二分定位）在本轮 6 家对标中未见同类，作为差异化保持（样本仅 6 家，不是全市场穷举结论）。

## 3. Keep / Borrow / Avoid 清单（对照 feature-map）

### 3.1 Keep（已领先或达标，v1.5 不动只维护）

| 现有资产 | 对标结论 | 松光落点（feature-map / 代码） | v1.5 具体动作（不破坏） |
|---|---|---|---|
| 灵动岛 | **行业领先**：本轮 6 家未见统一环境状态面；ATLauncher 的进度反馈也只在安装流程 | feature-map §2；`ui/js/dynamic-island.js`；`#pgIslandHost .pg-island`、`.pg-island-pill`（5 场景 + 展开面板 + 关闭开关） | 保持为任务反馈唯一入口（一切后台任务经岛聚合，见 §5-4）；T-104 只换视觉 token，不改场景契约与稳定选择器；`#toggleDynamicIsland` 关闭时保留 `.dl-pill-wrap` 回退 |
| 主题工作室 | 超过 Prism 的换肤（结构化 token + 亮暗成对 + 三态一致 + 损坏回退）；HMCL 的布局级自定义（⚠ 低置信）不追 | feature-map §4（`#modalHost[data-drawer="true"] .modal`、8 色编辑器、`#themeModeSingle` / `#themeModePair`、`.pgtheme` 导入导出、背景图）；§3 外观 `#set-appearance`、`#btnOpenThemeStudio` | 保持 8 语义色 / 亮暗成对 / `.pgtheme` / 背景图；T-104 出新 token 时同步主题 token 映射；拒绝布局级自定义（见 §3.3） |
| 玻璃纪律与动效预算 | 与「性能感知」标杆一致；Modrinth 的轻量是架构级的，松光以纪律达成同级观感 | `docs/design/ui-premium-glass-v1.4.md`：blur ≤6 处仅浮层、三档玻璃（命令面板属 `glass-standard`）、两级阴影、reduced-motion 全关 | T-104 / T-108 新视觉方案与新增浮层必须过 backdrop 预算与动效断言；B1 命令面板直接沿用 `glass-standard` 档 |
| 下载页筛选栏 + 一键安装 | 与 Modrinth Content 语法同构，保持 | feature-map §1 downloads（`.dl-filter-bar`、`#versionList .version-item`、`[data-oneclick-install]`、`#dlTasks`） | 作为筛选语法基准；T-105 抽公共语法推广到 content / worlds（§5-5）；保持 `.dl-filter-bar` 选择器稳定 |
| 游玩时长分析 | 6 家竞品均无此深度，差异化保持 | feature-map §8 playtime（`#ptSummary`、`#ptTrend`、`#ptRanking`、`#ptTreemap`、`#ptSessions`、`.pt-filter-bar`） | 保持；作为「同一语法贯穿全站」样板（sticky、无 backdrop-filter、重绘不销毁焦点）；T-104 仅视觉 token 化 |
| 实例菜单稳定选择器 + 测试钩子 | 工程资产；命令面板直接复用动作表 | feature-map §6（`#instMenuLayer[data-menu-open="true"]`、`#launchMore`、15 个 `data-menu-action`：settings/duplicate/export/export-script/loader/repair/mods/packs/screenshots/diagnose/logs/bisect/recovery/close/delete、`SG.__test__.openInstanceMenu*`） | B1 命令面板消费同一份动作注册表（§5-3），不新增「菜单有、面板没有」的动作；测试复用 `SG.__test__` 钩子；现有 15 项 ID 与回调不变 |
| AI 崩溃诊断 + Mod 二分 + 启动前提示 | 本轮 6 家未见同类（样本有限），核心差异化 | 实例菜单 `[data-menu-action="diagnose"]` / `"bisect"`（§6）；启动前提示流程 | v1.5 不稀释；命令面板新增这两个动作入口时保持现有 ID / 回调与确认流程不变 |
| 截图管理器 / 日志查看器 / 存档四态备份 | 已达「空态/错态带 CTA」标准，保持 | feature-map §5（`[data-ss-empty="true"]`、`[data-ss-error="true"]`、`#ssRetry`）；§3 logs（`#set-logs`、`#btnViewLogs`）；`platform-decision-2026-12.md` 提及备份四态/取消/协调门 | 保持选择器与 CTA；B3 统一空/错态语法时不得削弱现有重试入口；日志查看器入口保留在设置 → 运行日志 |
| 零构建单文件离线 + 三门 | 产品承诺与质量门 | `ui/` 纯静态、`.github/workflows/build.yml`、`scripts/gates.cjs`（inventory / css-tokens / closure 等） | 任何 Borrow 不引入构建链 / 外部 UI 库；新 token / 选择器 / 资源先过门禁；保持零 CDN |

### 3.2 Borrow（按 P0 / P1 / P2 分级：用户价值 × 实现成本，排序依据见 §4）

**P0（高价值、成本可控，建议 v1.5 首批）**

| # | 改进点 | 借自（来源） | 松光落点（页面/组件/交互/流程） | 具体动作 | 价值 / 成本 |
|---|---|---|---|---|---|
| B1 | **全局命令面板 Ctrl+K**：索引视图导航、实例动作（复用 `data-menu-action` 15 项）、设置子分区、最近实例；动作项显示快捷键；Esc 关闭、焦点回触发 | Raycast / Linear 模式〔S12〕 | 新浮层 `SG.palette`（建议名，T-105 定稿）；与 feature-map §6 菜单层同级；复用 `#instMenuLayer` / `#modalHost` 模式；视觉用 glass-v1.4 `glass-standard` 档 | 注册 7 个一级视图 + 15 个 `data-menu-action` + 10 个设置子分区（feature-map §3）+ 最近实例（`/api/stats`，`ui/js/api.js:1018`）；结果显示快捷键提示；Esc 逐层关闭；测试落 `ui/tests/`（含 `ui-visual-contract.test.cjs`）与 `SG.__test__` 钩子 | 高 / 中（纯 JS，无后端；动作注册表已有） |
| B2 | **启动主流程提速**：Hero 主按钮 = 最近游玩实例一键启动；Enter 快捷启动；启动菜单显示快捷键 | Modrinth Play 页 / Quick Play〔S1/S5〕 | feature-map §1 installations Hero 主按钮；§6 `#launchMore`（启动菜单 `#instMenuLayer[data-menu-kind="launch"]`） | Hero 主按钮取最近游玩实例（`/api/stats` 最近会话）；Enter 启动当前选中；启动菜单项显示快捷键；把「冷启动到开玩 ≤2 次操作」写成可验证口径交 T-106 | 高 / 低（数据已有 `/api/stats`） |
| B3 | **空态纪律硬断言**：加载完成前禁止渲染空态；全站空/错态统一组件（CTA + 原因 + 重试），进 `ui-visual-contract.test.cjs` | Playnite #3396 反面〔S10〕 + Modrinth v0.12.5 Worlds 空态对齐〔S3〕 | 全部视图；统一 `[data-*-empty]` / `[data-*-error]` 语法（现有 `data-pt-empty/error`、`data-ss-empty/error`、`.news-error` / `#newsRetry`、`.download-retry-btn`）；测试 `ui-visual-contract.test.cjs` | 定义 loading → ready / empty / error 状态机，加载完成前禁止渲染空态；逐视图审计补齐空态 CTA、错误原因与重试；补硬断言（T-105 / T-106 输入） | 高 / 低（多数已有，补断言与少数视图补齐） |
| B4 | **下载任务逐条透明**：任务行展开可见单文件进度/速度/大小/来源，失败行内重试；岛内「全部暂停」保留 | ATLauncher 安装时可选 Mod〔S13〕；逐文件反馈为二手〔S14〕 | feature-map §1 downloads `#dlTasks` 任务行；§2 灵动岛展开面板（`.pg-island-ie-head` / `.pg-island-ie-actions`） | 任务行展开显示单文件明细，失败行内重试；岛内「全部暂停」保留；先定交互与数据契约，**后端是否有 per-file 粒度需 T-105 核实** | 中-高 / 中 |

**P1（高价值、中成本，v1.5 次批或 v1.5.x）**

| # | 改进点 | 借自（来源） | 松光落点（页面/组件/交互/流程） | 具体动作 | 价值 / 成本 |
|---|---|---|---|---|---|
| B5 | **实例分组 + 自定义图标**：侧栏分组折叠、图标选择器（本地图，复用主题资产管线） | Modrinth 图标生成器〔S1〕、Shared by 标签〔S2〕；PCL2 收藏夹〔S19⚠〕；分组为原稿判断 | `ui/js/sidebar-instances.js`；实例卡 `.inst-card[data-inst]`；侧栏 | 侧栏分组折叠/展开；图标选择器复用主题资产管线；分组存储格式与 API 变更交 T-105 评估 | 中-高 / 中 |
| B6 | **内容页安装状态筛选 + 依赖预览**：已装/可更新/未装筛选；安装前展示依赖树与将写入的文件 | Modrinth Library 安装状态 / Owner 筛选〔S2〕 | feature-map §1 content 子页签（`.content-tab`） | 已装/可更新/未装筛选；安装前展示依赖树与写入文件清单；**依赖图后端是否已有需 T-105 核实** | 中 / 中 |
| B7 | **单 Mod 锁定更新 + 抽屉标题启用计数** | Prism 12.0（lock updates for individual mods、enabled mod count in mod window title）〔S7〕 | Mod 抽屉、批量更新流程 | 单 Mod 可锁定不参与批量更新并持久化；抽屉标题显示启用计数；测试覆盖锁定项不被更新 | 中 / 低-中 |
| B10 | **键盘导航补全**：列表方向键 + Enter、菜单/面板快捷键提示、Esc 逐层关闭与焦点回退 | power-user-patterns〔S12〕 | 全站浮层与列表（`#instMenuLayer`、`#modalHost`、`#versionList`、`#dlTasks` 等，feature-map §1/§6） | 列表方向键 + Enter；菜单/面板显示快捷键；Esc 逐层关闭与焦点回退；可随 B1 / B6 同步落地，a11y 断言交 T-106 | 中 / 低-中 |
| B8 | **实例模板**：从模板创建（预置 mods/config/加载器），模板 = 本地文件夹 | Prism 12.0 template folder〔S7〕 | 创建实例向导流程 | 从本地模板文件夹创建实例（预置 mods/config/加载器）；模板=本地目录，不引入云端；入口与复制冲突策略需 T-105 设计 | 中 / 中 |
| B9 | **整合包安装可选 Mod 勾选**：装包前列出可选组件让用户取舍 | ATLauncher 安装时 Mod 选择（官方源码 `showModsChooser`）〔S13〕 | 整合包导入流程 | 装包前列出可选组件让用户勾选；`.mrpack` / CF 清单中 optional 字段的实际格式**待核实**（原稿判断） | 中 / 中 |

**P2（观察项，v1.5 不承诺）**

| # | 改进点 | 借自（来源） | 松光落点（页面/组件/交互/流程） | 具体动作 | 价值 / 成本 |
|---|---|---|---|---|---|
| B11 | `.mcm` 文件关联 + `pineglow://` 深链（双击包即导入） | Prism `modrinth://` 深链〔S7〕 | Windows 宿主协议注册 + 导入流程 | 双击包即导入/打开；需宿主注册表 / 协议处理与安全校验，仅 Windows；等阶段 2 决策 | 中 / 高 |
| B12 | 设置页内搜索框（过滤子分区） | Linear 设置搜索（⚠ 原稿引用，本轮未核实） | 设置页 `.settings-subnav` + 10 个子分区（feature-map §3） | 过滤子分区/设置项；命令面板已覆盖大半，边际价值低，暂缓 | 低 / 低 |
| B13 | Quick Play 直进存档/服务器（启动参数 quickPlay） | Modrinth v0.10.5 / v0.10.7〔S5〕（原稿写 0.9.4，本轮按可复核来源改） | feature-map §1 installations → 实例子页签 worlds / servers（`launcher.js:3015-3031`） | worlds / servers 行内「直接玩」；**MC 版本启动参数兼容性待核实** | 中 / 中 |
| B14 | 密度切换（紧凑/舒适列表） | HMCL 布局自定义（低置信〔S18⚠〕）的最小安全子集 | 列表密度 token（实例卡、`#versionList`、`#dlTasks`） | 只做 compact / comfortable 密度 token，不做布局级自定义 | 低-中 / 低 |

### 3.3 Avoid（明确不借，含理由、松光落点与替代动作）

| 不借 | 来源 | 理由 | 松光落点（红线位置） | 具体动作 |
|---|---|---|---|---|
| 广告 / Overwolf 集成与捆绑推广 | CurseForge App：广告支持、可选 Overwolf 版〔S14 二手〕 | 与「离线优先、轻量、无账号门槛」产品承诺直接冲突；广告支持模式会改变产品定位 | 全局（下载、启动、内容发现、更新流程）；设置页不新增推广位 | 评审红线：新增广告位 / 推广弹窗 / 强制第三方客户端一律拒绝；保持无广告、离线亦可本地使用（账号仅用于游戏登录） |
| 多下载源自动切换 | PCL2 四源自动切换（⚠ 未核实）〔S19〕；松光现状 `docs/features.md:89`、`docs/api-reference.md:181` | **D1 合规决议**：默认官方源、BMCLAPI 仅手动高级项、测速只给推荐（`/api/sources/auto-select` v1.0.11 起只测速不改配置，不自动换源） | 设置 → 高级 `#set-advanced` / `#btnSourceChange`；下载流程 | 保持「默认 official + 手动 BMCLAPI + 测速推荐」；任何「自动换源 / 激进并发」提案需重走合规评审 |
| 百线程激进下载引擎 | PCL2（⚠ 未核实）〔S19〕 | 稳定性与镜像礼仪优先；现有队列 + 断点续传 + 并行库下载已够用 | 下载队列服务 / `#dlTasks` | 不提高并发默认值；如需调优，先由 T-109 出实测数据再立项；下载行为测试兜底 |
| 布局 / 字体 / 背景音乐级全自定义 | HMCL、PCL2（⚠ 低置信）〔S18/S19〕 | 主题工作室已覆盖颜色个性化；布局自定义 = 维护黑洞 + 测试矩阵爆炸；价值/成本比差 | 主题工作室（feature-map §4）、设置 → 外观（§3 `#set-appearance`） | 只接受 8 语义色 + 背景图（含已有亮暗成对与 `.pgtheme`）；拒绝布局 / 字体 / 背景音乐级自定义进入 v1.5 |
| 共享实例协作（实时同步） | Modrinth Shared instances〔S2〕；松光 `platform-decision-2026-12.md` §③（该文为决策建议，供 L0/用户裁决；其中建议不做） | 超出单机本地启动器定位（loopback / 本地存储 / 无服务端）；存档并发写冲突无安全自动合并语义 | 产品范围（平台/同步能力）；实例分享流程 | 保持 `.mcm` 导出/导入离线分享与整合包在线安装替代；不新增中心服务 / 账号扩展 / 实时同步；若未来重提，按 T-90 §③ 先评估只读实例快照 |
| Fullscreen 沙发模式 | Playnite Fullscreen mode〔S11〕 | 松光是桌面管理工具不是游戏前端；双界面 = 双倍测试面 | 应用外壳 / 一级导航（feature-map §1 的 7 个一级视图） | 不新增全屏 / 手柄 / 沙发模式；T-108 也不做第二套界面壳 |
| 为改视觉而换栈 / 引入前端构建链 | 原稿写「Electron / 重框架（GDLauncher⚠）」——**本轮更正**：GDLauncher Carbon 官方 README 明写 Rust + SolidJS 重写〔S9〕，并非 Electron；不再用 GDLauncher 作 Electron 反面案例 | 零构建单文件是发行承诺（AGENTS.md）；松光是 Avalonia 宿主 + 纯 Web 前端，换栈 = 发布链与测试面重做 | 发行链与 `ui/` 工程结构（`.github/workflows/build.yml`、`scripts/gates.cjs`） | 不引入 bundler / UI 框架 / CDN；视觉革新在现有 `ui/` 纯 CSS/JS 内完成；换栈提案需单独立项并重做发布链 |
| 长列表逐项 stagger 入场动画 | 部分竞品（原稿定性，⚠ 未逐项核实） | 掉帧源；glass-v1.4 已禁 | 列表（`#versionList`、`.inst-card`、`#dlTasks`、`#ptSessions`）与全部动效 | 保持零 stagger；只用 transform/opacity，`prefers-reduced-motion` 全关；CSS 动效白名单断言覆盖 |
| 加载完成前显示空态 | Playnite #3396〔S10〕 | 反面教材：数据库未加载完就闪 “No games found ...” 损伤信任 | 全部视图空态容器（`[data-*-empty]`） | B3 硬断言禁止；loading 期间只能渲染骨架 / 加载态 |
| 输入时命令结果重排动画 | **无一手来源**（原稿引用的「Raycast spec」本轮未核实） | 视觉不稳 + 无障碍问题；按松光性能 / 无障碍原则列为**本方案设计约束**（非已核实外部事实） | `SG.palette` 命令面板结果列表（B1） | B1 实现时结果列表按匹配更新但不对既有行做重排 / 位移动画；落地时转成可判定测试 |

## 4. 优先级排序依据（P0 / P1 / P2）

### 4.1 评级口径

优先级按四个维度综合判断（均为量级判断，不构成排期承诺）：

- **用户价值** = 触达面（受影响用户比例与主流程距离）× 使用频次 × 痛点或信任损伤（如失败无反馈、空态闪烁、多绕步骤、误更新破坏整合包）。
- **实现成本** = 前端改动面 + 后端接口 / 数据改动 + 测试与真机验收成本。
- **依赖 / 解锁** = 是否依赖其他改进（如 B6 / B10 依赖 B1 的动作注册表；B5 / B8 涉及数据模型，需 T-105 先评估）。
- **产品红线** = 不得违反零构建单文件、离线优先、无广告、D1 合规、blur 预算、reduced-motion（任何优先级都一票否决）。

分级阈值：**P0** = 用户价值高、成本低–中、不依赖未决前置（可独立并行派卡，v1.5 首批）；**P1** = 用户价值中–高、成本中，或依赖 P0 产出（次批 / v1.5.x）；**P2** = 依赖外部或版本未决条件，或边际价值低（观察项，v1.5 不承诺）。

### 4.2 排序表（B1–B14）

| 排序 | 项 | 等级 | 用户价值 | 实现成本 | 前置 / 依赖 | 排序理由 |
|---|---|---|---|---|---|---|
| 1 | B1 全局命令面板 | P0 | 高 | 中 | 无（动作表已有） | 统一入口覆盖全部动作，且解锁动作注册表供 B6 / B10 消费 |
| 2 | B2 启动提速 | P0 | 高 | 低 | 无（`/api/stats` 已有） | 直击「冷启到开玩」主流程，改动面小 |
| 3 | B3 空态纪律 | P0 | 高 | 低 | 无 | 信任修复，主要是补状态机与断言 |
| 4 | B4 下载逐条透明 | P0 | 中-高 | 中 | 需 T-105 核实后端 per-file 粒度 | 排障价值高，但先定契约再动后端 |
| 5 | B5 分组 + 自定义图标 | P1 | 中-高 | 中 | 需 T-105 评估分组存储/API | 多实例用户的组织效率 |
| 6 | B6 内容页筛选 + 依赖预览 | P1 | 中 | 中 | 依赖 B1 筛选/动作语法；需 T-105 核实依赖图接口 | 信息透明度提升，后端待核 |
| 7 | B7 单 Mod 锁定更新 + 启用计数 | P1 | 中 | 低-中 | 无（与二分定位互补） | 防止批量更新破坏整合包 |
| 8 | B10 键盘导航补全 | P1 | 中 | 低-中 | 随 B1 / B6 同步 | 无障碍与效率收益，可搭便车落地 |
| 9 | B8 实例模板 | P1 | 中 | 中 | 需创建向导设计 | 批量建实例诉求，使用面窄于前几项 |
| 10 | B9 整合包可选 Mod 勾选 | P1 | 中 | 中 | optional 字段格式待核实 | 减少装完再删的往返 |
| 11 | B11 文件关联 + 深链 | P2 | 中 | 高 | 需宿主协议注册与 Windows 专属决策 | 成本高、涉及安全面 |
| 12 | B13 Quick Play 直进存档/服务器 | P2 | 中 | 中 | MC 版本参数兼容待核实 | 价值明确但外部兼容未决 |
| 13 | B14 列表密度切换 | P2 | 低-中 | 低 | 无 | 仅密度 token 的安全子集 |
| 14 | B12 设置页内搜索 | P2 | 低 | 低 | 依赖命令面板落地 | 被 B1 覆盖大半，边际价值低 |

### 4.3 下游输入映射

| 下游卡 / 产出 | 从本报告取用的输入 |
|---|---|
| T-104（现状视觉体检 + 新视觉语言 + mockup） | Keep 的灵动岛、主题工作室、玻璃三档、下载/游玩时长组件与空错态组件作视觉基准；B1 命令面板用 `glass-standard` 档；B3 空/错态视觉组件；B5 实例卡分组与图标选择器；Avoid 清单作防回潮检查单；§2 十二条原则作评审口径 |
| T-105（交互逻辑/前端架构审计 + P0/P1 重构方案） | §4 的 P0/P1 次序与前置依赖；§5 交互契约 7 条（信息架构、浮层层级、动作注册表、任务反馈单通道、筛选语法统一、写后回读、性能口径）；B1 动作注册表范围（15 动作 + 7 视图 + 10 设置子分区）；B4 后端 per-file 粒度、B6 依赖图接口待核实项；B10 键盘导航；B3 状态机与硬断言 |
| T-108（第二视觉方向 + 组件/动效规范） | Keep 资产与玻璃/动效预算不变；Avoid 清单（不做布局级自定义、不换栈、不做全屏模式、不做列表 stagger、空态不闪）；B1 / B3 的交互状态与可访问性降级（reduced-motion、焦点回退） |
| 总方案 | §2 定位宪法、§5 一句话定位、§6 首批组合、§3 的 Keep/Borrow/Avoid、§9–§10 来源与未验证边界 |

## 5. 交互逻辑优化建议（结构级，供阶段 2 方案输入）

1. **信息架构收敛**：一级导航保持 7 视图不增；home / worlds / servers 继续收在实例上下文（实例子页签），不回升为一级入口（`launcher.js:3015-3031` 的 `VIEWS` 与 `NAV_PARENT`）。Modrinth v0.18 把 Home+Library 合并为 Play 页〔S1〕证明「以玩为中心」收敛有效；installations 即「Play 页」：Hero = 最近游玩 + 一键启动，下方 = 实例网格（分组）。
2. **浮层层级契约**：岛（钉住态）> 命令面板 > 抽屉 > 菜单 > toast；Esc 逐层关闭、焦点逐层回退；同一时刻至多一个「输入型浮层」（面板 / 抽屉互斥）；关闭后焦点回触发元素（松光无障碍约束）。现有 `#pgIslandHost`、`#instMenuLayer`、`#modalHost` 扩展即可（feature-map §2 / §4 / §6），不新造层。
3. **动作注册表单一来源**：把 feature-map §6 的 `data-menu-action` 15 项 + §1 的 7 个视图导航 + §3 的 10 个设置子分区注册为统一 action registry，菜单、命令面板、快捷键三者消费同一份——杜绝「菜单有、面板没有」的漂移，也让测试可枚举断言。
4. **任务反馈单通道**：一切后台任务（下载 / 备份 / 更新 / 导入）只经灵动岛聚合 + 各自视图内明细行；禁止再新增独立 toast 进度条。现状 `.dl-pill-wrap` 回退路径（feature-map §2）仅在岛关闭时启用，保持。
5. **筛选语法统一**：`.dl-filter-bar`（feature-map §1 downloads）与 `.pt-filter-bar`（§8 playtime）抽成同一组件语法（sticky、无 backdrop-filter、重绘不销毁焦点——playtime 已验证），推广到 content 与 worlds；空态 / 错态选择器统一 `[data-*-empty]` / `[data-*-error]` + retry 钩子。
6. **写后回读契约推广**：`phase-ui-quality-v1.3.md` §3.1 的「保存必回读」从主题抽屉推广到实例设置、Mod 启停、分组编辑；抽屉会话内禁止 `goTo` 销毁自身（T-63 教训）写成视觉契约测试。
7. **性能验收口径**：真机帧率抽验（长列表滚动 / 岛展开 / 主题切换三场景）；高频刷新区零动画用测试断言（扫描 CSS 动画选择器白名单）；页面隐藏暂停 tick 已有，补断言（交 T-106 / T-109）。

## 6. 松光定位结论（一句话）

**做「Modrinth 的玩为中心 + Prism 的实例深度 + Raycast 的键盘效率」，用松光已有的灵动岛 / 主题工作室 / AI 诊断做记忆点，拒绝 CurseForge 的广告模式与 HMCL 的自定义黑洞。** 轻量与稳定不是对标项而是底线：零构建单文件、三门全绿、真机验收，任何 Borrow 不得突破。

## 7. 建议的 v1.5 首批组合（供 L0 裁决，非排期）

优先级排序依据见 §4；本节只给组合建议。

- **首批** = B1 命令面板 + B2 启动提速 + B3 空态纪律 + B4 下载逐条透明（P0 四项，互相独立可并行派卡；B4 先确认后端粒度）。
- **次批** = B5 分组图标 + B6 内容筛选 + B7 Mod 锁更新（P1 前三，依赖首批的 action registry 与筛选语法）。
- B10 可随 B1 / B6 同步；B8 / B9 视 T-105 对数据模型 / 后端接口的核实结果排入 v1.5.x；B11–B14 视首批真机反馈再议；Avoid 清单进评审检查单，防止范围回潮。

## 8. 参考链接与来源分级

**高置信 / 本轮已核对（2026-12-16，见 §9）**

- [S1] Modrinth App v0.18.0 发布说明：https://github.com/modrinth/code/releases/tag/v0.18.0 （核对镜像：https://newreleases.io/project/github/modrinth/code/release/v0.18.0 ）——Play 页替换 Home+Library、实例图标生成器、创建实例菜单内直接搜项目、改进空态。
- [S2] Modrinth App v0.23.0 发布说明：https://github.com/modrinth/code/releases/tag/v0.23.0 （核对镜像：https://newreleases.io/project/github/modrinth/code/release/v0.23.0 ）——Library 安装状态与 Owner 筛选、共享实例卡 “Shared by” 标签、共享实例。
- [S3] Modrinth App v0.12.5 发布说明：https://github.com/modrinth/code/releases/tag/v0.12.5 ——Worlds 标签页与 Content 对齐（搜索 / 筛选）、Worlds 空态与 Content 对齐并带添加 / 浏览入口。
- [S4] Modrinth 官方文档「Modrinth App / Theseus」：https://docs.modrinth.com/contributing/theseus/ ——Tauri-based launcher；Rust 后端 + Vue.js 前端。
- [S5] Modrinth App v0.10.5 / v0.10.7 发布说明：https://github.com/modrinth/code/releases/tag/v0.10.5 、https://github.com/modrinth/code/releases/tag/v0.10.7 ——1.20 以前服务器的 Quick Play；修复单机世界 Quick Play。
- [S6] Modrinth 官方 changelog：https://modrinth.com/news/changelog 。
- [S7] Prism Launcher 12.0.0 官方发布说明：https://prismlauncher.org/news/release-12.0.0/ ——模板文件夹（#6001）、单 Mod 锁定更新（#4470）、Mod 窗口标题启用计数（#5984）、`modrinth://` 整合包链接（#5528）、双击实例列表进服务器/存档（#5941）、多实例目录（#5827 / #5894）、Qt 6.11.2（#6052）。
- [S8] Prism Launcher GitHub releases：https://github.com/PrismLauncher/PrismLauncher/releases 。
- [S9] GDLauncher Carbon 官方 README：https://github.com/gorilla-devs/GDLauncher-Carbon ——“written from the ground up in rust and solidJS.”；旧 GDLauncher 已重写并停用。
- [S10] Playnite issue #3396：https://github.com/JosefNemec/Playnite/issues/3396 ——原文：数据库尚未加载完成时显示 “No games found for the specific search/filter criteria”；状态 open。
- [S11] Playnite 官网：https://playnite.link/ ——Fullscreen mode with full controller support；主题与扩展。
- [S12] power-user-patterns.md：https://github.com/synthetic-recon/synthetic-skills/blob/main/product-design/references/power-user-patterns.md ——“Speed is the feature.”、Ctrl/Cmd+K 统一入口（动作/导航/设置/最近项/实体）、面板结果显示快捷键提示、可逆 / 破坏性删除用 undo、方向键/Enter/Esc。
- [S13] ATLauncher 官方仓库：https://github.com/ATLauncher/ATLauncher （`src/main/java/com/atlauncher/workers/InstanceInstaller.java:167` 含 `public final boolean showModsChooser;`）；官网：https://atlauncher.com/ 。
- [S14] folly.io 评测《The Best Minecraft Launcher in 2026》（2026-11，二手）：https://folly.io/articles/best-minecraft-launchers ——CurseForge App 由 Overwolf 构建、广告支持（可选 Premium 去广告）、可选独立版或 Overwolf 版；ATLauncher 支持服务器托管、GPL-3.0；GDLauncher 为旧版重写并支持云分享码。

**二手 / 中置信（原稿引用，本轮未逐条核对）**

- [S15] Playnite 10.51 使用指南（Windows Forum）：https://windowsforum.com/threads/playnite-10-51-guide-consolidate-steam-and-store-games-into-one-library.426776/ （双界面分工；本次抓取被截断，未逐字核对）。
- [S16] 其他评测：https://astroworldmc.com/minecraft-launcher-comparison-2026 、https://vgsources.com/whats-the-best-free-minecraft-launcher/ 、https://razergamingseries.com/best-minecraft-launchers/ （原稿引用，本轮未核对）。
- [S20] GDLauncher 官网 https://gdlauncher.com/ （七产品对比表）；Prism Debian appstream：https://appstream.debian.org/sid/contrib/metainfo/prismlauncher.html （原稿引用，本轮未核对）。

**低置信 / SEO 镜像与下载站（⚠ 待核实）**

- [S17] HMCL 官方仓库：https://github.com/HMCL-dev/HMCL （仓库存在已确认；功能细节主要来自 [S18] 低置信来源，未逐项从官方文档核对）。
- [S18] HMCL 低置信来源：https://m.3dmgame.com/soft/393329.html 、https://www.onlinedown.net/soft/10096288.htm 、https://www.mcshuo.com/resource/87 。
- [S19] PCL2 官方仓库：https://github.com/Hex-Dragon/PCL2 （README 指向 https://github.com/Meloong-Git/PCL ；官方下载 https://meloong.com/pcl ）；功能细节主要来自低置信来源：https://xiazai.zol.com.cn/baike/543507.shtml 、https://baike.baidu.com/item/PCL2/67508324 、https://pcl2.cc/ （非官方域名，本轮未核对）。SEO 镜像站 prismlauncher.app / .pro / .io、hmcl.computer 仅作旁证，不作为结论唯一来源。

## 9. 收口核验记录（2026-12-16）

本轮复核方式：GitHub API / 官方页面 / raw 文件抓取（`web_search` 接口本轮 401 不可用，只能对已知 URL 定向核对，不能新发现来源）。详细逐条记录见 `docs/evidence/v15/T-103/来源核验记录.md`。

| # | 核对对象 | 结果 | 对文档的影响 |
|---|---|---|---|
| 1 | Modrinth v0.18.0 发布说明 | 确认 Play 页替换 Home+Library、图标生成器、创建实例菜单搜索、改进空态 | 保留〔S1〕并补链接 |
| 2 | Modrinth v0.23.0 发布说明 | 确认 Library 安装状态/Owner 筛选、“Shared by”、共享实例 | 保留〔S2〕 |
| 3 | Modrinth v0.12.5 发布说明 | 确认 Worlds 搜索/筛选对齐 Content、空态与 Content 对齐并带添加/浏览入口 | 补齐来源〔S3〕（原稿未列版本号） |
| 4 | Modrinth 官方 Theseus 文档 | 确认 Tauri（Rust 后端）+ Vue.js 前端 | 保留〔S4〕 |
| 5 | Prism 12.0.0 官方发布说明 | 确认模板文件夹、单 Mod 锁定更新、启用计数、`modrinth://`、双击进服务器/存档、Qt 6.11.2 | 保留〔S7〕，补全依据 |
| 6 | Playnite issue #3396 | GitHub API 原文：数据库未加载完成即显示 “No games found ...”；状态 open | 保留〔S10〕 |
| 7 | GDLauncher Carbon 官方 README | “written from the ground up in rust and solidJS”；旧 GDLauncher 已重写并停用 | **修正**原稿「Electron 系（Carbon 重写仍 Web 栈）⚠」与 Avoid「Electron/重框架/构建链 \| GDLauncher⚠」 |
| 8 | power-user-patterns.md 原文 | 确认 Speed is the feature、Ctrl/Cmd+K 统一入口、面板快捷键提示、undo、方向键/Enter/Esc；**未见**「结果不重排动画」「焦点回触发元素」「Linear 设置搜索」 | 删去对这些细节的 Raycast / Linear 归属，改为松光设计约束或标未核实 |
| 9 | folly.io 评测 | CurseForge App 由 Overwolf 构建、广告支持、可选独立版或 Overwolf 版；ATLauncher 服务器托管 | 修正「Overwolf 常驻」为「广告支持、可选 Overwolf 版」〔S14 二手〕 |
| 10 | ATLauncher 官方源码 | `InstanceInstaller.java` 含 `showModsChooser` 字段 | B9 来源升级为官方源码〔S13〕；逐文件清单仍标二手待核实 |
| 11 | `docs/design/platform-decision-2026-12.md` | 头部写明「决策建议，供 L0 / 用户裁决」；§③ 结论「不做」 | **修正**「T-90 决策③已定不做」为「T-90 建议不做（待裁决）」 |
| 12 | `docs/features.md:89`、`docs/api-reference.md:181` | 默认官方源、BMCLAPI 手动可选项、测速只给推荐、v1.0.11 起停用自动换源（D1 合规决议） | 补齐 Avoid「多下载源自动切换」内部出处 |
| 13 | 松光落点抽查 | feature-map §1–§8；`ui/js/launcher.js:3015-3031`（VIEWS 10 条、NAV_PARENT）；`ui/js/api.js:1018`（`/api/stats`）；`data-menu-action` 15 项；`.dl-filter-bar` / `.pt-filter-bar` / `#instMenuLayer` / `#modalHost` / `.pg-island` 等选择器在代码中存在 | 落点引用与代码/文档一致 |

**范围自检**

- `git show --stat dd3dcaf`：原提交只有 1 个 md 文件（155 行），未改业务代码；原工作树 `.cindy-worktrees/tranquil-galileo` 保持只读未动。
- 本稿收编只新增文档（`docs/design/overhaul-2026-12/01-benchmark-product.md` 与 `docs/evidence/v15/T-103/` 证据）；未改 `ui/**`、`dev/**`、`scripts/**`、`.github/**`；未 `git commit` / `git push`。

## 10. 未验证边界（诚实声明）

1. **只读了搜索摘要与官方页面文本，未整页抓取所有页面、未看截图、未实机操作任何竞品**；矩阵评分是基于 changelog / 官方功能说明 / 多篇评测交叉的推断，个别格（尤其 HMCL / PCL2 的性能与空态格）置信度低，已在表中逐格标 ⚠。
2. HMCL / PCL2 的功能细节主要来自下载站与 SEO 站（[S18] / [S19]），官方仓库 / 官网功能文档未逐项核对；「百线程」「四源自动切换」「XAML 背景音乐」等表述**待核实**。
3. Modrinth Quick Play 的 MC 启动参数兼容性（B13）、整合包 optional 标记在 `.mrpack` / CF 清单中的实际字段（B9）、下载任务后端 per-file 粒度（B4）、依赖图后端接口（B6）**待核实**（分别交 T-105 / 阶段 2）。
4. 竞品版本时点不一（Prism 12.0、Modrinth 0.23 / 0.24 系、GDLauncher Carbon 2.0.x、ATLauncher、HMCL、PCL2），后续阶段 2 方案引用前应复核 changelog。
5. 松光侧对照基于 feature-map 与三份设计文档 + 本轮代码抽查（VIEWS / NAV_PARENT / `/api/stats` / 选择器计数），**未做真机走查**；「8 视图」口径：feature-map 一级导航实为 7 视图，加灵动岛为第 8 个「面」；`VIEWS` 10 条目中 home / worlds / servers 经实例子页签到达。
6. 本轮外部核对受工具限制：`web_search` 接口 401 不可用；CurseForge 官网 HTTP 403；所有标「二手 / 未核实」的链接未逐条打开，引用前请按 §8 置信度复核。
7. 其他未展开项：T-105 交互架构细节、T-106 量化基线、T-109 性能实验数据不在本报告范围，本报告只提供对标结论与方向性输入。
