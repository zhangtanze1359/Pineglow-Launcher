# v1.5 UI/UX 革新 · 08 性能与轻量专项预研：冷启 / 资源 / 渲染（T-109 阶段1）

> 状态：**原始实测数据保全 + 预研文档（只读分析，不改业务代码）**，2026-12-16。
> 基线：主工作区 `main@726beb7`；原始探针来自只读工作树 `.cindy-worktrees/trusty-kapitsa` @ `3f64f5f` 的未跟踪 `.perf-probe/`。核对 `git diff --stat 3f64f5f..main -- ui dev scripts .github` 为空，两边业务代码一致。
> 边界：`.perf-probe/` 的 3 个文件已原样保全到 `docs/evidence/v15/T-109-perf-probe/`（SHA-256 3/3 一致；原工作树 HEAD、status、mtime 均未变）。本文与 `docs/evidence/v15/T-109/` 为新增；**未改 `ui/**`、`dev/**`、`scripts/**`、`.github/**`；未 `git commit`、未 `git push`**。
> 口径：本文引用的探针数字均取自已保全的 `probe-out.txt`（逐项标注行号）；补充静态统计取自 2026-12-16 在源工作树只读重跑 `analyze.mjs` 的输出（`docs/evidence/v15/T-109/analyze-out.txt`）。**实验条件是本地 mock 静态服务 + Edge headless，不等于真实 WebView2 / 单文件 EXE**，详见 §3.6。

## 1. 结论摘要

1. **最大的首屏热点是每次启动都加载并执行的 three.js / skin3d 三件套**（`vendor/three.min.js`、`js/skin3d-core.js`、`js/skin3d.js`，合计 682,834 B 原始字节，占入口 28 个唯一静态资源 2,124,749 B 的 32.1%，占 23 个脚本 1,671,046 B 的 40.9%）。首页不使用 3D 预览：启动后 `canvas=0`、皮肤视图为空，`Skin3DViewer` 只在进入 skins 视图的 `bindSkins` 里创建（`ui/js/skins.js:146-151`）。单次 A/B 对照（A 正常，B 阻断这 3 个文件）中，主线程 `TaskDuration` 由 0.362 s 降到 0.105 s（−0.257 s），`dcl` 285 → 97 ms，`fcp` 272 → 144 ms，长任务由 1 次 58 ms 变为 0 次。**注意这是单样本、固定先 A 后 B 的对照，耗时差值需按 §3.6 的局限解读；资源体积与非首屏必需性则是确定的。**
2. **即使不含 three 三件套，首屏仍会同步加载其余 20 个脚本（988,212 B）和 4 个样式表（407,159 B）**；入口共 23 个 `<script>`（3 个 `defer` + 20 个同步），只有 `view-home` 在冷启时有内容（4,634 字符），其余 9 个视图初始为空。`api-mock.js`（56,065 B）在 live 模式也被加载并构造 mock adapter。
3. **启动期有可低成本收敛的重复请求**：`/api/state`、`/api/stats`、`/api/downloads` 在冷启窗口内各请求 2 次；`getWorlds()` 额外拉起 `/api/instances`；侧栏实例列表每 8 秒独立拉一次 `/api/state`，下载胶囊轮询在启动 1.5 s 后先拉一次 `/api/downloads`（空闲后 20 秒一次）。在 mock 下体积只有 1,207 B，收益主要是减少真实后端的往返与主线程噪声，需真实 WebView2 量化。
4. **渲染侧纪律良好、体量偏大**：冷启首页 295 个 DOM 元素、2,609 条样式规则、6 个带 `backdrop-filter` 的节点（正好等于玻璃预算上限 6）、0 个无限动画、0 个字面字体；但逐个访问 6 个视图后 DOM 累积到 810 个元素，视图切换单样本最高为 skins 159 ms（其余 22–76 ms）。
5. **静态资源目前由 `LocalApiService.StaticFiles.cs` 原样写出，无压缩、无 ETag/Last-Modified/Cache-Control**；按纯静态测算，28 个唯一静态资源 2,124,749 B 可压到 gzip 581,688 B（−72.6%）或 Brotli 530,490 B（−75.0%），但本机回环下探针里 23 个脚本在 31–32 ms 起加载、约 70 ms 内加载完，压缩对首屏耗时的真实收益需在 WebView2 里复测。

## 2. 原始数据保全与可复核入口

### 2.1 保全清单（`docs/evidence/v15/T-109-perf-probe/`）

| 文件 | 字节数 | SHA-256（源 = 目标，3/3 一致） | 源 mtime（+08:00） | 说明 |
|---|---:|---|---|---|
| `probe.mjs` | 14,462 | `375FB1AA6A21C8CCD46852ECB1EBC5A085752DC579286857484B143A1E4B1E63` | 2026-12-16 02:06:58 | CDP 实测脚本（本地 mock 静态服务 + Edge headless） |
| `analyze.mjs` | 5,425 | `E097176BEE2ACFF52A32B2C7702168C2CE519ABCFDA484DB844BC13B9F4454B4` | 2026-12-16 02:03:31 | 静态统计脚本（入口资源、CSS 结构、JS 规模、图片体积） |
| `probe-out.txt` | 17,917 | `54C6AB78B17B212DFFE61899519E7D2190FAEB15D25E7E27A3B0B2A47930641F` | 2026-12-16 02:07:34 | 原始输出，183 行，未改写 |

- 原工作树 `.cindy-worktrees/trusty-kapitsa` 复核：HEAD 仍 `3f64f5f`，`git status --short` 仍为 `?? .claude/`、`?? .perf-probe/`；复制前后 3 个源文件长度与 mtime 未变（02:03:31 / 02:06:58 / 02:07:34）。
- `docs/evidence/` 被 `.gitignore:116` 忽略（`git check-ignore -v` 已核对），保全文件只落盘不进入版本库；`docs/design/overhaul-2026-12/08-perf-preliminary.md` 未被忽略，为本卡新增文档。
- 完整哈希、静态重跑输出与数字摘录见：`docs/evidence/v15/T-109/交付说明.md`、`文件清单与哈希.txt`、`analyze-out.txt`、`数字摘录.txt`。

### 2.2 原始输出末尾异常（如实保留）

`probe-out.txt` 第 170–183 行：所有测量段落打印完之后，脚本在 `probe.mjs:208` 清理临时 profile 目录时抛出 `EPERM: Permission denied`（路径 `C:\Users\Administrator\AppData\Local\Temp\pg-perf-ZBrtta`），因此没有打印第 209 行的 `PROBE_DONE`，也没有退出码记录。该错误发生在 `FINAL DOM` 之后，不影响前面已打印的测量值，但说明：① 该次探针退出状态未知；② 复跑可能残留 `pg-perf-*` 临时目录（`AGENTS.md` 已记录本机会残留 `%TEMP%` 目录的现象）。原文保留，不做修补。

## 3. 实验数据

### 3.1 工具与环境

| 项 | 值 | 依据 |
|---|---|---|
| 操作系统 | Windows 11 专业工作站版 10.0.26200（64 位） | 保全时实测（2026-12-16 03:46） |
| CPU / 内存 | AMD Ryzen 9 7940H（8 核 16 线程）/ 15.2 GB | 保全时实测 |
| Node.js | v24.19.0 | `probe-out.txt:183`（原始错误栈）；保全时 `node -v` 一致 |
| 浏览器 | `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`；保全时文件版本 159.0.4402.55 | 路径见 `probe.mjs:58`；**原始输出未记录浏览器版本，版本号是保全时读取，可能与探针运行时不同** |
| 浏览器启动参数 | `--headless=new --disable-gpu --disable-extensions --no-first-run --no-default-browser-check --hide-scrollbars --window-size=1280,820 --remote-debugging-port=<空闲端口> --user-data-dir=<%TEMP%/pg-perf-XXXX> --remote-allow-origins=* --disable-background-networking --disable-sync --mute-audio about:blank` | `probe.mjs:59-61` |
| 视口 | 1280×820，DPR 1（`Emulation.setDeviceMetricsOverride`） | `probe.mjs:98` |
| 静态服务 | 探针进程内 `http.createServer`，127.0.0.1 随机端口；托管 `ui/` 磁盘文件；仅 `index.html` 把 `__PINEGLOW_SESSION_TOKEN__` 替换为 `probe-token`；响应头 `Cache-Control: no-store`；**不压缩、无 ETag** | `probe.mjs:35-52` |
| mock API | 进程内按路径返回固定 JSON：2 个实例、账号 `[]`、下载 `[]`、主题配置 `[]`、1 条新闻、统计 `totalPlaySeconds: 98765 / totalPlayCount: 42`，其余空数组 | `probe.mjs:13-33` |
| 观测方式 | Chrome DevTools Protocol：`Performance.getMetrics`、`PerformanceObserver(longtask/paint)`、`performance.getEntriesByType('resource'/'navigation')`、页面 DOM 求值 | `probe.mjs:92-165` |

