using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;

namespace Pineglow.Launcher.Services;

public sealed record DownloadSourceRecord(
	string ResourceClass,
	IReadOnlyList<string> CandidateUrls,
	string? HitSourceUrl,
	string? HitHost,
	bool UsedFallback,
	int? Attempts,
	string? LastError,
	bool Succeeded,
	DateTimeOffset UpdatedAt,
	DateTimeOffset? LastSuccessAt,
	DateTimeOffset? LastFailureAt,
	int ConsecutiveFailures);

/// <summary>
/// W3-1 R8 第一阶段：被动记录真实下载各资源类命中的来源、是否回退、尝试次数、上次失败与时间。
/// 只记录实际发生的下载结果（由 UpdateService 等生产调用方上报），不主动发探测请求，避免探测流量与限流风险。
/// </summary>
public static partial class DownloadSourceDiagnostics
{
	private static readonly ConcurrentDictionary<string, DownloadSourceRecord> Records = new(StringComparer.Ordinal);

	public static void RecordSuccess(string resourceClass, IEnumerable<string> candidateUrls, string hitSourceUrl, int attempts, string? lastError, DateTimeOffset at)
	{
		if (string.IsNullOrWhiteSpace(resourceClass) || string.IsNullOrWhiteSpace(hitSourceUrl)) return;
		List<string> candidates = (candidateUrls ?? Array.Empty<string>()).Where(u => !string.IsNullOrWhiteSpace(u)).ToList();
		string? preferred = candidates.FirstOrDefault();
		bool usedFallback = preferred != null && !string.Equals(preferred, hitSourceUrl, StringComparison.OrdinalIgnoreCase);
		Records.TryGetValue(resourceClass, out DownloadSourceRecord? prev);
		Records[resourceClass] = new DownloadSourceRecord(
			resourceClass, candidates, hitSourceUrl, HostOf(hitSourceUrl), usedFallback, attempts, lastError, true, at.ToUniversalTime(),
			at.ToUniversalTime(), prev?.LastFailureAt, 0);
		AppendEvent(resourceClass, new DownloadSourceEvent(at.ToUniversalTime(), true, HostOf(hitSourceUrl), usedFallback, attempts, lastError));
	}

	public static void RecordFailure(string resourceClass, IEnumerable<string> candidateUrls, string? error, DateTimeOffset at)
	{
		if (string.IsNullOrWhiteSpace(resourceClass)) return;
		List<string> candidates = (candidateUrls ?? Array.Empty<string>()).Where(u => !string.IsNullOrWhiteSpace(u)).ToList();
		Records.TryGetValue(resourceClass, out DownloadSourceRecord? prev);
		int? attempts = prev != null && prev.Attempts.HasValue ? prev.Attempts + 1 : null;
		DateTimeOffset utc = at.ToUniversalTime();
		Records[resourceClass] = new DownloadSourceRecord(
			resourceClass, candidates, null, null, false, attempts, string.IsNullOrWhiteSpace(error) ? "unknown" : error,
			false, utc, prev?.LastSuccessAt, utc, (prev?.ConsecutiveFailures ?? 0) + 1);
		AppendEvent(resourceClass, new DownloadSourceEvent(utc, false, null, false, attempts, string.IsNullOrWhiteSpace(error) ? "unknown" : error));
	}

	public static IReadOnlyList<DownloadSourceRecord> List()
		=> Records.Values.OrderBy(r => r.ResourceClass, StringComparer.Ordinal).ToList();

	public static DownloadSourceRecord? Get(string resourceClass)
		=> string.IsNullOrWhiteSpace(resourceClass) ? null : Records.TryGetValue(resourceClass, out DownloadSourceRecord? r) ? r : null;

	internal static void ResetForTest() => Records.Clear();

	private static string? HostOf(string url)
		=> Uri.TryCreate(url, UriKind.Absolute, out Uri? uri) ? uri.Host : null;
}
