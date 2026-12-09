# T-09 A2：v1.0.17 tag 重指 642159c 并重建

执行时间：2026-12-10 04:07–04:21（UTC+8）
执行线：L4 发布 / 更新链
授权：用户选定 A2（看板 `.cindy/coordination/board.md` 2026-12-10 04:12 变更记录）；执行前已备份 Release 资产、CDN 对象与 Gitee `update.json`。

## 执行前

- tag `v1.0.17`：轻量 tag，指向 `18b56e3`；该树 csproj 1.0.16，无 `release-notes/v1.0.17.md`。
- GitHub Release `v1.0.17`：id `475721355`，3 个资产；exe sha256 `9ae788b19ce91996f2a6552e57057ce5e940c8c284de2bff9ebaf7d1c963e89d`，size 53,597,667。
- CDN `releases/v1.0.17/…exe`：HTTP 200，ETag `61decb2398b3836b41dc06465f862300`，size 53,597,667。
- Gitee `update.json`：version 1.0.17，sha256 `9ae788b1…`，size 53,597,667。
- 备份位置：`C:/Users/Administrator/AppData/Local/doubao_cli/agent_mode/4484270918741546/workspace/t09-20261210-backup/`（含 Release 三资产、CDN 全文、Gitee 原文、`snapshot.json`；备份未入库）。

## 执行

1. `PATCH /repos/zhangtanze1359/Pineglow-Launcher/git/refs/tags/v1.0.17`，`sha=642159c9871786ea44f4d123366dbfb801f726b8`，`force=true`。
2. tag ref 更新触发 Release workflow run `48394074325`（event `push`，headSha `642159c…`，created `2026-12-09T20:08:04Z`）。
3. `verify` job：`20:13:59Z`–`20:18:12Z`，success（含前端、C# 测试、资源闭包与清单门槛）。
4. `release` job：`20:18:15Z`–`20:20:27Z`，success；全部步骤 success，包括 CDN 上传、Gitee 镜像、manifest 校验、Create GitHub Release。

## 执行后

- tag `v1.0.17` → `642159c9871786ea44f4d123366dbfb801f726b8`；tag 树 csproj `<Version>1.0.17</Version>`，`release-notes/v1.0.17.md` 存在。
- Release 资产仍为 3 个；exe sha256 仍为 `9ae788b1…`，size 53,597,667（本次重建产物与旧产物字节一致）；资产 `updated_at` 为 `20:20:21Z`–`20:20:23Z`，Release `updated_at` 为 `20:20:23Z`。
- CDN ETag 仍为 `61decb2398b3836b41dc06465f862300`，size 53,597,667。
- Gitee `update.json` 仍为 version 1.0.17 / sha256 `9ae788b1…` / size 53,597,667。
- `check-release-consistency`：exit 0（仅保留 v1.0.0 历史缺口 warning）。
- `check-gitee-mirror --tag v1.0.17 --cdn-base <CDN>/releases/v1.0.17 --full`：七项全绿，exit 0。

结论：A2 完成。因重建产物与旧产物 sha256 完全相同，Release / CDN / Gitee 三方均未发生内容变化，无需回滚；T-09 的“tag 树与发布产物版本一致、说明在 tag 树里、consistency 退出 0”三条均已满足，待 L5 独立复核后关闭。

## 原始输出

- `release-consistency.txt`
- `gitee-mirror-full.txt`
- `run-48394074325.json`
- `release-v1.0.17.json`
- `tag-tree-version.txt`
- `tag-tree-notes-exit.txt`

## T-10 观察

镜像竞态修复 `362f4c7`（03:09:34）后，已有两次 Release 运行：v1.0.17 重建 `48386145946`（19:38Z）与本次 A2 `48394074325`（20:20Z）。两次结束后 Gitee `update.json` 均与 GitHub 清单一致；本次 `--full` 七项全绿。可作为 T-10 的连续两次观察证据，但是否按“同一版本两次重建”计入验收，需 L5/L0 判定。
