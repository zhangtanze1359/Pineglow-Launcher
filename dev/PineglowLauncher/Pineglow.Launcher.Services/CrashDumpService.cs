using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.Json;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 异常退出转储（T-87）。
/// <para>
/// t53（Issue #7 #15）：转储**不再写进游戏的 <c>crash-reports/</c>**，改写到启动器自己的数据目录
/// <c>&lt;AppData&gt;\PineglowLauncher\crash-dumps\</c>。理由：`pineglow-exit-*.json` 混在游戏崩溃报告里
/// 既干扰「游戏自己崩了没」的判断，任务管理器结束游戏也会生成噪声；启动器自己的诊断产物应该待在自己的目录。
/// </para>
/// <para>
/// t53（Issue #7 #9）：文件名与 JSON 里的 <c>startedAt</c>/<c>exitedAt</c> 统一用**本地时区**，
/// 与日志正文、日志文件名对齐（原来文件名是 UTC、exitedAt 是 Z、startedAt 是 +08:00，同一件事三种写法）。
/// </para>
/// <para>写失败永不抛出（退出监听不能被转储拖垮）。</para>
/// </summary>
public static class CrashDumpService
{
	/// <summary>转储目录名（启动器数据目录下的子目录）。</summary>
	public const string CrashDumpFolderName = "crash-dumps";

	/// <summary>
	/// 转储目录：默认 <c>%AppData%\PineglowLauncher\crash-dumps</c>；便携模式或测试可显式传 <paramref name="dataRoot"/>。
	/// </summary>
	public static string GetCrashDumpDirectory(string? dataRoot = null)
	{
		string root = string.IsNullOrWhiteSpace(dataRoot) ? PlatformPaths.GetConfigDirectory() : dataRoot;
		return Path.Combine(root, CrashDumpFolderName);
	}

	/// <summary>统一时区（t53 #9）：日志正文、日志文件名日期、转储文件名、JSON 时间戳都用**本地时区**。</summary>
	public static DateTimeOffset ToLocalTimestamp(DateTimeOffset value) => value.ToLocalTime();

	/// <summary>转储文件名里的时间戳（本地时区、固定格式、与日志正文同一套时钟）。</summary>
	public static string FormatDumpStamp(DateTimeOffset exitedAt) =>
		ToLocalTimestamp(exitedAt).ToString("yyyyMMdd-HHmmss-fff", CultureInfo.InvariantCulture);

	/// <summary>JSON 里的时间戳（本地时区 + 显式偏移，和 <c>startedAt</c> 同一写法）。</summary>
	public static string FormatIsoLocal(DateTimeOffset value) =>
		ToLocalTimestamp(value).ToString("o", CultureInfo.InvariantCulture);

	/// <summary>时区说明（写进 JSON 与日志，便于用户对照「日志 02:18:32」和「转储文件名 021832」）。</summary>
	public static string LocalTimeZoneLabel() => LauncherLog.TimeZoneLabel();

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
		DateTimeOffset startedAt,
		string? dataRoot = null)
	{
		if (exit.ExitCode == 0) return null;
		return TryWrite(gameDirectory, instanceId, instanceName, pid, exit.ExitCode ?? -1, startedAt, exit.ExitedAt, dataRoot);
	}

	/// <summary>
	/// 写入异常退出转储；返回转储文件完整路径，失败返回 null。
	/// <paramref name="gameDirectory"/> 只用于读游戏的 <c>logs/latest.log</c> 尾部与在转储里记录游戏路径，
	/// **不再**作为转储的落地目录（t53 #15）。
	/// </summary>
	public static string? TryWrite(
		string gameDirectory,
		string instanceId,
		string instanceName,
		int pid,
		int exitCode,
		DateTimeOffset startedAt,
		DateTimeOffset exitedAt,
		string? dataRoot = null)
	{
		try
		{
			string dumpDir = GetCrashDumpDirectory(dataRoot);
			Directory.CreateDirectory(dumpDir);
			string stamp = FormatDumpStamp(exitedAt);
			string path = Path.Combine(dumpDir, "pineglow-exit-" + stamp + ".json");

			string latestLog = string.IsNullOrWhiteSpace(gameDirectory)
				? string.Empty
				: Path.Combine(gameDirectory, "logs", "latest.log");
			string latestTail = string.Empty;
			try
			{
				if (latestLog.Length > 0 && File.Exists(latestLog))
				{
					using FileStream fs = File.Open(latestLog, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
					long start = Math.Max(0, fs.Length - 4096);
					fs.Seek(start, SeekOrigin.Begin);
					using StreamReader reader = new StreamReader(fs);
					latestTail = reader.ReadToEnd();
				}
			}
			catch { /* 读不到日志尾部不影响转储本体 */ }

			// t53 #9：两个时间戳都走本地时区（同一个偏移），不再一个 Z 一个 +08:00。
			string startedLocal = FormatIsoLocal(startedAt);
			string exitedLocal = FormatIsoLocal(exitedAt);
			var dump = new Dictionary<string, object?>(StringComparer.Ordinal)
			{
				["kind"] = "pineglow-abnormal-exit",
				["version"] = 2,
				["instanceId"] = instanceId,
				["instanceName"] = instanceName,
				["pid"] = pid,
				["exitCode"] = exitCode,
				["startedAt"] = startedLocal,
				["exitedAt"] = exitedLocal,
				["timeZone"] = LocalTimeZoneLabel(),
				["durationMs"] = Math.Max(0, (exitedAt - startedAt).TotalMilliseconds),
				["gameDirectory"] = gameDirectory,
				["launcherLogDirectory"] = LauncherLog.GetLogDirectory(),
				["launcherLogFile"] = LauncherLog.GetCurrentLogFile(),
				["gameLatestLog"] = latestLog,
				// t53 #15：转储落在启动器数据目录，不再污染游戏的 crash-reports/
				["crashDumpsDirectory"] = dumpDir,
				["guidance"] = "请把本文件与 launcherLogFile、gameLatestLog 一起提供以便排查；也可以打开日志查看器查看崩溃前后的输出。",
				["gameLatestLogTail"] = latestTail
			};
			File.WriteAllText(path, JsonSerializer.Serialize(dump, new JsonSerializerOptions { WriteIndented = true }), Encoding.UTF8);
			LauncherLog.Info("[crash-dump] 已写入异常退出转储（本地时区 " + LocalTimeZoneLabel() + "）：" + path);
			return path;
		}
		catch (Exception ex)
		{
			LauncherLog.Warn("[crash-dump] 写转储失败（忽略，不影响退出流程）：" + ex.Message);
			return null;
		}
	}
}
