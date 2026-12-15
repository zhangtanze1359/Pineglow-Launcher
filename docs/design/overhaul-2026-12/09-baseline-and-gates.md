# v1.5 UI/UX 革新 · 09 性能/稳定性/可访问性量化基线与自动验收门设计（T-106 阶段1）

> 状态：**只读测量 + 自动验收门方案**，2026-12-16（UTC+8）。
> 基线：`main@7da29c5be96155cac6ab2b877da1c8b62d724a2f`（T-105 收口提交；`git diff 45b914d..7da29c5 -- ui dev scripts .github` 为空）。
> 测量位置：独立工作树 `D:/Projects/_worktrees/pg-t106-7da29c5`（`git worktree add --detach ... 7da29c5`，`git status` 干净，未在原 `witty-mendel` 工作树开工）。
> 边界：**未改 `ui/**`、`dev/**`、`scripts/**`、`.github/**` 业务/门禁代码；未改现有门禁规则或 `.github/workflows/*` 通过条件；未 `git commit` / `git push`**。本卡只交付基线文档、原始输出与门禁方案（`gate-eval.mjs` 是只读参考评估器）。
> 测量时间：2026-12-16 04:11–04:16（UTC+8）；运行时 7 轮样本（2026-12-15T20:13:14Z 起，约 44 秒完成；每轮 ~6.2–6.5 秒）。

## 1. 结论摘要

1. **四类基线均有数值（N=7，独立工作树 + 本地 mock 静态服务 + Edge 159 headless）**：
   - **体积**：入口静态闭包 28 个文件、raw **2,124,749 B**（gzip 581,688 B / br 530,490 B），其中 23 个脚本 **1,671,046 B**（three 三件套 682,834 B，仍全部在首屏入口且 `defer`）、4 个 CSS 407,159 B、图标 46,544 B；冷启运行时首屏脚本 encoded **1,671,046 B**、CSS 407,159 B、fetch 12 条 1,529 B，服务端收到 **42–43 次请求**（差异仅来自 `app-icon` 额外请求 2–3 次）。
   - **节点**：冷启 DOM **295** 元素、样式规则 **2,609**、带 `backdrop-filter` 节点 **6**（=玻璃预算上限）、无限动画 **0**、骨架屏 **0**、canvas **0**；按固定顺序切换 6 个视图后 DOM 累积到 **810**，样式规则/backdrop 不变（2,609 / 6）。
   - **耗时**（7 轮中位数）：`dcl 190 ms`、`fcp 192 ms`、`load 196 ms`、主线程 `TaskDuration 0.24 s`、`ScriptDuration 0.04 s`、`LayoutDuration 0.11 s`、`RecalcStyleDuration 0.03 s`、首屏长任务 **0 次 / 0 ms（7/7）**；六视图切换中位数 `skins 134.8`、`downloads 20.1`、`content 17.9`、`playtime 39.5`、`settings 60.5`、`installations 28.0 ms`。
   - **错误**：7 轮冷启 + 7 轮六视图切换中，`console.error`、未捕获异常、未处理 rejection、CDP 异常/错误日志、失败请求、HTTP ≥400 全部 **0**；每轮浏览器均正常退出、临时 profile 清理完成，脚本 exit code 0。
2. **可访问性补充基线（DOM 静态审计，非 WCAG 合规结论）**：冷启/六视图后有名称缺失的可见交互控件恒为 **1 个**（`button.pg-island-pill`）；无标签可见表单字段 **0**、无 `alt` 图片 **0**、重复 `id` **0**；`html lang=zh-CN`；`nav-item.active` 与 `aria-current` 在冷启时不同步（`active=[installations]`、`aria-current=[]`），六视图切换后同步（均为 `installations`）。
3. **自动验收门分两阶段**：**Phase 0（基线回归门，即日可用于后续改动）11 门全部通过（`gate-eval.mjs --phase 0` exit 0）**；**Phase 1（T-105 PF-01..12 / T-109 O1–O5 目标门，对应优化落地后逐门启用）在基线上 6/10 通过、4 门按预期 FAIL**（V1 脚本预算、V4 重复请求、T1 冷启耗时、A1 可访问性目标）。阈值只收紧不放宽；不降低任何现有门槛（`inventory`/`css-tokens`/`closure`/C# 原样保留），不改 workflow 通过条件。
4. **与 T-109 单样本的校准差异**：T-109（A 组含 three，单样本、A→B 顺序）记录 `dcl 285 / fcp 272 / TaskDuration 0.362 / 长任务 1×58 ms`、视图切换 `skins 159 / settings 76 / …`；本次每轮全新浏览器进程、N=7 取中位数、视图切换轮询 5 ms（T-109 为 25 ms）、mock 版本号对齐当前 `1.4.0`，因此耗时更低、长任务未复现。**本表以 T-106 N=7 校准值为门禁基线；T-105 的 PF-01..12 目标值保持不变作为 Phase 1 目标**。T-109 原始数据未修改。

## 2. 测量环境、方法与样本

### 2.1 环境（原始记录：`docs/evidence/v15/T-106/env.txt`、`runtime-raw.json` 的 `meta`）

| 项 | 值 |
|---|---|
| 时间 | 2026-12-16 04:11–04:16（UTC+8）；运行摘要生成时间 `2026-12-15T20:13:14Z`（=04:13:14 +08:00） |
| 基线提交 | `main` / 独立工作树 `7da29c5be96155cac6ab2b877da1c8b62d724a2f`；工作树 `git status` 干净；主树 `ui/dev/scripts/.github` 无改动 |
| 独立工作树 | `D:/Projects/_worktrees/pg-t106-7da29c5`（detached at `7da29c5`，按 `AGENTS.md` 在 `_worktrees/` 下测量，不在主树得测试/性能结论） |
| 操作系统 | Windows 11 专业工作站版 10.0.26200（x64） |
| CPU / 内存 | AMD Ryzen 9 7940H w/ Radeon 780M Graphics（16 逻辑核）/ 15.2 GiB |
| Node.js | v24.19.0（使用内置 WebSocket 直连 CDP，零第三方依赖） |
| 浏览器 | `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe` 159.0.4402.55；User-Agent `…HeadlessChrome/159.0.0.0…Edg/159.0.0.0` |
| 启动参数 | `--headless=new --disable-gpu --disable-extensions --no-first-run --no-default-browser-check --hide-scrollbars --window-size=1280,820 --remote-debugging-port=<空闲端口> --user-data-dir=<每轮新建> --remote-allow-origins=* --disable-background-networking --disable-sync --mute-audio about:blank` |
| 视口 | 1280×820，DPR 1（`Emulation.setDeviceMetricsOverride`）；`Network.setCacheDisabled=true` |
| 静态服务 | 脚本进程内 `http.createServer`（127.0.0.1 随机端口），托管独立工作树 `ui/`；仅 `index.html` 把 `__PINEGLOW_SESSION_TOKEN__` 替换为 `t106-token`；**不压缩、无 ETag/Last-Modified、`Cache-Control: no-store`** |
| mock API | 本地按路径返回固定 JSON：2 个实例（`i1` 探针实例 / `i2` 第二个实例）、1 条新闻、空账号/下载/主题/世界/服务器/Java/skins 等；`appVersion=1.4.0`、`selectedInstanceId=i1`；**无外部网络请求** |
| 缓存/顺序 | 每轮（run 1..7）**全新 Edge 进程 + 全新 user-data-dir**；冷启 `Page.navigate('/')` → 等 `document.readyState === 'complete'` → 固定等待 2,500 ms 采集；之后**再次导航**（同 URL、禁缓存）→ 等 complete + 2,000 ms → 固定顺序点击视图 `skins→downloads→content→playtime→settings→installations`（每步轮询 5 ms + 一帧 `requestAnimationFrame`）。视图顺序与 T-109 相同，便于对照 |

### 2.2 方法与口径

