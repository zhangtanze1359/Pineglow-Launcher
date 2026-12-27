# WinUI 3 · P1 准备清单（等 VS 构建任务就位）

> **2026-12-27 更新：P1 的窗口代码已落地并在 CI 编译通过，本机跑起来了（见下「六、P1 落地结果」）。**

> 分支 `feat/winui-p0-20261227`（工作树 `D:/Projects/_worktrees/pg-winui-p0-20261227`）。
> P0 已交付「服务层拆库 + 宿主无关性冒烟 PASS」；P1 是「把窗口职责搬进 WinUI」。
> 本文只列**搬什么、怎么验、卡在哪**，不假装已经跑起来。

## 一、已经就位的（不用再动）

| 项 | 位置 | 证据 |
|---|---|---|
| 宿主无关服务层 | `dev/Pineglow.Launcher.Core/` | `HostSmoke` PASS（进程内 0 Avalonia，`/api/state` 200） |
| 主题读法注入 | `SystemThemeService.HostPlatformThemeProvider` | Avalonia 宿主 `SystemThemeHostBridge` 注册；无宿主走注册表 |
| UI 线程派发 | `HostDispatcher.PostOverride` | Avalonia 注入 `Dispatcher.UIThread.Post`；无宿主退化线程池 |
| **单实例 / 重复实例激活 / 启动失败提示**（P1 需要） | `dev/PineglowLauncher/Pineglow.Launcher.Services/SingleInstance.cs` | 从 Avalonia 宿主搬进 Core，`HostStartupHardeningTests` 8/8 通过 |
| WinUI 空壳 | `dev/PineglowLauncher.WinUI/` | 只引 Core、非打包、自包含、窗口内自带 `/api/state` 探测 |

## 二、P1 要搬的窗口职责（对照 Avalonia 实现）

| # | 职责 | Avalonia 现实现 | WinUI 落点 |
|---|---|---|---|
| 1 | 单实例互斥 + 第二次启动激活已有窗口 | `SingleInstanceGuard` / `SingleInstanceStartup` / `Win32ExistingInstanceActivator`（**已在 Core**） | App 启动时 `TryAcquire`；失败走 `HandleSecondInstance` |
| 2 | 窗口尺寸记忆 | `WebShellWindow`：`config.windowWidth/windowHeight` 读写 | `AppWindow` 尺寸 + `POST /api/config`（沿用既有字段，不新增） |
| 3 | 系统主题事件桥 | `WebShellWindow` 周期调用 `window.__pgApplySystemTheme({...})` | WinUI: `UISettings.ColorValuesChanged` → 注入脚本；读法注册到 `HostPlatformThemeProvider` |
| 4 | WebView2 硬化 | `AreDevToolsEnabled=false`、`AreDefaultContextMenusEnabled=false`、`AreBrowserAcceleratorKeysEnabled=false`；`PINEGLOW_WEBVIEW_DEBUG` 控制远程调试 | `CoreWebView2.Settings` 同三项；调试端口仍按该环境变量 |
| 5 | 导航源 | 指向 `http://127.0.0.1:<port>/?v=<bundle>` | 同（端口取 `LocalApiService.StartWithFallback()` 返回值） |
| 6 | 关闭语义 | 关窗即 `LocalApiService.Stop()`；退出后自动备份在服务层 | `Window.Closed` 调 `Stop()` |

## 三、P1 验收判据（设计 §五 + handoff）

```powershell
node scripts/verify-ui-pages-live.cjs --app <WinUI 发布产物>       # 期望 7/7
node scripts/api-smoke.cjs --app <WinUI 发布产物>                  # 期望 33/33
node scripts/verify-ui-v2-interactions-live.cjs --app <…>          # 期望 ≥11/12（Tab 焦点仍可能未判定）
```

> 三个脚本都以「单文件 EXE + `PINEGLOW_API_PORT`」启动被测程序；WinUI 宿主只要照常起 LocalApiService 就能跑。
> 若 WinUI 产物不带单文件，需给脚本传目录包 EXE 或临时用 `--app` 指向发布出来的 exe。

## 四、解除环境阻塞（二选一）

### A. 本机装 VS Build Tools（推荐，装完即可 `dotnet build`）

勾选：`MSBuild`、`Windows 10/11 SDK`、`Windows 应用开发（UWP/WinUI）`。装完验证：

```powershell
Get-ChildItem 'C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\MSBuild\Microsoft\VisualStudio\v17.0\AppxPackage' -Filter 'Microsoft.Build.*.dll'
dotnet build dev/PineglowLauncher.WinUI/PineglowLauncher.WinUI.csproj -c Release
```

若安装位置非默认（或只用某个 SDK 目录里的任务），在工程里指路（`PineglowLauncher.WinUI.csproj`）：

```xml
<AppxMSBuildToolsPath Condition="Exists('D:\Tools\VS\MSBuild\Microsoft\VisualStudio\v17.0\AppxPackage\')">D:\Tools\VS\MSBuild\Microsoft\VisualStudio\v17.0\AppxPackage\</AppxMSBuildToolsPath>
<AppxGeneratePriEnabled>true</AppxGeneratePriEnabled>
```

