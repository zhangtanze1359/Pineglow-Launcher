# 松光启动器 v2 质感强化设计规范（07-texture-refinement）

> 适用范围：`ui/v2/v2-tokens.css`、`ui/v2/v2-shell.css`、`ui/v2/v2-components.css`、`ui/v2/v2-views.css`、`ui/v2.html`、`ui/v2/v2-shell.js` 及 Phase 1 / Phase 2 新增视图与页签。
> 审计基线：`D:/Projects/_worktrees/pg-v2-phase0`（分支 `feat/v2-phase0-shell @ 12e5926`），对照已验收截图：
> - `docs/evidence/v2-phase0/01-dark-winblue.png`（深色 + Windows 蓝 `#0078D4`）
> - `docs/evidence/v2-phase0/02-light-winblue.png`（浅色 + Windows 蓝 `#0078D4`）
> - `docs/evidence/v2-phase0/03-dark-purple-running.png`（深色 + 石墨紫 `#6E56CF` + 运行中状态坞与 Toast）
>
> 约束声明：本规范全部条目均为可测量数值、明确 CSS Token/类名或可执行断言规则，供 `impl` / `views` 直接按表实施、`qa` / `review` 逐项机审，不依赖主观形容词。

---

## 一、光源与层深（唯一光源 + 三档阴影）

### 1.1 唯一光源定义

- **光源方位**：顶部偏左（方位角 `340°`，俯角 `65°`）。
- **几何映射规则**：
  - 向上抬起表面的**顶边受光**统一为 `inset 0 1px 0 <highlight>`（仅用于画布静止档，垂直偏移严格为 `+1px`）。
  - 向外投射的**落影方向**统一偏右下：水平偏移 `x ∈ {1px, 2px}`，垂直偏移 `y > 0`（禁止 `x < 0` 或 `y < 0` 的反向投影）。
  - 向下凹陷的**槽口内影**统一落在顶左边：`inset 1px 1px 2px <shadow>`（模拟顶部偏左来光在槽口内壁形成的微弱压暗）。

### 1.2 三档阴影数值表与白名单

| 档位 | Token 名称 | 深色模式（`:root`）具体值 | 浅色模式（`:root[data-theme="light"]`）具体值 | 层数 | 允许使用选择器白名单 |
| --- | --- | --- | --- | --- | --- |
| **1. 画布静止档** | `--v2-shadow-canvas` | `1px 2px 6px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.05)` | `1px 2px 6px rgba(15, 23, 42, 0.07), inset 0 1px 0 rgba(255, 255, 255, 0.80)` | 2 | `.v2-canvas`（仅 1 个） |
| **2. 内嵌凹槽档** | `--v2-shadow-inset` | `inset 1px 1px 2px rgba(0, 0, 0, 0.36)` | `inset 1px 1px 2px rgba(15, 23, 42, 0.07)` | 1 | `.v2-cmd-trigger`、`.v2-side-filter`、`.v2-search`、`.v2-seg`、`.v2-log-box`（以及 Phase 1/2 通用输入槽 `.v2-input`、`.v2-textarea`） |
| **3. 浮层档** | `--v2-shadow-popover` | `2px 12px 32px rgba(0, 0, 0, 0.56), 0 0 0 1px var(--v2-border-strong)` | `2px 12px 32px rgba(15, 23, 42, 0.14), 0 0 0 1px var(--v2-border-strong)` | 2 | `.v2-menu`、`.v2-palette`、`.v2-dock-popover`、`.v2-toast`（仅 4 个） |

**白名单汇总口径**：
- **外投射阴影（非 `inset` 投影：`--v2-shadow-canvas` + `--v2-shadow-popover`）严格限定 5 个选择器**：`.v2-canvas`、`.v2-menu`、`.v2-palette`、`.v2-dock-popover`、`.v2-toast`。
- **内嵌凹槽阴影（纯 `inset`：`--v2-shadow-inset`）**仅用于输入/槽口控件，用于把「凹陷输入位」与「平齐/微抬按钮」在视觉深度上分离（直接解决 `02-light-winblue.png` 中 `.v2-search` / `.v2-seg` 与 `.v2-btn-secondary` 表面深度无差别的问题）。

### 1.3 禁止清单

1. **禁止外发光 / 光晕**：禁止任何 `0 0 <blur> <accent/ok/warn/danger>` 发光投影（含 hover / focus / running 状态）。
2. **禁止彩色阴影**：投影色只允许中性纯黑 `rgba(0, 0, 0, *)`、深石板中性灰 `rgba(15, 23, 42, *)`、顶边受光白 `rgba(255, 255, 255, *)` 及锁边变量 `var(--v2-border-strong)`。
3. **禁止超过 2 层叠加**：每条 `box-shadow` 逗号分隔层数必须 `≤ 2`。
4. **禁止 `:root` 外手写字面 `box-shadow`**：业务样式表必须引用 `var(--v2-shadow-*)`；现有 `.v2-accent-swatch`（`v2-shell.css:648`）手写的 `box-shadow: inset 0 0 0 1px var(--v2-border-strong)` 必须删除，改为 `border: 1px solid var(--v2-border-strong)`。
5. **禁止给普通控件加外投影**：按钮、列表行、侧栏项、页签、芯片、表单行、状态坞小条均不得添加外投射阴影。
6. **禁止毛玻璃与渐变替代层深**：`ui/v2/*.css` 中 `backdrop-filter` 与 `linear-gradient` / `radial-gradient` / `conic-gradient` 出现次数保持为 `0`。

---

## 二、发丝边框矩阵与去双重描边规则

### 2.1 深色 / 浅色边框 Alpha 矩阵

全部边框宽度固定为 `1px`（仅选中竖条伪元素 `::before` 宽 `2.5px`、页签选中底条 `::after` 高 `2px`、键盘焦点环 `outline` 宽 `2px`）。

