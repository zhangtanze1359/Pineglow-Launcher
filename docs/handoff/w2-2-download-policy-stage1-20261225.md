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
