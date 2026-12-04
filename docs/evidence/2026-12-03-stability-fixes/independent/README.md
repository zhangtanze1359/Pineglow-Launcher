# 独立复验记录（2026-12-03）

## 结论

技术复验 **PASS**。三项非阻断问题（基线过期、真机 UI 验收脚本漂移、单文件发布残留原生 PDB）以及修复过程中发现的下载页空态缺陷，都在一个全新工作树里重新构建、重新跑门槛后通过。

但按 `AGENTS.md` 的「执行者 ≠ 裁判」，本次复验仍由同一助手执行，只做到了**工作树独立、构建独立、日志独立**，没有做到「另一个人签字」。因此：

- `FormalPhaseApproval` 仍为 `NOT_GRANTED`；本次只完成了合入授权，不等于发布批准。
- 本记录只能作为复验材料，不能替代 Codex / 编排方的独立签认。
- 复验时 `main` 为 `768481a`；复验后已按用户明确授权 ff-only 合入 `489bd70`，未推送、未打 tag、未发 Release。

## 复验环境与边界

- 复验工作树：`D:\Projects\_worktrees\pg-verify1203`（已清理），detached HEAD `489bd70`。
- 对比基线：`main @ 768481a`；修复分支 `stability/fixes-20261203`。
- 系统：Windows；.NET SDK `10.0.301`；Node `v22.23.2`；WebView2 Runtime 可用。
- 未读取或复用执行者工作树里的构建产物；只把执行者的 `README.md` 当“待验声明”，所有数字重新产生。
- 发布机未提供 `PINEGLOW_CURSEFORGE_BUILD_KEY`，产物不含内置 CurseForge Key。

## 提交范围核对

`git diff 768481a..489bd70` 共 4 个文件，+61 / -19：

- `dev/PineglowLauncher/Pineglow.Launcher.csproj`
- `docs/baseline.md`
- `scripts/verify-ui-pages-live.cjs`
- `ui/js/downloads.js`

补充核对：

- `34a910f..489bd70` 只改了 `docs/baseline.md`，符合「基线刷新单独提交」。
- `.github/workflows/*` 改动数为 0。
- 测试文件与 `scripts/test-inventory.txt` 改动数为 0，没有删测试或改断言迁就实现。

## F1：基线过期

`docs/baseline.md` 现在记录：

- 分支：`HEAD @ 34a910f`
- 生成时间：`2026-12-03T08:50:06.770Z`
- C# 1550 通过 / 跳过 0
- 前端 544 通过
- CSS 130 个 token
- UI 资源闭包通过

独立重跑 `node scripts/gates.cjs --require-fresh-baseline`，`exit=0`：

- C#：1550 通过，0 失败，0 跳过（96.9s）
- 前端 + 清单双向断言：544 通过，0 失败（26.9s）
- CSS token：130 个，无字面色值、无未定义引用、无死回退
- UI 资源闭包：PASS
- 基线判定：`基线来自 34a910f，此后只改过文档，数字仍然成立。`

发布完成后再跑 `node scripts/gates.cjs --require-fresh-baseline --only inventory,closure`，`exit=0`，基线仍判定成立。说明 `--require-fresh-baseline` 这道强制门槛没有只靠“文档提交”蒙混，重新跑也过。

## F2：真机 UI 验收脚本适配新导航

脚本源码核对：

- `TOP_VIEWS = ['installations','content','playtime','skins','news','downloads','settings']`
- `SUB_VIEWS = ['home','worlds','servers']`
- `VIEWS` 仍合并为 10 个，验收范围没有缩水。

对全新发布的 EXE 连跑两轮：

- 第一轮：`PASS views=10/10`，downloads 在 2419ms 落到 `state=empty`，3 个成功空态，0 个错误态。
- 第二轮：`PASS views=10/10`，downloads 在 1625ms 落到 `state=empty`，3 个成功空态，0 个错误态。
- 两轮均为：`exceptions=0`、`consoleErrors=0`、`uiAssetFailures=0`、`productLocalFailures=0`。
- 外部依赖噪声：`newsImageProxy=10`、`upstreamNetwork=6`，响应体为 `{"error":"dns_private"}`，按本机外部网络限制记录，不计产品失败。
- 验收脚本 diff 核对：只改导航入口与激活态判定，首屏 30s 超时、逐页容器/文本/异常/资源失败断言均未放宽，没有新增 skip 或把失败改通过的旁路；完整 diff 见 `diff.patch`。

下载页空态缺陷的源码修复也在位：

```js
if (tasks.length === 0) return false;
```

两轮真机验收都能在 1.6–2.4 秒从「加载中…」落到「暂无下载任务」，不再卡死。