> 本工程目前写着 `AppxGeneratePriEnabled=false`（绕开 PRI 生成）；**有真工具链后应改回 true**，
> 让资源 PRI 正常生成，避免 XAML 资源在运行时找不到。

### B. 把 WinUI 构建放到 CI（不改本机）

`windows-latest` 自带 VS Build Tools 与 Windows App SDK 组件。需要一次**明确的推送授权**（当前规则禁止推送），
工作流已落库：`.github/workflows/winui-p1-build.yml`（`workflow_dispatch` + 本分支 push 触发、只构建不发布、不设 tag；
push 带 paths 过滤，只有 WinUI/Core/Services/Models/宿主代码变化才会重建）。
它先检查 runner 上真有 `Microsoft.Build.AppxPackage.dll`（没有就 fail fast），再
`dotnet build … -p:AppxGeneratePriEnabled=true`。推送后到 Actions 手动 Run 一次即可。

**已实测通过（2026-12-27）**：run `52089249893`（push 触发，1m48s），
`Locate (or install) VS Appx build tasks` → `Build PineglowLauncher.WinUI` 全绿，
artifact `winui-p1-build`（64,826,041 B，未过期）。

关键坑（已修）：`dotnet build` 用的是 .NET SDK 的 MSBuild，它按
`$(MSBuildExtensionsPath)\Microsoft\VisualStudio\v18.0\AppxPackage` 找 Pri/Appx 任务（那里没有），
所以必须把 **VS 自带的** `AppxPackage` 目录通过 `-p:AppxMSBuildToolsPath=` 指过去，否则 MrtCore 的
PriGen 直接 `MSB4062`。工作流用 `vswhere`-free 的目录扫描（同时扫 `Program Files` 与 `Program Files (x86)`），
找不到时再用 VS 安装器补 `ComponentGroup.UWP.BuildTools` + `Windows11SDK.22621`。

本机侧补组件已试过并失败：catalog 里确认合法 id（`Microsoft.VisualStudio.ComponentGroup.UWP.BuildTools`、
`Microsoft.VisualStudio.Component.Windows11SDK.22621`），`setup.exe modify` 一律 **exit 87**，
且没有 `dd_setup_*` 日志可查 → 判定本机 installer 状态问题，停止折腾系统安装。

## 五、风险与边界

1. **XAML 岛与 WebView2 混排**：P1 只用原生标题栏区域，其余全给 WebView2（设计 §四 的对策）；
2. **非打包 + 单文件**：`WindowsPackageType=None` + `WindowsAppSDKSelfContained` 已配，但**未在本机跑过**；
3. **`PINEGLOW_WEBVIEW_DEBUG` 端口**：WinUI 的 WebView2 调试端口用法与 Avalonia 相同，但需实测；
4. 本机没有 VS，因此以上**全部未编译验证**——只是把「编译通过后立刻能接的接口」摆好。

## 六、P1 落地结果（2026-12-27）

| 项 | 结果 |
|---|---|
| 代码 | `App.xaml.cs` 单实例 + 解包 + 服务启动；`MainWindow` WebView2 承载 + 硬化 + 尺寸记忆 + 回退 |
| CI 编译 | run `52106071914` / `52107539868` 均 success |
| 本机运行 | 下载 CI artifact 直接跑：窗口标题「松光启动器」、`/api/health` 200、`/` 200、子进程 `msedgewebview2.exe` |
| 截图 | `docs/evidence/winui-p1-20261227/winui-p1-window.png`（整块 v2 界面渲染成功） |

踩到并修掉的两个坑：
1. `CoreWebView2Environment.CreateAsync` 在 WinAppSDK 侧的重载不同 → 改用
   `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` / `WEBVIEW2_USER_DATA_FOLDER` 运行时环境变量；
2. 目录式构建没有 exe 旁 `UI/` → 内嵌资源默认不解包，页面 404；已在 `App.OnLaunched` 里
   「无外置 UI 时把 `PINEGLOW_UI_BUNDLE_ROOT` 指到配置目录」。

仍待：自动化脚本适配目录式产物、尺寸写入实测、主题桥注册、P2 原生 chrome。

### 进展（2026-12-27 晚）

- `scripts/api-smoke.cjs` 新增 `--app-dir <目录>`（逐文件复制，规避中文路径 `cpSync` 陷阱），
  对 WinUI 目录产物跑出 **33/33 PASS**；
