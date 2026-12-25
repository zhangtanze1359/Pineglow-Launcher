# 平台收敛与技术栈决策（Windows-only，2026-12-26）

> 决策输入：① 只交付 Windows（整合包玩家几乎全在 Windows）② 要「高级 UI」观感 ③ 要不错的性能 ④ 已有资产不能再推倒重来。
> 本文所有「现在多少」都是本机真机实测（集成分支 `test/integration-20261226`，Release 单文件发布）；「换成 X 会怎样」标注为估算并给出估算依据。

## 一、先看现在这台机器上的真实数字

| 指标 | 实测值 | 测量方式 |
|---|---|---|
| 单文件 EXE 体积 | **51.5 MB**（自包含 + 压缩） | `dotnet publish -c Release -r win-x64 --self-contained -p:PublishSingleFile=true -p:EnableCompressionInSingleFile=true` |
| 冷启动 → LocalApi 可响应 | **1594 ms** | 进程 spawn 起算，到 `GET /api/state` 首次返回 |
| 冷启动 → 首屏 HTML 可读 | **1602 ms** | 同上，到 `GET /v2.html` 返回 200 |
| 主进程常驻内存 | **≈175 MB** | `tasklist` RSS（Avalonia 宿主 + .NET 运行时） |
| WebView2 进程组 | **≈72 MB** | `tasklist` 汇总（一次性粗略值，未区分复用实例） |

结论：**启动 1.6s 属于「能用但不惊艳」**，内存 175MB 对启动器偏重，51.5MB 分发体积尚可。这三项里，启动与内存主要不是 Web 层造成的，是「Avalonia 宿主 + 自包含 .NET + WebView2 冷启动」叠加的结果。

## 二、Windows-only 先把什么减掉了

| 现在存在的跨系统包袱 | 收敛后 |
|---|---|
| CI 三平台矩阵（其中 macOS 根本不跑测试） | 只保留 `windows-latest`，门禁时间与噪音直接砍掉 2/3 |
| `PathSafetyGuard.PathsEqual` / `FileRecoveryService.IsPathInside` 恒用 `OrdinalIgnoreCase` 的 POSIX 缺口 | 不再是缺口，改为「Windows 语义即契约」，可从 `docs/open-items.md` 摘除 |
| 无 `trustedGameDirectory` 时的跨平台重解析点链检查分支 | 可简化为纯 Win32 重解析点检查 |
| Avalonia（跨平台 UI 框架）为「三平台可用」付出的抽象成本 | 可以直接用 Windows 专有能力：Mica/Acrylic、DWM 圆角、任务栏进度与跳转列表、真实系统主题事件 |

这一步本身就能换来：更少的分支、更小的认知负担，以及**为「高级 UI」解锁原生材质**的前提。

## 三、候选技术栈逐项对比

| 方案 | 高级 UI 上限 | 性能 | 迁移成本（相对现有资产） | 判断 |
|---|---|---|---|---|
| **A. 现状：Avalonia 12 宿主 + WebView2 + 纯 Web `ui/`** | 中：网页能做到的都能做，但窗口级材质（Mica/Acrylic）、原生标题栏融合做不了 | 启动 1.6s / 175MB | 0（已在跑） | 保留为「现状基线」 |
| **B. WinUI 3（Windows App SDK）+ WebView2 承载现有 `ui/`** | **高**：Mica/Acrylic 背景、原生标题栏、系统级动效曲线、Fluent 控件可直接混用 | 预计启动 **0.8–1.1s**（去掉 Avalonia 初始化与自定义 chrome），内存 **130–150MB**（宿主更薄） | **小–中**：只替换宿主层（窗口/chrome/主题桥/单实例/发布），`ui/` 7.8k 行 JS + 76KB CSS + 782 条前端契约**全部保留**；C# 服务层 `LocalApiService` 2243 条测试不动 | **推荐** |
| C. WinUI 3 纯原生 XAML 重写整套 UI | 高（Fluent 原生） | 最优（原生合成，启动 <600ms） | **极大**：v2 外壳全部重写，782 条前端契约与 30 条静态契约退役，等于把九波投入清零 | 不做 |
| D. Avalonia 纯原生控件（去 WebView） | 中偏上（Skia 渲染细腻，但无 Mica、原生 chrome 受限） | 启动 0.7s 量级、内存 90MB 量级 | 大（重写 UI），且拿不到 Windows 特有材质 | 不做 |
| E. Tauri（Rust 后端 + 同一套 Web UI） | 高（Web + 系统 webview + 原生窗口材质） | 启动 0.6–0.9s、内存 90–120MB、EXE 8–15MB | **大到不可接受**：服务层要用 Rust 重写，2243 条 C# 测试与 9 波业务逻辑全部作废 | 不做 |
| F. Electron | 高 | 差（启动 2s+、内存 300MB+、包 150MB+） | 中（Web UI 保留，后端要重做 Node 侧） | 不做 |
| G. Flutter Windows | 中（自绘一致性好，但非原生材质） | 好 | 极大（重写 UI + 后端桥） | 不做 |

