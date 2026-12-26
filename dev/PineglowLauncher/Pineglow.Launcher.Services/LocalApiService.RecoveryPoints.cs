using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>W2-3 第六阶段：实例恢复点索引与一键恢复（LocalApi），底层调用 InstanceTransaction.ListSnapshots/Restore。</summary>
public static partial class LocalApiService
{
	internal static string? RecoveryPointsRootOverrideForTest;
	private static readonly ConcurrentDictionary<string, byte> RestoresInProgress = new(StringComparer.Ordinal);
	internal static Action? BeforeRestoreExecuteForTest;

	internal static bool IsRecoveryInProgress(string instanceId)
		=> !string.IsNullOrWhiteSpace(instanceId) && RestoresInProgress.ContainsKey(instanceId);

	internal static string RecoveryPointsRootFor(string instanceId)
	{
		if (string.IsNullOrWhiteSpace(instanceId) || instanceId.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || instanceId.Contains("..", StringComparison.Ordinal) || instanceId.Contains('/') || instanceId.Contains('\\'))
			throw new ArgumentException("实例 ID 不可用于恢复点目录");
		string root = RecoveryPointsRootOverrideForTest ?? Path.Combine(PlatformPaths.GetConfigDirectory(), "instance-recovery");
		return Path.Combine(root, instanceId);
	}

	/// <summary>定向备份根（与恢复点分开，避免被恢复点清理/校验逻辑误判）。</summary>
	internal static string RecoveryScopedRootFor(string instanceId)
	{
		if (string.IsNullOrWhiteSpace(instanceId) || instanceId.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || instanceId.Contains("..", StringComparison.Ordinal) || instanceId.Contains('/') || instanceId.Contains('\\'))
			throw new ArgumentException("实例 ID 不可用于定向备份目录");
		string root = RecoveryPointsRootOverrideForTest ?? Path.Combine(PlatformPaths.GetConfigDirectory(), "instance-recovery");
		return Path.Combine(root, instanceId + "-scoped");
	}

	private static async Task HandleGetRecoveryPointsAsync(HttpListenerResponse response, string instanceId)
	{
		AppConfig config = LoadConfig();
		GameInstance instance = RequireInstance(config, instanceId);
		string gameDir = ResolveGameDirectory(config, instance);
		string root = RecoveryPointsRootFor(instanceId);
		IReadOnlyList<InstanceTransaction.InstanceRecoveryPoint> points = InstanceTransaction.ListSnapshots(root);
		InstanceTransaction.InstanceLeftovers leftovers = InstanceTransaction.ScanLeftovers(gameDir, root);
		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			instanceId,
			points = points.Select(p => new
			{
				snapshotId = p.SnapshotId,
				createdAt = p.CreatedAt,
				fileCount = p.FileCount,
				totalBytes = p.TotalBytes,
				valid = p.Valid,
				error = p.Error
			}),
			leftovers = new
			{
				tempFiles = leftovers.TempFiles,
				stagingDirectories = leftovers.StagingDirectories,
				recoverySuggested = leftovers.TempFiles.Count > 0 || leftovers.StagingDirectories.Count > 0
			}
		});
	}

	private static async Task HandleRestoreRecoveryPointAsync(HttpListenerRequest request, HttpListenerResponse response, string instanceId)
	{
		AppConfig config = LoadConfig();
		GameInstance instance = RequireInstance(config, instanceId);
		string gameDir = ResolveGameDirectory(config, instance);
		if (!Directory.Exists(gameDir))
		{
			await WriteJsonAsync(response, 400, new { ok = false, errorCode = "RECOVERY-NO-INSTANCE", message = "实例目录不存在：" + gameDir });
			return;
		}
		// 运行中/正在启动的实例禁止恢复：游戏进程可能正写存档/资源，恢复替换会与之竞争文件。
		if (RunningInstanceRegistry.IsRunning(instanceId))
		{
			await WriteJsonAsync(response, 409, new { ok = false, errorCode = "RECOVERY-INSTANCE-RUNNING", message = "该实例正在运行，请先结束游戏进程再恢复恢复点。" });
			return;
		}
		// 同一实例同一时刻只允许一个恢复在执行；并发第二个请求立即 409，不进入任何文件操作。
		if (!RestoresInProgress.TryAdd(instanceId, 0))
		{
			await WriteJsonAsync(response, 409, new { ok = false, errorCode = "RECOVERY-ALREADY-IN-PROGRESS", message = "该实例已有恢复操作正在进行，请等待完成后再试。" });
			return;
		}
		try
		{
		BeforeRestoreExecuteForTest?.Invoke();
		string snapshotId;
		try
		{
			using JsonDocument body = await ReadBodyAsync(request);
			snapshotId = body.RootElement.TryGetProperty("snapshotId", out JsonElement el) && el.ValueKind == JsonValueKind.String ? (el.GetString() ?? string.Empty).Trim() : string.Empty;
		}
		catch (JsonException)
		{
			await WriteJsonAsync(response, 400, new { ok = false, errorCode = "RECOVERY-BAD-REQUEST", message = "请求体必须是 JSON：{ \"snapshotId\": \"...\" }" });
			return;
		}
		if (snapshotId.Length == 0 || snapshotId.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || snapshotId.Contains("..", StringComparison.Ordinal) || snapshotId.Contains('/') || snapshotId.Contains('\\'))
		{
			await WriteJsonAsync(response, 400, new { ok = false, errorCode = "RECOVERY-BAD-SNAPSHOT-ID", message = "snapshotId 非法" });
			return;
		}
		string root = RecoveryPointsRootFor(instanceId);
		string snapDir = Path.Combine(root, snapshotId);
		if (!Directory.Exists(snapDir))
		{
			await WriteJsonAsync(response, 404, new { ok = false, errorCode = "RECOVERY-NOT-FOUND", message = "未找到恢复点：" + snapshotId });
			return;
		}
		string preId = "pre-restore-" + DateTimeOffset.UtcNow.ToString("yyyyMMdd-HHmmssfff");
		try
		{
			InstanceTransactionResult result = await Task.Run(() => InstanceTransaction.Restore(snapDir, gameDir, root, preId)).ConfigureAwait(false);
			await WriteJsonAsync(response, 200, new
			{
				ok = true,
				instanceId,
				restoredSnapshotId = snapshotId,
				preRestoreSnapshotId = result.SnapshotId,
				changedPaths = result.ChangedPaths,
				added = result.Added,
				modified = result.Modified,
				removed = result.Removed,
				unchanged = result.Unchanged
			});
		}
		catch (InvalidOperationException ex) when (ex.Message.StartsWith("恢复点校验失败", StringComparison.Ordinal))
		{
			await WriteJsonAsync(response, 409, new { ok = false, errorCode = "RECOVERY-SNAPSHOT-INVALID", message = ex.Message });
		}
		catch (InstanceTransactionException ex)
		{
			await WriteJsonAsync(response, 500, new { ok = false, errorCode = "RECOVERY-ROLLBACK", rolledBack = ex.RolledBack, message = ex.Message });
		}
		catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException)
		{
			await WriteJsonAsync(response, 500, new { ok = false, errorCode = "RECOVERY-IO", message = ex.Message });
		}
		}
		finally
		{
			RestoresInProgress.TryRemove(instanceId, out _);
		}
	}
}
