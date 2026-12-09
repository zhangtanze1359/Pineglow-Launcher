# L6 交付证据：T-11 / T-12 / T-17

- 日期：2026-12-10
- 分支：`fix/l6-20261210`
- 基线：`7fd101d`（L6 分支未合并；`main` 在本轮执行期间被其他车道并行推进到 `8b375ec`）
- 实际工作树：`D:/Projects/松光启动器/.cindy-worktrees/l6-20261210`
- 说明：任务消息里的 `D:/Projects/_worktrees/pg-l6-20261210` 已不存在；`git worktree list` 中注册的是上述 `.cindy-worktrees/l6-20261210`，HEAD 同为 `7fd101d`，本线后续以实际注册路径为准。

## T-11 主工作区 `dotnet test` 假失败

### 结论

外部规则载体已定位为 **Windows 强制完整性标签 + Codex Windows Sandbox 的用户/ACL**，不是杀毒软件：

- 主工作区 `D:/Projects/松光启动器` 带有 `Mandatory Label\Low Mandatory Level:(OI)(CI)(NW)`；`dev/` 子目录继承同一标签。
- `%TEMP%` 的 ACL 显式包含 `CodexSandboxUsers:(OI)(CI)(M)`。
- 本机 `CodexSandboxUsers` 组包含 `CodexSandboxOffline` / `CodexSandboxOnline` 两个受限用户；`codex-windows-sandbox-service.exe` 正在运行。
- 这些特征与 Windows 沙箱/MIC（低完整性进程不能写入带 `NW` 标签的目录）一致；主工作区外的独立工作树没有该标签。

`testhost` 的实际令牌未捕获，因此“低完整性令牌如何落到 testhost”的最后一环仍应视为待复核；这不影响已生效的替代验收口径。

### 可复核命令与输出

```text
icacls "D:\Projects\松光启动器"
  ... Mandatory Label\Low Mandatory Level:(OI)(CI)(NW)

icacls "D:\Projects\松光启动器\dev"
  ... Mandatory Label\Low Mandatory Level:(I)(OI)(CI)(NW)

icacls "%TEMP%"
  ... CodexSandboxUsers:(OI)(CI)(M)

Get-LocalGroupMember CodexSandboxUsers
  CodexSandboxOffline / CodexSandboxOnline（两个受限用户）

Get-CimInstance Win32_Process -Filter "Name='codex-windows-sandbox-service.exe'"
  ... C:\Program Files\WindowsApps\OpenAI.Codex_...\app\resources\codex-windows-sandbox-service.exe
```

对照：`D:/Projects/_worktrees/pg-l6-verify-20261210` 的 `icacls` 没有 `Mandatory Label` 行。

### 替代验收口径（生效）

1. 主工作区 `D:/Projects/松光启动器` 只做源码改动与提交，不在其中得出“多少条测试失败”的结论。
2. 全量测试、要写进证据的测试数字，一律在项目根之外的 `D:/Projects/_worktrees/` 独立工作树运行。
3. 本轮已在该口径下运行路径相关测试：`29 passed / 0 failed / 0 skipped`（详见 T-12）。

## T-12 两处 POSIX 缺口

### 结论

代码层已在历史提交 `e4f583c refactor(arch): unify path containment and platform-aware comparison` 完成收敛，本轮无需再改产品代码：

- `PathSafetyGuard.PathComparison`：Windows 用 `OrdinalIgnoreCase`，其他平台用 `Ordinal`。
- `PathSafetyGuard.PathsEqual`、`IsPathInside`、`TryPinDirectoryChain` 均使用该比较。
- `FileRecoveryService.IsPathInside` 已是 `PathSafetyGuard.IsPathInside` 的薄适配器，不再保留第二套大小写规则。
- 非 Windows 的重解析点链检查由 `TryPinDirectory` 的 `ResolveLinkTarget(returnFinalTarget: true)` 承担，文件头已明确标注为 best-effort、竞态未关闭；交付平台只有 win-x64，不影响交付。

### 验证

在 `D:/Projects/_worktrees/pg-l6-verify-20261210`（`7fd101d` 的 detached 工作树）执行：

```text
dotnet test dev/PineglowLauncher.Tests/Pineglow.Launcher.Tests.csproj \
  --filter "FullyQualifiedName~PathSafetyGuardTests|FullyQualifiedName~FileRecoveryTests"
```

