# 松光启动器 · 启动器研究报告长线落地计划

> **制定：2026-12-25（Asia/Hong_Kong）** · 轨道：`docs/mc-launcher-roadmap-20261225`
> **依据：** [主流 Minecraft 启动器全景研究报告](../research/mc-launcher-study/README.md)（2026-12-23 快照；R1–R10、12 条可复用架构模式、D1–D14、X1–X10）
> **代码基线：** `feat/astryx-ui-polish-20261224 @ 068dcc1`（= `origin/main @ 3909652` v1.6.6 + v1.6.7 三项反馈修复 + Astryx 视觉/动效打磨）
> **进度树：** `tree-463afb6c65dba8df`（松光研究落地长线计划）

---

## 0. 一页结论

1. 报告建议的 **R1–R10 不是从零开工**：松光在诊断包、日志、崩溃分析、二分恢复、自动备份、多源下载、离线/微软/Authlib 账号、更新 SHA-256 校验与回滚上已有大量真实能力；真正缺的是**统一状态机、事务边界与失败可解释性**，以及第一公里（WebView2 预检、零状态引导）和信任面（清单独立验签）。
2. 执行按 **四波 + 持续治理** 推进：**Wave 0 治理 → Wave 1 启动与信任面 → Wave 2 事务与作业底座 → Wave 3 体验与生态**；每波拆成独立可验收工作包，每包独立工作树、独立提交、独立复核。
3. **硬边界（来自报告 §0.4 与 §7）**：松光继续保留完整版本下载、安装、加载器安装与修复能力；PCL2 停止提供 MC 下载只是其自身个案，**不照搬、不作为趋势**；GDLauncher Carbon 为 BUSL-1.1，**只借机制不引用代码**；不实机运行竞品、不臆造用户数/满意度；时间成本均为规划粗估，不是排期承诺。
4. 2026-12-25 首批动作：固化报告 + 本计划入库；启动 **W1-1（R2 WebView2 预检 + 原生降级说明页）**。

---

## 1. 事实基线（2026-12-25 核对）

| 项 | 现状 | 证据 |
|---|---|---|
| 已发布主线 | `v1.6.6` @ `origin/main 3909652`，tag `v1.6.6` | GitHub Release / 更新渠道已验：Gitee `update.json`=1.6.6、COS 直链 200 |
| 最新产品头 | `feat/astryx-ui-polish-20261224 @ 068dcc1`（领先 origin/main 6 个提交，0 落后） | `git merge-base` = `3909652` |
| 基线门禁 | C# **2059** / 前端 **744** / CSS token **71** / 四表 CSS **75,498 B ≤ 76,800 B** / closure PASS / v15 6/6 PASS | `docs/baseline.md`；独立工作树复核日志 |
| 真实渲染验收 | Edge 烟雾 `phase1` 2/2 + `phase2` 3/3 PASS；Release 单文件 EXE 真实 WebView2 七视图 **7/7 PASS** | `pg-astryx-polish-20261224-evidence/` |
| 架构形态 | Avalonia 12 仅做 WebView2 宿主；`ui/` 纯 HTML/CSS/JS；.NET 10；`LocalApiService`（HttpListener + 令牌 + Origin 校验）；交付仅 win-x64 单文件自包含 | `docs/architecture.md`、`AGENTS.md` |
| 测试与守卫 | 168 个 C# 测试文件；`ui/` 前端测试由 `scripts/test-inventory.txt` 双向断言 | 仓库磁盘实际枚举 |
| 未合入资产 | Astryx 分支未推送/未合 main/未发版；`docs/research/mc-launcher-study/` 原先未入库 | 本次文档提交一并入库研究报告 |

> ⚠️ 本计划基于**静态检索 + 既有交付记录**整理差距；每个工作包开工第一步是读实际代码并补齐证据，不得把本表的「现状」当作已完成验收。

---

## 2. 差距矩阵（R1–R10 ↔ 当前实现）