> 说明：`probe.mjs:61` 的 `--disable-gpu` 意味着 WebGL 走软件或失败回退，本实验不能代表真实 GPU/WebView2 下的 3D 预览表现。

### 3.2 样本、命令与流程

- **工作目录与复现命令**（从源工作树根执行；原输出包含 stdout 测量行 + stderr 的 `REQ` 行，因此是两股合并保存；原会话的精确重定向写法未在产物中记录，下列为等价复现写法，**不要覆盖已保全的 `probe-out.txt`**）：

```powershell
cd D:/Projects/松光启动器/.cindy-worktrees/trusty-kapitsa
node .perf-probe/probe.mjs > <新的输出文件> 2>&1   # 需要本机 Edge；会新建/清理 %TEMP%/pg-perf-*
node .perf-probe/analyze.mjs                       # 只读静态统计；本卡已在源工作树跑过一次，输出另存 T-109/analyze-out.txt
```

- **A/B 流程**（`probe.mjs:117-174`）：
  1. 导航到 `base + '/'`（`#home` 等价首屏），等 `document.readyState === 'complete'`，再等 2,500 ms 让异步首屏与 tick 稳定，然后采集 → **A：现状（含 three.js）**。
  2. 同一 target 内设置 `Network.setBlockedURLs({ urls: ['*three.min.js', '*skin3d-core.js', '*skin3d.js'] })`，再次 `Page.navigate` 到同一 URL，同样等待 2,500 ms 后采集 → **B：阻断 three.js / skin3d\***。
  3. 打印 A/B 差后解除阻断；`Page.reload({ ignoreCache: true })` + 等 2,000 ms，然后按固定顺序 `skins → downloads → content → playtime → settings → installations` 点击 `.nav-item[data-nav=…]`，计时到目标 `.view` 可见且 `innerHTML.length > 20` 并等一帧 `requestAnimationFrame`。
  4. 最后读取 `FINAL DOM`。
- **样本量**：A、B 各 **1 次**；6 个视图切换各 **1 次**；无重复、无随机化，顺序固定 A→B→重载→视图循环。
- **样本数据**：mock 极简数据（见 §3.1），不是真实用户目录/实例/Mod/下载任务量；首屏稳定时只有 `view-home` 有内容（`probe-out.txt:53,102`）。

### 3.3 A/B 对照数据（原文逐项核对）

**首屏时间与主线程指标**（`probe-out.txt:47-48, 96-97, 106-110`）：

| 指标 | A 现状（含 three.js） | B 阻断 three/skin3d | B − A / 备注 | 原文行 |
|---|---:|---:|---|---|
| `dcl` (ms) | 285 | 97 | −188 | 47 / 96 |
| `load` (ms) | 291 | 101 | −190 | 47 / 96 |
| `fcp` (ms) | 272 | 144 | −128 | 47 / 96 |
| `fp` (ms) | 272 | 144 | −128 | 47 / 96 |
| `responseEnd` (ms) | 13 | 6 | −7 | 47 / 96 |
| `ScriptDuration` (s) | 0.056 | 0.008 | −0.048 | 48 / 97 / 106 |
| `LayoutDuration` (s) | 0.171 | 0.008 | −0.163（归因存疑，见 §3.6） | 48 / 97 / 107 |
| `RecalcStyleDuration` (s) | 0.044 | 0.020 | −0.023 | 48 / 97 / 108 |
| `TaskDuration` (s) | 0.362 | 0.105 | −0.257 | 48 / 97 / 109 |
| 长任务 | 1 次，start 311 ms，dur 58 ms，name `self`，totalMs 58 | 0 次，totalMs 0 | −58 ms | 52 / 101 / 110 |
| `JSHeapUsedSize` (B) | 2,565,936 | 3,342,544 | B 反而更大，**不可比**（见 §3.6） | 48 / 97 |
| CDP `Nodes` | 824 | 1,551 | B 更大，**不可比** | 48 / 97 |
| CDP `Documents` / `Frames` | 18 / 11 | 20 / 14 | B 更大 | 48 / 97 |

**three 资源、DOM 与视图（`probe-out.txt:49-53, 98-102`）**：

| 项 | A | B | 原文行 |
|---|---|---|---|
| `three.min.js` 资源 | encoded 669,891；decoded 669,891；transfer 670,191；start 31；end 101 | encoded 0；start 19；end 19（被阻断，0 字节） | 49 / 98 |
| 全局对象 | `THREE= object`、`Skin3DViewer= function`、`canvas= 0` | `THREE= undefined`、`Skin3DViewer= undefined`、`canvas= 0` | 49 / 98 |
| 页面 DOM 元素 | 295 | 295 | 50 / 99 |
| `styleRules` | 2,609 | 2,609 | 50 / 99 |
| `backdropNodes` | 6 | 6 | 50 / 99 |
| `animatedNodes` / `skeletons` | 0 / 0 | 0 / 0 | 50 / 99 |
| 视图内容长度 | `view-home` 4,634；其余 9 个视图 0（hidden） | 同 A | 53 / 102 |

**资源条目汇总**（对 `probe-out.txt:51/100` 的 `resources` 数组按 `initiator` 逐项求和；A 41 条、B 42 条）：

| 类别 | A 条目/字节 | B 条目/字节 | 说明 |
|---|---|---|---|
| CSS（`initiator=link`） | 4 个 / 407,159 encoded / 408,359 transfer | 同 A | figma.css 56,658；pineglow.css 20,029；redesign.css 181,203；visual-overlay.css 149,269 |
| 脚本（`initiator=script`） | 23 个 / 1,671,046 encoded / 1,677,946 transfer | 26 条记录 / 20 个非零 / 988,212 encoded / 994,212 transfer | B 的 3 个被阻断文件各出现两条 0 字节占位记录；非零脚本与「无 three 三件套」完全一致 |
| `assets/app-icon.png` | 3 条 / 139,632 encoded | 1 条 / 46,544 encoded | A：`img` @31 ms + `other` @310 ms + `other` @381 ms；B：`img` @19 ms |
| `fetch`（API） | 11 条 / 1,207 encoded | 11 条 / 1,207 encoded | 资源名过滤排除了含 `?` 的 `/api/news?refresh=0`，故原始 REQ 行里另有 1 次 `/api/news`（第 34 / 85 行） |
| 合计 | 41 条 / 2,219,044 encoded / 2,231,344 transfer | 42 条 / 1,443,122 encoded / 1,453,922 transfer | A−B = 775,922 B = three 三件套 682,834 + 2 次多余 app-icon 93,088 |

**启动期请求序列**（`probe-out.txt:1-44` A、`55-93` B，摘录 API 部分）：

- A 第 31–44 行：`/api/state`(31)、`/api/accounts`(32)、`/api/theme/profiles`(33)、`/api/news`(34)、`/api/state`(35)、`/assets/app-icon.png`(36)、`/api/stats`(37)、`/api/worlds`(38)、`/api/servers`(39)、`/api/downloads`(40)、`/api/stats`(41)、`/assets/app-icon.png`(42)、`/api/instances`(43)、`/api/downloads`(44)。
- B 第 82–93 行：`/api/state`、`/api/accounts`、`/api/theme/profiles`、`/api/news`、`/api/state`、`/api/stats`、`/api/worlds`、`/api/servers`、`/api/downloads`、`/api/stats`、`/api/instances`、`/api/downloads`（无额外 app-icon）。
- 资源时间线显示重复请求的 start：A 中 `state` 282/303 ms、`stats` 312/369 ms、`downloads` 316/1752 ms；B 中 `state` 96/112 ms、`stats` 121/131 ms、`downloads` 123/1596 ms（`probe-out.txt:51,100` 的对应条目）。
- 首页稳定后 2.5 s 内 A 服务端共收到 43 次 HTTP 请求（`/` 1 + 静态 28（CSS 4、图标 1、脚本 23）+ API 12 + 2 次多余 app-icon）；B 服务端收到 38 次（`/` 1 + CSS 4 + 图标 1 + 脚本 20 + API 12，three 三件套被 `Network.setBlockedURLs` 在客户端拦下、未到服务端），但 B 的资源时间线数组为 42 条（多出被阻断文件的 6 条 0 字节占位记录，见 `probe-out.txt:100`）。

