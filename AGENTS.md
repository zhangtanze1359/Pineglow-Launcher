# AGENTS.md · 松光启动器（Pineglow Launcher）

> 任何 agent 在本仓库开工前先读本文件。它取代「凭印象猜规矩」。
> 项目根：`D:/Projects/松光启动器`。并行工作只在 `D:/Projects/_worktrees/`；Cindy 会话工作树放仓库内 `.cindy-worktrees/`（host 管理、已在 `.git/info/exclude` 忽略），两者择一。

## 是什么

Avalonia 12 只做 WebView2 宿主；界面是 `ui/` 下的纯 Web 前端，通过 `LocalApiService`（HttpListener，127.0.0.1:48123）与 C# 服务层通信。.NET 10（SDK 10.0.301，见 `global.json`）。**交付平台只有 win-x64**（单文件自包含）。

## 目录

| 路径 | 作用 |
|---|---|
| `dev/PineglowLauncher/` | 主程序（Avalonia 宿主 + Services/Views） |
| `dev/PineglowLauncher.Tests/` | xUnit 测试（唯一测试项目） |
| `ui/` | 前端（`js/launcher.js` 单文件、三套 CSS 叠加） |
| `scripts/` | 门槛脚本与数据血缘脚本（**`_gen.cjs`/`_migrate.py`/`_batch_resources.cjs` 禁止删除**） |
| `.github/workflows/build.yml` | 唯一构建门槛（三平台矩阵） |
| `docs/` | 知识库；`docs/handoff/` 放交接与合流记录、`docs/evidence/` 放验收证据、`docs/open-items.md` 是**唯一**的遗留事项清单 |

## 命令（照抄，别自创）

```bash
node scripts/gates.cjs            # 四道门一次跑完：C# 全量 / 前端全量+清单 / CSS token / 资源闭包
node scripts/gates.cjs --only inventory,closure   # 只跑其中几条
node scripts/gates.cjs --baseline                 # 跑完顺手刷新 docs/baseline.md
node scripts/check-release-consistency.cjs        # 版本号 ↔ release-notes ↔ tag
```

`gates.cjs` 里已经固化了两个手工时代的坑，别在自己的命令里重犯：
dotnet 门槛需要把 `C:\Windows\System32;C:\Windows` 前置于 PATH（否则 GNU `find.exe` 抢占，更新脚本测试假失败）；
传 MSBuild 属性只用 `-p:`，**不用 `/p:`**（Git Bash/MSYS 会把 `/p:` 改写成路径）。

**基线数字只认 `docs/baseline.md`**（由 `gates.cjs --baseline` 生成，别手改）。数字对不上先怀疑自己跑错目录或少了环境变量。

但基线自己也会过期——所以 `gates.cjs` 每次跑完都会比对基线记的 commit 与当前 HEAD，不一致就喊出来。看到下面这段就是基线旧了，不是环境坏了：

```
⚠ docs/baseline.md 已过期：它记的是 <旧 sha>，当前 HEAD 是 <新 sha>。
```

当前开着的缺口统一登记在 **`docs/open-items.md`**；开工前先读它，避免重复发现同一个问题。

### 新增 `LocalApiService*.cs` 不用登记任何清单（2026-11-21 起）

拆分守卫 `LocalApiServiceSplitTests` **以磁盘为准**枚举 `LocalApiService*.cs`：新文件放进
`dev/PineglowLauncher/Pineglow.Launcher.Services/` 就自动进入守卫，没有第二处要改。
（原先那份 `LocalApiServiceSource.OrderedFiles` 硬编码顺序表已随"读源码字符串断言"一起退役，
见 `docs/architecture/local-api-instancing-2026-11-17.md` 第 3 步。）

仍然成立的两条：单文件 ≤ 600 行；文件里声明的必须是 `partial class LocalApiService` 本身
——另起一个 `LocalApiService...` 家族的类型会被守卫判红（程序集里只允许一个该家族类型）。
文件布局与按域职责见 `docs/engineering.md` §二「LocalApiService 实现逻辑深析」。

### ⚠️ 主工作区里 `dotnet test` 会假失败（2026-11-15 实测，不是代码问题）

