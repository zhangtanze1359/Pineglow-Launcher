using System;
using System.Collections.Generic;
using System.Linq;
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
/// T-73 纯逻辑：可用性分类（与前端 classifyLoaderEntries 对齐）、单源失败隔离、
/// TTL 缓存、Stable 标签判定、OptiFine 官方页解析（含正式/预览区分）。
/// </summary>
public sealed class LoaderAvailabilityServiceTests
{
	private static LoaderVersionEntry Entry(string version, bool stable) =>
		new LoaderVersionEntry { Version = version, Stable = stable };

	[Fact]
	public void Classify_FirstStable_IsAvailable()
	{
		var item = LoaderAvailabilityService.Classify(new List<LoaderVersionEntry>
		{
			Entry("0.17.0-beta.1", false),
			Entry("0.16.0", true),
			Entry("0.15.0", true)
		});

		Assert.Equal("available", item.Status);
		Assert.Equal("0.16.0", item.LatestBuild);
		Assert.True(item.Stable);
		Assert.Equal(3, item.BuildCount);
	}

	[Fact]
	public void Classify_PreviewOnly_IsPreview_AndStableFlaggedPreviewBuildIsNotAvailable()
	{
		// 条目自称 Stable=true 但构建号带 -beta：前端同款口径下不算 available
		var preview = LoaderAvailabilityService.Classify(new List<LoaderVersionEntry>
		{
			Entry("52.0.0-beta.2", true)
		});
		Assert.Equal("preview", preview.Status);
		Assert.Equal("52.0.0-beta.2", preview.LatestBuild);
		Assert.False(preview.Stable);

		var empty = LoaderAvailabilityService.Classify(new List<LoaderVersionEntry>());
		Assert.Equal("unavailable", empty.Status);
		Assert.Equal(0, empty.BuildCount);
	}

	[Fact]
	public async Task GetAsync_SourceFailure_IsIsolatedAsError_AndNotCached()
	{
		int calls = 0;
		var service = new LoaderAvailabilityService((kind, ver, ct) =>
		{
			Interlocked.Increment(ref calls);
			if (kind == ModLoaderKind.Forge) throw new InvalidOperationException("upstream down");
			return Task.FromResult(new List<LoaderVersionEntry> { Entry("1.0", true) });
		});

		LoaderAvailabilityService.Item forge = await service.GetAsync(ModLoaderKind.Forge, "1.21.1");
		LoaderAvailabilityService.Item fabric = await service.GetAsync(ModLoaderKind.Fabric, "1.21.1");

		Assert.Equal("error", forge.Status);
		Assert.Contains("upstream down", forge.Reason);
		Assert.Equal("available", fabric.Status);

		// error 不进缓存：再次请求仍会重试上游
		await service.GetAsync(ModLoaderKind.Forge, "1.21.1");
		Assert.Equal(3, calls);
	}

	[Fact]
	public async Task GetAsync_CachesWithinTtl_AndRefetchesAfterExpiry()
	{
		int calls = 0;
		DateTimeOffset now = DateTimeOffset.UtcNow;
		var service = new LoaderAvailabilityService(
			(kind, ver, ct) =>
			{
				Interlocked.Increment(ref calls);
				return Task.FromResult(new List<LoaderVersionEntry> { Entry("1.0", true) });
			},
			clock: () => now,
			ttl: TimeSpan.FromMinutes(4));

		await service.GetAsync(ModLoaderKind.Fabric, "1.21.1");
		await service.GetAsync(ModLoaderKind.Fabric, "1.21.1");
		Assert.Equal(1, calls);

		now = now.AddMinutes(5);
		await service.GetAsync(ModLoaderKind.Fabric, "1.21.1");
		Assert.Equal(2, calls);

		// 另一个版本是另一个缓存键
		await service.GetAsync(ModLoaderKind.Fabric, "1.20.4");
		Assert.Equal(3, calls);
	}

