# W1-2（R1）零实例首次启动黄金路径 · 交付记录

> 日期：2026-12-25（Asia/Hong_Kong） · 依据：[启动器研究报告](../../research/mc-launcher-study/README.md) §6.2 R1
> 分支：`feat/w1-r1-zero-state-golden-path-20261225`（基于 `feat/w1-r2-webview2-fallback-20261225 @ 9016eaf`）
> 状态：**实现 + 自测完成 + 独立 QA 工作树复跑通过（见 §5）**；合入与发版仍需用户明确授权（`FormalPhaseApproval=NOT_GRANTED`）

## 1. 问题与交付

空白数据根（零实例）时，v2 实例工作台原来只有一个静态空态块 `stateBlock`（「还没有游戏实例 / 点右上角 + 新建…」），用户必须自己理解并跨页完成：先建实例 → 去下载页找版本 → 回来启动。R1 要求一条无需进入下载筛选页即可完成首次启动的三步引导。

**改造后**：`STATE.instances.length === 0` 且 `STATE.golden.completed === false` 时，实例工作台直接渲染 `#v2GoldenPath`：

| 步骤 | 页面动作 | 真实 API |
|---|---|---|
| **① 账号**（可稍后） | 显示当前账号（若有）；离线用户名默认取 `config.playerName`，可改后「添加离线账号」（成功后自动进第 2 步）；或点「稍后添加账号，先选版本」直接继续；另有「打开账号设置（微软 / 外置）」跳全局设置 `account` 分组 | `SG.api.addOfflineAccount(name)` → `SG.api.getAccounts()`（失败留在本步并显示原因，输入不丢） |
| **② 版本**（默认最新正式版，可换版本/加载器） | 进入即读取远程正式版列表（排除 snapshot，默认选第一条）；下拉可换其它正式版；加载器下拉：Vanilla/Fabric/Forge/NeoForge/Quilt；`上一步：账号` 可退回 | `SG.api.getRemoteVersions({ preferRemote: true, throwOnRemoteError: true })`（上游失败留在本步显示 `无法读取版本列表` + 「重新读取版本列表」；主按钮禁用而不是假装可用） |
| **③ 安装并启动** | 显示目标实例/版本/加载器；真实进度条 + `下载中 32% · 96.0 MB / 300.0 MB · 4.0 MB/s` 状态行；下载完成后若非 Vanilla 自动 `installLoader`；完成后出现主按钮「启动游戏」与次按钮「进入实例工作台」；失败留在本步给原因与「重试安装 / 重试安装加载器 / 重试读取进度」 | `SG.api.createInstance({name, version})` → `getInstances` → `SG.api.downloadVersion(version, instId)` → 轮询 `SG.api.getDownloads()`（一次性 `setTimeout`，空闲即停）→ 成功后 `SG.api.installLoader(instId, loader, '')` → 「启动游戏」走既有 `prelaunch-check` + `toggleLaunch()`（复用运行态/状态坞/退出轮询） |

**副作用与安全**：
- 只调用既有 `SG.api` / LocalApi 接口；**零新增遥测、零第三方请求、零后端改动**。
- 没有自动添加微软 / 外置账号的捷径（引导内只做离线快添与跳设置；微软设备码 / 外置登录仍走既有设置页，避免重复实现登录状态机）。
- 任何失败都在当前步显示 `role=alert` 的脱敏后原因（`errText`），不编造成功；下载状态只来自 `getDownloads()` 真实 DTO。
- 一旦实例已创建（第 3 步进行中），离开本页再回来直接进入该实例的正常工作台，下载在后台继续（不残留半截向导）；`completed` 后让出给正常实例工作台。
- 零实例时侧栏空态同步改为「还没有游戏实例 / 按右侧向导完成首次启动。」（不再误报「没有匹配的实例 / 调整搜索关键词或加载器筛选」）。

## 2. 改动文件

