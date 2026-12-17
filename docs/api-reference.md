# API 协议（LocalApiService）

> **最后核对日：2026-11-28（Wave4：§二端点表改为机器派生）**（对照 `dev/PineglowLauncher/Pineglow.Launcher.Services/LocalApiService*.cs`（19 个 partial）与 `Ui` 静态资源投放路径实测）。
> 协议约定：错误响应体含 `error` 或 `message` 字段；业务错误返回 400，未捕获异常返回 500。

## 一、基础信息

- 基址：`http://127.0.0.1:48123`（端口可用 `PINEGLOW_API_PORT` 覆盖）。
- 方法：GET / POST / DELETE / OPTIONS（OPTIONS 预检返回 204）。
- 响应头：`Cache-Control: no-store`。

### 1.1 会话令牌与来源校验（不要按「无鉴权」理解）

本地 API **不是**对任意网页开放的接口。实际机制如下（均可在源码定位）：

| 机制 | 实现位置 | 行为 |
|---|---|---|
| 进程内会话令牌 | `LocalApiService.SessionToken` = `RandomNumberGenerator.GetBytes(32)` 的十六进制串 | 每次进程启动重新生成，不落盘、不可预测 |
| 令牌注入前端 | 投放 `index.html` 时把 `__PINEGLOW_SESSION_TOKEN__` 占位符替换为真实令牌 | 前端从 meta 读取后作为请求头携带 |
| 每请求校验 | `HasValidSessionToken` → `IsValidSessionToken` | 除 `/api/health` 外全部端点要求 `X-Pineglow-Token`；用 `CryptographicOperations.FixedTimeEquals` 比较，先比长度再比内容，避免时序侧信道 |
| 无法设头部的场景 | `/skin-image`、`/api/content/icon` | 由 `<img src>` 加载，改接受 `?token=` 查询参数做等价校验 |
| Origin 白名单 | `IsAllowedOrigin` | 仅接受 `http` + 回环地址（`IPAddress.IsLoopback`）+ 端口等于本进程端口；无 Origin 头（同源导航、非浏览器客户端）放行 |
| CORS 回显 | `SetCors` | `Access-Control-Allow-Origin` 只回显**校验通过**的 Origin，不写 `*`；允许头固定为 `Content-Type, X-Pineglow-Token` |
| AI 出站域名 | `AiEndpointPolicy` 的代码内固定 HTTPS allowlist | 自定义端点不在 allowlist 内一律拒绝（`endpoint_not_allowed`） |
| AI 禁跟随重定向 | `OutboundHttp` 的 AI 具名客户端（`AllowAutoRedirect = false`） | 防止首跳白名单被 302/307/308 绕过 |
| 图片出站域名 | `ContentIconService.AllowedHosts` + `IsAllowedUri`/`IsAllowedHost` | 内容图标与皮肤图只允许白名单主机与 http/https |
| 路径越界 | `PathSafetyGuard` | 所有由请求参数拼接的文件路径统一做越界校验 |

> 早期文档写的「CORS `*` 全放开、无令牌」与代码相反，已按上表更正。安全评审请以源码为准，不要引用历史结论。
> 若后续把令牌改为可配置或持久化，**必须**同步改动本节，并说明密钥的保存位置与轮换方式。
- 前端封装：`ui/js/api.js` 的 `_req`（GET）/ `_post`（POST），`live` 走 HTTP、`_mock` 走内存。

## 二、完整端点表

