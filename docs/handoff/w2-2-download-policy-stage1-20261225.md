# W2-2（下载候选链 + Range 续传 + 统一限流）第一阶段交付记录（纯策略）

> 工作树 `pg-w2-download-20261225` @ `feat/w2-download-range-policy-20261225`（从 `186e3df` 新开独立 worktree）。状态：**仅第一阶段完成；整包未接入真实下载器/更新下载器**。

## 已交付
- `DownloadTransferPolicy.cs`（纯函数，不触网）：
  - `BuildRangeHeader`：`existing>0` 生成 `bytes=N-`；仅强校验器（非弱 `W/` ETag）作为 `If-Range`。
  - `Evaluate`：200/206/416 判定——已有部分时 200 → 从头截断；206 起点必须等于本地已有字节且响应校验器与请求一致，否则从头；416 且远端总量==本地 → `AlreadyComplete`，其它 416 → 从头；其余状态 → 从头。返回 `RangeEvaluation(Decision, Offset, Truncate, Reason)`。
  - `ParseRetryAfter`：支持非负整数秒与 HTTP-date，过期/非法返回 null，夹取到 [0,300s]。
  - `BackoffDelay`：指数退避（attempt 0→base，×2，封顶 cap，溢出安全）。
  - `NextCandidateIndex`：每条候选独立失败预算（默认 2），当前候选未耗尽仍重试当前，耗尽切下一个，全部耗尽返回 -1。
- `DownloadTransferPolicyTests.cs`：15 个用例（含 10 组 200/206/416/不匹配 Theory）全部通过。

## 未完成 / 边界
- **未接入** `UpdateService` 下载器、版本/内容下载器或 `DownloadClient`；无真实网络请求、无实际 `.part` 续传、无并发限流器、无 429 全局退避集成、无端到端断点续传/服务器忽略 Range 的实机证据。
- 未改任何 UI、API、配置或现有下载行为；未实现候选源选择/测速/来源标注（W3-1 R8 依赖仍待）。
- 未做独立 QA；以下全量门禁为执行者自测。

## 门禁
见 `gate-w2-download-baseline.txt`（待写入）。

## 第二阶段追加：ResumableHttpDownloader 执行器（内存 HTTP 桩验证，尚未接入旧下载器）
- ResumableHttpDownloader.DownloadAsync：真实 HttpClient 流式写 .part，Range/If-Range 由 BuildRangeHeader 生成；429 依 Retry-After/退避重试；5xx/408 退避；200/206/416 由 Evaluate 判定（200/错起点/错校验器→截断重下；416总量符合→AlreadyComplete 移动 .part 到目标）；不完整保留 .part 可续传；SHA-256 校验失败删除 .part 不发布；成功后 File.Move 覆盖发布。
- 测试 ResumableHttpDownloaderTests 5 条：206 续传（Range bytes=6-、If-Range 强ETag、不产生 6+16 坏拼接）、200 忽略 Range 从头重下、416 已完成发布、429 Retry-After 后成功、哈希不符删除 part 不发布。
- 仍未接入 UpdateService/版本/内容下载器；无真实网络、并发限流、全局429退避调度、候选源切换实跑；未做独立QA。


## 第三阶段追加：统一下载并发闸门 + 流式 SHA-256
- DownloadConcurrencyGate(maxConcurrency)：SemaphoreSlim 单进程统一下载并发上限；EnterAsync(ct) 返回可重复 Dispose 安全的租约，取消等待不占名额；RunAsync 在 finally 语义下释放（成功/异常/取消都不泄漏）。
- ResumableHttpDownloader 的 SHA-256 校验改为 FileStream + SHA256.HashData(Stream) 流式哈希，流在删除坏 .part 前显式释放；不再整文件 ReadAllBytes。
- DownloadConcurrencyGateTests 3 条：6 任务并发峰值≤2且全部释放；动作抛异常仍释放槽位；等待时取消不泄漏槽位、重复 Dispose 安全、非法并发 0 拒绝。定向 23 通过（策略15+下载器5+闸门3）。
- 仍未接入真实下载器/全局 429 调度/按域限流；闸门目前需调用方显式使用；未做独立 QA。

## 第四阶段追加：真实回环 HTTP 续传证据（HttpListener，不触外网）

