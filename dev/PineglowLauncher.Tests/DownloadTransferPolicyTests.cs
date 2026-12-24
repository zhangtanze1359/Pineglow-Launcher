using System;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>W2-2 第一阶段：Range/If-Range 判定、429 Retry-After、候选链独立失败预算与退避的纯策略测试。</summary>
public class DownloadTransferPolicyTests
{
	[Fact]
	public void BuildRangeHeader_OnlyWhenPartial_AndOnlyStrongValidatorAsIfRange()
	{
		Assert.Null(DownloadTransferPolicy.BuildRangeHeader(0, "\"v1\"", out string? none));
		Assert.Null(none);
		Assert.Equal("bytes=100-", DownloadTransferPolicy.BuildRangeHeader(100, "\"v1\"", out string? strong));
		Assert.Equal("\"v1\"", strong);
		Assert.Equal("bytes=100-", DownloadTransferPolicy.BuildRangeHeader(100, "W/\"weak\"", out string? weak));
		Assert.Null(weak); // 弱 ETag 不能放 If-Range
		Assert.Equal("bytes=100-", DownloadTransferPolicy.BuildRangeHeader(100, null, out string? missing));
		Assert.Null(missing);
		Assert.False(DownloadTransferPolicy.IsStrongValidator("W/\"x\""));
		Assert.True(DownloadTransferPolicy.IsStrongValidator("\"x\""));
	}

	[Theory]
	[InlineData(0, 200, 0, null, RangeDecision.FullDownload, 0)]
	[InlineData(0, 206, 0, null, RangeDecision.FullDownload, 0)]
	[InlineData(100, 206, 100, 1000, RangeDecision.AppendPartial, 100)]
	[InlineData(100, 200, null, null, RangeDecision.RestartFromZero, 0)]
	[InlineData(100, 206, 99, 1000, RangeDecision.RestartFromZero, 0)]
	[InlineData(100, 206, null, 1000, RangeDecision.RestartFromZero, 0)]
	[InlineData(100, 416, null, 100, RangeDecision.AlreadyComplete, 100)]
	[InlineData(100, 416, null, 200, RangeDecision.RestartFromZero, 0)]
	[InlineData(100, 416, null, null, RangeDecision.RestartFromZero, 0)]
	[InlineData(100, 500, null, null, RangeDecision.RestartFromZero, 0)]
	public void Evaluate_Handles200_206_416_AndMismatches(long existing, int status, int? start, int? total, RangeDecision expected, long offset)
	{
		RangeEvaluation r = DownloadTransferPolicy.Evaluate(existing, status, contentLength: null, contentRangeStart: start, contentRangeTotal: total, responseValidator: null, requestValidator: null);
		Assert.Equal(expected, r.Decision);
		Assert.Equal(offset, r.Offset);
		Assert.Equal(expected != RangeDecision.AppendPartial && expected != RangeDecision.AlreadyComplete, r.Truncate);
	}

	[Fact]
	public void Evaluate_Rejects206WhenValidatorChangedEvenWithCorrectStart()
	{
		RangeEvaluation changed = DownloadTransferPolicy.Evaluate(100, 206, 900, 100, 1000, "\"v2\"", "\"v1\"");
		Assert.Equal(RangeDecision.RestartFromZero, changed.Decision);
		Assert.True(changed.Truncate);
		RangeEvaluation same = DownloadTransferPolicy.Evaluate(100, 206, 900, 100, 1000, "\"v1\"", "\"v1\"");
		Assert.Equal(RangeDecision.AppendPartial, same.Decision);
		Assert.False(same.Truncate);
		// 服务端返回 200 完整包时即便有校验器也必须从头覆盖，不能把完整包追加到半成品后面
		RangeEvaluation full = DownloadTransferPolicy.Evaluate(100, 200, 1000, null, 1000, "\"v1\"", "\"v1\"");
		Assert.Equal(RangeDecision.RestartFromZero, full.Decision);
		Assert.True(full.Truncate);
	}

