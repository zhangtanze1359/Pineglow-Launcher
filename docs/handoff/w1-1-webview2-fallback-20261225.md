# W1-1（R2）WebView2 预检 + 原生降级说明页 · 交付记录

> 日期：2026-12-25（Asia/Hong_Kong） · 依据：[启动器研究报告](../../research/mc-launcher-study/README.md) §6.2 R2
> 分支：`feat/w1-r2-webview2-fallback-20261225`（基于 `docs/mc-launcher-roadmap-20261225 @ 93255b9`，即 Astryx 交付头 `068dcc1` + 研究报告/执行计划文档）
> 状态：**实现 + 自测完成 + 独立 QA 工作树复跑通过（见 §4.2）**；合入与发版仍需用户明确授权（`FormalPhaseApproval=NOT_GRANTED`）

## 1. 问题与目标

| 项 | 改造前 | 改造后 |
|---|---|---|
| Runtime 缺失 | 没有启动前探测；直接创建 `WebShellWindow` → WebView2 初始化失败被外层的 `StartupFailureReporter` 捕获 → 写 `startup-error.log` + Win32 `MessageBoxW`（只有一句话，无下载入口/日志目录/重试） | `App` 启动早期先跑 `WebView2RuntimeProbe`；`Missing` 时**不创建** `WebShellWindow`，直接显示纯 Avalonia 原生说明页（`PG-WV2-001`）：错误码、所需组件、修复命令、打开官方下载页、复制修复命令、打开日志目录、重试启动、退出 |
| Runtime 在但初始化失败 | 同上：MessageBox 后窗口不可用 | `WebShellWindow` 新增 `InitializationFailed` 事件；`App` 分流到同一原生说明页（`PG-WV2-002`），显示脱敏后的异常摘要；可重试（重新预检 → 新建 WebShell 窗口） |
| 自动安装 | — | **不自动下载、不自动安装、不上报**；只给官方页面与可复制命令，由用户自行执行 |
| 诊断 | 仅桌面日志 | 新增只读诊断参数 `--print-webview2-status`（不启动 GUI、不占单实例锁），输出 `webview2=present|missing|unknown`，退出码 `0/2/3`，与启动使用同一套探测逻辑 |

## 2. 改动文件

| 文件 | 说明 |
|---|---|
| `dev/PineglowLauncher/Pineglow.Launcher/WebView2Preflight.cs` | 新增：`WebView2RuntimeProbe`（Evergreen 注册表 `pv` 探测 + 固定版环境变量 `WEBVIEW2_BROWSER_EXECUTABLE_FOLDER` + 可注入读取器；`0.0.0.0`/空视为缺失；全部读取抛异常才降级为 `Unknown`；只读零网络） |
| `dev/PineglowLauncher/Pineglow.Launcher/WebView2FallbackPolicy.cs` | 新增：降级模型与策略（`PG-WV2-001`/`PG-WV2-002`、固定动作常量、`IsWebView2Failure`、`RedactException` 脱敏、日志目录解析） |
| `dev/PineglowLauncher/Pineglow.Launcher.Views/Shell/WebView2FallbackWindow.cs` | 新增：纯 Avalonia 原生降级说明页（不依赖 WebView2）；按钮动作：打开官方页面（仅 https）/ 复制修复命令 / 打开日志目录 / 重试启动 / 退出；页面底部明示「不会自动下载、安装或上报」 |
| `dev/PineglowLauncher/Pineglow.Launcher/App.cs` | 修改：启动预检 → 缺失走降级页；正常/未知走 `WebShellWindow`；订阅 `InitializationFailed`，WebView2 相关异常切到降级页，非 WebView2 异常保留原报告路径；`RetryRequested` → 重新预检并重建 WebShell |
| `dev/PineglowLauncher/Pineglow.Launcher.Views/Shell/WebShellWindow.axaml.cs` | 修改：新增 `public event Action<Exception>? InitializationFailed`；`OnWindowOpenedAsync` 的 catch 在有订阅者时交给宿主，否则保留 `StartupFailureReporter.Report` 兜底 |
| `dev/PineglowLauncher/Pineglow.Launcher/Program.cs` | 修改：新增 `--print-webview2-status` 诊断参数与 `WebView2StatusArg` 常量 |
| `dev/PineglowLauncher.Tests/WebView2PreflightTests.cs` | 新增：20 条单测（探测各分支、版本规整、模型错误码/脱敏、嵌套异常识别、外链白名单） |

