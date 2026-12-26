# UI Feature Map（给 agent / qa 用）

> 用途：任何 agent 改 UI 前先来这里找「用户怎么到达、用哪个稳定选择器、期望看到什么、哪条命令验证」，不要翻代码猜。
> 维护：新增视图/入口时同步补一行；选择器不稳就不要写进来，标 `待补` 并注明原因。
> 验证命令见 `.agents/skills/verify-ui/SKILL.md`；真实 WebView2 验收脚本 `scripts/verify-ui-pages-live.cjs`（已按 `#v2Stage` 自动分流至 v2 七视图）。
>
> **【重要 · t34 入口切换】** 自 Phase 3 阶段一（t34）起，**v2 已成为唯一默认界面**（`ui/index.html` 直接加载 v2 外壳，未设置 `PINEGLOW_UI` 时默认进入 v2；`ui/v2.html` 保留同构别名）。四层旧 CSS（`ui/css/{figma,pineglow,redesign,visual-overlay}.css`，401,706 B）已退役。
> - **现行有效映射**：**§0（v2 默认入口与外壳总表）**、**§18（v2 实例工作台 7 页签）**、**§19（v2 其余 6 视图）**。
> - **历史归档**：下文 **§1–§17 全部已退役**（仅作历史参考与测试迁移溯源，退役/替代映射见 `docs/design/v2-2026-12/12-v1-retirement-mapping.md`）。

## 0. v2 默认入口与外壳总表（`ui/index.html` / `ui/v2.html`，t34 起现行有效）

> 样式表顺序（唯一 4 表，合计 ≤ 76,800 B，零 `backdrop-filter` / 零渐变 / 零 `infinite`）：`v2/v2-tokens.css → v2/v2-shell.css → v2/v2-components.css → v2/v2-views.css`。
> 脚本顺序：`js/icons.js → js/api.js → v2/v2-system-theme.js → v2/v2-workspace-core.js → v2/v2-tabs-common.js → v2/v2-shell.js`（`vendor/three.min.js` 仅在进入 `skins` 视图时懒加载）。
> 回滚方式：`git checkout 1e24795 -- ui/index.html ui/css/ ui/preview-motion.html`（及对应门禁/测试文件）。

| 区域 | 稳定选择器 / 钩子 | 期望 |
|---|---|---|
| 默认入口与外壳 | `#v2Stage`、`.v2-canvas`、`.v2-sidebar`、`.v2-winbar` | 无需 `PINEGLOW_UI`，直接打开 `ui/index.html` 即渲染 v2 精密外壳；`window.__pgV2.nav(id)` / `window.__pgV2.getState()` 可供自动化访问 |
| 一级导航（侧栏 6 项 + 实例列表工作台） | `[data-v2-nav="content"\|"downloads"\|"skins"\|"playtime"\|"news"\|"settings"]`、`.v2-inst-item[data-inst-id]` | `instance`（对应旧 v1 `installations`）由点击侧栏实例项或 `__pgV2.nav('instance')` 切回；激活态 `.is-active`；首屏仅挂载当前视图，其余按访问懒建并切回复用 |
| 面包屑与窗口控制 | `#v2CrumbCurrent`、`#v2ThemeToggle`、`#v2WinMin` / `#v2WinMax` / `#v2WinClose` | `#v2CrumbCurrent` 显示当前视图/实例中文名；外观默认跟随系统（`system`） |
| 懒建浮层（首屏 DOM 不预置） | `#v2PaletteLayer`（`Ctrl+K`）、`#v2Menu`、`#v2StatusDock` / `#v2DockPopover`（运行态创建）、`#v2Toast` | 首次触发时创建并缓存复用同一 DOM 节点；`Esc` 逐层关闭 |
| 真机验收命令 | `node scripts/verify-ui-pages-live.cjs --app <EXE> --out <dir> --json <report.json>` | 不设 `PINEGLOW_UI` 自动检测 `#v2Stage` 进入 `uiMode=v2`，逐一验证 7 视图（`instance/content/downloads/skins/playtime/news/settings`） |

---

> **⚠️ 以下 §1–§17 均为 v1 / v1.5 历史映射，已随 t34 切换默认入口与退役四层旧 CSS 全部【已退役】，不再作为现行 UI 选择器依据。新开发与验收请只看 §0、§18、§19。**

## 1. 一级导航（`.nav-item[data-nav="<id>"]`）【已退役 · t34】

| id | 视图 | 期望激活态 / 容器 | 备注 |
|---|---|---|---|
| `installations` | 实例（默认首页） | `.nav-item.active[data-nav="installations"]`，主区含 Hero / 最近动态 | 启动页 |
| `content` | 资源（Mod / 资源包 / 光影） | `.nav-item.active[data-nav="content"]`，`.content-tab` 或内容列表非空 | 含子页签 |
| `playtime` | 游玩统计 | `.nav-item.active[data-nav="playtime"]`，总览带 `#ptSummary`（`#ptHeroTotal` + 4 个 `[data-pt-kpi]`）、sticky 筛选栏 `.pt-filter-bar`（`[data-pt-range]`、`#ptInstanceFilter`、`#ptResetFilter`）、每日柱图 `#ptTrend`、实例排行 `#ptRanking`、矩形树图 `#ptTreemap` + `#ptTreemapLegend`、最近会话 `#ptSessions` | T-102 游玩时长页革新，详见 §8 |
| `skins` | 皮肤 | `.nav-item.active[data-nav="skins"]`，皮肤预览画布存在 | |
| `news` | 新闻 | `.nav-item.active[data-nav="news"]`，新闻列表/骨架存在 | 依赖网络或 mock |
| `downloads` | 下载 | `.nav-item.active[data-nav="downloads"]`，sticky 筛选栏 `.dl-filter-bar`（`#dlSearchInput`、`[data-vfilter]`、`[data-lfilter]`、`#dlOnlyInstalled`）、版本卡片 `#versionList .version-item`（最新标识 `[data-latest-badge]`、展开一键安装 `[data-oneclick-install]`）与任务队列 `#dlTasks` | 含加载器一览（T-66）与革新筛选/一键安装（T-97） |
| `settings` | 设置 | `.nav-item.active[data-nav="settings"]`，`.settings-subnav` 出现 | 子分区见 §3 |

## 2. 灵动岛（`ui/js/dynamic-island.js`）【已退役 · t34】

| 场景 | 如何触发 | 稳定选择器 | 期望 |
|---|---|---|---|
| 收起态（运行中） | 启动实例后 | `#pgIslandHost .pg-island` / `.pg-island-pill` | 高 36px、胶囊圆角 `--r-pill`、左侧 22px 圆形图标 + 呼吸点 + `游戏中｜MM:SS｜内存` |
| 运行中极简 | 游戏运行中 | `.pg-island[data-minimal="true"]` | 只显示时长与内存，不展开任务 |
| 下载进行中 | 下载任务开始（mock 或真实） | `.pg-island .pg-island-ring` / `.pg-island .pg-island-bar` | 文案含「下载」「%」；展开含任务列表与「全部暂停」 |
| 更新可用 | 有新版提示 | `.pg-island .pg-island-dot.is-update` | 文案含「有新版本」与版本号 |
| 备份 / 恢复 | 触发自动备份或手动恢复 | `.pg-island .pg-island-bar` | 文案含「备份 n/m」或「恢复 n/m」 |
| 一般提示 | `SG.island.notify(...)` 或 toast 镜像 | `.pg-island` | 一行文案，展开有详情 |
| 展开面板 | 点击胶囊 / hover | `.pg-island-ie-head`、`.pg-island-ie-grid`、`.pg-island-ie-actions` | 宽 384px、圆角 `--r-island`（22px）、三格数据（时长/内存/FPS）、底部按钮（打开日志/打开目录/危险色仅「结束进程」） |
| 关闭开关 | 设置 → 外观 → 显示状态胶囊 | `#toggleDynamicIsland` | 关闭后 `#pgIslandHost` 从 DOM 移除、tick 停止、`html[data-pg-island="off"]` 恢复旧 `.dl-pill-wrap` |

测试对应：`ui/tests/dynamic-island.test.cjs`；截图目录 `docs/evidence/T-77-灵动岛-*`。

## 3. 设置子分区（`ui/js/settings.js` 动态渲染）【已退役 · t34】

| 分区 | 子导航选择器 | 内容区选择器 | 期望 |
|---|---|---|---|
| 外观 | `.settings-subnav [data-sub="appearance"]` | `#set-appearance` | 当前主题名、主题工作室入口 `#btnOpenThemeStudio`、状态胶囊开关 `#toggleDynamicIsland`、玻璃质感开关 `#toggleGlass`（`html[data-glass="on"|"off"]`） |
| Java 与内存 | `.settings-subnav [data-sub="java"]` | `#set-java` | 内存滑杆 `#memSlider`、自动内存开关、Java 选择 `#btnJrePath` |
| 下载与网络 | `.settings-subnav [data-sub="download"]` | `#set-download` | TUN/fake-IP 开关、代理配置 `#btnProxy` |
| 账号 | `.settings-subnav [data-sub="account"]` | `#set-account` | 账号卡列表、添加/登录、删除按钮走确认框 |
| AI 诊断 | `.settings-subnav [data-sub="ai"]` | `#set-ai` | AI 诊断开关与提供商管理 `#btnAiManage` |
| 更新 | `.settings-subnav [data-sub="update"]` | `#set-update` | 当前版本、检查更新 `#btnCheckUpdate`、更新信任状态 |
| 存储与清理 | `.settings-subnav [data-sub="storage"]` | `#set-storage` | 占用统计、清理缓存/日志（走确认框） |
| 运行日志 | `.settings-subnav [data-sub="logs"]` | `#set-logs` | 日志查看器入口 `#btnViewLogs`、打开日志目录 `#btnOpenLogs` |
| 高级设置 | `.settings-subnav [data-sub="advanced"]` | `#set-advanced` | 下载源切换 `#btnSourceChange` 等高级项 |
| 快捷操作 | （页内独立卡） | `#set-quick` | 启动后最小化 / 退出关闭 / 自动备份开关弹窗 `#btnQuick` |

## 4. 主题工作室（抽屉）【已退役 · t34】

| 元素 | 选择器 | 期望 |
|---|---|---|
| 抽屉容器 | `#modalHost[data-drawer="true"] .modal` | 玻璃 standard 档（`glass-standard`） |
| 列表/编辑器 | `.theme-card` / 编辑器表单 | 默认卡只读、自定义卡有选中徽记 |
| 8 色编辑器 | 颜色输入 + hex 文本 | 非法值字段级报错、保存按钮禁用 |
| 亮/暗成对模式（T-89） | `#themeModeSingle` / `#themeModePair`、`#themeVariantDark` / `#themeVariantLight` | 切至成对模式后分别编辑暗色/亮色两套 8 语义色并实时预览，卡片提供快速切换 `[data-theme-toggle-variant]` |
| `.pgtheme` 导入导出（T-89） | `#themeBtnImportPkg` / `#themePkgFileInput` / `[data-theme-export]` | 导出下载 `.pgtheme`；导入先校验格式/体积/JSON/色值，失败在 `#themePkgError` 提示且不发请求 |
| 背景图 | 导入按钮 | png/jpg/webp ≤10 MiB，失败有原因 |
| 恢复默认 | 抽屉内按钮 | 覆盖层移除、selectedId 置空、profile 保留 |

