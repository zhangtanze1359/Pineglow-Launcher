namespace Pineglow.Launcher.Services;

/// <summary>W2-2 第九阶段：生产更新下载共用的统一限流/429 冷却/多源候选执行器（同一进程内单例）。</summary>
public static class UpdateDownloadRuntime
{
	private static readonly DownloadConcurrencyGate Gate = new(maxConcurrency: 2);
	private static readonly DownloadRetryCoordinator Coordinator = new();

	public static ManagedDownloadClient Client { get; } = new(Gate, Coordinator);
}
