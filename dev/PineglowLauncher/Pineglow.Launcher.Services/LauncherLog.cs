using System;
using System.Globalization;
using System.IO;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 轻量日志落盘：按天轮转 launcher-yyyyMMdd.log，保留最近 7 天，线程安全，失败不致命。
/// 目录：%AppData%\PineglowLauncher\logs（便携模式为 data\logs）。
/// <para>
/// t53（Issue #7 #9）：**全链路同一时区（本地时间）**——文件名的日期、正文时间戳、崩溃转储的文件名与 JSON
/// 时间戳都用 <see cref="TimeZoneInfo.Local"/>；每个新日志文件开头写一行时区说明，方便用户对照
/// 「日志 02:18:32」与「转储文件名 20261222-021832-xxx」。
/// </para>
/// </summary>
public static class LauncherLog
{
	private static readonly object Gate = new object();
	private static string _dir = string.Empty;
	private static string _file = string.Empty;
	private static StreamWriter? _writer;
	private static int _lastDay = -1;

	/// <summary>当前时区的可读说明：<c>Asia/Shanghai (UTC+08:00)</c>（t53 #9）。</summary>
	public static string TimeZoneLabel()
	{
		TimeSpan offset = TimeZoneInfo.Local.GetUtcOffset(DateTimeOffset.Now);
		string sign = offset < TimeSpan.Zero ? "-" : "+";
		return TimeZoneInfo.Local.Id + " (UTC" + sign + offset.Duration().ToString(@"hh\:mm", CultureInfo.InvariantCulture) + ")";
	}

	/// <summary>统一时间戳格式（本地时区，与正文/文件名/转储一致）。</summary>
	public static string FormatLocalTimestamp(DateTimeOffset value) =>
		value.ToLocalTime().ToString("yyyy-MM-dd HH:mm:ss.fff", CultureInfo.InvariantCulture);

	/// <summary>日志文件名日期（本地时区）。</summary>
	public static string FormatLogFileName(DateTimeOffset value) =>
		"launcher-" + value.ToLocalTime().ToString("yyyyMMdd", CultureInfo.InvariantCulture) + ".log";

	public static void Init(string? directory = null)
	{
		lock (Gate)
		{
			try
			{
				_dir = directory ?? Path.Combine(PlatformPaths.GetConfigDirectory(), "logs");
				Directory.CreateDirectory(_dir);
				RolloverLocked();
				CleanupOldLocked();
			}
			catch
			{
				_writer = null;
			}
		}
	}

	public static void Info(string message) => Write("INFO", message);

	public static void Warn(string message) => Write("WARN", message);

	public static void Error(string message) => Write("ERROR", message);

	public static void Error(string message, Exception ex) => Write("ERROR", message + " | " + ex);

	public static string GetLogDirectory() => _dir;

	public static string GetCurrentLogFile() => _file;

	private static void Write(string level, string message)
	{
		lock (Gate)
		{
			try
			{
				if (_writer == null)
				{
					return;
				}
				if (DateTime.Now.DayOfYear != _lastDay)
				{
					RolloverLocked();
				}
				_writer.WriteLine(FormatLocalTimestamp(DateTimeOffset.Now) + " [" + level + "] " + message);
				_writer.Flush();
			}
			catch
			{
				// 日志写入失败不影响主流程
			}
		}
	}

	private static void RolloverLocked()
	{
		try
		{
			string file = Path.Combine(_dir, FormatLogFileName(DateTimeOffset.Now));
			if (_writer != null && string.Equals(_file, file, StringComparison.Ordinal))
			{
				_lastDay = DateTime.Now.DayOfYear;
				return;
			}
			_writer?.Dispose();
			_file = file;
			_lastDay = DateTime.Now.DayOfYear;
			_writer = new StreamWriter(file, append: true) { AutoFlush = true };
			// t53 #9：新建的日志文件先写一行时区头（文件名日期 / 正文时间戳 / 崩溃转储时间戳三处已统一成本地时间）。
			if (_writer.BaseStream.Length == 0)
			{
				_writer.WriteLine("# 时区 " + TimeZoneLabel() + " —— 本文件文件名日期、正文时间戳、崩溃转储文件名与 JSON 时间戳均为本地时间");
			}
		}
		catch
		{
			_writer = null;
		}
	}

	private static void CleanupOldLocked()
	{
		try
		{
			DateTime cutoff = DateTime.Now.AddDays(-7);
			foreach (string file in Directory.GetFiles(_dir, "launcher-*.log"))
			{
				if (File.GetLastWriteTime(file) < cutoff)
				{
					try
					{
						File.Delete(file);
					}
					catch
					{
					}
				}
			}
		}
		catch
		{
		}
	}
}
