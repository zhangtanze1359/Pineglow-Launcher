# N09 第三轮候选 · 独立 Windows 会话实包复测回执（2026-11-26）

- 复测人：构建与发布工程师（与第三轮独立验收人分属不同角色，本轮为补证，不重判四门）
- 源项目：`D:/Projects/松光启动器`，HEAD `49b371bb39806fdc6796abc42784e09ba2af8dce`，`git status --short --untracked-files=no` 为空（未改产品主树）
- 被测物：交接冻结包 `D:/Projects/_worktrees/pineglow-n09-r3-package/portable/Pineglow.Launcher.exe`，53,421,362 字节，SHA-256 `954EF8CC98592D1818382511DE7CC0A4F932F6F6C4787891098210C329D35D67`（与交接一致）
- 隔离环境：新建一次性本地用户 `PineglowQAsess`（仅 Users 组），交互式登录到本机现有控制台桌面（会话 1），拥有独立 HKCU/DPAPI/Windows 凭据库；Administrator 的真实凭据、真实 `%APPDATA%\MCMiniLauncher` 与游戏目录未参与
- 产品形态：完整单文件实包（未用 `--no-api`、未用测试配置接缝），便携标志 `portable.flag`，配置与运行时写入包旁 `data/`
- 证据目录：`docs/evidence/2026-11-26-n09-r3-session/`
- 授权边界：用户本轮明确同意“新建临时用户做隔离实包复测、测完删除”。合入、提交、推送、标签、上线、发布仍未获批；`FormalPhaseApproval=NOT_GRANTED`

## 结论

**用户点名要补的“独立 Windows 会话实包进世界复测”已完成：r3 冻结单文件包在隔离用户下，用真实 WebView2 界面按钮启动，原版 1.21.1 与 Fabric 0.20.1 两包都真实进入单人世界并正常退出。** 同时确认 Java 21 在隔离用户首次启动时自动安装并校验成功，生产凭据库未被调用。第三轮“技术复验通过”的结论本轮不再重判，四门与清单边界仍以上一轮独立回执为准。

仍缺两项，均与本次改动无关：

1. **用户同型实例（真实受影响配置）**：没有拿到受影响用户的实例版本/加载器/模组清单，无法复刻；本轮用原版 + Fabric 两个代表性样本替代。
2. **两包各 20 次同机三段计时对照**：上一轮已用真实 WebView2 完成（v1.0.8 与 r3 各 20 次），本轮为补进世界证据，未重复采样。

## 1. 隔离环境与安全边界

- 临时用户 `PineglowQAsess`（SID `S-1-5-21-…-1004`）仅加入 `Users`；经 `Start-Process -Credential` 以自己的令牌登录，桌面为共享控制台会话（`query session` 显示 console/Administrator 在前台，QA 进程为同一会话内的独立登录用户）。
- 凭据隔离核对：QA 用户 `cmdkey /list` 只有系统自带的 `WindowsLive:target=virtualapp/didlogical`，**没有任何 `MCMiniLauncher/` 条目**（`qa-credential-db.txt`）。
- Administrator 侧 `cmdkey /list` 的 `MCMiniLauncher/` 条目在复测前后完全一致（4 条，哈希相同），说明实包启动没有写到 Administrator 的真实凭据库（`admin-vault-before.txt`、`admin-vault-after.txt`）。
- 游戏与配置全部落在临时目录 `…\.qa\session`（包旁 `data/` + 独立游戏目录），未触碰 Administrator 的 `D:\synthetic\game` 或真实存档。测后该临时目录与临时用户、临时口令文件均已删除（`cleanup-record.txt`）。
- 未改 Windows 功能：Windows Sandbox 保持禁用，未开 Hyper-V 虚拟机。

## 2. 复测过程与结果

命令/操作与原始证据同目录。时间为 2026-11-26 香港时间（UTC+08）。