### 系统
<!-- API-TABLE-BEGIN -->
> 口径说明：下表由 `scripts/gen-api-reference.cjs` 从
> `LocalApiService.Routing.cs` 的 `ApiRoute` 登记逐条派生（2026-12-15 实测 135 条），"用途"列沿用旧文档可匹配行的描述、新端点暂用代码里的业务意图。
> 参数段按位置标注（`{p2}` = 第 2 段，handlers 里即 `s[2]`）；以 `/…` 结尾的是区间兜底路由。
>
### 系统
| 端点 | 方法 | 用途 |
|---|---|---|
| `/api/config` | POST | 写 config.json（全量落盘）；`aiProviders` 整体替换并按 id 合并 SecretStore 密钥，缺失 id 视为删除，`selectedAiProviderId` 选定当前诊断提供商；`selectedInstanceId` 持久化选中实例（必须是当前 `instances` 中已存在的 id；空值/非字符串/不存在返回 400 且原值不变） |
| `/api/game-status` | GET | 游戏运行状态 |
| `/api/health/…` | GET | 存活检查 |
| `/api/java` | GET | Java 检测（installations 列表） |
| `/api/logs` | POST | 打开日志目录（explorer/xdg-open） |
| `/api/logs/open` | POST | 打开日志目录（带 open 段） |
| `/api/logs/tail` | GET | 读取日志尾部（只读） |
| `/api/state` | GET | 全局状态（version/pid/config/instances/accounts/java）；config 含 `aiProviders[]`（id/name/baseUrl/model/keyConfigured，无 key 明文）+ `selectedAiProviderId` |
| `/api/stats` | GET | 游玩统计 |

