# N09 第三轮候选 · 独立验收回执（2026-11-26）

- 验收人：测试与审查工程师（独立于开发）
- 源项目：`D:/Projects/松光启动器`，基线 `49b371bb39806fdc6796abc42784e09ba2af8dce`
- 独立工作树：`D:/Projects/_worktrees/pineglow-n09-r3-independent`（物理检出，基线同上）
- 输入冻结：完整补丁 `docs/evidence/2026-11-26-n09-r3/n09-start-download-r3.patch`，SHA-256 `86AB310AB7AFA298B6CD501EE075B46C643ED731918D4808F1275EFD4A1B93A2`（实测一致，见 `worktree-input.txt`）
- Windows 单文件候选：独立重建 `.qa/published/Pineglow.Launcher.exe`，53,421,362 字节，SHA-256 `954EF8CC98592D1818382511DE7CC0A4F932F6F6C4787891098210C329D35D67`，与交接指纹一致（`artifact.txt`）
- 对照基线包：GitHub Release v1.0.8 单文件，SHA-256 `5CB81F53EB0FED46D4CF94B4687B83BD7515349BDCEBC48390B3B4908C5712FD`（`baseline-input.txt`）
- 上轮探针原件比对：`N09R2IndependentProbe.cs` 两处 SHA-256 同为 `E053FCED…BDF6ECA`（`prior-probe-hash.txt`）
- 证据目录：`docs/evidence/2026-11-26-n09-r3-independent/`
- 授权边界：仅本地实现与复验。提交、合入、推送、标签、上线、发布均未获批；`FormalPhaseApproval=NOT_GRANTED`。

## 结论

**第三轮复验通过：第二轮唯一代码阻断（混合清单丢有效版本）已修复并经独立探针验证。** 非对象项位于数组首、中、尾均不丢有效版本、不回退官方源、不打乱顺序；全坏清单仍回退官方源，合法空数组仍显示空态。四道门与全部专项复跑通过。第二轮缺证清单中，Java 安装失败重试、游戏秒退、两包各 20 次三段计时三项本轮已补齐。

仍存两项环境受限缺口（非候选代码缺陷）：完整实包进世界复测、用户同型实例，均需独立 Windows 会话（完整包启动游戏会写真实 Windows 凭据库，沿用既有安全限制未在本机会话执行）。合入与发布仍需单独批准。

## 1. 清单边界与回退（上轮阻断项）

命令：`dotnet test dev/PineglowLauncher.Tests -c Release --filter "FullyQualifiedName~N09R2IndependentProbe|FullyQualifiedName~N09R3ArrayPositionProbe|FullyQualifiedName~DownloadSourceHttpMigrationTests.VersionList"`（cwd=独立工作树）
起止：2026-11-26 13:22:34.883 → 13:22:41.645，退出码 0，21/21 通过，0 失败 0 跳过（`focused.trx`、`focused-raw.txt`）

| 场景 | 输入要点 | 预期 | 结果 |
|---|---|---|---|
| 非对象项在首 | `[false,{"id":"z-first"},{"id":"a-second"}]` | 保留 z-first,a-second、不回退 | ✓ |
| 非对象项在中 | `[{"id":"z-first"},[],{"id":"a-second"}]` | 同上、顺序不变 | ✓ |
| 非对象项在尾 | `[{"id":"z-first"},{"id":"a-second"},true]` | 同上 | ✓ |
| 多处混入 | `[null,{"id":"z-first"},9,{"id":"a-second"},"tail"]` | 同上 | ✓ |
| 上轮失败用例 1 | `[{"id":"second"},{},{},…]` 混合无效字段 | 保留 second,first、不回退 | ✓ |
| 上轮失败用例 2 | `[null,false,18,"not a record"]` 全坏 | 回退官方源 | ✓ |
| 合法空数组 | `"versions":[]` | 空态、不回退、不追加官方请求 | ✓ |
| 结构错误 | `{"unrelated":[]}`、`{"versions":{}}` | 回退官方源 | ✓ |

四个 `KeepOrderWithoutOfficialRequest` 用例均断言顺序保留且**无官方源请求**（handler 仅镜像主机命中）。产物指纹断言：镜像主机唯一、有效 id 顺序逐字比对。

## 2. 四道门

命令：`node scripts/gates.cjs`（cwd=独立工作树）
起止：2026-11-26 13:19:50.058 → 13:21:47.774，退出码 0（`gates-raw.txt`）

