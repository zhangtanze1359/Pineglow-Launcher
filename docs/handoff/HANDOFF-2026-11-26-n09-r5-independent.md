# 松光启动器第五轮独立验收 · 2026-11-26

**FAIL，暂不放行。** 第四轮的原始漏报时序已转绿。独立 Node 和真实 WebView2 都证明，初始化状态读取与首次启动重叠时，同一个秒退仍会漏报。四道门与原专项均通过。正式阶段 `FormalPhaseApproval=NOT_GRANTED`。

## 冻结输入

第 0 步主树原始输出（PowerShell，UTC+08）：

```text
D:\Projects\松光启动器
D:/Projects/松光启动器
49b371bb39806fdc6796abc42784e09ba2af8dce
```

- 从该基线另建干净工作树 `D:/Projects/_worktrees/pineglow-n09-r5-independent`，`git apply --check` 和 `git apply` 退出 0。补丁 88,032 字节，21 个文件，SHA-256 `2FEC3DA70D9F1CA2140E28B3DCCC54252B24FEC2270761BFEBBC7E97637014DC`。与打包树 19 个文件逐字节一致，2 个新增测试归一化换行后一致。r4→r5 只变更 `ui/js/launcher.js` 和 `ui/tests/game-exit-notice.test.cjs`。锁文件不在补丁内，独立构建也观察到 restore 重写隔离树锁文件。[主树输入](../evidence/2026-11-26-n09-r5-independent/source-before.txt) · [干净基线](../evidence/2026-11-26-n09-r5-independent/worktree-before.txt) · [补丁应用](../evidence/2026-11-26-n09-r5-independent/applied.txt) · [轮次差异](../evidence/2026-11-26-n09-r5-independent/r4-r5-delta.txt) · [打包树对照](../evidence/2026-11-26-n09-r5-independent/packaging-source-compare.txt) · [构建后源码状态](../evidence/2026-11-26-n09-r5-independent/post-build-source.txt)
- 冻结候选与独立重建包均为 53,429,554 字节，SHA-256 `EAB3DE348E07388290A2F94EA2A18C2E85699E0206DBB20DEF9548FE6F1A9417`，产品版本 `1.0.8+49b371bb39806fdc6796abc42784e09ba2af8dce`。独立 `dotnet publish` 退出 0，无发行密钥注入。[候选指纹](../evidence/2026-11-26-n09-r5-independent/fingerprints.txt) · [独立构建命令、时间与指纹](../evidence/2026-11-26-n09-r5-independent/rebuild-meta.txt)

## 门槛和定向复验

各命令在独立工作树执行。元数据记录完整命令、工作目录、起止时间及退出码。

| 验证 | 预期 | 实际 |
| --- | --- | --- |
| `node scripts/gates.cjs` | 固定四门与清单双向一致 | C# 1524、前端 **517**，均 0 失败 0 跳过。CSS 78 个设计变量和 UI 资源闭包均通过，退出 0。交接中的 516 少记了新增回归 1 条。 |
| `dotnet test` 定向 | 后端退出、阈值、清单边界全过 | 29/29，分别为 3/3、5/5、21/21，0 失败 0 跳过，退出 0。 |
| 前端退出专项 | 原有行为与候选回归全过 | 2/2，0 失败 0 跳过，退出 0。 |
| 设置回归 | 设置界面及镜像失败重试正常 | 35/35，0 失败 0 跳过，退出 0。设置脚本与第三轮 SHA-256 一致。 |
| 独立 `early-exit-order-r5.test.cjs` | 原始时序、重叠时序均只显示一条退出提示 | 原始 1/1，实际只显示一条。新增重叠反例 0/1，提示数应为 1、实为 0。合计 1 通过 1 失败 0 跳过，退出 1。 |

