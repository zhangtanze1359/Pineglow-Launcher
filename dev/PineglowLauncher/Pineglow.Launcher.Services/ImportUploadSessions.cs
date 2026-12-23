using System;
using System.Collections.Generic;
using System.Linq;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 一个进行中的分块上传会话（v1.6.5）。**只在上传阶段使用**；finish 之后会话即被移除，
/// 临时 zip 交给后台导入任务，由它在结束时删除。
/// </summary>
public sealed record ImportUploadSession(
	string UploadId,
	string OperationId,
	string TempDir,
	string ZipPath,
	string FileName,
	long DeclaredBytes,
	long ReceivedBytes,
	DateTimeOffset LastActivityUtc);

/// <summary>
/// 分块上传会话表（按 host 一份，放在 <see cref="LocalApiDomains"/> 里）。
///
/// <para>
/// 改造前它是一份进程级静态字典：两个 host（生产只有一个，但测试常同时开两个）
/// 用同一个 uploadId 会互相踩。现在跟随 host，容量与 TTL 语义保持不变：
/// 满员先清过期会话；仍满则拒绝新会话；绝不无界增长。
/// </para>
/// <para>
/// 复合操作（查会话 → 校验 offset → 预留字节数）由调用方持有 <see cref="Gate"/>；
/// 落盘 IO 在锁外进行，避免一次 2 MiB 写阻塞其它上传。
/// </para>
/// </summary>
public sealed class ImportUploadSessionStore
{
	public const int DefaultCapacity = 8;
	public static readonly TimeSpan DefaultTtl = TimeSpan.FromMinutes(30);

	private readonly Dictionary<string, ImportUploadSession> _sessions = new Dictionary<string, ImportUploadSession>(StringComparer.Ordinal);
	private readonly int _capacity;
	private readonly TimeSpan _ttl;

	public ImportUploadSessionStore(int capacity = DefaultCapacity, TimeSpan? ttl = null)
	{
		_capacity = Math.Max(1, capacity);
		_ttl = ttl ?? DefaultTtl;
	}

	public object Gate { get; } = new object();

	public int Capacity => _capacity;

	public TimeSpan Ttl => _ttl;

	/// <summary>当前会话数（触发一次过期清理）。</summary>
	public int Count
	{
		get
		{
			lock (Gate)
			{
				SweepExpiredLocked(DateTimeOffset.UtcNow);
				return _sessions.Count;
			}
		}
	}

	public bool TryGet(string uploadId, out ImportUploadSession? session)
	{
		lock (Gate)
		{
			SweepExpiredLocked(DateTimeOffset.UtcNow);
			return _sessions.TryGetValue(uploadId, out session);
		}
	}

	/// <summary>登记新会话；满员时返回 false（过期会话已先清理）。</summary>
	public bool TryAdd(ImportUploadSession session, out string? error)
	{
		lock (Gate)
		{
			SweepExpiredLocked(DateTimeOffset.UtcNow);
			if (_sessions.ContainsKey(session.UploadId))
			{
				error = "uploadId 已存在";
				return false;
			}

			if (_sessions.Count >= _capacity)
			{
				error = "已有太多导入在上传中，请稍后再试";
				return false;
			}

			_sessions[session.UploadId] = session;
			error = null;
			return true;
		}
	}

	public void Put(ImportUploadSession session)
	{
		lock (Gate)
		{
			_sessions[session.UploadId] = session;
		}
	}

	/// <summary>摘除并返回会话（finish 用：同一 uploadId 不能 finish 两次）。</summary>
	public ImportUploadSession? Take(string uploadId)
	{
		lock (Gate)
		{
			if (_sessions.TryGetValue(uploadId, out ImportUploadSession? session))
			{
				_sessions.Remove(uploadId);
				return session;
			}

			return null;
		}
	}

	/// <summary>按 operationId 摘除所有会话（取消用：上传阶段点取消要清临时文件）。</summary>
	public List<ImportUploadSession> TakeByOperationId(string operationId)
	{
		if (string.IsNullOrWhiteSpace(operationId)) return new List<ImportUploadSession>();
		lock (Gate)
		{
			List<ImportUploadSession> matched = _sessions.Values
				.Where(s => string.Equals(s.OperationId, operationId, StringComparison.Ordinal))
				.ToList();
			foreach (ImportUploadSession session in matched)
			{
				_sessions.Remove(session.UploadId);
			}

			return matched;
		}
	}

	/// <summary>清理过期会话并返回它们的临时目录（调用方负责删除文件）。</summary>
	public List<string> SweepExpiredTempDirs()
	{
		lock (Gate)
		{
			DateTimeOffset now = DateTimeOffset.UtcNow;
			return SweepExpiredLocked(now);
		}
	}

	private List<string> SweepExpiredLocked(DateTimeOffset now)
	{
		List<ImportUploadSession> expired = _sessions.Values
			.Where(s => now - s.LastActivityUtc > _ttl)
			.ToList();
		foreach (ImportUploadSession session in expired)
		{
			_sessions.Remove(session.UploadId);
		}

		return expired.Select(s => s.TempDir).ToList();
	}
}