| ID | 报告建议 | 已有（初步核对） | 缺口 | 归属波次 |
|---|---|---|---|---|
| **R2** | WebView2 预检 + 原生降级说明页 | `StartupFailureReporter` 捕获异常后写 `startup-error.log` + Win32 `MessageBoxW`；`WebShellWindow` 初始化异常也走同一路径（`Program.cs` / `WebShellWindow.axaml.cs`） | 无启动前探测；无原生降级页（错误码/必需组件/打开下载页/复制修复命令/打开日志目录/重试）；无固定版/环境变量探测；异常与缺失未分类 | **Wave 1 · W1-1** |
| **R1** | 零状态黄金路径 | 已有 onboarding 扫描（`LocalApiService.Onboarding.cs`，识别 PCL2/HMCL/Prism/Modrinth 目录并接管）；已有实例创建、下载、启动 | 无实例时没有统一「安装并开始游戏」三步引导；首次启动转化未规格化 | **Wave 1 · W1-2** |
| **R4** | 可解释错误卡 + 一键脱敏诊断包 | `DiagnosticReportService` / `DiagnosticSnapshotService` / `CrashAnalyzerService` / `AiDiagnoseService` / `LocalApiService.Diagnostics.cs` 已有诊断能力 | 无统一错误码族与「对象+步骤+可能原因+≤2 主操作」卡片；脱敏导出缺 allowlist 清单与本地生成展示 | **Wave 1 · W1-3** |
| **R10** | 可信分发与更新治理 | `UpdateService`：SHA-256 清单校验、下载前校验、拷 `.part`、备份当前 exe、替换后逐字节校验、失败回滚；`LocalApiService.Update.cs` 双源并发 | 清单 SHA-256 不证明发布者身份（代码注释已自陈）；无清单独立签名/轮换；无覆盖「截断/错签/写失败」的故障注入测试 | **Wave 1 · W1-4** |
| **R3** | 统一持久化 Job 中心 | `BatchUpdateJob`、`ImportJobRegistry`、`ImportUploadSessions`、`DownloadTaskStatus`、`ImportJobRegistry` 等分散注册表/内存态 | 无跨重启持久 `Job` 模型、统一 phase/errorCode/SSE 投影；灵动岛与任务抽屉不同源 | **Wave 2 · W2-1** |
| **R5** | 更新/整合包变更为可回滚事务 | `ModpackLifecycleService`、`ModReplacementService`、`RecoveryStoreSupport`、`BisectRecoveryStore`、`AutoBackupService`、`UpdateService` 备份回滚 | 安装/更新/导入写路径未统一为「暂存→校验→原子切换→恢复点」；实例元数据无 Draft→Snapshot 事务 | **Wave 2 · W2-3** |
| **R7** | 离线/弱网优先 | 离线账号、本地已有版本启动、更新检查回退 | 远端元数据/新闻/皮肤/更新请求对启动的阻塞面未系统化；缓存无离线徽标/时间戳 | **Wave 3 · W3-3** |
| **R8** | 多下载源按域透明、可核验、可回退 | `MirrorHelper`、下载源切换、代理/TUN | 缺按资源域展示首选/备选/最近延迟与状态（含时间戳）的诊断面板；任务未逐条标注实际命中源 | **Wave 3 · W3-1**（后端底座在 W2-2） |
| **R9** | 身份分层 + 令牌生命周期自助恢复 | `AccountService`、`MicrosoftAuthService`、`MicrosoftBrowserAuthorizationService`、`SecretStore`、`AuthlibInjectorService` | 账号状态机（ok/expired/refreshing/invalid）UI 与「一键刷新会话/重新登录/移除并保存档」未统一规格化 | **Wave 3 · W3-2** |
| **R6** | 默认值 + 渐进披露 + 可访问性统一 | Astryx 打磨已统一 token/焦点环/`prefers-reduced-motion`；Theme Studio 已有 8 色/亮暗 | 设置首屏常用项收敛、密度/字号缩放/高对比/减少动效纳入同一规范；键盘全链路测试 | **Wave 3 · W3-4** |

