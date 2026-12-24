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

/// <summary>W2-2 第二阶段：真实 ResumableHttpDownloader 执行器（内存桩 HttpClient，不触网）+ 临时落盘。</summary>
public class ResumableHttpDownloaderTests : IDisposable
{
	private readonly string _dir = Path.Combine(Path.GetTempPath(), "pineglow-w22-" + Guid.NewGuid().ToString("N"));
	public ResumableHttpDownloaderTests() { Directory.CreateDirectory(_dir); }
	public void Dispose() { try { Directory.Delete(_dir, true); } catch { } }

	private sealed class Stub(HttpMessageHandler inner, Func<HttpRequestMessage, int, HttpResponseMessage> respond) : DelegatingHandler(inner)
	{
		public int Calls;
		protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
			=> Task.FromResult(respond(request, ++Calls));
	}

	private static string Sha(byte[] b) => Convert.ToHexString(SHA256.HashData(b)).ToLowerInvariant();
	private static byte[] Full => Encoding.UTF8.GetBytes("0123456789ABCDEF");
	private string Part => Path.Combine(_dir, "file.bin.part");
	private string Dest => Path.Combine(_dir, "file.bin");

	private static HttpResponseMessage Resp(HttpStatusCode code, byte[] body, (long from, long to, long total)? range = null, string? etag = null)
	{
		var r = new HttpResponseMessage(code) { Content = new ByteArrayContent(body) };
		if (range.HasValue) r.Content.Headers.ContentRange = new ContentRangeHeaderValue(range.Value.from, range.Value.to, range.Value.total);
		if (etag != null) r.Headers.ETag = new EntityTagHeaderValue(etag);
		return r;
	}

	[Fact]
	public async Task Resume_Appends206FromExistingBytes_WithRangeAndIfRange_ThenPublishes()
	{
		byte[] full = Full;
		File.WriteAllBytes(Part, full[..6]);
		string? seenRange = null, seenIfRange = null;
		var stub = new Stub(new HttpClientHandler(), (req, call) =>
		{
			seenRange = req.Headers.TryGetValues("Range", out var rv) ? rv.Single() : null;
			seenIfRange = req.Headers.TryGetValues("If-Range", out var iv) ? iv.Single() : null;
			return Resp(HttpStatusCode.PartialContent, full[6..], (6, 15, 16), "\"v1\"");
		});
		using var http = new HttpClient(stub);
		var req = new ResumableDownloadRequest("https://cdn.example/file.bin", Dest, Sha(full), full.Length, "\"v1\"");
		ResumableDownloadResult res = await ResumableHttpDownloader.DownloadAsync(http, req);
		Assert.True(res.Resumed);
		Assert.False(res.AlreadyComplete);
		Assert.Equal(1, res.Attempts);
		Assert.Equal(16, res.Bytes);
		Assert.Equal("bytes=6-", seenRange);
		Assert.Equal("\"v1\"", seenIfRange);
		Assert.Equal(full, File.ReadAllBytes(Dest));
		Assert.False(File.Exists(Part));
	}

	[Fact]
	public async Task ServerIgnoringRange_Returns200_IsRestartedFromZero_NotAppended()
	{
		byte[] full = Full;
		File.WriteAllBytes(Part, full[..6]);
		var stub = new Stub(new HttpClientHandler(), (_, _) => Resp(HttpStatusCode.OK, full));
		using var http = new HttpClient(stub);
		var req = new ResumableDownloadRequest("https://cdn.example/file.bin", Dest, Sha(full), full.Length);
		ResumableDownloadResult res = await ResumableHttpDownloader.DownloadAsync(http, req);
		Assert.False(res.Resumed);
		Assert.Equal(16, res.Bytes);
		Assert.Equal(full, File.ReadAllBytes(Dest)); // 不是 6+16=22 字节的坏拼接
	}

	[Fact]
	public async Task Range416_WithTotalEqualToPartSize_IsAlreadyComplete_AndPublishesPart()
	{
		byte[] full = Full;
		File.WriteAllBytes(Part, full);
		var stub = new Stub(new HttpClientHandler(), (_, _) => Resp(HttpStatusCode.RequestedRangeNotSatisfiable, Array.Empty<byte>(), (0, 0, 16)));
		using var http = new HttpClient(stub);
		var req = new ResumableDownloadRequest("https://cdn.example/file.bin", Dest, Sha(full), full.Length);
		ResumableDownloadResult res = await ResumableHttpDownloader.DownloadAsync(http, req);
		Assert.True(res.AlreadyComplete);
		Assert.True(res.Resumed);
		Assert.Equal(full, File.ReadAllBytes(Dest));
		Assert.False(File.Exists(Part));
	}

	[Fact]
	public async Task TooManyRequests_RetriesUsingRetryAfter_ThenSucceeds()
	{
		byte[] full = Full;
		var stub = new Stub(new HttpClientHandler(), (_, call) =>
		{
			if (call == 1)
			{
				var limited = Resp((HttpStatusCode)429, Encoding.UTF8.GetBytes("slow down"));
				limited.Headers.RetryAfter = new RetryConditionHeaderValue(TimeSpan.Zero);
				return limited;
			}
			return Resp(HttpStatusCode.OK, full);
		});
		using var http = new HttpClient(stub);
		var req = new ResumableDownloadRequest("https://cdn.example/file.bin", Dest, Sha(full), full.Length);
		ResumableDownloadResult res = await ResumableHttpDownloader.DownloadAsync(http, req);
		Assert.Equal(2, res.Attempts);
		Assert.Equal(2, stub.Calls);
		Assert.Equal(full, File.ReadAllBytes(Dest));
	}

	[Fact]
	public async Task HashMismatch_DeletesPart_DoesNotPublishBadContent()
	{
		byte[] full = Full;
		File.WriteAllBytes(Part, new byte[16]);
		var stub = new Stub(new HttpClientHandler(), (req, _) =>
		{
			// 服务端忽略 Range，返回完整但内容错误的数据（哈希不符）；206 才用 partial，这里返回 200 触发从头。
			return Resp(HttpStatusCode.OK, full);
		});
		using var http = new HttpClient(stub);
		var req = new ResumableDownloadRequest("https://cdn.example/file.bin", Dest, new string('a', 64), full.Length);
		InvalidOperationException ex = await Assert.ThrowsAsync<InvalidOperationException>(() => ResumableHttpDownloader.DownloadAsync(http, req));
		Assert.Contains("校验失败", ex.Message);
		Assert.False(File.Exists(Dest));
		Assert.False(File.Exists(Part)); // 坏块不能留作下次续传的基底
	}
}
