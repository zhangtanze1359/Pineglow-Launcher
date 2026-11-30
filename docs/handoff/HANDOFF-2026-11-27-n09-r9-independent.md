# 松光启动器 v1.0.9 r9 独立复验回执

**独立复验 FAIL，暂不放行。** 四道门、冻结专项、既有四类时序和候选指纹均通过。架构反例中的「查询在途时再次成功启动」失败。A 的旧状态响应在 B 启动成功后到达，取消 B 的后续查询，B 随后秒退时未显示退出码 22。

`FormalPhaseApproval=NOT_GRANTED`。用户授权按既定顺序推进完整发布。本轮独立验收未过，架构签字、合入、打标签、发布及发布后验收尚不能进入。

## 输入与工作目录

- 取证窗口为 2026-11-27 08:57 至 09:03（UTC+08:00）。源项目和独立工作树分别见下列原始输出。主树跟踪文件在前后读取中均无变更。
- 冻结输入仅使用 r9 叠合补丁，107,316 字节，23 个文件，SHA-256 `65CD41F29E470221C81D4F4CF0C4FFFE821423F3909BE456EA2EE0A77B0C20A9`。补丁含版本与说明，应用后无锁文件差异。旧候选未参与。
- 工作树是从目标提交新建的物理目录。测试跑完前的候选代码是干净基线加冻结补丁。补充边界测试夹具在四道门、重建和指纹核对后才复制进独立树。

源项目 `pwd`、`git rev-parse --show-toplevel`、`git rev-parse HEAD` 的路径及提交：

```text
D:\Projects\松光启动器
D:/Projects/松光启动器
49b371bb39806fdc6796abc42784e09ba2af8dce
```

独立工作树对应输出：

```text
D:\Projects\_worktrees\pineglow-n09-r9-independent
D:/Projects/_worktrees/pineglow-n09-r9-independent
49b371bb39806fdc6796abc42784e09ba2af8dce
```

[源树取证](../evidence/2026-11-27-n09-r9-independent/source-before.txt) · [独立树与应用记录](../evidence/2026-11-27-n09-r9-independent/input.txt)

## 执行与重建

下表命令均在独立工作树执行。完整参数、起止时间和退出码见[命令记录](../evidence/2026-11-27-n09-r9-independent/commands.txt)。补充测试的参数和时间见相应证据目录内的 `*-meta.txt`。

| 命令 | 预期 | 实际与证据 |
| --- | --- | --- |
| `git apply --check`、`git apply`、`git diff --check` | 干净基线可应用，结果 23 个文件，无锁文件差异 | 均退出 0，符合。[原始输出](../evidence/2026-11-27-n09-r9-independent/input.txt) |
| `node scripts/gates.cjs` | C# 1526、前端及清单 521、CSS 78 个变量、UI 资源引用完整 | 退出 0，四道门通过。C# 和前端均零失败、零跳过。[原始输出](../evidence/2026-11-27-n09-r9-independent/gates.txt) |
| `dotnet test ... --filter FullyQualifiedName~GameExitNoticeTests` | 后端退出专项 5/5 | 退出 0，通过 5、失败 0、跳过 0。[测试记录](../evidence/2026-11-27-n09-r9-independent/focused-csharp.trx) |
| `node --test ui/tests/game-exit-notice.test.cjs` | 前端退出专项 6/6 | 退出 0，通过 6、失败 0、跳过 0。[原始输出](../evidence/2026-11-27-n09-r9-independent/focused-ui.txt) |
| `node --test <独立时序脚本>` | 六项架构场景与四类既有时序全部通过，同批两条为共有场景 | 退出 1，通过 8、失败 1、跳过 0；单独复跑仍失败。[全组输出](../evidence/2026-11-27-n09-r9-independent/independent-exit-watch.txt) · [单例复跑](../evidence/2026-11-27-n09-r9-independent/in-flight-rerun.txt) |
| `dotnet test ... --filter "<清单与退出阈值>"` | 清单 21/21、15 秒判定 5/5 | 退出 0，通过 26、失败 0、跳过 0。[测试记录](../evidence/2026-11-27-n09-r9-independent/boundaries.trx) |
| `node --test ui/tests/current-version-errors.test.cjs <设置探针>` | 设置及相关场景 35/35 | 退出 0，通过 35、失败 0、跳过 0。候选 `ui/js/settings.js` 哈希与此前独立记录一致，为 `BDBDAC1EBD2C51DDFD725734E4B1D2D1DFE0611BF68316E2A8CB7CD16D4D47DE`。[原始输出](../evidence/2026-11-27-n09-r9-independent/settings.txt) |
| `node scripts/check-release-consistency.cjs` | 版本号与 `v1.0.9.md` 一致 | 退出 0，保留既有 v1.0.0 说明缺口告警。检查时本地最新 tag 为 v1.0.8。[原始输出](../evidence/2026-11-27-n09-r9-independent/release-consistency.txt) |
| `dotnet publish ... -p:Version=1.0.9 -o portable`，再读版本和 SHA-256 | 重建 Windows x64 单文件候选并匹配冻结指纹 | 构建与比对均退出 0。两份 EXE 均为 53,429,554 字节，文件版本 `1.0.9.0`，SHA-256 均为 `7B669158E4F8544A6C9D5B55BD79F892AE592BAD2C7827FA4476D58233132DC7`。[构建日志](../evidence/2026-11-27-n09-r9-independent/publish.txt) · [比对记录](../evidence/2026-11-27-n09-r9-independent/fingerprints.json) |

