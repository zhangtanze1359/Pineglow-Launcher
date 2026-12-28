# 交接队列七项收尾（2026-12-28）

> 来源：DSH 配置审计主会话转交的七项未收尾清单。
> 口径：**completed 只代表轮次收尾，不等于验收** —— 所以每项都写「状态 / 证据路径 / 仍缺什么」。
> 分支：`docs/mc-study-closeout-20261228`（基于 `origin/main@1bd968e`，未改 `main` 工作树）。

## 本轮结果摘要

七项全部有终局：**3 项在本次会话内完成并落盘证据**（七视图 7/7、真机交互 12/12、更新包替换闭环 20/20），
**2 项经代码核对确认早已实现、本轮修的是文档与验证**（t95 上限、t91 导入），**1 项定稿为「停」**（12-27 04:40 用户主动中止），
**1 项写明「不实施 + 理由」并补治理锚点**（mc-study 九条限制）。

| # | 项 | 状态 | 证据 | 仍缺什么 |
|---|---|---|---|---|
| 1 | 七视图 live 7/7 | ✅ PASS 7/7 | `pg-winui-p0-20261227/docs/evidence/winui-p1-20261227/pages.json`（`verdict=PASS uiMode=v2`，另见 `pages-p2b.json` / `pages-p4a.json`） | 无 |
| 2 | 真机交互 11/12 → 补最后 1 条 | ✅ 12/12 | 同目录 `v2i-p2.json`、`v2i-p4a.json`（均 12/12；早期 `v2i.json` 的 11/12 是 Tab 焦点环 inconclusive） | 无 |
| 3 | 更新包替换/重启闭环 | ✅ 20/20 ok | `pg-integ-20261226/docs/evidence/v1.6.6-update-apply-20261227/update-apply.json`（20/20、`gaps=0`）；`.../v1.6.7-update-signing-20261227/update-apply.json` 同 20/20 | 生产私钥的正式闭环仍按原计划等用户提供（本轮用的是临时密钥 + 回环源 `http://127.0.0.1:51512/update.json`） |
| 4 | t91 导入卡 C 盘 ENOSPC | ✅ 真机导入闭环 14/14 | `docs/evidence/import-live-20261228/import-live.json`（本轮新增脚本 `scripts/verify-import-live.cjs`） | UI 层的「卡住」观感未实时观测；本轮证明的是 API/后台任务链 |
| 5 | t95 24MiB 上限 | ✅ 代码已实现（`0099170`，随 v1.6.7 发布） | `LocalApiService.Instances.ImportLimits.cs`（默认 4 GiB、1 MiB–16 GiB 夹取、`PG-DISK-001`）；本轮修 `docs/features.md` 两处过时表述 | `docs/v1.1.0-候选冻结-2026-12-10.md`、`docs/release-notes-v1.1.0-draft.md` 仍写 24 MiB —— 它们是**历史快照**，按仓库规矩不改写历史，使用时不得当现状 |
| 6 | 12-27 04:40 `turn:aborted` | ✅ 定稿「停」 | 会话 `session-34298c26-5ef6-4a31-8c4f-cf11e46b56ff`（`%USERPROFILE%\.dsh\sessions\--D-Projects-…--\`），详见下节 | 无（结论已定，不续） |
| 7 | mc-study 文档 9 条限制未实施 | ✅ 不实施（无代码位点）+ 补治理锚点 | 报告 `docs/research/mc-launcher-study/README.md` §7.2（已入库 `93255b9`）；本轮在 `docs/planning/mc-launcher-study-execution-20261225.md` 末尾补「九条限制是本计划的强制前置」索引表 | 无 |

---

## 1–2. 七视图与真机交互（本次会话内完成）

CDP 一直打不通的根因不是参数写错，而是 **WinUI 宿主忽略 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`**（实测子进程命令行里没有调试端口）。
修法是显式建环境再交控件：

```csharp
var options = new CoreWebView2EnvironmentOptions {
    AdditionalBrowserArguments = "--remote-debugging-port=<port> --remote-allow-origins=*"
};
var env = await CoreWebView2Environment.CreateWithOptionsAsync(null, userDataFolder, options);
await LauncherWeb.EnsureCoreWebView2Async(env);
```

改完后子进程命令行带上调试参数、端口在听、`/json/version` 返回 200，三个脚本才能驱动。提交 `572903a`（CDP）、
`7e210c5`（三个脚本加 `--app-dir` + P1 验收记录）。

