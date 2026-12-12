# 主题工作室 v1.2 设计（Theme Studio）

> 状态：**设计稿，供 L0 / L1 评审**；不含实现代码，不改版本号与发布说明。
> 背景：T-05 原 ThemeStudio 补丁在仓库全部 refs 中不存在（2026-12-10 L3 核实），v1.1.0 冻结文档已明确「当前代码没有主题 profile，等于重做，放 v1.2 统一设计」。本文即该重做的设计输入。
> 验收原始口径（`.cindy/todos.md` 三）：自定义名称 / 颜色 / 本地图保存、**新 PID 冷启恢复同一 profile**。
> 撰写基线：`cindy/tranquil-galileo@59152a5`。文中代码引用均以该基线磁盘为准，实现前须复核。

## 0. 现状盘点（先读代码的结论）

| 事实 | 出处 | 对设计的约束 |
|---|---|---|
| 界面是 4 层 CSS 叠加：`figma.css → pineglow.css → redesign.css → visual-overlay.css`，全部颜色走 `:root` token（`--bg/--surface/--card/--border/--green/--text/--muted/--danger/--warn` 等） | `ui/index.html:8-11`、各 CSS 头部 | 主题 = **运行时覆盖 token 值**，不改 CSS 文件；token 契约（`:root` 外零字面 hex）不被破坏 |
| CSS token 门槛 `scripts/check-css-tokens.cjs` 只扫 **3 个文件**（figma/pineglow/redesign），`visual-overlay.css` 不在清单 | `check-css-tokens.cjs:4` | 主题可覆盖 token 必须核对**实际被消费**的层；visual-overlay 的 token 漂移是风险项（§7） |
| 设置页在 `ui/js/settings.js`，分区式（`set-java/set-download/set-quick/set-logs/set-storage/set-update/set-ai/set-advanced/set-account`），**无外观/主题分区** | `settings.js:321-498` | 新增 `set-appearance` 分区，沿用分区导航与 `rerenderInPlace()` 模式 |
| 配置全量读写：`GET/POST /api/config` ↔ `config.json`；`ConfigStore` 进程内串行锁 + 原子替换 + `.bak`，有旧配置迁移先例（AI 单套→多 profile） | `ConfigStore.cs`、`LocalApiService.Configuration.cs` | profile 列表进 `AppConfig`（仿 `AiProviders` 模式）；**图片不进 config.json**，落文件存储 |
| `AppConfig` 无任何主题字段；`PlatformPaths` 支持 portable 模式（exe 旁 `portable.flag` 决定 config 路径） | `AppConfig.cs`、`PlatformPaths.cs:9-45` | 新增字段只做**向后兼容追加**；存储引用不得写死绝对路径 |
| 「WebView2 按钮 → 宿主原生文件选择器 → 返回路径」桥接已被 T-24 本地 Mod 导入真机验证（T-37/T-37c PASS） | board T-24/T-37c | 本地图导入复用同一桥接，不新造跨层通路 |
| 已有安全先例：路径穿越 Theory（`../evil.txt`/`/evil.txt`）、zip 炸弹防护、原子写、哈希去重 | T-24/T-25/T-36 证据 | 图片导入校验与资产路由照同一口径 |
| 路由新增须同步 `docs/api-inventory.json` + `docs/api-reference.md`（`gen-api-inventory/gen-api-reference --check` exit 0）；`LocalApiService*.cs` 单文件 ≤600 行、必须是 partial 本身 | AGENTS.md、T-45 | 新路由按域拆 `LocalApiService.Theme.cs`，自动进拆分守卫 |
| 多宿主域隔离（T-30）未实施，进程级静态 `_host` 是已知债 | board T-30/T-06 | 主题服务**不得新增进程级静态可变状态**，走 `HostDependencies`/`StorageRoots` 实例化 |

## 1. Profile 数据模型

### 1.1 ThemeProfile（存于 `AppConfig.ThemeProfiles`）

