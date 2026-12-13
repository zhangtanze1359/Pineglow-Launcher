using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-59：新闻磁盘缓存与下载源键按 host 隔离（设计见 docs/design/host-storage-isolation-t59.md）。
///
///   1. 两个 host 的新闻缓存目录不同；A 写入的图片 B 读不到（miss 后走自己的 transport）；
///   2. 未配置 NewsCache 时回退 <c>&lt;配置目录&gt;/cache</c>，与改动前逐字一致；
///   3. 两个 host 配置不同的 DownloadSource 时，<c>/api/sources</c> 的 selected 各读自己的；
///   4. <see cref="MirrorHelper.CurrentSourceFor"/> 按显式键解析（Rewrite 按 host 取值），
///      静态 SelectedKey 仍兼容非请求路径。
/// </summary>
[Collection("LocalApiService")]
public sealed class HostStorageIsolationTests : IAsyncLifetime
{
	private const string OfficialImage = "https://launchercontent.mojang.com/images/t59-cover.png";
	private static readonly IPAddress PublicIp = IPAddress.Parse("93.184.216.34");

	private readonly List<string> _tempDirs = new List<string>();
	private readonly List<LocalApiHost> _hosts = new List<LocalApiHost>();
	private LocalApiHost _hostA = null!;
	private LocalApiHost _hostB = null!;
	private int _portA;
	private int _portB;
	private string _newsRootA = string.Empty;
	private string _newsRootB = string.Empty;

	public async Task InitializeAsync()
	{
		_newsRootA = TempDir("news-a");
		_newsRootB = TempDir("news-b");
		_hostA = NewHost(rootTag: "a", newsRoot: _newsRootA, downloadSource: "bmclapi");
		_hostB = NewHost(rootTag: "b", newsRoot: _newsRootB, downloadSource: "official");
		_portA = await StartHostAsync(_hostA);
		_portB = await StartHostAsync(_hostB);
	}

	public async Task DisposeAsync()
	{
		foreach (LocalApiHost host in _hosts)
		{
			try { if (host.IsRunning) host.Stop(); } catch { }
		}
		await Task.CompletedTask;
		foreach (string dir in _tempDirs)
		{
			try { if (Directory.Exists(dir)) Directory.Delete(dir, true); } catch { }
		}
	}

