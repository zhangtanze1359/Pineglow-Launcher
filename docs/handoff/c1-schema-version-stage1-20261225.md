# C-1（schemaVersion 与版本化迁移）第一阶段交付记录

> 工作树 `pg-c1-schema-20261225`，分支 `feat/c1-schema-version-migration-20261225`（从 Wave 1 验收线 `b239148` 新开）。状态：**仅配置 JSON schemaVersion/迁移**；其它状态/事件 DTO 与前端契约未开始。

## 已交付

- `AppConfig`：`public const int CurrentSchemaVersion = 1;` 与 `[JsonPropertyName("schemaVersion")] public int SchemaVersion { get; set; } = CurrentSchemaVersion;`。
- `ConfigStore.LoadAsync`：
  - 读取原始 JSON 的 schemaVersion（大小写不敏感；缺失/非数字/负数→0）；
  - 缺失或低于当前版本 → `SchemaVersion=1` 且写回配置（无其它迁移时直接 `WriteConfigFile`，不触碰 SecretStore；若同时有旧密钥迁移由既有 SaveAsync 写回）；
  - 等于当前版本 → 保持；
  - **高于当前版本 → 保留原版本数值，不降级不重写为当前版本**。
- `ConfigStore.ReadSchemaVersion(JsonElement)` internal 辅助。
- 测试 `ConfigSchemaVersionTests`（3 条，真实 `ConfigStore.LoadAsync` + `ConfigPathOverrideForTest` 临时目录）：
  1. 旧配置无 schemaVersion → 加载后 `SchemaVersion=1`，文件写回 `"schemaVersion":1`，原有实例/选中 ID 保留；
  2. 当前 schemaVersion=1 → 加载保留 1；
  3. 未来 schemaVersion=99 → 加载保留 99，文件仍为 99，不降级；并验证 `ReadSchemaVersion` 对 `{}`/PascalCase 7/负数 -1 的结果。
- 定向 ConfigSchemaVersionTests + ConfigPreservationTests 8 通过；全量门禁见 `gates-c1-stage1-baseline.txt`。

## 未完成 / 限制

- 只覆盖配置 JSON；`/api/state` 等状态 DTO、Job/SSE 事件（JobCenter 本身已含 schemaVersion=1）之外的其它事件/快照尚未系统加 schemaVersion；无前端 schemaVersion 契约测试。
- 未来版本配置只保留版本号不降级，但加载逻辑仍按当前版本类型反序列化/规范化，未知字段会丢失（若后续保存）；
- 迁移目前只有 0→1 补版本号，没有多版本顺序迁移框架/迁移审计记录；迁移写回失败时仅原样返回内存配置（错误被现有 catch 路径处理），无显式告警；
- 未改前端/CSS/版本号/工作流；未推送、未合入 main、未打 tag、未发 Release；`FormalPhaseApproval=NOT_GRANTED`。## 独立复核（第一阶段 @ d367a20 / 基线 3e5589b）
- 另起干净工作树 `pg-c1-schema-qa1-20261225`（临时分支 `qa/c1-schema-verify-20261225`，从 3e5589b 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2118 通过 / 0 失败 / 0 跳过；前端 755 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 d367a20）。日志：`D:/Projects/_worktrees/pg-c1-schema-20261225-evidence/gates-c1-stage1-qa-independent.txt`。
- 复核更正：上一次独立复核首次运行因 D 盘工作树 bin/obj 占满空间导致 C# 构建复制 libSkiaSharp 失败（MSB3027/3021），此前「exit 0」记录有误；清理各工作树 dev/PineglowLauncher bin/obj 后重跑 `node scripts/gates.cjs` 完整通过（C# 2118 / 前端 755 / CSS71 / closure / v15 6/6），日志已覆盖为真实通过结果。
## 第二阶段追加：/api/state 与前端 schemaVersion 贯通

- LocalApiService.HandleGetStateAsync：顶层新增 `schemaVersion = AppConfig.CurrentSchemaVersion`；`config` 对象新增 `schemaVersion = config.SchemaVersion`。
- v2 STATE 新增 `schemaVersion` / `configSchemaVersion` 初始 0；loadInitialState 读取 `data.schemaVersion` 与 `data.config.schemaVersion` 并保存（不使用其阻断 UI）。
- 测试：ConfigSchemaVersionTests 新增 StateEndpoint_ExposesSchemaVersionAtTopLevelAndConfigObject（真实 LocalApiTestHarness GET /api/state → 顶层 1、config.schemaVersion 1），定向 4 通过；v2-support-error-card 追加 C-1-STATE-SCHEMA 静态契约（确认 API 源码/AppConfig/前端读取贯通）；全量门禁见 `gates-c1-stage2-baseline.txt`。
- 限制：前端只读取保存未展示/未做版本兼容提示；其它状态/事件 DTO（除 Job snapshot 已有）未逐个加 schemaVersion；无多版本顺序迁移框架/前端契约矩阵。
## 独立复核追加（含第二阶段 state schemaVersion @ b737173/cbc4f23 / 基线 cbc4f23）
- 首次门禁因 LocalApiService.Instances.cs 601 行触发拆分守卫失败，合并两行变量声明恢复 600 行内后重跑全绿。
- 另起干净工作树 `pg-c1-schema-qa2-20261225`（临时分支 `qa/c1-schema2-verify-20261225`，从 cbc4f23 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2119 通过 / 0 失败 / 0 跳过；前端 756 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 cbc4f23，此后只改文档）。日志：`D:/Projects/_worktrees/pg-c1-schema-20261225-evidence/gates-c1-stage2-qa-independent.txt`。
- 发布 EXE 实机：单文件发布 + verify-ui-pages-live → UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0。
## 第三阶段追加：修复 live api.js getState 映射丢失 schemaVersion

- 发现并修复：ui/js/api.js live getState 返回对象手写映射，此前未透出顶层与 config 的 schemaVersion（真实 WebView2 下 v2 STATE 会读成 0）。现返回顶层 `schemaVersion: Number(data.schemaVersion) || 0` 与 config `schemaVersion: Number(data.config.schemaVersion) || 0`。
- api-mock getState/settings 同步带 schemaVersion=1 供预览；mock-server goldenPath 与默认 /api/state 分支都补 schemaVersion=1（config 也带），此前补丁只覆盖 goldenPath 分支导致预览仍 undefined。
- C-1-STATE-SCHEMA 静态契约新增断言 api.js 两处映射；新增 schema-version.json 场景，真实 Edge 冒烟断言 `window.__pgV2.getState().schemaVersion === 1` 与 configSchemaVersion===1，1/1 PASS，截图 smoke-schema/01-schema-version-dark.png。
- 限制：真实 /api/state 仍由 C# LocalApiTestHarness 测试；前端只存值不展示/不警示未来版本；其它 DTO schemaVersion 矩阵未开始。
## 独立复核追加（含第三阶段 live api.js 映射修复 @ 8387e71 / 基线 2b07ce9）
- 另起干净工作树 `pg-c1-schema-qa3-20261225`（临时分支 `qa/c1-schema3-verify-20261225`，从 2b07ce9 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2119 通过 / 0 失败 / 0 跳过；前端 756 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 8387e71）。日志：`D:/Projects/_worktrees/pg-c1-schema-20261225-evidence/gates-c1-stage3-qa-independent.txt`。
- 真实 Edge smoke（mock /api/state 带 schemaVersion=1）：schema-version-loaded-dark 1/1 PASS，截图 smoke-schema/01-schema-version-dark.png。
- 发布 EXE：单文件发布 + verify-ui-pages-live → UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0。
