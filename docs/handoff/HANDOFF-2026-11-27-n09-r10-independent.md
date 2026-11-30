# 松光启动器 v1.0.9 r10 独立复验回执

**独立技术复验 PASS，可交技术架构师复审。** r9 的在途漏报反例在 r10 通过。复用原独立脚本，结果从 8/9 转为 9/9。两项额外并发断言、四道门、退出专项和独立重建指纹比对均通过。

`FormalPhaseApproval=NOT_GRANTED`。用户已授权在验收条件满足后完整发布，本回执记录独立技术复验结论。架构师签字后，由构建与发布工程师按序合入、打标签并发布。发布完成后，由测试与审查工程师核对两个发布源和更新清单，并验证 v1.0.8→v1.0.9 在线升级。

## 输入和工作目录

- 取证窗口为 2026-11-27 10:18 至 10:23（UTC+08:00）。主树跟踪文件在前后均无变更。独立工作树新建于基线 `49b371bb39806fdc6796abc42784e09ba2af8dce`。
- 实测 r10 叠合补丁 110,193 字节、23 个文件，SHA-256 `45AA130D825819DD077150BB1A656204A9DB58EF216D9494A064A10F86B233BD`。干净应用后无锁文件、打包目录或二进制变更。
- 逐路径对比 r9 和 r10 补丁的 23 段，只有 `ui/js/launcher.js` 和 `ui/tests/game-exit-notice.test.cjs` 两段有变化。前端清单原已登记该测试文件，本轮新增其中一项断言，清单文本相同。r9 只作差异参照，构建与测试均应用 r10。
- 原独立时序脚本按原路径只读复跑，核对脚本 SHA-256 为 `F9D23592BE9096C7A8AAF692D47D942802E65CA2E31F9C86BA2D1EBCCB3D17FE`。

源项目 `pwd`、`git rev-parse --show-toplevel`、`git rev-parse HEAD` 的原始路径和提交：

```text
D:\Projects\松光启动器
D:/Projects/松光启动器
49b371bb39806fdc6796abc42784e09ba2af8dce
```

独立物理工作树的原始路径和提交：

```text
D:\Projects\_worktrees\pineglow-n09-r10-independent
D:/Projects/_worktrees/pineglow-n09-r10-independent
49b371bb39806fdc6796abc42784e09ba2af8dce
```

[源树取证](../evidence/2026-11-27-n09-r10-independent/source-before.txt) · [补丁应用](../evidence/2026-11-27-n09-r10-independent/input.txt) · [两轮差异](../evidence/2026-11-27-n09-r10-independent/r9-r10-delta.txt)

## 在途反例与既有时序

Node 夹具执行候选生产前端代码，控制本地状态接口响应顺序和提示计时器。先运行上轮第 5 项，再执行原脚本全部 9 项。原第 5 项通过。B 启动后旧空闲响应到达，B 的待执行查询保持为 1，随后实际查询参数为 `since=0`、`since=1`，提示码依次为 11、22，各一次。两项附加断言也通过，覆盖迟到的 503 保留 B 原定时器，以及旧成功响应在 B 新查询已发出时交付 A 的提示并避免重复排程。

| 场景 | 独立复跑结果 |
| --- | --- |
| 双开跨轮询 | A 的 11、B 的 22 各显示一次。 |
| A 长会话正常退出后 B 异常 | A 静默，B 的 22 显示一次。 |
| 两次退出进入同一批查询 | 提示队列以 10 秒计时依次显示 11、22，各一次。此项同时覆盖第七轮的既有反例。 |
| 单实例重启 | 历史及已处理事件不补报，新退出只提示一次。 |
| 查询在途时 B 成功启动 | A 的旧空闲响应晚到后，B 的查询仍执行，两条退出各提示一次。 |
| 状态读取失败后重试 | HTTP 503 后从原游标重试，提示一次。 |
| 退出早于延迟的启动成功响应 | 401 ms 后收到成功响应，仍提示一次。 |
| 初始化状态读取与首次启动重叠 | 新退出提示一次，无额外历史查询。 |
| 读取失败后再次启动 | 第二次启动的分界更高，原未提示事件仍提示一次。 |

