# Phase 3 阶段一：v1 入口与四层 CSS 退役、门禁契约同步与测试迁移映射（t34）

> 日期：2026-12-23 | 基线：`1e24795`（`feat/v2-slim`） | 分支：`feat/v2-retire`
> 原则：**只迁移或显式交代，不静默删除任何测试或放宽门禁**；每一项被退役的 v1 断言都必须指明其 v2 替代断言，或写明「能力已不存在 + 理由」。

---

## 1. 变更总览与回滚方式

### 1.1 默认入口切换
- **`ui/index.html`**：由旧 v1 入口（引用 4 层旧 CSS + 23 个 `ui/js/` 脚本）切换为与 `ui/v2.html` 同构的 v2 外壳（引用 `v2/v2-{tokens,shell,components,views}.css` + 6 个入口脚本）。
- **为何用同构外壳而非 meta/JS redirect**：
  1. C# `LocalApiService.StaticFiles.cs` 会直接把 `__PINEGLOW_SESSION_TOKEN__` 注入到 `index.html`（`Cache-Control: no-store`）；
  2. `scripts/v15-acceptance-gates.cjs` 的 `collectEntryAudit()` 直接解析 `ui/index.html` 的 `<link>` / `<script>` 计算入口静态字节预算；
  3. 避免冷启多一次 HTTP 跳转与首屏白闪。
- **行为**：未设置 `PINEGLOW_UI` 环境变量时，Avalonia `WebShellWindow` 默认请求 `/index.html`，直接进入 v2（`ui/v2.html` 保留同构兼容）。
- **回滚方式**：
  ```bash
  git checkout 1e24795 -- ui/index.html ui/css/ ui/preview-motion.html
  # 如需连同门禁与测试一起回退到 v1 口径：
  git checkout 1e24795 -- scripts/check-css-tokens.cjs scripts/v15-gate-thresholds.json scripts/v15-acceptance-gates.cjs scripts/test-inventory.txt scripts/tests/ ui/tests/ docs/feature-map.md
  ```

### 1.2 退役的四层旧 CSS 与孤立预览页（Batch 1：`4d48ba2`）

| 删除文件 | 体积（字节） | 规则数 | 说明 |
|---|---:|---:|---|
| `ui/css/figma.css` | 48,647 | — | v1 基础层，已被 `ui/v2/v2-{tokens,shell,components,views}.css` 替代 |
| `ui/css/pineglow.css` | 17,139 | — | v1 品牌叠加层 |
| `ui/css/redesign.css` | 158,135 | — | v1.2–v1.4 改版叠加层 |
| `ui/css/visual-overlay.css` | 177,785 | — | v1.5 玻璃/动效/全视图叠加层 |
| **四层旧 CSS 合计** | **401,706** | **2,879** | 现行 v2 四表合计 **72,692 B**（净减 329,014 B / −81.9%） |
| `ui/preview-motion.html` | 4,768 | — | v1.1 孤立动效预览页，引用已删三层旧 CSS，无代码/测试引用 |

### 1.3 明确留待下一阶段（不在 t34 范围内）
- **`ui/js/` 下 v1 业务脚本**：t34 不改动 `ui/js/`，所有 45 个仍绿的纯 JS / API 行为测试原样保留。
- **`dev/` C# 代码与测试**：t34 不改动 `dev/`；其中 `UiBundleTests.cs` / `UiStaticResponseTests.cs` 的旧 `ui/css/*.css` 断言已由 **t37** 原地迁移到 v2 契约（见 §3.6），全量 C# 1973/0 恢复绿。

---

## 2. 门禁契约显式同步（改前 vs 改后）

所有改动均记录在脚本注释与 `scripts/v15-gate-thresholds.json` 的 `v2ContractSync` 字段中，**未删除任何门禁步骤**：

