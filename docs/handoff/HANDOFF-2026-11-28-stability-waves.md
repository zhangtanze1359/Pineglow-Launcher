# HANDOFF · 稳定性两波实施记录（2026-11-28）

目标：让启动器各功能稳定使用。按 v1.0.10 任务清单与 v1.0.11+ 积压，分两波在隔离工作树实施；均未推送、未打 tag、未发 Release。

## Wave 1 · v1.0.10 用户反馈收口（分支 `wave1/v1010`，已合入 main）

| 提交 | 内容 |
|---|---|
| `79d9cfa` | N10-01/02/03：下载完成自动关联选中实例版本（`instanceId` 随请求下发、落盘）；下载页 2 秒轻轮询、活动任务结束补拉并刷新全局状态；应用既有冻结补丁 `docs/evidence/2026-11-27-n10-core/n10-download-launch-core.patch`，并规范化行尾 |
| `b68aa90` | N10-04：进度条流动动效（`@keyframes dl-progress-flow`）、完成态实色绿、`prefers-reduced-motion` 降级；下载页与主页队列均覆盖 |
| `01294d5` | N10-05：中英双语术语通俗化（新建实例→新建游戏配置、JRE/JDK→游戏运行环境/Java、外置登录→第三方皮肤站登录、快照→测试版（快照）、退出提示改写）；测试锚点 `ExitCode`/`实例副本`/`data-vfilter` 保留 |
| `975c14d` | N10-06b：3 档玩法预设卡 + 版本驱动的智能默认命名 + 重名去重 + 空名兜底 + 自动推荐内存/Java 摘要行 |
| `7748905` | 低风险样式收口：`.toast` `width: max-content`、`.download-retry-btn:hover` |
| `4299628` | 基线刷新（C# 1536 / 前端 525） |

**独立复验**：另一工作树 `wave1-verify` 以 `4299628` 跑 `node scripts/gates.cjs` → exit 0，1536/0/0、525/0/0、78 token、闭包通过，基线判定当前。**真机 EXE / 游戏启动冒烟未在无头环境执行，不作通过宣称。**

## Wave 2 · 稳定性深修（分支 `wave2/save-recovery`，已合入 main）

| 提交 | 内容 |
|---|---|
| `092d20e` | 存档恢复搬迁保护：`IsProtectedFailedRecord` 只看记录自身标记（`failed` + `OriginalPath==StoredPath`），不掺入旧路径是否属于当前根；`PurgeAsync` 对受保护记录抛错并原样保留数据与记录；`RestoreAsync` 接受受保护失败记录，按当前操作目录重锚定副本并独立做路径/指纹校验。4 项搬迁夹具纳入正式专项（原夹具来自 `docs/evidence/2026-11-25-architecture-independent`） |
| `a090daa` | 损坏 `config.json` 恢复时落盘，默认实例 ID 跨接口稳定；删实例在有关联存档时追加第二道确认 |
| `d928052` | PERF-02：分块导入改为逐块 `file.slice().arrayBuffer()`，峰值内存从整包降为单块 |
| `c3368a2` | `features.md` / `roadmap.md` 刷新至 2026-11-28 |
| `b5421e4` | 基线刷新（C# 1541 / 前端 525） |

**独立复验**：另一工作树 `wave2-verify` 以 `b5421e4` 跑四道门 → exit 0，1541/0/0、525/0/0、78 token、闭包通过，基线判定当前；8 处源码事实抽查全中。同样未做真机启动冒烟。

## 本波未强推的积压项（需独立周期按证据推进）

- **PERF-00**：发布形态 win-x64 单文件 EXE 的真机基线（需编排方授权与实机环境）。
- **PERF-01 / PERF-03**：首页状态关键路径缩短与 Three.js 延迟加载——前者需采样顺序对照，后者受 `ui-script-order` 契约约束，均需独立基线对照后再改。
- **完整新建实例向导**（N10-06c）：需扩展 `HandleCreateInstanceAsync` 与任务编排，改动面大。
- **OPEN-09**：旧 Key 风险已被编排方接受，仅在触发条件出现时重评。

## 边界

`FormalPhaseApproval = NOT_GRANTED`。本地合入 main 不等于发布批准；推送、打 tag、发 Release 仍需各自授权。
