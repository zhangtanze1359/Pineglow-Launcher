# v1.5 UI/UX 革新 · 00 总方案（T-103～T-109 汇总）

> **状态**：阶段 1 总方案（汇总定稿，**待白砚独立复核、Human 批准后进入阶段 2 实施**）。文中所有门禁放宽口、基线修订与方向决策，均需按 §7 的审批路径生效；批准前按现行门槛与现状执行。
> **撰写**：观澜（业务 / T-103、T-109、总方案）· 2026-12-16 · 基线 `main@d51908e`（T-107 收口提交；`ui/**`、`dev/**`、`scripts/**`、`.github/**` 与 T-105/T-106/T-107 核对基线一致）。
> **输入**：七张卡的九份已复核文档（`01`–`04`、`06`–`10`；哈希见 §9.1）。文中 `NN-xxx.md §x` 均指 `docs/design/overhaul-2026-12/` 下对应文件。
> **边界**：本文只写总方案与验收口径；不改 `ui/**`、`dev/**`、`scripts/**`、`.github/**`，不改任何现有门禁，不 `git commit` / `git push`。
> **读者**：L0 / Human（拍板）、后续实施卡执行人（按批次取用）、白砚（独立复核）。

**输入与已复核状态**

| 卡 | 交付物 | 复核状态 | 本方案取用 |
|---|---|---|---|
| T-103 | `01-benchmark-product.md` | 白砚独立验收通过（5/5） | 对标定位、十二条原则、Keep/Borrow/Avoid、B1–B14 优先级 |
| T-104 | `02-visual-audit.md`、`03-design-language.md`、`mockups/`（5 HTML + 6 PNG，含 1 张浅色）、`before/`（8 张现状截图） | 白砚独立复核通过（含 T-108 收口时的 4 处修正） | 45 条现状问题、方向 A 规范、mockup 资产 |
| T-108 | `06-direction-b.md`、`07-motion-spec.md`、`mockups-b/`（2 HTML + 2 PNG + CSS/JS） | 白砚独立复核通过 | 方向 B 概念、组件/动效规范与降级/断言 |
| T-105 | `04-interaction-architecture-audit.md` | 白砚独立复核通过 | 21 条缺陷、P0×4/P1×6、PF-01..12、后端待核结论 |
| T-109 | `08-perf-preliminary.md` + `docs/evidence/v15/T-109-perf-probe/` | 白砚独立复核通过 | A/B 原始数据、热点 H1–H4/R1–R5/V1–V4、O1–O6 |
| T-106 | `09-baseline-and-gates.md` + `docs/evidence/v15/T-106/` | 白砚独立复核通过 | N=7 四类基线、Phase 0/1 自动验收门 |
| T-107 | `10-gate-constraints.md` | 白砚独立复核通过（4/4） | 41 条五类约束、W-01～W-07 放宽口 |

**总方案一页结论**

1. **视觉方向**：以 **方向 A「林间夜光 / Pineglow Nocturne」** 为 v1.5 唯一落地基线；定向吸收方向 B 的 3 项（列表平面化/发丝分隔、加载器身份色小面积使用、逐组件动效降级与 A1–A9 断言）；不采用 B 的系统式标题栏/竖栏外壳、手绘 Hero 插画与整套扁平风格。
2. **信息架构**：一级导航保持 `feature-map.md` 的 7 项；默认路由收口为单一「实例工作台」（`home` 并入 `installations`，保留旧 `#home` 别名至少一个版本；`worlds`/`servers` 仍为实例子页签）；`content` 与 `downloads` 不合并；设置保持 10 个子分区（9 个 `data-sub` + 快捷操作 `#set-quick`）。
3. **v1.5 范围**：基座（token/主题、共享组件与状态、外壳/导航/命令面板/实例速览/灵动岛、设计走查）→ 7 个页面批次 → T-105 P0/P1 统一收口 → 性能轻量 O1–O5 → 可访问性与稳定性 → 自动验收门与四道门基线 → 单文件 EXE 真机十视图验收 → 交付报告。**B4/B5/B6/B7/B8/B9/B11–B14 与方向 B 整体风格不在 v1.5**（原因见 §1.5）。
4. **量化目标**：首屏不加载 three 三件套（0 B）、首屏脚本 ≤1,000,000 B；DCL ≤150 ms、FCP ≤180 ms、TaskDuration ≤0.15 s、首屏长任务 0 次；冷启到开玩 ≤2 次操作；运行时错误全 0；所有门禁 Phase 0 通过、Phase 1 按项逐门切换（§5、§8）。
5. **前提**：本方案与 mockup 先交 Human 批准；7 项门禁放宽口（W-01～W-07，尤其 W-01/W-03/W-04/W-05）需主理人 + Human 批准后才生效；未获批前按现行门槛执行。

## 1. 设计方向决定（对应要求①）

### 1.1 决定

- **主方向**：采用**方向 A「林间夜光 / Pineglow Nocturne」**——`03-design-language.md`（token / 组件 / 布局 / 动效规范）+ `mockups/`（5 页 HTML、6 张 PNG，含 1 张浅色）作为 v1.5 唯一视觉与组件基线。
- **定向吸收方向 B 三项**（不改 A 的外壳与主体语言）：
  1. **列表平面化**：借鉴 `06-direction-b.md` §1/§4 的「单一平面 + 1px 发丝分隔、选中行 2px 指示条」用于实例列表、新闻行、下载任务行、设置行（`07-motion-spec.md` §1.2 `.plane`/`.inst`/`.srow`）；Hero、KPI、内容卡仍用 A 的面板/卡片。
  2. **加载器身份色**：仅用于 6px 圆点或 36px 字块 12% 混底（`06-direction-b.md` §5），不用于大面积填充；若纳入 #10 token 落地，必须登记 token 与主题工作室派生白名单（走 W-04 流程）。
  3. **动效降级与断言**：`07-motion-spec.md` §2.4–§2.6 的 `prefers-reduced-motion`、低性能降级与 A1–A9 断言纳入 `ui-visual-contract` / T-106 门禁；数值 token 与 A 完全一致（120/200/320 ms、`--ease-out`）。B 的 M01–M18 逐项明细作为实施参考；B 新增的 160 ms 页面淡入、Hero 萤火呼吸等非三档时长/可选装饰动画**不列为 v1.5 必需项**，如需引入须 T-104/T-106 评审。
- **不采用方向 B**：40px 系统式标题栏 + 232px 竖栏外壳、手绘月夜松林 SVG Hero 作为 v1.5 交付资产、4 级表面色阶与「无渐变/无外发光扁平主按钮」整套风格、B 的浮层尺寸（620/480px）。B 文档、概念稿与 `mockups-b/` 保留为 v1.6+ 备选与动效参考，不删除。

### 1.2 理由（对标依据与落地成本）

| 维度 | 方向 A | 方向 B | 取舍理由 |
|---|---|---|---|
| 对标承接 | 一屏一个主任务、单主色克制、三态分离、玻璃只给浮层、统一 filter 语法，直接承接 `01-benchmark-product.md` §2 十二原则与 Keep/Borrow/Avoid | 同样承接原则，但「操作系统的静室工作台」偏氛围探索 | A 与 T-103 定位「Modrinth 的玩为中心 + Prism 的实例深度 + Raycast 的键盘效率」更贴合：54px 顶栏承载全局 Ctrl+K 触发、导航与实例侧栏，玩与启动居中；B 把导航、实例、账户同置一栏，全局入口与横向效率弱化 |
| 交付覆盖 | 5 页高保真 HTML + 6 张 PNG（含浅色 1 页）、完整 token 对照（现有值 → 目标值）、核心组件规范、稳定选择器映射、对比度实测与缺口修正 | 2 页暗色稿（01/02）、概念 CSS 882 行（含硬编码色值）、无浅色、无主题兼容、浮层只在 CSS 中未画面稿（`06-direction-b.md` §8） | A 覆盖全部页面/组件/状态且已记录对比度；B 落地需补齐浅色、主题派生、插画资产与全部页面，回归面与周期更大 |
| 与 T-105/T-106/T-107 衔接 | token 落在 `visual-overlay.css` + 主题白名单（W-04）；组件直接对应现有稳定选择器；玻璃三档与 `glass-standard` 已覆盖命令面板/抽屉 | 新增 `--surface-2/3`、`--loader-*`、`--gold`、`--on-accent` 等 token 与加载器身份色，需扩充白名单与派生公式；外壳改动触发 W-05 与更多选择器守卫 | A 改动面小、门禁路径已由 T-107 登记；B 的概念 CSS 需重写为 token 体系 |
| 风险 | 浅色仅 01 有画面稿、`warn/danger/success` 浅色沿用派生（需实现时复核）；已给出 3 处浅色对比度修正 | 依赖自绘插画与暗色场景；`01-workbench.html` 仍保留「按住 0.8 秒启动」草稿文案（`06-direction-b.md` §3.1/§8-4），与 T-103/T-104/T-105 单次点击启动冲突 | A 的已知缺口可通过规则修正；B 需额外解冲突并补资产 |

### 1.3 信息架构与命名决定（不改 7 个一级视图集合）

1. **一级导航**：保持 `docs/feature-map.md` §1 的 7 项及 `data-nav` 顺序：`installations`（实例/默认首页）→ `content`（资源）→ `playtime`（游玩统计）→ `skins`（皮肤）→ `news`（新闻）→ `downloads`（下载）→ `settings`（设置）。界面显示名、页面 H1 与导航同名（可加一句副标题），以 `feature-map.md` 为唯一权威并统一写入 `i18n.js`；A/B 草稿演示名（如 mockup 顶栏 6 项、04 左栏草稿名）不进入实现（`03-design-language.md` §2.6）。
2. **默认路由与子页签（批准 T-105 P0-2 的合并方向）**：默认入口改为单一「实例工作台」`installations`；当前 `home` 与 `installations` 合并展示职责，`home` 作为别名路由/旧 hash 兼容保留至少一个版本；`worlds`/`servers` 继续作为实例子页签经 `data-subtab` 到达；`VIEWS` 10 条兼容期保留（`launcher.js:3015-3026`、`NAV_PARENT` `launcher.js:3030-3031`）。落地需同步 `feature-map.md` 与导航/子页签守卫测试，触发 T-107 **W-05**（待 Human 批准前不得改导航结构与守卫）。
3. **`content` 与 `downloads` 不合并**：保留两个独立导航项与两个视图；方向 A `mockups/02-downloads-discover` 仅提供两页共享的视觉语言（页头搜索、sticky 筛选条、卡片/版本行）。页面 H1 与导航同名，「版本下载与一键装机」等展示性短语放副标题（`03-design-language.md` §2.6 说明）。
4. **设置子分区**：保持 `feature-map.md` §3 的 10 个子分区及顺序：外观、Java 与内存、下载与网络、账号、AI 诊断、更新、存储与清理、运行日志、高级设置（以上 9 个为 `.settings-subnav [data-sub]` 侧栏项）+ 快捷操作（页内独立卡 `#set-quick`）。布局按方向 A `mockups/04-settings`：左栏 236px 垂直子导航 + 右栏单列卡片（限宽 780px），替代现状 9 个横排标签；稳定选择器 `.settings-subnav [data-sub]` 与 `#set-*` 保持不变。
5. **浮层层级与 z-index 契约**：按 `03-design-language.md` §8：钉住态灵动岛 1100 > 命令面板 1080 > 抽屉/模态 1060 > 上下文菜单 1040 > Toast 1000；顶栏 20；筛选条 10；保留层 skip-link 2000、拖放提示 9999。Esc 从最上层逐层关闭，关闭后焦点回触发元素；同一时刻至多一个输入型浮层（命令面板与抽屉互斥）；筛选条、列表、卡片一律不用 `backdrop-filter`。
6. **导航右键/顶栏动作收敛**：顶栏右侧按 `03-design-language.md` §9.1 与体检 S9：最多保留 1 个主图标按钮，音效改图标状态切换，恢复区/打开目录收进更多菜单或图标按钮；用户可见界面不出现「Avalonia + WebView2」等实现术语（体检 H-05）。

### 1.4 启动与交互主口径（跨页统一，统一 T-103/T-104/T-105/T-108 冲突）

- **启动**：首页移除「继续玩」横幅与 Hero「按住 0.8 秒启动」两套入口（体检 H-01、IA-07）；合并为 Hero 唯一的单次点击主按钮（`#btnPlay` 保留）、右侧独立下拉按钮（`#launchMore` 对应启动菜单 `#instMenuLayer[data-menu-kind="launch"]`）；启动菜单项显示快捷键；Enter 快捷启动当前选中实例（T-103 B2）。长按防误触**不得作为唯一启动路径**（PF-09 / A2）；运行中/失败状态用非阻塞状态行与灵动岛反馈，不阻塞主按钮。
- **空/错/加载三态**：`loading → ready | empty | error` 严格分离（`03-design-language.md` §9.9）；loading 期间只渲染骨架/加载态，加载完成前禁止渲染空态（T-103 原则 3、Playnite #3396 反面）；空态带 CTA，错误态带原因+重试；保留现有 data 钩子与 id（`data-pt-empty/error`、`data-ss-empty/error`+`#ssRetry`、`.news-error`+`#newsRetry`、`.download-retry-btn`），新组件统一 `.pg-state` + `data-state`（`03-design-language.md` §9.9）。
- **写后回读**：保存类操作完成后回读服务端状态再渲染（`phase-ui-quality-v1.3.md` §3.1 / T-63 教训），主题抽屉、实例设置、Mod 启停、分组编辑统一；抽屉会话内禁止 `goTo` 销毁自身。
- **任务反馈单通道**：后台任务统一经灵动岛聚合 + 各视图内明细行；不新增独立 toast 进度条（灵动岛关闭时保留 `.dl-pill-wrap` 回退路径，`feature-map.md` §2）。
- **可逆/不可逆**：启停、切换、筛选不打断；删除实例/版本/存档等不可逆操作保留确认框；破坏性动作默认不用危险填充色，收进更多菜单或文字/图标按钮；键盘/焦点契约见 §6。

### 1.5 v1.5 范围与明确不做项

| 类别 | 项 | 决定与依据 |
|---|---|---|
| 纳入 v1.5 | 视觉/设计系统/外壳/7 页改造、命令面板（T-103 B1）、启动提速（B2）、空态纪律（B3）、键盘导航（B10，并入 T-105 P1-3）、T-105 P0/P1、O1–O5（T-109）、可访问性与稳定性、自动验收门 | §3–§8 与后续任务 #10–#24；均有明确实施卡与可判定验收 |
| 延后 / 不在 v1.5 | **B4 下载逐条透明**（T-105 §4 核实后端 `VersionDownloadQueueItem.cs:5-25` 无 per-file 字段，需先扩 DTO/事件；v1.5 保留任务级进度与重试） | 依赖后端能力；列入 v1.5.x/后续需求池 |
| 延后 / 不在 v1.5 | **B5 实例分组+自定义图标**（T-105 §4：`GameInstance`/`AppConfig` 无分组/自定义图标字段，需数据模型+API+迁移） | 后端数据模型；单独立项 |
| 延后 / 不在 v1.5 | **B6 内容页安装状态筛选+依赖预览**（T-105 §4：搜索响应 DTO 无依赖树，需新预览接口/DTO）、**B8 实例模板**（无模板服务/协议）、**B9 整合包 optional 勾选**（导入器未解析 optional） | 依赖后端新能力；B6 保留 P1 规划，B8/B9 暂缓 |
| 延后 / 不在 v1.5 | **B7 单 Mod 锁定更新+抽屉启用计数**（未在 T-105 审计范围，需前后端设计）、**B11 `.mcm`/深链**、**B12 设置内搜索**、**B13 Quick Play**、**B14 列表密度** | 无对应实施卡，或依赖宿主协议/MC 版本兼容/未核实事项；B12 被命令面板覆盖大半；转入需求池 |
| 不做 | 方向 B 整体风格与手绘 Hero 资产、布局/字体/背景音乐级自定义、实时共享实例、Fullscreen 模式、广告/Overwolf、自动换源、Electron/重框架换栈、列表 stagger 动画、空态闪烁、输入重排动画 | `01-benchmark-product.md` §3.3 Avoid；B 文档保留备选 |
| 后续观察 | O4 app-icon 额外请求与 PNG 无损优化（先定位发起方）、O6 CSS 精简（视觉落地后按覆盖率再评估）、H4 58 ms 长任务归因、V3 skins 首开耗时（O1 落地后复测） | `08-perf-preliminary.md` §5.2；不写成已归因结论 |