### 3.4 视图切换与最终 DOM（`probe-out.txt:154-169`）

| 视图（`.nav-item[data-nav]`） | 计时 ms | `view.innerHTML.length` | `document.getElementsByTagName('*').length` | 原文行 |
|---|---:|---:|---:|---|
| skins | 159 | 3,179 | 354 | 154 |
| downloads | 22 | 2,952 | 398 | 157 |
| content | 38 | 1,414 | 423 | 159 |
| playtime | 41 | 7,106 | 556 | 161 |
| settings | 76 | 9,141 | 719 | 165 |
| installations | 30 | 5,257 | 810 | 168 |

- `FINAL DOM`（第 169 行）：`nodes: 810`、`bodyText: 550`、`backdrop: 6`、`activeInfinite: 0`、`fontFaces: 0`、`heroBg: "linear-gradient(rgb(21, 31, 30), rgb(16, 23, 22))"`。
- 解读：计时是「点击 → 目标视图 `innerHTML.length > 20` 且非 hidden → 一帧 rAF」的单次测量，**不是完整交互帧率**；DOM 节点随访问过的视图累积（冷启 295 → 访问 6 个视图后 810），说明各视图渲染后保留在隐藏容器中（`launcher.js:3146-3177` 只 hidden、不清理，`dataset.rendered` 缓存）。`FINAL DOM` 的 `backdrop: 6`、`activeInfinite: 0` 与冷启一致。

### 3.5 补充静态统计（同源工作树，`docs/evidence/v15/T-109/analyze-out.txt`）

- 在源工作树根执行 `node .perf-probe/analyze.mjs`（只读），退出码 0；执行前后源工作树 `git status` 与 3 个 `.perf-probe` 文件 mtime 未变。
- **入口引用**：`index.html` 共 4 个 CSS、23 个 `<script>`（其中 `vendor/three.min.js`、`js/skin3d-core.js`、`js/skin3d.js` 带 `defer`，其余 20 个同步脚本无 `defer`/`async`）、1 个静态图片（`assets/app-icon.png`，另有 favicon 同文件引用）。
- **唯一静态资源汇总**（按角色去重：4 CSS + 23 脚本 + 1 图片 = 28 个；字节数与 `probe-out.txt:51` 中非 fetch、非重复条目一致）：

| 分组 | 文件数 | 原始字节 | gzip（level 9） | Brotli（q6） | 占 28 个资源原始字节 |
|---|---:|---:|---:|---:|---:|
| CSS | 4 | 407,159 | 73,250 | 68,436 | 19.2% |
| 脚本（全部） | 23 | 1,671,046 | 461,861 | 415,506 | 78.6% |
| ├ three 三件套 | 3 | 682,834 | 171,654 | 155,320 | 32.1% |
| └ 其余脚本 | 20 | 988,212 | 290,207 | 260,186 | 46.5% |
| 图片 `app-icon.png` | 1 | 46,544 | 46,577 | 46,548 | 2.2% |
| 合计 | 28 | 2,124,749 | 581,688 | 530,490 | 100% |
| 合计（去 three 三件套） | 25 | 1,441,915 | 410,034 | 375,170 | 67.9% |

- **主要脚本字节**：`launcher.js` 286,104（gzip 80.5 KB）；`i18n.js` 141,157（44.0 KB）；`api.js` 75,312（21.3 KB）；`theme-studio.js` 74,782（18.8 KB）；`downloads.js` 73,673（18.7 KB）；`settings.js` 60,171（16.1 KB）；`api-mock.js` 56,065（15.3 KB）；`dynamic-island.js` 40,158；`playtime.js` 38,083；`content.js` 29,058；`news.js` 24,806；`log-viewer.js` 19,920；`screenshots.js` 15,559；`skins.js` 15,031；`instance-settings.js` 14,874；`skin3d.js` 10,634；`icons.js` 7,452；`skin-visuals.js` 5,675；`sidebar-instances.js` 5,536；`update-monitor.js` 2,762；`skin3d-core.js` 2,309；`sidebar-resize.js` 2,034；`three.min.js` 669,891。
- **CSS 结构**（`analyze-out.txt:44-48`）：4 个文件共约 2,776 条规则（按 `{` 计数）、12,878 行：`redesign.css` 5,521 行 / 约 1,328 条规则 / 181,203 B；`visual-overlay.css` 5,913 行 / 约 783 条规则 / 149,269 B；`figma.css` 1,052 行 / 约 437 条规则 / 56,658 B；`pineglow.css` 392 行 / 228 条规则 / 20,029 B。静态计数：`backdrop-filter` 6 处（全在 `visual-overlay.css`，与运行时 6 个节点一致）、`box-shadow` 285 处、`transition` 98 处、`animation` 14 处、`@keyframes` 8 个、`infinite` 4 处（运行时首页 `animatedNodes=0`、`FINAL DOM activeInfinite=0`）。
- **静态统计脚本的小口径问题（不影响上文去重后的数字）**：`analyze.mjs:16-18` 用同时匹配 `src|href` 的正则收集 `imgRefs`，会把 `<script src="vendor/three.min.js">` 误当静态图，导致其输出的 `JS files=24`、`TOTAL files=29` 以及 `vendor/three.min.js` 两行都**重复计算 three.min.js 一次**；`analyze-out.txt` 原样保留该输出，本文表格采用按角色去重后的数字（`数字摘录.txt` 第 3 节有逐项汇总）。
- **图片资产**：`ui/assets/` 另有 `hero-mascot.png` 1,375.1 KB、`mascot-sticker.png` 309.4 KB、两个 SVG（2.2 KB / 1.9 KB，`analyze-out.txt:75-80`）。本次首屏 `resources` 未请求这些图片（`heroBg` 是 CSS 渐变），故不列为本次实测热点；若后续方向稿落地使用大图 Hero，需另行评估。

### 3.6 局限声明

1. **不是真实 WebView2 / 单文件 EXE**：探针是「本地 mock 静态 HTTP 服务 + Edge 159（headless=new，`--disable-gpu`）」；未经过 Avalonia/.NET 宿主启动、WebView2 运行时加载、`UiBundle` 单文件解包（`dev/PineglowLauncher/Pineglow.Launcher.Services/UiBundle.cs:64-164`）、真实 `LocalApiService` 响应、真实用户数据量（Mod/皮肤/截图/日志/真实下载任务）与真实 GPU/WebGL。**这里的「冷启」仅指页面导航到首屏稳定（DCL/Load/FCP/2.5 s 窗口），不是启动器 EXE 的端到端冷启动时长。**
2. **样本量与顺序**：A、B 各只有 1 次，且固定先 A（新浏览器 profile 的首次导航）后 B（同浏览器同 target 的第二次导航），可能存在冷启动/JIT/缓存/顺序混杂；`LayoutDuration` 在阻断 three.js 后从 0.171 s 降到 0.008 s（差值 0.163 s）远高于仅解析约 1.7 MB 脚本的常见量级，**不能单独当作 three.js 的确定成本**。three 三件套体积（682,834 B）、首页未使用 3D（`canvas=0`、`view-skins` 为空、`skins.js` 只在 bind 时创建 viewer）是确定事实；耗时收益需由 T-106 用交替顺序、N≥5 次复测确认。
3. **CDP gauge 不可跨运行比较**：B 中 `JSHeapUsedSize` 3,342,544 > A 2,565,936、`Nodes` 1,551 > 824、`Documents`/`Frames` 20/14 > 18/11，与「B 少加载 3 个脚本」方向相反，且 `Documents`/`Frames` 不为 1，说明 `Performance.getMetrics` 的这些 gauge 覆盖了 target 内更多文档/帧，**不是单页面 DOM 计数**；页面内实测 DOM 元素 A/B 均为 295。基线应使用页面求值的 `DOM.elements`（295），不要使用 `metrics.Nodes`。
4. **mock 数据量极小**：只有 2 个实例、1 条新闻，账号/下载/主题配置为空；不能代表真实用户的 Mod 列表、皮肤账户/WebGL 渲染、下载队列、日志查看等负载；skins 视图的 159 ms 也是在无选中账户的 mock 数据下测得。
5. **无错误类数据、无 CPU profile**：`probe-out.txt` 没有 console error、网络失败或页面异常统计（只有末尾清理临时目录的 EPERM，不是页面错误）；长任务只有 58 ms 的时长，无 attribution/调用栈/CPU profile，不能确定到具体函数。6 个视图切换是单次、顺序执行（后访问的视图可能受前序渲染/缓存影响），且未做阻断 three.js 的对照；`skins 159 ms` 只可标为待验证热点。
6. **mock 服务与真实静态服务差异**：mock 服务不压缩、无缓存且 `Cache-Control: no-store`（`probe.mjs:50`），因此 `encoded` 接近磁盘字节、`transfer ≈ encoded + 300 B`；真实 `LocalApiService.StaticFiles.cs:79-85` 同样不压缩、也不设置 ETag/Last-Modified/Cache-Control，但运行在 WebView2 的缓存/连接复用行为下，未在本探针中覆盖。未压缩/未缓存下的传输量只可作静态上界参考。
7. **行尾导致的微差**：源工作树有 6 个 UI 文件为 CRLF（主工作区对应文件为 LF），探针的 `encodedBodySize` 按源工作树磁盘字节计：`three.min.js` 多 7 B、`skin3d-core.js` 多 47 B、`skin3d.js` 多 81 B、`update-monitor.js` 多 79 B、`sidebar-instances.js` 多 154 B、`sidebar-resize.js` 多 64 B，合计 432 B；主工作区对应文件略小，结论不受影响。本文静态统计已统一从源工作树读取以与 raw 对齐。
8. **未覆盖的指标**：真实帧率/FPS、长列表滚动、灵动岛展开、主题切换耗时、120%–200% DPI、英文界面、真实 WebView2 首次启动/升级解包时间均未测量；`probe.mjs` 只有单 URL（`#home`）与固定 6 视图点击序列。

