using System;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

public class DownloadRetryCoordinatorTests
{
	private static readonly DateTimeOffset Now = new DateTimeOffset(2026, 12, 25, 5, 0, 0, TimeSpan.Zero);

	[Fact]
	public void Record429_AppliesGloballyToOtherHosts_AndExpires()
	{
		var c = new DownloadRetryCoordinator();
		Assert.Equal(TimeSpan.Zero, c.GetDelay("https://a.example/file.bin", Now));
		DateTimeOffset until = c.Record429("https://a.example/file.bin", TimeSpan.FromSeconds(30), Now);
		Assert.Equal(Now.AddSeconds(30), until);
		Assert.Equal(TimeSpan.FromSeconds(30), c.GetDelay("https://a.example/other", Now));
		Assert.Equal(TimeSpan.FromSeconds(30), c.GetDelay("https://b.example/file.bin", Now)); // 全局冷却，其它主机也先等
		Assert.Equal(TimeSpan.FromSeconds(10), c.GetDelay("https://c.example/x", Now.AddSeconds(20)));
		Assert.Equal(TimeSpan.Zero, c.GetDelay("https://c.example/x", Now.AddSeconds(30)));
	}

	[Fact]
	public void HostSpecificCooldown_CanExtendBeyondGlobal_OnlyForThatHost()
	{
		var c = new DownloadRetryCoordinator();
		c.Record429("https://a.example/1", TimeSpan.FromSeconds(10), Now);
		c.Record429("https://a.example/2", TimeSpan.FromSeconds(30), Now.AddSeconds(5));
		DateTimeOffset check = Now.AddSeconds(12);
		Assert.Equal(TimeSpan.FromSeconds(23), c.GetDelay("https://a.example/3", check));
		Assert.Equal(TimeSpan.FromSeconds(23), c.GetDelay("https://b.example/1", check)); // 第二次 429 也延长全局冷却到 now+35
		Assert.Equal(TimeSpan.FromSeconds(28), c.GetDelay("https://b.example/1", Now.AddSeconds(7)));
	}

	[Fact]
	public void ClampsTo300Seconds_IgnoresZeroOrNegative_AndResetClears()
	{
		var c = new DownloadRetryCoordinator();
		c.Record429("https://a.example", TimeSpan.FromSeconds(9999), Now);
		Assert.Equal(TimeSpan.FromSeconds(300), c.GetDelay("https://x.example", Now));
		c.Record429("https://a.example", TimeSpan.FromSeconds(-5), Now.AddSeconds(400));
		Assert.Equal(TimeSpan.Zero, c.GetDelay("https://a.example", Now.AddSeconds(400)));
		c.Record429("https://a.example", TimeSpan.FromSeconds(20), Now);
		Assert.True(c.GetDelay(null, Now.AddSeconds(1)) > TimeSpan.Zero);
		c.Reset();
		Assert.Equal(TimeSpan.Zero, c.GetDelay("https://a.example", Now));
		c.Record429(null, TimeSpan.FromSeconds(10), Now);
		Assert.Equal(TimeSpan.FromSeconds(10), c.GetDelay("https://anything.example/x", Now));
		Assert.Equal(TimeSpan.FromSeconds(10), c.GetDelay(null, Now));
		c.Record429("not a url", TimeSpan.FromSeconds(15), Now.AddSeconds(5));
		Assert.Equal(TimeSpan.FromSeconds(5), c.GetDelay("https://other.example", Now.AddSeconds(15)));
	}
}