## 2. 新视觉语言与设计系统要点（对应要求②；逐项追溯 T-104/T-108）

> 完整值以 `03-design-language.md` 为准，本节给实施与验收必须遵守的要点与追溯；所有 token 同时登记 `scripts/check-css-tokens.cjs` 覆盖范围与 `ui/js/theme-studio.js:57-74` 白名单（W-04）。

### 2.1 颜色 token（暗色默认 + 浅色成对；`03-design-language.md` §2.1–§2.4）

| 类别 | Token 与目标值（暗 / 浅） | 说明 |
|---|---|---|
| 画布/表面 | `--bg #080d0d / #f3f7f5`；`--side #0c1212 / #e9f0ed`；`--surface #111918 / #ffffff`；`--card #141e1d / #ffffff`；`--card-2 #182422 / #f6faf8`；`--input #0b1111 / #edf3f0`；`--overlay #121b1a / #ffffff` | `--card` 拆为独立值；浅色来源仅 01 页，其余派生需真机复核 |
| 文字 | `--fg #f1f6f4 / #10201b`；`--fg-2 #c2d1cc / #355048`；`--muted #7f958e / #5e7870`；`--ink #041c14 / #ffffff` | 浅色 `--muted`/`--info` 小字限制见 §2.2 对比度硬规则 |
| 强调 | `--accent #4dd8a8 / #0f9b6e`；`--accent-hover #6ae6bc / #14b380`；`--accent-bright #95f4d3 / #19c98f`；`--accent-deep #24926e / #0b7855`；`--accent-t #76ecc3 / #0b7a57`；`--accent-dim rgba(77,216,168,.12) / rgba(15,155,110,.10)`；`--accent-border rgba(77,216,168,.32) / rgba(15,155,110,.28)`；`--moon-gold color-mix(in srgb, var(--accent) 24%, #f6e7bd) / #c78b1b` | 主 CTA、进度、活动指示；`--moon-gold` 仅 Hero 星月/浮饰 |
| 状态 | `--info #78c4ff / #2578d4`；`--success #4ade80`；`--warn #f5b95b`；`--warn-soft rgba(245,185,91,.12)`；`--warn-border rgba(245,185,91,.34)`；`--danger #ff7b91`；`--danger-soft rgba(255,123,145,.12)`；`--danger-border rgba(255,123,145,.38)`；`--danger-t #ff9fb0` | 浅色 `success/warn/danger` 沿用主题派生（未画面稿，实现时校验） |
| 描边/玻璃底 | `--hair rgba(206,238,226,.085) / rgba(16,32,27,.09)`；`--hair-soft rgba(206,238,226,.048) / rgba(16,32,27,.055)`；`--surface-hover rgba(206,238,226,.055) / rgba(16,32,27,.045)`；`--spec-top` 顶部高光；三档玻璃底色 `color-mix` 派生 | 草稿 `--hair-2` 与现有 `--hair2` 统一用 `--hair2`，兼容期 `--hair-2: var(--hair2)`（`03-design-language.md` §2.3，W-04 白名单同步） |

**主题工作室兼容**（`03-design-language.md` §2.4）：8 语义键 `accent / bg / surface / surface2 / border / text / muted / danger` 不新增可编辑键，只调整派生关系与默认值；暗色默认更新为 `accent #4dd8a8 / bg #080d0d / surface #111918 / surface2 #182422 / muted #7f958e`，浅色默认 accent 统一 `#0f9b6e`；`.pgtheme` 导入导出格式与既有 profile 兼容逻辑不变。`--card`、`--hair-2`、`--glass-*-base`、`--moon-gold`、`--warn-*` 等新增/变更 token 必须进白名单与派生公式。

**对比度硬规则**（`03-design-language.md` §2.5，静态实测；实现浅色时不得照搬 mockup）：
- 浅色 `--muted` 在 `--bg`/`--side`/`--input` 上为 4.42/4.13/4.25（<4.5）：正文/关键说明禁止这样用，改用 `--fg-2` 或置于 `--surface`/`--card-2`。
- 浅色 `--accent` on `--surface` = 3.54：仅用于图形/大字/边框，不用于小字正文；浅色 `--info` on `--bg` = 4.12：仅限图标/大字。
- 浅色主按钮：`--ink` on `--accent` 仅 3.54（不达 AA）；必须用 `--accent-deep #0b7855` 作底配白字（5.48）或深色字 `#10201b` on `#0f9b6e`（4.77）。
- 暗色核心组合均通过 AA/AAA（`--fg` 17.91/16.35、`--fg-2` 11.30/10.11、`--muted` 5.61/5.02、`--accent-t` 12.38、`--danger-t` 9.22 等）。玻璃/半透明层与背景图上的最终对比度需 #23 真机取色复测。

### 2.2 字体、数字与格式（`03-design-language.md` §3）

- **字族**：`--font-d`（Display，品牌/Hero/页面标题/大数值）、`--font-b`（正文/标签/按钮）、`--font-m`（等宽数字/版本/路径/时间/kbd）；只用系统字体栈，不引外部字体/CDN。
- **字号**：保持 7+1 档 `{11,12,13,14,16,20,28,34}px`，字重只用 `{400,600,700}`（700 仅品牌字标、主按钮文字、岛内/警示数字）；页面级 H1 统一 28px，Hero 标题 34px 仅展示档（`03-design-language.md` §3.2）。
- **数字与时长**：所有数字用 `--font-m` + `tabular-nums`；主数值/图表/表格用 `15h 20m` 形式（整点省略分钟），说明句/无障碍文本用中文单位 `15 小时 20 分`，同一区块不混用；百分比 `53%`/`<0.1%`；日期 `2026-12-01 – 2026-12-16`；加载器名首字母大写（`Fabric / Forge / NeoForge / Quilt / OptiFine / Vanilla`）；主数值与版本号 `white-space: nowrap` 防折行（体检 I-04/P-03）。

### 2.3 间距、外壳、栅格与首屏收口（`03-design-language.md` §4）

- 4px 基数间距 token `--space-1..6/8`（4/8/12/16/20/24/32/40px，具体用途见 `03-design-language.md` §4.1）。
- 外壳（1440×900 参考画布）：顶栏 54px；侧栏 236px（替代现状 288px）；主内容内边距常规页 `22px 28px 28px`、设置右栏 `26px 40px 40px`；页面区块间距 16px（图表双栏 14px）。
- 栅格：游玩总览 `310px repeat(4, minmax(0,1fr))` gap 12；主图表 `minmax(0,1.4fr) minmax(0,1fr)` gap 14；底部两栏 `minmax(0,1.05fr) minmax(0,1.25fr)`；推荐 Mod 3 列 gap 12；版本行 `220px minmax(0,1fr) auto` gap 16 padding 14 18；设置左子导航 236px + 右单列限宽 780px；浮层宽度：命令面板 560px、实例速览抽屉 408px、灵动岛展开 384px。
- **第一屏收口规则**：1440×900 下首屏必须在完整区块边界结束（参考值底边 ≤880px），不得以半张卡/半行作首屏末尾（体检 S4，涉及 6/8 页）；达到收口只能按「删重复信息 → 收紧页头 chrome → 最后缩间距」顺序，不得把 13px 正文压到 12px 以下（`03-design-language.md` §4.3）。

### 2.4 圆角、阴影与描边（`03-design-language.md` §5）

- 圆角：`--r-xs 4`、`--r-control 8`、`--radius 10`、`--r-card 14`、`--r-hero 20`、`--r-island 22`、`--r-pill 999`；新增圆角只能加 token，不得散落 px。
- 阴影：`--shadow-1`（静止卡片/面板：`--spec-top` + `0 4px 16px rgba(0,0,0,.28)`；浅色 `0 1px 2px rgba(16,32,27,.05), 0 6px 18px rgba(16,32,27,.06)`）、`--shadow-2`（浮层/悬停：`inset 0 1px 0 rgba(255,255,255,.10), 0 18px 44px rgba(0,0,0,.48)`；浅色 `0 14px 36px rgba(16,32,27,.14)`）；主按钮强调光晕 `0 8px 24px color-mix(in srgb, var(--accent) 26%, transparent)`；不新增其他自定义阴影。
- 描边：面板/卡片默认 `1px solid var(--hair-soft)` + `--shadow-1`，hover 边 `--hair2`；可交互控件 `1px solid var(--hair)`，选中 `--accent-border`；卡片内部块只用底色差（`--card-2`/`--input`）+ `--hair-soft` 且不加阴影，禁止卡中卡（体检 S3）。

### 2.5 玻璃材质与预算（`03-design-language.md` §6；T-107 BD 类）

| 档位 | 底色（暗） | blur | 用途 |
|---|---|---|---|
| `glass-subtle` | `color-mix(in srgb, var(--bg) 78%, transparent)` | 12px | 顶栏、侧栏底部状态条 |
| `glass-standard` | `color-mix(in srgb, var(--surface) 84%, transparent)` | 18px | 命令面板、实例速览抽屉、主题抽屉、弹窗 |
| `glass-elevated` | `color-mix(in srgb, var(--surface) 88%, transparent)` | 24px | 灵动岛展开/钉住态、右键菜单、Hero 浮卡 |

- **硬约束**：单页有效 `backdrop-filter` ≤6 处且只用于浮层（顶栏、灵动岛、命令面板、抽屉、菜单、弹窗）；内容/list/卡片/筛选条/Hero 内部一律不用；每个玻璃层必须有 `@supports not (backdrop-filter: blur(1px))` 纯色回退与 `html[data-glass="off"]` 回退；玻璃底色一律 `color-mix` 跟随 `--bg`/`--surface`。
- **现状与风险**：T-106 运行时冷启/六视图后 `backdropNodes=6` 已顶满上限；T-107 静态正则把 `backdrop-filter: none` 与 `@supports` 探测也计入 6 条（有效 blur 声明实际 4 条）。新增命令面板/速览抽屉打开态必须保证单页有效 blur 节点 ≤6（复用/合并旧层，不得净增超限）；W-03 仅调整静态计数口径且需先获批。

### 2.6 核心组件规范（`03-design-language.md` §9；`07-motion-spec.md` §1.2）

| 组件 | 关键规格 | 目标选择器/复用 |
|---|---|---|
| 顶栏 Topbar | 高 54px；品牌 28×28 + 名称 14/700 + 版本号 11 mono；`.nav-pill` 高 30px pill 12/600，active `--accent-dim` + `--accent-t` + 内描边；`.cmd-trigger` 高 30px 含 `.kbd`；`.icon-btn` 30×30；窗口按钮 26×26 | 沿用 `.nav-item[data-nav]`、`#instMenuLayer` 等稳定选择器；新 `.pg-topbar`/`.pg-cmd-trigger` |
| 侧栏 Rail | 宽 236px；padding 14 12 12；gap 12；`.rail-search` 高 32px；`.rail-chip` 高 24px；实例项点击区 ≥44px 高、选中 card 底 + accent-border + 2px 渐变指示条；`.rail-add` 高 34px；`.rail-foot` 环境摘要 | `.inst-card[data-inst]`、`.pg-side-search`、`.rail-add` 等（新结构须保留 hooks 或按 W-05 流程迁移） |
| 实例 Hero | radius 20px、`--surface` 底 + `--hair` 边 + `--shadow-1`、min-height 248px、padding 24 28 22；eyebrow 12/600 accent-t + 圆点；标题 34/600；单行 meta + `.meta-pill` 24px；主按钮组 `.btn-launch` 高 44px + 下拉 36px；次按钮 `.btn-ghost` 高 44px | `#btnPlay` 保留；`#launchMore`；`#btnContinueLast` 移除入口 |
| 按钮层级 | 主启动 `.btn-launch` 44px/radius 10；主按钮 `.btn-pri` 32–34px/radius 8；次按钮 `.btn-sec` 32px；轻按钮 `.btn-tint` 28px（卡片级动作）；幽灵 `.btn-ghost` 30–44px；危险幽灵 `.btn-danger-ghost` 34px；图标 `.icon-btn` 30×30；岛内 `.ie-btn` 30px。**每视图填充主按钮 ≤1**；focus-visible 2px `--accent` 外环 + 2px offset；disabled `opacity .5` + `not-allowed`；主按钮 loading 保持宽度 | `#btnPlay`、`.btn-launch`、`.btn-pri`、`.btn-tint` 等；禁止对卡片级动作使用绿色填充 |
| 面板/卡片/KPI/列表行 | 面板 padding 16 18 或 18 20、radius 14、`--surface` + `--hair-soft` + `--shadow-1`、区块 gap 12–14；面板头 14/600；KPI 卡 padding 16、label 12/600 muted、value 20/600 mono、sub 11px muted、spark `aria-hidden="true"`；内嵌行 `--card-2`/`--input` 底 radius 10 padding 10 12 无阴影；设置行 padding 15 20 + 顶部分隔；版本行见 §2.3；新闻卡图区 ≤160px、无图用按实例/分类派生的微渐变封面，禁止 3 卡重复同一占位 | `.panel`、`.card`、`.stat-card`、`.set-row`、`.ver-row`、`.footer-row` 等现有/新增类 |
| 徽标/胶囊/键帽 | accent 胶囊 24px pill（accent-dim/border/t）；中性胶囊 22–24px pill（card/card-2 + hair + fg-2）；警告 24px（warn-soft/border）；危险 24px（danger-soft/border）；`.kbd` padding 2 6 / 4px、mono 11px；同一行最多 1 个 accent 实心胶囊；标签只表状态/属性，不承载点击 | `.ui-chip`、`.meta-pill`、`.loader-chip`、`.kbd` 等 |
| 输入/分段/开关/滑杆/筛选条 | 输入/搜索高 32px radius 8、`--input` 底 + `--hair`、focus 边 accent-border + 3px accent-ring；分段 `.seg` 容器 `--input`、按钮 26/28px、active accent-dim + accent-t + 内描边，每组一个 active；筛选条 sticky top 0、padding 10 14、radius 14、`--surface` + `--hair-soft` + `--shadow-1`、**无 backdrop-filter**、组标签 11/600 muted、重绘不销毁焦点；开关 40×22 pill（保留原生 checkbox/aria 语义与空格切换）；滑杆轨道 6px、滑块 14px、数值 mono | `.dl-filter-bar`、`.pt-filter-bar`、`.rail-search`、`#dlSearchInput`、`#ptInstanceFilter`、`#memSlider`、`#toggleGlass` 等 |
| 浮层三件套 | 命令面板 560px radius 14 `glass-standard`；灵动岛展开 384px radius 22 `glass-elevated`；实例速览抽屉 408px radius 14 `glass-standard`；输入型浮层互斥；结果列表不做重排位移动画；z-index 按 §1.3-5 | `#pgIslandHost .pg-island`、`.pg-island-ie-*`、`#toggleDynamicIsland`、`#modalHost[data-drawer="true"] .modal`；新 `#pgPalette.pg-palette`、`.pg-inspector` |
| 空/错/加载态 | 状态机与文案结构见 §1.4；loading 骨架 `--card-2` 高亮 hair、不改变布局高度、reduced-motion 关闭动画；empty 容器跨整行（`grid-column: 1/-1`）、padding 24、radius 12、图标 20px + 标题 14/600 + 说明 12px muted ≤2 行 + 主/次动作；error 同构，错误色仅图标/边（danger/danger-border），文字仍 fg/fg-2，重试 `.btn-tint` | 统一 `.pg-state` + `data-state="loading\|empty\|error"`；保留现有 `[data-pt-empty]`、`[data-pt-error]`、`[data-ss-empty]`、`[data-ss-error]`、`#ssRetry`、`.news-error`、`#newsRetry`、`.download-retry-btn` |