| Token 名称 | 深色模式（基色 `255, 255, 255`） | 浅色模式（基色 `15, 23, 42`） | 适用范围 |
| --- | --- | --- | --- |
| `--v2-border-subtle` | `rgba(255, 255, 255, 0.055)` | `rgba(15, 23, 42, 0.06)` | 区域内弱分割：顶栏底线、工具栏底线、表格行底线、KV 行底线、侧栏分节线、底部操作条顶线 |
| `--v2-border` | `rgba(255, 255, 255, 0.095)` | `rgba(15, 23, 42, 0.105)` | 独立容器与静止控件轮廓：`.v2-canvas`、`.v2-inspector` 左侧边、`.v2-tabs` 底线、`.v2-btn-secondary`、`.v2-search` / `.v2-side-filter` / `.v2-cmd-trigger` / `.v2-seg` / `.v2-switch` |
| `--v2-border-strong` | `rgba(255, 255, 255, 0.17)` | `rgba(15, 23, 42, 0.18)` | 浮层 1px 锁边（经 `--v2-shadow-popover` 注入）、控件 `:hover` 强化边框、`.v2-accent-swatch` 外框、滚动条滑块 |
| `--v2-border-on-accent`（新增） | `rgba(255, 255, 255, 0.22)` | `rgba(255, 255, 255, 0.26)` | 专用于高饱和实心主按钮内部分隔线（`.v2-split-cta .v2-split-caret` 的 `border-left`） |
| `--v2-sidebar-active-bg`（新增） | `#1E2229`（同 `--v2-surface-2`） | `#FFFFFF`（同 `--v2-canvas`） | 侧栏选中实例项背景（解决浅色模式下 `#EFF1F4` 与 `#ECEEF1` 几乎同色问题） |
| `--v2-sidebar-active-border`（新增） | `transparent` | `rgba(15, 23, 42, 0.06)` | 侧栏选中实例项边框（深色 ΔL*=9.80% 去边框，浅色 ΔL*=5.97% 仅留 subtle 边） |
| `--v2-chip-border`（新增） | `transparent` | `rgba(15, 23, 42, 0.06)` | 中性静态 `.v2-chip` 边框（深色 ΔL*=6.87% 去边框，浅色 ΔL*=4.93% 保留 subtle 边） |

### 2.2 「相邻表面亮度差 ≥ 6.0% 去边框」判定规则

采用 **CIE L\*（感知明度，0–100% 标度）** 衡量两相邻表面的明度差 `ΔL* = |L*(A) - L*(B)|`：

- **判定阈值：`ΔL* ≥ 6.0%` 时必须去掉边框（`border-color: transparent` 或不设 `border`）**，仅凭表面明度差建立边界，禁止「明度跃迁 + 1px 描边」双重描边。
- **当 `ΔL* < 6.0%` 时保留 1px 发丝边框**：同级内容分隔用 `--v2-border-subtle`，独立可操作控件/主容器外框用 `--v2-border`。
- **两项受控例外**：
  1. 4 个浮层（`.v2-menu` / `.v2-palette` / `.v2-dock-popover` / `.v2-toast`）通过 `--v2-shadow-popover` 的 `0 0 0 1px var(--v2-border-strong)` 提供**唯一**外缘锁边，**禁止在选择器上再声明 CSS `border`**（直接修复 `03-dark-purple-running.png` 中 `.v2-toast` 2px 双边框问题）。
  2. 语义反馈边框（`--v2-danger-border` 用于 `.v2-btn-danger-ghost`、`--v2-accent-border` 用于 `:focus-within` / `.v2-chip.is-accent` / `.v2-swatch-btn[aria-pressed="true"]`）属于语义状态编码，不受去边阈值限制，但不得与外锁边阴影叠加。

#### 相邻表面 CIE L* 实测查表（基于 `v2-tokens.css` 当前色阶）

| 相邻表面对 `(A / B)` | 深色 `L*(A) / L*(B)` | 深色 `ΔL*` | 深色边框判定 | 浅色 `L*(A) / L*(B)` | 浅色 `ΔL*` | 浅色边框判定 | 典型组件 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `frame` / `canvas` | `3.30% / 6.24%` | `2.94%` | 保留 `--v2-border` | `94.03% / 100.00%` | `5.97%` | 保留 `--v2-border` | `.v2-canvas` 外壳边界 |
| `frame` / `surface` | `3.30% / 9.16%` | `5.85%` | 保留 `--v2-border` | `94.03% / 97.56%` | `3.53%` | 保留 `--v2-border` | `.v2-cmd-trigger`、`.v2-side-filter` |
| `frame` / `surface-2` | `3.30% / 13.11%` | **`9.80%`** | **去掉边框**（≥6%） | `94.03% / 95.07%` | `1.05%` | 浅色改用 `canvas` (`#FFFFFF`, `5.97%`) + `subtle` | `.v2-inst-item.is-selected`、`.v2-nav-item.is-active` |
| `canvas` / `surface` | `6.24% / 9.16%` | `2.92%` | 保留 `subtle` / `border` | `100.00% / 97.56%` | `2.44%` | 保留 `subtle` / `border` | `.v2-inspector`、`.v2-table-head`、`.v2-btn-secondary`、`.v2-search` |
| `canvas` / `surface-2` | `6.24% / 13.11%` | **`6.87%`** | **去掉边框**（≥6%） | `100.00% / 95.07%` | `4.93%` | 保留 `subtle`（静态芯片用 `--v2-chip-border`） | `.v2-chip`、`.v2-btn-ghost:hover` |
| `surface` / `surface-3` | `9.16% / 17.40%` | **`8.25%`** | **去掉边框**（≥6%） | `97.56% / 91.55%` | **`6.00%`** | **去掉边框**（≥6%） | `.v2-seg button[aria-pressed="true"]`、`.v2-loader-pill[aria-pressed="true"]` |
| `canvas` / `elevated` | `6.24% / 10.61%` | `4.37%` | 仅用 `--v2-shadow-popover` 锁边（零 CSS `border`） | `100.00% / 100.00%` | `0.00%` | 仅用 `--v2-shadow-popover` 锁边（零 CSS `border`） | `.v2-menu`、`.v2-palette`、`.v2-dock-popover`、`.v2-toast` |

---

## 三、字阶与字重矩阵

### 3.1 5 档字号 × 3 档字重矩阵

严格锁定 5 档字号（`11 / 12 / 13 / 14 / 18px`）与 3 档字重（`400 / 500 / 600`）。**禁止出现 `10px`、`15px`、`16px`、`20px` 及 `700`、`800`、`bold`**。

