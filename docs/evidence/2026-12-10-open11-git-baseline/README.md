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

## 复跑命令

```powershell
node D:/Projects/松光启动器/docs/evidence/2026-12-10-open11-git-baseline/verify-open11.mjs
```

旧实现负对照：把 `OPEN11_PLUGIN_ROOT` 指向旧代码副本（先备份当前 `src/dispatch.js`，换入 3.7.27 原版），再跑同一脚本，应 `FAIL 3/4`。

## 原始输出

- `open11-verify-new.log`：4 条 PASS + `OPEN11 ALL PASS (4/4)`。
- `open11-verify-red.log`：1 条 PASS + 3 条 FAIL + `OPEN11 FAIL 3/4`。

## 已知边界

- **已安装插件是常驻进程**：源码改完后，MCP 工具面（`carlos_verify` 的 schema）仍是旧版本，未出现 `baseRef`；需要 Cindy/插件重载后才会生效。本证据的 4/4 是直接加载修改后的模块跑出的，不能替代「重载后的工具面复验」。
- `baseRef` 模式要求目标目录是 git 仓库；插件安装目录本身不是 git 仓库，所以不用它给插件自身做负对照。
- 只覆盖任务卡 `scope` 内文件；scope 外依赖不参与「改动前」基线。
- 仍需在重载后，用真实已合并提交（如 `9eae578^` / `44aecad^`）复跑 `carlos_verify falsify` 并落 `verdict`，才算满足 OPEN-11 完成条件。

## 文件

- `carlos-flow-open11.patch`：三份文件的统一 diff（相对 3.7.27 原版）。
- `verify-open11.mjs`：回归脚本副本。
- `open11-verify-new.log` / `open11-verify-red.log`：新旧实现原始输出。
