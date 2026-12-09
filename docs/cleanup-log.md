# 清理日志

记录仓库外的临时文件清理，便于追溯。约定：只清理系统临时目录与测试残留，不动仓库文件；每次清理后必须复核 `git status`。

## 2026-12-09 · Temp 下的发版核验文件与测试残留（UTC+08）

**背景**：v1.0.10 / v1.0.11 的 Gitee 镜像核对、正文与附件补传期间，在 `C:/Users/Administrator/AppData/Local/Temp` 留下临时文件；仓库历史测试也在同目录留下大量残留。

**清理分三批**：

1. 发版核验目录：`pineglow-verify-1010/`（含 `gh.json`、`gt*.json`、`LICENSE` / `manifest.json` 副本、`gh_body_exact.txt` 等）。
2. 其余发布核对文件：`pineglow-gitee-v1010/` 目录（含 `LICENSE`、`manifest.json`、`patch_resp.json`、`upload_*.json` 等），以及 `v1010_github_body.md`、`v1010_github_body_new.md`、`v1011_github_body.md`、`gh_v1010_body.txt`、`gitee_user.json`、`gitee_repo.json`。
3. 任务产物与测试残留：`Pineglow-Launcher-win-x64-single-file-v1.0.10.exe`、`Pineglow-Launcher-win-x64-single-file-v1.0.11.exe`（各约 52 MB），`gitee-releases.json`、`gitee-update.json`、`gitee-update2.json`、`mf-v1011.json`；27 个 `pineglow-conc-stale-worker-*.exe`（1 字节哨兵）；28 个 `pineglow-a2-*` / `pineglow-a15-*` 目录；累计 **2239 个** `pineglow-*` 测试临时条目（含 `step3-test`、`log`、`deps-*`、`boundary-*`、`newsimg`、`recovery-test` 等）。

**复核结果**：

- 删除命令退出码均为 `0`，无文件占用报错。
- Temp 中 `pineglow-*` 条目清零；`v1010` / `v1011` / `gitee-*` / `mf-v1011` 均无残留。
- `git status -sb` 为 `## main...origin/main`，`git diff --stat` 无输出，仓库未改动。
- 未处理 Cindy / Claude 自身管理的 `Temp/claude/...` 任务输出目录。

**备注**：本次清理后，其他会话继续跑测试又新建了若干 `pineglow-*` 残留（2026-12-09 复核时为 166 个），属于新产生的测试文件，不在本条记录范围内。

## 2026-12-09 · 清理复核后的 pineglow-* 增量残留（UTC+08）

**背景**：上一条记录提到的 166 个新残留，随着其他会话继续跑测试增长到 **331 个**（327 个目录 + 4 个文件，约 78.78 MB）。其中 `D:/Projects/_worktrees/pg-test-20261209` 的 testhost 于 13:33 启动，待其退出后才执行删除，避免打断运行中的测试。

**清理结果**：

- 删除 `C:/Users/Administrator/AppData/Local/Temp` 下全部 331 个 `pineglow-*` 条目（`log-*`、`deps-*`、`step3-*`、`boundary-*`、`closure-*`、`newsimg-*`、`rbr-*`、`hostdeps-*`、`conc-stale-worker-*.exe` 等）。
- 删除成功 331 个，失败 0 个；复查剩余 0 个。
- `git status -sb` 为 `## main...origin/main`，仓库未改动。

## 2026-12-09 · 第三次扫描 pineglow-closure-* 残留（UTC+08）

**背景**：再次扫描 `C:/Users/Administrator/AppData/Local/Temp`，发现 9 个 `pineglow-closure-*` 目录（`closure-extra`、`closure-json-out`、`closure-json`、`closure-real`、`closure-red-css/js/svg`、`closure-unicode`），约 19.5 MB，是 UI 资源闭包测试新生成的夹具；扫描时无 testhost 进程在跑。

**清理结果**：

- 删除 9 个目录，成功 9 个，失败 0 个；复查剩余 0 个。
- 仓库文件未改动。

## 2026-12-09 · 零残留扫描（UTC+08）

**扫描结果**：`C:/Users/Administrator/AppData/Local/Temp` 下 `pineglow-*` 剩余 **0 个**；扫描时无 `testhost` / `Pineglow` / `vstest` 进程在跑。

**处理**：无需清理，未产生临时文件改动；本条仅作复查记录。
