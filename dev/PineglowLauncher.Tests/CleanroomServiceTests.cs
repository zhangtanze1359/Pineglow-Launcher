using System;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-83 Cleanroom：官方 Maven 版本列表 + 安装器 URL 与 Forge 同构（installer.jar），
/// 仅支持 MC 1.12.2；非 1.12.2 列表为空、安装路径诚实拒绝。
/// </summary>
[Collection("LocalApiService")]
public sealed class CleanroomServiceTests : IDisposable
{
	private readonly string root = Path.Combine(Path.GetTempPath(), "pg-cleanroom-" + Guid.NewGuid().ToString("N").Substring(0, 8));

	private sealed class MetadataHandler : HttpMessageHandler
	{
		public string? LastUrl { get; private set; }
		protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, System.Threading.CancellationToken token)
		{
			LastUrl = request.RequestUri!.ToString();
			return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
			{
				Content = new StringContent("<metadata><versioning><versions><version>0.7.20-alpha</version><version>0.4.0</version></versions></versioning></metadata>")
			});
		}
	}

	[Fact]
	public async Task VersionList_UsesOfficialMaven_WithForgeStyleInstallerUrl()
	{
		using var http = new HttpClient(new MetadataHandler());
		var downloader = new MinecraftDownloader(http, _ => { });
		var service = new CleanroomService(http, root, downloader, _ => { });

		var entries = await service.GetLoaderVersionEntriesAsync("1.12.2");

		Assert.Equal(2, entries.Count);
		Assert.Equal("0.7.20-alpha", entries[0].Version);
		Assert.False(entries[0].Stable); // -alpha 不算稳定
		Assert.Equal("https://repo.cleanroommc.com/releases/com/cleanroommc/cleanroom/0.7.20-alpha/cleanroom-0.7.20-alpha-installer.jar", entries[0].DownloadUrl);
		Assert.Equal("0.4.0", entries[1].Version);
		Assert.True(entries[1].Stable);
	}

	[Fact]
	public async Task VersionList_OtherMinecraftVersion_IsEmpty()
	{
		using var http = new HttpClient(new MetadataHandler());
		var service = new CleanroomService(http, root, new MinecraftDownloader(http, _ => { }), _ => { });

		Assert.Empty(await service.GetLoaderVersionEntriesAsync("1.21.1"));
		Assert.Empty(await service.GetLoaderVersionEntriesAsync("1.20.4"));
	}

	[Fact]
	public void ModLoaderInfo_ParsesCleanroom()
	{
		Assert.True(ModLoaderInfo.TryParse("cleanroom", out ModLoaderKind kind));
		Assert.Equal(ModLoaderKind.Cleanroom, kind);
		Assert.Equal("Cleanroom", ModLoaderInfo.DisplayName(kind));
		Assert.Contains(ModLoaderKind.Cleanroom, ModLoaderInfo.SupportedKinds);
	}

	[Fact]
	public async Task InstallRoute_Non1122Instance_IsRejectedHonestly()
	{
		Directory.CreateDirectory(root);
		string mcDir = Path.Combine(root, "versions", "1.21.1");
		Directory.CreateDirectory(mcDir);
		File.WriteAllText(Path.Combine(mcDir, "1.21.1.json"), "{\"id\":\"1.21.1\"}");
		var instance = new GameInstance { Id = "cr-inst", Name = "cleanroom test", GameDirectory = root, LoaderType = "Vanilla", MinecraftVersion = "1.21.1" };
		var config = new AppConfig { GameDirectory = root, SelectedInstanceId = instance.Id, Instances = new System.Collections.Generic.List<GameInstance> { instance } };
		await using var harness = await LocalApiTestHarness.StartAsync(config);

		var (status, body) = await harness.SendAsync(HttpMethod.Post, "/api/instances/cr-inst/install-loader",
			new { loaderType = "cleanroom", loaderVersion = "0.7.20-alpha" });

		Assert.Equal(400, status);
		Assert.Contains("Cleanroom", body);
		Assert.Contains("1.12.2", body);
	}

	public void Dispose()
	{
		try { if (Directory.Exists(root)) Directory.Delete(root, true); } catch { }
	}
}
