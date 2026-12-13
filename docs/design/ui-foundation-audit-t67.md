# T-67 UI 基底审计报告（只审不改代码）

> **审计基线**：`main@a2ed255`（v1.2.0 之后，v1.3 UI 质量阶段开工前）  
> **审计范围**：`ui/index.html`、`ui/css/*.css`（4 层 10,627 行）、`ui/js/*.js`（19 文件 15,399 行）、`ui/tests/*.test.cjs`（40 文件 16,077 行）、`scripts/check-css-tokens.cjs`、`dev/PineglowLauncher/Pineglow.Launcher.Services/ThemeProfileStore.cs`、Avalonia 宿主壳（832 行）。  
> **约束**：本轮只读审计、不改动任何 CSS/JS/C#/测试/工作流文件；结论供 Lead 拍板后分批落入 T-68～T-72。

---

## 0. 逐项裁定总览（引入 / 借片段 / 不引入）

| 序号 | 审计项 | 结论 | 一句话依据 |
|---|---|---|---|
| ① | daisyUI 整库（CSS 框架/主题） | **不引入** | 与现有 4 层 CSS 发生 **9 类 / 131 处**直接类名碰撞，且自带 `oklch()` / Tailwind 重置会破坏 133 token 门禁与 `#pg-theme-override` |
| ①-b | daisyUI / HyperUI / coss 组件结构与样式思路 | **借片段** | 仅拆取纯 HTML 结构、焦点环、表单分组等语义片段，改写为松光自有类名并全部绑定 `:root` token，0 构建链、133 token 门禁零波动 |
| ② | daisyUI 主题变量体系（`--color-*` 等） | **不引入（不对齐）** | 保持松光既有 **8 语义色 + `#pg-theme-override` 白名单**；同时发现后端 `DeriveTokens` 仅输出 19 个 token（含 2 死 token）与前端预览 69 个 token 存在漂移，建议在自有体系内补齐 |
| ③ | 全局圆角收口（借鉴单基底圆角理念） | **借片段（收敛为自有单基底）** | 现状 528 处 `border-radius` 中 **240 处（45.5%）是散落字面量**，10 个圆角 token 跨层漂移；收敛为**单一基底 `--radius: 10px`** + 最小语义梯队，不引入 daisyUI `--radius-*` 变量 |
| ④ | Lucide 图标（本地静态子集） | **引入（仅本地静态子集）** | 现有 27 处 `<svg>` + 2 处 Unicode 符号分散在 8 文件、3 套互不共享的 `uiIcon` 表；抽取 ~25–30 个 ISC 许可 path 收口进单一 `ui/js/icons.js`（约 4–6 KB），**不走 CDN**、100% 离线随单文件 EXE 嵌入、严禁混第二套图标 |
| ⑤ | 字体双 token 架构（`--font-head` / `--font-body`） | **保留双 token 语义，不引入 Outfit/Geist 字体文件** | 实测 `figma.css` 的 Outfit/Geist 已被 `pineglow.css` / `redesign.css` **完全覆盖为死声明**，仓库 0 字体文件；Windows 11 原生 `Segoe UI Variable Display/Text` + `Microsoft YaHei UI` + `Cascadia Mono` 零体积、离线清晰；重点应把 37 档字号 / 9 档字重收口到 7 档 / 3 档 |
| ⑥ | 动效体系（一页一处、纯 CSS、可关） | **借片段（纯 CSS 自写，不引入 JS 动效库）** | 现有 5 个 `@keyframes`、6 处 `prefers-reduced-motion` 已具备良好骨架；控制每页最多 1 处 GPU 合成动效（`transform`/`opacity`），并削减 `visual-overlay.css` 里的 **18 处 `backdrop-filter`** 以防 WebView2 掉帧 |
| ⑦ | 框架迁移（保留纯 HTML vs Vue vs Avalonia 原生） | **建议：v1.3 保留纯 HTML/JS + 渐进拆模块** *(供 Lead 拍板)* | `launcher.js` 4,991 行（总 JS 15,399 行）+ 40 份 16,077 行 `vm.runInContext` 测试重写成本极高；v1.3 目标是视觉质感与基底整洁，保留零构建链可立即交付且不拖慢发版；详见 §7 对比矩阵 |

---

## ① daisyUI 类名碰撞、覆盖顺序与 133 Token 门禁保持方式

### 1.1 现有四层 CSS 叠层结构（`ui/index.html:8-11`）

| 加载顺序 | 文件 | 行数 | 字节 | `:root` token 数 | `:root` 外裸色值 | 纳入 `check-css-tokens.cjs`？ |
|---|---|---:|---:|---:|---:|---|
| 1 | `ui/css/figma.css` | 1,045 | 55,914 | 30 | 0 | 是 |
| 2 | `ui/css/pineglow.css` | 397 | 20,361 | 24 | 0 | 是 |
| 3 | `ui/css/redesign.css` | 5,458 | 175,021 | 133 | 0 | 是（3 层并集 = **133**） |
| 4 | `ui/css/visual-overlay.css` | 3,727 | 93,951 | 108（覆盖 76 + 独有 32） | 0 | 否（当前豁免，但已 0 裸色值） |
| **合计** | 4 层 | **10,627** | **345,247** | 133（前三层）/ 165（四层并集） | **0** | — |

### 1.2 daisyUI v4/v5 通用类名直接碰撞清单（机器扫描全 4 层）

在 4 层 CSS 中命中 daisyUI 标准组件类名的**共有 9 个类名、131 处选择器声明**：