在 `D:\Projects\松光启动器` **这一份工作副本**里跑 `dotnet test`，`vstest → testhost` 子进程写
`%TEMP%` 会被拒：`UnauthorizedAccessException`（81）+ `HttpListenerException`（55）+
`LocalApiService 启动失败（已重试 6 次换端口）`（89），结果是 **309 / 1380 失败**，
**没有任何业务断言失败**。

已实测排除：`%TEMP%` 临时目录堆积、TEMP 路径、cwd、中文路径名、陈旧 bin/obj、文件内容
（与副本哈希一致）、DACL（`icacls /reset /T` 12224 对象无效）、属主（`takeown /r` 无效）、
目录联接、`subst` 盘符、计划任务裸跑、以及「从主仓库目录启动的进程本身」
（普通 .NET 程序在主仓库 cwd 往 `%TEMP%` 写文件是正常的）。

同一 commit 在任何**副本**里跑都是全绿（`git worktree` / `cp -a` / `robocopy /COPY:DAT`），
所以这是绑在这份工作副本上的**外部规则**（疑为机器上安全产品的目录规则），与仓库内容无关。

**规范**：验收、复验、要写进证据的测试数字，一律在 `D:/Projects/_worktrees/` 下的工作树里跑；
主工作区只做源码改动与提交，不要在主工作区得出「多少条失败」的结论。

### 补证（2026-12-10）：这条规则绑的是**可执行文件所在路径**，不是 cwd

同一个 exe（写各后缀文件到 `%TEMP%`、开 `HttpListener`）的对照：

| exe 所在位置 | 写 `%TEMP%` | `HttpListener` |
| --- | --- | --- |
| 主工作区之外（`C:\Users\...\Documents`、`D:\cindyprobe2`、`D:\Projects\cindyprobe3`） | 正常 | 正常 |
| 主工作区 `D:\Projects\松光启动器` 及任意子目录 | 拒绝 | 句柄无效 |

所以 11-15 那条「从主仓库目录启动的进程本身正常」只证明 **cwd 无关**，不证明 **进程无关**：
同一个 exe 复制到工作区外跑就正常，反向亦然。目录 ACL 正常（`Administrators` FullControl，
继承自 `D:\Projects`），不是 DACL、不是 reparse point，用 junction 指过去也照样被拦（按真实路径判定）
——「建软链接 / 换盘符 / 换 cwd」这类办法都别试了。

**同一条规则也是 NuGet 那个错的成因**：受限进程里 `Environment.GetFolderPath(CommonApplicationData)`
拿不到路径 → `NuGet.XPlatMachineWideSetting..ctor()` → `Path.Combine(null, ...)` →
`Value cannot be null (Parameter 'path1')`。看到它先怀疑「在哪儿跑的」，不要去改 `ALLUSERSPROFILE`、
清 obj、`dotnet build-server shutdown`、`env -i`（都试过，无效）。

**不成立的绕法**：`ArtifactsPath=<工作区之外的路径>` 把测试二进制重定向出去，能救大部分用例，
但「按程序集位置往上找仓库源码」的守卫测试（`WorkflowInvariantTests`、`OutboundEndpointPolicyTests`、
`DiagnosticBenchmarkTests`、`BuildLockFileTests`、`CollectionGuardTests` 等 47 条）会因此假红——
看着像代码坏了，其实是二进制不在仓库里。要数字就按上面的规范在 `_worktrees/` 里跑。

**复核（2026-12-10）**：`18828c6` 上在克隆副本里四道门全绿（C# 1568 通过 / 前端 545 / CSS 133 / closure 通过），
`docs/baseline.md` 记的 `4e8489b` 判为「此后只改文档、数字仍成立」，无需刷新。

另：全量跑一次会在 `%TEMP%` 留数千个 `pineglow-*` / `pg-*` / `mcmini-*` 目录，验收后可以清，
不影响结论（它既不是失败原因，也不是判断依据）。

## 平台支持与已知缺口