- **静态体积**（`static-audit.mjs`，纯读盘）：解析 `ui/index.html` 的 `<link rel=stylesheet>`、`<script src>` 与 `assets|vendor` 引用，按文件去重求和；同时算 `gzip(level=9)` 与 `brotli(quality=6)` 理论值（与 T-109 `analyze.mjs` 同口径）。
- **运行时体积**：CDP `PerformanceResourceTiming`（`performance.getEntriesByType('resource')`）的 `encodedBodySize` / `transferSize` 按 `initiatorType` 汇总；服务端同步记录每个请求（含 `/api/*`），用于请求数与重复端点核对。**不采用 CDP `Performance.getMetrics` 的 `Nodes` / `JSHeapUsedSize` 作为页面基线**（T-109 已证实跨运行不可比，本表只作参考记录）。
- **节点**：页面求值 `document.getElementsByTagName('*').length`、`document.styleSheets` 规则数、`getComputedStyle(e).backdropFilter` 含 `blur` 的节点数、`animationIterationCount === 'infinite'` 且 `animationName !== 'none'` 的节点数、`.news-skeleton-card,.loading-state` 数、canvas 数。
- **耗时**：Navigation Timing（`domContentLoadedEventEnd` / `loadEventEnd` / `responseEnd` / `domInteractive`）、Paint Timing（`first-contentful-paint` / `first-paint`）、CDP `Performance.getMetrics`（`TaskDuration` / `ScriptDuration` / `LayoutDuration` / `RecalcStyleDuration`）、`PerformanceObserver({type:'longtask', buffered:true})`（≥50 ms 任务，含 `complete` 后 2,500 ms 稳定窗口内任务）；视图切换为页面内 `performance.now()` 从点击 `.nav-item[data-nav]` 到目标 `.view` 可见且 `innerHTML.length > 20` 并等一帧 rAF。
- **错误**：双通道采集——页面内注入（`window 'error'` 捕获、`unhandledrejection`、包装 `console.error`）与 CDP（`Runtime.exceptionThrown`、`Runtime.consoleAPICalled(type=error|assert)`、`Log.entryAdded(level=error)`、`Network.loadingFailed`、`Network.responseReceived(status≥400)`）；冷启阶段覆盖导航→稳定窗口，视图切换阶段覆盖 6 次点击（在重载完成并静置 2,000 ms 后取差值）。
- **可访问性补充审计**：页面内 DOM 静态求值（可见交互控件可访问名称、可见表单字段标签、图片 `alt`、重复 `id`、`html lang`、landmark、标题层级、`.nav-item.active` 与 `aria-current` 集合、`aria-live` 数量）。**不是 WCAG 合规审计**（无 axe-core、无对比度计算、无读屏/键盘实测）。
- **样本量**：运行时 N=**7** 轮（≥5）；静态与既有门槛各 1 次（确定性结果）；原始逐轮数据见 `runtime-raw.json`（含每轮完整 resources、长任务、错误明细、视图切换结果）。

### 2.3 与 T-109 探针的口径差异（不影响 T-109 原始数据）

1. 每轮全新浏览器进程与用户目录（T-109 同一进程内 A→B→重载后视图切换）；N=7 取中位数/最小/最大/p95（T-109 各 1 次）。
2. 视图切换轮询 5 ms（T-109 为 25 ms），因此切换耗时系统性偏低；旧 `probe-out.txt` 原样保留不改。
3. mock 的 `appVersion`/`update/status.currentVersion` 改为当前代码版本 `1.4.0`（T-109 为 `1.0.11`）；补齐了 `{tasks:[]}`、`{worlds:[]}` 等空数组字段；API 请求日志按 pathname 统计，资源按 pathname 归并（T-109 过滤了含 `?` 的条目）。
4. T-109 A 组服务端 43 次请求含 3 次 `app-icon`；本次 7 轮中 `app-icon` 出现 2 次（4 轮）或 3 次（3 轮），总线 42–43 次。**`app-icon` 额外请求次数在冷启窗口内不稳定（2–3 次）是实测事实**，门禁按分布上限（≤3）与目标（≤1）设计。

## 3. 量化基线（四类指标 + 可访问性补充）

> 原始输出位置统一为 `docs/evidence/v15/T-106/`：`static-out.json` / `static-out.txt`（静态）、`runtime-raw.json`（7 轮原始数据 + 聚合）、`runtime-summary.txt`（人读摘要）、`existing-gates.json`（现有门槛现状）、`env.txt`（环境）、`gate-eval-phase0.txt` / `gate-eval-phase1.txt`（门禁参考评估输出）。

### 3.1 体积（Volume）

**(a) 入口静态闭包（`static-out.json`，确定性）**

| 类别 | 文件数 | raw B | gzip B（level 9） | brotli B（q6） |
|---|---:|---:|---:|---:|
| CSS（`figma.css`/`pineglow.css`/`redesign.css`/`visual-overlay.css`） | 4 | 407,159 | 73,250 | 68,436 |
| JS（20 个同步 + 3 个 `defer`） | 23 | 1,671,046 | 461,861 | 415,506 |
| 图片（`assets/app-icon.png`） | 1 | 46,544 | 46,577 | 46,548 |
| **入口唯一静态资源合计** | **28** | **2,124,749** | **581,688** | **530,490** |
| 其中 three 三件套（`vendor/three.min.js` 669,891 + `js/skin3d-core.js` 2,309 + `js/skin3d.js` 10,634） | 3 | 682,834 | — | — |

- `index.html`：11,071 B / 172 行；CSS 引用 4 个，脚本 23 个（`defer` 3 / 同步 20），其他静态资源 1 个；无内联 `<script>` 正文（0 个）。
- three 三件套均被入口引用且均 `defer=true`；磁盘 `ui/js/*.js` 共 22 个（全部被入口引用，另有 `vendor/three.min.js`），`ui/css/*.css` 共 4 个（全部被引用）。
- 最大文件：`vendor/three.min.js` 669,891 B、`js/launcher.js` 286,104 B、`css/redesign.css` 181,203 B、`css/visual-overlay.css` 149,269 B、`js/i18n.js` 141,157 B。
- 注：理论 gzip/brotli 是静态压缩潜力；当前 mock 与 T-109 记录的宿主静态服务均**不压缩**，运行时 `encodedBodySize` 等于 raw 字节。

**(b) 冷启运行时资源（N=7，`runtime-raw.json`）**

| 指标 | 7 轮值 / 分布 | 说明 |
|---|---|---|
| 首屏脚本 encoded 字节 | **1,671,046 B**（7/7 一致），23 个非零脚本 | 与静态 JS 合计逐字节相等 |
| 其中 three 三件套 encoded | **682,834 B**（7/7 一致） | 首屏仍加载并执行 three/skin3d |
| CSS encoded | **407,159 B**（7/7 一致），4 个 | 与静态 CSS 合计相等 |
| `img` 图标 encoded | 46,544 B（1 条 `img` 记录） | 另有 `other` 类型 app-icon 重请求 1–2 条（每条 46,544 B） |
| fetch 条目 / 字节 | **12 条 / 1,529 B**（7/7 一致） | 12 条 API 请求（含 `/api/news?refresh=0`） |
| 资源时间线条目数 | 41–42 条（41×4 轮、42×3 轮） | 差异来自 app-icon 额外请求 |
| 总 encoded / transfer | 2,172,822 B / 2,185,122 B（2 图标）或 2,219,366 B / 2,231,966 B（3 图标） | 范围值，随 app-icon 次数变化 |
| 服务端首屏请求总数 | **42–43 次**（42×4 轮、43×3 轮） | `/` 1 + CSS 4 + JS 23 + app-icon 2–3 + API 12 |
| 重复端点 | `/api/state` 2、`/api/stats` 2、`/api/downloads` 2（7/7 一致）；`/assets/app-icon.png` 2–3 | 与 T-105 ST-01 / T-109 观察一致；`app-icon` 额外次数不稳定 |
| 其他 API（各 1 次） | `/api/accounts`、`/api/theme/profiles`、`/api/news`、`/api/worlds`、`/api/servers`、`/api/instances` | `/api/instances` 1 次（`getWorlds` 附带，T-105 PF-06 记为待消除的附带请求） |

