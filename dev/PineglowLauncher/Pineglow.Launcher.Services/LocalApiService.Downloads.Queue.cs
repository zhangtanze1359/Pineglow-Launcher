using System;
using System.Linq;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

public static partial class LocalApiService
{
	/// <summary>上次把「进行中」进度写进持久队列的时间（节流用）。</summary>
	private static long _lastQueueUpsertTicks;

	private static void UpsertQueuedDownload(DownloadTaskEntry entry, VersionDownloadQueueState state, string message)
	{
		try
		{
			AppConfig config = LoadConfig();
			VersionDownloadQueueItem? item = config.DownloadQueue.FirstOrDefault(x => x.Id == entry.Id);
			if (item == null)
			{
				item = new VersionDownloadQueueItem
				{
					Id = entry.Id,
					VersionId = entry.VersionId,
					InstanceId = entry.InstanceId,
					CreatedAt = entry.StartedAt
				};
				config.DownloadQueue.Add(item);
			}
			item.State = state;
			item.Progress = entry.Progress;
			item.DownloadedBytes = entry.DownloadedBytes;
			item.TotalBytes = entry.TotalBytes;
			item.Message = message;
			SaveConfig(config);
		}
		catch
		{
			// 暂停/失败记录的持久化失败不应把下载线程再抛一次。
		}
	}

	private static void RemoveQueuedDownload(string taskId)
	{
		try
		{
			AppConfig config = LoadConfig();
			int removed = config.DownloadQueue.RemoveAll(x => x.Id == taskId);
			if (removed > 0) SaveConfig(config);
		}
		catch
		{
		}
	}
}
