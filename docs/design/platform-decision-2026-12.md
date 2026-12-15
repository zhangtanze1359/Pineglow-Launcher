# 平台与方向决策书 · 2026-12（T-90）

> 状态：**决策建议，供 L0 / 用户裁决**。只写决策依据与推荐，不排期、不改代码、不改版本号与发布说明。
> 撰写基线：`main@26b5156`（v1.3.0 已发布），2026-12-15，L1 产品/路线。
> 代码事实均经磁盘核对并注出处；不确定项标「**待核实**」。估期是量级估计（人周，含测试与真机验收），不是排期承诺。

## ① 跨平台（Linux / macOS）

### 1.1 现状（代码事实）

| 层 | 现状 | 出处 |
|---|---|---|
| 壳 | Avalonia 12.0.5 + `Avalonia.Controls.WebView` 12.0.1（`NativeWebView`），`net10.0` WinExe、x64；Windows 专属钩子：`WindowsWebView2EnvironmentRequestedEventArgs`（调试端口）、平台句柄自定义标题栏、`app.manifest`/`app.ico` | `Pineglow.Launcher.csproj:67-72`、`WebShellWindow.axaml(.cs)` |
| 渲染 | Windows 走 WebView2（Evergreen 运行时）；**`Avalonia.Controls.WebView` 12.0.1 在 Linux/macOS 的后端覆盖（WebKitGTK / WKWebView）未在本仓库验证过**——壳已用抽象控件而非裸 WebView2 API，这是有利条件，但非 Windows 后端是否可用、成熟度如何：**待核实**（需 spike） | 同上；CI 三平台矩阵只证明编译，不证明能跑（AGENTS.md 口径） |
| UI | 纯 Web 前端（`ui/`，零构建），静态资源嵌入程序集按指纹解包，经 loopback HttpListener（127.0.0.1）与 C# 服务层通信——**UI 与 API 层本身跨平台中性** | csproj EmbeddedResource、`LocalApiService` |
| 服务层 Windows 依赖 | `JavaLocator`（注册表探测）、`LaunchCommand`（javaw/类路径分隔符/`.bat` 导出）、`PathSafetyGuard.PathsEqual` 与 `FileRecoveryService.IsPathInside` 恒 `OrdinalIgnoreCase`（POSIX 缺口，AGENTS 已登记）、无 `trustedGameDirectory` 时缺跨平台重解析点链检查、窗口 chrome 的平台句柄调用 | 各服务文件、AGENTS.md「平台支持与已知缺口」 |
| 已跨平台的部分 | `SecretStore` 双后端（Windows 凭据管理器 / 非 Windows secrets.json）；`UpdateService` 替换脚本已有 POSIX 分支（`.bat` vs `nohup` shell）；HttpListener、文件选择桥（Avalonia StorageProvider）跨平台 | `SecretStore.cs:18,102`、`UpdateService.cs:604-712` |
| 打包 | 单文件自包含 **仅 win-x64**；原生库（SkiaSharp/HarfBuzzSharp/ANGLE）随单文件自解压（R01 实测坑已修）；发布链 = tag → release.yml → CDN 版本目录 + Gitee update.json | csproj R01 注释、AGENTS.md |
| 测试 | CI 三平台矩阵，但 **macOS 不跑测试**（Avalonia WinExe 在 testhost 下 `FileNotFoundException`，宿主依赖问题未解）；ubuntu 有平台语义差异用例（`FileShare.None`，T-48 已平台感知）；基线数字只在隔离工作树有效 | AGENTS.md、board T-48 |
| 游戏侧 | Minecraft Java 本身跨平台；官方清单按 OS 分发 natives——**本下载器是否已按 OS 取 natives：待核实**（`MinecraftDownloader` 未逐行核） | — |

### 1.2 需要改的面与估期（量级估计）

| 面 | 工作 | 估期 |
|---|---|---|
| 渲染后端验证（前置 spike） | 核实 `Avalonia.Controls.WebView` 12.0.1 非 Windows 后端；Linux 装 WebKitGTK 跑通壳 + 本地 API + 文件选择桥；macOS 跑通 WKWebView（若支持） | 1–2 人周（**结论可能是否定的**，spike 失败则后续全部作废） |
| 宿主 | 平台句柄/标题栏 chrome 分平台；`app.manifest`/ico 条件化；WebView2 环境钩子隔离；macOS testhost 加载问题修复（否则无测试保障） | 2–3 人周 |
| 服务层 POSIX | 注册表探测改路径/环境变量；类路径分隔符与 javaw 分支；两处 `OrdinalIgnoreCase` 缺口 + 重解析点链检查补齐（安全面，不能只标「非交付平台」）；`.bat` 导出改平台感知 | 2–3 人周 |
| 打包与分发 | Linux：AppImage/deb + WebKitGTK 系统依赖声明；macOS：.app bundle + 签名/公证（需 Apple 开发者账号，年费与流程成本）+ x64/arm64 双架构；发布链按 OS 分资产、update.json/manifest 分平台 | 3–4 人周（macOS 签名公证另计外部等待） |
| 测试与验收 | 三平台真机验收矩阵（现有 1797 C# + 665 前端用例的平台语义审计）；CI 门槛扩平台（不改现有通过条件，只增）；每版发布回归成本 ×3 | 2–3 人周首版，此后**每版持续 +30–50% 回归成本** |
| 更新链 | 分平台资产与清单、替换脚本 POSIX 分支真机验证、Gitee/CDN 目录结构扩展 | 1–2 人周 |

