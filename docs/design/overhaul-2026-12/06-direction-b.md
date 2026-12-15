# v1.5 UI/UX 革新 · 06 第二视觉方向 B「松夜静室 / Grove at Night」概念稿说明（T-108 阶段1）

> 状态：**概念稿交付（只读设计稿 + 说明文档）**，2026-12-16。
> 基线：主工作区 `main@4350a3e`（T-104 已提交）；来源草稿在只读工作树 `.cindy-worktrees/swift-tesla` @ `3f64f5f` 的未跟踪目录 `docs/design/overhaul-2026-12/mockups-b/`。
> 边界：已把草稿原样保全到主工作区 `docs/design/overhaul-2026-12/mockups-b/`（未改原工作树）；为补齐「≥2 个核心页面稿」在同目录新增 `02-settings.html` + `02-settings.png`（沿用 `concept-b.css` 与 `hero-art.js` / `mock-b.js` 的同一套语言，不改 5 个保全文件）。**未改 `ui/**`、`dev/**`、`scripts/**`、`.github/**`；未 commit/push**。
> 与方向 A 的关系：方向 A = `03-design-language.md`（token/组件规范）+ `mockups/`（5 页 HTML + 6 张 PNG）；方向 B = 本文 + `mockups-b/` + `07-motion-spec.md`（组件与动效规范）。两者是并列的第二视觉方向，供总方案 / Human 比较取舍；B 的 token 只存在于设计稿 `concept-b.css`，不写入 `ui/`，也不与方向 A 的 token 混用。
> 命名口径：最终一级导航项、页面标题与设置子分区名称以 `docs/feature-map.md` §1/§3 与总方案为准（详见 `03-design-language.md` §2.6）；草稿里的演示名不作为实现口径。

## 1. 一句话定位与核心差异

**方向 B「松夜静室」= 操作系统级静室工作台**：40px 标题栏 + 232px 左侧竖栏（主导航、实例列表、账户同栏）+ 一张手绘 SVG 月夜松林作为全页唯一大幅主视觉；静止平面不投影，用 4 级紧致表面色阶（`--bg #080d0d → --surface-3 #1a2524`）与 3 档发丝线定层级；列表是单一平面 + 发丝分隔的安静行，不是逐行卡片；主按钮用扁平薄荷实色（无渐变、无外发光）；等宽 overline 小标题与加载器身份色只做点睛。

**与方向 A「林间夜光」的路线差别**：A 是「组件系统先行」的仪表盘式工作台——54px 顶栏 + 横向胶囊导航、Bento/卡片面板、Hero 剪影与径向光晕、渐变主按钮，配套完整的 token 对照表与组件规范（03），偏可立即落地的设计系统；B 是「氛围与桌面质感先行」的静室工作台——OS 标题栏 + 竖排导航、手绘插画 Hero、平面化列表、扁平按钮与紧致色阶，配套本文与 `07-motion-spec.md`，偏视觉方向探索。两者都是纯静态 HTML/CSS + 本地 SVG/JS、零构建、零外链、离线可打开。

## 2. 资产清单与保全核对（`docs/design/overhaul-2026-12/mockups-b/`）

| 文件 | 类型 | 内容 / 页面 | 字节数 | SHA-256 前 16 位 | 来源 |
|---|---|---|---|---|---|
| `01-workbench.html` | 页面 HTML | B-1 实例工作台（1440×900） | 15,806 | `919C3BC7F198F55E` | 草稿原样保全（swift-tesla） |
| `01-workbench.png` | 页面 PNG | B-1 实例工作台成品图，1440×900 | 299,731 | `33833B514D6189B7` | 草稿原样保全（swift-tesla） |
| `concept-b.css` | 样式 / token | 方向 B 全部 token 与组件样式（882 行） | 39,608 | `69283950E175B613` | 草稿原样保全（swift-tesla） |
| `hero-art.js` | 本地脚本 | 自绘 SVG 主视觉「松夜微光 / Grove at Night」（无外链） | 6,120 | `CC6636DE300FF2B6` | 草稿原样保全（swift-tesla） |
| `mock-b.js` | 本地脚本 | 图标助手：优先 `ui/js/icons.js`，设计稿缺的图标自绘补齐 | 4,683 | `C5FC47E1132A7448` | 草稿原样保全（swift-tesla） |
| `02-settings.html` | 页面 HTML | B-2 全局设置（1440×900） | 12,507 | `B28344510A02FE95` | 本卡新增（知微，主工作区） |
| `02-settings.png` | 页面 PNG | B-2 全局设置成品图，1440×900 | 157,058 | `EBD39590DC179C1F` | 本卡新增（知微，主工作区） |