## 5. 实例截图管理器（`ui/js/screenshots.js`，T-86）【已退役 · t34】

| 元素 | 选择器 | 期望 |
|---|---|---|
| 入口（实例菜单 / 启动菜单） | `#mScreenshots` / `#lmScreenshots` | 打开右侧抽屉 `#modalHost[data-drawer="true"][data-screenshots="true"]` |
| 工具栏 | `#ssSelectAll`、`#ssBatchDelete`、`#ssOpenDir`、`#ssRefresh` | 全选/取消全选、批量删除走确认框、打开截图目录、刷新 |
| 网格与卡片 | `#ssGrid .ss-card`、`[data-ss-select]`、`[data-ss-open]`、`[data-ss-delete]` | 缩略图（仅本地 API 或 mock 安全 URL）、时间/分辨率/体积、单张打开与删除确认 |
| 空态 / 失败态 | `[data-ss-empty="true"]`、`[data-ss-error="true"]` / `#ssRetry` | 空态附打开目录 CTA；失败态展示错误原因与重试按钮 |

## 6. 实例操作菜单与启动菜单（T-93 稳定选择器与测试钩子）【已退役 · t34】

| 元素 | 稳定选择器 / 钩子 | 期望 |
|---|---|---|
| 工作台触发器（W-05） | `#instMore`（实例菜单）、`#instLaunchMore`（启动菜单） | 点击已 `stopPropagation()` 防止冒泡自关；展开时 `aria-expanded="true"`；旧 home 的 `#btnHomeInstances`/`#launchMore` 随独立首页退休（旧 `#home` hash 自动归位 installations） |
| 实例列表触发器 | `.inst-card[data-inst="<id>"] [data-more="<id>"]` | 同上，锚定打开对应实例菜单 |
| 菜单浮层与面板 | `#instMenuLayer[data-menu-open="true"]`、`.inst-menu-panel[data-menu-kind="instance"\|"launch"][data-menu-inst="<id>"]` | `role="menu"`；关闭或按 `Escape` 后清空 `data-menu-open` |
| 实例菜单动作项 | `[data-menu-action="settings"\|"duplicate"\|"export"\|"export-script"\|"loader"\|"repair"\|"mods"\|"packs"\|"screenshots"\|"diagnose"\|"logs"\|"bisect"\|"recovery"\|"close"\|"delete"]` | 所有项均带稳定 `data-menu-action` 与 `id`（`#mSettings` 等） |
| 程序化测试钩子 | `SG.__test__.openInstanceMenuById(id?)`、`SG.__test__.openInstanceMenu(inst, anchor?)`、`SG.__test__.closeMenuPanel()` | 不传 `id` 时默认取当前选中实例；无锚点时居中打开，供 CDP / 自动化稳定直达 |

## 7. 外部依赖与 Mock 测试口径（T-93）【已退役 · t34，v2 口径见 §18.4 / §19.4】

- **新闻（`news`）**：
  - 真实网络：依赖 Mojang/官方资讯源；离线或网络抖动时按骨架（`.loading-state`）或错误态（`.news-error` / `#newsRetry`）断言，不把公网超时判为前端回归。
  - Mock / 烟雾口径：`file://` / `SG.apiMode === 'mock'` 自动走 `ui/js/api-mock.js`；本地 CDP 烟雾服（`scripts/ui-smoke.mjs`）应拦截 `/api/news` 返回确定性 `{ items: [...], meta: { state: 'ready' | 'empty' | 'error' } }`，再按固定条目或空/错态断言。
- **下载与加载器清单（`downloads`）**：
  - 真实网络：依赖版本清单与各加载器元数据接口；离线时按错误态与重试入口（`.download-retry-btn`）断言，不按远端最新版本号硬编码。
  - Mock / 烟雾口径：单元测试与本地烟雾测试通过 `ui/js/api-mock.js` 或拦截 `/api/versions`、`/api/loaders/*` 注入可控版本与加载器三态（可用/预览/暂无构建），覆盖确定性断言（见 `ui/tests/loader-availability.test.cjs`）。

## 8. 游玩时长分析页（`ui/js/playtime.js`，T-102）【已退役 · t34】

| 区域 | 稳定选择器 | 期望 |
|---|---|---|
| 顶部总览带 | `#ptSummary`、`#ptHeroTotal`、`[data-pt-kpi="week"\|"dailyAvg"\|"longest"\|"streak"]` | 等宽大数字总时长 + 4 张指标卡（本周/日均/最长单次/连续天数），每卡带 `.pt-kpi-spark` 微柱 sparkline |
| Sticky 筛选栏 | `.pt-filter-bar`、`[data-pt-range="week"\|"7"\|"30"\|"month"\|"custom"]`、`#ptFrom`、`#ptTo`、`[data-pt-apply]`、`#ptInstanceFilter`、`[data-pt-clear]`、`#ptResetFilter`、`#ptRangeLabel`、`#ptError` | `position: sticky; top: 0`（无 `backdrop-filter`）；保留既有 120 天 / 起止日期校验；筛选重绘不销毁焦点 |
| 每日时长柱状图 | `#ptDailyCard`、`#ptTrend`、`.pt-bar-col[data-pt-day]`、`.pt-bar-col.is-empty`、`.pt-bar-tooltip` | 空日 `.is-empty` 不画 `.pt-bar`；有数据日悬停/聚焦显示 `.pt-bar-tooltip`（日期/时长/次数），点击可按日筛选 |
| 实例时长排行 | `#ptRankCard`、`#ptRanking`、`[data-pt-pick-instance]`、`.pt-rank-fill[data-pt-palette]`、`[data-pt-open-instance]` | 按时长降序横向进度条（份额 + 等宽时长，主题/accent 派生色），点击筛选实例、右侧按钮直达实例 |
| 时长占比树图 | `#ptChartCard`、`#ptTreemap`、`.pt-tm-tile[data-pt-pick-instance]`、`#ptTreemapLegend`、`#ptReadout` | 复用 `squarify()` 等面积切分 + 图例；点击色块或图例筛选实例 |
| 最近游玩会话 | `#ptSessionsCard`、`#ptSessions`、`.pt-session-row`、`[data-pt-open-instance]`、`[data-pt-more-sessions]` | 展示实例/起止时间/时长并支持跳转实例；空态 `[data-pt-empty="true"]` 附 CTA，加载失败 `[data-pt-error="true"]` 附 `[data-pt-retry]` |

## 9. v1.5 共享组件与通用状态（T-11 / #11）【已退役 · t34】

> 权威实现：`ui/css/visual-overlay.css` §5 共享按钮/输入/卡片/标签/键帽；`ui/css/redesign.css`、`ui/css/pineglow.css`、`ui/css/figma.css` 的状态/骨架规则；状态构建器 `SG.ui.state` / `SG.ui.skeleton`（定义于 `ui/js/icons.js` 末尾，不新增脚本文件、不改 SCRIPT_ORDER）。**既有 §1–§8 的稳定选择器与 data-* 钩子全部保留，不删除、不改名。**

| 组件 | 稳定选择器 / 钩子 | 说明 |
|---|---|---|
| 按钮 | `.btn-pri`、`.btn-launch`、`.btn-sec`、`.btn-tint`、`.btn-ghost`、`.btn-danger-ghost`、`.icon-btn`（旧 `.ui-button`、`.modal-btn`、`.btn-new` 等保留） | `.btn-pri` / `.btn-launch` 为填充主按钮（每屏至多一个）；其余为次要/轻量/幽灵/危险幽灵/图标按钮；禁用态 opacity .42、焦点环 2px accent |
| 表单 | `.pg-input`、`.pg-select`、`.pg-textarea`（旧 `.search-box`、`.modal-input`、`.modal-select`、`.modal-textarea`、`.seg`、`.switch` 保留） | 统一 token 边框/输入底色/焦点环；高 32px、字号 12px；textarea 最小高 76px |
| 卡片 / 列表 / 标签 | `.pg-card`、`.pg-panel`、`.ui-card`、`.set-row`、`.ver-row`、`.pg-list-row`、`.pg-chip`、`.pg-chip--accent`、`.meta-pill`、`.ui-chip`、`.kbd` | 卡片统一 `--surface` + `--hair-soft` + `--shadow-1`；列表行 `.set-row` / `.ver-row` / `.pg-list-row` 为 10×12 内边距 + `--card-2`；标签胶囊高 24px |
| 浮层 | `.toast`（`--z-toast`）、`#modalHost[data-drawer="true"] .modal`、`.modal`、`.modal-box`（`--z-drawer`） | 沿用既有共享模态/抽屉/Toast 与玻璃/不透明回退；不新增 backdrop 声明 |
| 通用状态 | `.pg-state`、`.pg-state-ico`、`.pg-state-body`、`.pg-state-title`、`.pg-state-desc`、`.pg-state-actions`；状态属性 `data-state="loading"` / `data-state="empty"` / `data-state="error"`（旧 `.content-error`、`.empty-state`、`.loading-state`、`.download-source-error`、`.download-tasks-error`、`.news-error-state`、`.pt-empty-box`、`.ss-empty`、`.ss-error` 保留并共用样式） | loading 只显示加载/骨架、不渲染 empty；empty 带 CTA；error 带原因+重试；旧 data-* 钩子（`data-error`、`data-pt-empty/error`、`data-ss-empty/error`、`data-news-*` 等）全部保留 |
| 骨架屏 | `.pg-skeleton`、`.pg-skeleton-card`（旧 `.news-skeleton`、`.news-skeleton-card` 保留） | 复用 news-shimmer 动画；`prefers-reduced-motion` 下由全站规则关闭动画 |
| 状态构建 JS | `SG.ui.state({ kind, title, desc, icon, actions, className, attrs, noIcon })`、`SG.ui.skeleton({ lines, label, attrs })`、`SG.ui.esc(text)` | `kind` 取 loading / empty / error（其它回退 empty）；输出 `.pg-state` + `data-state`；标题/描述自动转义；loading 带 `role="status" aria-busy="true"`，error 带 `role="alert"` |

## 10. v1.5 外壳、导航与命令面板/实例速览（T-12 / #12）【已退役 · t34】

> 默认路由说明（W-05 已实施）：默认入口为单一「实例工作台」`installations`；旧 `#home` hash 与未知 hash 均落到 `installations` 并把 hash 归位为 `#installations`。`home` 仅保留为兼容别名（`VIEWS` 仍 10 键 = 7 个 `data-nav` + `home` 别名 + `worlds`/`servers` 子页；`#view-home` 保留隐藏兼容容器，不再渲染独立首页）。原 home 的首次设置/新闻/快捷动作/下载队列并入工作台；`active` 与 `aria-current` 继续按 `navParentOf` 同源。权威实现：`ui/index.html`、`ui/js/launcher.js`、`ui/js/sidebar-instances.js`、`ui/js/dynamic-island.js`、`ui/css/visual-overlay.css`。

