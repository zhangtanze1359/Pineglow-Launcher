# HANDOFF · UI/UX + 前后端一致性 + 动效优化（Wave3，2026-11-29）

用户决策：动效以"肉眼连续无跳变"为验收线（不上 rAF 插值）；契约文件位置由执行者定；
旧 CSS 层冻结、渐进收敛（不做一次性合并）。

## 落地内容（分支 `wave3/uiux-motion`，已合入 main → `ed296c2`）

| 提交 | 内容 |
|---|---|
| `d4c6a75` | 动效 + 契约 + 冻结横幅（8 文件，+715/-19） |
| `ed296c2` | 基线刷新（C# 1541 / 前端 526 / CSS 82 token） |

### 1. 动效（Track 1）
- `redesign.css :root` 新增 4 个 motion token：`--motion-fast/.12s`、`--motion-med/.2s`、
  `--motion-slow/.3s`、`--ease-out`。旧层字面时长暂不动（冻结渐进，后续收敛）。
- 进度条双层解耦：外层只做 `width` 过渡，流动条纹改 `::after` 的 `transform: translateX`
  循环（合成器属性），替代原来的背景位移动画（paint 路径）。完成态仍切实色绿。
- 下载页任务区增量更新：`paintTasksIncremental` 按 `data-task-id` 只改已有节点的
  `width`/状态文本/类；新增/消失/错误/空态才整块重绘。transition 不再被重置。
- 全站 `prefers-reduced-motion` 兜底（`*` 动画压到 .01ms）；旧层各自的 reduce 规则
  后续向此处收敛。

### 2. 前后端一致性（Track 2）
- 契约位置定在 **`docs/api-inventory.json`**（机器可读）＋生成器
  **`scripts/gen-api-inventory.cjs`**（以后端 `LocalApiService.Routing.cs` 的
  `ApiRoute` 登记为唯一来源，用法 `--check` 做一致性校验）。本次 88 条路由。
- `api.js` 回退白名单从 `startsWith('get')` 前缀规则改为 20 项显式集合
  `READONLY_METHODS`（行为与旧规则完全一致，已用新测试钉住）。
  新增只读端点必须登记，否则静默不回退——测试会红。
- `api-contract.test.cjs` 新增一致性测试：白名单集合恰好覆盖 live 的
  `get*` + `searchContent` 方法面。
- 旧文档 `docs/api-reference.md` 保持不动（已被标记过期，不作为判据）。

### 3. CSS 冻结（Track 3 起步）
- `figma.css` / `pineglow.css` 顶部加冻结横幅：只删不加，新样式一律写
  `redesign.css`；删一处重复必须跑通 css-tokens + closure。
- 本次未删任何旧规则（零回归风险），收敛按"toast → scrollbar →
  focus-visible → 断点"顺序后续进行。

## 验证
- 实施工作树四门全绿：**C# 1541/0/0、前端 526/0/0（+1 新测试）、
  CSS 82 token（+4 motion token）、闭包通过**，exit 0。
- 独立 agent 在 `wave3-verify` 以 `ed296c2` 重跑：同样全绿，基线判定当前；
  7 处源码抽查全中。
- 途中真实踩坑：注释里的 `api-contract.test.cjs` 字面量被资源闭包检查器
  当成文件引用导致 5 项失败 + closure 红；改写注释后全绿。
  另有一处 `content-icon.test.cjs` 字面量（`api.js:991`，2026-11-17 旧有）
  经 `git blame` 确认与本轮无关，闭包检查对其 exit 0，未动。

## 边界与后续
- 未做事项：hover 位移体系收敛（保留原样，只收了 token 入口）、
  三态组件统一（loading/error/empty 仍各页自理）、断点统一、
  `api-reference.md` 重写——均留给后续周期，每项独立成轮。
- `docs/api-inventory.json` 含 `generated` 时间戳，再次生成会有时间戳 diff；
  `--check` 只比路由集合，不受影响。
- 未推送、未打 tag、未发 Release；`FormalPhaseApproval=NOT_GRANTED`。