| 碰撞类名 | 总命中 | `figma.css` | `pineglow.css` | `redesign.css` | `visual-overlay.css` | 冲突后果 |
|---|---:|---:|---:|---:|---:|---|
| `.filter` | 40 | 4 | 2 | 23 | 11 | daisyUI v5 新增 `.filter`（radio 筛选组 `display:flex` + 隐藏子元素规则），直接破坏下载/内容/设置筛选条 |
| `.btn` | 22 | 0 | 0 | 16 | 6 | daisyUI 核心按钮类（自带高度/内边距/阴影/边框/active 缩放），全面污染全站 `.btn.sm/.primary/.ghost` |
| `.modal` | 19 | 2 | 2 | 11 | 4 | daisyUI `.modal` 使用 `position:fixed; opacity:0; pointer-events:none` 隐藏态，会直接令现有抽屉/弹窗失灵或定位错乱 |
| `.toggle` | 12 | 4 | 0 | 0 | 8 | daisyUI `.toggle` 是复选框滑块样式，与松光设置页自定义开关冲突 |
| `.card` | 12 | 0 | 0 | 7 | 5 | daisyUI `.card` 强制 `display:flex; flex-direction:column; position:relative`，覆盖松光卡片网格与内边距 |
| `.toast` | 10 | 2 | 1 | 6 | 1 | daisyUI `.toast` 是固定角落容器，覆盖松光底部居中 `#toast` 定位与动效 |
| `.avatar` | 8 | 1 | 1 | 4 | 2 | daisyUI `.avatar` 改写 `display:inline-flex` 与内部 `img` 尺寸裁切 |
| `.modal-box` | 7 | 0 | 0 | 6 | 1 | 与 daisyUI `.modal-box` 100% 同名，覆盖弹窗最大宽度/内边距/背景 |
| `.menu-title` | 1 | 0 | 0 | 1 | 0 | 覆盖右键/更多菜单分组标题样式 |
| **合计** | **131** | **13** | **6** | **74** | **38** | — |

### 1.3 覆盖顺序风险分析

- **插在 `figma.css` 之前**：daisyUI 虽会被松光同权重规则覆盖，但 daisyUI 设定的**额外属性**（如 `.modal` 的 `pointer-events`/`visibility`、`.btn` 的 `height`/`min-height`/`animation`、`oklch()` 背景与边框）只要松光 CSS 没显式重置，就会**静默泄漏**进每个组件。
- **插在 `visual-overlay.css` 之后**：直接覆盖全站 131 处样式，且其 `oklch()` token 覆盖会把 T-61 主题工作室运行时注入的 `#pg-theme-override` 架空。
- **开启 Tailwind/daisyUI 前缀（`daisy-`）**：需要引入 Tailwind v4 + PostCSS/Vite 构建链，违背现有纯静态零构建架构，且仍需维护两套并行样式系统。

### 1.4 133 Token 门禁（`scripts/check-css-tokens.cjs`）保持方式

`scripts/check-css-tokens.cjs` 强制三条不变量：
1. `figma.css` / `pineglow.css` / `redesign.css` 三层在 `:root` 块外**禁止任何字面十六进制色值**（`#xxx`～`#xxxxxxxx`）；
2. 三层中所有 `var(--xxx)` 引用的 token **必须在三层 `:root` 中有定义**；
3. **禁止死回退**（token 已有定义时不得写 `var(--x, #hex)`）。

**保持策略**：
- **不引入 daisyUI 整库**，仅**借片段**（DOM 结构、交互态模式、可访问性属性），所有借来片段的样式一律归入现有层（或未来的收敛层），类名沿用松光命名（如 `.pg-*`），所有颜色声明 100% 引用已有 `:root` token（禁止出现任何 `oklch(...)` / `#hex` 裸色）。
- **门禁数量锚定**：不随借片段擅自膨胀 token 数——若需收敛圆角/字号，仅在通过 T-68 规范评审后同步刷新 `docs/baseline.md`，确保 `node scripts/gates.cjs --only css-tokens` 与 `check-css-tokens.cjs` 全程绿灯。
- **附带收益**：实测 `visual-overlay.css` 在 `:root` 外裸色值已为 **0**，具备在后续单独卡中并入 token 审计（或与 `redesign.css` 收敛合并）的条件。

---

## ② 主题变量映射表（daisyUI vs 现有 Token vs 主题工作室）

### 2.1 结论：**不对齐 daisyUI 主题变量，仅借组件结构**

**依据**：
1. **色彩空间与校验契约不兼容**：daisyUI v5 主题变量使用 `oklch(...)` 亮度/彩度/色相空间，而松光 T-61 主题工作室前后端已锁定 `#rrggbb` / `#rrggbbaa` 十六进制校验（`ThemeProfileStore.cs` + `ui/js/theme-studio.js:20` `HEX_COLOR_RE`）以及后端派生单测。
2. **双主题与自定义引擎已自洽**：松光已经有完整的运行时单例覆盖层 `<style id="pg-theme-override">` + 73 项白名单 `ALLOWED_CSS_TOKENS`（`ui/js/theme-studio.js:42-59`）。硬塞一层 `--color-primary: var(--accent)` 映射只会增加第三套命名并扩大白名单攻击面，没有任何用户收益。
3. **借组件只需在落位时做一次静态映射**：参考外部组件片段时，人工把片段里的 daisyUI 变量替换成松光对应 token 即可，**运行时不保留任何 `--color-*` 变量**。

### 2.2 静态对照映射表（仅用于「借组件片段」时的人工翻译）