| 字号（Token） | 允许字重 | `letter-spacing` | `line-height` | 允许落点（按字重细分） |
| --- | --- | --- | --- | --- |
| **`11px`**（`--v2-text-xs`） | `400`、`500`（**禁止 `600`**） | 元数据/版本号/体积：`0`；分组小标/表头/芯片：`0.02em`；全大写分组标签：`0.04em` | `1.35` | `400`：次要副文、文件名、版本号、体积、键帽 `.v2-kbd`、`.v2-account-mode`、`.v2-dock-metric-label`；`500`：表头 `.v2-table-head` / `.v2-world-head`、分组小标 `.v2-sec-label` / `.v2-insp-sec-title` / `.v2-palette-group`、字母徽章 `.v2-inst-glyph` / `.v2-avatar`、小按钮 `.v2-btn-sm`、选中筛选胶囊 |
| **`12px`**（`--v2-text-sm`） | `400`、`500`、`600`（`600` 受限） | 正文/次操作：`0`；主按钮：`0.01em` | `1.45` | `400`：辅助说明 `.v2-settings-sub`、`.v2-insp-desc`、`.v2-state-desc`、表格次列 `.v2-cell-muted`、日志 `.v2-log-box`（日志 `line-height: 1.6`）；`500`：侧栏导航 `.v2-nav-item`、侧栏实例名 `.v2-inst-name`、页签 `.v2-tab`、次按钮/幽灵按钮、菜单项、监控数值 `.v2-dock-metric-val`；**`600` 仅限**：主按钮 `.v2-btn-primary` / `.v2-btn-danger-solid`、浮层标题 `.v2-dock-pop-title-wrap strong` |
| **`13px`**（`--v2-text-base`） | `400`、`500`、`600`（`600` 受限） | 正文/命令项：`0`；标题/列表主名：`-0.01em` | `1.45` | `400`：全局 `body` 默认正文、命令面板项 `.v2-palette-item`；`500`：列表主名称 `.v2-mod-name`、存档名、设置项标题 `.v2-set-row-title`；**`600` 仅限**：品牌标题 `.v2-brand-name` |
| **`14px`**（`--v2-text-md`） | `400`、`500`、`600`（`600` 受限） | `-0.01em` | `1.35` | `400`：命令面板输入框 `.v2-palette-head input`；`500`：实例头字母徽章 `.v2-inst-emblem`；**`600` 仅限**：面板/三态/弹窗/分组主标题（`.v2-insp-title`、`.v2-state-title` / `.v2-empty-title`、Phase 1/2 区块标题） |
| **`18px`**（`--v2-text-lg`） | 仅 `600` | `-0.02em` | `1.25` | **`600` 仅限**：页面/工作区一级标题（`.v2-inst-title`、`.v2-settings-h1` 及 Phase 2 视图顶栏主标题） |

### 3.2 两条刚性排版禁令

1. **`font-weight: 600` 严格作用域**：全站 `600` **只允许**出现在「标题类」与「主操作按钮（`.v2-btn-primary` / `.v2-btn-danger-solid`）」。表头（`.v2-table-head` / `.v2-world-head`）、小节标签（`.v2-sec-label` / `.v2-insp-sec-title` / `.v2-palette-group`）、监控数值（`.v2-dock-metric-val`）、状态坞单行标题（`.v2-status-dock-title`）与字母徽章（`.v2-inst-glyph` / `.v2-avatar` / `.v2-inst-emblem`）一律为 `500`。`<strong>` 在自定义组件内必须显式覆写 `font-weight: 500`（面包屑）或 `600`（浮层标题），禁止依赖浏览器默认 `700`。
2. **`tabular-nums` 严格作用域**：`font-variant-numeric: tabular-nums` **只能**落在数字计数、版本号、时长、体积、延迟/在线人数、内存容量 6 类数值节点上（通过 `.v2-num` 施加）。
   - `v2-tokens.css` 中的 `.v2-mono` **必须移除** `font-variant-numeric: tabular-nums;`，仅保留 `font-family: var(--v2-font-mono);`。
   - 需要「等宽 + 等宽数字」的数值节点（如 `0.6.8 → 0.6.13`、`1.4 MB`、`00:00`、`4.0 GB`、`7/8`）显式写 `class="v2-mono v2-num"`；纯比例字体数字计数（如侧栏实例数 `4`、页签计数 `8`、更新按钮 `(2)`）写 `class="v2-num"`。
   - **禁止**对包含中文状态词（如 `.v2-spec-status` 的 `预检就绪` / `运行中`）、加载器名称（`Fabric` / `Vanilla`）、纯英文模式名（`Neutral Dark` / `System` / `Enter`）或文件名施加 `.v2-num` 或整容器挂 `.v2-mono`。

---

## 四、8px 基线间距刻度与行高表

### 4.1 间距刻度（8px 基线 + 4px 半档 + 受控密排微档）

| 刻度值 | 层级类型 | 允许用途 |
| --- | --- | --- |
| `2px` | 密排微档（仅限组件内） | 分段控件 `.v2-seg` 内垫、加载器筛选胶囊间距、实例列表项间距、图标与文字极密排 |
| `4px` | 4px 半档 | 顶部操作区图标按钮间距、菜单分隔线上下距、主标题与副标题垂直间距 |
| `6px` | 密排组件间距 | 窗口外框内边距 `.v2-app`、按钮图标与文字间距、头部操作按钮间距、工具条右侧按钮间距、监控指标网格间距 |
| `8px` | **1× 基线** | 图标与导航文案间距、输入框左右内边距、侧栏底部分区上边距、KV 行间距、三态元素垂直间距 |
| `12px` | **1.5× 基线** | 导航区与实例区分隔下距、表格列间距、浮层容器内边距（`.v2-dock-popover`）、KV 键值水平最小间距 |
| `16px` | **2× 基线** | 实例头左右主块最小间距、Inspector 内区块垂直间距、设置行左右最小间距 |
| `20px` | **2.5× 基线** | 工作画布标准水平页边距（`.v2-inst-header` / `.v2-toolbar` / `.v2-table-head` / `.v2-mod-row` / `.v2-world-row` / `.v2-actionbar` 均为 `20px` 左右对齐，严禁随意改成 `16px` 或 `24px` 导致竖线错位） |
| `24px` / `28px` | **3×–3.5× 基线** | 三态水平内边距（`24px`）、设置页主画布左右内边距（`28px`） |
| `48px` | **6× 基线** | 全画布三态上下留白（`.v2-state` `padding: 48px 24px`） |

### 4.2 行高与控件高度表