**架构模式（报告 §4）映射**：A1 持久 Job→W2-1；A2 ContentStore/分片锁/staging→W2-2/W2-3；A3 候选链+Range→W2-2；A4 集中网络配置→W2-2；A5 Draft→Snapshot→W2-3；A6 LaunchPipeline→W2-4；A7 参数规则构建器→W2-4；A8 启动前自修复→W2-4；A9 整合包三方哈希→W2-3；A10 Pack/Loader 适配器→保持现状、按需规格化；A11 进程对账/日志脱敏限容→W2-4；A12 单一状态源 + schemaVersion→持续治理。

---

## 3. 波次与工作包

### Wave 0 · 治理与基线（本次）

| 项 | 状态 | 说明 |
|---|---|---|
| 收录 `docs/research/mc-launcher-study/` 10 份文档 | 本次提交 | 报告 + t1–t4 底稿 + CSV |
| 落盘本执行计划 | 本次提交 | `docs/planning/mc-launcher-study-execution-20261225.md` |
| 建长线目标与进度树 | 已建 | goal `goal-917d74ba-6b91-4832-a1c1-c47ac766c93c`；tree `tree-463afb6c65dba8df` |

### Wave 1 · 启动与信任面（先做）

#### W1-1 · R2 WebView2 预检 + 原生降级说明页（优先）
- **借鉴**：Modrinth 官方支持文（用户误删 WebView2 致 App 不启动）、BakaXL v4 依赖说明；报告 R2。
- **范围**：
  1. `WebView2RuntimeProbe`（可注入注册表读取器，纯逻辑可单测）：读取 Evergreen 注册表 `pv`（HKLM 32 位视图 `WOW6432Node`、HKLM 64 位视图、HKCU），兼容 `WEBVIEW2_BROWSER_EXECUTABLE_FOLDER` 固定版；`0.0.0.0`/空视为缺失；输出 `{State: Present|Missing|Unknown, Version, Source}`。
  2. 原生 Avalonia 降级窗口（不依赖 WebView）：错误码 `PG-WV2-001`（未检测到 Runtime）/`PG-WV2-002`（Runtime 初始化失败）；标题/说明/所需组件（Microsoft Edge WebView2 Runtime · Evergreen）；动作：打开官方下载页、复制修复命令（`winget install --id Microsoft.EdgeWebView2Runtime -E`）、打开日志目录、重试启动、退出。初始化异常只展示脱敏摘要。
  3. `App` 启动编排：迁移/日志后、创建窗口前探测；`Missing` 直接进降级页（不创建 WebShell）；`Unknown` 照常尝试启动，实际初始化异常时切到降级页（`PG-WV2-002`）而非 MessageBox；正常路径零变化。
  4. 不静默下载/安装任何组件。
- **验收**：单测覆盖 64 位/32 位/HKCU/0.0.0.0/缺失/固定版/读取异常；正常路径 `verify-ui-pages-live` 七视图仍 7/7 PASS；缺失路径有实机截图与报告；`node scripts/gates.cjs` 全绿。
- **粗估**：M。**风险**：注册表视图差异导致假阴性 → 探测保守 + 启动异常兜底；不得因预检误判阻断正常可用机器。

#### W1-2 · R1 零状态黄金路径
- **借鉴**：HMCL 无实例点开始游戏自动装正式版；GD 选包→安装→Play；官方大 Play。报告 R1。
- **范围**：无实例空态主 CTA「安装并开始游戏」驱动三步：① 账号（离线/微软/可稍后）② 安装最新正式版（可换版本/加载器；真实进度、可取消）③ 进入实例并启动。每步可退回；失败留在原步并显示原因与重试；复用现有 LocalApi；不新增遥测。
- **验收**：空白数据根走完三步并成功启动（mock 后端真实 Edge 冒烟 + 单文件 EXE 实测）；中途取消不损坏任何已有内容；无实例时不会掉进下载筛选页。
- **粗估**：M。

#### W1-3 · R4 可解释错误卡 + 一键脱敏诊断包
- **借鉴**：HMCL 错误规则/crash zip；Modrinth Troubleshooting + 自动脱敏 debug info；GD 账号过期两按钮。报告 R4。
- **范围**：`ErrorCatalog` 错误码族（网络/DNS/代理、429、超时、认证过期、Java 缺失/不匹配、内存不足、Mod 冲突/缺前置、文件占用、磁盘、WebView2、完整性失败）；每码输出对象、步骤、可能原因（标注「可能」）、≤2 个主操作、可展开详情；`RedactedDiagnosticsExporter` allowlist 本地打包 zip，导出前列明包含项，不上传。
- **验收**：每错误码至少一条恢复夹具测试；抽检导出包无令牌/邮箱/用户名/密码；错误卡在真实页面可见；`gates` 全绿。
- **粗估**：M。