| 语义角色 | daisyUI v5 变量 | 主题工作室 8 语义色 (`ThemeProfile`) | 现有高频消费 CSS Token（4 层 `var()` 次数） | 后端 `DeriveTokens` 输出？ | 前端预览 `derivePreviewTokens` 输出？ |
|---|---|---|---|---|---|
| 品牌主色 | `--color-primary` | `accent` (`#4dd8a8`) | `--accent` (170)、`--green` (54) | 是 | 是 |
| 主色深/浅/悬停态 | *(无独立变量，靠 color-mix)* | 由 `accent` 派生 | `--accent-t` (70)、`--accent-dim` (45)、`--accent-hover` (44)、`--accent-border` (42)、`--accent-tint` (36)、`--green-dark` (14) | 仅 `--green-dark`/`--accent-tint` | 全部输出 |
| 主色上文字 | `--color-primary-content` | 由 `accent` 亮度计算 | `--ink` (37)、`--ink-on-green` | **否** | 是 |
| 画布底层背景 | `--color-base-100` | `bg` (`#0a0f0f`) | `--bg` (24)、`--base` (12)、`--side` | `--bg`/`--base` | 全部输出 |
| 一级卡片/面板面 | `--color-base-200` | `surface` (`#121a19`) | `--surface` (64)、`--card` (50)、`--band` (6)、`--card-grad-top` (34)、`--card-grad-bottom` (33) | `--surface`/`--card`/`--band` | 全部输出 |
| 二级浮层/输入面 | `--color-base-300` | `surface2` (`#172120`) | `--card-2` (61)、`--band2` (17)、`--input` (56)、`--input2` (28)、`--surface-hover` (36) | 仅 `--card-2`/`--band2` *(另输出死 token `--input-bg`)* | 全部输出 |
| 主正文文字 | `--color-base-content` | `text` (`#f1f6f4`) | `--fg` (**199**)、`--text` (99)、`--ink2` (53)、`--fg-2` (19) | 仅 `--text` *(未输出 `--fg`!)* | 全部输出 |
| 次要/说明文字 | *(base-content/60)* | `muted` (`#849a93`) | `--muted` (**268**)、`--meta`、`--subtle` | 仅 `--muted` | 全部输出 |
| 边框/分隔线 | *(base-content/15)* | `border` (`#25302e`) | `--hair` (**209**)、`--border` (124)、`--hair2` (100)、`--border-ink` (55)、`--border-hover` (16)、`--hairline` (15) | 仅 `--border` *(未输出 `--hair`/`--hair2`!)* | 全部输出 |
| 危险/错误 | `--color-error` | `danger` (`#ff7b91`) | `--danger` (48)、`--danger-soft`、`--danger-border` | 仅 `--danger` | 全部输出 |
| 警告/信息/成功 | `--color-warning` / `info` / `success` | 固定语义（不随主题漂移） | `--warn` (24)、`--pink` (31) 等 | 不随主题变 | 不随主题变 |
| 遮罩/幕布 | *(无直接对应)* | 由 `bg` 派生 | `--scrim` (7)、`--hero-shade` (1) | 是 | 是 |

### 2.3 审计顺带发现的现网缺陷（强烈建议在 v1.3 单独修）

对比 `ThemeProfileStore.cs:155-176` 与 `ui/js/theme-studio.js:155-242, 443` 发现**预览态与应用态派生表脱节**：

1. **后端输出 2 个零消费死 token**：`--input-bg`（4 层 CSS 消费 **0 次**，CSS 实际用 `--input` 56 次 / `--input2` 28 次）和 `--log-bg`（消费 **0 次**，CSS 实际用 `--log`）；且这两个 key 不在前端 `ALLOWED_CSS_TOKENS` 白名单中，注入时被直接静默丢弃。
2. **后端缺失最高频颜色 token**：`ThemeProfileStore.DeriveTokens` 仅输出 19 个 token（有效 17 个），而前端实时预览 `derivePreviewTokens()` 输出 **69 个 token**。由于 `applyResponseToDom()`（`theme-studio.js:443`）直接以服务端 `res.tokens` 构造 `<style id="pg-theme-override">`，导致以下高频 token **预览时变色、点应用或冷启后弹回默认松光配色**：
   - `--hair`（209 次引用）、`--fg`（199 次引用；`visual-overlay.css` 里 `--text: var(--fg)` 是反向别名，改 `--text` 不会影响 199 处直接读 `var(--fg)` 的选择器！）、`--hair2`（100 次）、`--accent-t`（70 次）、`--input`（56 次）、`--border-ink`（55 次）、`--ink2`（53 次）、`--accent-dim`（45 次）、`--accent-hover`（44 次）、`--accent-border`（42 次）、`--ink`（37 次）、`--surface-hover`（36 次）、`--card-grad-top`（34 次）、`--card-grad-bottom`（33 次）、`--input2`（28 次）。
3. **修复建议（不涉及本轮代码改动）**：后续排一张后端/联调修复卡，使 `ThemeProfileStore.DeriveTokens` 与前端白名单/派生公式对齐，并移除 `--input-bg`/`--log-bg` 两个死键。

---

## ③ 全局圆角现状与收敛建议

### 3.1 现状统计（4 层 CSS 共 528 处 `border-radius`）

- **总声明数**：528 处
- **使用 token**：288 处（54.5%）
- **散落字面量**：**240 处（45.5%）**，覆盖 **19 种不同像素/百分比值** + 6 种多角简写！

#### 散落字面量清单（按出现次数降序）

| 字面量值 | 次数 | 分布（`figma` / `pineglow` / `redesign` / `visual-overlay`） | 收敛目标 |
|---|---:|---|---|
| `10px` | 32 | 6 / 1 / 25 / 0 | `var(--r-base)` (`10px`) |
| `8px` | 31 | 14 / 1 / 16 / 0 | `var(--r-control)` (`8px`) |
| `99px` | 29 | 0 / 0 / 5 / 24 | `var(--r-pill)` (`999px`) |
| `4px` | 26 | 11 / 0 / 14 / 1 | 归入 `var(--r-xs)` (`4px`，仅进度条/滚动条/小标签) 或 `var(--r-control)` |
| `50%` | 24 | 7 / 0 / 10 / 7 | 保留 `50%`（纯圆头像/状态点） |
| `0` | 15 | 0 / 0 / 14 / 1 | 保留 `0`（贴边/无框窗口） |
| `5px` | 12 | 2 / 0 / 5 / 5 | 消除 → `var(--r-xs)` 或 `var(--r-control)` |
| `7px` | 12 | 1 / 0 / 3 / 8 | 消除 → `var(--r-control)` (`8px`) |
| `6px` | 11 | 3 / 0 / 8 / 0 | 消除 → `var(--r-control)` (`8px`) |
| `12px` | 10 | 2 / 1 / 7 / 0 | 消除 → `var(--r-base)` (`10px`) 或 `var(--r-card)` (`14px`) |
| `3px` | 8 | 3 / 2 / 3 / 0 | 消除 → `var(--r-xs)` (`4px`) |
| `999px` | 7 | 2 / 0 / 5 / 0 | `var(--r-pill)` (`999px`) |
| `14px` | 6 | 1 / 0 / 5 / 0 | `var(--r-card)` (`14px`) |
| `2px` | 5 | 3 / 0 / 2 / 0 | 消除 → `var(--r-xs)` (`4px`) |
| `18px` | 4 | 1 / 0 / 1 / 2 | 消除 → `var(--r-card)` (`14px`) |
| `16px` | 2 | 0 / 1 / 1 / 0 | 消除 → `var(--r-card)` (`14px`) |
| `9px` | 2 | 0 / 1 / 1 / 0 | 消除 → `var(--r-base)` (`10px`) |
| `1px` | 1 | 0 / 0 / 1 / 0 | 消除 → `0` 或 `var(--r-xs)` |
| 多角简写（`3px 3px 0 0`×2、`2px 2px 0 0`×1、`5px var(--r10)...`×1、`4px var(--r8)...`×1 等） | 6 | 0 / 0 / 5 / 1 | 改用对应语义 token 组合 |