**合计首版约 11–17 人周**（不含 macOS 签名外部等待与 spike 失败风险），且此后每个版本的发布回归成本永久上升。

### 1.3 推荐：**短期不做；满足触发条件后分阶段**

- **不做理由**：交付平台 win-x64 是当前用户盘与全部真机证据的基础；差异化（AI 崩溃诊断、Mod 二分）与平台无关，跨平台不增强差异化；渲染后端非 Windows 覆盖未验证（最大不确定性在第一步）；macOS 测试宿主问题未解意味着「能编译不能验收」；两处 POSIX 安全缺口在成为交付平台前必须真修而非标注；首版 11–17 人周 + 永久回归税，机会成本高于 v1.4 候选功能。
- **分阶段路径（若触发）**：P0 spike（1–2 人周，验证渲染后端，否定即止损）→ P1 Linux beta（WebKitGTK 依赖可接受的前提下，服务层 POSIX + 打包 + 测试，约 7–10 人周）→ P2 macOS 再评估（签名公证成本 + testhost 修复后才谈）。**不建议三平台齐发**。
- **触发条件（建议写进 roadmap 复评项）**：Linux 用户诉求形成规模（issue/社区量化）；或有社区贡献者承担 POSIX 面；且 spike 证实渲染后端可用。满足前维持「只支持 Windows x64」口径（README/发布说明守卫 T-13 继续生效）。

## ② 插件扩展体系

### 2.1 冲突与依据

- **与单文件零构建发行直接冲突**：UI 是嵌入程序集的静态资源（csproj R01），无运行时模块加载面；引入插件 = 新增「外部代码进入进程」的加载、隔离、版本兼容三层机制，单文件「下载即用、无依赖」的产品承诺被破坏（插件依赖谁装、坏了谁修）。
- **安全面放大**：本地 API 虽仅 loopback，但插件一旦可执行即等价拿到全部 104+ 路由能力（账号、凭据引用、文件写、启动链）。AI endpoint 的教训（发布安全模式只放行 2 个精确 allowlist，其余「能建不能发」）说明：**开放输入面的安全评审成本远高于功能本身**。插件需要签名、沙箱、权限模型、审计——每一项都是独立工程。
- **维护成本**：API 契约一旦对外承诺即成公共接口，每次路由重构（如 T-30 多宿主隔离那类拆静态）都要背兼容包袱；当前测试体系（1797+665）没有插件兼容矩阵的位置。
- **个性化诉求已有出口**：主题工作室（v1.2.0，8 语义色 + 背景图 + 冷启恢复）覆盖了外观个性化；功能开关类诉求可用内置设置满足，不需要插件机制。

### 2.2 结论：**不做**（维持长远观察项）

- 不排期、不预留接口承诺；`docs/features.md` 遗留事项保持「长远，非当前」。
- **替代路径**：个性化 → 主题工作室扩展（亮暗对、字体等走既有 token 白名单机制）；自动化 → 已有导出启动脚本（离线）与 API 本身（loopback，高级用户可自行脚本调用，不构成公共契约）。
- **复评触发条件**：出现明确的高频第三方集成诉求且内置设置无法承载；届时先做「只读、签名、无文件写权限」的最小 UI 扩展面并单独安全评审，而不是通用插件运行时。

## ③ 共享实例协作

### 3.1 依据

- **超出产品定位**：松光是**单机本地启动器**（loopback API、本地 config/存档、无服务端）。实时协作需要：中心服务、账号体系扩展、实例/存档同步协议、冲突解决（两人同时改同一实例的 mods/config）、存档隐私与权限——每一项都是新产品线的工作量，且与「启动器」心智无关。
- **存档协作的风险不对称**：Minecraft 存档是二进制大文件，并发写冲突没有可接受的自动合并语义；做「协作」等于承诺数据安全，而当前连单机备份的四态/取消/协调门都是 v1.1.0 才补齐的。
- **离线分享场景已被覆盖**：`.mcm` 导出/导入（v1.1.0，含 mods/config/resourcepacks/shaderpacks/saves）已满足「把实例给朋友/换机迁移」的真实诉求；整合包在线安装覆盖「一起玩同一包」的诉求。

### 3.2 结论：**不做**

- 不排期。对外口径：分享用 `.mcm` 导出/导入，同玩用整合包在线安装。
- **若未来确有诉求**：评估「只读实例快照分享」（导出物 + 版本戳，单向、无同步协议），而不是双向实时协作；该方向也须先回答隐私与托管成本，再谈立项。

## ④ 汇总

| 方向 | 推荐 | 一句话依据 |
|---|---|---|
| 跨平台 | **短期不做，触发后分阶段**（spike → Linux → macOS 再评估） | 首版 11–17 人周 + 永久回归税，渲染后端未验证，不增强差异化 |
| 插件扩展体系 | **不做** | 与单文件零构建冲突，安全/兼容成本远超收益，个性化已有主题工作室出口 |
| 共享实例协作 | **不做** | 超出单机启动器定位，`.mcm` 导出/导入已覆盖离线分享真实诉求 |

> 三项均为建议，裁决权在 L0 / 用户；本文不构成排期承诺，也不改变 v1.3.0 已发布口径（只支持 Windows x64）。