## 4. 热点定位

> 本节「冷启」均沿用 §3.6 的口径：指页面导航到首屏稳定，不含 Avalonia/.NET 宿主与 WebView2 进程启动，也不是单文件 EXE 解包时间。

### 4.1 冷启热点

| 编号 | 热点 | 测量证据（`probe-out.txt`） | 定位依据（模块/文件/行号） | 结论状态 |
|---|---|---|---|---|
| H1 | three.js / skin3d 三件套每次启动都下载并执行，首页完全不用 3D | A：`three.min.js` 669,891 B，three 三件套合计 682,834 B（32.1% 唯一静态字节）；B 阻断后 `TaskDuration` 0.362→0.105 s、`dcl` 285→97 ms、`fcp` 272→144 ms、长任务 58→0 ms（第 47-49, 96-98, 106-110 行）；A/B 启动后 `canvas=0`、`view-skins` 为空（第 49, 53 行） | `ui/index.html:147-149` 三行 `defer` 引入；`ui/js/skins.js:132-156`：`#skin3dContainer` 与 `new Skin3DViewer` 只在 `bindSkins`（进入 skins 视图时）执行；`ui/js/skin3d.js`、`skin3d-core.js` 仅被 skins 使用（`grep` 无其它调用点） | 资源与「首屏非必需」确定；耗时收益为单样本需复测 |
| H2 | 首页只渲染 1 个视图，但 23 个脚本（含 20 个视图/设置脚本）全部在首屏同步加载 | 入口脚本 23 个 / 1,671,046 B；B 阻断 three 后仍加载 20 个脚本 988,212 B（第 51, 100 行）；启动时 `view-home` 4,634 字符，`view-installations` 等 9 个视图 `len=0 hidden=true`（第 53 行） | `ui/index.html:150-169` 20 个无 `defer` 的 `<script src>`（`launcher.js` 286,104 B 排最后、68 ms duration）；`ui/tests/helpers/ui-script-order.cjs:45-69` 强制清单与 HTML 一致；`ui/js/api-mock.js` 也在第 152 行无条件加载 | 字节与加载清单确定；各模块是否可延后需 T-105/T-107 评估 |
| H3 | 启动期重复 API 请求与后台轮询（非字节大项，但属可省往返） | `/api/state` 各 2 次（第 31/35、82/86 行），资源 start：A 282/303 ms、B 96/112 ms；`/api/stats` 各 2 次（37/41、87/91；A 312/369 ms、B 121/131 ms）；`/api/downloads` 各 2 次（40/44、90/93；A 316/1752 ms、B 123/1596 ms）；`/api/worlds` 后紧跟 `/api/instances`（38/43、88/92）；11 条 fetch 合计仅 1,207 B | `ui/js/launcher.js:419-434`（renderHome 第 422 行 `loadState`、第 432 行 `refreshHomeStats`）与 `launcher.js:3198`（首次 `goTo('home')` 又 `refreshHomeStats`）导致 `/api/stats` 双发；`ui/js/sidebar-instances.js:75-85,139-153` 独立 `SG.api.getState()` + 8 s 轮询/焦点刷新，与 `launcher.js:61-97`（`loadState` 只缓存已 resolve 的 STATE，无 in-flight 合并）并发；`ui/js/launcher.js:4061,4121-4125` 首页队列拉 `/api/downloads`，`ui/js/downloads.js:52,1585-1604` 启动 1.5 s 后 `pillTick` 再拉一次（空闲后每 20 s）；`ui/js/api.js:739-742` `getWorlds()` 内再调 `getInstances()` 拉 `/api/instances` | 请求序列与代码行确定；实际延迟影响在 mock 中不可测 |
| H4 | 首屏出现 1 次 58 ms 长任务（A），B 无长任务 | 第 52 行：`[{"start":311,"dur":58,"name":"self"}] count=1 totalMs=58`；第 101 行 B：`[] count=0`；时间上落在首个 API 返回（state start 282 ms）与首页首次渲染/填数（stats start 312 ms 等）窗口 | 候选：`launcher.js:419-434` `renderHome` + `bindHome` + `refreshHomeStats` + `refreshHomeQueue`；也可能是 three 脚本执行后的连带 GC/首次布局；**探针未采集 longtask attribution/CPU profile，无法归因** | 测量事实确定，根因待定位（交 T-106 补观测） |

### 4.2 资源热点

| 编号 | 热点 | 测量证据 | 定位依据 | 结论状态 |
|---|---|---|---|---|
| R1 | three 三件套占静态资源近三分之一 | 682,834 B / 28 个唯一静态资源 2,124,749 B = 32.1%；占脚本 40.9%；`three.min.js` 单个 669,891 B（`probe-out.txt:49,51`；`analyze-out.txt:13`） | `ui/index.html:147-149`；`ui/vendor/three.min.js`（654.2 KB 磁盘、8 行、gzip 163.3 KB） | 确定 |
| R2 | 其余 20 个脚本 988,212 B 全量首屏加载，最大单文件 `launcher.js` 286,104 B | 脚本总计 23 个 1,671,046 B；gzip 461,861 B / Brotli 415,506 B；单文件：launcher 286,104、i18n 141,157、api 75,312、theme-studio 74,782、downloads 73,673、settings 60,171、api-mock 56,065…（`probe-out.txt:51`；`analyze-out.txt:15-41,50-73`） | `ui/index.html:150-169`；`ui/js/launcher.js` 5,331 行；各视图模块均在启动时执行 IIFE 并注册 `SG.*`（脚本顺序守卫 `ui-script-order.test.cjs:37-42,74-86`） | 字节确定；可拆分性需评估 |
| R3 | 4 个样式表 407,159 B / 约 2,776 条规则 / 12,878 行（`redesign.css` 181,203 B、`visual-overlay.css` 149,269 B 为主） | 第 51 行 CSS 编码 407,159 B；`analyze-out.txt:44-48`；运行时 `styleRules` 2,609（第 50 行） | `ui/index.html:8-11`；`ui/css/{figma,pineglow,redesign,visual-overlay}.css`；`scripts/check-css-tokens.cjs:4` 当前只覆盖前 3 个文件的 token 检查 | 体积确定；是否可直接裁剪未测（需覆盖率） |
| R4 | 同一个 `app-icon.png` 冷启被取 3 次（46,544 B × 3 = 139,632 B） | A：`img`@31 + `other`@310 + `other`@381；B 仅 1 次（第 51, 100 行）；静态引用只有 `ui/index.html:6`（favicon）与 `:20`（品牌图）两处，第 3 次来源未定位；该 PNG gzip 后 46,577 B（压不动） | `ui/index.html:6,20`；`ui/assets/app-icon.png` 46,544 B（`analyze-out.txt:25,76`） | 次数与字节确定；多出请求的发起方待查 |
| R5 | 静态资源服务无压缩、无缓存验证头 | 探针 mock 服务本身不压缩、`Cache-Control: no-store`（`probe.mjs:50`）；真实 `LocalApiService.StaticFiles.cs:79-85` 只设 Content-Type、读全文件、仅 index.html 替换 token 后直接写流，无 `Content-Encoding`、`ETag`、`Last-Modified`、`Cache-Control` | `dev/PineglowLauncher/Pineglow.Launcher.Services/LocalApiService.StaticFiles.cs:28-86`（尤其 79-85） | 代码确定；压缩/缓存对真实 WebView2 的耗时收益未测 |

