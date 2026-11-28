# HANDOFF · 架构深化 8 项实施记录

2026-11-28（UTC+08） · 实施分支 `arch/deepening` · 目标提交 `17dfb37`

## 范围

按 `architecture-review-2026-11-28.html` 的优先级依次实施 8 项 deepening（Strong → Worth exploring → Speculative），只改隔离工作树 `D:/Projects/_worktrees/arch-deepening`，未碰主工作区、未推送、未打 tag、未发 Release。

## 提交清单

| 顺序 | 提交 | 深化内容 |
|---|---|---|
| 1 | `52bd879` | 资源包族：`PackStorage` 集中 FormatSize/重名/目录/打开；`IPackContentImporter` 把下载与落盘分开 |
| 2 | `f3fed4d` | 存档备份/恢复：`ISaveStore` 注入；`RecoveryStoreSupport` 统一记录 IO；测试钩子从进程全局改为实例级 |
| 3 | `ff2e3c0` | `DownloadSource` 显式值；`Rewrite(url, source)` 成为唯一权威路径，旧入口退为薄适配 |
| 4 | `f3807c9` | Planner：成对输入 + 长度校验；`AfterFailure` 拒绝非法索引 |
| 5 | `10f7af9` | `PathSafetyGuard.IsPathInside` 成为唯一包含判定；路径比较按平台；POSIX 链接重解析 |
| 6 | `595800b` | AI 诊断：每调用 `sendOverride` 取代必需的全局钩子；endpoint 归一化单一来源；`ComposePrompt` 单方法 |
| 7 | `b5b5967` | settings.js：11 个 no-op 变量合并为一个冻结依赖对象 `D` |
| 8 | `90107e8` | `createFallbackApi` 装饰器独立成 seam，可只用两个普通对象测试回退策略 |
| — | `17dfb37` | 刷新 `docs/baseline.md` |

## 门槛证据

实施者工作树 `node scripts/gates.cjs`（日志 `C:/Users/Administrator/AppData/Local/Temp/opencode/arch-final-gates.log`）：

- C# 全量：**1534 通过 / 0 失败 / 0 跳过**（基线 1526，新增 8 项断言）
- 前端全量 + 清单双向断言：**523 通过 / 0 失败 / 0 跳过**（基线 522，新增 1 项）
- CSS token：**78**，三套 CSS 无字面色值/未定义引用/死回退
- UI 资源闭包：通过
- 退出码 0，四道门全绿

## 独立复验（执行者 ≠ 裁判）

由独立 agent 在另一个工作树 `D:/Projects/_worktrees/arch-verify` 以 `17dfb37` 原样复跑（已 `git worktree remove` 清理）：

- `node scripts/gates.cjs` 退出 0；**1534 / 0 / 0**、**523 / 0 / 0**、78 token、闭包通过
- 基线被判定为当前（`基线来自 90107e8，此后只改过文档，数字仍然成立`），无过期告警
- 源码抽查全部命中：`createFallbackApi`、`D` 依赖对象、`DownloadSource`、`PathComparison`/`IsPathInside`、四个新文件、`SendWithRetryOverrideForTest` 仅剩声明与本地别名

原始数字与源码位置见该 agent 的复验回报；本节只是转录，不构成签字。

## 边界

- `FormalPhaseApproval = NOT_GRANTED`：技术通过 ≠ 合入批准 ≠ 发布批准。
- 分支仍在本地工作树，未合入 `main`；合入、提交到目标分支、推送、打 tag、发布均需各自授权。
- 报告 HTML 位于 `C:/Users/Administrator/AppData/Local/Temp/opencode/architecture-review-2026-11-28.html`，不在仓库内。