| 步骤 | 结果 | 证据 |
|---|---|---|
| 实包在隔离用户下启动，界面加载真实 UI 包（`1.0.8-af0baadd7b07`） | 正常；LocalApi 监听 127.0.0.1:48123，日志无异常 | `real-package-home.png`、`launcher-session.log` |
| 首页点“开始游戏”（真实 WebView2 按钮，UIA/鼠标） | 预检通过 → 自动补 Java 21 → 启动 Minecraft | `vanilla-step1.png` |
| 缺 Java 自动安装 | 首次启动即自动下载 Temurin `21.0.13.1+2` LTS 并校验，装到包旁 `data/runtimes/java-21-windows-x64` | `java-auto-install-version.txt` |
| 原版 1.21.1 进入单人世界 | 日志 `Setting user: Player`、`Starting integrated minecraft server version 1.21.1`、`Player joined the game` | `vanilla-in-world.png`、`vanilla-world-latest.log` |
| 游戏内菜单 → 保存退出 | 正常；运行注册清除，PlayCount=1、PlaySessions 记录 239 秒 | `vanilla-menu.png`、`config-after-vanilla.json` |
| 切到 Fabric 0.20.1 实例再启动 | 正常；Fabric 启动路径 `net.fabricmc.loader.impl.launch.knot.KnotClient` | `fabric-home.png` |
| Fabric 进入同一单人世界 | 日志 `Loading Minecraft 1.21.1 with Fabric Loader 0.20.1`、`Player joined the game` | `fabric-in-world.png`、`fabric-world-latest.log` |
| Fabric 保存退出 | 正常；PlayCount=1、PlaySessions 记录 145 秒；标题栏显示 `1.21.1/Fabric (Modified)` | `fabric-title.png`、`config-after-fabric.json` |

要点：
- 两包都由**产品自己的启动路由**发起（预检 → 启动 → JVM 进程），不是直接跑探针；JVM 命令行含 `-Dminecraft.launcher.brand=PineglowLauncher -Dminecraft.launcher.version=1.0.8`，确认是实包产物。
- 原版与 Fabric 两次都看到 `Player joined the game`，即真正进入世界，不只看主菜单。
- 退出后启动器配置记录 `PlayCount` 与 `PlaySessions` 正确累加，说明退出回调链路（运行注册清除、游戏时长统计）在实包上正常。

## 3. 遇到的环境问题（已绕过，非候选缺陷）

- 首次手工写的 `config.json` 把顶层 `ServerPort` 写成数字 `25565`，而产品该字段是字符串，产品判定配置无法解析并回退到默认配置，导致每次请求生成新的默认实例。改为让产品自己生成配置、再按同一 schema 注入两个 QA 实例后，读写与启动均正常。记录见 `fixture-note.txt`（含 `fixture-broken-step1-after-click.png`：不可用时弹“启动前检查未完成”并给“重试”，行为符合 N09-09 的防呆要求）。
- 该现象顺带暴露一个**既有基线行为**（非 r3 引入）：`config.json` 解析失败时，默认实例每次请求重新生成且不落盘，`/api/instances` 与 `/api/state` 可能给出不同实例 id。建议登记为后续 open item（配置损坏诊断），不影响本轮放行判断。

## 4. 未能验证的部分

1. **用户同型实例**：真实受影响用户的版本/加载器/模组未提供，无法复刻；本轮改用原版 + Fabric 代表性样本。
2. **两包各 20 次三段计时**：上一轮独立验收已用真实 WebView2 完成并留档（`webview-summary.txt`），本轮未重复。
3. **秒退显式提示文案**：仍为体验待定项，本轮未重测（上一轮已捕获 ExitCode=1 与运行注册清除）。

## 5. 边界与合规

- 只写：证据目录 `docs/evidence/2026-11-26-n09-r3-session/`、本回执、临时目录 `…\.qa\session`（已删除）、临时本地用户（已删除）。
- 未写：产品主树、执行/打包树、历史证据、Administrator 的真实配置与凭据。
- 提交、合入、推送、标签、上线、发布：**未执行、未获批**。`FormalPhaseApproval=NOT_GRANTED`。

RESULT: PASS（补证项完成；放行仍需项目总监按放行流程批准）
