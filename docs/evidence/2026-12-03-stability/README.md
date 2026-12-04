# 2026-12-03 全功能稳定性验证

- 目标提交：`main @ 768481a`（`fix(ui): 语言切换后同步状态岛任务状态`）
- 执行工作树：`D:/Projects/_worktrees/pineglow-stability-20261203`
- 执行时间：2026-12-03 15:5x–16:18（UTC+08）
- 环境：Windows、.NET SDK `10.0.301`、Node `v22.23.2`、WebView2 Runtime 可用
- 产物：`win-x64` 自包含单文件 EXE，53,511,476 字节，SHA256 `5104c00f84da74a68bef418226594e4487779ce01fbff2930d8972098eafcb87`
- 边界：本轮未推送、未打 tag、未发 Release；`FormalPhaseApproval = NOT_GRANTED`

## 结论

**在当前 HEAD 上未发现可复现的功能性失败。** 四道门连续两轮全绿，发布产物 API 冒烟连续 3 轮 31/31，单文件冷启动 19 项检查全过，真实 WebView2 中 10 个视图连续两轮 10/10 渲染且无页面异常。

有三项非阻断问题需要后续处理：`docs/baseline.md` 绑定的提交已过期；旧的真机逐页验收脚本 `verify-ui-pages-live.cjs` 与新导航结构不匹配，属于脚本漂移，不是产品故障；单文件发布目录会残留原生库 PDB。

> **2026-12-03 补记**：上述三项已在本地分支 `stability/fixes-20261203` 修复，证据见 [修复记录](../2026-12-03-stability-fixes/README.md)。修复真机验收脚本时又发现并修复了下载页空态 bug。

## 执行与结果

### 1. 四道门（连续两轮）

命令：`node scripts/gates.cjs`，run1、run2 均 `exit=0`。

- C# 全量：**1550 通过 / 0 失败 / 0 跳过**（run1 98.0s，run2 91.2s）
- 前端全量 + 清单双向断言：**544 通过 / 0 失败 / 0 跳过**
- CSS token：**130 个 token**，无字面色值、无未定义引用、无死回退
- UI 资源闭包：**通过**

原始日志：`gates-run1.log`、`gates-run2.log`

### 2. 单文件发布

命令：`dotnet publish dev/PineglowLauncher/Pineglow.Launcher.csproj -c Release -r win-x64 --self-contained -p:PublishSingleFile=true -p:EnableCompressionInSingleFile=true -p:DebugType=None -p:DebugSymbols=false`，`exit=0`。

- 单文件 EXE：53.5 MB，构建期嵌入 31 项 UI 资源
- 发布目录仍带两个原生库 PDB（`libSkiaSharp.pdb`、`libHarfBuzzSharp.pdb`，合计约 104 MB），属于已知的打包清理问题，不影响运行
- 本机未提供 `PINEGLOW_CURSEFORGE_BUILD_KEY`，本地产物不含内置 CurseForge Key（正式构建由 CI 注入）；因此 CurseForge 在线搜索未在本地真机验证，Modrinth 内容已实测可用

原始日志：`publish.log`

### 3. API 冒烟（真实 EXE，连续 3 轮）

命令：`node scripts/api-smoke.cjs --app <EXE>`，三轮均 `exit=0`，**31/31 通过**。

覆盖：健康检查、页面会话令牌注入、无令牌/错令牌 401、非白名单 Origin 403、CORS 不回 `*`、系统/实例/账号/版本/更新/Java/统计/下载源/服务器/新闻/下载任务/内容任务/世界等只读接口、实例创建→详情→删除闭环、启动前自检、静态资源 MIME、未知路径 404、路径穿越拦截、全部请求后进程仍健康。

原始日志：`api-smoke-run1.log`、`api-smoke-run2.log`、`api-smoke-run3.log`

### 4. 真实 WebView2 逐页渲染（连续两轮）

旧脚本 `scripts/verify-ui-pages-live.cjs` **失败**：它在等 `.nav-item[data-nav="home"]`，而 2026-12-02 改版后的侧栏只有 7 个一级项（实例工作台、发现 Mod、游玩时长、皮肤 3D、新闻、下载队列、全局设置），`home` / `worlds` / `servers` 已变成「实例工作台」的子页签。这是**验收脚本与新导航契约不一致**，产品页面本身正常。日志见 `ui-live.log`。

为继续验证，使用临时探针 `ui-probe-newui.cjs`（仅证据用途，不在生产脚本目录）按新导航驱动真实窗口：

- 两轮均 **10/10 视图通过**：installations、content、playtime、skins、news、downloads、settings，以及实例子页签 home、worlds、servers
- 每页均可见、激活态正确、渲染出非空正文；无页面 `error` / `unhandledrejection`；全部操作后 `/api/health` 仍为 `ok=true`
- 截图 10 张，见 `ui-probe-shots/`
- 皮肤页因当前离线账号没有皮肤贴图，提示「无法获取皮肤贴图，请选择本地 PNG 预览」，属于预期空态；3D 预览区域已渲染

原始日志：`ui-probe.log`、`ui-probe-run2.log`、`ui-probe.json`、`ui-probe-run2.json`