- 只支持 win-x64。README 与发布说明不得写成「三平台可用」；「CI 三格绿」≠「三平台能跑」。
- macOS 不跑测试：Avalonia WinExe 在 testhost 下加载 `Pineglow.Launcher.dll` 会 `FileNotFoundException`（宿主依赖问题，不是测试逻辑）。
- 两处 POSIX 缺口（仅影响非交付平台，已记录）：`PathSafetyGuard.PathsEqual` / `FileRecoveryService.IsPathInside` 恒用 `OrdinalIgnoreCase`；无 `trustedGameDirectory` 时缺跨平台重解析点链检查。

## 硬约束（违反一次，这轮结果作废）

1. **不推送、不打 tag、不发 Release**。推送由编排方单独授权执行。
2. **不改 `.github/workflows/*` 的通过条件**（不加 `continue-on-error`、不放宽超时、不删步骤）。
3. **不删测试、不改断言迁就实现、不把跳过写成通过**。xUnit 2.9.3 没有动态 skip；环境不具备时断言真实行为，不要 `return`。
4. **不用 `git add -A`**。先 `git check-ignore`，再按文件组显式 add。
5. **不建 `xxx-2`/`xxx-fix`/`xxx-final` 副本目录**。并行只在 `_worktrees/`，结束 `git worktree remove`。
6. 不动 `_archive/` 以外归档、不动 `docs/**/*.log`（每轮验收原始日志，删了等于销毁证据链）。
7. 提交身份用环境变量（本机 `git config` 可能没有 user.name）：
   `GIT_AUTHOR_NAME/EMAIL = GIT_COMMITTER_NAME/EMAIL = 松光启动器 <launcher@pineglow.local>`，**不要改全局配置**。

## 验收规则（这个项目反复踩过的）

- **执行者 ≠ 裁判**：改完由另一个人（Codex 或编排方）重跑关键命令。`FormalPhaseApproval` 默认 `NOT_GRANTED`，技术通过不等于发布批准。
- **证据优先于结论**：每个「完成」都要能指回可复核的原始输出（exit code / 测试数 / 哈希 / 日志路径）。自评文档只是待验材料。
- **不要引用 `docs/api-reference.md` 的 CORS 描述**做安全判断，以代码为准（该文件历史上与代码相反）。
- 测试数必须与 `scripts/test-inventory.txt` 双向断言一致；「大致一致」= FAIL。
- 首次编译慢是 11-07 清过 `bin/obj` 的后果，不许写进性能结论。

## UI 改动的完成前验证（verify-ui，2026-12-15 起）

- 任何 `ui/**` 改动（CSS / JS / HTML / 测试）在声称「改好了 / 可以合入 / 可以提交」之前，先读并执行 `.agents/skills/verify-ui/SKILL.md`：入口、稳定选择器与期望状态查 `docs/feature-map.md`（别翻代码猜）；在 `_worktrees/` 里跑 `node scripts/gates.cjs --only inventory,css-tokens,closure`；纯前端用 `node scripts/ui-smoke.mjs --scenario <场景json> --base-url <url> --out-dir <截图目录> --json <报告.json>`（本地 mock `/api/*` 的静态服务），真实 WebView2 用 `node scripts/verify-ui-pages-live.cjs --app <EXE>`；回给 lead/qa 的报告必须写清「未验证什么」。
- 可判定的评审意见 → 硬断言：视觉/交互规则进 `ui/tests/ui-visual-contract.test.cjs`（或 `scripts/ui-smoke.mjs` 场景），不要只留在评论里；同一类问题被指出第二次必须变成断言。
- 主观审美（「高级感」、氛围）才留给人工 / qa 截图抽查，两者不要互相冒充；浏览器预览绿 ≠ 单文件 EXE / WebView2 验收。

## 多 agent 协作

用 **`orchestrate`** 技能，不靠静态角色卡。按工作形状选策略：调研取证用 research swarm，独立模块并行用 epic parallel build，改共享文件或前后依赖用 sequential pipeline，同一种改法扫多模块用 parallel sweep，同一份代码多角度审用 multi-dimensional audit。

不变量（与策略无关，每轮都适用）：

