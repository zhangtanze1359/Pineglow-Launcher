# 松光启动器第四轮独立验收 · 2026-11-26

**FAIL，暂不放行。** 游戏若先于启动成功响应退出，前端会把本次退出当作历史事件静默采纳。自然秒退可以成功出提示，但同一个候选在上述时序下漏报。四道门和原专项均通过。正式阶段未批准，`FormalPhaseApproval=NOT_GRANTED`。

## 输入与命令

第 0 步原始输出（主树，PowerShell，UTC+08）：

```text
D:\Projects\松光启动器
D:/Projects/松光启动器
49b371bb39806fdc6796abc42784e09ba2af8dce
```

- 源目录 `D:/Projects/松光启动器`。通过 `git worktree add --detach` 从指定基线创建 `D:/Projects/_worktrees/pineglow-n09-r4-independent`。隔离树初始干净，`git apply --check` 与 `git apply` 退出 0。补丁 21 文件、83,299 字节，SHA-256 `50B2D239AE6C61CB6B77139715D2CB771CF6ACC0378A91EBB977F3B9C8C50655`。与打包树 19 文件逐字节一致，2 个新增测试文件归一化换行后一致。[源状态](../evidence/2026-11-26-n09-r4-independent/source-before.txt) · [独立树输入](../evidence/2026-11-26-n09-r4-independent/worktree-input.txt) · [补丁结果](../evidence/2026-11-26-n09-r4-independent/applied.txt) · [打包树对照](../evidence/2026-11-26-n09-r4-independent/package-source-compare.txt)
- 单文件候选及独立重建包均为 53,429,554 字节、SHA-256 `C8DF59B081F7BC02EBAF6EEF6A5C3FA1AAC6A97D2D15B7BAB68B7EFBBEEE48F8`，产品版本 `1.0.8+49b371bb39806fdc6796abc42784e09ba2af8dce`。独立 `dotnet publish` 退出 0，18:53:49–18:54:17，未向构建注入发行密钥。[原候选](../evidence/2026-11-26-n09-r4-independent/artifact.txt) · [重建命令与结果](../evidence/2026-11-26-n09-r4-independent/rebuild-meta.txt)

## 独立门槛及专项

以下命令均在独立隔离树执行。各元数据含实际完整命令、工作目录、开始结束时间及退出码。

| 验证 | 预期 | 实际 |
| --- | --- | --- |
| `node scripts/gates.cjs`，18:44:36–18:47:32 | 固定四门全过，清单双向一致 | C# 1524 通过、0 失败、0 跳过。前端 516 通过、0 失败、0 跳过。CSS 78 个设计变量通过，UI 资源闭包通过。退出 0。 |
| `dotnet test` 定向 | 原退出专项、15 秒边界、21 条清单边界全过 | 29/29，退出专项 3、严格阈值 5、清单 21，0 失败、0 跳过。退出 0。 |
| `node --test` 原前端退出专项和设置相关组 | 原前端退出专项仍过 | 33/33，包括退出专项 1，0 失败、0 跳过。退出 0。 |
| `node --test` 设置回归 | 设置读取、镜像失败后重试和弹窗交互不退化 | 35/35，0 失败、0 跳过。退出 0。与 r3 的 `ui/js/settings.js` 逐字节一致。两个前端定向组有重叠，计数不累加。 |
| `node --test early-exit-order.test.cjs` | 先记录本次退出、再收到启动成功时仍提示一次 | 0/1。观察轮询三次均得到事件 1，前端先更新基线为 1，此后跳过。实际只显示「已发出启动指令」。退出 1。 |