| 文件 | 类型 | 说明 |
|---|---|---|
| `ui/v2/v2-workspace-core.js` | 修改 | 新增纯函数：`GOLDEN_STEPS`、`GOLDEN_LOADERS`、`goldenReleaseList`、`goldenDefaultVersion`、`goldenInstanceName`、`goldenLoaderLabel`、`goldenTaskPhase`、`goldenTaskPercent`、`goldenTaskSummary` 并导出 |
| `ui/v2/v2-shell.js` | 修改 | `STATE.golden` 状态、`renderGoldenPath()` 及三个步骤渲染、`goldenLoadVersions` / `goldenAddOfflineAccount` / `goldenStartInstall` / `goldenInstallLoader` / `goldenPollOnce` / `goldenRetry*` / `goldenLaunch` / `goldenEnterWorkspace`；委派 click/input/change 事件接线；`renderSidebarInstances` 零实例空态；`goToView` 离开工作台时停本地轮询并标记 `viewLeft` |
| `ui/v2/v2-views.css` | 修改 | 追加 `.v2-golden*` 紧凑样式（复用 `v2-settings-h1` / `v2-settings-sub` / `v2-field-row` / `v2-field-hint` / `v2-field-error` / `v2-filter-field is-stacked` / `v2-select v2-select-sm` / `v2-progress` 等既有组件）；四表合计 **76,703 B ≤ 76,800 B**（余量 97 B） |
| `ui/tests/v2-golden-path.test.cjs` | 新增 | 6 条前端契约测试（GOLDEN-1..6） |
| `scripts/test-inventory.txt` | 修改 | 登记 `node ui/tests/v2-golden-path.test.cjs` |
| `docs/design/v2-2026-12/scenarios/mock-server.cjs` | 修改 | 仅在 `mockFlags.goldenPath === true` 时启用的内存夹具：空实例/空账号 `/api/state`、`POST /api/instances`、`GET /api/accounts`、`POST /api/accounts/offline`、`POST /api/instances/:id/install-loader`；金路径任务 `progressStep=0.08`（约 13 次轮询≈7s 完成，便于观察进度）；`resetMockState()` 复位并默认 `goldenPath:false`，**不影响既有场景** |
| `docs/design/v2-2026-12/scenarios/golden-path.json` | 新增 | 真实 Edge 冒烟场景 2 个（深色零状态全链路、浅色版本读取失败→重试→退回），每个场景末尾复位 mock 状态 |

**未改动**：任何 C# 源文件、`dev/`、版本号、`.github/workflows/*`。

## 3. 验证结果（本次执行者自测）

| 验证 | 命令/对象 | 结果 | 原始证据 |
|---|---|---|---|
| 新契约测试 | `node --test ui/tests/v2-golden-path.test.cjs` | **6 通过 / 0 失败** | `smoke-golden/run.log` 上方测试输出 |
| 全量五道门 | `node scripts/gates.cjs` | exit 0：`csharp PASS 2079 通过 / 0 失败 / 0 跳过`；`inventory PASS 750 通过 / 0 失败`（744+6）；`css-tokens 71`；`closure PASS`；`v15 6/6 PASS`；四表 CSS **76,703 B ≤ 76,800 B** | `gates-r1.txt` |
| 真实 Edge · 黄金路径冒烟（mock 空白夹具） | `node scripts/ui-smoke.mjs --scenario docs/design/v2-2026-12/scenarios/golden-path.json --base-url http://127.0.0.1:4222` | **2/2 场景 PASS**：① `golden-path-zero-state-dark-1440x900`：零实例显示 `#v2GoldenPath`（3 步、第 1 步 `aria-current=step`）→ 填 `Steve` 添加离线账号（`/api/accounts` 实测返回 Steve）→ 第 2 步默认 `1.21.6`、12 个正式版、5 个加载器 → 选 `Fabric` 点「创建实例并安装」→ 第 3 步真实轮询进度（截图时 32%，`0<width<100`）→ 自动安装加载器 → `安装完成 … Fabric。可以启动游戏了。`、`aria-valuenow=100`、`/api/instances` 回读 `我的世界 1.21.6|1.21.6|Fabric` → 点「启动游戏」→ 正常实例工作台 `#v2InstTitle=我的世界 1.21.6`、`#v2BtnLaunch` 变「结束游戏」、7 个页签、`#v2GoldenPath` 已消失；② `golden-path-versions-error-retry-light-1280x800`：`failVersions:true` → 第 2 步显示 `无法读取版本列表：版本清单上游不可达（mock 故障注入）`、`[data-golden-step='2'][aria-current=step]`、主按钮禁用、重试按钮可见并截图；清除故障注入后「重新读取版本列表」→ 选项回来默认 `1.21.6` → 「上一步：账号」回到第 1 步 | `smoke-golden/report.json`、`smoke-golden/01..06-*.png` |
| 既有场景回归（同 mock 进程内顺序执行） | `phase1.json` + `phase2.json` | **2/2 场景 PASS**；**3/3 场景 PASS**（确认 mock 改动与侧栏空态改动不破坏原有七页签/六视图） | `smoke-phase1/report.json`、`smoke-phase2/report.json` |
| Release 单文件 EXE + 真实 WebView2 | `dotnet publish … -p:PublishSingleFile=true` → `node scripts/verify-ui-pages-live.cjs --app publish/Pineglow.Launcher.exe` | `UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0` | `live-ui/report.json` |

### 截图证据（真实 Edge 渲染，mock 后端）

