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
/// T-84 Legacy Fabric：官方 legacyfabric meta 与 Fabric 同为 v2 三段形态；
/// 验证端点指向 meta.legacyfabric.net、版本列表命名、profile id 规则与安装落盘。
/// </summary>
public sealed class LegacyFabricServiceTests : IDisposable
{
	private readonly string root = Path.Combine(Path.GetTempPath(), "pg-legacyfabric-" + Guid.NewGuid().ToString("N").Substring(0, 8));
	private readonly List<string> _requests = new List<string>();

	public LegacyFabricServiceTests() => Directory.CreateDirectory(root);

	public void Dispose()
	{
		try { if (Directory.Exists(root)) Directory.Delete(root, true); } catch { }
	}

	private sealed class Handler : HttpMessageHandler
	{
		private readonly Action<string> _record;
		public Handler(Action<string> record) => _record = record;
		protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
		{
			string url = request.RequestUri!.ToString();
			_record(url);
			if (url.EndsWith("/v2/versions/game", StringComparison.Ordinal))
			{
				return Ok("[{\"version\":\"1.8.9\",\"stable\":true},{\"version\":\"1.12.2\",\"stable\":true}]");
			}
			if (url.EndsWith("/v2/versions/loader/1.8.9", StringComparison.Ordinal))
			{
				return Ok("[{\"loader\":{\"version\":\"0.16.10\",\"stable\":true}},{\"loader\":{\"version\":\"0.16.10-beta.1\",\"stable\":false}}]");
			}
			if (url.EndsWith("/profile/json", StringComparison.Ordinal))
			{
				// profile id 由 meta 给出（fabric-loader-<loader>-<mc>）；安装目录名沿用，不改写
				return Ok("{\"id\":\"fabric-loader-0.16.10-1.8.9\",\"inheritsFrom\":\"1.8.9\",\"mainClass\":\"net.fabricmc.loader.impl.launch.knot.KnotClient\",\"libraries\":[]}");
			}
			return Task.FromResult(new HttpResponseMessage(HttpStatusCode.NotFound) { Content = new StringContent("no route") });
		}

		private static Task<HttpResponseMessage> Ok(string json) =>
			Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(json, Encoding.UTF8, "application/json") });
	}

	private (LegacyFabricService Service, HttpClient Client) Create()
	{
		var http = new HttpClient(new Handler(url => _requests.Add(url)));
		return (new LegacyFabricService(http, root, new MinecraftDownloader(http, _ => { }), _ => { }), http);
	}

	[Fact]
	public async Task VersionList_UsesLegacyFabricMeta_AndKeepsNakedVersionNaming()
	{
		var (service, _) = Create();

		List<LoaderVersionEntry> entries = await service.GetLoaderVersionEntriesAsync("1.8.9");

		Assert.Equal(2, entries.Count);
		Assert.Equal("0.16.10", entries[0].Version); // 裸版本号，无前缀
		Assert.True(entries[0].Stable);
		Assert.Equal("0.16.10-beta.1", entries[1].Version);
		Assert.False(entries[1].Stable);
		Assert.All(_requests, u => Assert.StartsWith("https://meta.legacyfabric.net/v2/versions/loader/1.8.9", u));
	}

	[Fact]
	public async Task GameVersions_HitLegacyFabricGameEndpoint()
	{
		var (service, _) = Create();

		List<LoaderGameVersion> versions = await service.GetLoaderGameVersionsAsync();

		Assert.Equal(new[] { "1.8.9", "1.12.2" }, versions.Select(v => v.Version).ToArray());
		Assert.EndsWith("https://meta.legacyfabric.net/v2/versions/game", _requests[0]);
	}

	[Fact]
	public async Task ProfileJson_FetchesFromLegacyFabricMeta_AndKeepsMetaProvidedId()
	{
		var (service, _) = Create();

		using JsonDocument profile = await service.GetFabricProfileJsonAsync("1.8.9", "0.16.10");

		Assert.Equal("fabric-loader-0.16.10-1.8.9", JsonUtil.GetString(profile.RootElement, "id"));
		Assert.Equal("1.8.9", JsonUtil.GetString(profile.RootElement, "inheritsFrom"));
		Assert.EndsWith("https://meta.legacyfabric.net/v2/versions/loader/1.8.9/0.16.10/profile/json", _requests[0]);
	}

	[Fact]
	public async Task InstallProfile_WritesMetaIdVersionJson_WithLegacyFabricKind()
	{
		// EnsureVanillaInstalledAsync 只检查原版版本 JSON 是否存在 → 先放一个最小 1.8.9 JSON
		string versionDir = Path.Combine(root, "versions", "1.8.9");
		Directory.CreateDirectory(versionDir);
		File.WriteAllText(Path.Combine(versionDir, "1.8.9.json"), "{\"id\":\"1.8.9\"}");
		var (service, _) = Create();
		var instance = new GameInstance { Id = "lf", Name = "lf", GameDirectory = root, MinecraftVersion = "1.8.9" };

		InstalledLoaderProfile profile = await service.InstallFabricProfileAsync(instance, "1.8.9", "0.16.10", new Progress<string>());

		Assert.Equal("fabric-loader-0.16.10-1.8.9", profile.VersionId);
		Assert.Equal(ModLoaderKind.LegacyFabric, profile.LoaderKind);
		Assert.Equal("0.16.10", profile.LoaderVersion);
		Assert.True(File.Exists(Path.Combine(root, "versions", "fabric-loader-0.16.10-1.8.9", "fabric-loader-0.16.10-1.8.9.json")));
	}

	[Fact]
	public void ModLoaderInfo_ParsesLegacyFabricSpellings()
	{
		foreach (string value in new[] { "LegacyFabric", "legacyfabric", "legacy-fabric", "legacy_fabric" })
		{
			Assert.True(ModLoaderInfo.TryParse(value, out ModLoaderKind kind), value);
			Assert.Equal(ModLoaderKind.LegacyFabric, kind);
		}
		Assert.Equal("LegacyFabric", ModLoaderInfo.DisplayName(ModLoaderKind.LegacyFabric));
		Assert.Contains(ModLoaderKind.LegacyFabric, ModLoaderInfo.SupportedKinds);
	}
}
