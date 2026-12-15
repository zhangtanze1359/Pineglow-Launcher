# v1.5 UI/UX 革新 · 03 新视觉语言：token 与核心组件规范（T-104 阶段1）

> 状态：**规范交付（文档）**，2026-12-16。与 `02-visual-audit.md`（现状体检）、`mockups/`（方向 A：5 个 HTML + 6 张 PNG）同属一套新视觉语言。
> 基线：主工作区 `main@32f67f5`；现有 token 值以 `ui/css/visual-overlay.css`、`ui/css/redesign.css`、`ui/css/figma.css` 在 `32f67f5` 的内容为准。
> 用法：实现时把 token 写入 `ui/css/visual-overlay.css` 的 `:root` 与浅色覆盖块（或现有主题覆盖层），组件样式沿用 `ui/` 已有稳定选择器；新增 token 必须同步登记到 `ui/js/theme-studio.js` 的白名单（第 57–74 行）与 `scripts/gates.cjs` 的 css-tokens 门禁。本文只给规范，**不改 `ui/` 业务代码**。
> 证据口径：色值/尺寸/圆角/阴影/玻璃除特别注明外，均逐条取自 `mockups/` 的 HTML `<style>` 与 `:root`（行号写明）；凡与现有 `ui/` token 同名不同值的，在表里列出「现有值 → 目标值」，落地时须一次性切换并同步主题工作室默认值。
> 修订（2026-12-16，随 T-108 收口）：按白砚复核意见新增 §2.6「导航、页面标题与设置子分区命名口径」；在 §9.1/§9.8 注明设计稿顶栏 6 项为演示、落地按 feature-map/总方案；修正 §2.5 `--danger-t` on `--surface`（暗）对比度为 9.22（原 7.22）。详见 `docs/evidence/v15/T-108/交付说明.md` §2。

## 1. 视觉语言与六条硬规则

**命名**：松光 v1.5 方向 A「林间夜光 · Pineglow Nocturne」——深松绿底、月白文字、薄荷主色、细发丝边、低饱和森林/月相意象只出现在 Hero（`--moon-gold` 与 `--pine-mask-*`）。

1. **一屏一个主任务**：每个视图至多一个填充主按钮（`.btn-launch` / `.btn-pri`）；卡片级动作一律 `.btn-tint` 或 `.btn-sec`（规范 §9.4）。
2. **层级用色差与留白，不靠描边**：面板一条 `--hair-soft`，内部块用 `--card-2`/`--input` 底色差；禁止卡片里再套带边框的卡片（规范 §5）。
3. **玻璃只给浮层**：`backdrop-filter` 只用于顶栏、灵动岛、命令面板、抽屉、菜单、弹窗，单页 ≤ 6 处；内容区一律实色（规范 §6）。
4. **三态分离**：加载 / 空 / 错各有独立组件与文案；加载完成前不得出现空态；空态必须有 CTA，错误态必须有原因与重试（规范 §9.9）。
5. **全部走 token 且亮暗成对**：颜色、圆角、阴影、玻璃、动效都从 `:root` 读取；主题工作室的 8 语义色派生新 token，禁止硬编码色值（规范 §9.10）。
6. **零构建、离线可用**：不引入 CSS 框架、构建链、外部字体或 CDN；只用系统字体栈（与 T-103 原则 10 一致）。

## 2. Token：颜色

### 2.1 表面与文字（暗色默认 + 浅色成对）

浅色值取自 `mockups/01-workspace-home.html` 行 60–91 的 `html[data-theme="light"]` 块（当前 5 页中只有 01 有浅色稿，其余页浅色为派生建议，未画面稿）。

| Token | 暗色（01 行 8–58） | 浅色（01 行 60–91） | 用途 | 与现有 `ui/` 的关系 |
|---|---|---|---|---|
| `--bg` | `#080d0d` | `#f3f7f5` | 应用画布底 | 现有 `#0a0f0f` → 新值 |
| `--side` | `#0c1212` | `#e9f0ed` | 侧栏、顶栏底 | 现有 `#0d1313` → 新值 |
| `--surface` | `#111918` | `#ffffff` | 面板、卡片、命令面板实色回退 | 现有 `#121a19` → 新值 |
| `--card` | `#141e1d` | `#ffffff` | 侧栏选中项、嵌套块、撤销/次按钮底 | 现有 `--card: var(--surface)` → 拆分独立值 |
| `--card-2` | `#182422` | `#f6faf8` | 列表行、内嵌卡、输入块 | 现有 `#172120` → 新值 |
| `--input` | `#0b1111` | `#edf3f0` | 输入框、分段控件底、代码/键帽底 | 现有 `#0c1212` → 新值 |
| `--overlay` | `#121b1a` | `#ffffff` | 浮层实色回退、菜单底 | 现有 `#111918` → 新值 |
| `--fg` | `#f1f6f4` | `#10201b` | 主文字 | 保持不变 |
| `--fg-2` | `#c2d1cc` | `#355048` | 次文字 | 现有 `#c4d2cd` → 新值 |
| `--muted` | `#7f958e` | `#5e7870` | 辅助说明、占位文字 | 现有 `#849a93` → 新值 |
| `--ink` | `#041c14` | `#ffffff` | 主按钮/选中态上的文字与图形 | 暗色不变；浅色为白（见 §2.5 对比度限制） |

### 2.2 强调色与状态色

| Token | 暗色 | 浅色 | 用途 | 现有 `ui/` 对应 |
|---|---|---|---|---|
| `--accent` | `#4dd8a8` | `#0f9b6e` | 主 CTA、进度条、活动指示 | 同名存在（暗色一致） |
| `--accent-hover` | `#6ae6bc` | `#14b380` | 主按钮渐变上端、hover | 同名存在 |
| `--accent-bright` | `#95f4d3` | `#19c98f` | 选中指示条渐变起点、高光 | 同名存在 |
| `--accent-deep` | `#24926e` | `#0b7855` | 渐变下端、深色强调 | 现有 `#269773` → 新值 |
| `--accent-t` | `#76ecc3` | `#0b7a57` | 强调文字、链接、活动标签字色 | 现有 `#74ebc2` → 新值 |
| `--accent-dim` | `rgba(77,216,168,0.12)` | `rgba(15,155,110,0.10)` | 选中底、活动 tag 底 | 现有 `.115` → 新值 |
| `--accent-border` | `rgba(77,216,168,0.32)` | `rgba(15,155,110,0.28)` | 选中边、tint 按钮边 | 现有 `.34` → 新值 |
| `--moon-gold` | `color-mix(in srgb, var(--accent) 24%, #f6e7bd)` | `#c78b1b` | 夜空星月、Hero 浮饰 | 现有 25% → 新值 |
| `--info` | `#78c4ff` | `#2578d4` | 信息态、次强调数据 | 同名存在 |
| `--success` | `#4ade80` | 沿用主题派生（未画面稿） | 成功勾选、增长 | 同名存在 |
| `--warn` | `#f5b95b` | 沿用主题派生（未画面稿） | 预览版加载器、警告标签 | 同名存在 |
| `--warn-soft` | `rgba(245,185,91,0.12)` | 同上 | 警告标签底 | 现有 `.11` → 新值 |
| `--warn-border` | `rgba(245,185,91,0.34)` | 同上 | 警告标签边 | 现有 `.36` → 新值 |
| `--danger` | `#ff7b91` | 沿用主题派生（未画面稿） | 危险、删除、错误 | 同名存在 |
| `--danger-soft` | `rgba(255,123,145,0.12)` | 同上 | 危险标签底、危险 ghost hover | 现有 `.10` → 新值 |
| `--danger-border` | `rgba(255,123,145,0.38)` | 同上 | 危险描边 | 同名存在 |
| `--danger-t` | `#ff9fb0` | 同上 | 危险文字 | 同名存在 |

### 2.3 描边、悬浮与玻璃底色