### 4.3 渲染热点

| 编号 | 热点 | 测量证据 | 定位依据 | 结论状态 |
|---|---|---|---|---|
| V1 | 4 层样式叠加带来 2,609 条生效规则、约 2,776 条 CSS 规则；6 处 `backdrop-filter` 正好顶到玻璃预算上限 | 第 50 行 `styleRules:2609`、`backdropNodes:6`、`animatedNodes:0`、`skeletons:0`；`analyze-out.txt:44-48`：`backdrop-filter=6`、`box-shadow=285`、`transition=98`、`animation=14`、`infinite=4`；运行时 `activeInfinite=0`（第 169 行）；`docs/design/ui-premium-glass-v1.4.md:9` 预算「上限 6 处」 | `ui/index.html:8-11`；`ui/css/visual-overlay.css`（149,269 B / 5,913 行）；`docs/design/ui-premium-glass-v1.4.md:9,23,74` | 数量确定；样式重算成本未单独 A/B（A/B 的 `RecalcStyleDuration` 0.044 vs 0.020 s 与 three 绑定） |
| V2 | 冷启首页 DOM 轻（295 元素），但首屏有 58 ms 长任务（见 H4） | 第 50 行 295 元素 / 2,609 规则；第 52 行 58 ms 长任务 | `ui/js/launcher.js:419-434`、`bindHome`（含 `refreshHomeQueue` 第 4061 行）；`ui/js/news.js` 异步填充（`renderHome:421`）；具体函数未知 | 部分确定，根因待 profile |
| V3 | 视图切换最高为 skins 159 ms，其余 22–76 ms | 第 154-168 行：skins 159（len 3,179 / nodes 354）、downloads 22、content 38、playtime 41、settings 76（len 9,141）、installations 30；单次顺序测量 | `ui/js/skins.js:126-156`（`bindSkins` 里 `dispose()` 后新建 `Skin3DViewer`）；`ui/js/launcher.js:3102-3201`（`goTo` 异步 render → innerHTML → bind；`skins` 在 `def.bind` 中初始化 3D viewer） | 测量确定；是否由 WebGL/3D 初始化导致未验证 |
| V4 | 访问过的视图保留在 DOM，节点从 295 累积到 810 | 第 50 行冷启 295；第 154-168 行逐页 nodes 354→398→423→556→719→810；第 169 行 FINAL 810；`views` 初始仅 home 有内容（第 53 行） | `ui/js/launcher.js:3146` 只切换 hidden；`:3157-3177` 渲染后写入 `el.innerHTML` 并设 `dataset.rendered='1'`，`invalidate()`（`:3217-3221`）才移除缓存；未在离开时清空旧视图 | 累积事实确定；是否算性能问题/是否清理由 T-105 交互与状态保持需求决定 |

## 5. 优化清单（按收益 / 成本排序）

排序口径：先看**收益（首屏字节、主线程耗时、请求数/轮询的确定性与量级）**，再看**成本（改动文件数、是否触碰现有门禁、回归与测试成本）**，最后看证据置信度。以下均为**待批方案**，本卡不实施，也不代表 T-105/T-107 已批准；每项都给出改动点、预期效果和与下游卡的接口。

| 顺序 | 编号 | 优化项 | 收益（量级/证据） | 成本/风险 | 置信度 | 主要改动点 | 对门槛的影响 |
|---:|---|---|---|---|---|---|---|
| 1 | O1 | three.js + skin3d 按需加载（不进首屏） | 高：−682,834 B 原始（−32.1% 静态资源；gzip −171,654 / br −155,320）；A/B 单样本 `TaskDuration` −0.257 s、`dcl` −188 ms、`fcp` −128 ms、长任务 58→0 ms | 中：跨 `index.html`、`skins.js`/加载器与脚本顺序守卫；首次进入 skins 需等待本地加载 ~70 ms 量级（探针资源 duration） | 资源高；耗时中（单样本/顺序混杂） | `ui/index.html:147-149`；`ui/js/skins.js:132-156`；`ui/tests/helpers/ui-script-order.cjs` + `ui/tests/ui-script-order.test.cjs` | 现守卫要求 `SCRIPT_ORDER` 与 HTML `<script src>` 逐项一致，需 T-107 登记放宽口 |
| 2 | O2 | 收敛启动重复请求与后台轮询 | 中：每冷启去掉 state/stats/downloads 各 1 次重复 + 去掉 `/api/worlds` 附带的 `/api/instances`；去掉可见时每 8 s 的全量 `/api/state` 轮询与 1.5 s 首次 pill 拉取；mock 字节收益仅 1,207 B，主要省真实后端往返/主线程噪声 | 低：3–4 个 JS 文件小改 + 现有测试补断言；不改选择器/CSS | 请求与代码行高；耗时收益低（未在 mock 中量化） | `ui/js/launcher.js:432,3198,4061,4121-4125`；`ui/js/sidebar-instances.js:75-85,139-153`；`ui/js/downloads.js:52,1585-1604`；`ui/js/api.js:739-742` | 不改脚本清单；新增/修改前端测试须保持 `scripts/test-inventory.txt` 双向一致 |
| 3 | O3 | 静态资源 gzip/Brotli 协商 + ETag/Last-Modified/Cache-Control（index.html 保持 no-store） | 中：28 个唯一静态资源 2,124,749 → gzip 581,688（−72.6%）/ Brotli 530,490（−75.0%）；three 单文件 669,891→gzip 167,249/br 151,169；但回环下脚本加载约 70 ms 内完成，首屏耗时收益需真机复测，缓存命中收益本探针（no-store）未验证 | 中：C# 静态服务 + 新增测试；压缩 CPU 与缓存失效/页面 token 安全需设计；单文件解包路径已按版本+内容哈希（`UiBundle.BundleKey`）可支撑长缓存 | 字节高；耗时中低（未在 WebView2 测） | `dev/PineglowLauncher/Pineglow.Launcher.Services/LocalApiService.StaticFiles.cs:28-86`；新增 C# 测试；`index.html` 不可被缓存（token 替换在 81-84 行） | 不触 UI 脚本/选择器门禁；C# 改动需全套 C# 门槛；不改 `.github/workflows/*` 通过条件 |
| 4 | O4 | `app-icon.png` 三次请求收敛（先定位后修）+ PNG 无损优化 | 低-中：A 中 3 次请求合计 139,632 B → 目标 ≤1 次 46,544 B（−93,088 B/冷启，占 A 总 encoded 4.2%）；PNG gzip 压不动，无损压缩收益未测 | 低-中：先复测定位第 2/3 次 `other` 请求发起方；改静态缓存/引用/资源；若改像素需设计确认（仅无损重编码不改像素） | 观察确定；原因与 PNG 收益待测 | `ui/index.html:6,20`；`ui/assets/app-icon.png`；请求发起方需用 CDP `Network.requestWillBeSent` initiator 定位 | 资源闭包与 `verify-ui` 必须复跑；icon 约束交 T-107 对照 |
| 5 | O5 | live 模式不加载/不构造 `api-mock.js`（保留 mock/file:// 使用） | 低-中：−56,065 B 原始（−2.6% 静态；gzip 15.3 KB）、−1,041 行解析；并修正 `api.js:1656-1660` 注释说「live 模式下就是 null」但实际仍调用 `createMockApi` 的不一致 | 低-中：入口脚本清单与脚本顺序守卫同样需调整；`SG.apiAllowMockFallback` 显式降级路径需要保留/按需加载 mock | 字节高；耗时未单独 A/B | `ui/index.html:152`（api-mock 在 152 行、api.js 在 153 行）；`ui/js/api.js:1-15,1656-1660`；`ui/js/api-mock.js:271` | 同 O1 需 T-107 放宽口；`live-launcher.cjs:76-78` 仍会加载全部非 vendor 脚本，测试夹具需同步 |
| 6 | O6 | CSS 体积与规则精简（4 表 407,159 B / 约 2,776 条规则，先补覆盖率再动） | 不确定-中：redesign.css 181,203 B、visual-overlay 149,269 B 是主体；可能降低解析、样式重算与内存，但本探针没有 CSS 单独 A/B，且 T-104 新视觉语言可能重写这些层 | 高：跨 3–4 个大样式表与稳定选择器/主题 token；需逐视图视觉回归与 `verify-ui`；收益需先测 | 低（无实测收益） | `ui/css/*.css`；需 T-104/T-105 设计口径与 T-106 覆盖率工具；不得新增未登记字面色或破坏 6 处 backdrop 上限 | 受 CSS token 门槛（`scripts/check-css-tokens.cjs`，当前只列 3 个文件）、玻璃预算（≤6）、稳定选择器与 `verify-ui` 约束；**需先与 T-107 对齐** |

