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
public class UpdateCacheApiTests : IDisposable
{
	private readonly string _dir = Path.Combine(Path.GetTempPath(), "pineglow-update-cache-api-" + Guid.NewGuid().ToString("N"));
	private readonly string? _prevDir;
	public UpdateCacheApiTests()
	{
		Directory.CreateDirectory(_dir);
		_prevDir = UpdateManifestCache.DirectoryOverrideForTest;
		UpdateManifestCache.DirectoryOverrideForTest = _dir;
	}
	public void Dispose()
	{
		UpdateManifestCache.DirectoryOverrideForTest = _prevDir;
		try { Directory.Delete(_dir, true); } catch { }
	}

	[Fact]
	public async Task PostUpdateCacheClear_RemovesVerifiedManifestCacheAndReturnsOk()
	{
		UpdateManifest manifest = UpdateTestSigning.Sign(new UpdateManifest
		{
			Version = "9.9.9",
			Url = "https://gitee.com/ztz1359/pineglow-launcher/raw/master/Pineglow-Launcher-9.9.9-win-x64.exe",
			Sha256 = new string('a', 64),
			Size = 12345,
			Notes = "清除缓存测试",
			PublishedAt = "2026-12-25T00:00:00Z"
		});
		UpdateManifestCache.Save(manifest, "https://gitee.com/ztz1359/pineglow-launcher/raw/master/update.json", DateTimeOffset.UtcNow);
		string cachePath = Path.Combine(_dir, "manifest.json");
		Assert.True(File.Exists(cachePath));
		Assert.True(UpdateManifestCache.TryLoad(out _, out _, out _));

		var config = new AppConfig { GameDirectory = _dir };
		await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(config);
		(int status, string body) = await h.SendAsync(HttpMethod.Post, "/api/update/cache/clear", new { });
		Assert.Equal(200, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		Assert.True(doc.RootElement.GetProperty("ok").GetBoolean());
		Assert.Contains("已清除本机离线更新清单缓存", doc.RootElement.GetProperty("message").GetString());
		Assert.False(File.Exists(cachePath));
		Assert.False(UpdateManifestCache.TryLoad(out _, out _, out _));
	}
}