| Token | 暗色 | 浅色 | 用途 | 现有 `ui/` 对应 |
|---|---|---|---|---|
| `--hair` | `rgba(206,238,226,0.085)` | `rgba(16,32,27,0.09)` | 交互控件描边、选中边 | 同名存在 |
| `--hair-soft` | `rgba(206,238,226,0.048)` | `rgba(16,32,27,0.055)` | 面板/卡片默认描边、分隔线 | 同名存在 |
| `--hair-2` | `rgba(206,238,226,0.15)` | `rgba(16,32,27,0.16)` | hover 描边、玻璃层描边 | 草稿写 `--hair-2`，现有叫 `--hair2`（`.145`）：实现统一用 `--hair2`，并让 `--hair-2: var(--hair2)` 仅在兼容期存在 |
| `--surface-hover` | `rgba(206,238,226,0.055)` | `rgba(16,32,27,0.045)` | 行/导航 hover 底 | 同名存在 |
| `--spec-top` | `inset 0 1px 0 rgba(255,255,255,0.06)` | `inset 0 1px 0 rgba(255,255,255,0.9)` | 卡片顶部高光 | 暗色现有 `.08` → 新值 |
| `--glass-subtle-base` | `color-mix(in srgb, var(--bg) 78%, transparent)` | `rgba(243,247,245,0.84)` | 顶栏/侧栏底部 | 01 名 `--glass-subtle`；现有同名 tier token 一致 |
| `--glass-standard-base` | `color-mix(in srgb, var(--surface) 84%, transparent)` | 未在浅色稿单列（按 `--surface` 84% 派生） | 抽屉、命令面板、弹窗 | 05 名 `--glass-std`；01 名 `--glass-elevated`（84% 档） |
| `--glass-elevated-base` | `color-mix(in srgb, var(--surface) 88%, transparent)` | `rgba(255,255,255,0.90)` | 灵动岛展开/钉住态、菜单、Hero 浮卡 | 05 名 `--glass-hi`（88% 档） |

> 玻璃别名归一：五份草稿里 `--glass-subtle`、`--glass-std`、`--glass-hi`、`--glass-elevated` 是局部别名，落地只保留现有三档完整 token（`--glass-{subtle|standard|elevated}-{tint|base|blur|hi|shadow}`，见 §6），不把草稿别名写进 `ui/`。

### 2.4 主题工作室（8 语义色）映射

主题工作室的 8 个语义键来自 `ui/js/theme-studio.js:29-31`：`accent / bg / surface / surface2 / border / text / muted / danger`。新视觉语言不新增可编辑语义键，只调整派生关系与默认值：

| 语义键 | 派生的目标 token | 落地要求 |
|---|---|---|
| `accent` | `--accent` `--accent-hover` `--accent-bright` `--accent-deep` `--accent-t` `--accent-dim` `--accent-border` `--accent-border-strong` `--accent-ring` `--focus-ring` `--moon-gold` | 沿用 `theme-studio.js` 的 `mixHex` 派生公式；`--moon-gold` 在自定义主题下由 accent 与 `#f6e7bd` 混合 |
| `bg` | `--bg` `--side` `--input` `--glass-subtle-base` `--bg-glow-*` | `--side`/`--input` 继续按 bg 微调派生；玻璃底色以 `color-mix` 自动跟随 |
| `surface` | `--surface` `--card` `--overlay` `--glass-standard-base` `--glass-elevated-base` | `--card` 改为由 surface 与 bg 混合的独立值，不再直接等于 surface |
| `surface2` | `--card-2` `--surface-hover` | 与现有派生一致 |
| `border` | `--hair` `--hair-soft` `--hair-2`（=`--hair2`） `--border` `--border-hover` | 新增带透明度的 `--hair-soft` / `--hair-2` 派生，加入白名单 |
| `text` | `--fg` `--fg-2` `--ink`（按对比度择深/浅字） | 沿用现有 `pickAccessibleInk`（`theme-studio.js:175`） |
| `muted` | `--muted` `--placeholder` | 与现有派生一致 |
| `danger` | `--danger` `--danger-soft` `--danger-border` `--danger-t` | 与现有派生一致 |

**默认值同步**（落地时一次性完成，避免主题工作室默认主题与新基准不一致）：`theme-studio.js:33-42` 的暗色默认需由 `accent #4dd8a8 / bg #0a0f0f / surface #121a19 / surface2 #172120 / muted #849a93` 更新为 `#4dd8a8 / #080d0d / #111918 / #182422 / #7f958e`；浅色默认 `accent #0f9f75` 与 mockup 浅色的 `#0f9b6e` 统一为 `#0f9b6e`。`.pgtheme` 导入格式与既有 profile 兼容逻辑不变（只改默认值与新增派生 token 白名单）。

### 2.5 对比度实测（WCAG 2.x，静态计算）

计算口径：相对亮度公式（sRGB 线性化）对前景/背景实色求对比度；浅色未定义的 `warn/danger/success` 不参与。

| 组合 | 暗色 | 浅色 | 结论 |
|---|---|---|---|
| `--fg` on `--bg` / `--surface` | 17.91 / 16.35 | 15.62 / 16.87 | 通过 AA、AAA |
| `--fg-2` on `--surface` / `--card-2` | 11.30 / 10.11 | 8.78 / 8.34 | 通过 AAA |
| `--muted` on `--surface` / `--card-2` | 5.61 / 5.02 | 4.78 / 4.54 | 通过 AA（≥4.5） |
| `--muted` on `--bg` / `--side` / `--input` | 6.14 / 5.93 / 5.98 | **4.42 / 4.13 / 4.25** | 浅色不达标（<4.5）：浅色下正文/关键说明禁止用 `--muted` 直接放在这三种底上，改用 `--fg-2` 或放到 `--surface`/`--card-2` 上 |
| `--accent-t` on `--surface` | 12.38 | 5.34 | 通过 AA |
| `--accent` on `--surface` | 9.95 | 3.54（仅大字号/UI 图形 ≥3） | 浅色下 `--accent` 不用于小字正文，只用于图形/大字/边框 |
| `--ink` on `--accent`（主按钮） | 9.91 | **3.54** | 暗色通过；浅色不达 AA 正文 4.5。浅色主按钮须用 `--accent-deep #0b7855` 作底（白字 5.48）或改用深色字 `#10201b` on `#0f9b6e`（4.77） |
| `--info` on `--bg` | 10.37 | **4.12** | 浅色下 info 色小字不达标：仅限图标/大字，正文信息说明用 `--fg-2` |
| `--danger-t` on `--surface`（暗） | 9.22 | 未定义 | 通过 AA |

> 说明：上表是规范落地前能预先发现的真实可达性缺口；浅色三处不达标必须在实现浅色主题时按结论修正，不能因为「mockup 看起来好看」直接照搬。

### 2.6 导航、页面标题与设置子分区命名口径

**唯一权威**：一级导航项集合与路由 id、页面标题、设置子分区名称，最终以 `docs/feature-map.md`（§1 一级导航 7 项、§3 设置子分区 10 项）与总方案定稿为准。视觉稿只决定布局、样式与组件；**不另立与 feature-map 冲突的第二套导航/子分区名称**。方向 A 的 5 份 mockup 是视觉演示稿：其顶栏统一只画了 6 个演示项（实例 / 发现 / 下载 / 时长 / 皮肤 / 设置，未画「新闻」），04 的左栏 10 个子分区名也是草稿演示名，均不构成增删导航项或改名的依据。