### 5.1 逐项说明与预期效果

#### O1 three.js / skin3d 按需加载（P0，收益高 / 成本中）

- **改动点**：
  1. `ui/index.html:147-149` 不再在首屏直接引入 `vendor/three.min.js`、`js/skin3d-core.js`、`js/skin3d.js`；改为由前端加载器在需要时按序加载（three → skin3d-core → skin3d）。
  2. 触发时机放在**首次进入 skins 视图**（`ui/js/skins.js:132-156` 的 `bindSkins` 创建 `Skin3DViewer` 之前）或用户表现出进入意图时（导航悬停/聚焦/按下后的低优先级预取，需 T-105 交互确认）。加载中展示现有加载态，失败/WebGL 不可用时继续走 `showFallback`（`skins.js:135-156` 已有兜底，不新增第二套错误 UI）。
  3. 保留 `Skin3DViewer`/`THREE` 缺失时的 `showFallback(t('skin.webglFallback'))` 行为（当前 `skins.js:146-156`）；不改变 skins 视图结构与稳定选择器。
  4. 同步更新脚本清单守卫：`ui/tests/helpers/ui-script-order.cjs`（`SCRIPT_ORDER` 单一来源）与 `ui/tests/ui-script-order.test.cjs`（现断言 `SCRIPT_ORDER` 与 `index.html` `<script src>` 完全相等、且磁盘所有 `ui/js/*.js` 都登记、`three` 在 `skin3d.js` 之前）。需要 T-107 给出「延迟加载脚本」的登记方式（例如在清单中加 `load: 'lazy'` 类别，或在测试中允许由加载器按固定顺序加载的条目），**不得删测试或放宽断言来迁就实现**。
- **预期效果**：冷启静态字节 −682,834 B（唯一静态资源 2,124,749 → 1,441,915 B；gzip 581,688 → 410,034 B；Brotli 530,490 → 375,170 B）；探针 A/B 单样本显示 `TaskDuration` 0.362→0.105 s、`ScriptDuration` 0.056→0.008 s、`dcl` 285→97 ms、`load` 291→101 ms、`fcp` 272→144 ms、长任务 58→0 ms。**其中耗时差值须按 §3.6 用 T-106 的交替 N≥5 复测确认；`LayoutDuration` 0.171→0.008 s 不单独归因。** 首次点开 skins 会增加一次本地加载（探针里 three.min.js 资源 duration 70 ms、start 31→end 101；本地回环下量级预计相近，但实际首次 3D 呈现还需 WebView2/GPU 测试）。
- **风险**：首次打开皮肤页的等待与失败路径；`ui/tests/helpers/live-launcher.cjs:76-78` 已跳过 vendor，但其它测试若在加载时假定 `THREE`/`Skin3DViewer` 存在需排查；`preview-motion.html` 是独立预览页（`ui/preview-motion.html:134-136`），不在生产入口，不受影响。

#### O2 启动重复请求与后台轮询收敛（P1，收益中 / 成本低）

- **改动点**：
  1. `/api/state` 双发：`ui/js/sidebar-instances.js:75-85` 的 `load()` 直接调用 `SG.api.getState()`，模块在 `DOMContentLoaded` 即 `wire(); load();`（`sidebar-instances.js:148-153`），与 `launcher.js:69` 的 `loadState()` 并发；改为复用 launcher 的 `STATE`（经注入的 getter/刷新回调）或让 `loadState()` 合并 in-flight promise（`launcher.js:61-97` 目前只在 resolve 后缓存 `STATE`，并发调用会各自发出请求）。同时评估去掉/降低 `sidebar-instances.js:141-143` 每 8 s 的 `getState()` 轮询（保留 `focus`/`visibilitychange` 的按需刷新，或改用轻量接口/launcher 事件）。
  2. `/api/stats` 双发：`launcher.js:432`（`renderHome` 内首次调用 `refreshHomeStats()`）与 `launcher.js:3198`（首次 `goTo('home')` 在渲染后再次调用）。让 `goTo` 仅在「已缓存首页再次进入」时刷新，或让 `refreshHomeStats` 合并进行中的请求；保持 `PERF-01`「统计不阻塞首页关键路径、按导航代次丢弃迟到响应」的语义（`launcher.js:125-138`）。
  3. `/api/downloads` 双发与轮询：首页 `refreshHomeQueue(el)`（`launcher.js:4061,4121-4125`）已在 `bindHome` 拉过任务；`downloads.js:52` 在 `wire()` 末尾调用 `startPillPoller()`，1,500 ms 后 `pillTick`（`downloads.js:1585-1604`）在首页再拉一次（A 资源 start 316 与 1,752 ms；B 为 123 与 1,596 ms）。可让首页队列结果同步给岛/胶囊，或把初始 pill tick 改为「已有任务数据则跳过/按空闲 20 s」；保留有活动任务时 3 s 轮询（`downloads.js:1437-1438`）。注意 `document.hidden` 暂停逻辑（`downloads.js:1588`）不能破坏。
  4. `/api/instances` 附带请求：`ui/js/api.js:739-742` 的 `getWorlds()` 在 `/api/worlds` 之后固定再调 `getInstances()`（`/api/instances`），而启动时 launcher 已有 `STATE.instances`；可让 `getWorlds()` 接受调用方传入的实例表，或由后端在 `/api/worlds` 映射，减少一次请求（raw 第 38/43、88/92 行）。
- **预期效果**：冷启 2.5 s 内 HTTP 请求 A 43 → 约 39 次（12 API → 8 API：state/stats/downloads 各由 2→1，instances 去掉；`/api/news` 保留；资源条目 fetch 11→7）；侧栏可见状态下每 8 s 的 `/api/state` 全量轮询消失（代码事实，运行时长未测）；mock 下 fetch 总字节仅 1,207 B，故**字节/时间收益需在真实 LocalApiService 上测量**，本项主要收益是往返次数、后端序列化/磁盘读取与主线程回调噪声。
- **风险**：侧栏实例列表与主页/实例页的状态同步时序变化；必须保留 `loadState()` 失败不缓存（`launcher.js:62-90`）、`PERF-01` 代次校验、下载轮询页面隐藏暂停与失败重试；测试要断言请求次数减少**且**原有刷新/失败重试路径仍工作。

#### O3 静态资源压缩与缓存验证头（P1，收益中 / 成本中）

- **改动点**：`dev/PineglowLauncher/Pineglow.Launcher.Services/LocalApiService.StaticFiles.cs:28-86`：
  1. 对 `.css`/`.js`/`.json`/`.svg` 等可压缩文本按 `Accept-Encoding` 返回 gzip/Brotli（可预压缩缓存或按文件 mtime/内容哈希缓存）；已有 `UiBundle` 单文件解包路径按 `版本 + 内容哈希` 命名（`UiBundle.cs:220-249`），发行形态下可用 immutable 缓存。
  2. 对非 `index.html` 静态文件补 `ETag`/`Last-Modified` 与 `If-None-Match`/`If-Modified-Since` → 304；`Cache-Control` 按部署形态选择 `no-cache`（带 ETag 复验）或版本化路径下 `public, max-age=…, immutable`。**`index.html` 因每请求注入会话 token（`StaticFiles.cs:81-84`）必须保持 `no-store` 或等效不可缓存，并避免 token 进入缓存键/日志。**
  3. 新增加 C# 测试覆盖：`Content-Encoding` 与实际解压内容一致、`Vary: Accept-Encoding`、304 分支、index 不缓存且 token 替换仍生效、HEAD 等边界（如实现）。
