using System.Linq;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

public class DownloadSourcePoolTests
{
	[Fact]
	public void NormalizesAndDeduplicatesCandidates_RejectsNonHttpAndBlank()
	{
		var pool = new DownloadSourcePool(new[] { " https://a.example/x ", "https://a.example/x", "ftp://bad.example/x", "", "http://b.example/y", "not a url" });
		Assert.Equal(2, pool.Count);
		Assert.Equal("https://a.example/x", pool.CurrentUrl);
		Assert.Equal("http://b.example/y", pool.Snapshot()[1].Url);
	}

	[Fact]
	public void RetriesCurrentSourceUpToBudget_ThenFallsBack_AndAttributesActualSource()
	{
		var pool = new DownloadSourcePool(new[] { "https://a.example/1", "https://b.example/2", "https://c.example/3" });
		Assert.True(pool.BeginAttempt());
		Assert.Equal("https://a.example/1", pool.RecordSuccess()); // 成功来源标注
		Assert.Equal("https://a.example/1", pool.RecordFailure("timeout")); // a failures=1（未到默认预算2，仍留 a）
		Assert.Equal("https://a.example/1", pool.CurrentUrl);
		Assert.True(pool.BeginAttempt());
		Assert.Equal("https://b.example/2", pool.RecordFailure("timeout")); // 第二次失败（达预算2）才切换到 b
		Assert.Equal("https://b.example/2", pool.CurrentUrl);
	}

	[Fact]
	public void ExhaustsAllSources_ReportsStatusPerSource_AndStops()
	{
		var pool = new DownloadSourcePool(new[] { "https://a.example/1", "https://b.example/2" }, maxFailuresPerSource: 1);
		Assert.True(pool.BeginAttempt());
		Assert.Equal("https://b.example/2", pool.RecordFailure("dns"));
		Assert.True(pool.BeginAttempt());
		Assert.Null(pool.RecordFailure("503"));
		Assert.True(pool.Exhausted);
		Assert.Null(pool.CurrentUrl);
		Assert.False(pool.BeginAttempt());
		Assert.Null(pool.RecordSuccess());
		DownloadSourceStatus[] stats = pool.Snapshot().ToArray();
		Assert.Equal(1, stats[0].Failures);
		Assert.Equal("dns", stats[0].LastError);
		Assert.True(stats[0].Exhausted);
		Assert.Equal("503", stats[1].LastError);
		Assert.Equal(1, stats[1].Attempts);
	}

	[Fact]
	public void EmptyPool_IsImmediatelyExhausted_AndDefaultFailureReason()
	{
		var pool = new DownloadSourcePool(new[] { "ftp://only.invalid" });
		Assert.True(pool.Exhausted);
		Assert.Null(pool.CurrentUrl);
		Assert.False(pool.BeginAttempt());
		var pool2 = new DownloadSourcePool(new[] { "https://a.example/1" }, maxFailuresPerSource: 1);
		pool2.BeginAttempt();
		Assert.Null(pool2.RecordFailure("  "));
		Assert.Equal("unknown", pool2.Snapshot()[0].LastError);
	}
}
