using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.Json;

namespace Pineglow.Launcher.Services;

/// <summary>
/// W2-2 续传精度补口：把**下载进度**单独落盘（`jobs/download-progress.json`），与 `config.json` 解耦。
///
/// 为什么不写进 config：`config.json` 有「迁移只写回一次」「并发读只写一次」等契约测试，
/// 下载进度每秒写一次会把那些契约打红（本轮实测：两条 DownloadSourceHttpMigrationTests 变红后已回退）。
/// 进度又不是配置，放进独立小文件语义更干净：进程被强杀时，最多丢 1 秒进度，而不是整条任务或几十 MB。
/// </summary>
internal static class DownloadProgressStore
{
	private const string FileName = "download-progress.json";
	private static readonly object Gate = new();
	private static readonly JsonSerializerOptions Options = new() { WriteIndented = false };
	private static long _lastWriteTicks;

	/// <summary>测试缝：存储目录覆盖（null = 默认 %APPDATA% 下的 jobs 目录）。</summary>
	internal static string? DirectoryOverrideForTest { get; set; }

	private static string StoreDirectory => DirectoryOverrideForTest ?? Path.Combine(PlatformPaths.GetConfigDirectory(), "jobs");

	private static string FilePath => Path.Combine(StoreDirectory, FileName);

	public sealed class ProgressEntry
	{
		public long DownloadedBytes { get; set; }
		public long TotalBytes { get; set; }
		public double Progress { get; set; }
		public string Status { get; set; } = string.Empty;
	}

	/// <summary>节流保存（默认 1s）：同一秒内多次进度回调只写一次。</summary>
	public static void Save(string taskId, long downloadedBytes, long totalBytes, double progress, string status, bool force = false)
	{
		if (string.IsNullOrWhiteSpace(taskId)) return;
		lock (Gate)
		{
			DateTimeOffset now = DateTimeOffset.UtcNow;
			if (!force && now.Ticks - _lastWriteTicks < TimeSpan.TicksPerSecond) return;
			Dictionary<string, ProgressEntry> map = LoadUnlocked();
			map[taskId] = new ProgressEntry
			{
				DownloadedBytes = downloadedBytes,
				TotalBytes = totalBytes,
				Progress = progress,
				Status = status ?? string.Empty
			};
			WriteUnlocked(map);
			_lastWriteTicks = now.Ticks;
		}
	}

	/// <summary>任务结束（完成/失败/取消）时移除，避免文件无限增长。</summary>
	public static void Remove(string taskId)
	{
		if (string.IsNullOrWhiteSpace(taskId)) return;
		lock (Gate)
		{
			Dictionary<string, ProgressEntry> map = LoadUnlocked();
			if (map.Remove(taskId)) WriteUnlocked(map);
		}
	}

	public static ProgressEntry? Get(string taskId)
	{
		lock (Gate)
		{
			return LoadUnlocked().TryGetValue(taskId, out ProgressEntry? entry) ? entry : null;
		}
	}

	private static Dictionary<string, ProgressEntry> LoadUnlocked()
	{
		try
		{
			if (!File.Exists(FilePath)) return new Dictionary<string, ProgressEntry>(StringComparer.Ordinal);
			Dictionary<string, ProgressEntry>? map = JsonSerializer.Deserialize<Dictionary<string, ProgressEntry>>(File.ReadAllText(FilePath, Encoding.UTF8), Options);
			return map ?? new Dictionary<string, ProgressEntry>(StringComparer.Ordinal);
		}
		catch (JsonException)
		{
			return new Dictionary<string, ProgressEntry>(StringComparer.Ordinal);
		}
	}

	private static void WriteUnlocked(Dictionary<string, ProgressEntry> map)
	{
		try
		{
			Directory.CreateDirectory(StoreDirectory);
			string tmp = FilePath + ".tmp";
			File.WriteAllText(tmp, JsonSerializer.Serialize(map, Options), new UTF8Encoding(false));
			if (File.Exists(FilePath)) File.Delete(FilePath);
			File.Move(tmp, FilePath);
		}
		catch (IOException)
		{
			// 进度落盘失败不影响下载本身
		}
		catch (UnauthorizedAccessException)
		{
		}
	}

	internal static void ResetForTest()
	{
		lock (Gate)
		{
			try { if (File.Exists(FilePath)) File.Delete(FilePath); } catch (IOException) { }
			_lastWriteTicks = 0;
		}
	}
}