| 控件 / 行类型 | 选择器 | 固定高度 | 水平内边距 / 宽 | 内部字号与对齐说明 |
| --- | --- | --- | --- | --- |
| **侧栏导航行** | `.v2-nav-item` | **`29px`** | `padding: 0 8px` | `12px / 500`，左图标 `15px`，行间 `gap: 1px` |
| **侧栏实例行** | `.v2-inst-item` | **`44px`**（`min-height`） | `padding: 6px 8px` | 左 `26×26px` 徽章 + 双行（`12px/500` + `11px/400`） |
| **列表行（模组/服务器/包）** | `.v2-mod-row`（及同类列表行） | **`46px`** | `padding: 0 20px` | 双行主列（`13px/500` + `11px/400`，`gap: 2px`）+ 单行元数据列 |
| **世界行（存档行）** | `.v2-world-row` | **`48px`** | `padding: 0 20px` | 8px 整数倍；兼容右端 `26px` 紧凑操作按钮，留白 `11px` 上下对称 |
| **工作区页签** | `.v2-tabs` / `.v2-tab` | **`36px`** | 容器 `0 18px`，项 `0 10px` | `12px / 500`，选中底条高 `2px` 贴底 `bottom: 0` |
| **工具栏控件 — 26px 紧凑档** | `.v2-btn-sm`、`.v2-wc` | **`26px`** | `.v2-btn-sm`: `0 9px`；`.v2-wc`: `w: 32px` | 表格工具条次按钮（检查更新/添加 Mod）、Inspector 底栏按钮、状态坞弹层按钮、存档行内按钮、窗口三键 |
| **工具栏控件 — 28px 密排档** | `.v2-icon-btn`、`.v2-search`、`.v2-side-filter`、`.v2-seg`、`.v2-swatch-btn`、`.v2-actionbar` | **`28px`** | `.v2-icon-btn`: `w: 28px`；输入框 `0 8~9px` | 图标按钮、列表/侧栏搜索框、分段筛选器外框（内按钮 `22px` + `2px` padding + `1px` border = `28px`）、外观色卡、底部快捷键提示条 |
| **工具栏控件 — 30px 标准档** | `.v2-btn`、`.v2-cmd-trigger`、`.v2-menu-item`、`.v2-table-head`、`.v2-world-head` | **`30px`** | `.v2-btn`: `0 11px`；菜单项 `0 8px` | 顶栏次操作按钮（目录/日志）、命令面板触发条、弹层菜单项、表格吸顶表头 |
| **工具栏控件 — 32px 主 CTA 档** | `.v2-split-cta .v2-split-main`、`.v2-split-cta .v2-split-caret`、`.v2-palette-foot` | **`32px`** | 主按钮 `0 14px`；下拉键 `w: 28px` | 全屏唯一主操作拆分按钮（启动游戏 / 结束游戏）与命令面板底栏 |
| **结构锚点高度（参考）** | `.v2-winbar` / `.v2-brand-row` / `.v2-palette-head` / `.v2-palette-item` | `40px` / `36px` / `46px` / `34px` | 见各组件规则 | 保持 Phase 0 已验证比例不变 |

---

## 五、交互四态表（10 类核心控件）

### 5.1 动效与位移总约束

- **允许的 `transform` 集合（交互态）**：仅允许 `translateY(-1px)`、`scale(0.985)`、`translateY(0) scale(0.985)`、`translateY(0)`、`none`（即 `0` 位移）。
- **按压回正铁律**：凡 `:hover` 使用 `translateY(-1px)` 的控件，其 `:active` **必须**显式将垂直位移归零为 `translateY(0)`（写为 `transform: translateY(0) scale(0.985);`），禁止按压时仍停留在 `-1px`。
- **过渡时长**：统一 `var(--v2-dur-fast)`（`110ms`）+ `var(--v2-ease)`（`cubic-bezier(0.2, 0.7, 0.2, 1)`）；`@media (prefers-reduced-motion: reduce)` 下所有 `transition-duration` 降为 `0.001ms` 且 `transform` 禁用。
- **焦点环防裁切规则**：位于滚动/裁剪容器（`overflow: auto / hidden`）内的控件（`.v2-inst-item`、`.v2-mod-row`、`.v2-tab`、`.v2-palette-item`）使用内嵌焦点环 `outline: 2px solid var(--v2-focus-ring); outline-offset: -2px;`；独立控件使用 `outline: 2px solid var(--v2-focus-ring); outline-offset: 1px;`（`.v2-switch` 用 `2px`）。

### 5.2 新增交互态颜色 Token（供 `v2-tokens.css` & `v2-system-theme.js` 补充）

| Token | 深色默认值 | 浅色默认值 | 派生规则（`v2-system-theme.js`） |
| --- | --- | --- | --- |
| `--v2-accent-active` | `#278867` | `#247D5E` | 基于 `--v2-accent` 亮度下调（dark `-0.04`，light `-0.08`），经 `ensureContrastAgainst` 保证与 `--v2-accent-fg` 对比度 `≥ 4.5:1` |
| `--v2-danger-active` | `#CC4343` | `#9E2121` | 静态语义 token，用于 `.v2-btn-danger-solid:active` |
| `--v2-danger-soft-active` | `rgba(229, 83, 83, 0.22)` | `rgba(201, 50, 50, 0.16)` | 静态语义 token，用于 `.v2-btn-danger-ghost:active` |

### 5.3 10 类控件四态完整规格表

