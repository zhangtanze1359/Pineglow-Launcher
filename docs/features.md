# 功能矩阵与能力清单

> **最后核对日：2026-12-15**（T-91，对照 `main@26b5156` 代码与 `release-notes/v1.1.0.md`、`v1.1.1.md`、`v1.2.0.md`、`v1.3.0.md` 逐节更新；当前版本 **v1.3.0**）。
> 本文取代旧《技术对比文档》的功能盘点（其逆向结论已过时）。不确定项标「**待核实**」，不编造。
> 验收数字以 `docs/baseline.md` 为准（当前基线 `e4e0ffe`：C# 1797 / 前端 665 / CSS token 167 / 资源闭包通过）。

## 一、前端 10 视图真实状态

> 视图数以 `ui/js/launcher.js` 的 `VIEWS` 表为准（9 个常规视图 + `playtime` 委托给 `SG.playtime` 模块），与 `ui/index.html` 的 `view-*` 容器数量一致，均为 10（2026-12-15 复核仍成立）。

| 视图 | 状态 | 说明 |
|---|---|---|
| home | ✅ 完整 | 启动/停止真实链路；主视觉为三层松林夜空场景（颜色随当前主题实时派生，v1.3.0）；新闻为实时源（见 news）；顶部状态胶囊悬浮显示下载/运行/备份/更新/提示（v1.3.0） |
| installations | ✅ 完整 | 实例管理（新建/复制/重命名/删除）+ Mod 弹窗（启停写盘、本地 `.jar` 拖拽/选文件导入 v1.1.0、批量更新与撤销）+ 资源包/光影分栏管理（v1.1.0）+ 实例导出 `.mcm` / 导出启动脚本（仅离线，v1.1.0）+ AI 崩溃诊断弹窗（含嫌疑 Mod 一键禁用）+ Mod 二分定位弹窗 |
| worlds | ✅ 完整 | 读存档列表 + 备份/恢复/删除（可恢复删除覆盖跨卷/占用/空间不足/中断，v1.1.0 真机回归） |
| servers | ✅ 完整 | 增删/ping 真实 |
| content | ✅ 完整 | 搜索真实 + 安装写盘（入队式） |
| skins | ✅ 完整 | 3D 皮肤预览（Three.js r160，`skin3d.js`）、上传皮肤已可用（pngBase64 + slim）；披风预览在设置页账号卡（v1.1.0） |
| downloads | ✅ 完整 | 远程版本 + 下载任务轮询 + 删除本地版本（v1.1.0）+ 加载器可用性一览（v1.2.0 起，v1.3.0 补构建号/快照同等展示） |
| news | ✅ 完整 | 独立新闻页；实时取自 Mojang 官方 `launchercontent.mojang.com/news.json`（白名单 host 校验 + 磁盘缓存按宿主隔离），生产路径无静态假新闻 fallback（`news.js`/`MinecraftNewsService.cs`） |
| settings | ✅ 完整 | 内存/Java/离线账号/日志查看器/更新/微软登录/代理/下载源/AI 提供商管理 + **外观分区**（主题工作室、玻璃质感开关、状态胶囊开关，v1.2.0/v1.3.0）；AI 多预设管理见下 |
| playtime | ✅ 完整 | 游玩时长树状图（按实例分组、跨午夜会话切分、区间汇总），数据取自 `/api/stats` |

> 注：旧版本文「worlds 仅 toast」「content 安装仅 toast」「skins 上传未实现」「home 静态新闻」等**均已过时**；skins 由「部分」升为完整（上传 + 3D 预览 + 披风条均已接通）。

## 二、能力全景（按模块）

### 账号体系
- 离线账号（离线 UUID 生成）✅
- 微软账号：设备码登录（microsoft.com/link 输码授权，无 redirect_uri 依赖）+ Refresh Token 续期 ✅
- 第三方皮肤站登录（Authlib 外置登录，Yggdrasil 协议，自建皮肤站/认证服务器）✅
- 多账号并存与切换 ✅
- 皮肤上传（pngBase64 + slim）✅
- 披风预览（v1.1.0）✅：设置页账号卡披风条，128×64 缩略图 + 名称 + 「当前」标记；只读披风图代理仅接受 `https://`、≤1 MiB、尺寸白名单 PNG；HTTP-only 纹理降级占位块；空态固定高度不撑破布局