| 对象 | `docs/feature-map.md` 口径（权威） | 现状截图/设计稿里的演示叫法（仅草稿） | 落地规则 |
|---|---|---|---|
| 一级导航（7 项） | §1：`installations` 实例、`content` 资源、`playtime` 游玩统计、`skins` 皮肤、`news` 新闻、`downloads` 下载、`settings` 设置 | 现状截图：实例工作台 / 发现 Mod / 游玩时长 / 皮肤 3D / 新闻 / 下载队列 / 全局设置；方向 A 01–04 草稿顶栏 6 项：实例 / 发现 / 下载 / 时长 / 皮肤 / 设置（无「新闻」）；方向 B 01 草稿 7 项：实例工作台 / 发现 Mod / 游戏时长 / 皮肤 3D / 新闻 / 下载队列 / 全局设置 | 导航项集合、顺序与 `data-nav` id 按 feature-map §1；界面显示文案由总方案统一后一次性回写 `i18n.js`，测试选择器仍用 `.nav-item[data-nav]` |
| 页面标题 H1 | 与当前导航项同名；可加一句副标题说明 | 现状冲突：内容页 H1 内容库、新闻页 H1 官方动态、下载页 H1 下载、实例页 H1 你的游戏实例；方向 A mockup 02 页头「版本下载与一键装机」（导航仍是「发现」「下载」两个独立项，未合并） | H1 用导航名，展示性短语放副标题（如「下载」+「版本下载与一键装机」）；统一 28px 页面标题档（§3.2） |
| 设置子分区（10 项） | §3：外观、Java 与内存、下载与网络、账号、AI 诊断、更新、存储与清理、运行日志、高级设置、快捷操作（页面内独立卡） | 现状截图 9 个横排标签：外观 / 主题工作室、Java / 系统分配、下载与网络、账户、AI 诊断、更新、存储与清理、运行日志、高级设置；方向 A mockup 04 左栏 10 项草稿名：外观与主题、语言与启动行为、运行环境、Java 与内存、下载与网络、账户管理、诊断与维护、AI 崩溃诊断、存储与清理、运行日志与更新 | 子分区名与顺序按 feature-map §3；设置页子导航选择器维持 `.settings-subnav [data-sub]` 与 `#set-*` 稳定 id；草稿名不进入实现 |
| 命令面板索引范围 | §9.8：7 个一级视图 + 15 个 `data-menu-action` + feature-map §3 的 10 个设置子分区（含快捷操作）+ 最近实例 | 方向 A mockup 05 只演示了其中常用的几条命令（启动/切换实例、主题、诊断、前往版本下载） | 数量与名称按 feature-map 定稿，不因演示稿少画而删减 |

> 说明：方向 A 设计稿（`mockups/02-downloads-discover` 等）没有把「发现」与「下载」合并为同一个导航项；把两页能力组织在同一个「下载与发现」页面属于信息架构调整议题，需由总方案 / T-105 决策，本规范与体检清单均不预设已合并。方向 B 的概念页 `mockups-b/02-settings.html` 已按 feature-map §3 的 9 个子分区名绘制（快捷操作作为页内独立卡，首屏未展开）。

## 3. 字体与数字

### 3.1 字族 token

| Token | 字族栈（取自 01 HTML 行 49–51 / 02 等） | 现有 `ui/` | 用途 |
|---|---|---|---|
| `--font-d` | `"Segoe UI Variable Display", "Segoe UI", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif` | 现有 `--font-head` 不含 PingFang SC | 品牌字标、Hero/页面标题、大号数值类标题 |
| `--font-b` | `"Segoe UI Variable Text", "Segoe UI", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif` | 现有 `--font-body` 不含 PingFang SC | 正文、标签、按钮 |
| `--font-m` | `"Cascadia Code", "JetBrains Mono", Consolas, monospace` | 现有 `--font-mono: "Cascadia Mono", Consolas, monospace` | 等宽数字、版本号、kbd、路径、时间 |

### 3.2 字号阶梯（保持现有 7+1 档：11/12/13/14/16/20/28 + 34）

| 档位 | 建议 token | 字号 / 行高 / 字重 | 用途与 mockup 例证 |
|---|---|---|---|
| 展示 | `--fs-display: 34px` | 34 / 1.1–1.15 / 600 | Hero 实例标题（01 `.hero-title` 行 394–397）、总时长大数字（03 `.hero-num` 行 81） |
| 页面标题 | `--fs-title: 28px` | 28 / 1.15 / 600，字距 -0.01～-0.025em | 每页唯一 H1（02 `.page-title` 行 100、03 `.page-title` 行 55、04 `.set-head h1` 行 77） |
| 区块标题 | `--fs-section: 20px` | 20 / 1.25 / 600 | KPI 数值（03 `.kpi-val` 行 96）、展示页示例标题（05 `.showcase-header h1`） |
| 卡片标题 | `--fs-card: 16px` | 16 / 1.4 / 600 | 新闻卡标题（`redesign.css:4476`）、抽屉标题（05 `.ins-head h2`） |
| 强调正文 | `--fs-lead: 14px` | 14 / 1.5 / 600 | 面板标题 `.panel-head h2`（01 行 480）、主按钮字（01 `.btn-launch` 14/700）、设置卡标题 |
| 正文 | `--fs-body: 13px` | 13 / 1.5 / 400 | 全局 body（01 行 94–99）、卡片描述、行标题 13/600 |
| 标签 | `--fs-label: 12px` | 12 / 1.5 / 600 | 导航胶囊、按钮（.btn-sec/.btn-pri 12/600–700）、KPI 标签、chip 按钮 |
| 辅助 | `--fs-meta: 11px` | 11 / 1.5 / 600–700（等宽用于数字） | 版本号、kbd、日期、角标、`.cmd-group`、`.hero-sub` |

字重只用 400 / 600 / 700；**700 仅限**品牌字标、主按钮文字（`.btn-launch`、`.btn-pri`）、岛内/警示小按钮数字，不用于页面标题堆叠。

### 3.3 数字与时长格式

- 所有数字（时长、百分比、版本号、排行、日期）用 `--font-m` + `font-variant-numeric: tabular-nums`（03 `.hero-num`、`.kpi-val`；05 `.ins-kv strong`）。
- **主数值/图表/表格**：`15h 20m`、`2h 11m`、`8h 10m`（小时 + `h` + 空格 + 分钟 + `m`；整点省略分钟）；无秒级时用 `50m`；天数用 `4 天`（数字与中文间留一个空格）。
- **说明句/无障碍文本**：统一中文单位 `15 小时 20 分`、`2 小时 11 分`；同一区块不混用两套写法（现状 `before/04-playtime.png` Hero 主数值与 chips 混用，见体检 P-03）。
- 百分比：`53%`、`7.6%`、`<0.1%`（`playtime.js:411-414` 现有规则保留）；日期：`2026-12-01 – 2026-12-16`（en dash 两侧空格）、新闻元信息 `2026-12-14 · 2 天前`。
- 加载器名：`Fabric / Forge / NeoForge / Quilt / OptiFine / Vanilla` 首字母大写；版本类型：`正式版 / 快照 / 候选 / 预览`；状态胶囊文案同一表格维护。
- 防折行：卡片/列表里的主数值与版本号加 `white-space: nowrap`（针对体检 I-04 的 `5h 6m` 折行）。

## 4. 间距与布局

### 4.1 4px 基数间距

现有 token（`ui/css/redesign.css` / `visual-overlay.css`）已定义，规范直接沿用：

| Token | 值 | 典型用法（mockup 实测） |
|---|---|---|
| `--space-1` | 4px | 图标与文字微间距、行内 gap（`.rail-chips` gap 3–4） |
| `--space-2` | 8px | 按钮组、标签行、图标按钮间距（`.hero-actions` gap 8、`.ins-grid-acts` gap 8） |
| `--space-3` | 12px | 面板内标题/内容、卡片间距（`.panel` gap 12、`.mod-grid` gap 12） |
| `--space-4` | 16px | 页面区块间距（`.main` gap 16、`.settings-grid` gap 16） |
| `--space-5` | 20px | 大卡片内边距（`.card` padding 18 20、`.set-row` padding 15 20） |
| `--space-6` | 24px | Hero 内边距（`.hero` padding 24 28 22）、大区块间隔 |
| `--space-8` | 32px | 页面外侧留白/大屏节奏 |

补充：10/14/18px 仅用于紧凑控件与卡片内边距（如 `.btn-pri` padding 0 16、`.ver-row` gap 16 padding 14 18），不作为间距 token 新增。

### 4.2 外壳与栅格（1440×900 参考画布）

