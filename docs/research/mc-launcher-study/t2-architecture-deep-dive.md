# 主流开源 Minecraft 启动器源码级架构拆解（t2 底稿）

> 取证时间：2026-12-23（Asia/Hong_Kong）
> 方式：只读浅克隆官方仓库的 release tag（GDLauncher Carbon 无 tag，取 `develop`），本地只读检索；未改动任何仓库源码。所有行号均来自本副本。
> 标注约定：带 `文件#Lxx` 的结论为直接读源码所得；“未验证”表示本仓库内未读到实现或依赖在仓库外。

## 0. 仓库基线（先核对再拆）

| 项目 | 官方仓库 | 许可证 | 最新稳定版 / tag | 发布日期 | 调研使用的 tag commit | 调研时上游 HEAD |
|---|---|---|---|---|---|---|
| HMCL | [HMCL-dev/HMCL](https://github.com/HMCL-dev/HMCL) | `GPL-3.0-or-later WITH AdditionRef-HMCL`（源码头 SPDX；根 `LICENSE` 为 GPLv3；`AdditionRef-HMCL` 条款文本未在仓库内检到，**具体附加条款未验证**） | `v3.17.3` | 2026-11-27 | `b81196481bdbc4d1efe5c7dcb5fe5ab0dc35d6ce` | `ba8a707c3f1e4d31916055d9704d620887a93be2` |
| Prism Launcher | [PrismLauncher/PrismLauncher](https://github.com/PrismLauncher/PrismLauncher) | GPL-3.0（`COPYING.md`：GPLv3；含 MultiMC 的 Apache-2.0 代码） | `12.0.0` | 2026-12-01 | `9e44e925e7c8b16e2935de3e6878483afef8b032` | `40dc36e340238f6966c5f343d2ecd05712079fbc` |
| Modrinth App | [modrinth/code](https://github.com/modrinth/code)（monorepo） | apps/app 与 packages/app-lib 为 `GPL-3.0-only`；monorepo 其他包各自许可证；品牌资产另有禁止条款 | App `v0.25.1` | 2026-12-21 | `40db6f53103793ff08b8b725e09094a7091bba91`（annotated tag 解引用后的 commit） | 同左 |
| ATLauncher | [ATLauncher/ATLauncher](https://github.com/ATLauncher/ATLauncher) | GPL-3.0 | `v3.4.43.1` | 2026-12-15 | `fea28a18d7d920b51848aef1fd59bd1404a17f8f` | `085a0253b9f9a4bfcf0b7c543803d17a3cad1cc2` |
| GDLauncher Carbon（补充） | [gorilla-devs/GDLauncher-Carbon](https://github.com/gorilla-devs/GDLauncher-Carbon) | **BUSL-1.1**（Additional Use Grant: None；Change Date: Four years from release date；Change License: GPLv3）；`package.json` 标 `ARR`，**当前不是 OSI 开源许可证** | 无 tag / 无 GitHub Release（API 返回 0 条） | — | `develop` HEAD `68a3c6c5d7661e63a775dc06910c091ac05c2c17` | 同左 |

候选说明：
- **BakaXL**：当前官方 [BakaXL-Launcher/BakaXL](https://github.com/BakaXL-Launcher/BakaXL) 为“项目门户”，不是可读启动器核心；旧的 `BakaXL-Deprecated-Core`（C#，MIT）已于 2022-08 归档，因此不纳入本次逐项拆解。
- **GDLauncher 旧版**：`gorilla-devs/GDLauncher`（Electron/JavaScript，GPL-3.0）已 archived；Carbon 为其重写版但采用 BUSL，故仅作“Rust 后端 + Electron 壳”的架构对照，不作为可直接借用代码的许可证来源。
- 本地只读副本：`D:\Projects\_research\mc-launcher-study\repos\{hmcl,prism,modrinth-code,atlauncher,gdlauncher-carbon}`。

---

# 1. HMCL（v3.17.3）

## 1.1 一句话定位与总览
Java 17+ / JavaFX 桌面启动器；最大特点是**“无头核心 HMCLCore + JavaFX 应用层 HMCL 双模块”**，以及 3.17 系列把实例仓储改造成了**独占 Draft + 不可变 Snapshot 的事务式模型**。多加载器（Forge/NeoForge/Fabric/Quilt/LiteLoader/LegacyFabric/Cleanroom/OptiFine）安装、Mod 管理、整合包与国内镜像（BMCLAPI 优先）都是内建一等能力。

### 组件图
```mermaid
flowchart TB
  subgraph APP["HMCL 模块（UI / 应用服务）"]
    UI["ui/ JavaFX 视图"]
    ST["setting/ 设置存储 (launcher/game/user settings)"]
    REPO["game/HMCLGameRepository + Snapshot"]
    GL["game/HMCLGameLauncher (覆盖点)"]
    MP["game/ModpackHelper + 各 ModpackProvider"]
    OA["game/OAuthServer (NanoHTTPD 回环)"]
    UP["upgrade/ UpdateChecker + IntegrityChecker"]
    DLG["download/HMCLDownloadProvider (镜像/地区)"]
  end
  subgraph CORE["HMCLCore 模块（领域 / 基础设施，无 JavaFX 依赖）"]
    GR["game/: GameInstanceManifest / RepositoryDraft / Layout / LaunchOptions"]
    DM["download/: DefaultDependencyManager + 各 loader InstallTask"]
    AU["auth/: MicrosoftService / OAuth / OfflineAccount / authlibinjector"]
    TP["task/: Task 组合 + FetchTask + FileDownloadTask"]
    LP["launch/: DefaultLauncher / ManagedProcess / StreamPump"]
    MPK["modpack/: ModpackInstallTask + Curse/Modrinth/MultiMC/MCBBS/Server"]
    ADD["addon/: ModManager + 元数据解析 + 远端仓库"]
  end
  UI --> ST & REPO & MP & UP
  REPO --> GR
  GL --> LP
  MP --> MPK
  DM --> TP
  DM --> GR & AU
  OA --> AU
  DLG --> TP
  ADD --> DM
  LP --> GR
```

### 源码地图（关键文件）
| 关注点 | 文件 |
|---|---|
| Gradle 多模块 | `settings.gradle.kts`：`HMCL`、`HMCLCore`、`HMCLBoot` + `minecraft/libraries/HMCLTransformerDiscoveryService`、`HMCLMultiMCBootstrap` |
| 应用入口 | `HMCL/src/main/java/org/jackhuang/hmcl/EntryPoint.java`、`Launcher.java` |
| 核心入口/布局 | `HMCLCore/.../game/DefaultGameRepository.java`、`DefaultGameRepositoryDraft.java`、`DefaultGameRepositoryLayout.java` |
| 启动 | `HMCLCore/.../launch/DefaultLauncher.java`、`HMCL/.../game/HMCLGameLauncher.java` |
| 下载 | `HMCLCore/.../task/FetchTask.java`、`FileDownloadTask.java`、`download/DefaultDependencyManager.java`、`HMCL/.../download/HMCLDownloadProvider.java` |
| 认证 | `HMCLCore/.../auth/OAuth.java`、`auth/microsoft/MicrosoftService.java`、`HMCL/.../game/OAuthServer.java`、`auth/offline/YggdrasilServer.java` |

## 1.2 技术栈与模块边界
- 语言/构建：Java（`Metadata.MINIMUM_REQUIRED_JAVA_VERSION = 17`，推荐 21，见 `HMCL/.../Metadata.java#L34-L36`），Gradle Kotlin DSL。
- UI：JavaFX（`HMCL/build.gradle.kts` 中对 `javafx.*` 的模块化配置）；`HMCL` 模块负责所有 JavaFX 控件、主题、JavaFX 属性绑定；`HMCLCore` 只包含领域/服务代码（`GameRepository` 等仍使用 JavaFX 的 `ReadOnlyObjectProperty` 作为可观察接口，见 `DefaultGameRepository.java#L138`，属于“核心依赖 JavaFX base 属性类”的边界折中）。
- 分层对应：
  - 表现层：`HMCL/src/main/java/org/jackhuang/hmcl/ui/**`、`theme/**`。
  - 应用服务：`HMCL/.../game/HMCLGameRepository`、`HMCLGameBuilder`、`HMCLDependencyManager`、`HMCLGameLauncher`、`ModpackHelper`、`setting/SettingsManager`、`upgrade/*`。
  - 领域模型：`HMCLCore/.../game/*`（`GameInstanceManifest` 是 record，字段含 `id, minecraftArguments, arguments, mainClass, inheritsFrom, jar, assetIndex, libraries, compatibilityRules, downloads, logging, patches, rawJson`，见 `GameInstanceManifest.java`）。
  - 下载/网络：`HMCLCore/.../download/*` + `task/FetchTask`；HTTP 依赖见 `FetchTask` 内部（JDK HttpClient / `WebURL` 抽象）。
  - 文件系统/平台：`HMCLCore/.../util/platform/*`（`OperatingSystem`、`Architecture`、`Bits`、`SystemInfo`、`hardware/GraphicsCard`）、`util/io/Unzipper`、`HMCL/.../setting/GameDirectoryManager`。
  - 数据模型/配置：`HMCL/.../setting/*`（`LauncherSettings`、`GameSettings`、`UserSettings`、`DownloadProviders`）。
  - 扩展性辅助 jar：`minecraft/libraries/HMCLTransformerDiscoveryService`（ModLauncher 下发现 OptiFine）、`HMCLMultiMCBootstrap`。

## 1.3 启动全链路
### 时序图
```mermaid
sequenceDiagram
  participant UI as HMCL UI
  participant Auth as auth (OAuth + MicrosoftService)
  participant DM as DefaultDependencyManager
  participant Repo as HMCLGameRepository(Draft/Snapshot)
  participant L as DefaultLauncher
  participant Proc as Java 子进程
  UI->>Auth: 登录/刷新 (授权码+PKCE 或 设备码)
  Auth->>Auth: Live → Xbox(user.auth) → XSTS → login_with_xbox → entitlements → profile
  Auth-->>UI: AuthInfo(access_token, uuid, username)
  UI->>Repo: 打开实例 + 解析继承/patches → GameInstanceManifest
  UI->>DM: checkGameCompletionAsync(instance, manifest, integrityCheck)
  DM->>DM: GameDownloadTask / GameLibrariesTask / GameAssetDownloadTask / 补丁安装
  DM-->>UI: 完成（文件落盘 + 校验）
  UI->>L: HMCLGameLauncher(instance, manifest, authInfo, options,...).launch()
  L->>L: generateCommandLine(): JVM 参数 + classpath + 变量替换 + 游戏参数
  L->>L: decompressNatives() + extractLog4jConfigurationFile()
  L->>Proc: ProcessBuilder(command).directory(runDirectory).start()
  Proc-->>L: stdout/stderr → StreamPump → ProcessListener / onExit → postExitCommand
```

1. **账号认证**
   - `OAuth.MICROSOFT` 同时支持授权码与设备码（`OAuth.java#L25-L28` 四个端点；`authenticate(GrantFlow.AUTHORIZATION_CODE|DEVICE)`，`#L42-L50`）。授权码模式在 `OAuthServer`（NanoHTTPD 绑定 `localhost:<port>`）生成 32 字节 `state` 与 64 字节 `codeVerifier`（PKCE），回调路径 `/auth-response`（`HMCL/.../game/OAuthServer.java`）。
   - 设备码：`OAuth.authenticateDevice()` POST `devicecode`，通过 `callback.grantDeviceCode(userCode, verificationURI)` 展示，再按 `interval` 轮询 token 端点（`OAuth.java#L101-L135`）。
   - 拿到 Live access token 后：`MicrosoftService.authenticateViaLiveAccessToken()` 依次请求 `https://user.auth.xboxlive.com/user/authenticate`（RPS）、`https://xsts.auth.xboxlive.com/xsts/authorize`（RelyingParty `rp://api.minecraftservices.com/`）、`https://api.minecraftservices.com/authentication/login_with_xbox`、`entitlements/mcstore`、`minecraft/profile`（`MicrosoftService.java#L103-L165`）；`refresh()` 走 refresh_token（`#L73-L76`）。Scope 为 `XboxLive.signin offline_access`（`#L42`）。
   - 离线账号：`OfflineAccount` 仅存 name/UUID/Skin，并生成对应 `AuthInfo`（`auth/offline/OfflineAccount.java`）；HMCL 内置 `YggdrasilServer`（本地 HTTP 路由 `/status`、`/api/profiles/minecraft`、`/sessionserver/.../join|hasJoined|profile`、`/textures/<hash>`，`auth/offline/YggdrasilServer.java`）用于离线皮肤/认证模拟；第三方 Yggdrasil/authlib-injector 账号在 `auth/authlibinjector/*` 与 `auth/yggdrasil/*`。
2. **版本清单获取与依赖解析**
   - 实例存储 JSON 可带 `inheritsFrom`、`patches`；`GameInstanceManifest.reconstructByPatches()` 在安装/解析时合并补丁（`DefaultDependencyManager.installUnpublishedComponentAsync()` 调 `updated.withBaseGamePatch(...).addPatch(patch).reconstructByPatches()`，`DefaultDependencyManager.java#L316-L340`）。`GameComponentType` 列出组件：`game, legacyfabric, legacyfabric-api, fabric, fabric-api, forge, cleanroom, neoforge, liteloader, optifine, quilt, quilt-api`。
   - 补全入口：`DefaultDependencyManager.checkGameCompletionAsync()` 并行组合 `Task.allOf(GameDownloadTask→copy jar, checkPatchCompletionAsync, GameAssetDownloadTask, GameLibrariesTask)`（`DefaultDependencyManager.java#L217-L237`）；`checkPatchCompletionAsync` 对 OptiFine 等缺失库触发重装（`#L244-L303`）。
   - 各加载器有独立 `InstallTask`：`download/forge/ForgeInstallTask`（含 `ForgeNewInstallTask`、`ForgeOldInstallTask`、`ForgeInstallProfile`）、`neoforge/NeoForgeInstallTask`、`fabric/FabricInstallTask`、`quilt/QuiltInstallTask`、`liteloader/LiteLoaderInstallTask`、`optifine/OptiFineInstallTask`、`cleanroom/CleanroomInstallTask`，由 `ComponentRemoteVersion.getInstallTask(...)` 分发（`DefaultDependencyManager.java#L320-L335`）；本地 installer jar 则按 Cleanroom→NeoForge→Forge→OptiFine 顺序探测（`#L437-L459`）。
3. **下载/校验/解压/安装**
   - 游戏文件、库、资源分别由 `GameDownloadTask`、`GameLibrariesTask`、`GameAssetDownloadTask` 负责；库下载前用 `shouldDownloadLibrary` 判缺/校验，资源走 `DownloadCandidates`（`DownloadProvider.getAssetObjectCandidates`）。
   - `FileDownloadTask` 先查 SHA 缓存（`repository.checkExistentFile(candidate, algorithm, checksum)`），写临时文件并边写边算摘要，完成后校验、原子 `Files.move(temp, file, REPLACE_EXISTING)`，再 `repository.cacheFile(file, algorithm, checksum)` 入内容缓存（`FileDownloadTask.java#L126-L143`、`#L156-L248`）。
   - 原生库解压：`DefaultLauncher.decompressNatives()` 清空目标目录，按 `Library.isNative()` 逐库 `Unzipper(...).setFilter(...)`；同大小已存在文件跳过，忽略 `.sha1/.git`，可按设置排除 GLFW/SDL/OpenAL（`DefaultLauncher.java#L474-L510`）。
4. **启动参数 / JVM 参数 / 原生库替换**
   - `generateCommandLine()`（`DefaultLauncher.java#L47-L435`）顺序：OS 优先级（Linux/macOS `nice`）→ wrapper → java → 用户 `overrideJavaArguments` → `-Xmx/-Xms/-XX:MetaspaceSize|PermSize` → 用户 JVM 参数 → `-Dfile.encoding`（默认 `OperatingSystem.NATIVE_CHARSET`）→ `-Dsun.stdout.encoding`（Java<19 用 sun.*）→ Log4j2 加固（`java.rmi.server.useCodebaseOnly=true` 等）→ 自动优化参数（G1GC 一组 `G1MixedGCCountTarget=5` 等，见 `#L191-L242`）→ macOS dock 名称/图标、代理 JVM 参数（HTTP/SOCKS，`#L151-L186`）→ classpath 变量 → 合入 manifest 的 `arguments.jvm`（做 `-Djava.library.path=${natives_directory}/...` 子目录安全处理，`#L311-L335`）与 `arguments.jvm` 中 `BootstrapLauncher` 旧忽略表重写（`rewriteUnsafeBootstrapLauncherIgnoreList`，`#L569+`）→ `-javaagent`（`#L342-L344`）→ `mainClass` → 旧版 `minecraftArguments` 与新版 `arguments.game`（带 `features` 规则，`#L350-L360`）→ auth 附加参数 → QuickPlay（`MultiPlayer/SinglePlayer/Realm`，含 `supportQuickPlay` 版本判断，`#L362-L406`）→ `--fullscreen`、SOCKS 的 `--proxyHost/--proxyPort`、`--graphicsBackend` → 实例自定义 `gameArguments` → 去掉当前 Java 禁止的 `-Xincgc`（`#L450-L456`）。
   - classpath 由 `getClasspath()` 组装：过滤当前环境不适用的库与 native 库；OptiFine 与 Forge/LiteLoader 共存时优先 installer jar 并去掉 `optifine:launchwrapper-of`（`DefaultLauncher.java#L842-L881`），最后追加客户端 jar（`#L278-L287`）。
   - `${launch_name}` 等模板变量来自 `getConfigurations()`（`#L640`），`HMCLGameLauncher` 补充 `launcher_name/launcher_version`。
   - 子类钩子：`HMCLGameLauncher` 在启动前尝试写 `options.txt` 的 `lang:`（按游戏版本修正 `zh_CN`/`zh_cn` 等历史差异，`HMCLGameLauncher.java` `generateOptionsTxt()`），并在 `appendJvmArgs` 中按需抽取 `lwjgl-unsafe-agent` 以修补旧版 LWJGL 内存访问（`HMCLGameLauncher.java` `appendJvmArgs`）。
   - 环境变量：`INST_NAME/INST_ID/INST_DIR/INST_MC_DIR/INST_JAVA`、渲染器相关 `GALLIUM_DRIVER/VK_ICD_FILENAMES/VK_DRIVER_FILES/__NV_PRIME_RENDER_OFFLOAD...`，以及模组加载器环境标志（如 `INST_OPTIFINE`），见 `DefaultLauncher.getEnvVars()`（`#L735-L840`）。
5. **子进程启动与日志**
   - `launch()`：可选 `preLaunchCommand`（带变量替换）→ `ProcessBuilder(rawCommandLine).directory(runDirectory)` & `APPDATA` 指向 gameDir 父目录 → 继承环境变量 → `start()` → 包装 `ManagedProcess`（`DefaultLauncher.java#L682-L733`）。
   - 日志：`startMonitors()` 为 stdout/stderr 各启 `StreamPump` 线程（按检测到的编码解码），回调 `processListener.onLog(line, isError)` 并 `managedProcess.addLine`；`ExitWaiter` 等两泵结束回调 `onExit`，随后执行 `postExitCommand`（`#L1044-L1068`）。Log4j2 配置从类路径抽到实例目录 `log4j2.xml`（`#L527+`）。

## 1.4 版本/实例模型
- 布局（`DefaultGameRepositoryLayout.java`）：`<base>/versions/<id>/<id>.json`、`<id>.jar`、`modpack.cfg`；共享 `<base>/libraries/`、`<base>/assets/indexes|objects`；`HMCLGameRepositoryLayout` 在实例根下加 `.hmcl/config/instance-game-settings.json` 与 `.hmcl/state/`（常量 `INSTANCE_METADATA_DIRECTORY=".hmcl"`，见 `HMCLGameRepositoryLayout.java`）。
- 隔离方式：`DefaultIsolationType` 为 `ALWAYS / MODDED（默认）/ NEVER`（`HMCL/.../setting/DefaultIsolationType.java`）；`HMCLGameRepository.computeRunDirectory()`：整合包始终以实例根为运行目录；普通实例若实例设置覆盖了 `runningDirectory` 用自定义目录；为空则“隔离时用 `versions/<id>`，否则用仓库根（共享 `.minecraft`）”（`HMCLGameRepository.java` `computeRunDirectory`）。
- 配置存储：`SettingsManager` 定义 `config/launcher-settings.json`、`config/game-settings.json`、`config/user-settings.json` 及旧版 `settings.json` 迁移（`setting/SettingsManager.java#L79-L115`）；旧版 `hmcl.json/.hmcl.json` 由 `LegacyConfigMigrator` 迁移（`setting/LegacyConfigMigrator.java#L38-L73`）。
- 多实例并发与状态：`DefaultGameRepository` 用 `AtomicReference<DefaultGameRepositoryDraft> activeDraft` 实现**同一时刻只允许一个 Draft**（`openDraft()` CAS，`DefaultGameRepository.java#L513-L523`）；Draft 把 manifest 变更暂存在内存，`commit()` 才写最终 manifest/主 jar、应用删除与重命名，并发布**新的不可变 snapshot**；`putPrimaryJar` 用于新实例主 jar 原子落地；共享库/资源缓存的写入在回滚边界之外（`DefaultGameRepositoryDraft.java` 类注释与字段 `manifests/modifiedIds/primaryJarSources/createdIds/removedIds/renames`）。`updateInstanceAsync()` 将“更新 manifest + 必要时替换自身 client jar”放进同一 Draft，一处失败 abort 保留旧文件（`DefaultDependencyManager.java#L170-L205`）。运行中实例用 `atomic .abnormal` 标记 + `ManagedProcess` 监控（`HMCLGameInstance.java` 中 `.abnormal` 创建/删除）；窗口/选中态用 JavaFX 属性并在 FX 线程发布 snapshot（`DefaultGameRepository.publishSnapshot/runOnFxThreadAndWait`，`#L153-L198`）。

## 1.5 下载子系统
- 抽象：`DownloadProvider`（版本列表/资源/库候选 URL）、`DownloadCandidates`/`DownloadCandidate`（每个候选可带独立 retry、连接/读取超时）、`DownloadSource`（`DEFAULT/OFFICIAL/MIRROR`）。
- 镜像/地区：`HMCLDownloadProvider.getCandidates()`：当 `RegionUtils.MACHINE_REGION == "CN"`，`DEFAULT/OFFICIAL` 都给出 `[官方, BMCLAPI]`，`MIRROR` 给出 `[BMCLAPI, 官方]`；非 CN 时 `DEFAULT/OFFICIAL` 仅官方，`MIRROR` 才带 BMCLAPI（`HMCL/.../download/HMCLDownloadProvider.java`）；BMCLAPI 根 `https://bmclapi2.bangbang93.com` 可由系统属性 `hmcl.bmclapi.override` 覆盖（`setting/DownloadProviders.java#L21-L45`）。另有 `MirrorRule` 列表用于把 Modrinth/CurseForge 等 URL 映射到镜像（`HMCLDownloadProvider.getCandidates(source, rules, urls)`）。
- 并发：`FetchTask.DEFAULT_CONCURRENCY = min(availableProcessors * 4, 64)`（`FetchTask.java#L664`）；Java 21+ 用虚拟线程执行 I/O（`Schedulers.io()`），共享 `Semaphore` 限流（`FetchTask` `#L85-L117`）；`autoDownloadThreads` 为 true 时用默认值，否则用用户线程数（`DownloadProviders.java#L50-L54`）。
- 重试：`FetchTask.DEFAULT_RETRY = 5`，按候选顺序尝试；每个候选 `retry+1` 次尝试；全部失败汇总 `DownloadException`（含 suppressed）（`FetchTask.java#L36, #L88-L121`）。
- 断点续传：`FetchTask.HttpResumeContext` 解析 `Accept-Ranges: bytes`、强 ETag / Last-Modified；续传请求带 `Range: bytes=<n>-` 与 `If-Range`；服务器回 416 时重置上下文（`FetchTask.java#L129-L207, #L294-L390`）。无 Range 支持且带完整性校验时走 ETag/Last-Modified 缓存校验。
- 缓存与校验：`FileDownloadTask` 支持 SHA 族摘要（边下边算）+ 自定义 `IntegrityCheckHandler`；带完整性校验且 `caching` 为真时先查 `CacheRepository.checkExistentFile`，命中直接复制；成功后按 `<algorithm>/<hash>` 入缓存并写 ETag 元数据（`FileDownloadTask.java#L126-L143, #L156-L248`）。`DefaultCacheRepository` 维护 `cache/index.json` 记录库→哈希，`getLibrary()` 同时兼容旧共享 `libraries/` 目录并回填缓存（`DefaultCacheRepository.java#L98-L183`）；`tryCacheLibrary` 只缓存 SHA1/checksum 验证通过的文件（`#L73-L96`）。

## 1.6 Mod 加载器、Mod 与整合包接入
- 加载器：见 1.3 的各 `InstallTask`；组件安装统一走 `DefaultDependencyManager.installComponentRemoteAsync()` 或 `installComponentLocalAsync()`，结果以 `GameInstancePatch` 追加到 manifest 并重建有效 manifest（`DefaultDependencyManager.java#L376-L463`）。
- 本地 Mod 管理：`addon/mod/ModManager`（继承 `LocalAddonManager<LocalModFile>`，扩展名 `jar/zip/litemod`，`#L27-L28`；`analyze/refresh/addMod/rollback/disableMod/enableMod` 等，`#L190-L388`）；`LocalModFile` 通过 `FabricModMetadata`、`ForgeNewModMetadata`、`ForgeOldModMetadata`、`QuiltModMetadata`、`LiteModMetadata`、`PackMcMeta` 解析依赖与加载器类型（`addon/meta/*`）。
- 远端 Mod 仓库：`addon/repository/ModrinthRemoteAddonRepository`、`CurseForgeRemoteAddonRepository`；`HMCL/.../game/LocalizedRemoteAddonRepository` 做本地化。
- 整合包：`ModpackHelper` 引用 `CurseModpackProvider`、`McbbsModpackProvider`、`ModrinthModpackProvider`、`MultiMCModpackProvider`、`ServerModpackProvider`、`HMCLModpackProvider`（`HMCL/.../game/ModpackHelper.java#L7-L18`）。`HMCLModpackProvider` 读 `modpack.json` + `minecraft/pack.json`（`HMCLModpackProvider.java`）。`ModpackInstallTask.execute()` 实现**保用户改动的更新**：对旧 `modpack.cfg` 记录的文件——新包新增则覆盖安装；旧包存在但用户已删则保留缺失；两者都有则比较目标文件 SHA1 与旧记录哈希，只有未被用户改动才覆盖；旧包有而新包删掉的文件删除（`HMCLCore/.../modpack/ModpackInstallTask.java` `execute()`）。`ModpackUpdateTask` 与 `ModpackInstallTask` 由 provider 的 `createUpdateTask` 组合。

## 1.7 更新分发与跨平台
- 自更新：`UpdateChecker` 先做自身 jar 完整性校验（未通过抛 `SelfVerificationException`），再向 `Metadata.HMCL_UPDATE_URL`（可被 `-Dhmcl.update_source.override` 覆盖，`Metadata.java#L40`）带 `version/channel/preview` 查询；`UpdateChannel` 分 `STABLE/NIGHTLY/DEVELOPMENT`，`isOutdated` 支持 `force`、频道切换与语义版本比较（`HMCL/.../upgrade/UpdateChecker.java`、`UpdateChannel.java`）。
- 完整性：`IntegrityChecker` 读取 jar 内 `META-INF/hmcl_signature` 与内置公钥 `assets/hmcl_signature_publickey.der`，对 jar 内容做 SHA-512 + `SHA512withRSA` 验签（`upgrade/IntegrityChecker.java#L36-L90`）；可用 `-Dhmcl.self_integrity_check.disable=true` 关闭。
- 分发产物：CI 上传 `HMCL-*.jar`、`.exe`、`.sh`（`.github/workflows/gradle.yml`），`ExecutableHeaderHelper`/`HMCLDownloadTask` 处理自替换。
- 跨平台：`util/platform` 抽象 `OperatingSystem`（Windows/macOS/Linux/BSD 等）、`Architecture`、`Bits`、硬件/显卡探测；启动时按 OS 注入 `nice`、dock 图标、代理、Mesa/Vulkan 环境；`HMCLDownloadTask`/`UpdateHandler` 区分可执行形式。

## 1.8 错误处理、日志/可观测性、测试与 CI
- 错误类型：`ProcessCreationException`、`ChecksumMismatchException`、`VersionMismatchException`、`DownloadException`、`NotDecompressingNativesException`、`CommandTooLongException`、`ExecutionPolicyLimitException` 等；`Task` 组合模型把失败沿链传播并保留 `TaskEvent`/`TaskListener` 进度事件；`DefaultGameRepositoryDraft` 对失败做 rollback 并记录 suppressed 清理异常（`DefaultDependencyManager.abortDraftAfterFailure`，`#L144-L152`）。
- 日志：`util/logging`（`Logger`、`LogEvent`、`CallerFinder`）统一日志接口；游戏进程日志由 `ProcessListener`/`StreamPump` 接入 UI 日志窗口；`LogExporter` 导出诊断日志；`Log4j2` 配置抽取与加固参数见 1.3。
- 测试：按 `*.java` 目录计数，`HMCL/src/test` 约 39 个（含 `ui/skin/test` 1 个）、`HMCLCore/src/test` 50 个、`HMCLBoot/src/test` 1 个、`buildSrc/src/test` 4 个，合计约 94 个测试源文件；含 `DefaultGameRepositoryDraftTest`（事务/回滚）、`MigrationReceiptTest`、下载与解析单测。
- CI：`.github/workflows/gradle.yml`（ubuntu-latest，Liberica JDK 17 fx，`xvfb-run --auto-servernum ./gradlew build --no-daemon --parallel`，注入 `MICROSOFT_AUTH_ID`、`CURSEFORGE_API_KEY`，上传 jar/exe/sh）；另有 `release.yml`、`check-codes.yml`、`check-codes-comment.yml`、`mirror.yml`、`pr-size-label.yml`。

## 1.9 架构模式、取舍、可复用设计
- 模式：**无头 Core + 富客户端 App**；**Task 组合（AsyncTaskExecutor/Task.thenCompose…）** 统一下载/安装的并发、取消与进度；**独占 Draft → 不可变 Snapshot** 管实例元数据；**内容寻址缓存 + 候选 URL 链**；**组件补丁（patches）叠加模型**。
- 取舍：核心仍依赖 JavaFX 属性类作为可观察值（UI 与核心耦合了一小块）；JavaFX 启动器资源占用高于原生 Qt；`GPL-3.0-or-later WITH AdditionRef-HMCL` 需业务/法务确认附加条款。
- 可复用：候选 URL 的“按地区重排 + 每候选独立重试/超时”；“Draft 独占 + commit 发布新 snapshot”的多实例状态方案；整合包更新“三方对比（旧包/新包/用户文件 SHA1）”策略；客户端/库/资源/补丁四类补全任务并行编排。

---

# 2. Prism Launcher（12.0.0）

## 2.1 一句话定位与总览
C++23 + Qt6 Widgets 的 MultiMC 分支；以**“组件（Component）元数据 + 启动步骤流水线（LaunchStep）+ 独立 NewLaunch Java 引导器”**为核心。所有加载器/游戏版本元数据来自自建 `meta.prismlauncher.org/v1/` 元索引，启动时由外部 Java 引导器接管主类调用（便于 legacy 兼容与参数注入）。

### 组件图
```mermaid
flowchart TB
  subgraph UI["UI 层 (Qt6 Widgets)"]
    UIP["ui/ 页面与对话框 (InstallLoaderDialog, ProgressDialog...)"]
    LM["launch/LogModel + 日志视图"]
  end
  subgraph APP["应用/编排层"]
    APPX["Application (组合根: 设置/网络/Meta::Index/InstanceList/LocalPeer)"]
    LC["LaunchController (账号/模式决策 → LaunchTask)"]
    MF["MinecraftLoadAndCheck"]
    CUT["ComponentUpdateTask (依赖解析/下载)"]
  end
  subgraph DOM["领域模型"]
    MI["MinecraftInstance (布局/classpath/参数/环境)"]
    PP["PackProfile + Component + VersionFile (mmc-pack.json / patches)"]
    PF["LaunchProfile (规则求值后的有效配置)"]
    MODELS["minecraft/mod 资源模型 (ModFolderModel 等)"]
  end
  subgraph INFRA["基础设施"]
    NET["net/: Request / NetJob / HttpMetaCache / Sink"]
    TASKS["tasks/: Task / ConcurrentTask / SequentialTask"]
    META["meta/: Index / VersionList / Version"]
    MP["modplatform/: Modrinth / Flame / FTB / ATL / Technic / packwiz"]
    JAVA["java/: JavaInstallList / JavaChecker / 下载"]
    UPD["updater/: 外部 PrismUpdater + macOS Sparkle"]
    PLAT["FileSystem / DesktopServices / LocalPeer / 日志解析"]
  end
  UIP --> LC & APPX
  LM --> LC
  LC --> MF --> PP --> PF
  LC --> MI --> PF
  MF --> CUT --> META
  CUT --> NET
  MI --> NET & TASKS & JAVA
  MODELS --> MP --> NET
  APPX --> UPD & PLAT & META & NET
```

### 源码地图
- 组合根：`launcher/Application.cpp`（`m_settings.reset(new INISettingsObject({ BuildConfig.LAUNCHER_CONFIGFILE, "polymc.cfg", "multimc.cfg" }, this))`，`#L651`；并发/重试设置 `#L664-L665`；单实例 `LocalPeer`，`#L461`）。
- 实例与启动：`launcher/minecraft/MinecraftInstance.cpp`、`launcher/launch/LaunchTask.cpp`、`launcher/minecraft/launch/*.cpp`。
- 组件/版本：`launcher/minecraft/PackProfile.cpp`、`Component.cpp`、`VersionFile.cpp`、`ComponentUpdateTask.cpp`、`launcher/meta/*`。
- 网络/任务：`launcher/net/*`、`launcher/tasks/*`。
- Java 引导器：`libraries/launcher/org/prismlauncher/EntryPoint.java`、`launcher/impl/StandardLauncher.java`。

## 2.2 技术栈与分层
- 构建：CMake ≥ 3.25，C++23，Qt 6.8+（CI 使用 Qt 6.11.2），vcpkg；CMake 方案与多平台 artifact 见 `.github/workflows/build.yml`；代码检查 `.clang-tidy`、`clang-tidy.yml`、`codeql.yml`。
- UI：Qt Widgets（`find_package(Qt6 ... Widgets Network Concurrent NetworkAuth ...)`，`CMakeLists.txt`）。
- 分层：`Application` 组合根持有全局 `QNetworkAccessManager`、`Meta::Index`、`InstanceList`、`AccountList`、`settings`；`LaunchController` 负责一次启动的决策与任务编排；`LaunchTask/LaunchStep` 是启动步骤的模板方法链；`MinecraftInstance` 是每实例领域门面；`VersionFile`/`LaunchProfile` 是数据模型与规则求值；`net/tasks/meta/java/modplatform` 是可复用基础设施；`ui` 只做展示与用户交互。

## 2.3 启动全链路
### 时序图
```mermaid
sequenceDiagram
  participant UI as UI/LaunchController
  participant Auth as AuthFlow steps
  participant Inst as MinecraftInstance
  participant LT as LaunchTask(steps)
  participant Meta as Meta::Index / MinecraftLoadAndCheck + LibrariesTask/AssetUpdateTask
  participant NL as java -cp NewLaunch.jar org.prismlauncher.EntryPoint
  participant Game as Minecraft mainClass
  UI->>Auth: decideAccount()/login()/refresh
  Auth-->>UI: AuthSession(access_token,uuid,name)
  UI->>Inst: createLaunchTask(session, target)
  Inst->>LT: appendStep 顺序步骤
  LT->>Meta: MinecraftLoadAndCheck (resolve components) → Libraries/Assets 更新
  LT->>LT: CreateGameFolders → Java 校验 → preLaunch → ClaimAccount → 更新 → ModJar/ScanMods → 内存检查 → ExtractNatives → ReconstructAssets
  LT->>NL: LauncherPartLaunch 启动 java，经 stdin 写 launch script
  NL->>NL: EntryPoint 解析 key/value → StandardLauncher 组装参数并反射调用 main
  NL->>Game: MethodHandle(mainClass).invokeExact(gameArgs)
  Game-->>LT: 进程输出 → LoggedProcess → LogModel；退出后 postExit/QuitAfterGameStop
```

1. **账号认证**：`MinecraftInstance::createLaunchTask` 之前由 `LaunchController::executeTask / decideAccount / login` 决定账号与启动模式（`LaunchController.cpp`）。`AuthFlow(AuthFlow.cpp)` 在 MSA 下按动作：`MSADeviceCodeStep`（设备码，`MSADeviceCodeStep.cpp#L58-L80` POST `https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode`，scope `XboxLive.SignIn XboxLive.offline_access`）或 `MSAStep`（浏览器授权码/刷新），随后依次 `XboxUserStep` → `XboxAuthorizationStep`（RelyingParty `rp://api.minecraftservices.com/`，得到 `mojangservicesToken`）→ `LauncherLoginStep` → `EntitlementsStep` → `MinecraftProfileStep` → `GetSkinStep`（`AuthFlow.cpp` 构造函数的 `m_steps.append(...)` 序列）。离线模式通过 `LaunchController::askOfflineName()` 获得用户名（`LaunchController.cpp`）；`LaunchMode` 区分 Online/Offline，离线时 `MinecraftLoadAndCheck(..., Net::Mode::Offline)` 且跳过 `ClaimAccount` 与更新任务，改走 `EnsureOfflineLibraries`（`MinecraftInstance.cpp#L1200-L1228`）。
2. **版本清单获取 → 依赖解析**：实例 `mmc-pack.json` 存 `{formatVersion:1, components:[{uid,version},...]}`（`PackProfile.cpp#L104-L169`；`componentsFilePath()` 位于 `instanceRoot()/mmc-pack.json`，`#L272-L274`）；自定义组件补丁在 `instanceRoot()/patches/<uid>.json`（`#L279`）。`MinecraftLoadAndCheck` 调 `components->reload(...)` 取 `ComponentUpdateTask`（`MinecraftLoadAndCheck.cpp`）；`ComponentUpdateTask` 负责加载组件并解析依赖（文件头注释 `#L24`，加载状态 `LoadResult::LoadedLocal/RequiresRemote`）。元数据基址 `https://meta.prismlauncher.org/v1/`（`CMakeLists.txt#L204-L205` → `BuildConfig.META_URL`），可在设置中用 `MetaURLOverride` 覆盖（`meta/BaseEntity.cpp#L61-L67`），在线/离线模式决定是否访问远端（`Meta::Mode`）。
3. **下载/校验/解压/安装**：`createUpdateTask()` 返回 `FoldersTask → LibrariesTask → LegacyFMLLibrariesTask → AssetUpdateTask`（`MinecraftInstance.cpp` `createUpdateTask`）；`LibrariesTask` 为每个库生成 `Net::Download` 加入 `NetJob`，使用 `metacache`（`minecraft/update/LibrariesTask.cpp#L15-L67`）。`ExtractNatives` 抽取原生库；`ReconstructAssets` 把 `assets/objects` 还原到虚拟资源目录；`ModMinecraftJar` 应用 jar mods；`EnsureOfflineLibraries` 保证离线库完整。
4. **启动参数 / JVM / 原生库替换**：`MinecraftInstance::getClassPath()/getNativeJars()` 来自 `LaunchProfile::getLibraryFiles(runtimeContext(), jars, nativeJars, localLibDir, binDir)`（`MinecraftInstance.cpp`）；`processMinecraftArgs()` 把 `profile->getMinecraftArguments()` 拆分，追加 tweakClass、`--quickPlayMultiplayer/--server/--port`、`--quickPlaySingleplayer`，并以 `makeProfileVarMapping(profile)` 替换 token（含 `auth_session/auth_access_token/auth_player_name/auth_uuid/...`，`MinecraftInstance.cpp` `processMinecraftArgs`）。`LauncherPartLaunch::executeTask()` 生成 `m_launchScript = instance->createLaunchScript(...)`，classpath 前插 `NewLaunch.jar`（legacy 时再插 `NewLaunchLegacy.jar`），加 `-Djava.library.path=<instance natives>` 与 `-cp`，入口 `org.prismlauncher.EntryPoint`；wrapper 命令可替换 java 进程（`LauncherPartLaunch.cpp#L94-L150`）。`createLaunchScript()` 写出 `mainClass/appletClass/serverAddress/serverPort/worldName/param/windowTitle/windowParams/traits/launcher` 等行（`MinecraftInstance.cpp` `createLaunchScript`），通过管道写入子进程 stdin（`LauncherPartLaunch.cpp#L202`）。
5. **子进程/日志**：`LauncherPartLaunch` 的 `m_process`（`LoggedProcess`）可 detach，stdout/stderr 逐行进入 `LaunchTask::logLines` → `LogModel`；`LaunchTask::setCensorFilter / censorPrivateInfo` 在日志与展示前脱敏会话令牌（`LaunchTask.h/.cpp#L134-L148`）。`launch/LogModel + logs/LogParser` 解析 JSON/XML(log4j)/纯文本日志，`logs/AnonymizeLog` 可去标识后上传；`logs/LogParser.cpp` 支持 log4j XML 属性解析。

### NewLaunch 引导器要点（Prism 的独特设计）
- `EntryPoint.listen()` 从 stdin 逐行读 `key value`，遇 `launch` 执行、`abort` 中止、EOF 中止；随后 `SystemProperties.apply(params)`，按 `launcher` 值 `standard` 或 `legacy` 创建启动器（`libraries/launcher/org/prismlauncher/EntryPoint.java`）。
- `StandardLauncher.launch()` 解析 `--width/--height`（默认 854×480 或最大化）、按 traits 选择 `--quickPlayMultiplayer` 或旧 `--server/--port`，把参数用 `\u001F` 连接后写入系统属性 `org.prismlauncher.launch.gameargs`，用 `MethodHandle` 直接调用主类的 `main(String[])`（`StandardLauncher.java`）。`LegacyProxy.applyOnlineFixes` 提供旧版在线认证修补路径（`EntryPoint.java` 调用）。

## 2.4 版本/实例模型
- 每实例独立目录：`<instances>/<id>/instance.cfg`（INI 设置，`InstanceList.cpp#L708`、`InstanceCopyTask.cpp#L25`）、`mmc-pack.json`、`patches/`；游戏目录 `minecraft/`；实例私有 `libraries/`、`natives/<version>/`、`jarmods/`；`jarModsDir()`、`modsRoot()`=`minecraft/mods`、`coreModsDir()`=`minecraft/coremods`、`nilModsDir()`=`minecraft/nilmods`、`instanceConfigFolder()`=`minecraft/config`、`resourcesDir()` 等见 `MinecraftInstance.cpp` 各 getter；`binRoot()`=`minecraft/bin`、`getNativePath()`=`instanceRoot()/natives/`、`getLocalLibraryPath()`=`instanceRoot()/libraries/`。
- 配置存储：全局 INI（`BuildConfig.LAUNCHER_CONFIGFILE` 并兼容 `polymc.cfg/multimc.cfg`，`Application.cpp#L651`）；实例配置 `instance.cfg` 通过 `INISettingsObject`；`settings/INIFile` 有独立测试。
- 多实例与状态：`InstanceList` 是 `QAbstractListModel`，`loadInstance(id)` 生成 `MinecraftInstance`（`InstanceList.cpp#L701`）；每个 `MinecraftInstance` 持有 `m_launchProcess`（`MinecraftInstance.cpp#L1281`），启动由 `LaunchTask` 状态机 `NotStarted/Running/Waiting/Finished/Failed/Aborted` 管理（`launch/LaunchTask.h/.cpp#L74-L180`）；`EnsureAvailableMemory` 启动前检查可用内存（`minecraft/launch/EnsureAvailableMemory.cpp`）；`LocalPeer` 保证单实例应用（`Application.cpp#L461-L477`）。

## 2.5 下载子系统
- 默认并发：`NumberOfConcurrentDownloads = 6`、`NetworkRetryLimit = 2`（`Application.cpp#L664-L665`）；`NetJob` 继承 `ConcurrentTask`，未显式给 `maxConcurrent` 时读取上述设置（`net/NetJob.cpp` 构造函数），`ConcurrentTask` 以 `m_total_max_size` 限制同时运行子任务（`tasks/ConcurrentTask.h#L59`、`.cpp#L66,L116`）。
- 重试：`NetJob::executeNextSubTask()` 在队列与运行中均为空、`m_failed` 非空且 `m_try <= m_maxTries` 时把失败任务重新入队（404 除外，不重试）；`m_maxTries` 来自 `NetworkRetryLimit`（`NetJob.cpp#L52-L85`）。`Request` 对 HTTP 429 且启用 `Option::AutoRetry` 时按 `10 * 2^retryCount` 秒退避，优先读 `Retry-After`；若 `delay > 60` 或 `retryCount > 4` 则判失败（`Request.cpp#L224-L246, #L338-L353`）。
- 缓存与校验：`HttpMetaCache` 的 `MetaEntry` 记录 `md5sum/etag/本地与远端时间戳/max_age/eternal`（`net/HttpMetaCache.h`）；`Request::makeCached(url, entry, options)` 配合 `MetaCacheSink`、`FileSink`（`PSaveFile` 安全写）、`ChecksumValidator`（可校验 MD5/SHA 等，`net/ChecksumValidator.h`、`net/FileSink.cpp`、`net/MetaCacheSink.cpp`）。
- 代理：`Application.cpp#L742-L746` 注册 `ProxyType/ProxyAddr/ProxyPort/ProxyUser/ProxyPass`，`#L947-L952` 与 `updateProxySettings`（`#L1793+`）配置 `QNetworkProxy`（含 SOCKS5）。
- 断点续传/镜像：在 `net/Request.cpp` 未读到 `Range` 头续传逻辑（可判定该模块层面**未实现 HTTP 分段续传**；缓存与整文件重试代替）；镜像/元数据源可通过 `MetaURLOverride` 切换，资源下载 URL 由 meta 组件提供。

## 2.6 Mod 加载器、Mod 与整合包
- 加载器即元数据组件：`InstallLoaderDialog::getPages()` 注册 `net.neoforged`、`net.minecraftforge`、`net.fabricmc.fabric-loader`（≥1.14）、`org.quiltmc.quilt-loader`（≥1.14）、`com.mumfrey.liteloader`（`ui/dialogs/InstallLoaderDialog.cpp#L136-L148`）；安装/切换版本只是 `PackProfile::setComponentVersion(uid, version)`（`VanillaInstanceCreationTask.cpp#L23-L33`），后续由 `ComponentUpdateTask` 从 meta 拉取组件并解析依赖。源码中**未检出 Forge installer processors 的实现**（launcher/minecraft 下检索 `processor/install_profile` 无结果），据此判断 Forge/NeoForge 的已处理结果由 meta 服务端产出（服务端实现不在本仓库，**未验证**）。
- Mod 管理：`minecraft/mod/ModFolderModel`（继承 `ResourceFolderModel`，含 index 目录与 `QFileSystemWatcher` 监听，`ResourceFolderModel.h` 的 `startWatching({indexDir(), m_dir})`）；解析任务 `minecraft/mod/tasks/LocalModParseTask` 等；依赖解析 `GetModDependenciesTask`；启用/禁用通过文件名/状态映射（`setResourceEnabled(..., EnableAction)`）。
- 整合包/资源平台：`modplatform/ResourceAPI.h` 定义统一远端接口（`searchProjects/getProject/getVersionsURL/loadIndexedPackVersion/getModCategories/getDependencyVersion` 等），实现有 `modrinth/ModrinthAPI`、`flame/FlameAPI`、`ftb/FTBPackInstallTask`、`atlauncher/ATLPackInstallTask`、`technic/*`、`packwiz/*`、`helpers/OverrideUtils`。Modrinth 包：`ModrinthCreationTask` 读 `modrinth.index.json`，与旧实例 `mrpack/modrinth.index.json` 对比剔除重复下载并清理被新版本移除的文件（`modplatform/modrinth/ModrinthInstanceCreationTask.cpp#L67-L130`）；CurseForge 包：`FlameCreationTask` 读 `manifest.json` 并对旧 `manifest.json` 做相同去重/清理（`modplatform/flame/FlameInstanceCreationTask.cpp#L116-L170+`）。

## 2.7 更新分发与跨平台
- 自更新：`PrismExternalUpdater::checkForUpdates()` 启动外部 `<LAUNCHER_APP_BINARY_NAME>_updater` 子进程，带超时等待其退出并显示错误（`updater/PrismExternalUpdater.cpp#L96-L151`）；macOS 另有 `MacSparkleUpdater`（`updater/MacSparkleUpdater.mm`）；`Application` 设置 `UpdateChannel` 等。
- 跨平台抽象：CMake/Qt 跨 Linux/Windows/macOS；`FileSystem`、`DesktopServices`；`LocalPeer`（跨平台单实例 IPC）；Linux 特有能力：`ENABLE_GAMEMODE` 的 `gamemode_client.h`，`MangoHud` 的 `LD_PRELOAD` 环境注入（`MinecraftInstance::createLaunchEnvironment`）；Windows 对 classpath/natives 的 local8bit 处理（`LauncherPartLaunch.cpp`）。构建矩阵见 `.github/workflows/build.yml`：Linux、Linux-aarch64、Windows-MinGW-w64、Windows-MSVC、Windows-MSVC-arm64、macOS（universal x86_64+arm64）。

## 2.8 错误处理、日志/可观测性、测试与 CI
- `Task`/`LaunchTask` 显式状态机 + `succeeded/failed/aborted` 信号；`LaunchTask::finalizeSteps(successful, error)` 统一终结并释放步骤资源（`launch/LaunchTask.cpp#L116`）；`Task_test.cpp` 覆盖任务状态；`logs/LogParser` 处理多格式日志；`AnonymizeLog` 去标识；`NetworkJobFailedDialog` 展示失败次数（`NetJob.cpp#L184`）。
- 测试：`tests/CMakeLists.txt` 列出的 `*_test.cpp` 共 23 个（`FileSystem_test`、`GZip_test`、`GradleSpecifier_test`、`MojangVersionFormat_test`、`Library_test`、`ResourceFolderModel_test`、`ResourcePackParse_test`、`TexturePackParse_test`、`DataPackParse_test`、`ShaderPackParse_test`、`WorldSaveParse_test`、`ParseUtils_test`、`Task_test`、`INIFile_test`、`JavaVersion_test`、`Packwiz_test`、`Index_test`、`Version_test`、`ModrinthUrl_test`、`MetaComponentParse_test`、`CatPack_test`、`XmlLogs_test`、`Commandline_test`）+ `tests/test_data_*` 夹具；Qt Test/CTest。CI：`build.yml`（Qt 6.11.2、CMake preset、vcpkg、三平台矩阵）、`clang-tidy.yml`、`codeql.yml`、`publish.yml`、`release.yml`、`container.yml`、`nix.yml`。

## 2.9 架构模式、取舍、可复用设计
- 模式：**组件化元数据（meta index）驱动的实例配置**（`mmc-pack.json` 只存 uid+version，组件内容从缓存/远端解析）；**LaunchStep 责任链 + LaunchTask 状态机**；**独立 Java 引导器（EntryPoint/StandardLauncher）** 解耦启动器与游戏主类；**ResourceAPI 统一多平台检索/下载接口**。
- 取舍：高度依赖 Qt 与 C++ 工具链，Windows 开发门槛较高；将加载器安装细节外包给 meta 服务器使启动器自身轻量，但 11 个加载器组合的兼容性受服务端数据质量约束；没有通用插件机制（`BaseVersionList.h#L35` 的 “overridden by plugins” 只是遗留注释，源码未检出插件加载器）。
- 可复用：`LaunchStep` 把“创建目录→校验 Java→预启动命令→认领账号→更新→mod 扫描→内存检查→解压 natives→重建资源→启动→退出后处理”变成可插拔顺序单；用 `LaunchProfile` 先按 OS/Arch 规则求值再生成 classpath/native 列表；`LaunchController` 在启动前统一做账号/模式/演示/离线名决策；`HttpMetaCache` 的 ETag+MD5+最长有效期缓存条目。

---

# 3. Modrinth App（0.25.1）

## 3.1 一句话定位与总览
**Tauri 2（Rust `theseus_gui`）+ Vue 3 前端 + Rust `theseus` 核心库（`packages/app-lib`）+ SQLite 状态库**。它把“安装/更新实例”做成了**持久化的安装作业（InstallJob）系统**（排队、暂停、恢复、重试、取消、回滚、事件），并引入**内容寻址存储（ContentStore）**与可选的 **Java 安全沙箱（modrinth-sandbox）**。这是五个项目里工程化程度最高的“作业 + 状态库”范式。

### 组件图
```mermaid
flowchart TB
  subgraph FE["apps/app-frontend (Vue 3 + TS + Vite + Tailwind)"]
    VUE["pages/components/composables · routes.js · @tauri-apps/api 调用"]
  end
  subgraph HOST["apps/app (Tauri 2 Rust 宿主 theseus_gui)"]
    TAURI["src/main.rs · tauri.conf.json · 插件 (updater/deep-link/single-instance/...) "]
    CMD["src/api/* 命令层 (instance/install/minecraft_auth/logs/process/...)"]
    UPD["updater_impl.rs (tauri-plugin-updater)"]
  end
  subgraph CORE["packages/app-lib (Rust crate `theseus`)"]
    API["api/* 对外服务 (instance, pack, minecraft_auth, jre, logs, settings...)"]
    INSTALL["install/*: runner / model / store / control / recovery / events"]
    RUN["launcher/*: mod.rs / args / download / library / sandbox / profile / hooks"]
    STATE["state/*: db(SQLite) + instances + content_store + process + instance_locks + installs + settings + minecraft_auth"]
    FETCH["util/fetch.rs + content_hash + jre + io + redactions"]
  end
  subgraph SUPPORT["workspace 支撑包"]
    SB["modrinth-sandbox (Rust FFI + Java agent: theseus.jar / SandboxAgent)"]
    CM["modrinth-content-management (diff/install)"]
    META["minecraft-meta-model / minecraft-meta-manifest"]
    LOG["modrinth-log / util / path-util"]
  end
  VUE -->|"Tauri IPC / events"| CMD
  TAURI --- CMD
  CMD --> API
  API --> INSTALL & RUN & STATE
  INSTALL --> STATE & FETCH & CM
  RUN --> STATE & FETCH & SB
  STATE --> META & LOG
```

### 源码地图
- 前端：`apps/app-frontend/src/{pages,components,composables,plugins,platform,...}`（`App.vue`、`routes.js`、`main.js`）。
- 宿主：`apps/app/src/main.rs`、`apps/app/src/api/*`、`apps/app/src/updater_impl.rs`、`apps/app/tauri.conf.json`。
- 核心库：`packages/app-lib/src/{api,install,launcher,state,util,event}`。
- 沙箱：`packages/modrinth-sandbox/{src,agent}`、`packages/app-lib/src/launcher/sandbox.rs`。
- 许可：`apps/app/LICENSE`、`packages/app-lib/COPYING.md` 均 `GPL-3.0-only`；根 `COPYING.md` 声明各包各自许可、Modrinth 品牌元素另有限制。

## 3.2 技术栈与分层
- Rust edition 2024，workspace 成员含 `apps/app`、`apps/app-playground`、`apps/labrinth`、`apps/meta-generator`、`packages/app-lib` 等（根 `Cargo.toml`）；`theseus_gui` 通过 `theseus` 依赖核心库（`apps/app/Cargo.toml`）。
- 前端：Vue 3 + TypeScript + Vite + Tailwind，状态/数据请求使用 `@tanstack/vue-query`、`ofetch`，动画 `motion-v`，3D `three`、虚拟滚动 `overlayscrollbars`、本地化 `intl-messageformat`（`apps/app-frontend/package.json`）。
- 分层：
  - 表现层：`apps/app-frontend`。
  - IPC/宿主适配：`apps/app/src/api/*`（Tauri commands + 事件）与 `tauri.conf.json`；`apps/app/src/api/instance.rs`、`install.rs`、`process.rs`、`logs.rs` 等。
  - 应用服务：`packages/app-lib/src/api/*`（instance、pack、minecraft_auth、jre、settings、logs、worlds 等）。
  - 领域/作业：`install/*`、`launcher/*`、`state/*`。
  - 基础设施：`util/fetch.rs`、`util/jre.rs`、`state/content_store/*`、`state/db.rs`、`modrinth-sandbox`、`modrinth-log`、`minecraft-meta-model`、`modrinth-content-management`。
- 数据模型：SQLite（sqlx）为唯一真源；`state/db.rs` 打开 WAL、`busy_timeout(30s)`、`sqlx::migrate!()`（`state/db.rs#L57-L65`；`migrations/` 共 60 个 SQL 迁移文件，本次统计）。

## 3.3 启动全链路
### 时序图
```mermaid
sequenceDiagram
  participant FE as Vue 前端
  participant H as Tauri 宿主 / api::instance::run
  participant A as minecraft_auth
  participant L as launcher::launch_minecraft
  participant SB as sandbox + theseus.jar(agent)
  participant PM as ProcessManager
  participant MC as Minecraft
  FE->>A: 登录 (login_begin → 浏览器 → login_finish)
  A->>A: MS OAuth(PKCE) → SISU → XSTS → MC token → entitlements → profile
  FE->>H: 启动实例
  H->>L: launch_minecraft(...)
  L->>L: resolve_minecraft_manifest + loader_version → download_version_info
  L->>L: 解析/自动安装 Java、检查 JRE、修复缺失 runtime、准备 natives
  L->>L: 建 theseus launcher jar + 启动本地 RPC server
  L->>L: args::get_class_paths/get_jvm_arguments/get_minecraft_arguments
  L->>SB: prepare_session / prepare_command (可选沙箱, 代理 token)
  L->>PM: insert_new_process(command, wrapper, env, rpc, on_started)
  PM->>MC: spawn Java 子进程
  H->>SB: rpc call set_system_property → launch (agent 反射调用主类)
  MC-->>PM: stdout/stderr → 日志环/Log4j 解析/实例日志
```

1. **账号认证**：`state/minecraft_auth.rs`。`login_begin()` 先取/刷新 `DeviceTokenPair`（Xbox 设备令牌，ECDSA P-256 proof-of-possession），生成 PKCE `verifier/challenge`，调用 `sisu_authenticate` 得到 `session_id`/`msa_oauth_redirect`（`minecraft_auth.rs#L275-L305`）；`login_finish()` 用授权码换 token（`oauth_token`），再 `sisu_authorize → xsts_authorize → minecraft_token → minecraft_entitlements`，拉取 `online_profile` 并回填到 `offline_profile` 后持久化 `Credentials`（`#L306-L365`）。OAuth 常量 `MICROSOFT_CLIENT_ID = "00000000402b5328"`、`AUTH_REPLY_URL = https://login.live.com/oauth20_desktop.srf`、`REQUESTED_SCOPE = "service::user.auth.xboxlive.com::MBI_SSL"`（`#L1056-L1058`）。凭证刷新有缓存时效与失败退避常量（`ONLINE_PROFILE_CACHE_MAX_AGE`、`REFRESH_TRANSIENT_FAILURE_BACKOFF` 等，`#L403-L455`）。
2. **版本/依赖解析与下载**：`launch_minecraft()` 先校验 `instance.install_stage == Installed`；读取 `content_set` 的 `game_version/loader/loader_version`（`launcher/mod.rs#L1020-L1072`）；`get_loader_version_from_profile()` 解析实际加载器版本；`download::download_version_info(state, version, loader_version, ...)` 拉取/合并原版与加载器版本 JSON 并返回 `VersionInfo`（`#L1074-L1103`）；随后下载 log4j 配置（`#L1105-L1107`）。Java 由 `get_java_version_from_launch_context()` 解析，`api::jre::check_jre()` 校验（`#L1109-L1123`）。`download.rs` 提供 `download_minecraft / download_version_info / download_assets / download_libraries / download_log_config`；`MINECRAFT_DOWNLOAD_CONCURRENCY = 8`（`launcher/download.rs#L41`）。
3. **运行时修复与 natives**：启动前 `missing_runtime_file()` + `assets_index_is_current()` 检测缺失/陈旧；若缺失则 `repair_runtime_files(instance_id, state)` 后重新持有 runtime cache 读锁（`#L1154-L1174`）；natives 目录 `version_natives_dir(version_jar)`（`#L1176-L1179`）。
4. **参数/Agent/沙箱**：
   - `args::get_class_paths()` 按 `java_arch` 与库规则生成 classpath（`launcher/args.rs`）；`get_jvm_arguments()` 把 `arguments.jvm` 中的 `${natives_directory}/${classpath_separator}` 等替换，校验不存在 `java_major` 不支持的 flag，并注入 `-Dmodrinth.internal.quickPlay.*` 与禁用 `UseBASE64Intrinsics` 的缓解参数（`args.rs#L101-L180`）；`get_minecraft_arguments()` 处理 Ruled 参数与 quick play（`args.rs#L233+`）。
   - 启动不直接 `java -cp ... mainClass`：先 `modrinth_sandbox::minecraft::create_launcher_jar(... "theseus", include_bytes!(.../theseus.jar))` 生成带 **Java agent** 的引导 jar，再启动本地 `RpcServerBuilder`（`rpc_server.address()`），把 classpath/参数/agent 交给 `sandbox::prepare_command()`（`launcher/mod.rs#L1220-L1384`）。`insert_new_process(..., async |process, rpc_server| { rpc set_system_property...; rpc.call_method("launch") })` 在子进程就绪后由 agent 反射调用主类完成启动（`#L1421-L1464`）。
   - 可选沙箱：`sandbox::should_sandbox(settings, content_set_id, pool)` 按 `SandboxMode::{Never,Always,Unrecognized}` 判断，`Unrecognized` 模式下只要启用的内容条目中存在“非 Modrinth 已解析版本”就启用沙箱（`launcher/sandbox.rs` `should_sandbox`）；沙箱模式会为游戏提供代理 access_token（`prepare_session` 中 `LOGIN_HANDLER` 映射）与受限路径 `granted_paths`（`read_only` 下载/文档目录，`read_write` 额外路径）；agent 在 `packages/modrinth-sandbox/agent/src/main/java/com/modrinth/sandboxagent/`（`SandboxAgent.java`、`AuthTransformation.java`、`DesktopTransformation.java`、`ProcessBuilderTransformation.java`、`FileDialogTransformation.java` 等）做字节码转换。沙箱与自定义 wrapper 不能同时使用（`launcher/mod.rs#L1329-L1334` 报错）。
5. **子进程与日志**：`state/process.rs` 的 `ProcessManager::insert_new_process()` 负责启动并登记进程（`launcher/mod.rs#L1419-L1434`）；`LOG_BUFFER_CAPACITY = 50_000` 的每实例日志环（`DashMap<String, LogRingBuffer>`），`logs/launcher_log.txt` 持久化，`Log4jEvent` 结构（timestamp/logger/level/thread/message）解析日志事件，`LAUNCH_HANDSHAKE_TIMEOUT = 120s`、退出后 `OUTPUT_DRAIN_TIMEOUT = 5s`（`state/process.rs#L33-L37`）；启动前做同实例运行中互斥检查（`instance_has_running_process`，`launcher/mod.rs#L1147-L1152`、`#L1313-L1318`）、同步 synced packs 与 game options 覆盖（`#L1259-L1282`）。

## 3.4 版本/实例模型
- 目录（`state/dirs.rs`）：设置目录 `settings_dir`；配置/内容目录 `config_dir`（可设置迁移）下 `profiles/`（常量 `INSTANCES_FOLDER_NAME = "profiles"`，`dirs.rs#L12`）、`metadata/versions|libraries|assets|java_versions|log_configs|natives|install_job_backups`、`store/content`（内容寻址存储）、`store/staging`、`icons`、`databases/`（SQLite）；`objects_dir()` 按哈希前两位分桶 `objects/<xx>/<hash>`（`dirs.rs#L98-L171`）。
- 数据模型：SQLite 表由 `migrations/` 演进（首个迁移 `20240711194701_init.sql`，含实例、内容、设置、账号等；近期迁移涉及 `instances-content-foundation`、`finish-instance-profile-migration`、`settings-version`）。实例内容由 `content_set` 表示（`applied_content_set_id`，启动时读取），内容条目区分是否解析到 Modrinth 项目/版本（决定沙箱）。
- 多实例并发/状态：
  - 进程级：`ContentStore::lock_process(settings_dir)` 用 `fs4` 对 `store.lock` 加非阻塞锁，防止两个 Modrinth 进程共用同一应用目录（`state/content_store/store.rs` `lock_process`）；另有 `_content_process_lock`（settings 与 content 根不同时）。
  - 作业级：`state/installs.rs` 定义 `MAX_CONCURRENT_INSTALL_JOBS = 3`；`runner::start_inner()` 持有 `state.installs.admission` 互斥做准入、`reserve_target()` 预留目标（同一实例不允许并行安装）、写 `InstallJobState`（`InstallJobStatus::Queued`）并发 `install_job` 事件后 `spawn_job`（`install/runner.rs#L544-L640`）；`run_job_inner()` 用 `job_semaphore` 限流、状态机 `Queued→Running→(Succeeded|Failed|Interrupted|Canceled)`、事件 `JobStarted/JobSucceeded...`（`#L987-L1132`）；`install/model.rs` 定义 `InstallJobKind`（CreateInstance/CreateModpackInstance/CreateSharedInstance/ImportInstance/DuplicateInstance/InstallExistingInstance/InstallPackToExistingInstance/UpdateSharedInstance/BulkUpdateContent）、`InstallPhaseId`（PreparingInstance→ResolvingPack→DownloadingPackFile→ReadingPackManifest→DownloadingContent→ExtractingOverrides→ResolvingMinecraft→ResolvingLoader→PreparingJava→DownloadingMinecraft→RunningLoaderProcessors→Finalizing→RollingBack）、`InstallErrorView`/`InstallRollbackState` 等。
  - 实例文件锁：`state/instance_locks.rs` 的 `lock(instance_id, ...)` 与 `state.content_store.files_lock`、`runtime_cache_lock` 读写锁；`ensure_no_pending_recovery` 阻止在未完成回滚的实例上启动（`launcher/mod.rs#L1300-L1305`）。
  - 运行中进程：`ProcessManager` 维护每实例 `ProcessMetadata` 并跨重启持久化（`state/process.rs`）。

## 3.5 下载子系统
- 并发/限流：`State` 持有 `fetch_semaphore`、`io_semaphore`、`api_semaphore`（`state/mod.rs` `pub struct State`）；`Minecraft` 下载常量 8（`launcher/download.rs#L41`）；`DownloadedFile::copy_to()` 获取 `IoSemaphore` 许可并 `spawn_blocking` 以 `tempfile::NamedTempFile::new_in(parent)` + `persist(path)` 原子落盘（`util/fetch.rs#L446-L475`）。
- 重试/退避：`FETCH_ATTEMPTS = 2`（`fetch.rs#L378`）；全局 API 限流：`API_RETRY_AFTER_FALLBACK = 60s`、`LOCAL_API_RATE_LIMIT_WAIT = 30s`、解析 `Retry-After` 为 HTTP-date 或秒（`fetch.rs#L196-L336`）；`FetchFence` 随机抖动（`#L170`）。
- 镜像回退：`fetch_file_mirrors_in(mirrors, sha1, ...)` 顺序尝试镜像，最后一个失败才返回错误（`fetch.rs#L529-L570`）；`fetch_file` 走 `fetch_advanced_with_target`。
- 校验/缓存/去重：流式下载时 `ContentHasher::default()` 同时计算哈希（`read_file_response`，`fetch.rs#L573-L604`），`DownloadedFile { size, sha512, reused }`；`store_file()` 进入内容寻址 `ContentStore`（`state/content_store/store.rs`，`root/staging/profiles`，带 `download_locks [Mutex;64]`、`publish_locks [Mutex;64]`、`verified_files`、`recover()` 恢复中断的内容变更）。
- 断点续传：在 `packages/app-lib/src` 全文检索未检出 `Range`/`bytes=` 请求头（`util/fetch.rs` 与 `launcher/download.rs` 均无），故 **app-lib 层面未实现 HTTP 分段续传**；中断恢复依赖作业级重试（`retry_job`）、内容存储 `recover()` 与已校验内容复用（`reused: true`）。游戏安装/更新的暂停/恢复由 `install/control.rs` 的 `InstallControl` + `download_step()` checkpoint 实现（`read_file_response` 每个 chunk 都经 `download_step`，`fetch.rs#L588`）。

## 3.6 Mod 加载器、Mod 与整合包
- 安装流水线：`api::pack::install_mrpack`（`api/pack/install_mrpack.rs`，1597 行）与 `api::pack::install_from`（617 行）负责 `.mrpack`/整合包预览与安装；`install::runner::InstallRequest` 含 `CreateInstance{name, game_version, loader, loader_version,...}`、`CreateModpackInstance{location,...}`、`CreateSharedInstance`、`ImportInstance{launcher_type,...}`、`InstallPackToExistingInstance`、`BulkUpdateContent`、`UpdateSharedInstance` 等；`run_request()` 分派到 `install_pack_inner`、`prepare_initial_instance` 等（`install/runner.rs#L1243-L1718, #L1990+`）。
- 加载器：`ModLoader` 类型；`get_loader_version_from_profile()`、`launcher/mod.rs` 的 `install_minecraft_with_reporter()` / `install_minecraft_inner()`（`#L405-L828`）包含下载原版、安装加载器与 `RunningLoaderProcessors` 阶段（`InstallPhaseId`）；具体 Forge/NeoForge/Fabric/Quilt 安装细节在 `download.rs` / `api/pack/*`（未逐行展开，**部分未验证**）。
- Mod/内容管理：独立 crate `modrinth-content-management`（`src/{diff,install,shared,icons}`）；`apps/app-frontend` 通过 `api/instance/content.rs`、`content_list.rs`、`projects.rs` 等操作内容集；安装作业里 `BulkUpdateContent` + `rollback`（`install/model.rs` 的 `InstallRollbackState`、`recovery.rs` 的备份/恢复；`install_pack_inner` 用 `prepare_existing_rollback`/`prepare_update_backup`，`runner.rs#L2068-L2158`）。

## 3.7 更新分发与跨平台
- 更新：`apps/app/src/updater_impl.rs` 使用 `tauri_plugin_updater`（`get_update_size`、`enqueue_update_for_installation`、`remove_enqueued_update`）；前端用 `@tauri-apps/plugin-updater`；`tauri.conf.json` 定义 `productName: "Modrinth App"`、`identifier: "ModrinthApp"`、版本取自 `apps/app-frontend/package.json`；打包配置 `apps/app/{tauri.conf.json, nsis/, dmg/, App.entitlements, tauri.linux.conf.json, tauri.macos.conf.json}`。CI：`.github/workflows/theseus-build.yml`、`theseus-release.yml`、`check-rust.yml`；`apps/app/package.json` 的 `test` 为 `cargo nextest run --all-targets --no-fail-fast --locked --features updater`、`lint` 为 `cargo clippy --all-targets --features updater`。
- 跨平台：Rust `dirs`、Tauri 各平台 bundle（Linux 依赖 `ashpd` 对 portal 的调用等，`Cargo.toml` workspace 依赖可见）；`modrinth-sandbox` 通过 `build.rs` 生成 FFI 头文件 `modrinth_sandbox.h`、自带 Java agent 构建（`agent/build.gradle`）——平台支持细节未逐一验证。

## 3.8 错误处理、日志/可观测性、测试与 CI
- 错误：`theseus::Error/ErrorKind`（anyhow 风格）；面向用户的 `InstallErrorView::from_message(code, phase, message)`、`InstallErrorContext`、支持粘贴 URL（`job_support_details / job_support_paste_url`），失败会把阶段、上下文与可回滚状态写入 SQLite（`install/model.rs`、`runner.rs#L1111-L1128`、`#L251-284`）；取消路径单独生成 `"canceled"` 错误视图（`#L1113-L1118`）。
- 日志/可观测性：`tracing` + `modrinth-log`；`util/redactions.rs` 做敏感信息脱敏；`state/process.rs` 日志环 + Log4jEvent；`api/logs.rs`、`api/reports.rs`、`api/debug_info.rs` 提供日志/诊断导出；`modrinth-app-analytics-sdk`。
- 测试：递归检索 `packages/app-lib/src/**/*.rs`（243 个 rs 文件）中 `#[test]`/`#[tokio::test]` 属性共 83 处（按文本计数，可能包含测试辅助模块与多属性）；`apps/app` 使用 cargo nextest；前端 `package.json` 的 `test` 仅 `vue-tsc --noEmit`（类型检查）；其余 workspace crate 各有自己的单测。

## 3.9 架构模式、取舍、可复用设计
- 模式：**持久化作业（DB 驱动的状态机）+ 事件流**；**内容寻址存储 + 哈希去重/校验/恢复**；**核心库与宿主解耦**（`theseus` 可被 Tauri 之外的调用方复用，含 CLI bin `export_app_events`）；**Java agent + RPC 启动引导**；**沙箱可选、按内容可信度自动判定**；SQLite 单一事实源 + 迁移。
- 取舍：模块体量大（app-lib 单 `install/runner.rs` 2600 行、`launcher/mod.rs` 1466 行），学习曲线高；没有 HTTP 断点续传，超大文件在差网络靠重试/复用；`sisu`/Xbox 设备令牌与 PKCE 登录链路比标准设备码更复杂；前端与 Rust 事件需保持类型同步（`export-ts` / serde_binhum 派生）。
- 可复用：**“InstallJob = 可在 SQLite 恢复的状态机 + 阶段枚举 + 错误上下文 + 回滚备份”**；**内容寻址 ContentStore（哈希分桶 + 分片锁 + 进程锁 + staging/recover）**；**启动前 runtime 自修复**；**沙箱只在存在未识别内容时启用的风险自适应策略**；**RPC + Java agent 的统一启动入口**（便于注入 token 代理与系统属性）。

---

# 4. ATLauncher（3.4.43.1）

## 4.1 一句话定位与总览
老牌 Java 启动器，**Java 8 兼容 + Swing/FlatLaf**。架构是典型的“大 Service 管理器 + 单体安装器 + Swing 视图”三层：`managers/*` 管全局状态与配置，`workers/InstanceInstaller`（3699 行）负责从多个整合包平台安装实例，`data/Instance`（3193 行）负责实例状态与启动前准备，`mclauncher/MCLauncher` 负责拼装参数并起进程。下载层 `Download/DownloadPool` 朴素但完整，强项在**多平台整合包接入（CurseForge/Modrinth/FTB/Technic/自建 CDN）与 Java Runtime 自动下载**。

### 组件图
```mermaid
flowchart TB
  subgraph UI["gui (Swing + FlatLaf)"]
    GF["LauncherFrame / tabs / panels / dialogs / components"]
    CON["LauncherConsole + TrayMenu"]
  end
  subgraph SVC["managers (服务层, 全局状态)"]
    AMM["AccountManager"]
    IMM["InstanceManager"]
    CFM["CurseForge/Modrinth/FTB/Technic Update Managers"]
    PKM["PackManager · MinecraftManager · LWJGLManager · ServerManager · NewsManager · ConfigManager · LogManager · PerformanceManager"]
  end
  subgraph DOM["data + workers (领域/任务)"]
    INST["Instance (准备/启动/配置)"]
    INSTL["InstanceInstaller (整合包安装流水线)"]
    LOADERS["data/minecraft/loaders/* (forge/neoforge/fabric/quilt/legacyfabric)"]
    PLAT["data/curseforge · modrinth · ftb · technic · multimc · installables · microsoft"]
  end
  subgraph INFRA["network + utils + mclauncher"]
    NET["Download / DownloadPool / NetworkClient / GraphqlClient"]
    AUTH["MicrosoftAuthAPI + LoginWithMicrosoftDialog"]
    MC["MCLauncher.getArguments() → ProcessBuilder"]
    UT["utils: Java / OS / Hashing / ArchiveUtils / FileUtils / LWJGLManager"]
  end
  UI --> SVC
  SVC --> DOM
  INST --> INSTL & MC
  INSTL --> NET & LOADERS & PLAT
  AUTH --> NET
  MC --> UT
```

### 源码地图
- 入口/更新：`src/main/java/com/atlauncher/{Launcher,App,Update,Constants,FileSystem}.java`。
- 服务：`managers/*`（`AccountManager.java`、`InstanceManager.java`、`MinecraftManager.java`、`PackManager.java`、`LogManager.java`、`LWJGLManager.java` 等）。
- 安装器：`workers/InstanceInstaller.java`；加载器：`data/minecraft/loaders/{forge,neoforge,fabric,quilt,legacyfabric,paper,purpur}`。
- 启动：`data/Instance.java`（`launch(boolean)` 在 `#L888-L1100`；`prepareForLaunch` 在 `#L440+`）、`mclauncher/MCLauncher.java`、`mclauncher/Java4ShellArguments.java`。
- 网络/认证：`network/{Download,DownloadPool,NetworkClient}.java`、`utils/MicrosoftAuthAPI.java`、`gui/dialogs/LoginWithMicrosoftDialog.java`。

## 4.2 技术栈与分层
- 构建：Gradle；`sourceCompatibility/targetCompatibility = 1.8`（`build.gradle`）；插件含 Apollo GraphQL（2.5.14，仅限 2.x 因 Kotlin 需求）、shadow、launch4j、errorprone、licenser、test-logger；依赖 OkHttp 4.12.0、Gson、Guava、JNA 5.16、OSHI、zt-zip、commons-compress、FlatLaf 3.5.4、Sentry 8.0.0、dbus-java、jlhttp、murmur、nekodetector、ASM 9.11.1（见 `build.gradle`）。
- UI：Swing + FlatLaf（`gui/*`，`themes/ATLauncherLaf`）；`App.main` 加载主题与 `SplashScreen` → `LauncherFrame`（`App.java#L278-L345`）。
- 分层：GUI → 全局 managers → `data/*` 模型/持久化 + `workers/InstanceInstaller` → `network/*`/`utils/*`。没有依赖注入容器，全局静态单例（`App.settings`、`App.launcher`、`App.TASKPOOL`、`LogManager` 静态队列）占主导；`viewmodel/impl/*` 给新闻页等少量 MVVM 解耦（测试含 `NewsViewModelTest`）。

## 4.3 启动全链路
### 时序图
```mermaid
sequenceDiagram
  participant UI as GUI
  participant I as Instance.launch()
  participant AM as AccountManager/MicrosoftAccount
  participant P as prepareForLaunch()
  participant DL as DownloadPool/Download
  participant MC as MCLauncher
  participant PX as Java 进程
  UI->>I: 点击 Play
  I->>AM: getSelectedAccount / 离线名输入
  I->>I: 检查 requiredMemory/permGen
  I->>P: 后台线程 prepareForLaunch()
  P->>DL: 校验/下载 client、logging、libraries+natives、Java Runtime、assets
  P->>P: 组织 assets（virtual/objects）、extract natives（过滤 META-INF/GLFW/OpenAL 可选）
  I->>AM: ensureAccessTokenValid()（在线时刷新）
  I->>MC: MCLauncher.launch(account, instance, nativesTempDir,...)
  MC->>MC: getArguments(): 内存/JVM/用户参数/logging/版本 manifest 参数/quickPlay/auth 占位符替换
  MC->>PX: ProcessBuilder(arguments).directory(instance root).redirectErrorStream(true).start()
  PX-->>UI: 合并日志流 → LauncherConsole / logs
```

1. **账号认证**：`AccountManager` 加载/保存 `configs/accounts.json`（`AccountManager.java#L48-L135`），维护选中账号；`MicrosoftAuthAPI` 实现标准设备码与授权码两套：`getDeviceCode()`（POST `Constants.MICROSOFT_DEVICE_CODE_URL`，`MicrosoftAuthAPI.java`）、`checkDeviceCodeForToken(deviceCode)`（`grant_type=urn:ietf:params:oauth:grant-type:device_code`）、`tradeCodeForAccessToken(code)`（`authorization_code` + redirect_uri）、`refreshAccessToken(refreshToken)`；`getXBLToken(accessToken)`（RPS，`RpsTicket=d=...`，XBL 契约头 `x-xbl-contract-version: 1`）、`getXstsToken(xblToken)`（RelyingParty `rp://api.minecraftservices.com/`）、`loginToMinecraft(xstsToken)`。UI 在 `LoginWithMicrosoftDialog.java#L195` 调 `getDeviceCode()`、`#L245` 轮询 `checkDeviceCodeForToken()`、`#L360` 走授权码换 token；`MicrosoftAccount` 保存会话并负责 `ensureAccessTokenValid()`（`data/MicrosoftAccount.java`）。
2. **启动前准备 `Instance.prepareForLaunch()`**（`data/Instance.java#L440+`，在后台线程执行，进度对话框 7 步）：
   - 读取版本元数据与 `instance.json`，调用 `MinecraftVersionUpdates.changes(...)` 计算客户端/库变更（`Instance.java#L450-L480`）。
   - 下载 Minecraft client（`Download.build().setUrl(...).downloadTo(...)` 后 `needToDownload()` 复核，失败抛 `IOException("Minecraft client download could not be verified")`，`#L489-L503`）；下载 logging client（`#L504-L512`）。
   - 下载 libraries：非 native 库与 native 分类器分别构造 `Download` 加入 `DownloadPool`；缺失且无 URL 的库用 `DialogManager.okDialog()` 明确报错并中止（`#L525-L604`）；老 Forge 的 `FMLLibrariesConstants` 额外库也加入（`#L577-L591`）。
   - 下载 Java Runtime：按 `launcher.javaRuntimeOverride` 或版本 `javaVersion.component` 从 Mojang runtime manifest 下载完整目录树到 `runtimes/minecraft/...`，写 `version` 文件（`#L610-L681`）。
   - 资源：下载 asset index JSON（`asClass(AssetIndex.class)`），遍历对象加入 pool 下载到 `assets/objects`，再按 `virtual` 映射复制到实例资源目录或 `resources`（`#L689-L760`）。
   - 原生库：解压到本次随机 `temp/natives-<uuid>`，按设置排除 GLFW/OpenAL，仅保留合法条目（`#L763-L800+`）。
3. **启动参数 `MCLauncher.getArguments()`**（`mclauncher/MCLauncher.java#L165-L472`）：
   - 内存与 JVM：实例覆盖值优先（`maximumMemory/permGen/javaArguments`）否则全局 `App.settings`；`-Xmx`、`-XX:MetaspaceSize|PermSize`（按 Java 主版本），`-Duser.language=en -Duser.country=US`，`-Dfml.ignorePatchDiscrepancies/ignoreInvalidMinecraftCertificates=true`，logging client 的 `-Dlog4j.configurationFile`/`-Djava.util.logging.config.file` 参数（`loggingClient.getCompiledArgument()`），macOS `-Xdock:name/-Xdock:icon/-Dapple.laf.useScreenMenuBar=true`。
   - 额外：`instance.getJavaPath()` 决定 Java；按 `launcher.useSystemGlfw/useSystemOpenAl` 决定是否替换/剔除原生库；`-Djava.library.path=<nativesDir>`，若有 `lwjglNativesTempDir` 再加 `-Dorg.lwjgl.librarypath`；用户 jvm 参数按空格拆分追加；classpath 来自版本库 + 实例库；**逐条替换**版本 `arguments` 中的占位符（`replaceArgument(...)`：`${auth_player_name}`, `${auth_access_token}`, `${auth_uuid}`, `${version_name}`, `${game_directory}`, `${assets_root}`, `${natives_directory}`, `${classpath}`, `${launcher_name}` 等，见 `#L473+`）；`Java4ShellArguments.apply(...)` 处理旧版 Java shell 参数；`--width/--height`、`quickPlay`（支持则用 quickPlay 规则参数，否则旧 `--server/--port`）、`--demo` 等；忽略 `--clientId/--xuid`（`IGNORED_ARGUMENTS`，`#L52-L53`）。
   - `launch()`：可选 wrapper（支持 `%command%` 与 `%\"command\"%` 占位，`wrapArguments`，`#L136-L163`）；`ProcessBuilder(arguments).directory(instance.getRootDirectory())`、`redirectErrorStream(true)`、移除 `_JAVA_OPTIONS`、注入用户自定义环境变量（`#L55-L86`）；`logInstanceInformation()` 在启动日志列出加载器版本、mods 与 skipped；日志行经 `censorArguments()` 去掉账号敏感信息（`#L500+`）。日志由 `Instance.launch()` 的消费线程读合并流送入 `LauncherConsole`/`LogManager`（`Instance.java#L1068+` 附近）。
4. **离线模式**：`launch(true)` 时弹 `showInput` 询问离线用户名（`Instance.java#L892-L928`）；跳过 `ensureAccessTokenValid()`，`MCLauncher` 使用离线占位 token；实例若设置 `disableLegacyLaunching` 会有警告（`logInstanceInformation`，`#L126-L130`）。

## 4.4 版本/实例模型
- 布局（`FileSystem.java#L35-L76`）：`BASE_DIR` 下 `instances/`、`libraries/`、`assets/{objects,indexes,virtual,log_configs}`、`loaders/`、`runtimes/minecraft/`、`configs/`（`ATLauncher.json` 设置、`accounts.json`、`json/minecraft` 版本缓存、`common/`、`images/`、`themes/`）、`downloads/`、`cache/{http,apolloCache,remote_image}`、`logs/`、`backups/`、`temp/`、`faileddownloads/`、`servers/`。
- 实例：`instances/<实例目录>/` 为实例根（`Instance.getRoot()`），配置存 `instance.json`（含 `launcher` 配置、`libraries`、`mods`、`pack/version/loaderVersion`、内存、Java 覆盖、quickPlay 等；`Instance.prepareForLaunch` 读 `instance.json` 的 `libraries/launcher.minecraftVersionSha1`，`Instance.java#L446-L456`）；游戏数据根即 `getRootDirectory()`（`#L2172`），原生库/临时目录、jarmods、bin 都在实例内（`getJarModsDirectory/getBinDirectory/getNativesDirectory`，`#L2176-L2190`）；资源可映射到实例 `resources`（`getAssetsDir()` 按 `launcher.assetsMapToResources`，`#L2164-L2170`）。
- 多实例/状态：`InstanceManager.loadInstances()` 扫描 `instances/` 重建列表；运行态用全局 `Launcher.minecraftLaunched` 布尔值（`Launcher.java#L93, #L433-L437`），`InstanceCard` 与 `TrayMenu` 据此禁用/切换（`InstanceCard.java#L595-L602`、`TrayMenu.java#L75`）→ **同一时刻只运行一个游戏实例**；`Instance.launch()` 用 `ProgressDialog` 线程同步、失败回滚前一版本快照（`setValues(previousVersion)`，`Instance.java#L995-L1005`）；`LogManager` 全局单例与 `PerformanceManager` 分段计时。

## 4.5 下载子系统
- `Download`（OkHttp 封装）：builder 风格配置 `url/post/downloadTo/unzipTo/hash/fingerprint/size/executable/copyTo/cached(CacheControl)/withModrinthDownloadMetadata/ignoreFailures/forceDownload`（`network/Download.java#L83-L260`）；哈希按长度自动识别 MD5(32)/SHA-256(64)/SHA-512(128)/SHA-1、murmur fingerprint 支持（`needToDownload()`，`#L421-L456`）；`buildHeadersForUrl()` 对 CurseForge 文件域名自动加 `CURSEFORGE_API_KEY_HEADER`、对 Modrinth 文件域名加 `MODRINTH_DOWNLOAD_METADATA_HEADER`（`#L294-L325`）。
- 并发：`DownloadPool.downloadAll()` 用 `Executors.newFixedThreadPool(App.settings.concurrentConnections)`（默认 `concurrentConnections = 8`，`data/Settings.java`），`downsize()` 先并发检查 `needToDownload()`，命中者直接 `copy()+runPostProcessors()`（`network/DownloadPool.java`）；`Download.totalSize()` 估算待下载总量。
- 重试：`downloadRec(attempt)` 递归，`MAX_ATTEMPTS = 3`；每次重试先删除目标文件、重开连接、`downloadDirect()` 用 `FileChannel.transferFrom` 写盘，再 `hashMatches()`；失败重试，仍失败由 `ignoreFailures` 决定是否放行非空文件（`Download.java#L57, #L497-L546`）；`downloadFile(tries)` 还会捕获 `SocketTimeoutException` 最多重试到 `tries < 3`（`#L618-L624`）。
- 缓存/代理：`NetworkClient.getCached(url, type, cacheControl)` 等用 OkHttp 缓存（`FileSystem.HTTP_CACHE` 目录）；`App` 设置 `ProxySelector`（HTTP/SOCKS，`Settings.proxyHost/proxyPort/proxyType`）；连接超时 `connectionTimeout = 60`（`Settings.java`）。
- 断点续传：**未实现**——`downloadRec` 每次重试 `FileUtils.delete(this.to)` 后重下整文件（`Download.java#L502-L505`）；无 `Range` 头逻辑。

## 4.6 Mod 加载器、Mod 与整合包
- 安装器 `workers/InstanceInstaller`：`doInBackground()` 中读取 pack/modpack 类型并 `generatePackVersionFromCurseForge / …CurseForgeManifest / …Modrinth / …ModrinthManifest / …FTB / …TechnicSolder / …TechnicZip / …MultiMC` 生成统一版本（`InstanceInstaller.java#L265-L422`、各 `generatePackVersionFrom*`），然后 `downloadMinecraftVersionJson() → determineModsToBeInstalled() → backupSelectFiles() → prepareFilesystem() → install()`（`#L355-L390`）。`install()` 顺序：`determineMainClass → determineArguments → downloadResources → downloadMinecraft → downloadLoggingClient → downloadLibraries → organiseLibraries → downloadRuntime → installLoader → downloadMods → installMods → installLegacyJavaFixer → runCaseConversion → runActions → installConfigs`（`#L2325-L2430`）。
- 加载器：`data/minecraft/loaders` 下 `forge/{ForgeLoader, Forge113Loader, LegacyForgeLoader, ForgeInstallProfile, Processor}`、`neoforge/*`、`fabric/{FabricLoader, FabricMeta...}`、`quilt/*`、`purity` 等；`downloadLoader()` 先 `loader.downloadAndExtractInstaller()` 再在 `installLoader()` 中执行（含 Forge processors、`determineMainClass/determineArguments` 覆盖实例主类与参数，`#L2634-L2737`）。
- Mod 与更新：`InstanceInstaller` 下载/安装 mods（CurseForge/Modrinth 等 `Mod` 数据模型）；更新管理器 `CurseForgeUpdateManager`、`FTBUpdateManager`、`ModrinthModpackUpdateManager`、`TechnicModpackUpdateManager` 负责检查与更新整合包/Mod；`managers/ModManager` 无独立类，Mod 启停通过 `DisableableMod`（`data/DisableableMod.java`）与 `Instance.launcher.mods` 状态 + 文件重命名/移动实现。

## 4.7 更新分发与跨平台
- 自更新：`Launcher.loadEverything()` 先 `hasUpdatedFiles()`/`downloadUpdatedFiles()` 更新 Launcher 自身依赖文件，再 `checkForLauncherUpdate()`（读 `configs/json/version.json` → `Constants.VERSION.needsUpdate(latestLauncherVersion)`，`Launcher.java#L115-L190`）；`downloadUpdate()` 下载 `DOWNLOAD_SERVER/ATLauncher.exe|.jar` 到 `temp`（`Launcher.java` 中 `downloadUpdate`）；`Update.main(args)` 把临时更新复制到原位置、设置可执行位、启动新进程（`java -jar ...` 或 macOS `open`，`Update.java`）。分发由 CDN（`Constants.DOWNLOAD_SERVER` / `download.nodecdn.net`）驱动，不依赖 GitHub Releases 自动更新。
- 跨平台：`utils/OS.java`（OS 检测、最大窗口宽高、安装方式）、`utils/Java.java`（Java 发现/版本解析）、`utils/javafinder`、`dbus`（Linux 桌面集成）、macOS `.app` 打包（macAppBundle）、Windows `.exe`（launch4j）；LWJGL 版本/兼容由 `LWJGLManager` 处理，`useSystemGlfw/useSystemOpenAl` 可切换系统原生库。

## 4.8 错误处理、日志/可观测性、测试与 CI
- 错误：自定义受检异常 `DownloadException`（带 response 信息）、`ArchiveUtils`/`FileUtils` 抛出 `IOException`；`ErrorReporting`（Sentry 初始化/捕获，`network/ErrorReporting.java`、`ErrorReportingInterceptor.java`、`DebugLoggingInterceptor.java`）、`ExceptionStrainer`、`Analytics`（GraphQL 事件）；`ProgressDialog` 提供取消/失败对话框。
- 日志：`LogManager` 用 `ArrayBlockingQueue<LogEvent>(128)` + `LoggingThread` 异步写日志（`LogManager.java#L38-L49`），并 `System.setOut/Err(new SystemOutInterceptor(...))` 重定向 stdout/stderr；用正则从 log4j XML 事件抽 thread/level/message（`LOG4J_*_REGEX`，`#L41-L44`）；`LauncherConsole` 在 UI 中呈现与过滤；`PerformanceManager.start/end(name)` 采集阶段耗时（如 `Instance.java` 各阶段）。
- 测试：`src/test/java` 共 22 个测试相关文件（含 `ui/AbstractUiTest`、`BasicLauncherUiTest`、`mocks`；`DownloadTest`、`ArchiveUtilsTest`、`JavaTest`、`MinecraftVersionUpdatesTest`、`MinecraftLibraryUpdatesTest`、`ValidationUtilsTest`、`ProgressDialogTest` 等），使用 JUnit + AssertJ Swing（`assertj-swing-junit`）；`TESTING.md` 说明测试命名/结构约定。
- CI：`.github/workflows/application.yml`（构建/测试主工作流）、`aur-publish.yml`、`crowdin-sync.yml`、`download-translations.yml`、`changelog-enforcer.yml` 等；Gradle `errorprone` 静态检查。

## 4.9 架构模式、取舍、可复用设计
- 模式：**大 Service 管理器（managers）+ 胖领域对象（Instance/InstanceInstaller）**；**下载池（DownloadPool + OkHttp 拦截器）**；**多来源 pack 统一转换为内部版本模型**；**自更新 helper 进程接管替换**。
- 取舍：全球态/静态单例多、测试困难（UI 测试依赖 AssertJ Swing）；`Instance` 与 `InstanceInstaller` 超长（3000+ 行）耦合高；只允许单游戏进程；无断点续传。优势是对 Java 8 环境与旧版 Forge/LWJGL 兼容处理积累深厚，整合包平台覆盖广（CurseForge/Modrinth/FTB/Technic/MultiMC），并内置 Java runtime 自动下载。
- 可复用：**多平台 pack 适配器 → 统一内部版本（loaders 接口）**；**downloadPool 先并发判重（downsize）再下载**；**启动日志参数脱敏（censorArguments）**；**Forge/NeoForge loader 类层级 + processors 执行封装**；**`Update` 独立进程自替换**。

---

# 5. GDLauncher Carbon（补充；develop 68a3c6c）

## 5.1 一句话定位与总览
GDLauncher 的 Rust + SolidJS 重写版：**Electron（Overwolf ow-electron）只做壳，Rust 进程 `carbon_app` 是真正后端**（本地 HTTP + rspc over WebSocket），前端通过生成的 TS bindings 调用；状态用本地 SQLite（rusqlite/WAL）。核心亮点是**后端独立进程 + 强生命周期管理**（pidfile、孤儿进程接管/对账、运行时锁）、**可续传的下载管理器**（DB 持久化 active_downloads + `Range`）、**更细的 Java 原生库缓存（硬链接）**。许可证为 **BUSL-1.1（非 OSI 开源）**，仅作架构参考。

> 许可证提醒：`LICENSE` 为 Business Source License 1.1，`Additional Use Grant: None`，`Change Date: Four years from release date`，`Change License: GNU GPL v3`；`package.json` 标 `ARR`。在变更日期前的生产/商业使用需单独评估授权。

### 组件图
```mermaid
flowchart TB
  subgraph SHELL["apps/desktop (Electron / ow-electron 壳)"]
    MAIN["main 进程: autoUpdater(electron-updater) / windows / IPC"]
    RENDER["renderer: packages/ui (SolidJS + Kobalte) + apps/desktop"]
  end
  subgraph CORE["crates/carbon_app (Rust 后端进程, 127.0.0.1:<随机端口>)"]
    AX["axum + rspc Router (api/*; 类型导出 bindings.d.ts)"]
    MGR["managers/*: instance · minecraft · account · java · modplatforms · metadata · settings · themes · server · runtime_lifecycle"]
    DOM["domain/*: InstanceInfo / instance::run · server"]
    INFRA["logger (tracing-appender, 256MB cap) · db_bootstrap · download · orphan_pid"]
  end
  subgraph CRATES["workspace crates"]
    NET["carbon_net (reqwest 中间件/下载)"]
    REPOS["carbon_repos (rusqlite 仓储 + 迁移)"]
    PLAT["carbon_platforms (CurseForge/Modrinth/GDLauncher manifest)"]
    PARSE["carbon_parsing (日志) · carbon_compression · carbon_rt_path"]
  end
  EXT["daedalus (git crate: MC 元数据/下载类型) · iridium (可选生产构建)"]
  RENDER -->|"rspc/HTTP/WS"| AX
  MAIN --> autoUpdater
  AX --> MGR --> DOM
  MGR --> INFRA & CRATES & EXT
```

### 源码地图
- 后端进程入口：`crates/carbon_app/src/main.rs`（绑定 `127.0.0.1:4650`（debug）或扫描空闲端口 `get_available_port()`，`#L130-L146`；启动 `start_router`）。
- API：`crates/carbon_app/src/api/{router.rs, instance/, java/, modplatforms/, account.rs, auth.rs, settings.rs, vtask.rs, runtime.rs, metrics.rs, server/}`；`packages/core_module` 暴露 TS 侧 `bindings.d.ts/index.ts`。
- 领域/管理：`crates/carbon_app/src/managers/`（`download.rs`、`instance/`、`minecraft/`、`account/`、`java/`、`metadata/`、`runtime_lifecycle/` 等），`domain/instance/info.rs`。
- 基础设施 crate：`crates/carbon_net`（含 `mirror_tests.rs`、`transfer_tests.rs`）、`crates/carbon_repos`（`repos/active_downloads.rs` 等）、`crates/carbon_platforms`（`modrinth/`、`curseforge/`、`gdlauncher/`）、`crates/carbon_rt_path`。
- 外部依赖：`daedalus = { git = "https://github.com/gorilla-devs/daedalus", rev = "d795a9de27ec6e40dc2ea1b4f956bc72550b60b7" }`（根 `Cargo.toml`）；其下载/元数据内部实现不在本仓库，相关细节标注**未验证**。
- 前端：`packages/ui`（SolidJS/Kobalte，`package.json`）、`apps/desktop/packages/{main,renderer...}`、`apps/desktop/playwright.config.ts` + `vitest*.mjs`。

## 5.2 技术栈与分层
- Rust workspace（edition 2024；`rust-toolchain`；成员 `crates/*`，`exclude = ["crates/iridium"]`），`carbon_app` 依赖 `rspc`（0.3.1）+ `rspc-axum`（0.2.1，ws feature）+ `axum 0.7` + `tokio` + `reqwest 0.13` + `reqwest-middleware/retry` + `rusqlite 0.44 (bundled)` + `openssl (vendored)` + `sentry`；`daedalus` 提供 Minecraft 版本/资产/库类型与合并逻辑。
- 前端：Electron（`@overwolf/ow-electron` 44.11.3，`ow-electron-builder`）、SolidJS + `@kobalte/core` + `@solidjs/testing-library`、Rive 动画、`@sentry/electron`、Playwright e2e + Vitest 单测（`apps/desktop/package.json`、`packages/ui/package.json`）。
- 分层：Electron 壳（窗口/自动更新/系统集成）↔ rspc API（`api/*` 为命令层，mutation/query 宏自动记录耗时与错误链，`api/router.rs` 的 `router!` 宏）↔ `managers/*`（应用服务）↔ `domain/*`（模型/运行逻辑）↔ `carbon_net/carbon_repos/carbon_platforms/carbon_rt_path`（基础设施）↔ daedalus。
- 可观测性：`tracing` + `tracing-appender` 非阻塞写文件，单文件硬上限 `256 MiB`，超出写 `LOG_TRUNCATION_NOTICE`，并清理旧日志保留最近若干份（`crates/carbon_app/src/logger.rs#L4-L98`）；Sentry 在 `main.rs` 初始化并按会话跟踪；`launcher.rs` 定义 core 与 Electron 父进程的 stdout 行协议和 stdin 存活探测（`--exit_with_launcher` 时父进程结束即退出，`launcher.rs`）。

## 5.3 启动全链路
### 时序图
```mermaid
sequenceDiagram
  participant FE as SolidJS 前端
  participant API as rspc API (carbon_app)
  participant ACC as managers/account
  participant RUN as managers/instance/run::prepare_game_owned
  participant MC as run/minecraft::process_minecraft + launch_minecraft
  participant ACC2 as managers/account
  participant P as Java 进程
  FE->>API: instance.run(instance_id)
  API->>RUN: prepare_game / 加实例操作锁
  RUN->>ACC: 取账号 + 刷新 Microsoft token（如需要）
  RUN->>RUN: 计算内存/分辨率、读取 config、准备 setup/恢复/回滚状态
  RUN->>MC: process_minecraft(): 合并 loader 版本 + 计算缺件 + 下载/校验 + 解压 natives + assets
  RUN->>RUN: 执行 pre_launch hook
  RUN->>MC: launch_minecraft(generate_startup_command(...), ownership)
  MC->>P: tokio::process::Command(java, args) stdout/stderr piped
  P-->>RUN: 写 pidfile / 日志轮转 / 监视退出 / post_exit hook / 更新游玩时长
```

1. **账号认证**：`managers/account/`。
   - 设备码：`api.rs` 定义 `DeviceCode`、`poll_ms_auth()`，向 Microsoft `devicecode` 端点发 `client_id`（编译期 `env!("MS_AUTH_CLIENT_ID")`）和 `scope = "XboxLive.signin XboxLive.offline_access profile openid email"`（`managers/account/api.rs#L25-L140`）；`endpoints.rs` 固化 `MS_LOGIN_DEFAULT=https://login.microsoftonline.com`、`XBL_DEFAULT=https://user.auth.xboxlive.com`、`XSTS_DEFAULT=https://xsts.auth.xboxlive.com`、`MC_SERVICES_DEFAULT=https://api.minecraftservices.com` 及各端点函数（`endpoints.rs`）。
   - 授权码 + 回环回调：`oauth_server.rs` 起本地 `TcpListener` 收 `code`，带 `state` CSRF 校验、`ProviderDenied` 处理（注释引用 OAuth 2.0 Loopback Interface Redirection）；`enroll.rs`/`finalize.rs` 编排登录。
   - 离线账号：`FullAccountType::Offline`，`launch` 时 `player_token = "offline"`（`managers/minecraft/minecraft.rs` `generate_startup_command`）。
2. **启动前准备 `managers/instance/run/mod.rs`**：`prepare_game(instance_id)` → `prepare_game_owned(...)`（`run/mod.rs#L372+`）在实例操作锁下读取 `InstanceData` 与配置（`GameVersion::Standard`；自定义版本目前 `bail!("Custom versions are not supported yet")`），计算有效内存（`get_effective_memory`/`check_launch_memory`，`#L219-L275`）、分辨率；处理上次中断遗留的 setup/替换/恢复会话（`setups::retire_replaced`、`recover/recovery` 逻辑，`#L492-L760`），开始时在实例内创建运行日志；随后 `run/minecraft.rs::process_minecraft()`（`managers/instance/run/minecraft.rs#L52+`）：
   - 按 `StandardVersion.modloaders` 分支合并 Forge/NeoForge/Fabric/Quilt 版本信息：`forge::get_version` + `daedalus::modded::merge_partial_version`；`fabric::loader_profile` / `quilt::replace_template` 等（`run/minecraft.rs#L67-L170`）；
   - 计算缺失文件与下载任务（`DownloadOptions::builder().concurrency(...)`），下载/校验库、client、assets 到 `runtime_path` 的共享目录；`extract_natives()`（`managers/minecraft/minecraft.rs#L833+`）合并版本 native 库与 `lwjgl_group`，按 `Os::native_arch` 选分类器，用**原生库缓存 + 硬链接/发布**（`NATIVE_CACHE_LOCKS`、`native_cache_key`、`native_hard_link`、`publish_missing_native`、`extract_native_cache`，`#L833-L1130`）加速多实例复用；
   - `assets.rs` 处理资源索引与对象（实例映射模式或共享 assets 目录）。
3. **参数与启动**：`generate_startup_command()`（`managers/minecraft/minecraft.rs#L514-L723`）链入 `chain_lwjgl_libs_with_base_libs` 生成 libraries 字符串；`ReplacerArgs` 填入 `player_name/player_token/version_name/game_directory/game_assets/library_directory/natives_path/assets_root/assets_index_name/libraries/auth_uuid/auth_access_token/auth_session/user_type="msa"/version_type/user_properties="{}"`；处理 `Argument::Normal` 与按 `is_rule_allowed(rule, java_arch)` 过滤的 `Argument::Ruled`；追加 `-Xmx/-Xms`、logging config 参数、额外 JVM 参数与缓解参数（`push_java_args`），并保留/处理 `extra_java_args` 的引号与 agent 路径（见同文件 `parse_extra_java_args`/`extra_java_args_*` 测试，`#L1229-L1371`）。`launch_minecraft()`（`#L724-L822`）支持 wrapper（Windows 下先转义反斜杠再 `shlex`），对含 access token 的启动命令行用 `<REDACTED>` 脱敏后写入 `tracing::info!`；`tokio::process::Command` 工作目录为 `instance_path.get_data_path()`，stdout/stderr piped，**不设置 `kill_on_drop(true)`**（游戏可脱离启动器会话存活，由 pidfile 供下次启动对账/接管，`#L800-L822`）。
4. **日志/进程生命周期**：`run/mod.rs` 在 `supervise_logs`/`read_pipe`/`process_logs` 中读取 stdout/stderr，结合 `carbon_parsing`（log4j 解析等）写每实例日志与 `/ __gdl_logs__` 会话日志并轮转（`#L775-L845`）；`runtime_lifecycle`（`managers/runtime_lifecycle/temporary_child.rs`）和 `orphan_pid` 负责关闭时临时子进程清理、孤儿/遗留游戏进程识别；`reconcile_running_instances()` 启动时扫描实例 pidfile 与进程表（`managers/instance/mod.rs#L1141-L1150`、`run/mod.rs#L4610-L4790` 的 `reconcile_running_instances_under*`），将仍存活的游戏“接管（adopt）”而非误杀，并继续统计游玩时长（`watch_adopted_instances`、`bank_adopted_playtime`，`run/mod.rs#L2007-L2170`）。

## 5.4 版本/实例模型
- 运行时路径（`crates/carbon_rt_path/src/lib.rs`）：`RuntimePath` 下有 `RootPath`（整合包根）、`LibrariesPath`（`net/minecraft/client/<id>/<id>.jar`、`get_library_path`）、`AssetsPath`（`indexes/`、`virtual/`、`objects/`）、`NativesPath`（`<dir>/<version>`）、`ManagedJavasPath`、`LoggingConfigsPath`、`InstancesPath`、`InstancePath`、`ServersPath`；单个实例 `InstancePath::get_root()` 下 `instance/` 为游戏数据目录（`get_data_path()`），并派生 `resources/mods/config/resourcepacks/texturepacks` 等（`carbon_rt_path/src/lib.rs`）。
- 配置与元数据：每实例 `instance/instance.json`（`InstanceInfo`：`name/icon/date_created/last_played/seconds_played/modpack: Option<ModpackInfo>/game_configuration: GameConfig{version: Option<GameVersion::Standard{release, modloaders: HashSet<ModLoader>}>, global_java_args, extra_java_args, java_override, java_floor, memory, game_resolution}/pre_launch_hook/post_exit_hook/wrapper_command/mod_sources/notes/unknown_keys`，`domain/instance/info.rs`）；实例列表/分组/收藏/排序等缓存于 SQLite（`carbon_repos::repos::instance_repo`，`managers/instance/mod.rs#L1152-L1198` 用 WAL 快照读）；`carbon_app` 与 Electron 之间的应用设置/运行时路径也存于 DB（`managers/settings`）。
- 并发/状态：每实例 `lock_instance(id)` 返回 `InstanceOperationGuard` 串行化操作（`managers/instance/mod.rs#L264`），`hold_root` 等锁阻止目录被移动/删除；`InstanceData.state: run::LaunchState` 管理 Idle/Preparing/Running/Inactive 等（`run/mod.rs#L2424`、`set_launch_state_for_test`）；运行中实例通过 `RunningInstance`/pidfile 表示并由 `running_publication` 向 Electron 推送；`RuntimeActivity`/`runtime_lifecycle` 在退出时按策略等待/终止子进程。

## 5.5 下载子系统
- `DownloadManager`（`managers/download.rs`）：`active_downloads: Mutex<HashSet<String>>` 防同 URL 并发重复；同时查 SQLite 表 `active_downloads`（`find_active_download_by_url/insert_active_download`），**同一 URL 的下载跨重启/失败后可复用同一 `file_id` 与临时文件**（`#L127-L170`）。临时文件位于 `RuntimePath.get_download().join(&handle.id)`，完成后 `tokio::fs::rename(path, target)`（`complete_download`，`#L94-L125`），取消时删除临时文件与 DB 记录（`cancel_download`）。
- 断点续传：以 `OpenOptions::create(true).append(true).read(true)` 打开，`start_loc = metadata.len()`；`init_request` 在有已有字节时加 `Range: bytes={start_loc}-`；解析响应 `content-range: bytes start-end/total`：若服务器返回起点大于本地（异常）则清零重下；若起点小于本地则 `set_len(start)` 截断到服务器起点；无 `content-range` 时清空文件重下（`#L186-L270`）。分块写 `BufWriter`，进度经 `watch::channel` 推送；取消由 `mpsc` channel 触发，写完手动 `flush()` 并先发完成标志再发状态，避免竞态（`#L272-L335`）。
- 重试/校验：`DownloadManager` 本身未内置自动重试或哈希校验（请求失败置 `DownloadStatus::Failed`；调用方/上层 `carbon_net` 与 `daedalus` 负责重试与校验）；在 `managers/instance/run/minecraft.rs` 构造下载时可见为库附加 `carbon_net::Checksum::Sha1`（来自 Forge 的 `checksums`），`process_minecraft` 使用 `DownloadOptions::builder().concurrency(...)`。具体重试次数/镜像域名在 `carbon_net` 与 `daedalus` 内（`daedalus` 不在仓库，**未验证**）；有独立 `mirror_tests.rs`/`transfer_tests.rs` 表明 `carbon_net` 有镜像与传输测试。
- 并发：`DownloadManager` 不设全局并发上限（每次 handle 自 spawn task）；上层通过 `DownloadOptions.concurrency(n)` 控制批量下载并发（如 `run/minecraft.rs`、`world_datapack_changes.rs` 的 `concurrency(1)`、`managers/minecraft/mod.rs` 测试的 `concurrency(10)`）。

## 5.6 Mod 加载器、Mod 与整合包
- 加载器：`managers/minecraft/{forge,neoforge,fabric,quilt}.rs` 均提供 `get_manifest/get_version`；Forge/NeoForge 另有 `execute_processors<'callback>()`（`managers/minecraft/forge.rs`、`neoforge.rs`；processor 输出校验见 `processor_outputs.rs`）；Fabric `loader_profile/replace_template/is_legacy_fabric_game`；Quilt `replace_template`；`run/minecraft.rs` 用 `daedalus::modded::merge_partial_version` 合并进原版 `VersionInfo`，`launch_minecraft`/`generate_startup_command` 据此拼接参数与 classpath。
- 整合包：`crates/carbon_platforms` 解析 Modrinth（`modrinth/{project,version,search,tag,responses,user}.rs`）、CurseForge（`curseforge/{filters,manifest}.rs`）与 GDLauncher 自有 manifest schema（`gdlauncher/manifest/schema/v1.rs`）；流程在 `managers/instance/run/modpack.rs`（3951 行）与 `run/mod.rs`（setup 会话、`.setup` 暂存、`modpack-complete` 标记、替换/回滚）及 `managers/instance/mod.rs`（`check_modrinth_modpack_updates` 等后台检查）；代码里可检到 `modpack::session::dispose`、`modpack-complete`（`run/minecraft.rs#L72-L77`、`run/mod.rs` 多处）。
- Mod 管理：`managers/instance/mods.rs`：`list_mods`、`enable_mod`、`delete_mod(s)`、`disable_mod_retryable`、`delete_mod_retryable`、`install_curseforge_mod`、`install_latest_curseforge_mod`、`install_modrinth_mod`、`install_latest_modrinth_mod`、`find_mod_update`、`update_mod`、`get_mod_icon`；`addon_retry.rs` 对插件文件操作做重试；`managers/metadata/mods.rs` 拉取 Mod 元数据（CurseForge/Modrinth）；`run/modpack.rs` 实现 modpack 安装/更新/修复（mods、configs、overrides、资源包等）。

## 5.7 更新分发与跨平台
- Electron 自动更新：`apps/desktop/packages/main/autoUpdater.ts` 使用 `electron-updater` 的 `autoUpdater`，`setFeedURL({ provider: "generic", url: updateFeedOverride })`、`autoDownload = true`、`autoInstallOnAppQuit = true`、`disableDifferentialDownload = true`、`disableWebInstaller = true`，并支持 `FEReleaseChannel` 频道记忆、系统包安装适配（`systemPackageInstall`）、AppImage 安装（`utils/appImageInstall.ts`）；更新元数据与 `ownedInstallDispatch/ownedNativePreparation` 等辅助。
- 跨平台：Rust 后端启动时从 `stdin` 监听父进程存活（`launcher.rs`）并用 `--exit_with_launcher` 参数；`main.rs` 注释说明 Windows 上 Electron 会用 `TerminateProcess` 杀 core，因此代码同时处理 SIGTERM/SIGINT 与 Windows 终止语义（`#L182-L200`）；macOS universal 构建、Linux（含 `nix/` 打包、Steam Deck 的 vendored openssl）；`apps/desktop/scripts/{build.mjs, linuxSandboxStart.cjs, linuxExecutable.cjs}` 与 `.electron-builder.config.cjs`、`apps/desktop/nsis`/`dmg` 配置。CI `.github/workflows/all_os.yml`（macOS/Windows/Linux 矩阵、`pnpm lint`、测试步骤；注意 lint 步骤 `continue-on-error: true`）。

## 5.8 错误处理、日志/可观测性、测试与 CI
- 错误：`error/{mod,json,request,sentry}.rs`；`FeError` 通过 `rspc` 返回前端并附带 `CauseSegment` 链（`api/router.rs` 宏）；`tracing` 结构化日志 + Sentry；启动失败走 setup/rollback/recovery 状态机并保留旧安装（`run/mod.rs` 中 `Setups/retire_replaced/settle_replacement` 等注释与实现）。
- 日志：`logger.rs`（256 MiB 单文件截断 + 保留数量清理）；`managers/instance/log.rs`（1942 行，实例日志、ANSI 处理 `ansi.rs`）、`carbon_parsing` 日志解析；`api/instance/log_stream.rs` 流式推送给前端；游戏启动命令行对 access token 做 `<REDACTED>`（`managers/minecraft/minecraft.rs`）。
- 测试：Rust 单测密集——`managers/instance/lifecycle_tests.rs` 约 11861 行、`managers/instance/run/staging_test.rs` 约 5585 行，另有各模块内联测试（`#[tokio::test]`、`#[test]`；`run/mod.rs` 自 L2731 起大量测试函数）；`apps/desktop` Playwright e2e（`playwright.config.ts`）+ Vitest 单测（`vitest.config.mjs`、`vitest.dom.config.mjs`）；`packages/ui` `vitest run`。
- CI：`.github/workflows/all_os.yml`（`push` 触发，mac 先 `cargo fmt --check`，`pnpm build`、`pnpm lint`、`Test` 步骤，环境变量 `BASE_API/TEST_BASE_API/MS_AUTH_CLIENT_ID/META_BASE_URL/CURSEFORGE_API_KEY`）；无 GitHub Release/tag 发布流水线证据（release 脚本在 `apps/desktop/scripts` 内，**发布渠道未验证**）。

## 5.9 架构模式、取舍、可复用设计
- 模式：**Electron 壳 + 独立 Rust 核心进程 + rspc 强类型 RPC（自动生成 TS 绑定）**；**SQLite 持久化下载/实例/设置 + WAL 快照读**；**可续传下载 + active_downloads 去重表**；**pidfile + orphan 接管 + 运行时生命周期/活动门**；**setup 会话 + 替换/回滚事务**；**原生库硬链接缓存**。
- 取舍：BUSL 许可证限制直接复用；Rust + Electron + Node 三栈工具链复杂、构建时间长；核心进程与壳之间多一次 IPC；daedalus 外置使元数据/下载逻辑跨仓库；无 GitHub tag/release，版本溯源只能到 commit。
- 可复用：**下载记录持久化（URL→文件 ID）实现跨会话续传与去重**；**pidfile + 启动对账以接管仍运行的旧游戏进程**；**core 通过 stdin 管道感知父进程退出并自清理**；**原生库按架构缓存并硬链接到各实例**；**rspc 宏统一记录 mutation 耗时/错误路径**；**单文件日志硬上限 + 截断提示**。

---

# 6. 横向对比矩阵

| 维度 | HMCL 3.17.3 | Prism Launcher 12.0.0 | Modrinth App 0.25.1 | ATLauncher 3.4.43.1 | GDLauncher Carbon (develop) |
|---|---|---|---|---|---|
| 语言 / 运行时 | Java 17+（推荐 21），JavaFX | C++23 + Qt 6.8+（CI Qt 6.11.2） | Rust（edition 2024）+ Vue 3/TS；Tauri 2 | Java 8 目标，Swing/FlatLaf | Rust（tokio/axum/rspc）+ Electron+SolidJS |
| UI | JavaFX | Qt Widgets | Web (Vue 3 + Tailwind + Vite) | Swing + FlatLaf | Web (SolidJS + Kobalte) in Electron（ow-electron） |
| 许可证 | GPL-3.0-or-later WITH AdditionRef-HMCL | GPL-3.0（含 Apache-2.0 部分） | apps/app 与 app-lib: GPL-3.0-only（monorepo 分包各自许可） | GPL-3.0 | **BUSL-1.1**（非 OSI；Additional Use Grant None；4 年后转 GPLv3） |
| 实例/隔离模型 | 共享 `versions/<id>` + 可选隔离（ALWAYS/MODDED 默认/NEVER）；`inheritsFrom`+`patches` 叠加；`.hmcl/` 实例元数据 | 每实例独立 `<id>/`（`instance.cfg`、`mmc-pack.json`、`patches/`、`minecraft/`、`natives/`、`libraries/`） | SQLite 状态库 + `profiles/` 内容集（content set）+ 共享 `metadata/` + CAS `store/` | 每实例 `<base>/instances/<dir>/` 独立（`instance.json` + 游戏目录），共享 `libraries/assets/runtimes` | 共享 `libraries/assets/natives` + `<instances>/<shortpath>/instance/` 数据、`instance.json`，SQLite 缓存/设置 |
| 配置存储 | `config/{launcher,game,user}-settings.json` + 实例 `.hmcl/config/instance-game-settings.json` | 全局 INI（`LAUNCHER_CONFIGFILE`，兼容 poly/multimc.cfg）+ `instance.cfg` INI | SQLite（sqlx 迁移 60 个）+ `settings/` | `configs/ATLauncher.json`、`accounts.json`、`instance.json` | `instance.json` + SQLite（rusqlite，WAL）+ 设置表 |
| 状态/并发 | 独占 Draft（CAS）+ 不可变 Snapshot；`updateInstanceAsync` 原子提交 | LaunchTask 状态机；LocalPeer 单实例；每实例 `m_launchProcess` | InstallJob 持久状态机（SQLite）、最多 3 并发安装、实例/目标锁、进程互斥、`store.lock` 进程锁 | 全局 `minecraftLaunched` 布尔 → 同时只允许一个游戏实例 | 每实例操作锁；pidfile + 启动对账接管；`runtime_lifecycle`；DB 快照读 |
| 下载并发默认 | `min(4×CPU, 64)`（可手动）；虚拟线程/Semaphore | 6（`NumberOfConcurrentDownloads`） | Minecraft 文件 8；fetch/io/api 三组信号量；安装作业 3 并发 | 8（`concurrentConnections`） | 每次下载独立 task；批量由 `DownloadOptions.concurrency(n)` 指定 |
| 重试 | 每候选 5 次；候选按镜像策略逐个尝试 | 整体失败任务最多重试 2 轮（404 不重试）；429 指数退避（≤60s，最多 4 次，支持 Retry-After） | 每次 fetch 2 attempts；镜像逐个回退；429 全局 API 限流窗口（Retry-After/60s fallback） | `MAX_ATTEMPTS=3`（超时再至多 3 次），每次删文件重下 | 下载管理器不重试；上层/daedalus 负责（**未完全验证**） |
| 校验 | SHA-1 库缓存 + 流式摘要 + 签名 jar 自检（SHA-512/RSA） | MD5/SHA `ChecksumValidator` + `HttpMetaCache` ETag | 流式 SHA-1/SHA-512 + ContentStore 哈希去重（`reused`） | MD5/SHA-1/SHA-256/SHA-512/murmur + ETag 缓存 | 库 SHA-1（`carbon_net::Checksum::Sha1`）；下载器不校验 |
| 断点续传 | 支持（Range + If-Range；ETag/Last-Modified 缓存） | `net/Request` 未见 Range（未实现） | app-lib 未见 Range（未实现）；作业级 pause/resume/retry + ContentStore 恢复 | 不支持（重试先删文件） | 支持（Range + Content-Range 对齐 + DB 持久化下载 ID） |
| 镜像/代理 | CN 区默认 BMCLAPI 优先，可用 `hmcl.bmclapi.override`；内置 HTTP/SOCKS 代理设置并下发 JVM/游戏参数 | `MetaURLOverride`；Qt `QNetworkProxy`（含 SOCKS5） | 镜像回退 `fetch_file_mirrors_in`；reqwest（代理细节未验证） | OkHttp `ProxySelector`（HTTP/SOCKS）+ `getCached` 缓存 | reqwest 中间件（`TransientRetryMiddleware`、缓存中间件、`iridium_client`）；镜像域名在 daedalus/carbon_net（部分未验证） |
| Mod 加载器机制 | 独立 InstallTask（Forge/NeoForge/Fabric/Quilt/LiteLoader/OptiFine/Cleanroom/LegacyFabric）+ 组件补丁 | meta 组件化：`InstallLoaderDialog` 选 uid+version，`ComponentUpdateTask` 解析；无 processor 实现 | `install` 流水线（含 `RunningLoaderProcessors` 阶段）、mrpack/content-management | `InstanceInstaller` + `loaders/*`（Forge processors 等） + 多平台 pack 适配 | `managers/minecraft/{forge,neoforge,fabric,quilt}` + daedalus 合并 + processors 执行 |
| 整合包/Mod 平台 | CurseForge、Modrinth、HMCL、MultiMC、MCBBS、Server pack | Modrinth、CurseForge(Flame)、FTB、ATLauncher、Technic、packwiz、MultiMC 导入 | Modrinth（mrpack/.mrpack、Modrinth 平台）+ 导入器（launcher_type） | CurseForge、Modrinth、FTB、Technic、MultiMC 导入 | Modrinth、CurseForge、GDLauncher 自有 manifest |
| 更新分发 | 自更新（`UpdateChecker` 多频道；`-Dhmcl.update_source.override`；jar 验签；CI 产 jar/exe/sh） | 外部 `PrismUpdater` 进程（macOS Sparkle；多平台包/CI 矩阵） | `tauri-plugin-updater`（`updater_impl.rs`）+ Tauri bundles | 自更新 CDN + `Update` helper 替换 exe/jar | `electron-updater` generic feed + AppImage/系统包适配 |
| 扩展点/插件 | 无通用插件 API；组件/DownloadProvider/ModpackProvider/authlib-injector/helper jars | 无通用插件 API；meta 组件、LaunchStep、ResourceAPI 为源码级扩展点 | 无插件系统；workspace crates + 事件/命令 + Java agent 变换 + TS 绑定生成 | 无插件 API；loader 继承体系 + 多平台枚举 | 无插件系统；rspc API + 独立 crate + 数据库迁移 |
| 平台 | Windows / macOS / Linux（JDK 17+） | Windows / macOS / Linux（x86_64 + arm64，Linux-aarch64） | Windows / macOS / Linux（Tauri 各平台 bundle；具体矩阵未逐一验证） | Windows / macOS / Linux（Java 8 兼容） | Windows / macOS(universal) / Linux（含 Nix、Steam Deck 适配；无 tag release） |
| 测试/CI 强度 | 中高：Gradle + 约 94 个 java 测试文件；xvfb CI | 高：Qt Test 23 个测试源 + clang-tidy/codeql + 多平台构建 | 高：app-lib Rust 单测 83 处 + nextest/clippy；前端仅类型检查 | 中：22 个测试/支撑 java 文件含 AssertJ Swing UI；TESTING.md；Gradle CI | 很高：超长 Rust 生命周期/暂存测试 + Playwright + Vitest；`all_os.yml` |
| 架构范式关键词 | 无头核心 + Task 图 + 事务 Draft/Snapshot | 元数据组件 + LaunchStep 流水线 + NewLaunch 引导器 | 持久化 InstallJob + CAS ContentStore + Java agent 沙箱 | 大 Service + DownloadPool + pack 适配器 | 独立 Rust 核心 + rspc + 可续传下载 + 进程对账 |

---

# 7. 最值得借鉴的 12 条架构设计（面向松光启动器：Avalonia 宿主 + Web UI + .NET 10 服务层，win-x64）

> 松光现状约束（来自仓库 `AGENTS.md`）：Avalonia 12 只做 WebView2 宿主；`ui/` 纯 Web 前端；C# `LocalApiService`（HttpListener，127.0.0.1:48123）；.NET 10；仅 win-x64 交付；`LocalApiService*.cs` 单文件 ≤ 600 行、partial class 拆域。以下建议均取其机制，不强搬其技术栈。

1. **把“安装/更新”升级为可恢复的作业状态机（学 Modrinth App）**
   - 证据：[Modrinth install/model.rs](https://github.com/modrinth/code/blob/40db6f53103793ff08b8b725e09094a7091bba91/packages/app-lib/src/install/model.rs) 的 `InstallJobKind/InstallJobStatus/InstallPhaseId/InstallErrorView/InstallRollbackState`；[runner.rs](https://github.com/modrinth/code/blob/40db6f53103793ff08b8b725e09094a7091bba91/packages/app-lib/src/install/runner.rs#L544-L640) 的准入、目标预留、SQLite 落盘与事件。
   - 落到松光：定义 `InstallJob`（Id、Kind、Phase、Progress、TargetInstanceId、RollbackState、ErrorContext）持久化到 JSON/SQLite；`LocalApiService` 暴露 `POST /api/install-jobs/{id}/pause|resume|retry|cancel` 与 SSE/WebSocket 进度；安装器每个阶段（解析清单→下载→解压→加载器→收尾）可取消且可重放；启动前遇到未完成回滚的实例拒绝启动并引导“恢复”。

2. **内容寻址存储 + 分桶锁 + 暂存/恢复，取代“每个实例一份重复库/Mod”（学 Modrinth App，次选 HMCl 缓存）**
   - 证据：[content_store/store.rs](https://github.com/modrinth/code/blob/40db6f53103793ff08b8b725e09094a7091bba91/packages/app-lib/src/state/content_store/store.rs)（`root/staging/profiles`、`download_locks/publish_locks` 各 64 锁、`files_lock`、`runtime_cache_lock`、`lock_process`）；[util/fetch.rs](https://github.com/modrinth/code/blob/40db6f53103793ff08b8b725e09094a7091bba91/packages/app-lib/src/util/fetch.rs#L494-L604) 流式哈希。
   - 落到松光：先做库/资源/Mod 文件的“哈希寻址缓存目录 + 索引表”，临时文件写完校验后原子 `rename` 发布；同哈希文件跨实例硬链接或复制引用；并发发布用分片锁；为缓存写 `index.json`（HMCL 的做法）或 SQLite 表，启动前校验不通过就重下。

3. **下载候选链：按地区/配置重排 + 每候选独立重试与超时 + Range 续传（学 HMCL，续传补学 Carbon）**
   - 证据：[HMCLDownloadProvider.java](https://github.com/HMCL-dev/HMCL/blob/b81196481bdbc4d1efe5c7dcb5fe5ab0dc35d6ce/HMCL/src/main/java/org/jackhuang/hmcl/download/HMCLDownloadProvider.java)（CN 地区 BMCLAPI 优先）；[FetchTask.java](https://github.com/HMCL-dev/HMCL/blob/b81196481bdbc4d1efe5c7dcb5fe5ab0dc35d6ce/HMCLCore/src/main/java/org/jackhuang/hmcl/task/FetchTask.java#L85-L121)（5 次重试、Range/If-Range、416 处理）；[GDLauncher download.rs](https://github.com/gorilla-devs/GDLauncher-Carbon/blob/68a3c6c5d7661e63a775dc06910c091ac05c2c17/crates/carbon_app/src/managers/download.rs#L127-L340)（按 Content-Range 对齐本地长度、DB 持久化文件 ID）。
   - 落到松光：实现统一 `DownloadCandidate[]`（URL、优先级、超时、重试次数）；对官方/Minecraft 资源默认走 Mojang，国内网络/用户设置可切 BMCLAPI 镜像；大文件用 `Range` + `If-Range`/ETag 续传并处理 200/206/416；失败错误聚合（保留每个候选的错误摘要）便于用户可解释提示。

4. **把“镜像/代理/超时/并发”集中为网络传输配置，而非散落各下载器（学 Prism + ATL + Modrinth）**
   - 证据：Prism `Application.cpp#L664-L665`（并发 6、重试 2）与 `#L742-L746` 代理设置；ATL `Settings.concurrentConnections=8、connectionTimeout=60、proxy*`；Modrinth `util/fetch.rs` 的全局 API 限流与 `Retry-After` 解析（`#L196-L336`）。
   - 落到松光：`NetworkOptions { MaxConcurrentDownloads, RetryLimit, ConnectTimeout, ReadTimeout, ProxyMode/ProxyAddress, MirrorPreference, ApiRateLimit }` 作为设置页单一来源；下载器全部经由统一 `DownloadClient`（.NET `HttpClient` + `SocketsHttpHandler` + `Polly` 或自研重试）；对 429 读取 `Retry-After` 做全局退避，避免多点重试风暴。

5. **事务式实例元数据：独占 Draft → 不可变 Snapshot（学 HMCL 3.17）**
   - 证据：[DefaultGameRepositoryDraft.java](https://github.com/HMCL-dev/HMCL/blob/b81196481bdbc4d1efe5c7dcb5fe5ab0dc35d6ce/HMCLCore/src/main/java/org/jackhuang/hmcl/game/DefaultGameRepositoryDraft.java)（内存暂存 manifest/主 jar/删除/重命名，commit 一次落地、失败 abort）；[DefaultGameRepository.java](https://github.com/HMCL-dev/HMCL/blob/b81196481bdbc4d1efe5c7dcb5fe5ab0dc35d6ce/HMCLCore/src/main/java/org/jackhuang/hmcl/game/DefaultGameRepository.java#L513-L523)（`activeDraft` CAS）。
   - 落到松光：松光的 `dev/PineglowLauncher` 已有 `LocalApiService` 拆分与版本/实例服务；建议为“创建/改版本/装加载器/装整合包”引入 `InstanceRepository.BeginDraft()`，所有写入在 draft 内完成并 `Commit()` 发布新快照；`ConcurrentDictionary`/不可变集合承载读取；失败自动回滚备份并保留用户存档等“非托管目录”。

6. **把启动做成一串可观测、可中止、可扩展的步骤（学 Prism LaunchStep + LaunchTask）**
   - 证据：[MinecraftInstance.cpp#L1154-L1284](https://github.com/PrismLauncher/PrismLauncher/blob/9e44e925e7c8b16e2935de3e6878483afef8b032/launcher/minecraft/MinecraftInstance.cpp#L1154-L1284) 的步骤序列；[LaunchTask.cpp](https://github.com/PrismLauncher/PrismLauncher/blob/9e44e925e7c8b16e2935de3e6878483afef8b032/launcher/launch/LaunchTask.cpp#L74-L180) 状态机与脱敏。
   - 落到松光：在 C# 服务层定义 `ILaunchStep`（Name、ExecuteAsync(ctx)、CanAbort、Progress）与 `LaunchPipeline`：`CheckInstance → PrepareFolders → LoadMeta → EnsureJava → PreLaunch → EnsureAccount → EnsureAssets/Libraries → ExtractNatives → ApplyGameOptions → Spawn → Monitor/PostExit`。每一步发 `launch_step` 事件给 Web UI（步骤名/进度/耗时），失败时定位到具体步骤并给出修复动作；安装与启动共用同一套事件模型。

7. **用独立引导器/注入点集中处理 JVM 参数、Natives 与 QuickPlay（学 Prism NewLaunch + Modrinth agent，但对松光不必上 Java agent）**
   - 证据：Prism [EntryPoint.java](https://github.com/PrismLauncher/PrismLauncher/blob/9e44e925e7c8b16e2935de3e6878483afef8b032/libraries/launcher/org/prismlauncher/EntryPoint.java)、[StandardLauncher.java](https://github.com/PrismLauncher/PrismLauncher/blob/9e44e925e7c8b16e2935de3e6878483afef8b032/libraries/launcher/org/prismlauncher/launcher/impl/StandardLauncher.java)；Modrinth [launcher/mod.rs#L1220-L1384](https://github.com/modrinth/code/blob/40db6f53103793ff08b8b725e09094a7091bba91/packages/app-lib/src/launcher/mod.rs#L1220-L1384)。
   - 落到松光：在服务层用纯 .NET 生成参数（`ProcessStartInfo.ArgumentList` 逐参避免转义/命令过长问题），把“变量表 + 规则求值（OS/Arch/features）+ 可选参数 + 用户覆盖”做成 `MinecraftArgumentBuilder`；用官方 launcher 的 `arguments.jvm/game` 规则，同时兼容旧版 `minecraftArguments`；可按需实现一个极小的 Java 引导 jar 处理 legacy 兼容，但首版优先纯参数直启以降低复杂度。

8. **下载前/启动前自修复运行时（学 Modrinth `repair_runtime_files` + ATL `prepareForLaunch` 校验复核）**
   - 证据：Modrinth [launcher/mod.rs#L1154-L1174](https://github.com/modrinth/code/blob/40db6f53103793ff08b8b725e09094a7091bba91/packages/app-lib/src/launcher/mod.rs#L1154-L1174)（缺失 runtime / 过期 assets index → 自动修复后再启动）；ATL `Instance.prepareForLaunch`（每个下载完成后再 `needToDownload()` 复核，失败中止，`Instance.java#L489-L503`）。
   - 落到松光：启动前扫描关键运行文件（client jar、libraries 清单、assets index、natives 目录）；只补缺/补坏，不全量重下；修复失败给出明确“可一键重装运行时”的错误；对 assets 索引做版本戳，避免每次启动全量哈希。

9. **整合包更新做“三方哈希对比”，保护用户改动（学 HMCL ModpackInstallTask）**
   - 证据：[ModpackInstallTask.java](https://github.com/HMCL-dev/HMCL/blob/b81196481bdbc4d1efe5c7dcb5fe5ab0dc35d6ce/HMCLCore/src/main/java/org/jackhuang/hmcl/modpack/ModpackInstallTask.java)（旧 `modpack.cfg` 哈希 vs 当前文件：用户改过则不覆盖；用户删过则保留缺失；新包有旧包无则写入；旧包有而新包无则删除）。
   - 落到松光：安装/更新整合包时记录受管文件清单（相对路径+SHA-256），更新时逐文件三方判断；对用户新增文件不触碰；更新前备份受管文件以支持回滚；将“用户修改冲突”列成可选择的冲突解决步骤，而不是静默覆盖。

10. **支持“平台适配器 + 统一包模型”，首期优先级建议 Modrinth/CurseForge/本地 mrpack+HMCL 包（学 ATL loaders 继承体系 + Prism ResourceAPI）**
    - 证据：Prism [ResourceAPI.h](https://github.com/PrismLauncher/PrismLauncher/blob/9e44e925e7c8b16e2935de3e6878483afef8b032/launcher/modplatform/ResourceAPI.h)；ATL [InstanceInstaller.java](https://github.com/ATLauncher/ATLauncher/blob/fea28a18d7d920b51848aef1fd59bd1404a17f8f/src/main/java/com/atlauncher/workers/InstanceInstaller.java) 多 `generatePackVersionFrom*` 归一。
    - 落到松光：定义 `IPackProvider`（探测→解析→转换为内部 `PackManifest`→下载计划），加载器安装器 `IModLoaderInstaller`（Forge/NeoForge/Fabric/Quilt/OptiFine 等）返回统一的 `Patch` 追加到版本 JSON；启动参数与 classpath 只消费统一模型，避免平台差异渗入启动层。

11. **进程生命周期与日志脱敏：子进程可脱离、可对账、令牌永不落日志（学 Carbon pidfile/orphan 对账 + Modrinth/Prism 脱敏）**
    - 证据：GD [managers/instance/run/mod.rs#L1066-L1135](https://github.com/gorilla-devs/GDLauncher-Carbon/blob/68a3c6c5d7661e63a775dc06910c091ac05c2c17/crates/carbon_app/src/managers/instance/run/mod.rs#L1066-L1135) 与 [managers/minecraft/minecraft.rs#L751-L822](https://github.com/gorilla-devs/GDLauncher-Carbon/blob/68a3c6c5d7661e63a775dc06910c091ac05c2c17/crates/carbon_app/src/managers/minecraft/minecraft.rs#L751-L822)（`<REDACTED>`，不设 kill_on_drop，pidfile 接管）；Modrinth [state/process.rs](https://github.com/modrinth/code/blob/40db6f53103793ff08b8b725e09094a7091bba91/packages/app-lib/src/state/process.rs)（50k 行日志环）；Prism `LaunchTask::setCensorFilter`（[LaunchTask.cpp](https://github.com/PrismLauncher/PrismLauncher/blob/9e44e925e7c8b16e2935de3e6878483afef8b032/launcher/launch/LaunchTask.cpp#L134-L148)）。
    - 落到松光：游戏进程登记 `pid + startTime + instanceId` 到 `running.json`；WebView/宿主异常退出后重启能识别并接管仍在运行的游戏（展示“运行中”状态、允许停止/继续）；stderr/stdout 进入环形缓冲 + 按实例滚动日志文件；所有日志/错误上报前用 `SensitiveString` 替换 access_token/uuid？uuid 可保留，但 access_token、refresh_token、session 必须掩码；启动命令行在日志中脱敏；为游戏日志设置单文件大小上限（参考 Carbon 256MiB 截断）。

12. **用“单一状态源 + 强类型事件 + 版本化迁移”连接 Web UI 与 C# 服务（学 Modrinth SQLite/TS 绑定 + Carbon rspc 宏，松光已有 HTTP/SSE 基础）**
    - 证据：Modrinth `state/db.rs`（WAL + `sqlx::migrate!()` + 60 个迁移）与 `apps/app` 前端事件；Carbon [api/router.rs](https://github.com/gorilla-devs/GDLauncher-Carbon/blob/68a3c6c5d7661e63a775dc06910c091ac05c2c17/crates/carbon_app/src/api/router.rs)（统一 mutation 耗时/错误链记录）+ `packages/core_module/bindings.d.ts`。
    - 落到松光：把“实例列表、安装作业、下载进度、运行进程、设置”统一为服务层状态；`LocalApiService` 输出带 `schemaVersion` 的 DTO 与事件（SSE 或 WebSocket 均可，现有 127.0.0.1:48123 上可先加 SSE）；事件类型与前端 `ui/` 消费处做契约测试；配置用带 `version` 字段的 JSON 并在启动时迁移（参考 HMCL `LegacyConfigMigrator`/`SettingsManager` 的迁移回执），避免升级后用户配置丢失。

---

# 附录 A：证据边界与未验证项

- **范围边界**：以上基于 5 个仓库的静态源码阅读；没有运行任何启动器或真实下载（本机也没有启动游戏），所以“运行期行为/性能”均属源码推断。
- **HMCL**：`AdditionRef-HMCL` 的完整条款文本未在仓库检索到（源码头 SPDX 引用，根 `LICENSE` 仅 GPLv3 正文），**具体附加义务未验证**；`HMCL/src/main/java` 之外的 UI 具体页面实现未逐页阅读；`HMCLCore` 的 `Task` 内部线程调度细节仅按入口与关键类阅读；测试文件数为按目录 `*.java` 统计（非 `@Test` 数量）。
- **Prism Launcher**：Forge/NeoForge 的 installer processors 在启动器源码中未检出，推断由 `meta.prismlauncher.org` 服务端预先生成组件/补丁——**服务端实现不在仓库，未验证**；`net/Request.cpp` 未读到 Range 续传（只确认该文件无 Range 逻辑，未排除其他路径）；`LaunchProfile` 规则求值逐行细节未全部展开；`libraries/launcher` 的 `LegacyProxy` 旧版路径只确认入口与调用，未逐行审阅。
- **Modrinth App**：monorepo 中 `apps/labrinth`（服务端）与 `meta-generator` 未在本任务范围内拆解；加载器安装（Forge/NeoForge/Fabric/Quilt）在 `download.rs`/`api/pack/*` 的逐行实现只做了入口与关键流程确认，**各加载器细节未逐一验证**；`sisu` 设备令牌/登录的远端协议细节仅按源码常量与调用链描述；`modrinth-sandbox` 在各 OS 的底层沙箱实现（Linux/macOS/Windows 支持矩阵与系统调用）未逐项验证；`util/fetch.rs` 未检出 Range 头仅代表 `packages/app-lib/src` 全文 grep 结果（`header::RANGE|"Range"|"range"|bytes=` 无命中）。
- **ATLauncher**：`data/Instance.java`、`workers/InstanceInstaller.java` 体量巨大（各约 3k-3.7k 行），本次审阅的是流程主线与关键分支，未逐行读完全部边界处理；`launcher.legacy` 启动路径（`LegacyMCLauncher`、`Java4ShellArguments`）只确认调用与用途，未逐行验证；UI 层 `gui/**` 仅确认技术栈与入口，未做交互级阅读。
- **GDLauncher Carbon**：许可证 BUSL-1.1 非开源（已核对 `LICENSE` 文本与 `package.json`）；`daedalus` crate 为外部 git 依赖（rev `d795a9de…`），其下载重试/镜像/元数据逻辑**未在本仓库验证**；`apps/desktop` Electron 主进程大部分代码（窗口、系统包、更新 provider 的完整实现）未逐行阅读；**无 GitHub tag/release**，无法给出官方“最新稳定版本”；`crates/carbon_app/src/managers/instance/mod.rs`、`run/mod.rs`、`run/modpack.rs`、测试文件合计数万行，仅按入口、关键状态机与注释主线阅读，未逐行覆盖。
- **横向结论**：`downloader` 的“下载并发默认值”是源码常量/设置默认；实际并发还受网络、任务批大小与运行时调度影响，未做实测。
