# 真机回归总跑（2026-12-26 14:50–19:30）

> 目的：这一轮改过**下载持久化 / 续传重建 / 外呼健康 / 设备码复用 / 布局与动效**，必须确认没有交叉打坏别的真机能力。
> 方式：`scripts/run-real-machine-sweep.cjs` 串行跑非重载脚本（每个脚本自己启停进程，避免端口与 WebView2 用户目录互锁）；重载脚本（离线启动、下载续传要下 700MB+）单独跑。

## 一、总跑结果（7 步全 PASS）

| 步骤 | 结果 | 关键数字 |
|---|---|---|
| api-smoke（HTTP 域断言） | **PASS** | total=32, passed=32, failed=0 |
| verify-ui-pages-live（七视图） | **PASS** | views 7/7，exceptions 0、consoleErrors 0、uiAssetFailures 0、productLocalFailures 0；各视图 settle 405–453ms |
| verify-ui-restart-persist-live（重启持久化） | **PASS** | 8/8：浅色保存→125% 字号→重启后仍 `125/light`、标签「外观：浅色（已保存）」 |
| verify-ui-panels-live（面板逐项点击） | **PASS** | 13/13：真实 `manual-20261226-065443161` 建点成功、恢复到该点并自动另存 `pre-restore-20261226-065443597`、来源面板被动空态、清除离线缓存成功 |
| verify-launch-pipeline-live（启动流水线） | **PASS** | 10/10, gaps 0：预检拒绝落快照（`preflight / PG-LAUNCH-PREFLIGHT`），重启后仍可读 |
| verify-ms-device-live（微软设备码） | **PASS** | 10/10, gaps 0：真实设备码、`expiresIn=900 interval=5`、轮询 pending、**重复发起复用同一码（SUWF5LKA）** |
| verify-update-signature-live（更新验签） | **PASS** | 8/8：UPD-SIG-001/002/003/005/006 五类坏清单全拒，`updateAvailable=false` |

## 二、单独跑过的重载项（同一天早些时候）

| 能力 | 结果 |
|---|---|
| 真实 Java + 真实 Minecraft 启动 | 自动装 Adoptium JDK17 → 下载 1.20.4（746,359,201 B）→ 启动 200，流水线五步 succeeded、`alive=1` |
| 断网仍能启动 | 15/15：代理指死端口后 `online=false`、启动 200、五步 succeeded、进程存活 |
| 下载跨重启续传 | **14/14**：中断 67,321,099 → 重启 `paused` 64,244,153 → resume 200 → **completed 698,959,395**（不是从 0 重来） |

## 三、这一轮总跑证明的事

1. 下载持久化改动**没有**影响启动、账户、更新、面板、渲染任一条路径；
2. 之前修的三处缺陷（状态机短路、进度落盘、设备码覆盖）在整机回归里都保持修复状态；
3. 七视图 + 面板 + 流水线 + 设备码 + 验签在同一份发布产物上**同时**成立——不是各自跑各自的分支。

## 四、仍未覆盖（写死在这里，不装样子）

- 合法更新签名被接受 / 真实更新包替换并重启（需要发布方私钥；内置只有公钥）
- 微软 OAuth **完成授权**（需真人账号在浏览器输入设备码）
- 屏幕阅读器与完整键盘链路（验收机焦点限制）
## 第二十轮追加（2026-12-26 19:30–19:50）：R4 脱敏诊断包真机 9/9

新增 `scripts/verify-support-bundle-live.cjs`（真实 EXE + 真实 LocalApi）：

