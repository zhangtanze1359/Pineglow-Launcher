using System;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

[Collection("LocalApiService")]
public class MinecraftDownloadSourceDiagnosticsTests : IDisposable
{
	private readonly string _dir = Path.Combine(Path.GetTempPath(), "pineglow-mc-diag-" + Guid.NewGuid().ToString("N"));
	public MinecraftDownloadSourceDiagnosticsTests()
	{
		Directory.CreateDirectory(_dir);
		DownloadSourceDiagnostics.ResetForTest();
	}
	public void Dispose()
	{
		DownloadSourceDiagnostics.ResetForTest();
		try { Directory.Delete(_dir, true); } catch { }
	}

	private sealed class BytesHandler : HttpMessageHandler
	{
		private readonly byte[] _bytes;
		public string? LastRequestUri { get; private set; }
		public BytesHandler(byte[] bytes) => _bytes = bytes;
		protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
		{
			LastRequestUri = request.RequestUri?.ToString();
			return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(_bytes) });
		}
	}

	[Fact]
	public async Task DownloadFileAsync_RecordsMinecraftAssetSuccessWithCandidateSourceAndAttempts()
	{
		byte[] payload = { 1, 2, 3, 4, 5, 6, 7, 8 };
		var handler = new BytesHandler(payload);
		using var http = new HttpClient(handler);
		var downloader = new MinecraftDownloader(http, _ => { });
		string output = Path.Combine(_dir, "assets", "objects", "aa", "asset.bin");
		await downloader.DownloadFileAsync("https://piston-data.mojang.com/v1/objects/aa/asset.bin", output, null, CancellationToken.None, quiet: true);
		Assert.Equal(payload, File.ReadAllBytes(output));
		DownloadSourceRecord? record = DownloadSourceDiagnostics.Get("minecraft-asset");
		Assert.NotNull(record);
		Assert.True(record!.Succeeded);
		Assert.Equal(1, record.Attempts);
		Assert.False(record.UsedFallback);
		Assert.Equal(handler.LastRequestUri, record.HitSourceUrl);
		Assert.NotEmpty(record.CandidateUrls);
		Assert.NotNull(record.HitHost);
		Assert.Null(record.LastError);
	}

	[Fact]
	public void ResourceClassForOutput_DistinguishesAssetsLibrariesAndVersionFiles()
	{
		Assert.Equal("minecraft-asset", MinecraftDownloader.ResourceClassForOutput(Path.Combine(_dir, "assets", "indexes", "17.json")));
		Assert.Equal("minecraft-library", MinecraftDownloader.ResourceClassForOutput(Path.Combine(_dir, "libraries", "org", "ow2", "asm.jar")));
		Assert.Equal("minecraft-version", MinecraftDownloader.ResourceClassForOutput(Path.Combine(_dir, "versions", "1.20.4", "1.20.4.jar")));
	}
}
