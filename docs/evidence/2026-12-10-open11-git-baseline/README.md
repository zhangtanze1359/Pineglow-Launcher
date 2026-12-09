# OPEN-11 门禁侧修复：`flow_falsify` 的 git 父链基线（2026-12-10）

## 结论

已按「门禁侧改」路线实现：`flow_falsify` 新增可选 `baseRef`，用目标提交的父链内容作为「改动前」基线，不再依赖派发快照；未传 `baseRef` 时保持原行为。

- 回归：`PASS ×4`（默认 `vacuous`、`HEAD^` 得 `meaningful`、非祖先拒绝、脏工作区拒绝），exit 0。
- 负对照：同一脚本指向旧 `dispatch.js` + 新 `verify.js`，`FAIL 3/4`，exit 1，证明回归有判别力。
- 门禁实跑：`carlos_verify action=run` exit 0，stdout sha256 `66ae66cc49b56178191486fc2d78b6c15ed2635eaacc46b063bc36f9ae63e1a2`。
- 补丁：`carlos-flow-open11.patch` 在 3.7.27 原文件副本上 `git apply --check` 通过。

## 改动内容

1. `src/dispatch.js`
   - 新增 `gitCapture()`：同步执行 git，15 s 超时、64 MB 缓冲、隐藏窗口。
   - 新增 `buildGitBaseline()`：
     - `baseRef` 必须是提交，且是 `HEAD` 祖先（`git merge-base --is-ancestor`）；
     - `scope` 内工作区必须与 `HEAD` 逐字节一致，否则拒绝并提示先提交或还原；
     - 逐文件 `git show <baseSha>:<path>` 取「改动前」字节，过 `classifyBackupContent`，写临时目录并复算 sha256；
     - `<baseSha>` 中不存在的文件记 `ABSENT`，回放时删除（覆盖「改动前没有该文件」的情况）。
   - `runNegativeControl()`：有 `baseRef` 时用 git 基线做状态 A 与 `preRestore`，无 `baseRef` 时仍走 manifest 快照；`stateNote` 与返回值记录 `base_ref / base_sha / head_sha`。
2. `src/handlers/verify.js`
   - `flow_falsify` 的 description、inputSchema 增加 `baseRef`；
   - 调用 `runNegativeControl` 时透传；`last_falsify` 与返回体顶层记录 base 三元组。
3. `src/handlers/facade.js`
   - `carlos_verify` 的 inputSchema 增加 `baseRef`，路由继续 `{...args}` 透传。

## 回归用例（`verify-open11.mjs`）

脚本自建临时 git 仓库：

- `before` 提交：`AGENTS.md` 内容为 `beta`；
- `after`（`HEAD`）：`AGENTS.md` 为 `beta\nFIXED`；
- `verify.cjs`：读 `AGENTS.md`，含 `FIXED` 才 exit 0；
- 另用 `git checkout --orphan` + 空提交造一个非祖先提交。

四个断言：

1. 不传 `baseRef`：`vacuous`（复现 OPEN-11 原现象）。
2. `baseRef=HEAD^`：`meaningful`，`before` exit ≠ 0、`after` exit = 0、`base_sha` 等于父提交、原因含 `git HEAD^`。
3. 非祖先 `baseRef`：拒绝，错误含「祖先」。
4. 工作区有未提交改动：拒绝，错误含「worktree 与 HEAD 一致」。

结束后断言 `git status --porcelain` 为空并清理临时目录。

## 实跑中发现的 CRLF 误判（已修）

第一次在真实工作树上跑 `falsify baseRef=d09f112^` 时，被拒绝：

```text
已合并模式要求 worktree 与 HEAD 一致：...SaveRecoveryService.cs
当前=f3cf873a... HEAD=79e0c099...
```

但同一时刻 `git status --porcelain` 与 `git diff --stat` 都是空。根因是 Windows 的 `core.autocrlf=true`：工作区文件是 CRLF、仓库 blob 是 LF，直接比较原始 sha256 必然不等，把干净工作区误判为脏。

修复：worktree 是否等于 HEAD 改由 `git status --porcelain -- <path>` 判定（git 自己会按 `core.autocrlf` / clean filter 归一化）；不再用原始字节 sha 对比 HEAD blob。`git show` 取出的基线内容与回放逻辑不变。修复后重跑回归仍 `4/4`，真实工作树上的 `falsify` 得到 `meaningful`。

## 真实门禁实跑（local 实例）

由于 root 市场版是常驻进程，改盘后不重载不会加载新代码；本轮用 `ghost_forge_install` 把同一份源码安装为 local 开发副本 `_ns__local__carlos-flow`，在同一 gate-state、同一会话里实跑：