### 游戏与版本管理
- 官方版本清单（piston-meta + 镜像回退）✅
- 版本安装/校验（SHA1 全量）/修复/删除 ✅；**删除本地版本**（v1.1.0：被实例直接使用需二次确认，被继承/运行中/下载中直接拒绝，删除后提示释放空间）✅
- 下载队列与后台任务 ✅、断点续传 + 可恢复任务 ✅
- 库文件/原生库/assets 并行下载 ✅
- 下载完成后自动把选中实例关联到新版本（v1.0.10）✅

### 加载器与整合包
- Forge / Fabric / NeoForge / Quilt 安装 ✅
- **OptiFine：仅官方清单只读查询（`OptiFineService`，T-73），不下载 jar、不做安装** ⚠️（旧版本文「OptiFine 安装 ✅」为误记，2026-12-15 对照代码更正；安装需先确认分发合规，仍未排期）
- **加载器可用性一览**（v1.2.0 起，v1.3.0 增强）✅：下载页按游戏版本标注五加载器状态（可用 / 仅预览 / 暂无构建，附构建号），并发拉五源、单源失败隔离、4 分钟 TTL 缓存（`LoaderAvailabilityService`）；快照/RC 同等展示但不自动安装；OptiFine 暂无 26.4 构建
- ⚠️ **缺 Cleanroom / Legacy Fabric**（加载器分发未授权 MR15/MR16，生态兼容硬缺口，见 [roadmap.md](roadmap.md)）
- Modrinth 整合包导入/安装/增量更新 ✅
- CurseForge 整合包导入（内置官方签发 Pineglow Key，已免 Key）✅
- 整合包导入总量上限**已可配置**（2026-12-28 核对 `0099170`，随 v1.6.7 发布）：`AppConfig.ImportMaxBytes` 默认 4 GiB、夹在 1 MiB–16 GiB，可用 `POST /api/config { importMaxBytes }` 调整；分块仍 2 MiB/块；旧单请求 JSON 通道保留 24 MiB 并提示改走流式 ✅
- 实例导出 `.mcm`（含 mods/config/resourcepacks/shaderpacks/saves + 实例配置，可再导入，流式返回）✅（v1.1.0）；**不与 Modrinth `.mrpack` / Prism `.prisminstance` 互通**（`.mrpack` 导出未实现）
- 升级前自动备份 ✅

### 实例系统
- 新建/复制（`mDuplicate` → `duplicateInstance`，完整克隆或仅用户数据，`InstanceIsolationService.CloneAsync`）/重命名/删除 ✅
- 实例级 Java 指定 ✅；实例隔离 `instances/<name>` 独立目录 ✅
- **多宿主域隔离**（v1.2.0 完成、v1.3.0 补全）✅：请求级 `AmbientHost` + 按宿主实例化的 `StorageRoots`，不同宿主实例间下载/内容/更新/新闻状态互不影响；新闻缓存与下载源按宿主隔离（v1.3.0），同一 instanceId 在两个宿主各用各的
- **导出启动脚本**（v1.1.0）✅：Windows `.bat`，仅离线账号；在线账号入口置灰写明原因；版本缺失/Java 不可用拒绝导出；临时文件 + 原子改名

### Mod 与内容管理
- 本地 Mod 启停/删除 ✅；**本地 `.jar` 导入**（v1.1.0：拖拽/选文件，zip 结构 + 元数据校验，单文件 20 MiB / 解压 256 MiB / 条目 2 万上限 + 高压缩比防炸弹，同内容跳过、同名不同内容改名保留，原子写失败不留半截，拖拽描边）✅
- 在线搜索（Modrinth + CurseForge）✅、依赖解析与自动安装（Modrinth 依赖图）✅
- Mod 更新检查（单个/批量）✅；**批量更新与撤销**（检查/替换/取消/撤销、jar 与 `.mcmini.json` 侧车一致性，v1.1.0 真机回归）✅
- Mod 健康检查：重复安装/依赖缺失/版本不匹配/加载器兼容 ✅
- Mod 二分定位（Bisect）：分批禁用定位崩溃元凶，结束自动恢复 ✅
- **资源包/光影管理**（v1.1.0）✅：两栏分目录（资源包认 `pack.mcmeta`、光影认 `shaders/`），各自导入/删除/打开目录，互不串目录
- 存档管理（导入/删除/备份）✅；服务器收藏 + 状态 Ping ✅

