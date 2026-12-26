using System;
using System.IO;
using System.Net;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

public static partial class LocalApiService
{
	/// <summary>W2-3 补口：把定向备份里的文件写回实例（只写不删），用于"加载器装坏了回滚"。</summary>
	private static async Task HandleRestoreScopedBackupAsync(HttpListenerResponse response, string instanceId, string backupId)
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
			await WriteJsonAsync(response, 409, new { ok = false, errorCode = "RECOVERY-INSTANCE-RUNNING", message = "该实例正在运行，请先结束游戏进程再回滚。" });
			return;
		}
		if (string.IsNullOrWhiteSpace(backupId) || backupId.Contains("..", StringComparison.Ordinal) || backupId.Contains('/') || backupId.Contains('\\'))
		{
			await WriteJsonAsync(response, 400, new { ok = false, errorCode = "RECOVERY-BAD-BACKUP-ID", message = "备份 id 非法：" + backupId });
			return;
		}
		if (!RestoresInProgress.TryAdd(instanceId, 0))
		{
			await WriteJsonAsync(response, 409, new { ok = false, errorCode = "RECOVERY-ALREADY-IN-PROGRESS", message = "该实例已有恢复操作正在进行，请等待完成后再回滚。" });
			return;
		}
		try
		{
			int restored = await Task.Run(() => ScopedBackup.Restore(RecoveryScopedRootFor(instanceId), backupId, gameDir)).ConfigureAwait(false);
			await WriteJsonAsync(response, 200, new
			{
				ok = true,
				instanceId,
				backupId,
				restoredFiles = restored,
				note = "只把备份里的文件写回；实例中的其它文件未改动、未删除。"
			});
		}
		catch (DirectoryNotFoundException ex)
		{
			await WriteJsonAsync(response, 404, new { ok = false, errorCode = "RECOVERY-BACKUP-NOT-FOUND", message = ex.Message });
		}
		finally
		{
			RestoresInProgress.TryRemove(instanceId, out _);
		}
	}
}
