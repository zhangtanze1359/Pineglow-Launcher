using System;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

public class UpdateManifestCacheTests : IDisposable
{
	private readonly string _dir = Path.Combine(Path.GetTempPath(), "pineglow-update-cache-" + Guid.NewGuid().ToString("N"));
	private readonly string? _prev;
	private readonly TimeSpan _prevMaxAge;
	public UpdateManifestCacheTests()
	{
		Directory.CreateDirectory(_dir);
		_prev = UpdateManifestCache.DirectoryOverrideForTest;
		_prevMaxAge = UpdateManifestCache.MaxAge;
		UpdateManifestCache.DirectoryOverrideForTest = _dir;
	}
	public void Dispose()
	{
		UpdateManifestCache.DirectoryOverrideForTest = _prev;
		UpdateManifestCache.MaxAge = _prevMaxAge;
		try { Directory.Delete(_dir, true); } catch { }
	}

	private sealed class Stub : HttpMessageHandler
	{
		private readonly Func<HttpResponseMessage> _factory;
		public Stub(Func<HttpResponseMessage> factory) => _factory = factory;
		protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) => Task.FromResult(_factory());
	}

	private static UpdateManifest Manifest() => new()
	{
		Version = "9.9.9",
		Url = "https://gitee.com/ztz1359/pineglow-launcher/raw/master/Pineglow-Launcher-9.9.9-win-x64.exe",
		Sha256 = new string('a', 64),
		Size = 12345,
		Notes = "离线缓存测试清单",
		PublishedAt = "2026-12-25T00:00:00Z",
		SourceCommit = "abc1234",
		SourceTag = "v9.9.9"
	};

	[Fact]
	public async Task FetchFirst_ProductionChainSuccessCachesVerifiedManifest_OfflineReturnsFromCacheWithTimestamp()
	{
		string url = "https://gitee.com/ztz1359/pineglow-launcher/raw/master/update.json";
		string json = UpdateTestSigning.SignedJson(Manifest());
		using var onlineHttp = new HttpClient(new Stub(() => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(json, Encoding.UTF8, "application/json") }));
		UpdateService.ManifestFetchResult online = await UpdateService.FetchManifestFirstAsync(onlineHttp, new[] { url }, CancellationToken.None, TimeSpan.FromSeconds(3), 1);
		Assert.True(online.Ok);
		Assert.False(online.FromCache);
		Assert.Null(online.CachedAt);
		Assert.Equal("9.9.9", online.Manifest!.Version);
		Assert.True(File.Exists(Path.Combine(_dir, "manifest.json")));

		using var offlineHttp = new HttpClient(new Stub(() => new HttpResponseMessage(HttpStatusCode.NotFound)));
		UpdateService.ManifestFetchResult offline = await UpdateService.FetchManifestFirstAsync(offlineHttp, new[] { url }, CancellationToken.None, TimeSpan.FromSeconds(1), 1);
		Assert.True(offline.Ok);
		Assert.True(offline.FromCache);
		Assert.NotNull(offline.CachedAt);
		Assert.Equal("9.9.9", offline.Manifest!.Version);
		Assert.Equal(url, offline.SourceUrl);
		Assert.NotEmpty(offline.Attempts);
		Assert.Contains(offline.Attempts, a => !a.Ok);
	}

	[Fact]
	public async Task Cache_TamperedOrUnsignedManifestIsRejected_SoOfflineFallsBackToFailure()
	{
		string url = "https://gitee.com/ztz1359/pineglow-launcher/raw/master/update.json";
		string json = UpdateTestSigning.SignedJson(Manifest());
		using var onlineHttp = new HttpClient(new Stub(() => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(json, Encoding.UTF8, "application/json") }));
		UpdateService.ManifestFetchResult online = await UpdateService.FetchManifestFirstAsync(onlineHttp, new[] { url }, CancellationToken.None, TimeSpan.FromSeconds(3), 1);
		Assert.True(online.Ok);
		string cachePath = Path.Combine(_dir, "manifest.json");
		// 篡改缓存内版本但不重签：离线加载必须因验签失败被拒绝
		string tampered = File.ReadAllText(cachePath, Encoding.UTF8).Replace("\"version\":\"9.9.9\"", "\"version\":\"9.9.10\"");
		Assert.NotEqual(File.ReadAllText(cachePath, Encoding.UTF8), tampered);
		File.WriteAllText(cachePath, tampered, new UTF8Encoding(false));
		Assert.False(UpdateManifestCache.TryLoad(out _, out _, out _));
		using var offlineHttp = new HttpClient(new Stub(() => new HttpResponseMessage(HttpStatusCode.NotFound)));
		UpdateService.ManifestFetchResult offline = await UpdateService.FetchManifestFirstAsync(offlineHttp, new[] { url }, CancellationToken.None, TimeSpan.FromSeconds(1), 1);
		Assert.False(offline.Ok);
		Assert.False(offline.FromCache);
		Assert.Null(offline.Manifest);
		// 非法 JSON / 非生产链不读缓存
		File.WriteAllText(cachePath, "{broken", new UTF8Encoding(false));
		Assert.False(UpdateManifestCache.TryLoad(out _, out _, out _));
		UpdateService.ManifestFetchResult nonProd = await UpdateService.FetchManifestFirstAsync(offlineHttp, new[] { "https://updates.example/update.json" }, CancellationToken.None, TimeSpan.FromSeconds(1), 1);
		Assert.False(nonProd.Ok);
	}

	[Fact]
	public async Task Cache_ExpiredBeyondMaxAge_IsRejected()
	{
		string url = "https://gitee.com/ztz1359/pineglow-launcher/raw/master/update.json";
		UpdateManifest signed = UpdateTestSigning.Sign(Manifest());
		UpdateManifestCache.Save(signed, url, DateTimeOffset.UtcNow - TimeSpan.FromDays(31));
		Assert.False(UpdateManifestCache.TryLoad(out _, out _, out _));
		Assert.False(File.Exists(Path.Combine(_dir, "manifest.json")), "过期缓存应在 TryLoad 时被清理");
		using var offlineHttp = new HttpClient(new Stub(() => new HttpResponseMessage(HttpStatusCode.NotFound)));
		UpdateService.ManifestFetchResult offline = await UpdateService.FetchManifestFirstAsync(offlineHttp, new[] { url }, CancellationToken.None, TimeSpan.FromSeconds(1), 1);
		Assert.False(offline.Ok);
		Assert.False(offline.FromCache);
		// 刚过默认 30 天阈值但仍在自定义 60 天窗口内时可读
		UpdateManifestCache.Save(signed, url, DateTimeOffset.UtcNow - TimeSpan.FromDays(31));
		UpdateManifestCache.MaxAge = TimeSpan.FromDays(60);
		Assert.True(UpdateManifestCache.TryLoad(out UpdateManifest? loaded, out _, out DateTimeOffset fetchedAt));
		Assert.Equal("9.9.9", loaded!.Version);
		Assert.True(DateTimeOffset.UtcNow - fetchedAt > TimeSpan.FromDays(30));
		UpdateManifestCache.Clear();
		Assert.False(File.Exists(Path.Combine(_dir, "manifest.json")));
	}
}