- **预期效果**：唯一静态资源 2,124,749 B → gzip 581,688 B / Brotli 530,490 B（下表为按文件计算的确定性数字）；真实 WebView2 下可减少本地套接字传输与磁盘读取量，并让重复启动/刷新命中缓存；**但探针里资源加载已很快（脚本 31–32 ms 起、约 70 ms 内加载完），压缩/缓存对首屏 DCL/FCP 的收益本实验没有测到，不能写成已证实**。需在 T-106 增加真实 WebView2（冷/暖 user-data-dir、单文件 EXE）对照。
- **对照数据（由 `analyze-out.txt` 的同一源工作树文件计算，与 raw 单文件 encoded 一致）**：

| 资源 | 原始字节 | gzip 9 | Brotli q6 | 压缩后降幅（gzip / br） |
|---|---:|---:|---:|---:|
| `vendor/three.min.js` | 669,891 | 167,249 | 151,169 | −75.0% / −77.4% |
| `js/launcher.js` | 286,104 | 82,482 | 71,073 | −71.2% / −75.2% |
| `css/redesign.css` | 181,203 | 31,549 | 29,021 | −82.6% / −84.0% |
| `css/visual-overlay.css` | 149,269 | 23,571 | 22,424 | −84.2% / −85.0% |
| 全部 28 个唯一静态资源 | 2,124,749 | 581,688 | 530,490 | −72.6% / −75.0% |

- **风险**：压缩 CPU（应缓存压缩结果而非每次压）、缓存失效导致升级后仍加载旧 JS/CSS（单文件解包路径已是 `版本-哈希`，需确认开发树/目录包形态）、`Accept-Encoding` 缺失时回退原文件、响应头 `Vary` 正确；不改 `.github/workflows/*` 通过条件，不引入外部库/外链。

#### O4 `app-icon.png` 三次请求与 PNG 体积（P2，收益低-中 / 成本低-中）

- **改动点**：先定位第 2/3 次 `other` 请求的发起者（探针 `resources` 只给 initiator 类型/时间，没有调用栈；用 CDP `Network.requestWillBeSent` 的 initiator 或 DevTools 复测），再决定修引用/走 O3 缓存头/调整 favicon 声明；静态引用仅 `ui/index.html:6`（`link rel=icon`）与 `ui/index.html:20`（`img.brand-pixel`）。若确认 PNG 可无损重压缩（不改像素尺寸与内容），可减小 46,544 B 的源文件（gzip 46,577 B 基本压不动）。
- **预期效果**：A 样本中 3 次请求 139,632 B → ≤1 次 46,544 B，冷启省 93,088 B（A 总 encoded 2,219,044 的 4.2%）；PNG 无损压缩的具体节省量需实测，本卡不填估计数。对首屏耗时的影响预计小（两次 `other` 在 310/381 ms 命中，未阻塞 `load`）。
- **风险**：如果改动了图像内容会触碰品牌视觉与 `verify-ui`（需要设计确认）；仅改缓存/引用需复跑资源闭包与 `verify-ui`。`icon` 家族约束按 T-107 清单核对。

#### O5 live 模式不加载 / 不构造 `api-mock.js`（P2，收益低-中 / 成本低-中）

- **改动点**：`ui/index.html:152`（`api-mock.js`）与 `ui/js/api.js:1-15,1656-1660`。`api.js:10` 在 `data-pineglow-product` 或 `http:` 下判定为 `live`；`api.js:1656-1660` 注释写「live 模式下它就是 null」，但代码只要 `SG.createMockApi` 存在就调用 `SG.createMockApi(delay)`。改为 live 模式不加载/不执行 `api-mock.js`，且仅在非 live 或显式 `SG.apiAllowMockFallback` 且确需降级时按需加载 mock；保留 file:// 验收与测试夹具的 mock 路径。`live-launcher.cjs:76-78` 会加载全部非 vendor 脚本，测试夹具也要同步调整。
- **预期效果**：静态字节 −56,065 B（唯一静态资源 −2.6%；gzip −15.3 KB）、少解析 1,041 行、少构造一次 mock adapter。探针是 http 源（live 模式），A/B 中都加载了它；未做单独阻断对照，耗时收益未测。
- **风险**：`SG.apiAllowMockFallback` 显式开关的既有语义（`api.js:1663-1670`）、错误文案/降级测试与 `ui-script-order` 守卫；不得删 mock 文件（`ui/js/api-mock.js` 仍被测试/`file://` 验收使用）。

#### O6 CSS 体积与规则精简（后续，收益不确定 / 成本高）

- **现状**：4 表 407,159 B、约 2,776 条规则、12,878 行；`redesign.css` 181,203 B（约 1,328 条规则）与 `visual-overlay.css` 149,269 B（约 783 条规则）是主体；`styleRules` 2,609、`backdrop-filter` 6、`box-shadow` 285、`transition` 98。`docs/design/overhaul-2026-12/03-design-language.md` 与 T-104/T-108 方向稿将调整视觉 token，因此本卡不建议在 T-105 落地前直接裁剪。
- **改动点（分阶段）**：① 交 T-106 在基线里增加 CSS 覆盖率/未用规则统计（按视图采集）；② T-105/T-104 确定方向与新 token 后，再合并重复声明、拆分非首屏视图样式、去掉已确认未用的选择器；③ 每次改动过 `scripts/gates.cjs` 的 CSS token / inventory / closure 与 `verify-ui`。
- **预期效果**：可能降低 CSS 解析、样式重算与布局成本（冷启 A/B 的 `RecalcStyleDuration` 只有 0.044/0.020 s 且未被单独归因），**本探针没有 CSS 单独对照，不填量化收益**。
- **风险/约束**：T-104 新视觉语言将改 token；当前 `scripts/check-css-tokens.cjs:4` 只检查 `figma.css`/`pineglow.css`/`redesign.css`（`visual-overlay.css` 不在其列表），不能借精简绕过 token 检查；玻璃 6 处上限、稳定选择器与 `ui/tests/ui-visual-contract.test.cjs` 均需保持；**须先与 T-107 对齐**。

### 5.2 未列入排序的待验证项（有测量信号，但根因/收益未定）

- **H4 首屏 58 ms 长任务**：先由 T-106 增加 `PerformanceObserver('longtask')` 的 attribution（`PerformanceLongTaskTiming.attribution`）或 CDP `Profiler`/`Tracing` 采集，定位到 `renderHome`/`bindHome`/`refreshHomeStats`/three 加载后执行的哪一段，再决定是否拆分渲染或延后非关键数据填充；当前不把它写成已归因的优化项。
- **V3 skins 159 ms 与 V4 DOM 累积（295→810）**：skins 的 159 ms 可能与 `bindSkins` 内新建 `Skin3DViewer`（`skins.js:146-151`）有关，但探针没有阻断对照/分段计时；DOM 累积是视图缓存策略（`launcher.js:3146-3177`）的结果，是否在离开视图时清理需 T-105 结合「返回保持滚动/筛选状态」的交互要求决定，不能直接当泄漏处理。
- **真实 WebView2 / 单文件 EXE 通道**：T-106 需要单独跑一条真机通道（真实 `LocalApiService`、WebView2 缓存、GPU/WebGL、从单文件 EXE 解包 `UiBundle` 后的 `UI/` 目录、真实数据规模），本卡数据只作前端 mock 通道的初值。

## 6. 与 T-105 / T-106 / T-107 的接口对齐

> 编写时（2026-12-16）`docs/design/overhaul-2026-12/` 下只有 01/02/03/06/07，T-105/T-106/T-107 的正式文档尚未产出；以下是对齐建议与输入，**不代替下游卡定稿**，也不修改任何门槛。

### 6.1 给 T-105 性能目标的建议（指标 / 基线 / 目标 / 测法）