#### W1-4 · R10 更新清单独立验签 + 回滚故障注入
- **借鉴**：PCL 2.99.1.0 ECDSA 验签/增量失败回退完整包；HMCL SHA-256/自验签；ATL 可复现。报告 R10。
- **范围**：更新清单增加独立签名验证（内置公钥、可轮换、失败明确错误码）；保留上一可用版本；故障注入测试覆盖截断/错签/写失败并证明旧版可启动、数据无损；更新说明固定列出 SHA-256 与来源 commit/tag。
- **验收**：签名正/负样例与密钥轮换单测；故障注入全部回退旧版；不静默降级为无签名信任；`gates` 全绿。
- **粗估**：M–L。**边界**：不把杀软误报当靠关闭安全软件解决；不在无授权下推送/发版。

### Wave 2 · 事务与作业底座

| 包 | 目标 | 关键验收 | 粗估 |
|---|---|---|---|
| **W2-1 统一持久 Job 中心（R3）** | `Job {id,type,subjectId,subjectName,phase,progress,bytes,speed,eta,cancellable,paused,errorCode,logsRef}` 持久化；LocalApi SSE/轮询快照；灵动岛/任务抽屉同源；覆盖安装、校验、修复、导入、更新、备份、导出 | 并发安装+整合包更新+备份下切页/重开窗口仍见全部；取消任一不损坏旧实例；不可暂停阶段不显示假暂停；重启可恢复/标记中断 | L |
| **W2-2 下载候选链 + Range 续传 + 统一限流（A3/A4）** | `NetworkOptions` 单一来源；`DownloadClient` 候选链（每候选独立超时/重试）；`Range/If-Range` 或 `Range+Content-Range` 对齐；处理 200/206/416；429 `Retry-After` 全局退避；流式哈希+校验后原子发布 | 断点续传/服务器不支持续传/416/429 夹具测试；并发上限与取消干净；任务记录实际命中源 | M–L |
| **W2-3 实例 Draft→Snapshot 与事务更新恢复点（R5/A5/A9）** | 实例元数据独占 Draft→commit 不可变 Snapshot，失败 Abort；安装/整合包更新暂存→校验→原子切换；恢复点可索引/校验/一键回到变更前；三方哈希保护用户改动 | 取消/写盘失败/文件占用后旧实例仍可启动；故障注入后可回滚；更新前显示将增/删/改文件 | L |
| **W2-4 LaunchPipeline + RuntimeRepair + 进程对账（A6/A7/A8/A11）** | 启动步骤流水线可中止/发事件/定位失败步骤；`ArgumentList` 逐参构建；启动前只补缺失/损坏运行文件；`running.json` 登记 pid+startTime 并对账孤儿进程；日志脱敏/限容 | 每步骤失败有明确错误码与下一步；重启启动器后仍在跑的游戏被识别；日志不含 token | M–L |

### Wave 3 · 体验与生态

| 包 | 目标 | 关键验收 | 粗估 |
|---|---|---|---|
| **W3-1 R8 下载源按域透明**（依赖 W2-2 来源标注） | 「下载与网络」诊断面板：每类资源首选/备选/最近延迟/状态/时间/用户覆盖；按域回退可核验；一键恢复自动 | 模拟首选超时自动降级且 UI 标注；日志证明未请求被禁用源；不改写主机 | M |
| **W3-2 R9 身份分层 + 令牌自助恢复**（依赖 W2-1/W2-4） | 启动身份（离线/微软/Authlib）与服务账号分层；账号卡状态/上次验证/可用范围；一键刷新会话/重新登录/移除并保存档；导出包无 token | 过期状态有合法受限离线路径；无需删缓存文件即可重登；导出脱敏抽检通过 | M |
| **W3-3 R7 离线/弱网优先** | 更新检查与非必要远端请求不阻塞本地 UI/已装实例启动；缓存标时间戳与离线徽标；断网启动已装离线实例成功；恢复后任务可重试 | 断网夹具：首页无阻塞弹窗、已装实例启动成功；缓存不冒充在线 | M–L |
| **W3-4 R6 默认值 + 渐进披露 + 可访问性统一** | 设置首屏常用 5–6 项（Java 状态、下载源摘要、主题、更新状态），高级可搜索；密度/字号缩放/高对比/减少动效/可见焦点统一规范 | 键盘-only 新建实例→启动；对比度审计无 AA 失败；新用户 5 秒内找到开始/安装 | M |

