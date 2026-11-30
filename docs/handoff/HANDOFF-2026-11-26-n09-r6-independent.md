# 松光启动器第六轮独立验收 · 2026-11-26

**FAIL，暂不放行。** 前两轮的指定漏报时序均已通过。新增反例在历史读取失败后出现：首次启动仍被放行，随后再次点击启动，成功重试的历史读取会把第一次尚未提示的秒退划入历史。独立前端断言失败，受控桌面复跑验证了实际请求顺序。正式阶段 `FormalPhaseApproval=NOT_GRANTED`。

## 输入与指纹

第 0 步主树原始输出（PowerShell，UTC+08）：

```text
D:\Projects\松光启动器
D:/Projects/松光启动器
49b371bb39806fdc6796abc42784e09ba2af8dce
```

- 在干净物理工作树 `D:/Projects/_worktrees/pineglow-n09-r6-independent` 验证并应用完整补丁，两个命令退出 0。补丁 90,481 字节、21 文件、不含 `packages.lock.json`，SHA-256 `8E371D5C33C8A876D2D42232D70F9C2B33A0E3A596FB757B8684058A7678B31B`。与打包树 19 文件逐字节一致，2 个新增测试文件统一换行后一致。相对 r5 只改变启动器前端和退出回归。独立构建也观察到还原依赖时重写锁文件，仅留在临时树。[源状态](../evidence/2026-11-26-n09-r6-independent/source-before.txt) · [干净树](../evidence/2026-11-26-n09-r6-independent/worktree-before.txt) · [应用记录](../evidence/2026-11-26-n09-r6-independent/applied.txt) · [两轮差异](../evidence/2026-11-26-n09-r6-independent/r5-r6-delta.txt) · [与打包树比较](../evidence/2026-11-26-n09-r6-independent/packaging-source-compare.txt) · [构建副作用](../evidence/2026-11-26-n09-r6-independent/post-build-source.txt)
- 冻结单文件与独立重建包均为 53,429,554 字节，SHA-256 `F694DE2E10D489539991AD70C868699D66F40C9516270CD73C43ABD2AB393112`，产品版本 `1.0.8+49b371bb39806fdc6796abc42784e09ba2af8dce`。独立发布构建命令退出 0，仅生成本地文件，未注入发行密钥。[冻结指纹](../evidence/2026-11-26-n09-r6-independent/fingerprints.txt) · [独立重建指纹与命令](../evidence/2026-11-26-n09-r6-independent/rebuild-meta.txt)

## 门槛与专项

命令在独立树执行，各记录含命令、工作目录、起止时间（UTC+08）和退出码。

| 验证 | 预期 | 实际 |
| --- | --- | --- |
| `node scripts/gates.cjs` | 四道门通过、前端清单双向匹配 | C# 1524、前端 518，均零失败零跳过。CSS 78 个设计变量通过，UI 资源闭包通过，退出 0。 |
| C# 定向 | 退出、15 秒阈值、清单边界通过 | 29/29，分别 3/3、5/5、21/21，零失败零跳过，退出 0。 |
| 前端退出专项 | 判定、去重、文案与两个既有时序通过 | 3/3，零失败零跳过，退出 0。含正常长会话静默、长会话非零码提示。 |
| 设置回归 | 读写与镜像失败重试通过 | 35/35，零失败零跳过，退出 0。设置脚本与 r3 逐字节一致。 |
| 原独立时序探针 | 两条都只提示一次 | 2/2，均恰好一次，退出 0。 |
| 新增独立探针 | 历史读取失败后，后续启动不得吞尚未提示的事件 | 0/1。期望 1 条提示，实际 0 条，退出 1。 |