### 3.2 节点（DOM 规模）

| 指标 | 冷启首屏（7/7 一致） | 切换 6 视图后（7/7 一致） | 口径/说明 |
|---|---:|---:|---|
| DOM 元素总数 | **295** | **810** | `document.getElementsByTagName('*').length` |
| 样式规则数 | **2,609** | **2,609** | `document.styleSheets` 可读 `cssRules.length` 求和 |
| `backdrop-filter` 含 `blur` 节点 | **6** | **6** | 等于玻璃预算上限 6（`docs/design/ui-premium-glass-v1.4.md:9`） |
| 无限动画节点 | **0** | **0** | `animationIterationCount === 'infinite'` 且 `animationName !== 'none'` |
| 骨架屏节点 | **0** | — | `.news-skeleton-card,.loading-state` |
| canvas 数 | **0** | **0** | 冷启未初始化 3D |
| 参考（不作基线）：CDP `Performance.getMetrics.Nodes` | 824 | — | T-109 已说明跨运行不可比，仅记录 |

**六视图切换过程（N=7 每轮一致的结构值；耗时见 §3.3）**

| 顺序 | 视图 | 切换后 `.view` 的 `innerHTML.length` | 切换后 DOM 元素数 |
|---:|---|---:|---:|
| 1 | `skins` | 3,179 | 354 |
| 2 | `downloads` | 2,952 | 398 |
| 3 | `content` | 1,414 | 423 |
| 4 | `playtime` | 7,106 | 556 |
| 5 | `settings` | 9,141 | 719 |
| 6 | `installations` | 5,257 | **810** |

- 切换后 `view-home` 隐藏（冷启时 `view-home.innerHTML.length=4,634`，其余 9 个视图初始为空且 hidden）；最终 DOM 810 与 T-109 `FINAL DOM nodes=810` 一致。

### 3.3 耗时（Timing）

**(a) 冷启首屏（N=7，全部为毫秒 ms，除注明 s）**

| 指标 | 中位数 | 最小 | 最大 | p95 | 7 轮原始值 |
|---|---:|---:|---:|---:|---|
| `dcl`（`domContentLoadedEventEnd`） | **190** | 179 | 195 | 195 | 179, 184, 185, 190, 192, 193, 195 |
| `fcp`（first-contentful-paint） | **192** | 184 | 208 | 208 | 184, 192, 192, 192, 196, 200, 208 |
| `fp`（first-paint） | 192 | 184 | 208 | 208 | 同 fcp |
| `load`（`loadEventEnd`） | **196** | 183 | 200 | 200 | 183, 187, 189, 196, 197, 197, 200 |
| `domInteractive` | 170 | 159 | 173 | 173 | 159, 162, 163, 170, 170, 171, 173 |
| `responseEnd` | 5 | 5 | 10 | 10 | 5, 5, 5, 5, 6, 6, 10 |
| `TaskDuration`（s） | **0.24** | 0.23 | 0.25 | 0.25 | 0.230, 0.237, 0.239, 0.240, 0.241, 0.242, 0.249（逐轮精确值见 JSON） |
| `ScriptDuration`（s） | 0.04 | 0.03 | 0.04 | 0.04 | 0.03, 0.04×6 |
| `LayoutDuration`（s） | 0.11 | 0.11 | 0.12 | 0.12 | 0.11×5, 0.12×2 |
| `RecalcStyleDuration`（s） | 0.03 | 0.02 | 0.03 | 0.03 | 0.02×3, 0.03×4 |
| 首屏长任务（≥50 ms）次数 | **0** | 0 | 0 | 0 | 0×7 |
| 首屏长任务总时长（ms） | **0** | 0 | 0 | 0 | 0×7 |

> 说明：`TaskDuration` 覆盖导航至 2,500 ms 稳定窗口末的整个主线程任务时间（含启动期定时器任务）。每轮精确值以 `runtime-raw.json` 对应 `runs[i].cold.cdpMetrics` 为准。

**(b) 六视图切换（ms，N=7）**

| 视图 | 中位数 | 最小 | 最大 | p95 | 7 轮原始值 |
|---|---:|---:|---:|---:|---|
| `skins` | **134.8** | 125.1 | 150.6 | 150.6 | 125.1, 125.2, 133.9, 134.8, 141.3, 146.4, 150.6 |
| `downloads` | **20.1** | 17.8 | 22.1 | 22.1 | 17.8, 18.2, 19.4, 20.1, 20.3, 20.5, 22.1 |
| `content` | **17.9** | 16.4 | 31.7 | 31.7 | 16.4, 17.0, 17.3, 17.9, 28.7, 29.7, 31.7 |
| `playtime` | **39.5** | 27.7 | 45.4 | 45.4 | 27.7, 29.4, 30.1, 39.5, 42.7, 44.0, 45.4 |
| `settings` | **60.5** | 56.0 | 67.0 | 67.0 | 56.0, 58.8, 59.9, 60.5, 63.4, 64.9, 67.0 |
| `installations` | **28.0** | 18.5 | 39.4 | 39.4 | 18.5, 21.7, 26.8, 28.0, 33.7, 33.9, 39.4 |

- 视图切换值波动较大（如同一视图 16.4–31.7 ms），因此门禁用 **N≥5 中位数**并与基线中位数留出余量（见 §4），不以单次最大值为失败依据。
- 对照 T-105 目标（PF-03 DCL ≤150、PF-04 FCP ≤180、PF-02 TaskDuration ≤0.15、PF-08 非 skins ≤100 / skins ≤200）：本基线中 **DCL 190、FCP 192、TaskDuration 0.24 尚未达标**（Phase 1 门预期 FAIL）；视图切换中位数已在目标内（skins 134.8 ≤200，其余 ≤100），但 Phase 0 回归阈值更严（见 §4 T2）。

### 3.4 错误（Errors，N=7 冷启 + N=7 六视图切换）

| 计数项 | 冷启（7 轮合计） | 六视图切换（7 轮合计） |
|---|---:|---:|
| 页面内 `window error`（未捕获异常） | **0** | **0** |
| 页面内 `unhandledrejection` | **0** | **0** |
| 页面内包装 `console.error` | **0** | **0** |
| CDP `Runtime.exceptionThrown` | **0** | **0** |
| CDP `Runtime.consoleAPICalled`（error/assert） | **0** | **0** |
| CDP `Log.entryAdded`（level=error） | **0** | **0** |
| CDP `Network.loadingFailed` | **0** | **0** |
| CDP `Network.responseReceived`（HTTP ≥400） | **0** | **0** |
| 含任一错误的轮次数 | **0 / 7** | **0 / 7** |

- 测量自检：7/7 轮完成，`fatal=null`，脚本 `exitCode=0`，`allBrowserExited=true`，`allProfilesCleaned=true`；6 个视图 42 次切换全部 `hidden=false` 且内容非空。
- 局限：本错误基线来自本地 mock API（所有端点 200、固定 JSON）与 headless Edge，不代表真实后端/网络/WebView2 的异常率；真实宿主通道的错误需在 `verify-ui-pages-live`/真机验收补测。

### 3.5 可访问性补充基线（DOM 静态审计；非 WCAG 合规结论）

