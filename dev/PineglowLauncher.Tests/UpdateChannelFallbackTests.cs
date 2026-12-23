using System;
using System.Collections.Generic;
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
using Xunit.Abstractions;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// v1.6.5 t97：**GitHub Releases 回退**的回归测试。
///
/// 原始故障（用户实测，v1.6.3 客户端）：
///   「设置 → 更新 → 检查更新」永远显示「当前已是最新版本」，而 v1.6.4 已发布。
///   根因不在 GUI：
///     · 默认主源 <c>gitee.com/ztz1359/pineglow-launcher/raw/master/update.json</c> 实测停在 <c>1.5.3</c>；
///     · 对象存储上 v1.6.1–v1.6.4 全 404；
///     · 本地仓库根 update.json 甚至写着 <c>1.0.6</c>。
///   于是「远端清单版本 ≤ 本地版本」→ 判定无更新。
///
/// 本类覆盖：
///   ① 主源版本 ≤ 本地版本、GitHub 更高 → 采用 GitHub 版本（回退被调用且版本更高时采用）；
///   ② 主源版本更高 → 不回退（主源优先的旧契约不破）；
///   ③ 主源 404 / 坏 JSON，GitHub 也失败 → 标 <c>sourceUnreliable</c> 且**不抛异常**（静默降级）；
///   ④ 没有名字含 <c>.exe</c> 的资产 → 给发布页 URL；
///   ⑤ <c>/api/update/check</c> 把新增字段如实送到界面（字段名就是前端判据）。
///
/// 全部用可注入的假 HTTP（<see cref="HttpMessageHandler"/>），**不打真实外网**。
/// </summary>
[Collection("LocalApiService")]
public class UpdateChannelFallbackTests
{
	private readonly ITestOutputHelper _out;

	public UpdateChannelFallbackTests(ITestOutputHelper output)
	{
		_out = output;
	}

	private const string PrimaryUrl = "https://primary.example/update.json";
	private const string AssetName = "Pineglow-Launcher-win-x64-single-file.exe";
	private const string AssetUrl = "https://github.com/zhangtanze1359/Pineglow-Launcher/releases/download/v9.9.9/" + AssetName;

	/// <summary>GitHub API 的假响应：只按请求回固定JSON，从不触网。</summary>
	private sealed class GitHubFakeHandler : HttpMessageHandler
	{
		public readonly List<string> Requests = new();

		/// <summary>返回 (状态码, 响应体)。</summary>
		public Func<HttpRequestMessage, (int Status, string Body)> Respond = _ => (404, string.Empty);

		protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
		{
			lock (Requests) Requests.Add(request.RequestUri!.AbsoluteUri);
			// GitHub API 强制要求 User-Agent：缺了会 403，这里顺带钉住「请求确实带上了它」。
			Assert.NotNull(request.Headers.UserAgent.FirstOrDefault());
			(int status, string body) = Respond(request);
			return Task.FromResult(new HttpResponseMessage((HttpStatusCode)status)
			{
				Content = new StringContent(body, Encoding.UTF8, "application/json")
			});
		}
	}

	private static string ReleaseJson(string tag, string htmlUrl, params (string Name, string Url)[] assets)
	{
		return JsonSerializer.Serialize(new
		{
			tag_name = tag,
			html_url = htmlUrl,
			body = "GitHub 发布说明",
			assets = assets.Select(a => new { name = a.Name, browser_download_url = a.Url }).ToArray()
		});
	}

	private static UpdateManifest Manifest(string version)
	{
		return new UpdateManifest
		{
			Version = version,
			Url = "https://cdn.example/" + AssetName,
			FallbackUrl = string.Empty,
			Size = 53048626L,
			Sha256 = new string('d', 64),
			Notes = "旧清单说明",
			ReleaseNotesUrl = "https://example/release-notes"
		};
	}

	private static UpdateService.ManifestFetchResult FetchOk(UpdateManifest manifest, string primaryUrl = PrimaryUrl)
	{
		return new UpdateService.ManifestFetchResult(
			manifest,
			primaryUrl,
			false,
			new[] { new UpdateService.ManifestAttempt(primaryUrl, true, "OK") });
	}

