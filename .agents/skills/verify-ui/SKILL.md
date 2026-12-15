---
name: verify-ui
description: 改完 UI（CSS/JS/HTML）准备声称完成、可以提交、或请 qa/lead 验收之前必须先读。把「看起来变了」变成可执行的断言与真实渲染证据。
---

# verify-ui · 松光启动器

> 原则：能被执行的验证才算验证。DOM 单测、静态 token 门禁、浏览器预览、真实 WebView2 是四层，不能互相冒充。

## 何时必须用

- 改 `ui/**`（CSS / JS / HTML / 测试）后，任何「改好了 / 可以合了」之前。
- 收到视觉修复意见（pixel / qa / 用户截图）时：先复现，再改，再把判定写成断言。

## 前置

- **工作目录**：在 `_worktrees/<你的工作树>` 里跑，不要在 `D:/Projects/松光启动器` 主工作区直接跑 `dotnet test`（AGENTS.md 已记录沙箱假失败）。
- **先读** `docs/feature-map.md`：从用户视角怎么到达、稳定选择器、期望状态。**不要猜选择器。**
- 环境：Node ≥ 22；本机 Edge 在 `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`；`TEMP`/`TMP` 指 D 盘。

## 命令（按改动范围选，全部要留输出）

1. UI 必跑三门（在仓库根）：
   ```
   node scripts/gates.cjs --only inventory,css-tokens,closure
   ```
2. 纯前端真实点击/断言/截图（零依赖 CDP，对带本地 mock `/api/*` 的静态服务；把 `ui/` 当站点根起服务，纯静态无 mock 时页面初始化会请求失败）：
   ```
   node scripts/ui-smoke.mjs --scenario <场景json> --base-url http://127.0.0.1:<port> --out-dir <截图目录> --json <报告.json>
   ```
   场景写法见 `scripts/scenarios.example.json`（选择器取自 `docs/feature-map.md`）；尺寸/文本/存在性断言都能写。`--scenario` 是单数、`--out-dir` 不是 `--out`，写错脚本会报「未知参数」。
3. 真实 WebView2 十视图验收（改结构、路由、共享组件时必跑）：
   ```
   node scripts/verify-ui-pages-live.cjs --app <单文件EXE或Release产物>
   ```
4. 动效/玻璃性能自查：连续滚动 + 展开抽屉/灵动岛，DevTools Performance 看是否掉帧；长时间停留看 CPU 是否异常（禁止常驻重绘动画）。

## 判定项（T-78 起纳入断言，见 `ui/tests/ui-visual-contract.test.cjs`）

- `backdrop-filter` 总处数 ≤ 6；`:root` 外无 `#hex`；字号 7 档（+34px 展示档）、字重 3 档。
- 灵动岛收起高 36px、展开宽 384px、圆角 `--r-island`；危险按钮仅「结束进程」。
- `:focus-visible` 可见、hover 抬升 1px、按压 `scale(.985)`、`prefers-reduced-motion` 下无动画。
- 图标 20px 网格、stroke-width 1.6，无第二套图标库、无新增裸 `<svg>`。

## 报告格式（回给 lead/qa 必带）

```
改动：<文件清单>
门禁：inventory <n> / css-tokens <n> token / closure PASS
真实验证：<命令> → <截图目录>
未验证：<明确写出，例如「只跑了浏览器预览，未跑单文件 EXE」>
```

## 假通过清单（出现即打回）

- 只跑 DOM 单测就当视觉验收；用主工作区跑 dotnet；截旧图；`continue-on-error`；「我看了一眼没问题」。