#### 现有 10 个圆角 Token 的跨层漂移问题

| Token | `figma.css` | `pineglow.css` | `redesign.css` | 4 层总引用 | 问题 |
|---|---|---|---|---:|---|
| `--r-win` | `16px` | — | `0` | 2 | 无框窗已归零 |
| `--r-card` | `12px` | `14px` | `16px` | 29 | 三层连跳 12 → 14 → 16px，视觉体感偏圆润臃肿 |
| `--r-btn` | `6px` | `8px` | `12px` | 35 | 三层连跳 6 → 8 → 12px，按钮与输入框（8/10px）不同步 |
| `--r6` | — | — | `6px` | 21 | 与 `--r-btn` 语义重叠 |
| `--r8` | — | — | `8px` | 38 | 与 `8px` 字面量并行 |
| `--r10` | — | — | `10px` | 66 | 全站使用量最高（含 32 处字面 `10px` 共 **98 处**） |
| `--r12` | — | — | `12px` | 25 | 与 `--r-btn` 重复 |
| `--r14` | — | — | `14px` | 24 | 与 `--r-card` 重叠 |
| `--r16` | — | — | `16px` | 33 | 与 `--r-card` 完全等价 |
| `--r99` | — | — | `99px` | 20 | 与 `99px`/`999px` 字面量并行 |

### 3.2 收敛建议：**定单一全局基底值 `10px`**（`--radius: 10px`）

以全站最高频的 `10px`（`var(--r10)` 60 + 字面 `10px` 32 = 92 处）作为松光桌面端唯一基准圆角，收敛为 **4 个语义档 + 2 个几何常量**（兼容期旧 token 别名指向新档，零破坏）：

| 新语义档 | 推荐值 | 公式/关系 | 适用对象 |
|---|---|---|---|
| `--r-xs` | `4px` | 固定微圆角 | 进度条轨、滚动条滑块、代码/kbd 微徽章 |
| `--r-control` | `8px` | `calc(var(--radius) - 2px)` | 按钮（`.btn`）、输入框、下拉框、分段开关内部项、侧栏列表项 |
| **`--radius`（基底）** | **`10px`** | **全局单一基准** | 普通面板、子卡片、提示条、右键菜单、筛选栏容器 |
| `--r-card` | `14px` | `calc(var(--radius) + 4px)` | 主内容大卡片、Hero 封面、模态弹窗/抽屉外框 |
| `--r-pill` | `999px` | 胶囊常量 | Chip、状态徽章、下载进度胶囊、Toggle 滑块 |
| `50%` / `0` | 几何常量 | 仅纯圆头像/状态点用 `50%`；窗体贴边用 `0` | — |

**收益**：把 19 种字面量 + 10 个漂移 token 收口成可感知的 3 级嵌套圆角体系（外框 `14px` → 内嵌面板 `10px` → 控件 `8px`，满足桌面端嵌套圆角光学齐平规律 `R_outer ≈ R_inner + padding`），彻底消灭 `1/2/3/5/6/7/9/12/16/18px` 碎档。

---

## ④ Lucide 本地化子集方案（SVG 清单、替换表、打包与离线兜底）

### 4.1 现状盘点（共 27 处 `<svg>` + 2 处 Unicode 符号图标）

当前存在三大问题：
1. **3 套互不共享的 `uiIcon` 副本**：`launcher.js:434-437`（11 个图标）、`downloads.js:25-28`（1 个拷贝）、`skins.js:47-50`（1 个拷贝）；
2. **规格不统一**：`viewBox` 混用 `12×12` / `16×16` / `24×24`，`stroke-width` 混用默认 / `1.5` / `2`，部分缺 `aria-hidden="true"`；
3. **文本字符冒充图标**：`ui/index.html:44` 搜索框用 `⌕`、`ui/index.html:106` 菜单折叠按钮用 `☰`（不同 Windows 字体下基线和粗细漂移）。

### 4.2 全量 SVG & 符号 → Lucide 替换映射表

#### A. UI 图标（全部收敛至 Lucide 单一套系，共 24 个独立 Lucide 图标）

