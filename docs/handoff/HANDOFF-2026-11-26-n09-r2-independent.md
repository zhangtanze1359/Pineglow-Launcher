# 松光启动器 N09-09～11 第二轮独立验收回执

**技术结论：FAIL，暂不放行。** N09-11 的设置切换误报已修复。清单回退已覆盖上轮发现的缺 id 对象，本轮仍发现一个阻断边界：一个数组中同时存在有效版本对象与非对象项时，候选丢弃整个主源结果，违反混合记录须保留有效值的验收要求。项目四门均通过。  
**FormalPhaseApproval=NOT_GRANTED。** 本轮仅做本地独立复验。提交、合入、推送、标签、线上修改与发布均待另行批准。

## 冻结输入与执行现场

- 源仓库 D:/Projects/松光启动器，基线及独立树 HEAD 均为 49b371bb39806fdc6796abc42784e09ba2af8dce。物理工作目录 D:/Projects/_worktrees/pineglow-n09-r2-independent，Git detached HEAD，不是目录联接。源仓库执行 git -c core.longpaths=true -c core.hooksPath=NUL worktree add --detach 指定目录 指定基线。PowerShell 将 Git 的准备提示误作错误中止封装，后续先核验实际工作树已创建、HEAD 正确且状态干净，再应用补丁。封装未保留创建命令的原生退出码。 [源现场](../evidence/2026-11-26-n09-r2-independent/source-before.txt) · [独立树现场](../evidence/2026-11-26-n09-r2-independent/isolated-before.txt) · [末次状态](../evidence/2026-11-26-n09-r2-independent/final-state.txt)
- 完整补丁 n09-start-download-r2.patch，SHA-256 8F6272FAE9BAE9D707B26A03EB042DFCBC7DD4ED573FBC155AF6F99EFF24C606。15 个变更文件。git apply --check、git apply、git apply -R --check 和 git diff --check 均退出 0。 [应用及范围](../evidence/2026-11-26-n09-r2-independent/apply.txt)
- Windows x64 单文件独立构建为 .qa/win/Pineglow.Launcher.exe，53,421,362 字节。内嵌产品版本 1.0.8 加基线 SHA，未改为计划发布号。SHA-256 B63CD7D559CC793F3B0186531257628395B4017A876415DB35EE1EF2F3EE4AEE，与交接哈希相同。构建未注入 CurseForge 发布密钥。 [产物记录](../evidence/2026-11-26-n09-r2-independent/artifact.txt) · [原始构建](../evidence/2026-11-26-n09-r2-independent/publish-raw.txt)

## 返工一 · 坏清单与混合记录

| 边界 | 独立实测 | 技术结果 |
| --- | --- | --- |
| 顶层缺 versions 或 versions 类型错误 | 按 BMCLAPI→官方顺序返回官方版本 | 通过 |
| versions 非空，但没有有效字符串 id | 缺 id、空白、null、数字、布尔、数组、对象等均不产生伪版本。全坏时回退官方 | 通过 |
| 对象记录混合 | 保留两个有效 id，并保持原顺序，未访问官方源 | 通过 |
| 合法空数组 | 返回空集合，未访问官方源。前端既有真空与错误态回归通过 | 通过 |
| 非对象和有效版本对象混在同一个数组 | [null, 有效对象] 以及 [有效对象, 字符串, 数字] 两组分别丢弃主源有效值，均访问官方并返回官方结果 | **失败** |

原因定位到 MinecraftDownloader 对数组元素的类型判断。只要遇到一个非对象元素就抛出 JsonException，外层将整份主源响应判为失败。有效项即使已加入临时结果也会丢失。全坏源仍须回退，合法空数组仍须保留空态。 [候选源码](<D:/Projects/_worktrees/pineglow-n09-r2-independent/dev/PineglowLauncher/Pineglow.Launcher.Services/MinecraftDownloader.cs:64>) · [独立探针](../evidence/2026-11-26-n09-r2-independent/N09R2IndependentProbe.cs) · [失败原始记录](../evidence/2026-11-26-n09-r2-independent/focused-raw.txt)

## 返工二 · 下载源切换

**通过。** Windows 实际 WebView2 窗口选择 BMCLAPI，第一次注入隔离配置写盘失败，文件保持 official，弹窗可继续操作。点击同一选项重试后，窗口显示“当前：BMCLAPI”与“已切换下载源：BMCLAPI”，重新打开弹窗勾选 BMCLAPI，文件读回 bmclapi、useMirror=true。只收到两次保存请求，真实凭据调用次数为 0。前端独立夹具分别延迟保存成功、保存失败，验证另一业务弹窗的内容、可见性和导航代际保持一致，重复提交被抑制，响应后可再次开选择器。 [成功截图](../evidence/2026-11-26-n09-r2-independent/win-retry-success.png) · [勾选读回](../evidence/2026-11-26-n09-r2-independent/win-selection-readback.png) · [保存原始记录](../evidence/2026-11-26-n09-r2-independent/desktop-trace.txt) · [配置读回](../evidence/2026-11-26-n09-r2-independent/desktop-config-readback.txt) · [前端原始结果](../evidence/2026-11-26-n09-r2-independent/ui-raw.txt)

