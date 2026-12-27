using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;

namespace Pineglow.Launcher.Services;

/// <summary>单次下载来源事件（成功或最终失败），用于诊断历史。</summary>
public sealed record DownloadSourceEvent(
	DateTimeOffset At,
	bool Succeeded,
	string? HitHost,
	bool UsedFallback,
	int? Attempts,
	string? Error);

/// <summary>
/// W3-1 R8 第二阶段（补口）：每个资源类保留**最近 N 条**事件，而不是只留最后一条。
/// 真机诊断的痛点是「只看到最后一次结果」——失败两次后成功，历史里完全看不出曾经连续失败过。
/// 仍然只记录真实发生的下载结果，不主动探测（与阶段一的立场一致）。
/// </summary>
public static partial class DownloadSourceDiagnostics
{
	internal const int HistoryLimit = 20;

	private static readonly ConcurrentDictionary<string, ConcurrentQueue<DownloadSourceEvent>> Events = new(StringComparer.Ordinal);

	internal static void AppendEvent(string resourceClass, DownloadSourceEvent evt)
	{
		if (string.IsNullOrWhiteSpace(resourceClass)) return;
		// 2026-12-27：先回填磁盘历史，再追加；追加后落盘（节流），重启不再清零。
		EnsureLoaded();
		ConcurrentQueue<DownloadSourceEvent> queue = Events.GetOrAdd(resourceClass, _ => new ConcurrentQueue<DownloadSourceEvent>());
		queue.Enqueue(evt);
		while (queue.Count > HistoryLimit)
		{
			queue.TryDequeue(out _);
		}
		Persist();
	}

	/// <summary>某资源类的最近事件（新的在后）。</summary>
	public static IReadOnlyList<DownloadSourceEvent> History(string resourceClass)
	{
		EnsureLoaded();
		return string.IsNullOrWhiteSpace(resourceClass) || !Events.TryGetValue(resourceClass, out ConcurrentQueue<DownloadSourceEvent>? q)
			? Array.Empty<DownloadSourceEvent>()
			: q.ToArray();
	}

	/// <summary>所有资源类的历史（按资源类名排序）。</summary>
	public static IReadOnlyDictionary<string, IReadOnlyList<DownloadSourceEvent>> HistoryAll()
	{
		EnsureLoaded();
		return Events.OrderBy(kv => kv.Key, StringComparer.Ordinal)
			.ToDictionary(kv => kv.Key, kv => (IReadOnlyList<DownloadSourceEvent>)kv.Value.ToArray(), StringComparer.Ordinal);
	}

	internal static void ResetHistoryForTest()
	{
		Events.Clear();
		ResetPersistenceForTest();
	}
}
