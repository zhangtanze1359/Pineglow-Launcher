# 松光启动器 v1.0.8 → v1.0.9 在线升级实测报告

- 日期：2026-11-27（时间均为 +0800）
- 环境：Windows 本机，便携模式沙箱 `D:/Projects/_worktrees/pineglow-v109-upgrade-qa/sandbox/up/`（`portable.flag` 存在，应用数据落在 exe 旁 `data/`，未触碰真实用户配置）
- 执行方式：以 v1.0.8 官方发布物启动，全程通过应用内「检查更新」UI 流程（检查 → 下载 → 确认应用 → 替换 → 自动重启）完成升级；本地 API 仅用于只读核验，**未使用任何手工旁路（未手动下载、未手动替换 exe）**
- 证据目录：`D:/Projects/松光启动器/docs/evidence/2026-11-27-v109-upgrade-acceptance/`

## 一、结论（判定）

| 判定项 | 结果 | 依据 |
|---|---|---|
| 升级链路（检查→下载→校验→替换→自动重启 全部由应用自行完成） | **成功** | 应用日志 `log-20261127-full.txt` 13:10:03–13:12:58 各阶段记录；旧进程自行退出、新进程自动拉起 |
| 重启后 exe SHA-256 = `fe5a20c2…7ddce6` | **通过** | `upgrade-after.txt` |
| 重启后 exe 长度 = 53,495,265 字节 | **通过** | `upgrade-after.txt` |
| 重启后版本 = 1.0.9 | **通过** | VersionInfo `1.0.9.0`（`upgrade-after.txt`）、API `/api/state` version=1.0.9、设置页「当前版本 1.0.9」（`05-after-v109.png`） |
| 配置保留 | **通过** | `config-diff.txt`：前后唯一差异是第 3 步人为修改的标记设置 `newsFakeIpCompat`，其余字段零变化 |
| 升级后再检查显示已是最新 | **通过** | `07-up-to-date.png`「✅ 已是最新版本」，日志 13:15:13 `available=False` |
| 弹窗更新说明含「已知问题/已知降级」字样（预期项） | **未达成（存疑点 S1）** | 弹窗实际只显示一行摘要「Pineglow Launcher 1.0.9」，详见存疑点 |

**总判定：升级链路成功。** 全程无手工旁路。

## 二、时间线（每步命令与关键输出）

### 1. 启动 v1.0.8（13:03）
```powershell
$env:PINEGLOW_API_PORT="48210"
Start-Process -FilePath "…/sandbox/up/Pineglow-Launcher-win-x64-single-file.exe" -WorkingDirectory "…/sandbox/up" -PassThru
# PID=22276
```
- `GET http://127.0.0.1:48210/api/health` → `{"ok":true,"pid":22276,"port":48210}`
- `GET /api/state` → `"version":"1.0.8"`（确认起跑版本为 1.0.8）
- 会话令牌取自 `GET /` HTML 的 `<meta name="pineglow-session-token" content="20DFFA36…F1C">`

**意外观察（附加证据）**：启动约 1 分钟后应用**自动检查更新并弹出**「发现新版本 v1.0.9 / 当前版本 v1.0.8。下载完成后，你可以选择重启更新。」弹窗（`00-startup-auto-update-dialog.png`）。为按测试计划走设置页路径，点「稍后再说」关闭，未走该弹窗的「前往更新」。

### 2. 基线取证（13:04:58）
命令：`stat -c %s` / `sha256sum` / PowerShell `(Get-Item …).VersionInfo`，输出存 `baseline.txt`：
```
Length    : 53,482,977
SHA-256   : 5cb81f53eb0fed46d4cf94b4687b83bd7515349bdcebc48390b3b4908c5712fd
FileVersion    : 1.0.8.0
ProductVersion : 1.0.8+1713c9e4153ea16ef5a0e3d7c2a929ba48417e0f
```
与任务书给定的 v1.0.8 官方发布物哈希/字节数一致。`data/config.json` 复制为 `config-before.json`。主界面截图 `01-main-v108.png`。

