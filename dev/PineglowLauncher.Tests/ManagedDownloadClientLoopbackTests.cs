using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>W2-2 第七阶段附加：真实本机回环 HTTP 验证 ManagedDownloadClient 的多源回退与 429 同源冷却重试。</summary>
public class ManagedDownloadClientLoopbackTests : IDisposable
{
	private readonly string _dir = Path.Combine(Path.GetTempPath(), "pineglow-w22-managed-http-" + Guid.NewGuid().ToString("N"));
	public ManagedDownloadClientLoopbackTests() { Directory.CreateDirectory(_dir); }
	public void Dispose() { try { Directory.Delete(_dir, true); } catch { } }
	private static string Sha(byte[] b) => Convert.ToHexString(SHA256.HashData(b)).ToLowerInvariant();

	private sealed class Server : IDisposable
	{
		private readonly HttpListener _listener = new();
		private readonly CancellationTokenSource _cts = new();
		private readonly Task _worker;
		private readonly byte[] _payload;
		public readonly int Port;
		public int PrimaryCalls, FallbackCalls, LimitedCalls;

		public Server(byte[] payload)
		{
			_payload = payload;
			var probe = new TcpListener(IPAddress.Loopback, 0);
			probe.Start();
			Port = ((IPEndPoint)probe.LocalEndpoint).Port;
			probe.Stop();
			_listener.Prefixes.Add($"http://127.0.0.1:{Port}/");
			_listener.Start();
			_worker = Task.Run(async () =>
			{
				while (!_cts.IsCancellationRequested)
				{
					HttpListenerContext ctx;
					try { ctx = await _listener.GetContextAsync(); } catch { break; }
					string path = ctx.Request.Url!.AbsolutePath;
					if (path == "/primary")
					{
						Interlocked.Increment(ref PrimaryCalls);
						ctx.Response.StatusCode = 503;
						ctx.Response.Close();
					}
					else if (path == "/limited" && Interlocked.Increment(ref LimitedCalls) == 1)
					{
						ctx.Response.StatusCode = 429;
						ctx.Response.Headers["Retry-After"] = "0";
						ctx.Response.Close();
					}
					else
					{
						if (path == "/fallback") Interlocked.Increment(ref FallbackCalls);
						ctx.Response.StatusCode = 200;
						ctx.Response.ContentLength64 = _payload.Length;
						await ctx.Response.OutputStream.WriteAsync(_payload);
						ctx.Response.Close();
					}
				}
			});
		}

		public void Dispose()
		{
			_cts.Cancel();
			try { _listener.Stop(); _listener.Close(); } catch { }
			try { _worker.Wait(2000); } catch { }
			_cts.Dispose();
		}
	}

	[Fact]
	public async Task RealLoopback_Primary503_FallsBackToRealNextSource_AndReportsHitSource()
	{
		byte[] payload = new byte[32 * 1024];
		for (int i = 0; i < payload.Length; i++) payload[i] = (byte)(i % 239);
		using var server = new Server(payload);
		using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };
		using var gate = new DownloadConcurrencyGate(2);
		var client = new ManagedDownloadClient(gate, new DownloadRetryCoordinator(), maxFailuresPerSource: 1);
		string dest = Path.Combine(_dir, "fallback-real.bin");
		string primary = $"http://127.0.0.1:{server.Port}/primary";
		string fallback = $"http://127.0.0.1:{server.Port}/fallback";
		ManagedDownloadResult res = await client.DownloadAsync(http, new ManagedDownloadRequest(new[] { primary, fallback }, dest, Sha(payload), payload.Length));
		Assert.Equal(fallback, res.SourceUrl);
		Assert.Equal(2, res.Attempts);
		Assert.Equal(1, server.PrimaryCalls);
		Assert.Equal(1, server.FallbackCalls);
		Assert.Contains("503", res.LastError);
		Assert.Equal(payload, File.ReadAllBytes(dest));
	}

	[Fact]
	public async Task RealLoopback_Primary429RetryAfter0_RetriesSameSourceThenSucceeds()
	{
		byte[] payload = new byte[4096];
		for (int i = 0; i < payload.Length; i++) payload[i] = (byte)(255 - (i % 251));
		using var server = new Server(payload);
		using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };
		using var gate = new DownloadConcurrencyGate(1);
		var coordinator = new DownloadRetryCoordinator();
		var client = new ManagedDownloadClient(gate, coordinator, maxFailuresPerSource: 2);
		string dest = Path.Combine(_dir, "limited-real.bin");
		string limited = $"http://127.0.0.1:{server.Port}/limited";
		ManagedDownloadResult res = await client.DownloadAsync(http, new ManagedDownloadRequest(new[] { limited }, dest, Sha(payload), payload.Length));
		Assert.Equal(limited, res.SourceUrl);
		Assert.Equal(2, res.Attempts);
		Assert.Equal(2, server.LimitedCalls);
		Assert.Contains("429", res.LastError);
		Assert.Equal(payload, File.ReadAllBytes(dest));
	}
}