| 区域 | 规范值 | 证据 |
|---|---|---|
| 顶栏高度 | 54px | 01/02/03/04 `.app { grid-template-rows: 54px minmax(0, 1fr) }`（01 行 109–114） |
| 侧栏宽度 | 236px（替代现有 `--side-w: 288px`） | 01/02/03/04 `.body-grid` / `.topbar` / `.settings-shell` 首列 236px（01 行 231、02 行 81、04 行 58） |
| 主内容内边距 | 22px 28px 28px（常规页）/ 26px 40px 40px（设置右栏） | 02 `.main` 行 98、04 `.set-canvas` |
| 页面区块间距 | 16px（常规）/ 14px（图表双栏） | `.main` gap 16；03 `.charts-grid`/`.bottom-grid` gap 14 |
| 游玩时长总览带 | `310px repeat(4, minmax(0,1fr))`，gap 12 | 03 `.overview-grid` 行 72 |
| 游玩时长主图表 | `minmax(0, 1.4fr) minmax(0, 1fr)`，gap 14 | 03 `.charts-grid` 行 100 |
| 游玩时长底部两栏 | `minmax(0, 1.05fr) minmax(0, 1.25fr)`，gap 14 | 03 `.bottom-grid` 行 148 |
| 推荐 Mod 栅格 | `repeat(3, minmax(0, 1fr))`，gap 12 | 02 `.mod-grid` 行 211 |
| 版本行栅格 | `220px minmax(0, 1fr) auto`，gap 16，padding 14 18 | 02 `.ver-row` 行 133–136 |
| 设置布局 | 左子导航 236px + 右单列卡片；主题色卡 4 列 gap 10 | 04 `.settings-shell` 行 58、`.theme-grid` 行 92；`.set-inner` 行 76 限宽 780px |
| 抽屉/面板宽度 | 命令面板 560px；实例速览抽屉 408px；灵动岛展开 384px | 05 行 55–128 |

### 4.3 第一屏收口规则

- 在 1440×900 下，首屏必须在**完整区块边界**结束（顶边/底边不切断卡片，参考值 ≤ 880px）；被截断的下一行只允许出现在滚动区域且不能以半张卡片作首屏末尾。
- 参考成品：mockup 01 内容底边约 874px、02 推荐 Mod 卡底边约 808px、03 底部两卡底边约 846px、04 快捷预览卡底边约 847px、05 浮层主体均在 900 内。
- 达到收口的手段顺序：先删重复信息（见体检 S6/H-02），再收紧页头 chrome（G-02），最后才缩间距；不得靠把 13px 正文压到 12px 以下。

## 5. 圆角、阴影、描边

### 5.1 圆角阶梯

| Token | 值 | 用途 | mockup 证据 |
|---|---|---|---|
| `--r-xs` | 4px | 键帽 `.kbd`、选中分段内按钮、小徽标 | 01/02/03/04/05 一致 |
| `--r-control` | 8px | 输入框、次按钮、导航胶囊（`.btn-sec`/`.btn-pri`/`.btn-tint`/`.cmd-row`） | 02 行 119、159、165、230 |
| `--radius` | 10px | 列表行、内嵌块、卡片按钮、Hero 浮卡 | 01 `.inst-item`/`.hero-float`、03 `.rank-item` |
| `--r-card` | 14px | 面板、卡片、版本卡、命令面板、抽屉 | 01 `.panel` 行 473、02 `.ver-card` 行 128、05 行 82/119 |
| `--r-hero` | 20px | 首页 Hero 大卡 | 01 `.hero` 行 333 |
| `--r-island` | 22px | 灵动岛收起/展开 | 01 `.island-pill` 行 172、05 `.island-expanded` 行 55 |
| `--r-pill` | 999px | 胶囊按钮、状态胶囊、进度条 | 01 `.nav-pill` 行 154、02 `.loader-chip` 行 122 |

### 5.2 阴影（两级 + 顶部高光）

| Token | 暗色 | 浅色（01 行 60–91） | 用途 |
|---|---|---|---|
| `--spec-top` | `inset 0 1px 0 rgba(255,255,255,0.06)` | `inset 0 1px 0 rgba(255,255,255,0.9)` | 卡片内高光 |
| `--shadow-1` | `var(--spec-top), 0 4px 16px rgba(0,0,0,0.28)` | `0 1px 2px rgba(16,32,27,0.05), 0 6px 18px rgba(16,32,27,0.06)` | 静止卡片/面板（`--surface` 上的默认阴影） |
| `--shadow-2` | `inset 0 1px 0 rgba(255,255,255,0.10), 0 18px 44px rgba(0,0,0,0.48)` | `0 14px 36px rgba(16,32,27,0.14)` | 浮层（命令面板、抽屉、灵动岛）、悬停卡片 |

- 除主按钮的强调光晕（`0 8px 24px color-mix(in srgb, var(--accent) 26%, transparent)`，01 `.btn-launch-group`；主 CTA 小按钮 `0 4px 14px ...26%`，02 `.btn-pri` 行 165）外，**不新增其他自定义阴影**；悬停只允许从 `--shadow-1` 提到 `--shadow-2`，不叠加多层外发光。
- 草稿 05 的 `--shadow-2` 用了更深的 `0 22px 54px rgba(0,0,0,.56)`（05 行 18），属于浮层特例；实现统一用上表 `--shadow-2`，不再为 05 单独造值。

### 5.3 描边规则

- 面板/卡片默认：`1px solid var(--hair-soft)` + `--shadow-1`；hover 边框 `--hair-2`（或强调可选中卡 `--accent-border`）。
- 可交互控件（输入框、次按钮、chip）：`1px solid var(--hair)`；hover `--hair-2`；选中 `--accent-border`。
- 卡片内部区块（`.ins-sec`、`.ie-cell`、`.feed-row`、`.rank-item`）：只用底色差（`--input` 或 `--card-2`）+ `--hair-soft`，禁止再加 `--shadow-1` 形成「卡中卡」。
- 分隔线只用 `--hair-soft`（如 `.set-row` 顶部、`.cmd-foot` 顶部）；功能分组边界才用 `--hair`。

## 6. 玻璃材质与预算

沿用 v1.4 既有三档完整 token（`ui/css/visual-overlay.css` 已定义，见 `docs/design/ui-premium-glass-v1.4.md` §1），底色与草稿实测对齐（84% = standard，88% = elevated）：

| 档位 | 底色 token（暗） | blur | 内高光/边 | 外阴影 | 用在哪（mockup 实测） |
|---|---|---|---|---|---|
| `glass-subtle` | `color-mix(in srgb, var(--bg) 78%, transparent)` | 12px | `--glass-subtle-hi`、边 `--hair-soft` | `--glass-subtle-shadow` | 顶栏 `.topbar`（01/02/03/04 均 `backdrop-filter: blur(12px)`） |
| `glass-standard` | `color-mix(in srgb, var(--surface) 84%, transparent)` | 18px | `--glass-standard-hi`、边 `--hair-2` | `inset 高光 + --shadow-2` | 命令面板 `.cmd-palette`（05 行 82–92，blur 18）、速览抽屉 `.inspector`（05 行 119–128，blur 18） |
| `glass-elevated` | `color-mix(in srgb, var(--surface) 88%, transparent)` | 24px | `--glass-elevated-hi`、边 `--hair-2` | `inset 高光 + --shadow-2` | 灵动岛展开态 `.island-expanded`（05 行 55–64，blur 24）、钉住态；收起胶囊与 Hero 浮卡也用 elevated（01 实测 20px / 14px，属草稿局部近似） |

**预算与回退（硬约束）**

