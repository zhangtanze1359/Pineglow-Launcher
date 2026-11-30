# 松光启动器 N09-09～11 独立验收回执

**技术结果：FAIL，暂不放行。** 独立复跑四门全部通过。N09-11 的坏清单仍可阻断有效官方版本列表，且切换镜像后界面误报失败。N09-09 已用独立实例确认原版及 Fabric 真正进入世界，用户受影响实例及其他启动失败场景仍缺现场证据。N09-10 下载页先显示、两区独立加载通过本轮覆盖，桌面的完整采样待补。  
**FormalPhaseApproval=NOT_GRANTED。** 本轮授权为本地复验。合入、提交、推送、标签及发布均未执行。

## 输入、工作目录与产物

- 源仓库为 D:/Projects/松光启动器，源与独立树 HEAD 均为 49b371bb39806fdc6796abc42784e09ba2af8dce。先核验执行交接、任务卡与补丁，独立应用补丁后只出现 13 个预期的产品和测试文件差异。补丁 SHA-256 为 282EE16153B0406A6F0D0ED918075A9FD61216E5F7ED2D3E86CC219DCCE8B6DE。正向应用检查、反向适用性检查及 git diff --check 均退出 0。 [源现场](../evidence/2026-11-26-n09-independent/source-before.txt) · [应用记录](../evidence/2026-11-26-n09-independent/candidate-apply.txt) · [终检与逐文件哈希](../evidence/2026-11-26-n09-independent/candidate-after.txt)
- 独立执行根为 D:/Projects/_worktrees/松光启动器/pineglow-n09-independent。首次按原简报由 Orca 创建，指定的平铺路径 D:/Projects/_worktrees/pineglow-n09-independent 是指向同一文件树的 Windows 目录联接。四门首跑使用了联接路径的临时目录，C# 有 35 条路径相关失败。将工作目录及临时目录切到物理路径后，同一候选全绿。后续沿用独立 Git 工作树和频道协作。 [创建记录](../evidence/2026-11-26-n09-independent/orca-create.json) · [目录联接](../evidence/2026-11-26-n09-independent/worktree-path.txt) · [首跑](../evidence/2026-11-26-n09-independent/gates-raw.txt)
- Windows x64 单文件自包含包位于独立树 .qa/win/Pineglow.Launcher.exe。文件版本 1.0.8.0，产品版本 1.0.8 加该基线哈希，体积 53,421,362 字节。SHA-256 为 06724CD3C77AC17D10CC709AF12407550AB7BA229CAFD73437689CBD315F6914。与交接中的产物哈希一致，本轮从冻结输入独立构建。构建未注入 CurseForge 发布密钥。 [产物记录](../evidence/2026-11-26-n09-independent/artifact.txt) · [构建原始日志](../evidence/2026-11-26-n09-independent/publish-raw.txt)
- Windows Sandbox 已禁用，未改系统功能。便携模式只隔离文件目录，默认产品凭据库仍使用 Windows 通用命名。实包以 --no-api 启动 WebView2，连接同机同补丁的隔离 HTTP 宿主，界面资源取该独立树。真实启动走候选生产路由，宿主注入内存配置、内存凭据和独立游戏目录。两次入世界证据所在探针均记录真实凭据调用次数 0。这覆盖真实桌面渲染与候选服务，默认发布包的凭据集成仍待在隔离 Windows 用户或虚拟机复验。 [隔离宿主探针](../evidence/2026-11-26-n09-independent/N09IndependentGameProbe.cs) · [原版入世界探针](../evidence/2026-11-26-n09-independent/N09IndependentVanillaWorldProbe.cs)

## 独立执行记录

时间为 2026-11-26 香港时间（UTC+08）。命令默认在上述物理目录运行，前端基线对照从同一 HEAD 归档 JS。个别前端初次对照把只对共享夹具生效的变量用于直读源码的夹具，产生 32/32 的无效基线结果。随后改用测试副本显式指向基线 JS，见有效的 6 项对照。

