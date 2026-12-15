# v1.5 UI/UX 革新 · 04 交互逻辑与前端架构审计 + P0/P1 重构方案 + 性能目标（T-105 阶段1）

> 状态：**只读审计与方案文档（不改业务代码）**，2026-12-16。
> 审计基线：按要求以 **`45b914d`** 的 `ui/**` 代码为准；核对 `git diff --stat 45b914d..HEAD -- ui` 为空（当前主工作区 `main@58d8bef` 的 `ui/` 与 `45b914d` 一致）。后端核实按当前主线 `dev/PineglowLauncher/` 源码。
> 输入：T-103 对标报告 `01-benchmark-product.md`、T-104 体检与视觉规范 `02-visual-audit.md` / `03-design-language.md`、T-108 `06-direction-b.md` / `07-motion-spec.md`、T-109 `08-perf-preliminary.md` 及原始探针输出 `docs/evidence/v15/T-109-perf-probe/probe-out.txt`、`docs/feature-map.md`、`docs/open-items.md`、`AGENTS.md`。
> 边界：只新增本文与 `docs/evidence/v15/T-105/`；**未改 `ui/**`、`dev/**`、`scripts/**`、`.github/**`；未 `git commit`、未 `git push`**。
> 方法：静态代码走查（逐项核对文件与行号）+ 引用 T-109 实测数据；本卡**没有新增运行时测量**，真实 WebView2 行为与数值以 T-109/后续 T-106 为准。

## 1. 结论摘要

1. **当前前端的主要问题不是「缺功能」，而是「入口重复、事件与刷新机制不统一、状态真源分散」**。最严重的可复现交互故障在实例工作台：子页签按钮与实例筛选按钮共用 `.filter` 类，点击子页签会同时触发实例筛选处理并隐藏全部实例卡片（IA-03）；而复制、删除、安装加载器、从已有目录添加、创建实例 5 处更新路径直接写隐藏的 `view-installations` 且只调用 `bindInstallations`、漏掉 `bindInstSubTabs`（IA-04）。这两项建议作为 P0 首批修复。
2. **信息架构与导航状态不一致**：初始化默认进入 `home`（`launcher.js:4813`），但侧栏把「实例工作台」标为 active（`NAV_PARENT` 映射，`launcher.js:3031,3194`），`feature-map.md:11` 也写 `installations` 是默认首页；同时 `updateShell` 用原始 `nav` 值写 `aria-current`（`launcher.js:4155-4157`），导致 home/worlds/servers 下没有任何导航项带 `aria-current`，且点击高亮的「实例工作台」会跳到另一个页面（IA-01、IA-02）。
3. **启动主流程与 T-103/T-104 结论冲突**：首页同时有「继续玩」横幅按钮和 Hero「按住 0.8 秒启动」按钮两个入口（`launcher.js:472,485-488`），并提示「按住 0.8 秒启动，防误触」，而键盘/程序化 click 直接启动（`launcher.js:4071,4112-4114`）——与 T-103 原则 1「冷启动到开玩 ≤2 次点击」、T-104 H-01 的单一 Hero 方向不一致（IA-07）。
4. **空/错/加载状态机与选择器语法在各视图各自为政**：content 用 `.empty-state` / `.content-error[data-error]`、downloads 用 `data-error` / `data-tasks-error` / `data-empty`、news 用 `data-news-state`、playtime 用 `data-pt-*`、screenshots 用 `data-ss-*`；content 空态没有 CTA（ST-03）。无法把 T-103 B3「加载完成前禁止空态 + 统一组件」落成一条可枚举的硬断言。
5. **请求与轮询存在确定的浪费且文档未统一**：冷启 `/api/state`、`/api/stats`、`/api/downloads` 各请求 2 次、`/api/worlds` 附带一次 `/api/instances`（T-109 `probe-out.txt:31-44` 与代码行号一致）；下载页 2 秒任务轮询（`downloads.js:911-935`）与日志自动 tail（`log-viewer.js:481-485`）不检查 `document.hidden`，与 T-103 原则 9 不符（ST-01、ST-02）。
6. **性能目标可以与 T-109 直接对齐**：T-109 给出的首屏脚本 1,671,046 B（A）/ 988,212 B（B）、`TaskDuration` 0.362/0.105 s、`dcl` 285/97 ms、`fcp` 272/144 ms、长任务 58→0 ms、视图切换 22–159 ms 等作为当前基线；本文 §6 给出 8 项运行性能目标 + 4 项交互/无障碍量化目标，数值与 T-109 §6.1 的建议一致或更保守，供 T-106 验收门引用（待 T-106 以 N≥5 交替复测校准）。
7. **重构必须保留的既有资产**：通用弹窗的 Esc/Tab 焦点陷阱与焦点归还（`launcher.js:620-704`）、实例菜单的键盘导航（`launcher.js:1031-1045`）、灵动岛的隐藏暂停（`dynamic-island.js:710-738`）、游玩时长筛选重绘不销毁控件（`playtime.js:751-833`）、下载页的 loading/error/empty 状态拆分（`downloads.js:941-981`）、脚本顺序守卫与资源闭包/UI 门槛。这些是 P0/P1 改动的回归红线。

## 2. 审计范围、口径与严重度

- **代码范围**：`ui/index.html`、`ui/js/launcher.js`（5,331 行 / 286,104 B）、`api.js`、`api-mock.js`、`downloads.js`、`content.js`、`settings.js`、`playtime.js`、`news.js`、`skins.js`、`dynamic-island.js`、`sidebar-instances.js`、`sidebar-resize.js`、`theme-studio.js`、`screenshots.js`、`log-viewer.js`、`instance-settings.js`、`update-monitor.js`、`i18n.js` 静态应用逻辑，以及 `ui/css/*.css` 的相关选择器与门禁脚本。后端只做 T-103 待核项与接口契约核实，不展开后端审计。
- **行号基线**：所有 `ui/**` 行号均为 `45b914d`；当前 `main@58d8bef` 与 `45b914d` 的 `ui/` 无差异（`git diff --stat 45b914d..HEAD -- ui` 为空）。
- **实测数据来源**：仅引用 T-109 已保全的 `probe-out.txt`/`analyze-out.txt` 与 `08-perf-preliminary.md`；本文不重跑探针、不新增采样。T-109 的使用局限（本地 mock + Edge headless、A/B 单样本、无真实 WebView2/单文件 EXE）同样适用于本文性能基线。
- **严重度**：
  - **P0**：直接导致交互错误/信息错误，或违背 T-103 原则与 v1.5 已定方向（主流程、空错态、导航状态），且不依赖未决后端；
  - **P1**：影响一致性、可达性、可维护性或性能，或部分依赖 P0 产出/设计决策；
  - **P2**：局部打磨/文档口径，可在对应模块顺带处理（本文在缺陷表中列出但不单列方案）。

## 3. 缺陷清单（行号依据 `45b914d`）

### 3.1 信息架构、导航与核心交互