### 2.7 图标与插画（T-107 IC 类；`03-design-language.md` §9.10）

- `ui/js/icons.js` 是唯一 UI 图标源（Lucide 子集、ISC、24 网格、默认 `stroke-width="1.6"`、`aria-hidden="true"`，26 个必需图标）；禁止第二套图标库或 CDN；内容图标必须走本地 `/api/content/icon`，禁止上游 URL 进 DOM。
- 新 UI 图标一律并入 `icons.js` 并同步 `REQUIRED_LUCIDE_ICONS` 与守卫测试；7 个 JS 文件有裸 `<svg>` 上限（icons 1、launcher 5、skins 2、playtime 2、skin-visuals 2、content 1、settings 1），其余 `ui/js/*.js` 上限 0；方向 A 使用 `icons.js` 图标与 CSS 遮罩剪影（`--pine-mask-*`），不新增手绘 Hero 资产；如确需领域插画/裸 SVG 走 **W-06**（待批）。
- B 的 14 个缺失图标若被借鉴，按 `06-direction-b.md` §7 并入 `icons.js`，不新增第二套图标库。

### 2.8 动效规范（`03-design-language.md` §7；`07-motion-spec.md` §2）

- 时长三档：`--dur-fast 120ms`、`--dur-base 200ms`、`--dur-slow 320ms`；缓动 `--ease-out cubic-bezier(0.22, 0.61, 0.36, 1)`；`--ease-spring cubic-bezier(0.2, 0.9, 0.2, 1.04)` 仅用于灵动岛展开的轻微过冲，不用于按钮回弹；不引入三档之外的默认过渡。
- 允许属性：`transform`、`opacity`、颜色/背景/边框/阴影颜色过渡（`07-motion-spec.md` §2.1/§2.6 A1 白名单：background-color、color、box-shadow、border-color、transform、opacity）；禁止 width/height/top/left/margin/padding 过渡；禁止列表逐项 stagger；禁止高频区（进度条、日志、下载 tick、图表柱）加动画；禁止 `requestAnimationFrame` 常驻循环（灵动岛 tick 除外且隐藏暂停）；`will-change` 仅在浮层开合动画期间加、结束后移除。
- `prefers-reduced-motion: reduce`：全站 `animation/transition` 时长 ≤0.01ms 或 none，`.btn:active` 无 transform；JS 动效（Hero 萤火/胶囊切换等）用 `matchMedia` 跳过并监听变化；减动效下保留全部状态表达（圆点静态颜色、开关位置、滑杆数值、焦点环、静态骨架）；不以动画作为唯一状态提示，无 ≥3Hz 闪烁。
- 可验收断言：采用 `07-motion-spec.md` §2.6 的 A1–A9（transition/animation 白名单、进度/列表零动画、reduced-motion、backdrop 计数与回退、焦点可见、页面隐藏暂停、热区尺寸、加载态纪律），纳入 `ui/tests/ui-visual-contract.test.cjs` 与 T-106 门禁（具体落点见 §4、§8）。

## 3. 页面改造清单与交互改造（对应要求③）

> 以下 7 个一级视图逐页给出「改什么 / 保留什么 / 验收判据」；验收判据均为可执行的断言、命令或截图证据，页面批次对应 §4。问题编号引用 `02-visual-audit.md`，规范条目引用 `03-design-language.md`，性能/交互目标引用 `04-interaction-architecture-audit.md` §6 与 `09-baseline-and-gates.md` §4。

### 3.1 installations（实例工作台 / 默认首页）— 批次 A（#14）

- **改什么**：
  1. 路由与外壳：按 §1.3-2 合并 `home`+`installations` 为单一默认「实例工作台」；`worlds`/`servers` 保留实例子页签；侧栏实例列表 + 主区单选中实例 Hero（`02-visual-audit.md` §3.1/§3.2、`mockups/01-workspace-home.png`）。
  2. Hero 与启动：单次点击主按钮 `.btn-launch` 44px + 下拉按钮 36px（`#btnPlay` 保留、`#launchMore` 保留）；移除 `#btnContinueLast` 继续条与「按住 0.8 秒启动」文案；状态移入 eyebrow「准备就绪 · 上次游玩 …」；元信息去重为单行 meta + `.meta-pill` 版本胶囊；`openDir`/实例详情为幽灵次按钮（`03-design-language.md` §9.3/§9.4；体检 H-01/H-02；T-105 P0-3、PF-09）。
  3. 统计卡：3 张任务结果导向卡（按 mockup 01 方向，如本周游玩 / 模组健康度 / 存档与备份），数据必须取自已存在接口；若某指标无数据源，用已有指标替代并在实施记录注明，不新造后端（体检 H-03）。
  4. 侧栏与实例列表：实例项按 B 借鉴的平面列表样式（`.inst-item`，padding 10、radius 10、active card 底 + accent-border + 2px 渐变指示条，点击区 ≥44px）；加载器/版本/默认徽标统一按 §2.6；仅保留侧栏一个实例搜索框（移除主区 `#instanceSearch`）；导入/新建收进侧栏底部 `.rail-add`/次级入口，导入状态不使用浏览器原生「未选择任何文件」文案（体检 I-01/I-02/I-05）；底部环境摘要卡 `.rail-foot` 替代 v1.0.11/Avalonia/WebView2 等实现术语（体检 H-05）。
  5. 弹窗/菜单：实例菜单按 §2.6 统一按钮层级与快捷键提示；15 个 `data-menu-action` 与 `SG.__test__` 钩子保持可用；AI 诊断/二分等差异化入口保留（`03-design-language.md` §9.8）。
- **保留什么**：灵动岛 5 场景契约与 `#toggleDynamicIsland`；`#instMenuLayer[data-menu-open]`、`.inst-menu-panel[data-menu-kind]`、`data-menu-action` 15 项与 `SG.__test__.openInstanceMenu*`/`closeMenuPanel`（`feature-map.md` §6 语义保留）；实例启动/停止/导入/从已有目录添加/新建实例/诊断/日志/截图/恢复等既有能力；`/api/stats` 最近会话与 `launchInFlight` 防重复启动守卫；`.inst-card[data-inst] [data-more]`/`#btnHomeInstances` 等主流程钩子必须在新结构上有对应元素或按 W-05 流程迁移（不得静默删除）。
- **验收判据**：
  - 冷启后 `.nav-item.active[data-nav="installations"]` 且 `aria-current="page"` 同步（T-106 A1 Phase 1 / T-105 P0-2）；旧 `#home` hash 仍可进入同一工作台（别名回归测试，至少保留一个版本）。
  - 首页只有一个填充主按钮；`#btnPlay` 单次 click 触发启动，主路径 ≤2 次操作（目标 1 次，PF-09/A2）；无「按住 0.8 秒」文案、无 `#btnContinueLast` 第二启动入口；`launchInFlight` 防重复通过行为测试。
  - 同屏仅一个实例搜索框；无原生「未选择任何文件」可见文案；用户可见界面无 Avalonia/WebView2 等术语。
  - 1440×900 首屏在完整区块边界收口（底边 ≤880px）；与 `mockups/01-workspace-home.png`（暗）及 `01-workspace-home-light.png`（浅）设计走查通过（偏差登记）；15 个动作枚举与键盘/Esc/焦点测试通过；DOM/样式/backdrop/错误门均满足当前 Phase 0 门（`09-baseline-and-gates.md` §4.2）。
  - 证据：inventory/css-tokens/closure 门 exit 0；ui-smoke 首页场景（暗/浅、loading/empty/error、启动流程）截图+JSON；至少一次真实 WebView2（`verify-ui-pages-live.cjs --app <EXE>`，实例工作台与子页签）；无 console/page error。

### 3.2 content（资源：Mod / 资源包 / 光影）— 批次 B（#15）

- **改什么**：
  1. 命名与页头：H1 用导航名 + 说明副标题（`03-design-language.md` §2.6），移除侧栏/面包屑/主标题三套命名（体检 C-03、S1）；页头一行放标题/说明/单搜索框/来源分段（占位与既有功能一致）；移除工具栏重复的实例/版本/加载器信息（体检 C-05）。
  2. 卡片网格：2 列 536px 卡改为 3 列 `.mod-grid`（`repeat(3, minmax(0,1fr))`，gap 12）；卡内 44px 徽标/本地图标（优先 `/api/content/icon`，占位不可 6 卡同一立方体）、作者、2 行描述、下载量/版本标签；卡片安装动作改 `.btn-tint`（28px，accent-dim/accent-border/accent-t），禁止 `.mod-install` 绿色填充；页头/页面级填充主按钮 ≤1（如「一键创建并安装」所在场景）（体检 C-01/C-02；`03-design-language.md` §9.4/§9.5）。
  3. 筛选与搜索：sticky 筛选条（`.dl-filter-bar` 同构语法，**无 backdrop-filter**，radius 14，组标签 11/600 muted，每组一个 active）；分类（模组/整合包/光影/资源包）与加载器筛选集中到筛选条/分段，搜索不孤立在页头；保留 `.content-tab` 子页签与现有筛选语义（体检 C-05、S6；`03-design-language.md` §9.7）。
  4. 状态与文案：加载/空/错三态组件化（`.pg-state`），content 空态补 CTA（T-105 ST-03）；加载完成前不闪空态；加载器/版本大小写统一（Fabric/NeoForge 等）；错误态原因+重试；占位图规范（体检 C-04、S5）。
- **保留什么**：内容子页签（`.content-tab`）与分类切换；搜索、一键安装、已安装检测、来源切换等既有能力与后端接口；本地图标接口 `/api/content/icon`；`mock`/离线（`file://`）路径；稳定选择器与测试钩子（`.content-tab`、`.mod-card`、`#contentSourceSwitch` 等，若类名调整须保留等价钩子并同步测试与 feature-map）。
- **不在 v1.5**：B6「已装/可更新/未装筛选 + 安装前依赖树预览」——T-105 §4 已核实搜索 DTO 无依赖树、需后端新接口/DTO；本版不做相关 UI，不出现不可用的假入口。
- **验收判据**：
  - 1440×900 下 3 列卡片网格；首屏完整收口（≤880px）；卡片安装按钮为 `.btn-tint`（无绿色填充批量安装按钮）；页面级填充主按钮 ≤1；每张内容卡有可区分图标/封面，无 6 张连续相同占位。
  - 仅 1 个搜索框；sticky 筛选条存在且计算样式无 `backdrop-filter`、组标签齐全、每组仅一个 active；工具栏无重复实例/版本信息。
  - content 空态有主/次 CTA并可操作；loading 阶段无空态节点；error 态有原因+重试；加载器名称大小写一致。
  - 证据：门禁三门 exit 0；ui-smoke content 场景（暗/浅、loading/empty/error、筛选重绘不销毁焦点、安装按钮层级）截图+JSON；真实 WebView2 截图（页面批次验收）；无 console/page error；T-106 Phase 0 门通过。

### 3.3 playtime（游玩统计）— 批次 C（#16）

- **改什么**：
  1. 筛选先于结果：时间范围（`.seg`）、实例选择、日期段移到页头/总览带之前（`mockups/03-playtime.png`）；保留 `.pt-filter-bar` 稳定选择器与 sticky 语义（`position: sticky; top: 0`、**无 backdrop-filter**）、筛选重绘不销毁焦点；保留既有 120 天/起止日期校验（体检 P-01；`03-design-language.md` §9.7；T-103 原则 9）。
  2. 布局与首屏：总览带 `310px repeat(4,minmax(0,1fr))` gap 12（`#ptSummary`、`#ptHeroTotal`、4 个 `[data-pt-kpi]` + sparkline）；主图表 `1.4fr/1fr`（`#ptTrend` + `#ptRanking`）；底部 `1.05fr/1.25fr`（`#ptTreemap` + `#ptSessions`）；六块内容在 1440×900 内完整收口（参考底边 ≤846px）（体检 P-02；`03-design-language.md` §4.2/§4.3）。
  3. 视觉与数据表达：面板/卡片按 §2.3/§2.4 统一 token 与阴影；KPI 标签/数值/说明层级；时长格式按 §2.2 统一：主数值/图表/表格用 `15h 20m` mono + tabular-nums，说明句统一中文单位，同一区块不混用（体检 P-03）；排行行主体点击筛选、跳转入口降为明确标签/次级按钮或 hover 动作（保留 `[data-pt-pick-instance]` 与 `[data-pt-open-instance]`）（体检 P-04）。
  4. 状态与交互：`data-pt-empty`/`data-pt-error` 保留并纳入统一三态组件；loading 不闪空态；错误态原因+重试；tooltip/图例/最近会话/跳转实例行为保持；减小重绘动画（数值变化不做位移动画）（`feature-map.md` §8）。
- **保留什么**：`feature-map.md` §8 全部区域与稳定选择器（`#ptSummary`、`#ptHeroTotal`、`[data-pt-kpi]`、`.pt-filter-bar`、`[data-pt-range]`、`#ptFrom`/`#ptTo`、`[data-pt-apply]`、`#ptInstanceFilter`、`[data-pt-clear]`、`#ptResetFilter`、`#ptRangeLabel`、`#ptError`、`#ptDailyCard`、`#ptTrend`、`#ptRankCard`、`#ptRanking`、`#ptChartCard`、`#ptTreemap`、`#ptTreemapLegend`、`#ptReadout`、`#ptSessionsCard`、`#ptSessions`、`[data-pt-more-sessions]`、`[data-pt-empty]`/`[data-pt-error]`/`[data-pt-retry]`）；既有统计口径/数据接口；筛选与焦点行为。
- **验收判据**：
  - `.pt-filter-bar` 存在、位置在结果之前、计算样式 `position: sticky` 且无 `backdrop-filter`；筛选重绘后焦点保留（已有/新增行为测试）；120 天与日期校验回归通过。
  - 1440×900 首屏包含全部六块且无半卡截断（真实截图复核）；主数值/说明时长格式一致（静态/单测）；排行筛选与跳转两个可点目标语义分离。
  - loading 期间无空态；空态 CTA、错误态原因+重试可操作；无 console error。
  - 证据：门禁三门 exit 0；ui-smoke playtime 场景（筛选、空/错态、焦点保留、截图暗/浅）报告+PNG；真实 WebView2 截图；T-106 Phase 0 通过。