- **每个 agent 只能写自己的工作树**，不共享工作目录；并行只在 `D:/Projects/_worktrees/`。
- **不自动合并子 agent 的输出**。子 agent 交 commit / patch，由编排方看后再决定。
- **brief 里写清路径边界与完成条件**；「尽量改好」这种 brief 产出不可审。
- **执行者不给自己签字**：验收在**另一个**工作树重跑，数字不引用执行者的日志。

### 车道与看板（2026-12-10 起）

并行会话不再各干各的：每个会话只按车道接活，统一看板在 `.cindy/coordination/board.md`，开工前先读、收尾回写。

| 线 | 职责 | 禁止 |
|---|---|---|
| L0 协调 / 集成 | 看板、分派、冲突裁决、合并队列、向用户汇报 | 不写业务代码 |
| L1 产品 / 路线 | 需求池、v1.1.0 工作包、优先级、市场方案 | 不改代码、不打 tag |
| L2 功能实现 | 按任务卡实现并提交到自己的分支 | 不直接提交 main、不发布 |
| L3 质量 / 缺陷 | 测试、复现、issue、独立复核 | 不在主树直接修、不自签验收 |
| L4 发布 / 更新链 | tag、Release、CDN、update.json、版本号 | 仅按明确授权发布 |
| L5 门禁 / 证据 | Carlos 门禁、回归、baseline、证据归档 | 不改业务代码 |
| L6 缺陷修复 / 主干守护 | 启动失败类缺陷、版本一致性、worktree 清理 | 不做新功能、不发布 |

规则：

1. 一条线一个 owner；任务的 `owner` 与状态写在看板上，只接自己名下 `claimed` / `in_progress` 的卡。
2. 同一文件同一时间只允许一个会话改；跨线改动先在 board 申请，得到 owner 或 L0 同意。
3. 代码改动一律在自己的 worktree/分支完成；worktree 用 `D:/Projects/_worktrees/` 或仓库内 `.cindy-worktrees/`（后者供目录授权只覆盖项目根时使用）。主工作树只做只读排查与合并，main 不接受执行会话直接提交。
4. `tag` / `Release` / CDN / Gitee `update.json` / 版本号只能由 L4 执行；其他线需要发版时提交发布请求。
5. 收尾回写 board：完成 / 阻塞 / 待决策 + 提交或 PR 链接；执行者不自签验收。
6. 发现同文件被他人改过，立即停手并在 board 标 `conflict`，交 L0 裁决，不覆盖。


## 环境陷阱（真实发生过）

- `git-bash` 的 PATH 把 `/usr/bin` 放前面时，`.bat` 脚本里的 `find` 会解析到 GNU find，导致更新脚本测试假失败 → 测试给子进程设置干净 PATH。
- 中文路径下 `fs.cpSync` 会另建乱码目录且**不报错**（祖先目录含非 ASCII 时目标 0 文件）→ 先 `mkdirSync` 再逐文件复制。
- 原生 `git`/`node`/`dotnet` 不认 `/d/...` 路径，用 `D:/...` 形式。
- 桌面版 agent 的「工作区」就是会话 cwd：新建会话前先选中项目工作区，否则相对路径会写到别处。
- Cindy 任务切模型：从**插件引擎**（`acp`，如豆包）切到内置引擎后**没有接口路径切回**——`set_session_runtime` 的 `harness` 只接受 `claude-code` / `codex` / `pi`，插件引擎只在 `list_available_models.plugin_engines[]` 里可见。要「先切走再切回」的排查或临时验证，别在 `acp` 任务上做：换一条同路径（同供应商同引擎）的会话验证，否则任务会停在错误的模型上，只能人工在模型选择器改回（2026-12-09 实测，已记入 cindy issue #17084 评论）。


## 团队角色与协作入口（2026-11-30）

任务涉及团队协作时，按职责读 .agents 下对应角色文件和 [团队流程与质量标准](docs/team-initialization/团队流程与质量标准.md)；工具状态见 [工具能力与使用](docs/team-initialization/工具能力与使用.md)。任务简报显式列出应读取文件及其哈希；文档存在不代表 bot 已自动加载。以上入口不改变原有工作树、验收和授权规则。