| ID | 级别 | 文件:行号 | 现象 | 影响 / 对标 |
|---|---|---|---|---|
| IA-01 | P0 | `ui/index.html:56,118-120`；`ui/js/launcher.js:3015-3031,3068-3079,4813`；`docs/feature-map.md:11` | 初始化默认 `goTo('home')`，显示 `view-home`；侧栏「实例工作台」按钮的 `data-nav="installations"` 初始带 `active`，且 `NAV_PARENT` 把 home/worlds/servers 都映射到 installations。`view-installations` 是另一份实例网格页，`instSubTabsHtml` 的 6 个子页签（home/worlds/servers/content/files/isettings）里没有 `installations`，但 `renderInstallationsView` 却传入 `'installations'` 作为 active，结果没有任何子页签处于激活态 | 侧栏高亮、页面内容与 `feature-map` 三处口径不一致；用户无法分辨「实例工作台」到底是总览还是实例列表；T-103 §5-1 明确 installations 即 Play 页并集中承载启动与实例，应合并/明确主从 |
| IA-02 | P0 | `ui/js/launcher.js:3194,4155-4157,4759` | `goTo` 用 `navParentOf(nav)` 切换 `.active`；`updateShell` 却用原始 `nav` 值设置 `aria-current`；`wireNav` 用 `item.dataset.nav === currentView` 决定是否忽略点击 | home/worlds/servers 时视觉上「实例工作台」是 active，但没有任何导航项有 `aria-current="page"`（屏幕阅读器丢失当前位置，WCAG 4.1.2/2.4.8）；在 home 点击视觉已高亮的「实例工作台」会跳到另一个页面（installations），用户以为点击无反应却换了页 |
| IA-03 | P0 | `ui/js/launcher.js:3078,4259-4271` | 子页签按钮带 `class="filter"` 且 `data-subtab`，实例加载器筛选也走 `.filter`；`bindInstallations` 对 `el.querySelectorAll('.filter')` 全部绑定筛选监听。在 installations 视图，子页签同时命中「子页签跳转」与「筛选」两个监听器：后一个取 `kind = undefined`，`kind !== 'all'` → `card.dataset.loader === undefined` → 所有 `.inst-card` 被设 `hidden=true`，并清掉所有 `.filter` 的 active | 点击任一子页签（如「存档」）跳转后，返回「实例工作台」时实例卡片全部消失、加载器筛选无激活项；在漏绑子页签的路径（IA-04）下，点击子页签根本不跳转，只触发隐藏卡片。属于确定性交互故障，应最先修 |
| IA-04 | P1 | `ui/js/launcher.js:1115-1116,1202-1203,1344-1345,4294-4295,4434-4435,3217-3221`；`ui/js/sidebar-instances.js:75-85,141-143` | 复制、删除、安装加载器、从已有目录添加、创建实例 5 处成功后，直接 `v.innerHTML = await renderInstallationsView(); bindInstallations(v)`：①漏调 `bindInstSubTabs(v)`，新子页签没有跳转监听；②只更新隐藏的 `view-installations`，不按 `currentView` 重渲染当前可见页面（从 home 操作时 home 仍是旧数据）；③侧栏实例列表由 8 秒独立轮询刷新，计数/选中项最长滞后 8 秒；④ `invalidate('home')` 只删 `dataset.rendered`，当前 home DOM 仍在 | 操作成功但界面「不说真话」（T-103 原则 2）；在 home 执行删除后旧实例继续显示、侧栏计数不更新；在 installations 页操作后子页签点击失效。与 IA-03 叠加放大 |
| IA-05 | P1 | `ui/js/launcher.js:55,91-95,3204-3210,4042,4480`；`ui/js/api.js:464-500,719-722` | `selectedInstanceId` 只存在于前端模块变量；`loadState` 每次从 `config.selectedInstanceId` 重新赋值，而按 `api.js` 与后端源码核对没有「设置选中实例」的 API（`LocalApiService.Configuration.cs:342` 的 `PatchConfig` 不读取 selectedInstanceId，路由中也无选择接口）；侧栏点击（`sidebar-instances.js:67-71` → `SG.selectInstance`）、实例卡点击（`launcher.js:4477-4488`）、Home 下拉切换都只改本地变量 | 用户改选实例后，任何 `loadState(true)` 或重启会跳回后端配置的旧选择；实例页「默认」徽标（`launcher.js:519`）随前端选择变化却不被持久化，语义不真实；跨实例操作可能落到旧实例上 |
| IA-06 | P1 | `ui/js/launcher.js:4136-4142,4167-4190`；`docs/design/overhaul-2026-12/01-benchmark-product.md:79` | 命令面板（Ctrl+K/快速操作）确实存在，但条目由 `SHELL_PAGES`（除 home 外的 9 个页面）加 6 个快捷动作硬编码组成，共 15 条；没有实例菜单的 15 个 `data-menu-action`、没有 10 个设置子分区、没有最近实例；结果列表是普通 `<button>` 列表，无 combobox/listbox 语义、`aria-controls`、`aria-activedescendant`；显示快捷键仅 `↵`；`openCommandPalette` 在任意 `.show` modal 打开时静默返回（`launcher.js:4168-4170`） | 与 T-103 B1「命令面板兜底一切、统一动作注册表、显示快捷键」差距大；很多目标（如打开某实例的 Mod 抽屉）仍需离开面板走多条路径，不满足「任何动作 ≤3 次交互可达」；菜单、面板、快捷键三套动作表必然漂移 |
| IA-07 | P0 | `ui/js/launcher.js:472,485-488,4056-4059,4062-4115`；`docs/design/overhaul-2026-12/01-benchmark-product.md:44,80`；`02-visual-audit.md:51` | 首页同时给出「继续上次」横幅按钮「继续玩」（`btnContinueLast`，单击启动）与 Hero「按住 0.8 秒启动」主按钮（`btnPlay`）；两处文案与交互规则不同；`btnPlay` 对鼠标要求按住 800 ms，而键盘/程序化 click 直接启动（`launcher.js:4071`），鼠标与键盘体验不一致 | 用户不知道两个入口是否等价，冷启动主流程被 0.8 s 长按拖慢，与 T-103 原则 1「冷启动到开玩 ≤2 次点击」和 T-104 H-01（单一 Hero：单次点击启动 + 下拉）冲突；T-104 已记录为 P0 问题 |

### 3.2 状态、请求与交互契约

| ID | 级别 | 文件:行号 | 现象 | 影响 / 对标 |
|---|---|---|---|---|
| ST-01 | P1 | `ui/js/launcher.js:61-97,432,3198,4061,4121-4125`；`ui/js/sidebar-instances.js:75-85,141-143`；`ui/js/downloads.js:52,1585-1604`；`ui/js/api.js:739-742` | 冷启重复请求：`/api/state` 由 `loadState()`（`launcher.js:69`）与侧栏 `load()`（`sidebar-instances.js:78`）各发 1 次，且 `loadState` 只在 resolve 后缓存、无 in-flight 合并；`/api/stats` 由 `renderHome` 第 432 行与首次 `goTo('home')` 第 3198 行各发 1 次；`/api/downloads` 由首页队列（`launcher.js:4061,4125`）与胶囊轮询 1.5 s 后首次 `pillTick`（`downloads.js:52,1600-1604`）各发 1 次；`getWorlds()` 内固定再调 `getInstances()` 拉 `/api/instances`（`api.js:739-742`）。T-109 `probe-out.txt:31-44` 原始请求序列与资源时间线（A：state 282/303 ms、stats 312/369 ms、downloads 316/1752 ms）逐项吻合 | 冷启 2.5 s 内多 4 次不必要的本地 API 往返；`loadState(true)` 多处并发时无序号/去重，迟到响应可能覆盖新状态（`launcher.js:69` 直接赋值 `STATE`）；侧栏每 8 秒轮询全量 `getState`（`sidebar-instances.js:141-143`），是持续 API 与主线程噪声，T-109 已列为 O2 |
| ST-02 | P1 | `ui/js/downloads.js:911-935,1588`；`ui/js/log-viewer.js:481-485` | 下载页任务轮询的 `setInterval` 回调只判断 `_currentView() !== 'downloads'`（`downloads.js:915`），不判断 `document.hidden`，窗口隐藏时仍在下载页每 2 秒拉 `/api/downloads` 并重绘；日志查看器「自动 tail」`setInterval`（`log-viewer.js:481-485`）同样不检查 hidden；胶囊轮询在 hidden 时虽然不发请求，但仍每 3 秒唤醒一次定时器（`downloads.js:1588`） | 违反 T-103 原则 9「页面隐藏暂停 tick」；后台常驻时持续占用本地 API/CPU。可对照已正确实现的灵动岛 `startTick`/`onVisibilityChange`（`dynamic-island.js:710-738`）统一生命周期 |
| ST-03 | P1 | `ui/js/content.js:113-124,164-171,180-181,247-249`；`ui/js/downloads.js:523-545,953-981`；`ui/js/news.js:313-327`；`ui/js/playtime.js:578,625`；`ui/js/screenshots.js:138,357-360`；`docs/design/overhaul-2026-12/01-benchmark-product.md:81` | 各视图的加载/空/错状态选择器与结构不统一：content 用 `.empty-state`（无 `data-*-empty`）、错误块 `.content-error[data-error="1"]`；downloads 用 `.download-source-error[data-error]` / `[data-tasks-error]` / `.empty-state[data-empty]`（取值 filter/source/tasks）；news 用 `[data-news-state]`/`[data-news-skeleton]`；playtime 用 `[data-pt-empty]`/`[data-pt-error]`；screenshots 用 `[data-ss-empty]`/`[data-ss-error]`。content 的空态（两条 `.empty-state`）只有图标与文案，没有任何 CTA 按钮（来源空查询除外仍无按钮） | T-103 B3 的统一状态机/统一组件无法用同一组选择器枚举断言；content 空态把用户留在死胡同（原则 3：每个空态带 CTA）；不同错误块的重试按钮 id/属性不同，T-106 门禁与 `verify-ui` 需各写一套 |
| ST-04 | P1 | `ui/js/content.js:159,178-181,287-301`；`ui/js/downloads.js:1034-1045`；`docs/feature-map.md:94`；`01-benchmark-product.md:166` | content 的筛选栏仍是 `.content-toolbar`（页面内普通流，不是 sticky），没有采用 download/playtime 的 `.dl-filter-bar` / `.pt-filter-bar` 语法；来源切换按钮初始 HTML 缺少 `aria-pressed`（只在点击后设置，`content.js:180,288-290`）；分类/来源控件用 `aria-pressed` 而非角色化 tab 语义；筛选状态没有统一的 `data-*` 钩子 | 违反 T-103 原则 8「同一语法贯穿全站」；筛选栏随页面滚走、来源按钮初始可访问状态缺失；T-106 的筛选/空态/焦点回归无法复用同一场景；B6「内容页筛选」缺少可复用基础 |
| ST-05 | P1 | `ui/js/settings.js:132-137,358,397,443-445,980` | `rerenderInPlace()` 用 `v.innerHTML = await renderSettings(); bindSettings(v)` 整页替换 `#view-settings`；微软登录成功、离线账号添加、切换账号（`443` 重渲染后才在 `445` 关闭弹窗）、清理存储后都调用它；替换前不保存/不恢复 `#contentPanel.scrollTop`、不恢复 `document.activeElement` | 键盘/鼠标操作后页面滚回顶部且焦点丢到 body；从设置页内触发的按钮被替换后焦点无处可还；T-103 原则 7（焦点平权与回退）与 T-108 的焦点/动效契约不满足 |
| ST-06 | P1 | `ui/js/launcher.js:621-635,700-704,1547-1576` | Mod 批量更新的「选择要更新的项」是追加在 `#modalHost` 内的决策层（`launcher.js:1564`），`role="dialog" aria-modal="true"`，只调用 `focusModalInitial(overlay)`（`1576`），没有自己的 Esc/Tab 键盘处理器；捕获阶段的 `modalKeyHandler`（`621-635`）会把 Esc 交给 `closeModal()`，关闭的是整个 Mod 抽屉而不是最上层决策层；取消/确认移除 overlay 后没有把焦点还给触发按钮 | Esc 应只关最上层浮层（T-103 原则 7、T-108 动效/交互契约），现在会直接丢掉整个抽屉状态；取消决策后焦点丢失；两个浮层共享一个捕获监听，后续再叠加嵌套浮层会重复同类问题 |
| ST-07 | P1 | `ui/js/launcher.js:862,1109,1195,1197,2540,2572,2769,2828,2842,2952`；`ui/js/settings.js:975,1088`；`ui/js/screenshots.js:255`；`ui/js/theme-studio.js:1247`；`ui/js/downloads.js:1374,1383`（经 `_confirm`） | 16 处调用点对删除/覆盖等危险操作直接调用浏览器原生 `confirm()`（`launcher.js:5082` 等把 `confirm` 注入各模块）；删除实例连续弹两次原生确认（`1195` 与 `1197`）；部分操作已有应用内 `openModal` 表单，但确认环节仍是原生弹窗 | 与 T-103 原则 6「可逆用 undo，不可逆才确认」和现有玻璃 modal 视觉/焦点体系不一致；原生 confirm 阻塞渲染、无法定制文案层级/危险色/倒计时，也不能被 `verify-ui` 或前端测试稳定覆盖；双击/弹窗时序依赖宿主确认框 |
| ST-08 | P2 | `ui/js/launcher.js:3146-3177,3217-3221`；`docs/evidence/v15/T-109-perf-probe/probe-out.txt:154-169` | 视图缓存完全由 `el.dataset.rendered` 控制：离开视图只设 `hidden=true`，不清理 `innerHTML`；`invalidate(nav)` 只删标记不刷新当前 DOM；T-109 实测冷启 295 个 DOM 元素，访问 6 个视图后 `FINAL DOM nodes` 810（第 169 行） | 这是设计选择而非单纯泄漏，但导致「数据变化后旧视图仍可见」（IA-04/ST-01 的根因之一）与 DOM/样式常驻成本增长；补了 `invalidate` 的路径仍需再 `goTo` 才会更新，缺少统一的刷新契约 |

