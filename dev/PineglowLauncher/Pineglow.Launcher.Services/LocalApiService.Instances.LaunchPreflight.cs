using System;

namespace Pineglow.Launcher.Services;

public static partial class LocalApiService
{
	/// <summary>
	/// W2-4 补口（真机探测发现的 GAP）：启动前硬预检（资源完整性 / Java 主版本 / 版本文件缺失）
	/// 在进入 LauncherService 之前就把请求拦下，因此**不会**产生流水线快照——用户点启动被拒后
	/// 只有一次性 toast，关掉启动器再打开就查不到「上次为什么没启动起来」。
	/// 这里把预检拒绝也落成一份 snapshot（失败步骤 = preflight，带错误码与可读原因），
	/// 并写入实例 logs/.pineglow/launch-pipeline-last.json，重启后仍可回读。
	/// </summary>
	private static void RecordPreflightRejection(string instanceId, string gameDirectory, string message)
	{
		DateTimeOffset now = DateTimeOffset.UtcNow;
		LaunchPipeline pipeline = new LaunchPipeline(instanceId);
		pipeline.Start(now);
		pipeline.FailStep("preflight", "PG-LAUNCH-PREFLIGHT", message, now);
		LaunchPipelineSnapshot snapshot = pipeline.Snapshot();
		LaunchSessionRegistry.Record(instanceId, snapshot);
		if (!string.IsNullOrWhiteSpace(gameDirectory))
		{
			try
			{
				LaunchSessionRegistry.Persist(gameDirectory, snapshot);
			}
			catch (System.IO.IOException)
			{
				// 落盘失败不能掩盖真正的启动失败原因：内存里仍保留本次快照供当前进程读取。
			}
		}
	}
}
