using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 存储卫生：实例 / 内容图标缓存 / 日志占用可见，并可清理缓存与日志。
/// 只删已知根目录下的文件，不接受客户端传入任意路径。
/// </summary>
public static partial class LocalApiService
{
	private static string ContentIconCacheDirectory => Path.Combine(PlatformPaths.GetConfigDirectory(), "content-icons");

	private static async Task HandleGetStorageAsync(HttpListenerResponse response)
	{
		AppConfig config = LoadConfig();
		long instances = 0;
		foreach (string dir in config.Instances
			.Select(i => ResolveGameDirectory(config, i))
			.Where(d => !string.IsNullOrWhiteSpace(d))
			.Distinct(StringComparer.OrdinalIgnoreCase))
		{
			instances += DirectorySize(dir);
		}
		long cache = DirectorySize(ContentIconCacheDirectory);
		long logs = DirectorySize(LauncherLog.GetLogDirectory());
		// v1.6.4：类目占用 + 可清理清单（预览只列启动器自有产物；执行按 id 精确匹配）。
		CleanupReport cleanup = StorageCleanupService.Build();
		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			instances,
			cache,
			logs,
			cacheDirectory = ContentIconCacheDirectory,
			logDirectory = LauncherLog.GetLogDirectory(),
			dataRoot = cleanup.DataRoot,
			cleanupCategories = cleanup.Categories.Select(c => new { key = c.Key, label = c.Label, bytes = c.Bytes, files = c.Files }).ToArray(),
			cleanupItems = cleanup.Items.Select(i => new { id = i.Id, category = i.Category, path = i.Path, reason = i.Reason, bytes = i.Bytes, files = i.Files }).ToArray(),
			reclaimableBytes = cleanup.ReclaimableBytes,
			reclaimableFiles = cleanup.ReclaimableFiles,
			cleanupTotalBytes = cleanup.TotalBytes
		});
	}

	private static async Task HandleCleanStorageAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		using JsonDocument body = await ReadBodyAsync(request);
		// v1.6.4：优先按「预览里的条目 id」清理（客户端只传 id，不传路径）。
		List<string> ids = new List<string>();
		if (body.RootElement.TryGetProperty("items", out JsonElement idArr) && idArr.ValueKind == JsonValueKind.Array)
		{
			foreach (JsonElement item in idArr.EnumerateArray())
			{
				if (item.ValueKind == JsonValueKind.String)
				{
					string id = (item.GetString() ?? string.Empty).Trim();
					if (id.Length > 0) ids.Add(id);
				}
			}
		}
		if (ids.Count > 0)
		{
			CleanupResult result = StorageCleanupService.Execute(ids);
			await WriteJsonAsync(response, 200, new
			{
				ok = result.Errors.Count == 0,
				freed = result.FreedBytes,
				files = result.RemovedFiles,
				removed = result.Removed,
				skipped = result.Skipped,
				errors = result.Errors
			});
			return;
		}

		List<string> targets = new List<string>();
		if (body.RootElement.TryGetProperty("targets", out JsonElement arr) && arr.ValueKind == JsonValueKind.Array)
		{
			foreach (JsonElement item in arr.EnumerateArray())
			{
				if (item.ValueKind == JsonValueKind.String)
				{
					string target = (item.GetString() ?? string.Empty).Trim().ToLowerInvariant();
					if (target == "cache" || target == "logs") targets.Add(target);
				}
			}
		}
		long freed = 0;
		List<string> cleaned = new List<string>();
		if (targets.Contains("cache"))
		{
			freed += DeleteFilesUnder(ContentIconCacheDirectory, keepPath: null);
			cleaned.Add("cache");
		}
		if (targets.Contains("logs"))
		{
			string current = LauncherLog.GetCurrentLogFile();
			freed += DeleteFilesUnder(LauncherLog.GetLogDirectory(), keepPath: current);
			cleaned.Add("logs");
		}
		await WriteJsonAsync(response, 200, new { ok = true, freed, cleaned });
	}

	private static long DirectorySize(string? path)
	{
		if (string.IsNullOrWhiteSpace(path) || !Directory.Exists(path)) return 0;
		long total = 0;
		try
		{
			foreach (string file in Directory.EnumerateFiles(path, "*", SearchOption.AllDirectories))
			{
				try { total += new FileInfo(file).Length; } catch { }
			}
		}
		catch { }
		return total;
	}

	private static long DeleteFilesUnder(string? path, string? keepPath)
	{
		if (string.IsNullOrWhiteSpace(path) || !Directory.Exists(path)) return 0;
		long freed = 0;
		try
		{
			foreach (string file in Directory.EnumerateFiles(path, "*", SearchOption.AllDirectories).ToList())
			{
				if (!string.IsNullOrWhiteSpace(keepPath)
					&& string.Equals(Path.GetFullPath(file), Path.GetFullPath(keepPath), StringComparison.OrdinalIgnoreCase))
				{
					continue;
				}
				try
				{
					long size = new FileInfo(file).Length;
					File.Delete(file);
					freed += size;
				}
				catch { }
			}
		}
		catch { }
		return freed;
	}
}