1. 单页 `backdrop-filter` ≤ 6 处，且只允许出现在浮在内容之上的层（顶栏、灵动岛、浮层）；列表、卡片、筛选条、Hero 内部一律不用。
2. 实测预算：mockup 01 3 处（顶栏 12、`.island-pill` 20、`.hero-float` 14），02/03/04 各 1 处（顶栏 12），05 3 处（灵动岛 24、命令面板 18、抽屉 18，页底 callout 写明「本页 3 处，全站上限 ≤ 6」）。
3. 回退：每个玻璃层必须有 `@supports not (backdrop-filter: blur(1px)) { background: var(--surface); }`（05 行 64/92/128、01/02/03/04 的 `@supports not` 块）以及设置页关闭玻璃时的 `html[data-glass="off"]` 纯色回退（现有 `visual-overlay.css:5124-5151`）。
4. 玻璃底色一律用 `color-mix` 跟随 `--bg`/`--surface`，不写死 rgba，保证主题工作室覆盖后仍一致。

## 7. 动效

> 说明：5 个 mockup HTML 为了静态截图已统一写 `animation: none !important`（每个 HTML 的 `*` 规则），因此 PNG 中看不到动效；以下规范来自 `ui-premium-glass-v1.4.md` §3 与现有 token，与 T-103 原则 9 一致。

| Token / 规则 | 值 | 用法 |
|---|---|---|
| `--dur-fast` | 120ms | hover、按压回弹、聚焦态 |
| `--dur-base` | 200ms | 面板/抽屉内容淡入、岛收起 |
| `--dur-slow` | 320ms | 灵动岛展开（`cubic-bezier(0.2, 0.9, 0.2, 1.05)` 轻过冲） |
| `--ease-out-soft` / `--ease-out` | `cubic-bezier(0.22, 0.61, 0.36, 1)` | 所有位移/淡入默认曲线 |
| 允许属性 | `transform` / `opacity` / 颜色与边框过渡 | 禁止 width/height/top/left 动画；禁止列表逐项 stagger；禁止高频区（进度条、日志、下载 tick）加动画 |
| hover | 卡片不缩放；ghost/图标按钮 `translateY(-1px)`；主按钮 `filter: brightness(1.04)` | 01 `.btn-launch:hover`、`.btn-ghost:hover`、`.icon-btn:hover` |
| 按压 | 仅主按钮 `transform: scale(0.985)` 120ms | 01 `.btn-launch:active` 行 421 |
| reduced-motion | `prefers-reduced-motion: reduce` 下全站 `animation: none !important; transition: none !important` | 现状 `redesign.css:4620+` 已有，保持并扩展新组件 |

## 8. 层级（z-index）契约

口径来自 T-103 §5-2「岛（钉住态）> 命令面板 > 抽屉 > 菜单 > toast」，并结合 `main@32f67f5` 现状值给出迁移目标。落地在阶段 2（T-105 交互基座）统一执行；**本卡不改 CSS**。

| 层 | 目标 token | 目标值 | 现状值（`32f67f5`） | 说明 |
|---|---|---|---|---|
| 钉住态灵动岛 | `--z-island-pinned` | 1100 | `.pg-island-host` 820（`visual-overlay.css:5182`） | 仅 `is-expanded`/钉住态升到最上；未展开胶囊保持 820，不遮挡弹窗 |
| 命令面板 | `--z-palette` | 1080 | 新增（T-105 B1） | 与抽屉互斥（同一时刻至多一个输入型浮层） |
| 抽屉/模态 | `--z-drawer` | 1060 | `.modal-host` 900（`figma.css:576`） | 主题工作室、实例速览、确认框 |
| 上下文菜单 | `--z-menu` | 1040 | `.inst-menu-layer` 950（`redesign.css:4790`） | 实例操作菜单、启动菜单 |
| Toast | `--z-toast` | 1000 | `.toast` 999（`figma.css:558`） | 不拦截点击（`pointer-events: none`） |
| 顶栏 | `--z-topbar` | 20 | 20（01 `.topbar`） | 随页面滚动固定在顶部 |
| 保留层 | `--z-skip-link` / `--z-drop-overlay` | 2000 / 9999 | 2000（`figma.css:1012`）/ 9999（`figma.css:802`） | 无障碍跳转链接与拖放提示，不参与浮层栈 |

交互约束：Esc 从最上层起逐层关闭；关闭后焦点回到触发元素；打开浮层时底层不滚动穿透（现有 modal-host 做法保留）。

## 9. 核心组件规范

每个组件给：结构/尺寸/token/状态，以及「草稿类名 → 目标 `ui/` 选择器」映射。目标选择器优先沿用 `docs/feature-map.md` 的稳定选择器，新增选择器标「新」。

### 9.1 顶栏 Topbar

- 结构：高度 54px；`grid-template-columns: 236px auto minmax(0, 1fr) auto`（01 行 117–127：品牌区 + 主导航 + 灵动岛区 + 右侧动作，gap 12）；或 `236px minmax(0, 1fr) auto`（02–04）。背景 `--surface`（玻璃档 `glass-subtle`，blur 12，底边 `--hair-soft`）。
- 品牌：`.brand-mark` 28×28、`border-radius: var(--r-control)`、`linear-gradient(145deg, var(--accent-hover), var(--accent-deep))`、字 `--ink` 14/700；`.brand-name` 14/700；版本号 11px mono `--muted`。落地对应现有 `index.html` 品牌区，去掉「Avalonia + WebView2」用户可见文案。
- 主导航：`.nav-pill` 高 30px、padding 0 12、`--r-pill`、12/600、默认 `--muted`；hover `--fg` + `--surface-hover`；active `--accent-dim` 底 + `--accent-t` 字 + `inset 0 0 0 1px var(--accent-border)`（01 行 154–164）。目标沿用现有 `.nav-item[data-nav]`（feature-map §1），仅换 token；导航项集合与名称按 feature-map §1 与总方案（见 §2.6；01 草稿顶栏只演示了 6 项，未画「新闻」）。
- 右区：`.cmd-trigger` 高 30px、`--r-control`、`--input` 底 + `--hair` 边（01 行 195–200），内嵌 `.kbd`（11px mono、padding 1 5、`--r-xs`、`--card` 底）；`.icon-btn` 30×30、radius 8、`--input` 底 + `--hair` 边；`.avatar-pill` 高 30px 胶囊（padding 0 10 0 4、`--card` 底 + `--hair`）；窗口按钮 `.win-btn` 26×26。现状 `.workspace-actions.pg-top-actions` 的「音效/恢复区/打开目录」按体检 S9 收敛：音效用 `.icon-btn` 切换态，其余进菜单或图标按钮。新选择器建议：`.pg-topbar`、`.pg-cmd-trigger`（复用 `.cmd-trigger` 样式）。

### 9.2 侧栏 Rail

- 宽度 236px；背景 `--side`；内边距 14px 12px 12px；纵向 gap 12px；右边 `--hair-soft`（01 行 231–244）。
- 搜索：`.rail-search` 高 32px、radius 8、`--input` 底 + `--hair-soft` 边、padding 0 10、12px；对应现有 `.pg-side-search`（`visual-overlay.css:480`），去掉主区重复搜索。
- 筛选 chips：`.rail-chip` 高 24px、padding 0 7、radius pill、11/600 `--muted`；active `--card` 底 + `--fg` + `--hair` 边。
- 实例项：`.inst-item` padding 10、gap 10、radius 10；hover `--surface-hover`；active `--card` 底 + `--accent-border` 边 + `--shadow-1`，左侧 2px 渐变指示条（`--accent-bright`→`--accent-deep`，top/bottom 10px，01 行 275–293）。对应现有 `.inst-item` / 新 `.pg-side` 实例列表；点击区域 ≥44px 高。
- 底部：`.rail-add` 高 34px、虚线 `--hair-2`、radius 8、12/600 `--fg-2`；hover `--accent-border`/`--accent-t`/`--accent-dim`。`.rail-foot` 环境卡 padding 10、radius 10、`--card` 底 + `--hair-soft`，行 `.rail-foot-row` 11px mono（01 行 308–323）。对应现有 `.rail-add`、`.pg-side-foot`。
- 设置页复用同宽左栏：`.set-nav-item` 高 34px、padding 0 10、radius 8、13px；active `--card` 底 + `--accent-t` + `inset 0 0 0 1px var(--accent-border)`（04 行 66–73）；对应现有 `.settings-subnav [data-sub]`，从横排改竖排（04 左栏 236px）。

