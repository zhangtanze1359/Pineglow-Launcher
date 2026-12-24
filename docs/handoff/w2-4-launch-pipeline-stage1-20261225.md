# W2-4（LaunchPipeline 分步可观测 + RuntimeRepair）第一阶段交付记录（纯状态机）

> 工作树 `pg-w2-launch-20261225` @ `feat/w2-launch-pipeline-20261225`（从 `975e22b` 新开独立 worktree）。状态：**仅第一阶段完成；未接入真实启动流程/RuntimeRepair/进程对账**。

## 已交付
- `LaunchPipeline.cs`（纯内存状态机，时间由调用方传入，不启动进程/不读写磁盘）：
  - 默认步骤 preflight（启动前检查）→ java → assets → args → process；可自定义有序步骤 ID（禁止空/重复）。
  - `Start(now)` 仅 idle 一次，首步置 Running；`BeginStep(id, now)` 只允许按序（前序全部 Succeeded、无其它 Running）；`CompleteStep(id, now)` 记录 FinishedAt；`FailStep(id, errorCode必填, message, now)` 记录失败步骤/错误码/消息，并把其后所有 Pending 步骤标 Skipped（前序失败未执行），Phase=failed；`Snapshot()` 返回 LaunchPipelineSnapshot(InstanceId, Phase, FailedStepId, ErrorCode, Steps)；`Succeeded` 所有步骤成功时为 true；全部步骤成功 Sat 后 Phase 视为 succeeded。
  - 非法转移抛 InvalidOperationException/ArgumentException（重复 Start、跳步、完成未运行步骤、空 errorCode、未知步骤、失败已完成步骤）。
- `LaunchPipelineTests.cs`：5 条全过（顺序成功、Java 失败定位 PG-JAVA-001 且后续 Skipped、乱序/非法转移拒绝、自定义步骤与首步失败、构造参数校验）。

## 未完成 / 边界
- 未接入真实启动流程（Java 探测/参数/进程启动均未调用）；无事件流/持久化/JobCenter 关联；无 RuntimeRepair（只补缺失/损坏运行文件）与 `ArgumentList` 规则、running.json pid/startTime 对账；无 UI/渲染/实机/独立 QA。