| 指标 | 冷启首屏（7/7 一致） | 六视图切换后（7/7 一致） | 说明 |
|---|---:|---:|---|
| 可见交互控件数 | 45 | 49 | `button,a[href],input/select/textarea,[role=button/tab/menuitem],[tabindex]:not(-1)` 可见 |
| 无名可见交互控件数 | **1** | **1** | 唯一元素 `button.pg-island-pill`（灵动岛胶囊）；目标补齐可访问名称 |
| 可见表单字段 / 无标签数 | 1 / **0** | 2 / **0** | 标签来自 `aria-label`/`label[for]`/`title`/`closest(label)` |
| 图片数 / 无 `alt` 数 | 1 / **0** | 2 / **0** | |
| `id` 总数 / 重复 `id` 数 | 68 / **0** | 161 / **0** | |
| `html lang` | `zh-CN` | `zh-CN` | |
| landmark 计数（header/nav/main/aside/footer） | 2 / 1 / 1 / 2 / 0 | 2 / 2 / 1 / 2 / 0 | 含 `role=` 等价选择器 |
| 标题计数（h1/h2/h3） | 2 / 0 / 2 | 6 / 6 / 2 | 冷启出现两个 h1，后续按 P0/P1 重构复核 |
| `.nav-item.active` 集合 | `["installations"]` | `["installations"]` | |
| `.nav-item[aria-current]` 集合 | `[]` | `["installations"]` | |
| active 与 aria-current 不一致 | **true** | false | 冷启不同步是 IA-01/IA-02 缺陷的基线证据；视图切换后一致 |
| `aria-live` / `role=status` / `role=alert` 节点数 | 2 | 7 | 仅记录，不设阈值 |

- **未覆盖**：对比度、屏幕阅读器、键盘焦点可见性/陷阱、`prefers-reduced-motion` 真机行为、交互流（开玩操作数/命令面板/隐藏页轮询/浮层焦点）未在本探针采集；T-105 PF-09..12 的基线补测属对应实施卡，门禁阈值沿用 T-105 目标（见 §4.2 交互与可访问性子表）。

### 3.6 现有门槛现状（独立工作树 `7da29c5`，`existing-gates.json`）

| 现有门槛（`gates.cjs --only inventory,css-tokens,closure --json`） | 结果 | 数字 | 耗时 |
|---|---|---|---:|
| `inventory` 前端全量 + 清单双向断言 | **PASS**（exit 0） | pass **684** / fail **0** / skipped **0** | 37.4 s |
| `css-tokens` CSS token 审计 | **PASS**（exit 0） | 167 个 token，三层 CSS 无字面色值/未定义引用/死回退 | 0.08 s |
| `closure` UI 资源闭包 | **PASS**（exit 0） | 缺失/非法引用 0 | 0.10 s |

- `docs/baseline.md` 仍记录 `f3b4181`（C# 1929 / 前端 679 / CSS 167 / closure 通过），`gates.cjs` 对本次 `7da29c5` 判为 `stale`（其后 `ui/` 等硬门槛路径有变更），因此本表不引用旧基线数字，以本次独立工作树实跑（684/167/PASS）为准；未运行 C# 全量（本卡未改 C#，C# 门槛仍由 `gates.cjs`/CI 原样执行）。
- 本次交付未改 `scripts/gates.cjs`、`check-*`、`ui/tests/**`、`run-inventory-tests.cjs`、`test-inventory.txt`、`.github/workflows/*`。

## 4. 自动验收门方案

### 4.1 设计原则

1. **两阶段、只收紧不放宽**：Phase 0（即日可接入）锁定现有基线防回归；Phase 1 对应 T-105 PF-01..12 与 T-109 O1–O5 目标，逐项在对应优化/重构验收落地时启用，阈值不得低于现网 Phase 0 阈值（若 T-105 目标宽于 Phase 0，保留更严的 Phase 0 阈值）。任何阈值调整/放宽须按 T-107 约束清单登记、经主理人/Human 批准并附测量证据，执行者不得自行放宽。
2. **不降低现有门槛**：`inventory`（684 条前端测试）、`css-tokens`（167 token）、`closure`、C# 全量、`verify-ui` 硬约束、`.github/workflows/*` 通过条件全部原样保留；本方案只新增检查，不删测试、不改断言、不把跳过写成通过。
3. **不改 workflow 通过条件**：优先把静态预算门做成 `ui/tests/*.test.cjs` 并同步 `scripts/test-inventory.txt`（自动随现有 inventory 门槛在本地/CI 执行）；运行时门先作为独立脚本在 `verify-ui` 阶段/独立工作树运行，若需 CI 化，另行提出**新增步骤/Job**（不改现有步骤与通过条件），由 T-107/Human 批准后实施。
4. **独立工作树 + 固定样本**：运行时门必须在 `D:/Projects/_worktrees/` 下的独立副本/工作树运行（按 `AGENTS.md`），N≥5 轮、每轮新浏览器进程/新 profile、固定 1280×820/Edge headless/`--disable-gpu`/mock 数据；中位数判定。真实 WebView2/单文件 EXE 的冷启另设验收通道（见 §4.5），不能用 headless 结果冒充。
5. **失败即阻断（fail closed）**：任何门 FAIL、测量未完成（N<5、fatal、exit≠0）、清理失败或证据缺失，均不得标记通过；证据只增不删（不覆盖历史原始输出，不复写 `docs/evidence/v15/T-109-perf-probe/probe-out.txt`）。

### 4.2 门禁逐条定义

> 阈值口径说明：Phase 0 冷启耗时阈值 = 基线中位数 × 1.5（取整到 5/整数）；视图切换阈值 = max(基线中位数 × 1.5, 基线中位数 + 15 ms) 向上取整到 5 ms；Phase 1 取自 T-105 §6.2/§6.3。`runtime-raw.json`、`static-out.json` 为输入；`gate-eval.mjs` 是这些门的参考实现（见 §4.4）。
> 证据路径约定：基线留存 `docs/evidence/v15/T-106/`；后续每次候选验收将同组文件名（`static-out.json`、`runtime-raw.json`、`runtime-summary.txt`、`gate-eval-phase*.txt`、`existing-gates.json`）写入 `docs/evidence/v15/<卡号或批次>/<YYYYMMDD>-<commit>/`，并在复核记录引用。注：`docs/evidence/` 被 `.gitignore:116` 忽略，与 T-103/T-104/T-105/T-108/T-109 一致；需要长期随版本库保留时由收口卡/复核人另存摘要或归档。

#### 4.2.1 体积门