| 建议指标 | 口径与测法 | T-109 实测基线（单样本，mock+Headless Edge） | 建议目标（待 T-105 定稿，T-106 用 N≥5 复测校准） | 对应项 |
|---|---|---|---|---:|
| 首屏率先加载脚本字节 | `probe.mjs` 的 `resources` 中 `initiator=script` 的 `encodedBodySize` 求和 | A 1,671,046 B（23 文件，其中 three 三件套 682,834）；B 988,212 B（20 文件） | 首屏不加载 three/skin3d（0 B）；首屏脚本总量 ≤1,000,000 B | O1、O5 |
| 首屏主线程 `TaskDuration` | CDP `Performance.getMetrics`，Page.navigate 后 readyState complete + 2,500 ms 采 | A 0.362 s；B 0.105 s | ≤0.15 s（N≥5 中位数；先按 T-106 校准） | O1、O3、O5 |
| 首屏长任务 | `PerformanceObserver('longtask')` count / total ms（≥50 ms） | A 1 次 / 58 ms（start 311 ms）；B 0 次 | 首屏 0 次（root cause 归因后由 T-106 固定门禁） | O1 + T-106 观测 |
| 首屏 DCL / FCP | Navigation Timing `domContentLoadedEventEnd` / `first-contentful-paint` | A 285 / 272 ms；B 97 / 144 ms | ≤150 / ≤180 ms（建议初值，待复测） | O1、O3 |
| 首屏 HTTP 请求数 / 重复请求 | 原始请求日志或资源条目（同一路径重复次数） | A 服务端 43 次请求（`/` 1 + 静态 28 + API 12 + 多余图标 2）；state/stats/downloads 各 2 次 | state/stats/downloads 各 1 次；首屏总请求 ≤39（完成 O4 后 ≤37） | O2、O4 |
| 视图切换耗时 | 点击导航 → 目标视图可见且内容非空 → 一帧 rAF | skins 159、settings 76、playtime 41、content 38、installations 30、downloads 22 ms | 待 T-106 N≥5 基线后定（skins 单列 3D 初始化预算） | 待验证项 |

### 6.2 给 T-106 的基线口径输入

- **体积基线**：入口 28 个唯一静态资源 2,124,749 B（CSS 407,159 / 脚本 1,671,046 / 图片 46,544）；探针 A 实际加载 41 条资源 2,219,044 encoded / 2,231,344 transfer（含重复图标与 11 条 fetch），B 1,443,122 / 1,453,922；gzip/br 潜力见 §3.5。建议 T-106 同时记录 encoded、transfer 与压缩后大小，并注明服务是否压缩、是否有缓存头。
- **节点基线**：冷启首页 `DOM.elements=295`、`styleRules=2,609`、`backdropNodes=6`、`animatedNodes=0`、`skeletons=0`；访问 6 视图后 `FINAL DOM nodes=810`。**不要用 CDP `Performance.getMetrics` 的 `Nodes`/`Documents`/`Frames`/`JSHeapUsedSize` 当页面指标**（本实验 B 组这些值反而大于 A 组，见 §3.6-3）。
- **耗时基线**：A/B 表 §3.3 与视图切换 §3.4；T-106 的测法应改为：每个对照臂使用**全新 user-data-dir**、交替顺序（ABBA 或随机化）、至少 5 次重复，报告中位数 / 最小 / 最大 / p95，并固定记录 OS、CPU/内存、Node、Edge 版本（本次 raw 缺 Edge 版本）；把「页面导航首屏」与「EXE/WebView2 冷启」分成两条通道分别设阈值。
- **错误类指标**：本探针**没有采集** console error / `Runtime.exceptionThrown` / `Network.loadingFailed` / HTTP 4xx/5xx；raw 中只有末尾清理临时目录的 EPERM（非页面错误）。T-106 需补这些监听，并在基线中记录「0 个未捕获异常 / 0 个失败请求」之类的可判定值；本卡不虚构错误数。
- **自动验收门建议（待 T-106/T-107 设计，不改变现有 workflow 通过条件）**：
  1. 静态首屏预算断言：入口 `index.html` 的脚本/样式引用与磁盘体积求和，限制首屏脚本字节、three 三件套不得在首屏执行；可落 `ui/tests/` 现有测试文件或新增文件（若新增文件须同步 `scripts/test-inventory.txt`）。
  2. 资源闭包：延迟加载的 `three.min.js`/`skin3d-*.js` 仍须被 `scripts/check-ui-resource-closure.cjs` 的闭包覆盖（JS 内以静态字符串引用会被其扫描；不要用拼接路径绕过）。
  3. 脚本顺序契约：把 O1/O5 的延迟加载方式写入 T-107 认可的清单结构，并保留顺序断言（three → skin3d-core → skin3d；所有 `ui/js/*.js` 仍登记）。
  4. 行为门（交 T-106）：用 `probe.mjs` 同类 CDP 观测做首屏请求数、长任务、首屏脚本字节与压缩头检查；headless 作为开发门，真实 WebView2 作为验收门，两者结果都落 `docs/evidence/`。
  5. 若 O3 采纳：新增 C# 测试断言 gzip/br、304、index 不缓存与 token 注入；不删除或放宽现有测试。

### 6.3 T-107 门禁约束对照（本清单不违反现有门槛；需要放宽的只登记、不自行修改）

| 现有门槛/约束 | 当前规则（位置） | 本清单影响与要求 |
|---|---|---|
| 脚本清单守卫 | `ui/tests/ui-script-order.test.cjs:37-42`（`SCRIPT_ORDER` 必须与 `index.html` `<script src>` 逐项一致）、`:74-86`（`ui/js/*.js` 全部登记）、`:90-100`（three 在 skin3d.js 前、launcher.js 最后）、`:139-150`（视图脚本在 launcher 前）；helper `ui/tests/helpers/ui-script-order.cjs:45-69,80-97` | O1/O5 若把脚本移出首屏 `<script src>`，会触发这些断言。**需 T-107 登记为「延迟加载脚本」的正式放宽口**（保留登记与顺序断言），未批准前不得落地；不得删测试或改断言迁就 |
| 资源闭包门槛 | `scripts/check-ui-resource-closure.cjs`（入口、CSS、JS 本地静态引用闭包，缺失/非法引用 exit 1） | O1/O5 的延迟脚本必须保留在 `ui/` 中且以可扫描的静态本地路径引用；O4 资源替换后必须复跑 closure |
| CSS token 门槛 | `scripts/check-css-tokens.cjs:4` 当前只列 `figma.css`/`pineglow.css`/`redesign.css`；非 `:root` 不得出现字面色值 | O6 不新增字面色、不绕过 token 检查；注意 `visual-overlay.css` 不在当前检查列表，CSS 精简前需与 T-107 对齐覆盖口径 |
| 玻璃预算 | `docs/design/ui-premium-glass-v1.4.md:9`：backdrop 上限 6 处、只在浮层；`:23` 不透明回退 | 现状运行时 `backdropNodes=6` 已在上限；本清单 O1–O5 不新增 blur/玻璃层；任何新增须先由 T-107/T-104 修订预算 |
| 测试清单双向一致 | `scripts/test-inventory.txt`（前端测试清单，正式测试数双向断言） | O2/O3 若新增前端测试文件须同步 `scripts/test-inventory.txt`；修改现有测试文件不改变计数；C# 测试增补走 C# 门槛 |
| `verify-ui` 要求 | `AGENTS.md`「UI 改动的完成前验证（verify-ui，2026-12-15 起）」 | 任何 O1/O2/O4/O6 的 `ui/**` 落地在声称完成前必须跑 `node scripts/gates.cjs --only inventory,css-tokens,closure` 与 `ui-smoke`/真机验证并写明未验证项；本卡不改 `ui/**` |
| 硬约束 | `AGENTS.md` 硬约束 1–7；不改 `.github/workflows/*` 通过条件、不删测试/不放宽断言、不 `git add -A`、不把跳过写成通过 | 以上全部为「待批方案」，T-109 本身只增文档与证据，未改门槛、未提交/推送 |

## 7. 未验证与后续

1. **未在真实 WebView2 / 单文件 EXE 中验证**：本文所有耗时数字来自本地 mock 服务 + Edge 159 headless + `--disable-gpu`；`LocalApiService` 静态服务（O3）、`UiBundle` 解包、Avalonia 宿主/WebView2 冷启时间未测量。
2. **未重复采样**：A/B 各 1 次、视图切换各 1 次，顺序固定；需 T-106 用交替顺序 N≥5 复测，才能把 O1 的耗时收益从「单样本观察」升级为「可验收基线/门禁」。
3. **未采集 CPU profile / long task attribution / console error / 网络失败**：H4 的 58 ms 长任务根因、V3 skins 159 ms 的构成均未确定；错误类基线由 T-106 补。
4. **未评估真实数据规模**：mock 只有 2 个实例、空账号/下载/主题；真实 Mod 列表、3D 皮肤预览、下载任务、日志查看、截图等负载未覆盖。
5. **O4/O3 的收益待测**：app-icon 第 2/3 次请求来源、PNG 无损压缩节省、压缩/缓存对 WebView2 的耗时收益均需复测；O6 需先测 CSS 覆盖率并与 T-104/T-107 对齐。
6. **验证/复跑方式**：原始数据核对见 `docs/evidence/v15/T-109/数字摘录.txt` 与 `交付说明.md`；复跑原始探针时应使用**新的输出文件**，不要改写 `docs/evidence/v15/T-109-perf-probe/probe-out.txt`。
