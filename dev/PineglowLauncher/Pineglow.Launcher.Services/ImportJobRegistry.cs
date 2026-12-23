using System;
using System.Collections.Generic;
using System.Linq;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 一次整合包导入后台任务的**不可变状态快照**（v1.6.5）。
///
/// <para>
/// <c>upload-finish</c> 只做落盘与完整性校验，然后在 5 秒内返回；解析元数据与建实例
/// 交给后台任务。状态必须能被只读端点查询，所以这里用不可变快照 + 整条替换，
/// 读侧永远看不到"改到一半"的记录（与 <see cref="AiOperationRegistry"/> 的 TTL/容量语义一致）。
/// </para>
/// </summary>
public sealed record ImportJobSnapshot(
	string OperationId,
	string UploadId,
	string Status,
	string Code,
	string Message,
	string Progress,
	string InstanceId,
	string InstanceName,
	DateTimeOffset UpdatedAtUtc);

/// <summary>后台导入任务收到的输入（一次性，不持有请求对象）。</summary>
public sealed record ImportJobRequest(
	string OperationId,
	string UploadId,
	string FileName,
	string ZipPath,
	string TempDir);

/// <summary>
/// 后台导入任务的结果。正常路径由真实导入产生；测试缝可以返回构造好的结果，
/// 以便在不触网的前提下验证「快速返回 + 状态轮询」的契约。
/// </summary>
public sealed record ImportJobOutcome(bool Ok, GameInstance? Instance, string Code, string Message);

/// <summary>
/// 整合包导入后台任务的状态注册表（v1.6.5）。
///
/// <para>
/// 只负责"状态"：任务本身由 <c>LocalApiService</c> 派生的后台 worker 执行，
/// 取消复用 <see cref="AiOperationRegistry"/>（<c>PackOps</c>）的 tombstone 语义。
/// 有界（默认 64 条）+ TTL（默认 30 分钟），满员时先清过期项，再淘汰最旧的终态项；
/// 全部都是活动任务时拒绝新建，绝不无界增长。
/// </para>
/// </summary>
public sealed class ImportJobRegistry
{
	public const string StatusQueued = "queued";
	public const string StatusRunning = "running";
	public const string StatusSucceeded = "succeeded";
	public const string StatusFailed = "failed";
	public const string StatusCancelled = "cancelled";

	/// <summary>错误码：上游元数据请求超时（不是导入逻辑失败）。</summary>
	public const string CodeUpstreamTimeout = "upstream_timeout";

	/// <summary>错误码：导入失败（格式/内容/本地 IO 等）。</summary>
	public const string CodeImportFailed = "import_failed";

	/// <summary>错误码：用户取消。</summary>
	public const string CodeCancelled = "cancelled";

	public const int DefaultCapacity = 64;
	public static readonly TimeSpan DefaultTtl = TimeSpan.FromMinutes(30);

	private readonly object _gate = new object();
	private readonly Dictionary<string, ImportJobSnapshot> _jobs = new Dictionary<string, ImportJobSnapshot>(StringComparer.Ordinal);
	private readonly int _capacity;
	private readonly TimeSpan _ttl;

	public ImportJobRegistry(int capacity = DefaultCapacity, TimeSpan? ttl = null)
	{
		_capacity = Math.Max(1, capacity);
		_ttl = ttl ?? DefaultTtl;
	}

	/// <summary>登记一条 queued 记录。operationId 已存在或满员（且无可淘汰的终态记录）时返回 false。</summary>
	public bool Start(string operationId, string uploadId)
	{
		if (string.IsNullOrWhiteSpace(operationId)) throw new ArgumentException("operationId required", nameof(operationId));
		lock (_gate)
		{
			SweepExpired();
			if (_jobs.ContainsKey(operationId))
			{
				return false;
			}

			if (_jobs.Count >= _capacity)
			{
				ImportJobSnapshot? oldestTerminal = _jobs.Values
					.Where(j => IsTerminal(j.Status))
					.OrderBy(j => j.UpdatedAtUtc)
					.FirstOrDefault();
				if (oldestTerminal == null)
				{
					return false;
				}

				_jobs.Remove(oldestTerminal.OperationId);
			}

			_jobs[operationId] = new ImportJobSnapshot(
				operationId,
				uploadId ?? string.Empty,
				StatusQueued,
				string.Empty,
				"已接收上传，等待解析",
				string.Empty,
				string.Empty,
				string.Empty,
				DateTimeOffset.UtcNow);
			return true;
		}
	}

