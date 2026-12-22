using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Threading.Tasks;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// #19 / O3：静态资源服务的压缩与缓存验证头。
/// 验证 gzip/Brotli 协商（Vary: Accept-Encoding、解压后与磁盘逐字节一致）、ETag/Last-Modified→304、
/// 非入口 no-cache 复验、index.html 保持 no-store 且会话 token 注入仍生效。
/// </summary>
[Collection("LocalApiService")]
public class UiStaticResponseTests
{
	private static int FreeLoopbackPort()
	{
		var listener = new TcpListener(IPAddress.Loopback, 0);
		listener.Start();
		int port = ((IPEndPoint)listener.LocalEndpoint).Port;
		listener.Stop();
		return port;
	}

	private static string UiFile(string relative)
	{
		return Path.Combine(AppContext.BaseDirectory, "UI", relative.Replace('/', Path.DirectorySeparatorChar));
	}

	private static byte[] Decompress(byte[] body, string encoding)
	{
		using var input = new MemoryStream(body);
		using Stream decompressor = encoding == "br"
			? new BrotliStream(input, CompressionMode.Decompress)
			: new GZipStream(input, CompressionMode.Decompress);
		using var output = new MemoryStream();
		decompressor.CopyTo(output);
		return output.ToArray();
	}

	[Fact]
	public async Task StaticJs_CompressNegotiation_MatchesDisk_AndVariesByAcceptEncoding()
	{
		TestIsolationRoots.InstallCurrent(includeConfigStore: true);
		int port = FreeLoopbackPort();
		LocalApiService.Start(port);
		try
		{
			byte[] disk = File.ReadAllBytes(UiFile("js/i18n.js"));
			using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };
			foreach (string encoding in new[] { "br", "gzip" })
			{
				using var request = new HttpRequestMessage(HttpMethod.Get, $"http://127.0.0.1:{port}/js/i18n.js");
				request.Headers.AcceptEncoding.Add(new StringWithQualityHeaderValue(encoding));
				using HttpResponseMessage response = await http.SendAsync(request);
				Assert.Equal(HttpStatusCode.OK, response.StatusCode);
				Assert.Contains(encoding, response.Content.Headers.ContentEncoding);

				byte[] body = await response.Content.ReadAsByteArrayAsync();
				Assert.True(body.Length < disk.Length, $"{encoding} 响应应小于源文件");
				Assert.Equal(disk, Decompress(body, encoding));
				Assert.Contains("Accept-Encoding", response.Headers.Vary);
				Assert.Contains("no-cache", string.Join(",", response.Headers.CacheControl.ToString()));
				Assert.True(response.Headers.ETag != null, "静态资源必须带 ETag");
				Assert.True(response.Content.Headers.LastModified != null, "静态资源必须带 Last-Modified");
			}

			using var plain = new HttpRequestMessage(HttpMethod.Get, $"http://127.0.0.1:{port}/js/i18n.js");
			using HttpResponseMessage plainResponse = await http.SendAsync(plain);
			Assert.Equal(HttpStatusCode.OK, plainResponse.StatusCode);
			Assert.Empty(plainResponse.Content.Headers.ContentEncoding);
			Assert.Contains("Accept-Encoding", plainResponse.Headers.Vary);
			Assert.Equal(disk, await plainResponse.Content.ReadAsByteArrayAsync());
		}
		finally
		{
			LocalApiService.Stop();
		}
	}

	[Fact]
	public async Task StaticJs_ConditionalRequests_Return304_ForEtagAndLastModified()
	{
		TestIsolationRoots.InstallCurrent(includeConfigStore: true);
		int port = FreeLoopbackPort();
		LocalApiService.Start(port);
		try
		{
			using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };
			// t37：原探针 /css/visual-overlay.css 随 t34 退役 v1 四层 CSS 后已不存在（404），
			// 改用 v2 实际加载的静态 JS，继续验证 ETag/Last-Modified 条件请求 304 行为。
			const string probe = "v2/v2-shell.js";
			using var firstRequest = new HttpRequestMessage(HttpMethod.Get, $"http://127.0.0.1:{port}/{probe}");
			firstRequest.Headers.AcceptEncoding.Add(new StringWithQualityHeaderValue("gzip"));
			using HttpResponseMessage first = await http.SendAsync(firstRequest);
			Assert.Equal(HttpStatusCode.OK, first.StatusCode);
			string? etag = first.Headers.ETag?.ToString();
			DateTimeOffset? lastModified = first.Content.Headers.LastModified;
			Assert.NotNull(etag);
			Assert.NotNull(lastModified);

			using var byEtag = new HttpRequestMessage(HttpMethod.Get, $"http://127.0.0.1:{port}/{probe}");
			byEtag.Headers.AcceptEncoding.Add(new StringWithQualityHeaderValue("gzip"));
			byEtag.Headers.TryAddWithoutValidation("If-None-Match", etag);
			using HttpResponseMessage notModified = await http.SendAsync(byEtag);
			Assert.Equal(HttpStatusCode.NotModified, notModified.StatusCode);
			Assert.Empty(await notModified.Content.ReadAsByteArrayAsync());

			using var byDate = new HttpRequestMessage(HttpMethod.Get, $"http://127.0.0.1:{port}/{probe}");
			byDate.Headers.IfModifiedSince = lastModified;
			using HttpResponseMessage dateNotModified = await http.SendAsync(byDate);
			Assert.Equal(HttpStatusCode.NotModified, dateNotModified.StatusCode);
		}
		finally
		{
			LocalApiService.Stop();
		}
	}

	[Fact]
	public async Task IndexHtml_IsNoStore_AndStillInjectsSessionToken()
	{
		TestIsolationRoots.InstallCurrent(includeConfigStore: true);
		int port = FreeLoopbackPort();
		LocalApiService.Start(port);
		try
		{
			using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };
			using HttpResponseMessage response = await http.GetAsync($"http://127.0.0.1:{port}/");
			Assert.Equal(HttpStatusCode.OK, response.StatusCode);
			string cacheControl = string.Join(",", response.Headers.CacheControl.ToString());
			Assert.Contains("no-store", cacheControl);
			Assert.True(response.Headers.ETag == null, "index.html 不应带可缓存 ETag");
			string html = await response.Content.ReadAsStringAsync();
			Assert.DoesNotContain("__PINEGLOW_SESSION_TOKEN__", html, StringComparison.Ordinal);
			Assert.Contains(LocalApiService.SessionTokenForTests, html, StringComparison.Ordinal);
			Assert.Contains("Pineglow", html, StringComparison.Ordinal);

			using var head = new HttpRequestMessage(HttpMethod.Head, $"http://127.0.0.1:{port}/js/i18n.js");
			using HttpResponseMessage headResponse = await http.SendAsync(head);
			Assert.Equal(HttpStatusCode.OK, headResponse.StatusCode);
			Assert.Empty(await headResponse.Content.ReadAsByteArrayAsync());
		}
		finally
		{
			LocalApiService.Stop();
		}
	}
}
