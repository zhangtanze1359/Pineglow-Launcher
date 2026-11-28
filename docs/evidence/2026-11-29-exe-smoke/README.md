# EVIDENCE · 发布形态 EXE 实机冒烟（2026-11-29）

目标提交：`52dd679`（main）· 产物：`Pineglow.Launcher.exe` 110,406,823 B（Release / win-x64 / 单文件自包含）
工作目录：`C:/Users/Administrator/AppData/Local/Temp/opencode/pineglow-smoke` 与 `pineglow-smoke2`（`portable.flag` 隔离配置）
浏览器：OpenCode 桌面浏览器（真实 Chrome，访问 `http://127.0.0.1:48123/`）

## 1. 启动与十视图

- `GET /api/health` → `{"ok":true,"pid":...}`；首页 UI 在真实浏览器渲染成功，标题 `Pineglow · 松光启动器`，无 JS 异常。
- 依次 `SG.goTo()` 10 个视图（home / installations / worlds / servers / content / skins / downloads / news / settings / playtime），DOM 均非空（4428 / 2052 / 706 / 770 / 33095 / 2719 / 17469 / 9296 / 5944 / 7084 字符）。
- 主链 API 200：`/api/state`、`/api/versions`、`/api/instances`、`/api/accounts`、`/api/stats`、`/api/downloads`、`/api/content/tasks`、`/api/news`、`/api/servers`。
- 浏览器控制台仅见图标代理 502/404（上游 CDN 不可达），无产品 JS 异常。

## 2. N10-01 下载→实例关联→真实启动（smoke）

- `POST /api/versions/download` 带 `versionId=1.12.2` + `instanceId=8a78498d…` → `queued` 且回显 `instanceId`。
- 任务进度从 0.01 → 1（含客户端 JAR、36 库文件、1305 资源文件；期间对 EOF 失败自动切源重试成功），最终 `status=completed`。
- 完成后实例 `minecraftVersion=1.12.2`、`baseMinecraftVersion=1.12.2`，任务 `resultInstanceId` 等于目标实例 —— **N10-01 验收标准达成**。
- `GET .../prelaunch-check` → `ok=true`。点击「开始游戏」后真实 `java` 进程启动（PID 46456，CPU 23.7s），实例 `lastLaunchTime` 写入、`playCount=1`。
- 客户端用 120s 超时等待时请求侧超时，但服务端仍完成启动；再次点击得到 400「该实例已在运行（进程 46456）」，反向证明启动确实生效。

## 3. 存档删除→恢复（数据安全）

- 在隔离游戏目录造 `saves/SmokeWorld/level.dat`，`GET .../saves` 列出该存档。
- `POST .../saves/SmokeWorld/delete` → `recoverable=true`、`recoveryId=20261128-160027-8aca8930`。
- `GET .../saves/recoveries` → `status=quarantined`、`fileCount=1`、`sizeBytes=6`。
- `POST .../saves/recoveries/{op}/restore` → `ok=true`；`GET .../saves` 再列出 SmokeWorld，恢复记录 `status=restored`。全链路成功。

## 4. 术语与新建配置弹窗

- 界面文案显示「新建游戏配置」「测试版（快照）」；新建弹窗含 3 张预设卡（原版纯净 / 流畅优化 / 模组探索）、自动推荐内存与 Java 摘要行、无版本时引导「先去下载版本」——N10-05 / N10-06b 生效。

## 5. 实机发现并修复的缺陷

返回已缓存首页（`SG.goTo('settings')` → `SG.goTo('home')`）时，首页「次游玩」仍显示 0，而 `/api/stats` 返回 `totalPlayCount=2`。原因：统计异步更新只写在 `renderHome()` 内，缓存视图不再调用该函数。
修复提交 `52dd679`：抽出 `refreshHomeStats()`，`renderHome()` 与 `goTo()` 进入首页时都调用，按导航代次丢弃迟到响应。重新打包 EXE 后复测：缓存返回首页显示「次游玩 2」——通过。

## 6. 门槛复核

修复后在隔离工作树 `final2-check` 以 `52dd679` 跑 `node scripts/gates.cjs`：

- 首次 C# 门 FAIL（900s）——原因是实机 EXE（PID 40588）仍在监听 48123，占用了测试内 LocalApiService 的端口；停掉实机进程后重跑。
- 第二次：**csharp PASS（100.6s，1541/0/0）、inventory PASS（525/0/0）、css-tokens PASS（78 token）、closure PASS**，exit 0。
- 基线随后刷新（`a7c5afb`）：C# 1541 / 前端 525。

这条也印证了 AGENTS 的纪律：测试数字必须在隔离工作树且端口未被占用时取得，不能引用被实机进程干扰的那次结果。

## 边界

- 未推送、未打 tag、未发 Release；`FormalPhaseApproval=NOT_GRANTED`。
- 未做完整游戏进入世界（无账号登录、无真实世界长期运行），仅验证到 Java 进程真实启动与统计计数落盘。
- 未做 PERF-00 真机 p50/p95 采样；图标代理 502/404 属上游网络环境，不是产品缺陷。