| 命令或场景 | 起始和耗时 | 预期与实际 | 原始记录 |
| --- | --- | --- | --- |
| node scripts/gates.cjs，联接入口和临时目录 | 00:30:24，118.24 秒 | 期望四门通过。C# 1479 通过、35 失败、0 跳过。前端 514 通过，其他两门通过。退出 1 | [命令](../evidence/2026-11-26-n09-independent/gates-meta.txt) · [原始结果](../evidence/2026-11-26-n09-independent/gates-raw.txt) |
| node scripts/gates.cjs，物理目录与物理临时目录 | 00:33:43，107.26 秒 | 四门全绿。C# 1514 通过，前端及双向清单 514 通过，均 0 失败、0 跳过。78 个 CSS 变量审计与 UI 资源闭包通过。退出 0 | [命令](../evidence/2026-11-26-n09-independent/gates-canonical-meta.txt) · [原始结果](../evidence/2026-11-26-n09-independent/gates-canonical-raw.txt) |
| node --test --test-name-pattern=N09 .qa/baseline-test.cjs，定向基线 JS | 00:32:07，3.35 秒 | 期望命中原问题。6 项中 1 通过、5 失败、0 跳过，退出 1 | [命令](../evidence/2026-11-26-n09-independent/ui-focused-meta.txt) · [原始结果](../evidence/2026-11-26-n09-independent/ui-baseline-targeted-raw.txt) |
| node --test ui/tests/current-version-errors.test.cjs，候选 | 00:31:27，3.34 秒 | 包括 6 项 N09 在内的 32 项通过，0 失败、0 跳过，退出 0 | [原始结果](../evidence/2026-11-26-n09-independent/ui-candidate-raw.txt) |
| node 下载延迟探针，基线与候选两组 | 00:33:00，两组各约 80.5 秒 | 版本、任务接口分别注入 10 秒。每个版本每种场景 20 次，分批并发 5。两组退出 0，完成 80 次。候选所有页面与快速分区低于 500 ms 的夹具阈值 | [命令](../evidence/2026-11-26-n09-independent/download-delay-meta.txt) · [基线样本](../evidence/2026-11-26-n09-independent/download-delay-baseline.ndjson) · [候选样本](../evidence/2026-11-26-n09-independent/download-delay-candidate.ndjson) |
| dotnet test … --filter N09IndependentProbe、JavaLocatorProcessTests.Prelaunch、DownloadSourceHttpMigrationTests.VersionList，含详细输出和 TRX | 00:35:41，43.78 秒 | 12 项，10 通过、2 失败、0 跳过，退出 1。两个失败是坏记录和空清单。此计数独立于四门 | [完整命令](../evidence/2026-11-26-n09-independent/csharp-focused-meta.txt) · [原始结果](../evidence/2026-11-26-n09-independent/csharp-focused-raw.txt) · [TRX](../evidence/2026-11-26-n09-independent/n09-focused.trx) |
| dotnet publish … -c Release -r win-x64 --self-contained，单文件 | 00:35:30，10.32 秒 | 独立 EXE 产出，退出 0 | [完整命令](../evidence/2026-11-26-n09-independent/publish-meta.txt) |
| Windows EXE --no-api，使用独立后端与本地故障代理 | 默认官方一次、镜像慢一次、两源断开一次 | 三项现场取证。镜像连接挂起后 12.001 秒转官方。两源拒绝时错误卡、重试按钮与本地版本 1.21.1 同屏，任务区仍可见 | [健康列表](../evidence/2026-11-26-n09-independent/windows-download-result.png) · [慢源中](../evidence/2026-11-26-n09-independent/windows-download-slow-pending.png) · [回退结果](../evidence/2026-11-26-n09-independent/windows-download-slow-result.png) · [离线结果](../evidence/2026-11-26-n09-independent/windows-download-offline-result.png) · [代理原始日志（UTC）](../evidence/2026-11-26-n09-independent/proxy-raw.txt) |
| dotnet test … N09IndependentGameProbe，续用隔离资产 | 00:45:09，156.07 秒 | 1 通过、0 失败、0 跳过，退出 0。缺 Java 时预检报告需 Java 21，实际启动自动补齐 Temurin 21.0.13.1。原版到主菜单。Fabric Loader 0.20.1 进入 1.21.1 世界。探针在 65 秒上限主动结束进程，退出 -1 | [命令](../evidence/2026-11-26-n09-independent/game-resume-meta.txt) · [启动过程](../evidence/2026-11-26-n09-independent/game-resume-journey.txt) · [Fabric 游戏日志](../evidence/2026-11-26-n09-independent/qa-fabric-latest.log) · [Java 版本与哈希](../evidence/2026-11-26-n09-independent/java-version.txt) |
| dotnet test … N09IndependentVanillaWorldProbe，用本轮单人世界副本快速进入原版 | 12:52:58，43.01 秒 | 1 通过、0 失败、0 跳过，退出 0。预检报告无需安装 Java，实际进入单人世界。测试窗口关闭后游戏正常退出 0 | [命令](../evidence/2026-11-26-n09-independent/vanilla-world-meta.txt) · [启动过程](../evidence/2026-11-26-n09-independent/vanilla-world-journey.txt) · [游戏日志](../evidence/2026-11-26-n09-independent/qa-vanilla-world-latest.log) · [世界画面](../evidence/2026-11-26-n09-independent/vanilla-in-world.png) |

