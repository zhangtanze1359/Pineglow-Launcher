using System;
using System.Globalization;

namespace Pineglow.Launcher.Services;

public enum RangeDecision
{
	FullDownload,
	AppendPartial,
	RestartFromZero,
	AlreadyComplete
}

public sealed record RangeEvaluation(RangeDecision Decision, long Offset, bool Truncate, string? Reason);

/// <summary>
/// R3/A3/A4 · W2-2 第一阶段（纯策略，不触网）：下载候选链、Range/If-Range 续传判定、429 Retry-After 与退避。
/// 这里只给出可判定的规则；真正接到 DownloadClient/更新下载器见后续阶段。
/// </summary>
public static class DownloadTransferPolicy
{
	public const int MaxRetryAfterSeconds = 300;
	public const int DefaultMaxFailuresPerCandidate = 2;

	/// <summary>本地已有部分时生成 <c>Range: bytes=N-</c>；只有强校验器（非弱 ETag）才同时作为 If-Range。</summary>
	public static string? BuildRangeHeader(long existingBytes, string? validator, out string? ifRange)
	{
		ifRange = null;
		if (existingBytes <= 0) return null;
		if (!string.IsNullOrWhiteSpace(validator) && IsStrongValidator(validator)) ifRange = validator!.Trim();
		return "bytes=" + existingBytes.ToString(CultureInfo.InvariantCulture) + "-";
	}

	public static bool IsStrongValidator(string? validator)
		=> !string.IsNullOrWhiteSpace(validator) && !validator!.TrimStart().StartsWith("W/", StringComparison.OrdinalIgnoreCase);

	/// <summary>
	/// 依据本地已有字节数与响应状态/Content-Range 判定下一步：
	/// 200 忽略 Range 或校验器变化 → 从头（截断）；206 起点不等于本地已有或校验器不一致 → 从头；416 且总量==本地 → 已完成，否则从头；其余 → 从头。
	/// </summary>
	public static RangeEvaluation Evaluate(
		long existingBytes,
		int statusCode,
		long? contentLength,
		long? contentRangeStart,
		long? contentRangeTotal,
		string? responseValidator,
		string? requestValidator)
	{
		if (existingBytes <= 0)
		{
			if (statusCode == 200 || statusCode == 206) return new RangeEvaluation(RangeDecision.FullDownload, 0, Truncate: true, null);
			return new RangeEvaluation(RangeDecision.RestartFromZero, 0, true, "HTTP " + statusCode + " 不能用于下载");
		}
		if (statusCode == 416)
		{
			if (contentRangeTotal.HasValue && contentRangeTotal.Value == existingBytes)
				return new RangeEvaluation(RangeDecision.AlreadyComplete, existingBytes, Truncate: false, "范围已满足：本地大小等于远端总量");
			return new RangeEvaluation(RangeDecision.RestartFromZero, 0, true, "416 范围不可满足，需从头下载");
		}
		if (statusCode == 200)
			return new RangeEvaluation(RangeDecision.RestartFromZero, 0, true, "服务器忽略 Range 或校验器变化，需从头下载");
		if (statusCode == 206)
		{
			if (!contentRangeStart.HasValue || contentRangeStart.Value != existingBytes)
				return new RangeEvaluation(RangeDecision.RestartFromZero, 0, true, "206 Content-Range 起点与本地已有字节不一致");
			if (!string.IsNullOrWhiteSpace(requestValidator) && !string.IsNullOrWhiteSpace(responseValidator)
				&& !string.Equals(requestValidator.Trim(), responseValidator.Trim(), StringComparison.Ordinal))
				return new RangeEvaluation(RangeDecision.RestartFromZero, 0, true, "206 响应的校验器与 If-Range 请求不一致");
			return new RangeEvaluation(RangeDecision.AppendPartial, existingBytes, Truncate: false, null);
		}
		return new RangeEvaluation(RangeDecision.RestartFromZero, 0, true, "HTTP " + statusCode + " 不能续传");
	}

	/// <summary>
	/// 解析 429 的 Retry-After：非负整数秒或 HTTP-date；结果夹取到 [0, MaxRetryAfterSeconds]。
	/// 缺失/非法/已过期（日期在过去）返回 null（由调用方走普通退避，不伪造等待时间）。
	/// </summary>
	public static TimeSpan? ParseRetryAfter(string? header, DateTimeOffset now)
	{
		if (string.IsNullOrWhiteSpace(header)) return null;
		string text = header!.Trim();
		if (int.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out int seconds))
		{
			if (seconds < 0) return null;
			return TimeSpan.FromSeconds(Math.Min(seconds, MaxRetryAfterSeconds));
		}
		if (DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out DateTimeOffset when))
		{
			TimeSpan delay = when - now;
			if (delay <= TimeSpan.Zero) return null;
			return delay.TotalSeconds > MaxRetryAfterSeconds ? TimeSpan.FromSeconds(MaxRetryAfterSeconds) : delay;
		}
		return null;
	}

	/// <summary>指数退避：attempt=0 → base，之后 ×2，封顶 cap；负输入按 0 处理，溢出安全。</summary>
	public static TimeSpan BackoffDelay(int attempt, TimeSpan baseDelay, TimeSpan cap)
	{
		if (baseDelay < TimeSpan.Zero) baseDelay = TimeSpan.Zero;
		if (cap < TimeSpan.Zero) cap = TimeSpan.Zero;
		if (baseDelay >= cap) return cap;
		int n = Math.Max(0, attempt);
		double ticks = baseDelay.Ticks * Math.Pow(2, Math.Min(n, 30));
		if (double.IsInfinity(ticks) || ticks >= cap.Ticks) return cap;
		return TimeSpan.FromTicks((long)ticks);
	}

	/// <summary>
	/// 候选链选择：当前候选失败次数未到上限 → 仍用它（独立重试）；到达上限 → 下一个候选；全部用尽 → -1。每条候选有自己独立的失败预算，互不消耗。
	/// </summary>
	public static int NextCandidateIndex(int currentIndex, int candidateCount, int failuresOnCurrent, int maxFailuresPerCandidate = DefaultMaxFailuresPerCandidate)
	{
		if (candidateCount <= 0) return -1;
		int limit = Math.Max(1, maxFailuresPerCandidate);
		if (currentIndex < 0) return 0;
		if (currentIndex >= candidateCount) return -1;
		if (failuresOnCurrent < limit) return currentIndex;
		int next = currentIndex + 1;
		return next < candidateCount ? next : -1;
	}
}