| 区域 | 稳定选择器 / 钩子 | 说明 |
|---|---|---|
| 顶栏 | `#titleBar.title-bar.pg-topbar`（54px，玻璃 subtle） | 品牌区含 `#brandVersion`（不显示实现术语）；7 项 `.nav-item[data-nav]` 横向胶囊顺序同 §1；中间 `.pg-island-slot`；右侧收敛为单个 32×32 菜单按钮 `#btnTopbarMenu.icon-btn`（`aria-haspopup="menu"`、`aria-expanded`、`aria-controls="topbarMenu"`）+ `#btnProfile` + `#btnMinimize/#btnMaximize/#btnClose`。T-13 L-01 收口：旧 `#btnMenu/#btnQuickOpen/#btnSound/#btnRecoverArea/#btnOpenFolder` 不再静态渲染，5 个既有动作改由 `#topbarMenu[role="menu"]` 动态菜单项 `[data-topbar-action="palette|collapse|sound|recover|folder"]` 承载（菜单 DOM 仅打开时创建；↑↓/Home/End、Esc 关闭且焦点归 `#btnTopbarMenu`） |
| 侧栏 Rail | `#sidebar.pg-side`（236px 默认，`#sidebarSplitter` 可拖） | `#sidebarInstSearch`、`#sidebarInstSeg`、`#sidebarInstList`（每项 `.side-inst-row` 内 `.inst[data-inst-id]` + 新增 `.side-inst-inspect[data-inspect-id]` 速览入口）、`#btnSidebarAdd`、`.sidebar-footer.rail-foot` 环境摘要卡（`#crumbInst` 当前实例/空态 `shell.noInstance`、`#crumbEnv` 加载器·版本、`#railJava` Java 版本·vendor、`#railMem` 自动/固定内存、`#railMemBar` 内存条、`#shellVersion`、`#btnLangZh/#btnLangEn`）；`#btnProfile` 已移至顶栏（id 不变） |
| 导航状态 | `.nav-item.active[data-nav="<id>"]`、`.nav-item[aria-current="page"]` | `goTo`/`updateShell` 统一用 `navParentOf(nav)`：`home` 别名与 `worlds`/`servers` 归属 `installations`；默认/`#home`/未知 hash 均落到 `installations` 并写回 `#installations`；`view-home` 保持隐藏（W-05） |
| 命令入口 | `#btnTopbarMenu` → 菜单项 `[data-topbar-action="palette"]`（旧 `#btnQuickOpen` 已退休，路径变更见 T-13 L-01）或全局 `Ctrl+K` | 菜单项或 Ctrl+K 打开/关闭命令面板；菜单项执行前先关闭菜单并把焦点归还触发按钮，面板关闭后焦点回 `#btnTopbarMenu`；Alt+1..7 直达 7 个一级视图（浮层打开时不触发） |
| 命令面板 | `#pgPaletteLayer`（`.pg-palette-layer`，z-index `--z-palette`）、`#pgPalette.pg-palette`（560px，glass-standard，打开 200ms / 关闭 120ms，reduced-motion 即时）、`#pgPaletteInput`（`role="combobox"`、`aria-controls="pgPaletteList"`、`aria-activedescendant`）、`#pgPaletteList`（`role="listbox"`）、`.cmd-row[role="option"][data-pal-index]`、`.cmd-group`、`.cmd-foot` | 条目来自统一注册表/视图表/设置表：7 个一级视图（快捷键 Alt+1..7）+ 最近实例（按 `lastPlayedTs` 降序取前 5）+ 15 个实例动作 + 10 个设置子分区；↑↓ 选中（跳过禁用项）、Enter 执行、Tab 预览当前实例（打开实例速览）、Esc 关闭；焦点回触发元素；空结果显示 `.cmd-empty`；与抽屉互斥（抽屉/模态打开时拒绝打开，打开模态前先关闭面板） |
| 实例速览抽屉 | `#modalHost[data-drawer="true"][data-inspector="true"] .modal.pg-inspector`（408px，glass-standard，z-index `--z-drawer`）、`#inspectorTitle`、`#inspectorClose`、`#inspectorSave`（`data-menu-action="settings"`）、`#inspectorDelete`（`data-menu-action="delete"`）、`[data-inspector-action]`（8 个既有动作：settings/logs/screenshots/mods/packs/diagnose/bisect/recovery）、`#inspectorUpdateAlert/#inspectorViewMods` | 头部徽标/实例名/版本·加载器·内存/状态胶囊；主体实例信息 + 快捷操作；底部左危险幽灵（删除实例，走既有确认与移除语义）、右唯一主按钮「保存实例配置」（打开实例设置）；只用现有动作，不实现伪「移出列表」；可经侧栏 `.side-inst-inspect` 或命令面板 Tab 打开；Esc/关闭焦点回触发元素；模态 trap 沿用 `launcher.js` 通用 modal 契约 |
| 动作注册表 | `INSTANCE_ACTIONS`（15 项：`settings/duplicate/export/export-script/loader/repair/mods/packs/screenshots/diagnose/logs/bisect/recovery/close/delete`） | 菜单、命令面板、实例速览共用同一份 `menuId`/`key`/`icon`/禁用条件/`run`；15 个 `data-menu-action` 与 `#mSettings` 等 id 不变；在线账号仍禁用导出启动脚本并显示原因 |
| 灵动岛 | `#pgIslandHost pg-island` 全既有选择器不变；`.pg-island-host.is-expanded/.is-pinned` | 顶栏下方 `top:9px` 对齐 54px 顶栏；展开/钉住态切到 `--z-island-pinned`；`button.pg-island-pill` 具备可访问名称 `island.ariaLabel`（中英）；5 场景与隐藏暂停行为不变 |
| 测试钩子 | `SG.openPalette()` / `SG.closePalette()` / `SG.openInspector(instOrId)`；`SG.__test__.openPalette`、`closePalette`、`openInspector`、`isPaletteOpen()`、`getPaletteEntries()`、`INSTANCE_ACTIONS` | 供 node 行为测试与 CDP/烟雾脚本稳定驱动；新增测试 `ui/tests/v15-shell-palette-inspector.test.cjs`（已登记 `scripts/test-inventory.txt`）；#30 收口新增 `SG.topbarMenu` 测试钩子与 `ui/tests/v15-t13-closure.test.cjs` |

## 11. 实例工作台（installations，批次 A / #14）【已退役 · t34】

> W-05 已实施：默认路由为 `installations`；原 home 承载的首次设置、新闻、快捷动作、下载队列已并入本工作台，旧 `#home` 深链可用并自动归位到 `installations`。`view-home` 仅保留隐藏兼容容器（不再作为独立入口/页面注册）。7 个 `data-nav`、`VIEWS` 10 键（7 一级 + `home` 别名 + `worlds`/`servers`）与既有 §1–§10 稳定选择器（除随旧首页退休的 home 专用触发器）保持。

| 区域 | 稳定选择器 / 钩子 | 说明 |
|---|---|---|
| 工作台与 Hero | `.inst-workbench`、`.inst-hero`、`#instHeroTitle`、`#instHeroPath`、`.inst-hero-note`、`#instHeroEyebrow`（`instWorkspace.*` i18n） | 54px 顶栏下 236px 实例栏；Hero 含 `.pg-hero-scene` 三层场景、状态 eyebrow、累计游玩悬浮卡；选中实例来自 `STATE.instances` + `selectedInstanceId` |
| Hero 操作与启动 | `#instBtnPlay.btn-launch`（单次点击启动/运行中结束）、`#instLaunchMore`（启动菜单锚点）、`#instMore`（实例菜单锚点）、`#instOpenDir`、`#instDetails` | 单次 click 走 `doLaunch`（prelaunchCheck → launch），不使用长按；`#instLaunchMore` 复用 `#instMenuLayer[data-menu-kind="launch"]`（含 `#lmScreenshots` 等）；`#instDetails` 打开实例速览 |
| 启动反馈 | `#instLaunchFeedback[data-state="ready"|"busy"|"warn"|"error"|"running"]`、`#instLaunchState` | `role="status" aria-live="polite"`；检查中/启动中/已发送/运行中/检查未通过/失败均更新；由 `doLaunch`/`doStopGame`/`refreshPlayButton` 驱动，不阻塞主按钮 |
| 实例菜单/启动菜单快捷键 | 实例菜单项 `#mSettings` 等保留 `data-menu-key` + `.kbd`；启动菜单 `#lmCheck/#lmSettings/#lmLogs/#lmScreenshots/#lmFolder` | 单字符键触发对应安全动作（实例菜单 S/D/E/X/L/F/M/P/C/A/G/B/R；启动菜单 C/S/L/P/O）；`Esc` 关闭；删除不绑定单键 |
| 工作台分区页签 | `.inst-workspace-tabs [data-inst-tab="overview"|"worlds"|"servers"|"content"|"files"|"isettings"]`、`[data-subtab="worlds"|"servers"]`、`[data-subtab-count]` | 概览为当前页；存档/服务器跳 `worlds`/`servers` 子页；原「首页总览」独立 home 页签已在 W-05 移除（旧 `#home` hash 归位本工作台） |
| KPI（已有数据源） | `.inst-kpis`、`.inst-kpi`、`#instKpiWeek`/`#instKpiWeekSub`、`#instKpiMods`/`#instKpiModsSub`、`#instKpiSaves`/`#instKpiSavesSub` | 本周游玩来自 `/api/stats` 的 `sessions`（无会话显示「本周暂无记录」）；模组数来自实例字段 + `getModUpdates` 候选数；存档与备份来自 `savesCount`/`autoBackupOnExit`；不新增后端 |
| 最近动态 | `#instRecentList`、`.inst-recent-row`、`#instRecentModsTitle`/`#instRecentModsSub`/`#instRecentModsBtn`、`[data-inst-act="details"|"mods"|"saves"]`、`#instRecentTasks` | 会话/Mod 更新/存档三行；Mod 行异步刷新；点击按钮分别打开实例速览/Mod 管理（有更新时 autoCheck）/存档页；`#instRecentTasks` 跳下载页 |
| 社区精选动态 | `#instNewsList`、`.inst-news-row[data-inst-news]`、`[data-inst-news-retry]`、`#instNewsMore` | 复用 `SG.news` 数据与链接二次校验；空/错态用 `.pg-state` + 重试；`#instNewsMore` 跳新闻页 |
| W-05 合并后的 home 内容 | 空实例：onboarding（`#btnOnboardingInstall`、`#btnOnboardingTakeover`、`#btnOnboardingManual`）+ `#btnNewInstall`/`#btnAddExisting`/`#importFileInput`/`#importPickBtn`/`#importFileStatus`；有实例：`#instBtnPlay`（原启动/继续）、`#instNewsList`（原新闻区块）、`#homeDownloadQueue`（原下载队列，挂在最近动态面板内，无活跃任务时隐藏）、`#instRecentTasks`（查看任务队列入口） | 首次设置、新闻、快捷动作、下载队列并入工作台；`view-home` 仅保留隐藏兼容容器，`#home` hash 自动归位 installations 并写回 `#installations` |
| 全部实例 | `#instList`（首屏下按需渲染：IntersectionObserver 进入前不建卡；不支持 IO 的环境立即渲染）、`.inst-card[data-inst] [data-more]`（保留）、`[data-play]`/`[data-mods]`/`[data-folder]`、`[data-instance-updates]`、`#btnAddExisting`、`#btnNewInstall`、`#importFileInput`、`#importPickBtn`、`#importFileStatus` | 保留既有 `.inst-card` 触发器与 15 个 `data-menu-action`、导入/从已有目录添加/新建能力；卡片播放为次要按钮，整屏仅 Hero 一个填充主按钮；点击卡片切换当前实例并重绘 Hero |
| 三态 | loading：`.inst-workbench .pg-state[data-state="loading"]` + `.pg-skeleton`；empty（无实例）：`renderOnboarding()`（`.new-home.onboarding-home` + onboarding 步骤/CTA + `#btnNewInstall`/`#btnAddExisting`/`#importPickBtn`，不渲染 Hero）；error：`.pg-state[data-state="error"]` + `[data-inst-retry]`/`[data-inst-go-settings]` | W-05 后空默认工作台复用原 home 首次设置，同时保留安装/接管/导入 CTA；错误态不变 |
| 侧栏搜索 | 仅 `#sidebarInstSearch`（保留 §10） | 新工作台不再渲染主区第二搜索框 `#instanceSearch`；列表实例卡在「全部实例」区 |
| 测试 | `ui/tests/v15-batch-a-installations.test.cjs`（已登记 inventory） | 覆盖静态契约/i18n/渲染/单次启动/菜单快捷键标记/三态/数据刷新/卡片切换；现有 `goal-core-flow`、`instance-removal` 等回归保持 |
## 12. 下载与发现批次 B（downloads / content，T-15 / #15）【已退役 · t34】