**未改动**：`ui/`、`LocalApiService*`、`.github/workflows/*`、版本号、`scripts/test-inventory.txt`（C# 测试按磁盘自动发现）。

## 3. 行为矩阵

| 场景 | 触发方式 | 预期 |
|---|---|---|
| 正常（Runtime 存在） | 真实本机 | 预检 `present` → `WebShellWindow` 照常启动；`verify-ui-pages-live` 7/7 PASS |
| 无 Runtime | `PINEGLOW_WEBVIEW2_PROBE_OVERRIDE=missing` 模拟（**仅验收/排障钩子**） | 原生降级页 `PG-WV2-001`，不创建 WebShell；截图见 `fallback-window.png` |
| Runtime 被误删 / 注册表全不可读 | `ProbeDefault` 读取结果 `Unknown` 或部分失败 | `Unknown`：照常尝试启动；若实际初始化失败由 `PG-WV2-002` 兜底；部分读取失败则按 `Missing` 处理 |
| 初始化异常 | 有 WebView2/CoreWebView2 文本的异常，或此刻预检已为 `Missing` | 原生降级页 `PG-WV2-002`，异常摘要脱敏；可点「重试启动」 |
| 非 WebView2 异常（其它宿主错误） | 外层 catch 捕获但不含 WebView2 文本且预检非缺失 | 沿用 `StartupFailureReporter`（日志 + MessageBox），不误报为 WebView2 问题 |

## 4. 验证结果（本次执行者自测）

环境：`D:\Projects\_worktrees\pg-w1-r2-20261225`；`$env:PATH = "C:\Windows\System32;C:\Windows;$env:PATH"`。

| 验证 | 命令/对象 | 结果 | 原始证据 |
|---|---|---|---|
| 新增单测（定向） | `dotnet test ... --filter "FullyQualifiedName~WebView2PreflightTests"` | **20 通过 / 0 失败** | 见下方日志摘录 |
| 五道门 | `node scripts/gates.cjs` | **csharp 2079 通过 / 0 失败 / 0 跳过**（2079=2059+20）；inventory 744 通过 / 0 失败；css-tokens 71；closure PASS；v15 6/6 PASS；exit 0 | `gates-r2.txt` |
| Release 单文件 EXE | `dotnet publish ... -p:PublishSingleFile=true ...` | 生成 `publish/Pineglow.Launcher.exe`（53,908,786 B），嵌入 46 项 UI 资源 | `publish/` |
| 真实 WebView2 七视图 | `node scripts/verify-ui-pages-live.cjs --app publish/Pineglow.Launcher.exe` | **PASS，views 7/7**，exceptions=0 / consoleErrors=0 / uiAssetFailures=0 / productLocalFailures=0 | `live-ui/report.json` |
| CLI 预检（真实本机） | `Pineglow.Launcher.exe --print-webview2-status` | stdout `webview2=present`，退出码 **0** | `cli-real.txt` |
| CLI 预检（模拟缺失） | 同上 + `PINEGLOW_WEBVIEW2_PROBE_OVERRIDE=missing` | stdout `webview2=missing`，退出码 **2** | `cli-missing.txt` |
| CLI 预检（模拟存在） | 同上 + `PINEGLOW_WEBVIEW2_PROBE_OVERRIDE=present:131.0.0.0` | stdout `webview2=present`，退出码 **0** | `cli-present.txt` |
| 原生降级页实机渲染 | 发布 EXE 在隔离 portable 工作目录启动 + 上述 missing 模拟；Win32 `PrintWindow(PW_RENDERFULLCONTENT)` 抓真实窗口 | 窗口标题「松光启动器 · 缺少 Microsoft Edge WebView2 Runtime」；截图可见 `PG-WV2-001`、组件名、`winget install --id Microsoft.EdgeWebView2Runtime -E`、诊断详情、五个动作按钮与「不会自动下载/安装/上报」声明 | `fallback-window.png` |

> 注：本机桌面缩放 150%，首次抓图用未做 DPI 感知的 `GetWindowRect + CopyFromScreen` 只截到 795×717 的逻辑坐标与其它窗口内容；已改用 `SetProcessDpiAwarenessContext(PER_MONITOR_AWARE_V2)` + `PrintWindow` 重新抓取真实的 1192×1076 物理像素窗口图，旧的两张误截图已删除。

### 4.2 独立复核（另起干净工作树，非执行者目录）