| 现有位置 | 现有用途 | 现有实现规格 | Lucide 替换名 | 备注 |
|---|---|---|---|---|
| `ui/index.html:26` | 标题栏最小化 | `12×12` 横线 | `minus` | 统一 `16px` 渲染、`stroke-width="1.75"` |
| `ui/index.html:27` | 标题栏最大化 | `12×12` 方框 | `square` | 最大化态可配 `copy` |
| `ui/index.html:28` | 标题栏关闭 | `12×12` 叉号 | `x` | 与 `uiIcon('close')` 合并 |
| `ui/index.html:41` | 侧栏「快速操作」搜索 | `24×24` 放大镜 | `search` | 与 `uiIcon('search')`、`index.html:44` 合并 |
| `ui/index.html:44` | 侧栏实例搜索 | Unicode `⌕` | `search` | 去除 Unicode 字符图标 |
| `ui/index.html:58` | 导航：实例工作台 | `24×24` 四宫格 | `layout-grid` | 已是 Lucide 同源几何，收口进共享表 |
| `ui/index.html:63` | 导航：发现 Mod | `24×24` 指南针 | `compass` | 同上 |
| `ui/index.html:67` | 导航：游戏时长 | `24×24` 时钟 | `clock` | 同上 |
| `ui/index.html:71` | 导航：皮肤 3D | `24×24` 钻石 | `gem`（或 `shirt`） | 保持现有钻石辨识度用 `gem` |
| `ui/index.html:75` | 导航：新闻 | `24×24` 报纸 | `newspaper` | 同上 |
| `ui/index.html:79` | 导航：下载队列 | `24×24` 下载箭头 | `download` | 与 `uiIcon('download')`/`downloads.js`/`content.js` 合并 |
| `ui/index.html:84` | 导航：全局设置 | `24×24` 齿轮 | `settings` | 同上 |
| `ui/index.html:106` | 顶栏折叠侧边栏 | Unicode `☰` | `panel-left`（或 `menu`） | 去除 Unicode 字符图标 |
| `ui/js/launcher.js:435` (`play`) | 启动/播放 | `uiIcon('play')` | `play` | — |
| `ui/js/launcher.js:435` (`cube`) | 实例/模组立方体 | `uiIcon('cube')` | `box` | — |
| `ui/js/launcher.js:435` (`layers`) | 加载器/层级 | `uiIcon('layers')` | `layers` | — |
| `ui/js/launcher.js:435` (`world`) | 存档/世界 | `uiIcon('world')` | `globe` | — |
| `ui/js/launcher.js:435` (`server`) | 服务器 | `uiIcon('server')` | `server` | — |
| `ui/js/launcher.js:435` (`folder`) + `L530` | 打开目录 | `uiIcon('folder')` + 内联拷贝 | `folder` | 合并重复内联 SVG |
| `ui/js/launcher.js:435` (`download`) + `downloads.js:27` + `content.js:106` | 下载/下载量 | 3 处重复定义 | `download` | 三合一 |
| `ui/js/launcher.js:435` (`search`) | 搜索框 | `uiIcon('search')` | `search` | 合并 |
| `ui/js/launcher.js:435` (`trash`) | 删除 | `uiIcon('trash')` | `trash-2` | — |
| `ui/js/launcher.js:435` (`close`) | 关闭 | `uiIcon('close')` | `x` | 与标题栏关闭合并 |
| `ui/js/launcher.js:435` (`user`) + `skins.js:49` + `skin-visuals.js:71` | 账户/离线占位头像 | 3 处重复定义 | `user` | 三合一（`skin-visuals.js:71` 缺省头像占位可复用同一 path） |
| `ui/js/launcher.js:507, 2800` | 更多操作（三点） | 2 处重复内联 SVG | `ellipsis` | 合并 |
| `ui/js/launcher.js:534, 2817` | 新建/添加（加号） | 2 处重复内联 SVG（另 `index.html:54` 用 `+`） | `plus` | 合并 |
| `ui/js/playtime.js:114` | 时长树展开箭头 | `16×16` 右箭头 | `chevron-right` | 统一 `24×24` viewBox |
| `ui/js/playtime.js:124` | 时长树根节点 | `24×24` 树形拓扑 | `git-fork`（或 `network`） | 语义最贴合层级聚合 |
| `ui/js/skins.js:99` | 上传本地皮肤 | `24×24` 上传箭头 | `upload` | — |
| `ui/js/skins.js:110` | 浏览皮肤库/窗格 | `24×24` 窗口框 | `app-window`（或 `images`） | — |

#### B. 领域插画与装饰素材（**不纳入 Lucide 替换**）

| 位置 | 内容 | 不替换理由 |
|---|---|---|
| `ui/js/skin-visuals.js:24` | `80×120` 像素风 Steve 身体/头像 SVG | Minecraft 角色像素预览器（业务渲染，非 UI 图标） |
| `ui/js/settings.js:200` | `64×32` mock 披风 SVG data URI | T-27 披风预览离线占位图（业务插画） |
| `ui/assets/pine-forest.svg` / `pine-forest-night.svg` | 侧栏/主题森林装饰底纹（共 4.1 KB） | 品牌插画资源 |

### 4.3 子集打包方式与离线/CDN 兜底方案

- **打包方式（零构建链、单文件权威源）**：
  - 新增 `ui/js/icons.js`（加载顺序放在 `i18n.js` 之后、所有视图模块之前，登记进 `ui/tests/helpers/ui-script-order.cjs`），内含一个冻结对象 `SG.icons.PATHS`（仅放上述 ~25–30 个 Lucide 图标的 `<path>/<circle>/<rect>/<polyline>` 字符串，附带 Lucide 版本号与 ISC 许可证头）以及统一渲染函数 `SG.icons.svg(name, { size, className, strokeWidth })`。
  - 所有 JS 模块（`launcher.js`、`downloads.js`、`skins.js`、`content.js`、`playtime.js`、`settings.js`、`theme-studio.js`、`log-viewer.js`）删除各自拷贝的 `uiIcon` / `UI_ICON_PATHS`，全部改为调用 `SG.icons.svg(name)`。
  - `ui/index.html` 中 11 处静态图标保持首屏零闪烁，可通过统一脚本校验其 SVG path 与 `SG.icons.PATHS` 一致，或在启动初始化用 `data-icon="..."` 轻量化水合。
  - **体积**：30 个 Lucide 图标路径总计约 **4–6 KB**（未压缩），相比引入整包 `lucide`（~550 KB）节省 **99%**，自动经 `Pineglow.Launcher.csproj` 的 `<EmbeddedResource Include="..\..\ui\**\*" />` 打包进单文件 EXE，自动纳入 `scripts/check-ui-resource-closure.cjs`。
- **CDN 不可达兜底**：**完全不使用任何 CDN（jsdelivr/unpkg 等）**。本地静态子集就是唯一来源，无外网请求、无启动白块、无 CSP 风险、不触碰 `OutboundEndpointPolicyTests` 外联白名单。
- **单一图标体系硬规则**：
  - **严禁混用第二套图标库**（不混 Heroicons / Phosphor / Remix / FontAwesome，也不允许在按钮里用 `⌕`、`☰`、`⚙`、Emoji 冒充功能图标）；
  - 统一规范：`viewBox="0 0 24 24"`、`fill="none"`、`stroke="currentColor"`、`stroke-width="1.85"`（16px 小尺寸下比 2px 更锐利且不糊）、`stroke-linecap="round"`、`stroke-linejoin="round"`、`aria-hidden="true"`；
  - 建议在 `ui/tests/` 增加一条纯静态守卫测试：检查 `ui/js/` 中除领域插画白名单（`skin-visuals.js`、`settings.js`）外不得出现裸 `<svg` 字符串，防止图标拷贝回潮。