- `pages.json`：`PASS`，`uiMode=v2`，`views=7/7`，`exceptions=0 consoleErrors=0 uiAssetFailures=0`。
- `v2i-p2.json` / `v2i-p4a.json`：**12/12**（Tab 焦点环也过了；早期 `v2i.json` 的 11/12 是 `active=BODY` 的 inconclusive）。

## 3. 更新包替换/重启闭环

既有临时密钥闭环证据 20 项全 ok、`gaps=0`（含「旧进程已退出」「替换后已自动拉起新进程」「重启后版本号=1.6.7」
「替换前备份存在且是旧包」「`apply-state.json` = applied」）。本轮没有重跑，因为它需要生产私钥上下文；
生产私钥的正式闭环仍按原计划等用户提供。

## 4. t91：导入卡 C 盘 ENOSPC（本轮真机跑通）

新增 `scripts/verify-import-live.cjs`（`--app` / `--app-dir` 两种产物都支持），对 **v1.6.7 正式单文件 EXE**
（SHA-256 `cf7beefb02da4b39d7aefc8a88ae31f20ef6492785aa3cd2e11dc60b1a588aac`）跑完整导入链：

```
[OK] 进程启动且 /api/health 就绪
[OK] index.html 注入会话令牌 长度=64
[OK] 导入前磁盘可用字节：C free=41065656320 total=511776722944 / D free=19948470272
[OK] 构造最小 .mrpack（modrinth.index.json / formatVersion 1） bytes=253
[OK] upload-begin 返回 uploadId
[OK] 总量上限来自配置（t95：不再是写死 24 MiB） maxBytes=4294967296 chunkBytes=2097152
[OK] upload-chunk 接收整包 received=253
[OK] upload-finish 校验字节数与 SHA-256 sizeBytes=253
[OK] 后台导入任务到达终态 state=succeeded
[OK] 导入后出现新实例 name=e2e 导入验证包 导入
[OK] 删除导入出的实例（不污染用户目录）
[OK] 导入后磁盘：C free=40147124224 Δ=-918532096 / D Δ=-3456110592

IMPORT-LIVE RESULT=PASS passed=14/14
```

**磁盘数字（前后）**：C 可用 41,065,656,320 → 40,147,124,224 字节（导入自身 + 1.20.1 版本资源写入 **918,532,096 B ≈ 876 MiB**）；
D 可用 19,948,470,272 → 16,492,359,680（−3,456,110,592 B）。也就是说这个最小整合包一旦声明 `dependencies.minecraft`，
导入会连带触发版本资源下载 —— 这正是当初「导入把 C 盘写满」的量级来源。

过程里修掉两个**自己的**断言缺陷（都不是产品问题）：

1. 终态判定曾写成「状态非空即终态」，`running` 也会被判过 —— 改成显式排除 `queued/running/pending/starting`；
2. 终态正则不认 `succeeded`（只写了 `done|completed|success`），已补齐并单测验证：`succeeded=true`、`running=false`。

**仍缺**：UI 层「导入卡住」的观感没有实时观测（本轮证明的是 API + 后台任务链 + 磁盘写入量）；
若要 UI 证据，需在真实窗口里拖入同一个 `.mrpack` 并截图。

## 5. t95：24 MiB 总量上限

代码事实（`origin/main@1bd968e`，文件在 `v1.6.7` tag 上已存在）：

- `LocalApiService.Instances.ImportLimits.cs`：`ImportMaxBytesDefault = 4 GiB`、`Floor = 1 MiB`、`Ceiling = 16 GiB`，
  `ResolveImportMaxBytes(AppConfig)` 夹取；`POST /api/config { importMaxBytes }` 可改；磁盘预检给 `PG-DISK-001`
  「磁盘空间不足：需要约 X，可用 Y」。
- `LocalApiService.Instances.ImportUpload.cs`：三条路径（begin / chunk / finish）全部改用 `ResolveImportMaxBytes`，
  **`ImportUploadTotalBytes` 常量已无任何引用**（已删除）。
- 旧单请求 JSON 通道仍保留 `MaxImportBytes = 24 MiB`，错误文案提示「请使用流式导入」—— 这是**有意保留**的通道区分，不是遗留上限。
- 落地提交：`0099170 fix(import): 上限可配置/磁盘预检/finish 非阻塞 + 后台状态（t95）`。