| 控件选择器 | `hover` | `active` | `focus-visible` | `disabled`（含 `[aria-disabled="true"]`） |
| --- | --- | --- | --- | --- |
| **1. `.v2-btn-primary`**（运行态 `.v2-btn-danger-solid` 同构，色槽替换为 `--v2-danger-hover` / `--v2-danger-active`） | `background: var(--v2-accent-hover);` `color: var(--v2-accent-fg);` `border-color: transparent;` **`transform: translateY(-1px);`** | `background: var(--v2-accent-active);` `color: var(--v2-accent-fg);` **`transform: translateY(0) scale(0.985);`** | `outline: 2px solid var(--v2-focus-ring);` `outline-offset: 1px;` | `opacity: 0.42;` `background: var(--v2-accent);` `transform: none;` `cursor: not-allowed;` |
| **2. `.v2-btn-secondary`** | `background: var(--v2-surface-2);` `border-color: var(--v2-border-strong);` `color: var(--v2-fg);` **`transform: translateY(-1px);`** | `background: var(--v2-surface-3);` `border-color: var(--v2-border-strong);` **`transform: translateY(0) scale(0.985);`** | `outline: 2px solid var(--v2-focus-ring);` `outline-offset: 1px;` | `opacity: 0.42;` `background: var(--v2-surface);` `border-color: var(--v2-border);` `transform: none;` `cursor: not-allowed;` |
| **3. `.v2-btn-ghost`** | `background: var(--v2-surface-2);` `color: var(--v2-fg);` `border-color: transparent;` **`transform: none;`** | `background: var(--v2-surface-3);` `color: var(--v2-fg);` **`transform: scale(0.985);`** | `outline: 2px solid var(--v2-focus-ring);` `outline-offset: 1px;` | `opacity: 0.42;` `background: transparent;` `color: var(--v2-fg-2);` `transform: none;` `cursor: not-allowed;` |
| **4. `.v2-btn-danger-ghost`** | `background: var(--v2-danger-soft);` `border-color: var(--v2-danger);` `color: var(--v2-danger);` **`transform: none;`** | `background: var(--v2-danger-soft-active);` `border-color: var(--v2-danger);` `color: var(--v2-danger);` **`transform: scale(0.985);`** | `outline: 2px solid var(--v2-danger-border);` `outline-offset: 1px;` | `opacity: 0.42;` `background: transparent;` `border-color: var(--v2-danger-border);` `transform: none;` `cursor: not-allowed;` |
| **5. `.v2-icon-btn`**（含 `.is-bordered`） | `background: var(--v2-surface-2);` `color: var(--v2-fg);`（`.is-bordered` 加 `border-color: var(--v2-border-strong);`） **`transform: none;`** | `background: var(--v2-surface-3);` `color: var(--v2-fg);` **`transform: scale(0.985);`** | `outline: 2px solid var(--v2-focus-ring);` `outline-offset: 1px;` | `opacity: 0.42;` `background: transparent;`（`.is-bordered` 保持 `var(--v2-surface)`）`transform: none;` `cursor: not-allowed;` |
| **6. `.v2-inst-item`** | `background: var(--v2-surface-2);` `border-color: transparent;` **`transform: none;`**（选中态保持 `--v2-sidebar-active-bg`） | `background: var(--v2-surface-3);` `border-color: transparent;` **`transform: none;`** | `outline: 2px solid var(--v2-focus-ring);` `outline-offset: -2px;` | `opacity: 0.42;` `background: transparent;` `transform: none;` `cursor: not-allowed;` |
| **7. `.v2-mod-row`** | `background: var(--v2-surface);`（选中行 `background: var(--v2-accent-soft-hover);`） **`transform: none;`** | `background: var(--v2-surface-2);`（选中行 `background: var(--v2-accent-soft-hover);`） **`transform: none;`** | `outline: 2px solid var(--v2-focus-ring);` `outline-offset: -2px;` | 业务禁用态 `.is-disabled`：`.v2-mod-name` `color: var(--v2-fg-3); text-decoration: line-through;`（仍可选中查详情）；交互不可用 `[aria-disabled="true"]`：`opacity: 0.42; pointer-events: none;` |
| **8. `.v2-tab`** | `background: var(--v2-surface);` `color: var(--v2-fg);` **`transform: none;`** | `background: var(--v2-surface-2);` `color: var(--v2-fg);` **`transform: none;`** | `outline: 2px solid var(--v2-focus-ring);` `outline-offset: -2px;` | `opacity: 0.42;` `background: transparent;` `color: var(--v2-fg-3);` `transform: none;` `cursor: not-allowed;` |
| **9. `.v2-switch`** | 关态：`border-color: var(--v2-border-strong);` `background: var(--v2-surface-3);`；开态：`background: var(--v2-accent-hover);` `border-color: var(--v2-accent-hover);` **`transform: none;`** | 关态：`border-color: var(--v2-border-strong);`；开态：`background: var(--v2-accent-active);` `border-color: var(--v2-accent-active);` **`transform: scale(0.985);`** | `outline: 2px solid var(--v2-focus-ring);` `outline-offset: 2px;` | `opacity: 0.42;` `transform: none;` `cursor: not-allowed;`（保持当前 `aria-checked` 轨道位置不跳变） |
| **10. `.v2-palette-item`** | `background: var(--v2-accent-soft);` `color: var(--v2-fg);` **`transform: none;`** | `background: var(--v2-accent-soft-hover);` `color: var(--v2-fg);` **`transform: none;`** | `outline: 2px solid var(--v2-focus-ring);` `outline-offset: -2px;` | `opacity: 0.42;` `background: transparent;` `color: var(--v2-fg-3);` `transform: none;` `cursor: not-allowed;` |

> 附注：`.v2-split-cta` 主按钮与下拉键同时处于拆分容器内，`:hover` 各自仅做颜色切换（`background: var(--v2-accent-hover)` / `var(--v2-danger-hover)`，`transform: none` 避免左右两半撕裂），整组或单键 `:active` 使用 `scale(0.985)`（或由 `.v2-split-cta:has(:active:not(:disabled))` 统一收缩）。

---

## 六、三态构图（空态 / 加载态 / 错误态）

### 6.1 统一结构与度量规范

全站所有页签与视图的空态、加载态、错误态统一使用 `.v2-state`（保留 `.v2-empty` 为空态兼容别名），禁止各页面自造占位布局。

| 组成要素 | 选择器 | 尺寸与排版 | 空态（`.is-empty`） | 加载态（`.is-loading`） | 错误态（`.is-error`） |
| --- | --- | --- | --- | --- | --- |
| **外容器** | `.v2-state` | `flex: 1; padding: 48px 24px; gap: 8px; text-align: center;`（紧凑侧栏/弹层加 `.is-compact` → `padding: 24px 12px`） | `role="status"` | `role="status" aria-busy="true"` | `role="alert"` |
| **图标槽** | `.v2-state-icon` | 外框 `36×36px`，`border-radius: var(--v2-r-md)`；内部 SVG 严格 **`20×20px`**，`stroke-width: 1.65` | `background: var(--v2-surface-2); color: var(--v2-fg-3);` | `background: var(--v2-accent-soft); color: var(--v2-accent-text);` | `background: var(--v2-danger-soft); color: var(--v2-danger);` |
| **标题** | `.v2-state-title` | **`14px`（`var(--v2-text-md)`） / `font-weight: 600`** / `letter-spacing: -0.01em` / `line-height: 1.35` / `color: var(--v2-fg)` | 简明事实句（≤ 12 字） | 正在执行的动作（如「正在读取模组列表…」） | 失败事实句（如「无法加载服务器列表」） |
| **描述** | `.v2-state-desc` | **`12px`（`var(--v2-text-sm)`） / `font-weight: 400`** / `line-height: 1.5` / `color: var(--v2-fg-3)` / `max-width: 360px` | 说明下一步引导 | 说明来源或当前阶段；可附确定性进度条 `.v2-state-progress`（`160×3px`，**零 `infinite` 动画**） | 原因摘要；可附单行 `.v2-state-code.v2-mono` 展示错误码 |
| **主操作** | `.v2-state-actions` | `margin-top: 8px;` 严格 **至多 1 个主操作按钮**（`.v2-btn`） | 1 个可执行主动作（如「新建实例」「打开目录」；整页无其他主 CTA 时用 `.v2-btn-primary`，否则 `.v2-btn-secondary`） | 0 个（或长任务时 1 个「取消」`.v2-btn-ghost`） | 1 个「重试」`.v2-btn-secondary`（必要时附 1 个次级文字链接「打开日志」，主按钮仍只计 1 个） |

> **零无限动画合规说明**：加载态严禁使用 `@keyframes ... infinite` 旋转动画（会直接触犯 `ui/tests/v2-system-theme.test.cjs` 的 `!/infinite\b/i` 门禁）。统一使用静态 20px 图标 + `.v2-state-progress`（`--v2-progress: 0%..100%` 的确定性宽度过渡）表达加载进度。

### 6.2 可直接复用的 HTML 骨架