```jsonc
{
  "id": "tp-<guid-n>",            // 服务端生成，用户不可指定；内置默认主题不入列表
  "name": "我的森夜",              // 1..32 字符（按 Unicode 字符计），trim 后非空，同名允许但提示
  "schemaVersion": 1,             // 模型版本，未来迁移用
  "mode": "single",               // MVP 只有 single（单主题，基于现有暗色基底）；"pair"（亮/暗对）留二期
  "tokens": {                     // 只允许白名单内的语义 token（见 1.2），值为 #rrggbb 或 #rrggbbaa
    "accent":  "#91d5af",         // 主色（映射 --green 及其派生）
    "bg":      "#101414",         // 基底（映射 --bg/--base）
    "surface": "#161d1c",         // 卡片面（映射 --surface/--card/--band）
    "surface2":"#1a2321",         // 次级面（--card-2/--band2）
    "border":  "#2c3e42",
    "text":    "#f0f4f2",
    "muted":   "#97a8a2",
    "danger":  "#ff8e86"
  },
  "background": {                 // 可选；缺省 = 无图
    "assetId": "ta-<guid-n>",     // 指向 themes/ 资产，不存用户原始路径
    "fit": "cover",               // cover | contain | tile
    "dim": 0.35                   // 0..0.8 压暗系数，保证文字可读（叠加 scrim）
  },
  "createdAt": "2026-12-11T00:00:00Z",
  "updatedAt": "2026-12-11T00:00:00Z"
}
```

`AppConfig` 追加两个字段（仿 `AiProviders`/`SelectedAiProviderId`）：

- `List<ThemeProfile> ThemeProfiles`（默认空列表）
- `string SelectedThemeProfileId`（默认 `""` = **内置默认主题**，即当前 4 层 CSS 的原样）

### 1.2 Token 白名单与派生

- 用户只编辑 **8 个语义色**（上表）；服务端按固定规则派生其余 token（`--accent-tint`、`--green-dark`、`--hero-shade`、`--scrim`、输入框/日志底色等），派生公式写死在服务层并单测锁定，**不允许用户直接写任意 CSS 变量**。
- 白名单 = 「语义色 → 实际 token 集合」映射表，实现时以磁盘 CSS 为准核对（尤其 visual-overlay 层）；映射表本身进测试断言，防止 CSS 演进后主题悄悄失效。
- 校验：颜色值严格正则 `^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$`；非白名单 key、非法值一律 400，不落盘。
- **亮/暗决策**：MVP 只做 single（现有暗色基底上换色 + 换图）。完整亮色主题需要审计 `color-scheme: dark`、阴影、封面渐变、图片资产等硬编码暗色假设，工作量大，列二期（§7）。

## 2. 存储布局与迁移

### 2.1 布局

```
<存储根>/                        # 与 recovery/diagnostics 同级，经 StorageRoots 注入（新增 Themes 根）
  themes/
    assets/
      ta-<guid>.png|jpg|webp     # 导入时按魔数定扩展名；文件名只含服务端生成 id
    assets.json                  # 资产索引：assetId → {sha256, size, mime, ext, createdAt}
```

- profile 本体在 `config.json`（全量读写、串行锁、原子替换、`.bak` 全部复用 `ConfigStore` 现状）。
- 图片**绝不 base64 进 config.json**（防配置膨胀与整包重写放大）；config 只存 `assetId` 引用。
- 不存用户原始绝对路径 → portable 模式与换机迁移天然兼容；引用是相对存储根的 id。
- 资产索引与文件不一致时以**文件 + 哈希**为准重建索引（启动时懒校验）。

### 2.2 默认主题与旧配置兼容

- `SelectedThemeProfileId == ""` → 内置默认，前端不注入任何覆盖。旧版本 config.json 没有新字段 → 反序列化得默认值，**零迁移、零行为变化**（与 v1.1.0「覆盖安装不做强制迁移」口径一致）。
- 旧配置里若出现未知/超前 `schemaVersion` 的 profile：跳过该 profile 并记日志，不崩溃、不整包重写（遵守 `SecretMigrationPending` 先例：无关迁移不得触发整包重写）。

### 2.3 损坏回退（三层）