	private static UpdateService.ManifestFetchResult FetchFailed(string reason)
	{
		return new UpdateService.ManifestFetchResult(
			null,
			string.Empty,
			true,
			new[] { new UpdateService.ManifestAttempt(PrimaryUrl, false, reason) });
	}

	[Fact]
	public async Task GitHubFallback_UsedWhenPrimaryVersionIsNotNewer()
	{
		const string tag = "v1.6.5";
		const string page = "https://github.com/zhangtanze1359/Pineglow-Launcher/releases/tag/v1.6.5";
		const string asset = "https://github.com/zhangtanze1359/Pineglow-Launcher/releases/download/v1.6.5/" + AssetName;
		using GitHubFakeHandler handler = new();
		handler.Respond = _ => (200, ReleaseJson(tag, page, (AssetName, asset)));
		using HttpClient http = new(handler);

		// 主源就是实测的 1.5.3，本地是 1.6.3 → 主源给不出「比本地新」的版本。
		UpdateService.UpdateChannelAssessment assess = await UpdateService.AssessChannelAsync(
			http, FetchOk(Manifest("1.5.3")), new[] { PrimaryUrl }, "1.6.3", CancellationToken.None);
		_out.WriteLine("[t97] fallback=" + assess.FallbackVersion + " latest=" + assess.LatestVersion + " unreliable=" + assess.SourceUnreliable);

		Assert.True(assess.UpdateAvailable, "GitHub 版本高于本地时必须判为有更新（这正是 v1.6.3 的故障点）");
		Assert.Equal("1.6.5", assess.LatestVersion);
		Assert.Equal("1.6.5", assess.FallbackVersion);
		Assert.Equal(asset, assess.FallbackUrl);
		Assert.Equal(page, assess.FallbackReleasePageUrl);
		Assert.Equal(asset, assess.DownloadUrl);
		// 主源本身可用（200 + 合规清单），只是落后 1 个 minor → 不满足「落后两个版本以上」。
		Assert.False(assess.SourceUnreliable);
		Assert.Single(handler.Requests);
		Assert.StartsWith("https://api.github.com/repos/zhangtanze1359/Pineglow-Launcher/releases/latest", handler.Requests[0]);
	}

	[Fact]
	public async Task GitHubFallback_NotUsedWhenPrimaryVersionIsHigher()
	{
		using GitHubFakeHandler handler = new();
		handler.Respond = _ => (200, ReleaseJson("v9.9.9", "https://github.example/page", (AssetName, AssetUrl)));
		using HttpClient http = new(handler);

		// 主源 9.10.0 > GitHub 9.9.9 → 主源优先，不得回退。
		UpdateManifest manifest = Manifest("9.10.0");
		UpdateService.UpdateChannelAssessment assess = await UpdateService.AssessChannelAsync(
			http, FetchOk(manifest), new[] { PrimaryUrl }, "1.6.3", CancellationToken.None);
		_out.WriteLine("[t97] primaryNewer latest=" + assess.LatestVersion);

		Assert.True(assess.UpdateAvailable);
		Assert.Equal("9.10.0", assess.LatestVersion);
		Assert.Equal(string.Empty, assess.FallbackVersion);
		Assert.Equal(string.Empty, assess.FallbackUrl);
		Assert.Equal(manifest.Url, assess.DownloadUrl);
		Assert.Equal("旧清单说明", assess.Notes);
		Assert.False(assess.SourceUnreliable);
	}

