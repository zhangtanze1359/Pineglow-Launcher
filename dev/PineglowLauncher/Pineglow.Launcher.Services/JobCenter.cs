using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Pineglow.Launcher.Services;

/// <summary>统一任务阶段（wire 值小写 camelCase）。</summary>
public enum JobPhase
{
	Queued,
	Running,
	Paused,
	Succeeded,
	Failed,
	Cancelled,
	Interrupted
}

/// <summary>任务类型常量（覆盖安装、整合包/内容安装、更新、校验、修复、导入、备份、导出）。</summary>
public static class JobTypes
{
	public const string Install = "install";
	public const string ContentInstall = "content_install";
	public const string Update = "update";
	public const string Verify = "verify";
	public const string Repair = "repair";
	public const string Import = "import";
	public const string Backup = "backup";
	public const string Export = "export";

	public static readonly IReadOnlyList<string> Known = new[]
	{
		Install, ContentInstall, Update, Verify, Repair, Import, Backup, Export
	};

	public static bool IsKnown(string? type) => type != null && Known.Contains(type, StringComparer.Ordinal);
}

/// <summary>
/// R3 / W2-1：统一 Job 记录。字段名按研究约定的 camelCase 输出：
/// id, type, subjectId, subjectName, phase, progress, bytes, speed, eta, cancellable, paused, errorCode, logsRef
/// （另带 totalBytes / pausable / cancelRequested / message / 时间戳；都可选且不伪造）。
/// </summary>
public sealed class JobRecord
{
	public string Id { get; set; } = string.Empty;
	public string Type { get; set; } = string.Empty;
	public string SubjectId { get; set; } = string.Empty;
	public string SubjectName { get; set; } = string.Empty;
	public JobPhase Phase { get; set; } = JobPhase.Queued;
	/// <summary>0..1；未知时为 null（不拿 0 冒充已知进度）。</summary>
	public double? Progress { get; set; }
	public long? Bytes { get; set; }
	public long? TotalBytes { get; set; }
	public long? Speed { get; set; }
	public double? Eta { get; set; }
	public bool Cancellable { get; set; }
	public bool Pausable { get; set; }
	public bool Paused { get; set; }
	public bool CancelRequested { get; set; }
	public string? ErrorCode { get; set; }
	public string? LogsRef { get; set; }
	public string? Message { get; set; }
	public DateTimeOffset CreatedAt { get; set; }
	public DateTimeOffset UpdatedAt { get; set; }
	public DateTimeOffset? StartedAt { get; set; }
	public DateTimeOffset? FinishedAt { get; set; }

	public JobRecord Clone() => (JobRecord)MemberwiseClone();

	public bool IsTerminal => Phase is JobPhase.Succeeded or JobPhase.Failed or JobPhase.Cancelled or JobPhase.Interrupted;
}

public sealed record JobSnapshot(int SchemaVersion, DateTimeOffset GeneratedAt, long Revision, IReadOnlyList<JobRecord> Jobs);

/// <summary>
/// R3 / W2-1：统一持久 Job 中心。
/// <para>
/// 单一事实源：内存列表 + 每次变更原子写盘（临时文件 + 覆盖移动）。重启加载时任何非终态任务
/// （queued/running/paused）一律转为 Interrupted 并带 errorCode=JOB-INTERRUPTED（不延续假进度）；
/// 损坏文件改名保存为 `.corrupt-*` 后从空列表恢复（不静默吞掉证据）。
/// 取消/暂停都是**协作式**：不可取消/不可暂停的任务返回明确错误码，不伪装成功；
/// 请求取消只置 cancelRequested（排队中可直接 cancelled），由任务执行者在安全点调用 MarkCancelled。
/// </para>
/// </summary>
public sealed class JobCenter
{
	public const int SchemaVersion = 1;
	public const int MaxRetainedJobs = 200;
	public const string ErrorNotFound = "JOB-NOT-FOUND";
	public const string ErrorNotCancellable = "JOB-NOT-CANCELLABLE";
	public const string ErrorNotPausable = "JOB-NOT-PAUSABLE";
	public const string ErrorInterrupted = "JOB-INTERRUPTED";

	private sealed class JobFile
	{
		public int SchemaVersion { get; set; } = JobCenter.SchemaVersion;
		public List<JobRecord> Jobs { get; set; } = new();
	}