| 检查 | 真机结果 |
|---|---|
| 预览给出 included / excluded 两份清单 | PASS `included=2 excluded=5 schema=1` |
| 预览声明「本地生成、不上传」 | PASS `generatedLocally=true uploaded=false` |
| 明确列出被排除的敏感项 | PASS —— 「账号令牌、刷新令牌与邮箱」「AI / CurseForge 等 API Key 与密码」「聊天记录与服务器地址」「截图与世界存档原文件」「完整原始日志（仅包含脱敏后的末尾片段）」 |
| 诊断包能真实生成 | PASS `application/zip`，**1804 字节**（不是错误 JSON） |
| 包内无泄露 | PASS —— 扫描原始字节：**没有会话令牌、没有 accessToken/refreshToken 长值、没有完整 `C:\Users\<name>\` 路径** |
| 包内条目 = 预览 included + manifest.json | PASS `zip=3 preview=2` |
| 生成后进程仍健康 | PASS `state 200` |

真实 zip 内容（用系统 zip 读出，不是猜的）：
```
summary.json        489 B
logs/log-tail.txt   552 B
manifest.json       765 B
```

### 本轮修正的三处「我自己的断言错」
1. 预览字段不是 `entries`，是 `included` / `excluded`（实现是 `SupportBundleManifest` 投影）；
2. zip 本地文件头计数 3 而 included=2 —— 差的那个是 **manifest.json**（清单是元数据，本就不在 included 列表）；
3. 第一次写脚本时漏了一个括号，`node --check` 当场拦下。

## 第二十一轮追加（2026-12-26 19:35–20:25）：加载器安装前恢复点 —— 补上了调用，但真机暴露「对真实实例等于没补」

### 做了什么
1. `HandleInstallLoaderAsync` 在真正安装之前调用 `TryCreateAutoRecoveryPointWithReason(instanceId, gameDir, "加载器安装前自动恢复点")`，并把结果回给界面：`recoveryPointId` 或 `recoveryPointSkipReason`。
2. 新增 `TryCreateAutoRecoveryPointWithReason`：与原方法同一套护栏（实例不存在 / 正在运行 / 正在恢复 / 超过 512MB 或 20000 文件 / 快照异常），但**每个早退都写明原因**，不再只写日志。
3. 契约更新：`RecoveryAutoSnapshotWiringTests` 从「断言三行字面量」改为「护栏仍在 + 每个早退必须给原因（skipReason ≥ 4 处）」，比原来更严。

### 真机结果（三次跑，每次都要真下 700MB 版本 + 真装 Fabric）
```
[OK] 创建 1.20.4 实例 / 自动装 Java 17 / 版本下载完成 746,366,340 B
[OK] 拿到 Fabric 兼容版本列表 count=255 picked=0.20.1
[OK] 安装加载器返回 200（实例变成 fabric-loader-0.20.1-1.20.4）
[OK] 成功时返回 recoveryPointId、跳过时返回可读原因（二者必居其一）
     → recoveryPointId=   skipReason=实例超过自动恢复点上限（>512 MB 或 >20000 个文件），已跳过快照
[GAP] 安装前真的落下了可用恢复点

LOADER-RECOVERY RESULT=PASS passed=9/9 gaps=1
```

### 本轮的真结论（必须记下来）
- **加载器安装前恢复点对真实实例等于没补**：一个装了 1.20.4 的实例有 ~700MB / 数千文件，直接顶满 512MB / 20000 文件上限 → 自动快照被跳过。
- 修好的是**可解释性**（以前静默 null，界面以为已保底；现在明确告「超过上限，已跳过」），不是保护本身。
- 真正要闭合这个 GAP 需要**定向快照**：加载器安装只改 `versions/<profile>.json` 与实例的 loader 字段，应只快照这一小块（`versions/` + `launcher_profiles`），而不是整份 gameDir。

### 顺带修的两处
- 真机响应里恢复点列表字段是 `snapshotId`（不是 `id`/`recoveryPointId`），脚本已按真实字段解析；
- 首版脚本的「跳过」也判 FAIL，语义不对 —— 已改成 `gapCheck`：跳过记 GAP，静默无原因才 FAIL。

门禁：**C# 2252 / 前端 784 / CSS 71 / closure / v15 全绿**（`50394af` 刷新基线）。

## 第二十二轮追加（2026-12-26 20:30–21:00）：定向备份落地，加载器安装的 GAP 闭合（真机 13/13 gaps=0）

### 实现
- 新增 `ScopedBackup`：只复制指定相对路径（`versions/` + `launcher_profiles.json`），写 `scope.json` 清单；回滚**只写不删**。
- 加载器安装在真正安装前调用它，响应回 `recoveryPointId`（如 `loader-20261226-125816425`）、`recoveryPointKind="scoped"`；失败时回 `recoveryPointSkipReason`。
- 新增 `POST /api/instances/{id}/recovery-points/{backupId}/restore-scoped`：只把备份里的文件写回，`note` 明确「其它文件未改动、未删除」；运行中 409、并发 409、非法 id 400、备份不存在 404。
- 定向备份与整份恢复点**分开存放**（`instance-recovery/<id>-scoped`），不会被全量快照的校验/清理逻辑误判。

### 为什么不能复用整份恢复点
`InstanceTransaction.Restore` 是**全量替换**语义（不在快照里的文件会被删）。拿它跑定向备份会误删用户的存档/assets —— 所以定向回滚独立实现，这也是本轮刻意不复用的地方。

### 真机结果
```
[OK] 版本下载完成 746,366,340 B / Fabric 0.20.1
[OK] 安装加载器 200 → recoveryPointId=loader-20261226-125816425（不再被 512MB 上限挡住）
[OK] 定向备份可回滚：POST restore-scoped → 200, restoredFiles=2
[OK] 回滚声明「只写不删」：只把备份里的文件写回；实例中的其它文件未改动、未删除。
[OK] 定向备份不进整份恢复点列表（count 1 -> 1，两者分开）

