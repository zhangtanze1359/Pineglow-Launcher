# 架构与系统知识

> 跨需求有效的架构/系统知识。每条都在写入前与当前代码（`main@c6c2522`）核对；依据写在各条末尾。

## 自更新清单是「多源择优」，不是「主源优先」

清单（manifest JSON）的候选链：用户配置的 `updateUrl` → 内置 `ConfigStore.DefaultUpdateUrl`（Gitee 仓库根 `update.json`）→ `ConfigStore.DefaultUpdateMirrorUrls`（GitHub `releases/latest/download/manifest.json`）。

取数规约：

1. 所有源**并行**请求，各自独立超时；任一源失败不影响其它源。
2. 命中多个源时选**版本号最高**的那份，不是第一个成功的；同版本才按地址链优先级取。这一条是为了不让一个过期的有效主源遮蔽新版本。
3. 清单拿到之后才谈资产地址：先试 `url`（CDN 直链），失败再试 `fallbackUrl`（GitHub Release）。**资产级 fallbackUrl 救不了清单本身取不到**，所以清单层必须有独立的备用源。

发版侧对应关系：`release.yml` 为每个 Release 上传 `manifest.json`（url 指 CDN、fallbackUrl 指 GitHub），并把同一份内容写到 Gitee 仓库根 `update.json`。

> 依据：`UpdateService.cs` 的 `BuildManifestUrlChain` / `FetchManifestChainAsync`、`ConfigStore.DefaultUpdateMirrorUrls`；测试 `UpdateManifestFallbackTests.cs`（`StalePrimary_NewerMirrorWinsWithItsReleaseNotes`、`ManifestSelection_PrimaryNewerOrEqualKeepsPriority`、`ManifestSelection_BrokenPrimaryDoesNotDiscardMirror`）；`.github/workflows/release.yml:312-320,426`。

## 本地 API 的信任边界：两层，只允许一份实现

UI 是 Web 前端，后端是进程内 `HttpListener`，只绑 `127.0.0.1`。端口默认 48123，可用 `PINEGLOW_API_PORT` 覆盖。**端口被占用时不会自动换端口**：`Start` 直接抛 `HttpListenerException`，`App` 只记日志后继续启动（界面因此连不上后端）；"重试 6 次换端口"是测试 harness 的行为，不是产品行为。

两层边界：

**第一层：Origin，所有请求都过。** 带 `Origin` 头时必须是 `http` + **字面回环 IP** + **同一个端口**，否则 403；**不带 Origin 的请求放行**（本机 curl、WebView2 导航）。注意 `http://localhost:48123` 不算——白名单只认 IP 字面量，不认域名。

**第二层：会话令牌，只对 `/api/*` 生效。** 令牌在进程启动时随机生成，必须逐字节相等；用 `X-Pineglow-Token` 头传，两个例外用 `?token=` 查参（`/skin-image` 与 `/api/content/icon` 由 `<img>` 加载、无法带 header）。`/api/health` 免令牌。**静态 UI 资源不校验令牌**（只受 Origin 约束）。

只允许一份实现：令牌与 Origin 策略在整个程序集里只能由 `LocalApiService` 宿主持有，抄到任何工具类就算越界——守卫测试用反射枚举全类型成员名判红。业务实现是同一个 `static partial class LocalApiService` 的多域文件，单文件 ≤600 行，文件清单**以磁盘为准**枚举（不用维护名单）；新增 `LocalApiService.Xxx.cs` 却在里面声明另一个类型也会被判红。

> 依据：`LocalApiService.cs:32/164-186`（默认 48123、`PINEGLOW_API_PORT` 覆盖、端口占用直接抛、无换端口重试）、`:300-330`（ValidateOrigin 先于一切且 403；令牌只对 `/api/*`；`/api/health` 免令牌；`/skin-image` 与 `/api/content/icon` 改认 `?token=`）、`:368-381`（IsAllowedOrigin）；`LocalApiHost.cs:84` 只绑 `127.0.0.1`；`App.cs:30-40` 只记日志不重试；`LocalApiServiceSplitTests.cs` 两个守卫；`LocalApiTestHarness.cs:189` 才是换端口重试的地方。

## 退出后自动备份：状态机、四态与启动门

退出顺序固定：记录退出事件与游玩时长 → 按需备份 → 才决定是否自动关窗。关窗走 `Environment.Exit`，先关会截断仍在写的备份。

**单一真源**：`AutoBackupStatusRegistry` 是唯一状态表，`/api/game-status` 只读返回 `lastAutoBackup` 与 `autoBackupPending`。状态有 `running` / `cancelling` / `ok` / `partial` / `timeout` / `cancelled` / `error` / `skipped`（`disabled` 为变体），每条带递增 `updateId`；界面靠 `updateId` + `exitEventId` 双基线去重，否则重试、快速完成或迟到回包会被当成新结果。

**关窗规则**：只有 `ok` / `skipped` / `disabled` 关窗；`cancelled` / `partial` / `timeout` / `error` 四态一律保留窗口且可重试。判定只在退出监听一处。