[四门命令](../evidence/2026-11-26-n09-r5-independent/gates-meta.txt) · [四门原始输出](../evidence/2026-11-26-n09-r5-independent/gates-raw.txt) · [C# 专项命令](../evidence/2026-11-26-n09-r5-independent/csharp-focused-meta.txt) · [C# 专项结果](../evidence/2026-11-26-n09-r5-independent/csharp-focused.trx) · [专项分类](../evidence/2026-11-26-n09-r5-independent/csharp-focused-counts.txt) · [前端退出专项](../evidence/2026-11-26-n09-r5-independent/ui-focused-raw.txt) · [设置回归](../evidence/2026-11-26-n09-r5-independent/settings-raw.txt) · [设置哈希](../evidence/2026-11-26-n09-r5-independent/settings-hash.txt) · [独立探针命令](../evidence/2026-11-26-n09-r5-independent/early-exit-order-meta.txt) · [独立探针结果](../evidence/2026-11-26-n09-r5-independent/early-exit-order-raw.txt)

## WebView2 证据

四个场景均点击冻结候选 EXE 的实际 WebView2 界面。EXE 以 `--no-api` 运行，界面连接隔离宿主中的候选本地 API，使用复制的 QA 游戏目录和离线账号。每个宿主确认一次启动、运行登记清除、生产凭据调用 0。宿主通过只证明夹具和 JVM 行为，页面结果按截图与事件顺序判定。自然和正常用例使用撤回时序变更后重新编译的宿主。[测试宿主](../evidence/2026-11-26-n09-r5-independent/N09R5DesktopHost.cs) · [受控时序变更](../evidence/2026-11-26-n09-r5-independent/desktop-timing-seam.txt) · [撤回变更后的重建](../evidence/2026-11-26-n09-r5-independent/natural-build-meta.txt)

- **原受控漏报复现通过。** JVM 25.43 ms、退出码 1。19:16:45.449 登记，19:16:45.825 回送成功，约晚 376 ms。19:16:47.831 首次观察读到事件 1。19:16:48.753 与 19:16:56.752 可见退出码、运行时长和本地诊断入口，19:16:59.247 已消失。[响应时序](../evidence/2026-11-26-n09-r5-independent/desktop-controlled/launch-response.txt) · [首次轮询](../evidence/2026-11-26-n09-r5-independent/desktop-controlled/status-02.txt) · [提示截图](../evidence/2026-11-26-n09-r5-independent/desktop-controlled/notice.png) · [仍可见](../evidence/2026-11-26-n09-r5-independent/desktop-controlled/still-visible.png) · [已消失](../evidence/2026-11-26-n09-r5-independent/desktop-controlled/gone.png)
- **重叠反例确认为 FAIL。** 19:18:49.876 初始化读取悬置。19:19:28.681 首次启动前发起的第二次读取取得空历史后放行启动。19:19:28.787 真实 JVM 以退出码 1 退出，运行 21.78 ms。19:19:28.802 初始化读取才取到事件 1，19:19:29.166 回送启动成功。19:19:31.171 起，连续轮询仍读到事件 1，响应后约 2.6、7.4、12.2、18.0 秒的截图均无退出提示。与 Node 中仅延后初始读取 150 ms 的可重复时序一致。[迟到的初始化读取](../evidence/2026-11-26-n09-r5-independent/desktop-overlap/status-01.txt) · [首次启动前的第二次读取](../evidence/2026-11-26-n09-r5-independent/desktop-overlap/status-02.txt) · [回送时序](../evidence/2026-11-26-n09-r5-independent/desktop-overlap/launch-response.txt) · [后续轮询](../evidence/2026-11-26-n09-r5-independent/desktop-overlap/status-03.txt) · [漏报截图](../evidence/2026-11-26-n09-r5-independent/desktop-overlap/after-23s.png) · [快照时间](../evidence/2026-11-26-n09-r5-independent/desktop-overlap/screenshot-times.txt)
- **自然秒退及重启通过。** 真实 JVM 23.89 ms、退出码 1。19:20:50.541 记录退出，19:20:54.045 和 19:21:01.859 仍见提示，19:21:04.768 已消失，与约 10 秒停留一致。关闭并重开候选壳时保留宿主的历史退出事件，重启两张快照均未补报。[退出时间线](../evidence/2026-11-26-n09-r5-independent/desktop-natural/jvm.txt) · [提示截图](../evidence/2026-11-26-n09-r5-independent/desktop-natural/notice.png) · [仍可见](../evidence/2026-11-26-n09-r5-independent/desktop-natural/still-visible.png) · [已消失](../evidence/2026-11-26-n09-r5-independent/desktop-natural/gone.png) · [重启截图](../evidence/2026-11-26-n09-r5-independent/desktop-natural/restart-2.png)
- **正常长会话通过。** 原版 1.21.1 真实进入 QA 单人世界，保存后正常结束。进程 74.46 秒、退出码 0，后端判定无需提示。退出后约 5.4、12.0 秒界面均静默。[进入世界](../evidence/2026-11-26-n09-r5-independent/desktop-normal/world.png) · [正常退出界面](../evidence/2026-11-26-n09-r5-independent/desktop-normal/after-2.png) · [退出时间线](../evidence/2026-11-26-n09-r5-independent/desktop-normal/jvm.txt) · [游戏日志](../evidence/2026-11-26-n09-r5-independent/desktop-normal/game.log)

首个受控桌面夹具在延时后才读 `Process.Id`，此时进程对象已释放，未能得到目标成功响应。保留首跑现场。随后夹具在延时前保留响应 PID，并单独记录延时后按原写法读取会抛出 `InvalidOperationException`，确保上述两次受控用例检验的是收到成功响应的前端时序。此现象由受控延时触发，未经未插桩生产 API 的高负载复现。[首跑响应前记录](../evidence/2026-11-26-n09-r5-independent/desktop-controlled-attempt/launch-response.txt) · [进程对象对照](../evidence/2026-11-26-n09-r5-independent/desktop-controlled/launch-response.txt)

## 根因与边界

- `launcher.js` L2874 从初始化发起读取，L2268 又在启动前调用。L2353 只检查是否已经采纳，未共享正在进行的请求。两次读取能同时进入，第二次先完成后，第一次仍可在 L2358 把本次退出纳入历史基线，后续轮询按已见事件跳过。需合并在途读取或按启动标识归属，保留历史去重，再复验原始和重叠两条时序。[返工流程](../evidence/2026-11-26-n09-r5-independent/返工与复验流程-2026-11-26.md) · [执行提示词](../evidence/2026-11-26-n09-r5-independent/PROMPT-2026-11-26-n09-init-exit-order.md)
- 完整 r5 单文件的生产 API、真实受影响用户实例和 Fabric 实包进世界未重跑。主树、打包树、执行树及历史材料只读。未提交、合入、推送、打标签、上线或发布。本轮临时工作树与夹具清理，原始证据保留。[清理记录](../evidence/2026-11-26-n09-r5-independent/cleanup.txt) · [主树核对](../evidence/2026-11-26-n09-r5-independent/source-after.txt)

RESULT: FAIL