默认构建命令未注入 CurseForge 构建密钥，与冻结产物口径一致。带运行时标识的发布还原只改写了独立树锁文件，动作发生在补丁检查和四道门之后。[锁文件差异](../evidence/2026-11-27-n09-r9-independent/publish-local-lock-diff.txt)

## 独立时序结果

使用 Node 夹具加载候选的生产 `launcher.js`、`api.js` 和提示实现。夹具控制本地 API 响应先后和定时器，检查查询参数、查询是否由生产代码调度、提示节点的写入次数。两次早期运行的初始化测试未进入目标路径，记录为夹具错误。更正后，初始化重叠通过，查询在途失败在完整组和单例复跑中均成立。

| 场景 | 观测结果 |
| --- | --- |
| 双开跨轮询，A 先提示、B 后秒退 | 通过。游标依次为 0、1，各显示一次 11、22，最后停止查询。 |
| A 长会话正常退出，B 后异常 | 通过。A 静默，B 仍显示一次 22。 |
| 两次秒退落在同一批查询 | 通过。提示计时器依次显示 11、22，各一次，使用 10,000 ms。含第七轮既有反例。 |
| 单实例重启 | 通过。会话前的旧退出和已处理退出均不补报，重启后的新退出提示一次。 |
| 查询在途、B 启动成功、A 的旧空闲响应晚到 | **失败。** B 启动成功后已有一次待执行查询，旧响应返回后变成零次。实际查询游标仅有 `[0]`，提示仅有 `[11]`，预期为 `[0,1]` 和 `[11,22]`。 |
| 状态读取一次失败后恢复 | 通过。HTTP 503 后沿原游标重试，异常提示一次。 |
| 启动成功响应延后约 400 ms | 通过。退出先于成功响应，实测延后 402 ms，提示一次。 |
| 初始化状态读取与首次启动重叠 | 通过。启动请求在初始化读取挂起期间发出，无历史退出读取，新事件提示一次。 |
| 读取失败后又启动一次 | 通过。第二次启动带较新的分界，原待报事件仍提示一次。 |

源码核对表明，`ui/js/launcher.js:2269–2272` 在成功响应后开启观察，`2395–2399` 安排下一次查询。前一次 `gameExitTick()` 的响应在 `2362–2377` 恢复执行时，可按旧 `runningCount=0` 调用 `stopGameExitWatch()`，清掉共享的当前定时器。此时 A 的事件仍可正常处理，但 B 的后续观察已被取消。该问题与网络响应先后有关，两次启动均已成功返回，属于本轮明确验收范围。复现使用[独立时序脚本第 5 项](../evidence/2026-11-27-n09-r9-independent/independent-exit-watch.test.cjs)。

## 收尾与返工

- [返工与复验流程](../evidence/2026-11-27-n09-r9-independent/remediation.md) · [可复制执行提示词](../evidence/2026-11-27-n09-r9-independent/execution-prompt.md)
- 本轮未运行真实用户实例、Windows WebView2 桌面告警或在已发布双源上做在线升级。后两项涉及桌面和发布链，当前结果不覆盖。未执行合入、打标签或发布。
- 本轮新增本回执及独立证据目录。已按目录约定清理本轮的独立工作树和其中的重建副本。冻结样本仍在原路径。[清理记录](../evidence/2026-11-27-n09-r9-independent/cleanup.txt) · [主树末态](../evidence/2026-11-27-n09-r9-independent/source-after.txt)

RESULT: FAIL
