using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 版本与下载。
/// <para>
/// 可安装版本的本地/远程列举、下载任务与任务列表。
/// </para>
/// </summary>
public static partial class LocalApiService
{
	/// <summary>
	/// 测试缝：版本删除在「释放 <c>DownloadGate</c>」之后、真正 <c>Directory.Delete</c> 之前调用。
	/// 生产默认 null，不改变行为；L3 用它把「检查完到删除前」的竞态窗口变成确定性断言。
	/// </summary>
	internal static Action? AfterDownloadGateReleaseForTest { get; set; }

	private static async Task HandleListVersionsAsync(HttpListenerResponse response)
	{
		AppConfig config = LoadConfig();
		string gameDir = ResolveGameDirectory(config, null);
		List<string> local = VersionResolver.ListLocalVersions(gameDir);
		await WriteJsonAsync(response, 200, new { gameDir, local });
	}

	private static async Task HandleListRemoteVersionsAsync(HttpListenerResponse response)
	{
		AppConfig config = LoadConfig();
		string gameDir = ResolveGameDirectory(config, null);
		using CancellationTokenSource cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
		List<VersionEntry> online = await new MinecraftDownloader(Outbound.Api, message => LauncherLog.Info("[versions] " + message))
			.FetchOnlineVersionsAsync(cts.Token, perSourceTimeout: TimeSpan.FromSeconds(12));
		var installed = new HashSet<string>(VersionResolver.ListLocalVersions(gameDir), StringComparer.Ordinal);
		await WriteJsonAsync(response, 200, new
		{
			gameDir,
			versions = online.Select(v => new { v.Id, v.Type, v.ReleaseTime, installed = installed.Contains(v.Id) })
		});
	}

	private static async Task HandleDownloadVersionAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		JsonDocument body = await ReadBodyAsync(request);
		string versionId = JsonUtil.GetString(body.RootElement, "versionId")?.Trim();
		if (string.IsNullOrWhiteSpace(versionId))
		{
			throw new InvalidOperationException("versionId 不能为空");
		}

		AppConfig config = LoadConfig();

		// N10-01：可选 instanceId。给出时下载完成后自动把该实例关联到新版本——
		// 用户反馈「下载页下载的版本启动不了」的根因就是下载只落文件、从不与实例关联，
		// 小白用户下载完回到主页点开始，实例仍无版本或仍是旧版本。
		string linkInstanceId = JsonUtil.GetString(body.RootElement, "instanceId")?.Trim() ?? string.Empty;
		if (!string.IsNullOrWhiteSpace(linkInstanceId))
		{
			// 提前校验实例存在，错误在排队前就报给用户，而不是下载完成后才失败。
			RequireInstance(config, linkInstanceId);
		}

		// issue #5（2026-12-09）：下载落点必须跟「要关联的实例」用同一个游戏目录。
		// 旧实现恒取全局目录，独立目录实例会得到「下载完成已关联，但实例目录里没有版本」的死胡同。
		string gameDir = ResolveDownloadGameDirectory(config, linkInstanceId);

		DownloadTaskEntry entry;
		lock (DownloadGate)
		{
			entry = new DownloadTaskEntry
			{
				Id = "dlv" + DateTimeOffset.Now.ToUnixTimeMilliseconds() + Guid.NewGuid().ToString("N").Substring(0, 6),
				VersionId = versionId,
				Status = "queued",
				Message = "排队中",
				StartedAt = DateTimeOffset.Now,
				InstanceId = linkInstanceId,
				GameDirectory = gameDir,
				Cancellation = new CancellationTokenSource()
			};
			DownloadTasks.Add(entry);
		}