### 3.4 skins（皮肤）— 批次 C（#16）

- **改什么**：
  1. 空态：已保存皮肤空态移出 `.skins-grid` 单格（容器外层或 `grid-column: 1/-1`），改为图标 20px + 标题 + 一行说明 + 主/次动作（「选择本地皮肤」/「浏览资源库」），宽度按内容区（≥320px）（体检 SK-01/SK-05；`03-design-language.md` §9.9）。
  2. 错误/回退态：预览失败改为「发生了什么 + 原因 + 就地 CTA（选择本地 PNG/重试）+ 登录入口」，保留 `#skin2dFallback`/`#skinFallbackMessage`；无内容时停用或降级「重置视角/暂停旋转」；保留 `showFallback(t('skin.webglFallback'))` 路径（体检 SK-02；T-109 O1 fallback）。
  3. 去重：移除画布上方重复的只读「经典模型」胶囊（`#skinHeaderModel` 改为画布下方等宽说明），只保留右侧可切换 `.skin-model-segment` 一处（体检 SK-03）。
  4. 首屏收口：调整预览画布与右栏保存列表高度，让「浏览资源库」等按钮完整可见、底部下一分区从完整边界开始（体检 SK-04；`03-design-language.md` §4.3）。
  5. 视觉与按需加载衔接：应用方向 A token/组件；O1 落地后进入 skins 才加载 `vendor/three.min.js`、`js/skin3d-core.js`、`js/skin3d.js`（three→core→skin3d），加载中显示既有加载态、失败/WebGL 不可用走 fallback，不新增第二套错误 UI（`08-perf-preliminary.md` §5.1 O1；批次 #19 实现，#16 负责页面结构与态）。
- **保留什么**：3D 预览、模型切换（经典/Slim/Alex）、本地 PNG 预览、账户登录/切换、已保存皮肤列表、`#skin3dContainer`、`#skinsGrid`、`#btnBrowseSkin`、`#skin2dFallback`、`#skinFallbackMessage`、`.skin-model-segment` 等既有选择器与功能；不引入外部模型/字体/CDN。
- **验收判据**：
  - 空态/错误态容器跨整行、含主/次 CTA 且可点击；无内容时不再展示误导性的操作按钮；只存在一处模型切换控件。
  - 1440×900 截图底部无半截按钮/半截卡片；加载中显示加载态（不闪空态）；WebGL 不可用时 fallback 文案与入口完整。
  - O1 落地后：冷启首屏 three 三件套字节 = 0（V1 Phase 1）；skins 首次切换 ≤200 ms（T2 Phase 1）且首次进入出现加载态；重复进入不重复加载、失败走 fallback 的行为测试通过（W-01 获批后的新增断言）。
  - 无独立方向 A mockup 页：以 `03-design-language.md` §9.9/§9.3/§9.4 规范 + 实拍截图（暗/浅、空/错/加载态）作设计走查依据（`02-visual-audit.md` §5-4 如实声明）。
  - 证据：门禁三门 exit 0；ui-smoke skins 场景（空态/回退态/模型切换/截图）；真实 WebView2 截图（含首次进入 skins 加载过程）；T-106 Phase 0/Phase 1 对应门。

### 3.5 news（新闻）— 批次 D（#17）

- **改什么**：
  1. 页头与命名：页面唯一 H1 恢复 28px/600，与导航同名（「新闻」），副标题/状态行 12px `--muted` 固定一行；移除 `.news-library-title` 20px 造成的「二级页」观感（体检 N-03/S8；`03-design-language.md` §3.2/§2.6）。
  2. 列表布局：3 列网格中第 4 张孤行/截断改为按 3 列或 2 列规划，首屏只含完整卡片（底边 ≤880px），或固定 3 张 + 下方完整「加载更多」；单卡高 ≤400px、媒体区 ≤160px（体检 N-02；`03-design-language.md` §4.3/§9.5）。
  3. 封面与卡片：禁用 3 张卡重复同一 `MINECRAFT NEWS` 占位（`.news-full-art`）；无图时按实例/分类派生微渐变封面（`--cover-from`/`--cover-to`）或改紧凑无图卡；标题 16/600、摘要 13px muted、动作 `.btn-tint`/文字链接（体检 N-01；`03-design-language.md` §9.5）。
  4. 状态与离线：加载骨架（`.news-skeleton-card`/`.loading-state`）、空态带 CTA、错误 `.news-error`/`#newsRetry` 保留并统一三态；loading 不闪空态；`mock`/`file://` 与断网路径保持（`feature-map.md` §7）。
- **保留什么**：`news.js` 既有卡片渲染/刷新与状态逻辑、`.news-error`/`#newsRetry`、`data-news-state`、mock 拦截 `/api/news` 的确定性口径；不把公网超时判为前端回归（`feature-map.md` §7）。
- **验收判据**：
  - H1 为 28px 且全页仅一个 H1；首屏卡片完整无截断；连续 3 张卡不再出现相同占位图（DOM/截图断言）。
  - loading 阶段无空态；空态有 CTA；错误态有原因+重试；mock 下 `{state:'ready'|'empty'|'error'}` 三态场景通过（`feature-map.md` §7）。
  - 无独立方向 A mockup 页：以规范 + 实拍截图（暗/浅、三态）作设计走查依据。
  - 证据：门禁三门 exit 0；ui-smoke news 场景（ready/empty/error、截图）；真实 WebView2 截图；T-106 Phase 0 通过。

### 3.6 downloads（下载）— 批次 B（#15）

- **改什么**：
  1. 命名与页头：H1 与导航同名（「下载」），队列区块标题可用「下载任务」；消除侧栏「下载队列」/H1「下载」/右栏「下载任务」三套命名（体检 D-01/S1；`03-design-language.md` §2.6）；保持 `content` 与 `downloads` 两个独立导航项不合并。
  2. 筛选条：sticky `.dl-filter-bar`（无 backdrop-filter，radius 14，padding 10 14）；版本类型用 `.seg`（正式版/测试版/候选/预览/全部），加载器用中性 `.loader-chip`（26px，active accent-dim + accent-border + accent-t），每组前加 11/600 muted 组标签，每组仅一个 active；保留 `#dlSearchInput`、`[data-vfilter]`、`[data-lfilter]`、`#dlOnlyInstalled`（体检 D-02；`03-design-language.md` §9.7）。
  3. 版本行与操作：版本行 grid `220px minmax(0,1fr) auto` gap 16 padding 14 18；状态胶囊统一（可用=accent、预览=warn、暂无=neutral 灰）；「加载器」改明确加载器/齿轮图标；危险动作（删除）默认态改为文字/图标按钮或收进更多菜单，不再每行红色描边；每视图填充主按钮 ≤1（体检 D-03；`03-design-language.md` §9.4/§9.6）。
  4. 两栏布局与首屏：按 `mockups/02-downloads-discover.png` 消除右栏单卡后大面积空白——采用左侧固定 236px 队列栏（进行中任务 + 当前下载源 + 已缓存版本）+ 右侧主列（筛选条 + 版本行 + 推荐 Mod），或在任务为空时合并单列/让队列常驻侧栏（体检 D-05）；首屏在 900px 内完整呈现 3 个版本行 + 1 个展开安装条 + 3 张推荐卡，不截断第 4 张卡（体检 D-04；`03-design-language.md` §4.2/§4.3）。
  5. 任务队列与状态：保留 `#dlTasks`、进度与任务状态；进度条/百分比等高频区零动画；任务行可读性提升；加载/空/错态统一（`.download-retry-btn` 保留）；隐藏页暂停轮询在 #18（PF-11）落地；**B4 逐文件透明不在 v1.5**（后端无 per-file DTO），不展示假文件列表。
- **保留什么**：`.dl-filter-bar`、`#versionList .version-item`、`[data-latest-badge]`、`[data-oneclick-install]`、`#dlTasks`、`#dlSearchInput`、`[data-vfilter]`、`[data-lfilter]`、`#dlOnlyInstalled`；一键安装、加载器可用性（可用/预览/暂无构建）、搜索、任务暂停/继续/重试、下载源切换（**D1 合规：默认官方源、BMCLAPI 手动可选项、不自动换源**，`docs/features.md:89`、`docs/api-reference.md:181`）。
- **验收判据**：
  - 筛选条分组标签齐全、每组仅一个 active、无 `backdrop-filter`；版本行布局与状态胶囊样式符合 §2.6；删除等危险动作已降级；页面填充主按钮 ≤1。
  - 1440×900 首屏完整展示 3 个版本行 + 展开安装条 + 3 张推荐卡，队列/右栏无大段空白；无半卡截断。
  - 空/错/加载三态正确（错误有原因+重试）；下载源切换行为不变且不自动换源；隐藏页轮询请求 = 0（#18/PF-11 落地后）；无 console error。
  - 证据：门禁三门 exit 0；ui-smoke downloads 场景（筛选/展开安装/空错态/截图）；真实 WebView2 截图；T-106 Phase 0 通过（O2/O4 后 Phase 1 V4 逐项切换）。

### 3.7 settings（设置，十子分区）— 批次 D（#17）

- **改什么**：
  1. 布局：改为左栏 236px 垂直子导航（`.subnav-item`/`.set-nav-item` 34px，active card 底 + accent-border 内描边 + accent-t，图标 + 13px）+ 右栏单列卡片（限宽 780px，`set-row` padding 15 20 + 顶部分隔），移除 9 个横排标签与双列 `.settings-grid`（体检 G-01/G-02；`mockups/04-settings.png`；`03-design-language.md` §4.2/§9.2/§9.7）。
  2. 子分区与命名：保持 `feature-map.md` §3 的 10 个子分区（9 个 `.settings-subnav [data-sub]` 项：外观、Java 与内存、下载与网络、账号、AI 诊断、更新、存储与清理、运行日志、高级设置；快捷操作 `#set-quick` 为页内独立卡）；卡片标题 14/600 中文正体，不用斜杠拼词；英文缩写仅保留官方名（Java、AI、HTTP、TUN 等）；搜索框移入左栏顶部 32px 单行，不再独占页头一行（体检 G-01/G-04；`03-design-language.md` §2.6）。
  3. 视觉与组件：设置行/卡片用 §2.4 的发丝线 + 无卡中卡；开关 40×22、滑杆 6px 轨道 + 14px 滑块、按钮层级按 §2.6；主题工作室入口 `#btnOpenThemeStudio`、状态胶囊开关 `#toggleDynamicIsland`、玻璃质感开关 `#toggleGlass` 等控件 token 化；主题工作室抽屉按 §2.6（`#modalHost[data-drawer="true"] .modal`，8 色编辑器、亮暗成对、`.pgtheme` 导入导出、背景图）。
  4. 主题基座与对比度：按 §2.1 更新暗色/浅色默认与派生映射；浅色对比度缺口按 §2.1 硬规则修正（`--muted`/`--accent`/`--info`/主按钮）；`.pgtheme` 格式与已有 profile 兼容；主题三态（预览/应用/冷启）保持一致（`01-benchmark-product.md` 原则 11）。
  5. 交互与本地化：设置保存/重渲染后焦点与滚动位置保持（ST-05、PF-12）；`goTo` 等会销毁自身的调用不得出现在抽屉会话；外壳/侧栏/设置硬编码中文补 `data-i18n`/`t()`（T-105 P1-4、AX-01）；危险操作（清理缓存/日志、删除账户等）保留确认框并用可访问弹窗实现（T-105 P1-3）；下载源设置按 D1 口径显示「不会自动切换镜像源」（`06-direction-b.md` §3.2 口径一致）。
- **保留什么**：`feature-map.md` §3 全部子分区与稳定选择器：`.settings-subnav [data-sub]`、`#set-appearance`、`#set-java`、`#set-download`、`#set-account`、`#set-ai`、`#set-update`、`#set-storage`、`#set-logs`、`#set-advanced`、`#set-quick`；`#btnOpenThemeStudio`、`#toggleDynamicIsland`、`#toggleGlass`、`#memSlider`、`#btnJrePath`、`#btnProxy`、`#btnAiManage`、`#btnCheckUpdate`、`#btnViewLogs`、`#btnOpenLogs`、`#btnSourceChange`、`#btnQuick` 等既有 ID 与功能；主题工作室 8 色/亮暗成对/`.pgtheme`/背景图/恢复默认；所有确认框语义与 D1 下载源行为。
- **验收判据**：
  - 1440×900 下左栏 236px + 右栏单列卡片；10 个子分区（9 data-sub + `#set-quick`）名称与顺序与 feature-map §3 一致；搜索框仅在左栏出现一次；首屏第二行卡片不截断（底边 ≤880px）。
  - 保存/重渲染后焦点与滚动位置保持（新增行为测试）；开关/滑杆/分段保留原生语义与键盘操作（空格/方向键）。
  - 主题 token：`--muted`/`--accent`/`--info`/主按钮浅色组合满足 §2.1 对比度硬规则（静态脚本 + 真机取色）；`.pgtheme` 往返兼容测试、主题三态冷启恢复测试通过；`--hair-2`/`--hair2` 统一方案落地（W-04 获批后）。
  - 危险操作均有确认框且键盘可操作；D1 下载源行为不变（不自动换源）；外壳/侧栏/设置无遗漏硬编码中文（静态扫描/测试）。
  - 证据：门禁三门 exit 0；theme-studio/a11y-keyboard 测试通过；ui-smoke settings 场景（各子分区至少可切换、保存后焦点、暗/浅、空/错态截图）；真实 WebView2 截图；T-106 Phase 0 通过，A1 Phase 1 随 #20 切换。

### 3.8 交互改造：命令面板（T-103 B1、T-105 P1-2；批次基座 #12 + #18 收口）

- **改什么**：新增 `Ctrl+K` 全局命令面板（`#pgPalette.pg-palette`，宽 560px、radius 14、`glass-standard`、`--shadow-2`、z-index 1080）；索引 **7 个一级视图 + 15 个 `data-menu-action` + 10 个设置子分区（含快捷操作）+ 最近实例**；动作注册表单一来源，菜单/面板/快捷键消费同一份（`feature-map.md` §1/§3/§6；`03-design-language.md` §9.8；`04-interaction-architecture-audit.md` P1-2）；结果显示快捷键提示（`.kbd`），方向键/Enter/Esc 全键盘可达；关闭后焦点回触发元素；与抽屉互斥（同一时刻至多一个输入型浮层）；结果列表不做重排位移动画；打开动画 200ms opacity + translateY(-6px→0)，关闭 120ms（`07-motion-spec.md` M09）；reduce-motion 直接显示。
- **保留什么**：15 个实例动作的既有 ID、回调与禁用条件不变；菜单先消费动作注册表、面板后消费（两阶段切换可回退）；`SG.__test__` 钩子可用；不新增后端接口。
- **验收判据**：PF-10/A3——动作注册表枚举覆盖 7+15+10+最近实例；任一目标从 Ctrl+K 起 ≤3 次交互；方向键/Enter/Esc/焦点归还测试通过；无重排位移动画；`backdropNodes` 峰值 ≤6；ui-smoke/真实 WebView2 操作截图；移动/桌面 1440×900 可用。