LOADER-RECOVERY RESULT=PASS passed=13/13 gaps=0
```

### 回归
`ScopedBackupTests` 2 条：只备份指定路径（assets/saves 不进备份）；回滚后**非备份文件既不被覆盖也不被删除**；首次安装前 `launcher_profiles.json` 不存在也不报错。

门禁：**C# 2254 / 前端 784 / CSS 71 / closure / v15 全绿**（`6ee3695` 刷新基线）。

## 第二十三轮追加（2026-12-27 00:20–00:40）：定向备份接上界面，真机 16/16

### 新增
- `GET /api/instances/{id}/recovery-points/scoped`（`LocalApiService.RecoveryPoints.ScopedList.cs`）：列出该实例的定向备份（backupId / createdAt / paths / fileCount / totalBytes / restoreScope 说明），清单缺失或损坏的目录直接跳过、不当可用备份展示。
- 日志与诊断页新增 **「加载器定向备份」面板**：逐条列出 backupId、文件数、字节数、备份范围，每条带「回滚（只写不删）」按钮；空态写明「暂无（安装加载器时会自动生成）」。
- 点击处理 → `POST .../recovery-points/{backupId}/restore-scoped` → toast「已回滚 …：写回 N 个文件；实例中的其它文件未改动、未删除。」
- 契约 `W2-3-SCOPED-UI`：钉住读列表、回滚按钮、restore-scoped 端点、以及「只写不删」文案必须出现。

### 真机（真实 746,366,340 B 下载 + 真装 Fabric 0.20.1 + 真实 WebView2 点击）
```
[OK] 安装加载器 → recoveryPointId=loader-20261226-163129585
[OK] 定向备份可回滚 → 200 restoredFiles=2
[OK] 回滚声明「只写不删」
[OK] UI：日志页面板列出该备份
[OK] UI：点击「回滚（只写不删）」
[OK] UI：回滚后提示写明「其它文件未改动、未删除」
     已回滚 loader-20261226-163129585：写回 2 个文件；实例中的其它文件未改动、未删除。

LOADER-RECOVERY RESULT=PASS passed=16/16 gaps=0
```

### 过程里踩到并修掉的两处
1. `ScopedBackup` 原声明是 `public static class`，新增分文件后必须 `partial` —— 编译当场报 CS0260。
2. 我把 `loadScopedBackups()` 插进 `if (tab === 'logs') { … }` 那行，打红了既有契约 `W2-4-LAUNCH-UI`（它按字面量断言整行）—— 已拆成独立一行调用，原契约一行未改。

门禁：**C# 2254 / 前端 785 / CSS 71 / closure / v15 全绿**（`db972bd` 刷新基线）。

## 第二十四轮追加（2026-12-27 00:40–00:55）：W3-1 补口——来源诊断保留「最近几次」，不再只留最后一条

### 缺口
`DownloadSourceDiagnostics` 每资源类只保留**一条最新记录**（`Records[resourceClass] = …`）。真机诊断时看不到过程：例如「失败两次 → 成功」，历史里只剩一条成功，用户和我们都无法判断是不是偶发。

### 实现
- 新增 `DownloadSourceDiagnostics.History.cs`：每资源类一条 `ConcurrentQueue<DownloadSourceEvent>`，**上限 20 条**（超出丢最旧）。
- `RecordSuccess` / `RecordFailure` 落记录的同时 `AppendEvent(...)`（含 at / 成功与否 / 命中主机 / 是否回退 / 尝试次数 / 错误）。
- `GET /api/diagnostics/download-sources` 的每条 record 增加 `history` 数组。
- 面板每条资源类额外渲染一行「最近 N 次：✓… ✗…」（只显示最近 5 条，避免刷屏），带 `data-source-history="true"`。
- 契约 `W3-1-SOURCE-HISTORY` + `api-smoke` 新增形状断言（records 每项必须有 `history` 数组）。

### 回归
`DownloadSourceHistoryTests` 3 条：
1. 「失败→失败→成功」三条都在，且成功那条 `UsedFallback=true`、`hitHost=mojang.example`；
2. 超过上限只留最近 20 条（最旧期望 `err5`、最新 `err24`）；
3. 资源类彼此隔离（minecraft-version 与 java 各一条）。

### 真机
`api-smoke` 真机跑：**33/33 PASS**，新增项 `[OK] 下载来源诊断：记录带 history 数组（不只最后一条） :: status=200`。

门禁：**C# 2257 / 前端 785 / CSS 71 / closure / v15 全绿**（`416a3c5` 刷新基线）。