> 批次 B 改造：downloads 左侧 236px 队列栏 + 右侧主列（筛选/版本行/推荐 Mod）；content 页头/筛选条/3 列内容卡/三态。**§1–§11 既有稳定选择器与 data-* 钩子全部保留，不删除、不改名。** 导航显示名统一：`nav.downloads` 中英改为「下载 / Downloads」（H1 与导航同名）；`nav.content` 仍为「发现 Mod / Content」，H1 同名。筛选组 UI 颜色/分隔变化不改变 data-* 语义。

| 区域 | 稳定选择器 / 钩子 | 说明 |
|---|---|---|
| downloads 页面与左栏 | `.downloads-view`、`.downloads-head`、`#downloadsSubtitle`、`.dl-layout`、`.dl-rail`、`.dl-rail-card`、`.dl-queue-card`、`[data-dl-queue-count]`、`#dlSourceCard`、`[data-dl-source-name]`、`#dlCachedCard`、`[data-dl-cached-count]`、`[data-dl-cached-empty]`、`#dlTasks` | 左侧 236px sticky 队列栏：下载任务/当前下载源/已缓存版本；任务与版本加载后同步计数与缓存列表；`#dlTasks` 仍在队列栏内 |
| downloads 筛选条 | `.dl-filter-bar` / `#dlFilterBar`、`.dl-filter-label`、`#dlSearchInput`、`#dlSearchClear`、`.filters.seg`、`[data-vfilter="release"\|"snapshot"\|"rc"\|"preview"\|"all"]`、`[data-lfilter="all"\|"fabric"\|"forge"\|"neoforge"\|"quilt"\|"optifine"]`、`.loader-chip`、`#dlOnlyInstalled`、`[data-dl-result-count]`、`[data-dl-probe-status]` | sticky top:0、无 backdrop-filter；组标签「版本类型/加载器」；每组仅一个 active；搜索重绘不重建筛选条（焦点保留）；`preview` 为新增独立频道（`rc` 只匹配候选版） |
| downloads 版本行与加载器 | `#versionList .version-item[data-version-id][data-channel]`、`.version-row`、`.version-type`、`[data-latest-badge]`、`[data-installed-badge]`、`.loader-avail-badge[data-loader][data-status]`、`[data-loader-check]`（`aria-expanded`/`aria-controls`）、`[data-loader-panel]`、`.loader-avail-card[data-loader-card][data-status]`、`[data-pick-loader]`、`[data-loader-refresh]`、`.version-dl-btn`（次要按钮）/ `.version-dl-btn.installed`、`[data-dlver]`、`[data-delver]`、`.dl-row-delete` | 行 grid `220px minmax(0,1fr) auto`；加载器状态胶囊：可用 accent / 预览 warn / 暂无 neutral / 错误 danger；行内紧凑，构建号仍在 DOM 与展开面板；危险动作改中性图标按钮；仅展开安装 CTA 为页面主按钮 |
| downloads 一键安装 | `[data-oneclick-bar]`、`.dl-oneclick-cta.btn-pri`、`[data-oneclick-loader]`、`[data-oneclick-loader-ver]`、`[data-oneclick-install]`、`[data-oneclick-cancel]`、`[data-oneclick-retry-loader]`、`[data-oneclick-stage="done"\|"error-download"\|"error-create"\|"error-loader"\|"cancelled"]`、`[data-oneclick-goto]` | 保留 T-97 三阶段/防半成品语义；完成态/错误态动作使用 `.btn-tint`，页面填充主按钮仍仅安装 CTA；OptiFine 仍不提供自动安装按钮 |
| downloads 推荐 Mod | `#dlRecommend`、`.dl-recommend`、`.dl-recommend-title`、`.dl-recommend-more`、`[data-dl-recommend-more]`、`.dl-recommend-grid`、`.dl-rec-card`、`.dl-recommend-grid .mod-install` | 右侧主列底部「适配当前实例的热门模组」3 卡（复用 `SG.api.searchContent` + `SG.content` 推荐卡，安装走既有 `bindContentInstalls`）；「查看全部」跳 content；加载/空/错误时按态显示 loading 或隐藏 |
| downloads 三态 | `#versionList .download-source-error[data-error="1"]`、`#versionList .pg-state[data-state="empty"]`（`[data-empty="filter"]` / `[data-empty="source"]`）、`[data-dl-retry]`、`[data-dl-tasks-retry]`、`#dlTasks .download-tasks-error[data-tasks-error="1"]`、`#dlTasks .pg-state[data-state="empty"]`（`[data-empty="tasks"]`）、`[data-offline-banner]` | 加载只显示 loading-state；成功空数组才显示空态；错误给原因+技术详情+重试；带本地版本时保留离线提示与行；任务空/错误不伪装成功 |
| content 页头与筛选条 | `.content-view.content-view-v15`、`.content-page-head`、`.content-head-main`、`h1.page-title.content-library-title`、`#contentSubtitle`、`.content-head-tools`、`.content-source-label`、`#contentSourceSwitch .source-btn[data-source="modrinth"\|"curseforge"]`（`aria-pressed`）、`.content-filter-bar.dl-filter-bar` / `#contentFilterBar`、`.content-filter-row`、`.content-search-wrap #contentSearch`、`.content-tabs.content-tab .filter[data-cat="mod"\|"modpack"\|"shader"\|"resourcepack"]`、`.content-loader-chips .loader-chip[data-clfilter="auto"\|"all"\|"fabric"\|"forge"\|"neoforge"\|"quilt"]`、`.content-filter-hint` / `.content-filter-warn` | H1 与导航同名；H1+副标题 + 来源分段；单搜索 + 分类 seg + 加载器 chips 集中 sticky 筛选条；组标签 11/600 muted，每组仅一个 active；加载器筛选默认 `auto` 沿用当前实例版本/加载器（状态不可用时隐藏加载器组）；重复实例信息仅保留 `.visually-hidden` 兼容态 |
| content 卡片与标签 | `#contentGrid.content-grid.mod-grid`、`.mod-card[data-source][data-category][data-icon-state]`、`.mod-icon`、`.mod-icon-placeholder`、`.content-icon-img`、`.mod-body`、`.mod-top`、`.mod-name`、`.mod-author`、`.mod-desc`、`.mod-meta`、`.mod-dl`、`.mod-badge`、`.mod-install` | 3 列网格（gap 12）；44px 本地图标/首字母占位（不再统一立方体）；2 行描述、下载量、版本/加载器标签（加载器名大小写归一，最多 4 枚）；`.mod-install` 保留旧类钩子但视觉为 28px tint（accent-dim/accent-border/accent-t），无绿色批量安装按钮 |
| content 三态与 CTA | `#contentGrid .pg-state[data-state="empty"]` / `.content-empty-state`、`[data-content-empty-action="clear-search"\|"downloads"\|"source-modrinth"\|"refresh"]`、`.content-error[data-error="1"][data-state="error"]`、`[data-retry-btn]`、`[data-content-error-action="settings"]`、`.content-loading-wrap .loading-state`、`#contentGrid .loading-state` | 空态跨整行，主 CTA `.btn-tint` + 次 CTA `.btn-sec`（热门空态：去下载/刷新；搜索空态：清空搜索/去下载；CurseForge 需要关键词：切回 Modrinth/去下载）；error 保留旧 `.content-error` 钩子并增加设置出口；loading 时无空态节点；筛选重绘不重建筛选条（焦点保留） |
| 文案 i18n | `nav.downloads`、`dl.versionType`、`dl.loaderLabel`、`dl.preview`、`dl.railAria`、`dl.sourceRailTitle`、`dl.sourceRailNote`、`dl.cachedRailTitle`、`dl.cachedRailCount`、`dl.cachedRailEmpty`、`dl.queueCount`、`dl.recommendTitle`、`dl.recommendMore`、`content.sourceLabel`、`content.categoryLabel`、`content.loaderLabel`、`content.loaderAuto`、`content.loaderAll`、`content.filterAria`、`content.emptyTitle`、`content.emptyPopularTitle`、`content.emptyFilteredTitle`、`content.ctaDownloads`、`content.ctaClearSearch`、`content.ctaModrinth`、`content.refresh`、`content.goSettings`、`content.resultCount` | 中英同步在 `ui/js/i18n.js`；旧 key 全部保留（`dl.rc` 文案调整为「候选版/RC」，`dl.preview` 新增） |
| 测试 | `ui/tests/v15-batch-b-downloads-content.test.cjs`（已登记 inventory） | 覆盖下载页结构/分组/预览筛选/动作层级/一键安装、推荐 Mod、content 页头/筛选/卡片占位/加载器筛选/焦点与节点保留、空态 CTA 行为、三态与错误重试、CSS/i18n/feature-map 契约；既有 T-97、T-66、content-icon、launcher-v4/v5、CV-06 等回归保持 |

## 13. 游玩统计与皮肤（批次 C / #16）【已退役 · t34】

> **W-01/W-02 状态机读**：3D 三件套懒加载因 #16/#19 已实际采用；脚本顺序守卫按「只强化」更新为 eager+lazy 双清单，资源闭包门继续 PASS；W-01/W-02 仍**待 Human 追认/批准**，不写成已获批。§8 全部 playtime 稳定选择器与 `.skins-*` 既有 ID 保留。

