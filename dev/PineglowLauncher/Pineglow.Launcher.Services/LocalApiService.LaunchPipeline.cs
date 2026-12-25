using System.IO;
using System.Linq;
using System.Net;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>W2-4 第八阶段：读取实例最近一次启动步骤快照，并对该实例 running.json 做一次 pid+启动时间对账。</summary>
public static partial class LocalApiService
{
	private static async Task HandleGetLaunchPipelineAsync(HttpListenerResponse response, string instanceId)
	{
		AppConfig config = LoadConfig();
		GameInstance instance = RequireInstance(config, instanceId);
		string gameDir = ResolveGameDirectory(config, instance);
		RunningProcessJournal journal = new RunningProcessJournal(Path.Combine(gameDir, "logs", ".pineglow"));
		RunningProcessReconcileResult reconciliation;
		try
		{
			reconciliation = journal.Reconcile(LaunchSessionRegistry.ProbeProcess);
		}
		catch (IOException ex)
		{
			await WriteJsonAsync(response, 500, new { ok = false, errorCode = "JOB-RUNNING-JOURNAL", message = "读取运行中进程登记失败：" + ex.Message });
			return;
		}
		LaunchPipelineSnapshot? snap = LaunchSessionRegistry.GetOrLoad(instanceId, gameDir);
		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			instanceId,
			snapshot = snap == null ? null : new
			{
				instanceId = snap.InstanceId,
				phase = snap.Phase,
				failedStepId = snap.FailedStepId,
				errorCode = snap.ErrorCode,
				steps = snap.Steps.Select(s => new
				{
					id = s.Id,
					label = s.Label,
					status = s.Status.ToString().ToLowerInvariant(),
					errorCode = s.ErrorCode,
					message = s.Message,
					startedAt = s.StartedAt,
					finishedAt = s.FinishedAt
				})
			},
			processJournal = new
			{
				alive = reconciliation.Alive,
				stale = reconciliation.Stale,
				fileCorrupt = reconciliation.FileCorrupt,
				note = reconciliation.Note
			}
		});
	}
}
