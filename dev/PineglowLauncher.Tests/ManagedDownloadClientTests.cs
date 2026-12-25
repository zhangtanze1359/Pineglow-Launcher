using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

public class ManagedDownloadClientTests : IDisposable
{
	private readonly string _dir = Path.Combine(Path.GetTempPath(), "pineglow-w22-managed-" + Guid.NewGuid().ToString("N"));
	public ManagedDownloadClientTests() { Directory.CreateDirectory(_dir); }
	public void Dispose() { try { Directory.Delete(_dir, true); } catch { } }
	private static string Sha(byte[] b) => Convert.ToHexString(SHA256.HashData(b)).ToLowerInvariant();

	private sealed class Stub(Func<HttpRequestMessage, int, Task<HttpResponseMessage>> respond) : HttpMessageHandler
	{
		private int _calls;
		protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
			=> respond(request, Interlocked.Increment(ref _calls));
	}
	private static HttpResponseMessage Ok(byte[] body) => new(HttpStatusCode.OK) { Content = new ByteArrayContent(body) };
	private static HttpResponseMessage Status(HttpStatusCode code) => new(code) { Content = new ByteArrayContent(Array.Empty<byte>()) };

	[Fact]
	public async Task PrimaryReturns503Twice_ThenFallsBackToNextSource_ReportsActualHitSource()
	{
		byte[] data = Encoding.UTF8.GetBytes("managed-fallback-payload");
		int primaryCalls = 0, fallbackCalls = 0;
		var stub = new Stub((req, _) =>
		{
			if (req.RequestUri!.Host == "primary.example") { Interlocked.Increment(ref primaryCalls); return Task.FromResult(Status(HttpStatusCode.ServiceUnavailable)); }
			Interlocked.Increment(ref fallbackCalls);
			return Task.FromResult(Ok(data));
		});
		using var http = new HttpClient(stub);
		using var gate = new DownloadConcurrencyGate(2);
		var client = new ManagedDownloadClient(gate, new DownloadRetryCoordinator(), maxFailuresPerSource: 2);
		string dest = Path.Combine(_dir, "fallback.bin");
		ManagedDownloadResult res = await client.DownloadAsync(http, new ManagedDownloadRequest(new[] { "https://primary.example/a", "https://fallback.example/a" }, dest, Sha(data), data.Length));
		Assert.Equal("https://fallback.example/a", res.SourceUrl);
		Assert.Equal(3, res.Attempts); // 主源独立失败预算 2 次 + 备源 1 次
		Assert.Equal(2, primaryCalls);
		Assert.Equal(1, fallbackCalls);
		Assert.Contains("HTTP 503", res.LastError);
		Assert.Equal(data, File.ReadAllBytes(dest));
		Assert.Equal(0, gate.ActiveCount);
	}

	[Fact]
	public async Task PrimaryReturns429_IsRetriedOnSameSourceAfterCooldown_AndEventuallySucceeds()
	{
		byte[] data = Encoding.UTF8.GetBytes("managed-429-payload");
		int calls = 0;
		var stub = new Stub((req, call) =>
		{
			calls = call;
			if (call == 1)
			{
				HttpResponseMessage limited = Status((HttpStatusCode)429);
				limited.Headers.RetryAfter = new RetryConditionHeaderValue(TimeSpan.Zero);
				return Task.FromResult(limited);
			}
			return Task.FromResult(Ok(data));
		});
		using var http = new HttpClient(stub);
		using var gate = new DownloadConcurrencyGate(1);
		var coordinator = new DownloadRetryCoordinator();
		var client = new ManagedDownloadClient(gate, coordinator, maxFailuresPerSource: 2);
		string dest = Path.Combine(_dir, "retry429.bin");
		ManagedDownloadResult res = await client.DownloadAsync(http, new ManagedDownloadRequest(new[] { "https://updates.example/file.bin" }, dest, Sha(data), data.Length));
		Assert.Equal("https://updates.example/file.bin", res.SourceUrl);
		Assert.Equal(2, res.Attempts);
		Assert.Equal(2, calls);
		Assert.NotNull(res.LastError);
		Assert.Contains("429", res.LastError);
		Assert.Equal(data, File.ReadAllBytes(dest));
	}

	[Fact]
	public async Task ConcurrencyGate_SerializesConcurrentManagedDownloads_AndReturnsEachHitSource()
	{
		byte[] data = Encoding.UTF8.GetBytes("managed-concurrent");
		int active = 0, peak = 0;
		object gateLock = new();
		var stub = new Stub(async (req, _) =>
		{
			int now = Interlocked.Increment(ref active);
			lock (gateLock) { if (now > peak) peak = now; }
			await Task.Delay(40);
			Interlocked.Decrement(ref active);
			return Ok(data);
		});
		using var http = new HttpClient(stub);
		using var gate = new DownloadConcurrencyGate(1);
		var client = new ManagedDownloadClient(gate, new DownloadRetryCoordinator());
		Task<ManagedDownloadResult> a = client.DownloadAsync(http, new ManagedDownloadRequest(new[] { "https://a.example/1" }, Path.Combine(_dir, "a.bin"), Sha(data), data.Length));
		Task<ManagedDownloadResult> b = client.DownloadAsync(http, new ManagedDownloadRequest(new[] { "https://b.example/2" }, Path.Combine(_dir, "b.bin"), Sha(data), data.Length));
		ManagedDownloadResult[] results = await Task.WhenAll(a, b);
		Assert.Equal(1, peak); // 闸门上限 1：两个下载不并发执行
		Assert.Equal("https://a.example/1", results[0].SourceUrl);
		Assert.Equal("https://b.example/2", results[1].SourceUrl);
		Assert.Equal(0, gate.ActiveCount);
		Assert.Equal(data, File.ReadAllBytes(Path.Combine(_dir, "a.bin")));
		Assert.Equal(data, File.ReadAllBytes(Path.Combine(_dir, "b.bin")));
	}

	[Fact]
	public async Task DownloadAsync_ReportsMonotonicProgress_ForRealPayload()
	{
		byte[] data = new byte[200_000];
		for (int i = 0; i < data.Length; i++) data[i] = (byte)(i % 251);
		var stub = new Stub((_, _) => Task.FromResult(Ok(data)));
		using var http = new HttpClient(stub);
		using var gate = new DownloadConcurrencyGate(1);
		var client = new ManagedDownloadClient(gate, new DownloadRetryCoordinator());
		var reports = new List<double>();
		ManagedDownloadResult res = await client.DownloadAsync(
			http,
			new ManagedDownloadRequest(new[] { "https://updates.example/big.bin" }, Path.Combine(_dir, "progress.bin"), Sha(data), data.Length),
			progress: new SyncProgress(reports.Add));
		Assert.True(reports.Count >= 3); // 200KB / 80KB 缓冲 → 多段进度
		Assert.True(reports.Zip(reports.Skip(1), (a, b) => b >= a).All(x => x));
		Assert.InRange(reports[0], 0.0, 1.0);
		Assert.Equal(1.0, reports[^1]);
		Assert.Equal(data, File.ReadAllBytes(res.Path));
	}

	private sealed class SyncProgress : IProgress<double>
	{
		private readonly Action<double> _report;
		public SyncProgress(Action<double> report) => _report = report;
		public void Report(double value) => _report(value);
	}
}
