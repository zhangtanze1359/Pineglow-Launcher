# W3-3（R7 离线/弱网优先）第一阶段交付记录

> 工作树 `pg-w3-r7-20261225`，分支 `feat/w3-offline-resilience-20261225`（从 Wave 1 验收线 `b239148` 新开）。状态：**仅浏览器离线状态徽标/非阻塞提示 + 远端失败夹具基线冒烟**；远端缓存时间戳/离线徽标、更新缓存回退、真实断网启动实机等未完成。

## 已交付

- v2 STATE 新增 `networkOnline`；初始化读取 `navigator.onLine !== false`；监听 `window` 的 `offline`/`online` 事件：
  - 离线：`networkOnline=false`、重绘面包屑、非阻塞 toast「网络已断开：本地实例仍可启动，远端内容与更新检查暂不可用」；
  - 恢复：`networkOnline=true`、清除徽标、toast「网络已恢复：可重试远端内容、更新检查或下载操作」。
- renderBreadcrumb 在实例/工作区面包屑末尾追加 `#v2OfflineBadge`（复用 v2-chip is-warn，零新增 CSS）「离线模式 · 本地可用」；不弹模态、不阻断启动按钮。
- 新增 `offline-resilience.json` 场景（mock-server flags）：
  1. 注入 failContent/failVersions/failDownloads/failStats/failNews/failSources/failStorage/failUpdate 全部为 true → 重载首页仍显示实例标题与「启动游戏」按钮、无未隐藏模态、无横向溢出（截图 01-offline-home-dark.png）；
  2. 派发真实浏览器 `offline` 事件 → `networkOnline=false`、出现 `#v2OfflineBadge` 文本「离线模式 · 本地可用」、启动按钮仍可见（截图 02-offline-badge-dark.png，已人工查看：徽标位于实例名旁、toast 右下角，布局不遮挡）；
  3. 派发 `online` 事件 → 徽标消失、toast 含「网络已恢复」。
- v2-support-error-card 追加 W3-3-OFFLINE-UI 静态契约（6 通过）；真实 Edge smoke offline-flags-home-dark 1/1 PASS。
- 全量门禁见 `gates-w3-r7-stage1-baseline.txt`。

## 未完成 / 限制

- 仅监听浏览器 `offline/online` 事件并展示状态；不主动探测互联网连通性（导航器 online 不代表所有远端可用），也不改变任何远端请求超时/重试/并发策略。
- 无缓存时间戳/离线徽标（上次成功版本/Java/新闻等缓存未做）；无更新清单离线缓存回退；无断网真实启动已安装离线实例的实机证据（未点击启动/未用真实 EXE 启动游戏）。
- 远端失败夹具仅验证 mock 标志下首页/实例页可渲染；其它页面（发现资源/版本下载/资讯）的失败态未逐一在离线夹具下断言；无恢复后任务重试自动/队列提示。
- 未改后端/CSS/版本号/工作流；未推送、未合入 main、未打 tag、未发 Release；`FormalPhaseApproval=NOT_GRANTED`。## 独立复核（第一阶段 @ 2a5a33d / 基线 b2c1c6d）
- 另起干净工作树 `pg-w3-r7-qa1-20261225`（临时分支 `qa/w3-r7-verify-20261225`，从 b2c1c6d 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2115 通过 / 0 失败 / 0 跳过；前端 756 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 2a5a33d）。日志：`D:/Projects/_worktrees/pg-w3-r7-20261225-evidence/gates-w3-r7-stage1-qa-independent.txt`。
- 发布 EXE：单文件发布 + verify-ui-pages-live → UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 empty=0 errorStates=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0。
- 真实 Edge smoke（mock flags + 浏览器 offline/online 事件）：offline-flags-home-dark 1/1 PASS，截图 smoke-offline/01-offline-home-dark.png、02-offline-badge-dark.png（已人工查看）。未做真实断网启动游戏/真实 EXE 离线点击；未测远端缓存时间戳。