	private string TempDir(string tag)
	{
		string path = Path.Combine(Path.GetTempPath(), "pg-t59-" + tag + "-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(path);
		_tempDirs.Add(path);
		return path;
	}

	private LocalApiHost NewHost(string rootTag, string newsRoot, string downloadSource)
	{
		string root = TempDir("root-" + rootTag);
		var config = new AppConfig
		{
			GameDirectory = root,
			DownloadSource = downloadSource,
			SelectedInstanceId = "shared-instance",
			Instances = new List<GameInstance>
			{
				new GameInstance { Id = "shared-instance", Name = "共享实例", GameDirectory = root, LoaderType = "Vanilla" }
			}
		};
		var roots = new StorageRoots(
			TempDir("rec-" + rootTag),
			TempDir("bis-" + rootTag),
			TempDir("dia-" + rootTag),
			TempDir("themes-" + rootTag),
			newsRoot);
		var deps = new HostDependencies(new RouteTestMemoryConfigStore(config), roots, new OutboundHttp());
		var host = new LocalApiHost(deps);
		_hosts.Add(host);
		return host;
	}

	private static async Task<int> StartHostAsync(LocalApiHost host)
	{
		string lastError = string.Empty;
		for (int attempt = 1; attempt <= 12; attempt++)
		{
			int port = await TestPortAllocator.AcquireAsync();
			try
			{
				LocalApiService.StartHostForTest(host, port);
				if (host.IsRunning && host.Port == port) return port;
			}
			catch (HttpListenerException ex)
			{
				lastError = ex.Message;
			}
			if (host.IsRunning) host.Stop();
			await Task.Delay(25 * attempt);
		}
		throw new InvalidOperationException("无法启动测试 host：" + lastError);
	}

	private static async Task<(int Status, string Body)> GetAsync(int port, string path)
	{
		using var client = new HttpClient { BaseAddress = new Uri($"http://127.0.0.1:{port}/"), Timeout = TimeSpan.FromSeconds(30) };
		using var req = new HttpRequestMessage(HttpMethod.Get, path);
		req.Headers.Add("X-Pineglow-Token", LocalApiService.SessionTokenForTests);
		using HttpResponseMessage resp = await client.SendAsync(req);
		return ((int)resp.StatusCode, await resp.Content.ReadAsStringAsync());
	}

	/// <summary>真实可解码 PNG（FetchImageAsync 会做 full decode 校验，光头部不够）。</summary>
	private static byte[] PngBytes()
	{
		using var bitmap = new SkiaSharp.SKBitmap(8, 8);
		using var canvas = new SkiaSharp.SKCanvas(bitmap);
		canvas.Clear(SkiaSharp.SKColors.CornflowerBlue);
		using var image = SkiaSharp.SKImage.FromBitmap(bitmap);
		using var data = image.Encode(SkiaSharp.SKEncodedImageFormat.Png, 90);
		return data!.ToArray();
	}

	[Fact]
	public void NewsCache_TwoHosts_DirectoriesAndDefaults()
	{
		MinecraftNewsService newsA = _hostA.GetNewsService();
		MinecraftNewsService newsB = _hostB.GetNewsService();
		Assert.Equal(_newsRootA, newsA.TestCacheDirectory);
		Assert.Equal(_newsRootB, newsB.TestCacheDirectory);
		Assert.NotEqual(newsA.TestCacheDirectory, newsB.TestCacheDirectory);

		NewsImageProxyService imagesA = _hostA.GetNewsImages(() => false);
		NewsImageProxyService imagesB = _hostB.GetNewsImages(() => false);
		Assert.Equal(Path.Combine(_newsRootA, "news-images"), imagesA.CacheDirectoryForTest);
		Assert.Equal(Path.Combine(_newsRootB, "news-images"), imagesB.CacheDirectoryForTest);

		// 同一 host 重复取服务返回同一实例（惰性构造不重建）
		Assert.Same(newsA, _hostA.GetNewsService());
		Assert.Same(imagesA, _hostA.GetNewsImages(() => false));
	}

	[Fact]
	public async Task NewsImageCache_AWrites_BMisses()
	{
		string dirA = _hostA.GetNewsImages(() => false).CacheDirectoryForTest;
		string dirB = _hostB.GetNewsImages(() => false).CacheDirectoryForTest;
		byte[] png = PngBytes();
		int callsA = 0;
		int callsB = 0;

		var proxyA = new NewsImageProxyService(
			cacheDirectory: dirA,
			dnsResolver: (_, _) => Task.FromResult(new[] { PublicIp }),
			transport: (_, _, _) =>
			{
				Interlocked.Increment(ref callsA);
				return Task.FromResult(new NewsImageResponse(200, null, "image/png", png.LongLength, _ => Task.FromResult(png)));
			});
		var proxyB = new NewsImageProxyService(
			cacheDirectory: dirB,
			dnsResolver: (_, _) => Task.FromResult(new[] { PublicIp }),
			transport: (_, _, _) =>
			{
				Interlocked.Increment(ref callsB);
				return Task.FromResult(new NewsImageResponse(200, null, "image/png", png.LongLength, _ => Task.FromResult(png)));
			});

		string? idA = proxyA.RegisterImageUrl(OfficialImage);
		string? idB = proxyB.RegisterImageUrl(OfficialImage);
		Assert.NotNull(idA);
		Assert.NotNull(idB);

		byte[] first = await proxyA.FetchImageAsync(idA, CancellationToken.None);
		Assert.Equal(png, first);
		Assert.Equal(1, callsA);

		// A 第二次命中磁盘缓存，不再走 transport
		byte[] second = await proxyA.FetchImageAsync(idA, CancellationToken.None);
		Assert.Equal(png, second);
		Assert.Equal(1, callsA);

		// B 没有 A 的缓存文件：必须走自己的 transport（miss）
		byte[] fromB = await proxyB.FetchImageAsync(idB, CancellationToken.None);
		Assert.Equal(png, fromB);
		Assert.Equal(1, callsB);
	}

	[Fact]
	public void NewsCache_Unconfigured_FallsBackToLegacyConfigCachePath()
	{
		var roots = new StorageRoots(
			TempDir("rec-default"), TempDir("bis-default"), TempDir("dia-default"));
		var deps = new HostDependencies(new RouteTestMemoryConfigStore(new AppConfig()), roots, new OutboundHttp());
		var host = new LocalApiHost(deps);
		_hosts.Add(host);

		string expected = Path.Combine(PlatformPaths.GetConfigDirectory(), "cache");
		Assert.Equal(expected, host.ResolveNewsCacheRoot());
		Assert.Equal(expected, host.GetNewsService().TestCacheDirectory);
		Assert.Equal(Path.Combine(expected, "news-images"), host.GetNewsImages(() => false).CacheDirectoryForTest);
		Assert.Equal(expected, StorageRoots.Production().NewsCache);
	}

	[Fact]
	public async Task Sources_SelectedKey_IsPerHost()
	{
		(int statusA, string bodyA) = await GetAsync(_portA, "/api/sources");
		(int statusB, string bodyB) = await GetAsync(_portB, "/api/sources");

		Assert.Equal(200, statusA);
		Assert.Equal(200, statusB);
		using (JsonDocument jsonA = JsonDocument.Parse(bodyA))
		{
			Assert.Equal("bmclapi", jsonA.RootElement.GetProperty("selected").GetString());
		}
		using (JsonDocument jsonB = JsonDocument.Parse(bodyB))
		{
			Assert.Equal("official", jsonB.RootElement.GetProperty("selected").GetString());
		}
		Assert.Equal("bmclapi", _hostA.Domains.DownloadSourceKey);
		Assert.Equal("official", _hostB.Domains.DownloadSourceKey);

		// 静态兼容：最后被服务的 host 同步了静态值（本测试里 B 最后）
		Assert.Equal("official", MirrorHelper.SelectedKey);
	}

	[Fact]
	public void CurrentSourceFor_ResolvesPerExplicitKeyAndFallsBackToStatic()
	{
		string previous = MirrorHelper.SelectedKey;
		try
		{
			MirrorHelper.SelectedKey = "official";
			Assert.False(MirrorHelper.CurrentSourceFor("official").Enabled);
			Assert.Equal("https://piston-meta.mojang.com/x.json",
				MirrorHelper.Rewrite("https://piston-meta.mojang.com/x.json", MirrorHelper.CurrentSourceFor("official")));

			Assert.True(MirrorHelper.CurrentSourceFor("bmclapi").Enabled);
			string rewritten = MirrorHelper.Rewrite("https://piston-meta.mojang.com/x.json", MirrorHelper.CurrentSourceFor("bmclapi"));
			Assert.Contains("bmclapi2.bangbang93.com", rewritten);

			// null 键回退静态
			MirrorHelper.SelectedKey = "bmclapi";
			Assert.True(MirrorHelper.CurrentSourceFor(null).Enabled);
		}
		finally
		{
			MirrorHelper.SelectedKey = previous;
		}
	}
}