```html
<!-- 1) 空态（Empty） -->
<div class="v2-state is-empty" role="status">
  <span class="v2-state-icon" aria-hidden="true">
    <svg class="v2-ico v2-ico-lg" width="20" height="20"><use href="#i-package"/></svg>
  </span>
  <h2 class="v2-state-title">当前实例还没有模组</h2>
  <p class="v2-state-desc">从 Modrinth 安装模组，或将本地 .jar 文件放入实例 mods 目录。</p>
  <div class="v2-state-actions">
    <button class="v2-btn v2-btn-secondary" type="button" data-state-action="add-mod">添加 Mod</button>
  </div>
</div>

<!-- 2) 加载态（Loading，零 infinite 动画） -->
<div class="v2-state is-loading" role="status" aria-busy="true">
  <span class="v2-state-icon" aria-hidden="true">
    <svg class="v2-ico v2-ico-lg" width="20" height="20"><use href="#i-refresh"/></svg>
  </span>
  <h2 class="v2-state-title">正在读取实例内容…</h2>
  <p class="v2-state-desc">正在校验本地文件索引与版本元数据。</p>
  <div class="v2-state-progress" aria-hidden="true">
    <span class="v2-state-progress-bar" style="width: 38%"></span>
  </div>
</div>

<!-- 3) 错误态（Error） -->
<div class="v2-state is-error" role="alert">
  <span class="v2-state-icon" aria-hidden="true">
    <svg class="v2-ico v2-ico-lg" width="20" height="20"><use href="#i-close"/></svg>
  </span>
  <h2 class="v2-state-title">无法加载截图列表</h2>
  <p class="v2-state-desc">本地服务未返回有效目录响应，请检查实例路径是否存在后重试。</p>
  <code class="v2-state-code v2-mono">ERR_SCREENSHOTS_UNAVAILABLE</code>
  <div class="v2-state-actions">
    <button class="v2-btn v2-btn-secondary" type="button" data-state-action="retry">重新加载</button>
  </div>
</div>
```

> 配套图标尺寸类：在 `v2-components.css` 中补充 `.v2-ico-lg { width: 20px; height: 20px; }`，与 `.v2-ico`（15px）和 `.v2-ico-sm`（13px）形成唯一三档线性图标尺寸。

---

## 七、可执行硬规则（8 条，供 `ui/tests/*.test.cjs` 直接断言）

以下 8 条硬规则均采用可机械解析（正则 / CSS 规则块扫描 / 静态 DOM 断言）的句式定义，可直接落入 `ui/tests/v2-workspace-tabs.test.cjs`：

1. **`TR-1`（零渐变、零毛玻璃、零无限动画）**
   - **断言句式**：去除注释后的全部 `ui/v2/*.css` 中，`(linear|radial|conic)-gradient\s*\(`、`backdrop-filter\s*:`、`\binfinite\b` 的总匹配次数必须均为 `0`。
   - **对应验收截图问题**：守住 `01-dark-winblue.png`、`02-light-winblue.png`、`03-dark-purple-running.png` 已验证的纯中性灰阶实体表面，防止 Phase 1/2 新增页签与视图（尤其是资讯流、皮肤 3D、加载态）回流旧版渐变假图块或毛玻璃降帧样式。

2. **`TR-2`（阴影分层白名单与 2 层封顶）**
   - **断言句式**：在 `ui/v2/*.css` 非 `:root` 区域中，所有 `box-shadow` 声明值必须匹配 `^var\(--v2-shadow-(canvas|inset|popover)\)$`（零字面值）；使用 `--v2-shadow-canvas` / `--v2-shadow-popover` 的选择器集合必须是 `{.v2-canvas, .v2-menu, .v2-palette, .v2-dock-popover, .v2-toast}` 的子集；使用 `--v2-shadow-inset` 的选择器集合必须是 `{.v2-cmd-trigger, .v2-side-filter, .v2-search, .v2-seg, .v2-log-box, .v2-input, .v2-textarea}` 的子集；`:root` 中每个 `--v2-shadow-*` 按顶层逗号拆分后层数必须 `≤ 2`，且不得引用 `--v2-accent` / `--v2-ok` / `--v2-warn` / `--v2-danger`。
   - **对应验收截图问题**：消除 `01-dark-winblue.png` 顶栏 `.v2-accent-swatch` 越界手写 `box-shadow`，同时补齐 `02-light-winblue.png` 中 `.v2-search` / `.v2-seg` 与 `.v2-btn-secondary` 之间缺失的凹槽/抬起深度区分，并增强 `01-dark-winblue.png` 画布顶边与 `03-dark-purple-running.png` 监控浮层的定向层深。

3. **`TR-3`（浮层零双重描边）**
   - **断言句式**：在 `ui/v2/*.css` 中，`.v2-menu`、`.v2-palette`、`.v2-dock-popover`、`.v2-toast` 四个使用 `--v2-shadow-popover` 的顶层规则块内，`(?<!-)\bborder(-color)?\s*:` 的出现次数必须为 `0`（除非显式写 `border: none` 或 `border: 0`）。
   - **对应验收截图问题**：直接消除 `03-dark-purple-running.png`（及 `06-dark-vanilla-1280.png`）右下角 `.v2-toast` 同时叠加 `border: 1px solid var(--v2-border-strong)` 与 `--v2-shadow-popover` 内 `0 0 0 1px var(--v2-border-strong)` 形成的 2px 偏厚双边框。

4. **`TR-4`（圆角严格收口于 4/6/8/10px 与 pill）**
   - **断言句式**：去除注释后的全部 `ui/v2/*.css` 中，所有 `border-radius` 声明的每个长度项只允许为 `var(--v2-r-xs)`、`var(--v2-r-sm)`、`var(--v2-r-md)`、`var(--v2-r-lg)`、`var(--v2-r-pill)`、`0` 或 `{4px, 6px, 8px, 10px, 999px}`；禁止出现 `2px`、`5px`、`12px` 等刻度外裸像素值。
   - **对应验收截图问题**：消除 `01-dark-winblue.png` 与 `02-light-winblue.png` 左上角 `.v2-brand-mark`（`5px`）与页签选中底条 `.v2-tab[aria-selected="true"]::after`（`2px 2px 0 0`）的散点圆角不一致。

5. **`TR-5`（字阶 5 档、字重 3 档与 `600` 作用域封顶）**
   - **断言句式**：去除注释后的全部 `ui/v2/*.css` 中，所有 `font-size` 裸像素值必须属于 `{11px, 12px, 13px, 14px, 18px}`（禁止 `10px` 等越界字号）；所有 `font-weight` 数值必须属于 `{400, 500, 600}`（禁止 `700` / `bold`）；且 `.v2-table-head`、`.v2-world-head`、`.v2-sec-label`、`.v2-insp-sec-title`、`.v2-palette-group`、`.v2-dock-metric-val`、`.v2-status-dock-title`、`.v2-inst-glyph`、`.v2-avatar`、`.v2-inst-emblem` 规则块中均不得出现 `font-weight:\s*600`。
   - **对应验收截图问题**：消除 `01-dark-winblue.png` 侧栏底部的 `10px` 账号副标（`正版账户`）过小发糊、实例字母徽章 `700` 偏重、表头与分组标签滥用 `600` 削弱标题层级，以及 `03-dark-purple-running.png` 监控浮层内 `10px` 指标标签（`运行时长`/`分配内存`）和 `<strong>` 隐式 `700` 偏重的问题。

