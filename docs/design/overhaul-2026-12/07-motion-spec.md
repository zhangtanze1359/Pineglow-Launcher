# v1.5 UI/UX 革新 · 07 方向 B 组件与动效规范（T-108 阶段1）

> 状态：**独立规范交付（文档）**，2026-12-16。配套：`06-direction-b.md`（方向 B 概念说明）、`mockups-b/concept-b.css`（882 行）、`mockups-b/01-workbench.html`、`mockups-b/02-settings.html`。
> 基线：主工作区 `main@4350a3e` + 本卡新增 `mockups-b/02-settings.*`；文内 CSS 行号均指 `mockups-b/concept-b.css`。
> 范围：方向 B 的**组件规范**（静态尺寸/状态，取自 `concept-b.css` 实测值）与**动效规范**（触发条件、时长、缓动、属性、减动效与低性能降级），每条落到具体组件与页面（页面编号：`01` = 实例工作台，`02` = 全局设置；`CSS 已定义未画面稿` 的浮层单独标注）。
> 边界：只写规范，**不改 `ui/**` 业务代码**；概念稿为静态 HTML，动效规范中标「规范待实现/待新增」的条目当前 CSS 尚未实现，不能当作已交付动效。

## 1. 组件规范（方向 B）

### 1.1 设计原则

1. **色差定层级，静止面不投影**：4 级表面色阶（`--bg #080d0d` → `--side #0a1010` → `--surface #0f1616` → `--surface-2 #141d1c` → `--surface-3 #1a2524`）+ 3 档发丝线（`--hair .07 / --hair-2 .12 / --hair-3 .20`）；阴影只出现在浮层与抬升态（`--shadow-1` / `--shadow-2`），列表与卡片不投影。
2. **一屏一个强调色主按钮**：每页只有 Hero 的 40px 主按钮（01）使用实底薄荷；其余动作用 `btn-secondary`（surface-2 + 内描边）、`btn-ghost`、`btn-soft`（accent-soft 底）或 `icon-btn`。
3. **列表是平面，不是卡片堆**：实例、新闻、任务、设置项都用单一平面 + 1px 发丝分隔；选中用 `--surface-2` 底 + 左侧 2px `--accent` 指示条。
4. **加载器身份色克制**：Fabric/Forge/NeoForge/Quilt/Vanilla 五个颜色只用于 6px 圆点或 36px/44px 字块 12% 混底，不做大面积填充。
5. **等宽标签**：overline（大写、字距 .1em、11px mono）、版本号、计时、百分比、路径用 `--font-mono` + `tabular-nums`。
6. **玻璃只给常驻胶囊与浮层**：页面常驻仅 `.island` 1 处 `backdrop-filter`（blur 20px + saturate 1.3）；命令面板/抽屉各 18px，仅打开时计入。

### 1.2 组件规格表（实测自 `concept-b.css`）