- **草稿保全核对**：5 个保全文件与 `swift-tesla` 源文件逐个 SHA-256 比对 5/5 一致、mismatch=0；原工作树未改动（`git status --short -- docs/design/overhaul-2026-12` 仍为 `?? docs/design/overhaul-2026-12/`，HEAD 仍 `3f64f5f`，源 mtime 02:06:39–02:07:47 未变）。完整哈希与清单见 `docs/evidence/v15/T-108/文件清单与哈希.txt`。
- **尺寸**：两张 PNG 逐张读取 IHDR，均为 1440×900。
- **HTML↔PNG 重渲染核对**（本机 Chrome headless，1440×900，记 `--virtual-time-budget=2000`）：
  - `01-workbench.html` 重渲染 1440×900（299,843 B vs 原 299,731 B），逐像素差异 496 px / 1,296,000 px（0.038%），全部落在 x 804–1015、y 408–435 的分段控件文字区域，最大通道差 15——属文字抗锯齿差异，版式、色块、图标与 SVG 插画一致。原 PNG 未改动。
  - `02-settings.html` 两次渲染 SHA-256 均为 `EBD39590DC179C1F…`，字节级一致；`02-settings.png` 即由该 HTML 生成。
  - 完整日志见 `docs/evidence/v15/T-108/HTML重渲染比对.txt`。

## 3. 核心页面说明

### 3.1 01 实例工作台（草稿保全，方向 B 的主页）

- **外壳**：`.titlebar` 高 40px（`concept-b.css:138-187`：品牌 20px 方块标 + 面包屑「实例工作台 / 松林夜行」+ 窗口按钮 30×26）；`.sidebar` 宽 232px（`:200-360`：命令面板触发器 34px、竖排主导航 7 项各 34px、实例列表 4 行各 34px、底部账户 + 语言/版本）；`.main` 内边距 26px 32px 24px（`:365-372`）。
- **Hero**：`.hero` 高 244px、radius 20px、内描边 `rgba(203,238,226,.06)`（`:547-556`）；背景由 `hero-art.js` 注入的自绘 SVG 构成——满月与光晕、三层远/中/近景松林、松光萤火、月旁金色星芒（仅此一处金色），无任何外链图片。内容最大宽 620px、内边距 26px 32px：等宽 overline「继续游戏」+ 34px/600 实例名「松林夜行」+ meta 行（Minecraft 1.21.4 · Fabric · 42 个 Mod · 上次游玩 昨天 21:40）+ 40px 扁平主按钮「开始游戏」+ 下拉按钮 + 提示文字；右上状态胶囊「已就绪 · 4.0 GB」（`:567-623`）。
- **下半区**：`.lower` 栅格 `minmax(0,1fr) 336px`、gap 20px（`:625`）。
  - 左列：`.sec-head` + `.seg` 加载器筛选（全部 / Fabric / Forge / NeoForge）+ 搜索图标；实例列表是**单一平面** `.plane`（`--surface`，radius 14，`:636`），`.inst` 为 36px 图标块 + 主列 + 尾部动作的三列行，高 64px、行间只用 1px `--hair` 分隔（`:640-697`）；选中行用 `--surface-2` 底 + 左侧 2px 薄荷竖条，加载器身份色只出现在 36px 字块（12% 混底）与 6px 圆点。下方是无外框的「最新消息」两行（`.news-row` 高 38px，日期等宽 11px，`:699-706`）。
  - 右列：游玩概览 `.stat-plane`（等宽大写 overline、28px 等宽大数字 14h 26m、7 列柱图高 46px、底部 KPI 三格）+ 下载队列 `.queue`（进度条高 3px、百分比等宽薄荷色，`:708-746`）。
