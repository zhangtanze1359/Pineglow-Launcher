using System;
using System.Linq;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// W3-1 补口回归：下载来源诊断不能只留「最后一条」——要能看见「失败两次后成功」这种过程。
/// </summary>
public class DownloadSourceHistoryTests : IDisposable
{
	public DownloadSourceHistoryTests() { DownloadSourceDiagnostics.ResetForTest(); DownloadSourceDiagnostics.ResetHistoryForTest(); }
	public void Dispose() { DownloadSourceDiagnostics.ResetForTest(); DownloadSourceDiagnostics.ResetHistoryForTest(); }

	[Fact]
	public void HistoryKeepsBothFailuresAndSuccess_NotOnlyTheLastOne()
	{
		DateTimeOffset t0 = new DateTimeOffset(2026, 12, 27, 0, 0, 0, TimeSpan.Zero);
		DownloadSourceDiagnostics.RecordFailure("minecraft-asset", new[] { "https://bmclapi.example/a" }, "timeout", t0);
		DownloadSourceDiagnostics.RecordFailure("minecraft-asset", new[] { "https://bmclapi.example/a" }, "503", t0.AddSeconds(1));
		DownloadSourceDiagnostics.RecordSuccess("minecraft-asset", new[] { "https://bmclapi.example/a", "https://mojang.example/a" }, "https://mojang.example/a", 2, "503", t0.AddSeconds(2));

		DownloadSourceRecord current = DownloadSourceDiagnostics.Get("minecraft-asset")!;
		Assert.True(current.Succeeded);
		Assert.Equal(0, current.ConsecutiveFailures);

		var history = DownloadSourceDiagnostics.History("minecraft-asset");
		Assert.Equal(3, history.Count);
		Assert.False(history[0].Succeeded);
		Assert.Equal("timeout", history[0].Error);
		Assert.False(history[1].Succeeded);
		Assert.Equal("503", history[1].Error);
		Assert.True(history[2].Succeeded);
		Assert.Equal("mojang.example", history[2].HitHost);
		Assert.True(history[2].UsedFallback, "命中备用源必须记录下来");
	}

	[Fact]
	public void HistoryIsCappedPerResourceClass_SoMemoryDoesNotGrowWithoutBound()
	{
		DateTimeOffset t0 = new DateTimeOffset(2026, 12, 27, 0, 0, 0, TimeSpan.Zero);
		for (int i = 0; i < DownloadSourceDiagnostics.HistoryLimit + 5; i++)
			DownloadSourceDiagnostics.RecordFailure("library", new[] { "https://x.example/l" }, "err" + i, t0.AddSeconds(i));
		var history = DownloadSourceDiagnostics.History("library");
		Assert.Equal(DownloadSourceDiagnostics.HistoryLimit, history.Count);
		Assert.Equal("err5", history[0].Error);
		Assert.Equal("err" + (DownloadSourceDiagnostics.HistoryLimit + 4), history[history.Count - 1].Error);
	}

	[Fact]
	public void ResourceClassesAreIsolated()
	{
		DateTimeOffset t0 = DateTimeOffset.UtcNow;
		DownloadSourceDiagnostics.RecordSuccess("minecraft-version", new[] { "https://a.example/v" }, "https://a.example/v", 1, null, t0);
		DownloadSourceDiagnostics.RecordFailure("java", new[] { "https://b.example/j" }, "dns", t0);
		Assert.Single(DownloadSourceDiagnostics.History("minecraft-version"));
		Assert.Single(DownloadSourceDiagnostics.History("java"));
		Assert.True(DownloadSourceDiagnostics.History("minecraft-version")[0].Succeeded);
		Assert.False(DownloadSourceDiagnostics.History("java")[0].Succeeded);
	}
}