### 3.9 交互改造：实例速览抽屉（方向 A `mockups/05`；批次基座 #12）

- **改什么**：新增右侧实例速览抽屉（`.pg-inspector`/复用 `#modalHost[data-drawer="true"] .modal`，宽 408px、radius 14、`glass-standard`、`--shadow-2`，z-index 1060）；入口来自实例列表/实例卡动作或命令面板 Tab 预览；内容按 `03-design-language.md` §9.8：头部徽标 + 实例名 + 副信息（Fabric 0.16.10 · Java 21 · 4.0 GB）+ 状态胶囊；主体分组块（实例信息、更新提示条、2 列快捷入口如打开日志/目录/设置/截图/诊断/二分等）；底部左次/危险动作、右唯一主按钮「保存实例配置」；按 Esc 仅关最上层，焦点回触发元素；与命令面板互斥；抽屉内禁止 `goTo` 销毁自身（T-63 教训）。**仅使用现有数据与既有动作**：若概念稿中的「移出列表」等动作在现有后端/菜单无对应语义，不实现该伪动作，改用现有 `data-menu-action`（删除实例仍走确认框）；不新增后端字段。
- **保留什么**：现有 `#modalHost` 抽屉/焦点陷阱/滚动锁定行为；实例动作仍可从 `#instMenuLayer` 到达；破坏性动作确认语义不变；不引入新 API。
- **验收判据**：可从实例列表与命令面板打开/关闭；Tab 焦点陷阱、Esc 关闭最上层、关闭后焦点回触发元素（PF-12/A5）；抽屉内动作均为现有动作（枚举测试）；打开时有效 backdrop 节点 ≤6；1440×900 下 408px 宽度与内容无溢出/截断；ui-smoke/真实 WebView2 截图。

### 3.10 交互改造：外壳、导航与灵动岛（批次基座 #12 + 页面 A #14）

- **改什么**：
  1. 外壳：54px 顶栏（品牌区、7 项 `.nav-item[data-nav]` 横向胶囊导航、灵动岛槽、`.cmd-trigger` Ctrl+K、图标按钮/头像/窗口按钮）+ 236px 侧栏（实例搜索、实例列表、+ 新建实例、底部环境摘要卡）；顶栏右侧动作收敛（体检 S9/H-05）；导航 active 与 `aria-current` 同步，默认路由按 §1.3-2 收口（T-105 P0-2/P1-4；`03-design-language.md` §9.1/§9.2）。
  2. 灵动岛：保留 `feature-map.md` §2 的 5 场景（收起态/运行中极简/下载进行中/更新可用/备份恢复/一般提示）、展开态与 `#toggleDynamicIsland` 关闭开关；视觉按 `03-design-language.md` §9.8：收起 36px、半径 22px、`glass-elevated`（blur 24px/88%）；展开 384px、三列数据格 `.ie-cell`、底部按钮仅「结束进程」用危险色；`button.pg-island-pill` 补可访问名称（T-106 A1 Phase 1 要求无名交互控件 0）；页面隐藏时暂停 tick/呼吸（现有 `dynamic-island.js:710-738` 行为保留并扩展到新动画）；玻璃计数与回退符合 §2.5。
  3. 主题/全局反馈：顶栏/侧栏/弹窗/抽屉/菜单/Toast 走 §2.3–§2.6 token；不新增独立 toast 进度条（§1.4）；统一 `.pg-state` 与确认弹窗；焦点环 2px accent。
- **保留什么**：`feature-map.md` §2/§6 所有灵动岛与导航稳定选择器（`#pgIslandHost .pg-island`、`.pg-island-pill`、`.pg-island-ie-*`、`#toggleDynamicIsland`、`.nav-item[data-nav]`、`#instMenuLayer` 等）；灵动岛关闭后 `.dl-pill-wrap` 回退；路由别名与 10 个视图可达（W-05 获批后按批准范围同步测试）。
- **验收判据**：冷启 `.nav-item.active[data-nav="installations"]` 且有 `aria-current="page"`；顶栏仅 7 个 `data-nav` 且顺序按 feature-map；灵动岛 5 场景与关闭开关回归测试通过；`button.pg-island-pill` 有可访问名称；单页有效 backdrop ≤6、静态 blur 计数符合当前/获批口径；reduced-motion 与 hidden 暂停断言通过（A1/A4/A7）；ui-smoke + 真实 WebView2 截图。

## 4. 实施批次与每批验证方式（对应要求④）

> 批次与后续任务 #10–#24 一一对应；每批由执行者在自己的 `_worktrees/` 工作树完成，**执行者不自签**，由白砚独立复跑关键命令并记录证据。`docs/evidence/` 被 `.gitignore:116` 忽略，属正常（证据落盘可查，长期归档由 #24 汇总）。每批通用要求：不改 `.github/workflows/*` 通过条件、不删测试/不放宽断言、不把跳过写成通过；验收数字只在独立工作树得出（主工作区 `dotnet test` 假失败，AGENTS.md）；新增测试文件必须同步 `scripts/test-inventory.txt`；不引入构建链/外部 UI 库/CDN/遥测。

| 批次 | 任务卡 | 范围（对应 §3 / T-105 / T-109 / T-106 / T-107） | 准入 / 依赖 | 本批验证方式（全部留输出） |
|---|---|---|---|---|
| 0 批准 | — | Human 审阅本总方案、方向 A + 3 项 B 借鉴、mockup 截图与 §7 放宽口 | 白砚复核本总方案；主理人 + Human 批准；W-04/W-03/W-05/W-01 等按需批准 | 批准记录；未批准前不得进入 #10 及以后实施 |
| 1 基座 | #10 落地新设计 token 与主题基座（知微） | §2.1–§2.4 token/主题工作室映射与默认值；W-04（visual-overlay 纳入审计、白名单对齐）、`--hair-2`/`--hair2` 统一 | 批次 0；W-04 批准（或按未批路径：token 定义在受检三层 CSS 的 `:root`） | `node scripts/gates.cjs --only inventory,css-tokens,closure` 在 `_worktrees/` exit 0（css-tokens 通过且 token 数不降）；对比度脚本复核 §2.1 组合；theme-studio 测试通过；T-106 V2 静态预算检查（新增 CSS 若超 407,159 B 须走基线修订审批，不静默增长）；证据存 `docs/evidence/v15/<任务卡或批次>/` |
| 1 基座 | #11 落地共享组件与通用状态（青岚） | §2.6 按钮/表单/卡片/列表/弹窗抽屉/加载/空/错/Toast、`.pg-state` 状态机、三态与焦点环、A1–A9 视觉契约部分 | #10 | 门禁三门 exit 0；inventory 新增/更新 `ui-visual-contract.test.cjs` 断言通过（主按钮 ≤1、backdrop ≤6、reduced-motion、loading 不闪空态等）；`node --test` 相关组件/状态测试；T-106 Phase 0 运行时门；ui-smoke 组件/状态场景截图+JSON |
| 1 基座 | #12 落地应用外壳、导航与命令面板/实例速览等交互基座（玄策） | §1.3–§1.4、§3.8–§3.10；T-105 P0-2 路由/aria-current 同源修复（导航合并须 W-05 批准）、P1-2 动作注册表与命令面板、实例速览抽屉、灵动岛名义/外观 | #10、#11；W-05（批准后改导航/测试）、W-03（如新浮层触发静态计数） | 门禁三门 exit 0；动作注册表枚举测试、PF-10 覆盖率与 ≤3 交互测试、PF-12 浮层键盘/焦点测试；ui-visual-contract 新增外壳/浮层断言；ui-smoke 浮层场景（palette/inspector/island 展开）+ 截图；**真实 WebView2** `node scripts/verify-ui-pages-live.cjs --app <EXE>`（结构/路由/共享组件变更必跑）；T-106 Phase 0 门（N≥5） |
| 1 基座 | #13 基座设计走查与偏差修复（知微） | 对照 `03-design-language.md`、`mockups/` 与真实截图，逐项清单化偏差并修复 | #10–#12 | 1440×900 暗/浅截图（各页/浮层）与 mockup 对照记录；偏差清单逐条关闭；门禁三门与 ui-smoke 场景重跑；T-106 Phase 0 门；证据留档 |
| 2 页面 A | #14 实例工作台（installations）与实例操作/启动流程改造（玄策） | §3.1；T-105 P0-1（子页签/筛选解耦与统一刷新入口）、P0-2 页面部分、P0-3 首页启动单一入口；PF-09；W-05 如涉及路由守卫 | #13；W-05（如批准合并）；W-03（backdrop 计数）如触发 | 门禁三门 exit 0；ui-smoke 首页场景（启动流程、暗/浅、空/错态、截图）；行为测试：默认路由/active+aria-current、启动主路径 ≤2 操作、唯一主按钮、15 动作枚举、旧 #home 别名；真实 WebView2 首页及子页签截图（路由/结构变更必跑）；T-106 Phase 0 门（N≥5，独立工作树）；证据落盘 |
| 2 页面 B | #15 下载与发现（downloads）与资源管理（content）改造（青岚） | §3.2、§3.6；T-105 P0-4 状态机在 content/downloads 落地；O2/O4 相关请求可见；D1 下载源口径保持 | #14（批次顺序）；#11 状态组件 | 门禁三门 exit 0；ui-smoke content/downloads 场景（3 列网格/筛选条无 backdrop/展开安装/空错态/焦点保留，截图+JSON）；DOM/截图断言（单搜索、卡片按钮层级、首屏收口）；真实 WebView2 两页截图；T-106 Phase 0 门；证据落盘 |
| 2 页面 C | #16 游玩统计（playtime）与皮肤（skins）改造（玄策） | §3.3、§3.4；皮肤为 O1 按需加载的页面形态准备（加载态/fallback），O1 本体在 #19；T-105 P0-4 状态机接入 | #15 | 门禁三门 exit 0；ui-smoke playtime/skins 场景（筛选先于数据、sticky 无 backdrop、焦点保留、空/回退态、模型控件唯一、截图）；时长格式/四块首屏断言；真实 WebView2 两页截图；T-106 Phase 0 门；证据落盘 |
| 2 页面 D | #17 全局设置（settings 十子分区）与新闻（news）改造（青岚） | §3.7、§3.5；T-105 P0-4 状态机、P1-4 本地化在设置/新闻落地；主题工作室抽屉与浅色对比度规则 | #16 | 门禁三门 exit 0；ui-smoke settings（各子分区切换、保存后焦点/滚动、暗/浅）与 news（ready/empty/error）场景截图+JSON；theme-studio/a11y 测试；真实 WebView2 两页截图；T-106 Phase 0 门；证据落盘 |
| 3 交互/性能/无障碍 | #18 落地 T-105 确定的 P0/P1 交互与前端架构重构（玄策） | T-105 §5 剩余 P0/P1：P1-1 状态与请求收敛、P1-3 键盘/焦点/无障碍/确认体系统一、P1-4 本地化、P1-6 壳层减重；P0-1/P0-2/P0-3/P0-4 的跨页统一与回归；P1-5 与 #19 合并；PF-09..12 | #14–#17；W-05/W-03 等批准 | 门禁三门 exit 0（含新增测试）；PF-09/PF-10/PF-11/PF-12 行为测试（含 PF-11 hidden 期间请求数 0、PF-12 浮层枚举 100%）；`a11y-keyboard` 与新测试全绿；ui-smoke + 真实 WebView2 关键路径；T-106 Phase 0 及已达成 Phase 1 门（A1 需 P0-2/P1-3）/证据落盘；P1-6 必须分小提交、每步可回退、禁止大爆炸重写 |
| 3 性能 | #19 性能与轻量优化落地（冷启/资源/渲染，含 three.js 按需加载）（玄策） | T-109 O1–O5（O1 three/skin3d 按需、O2 重复请求/轮询收敛、O3 压缩+缓存验证头、O4 app-icon 如可定位、O5 live 不加载 api-mock）；P1-5；T-105 PF-01..08；W-01（+W-02）为前置 | #18；W-01 批准并完成脚本清单/闭包口径；O3 为 C# 改动需全套 C# 门 | 门禁四道（含 C# 全量）在独立工作树 exit 0；T-106 运行时门在独立工作树 `measure.mjs --runs 7` + `gate-eval.mjs --phase 1`（对应门切换后）且 `--phase 0` 不回归；O1 断言首屏 three=0 B、首屏脚本 ≤1,000,000 B；O2 断言 state/stats/downloads 各 1 次、instances 0、总请求 ≤39（O4 后 ≤37）；O3 新增 C# 测试（Content-Encoding 解压一致、Vary、304、index no-store、token 注入）；真机通道量化记录（单文件 EXE/WebView2，独立于 headless）；证据落盘 |
| 3 无障碍 | #20 可访问性与稳定性加固（焦点/键盘/对比度/减少动效/错误兜底）（青岚） | §6；T-105 P1-3 收口；T-106 A1 Phase 1、A2–A5（PF-09..12）收口；T-104 §2.5/§2.1 对比度修正；T-108 07 §2.6 断言 | #18、#19 | 门禁三门 exit 0；a11y-keyboard/焦点/滑杆/开关/reduced-motion/hidden 暂停/错误兜底测试全绿；T-106 A1 Phase 1（无名控件 0、冷启 nav aria-current 同步）与 A2–A5 对应门 PASS；静态+真机取色对比度记录；真实 WebView2 键盘走查/截图；证据落盘 |
| 4 门禁 | #21 落地自动验收门（把 v1.5 验收门接入本地门禁，不放宽现有条件）（青岚） | T-106 §4.5：新增静态预算测试文件（`ui/tests/v15-baseline-budget.test.cjs` 拟名）同步 `test-inventory.txt`；拟新增运行时门脚本 `scripts/v15-runtime-gates.mjs` / `gate-eval.mjs` 评估器；CI 化只允许新增 Job/步骤且需批准；不得改现有 workflow 通过条件 | #19、#20；W-01/W-03/W-04/W-05 等批准范围 | 门禁三门 exit 0；`gate-eval.mjs --phase 0` 11/11 PASS（若基线更新则记录新基线）；Phase 1 已达成门逐项 PASS；`run-inventory-tests.cjs --check` 双向一致；新测试不跳步、不弱化断言；`.github/workflows/*` diff 为空或仅经批准新增步骤 |
| 4 验收 | #22 全量四道门与基线刷新（独立工作树）（青岚） | 在独立工作树对目标 commit 跑 `node scripts/gates.cjs` 四道门并用 `node scripts/gates.cjs --baseline` 刷新 `docs/baseline.md`（只由该命令生成，不手改）；核对测试数与 `scripts/test-inventory.txt` 双向一致 | #21 | 四道门 exit 0（C# 全量、前端全量+清单、CSS token、资源闭包）；baseline 记录的新 commit/测试数与本批证据可追溯；C# 全量与前端通过数写入 #24 报告；证据落盘 |
| 4 真机 | #23 构建单文件 EXE 并跑真实 WebView2 全页验收（青岚） | 构建 win-x64 单文件 EXE；`verify-ui-pages-live.cjs --app <EXE>` 覆盖 10 个视图（7 一级 + home/worlds/servers 子页）+ 命令面板/速览抽屉/灵动岛展开；真实渲染截图、console error 记录；与 mockup/规范对照 | #22 | 真机十视图全部可达且无页面/console error；新浮层操作-截图；与 `mockups/`/规范走查记录；真机冷启/加载数据与 headless 门分开记录（不冒充）；证据落盘 |
| 4 收尾 | #24 v1.5 交付报告与证据汇总（观澜） | 汇总每批验收结果、门禁数据、真机证据、未验证边界与遗留项 | #23；白砚独立复核 | 报告引用原始证据（命令、exit code、测试数、截图目录、哈希）；结论与未覆盖项如实；无自签验收 |