- **状态与记忆点**：窗口顶部居中悬浮 36px 状态胶囊 `.island`（radius 22、`backdrop-filter: blur(20px) saturate(1.3)`、进度环 18px、68% 下载中，`:494-540`）——是全页唯一常驻玻璃层；“下载队列”在侧栏带计数 2；实例行保留“默认”薄荷胶囊与“3 项更新”金色胶囊。
- **草稿遗留的口径问题（不在保全区修改）**：主按钮下方仍写着草稿的「按住 0.8 秒启动 · 防误触」，与 T-104 体检 H-01（按住在方向 A 草稿中已被判为与 T-103 速度/可逆原则冲突）同源。按保全要求未改 `01-workbench.html`；正式实施时应以 T-105 / 总方案的启动交互契约为准（默认单次点击启动 + 下拉，长按防误触作为可选项）。

### 3.2 02 全局设置（本卡新增核心页，与 01 同一外壳与语言）

- **外壳与 01 完全一致**：同款 40px 标题栏（面包屑「全局设置 / 外观」）、同款 232px 侧栏（主导航激活项切到「全局设置」，保留实例列表与账户底部）、同款 `.island`。顶部胶囊演示另一状态：金色小圆点 + 「有新版本 v1.5.0」+「查看更新」（`udot` / `go`，复用 `concept-b.css:531-540`）。
- **页头**：h1 28px/600「全局设置」+ 13px `--muted` 说明；右侧 `.search-pill`「搜索设置项…」（32px、`--input` 底 + inset `--hair`）。
- **主体**：`.settings-layout` 为 188px 子导航 + 740px 内容两列、gap 40px（`concept-b.css:751`）。左栏 `.subnav` 使用与 `docs/feature-map.md` §3 一致的 9 个分区名（外观、Java 与内存、下载与网络、账号、AI 诊断、更新、存储与清理、运行日志、高级设置；「快捷操作」按 feature-map 为页内独立卡，首屏未展开），每项高 34px、激活项 `--surface-2` 底 + 薄荷图标 + 600 字重；下方 `.subnav-foot` 提示「更改即时生效并保存在本机」与 `v1.5.0 · 9 个子分区`。
- **右栏单列分组卡**（`.settings-content`，gap 22px）：
  1. **外观**（3 行）：主题方案（4 个色点 `.swatch` + 「打开主题工作室」次按钮）；显示状态胶囊（`.switch.on`）；玻璃质感（`.switch.on`）。
  2. **Java 与内存**（3 行）：全局内存上限（184×4px `.slider` + 14px 滑块 + 等宽 `4.0 GB`）；自动内存分配（`.switch.on`）；Java 运行时（等宽 `.input`，宽 246px，`Java 21 · Temurin` + 下拉）；末尾 `.save-note`「已自动保存 · 更改会立即写入本机配置」。
  3. **下载与网络**（2 行）：默认下载源（官方源（Mojang）· 82 ms；「管理下载源」次按钮；按 D1 合规口径明确「不会自动切换镜像源」）；TUN/fake-IP 图片兼容（`.switch` 关态）。
- **视觉与尺寸**：所有分组用 `.group`（`--surface` 底、radius 14px，无阴影，`:775`）+ `.srow`（高 58px 页面级微调，行间 1px `--hair`，`:776-781`）；开关 36×20px（`:786-789`）、滑杆 4px 轨道（`:791-794`）；卡片内不出现带边框的嵌套卡；首屏内容底边约 y≈790，在 1440×900 内完整收口，无截断。
- **与 01 的关系**：复用同一 `concept-b.css`、`hero-art.js`（本页未用 Hero 插画）、`mock-b.js` 与 `ui/js/icons.js`；只在本 HTML 的 `<style>` 内加少量页面级尺寸微调，**未改动任何保全文件**。

## 4. 与方向 A 的差异（逐维度）