| 编号 | 检查项（口径） | 阈值（Phase 0 → Phase 1） | 触发时机 | 失败判定 | 证据输出位置 | 接入位置与执行方式 |
|---|---|---|---|---|---|---|
| **V1** | 入口静态脚本预算：`static-audit.mjs` 的 `totals.scriptBytes`、脚本数、three 三件套字节/位置；运行时 three 字节（Phase 1） | Phase 0：scriptBytes ≤ **1,671,046 B** 且脚本数 ≤ **23**、three 三件套 ≤ 682,834 B、仍在入口且 `defer`、磁盘 `ui/js/*.js` 无未登记文件；Phase 1：scriptBytes ≤ **1,000,000 B** 且运行时 three 三件套 = **0 B**（T-105 PF-01） | 每个改动 `ui/**`、`index.html` 或新增脚本的提交/PR；提交前与合并前各 1 次；Phase 1 在 O1/O5 验收时切换 | 任一阈值超出、three 被移出入口但未按 T-107 登记放宽口、缺失文件、脚本未登记、或测量未完成 → FAIL（exit 1） | 基线 `T-106/static-out.json` + `runtime-raw.json`；后续 `.../<批次>/<日期>-<commit>/static-out.json` | 拟新增 `ui/tests/v15-baseline-budget.test.cjs`（静态断言，读 `index.html` + 文件字节）并同步 `scripts/test-inventory.txt`，随现有 `inventory` 门槛本地/CI 运行；运行时 three 字节由 `scripts/v15-runtime-gates.mjs`（拟新增）复算 |
| **V2** | 入口静态总资源与分类预算：`static-out.json` 的 `totals.rawBytes`、CSS/图片分类 raw、缺失资源 | Phase 0 与 Phase 1：总 raw ≤ **2,124,749 B**；CSS ≤ **407,159 B**；图片 ≤ **46,544 B**；`missingEntryFiles=0`（新增视觉/主题若有字节变化须由 T-107 登记放宽口，禁止静默增长） | 同 V1（每次入口/资源改动） | 任一分类/总量超出、资源缺失 → FAIL | 同 V1 的 `static-out.json` | 并入拟新增 `ui/tests/v15-baseline-budget.test.cjs`（inventory 门槛内）；不修改现有 closure 脚本 |
| **V3** | 运行时首屏资源字节上限（每轮取最大值）：`runs[].cold.volume.scriptResourceBytes`、CSS `link` encoded、`threeResourceBytes`、非零脚本数 `scriptNonZeroDistinct` | Phase 0：脚本 ≤ **1,671,046 B**、CSS ≤ **407,159 B**、three ≤ **682,834 B**、非零脚本数 ≤ **23**；Phase 1 不单列（由 V1 Phase 1 的脚本 ≤1,000,000 B 且 three=0 B 覆盖） | 同 T1 运行时门（N≥5） | 任一轮超出上限 → FAIL | `runtime-raw.json` 的 `runs[].cold.volume`、`summary.structural`；`runtime-summary.txt` | 同 T1（拟新增 `scripts/v15-runtime-gates.mjs` / `gate-eval.mjs`） |
| **V4** | 首屏请求数与重复端点：服务端请求日志（`serverRequestCount`、`serverCountsByPath`）与 `fetch` 条目数 | Phase 0：总请求 ≤ **43**；`/api/state`、`/api/stats`、`/api/downloads` 各 ≤ **2**；`/assets/app-icon.png` ≤ **3**；`/api/instances` ≤ **1**；fetch ≤ **12**。Phase 1：`state`/`stats`/`downloads` 各 = **1**、`/api/instances` = **0**、总请求 ≤ **39**（O4 落地后收紧为 ≤37 且 app-icon ≤1）；fetch ≤12（T-105 PF-06） | 同 T1 运行时门；涉及请求/轮询/图标/启动流程的改动后 | 任一轮任一项超阈值 → FAIL | `runtime-raw.json` 的 `runs[].cold.volume.serverCountsByPath/serverDuplicates/serverRequestCount`、`summary.requests`；`runtime-summary.txt` | 同 T1（拟新增 `scripts/v15-runtime-gates.mjs` / `gate-eval.mjs`）；行为侧可与 live-launcher `calls` 断言互补 |

#### 4.2.2 节点门

| 编号 | 检查项（口径） | 阈值（Phase 0 → Phase 1） | 触发时机 | 失败判定 | 证据输出位置 | 接入位置与执行方式 |
|---|---|---|---|---|---|---|
| **N1** | 冷启首屏 DOM/样式/玻璃/动画：`cold.dom.elements`、`styleRules`、`backdropNodes`、`animatedInfinite`、`skeletonNodes`、`canvasCount` | Phase 0 与 Phase 1：elements ≤ **295**、styleRules ≤ **2,609**、backdropNodes ≤ **6**（硬上限）、animatedInfinite = **0**、skeletonNodes = **0**、canvasCount = **0**（T-105 PF-07；新视觉若需调整 DOM/规则须先经 T-104 评审修订并登记） | 运行时门每次运行（见 §4.5）；任何 `ui/**` 视觉/结构改动、CSS 增补、组件落地后 | 任一轮超过阈值（取 N 轮最大值）→ FAIL；backdrop >6 直接 FAIL | `runtime-raw.json` 的 `runs[].cold.dom` + `runtime-summary.txt` 的 `summary.structural` | 由拟新增 `scripts/v15-runtime-gates.mjs`（或 `gate-eval.mjs` 同类逻辑）判定；配合现有 `check-css-tokens.cjs`、`ui/tests/ui-visual-contract.test.cjs`、`verify-ui` 同步运行 |
| **N2** | 六视图切换后 DOM 累积与可达性：固定顺序点击 6 个 `.nav-item[data-nav]`，每步视图必须可见且 `innerHTML.length > 20`；最终 `elements`/`styleRules`/`backdropNodes`/`animatedInfinite` | Phase 0 与 Phase 1：final elements ≤ **810**、styleRules ≤ **2,609**、backdropNodes ≤ **6**、animatedInfinite = **0**；6/6 次视图切换成功（隐藏=false、长度>20、耗时有效） | 同 N1（运行时门） | 任一视图点击失败/未渲染/超时、最终 DOM 超 810、样式规则或玻璃预算超限 → FAIL | 同 N1（`runs[].viewSwitch`、`summary.timing.finalDomElements`） | 同 N1；视图稳定选择器以 `docs/feature-map.md` 为准（`.nav-item[data-nav]`、`#view-<nav>`） |

#### 4.2.3 耗时门

| 编号 | 检查项（口径） | 阈值（Phase 0 → Phase 1） | 触发时机 | 失败判定 | 证据输出位置 | 接入位置与执行方式 |
|---|---|---|---|---|---|---|
| **T1** | 冷启耗时中位数与长任务：`summary.timing.dclMs/fcpMs/loadMs/taskDurationS.longtask*`（N≥5，中位数） | Phase 0：DCL ≤ **285 ms**、FCP ≤ **288 ms**、load ≤ **294 ms**、TaskDuration ≤ **0.36 s**；长任务中位数 = 0 且任一轮 ≤1 次、总时长 ≤100 ms。Phase 1：TaskDuration ≤ **0.15 s**、DCL ≤ **150 ms**、FCP ≤ **180 ms**、长任务全轮 0 次/0 ms、load 仍 ≤294 ms（T-105 PF-02..05） | 运行时门每次运行（N≥5，约 45 s/7 轮）；每个 `ui/**` 性能相关改动、每批页面落地、`verify-ui` 完成前 | 中位数超阈值、长任务超限、N<5、测量 fatal/exit≠0 → FAIL | `runtime-raw.json` 的 `summary.timing` + 每轮 `runs[].cold.timing` / `longtasks`；`runtime-summary.txt` | 拟新增 `scripts/v15-runtime-gates.mjs`（调用 `measure.mjs` 同逻辑并 `gate-eval.mjs --phase 0` 或 `--phase 1`）；先在 `D:/Projects/_worktrees/` 独立工作树手工/脚本门执行，CI 化需 T-107/Human 批准新增 Job（不改现有步骤） |
| **T2** | 六视图切换耗时中位数（每视图分别判定）：`summary.timing.viewSwitchMs` | Phase 0：skins ≤ **205 ms**、downloads ≤ **40 ms**、content ≤ **35 ms**、playtime ≤ **60 ms**、settings ≤ **95 ms**、installations ≤ **45 ms**（= max(中位数×1.5, +15 ms) 取整到 5）；Phase 1：skins ≤ **200 ms**，其余视图保持 Phase 0 更严阈值（同时满足 T-105 PF-08 非 skins ≤100 ms） | 同 T1 | 任一视图 N 轮中位数超阈值、视图切换失败或超时 → FAIL | `runtime-raw.json` 的 `summary.timing.viewSwitchMs`（含每轮 values）+ `runs[].viewSwitch.views` | 同 T1；skins 单列，按需加载 3D 落地后在 Phase 1 复核 |

#### 4.2.4 错误与稳定性门

| 编号 | 检查项（口径） | 阈值（Phase 0 → Phase 1） | 触发时机 | 失败判定 | 证据输出位置 | 接入位置与执行方式 |
|---|---|---|---|---|---|---|
| **E1** | 运行时错误全 0 + 测量自检：冷启与六视图切换两阶段的页面异常/rejection/`console.error`/CDP 异常/错误日志/`loadingFailed`/HTTP≥400；N≥5、exit 0、浏览器退出、profile 清理、6 视图可达 | Phase 0 与 Phase 1：所有计数 = **0**（冷启与视图切换分别 0/7 轮）；`runsCompleted=N≥5`、`exitCode=0`、`fatal=null`、`allBrowserExited=true`、`allProfilesCleaned=true` | 运行时门每次运行；任何 `ui/**` 改动、每个批次验收、发布候选 | 任一错误计数 >0、某轮缺测/超时/浏览器未退出/清理失败/退出码非 0 → FAIL（fail closed）；"警告忽略清单"不得由执行者私加，需 T-107 登记 | `runtime-raw.json` 的 `summary.errors` + 每轮 `runs[].cold.errors`/`runs[].viewSwitch.errors` 明细；`runtime-summary.txt` | 同 T1；另 `verify-ui` 的 `ui-smoke.mjs --json` 报告的 console error/page error 继续按现有 verify-ui 要求记录并归档 |