---

## ⑤ 字体双 Token 与字重/字号梯度审计

### 5.1 `--font-head` (Outfit) / `--font-body` (Geist) 的真实生效现状

经逐行追踪 4 层 CSS 与全仓库资源目录，得到**反直觉的实测事实**：
1. **仓库内零字体文件、零 `@font-face`、零外链 Google Fonts**（`ui/` 下没有任何 `.woff2`/`.ttf`/`.otf`）。
2. **`Outfit` 与 `Geist` 实际上早已是死声明**：
   - `figma.css` 定义了 `--font-head: "Outfit", ...` 与 `--font-body: "Geist", ...`；
   - 第 2 层 `pineglow.css` **立即把两者全部覆盖**为 `"Segoe UI Variable Display"` 与 `"Segoe UI Variable Text"`；
   - 第 3 层 `redesign.css` 再次把 `--font-body` 覆盖为 `"Plus Jakarta Sans", "Noto Sans SC", "Segoe UI Variable Text", ...`，新增 `--font-display`（`"Fraunces", "Noto Serif SC", ...`）和 `--font-data`（`"JetBrains Mono", "Cascadia Code", "Cascadia Mono", ...`），同时造出 4 套别名（`--font-d`/`--font-b`/`--font-m`/`--mono`）。
   - 在绝大多数未手工安装 Outfit/Geist/Plus Jakarta Sans/Fraunces 的 Windows 用户电脑上，最终落地的字体就是 **Windows 系统字体**（`Segoe UI Variable` + `Microsoft YaHei UI` + `Cascadia Mono/Consolas`）。

### 5.2 是否沿用字体双 Token 的结论

- **双 Token 语义结构（`--font-head` + `--font-body` + 等宽 `--font-mono`）**：**沿用**，但删除冗余别名（`--font-d` / `--font-b` / `--font-m` / `--font-data` 收口为 3 个清晰 token）。
- **是否引入 Outfit / Geist 字体包**：**不引入（默认）**。
  - 原因：① 仅拉丁字母子集 `.woff2` 也会增加 ~150–300 KB，且中文用户界面 80% 以上是汉字，拉丁字体与 `Microsoft YaHei UI` 混排容易出现基线与字重割裂；② 若连带内嵌中文字体（Noto Sans SC / 思源黑体），单文件 EXE 将暴增 **5–15 MB**；③ 本项目**唯一交付平台是 win-x64**（Windows 10/11），`Segoe UI Variable Display`（标题）+ `Segoe UI Variable Text`（正文）+ `Microsoft YaHei UI`（中文回退）+ `Cascadia Mono / Consolas`（版本号/日志/内存数据）在 WebView2 ClearType 下清晰度高、零体积、100% 离线。
  - 若 Lead 明确希望数字/英文品牌标题用 `Outfit` 或 `Geist` 提升识别度，可作为**可选低成本折中**：仅内嵌 2 档字重（600/700）的拉丁+数字 `woff2` 子集（约 25–40 KB），且**必须删除 `pineglow.css`/`redesign.css` 对 `--font-head` 的覆盖**否则仍不生效。

### 5.3 字号（37 档）与字重（9 档）梯度问题清单

#### 问题 1：37 种分散字号，含 7 个半像素值与 8 套近似 `clamp()`

- **高频主档**：`12px` (112)、`11px` (110)、`13px` (82)、`12.5px` (58)、`14px` (45)、`10px` (41)、`15px` (28)、`11.5px` (28)、`10.5px` (26)、`16px` (16)、`13.5px` (13)。
- **半像素噪声（共 135 处！）**：`9.5px` (6)、`10.5px` (26)、`11.5px` (28)、`12.5px` (58)、`13.5px` (13)、`14.5px` (4)、`16.5px` (1)——在 100% DPI 普通 1080p 显示器上会触发亚像素抖动与行高不齐。
- **过小不可读字号**：`8px` (1)、`9px` (4)、`9.5px` (6)、`10px` (41)——中文汉字在 10px 以下糊成色块，应将正文/标签下限抬至 `11px`（极次要元数据）或 `12px`（常规标签）。
- **大标题碎片化**：`17/18/20/21/22/23/24/26/28/30/32/40/44px` 外加 **8 套互不相同的 `clamp()`**（如 `clamp(24px,2.2vw,28px)`、`clamp(26px,2.2vw,32px)`、`clamp(28px,2.2vw,34px)`、`clamp(28px,2.5vw,38px)`、`clamp(30px,2.1vw,36px)`、`clamp(30px,2.2vw,38px)` 等）。

#### 问题 2：9 档字重在中文回退下失效

实测字重分布：`600` (143)、`700` (61)、`500` (34)、`650` (28)、`800` (23)、`400` (20)、`900` (8)、`550` (5)、`750` (3)。
- `Microsoft YaHei UI` 在 Windows 上仅有 Regular (`400`) 与 Bold (`700`) 两个原生字重；`500`/`550`/`600`/`650` 在中文里实际会被 DirectWrite 折叠成同一级（或伪粗体），`750`/`800`/`900` 同样无法拉出层级，反而导致全站超过 70% 的元素堆在 `600+`（缺乏「轻/重」视觉对比）。

#### 收敛建议（7 档字号 + 3 档字重）

| 角色 | 推荐字号 Token | 字号 | 推荐字重 | 说明 |
|---|---|---|---|---|
| 微标签/时间戳/快捷键 | `--fs-xs` | `11px` | `400` / `600` | 禁止再出现 `8/9/9.5/10/10.5px` |
| 辅助信息/次要按钮/徽章 | `--fs-sm` | `12px` | `400` / `600` | 合并 `11.5/12/12.5px` |
| 标准正文/表单/列表项 | `--fs-base` | `13px` | `400` / `600` | 桌面启动器黄金密度，合并 `13/13.5px` |
| 卡片标题/分区副标 | `--fs-md` | `14px` | `600` | 合并 `14/14.5/15px` |
| 模块标题/弹窗标题 | `--fs-lg` | `16px` | `600` / `700` | 合并 `16/16.5/17/18px` |
| 页面主标题（`h1`） | `--fs-xl` | `20px` | `700` | 合并 `20/21/22/23/24px` |
| Hero 展示标题/大数字 | `--fs-display` | `28px` | `700` | 统一替代 8 套 `clamp()` 与 `26–44px` |