| 区域 | 稳定选择器 / 钩子 | 说明 |
|---|---|---|
| playtime 筛选先于结果 | `.pt-filter-bar`（sticky、无 backdrop）、`[data-pt-range]`、`#ptFrom`/`#ptTo`、`[data-pt-apply]`、`#ptInstanceFilter`、`[data-pt-clear]`、`#ptResetFilter`、`#ptRangeLabel`、`#ptError` | 筛选条移动到 `#ptSummary` 之前；120 天/日期校验不变；重绘不替换筛选条 DOM；loading 态可见骨架（`goTo` 分支） |
| playtime 总览带 | `#ptSummary`（310px + repeat(4,minmax(0,1fr))）、`#ptHeroTotal`、4×`[data-pt-kpi="week|dailyAvg|longest|streak"]`、4×`.pt-kpi-spark`、`.pt-hero-sub` | 五卡一排；主数值 mono/tabular-nums；说明句统一中文单位；`#ptSummary` 仍含全部旧子节点 |
| playtime 主/下排布局 | `.pt-main-grid`（1.4fr/1fr，`#ptDailyCard`/`#ptTrend` + `#ptRankCard`/`#ptRanking`）、`.pt-bottom-grid`（1.05fr/1.25fr，`#ptChartCard`/`#ptTreemap`/`#ptTreemapLegend`/`#ptReadout` + `#ptSessionsCard`/`#ptSessions`）、`[data-pt-more-sessions]` | 六块在 1440×900 首屏收口（首屏区块底边 ≤846px）；默认展示 3 条最近会话，可展开更多 |
| playtime 排行跳转 | `[data-pt-pick-instance]`（行主体筛选）、`[data-pt-open-instance]`（`.pt-icon-jump.pt-jump-label` 文字次级按钮「前往实例」） | 两个可点目标语义分离；保留旧 class 与 data-* |
| playtime 三态 | 空态：`#ptSessions [data-pt-empty="true"]` 内含 `.pg-state[data-state="empty"]` + `[data-pt-reset]`/`[data-pt-go-instances]`；错误态：`[data-pt-error="true"]` 内 `.content-error[data-state="error"]` + `.pg-state[data-state="error"]` + `[data-pt-retry]` | 保留旧 class 字面与 data-* 钩子；loading 不闪空态 |
| skins 布局 | `.skins-view`（预览+右栏两列）、`.skin-preview-panel`、`#previewCanvas`、`#skin3dContainer`、`#skin2dFallback`、`#skinFallbackMessage`、`#skinFallbackArt`、`#btnSkinReset`、`#btnSkinRotate`、`#btnSkinLogin` | 画布高度收敛；底部按钮/下一分区首屏完整；无内容/加载中时控制按钮禁用 |
| skins 模型去重 | `.skin-model-segment [data-skin-model="classic|slim"]`、`#skinModelSelect`（hidden）、`#skinHeaderModel`（画布下方唯一只读说明） | 顶栏只读胶囊已移除；可切换控件只保留右栏一处 |
| skins 空态 | `#skinsGrid[hidden]`（空时隐藏，状态移出网格）+ `.pg-state.pg-state--empty.skin-empty[data-state="empty"]` + 内 `[data-skin-pick]`/`[data-skin-browse]` | 空态跨整行；`#btnBrowseSkin` 独立保留并完整可见；`#btnApplyLocalSkin` 无本地文件时禁用 |
| skins 加载/回退 | `#skin3dLoading[data-state="loading"]`（role=status aria-busy）、`#skin2dFallback[data-state="error"]` + `.skin-fallback-title` + `.skin-fallback-actions`（`[data-skin-3d-retry]` 重试、`[data-skin-pick]` 选本地、`#btnSkinLogin` 登录/切换账户） | 进入 skins 才动态加载 3D；脚本失败/WebGL 不可用/纹理不可用统一回退并给原因与就地 CTA；重试会重建 viewer |
| O1 懒加载资源登记 | `LAZY_SCRIPTS`（`ui/tests/helpers/ui-script-order.cjs`）：`vendor/three.min.js` → `js/skin3d-core.js` → `js/skin3d.js`；`<meta name="pineglow-lazy-three" data-src="vendor/three.min.js">`、`skin3d-core`、`skin3d` 三条登记供资源闭包门扫描；`SG.skins.ensure3DLoaded()` | index.html/SCRIPT_ORDER 不再 eager 引用三者；进入 skins 时按 three→core→skin3d 动态注入并缓存 Promise，成功后重复进入不重复加载，失败清缓存可重试；冷启首屏不请求三者；`skinThumb` 无 URL 时以 colors 渲染 steve 占位 |
| 测试 | `ui/tests/v15-batch-c-playtime-skins.test.cjs`（已登记 inventory）；`ui/tests/ui-script-order.test.cjs` 更新为 eager+lazy 双清单（保留/强化依赖顺序断言） | playtime 布局/首屏/格式化/三态/焦点，skins 空态/回退/懒加载成功与失败重试、模型单一入口；闭包门由 `data-src` 覆盖懒加载资源 |


## 14. 全局设置与新闻（批次 D / #17）【已退役 · t34】

> 批次 D：settings 左 236px 子导航 + 右 780px 单列聚焦面板；news 唯一 H1「新闻」+ 3 列卡片 + 派生封面 + 三态。§3 设置子分区/控件 ID 与 §7 新闻钩子全部保留。本小节同时把 #16 误插到 §12 前的 §13 移回 §12 之后（内容未改）。

| 区域 | 稳定选择器 / 钩子 | 说明 |
|---|---|---|
| settings 双栏布局 | `.settings-view.settings-view-v15`、`.settings-shell`（236px minmax(0,1fr)）、`.settings-side`（sticky 左栏）、`.settings-search #settingsSearch`（32px 单行，全页唯一）、`.settings-subnav`、`.set-nav-item` / `.subnav-item`、`.set-nav-ico`、`.set-nav-label`、`.settings-main`（限宽 780px）、`.settings-panel-head`、`.settings-sections` | 移除旧横排标签与双列 `.settings-grid`；搜索框移入左栏顶部；左栏 z-index var(--z-filter) |
| settings 子分区与聚焦 | `.settings-subnav [data-sub="appearance"\|"java"\|"download"\|"account"\|"ai"\|"update"\|"storage"\|"logs"\|"advanced"]`、`data-settings-jump="set-<sub>"`、`[aria-current="page"]`、`#set-appearance`、`#set-java`、`#set-download`、`#set-account`、`#set-ai`、`#set-update`、`#set-storage`、`#set-logs`、`#set-advanced`、`#set-quick`、`.settings-section[hidden]` | 9 个 data-sub + 独立常驻的 #set-quick；名称/顺序：外观、Java 与内存、下载与网络、账号、AI 诊断、更新、存储与清理、运行日志、高级设置；点击只展示当前分区；搜索跨分区命中行，清空回当前分区；重渲染保持子分区、焦点、滚动 |
| settings 视觉与控件 | `.settings-section`、`.settings-section .section-heading`（14/600 正体）、`.settings-view .setting-row`（padding 15px 20px + 发丝线）、`.settings-view .toggle`（40×22）、`.slider-wrap` / `#memSlider`（原生 range）、`.setting-btn`、`.settings-search-empty` | 保留 `#btnOpenThemeStudio`、`#toggleDynamicIsland`、`#toggleGlass`、`#memSlider`、`#btnJrePath`、`#btnProxy`、`#btnAiManage`、`#btnCheckUpdate`、`#btnViewLogs`、`#btnOpenLogs`、`#btnSourceChange`、`#btnQuick` 等全部既有 ID 与确认框语义 |
| settings 重渲染 | `rerenderInPlace()`（`SG.settings.rerenderInPlace`） | 保存/语言切换/清理缓存触发整页重渲染时记录活动元素（id / data-toggle / data-sub）与 `#contentPanel.scrollTop` 并在重渲染后恢复；当前子分区由模块状态保持 |
| news 页头与布局 | `.content-view.news-view.news-view-v15`、`.news-page-head`、`.news-head-main`、`.news-page-title`（唯一 h1，28/600，与导航同名「新闻」）、`.news-page-sub`、`.news-refresh-btn` / `#newsRefresh`、`#newsViewContent`、`.news-full-list`、`.news-full-card` | 移除 `.news-library-title` 20px 二标题与「官方动态」；3 列网格 gap 12；单卡 max-height 400、媒体区 128px（≤160）；首屏两行卡完整（1440×900 底边 ≤880px） |
| news 卡片与封面 | `.news-full-art`、`--cover-from` / `--cover-to`、`.news-full-body`、`.news-meta-row`、`.news-cat`、`.news-date`、`.news-full-title`（16/600）、`.news-full-desc`（13 muted）、`.news-details.btn-tint` | 无图卡移除统一 `MINECRAFT NEWS` 占位，按分类/序号从 token 派生微渐变；保留 `data-news-art-id`、`SG.api.getNewsImage` 图片 ID 路径、`data-link-ok`/`data-link-id` 与详情弹窗按钮语义 |
| news 三态与状态行 | `.news-meta`（12px 单行）、`.news-banner`（`[data-news-banner="cached"]`）、`#newsViewContent .empty-state[data-news-state="empty"]`、`.news-empty-desc`、`.state-actions`、`#newsRetry[data-news-retry="1"]`、`#newsViewContent .content-error.news-error-state[data-news-state="error"]`、`.news-skeleton[data-news-skeleton="1"]` | 骨架阶段无空态/错态；空态含标题 + 说明 + .btn-tint 刷新 CTA；错误态含原因 + .btn-tint 重试 + role=alert；旧类/属性/data-news-state/data-news-verified 与重试入口保留 |
| 文案 i18n | `set.subtitle`、`set.appearanceSection`、`set.javaSection`、`set.downloadSection`、`set.accountSection`、`news.viewDetails`、`news.emptyDesc` | 中英同步；settings 分区 key 的值改为无斜杠正体名称（key 未改）；其余沿用既有 key |
| 测试 | `ui/tests/v15-batch-d-settings-news.test.cjs`（已登记 inventory） | settings 双栏/搜索/分区/焦点滚动保持/控件 ID；news H1/3 列/派生封面/空错态 CTA/旧钩子；CSS/i18n/feature-map 契约 |

## 15. 交互与前端架构重构（#18 / T-105 P0/P1 收口）【已退役 · t34】

> **W-05 状态**：已实施（#28）——默认 `installations`，`home` 作为旧 hash 别名归位；`VIEWS` 仍 10 键（7 一级 + home 别名 + worlds/servers）；`view-home` 仅保留隐藏兼容容器；路由/导航/命令面板/守卫已按新 IA 同步（详见 §16）。**W-01/W-02**：O1 懒加载已于 #16 实际采用，待 Human 追认/批准。**P1-5** 归 #19；**选中实例持久化**（IA-05）已于 **v1.5.1（BUG-04）** 实施：后端 `POST /api/config` 接受并校验 `selectedInstanceId`（仅接受现有实例的精确 id，非法/不存在返回 400 且不改其它字段、不落盘），UI 切换实例时经 `persistSelectedInstance` 后台串行持久化（失败只 toast、不回滚本地当前会话选择），并保留服务端回读且不因回读丢失当前会话选择；回归见 `SelectedInstanceConfigTests`（11 条）与 `ui/tests/v151-select-instance-persist.test.cjs`（6 条）。