| 维度 | 方向 A（`mockups/` + `03-design-language.md`） | 方向 B（`mockups-b/` + 本文 + `07-motion-spec.md`） | 对总方案的含义 |
|---|---|---|---|
| 窗口外壳 | 54px 顶栏：品牌 + 横向胶囊导航 + 灵动岛槽 + 命令触发 + 头像；左侧 236px 实例栏 | 40px 系统式标题栏（品牌 + 面包屑 + 窗口按钮）；232px 左侧竖栏同时容纳命令触发、竖排导航、实例列表、账户与语言 | B 更接近桌面原生工具的心智；A 导航更横向、更像 Web 控制台 |
| 主导航位置 | 顶栏横向 6 个演示项（实例/发现/下载/时长/皮肤/设置），不含新闻 | 侧栏竖排 7 项（实例工作台/发现 Mod/游戏时长/皮肤 3D/新闻/下载队列/全局设置） | 两者都以 feature-map §1 的 7 项为准；B 草稿展示了含「新闻」的 7 项，A 草稿只画了 6 项 |
| 主视觉 | CSS 遮罩剪影 + 径向光晕的多层 Hero，配 3 个 KPI 卡与 Bento 面板 | 1 张手绘 SVG「满月松林」场景（`hero-art.js`，含远山/三层松林/萤火/金色星芒）；整屏仅 `.win::before` 一处极淡天幕光 | A 更系统化可 token 化；B 记忆点更强但依赖自绘插画资产 |
| 层级手段 | `--hair`/`--hair-soft` 描边 + `--shadow-1` 卡片阴影 + 多卡片网格 | 4 级紧致表面色阶（#080d0d → #0f1616 → #141d1c → #1a2524）+ 3 档发丝线（.07/.12/.20）；**静止平面不投影**，投影只给岛与浮层 | B 更安静、少描边；需要主题工作室能派生 2 级表面色 |
| 列表与信息密度 | 卡片化（实例卡、Mod 卡、尺寸卡），半径 14，内边距 16–20 | 单一平面 + 64px 行 + 发丝分隔（`.inst`）；新闻为 38px 行；统计/队列为无投影平面 | B 的列表扫视效率更高；A 的卡片承载更丰富的独立动作 |
| 主按钮 | 44px 渐变（`--accent-hover → --accent`）+ 强调色外发光；卡片级动作用 `--accent-dim` 底 tint | 扁平 `--accent` 实底 + 顶部内高光，无渐变无外发光；尺寸 32px（默认）/ 28px（小）/ 40px（Hero） | B 的主按钮更克制；A 的渐变/光晕更有“展示感” |
| 徽标 / 标签 | 24px 胶囊 + 描边（`--accent-border` 等）+ `--kbd` | 20px `.chip` 纯色底（accent-soft / gold-soft / surface-2），无描边；等宽大写 overline 小标题（字距 .1em） | B 标签更轻，适合低干扰工作台 |
| 加载器识别 | 文本胶囊/列表标签为主 | 身份色只用于 6px 圆点与 36px 字块 12% 混底（Fabric 蓝 / Forge 橙 / NeoForge 紫 / Quilt 粉 / Vanilla 灰），不做大面积填充 | B 的识别更有色彩记忆，但需在主题工作室里补充 5 个 loader token |
| 状态胶囊 / 玻璃 | `glass-elevated` 88% + blur 24（收起胶囊 36px）；01 页 3 处 backdrop-filter | `.island` 36px、radius 22、blur 20 + saturate 1.3、渐变高光 + 双层阴影；页面常驻仅 1 处 backdrop-filter，命令面板 18px 与抽屉 18px 在打开时再计 | B 的玻璃预算更省；浮层玻璃档与 A 相同 |
| 设置页 | 236px 左栏（10 个草稿演示名）+ 4 张卡片（含内嵌行） | 232px 应用侧栏 + 188px 页内子导航（feature-map 9 个规范名）+ 740px 单列 3 个分组卡，首屏完整收口 | B 遵循 feature-map 命名；A 的 04 草稿名需要按 T-104 §2.6 修正后才能落地 |
| 动效规范 | `03-design-language.md` §7（节级别：时长/缓动/允许属性/reduced-motion） | `07-motion-spec.md`（逐组件/逐页的触发、时长、缓动、属性、减动效与低性能降级，18 条） | 两者数值 token 一致（120/200/320ms、同一条 ease-out）；B 补充了逐项降级细则 |
| 资产与落地成本 | 完整 token 对照与稳定选择器映射，可直接转成 UI 任务 | 概念 CSS 原型，部分硬编码 rgba 与设计稿专用 JS（hero-art/mock-b）；落地需并入 token 白名单、把图标并入 `ui/js/icons.js` | A 落地成本更低；B 提供可借鉴的插画/列表/动效思路 |