### 3.3 可访问性与本地化

| ID | 级别 | 文件:行号 | 现象 | 影响 / 对标 |
|---|---|---|---|---|
| AX-01 | P1 | `ui/index.html:26-28,40,43-44,52-53,89,105,109,111`；`ui/js/sidebar-instances.js:50,54,83,125,136`；`ui/js/i18n.js:2538-2543` | 语言切换只处理带 `data-i18n` / `data-i18n-ph` 的节点；外壳大量静态文案/无障碍名没有这两个属性：窗口按钮 `aria-label`（最小化/最大化/关闭）、快速操作 `title`、侧栏搜索 placeholder/aria-label、加载器筛选组/列表 aria-label、「添加实例」文字、侧栏账户 aria-label、折叠侧栏 aria-label、顶栏「音效：关」「打开目录」。`sidebar-instances.js` 还有硬编码中文：空态/过滤空态/读取失败/音效开关/打开目录失败（`50,54,83,125,136`） | 切换到 EN 后界面中英混杂，屏幕阅读器仍读中文标签；同一个音效按钮由 `sidebar-instances.js:125` 直接写中文，绕过 `SG.t`。缺少可机械检查的「无 data-i18n 的静态中文」断言 |
| AX-02 | P1 | `ui/index.html:52,100`；`ui/js/sidebar-instances.js:57-72,87-100`；`ui/js/sidebar-resize.js:19-25,59-63` | `#sidebarInstList` 声明 `role="listbox"`、子项 `role="option"`，但模块只绑定了点击与搜索/筛选，没有 ArrowUp/ArrowDown/Home/End 方向键处理，也没有 `aria-activedescendant`（Tab 可逐个聚焦，但 listbox 键盘模型不完整）；侧栏分隔条声明 `role="separator"`、`tabindex="0"`，但 `setWidth` 从不设置 `aria-valuenow`/`aria-valuemin`/`aria-valuemax` | 屏幕阅读器无法获知分隔条当前宽度；依赖 listbox 方向键模式的键盘用户无法按预期在实例间移动（T-103 B10「列表方向键 + Enter」）；与既有 `a11y-keyboard.test.cjs` 的覆盖范围形成缺口 |
| AX-03 | P2 | `ui/js/settings.js:711-718` | 设置子导航跳转调用 `scrollIntoView({ behavior: 'smooth' })`，未检查 `prefers-reduced-motion` | T-108 要求减动效下关闭非必要动效，此处 JS 平滑滚动不受 CSS 降级规则控制；应改为 `matchMedia('(prefers-reduced-motion: reduce)')` 时用 `behavior:'auto'` |

### 3.4 前端架构与性能债务

| ID | 级别 | 文件:行号 | 现象 | 影响 / 对标 |
|---|---|---|---|---|
| AR-01 | P1 | `ui/js/launcher.js`（5,332 行、286,104 B）；`docs/evidence/v15/T-109/analyze-out.txt:73`；死接线 `ui/js/launcher.js:4197,4765-4769` | `launcher.js` 含 73 处 `innerHTML=`、95 处 `addEventListener`、16 处 `setTimeout`、1 处 `setInterval`、4 处 `requestAnimationFrame`，同时承担路由、模态、菜单、实例、启动、设置更新、导入导出等；`#btnRefreshView`（`4197`）与 `#btnLangToggle`（`4765-4769`）在 `index.html` 中都不存在，绑定是死代码；实例工作台更新逻辑在 5 处复制粘贴直接改写 DOM（IA-04） | 巨石文件让状态/事件/刷新路径分叉（IA-03/IA-04/ST-01 都是其表现）；死代码说明壳层接线缺少单一清单；拆分与统一渲染生命周期是 P1 架构项，但需在 P0 修复之后分步做，避免大爆炸式重写 |
| AR-02 | P1 | `ui/index.html:147-169`；`docs/design/overhaul-2026-12/08-perf-preliminary.md` §4.1 H1–H2/§4.2 R1–R2；`docs/evidence/v15/T-109-perf-probe/probe-out.txt:47-53,96-102` | 首屏加载 23 个 `<script>`：3 个 `defer`（three.min.js / skin3d-core.js / skin3d.js）+ 20 个同步脚本；脚本原始字节 1,671,046 B（gzip 461,861 / Brotli 415,506）；three 三件套 682,834 B 占唯一静态资源 32.1%，但首页 `canvas=0`、皮肤视图为空，`Skin3DViewer` 只在进入 skins 的 `bindSkins` 创建（`skins.js:146-151`）；`api-mock.js` 56,065 B 在 live 模式仍加载且 `api.js:1656-1660` 仍构造 mock（注释称 live 为 null） | T-109 A/B 单样本阻断 three 后 `TaskDuration` 0.362→0.105 s、`dcl` 285→97 ms、`fcp` 272→144 ms、长任务 58→0 ms（需 T-106 复测）；这是 P1-5 性能优化的直接依据（T-109 O1/O5） |
| AR-03 | P1 | `ui/js/api.js:1-15,1656-1670`；`ui/index.html:152`；`docs/evidence/v15/T-109/analyze-out.txt:24,56`；`docs/design/overhaul-2026-12/08-perf-preliminary.md` §5 O5 | live 判定在第 10 行（productUi 或 http 协议）；同文件第 1657 行只要 `SG.createMockApi` 存在就构造 mock adapter，与注释矛盾；`index.html:152` 无条件加载 `api-mock.js`（1,041 行、56,065 B raw、gzip 15.3 KB）；file:// 验收与测试夹具需要它 | 生产 live 冷启多解析 1,041 行并执行 mock 数据初始化；若按 O5 延迟加载，需保留 `SG.apiAllowMockFallback` 的显式降级路径与 mock/file:// 测试路径，并遵守脚本顺序守卫（T-107 放宽口） |