	[Fact]
	public void ParseRetryAfter_SecondsAndHttpDate_ClampedAndRejectsInvalidOrPast()
	{
		DateTimeOffset now = new DateTimeOffset(2026, 12, 25, 4, 0, 0, TimeSpan.Zero);
		Assert.Equal(TimeSpan.FromSeconds(12), DownloadTransferPolicy.ParseRetryAfter("12", now));
		Assert.Equal(TimeSpan.FromSeconds(300), DownloadTransferPolicy.ParseRetryAfter("99999", now));
		Assert.Equal(TimeSpan.Zero, DownloadTransferPolicy.ParseRetryAfter("0", now));
		Assert.Null(DownloadTransferPolicy.ParseRetryAfter("-1", now));
		Assert.Null(DownloadTransferPolicy.ParseRetryAfter("soon", now));
		Assert.Null(DownloadTransferPolicy.ParseRetryAfter("", now));
		Assert.Null(DownloadTransferPolicy.ParseRetryAfter(null, now));
		Assert.Equal(TimeSpan.FromSeconds(45), DownloadTransferPolicy.ParseRetryAfter("Fri, 25 Dec 2026 04:00:45 GMT", now));
		Assert.Null(DownloadTransferPolicy.ParseRetryAfter("Fri, 25 Dec 2026 03:59:00 GMT", now));
		Assert.Equal(TimeSpan.FromSeconds(300), DownloadTransferPolicy.ParseRetryAfter("Fri, 25 Dec 2026 06:00:00 GMT", now));
	}

	[Fact]
	public void BackoffDelay_ExponentialWithCap()
	{
		TimeSpan baseDelay = TimeSpan.FromSeconds(2);
		TimeSpan cap = TimeSpan.FromSeconds(10);
		Assert.Equal(TimeSpan.FromSeconds(2), DownloadTransferPolicy.BackoffDelay(0, baseDelay, cap));
		Assert.Equal(TimeSpan.FromSeconds(4), DownloadTransferPolicy.BackoffDelay(1, baseDelay, cap));
		Assert.Equal(TimeSpan.FromSeconds(8), DownloadTransferPolicy.BackoffDelay(2, baseDelay, cap));
		Assert.Equal(TimeSpan.FromSeconds(10), DownloadTransferPolicy.BackoffDelay(3, baseDelay, cap));
		Assert.Equal(TimeSpan.FromSeconds(10), DownloadTransferPolicy.BackoffDelay(100, baseDelay, cap));
		Assert.Equal(TimeSpan.FromSeconds(2), DownloadTransferPolicy.BackoffDelay(-5, baseDelay, cap));
		Assert.Equal(TimeSpan.Zero, DownloadTransferPolicy.BackoffDelay(3, baseDelay, TimeSpan.Zero));
	}

	[Fact]
	public void CandidateChain_RetriesCurrentCandidateIndependently_ThenMovesOnAndEnds()
	{
		// 候选 0 自己可失败 2 次：第0次失败仍留、第1次仍留；第2次失败才切候选1
		Assert.Equal(0, DownloadTransferPolicy.NextCandidateIndex(0, 3, 0));
		Assert.Equal(0, DownloadTransferPolicy.NextCandidateIndex(0, 3, 1));
		Assert.Equal(1, DownloadTransferPolicy.NextCandidateIndex(0, 3, 2));
		Assert.Equal(1, DownloadTransferPolicy.NextCandidateIndex(1, 3, 0));
		Assert.Equal(1, DownloadTransferPolicy.NextCandidateIndex(1, 3, 1));
		Assert.Equal(2, DownloadTransferPolicy.NextCandidateIndex(1, 3, 2));
		Assert.Equal(-1, DownloadTransferPolicy.NextCandidateIndex(2, 3, 2));
		Assert.Equal(0, DownloadTransferPolicy.NextCandidateIndex(-1, 3, 0));
		Assert.Equal(-1, DownloadTransferPolicy.NextCandidateIndex(0, 0, 0));
		Assert.Equal(1, DownloadTransferPolicy.NextCandidateIndex(0, 3, 5, maxFailuresPerCandidate: 1));
	}
}