- **CDP 已打通**：WinUI 忽略 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`，必须
  `CoreWebView2Environment.CreateWithOptionsAsync(null, userDataFolder, options)`，
  选项里给 `AdditionalBrowserArguments = "--remote-debugging-port=<port> --remote-allow-origins=*"`，
  再把环境交给 `EnsureCoreWebView2Async(env)`；
- 三个脚本都支持 `--app-dir` 后，对 WinUI 产物实测：
  `verify-ui-pages-live` **7/7 PASS**、`api-smoke` **33/33 PASS**、
  `verify-ui-v2-interactions-live` **11/12（Tab 焦点 inconclusive）** —— P1 验收条件达成；
- 用 CUA 真实点击的尝试因授权弹窗超时（操作者不在机器前）中止，按规则未重试；现已不再需要。

### P2 进展（2026-12-28 00:00 前）

- 窗口：`MicaBackdrop` + `ExtendsContentIntoTitleBar` + `SetTitleBar(AppTitleBar)`；
  `MicaBackdrop` 在 WinUI 侧位于 `Microsoft.UI.Xaml.Media`（不是 `Microsoft.UI.Composition.SystemBackdrops`）。
- UI 唯一改动：`?host=winui` 时 `data-host="winui"` → 隐藏自绘窗口按钮、右侧让出 138px。
- 截图 `winui-p2-native-chrome.png`：双层标题栏消除，右上角系统按钮，面包屑/主题胶囊仍可点。
- 回归：pages **7/7**、interactions **12/12**、api-smoke **33/33**（均对 P2 产物）。
- CSS 预算：新增规则超 34B → 对 `v2-shell.css` 做机械压缩（不含引号行 `: ` → `:`），
  总量 **76,404 / 76,800**；四门 + v15 全绿。

### 尺寸记忆与主题回退（2026-12-28）

- 新增测试钩子 `PINEGLOW_WINUI_TEST_RESIZE=1120x700`（生产不设，行为不变）；
- `scripts/verify-winui-window-size-live.cjs` **7/7 PASS**：
  钩子改尺寸 → 正常关闭（不带 `/F` 的 taskkill 走 `Closed`）写回 `config.json` 的
  `WindowWidth/WindowHeight` → 重启后 `/api/state` 读回 1120×700；
- 同一脚本顺带验主题：`systemTheme` 有值且来源可解释（`windows-registry` 回退）。
  注意：配置文件是 **PascalCase**（`WindowWidth`），脚本曾按 camelCase 读导致假红，已修。

### P4 单文件（2026-12-28，**结论：框架级不兼容**）

CI 里单文件发布能成功，`PineglowLauncher.WinUI.exe` **192,548,178 B**（关压缩，含 84MB
`libSkiaSharp.pdb`）。用到的参数（`winui-p1-build.yml` 的 `Publish single-file (P4)` 步骤）：

```
-p:PublishSingleFile=true
-p:IncludeNativeLibrariesForSelfExtract=true
-p:EnableCompressionInSingleFile=false
-p:WindowsAppSDKSelfContained=true
-p:EnableMsixTooling=true                              # 否则 SingleFile.targets 报错要内嵌 resources.pri
-p:WindowsAppSDKUndockedRegFreeWinRTInitialize=true
-p:DebugType=None -p:DebugSymbols=false
```

**但产物在本机起不来**：`COMException 0x80040111 ClassFactory 无法供应请求的类`（`/api/health`
还没就绪就崩）。根因是 WindowsAppSDK 自包含 + WinRT 无注册激活要求原生 DLL 与 exe 同目录，
而 `IncludeNativeLibrariesForSelfExtract` 把原生库解到临时目录 → 激活失败。
这是框架限制，不是参数没写对（同一份代码的**目录式产物**能正常跑，7/7 + 12/12 + 33/33 全绿）。

两条可选交付形态，需拍板：

| 方案 | 内容 | 代价 |
|---|---|---|
| A | WinUI 保留，交付改**目录包 / zip**（安装器或解压即用） | 不是单文件；需要发布流程产出 zip 与安装器，`gates.cjs` 三平台断言要按目录包改写 |
| B | 继续用 **Avalonia 单文件**（当前 54MB 已在发）发货，WinUI 延后 | WinUI 只能作为开发态/预览，不上正式发布渠道 |

未做的收尾：去 PDB（SkiaSharp 84MB）、开压缩、Mica 真屏截图、`UISettings` 主动注册。

### P4-A 目录包实测（2026-12-28，A 方案已验证可用）

CI 新增 `Publish directory package (P4-A)`（`PublishSingleFile=false` + `WindowsAppSDKSelfContained=true`
+ 去 `*.pdb` + `Compress-Archive`），与本轮单文件并行产出：

- zip `pineglow-winui-dir.zip` **80,326,563 B（76.6 MB）**；解压 **495 文件 / 199,192,207 B**，PDB **0**；
- 主程序 `PineglowLauncher.WinUI.exe` **295,936 B**；
- 把解压目录加 `portable.flag` 后跑四套真机脚本，全 PASS：
  `pages` **7/7**、`api-smoke` **33/33**、`interactions` **12/12**、`size` **7/7**。

即 A 方案（目录包 / 解压即用）**没有任何未验证环节**；剩下的是发布流程接这张 zip
（是否需要安装器）与 `gates.cjs` 三平台断言按目录包改写。