> 说明：AR-02/AR-03 是 T-109 已记录热点在交互/架构审计中的引用，不重复其原始测量；T-109 的局限同样适用（本地 mock + Edge headless，非真实 WebView2/单文件 EXE，A/B 单样本）。CSS 体积/backdrop 等渲染债务已由 T-109 R3/V1 记录，本文不再重复列条，纳入 §5 P1-5 与 §6 性能目标。

### 3.5 现有可复用资产（重构红线，禁止回归）

- 通用弹窗焦点契约：`openModal/closeModal` 的 Esc 关闭、Tab 循环、焦点归还（`launcher.js:620-704`）；菜单 `openMenuPanel` 的 Esc/方向键与 `aria-expanded` 归还（`launcher.js:1012-1046`）。
- 灵动岛统一 tick 与 `visibilitychange` 暂停（`dynamic-island.js:699-738`）；下载中心状态机（`downloads.js:941-981`）与页面内一键安装三阶段（`downloads.js:722-900`）。
- 游玩时长筛选栏重绘只换子容器、保留筛选控件焦点（`playtime.js:751-833`）与 `data-pt-*` 空/错态；新闻加载/错误退避与骨架（`news.js:103-157,313-327`）；截图管理器 `data-ss-*` 空/错态与 `dispose`（`screenshots.js:138,195,357-360`）；实例菜单 15 个动作与 `SG.__test__` 钩子（`feature-map.md` §6）；脚本顺序守卫（`ui/tests/ui-script-order.test.cjs`）、资源闭包、CSS token 与 inventory 门禁。

## 4. T-103 遗留待核项核实（供总方案与后续排期）

> 下表为按当前 `main@58d8bef` 后端源码的只读核实结论；不改变后端代码。未列出的 B11/B13/B14 等 P2 项本卡不展开。

| T-103 项 | 待核问题 | 核实依据（文件:行号） | 结论与对 T-105 方案的影响 |
|---|---|---|---|
| B4 下载任务逐条透明 | 后端是否有 per-file 粒度 | `dev/PineglowLauncher/Pineglow.Launcher.Models/VersionDownloadQueueItem.cs:5-25`（字段 Id/VersionId/InstanceId/State/Message/Progress/DownloadedBytes/TotalBytes/CreatedAt/CanRemove，无文件列表/当前文件）；`LocalApiService.Downloads.cs:532-558` 任务列表沿用该结构 | **当前没有 per-file 字段**；要做「逐条透明」需先扩后端下载进度 DTO/事件（文件名/大小/速度/来源/错误），前端暂无数据可展示；B4 排在需要后端卡的前置之后，不进本卡 P0 |
| B6 内容页安装状态筛选 + 依赖预览 | 依赖图后端是否已有 | 后端有依赖解析与安装：`ModVersion.cs:33`（`List<ModDependency>`）、`ModContentService.cs:220-240`（`InstallWithDependenciesAsync` 递归解析必需依赖）、`LocalApiService.Content.cs:462`；但搜索响应 DTO（`LocalApiService.Content.cs:88-131,173-182`）只返回 title/author/downloads/versions 等，没有依赖树字段 | **安装时会自动补必需依赖，但搜索接口不暴露依赖图**；「安装前展示依赖树与写入文件」需新增后端预览接口/DTO，前端才能实现；B6 只保留 P1 规划，不列为首批可独立落地项 |
| B5 实例分组 + 自定义图标 | 分组存储/API 是否已有 | `GameInstance.cs:6-71` 字段清单无 GroupId/GroupName/CustomIcon；服务层检索无分组服务；`AppConfig` 无分组模型（`grep` 无 GroupId/InstanceGroup/CustomIcon 命中） | **需后端数据模型 + API + 迁移**；前端侧栏分组只是消费端；不进入 T-105 P0/P1 首批，交总方案决定是否立项 |
| B8 实例模板 | 从本地模板创建是否需要后端新能力 | 服务层无模板服务/路由；创建实例走 `SG.api.createInstance({name,version})`（`api.js`）与后端 `LocalApiService.Instances.cs:409-411` 的注册路径；未发现模板目录/复制协议 | **需新设计（模板格式、复制冲突、与实例/整合包关系）**；T-103 已标 P1「需创建向导设计」，本卡不展开 |
| B9 整合包可选 Mod | `.mrpack`/CF 清单 optional 字段处理 | 模组包/资源导入相关服务（`ModrinthModpackService.cs`、`PackContentImporter.cs`）中检索 `optional` 无匹配 | **后端当前没有可选组件取舍流程**；需要导入器解析 optional 并暴露选择接口，B9 暂缓 |

## 5. P0/P1 重构方案

### 5.1 分级与排序总表

排序口径沿用 T-103：P0 = 用户价值高、成本低–中、不依赖未决后端/设计；P1 = 价值中–高、成本中，或依赖 P0/后端/设计确认。同组内先修「会让用户看到错误状态」的确定性缺陷，再做架构减重。所有项均为**方案（待总方案批准后由实施卡落地）**，本卡不写业务代码。

| 方案 | 级别 | 名称 | 对应缺陷 | 改动范围（主要文件） | 依赖 | 风险与回退 |
|---|---|---|---|---|---|---|
| P0-1 | P0 | 实例工作台子页签/筛选事件解耦 + 统一刷新入口 | IA-03、IA-04、ST-08 | `ui/js/launcher.js:3068-3079,4259-4271,1113-1118,1200-1204,1342-1346,4292-4296,4432-4436`；`ui/tests/` | 无（不依赖后端/设计） | 低：不改 CSS 类名，只把筛选绑定限定到 `.top-control .filters .filter` 并加统一 `refreshInstallations()`；单文件回退 |
| P0-2 | P0 | 导航壳层收口与「实例工作台」单一路由 | IA-01、IA-02 | `ui/index.html:56,118-120`；`ui/js/launcher.js:3011-3031,3068-3079,3194,4155-4157,4759,4796-4813`；`docs/feature-map.md`（落地时同步） | 需 T-104/总方案确认合并后的页面结构（推荐按 T-103 §5-1：installations 为 Play/实例工作台默认页） | 中：影响默认页、深链、多个测试；先做不改页面结构的同源修复（active/aria-current/click guard），合并页可同一卡分两步提交；保留导航选择器与旧 hash 别名，可回退 |
| P0-3 | P0 | 首页启动主流程单一入口 | IA-07 | `ui/js/launcher.js:472,485-488,4056-4059,4062-4115`；`ui/i18n`（或 `ui/js/i18n.js`）；相关测试 | 需确认 T-104 H-01 的最终按钮形态（单次点击启动 + 下拉；长按防误触降为可选项或移除） | 中：启动是最高频动作，需行为测试防重复启动；保留 `launchInFlight` 守卫；可回退为原按钮结构 |
| P0-4 | P0 | 空/错/加载状态机与选择器语法统一（含 content 空态 CTA） | ST-03、ST-04（状态部分） | `content.js`、`downloads.js`、`news.js`、`playtime.js`、`screenshots.js`、`ui-visual-contract.test.cjs` | 无；依赖 T-103 B3 口径；需与 T-107 的 CSS token/selector 约束对齐 | 低-中：先加统一选择器别名/包裹而不删旧选择器，补硬断言；按视图灰度，可逐视图回退 |
| P1-1 | P1 | 状态与请求架构收敛（共享状态、去重、轮询生命周期、选择持久化） | ST-01、ST-02、IA-05 | `launcher.js:61-97,432,3198,4061,4121-4125`；`sidebar-instances.js:75-85,141-153`；`downloads.js:52,911-935,1585-1604`；`log-viewer.js:481-485`；`api.js`；可能需后端选择接口 | P0-2/P0-1；IA-05 持久化需后端新增/扩展配置接口（或明确改文案为会话选择） | 中：状态同步时序与失败回退需逐项测试；先做去重与 hidden 暂停（纯前端、低风险），选择持久化单列需求确认 |
| P1-2 | P1 | 命令面板补全与动作注册表单一来源 | IA-06（并解锁 T-103 B1/B10） | `launcher.js:1031-1213,4136-4190`；新增动作注册表模块或 `SG.actions`；`ui/tests/` | P0-2（路由稳定）；T-103 B1 范围：7 视图 + 15 动作 + 10 设置子分区 + 最近实例；不新增后端 | 中：动作注册表需覆盖所有回调与禁用条件；按「菜单先消费、面板后消费」两阶段切换，旧菜单行为保持，可回退 |
| P1-3 | P1 | 键盘、焦点、无障碍与确认体系统一 | ST-05、ST-06、ST-07、AX-02、AX-03 | `launcher.js:620-704,1547-1576`；`settings.js:132-137,711-718`；`sidebar-instances.js:57-72`；`sidebar-resize.js:19-25,59-63`；`a11y-keyboard.test.cjs` | 无（可和 P0-4 同批） | 中：原生 confirm 替换需保留所有危险操作拦截语义与测试；先做焦点/键盘修复与非阻塞弹窗，再逐项替换 confirm；按模块回退 |
| P1-4 | P1 | 外壳与侧栏本地化补全 | AX-01 | `ui/index.html` 静态属性；`sidebar-instances.js` 硬编码中文；`i18n.js` 词条；新增静态扫描测试 | 无 | 低：逐项加 `data-i18n`/词条/`t()`；保留现有文案与选择器；可回退 |
| P1-5 | P1 | 性能与轻量优化落地（T-109 O1/O2/O3/O5） | AR-02、AR-03、ST-01 | `ui/index.html:147-169`；`skins.js`/`launcher.js` 加载器；`api.js:1656-1660`；`LocalApiService.StaticFiles.cs:28-86`；`ui-script-order` 守卫与测试 | T-107 登记延迟加载脚本的放宽口；T-106 提供 N≥5 交替复测门禁；O3 为 C# 改动 | 中-高：延迟加载/缓存头涉及脚本顺序守卫、缓存失效与 token 一致性；分步 O1→O5→O3，每步独立可回退；不得放宽现有 `.github/workflows/*` 通过条件 |
| P1-6 | P1 | 前端壳层架构减重与渲染生命周期统一 | AR-01、ST-08、IA-04 复发防护 | `launcher.js` 拆分（路由/视图生命周期/modal/menu/启动流/设置更新区）；统一 `renderView`/`refreshCurrentView`/`disposeView`；移除死接线 | P0-1、P0-2、P1-1 先落地，避免边拆边改行为；不引入构建链/框架（T-103 原则 10） | 高：巨石拆分是回归高风险，必须按「先加统一辅助并替换复制路径→再按职责抽文件」增量做；每个提交可回退，禁止大爆炸式重写 |

