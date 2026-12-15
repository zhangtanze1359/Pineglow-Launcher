using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-85 .mrpack 导出：modrinth.index.json + overrides/；排除 .cache/.bobby/.voxy/.git；
/// zip 路径全部正斜杠且无穿越；导出产物可被 DetectModpackFormat 识别为 Modrinth。
/// </summary>
public sealed class MrpackExportTests : IDisposable
{
	private readonly string _root = Path.Combine(Path.GetTempPath(), "pg-mrpack-" + Guid.NewGuid().ToString("N").Substring(0, 8));

	public MrpackExportTests()
	{
		Directory.CreateDirectory(_root);
		Directory.CreateDirectory(Path.Combine(_root, "mods"));
		File.WriteAllText(Path.Combine(_root, "mods", "a.jar"), "jar-a");
		File.WriteAllText(Path.Combine(_root, "mods", "b.jar"), "jar-b");
		Directory.CreateDirectory(Path.Combine(_root, "config"));
		File.WriteAllText(Path.Combine(_root, "config", "cfg.json"), "{}");
		Directory.CreateDirectory(Path.Combine(_root, "saves", "world"));
		File.WriteAllText(Path.Combine(_root, "saves", "world", "level.dat"), "level");
		File.WriteAllText(Path.Combine(_root, "options.txt"), "fov:0.5\n");
		// 排除目录（任意层级）
		foreach (string excluded in new[] { ".cache", ".bobby", ".voxy", ".git" })
		{
			string dir = Path.Combine(_root, "mods", excluded);
			Directory.CreateDirectory(dir);
			File.WriteAllText(Path.Combine(dir, "skip.bin"), "should-not-export");
		}
		Directory.CreateDirectory(Path.Combine(_root, "saves", ".git", "objects"));
		File.WriteAllText(Path.Combine(_root, "saves", ".git", "objects", "pack"), "nope");
	}

	public void Dispose()
	{
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	private GameInstance NewFabricInstance() => new GameInstance
	{
		Id = "inst-mr",
		Name = "我的整合包",
		GameDirectory = _root,
		MinecraftVersion = "fabric-loader-0.16.9-1.21.1",
		BaseMinecraftVersion = "1.21.1",
		LoaderType = "Fabric",
		LoaderVersion = "0.16.9"
	};

	[Fact]
	public async Task Export_WritesIndexAndOverrides_ExcludingCacheDirs()
	{
		string outPath = Path.Combine(_root, "export.mrpack");
		var service = new InstancePackService(new HttpClient(), _root, _ => { });

		await service.ExportModrinthPackAsync(NewFabricInstance(), outPath);

		Assert.True(File.Exists(outPath));
		using ZipArchive zip = ZipFile.OpenRead(outPath);
		string[] names = zip.Entries.Select(e => e.FullName).ToArray();

		// modrinth.index.json 在根目录
		ZipArchiveEntry? index = zip.GetEntry("modrinth.index.json");
		Assert.NotNull(index);
		using (JsonDocument json = JsonDocument.Parse(index!.Open()))
		{
			JsonElement root = json.RootElement;
			Assert.Equal(1, root.GetProperty("formatVersion").GetInt32());
			Assert.Equal("minecraft", root.GetProperty("game").GetString());
			Assert.Equal("我的整合包", root.GetProperty("name").GetString());
			Assert.Equal(0, root.GetProperty("files").GetArrayLength());
			JsonElement deps = root.GetProperty("dependencies");
			Assert.Equal("1.21.1", deps.GetProperty("minecraft").GetString());
			Assert.Equal("0.16.9", deps.GetProperty("fabric-loader").GetString());
		}

		// overrides 内包含业务文件
		Assert.Contains("overrides/mods/a.jar", names);
		Assert.Contains("overrides/mods/b.jar", names);
		Assert.Contains("overrides/config/cfg.json", names);
		Assert.Contains("overrides/saves/world/level.dat", names);
		Assert.Contains("overrides/options.txt", names);

		// 排除 .cache/.bobby/.voxy/.git（任意层级）
		Assert.DoesNotContain(names, n => n.Contains("/.cache/") || n.Contains("/.bobby/") || n.Contains("/.voxy/") || n.Contains("/.git/"));
		Assert.DoesNotContain(names, n => n.EndsWith("skip.bin", StringComparison.OrdinalIgnoreCase));

		// zip 路径规则：正斜杠、无绝对路径、无 ..
		foreach (string name in names)
		{
			Assert.DoesNotContain('\\', name);
			Assert.False(name.StartsWith("/", StringComparison.Ordinal), name);
			Assert.DoesNotContain("..", name);
		}

		Assert.Equal(ModpackArchiveFormat.Modrinth, InstancePackService.DetectModpackFormat(outPath));
	}

	[Fact]
	public void BuildModrinthIndex_MapsLoaderDependencies()
	{
		var fabric = InstancePackService.BuildModrinthIndex(NewFabricInstance());
		var deps = (Dictionary<string, string>)fabric["dependencies"]!;
		Assert.Equal("1.21.1", deps["minecraft"]);
		Assert.Equal("0.16.9", deps["fabric-loader"]);

		var vanilla = InstancePackService.BuildModrinthIndex(new GameInstance { Name = "v", MinecraftVersion = "1.20.4", LoaderType = "Vanilla", LoaderVersion = "" });
		var vdeps = (Dictionary<string, string>)vanilla["dependencies"]!;
		Assert.Equal("1.20.4", vdeps["minecraft"]);
		Assert.False(vdeps.ContainsKey("fabric-loader"));
	}

	[Theory]
	[InlineData("mods/.cache/a.bin", true)]
	[InlineData("mods/.bobby/b.bin", true)]
	[InlineData("saves/x/.voxy/c.bin", true)]
	[InlineData("config/.git/hooks/x", true)]
	[InlineData("mods/foo.cache/keep.bin", false)]
	[InlineData("mods/a.jar", false)]
	public void IsMrpackExcludedRelativePath_MatchesAnySegment(string relative, bool expected)
	{
		Assert.Equal(expected, InstancePackService.IsMrpackExcludedRelativePath(relative));
	}

	[Fact]
	public async Task Export_EmptyInstance_DependenciesUseLoaderSpecificKeys()
	{
		var neoforge = new GameInstance
		{
			Id = "n", Name = "neo", GameDirectory = _root,
			MinecraftVersion = "neoforge-21.1.230", BaseMinecraftVersion = "1.21.1",
			LoaderType = "NeoForge", LoaderVersion = "21.1.230"
		};
		string outPath = Path.Combine(_root, "neo.mrpack");
		var service = new InstancePackService(new HttpClient(), _root, _ => { });
		await service.ExportModrinthPackAsync(neoforge, outPath);

		using ZipArchive zip = ZipFile.OpenRead(outPath);
		using JsonDocument json = JsonDocument.Parse(zip.GetEntry("modrinth.index.json")!.Open());
		Assert.Equal("21.1.230", json.RootElement.GetProperty("dependencies").GetProperty("neoforge").GetString());
	}
}

/// <summary>T-85 路由：GET /api/instances/{id}/export-mrpack 返回合法 mrpack 附件。</summary>
[Collection("LocalApiService")]
public sealed class MrpackExportRouteTests : IAsyncLifetime
{
	private const string InstanceId = "inst-mrpack";
	private LocalApiTestHarness _harness = null!;
	private string _root = string.Empty;