	[Fact]
	public async Task BrokenPrimary_MarksSourceUnreliableAndDoesNotThrow()
	{
		using GitHubFakeHandler handler = new();
		// GitHub 也坏（500）：回退必须静默降级，不能把「检查更新」变成异常。
		handler.Respond = _ => (500, "server exploded");
		using HttpClient http = new(handler);

		UpdateService.UpdateChannelAssessment assess = await UpdateService.AssessChannelAsync(
			http, FetchFailed("HTTP 404（清单不存在）"), new[] { PrimaryUrl }, "1.6.3", CancellationToken.None);
		_out.WriteLine("[t97] brokenPrimary reason=" + assess.SourceUnreliableReason);

		Assert.True(assess.SourceUnreliable, "主源 404 必须标 sourceUnreliable");
		Assert.Contains("404", assess.SourceUnreliableReason);
		Assert.False(assess.UpdateAvailable, "两个源都不可用时不得声称有更新");
		Assert.Equal(string.Empty, assess.LatestVersion);
		Assert.Equal(string.Empty, assess.FallbackVersion);
	}

	[Fact]
	public async Task BrokenPrimary_JsonGarbageOnGitHub_StillMarksSourceUnreliable()
	{
		using GitHubFakeHandler handler = new();
		handler.Respond = _ => (200, "not-json");
		using HttpClient http = new(handler);

		UpdateService.UpdateChannelAssessment assess = await UpdateService.AssessChannelAsync(
			http, FetchFailed("响应不是有效 JSON"), new[] { PrimaryUrl }, "1.6.3", CancellationToken.None);

		Assert.True(assess.SourceUnreliable);
		Assert.Contains("JSON", assess.SourceUnreliableReason);
		Assert.False(assess.UpdateAvailable);
	}

	[Fact]
	public async Task GitHubFallback_LaggingByTwoVersions_MarksSourceUnreliable()
	{
		using GitHubFakeHandler handler = new();
		handler.Respond = _ => (200, ReleaseJson("v1.8.0", "https://github.example/page", (AssetName, AssetUrl)));
		using HttpClient http = new(handler);

		// 主源 1.5.3 vs GitHub 1.8.0：同一大版本内 minor 差 3 → 落后两个版本以上。
		UpdateService.UpdateChannelAssessment assess = await UpdateService.AssessChannelAsync(
			http, FetchOk(Manifest("1.5.3")), new[] { PrimaryUrl }, "1.6.3", CancellationToken.None);

		Assert.True(assess.SourceUnreliable);
		Assert.Contains("落后", assess.SourceUnreliableReason);
		Assert.True(assess.UpdateAvailable);
		Assert.Equal("1.8.0", assess.FallbackVersion);

		// 同一 minor 内只差 patch 不算「落后两个版本」。
		Assert.False(UpdateService.IsManifestLaggingByTwoOrMore("1.8.0", "1.8.1"));
		Assert.False(UpdateService.IsManifestLaggingByTwoOrMore("1.8.3", "1.8.1"));
		Assert.True(UpdateService.IsManifestLaggingByTwoOrMore("1.5.3", "1.8.0"));
		Assert.True(UpdateService.IsManifestLaggingByTwoOrMore("1.9.9", "2.0.0"), "跨大版本必须算落后两个版本以上");
		Assert.False(UpdateService.IsManifestLaggingByTwoOrMore("nightly", "1.8.0"), "版本号解析不出整数段时不猜");
	}

	[Fact]
	public async Task GitHubRelease_WithoutExeAsset_UsesReleasePageUrl()
	{
		using GitHubFakeHandler handler = new();
		handler.Respond = _ => (200, ReleaseJson("v9.9.9", "https://github.example/page",
			("Pineglow-Launcher-source.zip", "https://github.example/source.zip")));
		using HttpClient http = new(handler);

		UpdateService.UpdateChannelAssessment assess = await UpdateService.AssessChannelAsync(
			http, FetchOk(Manifest("1.5.3")), new[] { PrimaryUrl }, "1.6.3", CancellationToken.None);

		Assert.Equal("https://github.example/page", assess.FallbackUrl);
		Assert.Equal("https://github.example/page", assess.DownloadUrl);

		// tag 规整：只有一个前导 v，且每段必须是整数。
		Assert.Equal("9.9.9", UpdateService.NormalizeReleaseTag("v9.9.9"));
		Assert.Equal("9.9.9", UpdateService.NormalizeReleaseTag("V9.9.9"));
		Assert.Null(UpdateService.NormalizeReleaseTag("nightly-2026"));
		Assert.Null(UpdateService.NormalizeReleaseTag(""));
	}