结果：`失败: 0，通过: 29，已跳过: 0，总计: 29`，exit 0。

覆盖到的关键用例：

- `PathSafetyGuardTests.PathComparison_FollowsPlatform`
- `PathSafetyGuardTests.PathsEqual_IgnoresCaseAndTrailingSeparators`
- `PathSafetyGuardTests.PathsEqual_StripsExtendedLengthPrefix`
- `FileRecoveryTests.IsPathInside_RejectsSiblingPrefix_AndTheRootItself`

`.cindy/todos.md` 第六节对应条已勾选，并写明 best-effort 边界。

## T-17 历史分支清理

### 备份先验证

```text
D:/Projects/_backups/Pineglow-Launcher-all-refs-pre-clean-20261210.bundle
  330,121,455 B
  351 refs
git bundle verify -> "The bundle records a complete history." (exit 0)
```

### 清单与处置

清理前：本地分支 52 个，tag 18 个。`git branch --merged main` 命中 10 个。

只删除同时满足“已合并进 main”且“没有工作树占用”的 2 个：

| 分支 | 原 tip | 处置 |
| --- | --- | --- |
| `fix/prelaunch-version-missing` | `18828c6` | `git branch -d` 已删除 |
| `fix/prelaunch-version-missing-20261210` | `6610316` | `git branch -d` 已删除 |

保留（不满足删除条件）：

- 当前分支：`fix/l6-20261210`
- 有活跃工作树的车道/历史分支：`main`、`docs/l1-roadmap-20261210`、`feat/l2-20261210`、`release/l4-20261210`、`test/l3-20261210`、`release/v1.0.12-20261209`、`docs/l5-gates-20261210` 等
- 未合并、带独有提交的历史分支：其余 42 个（含 `t3/*`、`codex/*`、`zhangtanze1359/*`、`wip/biome-theme-20261115`、`v105-release-20261119` 等）

清理后：本地分支 50 个；`git branch --merged main` 为 7 个（含 `main` 自身）。tag 仍为 18 个，`v1.0.16`、`v1.0.17` 均保留；bundle 未删除。

### 清理后完整分支清单（50）

```text
codex/official-default-skins
codex/release-diagnose-20261103
codex/release-fix-20261103
docs/l1-roadmap-20261210
docs/l5-gates-20261210
feat/l2-20261210
feat/v1.0.12-stage1
fix/l6-20261210
main
open05-worker-20261119
release/l4-20261210
release/v1.0.12-20261209
release/v1.0.4
remediation/v1.1.0
t3/3640cdba
t3/40880673
t3/857f93cf
t3/a7f4affd
t3/ee80bf66
t3/next-version-planning
t3/open04-closeout-review
t3/open08-round2-review
t3/open08-round3-review
t3/plan-v1-0-8-release
t3/review-open04-closure
t3/review-open04-evidence
t3/review-open04-fourth-pass
t3/review-open04-retirement
t3/review-open04-round2
t3/review-open04-update-flake
t3/review-open05-audit-patch
t3/review-open05-closeout
t3/review-open05-r4
t3/review-open08-curseforge-key
t3/verify-open02-download-migration
test/l3-20261210
v105-release-20261119
wip/biome-theme-20261115
zhangtanze1359/pg-archv
zhangtanze1359/pg-oc2
zhangtanze1359/pineglow-api-security-20261130
zhangtanze1359/pineglow-n09-independent
zhangtanze1359/pineglow-save-check
zhangtanze1359/pineglow-stability-inventory
zhangtanze1359/pineglow-team-inventory
zhangtanze1359/pineglow-team-review
zhangtanze1359/stability-exit-20261130
zhangtanze1359/stability-exit-review-20261130
zhangtanze1359/stability-save-20261130
zhangtanze1359/stability-save-review-20261130
```

## 本轮状态

- T-11：替代验收口径已完成并有证据；根因最后一环（testhost 令牌）标注待复核。
- T-12：已确认由 `e4f583c` 修复，29 条路径用例通过；文档同步完成。
- T-17：已出清单并删除 2 个安全分支；bundle 与 tag 保留。
- 未推送、未打 tag、未发布；未改 `.github/workflows/*`；未删测试或放宽断言。