游戏取证第一次在并发记录日志时因夹具文件共享冲突中止，第二次达到夹具五分钟上限并保留已下载资源，第三次复用资源完成启动。另一次尝试从文件执行未签名的本地 PowerShell 脚本被系统执行策略拦截，未改策略。续跑直接调用已编译的原有 dotnet 测试入口。 [PowerShell 拒绝记录](../evidence/2026-11-26-n09-independent/powershell-policy-block.txt) · [夹具首次日志](../evidence/2026-11-26-n09-independent/game-first-journey.txt) · [资源超时原始日志](../evidence/2026-11-26-n09-independent/game-retry-raw.txt)

## 逐项结论

### N09-09 · 已覆盖关键路径，现场证据待补

- Windows 缺版本时出现硬阻断和“去安装版本”，确认入口进入下载页。受控用例验证已有兼容 Java、无效路径、主版本不兼容以及结构化去设置动作。预检阶段按钮即时忙碌、重复点击约束由前端夹具覆盖。 [实包预检截图](../evidence/2026-11-26-n09-independent/windows-prelaunch-result.png)
- 真实原版与合成 Fabric 都有候选生产路由、实际 Java 进程和单人世界加入日志。Fabric 是代表性加载器，受影响的用户实例版本、加载器和模组信息尚未提供。仍缺同型实例以及失败现场的脱敏日志、原版发布包对照、独立的 Java 安装失败后再试和自然秒退的界面及退出码。
- 任务卡要求真实 Windows 发布形态从用户启动路径进入游戏。本轮宿主使用了测试配置接缝，完整默认实包仍需隔离凭据的 Windows 验收环境。

### N09-10 · 已测路径通过，完整桌面覆盖待补

- Windows 验证预检入口与下载侧栏。慢源时页面与任务区先出现，官方回退后版本区更新。受控测试验证两个分区都能独立响应、分别重试，以及切页后丢弃陈旧响应。现场离线时显示本地版本与重试入口。桌面直达、真实点击重试到恢复、基线与候选各至少 20 次的冷/热桌面对照以及真实运行的非空下载队列证据待补。
- 10 秒受控延迟数据来自 Node DOM 夹具。版本接口慢时，页面 p50/p95 从 10009.49/10013.59 ms 变为 0.82/4.36 ms，任务区变为 6.73/16.19 ms。任务接口慢时，页面从 10007.21/10016.02 ms 变为 0.86/1.23 ms，版本区变为 6.53/8.29 ms。慢分区本身仍约 10 秒。真实 WebView2 只做了现场抽样，完整 p50/p95 待补。

### N09-11 · FAIL

1. 镜像 HTTP 200 返回缺失 versions 或 versions 类型错误时会尝试官方源。返回 {"versions":[{}]} 时，版本循环跳过缺少 id 的唯一记录，随后将空数组作为成功结果返回。探针确认只调用了镜像，官方源没有被尝试，用户会看到成功空态。真实空数组也表现相同，下一轮应明确是否把空清单按源故障处理。 [候选源码 40–76 行](<D:/Projects/_worktrees/松光启动器/pineglow-n09-independent/dev/PineglowLauncher/Pineglow.Launcher.Services/MinecraftDownloader.cs:40>) · [失败断言](../evidence/2026-11-26-n09-independent/csharp-focused-raw.txt)
2. Windows 现场选择 BMCLAPI 后，界面显示“切换下载源失败：invalidate is not defined”，设置按钮仍显示官方源，随后的请求已按 BMCLAPI→官方顺序发出。设置模块成功分支调用了未定义的名字，同一模块已注入的函数名称为 _invalidate。此文件与基线无差异，本轮在候选窗口实测确认。 [设置源码](<D:/Projects/_worktrees/松光启动器/pineglow-n09-independent/ui/js/settings.js:118>) · [误报截图](../evidence/2026-11-26-n09-independent/windows-download-slow-pending.png) · [实际源顺序](../evidence/2026-11-26-n09-independent/proxy-raw.txt)
3. 受控后端测得镜像挂起时约 12.001 秒回退成功、双源挂起约 24.002 秒失败，均在 30 秒总预算内。Windows 抽样确认真实网络连接按计划回退并可展示离线错误。无真实 WebView2 的同机两包各 20 次对照，以及坏清单在真实 WebView2 的注入证据。

修改范围记录在独立树与本轮证据。保留独立工作树、目录联接、构建产物、运行日志、隔离游戏资源及样本世界用于重验。下一步按 [返工流程](../evidence/2026-11-26-n09-independent/返工与补证流程-2026-11-26.md) 处理两个已证实缺口，再补桌面对照和用户同型实例。 [可复制交接提示词](../evidence/2026-11-26-n09-independent/PROMPT-2026-11-26-n09-remediation.md)

RESULT: FAIL