	/// <summary>queued → running。</summary>
	public bool SetRunning(string operationId, string message)
		=> Mutate(operationId, j => j with
		{
			Status = StatusRunning,
			Message = message ?? string.Empty,
			UpdatedAtUtc = DateTimeOffset.UtcNow
		});

	/// <summary>只更新进度文案；已终态的记录不再改动（迟到回调不得覆盖结果）。</summary>
	public bool SetProgress(string operationId, string progress)
	{
		lock (_gate)
		{
			if (!_jobs.TryGetValue(operationId, out ImportJobSnapshot? current) || IsTerminal(current.Status))
			{
				return false;
			}

			_jobs[operationId] = current with
			{
				Status = StatusRunning,
				Progress = progress ?? string.Empty,
				UpdatedAtUtc = DateTimeOffset.UtcNow
			};
			return true;
		}
	}

	public bool Succeed(string operationId, GameInstance instance)
	{
		if (instance == null) throw new ArgumentNullException(nameof(instance));
		return Mutate(operationId, j => j with
		{
			Status = StatusSucceeded,
			Code = string.Empty,
			Message = "导入完成",
			Progress = "导入完成",
			InstanceId = instance.Id ?? string.Empty,
			InstanceName = instance.Name ?? string.Empty,
			UpdatedAtUtc = DateTimeOffset.UtcNow
		});
	}

	/// <summary>失败：code 必须是 <see cref="CodeUpstreamTimeout"/> 或 <see cref="CodeImportFailed"/> 之一。</summary>
	public bool Fail(string operationId, string code, string message)
		=> Mutate(operationId, j => j with
		{
			Status = StatusFailed,
			Code = code ?? CodeImportFailed,
			Message = message ?? string.Empty,
			UpdatedAtUtc = DateTimeOffset.UtcNow
		});

	public bool Cancel(string operationId, string message)
		=> Mutate(operationId, j => j with
		{
			Status = StatusCancelled,
			Code = CodeCancelled,
			Message = message ?? "导入已取消，未生成实例。",
			UpdatedAtUtc = DateTimeOffset.UtcNow
		});

	public ImportJobSnapshot? Get(string operationId)
	{
		if (string.IsNullOrWhiteSpace(operationId)) return null;
		lock (_gate)
		{
			SweepExpired();
			return _jobs.TryGetValue(operationId, out ImportJobSnapshot? job) ? job : null;
		}
	}

	public ImportJobSnapshot? GetByUploadId(string uploadId)
	{
		if (string.IsNullOrWhiteSpace(uploadId)) return null;
		lock (_gate)
		{
			SweepExpired();
			return _jobs.Values
				.Where(j => string.Equals(j.UploadId, uploadId, StringComparison.Ordinal))
				.OrderByDescending(j => j.UpdatedAtUtc)
				.FirstOrDefault();
		}
	}

	public int Count
	{
		get
		{
			lock (_gate)
			{
				SweepExpired();
				return _jobs.Count;
			}
		}
	}

	public static bool IsTerminal(string status) =>
		status is StatusSucceeded or StatusFailed or StatusCancelled;

	private bool Mutate(string operationId, Func<ImportJobSnapshot, ImportJobSnapshot> mutate)
	{
		lock (_gate)
		{
			if (!_jobs.TryGetValue(operationId, out ImportJobSnapshot? current) || IsTerminal(current.Status))
			{
				return false;
			}

			_jobs[operationId] = mutate(current);
			return true;
		}
	}

	/// <summary>清过期项（按最后更新时间 + TTL）。</summary>
	private void SweepExpired()
	{
		DateTimeOffset threshold = DateTimeOffset.UtcNow - _ttl;
		List<string> expired = _jobs
			.Where(kv => kv.Value.UpdatedAtUtc <= threshold)
			.Select(kv => kv.Key)
			.ToList();
		foreach (string key in expired)
		{
			_jobs.Remove(key);
		}
	}
}