## 四、推荐：**B —— WinUI 3 宿主 + 现有 Web UI，语言仍是 C# + TypeScript/JS**

一句话：**换宿主，不换业务**。

- **语言**：不变。宿主 C#（WinUI 3 / Windows App SDK），界面仍是 `ui/v2` 的 HTML/CSS/JS。这样 2243 条 C# 测试、782 条前端契约、30 条 UI 静态契约全部继续生效——这是「不推倒重来」的唯一解。
- **为什么不用纯原生 XAML**：我们的 UI 复杂度已经沉淀在 `v2-shell.js`（7.8k 行）+ 4 张 CSS（76KB，token 化、有对比度审计）。XAML 重写要同时重做「命令面板、任务抽屉、恢复点面板、来源诊断、可访问性四档偏好」这些已经真机验过的交互，风险远大于收益。
- **为什么 WinUI 3 就够「高级」**：
  1. `SystemBackdrop = MicaController`（Win11）/ `DesktopAcrylicBackdrop`（Win10 回退）；
  2. `AppWindow.TitleBar` 扩展内容区，标题栏与页面同色，去掉「网页套在窗口里」的廉价感；
  3. DWM 圆角 + 阴影由系统合成器给，比 CSS 阴影更真实；
  4. 原生 `DispatcherQueue` 驱动 WebView2 的尺寸/DPI，消除现在自定义 chrome 与 DPI 的接缝；
  5. 可直接嵌 Fluent 控件（比如原生文件选择、原生通知），混排不违和。
- **性能怎么拿到**：
  - 去掉 Avalonia 启动路径与自定义 Win32 chrome 代码 → 目标冷启动 **0.8–1.1s**；
  - 宿主变薄 → 内存目标 **130–150MB**；
  - WebView2 复用同一 `UserDataFolder`（我们已有 `WebViewUserData`），热启动只等页面；
  - 保持「单文件自包含」发布，体积预计 **48–52MB**（WinUI 3 依赖包略增，压缩后与现在接近）。

## 五、迁移步骤（每步都能单独验收，不一次性推倒）

| 阶段 | 动作 | 完成判据 |
|---|---|---|
| P0 | 新建 `dev/PineglowLauncher.WinUI/` 宿主工程（WinUI 3 + WebView2），复用 `Pineglow.Launcher.Services` 与 `Models` 项目引用 | 空壳窗口能起、`/api/state` 200 |
| P1 | 把 `WebShellWindow` 的职责搬过来：单实例、窗口尺寸记忆、系统主题事件桥（`__pgApplySystemTheme`）、WebView2 硬化（DevTools/上下文菜单/加速键关闭）、`PINEGLOW_WEBVIEW_DEBUG` | 真机 `verify-ui-pages-live` **7/7**、`api-smoke` **32/32** |
| P2 | 原生 chrome：`AppWindow.TitleBar` + Mica/Acrylic + DWM 圆角；`ui/v2` 只改「标题栏区域留白」这一处 | 截图对比：窗口边缘/背景为系统材质；`verify-ui-v2-interactions-live` 仍 11/12 |
| P3 | Windows 专有能力：任务栏进度（下载/安装）、跳转列表（最近实例）、原生通知代替部分 toast（可开关） | 新增真机脚本：任务栏进度随下载变化 |
| P4 | 发布链切换：单文件自包含、win-x64 only；`gates.cjs` 去掉三平台断言，CI 只留 windows | 四道门全绿 + `--baseline` 刷新；真机七套脚本全跑一遍 |
| P5 | 旧 Avalonia 宿主退役：`_archive/` 归档，`docs/architecture.md` 改写「宿主 = WinUI 3」 | 仓库内不再有 Avalonia 引用，测试数与清单双向一致 |

风险与对策：
- **WinUI 3 打包模式**（MSIX vs 非打包）：整合包玩家常把启动器放在任意目录/U 盘 → 选**非打包（unpackaged）+ 单文件**，保住 portable 行为；Mica 在非打包下仍可用（Win11）。
- **XAML 岛与 WebView2 混排的性能**：标题栏区域只用原生，其余全交给 WebView2，避免 XAML 与 Web 争抢合成层。
- **回归面**：P1/P4 两个节点各跑一次全套真机脚本（API / 七视图 / 交互 / 可访问性 / 重启持久化 / 面板 / 启动流水线），数字与现在对齐才算过。

## 六、结论

1. **语言不变（C# + JS/TS）**，改的是「宿主框架 + 窗口层材质」：Avalonia → WinUI 3。
2. 这是唯一能同时拿到「高级观感（Mica/原生标题栏/系统动效）」与「启动/内存改善」，且不牺牲九波已验资产的路。
3. Windows-only 的收敛要同步落地：CI 单平台、去掉 POSIX 缺口条目、允许 Win32 专有调用。
4. 如果最终目标是「原生质感极致 + 不在乎重写」，才考虑 C（纯 XAML）；在当前资产规模下，那是把已验证的东西重新冒险一遍。