| 组件 | 选择器 / 类 | 规格（实测值） | 状态 | 页面 | 来源行 |
|---|---|---|---|---|---|
| 窗口标题栏 | `.titlebar`、`.mark`、`.wc` | 高 40px；品牌标 20×20 radius 6 渐变；标题 12/600；窗口按钮 30×26 radius 7，hover surface-2 + fg；关闭 hover `--danger` 底 | 默认 / hover | 01、02 | 138–187 |
| 应用侧栏 | `.sidebar`、`.cmd-trigger`、`.nav-item`、`.side-inst`、`.side-foot` | 宽 232px；padding 14 12 12；命令触发 34px radius 9；导航项 34px radius 9 gap 10，13px；active `--surface-2` + 2px `--accent` 左条 + 薄荷图标；实例项 34px radius 8；账户头像 28×28 radius 8；语言/版本 11px | 默认 / hover / active | 01、02 | 200–360 |
| 页面头 | `.page-head`、`.page-sub`、`.head-actions` | 主区 padding 26 32 24；h1 28/600、行高 1.2、字距 -0.015em；副标题 13px `--muted`；右侧动作 gap 8 | 默认 | 01、02 | 365–383 |
| 按钮 | `.btn`、`.btn-sm`、`.btn-lg`、`.btn-primary`、`.btn-secondary`、`.btn-ghost`、`.btn-soft`、`.icon-btn` | 默认 32px、radius 8、13/600；sm 28px/12；lg 40px/radius 10/14；primary：`--accent` 底 + `--on-accent` 字 + inset 顶部高光，hover `--accent-hover`；secondary：`--surface-2` 底 + inset `--hair`；ghost：无底，hover surface-2；soft：`--accent-soft` 底 + `--accent-hover` 字；icon-btn 28×28 radius 8（sm 22×22） | 默认 / hover / active（scale .985） | 01、02 | 388–430 |
| 徽标胶囊 | `.chip`、`.chip-accent`、`.chip-soft`、`.chip-gold` | 高 20px、padding 0 7、pill、11/600；accent-soft / surface-2 / gold-soft 底，无描边 | 默认 | 01 | 432–446 |
| 分段控件 | `.seg` | 容器 padding 2、radius 9、`--surface` 底 + inset `--hair`；按钮高 24px、padding 0 9、radius 7、11/600；on：`--surface-3` 底 + `--fg` + 顶部内高光 | on / off / hover | 01 | 448–472 |
| 输入 / 搜索 / 键帽 | `.search-pill`、`.input`、`.kbd` | 搜索 32px、radius 9、`--input` 底 + inset hair（宽 228；02 页头 236）；输入 34px、radius 8；kbd 高 18、min-w 18、radius 4、11px mono、`--surface-2` 底 + inset hair | 默认 / focus（见 §1.3） | 01、02 | 228–243、475–488、871–874 |
| 灵动岛（收起态） | `.island`、`.ring`、`.udot`、`.go` | 高 36px、radius 22；top 8 居中、z-index 60；`blur(20px) saturate(1.3)` + 双层阴影 + 内高光；进度环 18px；状态文字 12px，数字/速率 11px mono；更新态用金色圆点 + 「查看更新」 | 下载中（01）/ 更新可用（02） | 01、02 | 494–540 |
| Hero | `.hero`、`.hero-art`、`.hero-body`、`.hero-status` | 高 244px、radius 20；插画层 z0 + 渐变遮罩 z1 + 内容 z2；内容最大宽 620、padding 26 32；eyebrow 11px mono 大写、字距 .14em、`--accent`；h2 34/600、行高 1.15、字距 -0.02em；meta 13px；主按钮 40px；状态胶囊高 26px pill | 默认（插画静态） | 01 | 547–623 |
| 实例列表 / 新闻行 | `.plane`、`.list`、`.inst`、`.news-row` | 平面 `--surface` radius 14；实例行 grid 36px / 1fr / auto、高 64px、padding 0 14 0 16、行间 1px `--hair`；图标块 36×36 radius 10、loader 12% 混底；名称 14/600；meta 12px `--muted`；累计时长 mono 12；选中 `--surface-2` + 2px `--accent` 左条；新闻行高 38px、日期 mono 11 | hover / selected | 01 | 636–706 |
| 统计 / 队列平面 | `.stat-plane`、`.overline`、`.stat-big`、`.bars`、`.kpi-row`、`.queue`、`.task`、`.track` | 统计面 padding 16 18 14；overline 11px mono 大写、字距 .1em；大数字 28px mono；7 柱 gap 6、高 46；KPI 行顶部分隔 hair，KPI 值 14px mono；队列 padding 14 18 6；任务行上下 11/12 + hairline；进度轨道高 3px `--surface-3` + `--accent` 填充；任务百分比 12px mono `--accent` | 默认 | 01 | 708–746 |
| 设置子导航 | `.settings-layout`、`.subnav`、`.subnav-item`、`.subnav-foot` | 布局 188px + 740px、gap 40；子导航项高 34px、radius 8、13px；on：`--surface-2` 底 + fg 600 + 薄荷图标；foot 11px + 顶部分隔 | hover / on | 02 | 751–769 |
| 设置分组行 | `.group`、`.srow`、`.switch`、`.slider`、`.val`、`.save-note` | 分组 `--surface` 底 radius 14、无阴影；行 min-height 62（02 页内微调 58）、padding 12 16、行间 hairline；标题 13/600、说明 12px `--muted`；开关 36×20 pill、滑块 16px（on：`--accent` 轨道 + `--on-accent` 滑块）；滑杆 184×4、滑块 14px；数值 mono 13；保存提示 11px + 薄荷对勾 | default / on / off | 02 | 775–796 |
| 浮层（CSS 已定义，未画面稿） | `.overlay`、`.palette`、`.pal-row`、`.drawer` | overlay 遮罩 `--scrim` z100；palette 宽 620、radius 18、blur 18 + saturate 1.25、双层阴影；行高 42、radius 10、选中 surface-2 + 2px accent 左条；抽屉宽 480、右侧滑出、blur 18；仅打开时计入 backdrop 预算 | open / close / selected | 01、02 可调用（本次未渲染 PNG） | 801–881 |

