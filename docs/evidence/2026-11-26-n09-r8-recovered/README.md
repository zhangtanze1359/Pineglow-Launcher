# r8 误删后的恢复现场（2026-11-26 23:5x）

- 事故：23:30 在 `pineglow-n09-remediation` 误跑 `git checkout -- .`，该树未提交的 r8 改动（19 改 + 2 新增）被回滚。
- 恢复源：该树 `dev/PineglowLauncher/bin/Release/net10.0/` 的 22:10–22:12 构建产物（UI JS 与 `Pineglow.Launcher.dll`、`Pineglow.Launcher.Tests.dll`），构建早于回滚，内容为 r8。
- 本目录内容：
  - `launcher.js`、`api.js`、`api-mock.js`、`downloads.js`、`settings.js`、`i18n.js`：从 DLL 内嵌资源（`Pineglow.Launcher.Ui.js.*`）按字节取出，**r8 原始字节**。与 r7 树比对：downloads/settings/i18n 与 r7 相同；launcher/api/api-mock 为 r8 新版本。
  - `Pineglow.Launcher.r8-build.dll`、`Pineglow.Launcher.Tests.r8-build.dll`：22:12 的编译产物原件（重建比对参照）。
- 反编译参照（我的工作目录，不在产品树）：
  - `C:/Users/Administrator/OpenBot/Agents/agent-587f180a-2b76-4889-8b81-10a635d82ed3/.recover-r8/cs/` → r8 DLL 反编译
  - `.recover-r8/cs-r7/` → r7 DLL 反编译
  - 差异面：`RunningInstanceRegistry.cs`（+32：`_recentExits` 容量 32、`GetExitsAfter(eventId, max)`）、`LocalApiService` 的 `HandleGameStatusAsync`（加 `since` 查询参数，返回 `exits` 数组 + `lastEventId`，保留 `lastGameExit`）、路由把 `ctx.Request` 传入。
- r8 前端形态（已核）：`planGameExitNotices` 读 `status.exits` 批量判定；`exitNoticeQueue` + `pumpExitNotices` 逐条排队、每条停留 10s；`getGameStatus(since)` 带事件号轮询。
- **重要发现**：`docs/evidence/2026-11-26-n09-r8/n09-start-download-r8.patch`（60993B，SHA-256 `AB892FA5…97C029F`，23:48 生成）**只含 r7 的 15 个文件面**，不含 r8 的批次回传改动（`RunningInstanceRegistry.cs`、`LocalApiService.Instances.Launch.cs`、`LocalApiService.Routing.cs`、`api.js`、`launcher.js`），实测 grep `GetExitsAfter`/`exits =`/`pumpExitNotices`/`since` 均为 0 命中。它不是 r8 冻结补丁，不能拿去复验。
- 下一步：以本目录的 r8 UI 字节 + 反编译 C# 重建 `LocalApiService.Instances.Launch.cs`/`Routing.cs`/`RunningInstanceRegistry.cs` 三处，生成真正的 r8 补丁，再从干净基线重建并用四道门计数（C# 1525 / 前端 519）与专项 4/4 校验。