### 5. 单文件独立冷启动（R01）

命令：`verify-single-file-standalone.ps1 -ExePath <EXE> -ExpectedUiRoot ui`，`exit=0`，判定 **PASS**。

- 冷启动目录只有 EXE + `portable.flag`，无外置 `UI/`、无 `*.dll`
- 进程存活，`/api/health` 就绪，真实主窗口标题 `松光启动器`
- `/`、三套 CSS、SVG、`api.js`、`launcher.js`、`i18n.js`、`skin3d*.js`、`three.min.js` 均 200 且 MIME 正确
- 程序集内嵌 UI 解包到 `data/UI/1.0.10-474c39d82935`，与候选源码 `ui/` **逐字节一致**

原始日志：`standalone-cold-start.log`、`standalone-cold-start.json`（19 项检查，0 失败）

### 6. 版本一致性

命令：`node scripts/check-release-consistency.cjs`，`exit=0`。

- csproj `1.0.10` 与最新发布说明 `v1.0.10.md` 一致
- 最新 tag 为 `v1.0.9`（`v1.0.10` 尚未打 tag，符合「未发布」状态）
- 历史警告：`v1.0.0` 没有 release-notes（早于 v1.0.1，不追溯）

原始日志：`release-consistency.log`

## 发现（非阻断）

### F1. `docs/baseline.md` 已过期

基线记的是 `11535cd`，当前 HEAD 是 `768481a`；基线之后动过硬门槛路径（`ui/css/redesign.css`、`ui/js/downloads.js`、`ui/js/i18n.js`、`ui/js/launcher.js`）。本轮实测数字（1550 / 544 / 130）与基线文件里的数字相同，但按项目规则不能把旧基线当判据。需要时用 `node scripts/gates.cjs --baseline` 刷新，且必须四道门全绿才能刷。

### F2. 旧真机 UI 验收脚本需要跟随改版更新

`scripts/verify-ui-pages-live.cjs` 的 `VIEWS` 和点击逻辑仍按「10 个一级导航」编写，改版后必然在首个等待点超时。建议把导航契约更新为「7 个一级项 + home/worlds/servers 子页签」，否则这条真机回归链在后续版本中无法使用。

### F3. 发布目录残留原生库 PDB

单文件 EXE 正常，但 `libSkiaSharp.pdb`、`libHarfBuzzSharp.pdb` 仍留在 publish 目录（约 104 MB）。属于已知打包清理问题，不影响运行，发版附件不应包含它们。

## 未覆盖的真实外部链路

以下链路本轮只到接口/单元测试层，没有做端到端真实操作，不能据此宣称「线上全链路通过」：

- 微软设备码登录、Authlib 外置登录的真实授权
- 真实 Minecraft 版本下载、Java 自动下载、游戏启动与退出
- CurseForge / Modrinth 的真实 Mod、整合包、光影安装（Modrinth 列表已实际取到）
- 微软皮肤上传
- 更新检查后的真实下载、替换与重启
- 存档备份恢复、恢复区永久清理等破坏性操作

这些行为由 1550 条 C# 测试与 544 条前端测试覆盖，但测试替身不能替代真实账号、真实下载与真实游戏进程。

## 证据清单

- `gates-run1.log` / `gates-run2.log`：四道门原始输出
- `publish.log`：单文件发布输出
- `api-smoke-run1/2/3.log` 与 `.json`：三轮 API 冒烟
- `ui-live.log` / `ui-live.json`：旧 UI 验收脚本的失败证据（脚本漂移）
- `ui-probe.log` / `ui-probe.json`、`ui-probe-run2.log` / `ui-probe-run2.json`：新导航逐页探针
- `ui-probe-shots/`：10 个视图截图
- `standalone-cold-start.log` / `.json`：单文件冷启动验收
- `release-consistency.log`：版本一致性
- `ui-probe-newui.cjs`：临时探针源码（复现用）

## 复现命令

```powershell
git worktree add --detach D:/Projects/_worktrees/pineglow-stability-20261203 768481a
cd D:/Projects/_worktrees/pineglow-stability-20261203
node scripts/gates.cjs
dotnet publish dev/PineglowLauncher/Pineglow.Launcher.csproj -c Release -r win-x64 --self-contained `
  -p:PublishSingleFile=true -p:EnableCompressionInSingleFile=true -p:DebugType=None -p:DebugSymbols=false `
  -o docs/evidence/2026-12-03-stability/publish
node scripts/api-smoke.cjs --app docs/evidence/2026-12-03-stability/publish/Pineglow.Launcher.exe
pwsh -NoProfile -ExecutionPolicy Bypass -File scripts/verify-single-file-standalone.ps1 `
  -ExePath docs/evidence/2026-12-03-stability/publish/Pineglow.Launcher.exe -ExpectedUiRoot ui
node docs/evidence/2026-12-03-stability/ui-probe-newui.cjs `
  --app docs/evidence/2026-12-03-stability/publish/Pineglow.Launcher.exe `
  --out docs/evidence/2026-12-03-stability/ui-probe-shots
```