### Java 与启动
- Java 自动检测（常见路径/环境变量/注册表）✅
- Java 自动下载安装（SHA256 校验、版本匹配、按实例分配）✅
- **手选 Java**（v1.1.0，v1.1.1 校验加固）✅：实例设置选 `java.exe`/`javaw.exe`/JDK 目录（bin 布局与目录根都认），`-version` 校验可执行性与主版本；不兼容/校验失败给明确原因且不写配置；绿色版/非标准目录可用；实例设置保存 javaPath 同口径校验（拒 `notepad.exe` 类非 Java）
- **Java 版本不足提示**（v1.3.0）✅：目标版本要求更高 Java（如 26.4 需 Java 25）且当前偏低时启动前提示，一键下载正确版本并应用到该实例（`PrelaunchActions.InstallRequiredJava`）
- **26.4 图形 API 提示**（v1.3.0）✅：检测 26.4 实例 Default/Vulkan（或装 Iris/光影）时启动前提示切 Prefer OpenGL；崩溃分析首条图形 API 归因 + 一键切换（`GraphicsApiCompatService`：只改 `options.txt` 一行，先备份 `.bak`、原子替换、失败回滚；渲染后端始终以原版 options.txt 为准）
- 内存自动推荐（MemoryAllocationService）✅
- JVM/游戏参数自定义、窗口分辨率、直接加入服务器 ✅
- **只读日志查看器**（v1.2.0）✅：启动器日志与游戏 `latest.log` 尾部，行数/关键字/级别（INFO/WARN/ERROR）过滤，保留「打开日志目录」（`LogTailService`/`LocalApiService.Logs.cs`/`log-viewer.js`）
- 崩溃分析/诊断包导出 ✅
- 启动前环境检查（Java 存在/游戏目录/磁盘空间/内存预算）✅；**启动前检查四情况引导**（Java 缺失/版本不符/文件修复/同实例重试，v1.1.0 真机回归）✅
- **退出后自动备份四态**（v1.1.0）✅：成功/部分失败/超时/异常可见可重试，取消只落在两个存档之间不留 `.partial`；备份与启动按实际游戏目录协调（同目录备份未收尾时启动等待）
- 启动后最小化、退出后自动关闭 ✅

### 工程与体验
- **主题工作室**（v1.2.0）✅：设置 → 外观新建/编辑主题，8 语义色（主色/背景/卡片面/次级面/边框/文字/次级文字/危险色）派生 **72 个运行时颜色变量**（`ThemeProfileStore`），可选本地背景图（png/jpg/webp，≤10 MiB）；保存即生效、冷启自动恢复上次选中、一键恢复内置默认；损坏主题忽略并回退默认。**主题三态一致**（v1.3.0）：预览/应用/冷启同一套 72 变量，不再「预览变色、应用弹回」
- **状态胶囊（灵动岛，v1.3.0）**✅：顶部居中悬浮胶囊（`dynamic-island.js`，T-77），五场景（下载进度/启动与运行时长/更新可用/备份进度/一般提示）+ 错误态，优先级 error>download>game>backup>update>notice 排队只显示一条；悬停展开、点击钉住、Esc/点空白收起；游戏运行时自动极简；设置 → 外观可关（localStorage）
- **视觉升级（v1.3.0）**✅：三档玻璃质感只用于浮层（顶栏/侧栏状态条/抽屉弹窗/胶囊），正文列表实色分层；阴影两级、圆角基底 10px、标题字重降一档、留白加宽；玻璃质感开关（`data-glass`，localStorage，T-80），低端机或关闭时退回纯色
- 日志落盘（`%AppData%\MCMiniLauncher\logs\launcher-yyyyMMdd.log`，保留 7 天；目录名沿用历史 MCMiniLauncher，2026-12-15 代码复核仍如此）✅
- 自更新框架（check/download/sha256/apply，Gitee 主源 + GitHub 备用；v1.0.13 起 exe 走 CDN 版本目录）✅；**v1.0.4～v1.0.11 的 Release 无 exe 资产，自动更新不可用需手动下载**（历史缺口，见 v1.1.0 发布说明）⚠️
- 多下载源：**official + BMCLAPI**（MCBBS 镜像 2026-11 已下线，旧配置 `mcbbs` 自动迁移 `bmclapi`）；默认官方源，BMCLAPI 为手动可选项，测速只给推荐（`ChooseAutoSource` 仅用于 recommended 展示，不自动换源，与 D1 合规决议一致）✅（旧版本文「official/bmclapi/mcbbs」已过时）
- 皮肤站预设 ✅、HTTP 代理设置 ✅
- 游玩统计（启动次数/时长，PlayCount/TotalPlaySeconds）✅
- 拖拽导入整合包 ✅、i18n 双语 ✅、深色模式 ✅（单一暗色基底 + 主题工作室自定义色；**无亮色模式**）
- 崩溃分析（规则引擎 CrashAnalyzerService，v1.3.0 起含 26.4 图形 API 归因）✅ + **AI 崩溃诊断**（`instances/{id}/diagnose`，OpenAI 兼容）✅
- **AI 提供商管理**：**6 个内置预设**（DeepSeek / MiniMax 中国区 / OpenAI / 通义千问 / 智谱 / Ollama，`AI_PRESETS`），可新增/编辑/删除/设为当前，Key 走 SecretStore 不入盘；**发布安全模式只放行 DeepSeek（api.deepseek.com/v1）与 MiniMax 中国区（api.minimaxi.com/v1）两个精确 HTTPS endpoint**（`AiEndpointPolicy` allowlist），其余预设标注不可用、选中不发送；任意自定义 endpoint 与 localhost Ollama 暂禁用 ⚠️（旧版本文漏 MiniMax、未写安全模式限制，2026-12-15 更正）