## 5. Token 摘要与对比度实测（仅说明 B，不替代 `concept-b.css`）

方向 B 的 token 全部定义在 `concept-b.css:12-86`：

- **表面阶梯**：`--bg #080d0d`、`--side #0a1010`、`--surface #0f1616`、`--surface-2 #141d1c`、`--surface-3 #1a2524`、`--input #0a1010`、`--overlay #0e1616`。
- **文字阶梯**：`--fg #f2f7f5`、`--fg-2 #c9d7d2`、`--muted #92a6a0`、`--subtle #7c908a`。
- **强调与语义**：`--accent #4dd8a8`、`--accent-hover #6be5bc`、`--accent-bright #9bf4d6`、`--on-accent #032018`、`--accent-soft rgba(77,216,168,.10)`、`--accent-soft-2 .16`、`--accent-line .34`、`--accent-ring .18`；`--gold #e9d3a0`、`--danger #ff8494`、`--warn #f2bc6b`、`--info #7bc7ff`、`--success #4dd8a8`。
- **描边与遮罩**：`--hair rgba(203,238,226,.07)`、`--hair-2 .12`、`--hair-3 .20`、`--scrim rgba(4,8,8,.62)`。
- **加载器身份色**：`--loader-fabric #6c9eff`、`--loader-forge #e39a6b`、`--loader-neoforge #c084fc`、`--loader-quilt #f0a6ca`、`--loader-vanilla #9aaea8`。
- **圆角 / 阴影 / 动效**：`--r-xs 4 / --r-control 8 / --radius 10 / --r-card 14 / --r-hero 20 / --r-island 22 / --r-pill 999`；`--shadow-1`（仅浮层与抬升态）、`--shadow-2`（浮层）；`--dur-fast 120ms / --dur-base 200ms / --dur-slow 320ms / --ease-out cubic-bezier(.22,.61,.36,1) / --ease-spring cubic-bezier(.2,.9,.2,1.04)`。

**对比度实测**（WCAG 2.x 相对亮度公式，静态计算，前景色 on `--surface #0f1616` / `--surface-3 #1a2524`）：

| 前景 token | on `--surface` | on `--surface-3` | 判定 |
|---|---|---|---|
| `--fg` | 16.92 | 14.54 | 通过 AAA |
| `--fg-2` | 12.33 | 10.60 | 通过 AAA |
| `--muted` | 7.14 | 6.14 | 通过 AA/AAA |
| `--subtle` | 5.42 | 4.66 | 通过 AA（最低 4.66，支持 CSS 注释「全部 ≥ 4.6:1 on --surface-3」） |
| `--accent` | 10.21 | 8.77 | 通过 AA/AAA |
| `--accent-hover` | 11.82 | 10.16 | 通过 AAA |
| `--gold` | 12.46 | 10.71 | 通过 AAA |
| `--danger` | 7.83 | 6.73 | 通过 AA/AAA |
| `--warn` | 10.62 | 9.13 | 通过 AAA |
| `--info` | 9.99 | 8.59 | 通过 AAA |
| `--on-accent` on `--accent` | —（on accent 9.56） | — | 通过 AAA（主按钮文字） |
| `--on-accent` on `--accent-hover` | —（on accent-hover 11.08） | — | 通过 AAA |

> 结论：方向 B 暗色稿的文字/主按钮对比度全部达到 WCAG AA，最低项为 `--subtle` on `--surface-3` = 4.66。**方向 B 没有浅色稿**，浅色可读性未验证。

## 6. 命名与信息架构口径