| 门 | 结果 | 计数 |
|---|---|---|
| C# 全量 | PASS | 1521 通过 / 0 失败 / 0 跳过（1 分 20 秒） |
| 前端全量 + 清单双语 | PASS | 515 通过 / 0 失败 / 0 跳过 |
| CSS token 审计 | PASS | 78 个 token 无裸色值 |
| UI 资源闭包 | PASS | 依赖闭包完整 |

附注：门内基线文档提示 `docs/baseline.md` 停留在 `40e1340`（历史已知文档滞后，不属本轮范围）。

## 3. 设置页与第二轮差异

- `ui/` 目录递归 SHA-256 对比 r2 与 r3 独立树：**逐字节一致**；`ui/js/settings.js` 两侧同为 `BDBDAC1E…4D47DE`（`settings-r2-vs-r3-hashdiff.txt`）
- r2→r3 实质差异仅 2 处：`MinecraftDownloader.cs` 清单解析（非对象项 throw→continue）与 `DownloadSourceHttpMigrationTests.cs` 用例扩充（`r2-r3-diff.txt`）
- 设置页相关前端专项在 r3 树复跑：35/35 通过（`settings-raw.txt`），含镜像切换失败可重试、成功提示与配置读回一致、迟到响应不覆盖其他弹窗

## 4. 真实 WebView2 两包各 20 次同机三段计时

方法：真实 `msedgewebview2.exe`（158.0.4370.33）分别装载 v1.0.8 发布包 UI 与 r3 候选 UI，本地夹具 API 按 4 场景×5 次注入延迟/故障，每包 20 次，记录骨架可见、任务列表可用、版本列表可用三段时间（`webview-observer.js` 注入计时，UA 为 Edg/158 同机）。
汇总：`webview-summary.txt`、`webview-percentiles.csv`、原始事件 `v108-events.ndjson`、`r3-events.ndjson`。

| 包 | 场景 | n | 骨架 p50/p95 | 任务 p50/p95 | 版本 p50/p95（毫秒） |
|---|---|---|---|---|---|
| v1.0.8 | fast | 5 | 149.6 / 158.3 | 149.6 / 158.3 | 149.6 / 158.3 |
| v1.0.8 | slow-versions | 5 | 10010.3 / 10012.7 | 10010.3 / 10012.7 | 10010.3 / 10012.7 |
| v1.0.8 | slow-tasks | 5 | 10008.7 / 10010.7 | 10008.7 / 10010.7 | 10008.7 / 10010.7 |
| v1.0.8 | offline-versions | 5 | 270.6 / 289 | 270.6 / 289 | 270.6 / 289 |
| r3 | fast | 5 | 5.0 / 6 | 89.7 / 97.2 | 149.8 / 157.8 |
| r3 | slow-versions | 5 | 5.0 / 5.1 | 89.8 / 91.8 | 10007.1 / 10011.6 |
| r3 | slow-tasks | 5 | 4.2 / 5.1 | 10010.8 / 10011.6 | 89.1 / 89.9 |
| r3 | offline-versions | 5 | 4.7 / 5 | 89.4 / 89.8 | 271.3 / 271.7 |

计数：两包各 20/20 有效、0 失败、0 跳过、期望端点各 1 次（`webview-summarize.cjs` 自校验 exit=0）。
结论：v1.0.8 三段时间完全相同——任一请求挂起则整页挂起（对应“下载页点不开”）；r3 骨架恒定 ~5ms 先出，任务与版本列表独立加载、互不遮挡，慢源只拖慢对应一侧，离线时本地版本与错误卡并存并保留重试入口。三段解耦达标。

## 5. Java 安装失败后重试（含自然秒退）

命令：`dotnet test … --filter FullyQualifiedName~N09R3LaunchProbe`（cwd=独立工作树）
- 首跑 13:27:01→13:27:06 退出码 1：探针夹具假定失败为 HTTP 500，真实无效操作路由返回 HTTP 400；修正夹具（`launch-retry-meta.txt` 注记“fixture correction: HTTP 400 from real invalid-operation route, not 500”），属探针侧修正，产品代码未动。
- 复跑 13:27:47→13:28:04 退出码 0，1/1 通过（`launch-retry.trx`）：`InstallFailureThenRetryAndActualJvmEarlyExit`。