字重严格收口为 **`400`（正文） / `600`（强调/按钮/小标题） / `700`（主标题/关键指标）** 三档，消灭 `550`/`650`/`750`/`800`/`900`。

---

## ⑥ 动效预算（一页一处、纯 CSS、可关）落点建议

### 6.1 现状盘点

| 层级 | `@keyframes` 名称 | `animation:` 数 | `transition:` 数 | `backdrop-filter:` 数 | `prefers-reduced-motion` 块 |
|---|---|---:|---:|---:|---:|
| `figma.css` | `news-shimmer` | 1 | 30 | 1 | 1 |
| `pineglow.css` | — | 0 | 1 | 1 | 1 |
| `redesign.css` | `dl-progress-flow`, `pillIn` | 2 | 32 | 8 | 3 |
| `visual-overlay.css` | `pgViewIn`, `pgMenuPop` | 2 | 14 | **18** | 1 |
| **合计** | **5 个** | **5** | **77** | **28** | **6** |

**性能告警（WebView2 实测热点）**：`visual-overlay.css` 叠加了 **18 处 `backdrop-filter`**（毛玻璃模糊），配合主题工作室自定义背景图（`data-pg-theme-bg="true"`）在滚动列表或低配核显机器上极易引发合成层重绘与掉帧。**动效预算不仅是加什么，更是要砍掉过度的实时高斯模糊**（全屏最多保留 1–2 处静态容器如顶栏/弹窗遮罩，列表项与胶囊改为半透明纯色+微高光边框）。

### 6.2 预算原则与分页面落点（严格「一页一处、纯 CSS、可关」）

**三条铁律**：
1. **一页至多一处主视觉动效**，且仅允许使用 GPU 合成属性（`transform`、`opacity`），禁止动画 `width`/`height`/`top`/`left`/`box-shadow`/`backdrop-filter`；
2. **高频数据视图零持续动画**：日志查看器（tail 刷新）、Mod/内容长列表、下载任务行、实例列表禁止循环动画（骨架屏 shimmer 仅在 loading 态出现，数据到位立即卸载）；
3. **双通道可关**：① 自动遵循系统 `@media (prefers-reduced-motion: reduce)`；② 建议在设置页预留一个可选「减少界面动效」开关（给 `<html data-reduced-motion="true">`），与媒体查询共用同一套归零 CSS 规则。

#### 各页面唯一动效落点表

| 页面 / 区域 | 唯一主视觉动效（纯 CSS） | 触发时机 & 时长 | 明确禁止的动效 |
|---|---|---|---|
| **主壳层（切页过渡）** | 视图淡入微抬 `pgViewIn`（`opacity 0→1` + `translateY(4px→0)`） | 切换主视图，`140ms ease-out` | 禁止整页左右滑动长动画 |
| **实例工作台 / 首页** | 主启动按钮微光/按压反馈（`transform: translateY(-1px)` + 焦点环过渡） | Hover / Active，`150ms` | 禁止 Hero 背景持续漂浮动画或呼吸阴影 |
| **发现 Mod / 内容页** | 仅首屏加载骨架屏 shimmer（`news-shimmer`），加载完即消失 | Loading 态 | 禁止卡片入场逐个 stagger 延迟 |
| **下载队列** | 仅「进行中」主进度条平滑流光（`dl-progress-flow`） | 活跃下载任务存在时 | 禁止已完成/等待行闪烁、禁止每行独立毛玻璃 |
| **游戏时长** | 柱状图/树展开状态平滑过渡（`opacity` / 箭头 `rotate(90deg)`） | 点击展开/切换范围，`150ms` | 禁止图表反复从 0 弹跳重播 |
| **皮肤 3D** | 已有 Three.js 3D 旋转即为页面唯一视觉焦点 | 已有暂停按钮 | 周围面板 **0 额外 CSS 动画** |
| **设置页 / 抽屉（含主题工作室、日志查看器）** | 弹窗/抽屉轻入场 `pgMenuPop`（`opacity` + `scale(0.985→1)`） | 打开抽屉，`150ms` | 禁止色板/日志行过渡动画 |

---

## ⑦ 框架迁移成本评估（保留纯 HTML vs 迁 Vue vs 迁 Avalonia 原生控件）

> **说明**：本节基于仓库真实代码量与构建架构做客观工程评估，**给出推荐方案但不替 Lead 拍板**。

### 7.1 当前代码与部署资产实测盘点

| 维度 | 实测数据（`main@a2ed255`） |
|---|---|
| 前端 JS 总规模 | **19 个文件、15,399 行（787.6 KB）** |
| 其中 `launcher.js` 命令式核心 | **4,991 行（271.6 KB）**：73 处 `.innerHTML =`、342 处 DOM 查询、208 处事件绑定 |
| 其余 18 个已拆分模块 | 10,408 行：41 处 `.innerHTML =`、284 处 DOM 查询、148 处事件绑定（均采用 `SG.<mod>.__wire` 依赖注入模式） |
| CSS 总规模 | 4 层 **10,627 行（345.2 KB）**，133 token 门禁 |
| 前端自动化测试 | **40 个 `.test.cjs` 文件、16,077 行**（615 例通过）；其中 **29 份用 `vm.runInContext`**，**33 份耦合 `launcher.js`/`SG.__test__`** |
| Avalonia 原生壳规模 | 仅 **6 个文件、832 行**（`WebShellWindow.axaml` 仅 **18 行**），本质纯 WebView2 宿主 |
| 嵌入单文件生产 `ui/` 体积 | 33 文件、**3,515.3 KB（3.43 MB）**，大头是美术图（`hero-mascot.png` 1.41 MB、`mascot-sticker.png` 317 KB）与 `three.min.js`（670 KB）；JS+CSS 合计仅 1.13 MB |
| 当前交付物 | `win-x64` 单文件自包含 EXE（约 53.6 MB，主体为 .NET 10 + Avalonia/SkiaSharp 运行时）；CI **无需 `npm build` 打包步骤** |