6. **`TR-6`（`tabular-nums` 与 `.v2-mono` 解耦）**
   - **断言句式**：`ui/v2/v2-tokens.css` 中 `.v2-mono` 规则块内不得出现 `font-variant-numeric`；`font-variant-numeric:\s*tabular-nums` 仅允许声明在 `.v2-num` 规则块内；`ui/v2/v2-shell.js` 中 `.v2-spec-line` 节点本身不得直接携带 `v2-mono` 类（须下沉到版本/Java/内存等数值子 span）。
   - **对应验收截图问题**：修复 `01-dark-winblue.png` 与 `02-light-winblue.png` 实例标题下方规格行中「预检就绪」中文状态词被外层 `.v2-spec-line.v2-mono` 强制落入等宽字体导致的字距疏离。

7. **`TR-7`（10 类控件四态齐备与位移回正守恒）**
   - **断言句式**：`ui/v2/*.css` 中必须为 `.v2-icon-btn:active`、`.v2-switch:hover`、`.v2-switch:active`、`.v2-inst-item:active`、`.v2-mod-row:active`、`.v2-tab:active`、`.v2-palette-item:active` 提供显式样式规则，并为 `.v2-inst-item` / `.v2-mod-row` / `.v2-tab` / `.v2-palette-item` 声明内嵌 `:focus-visible`（`outline-offset:\s*-2px`）；所有 `:hover` 含 `translateY(-1px)` 的控件，其对应 `:active` 规则必须显式声明 `translateY(0)`；交互态中禁止出现除 `scale(0.985)`、`translateY(-1px)`、`translateY(0)`、`translateY(0) scale(0.985)`、`none` 以外的缩放/位移值。
   - **对应验收截图问题**：补齐 `01-dark-winblue.png`、`02-light-winblue.png`、`03-dark-purple-running.png` 中开关、图标按钮、侧栏项、模组行、页签、命令项缺失按压与悬停反馈，以及滚动容器内焦点环易被 `overflow` 裁切的问题。

8. **`TR-8`（三态骨架完整、发丝边框收敛与 CSS 体积封顶）**
   - **断言句式**：`ui/v2/v2-components.css` 必须包含 `.v2-state`、`.v2-state-icon`、`.v2-ico-lg`（`width: 20px; height: 20px;`）、`.v2-state-title`（`var(--v2-text-md)` + `600`）、`.v2-state-desc`（`var(--v2-text-sm)`）、`.v2-state.is-loading`、`.v2-state.is-error`；`:root` 块外裸 `#hex` 色值出现次数为 `0`；`ui/v2/*.css` 合并 UTF-8 字节数 Phase 1 必须 `≤ 60 * 1024`（Phase 2 必须 `≤ 75 * 1024`）。
   - **t32 契约变更记录**：Phase 2 上限仍为 `75 * 1024 = 76,800 B`（本次不下调）；t32 对四表做零行为等价瘦身，当前 **72,586 B**，相对上限保留 **4,214 B** 余量。三条预算断言（`v2-system-theme.test.cjs` / `v2-workspace-tabs.test.cjs` / `v2-views-migration.test.cjs`）保持 75KB 上限并同步注明该契约记录，预算数字与代码不单边改动。
   - **对应验收截图问题**：补齐 `01-dark-winblue.png` / `02-light-winblue.png` 对应代码中仅有无图标空态（缺 20px 图标、加载态、错误态）的结构缺口，并防止 Phase 1/2 新增视图失控引入裸色值或膨胀样式体积。

---

## 八、Phase 0 现状 vs 规范差异核对表（18 项）

供 `impl` 逐行核对与勾选，覆盖 `feat/v2-phase0-shell @ 12e5926` 全部需整改属性：