### 实例（`/api/instances`）
| 端点 | 方法 | 用途 |
|---|---|---|
| `/api/instances` | GET | 实例列表 / 新建 |
| `/api/instances` | POST | 实例列表 / 新建 |
| `/api/instances/import` | POST | 拖拽/选文件导入实例包 |
| `/api/instances/import/cancel` | POST | 取消导入 |
| `/api/instances/import/upload-begin` | POST | 开始分块导入 |
| `/api/instances/import/upload-chunk` | POST | 追加分块 |
| `/api/instances/import/upload-finish` | POST | 完成分块导入 |
| `/api/instances/register` | POST | 把已存在的游戏目录挂回实例列表（MR03）。只新增配置记录，**不创建/移动/删除任何文件**；目录不存在或已在列表中返回 400 |
| `/api/instances/{p2}` | GET | 实例详情 |
| `/api/instances/{p2}/auto-backup/cancel` | POST | 取消退出后自动备份 |
| `/api/instances/{p2}/auto-backup/retry` | POST | 重试退出后自动备份 |
| `/api/instances/{p2}/backups/rotate` | POST | 备份轮换清理旧备份 |
| `/api/instances/{p2}/bisect` | GET | **MR07**：查询是否有未完成的二分定位会话（只读）。返回 `pending/sessionId/status/step/rounds/conflicts[]/canRestore/canContinue`；`conflicts` 是磁盘与落盘记录的逐项差异，不靠文件名猜 |
| `/api/instances/{p2}/bisect/giveup` | POST | 放弃定位：恢复启用时全部 Mod，结束会话。**MR06**：**只有恢复逐项核对通过才移除会话**；恢复失败返回 409 并保留会话（`needsRecovery=true`），修好磁盘后可重试 |
| `/api/instances/{p2}/bisect/resume` | POST | **MR07**：处理未完成会话。body `{"action":"restore"}` 只把本会话开始时启用的文件恢复为启用态（不启用用户原本禁用的 Mod、不删除后加入的文件）；`{"action":"continue"}` 仅在磁盘与记录逐项一致时按记录重建会话。有冲突时返回 409 并列出 `conflicts[]` |
| `/api/instances/{p2}/bisect/start` | POST | 开始 Mod 二分定位：取启用 Mod 建会话，禁用半区写盘，返回 `step/candidates/disabledHalf/waitingForReport`。**MR06**：任一文件禁用失败时返回 **409**（不再报"本轮已就绪"），body 带 `needsRecovery/recoveryError/files[]`；此时不接受测试反馈 |
| `/api/instances/{p2}/bisect/test` | POST | 上报本轮测试结果 `{crashed:bool, step?}`：未结束则继续禁用下一半区，结束返回 `culprit` 并恢复全部 Mod。**MR06**：`step` 与当前轮次不符（双击/重复提交）返回 409 且不推进；`needsRecovery` 期间返回 409 且不收窄候选 |
| `/api/instances/{p2}/delete` | POST | 从列表移除实例（MR03）。**只删配置记录，不删游戏目录、存档与 Mod**；返回 `keptFiles/gameDirectory/savesCount/sharedDirectory`，可用 `register` 挂回。正在进行 Mod 二分定位时返回 400 |
| `/api/instances/{p2}/diagnose` | POST | AI 崩溃诊断（规则引擎 + AI 增强，AI 失败/未配置返回 200 + `ai:null` 降级；`configured` 基于选中 provider 的 BaseUrl 非空，Ollama 免 Key；成功时返回 `suspectMods`（AI 从已安装 Mod 列表识别的嫌疑文件，前端可一键禁用）） |
| `/api/instances/{p2}/diagnose/cancel` | POST | 取消 AI 诊断 |
| `/api/instances/{p2}/diagnose/export` | GET | **MR08**：导出报告。查询参数 `reportId`、`format=md\|json`、`includeEvidence=0\|1`。导出物已脱敏（token/API Key/authorization/session/地址/用户路径/provider URL），保留类名与 Mod 名；证据摘录默认不含，需 `includeEvidence=1` 且诊断时开启 `DiagnosticKeepEvidence` 才有内容 |
| `/api/instances/{p2}/diagnose/history` | GET | **MR08**：诊断历史列表（只读本地）。返回 `limit/retentionDays/overLimitCount/olderThanRetentionCount/notice` 与逐条摘要；**超量/超期只提示、不自动删除**，避免静默丢掉待恢复证据 |
| `/api/instances/{p2}/duplicate` | POST | 复制实例配置 |
| `/api/instances/{p2}/export` | GET | 导出实例 |
| `/api/instances/{p2}/export-mrpack` | GET | 导出实例 .mrpack |
| `/api/instances/{p2}/export-script` | GET | 导出启动脚本 |
| `/api/instances/{p2}/force-stop` | POST | 强制结束游戏进程 |
| `/api/instances/{p2}/graphics-api/prefer-opengl` | POST | 切图形 API 到 Prefer OpenGL（T-64） |
| `/api/instances/{p2}/install-loader` | POST | 给实例安装加载器 |
| `/api/instances/{p2}/java/install-required` | POST | 下载并应用要求的 Java（T-65） |
| `/api/instances/{p2}/launch` | POST | 启动游戏 |
| `/api/instances/{p2}/mods` | GET | Mod 列表 |
| `/api/instances/{p2}/mods/batch-update` | POST | **D3③ 批量更新**：body `{ items: [{ fileName, newFileBase64? , downloadUrl?, expectedSha1?, version? }] }`。`downloadUrl` 由**服务端**下载（仅 https + 白名单主机，见 `ModContentService.AllowedDownloadHosts`），`expectedSha1` 只用于确认取到的是那个版本；写入时用的 `expectedSha256` 一律是服务端算出来的值。建任务后立刻返回 **202 + jobId + items 状态**；执行是逐项调用上面的单条事务化替换。判定（失败即停/取消停后续）在 `BatchUpdatePlanner`（纯函数） |
| `/api/instances/{p2}/mods/batch-update/{p5}` | GET | 批次状态快照：`state`（running/cancelling/ok/partial/cancelled/undone/empty）、每项状态、失败项与原因 |
| `/api/instances/{p2}/mods/batch-update/{p5}/cancel` | POST | 取消：**当前项跑完即停**，其后 Pending 变 Skipped（不在项内部硬中断，避免半写文件） |
| `/api/instances/{p2}/mods/batch-update/{p5}/undo` | POST | 逐项撤销：按恢复区 `operationId` 还原旧文件；**先校验目标仍是本批次写入的版本**，被外部改过则该项报 `target-modified` 并拒绝覆盖 |
| `/api/instances/{p2}/mods/import` | POST | 导入本地 Mod |
| `/api/instances/{p2}/mods/updates` | GET | **D3③ 更新检查**：逐项查最新兼容版本（Modrinth/CurseForge，按实例的 MC 版本与加载器），再用纯函数 `ModUpdatePlanner` 判定。返回 `candidates[]`（含 `latestVersionId/downloadUrl/sha1`）与三类跳过计数（`noMetadata/upToDate/noDownload`）。单个项目查询失败按跳过处理，不让整批 500 |
| `/api/instances/{p2}/mods/{p4}/delete` | POST | 删除 Mod |
| `/api/instances/{p2}/mods/{p4}/replace` | POST | **事务化替换/更新（MR05）**：body `{ newFileBase64, expectedSha256? }`。新包先落 staging 并核对 SHA256，通过后才隔离旧包 → 写新包 → 写元数据；任一步失败回滚到旧版本并返回 400（`hash_mismatch`/`commit_failed`/`metadata_failed`/`replace_in_progress` 等）。旧文件是禁用态时新版本保持禁用；成功返回 `operationId` 作为撤销句柄 |
| `/api/instances/{p2}/mods/{p4}/toggle` | POST | 启用/禁用 Mod |
| `/api/instances/{p2}/open-directory` | POST | 打开实例游戏目录 |
| `/api/instances/{p2}/pick-java` | POST | 手选 Java（宿主对话框） |
| `/api/instances/{p2}/prelaunch-check` | GET | 启动前环境检查 |
| `/api/instances/{p2}/recovery` | GET | 恢复区列表（MR04）：逐条给出 `operationId/status/createdAt/expiresAt/totalBytes` 与每个文件的 `relativePath/state/sha256`；只读，不触碰游戏文件 |
| `/api/instances/{p2}/recovery/{p4}/restore` | POST | 把一次隔离操作的文件恢复到原位置（MR04）。默认**不覆盖**同名现有文件（报 `conflict`）；重复恢复幂等（`already_restored`）。**MR05 撤销**：body 传 `{"overwrite":true}` 才会覆盖回旧版本（"撤销本次更新"） |
| `/api/instances/{p2}/repair` | POST | 补齐实例运行文件 |
| `/api/instances/{p2}/resourcepacks` | GET | 资源包列表 |
| `/api/instances/{p2}/resourcepacks/delete` | POST | 删除资源包（body `{ fileName }`；只删 `resourcepacks/` 内同名文件） |
| `/api/instances/{p2}/resourcepacks/import` | POST | 导入本地资源包（body `{ fileName, base64 }`；仅 .zip，根目录必须有 `pack.mcmeta`，落 `resourcepacks/`） |
| `/api/instances/{p2}/resourcepacks/open` | POST | 打开资源包目录 |
| `/api/instances/{p2}/saves` | GET | 存档列表 / 操作 |
| `/api/instances/{p2}/saves/recoveries` | GET | 已删除存档（可恢复）列表 |
| `/api/instances/{p2}/saves/recoveries/{p5}/purge` | POST | 永久清理存档恢复副本 |
| `/api/instances/{p2}/saves/recoveries/{p5}/restore` | POST | 恢复已删除的存档 |
| `/api/instances/{p2}/saves/{p4}/backup` | POST | 创建存档备份 |
| `/api/instances/{p2}/saves/{p4}/backups` | GET | 备份列表 |
| `/api/instances/{p2}/saves/{p4}/backups/{p6}/restore` | POST | 恢复备份 |
| `/api/instances/{p2}/saves/{p4}/delete` | POST | 删除存档（**不是** `DELETE`） |
| `/api/instances/{p2}/saves/{p4}/open` | POST | 打开存档目录（explorer/xdg-open） |
| `/api/instances/{p2}/screenshots` | GET | 截图列表 |
| `/api/instances/{p2}/screenshots/delete` | POST | 批量删除截图 |
| `/api/instances/{p2}/screenshots/open` | POST | 打开截图或截图目录 |
| `/api/instances/{p2}/screenshots/{p4}/file` | GET | 读取截图文件 |
| `/api/instances/{p2}/settings` | POST | 更新实例设置 |
| `/api/instances/{p2}/shaderpacks` | GET | 光影列表 |
| `/api/instances/{p2}/shaderpacks/delete` | POST | 删除光影包（body `{ fileName }`；只删 `shaderpacks/` 内同名文件） |
| `/api/instances/{p2}/shaderpacks/import` | POST | 导入本地光影包（body `{ fileName, base64 }`；仅 .zip，`shaders/` 下必须有着色器源码，落 `shaderpacks/`） |
| `/api/instances/{p2}/shaderpacks/open` | POST | 打开光影目录 |
| `/api/instances/{p2}/stop` | POST | 结束游戏 |