### 5.2 P0 方案的改动范围、依赖、风险与回退

#### P0-1 实例工作台子页签/筛选事件解耦 + 统一刷新入口

- **改动范围**：
  1. `ui/js/launcher.js:4259` 的筛选绑定限定到实例列表自己的筛选容器（如 `.top-control .filters .filter` 或给筛选项加专用类），不再匹配 `.inst-subtabs` 里的子页签按钮；保留 `.filter` 的 `active` 样式行为不变，避免触碰 CSS 选择器与视觉回归。
  2. 新增统一刷新函数（如 `refreshInstallationsSurface()`）：重新渲染 `renderInstallationsView()` 后同时调用 `bindInstSubTabs` 与 `bindInstallations`（或直接走 `invalidate('installations'); goTo('installations')` 的既有正确路径），并替换 `1115-1116, 1202-1203, 1344-1345, 4294-4295, 4434-4435` 5 处直接改写；如果操作来自 home 等其他视图，按 `currentView` 刷新当前视图（或 `invalidate(currentView); goTo(currentView)`），并刷新侧栏实例列表（待 P1-1 去掉 8 秒轮询前先显式调用 `SG.sidebarInstances.load()` 或暴露 `reload`）。
  3. 测试：在 `ui/tests/` 增加/补充行为断言——点击子页签后 `#view-installations .inst-card` 仍可见、子页签正确跳转/打开抽屉；复制/删除/创建/安装加载器/注册目录后当前可见视图（home 或 installations）与侧栏计数更新；`bindInstSubTabs` 只绑定一次且子页签可点击。
- **依赖**：无后端/设计依赖；与 P0-2 合并路由方案解耦，可先独立修 bug。
- **风险与回退**：若只限定 `.top-control .filters .filter` 而遗漏其它 `.filter` 用法，可能导致加载器筛选失效——由回归测试覆盖；若新增统一刷新路径与现有 `invalidate` 语义冲突，先以 `goTo('installations')` 既有路径兜底。风险低，可用单文件回退。
- **预期验收**：QA 可在 live-launcher 测试中复现 IA-03/IA-04 修复（修复前点击子页签后卡片 hidden，修复后保持可见且子页签可跳转）。

#### P0-2 导航壳层收口与「实例工作台」单一路由

- **改动范围**：
  1. 最小步骤（不改页面结构）：把 `updateShell` 的 `aria-current` 改成与 `.active` 共用 `navParentOf(nav)`（`launcher.js:4155-4157`）；`wireNav` 忽略点击的判断改为比较 `navParentOf(item.dataset.nav)` 与 `navParentOf(currentView)`，或在点击当前高亮父项时明确回到其默认子页；`goTo` 的 `active` 与 `aria-current` 由同一函数计算（`3194` 与 `4155-4157` 合并）。
  2. 结构收口（推荐按 T-103 §5-1 / T-104 mockup）：把 `home`（Hero/继续 + 队列/新闻）与 `installations`（实例网格）合并为同一「实例工作台」页面（默认 `installations`），子页签列表去掉 `home` 或把 `home` 变为 `installations` 的别名/默认子页签；移除 `instSubTabsHtml('installations')` 无激活项的现状；保留 `data-nav="installations"`、`#view-home`/`#view-installations` 等稳定选择器与旧 hash 兼容（至少一个版本用 `#home` 别名跳转），同步更新 `feature-map.md` 与相关测试。
- **依赖**：合并结构需 T-104/总方案确认最终首页形态（T-104 已有 mockup，但本卡不代替总方案决策）；最小步骤无依赖，可立即实施。
- **风险与回退**：合并页面会动默认路由、深链与大量测试；建议分两个提交（先修 active/aria-current/click guard，再合并页面），保留旧路由别名与 `view` 容器过渡期，测试全绿后再移除旧分支；风险中，可逐提交回退。
- **预期验收**：任意视图（home/worlds/servers/content/skins/news/downloads/settings）下，侧栏 `.active` 唯一且与 `aria-current="page"` 一致；在 home 点击「实例工作台」不再跳到另一个未预期页面（合并后统一回到/停留实例工作台）；冒烟测试覆盖 7 个侧栏项与 hash 直达。

#### P0-3 首页启动主流程单一入口

- **改动范围**：按 T-104 H-01 方向，首页只保留一个主启动 CTA（`#btnPlay` 单击启动 + `#launchMore` 下拉展示启动选项/其他动作），移除或降级重复的 `btnContinueLast` 横幅（若保留为「最近会话」信息条则不放启动按钮，避免两个主入口）；移除「按住 0.8 秒启动」提示或将其改为显式可选设置；统一鼠标/键盘/Enter 的启动触发路径（键盘 click 与鼠标单击同语义，`launcher.js:4071-4115`）；保留 `launchInFlight` 防重入（`launcher.js:3404-3406`）与运行中单击停止的语义；更新 i18n 文案与相关测试（`ui/tests/launcher-*.test.cjs` 需同步）。
- **依赖**：需总方案/T-104 确认采用单次点击 + 下拉、以及长按是否保留为可选（6-direction-b 遗留提示问题见 `06-direction-b.md`）；无后端依赖。
- **风险与回退**：启动误触风险由 `launchInFlight` 与运行态停止按钮兜底；改动集中在 `redesignedHome` 与 `bindHome`，可单文件回退；需防止测试通过旧 `#btnContinueLast` 选择器失效（同步更新测试，不删测试语义）。
- **预期验收**：冷启动到发出启动请求 ≤2 次操作（目标 1 次点击）；鼠标单击、键盘 Enter/Space 触发同一启动逻辑；`#btnPlay` 运行中点击停止不变；无重复启动请求（测试计数 API 调用）。

#### P0-4 空/错/加载状态机与选择器语法统一

- **改动范围**：定义一套统一状态钩子与视觉组件（建议在现有 `ui/css/pineglow-state-components.css` 风格上收口，不引入新框架）：容器带 `data-state="loading|ready|empty|error"` 与 `data-<domain>-empty` / `data-<domain>-error`（保留现有 `data-pt-*` / `data-ss-*` / `data-news-state` 作为兼容别名），重试按钮统一 `[data-retry]`（已有 `data-retry-btn`/`data-pt-retry`/`data-ss-retry`/`#newsRetry` 保留映射）；加载完成前只允许骨架/加载态（禁止空态）；content 空态补 CTA（如「切换来源/去下载页/清空搜索」，按空态原因选择），并给 content 空/错/加载加可枚举 `data-*`；downloads/news/playtime/screenshots 保留现有重试入口与 `aria-live/role=alert`。
- **依赖**：T-103 B3；与 T-107 的 token/selector 约束、T-106 的视觉/空态断言对齐；不改后端。
- **风险与回退**：选择器别名层可先包裹旧结构，再逐视图切换，避免一次性大改 CSS；每个视图的 loading→empty→error 转换需回归测试（含延迟响应模拟）；可逐视图回退。
- **预期验收**：`ui-visual-contract.test.cjs` 或新测试逐视图断言 loading 期间不出现空态、空态有 CTA、错误态有原因 + 重试；T-106 可用同一组 `data-*` 钩子跑所有视图空错态场景。