	private static readonly JsonSerializerOptions JsonOpts = new()
	{
		PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
		WriteIndented = true,
		Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) }
	};

	private readonly object _gate = new();
	private readonly string _directory;
	private readonly string _filePath;
	private readonly List<JobRecord> _jobs = new();
	private long _revision;

	public string StatePath => _filePath;
	public string? RecoveryNote { get; private set; }
	public int RecoveredInterrupted { get; private set; }
	public string? LastPersistenceError { get; private set; }

	public JobCenter(string stateDirectory)
	{
		if (string.IsNullOrWhiteSpace(stateDirectory)) throw new ArgumentException("Job 状态目录不能为空", nameof(stateDirectory));
		_directory = Path.GetFullPath(stateDirectory);
		_filePath = Path.Combine(_directory, "jobs.json");
		Directory.CreateDirectory(_directory);
		Load();
	}

	public long Revision => System.Threading.Interlocked.Read(ref _revision);

	public JobSnapshot Snapshot()
	{
		lock (_gate)
		{
			return new JobSnapshot(SchemaVersion, DateTimeOffset.UtcNow, _revision, _jobs.Select(j => j.Clone()).ToList());
		}
	}

	public JobRecord? Get(string? id)
	{
		if (string.IsNullOrWhiteSpace(id)) return null;
		lock (_gate)
		{
			return _jobs.FirstOrDefault(j => string.Equals(j.Id, id, StringComparison.Ordinal))?.Clone();
		}
	}

	/// <summary>登记一个新任务（初始 queued，progress=null 而非假 0）。</summary>
	public JobRecord Create(string type, string subjectId, string subjectName, string? logsRef = null, bool cancellable = true, bool pausable = false)
	{
		if (!JobTypes.IsKnown(type)) throw new ArgumentException("未知任务类型：" + type, nameof(type));
		DateTimeOffset now = DateTimeOffset.UtcNow;
		var job = new JobRecord
		{
			Id = "job-" + Guid.NewGuid().ToString("N"),
			Type = type,
			SubjectId = subjectId ?? string.Empty,
			SubjectName = subjectName ?? string.Empty,
			Phase = JobPhase.Queued,
			Progress = null,
			Cancellable = cancellable,
			Pausable = pausable,
			Paused = false,
			CancelRequested = false,
			LogsRef = string.IsNullOrWhiteSpace(logsRef) ? null : logsRef,
			CreatedAt = now,
			UpdatedAt = now
		};
		lock (_gate)
		{
			_jobs.Insert(0, job);
			TrimLocked();
			BumpLocked();
			PersistLocked();
			return job.Clone();
		}
	}

	public JobRecord? MarkRunning(string id)
	{
		return Mutate(id, job =>
		{
			if (job.IsTerminal) return;
			job.Phase = JobPhase.Running;
			job.StartedAt ??= DateTimeOffset.UtcNow;
			job.Paused = false;
		});
	}

	/// <summary>上报真实进度。progress 取 0..1（超出夹取）；仅运行/暂停中可更新。</summary>
	public JobRecord? ReportProgress(string id, double? progress = null, long? bytes = null, long? totalBytes = null, long? speed = null, double? eta = null, string? message = null)
	{
		return Mutate(id, job =>
		{
			if (job.IsTerminal) return;
			if (progress.HasValue) job.Progress = Math.Clamp(progress.Value, 0.0, 1.0);
			if (bytes.HasValue) job.Bytes = Math.Max(0, bytes.Value);
			if (totalBytes.HasValue) job.TotalBytes = Math.Max(0, totalBytes.Value);
			if (speed.HasValue) job.Speed = Math.Max(0, speed.Value);
			if (eta.HasValue) job.Eta = eta.Value < 0 ? null : eta.Value;
			if (message != null) job.Message = message;
		});
	}

	public JobRecord? Complete(string id)
	{
		return Mutate(id, job =>
		{
			if (job.IsTerminal) return;
			job.Phase = JobPhase.Succeeded;
			job.Progress = 1.0;
			job.Paused = false;
			job.ErrorCode = null;
			job.FinishedAt = DateTimeOffset.UtcNow;
			job.Cancellable = false;
		});
	}

	public JobRecord? Fail(string id, string errorCode)
	{
		if (string.IsNullOrWhiteSpace(errorCode)) throw new ArgumentException("失败必须给出 errorCode", nameof(errorCode));
		return Mutate(id, job =>
		{
			if (job.IsTerminal) return;
			job.Phase = JobPhase.Failed;
			job.ErrorCode = errorCode.Trim();
			job.Paused = false;
			job.FinishedAt = DateTimeOffset.UtcNow;
			job.Cancellable = false;
		});
	}

	/// <summary>任务执行者在安全点确认已取消（不可取消的任务不会被置为 Cancelled）。</summary>
	public JobRecord? MarkCancelled(string id)
	{
		return Mutate(id, job =>
		{
			if (job.IsTerminal) return;
			job.Phase = JobPhase.Cancelled;
			job.Paused = false;
			job.CancelRequested = false;
			job.FinishedAt = DateTimeOffset.UtcNow;
			job.Cancellable = false;
		});
	}

	/// <summary>协作式请求取消：排队中的非取消任务可直接取消；运行/暂停中只置 cancelRequested。</summary>
	public bool RequestCancel(string? id, out JobRecord? job, out string? errorCode)
	{
		job = null;
		errorCode = null;
		if (string.IsNullOrWhiteSpace(id)) { errorCode = ErrorNotFound; return false; }
		lock (_gate)
		{
			JobRecord? found = _jobs.FirstOrDefault(j => string.Equals(j.Id, id, StringComparison.Ordinal));
			if (found == null) { errorCode = ErrorNotFound; return false; }
			if (found.IsTerminal || !found.Cancellable)
			{
				job = found.Clone();
				errorCode = found.IsTerminal ? "JOB-ALREADY-FINISHED" : ErrorNotCancellable;
				return false;
			}
			if (found.Phase == JobPhase.Queued)
			{
				found.Phase = JobPhase.Cancelled;
				found.Paused = false;
				found.FinishedAt = DateTimeOffset.UtcNow;
				found.Cancellable = false;
			}
			else
			{
				found.CancelRequested = true;
			}
			found.UpdatedAt = DateTimeOffset.UtcNow;
			BumpLocked();
			PersistLocked();
			job = found.Clone();
			return true;
		}
	}

	/// <summary>暂停/继续：仅 Pausable 的运行/暂停任务可切换；其它返回 JOB-NOT-PAUSABLE。</summary>
	public bool SetPaused(string? id, bool paused, out JobRecord? job, out string? errorCode)
	{
		job = null;
		errorCode = null;
		if (string.IsNullOrWhiteSpace(id)) { errorCode = ErrorNotFound; return false; }
		lock (_gate)
		{
			JobRecord? found = _jobs.FirstOrDefault(j => string.Equals(j.Id, id, StringComparison.Ordinal));
			if (found == null) { errorCode = ErrorNotFound; return false; }
			job = found.Clone();
			if (found.IsTerminal || !found.Pausable || (!paused && found.Phase != JobPhase.Paused) || (paused && found.Phase != JobPhase.Running && found.Phase != JobPhase.Paused))
			{
				errorCode = ErrorNotPausable;
				return false;
			}
			found.Paused = paused;
			if (paused) found.Phase = JobPhase.Paused;
			else if (found.Phase == JobPhase.Paused) found.Phase = JobPhase.Running;
			found.UpdatedAt = DateTimeOffset.UtcNow;
			BumpLocked();
			PersistLocked();
			job = found.Clone();
			return true;
		}
	}

	/// <summary>
	/// 第三阶段：把旧内存任务的只读投影镜像进持久列表（可见性历史，不赋予控制权）。
	/// 新 id 直接收录；已有同 id 仅在其为非终态时按「阶段变化 / 进度≥1% / 距上次镜像≥1s」节流更新，避免每次快照都写盘。
	/// 重启后这些镜像记录按统一规则转为 interrupted + JOB-INTERRUPTED（不会假装旧任务还在跑）。
	/// </summary>
	public void MirrorLegacy(IReadOnlyList<JobRecord>? legacy)
	{
		if (legacy == null || legacy.Count == 0) return;
		lock (_gate)
		{
			bool changed = false;
			foreach (JobRecord source in legacy)
			{
				if (source == null || string.IsNullOrWhiteSpace(source.Id)) continue;
				JobRecord? current = _jobs.FirstOrDefault(j => string.Equals(j.Id, source.Id, StringComparison.Ordinal));
				if (current == null)
				{
					JobRecord copy = source.Clone();
					copy.Cancellable = false;
					copy.Pausable = false;
					_jobs.Insert(0, copy);
					changed = true;
					continue;
				}
				if (current.IsTerminal) continue;
				bool phaseChanged = current.Phase != source.Phase;
				bool progressMoved = source.Progress.HasValue && (!current.Progress.HasValue || Math.Abs(source.Progress.Value - current.Progress.Value) >= 0.01);
				bool timeDue = (source.UpdatedAt - current.UpdatedAt).TotalMilliseconds >= 1000;
				if (!phaseChanged && !progressMoved && !timeDue) continue;
				current.Phase = source.Phase;
				current.Progress = source.Progress;
				current.Bytes = source.Bytes;
				current.TotalBytes = source.TotalBytes;
				current.Speed = source.Speed;
				current.Eta = source.Eta;
				current.Message = source.Message;
				current.ErrorCode = source.ErrorCode;
				current.FinishedAt = source.FinishedAt;
				current.UpdatedAt = source.UpdatedAt;
				current.Paused = source.Paused;
				current.Cancellable = false;
				current.Pausable = false;
				current.CancelRequested = false;
				changed = true;
			}
			if (changed) { TrimLocked(); BumpLocked(); PersistLocked(); }
		}
	}

	private JobRecord? Mutate(string? id, Action<JobRecord> change)
	{
		if (string.IsNullOrWhiteSpace(id)) return null;
		lock (_gate)
		{
			JobRecord? found = _jobs.FirstOrDefault(j => string.Equals(j.Id, id, StringComparison.Ordinal));
			if (found == null) return null;
			int before = Fingerprint(found);
			change(found);
			if (Fingerprint(found) == before) return found.Clone();
			found.UpdatedAt = DateTimeOffset.UtcNow;
			BumpLocked();
			PersistLocked();
			return found.Clone();
		}
	}

	private static int Fingerprint(JobRecord j)
	{
		var hash = new HashCode();
		hash.Add(j.Phase);
		hash.Add(j.Progress);
		hash.Add(j.Bytes);
		hash.Add(j.TotalBytes);
		hash.Add(j.Speed);
		hash.Add(j.Eta);
		hash.Add(j.Paused);
		hash.Add(j.CancelRequested);
		hash.Add(j.ErrorCode);
		hash.Add(j.Message);
		return hash.ToHashCode();
	}

	private void BumpLocked() => System.Threading.Interlocked.Increment(ref _revision);

	private void TrimLocked()
	{
		if (_jobs.Count <= MaxRetainedJobs) return;
		// 优先保留活动任务与最近终态任务；同优先级时按原顺序（新任务在前）。
		List<JobRecord> active = _jobs.Where(j => !j.IsTerminal).Take(MaxRetainedJobs).ToList();
		List<JobRecord> terminal = _jobs.Where(j => j.IsTerminal).Take(Math.Max(0, MaxRetainedJobs - active.Count)).ToList();
		_jobs.Clear();
		_jobs.AddRange(active);
		_jobs.AddRange(terminal);
	}

	private void PersistLocked()
	{
		try
		{
			Directory.CreateDirectory(_directory);
			string tmp = _filePath + ".tmp";
			File.WriteAllText(tmp, JsonSerializer.Serialize(new JobFile { SchemaVersion = SchemaVersion, Jobs = _jobs }, JsonOpts), new UTF8Encoding(false));
			File.Move(tmp, _filePath, overwrite: true);
			LastPersistenceError = null;
		}
		catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
		{
			// 持久化失败不能吞掉内存中的真实状态；记录错误供快照/排障读取，不伪装写盘成功。
			LastPersistenceError = ex.Message;
		}
	}

	private void Load()
	{
		if (!File.Exists(_filePath)) return;
		try
		{
			string json = File.ReadAllText(_filePath, Encoding.UTF8);
			JobFile? parsed = JsonSerializer.Deserialize<JobFile>(json, JsonOpts);
			if (parsed == null) throw new JsonException("jobs.json 为空或无法解析");
			if (parsed.SchemaVersion != SchemaVersion)
			{
				RecoveryNote = $"jobs.json schemaVersion={parsed.SchemaVersion} 与当前 {SchemaVersion} 不兼容，未加载旧任务";
				return;
			}
			DateTimeOffset now = DateTimeOffset.UtcNow;
			bool changed = false;
			foreach (JobRecord job in parsed.Jobs ?? new List<JobRecord>())
			{
				if (string.IsNullOrWhiteSpace(job.Id) || string.IsNullOrWhiteSpace(job.Type)) continue;
				if (!job.IsTerminal)
				{
					job.Phase = JobPhase.Interrupted;
					job.ErrorCode = ErrorInterrupted;
					job.Paused = false;
					job.CancelRequested = false;
					job.Cancellable = false;
					job.FinishedAt = now;
					job.UpdatedAt = now;
					job.Message = "上次会话中断：任务未完成，需重新发起。";
					RecoveredInterrupted++;
					changed = true;
				}
				_jobs.Add(job);
			}
			TrimLocked();
			_revision = 1;
			if (changed) PersistLocked();
		}
		catch (JsonException ex)
		{
			string corrupt = _filePath + ".corrupt-" + DateTimeOffset.UtcNow.ToString("yyyyMMdd-HHmmss");
			try { File.Move(_filePath, corrupt, overwrite: false); RecoveryNote = "jobs.json 损坏，已另存为 " + Path.GetFileName(corrupt) + "：" + ex.Message; }
			catch (IOException) { RecoveryNote = "jobs.json 损坏且另存失败：" + ex.Message; }
			_jobs.Clear();
		}
		catch (IOException ex)
		{
			RecoveryNote = "读取 jobs.json 失败：" + ex.Message;
		}
	}
}