| 门禁 / 文件 | 项 | 改前（v1 四层口径） | 改后（v2 四表口径） | 方向与理由 |
|---|---|---|---|---|
| `scripts/check-css-tokens.cjs` | 目标样式表 | `ui/css/{figma,pineglow,redesign,visual-overlay}.css` | `ui/v2/{v2-tokens,v2-shell,v2-components,v2-views}.css` | 切至唯一现行样式表 |
| `scripts/check-css-tokens.cjs` | `:root` 正则 | `/:root\s*\{/` | `/:root\b[^{]*\{/` | 覆盖 `v2-tokens.css` 的 `:root[data-theme="light"]` |
| `scripts/check-css-tokens.cjs` | `RUNTIME_ONLY_TOKENS` | `Set(['--island-progress'])` | `Set()`（空集） | **更严**：v1 灵动岛已退役，零豁免 |
| `scripts/v15-gate-thresholds.json` | `staticCssBytes` | `407159` B | `76800` B（75 KB） | **更严 −81.1%**：对齐 `07-texture-refinement.md` §7 TR-8（实测 72,692 B） |
| `scripts/v15-gate-thresholds.json` | `backdropDeclsMax` | `6`（含 `@supports`/`data-glass="off"` 回退） | `0`（零声明） | **更严**：v2 禁止使用 `backdrop-filter`，零声明无需玻璃回退 |
| `scripts/v15-gate-thresholds.json` | `tokensMin` / `e2TokensMin` | `167`（实测 235） | `60`（实测 66） | 按 v2 精简语义 token 数量对齐，防误删 |
| `scripts/v15-gate-thresholds.json` | `e2InventoryMin` | `684`（旧 84 文件） | `684`（**未放宽**，现 55 文件实测 **685** 通过 / 0 失败） | 保留全部 45 行为测试 + 迁移 10 核心/混合测试后仍 ≥684 |
| `scripts/v15-acceptance-gates.cjs` | `--selftest` 夹具 | 改 `js/i18n.js` / `css/visual-overlay.css` / `assets/app-icon.png` | 动态取 `ui/index.html` 实际入口 JS / CSS / 资源文件 | 保持 9/9 正反例判别力不退化 |

---

## 3. 五类重点契约的逐条迁移映射

### 3.1 `scripts/tests/css-token-contract.test.cjs`（**原地迁移至 v2，保留全部 5 条**）

| 原用例 | 状态 | v2 现行断言 | 说明 |
|---|---|---|---|
| `CT-01` 四层 CSS `:root` 外无字面色值 | **迁移保留** | `css-token-contract.test.cjs` `CT-01` | 扫描 `ui/v2/v2-{tokens,shell,components,views}.css`；同时由 `v2-workspace-tabs.test.cjs` TR-8 双重覆盖 |
| `CT-02` 引用 token 必须已定义 | **迁移保留（更严）** | `css-token-contract.test.cjs` `CT-02` | 运行态豁免清零（移除 `--island-progress`） |
| `CT-03` 已定义 token 不得写死回退 | **迁移保留** | `css-token-contract.test.cjs` `CT-03` | 逻辑不变，目标切至 v2 四表 |
| `CT-04` CSS 加载顺序一致 | **迁移保留（更严）** | `css-token-contract.test.cjs` `CT-04` | 同时校验 `ui/index.html` 与 `ui/v2.html`：`v2-tokens → v2-shell → v2-components → v2-views` |
| `CT-05` 检查器对违规非零退出 | **迁移保留** | `css-token-contract.test.cjs` `CT-05` | 在临时 `ui/v2/v2-views.css` 注入裸色与未定义 token 验证非零退出 |

### 3.2 `ui/tests/design-tokens-v15.test.cjs`（**退役，5 条全部有 v2 替代或已不存在说明**）

