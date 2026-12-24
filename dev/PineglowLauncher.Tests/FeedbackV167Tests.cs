using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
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

/// <summary>
/// v1.6.7 用户反馈三项的回归：
/// 1) 设置重启回默认——状态映射不能丢翻译字段与 allowLaunchWithMissingAssets；
/// 2) 内容库只有 24 条且筛选后为空——上游分页/排序参数要真的发出去，加载器二次筛选不误杀未知标签；
/// 3) 资讯停在 2024-01——官方源切到 /v2/news.json，旧 schema 2 磁盘缓存不再顶替当前资讯。
/// </summary>
public class FeedbackV167Tests
{
	private sealed class RecordingHandler : HttpMessageHandler
	{
		private readonly Func<HttpRequestMessage, HttpResponseMessage> _respond;

		public RecordingHandler(Func<HttpRequestMessage, HttpResponseMessage> respond) => _respond = respond;

		public List<Uri> Requests { get; } = new();

		protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
		{
			Requests.Add(request.RequestUri!);
			return Task.FromResult(_respond(request));
		}
	}

	private static HttpResponseMessage JsonResponse(string json) =>
		new(HttpStatusCode.OK) { Content = new StringContent(json, Encoding.UTF8, "application/json") };

	private static HttpClient Client(RecordingHandler handler) => new(handler);

	[Fact]
	public async Task Modrinth_search_sends_offset_limit_and_sort_index()
	{
		var handler = new RecordingHandler(_ => JsonResponse("""{"hits":[]}"""));
		var service = new ModContentService(Client(handler));

		await service.SearchAsync(new ModSearchRequest
		{
			Source = ModSource.Modrinth,
			Query = "sodium",
			MinecraftVersion = "1.21.1",
			Loader = "Fabric",
			Limit = 24,
			Offset = 24,
			Sort = "downloads",
		});

		string url = Assert.Single(handler.Requests).AbsoluteUri;
		Assert.Contains("limit=24", url);
		Assert.Contains("offset=24", url);
		Assert.Contains("index=downloads", url);
		Assert.Contains("categories%3Afabric", url);
		Assert.Contains("versions%3A1.21.1", url);
	}

	[Fact]
	public async Task Modrinth_blank_browse_defaults_to_downloads_and_unknown_sort_falls_back()
	{
		var blankHandler = new RecordingHandler(_ => JsonResponse("""{"hits":[]}"""));
		await new ModContentService(Client(blankHandler)).SearchAsync(new ModSearchRequest
		{
			Source = ModSource.Modrinth,
			Query = string.Empty,
			Limit = 24,
			Offset = 0,
			Sort = "not-a-sort",
		});
		string blankUrl = Assert.Single(blankHandler.Requests).AbsoluteUri;
		Assert.Contains("offset=0", blankUrl);
		Assert.Contains("index=downloads", blankUrl);

		var keywordHandler = new RecordingHandler(_ => JsonResponse("""{"hits":[]}"""));
		await new ModContentService(Client(keywordHandler)).SearchAsync(new ModSearchRequest
		{
			Source = ModSource.Modrinth,
			Query = "sodium",
			Limit = 24,
			Sort = "not-a-sort",
		});
		Assert.Contains("index=relevance", Assert.Single(keywordHandler.Requests).AbsoluteUri);
	}

	[Fact]
	public async Task CurseForge_search_sends_index_page_size_and_sort_field()
	{
		var handler = new RecordingHandler(_ => JsonResponse("""{"data":[]}"""));
		var service = new ModContentService(Client(handler));

		await service.SearchAsync(new ModSearchRequest
		{
			Source = ModSource.CurseForge,
			Query = "sodium",
			Limit = 24,
			Offset = 48,
			Sort = "newest",
			CurseForgeApiKey = "test-key",
		});

		string url = Assert.Single(handler.Requests).AbsoluteUri;
		Assert.Contains("pageSize=24", url);
		Assert.Contains("index=48", url);
		Assert.Contains("sortField=11", url);
		Assert.Contains("searchFilter=sodium", url);
	}

	[Fact]
	public async Task Resource_and_modpack_search_pass_page_offset_and_sort()
	{
		var resourceHandler = new RecordingHandler(_ => JsonResponse("""{"hits":[]}"""));
		await new ResourceContentService(Client(resourceHandler)).SearchAsync(
			"faithful", "1.21.4", ResourceContentKind.ResourcePack, CancellationToken.None, 20, 24, "updated");
		string resourceUrl = Assert.Single(resourceHandler.Requests).AbsoluteUri;
		Assert.Contains("limit=24", resourceUrl);
		Assert.Contains("offset=20", resourceUrl);
		Assert.Contains("index=updated", resourceUrl);

		var packHandler = new RecordingHandler(_ => JsonResponse("""{"hits":[]}"""));
		await new ModrinthModpackService(Client(packHandler)).SearchAsync(
			string.Empty, "1.21.4", CancellationToken.None, 40, 24, "newest");
		string packUrl = Assert.Single(packHandler.Requests).AbsoluteUri;
		Assert.Contains("limit=24", packUrl);
		Assert.Contains("offset=40", packUrl);
		Assert.Contains("index=newest", packUrl);
		Assert.Contains("project_type%3Amodpack", packUrl);
	}