### 1.3 状态与可达性补充（规范要求；`concept-b.css` 现状未全部实现）

- **焦点态**：所有可交互元素（`.btn`、`.icon-btn`、`.wc`、`.nav-item`、`.side-inst`、`.subnav-item`、`.seg button`、`.switch`、`.slider`、`.search-pill`、`.input`、`.cmd-trigger`、`.chip` 若可点）必须有 `:focus-visible` 指示：`outline: 2px solid var(--accent); outline-offset: 2px` 或等效 `box-shadow: 0 0 0 3px var(--accent-ring)`，**禁止无替代的 `outline: none`**；当前 `concept-b.css` 未定义 `:focus-visible`，落地时必须补。
- **禁用态**：`opacity: .45` + `cursor: not-allowed`，不触发 hover/active 动效（当前 CSS 未定义 disabled，落地补）。
- **语义与键盘**：开关用 `role="switch" aria-checked` 且可空格切换；滑杆 `role="slider"` + `aria-valuemin/max/now/valuetext` + 方向键步进；状态胶囊 `role="status"`；导航激活项 `aria-current="page"`；分段控件 `aria-pressed`。
- **命中区**：图标按钮视觉 28×28/22×22，命中区不小于 32×32；开关视觉 36×20，命中区不小于 32px 高；滑杆命中区不小于 24px 高（当前 CSS 未加，落地补 padding）。
- **对比度**：方向 B 暗色 token 全部通过 AA，最低 `--subtle` on `--surface-3` = 4.66:1（实测见 `06-direction-b.md` §5）。

## 2. 动效规范（方向 B）

### 2.1 原则

1. **反馈即可，不表演**：动效只用于状态反馈（hover/press/开关/选中）、空间定向（浮层出现/消失）与加载指示；不加入场轮播、视差、循环装饰。
2. **数据密集区零动画**：实例列表、新闻行、任务行、进度条、图表柱不做入场动画、不做逐项 stagger；进度按数据 tick 直接跳变。
3. **只动合成层友好属性**：只允许 `transform`、`opacity` 与颜色/阴影/边框颜色过渡；禁止 `width` / `height` / `top` / `left` / `margin` / `padding` 过渡。
4. **时长只三档**：120ms（反馈）、200ms（面板/浮层出现）、320ms（展开/复杂过渡），不使用更长的默认过渡。
5. **减动效与低端降级内置**：每条动效都必须有 `prefers-reduced-motion` 与低性能（玻璃不可用/页面隐藏/不透明度回退）降级行为；降级后功能与状态完全保留。
6. **现状边界**：`concept-b.css` 现有 9 处 `transition`，仅涉及 `background` / `color` / `box-shadow` / `transform` 四个属性；**0 个 `@keyframes`、0 处 `animation`**（静态稿）。下表标「规范待实现」的条目是给阶段 2 的规范，不是已实现动效。

### 2.2 时长与缓动 token

| Token | 值 | 来源 | 用途 |
|---|---|---|---|
| `--dur-fast` | 120ms | `concept-b.css:81` | hover、按压、开关、选中、行反馈 |
| `--dur-base` | 200ms | `concept-b.css:82` | 浮层出现（命令面板、抽屉、展开面板） |
| `--dur-slow` | 320ms | `concept-b.css:83` | 仅用于灵动岛展开这类复杂展开/收起 |
| `--ease-out` | `cubic-bezier(0.22, 0.61, 0.36, 1)` | `concept-b.css:84` | 默认进入/反馈曲线 |
| `--ease-spring` | `cubic-bezier(0.2, 0.9, 0.2, 1.04)` | `concept-b.css:85` | 仅灵动岛展开的轻微过冲，不做按钮回弹 |
| `--dur-pulse`（建议新增） | 1800ms | 本规范建议 | 运行中状态圆点呼吸、骨架呼吸（错开骨架可用 1600ms） |
| `--dur-firefly`（建议新增） | 3600ms | 本规范建议 | Hero 萤火呼吸（仅两种状态间 opacity 变化） |

### 2.3 组件 / 页面动效明细（逐项可落地）