源码核对 `ui/js/launcher.js:2351–2386`、`2403–2408`。新开窗或收摊都递增 `exitWatchGen`。查询处理仍使用共享事件游标，旧查询的成功与失败返回都在下一次调度前检查所属纪元。实证支持旧响应可交付事件、仅当前观察窗口管理计时器。

[在途反例单跑](../evidence/2026-11-27-n09-r10-independent/in-flight.txt) · [原脚本全组输出](../evidence/2026-11-27-n09-r10-independent/independent-exit-watch.txt) · [附加并发断言](../evidence/2026-11-27-n09-r10-independent/additional-in-flight.txt)

## 四道门、专项与重建

以下命令在上列独立工作树执行。完整命令、工作目录、起止时间与退出码见[命令记录](../evidence/2026-11-27-n09-r10-independent/commands.txt)。补充试验记录在同一目录的 `*-meta.txt`。

| 检查 | 预期 | 实际 |
| --- | --- | --- |
| `git apply --check`、`git apply`、`git diff --check` | 干净基线成功应用 23 文件 | 退出均为 0，23 文件，无锁文件或打包产物进入补丁。[原始证据](../evidence/2026-11-27-n09-r10-independent/input.txt) |
| `node scripts/gates.cjs` | C# 1526、前端及清单 522、CSS 78 个变量和资源引用检查 | 退出 0，四道门通过。C# 和前端均零失败、零跳过。[原始输出](../evidence/2026-11-27-n09-r10-independent/gates.txt) |
| `dotnet test ... --filter FullyQualifiedName~GameExitNoticeTests` | 退出后端专项 5/5 | 退出 0，5 通过，零失败、零跳过。[测试记录](../evidence/2026-11-27-n09-r10-independent/focused-csharp.trx) |
| `node --test ui/tests/game-exit-notice.test.cjs` | 退出前端专项 7/7 | 退出 0，7 通过，零失败、零跳过。[原始输出](../evidence/2026-11-27-n09-r10-independent/focused-ui.txt) |
| 补充清单兼容、15 秒边界和设置回归 | 清单 21/21、15 秒边界 5/5、设置及相关场景 35/35 | 两组均退出 0，零失败、零跳过。[后端 26 条](../evidence/2026-11-27-n09-r10-independent/boundaries.trx) · [前端 35 条](../evidence/2026-11-27-n09-r10-independent/settings.txt) |
| `node scripts/check-release-consistency.cjs` | 版本和 v1.0.9 说明一致 | 退出 0，保留 v1.0.0 缺历史说明告警。[原始输出](../evidence/2026-11-27-n09-r10-independent/release-consistency.txt) |
| `dotnet publish ... -p:Version=1.0.9 -o portable`，再读取文件属性及 SHA-256 | 独立 EXE 与冻结候选的大小、版本、SHA-256 一致 | 构建与比对均退出 0。都是 53,429,554 字节，文件版本 `1.0.9.0`，SHA-256 均为 `CB6FA0E0F25F893E3F0505C86B88318955A7B386860EC0B2C568AF229E6CADC3`。[构建日志](../evidence/2026-11-27-n09-r10-independent/publish.txt) · [指纹比对](../evidence/2026-11-27-n09-r10-independent/fingerprints.json) |

构建复用冻结口径，未注入 CurseForge 构建密钥。带运行时标识的发布命令在四道门之后改写了本地独立树锁文件。补充 C# 夹具在重建和指纹核对后才复制到本轮树。[锁文件差异](../evidence/2026-11-27-n09-r10-independent/publish-local-lock-diff.txt) · [夹具和命令记录](../evidence/2026-11-27-n09-r10-independent/boundaries-meta.txt)

## 验收边界和清理

- 本轮覆盖隔离代码及本地重建，未运行真实用户实例、真实 WebView2 桌面或正式在线升级，未核对发布物。启动成功响应丢失时该次退出可能无提示的已知限制已与 v1.0.9 发布说明核对。
- 本轮新增本回执和独立证据目录。Git 取消了本轮工作树注册，但首次清理尾部返回权限错误。核对残留目录的绝对路径及文件属性后，已清理本轮独立工作树和重建副本，冻结样本保留在原路径。[清理记录](../evidence/2026-11-27-n09-r10-independent/cleanup.txt) · [主树末态](../evidence/2026-11-27-n09-r10-independent/source-after.txt)

RESULT: PASS