**四态语义**：

- `partial`：部分存档失败，其余已成功，列名失败项。
- `timeout`：20 秒未完成即不能当成完成；后台 ZIP 仍在写，`pending` 要等它收尾才清（下次启动仍需等）。
- `cancelled`：`cancelling` 为中间态；取消点只落在两个存档之间，正在写的 ZIP 写完，故无半成品。
- `error`：拿不到结果（未预期异常），同样保留窗口。

**取消与重试**：cancel 要求 `instanceId` 与 `updateId` 同时匹配，旧提示不能取消刚重试的新任务；执行层与取消入口必须共用同一个 `CancellationTokenSource`，否则取消只改界面。retry 只需只读作用域，游戏仍在跑也允许补做。

**pending 与启动门**：受理即 `MarkPending` 占住实际游戏目录，`running` 在真正开写前才登记（`disabled` / 无存档不留"备份中"）。启动链在 `TryBeginLaunch` **之前**等："该实例还有 pending" **或**"该实际目录上有备份"二者任一成立就不放行，最多等 60 秒，超时抛错而不是放行；放在预约之前是必须的，否则预约本身会把 `runningCount` 变成 1。目录条件按**实际游戏目录**而非实例 ID 比较，所以两个实例共享同目录时也会互相等。前端同时看 `autoBackupPending` 与 `running` / `cancelling`，都为空且 `runningCount=0` 才收摊观察窗口。

**依据版本**：该实现原在 `feat/l2-20261210@e59ed2d`，已于 2026-12-10 随整分支合入 `main`（合并提交 `c6c2522`）；上文的文件与行号均按 `main@c6c2522` 核过。

> 依据（`main@c6c2522`）：`AutoBackupStatusRegistry.cs:24-31`（八种状态）、`:77`（MarkPending）、`:102`（IsBackupActiveForDirectory）、`:150`（BeginRunning 登记取消源）、`:199`（TryCancel 校验 updateId）；`LocalApiService.Instances.Launch.cs:45`（启动门，在 `:52 TryBeginLaunch` 之前）、`:76-80`（门条件：实例 pending 或该目录有备份）、`:387/405`（`/api/game-status` 返回 lastAutoBackup 与 autoBackupPending）、`:467`（20 秒上限）、`:525`（仅 ok/skipped/disabled 关窗）；`AutoBackupService.cs:74-77/100-103`（取消只在存档间生效）；`LocalApiService.Routing.cs:107-108`（cancel/retry）；`ui/js/launcher.js:3651-3655`（idle 判定）；测试 `AutoBackupStatusRegistryTests.cs`、`AutoBackupRoutesTests.cs`、`AutoBackupOnExitTests.Service_CancelledBetweenSaves_StopsRemainingAndKeepsCompletedBackup`、`ui/tests/game-exit-notice.test.cjs` 四条 T-02 用例。

## 存档删除是"隔离副本 + 恢复记录"，不是删

删除流程：先写一条 `quarantining` 记录（此时还未动任何数据，中断也能找回），再把存档目录移进恢复区并校验，成功改 `quarantined`，失败改 `failed`。界面的"恢复 / 清理"都走这条记录。

不变规则：

- **信任锚是调用方传入的 `trustedGameDirectory`**，记录里的 `GameDirectory` 只是候选根，对不上就拒恢复；否则一条伪造记录就能把副本写进别的目录。还有一道父链钉住（`PathSafetyGuard`）防 junction 中途换目标。
- 恢复只接受 `quarantined` 或受保护的 `failed`，副本必须落在本实例、本操作的目录内；同一操作重复恢复是幂等的。
- 同名冲突**不覆盖**，恢复成 `{name} (restored N)`。
- 内容指纹 = 文件数 + 总字节 + 排序后的「相对路径:长度」行的 SHA256。故意不逐文件哈希：只抓"搬漏/少文件"，对单文件篡改不敏感，这是刻意的取舍。
- **受保护的 failed 记录**（`Status=failed` 且 `OriginalPath==StoredPath`）只有两个来源：跨卷"复制→校验→删源"的删源半途失败，以及源已移走后副本校验不一致且回滚失败。两者都意味着副本是**最后一份完整数据**：恢复时必须用**当前**操作目录重新锚定（不信任记录里的旧绝对路径），并且缺 `ManifestSha256` 就拒绝恢复，清理入口一律拒删。
- 其它失败发生在删源之前，源目录完好，此时清掉半份副本是**正确**行为——这也是唯一允许清副本的失败路径。

> 依据：`SaveRecoveryService.cs:169-227`（先写 quarantining 再搬数据；`SourceDeletionStartedException` 与 `RecoveryCopyUnverifiedException` 两条路径把 `OriginalPath` 改写成 `StoredPath` 即受保护；其余失败在删源前发生、可清）、`RestoreAsync`（信任锚 / `PinnedPath` / 指纹 / `ManifestSha256` 必需）、`PurgeAsync`（拒删）；`SaveRecoveryServiceTests.cs:133/330`、`SaveRecoveryRelocationTests.cs` 四条。