| 原用例 | 处理 | v2 替代断言 / 理由 |
|---|---|---|
| `V15-T1` v1.5 四层 CSS token 终值对齐 `03-design-language.md` | **替代** | `v2-workspace-tabs.test.cjs` `P4-1`（深浅边框 alpha 与 `07-texture-refinement.md` 数值核对）+ `v2-system-theme.test.cjs`（深浅语义色阶） |
| `V15-T2` v1 层 token（topbar/filter/modal/menu/skip-link/drop-overlay） | **替代** | `v2-workspace-tabs.test.cjs` `TR-1`..`TR-8` + `v2-views-migration.test.cjs` `V2-12`（v2 壳层与浮层 token 与阴影白名单） |
| `V15-T3` 主题工作室 8 色派生白名单 | **能力已不存在** | v2 退役了 v1 主题工作室，改由「跟随系统深浅色 + 系统/自选 accent 派生」替代，由 `v2-system-theme.test.cjs` 全覆盖 |
| `V15-T4` 明暗核心对比度 AA+ 与主按钮 ink ≥ 4.5 | **替代** | `v2-system-theme.test.cjs`（WCAG AA 对比度派生硬断言，覆盖深/浅主按钮与任意 accent 色） |
| `V15-T5` token 审计覆盖 `visual-overlay.css` | **替代** | `scripts/tests/css-token-contract.test.cjs` `CT-01..CT-05`（已覆盖全部 v2 四表且零运行态豁免） |

### 3.3 `ui/tests/ui-visual-contract.test.cjs`（**退役，13 条逐条映射**）

| 原用例 | 处理 | v2 替代断言 / 理由 |
|---|---|---|
| `VC-1` `backdrop-filter ≤ 6` 且 `:root` 外零裸 hex | **替代（更严）** | `v15-acceptance-gates.cjs` `BACKDROP`（`=0`）+ `v2-system-theme.test.cjs` + `css-token-contract.test.cjs` `CT-01` |
| `VC-2` v1 字号 7+1 档与字重 400/600/700 | **替代（更严）** | `v2-workspace-tabs.test.cjs` `TR-3`（v2 五档字阶 11/12/13/14/18px、字重收紧至 400/500/600 且 600 作用域封顶） |
| `VC-3` 灵动岛 36px/384px/`--r-island` 规格 | **能力已不存在** | v1 灵动岛在 v2 替换为侧栏底部状态坞（`.v2-status-dock` + `#v2DockPopover`），由 `v2-workspace-tabs.test.cjs` `R1`/`R22` 与 `phase1.json` 烟测覆盖 |
| `VC-4` `:focus-visible` / `scale(0.985)` / `reduced-motion` | **替代** | `v2-workspace-tabs.test.cjs` `P4-3`、`TR-6`、`R10/R11/R12` |
| `VC-5` `icons.js` 线宽 1.6 与禁外部图标库/CDN | **保留未删** | `ui/tests/ui-icons-guard.test.cjs` `T-71-1..T-71-4`（已扩展扫描 `ui/v2/*.{css,js}` 与 `ui/v2.html`） |
| `VC-6` v1 设置 `data-sub` 与 feature-map 一致 | **替代** | `v2-views-migration.test.cjs` `V2-10`（v2 轻目录 `[data-set-group-key]`）+ `docs/feature-map.md` §19.1 |
| `VC-7` v1 Hero 悬浮卡时间文案 + 灵动岛无空闲占位 | **能力已不存在** | v2 取消 v1 Hero 悬浮卡与灵动岛；状态坞未运行时不建 DOM（`v2-workspace-tabs.test.cjs` `R22`） |
| `VC-8` hover 位移 `-1px`、零 `translateY(-2px)` | **替代** | `v2-workspace-tabs.test.cjs` `TR-6`（四态 transform 白名单仅 `0`/`scale(0.985)`/`translateY(-1px)` 且 active 回正） |
| `VC-9` `reduced-motion` 禁 `0.01ms` 瞬跳 | **替代** | `v2-workspace-tabs.test.cjs` `R10/R11/R12` + `v2-system-theme.test.cjs`（零 `@keyframes`/零 `infinite`） |
| `VC-10` v1 `--moon-gold`/`--glass-*-base` 主题联动 | **能力已不存在** | v2 无玻璃与月光装饰层；accent 联动由 `v2-system-theme.test.cjs` 断言 |
| `VC-11` v1 `data-glass="off"` 与 `@supports` 回退 | **能力已不存在** | v2 彻底禁止 `backdrop-filter`（`=0`），不再需要玻璃开关或降级回退 |
| `VC-12` 主按钮文字 WCAG ≥ 4.5 派生 | **替代** | `v2-system-theme.test.cjs`（任意 accent 主按钮文字对比度 ≥ 4.5） |
| `VC-13` v1 实例菜单与 feature-map mock 口径 | **替代** | `v2-workspace-tabs.test.cjs` `R2`/`R17` + `docs/feature-map.md` §18.4/§19.4 |