[四门命令](../evidence/2026-11-26-n09-r4-independent/gates-meta.txt) · [四门原始输出](../evidence/2026-11-26-n09-r4-independent/gates-raw.txt) · [C# 专项命令](../evidence/2026-11-26-n09-r4-independent/csharp-focused-meta.txt) · [C# 原始结果](../evidence/2026-11-26-n09-r4-independent/csharp-focused.trx) · [前端专项](../evidence/2026-11-26-n09-r4-independent/ui-focused-raw.txt) · [设置回归](../evidence/2026-11-26-n09-r4-independent/settings-focused-raw.txt) · [设置哈希](../evidence/2026-11-26-n09-r4-independent/settings-hash.txt) · [漏报断言](../evidence/2026-11-26-n09-r4-independent/early-exit-order-raw.txt)

## Windows 桌面取证

候选 EXE 的桌面壳以 `--no-api` 启动，实际界面由 WebView2 加载，按钮连接独立测试宿主中的候选本地 API、模拟配置、离线账号和复制的 QA 游戏目录。宿主结束时均断言生产凭据后端调用 0。受控时序轮只在独立树延后回送成功响应 400 ms，以固定事件顺序，候选前端脚本逐字节未改，仪器代码编译完成后已撤回，独立构建在撤回后完成。

1. **自然秒退正例。** 点击「开始游戏」，真实 Java 21 以退出码 1 退出，后端记录 26.01 ms，且清除运行态。18:48:20.547 记录退出，18:48:26.385、18:48:30.280 两张快照均显示「ExitCode 1，共运行 0 秒」及本地诊断入口，18:48:34.672 已消失。与首次轮询间隔 2 秒、提示停留 10 秒的代码设定相符。点击前后和重启后均未看到补报。[可见提示](../evidence/2026-11-26-n09-r4-independent/desktop-post-1.png) · [仍可见](../evidence/2026-11-26-n09-r4-independent/desktop-post-2.png) · [已消失](../evidence/2026-11-26-n09-r4-independent/desktop-post-3.png) · [重启截图](../evidence/2026-11-26-n09-r4-independent/desktop-restart.png) · [宿主原始时间线](../evidence/2026-11-26-n09-r4-independent/desktop-backend-trace.txt)
2. **受控时序反例。** 再次点击，真实 Java 21 在 22.10 ms 内退出，退出码 1，18:50:57.055 已记录事件 1，18:50:57.433 才发出启动成功 HTTP 200。响应后约 7.3、10.9、15.3 秒三帧均无退出提示。与可重复的前端断言一致。[点击现场](../evidence/2026-11-26-n09-r4-independent/desktop-delayed-click.png) · [漏报现场](../evidence/2026-11-26-n09-r4-independent/desktop-delayed-post-1.png) · [时序与退出码](../evidence/2026-11-26-n09-r4-independent/desktop-delayed-trace.txt) · [时序仪器变更](../evidence/2026-11-26-n09-r4-independent/desktop-delayed-instrumentation.txt)
3. **正常长会话。** 同一桌面壳点击启动原版 1.21.1，进入 QA 单人世界，保存回主菜单并正常退出，退出码 0，进程运行约 119.48 秒。退出后约 5.2 和 12.3 秒的启动器界面均无退出提示。[进世界](../evidence/2026-11-26-n09-r4-independent/desktop-normal-world.png) · [退出后](../evidence/2026-11-26-n09-r4-independent/desktop-normal-post-2.png) · [游戏原始日志](../evidence/2026-11-26-n09-r4-independent/desktop-normal-game.log) · [宿主时间线](../evidence/2026-11-26-n09-r4-independent/desktop-normal-trace.txt)

## 根因与放行边界

- 后端先安排退出监听，监听可先登记事件，再发送启动成功响应（`LocalApiService.Instances.Launch.cs` L156、L205）。前端在收到成功响应后调用 `startGameExitWatch`（`launcher.js` L2270），首次读到的事件号被静默纳入历史基线（L2342–2352），随后轮询按该基线去重（L2297–2304）。本次退出因此被过滤。原专项分别测试状态消费和历史采纳，未覆盖从启动入口开始的响应顺序。
- 必须在启动边界区分本次启动与历史退出。返工后独立重跑响应前退出、成功后退出、同一事件重复、正常长会话、长会话异常、启动器重启、设置和清单全组，重建并核对新候选指纹。
- 完整 r4 单文件的生产 API 未在独立 Windows 用户会话重跑。本轮用相同二进制桌面壳、候选后端测试宿主和原版样本验证。真实受影响用户实例、完整包 Fabric 进世界、Java 下载失败后重试的实机场景仍未独立复跑。r3 的实包证据保留其原验证范围。
- 主树产品、执行树、打包树和历史证据只读。未提交、合入、推送、打标签、上线或发布。本轮临时独立工作树及夹具已清理，复验材料保留在独立证据目录。[清理记录](../evidence/2026-11-26-n09-r4-independent/cleanup.txt)

RESULT: FAIL