#### 4.2.5 可访问性、交互与现有门槛门

| 编号 | 检查项（口径） | 阈值（Phase 0 → Phase 1） | 触发时机 | 失败判定 | 证据输出位置 | 接入位置与执行方式 |
|---|---|---|---|---|---|---|
| **A1** | 可访问性 DOM 静态不变量（冷启 + 六视图后）：无重复 id、无 `alt` 缺失图片、无无标签可见表单字段、`html lang` 非空、无名可见交互控件、`.nav-item.active` 与 `aria-current` 同步 | Phase 0：duplicateIds=0、imgNoAlt=0、unlabeledFields=0、htmlLang 非空；无名可见交互控件 ≤1 且仅允许 `button.pg-island-pill`；六视图后 `navActiveAriaMismatch=false`（冷启不一致作为已知缺陷记录，不阻塞 Phase 0）。Phase 1：无名交互控件 = **0**；冷启与六视图后 `navActiveAriaMismatch=false`（对应 T-105 P0-2/P1-3 与任务 #20） | 同 T1 运行时门；A11y/焦点相关改动后必跑 | 任一不变量破坏（重复 id、新增无名控件、标签/alt 缺失、六视图后导航不同步）→ FAIL；Phase 1 冷启/无名控件目标未达 → FAIL | `runtime-raw.json` 的 `runs[].cold.a11y`、`runs[].viewSwitch.a11y` + `summary.a11y`；`runtime-summary.txt` 可访问性摘要 | 由 `scripts/v15-runtime-gates.mjs` 复核并与 `ui/tests/a11y-keyboard.test.cjs`（扩展）、`verify-ui` 真机场景并行；不替代 WCAG 人工/工具审计 |
| **A2**（PF-09） | 冷启到开玩操作数：从首屏可交互到发出 `launchInstance` 请求的点击/按键/长按次数 | Phase 1：主路径 ≤ **2** 次操作（目标单入口单击 1 次可达）；长按不得作为唯一路径（T-105 PF-09） | P0-3（首页启动单一入口）落地验收、每批涉及首页/启动的页面验收、真机验收 | 主路径 >2 次操作、长按为唯一入口、或存在两套不一致启动入口 → FAIL | 后续 `docs/evidence/v15/<卡号或批次>/...`（live-launcher 场景计数日志 + 真机 CDP/手工记录）；基线探针未采集，基线值待 P0-3 前补测 | 在 `ui/tests` live-launcher 场景/Browser 测试中计数 click/keydown 到 API 调用；真机用 `scripts/verify-ui-pages-live.cjs` 复核；新增测试文件须同步 `scripts/test-inventory.txt` |
| **A3**（PF-10） | 命令面板覆盖率与可达步数：可索引的 7 个一级视图 + 15 个 `data-menu-action` + 10 个设置子分区 + 最近实例；任意目标从 Ctrl+K 起 ≤3 次交互可达 | Phase 1：四类动作全覆盖、目标 ≤ **3** 次交互；方向键/Enter/Esc/焦点归还全部通过（T-105 PF-10） | P1-2（命令面板补全/动作注册表）落地验收、相关重构后 | 任一类动作缺失、目标 >3 步、键盘/Esc/焦点断言失败 → FAIL | 后续证据目录（动作注册表枚举结果 + 命令面板 DOM/键盘测试输出） | 动作注册表枚举测试（对照 `docs/feature-map.md` §1/§3/§6）+ 命令面板键盘测试；并入 inventory 门槛；不降低 `a11y-keyboard.test.cjs` 既有断言 |
| **A4**（PF-11） | 隐藏页面轮询/请求：`document.hidden=true` 时下载任务轮询、日志 tail、胶囊等定时器发出的相关请求数 | Phase 1：hidden 期间相关端点请求数 = **0**，相关定时器不唤醒（或仅延迟原子操作）（T-105 PF-11） | P1-1（状态请求收敛）或隐藏页轮询改动验收、相关页面改造后 | hidden 期间任一轮询发出请求/定时器唤醒 → FAIL | 后续证据目录（单测输出 + CDP 模拟隐藏页请求日志） | 单测 mock `document.hidden` + `visibilitychange` 计数；CDP 模拟隐藏页；并入 inventory/运行时门 |
| **A5**（PF-12） | 浮层键盘/焦点契约：modal/drawer/menu/palette/嵌套决策层 的 Esc 只关最上层、Tab 陷阱、关闭后焦点回触发元素；设置整页重渲染后焦点/滚动保持 | Phase 1：枚举的浮层 **100%** 通过三类断言；重渲染后焦点/滚动保持（按组件白名单验证）（T-105 PF-12） | P1-3（键盘/焦点/无障碍/确认体系统一）落地验收、每批涉及浮层的页面验收、真机验收 | 任一浮层/白名单组件断言失败 → FAIL | 后续证据目录（`a11y-keyboard.test.cjs` 扩展输出 + `verify-ui` 真机截图/检查记录） | 扩展现有 `ui/tests/a11y-keyboard.test.cjs` + 新增浮层枚举测试（同步 inventory）；`verify-ui` 在 WebView2 真机复核关键路径 |
| **E2** | 现有门槛不回归：`node scripts/gates.cjs --only inventory,css-tokens,closure`（以及合并/发布时全量 `gates.cjs` 含 C#） | Phase 0 与 Phase 1：全部 exit 0；inventory pass ≥ **684**、fail=0、skipped=0；css-tokens token ≥ **167** 且 OK；closure PASS；`failed=[]`、`missingRequired=[]`；不删测试/不改断言/不降低 `.github/workflows/*` 通过条件 | 每次提交/合并前（`gates.cjs` 原流程）；本卡已实测 7da29c5 现状 | 任一现有门槛 FAIL/MISSING、计数下降、跳过量增加、或 workflows 通过条件被改 → FAIL | 基线 `T-106/existing-gates.json`；后续 `.../<批次>/<日期>-<commit>/existing-gates.json` 与 `gates.cjs` 输出日志 | 现有 `scripts/gates.cjs` + `.github/workflows/build.yml` 原样使用；本方案不新增/删除/放宽任何现有步骤；新门只做增量 |

### 4.3 Phase 0 / Phase 1 启用与切换规则

- **Phase 0 即日生效范围**：V1–V4、N1–N2、T1–T2、E1、A1、E2 的 Phase 0 阈值作为后续每个候选合并/批次验收的"回归门"。当前基线 `gate-eval.mjs --phase 0` **11/11 PASS（exit 0）**，证明门槛在基线可执行且不误报。
- **Phase 1 逐门启用**（对应 T-109 O1–O5、T-105 P0/P1 与任务 #20）：
  - **O1（three.js/skin3d 按需加载）落地验收后**：V1 切到 Phase 1（scriptBytes ≤1,000,000；运行时 three=0 B）；T1 切到 Phase 1（TaskDuration ≤0.15 s、DCL ≤150 ms、FCP ≤180 ms、长任务全 0）；N1/N2、V2、E1 继续生效；V3（Phase 0 冻结）由 V1 Phase 1 取代。
  - **O2（重复请求/轮询收敛）落地验收后**：V4 切到 Phase 1（state/stats/downloads 各 1 次、首屏总请求 ≤39、`/api/instances` 0 次）。
  - **O4（app-icon 请求与体积）落地验收后**：V4 进一步收紧至总请求 ≤37、`/assets/app-icon.png` ≤1（T-105 PF-06 括号口径）。
  - **P0-2 / P1-3 或任务 #20（无障碍/焦点）落地验收后**：A1 切到 Phase 1（无名交互控件 0、冷启与视图后 `aria-current` 同步）；A2–A5（PF-09..12）随对应 P0/P1 项落地启用。
  - **T-105 PF-08 的 skins ≤200 ms** 在 T2 的 Phase 1 启用（其余视图保留 Phase 0 更严阈值）。
  - 任意一项 Phase 1 切换必须由对应卡的独立复核人验证目标达成并在复核记录注明；未达成的门保持 Phase 0 阈值继续拦截回归，**不得**为了过门而放宽现有阈值或跳过测量。