### 3.4 `ui/tests/v15-acceptance-gates.test.cjs`（**原地迁移至 v2，保留全部 4 条**）

| 原用例 | 状态 | 说明 |
|---|---|---|
| `G21-1` 静态门接入 `gates.cjs` + 阈值核对 + 当前工作树 6/6 PASS | **迁移保留** | 阈值断言同步为 `staticCssBytes=76800`、`backdropDeclsMax=0`、`tokensMin=60`、`cssFiles=v2 四表`，并断言 `v2ContractSync` 存在 |
| `G21-2` 静态门正反例判别力 + `--selftest` 9/9 PASS | **迁移保留** | 反例输入与 `--selftest` 全部基于 v2 入口，保持 9/9 PASS |
| `G21-3` 运行时评估器 `v15-gate-eval.mjs` 10/10 判别力 | **迁移保留** | 合成夹具 CSS 字节更新为 v2 实测 `72692`，10/10 正反例断言未放宽 |
| `G21-4` 历史基线修订与 CLI 静态门 exit 0 | **原样保留** | 保留历史 `runtimeBaselineRevision` 审计记录，CLI `--static` 对现行 v2 仓库跑通 exit 0 |

### 3.5 `docs/feature-map.md`（**新增 §0 总表，§1–§17 标已退役，§18–§19 升为现行默认**）

| 原章节 | 状态 | v2 现行落点 |
|---|---|---|
| §1 一级导航（`.nav-item`） | **已退役** | §0（`[data-v2-nav]` + 侧栏实例工作台） |
| §2 灵动岛 | **已退役** | §0（`#v2StatusDock` / `#v2DockPopover` 懒建状态坞） |
| §3 / §14 设置与新闻 | **已退役** | §19.1（`#v2SettingsView` / `#v2NewsView`） |
| §4 主题工作室 | **已退役** | 能力已由「系统深浅色 + accent」替代，见 §0 / §19.1 `appearance` |
| §5 截图抽屉 / §6 实例菜单 | **已退役** | §18.1 `screenshots` 页签、§0 `#v2Menu` |
| §7 外部依赖与 Mock 口径 | **已退役** | §18.4 / §19.4（`phase1.json` / `phase2.json` + `mock-server.cjs`） |
| §8 / §13 游玩统计与皮肤 | **已退役** | §19.1（`#v2PlaytimeView` / `#v2SkinsView`） |
| §9 共享组件与通用状态 | **已退役** | §18.2 / §19.2（`.v2-state` 统一三态） |
| §10 / §11 / §16 外壳、命令面板、实例工作台、W-05 | **已退役** | §0 + §18（v2 外壳、`#v2PaletteLayer`、7 页签工作台） |
| §12 下载与发现 | **已退役** | §19.1（`#v2DownloadsView` / `#v2ContentView`） |
| §15 / §16(可访问性) / §17(launcher 拆分) | **已退役** | §18.3 / §19.2 / §19.3 + `09-shell-split-plan.md` |

