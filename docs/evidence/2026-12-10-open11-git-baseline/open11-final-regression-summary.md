# OPEN-11 最终回归汇总（root 市场版）

- 日期：2026-12-10
- 结论：**PASS**。local 开发副本已卸载，root 市场版在同一任务卡上重跑 run → falsify → 双轴审查 → 裁定，全链路通过。
- 回归对象：`D:/Projects/_worktrees/pg-open11-audit`，HEAD `712c3161f1a8cae2a868253a782bd508ee02a96d`
- 任务卡：`card_ts=1796841890457`，sessionId `e66525e9-fe6f-4a81-b2eb-cf55d1ea3573`

## 一、环境与实例

- root 市场版：`carlos-flow` 3.7.27，namespace `null`，目录 `...\cindy-brain\_ns\_root\carlos-flow`。
- local 开发副本：`_ns__local__carlos-flow` 已卸载；本地安装目录不存在，`namespace:"local"` 查询返回 `GHOST_NAMESPACE_MISMATCH`，当前只剩 root 实例。
- Cindy 主进程：PID `24496`，启动时间 `2026-12-10 03:17:35`（完整退出重开后）。
- 被审计改动：`d09f112`，scope 仅 `dev/PineglowLauncher/Pineglow.Launcher.Services/SaveRecoveryService.cs`。

## 二、单元回归

命令：

```powershell
Set-Location 'D:\Projects\_worktrees\pg-open11-verify'
node verify-open11.mjs
```

结果：`OPEN11 ALL PASS (4/4)`，exit 0。

四项断言均为 PASS：

1. 默认模式 `vacuous`（复现 OPEN-11 原现象）。
2. `baseRef=HEAD^` 得到 `meaningful`。
3. 非祖先 `baseRef` 被拒绝。
4. 脏工作区被拒绝。

历史负对照记录：同一脚本指向旧 `dispatch.js` + 新 `verify.js` 时为 `FAIL 3/4`，exit 1，见 `open11-verify-red.log`，证明回归有判别力。

## 三、root 门禁全流程

### 1. 验证执行

- `carlos_verify action=run`：exit 0，stdout `verify ok`。
- 输出指纹 `evidence_output_hash=53b660f0014b5b67233526aaf212adb52a11dc56821ab00c350176ade44286fc`。

### 2. 负对照

`carlos_verify action=falsify baseRef=d09f112^` 返回：

- `verdict=meaningful`
- `base_ref=d09f112^`
- `base_sha=0fab349e9f3c0c07e16b056eda2b70f015432d6f`
- `head_sha=712c3161f1a8cae2a868253a782bd508ee02a96d`
- 改动前：`exitCode=1`，stderr `missing RecoveryCopyUnverifiedException`
- 改动后：`exitCode=0`，stdout `verify ok`
- 还原：`restore.ok=true`，checked 1，mismatched `[]`
- before hash：`fa157f6b0adccb957067dc945872328e377e4a4c19c4d9473d77cb2516ba5531`
- after hash：`53b660f0014b5b67233526aaf212adb52a11dc56821ab00c350176ade44286fc`

### 3. 越界检查

`carlos_verify action=check_scope`：`violations=[]`、`new_files=[]`、`checked=[]`。

### 4. 双轴审查

批次 `batch-1796844230598-lppkzi`：

- standards：PASS，findings 0。`git diff -U0 d09f112^..HEAD` 为 +42/-4，新增异常类型、测试注入点、保护性 catch 分支与类型化抛出；删除行为原位替换，未删除既有保护逻辑。
- spec：PASS，findings 0。run、falsify、restore、base/head 三元组、工作区干净、check_scope 均核对通过。

### 5. 裁定与状态

- `carlos_review action=verdict`：`verdict=PASS`、`completed_ok=true`、`verdict_role=auditor`、`warn_count=0`。
- `carlos_manage status`：`verdict=PASS`、`verified=true`、`verify_passed=true`、`stale=false`、`wizard.stage=complete`。
- 审计链：`ok=true`、`total=297`、`broken=0`、`restart=1`（restart 是合法起链，不是篡改）。
- 工作树：HEAD `712c316`，`git status --porcelain` 为空。

## 四、证据清单

- `open11-final-regression-root.json`：本次最终回归的完整回执字段（单元 4/4、run、falsify、双轴、裁定、审计链、工作树）。
- `open11-live-falsify-root.json` / `open11-live-verdict-root.json`：root 市场版完整重启后的首次 falsify 与 PASS 回执。
- `open11-live-falsify.json` / `open11-live-verdict.json`：local 实例的历史回执，仅作对照。
- `open11-verify-new.log` / `open11-verify-red.log`：新实现 4/4 与旧实现 3/4 的原始输出。
- `carlos-flow-open11.patch`：三份文件统一 diff，含 CRLF 判脏修复。
- `verify-open11.mjs`：回归脚本副本。
- `README.md`：OPEN-11 修复、local 实跑、root 复验、卸载与最终回归的完整说明。

## 五、复跑入口

```powershell
# 单元回归
node D:/Projects/_worktrees/pg-open11-verify/verify-open11.mjs

# root 门禁（经 Cindy 的 carlos_verify / carlos_review）
# 1. carlos_verify action=run, cwd=D:/Projects/_worktrees/pg-open11-audit
# 2. carlos_verify action=falsify, baseRef=d09f112^, 同一 cwd
# 3. carlos_verify action=check_scope
# 4. carlos_review action=axes / submit standards+spec / guard / verdict=PASS
```

## 六、边界与注意事项

- root 插件目录不是 git 仓库，修复以补丁形式留存；插件升级或重装后需要用 `carlos-flow-open11.patch` 重放并重新验证。
- `baseRef` 模式只适用于 git 仓库，且只覆盖任务卡 `scope` 内文件；scope 外依赖不参与「改动前」基线。
- live 卡的 verify 命令检查 `RecoveryCopyUnverifiedException` 保护标记，属于内容级判别；完整 NuGet/Avalonia 行为测试未纳入本轮卡（宿主环境无法完成构建）。
- `docs/evidence/` 被 `.gitignore` 忽略，相关文件靠 `git add -f` 强制跟踪。

## 七、归档提交

- `f6493ec`：root 完整重启后复验并销项。
- `cd90735`：记录 local 开发副本已卸载、root 保留。
- `eba04a4`：root 最终回归 4/4 与全流程 PASS。
- 本汇总：`docs/evidence/2026-12-10-open11-git-baseline/open11-final-regression-summary.md`。
