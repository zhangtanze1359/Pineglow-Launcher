using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 路由表与请求分发。
/// <para>
/// 路由表是**唯一**可枚举的端点清单（M1-1 改造结果）。**顺序即优先级**：取第一个命中项。
/// 新增端点必须在此登记，否则 <c>ApiRouteInventoryTests</c> 抓不到、文档也对不上。
/// </para>
/// </summary>
public static partial class LocalApiService
{
	/// <summary>
	/// 本地 API 路由表。**顺序即优先级**：取第一个命中项，与原先手写 if 链的语义一致。
	///
	/// **M1-1（2026-11-06）改造说明**：原先这里有 516 行 `if (seg.Length == N &amp;&amp; seg[1].Equals(...))`
	/// 手工分支。2026-10-03 出过一次真实事故——4 组要求长度 5/6/8 的守卫被嵌套进约束「长度 4」的
	/// 块内，条件恒假 ⇒ 10 条路由永远落到末尾 404，而当时 796 个绿色测试毫无感知。
	/// 根因不是"写错了"，而是这种结构**无法被机器检查**：路由集合只存在于执行路径里，
	/// 没有可枚举、可断言、可对着文档核对的清单。
	///
	/// 改成表之后：长度与段名约束在同一行内说完，不可能"嵌套出恒假条件"；
	/// 新增路由必须显式登记，漏登记会被 <c>ApiRouteInventoryTests</c> 抓到。
	/// </summary>
	internal static readonly IReadOnlyList<ApiRoute> Routes = BuildRoutes();