### 持续治理

- **C-1 schemaVersion 与版本化迁移**：状态/事件 DTO 带 `schemaVersion`，配置 JSON 带 `version` 并在启动迁移；前端契约测试。
- **C-2 每包独立复核**：每包完成后在**干净工作树**重跑门禁/真实渲染并归档证据；执行者不自签。
- **X1–X10 反模式回归守卫**：把已修复的失败模式（取消更新毁原包、进度假暂停、假「已是最新」、平台/文档状态漂移等）逐条变成测试或门禁断言。

---

## 4. 单包执行协议（Definition of Done）

1. **独立工作树**：从当前集成尖端切 `feat/w<波>-<包>-<日期>`（首包从 `068dcc1` 或本 docs 提交头）；严禁直接改 `D:\Projects\松光启动器` 或 `main`。
2. **先证据后实现**：开工先读实际代码/行为，补一份差距核实记录（可并入该包 handoff）；写失败复现/契约测试。
3. **可判定验收**：每包有明确验收场景（正常 + 至少两类失败/边界），写成自动化测试；UI 走 `verify-ui` 的 `ui-smoke` 场景 + 真机 `verify-ui-pages-live`。
4. **门禁**：`node scripts/gates.cjs` 五道门全绿（C# 全量 / 前端全量+清单 / css-tokens / closure / v15）；涉及 CSS 仍守四表 ≤ 76,800 B、零渐变/毛玻璃/无限动画。
5. **文档与基线**：提交 `docs/handoff/<包>.md` 与 `docs/evidence/<包>/`（原始日志/截图/报告）；`docs/baseline.md` 仅在四门全绿后 `--baseline` 刷新。
6. **复核**：另建干净工作树重跑；独立 reviewer 或编排方复核通过才算完成。执行者自测不等于验收。
7. **提交纪律**：显式 `git check-ignore` + `git add -- <paths>`；提交身份 `松光启动器 <launcher@pineglow.local>`；不 `git add -A`。
8. **授权红线**：**不推送、不打 tag、不发 Release、不改 `.github/workflows/*` 通过条件、不删测试/不迁就实现改断言**。合入与发版等用户明确指令。
9. **协作**：长线由 captain 统一更新进度树与看板；需要并行时再按 AgentTeams 暂存计划待批。

---

## 5. 验证命令（在对应工作树内执行）

```powershell
# 五道门（主门禁）
node scripts/gates.cjs

# 快速确认基线新鲜/静态约束（改 CSS/JS 时）
node scripts/gates.cjs --only inventory,css-tokens,closure,v15 --require-fresh-baseline

# Edge 烟雾（UI 改动）
node scripts/ui-smoke.mjs --scenario docs/design/v2-2026-12/scenarios/phase1.json `
  --base-url http://127.0.0.1:4211 --out-dir <evidence>/smoke-p1 --json <evidence>/smoke-p1/report.json

# Release 单文件 EXE + 真实 WebView2 七视图
dotnet publish dev/PineglowLauncher/Pineglow.Launcher.csproj -c Release -r win-x64 --self-contained `
  -p:PublishSingleFile=true -p:EnableCompressionInSingleFile=true -p:DebugType=None -p:DebugSymbols=false -p:PublishDir=<out>
node scripts/verify-ui-pages-live.cjs --app <out>\Pineglow.Launcher.exe --out <evidence>/live --json <evidence>/live/report.json
```

> PATH 守卫：`$env:PATH = "C:\Windows\System32;C:\Windows;$env:PATH"`；只在 `_worktrees/` 跑 `dotnet test`（主工作区会假失败）。