| T-105 条目 | 落点（文件/函数） | 说明 |
|---|---|---|
| L-02（#13 走查遗留） | `ui/js/dynamic-island.js` mount；`ui/css/visual-overlay.css` `#islandSlot .pg-island-host`；`ui/index.html #islandSlot` | 灵动岛 host 优先挂顶栏独立槽位（去掉 slot 的 aria-hidden）；收起态在槽位内不 fixed 居中；展开/钉住态 `position:fixed; top:60px` 浮到顶栏下方，不再覆盖 7 项导航文字 |
| P1-1 / ST-01 / ST-02 / IA-04 / PF-11 | `launcher.js loadState`（`stateLoadPromise`/`stateLoadSeq`/保留用户选择）；`syncSidebarInstances/refreshInstanceSurfaces`；`sidebar-instances.js`（消费 `SG.loadState(false)`、`setInstances`、去掉 8s 轮询与 focus/visibility 重复请求）；`downloads.js` `dlTasksVisHandler/dlPillVisHandler`；`log-viewer.js` `autoVisHandler` | 并发/离页 loadState 合并为一次 `/api/state`（序号防迟到覆盖）；侧栏单一来源、事件驱动；复制/删除/加载器/注册/创建/导入/接管/onboarding/卡片切换/重试等实例面刷新统一为 `refreshInstanceSurfaces()`（当前可见页 + 侧栏 + 隐藏 installations 缓存）；下载任务 2s 轮询、胶囊定时器与日志自动 tail 在 `document.hidden` 时停表，visibilitychange 恢复；选中实例持久化见上文（v1.5.1 已实施：`persistSelectedInstance` → `POST /api/config` `selectedInstanceId`） |
| P1-3 / ST-06 / AX-02 / ST-07（本轮部分） | `modal-host.js` `modalKeyHandler` + 决策清理槽位接口（`SG.modalHub.setDecisionCleanup/clearDecisionCleanup`，槽位 `modalDecisionCleanup`）；`mods-packs.js` `onDecisionKey/closeDecision`（经 `__wire` 注入清理接口）；`sidebar-instances.js onListKeydown` + `aria-activedescendant`；`sidebar-resize.js` aria-valuemin/max/now/text | 批量更新「选择要更新的项」嵌套决策层独立处理 Esc/Tab、关闭归还焦点，modalKeyHandler 检测到决策层不再越级关闭抽屉；侧栏 listbox 支持 ArrowUp/Down/Home/End 并同步 activedescendant；分隔条补全 aria 数值；ST-07 重点危险操作（实例删除双确认合并、复制、版本删除、存储清理、账号删除）应用内确认已由 lead 决定改列 #20 承接（Thread seq7 范围变更，记录在案；#18 不做） |
| P1-4 / AX-01 | `ui/index.html` `data-i18n-aria/data-i18n-title`；`i18n.js applyStaticI18n` + 23 个 `shell.*/sidebar.*` 双语键；`sidebar-instances.js` 全部硬编码中文改 `SG.t` | 顶栏导航/窗口按钮/菜单/快速操作/音效/恢复区/打开目录/账户/侧栏搜索/筛选/列表/添加实例/语言切换/分隔条等补齐 aria-label/title/placeholder；原版筛选补 `sidebar.vanilla`；EN 下顶栏 7 项 `.nav-text` 完整可见、`.nav-pills` 不溢出（1440×900 实测）；`index.html` 外壳/侧栏静态中文（品牌名/语言名白名单除外）全带 data-i18n 的机械扫描 T18-7；`sidebar-instances.js` 无硬编码中文；EN 暗/浅截图 after/03、04 |
| P1-6 / AR-01（阶段 1+2 完成） | `launcher.js`（5,651→第一阶段 4,000→第二阶段 2,368→v1.5.1 修复后 **2,397 行**）保留导航/状态/实例动作与菜单/命令面板编排；`modal-host.js`/`diagnostics.js`/`mods-packs.js`（#32）；`views-launch.js`（#33，三个逻辑命名空间：`viewsRender` onboarding/首页/installations 渲染与 UI 纯函数、`worldsServers` 存档/服务器、`launchLifecycle` 启动/Play/退出监视/自动备份 + `dispose`）；脚本顺序 modal-host→diagnostics→mods-packs→views-launch→launcher；守卫 `p16-launcher-split.test.cjs` + `p16-phase2-split.test.cjs` | 两阶段按职责搬出约 3,280 行（非空壳/注释填充）；`__wire` 单向注入，全局 API/事件/稳定选择器不变；第一阶段三模块 + 第二阶段三逻辑命名空间（单文件 `views-launch.js` 以满足 V1 入口脚本 ≤23，当前 23）；生命周期 `render/refresh` 经既有 goTo/invalidate 代际，`launchLifecycle.dispose` 清理退出监视/提示/Play 定时器；详见 §17（含基线行数更正 5,651） |
| P0-1/P0-2/P0-3/P0-4 回归 | `v15-batch-a/b/c/d`、`ui-script-order`、`a11y-keyboard`、`goal-core-flow` 等 | #14–#17 已落地的子页签/筛选解耦、单次启动、三态、aria-current/active 同源保持；W-05（#28）已把默认路由/视图守卫同步到 installations 单一工作台 |
| 测试 | `ui/tests/v15-batch-e-interaction-architecture.test.cjs`（已登记 inventory）；`launcher-v5` V5-9 按 loadState 合并语义更新；`playtime-revamp-t102` 异步等待微任务从 10 增至 30（断言不变） | T18-1 静态契约；T18-2 并发 loadState 合并+保留选择；T18-3 侧栏共享状态+删除后当前页/缓存/侧栏同步；T18-4 PF-11 hidden 停表/恢复；T18-5 PF-12 嵌套决策层 Esc；T18-6 本地化静态属性与双语键；T18-7 index 静态中文机械扫描+sidebar.vanilla；L-02 遮挡、EN 导航不溢出/7 项 nav-text 可见、侧栏 Vanilla 由 ui-smoke 真实 DOM 断言 |


## 16. 可访问性与稳定性加固（T-20 / #20）【已退役 · t34】

> 批次：可访问性与稳定性（焦点/键盘/对比度/减少动效/错误兜底 + ST-07 应用内确认 + C# 静态缝隔离）。§1–§15 既有稳定选择器与功能全部保留；下列为新增钩子与行为契约。

| 区域 | 稳定选择器 / 钩子 | 说明 |
|---|---|---|
| 应用内确认弹窗（ST-07） | `#modalHost[role="dialog"][aria-modal="true"]`、`.modal-title`、`.app-confirm-message`、`#dConfirmCancel`（`.modal-btn.ghost`，初始焦点）、`#dConfirmOk`（`.modal-btn.danger` 或 `.primary`） | 复用现有 modal 的 Esc/遮罩关闭、Tab 焦点陷阱与焦点归还；确认 Promise 仅在点击确认时 resolve true，取消/Esc/遮罩均不执行。已覆盖：实例移除（原两次确认合并为一次，含存档数量/共享目录提示；速览抽屉内删除取消/Esc/遮罩后恢复抽屉与 `#inspectorDelete` 焦点，确认后才关闭抽屉并删除）、复制配置、本地版本删除（含 409 in_use 的第二次确认）、设置页清理缓存/日志、删除账户。生产 WebView2 的原生 confirm 一律走此弹窗；测试/宿主注入的非原生同步 confirm 仍走兼容同步分支。**ST-07 收口（#29）后**：`ui/js/**` 生产路径全部改为应用内 `appConfirm`（AI 提供商删除、诊断禁用 data-action/data-suspect、恢复区永久删除、存档删除、存档恢复、服务器删除、主题删除、截图单张/批量删除）；已有 modal/drawer 打开时使用 `.mod-decision-overlay[data-app-confirm="nested"]` 嵌套确认层叠在其上（不销毁底层、独立 Esc/Tab、关闭后焦点回触发元素，底层 `modalKeyHandler` 检测到嵌套层不越级关闭），页面级操作仍走标准 `#modalHost` 弹窗；**drawer 嵌套确认同为居中卡**（嵌套卡体 `modal mod-decision-card`，`#modalHost[data-drawer="true"] .mod-decision-overlay .modal.mod-decision-card` 恢复紧凑宽高/圆角/内边距，不被抽屉 `.modal` 整高规则拉伸）；仅保留测试/宿主注入的非原生同步 `confirm` 兼容分支与 `__wire` 钩子。 |
| 视图渲染异常兜底 | `.content-view.view-error-fallback`、`[data-view-error="1"][role="alert"]`、`.state-title`、`.state-desc`、`.state-actions`、`[data-view-retry="<nav>"]`（`.btn-tint`）、`[data-view-home="1"]`（`.btn-sec`） | goTo 的 def.render 抛错时展示标题 + 原因 + 重试 + 返回首页；重试清除 rendered 标记后重新 goTo；render 失败不调用 def.bind，避免对错误 DOM 绑定。i18n：`view.loadFailedTitle/Desc/retry/backHome`。 |
| 焦点与热区 | 全局 `:focus-visible`（2px accent outline + offset）、`.icon-btn` 32×32、`.side-inst-inspect` 32×32、`.settings-view input[type="range"]` 命中高 24px、`.settings-view .toggle` 命中高 32px（视觉轨道仍 40×22，轨道/滑块由 ::before/::after 绘制）、`.account-card-del`/`.mod-del` ≥24px | 所有浮层保留 Esc/Tab/焦点回触发元素；危险操作默认焦点停在取消/ghost 按钮（`focusModalInitial`）。 |
| 减动效与对比度 | `prefers-reduced-motion: reduce` 通配关闭 animation/transition、`scroll-behavior:auto`；JS 平滑滚动走 `prefersReducedMotion()`；默认暗/浅语义色对比度（正文 ≥7、muted/表面 ≥4.5、浅色主按钮深字/强调底 ≥4.5） | 本卡以静态断言 + theme-studio core 的 `contrastRatio` 硬断言；浅色 `--muted` 仅限 `--surface`/`--card-2`，不得直接放 `--bg`/`--side`/`--input`（规范 §2.5）。 |
| 静态缝隔离（C# 测试） | `[CollectionDefinition("LoaderInstallHelperSeam", DisableParallelization = true)]`、`[Collection("LoaderInstallHelperSeam")]`、`LoaderInstallHelper.ProcessRunnerForTest` 写入守卫 | `InstallerCliFallbackTests`（静态缝写入者）与 `LoaderInstallerContractTests`（经 `LoaderInstallHelper.RunInstallerAsync` 使用同一缝）共用同一非并行 collection；`LoaderInstallHelperStaticSeamGuardTests` 逐类扫描所有测试源文件，任何写 `LoaderInstallHelper.ProcessRunnerForTest =` 的类必须声明该 collection，并带合成反例自检（仿 AiStaticSeamCollectionGuardTests）。仅改测试文件，不改生产代码。 |
| 文案 i18n | `common.confirmTitle`、`common.delete`、`view.loadFailedTitle`、`view.loadFailedDesc`、`view.retry`、`view.backHome` | 中英同步；ST-07 沿用既有 delete/confirm/clean/account 文案与危险按钮样式。 |
| 测试 | `ui/tests/v15-a11y-stability.test.cjs`（A20-1～A20-5，已登记 inventory）、`dev/PineglowLauncher.Tests/LoaderInstallHelperStaticSeamGuardTests.cs`（C#） | A20-1 静态/热区/减动效/对比度/i18n；A20-2 渲染异常兜底与重试；A20-3～A20-5 五类确认弹窗的取消/确认行为与单次弹窗；C# 守卫 + collection 隔离。 |

## 16. W-05 默认路由与 home 并入 installations（#28）【已退役 · t34】

> 权威实现：`ui/js/launcher.js`（`DEFAULT_VIEW`/`resolveView`/`goTo`/`init`/`hashchange`）、`scripts/verify-ui-pages-live.cjs`、`ui/tests/w05-home-merge.test.cjs`。