1. **一级导航**：B 的 01/02 草稿沿用现状的 7 个中文名（实例工作台 / 发现 Mod / 游戏时长 / 皮肤 3D / 新闻 / 下载队列 / 全局设置）；它们只用于演示，最终名称、顺序与路由 id 以 `docs/feature-map.md` §1 与总方案为准（见 `03-design-language.md` §2.6）。
2. **设置子分区**：B 的 `02-settings.html` 已直接采用 `docs/feature-map.md` §3 的 9 个子导航名（外观 / Java 与内存 / 下载与网络 / 账号 / AI 诊断 / 更新 / 存储与清理 / 运行日志 / 高级设置），未采用方向 A 04 草稿里的 10 个演示名，也不另立第二套命名。
3. **未合并导航**：方向 A 的 `02-downloads-discover` 顶栏同时保留「发现」「下载」两个独立项（仅「下载」为当前激活），并未合并为一个导航项；本卡文档不把它描述为已合并，是否合并属于总方案 / T-105 的信息架构决策。
4. **B 不宣称主方向**：本卡只交付第二方向；由总方案与 Human 决定采用、融合或舍弃方向 B 的哪些元素。

## 7. 落地与复用说明（若方向 B 被采用或借鉴）

- **零构建、离线可开**：两个 HTML 只引用同目录 `concept-b.css`、`hero-art.js`、`mock-b.js` 与仓库内 `../../../../ui/js/icons.js`；无 CDN、无外部字体、无网络请求。
- **图标**：`mock-b.js` 先查 `ui/js/icons.js`，缺失时用自绘 SVG（`palette`、`cpu`、`sparkles`、`sliders`、`refresh-cw`、`chevron-down`、`check`、`copy`、`hard-drive`、`wifi`、`monitor`、`arrow-up-right`、`shield-check`、`terminal`）。若落地，应把这些并入 `ui/js/icons.js` 的同一套图标源，不新增第二套图标库。
- **token 落地**（阶段 2）：`concept-b.css` 是设计稿原型，多数颜色写死为十六进制/rgba。若采用 B，需把 `--surface-2/3`、`--loader-*`、`--gold`、`--on-accent`、`--accent-soft/line/ring`、`--hair-3` 等新 token 并入 `ui/css/visual-overlay.css` 的 `:root` 与 `theme-studio.js` 白名单，并把这些色值改为从 8 语义色派生；`hero-art.js` 的 SVG 应转为仓库内静态资源/内联模板；本卡未做此类代码改动。
- **玻璃预算**：页面常驻仅 `.island` 1 处 `backdrop-filter`（blur 20px）；`concept-b.css:802-815` 的命令面板 18px 与 `:845` 的抽屉 18px 仅在打开时计入，单页仍 ≤ 6；落地需补 `@supports not (backdrop-filter)` 与 `html[data-glass="off"]` 纯色回退（A 规范 §6 已给出统一公式）。

## 8. 未验证边界（诚实声明）

1. **仅静态 1440×900 暗色截图**：未启动真实 WebView2，未验证 hover / focus-visible / 键盘导航 / 120%–200% DPI / 小窗口响应式 / 英文界面。
2. **方向 B 只有暗色**：未做浅色主题；对比度结论仅针对暗色实色组合（未覆盖玻璃/半透明叠层与自定义主题）。
3. **只画了 2 个核心页**（实例工作台 + 全局设置）：下载与发现、游玩时长、皮肤、新闻等页面在方向 B 下没有页面稿；`concept-b.css` 里定义了命令面板 `.palette`/`.overlay` 与实例抽屉 `.drawer` 的样式，但本次没有把它们的 HTML/PNG 作为页面稿交付，未做视觉验证。
4. **`01-workbench.html` 保留草稿的「按住 0.8 秒启动」提示**，与 T-104 体检 H-01 / T-103 原则存在口径冲突；按保全要求未改源稿，需在 T-105 / 总方案统一。
5. **HTML↔PNG 重渲染**：`02-settings` 字节级一致；`01-workbench` 有 496 px 的文字抗锯齿差异（分段控件文字区域，最大通道差 15），版面与色块一致；不同字体/浏览器版本下可能有小幅抗锯齿差异，白砚复核时需独立重跑。
6. **主题工作室兼容未验证**：B 的新 token 与加载器身份色未接入 `theme-studio.js` 的派生公式与白名单，落地前需补映射与测试。