- ResumableHttpDownloaderLoopbackTests 2 条：真实本机回环 HTTP 服务 + 真实 HttpClient/HttpListener：
  1. 服务端支持 Range，预置 10000 字节 .part，客户端实测发送 Range: bytes=10000- 与 If-Range 强 ETag，收到 206 后追加剩余 54KB，SHA-256 校验通过并发布完整 64KB 文件，.part 消失；
  2. 服务端忽略 Range 返回 200 完整 4KB，预置 500 字节旧 .part，客户端从头重下覆盖为 4096 字节（不是 4596 字节坏拼接），校验发布成功。
- 仍是本机回环夹具，不替真实 CDN/公网/大文件实机；ResumableHttpDownloader 仍未接入生产下载路径。
## 第五阶段追加：全局 429 Retry-After 退避协调器

- DownloadRetryCoordinator：进程内共享冷却登记（全局截止 + 按主机截止，取较晚者）；Record429 将任意 429 延迟夹取到 [0,300s] 并同时延长全局与主机冷却；GetDelay(url, now) 返回当前还需等待时间（过期或未知 URL 返回 Zero）；Reset 清空。时间由调用方传入，纯内存不触网。
- ResumableHttpDownloader.DownloadAsync 新增可选 retryCoordinator 参数：每次尝试发请求前先等待协调器给出的剩余冷却（可被取消中断）；收到 429 时按 Retry-After/退避得到的等待时间登记到协调器，使并发下载共享退避。
- DownloadRetryCoordinatorTests 3 条：全局冷却跨主机生效与到期；主机冷却叠加延长全局；超长夹取 300s、零/负延迟不产生冷却、Reset、无 URL/非法 URL 处理。
- 仍未接入生产下载器（当前仅传入参数才生效）；无按域并发上限/候选源切换/来源标注；未做独立 QA。
## 第六阶段追加：候选源池与来源标注（纯调度）

- DownloadSourcePool：规范化去重 http/https 候选源（拒绝 ftp/空白/非法 URL，保序）；BeginAttempt 记录实际尝试；RecordSuccess 返回命中来源；RecordFailure 记录原因并按每源独立失败预算（默认 2）用 DownloadTransferPolicy.NextCandidateIndex 决定是否切换，全部耗尽后 Exhausted 且 CurrentUrl=null；Snapshot 返回每源 Attempts/Failures/Exhausted/LastError 供来源可核验。
- DownloadSourcePoolTests 4 条：规范化去重与非法过滤；当前源成功来源标注；两次失败才切下一源；耗尽后拒绝尝试并逐源报告状态/默认 unknown 原因。
- 仍未接入真实下载流程，未触网；无按域并发上限/轮换冷却与候选源实跑证据；未独立 QA。
## 第七阶段追加：ManagedDownloadClient 组装入口（源池 + 并发闸门 + 429 协调器 + 可续传下载器）

- ManagedDownloadClient(gate, coordinator, maxFailuresPerSource=2).DownloadAsync(http, ManagedDownloadRequest(Urls, DestinationPath, ExpectedSha256, ExpectedSize, Validator), ct)：
  - 进入统一并发闸门（租约自动释放）；候选源池按每源独立失败预算调度；
  - 每次尝试用 ResumableHttpDownloader（maxAttempts=1）向当前源发请求，429 登记到 DownloadRetryCoordinator（下一轮请求前等待冷却），异常/503 等记入源池失败；
  - 成功返回 ManagedDownloadResult(Path, Bytes, SourceUrl=真实命中源, Attempts=总请求次数, LastError=最近一次失败原因)；全部候选耗尽抛「所有候选源均失败」。
- ManagedDownloadClientTests 3 条（内存桩 HttpClient + 临时目录）：① 主源 503 两次耗尽独立预算后切备源成功，SourceUrl=备源、Attempts=3、LastError 含 HTTP 503、闸门归零；② 主源首次 429（Retry-After 0）同源重试第二次成功，SourceUrl=主源、Attempts=2、LastError 含 429；③ 闸门上限 1 时两路并发下载峰值串行化为 1、各自返回自身命中源且文件正确。
- 仍未接入生产下载路径/UI；无真实网络/公网/大文件实机；未独立 QA。
## 第八阶段追加：ManagedDownloadClient 真实本机回环 HTTP 集成（多源回退 + 429 同源重试）

- ManagedDownloadClientLoopbackTests 2 条（真实 HttpListener + HttpClient，本机回环，不触外网）：
  1. /primary 恒 503、/fallback 返回 32KB 真实负载；maxFailuresPerSource=1 → 主源失败 1 次即切备源，结果 SourceUrl=/fallback、Attempts=2、LastError 含 503，落盘内容与 SHA-256 校验一致；
  2. /limited 首次真实 429（Retry-After: 0）后第二次 200；maxFailuresPerSource=2 → 首次 429 由协调器登记冷却且同源仍留，第二次同源成功，SourceUrl=/limited、Attempts=2、服务端计数 2，文件内容正确。