**批次门禁补充**

- 每批结束后由白砚独立复核并在 `docs/evidence/v15/<卡号或批次>/` 留复核记录；执行者自测输出只作参考，不代替复核。
- 每批结束后回写 `.cindy/coordination/board.md` 与任务卡状态（按 AGENTS.md 协作规则）；不自动合并他人工作树，不 `git push`（推送由编排方授权）。
- 新增/修改的视觉或交互规则必须转成硬断言（`ui-visual-contract.test.cjs`、`ui-smoke` 场景、T-106 门禁脚本），不能只留在设计/评审文档中。

## 5. 性能预算与轻量目标（对应要求⑤）

### 5.1 基线与口径（`09-baseline-and-gates.md` §2–§3；`08-perf-preliminary.md` §3.6；`04-interaction-architecture-audit.md` §6.1）

- **以 T-106 N=7 校准基线作为门禁基线**：独立工作树 `D:/Projects/_worktrees/pg-t106-7da29c5`（`7da29c5`，`ui/` 与 `45b914d` 一致）+ 本地 mock 静态服务 + Edge 159 headless、1280×820、DPR 1、`--disable-gpu`、每轮全新浏览器 profile、7 轮取中位数。T-109 A/B 单样本（固定先 A 后 B）原始数据原样保留，只作根因与资源体积证据，不替代基线；两者差异见 T-106 §2.3/§1-4（T-106 中位 `dcl 190 / fcp 192 / TaskDuration 0.24 / 长任务 0`，T-109 单样本 `dcl 285 / fcp 272 / TaskDuration 0.362 / 长任务 1×58 ms`）。
- **不用 CDP `Performance.getMetrics.Nodes` 当页面 DOM 指标**（T-109 §3.6-3：跨运行不可比）；页面 DOM 用 `document.getElementsByTagName('*').length`，样式规则用可读 `document.styleSheets` 求和，backdrop 节点用计算样式计数。
- **本数据通道 ≠ 真机**：以上全部是本地 mock + headless Edge；真实 WebView2/单文件 EXE 冷启、解包、GPU/WebGL、缓存、真实数据规模是**独立验收通道**，由 #19 记录真机量化、#23 做全页真机验收，不用 headless 数据冒充。
- **阈值规则**：Phase 0 为即日回归门（11/11 通过，基线可执行）；Phase 1 为 v1.5 目标门，逐项在对应优化/重构验收后切换，阈值只收紧不放宽；若 T-105 目标宽于 Phase 0，保留更严的 Phase 0 阈值（T-106 §4.1）。任何基线/阈值修订必须按 T-107 + 主理人 + Human 批准并附新测量证据，不覆盖旧原始输出。

### 5.2 性能与轻量量化目标（`04-interaction-architecture-audit.md` §6.2/§6.3；`09-baseline-and-gates.md` §4.2；`08-perf-preliminary.md` §5–§6）

| 编号/门禁 | 指标与口径 | 当前基线（T-106 N=7 或注明） | Phase 0（回归门） | v1.5 目标（Phase 1） | 测法/门禁 |
|---|---|---|---|---|---|
| PF-01 / V1 | 首屏率先加载脚本字节（`resources` 中 `initiator=script` 的 `encodedBodySize` 求和 / 静态入口引用） | 1,671,046 B / 23 脚本（three 三件套 682,834 B，`defer`） | ≤1,671,046 B、脚本 ≤23、three ≤682,834 B 且仍在入口；`ui/js/*.js` 无未登记 | 首屏 three 三件套 = 0 B；首屏脚本总量 ≤1,000,000 B | 静态入口+磁盘字节求和（V1 静态）+ CDP `PerformanceResourceTiming` 求和（运行时）；N≥5 中位数；`gate-eval.mjs` |
| V2 | 入口静态总资源/CSS/图片 raw 字节 | 28 文件 2,124,749 B（CSS 407,159 / JS 1,671,046 / 图片 46,544） | 总 raw ≤2,124,749、CSS ≤407,159、图片 ≤46,544、missing=0 | 同 Phase 0（任何新视觉字节增长须先 T-107 登记+Human 批准修订，不静默增长） | `static-out.json`；`ui/tests/v15-baseline-budget.test.cjs` 拟新增 |
| PF-02 | 首屏主线程 `TaskDuration`（CDP `Performance.getMetrics`，导航后 readyState complete + 2,500 ms 窗口） | 0.24 s（T-109 A 单样本 0.362 s） | ≤0.36 s（中位数） | ≤0.15 s（N≥5 中位数） | CDP `Performance.getMetrics`，每轮新 profile，交替/固定顺序口径以 T-106 为准；`gate-eval` T1 |
| PF-03 / PF-04 | 首屏 `dcl` / `fcp`（Navigation Timing / Paint Timing） | 190 ms / 192 ms（T-109 单样本 285/272） | dcl ≤285 ms、fcp ≤288 ms、load ≤294 ms | dcl ≤150 ms、fcp ≤180 ms、load ≤294 ms | 同 T1；`getEntriesByType('navigation'/'paint')` |
| PF-05 | 首屏长任务（`PerformanceObserver('longtask')`，≥50 ms） | 0 次 / 0 ms（7/7；T-109 A 单样本 1 次 58 ms） | 中位数 0 且任一轮 ≤1 次、总时长 ≤100 ms | **全轮 0 次 / 0 ms**（任一 ≥50 ms 即 FAIL；记录 attribution 归因） | `gate-eval` T1 + 长任务归因脚本 |
| PF-06 / V4 | 首屏 HTTP 请求数与重复端点（服务端请求日志 / `resources` 条目） | 总请求 42–43（`/`1+CSS4+JS23+图标2–3+API12，含 news）；state/stats/downloads 各 2；instances 1；app-icon 2–3；fetch 12 | 总 ≤43；state/stats/downloads 各 ≤2；app-icon ≤3；instances ≤1；fetch ≤12 | state/stats/downloads 各 = 1；instances = 0；总 ≤39（O4 后 ≤37、app-icon ≤1）；fetch ≤12 | 服务端请求日志/资源条目；V4 门；O2/O4 证据 |
| PF-07 / N1、N2 | 冷启 DOM/样式/玻璃/动画/骨架/canvas；六视图切换后 DOM 累积与可达性 | 冷启 295 元素 / 2,609 规则 / 6 backdrop / 0 infinite / 0 skeleton / 0 canvas；六视图后 810 / 2,609 / 6 | elements ≤295、styleRules ≤2,609、backdropNodes ≤6（硬上限）、animatedInfinite=0、skeletons=0、canvas=0；六视图后 elements ≤810、styleRules ≤2,609、backdrop ≤6、animatedInfinite=0、6/6 视图可见且 `innerHTML.length>20` | 同 Phase 0（新视觉若需调整 DOM/规则，须 T-104 评审 + T-107 基线修订批准） | 页面求值 `getElementsByTagName('*').length` 等；N1/N2 门 |
| PF-08 / T2 | 六视图切换耗时（点击导航→视图可见且非空→一帧 rAF；每视图分别判定） | 中位数 ms：skins 134.8、downloads 20.1、content 17.9、playtime 39.5、settings 60.5、installations 28.0（T-109 单样本 skins 159、settings 76 等） | skins ≤205、downloads ≤40、content ≤35、playtime ≤60、settings ≤95、installations ≤45 | skins ≤200；其余保持 Phase 0 更严阈值（downloads ≤40、content ≤35、playtime ≤60、settings ≤95、installations ≤45；同时满足 T-105 PF-08 非 skins ≤100） | 同 T2 测法；N≥5 中位数；skins 单列 |
| 错误 / E1 | 运行时错误：window error、unhandledrejection、console.error、CDP exceptionThrown/consoleAPICalled(error)/Log error、Network.loadingFailed、HTTP≥400；测量自检 | 7 轮冷启 + 7 轮六视图切换全部 0；exit 0、browserExited、profilesCleaned | 全部计数 = 0；N≥5；`exitCode=0`、`fatal=null`、`allBrowserExited=true`、`allProfilesCleaned=true`、6 视图可达 | 同 Phase 0（fail closed：任何一项非 0/缺测→FAIL） | `gate-eval` E1；不得私加"警告忽略清单"（需 T-107 登记） |
| PF-09 / A2 | 冷启到开玩操作数（从首屏可交互到发出 `launchInstance` 的点击/按键/长按次数） | 首页两套入口：`#btnContinueLast` 1 次点击；`#btnPlay` 按住 0.8 s 或程序化 1 次 click（T-105 §6.3） | 基线待 #14 前补测（见 T-106 §4.3） | 主路径 ≤2 次操作（目标单入口单击 1 次可达）；长按不得作为唯一路径；无两套不一致入口 | live-launcher 场景计数 click/keydown 至 API 调用 + 真实 WebView2 复核；A2 门 |
| PF-10 / A3 | 命令面板覆盖率与可达步数 | 15 条（9 页面 + 6 快捷动作）；无 15 动作/10 设置子分区/最近实例（T-105 §6.3） | 随 #12 落地后测量 | 覆盖 7 视图 + 15 `data-menu-action` + 10 设置子分区 + 最近实例；任一目标从 Ctrl+K 起 ≤3 次交互；方向键/Enter/Esc/焦点归还全通过 | 动作注册表枚举测试 + 面板 DOM/键盘测试；A3 门 |
| PF-11 / A4 | 隐藏页面轮询/请求（`document.hidden=true` 时相关端点请求数/定时器唤醒） | 下载页 2 s 任务轮询、日志自动 tail 未暂停；胶囊 hidden 仍每 3 s 唤醒；灵动岛已暂停（T-105 §6.3） | 随 #18 落地后测量 | hidden 期间相关端点请求 = 0，相关定时器不唤醒（或仅延迟原子操作） | 单测 mock `document.hidden` + `visibilitychange` 计数；CDP 模拟隐藏页；A4 门 |
| PF-12 / A5 | 浮层键盘/焦点契约：modal/drawer/menu/palette/嵌套决策层的 Esc 只关最上层、Tab 陷阱、关闭后焦点回触发元素；重渲染后焦点/滚动保持 | modal/drawer/menu 已具备；嵌套批量更新决策层缺 Esc/焦点归还；设置整页重渲染丢焦点/滚动 | 随 #12/#18/#20 落地后测量 | 枚举浮层 100% 通过三类断言；重渲染操作后焦点/滚动保持（按组件白名单）；冷启与视图后 `.nav-item.active` 与 `aria-current` 同步 | `a11y-keyboard.test.cjs` 扩展 + 浮层枚举测试 + verify-ui 真机；A5 门 |
| 轻量/压缩（O3） | 静态压缩+缓存：gzip/Brotli 协商、ETag/Last-Modified/Cache-Control、304、`index.html` no-store | 现状不压缩、无验证头；静态潜力：28 文件 raw 2,124,749 → gzip 581,688（−72.6%）/ Brotli 530,490（−75.0%）（T-109 §3.5）；首屏耗时收益未在 WebView2 测 | — | 落地 gzip/Brotli + 缓存验证头；C# 测试断言 `Content-Encoding`/`Vary`/304/`index` 不可缓存且 token 替换生效；真机耗时收益需单独测量，不写成已证实 | `LocalApiService.StaticFiles.cs` 改动 + 新增 C# 测试；真机通道测量；不改变 V2 raw 预算 |

> 说明：T-106 当前基线 `V1/V4/T1/A1` 在 Phase 1 评估时为 FAIL，属预期（对应 O1/O2/O5、P0-2/P1-3 尚未落地）；Phase 0 为 11/11 PASS（`docs/evidence/v15/T-106/gate-eval-phase0.txt`）。轻量目标除上表数字外，还包括原则性约束：不引入外部 UI 库/CDN/字体/遥测，零构建、单文件 EXE、离线可用（`01-benchmark-product.md` §2 原则 10–11、T-104 §1 硬规则 6）。

## 6. 可访问性与稳定性要求（对应要求⑤）

### 6.1 可访问性（量化，`09-baseline-and-gates.md` §3.5/§4.2.5；`07-motion-spec.md` §1.3/§2.4–§2.6；`03-design-language.md` §2.5）

- **A1 静态不变量**（冷启 + 六视图切换后，DOM 静态审计）：
  - Phase 0：`duplicateIds=0`、`imgNoAlt=0`、`unlabeledFields=0`、`htmlLang` 非空；无名可见交互控件 ≤1 且仅允许 `button.pg-island-pill`；六视图后 `.nav-item.active` 与 `aria-current` 同步（冷启不一致为已知缺陷，Phase 0 不阻塞）。
  - Phase 1（#20 前达成）：无名可见交互控件 **0**（必须给 `button.pg-island-pill` 补可访问名称）；冷启与六视图后 `navActiveAriaMismatch=false`；冷启 h1 唯一（T-106 §3.5 记录当前冷启 h1=2 待 P0/P1 重构复核）；不替代 WCAG 人工/工具审计。
- **焦点可见与热区**：所有可交互元素有 `:focus-visible`（2px `--accent` outline + 2px offset 或 3px `--accent-ring`），禁止无替代的 `outline:none`；图标按钮视觉 30×30/28×28 时命中区 ≥32×32；开关视觉 40×22（A 规范）命中区 ≥32px 高；滑杆命中区 ≥24px 高；Tab 遍历无漏项。
- **语义与键盘**：开关保留原生 checkbox 或 `role="switch" aria-checked` 且空格切换；滑杆 `role="slider"` + `aria-valuemin/max/now/valuetext` + 方向键步进；分段控件 `aria-pressed`；状态/提示用 `role="status"`/`aria-live`（不设无控制阈值）；图标 `aria-hidden="true"`（装饰）或可访问名称（功能）；页面/浮层结构语义正确。
- **浮层键盘契约（PF-12/A5）**：`modal`/`drawer`/`menu`/`palette`/嵌套决策层 100% 通过「Esc 只关最上层 + Tab 焦点陷阱 + 关闭后焦点回触发元素」；打开浮层时底层不滚动穿透；同一时刻至多一个输入型浮层；设置保存/重渲染后焦点与滚动位置保持（组件白名单验证）。
- **减动效**：`prefers-reduced-motion: reduce` 下全站动画/过渡关闭（时长 ≤0.01ms 或 none），`.btn:active` 无 transform；JS 动效 `matchMedia` 跳过并监听变化；减动效下保留状态表达；无 ≥3Hz 闪烁；动画不作为唯一状态提示。
- **对比度**：满足 §2.1 对比度硬规则；静态实色对比度脚本检查 + #23 真机取色复测（玻璃/半透明/背景图/自定义主题）；浅色 `--muted`/`--accent`/`--info`/主按钮按规则修正；主题工作室 8 语义色自定义后不得出现不可读正文（对比度提示不阻断，沿用现状）。
- **本地化**：外壳、侧栏、设置等硬编码中文补 `data-i18n` 或 `t()` 与词条（T-105 P1-4、AX-01）；中文/英文界面均可运行、无缺词/串词；不把未完成英文界面作为已知问题的借口（验收清单覆盖，具体范围以 #18/#20 结果为准）。

### 6.2 稳定性与错误兜底