	[Theory]
	[InlineData("52.0.16", true)]
	[InlineData("21.1.230", true)]
	[InlineData("0.16.14", true)]
	[InlineData("47.2.0-beta.1", false)]
	[InlineData("52.0.0-alpha.3", false)]
	[InlineData("21.1.0-rc2", false)]
	[InlineData("1.0-pre1", false)]
	[InlineData("25w03a-snapshot", false)]
	[InlineData("", false)]
	public void IsStableLoaderLabel_MatchesPreviewTags(string label, bool expected)
	{
		Assert.Equal(expected, InstallerLoaderService.IsStableLoaderLabel(label));
	}

	private const string OptiFineFixtureHtml = """
		<html><body>
		<h2>Minecraft 1.21.2</h2>
		<table class='downloadTable mainTable'>
		  <tr class='downloadLine downloadLineMain'>
		    <td class='colFile'>OptiFine HD U K9</td>
		  </tr>
		</table>
		<h2>Minecraft 1.21.1</h2>
		<table class='downloadTable mainTable'>
		  <tr class='downloadLine downloadLineMain'>
		    <td class='colFile'>OptiFine HD U J1</td>
		    <td class='colDownload'><a href="download?f=OptiFine_1.21.1_HD_U_J1.jar">Download</a></td>
		  </tr>
		</table>
		<a class="spoilerLink" href="javascript:showSpoiler('preview1','link1')">+ Preview versions</a>
		<div id="preview1" style='visibility:hidden'>
		  <table class='downloadTable'>
		    <tr class='downloadLine downloadLinePreview'>
		      <td class='colFile'>OptiFine HD U J1 pre9</td>
		    </tr>
		    <tr class='downloadLine downloadLinePreview'>
		      <td class='colFile'>OptiFine HD U J2 pre1</td>
		    </tr>
		  </table>
		</div>
		<h2>Minecraft 1.21</h2>
		<table class='downloadTable mainTable'>
		  <tr class='downloadLine downloadLineMain'>
		    <td class='colFile'>OptiFine HD U J1</td>
		  </tr>
		</table>
		</body></html>
		""";

	[Fact]
	public void OptiFineParse_ExtractsSectionWithFormalAndPreview()
	{
		List<LoaderVersionEntry> entries = OptiFineService.ParseDownloadsPage(OptiFineFixtureHtml, "1.21.1");

		Assert.Equal(3, entries.Count);
		Assert.Equal("HD_U_J1", entries[0].Version);
		Assert.True(entries[0].Stable);
		Assert.Equal("HD_U_J1_pre9", entries[1].Version);
		Assert.False(entries[1].Stable);
		Assert.Equal("HD_U_J2_pre1", entries[2].Version);
		Assert.False(entries[2].Stable);
	}

	[Fact]
	public void OptiFineParse_UnknownVersion_IsEmpty()
	{
		Assert.Empty(OptiFineService.ParseDownloadsPage(OptiFineFixtureHtml, "1.20.1"));
	}

	private sealed class StubHandler : HttpMessageHandler
	{
		private readonly string _html;
		public StubHandler(string html) => _html = html;
		protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
		{
			Assert.Equal("https://optifine.net/downloads", request.RequestUri!.ToString());
			return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
			{
				Content = new StringContent(_html)
			});
		}
	}

	[Fact]
	public async Task OptiFineFetch_UsesOfficialPageOnly()
	{
		using var http = new HttpClient(new StubHandler(OptiFineFixtureHtml));
		var service = new OptiFineService(http);
		List<LoaderVersionEntry> entries = await service.GetVersionEntriesAsync("1.21.1");
		Assert.Equal(3, entries.Count);
		Assert.True(entries[0].Stable);
	}
}

/// <summary>
/// T-73 路由契约：五键集合、单源失败隔离、缓存命中、缺参数 400。
/// 上游用假 fetcher 注入默认 host 的域注册表，不打真实网络。
/// </summary>
[Collection("LocalApiService")]
public sealed class LoaderAvailabilityRouteTests : IAsyncLifetime
{
	private LocalApiTestHarness _harness = null!;
	private int _forgeCalls;
	private int _fabricCalls;