- 仍仅本机回环夹具；ManagedDownloadClient 未接入生产下载路径；无并发多源/公网大文件实机证据；未独立 QA。
## 独立复核（W2-2 第一至八阶段代码 @ 2076b49 / 文档基线 384e061）

- 另起干净工作树 `pg-w2-download-qa-20261225`（临时分支 `qa/w2-download-verify-20261225`，从 384e061 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2162 通过 / 0 失败 / 0 跳过；前端 755 通过 / 0 失败；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 2076b49，此后只改文档）。日志：`D:/Projects/_worktrees/pg-w2-download-20261225-evidence/gates-w2-download-qa-independent.txt`。
- 复核范围仅为自动化门禁与单测/回环测试；未在独立工作树重跑真实回环/发布 EXE，也未验证生产下载路径接入或公网/大文件实机——W2-2 整包仍为 active。
## 第九阶段追加：ManagedDownloadClient 接入生产更新下载入口（UpdateService.DownloadUpdateAsync）

- 新增 UpdateDownloadRuntime（进程内单例：DownloadConcurrencyGate(2) + DownloadRetryCoordinator + ManagedDownloadClient）。
- ResumableHttpDownloader.DownloadAsync 新增可选 IProgress<double>? progress：按 80KB 缓冲边写边报（有 ExpectedSize/Content-Range/200 Content-Length 时按总量比值，否则 0..），完成/校验/原子移动语义不变；ManagedDownloadClient.DownloadAsync 透传 progress（位置参数/命名调用兼容）。
- UpdateService.DownloadUpdateAsync 生产路径改为：保留原有 SHA-256 必需、主 URL 必须 HTTPS、平台资产匹配、已存在合法目标快速成功等前置校验；然后调用 UpdateDownloadRuntime.Client.DownloadAsync(urls[主,备], dest, sha, size)（统一并发闸门/429 共享冷却/源池独立失败预算(默认2)/Range 续传/流式校验后原子发布），成功后 progress.Report(1.0) 并 LauncherLog 记录命中来源 SourceUrl/尝试次数/字节/上次失败；非取消失败清理 dest.part 并包装为既有的「更新包下载失败：…」异常（截断/校验文案保留）。
- 旧 TryDownloadFromAsync 保留未删（不被 DownloadUpdateAsync 调用）。
- 验证：定向 UpdateRecoveryTests（截断资产保留「下载不完整/4096/1000」且 updates 目录无残留、哈希不符「校验失败」无目标/无 .part 残留、主源404→备源成功真实落盘与 SHA 校验、异平台资产前置拒绝）、UpdateRollbackFaultInjectionTests、ResumableHttpDownloaderTests、ManagedDownloadClientTests（含新增进度测试）/Loopback。ManagedDownloadClientTests 新增 DownloadAsync_ReportsMonotonicProgress_ForRealPayload（200KB 负载，多段报告单调、首值 0..1、终值 1.0、文件字节一致）。定向 35 + 27 通过。
- 限制：仅更新 exe 下载入口接入；版本 jar/内容/资源下载器仍走旧路径未接 ManagedDownloadClient；UpdateDownloadRuntime 为单进程静态实例（并发上限 2，未按域/来源拆分额度）；更新失败清理 .part 意味着跨进程续传不可用（截断测试要求目录干净）；命中来源仅日志未进 Job/UI；真实公网 CDN/大文件/并发429实机仍未验证；阶段9未独立 QA。
## 独立复核追加（含第九阶段生产更新下载接入 @ 8e575e7 / 基线 1e21d0e）

- 另起干净工作树 `pg-w2-download-qa9-20261225`（临时分支 `qa/w2-download9-verify-20261225`，从 1e21d0e 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2163 通过 / 0 失败 / 0 跳过；前端 755 通过 / 0 失败；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 8e575e7，此后只改文档）。日志：`D:/Projects/_worktrees/pg-w2-download-20261225-evidence/gates-w2-download-stage9-qa-independent.txt`。
- 复核范围仅自动门禁/单测（含更新截断/哈希/主备回退现在走 ManagedDownloadClient 的既有测试与新增进度测试）；版本 jar/内容/资源下载器仍未接入。