| # | 属性 / 选择器（现状定位） | Phase 0 现状实际值 | 规范目标值 |
| --- | --- | --- | --- |
| 1 | `--v2-shadow-canvas`（`v2-tokens.css:88, 126`） | 深色：`0 1px 2px rgba(0, 0, 0, 0.28)`；浅色：`0 1px 3px rgba(15, 23, 42, 0.06)` | 深色：`1px 2px 6px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.05)`；浅色：`1px 2px 6px rgba(15, 23, 42, 0.07), inset 0 1px 0 rgba(255, 255, 255, 0.80)` |
| 2 | `--v2-shadow-inset`（`v2-tokens.css` 缺失） | 未定义；`.v2-cmd-trigger` / `.v2-side-filter` / `.v2-search` / `.v2-seg` / `.v2-log-box` 均无内嵌阴影 | 深色：`inset 1px 1px 2px rgba(0, 0, 0, 0.36)`；浅色：`inset 1px 1px 2px rgba(15, 23, 42, 0.07)`，应用于上述 5 个凹槽选择器及 `.v2-input` / `.v2-textarea` |
| 3 | `--v2-shadow-popover`（`v2-tokens.css:89, 127`） | 深色：`0 12px 32px rgba(0, 0, 0, 0.48), 0 0 0 1px var(--v2-border-strong)`；浅色：`0 14px 34px rgba(15, 23, 42, 0.14), 0 0 0 1px var(--v2-border-strong)` | 深色：`2px 12px 32px rgba(0, 0, 0, 0.56), 0 0 0 1px var(--v2-border-strong)`；浅色：`2px 12px 32px rgba(15, 23, 42, 0.14), 0 0 0 1px var(--v2-border-strong)` |
| 4 | `.v2-accent-swatch` 阴影越界（`v2-shell.css:648`） | `box-shadow: inset 0 0 0 1px var(--v2-border-strong);` | 删除 `box-shadow`，改为 `border: 1px solid var(--v2-border-strong);` |
| 5 | `.v2-toast` 双重描边（`v2-components.css:421-422`） | 同时声明 `border: 1px solid var(--v2-border-strong);` 与 `box-shadow: var(--v2-shadow-popover);` | 删除 `border` 声明，仅保留 `box-shadow: var(--v2-shadow-popover);` |
| 6 | 发丝边框 alpha（`v2-tokens.css:51-53, 103-105`） | 深色 `0.05 / 0.085 / 0.15`；浅色 `0.055 / 0.095 / 0.17` | 深色 `0.055 / 0.095 / 0.17`；浅色 `0.06 / 0.105 / 0.18`；新增 `--v2-border-on-accent`（深 `rgba(255,255,255,0.22)` / 浅 `rgba(255,255,255,0.26)`） |
| 7 | `.v2-inst-item.is-selected` 边框与底色（`v2-shell.css:279-282`） | `background: var(--v2-surface-2); border-color: var(--v2-border);`（深色 ΔL*=9.80% 双重描边；浅色 ΔL*=1.05% 几乎无色差） | `background: var(--v2-sidebar-active-bg); border-color: var(--v2-sidebar-active-border);`（深色 `#1E2229` + `transparent`；浅色 `#FFFFFF` + `rgba(15,23,42,0.06)`） |
| 8 | `.v2-chip` 静态中性边框（`v2-components.css:210`） | `border: 1px solid var(--v2-border-subtle);`（深色 `surface-2` 在 `canvas` 上 ΔL*=6.87% 双重描边） | `border: 1px solid var(--v2-chip-border);`（深色 `transparent`，浅色 `rgba(15,23,42,0.06)`） |
| 9 | `.v2-split-cta .v2-split-caret` 分隔线（`v2-components.css:159`） | `border-left: 1px solid var(--v2-border);` | `border-left: 1px solid var(--v2-border-on-accent);` |
| 10 | 刻度外圆角（`v2-shell.css:56`, `v2-views.css:139`） | `.v2-brand-mark`：`border-radius: 5px;`；`.v2-tab[aria-selected="true"]::after`：`border-radius: 2px 2px 0 0;` | `.v2-brand-mark`：`border-radius: var(--v2-r-xs);`（4px）；页签选中底条：`border-radius: var(--v2-r-pill);` |
| 11 | 刻度外 `10px` 字号（`v2-shell.css:465, 536`; `v2-components.css:31, 334`） | `.v2-dock-metric-label` / `.v2-account-mode` / `.v2-kbd` / `.v2-palette-group` 均为 `font-size: 10px;` | 全部改为 `font-size: var(--v2-text-xs);`（`11px`） |
| 12 | 刻度外 `700` 字重（`v2-shell.css:304, 442, 515`; `v2-views.css:32`） | `.v2-inst-glyph` / `.v2-avatar` / `.v2-inst-emblem` 为 `font-weight: 700;`；`.v2-dock-pop-title-wrap strong` 隐式 `700` | 3 处字母徽章改为 `font-weight: 500;`；`.v2-dock-pop-title-wrap strong` 显式写 `font-weight: 600;` |
| 13 | 非标题/非主按钮误用 `600`（`v2-shell.css:181, 397, 472`; `v2-components.css:335`; `v2-views.css:267, 358, 469`） | `.v2-sec-label` / `.v2-status-dock-title` / `.v2-dock-metric-val` / `.v2-palette-group` / `.v2-table-head` / `.v2-world-head` / `.v2-insp-sec-title` 均为 `font-weight: 600;` | 全部降为 `font-weight: 500;`（`600` 仅保留于标题与主操作按钮） |
| 14 | `.v2-mono` 捆绑 `tabular-nums`（`v2-tokens.css:175-178`; `v2-shell.js:510, 981`） | `.v2-mono` 内写 `font-variant-numeric: tabular-nums;`；`.v2-spec-line` 整体挂 `.v2-mono` | `.v2-mono` 删除 `font-variant-numeric`；仅 `.v2-num` 携带 `tabular-nums`；`.v2-spec-line` 移除 `.v2-mono`，改为数值子 span 挂 `.v2-mono.v2-num` |
| 15 | 主/次按钮悬停与按压回正（`v2-components.css:55-78`） | `:hover` 无 `transform`；`:active` 仅 `scale(0.985)` 且无专属按压色阶 | `.v2-btn-primary` / `.v2-btn-secondary` 增加 `:hover { transform: translateY(-1px); }`、`:active { transform: translateY(0) scale(0.985); }` 及 `--v2-accent-active` / `--v2-surface-3` 背景 |
| 16 | 图标按钮、开关、列表行、页签、命令项缺失交互态（`v2-components.css:116-199, 341-361`; `v2-shell.css:262-282`; `v2-views.css:110-126, 272-296`） | `.v2-switch` 缺 `:hover` & `:active`；`.v2-icon-btn` / `.v2-inst-item` / `.v2-mod-row` / `.v2-tab` / `.v2-palette-item` 均缺 `:active`；滚动容器内控件缺内嵌 `:focus-visible` | 按第 5 节四态表逐项补齐 `:hover` / `:active` / `:disabled`，并为 4 类滚动容器内项统一设 `outline-offset: -2px` |
| 17 | 侧栏筛选框边框与实例项显式高度（`v2-shell.css:192-203, 262-273`） | `.v2-side-filter` 用 `--v2-border-subtle`（与 `.v2-search` / `.v2-cmd-trigger` 的 `--v2-border` 不一致）；`.v2-inst-item` 未声明 `min-height` | `.v2-side-filter` 统一 `border: 1px solid var(--v2-border); box-shadow: var(--v2-shadow-inset);`；`.v2-inst-item` 显式声明 `min-height: 44px;` |
| 18 | 三态构图缺口（`v2-components.css:388-411`） | 仅定义 `.v2-empty` / `.v2-empty-title` / `.v2-empty-desc`，无 `20px` 图标槽、无加载态、无错误态 | 新增 `.v2-state`（`.is-empty` / `.is-loading` / `.is-error`）、`.v2-state-icon` + `.v2-ico-lg`（`20px`）、`.v2-state-title`（`14px/600`）、`.v2-state-desc`（`12px`）、`.v2-state-actions`、`.v2-state-progress`（零 `infinite` 动画） |

---

## 九、实施验收快速清单（给 `impl` / `views` / `review`）

1. 先改 `ui/v2/v2-tokens.css`（新增/更新阴影、边框、active 色槽与 `.v2-mono` / `.v2-num` 解耦）及 `ui/v2/v2-system-theme.js`（补齐 `--v2-accent-active` 派生并保持 WCAG AA `≥ 4.5:1`）。
2. 按第 8 节 18 项差异表逐条更新 `v2-shell.css`、`v2-components.css`、`v2-views.css` 与 `v2-shell.js`。
3. 将第 7 节 `TR-1`–`TR-8` 写入 `ui/tests/v2-workspace-tabs.test.cjs` 并与 `v2-system-theme.test.cjs` 一并跑绿。
4. 验收截图重点对照 `01-dark-winblue` / `02-light-winblue` / `03-dark-purple-running` 的 6 处直观看点：画布顶边受光与落影、浅色搜索槽与次按钮深度分离、深色侧栏选中项去边框、Toast 单层锁边、规格行中文非等宽、三态 20px 图标与加载/错误骨架。
