using System;
using System.Linq;
using System.Net;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

public static partial class LocalApiService
{
	/// <summary>列出实例的定向备份（加载器安装前后可回滚的那些小快照）。</summary>
	private static async Task HandleListScopedBackupsAsync(HttpListenerResponse response, string instanceId)
	{
		AppConfig config = LoadConfig();
		GameInstance instance = RequireInstance(config, instanceId);
		_ = ResolveGameDirectory(config, instance); // 只为校验实例可解析，列表本身与游戏目录无关
		var backups = ScopedBackup.List(RecoveryScopedRootFor(instanceId))
			.Select(m => new
			{
				backupId = m.BackupId,
				createdAt = m.CreatedAt,
				paths = m.Paths,
				fileCount = m.FileCount,
				totalBytes = m.TotalBytes,
				restoreScope = "只写回备份里的文件，不删除实例中的其它文件"
			})
			.ToArray();
		await WriteJsonAsync(response, 200, new { ok = true, instanceId, count = backups.Length, backups });
	}
}