### 账号（`/api/accounts`）
| 端点 | 方法 | 用途 |
|---|---|---|
| `/api/accounts` | GET | 账号列表 + capes |
| `/api/accounts/authlib` | POST | Authlib 外置登录 |
| `/api/accounts/microsoft/device` | POST | 微软设备码登录：创建会话，返回 userCode/verificationUri |
| `/api/accounts/microsoft/poll` | POST | 轮询设备码登录结果（pending/completed/failed） |
| `/api/accounts/microsoft/…` | POST | 微软登录（旧路径） |
| `/api/accounts/offline` | POST | 添加离线账号 |
| `/api/accounts/refresh-skin` | POST | 刷新皮肤 |
| `/api/accounts/select` | POST | 切换账号 |
| `/api/accounts/skin` | POST | 上传皮肤（pngBase64 + slim） |
| `/api/accounts/{p2}` | DELETE | 删除账号 |
| `/api/accounts/{p2}/cape-image` | GET | 账号披风图 |
| `/api/accounts/{p2}/skin-image` | GET | 账号皮肤图 |

### 版本（`/api/versions`）
| 端点 | 方法 | 用途 |
|---|---|---|
| `/api/versions` | GET | 版本列表 |
| `/api/versions/download` | POST | 触发版本下载 |
| `/api/versions/remote` | GET | 远程版本清单 |
| `/api/versions/{p2}` | DELETE | 删除本地版本 |

