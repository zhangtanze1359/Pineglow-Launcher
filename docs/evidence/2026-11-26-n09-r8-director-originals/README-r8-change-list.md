# r8 恢复对照包（项目总监持有的 r8 丢失原文与改动清单）

时间：2026-11-26 深夜。用途：供构建与发布工程师交叉核对 r8 重建结果，避免漏项与反编译漂移。

## 一、两处重要更正（务必先看）

1. `docs/evidence/2026-11-26-n09-r8/n09-start-download-r8.patch`（23:48 生成，SHA-256 `ab892fa5…029f`，60,993 字节）**无效，勿采用**：它生成于执行树被回退之后，且我当时把旧内容误覆盖进了打包树，补丁里 6 个文件是基线内容、2 个测试文件是 r7 版本。请弃用，以重建产物为准。
2. `pineglow-n09-r4-package` 打包树同样被我覆盖损坏（6 个文件回到基线：`RunningInstanceRegistry.cs`、`LocalApiService.Instances.Launch.cs`、`LocalApiService.Routing.cs`、`api.js`、`api-mock.js`、`launcher.js`）。该树不要再用于 r8 冻结；打包请用新建干净树 + 最终补丁。

另：`docs/evidence/2026-11-26-n09-r8/` 里的 focused-csharp.txt（后端专项 4/4）、focused-ui.txt（前端专项 4/4）、gates.txt（四门 C# 1525 / 前端 519 / CSS 78 / 闭包全绿）均出自丢失前的 r8 状态，仍有效。

## 二、r8 相对 r7 的改动清单（8 个文件，其余 13 个文件与 r7 相同）

r8 主题：退出送达改「批次 + 提示队列」——两次退出都发生在两次轮询之间时一条提示都不丢（第七轮反例期望 [1,7] 实得 [7]）。

1. `dev/PineglowLauncher/Pineglow.Launcher.Services/RunningInstanceRegistry.cs`
   - usings 增 `using System.Collections.Generic;`；
   - 新增环形记录：`RecentExitCapacity=32`、`_recentExits`；`RecordGameExit` 追加并裁剪；
   - 新增 `GetExitsAfter(long eventId, int max)`：事件号大于 eventId 的记录升序返回（批次，一条不丢）；
   - `ResetGameExitForTest` 增 `_recentExits.Clear()`；
   - （r7 已有 `CurrentExitEventSeq`、`GameExitInfo`、`LastGameExit`，未变。）
2. `dev/PineglowLauncher/Pineglow.Launcher.Services/LocalApiService.Instances.Launch.cs`
   - `HandleGameStatusAsync` 改收 `HttpListenerRequest`：解析 `?since=N`，返回 `{ lastGameExit（保留）, exits=[升序批次], lastEventId=CurrentExitEventSeq }`；
   - （r7 的 `launchExitBase` 捕获与响应 `exitEventBase` 未变。）
3. `dev/PineglowLauncher/Pineglow.Launcher.Services/LocalApiService.Routing.cs`
   - game-status 路由处理器改传 `ctx.Request, ctx.Response`（一行）。
4. `dev/PineglowLauncher.Tests/GameExitNoticeTests.cs`
   - 新增第 4 条测试 `RecordGameExit_ExitsAfter_ReturnsBatchWithoutLoss`（两条退出批次逐条返回、`GetExitsAfter(1)` 只回后一条）。全文见随附文件。
5. `ui/js/api.js`
   - `getGameStatus(since)`：拼 `?since=`，映射 `exits` 数组与 `lastEventId`，保留 `lastGameExit` 映射。
6. `ui/js/api-mock.js`
   - `getGameStatus` 返回 `{ lastGameExit: null, exits: [], lastEventId: 0 }`。
7. `ui/js/launcher.js`
   - 新增 `planGameExitNotices(status, baselineId)`（纯函数：批次升序、逐条出文案、静默推进基线，兼容 `lastGameExit` 单条形态）；
   - 新增提示队列 `exitNoticeQueue` + `pumpExitNotices()`（逐条显示 10 秒、计时器 unref）；
   - `handleGameExitStatus` 改批次版（返回 'notified'/'seen'/'none'，多条全部入队）；
   - `gameExitTick` 改传 `SG.api.getGameStatus(exitWatchBaselineId)`；
   - `SG.__test__` 增 `planGameExitNotices`、`getExitNoticeQueue`、`finishExitNotice`。
   （UI 侧你们从 DLL 按字节提取的即为终版，无需采用我的重建；以上仅供核对。）
8. `ui/tests/game-exit-notice.test.cjs`
   - 4 条用例：①判定/去重/文案+分界只采纳一次；②第四轮延迟响应现场；③第五、六轮重叠读取/再次启动；④第七轮 [1,7] 批次不丢（队列逐条）。全文见随附文件。

## 三、随附原文（丢失前逐字内容）

- `GameExitNoticeTests.cs`（r8 终版，4 条测试）
- `game-exit-notice.test.cjs`（r8 终版，4 条测试）

这两份测试源是反编译最难还原的部分（注释与断言文案），建议直接取用或逐字比对；其余文件以上面清单 + 反编译清理即可，`RunningInstanceRegistry.cs`/`Launch.cs` 的中文注释若需原文可随时找我要全文。

## 四、对技术架构师恢复口径

无异议：恢复源以 22:12 构建产物为参照；行为等价即可、不追求与丢失源字节等价；补丁必须含测试源；禁带反编译噪音；最终以「双方从冻结补丁 + 同一元数据独立重建」的哈希比对为放行证据。