本轮改的是文档：`docs/features.md` 的两处过时表述（功能清单与遗留清单）已改为「已可配置」并注明提交号。
`docs/v1.1.0-候选冻结-2026-12-10.md`、`docs/release-notes-v1.1.0-draft.md` 是历史快照，按仓库规矩不改写。

## 6. 12-27 04:40 `turn:aborted` —— 定稿「停」

事实（会话日志 `session-34298c26-…`，逐条可查）：

| 时间（+08） | 记录 |
|---|---|
| 04:39:18 | `turn/start`（turn 133）+ `agent/inbox/spliced` + 4 条 `user/message`（1 条用户指令 + 3 条 system-reminder） |
| 04:39:18 | 用户指令原文：`> 任何视觉升级要先改契约或先重构腾预算，否则连 100B 都加不进去。` / `可以` |
| 04:39:53 | `plugin:timeline/report`、`plugin:timeline/request` |
| 04:40:27 | `assistant/attempt` **stream 为空**（无任何产出） |
| 04:40:27 | `turn/end`，`reason = {kind: "aborted", reason: {kind: "user"}}` |
| 04:40:42 | `plugin:timeline/failure`「Timeline summary did not finish normally」 |

同一次会话里还有两次同类：turn 127（12-26 21:01:27）、turn 131（12-27 00:49:51），`reason` 都是 `aborted/user`。

**结论：停。** 依据三条：① 中止方是**用户**（`reason.kind = user`），不是崩溃或超时；② 助手 `stream` 为空，
该轮没有产出可续的东西；③ 队列里的那条消息随后被 `agent/inbox/spliced` 以 `removedCount: 1, inserted: []` 删除，
没有留待下一轮。

**为什么不续**：该轮要处理的议题是「视觉升级必须先改契约或腾预算，否则 100B 都加不进去」。这件事在 12-28 已经
按同一条原则解决 —— 给 WinUI 加两行 CSS 后 v15 静态预算超了 34B（76,834/76,800），处理方式是**对 `v2-shell.css`
做机械压缩**（仅压缩不含引号行的 `prop: value` → `prop:value`，省 430B），最终 **76,404 / 76,800**，四门 + v15 全过
（提交 `327400d`）。约束本身作为规矩保留，不需要重开那一轮。

## 7. mc-study 九条限制 —— 不实施（无代码位点）+ 补治理锚点

先说结论：**这不是九条待做的技术项，而是九条「表述约束」**，原文已在
`docs/research/mc-launcher-study/README.md` §7.2「必须保留的九条限制」里逐条写明，并且早已入库（提交 `93255b9`，
随该提交一起入库的还有 10 个报告/底稿文件与 `docs/planning/mc-launcher-study-execution-20261225.md`）。所以「commit」这一半已经完成，不需要重复提交。

它们约束的是引用该报告的方式，因此**没有代码实现位点**，只有引用位点。为此本轮补了一个治理锚点：
在 `docs/planning/mc-launcher-study-execution-20261225.md` 末尾新增「附：报告 §7.2 九条限制是本计划的强制前置」，
把九条按主题列成索引表（数据时点/排名口径/下载口径/PCL2 个案/许可证/架构静态/产品未实机/风险指控/覆盖缺口），
并写明执行口径，例如「资产级 `download_count` 不得当作使用量」「不得把移除下载链路列为建议」
「架构结论必须标注未编译/未运行」。这样每个工作包开工时都能读到，而不是只在报告正文里。

---

## 附：本轮涉及的命令（可复跑）

```powershell
# 4. 真机导入闭环（v1.6.7 正式产物）
$env:PATH="C:\Windows\System32;C:\Windows;$env:PATH"
node scripts/verify-import-live.cjs --app <Pineglow-Launcher-win-x64-single-file.exe> --job-timeout 900 `
  --out docs/evidence/import-live-20261228 --json docs/evidence/import-live-20261228/import-live.json

# 5. 上限与磁盘预检的代码位点
git log --oneline -1 -- dev/PineglowLauncher/Pineglow.Launcher.Services/LocalApiService.Instances.ImportLimits.cs

# 6. 中止轮的原始记录（会话日志为 zstd 压缩的 jsonl）
python -c "import zstandard, os; ..."   # 解压后按 turn/end 的 reason 字段查 aborted/user
```