### 9.3 实例 Hero（mockup 01）

- `.hero`：`border-radius: var(--r-hero)`（20px）、`--surface` 底、1px `--hair` 边、`--shadow-1`、`min-height: 248px`、padding 24px 28px 22px（01 行 333–342）。
- 背景层 `.hero-glow`：径向渐变 `color-mix(accent 24%)` + `color-mix(info 12%)` + 自上而下渐隐到 `--surface`；`.hero-stars`/`.hero-mountains`/`.hero-forest` 用现有 `--pine-mask-*`（草稿名 `--pine-stars/mountains/forest`）遮罩，颜色 `--moon-gold`、`color-mix(accent 18%, bg)`、`color-mix(accent 12%, bg)`（01 行 344–358）。
- 内容：eyebrow 12/600 `--accent-t` + 6px 圆点；标题 `.hero-title` 34/600、line-height 1.1、字距 -0.02em；meta 行 12px `--fg-2`；`.meta-pill` 高 24px、padding 0 10、pill、`--accent-dim` 底 + `--accent-border` 边 + `--accent-t` 11/600 mono。
- 操作区：主按钮组 `.btn-launch-group`（radius 10、阴影 0 8px 24px accent 26%）= `.btn-launch`（高 44、padding 0 24、14/700、渐变 accent-hover→accent、`--ink`、inset 白色高光）+ `.btn-launch-more`（宽 36、左分隔 rgba(0,0,0,.14)）；次按钮 `.btn-ghost` 高 44、padding 0 14、radius 10、`--card` 底 + `--hair` 边 + `--fg-2`（01 行 411–433）。对应现有 `#btnPlay` 与 `.pg-launch-box`，去掉「按住」交互后保留 `#btnPlay` 稳定 id。

### 9.4 按钮层级（一屏至多一个填充主按钮）

| 变体（草稿类） | 高度 | 圆角 | 底色/边/字 | 用在哪 | mockup 行号 |
|---|---|---|---|---|---|
| 主启动 `.btn-launch` | 44px | 10px | 渐变 `--accent-hover`→`--accent`，字 `--ink` 14/700，阴影 accent 26% | 实例 Hero 主按钮 | 01 行 412–419 |
| 主按钮 `.btn-pri` | 32px（02/04）/ 34px（05） | 8px | 同上渐变，字 `--ink` 12/700 | 页面唯一主动作（「一键创建并安装」「打开主题工作室」「保存实例配置」） | 02 行 165–170；04 行 113–117；05 行 161 |
| 次按钮 `.btn-sec` | 32px | 8px | `--card-2` 底 + `--hair` 边 + `--fg-2` 12/600 | 收起配置、刷新等 | 02 行 159–163；04 行 118–122 |
| 轻按钮 `.btn-tint` | 28px | 8px | `--accent-dim` 底 + `--accent-border` 边 + `--accent-t` 12/600 | 卡片级动作（Mod 卡「安装」、`全部更新`） | 02 行 230–235 |
| 幽灵按钮 `.btn-ghost` / `.ui-button` | 44px（Hero）/ 30–36px（列表） | 10px / 8px | `--card` 或透明底 + `--hair` 边 + `--fg-2` | 打开目录、实例详情、弹窗取消 | 01 行 426–432；05 `.ins-act` 36px 行 151–155 |
| 危险幽灵 `.btn-danger-ghost` | 34px | 8px | 透明底 + `--danger-border` 边 + `--danger-t` 12/600 | 仅破坏性动作（结束进程、移出列表） | 05 行 160 |
| 图标按钮 `.icon-btn` / `.win-btn` | 30px / 26px | 8px / 4px | 见 §9.1 | 顶栏、浮层关闭 | 01 行 206–210 / 224–228 |
| 小型按钮 `.ie-btn` | 30px | 8px | `--card-2` 底 + `--hair` 边 + `--fg-2` 12/600 | 岛内操作（打开日志/目录） | 05 行 78 |

- 规则：每个视图填充主按钮 ≤ 1；卡片内动作一律 `.btn-tint` 或更弱；危险动作默认不用填充红色；hover 主按钮 `brightness(1.04)`、次按钮 `translateY(-1px)` + 边框 `--hair-2`；disabled 统一 `opacity: .5` + `cursor: not-allowed`（05 段内置禁用态沿用）；所有按钮 `:focus-visible` 用 2px `--accent` 外环 + 2px offset，不得 `outline: none` 无替代。
- 状态示例：主按钮 loading 时保留宽度、内嵌 14px 旋转或省略号文字，不改变按钮尺寸（防布局跳动）。

### 9.5 面板、卡片、KPI 与列表行

- **面板/卡片**：padding 16px 18px（01 `.panel`/`.stat-card`）或 18px 20px（03 `.card`/`.hero-total-card`）；radius 14px；`--surface` 底；`1px solid var(--hair-soft)`；`--shadow-1`；纵向 gap 12–14px。面板头标题 14/600，右链接 12/600 `--accent-t`（`.panel-link`）。落地映射：`.pg-panel` / 现有 `.panel`、`.card`、`.ui-card`；禁止卡中卡再带边框和阴影。
- **Hero 总时长卡（03）**：padding 18px 20px，radius 14，边 `--accent-border`，底 `radial-gradient(280px 120px at 0% 0%, color-mix(accent 16%), transparent 72%), var(--surface)`；eyebrow 12/600 `--accent-t`；数字 `.hero-num` 34/600 mono；说明 11px `--muted`。
- **KPI 卡（03 `.kpi`）**：padding 16px，radius 14，`--surface` 底 + `--hair-soft` + `--shadow-1`，gap 8；label 12/600 `--muted`；value 20/600 mono；sub 11px `--muted`；右上 spark `.kpi-spark` 高 18px、4px 宽柱、颜色由 `color-mix` 派生（accent/info/moon-gold/success），必需带 `aria-hidden="true"`，文字值必须可独立理解。
- **内嵌行（最近动态/排行/会话）**：`--card-2` 或 `--input` 底、radius 10、padding 10px 12px（`.feed-row`、`.rank-item`、`.sess-row` 03 行 133/159）；无额外阴影。
- **设置行**：`.set-row` padding 15px 20px，顶部分隔 `--hair-soft`，标题 13/600，说明 12px `--muted`，右侧控件固定宽度对齐（04 行 106–110）。
- **版本行**：grid `220px minmax(0,1fr) auto`，gap 16，padding 14px 18px（02 `.ver-row` 行 133–136）。
- **新闻卡**：图配区高度 ≤ 160px（现状约 160px 占卡片 40% 且无信息）；无图时用按实例/分类派生的微渐变封面（`--cover-from`/`--cover-to`），不得多卡重复同一占位文案（针对体检 N-01）。标题 16/600，摘要 13px `--muted`，底部动作按 `.btn-tint` 或文字链接，不用整宽等权重描边按钮堆叠。

### 9.6 徽标、胶囊与键帽

| 变体 | 高度/圆角 | 底/边/字 | 用例 |
|---|---|---|---|
| accent 胶囊 `.meta-pill`/`.ie-chip` | 24px / pill | `--accent-dim` / `--accent-border` / `--accent-t` 11/600（数字用 mono） | 版本号、运行中、更新可用、实例默认 |
| 选中 chip `.loader-chip.active` | 26px / pill | 同上（02 行 122–123） | 加载器筛选 |
| 中性胶囊 `.ui-chip` / `.rail-chip.active` | 22–24px / pill | `--card`/`--card-2` 底 + `--hair` 边 + `--fg-2` | 模组数、计数、模型标签 |
| 警告标签 | 24px / pill | `--warn-soft` / `--warn-border` / `--warn` | Forge/Quilt 预览构建 |
| 危险标签 | 24px / pill | `--danger-soft` / `--danger-border` / `--danger-t` | 错误、移除标记 |
| 键帽 `.kbd` | padding 2px 6px / 4px | `--input` 底 + `--hair` 边 + `--fg-2` 11px mono | Ctrl K、Esc、Enter、快捷键提示 |
| mono 标签 | 24px / pill 或 6px 圆角 | `--input` 底 + `--hair-soft` 边 + `--fg-2` 11px mono | 版本号、下载量、日期 |

