# HANDOFF · 性能与积压推进（2026-11-28）

目标：按 v1.0.11+ 积压继续推进性能项。所有改动在隔离验证后合入 main；未推送、未打 tag、未发 Release。

## 已落地

| 提交 | 内容 |
|---|---|
| `5eb1ebb` | **PERF-01**：`renderHome()` 不再 await `getStats()`；首页先用 0 渲染，统计到位后按导航代次就地更新两格，迟到响应丢弃；对缺少 `getStats` 的测试桩保持容忍（try/catch） |
| `4759940` | **PERF-03（低风险部分）**：`index.html` 中 `three.min.js` / `skin3d-core.js` / `skin3d.js` 加 `defer`，去掉 HTML 解析阻塞；脚本顺序契约与资源闭包保持通过 |
| `f274863` | 基线刷新（C# 1541 / 前端 525） |

PERF-02（分块导入逐块读取）已在上一波落地，本波在主工作区用原探针复核：`node docs/evidence/2026-11-25-performance-plan/inspect-ui.cjs` 从历史 exit 2 变为 **exit 0**，`bytesReadBeforeBegin = 0`、`fullFileRead = false`（18 MiB 成功样本与 25 MiB 拒绝样本均成立）。注意该探针位于未跟踪的 `docs/evidence/`，独立复验工作树里没有这份文件，因此探针数字属实施者本地复核，不作为独立证据。

## 验证

四道门在隔离工作树 `perf-verify` 以 `4759940` 跑 `node scripts/gates.cjs --baseline`：exit 0，**1541 / 0 / 0**、**525 / 0 / 0**、78 token、闭包通过，基线已刷新。独立 agent 在另一工作树 `perf-independent` 以 `f274863` 重跑并复跑 PERF-02 探针，结果见其回报。

## 未推进项与原因

- **PERF-00 真机基线**：需 Windows 发布形态单文件 EXE + WebView2 实机采样（EXE SHA、CPU/磁盘/DPI/电源、p50/p95），无头 agent 环境不具备；须编排方授权与实机执行。
- **PERF-03 完整懒加载**：本次只做 `defer`（去解析阻塞），未把 Three.js 移出首屏下载。完整方案需改 `ui-script-order` 契约与 skins 3D 初始化为异步加载，并以 WebView2 跟踪证据确认收益后再做，避免在稳定性收口期破坏皮肤页。
- **完整新建实例向导（N10-06c）**：需扩展 `HandleCreateInstanceAsync`（loader / 下载编排 / 独立目录 / 自定义内存）与多步前端，改动面与测试面大，应在独立周期做设计评审后实施。
- **OPEN-09**：旧 Key 风险已被编排方接受，仅触发条件出现时重评。

## 边界

`FormalPhaseApproval = NOT_GRANTED`。本地合入 main 不等于发布批准；推送、打 tag、发 Release 仍需各自授权。真机 EXE / 游戏启动 / WebView2 性能冒烟均未在无头环境执行，不作通过宣称。