	public async Task InitializeAsync()
	{
		_root = Path.Combine(Path.GetTempPath(), "pg-mrpack-route-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(_root);
		Directory.CreateDirectory(Path.Combine(_root, "mods"));
		File.WriteAllText(Path.Combine(_root, "mods", "x.jar"), "jar");
		var config = new AppConfig
		{
			GameDirectory = _root,
			SelectedInstanceId = InstanceId,
			Instances = new List<GameInstance>
			{
				new() { Id = InstanceId, Name = "路由导出", GameDirectory = _root, LoaderType = "Fabric", LoaderVersion = "0.16.9", MinecraftVersion = "1.21.1" }
			}
		};
		_harness = await LocalApiTestHarness.StartAsync(config);
	}

	public async Task DisposeAsync()
	{
		await _harness.DisposeAsync();
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	[Fact]
	public async Task ExportMrpack_RouteReturnsValidZipAttachment()
	{
		using var req = new HttpRequestMessage(HttpMethod.Get, $"/api/instances/{InstanceId}/export-mrpack");
		req.Headers.Add("X-Pineglow-Token", _harness.SessionToken);
		using HttpResponseMessage resp = await _harness.Client.SendAsync(req);

		Assert.Equal(200, (int)resp.StatusCode);
		Assert.Contains(".mrpack", resp.Content.Headers.ContentDisposition?.FileNameStar ?? resp.Content.Headers.ContentDisposition?.FileName ?? "");
		byte[] bytes = await resp.Content.ReadAsByteArrayAsync();
		using var ms = new MemoryStream(bytes);
		using ZipArchive zip = new ZipArchive(ms, ZipArchiveMode.Read);
		Assert.NotNull(zip.GetEntry("modrinth.index.json"));
		Assert.NotNull(zip.GetEntry("overrides/mods/x.jar"));
	}

	[Fact]
	public async Task ExportMrpack_UnknownInstance_Returns404()
	{
		var (status, body) = await _harness.SendAsync(HttpMethod.Get, "/api/instances/missing-id/export-mrpack");
		Assert.Equal(404, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.Equal("instance_not_found", json.RootElement.GetProperty("code").GetString());
	}
}