- 统一规则：加载器名首字母大写；版本号/日期/数量等宽；标签只表达「状态/属性」，不承载点击（可点击用按钮变体）；同一行最多 1 个 accent 实心胶囊。

### 9.7 输入、分段、开关、滑杆与筛选条

- **输入/搜索**：高 32px、radius 8、padding 0 10、`--input` 底、`1px --hair`、12px；placeholder `--muted`；focus 边 `--accent-border` + `box-shadow: 0 0 0 3px var(--accent-ring)`（现有 `--accent-ring`）；对应 `.rail-search`、`.search-box`（02 行 114–118）、`.install-field input`。禁止两处搜索同一对象。
- **分段控件**：`.seg` 容器 padding 2–3px、radius 8、`--input` 底（02 行 119–121 / 03 行 64–70），内按钮高 26px（02）/28px（03）、radius 4、12/600 `--muted`；active `--accent-dim` 底 + `--accent-t` 字（03 追加 `inset 0 0 0 1px var(--accent-border)`）；每组只能一个 active。页面级模式切换 `.mode-switch` 用 radius 10 + 30px 内按钮（02 行 102–104），仅用于页面头部的互斥主模式；表单单选用 `.seg`/`.seg-sm`（26px 按钮，04 行 133–135）。
- **筛选条**：sticky `top: 0`，padding 10px 14px，radius 14，`--surface` 底 + `--hair-soft` + `--shadow-1`，**不用 backdrop-filter**（02 `.filter-bar` 行 107–112；03 `.filter-bar` 行 59；按 T-103 原则 9）；组间加 11/600 `--muted` 组标签；`z-index` 用顶栏之下、内容之上的层级（如 `--z-filter: 10`，不进入 §8 浮层栈）；筛选后重绘不得销毁焦点。
- **开关**：40×22px，radius pill；开：`--accent` 轨道 + 16px 圆点 `--ink`（右 3px）；关：`--input` 轨道 + `--hair-2` 边 + 圆点 `--muted`（左 3px）（04 `.switch` 行 123–127）。必须保留原生 checkbox/aria-checked 语义与键盘空格切换。
- **滑杆**：轨道高 6px、radius pill、`--input` 底；已填充段 `--accent`；滑块 14px 圆点 + `--accent` 描边；右侧数值用 mono `--fg-2` 12px（04 `.slider-track`/`.slider-knob` 行 138–140、`.slider-wrap` 行 137，当前 `visual-overlay.css` 已有同类）。
- **页内搜索与子导航**：设置页搜索框在左栏顶部 32px 高；子导航竖排 `.set-nav-item`（§9.2），不再使用横排 `.settings-subnav` 9 项占一行（04 行 58–74）。

### 9.8 浮层三件套（命令面板 / 灵动岛展开 / 实例速览抽屉）

**A. 命令面板 Ctrl+K（05 行 82–117）**

- 容器 `.cmd-palette`：宽 560px、radius `--r-card`（14px）、`glass-standard`（84% + blur 18）、边 `--hair-2`、`--shadow-2`；z-index 用 `--z-palette`。
- 输入行：padding 14px 16px，底边 `--hair`；放大镜 16px `--muted`；输入 14px `--fg`，placeholder「启动 或 切换实例 / 打开主题…」；右端 `.kbd` ESC。
- 分组：`.cmd-group` 11/600 `--muted`、padding 6px 10px 4px、字距 0.04em；行 `.cmd-row` padding 9px 10px、radius 8、gap 12；左侧 26px 图标块 `.cmd-ico`（radius 4、`--input` 底 + `--hair` 边 + `--accent-t` 字），标题 13/600，副说明 11px `--muted`；右侧 `.kbd`（Enter / Ctrl 2 / Alt T / G D）。
- 选中态 `.cmd-row.selected`：`--accent-dim` 底 + `inset 0 0 0 1px var(--accent-border)`；**不做重排位移动画**（T-103 Avoid），方向键移动只换选中背景。
- 底部 `.cmd-foot`：padding 9px 14px、`--input` 底、顶边 `--hair-soft`、11px `--muted`，左侧「↑↓ 选择 Enter 执行 Tab 预览实例」，右侧「松光命令面板 · 全键盘可达」。
- 交互与动作来源：索引 7 个一级视图 + 15 个 `data-menu-action`（`feature-map` §6 原 ID 与回调不变）+ 10 个设置子分区（`feature-map` §3）+ 最近实例（数量与名称以 feature-map 与总方案为准，见 §2.6）；Esc 关最上层、焦点回触发元素；与抽屉互斥。目标选择器：`#pgPalette.pg-palette`（新，T-105 定稿）。

**B. 灵动岛展开态（05 行 55–79）**

- 容器 `.island-expanded`：宽 384px、radius `--r-island`（22px）、`glass-elevated`（88% + blur 24）、边 `--hair-2`、`--shadow-2`、padding 14px 16px、gap 12；沿用现有 `#pgIslandHost .pg-island` / `.pg-island-panel` / `.pg-island-ie-*` 稳定选择器（feature-map §2），不改 5 场景契约与关闭开关 `#toggleDynamicIsland`。
- 头部：32px 圆角方块实例徽标（`--r-control`、渐变 accent-hover→accent-deep、字 `--ink` 14/700）+ 实例名 14/600 + 副信息 11px mono `--muted` + 状态胶囊 `.ie-chip`（「运行中」+ 6px 圆点）。
- 数据格 `.ie-grid`：3 列 gap 8；每格 `.ie-cell` padding 8px 10px、radius 10、`--input` 底 + `--hair-soft` 边；label 11px `--muted`，值 14/600 mono。
- 操作行 `.ie-actions`：次按钮 `.ie-btn` 高 30px（打开日志、打开目录）；危险按钮 `.ie-btn.danger` 高 30px（仅「结束进程」，`--danger-soft`/`--danger-border`/`--danger-t`）。
- 危险色克制：整屏（05）只有「结束进程」「移出列表」两处危险色；不得给普通按钮套红。

**C. 实例速览抽屉（05 行 119–164）**

- 容器 `.inspector`：右侧固定，宽 408px，top/bottom 18px、right 20px；radius `--r-card`（14px）、`glass-standard`（84% + blur 18）、边 `--hair-2`、`--shadow-2`；沿用 `#modalHost[data-drawer="true"] .modal`（feature-map §4）形态；目标 `.pg-inspector`（新）。
- 头部 `.ins-head`：padding 16px 18px、底边 `--hair`；标题 16/600，副行 11px mono `--accent-t`（`Fabric 0.16.10 · Java 21 · 4.0 GB`）；右侧 `.ins-close` 28×28 图标关闭按钮（`--r-control`、`--input` 底 + `--hair`）。
- 主体 `.ins-body`：padding 16px 18px、gap 14px；分组块 `.ins-sec` padding 12px 14px、radius 10、`--input` 底 + `--hair-soft` 边、gap 10；分组标题 12/600 `--muted`；KV 行 `.ins-kv` 12px（label `--muted`，value mono `--fg-2`）；更新提示条 `.ins-alert` `--accent-dim`/`--accent-border`，右侧 26px 高 `.btn-tint`/强调小按钮；快捷入口 `.ins-grid-acts` 2 列 gap 8，按钮 `.ins-act` 高 36px（`--card-2` 底 + `--hair` 边 + 12/600 `--fg-2`）。
- 底部 `.ins-foot`：padding 14px 18px、顶边 `--hair`；左「移出列表」用 `.btn-danger-ghost`（高 34px），右「保存实例配置」用 `.btn-pri`（高 34px）；只保留一个主按钮。

### 9.9 空态、错态、加载态（B3 的视觉规范）