- 工作树：`D:\Projects\_worktrees\pg-w1-r2-qa-20261225` @ `qa/w1-r2-verify-20261225`（从 `53f71a8` 切出；验证后已 `git worktree remove` 并删除临时分支）。
- 命令：`node scripts/gates.cjs` → **exit 0**；`csharp PASS 2079 通过 / 0 失败 / 0 跳过`；`inventory 744 通过 / 0 失败`；`css-tokens 71 token`；`closure PASS`；`v15 6/6 PASS`；并输出「基线来自 `339741e`，此后只改过文档，数字仍然成立」。
- 原始日志：`pg-w1-r2-20261225-evidence/gates-qa-independent.txt`。
- 说明：独立复核覆盖全部自动化门禁；真实 Edge/WebView2 画面证据（`live-ui/report.json`、`fallback-window.png`）由执行者在同一源码的发布 EXE 上采集，未在独立机器重采。

### 4.1 单测覆盖清单（20 条）

- 固定版环境变量命中 → `Present`（fixed-version）且不读注册表
- 固定版环境变量指向目录缺 `msedgewebview2.exe` → `Missing`（Detail 指明原因）
- HKLM 64 位 `WOW6432Node` 有版本 → `Present` + 版本 + 来源
- 仅 HKCU 有版本（带引号/空格） → `Present`，版本规整为 `130.0.1.2`
- 全部为 `0.0.0.0`/空 → `Missing`
- 所有读取都抛异常 → `Unknown`（不谎报缺失）
- 部分读取抛异常、其余为空 → `Missing`
- `NormalizeVersion` 8 组：数字点分接受、`0.0.0.0`/空/null/`garbage`/`abc.def`/`131` 拒绝
- `ProbeDefault()` 在真实机器不抛异常且返回已定义状态
- 缺失模型：`PG-WV2-001`、组件名、固定命令、https 下载地址、可重试、日志目录
- 初始化失败模型：`PG-WV2-002`、版本提示、异常摘要脱敏（邮箱→`<email>`、token→`<redacted>`、用户目录→`<user>`）
- `IsWebView2Failure` 识别嵌套内部异常；不误判普通 `IOException`
- `OpenExternalUrl` 只接受 https（拒绝 `file://`、`http://`、非 URL、空串）

## 5. 未验证 / 已知边界（必须保留）

1. **无真实「未安装 Runtime」的干净机实测**：本机已安装 WebView2，`PG-WV2-001` 的实机画面由 `PINEGLOW_WEBVIEW2_PROBE_OVERRIDE=missing` 模拟；建议在无 Runtime 的隔离 VM/干净 win-x64 上再验一次（报告 R2 的验收矩阵原文要求）。`--print-webview2-status` 的 `missing` 分支同理来自模拟。
2. **`PG-WV2-002` 运行时分支未实机复现**：需破坏/禁用已安装 Runtime 或制造真实 COM 初始化失败（有风险）；当前由策略/脱敏/识别单测 + 代码路径覆盖，实机画面只验证了 `PG-WV2-001`。
3. **原生页面按钮交互未做自动化点击实测**：「复制修复命令」「打开日志目录」「打开官方下载页」只做了模型/链接白名单单测；未在实机逐个点击并校验剪贴板/资源管理器/浏览器结果（避免在验收机打开外部程序与剪贴板副作用）。
4. **注册表探测覆盖**：按官方文档读取 5 个位置（HKLM/HKCU × 64/32 视图）；未在 32 位 OS、多用户切换、被安全策略部分拒绝的真实机器上逐一实测。读取失败保守降级为 `Unknown`/由实际启动兜底。
5. **可访问性**：原生窗口未跑屏幕阅读器/Narrator 验收；键盘 Tab 顺序未做自动化断言。
6. **FormalPhaseApproval=NOT_GRANTED**：本文件是执行者自测记录，不等于独立验收或合入批准。

## 6. 后续（同一长线）

- 独立复核：另起干净工作树基于本分支最终提交重跑 `node scripts/gates.cjs` 与 `verify-ui-pages-live.cjs`，核对 2079/744/71/6-6 与 7/7。
- 继续 Wave 1：W1-2 R1 零状态黄金路径 → W1-3 R4 错误码/错误卡/脱敏诊断包 → W1-4 R10 更新清单独立验签与回滚故障注入。
- 进展与详情以 [执行计划](../../planning/mc-launcher-study-execution-20261225.md) §7 看板及 timeline 树 `tree-463afb6c65dba8df` 为准。