1. **config.json 级**：沿用现有 `.bak`/恢复行为，不在本设计新增机制。
2. **profile 级**：加载时逐条校验（name/tokens/白名单/颜色正则）；非法条目隔离跳过 + 日志 + 前端一次性提示「N 个主题损坏已忽略」（`ignoredCorruptCount` 跨请求稳定，T-63 F4）；被选中的 profile 损坏 → 选择回退 `""`（内置默认）并落盘。损坏条目**保留在持久化 config 中不删除**（T-63 F5，§2.2「不整包重写」）：读取不改列表；显式写操作（create/update/delete）亦保留其它损坏条目，仅 update 可按 id 修复、delete 可按 id 删除。
3. **资产级**：`assetId` 指向的文件缺失/哈希不符 → 该 profile 仍可用，背景回退纯色 + 响应里带 `backgroundMissing: true`，前端 toast 一次；不自动删 profile。

## 3. 应用 / 预览 / 恢复流程

### 3.1 应用（即时生效，不重载页面）

1. 前端 `POST /api/theme/apply { profileId }`（`""` = 恢复默认）。
2. 服务端校验存在性 → 写 `SelectedThemeProfileId`（走 ConfigStore 串行原子写）→ 返回派生后的完整 token 映射 + 背景 URL。
3. 前端注入**唯一**覆盖层：`<style id="pg-theme-override">`，内容仅 `:root{ --token: value; ... }`（全部来自服务端白名单映射）；背景经 `--pg-theme-bg-image: url(http://127.0.0.1:<port>/api/theme/assets/<id>)` + 既有 scrim/dim 变量叠加。
4. 视图重渲染后补回覆盖层（复用 `launcher.js:3783` 「重渲染后补运行态外观」的既有模式）；覆盖层是幂等的单例，重复 apply 只替换不叠加。

### 3.2 预览（不落盘）

- 编辑器内改色/改图 → 前端用**同一注入机制**做临时覆盖（数据来自编辑态，不调 apply）；「取消/关闭编辑器」精确还原进入前的 token 快照；「保存」才走 create/update + apply。
- 预览期间切换视图不丢预览态的问题：MVP 约定**编辑器打开时预览仅作用于当前会话**，关闭即还原；不做跨页持久预览（降低状态机复杂度）。

### 3.3 冷启恢复（新 PID）

- 启动序列：`GET /api/state`（内含 `config.SelectedThemeProfileId`；写配置走 `POST /api/config`，不存在 GET config 端点）→ 前端在首屏渲染前（config 就绪后、`goTo` 首视图前）注入覆盖层 → 新 PID 呈现同一 profile。
- 背景图经本地 API 取（loopback），不依赖文件系统直读；资产缺失按 §2.3 回退。
- **验收锚点**：杀进程 → 新 PID 冷启 → 名称/颜色/背景与退出前一致（T-05 原始口径）。

### 3.4 恢复默认

- 「恢复默认」= apply `""`：移除覆盖层、清选择；不删除任何用户 profile。

## 4. UI 流程

入口：设置页新增 `set-appearance` 分区（「外观 / 主题工作室」），沿用分区导航；主按钮打开主题抽屉（复用 Mod 抽屉的交互骨架）。

| 流程 | 行为 | 失败 / 空态 |
|---|---|---|
| 列表 | 内置默认卡（不可删/不可编辑，标「默认」）+ 用户 profile 卡（色板缩略 + 名称 + 选中徽记） | 无用户 profile：默认卡 + 「创建第一个主题」CTA，不撑破布局 |
| 创建 | 名称（1..32 字符）+ 8 语义色拾色器 + 可选本地图；实时预览 | 名称空/超长、颜色非法：字段级错误，保存按钮禁用；保存失败：toast + 保留编辑态可重试 |
| 编辑 | 同创建；内置默认不可编辑（入口置灰 + 原因） | 编辑中 profile 被另一端删除：保存时 404 → 提示并退出编辑态 |
| 删除 | 确认弹窗（仿删除本地版本口径）；删选中项 → 自动回退默认 + toast | 删除失败可重试；不存在 → 404 提示并刷新列表 |
| 选择/应用 | 卡片点击即 apply，即时生效；选中徽记唯一 | apply 失败：保持原主题 + 可操作错误 |
| 导入本地图 | 宿主原生选择器（T-24 桥接），过滤 png/jpg/webp；导入后预览 | 超大/格式不符/魔数不符：明确错误文案（含上限值），不留半截文件；取消选择无副作用 |
| 背景缺失 | 卡片标「图片缺失」，应用回退纯色 | toast 一次 + 「重新导入」入口 |

