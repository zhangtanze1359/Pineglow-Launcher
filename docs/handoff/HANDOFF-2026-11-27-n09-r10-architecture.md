# 架构复审回执 —— 松光启动器 v1.0.9 最终候选（r10）

- 复审人：技术架构师
- 日期：2026-11-27
- 对象：r10 叠合补丁 `docs/evidence/2026-11-27-n09-r10/n09-start-download-r10-v109.patch`（23 文件，110,193 字节，SHA-256 `45AA130D825819DD077150BB1A656204A9DB58EF216D9494A064A10F86B233BD`）与候选 `SHA-256 cb6fa0e0f25f893e3f0505c86b88318955a7b386860ec0b2c568af229e6cadc3`（53,429,554 字节，FileVersion 1.0.9.0）
- 基线：`49b371bb39806fdc6796abc42784e09ba2af8dce`
- 复审工作树：`D:/Projects/_worktrees/pg-r10-arch`（我的物理工作树；主树、执行/验证树、历史证据只读，未改动）
- 结论：**PASS —— 放行签字，可进入合入、打 v1.0.9 tag、双源发布、升级验收**。附 1 项非阻断残余（见第五节），登记 v1.0.10。

---

## 一、冻结输入核对

| 项 | 结果 |
|---|---|
| 叠合补丁 SHA-256 / 字节数 | `45AA130D…8B233BD` / 110,193 —— 与冻结声明一致 |
| 干净基线应用 | `git apply --check=0`、`apply=0`、`diff --check=0`，23/23 文件落位（input.txt） |
| 版本元数据 | `Pineglow.Launcher.csproj` `<Version>1.0.9</Version>`；`release-notes/v1.0.9.md` 在补丁内 |
| 发布说明三处产品修改 | 已核：已知降级入「已知问题」（"启动响应丢失时该次退出不提示"）；升级指引改"v1.0.5～v1.0.8 直接用检查更新"；"连续多次退出逐条排队、重启不补报、长会话静默"表述在 |
| 候选指纹 | `cb6fa0e0…e6cadc3`，53,429,554 字节，1.0.9.0 —— 以测试与审查工程师独立树重建比对为准（fingerprints.json）；我本人复核了补丁指纹与应用一致性 |

## 二、五条恢复口径逐条复核

1. **恢复源唯一、无反编译噪音**：通过。通读 `RunningInstanceRegistry.cs`（环形批次、退出记录、自愈）、`LocalApiService.Instances.Launch.cs`（退出监听、HandleGameStatusAsync）、`LocalApiService.Routing.cs`（路由挂载）、`ui/js/launcher.js` 退出观察块与 `ui/js/api.js` 映射：均为手写源码风格，注释延续团队口径（MR03/N09-09/第九轮/第十轮逐处标注），无编译器生成名、无 `goto`/`checked` 残留。与总监 8 文件清单、核心开发工程师现场核对一致。
2. **行为等价，不要求与丢失源码字节等价**：通过。独立重建候选指纹与冻结候选一致（测试与审查工程师）；我在干净基线独立应用补丁复跑行为面（见三、四节）。
3. **补丁含测试源 + 硬校验计数**：通过。`GameExitNoticeTests.cs`、`ui/tests/game-exit-notice.test.cjs`、`scripts/test-inventory.txt` 随补丁交付；我在独立工作树复跑全量门计数 **C# 1526 / 前端 522**，与冻结基准精确一致（我自己的两条架构探针在计数前移出编译面，单独计数 2/2，不属候选）。
4. **恢复面 = 既有修复 + 小增量，无顺手重构**：通过。r9 增量为状态接口 `runningCount` 字段 + 收摊条件；r10 增量仅 `launcher.js` 三处（纪元号 `exitWatchGen`、在途响应只处理事件不收摊不改排、收摊条件）。未见超范围改动；任何清理延至 v1.0.10 的口径维持。
5. **三条边界显式成立**：通过，逐条记录见第三节。

## 三、三条边界复核记录

1. **队列有界且溢出策略明确**：成立。`RecentExitCapacity = 32`，超限丢最旧、按事件号升序回传。实测（C# 探针，真实注册表）：压入 35 条后 `GetExitsAfter(0)` 恰返回 32 条，oldest=4、newest=35；`GetExitsAfter(33)` 返回 [34,35]。证据 `csharp-recheck.txt`。
2. **重启不补报**：成立。退出环形缓冲是进程内存静态态，重启即清空；历史分界 `exitEventBase` 由服务端在启动预约时刻给出、前端 `setLaunchExitHorizon` 本会话只采纳一次，双保险。前端用例"重启不重报已处理退出"通过（ui-recheck #4），发布说明该表述已核。
3. **同事件不重复提示**：成立。事件号锁内单调递增；前端基线只前进，`planGameExitNotices` 对 `eventId ≤ baseline` 一律跳过。实测：同一事件二次送达返回 'none'、无 toast；迟到事件补达后基线推进至 6、不再重复（`arch-split-race-probe.cjs`）。