---

### 3.6 `dev/PineglowLauncher.Tests` C# 契约迁移（t37，原地迁移保留 3 条）

| # | 测试（文件:方法） | 改前断言（v1 四层口径） | 改后断言（v2 四表/回归口径） | 理由 |
|---|---|---|---|---|
| 1 | `UiBundleTests.cs:EmbeddedBundle_ContainsReleaseCriticalResources` | 嵌入清单必须含 `index.html`、`css/figma.css`、`css/pineglow.css`、`assets/pine-forest.svg`、v1 `js/*`、vendor 等 | 必须含 `index.html`、`v2.html`、`v2/v2-{tokens,shell,components,views}.css`、`v2/v2-{system-theme,workspace-core,tabs-common,shell}.js`、`assets/pine-forest.svg`、`js/api.js`、`js/icons.js`、v1 保留 JS、vendor；并 `Assert.DoesNotContain(relatives, r => r.StartsWith("css/"))` | v1 四层 CSS 已退役；新断言既证明 v2 单文件自足，又会在旧 `css/` 资源回流时失败 |
| 2 | `UiBundleTests.cs:EmbeddedBundle_LocalReferenceClosureIsSatisfiable` | `index.html` 必须含 `css/pineglow.css`；再从该 CSS 检 `../assets/pine-forest.svg`；清单含二者 | `index.html` 与 `v2.html` 各自必须引用 v2 四表（缺哪个在断言消息里点名）；`href="css/` 出现即失败；再对两个入口的全部本地 `href/src` 逐个解析嵌入清单，缺失时报「入口+路径」 | 默认入口已切 v2；单文件闭包必须覆盖 v2 CSS/JS，且旧 CSS 回流可被抓住 |
| 3 | `UiStaticResponseTests.cs:StaticJs_ConditionalRequests_Return304_ForEtagAndLastModified` | 探针 `/css/visual-overlay.css`，断言 ETag / Last-Modified 条件请求 304 | 探针改为 `/v2/v2-shell.js`，同样断言首次 200 + ETag/Last-Modified、If-None-Match 304 空体、If-Modified-Since 304 | 原探针随 t34 删除 `ui/css/visual-overlay.css` 后 NotFound；改用 v2 实际静态 JS，304 语义不变 |

验证：`dotnet test dev/PineglowLauncher.Tests -c Release` → **1973 通过 / 0 失败 / 0 跳过**（exit 0）；含 csharp 的全量 `node scripts/gates.cjs` 五道全 PASS。

## 4. 其余迁移保留的门槛与混合测试文件（6 文件）

| 文件 | 改动方式 | 保留内容 | 退役/替换的旧断言 |
|---|---|---|---|
| `scripts/tests/ui-resource-closure.test.cjs` | 迁移至 v2 | `CL-01..CL-07` 全部 7 条 | `copyUi` 纳入 `v2/` 与 `v2.html`；`CL-02` 在临时 `v2-views.css` 注入缺失 `url(...)` 保持 CSS 间接引用判别力；`CL-03/CL-07` 改删 `v2/v2-tokens.css` |
| `ui/tests/ui-icons-guard.test.cjs` | 扩展至 v2 | `T-71-1..T-71-4` 全部 4 条 | `T-71-4` 扫描 `ui/index.html`、`ui/v2.html`、`ui/v2/*.{css,js}`、`ui/js/*.js`（旧 `ui/css` 仅在目录存在时扫描） |
| `ui/tests/ui-script-order.test.cjs` | 迁移至 v2 | 入口脚本顺序、无内联业务脚本、磁盘存在、反向扫描、依赖序、three 懒加载（6 条） | 旧 v1 23 脚本顺序与 `api-mock` 条件注入随 v1 `index.html` 退役（`helpers/ui-script-order.cjs` 暂留供未退役 `ui/js/` 测试使用） |
| `ui/tests/v2-workspace-tabs.test.cjs` | 更新 1 行 | 全部 37 条 v2 断言完整保留 | `R21` 第 751 行由「v1 `index.html` 保留 `i18n.js`」更新为「默认入口 `index.html` 同样不得同步加载 `i18n.js`」 |
| `ui/tests/current-version-errors.test.cjs` | 保留 JS/API 行为 + 迁移 CSS 断言 | 保留全部 21 条 `api.js`/`downloads`/`news`/`content` 行为测试 | `CV-06` 样式检查由旧 `pineglow.css` 迁移为检查 v2 `.v2-state.is-error` / `focus-visible` / `@media (max-width: 1120px)` |
| `ui/tests/mod-manager.test.cjs` / `pack-manager.test.cjs` / `st07-complete.test.cjs` | 保留 JS/API 行为，剥离已删旧 CSS 行 | 保留 `importLocalMod`、packs 路由、应用内确认弹窗 `ST07-1..ST07-7` 等全部行为测试 | 剥离对已删 `figma.css`/`redesign.css` 的 4 处静态文本正则；`pack-manager` 样式检查切至 `.v2-pack-group`/`.v2-pack-row` |