| 规则 | 选择器 / 口径 | 说明 |
|---|---|---|
| 默认路由 | 无 hash 启动 → `#view-installations` 可见、`.nav-item.active[data-nav="installations"]`、`#view-home` 隐藏 | `init()` 以 `DEFAULT_VIEW='installations'` 兜底 |
| `#home` 旧 hash 别名 | `#home` → 落 `installations`，并 `history.replaceState` 归位 `#installations` | 旧书签/深链可用；未知 hash 同样兜底到 `installations` |
| 别名注册 | `VIEWS.home` 仅 `aliasOf: 'installations'`，不渲染独立页面；`PALETTE_VIEWS` 仅 7 个一级视图、`SHELL_PAGES` 无 home | `goTo('home')` 规范化为 `installations` |
| 兼容容器 | `#view-home` 仍在 `ui/index.html`（隐藏、空内容），`#home` 不再默认显示它 | 至少兼容一个版本；后续清理需更新 `ui-live-cdp` 守卫 |
| 覆盖口径 | `verify-ui-pages-live` 覆盖 10 项：7 一级 + `home` 别名 + `worlds`/`servers` 子页；默认落点、`#home` 归位、其余视图均断言 | 数量不缩水，别名单独计项并写明落点 |
| 内容合并 | 首次设置/新闻/快捷动作/下载队列 → 工作台 onboarding、`#instNewsList`、`#instBtnPlay`、`#homeDownloadQueue` 等 | 旧 home 专用 `#btnHomeInstances`/`#launchMore` 退休，由 `#instMore`/`#instLaunchMore` 承接口径 |
| 守卫 | `ui/tests/w05-home-merge.test.cjs`、`v15-boot-nav-race`、`v15-batch-a-installations`、`scripts/tests/ui-live-cdp.test.cjs`、`onboarding-wave`、`a13-doubles-and-taborder` | 意图变更处改为新 IA 断言，不删测试/不降断言 |

## 17. P1-6 launcher.js 拆分（第一阶段，2026-12-16）【已退役 · t34】

> 第一阶段只做真实职责搬移，不改行为。基线 5,651 行 → 第一阶段 4,000 行 → 第二阶段 **2,368 行**（v1.5.1 修复后 2,397 行）；三模块均已加入 `ui/index.html`（在 launcher.js 之前）与 `ui/tests/helpers/ui-script-order.cjs` SCRIPT_ORDER，闭包门自动覆盖。

| 模块 / 文件 | 职责 | 全局命名空间 / 导出 | 依赖注入（launcher 底部 `__wire`） |
|---|---|---|---|
| `ui/js/modal-host.js`（259 行，v1.5.1 后） | 通用弹窗、焦点陷阱/初始焦点、应用内确认（appConfirm）、模态 aborter、嵌套决策层清理槽位（`modalDecisionCleanup`） | `SG.modalHub`：openModal/closeModal/appConfirm/focusModalInitial/registerModalAborter/unregisterModalAborter/isCustomSyncConfirm/_modalAborters/setDecisionCleanup/clearDecisionCleanup | closeMenuPanel/closePalette/esc/t |
| `ui/js/diagnostics.js`（960 行） | AI 预设/提供商管理、错误码映射、AI 诊断、恢复区、Mod bisect、诊断历史/导出 | `SG.diagnostics`：openAiDiagnose/openRecoveryPanel/openModBisect/openDiagnoseHistory/AI_PRESETS/openAiManage 等 | t/esc/uiIcon/uiText/toast/openModal/closeModal/appConfirm/registerModalAborter/unregisterModalAborter/bindSettings/renderSettings/invalidate/extractApiErrorMessage/getInstanceLastExitCode/isSafeGraphicsFixPath/getState/getSelectedInstanceId |
| `ui/js/mods-packs.js`（503 行，v1.5.1 后） | 加载器安装、Mod 管理（导入/拖拽/批量更新；决策层经 `SG.modalHub` 清理槽位登记/注销 `closeDecision`）、整合包管理 | `SG.modsPacks`：openInstallLoaderDialog/openModManager/openPackManager | t/esc/uiIcon/uiText/toast/openModal/closeModal/focusModalInitial/invalidate/loadState/openRecoveryPanel/refreshInstanceSurfaces/syncInstTabCounts/getState/registerModalAborter/unregisterModalAborter/appConfirm/closeMenuPanel/setDecisionCleanup/clearDecisionCleanup |

> **v1.5.1 修复登记（2026-12-17，BUG-01/02/03/04/05）**：`modal-host.js` 新增 `modalDecisionCleanup` 清理槽位并导出 `setDecisionCleanup/clearDecisionCleanup`；`mods-packs.js` 经 `__wire` 注入该两接口登记/注销 `closeDecision`（修复 BUG-01 决策层 `ReferenceError`），并在批量更新终态（ok/cancelled/partial）复位 `#modUpdateAll.disabled`（BUG-05）。`launcher.js` 的 `SG.__test__.getOnboardingLatest()` 改为委托 `SG.viewsRender.getOnboardingLatest()` 并返回浅拷贝（BUG-02）；实例速览 `getModUpdates` 迟到响应按 `dataset.inspectorId` + `dataset.modalGeneration` 守卫（BUG-03）；选中实例持久化见 §15（BUG-04）。回归见 `ui/tests/v151-mod-update-decision.test.cjs`、`ui/tests/v151-select-instance-persist.test.cjs`、`ui/tests/p16-phase2-split.test.cjs`、`ui/tests/v15-shell-palette-inspector.test.cjs` 与 C# `SelectedInstanceConfigTests`。

- 调用方仍使用原函数名（launcher 顶部同名解构包装），`SG.closeModal/openModal/openRecoveryForSelected` 与 `SG.__test__` 暴露保持；事件与稳定选择器不变。
- 守卫：`ui/tests/p16-launcher-split.test.cjs`（行数 ≤4,000、模块真实函数/最小行数、脚本顺序、命名空间/包装、纯 LF）；既有 778 项前端测试全部通过（新增 4 项后 782）。
- 第二阶段：launcher 目标 ≤2,500 行，继续拆启动/退出监视、视图/菜单或状态编排等；本轮未改 CSS/阈值/C#。

### P1-6 第二阶段（#33，2026-12-17）：launcher 4,000 → 2,368 行

- 在第一阶段基础上再搬出约 1,640 行，**launcher.js 2,368 行（≤2,500，第二阶段达标；v1.5.1 修复后 2,397 行，仍 ≤2,500）**；新文件 `ui/js/views-launch.js` 承载三个逻辑命名空间（一个脚本文件以满足 V1 入口脚本数 ≤23）：
  - `SG.viewsRender`：onboarding / 首页 / installations 渲染与通用 UI 纯函数（`renderOnboarding`/`renderHome`/`renderInstallations`/`uiText`/`uiIcon`/`uiSearch`/`bindListSearch` 等），依赖 `t/esc/toast/openModal/closeModal/doLaunch/fmtPlayTime/goTo/loadState/refreshInstanceSurfaces` 与状态 getter/setter。
  - `SG.worldsServers`：`renderWorlds`/`bindWorlds`/`renderServers`/`bindServers`/`renderSaveRecoveryList`/`instanceIdForWorlds` 等存档与服务器视图；依赖 `t/esc/uiText/uiIcon/uiSearch/toast/openModal/closeModal/appConfirm/doLaunch/bindListSearch/goTo/invalidate/renderWorldsView/renderServersView/syncInstTabCounts/navigationCounts`。
  - `SG.launchLifecycle`：`doLaunch`/`doLaunchInternal`/`doStopGame`/`refreshPlayButton`/退出监视/自动备份/预检动作/`openInstanceSettings/openLogViewer/openThemeStudio/openScreenshots` 等启动生命周期；带 `dispose()`（停止退出监视/提示队列/Play 形变定时器并复位 launchInFlight）与测试访问器。
- 生命周期收口：启动模块以 `stopGameExitWatch`/`dispose` 清理退出轮询、提示与 Play 定时器；视图模块 load/render/refresh 仍由 `goTo`/`invalidate` 代际与 `SG.*` 现有生命周期收口；无新增全局状态、无空壳或重复代码。
- `ui/index.html` 与 SCRIPT_ORDER：`modal-host → diagnostics → mods-packs → views-launch → launcher`；入口脚本 **23 个（≤23）**；新增 `ui/tests/p16-phase2-split.test.cjs`（launcher≤2,500、真实函数/最小行、脚本数/顺序、命名空间/包装、dispose 清理、纯 LF）；inventory 同步。

## 18. v2 实例工作台（`ui/index.html` / `ui/v2.html` + `ui/v2/v2-shell.js`，现行默认入口）

> 默认入口已于 t34 切换至 **`ui/index.html`**（`ui/v2.html` 保持同构兼容；脚本顺序 `icons.js → api.js → v2-system-theme.js → v2-workspace-core.js → v2-tabs-common.js → v2-shell.js`）。
> 未设置 `PINEGLOW_UI` 时默认直接启动 v2；旧 v1 四层 CSS 已退役，见 §0 与 `docs/design/v2-2026-12/12-v1-retirement-mapping.md`。
> 规则/纯函数在 `ui/v2/v2-workspace-core.js`（`window.PGV2WorkspaceCore`，Node 可直接 `require`），
> 断言在 `ui/tests/v2-workspace-tabs.test.cjs`，真实渲染证据由 `docs/design/v2-2026-12/scenarios/phase1.json` + `scripts/ui-smoke.mjs` 产出。

### 18.1 实例工作台 7 页签（`.v2-tab[data-v2-tab="<id>"]`）

| `data-v2-tab` | 页面 | 真实数据来源 | 关键选择器 / 按钮 id | 期望 |
|---|---|---|---|---|
| `mods`（默认） | 模组 | `SG.api.getMods(instId)` | `#v2ModTable .v2-mod-row[data-mod-file]`、`[data-mod-toggle]`、`#v2BtnCheckUpdates`、`#v2BtnCloseUpdates`、`#v2UpdatePanel .v2-update-line`、`#v2Inspector` | 行高 46px；`Space` 启停；检查更新逐行显示「可更新 / 已最新 / 查询失败」 |
| `saves` | 存档 | `SG.api.getWorlds(instances)` + `createSaveBackup` / `openSaveDirectory` | `.v2-world-row[data-save-row]`、`[data-save-backup]`、`[data-save-open]`、`#v2BtnRefreshSaves` | 行高 48px；点备份/目录均调用真实接口并 toast 路径 |
| `servers` | 服务器 | `SG.api.getServers()` + `updateInstanceSettings` | `.v2-server-row[data-server-row]`、`[data-server-join]`、`#v2ServerSearch`、`#v2BtnRefreshServers` | 地址/在线/延迟/版本；「加入」把 `serverAddress`/`serverPort` 写入实例，工具栏出现「启动服务器」chip |
| `packs` | 光影与资源包 | `SG.api.getShaderPacks` / `getResourcePacks` + `POST /api/instances/{id}/{shaderpacks|resourcepacks}/toggle` | `.v2-pack-group`（2 个）、`.v2-pack-row[data-pack-kind][data-pack-file]`、`[data-pack-toggle]`、`[data-state-action="open-shader-dir"]` / `"open-resource-dir"` | 两分组各自启停；停用 = 文件名加 `.disabled`（后端重命名，游戏只加载 `.zip`），行内显示「已停用」chip |
| `screenshots` | 截图 | `SG.api.listScreenshots` / `openScreenshot` | `.v2-shot-grid .v2-shot-card[data-shot-open]`、`#v2ShotLayer`、`#v2ShotClose`、`#v2BtnOpenScreenshotsDir`、`[data-state-action="open-screenshots"]` | 缩略图网格；点卡开大图预览，`Esc` / 点空白关闭；无截图时只给「打开截图目录」空态，不造假图 |
| `logs` | 日志与诊断 | `SG.api.getLogTail({lines})` / `openLogDirectory` | `#v2LogBox .v2-log-line`（`.is-error` 红字）、`#v2BtnRefreshLogs`、`#v2BtnOpenLogsDir`、`#v2BtnCopyError` | 行级渲染；含 ERROR/Exception/Caused by 的行标红；复制错误行后 toast |
| `isettings` | 实例设置 | `SG.api.updateInstanceSettings` / `pickInstanceJava` | `#v2SetName`、`#v2SetAutoMemory`、`#v2SetMemory` + `#v2SetMemoryVal`、`#v2SetJava` + `#v2BtnPickJava`、`#v2SetWinW`/`#v2SetWinH`、`#v2SetJvm`/`#v2SetGameArgs`、`#v2BtnSaveSettings`、`#v2BtnResetSettings`、`.v2-field-error[data-err-for]` | 校验失败逐行 `role="alert"` 错误；保存成功 toast「实例设置已保存」并同步侧栏/标题；自动内存时滑杆 disabled |