	private static List<ApiRoute> BuildRoutes()
	{
		// 段 0 恒为 "api"。{n} 表示该位置为路径参数。
		const int Any = 64; // "任意长度"的统一上界，避免引入 int.MaxValue 这类哨兵值。

		var r = new List<ApiRoute>();

		/* ---------- 系统 ---------- */

		// 存活检查：原条件为 seg.Length >= 2，保持"前缀匹配"语义不变。
		r.Add(ApiRoute.Range("GET", 2, Any, "存活检查", (ctx, _) => WriteHealthAsync(ctx.Response), (1, "health")));
		r.Add(ApiRoute.Exact("GET", 2, "全局状态", (ctx, _) => HandleGetStateAsync(ctx.Response), (1, "state")));
		// N09-09 补充（游戏退出显式提示）：轻量「最近一次游戏退出」状态。
		// 与 /api/state 分开：state 要扫 Java/存档/Mod，本端点只读运行注册表，
		// 供前端启动后观察窗口低频轮询，不给已知的首屏瓶颈加负担。
		r.Add(ApiRoute.Exact("GET", 2, "游戏运行状态", (ctx, _) => HandleGameStatusAsync(ctx.Request, ctx.Response), (1, "game-status")));
		r.Add(ApiRoute.Exact("POST", 2, "打开日志目录", (ctx, _) => HandleOpenLogDirectoryAsync(ctx.Request, ctx.Response), (1, "logs")));
		// 2026-11-24（前后端对应审计发现的真实 404）：前端 openLogDirectory() 调的是
		// POST /api/logs/open（3 段），而这里只注册了 2 段的 /api/logs —— 无 Range 兜底，
		// 该端点必然 404。补上 3 段路由指向同一处理器（两个路径都接受，向后兼容）。
		r.Add(ApiRoute.Exact("POST", 3, "打开日志目录（带 open 段）", (ctx, _) => HandleOpenLogDirectoryAsync(ctx.Request, ctx.Response), (1, "logs"), (2, "open")));
		// T-29 只读日志查看器：仅允许读已知启动器/游戏 latest.log 尾部，支持行数/关键字/级别过滤。
		r.Add(ApiRoute.Exact("GET", 3, "读取日志尾部（只读）", (ctx, _) => HandleGetLogTailAsync(ctx.Request, ctx.Response), (1, "logs"), (2, "tail")));

		/* ---------- 实例 ---------- */

		// 首次打开：扫描已有 .minecraft / PCL2 / HMCL 目录（只登记，不搬文件）。
		r.Add(ApiRoute.Exact("GET", 3, "扫描已有游戏目录", (ctx, _) => HandleOnboardingScanAsync(ctx.Response), (1, "onboarding"), (2, "scan")));

		r.Add(ApiRoute.Exact("GET", 2, "实例列表", (ctx, _) => HandleListInstancesAsync(ctx.Response), (1, "instances")));
		r.Add(ApiRoute.Exact("POST", 2, "创建实例", (ctx, _) => HandleCreateInstanceAsync(ctx.Request, ctx.Response), (1, "instances")));
		r.Add(ApiRoute.Exact("GET", 3, "实例详情", (ctx, s) => HandleInstanceDetailAsync(ctx.Response, s[2]), (1, "instances")));
		r.Add(ApiRoute.Exact("POST", 3, "导入整合包", (ctx, _) => HandleImportInstanceAsync(ctx.Request, ctx.Response), (1, "instances"), (2, "import")));
		r.Add(ApiRoute.Exact("POST", 4, "取消导入", (ctx, _) => HandleCancelImportAsync(ctx.Request, ctx.Response), (1, "instances"), (2, "import"), (3, "cancel")));
		// 分块上传（2026-11-24 用户反馈：>24 MiB 的整合包走 base64-JSON 会被 32 MiB 请求体上限拒绝）。
		// begin/chunk/finish 三段：chunk 每块自身仍走 JSON+base64，但单块远小于 32 MiB，
		// 服务端边收边落盘，最终 zip 不再受整包 base64 膨胀的影响。
		r.Add(ApiRoute.Exact("POST", 4, "开始分块导入", (ctx, _) => HandleImportUploadBeginAsync(ctx.Request, ctx.Response), (1, "instances"), (2, "import"), (3, "upload-begin")));
		r.Add(ApiRoute.Exact("POST", 4, "追加分块", (ctx, _) => HandleImportUploadChunkAsync(ctx.Request, ctx.Response), (1, "instances"), (2, "import"), (3, "upload-chunk")));
		r.Add(ApiRoute.Exact("POST", 4, "完成分块导入", (ctx, _) => HandleImportUploadFinishAsync(ctx.Request, ctx.Response), (1, "instances"), (2, "import"), (3, "upload-finish")));
	r.Add(ApiRoute.Exact("GET", 4, "导入后台任务状态（只读）", (ctx, _) => HandleImportStatusAsync(ctx.Request, ctx.Response), (1, "instances"), (2, "import"), (3, "status")));
		r.Add(ApiRoute.Exact("POST", 3, "重新挂回磁盘上的游戏目录", (ctx, _) => HandleRegisterInstanceAsync(ctx.Request, ctx.Response), (1, "instances"), (2, "register")));
		// 实例级设置：目录 / Java / 内存 / 窗口 / 退出后自动备份。
		// 以下四条与 /delete、/launch 保持同一形状：4 段、实例 id 在第 2 段、动作名在第 3 段。
		// 2026-12-09（issue #4）：它们曾被登记成 3 段 `/api/instances/<action>`，把字面动作名
		// 当成了实例 id；前端 ui/js/api.js 一直调用 `/api/instances/{id}/<action>`，于是
		// 保存设置 / 复制配置 / 打开目录 / 修复文件 四个按钮在真实界面里全部 404。
		r.Add(ApiRoute.Exact("POST", 4, "更新实例设置", (ctx, s) => HandleUpdateInstanceSettingsAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "settings")));
		// T-28 手选 Java：宿主原生对话框选 java.exe / JDK 目录，校验后按实例保存。
		r.Add(ApiRoute.Exact("POST", 4, "手选 Java（宿主对话框）", (ctx, s) => HandlePickInstanceJavaAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "pick-java")));
		// 复制配置：只复制配置项，不复制文件，共用原配置的游戏目录。
		r.Add(ApiRoute.Exact("POST", 4, "复制实例配置", (ctx, s) => HandleDuplicateInstanceAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "duplicate")));
		r.Add(ApiRoute.Exact("POST", 4, "打开实例游戏目录", (ctx, s) => HandleOpenInstanceDirectoryAsync(ctx.Response, s[2]), (1, "instances"), (3, "open-directory")));
		r.Add(ApiRoute.Exact("POST", 5, "下载并应用要求的 Java（T-65）", (ctx, s) => HandleInstallRequiredJavaAsync(ctx.Response, s[2]), (1, "instances"), (3, "java"), (4, "install-required")));
		r.Add(ApiRoute.Exact("POST", 5, "切图形 API 到 Prefer OpenGL（T-64）", (ctx, s) => HandleFixGraphicsApiPreferOpenGlAsync(ctx.Response, s[2]), (1, "instances"), (3, "graphics-api"), (4, "prefer-opengl")));
		r.Add(ApiRoute.Exact("POST", 4, "补齐实例运行文件", (ctx, s) => HandleRepairInstanceAsync(ctx.Response, s[2]), (1, "instances"), (3, "repair")));
		r.Add(ApiRoute.Exact("GET", 4, "导出实例", (ctx, s) => HandleExportInstanceAsync(ctx.Response, s[2]), (1, "instances"), (3, "export")));
		// T-85：导出 Modrinth .mrpack（modrinth.index.json + overrides/，排除缓存目录）。
		r.Add(ApiRoute.Exact("GET", 4, "导出实例 .mrpack", (ctx, s) => HandleExportModrinthPackAsync(ctx.Response, s[2]), (1, "instances"), (3, "export-mrpack")));
		// T-26：导出启动脚本（只允许离线账号；在线账号 409 + 明确原因）。
		r.Add(ApiRoute.Exact("GET", 4, "导出启动脚本", (ctx, s) => HandleExportScriptAsync(ctx.Response, s[2]), (1, "instances"), (3, "export-script")));
		r.Add(ApiRoute.Exact("POST", 4, "给实例安装加载器", (ctx, s) => HandleInstallLoaderAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "install-loader")));

		// 诊断取消必须先于任何更宽松的 diagnose 匹配。
		r.Add(ApiRoute.Exact("POST", 5, "取消 AI 诊断", (ctx, s) => HandleCancelDiagnoseAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "diagnose"), (4, "cancel")));
		r.Add(ApiRoute.Exact("GET", 5, "诊断历史", (ctx, s) => HandleDiagnoseHistoryAsync(ctx.Response, s[2]), (1, "instances"), (3, "diagnose"), (4, "history")));
		r.Add(ApiRoute.Exact("GET", 5, "诊断报告导出", (ctx, s) => HandleDiagnoseExportAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "diagnose"), (4, "export")));

		// 退出后自动备份：运行中取消 + 失败/超时后重试（T-02）。
		r.Add(ApiRoute.Exact("POST", 5, "取消退出后自动备份", (ctx, s) => HandleCancelAutoBackupAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "auto-backup"), (4, "cancel")));
		r.Add(ApiRoute.Exact("POST", 5, "重试退出后自动备份", (ctx, s) => HandleRetryAutoBackupAsync(ctx.Response, s[2]), (1, "instances"), (3, "auto-backup"), (4, "retry")));

		// 存档：备份 / 删除 / 打开目录 / 备份列表（长度 6）
		r.Add(ApiRoute.Exact("POST", 6, "创建存档备份", (ctx, s) => HandleCreateSaveBackupAsync(ctx.Response, s[2], s[4]), (1, "instances"), (3, "saves"), (5, "backup")));
		r.Add(ApiRoute.Exact("POST", 6, "删除存档", (ctx, s) => HandleDeleteSaveAsync(ctx.Response, s[2], s[4]), (1, "instances"), (3, "saves"), (5, "delete")));
		r.Add(ApiRoute.Exact("POST", 6, "打开存档目录", (ctx, s) => HandleOpenSaveDirectoryAsync(ctx.Response, s[2], s[4]), (1, "instances"), (3, "saves"), (5, "open")));
		r.Add(ApiRoute.Exact("GET", 6, "存档备份列表", (ctx, s) => HandleListSaveBackupsAsync(ctx.Response, s[2], s[4]), (1, "instances"), (3, "saves"), (5, "backups")));
		// T-88：备份轮换（按份数/容量上限清理旧备份；需 confirm=true，逐条写日志）。
		r.Add(ApiRoute.Exact("POST", 5, "备份轮换清理旧备份", (ctx, s) => HandleRotateBackupsAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "backups"), (4, "rotate")));
		// M2-1① 存档可恢复删除：已删除（可恢复）列表 / 恢复 / 永久清理。
		// 段数刻意与 "backups" 区分开：备份是"按存档目录"的（saves/{folder}/backups，6/8 段），
		// 恢复区是"实例级"的（saves/recoveries，5/7 段）——这里曾经照抄了备份的段数，
		// 于是前端请求 /saves/recoveries 一直 404（真机九页验收的 worlds 页错误态就是它）。
		r.Add(ApiRoute.Exact("GET", 5, "已删除存档（可恢复）列表", (ctx, s) => HandleListSaveRecoveriesAsync(ctx.Response, s[2]), (1, "instances"), (3, "saves"), (4, "recoveries")));
		r.Add(ApiRoute.Exact("POST", 7, "恢复已删除的存档", (ctx, s) => HandleRestoreSaveRecoveryAsync(ctx.Response, s[2], s[5]), (1, "instances"), (3, "saves"), (4, "recoveries"), (6, "restore")));
		r.Add(ApiRoute.Exact("POST", 7, "永久清理存档恢复副本", (ctx, s) => HandlePurgeSaveRecoveryAsync(ctx.Response, s[2], s[5]), (1, "instances"), (3, "saves"), (4, "recoveries"), (6, "purge")));
		r.Add(ApiRoute.Exact("POST", 8, "从备份恢复存档", (ctx, s) => HandleRestoreSaveBackupAsync(ctx.Response, s[2], s[4], s[6]), (1, "instances"), (3, "saves"), (5, "backups"), (7, "restore")));

		// 二分定位
		r.Add(ApiRoute.Exact("POST", 5, "开始二分定位", (ctx, s) => HandleBisectStartAsync(ctx.Response, s[2]), (1, "instances"), (3, "bisect"), (4, "start")));
		r.Add(ApiRoute.Exact("POST", 5, "二分定位测试一轮", (ctx, s) => HandleBisectTestAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "bisect"), (4, "test")));
		r.Add(ApiRoute.Exact("POST", 5, "放弃二分定位", (ctx, s) => HandleBisectGiveUpAsync(ctx.Response, s[2]), (1, "instances"), (3, "bisect"), (4, "giveup")));
		r.Add(ApiRoute.Exact("POST", 5, "恢复未完成的二分定位", (ctx, s) => HandleBisectResumeAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "bisect"), (4, "resume")));

		// Mod
		r.Add(ApiRoute.Exact("POST", 5, "导入本地 Mod", (ctx, s) => HandleImportLocalModAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "mods"), (4, "import")));
		r.Add(ApiRoute.Exact("POST", 6, "启用/禁用 Mod", (ctx, s) => HandleToggleModAsync(ctx.Response, s[2], s[4]), (1, "instances"), (3, "mods"), (5, "toggle")));
		r.Add(ApiRoute.Exact("POST", 6, "删除 Mod", (ctx, s) => HandleDeleteModAsync(ctx.Response, s[2], s[4]), (1, "instances"), (3, "mods"), (5, "delete")));
		r.Add(ApiRoute.Exact("POST", 6, "事务化替换 Mod", (ctx, s) => HandleReplaceModAsync(ctx.Request, ctx.Response, s[2], s[4]), (1, "instances"), (3, "mods"), (5, "replace")));

		// D3③ 批量更新：建任务 → 查状态 → 取消（停后续项）→ 撤销（逐项）。判定在 BatchUpdatePlanner（纯）。
		r.Add(ApiRoute.Exact("POST", 5, "批量更新 Mod", (ctx, s) => HandleStartBatchUpdateAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "mods"), (4, "batch-update")));
		r.Add(ApiRoute.Exact("GET", 5, "检查 Mod 更新", (ctx, s) => HandleListModUpdatesAsync(ctx.Response, s[2]), (1, "instances"), (3, "mods"), (4, "updates")));
		r.Add(ApiRoute.Exact("GET", 6, "批量更新状态", (ctx, s) => HandleGetBatchUpdateAsync(ctx.Response, s[2], s[5]), (1, "instances"), (3, "mods"), (4, "batch-update")));
		r.Add(ApiRoute.Exact("POST", 7, "取消批量更新", (ctx, s) => HandleCancelBatchUpdateAsync(ctx.Response, s[2], s[5]), (1, "instances"), (3, "mods"), (4, "batch-update"), (6, "cancel")));
		r.Add(ApiRoute.Exact("POST", 7, "撤销批量更新", (ctx, s) => HandleUndoBatchUpdateAsync(ctx.Response, s[2], s[5]), (1, "instances"), (3, "mods"), (4, "batch-update"), (6, "undo")));

		// 资源包 / 光影：列表是 4 段，写动作是 5 段，两类目录各自独立。
		r.Add(ApiRoute.Exact("POST", 5, "导入本地资源包", (ctx, s) => HandleImportResourcePackAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "resourcepacks"), (4, "import")));
		r.Add(ApiRoute.Exact("POST", 5, "删除资源包", (ctx, s) => HandleDeleteResourcePackAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "resourcepacks"), (4, "delete")));
		r.Add(ApiRoute.Exact("POST", 5, "打开资源包目录", (ctx, s) => HandleOpenResourcePacksDirectoryAsync(ctx.Response, s[2]), (1, "instances"), (3, "resourcepacks"), (4, "open")));
		// Phase 1 实例工作台「光影与资源包」页签：启用/停用走 .zip ↔ .zip.disabled 重命名（游戏只加载 .zip，停用文件仍留在目录里可再启用）。
		r.Add(ApiRoute.Exact("POST", 5, "启停资源包", (ctx, s) => HandleToggleResourcePackAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "resourcepacks"), (4, "toggle")));
		r.Add(ApiRoute.Exact("POST", 5, "导入本地光影包", (ctx, s) => HandleImportShaderPackAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "shaderpacks"), (4, "import")));
		r.Add(ApiRoute.Exact("POST", 5, "删除光影包", (ctx, s) => HandleDeleteShaderPackAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "shaderpacks"), (4, "delete")));
		r.Add(ApiRoute.Exact("POST", 5, "打开光影目录", (ctx, s) => HandleOpenShaderPacksDirectoryAsync(ctx.Response, s[2]), (1, "instances"), (3, "shaderpacks"), (4, "open")));
		r.Add(ApiRoute.Exact("POST", 5, "启停光影包", (ctx, s) => HandleToggleShaderPackAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "shaderpacks"), (4, "toggle")));

		// 恢复区
		r.Add(ApiRoute.Exact("POST", 6, "把隔离文件恢复到原位置", (ctx, s) => HandleRestoreRecoveryAsync(ctx.Request, ctx.Response, s[2], s[4]), (1, "instances"), (3, "recovery"), (5, "restore")));

		// 长度 4 的实例动作：按 seg[3] 区分，逐一显式登记（不再有"通用块 + 内嵌守卫"）。
		r.Add(ApiRoute.Exact("POST", 4, "删除实例", (ctx, s) => HandleDeleteInstanceAsync(ctx.Response, s[2]), (1, "instances"), (3, "delete")));
		r.Add(ApiRoute.Exact("POST", 4, "启动游戏", (ctx, s) => HandleLaunchAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "launch")));
		r.Add(ApiRoute.Exact("GET", 4, "列出实例恢复点", (ctx, s) => HandleGetRecoveryPointsAsync(ctx.Response, s[2]), (1, "instances"), (3, "recovery-points")));
		r.Add(ApiRoute.Exact("POST", 4, "新建实例恢复点", (ctx, s) => HandleCreateRecoveryPointAsync(ctx.Response, s[2]), (1, "instances"), (3, "recovery-points")));
		// W2-3 补口：定向备份的「只写回指定文件」回滚（不删任何实例文件）。
		r.Add(ApiRoute.Exact("GET", 5, "列出定向备份", (ctx, s2) => HandleListScopedBackupsAsync(ctx.Response, s2[2]), (1, "instances"), (3, "recovery-points"), (4, "scoped")));
		r.Add(ApiRoute.Exact("POST", 6, "从定向备份回滚（只写回备份文件）", (ctx, s2) => HandleRestoreScopedBackupAsync(ctx.Response, s2[2], s2[4]), (1, "instances"), (3, "recovery-points"), (5, "restore-scoped")));
		r.Add(ApiRoute.Exact("POST", 5, "恢复到历史恢复点", (ctx, s) => HandleRestoreRecoveryPointAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "recovery-points"), (4, "restore")));
		r.Add(ApiRoute.Exact("GET", 4, "最近一次启动步骤与进程对账", (ctx, s) => HandleGetLaunchPipelineAsync(ctx.Response, s[2]), (1, "instances"), (3, "launch-pipeline")));
		r.Add(ApiRoute.Exact("GET", 3, "下载来源诊断", (ctx, _) => HandleDownloadSourcesDiagnosticsAsync(ctx.Response), (1, "diagnostics"), (2, "download-sources")));
		// 2026-11-30 实机验证 D3：原本没有任何停止入口，用户只能去关游戏窗口或开任务管理器。
		r.Add(ApiRoute.Exact("POST", 4, "结束游戏", (ctx, s) => HandleStopInstanceAsync(ctx.Response, s[2]), (1, "instances"), (3, "stop")));
		// T-87：强制结束（直接杀整棵进程树，要求 confirm=true）。
		r.Add(ApiRoute.Exact("POST", 4, "强制结束游戏进程", (ctx, s) => HandleForceStopInstanceAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "force-stop")));
		r.Add(ApiRoute.Exact("POST", 4, "AI 诊断", (ctx, s) => HandleDiagnoseInstanceAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "diagnose")));
		r.Add(ApiRoute.Exact("GET", 4, "启动前检查", (ctx, s) => HandlePrelaunchCheckAsync(ctx.Response, s[2]), (1, "instances"), (3, "prelaunch-check")));
		r.Add(ApiRoute.Exact("POST", 4, "修复游戏资源", (ctx, s) => HandleRepairAssetsAsync(ctx.Response, s[2]), (1, "instances"), (3, "repair-assets")));
		r.Add(ApiRoute.Exact("GET", 4, "游戏资源修复进度", (ctx, s) => HandleAssetRepairStatusAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "repair-assets")));
		r.Add(ApiRoute.Exact("GET", 4, "存档列表", (ctx, s) => HandleListSavesAsync(ctx.Response, s[2]), (1, "instances"), (3, "saves")));
		r.Add(ApiRoute.Exact("GET", 4, "Mod 列表", (ctx, s) => HandleListModsAsync(ctx.Response, s[2]), (1, "instances"), (3, "mods")));
		r.Add(ApiRoute.Exact("GET", 4, "资源包列表", (ctx, s) => HandleListResourcePacksAsync(ctx.Response, s[2]), (1, "instances"), (3, "resourcepacks")));
		r.Add(ApiRoute.Exact("GET", 4, "光影列表", (ctx, s) => HandleListShaderPacksAsync(ctx.Response, s[2]), (1, "instances"), (3, "shaderpacks")));
		r.Add(ApiRoute.Exact("GET", 4, "未完成二分定位查询", (ctx, s) => HandleBisectPendingAsync(ctx.Response, s[2]), (1, "instances"), (3, "bisect")));
		// T-94：截图管理器（列目录 / 图片字节 / 系统打开 / 批量删除）。
		r.Add(ApiRoute.Exact("GET", 4, "截图列表", (ctx, s) => HandleListScreenshotsAsync(ctx.Response, s[2]), (1, "instances"), (3, "screenshots")));
		r.Add(ApiRoute.Exact("POST", 5, "打开截图或截图目录", (ctx, s) => HandleOpenScreenshotAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "screenshots"), (4, "open")));
		r.Add(ApiRoute.Exact("POST", 5, "批量删除截图", (ctx, s) => HandleDeleteScreenshotsAsync(ctx.Request, ctx.Response, s[2]), (1, "instances"), (3, "screenshots"), (4, "delete")));
		r.Add(ApiRoute.Exact("GET", 6, "读取截图文件", (ctx, s) => HandleGetScreenshotFileAsync(ctx.Request, ctx.Response, s[2], s[4]), (1, "instances"), (3, "screenshots"), (5, "file")));
		r.Add(ApiRoute.Exact("GET", 4, "恢复区列表", (ctx, s) => HandleListRecoveryAsync(ctx.Response, s[2]), (1, "instances"), (3, "recovery")));

		/* ---------- 账号 ---------- */

		r.Add(ApiRoute.Exact("GET", 2, "账号列表", (ctx, _) => HandleListAccountsAsync(ctx.Response), (1, "accounts")));
		r.Add(ApiRoute.Exact("DELETE", 3, "删除账号", (ctx, s) => HandleDeleteAccountAsync(ctx.Response, s[2]), (1, "accounts")));
		r.Add(ApiRoute.Exact("POST", 4, "刷新微软账号会话", (ctx, s) => HandleRefreshAccountSessionAsync(ctx.Response, s[2]), (1, "accounts"), (3, "refresh-session")));

		// 微软登录：device / poll 必须先于通用 microsoft 匹配（通用项是 3~Any 段）。
		r.Add(ApiRoute.Exact("POST", 4, "微软设备码登录开始", (ctx, _) => HandleMicrosoftDeviceStartAsync(ctx.Response), (1, "accounts"), (2, "microsoft"), (3, "device")));
		r.Add(ApiRoute.Exact("POST", 4, "微软设备码轮询", (ctx, _) => HandleMicrosoftDevicePollAsync(ctx.Response), (1, "accounts"), (2, "microsoft"), (3, "poll")));
		r.Add(ApiRoute.Range("POST", 3, Any, "微软登录（旧路径）", (ctx, _) => HandleMicrosoftLoginAsync(ctx.Response), (1, "accounts"), (2, "microsoft")));

		r.Add(ApiRoute.Exact("POST", 3, "添加离线账号", (ctx, _) => HandleAddOfflineAccountAsync(ctx.Request, ctx.Response), (1, "accounts"), (2, "offline")));
		r.Add(ApiRoute.Exact("POST", 3, "切换当前账号", (ctx, _) => HandleSelectAccountAsync(ctx.Request, ctx.Response), (1, "accounts"), (2, "select")));
		r.Add(ApiRoute.Exact("POST", 3, "刷新皮肤", (ctx, _) => HandleRefreshSkinAsync(ctx.Request, ctx.Response), (1, "accounts"), (2, "refresh-skin")));
		r.Add(ApiRoute.Exact("POST", 3, "Authlib 登录", (ctx, _) => HandleAuthlibLoginAsync(ctx.Request, ctx.Response), (1, "accounts"), (2, "authlib")));
		r.Add(ApiRoute.Exact("POST", 3, "上传皮肤", (ctx, _) => HandleUploadSkinAsync(ctx.Request, ctx.Response), (1, "accounts"), (2, "skin")));
		r.Add(ApiRoute.Exact("GET", 4, "账号皮肤图", (ctx, s) => HandleAccountSkinImageAsync(ctx.Response, s[2]), (1, "accounts"), (3, "skin-image")));
		// T-27：披风预览。只读、按账号索引取一张纹理，校验与皮肤图同源（64×32 PNG）。
		r.Add(ApiRoute.Exact("GET", 4, "账号披风图", (ctx, s) => HandleAccountCapeImageAsync(ctx.Request, ctx.Response, s[2]), (1, "accounts"), (3, "cape-image")));

		/* ---------- 版本 / 下载 ---------- */

		r.Add(ApiRoute.Exact("GET", 2, "本地版本列表", (ctx, _) => HandleListVersionsAsync(ctx.Response), (1, "versions")));
		r.Add(ApiRoute.Exact("GET", 3, "远端版本列表", (ctx, _) => HandleListRemoteVersionsAsync(ctx.Response), (1, "versions"), (2, "remote")));
		r.Add(ApiRoute.Exact("POST", 3, "下载版本", (ctx, _) => HandleDownloadVersionAsync(ctx.Request, ctx.Response), (1, "versions"), (2, "download")));
		r.Add(ApiRoute.Exact("DELETE", 3, "删除本地版本", (ctx, s) => HandleDeleteVersionAsync(ctx.Request, ctx.Response, s[2]), (1, "versions")));
		r.Add(ApiRoute.Exact("GET", 3, "加载器可用性聚合（T-73）", (ctx, _) => HandleLoaderAvailabilityAsync(ctx.Request, ctx.Response), (1, "loaders"), (2, "availability")));
		r.Add(ApiRoute.Exact("GET", 2, "加载器版本列表", (ctx, _) => HandleListLoadersAsync(ctx.Request, ctx.Response), (1, "loaders")));
		r.Add(ApiRoute.Exact("GET", 2, "下载任务列表", (ctx, _) => HandleListDownloadsAsync(ctx.Response), (1, "downloads")));
		r.Add(ApiRoute.Exact("POST", 4, "暂停下载", (ctx, s) => HandlePauseDownloadAsync(ctx.Response, s[2]), (1, "downloads"), (3, "pause")));
		r.Add(ApiRoute.Exact("POST", 4, "继续下载", (ctx, s) => HandleResumeDownloadAsync(ctx.Response, s[2], retry: false), (1, "downloads"), (3, "resume")));
		r.Add(ApiRoute.Exact("POST", 4, "重试下载", (ctx, s) => HandleResumeDownloadAsync(ctx.Response, s[2], retry: true), (1, "downloads"), (3, "retry")));

		/* ---------- 新闻 ---------- */

		r.Add(ApiRoute.Exact("GET", 2, "新闻列表", (ctx, _) => HandleListNewsAsync(ctx.Request, ctx.Response), (1, "news")));
		r.Add(ApiRoute.Exact("GET", 2, "新闻配图", (ctx, _) => HandleNewsImageAsync(ctx.Request, ctx.Response), (1, "news-image")));
		r.Add(ApiRoute.Exact("POST", 2, "受控打开新闻外链", (ctx, _) => HandleNewsOpenAsync(ctx.Request, ctx.Response), (1, "news-open")));

		/* ---------- 更新 ---------- */

		/* ---------- 主题工作室（T-60，设计 9） ---------- */

		r.Add(ApiRoute.Exact("GET", 3, "主题列表", (ctx, _) => HandleListThemeProfilesAsync(ctx.Response), (1, "theme"), (2, "profiles")));
		r.Add(ApiRoute.Exact("POST", 3, "创建主题", (ctx, _) => HandleCreateThemeProfileAsync(ctx.Request, ctx.Response), (1, "theme"), (2, "profiles")));
		r.Add(ApiRoute.Exact("PUT", 4, "更新主题", (ctx, s) => HandleUpdateThemeProfileAsync(ctx.Request, ctx.Response, s[3]), (1, "theme"), (2, "profiles")));
		r.Add(ApiRoute.Exact("DELETE", 4, "删除主题", (ctx, s) => HandleDeleteThemeProfileAsync(ctx.Response, s[3]), (1, "theme"), (2, "profiles")));
		r.Add(ApiRoute.Exact("POST", 3, "应用主题", (ctx, _) => HandleApplyThemeAsync(ctx.Request, ctx.Response), (1, "theme"), (2, "apply")));
		r.Add(ApiRoute.Exact("POST", 3, "导入主题资产", (ctx, _) => HandleImportThemeAssetAsync(ctx.Request, ctx.Response), (1, "theme"), (2, "assets")));
		r.Add(ApiRoute.Exact("GET", 4, "读取主题资产", (ctx, s) => HandleGetThemeAssetAsync(ctx.Response, s[3]), (1, "theme"), (2, "assets")));
		// T-95：主题二期（pair 双色板/变体应用/.pgtheme 导出导入）。
		r.Add(ApiRoute.Exact("GET", 5, "导出主题包 .pgtheme", (ctx, s) => HandleExportThemeProfileAsync(ctx.Response, s[3]), (1, "theme"), (2, "profiles"), (4, "export")));
		r.Add(ApiRoute.Exact("POST", 3, "导入主题包 .pgtheme", (ctx, _) => HandleImportThemePackageAsync(ctx.Request, ctx.Response), (1, "theme"), (2, "import")));

		r.Add(ApiRoute.Exact("GET", 2, "更新状态", (ctx, _) => HandleUpdateStatusAsync(ctx.Response), (1, "update")));
		// W3-3 补口：被动外呼连通性（供界面判断「外网是否真的可达」）。
		r.Add(ApiRoute.Exact("GET", 2, "外呼连通性（被动）", (ctx, _) => HandleGetNetworkAsync(ctx.Response), (1, "network")));
		// W3-4 R6 后续：界面可访问性偏好（存 config.json，换端口/重启不丢）。
		r.Add(ApiRoute.Exact("GET", 2, "读取界面可访问性偏好", (ctx, _) => HandleGetA11yAsync(ctx.Response), (1, "a11y")));
		r.Add(ApiRoute.Exact("POST", 2, "保存界面可访问性偏好", (ctx, _) => HandlePatchA11yAsync(ctx.Request, ctx.Response), (1, "a11y")));
		r.Add(ApiRoute.Exact("GET", 3, "检查更新", (ctx, _) => HandleCheckUpdateAsync(ctx.Response), (1, "update"), (2, "check")));
		r.Add(ApiRoute.Exact("POST", 4, "清除更新清单缓存", (ctx, _) => HandleClearUpdateCacheAsync(ctx.Response), (1, "update"), (2, "cache"), (3, "clear")));
		r.Add(ApiRoute.Exact("POST", 3, "下载更新", (ctx, _) => HandleStartUpdateDownloadAsync(ctx.Response), (1, "update"), (2, "download")));
		r.Add(ApiRoute.Exact("POST", 3, "应用更新", (ctx, _) => HandleApplyUpdateAsync(ctx.Response), (1, "update"), (2, "apply")));

		/* ---------- 配置 / 存档 / 内容 ---------- */

		r.Add(ApiRoute.Exact("POST", 2, "写 config.json", (ctx, _) => HandleUpdateConfigAsync(ctx.Request, ctx.Response), (1, "config")));
		r.Add(ApiRoute.Exact("GET", 2, "存档目录列表", (ctx, _) => HandleListWorldsAsync(ctx.Response), (1, "worlds")));

		r.Add(ApiRoute.Exact("GET", 2, "内容搜索（无子路径）", (ctx, _) => HandleSearchContentAsync(ctx.Request, ctx.Response), (1, "content")));
		r.Add(ApiRoute.Exact("GET", 3, "内容搜索", (ctx, _) => HandleSearchContentAsync(ctx.Request, ctx.Response), (1, "content"), (2, "search")));
		r.Add(ApiRoute.Exact("GET", 3, "内容安装任务", (ctx, _) => HandleListContentTasksAsync(ctx.Response), (1, "content"), (2, "tasks")));
		r.Add(ApiRoute.Exact("GET", 3, "内容图标", (ctx, _) => HandleContentIconAsync(ctx.Request, ctx.Response), (1, "content"), (2, "icon")));
		r.Add(ApiRoute.Exact("POST", 3, "安装内容", (ctx, _) => HandleContentInstallAsync(ctx.Request, ctx.Response), (1, "content"), (2, "install")));
		r.Add(ApiRoute.Exact("POST", 2, "批量翻译模组文本", (ctx, _) => HandleTranslateAsync(ctx.Request, ctx.Response), (1, "translate")));
		r.Add(ApiRoute.Exact("POST", 3, "测试翻译引擎连接", (ctx, _) => HandleTestTranslationAsync(ctx.Request, ctx.Response), (1, "translate"), (2, "test")));

		/* ---------- 环境 / 统计 / 下载源 / 服务器 ---------- */

		r.Add(ApiRoute.Exact("GET", 2, "Java 检测", (ctx, _) => HandleListJavaAsync(ctx.Response), (1, "java")));
		// 反馈入口（2026-11-24）：写到本地数据目录，用户把生成的 .md 发给开发者。
		r.Add(ApiRoute.Exact("POST", 2, "提交反馈", (ctx, _) => HandleSubmitFeedbackAsync(ctx.Request, ctx.Response), (1, "feedback")));
		r.Add(ApiRoute.Exact("GET", 3, "最近一条反馈", (ctx, _) => HandleLastFeedbackAsync(ctx.Response), (1, "feedback"), (2, "last")));
		r.Add(ApiRoute.Exact("GET", 2, "游玩统计", (ctx, _) => HandleGetStatsAsync(ctx.Response), (1, "stats")));
		r.Add(ApiRoute.Exact("GET", 2, "存储占用", (ctx, _) => HandleGetStorageAsync(ctx.Response), (1, "storage")));
		r.Add(ApiRoute.Exact("POST", 3, "清理缓存与日志", (ctx, _) => HandleCleanStorageAsync(ctx.Request, ctx.Response), (1, "storage"), (2, "clean")));
		r.Add(ApiRoute.Exact("GET", 2, "下载源列表", (ctx, _) => HandleListSourcesAsync(ctx.Response), (1, "sources")));
		r.Add(ApiRoute.Exact("POST", 3, "选择下载源", (ctx, _) => HandleSelectSourceAsync(ctx.Request, ctx.Response), (1, "sources"), (2, "select")));
		r.Add(ApiRoute.Exact("POST", 3, "自动选源（已停用，仅返回测速建议）", (ctx, _) => HandleAutoSelectSourceAsync(ctx.Response), (1, "sources"), (2, "auto-select")));

		r.Add(ApiRoute.Exact("GET", 2, "服务器列表", (ctx, _) => HandleListServersAsync(ctx.Response), (1, "servers")));
		r.Add(ApiRoute.Exact("POST", 2, "添加服务器", (ctx, _) => HandleAddServerAsync(ctx.Request, ctx.Response), (1, "servers")));
		r.Add(ApiRoute.Exact("POST", 4, "Ping 服务器", (ctx, s) => HandlePingServerAsync(ctx.Response, s[2]), (1, "servers"), (3, "ping")));
		r.Add(ApiRoute.Exact("POST", 4, "删除服务器", (ctx, s) => HandleDeleteServerAsync(ctx.Response, s[2]), (1, "servers"), (3, "delete")));

		/* ---------- R4 / W1-3：本地支持（错误目录 + 脱敏诊断包，零上传） ---------- */
		r.Add(ApiRoute.Exact("GET", 3, "可解释错误目录", (ctx, _) => HandleSupportErrorsAsync(ctx.Response), (1, "support"), (2, "errors")));
		r.Add(ApiRoute.Exact("GET", 4, "脱敏诊断包清单预览", (ctx, _) => HandleSupportBundlePreviewAsync(ctx.Response), (1, "support"), (2, "bundle"), (3, "preview")));
		r.Add(ApiRoute.Exact("GET", 3, "生成并下载脱敏诊断包", (ctx, _) => HandleSupportBundleDownloadAsync(ctx.Response), (1, "support"), (2, "bundle")));

		/* ---------- R3 / W2-1：统一 Job 中心（轮询快照 / SSE / 协作式控制） ---------- */
		r.Add(ApiRoute.Exact("GET", 2, "任务中心快照（轮询）", (ctx, _) => HandleListJobsAsync(ctx.Response), (1, "jobs")));
		r.Add(ApiRoute.Exact("GET", 3, "任务中心事件流（SSE，once=1 单帧）", (ctx, _) => HandleJobEventsAsync(ctx.Request, ctx.Response), (1, "jobs"), (2, "events")));
		r.Add(ApiRoute.Exact("GET", 3, "任务详情", (ctx, s) => HandleGetJobAsync(ctx.Response, s[2]), (1, "jobs")));
		r.Add(ApiRoute.Exact("POST", 4, "请求取消任务（协作式）", (ctx, s) => HandleCancelJobAsync(ctx.Response, s[2]), (1, "jobs"), (3, "cancel")));
		r.Add(ApiRoute.Exact("POST", 4, "暂停可暂停任务", (ctx, s) => HandlePauseJobAsync(ctx.Response, s[2], paused: true), (1, "jobs"), (3, "pause")));
		r.Add(ApiRoute.Exact("POST", 4, "继续已暂停任务", (ctx, s) => HandlePauseJobAsync(ctx.Response, s[2], paused: false), (1, "jobs"), (3, "resume")));

		return r;
	}

	private static Task WriteHealthAsync(HttpListenerResponse response)
		=> WriteJsonAsync(response, 200, new { ok = true, pid = Environment.ProcessId, port = Port });

	/// <summary>按表顺序取第一个命中路由；无命中返回 null。供 <see cref="HandleApiAsync"/> 与清单测试共用。</summary>
	internal static ApiRoute? ResolveRoute(string method, string[] seg)
	{
		foreach (ApiRoute route in Routes)
		{
			if (route.Matches(method, seg))
			{
				return route;
			}
		}

		return null;
	}

	private static async Task HandleApiAsync(HttpListenerContext context, string path)
	{
		HttpListenerRequest request = context.Request;
		HttpListenerResponse response = context.Response;
		string method = request.HttpMethod.ToUpperInvariant();
		string[] seg = path.Trim('/').Split('/').Select(s => Uri.UnescapeDataString(s)).ToArray();
		// seg = ["api", ...]

		try
		{
			ApiRoute? route = ResolveRoute(method, seg);
			if (route != null)
			{
				await route.Handler(context, seg);
				return;
			}

			await WriteJsonAsync(response, 404, new { error = $"未找到接口：{method} {path}" });
		}
		catch (InvalidOperationException ex)
		{
			await WriteJsonAsync(response, 400, new { error = ex.Message });
		}
		catch (Exception ex)
		{
			Debug.WriteLine($"[LocalApi] api error: {ex}");
			await WriteJsonAsync(response, 500, new { error = ex.Message });
		}
	}
}
