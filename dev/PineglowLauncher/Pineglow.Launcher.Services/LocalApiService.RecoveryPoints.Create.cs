using System;
using System.IO;
using System.Net;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

public static partial class LocalApiService
{
	/// <summary>W2-3：手动为当前实例创建恢复点（只快照，不改实例文件；运行中/正在恢复时拒绝）。</summary>
	private static async Task HandleCreateRecoveryPointAsync(HttpListenerResponse response, string instanceId)
	{
		AppConfig config = LoadConfig();
		GameInstance instance = RequireInstance(config, instanceId);
		string gameDir = ResolveGameDirectory(config, instance);
		if (!Directory.Exists(gameDir))
		{
			await WriteJsonAsync(response, 400, new { ok = false, errorCode = "RECOVERY-NO-INSTANCE", message = "实例目录不存在：" + gameDir });
			return;
		}
		if (RunningInstanceRegistry.IsRunning(instanceId))
		{
			await WriteJsonAsync(response, 409, new { ok = false, errorCode = "RECOVERY-INSTANCE-RUNNING", message = "该实例正在运行，请先结束游戏进程再新建恢复点。" });
			return;
		}
		if (!RestoresInProgress.TryAdd(instanceId, 0))
		{
			await WriteJsonAsync(response, 409, new { ok = false, errorCode = "RECOVERY-ALREADY-IN-PROGRESS", message = "该实例已有恢复或新建恢复点操作正在进行，请稍后再试。" });
			return;
		}
		try
		{
			string root = RecoveryPointsRootFor(instanceId);
			string stamp = DateTimeOffset.UtcNow.ToString("yyyyMMdd-HHmmssfff");
			string snapshotId = "manual-" + stamp;
			int suffix = 1;
			while (Directory.Exists(Path.Combine(root, snapshotId)) || File.Exists(Path.Combine(root, snapshotId)))
			{
				snapshotId = "manual-" + stamp + "-" + suffix++;
			}
			InstanceTransactionResult result = await Task.Run(() => InstanceTransaction.CreateSnapshot(gameDir, root, snapshotId)).ConfigureAwait(false);
			await WriteJsonAsync(response, 200, new { ok = true, instanceId, snapshotId = result.SnapshotId, fileCount = result.Unchanged, message = "已新建恢复点：" + result.SnapshotId });
		}
		catch (InstanceTransactionException ex)
		{
			await WriteJsonAsync(response, 500, new { ok = false, errorCode = "RECOVERY-CREATE-FAILED", message = ex.Message });
		}
		catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException)
		{
			await WriteJsonAsync(response, 500, new { ok = false, errorCode = "RECOVERY-CREATE-FAILED", message = ex.Message });
		}
		finally
		{
			RestoresInProgress.TryRemove(instanceId, out _);
		}
	}
}
