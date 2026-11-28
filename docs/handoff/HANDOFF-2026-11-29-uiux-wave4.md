# HANDOFF · 后续四项落地（Wave4，2026-11-29）

用户指令：把 Wave3 交接中"留给后续的事项"全部落地。分支 `wave4/followups` 已合入 main → `4560082`。

## 1. hover 位移体系收敛

- redesign.css：8 处卡片/按钮 hover 去掉 `translate(-1/-2px)`，只留边框/阴影/背景反馈；
  侧栏 `.nav-item:hover` 的 `translateX(3px)` 一并去掉（复验 flag 后补修 `e473f72`）。
  保留：`.play-btn:hover` 抬升 + `:active` 下压（单个主 CTA 的触感反馈，非列表抖动源）。
- figma.css（冻结层，只删）：5 处 hover translate 删除，其中 3 处是已被 redesign
  覆盖的死规则（零视觉变化），2 处（news-item、account-card）为真实收敛。
- 过渡时长未动（只收 token 入口），避免改变既有节奏。

## 2. 三态组件统一

- news 错误块、playtime 错误块、Mod 查询错误块、存档恢复错误块统一为
  `.content-error > .state-icon + .state-main(.state-title/.state-desc/.state-actions)`，
  与 content/downloads 的既有规范结构一致；全部 data 钩子原样保留
 （`data-news-retry/data-pt-retry/data-mod-retry/data-recovery-retry`）。
- 弹窗内 4 处 `style="padding:24px;color:var(--danger…)"` 收为工具类
  `.empty-state--danger`（redesign 新增）；`ui/js` 内该内联串已清零。
- 测试只锁定 data 钩子与文案，不锁定 h2/p 结构——迁移零断言改动。

## 3. 断点统一为 560 / 768 / 1000 / 1440

- redesign：1024→1000（注释同步），760→768；删除被全局 reduce 兜底替代的旧块。
- pineglow：1500→1440；760→768（`min-width:761` 联动为 769）；
  删除 1000 档内已被 redesign 覆盖的 skins-view 两行；**1000px 媒体查询保留两处**
  （`current-version-errors.test.cjs:948` 用 `@media (max-width: 1000px)` 做锚点，
  按硬约束不得改断言迁就实现，故 tier 定为 1000 而非 1024）。
- figma：760→768；删除 768 档内已被 redesign 1000 档覆盖的
  `skin-preview-panel` / `preview-canvas` 两行（`skin2d-fallback` 回到 240px 基值，
  属同一 dead-rule 清理的一部分）。
- 行为变化面：1001–1024px 区间提前进入单列布局；761–768、1441–1499 阈值对齐标准档。
  无视觉回归门槛，只能靠人工窄窗走查补证（已列入下节）。

## 4. api-reference.md 重写（§二机器派生）

- 新增 `scripts/gen-api-reference.cjs`：解析 `LocalApiService.Routing.cs` 的
  `ApiRoute` 登记（含 Range 兜底），重建 `## 二` 表格；参数段按位置标注
  `{p2}/{p4}…`（与 handler 的 `s[2]/s[4]` 对应），区间兜底以 `/…` 标记。
- 匹配规则：按（方法 + 归一化路径）沿用旧表 62 行人工"用途"描述；
  26 个新端点暂用代码业务意图填充。`--check` 做一致性校验（intro 日期归一化后比较）。
- 修复过程 bug 两处：CRLF 行尾导致旧表解析为 0 行；Range 参数取位错位
  （label 取到 "Any"）；check 的 END 边界比较。均已修复并复核。
- §三 "72 条"→"88 条"，表头核对日→2026-11-28。§一/三/四/五安全与机制 prose 原样保留。
- 未接入 `gates.cjs`（会改变 CI 门槛语义，需编排方单独评审后再决定）。

## 验证

- 实施树四门全绿：**C# 1541/0/0、前端 526/0/0、CSS 82 token、闭包通过**（两次全量 + 一次补修后全量）。
- 独立 agent 在 `wave4-verify` 以 `b2a3472` 重跑：同样全绿，基线判定当前；
  8 组源码抽查全中，附带 flag 了 nav-item 遗漏（已修 `e473f72` 并重跑全量绿 + 基线刷新）。
- 补修后未再做第三方复验（改动为 1 行 CSS 删除 + 基线刷新），已在复验报告中如实记录边界。

## 边界与后续

- 窄窗人工走查（560/768/1000/1440 四档 + 600px 高窗）未做：无头环境无真实渲染比对，
  建议编排方在实机 WebView2 走查一遍卡片单列与侧栏 rail 切换。
- `docs/api-inventory.json`（Wave3）与新表同源（88 条一致），两者分工：
  inventory 给机器读，api-reference 给人读。
- 未推送、未打 tag、未发 Release；`FormalPhaseApproval=NOT_GRANTED`。