### 下载任务
| 端点 | 方法 | 用途 |
|---|---|---|
| `/api/downloads` | GET | 版本下载任务状态（轮询） |
| `/api/downloads/{p2}/pause` | POST | 暂停下载 |
| `/api/downloads/{p2}/resume` | POST | 继续下载 |
| `/api/downloads/{p2}/retry` | POST | 重试下载 |

### 内容（Mod/整合包/资源）
| 端点 | 方法 | 用途 |
|---|---|---|
| `/api/content` | GET | 内容搜索（无子路径） |
| `/api/content/icon` | GET | 内容图标 |
| `/api/content/install` | POST | 入队内容安装（Mod/整合包/光影/资源） |
| `/api/content/search` | GET | 内容搜索 |
| `/api/content/tasks` | GET | 内容安装任务状态（轮询） |

### 更新（`/api/update`）
| 端点 | 方法 | 用途 |
|---|---|---|
| `/api/update` | GET | 更新状态 |
| `/api/update/apply` | POST | 应用更新（重启生效） |
| `/api/update/check` | GET | 检查更新（updateUrl 读 config.json） |
| `/api/update/download` | POST | 下载更新包 |

### 下载源（`/api/sources`）
| 端点 | 方法 | 用途 |
|---|---|---|
| `/api/sources` | GET | 下载源列表 + 测速 |
| `/api/sources/auto-select` | POST | 兼容保留：只测速并返回建议，不再改配置（v1.0.11 起停用自动换源） |
| `/api/sources/select` | POST | 切换下载源 |

### 服务器（`/api/servers`）
| 端点 | 方法 | 用途 |
|---|---|---|
| `/api/servers` | GET | 收藏服务器列表 / 新增 |
| `/api/servers` | POST | 收藏服务器列表 / 新增 |
| `/api/servers/{p2}/delete` | POST | 删除服务器 |
| `/api/servers/{p2}/ping` | POST | 服务器状态 Ping |

### 世界 / 存档 / 资讯 / 反馈
| 端点 | 方法 | 用途 |
|---|---|---|
| `/api/feedback` | POST | 提交反馈 |
| `/api/feedback/last` | GET | 最近一条反馈 |
| `/api/news` | GET | 新闻列表 |
| `/api/worlds` | GET | 世界/存档列表 |

### 其他（`onboarding`）
| 端点 | 方法 | 用途 |
|---|---|---|
| `/api/onboarding/scan` | GET | 扫描已有游戏目录 |

### 其他（`loaders`）
| 端点 | 方法 | 用途 |
|---|---|---|
| `/api/loaders` | GET | 加载器版本列表 |
| `/api/loaders/availability` | GET | 加载器可用性聚合（T-73） |

### 其他（`news-image`）
| 端点 | 方法 | 用途 |
|---|---|---|
| `/api/news-image` | GET | 新闻配图 |

### 其他（`news-open`）
| 端点 | 方法 | 用途 |
|---|---|---|
| `/api/news-open` | POST | 受控打开新闻外链 |