- **基线修订**：若后续合法方案改变了基线（例如 T-104 视觉重构令 DOM/样式规则增加、O3 引入压缩），只能通过 T-107 约束/放宽口清单登记并附新测量证据，经主理人/Human 批准后更新本表阈值；更新必须新建日期/commit 证据，不得覆盖本基线原始输出。

### 4.4 参考实现与基线自评结果

- 参考评估器：`docs/evidence/v15/T-106/gate-eval.mjs`（只读、零依赖；读取 `runtime-raw.json` + `static-out.json`，可选 `existing-gates.json`；`--phase 0|1`；全部通过 exit 0，否则 exit 1）。
- 本次实跑：
  - `node gate-eval.mjs --runtime runtime-raw.json --static static-out.json --existing-gates existing-gates.json --phase 0` → **11/11 PASS，exit 0**（V1 V2 V3 V4 N1 N2 T1 T2 E1 A1 E2）。
  - 同命令 `--phase 1` → **6/10 PASS，4 FAIL（exit 1，符合预期）**：`V1`（脚本 1,671,046 > 1,000,000 且 three 仍在入口）、`V4`（state/stats/downloads 各 2 次、总请求 42–43 > 39、instances 1）、`T1`（DCL 190 > 150、FCP 192 > 180、TaskDuration 0.24 > 0.15；长任务已 0）、`A1`（无名控件 1 个、冷启 nav active/aria-current 不同步）。通过项：V2、N1、N2、T2、E1、E2。
  - 输出已留存：`gate-eval-phase0.txt`、`gate-eval-phase1.txt`。
- 判别力说明：Phase 1 的 4 个 FAIL 正是当前代码相对 T-105 目标尚未落地的部分（O1/O2/O5/P0-2/P1-3/任务 #20），说明门禁不是"永远绿"的摆设；Phase 0 的 11 门在基线与本次 7 轮实测上全部通过，证明阈值可达。

### 4.5 接入位置与执行方式（不改现有门槛与 workflow）

| 层级 | 拟接入位置（后续任务实现；本卡只交方案与参考实现） | 执行方式与命令 | 失败表现 | 说明 |
|---|---|---|---|---|
| 静态预算（V1 静态部分、V2） | `ui/tests/v15-baseline-budget.test.cjs`（新增）+ `scripts/test-inventory.txt` 同步 | `node scripts/run-inventory-tests.cjs`（现有 inventory 门槛，本地/CI 已执行）；或 `node --test ui/tests/v15-baseline-budget.test.cjs` | inventory gate FAIL（exit 1） | 新增测试文件随现有 inventory 进入 CI，**不改 workflow 步骤/通过条件**；需按 `scripts/test-inventory.txt` 双向断言同步（T-107 放宽口） |
| 运行时性能/节点/错误（V1 运行时部分、V3 Phase0、V4、N1、N2、T1、T2、E1、A1） | 拟新增 `scripts/v15-runtime-gates.mjs`（包装 `measure.mjs` 逻辑 + 判定）并保留 `gate-eval.mjs` 作为可审计评估器；`verify-ui` 阶段执行；CI 化作为**新增 Job/步骤**需 T-107/Human 批准 | 在 `D:/Projects/_worktrees/` 独立副本/工作树（目标 commit，干净）：`node <T-106证据目录>/static-audit.mjs --root . --out <out>/static-out.json --summary <out>/static-out.txt`；`node <T-106证据目录>/measure.mjs --root . --runs 7 --out <out>/runtime-raw.json --summary <out>/runtime-summary.txt`；`node <T-106证据目录>/gate-eval.mjs --runtime <out>/runtime-raw.json --static <out>/static-out.json --existing-gates <out>/existing-gates.json --phase 0 --out <out>/gate-eval-phase0.txt` | 任一评估 FAIL → exit 1，阻止该候选标记验收通过；证据留在 `<out>/` | 不引用执行者日志，由复核人独立复跑；单次运行约 45 s（7 轮）+ 浏览器启动；需本机 Edge 159+ |
| 交互/无障碍目标（A2–A5 = PF-09..12） | 扩展现有 `ui/tests/a11y-keyboard.test.cjs`、live-launcher 场景测试，新增测试文件须同步 `scripts/test-inventory.txt`；真机复核走 `scripts/verify-ui-pages-live.cjs` | 随对应 P0/P1/任务 #20 的验收测试运行（inventory + verify-ui 原流程） | 对应测试失败或真机场景不通过 → 该卡不通过 | 阈值沿用 T-105 PF-09..12 目标；不改变现有 verify-ui 要求 |
| 现有门槛（E2）与真实宿主通道 | `scripts/gates.cjs` 全部（inventory/css-tokens/closure/C#）、`scripts/verify-ui-pages-live.cjs`、单文件 EXE 真机 | `node scripts/gates.cjs`；`node scripts/verify-ui-pages-live.cjs --app <EXE>`（按 verify-ui 技能）；真机证据留存 `docs/evidence/...` | 任一 exit≠0 或真机证据缺失 → 不通过 | headless 门只作为开发/回归门；**真实 WebView2/单文件 EXE 冷启与真实渲染是独立验收通道**，其基线需在后续真机任务测量（当前未量化，不作为本表 Phase 0/1 已测数字） |

**一键复现（复核人用）**：见 §5；本次基线评估原始输出、脚本与哈希见 `docs/evidence/v15/T-106/`。

## 5. 独立复跑指南（白砚 / 后续复核）

> 按 `AGENTS.md`：测试/性能数字必须在 `D:/Projects/_worktrees/` 下的独立副本/工作树跑，不在主工作区得结论。复核人须用自己新建的副本/工作树与新的输出目录，不复用执行者日志。

```powershell
# 1) 在 D:/Projects/_worktrees/ 下建独立工作树（detached at 7da29c5）并用同一提交
New-Item -ItemType Directory -Force D:/Projects/_worktrees | Out-Null
git -C "D:/Projects/松光启动器" worktree add --detach D:/Projects/_worktrees/pg-t106-review 7da29c5
git -C D:/Projects/_worktrees/pg-t106-review status --short      # 期望为空
# 2) 准备独立输出目录（不得覆盖基线 docs/evidence/v15/T-106/）
New-Item -ItemType Directory -Force D:/Projects/_worktrees/pg-t106-review-out | Out-Null
$ev = "D:/Projects/松光启动器/docs/evidence/v15/T-106"
# 3) 静态基线
node "$ev/static-audit.mjs" --root D:/Projects/_worktrees/pg-t106-review --out D:/Projects/_worktrees/pg-t106-review-out/static-out.json --summary D:/Projects/_worktrees/pg-t106-review-out/static-out.txt
# 4) 运行时基线（7 轮；需要本机 Edge；约 45-55 秒）
node "$ev/measure.mjs" --root D:/Projects/_worktrees/pg-t106-review --runs 7 --out D:/Projects/_worktrees/pg-t106-review-out/runtime-raw.json --summary D:/Projects/_worktrees/pg-t106-review-out/runtime-summary.txt
# 5) 现有门槛现状（可选，供 E2；用 cmd 重定向得到无 BOM 的 UTF-8 JSON）
Push-Location D:/Projects/_worktrees/pg-t106-review
cmd /c "node scripts/gates.cjs --only inventory,css-tokens,closure --json > D:\Projects\_worktrees\pg-t106-review-out\existing-gates.json"
Pop-Location
# 6) 门禁评估：Phase 0 期望 11/11 PASS / exit 0（跳过第 5 步时去掉 --existing-gates，E2 显示跳过）
node "$ev/gate-eval.mjs" --runtime D:/Projects/_worktrees/pg-t106-review-out/runtime-raw.json --static D:/Projects/_worktrees/pg-t106-review-out/static-out.json --existing-gates D:/Projects/_worktrees/pg-t106-review-out/existing-gates.json --phase 0
# 7) 结束后清理自己的临时工作树
git -C "D:/Projects/松光启动器" worktree remove D:/Projects/_worktrees/pg-t106-review --force
```