[四门命令](../evidence/2026-11-26-n09-r6-independent/gates-meta.txt) · [四门原始输出](../evidence/2026-11-26-n09-r6-independent/gates-raw.txt) · [C# 专项命令](../evidence/2026-11-26-n09-r6-independent/csharp-focused-meta.txt) · [C# 专项结果](../evidence/2026-11-26-n09-r6-independent/csharp-focused.trx) · [专项分类](../evidence/2026-11-26-n09-r6-independent/csharp-focused-counts.txt) · [前端专项命令](../evidence/2026-11-26-n09-r6-independent/ui-focused-meta.txt) · [前端专项](../evidence/2026-11-26-n09-r6-independent/ui-focused-raw.txt) · [设置命令](../evidence/2026-11-26-n09-r6-independent/settings-meta.txt) · [设置结果](../evidence/2026-11-26-n09-r6-independent/settings-raw.txt) · [设置哈希](../evidence/2026-11-26-n09-r6-independent/hashes-probe-settings.txt) · [两条独立时序命令](../evidence/2026-11-26-n09-r6-independent/early-exit-order-meta.txt) · [两条独立时序原始结果](../evidence/2026-11-26-n09-r6-independent/early-exit-order-raw.txt) · [新增反例命令](../evidence/2026-11-26-n09-r6-independent/after-baseline-failure-meta.txt) · [新增反例原始结果](../evidence/2026-11-26-n09-r6-independent/after-baseline-failure-raw.txt)

## 桌面复验

真实 WebView2 界面运行冻结候选 EXE，使用 `--no-api` 连接隔离宿主的候选本地 API，QA 离线账号及本轮复制的游戏文件。五个宿主均断言只有一个实际 JVM、已清除运行登记、生产凭据调用 0，并退出 0。受控晚回送在延时前保留响应 PID，避免第四、五轮已观察到的进程对象释放干扰成功响应。自然与正常场景用撤回插桩后重建的宿主。[宿主](../evidence/2026-11-26-n09-r6-independent/N09R6DesktopHost.cs) · [指定场景插桩](../evidence/2026-11-26-n09-r6-independent/desktop-timing-seam.txt) · [无插桩重建](../evidence/2026-11-26-n09-r6-independent/desktop-build-natural-meta.txt)

1. **成功响应延后，PASS。** JVM 运行 39.14 ms、退出码 1，事件 19:39:25.782 登记，19:39:26.145 回送成功，相差约 362 ms（夹具按 400 ms 延时）。后续轮询读到事件 1 后停止。截图显示退出码、时长和本地诊断入口，随后提示消失。[回送时序](../evidence/2026-11-26-n09-r6-independent/desktop-controlled/launch-response.txt) · [退出轮询](../evidence/2026-11-26-n09-r6-independent/desktop-controlled/status-02.txt) · [提示截图](../evidence/2026-11-26-n09-r6-independent/desktop-controlled/notice.png) · [提示消失](../evidence/2026-11-26-n09-r6-independent/desktop-controlled/gone.png)
2. **初始化读取与首次启动重叠，PASS。** 点击时已有一条挂起读取，明确确认放行前无第二条状态请求、无启动请求。19:40:56.576 初始读取返回空历史，19:40:56.583 才收到启动请求。JVM 运行 30.61 ms、退出码 1，19:40:57.071 回送成功。观察轮询读到本次事件一次后停止，桌面提示出现并消失。前端独立探针对两种场景分别精确计数为 1。[等待期间点击](../evidence/2026-11-26-n09-r6-independent/desktop-overlap/click-held.png) · [未提前启动](../evidence/2026-11-26-n09-r6-independent/desktop-overlap/before-release.txt) · [首读时序](../evidence/2026-11-26-n09-r6-independent/desktop-overlap/status-01.txt) · [启动实际时间](../evidence/2026-11-26-n09-r6-independent/desktop-overlap/launch-request.txt) · [退出轮询](../evidence/2026-11-26-n09-r6-independent/desktop-overlap/status-02.txt) · [提示截图](../evidence/2026-11-26-n09-r6-independent/desktop-overlap/after-a.png) · [提示消失](../evidence/2026-11-26-n09-r6-independent/desktop-overlap/after-c.png)
3. **自然秒退和重启，PASS。** 真实 JVM 运行 24.66 ms、退出码 1。19:42:35.784 记录退出，19:42:39.179 附近及 19:42:47.084 附近截图均有提示，19:42:50.080 附近已消失，与 10 秒配置相符。保留隔离宿主的历史事件并关停重开候选窗口，未补报。[自然退出记录](../evidence/2026-11-26-n09-r6-independent/desktop-natural/jvm.txt) · [截图时刻](../evidence/2026-11-26-n09-r6-independent/desktop-natural/screenshot-times.txt) · [自然提示](../evidence/2026-11-26-n09-r6-independent/desktop-natural/notice.png) · [重启截图](../evidence/2026-11-26-n09-r6-independent/desktop-natural/restart-2.png)
4. **正常长会话，PASS。** 原版 1.21.1 进入 QA 单人世界，保存并正常退出，进程 78.12 秒、退出码 0，无异常退出提示。[进入世界](../evidence/2026-11-26-n09-r6-independent/desktop-normal/world.png) · [游戏原始日志](../evidence/2026-11-26-n09-r6-independent/desktop-normal/game.log) · [后端退出记录](../evidence/2026-11-26-n09-r6-independent/desktop-normal/jvm.txt) · [退出后界面](../evidence/2026-11-26-n09-r6-independent/desktop-normal/after-2.png)
5. **历史读取失败后再次启动，FAIL。** Node 只注入一次首读失败，第一次启动登记事件 1；第二次点击在第一轮轮询消费前读取事件 1，随后轮询两次仍读到事件 1，提示数为 0。桌面隔离端将初始读取以 503 完成，并暂缓第一次退出轮询的响应以固定顺序。真实 JVM 28.53 ms 退出、退出码 1。第二次点击后，19:47:30.279 历史重试先返回事件 1，19:47:30.298 第一次退出轮询才返回同一事件，19:47:32.302 再次轮询仍返回它。夹具在产生第二个 JVM 前拒绝第二次启动，保持唯一退出事件。截图仅记录点击、等待与结束状态，精确的零次提示判定取自独立前端断言及桌面仍继续轮询的证据。[可复跑断言](../evidence/2026-11-26-n09-r6-independent/after-baseline-failure.test.cjs) · [故障与顺序注入](../evidence/2026-11-26-n09-r6-independent/desktop-retry-timing-seam.txt) · [首读 503](../evidence/2026-11-26-n09-r6-independent/desktop-retry/status-01.txt) · [真实 JVM 退出](../evidence/2026-11-26-n09-r6-independent/desktop-retry/jvm.txt) · [第二次点击重读历史](../evidence/2026-11-26-n09-r6-independent/desktop-retry/status-03.txt) · [迟到的退出轮询](../evidence/2026-11-26-n09-r6-independent/desktop-retry/status-02.txt) · [仍在轮询同一事件](../evidence/2026-11-26-n09-r6-independent/desktop-retry/status-04.txt) · [结束截图](../evidence/2026-11-26-n09-r6-independent/desktop-retry/after-retry-settled.png)

## 根因与范围

`launcher.js` L2352–2366 在失败时清空共享承诺，但 L2268–2269 继续发起启动。下一次调用成功读取后仍可执行 L2358 的历史采纳。程序未记录「本会话已经发出启动」或本次事件归属，因此可以吞掉刚发生的本次会话退出。交接中提到的更早历史可能补报是另一条降级路径，本轮反例丢失的是本会话真实退出提示。返工需让首读失败后的恢复保留本会话事件，或由后端提供可关联的启动标识，再重跑三个场景。[返工流程](../evidence/2026-11-26-n09-r6-independent/返工与复验流程-2026-11-26.md) · [返工提示词](../evidence/2026-11-26-n09-r6-independent/PROMPT-2026-11-26-n09-baseline-failure.md)

完整 r6 单文件的生产 API、Fabric 实包与真实受影响用户实例未重跑。主树、打包树、执行树及历史证据只读。未提交、合入、推送、打标签、上线或发布。临时隔离树已清理，保留本轮证据。[主树核对](../evidence/2026-11-26-n09-r6-independent/source-after.txt) · [清理记录](../evidence/2026-11-26-n09-r6-independent/cleanup.txt)

RESULT: FAIL
