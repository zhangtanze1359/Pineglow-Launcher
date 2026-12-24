# W1-3（R4）错误码目录 + 可解释错误卡 + 本地脱敏诊断包 · 交付记录

> 日期：2026-12-25（Asia/Hong_Kong） · 依据：[启动器研究报告](../../research/mc-launcher-study/README.md) R4
> 分支：`feat/w1-r1-zero-state-golden-path-20261225`（承接 W1-1 / W1-2 验收头 `29b8ea1`；Wave 1 连续工作树）
> 状态：实现 + 自测 + 真实 LocalApi 集成测试 + **独立工作树复跑全量门禁通过（§4）**；合入/发版待用户明确授权（`FormalPhaseApproval=NOT_GRANTED`）

## 1. 问题与交付

R4 要求把「冷冰冰的报错」变成可解释、可行动、可安全求助的三件事：统一错误码目录、可解释错误卡、一键脱敏诊断包（导出前展示包含项、仅本地生成、不上传）。本轮交付一条纵向切片，全部是新增能力，不改既有诊断/反馈/AI 诊断的已有行为。

| 交付面 | 内容 | 位置 |
|---|---|---|
| **错误码目录（C# 权威）** | `SupportErrorDefinition`（Code/Family/Title/Summary/PossibleCauses/Actions/Retryable）与 `SupportErrorCatalog`：**13 个错误码**、8 个错误族（network / auth / java / memory / mods / filesystem / integrity / webview2）；每条 1–3 条「可能原因」、**1–2 个主操作**；`Find(code)` 与 `ClassifyText(text)`（按具体优先顺序归类，无法识别返回 null，不硬猜） | `dev/PineglowLauncher/Pineglow.Launcher.Services/SupportErrorCatalog.cs` |
| **错误码目录（前端纯函数）** | `SUPPORT_ERRORS`（同一 13 码集合，跨语言集合一致由测试锁定）、`supportErrorFamilyLabel`、`supportErrorForText`（同一组规则） | `ui/v2/v2-workspace-core.js` |
| **可解释错误卡（日志与诊断页签）** | 当 `latest.log` 存在可识别的错误行时，在日志上方渲染 `#v2SupportErrorCard`（`role="alert"`、`data-error-code`）：错误码 + 标题 + 错误族 chip、摘要、「可能原因」、「建议操作」（来自目录）、以及「以上为可能原因，不是对当前环境的确定判定」的明确措辞；卡内两个真实动作：「复制错误行」（触发既有 `#v2BtnCopyError`）与「打开日志目录」（触发既有 `#v2BtnOpenLogsDir`） | `ui/v2/v2-shell.js` `renderLogsTab` / `renderSupportErrorCard` |
| **一键脱敏诊断包** | 后端 `SupportBundleService.Preview/Build`：白名单输入（版本、运行时、实例摘要（名/版本/加载器）、6 个非敏感设置字段、可选近期报告、日志尾部）、先自有一遍整段吞掉 `Authorization: Bearer …` / `password=…` 等，再走共享 `DiagnosticRedactor` 并补遮邮箱；输出内存 ZIP：`manifest.json`（schemaVersion、generatedLocally=true、uploaded=false、included（含每项字节数与脱敏计数）、excluded）、`summary.json`、可选 `recent-diagnostic-report.md`、可选 `logs/log-tail.txt`（尾部截断 24,000 字符，报告 80,000 字符）。**零网络、零写盘、零上传** | `dev/PineglowLauncher/Pineglow.Launcher.Services/SupportBundleService.cs` |
| **本地 API** | `GET /api/support/errors`（目录）、`GET /api/support/bundle/preview`（导出前清单：将包含/不包含、文件名）、`GET /api/support/bundle`（`application/zip` + `Content-Disposition`）。handler 只从 `AppConfig` 取白名单字段，绝不把 `MicrosoftRefreshToken`/`MicrosoftAccessToken`/`CurseForgeApiKey`/账号 id 传入服务；日志尾部读取失败返回空串不阻断 | `LocalApiService.Support.cs`、`LocalApiService.Routing.cs`（仅登记路由） |
| **前端诊断包交互** | 日志工具栏新增「脱敏诊断包」（`#v2BtnSupportBundle`）：点击先请求 preview，在页内渲染 `#v2SupportBundlePreview`（仅本地生成 · 不上传、将包含（白名单）列表、不会包含列表、导出文件名），用户确认后点「生成并下载 ZIP」（`#v2BtnDownloadBundle`）才请求 `/api/support/bundle` 并以 Blob `a[download]` 保存；「收起」/再次点工具栏按钮取消。预览未声明 `generatedLocally=true && uploaded=false` 时前端拒绝展示；失败显示 `#v2SupportBundleError` 可重试 | `ui/v2/v2-shell.js` `renderSupportBundlePanel` / `openSupportBundlePreview` / `downloadSupportBundle`，`STATE.support` |
| **样式** | 复用 `.v2-update-panel` 样式，仅把选择器扩为 `.v2-update-panel, .v2-support-panel`（不新增任何视觉规则/Token） | `ui/v2/v2-views.css` |

