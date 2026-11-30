# v1.0.10 四线并行接口契约（架构师定 · 2026-11-27）

目的：今晚四条线并行改同一批热点文件（launcher.js / api.js / i18n.js / downloads.js / CSS），先定接缝再动手，防止互相覆盖与重复轮询。基线：v1.0.9 发布态（47aa97e / tag v1.0.9）。主树产品文件只读，各线在自己工作树实施，按本契约对齐后合流。

## 契约 A · 下载任务状态单一来源（P1 主页队列 + 进度实时）

- 后端 `GET /api/downloads`（`HandleListDownloadsAsync`）已是唯一任务清单来源，前端 `SG.api.getDownloads()` 已封装——**不新增后端接口**。
- 前端建**唯一订阅层**（建议挂 `SG.downloads` 状态仓库：内存单例 + 轮询）：
  - 轮询间隔 ≥ 1 秒；仅当「有 queued/downloading 任务或页面可见」时轮询，空闲即停，不给首屏加同步请求；
  - 变更时通知订阅者。主页队列（`refreshHomeQueue`，现仅 bindHome 渲一次）与下载页（`downloads.js` 的 `#dlTasks`）都改为订阅该仓库取数，不再各自拉取；
  - 进度口径只定义一处：`pct = loaded / total`（api.js 映射层），队列条与详情条同源。
- UI/UX 的动效**只消费 progress 数值**（CSS 过渡随宽度平滑），不得自起轮询或另存状态。

## 契约 B · 新手术语与文案（P2 术语不友好）

- 面向用户的字符串一律走 `i18n.js` 的键（`t()`），**中英双语成对**；UI/UX 出术语替换/解释清单 → 产品经理定口径 → 落点只在 i18n.js 与键引用处，不散改 HTML 模板。
- 解释型内容用短气泡（title/aria 或轻量 tooltip），不加弹窗层级。

## 契约 C · 进度条动效（P2 干巴巴）

- DOM 结构冻结：`.home-task-track > span`（主页）与下载页任务条由前端写 `width`；UI/UX 只**加类与 CSS**（渐进填充 / 流光 / 完成反馈），不改结构、不引依赖；
- 样式必须过 css-tokens 审计（78 个 token，无字面色值）；动效尊重 `prefers-reduced-motion`。

## 冲突面与合流顺序

| 文件 | 动它的线 | 合流顺序 |
|---|---|---|
| `dev/.../LocalApiService*.cs`（P0 若需后端） | 核心开发 | ① 最先合 |
| `ui/js/api.js` | 前端 | ② |
| `ui/js/launcher.js`（队列渲染） | 前端 | ② |
| `ui/js/downloads.js` | 前端 | ② |
| CSS（动效） | UI/UX | ③ |
| `ui/js/i18n.js`（术语键） | UI/UX + 产品 | ④ 最后合（纯文案，冲突面最小） |

P0 启动修复若落前端，先在频道声明再动 api.js/launcher.js。

## 今晚冻结不动的面（防退化 + 防屎山扩散）

- `game-status` / 退出观察窗口 / `exitEventBase` 分界（r10 刚发版，秒退提示链路）；
- update.json / 双源发版链 / 四道门结构 / `LocalApiService` 拆分守卫（单文件 ≤600 行、只许 partial class LocalApiService）；
- **不做任何架构重构**（架构扫描的加深候选另出报告，进 v1.0.11+，今晚不占带宽）。

## 复审口径（架构师签字点，对齐 17:00 冻结时间表）

1. 冻结后预审：改动面 = 六条反馈，无顺手重构；接缝符合本契约；
2. 合流后复审：各线回归钉在位、四门计数如实、三条退出边界不倒退、P0 修复不碰退出观察链；
3. 发布前放行签字。任何一条不满足即回该线返工，不带伤发布。