		_ = Task.Run(() => RunDownloadTaskAsync(entry, gameDir, entry.Cancellation!.Token));
		await WriteJsonAsync(response, 200, new { ok = true, id = entry.Id, versionId, status = "queued", instanceId = entry.InstanceId });
	}

	/// <summary>
	/// 下载落点唯一解析口：给了实例就用实例目录，没给（或实例已被删除）用全局目录。
	/// 抽成可测方法是为了锁住 issue #5 的不变量——「关联哪个实例，就下载到那个实例的目录」。
	/// </summary>
	internal static string ResolveDownloadGameDirectory(AppConfig config, string? instanceId)
	{
		GameInstance? instance = string.IsNullOrWhiteSpace(instanceId)
			? null
			: config.Instances.FirstOrDefault(x => x.Id == instanceId);
		return ResolveGameDirectory(config, instance);
	}

	/// <summary>
	/// 删除一个本地版本目录（`DELETE /api/versions/{id}`）。
	/// <para>
	/// 删除是不可逆的，所以这里先把三类占用说清楚再动手：
	/// 运行中的实例、直接用这个版本启动的实例、以及 `inheritsFrom` 指向它的加载器档案。
	/// 只有「被实例直接使用」允许 `?force=1` 二次确认；运行中与被档案继承的版本一律拒绝——
	/// 删掉父版本会让 Fabric/Forge 档案变成半截，静默坏掉比报错更难查。
	/// </para>
	/// </summary>
	private static async Task HandleDeleteVersionAsync(HttpListenerRequest request, HttpListenerResponse response, string rawVersionId)
	{
		string versionId = (rawVersionId ?? string.Empty).Trim();
		if (!IsSafeVersionId(versionId))
		{
			await WriteJsonAsync(response, 400, new { ok = false, code = "invalid_version_id", error = "版本 id 非法：" + versionId });
			return;
		}

		AppConfig config = LoadConfig();
		string gameDir = ResolveGameDirectory(config, null);
		string versionDir = Path.Combine(gameDir, "versions", versionId);
		if (!Directory.Exists(versionDir))
		{
			await WriteJsonAsync(response, 404, new { ok = false, code = "version_not_found", error = "版本不存在：" + versionId });
			return;
		}

		bool force = string.Equals(request.QueryString["force"], "1", StringComparison.Ordinal)
			|| string.Equals(request.QueryString["force"], "true", StringComparison.OrdinalIgnoreCase);

		List<GameInstance> directUsers = config.Instances
			.Where(instance => PathSafetyGuard.PathsEqual(ResolveGameDirectory(config, instance), gameDir)
				&& string.Equals(instance.MinecraftVersion, versionId, StringComparison.OrdinalIgnoreCase))
			.ToList();
		List<GameInstance> runningUsers = directUsers.Where(instance => RunningInstanceRegistry.IsRunning(instance.Id)).ToList();
		if (runningUsers.Count > 0)
		{
			await WriteJsonAsync(response, 409, new
			{
				ok = false,
				code = "version_running",
				error = "该版本正在被运行中的实例使用：" + string.Join("、", runningUsers.Select(instance => instance.Name)),
				running = runningUsers.Select(instance => new { id = instance.Id, name = instance.Name }).ToList()
			});
			return;
		}

		List<string> inheritors = CollectVersionInheritors(gameDir, versionId);
		if (inheritors.Count > 0)
		{
			await WriteJsonAsync(response, 409, new
			{
				ok = false,
				code = "version_has_inheritors",
				error = "该版本被其他版本档案继承，不能直接删除：" + string.Join("、", inheritors),
				inheritors
			});
			return;
		}

		bool downloading;
		lock (DownloadGate)
		{
			downloading = DownloadTasks.Any(task => string.Equals(task.VersionId, versionId, StringComparison.OrdinalIgnoreCase)
				&& PathSafetyGuard.PathsEqual(task.GameDirectory, gameDir)
				&& (task.Status == "queued" || task.Status == "downloading" || task.Status == "paused"));
		}
		if (downloading)
		{
			await WriteJsonAsync(response, 409, new { ok = false, code = "version_downloading", error = "该版本正在下载中，不能删除" });
			return;
		}

		if (directUsers.Count > 0 && !force)
		{
			await WriteJsonAsync(response, 409, new
			{
				ok = false,
				code = "version_in_use",
				error = "该版本仍被以下实例使用：" + string.Join("、", directUsers.Select(instance => instance.Name)),
				instances = directUsers.Select(instance => new { id = instance.Id, name = instance.Name }).ToList()
			});
			return;
		}

		// 到达这里时 DownloadGate 已在上面释放；测试缝放在真正删除之前，
		// 让「检查通过后、删除前又加入下载任务」的窗口可被确定性地复现。
		AfterDownloadGateReleaseForTest?.Invoke();

		long freedBytes = GetDirectorySize(versionDir);
		try
		{
			Directory.Delete(versionDir, true);
		}
		catch (Exception ex)
		{
			await WriteJsonAsync(response, 500, new { ok = false, code = "version_delete_failed", error = "删除版本失败：" + ex.Message });
			return;
		}

		LauncherLog.Info("[versions] 已删除本地版本 " + versionId + "，释放 " + freedBytes + " 字节");
		await WriteJsonAsync(response, 200, new { ok = true, id = versionId, freedBytes });
	}

	/// <summary>版本 id 只允许版本目录名里确实会出现的字符；拒绝分隔符与 `..`，把路径穿越挡在文件系统之前。</summary>
	internal static bool IsSafeVersionId(string versionId)
	{
		if (string.IsNullOrWhiteSpace(versionId) || versionId.Length > 128) return false;
		if (versionId == "." || versionId == "..") return false;
		return Regex.IsMatch(versionId, "^[A-Za-z0-9._-]+$", RegexOptions.CultureInvariant);
	}

	private static string ReadInheritsFrom(string gameDir, string versionId)
	{
		string jsonPath = VersionResolver.GetVersionJsonPath(gameDir, versionId);
		if (!File.Exists(jsonPath)) return string.Empty;
		try
		{
			using JsonDocument doc = JsonDocument.Parse(File.ReadAllText(jsonPath));
			return (JsonUtil.GetString(doc.RootElement, "inheritsFrom") ?? string.Empty).Trim();
		}
		catch
		{
			// 损坏的版本文件由启动前的版本校验负责报错；这里不能因为它挡住别的版本删除。
			return string.Empty;
		}
	}

	/// <summary>找出所有 `inheritsFrom` 链上指向目标版本的档案（多级继承也覆盖）。</summary>
	internal static List<string> CollectVersionInheritors(string gameDir, string versionId)
	{
		List<string> inheritors = new List<string>();
		foreach (string candidate in VersionResolver.ListLocalVersions(gameDir))
		{
			if (string.Equals(candidate, versionId, StringComparison.OrdinalIgnoreCase)) continue;
			HashSet<string> visited = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { candidate };
			string current = candidate;
			for (int depth = 0; depth < 8; depth++)
			{
				string parent = ReadInheritsFrom(gameDir, current);
				if (string.IsNullOrWhiteSpace(parent)) break;
				if (string.Equals(parent, versionId, StringComparison.OrdinalIgnoreCase))
				{
					inheritors.Add(candidate);
					break;
				}
				if (!visited.Add(parent)) break;
				current = parent;
			}
		}
		return inheritors;
	}

	private static long GetDirectorySize(string directory)
	{
		long total = 0;
		try
		{
			foreach (string file in Directory.EnumerateFiles(directory, "*", SearchOption.AllDirectories))
			{
				try { total += new FileInfo(file).Length; } catch { }
			}
		}
		catch
		{
			// 尺寸只用于展示释放空间，算不出来不影响删除本身。
		}
		return total;
	}

	private static async Task RunDownloadTaskAsync(DownloadTaskEntry entry, string gameDir, CancellationToken ct)
	{
		try
		{
			lock (DownloadGate)
			{
				entry.Status = "downloading";
				entry.Message = "正在获取版本元数据";
				entry.SpeedSampleAt = DateTimeOffset.Now;
				entry.SpeedSampleBytes = entry.DownloadedBytes;
			}
			// 真机缺陷补口：进 downloading 立刻登记到 config.DownloadQueue，
			// 进程被强杀/崩溃后重启，/api/downloads 与 resume 仍能找到这条任务（不再 404）。
			UpsertQueuedDownload(entry, VersionDownloadQueueState.Downloading, entry.Message);
			_lastQueueUpsertTicks = DateTimeOffset.UtcNow.Ticks;

			var downloader = new MinecraftDownloader(Outbound.Api, msg =>
			{
				lock (DownloadGate)
				{
					entry.Message = msg;
				}
			}, progress =>
			{
				lock (DownloadGate)
				{
					// 字节进度回调的 Percentage 是 0，只用于刷新速度/大小；
					// 不能把阶段百分比覆盖回 0，否则进度条会倒退。
					if (progress.Percentage > 0) entry.Progress = progress.Percentage;
					entry.DownloadedBytes = progress.DownloadedBytes;
					entry.TotalBytes = progress.TotalBytes;
					if (!string.IsNullOrWhiteSpace(progress.Message))
					{
						entry.Message = progress.Message;
					}
					// 独立进度文件（1s 节流）：强杀最多丢 1 秒进度，且不写 config.json（避免打红配置迁移契约）。
					DownloadProgressStore.Save(entry.Id, entry.DownloadedBytes, entry.TotalBytes, entry.Progress, "downloading");
					DateTimeOffset now = DateTimeOffset.Now;
					double seconds = (now - entry.SpeedSampleAt).TotalSeconds;
					// 只在「开始下载」时登记一次（进度期间不写 config：避免高频写盘，且不与配置迁移的写回计数互相干扰）。
					if (seconds >= 0.5)
					{
						long delta = progress.DownloadedBytes - entry.SpeedSampleBytes;
						if (delta >= 0) entry.BytesPerSecond = delta / seconds;
						entry.SpeedSampleAt = now;
						entry.SpeedSampleBytes = progress.DownloadedBytes;
					}
				}
			});

			// W2-3 第十二阶段：往**已有实例**安装版本会改实例目录，先自动落一个恢复点；失败不影响安装。
			if (!string.IsNullOrWhiteSpace(entry.InstanceId))
			{
				entry.RecoveryPointId = TryCreateAutoRecoveryPoint(entry.InstanceId, gameDir, "版本安装前自动恢复点") ?? string.Empty;
			}
			await downloader.InstallVersionAsync(gameDir, entry.VersionId, ct);
			// N10-01：下载完成后把目标实例关联到新版本（请求时指定了 instanceId 才做）。
			// 只在实例当前没有版本时才顺带补 BaseMinecraftVersion，避免覆盖加载器信息。
			string linkedInstanceId = entry.InstanceId;
			if (!string.IsNullOrWhiteSpace(linkedInstanceId))
			{
				AppConfig linkConfig = LoadConfig();
				GameInstance linkInstance = RequireInstance(linkConfig, linkedInstanceId);
				linkInstance.MinecraftVersion = entry.VersionId;
				if (string.IsNullOrWhiteSpace(linkInstance.BaseMinecraftVersion))
				{
					linkInstance.BaseMinecraftVersion = entry.VersionId;
				}
				SaveConfig(linkConfig);
			}
			lock (DownloadGate)
			{
				entry.Status = "completed";
				entry.Progress = 1.0;
				entry.BytesPerSecond = 0;
				entry.ResultInstanceId = linkedInstanceId;
				entry.Message = "安装完成";
			}
			DownloadProgressStore.Remove(entry.Id);
			RemoveQueuedDownload(entry.Id);
		}
		catch (OperationCanceledException) when (entry.PauseRequested || ct.IsCancellationRequested)
		{
			lock (DownloadGate)
			{
				entry.Status = "paused";
				entry.BytesPerSecond = 0;
				entry.Message = "已暂停，可继续下载";
			}
			DownloadProgressStore.Remove(entry.Id);
			UpsertQueuedDownload(entry, VersionDownloadQueueState.Paused, entry.Message);
		}
		catch (Exception ex)
		{
			lock (DownloadGate)
			{
				entry.Status = "failed";
				entry.BytesPerSecond = 0;
				entry.Message = ex.Message;
			}
			DownloadProgressStore.Remove(entry.Id);
			UpsertQueuedDownload(entry, VersionDownloadQueueState.Failed, ex.Message);
		}
	}


	private static async Task HandlePauseDownloadAsync(HttpListenerResponse response, string taskId)
	{
		DownloadTaskEntry? entry = null;
		string? earlyStatus = null;
		lock (DownloadGate)
		{
			entry = DownloadTasks.FirstOrDefault(x => x.Id == taskId);
			if (entry != null)
			{
				if (entry.Status == "downloading" || entry.Status == "queued")
				{
					entry.PauseRequested = true;
					entry.Status = "paused";
					entry.BytesPerSecond = 0;
					entry.Message = "已暂停，可继续下载";
					try { entry.Cancellation?.Cancel(); } catch { }
				}
				else
				{
					earlyStatus = entry.Status;
				}
			}
		}
		if (entry == null)
		{
			await WriteJsonAsync(response, 404, new { ok = false, message = "下载任务不存在或已结束" });
			return;
		}
		if (earlyStatus != null)
		{
			await WriteJsonAsync(response, 200, new { ok = true, id = entry.Id, status = earlyStatus });
			return;
		}
		UpsertQueuedDownload(entry, VersionDownloadQueueState.Paused, entry.Message);
		await WriteJsonAsync(response, 200, new { ok = true, id = entry.Id, status = "paused" });
	}

	private static async Task HandleResumeDownloadAsync(HttpListenerResponse response, string taskId, bool retry)
	{
		DownloadTaskEntry? entry;
		lock (DownloadGate)
		{
			entry = DownloadTasks.FirstOrDefault(x => x.Id == taskId);
		}
		if (entry == null)
		{
			// 重启后内存任务丢失：从持久化队列恢复。
			AppConfig queuedConfig = LoadConfig();
			VersionDownloadQueueItem? queued = queuedConfig.DownloadQueue.FirstOrDefault(x => x.Id == taskId);
			if (queued == null)
			{
				await WriteJsonAsync(response, 404, new { ok = false, message = "下载任务不存在或已完成" });
				return;
			}
			// 注意：这里**不能**把重建的任务写成 queued —— 紧随其后的 busy 检查会把 queued 当成
			// 「已经在跑」直接返回 200，worker 永远不会启动（真机实测：resume 返回 queued 但进度恒为 0）。
			DownloadProgressStore.ProgressEntry? snap = DownloadProgressStore.Get(queued.Id);
			entry = new DownloadTaskEntry
			{
				Id = queued.Id,
				VersionId = queued.VersionId,
				InstanceId = queued.InstanceId,
				Status = "interrupted",
				Message = "上次下载被中断，点继续恢复",
				StartedAt = queued.CreatedAt,
				Progress = Math.Max(queued.Progress, snap == null ? 0 : snap.Progress),
				DownloadedBytes = Math.Max(queued.DownloadedBytes, snap == null ? 0 : snap.DownloadedBytes),
				TotalBytes = queued.TotalBytes
			};
			lock (DownloadGate) { DownloadTasks.Add(entry); }
			queuedConfig.DownloadQueue.RemoveAll(x => x.Id == taskId);
			SaveConfig(queuedConfig);
		}

		string? busyStatus = null;
		lock (DownloadGate)
		{
			if (entry.Status == "downloading" || entry.Status == "queued") busyStatus = entry.Status;
			else if (entry.Status == "completed") busyStatus = "completed";
			else
			{
				entry.PauseRequested = false;
				entry.Status = "queued";
				entry.Message = retry ? "重试中" : "继续下载";
				entry.BytesPerSecond = 0;
				entry.Cancellation = new CancellationTokenSource();
			}
		}
		if (busyStatus != null)
		{
			await WriteJsonAsync(response, 200, new { ok = true, id = entry.Id, status = busyStatus });
			return;
		}
		RemoveQueuedDownload(entry.Id);
		// issue #5：续传沿用任务创建时确定的目标目录；内存任务丢失后从队列重建时，
		// 按 instanceId 重新解析（实例已删除则回退全局目录，不把任务卡死）。
		AppConfig resumeConfig = LoadConfig();
		if (string.IsNullOrWhiteSpace(entry.GameDirectory))
		{
			GameInstance? targetInstance = null;
			if (!string.IsNullOrWhiteSpace(entry.InstanceId))
			{
				try { targetInstance = RequireInstance(resumeConfig, entry.InstanceId); }
				catch (InvalidOperationException) { /* 实例已删除：回退全局目录 */ }
			}
			entry.GameDirectory = ResolveGameDirectory(resumeConfig, targetInstance);
		}
		string gameDir = entry.GameDirectory;
		CancellationTokenSource cts = entry.Cancellation!;
		_ = Task.Run(() => RunDownloadTaskAsync(entry, gameDir, cts.Token));
		await WriteJsonAsync(response, 200, new { ok = true, id = entry.Id, status = "queued" });
	}

	private static async Task HandleListDownloadsAsync(HttpListenerResponse response)
	{
		List<object> snapshot = new List<object>();
		HashSet<string> ids = new HashSet<string>(StringComparer.Ordinal);
		lock (DownloadGate)
		{
			foreach (DownloadTaskEntry task in DownloadTasks)
			{
				ids.Add(task.Id);
				snapshot.Add(new
				{
					task.Id,
					task.VersionId,
					task.InstanceId,
					task.ResultInstanceId,
					recoveryPointId = task.RecoveryPointId,
					name = "Minecraft " + task.VersionId + " 客户端",
					task.Status,
					task.Progress,
					task.DownloadedBytes,
					task.TotalBytes,
					task.BytesPerSecond,
					task.Message,
					task.StartedAt,
					canPause = task.Status == "downloading" || task.Status == "queued",
					canResume = task.Status == "paused" || task.Status == "failed",
					canRetry = task.Status == "failed"
				});
			}
		}
		// 重启后内存任务已消失，但暂停/失败的记录还在 config 里：合并返回，界面才能继续。
		// 有内存任务时不做这次读取，避免 1 秒轮询每次都读一遍 config.json。
		AppConfig config = DownloadTasks.Count == 0 ? LoadConfig() : new AppConfig();
		foreach (VersionDownloadQueueItem queued in config.DownloadQueue)
		{
			if (ids.Contains(queued.Id)) continue;
			string status = queued.State == VersionDownloadQueueState.Failed ? "failed" : "paused";
			DownloadProgressStore.ProgressEntry? progress = DownloadProgressStore.Get(queued.Id);
			long shownBytes = Math.Max(queued.DownloadedBytes, progress == null ? 0 : progress.DownloadedBytes);
			double shownProgress = Math.Max(queued.Progress, progress == null ? 0 : progress.Progress);
			snapshot.Add(new
			{
				queued.Id,
				queued.VersionId,
				queued.InstanceId,
				ResultInstanceId = "",
				name = "Minecraft " + queued.VersionId + " 客户端",
				Status = status,
				Progress = shownProgress,
				DownloadedBytes = shownBytes,
				// 独立进度快照用来补齐强杀瞬间的真实字节数（config 只记了起点）。
				queued.TotalBytes,
				BytesPerSecond = 0.0,
				queued.Message,
				queued.CreatedAt,
				canPause = false,
				canResume = true,
				canRetry = status == "failed"
			});
		}

		await WriteJsonAsync(response, 200, new { tasks = snapshot });
	}
}