### 3. 修改一个可见设置（13:05–13:08）
- UI 路径：设置页 →「启动器行为」→「TUN/fake-IP 新闻图片兼容」开关，由关→开。
- GUI 实操记录：WebView2 表面 UIA 树为空（`BuildUpdatedCache failed…`），像素点击中 background/PostMessage 路由无效（`effect:unverifiable` 且状态未变），按驱动指引升级 `delivery_mode:"foreground"`（SendInput）后**一次生效**。未达 6 次重试上限，**未走 API 旁路**。
- 生效核验（两条独立证据）：
  - `GET /api/state` → `newsFakeIpCompat = True`（修改前为 False）
  - 磁盘 `data/config.json` 第 84 行 `"newsFakeIpCompat": true`（`setting-write-check.txt`；`config-before.json` 同行为 `false`）
- 截图 `02-setting-before.png`（开关呈开启态，可见）。

### 4. 设置页点「检查更新」（13:09–13:10）
- 点击「检查更新」按钮（UIA Invoke 生效）。
- 界面（更新卡片内联面板，非模态弹窗）显示：**「发现新版本 v1.0.9」/「新版本介绍：Pineglow Launcher 1.0.9」/「下载更新」按钮**，截图 `03-update-dialog.png`。
- 应用日志摘录（`log-20261127-full.txt`）：
```
2026-11-27 13:10:03.178 [INFO] [update] Release 介绍暂不可用，使用清单介绍: HttpRequestException
2026-11-27 13:10:03.178 [INFO] [update] 检查更新：current=1.0.8 latest=1.0.9 available=True source=https://gitee.com/ztz1359/pineglow-launcher/raw/master/update.json fallback=False
```
- **最终生效清单源：Gitee 主源成功**（`source=…/update.json`，`fallback=False`，本次未触发 GitHub 备用）。但「Release 介绍」（GitHub Release notes 接口）拉取失败（`HttpRequestException`），更新说明降级为清单 notes 字段。详见存疑点 S1。

### 5. 确认更新 → 下载（13:11:58–13:12:23）
- 点击「下载更新」按钮（UIA Invoke 生效）。
- 日志：
```
2026-11-27 13:11:58.078 [INFO] [update] 开始下载更新 v1.0.9 ← https://gitee.com/ztz1359/pineglow-launcher/releases/download/v1.0.9/Pineglow-Launcher-win-x64-single-file.exe
2026-11-27 13:12:23.316 [INFO] [update] 下载完成: D:\Projects\_worktrees\pineglow-v109-upgrade-qa\sandbox\up\data\updates\Pineglow-Launcher-1.0.9-win-x64-single-file.exe
```
  下载走 **Gitee 发布物 URL 直链成功**，25 秒完成（约 53MB），未走 fallbackUrl。
- `GET /api/update` → `{"state":"completed","progress":1,"version":"1.0.9","path":"…data\\updates\\Pineglow-Launcher-1.0.9-win-x64-single-file.exe"}`（应用侧 size+SHA256 校验通过后置 completed）。
- 本方独立复核下载产物：
```
Length  : 53,495,265
SHA-256 : fe5a20c2d46ff76aaaa140273d0fcefbca6a801c4e01d1c18db59641ff7ddce6   ← 与发布值完全一致
```
- 界面变为「更新包已下载 v1.0.9」+「立即重启更新」按钮，截图 `04-downloading.png`。
  （注：下载仅 25 秒即完成，截图捕获到的是"已下载待重启"态而非传输中的进度条，`04` 图名保留但内容如实为完成态。）