**错误码清单（13）**：`PG-NET-001` 无法连接、`PG-NET-429` 被限流、`PG-NET-002` 超时、`PG-AUTH-001` 登录过期、`PG-JAVA-001` 未找到 Java、`PG-JAVA-002` Java 版本不匹配、`PG-MEM-001` 内存不足、`PG-MOD-001` 模组冲突/缺前置、`PG-FILE-001` 文件被占用、`PG-DISK-001` 磁盘不足、`PG-INTEGRITY-001` 完整性校验失败、`PG-WV2-001` 缺少 WebView2 Runtime（与 W1-1 对齐）、`PG-WV2-002` WebView2 初始化失败（与 W1-1 对齐）。

**改动文件汇总**：
新增：`SupportErrorCatalog.cs`、`SupportBundleService.cs`、`LocalApiService.Support.cs`、`PineglowLauncher.Tests/SupportBundleAndErrorCatalogTests.cs`、`PineglowLauncher.Tests/SupportBundleApiTests.cs`、`ui/tests/v2-support-error-card.test.cjs`、`docs/design/v2-2026-12/scenarios/support-error-card.json`、本交接。
修改：`LocalApiService.Routing.cs`（+3 路由）、`ui/v2/v2-shell.js`、`ui/v2/v2-workspace-core.js`、`ui/v2/v2-views.css`、`scripts/test-inventory.txt`（登记新前端测试）、`docs/design/v2-2026-12/scenarios/mock-server.cjs`（日志 ERROR 夹具改为 `java.lang.OutOfMemoryError: Java heap space` 以驱动错误卡；新增仅 mock 用的 `/api/support/errors|bundle/preview|bundle` 演示路由；不影响既有场景）。
未改：版本号、`.github/workflows/*`、既有诊断/反馈/AI 诊断/更新逻辑。

## 2. 验证结果（执行者自测）

| 验证 | 命令/对象 | 结果 | 原始证据 |
|---|---|---|---|
| 前端支持面契约 | `node --test ui/tests/v2-support-error-card.test.cjs` | **4 通过 / 0 失败**：SUPPORT-1 目录结构/≤2 动作；SUPPORT-2 与 C# `SupportErrorCatalog.cs` 码集合完全一致；SUPPORT-3 13 个归类正例 + 5 个不猜反例；SUPPORT-4 错误卡/预览/下载/本地不上传静态接线 | 本次终端输出；`smoke-support/run.log` 同级 |
| C# 定向（含新测试） | `dotnet test … --filter "FullyQualifiedName~SupportBundle"` | **23 通过 / 0 失败**：错误目录结构/唯一/8 族/≤2 动作；`ClassifyText` 12 正例 + 4 null 反例；ZIP 结构、逐条目泄密断言、脱敏计数；截断与空项省略；路由登记；真实 LocalApi 集成 | 终端输出（见 handoff 证据目录无独立文件，全量结果见 `gates-r4.txt`） |
| 前端 + 闭包定向 | `node scripts/gates.cjs --only inventory,closure` | **inventory PASS（754 通过 / 0 失败，750+4）；closure PASS** | 终端输出 |
| 全量五道门 | `node scripts/gates.cjs` | **exit 0**：`csharp PASS 2102 通过 / 0 失败 / 0 跳过`（2079+23）；`inventory PASS 754 通过 / 0 失败`；`css-tokens 71`；`closure PASS`；`v15 6/6 PASS`；四表 CSS **76,722 B ≤ 76,800 B**（余量 78 B） | `gates-r4.txt` |
| 真实 LocalApi 集成 | `SupportBundleApiTests`（`[Collection("LocalApiService")]`，真实回环 `HttpListener` + 内存 store + 临时 roots） | **通过**：`GET /api/support/errors` 200、≥12 项、每项 actions ≤2、唯一码；preview 200 且 `generatedLocally=true, uploaded=false`、文件名匹配 `pineglow-support-YYYYMMDD-HHMMSS.zip`、excluded ≥4；bundle 200、`application/zip`、`Content-Disposition` 含文件名、合法 ZIP 含 `manifest.json`+`summary.json`、summary 含真实实例名与版本；配置中的 refresh/access token、CurseForge key、账号 id 在所有响应与 ZIP 文本中均不出现；计数 `HttpMessageHandler.Calls == 0`（零出站）且临时根无 `.zip` 落盘 | `dev/PineglowLauncher.Tests/SupportBundleApiTests.cs` |
| 真实 Edge 冒烟（mock 夹具） | `ui-smoke.mjs --scenario support-error-card.json`（port 4226） | **1/1 场景 PASS**：日志页出现 `#v2SupportErrorCard[data-error-code=PG-MEM-001]`，含「内存不足」「可能原因」「建议操作」「不是对当前环境的确定判定」、2 个动作按钮；点「脱敏诊断包」出现 `#v2SupportBundlePreview`（`仅本地生成 · 不上传`、包含 `summary.json`/`logs/log-tail.txt`、不会包含 API Key 等），显示「生成并下载 ZIP / 收起」；`GET /api/support/bundle` 返回 zip 内容；点下载出现 toast「脱敏诊断包已生成…」并收起预览；再次打开后点「收起」消失 | `smoke-support/report.json`、`smoke-support/01-logs-error-card-dark.png`、`02-support-bundle-preview.png` |
| 既有场景回归（同 mock 进程内顺序执行） | `golden-path.json`、`phase1.json`、`phase2.json` | **2/2 PASS、2/2 PASS、3/3 PASS**（合计 8/8 场景含 support） | `smoke-golden/report.json`、`smoke-phase1/report.json`、`smoke-phase2/report.json` |
| 真实 EXE + WebView2 | Release 单文件 publish → `verify-ui-pages-live.cjs` | `UI-PAGES RESULT=PASS uiMode=v2 views=7/7 externalPending=0 exceptions=0 consoleErrors=0 uiAssetFailures=0 productLocalFailures=0` | `live-ui/report.json` |