	[Fact]
	public async Task News_provider_requests_v2_feed_and_parses_current_entries()
	{
		const string feed = """
		{"version":1,"entries":[{"title":"Farm It","tag":"news","category":"Minecraft for Windows","date":"2026-12-17","text":"cozy farming","playPageImage":{"title":"cover","url":"/v2/images/FarmIt.png"},"readMoreLink":"https://www.minecraft.net/article/farm-it?OCID=Launcher","id":"abc123"}]}
		""";
		var handler = new RecordingHandler(_ => JsonResponse(feed));
		var provider = new LauncherContentNewsProvider(Client(handler));

		NewsProviderResult result = await provider.FetchAsync(null, null, CancellationToken.None);

		Assert.Null(result.ErrorKind);
		Assert.Equal("https://launchercontent.mojang.com/v2/news.json", Assert.Single(handler.Requests).AbsoluteUri);
		MinecraftNewsItem item = Assert.Single(result.Items!);
		Assert.Equal("Farm It", item.Title);
		Assert.Equal("2026-12-17", item.Date);
		Assert.Equal("https://launchercontent.mojang.com/v2/images/FarmIt.png", item.ImageUrl);
		Assert.Equal("https://www.minecraft.net/article/farm-it?OCID=Launcher", item.Link);
		Assert.True(NewsEndpointPolicy.IsAllowedFeedEndpoint(LauncherContentNewsProvider.DefaultEndpoint));
	}

	private sealed class StubNewsProvider : INewsProvider
	{
		private readonly Func<NewsProviderResult> _respond;

		public StubNewsProvider(Func<NewsProviderResult> respond) => _respond = respond;

		public string Name => "launchercontent.mojang.com";

		public Task<NewsProviderResult> FetchAsync(string? etag, string? lastModified, CancellationToken cancellationToken) =>
			Task.FromResult(_respond());
	}

	[Fact]
	public async Task News_service_ignores_old_schema_2_feed_cache_when_upstream_fails()
	{
		string dir = Path.Combine(Path.GetTempPath(), "pineglow-v167-news-" + Guid.NewGuid().ToString("N"));
		Directory.CreateDirectory(dir);
		try
		{
			string validatedAt = DateTimeOffset.UtcNow.ToString("O");
			string oldCache = $$"""
			{"schemaVersion":2,"source":"launchercontent.mojang.com","items":[{"id":"old","title":"Old 2024 news","date":"2024-01-16","text":"old"}],"validatedAt":"{{validatedAt}}"}
			""";
			await File.WriteAllTextAsync(Path.Combine(dir, "news-cache.json"), oldCache);
			var provider = new StubNewsProvider(() => new NewsProviderResult(null, false, null, null, 503, "http_server", "HTTP 503"));
			var service = new MinecraftNewsService(provider, cacheDirectory: dir);

			NewsFetchResult result = await service.FetchAsync();

			Assert.Equal(NewsContentState.Error, result.State);
			Assert.Empty(result.Items);
			Assert.NotEqual("Old 2024 news", result.Items.FirstOrDefault()?.Title);
		}
		finally
		{
			try { Directory.Delete(dir, recursive: true); } catch { }
		}
	}

	[Fact]
	public async Task News_service_writes_schema_3_cache_for_current_feed()
	{
		string dir = Path.Combine(Path.GetTempPath(), "pineglow-v167-news-" + Guid.NewGuid().ToString("N"));
		Directory.CreateDirectory(dir);
		try
		{
			var provider = new StubNewsProvider(() => new NewsProviderResult(
				new List<MinecraftNewsItem>
				{
					new() { Id = "new", Title = "Farm It", Date = "2026-12-17", Text = "current" },
				}, false, "etag", null, 200, null, null));
			var service = new MinecraftNewsService(provider, cacheDirectory: dir);

			NewsFetchResult result = await service.FetchAsync();

			Assert.Equal(NewsContentState.Live, result.State);
			using JsonDocument cache = JsonDocument.Parse(await File.ReadAllTextAsync(Path.Combine(dir, "news-cache.json")));
			Assert.Equal(MinecraftNewsService.CacheSchemaVersion, cache.RootElement.GetProperty("schemaVersion").GetInt32());
			Assert.Equal(3, MinecraftNewsService.CacheSchemaVersion);
			Assert.Equal("Farm It", cache.RootElement.GetProperty("items")[0].GetProperty("title").GetString());
		}
		finally
		{
			try { Directory.Delete(dir, recursive: true); } catch { }
		}
	}
}