### 5.3 P1 方案的改动范围、依赖、风险与回退

#### P1-1 状态与请求架构收敛

- **改动范围**：
  1. `loadState()` 增加 in-flight promise 合并与请求序号保护（`launcher.js:61-97`）：并发调用共享同一次 `/api/state`，只有最新请求可写 `STATE`；侧栏实例列表改为消费注入的 `STATE`/刷新回调（`sidebar-instances.js:75-85`），去掉 8 秒整表轮询（`sidebar-instances.js:141-143`）或改为事件驱动（新建/删除/复制/导入/启动后由 launcher 通知刷新）。
  2. 去掉冷启重复请求：`renderHome` 与 `goTo('home')` 二选一调用 `refreshHomeStats`（`launcher.js:432,3198`）；首页队列与胶囊轮询共享首次任务数据（`launcher.js:4061,4121-4125` 与 `downloads.js:52,1600-1604`），空闲时推迟初始轮询；`getWorlds()` 接受传入实例映射或由后端返回，去掉 `/api/worlds` 后的 `/api/instances`（`api.js:739-742`）。
  3. 统一 hidden 生命周期：下载任务轮询（`downloads.js:911-935`）、日志自动 tail（`log-viewer.js:481-485`）复用 `document.hidden`/`visibilitychange` 暂停，参考 `dynamic-island.js:699-738`；胶囊隐藏时不空转 3 s 定时器（`downloads.js:1588`）。
  4. 选中实例持久化：明确产品语义；若要持久化，需后端提供写 `config.selectedInstanceId` 的接口（或把选择写入配置），前端在 `selectInstance`、卡片点击、`#pfVersionSelect` 变更时持久化并以服务端回读为准；若不持久化，则把「默认」徽标改为「当前」等不误导文案。**该子项需后端/PMO 决策，前端不自行造接口**。
- **依赖**：P0-1/P0-2；选择持久化依赖后端接口确认；hidden 暂停无依赖可先做。
- **风险与回退**：状态合并涉及启动时序与失败重试，需保留 `loadState` 失败不缓存、`PERF-01` 导航代次校验；先做无共享状态变化的去重与 hidden 暂停（低风险），再做侧栏状态单源化；可分别回退。
- **预期验收**：T-109 O2 目标：冷启 `state/stats/downloads` 各 1 次；首屏总请求 ≤39（O4 后 ≤37）；hidden 时相关轮询请求计数 0；选择持久化以决策后的口径写测试。

#### P1-2 命令面板补全与动作注册表单一来源

- **改动范围**：抽取统一动作注册表（视图 7 项 + 实例菜单 15 项 + 设置 10 个子分区 + 最近实例，来源为 `feature-map.md` §1/§3/§6、`launcher.js:1065-1087,4136-4142`、`settings.js:496-506`）；菜单渲染、命令面板、快捷键提示都从同一注册表读取（15 个既有 `data-menu-action`/id/回调不变）；面板支持组合框/列表语义（`role="combobox"` + `aria-controls` + `role="listbox"`/`option` + `aria-activedescendant`）、键盘上下/Enter/Esc、分组与快捷键显示；修补 `openCommandPalette` 的 modal 占用提示（不静默失败）；实例动作按当前选中实例生成，最近实例取 `/api/stats` 数据；不新增后端接口。
- **依赖**：P0-2 路由稳定；T-103 B1 清单；已有 `SG.__test__` 钩子与实例菜单动作表。
- **风险与回退**：动作回调 currently 直接绑定在 DOM 上，抽注册表时要保持「菜单有、面板没有」不再发生；可先菜单与面板双读注册表、再移除重复定义，逐动作迁移；不改稳定选择器/id，可回退。
- **预期验收**：注册表枚举断言 7+15+10+最近实例数量与 `feature-map` 一致；任一动作从 Ctrl+K 起 ≤3 次交互到达；Esc 关闭面板焦点回触发元素；原有实例菜单测试全绿。

#### P1-3 键盘、焦点、无障碍与确认体系统一

- **改动范围**：
  1. `settings.js` 的 `rerenderInPlace` 改成分区级更新或重渲染前后保存/恢复 `#contentPanel.scrollTop` 与焦点（按 `id`/`data-*` 重新定位），`openAccountSwitcher` 切换账号后不再渲染隐藏的设置页（`settings.js:132-137,443-445`）。
  2. 批量更新决策层（`launcher.js:1547-1576`）补独立 Esc/Tab 焦点陷阱与关闭后的焦点归还，Esc 只关决策层；与 `modalKeyHandler` 的栈式管理约定一致。
  3. 侧栏 listbox 补方向键/Home/End 与焦点同步（`sidebar-instances.js:57-72`），或改成语义正确的按钮列表；分隔条补 `aria-valuenow/min/max` 并在键盘/拖动后更新（`sidebar-resize.js:19-25,59-63`）；设置平滑滚动遵循 `prefers-reduced-motion`（`settings.js:715`）。
  4. 原生 `confirm` 逐步替换为应用内确认对话框（复用 `openModal`、焦点陷阱与危险按钮文案；删除实例双确认合并为一次带存档数量的危险确认，保留二次确认分支仅在关联存档时按需展示），优先替换实例删除/复制、版本删除、存储清理、账号删除；不得移除危险操作的确认语义。
- **依赖**：无后端；需与 T-104/T-108 视觉/动效规范一致；与 P0-4 的 modal/状态组件可共用。
- **风险与回退**：原生 confirm 替换量大，按模块逐个替换并保留旧路径回退；焦点恢复需覆盖被重渲染替换的 DOM（以 `document.contains` 检查）；每个浮层补 Playwright/Node 测试断言。
- **预期验收**：所有浮层 Esc 只关最上层、Tab 不逃逸、关闭后焦点回触发元素；设置页操作后滚动与焦点保持；listbox 方向键可用；分隔条读出当前宽度；危险操作全部走应用内对话框并有测试。

#### P1-4 外壳与侧栏本地化补全

- **改动范围**：给 `ui/index.html` 中缺失的静态文本/placeholder/aria-label/title 补 `data-i18n`/`data-i18n-*`（窗口按钮 26-28、快速操作 title 40、侧栏搜索/筛选 43-44、实例列表 52、添加实例 53、账户按钮 89、折叠菜单 105、音效 109、打开目录 111）；给 `sidebar-instances.js:50,54,83,125,136` 的硬编码中文换 `SG.t(...)` 并补中英词条；在 `ui/tests/` 加静态断言（外壳中无无 `data-i18n` 的中文静态文本，运行期 `sidebar-instances` 不再写死中文）。
- **依赖**：无；与 P0-2 合并路由时一起更新 DOM 更省事，但可独立做。
- **风险与回退**：新增词条需保持现有 zh 文案不变（避免视觉/测试漂移）；逐元素改动，低风险可回退。
- **预期验收**：切换到 EN 后外壳/侧栏无残留中文（许可证/品牌名除外）；`aria-label`/`title`/`placeholder` 同步切换；静态扫描测试通过。

#### P1-5 性能与轻量优化落地（对应 T-109 O1/O2/O3/O5）

- **改动范围**：
  1. O1：`ui/index.html:147-149` 不在首屏加载 three/skin3d-core/skin3d，改为进入 skins 时按序按需加载（three → core → skin3d），首次加载失败走现有 `showFallback`（`skins.js:135-156`）；同步脚本顺序守卫与测试（需 T-107 登记延迟加载放宽口，保留顺序断言与全量登记）。
  2. O5：live 模式不加载/不构造 `api-mock.js`（`index.html:152`、`api.js:1656-1670`），保留 file:// 验收与测试夹具路径及 `SG.apiAllowMockFallback` 显式降级（可延迟加载 mock）；同样受脚本顺序守卫约束。
  3. O3（后端/宿主）：`LocalApiService.StaticFiles.cs:28-86` 增加 gzip/Brotli 协商、ETag/Last-Modified/304 与合适 Cache-Control；`index.html` 因注入会话 token 保持不可缓存（`81-84`）；单文件 `UiBundle` 解包路径已带版本+内容哈希可做长缓存（`UiBundle.cs:220-249`）。
  4. 待 O1/O5 之后在 T-106 门禁下复测性能目标（§6），再评估 O2（本方案 P1-1）与 O4（app-icon 三次请求）的收益。
