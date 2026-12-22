# 松光启动器 v2 外壳拆分计划（09-shell-split-plan）

> 来源：t4 复核 F9（`v2-shell.js` 单体 2,518 行 / 47 个顶层函数 / bindEvents 575 行 / 单个委托 click handler 388 行，
> 4 个列表各自重复行模板）。本文件给出**可执行的文件边界、行数预算、脚本顺序与门禁**；
> 修复轮已先落地「低风险、无行为变化」的第一步（公共模板 `v2-tabs-common.js`），其余按下面顺序迁移。
> 约束：`ui/index.html` 路由不动；v2 页面脚本只加在 `ui/v2.html`；任何步骤都必须保持 `scripts/gates.cjs` 四门全绿。

## 1. 现状度量（2026-12-22，分支 `feat/v2-p1-workspace`）

| 文件 | 行数 | 顶层函数 | 说明 |
|---|---|---|---|
| `ui/v2/v2-workspace-core.js` | 308 | 纯函数 | 已拆：启停命名/校验/三态判定/日志错误行/更新行 |
| `ui/v2/v2-tabs-common.js`（本轮新增） | 109 | 2 | 已拆：`stateBlock` + `renderListRow` 公共模板 |
| `ui/v2/v2-shell.js` | 2,792 | 84 | 待拆：状态、加载、7 页签渲染、事件、命令面板、联动 |
| `ui/v2/v2-system-theme.js` | — | — | 系统主题派生（已独立，不动） |

拆分后单体里仍然超预算的两块（t4 实测口径）：

- `bindEvents()` 约 600 行（窗口/侧栏/侧栏筛选/菜单/页签/设置/状态坞/命令面板/键盘全在一个函数）；
- 单个委托 `click` handler 约 381 行（按元素逐个 `closest()` 分支）。

## 2. 目标文件与行数预算（每个 ≤400 行）

| 目标文件 | 承载职责 | 预算 | 依赖方向 |
|---|---|---|---|
| `ui/v2/v2-tabs-common.js` | `stateBlock` / `renderListRow` / 表格头模板 | ≤400（现 109） | 无（只接收已转义字符串与回调） |
| `ui/v2/v2-tabs-lists.js` | 模组 / 存档 / 服务器 / 光影与资源包 4 个列表页签渲染 + 列表键盘选择 | ≤400 | core / tabs-common |
| `ui/v2/v2-tabs-media.js` | 截图网格 + 大图预览 + 日志与诊断（含错误态） | ≤400 | core / tabs-common |
| `ui/v2/v2-tabs-settings.js` | 实例设置表单（草稿、行内校验、保存） | ≤400 | core / tabs-common |
| `ui/v2/v2-events.js` | 事件注册表：`window/ document` 绑定；click 分支改为 `[data-v2-action]` 动作表 | ≤400 | 由 shell 注入 state/render/actions |
| `ui/v2/v2-shell.js` | 外壳：主题、侧栏、状态坞、命令面板、运行态轮询、装配 | ≤400 | 上述全部 |

> 依赖注入原则：子模块不读 `STATE` 全局；shell 在 init 时 `configure({ getState, actions, render })`，
> 与 `v2-workspace-core.js` / `v2-tabs-common.js` 的工厂模式一致，测试可直接 `require` 并断言纯输出。

## 3. 顺序与门禁

1. **已落地（本轮）**：`v2-tabs-common.js` + `v2.html` 脚本顺序 + 4 个列表改用 `renderListRow` + `stateBlock` 收进公共模块。
   验证：`node --test ui/tests/v2-workspace-tabs.test.cjs`（R8 断言公共模块存在、4 处调用、≤400 行、脚本顺序）。
2. **下一步（拆分轮 A）**：迁出 `v2-tabs-settings.js`（设置表单 + 校验最内聚，风险最低），shell 只保留 `renderInstanceSettingsTab` 的装配调用。
3. **拆分轮 B**：迁出 `v2-tabs-lists.js` / `v2-tabs-media.js`；列表键盘导航改为由子模块导出 `moveActiveRow` / `activateRow`。
4. **拆分轮 C**：`v2-events.js` 只保留事件表；shell 的 click 分支统一改成
   `data-v2-action="..."` → `ACTIONS[action](ctx)`，删除连续 380 行 `closest()` 链。
5. 每一步：
   - `ui/v2.html` 按 `v2-system-theme → v2-workspace-core → v2-tabs-common → v2-tabs-* → v2-events → v2-shell` 顺序加 `<script>`；
   - `node scripts/gates.cjs --only inventory,closure` 必须 PASS（closure 逐条核对 `v2.html` 引用的文件存在）；
   - `ui/tests/v2-workspace-tabs.test.cjs` 的静态结构断言随选择器迁移同步更新（例如 `renderListRow` 调用点计数、脚本顺序）；
   - 严禁在迁移中改变选择器契约：`data-v2-tab` / `data-pack-toggle` / `data-shot-open` / `data-set-field` / `data-state-action` 全部保持不变；
   - 单文件 ≤400 行由新增断言守护（`R8` 已断言 common ≤400；后续模块加入同一断言表）。

## 4. 回滚

- 拆分提交按轮次独立提交（每轮一个 commit，只移动代码不改变行为）；
- 若某轮导致 smoke 场景失败，`git revert <该轮 commit>` 即可回到上一轮的 v2-shell 单体，
  `docs/design/v2-2026-12/scenarios/phase1.json` 与 mock 服不随之回滚（它们不依赖文件布局）。