---

## 6. 明确不做 / 边界

- **不照搬 PCL2 停止提供 MC 下载**：松光保留完整版本下载、安装、加载器、修复链路（报告 §0.4）。
- **不引用 GDLauncher Carbon 代码**（BUSL-1.1，仅机制对照）；不引入竞品源码或品牌资产。
- **不换技术栈**：保持 .NET 10 + Avalonia 12 极简宿主 + WebView2 + `ui/` 纯 Web；机制用 C# 等价实现。
- **不承诺跨平台交付**：仍仅 win-x64 单文件；Linux/macOS 仅构建验证。
- **不新增遥测上传、不做云账号/社区体系**：报告里任何涉及数据/行为统计的建议必须先显式 opt-in，本计划默认不做。
- **不把「关安全软件/加 Defender 排除」当成功路径**；签名也不保证杀软不误报。
- **不把未核实指控当事实**（TLauncher spyware 等）；数据时点为 2026-12-23 快照。

---

## 7. 进度看板（随执行更新）

| 波次/包 | 状态 | 工作树/分支 | 提交 | 验收证据 |
|---|---|---|---|---|
| Wave 0 · 收录报告与执行计划 | 进行中 | `pg-mc-roadmap-20261225` @ `docs/mc-launcher-roadmap-20261225` | 待提交 | 本文件 |
| W1-1 R2 WebView2 预检 + 原生降级页 | **已验收**（独立工作树复跑门禁 PASS；待在用户授权后合入/发版；见 [handoff](../handoff/w1-1-webview2-fallback-20261225.md)） | `pg-w1-r2-20261225` @ `feat/w1-r2-webview2-fallback-20261225`（自 `93255b9`） | `339741e` + `53f71a8` | `pg-w1-r2-20261225-evidence/`：`gates-r2.txt` 与 `gates-qa-independent.txt`（C# 2079/前端744/CSS71/五道门 PASS）、`live-ui/report.json`（EXE 七视图 7/7 PASS）、`fallback-window.png`（PG-WV2-001 实机原生页）、`cli-*.txt`（exit 0/2） |
| W1-2 R1 零状态黄金路径 | **已验收**（独立工作树复跑门禁 PASS；待在用户授权后合入/发版；见 [handoff](../handoff/w1-2-golden-path-20261225.md)） | `pg-w1-r1-20261225` @ `feat/w1-r1-zero-state-golden-path-20261225`（自 `9016eaf`） | `daebac9` + `e40f130` | `pg-w1-r1-20261225-evidence/`：`gates-r1.txt` 与 `gates-qa-independent.txt`（C# 2079/前端 750/CSS 71，四表 76,703B）、`smoke-golden/`（真实 Edge 2/2 场景 + 6 张截图）、`smoke-phase1/`+`smoke-phase2/`（5/5 场景回归）、`live-ui/report.json`（EXE 七视图 7/7 PASS） |
| W1-3 R4 错误码/错误卡/脱敏诊断 | **已验收**（独立工作树复跑全量门禁 PASS；待在用户授权后合入/发版；见 [handoff](../handoff/w1-3-r4-support-error-bundle-20261225.md)） | `pg-w1-r1-20261225` @ `feat/w1-r1-zero-state-golden-path-20261225`（承接 `29b8ea1`） | `b2d677d` + `b13d2f8` | `pg-w1-r1-20261225-evidence/`：`gates-r4.txt` 与 `gates-r4-qa-independent.txt`（C# 2102/前端 754/CSS 71，四表 76,722B）、`smoke-support/`（真实 Edge 1/1 场景 + 2 张截图）、`smoke-golden/`+`smoke-phase1/`+`smoke-phase2/`（7/7 回归）、`live-ui/report.json`（EXE 七视图 7/7 PASS）；真实 LocalApi 集成测试 1 条在 C# 全量内 |
| W1-4 R10 更新验签/回滚故障注入 | **已验收**（独立工作树复跑全量门禁 PASS；待在用户授权后合入/发版；见 [handoff](../handoff/w1-4-r10-update-signing-rollback-20261225.md)） | `pg-w1-r1-20261225` @ `feat/w1-r1-zero-state-golden-path-20261225`（承接 `ef875d4`） | `938b6f7` + `ba08104` | `pg-w1-r1-20261225-evidence/`：`r10-targeted-tests.txt`（13 条新测试通过，含真实 `.bat` 回滚 `state=replace_failed` 与旧启动器重启证据）、`gates-r10-baseline.txt` 与 `gates-r10-qa-independent.txt`（C# 2115/前端 755/CSS 71，四表 76,722B）、`live-ui/report.json`（EXE 七视图 7/7 PASS） |
| W2-1 统一持久 Job 中心 | **进行中 · 第一至四阶段完成**（JobCenter 核心/落盘/恢复/API + 旧任务只读投影与统一 revision/SSE + 只读镜像持久化 + live-download 暂停/继续控制桥（暂停已实测，继续路径未自动实测）；前端任务抽屉/灵动岛同源、其它任务控制与真实并发证据仍待做；见 [handoff](../handoff/w2-1-job-center-core-20261225.md)） | `pg-w2-job-20261225` @ `feat/w2-job-center-20261225`（从 `b239148` 新开独立 worktree） | `b177481` + `902aca5` | `pg-w2-job-20261225-evidence/`：`gates-w2-job-baseline.txt`（C# 2123/前端 755/CSS 71，v15 6/6）、`gates-w2-job-qa-independent.txt`（独立工作树 @902aca5 五道门 PASS） |
| W2-2 下载候选链/Range/限流 | 待开始 | — | — | — |
| W2-3 Draft→Snapshot 与事务更新 | 待开始 | — | — | — |
| W2-4 LaunchPipeline / RuntimeRepair | 待开始 | — | — | — |
| W3-1~W3-4 | 待开始 | — | — | — |
| C-1/C-2 持续治理 | 持续 | — | — | — |