**复跑一致性判据（与结果对照）**

- **精确一致（结构/体积/错误/可访问性不变量）**：静态 28 文件 raw 2,124,749（CSS 407,159 / JS 1,671,046 / 图片 46,544；three 682,834）；运行时脚本 1,671,046（23 个）、three 682,834、CSS 407,159、fetch 12 条 1,529 B；冷启 DOM 295、styleRules 2,609、backdrop 6、无限动画 0、skeleton 0、canvas 0；六视图后 DOM 810、styleRules 2,609、backdrop 6；错误两阶段全 0；A1 不变量（重复 id 0、无 alt 图 0、无标签字段 0、无名控件 1 且仅 `button.pg-island-pill`、视图后 aria-current 同步、冷启不同步）；服务端重复端点 state/stats/downloads 各 2、instances 1、fetch 12；总请求 ≤43（允许 42–43，app-icon 2–3；若更少视为更优并在记录注明）。**逐字节/逐计数必须相等（改进方向除外）**。
- **口径内允许偏差（耗时类，以中位数比较）**：冷启 DCL/FCP/load/TaskDuration 与六视图切换中位数须落在 **Phase 0 门阈值内**：DCL ≤285 ms、FCP ≤288 ms、load ≤294 ms、TaskDuration ≤0.36 s、长任务中位数 0 且任一轮 ≤1 次/≤100 ms；视图切换 skins ≤205、downloads ≤40、content ≤35、playtime ≤60、settings ≤95、installations ≤45 ms。等价地，以 `gate-eval.mjs --phase 0` 全部 PASS 作为统一判据（基线中位数的 1.5 倍 / +15 ms 余量即口径上限）。若单次中位数超阈值，先确认无并发高负载/Edge 版本/CPU 差异，可在同一独立工作树重跑一次并保留两份原始输出，复核记录两者；仍 FAIL 则按环境偏差退回执行者核查，不得直接判通过。
- **验证过本次基线**：`gate-eval.mjs --phase 0` 在独立工作树 7 轮数据上 11/11 PASS；`--phase 1` 6/10（4 个预期 FAIL）。复核人需独立产出自己的 `runtime-raw.json` 并跑出相同结论（不引用本表数字代替复跑）。
- **不得覆盖**：不要改写 `docs/evidence/v15/T-106/` 下的基线文件与 T-109 原始探针；复核输出写自己的目录/证据目录。

## 6. 未验证与边界

1. **非真实宿主通道**：所有数字来自本地 mock 静态服务 + Edge 159 headless（`--disable-gpu`），不等于真实 WebView2 / 单文件 EXE 的冷启、真实静态服务（`LocalApiService` 压缩/缓存头）或真实数据规模；真机基线需在后续真机验收任务单独测量与设阈值。
2. **mock 数据极小**：2 个实例、1 条新闻、空账号/下载/主题/世界/服务器/Java；不能代表大量 Mod/实例/下载任务/3D 皮肤/日志下的 DOM、耗时与错误率。
3. **耗时依赖本机**：阈值基于 AMD Ryzen 9 7940H / 15.2 GiB / Edge 159.0.4402.55 校准；跨机器/CI 不可直接套用绝对毫秒阈值，需先在目标机重测或只使用结构/错误门；本表的 Phase 0 余量（1.5×中位数）用于同机/同等级复核。
4. **未采集项**：CPU Profile/长任务归因（T-109 H4 仍未定位）、内存/JSHeap 趋势、真实网络时延、T-105 PF-09..12 的交互基线数值（开玩操作数/命令面板覆盖/隐藏页轮询/浮层键盘焦点需在对应卡补测；本表仅给出阈值与方法）、完整 WCAG/对比度/读屏、真机 reduced-motion。
5. **可访问性审计有限**：只做 DOM 静态可判定项（`A1` 基线），不是合规认证；冷启 `navActiveAriaMismatch=true` 是已知缺陷记录，不表示已修复；无名 `button.pg-island-pill` 列表基于当前 DOM 名称快照。
6. **证据目录不被 git 跟踪**：`docs/evidence/` 被 `.gitignore:116` 忽略（与 T-103/T-104/T-105/T-108/T-109 相同）；原始输出存于磁盘供复核，长期归档需按项目惯例另行保全/引用，本卡不改 `.gitignore`。
7. **`.github/workflows` 未改**：静态预算门目前是"拟新增测试文件 + inventory 同步"方案，运行时门目前是独立脚本/参考评估器；二者均未接入 CI 步骤，CI 化需要后续卡在 T-107 约束下提出新增步骤/Job 并由 Human 批准。

## 7. 依据与交付物

- 依据文档：`docs/design/overhaul-2026-12/04-interaction-architecture-audit.md`（T-105 §5.4、§6.2/§6.3 PF-01..12）、`08-perf-preliminary.md`（T-109 §3/§6）、`.cindy/coordination/board.md` 第六节与第 370 行（阶段 1 只读边界）、`AGENTS.md`（测试/验收数字在 `_worktrees/`、verify-ui、硬约束）、`docs/design/ui-premium-glass-v1.4.md:9`（backdrop 上限 6）、`scripts/gates.cjs` / `.github/workflows/build.yml`（现有门槛）。
- 本卡交付物（均在 `docs/evidence/v15/T-106/`，除主文档）：
  - 主文档：`docs/design/overhaul-2026-12/09-baseline-and-gates.md`（本文件）。
  - 脚本：`static-audit.mjs`、`measure.mjs`、`gate-eval.mjs`。
  - 原始/派生输出：`env.txt`、`static-out.json`、`static-out.txt`、`runtime-raw.json`、`runtime-summary.txt`、`existing-gates.json`、`gate-eval-phase0.txt`、`gate-eval-phase1.txt`。
  - 交付说明与哈希：`交付说明.md`、`文件清单与哈希.txt`。

## 8. 提交前自检（对照 resultDefinition）

- [x] 四类指标均有数值：体积（静态 28 文件 2,124,749 B + 运行时脚本/CSS/请求）、节点（295/2,609/6/0/810）、耗时（DCL 190/FCP 192/load 196/TaskDuration 0.24 s/长任务 0/视图切换 6 项中位数）、错误（两阶段全 0）；另附可访问性 DOM 静态基线。
- [x] 写明测量环境、方法、样本（N=7，每轮全新进程/目录、1280×820、Edge 159 headless、mock）与原始输出留存位置（`docs/evidence/v15/T-106/`）。
- [x] 自动验收门逐条给出检查项、阈值（Phase 0/Phase 1）、触发时机、失败判定、证据输出位置、接入位置与执行方式；参考评估器可执行（Phase 0 11/11 PASS，Phase 1 4 个预期 FAIL）。
- [x] 不降低现有门槛：E2 要求现有 inventory/css-tokens/closure/C# 原样通过（7da29c5 实测 684/167/closure PASS），未改任何现有门禁或 `.github/workflows/*`。
- [x] 范围：只新增 `docs/design/overhaul-2026-12/09-baseline-and-gates.md` 与 `docs/evidence/v15/T-106/**`；未改 `ui/**`、`dev/**`、`scripts/**`、`.github/**`；未执行接手实施、未 `git commit`/`git push`；工作树清理见交付说明。