## 三、工程加分项

- 断点续传 + 可恢复任务（重启后恢复未完成任务）✅
- 凭据安全存储（Windows 凭据管理器，非 Windows 降级 secrets.json，`SecretStore` 双后端）✅
- 诊断包导出 ✅
- 命名空间统一 `Pineglow.Launcher.*` ✅
- 版本号单一来源（csproj `<Version>` = 程序集版本 = `LauncherService.LauncherVersion`，**当前 1.3.0**；旧文「= 1.0.0」已过时）✅
- 单文件自包含发布（win-x64；原生库随单文件自解压，UI 静态资源嵌入程序集按指纹解包）✅
- 多宿主域隔离（请求级 AmbientHost + 按宿主 StorageRoots，见上）✅
- 测试体系：xUnit + node 前端测试 + CI 三平台矩阵；当前基线 C# 1797 / 前端 665 / CSS token 167 / 资源闭包通过（`docs/baseline.md`，`e4e0ffe`）✅
- CSS token 契约：`:root` 外零字面色值，`check-css-tokens.cjs` 门槛绿（167 token；**门槛当前只扫 figma/pineglow/redesign 三层，第四层 visual-overlay.css 不在清单**，见遗留事项）

## 四、遗留事项（未完成）

- 🟢 ~~微软登录 DeviceCode 降级（二期）~~ ✅ 已实现
- 🟢 ~~`figma.css` 硬编码色值违反 token 规则~~ ✅ 已解决（2026-12-15 实测 `check-css-tokens.cjs` exit 0：三层 CSS 无字面色值、无未定义引用、无死回退）
- 🟡 **visual-overlay.css 未纳入 css-tokens 门槛清单**（第四层最后加载，门槛只扫前三层；是否纳入由 L5 决策，主题工作室设计稿 §7 已登记为 token 漂移风险）——**待核实**其 token 卫生现状
- 🟠 **OptiFine 安装未实现**（仅清单只读查询；分发合规未确认前不排期）
- 🟠 **Cleanroom / Legacy Fabric 缺失**（分发未授权 MR15/MR16）
- 🟠 **`.mrpack` 导出 / Prism 互通未实现**（v1.2 候选未交付，顺延）
- 🟢 ~~整合包 24 MiB 总量上限~~ ✅ 已解除（`0099170`：上限可配置 + 磁盘预检 `PG-DISK-001` + finish 非阻塞）；原「补磁盘预算与取消清理」两项已随该提交落地
- 🟠 **亮色模式 / 主题亮暗对未实现**（主题工作室 MVP 为 single 暗色基底；完整亮色需审计暗色硬编码，见 `docs/design/theme-studio-v1.2.md` §7）
- 🟡 **AI allowlist 仅 2 endpoint**（其余 4 预设不可发送；扩展需单独安全评审）
- 🟡 **v1.0.4～v1.0.11 存量用户自动更新不可用**（历史 Release 无 exe 资产，只能手动下载升级，无法远程补救）
- 🟡 插件/脚本扩展能力（长远，非当前；结论见 `docs/design/platform-decision-2026-12.md` ②）
- 🟡 跨平台（仅 win-x64 交付；评估见 `docs/design/platform-decision-2026-12.md` ①）