### 6. 确认应用 → 替换 → 自动重启（13:12:55–13:12:58）
- 点击「立即重启更新」按钮（UIA Invoke 生效）。日志：
```
2026-11-27 13:12:55.791 [INFO] [update] 正在应用更新 v1.0.9 → D:\…\data\updates\Pineglow-Launcher-1.0.9-win-x64-single-file.exe
2026-11-27 13:12:58.130 [INFO] === Pineglow Launcher 启动 v1.0.9 ===
2026-11-27 13:12:58.213 [INFO] [LocalApi] 监听 127.0.0.1:48210, ui=D:\…\data\UI\1.0.9-8e342589404f
```
- 轮询实测（tasklist + sha256sum，2 秒粒度）：点击后 **2 秒内**旧 PID 22276 已退出、exe 哈希前缀已变为 `fe5a20c2d46ff76a`、新进程 PID 26800 已拉起。即**应用自行完成替换并自动重启，无需手动干预**（我方未执行任何启动命令）。
- 新实例自动继承 `PINEGLOW_API_PORT=48210`：`GET /api/health` → `{"ok":true,"pid":26800,"port":48210}`。

### 7. 重启后核对（13:13–13:15）
a) exe 核对（`upgrade-after.txt`）：
```
Length  : 53,495,265
SHA-256 : fe5a20c2d46ff76aaaa140273d0fcefbca6a801c4e01d1c18db59641ff7ddce6
FileVersion    : 1.0.9.0
ProductVersion : 1.0.9+47aa97e17bd82d37fbf79984631a065f93d85772
```
→ 与 v1.0.9 发布物（53,495,265 / fe5a20c2…7ddce6）**逐项一致，替换成功**。

b) 界面版本：设置页「更新」卡片显示**当前版本 1.0.9**（`05-after-v109.png`）；升级后主界面**已无**「发现新版本」横幅（`05a-restart-main.png`）；API `GET /api/state` → `"version":"1.0.9"`。

c) 标记设置保留：设置页「TUN/fake-IP 新闻图片兼容」仍为开启态（`06-setting-after.png`），API `newsFakeIpCompat=True`。

d) config 对比（`config-before.json` vs `config-after.json`，见 `config-diff.txt`）：
```
84c84
<   "newsFakeIpCompat": false
---
>   "newsFakeIpCompat": true
```
唯一差异即第 3 步人为修改的标记设置（升级后保留，符合预期）；连"上次使用时间"类字段在内**其余零变化**，配置完整保留。

e) 再点「检查更新」（13:15:13）：界面显示**「✅ 已是最新版本」**（`07-up-to-date.png`），日志：
```
2026-11-27 13:15:13.328 [INFO] [update] 检查更新：current=1.0.9 latest=1.0.9 available=False source=https://gitee.com/ztz1359/pineglow-launcher/raw/master/update.json fallback=False
```
- 补充：升级后新实例 `GET /api/update` → `"lastApplyResult":{"result":"applied","applied":true,"version":"1.0.9"}`，应用侧自记应用成功。

## 三、清单源与更新说明核对

| 项 | Gitee 主源 `update.json`（本次生效） | GitHub 备用 `manifest.json` |
|---|---|---|
| version | 1.0.9 | 1.0.9 |
| size | 53,495,265 | 53,495,265 |
| sha256 | fe5a20c2…7ddce6 | fe5a20c2…7ddce6 |
| url | gitee.com/…/releases/download/v1.0.9/… | github.com/…/releases/download/v1.0.9/… |
| fallbackUrl | github.com/…（存在） | 无 |
| notes | **"Pineglow Launcher 1.0.9"（仅一行摘要）** | **1665 字完整说明，含「已知问题」「已知降级」章节**（本方脚本核验：`'已知问题' in notes=True, '已知降级' in notes=True`） |

原文保存于 `manifest-gitee-update.json`、`manifest-github-manifest.json`。

## 四、存疑点 / 未达成项