### 18.2 统一三态骨架（07 §6 / TR-8）

| 选择器 | 期望 |
|---|---|
| `.v2-state.is-empty[role="status"]` / `.v2-state.is-loading[aria-busy="true"]` / `.v2-state.is-error[role="alert"]` | 所有页签共用；`.is-compact` 用于侧栏/分组 |
| `.v2-state-icon` 内 `.v2-ico-lg` | 36×36 槽 + 20×20 线性图标 |
| `.v2-state-title` / `.v2-state-desc` | 14px/600、12px/400（无 600） |
| `.v2-state-actions [data-state-action]` | 至多 1 个主操作：`retry-servers|retry-packs|retry-screenshots|open-screenshots|open-shader-dir|open-resource-dir|open-logs|open-instance-dir` |
| `.v2-state-progress` | 160×3px 确定性进度条，零 infinite 动画 |

### 18.3 键盘与焦点

- 每页签内原生 `button/input/select/textarea`，Tab 序列不落空；页签本身是 `role="tab"` 的原生按钮。
- 列表页签统一 `↑↓` 选择行（`.is-selected`），`Space`/`Enter` 执行该行主动作（加入服务器 / 启停包 / 预览截图 / 备份存档）；模组页签 `Space` 启停。
- `Esc`：先关截图预览层（`#v2ShotLayer`），再关模组 Inspector，最后关菜单/状态坞弹层。
- 滚动容器内的项统一 `outline-offset: -2px` 内嵌焦点环（`.v2-inst-item` / `.v2-mod-row` / `.v2-tab` / `.v2-palette-item` / `.v2-pack-row` / `.v2-shot-card` / `.v2-log-box`）。

### 18.4 验证

```bash
node --test ui/tests/v2-workspace-tabs.test.cjs
# 需要本地 mock /api 静态服（端口 4199）：
node scripts/ui-smoke.mjs --scenario docs/design/v2-2026-12/scenarios/phase1.json \
  --base-url http://127.0.0.1:4199 --out-dir docs/evidence/v2-phase1 --json docs/evidence/v2-phase1/smoke.json
```

> mock 口径：`ui/tests/v2-workspace-tabs.test.cjs` 只用纯函数 + 静态结构断言，不冒充视觉验收；
> 视觉证据是 `docs/evidence/v2-phase1/*.png`（1440×900 深色 + 1180×820 浅色）。

## 19. v2 其余六视图（`ui/v2/v2-shell.js` + `ui/v2/v2-views.css`，现行默认入口）

> 入口已统一为 `ui/index.html`（`ui/v2.html` 同构）；六个视图与实例工作台共用同一个 `.v2-stage` 画布与同一套 token。
> 侧栏 `[data-v2-nav]` 与 Ctrl+K 命令面板（分组「视图跳转」）都走 `goToView(viewId)`，
> 面包屑 `#v2CrumbCurrent` 显示中文名；`window.__pgV2.nav(id)` 是自动化入口。
> 纯函数在 `ui/v2/v2-workspace-core.js`（Phase 2 段），断言在 `ui/tests/v2-views-migration.test.cjs`，
> 真实渲染证据由 `docs/design/v2-2026-12/scenarios/phase2.json` + `scripts/ui-smoke.mjs` 产出（23 张截图）。

### 19.1 六个视图（`.v2-view` 根 + 稳定根选择器）

| `data-v2-nav` | 视图 | 根选择器 | 真实数据来源 | 关键选择器 / 按钮 id | 期望 |
|---|---|---|---|---|---|
| `content` | 发现资源 | `#v2ContentView` | `SG.api.searchContent(q, category, {source, loader, gameVersion})` / `installContent` | `[data-content-source="modrinth\|curseforge"]`、`#v2ContentCategory`、`#v2ContentLoader`、`#v2ContentSearch`、`.v2-content-row[data-content-id]`、`[data-cover-slot="content-row"]`、`[data-cover-slot="content-detail"]`、`img[data-cover-img]`（`loading="lazy"`）、`[data-cover-state="loading\|loaded\|missing"]`、`#v2ContentDetail`、`[data-content-versions]`、`[data-content-deps]`、`#v2ContentInstall`、`#v2ContentCopyId` | 左列表 + 右详情；每行/详情有封面位（本机端点 `/api/content/icon`，懒加载，失败退回首字占位、不留破图）；安装提交后 `#v2ContentInstall` 变「再次安装」，页面顶部 `.v2-inline-alert.is-info` 给出任务号；依赖口径写明「搜索阶段不返回依赖树」 |
| `downloads` | 版本下载 | `#v2DownloadsView` | `SG.api.getVersions` / `getDownloads` / `getContentTasks` / `downloadVersion` | `[data-version-type="release\|snapshot\|all"]`、`#v2VersionSearch`、`#v2VersionInstalledOnly`、`.v2-version-row[data-version-row-id]`、`[data-version-install]`、`[data-version-progress]`、`#v2DlAsideToggle`、`#v2DlQueue`、`#v2DlCache`、`#v2BtnCleanCache` | 行内一键安装 + 行内进度；右侧可折叠「任务队列 + 磁盘缓存」；暂停/继续/重试走 `getDownloads` 任务接口 |
| `skins` | 皮肤 3D | `#v2SkinsView` | `SG.accounts`（`getState` 的 skins/capes）+ 按需 `three` | `#v2SkinStage`、`#v2Skin2d`（2D canvas）、`#v2SkinHost`（3D canvas）、`#v2SkinStatus`、`#v2SkinLoad3d`、`#v2SkinRetry`、`#v2SkinAccount`、`.v2-skin-item[data-skin-id]`、`[data-skin-model="classic\|slim"]`、`[data-cape-id]`、`[data-cape-none]`、`#v2SkinNote` | 先 2D 后 3D（未加载 three 不白屏）；加载失败保留 2D 且「重试加载 3D」可点；3D 只在拖拽/缩放/换肤/尺寸变化时渲染一次（无 rAF 循环） |
| `playtime` | 游玩统计 | `#v2PlaytimeView` | `SG.api.getStats()` | `.v2-metric-band` + `[data-metric="total\|count\|daily\|recent"]`、`.v2-bar[data-bar-day]`（`.v2-bar-fill` 用 CSS 高度）、`.v2-rank-row[data-rank-instance]`、`.v2-session-row[data-session-idx]`、`#v2PlaytimeRefresh` | 单行等宽指标带 + 7 日柱图 + 实例排行 + 最近会话；零数据走统一空态并给「去实例工作台」 |
| `news` | 资讯 | `#v2NewsView` | `SG.api.getNews({refresh})` / `openNewsLink(linkId)` | `.v2-news-item[data-news-id]`、`#v2NewsMeta`、`#v2NewsRefresh`、`#v2NewsDetail`、`#v2NewsBack`、`[data-news-open-link]` | 干净阅读流（标题/时间/摘要），无渐变假图；详情 + 外链只传 linkId，无白名单链接时明说 |
| `settings` | 全局设置 | `#v2SettingsView` | `SG.api.getSources` / `getUpdateStatus` / `updateConfig` / `selectSource` / `checkUpdate` | `.v2-set-dir-item[data-set-group-key="appearance\|account\|download\|performance\|network\|update\|about"]`、`[data-set-mode="system\|dark\|light"]`、`[data-set-accent]`、`#v2BtnResetSystemTheme`、`[data-global-field]`、`[data-source-select]`、`#v2BtnSaveGlobal`、`#v2BtnCheckUpdateNow` | 176px 轻目录 + 680px 单列；外观为第一项、默认「跟随系统」；其余分组读真实配置并经 `POST /api/config` 落盘 |

### 19.2 视图级三态与键盘

| 选择器 | 期望 |
|---|---|
| `.v2-state.is-loading[aria-busy="true"]` / `.v2-state.is-empty[role="status"]` / `.v2-state.is-error[role="alert"]` | 五个数据视图（资源/下载/统计/资讯）以及设置的「下载」「更新」分组都走统一骨架 |
| `[data-state-action]` | `retry-content` / `retry-versions` / `retry-downloads` / `retry-storage` / `retry-stats` / `retry-news` / `retry-sources` / `retry-update` / `goto-instances` |
| Tab 主操作 | `#v2ContentInstall`、`[data-version-install]`、`#v2SkinLoad3d`/`#v2SkinRetry`、`#v2PlaytimeRefresh`、`[data-news-open-link]`、`#v2BtnSaveGlobal` |
| `Esc` | 资讯详情 → 回列表（详情是单列覆盖，不是浮层） |

### 19.3 轮询与懒加载口径

- **下载轮询**：`core.downloadNeedsPolling(tasks)` 只在 `queued / pending / running / retrying / downloading` 时返回 true；`syncDownloadPolling()` 在「进入下载视图且有运行中任务」时起 1s 表，任务完成/失败/暂停或离开视图立刻 `stopDownloadPolling()`；轮询只增量刷新 `#v2DlQueue` 与行内进度（`refreshDownloadDom()`），不整页重绘。
- **three 懒加载**：`loadThreeLazy()` 先 `import('../vendor/three.min.js')`，失败回退 `<script src="../vendor/three.min.js">`；只有进入 `skins` 视图才在下一宏任务里触发，`v2.html` 不预加载 three；无 WebGL 直接走 2D 并给出说明。

### 19.4 验证

```bash
node --test ui/tests/v2-views-migration.test.cjs
# 需要本地 mock /api 静态服（端口 4199，含 /api/_mock/flags 与 /api/_mock/reset 两个场景开关）：
node docs/design/v2-2026-12/scenarios/mock-server.cjs 4199
node scripts/ui-smoke.mjs --scenario docs/design/v2-2026-12/scenarios/phase2.json \
  --base-url http://127.0.0.1:4199 --out-dir docs/evidence/v2-phase2 --json docs/evidence/v2-phase2/smoke.json
```

> 场景 3 个：`dark-6-views-1440x900`（六视图 + 交互 + 三态）、`light-narrow-6-views-1180x820`（浅色窄窗 + 空/错态）、
> `defaults-no-url-override-1440x900`（无 URL 覆盖时「外观 · 跟随系统」默认值）。
> 视觉证据是 `docs/evidence/v2-phase2/*.png`（23 张）；CSS 总量按 07 §7 TR-8 的 Phase 2 档 ≤ 75 KB。
> 未验证：真机单文件 EXE / WebView2 渲染；真实上游 Modrinth / CurseForge 搜索（场景用同构 mock 服）；真实皮肤纹理与披风纹理（mock 账户不含纹理地址）。