- **三态与状态真源**：`loading → ready | empty | error` 状态机（§1.4）；加载完成前禁止渲染空态；任何请求失败必须进入错误态并展示「发生了什么+原因/上限+去哪改+重试」，禁止静默失败、永久 disabled、假成功；保存类操作写后回读服务端（phase-v1.3 §3.1）。
- **错误处理**：未捕获异常/未处理 rejection/console.error/失败请求/HTTP≥400 计入 E1，目标全 0（N≥5，fail closed）；每个视图有错误态组件与重试入口（`.pg-state`）；WebGL 不可用走 skins 既有 `showFallback`；`@supports not (backdrop-filter)` 与 `data-glass="off"` 纯色回退；mock/file:// 与离线路径保留。
- **生命周期与轮询**：页面隐藏暂停下载轮询、日志 tail、胶囊 tick、灵动岛/呼吸/骨架动画（PF-11/A4、A7）；请求代次校验保留（`PERF-01`，`launcher.js:125-138` 语义）；取消/重试/失败路径测试；退出与临时 profile 清理（E1 自检）。
- **不可逆操作与确认**：删除实例/版本/存档、清理缓存/日志、删除账户、结束进程等保留确认框并可键盘操作；能用 undo 代替确认的可逆操作（启停/切换/筛选）不打断（T-103 原则 6）；危险动作默认不用填充红色，收进菜单/次级按钮。
- **构建与运行承诺**：仅 win-x64 交付；不改 `.github/workflows/*` 通过条件；不引入构建链/外部 UI 库/CDN/遥测；单文件 EXE 解包与资源闭包由 #22/#23 验收（`03-design-language.md` §1 硬规则 6、`01-benchmark-product.md` 原则 4/10）。

## 7. 必须遵守的门禁约束与需 Human 批准的事项（对应要求⑥）

### 7.1 五类约束现状（`10-gate-constraints.md` §1–§2；共 41 条：TO 10 / BD 7 / IC 7 / SEL 8 / INV 9）

| 类别 | 现状关键规则（当前生效，不得绕过） | 对 v1.5 实施的含义 |
|---|---|---|
| Token（TO） | `scripts/check-css-tokens.cjs:4` 只审计 `figma.css`/`pineglow.css`/`redesign.css` 三层（**不含 `visual-overlay.css`**）；当前 167 个 token；非 `:root` 不得出现字面色值/未定义引用/死回退；四层 CSS 零字面 `#hex`、字号严格集合 `{11,12,13,14,16,20,28,34}`、字重 `{400,600,700}`、圆角必须走 `--r-*` 由 `ui-visual-contract.test.cjs` 等守卫；主题白名单 `ui/js/theme-studio.js:57-74` 显式枚举（尚无 `--glass-*-base`、`--moon-gold`、`--warn-*` 等） | 新 token 必须登记并走 W-04（把 `visual-overlay.css` 纳入审计 + 白名单/命名对齐）；未获批时新 token 只能定义在受检三层 CSS 的 `:root` 且不得只在 visual-overlay 定义后引用；`--hair-2` 与 `--hair2` 统一 |
| Backdrop（BD） | 四层 CSS `backdrop-filter:` 声明共 6 处（其中 `:5126` 为 none、`:5142` 为 `@supports` 探测），静态正则计 ≤6；运行时 `backdropNodes=6`（冷启与六视图后）已顶满预算；只允许浮层；必须有 `@supports not` 与 `html[data-glass="off"]` 回退；下载/游玩页测例要求零 backdrop | 新增命令面板/抽屉等必须保持「运行时有效 blur 节点 ≤6 + 仅浮层」；静态计数口径调整走 W-03（未批前按现行正则，含 none/@supports，均计入）；不得让列表/卡片/筛选条/正文出现 backdrop |
| Icon（IC） | `ui/js/icons.js` 唯一图标源（Lucide 子集、ISC、26 个必需图标、24 网格、1.6 线宽、`aria-hidden`）；7 个 JS 文件有裸 `<svg>` 上限（icons 1、launcher 5、skins 2、playtime 2、skin-visuals 2、content 1、settings 1），其余 `ui/js/*.js` 上限 0；禁止第二套图标库/CDN；内容图标必须走本地 `/api/content/icon` | 新图标并入 `icons.js` + `REQUIRED_LUCIDE_ICONS`；方向 A 用 CSS 遮罩与图标库，不新增手绘 Hero；领域插画/裸 svg 走 W-06（待批）；内容卡占位必须本地/可区分，不引入上游 URL |
| Selector（SEL） | `docs/feature-map.md` 是稳定选择器权威；`ui/index.html` 恰好 7 个 `data-nav` 且顺序固定（installations→content→playtime→skins→news→downloads→settings）；`verify-ui-pages-live.cjs` 与 `ui-live-cdp.test.cjs` 要求 10 个视图/子页覆盖；设置子导航 9 个 `data-sub` 硬编码；实例菜单依赖 `data-menu-open`/`data-menu-kind`/`data-menu-inst`/`data-menu-action` 与 `SG.__test__` 钩子 | 本方案 §1.3 决定合并 home/installations → 触发 W-05：获批后一次性同步 feature-map、测试、真机脚本，保留 `#home` 别名与 10 视图覆盖、不删既有 9 个 data-sub；未获批前不得改导航/守卫 |
| Inventory（INV） | `scripts/test-inventory.txt` 为唯一测试清单，`run-inventory-tests.cjs` 双向断言（清单项存在、`ui/tests` 与 `scripts/tests` 顶层 `*.test.cjs` 全登记，当前 55 个 node 测试文件 + 1 个 C# 项目行）；`scripts/gates.cjs` 串联四门（csharp/inventory/css-tokens/closure）；`ui-script-order.test.cjs` + helper 维护 23 个脚本并与 `ui/index.html:147-169` 逐项一致；`check-ui-resource-closure.cjs` 维护本地静态资源闭包 | 新增测试文件必须同步 `test-inventory.txt`（W-01/W-02 涉延迟加载脚本清单与闭包）；O1/O5 须保留 23 个脚本登记、顺序断言（i18n<api<playtime<launcher、skin3d-core<skin3d、three<skin3d、launcher 最后）与静态可扫描路径；T-106 拟新增 `ui/tests/v15-baseline-budget.test.cjs`、`scripts/v15-runtime-gates.mjs` 不得改现有 workflow 通过条件 |

### 7.2 放宽口清单（全部待批、未生效；`10-gate-constraints.md` §3）

| 编号 | 内容 | v1.5 预期触发 | 本方案请求/处理 | 审批人 / 复核 |
|---|---|---|---|---|
| W-01 | 延迟加载脚本（O1/O5）对脚本清单守卫的放宽（SCRIPT_ORDER 分 eager/lazy；保留全部 23 脚本登记与顺序/行为断言） | **是**（#19 O1/O5） | 申请批准；O1/O5 实现前须先批；不得删测试或改无条件跳过 | 主理人（墨渊）+ Human；白砚独立复核 |
| W-02 | 延迟加载脚本的资源闭包口径 | 实现约束（优先不实际放宽） | 按 W-02 优先使用静态字面量清单；若确需不可扫描写法，先登记精确路径豁免再批 | 主理人 + Human；白砚 |
| W-03 | 玻璃预算静态计数口径（排除 `backdrop-filter:none` 与 `@supports` 探测，保留有效 blur ≤6 + 运行时 ≤6 双兜底） | **是**（#12 新浮层/回退若触发静态计数） | 申请批准；但无论是否获批，运行时 `backdropNodes ≤6` 硬上限与服务端/测试双兜底不得放宽；获批前按现行正则执行 | 主理人 + Human；白砚 |
| W-04 | Token 审计覆盖 `visual-overlay.css` 与主题白名单/命名对齐 | **是**（#10 新 token 落地） | 申请批准并将 `visual-overlay.css` 纳入 token 审计、`theme-studio.js` 白名单/派生同步；若未获批，新 token 定义在受检三层 `:root` 且补齐白名单 | 主理人 + Human；白砚 |
| W-05 | 导航/路由/设置子分区选择器守卫调整（合并 home/installations 或新增子分区时同步 7 data-nav/10 视图/9 data-sub 守卫） | **是**（本方案 §1.3 决定合并 home/installations） | 随总方案一并申请批准；获批后一次性同步 `feature-map.md`、测试与真机脚本，保留 `#home` 别名与 10 视图覆盖；未批前只做不改守卫范围的同源修复 | 主理人 + Human；白砚 |
| W-06 | 裸 `<svg>` 白名单与图标扩展（领域插画/新图标） | 条件触发（A 不新增手绘 Hero；如新增领域插画/图标） | UI 图标并入 `icons.js`（同步 REQUIRED_LUCIDE_ICONS）；仅领域插画需新增白名单条目，逐项分类后审批 | 主理人 + Human；白砚 |
| W-07 | 字号/字重严格集合与圆角断言的合法停用/新增 | 预期不触发（保持 7+1 档与 3 字重） | 不申请新增档位；若某档合法停用仍按现行集合相等断言（出现表外值即 FAIL） | 主理人 + Human；白砚（如触发） |

> **当前无任何放宽口生效**（`10-gate-constraints.md` §3.1 全部「待批（未生效）」）。在新总方案获批前或未获批准的项上，任何执行者不得自行改测试/脚本/阈值；不得借放宽口删除测试、降低断言、绕过资源闭包、修改 `.github/workflows/*` 通过条件。

### 7.3 需 Human 批准的事项（清单）

1. **总方案与视觉方向**：批准本 `00-master-plan.md`、方向 A 为基线 + 定向吸收方向 B 三项、7 个页面改造清单与 mockup 截图；Human 批准后方可进入阶段 2 实施（看板第六节规定：先给用户看 mockup、批准后分批实施）。
2. **全部 7 项放宽口 W-01～W-07**（审批人主理人墨渊 + Human；白砚独立复核）；其中本版预计必须/可能触发的是 W-01、W-03、W-04、W-05，W-02 以静态字面量为原则、W-06/W-07 为条件触发；未获批前按现行规则执行。
3. **基线/阈值修订**：任何对 T-106 Phase 0/Phase 1 阈值（V1–V4/N1–N2/T1–T2/E1/A1/E2）或设计系统约束的放宽/修订，须按 T-107 登记、附新测量证据、白砚复核、主理人 + Human 批准（T-106 §4.3）；包括新视觉导致的 CSS/图片/DOM/样式规则增长与玻璃静态计数口径变化。
4. **范围外的后端/新功能**：B4（下载 per-file DTO）、B5（分组/自定义图标数据模型与 API）、B6（依赖预览接口）、B8（实例模板）、B9（导入器 optional 解析）、B11（宿主协议/深链）、B13（Quick Play 兼容）、B7（Mod 锁定更新）等需单独立项与排期，不夹带进 v1.5；如 Human 决定提前纳入，须另立卡并重新评估风险/测试/性能预算。
5. **CI/门禁新增步骤**：运行时门如有 CI 化需求，只允许按 T-106 §4.5「新增 Job/步骤」，且须 T-107 + 主理人 + Human 批准，不得改现有 workflow 通过条件。

## 8. 端到端验收口径（对应要求⑦）

### 8.1 验收层级与命令（全部在 `D:/Projects/_worktrees/` 独立工作树执行；执行者 ≠ 裁判）

| 层级 | 命令 / 方法 | 通过判据 | 证据留存 | 执行/复核 |
|---|---|---|---|---|
| 四道门（本地/CI） | 在独立工作树运行 `node scripts/gates.cjs`（C# 全量 / 前端全量+清单 / CSS token / 资源闭包）；最终 `node scripts/gates.cjs --baseline` 由 #22 刷新 `docs/baseline.md` | 四门全部 exit 0；C# 无失败/跳过；前端 `inventory` pass/fail/skipped 以 `docs/baseline.md` 新基线为准（当前参考 T-106 在 `7da29c5`：684 pass / 0 fail / 0 skipped；css-tokens ≥167；closure PASS）；`scripts/test-inventory.txt` 双向一致（「大致一致」= FAIL） | `docs/baseline.md`；`docs/evidence/v15/<任务卡>/` 日志；#22 原始门禁输出 | 执行者跑；白砚独立复跑；不引用主工作区 dotnet 数字 |
| 自动验收门（T-106） | 在独立工作树：`node static-audit.mjs --root . --out <out>/static-out.json --summary <out>/static-out.txt`；`node measure.mjs --root . --runs 7 --out <out>/runtime-raw.json --summary <out>/runtime-summary.txt`；`node gate-eval.mjs --runtime ... --static ... --existing-gates ... --phase 0`（及达成后的 `--phase 1`） | `gate-eval.mjs --phase 0` 11/11 PASS、exit 0；Phase 1 已达成门逐项 PASS、未达成门保持 Phase 0 拦截；N≥5、每轮新浏览器 profile、fail closed；不得覆盖历史原始输出 | `docs/evidence/v15/<任务卡或批次>/<YYYYMMDD>-<commit>/`（`static-out.json`、`runtime-raw.json`、`runtime-summary.txt`、`gate-eval-phase*.txt`、`existing-gates.json`） | #21 接入本地门禁；执行者跑，白砚复核 |
| 前端单元/视觉契约/无障碍 | `node scripts/run-inventory-tests.cjs`（inventory 门）；新增/更新的 `ui-visual-contract.test.cjs`、`a11y-keyboard.test.cjs`、`dynamic-island.test.cjs`、`theme-studio.test.cjs`、`ui-script-order.test.cjs`、`ui-icons-guard.test.cjs`、拟新增 `v15-baseline-budget.test.cjs` 与浮层枚举/状态机/命令面板/启动流/隐藏轮询测试 | 全部通过、skipped=0；主按钮 ≤1、backdrop ≤6、reduced-motion、loading 不闪空态、焦点/Esc/热区、状态机、主题白名单等断言逐条过；新增测试已登记 `test-inventory.txt` | 测试输出/TRX 或 TAP 摘要；inventory 门日志 | 执行者；白砚独立复跑 |
| 浏览器 smoke（纯前端/本地 mock） | `node scripts/ui-smoke.mjs --scenario <场景json> --base-url http://127.0.0.1:<port> --out-dir <截图目录> --json <报告.json>`（场景写法见 `scripts/scenarios.example.json`，选择器取自 `docs/feature-map.md`） | 7 个一级视图 + 命令面板/实例速览/灵动岛展开 + loading/empty/error 三态场景全部通过；1440×900 暗/浅（有浅色稿或规范派生）；断言单主按钮、backdrop、首屏收口、筛选条、稳定选择器、状态机、焦点保留；无 console/page error；截图逐张可打开 | 每场景 PNG/截图目录 + JSON 报告；放 `docs/evidence/v15/<批次>/` | 执行者；白砚抽查场景与截图 |
| 真实 WebView2 / 单文件 EXE | 构建 win-x64 单文件 EXE（#23）；运行 `node scripts/verify-ui-pages-live.cjs --app <EXE>`（覆盖 10 个视图：7 一级 + home/worlds/servers 子页；并操作命令面板、实例速览抽屉、灵动岛展开、主题工作室）；记录真实 console error/截图；真机冷启/加载数据单列 | 10 个视图全部可达且渲染正确、无页面错误/console error；新浮层交互与截图通过；默认路由/旧 `#home` 别名回归通过（W-05 批准后）；单文件 EXE 解包完整（资源闭包在 EXE 内有效）；与 `mockups/`/规范对照的偏差清单关闭；真机数据不引用 headless 冒充 | 真机截图目录、命令输出、EXE 构建信息/哈希；`docs/evidence/v15/` 对应任务目录；#24 报告汇总 | 执行者 #23；白砚独立复核；Release 发布另按 L4 授权 |
| 设计走查 | #13 与每页批次对照 `03-design-language.md`、`mockups/`、`07-motion-spec.md` 与真实截图；检查 1440×900 首屏收口、主按钮预算、层级/留白/对比度、空错态、阴影/描边、浅色/暗色/主题工作室 | 偏差清单逐项关闭并留前后截图；主观审美分歧交人工/Human 裁决；皮肤/新闻无独立 mockup，按规范 + 实拍截图走查并注明 | 走查记录 + 前后截图 | 知微（#13）/执行者 + 白砚复核；Human 最终看 mockup |

