using System;
using System.Diagnostics;
using System.Linq;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// T-100：游戏进程退出后的收尾监听（从 LocalApiService.Instances.Launch.cs 拆出，保持单文件 ≤600 行）。
/// 先从 LauncherService 的退出快照读取 ExitCode/退出时间（在 Dispose 之前已固化），
/// 再写异常退出 dump、登记退出事件、累加游玩时长、执行退出后自动备份/自动关窗。
/// </summary>
public static partial class LocalApiService
{
	private static async Task HandleGameProcessExitAsync(
		Process process,
		string instanceId,
		string gameDir,
		string instanceName,
		int launchedPid,
		DateTimeOffset playStartedAt,
		bool autoCloseOnExit)
	{
		try
		{
			// T-100：从退出快照读取 ExitCode/退出时间（在 Dispose 前已固化），
			// 不与 LauncherService 后台任务的 process.Dispose() 竞态。
			LauncherService.ProcessExitSnapshot exit = await LauncherService.WaitForExitSnapshotAsync(process);
			int? gameExitCode = exit.ExitCode;
			DateTimeOffset exitedAt = exit.ExitedAt;
			// N09-09 补充（游戏退出显式提示）：登记本次退出（退出码 + 运行时长）。
			// 界面观察窗口按事件号去重后，对「秒退 / 退出码非 0」给一条持久提示。
			// T-100：非 0（含未知退出码）必写异常退出转储。
			string? exitDumpPath = CrashDumpService.TryWriteForExit(gameDir, instanceId, instanceName, launchedPid, exit, playStartedAt);
			RunningInstanceRegistry.GameExitInfo exitInfo = RunningInstanceRegistry.RecordGameExit(instanceId, gameExitCode, playStartedAt, exitedAt, exitDumpPath);
			lock (ConfigGate)
			{
				AppConfig latest = LoadConfig();
				GameInstance? target = latest.Instances.FirstOrDefault(x => x.Id == instanceId);
				if (target != null)
				{
					target.RecordPlaySession(playStartedAt, exitedAt);
					SaveConfig(latest);
				}
			}
			// D3②「退出后自动备份」：实例级开关，判定在 AutoBackupPlanner（纯函数），
			// 执行在 AutoBackupService（只读源存档、单条失败不中断）。
			//
			// 与"退出后自动关闭"的时序：**先备份，再关窗**，备份给 20 秒上限，超时放弃本次备份照常退出。
			// 反过来（先关窗再备份）会被下面的 Environment.Exit(0) 直接截断，开关就等于形同虚设。
			AutoBackupExitResult backup = await TryRunAutoBackupOnExitAsync(instanceId, exitInfo.EventId);
			if (autoCloseOnExit)
			{
				if (!backup.ShouldClose)
				{
					// S2：备份失败/超时 → 保留窗口，让用户看到原因、手动决定。
					// （写一条能被用户看到的日志；界面提示交由后续版本接入状态条。）
					Debug.WriteLine("[auto-close] 备份未成功完成，已按设置保留窗口：" + backup.Summary);
				}
				else
				{
					// P0.5：宿主无关投递（Avalonia 宿主注入 Dispatcher，WinUI 将来注入自己的）。
					HostDispatcher.Post(() =>
					{
						try
						{
							Environment.Exit(0);
						}
						catch
						{
						}
					});
				}
			}
		}
		catch
		{
		}
		finally
		{
			// MR03 收尾：无论退出监听是否成功，都要清掉运行态登记。
			RunningInstanceRegistry.MarkExited(instanceId);
		}
	}
}