## 四、两条架构反例与退出链路复跑

- 双开跨轮询（r8 我否决的反例）：通过——A 提示后不停表、B 秒退照常提示，各一次。
- 在途旧响应不取消新观察（r9 复验反例）：通过——A 的旧空闲响应晚到后 B 窗口存活，11/22 各提示一次；补充两条并发（迟到 HTTP 失败、B 新查询在途时旧响应到达）亦过。
- 既有四类时序反例（延迟响应、重叠读取、失败重试、两次快速退出）全数继续有效。
- 记录：`ui-recheck.txt`（生产脚本全量装载，前端退出面 27/27）、`csharp-recheck.txt`（后端退出专项 5/5 + 容量探针）。

## 五、残余发现（非阻断，登记 v1.0.10）

**状态接口分读竞态（本轮我一度按"可能吞掉最后一个退出"追查，结论降级为极端巧合残余）**：`HandleGameStatusAsync` 分四次读取（退出批次、LastGameExit、事件号、runningCount），非单快照。端到端取证：

- 服务端真实 HTTP 探针（`status-split-race.json`）：进程亡后、退出监听登记前的窗口内，`GET /api/game-status?since=0` 返回 `{"exits":[],"runningCount":0}`；登记后返回退出码 22 的事件。
- 前端行为探针（`ui/tests/arch-split-race-probe.cjs`，仅证据、不入候选）：该响应 → 观察窗口收摊、本会话不再提示；迟到事件不丢档，下次启动开窗按旧基线补达（迟到提示）。

**可达性判定（主线不可达）**：退出监听先 `RecordGameExit` 后 `MarkExited`（finally），且清除被配置 I/O + 自动备份（上限 20 秒）拖后——登记→清除段为毫秒级，而状态接口两读之间为微秒级，坏交错要求前者整体落在后者之内，实际不可能。唯一缺口是 `RequestScope.Write` 的自愈清条目恰落在"进程亡→登记"毫秒窗口、并再叠一次同窗轮询——需要无关写请求与轮询的双重巧合；另一病理路径为 `WaitForExitAsync` 抛异常（登记整体丢失）。事件均不丢档，最坏结果为"该次退出的提示延至下次启动"，与 v1.0.9 已接受的已知降级同类且更轻。

**处置**：不阻断 v1.0.9。登记 v1.0.10：① 收摊前二次确认（连续两次 idle 才停查），或状态接口把批次与 runningCount 收成单快照并让前端收摊前对照 `lastEventId`；② 回归钉回放 `status-split-race.json` 的响应形态。最小改法为前端一行级加固，建议随 v1.0.10 一并做。

## 六、放行签字

**PASS。** 冻结输入、恢复口径、三条边界、两条架构反例、门计数（C# 1526 / 前端 522 / CSS 78 / 资源闭包）全部复核通过，独立复验 PASS（在途反例 8/9→9/9、独立重建指纹一致）。签字放行：构建与发布工程师可按序 **合入 → 在含 r10 修复与 1.0.9 元数据的提交上打 v1.0.9 tag（断言程序集版本 = tag）→ 双源发布 → update.json/manifest 逐项核对 → v1.0.8→v1.0.9 升级验收**。

附带观察（不阻断）：`docs/baseline.md` 过期（记 40e1340，当前 HEAD 49b371b），建议随 v1.0.10 刷新基线文档。

## 附：本轮我写的文件（均不在冻结候选内）

- `docs/evidence/2026-11-27-n09-r10-architecture/`：input.txt、ui-recheck.txt、csharp-recheck.txt、http-and-capacity.txt、status-split-race.json、R10ArchitectureExitStatusProbeTests.cs（架构探针 2 条，计数前移出编译面）
- 本回执 `docs/handoff/HANDOFF-2026-11-27-n09-r10-architecture.md`
- 工作树 `D:/Projects/_worktrees/pg-r10-arch` 内 `ui/tests/arch-split-race-probe.cjs`（行为探针，文件名不匹配 *.test.cjs，不入清单）