## F3：单文件发布残留原生 PDB

从干净工作树重新执行单文件发布，`exit=0`：

```powershell
dotnet publish dev/PineglowLauncher/Pineglow.Launcher.csproj `
  -c Release -r win-x64 --self-contained `
  -o D:\Projects\_worktrees\pg-verify1203\dist-verify `
  -p:PublishSingleFile=true `
  -p:EnableCompressionInSingleFile=true `
  -p:DebugType=None -p:DebugSymbols=false
```

结果：

- 输出目录只有 `Pineglow.Launcher.exe`，没有 UI/ 目录、没有原生 DLL、没有 PDB。
- 递归统计 `*.pdb` 数量为 **0**。
- 构建日志：`R01: 发布目录已清理 PDB 2 个。`
- EXE 大小：53,511,476 字节。
- 本次重建 SHA256：`793696fb7e721cd5418f0ddf0931f97450a49b5edc2cf919a2b84d97e8b9cda5`。

哈希说明：本次重建与执行者产物来自不同工作树、不同构建环境，SHA256 与执行者记录的 `12e822e6...` 不同，但字节数一致、内嵌 UI 指纹一致、所有行为门槛通过。因此本次不以「哈希相等」作为验收条件，哈希只对应各自构建产物。

## 其他回归

- `api-smoke.cjs` 对本次 EXE：`PASS 31/31`，`exit=0`。
- `verify-single-file-standalone.ps1`：`PASS`，19 项检查 0 失败，`exit=0`。
- 冷启动目录只放 EXE + `portable.flag`，真实主窗口标题为 `松光启动器`。
- 内嵌 UI 解包到 `data/UI/1.0.10-6121d224ef52`，与本次工作树 `ui/` 源码逐字节一致。
- `check-release-consistency.cjs`：`exit=0`；csproj `1.0.10` 与 `release-notes/v1.0.10.md` 一致；最新 tag 为 `v1.0.9`；`v1.0.0` 无说明属于历史缺口，不追溯。

## 合入记录（复验后）

2026-12-03 用户明确授权后，从 `main @ 768481a` 执行：

- `git merge --ff-only stability/fixes-20261203`
- 结果：`Updating 768481a..489bd70` / `Fast-forward`，`MERGE_EXIT=0`。
- 合入后 `main @ 489bd70`；`HEAD^{tree}` 与修复分支树均为 `d9f056fc4bb568d4f06e04ad500a90f94ede2e8c`，同一棵树。
- 合入后 `check-release-consistency.cjs` `exit=0`；`gates --require-fresh-baseline --only css-tokens,closure` `exit=0`，基线仍判定成立。
- 未推送、未打 tag、未发 Release；`git tag --points-at HEAD` 为空，最新 tag 仍是 `v1.0.9`。
- `FormalPhaseApproval` 未因本地合入改变，仍为 `NOT_GRANTED`。

## 未覆盖范围

以下真实外部链路仍未验证，不能因为本次 PASS 就写成“全部功能已验收”：

- 微软 / Authlib 真实登录
- Minecraft 真实下载与启动
- CurseForge / Modrinth 真实安装
- 皮肤上传
- 更新下载与替换
- 存档恢复等破坏性操作

## 证据清单

本目录共 39 个文件，约 5,375,929 字节：

- `commit-review.log`：提交范围、文件清单、workflow/测试改动核对
- `diff.patch`：三个代码/脚本修复的完整 diff，用于核对是否放宽断言
- `gates.log`：四道门 + `--require-fresh-baseline` 原始输出
- `gates-post-publish.log`：发布后基线/前端/闭包复跑
- `publish.log`：单文件发布与 PDB 清理原始输出
- `artifact.txt`：EXE 路径、字节数、SHA256
- `api-smoke.log` / `api-smoke.json`：31/31
- `ui-live.log` / `ui-live.json` 与 `ui-live/`：第一轮 10/10 与 10 张截图
- `ui-live-run2.log` / `ui-live-run2.json` 与 `ui-live-run2/`：第二轮 10/10 与 10 张截图
- `standalone.log` / `standalone-cold-start.json`：冷启动 19/19、窗口标题、UI 指纹、逐字节比对
- `release-consistency.log`：版本一致性
- `source-facts.log`：基线内容、csproj 目标、下载空态守卫、导航常量、测试改动核对
- `merge.log`：ff-only 合入前后 HEAD、树哈希、未推送/未打 tag 标记
- `post-merge.log`：合入后版本一致性与基线新鲜度复跑

本目录和上级修复证据目录目前都是主工作区的未跟踪文件，没有提交到任何分支。
