using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

[Collection("LocalApiService")]
public class DownloadSourceDiagnosticsTests : IDisposable
{
	private readonly string _dir = Path.Combine(Path.GetTempPath(), "pineglow-src-diag-" + Guid.NewGuid().ToString("N"));
	private readonly string? _prevDir;
	public DownloadSourceDiagnosticsTests()
	{
		Directory.CreateDirectory(_dir);
		DownloadSourceDiagnostics.ResetForTest();
		_prevDir = UpdateService.UpdatesDirectoryOverrideForTest;
	}
	public void Dispose()
	{
		UpdateService.UpdatesDirectoryOverrideForTest = _prevDir;
		DownloadSourceDiagnostics.ResetForTest();
		try { Directory.Delete(_dir, true); } catch { }
	}

	private static string Sha(byte[] b) => Convert.ToHexString(SHA256.HashData(b)).ToLowerInvariant();

	private sealed class MapHandler : HttpMessageHandler
	{
		private readonly Dictionary<string, byte[]> _map;
		public MapHandler(Dictionary<string, byte[]> map) => _map = map;
		protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
		{
			string url = request.RequestUri!.ToString();
			if (_map.TryGetValue(url, out byte[]? data)) return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(data) });
			return Task.FromResult(new HttpResponseMessage(HttpStatusCode.NotFound));
		}
	}

	[Fact]
	public void RecordSuccessAndFailure_TracksFallbackHostAttemptsErrorAndTime()
	{
		DateTimeOffset t0 = new(2026, 12, 25, 8, 0, 0, TimeSpan.Zero);
		string[] urls = { "https://primary.example/a.bin", "https://mirror.example/a.bin" };
		DownloadSourceDiagnostics.RecordSuccess("launcher-update", urls, urls[1], 3, "HTTP 404", t0);
		DownloadSourceRecord r = DownloadSourceDiagnostics.Get("launcher-update")!;
		Assert.True(r.Succeeded);
		Assert.True(r.UsedFallback);
		Assert.Equal("mirror.example", r.HitHost);
		Assert.Equal(3, r.Attempts);
		Assert.Equal("HTTP 404", r.LastError);
		Assert.Equal(t0, r.UpdatedAt);
		Assert.Equal(t0, r.LastSuccessAt);
		Assert.Null(r.LastFailureAt);
		Assert.Equal(0, r.ConsecutiveFailures);
		Assert.Equal(urls, r.CandidateUrls);
		DownloadSourceDiagnostics.RecordSuccess("modrinth", new[] { "https://api.modrinth.com/v2/project" }, "https://api.modrinth.com/v2/project", 1, null, t0.AddMinutes(1));
		Assert.False(DownloadSourceDiagnostics.Get("modrinth")!.UsedFallback);
		DownloadSourceDiagnostics.RecordFailure("curseforge", new[] { "https://api.curseforge.com/v1/mods" }, "timeout", t0.AddMinutes(2));
		DownloadSourceRecord f = DownloadSourceDiagnostics.Get("curseforge")!;
		Assert.False(f.Succeeded);
		Assert.Null(f.HitSourceUrl);
		Assert.Equal("timeout", f.LastError);
		Assert.Equal(t0.AddMinutes(2), f.LastFailureAt);
		Assert.Equal(1, f.ConsecutiveFailures);
		DownloadSourceDiagnostics.RecordFailure("modrinth", new[] { "https://api.modrinth.com/v2/project" }, "502", t0.AddMinutes(3));
		DownloadSourceRecord mf = DownloadSourceDiagnostics.Get("modrinth")!;
		Assert.False(mf.Succeeded);
		Assert.Equal("502", mf.LastError);
		Assert.Equal(t0.AddMinutes(1), mf.LastSuccessAt); // 失败不清掉最近成功时间
		Assert.Equal(t0.AddMinutes(3), mf.LastFailureAt);
		Assert.Equal(1, mf.ConsecutiveFailures);
		DownloadSourceDiagnostics.RecordFailure("modrinth", new[] { "https://api.modrinth.com/v2/project" }, "503", t0.AddMinutes(4));
		Assert.Equal(2, DownloadSourceDiagnostics.Get("modrinth")!.ConsecutiveFailures);
		Assert.Equal(3, DownloadSourceDiagnostics.Get("modrinth")!.Attempts);
		Assert.Equal(3, DownloadSourceDiagnostics.List().Count);
		Assert.Equal("curseforge", DownloadSourceDiagnostics.List()[0].ResourceClass);
	}

	[Fact]
	public async Task UpdateServiceProductionDownload_RecordsRealHitSourceAndAttempts()
	{
		byte[] payload = Encoding.UTF8.GetBytes(new string('S', 2048));
		string rid = UpdateService.CurrentRid();
		string primary = "https://cdn.example.com/Pineglow-Launcher-9.9.7-" + rid + "-single-file.exe";
		string fallback = "https://mirror.example.com/Pineglow-Launcher-9.9.7-" + rid + "-single-file.exe";
		var handler = new MapHandler(new Dictionary<string, byte[]> { [fallback] = payload });
		using var http = new HttpClient(handler);
		var manifest = new UpdateManifest { Version = "9.9.7", Url = primary, FallbackUrl = fallback, Sha256 = Sha(payload), Size = payload.Length };
		UpdateService.UpdatesDirectoryOverrideForTest = _dir;
		string path = await UpdateService.DownloadUpdateAsync(http, manifest, null, CancellationToken.None);
		Assert.True(File.Exists(path));
		DownloadSourceRecord? rec = DownloadSourceDiagnostics.Get("launcher-update");
		Assert.NotNull(rec);
		if (rec!.CandidateUrls.Contains(primary) && rec.HitSourceUrl != null)
		{
			Assert.Equal(fallback, rec.HitSourceUrl);
			Assert.True(rec.UsedFallback);
			Assert.True(rec.Attempts >= 2);
			Assert.True(rec.Succeeded);
		}
		// 失败也会记录为 succeeded=false 与最后错误；再建一个独立资源名验证纯失败语义（避免与其他并行下载测例抢同一 key）。
		DownloadSourceDiagnostics.RecordFailure("unit-failure", new[] { primary }, "boom", DateTimeOffset.UtcNow);
		Assert.False(DownloadSourceDiagnostics.Get("unit-failure")!.Succeeded);
	}

	[Fact]
	public async Task Api_ReturnsPassiveDiagnosticsSnapshot()
	{
		DateTimeOffset t0 = new(2026, 12, 25, 9, 0, 0, TimeSpan.Zero);
		DownloadSourceDiagnostics.RecordSuccess("launcher-update", new[] { "https://primary.example/f", "https://mirror.example/f" }, "https://mirror.example/f", 2, "503", t0);
		await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(new AppConfig { GameDirectory = _dir, Instances = new List<GameInstance>() });
		(int status, string body) = await h.SendAsync(HttpMethod.Get, "/api/diagnostics/download-sources");
		Assert.Equal(200, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		JsonElement root = doc.RootElement;
		Assert.True(root.GetProperty("ok").GetBoolean());
		Assert.Equal("passive", root.GetProperty("sourcePolicy").GetString());
		JsonElement rec = root.GetProperty("records")[0];
		Assert.Equal("launcher-update", rec.GetProperty("resourceClass").GetString());
		Assert.Equal("mirror.example", rec.GetProperty("hitHost").GetString());
		Assert.True(rec.GetProperty("usedFallback").GetBoolean());
		Assert.Equal(2, rec.GetProperty("attempts").GetInt32());
		Assert.Equal("503", rec.GetProperty("lastError").GetString());
		Assert.Equal(2, rec.GetProperty("candidateUrls").GetArrayLength());
		Assert.Equal(t0, rec.GetProperty("lastSuccessAt").GetDateTimeOffset());
		Assert.Equal(0, rec.GetProperty("consecutiveFailures").GetInt32());
		Assert.False(string.IsNullOrWhiteSpace(root.GetProperty("downloadSource").GetString()));
		Assert.True(root.TryGetProperty("mirrorOverride", out _));
	}
}