	/// <summary>
	/// 端到端接线：<c>/api/update/check</c> 必须把 t97 新增字段送到界面。
	/// 主源清单用测试缝提供（不打真实 Gitee），GitHub 用探测缝提供（不打真实 api.github.com）。
	/// </summary>
	[Fact]
	public async Task CheckUpdate_ResponseCarriesGitHubFallbackFields()
	{
		Func<string?, IReadOnlyList<string>>? originalChain = LocalApiService.UpdateUrlChainOverrideForTest;
		Func<IReadOnlyList<string>, CancellationToken, Task<UpdateService.ManifestFetchResult>>? originalFetch = LocalApiService.FetchManifestInvokerForTest;
		Func<HttpClient, CancellationToken, Task<UpdateService.GitHubReleaseInfo?>>? originalGitHub = UpdateService.GitHubReleaseFetcherForTest;
		string gameDir = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "pineglow-t97-" + Guid.NewGuid().ToString("N"));
		System.IO.Directory.CreateDirectory(gameDir);
		try
		{
			string primary = PrimaryUrl;
			LocalApiService.UpdateUrlChainOverrideForTest = _ => new[] { primary };
			// 主源 404（实测 Gitee 侧的真实形态之一）：链上唯一源失败。
			LocalApiService.FetchManifestInvokerForTest = (_, _) => Task.FromResult(FetchFailed("HTTP 404（清单不存在）"));

			UpdateService.GitHubReleaseInfo release = new UpdateService.GitHubReleaseInfo(
				"99.0.0",
				"v99.0.0",
				"https://github.com/zhangtanze1359/Pineglow-Launcher/releases/tag/v99.0.0",
				"https://github.com/zhangtanze1359/Pineglow-Launcher/releases/download/v99.0.0/" + AssetName,
				"GitHub 发布说明");

			await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(new AppConfig { GameDirectory = gameDir });
			// 夹具会把探测缝换成离线桩（保证其它路由用例不触网）；本用例显式改回受控结果。
			UpdateService.GitHubReleaseFetcherForTest = (_, _) => Task.FromResult<UpdateService.GitHubReleaseInfo?>(release);

			(int status, string body) = await h.SendAsync(HttpMethod.Get, "/api/update/check");
			_out.WriteLine("[t97][api] " + body);
			Assert.Equal(200, status);

			using JsonDocument doc = JsonDocument.Parse(body);
			JsonElement root = doc.RootElement;
			Assert.True(root.GetProperty("updateAvailable").GetBoolean(), "GitHub 有更高版本时必须报有更新");
			Assert.Equal("99.0.0", root.GetProperty("latestVersion").GetString());
			Assert.Equal("99.0.0", root.GetProperty("fallbackVersion").GetString());
			Assert.Contains("/v99.0.0/", root.GetProperty("fallbackUrl").GetString());
			Assert.Equal("https://github.com/zhangtanze1359/Pineglow-Launcher/releases/tag/v99.0.0",
				root.GetProperty("fallbackReleasePageUrl").GetString());
			Assert.True(root.GetProperty("sourceUnreliable").GetBoolean());
			Assert.Contains("404", root.GetProperty("sourceUnreliableReason").GetString());
			// 既有契约不破：失败原因与每源记录仍在。
			Assert.True(root.TryGetProperty("error", out JsonElement error));
			Assert.Contains("404", error.GetString());
			Assert.Equal(1, root.GetProperty("manifestSources").GetArrayLength());
		}
		finally
		{
			LocalApiService.UpdateUrlChainOverrideForTest = originalChain;
			LocalApiService.FetchManifestInvokerForTest = originalFetch;
			UpdateService.GitHubReleaseFetcherForTest = originalGitHub;
			try { System.IO.Directory.Delete(gameDir, true); } catch { }
		}
	}
}