### 其他（`theme`）
| 端点 | 方法 | 用途 |
|---|---|---|
| `/api/theme/apply` | POST | 应用主题 |
| `/api/theme/assets` | POST | 导入主题资产 |
| `/api/theme/assets/{p3}` | GET | 读取主题资产 |
| `/api/theme/import` | POST | 导入主题包 .pgtheme |
| `/api/theme/profiles` | GET | 主题列表 |
| `/api/theme/profiles` | POST | 创建主题 |
| `/api/theme/profiles/{p3}` | PUT | 更新主题 |
| `/api/theme/profiles/{p3}` | DELETE | 删除主题 |
| `/api/theme/profiles/{p3}/export` | GET | 导出主题包 .pgtheme |

### 其他（`storage`）
| 端点 | 方法 | 用途 |
|---|---|---|
| `/api/storage` | GET | 存储占用 |
| `/api/storage/clean` | POST | 清理缓存与日志 |

<!-- API-TABLE-END -->

## 三、路由实现逻辑（表驱动）

**2026-11-06（M1-1）起不再是手工 `if` 链**：路由集合是一份可枚举的 `ApiRoute` 表，
位于 `dev/PineglowLauncher/Pineglow.Launcher.Services/LocalApiService.Routing.cs`。

```
seg = path.Trim('/').Split('/')   // ["api", "instances", "{id}", "launch", ...]
→ LocalApiService.ResolveRoute(method, seg)   // 取第一个命中项
→ route.Handler(context, seg)
→ 未命中：末尾兜底 404（"未找到接口：{method} {path}"）
```

- 一条路由 = 方法 + 段数区间（`MinSegments`/`MaxSegments`）+ 段索引→字面值 + handler，
  由 `ApiRoute.Exact` / `ApiRoute.Range` 声明。
- **顺序即优先级**：`ResolveRoute` 取第一个命中项，与原手工 `if` 链语义一致。
  典型约束：`instances/{id}/diagnose/cancel`（5 段）必须早于通用 `diagnose`（4 段）；
  `accounts/microsoft/device|poll` 必须早于 `accounts/microsoft` 的任意长度兜底。
- 路由项 **101 条**（2026-12-09 实测 `node scripts/gen-api-inventory.cjs`；旧文记的 88 条是 2026-11-28 的值）。
- 异常：`InvalidOperationException` → 400（业务错误）；其他 → 500。

> **为什么改表**：2026-10-03 出过一次真实事故——要求段长 5/6/8 的 4 组守卫被嵌进
> 约束「段长 4」的块内，条件恒假，**10 条路由永久 404**，当时 796 个绿色测试毫无感知。
> 根因不是写错，而是"路由集合只存在于执行路径里"，没有可枚举、可断言、可对着文档核对的清单。

**新增接口的接入点**：在 `BuildRoutes()` 里加一行 `r.Add(ApiRoute.Exact(...))`，
并在对应域文件（`LocalApiService.<Domain>.cs`）里新增 `HandleXxxAsync`。
**漏登记会被 `ApiRouteInventoryTests` 抓到**——那条测试会枚举 `Routes` 并逐条断言可达性。

## 四、关键坑点

1. **camelCase JSON**：后端反序列化请求体时 `System.Text.Json` 需 `PropertyNameCaseInsensitive=true`；前端统一发 camelCase。
2. **下载/内容安装是异步任务**：`/api/content/install`、`/api/versions/download` 只负责**入队并立即返回**，真正执行在后台任务，进度靠轮询 `/api/content/tasks`、`/api/downloads`。**不要阻塞请求体等待完成**。
3. **配置全量落盘**：`/api/config` POST 是覆盖式写 `config.json`，前端 patch 需先读 `/api/state` 再合并提交。
4. **错误语义**：400 表示业务校验失败（如"实例不存在"），前端按 `error`/`message` 字段提示即可。

## 五、前端调用约定

- `api.js` `live` 分支每个方法对应一个端点；`_mock` 分支返回同形状的伪造数据。
- 新增端点时，前端 `live` + `_mock` 都要补，否则 `file://` 降级会报错。
- 静态资源（HTML/CSS/JS）由同一 `HttpListener` 托管，路径穿越已防护（`Path.GetFullPath` 校验前缀）。
