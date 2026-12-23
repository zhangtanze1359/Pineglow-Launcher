# Pineglow Launcher · 松光启动器

**把 Minecraft 的版本、实例和资源，放在一个顺手的地方。**

**当前版本：v1.6.4** · 默认直接进入 v2 界面，`PINEGLOW_UI` 环境变量不再需要；旧版四层 CSS 与 v1 入口已退役。本版把数据目录迁到 `%APPDATA%\PineglowLauncher`（旧 `MCMiniLauncher` 保留可回滚），新增设置页「存储与清理」（预览 + 二次确认，只清启动器自有产物），并修复简介中文化、列表点击位置、实例侧栏「+」三处界面问题；保留模组离线词典、启动前资源完整性校验与「修复游戏文件」、Java 主版本强校验与可选百度在线翻译。

松光启动器是一款开源 Minecraft 启动器，面向希望方便地安装游戏、管理多个实例和整理内容的玩家。无论是启动原版、配置模组环境，还是为不同玩法保留独立的游戏目录，都可以从这里开始。

[下载与版本](https://github.com/zhangtanze1359/Pineglow-Launcher/releases) · [反馈问题](https://github.com/zhangtanze1359/Pineglow-Launcher/issues) · [许可证](./LICENSE)

## 你可以用它做什么

- **管理账号**：使用离线账号、微软账号或 Authlib 第三方皮肤站账号。
- **安装游戏与加载器**：安装、校验和修复官方版本，并配置 Forge、Fabric、NeoForge、Quilt 或 OptiFine；启动前自动检查资源（assets）完整性，缺失时可在实例页直接点击「修复游戏文件」带进度补全。
- **整理不同玩法**：使用独立实例管理游戏目录、Java 设置和模组，查看真实游玩历史与最近动态；支持导入 Modrinth 整合包。
- **寻找和管理内容**：浏览 Modrinth 内容（内置离线词典，默认中文显示名称与简介，支持「中文/原文」切换与可选百度翻译在线引擎），管理资源包、光影和存档，收藏服务器并查看状态。
- **处理运行环境**：检测或安装 Java，启动前强校验 Java 主版本兼容性并在实例页展示实际使用的 Java 版本与路径；调整内存设置，通过日志、崩溃分析和诊断包排查问题。

下载、登录和在线内容依赖相应的网络与第三方服务；具体可用性请以所使用的版本和服务状态为准。

## v1.6.4 界面修复

- **简介不再裸露英文**：标题命中不等于简介已翻译；标题中文但简介未译时标「简介暂无中文」，详情提供「展开原文」与机翻入口。
- **列表点击不跳回顶部**：内容、模组、皮肤、存档、服务器列表点击/展开原文原地更新；必须重建时恢复 scrollTop/scrollLeft，不调用 `scrollIntoView` 破坏阅读位置。
- **实例侧栏「+」可用**：新建实例带空名/重名 400 中文校验，成功后选中新实例；「导入整合包」入口暂时 disabled 并标注即将支持。

## 开始使用

1. 前往 [Releases](https://github.com/zhangtanze1359/Pineglow-Launcher/releases)，查看版本说明并下载适合的 Windows x64 附件。
2. 启动程序，按界面提示添加账号、选择或安装游戏版本，再配置 Java 和内存。
3. 选择实例并启动游戏。启动前会自动核对资源文件完整性与 Java 主版本；如检测到资源缺失，可直接在实例页点击「修复游戏文件」补全。使用微软账号时，需要相应的 Minecraft 使用资格。

Windows 运行界面需要 WebView2 Runtime；如果系统尚未安装，请先安装。发布附件与所需文件以对应 Release 的说明和实际内容为准。

## 从源码构建

项目使用 .NET 10、Avalonia 和 HTML/CSS/JavaScript。需要安装 .NET 10 SDK；以下命令在仓库根目录运行：

```powershell
dotnet build dev/PineglowLauncher/Pineglow.Launcher.csproj -c Release
```

发布工作流的目标为 Windows x64。项目包含跨平台框架，但目前不将 Linux 和 macOS 视为已验证的正式支持平台。

### 平台支持范围（如实说明）

| 平台 | 状态 | 具体含义 |
|---|---|---|
| **Windows x64** | **正式支持** | 唯一发布目标。单文件 EXE + 更新清单 + 冷启动验证都在这条链上实跑。运行界面需要 WebView2 Runtime。 |
| Linux x64 | 仅构建验证 | CI 会编译 `linux-x64` 并跑前端测试，但**不保证能运行**。桌面宿主依赖 Win32 P/Invoke（窗口控制、进程管理）与 WebView2，Linux 上缺失这些能力，没有可用的边界替代。 |
| macOS x64 | 仅构建验证 | 同上。且 CI 的 `Run tests` 步骤刻意跳过 macOS（Avalonia WinExe 主项目在 testhost 下无法加载 `Pineglow.Launcher.dll`，属测试宿主依赖解析问题，非测试逻辑失败）。 |

**不要把"三平台 CI 通过"读成"三平台可用"。** CI 的三平台矩阵只保证**能编译**，Linux/macOS 不跑桌面宿主的真实链路。若需要在 Linux/macOS 上运行，需要先替换窗口宿主与 P/Invoke 层，这是独立的工作量，当前不在 v1.1.0 范围内。

### 运行环境要求（正式附件）

| 项 | 要求 | 说明 |
| --- | --- | --- |
| 操作系统 | Windows x64 | 正式附件只发布 `win-x64`；本轮验收环境为 Windows 11 x64 |
| WebView2 Runtime | **必需** | 界面由 WebView2 承载。Windows 11 与装有新版 Edge 的 Windows 10 通常已具备；缺失时需安装 Evergreen Runtime，否则启动会弹出安装指引并记录到 `%LOCALAPPDATA%\PineglowLauncher\logs\startup-error.log`。用户数据目录固定为 `%LOCALAPPDATA%\PineglowLauncher\WebView2`（缺 `LOCALAPPDATA` 时回退 `%USERPROFILE%\.pineglow\WebView2`），不再在 EXE 旁生成 `*.WebView2` 目录 |
| .NET 运行时 | 不需要 | 附件是 self-contained 单文件，运行时随 EXE 自带 |
| 原生图形库 | 已内嵌 | SkiaSharp / HarfBuzz 等原生库随单文件自解包，不需要额外 DLL 或 `UI/` 目录 |

## 数据目录、迁移与清理

- **默认数据目录**：`%APPDATA%\PineglowLauncher`（便携模式仍为 EXE 旁 `data/`）。
- **首次迁移**：检测旧 `%APPDATA%\MCMiniLauncher` 且新根无 `.migrated-from-mcmini.json` 时，只**复制** config.json、最近 7 天 logs、UI、runtimes、updates、cache、secrets.json；旧目录原样保留，不会自动删除。
- **可重入/失败**：有迁移标记即跳过；复制失败的类目跳过并记录，不写半成品标记，旧目录保持可用，下次启动继续补齐。
- **凭据**：Windows 凭据新前缀 `PineglowLauncher/`；旧 `MCMiniLauncher/` 仅作回退读取并尽力提升到新名。
- **回滚**：关闭启动器后直接运行 v1.6.3 的 EXE（它仍读旧目录）；迁移后新产生的设置只在新的数据目录，如需带回旧目录，先备份旧目录再复制新 `config.json` 等文件。确认不再回滚后才手动清理旧目录。
- **存储与清理**：全局设置 →「存储与清理」预览各类目占用，二次确认后执行；UI 版本保留当前 + 至多 1 个上一版，更新包保留最新 1 个，`.install-*` 临时目录、>7 天日志、可重建缓存可清；**绝不**清理 `.minecraft`、saves、mods、resourcepacks、shaderpacks、backups。
- 本版不在下次启动自动清理任何内容，也不自动删除旧品牌目录。

## 项目结构

- `dev/PineglowLauncher/`：桌面宿主和 C# 服务。
- `dev/PineglowLauncher.Tests/`：测试项目。
- `ui/`：启动器的 HTML、CSS 和 JavaScript 界面。
- `.github/workflows/`：构建和发布工作流。

界面由 Avalonia WebView 承载，通过本地 API 与 C# 服务通信。

## 模组词典来源与许可

- 内置模组中文词典：`mods` 2477 条（分类 35、加载器 15、短语 41，合计 2568 条）；既有 194 条人工词典保留。
- 来源：**MC百科（mcmod.cn）分类页** `https://www.mcmod.cn/class/category/1-1.html` 等 35 个分类，抓取日期 **2026-12-23**。
- 许可：MC百科开放公共编辑内容使用 **CC BY-NC-SA 3.0**（`http://creativecommons.org/licenses/by-nc-sa/3.0/`）；词典新增部分按同一许可共享，设置页「关于」已署名来源/许可/日期。
- 可回溯：`docs/evidence/v1.6.3-i18n/provenance.json` 为每条新增映射记录模组页 URL、分类页 URL、原始锚文本与抓取时间；`docs/evidence/v1.6.3-i18n/provenance.md` 给出抽取规则、20 组抽样与 10 条出处。provenance 属**证据文件**，只用于来源复核，**不随程序打包**。
- 数据源边界：只抓取分类页 320 页，是 MC百科收录的子集；冷门/新模组或未被分类页覆盖的条目仍显示「暂无中文」，不会用机器翻译填充。
- 许可风险：非商业使用符合 CC BY-NC-SA 3.0；若商业发行或需要闭源再分发，应替换该数据或另行取得授权，并保留署名与同许可证。

## 架构

```
Avalonia 壳(WebView2) ──加载──▶ ui/ 前端(HTML/CSS/JS)
        │                            │ fetch
        └──── LocalApiService ◀──────┘
                  │
        C# 服务层(LauncherService 等服务,JSON/文件持久化)
```

## 参与和反馈

欢迎通过 [Issues](https://github.com/zhangtanze1359/Pineglow-Launcher/issues) 报告问题或提出建议。反馈问题时，提供启动器版本、Windows 版本、复现步骤和相关日志会有助于定位；分享日志前请检查并移除账号信息等敏感内容。

## 许可证

项目采用 [GNU General Public License v3.0](./LICENSE)。

松光启动器是独立开源项目，与 Mojang 或 Microsoft 没有关联。Minecraft 是 Mojang AB 的商标。
