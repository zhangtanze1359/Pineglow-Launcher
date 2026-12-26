using System;
using System.IO;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

[Collection("LocalApiService")]
public class OutboundHealthTests : IDisposable
{
	private readonly string _dir = Path.Combine(Path.GetTempPath(), "pineglow-oh-" + Guid.NewGuid().ToString("N"));
	private readonly string? _prev;
	public OutboundHealthTests()
	{
		Directory.CreateDirectory(_dir);
		_prev = ConfigStore.ConfigPathOverrideForTest;
		ConfigStore.ConfigPathOverrideForTest = Path.Combine(_dir, "config.json");
		OutboundHealth.Reset();
	}
	public void Dispose()
	{
		ConfigStore.ConfigPathOverrideForTest = _prev;
		OutboundHealth.Reset();
		try { Directory.Delete(_dir, true); } catch { }
	}

	[Fact]
	public void Snapshot_IsNullWhenNothingRecorded_SoUiMustNotClaimOffline()
	{
		OutboundHealthSnapshot snap = OutboundHealth.Snapshot();
		Assert.Null(snap.Online);
		Assert.Null(snap.LastSuccessAt);
		Assert.Null(snap.LastFailureAt);
	}

	[Fact]
	public void FailureOnlyMeansOffline_AndLaterSuccessFlipsBackOnline()
	{
		DateTimeOffset t0 = new DateTimeOffset(2026, 12, 26, 4, 0, 0, TimeSpan.Zero);
		OutboundHealth.RecordFailure(t0, "HttpRequestException");
		OutboundHealthSnapshot s1 = OutboundHealth.Snapshot();
		Assert.False(s1.Online);
		Assert.Equal("HttpRequestException", s1.LastFailureKind);

		OutboundHealth.RecordSuccess(t0.AddSeconds(5));
		OutboundHealthSnapshot s2 = OutboundHealth.Snapshot();
		Assert.True(s2.Online);
		Assert.Equal(t0.AddSeconds(5), s2.LastSuccessAt);
	}

	[Fact]
	public void FailureAfterSuccessMeansOffline()
	{
		DateTimeOffset t0 = new DateTimeOffset(2026, 12, 26, 4, 0, 0, TimeSpan.Zero);
		OutboundHealth.RecordSuccess(t0);
		OutboundHealth.RecordFailure(t0.AddSeconds(3), "TaskCanceledException");
		Assert.False(OutboundHealth.Snapshot().Online);
	}

	[Fact]
	public async Task Api_Network_ExposesPassiveSignal_WithoutActiveProbing()
	{
		var config = new AppConfig { GameDirectory = _dir };
		await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(config);

		(int st, string body) = await h.SendAsync(HttpMethod.Get, "/api/network");
		Assert.Equal(200, st);
		using JsonDocument doc = JsonDocument.Parse(body);
		JsonElement root = doc.RootElement;
		Assert.True(root.GetProperty("ok").GetBoolean());
		Assert.Contains("passive", root.GetProperty("source").GetString());
		Assert.Contains("不主动探测", root.GetProperty("note").GetString());
		// 无任何外呼记录时 online 必须是 null（未知），不能默认 false 骗界面进离线态
		Assert.Equal(JsonValueKind.Null, root.GetProperty("online").ValueKind);

		OutboundHealth.RecordFailure(DateTimeOffset.UtcNow, "HttpRequestException");
		(int st2, string body2) = await h.SendAsync(HttpMethod.Get, "/api/network");
		Assert.Equal(200, st2);
		using JsonDocument doc2 = JsonDocument.Parse(body2);
		Assert.False(doc2.RootElement.GetProperty("online").GetBoolean());
		Assert.Equal("HttpRequestException", doc2.RootElement.GetProperty("lastFailureKind").GetString());
	}
}