- i18n：zh/en 键齐（`set.appearance*`、`theme.*`），进前端测试断言。
- 新样式只写最终层（redesign/visual-overlay 约定），遵守 token 契约；**用户主题值经 JS 运行时注入，不写进 CSS 文件**，css-tokens 门槛不受影响。

## 5. 安全与边界

| 面 | 口径 |
|---|---|
| 图片格式 | 白名单 png/jpg/webp；**魔数嗅探**定真实类型（改扩展名的 exe/脚本一律拒）；**拒 SVG/GIF/动图**（脚本与解码面）；MIME 按真实类型回 |
| 图片大小 | 单图 ≤ **10 MiB**（超限 413/400 带明确文案）；解码尺寸上限 8192×8192（防解码炸弹，读头部尺寸即可拒，不整图解码） |
| 路径 | 存储文件名只含服务端生成 id；`PathSafetyGuard` containment 校验落在 themes 根内；资产路由 id 严格正则，穿越 id（`../`、绝对路径、URL 编码变体）→ 400/404 且零落盘（照 LocalModImport Theory 口径） |
| 注入 | 颜色值服务端正则校验后才落盘；前端只注入白名单 token，值来自服务端响应；背景 URL 只允许本地 API origin——**杜绝任意 CSS/URL 注入** |
| 并发写 | profile CRUD/apply 全走 ConfigStore 串行锁 + 原子替换；图片导入 `.partial` → rename 原子落盘（照 Mod 导入）；删除 profile 时其资产引用计数归零才允许 GC，GC 只在显式删除时触发 |
| 网络 | 全部路由仅 127.0.0.1 loopback（现有 HttpListener 口径）；资产 GET 只读、无写/删副作用 |
| 状态 | 主题服务经 `HostDependencies`/`StorageRoots` 实例化，**不新增进程级静态可变状态**（T-30 教训）；测试缝照 `OverrideHostDependenciesForTest` 模式只换存储根 |
| 配额 | 用户 profile 数上限（建议 32）与资产总量上限（建议 200 MiB），超限明确报错，防 config/磁盘膨胀 |

## 6. 验收标准与测试清单

### 6.1 C# 路由/服务测试（可直接转 xUnit，命名示意 `ThemeStudioRoutesTests` / `ThemeProfileStoreTests`；逐路由方法/路径/状态码/错误码见 §9 契约表）

1. GET profiles：空配置 → 默认态（列表空、selection `""`）；创建后列表/selection 正确。
2. POST create：合法 → 200 且落盘可重读；名称空/超 32 字符 → 400；非法颜色/非白名单 token → 400 且**零落盘**。
3. PUT update：合法更新；改内置默认 → 400/409；不存在 → 404。
4. DELETE：删除成功；**删选中项 → selection 回退 `""`**；不存在 → 404；资产引用计数正确。
5. POST apply：合法 id → selection 持久化，**重新 LoadAsync 后仍在**；未知 id → 404；apply `""` → 恢复默认。
6. 图片导入：合法 png → 落 themes 根、sha256 与索引一致；>10 MiB → 拒；魔数不符（exe 改名 .png）→ 拒；SVG → 拒；穿越 fileName Theory（`../evil.png`、`/evil.png`、编码变体）→ 非 200 + 零落盘。
7. GET asset：存在 → 200 + 正确 Content-Type + 字节哈希一致；未知/穿越 id → 404/400。
8. 损坏回退：非法 profile 条目 → 跳过 + 默认可用 + 不崩溃；选中项损坏 → selection 回退落盘；资产缺失 → apply 成功 + `backgroundMissing`。
9. 派生 token 公式锁定：给定 8 语义色 → 派生映射逐字断言（防 CSS 演进漂移）。
10. 并发：create/apply/delete 交错走串行锁无半成品（必要时照 T-33 加只测试生效 seam）。
11. 守卫同步：新路由进 `api-inventory` + `api-reference`（两个 `--check` exit 0）；`LocalApiService.Theme.cs` ≤600 行、partial 本身（拆分守卫自动覆盖）；测试数进 `scripts/test-inventory.txt` 双向断言。