| 文件 | 画面 |
|---|---|
| `smoke-golden/01-golden-step1-account.png` | 深色 1440×900：零实例首屏三步条（第 1 步高亮）、账号说明、离线用户名 `Alex`（默认取 config.playerName）+「添加离线账号」、「稍后添加账号，先选版本」主按钮、「打开账号设置（微软 / 外置）」次按钮；侧栏「实例 0」+「还没有游戏实例 / 按右侧向导完成首次启动。」 |
| `smoke-golden/02-golden-step2-version.png` | 第 1 步打勾已完成，第 2 步高亮；两列等宽 `游戏版本（默认最新正式版）` 选择器显示 `1.21.6 · 2026-07-08`，`加载器` 显示「原版（Vanilla）」；下方主按钮「创建实例并安装」+「上一步：账号」；侧栏账号已变 Steve（离线模式） |
| `smoke-golden/03-golden-step3-installing.png` | 第 3 步高亮；目标「我的世界 1.21.6 · Minecraft 1.21.6 + Fabric」；进度条 32% 与「下载中 32% · 96.0 MB / 300.0 MB · 4.0 MB/s」 |
| `smoke-golden/04-golden-step3-installed.png` | 进度 100%；「安装完成：Minecraft 1.21.6 · Fabric。可以启动游戏了。」；主按钮「启动游戏」+「进入实例工作台」；侧栏「实例 1」与 `我的世界 1.21.6` 条目 |
| `smoke-golden/05-golden-launched-workspace.png` | 点击启动后回到正常实例工作台（标题 `我的世界 1.21.6`，7 个页签，启动按钮为「结束游戏」，状态坞运行态） |
| `smoke-golden/06-golden-step2-versions-error.png` | 浅色 1280×800：第 2 步错误态 `无法读取版本列表：版本清单上游不可达（mock 故障注入）` +「重新读取版本列表」按钮，主按钮禁用，仍停在第 2 步 |

## 4. 未验证 / 已知边界（必须保留）

1. **未用真实上游下载完整 Minecraft**：全链路使用 mock 后端验证 UI 状态机与 API 调用；真实 `createInstance` → `downloadVersion` → `installLoader` 在当前机器实际运行会下载数百 MB 游戏文件，本轮未执行，也未验证真实网络失败分支。真实 EXE 只验证了正常路径七视图不回归。
2. **真实单文件 EXE 的首次启动自动创建了默认实例「默认游戏」**：因此 `verify-ui-pages-live` 的 v2-instance 视图进入的是正常工作台，**没有在真实 EXE 上复现零实例向导**；向导画面来自 mock 夹具 + 真实 Edge。真实后端返回的版本列表形状/错误码与 mock 可能有差异，需真实环境首次安装实测补证。
3. **微软 / 外置账号不在引导内完成**：只提供离线账号快速添加与跳「全局设置 → 账号」的入口；未在向导里实现微软设备码/外置登录 UI（沿用现有设置页）。
4. **加载器安装**：调用 `installLoader(inst.id, loader, '')` 让后端取最新版本；未在真实后端上验证空 loaderVersion 对 Fabric/Forge/NeoForge/Quilt 的最新版选择与失败原因，也未加载加载器版本下拉（只有类型选择）。
5. **安装进度轮询间隔 520ms**、读取失败重试 6 次/任务丢失 12 次后进入错误态；未做长时间断网/恢复的实机 soak 测试。任务暂停只在快照 `paused` 时显示，不提供向导内恢复按钮（引导到「版本下载」页继续或重试重新提交）。
6. **可访问性**：按钮/选择器/状态均有语义角色与 `aria-current=step`，但未做 Narrator/键盘-only 自动化验收；CSS 余量仅 **97 B**，后续新增样式必须同步精简。
7. `FormalPhaseApproval=NOT_GRANTED`：本文件是执行者自测记录，独立门禁复核见 §5（由另一工作树执行后再补）。

## 5. 独立复核（另起干净工作树，非执行者目录）

- 工作树：`D:\Projects\_worktrees\pg-w1-r1-qa-20261225` @ `qa/w1-r1-verify-20261225`（从 `e40f130` 切出；验证后已 `git worktree remove` 并删除临时分支）。
- `node scripts/gates.cjs` → **exit 0**：`csharp PASS 2079 通过 / 0 失败 / 0 跳过`；`inventory PASS 750 通过 / 0 失败`；`css-tokens 71`；`closure PASS`；`v15 6/6 PASS`；并输出「基线来自 `daebac9`，此后只改过文档，数字仍然成立」。原始日志：`gates-qa-independent.txt`。
- 说明：独立复核覆盖全部自动化门禁；真实 Edge 冒烟截图与发布 EXE 的 `verify-ui-pages-live` 结果由执行者采集，未在独立机器重采。