**截图**：`D:/Projects/_worktrees/pg-w1-r1-20261225-evidence/smoke-support/01-logs-error-card-dark.png`（深色 1440×900：日志页上方 `PG-MEM-001 · 内存不足` 错误卡含原因/建议/两个动作，下方日志错误行高亮，工具栏新增「脱敏诊断包」）、`02-support-bundle-preview.png`（错误卡下方出现「脱敏诊断包 · 生成前确认」预览面板，绿色 chip「仅本地生成 · 不上传」，白名单包含项、不包含项、导出文件名及「生成并下载 ZIP / 收起」）。

## 3. 未验证 / 已知边界（必须保留）

1. **UI 冒烟使用 mock 的 `/api/support/*` 演示响应**，不是真实后端经浏览器联调；真实 `SupportBundleService` + `LocalApiService.Support.cs` 由进程内回环 HTTP 集成测试覆盖（不经过 Edge/WebView2）。真实单文件 EXE 仅跑了七视图 live 验收，未在 EXE 内点击错误卡/诊断包按钮。
2. **错误卡当前只接在「日志与诊断」页签且只看第一条 ERROR 行**：`firstErrorLine` 无法归类时（例如普通的 `NoSuchFileException`）不显示错误卡；其它错误场景（下载任务失败、启动预检失败、版本列表失败等）尚未统一接入错误卡，仍走原有错误提示。错误卡两个按钮目前是「复制错误行 / 打开日志目录」；目录里的「降低内存分配 / 切换下载源 / 重新登录 / 安装推荐 Java / 二分定位 / 修复游戏文件」等建议是文字指引，**未自动执行修复**。
3. 归类是基于关键词的「可能原因」，存在误归类可能，界面已明示「不是对当前环境的确定判定」；规则表前后端各一份，由测试锁定码集合一致（规则文本若漂移需人工同步）。
4. **诊断包真实 API 集成测试的日志尾部为空**（测试环境未创建 LauncherLog 文件），因此真实 ZIP 只验证了 `manifest.json`+`summary.json`；日志/报告的脱敏、截断、计数与 ZIP 内泄密断言由注入 `LogTail`/`RecentReport` 的单元测试覆盖。当前 `/api/support/bundle` 不读取既有诊断历史报告（`RecentReport` 传空串），日志尾部的真实读取依赖 `LauncherLog.GetCurrentLogFile()` 指向的当前日志文件；若文件不存在/不可读，包内只有 summary（manifest 会如实列出）。
5. 脱敏为模式匹配（共享 `DiagnosticRedactor` + 包前置整段 token 规则 + 邮箱），不保证覆盖任意非常规密钥格式；输入已限定 allowlist，原始 `AppConfig` 不进入服务。诊断包文件由浏览器下载保存到本机，未验证不同浏览器的下载提示/拦截行为，也未实现保存路径选择对话框。
6. 目录中 `PG-WV2-*` 与 W1-1 的错误码一致，但尚未把 W1-1 原生降级页/单测改为引用新 `SupportErrorCatalog`；属于后续统一接线项。
7. 四表 CSS 余量仅 **78 B**；后续任何新样式必须先精简。未做 Narrator/键盘-only 自动化验收；未改 base 版本号、未推送、未合入 main、未打 tag、未发 Release。

## 4. 独立复核（另起干净工作树，非执行者目录）

- 工作树：`D:\Projects\_worktrees\pg-w1-r3-qa-20261225` @ `qa/w1-r3-verify-20261225`（从 `b13d2f8` 切出；验证后已 `git worktree remove` 并删除临时分支）。
- `node scripts/gates.cjs` → **exit 0**：`csharp PASS 2102 通过 / 0 失败 / 0 跳过`；`inventory PASS 754 通过 / 0 失败`；`css-tokens 71`；`closure PASS`；`v15 6/6 PASS`；输出「基线来自 `b2d677d`，此后只改过文档，数字仍然成立」。原始日志：`gates-r4-qa-independent.txt`。
- 说明：独立复核覆盖全部自动化门禁（含真实 LocalApi 集成测试）；真实 Edge 冒烟截图与发布 EXE 的 `verify-ui-pages-live` 由执行者采集，未在独立工作树重采；mock 夹具下的 UI 冒烟不等同于真实 EXE 上点击验证。
