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
## 第四阶段追加：未来 schemaVersion 配置只读保护（后端拒绝覆盖写 + v2 徽标/警示/禁用保存）

- ConfigStore 新增 private EnsureSchemaWritable(config)：当 config.SchemaVersion > AppConfig.CurrentSchemaVersion 抛 InvalidOperationException，消息含错误码 CONFIG-SCHEMA-FUTURE 与说明「为保护新版本字段，已拒绝覆盖写入；请升级启动器后再修改设置」；在 SaveCore（SaveAsync，先于 SecretStore 写入/ApplySelectedToLegacy）与 SaveConfigOnlyAsync（写文件前）调用；未来配置的 LoadAsync 仍保留原值不降级。
- v2：新增 isFutureSchema()（顶层 STATE.schemaVersion>0 且 configSchemaVersion>schemaVersion）；renderBreadcrumb 追加 #v2SchemaFutureBadge chip「配置只读 · schemaVersion 99」；设置页标题下 #v2SchemaFutureBanner 警示「配置来自更新版本的启动器（schemaVersion X，当前仅支持 Y）。已启用只读保护：不会保存更改，请升级启动器后再修改设置。」；实例设置 #v2BtnSaveSettings 与全局 #v2BtnSaveGlobal 在 isFutureSchema() 时 disabled；两处点击处理再加保护 toast「配置来自更新版本，已启用只读保护：请升级启动器后再保存。」。
- Mock-server /api/state 两分支 config.schemaVersion 在 mockFlags.futureSchema 时返回 99（顶层仍 1）。
- 测试：ConfigSchemaVersionTests 新增 Save_FutureSchemaConfig_IsRejectedAndFileBytesUnchanged（临时 config.json schemaVersion=99 + 未知 futureField；LoadAsync 保留 99；SaveAsync 与 SaveConfigOnlyAsync 均抛 CONFIG-SCHEMA-FUTURE；文件字节完全不变、futureField 仍在）→ 定向 5 通过。v2 追加 C-1-FUTURE-READONLY 静态契约（7 通过）。
- 新增 schema-future-readonly.json 场景（mock futureSchema flag）：首页顶部只读徽标含配置只读/99、STATE schemaVersion=1/configSchemaVersion=99、设置页警示含只读保护/请升级启动器、下载分组保存按钮 disabled、无横向溢出、截图 smoke-schema-future/01-schema-future-readonly-dark.png；真实 Edge smoke 1/1 PASS。
- 全量门禁见 gates-c1-stage4-baseline.txt。
- 限制：后端只拒绝 ConfigStore.SaveAsync/SaveConfigOnlyAsync 整包保存；若有代码绕过直接 WriteConfigFile 或 API 层其他自定义写入未逐一审计；LocalApi PUT/POST 保存请求失败会由各 handler 捕获并呈现错误，未新增专门 HTTP 状态/错误码响应字段；UI 保存按钮禁用只覆盖实例设置与全局设置主按钮，下载源切换/主题等独立动作仍可能调用后端并被拒（未逐个禁用/提示）；未来版本未知字段在只读下不丢，但界面无法编辑；未做多版本顺序迁移框架/审计日志；阶段4未独立 QA。
## 独立复核追加（含第四阶段未来 schemaVersion 只读保护 @ 3b2ebb2 / 基线 4e1e023）
- 另起干净工作树 `pg-c1-qa4-20261225`（临时分支 `qa/c1-4-verify-20261225`，从 4e1e023 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2120 通过 / 0 失败 / 0 跳过；前端 757 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 3b2ebb2）。日志：`D:/Projects/_worktrees/pg-c1-schema-20261225-evidence/gates-c1-stage4-qa-independent.txt`。
- 发布 EXE：单文件发布 + verify-ui-pages-live → UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 empty=0 errorStates=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0。
- 真实 Edge smoke（mock）：schema-future-readonly-dark 1/1 PASS（顶部只读徽标/设置警示/保存按钮 disabled/STATE schemaVersion=1,configSchemaVersion=99），截图 smoke-schema-future/01-schema-future-readonly-dark.png；真实后端拒绝覆盖写由 C# 测试覆盖。未做真实 EXE 未来配置实机/HTTP API 错误响应字段验证。
## 第五阶段追加：配置 schema 迁移本机审计行