### 7.2 三方案对比矩阵

| 评估维度 | 方案 A：保留纯 HTML/JS + 渐进拆模块 | 方案 B：迁 Vue 3（Vite 构建 → `ui/dist/`） | 方案 C：迁 Avalonia 原生控件（AXAML + MVVM） |
|---|---|---|---|
| **重写面** | **0% 强制重写**；按需把 `launcher.js`（4,991 行）里大视图（首页/实例/存档/服务器）延续既有 `SG.*.__wire` 模式拆出 | **高（~85–95% 前端重写）**：15,399 行命令式 JS 需改响应式组件；**40 份 / 16,077 行** `vm.runInContext` 测试几乎全部需迁移到 Vitest/Vue Test Utils | **极高（100% UI + 前端测试推倒重来）**：10,627 行 CSS + 15,399 行 JS + 16,077 行测试全部作废；**3D 皮肤预览（Three.js）需用 OpenGL/Skia 重写**；主题工作室需从零重做 AXAML 动态资源系统 |
| **预估工期（单兵/小队）** | **0 天门槛**，v1.3 UI 基底清理（T-68～T-72）可直接并行推进 | 仅迁移+回归对齐约 **2–4 周**（期间冻结或双写新功能） | 完整功能对齐+视觉追平约 **6–10 周+**，且高概率引入大量回归缺陷 |
| **单文件部署 & CI 影响** | **零变化**；不引入 Node 构建产物，`.csproj` 通配嵌入、4 道门禁（`gates.cjs`）零改动 | 体积仅增 **~70–100 KB**（相对 53.6 MB EXE 可忽略）；**但 CI 必须新增 Vite 构建步骤**，需改造 `check-ui-resource-closure.cjs`、`ui-script-order`、`UiBundleTests` 与本地开发热重载链 | 可去掉 WebView2 依赖（**内存立减 ~80–120 MB**，减少冷启初始化与本地 HTTP 环回层）；EXE 体积变化不大或略减 ~2–3 MB；但 **macOS 测试宿主限制反而更重**（Avalonia WinExe 在 macOS testhost 下无法加载） |
| **状态一致性 & 维护性** | 中等：命令式 `innerHTML` 易出现异步竞态（如 T-63 F1/F2），需靠模块拆分 + 单向数据流约定纪律兜底 | **高**：响应式模板天然消除 `innerHTML` 全量重绘、事件漏解绑、表单状态不同步类 bug | 高（强类型 C# ViewModel + 绑定），C# 后端与 UI 零序列化边界 |
| **视觉与交互效果上限** | **最高（Web 生态全上限）**：CSS Grid/渐变/阴影/SVG 滤镜/Three.js 3D/自定义主题实时预览均原生丝滑，设计稿 1:1 还原快 | **最高（与方案 A 同属 WebView2）**，且复杂动效/虚拟列表/组件复用能力更强 | **中偏高但打磨成本高 3–5 倍**：细腻渐变、透明叠加、自定义富文本/日志高亮、3D 皮肤渲染在 AXAML 中开发调试效率远低于 Web DevTools |
| **对现有资产保护** | **100% 保护**刚合入的 v1.2 成果（T-29 日志查看器、T-61 主题工作室、615 条前端测试） | 需重写 T-29/T-61 前端与全部测试 | 丢弃全部前端资产，同时需改造 `LocalApiService` 定位 |

### 7.3 推荐与决策触发条件（供 Lead 拍板）

- **v1.3 推荐：选择方案 A（保留纯 HTML/JS + 基底收敛 + 渐进拆解 `launcher.js`）**。
  - **核心理由**：当前 v1.3 阶段的核心痛点不是「HTML 做不出好界面」，而是 **4 层历史 CSS 叠层、240 处散落圆角、37 档字号、3 套重复图标、18 处过度毛玻璃**。这些问题在纯 HTML/CSS 下做 1–2 周专项收敛即可立刻见效，且零破坏 615 条测试与刚落地的主题工作室/日志查看器。
  - **顺带治本**：把 `launcher.js`（4,991 行）按 `settings.js` / `log-viewer.js` / `theme-studio.js` 已验证的 `SG.<mod>.__wire` 模式继续拆出 2–3 个大视图，可大幅降低命令式维护压力。
- **何时再重评方案 B（Vue 3）**：如果 v2.0 规划引入高复杂度交互页（例如可视化整合包编排器、多实例并排对比、复杂 Mod 依赖图编辑器），命令式 DOM 拼接成为主要缺陷源时，再以单路由/新版本立项迁移 Vue 3（甚至可用 Petite-Vue/Preact 做低摩擦演进）。
- **何时才考虑方案 C（Avalonia 原生）**：仅当**「WebView2 内存占用（~100 MB）或 Win7/极简精简版 Windows 缺 WebView2 运行时」**上升为硬性产品否决项时才立项，且应按大版本重构（v2.0+）排期，不与当前视觉质量迭代混做。

---

## 附录：建议的 v1.3 落地顺序（供 T-68～T-72 参考，待 Lead 拍板）

1. **先拍板 §7（是否留纯 HTML）与 §5（是否维持系统字体零包体积）**；
2. **T-68 基底规范落地**：收敛单一圆角 `--radius: 10px` 梯队、7 档字号 + 3 档字重、统一 `ui/js/icons.js`（~25–30 个 Lucide 本地子集）并清理 3 份重复 `uiIcon` 与 2 处 Unicode 字符图标；
3. **补修主题工作室派生漂移（顺带高收益）**：对齐 `ThemeProfileStore.DeriveTokens` 与前端预览 69 个白名单 token（解决 `--fg`/`--hair`/`--hair2`/`--input` 等应用后回弹问题，清理 `--input-bg`/`--log-bg` 死键）；
4. **动效与渲染减负**：落实「一页一处、纯 CSS、可关」预算，把 `visual-overlay.css` 的 18 处 `backdrop-filter` 压减至 ≤ 3 处；
5. **渐进瘦身 `launcher.js`（可选）**：把首页/实例/存档/服务器从 4,991 行中拆出，降低后续维护与回归风险。
