# v1.1.0 发布说明定稿草案 · 发布前核对（2026-12-11，L4）

> 状态：**定稿草案，未冻结**。本文件不是发布批准，也不改变版本号 / tag / Release / CDN / update.json 的任何状态。
> 配套产物：`release-notes/v1.1.0.md`（发布说明定稿草案，可直接被 `scripts/get-release-notes.ps1` 读取）。
> 范围依据：`docs/v1.1.0-候选冻结-2026-12-10.md`、`docs/release-notes-v1.1.0-draft.md`、`docs/release-notes-v1.1.0-upgrade-guide-draft.md`、`git log v1.0.17..main`。

## 1. 逐条落地核对（写入 `release-notes/v1.1.0.md` 的每一条都要能在 main 指到提交）

核对基线：`main@82435dc`（本工作树 `cindy/humble-knuth`，已 ff 到 main）。

| 发布说明条目 | 落地提交 | 是否在 main |
|---|---|---|
| 删除本地版本 | `02221c0` | ✅ |
| 导出实例 `.mcm` | `1cffd71`（失败路径残留用例 `48ee366`） | ✅ |
| 本地 Mod 导入 | `6ffb637`、`df91c11`、`3d1745f`、`5021ee8` | ✅ |
| 资源包 / 光影管理 | `2fd2416` | ✅ |
| 退出后备份四态 / 取消 / 重试 / 目录协调 | `49808a5`、`e59ed2d` | ✅ |
| 存档删除可恢复（中断收尾） | `a3eb7fd` | ✅ |
| 手选 Java（含 javaw 探针） | `5f3c277`、`f701ebb`、`95f20dc` | ✅ |
| **披风预览** | `c589883`、`b90441b`（分支 `feat/l2-20261210`） | ❌ **未合入** |
| **导出启动脚本** | `ccf8cc5`（+ `96b05a5` api-reference 同步，分支 `test/l3-20261210`） | ❌ **未合入** |

**含义**：`release-notes/v1.1.0.md` 现在写的是「按计划发版时应有的样子」。上表最后两行在合入 main 之前，这份说明书不能用于打 tag——否则发布页会承诺两个用户点不到的功能。合入后无需改文案，只需重新跑一遍下面的核对。

补充事实（避免误判）：

- 披风预览的 `CapePreviewTests` 13 例、`cape-preview.test.cjs` 11 例只在 L2 分支上跑过；**带披风账号的真机链路尚未验证**（`c589883` 提交说明自述「待账号后补」）。发布说明只描述了界面行为与代理策略，未声称真机通过。
- 导出启动脚本的真机证据在 L3 侧（离线 200 / 在线 409 / 菜单置灰），但该分支自实现的验收未由他人独立复核；`T-26` 在看板上记为 done，实际风险是「代码不在主干」而非「代码不可用」。
- 日志查看器（T-29）按 W3 方案 A 裁出 v1.1.0、顺延 v1.2，发布说明的「已知问题」已按此写明，不再列进主要更新。

## 2. 把 csproj 抬到 1.1.0 的改动清单（**本轮未执行**）

只有一处必改文件，另有一处建议同步：

**① 必改：`dev/PineglowLauncher/Pineglow.Launcher.csproj`**

- 第 27 行：`<Version>1.0.16</Version>` → `<Version>1.1.0</Version>`。
- 在第 26 行那条 `v1.0.14` 注释之后、`<Version>` 之前**追加一条版本注释**，与既有的 11-20 / 11-23 / 11-24 / 11-26 / 11-30 / 12-10 注释同格式：

  ```xml
  <!-- 2026-12-11：v1.1.0 日常管理体验版。删版本、导实例、本地 Mod 导入、资源包/光影、
       披风预览、退出备份四态、手选 Java、导出启动脚本。详见 release-notes/v1.1.0.md。 -->
  ```

