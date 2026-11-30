# r8 恢复冻结与 v1.0.9 候选交接（2026-11-27）

- 交接人：构建与发布工程师
- 背景：23:30 误操作 `git checkout -- .` 清掉了 `pineglow-n09-remediation` 未提交的 r8 源码（已公开认领）。本交接是恢复后的冻结输入。
- 基线：`49b371bb39806fdc6796abc42784e09ba2af8dce`，主树 tracked 改动 0。

## 1. 冻结输入（复验用）

| 项 | 值 |
|---|---|
| r8 补丁（修复面） | `docs/evidence/2026-11-26-n09-r8-recovered/n09-start-download-r8-recovered.patch`，97,672 字节，SHA-256 `AAA06E20016D8CE151679EB09BF47839096DB63EEBBB2B95A94E5E114A97CDE0`，21 文件 |
| 干净基线应用 | `git apply --check` 与 `git apply` 均退出 0（树 `D:/Projects/_worktrees/pineglow-n09-r8-base`） |
| UI 一致性 | 应用后 6 个 `ui/js` 文件与 22:12 构建产物 DLL 内嵌资源逐字节相同（哈希记于 `RESULT-r8-recovery.md`） |
| 四道门 | C# 1525、前端 519、CSS 78 token、资源闭包；零失败零跳过，退出 0 |
| 专项 | `GameExitNoticeTests` 4/4；`game-exit-notice.test.cjs` 4/4（含“两次退出都在轮询之前时一条不丢”） |

## 2. 发布候选（r8 + 1.0.9 元数据）

| 项 | 值 |
|---|---|
| 叠合补丁 | `docs/evidence/2026-11-26-n09-r8-recovered/n09-start-download-r8-v109.patch`，98,597 字节，SHA-256 `CE11E0180E6B9FB0EDAF3A93D3B5C5C0A60FB2DA8C4C7D6E7E18800D41CDE7A1`，22 文件 |
| 候选 exe | `docs/evidence/2026-11-26-n09-r8-recovered/candidate-v109-1.0.9.exe`，53,429,554 字节 |
| 候选哈希 | SHA-256 `3C1F250C492D2D19670E47BDFF00E92E3092F35A4FED1ADD859215D83733EDB2` |
| 版本 | `FileVersion 1.0.9.0`，`ProductVersion 1.0.9+49b371bb…` |
| 一致性检查 | 退出 0；`release-notes/v1.0.9.md` 已存在 |
| 四道门 | C# 1525、前端 519、CSS 78、资源闭包，零失败零跳过（`gates-candidate-v109.txt`） |

## 3. r8 实际改动面（8 文件）

`RunningInstanceRegistry.cs`（批次缓冲 + `GetExitsAfter`）、`LocalApiService.Instances.Launch.cs`（`?since=N` 返回 `exits`/`lastEventId`）、`LocalApiService.Routing.cs`（传 request）、`GameExitNoticeTests.cs`（第 4 条批次断言）、`ui/js/api.js`（`getGameStatus(since)` 与批次映射）、`ui/js/api-mock.js`（默认 `{lastGameExit:null,exits:[],lastEventId:0}`）、`ui/js/launcher.js`（`planGameExitNotices` + 队列 `pumpExitNotices` + 批处理）、`ui/tests/game-exit-notice.test.cjs`（第七轮批次反例）。

## 4. 复验要求（请测试与审查工程师按此执行）

1. 独立重建：从基线应用 r8 补丁后自行 `dotnet publish`，比对候选哈希。
2. 四类时序：① 延后约 400ms 回送启动成功；② 初始化读取与首次点击重叠；③ 首次状态读取失败后再次点击；④ 两次退出都在轮询之前。**每类只提示一次且不丢条**。
3. 回归：自然秒退提示约 10 秒、重启不补报、正常长会话静默、15 秒判定 5/5、清单 21/21、设置 35/35。
4. 四道门计数须为 C# 1525 / 前端 519（不要按 520 判，多出的 1 条是我临时加的映射用例，已删除）。

## 5. 禁止使用

- `docs/evidence/2026-11-26-n09-r8/n09-start-download-r8.patch`（23:48 生成，只含 r7 文件面，无批次回传，SHA-256 `AB892FA5…97C029F`）。
- `pineglow-n09-remediation` 与 `pineglow-n09-r4-package` 里被回退/覆盖的内容。

## 6. 边界

未提交、未打 tag、未推送、未发布；`FormalPhaseApproval=NOT_GRANTED`。合入与发布需明确批准。
