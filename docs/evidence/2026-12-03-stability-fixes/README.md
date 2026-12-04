# 2026-12-03 稳定性问题修复记录

- 起点：`main @ 768481a`
- 修复工作树：`D:/Projects/_worktrees/pg-fix1203`
- 本地提交：
  - `6430b61` fix(ui): 下载任务为空时落空态，不再卡在加载占位
  - `aba720d` test(ui): 真机逐页验收适配实例工作台子页签
  - `34a910f` build: 单文件发布后清理原生 PDB
  - `489bd70` docs: 刷新基线（C# 1550 / 前端 544 / CSS 130）
- 边界：复验时未推送、未打 tag、未发 Release；独立复验已完成，见 `independent/README.md`；2026-12-03 经用户明确授权 ff-only 合入 `main @ 489bd70`。`FormalPhaseApproval = NOT_GRANTED`，正式发布仍需单独批准。

## 结论

上一轮登记的三个非阻断问题都已闭环：基线刷新、真机 UI 验收脚本适配新导航、发布目录 PDB 清理。

修复过程中，更新后的真机验收脚本又暴露了一个真实 UI 缺陷：**下载页在任务列表为空时会永久停留在「加载中…」**，不显示「暂无下载任务」空态。该缺陷已一并修复并纳入本轮证据。

## 修复 1 · 基线过期

- `docs/baseline.md` 从 `11535cd` 刷新到代码修复提交 `34a910f`
- 刷新时四道门全绿：C# **1550 通过 / 0 失败 / 0 跳过**；前端 **544 通过**；CSS **130 token**；资源闭包通过
- 提交 `489bd70`（只改 `docs/baseline.md`）之后再跑 `node scripts/gates.cjs`，判定：
  `ℹ 基线来自 34a910f，此后只改过文档，数字仍然成立。`
- 原始日志：`gates-run1.log`、`gates-baseline.log`、`gates-after-baseline.log`

## 修复 2 · 真机 UI 验收脚本适配新导航

`scripts/verify-ui-pages-live.cjs` 原先按「10 个一级导航」点击，改版后侧栏只有 7 个一级项，`home / worlds / servers` 变成「实例工作台」的子页签，脚本在首个等待点就会超时。

修改内容：

- 导航契约拆成 `TOP_VIEWS`（7 项）与 `SUB_VIEWS`（home / worlds / servers），`VIEWS` 仍按 10 个视图计数
- 一级视图点 `.nav-item[data-nav]`；子页签视图先点「实例工作台」，再点 `#view-installations [data-subtab]`
- 激活态判定：一级视图看侧栏 `active`；子页签视图同时要求父级高亮和当前视图内同名子页签 `active`
- 首屏就绪条件从 `data-nav="home"` 改为 `data-nav="installations"`

验证：对最终 EXE 连续跑两轮，均 **PASS 10/10**，无未捕获异常、无 console.error、无本机资源失败。

- 日志：`ui-live.log`、`ui-live-run2.log`
- 报告：`ui-live.json`、`ui-live-run2.json`
- 截图：`ui-live/`、`ui-live-run2/`

### 附带修复 · 下载页空态

更新后的脚本第一次跑时 9/10，downloads 在 75 秒后仍是 `loading`。真实 DOM 显示版本列表已加载，但「下载任务」区一直停在「加载中…」；同时 `SG.downloads.getState()` 已经是 `tasks.status = ready`。

根因：`paintTasksIncremental` 在任务列表为空时，DOM 里是 `.loading-state`（0 个 `.dl-task` 节点），与 0 个任务长度相等，被误判为「结构没变」直接返回 `true`，loading 占位因此永远不会被空态替换。

修复：任务列表为空时强制走整块重绘（`ui/js/downloads.js`，提交 `6430b61`）。修复后 downloads 在 **2.0 秒**内落到成功空态，两轮真机验收均通过。

## 修复 3 · 发布目录残留原生 PDB

`Pineglow.Launcher.csproj` 新增 `RemoveNativePdbsFromPublish`：`PublishSingleFile=true` 时，在 `Publish` 之后删除 `$(PublishDir)**\*.pdb`。

验证：重新发布后目录里只剩 `Pineglow.Launcher.exe`（53,511,476 字节），构建日志输出 `R01: 发布目录已清理 PDB 2 个。`。`release.yml` 原有清理未改动，保留为第二道保险。

- 日志：`publish.log`
- 该 EXE SHA256：`12e822e6057f121486694b7779808a47091331e493c7c3de6a72195fd943de4a`

## 回归验证

- 四道门：`34a910f` 上 1550 / 544 / 130 / 闭包全过；`489bd70` 上基线判定仍成立
- API 冒烟：**31/31 PASS**
- 单文件独立冷启动：**PASS**，19 项检查 0 失败；主窗口标题 `松光启动器`；内嵌 UI 指纹 `1.0.10-6121d224ef52`，与源码 `ui/` 逐字节一致
- 真机逐页验收：两轮均 **10/10 PASS**

原始日志：`api-smoke.log`、`standalone-cold-start.log`、`standalone-cold-start.json`

## 未覆盖与后续

- 真实微软/Authlib 登录、Minecraft 下载与启动、CurseForge 真实安装、皮肤上传、更新替换仍未做端到端真机操作
- 本机发布未注入 CurseForge Key；新闻图片接口在本机因 `dns_private` 被策略拒绝，属于外部网络环境限制，不计产品失败
- 已按用户明确授权 ff-only 合入 `main @ 489bd70`；仍未推送、未打 tag、未发 Release，正式发布仍需单独批准