- **依赖**：T-107 明确延迟脚本登记方式；T-106 提供 N≥5 交替复测与真实 WebView2 通道；O3 为 C# 改动与测试；不违反 `.github/workflows/*` 通过条件，不引构建链。
- **风险与回退**：脚本顺序/资源闭包/测试夹具需同步，否则会出现「首页不加载、skins 白屏」；先改测试与加载器、再加延迟；O3 缓存头错误会导致升级后旧 UI 或 token 被缓存（需 `index.html no-store` 测试）；按 O1→O5→O3 分步提交回退。
- **预期验收**：§6 目标表中的首屏脚本字节、TaskDuration、DCL/FCP、长任务、请求数项达标；skins 首次 3D 仍可用且有降级；`ui-script-order`/closure/inventory/CSS token 全绿。

#### P1-6 前端壳层架构减重与渲染生命周期统一

- **改动范围**：在完成 P0-1/P0-2/P1-1 后，把 `launcher.js` 按职责渐进拆分为独立模块（如 `shell/router`、`shell/modal`、`shell/menu`、`instances/launch`、`settings/update` 等；沿用现有 `SG.*__wire` 单向注入协议与 `ui-script-order.cjs` 单一清单，不引入 bundler）；统一视图生命周期接口（`render/bind/dispose/refresh`，`goTo` 只通过一个 `refreshCurrentView()` 刷新，不再由业务回调直接写 `view-*.innerHTML`）；清理死接线（`launcher.js:4197,4765-4769`）；为拆分后的模块补 `SG.__test__` 行为测试与 `ui-script-order` 守卫。
- **依赖**：P0-1/P0-2/P1-1 先落地；T-107 脚本顺序清单与新模块规则；不引入构建链（T-103 原则 10）。
- **风险与回退**：巨石拆分易引入加载顺序/注入项遗漏（历史事故 `live-launcher.cjs` 曾漏加载两个视图脚本）；必须小步、每步跑全量前端测试与 inventory 双向一致检查，保留旧入口薄委托直到测试全部迁移；按提交回退，不做大爆炸重写。
- **预期验收**：`launcher.js` 行数/职责显著下降（例如目标 ≤2,500 行，需按拆分阶段评估，不写死数字）；所有视图仍通过 `feature-map` 稳定选择器可达；`ui-script-order`、inventory、closure、现有前端测试全绿；无新增裸 `innerHTML` 写入业务视图路径。

### 5.4 现有门禁与约束对照（本方案不违反，需放宽处只登记）

- **脚本顺序守卫**：`ui/tests/ui-script-order.test.cjs:37-42,74-86,90-100,139-150` 要求 `SCRIPT_ORDER` 与 `index.html` 的 `<script src>` 逐项一致、`ui/js/*.js` 全部登记、`three` 在 `skin3d.js` 之前、`launcher.js` 最后；`ui/tests/helpers/live-launcher.cjs:76-78` 仍加载全部非 vendor 脚本。P1-5 的 O1/O5 会触及这些断言，须由 T-107 登记「延迟加载脚本」的放宽口（保留登记和顺序断言），**本卡不改测试、不放宽门槛**；T-107 正式文档编写时尚未产出，以当前脚本为准。
- **资源闭包**：`scripts/check-ui-resource-closure.cjs` 要求入口/CSS/JS 引用的本地静态资源全部存在。P1-5 延迟加载脚本须保留在 `ui/` 且用可扫描的静态路径引用，不得用拼接路径绕过；P0-4 合并/状态容器变更不得移除既有资源引用。
- **CSS token / 选择器 / glass 预算**：`scripts/check-css-tokens.cjs:4` 当前只列 `figma.css`/`pineglow.css`/`redesign.css`（`visual-overlay.css` 不在列表），非 `:root` 不得出现字面色值；`docs/design/ui-premium-glass-v1.4.md:9` 规定 backdrop 上限 6 处且只给浮层（T-109 实测当前首页 `backdropNodes=6` 已在上限）。P0-4 新增状态组件只能用语义 token、不得新增 backdrop/玻璃层；选择器/id 保持 `feature-map` 稳定集合。
- **测试清单双向一致**：`scripts/test-inventory.txt` 是前端测试文件清单；P0/P1 若新增 `*.test.cjs` 须同步该清单与 `run-inventory-tests` 双向断言；不得删除或淡化既有测试（如 `a11y-keyboard.test.cjs`、`ui-script-order.test.cjs`、`ui-visual-contract.test.cjs`）。
- **verify-ui 与硬约束**：任何 `ui/**` 落地前按 `AGENTS.md` 跑 `node scripts/gates.cjs --only inventory,css-tokens,closure`、`ui-smoke`/真实 WebView2 验证并写明未验证项；不改 `.github/workflows/*` 通过条件、不引入构建链/外部 UI 库/CDN/遥测（T-103 原则 10）；P0/P1 均为方案，本卡只交文档。

## 6. 性能目标（可量化；供 T-106 验收门引用）

### 6.1 基线与口径来源

- **运行性能基线**取自 T-109：`docs/design/overhaul-2026-12/08-perf-preliminary.md` §3.3（A/B 首屏）、§3.4（视图切换/FINAL DOM）、§3.5（静态资源）与 `docs/evidence/v15/T-109-perf-probe/probe-out.txt` 原文行号；A = 现状（含 three.js），B = 阻断 three.js / skin3d*。环境为本地 mock 静态服务 + Edge 159 headless（`--disable-gpu`）、1280×820、DPR 1、A/B 各 1 次、固定先 A 后 B；**不是真实 WebView2 / 单文件 EXE，也不是启动器 EXE 端到端冷启**。
- **T-109 局限继承**：A/B 单样本与顺序混杂、CDP `Performance.getMetrics` 的 `Nodes`/`Documents`/`Frames`/`JSHeapUsedSize` 不可跨运行比较（B 组反而更大），页面 DOM 应使用 `DOM.elements`；mock 数据量极小（2 实例、空账号/下载/主题）；T-109 未采集 console error/网络失败/CPU profile。T-106 必须按 §6.3 补测与校准，不能直接把本文单样本当作稳定基线。
- **目标值口径**：本文目标与 T-109 §6.1 建议一致（首屏脚本字节、TaskDuration、DCL/FCP、长任务、请求数）；T-109 中未定数值的视图切换、交互/无障碍目标由 T-105 补上初值，**均标注为 T-106 用 N≥5 交替复测校准前的目标，不改变 T-109 原始数据，也不降低任何现有门禁**。

### 6.2 运行性能目标表（指标 / 口径 / 当前基线 / 目标值 / 测量方法）

