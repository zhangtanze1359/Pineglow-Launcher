using System;
using System.Collections.Generic;
using System.Linq;

namespace Pineglow.Launcher.Services;

/// <summary>
/// R3 / W2-1 第二阶段：把既有内存任务（版本下载 / 内容安装 / 启动器更新）只读投影为统一 JobRecord，
/// 与持久 JobCenter 任务合并进同一快照。投影不改写旧状态机、不提供控制（cancellable/pausable=false），
/// 仅提供可见性与同构字段；真正的控制接线在后续阶段替换旧执行器时再做。
/// </summary>
public static class JobProjection
{
	public const string DownloadFailed = "DOWNLOAD-FAILED";
	public const string ContentFailed = "CONTENT-INSTALL-FAILED";
	public const string UpdateFailed = "UPDATE-FAILED";
	public const string LivePrefix = "live-";

	/// <summary>旧状态字符串 → 统一阶段；未知值保守归为 queued（不猜测成功）。</summary>
	public static JobPhase PhaseOf(string? status)
	{
		switch ((status ?? string.Empty).Trim().ToLowerInvariant())
		{
			case "downloading":
			case "running":
			case "extracting":
			case "verifying":
			case "applying":
			case "installing":
				return JobPhase.Running;
			case "paused":
				return JobPhase.Paused;
			case "completed":
			case "succeeded":
			case "done":
				return JobPhase.Succeeded;
			case "failed":
			case "error":
				return JobPhase.Failed;
			case "cancelled":
			case "canceled":
				return JobPhase.Cancelled;
			default:
				return JobPhase.Queued;
		}
	}

	private static double Clamp(double value) => double.IsFinite(value) ? Math.Clamp(value, 0.0, 1.0) : 0.0;

	internal static IEnumerable<JobRecord> FromDownloads(IEnumerable<DownloadTaskEntry> tasks, DateTimeOffset now)
	{
		foreach (DownloadTaskEntry t in tasks)
		{
			JobPhase phase = PhaseOf(t.Status);
			bool active = phase is JobPhase.Queued or JobPhase.Running or JobPhase.Paused;
			double progress = Clamp(t.Progress);
			long total = Math.Max(0, t.TotalBytes);
			long bytes = Math.Max(0, t.DownloadedBytes);
			long speed = Math.Max(0, (long)Math.Round(t.BytesPerSecond));
			double? eta = total > bytes && speed > 0 ? Math.Round((double)(total - bytes) / speed, 1) : null;
			yield return new JobRecord
			{
				Id = LivePrefix + "download-" + t.Id,
				Type = JobTypes.Install,
				SubjectId = t.VersionId ?? string.Empty,
				SubjectName = string.IsNullOrWhiteSpace(t.VersionId) ? "版本下载" : "Minecraft " + t.VersionId,
				Phase = phase,
				Progress = phase == JobPhase.Queued ? null : progress,
				Bytes = total > 0 || bytes > 0 ? bytes : null,
				TotalBytes = total > 0 ? total : null,
				Speed = speed > 0 ? speed : null,
				Eta = eta,
				Cancellable = false, // 控制仍归旧 /api/downloads 端点；本投影阶段不提供假控制
				// 下载任务支持真实暂停/继续：统一 /api/jobs/{id}/pause|resume 会转交给旧下载状态机（不显示假暂停）。
				Pausable = active,
				Paused = phase == JobPhase.Paused,
				ErrorCode = phase == JobPhase.Failed ? DownloadFailed : null,
				LogsRef = null,
				Message = string.IsNullOrWhiteSpace(t.Message) ? null : t.Message,
				CreatedAt = t.StartedAt == default ? now : t.StartedAt,
				StartedAt = t.StartedAt == default ? null : t.StartedAt,
				UpdatedAt = now,
				FinishedAt = active ? null : now
			};
		}
	}

