using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>本地共享 JobCenter；测试可通过 ResetSharedForTest 指向隔离临时目录。</summary>
public static class JobStore
{
	private static readonly object Gate = new();
	private static JobCenter? _shared;
	private static string? _directoryOverride;

	public static JobCenter Shared
	{
		get
		{
			lock (Gate)
			{
				return _shared ??= new JobCenter(_directoryOverride ?? Path.Combine(PlatformPaths.GetConfigDirectory(), "jobs"));
			}
		}
	}

	internal static void ResetSharedForTest(string? directory)
	{
		lock (Gate)
		{
			_shared = null;
			_directoryOverride = directory;
		}
	}
}

/// <summary>
/// R3 / W2-1：统一 Job 中心的本地 API——轮询快照、单任务、SSE 事件流、协作式取消/暂停/继续。
/// </summary>
public static partial class LocalApiService
{
	private static readonly JsonSerializerOptions JobsJsonOpts = new()
	{
		PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
		WriteIndented = false,
		Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) }
	};

	/// <summary>读取既有内存任务并投影为只读 JobRecord（持各自门锁分别读取，避免与旧执行器竞态）。</summary>
	private static List<JobRecord> ReadLiveJobs(DateTimeOffset now)
	{
		var live = new List<JobRecord>();
		lock (DownloadGate) { live.AddRange(JobProjection.FromDownloads(DownloadTasks, now)); }
		lock (ContentGate) { live.AddRange(JobProjection.FromContents(ContentTasks, now)); }
		lock (UpdateGate) { live.AddRange(JobProjection.FromUpdate(UpdateState, UpdateProgress, UpdateVersion, UpdateError, now)); }
		return live;
	}

	private static object BuildJobsPayload(JobCenter center, JobSnapshot snapshot, IReadOnlyList<JobRecord> live)
	{
		(List<JobRecord> jobs, long revision, int activeCount) = JobProjection.Merge(snapshot, live);
		return new
		{
			schemaVersion = snapshot.SchemaVersion,
			generatedAt = snapshot.GeneratedAt,
			revision,
			activeCount,
			recoveredInterrupted = center.RecoveredInterrupted,
			recoveryNote = center.RecoveryNote,
			persistenceError = center.LastPersistenceError,
			jobs
		};
	}

	private static async Task WriteJobsJsonAsync(HttpListenerResponse response, int statusCode, object payload)
	{
		byte[] bytes = JsonSerializer.SerializeToUtf8Bytes(payload, JobsJsonOpts);
		response.StatusCode = statusCode;
		response.ContentType = "application/json; charset=utf-8";
		response.ContentLength64 = bytes.Length;
		await response.OutputStream.WriteAsync(bytes, 0, bytes.Length);
	}

	/// <summary>GET /api/jobs —— 轮询快照（与 SSE 事件的 data 同构）。</summary>
	private static async Task HandleListJobsAsync(HttpListenerResponse response)
	{
		JobCenter center = JobStore.Shared;
		List<JobRecord> live = ReadLiveJobs(DateTimeOffset.UtcNow);
		center.MirrorLegacy(live); // 第三阶段：镜像进持久列表（只读可见性历史），重启后转为 interrupted
		JobSnapshot snapshot = center.Snapshot();
		await WriteJobsJsonAsync(response, 200, BuildJobsPayload(center, snapshot, live));
	}

	/// <summary>GET /api/jobs/{id} —— 单任务详情。</summary>
	private static async Task HandleGetJobAsync(HttpListenerResponse response, string id)
	{
		JobRecord? job = JobStore.Shared.Get(id);
		if (job == null)
		{
			await WriteJobsJsonAsync(response, 404, new { ok = false, errorCode = JobCenter.ErrorNotFound, message = "任务不存在：" + id });
			return;
		}
		await WriteJobsJsonAsync(response, 200, job);
	}

	/// <summary>
	/// GET /api/jobs/events —— SSE。每个 revision 变更加发一次 <c>event: snapshot</c>，数据与 /api/jobs 同构；
	/// <c>?once=1</c> 仅发首帧后结束（便于轮询降级/测试）。单连接最长 30 秒，期间每 5 秒心跳注释。
	/// </summary>
	private static async Task HandleJobEventsAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		bool once = string.Equals(request.QueryString["once"], "1", StringComparison.Ordinal);
		response.StatusCode = 200;
		response.ContentType = "text/event-stream; charset=utf-8";
		response.Headers["Cache-Control"] = "no-cache";
		response.SendChunked = true;
		long lastRevision = -1;
		DateTimeOffset started = DateTimeOffset.UtcNow;
		DateTimeOffset lastWrite = started;
		try
		{
			while (true)
			{
				JobCenter center = JobStore.Shared;
				List<JobRecord> live = ReadLiveJobs(DateTimeOffset.UtcNow);
				center.MirrorLegacy(live);
				JobSnapshot snapshot = center.Snapshot();
				long revision = JobProjection.Merge(snapshot, live).Revision;
				if (revision != lastRevision)
				{
					// 统一 revision 同时覆盖持久 revision 与旧任务投影指纹；revision 未变即不重发。
					string json = JsonSerializer.Serialize(BuildJobsPayload(center, snapshot, live), JobsJsonOpts);
					byte[] frame = Encoding.UTF8.GetBytes("event: snapshot\ndata: " + json + "\n\n");
					await response.OutputStream.WriteAsync(frame, 0, frame.Length);
					await response.OutputStream.FlushAsync();
					lastRevision = revision;
					lastWrite = DateTimeOffset.UtcNow;
					if (once) break;
				}
				else if (!once && (DateTimeOffset.UtcNow - lastWrite).TotalSeconds >= 5)
				{
					byte[] beat = Encoding.UTF8.GetBytes(": heartbeat\n\n");
					await response.OutputStream.WriteAsync(beat, 0, beat.Length);
					await response.OutputStream.FlushAsync();
					lastWrite = DateTimeOffset.UtcNow;
				}
				if (once || (DateTimeOffset.UtcNow - started).TotalSeconds >= 30) break;
				await Task.Delay(250);
			}
		}
		catch (Exception ex) when (ex is IOException or HttpListenerException or ObjectDisposedException)
		{
			// 客户端断开：正常结束事件流，不当作服务器错误。
		}
	}

	/// <summary>POST /api/jobs/{id}/cancel —— 协作式取消请求。不可取消/已结束返回 409 明确错误码。</summary>
	private static async Task HandleCancelJobAsync(HttpListenerResponse response, string id)
	{
		bool ok = JobStore.Shared.RequestCancel(id, out JobRecord? job, out string? errorCode);
		if (ok)
		{
			await WriteJobsJsonAsync(response, 202, new { ok = true, cancelRequested = job!.CancelRequested, job });
			return;
		}
		int status = errorCode == JobCenter.ErrorNotFound ? 404 : 409;
		await WriteJobsJsonAsync(response, status, new { ok = false, errorCode, message = errorCode == JobCenter.ErrorNotCancellable ? "该任务当前阶段不可取消" : (errorCode == JobCenter.ErrorNotFound ? "任务不存在" : "任务已结束，无需取消"), job });
	}

	/// <summary>POST /api/jobs/{id}/pause 或 /resume —— 仅对声明 Pausable 的任务生效，否则 409 JOB-NOT-PAUSABLE。</summary>
	private static async Task HandlePauseJobAsync(HttpListenerResponse response, string id, bool paused)
	{
		// 第三阶段控制桥：live-download-* 的暂停/继续转交给旧下载状态机（与 /api/downloads/{id}/pause|resume 同一套字段与执行器）。
		if (id.StartsWith("live-download-", StringComparison.Ordinal))
		{
			bool handled = TryControlLiveDownload(id, paused, out string? liveError);
			if (handled)
			{
				if (liveError == null)
				{
					JobRecord? liveJob = ReadLiveJobs(DateTimeOffset.UtcNow).FirstOrDefault(j => j.Id == id);
					await WriteJobsJsonAsync(response, 200, new { ok = true, job = liveJob });
				}
				else
				{
					int liveStatus = liveError == JobCenter.ErrorNotFound ? 404 : 409;
					await WriteJobsJsonAsync(response, liveStatus, new { ok = false, errorCode = liveError, message = liveError == JobCenter.ErrorNotPausable ? "该任务当前阶段不可暂停或继续" : "任务不存在" });
				}
				return;
			}
		}
		bool ok = JobStore.Shared.SetPaused(id, paused, out JobRecord? job, out string? errorCode);
		if (ok)
		{
			await WriteJobsJsonAsync(response, 200, new { ok = true, job });
			return;
		}
		int status = errorCode == JobCenter.ErrorNotFound ? 404 : 409;
		await WriteJobsJsonAsync(response, status, new { ok = false, errorCode, message = errorCode == JobCenter.ErrorNotPausable ? "该任务当前阶段不可暂停或继续" : "任务不存在", job });
	}

	/// <summary>
	/// 把统一 Job 的 pause/resume 映射到旧下载条目：启用暂停时的同一组状态变更（PauseRequested/Status/speed/Message/Cancellation），
	/// 恢复时同样走 RemoveQueuedDownload + RunDownloadTaskAsync 启动旧执行器；不支持的阶段返回 JOB-NOT-PAUSABLE，不假装暂停。
	/// </summary>
	private static bool TryControlLiveDownload(string id, bool paused, out string? errorCode)
	{
		errorCode = null;
		const string prefix = "live-download-";
		if (!id.StartsWith(prefix, StringComparison.Ordinal)) return false;
		string taskId = id.Substring(prefix.Length);
		DownloadTaskEntry? entry = null;
		CancellationTokenSource? cts = null;
		lock (DownloadGate)
		{
			entry = DownloadTasks.FirstOrDefault(x => x.Id == taskId);
			if (entry == null) { errorCode = JobCenter.ErrorNotFound; return true; }
			if (paused)
			{
				if (entry.Status != "downloading" && entry.Status != "queued") { errorCode = JobCenter.ErrorNotPausable; return true; }
				entry.PauseRequested = true;
				entry.Status = "paused";
				entry.BytesPerSecond = 0;
				entry.Message = "已暂停，可继续下载";
				try { entry.Cancellation?.Cancel(); } catch { }
			}
			else
			{
				if (entry.Status != "paused") { errorCode = JobCenter.ErrorNotPausable; return true; }
				entry.PauseRequested = false;
				entry.Status = "queued";
				entry.Message = "继续下载";
				entry.BytesPerSecond = 0;
				entry.Cancellation = new CancellationTokenSource();
				cts = entry.Cancellation;
			}
		}
		if (paused)
		{
			UpsertQueuedDownload(entry, VersionDownloadQueueState.Paused, entry.Message);
			return true;
		}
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
		RemoveQueuedDownload(entry.Id);
		DownloadTaskEntry runningEntry = entry;
		string gameDir = entry.GameDirectory;
		CancellationToken token = cts!.Token;
		// 可注入的续传启动器（仅测试替换，生产为 null 走真实下载执行器）
		if (ResumeDownloadStarterForTest != null) ResumeDownloadStarterForTest(runningEntry, gameDir, token);
		else _ = Task.Run(() => RunDownloadTaskAsync(runningEntry, gameDir, token));
		return true;
	}

	internal static Action<DownloadTaskEntry, string, CancellationToken>? ResumeDownloadStarterForTest;
}