| 编号 | 指标 | 口径 | 当前基线（T-109） | 目标值（T-105 建议，交 T-106 校准） | 测量方法 / T-106 门禁 |
|---|---|---|---|---|---|
| PF-01 | 首屏率先加载脚本字节 | `resources` 中 `initiator=script` 的 `encodedBodySize` 求和；导航到首页、readyState complete 后 2.5 s 窗口 | A（含 three）1,671,046 B / 23 个脚本；B（阻断 three 三件套）988,212 B / 20 个脚本（`probe-out.txt:51,100`；`08` §3.3） | 首屏不加载 three 三件套（0 B）；首屏脚本总量 ≤1,000,000 B | CDP `PerformanceResourceTiming` 求和（`probe.mjs` 同法）；静态侧可对 `index.html` 首屏 script 引用+磁盘字节求和做快检；N≥5 中位数 |
| PF-02 | 首屏主线程 `TaskDuration` | CDP `Performance.getMetrics`，Page.navigate 后 readyState complete + 2,500 ms 稳定窗口 | A 0.362 s；B 0.105 s（`probe-out.txt:48,97`；A/B 各 1 次） | ≤0.15 s（N≥5 中位数；先按 T-106 校准） | CDP `Performance.getMetrics`，交替顺序（ABBA/随机）N≥5，报告 median/p95；同步记录 OS/CPU/Node/Edge 版本 |
| PF-03 | 首屏 `dcl` | Navigation Timing `domContentLoadedEventEnd` | A 285 ms；B 97 ms（`probe-out.txt:47,96`） | ≤150 ms | 同上；Navigation Timing 取 `performance.getEntriesByType('navigation')[0]` |
| PF-04 | 首屏 `fcp` | Paint Timing `first-contentful-paint` | A 272 ms；B 144 ms（`probe-out.txt:47,96`） | ≤180 ms | 同上；Paint Timing `getEntriesByType('paint')` |
| PF-05 | 首屏长任务 | `PerformanceObserver('longtask')` count / total ms（阈值 ≥50 ms） | A 1 次，start 311 ms，dur 58 ms，total 58 ms；B 0 次（`probe-out.txt:52,101`） | 首屏 0 次 / 0 ms（任何单次 ≥50 ms 失败）；长任务 attribution 记录到具体脚本/函数 | `probe.mjs` 同法 + `longtask` attribution 或 CDP Tracing/Profiler，用于归因 H4；N≥5 |
| PF-06 | 首屏 HTTP 请求数与重复端点 | 服务端 `REQ GET` 行或 `resources` 条目计数；同一路径重复次数 | A 服务端 43 次请求（`/` 1 + 静态 28 + API 12 + 多余 app-icon 2）；A/B 中 state/stats/downloads 各 2 次、`/api/worlds` 后附带 `/api/instances`；11 条 fetch 合计 1,207 B（`probe-out.txt:1-44,55-93,51,100`） | `state`/`stats`/`downloads` 各 1 次；首屏总请求 ≤39（完成 O4 后 ≤37）；`/api/instances` 附带请求 0 次 | 本地 mock/真实服务端请求日志计数；行为测试断言（live-launcher `calls`）；真实 WebView2 通道复核时延 |
| PF-07 | 冷启 DOM / 样式 / 玻璃预算 | 页面求值：`document.getElementsByTagName('*').length`、`styleRules`、带 `backdropFilter` 的节点数、无限动画节点数 | 冷启：295 元素 / 2,609 规则 / 6 backdrop / 0 无限动画 / 0 skeleton；访问 6 视图后 `FINAL DOM nodes` 810（`probe-out.txt:50,53,154-169`；`08` §3.4） | 冷启 DOM ≤295（不回归；新视觉落地需 T-104 评审修订）；`styleRules` 不高于基线；`backdropNodes ≤6`（硬上限）；`animatedInfinite=0`；隐藏视图 DOM 累积不高于 810（T-106 复测后校准） | 页面求值（非 CDP `metrics.Nodes`）；N≥5；CSS 扫描白名单配合 `ui-visual-contract.test.cjs` / `verify-ui` |
| PF-08 | 视图切换耗时 | 点击 `.nav-item[data-nav]` → 目标 `.view` 可见且 `innerHTML.length > 20` → 一帧 `requestAnimationFrame` | skins 159 ms、settings 76 ms、playtime 41 ms、content 38 ms、installations 30 ms、downloads 22 ms（重载后顺序点击 6 视图各 1 次；`probe-out.txt:154-168`） | 非 skins 首次视图 ≤100 ms；skins 首次（含按需加载 3D 初始化）≤200 ms；均为 N≥5 中位数并单列 skins | 同一 CDP 脚本、固定顺序改为随机顺序重复 N≥5；skins 分「首开/再进」；需在按需加载落地后复测 |

### 6.3 交互与无障碍量化目标（同交 T-106 门禁）

| 编号 | 指标 | 口径 | 当前基线 | 目标值 | 测量方法 |
|---|---|---|---|---|---|
| PF-09 | 冷启到开玩操作数 | 从首屏可交互到发出 `launchInstance` 请求的用户动作数（点击/按键/长按） | 首页存在两套入口：`#btnContinueLast` 1 次点击即可，`#btnPlay` 鼠标按住 0.8 s 或键盘/程序化 1 次 click（`launcher.js:472,485-488,4056-4115`） | 主路径 ≤2 次操作（目标单入口单击 1 次可达）；长按不得作为唯一路径 | live-launcher 场景计数 click/keydown 事件至 API 调用；真实 WebView2 手工+CDP 复核；与 T-103 原则 1 对齐 |
| PF-10 | 命令面板覆盖率 | 面板可索引的视图/实例动作/设置子分区/最近实例数量；目标动作从 Ctrl+K 起的交互步数 | 15 条（9 个页面 + 6 个快捷动作；`launcher.js:4171-4177`）；无实例菜单 15 动作、无 10 设置子分区、无最近实例 | 覆盖 7 个一级视图 + 15 个 `data-menu-action` + 10 个设置子分区 + 最近实例；任意目标（含实例动作）≤3 次交互可达 | 动作注册表枚举测试（与 feature-map §1/§3/§6 比对）+ 命令面板 DOM/键盘测试（方向键、Enter、Esc、焦点归还） |
| PF-11 | 隐藏页面轮询/请求 | `document.hidden=true` 时相关轮询发出的请求数（或定时器触发次数） | 灵动岛已暂停（`dynamic-island.js:710-738`）；下载页 2 s 任务轮询与日志自动 tail 未暂停（`downloads.js:911-935`、`log-viewer.js:481-485`）；胶囊 hidden 时仍每 3 s 唤醒（`downloads.js:1588`） | hidden 期间相关端点请求数 = 0，相关定时器不唤醒（或仅延迟原子操作） | 单测 mock `document.hidden` + visibilitychange 计时计数；CDP 模拟隐藏页；与 T-106 的「页面隐藏暂停 tick」断言合并 |
| PF-12 | 浮层键盘/焦点契约 | 浮层类型枚举（modal/drawer/menu/palette/嵌套决策层）的 Esc 只关最上层、Tab 陷阱、关闭后焦点回触发元素比例 | modal/drawer/menu 已具备（`launcher.js:620-704,1031-1045`）；嵌套批量更新决策层缺 Esc/焦点归还（ST-06）；设置整页重渲染丢焦点/滚动（ST-05） | 100% 浮层通过三类断言；重渲染操作后焦点/滚动保持（按组件白名单验证） | `ui/tests/a11y-keyboard.test.cjs` 扩展 + 新浮层枚举测试；`verify-ui` 在真实 WebView2 复核关键路径 |

> 错误类指标：T-109 探针**没有采集** console error / `Runtime.exceptionThrown` / `Network.loadingFailed` / HTTP 4xx/5xx（末尾 EPERM 是临时目录清理异常，不是页面错误），因此本文不填造基线；T-106 应按其基线要求补 `错误数 = 0（未捕获异常/失败请求）` 的采集与门禁（参考 `08-perf-preliminary.md` §6.2）。

## 7. 未验证与边界

1. **本卡未重跑浏览器/真实 WebView2**：缺陷为 `45b914d` 代码静态走查结论，行号与逻辑已逐条核对，但未在真实 WebView2/单文件 EXE 上复现每个交互；性能基线仅引用 T-109 的单样本 mock+Edge headless 数据，其局限（顺序混杂、`--disable-gpu`、无 CPU profile/错误采集、数据量极小、非宿主冷启）全部继承。
2. **T-105 待核项基于后端源码检索**：B4/B6/B5/B8/B9 的结论是「当前代码中未找到相应 DTO/接口/字段」；若后端在其他分支已有等价能力，实施前需以目标 commit 重新核对。
3. **P0-1/P0-2 的具体 UI 形态需结合 T-104/T-108 设计稿与总方案确认**：本文给出推荐方向（T-103 §5-1、T-104 H-01：单一实例工作台/Play 页、单次点击启动 + 下拉），不代替总方案; 实施时需保持 `docs/feature-map.md` 的稳定选择器并同步文档。
4. **门禁口径待 T-107 正式文档**：编写时 `docs/design/overhaul-2026-12/` 下尚无 T-106/T-107 文档；§5.4 依据当前 `scripts/gates.cjs`、`check-ui-resource-closure.cjs`、`check-css-tokens.cjs` 与 `ui/tests/` 代码，T-107 定稿后以其为准；任何放宽口（延迟加载脚本、选择器调整）都须登记，不得由实施者自行放宽。
5. **未覆盖**：T-103 的 P2 项（B11 深链/B12 设置搜索/B13 Quick Play/B14 密度）、后端 API 变更设计、真实网络下新闻/内容/下载的时延与错误率、reduced-motion 真机表现、英文界面全量走查、高 DPI/小窗口布局；这些留给 T-106/后续实施卡。

## 8. 依据文件

- `docs/design/overhaul-2026-12/01-benchmark-product.md`（T-103：原则 1/3/6/7/8/9、B1/B3/B10、§5 交互契约、§4.3 待核项）
- `docs/design/overhaul-2026-12/02-visual-audit.md`（T-104：H-01 等）
- `docs/design/overhaul-2026-12/03-design-language.md`、`06-direction-b.md`、`07-motion-spec.md`（T-104/T-108：token/组件/动效与降级）
- `docs/design/overhaul-2026-12/08-perf-preliminary.md` 与 `docs/evidence/v15/T-109-perf-probe/probe-out.txt`、`docs/evidence/v15/T-109/analyze-out.txt`（T-109）
- `ui/**`（基线 `45b914d`）、`docs/feature-map.md`、`docs/open-items.md`、`AGENTS.md`、`dev/PineglowLauncher/**`（仅 §4 待核项与 §6 静态服务依据）
- 交付与自查记录：`docs/evidence/v15/T-105/交付说明.md`、`文件清单与哈希.txt`、`行号与数字核对.txt`