### 6.2 前端测试（node，`ui/tests/theme-studio.test.cjs`）

1. `set-appearance` 分区渲染；空态 CTA；默认卡不可删/不可编辑。
2. apply 注入唯一 `#pg-theme-override`，只含白名单 token；重复 apply 不叠加；重渲染后覆盖层仍在。
3. 预览临时覆盖；取消后 token 快照**逐字还原**；保存才落盘。
4. 删选中项 → UI 回退默认 + toast；apply 失败保持原主题。
5. 导入失败态（超大/格式/魔数）文案含上限与原因，无半截状态；取消选择无副作用。
6. 冷启恢复：fixture 带 selection 启动 → 首屏前注入覆盖（模拟新 PID 序列）。
7. i18n zh/en 键齐全；CSS 文件无新增字面色值（css-tokens 门槛保持绿）。

### 6.3 真宿主验收（L3 独立复核，执行者不自签）

- 创建（自定义名称/颜色）→ 保存 → 即时生效截图；本地图导入 → 保存 → 背景可见。
- **杀进程 → 新 PID 冷启 → 同一 profile 恢复**（名称/颜色/背景三项对账，截图 + API/磁盘哈希）。
- 编辑/删除/选择/恢复默认全入口走通；失败与空态各一张。
- 证据落 `docs/evidence/`，数字来自隔离工作树四道门。

## 7. 风险与分期

### 7.1 MVP（v1.2 首包）

single 模式 8 语义色 + 派生 token、本地背景图（png/jpg/webp）、profile CRUD/应用/预览/冷启恢复、`set-appearance` 分区、损坏三层回退。**不做**：亮色主题、主题导出/分享、按实例主题、字体自定义。

### 7.2 二期候选（v1.2 后续或 v1.3）

- **亮/暗对（mode: pair）或完整亮色**：前置审计 `color-scheme`、阴影、封面渐变、图片资产的暗色硬编码；对比度自动校验。
- 主题导出/导入（`.pgtheme`，含资产打包）与社区分享：需单独安全评审（导入即不可信输入）。
- 按实例主题、字体/圆角/密度扩展：token 白名单扩容走同一映射表机制。

### 7.3 风险登记

| 风险 | 等级 | 缓解 |
|---|---|---|
| token 漂移：4 层 CSS 演进后白名单映射失效；`visual-overlay.css` 不在 css-tokens 门槛清单内 | 高 | 映射表进测试断言（6.1-9）；实现轮先审计 visual-overlay 的实际消费 token；建议把该层纳入门槛（属 L5 决策，不在本设计擅自改门槛） |
| 用户配出不可读组合（浅字浅底） | 中 | 编辑器内对比度提示（WCAG 近似比值），**提示不阻断**；dim/scrim 保底 |
| 大图背景拖慢 WebView2 渲染 | 中 | 10 MiB/8192px 上限 + cover 缩放；真机性能抽验进 L3 清单 |
| config.json 膨胀 / 整包重写放大 | 中 | 图片走文件存储；profile 上限 32；遵守 SecretMigrationPending 先例不做无关整包重写 |
| 多宿主隔离债（T-30）未还 | 中 | 本设计零新增静态状态，服务随 host 实例化；T-30 落地时无需返工主题层 |
| 范围蔓延（亮色/分享被塞进 MVP） | 中 | §7.1 明确不做清单；新增须 L0 批准（冻结文档口径） |
| 与 v1.2 其他工作包（日志查看器、下载任务移除等）争抢 L2 工期 | 中 | 本设计测试清单已可直接派卡；建议 MVP 单独成卡、二期项不进 v1.2 冻结范围 |