**状态口径**：`待开始`（未起工作树）→ `进行中`（已有工作树/提交）→ `待复核`（实现+自测完成，等独立复核）→ `已验收`（独立工作树门禁/真机通过并记录证据）→ `已归档`（用户确认合入/发版后）。

---

## 附：报告 §7.2 九条限制是本计划的**强制前置**（2026-12-28 补登）

研究报告 [README.md](../research/mc-launcher-study/README.md) §7.2「必须保留的九条限制」不是建议，是**任何引用该报告的工作包、发布说明、对外文案都必须满足的约束**。原文已逐条写在报告里，这里只做索引与执行口径，不复制正文：

| # | 限制主题 | 执行口径 |
|---|---|---|
| 1 | 数据时点与代理性质 | 引用数字必须标「2026-12-23 快照」并说明 star/下载/播放是关注或分发代理，**不得**表述为用户数、活跃或满意度 |
| 2 | 排名口径 | 不写「增长第一」「用户最多」这类单一赢家；写「场景选择」而非排名 |
| 3 | 下载/发布口径陷阱 | 资产级 `download_count` 不得当作使用量；不同产品的主渠道不可混排 |
| 4 | PCL2 个案边界 | **不得**把「移除下载/安装链路」列为建议；松光保留完整下载/安装/加载器/修复能力 |
| 5 | 许可证非法律意见 | 许可结论需逐路径法务评估，**不得**当作可用性结论 |
| 6 | 架构仅静态阅读 | 架构结论必须标注「未编译/未运行/未实测」 |
| 7 | 产品未实机 | 设计模式是机制归纳，**不得**写成因果或效果承诺 |
| 8 | 风险指控 | TLauncher 等指控未核实，**不得**作为事实写入 |
| 9 | 覆盖缺口 | 结论只对证据范围负责；无公开 MAU/时间序列，中国区渠道不可见 |

**为什么单独写这一段**：报告正文里九条是「研究方法的自律」，但下游文档（发布说明、路线图、对外文案）不会自动读到它们。把索引放到计划文档里，等于给每个工作包一个「开工前必读」的锚点 —— 这也是本轮对「9 条限制未实施」的唯一可执行解释：它们约束的是**表述**，不是代码，因此没有实现位点，只有引用位点。