### 8.2 逐页 Must-Pass 矩阵（与 §3 对应）

| 视图 | 必须有 | 不得出现 | 自动化/证据 |
|---|---|---|---|
| installations | 单一默认实例工作台、单填充主按钮、`#btnPlay` 单击启动（≤2 操作）、单实例搜索框、Hero 元信息单行、环境摘要卡 | 继续条 + 按住启动双入口、「Avalonia/WebView2」等实现术语、卡片级绿色填充启动按钮、两个实例搜索框、原生「未选择任何文件」文案 | ui-smoke 首页场景 + 行为测试 + 真实 WebView2 截图（暗/浅）；PF-09/A2 |
| content | 3 列内容网格、`.btn-tint` 卡片安装、单搜索、sticky 无 backdrop 筛选条、空态 CTA、本地/可区分图标 | 6 个绿色填充「安装」、两套/三套命名、6 卡相同占位、无 CTA 空态、假安装状态/依赖筛选入口 | ui-smoke content 场景 + 真实 WebView2 截图；T-105 P0-4 |
| playtime | 筛选先于数据且保留 `.pt-filter-bar` sticky/无 backdrop/焦点保持、六块 1440×900 完整首屏、时长格式统一、排行筛选/跳转语义分离 | 筛选条在数据之后、首屏半卡截断、同屏两套时长写法、两个不可区分可点目标 | ui-smoke playtime 场景 + 截图；DOM 断言；真实 WebView2 |
| skins | 空态/回退态整行容器 + CTA、单一模型控件、首屏不半截、加载态/fallback、O1 后首屏 three=0 B + skins 切换 ≤200 ms | 空态挤在网格单格、裸文字失败态、重复模型控件、无内容时展示可点误导按钮、底部按钮被裁 | ui-smoke skins 场景（空/回退/模型切换）+ 真实 WebView2；T-106 V1/T2 |
| news | H1 28px 唯一、3 列/2 列完整首屏卡、封面不重复、loading/empty/error 三态、规范卡片层级 | 20px 小标题、3+1 孤行/截断、三张相同占位、加载前空态 | ui-smoke news 场景（ready/empty/error）+ 真实 WebView2；feature-map §7 |
| downloads | 分组筛选条（无 backdrop）、版本行状态胶囊/按钮层级/危险动作降级、首屏 3 行完整收口、队列不空洞、空错态、D1 不自动换源 | 三套命名、两组绿色选中无组标签、每行红色删除、右栏大面积空白、第 4 卡截断、虚构逐文件明细 | ui-smoke downloads 场景 + 真实 WebView2；PF-06/PF-11 随 #18/#19 |
| settings | 左 236px 子导航 + 右单列卡片（限宽 780px）、10 子分区同名同序、左栏单搜索、主题工作室/对比度修正、焦点/滚动保持、无硬编码中文 | 9 横排标签占两行、双列卡片网格、斜杠拼词标题、第二行卡片截断、焦点/滚动丢失 | ui-smoke settings 各子分区场景 + theme-studio 测试 + 真实 WebView2；A1 Phase 1 |

### 8.3 最终收口条件（v1.5 可交付判定）

1. 批次 0–4 全部任务完成，白砚独立复核通过；原始证据（测试输出、门禁输出、截图、哈希）齐备且未覆盖历史证据。
2. 四道门在独立工作树对最终 commit 全部 exit 0，`docs/baseline.md` 由 `node scripts/gates.cjs --baseline` 刷新并记录最终 commit 与数字（C# 全量、前端、CSS token、closure）；测试数与 `scripts/test-inventory.txt` 双向一致。
3. T-106 自动验收门：Phase 0 11/11 PASS；Phase 1 所有 v1.5 目标门按关联项验收后切换为 PASS（V1/T1/V4/A1 及 A2–A5 对应项、T2 Phase 1 等），未达成项不得标 PASS；错误门全 0。
4. 真实 WebView2 单文件 EXE 十视图 + 新浮层全页验收通过并有截图/无 console error；真机数据与 headless 门分开记录。
5. 设计走查偏差清单关闭；§1.5 未纳入项、T-106 A2–A5 尚未采集基线项、方向 B 资产/浅色非 01 页等未验证边界在 #24 报告中如实列明；无假通过项。
6. `docs/evidence/` 被 gitignore 的原始证据落盘可查，并已由 #24 交付报告汇总引用（含路径/哈希/退出码）；未改 `.github/workflows/*` 通过条件；未改 `docs/open-items.md` 规则（新增遗留项按该文件登记）。

## 9. 输入一致性抽查、追溯与未验证边界

### 9.1 输入文档哈希（基线 `main@d51908e`，2026-12-16 读取）

| 文件 | 行数 | 字节 | SHA-256 |
|---|---:|---:|---|
| `01-benchmark-product.md` | 246 | 43,852 | `fea6851249ebc99288cc0b0b63b0f34cd9a876bd62f4c89b9de2933541bed6bc` |
| `02-visual-audit.md` | 151 | 38,415 | `2e79b7303e5d7854904c7c6c9b4db66e5290bedfe4485a2e40d52da0fde18766` |
| `03-design-language.md` | 422 | 52,244 | `eb33e28d431361f941448825150cb348b6c1c7356c83d660b79d4b8b85fcf9b3` |
| `04-interaction-architecture-audit.md` | 257 | 61,787 | `c8e1721d715d330b2379fb2676801346e459b27a5dc7082fd9039dc23cba37f8` |
| `06-direction-b.md` | 126 | 20,754 | `6426605b8a98695f8de3259cba6529d43d530dd00d2f8a35930e3993c3b1e260` |
| `07-motion-spec.md` | 141 | 22,631 | `40b131e657b3d68909b1e62ea64ffe839aba04b1b396c80b5057edaf7b588e45` |
| `08-perf-preliminary.md` | 323 | 56,740 | `2c6aa1d59ffd9c91d8f3f2bd88bf91084adea3aa3a2984d36f3b4e7d5a141936` |
| `09-baseline-and-gates.md` | 344 | 52,343 | `762f4148fb590f83fa5983694d726b1149bcfe6d66d3ef6e37a393eba83f0c23` |
| `10-gate-constraints.md` | 241 | 81,698 | `d53f63332d7e6abc6c6510953dc8e79d39e6e39348fd024e2bb20edbc9baf0a5` |

（`mockups/`、`mockups-b/`、`before/` 与 `docs/evidence/v15/` 的清单与哈希见各卡交付说明及 `文件清单与哈希.txt`，本表不重复。）

### 9.2 关键引用回溯抽查（12 处，均与输入一致）

| # | 本方案处的引用 | 回溯原文出处 |
|---|---|---|
| 1 | 2,124,749 B / 1,671,046 B / 682,834 B 及当前门禁基线 | `09-baseline-and-gates.md` §3.1；`08-perf-preliminary.md` §3.3；`04-interaction-architecture-audit.md` §6 |
| 2 | T-106 N=7 中位 dcl 190 / fcp 192 / TaskDuration 0.24 / 长任务 0；Phase 0 阈值 | `09-baseline-and-gates.md` §1、§3.3、§4.2 |
| 3 | PF-01..PF-12 目标与 Phase 1（脚本 ≤1,000,000、three 0、dcl 150、fcp 180、TaskDuration 0.15、请求 ≤39、backdrop ≤6 等） | `04-interaction-architecture-audit.md` §6.2/§6.3；`09-baseline-and-gates.md` §4.2 |
| 4 | 方向 A 六条硬规则、token 值、玻璃三档、z-index、组件规格 | `03-design-language.md` §1、§2、§6、§8、§9 |
| 5 | 45 条体检问题、首屏收口 ≤880px、3 列 mod 网格、命名口径、无 skins/news mockup | `02-visual-audit.md` §1、§4、§3.1–§3.8、§5；`03-design-language.md` §4.2/§4.3/§2.6 |
| 6 | 方向 B 的 12 维度差异、仅 2 页暗色/无浅色、hero-art 与 M01–M18/A1–A9 | `06-direction-b.md` §4/§5/§8；`07-motion-spec.md` §2.3/§2.6 |
| 7 | T-105 21 条缺陷、P0-1..P0-4/P1-1..P1-6、B4/B5/B6/B8/B9 后端核实（无 per-file DTO/无依赖字段/无分组字段/无模板服务/无 optional） | `04-interaction-architecture-audit.md` §1、§4、§5.1 |
| 8 | T-109 O1–O6、H1–H4/R1–R5/V1–V4、A/B 单样本与服务端请求序列 | `08-perf-preliminary.md` §3.3–§3.6、§4、§5 |
| 9 | W-01～W-07 待批、41 条约束（TO 10/BD 7/IC 7/SEL 8/INV 9）、167 token、55 测试文件+1 C#、23 脚本、6 处 backdrop | `10-gate-constraints.md` §1、§2、§3、§3.1 |
| 10 | 启动双入口/`#btnContinueLast`/按住 0.8 s /点击子页签隐藏卡片等缺陷 | `02-visual-audit.md` H-01；`04-interaction-architecture-audit.md` §1、§3 |
| 11 | 浅色对比度缺口（muted 4.42/4.13/4.25、accent 3.54、ink on accent 3.54、info 4.12）与修正值（accent-deep 5.48、深字 4.77） | `03-design-language.md` §2.5 |
| 12 | 默认官方源、BMCLAPI 手动、不自动换源（D1）；T-90 共享实例协作建议不做（待裁决） | `docs/features.md:89`、`docs/api-reference.md:181`、`docs/design/platform-decision-2026-12.md` §③（经 `01-benchmark-product.md` §3.3/§9 引用） |

### 9.3 未验证边界与诚实声明

1. **所有性能/节点/耗时数字来自本地 mock 静态服务 + Edge 159 headless（T-106 N=7）或单样本（T-109）**，不是真实 WebView2 / 单文件 EXE 冷启，也不代表真实数据规模（真实 Mod/皮肤/下载/日志负载）；#19/#23 必须补真机量化并分开记录。
2. **T-106 的 A2–A5（PF-09..12）基线尚未采集**（T-106 §3.5 明确未覆盖）；本方案只给出 T-105 目标与对应门禁，基线在对应实施前补测；不得把目标当基线。
3. **T-106 基线中冷启 nav active/aria-current 不一致、无名控件 1 个、h1=2** 为已知缺陷，Phase 0 允许，Phase 1 必须修复（#12/#18/#20）。
4. **方向 A 浅色仅 01 页有画面稿**，其余页浅色、`warn/danger/success` 浅色为派生建议；玻璃/半透明/背景图上的最终对比度未测，需 #23 真机取色；A 的 3 处浅色对比度缺口必须在实现时修正，不得照搬 mockup。
5. **方向 B 仅 2 页暗色概念稿、无浅色/主题兼容/真机交互**，本方案仅借用其 3 项原则，不把 B 的概念稿当实现依据；B 的 M01–M18 中标注「规范待实现/待新增」的条目是设计目标，未在浏览器实测。
6. **新视觉落地后的 CSS/DOM/backdrop/样式规则增长尚未知**：当前预算已满（CSS 407,159 B、backdrop 6/6、DOM 295/810、styleRules 2,609）；若新设计超预算，必须走 T-107 放宽口 + 基线修订审批，不得静默超限；本方案不预先放宽任何阈值。
7. **未纳入 v1.5 的项**：B4/B5/B6/B7/B8/B9/B11–B14（§1.5）、O6（视觉落地后评估）、方向 B 整体风格；T-103 中「B4 下载逐条透明」原为 P0，本方案依据 T-105 §4 后端核实结论调整为 v1.5 不做逐文件透明、保留任务级进度，属范围决策，需 Human 在批准总方案时确认。
8. **后端待核结论基于当前主线源码**（`04-interaction-architecture-audit.md` §4，基线 `45b914d`/`58d8bef`）：若后续分支已有等价能力，实施前需按目标 commit 重新核对。
9. **本总方案未改任何代码/门槛，也不代表阶段 2 实施或验收通过**；后续每批任务仍由执行者交付、白砚独立复核、Human 批准；本文件引用的行号以各输入文档基线为准，实施时需按目标 commit 复核。

## 10. 提交前自检（对照 resultDefinition 与 QA 门）

- [x] 覆盖 ① 设计方向决定（§1）：明确方向 A 为基线 + 定向吸收 B 三项 + 不采用项，含对标依据（T-103 原则/定位、T-104/T-108 覆盖与风险对比）与待 Human 批准声明。
- [x] 覆盖 ② 新视觉语言与设计系统要点（§2）：token（颜色/字体/间距/圆角/阴影/玻璃/z-index）、组件（§2.6）、布局（§2.3）、图标（§2.7）、动效（§2.8），逐项标注 `03-design-language.md` / `07-motion-spec.md` 出处。
- [x] 覆盖 ③ 页面改造清单（§3）：7 个一级视图逐页有「改什么/保留什么/验收判据」；命令面板（§3.8）、实例速览（§3.9）、外壳/导航/灵动岛（§3.10）单列；所有判据可执行/可截图/可断言。
- [x] 覆盖 ④ 实施批次与每批验证方式（§4）：按后续任务 #10–#24 分 0–4 批，每批列准入/依赖、门禁/测试/smoke/真机/证据方式；执行者与复核分离。
- [x] 覆盖 ⑤ 性能预算与轻量目标、可访问性与稳定性（§5、§6）：PF-01..PF-12、V1–V4/N1–N2/T1–T2/E1/A1/E2 全部量化到数值；基线/Phase 0/Phase 1 分列；a11y/稳定性要求可判定。
- [x] 覆盖 ⑥ 门禁约束与需 Human 批准事项（§7）：五类约束摘要（41 条）、W-01～W-07 状态与审批路径、Human 批准清单（方向/mockup、放宽口、基线修订、范围外能力、CI 新增步骤）。
- [x] 覆盖 ⑦ 端到端验收口径（§8）：浏览器 smoke、真实 WebView2 十视图、四道门、T-106 自动验收门、截图证据、独立复核与最终收口条件；未验证边界在 §9.3。
- [x] 输入一致：设计方向/token 值/性能数字/门禁约束逐项引用输入文档，§9.2 列 12 处回溯；未与 T-103～T-109 交付矛盾（范围调整已显式说明依据 T-105 §4）。
- [x] SCOPE：本文只新增 `docs/design/overhaul-2026-12/00-master-plan.md`（及 `docs/evidence/v15/master-plan/` 交付说明与自检记录）；未改 `ui/**`、`dev/**`、`scripts/**`、`.github/**` 业务/门禁代码；未 `git commit` / `git push`。