---

## 5. 全部 29 个退役 v1-CSS / v1-HTML 测试文件清单

> 所有 45 个不依赖旧 CSS / 旧 `index.html` 的测试文件原样保留在 `scripts/test-inventory.txt`。以下 29 个文件因完全绑定已退役的四层旧 CSS 或旧 v1 `index.html` 外壳而退役：

| # | 退役文件 | 用例数 | 退役原因 | v2 替代断言 / 能力不存在说明 |
|---|---|---:|---|---|
| 1 | `ui/tests/design-tokens-v15.test.cjs` | 5 | 绑定旧四层 CSS 与 v1 主题工作室 | 见 §3.2：`css-token-contract` + `v2-system-theme` + `v2-workspace-tabs` P4-1 |
| 2 | `ui/tests/ui-visual-contract.test.cjs` | 13 | 绑定旧四层 CSS 与 v1 灵动岛/玻璃契约 | 见 §3.3：`v2-workspace-tabs` TR-1..TR-8 + `v2-system-theme` + `ui-icons-guard` |
| 3 | `ui/tests/visual-polish-t78.test.cjs` | 5 | 绑定旧四层 CSS、松林夜空 mask 与灵动岛 | 视觉规范由 `v2-workspace-tabs` TR-1..TR-8 替代；松林夜空/灵动岛能力在 v2 不存在 |
| 4 | `ui/tests/l04-theme-spec.test.cjs` | 4 | 绑定旧 `figma.css` 88 键主题工作室派生表 | v2 系统主题派生与 AA 对比度由 `v2-system-theme.test.cjs` 替代 |
| 5 | `ui/tests/theme-studio.test.cjs` | 17 | 绑定旧 `visual-overlay.css` 与 v1 主题工作室抽屉 | 能力已不存在：v2 退役自定义 8 色/背景图主题工作室，改用跟随系统 + accent（`v2-system-theme.test.cjs` + `v2-views-migration.test.cjs` V2-10） |
| 6 | `ui/tests/dynamic-island.test.cjs` | 7 | 绑定旧 `visual-overlay.css` 与 v1 灵动岛组件 | 能力已不存在：v2 退役灵动岛，运行态改用懒建侧栏状态坞（`v2-workspace-tabs` R1/R22 + `phase1.json` 烟测） |
| 7 | `ui/tests/v15-components-states.test.cjs` | 8 | 绑定旧 `figma.css` 与 `SG.ui.state`/`.pg-state` | 由 v2 `v2-tabs-common.js` `stateBlock` 与 `v2-workspace-tabs` TR-8/R13、`v2-views-migration` V2-11 替代 |
| 8 | `ui/tests/v15-shell-palette-inspector.test.cjs` | 7 | 绑定旧 `visual-overlay.css` 与 v1 54px 顶栏/抽屉 | v2 外壳/命令面板/Inspector 由 `v2-workspace-tabs` P4-3/R2/R19/R22 + `v2-views-migration` V2-2/V2-3 替代 |
| 9 | `ui/tests/v15-batch-a-installations.test.cjs` | 5 | 绑定旧 `index.html` 7 项顶栏导航与 v1 Hero | v2 实例工作台 7 页签由 `v2-workspace-tabs.test.cjs`（37 条）+ `phase1.json` 烟测替代 |
| 10 | `ui/tests/v15-batch-b-downloads-content.test.cjs` | 7 | 绑定旧 `visual-overlay.css` 与 v1 下载/发现 DOM | v2 发现资源与版本下载由 `v2-views-migration.test.cjs` V2-4..V2-6/V2-15 + `phase2.json` 替代 |
| 11 | `ui/tests/v15-batch-c-playtime-skins.test.cjs` | 5 | 绑定旧 `visual-overlay.css` 与 v1 统计/皮肤 DOM | v2 游玩统计与皮肤 3D（含 three 懒加载与无 rAF）由 `v2-views-migration.test.cjs` V2-7..V2-8 + `ui-script-order` 替代 |
| 12 | `ui/tests/v15-batch-d-settings-news.test.cjs` | 6 | 绑定旧 `visual-overlay.css` 与 v1 设置/新闻 DOM | v2 全局设置与资讯由 `v2-views-migration.test.cjs` V2-9..V2-10 + `phase2.json` 替代 |
| 13 | `ui/tests/v15-batch-e-interaction-architecture.test.cjs` | 7 | 绑定旧 `visual-overlay.css` 与 v1 `index.html` i18n/灵动岛槽位 | v2 架构/懒建/轮询停表由 `v2-workspace-tabs` R18..R22 + `v2-views-migration` V2-6/V2-15 替代 |
| 14 | `ui/tests/v15-a11y-stability.test.cjs` | 6 | 绑定旧 `visual-overlay.css` 与 v1 modal/确认样式 | v2 键盘/焦点环/reduced-motion/对比度由 `v2-workspace-tabs` P4-3/R10 + `v2-system-theme` + `v2-views-migration` V2-3 替代；v1 应用内确认 JS 行为仍由 `st07-complete.test.cjs` 保留 |
| 15 | `ui/tests/v15-design-walkthrough.test.cjs` | 3 | 绑定旧 `visual-overlay.css` 与 v1.5 走查修复 | 能力已不存在（v1 顶栏/旧速览布局已淘汰）；v2 窄窗与布局回归由 `v2-workspace-tabs` R4/R5/R23 + 双烟测替代 |
| 16 | `ui/tests/v15-t13-closure.test.cjs` | 4 | 绑定旧 `visual-overlay.css` 与 v1 顶栏单菜单/侧栏环境卡 | 能力已不存在（v1 顶栏菜单与 `.rail-foot` 已被 v2 侧栏导航与状态坞取代） |
| 17 | `ui/tests/v15-o4-app-icon.test.cjs` | 2 | 绑定旧 `index.html` PNG base64 favicon 与 `apple-touch-icon` | v2 使用内联 `data:image/svg+xml` favicon（同样零网络请求）；`apple-touch-icon` 能力已不存在 |
| 18 | `ui/tests/v15-perf-budget-requests.test.cjs` | 6 | 绑定旧 `index.html` `meta[data-src]` / `api-mock` / `visual-overlay.css` | 入口资源与预算由 `v15-acceptance-gates` V1/V2、`ui-script-order`（three 懒加载）、`v2-workspace-tabs` R18..R22 与 `v2-views-migration` V2-12 替代 |
| 19 | `ui/tests/v152-motion.test.cjs` | 8 | 绑定旧 `visual-overlay.css` v1.5.2 动效系统 | 能力已不存在：v2 采用克制微交互（零 `@keyframes`、零 `infinite`、统一 `scale(0.985)`/`translateY(-1px)`），由 `v2-workspace-tabs` TR-6/R10 + `v2-system-theme` 替代 |
| 20 | `ui/tests/v152-motion-complete.test.cjs` | 7 | 绑定旧 `visual-overlay.css` 灵动岛/萤火/残影等 v1.5.2 装饰动效 | 能力已不存在：v2 规范明文禁止装饰动画与 `infinite`，由 `v2-workspace-tabs` TR-1/TR-8 + `v2-system-theme` 守卫 |
| 21 | `ui/tests/w05-home-merge.test.cjs` | 5 | 绑定旧 `index.html` 7 项 `.nav-item` 与 `#home → #installations` | v2 默认入口即为实例工作台（`instance`），侧栏 6 导航 + 实例列表由 `v2-views-migration` V2-1..V2-2 与 `verify-ui-pages-live.cjs` v2 分支覆盖 |
| 22 | `ui/tests/a11y-keyboard.test.cjs` | 9 | 绑定旧 `figma.css` 与 v1 `index.html` skip-link/弹窗 | v2 键盘流、`:focus-visible`、`outline-offset:-2px` 与 `Esc` 层级由 `v2-workspace-tabs` P4-3 + `v2-views-migration` V2-3 替代 |
| 23 | `ui/tests/a13-doubles-and-taborder.test.cjs` | 4 | 绑定旧 `index.html` 7 项顶栏 Tab 顺序与旧测试桩盘点 | v2 静态外壳无旧顶栏 7 导航；v2 键盘可达性由 `v2-workspace-tabs` P4-3 + `v2-views-migration` V2-3 替代 |
| 24 | `ui/tests/onboarding-wave.test.cjs` | 12 | 绑定旧 `index.html` 7 导航接线与 v1 首次安装页 | v1 入口接线随旧 `index.html` 退役；后端/API 契约仍由保留的 `api-contract`/`api-live-contract`/`prelaunch-guide` 等 45 个测试守卫 |
| 25 | `ui/tests/p16-launcher-split.test.cjs` | 4 | 绑定旧 `index.html` 加载 `modal-host.js` 等 v1 拆分脚本 | v1 `index.html` 已不再加载 `launcher.js`；v2 模块拆分与加载序由 `ui-script-order.test.cjs` + `v2-workspace-tabs` R8（`v2-tabs-common.js ≤400 行`）替代 |
| 26 | `ui/tests/p16-phase2-split.test.cjs` | 5 | 绑定旧 `index.html` 加载 `views-launch.js` 等 23 脚本 | 同上，v1 入口脚本清单已由 v2 6 脚本清单（`ui-script-order.test.cjs`）替代 |
| 27 | `ui/tests/ui-revision-finish.test.cjs` | 5 | 绑定旧 `redesign.css` 与 v1 抽屉/页签计数/锚定菜单 | v2 页签计数、菜单、列表统一渲染由 `v2-workspace-tabs` P1-1..P1-7 / R2 / R8 替代 |
| 28 | `ui/tests/downloads-revamp-t97.test.cjs` | 5 | 绑定旧 `visual-overlay.css` 与 v1 下载页筛选/一键安装 | v2 下载视图筛选、行内安装、队列同源摘要与轮询由 `v2-views-migration` V2-5/V2-6/V2-15 替代 |
| 29 | `ui/tests/playtime-revamp-t102.test.cjs` | 5 | 绑定旧 `visual-overlay.css` 与 v1 游玩时长树图/sparkline | v2 游玩统计指标带、7 日柱图、排行与最近会话由 `v2-views-migration` V2-7 替代；纯计算逻辑仍由保留的 `playtime.test.cjs` 守卫 |
