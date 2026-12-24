using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>W2-2 第三阶段附加：真实回环 HTTP（HttpListener）验证 ResumableHttpDownloader 的 Range/If-Range 与 200 重下语义。</summary>
public class ResumableHttpDownloaderLoopbackTests : IDisposable
{
	private readonly string _dir = Path.Combine(Path.GetTempPath(), "pineglow-w22-http-" + Guid.NewGuid().ToString("N"));
	public ResumableHttpDownloaderLoopbackTests() { Directory.CreateDirectory(_dir); }
	public void Dispose() { try { Directory.Delete(_dir, true); } catch { } }

	private sealed class LoopServer : IDisposable
	{
		private readonly HttpListener _listener = new();
		private readonly CancellationTokenSource _cts = new();
		public readonly Task Worker;
		public readonly int Port;
		public volatile string? SeenRange;
		public volatile string? SeenIfRange;
		public int Requests;

		public LoopServer(byte[] payload, bool honorRange)
		{
			var probe = new TcpListener(IPAddress.Loopback, 0);
			probe.Start();
			Port = ((IPEndPoint)probe.LocalEndpoint).Port;
			probe.Stop();
			_listener.Prefixes.Add($"http://127.0.0.1:{Port}/");
			_listener.Start();
			Worker = Task.Run(async () =>
			{
				while (!_cts.IsCancellationRequested)
				{
					HttpListenerContext ctx;
					try { ctx = await _listener.GetContextAsync(); } catch { break; }
					Interlocked.Increment(ref Requests);
					string? range = ctx.Request.Headers["Range"];
					SeenRange = range;
					SeenIfRange = ctx.Request.Headers["If-Range"];
					if (honorRange && range != null && range.StartsWith("bytes=", StringComparison.Ordinal))
					{
						int start = int.Parse(range.Substring("bytes=".Length).TrimEnd('-'));
						ctx.Response.StatusCode = 206;
						ctx.Response.Headers["ETag"] = "\"v1\"";
						ctx.Response.Headers["Content-Range"] = $"bytes {start}-{payload.Length - 1}/{payload.Length}";
						ctx.Response.Headers["Accept-Ranges"] = "bytes";
						ctx.Response.ContentLength64 = payload.Length - start;
						await ctx.Response.OutputStream.WriteAsync(payload.AsMemory(start));
					}
					else
					{
						ctx.Response.StatusCode = 200;
						ctx.Response.Headers["ETag"] = "\"v1\"";
						ctx.Response.ContentLength64 = payload.Length;
						await ctx.Response.OutputStream.WriteAsync(payload);
					}
					ctx.Response.Close();
				}
			});
		}

		public void Dispose()
		{
			_cts.Cancel();
			try { _listener.Stop(); _listener.Close(); } catch { }
			try { Worker.Wait(2000); } catch { }
			_cts.Dispose();
		}
	}

	private static string Sha(byte[] b) => Convert.ToHexString(SHA256.HashData(b)).ToLowerInvariant();

	[Fact]
	public async Task RealLoopback_206RangeResume_AppendsRemainderAndPublishesVerifiedFile()
	{
		byte[] payload = new byte[64 * 1024];
		for (int i = 0; i < payload.Length; i++) payload[i] = (byte)(i % 251);
		using var server = new LoopServer(payload, honorRange: true);
		string dest = Path.Combine(_dir, "resume.bin");
		string part = dest + ".part";
		File.WriteAllBytes(part, payload.AsSpan(0, 10000).ToArray());
		using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };
		var req = new ResumableDownloadRequest($"http://127.0.0.1:{server.Port}/file.bin", dest, Sha(payload), payload.Length, "\"v1\"");
		ResumableDownloadResult res = await ResumableHttpDownloader.DownloadAsync(http, req);
		Assert.True(res.Resumed);
		Assert.False(res.AlreadyComplete);
		Assert.Equal(1, res.Attempts);
		Assert.Equal(1, server.Requests);
		Assert.Equal("bytes=10000-", server.SeenRange);
		Assert.Equal("\"v1\"", server.SeenIfRange);
		Assert.Equal(payload.Length, res.Bytes);
		Assert.Equal(payload, File.ReadAllBytes(dest));
		Assert.False(File.Exists(part));
	}

	[Fact]
	public async Task RealLoopback_ServerIgnoresRangeReturns200_FullDownloadReplacesPartialWithoutAppending()
	{
		byte[] payload = Encoding.UTF8.GetBytes(new string('Q', 4096));
		using var server = new LoopServer(payload, honorRange: false);
		string dest = Path.Combine(_dir, "restart.bin");
		string part = dest + ".part";
		File.WriteAllBytes(part, Enumerable.Repeat((byte)'X', 500).ToArray());
		using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };
		var req = new ResumableDownloadRequest($"http://127.0.0.1:{server.Port}/file.bin", dest, Sha(payload), payload.Length, "\"v1\"");
		ResumableDownloadResult res = await ResumableHttpDownloader.DownloadAsync(http, req);
		Assert.False(res.Resumed);
		Assert.False(res.AlreadyComplete);
		Assert.Equal(1, res.Attempts);
		Assert.Equal("bytes=500-", server.SeenRange);
		Assert.Equal(payload.Length, res.Bytes); // 4KB，不是 500B 旧内容 + 4KB = 4596B
		Assert.Equal(payload, File.ReadAllBytes(dest));
		Assert.False(File.Exists(part));
	}
}