| 编号 | 组件与页面（选择器） | 触发条件 | 时长 / 缓动 | 变化属性 | 降级（减动效 / 低性能） | 现状 |
|---|---|---|---|---|---|---|
| M01 | 窗口按钮 `.wc`（01、02） | hover / focus-visible | 120ms `--ease-out` | background、color | 减动效：即时切换；低性能：仅换底色，不做阴影 | 已实现（CSS） |
| M02 | 主导航 `.nav-item`、侧栏实例 `.side-inst`（01、02） | hover / active / selected | 120ms `--ease-out` | background、color | 减动效：即时切换；低性能：只换背景，保留左侧 2px 静态指示条 | 已实现（CSS） |
| M03 | 命令触发 `.cmd-trigger`、图标按钮 `.icon-btn`、搜索 `.search-pill`（01、02） | hover / focus-visible | 120ms `--ease-out` | background、color、box-shadow（inset hair） | 减动效：即时；低性能：只换背景与边框颜色，不做阴影过渡 | 已实现（CSS）；focus 态待补 |
| M04 | 通用按钮 `.btn`（01、02） | hover / active | 120ms `--ease-out` | background、color、box-shadow、transform | 减动效：去掉 `scale(.985)`，仅保留颜色即时变化；低性能：去掉 box-shadow 过渡与缩放，只换底色 | 已实现（CSS transition 含 transform） |
| M05 | 分段控件 `.seg button`（01） | 切换/ hover | 120ms `--ease-out` | background、color | 减动效：即时；低性能：只换底色；不做滑块位移动画 | 部分实现（按钮 transition，无滑块） |
| M06 | Hero 主按钮 `.btn-primary.btn-lg`（01） | hover / active | 120ms `--ease-out` | background、transform | 减动效：无缩放，hover 仅换底色；低性能：只换底色 | 已实现 |
| M07 | Hero 插画 `.hero-art`（01） | 默认静态；可选萤火呼吸（最多 3 个圆点） | 0ms（默认）或 3600ms `ease-in-out` 无限循环 | opacity（仅萤火点） | 减动效：完全静态；低性能：完全静态；`document.hidden` 时暂停；不做法视差/缩放 | 默认静态已实现（`hero-art.js` 注入 SVG）；呼吸为可选待实现 |
| M08 | 状态胶囊 `.island`（01、02） | 场景切换（下载/更新/运行）；点击展开/收起；运行中小圆点 | 内容切换：旧淡出 80ms → 新淡入 120ms；展开：320ms `--ease-spring`（面板 opacity + translateY -6px→0），收起 200ms `--ease-out`；圆点呼吸 1800ms `ease-in-out` 循环 | opacity、transform（面板）；圆点 opacity | 减动效：内容直接切换、面板直显、圆点静态；低性能：`data-glass="off"` 或不支持 backdrop 时用实色 `--overlay`、状态切换不加淡入；宽度不做动画 | 静态状态已实现；展开/切换动效规范待实现 |
| M09 | 命令面板 `.palette` / `.overlay`（01、02，CSS 已定义未画面稿） | Ctrl+K 打开 / Esc 关闭 / 方向键切换选中 / 输入过滤 | 打开：遮罩 opacity 120ms，面板 opacity + translateY(-6px→0) 200ms `--ease-out`；关闭 120ms `--ease-out`；选中 `.pal-row.sel` 背景切换 120ms 或即时；**结果列表不做重排位移动画** | opacity、transform、background、box-shadow | 减动效：无位移淡入，直接显示；低性能：关闭时移除 `backdrop-filter`、使用实色 `--overlay` 回退 | 规范待实现 |
| M10 | 实例速览抽屉 `.drawer`（01、02，CSS 已定义未画面稿） | 打开 / 关闭 / Esc | 打开：translateX(12px→0) + opacity 0→1，200ms `--ease-out`；关闭 120ms `--ease-out`；内容分组不做 stagger；焦点移入抽屉 | transform、opacity | 减动效：直接显示/隐藏；低性能：实色回退、无 blur；关闭后焦点回触发元素 | 规范待实现 |
| M11 | 设置开关 `.switch`（02） | 点击 / 空格切换 | 轨道 background 120ms `--ease-out`；滑块位移 `left 2px ↔ 18px` 以 transform 实现 120ms `--ease-out`；无回弹 | background、transform | 减动效：滑块直接跳位，状态立即切换；低性能：只换轨道颜色 | 静态已实现；过渡规范待实现 |
| M12 | 设置滑杆 `.slider`（02） | 拖动 / 键盘方向键 | 拖动中无过渡（跟手）；键盘步进无过渡或 60ms `--ease-out`；数值实时用 tabular-nums | transform / left（滑块位置，拖动由指针事件直接设置，不写 CSS 过渡到 width） | 减动效：无过渡；低性能：仅更新滑块位置与数值文本；不做惯性/回弹 | 静态已实现；交互规范待实现 |
| M13 | 下载进度 `.track i`、胶囊进度环 `.island .ring`（01、02） | 数据 tick 更新 | 0ms（无 transition、无 animation）；按 ≥1s tick 直接跳变；暂停按钮 hover 120ms | 值/宽度由数据直接设置（非动画） | 减动效：同现状；低性能：页面隐藏时暂停 tick，恢复时重绘当前值 | 现状符合（静态无动画） |
| M14 | 列表刷新 `.inst` / `.news-row` / `.task` / `.srow`（01、02） | 数据加载完成 / 筛选切换 | 0ms；禁止入场动画与逐项 stagger；只保留 hover/selected 的 120ms 反馈 | 仅 background/color 反馈 | 减动效：即时；低性能：直接更新 DOM，不整块淡入，不销毁焦点 | 现状符合（无动画） |
| M15 | 页面切换（01 ↔ 02） | 切换一级视图 | 内容区整体 opacity 0→1 160ms `--ease-out` 一次；不位移、不逐卡 | opacity | 减动效：即时切换；低性能：即时切换 | 规范待实现 |
| M16 | 加载骨架（全站，实例/新闻/设置首次加载） | loading 状态 | opacity .55↔.85 呼吸 1600ms `ease-in-out` 循环；`loading` 结束立即停；加载完成前不得先画空态 | opacity | 减动效：静态骨架（不呼吸）；低性能：静态骨架；reduced-motion 下不消失但不动 | 规范待新增（概念稿无骨架类） |
| M17 | 主题 / 玻璃切换（02） | 切换主题、开关「玻璃质感」 | 0ms 即时（不做整页颜色过渡）；`html[data-glass="off"]` 即时切换 | 颜色 token / backdrop-filter | 减动效：同现状；低性能：不支持 `backdrop-filter` 时始终实色回退，不出现瞬时模糊闪烁 | 规范待实现 |
| M18 | 焦点指示（01、02 全站） | Tab / 方向键聚焦 | 0ms 即时出现 2px `--accent` outline（偏移 2px）或 3px `--accent-ring` | outline / box-shadow | 减动效：同现状；低性能：同现状；任何降级下不得移除焦点可见性 | 规范要求（CSS 未定义，待补） |

