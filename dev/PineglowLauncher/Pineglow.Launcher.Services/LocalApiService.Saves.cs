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
/// 存档与皮肤上传。
/// <para>
/// 存档的列举、备份、恢复、删除、打开目录，以及皮肤文件上传。
/// </para>
/// </summary>
public static partial class LocalApiService
{
	/// <summary>
	/// T-02：取消**正在运行**的退出后备份。只接受当前实例 + 当前 updateId，
	/// 避免界面上一条旧提示误取消用户刚点过重试的新任务。
	/// </summary>
	private static async Task HandleCancelAutoBackupAsync(HttpListenerRequest request, HttpListenerResponse response, string instanceId)
	{
		RequireInstance(LoadConfig(), instanceId);
		using JsonDocument body = await ReadBodyAsync(request);
		long updateId = JsonUtil.GetInt64(body.RootElement, "updateId") ?? 0;
		if (updateId <= 0)
		{
			throw new InvalidOperationException("updateId 必须为正整数");
		}

		if (!AutoBackupStatusRegistry.TryCancel(instanceId, updateId, out AutoBackupStatus? status, out string message))
		{
			await WriteJsonAsync(response, 200, new
			{
				ok = false,
				state = "none",
				message,
				updateId = 0
			});
			return;
		}

		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			state = status!.State,
			message = status.Message,
			updateId = status.UpdateId
		});
	}

	private static async Task HandleRetryAutoBackupAsync(HttpListenerResponse response, string instanceId)
	{
		// 重试只读存档并写备份目录，不启动游戏，因此只用只读作用域；
		// 游戏仍在运行时也允许补做备份（这是用户明确点下的动作）。
		RequestScope scope = BeginReadScope(instanceId);
		AppConfig config = scope.Config;
		GameInstance instance = scope.Instance!;
		string gameDir = scope.GameDirectory;

		AutoBackupOutcome outcome;
		// 重试也会实际写 ZIP；占住同一游戏目录，启动链必须等它写完。
		AutoBackupStatusRegistry.MarkPending(instanceId, gameDir);
		try
		{
			outcome = await Task.Run(() => AutoBackupService.TryBackupOnExit(
				config, instanceId, gameDir, DateTimeOffset.Now, message => Debug.WriteLine(message)));
		}
		finally
		{
			AutoBackupStatusRegistry.ClearPending(instanceId);
		}

		int backedUp = outcome.BackedUpPaths.Count;
		int failed = outcome.FailedFolders.Count;
		string state;
		string message;
		bool retryable;
		if (failed > 0)
		{
			state = AutoBackupStatus.StatePartial;
			message = "自动备份有 " + failed + " 个存档失败：" + string.Join(", ", outcome.FailedFolders.Take(3));
			retryable = true;
		}
		else if (outcome.Ran)
		{
			state = AutoBackupStatus.StateOk;
			message = "备份完成（" + backedUp + " 个存档）";
			retryable = false;
		}
		else
		{
			state = outcome.Reason == "disabled" ? "disabled" : AutoBackupStatus.StateSkipped;
			message = outcome.Reason == "no-saves" || outcome.Reason == "no-non-empty-saves"
				? "没有可备份的非空存档"
				: "本次未执行备份：" + outcome.Reason;
			retryable = false;
		}

		AutoBackupStatus status = AutoBackupStatusRegistry.Record(0, instanceId, state, message, retryable, backedUp, failed);
		await WriteJsonAsync(response, 200, new
		{
			ok = state == AutoBackupStatus.StateOk,
			state = status.State,
			message = status.Message,
			retryable = status.Retryable,
			backedUpCount = status.BackedUpCount,
			failedCount = status.FailedCount,
			updateId = status.UpdateId
		});
	}

	private static async Task HandleListSavesAsync(HttpListenerResponse response, string instanceId)
	{
		// 2026-11-30 实机验证 D2：这是**只读列举**，原先误用了 BeginWriteScope，
		// 导致游戏运行时点「存档」得到 400「该实例已在运行（进程 xxxx），请勿重复启动」——
		// 用户只是想看列表，却被告知"别重复启动"，语义完全错位。
		// 读请求不该受「并发启动守卫」管辖（同 M1-1 那次"只读列表被误加守卫"的同类问题），改用只读作用域。
		RequestScope scope = BeginReadScope(instanceId);
		AppConfig config = scope.Config;
		GameInstance instance = scope.Instance!;
		string gameDir = scope.GameDirectory;
		List<SaveInfo> saves = new SaveService(gameDir).GetSaves(instance);
		await WriteJsonAsync(response, 200, new
		{
			instanceId,
			gameDir,
			saves = saves.Select(s => new
			{
				s.FolderName,
				s.FullPath,
				s.DisplayName,
				s.LastPlayed,
				s.SizeText,
				s.HasIcon,
				icon = s.HasIcon && s.IconBytes != null ? "data:image/png;base64," + Convert.ToBase64String(s.IconBytes) : null
			})
		});
	}

	private static SaveInfo RequireSave(AppConfig config, string instanceId, string folderName)
	{
		GameInstance instance = RequireInstance(config, instanceId);
		string gameDir = ResolveGameDirectory(config, instance);
		return new SaveService(gameDir).GetSaves(instance).FirstOrDefault(x => x.FolderName == folderName)
			?? throw new InvalidOperationException("存档不存在：" + folderName);
	}

	private static async Task HandleCreateSaveBackupAsync(HttpListenerResponse response, string instanceId, string folderName)
	{
		AppConfig config = LoadConfig();
		SaveInfo save = RequireSave(config, instanceId, folderName);
		GameInstance instance = RequireInstance(config, instanceId);
		string gameDir = ResolveGameDirectory(config, instance);
		SaveBackupService backupService = new SaveBackupService(gameDir);
		string backupPath = backupService.CreateBackup(instance, save);
		// T-88：新建备份后按配置轮换旧备份（失败不影响本次备份结果，只记日志）
		int rotationDeleted = 0;
		try
		{
			SaveBackupRotation.Plan plan = SaveBackupRotation.Rotate(
				backupService, instance, config.BackupRetentionCount, config.BackupRetentionMaxBytes, LauncherLog.Info);
			rotationDeleted = plan.DeletedCount;
		}
		catch (Exception ex)
		{
			LauncherLog.Warn("[backup-rotate] 轮换失败（不影响本次备份）：" + ex.Message);
		}
		await WriteJsonAsync(response, 200, new { ok = true, path = backupPath, folderName, rotationDeleted });
	}

	/// <summary>
	/// T-88：手动触发备份轮换（按配置的份数/容量上限清理旧备份）。
	/// 会删文件 → 必须 body {"confirm":true}，否则 400 confirm_required 且不动任何文件；
	/// 每条删除都写 LauncherLog。
	/// </summary>
	private static async Task HandleRotateBackupsAsync(HttpListenerRequest request, HttpListenerResponse response, string instanceId)
	{
		bool confirmed = false;
		try
		{
			using JsonDocument body = await ReadBodyAsync(request);
			if (body.RootElement.ValueKind == JsonValueKind.Object
				&& body.RootElement.TryGetProperty("confirm", out JsonElement c)
				&& c.ValueKind == JsonValueKind.True)
			{
				confirmed = true;
			}
		}
		catch
		{
		}
		if (!confirmed)
		{
			await WriteJsonAsync(response, 400, new
			{
				ok = false,
				error = "confirm_required",
				message = "轮换会删除超出保留上限的旧备份文件，无法撤销。请确认后带上 {\"confirm\":true} 重试。"
			});
			return;
		}

		RequestScope scope = BeginWriteScope(instanceId, new ScopeWording
		{
			Busy = pid => $"该配置正在运行（进程 {pid}），请先退出游戏再清理备份。"
		});
		AppConfig config = scope.Config;
		GameInstance instance = scope.Instance!;
		SaveBackupService backupService = new SaveBackupService(scope.GameDirectory);
		List<BackupFileInfo> backups = backupService.GetBackups(instance);
		SaveBackupRotation.Plan plan = SaveBackupRotation.PlanRotation(backups, config.BackupRetentionCount, config.BackupRetentionMaxBytes);
		(List<string> deleted, List<string> failed) = SaveBackupRotation.ApplyRotation(backupService, instance, plan, LauncherLog.Info);

		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			deletedCount = deleted.Count,
			deleted,
			failedCount = failed.Count,
			failed,
			keptCount = plan.KeptCount,
			keptBytes = plan.KeptBytes,
			totalBytesBefore = plan.TotalBytes,
			maxCount = config.BackupRetentionCount,
			maxBytes = config.BackupRetentionMaxBytes
		});
	}

	private static async Task HandleListSaveBackupsAsync(HttpListenerResponse response, string instanceId, string folderName)
	{
		// 2026-11-30 实机验证 D2：同为只读列举，改只读作用域（理由见 HandleListSavesAsync）。
		RequestScope scope = BeginReadScope(instanceId);
		AppConfig config = scope.Config;
		GameInstance instance = scope.Instance!;
		string gameDir = scope.GameDirectory;
		// Codex 独立探针发现的缺陷 1（第 63 轮修复）：列表**必须按请求的世界过滤**。
		// 修复前这里返回该实例的**全部**备份 —— 请求 worldB 会拿到 worldA 的备份（探针实测）。
		//
		// GroupName 的真实来源（最终验收 F-05 的文案更正）：`SaveBackupService.ToBackupInfo`
		// 取的是**备份文件相对备份根的父目录名**（`<备份根>/<世界名>/<时间戳>.zip` → `<世界名>`），
		// **不是**从备份文件名里解析出来的。为空的回退分支才用「存档」。
		List<BackupFileInfo> backups = new SaveBackupService(gameDir).GetBackups(instance)
			.Where(x => string.Equals(x.GroupName, folderName, StringComparison.OrdinalIgnoreCase))
			.ToList();
		await WriteJsonAsync(response, 200, new { instanceId, folderName, backups });
	}

	private static async Task HandleRestoreSaveBackupAsync(HttpListenerResponse response, string instanceId, string folderName, string backupName)
	{
		// 写请求要的三样东西（配置 / 实例 / 游戏目录）与两条写策略（并发启动守卫、二分定位禁区）
		// 现在都由 RequestScope 构造（架构评审 ②，2026-11-17）。
		RequestScope scope = BeginWriteScope(instanceId);
		AppConfig config = scope.Config;
		GameInstance instance = scope.Instance!;
		string gameDir = scope.GameDirectory;
		SaveBackupService backupService = new SaveBackupService(gameDir);
		BackupFileInfo backup = backupService.GetBackups(instance).FirstOrDefault(x => x.FileName == backupName)
			?? throw new InvalidOperationException("备份不存在：" + backupName);

		// Codex 独立探针发现的缺陷 2（第 63 轮修复，**数据安全**）：
		// 修复前跨世界恢复会被接受 —— 把 worldA 的备份恢复到 worldB 会返回 200 并写出 `saves\worldA (1)`。
		// 备份归属于哪个世界由 GroupName 决定；而 GroupName 是**备份相对备份根的父目录名**
		// （见 SaveBackupService.ToBackupInfo，F-05 文案更正），不匹配就拒绝。
		if (!string.Equals(backup.GroupName, folderName, StringComparison.OrdinalIgnoreCase))
		{
			throw new InvalidOperationException($"该备份属于「{backup.GroupName}」，不能恢复到「{folderName}」。");
		}

		string restoredPath = backupService.RestoreBackup(instance, backup.FullPath);
		await WriteJsonAsync(response, 200, new { ok = true, path = restoredPath, backupName });
	}

	/// <summary>
	/// M2-1①：删除存档 = **移入恢复区**，不再物理删除。
	///
	/// 修复前这里直接 <c>Directory.Delete(recursive: true)</c> —— 用户点错一次存档就永久没了，
	/// 而本版把「存档保护」定为 P0 目标，这条是最大的缺口。
	///
	/// 行为变化：
	///   * 成功：返回 <c>recoveryId</c>（恢复记录 ID）与占用空间，前端可据此提示"可在恢复区找回"；
	///   * 失败：**源存档保持原样**，返回明确原因（SaveRecoveryService 保证这个不变量）。
	/// </summary>
	private static async Task HandleDeleteSaveAsync(HttpListenerResponse response, string instanceId, string folderName)
	{
		RequestScope scope = BeginWriteScope(instanceId, new ScopeWording
		{
			Busy = pid => $"该实例正在运行（进程 {pid}），请先退出游戏再删除存档。",
		});
		AppConfig config = scope.Config;
		GameInstance instance = scope.Instance!;

		RequireSave(config, instanceId, folderName);
		string gameDir = scope.GameDirectory;

		SaveRecoveryRecord record = await CreateSaveRecoveryService()
			.DeleteAsync(instanceId, gameDir, folderName)
			.ConfigureAwait(false);

		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			folderName,
			recoveryId = record.OperationId,
			sizeBytes = record.SizeBytes,
			// 前端据此决定要不要提示"可在恢复区找回"，不解析文案
			recoverable = true,
			retentionDays = SaveRecoveryService.DefaultRetentionDays,
		});
	}

	/// <summary>M2-1①：列出该实例已删除（可恢复）的存档。</summary>
	private static async Task HandleListSaveRecoveriesAsync(HttpListenerResponse response, string instanceId)
	{
		AppConfig config = LoadConfig();
		RequireInstance(config, instanceId);

		List<SaveRecoveryRecord> records = await CreateSaveRecoveryService()
			.ListAsync(instanceId)
			.ConfigureAwait(false);

		await WriteJsonAsync(response, 200, new
		{
			instanceId,
			retentionDays = SaveRecoveryService.DefaultRetentionDays,
			recoveries = records.Select(r => new
			{
				r.OperationId,
				r.SaveFolderName,
				r.CreatedAt,
				expiresAt = SaveRecoveryService.GetExpiresAt(r),
				r.Status,
				r.FileCount,
				r.SizeBytes,
				sizeText = SaveProgressText(r.SizeBytes),
				// 受保护的 failed 记录是"最后一份完整副本"：前端据此只给恢复、不给永久清理。
				protectedCopy = SaveRecoveryService.IsProtectedFailedRecord(r),
				r.RestoredAt,
				r.RestoredPath,
				r.Error,
			}),
		});
	}

	/// <summary>M2-1①：把已删除的存档恢复回 saves 目录（同名冲突恢复为副本，不覆盖）。</summary>
	private static async Task HandleRestoreSaveRecoveryAsync(HttpListenerResponse response, string instanceId, string operationId)
	{
		RequestScope scope = BeginReadScope(instanceId);
		AppConfig config = scope.Config;
		GameInstance instance = scope.Instance!;
		string gameDir = scope.GameDirectory;

		SaveRecoveryRecord record = await CreateSaveRecoveryService()
			.RestoreAsync(instanceId, operationId, gameDir)
			.ConfigureAwait(false);

		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			operationId,
			restoredPath = record.RestoredPath,
			saveFolderName = record.SaveFolderName,
		});
	}

	/// <summary>M2-1①：永久清理恢复区副本。恢复区**不自动清空**，只有用户显式操作才会删。</summary>
	private static async Task HandlePurgeSaveRecoveryAsync(HttpListenerResponse response, string instanceId, string operationId)
	{
		AppConfig config = LoadConfig();
		RequireInstance(config, instanceId);

		await CreateSaveRecoveryService().PurgeAsync(instanceId, operationId).ConfigureAwait(false);
		await WriteJsonAsync(response, 200, new { ok = true, operationId });
	}

	private static string SaveProgressText(long bytes)
	{
		string[] units = { "B", "KB", "MB", "GB" };
		double value = bytes;
		int idx = 0;
		while (value >= 1024.0 && idx < units.Length - 1)
		{
			value /= 1024.0;
			idx++;
		}

		return $"{value:0.##} {units[idx]}";
	}

	private static async Task HandleOpenSaveDirectoryAsync(HttpListenerResponse response, string instanceId, string folderName)
	{
		// 写请求要的三样东西（配置 / 实例 / 游戏目录）与两条写策略（并发启动守卫、二分定位禁区）
		// 现在都由 RequestScope 构造（架构评审 ②，2026-11-17）。
		RequestScope scope = BeginWriteScope(instanceId);
		AppConfig config = scope.Config;
		GameInstance instance = scope.Instance!;
		string gameDir = scope.GameDirectory;
		SaveService service = new SaveService(gameDir);
		SaveInfo save = RequireSave(config, instanceId, folderName);
		service.OpenSavesDirectory(instance);
		await WriteJsonAsync(response, 200, new { ok = true, path = save.FullPath });
	}

	private static async Task HandleUploadSkinAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		JsonDocument body = await ReadBodyAsync(request);
		string pngBase64 = JsonUtil.GetString(body.RootElement, "pngBase64")?.Trim() ?? string.Empty;
		bool slim = body.RootElement.TryGetProperty("slim", out JsonElement slimEl) && slimEl.ValueKind == JsonValueKind.True;
		string accountId = JsonUtil.GetString(body.RootElement, "accountId")?.Trim() ?? string.Empty;
		if (string.IsNullOrWhiteSpace(pngBase64))
		{
			throw new InvalidOperationException("pngBase64 不能为空");
		}

		AppConfig config = LoadConfig();
		LauncherAccount account = string.IsNullOrWhiteSpace(accountId)
			? AccountService.GetSelected(config)
			: config.Accounts.FirstOrDefault(x => x.Id == accountId);
		if (account == null)
		{
			throw new InvalidOperationException("请先登录一个账号");
		}

		if (!account.IsMicrosoft)
		{
			throw new InvalidOperationException("皮肤上传仅支持 Microsoft 正版账号");
		}

		string clientId = !string.IsNullOrWhiteSpace(account.ClientId) ? account.ClientId : AuthClientOptions.ResolveMicrosoftClientId();
		string refreshToken = SecretStore.Load(SecretStore.AccountToken(account.Id));
		if (string.IsNullOrWhiteSpace(refreshToken))
		{
			refreshToken = SecretStore.Load(SecretStore.MicrosoftAccountToken(account.Id));
		}

		if (string.IsNullOrWhiteSpace(refreshToken))
		{
			throw new InvalidOperationException("账号刷新凭据缺失，请重新登录 Microsoft 账号");
		}

		MicrosoftAuthService authService = new MicrosoftAuthService(Outbound.Api);
		using CancellationTokenSource cts = new CancellationTokenSource(TimeSpan.FromSeconds(60));
		MinecraftAccount mc = await authService.LoginWithRefreshTokenAsync(clientId, refreshToken, cts.Token);

		string tempDir = Path.Combine(Path.GetTempPath(), "pineglow-skin-" + Guid.NewGuid().ToString("N"));
		Directory.CreateDirectory(tempDir);
		string pngPath = Path.Combine(tempDir, "skin.png");
		try
		{
			byte[] bytes;
			try
			{
				bytes = Convert.FromBase64String(pngBase64);
			}
			catch (FormatException)
			{
				throw new InvalidOperationException("皮肤文件不是有效的 base64 数据");
			}
			if (bytes.Length > SkinImageProxyService.MaxBytes) throw new InvalidOperationException("皮肤图片超过 1 MiB 上限");
			if (!SkinImageProxyService.TryReadPngDimensions(bytes, out _, out _)) throw new InvalidOperationException("皮肤图片必须是 64×64 或 64×32 PNG");

			await File.WriteAllBytesAsync(pngPath, bytes);
			MinecraftAppearance appearance = await authService.UploadSkinAsync(mc.AccessToken, pngPath, slim, cts.Token);
			account.SkinUrl = appearance.SkinUrl;
			account.SkinModel = appearance.IsSlim || slim ? "slim" : "classic";
			account.SkinCount = appearance.SkinCount;
			account.CapeCount = appearance.CapeCount;
			account.Capes = appearance.Capes;
			SaveConfig(config);
			await WriteJsonAsync(response, 200, new { ok = true, account = BuildAccountSummary(account) });
		}
		finally
		{
			if (Directory.Exists(tempDir))
			{
				Directory.Delete(tempDir, recursive: true);
			}
		}
	}
}