- 卡片：`card_ts=1796841890457`，项目 `D:/Projects/_worktrees/pg-open11-audit`（HEAD `712c316`），scope 为 `SaveRecoveryService.cs`；
- `carlos_verify run`：exit 0；
- `carlos_verify falsify baseRef=d09f112^`：`verdict=meaningful`，`base_sha=0fab349e9f3c`，`head_sha=712c3161f1a8`，`before.exitCode=1`（`missing RecoveryCopyUnverifiedException`），`after.exitCode=0`（`verify ok`），`restore.ok=true`（checked 1 / mismatched []）；
- `carlos_verify check_scope`：`violations=[]`；
- 双轴：`batch-1796842431545-qff9em`，standards=PASS、spec=PASS；
- `carlos_review verdict=PASS`：`completed_ok=true`，`verdict_role=auditor`，`warn_count=0`。

回执原文见 `open11-live-falsify.json` 与 `open11-live-verdict.json`。

## root 市场版复验（2026-12-10 03:17 完整重启后）

完全退出 Cindy 并重开（主进程 PID `24496`，启动 `03:17:35`）后，用 root 市场实例重跑：

- root `carlos_verify` schema 已包含 `baseRef`；
- `carlos_verify falsify baseRef=d09f112^`：`verdict=meaningful`，`base_sha=0fab349e9f3c`、`head_sha=712c3161f1a8`，`before.exitCode=1`、`after.exitCode=0`、`restore.ok=true`（checked 1 / mismatched []）；
- root 双轴 `batch-1796843944612-9pnki9`：standards=PASS、spec=PASS；
- root `carlos_review verdict=PASS`：`completed_ok=true`、`verdict_role=auditor`、`warn_count=0`；
- `carlos_manage status`：`stage=complete`、`completed_ok=true`。

回执见 `open11-live-falsify-root.json` 与 `open11-live-verdict-root.json`。root 与 local 两次结果一致，确认 `baseRef` 已在市场版生效。

验证完成后已卸载 local 开发副本 `_ns__local__carlos-flow`，本地安装目录已删除；root 市场版、gate-state 与 PASS 记录保留，`carlos_manage status` 仍为 `stage=complete`。

## local 卸载后的最终回归（2026-12-10 03:24）

卸载 local 后只使用 root 市场版重跑全流程：

- 单元回归 `node verify-open11.mjs`：`OPEN11 ALL PASS (4/4)`，exit 0；
- `carlos_verify run`：exit 0，stdout `verify ok`；
- `carlos_verify falsify baseRef=d09f112^`：`verdict=meaningful`，`base_sha=0fab349e9f3c`、`head_sha=712c3161f1a8`，`before.exitCode=1`、`after.exitCode=0`、`restore.ok=true`（checked 1 / mismatched []）；
- 双轴 `batch-1796844230598-lppkzi`：standards=PASS、spec=PASS；
- `carlos_review verdict=PASS`：`completed_ok=true`、`verdict_role=auditor`、`warn_count=0`；
- `carlos_manage status`：`verdict=PASS`、`verify_passed=true`、`stale=false`、`wizard.stage=complete`；
- 审计链校验：`ok=true`、`total=297`、`broken=0`；
- 工作树 `D:/Projects/_worktrees/pg-open11-audit`：HEAD `712c316`，`git status --porcelain` 为空。

回执字段见 `open11-final-regression-root.json`。

## 复跑命令

```powershell
node D:/Projects/松光启动器/docs/evidence/2026-12-10-open11-git-baseline/verify-open11.mjs
```

旧实现负对照：把 `OPEN11_PLUGIN_ROOT` 指向旧代码副本（先备份当前 `src/dispatch.js`，换入 3.7.27 原版），再跑同一脚本，应 `FAIL 3/4`。

## 原始输出

- `open11-verify-new.log`：4 条 PASS + `OPEN11 ALL PASS (4/4)`。
- `open11-verify-red.log`：1 条 PASS + 3 条 FAIL + `OPEN11 FAIL 3/4`。

## 已知边界

- **root 已完成完整重启复验**：local 先证明工具面与裁定链路可用；完整退出/重开 Cindy 后，root 市场版复跑同一 `baseRef=d09f112^` 也返回 `meaningful` 并落 `PASS`。
- `baseRef` 模式要求目标目录是 git 仓库；插件安装目录本身不是 git 仓库，所以不用它给插件自身做负对照。
- 只覆盖任务卡 `scope` 内文件；scope 外依赖不参与「改动前」基线。
- live 验收的 verify 命令检查的是 `d09f112` 新增的 `RecoveryCopyUnverifiedException` 保护标记，属于内容级判别；完整行为测试因宿主环境无法完成 NuGet/Avalonia 构建而未纳入本轮卡。

## 文件

- `carlos-flow-open11.patch`：三份文件的统一 diff（相对 3.7.27 原版）。
- `verify-open11.mjs`：回归脚本副本。
- `open11-verify-new.log` / `open11-verify-red.log`：新旧实现原始输出。
- `open11-live-falsify.json` / `open11-live-verdict.json`：local 实例的 falsify 与 PASS 回执字段。
- `open11-live-falsify-root.json` / `open11-live-verdict-root.json`：root 市场版的复验回执（03:17 完整重启后）。
- `open11-final-regression-root.json`：local 卸载后的最终回归回执（单元 4/4 + root run/falsify + 双轴 + 审计链）。
- `open11-final-regression-summary.md`：最终回归汇总（环境、证据链、复跑入口与边界）。