	internal static IEnumerable<JobRecord> FromContents(IEnumerable<ContentTaskEntry> tasks, DateTimeOffset now)
	{
		foreach (ContentTaskEntry t in tasks)
		{
			JobPhase phase = PhaseOf(t.Status);
			bool active = phase is JobPhase.Queued or JobPhase.Running or JobPhase.Paused;
			double progress = Clamp(t.Progress);
			yield return new JobRecord
			{
				Id = LivePrefix + "content-" + t.Id,
				Type = JobTypes.ContentInstall,
				SubjectId = string.IsNullOrWhiteSpace(t.ProjectId) ? (t.Id ?? string.Empty) : t.ProjectId,
				SubjectName = string.IsNullOrWhiteSpace(t.Title) ? (t.ProjectId ?? "内容安装") : t.Title,
				Phase = phase,
				Progress = phase == JobPhase.Queued ? null : progress,
				Cancellable = false,
				Pausable = false,
				Paused = false,
				ErrorCode = phase == JobPhase.Failed ? ContentFailed : null,
				Message = string.IsNullOrWhiteSpace(t.Message) ? null : t.Message,
				CreatedAt = t.StartedAt == default ? now : t.StartedAt,
				StartedAt = t.StartedAt == default ? null : t.StartedAt,
				UpdatedAt = now,
				FinishedAt = active ? null : now
			};
		}
	}

	public static IEnumerable<JobRecord> FromUpdate(string? state, double progress, string? version, string? error, DateTimeOffset now)
	{
		string s = (state ?? string.Empty).Trim().ToLowerInvariant();
		if (s.Length == 0 || s == "idle") yield break;
		JobPhase phase = s == "completed" ? JobPhase.Succeeded : PhaseOf(s);
		bool active = phase is JobPhase.Queued or JobPhase.Running or JobPhase.Paused;
		string v = string.IsNullOrWhiteSpace(version) ? string.Empty : " v" + version!.Trim();
		yield return new JobRecord
		{
			Id = LivePrefix + "update",
			Type = JobTypes.Update,
			SubjectId = "launcher",
			SubjectName = "启动器更新" + v,
			Phase = phase,
			Progress = phase == JobPhase.Queued ? null : Clamp(progress),
			Cancellable = false,
			Pausable = false,
			Paused = false,
			ErrorCode = phase == JobPhase.Failed ? UpdateFailed : null,
			Message = string.IsNullOrWhiteSpace(error) ? (phase == JobPhase.Running ? "更新处理中：" + s : null) : error,
			CreatedAt = now,
			StartedAt = phase == JobPhase.Running ? now : null,
			UpdatedAt = now,
			FinishedAt = active ? null : now
		};
	}

	/// <summary>活动任务投影的轻量指纹：任一旧任务状态/进度/字节/消息变化都会改变它，供 SSE/轮询判重。</summary>
	public static long LiveRevision(IReadOnlyList<JobRecord> live)
	{
		unchecked
		{
			ulong hash = 14695981039346656037UL;
			void Add(string? text)
			{
				if (text == null) { hash ^= 0xFF; hash *= 1099511628211UL; return; }
				foreach (char c in text) { hash ^= c; hash *= 1099511628211UL; }
				hash ^= 0x1F; hash *= 1099511628211UL;
			}
			foreach (JobRecord j in live)
			{
				Add(j.Id); Add(j.Phase.ToString()); Add(j.Progress?.ToString("R")); Add(j.Bytes?.ToString());
				Add(j.TotalBytes?.ToString()); Add(j.Speed?.ToString()); Add(j.Eta?.ToString()); Add(j.Message); Add(j.ErrorCode);
			}
			return (long)(hash & 0x7FFFFFFFFFFFFFFFUL);
		}
	}

	/// <summary>合并持久任务与只读投影（持久在前），并给出组合 revision（持久 revision * 1_000_003 + 活动指纹）。</summary>
	public static (List<JobRecord> Jobs, long Revision, int ActiveCount) Merge(JobSnapshot persistent, IReadOnlyList<JobRecord> live)
	{
		var jobs = new List<JobRecord>(persistent.Jobs.Count + live.Count);
		// 旧任务一旦被 MirrorLegacy 持久化，会同时存在于持久列表与实时投影中：同 id 以实时投影为准，避免重复。
		var liveIds = new HashSet<string>(live.Select(j => j.Id), StringComparer.Ordinal);
		jobs.AddRange(persistent.Jobs.Where(j => !liveIds.Contains(j.Id)));
		jobs.AddRange(live);
		long revision = unchecked(persistent.Revision * 1_000_003L + LiveRevision(live));
		int active = jobs.Count(j => !j.IsTerminal);
		return (jobs, revision, active);
	}
}
