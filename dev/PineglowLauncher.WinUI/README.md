# PineglowLauncher.WinUI · P0（WinUI 3 宿主空壳）

> **状态：骨架已写、本机构建被环境挡住。** 2026-12-27。

## 已经做对的部分

| 项 | 内容 |
|---|---|
| 引用关系 | 只引用 `../Pineglow.Launcher.Core`（宿主无关的服务层），**不再拖 Avalonia** |
| 打包模式 | 非打包（`WindowsPackageType=None`）+ `WindowsAppSDKSelfContained` + `win-x64`（设计 §四） |
| 窗口 | `MainWindow.xaml`：显示 API 端口、`/api/state` 无令牌 401 / 带令牌 200 与版本号 |
| 服务启动 | `App.OnLaunched` 调 `LocalApiService.StartWithFallback()`，与 Avalonia 宿主同一入口 |
| 版本 | `Microsoft.WindowsAppSDK 1.7.*`（本机还原到 1.7.260224002） |

## 为什么本机构建失败（两条真实错误）

```
MrtCore.PriGen.targets(914,5): error MSB4062:
  未能从程序集 ...\sdk\10.0.301\Microsoft\VisualStudio\v18.0\AppxPackage\Microsoft.Build.Packaging.Pri.Tasks.dll
  加载任务 ExpandPriContent —— 文件不存在
```

关掉自家 PRI 生成（`AppxGeneratePriEnabled=false`）后换一条同样性质的：

```
MrtCore.PriGen.targets(1446,5): error MSB4062:
  未能从程序集 ...\v18.0\AppxPackage\Microsoft.Build.AppxPackage.dll
  加载任务 RemovePayloadDuplicates —— 文件不存在
```

根因：**这台机器只有 dotnet SDK，没有 Visual Studio 的 AppxPackage/UWP MSBuild 任务**。
`C:\Program Files\dotnet\sdk` 下没有任何 `Microsoft.Build.AppxPackage.dll`、
也没有 `Microsoft.Build.Packaging.Pri.Tasks.dll`；`C:\Program Files\Microsoft Visual Studio` 不存在。

## 解除阻塞的两条路径（任选其一，都不改业务代码）

1. **装 Visual Studio 2022/2026 Build Tools + “Windows 应用开发/UWP”组件**：
   装完上面两个 dll 就出现在 `sdk\…\Microsoft\VisualStudio\v1x.0\AppxPackage`，
   `dotnet build` 即可通过（本工程不需要打开 VS，只用它带的 MSBuild 任务）。
2. **把 WinUI 构建挪到有 VS 的 CI runner**（GitHub `windows-latest` 自带 VS Build Tools +
   Windows App SDK 组件），本地只保留骨架与文档。

### 如果 VS 装在非默认位置

在 `PineglowLauncher.WinUI.csproj` 指路（并把 `AppxGeneratePriEnabled` 改回 `true`，
让资源 PRI 正常生成，否则 XAML 资源在运行时会找不到）：

```xml
<AppxMSBuildToolsPath Condition="Exists('D:\Tools\VS\MSBuild\Microsoft\VisualStudio\v17.0\AppxPackage\')">D:\Tools\VS\MSBuild\Microsoft\VisualStudio\v17.0\AppxPackage\</AppxMSBuildToolsPath>
<AppxGeneratePriEnabled>true</AppxGeneratePriEnabled>
```

P1 要搬哪些窗口职责、验收判据（七视图 7/7、api-smoke 33/33）见 `docs/handoff/winui-p1-prep-20261227.md`。

## 本机可跑的替代证据（已 PASS）

真正要证明的「服务层能脱离 Avalonia」已由 `dev/Pineglow.Launcher.Core/` +
`dev/Pineglow.Launcher.Core.HostSmoke/` 完成：

```
[OK  ] no-avalonia :: Avalonia 未加载
[OK  ] api-start   :: port=48123
[OK  ] health      :: HTTP 200
[OK  ] state-401   :: HTTP 401
[OK  ] ui-served   :: html=9010B（内嵌 UI 解包后可用）
[OK  ] state-200   :: HTTP 200 version=1.6.6
HOST-SMOKE RESULT=PASS
```

WinUI 阶段（P1）剩下的只是「窗口层 + WebView2 承载」，前提已备好。