- **S1（预期项未达成）：更新说明未显示「已知问题/已知降级」字样。**
  弹窗与更新卡片实际显示的说明只有一行「Pineglow Launcher 1.0.9」。原因有日志支撑：`Release 介绍暂不可用，使用清单介绍: HttpRequestException`——应用拉取 GitHub Release 介绍失败后降级用"清单介绍"，而本次生效的 Gitee 清单 notes 字段只是一行摘要。含「已知问题/已知降级」的完整说明只存在于 GitHub manifest.json 的 notes 中，未被展示。两份清单 notes 内容不一致 + Release 介绍接口失败叠加所致。属展示层问题，不影响升级链路本身。无法从黑盒判定是产品预期还是缺陷，提请验收方定夺。
- **S2：Gitee 直连本次全程正常**（清单 + 53MB 发布物均下载成功），**GitHub 备用下载链路（fallbackUrl）未被触发**，该回退路径本次无法验证。
- **S3：`04-downloading.png` 未能捕获传输中进度**（下载 25 秒即完成），文件名保留但内容为"更新包已下载"完成态，如上文如实注明。
- **S4 无法直接证明的点**：自动重启"由应用自行拉起新进程"依据的是旧 PID 退出 + 新 PID 出现 + 日志 `=== Pineglow Launcher 启动 v1.0.9 ===` 的组合证据（期间我方未发起任何启动命令）；进程父子关系未抓取。
- **S5**：WebView2 界面 UIA 树为空（`BuildUpdatedCache failed…`），UI 交互依赖像素点击 + UIA Invoke，其中设置开关点击、滚轮滚动需 `delivery_mode:"foreground"`（短暂前置窗口后自动还原）。全部点击均发生在本应用窗口内，未操作其他窗口、未改任何系统/网络配置。

## 五、截图与证据文件清单

| 文件 | 内容 |
|---|---|
| `00-startup-auto-update-dialog.png` | 启动时自动弹出的「发现新版本 v1.0.9」弹窗（附加观察） |
| `01-main-v108.png` | 升级前主界面（v1.0.8） |
| `02-setting-before.png` | 设置页，标记设置「TUN/fake-IP 新闻图片兼容」已改为开启 |
| `03-update-dialog.png` | 点「检查更新」后：发现新版本 v1.0.9 + 说明 + 「下载更新」按钮 |
| `04-downloading.png` | 「更新包已下载 v1.0.9」+「立即重启更新」按钮（下载完成态，见 S3） |
| `05-after-v109.png` | 升级后设置页「当前版本 1.0.9」 |
| `05a-restart-main.png` | 自动重启后主界面正常、无更新横幅 |
| `06-setting-after.png` | 升级后标记设置仍为开启（配置保留） |
| `07-up-to-date.png` | 再次「检查更新」→「✅ 已是最新版本」 |
| `baseline.txt` / `upgrade-after.txt` | 升级前后 exe 长度/SHA-256/VersionInfo |
| `config-before.json` / `config-after.json` / `config-diff.txt` | 配置前后对比 |
| `setting-write-check.txt` | 标记设置落盘核验（grep 输出） |
| `log-20261127-full.txt` | 应用日志全文（检查/下载/应用/重启/复检各阶段） |
| `manifest-gitee-update.json` / `manifest-github-manifest.json` | 两份清单源原文 |
| `upgrade-run.md` | 本报告 |

## 六、关键命令汇总

```bash
# 启动（PowerShell）
$env:PINEGLOW_API_PORT="48210"; Start-Process -FilePath "…/Pineglow-Launcher-win-x64-single-file.exe" -WorkingDirectory "…/sandbox/up" -PassThru

# 版本/健康（令牌取自 GET / 的 meta）
curl http://127.0.0.1:48210/api/health
curl -H "X-Pineglow-Token: <token>" http://127.0.0.1:48210/api/state
curl -H "X-Pineglow-Token: <token>" http://127.0.0.1:48210/api/update

# 哈希/版本取证
stat -c %s <exe>; sha256sum <exe>
powershell "(Get-Item '<exe>').VersionInfo | Format-List FileVersion,ProductVersion"

# 配置对比
diff config-before.json config-after.json
```
