# 启动失败与下载页反馈核查

2026-11-25（香港时间 UTC+08）。主线 `49b371bb39806fdc6796abc42784e09ba2af8dce`，夹具取自发布标签 `v1.0.8@1713c9e4153ea16ef5a0e3d7c2a929ba48417e0f`。标签到主线只变更发布工作流和发布记录。

## 下载页点不开或打开慢

**已复现。** 导航先隐藏所有视图，下载模块必须等版本列表和任务列表都返回，目标页面才显示。两轮分别挂起版本接口和任务接口，首页与下载页均同时隐藏，释放后恢复显示。版本源受控失败时，最终会展示错误、本地版本和已有任务，但在慢请求返回前看不到。 [导航](../../../ui/js/launcher.js#L2013) · [下载模块](../../../ui/js/downloads.js#L120) · [复跑](probe-output.txt)

**后端读到的耗时点。** 客户端先读本地版本再读远端。后端给远端 30 秒总预算、依序尝试来源，并在成功后再次枚举本地版本。任务端点读取队列快照，筛选和重试会触发整体刷新。具体哪段慢须实测。10 月历史实包的远端接口曾耗时约 14 秒、27 秒、30 秒（超时），与本次用户环境的耗时无直接对应。下载中心的 Minecraft 版本源与启动器自身更新的 Gitee/GitHub 清单属于两条链路。 [客户端](../../../ui/js/api.js#L519) · [后端](../../../dev/PineglowLauncher/Pineglow.Launcher.Services/LocalApiService.Downloads.cs#L34) · [旧实包记录](../../release-remediation-evidence-2026-10-05/run-20261005-2340-uipages/R06-ui-downloads-timeout-finding.md)

## 游戏启动失败

**已复现的前端行为。** 点击后先调用预检，挂起期间没有按钮启动动画，尚未发实际启动请求。注入带 `java.resolve-failed` 和 `select-java` 的失败响应时，会出现错误且拦截启动，但无修复按钮。API 包装器丢弃 `issues` 字段，UI 只能从旧数组还原文案。相同夹具改成预检成功后，仅派发一次 launch 请求。 [API 包装](../../../ui/js/api.js#L862) · [按钮](../../../ui/js/launcher.js#L2119) · [复跑](probe-output.txt)

**源码事实。** 预检与实际启动共用 Java 解析器。实例/全局手动路径会优先直接返回，这段预检只验证其文件存在。没有兼容 Java 时，预检本身会等待自动安装，安装出错会成为预检硬错误。先用同一实例切换有效、缺失和失效 Java 路径，再按预检、下载、登录、进程启动和退出阶段定位。已有 launch 成功响应时，仍要读实际 Java 主版本、版本和加载器继承、缺失组件及 JVM 首段错误和退出码。相关账户权限应保持原语义。 [后端预检](../../../dev/PineglowLauncher/Pineglow.Launcher.Services/LocalApiService.Instances.Import.cs#L191) · [Java 解析](../../../dev/PineglowLauncher/Pineglow.Launcher.Services/LocalApiService.Instances.Launch.cs#L260)

**现场未确认。** 用户实例与日志未随反馈提供。复验可采集对应时段的脱敏启动器日志、游戏 `latest.log` 或崩溃摘要、游戏/加载器版本、Java 主版本和账号模式。剔除令牌、密码、账号标识及个人路径。未做 Windows 实包测试或真实 Java 安装。

## 复现方法

用 `git archive --format=tar --output=<隔离目录>/ui.tar v1.0.8 ui/js ui/tests/helpers ui/tests/current-version-errors.test.cjs` 冻结前端输入并解包，在隔离目录运行 `node <证据目录>/probe.cjs <隔离目录>`。修正后的两轮各 5 个观测，退出 0。断言用于固定旧版问题表现。初跑的修复按钮断言失败，复查源码后改为独立检查错误文案存在和修复动作缺失。 [脚本](probe.cjs) · [初跑](probe-initial.txt) · [两轮复跑](probe-output.txt) · [主线现场](source-before.txt)
