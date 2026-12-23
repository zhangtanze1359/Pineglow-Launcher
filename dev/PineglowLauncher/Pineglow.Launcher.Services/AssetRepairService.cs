using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace Pineglow.Launcher.Services;

public sealed class AssetRepairStatus
{
	public string TaskId { get; init; } = string.Empty;
	public string InstanceId { get; init; } = string.Empty;
	public string State { get; set; } = "running";
	public int Total { get; set; }
	public int Completed { get; set; }
	public int Failed { get; set; }
	public int MissingAfter { get; set; }
	public string Message { get; set; } = string.Empty;
	public bool Done => State is "completed" or "partial" or "failed";
}

/// <summary>
/// 「修复游戏文件」后台任务：按 asset index 的缺失 objects 逐个下载，提供内存进度。
/// 下载 URL 复用 MirrorHelper 当前源；单文件失败只累计 failed，不让任务整体崩溃。
/// </summary>
public static class AssetRepairService
{
	private const string AssetBase = "https://resources.download.minecraft.net/";
	private static readonly object Gate = new object();
	private static readonly Dictionary<string, AssetRepairStatus> Jobs = new Dictionary<string, AssetRepairStatus>(StringComparer.Ordinal);
	private static readonly Dictionary<string, string> LatestTask = new Dictionary<string, string>(StringComparer.Ordinal);

	public static AssetRepairStatus Start(string instanceId, string gameDirectory, string versionId, HttpClient http, DownloadSource source, Action<string> log)
	{
		string taskId = "assets-" + Guid.NewGuid().ToString("N").Substring(0, 10);
		AssetRepairStatus status = new AssetRepairStatus { TaskId = taskId, InstanceId = instanceId };
		lock (Gate)
		{
			Jobs[taskId] = status;
			LatestTask[instanceId] = taskId;
		}

		_ = Task.Run(async () =>
		{
			try
			{
				await RepairAsync(status, gameDirectory, versionId, http, source, log);
			}
			catch (Exception ex)
			{
				SafeUpdate(status, s =>
				{
					s.State = "failed";
					s.Message = "修复失败：" + ex.Message;
				});
				log("[assets-repair] 失败: " + ex);
			}
		});
		return status;
	}

	public static AssetRepairStatus? GetStatus(string instanceId, string? taskId = null)
	{
		lock (Gate)
		{
			if (string.IsNullOrWhiteSpace(taskId))
			{
				if (!LatestTask.TryGetValue(instanceId, out string? latest)) return null;
				taskId = latest;
			}
			return Jobs.TryGetValue(taskId, out AssetRepairStatus? status) ? status : null;
		}
	}

	internal static async Task RepairAsync(AssetRepairStatus status, string gameDirectory, string versionId, HttpClient http, DownloadSource source, Action<string> log,
		Func<string, string, string?, CancellationToken, Task>? downloader = null)
	{
		downloader ??= (url, path, sha, ct) => DownloadAsync(http, url, path, sha, ct);
		AssetIntegrityResult initial = AssetIntegrityService.Inspect(gameDirectory, versionId);
		if (!initial.IndexPresent)
		{
			if (string.IsNullOrWhiteSpace(initial.IndexUrl))
				throw new InvalidOperationException("资源索引缺失，且版本元数据没有 assetIndex.url，无法修复。");
			await downloader(MirrorHelper.Rewrite(initial.IndexUrl, source), initial.IndexFilePath, initial.IndexSha1, CancellationToken.None);
			initial = AssetIntegrityService.Inspect(gameDirectory, versionId);
			if (!initial.IndexPresent)
				throw new InvalidOperationException("资源索引下载后仍不可读：" + initial.IndexFilePath);
		}

		IReadOnlyList<string> missing = initial.MissingHashes;
		SafeUpdate(status, s => { s.Total = missing.Count; s.Completed = 0; s.Failed = 0; s.Message = $"准备下载 {missing.Count} 个资源文件"; });
		log($"[assets-repair] instance={status.InstanceId} missing={missing.Count} index={initial.IndexId}");

		int completed = 0;
		int failed = 0;
		using SemaphoreSlim gate = new SemaphoreSlim(8);
		await Task.WhenAll(missing.Select(async hash =>
		{
			await gate.WaitAsync();
			try
			{
				string prefix = hash.Substring(0, 2);
				string output = Path.Combine(gameDirectory, "assets", "objects", prefix, hash);
				string url = AssetBase + prefix + "/" + hash;
				await downloader(MirrorHelper.Rewrite(url, source), output, hash, CancellationToken.None);
				Interlocked.Increment(ref completed);
				SafeUpdate(status, s => { s.Completed = completed; s.Failed = failed; });
			}
			catch (Exception ex)
			{
				Interlocked.Increment(ref failed);
				SafeUpdate(status, s => { s.Failed = failed; s.Message = "有资源下载失败，可重试"; });
				log("[assets-repair] object failed " + hash + ": " + ex.Message);
			}
			finally
			{
				gate.Release();
			}
		}));

		AssetIntegrityResult after = AssetIntegrityService.Inspect(gameDirectory, versionId);
		SafeUpdate(status, s =>
		{
			s.MissingAfter = after.MissingCount;
			s.State = after.MissingCount == 0 && s.Failed == 0 ? "completed" : "partial";
			s.Message = s.State == "completed" ? "游戏资源已修复" : $"仍有 {after.MissingCount} 个缺失、{s.Failed} 个下载失败";
		});
		log($"[assets-repair] done instance={status.InstanceId} state={status.State} missingAfter={after.MissingCount}");
	}

	private static async Task DownloadAsync(HttpClient http, string url, string path, string? expectedSha1, CancellationToken ct)
	{
		Directory.CreateDirectory(Path.GetDirectoryName(path)!);
		using HttpResponseMessage response = await http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, ct);
		response.EnsureSuccessStatusCode();
		await using (Stream input = await response.Content.ReadAsStreamAsync(ct))
		await using (FileStream output = File.Create(path))
			await input.CopyToAsync(output, ct);

		if (!string.IsNullOrWhiteSpace(expectedSha1))
		{
			using SHA1 sha = SHA1.Create();
			await using FileStream stream = File.OpenRead(path);
			string actual = Convert.ToHexString(sha.ComputeHash(stream)).ToLowerInvariant();
			if (!string.Equals(actual, expectedSha1, StringComparison.OrdinalIgnoreCase))
			{
				try { File.Delete(path); } catch { }
				throw new InvalidOperationException("下载后哈希校验失败：" + path);
			}
		}
	}

	private static void SafeUpdate(AssetRepairStatus status, Action<AssetRepairStatus> update)
	{
		try
		{
			lock (status) update(status);
		}
		catch
		{
			// 进度更新失败不影响修复主流程。
		}
	}
}
