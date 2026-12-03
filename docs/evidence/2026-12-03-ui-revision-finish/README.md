# 2026-12-03 UI 改版收尾 · 验收证据

## 1. 本轮目标

把 2026-12-02/03 原型改版中没改到、改坏、只换皮的界面收尾：

- 实例设置 / Mod 管理 / 恢复区统一为右侧抽屉；
- 实例子页签补计数；
- 存档页、服务器页去掉重复页头；
- 实例「⋯」与首页「更多启动选项」改为锚定下拉；
- 顶栏「恢复区」打开选中实例的恢复区。

范围差异见 `docs/handoff/UI-REVISION-DEVIATIONS-2026-12-03.md`。

## 2. 提交

| 提交 | 内容 |
|---|---|
| `d5487f4` | 改版基线（仅本地，未推送） |
| `f4f808c` | P0：实例设置 / Mod / 恢复区抽屉 |
| `318a0c3` | P1：页签计数、单页头、恢复区入口 |
| `ee50af2` | P2：实例与启动锚定菜单 |
| `4aac417` | 页签计数复用列表结果，恢复区默认抽屉 |
| `83e0220` | 新增 UI 收尾契约测试并登记清单 |
| `11535cd` | 首页按当前页签补拉计数 |

文档与证据在本文件所在提交中单独入库。

## 3. 改动文件

- `ui/css/redesign.css`
- `ui/js/instance-settings.js`
- `ui/js/launcher.js`
- `ui/js/sidebar-instances.js`
- `ui/tests/ui-revision-finish.test.cjs`（新增）
- `scripts/test-inventory.txt`

## 4. 验证命令与结果

### 4.1 前端全量（主工作区）

```text
node scripts/run-inventory-tests.cjs
exit code: 0
[inventory] 清单校验通过：node 测试 38 个，C# 项目 1 个，磁盘发现一致 38 个
tests 544
pass 544
fail 0
```

### 4.2 四道门全量（`D:/Projects/_worktrees/ui-revision-finish-20261203`）

```text
node scripts/gates.cjs
exit code: 0

✔ csharp      PASS  (86.5s)   失败 0，通过 1550，跳过 0
✔ inventory   PASS  (27.4s)   544 pass / 0 fail
✔ css-tokens  PASS  (0.1s)    130 个 token，无字面色值、无未定义引用、无死回退
✔ closure     PASS  (0.1s)    figma.css / pineglow.css / redesign.css 闭包完整
```

### 4.3 针对性回归

```text
node --test ui/tests/launcher-ui-pure.test.cjs ui/tests/ai-diagnose.test.cjs
  ui/tests/prelaunch-guide.test.cjs ui/tests/save-recovery-ui.test.cjs
  ui/tests/launcher-v5.test.cjs ui/tests/goal-core-flow.test.cjs
  ui/tests/instance-removal.test.cjs
exit code: 0
tests 155 / pass 155 / fail 0

node --test ui/tests/goal-core-flow.test.cjs ui/tests/instance-removal.test.cjs
exit code: 0
tests 38 / pass 38 / fail 0

node --test ui/tests/file-recovery.test.cjs ui/tests/feature-state-regression.test.cjs
exit code: 0
tests 26 / pass 26 / fail 0

node --test ui/tests/ui-revision-finish.test.cjs
exit code: 0
tests 5 / pass 5 / fail 0
```

### 4.4 基线

```text
node scripts/gates.cjs --baseline
exit code: 0
基线已写入 docs/baseline.md（HEAD 11535cd）
```

## 5. 视觉验收

环境：headless Edge + `ui-preview`（`data-pineglow-product` 关闭，mock API），非真实 WebView2。

| 检查 | 1440×900 | 1024×768 | 480×800 |
|---|---|---|---|
| 首页页签计数（8 / 6 / 87） | ✔ | ✔ | ✔ |
| 实例「⋯ 更多」锚定菜单 | ✔ | ✔ | — |
| 首页「▾」启动菜单 | ✔ | ✔ | — |
| 存档页单页头 | ✔ | ✔ | — |
| 服务器页单页头 | ✔ | ✔ | — |
| 实例设置右侧抽屉 | ✔ | ✔ 560px | ✔ 全宽 |
| Mod 管理右侧抽屉 | ✔ | ✔ 560px | — |
| 恢复区右侧抽屉 | ✔ | ✔ 560px | — |
| 实例卡片「⋯」锚定菜单 | ✔ | ✔ | — |

抽屉内横向滚动检查：`scrollWidth == clientWidth`（1440 与 1024 均为 559/559）；480 宽下页面 `scrollWidth - innerWidth = 0`。

截图目录：`screenshots/`，共 20 张（01–09 各 1440/1024 两档，10–11 为 480 宽补充）。

## 6. 未验证 / 已知限制

- 未在真实 WebView2 宿主内人工点击；视觉证据来自 headless Edge + mock。
- 文件页签仍是“打开系统目录”，没有文件树（需要后端只读枚举 API）。
- 内容 / 实例设置仍是抽屉，不是页签内联。
- 启动菜单只含真实动作：启动前检查、实例设置、打开日志目录、打开游戏目录；未接离线启动 / 模拟崩溃 / 诊断包。
- 菜单靠近视口底部时向上翻转，属于预期定位行为。

## 7. 结论边界

四道门与前端全量均绿；视觉证据覆盖主要页面与抽屉。真实宿主点击链路仍需在 WebView2 内复验，不能把本目录当作端到端验收。