### 2.4 减动效策略（`prefers-reduced-motion: reduce`）

- 全站统一在 CSS 末尾兜底（与现有 `ui/css/redesign.css` 的 reduced-motion 兜底一致），新组件不得绕开：

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
  .island, .palette, .drawer, .overlay, .skeleton { animation: none !important; }
  .btn:active, .wc:active { transform: none !important; }
}
```

- JS 动效（Hero 萤火、胶囊内容切换）在 `window.matchMedia('(prefers-reduced-motion: reduce)').matches` 时直接跳过，且监听 change 事件实时切换。
- 减动效下仍保留全部状态表达：胶囊圆点静态颜色、开关位置、滑杆数值、焦点环、加载骨架静态占位。
- 不通过闪烁传达信息（无 3Hz 以上闪烁），不用动画作为唯一状态提示。

### 2.5 低性能与低端降级

1. **玻璃回退**：`.island`、`.palette`、`.drawer`、`.overlay` 在不支持 `backdrop-filter` 时用实色 `--overlay` 背景；`html[data-glass="off"]` 同样即时关闭所有 blur（`concept-b.css` 目前未带该回退，落地必须补 `@supports not (backdrop-filter: blur(1px))`）。
2. **玻璃预算**：01/02 页常驻只有 `.island` 1 处（blur 20px）；打开命令面板或抽屉时 +1（blur 18px），两者互斥时峰值 2 处，远低于 6 处上限；禁止给列表、卡片、Hero 加 `backdrop-filter`。
3. **页面隐藏暂停**：`visibilitychange` / `document.hidden` 时暂停 `.island` tick、圆点呼吸、Hero 萤火与骨架呼吸；恢复可见时重绘当前值而不补播动画。
4. **`will-change` 约束**：只在打开/关闭动画进行期间给 `.palette` / `.drawer` / `.island` 面板加 `will-change: transform, opacity`，`transitionend` 或关闭后移除；列表项、按钮、卡片不加常驻 `will-change`。
5. **并发动画限制**：同一时刻最多 1 个状态呼吸动画 + 1 个浮层过渡；禁止列表 stagger、布局属性动画与 `requestAnimationFrame` 常驻循环（灵动岛 tick 除外，且隐藏暂停）。
6. **无 SVG / 图片滤镜动画**：Hero 插画默认纯静态 SVG 渲染；不做大面积 `filter`、`box-shadow` 逐帧动画。

### 2.6 可验收断言（交 T-106 / `ui-visual-contract` 输入）

| 编号 | 断言 | 检查方法 | 对应条目 |
|---|---|---|---|
| A1 | `transition-property` 白名单：仅 background-color / color / box-shadow / border-color / transform / opacity；`.inst`、`.task`、`.track i`、`.srow`、`.pal-row` 不得出现 width / height / top / left / margin / padding 过渡 | 静态扫描 CSS 的 transition 声明 | §2.1、M04、M08、M09、M11 |
| A2 | `@keyframes` / `animation` 只允许出现在 `.pg-island-dot`（或 `.island .live-dot`）呼吸、skeleton 呼吸、可选 Hero 萤火；`.inst`、`.news-row`、`.task`、`.pal-row` 无 `animation` 且无 `animation-delay` stagger | 静态扫描 + DOM 计算样式 | M07、M13、M14、M16 |
| A3 | `.track i` 与 `.island .ring` 无 CSS `transition` / `animation`；进度按数据 tick 直接更新 | 计算样式 + 录制对比 | M13 |
| A4 | `prefers-reduced-motion: reduce` 下全部 `animation`/`transition` 时长降为 ≤0.01ms 或 none，`.btn:active` 无 transform，功能与状态文本正确 | 浏览器 emulation 截图/DOM 检查 | §2.4、M01–M18 |
| A5 | `backdrop-filter` 计数：01/02 常驻 1（`.island`），打开 palette 或 drawer 时峰值 2，单页 ≤ 6；`@supports not` 或 `data-glass="off"` 时为 0 且用实色背景 | 计算样式扫描 | §2.5 |
| A6 | 键盘 Tab 遍历所有交互元素（按钮、导航、分段、开关、滑杆、搜索、抽屉/面板行）均有 ≥2px 可见焦点环，且不出现无替代的 `outline: none` | 截图 / 计算样式 / 键盘走查 | §1.3、M18 |
| A7 | 页面 `hidden` 时灵动岛 tick、圆点呼吸、骨架呼吸、Hero 萤火暂停；恢复后显示当前值 | `visibilitychange` 切换 + DOM 采样 | §2.5、M07、M08、M13、M16 |
| A8 | 热区尺寸：图标按钮命中区 ≥32×32、开关命中区 ≥32px 高、滑杆命中区 ≥24px 高 | 元素 bounding box | §1.3 |
| A9 | 加载态纪律：数据未返回前不出现空态节点；骨架停止后才渲染 ready / empty / error | 场景测试 + DOM 断言 | M16、T-103 原则 3 |

### 2.7 未验证边界（诚实声明）

1. **概念稿无实际动效实现**：`concept-b.css` 只有 9 处 `transition`（background / color / box-shadow / transform）与 0 个 `@keyframes` / `animation`；本规范中 M07–M12、M15–M18 的触发与过渡细节是给阶段 2 的设计目标，未在浏览器中实测时长/缓动/帧率，也未在 WebView2 真机验证。
2. **浮层未画面稿**：`.palette` / `.drawer` 只在 CSS 中定义，本次两张 PNG（01、02）没有展示它们；相关动效条目（M09、M10）仅来自 CSS 静态结构推导，未做视觉或交互验证。
3. **方向 B 只有暗色**：未定义浅色主题；对比度与玻璃回退未在浅色或自定义主题下验证。
4. **未验证** reduced-motion 真机行为、页面隐藏暂停、低端 GPU 下 blur 性能、120%–200% DPI、英文界面与响应式布局；这些留待 T-106 与 `verify-ui` 真机验证。