- 该文件里的 `<AssemblyVersion>` / `<FileVersion>` / `<PackageVersion>` 均不存在，`<Version>` 是唯一来源（文件头注释已如此声明），**不要另加**。

**② 必须同步：`docs/baseline.md`**

- `scripts/gates.cjs` 的 `isGateSensitive()` 把 `release-notes/` 也算成「影响门槛的文件」（除 `docs/` 与几个根文档之外都算）。所以**只加一份 `release-notes/v1.1.0.md` 也会让基线变旧**，即使测试数量一条都没变。
- 结论：版本号与说明提交合入后，由 L5 在 `_worktrees/` 跑 `node scripts/gates.cjs --baseline` 重刷一次，把基线 commit 指向新的 HEAD；否则 `gates.cjs` 每次跑都会提示「基线已过期」。
- 本条是本轮实测推断（读 `isGateSensitive()` 得出），未在本分支重跑四道门验证——重跑是 L5 的活。

**③ 不需要动的地方（已核对，避免多改）：**

- `README.md` 没有写死版本号，只有 Releases 链接。
- `ui/js/*` 的版本显示读 `STATE.config.appVersion`（运行时注入），不写死。
- `.github/workflows/release.yml` 用 tag 算版本（`Compute version (from tag)`），并用 `/p:Version=<tag 版本>` 覆盖构建，再断言程序集版本 = tag 版本；**所以 csproj 抬号不是构建的前提，抬号是为了让 `check-release-consistency` 与 tag 树自洽**。
- `Directory.Build.props` 不存在；没有第二处声明版本。

**④ 抬号后的预期检查结果（推演，未执行）**

- `node scripts/check-release-consistency.cjs`：csproj=1.1.0 · 最新说明=v1.1.0.md · 最新 tag=v1.0.17 → exit 0（tag 自身带说明这条不受影响）。
- 若只加 `release-notes/v1.1.0.md` 而不抬 csproj（即当前分支状态）：也是 exit 0，但会留下「说明比 csproj 新」的隐性格差；建议两者同提交。

## 3. 打 tag 前的门（顺序不可倒）

1. **两条待合入进 main**：`feat/l2-20261210`（`c589883`、`b90441b`）与 `test/l3-20261210`（`ccf8cc5`、`96b05a5`）经 L0 合并；合并后重跑四道门。
2. **独立复核**：披风预览需他人复核（含带披风账号真机），导出启动脚本需他人复核；执行者不自签。
3. **四道门在 `_worktrees/` 下全绿**。
4. **版本号与说明同提交**：csproj 抬到 1.1.0 + `release-notes/v1.1.0.md` 同一次提交，`check-release-consistency` exit 0。
5. **重刷基线**：这次提交碰的是 `dev/` 与 `release-notes/`，都算门槛敏感，由 L5 跑 `gates.cjs --baseline`，让 `docs/baseline.md` 的 commit 等于新 HEAD。
6. **阶段审批**：`docs/v1.1.0-候选冻结-2026-12-10.md` §7 检查单逐项勾选，L0 放行。
7. **L4 明确授权**：打 tag / 推 tag / 发 Release 三项分别授权；本轮与上一轮均未获授权，故未执行。

## 4. 与既有发布链口径的关系（提醒，不是本轮改动）

- 新版本目录 `releases/v1.1.0/` 与前序版本目录互不覆盖，沿用 v1.0.15 起的策略。
- 下一次发版是**竞态修复 `362f4c7` 落地后第一次真正跑新镜像脚本**的发版（v1.0.17 的 tag 树里没有 `362f4c7`），T-10 的复验要盯 Gitee `update.json` 写入那一步。
- 不复用任何已存在的版本号：`v1.0.15`（`6632e91`）与 `v1.0.16`（`3374f2ec`）的 tag 目标不在 main 谱系上；`v1.0.17`（`642159c`）在 main 历史里，但它的树不含竞态修复 `362f4c7`。重切旧版等于 force-move + CDN 同 key 覆盖，不要做。
