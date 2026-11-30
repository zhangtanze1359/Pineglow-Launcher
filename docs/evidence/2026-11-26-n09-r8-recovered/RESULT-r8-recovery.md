# r8 恢复与验证结果（2026-11-27 00:3x）

结论：**r8 已恢复成一份可复现的补丁，并在干净基线上独立验证全绿。** 我用两组独立证据互相印证：22:12 构建产物（字节取回的 UI + 反编译的 C#）与总监提供的 r8 原文（两份测试源），补丁从 `49b371b` 干净应用后重跑四道门与专项，计数精确回到 r8 记录。

## 1. 交付物

| 文件 | 说明 |
|---|---|
| `n09-start-download-r8-recovered.patch` | 97,672 字节，SHA-256 `AAA06E20…A97CDE0`，21 个文件（r7 的 15 个 + r8 的 8 个，其中 2 个相交） |
| `gates-clean-baseline.txt` | 在干净基线树应用本补丁后的四道门输出 |
| `gates-recovered.txt` | 重建树上的四道门输出（与上一份一致） |
| `launcher.js` 等 6 个 UI 文件 | 从 22:12 构建产物 DLL 内嵌资源按字节取出的 r8 原文 |
| `Pineglow.Launcher.r8-build.dll`、`.Tests.r8-build.dll` | 22:12 的编译产物原件，作为重建参照 |
| `README.md` | 恢复现场与事故说明 |

## 2. 校验链（每步都有原始输出）

1. **补丁可从基线干净应用**：在 `pineglow-n09-r8-base`（`49b371b` detached，工作区干净）上 `git apply --check` 退出 0、`git apply` 退出 0，产生 19 改 + 2 新增。
2. **UI 与 r8 产物逐字节一致**：应用后 `ui/js/{launcher,api,api-mock,downloads,settings,i18n}.js` 与从 DLL 取出的字节哈希 6/6 相同（`launcher.js` 3C338FCA…、`api.js` 9365A175…、`api-mock.js` 9FF00356… 等）。
3. **四道门在干净基线重跑全绿**：C# **1525**、前端 **519**、CSS 78 token、资源闭包，零失败零跳过，退出 0。
4. **专项**：`GameExitNoticeTests` 4/4 通过（含新增的 `RecordGameExit_ExitsAfter_ReturnsBatchWithoutLoss`）；前端 `game-exit-notice.test.cjs` 4/4 通过（含“两次退出都发生在轮询之前时一条提示都不丢”）。
5. **单文件候选**（1.0.8 版本号，仅验证构建与门槛，非最终发布物）：53,429,554 字节，`FileVersion 1.0.8.0`，SHA-256 `8EED0791…17FFA9`。

## 3. r8 相对 r7 的实际改动（8 个文件）

1. `RunningInstanceRegistry.cs`：`using System.Collections.Generic`；`RecentExitCapacity=32` 与 `_recentExits`；`RecordGameExit` 追加并截断；新增 `GetExitsAfter(eventId, max)` 返回批次；`ResetGameExitForTest` 清空缓冲。
2. `LocalApiService.Instances.Launch.cs`：`HandleGameStatusAsync(HttpListenerRequest, ...)` 支持 `?since=N`，返回 `{ lastGameExit, exits=[批次], lastEventId }`；`launchExitBase` / 响应 `exitEventBase` 未变。
3. `LocalApiService.Routing.cs`：game-status 路由改传 `ctx.Request, ctx.Response`。
4. `dev/PineglowLauncher.Tests/GameExitNoticeTests.cs`：新增第 4 条批次断言。
5. `ui/js/api.js`：`getGameStatus(since)` 拼 `?since=`，映射 `exits` 批次与 `lastEventId`。
6. `ui/js/api-mock.js`：`getGameStatus` 返回 `{ lastGameExit: null, exits: [], lastEventId: 0 }`。
7. `ui/js/launcher.js`：新增 `planGameExitNotices`、`exitNoticeQueue` + `pumpExitNotices` 逐条排队、`handleGameExitStatus` 批处理返回、`gameExitTick` 带 `since`；`SG.__test__` 暴露队列测试缝。
8. `ui/tests/game-exit-notice.test.cjs`：新增第七轮反例（两次退出都在轮询前，一条不丢）。

## 4. 已知边界与待办

- 总监 23:48 的 `docs/evidence/2026-11-26-n09-r8/n09-start-download-r8.patch`（SHA-256 `AB892FA5…97C029F`）**无效**：只含 r7 文件面，无批次回传，勿用于复验或发布。建议改名或加 `.invalid` 后缀，避免误用。
- `pineglow-n09-remediation` 与 `pineglow-n09-r4-package` 已被回退/覆盖，不要再作为 r8 依据。
- 本补丁尚未冻结为正式候选（无交接回执、无发布级候选哈希），需按流程交给独立复验后，再由我叠加 1.0.9 元数据重建。
- 独立复验须同时覆盖：三类时序反例（延后响应、初始化重叠、读取失败重试）+ 第七轮批次反例，各只提示一次。
