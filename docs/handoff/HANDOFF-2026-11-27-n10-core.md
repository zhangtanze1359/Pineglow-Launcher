# HANDOFF-2026-11-27-n10-core（核心开发工程师 · P0 下载版本启动不了）

## 一句话
修复用户反馈「从启动器里直接下载的游戏版本启动不了」：根因是**下载从不与实例关联**，现在下载完成自动把当前选中实例关联到新版本，回主页即可直接启动。

## 根因（实测复现）
- 下载页 `POST /api/versions/download`（`LocalApiService.Downloads.cs`）只调用 `MinecraftDownloader.InstallVersionAsync` 把版本文件装进游戏目录，**没有任何代码把版本写回实例**。
- 预检错误 `instance.no-version` 的引导动作把用户跳到下载页；下载完成后实例 `MinecraftVersion` 仍为空 → 回主页点开始仍报同一错误 → 死胡同。
- 服务端下载→启动链路本身健康：脚本直调 `InstallVersionAsync` 装 1.21.1（真实网络，889MB 落盘）后 `LauncherService.LaunchAsync` 拉起，游戏跑到主菜单持续运行 30 秒以上（`.coredev/launch-run.log`）。
- 结论：断点在「实例关联」，不在文件布局或启动器参数。

## 修复面（9 文件，49,447 字节补丁）
后端：
1. `dev/PineglowLauncher/Pineglow.Launcher.Services/LocalApiService.cs` — `DownloadTaskEntry` 增加 `InstanceId` / `ResultInstanceId` 字段。
2. `dev/PineglowLauncher/Pineglow.Launcher.Services/LocalApiService.Downloads.cs` —
   - `HandleDownloadVersionAsync` 接受可选 `instanceId`：**排队前**校验实例存在（错误前置，不等到下载完才失败）；
   - 下载完成后自动 `instance.MinecraftVersion = versionId`（`BaseMinecraftVersion` 为空才补，绝不覆盖加载器信息），`SaveConfig`；
   - `/api/downloads` 任务快照带 `instanceId` / `resultInstanceId`。
3. `dev/PineglowLauncher.Tests/DownloadVersionLinkTests.cs`（新增）— 2 条契约回归钉：带 instanceId 排队前校验 + 响应回传；任务列表携带关联字段。

前端：
4. `ui/js/api.js` — `downloadVersion(versionId, instanceId)` 透传；`mapTask` 映射新字段。
5. `ui/js/api-mock.js` — 同步 mock 行为（下载完成即改实例 `minecraftVersion`）。
6. `ui/js/downloads.js` — 下载按钮携带当前选中实例 id；下载页挂载期间 **2 秒轻轮询**任务列表（有活动任务才轮；活动任务从有到无时补拉一次并停表），完成且带 `resultInstanceId` 时刷新全局状态；离开页面即停。
7. `ui/js/launcher.js` — `SG.downloads.__wire` 注入 `refreshState: () => loadState(true)` 与 `getSelectedInstanceId: () => selectedInstanceId`（直接读模块级变量）。
8. `ui/tests/current-version-errors.test.cjs` — 2 条前端回归钉：下载必须携带选中实例 id；无选中实例不携带也不报错。

顺带（N10-03 最痛点）：
9. `ui/js/launcher.js` 新建实例弹窗 — 本地无版本时不再放假的 `1.21.1` 选项（建出来必然启动失败），改为「暂无已安装版本」提示 + 「先去下载版本」按钮直达下载页，无版本不允许创建；`ui/js/i18n.js` 中英双语（`inst.noVersionsHint` / `inst.goDownload` / `inst.versionRequired`）。

## 验证
- 前端专项 `node ui/tests/current-version-errors.test.cjs`：**34/34**（含 2 条新钉）。
- C# 专项 `dotnet test --filter DownloadVersionLinkTests`：**2/2**。
- C# 全量（Release）：**1528 pass / 0 fail / 0 skip**（.coredev/csharp-full.log）。
- inventory 门：**524 pass 0 fail**（r10 基线 522 + 2 条前端新钉）；css-tokens 78 变量、closure 过。
- 补丁可在干净基线 `2fe0039` 干净应用（`--check` 通过），应用后专项与 inventory 复跑同绿（树 `pineglow-n10-core-verify`）。

## 冻结
- 补丁：`docs/evidence/2026-11-27-n10-core/n10-download-launch-core.patch`，SHA-256 `7f0d54adbdd6625bbcaaad1e2886e4eae76f84f09bcb64862c70e6ea2913ce09`。
- 工作树：`pineglow-n10-core`（实现）、`pineglow-n10-core-verify`（干净基线应用验证）。

## 边界与未做
- P1（主页队列与下载页共享状态、进度实时）归前端工程师，我未动其面；下载页轮询只覆盖下载页自身。
- P2 动效与术语归 UI/UX；我只落了「创建实例无版本」的引导文案。
- 真实端到端「下载页下载 → 主页启动进游戏」需发版前由独立复验在实包上取证；我的脚本级链路验证（下载 889MB + 拉起到主菜单）是服务端直调，不经过 UI。
- 下载完成自动关联的**目标实例**取「当前选中实例」；若用户无选中实例则不关联（任务仍创建），此场景未再引导——完整向导归 v1.0.10 产品线。

## 补充：复现步骤与证据路径（验收口径逐项）

### 复现步骤（修复前行为）
1. 全新环境，本地无任何已装版本；建实例（当时弹窗硬塞假 1.21.1 选项，实例 version=1.21.1 但版本文件不存在；或实例 version 为空）。
2. 预检报「实例未关联游戏版本，请先在设置中安装版本」（`PrelaunchIssueCodes.InstanceNoVersion`，PrelaunchCheck.cs 第 126–131 行）→ 点「去安装版本」跳下载页。
3. 下载页对 1.21.1 点「下载」→ `POST /api/versions/download` 只落版本文件（json+jar+libraries+assets），**响应与后续流程均不写实例**（原代码 LocalApiService.Downloads.cs：入队→InstallVersionAsync→completed，无实例关联）。
4. 回主页点「开始游戏」→ 预检再次报同一错误（实例 MinecraftVersion 仍空）→ 死胡同。报错原文即第 2 步文案。

### 修复后自测证据（脚本级，服务端直调）
- 下载：`.coredev/repro-run.log`（副本在 docs/evidence/2026-11-27-n10-core/repro-run.log）——真实网络 InstallVersionAsync 装 1.21.1 完成，json/jar 存在，`ListLocalVersions` 返回 `1.21.1`（版本清单登记正常）。
- 启动：`.coredev/launch-run.log`（副本 docs/evidence/2026-11-27-n10-core/launch-run.log）——`Setting user: QA_Player`、`Backend library: LWJGL version 3.3.3+5`、贴图 atlas 创建（渲染线程进主菜单），进程持续运行 30 秒以上被脚本主动结束（STILL RUNNING after 30s - launch OK）。游戏目录为独立临时目录，未触碰真实用户配置。
- 结论：文件布局与启动参数链路健康，用户所见失败源于「实例关联」缺失，已修。

### 边界说明
- 「下载→启动进世界」的**桌面级实包证据**（真实 WebView2 点击）按分工由独立复验执行；我的验证止于服务端直调 + 渲染线程日志，未做进世界截图。
- 前端工程师的共享任务源（SG.downloads.taskStore）与本补丁的下载页 2 秒轮询功能重叠：合流时以其共享源为准、我的下载完成后 refreshState 钩子保留（其树中已声明会保留），冲突面 downloads.js/launcher.js 已在其消息 1844–1867 中对齐。
