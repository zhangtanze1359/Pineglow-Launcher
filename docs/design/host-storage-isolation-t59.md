# T-59 预研：新闻缓存与下载源按 host 隔离（最小方案）

> 状态：**预研方案，未实现**（2026-12-13）。范围只回答“改动面多大、测试点在哪”，不排期。
> 前提：T-30 第①②步已合入——域状态已在 `LocalApiDomains`（按 host），请求经
> `AsyncLocal` 绑定到当前 host（`Host`）。剩下两个进程级静态/全局路径：新闻磁盘缓存、下载源键。

## 1. 新闻磁盘缓存按 host 根（小）

### 现状

| 服务 | 构造点 | 默认缓存目录 |
|---|---|---|
| `MinecraftNewsService` | `LocalApiService.NewsService` getter（域注册表惰性） | `<配置>/cache`（`MinecraftNewsService.cs:287`，可传 `cacheDirectory`） |
| `NewsImageProxyService` | `LocalApiService.NewsImages` getter（域注册表惰性） | `<配置>/cache/news-images`（`NewsImageProxyService.cs:75`，可传 `cacheDirectory`） |

两个服务**实例已经按 host 一份**（T-30②），但构造时用的是同一全局默认目录：
两个 host 共享同一份磁盘缓存（内存缓存各一份、磁盘一份）。

### 最小改动（约 30 行 + 测试）

1. `StorageRoots` 加可选 `NewsCache` 根（仿 `Themes`：可空、默认空）；
   `Production()` 传 `<配置>/cache`（与现默认逐字一致，单宿主行为不变）。
2. 域注册表构造新闻服务时传入：
   `new MinecraftNewsService(..., cacheDirectory: NewsCacheRoot())`、
   `new NewsImageProxyService(cacheDirectory: Path.Combine(NewsCacheRoot(), "news-images"), ...)`，
   其中 `NewsCacheRoot()` = `Host.Dependencies.Roots.NewsCache`，空时回退现默认。
3. 给 `NewsImageProxyService` 补一个 internal 测试访问器（`MinecraftNewsService` 已有 `TestCacheDirectory`）。

### 测试点

- 双 host（沿用 `MultiHostIsolationTests` 夹具）：两边 `NewsImages` 缓存目录互不相同；
- 功能：host A 的图片代理写入缓存后，host B 读不到（miss），host A 命中；
- 单宿主回归：默认构造仍写 `<配置>/cache` 与 `<配置>/cache/news-images`（路径断言）。

## 2. MirrorHelper.SelectedKey 按 host（中）

### 现状

`MirrorHelper.SelectedKey` 是进程级静态字符串，被两类地方读写：

- **写**（仅两处，都在 `LocalApiService.Configuration`）：`LoadConfig()` 读迁移后写
  `SelectedKey = normalizedSource`；`SaveConfig()` 写 `SelectedKey = Normalize(...)`。
- **读**：`GET /api/sources` 的 `selected` 字段（`LocalApiService.Servers.cs:74`）；
  以及下载链路经 `MirrorHelper.Rewrite/CurrentSource`（`MinecraftDownloader`、
  `LoaderInstallHelper` 等在请求处理中调用）。

两个 host 的 `DownloadSource` 不同时，`SelectedKey` 会被后写者覆盖——这正是要隔离的点。

### 最小改动面（约 60-90 行 + 测试）

1. `LocalApiDomains` 加 `public string DownloadSourceKey { get; set; } = "official";`
2. `LoadConfig`/`SaveConfig` 在写静态的同时写当前 host 的域字段
   （`Host` 在请求上下文取 ambient host；非请求路径取默认 host，与现状一致）。
3. 请求路径的读取点改走域字段：
   - `HandleListSourcesAsync` 的 `selected` 改读 `Domains.DownloadSourceKey`；
   - `MirrorHelper` 增加一个按 host 取值的入口（如 `CurrentSourceFor(string key)`），
     下载类调用点在请求上下文用域字段、非请求调用（CLI/VerifyHost）回退静态——
     不动 `MirrorHelper` 的静态签名，避免全库改签名。
4. 静态 `SelectedKey` 保留（兼容非 host 调用方），但注释写明“仅非请求路径”。

### 测试点

- 双 host：A 配置 `downloadSource=bmclapi`、B=`official`，各自 `GET /api/sources` 的
  `selected` 互不影响（需先触发一次 `LoadConfig` 以写入域字段）；
- 下载 URL 改写：以 A 的 host 上下文调用 `Rewrite`，得到 bmclapi 镜像；切到 B 恢复 official；
- 单宿主回归：现有 `DownloadSource*` 系列用例不变（静态回退路径）。

## 3. 不做清单（本方案外）

- `ContentIconService.Default`、`SecretStore` override：仍是进程级单例，与缓存/下载源无关，另立项。
- 旧缓存迁移：默认路径不变时无需迁移；两个 host 从零开始各自写自己的根即可。

## 4. 风险

- 新闻缓存：`Production()` 路径必须与现状逐字一致，否则老用户缓存“看起来丢了”（实际只是换根，会重新拉取，可接受但要写明）。
- 下载源：`SelectedKey` 被少数非请求代码读（见上），漏改一处会继续读全局值——用双 host 测试兜住主要路径即可，不追求静态清零。