**状态机**：`loading → ready | empty | error`；loading 期间只渲染骨架/加载态，不得先闪空态（T-103 原则 3；反面样本 Playnite #3396）。`ready` 但数据为空才允许 `empty`；请求失败进入 `error`。

| 状态 | 结构 | 视觉规格 | 文案要求 |
|---|---|---|---|
| 加载 loading | 骨架块或轻量进度行（`aria-busy="true"`） | 骨架底 `--card-2`，高亮 `--hair` 或现有 skeleton token；不改变布局高度（防跳动）；动画在 reduced-motion 下关闭 | 不显示「暂无数据」 |
| 空 empty | 图标 20px + 标题 + 一行说明 + 主/次动作 | 容器跨整行（在 grid 中用 `grid-column: 1 / -1`，不得落入 `.skins-grid` 单格）；padding 24px；radius 12px；底 `--card-2` 或透明 + `1px dashed var(--hair-2)`（可选）；图标底 40px 圆 `--accent-dim`、图标 `--accent-t`；标题 14/600，说明 12px `--muted` 最多 2 行 | 结构 = 发生了什么 + 下一步；主 CTA 用 `.btn-tint` 或 `.btn-pri`（本屏没有其他主按钮时），次 CTA 用 `.ui-button`；例：皮肤页空态给「选择本地皮肤」+「浏览资源库」 |
| 错误 error | 图标 + 标题 + 原因 + 重试 + 次要出口 | 容器与空态同构；错误色只用于图标/边 (`--danger`/`--danger-border`)，文字仍用 `--fg`/`--fg-2` 保证对比度；重试按钮用 `.btn-tint`；保留现有 data 钩子与 id | 结构 = 发生了什么 + 原因/上限 + 去哪改 + 重试（T-103 原则 12）；禁止只显示「加载失败」 |

- 落地钩子：保留 `[data-pt-empty]`/`[data-pt-error]`、`[data-ss-empty]`/`[data-ss-error]`/`#ssRetry`、`.news-error`/`#newsRetry`、`.download-retry-btn`；组件类建议统一为 `.pg-state` + `data-state="loading|empty|error"`，内层 `.pg-state-ico` / `.pg-state-title` / `.pg-state-desc` / `.pg-state-actions`；对体检 SK-01/02/05、S5、N-01 的修复按本表执行。
- 占位图：不使用浏览器默认控件文案（如「未选择任何文件」）；文件选择按钮用 `.btn-sec` + 文件状态文字（12px `--muted`），选中后显示文件名并允许移除。

### 9.10 与现有门禁/测试的接入要求（阶段 2 实现时）

- 新 token 写入 `:root` 同时登记到 `scripts/gates.cjs` 的 css-tokens 检查；`theme-studio.js:57-74` 白名单补齐 `--card`、`--hair-2`（或 `--hair2` 统一名）、`--glass-*-base` 派生、`--moon-gold`、`--warn-*` 等新增/变更项。
- 视觉规则转硬断言：单屏主按钮数量、`backdrop-filter` 计数 ≤6、reduced-motion 全关、空态不得出现在 loading 前、稳定选择器不变（`.nav-item`、`.inst-card`、`.pt-filter-bar`、`.dl-filter-bar`、`.mod-card`、`.settings-subnav`、`#pgIslandHost .pg-island`、`#modalHost[data-drawer="true"] .modal` 等）进 `ui/tests/ui-visual-contract.test.cjs` 或 `scripts/ui-smoke.mjs` 场景。
- 任何 `ui/**` 改动按 AGENTS.md 走 verify-ui 与 `_worktrees/` 验收；浏览器预览绿不等于单文件 EXE / WebView2 验收。

## 10. 规范抽样自检（与 mockup 逐条对照）

随机抽取 6 条 token/组件规范，对照 mockup HTML 源码与 PNG 呈现；结果均为一致：

| # | 规范条目 | 规范值 | mockup 证据（HTML 行号 + PNG 目视） | 结果 |
|---|---|---|---|---|
| 1 | 基础色 token | `--bg #080d0d`、`--side #0c1212`、`--surface #111918`、`--fg #f1f6f4`、`--accent #4dd8a8`、`--muted #7f958e` | `01-workspace-home.html` 行 8–58 `:root`；01 PNG 背景与卡片颜色一致 | 一致 |
| 2 | 卡片圆角/边/阴影 | radius 14px + `--hair-soft` + `--shadow-1` | `01-workspace-home.html` 行 473 `.panel { padding:16px 18px; border-radius: var(--r-card); border:1px solid var(--hair-soft); box-shadow: var(--shadow-1) }`；`03-playtime.html` 行 101 `.card` 同构；03 PNG 的 KPI/图表卡 | 一致 |
| 3 | Hero 主按钮 `.btn-launch` | 高 44px、padding 0 24、渐变 accent-hover→accent、字 `--ink` 14/700、radius 10 | `01-workspace-home.html` 行 411–419；01 PNG Hero 右下「启动游戏」按钮（44px 高） | 一致 |
| 4 | 分段控件 `.seg` | 容器 radius 8、按钮高 26px/28px、active `--accent-dim` + `--accent-t` | `02-downloads-discover.html` 行 119–121；`03-playtime.html` 行 64–70；02/03/04 PNG 的时间范围/来源切换 | 一致 |
| 5 | 命令面板 `.cmd-palette` | 宽 560px、radius 14px、`glass-standard` blur 18px、边 `--hair-2`、`--shadow-2`；行 padding 9 10、radius 8；选中 `--accent-dim` + accent-border 内描边 | `05-command-and-inspector.html` 行 82–107；05 PNG 左侧面板宽度约 560px、选中行绿色底 | 一致 |
| 6 | 灵动岛展开 `.island-expanded` | 宽 384px、radius 22px、`glass-elevated` blur 24px、三列数据格 gap 8、危险色仅「结束进程」 | `05-command-and-inspector.html` 行 55–79；05 PNG 顶部展开面板与页底说明「本页 3 处 backdrop-filter（全站上限 ≤ 6）」 | 一致 |

补充核对：`01-workspace-home.html` 的浅色块行 60–91 与 `01-workspace-home-light.png` 渲染结果色一致；`05` 的玻璃回退 `@supports not` 在 HTML 行 64/92/128 均存在。

## 11. 未验证边界（诚实声明）

1. **静态规范优先**：实现落地必须同时在暗色、浅色、主题工作室自定义主题下验证；本文的浅色值只有 01 页有画面稿，其余页浅色与 `warn/danger/success` 浅色值未画面稿，表内标「沿用主题派生」的项需在实现时用对比度脚本复核。
2. **对比度基于实色计算**：未计算玻璃/半透明层、背景图、hover 叠色后的最终对比度；真实组合需在真机上用取色器复测，尤其 §2.5 标红的浅色 `--accent`/`--muted`/`--info`。
3. **mockup 为静态 HTML**：5 个 HTML 统一禁用动画，因此 hover/focus/active/加载骨架/reduced-motion 行为未在 PNG 中呈现，也没有真机验证；本文只给规则，效果留待 T-106/verify-ui。
4. **重渲染一致性**：本机 Chrome headless 在 1440×900 重渲染 5 个 HTML，4/5 与原 PNG 字节一致；05 与原 PNG 的差异仅在标题文字抗锯齿（3039 像素，区域 x 24–319 / y 18–56），浅色变体差异仅在主题图标（297 像素，区域 x 1157–1186 / y 11–41），版式与色块一致，详见 `docs/evidence/v15/T-104/HTML重渲染比对.txt`。
5. **字体可用性**：HTML 字体栈依赖 Windows 自带 Segoe UI Variable / Cascadia Code 回退 Consolas；不同机器字体回退可能改变字宽与换行，实际落地以 `ui/` 现有字族别名 + 真机截图为最终依据。
6. **层级值需迁移**：§8 的 z-index 目标值与 `32f67f5` 现有值不同（如 `--modal-host 900`、`--inst-menu-layer 950`、`--toast 999`、`--island 820`），本文不修改代码，迁移由 T-105/阶段 2 统一执行并补交互测试。