- ConfigStore.LoadAsync：新增 schemaAuditWritten 标记；旧 schema 迁移写回成功（SaveAsync 成功或 else 分支 WriteConfigFile 完成）后调用 AppendSchemaMigrationAudit(configPath, rawSchemaVersion, config.SchemaVersion)；未来版本只读/无需迁移不写审计。
- AppendSchemaMigrationAudit：向配置同目录 config-migrations.log 追加一行 UTC ISO 时间 + "schemaVersion from -> to | migrated"（UTF-8 无 BOM）；只含版本/时间/结果，不写任何配置字段或凭据；IO/权限/NotSupported 异常静默不影响读取。
- 测试 ConfigSchemaVersionTests 新增 Load_LegacySchemaMigration_AppendsAuditLineWithoutConfigContent_FutureDoesNot：旧配置无 schemaVersion→Load→日志存在且含 "schemaVersion 0 -> 1 | migrated"、不含实例 id/名称；删除日志后加载 schemaVersion=99 未来配置→日志不重新创建。定向 ConfigSchemaVersionTests 6 通过。
- 全量门禁见 gates-c1-stage5-baseline.txt。
- 限制：审计文件仅追加、不轮转/不清理/无上限；不记录未来版本跳过读取、不记录 Save 被拒（CONFIG-SCHEMA-FUTURE）事件；无多版本顺序迁移步骤（当前仅 0/缺失→1 直接迁移）；写日志失败静默；真实 EXE 未实机验证审计文件；阶段5未独立 QA。
## 独立复核追加（含第五阶段迁移审计 @ b201ea7 / 基线 2495dc6）
- 另起干净工作树 `pg-c1-qa5-20261225`（临时分支 `qa/c1-5-verify-20261225`，从 2495dc6 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2121 通过 / 0 失败 / 0 跳过；前端 757 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 b201ea7）。日志：`D:/Projects/_worktrees/pg-c1-schema-20261225-evidence/gates-c1-stage5-qa-independent.txt`。
## 第六阶段追加：未来 schemaVersion 拒写事件写入审计（write-refused CONFIG-SCHEMA-FUTURE）

- ConfigStore.AppendSchemaMigrationAudit 泛化为 AppendSchemaAudit(configPath, fromVersion, toVersion, result)；迁移写回仍记 "migrated"；EnsureSchemaWritable 在抛 CONFIG-SCHEMA-FUTURE 前追加一行 "schemaVersion 99 -> 1 | write-refused CONFIG-SCHEMA-FUTURE"（仅版本/时间/结果，不含配置字段/凭据；写日志异常静默）。
- ConfigSchemaVersionTests 增强：Save_FutureSchemaConfig_IsRejectedAndFileBytesUnchanged 断言 config-migrations.log 存在、含 "schemaVersion 99 -> 1 | write-refused CONFIG-SCHEMA-FUTURE"、不含 futureField/mutated-by-old-launcher；Load_LegacySchemaMigration... 中未来配置只读加载若触发保存被拒则日志含 write-refused 且不含 migrated。定向 ConfigSchemaVersionTests 6 通过。
- 全量门禁见 gates-c1-stage6-baseline.txt。
- 限制：未来版本只读加载若内部触发保存被拒会每次追加 write-refused 审计（无去重/限流/轮转）；仍无多版本顺序迁移框架/更多 DTO schemaVersion 矩阵；真实 EXE 未实机；阶段6未独立 QA。
## 独立复核追加（含第六阶段拒写审计 @ 4c10ec6 / 基线 20a9da0）
- 另起干净工作树 `pg-c1-qa6-20261225`（临时分支 `qa/c1-6-verify-20261225`，从 20a9da0 切出；完成后已移除并删除临时分支）。
- `node scripts/gates.cjs` → exit 0：C# 2121 通过 / 0 失败 / 0 跳过；前端 757 通过；CSS token 71；closure PASS；v15 6/6 PASS；基线新鲜度通过（基线来自 4c10ec6）。日志：`D:/Projects/_worktrees/pg-c1-schema-20261225-evidence/gates-c1-stage6-qa-independent.txt`。
