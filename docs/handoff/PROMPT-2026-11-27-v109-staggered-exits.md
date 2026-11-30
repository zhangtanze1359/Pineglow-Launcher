# v1.0.9 跨轮询退出漏报返工提示词

在团队确认修复方案后接手实施。产品目标是两个已成功启动的游戏跨两次状态查询退出时，启动器仍按退出事件分别通知。以 `D:/Projects/松光启动器/docs/evidence/2026-11-26-n09-r8-recovered/n09-start-download-r8-v109.patch` 为冻结输入，SHA-256 `8D1D94FB5EE7DCEFCC865509848597D0674461DD3904E1E80761C3915AB02C8D`，应用于基线 `49b371bb39806fdc6796abc42784e09ba2af8dce`。禁止修改主工作树、其他成员工作树、冻结证据和真实用户配置。实施限你自己的 `D:/Projects/_worktrees/` 工作树。取证放项目 `docs/evidence/` 下单独目录。发布动作由既定发布负责人执行。

审阅 `ui/js/launcher.js` 的 `gameExitTick()`、`startGameExitWatch()` 和退出提示队列，以及 C# 状态接口、运行实例注册表。先运行 `node 'D:/Projects/松光启动器/docs/evidence/2026-11-27-v109-architecture/probe-staggered-exits.cjs'`。预期旧候选退出 1，启动 A 和 B 都成功，A 的退出码 11 显示，B 的退出码 22 缺失，且 A 后不再安排查询。夹具装载生产前端脚本，通过受控计时器按序推进。不得在 A、B 退出之间手工调用生产 `gameExitTick()` 代替调度，因为这样会掩盖根因。

按确认的最小方案修复，保留批次读取和去重。新测试至少同时覆盖跨轮询两次异常退出、A 正常退出后 B 异常、原有的同批两次异常，并检查每个应提示事件恰好一次、无需第三次启动才能读取 B。覆盖紧接着再次启动同一实例、查询失败恢复、在途查询与新启动重叠，并核对无历史补报及 15 秒阈值。运行专项、`node scripts/gates.cjs` 和 `node scripts/check-release-consistency.cjs`。记录 RED 到 GREEN、命令、工作目录、时间、退出码、测试数、补丁与候选指纹。交新的冻结补丁及候选给测试与架构独立审查。通过前停在发布门前。
