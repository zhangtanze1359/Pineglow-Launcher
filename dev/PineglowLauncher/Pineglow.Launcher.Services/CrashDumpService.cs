using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.Json;

namespace Pineglow.Launcher.Services;

/// <summary>
/// T-87：异常退出转储。游戏进程非零退出码时，在实例游戏目录的
/// <c>crash-reports/pineglow-exit-&lt;时间&gt;.json</c> 写一份转储文件：
/// 退出码、实例、PID、起止时间、启动器日志/游戏日志路径与最新日志尾部，
/// 便于用户按路径指引定位日志。写失败永不抛出（退出监听不能被转储拖垮）。
/// </summary>
public static class CrashDumpService
{
	/// <summary>
	/// T-100：按进程退出快照写转储。正常退出（ExitCode == 0）不写；
	/// 非 0（含退出码未知 null，按 -1 记）必写，使用快照里固化的退出时间。
	/// </summary>
	public static string? TryWriteForExit(
		string gameDirectory,
		string instanceId,
		string instanceName,
		int pid,
		LauncherService.ProcessExitSnapshot exit,
		DateTimeOffset startedAt)
	{
		if (exit.ExitCode == 0) return null;
		return TryWrite(gameDirectory, instanceId, instanceName, pid, exit.ExitCode ?? -1, startedAt, exit.ExitedAt);
	}

	/// <summary>写入异常退出转储；返回转储文件完整路径，失败返回 null。</summary>
	public static string? TryWrite(
		string gameDirectory,
		string instanceId,
		string instanceName,
		int pid,
		int exitCode,
		DateTimeOffset startedAt,
		DateTimeOffset exitedAt)
	{
		try
		{
			if (string.IsNullOrWhiteSpace(gameDirectory)) return null;
			string reportsDir = Path.Combine(gameDirectory, "crash-reports");
			Directory.CreateDirectory(reportsDir);
			string stamp = exitedAt.ToString("yyyyMMdd-HHmmss-fff");
			string path = Path.Combine(reportsDir, "pineglow-exit-" + stamp + ".json");

			string latestLog = Path.Combine(gameDirectory, "logs", "latest.log");
			string latestTail = string.Empty;
			try
			{
				if (File.Exists(latestLog))
				{
					using FileStream fs = File.Open(latestLog, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
					long start = Math.Max(0, fs.Length - 4096);
					fs.Seek(start, SeekOrigin.Begin);
					using StreamReader reader = new StreamReader(fs);
					latestTail = reader.ReadToEnd();
				}
			}
			catch { /* 读不到日志尾部不影响转储本体 */ }

			var dump = new Dictionary<string, object?>(StringComparer.Ordinal)
			{
				["kind"] = "pineglow-abnormal-exit",
				["version"] = 1,
				["instanceId"] = instanceId,
				["instanceName"] = instanceName,
				["pid"] = pid,
				["exitCode"] = exitCode,
				["startedAt"] = startedAt.ToString("o"),
				["exitedAt"] = exitedAt.ToString("o"),
				["durationMs"] = Math.Max(0, (exitedAt - startedAt).TotalMilliseconds),
				["gameDirectory"] = gameDirectory,
				["launcherLogDirectory"] = LauncherLog.GetLogDirectory(),
				["launcherLogFile"] = LauncherLog.GetCurrentLogFile(),
				["gameLatestLog"] = latestLog,
				["crashReportsDirectory"] = reportsDir,
				["guidance"] = "请把本文件与 launcherLogFile、gameLatestLog 一起提供以便排查；也可以打开日志查看器查看崩溃前后的输出。",
				["gameLatestLogTail"] = latestTail
			};
			File.WriteAllText(path, JsonSerializer.Serialize(dump, new JsonSerializerOptions { WriteIndented = true }), Encoding.UTF8);
			LauncherLog.Info("[crash-dump] 已写入异常退出转储：" + path);
			return path;
		}
		catch (Exception ex)
		{
			LauncherLog.Warn("[crash-dump] 写转储失败（忽略，不影响退出流程）：" + ex.Message);
			return null;
		}
	}
}