为隔离共用的 Windows 凭据库，EXE 用 --no-api 启动窗口，连接同一补丁编译的生产路由测试宿主。宿主从独立树加载候选 UI，以可控文件存储替换配置后端并隔离凭据。迟到响应为受控前端测试。完整默认 EXE 的凭据与持久化集成需要独立 Windows 用户或虚拟机。 [桌面宿主](../evidence/2026-11-26-n09-r2-independent/N09R2DesktopHost.cs)

## 命令与原始计数

以下为 2026-11-26 香港时间 UTC+08，测试及构建命令工作目录均为 D:/Projects/_worktrees/pineglow-n09-r2-independent。完整参数、时间戳和退出码见各命令记录。

| 命令 | 起点、耗时 | 通过 / 失败 / 跳过，退出码 | 原始证据 |
| --- | --- | --- | --- |
| node scripts/gates.cjs | 13:07:19，111.15 秒 | C# 1518/0/0，前端及双向清单 515/0/0，78 个 CSS 变量和 UI 资源闭包通过。退出 0 | [命令](../evidence/2026-11-26-n09-r2-independent/gates-meta.txt) · [原始日志](../evidence/2026-11-26-n09-r2-independent/gates-raw.txt) |
| dotnet test … --filter N09R2IndependentProbe 与 DownloadSourceHttpMigrationTests.VersionList | 13:09:45，6.02 秒 | 12/2/0。候选原有 6 项全过，独立 8 项中 6 过 2 败。退出 1 | [命令](../evidence/2026-11-26-n09-r2-independent/focused-meta.txt) · [TRX](../evidence/2026-11-26-n09-r2-independent/focused.trx) |
| node --test 独立设置探针、feature-state-regression.test.cjs | 13:08:38，0.34 秒 | 18/0/0。退出 0 | [命令](../evidence/2026-11-26-n09-r2-independent/ui-meta.txt) · [原始日志](../evidence/2026-11-26-n09-r2-independent/ui-raw.txt) |
| dotnet publish … -r win-x64 --self-contained | 13:09:11，8.13 秒 | 构建 1 个本地候选。退出 0 | [命令](../evidence/2026-11-26-n09-r2-independent/publish-meta.txt) |
| dotnet test … --filter N09R2DesktopHost，配合 EXE --no-api | 13:09:51，94.57 秒（含窗口操作） | 1/0/0。退出 0 | [命令](../evidence/2026-11-26-n09-r2-independent/desktop-meta.txt) · [原始日志](../evidence/2026-11-26-n09-r2-independent/desktop-raw.txt) · [TRX](../evidence/2026-11-26-n09-r2-independent/desktop.trx) |

## 上轮进世界证据与现场缺项

重新核对第一轮原始游戏日志：Fabric Loader 0.20.1／Minecraft 1.21.1 在 00:47:28 加入单人世界，原版 1.21.1 在 12:53:21 加入单人世界。比对第一轮 13 个文件的哈希，11 个一致，MinecraftDownloader.cs 和对应 C# 测试有差异。另新增修改 settings.js 及相应测试。启动、预检和 Java 运行时实现与第一轮一致，清单解析也被安装流程使用。以上为第一轮入世界证据和第二轮源码比对。本轮未用第二轮 EXE 重跑进世界。 [逐文件路径与哈希及日志摘录](../evidence/2026-11-26-n09-r2-independent/r1-r2-compare.txt) · [Fabric 原始日志](../evidence/2026-11-26-n09-independent/qa-fabric-latest.log) · [原版原始日志](../evidence/2026-11-26-n09-independent/qa-vanilla-world-latest.log)

仍缺用户受影响实例的脱敏版本、加载器、模组及失败日志，Java 安装失败后恢复、进程自然秒退及 UI 的对应反馈，基线和候选各至少 20 次真实 WebView2 三段计时，以及两种游戏路径的二轮完整实包重跑。本机 Windows Sandbox 禁用，保留现有隔离限制。保留独立树及本轮生成的日志、测试夹具、配置、截图和 EXE 供下一轮复查。源项目跟踪文件和第一轮证据保持只读。 [返工与补证](../evidence/2026-11-26-n09-r2-independent/返工与补证流程-2026-11-26.md) · [可复制交接提示](../evidence/2026-11-26-n09-r2-independent/PROMPT-2026-11-26-n09-r3.md)

RESULT: FAIL