	public async Task InitializeAsync()
	{
		_harness = await LocalApiTestHarness.StartAsync(new AppConfig());
		LocalApiService.DomainsForTest.LoaderAvailability = new LoaderAvailabilityService((kind, ver, ct) =>
		{
			switch (kind)
			{
				case ModLoaderKind.Fabric:
					Interlocked.Increment(ref _fabricCalls);
					return Task.FromResult(new List<LoaderVersionEntry>
					{
						new() { Version = "0.17.0-beta.1", Stable = false },
						new() { Version = "0.16.14", Stable = true }
					});
				case ModLoaderKind.Forge:
					Interlocked.Increment(ref _forgeCalls);
					throw new InvalidOperationException("forge upstream down");
				case ModLoaderKind.NeoForge:
					return Task.FromResult(new List<LoaderVersionEntry>
					{
						new() { Version = "21.1.230-beta", Stable = false }
					});
				case ModLoaderKind.Quilt:
					return Task.FromResult(new List<LoaderVersionEntry>());
				case ModLoaderKind.OptiFine:
					return Task.FromResult(new List<LoaderVersionEntry>
					{
						new() { Version = "HD_U_J1", Stable = true }
					});
				default:
					return Task.FromResult(new List<LoaderVersionEntry>());
			}
		});
	}

	public async Task DisposeAsync()
	{
		LocalApiService.DomainsForTest.LoaderAvailability = null;
		await _harness.DisposeAsync();
	}

	[Fact]
	public async Task Availability_ReturnsFiveKeysWithIsolatedFailure()
	{
		var (status, body) = await _harness.SendAsync(HttpMethod.Get, "/api/loaders/availability?minecraftVersion=1.21.1");

		Assert.Equal(200, status);
		using JsonDocument json = JsonDocument.Parse(body);
		JsonElement root = json.RootElement;
		Assert.True(root.GetProperty("ok").GetBoolean());
		Assert.Equal("1.21.1", root.GetProperty("minecraftVersion").GetString());
		Assert.False(string.IsNullOrWhiteSpace(root.GetProperty("checkedAt").GetString()));

		JsonElement loaders = root.GetProperty("loaders");
		string[] keys = loaders.EnumerateObject().Select(p => p.Name).OrderBy(k => k, StringComparer.Ordinal).ToArray();
		Assert.Equal(new[] { "fabric", "forge", "neoforge", "optifine", "quilt" }, keys);

		JsonElement fabric = loaders.GetProperty("fabric");
		Assert.Equal("available", fabric.GetProperty("status").GetString());
		Assert.Equal("0.16.14", fabric.GetProperty("latestBuild").GetString());
		Assert.True(fabric.GetProperty("stable").GetBoolean());
		Assert.Equal(2, fabric.GetProperty("buildCount").GetInt32());

		JsonElement forge = loaders.GetProperty("forge");
		Assert.Equal("error", forge.GetProperty("status").GetString());
		Assert.Contains("forge upstream down", forge.GetProperty("reason").GetString());

		Assert.Equal("preview", loaders.GetProperty("neoforge").GetProperty("status").GetString());
		Assert.Equal("unavailable", loaders.GetProperty("quilt").GetProperty("status").GetString());
		Assert.Equal("available", loaders.GetProperty("optifine").GetProperty("status").GetString());
		Assert.Equal("HD_U_J1", loaders.GetProperty("optifine").GetProperty("latestBuild").GetString());
	}

	[Fact]
	public async Task Availability_SecondCallHitsCache_ForSuccessfulSourcesOnly()
	{
		await _harness.SendAsync(HttpMethod.Get, "/api/loaders/availability?minecraftVersion=1.21.1");
		int fabricAfterFirst = _fabricCalls;
		int forgeAfterFirst = _forgeCalls;

		await _harness.SendAsync(HttpMethod.Get, "/api/loaders/availability?minecraftVersion=1.21.1");

		Assert.Equal(fabricAfterFirst, _fabricCalls); // 成功源命中缓存
		Assert.Equal(forgeAfterFirst + 1, _forgeCalls); // 失败源不缓存，重试
	}

	[Fact]
	public async Task Availability_MissingVersion_Returns400()
	{
		var (status, _) = await _harness.SendAsync(HttpMethod.Get, "/api/loaders/availability");
		Assert.Equal(400, status);
	}
}
