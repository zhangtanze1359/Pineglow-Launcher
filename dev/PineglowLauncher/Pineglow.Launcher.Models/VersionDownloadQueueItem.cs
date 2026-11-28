using System;

namespace Pineglow.Launcher.Models;

public sealed class VersionDownloadQueueItem
{
	public string Id { get; set; } = Guid.NewGuid().ToString("N");

	public string VersionId { get; init; } = string.Empty;

	public string InstanceId { get; set; } = string.Empty;

	public VersionDownloadQueueState State { get; set; }

	public string Message { get; set; } = "等待下载";

	public double Progress { get; set; }

	public long DownloadedBytes { get; set; }

	public long TotalBytes { get; set; }

	public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.Now;

	public bool CanRemove
	{
		get
		{
			switch (State)
			{
			case VersionDownloadQueueState.Waiting:
			case VersionDownloadQueueState.Paused:
			case VersionDownloadQueueState.Failed:
				return true;
			default:
				return false;
			}
		}
	}
}