原始链路（`launch-retry-trace.txt`）：
1. 预检 200（ok=true，需 Java 21）；
2. 首次启动：代理拦截 `CONNECT api.adoptium.net:443` 返回 503 → 路由 400，结构化错误“该实例需要 Java 21，自动安装失败……请重试或在设置中选择兼容的 Java”，未注册运行、未留下半装 runtimes 目录；
3. 重试：安装并校验 `openjdk 21.0.13.1` LTS，启动 200 返回 pid；
4. 自然秒退：注入非法 JVM 参数 → `Unrecognized VM option…Could not create the Java Virtual Machine` → `游戏进程已退出，ExitCode=1`（34ms 内捕获），运行注册即时清除、无残留进程；
5. Windows 凭据后端调用 = 0（全程断言，portable 隔离配置）。

## 6. 游戏秒退 · 桌面级实测（真实 WebView2 + 真实 JVM）

宿主：`N09R3EarlyExitDesktopHost.ObserveRealDesktopLaunchWithNaturalJvmExit`（本地 API + 模拟配置 + 真实游戏文件 + 真实 Java 21 + 非法 JVM 参数，断言 PlayCount=1、无存活 JVM、生产凭据调用=0）。

- 运行 1（13:19 后台链路，14:12:17→14:17:08）：1/1 通过，4 分 50 秒（`desktop-early-run1.trx`）。预检+启动经产品本地 API 路由触发（带会话令牌，与 UI 按钮同一组路由，因当时桌面自动化通道抖动改走 HTTP）。
- 运行 2（14:23:31→14:27:13）：**真实 UI 按钮点击**（UIA Invoke 命中“开始游戏”按钮），真实 WebView2 窗口承载完整前端流程。1/1 通过，3 分 19 秒（`desktop-early.trx`）。
- 两次运行时间线（`desktop-early-exit-run1.txt`、`desktop-early-exit.txt`）：`registered launch count=1; no live JVM remains`（点击后 1 秒内），随后 `done; simulated config only, production credential calls=0`。
- 现场截图：`desktop-click-before.png`（点击前）、`desktop-click-t0.png`（点击即时，按钮命中态）、`desktop-click-t1.png`（秒退后稳态）、`desktop-early-exit-ui.png`（运行 1 稳态）——秒退后按钮回到可点常态、无卡死运行态、任务/统计一致。
- 观察：即时帧未捕获到显式退出提示（提示若存在属转瞬态，未在帧内）；“游戏进程已退出，ExitCode=1”已进启动器进程日志。若产品要求秒退必须显式提示用户，此处为体验待定项，需产品定夺。

## 7. 发布物与现场指纹

- 独立发布：`dotnet publish … -p:PublishSingleFile=true -p:Version=1.0.8`，13:22:12→13:22:20，退出码 0（`publish-meta.txt`）
- 候选包：53,421,362 字节，SHA-256 `954EF8CC…29D35D67`（= 交接指纹；打包树同值）
- 运行环境：Windows 11 build 26200，WebView2 158.0.4370.33（`webview-runtime.txt`）
- 真实窗口截图：`webview-v108-start/ready/complete.png`、`webview-r3-ready/complete.png`（候选包真实窗口端到端，含“QA: 20 samples recorded”完成态）
- 第一轮入世界日志复核：`prior-worlds-readback.txt`（原版 1.21.1 与 Fabric 0.20.1 各自 `PineglowQA joined the game`，SHA-256 记录在档）

## 8. 未能验证的部分（具体缺口）

1. **完整实包进世界复测（r3 单文件）**：未做。完整包启动游戏会写真实 Windows 凭据库，按安全限制须独立 Windows 会话；本机沿用限制未执行。第一轮隔离会话的原版/Fabric 入世界日志已复核有效，但并非 r3 包实测。
2. **用户同型实例（真实受影响配置）**：未做，同上受限于真实用户配置只读与凭据边界。
3. **秒退显式提示**：见第 6 节观察，即时帧未捕获提示文案。
4. **极端清单变体穷举**（深层嵌套、超大数组、重复 id）：未穷举；本轮覆盖首/中/尾/多处混入、全坏、空数组、结构错误。
5. `docs/baseline.md` 文档滞后（40e1340 vs 49b371b），属既有文档债，不影响代码结论。

## 9. 边界与合规

- 主树产品文件、执行与打包树、历史证据、真实用户配置与凭据：全程只读。
- 写入仅限：独立工作树 `pineglow-n09-r3-independent`、独立证据目录 `docs/evidence/2026-11-26-n09-r3-independent/`、本回执。
- 测试配置均为模拟配置（`RouteTestMemoryConfigStore`），两轮宿主断言生产凭据调用=0；发布物测试用 `--no-api` 纯 UI 运行。
- 提交、合入、推送、标签、上线、发布：**未执行、未获批**。`FormalPhaseApproval=NOT_GRANTED`。