## 8. 实现派卡建议（供 L0，不在本轮执行）

1. 后端：模型 + 存储 + 路由 + 校验（6.1 全清单）→ L2 一张卡。
2. 前端：分区 + 抽屉 + 注入/预览/恢复（6.2 全清单）→ L2 一张卡（依赖后端）。
3. 真宿主验收（6.3）→ L3 独立复核卡。
4. 门槛同步（inventory/api-reference/test-inventory/css-tokens）随实现卡交付，L5 复验。

## 9. API 契约明细（路由测试与 inventory 登记的直接输入）

> 错误响应统一结构 `{ "error": "<code>", "message": "<可操作文案>" }`，与现有路由（如 export-script 的 409 码）同口径。
> 新增 7 条路由，实现时 `api-inventory.json` 与 `api-reference.md` 同步（两个 `--check` exit 0）；全部仅 loopback。

| # | 方法 路径 | 成功 | 错误（状态码 + code） |
|---|---|---|---|
| 1 | `GET /api/theme/profiles` | 200 `{ profiles[], selectedId, ignoredCorruptCount }` | —（存储不可读时 500 `storage_unavailable`） |
| 2 | `POST /api/theme/profiles`（创建，body=ThemeProfile 去 id/时间戳） | 200 `{ profile }`（服务端生 id/时间戳） | 400 `invalid_name` / `invalid_color` / `unknown_token` / `invalid_schema`；409 `quota_exceeded`（>32） |
| 3 | `PUT /api/theme/profiles/{id}` | 200 `{ profile }` | 400 同创建；400 `builtin_readonly`（id=default）；404 `not_found` |
| 4 | `DELETE /api/theme/profiles/{id}` | 200 `{ deleted, selectionFallback: bool, assetGc: [...] }` | 400 `builtin_readonly`；404 `not_found` |
| 5 | `POST /api/theme/apply`（body `{ profileId }`，`""`=默认） | 200 `{ selectedId, tokens: {派生全量映射}, backgroundUrl?, backgroundMissing: bool }` | 404 `not_found`；选中项损坏时不报错，回退默认并在响应带 `fallbackReason` |
| 6 | `POST /api/theme/assets`（导入，请求体照 T-24 importLocalMod 口径：fileName + 内容） | 200 `{ assetId, sha256, size, mime }` | 400 `invalid_image_format`（魔数/白名单外，含 SVG）/ `invalid_path`（穿越 fileName）/ `image_dimensions_exceeded`；413 `image_too_large`（>10 MiB）；409 `asset_quota_exceeded`（总量>200 MiB） |
| 7 | `GET /api/theme/assets/{id}` | 200 字节流 + 真实 Content-Type（png/jpeg/webp） | 400 `invalid_path`（id 非 `ta-<guid>` 正则，含编码变体）；404 `not_found` |

契约补充约束（均须有对应断言）：

- **零落盘原则**：任何 4xx 路径不得产生 config 写入或 themes 根新文件（照 LocalModImport Theory 口径，断言前后目录快照一致；注意 T-48 教训：快照断言用有界轮询等服务端 finally 完成，不靠调度运气）。
- **apply 幂等**：同一 profileId 重复 apply 结果逐字一致；apply 不修改 profile 本体。
- **删除联动**：删选中项 → `selectionFallback=true` 且重读 config 的 `SelectedThemeProfileId==""`；资产仅引用归零才进 `assetGc`。
- **资产 GET 只读**：无写/删副作用；响应字节 sha256 与索引一致（可复算）。
- **内置默认**：以 `id="default"` 保留字表达，不出现在 profiles 列表；对它的写/删一律 `builtin_readonly`。
- **路由实现归属**：`LocalApiService.Theme.cs`（partial 本身、≤600 行，自动进拆分守卫）；服务层 `ThemeProfileStore`/`ThemeAssetStore` 经 `HostDependencies` 注入，测试缝照 `OverrideHostDependenciesForTest` 只换存储根。
