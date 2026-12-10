using System.IO.Compression;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-24：本地 Mod 导入。走真实 HTTP 路由和真实文件系统，不依赖下载网络。
/// 覆盖：合法 jar 落盘、非法结构拒绝、完全重复跳过、同名不同内容不覆盖、文件名穿越拒绝。
/// </summary>
[Collection("LocalApiService")]
public sealed class LocalModImportTests
{
	private static readonly string Root = Path.Combine(Path.GetTempPath(), "pineglow-local-mod-" + Guid.NewGuid().ToString("N"));

	private static GameInstance NewInstance()
	{
		Directory.CreateDirectory(Root);
		return new GameInstance
		{
			Id = "local-mod",
			Name = "local-mod",
			GameDirectory = Root,
			MinecraftVersion = "1.21.1",
		};
	}

	private static byte[] BuildJar(string metadataName = "fabric.mod.json", string metadata = "{\"id\":\"local-test\"}")
	{
		using MemoryStream ms = new();
		using (ZipArchive zip = new(ms, ZipArchiveMode.Create, leaveOpen: true))
		{
			ZipArchiveEntry meta = zip.CreateEntry(metadataName);
			using (Stream writer = meta.Open())
			{
				writer.Write(Encoding.UTF8.GetBytes(metadata));
			}
			ZipArchiveEntry readme = zip.CreateEntry("README.txt");
			using (Stream writer = readme.Open())
			{
				writer.Write(Encoding.UTF8.GetBytes("local mod fixture"));
			}
		}
		return ms.ToArray();
	}

	private static byte[] BuildJarWithEntryName(string entryName)
	{
		using MemoryStream ms = new();
		using (ZipArchive zip = new(ms, ZipArchiveMode.Create, leaveOpen: true))
		{
			ZipArchiveEntry meta = zip.CreateEntry("fabric.mod.json");
			using (Stream writer = meta.Open())
			{
				writer.Write(Encoding.UTF8.GetBytes("{\"id\":\"path-test\"}"));
			}
			ZipArchiveEntry evil = zip.CreateEntry(entryName);
			using (Stream writer = evil.Open())
			{
				writer.Write(Encoding.UTF8.GetBytes("evil"));
			}
		}
		return ms.ToArray();
	}

	private static byte[] BuildJarWithBomb()
	{
		using MemoryStream ms = new();
		using (ZipArchive zip = new(ms, ZipArchiveMode.Create, leaveOpen: true))
		{
			ZipArchiveEntry meta = zip.CreateEntry("fabric.mod.json");
			using (Stream writer = meta.Open())
			{
				writer.Write(Encoding.UTF8.GetBytes("{\"id\":\"bomb\"}"));
			}
			ZipArchiveEntry bomb = zip.CreateEntry("assets/bomb.bin", CompressionLevel.Fastest);
			using (Stream writer = bomb.Open())
			{
				byte[] zeros = new byte[17 * 1024 * 1024];
				writer.Write(zeros);
			}
		}
		return ms.ToArray();
	}

	private static async Task<(int Status, string Body)> ImportAsync(
		LocalApiTestHarness harness, string fileName, byte[] bytes)
	{
		return await harness.SendAsync(HttpMethod.Post, "/api/instances/local-mod/mods/import", new
		{
			fileName,
			base64 = Convert.ToBase64String(bytes),
		});
	}

	[Fact]
	public async Task Import_ValidJar_LandsInModsDirectory()
	{
		Directory.CreateDirectory(Root);
		try
		{
			GameInstance instance = NewInstance();
			AppConfig config = new() { GameDirectory = Root, Instances = new() { instance }, SelectedInstanceId = instance.Id };
			await using LocalApiTestHarness harness = await LocalApiTestHarness.StartAsync(config);

			byte[] jar = BuildJar();
			var (status, body) = await ImportAsync(harness, "local-test.jar", jar);

			Assert.Equal(200, status);
			using JsonDocument json = JsonDocument.Parse(body);
			Assert.True(json.RootElement.GetProperty("ok").GetBoolean());
			Assert.False(json.RootElement.GetProperty("duplicate").GetBoolean());
			Assert.Equal("local-test.jar", json.RootElement.GetProperty("fileName").GetString());
			string target = Path.Combine(Root, "mods", "local-test.jar");
			Assert.True(File.Exists(target));
			Assert.Equal(jar, File.ReadAllBytes(target));
			Assert.Empty(Directory.EnumerateFiles(Path.Combine(Root, "mods"), "*.import"));
		}
		finally
		{
			try { Directory.Delete(Root, recursive: true); } catch { }
		}
	}

	[Fact]
	public async Task Import_InvalidJar_Rejected_WithoutWritingAnything()
	{
		Directory.CreateDirectory(Root);
		try
		{
			GameInstance instance = NewInstance();
			AppConfig config = new() { GameDirectory = Root, Instances = new() { instance }, SelectedInstanceId = instance.Id };
			await using LocalApiTestHarness harness = await LocalApiTestHarness.StartAsync(config);

			var (status, body) = await ImportAsync(harness, "broken.jar", Encoding.UTF8.GetBytes("not a zip"));

			Assert.NotEqual(200, status);
			Assert.Contains("jar", body, StringComparison.OrdinalIgnoreCase);
			Assert.False(Directory.Exists(Path.Combine(Root, "mods")) && Directory.EnumerateFiles(Path.Combine(Root, "mods")).Any());
		}
		finally
		{
			try { Directory.Delete(Root, recursive: true); } catch { }
		}
	}

	[Fact]
	public async Task Import_ZipWithoutModMetadata_Rejected()
	{
		Directory.CreateDirectory(Root);
		try
		{
			GameInstance instance = NewInstance();
			AppConfig config = new() { GameDirectory = Root, Instances = new() { instance }, SelectedInstanceId = instance.Id };
			await using LocalApiTestHarness harness = await LocalApiTestHarness.StartAsync(config);

			byte[] jar = BuildJar("README.txt", "not a mod");
			var (status, body) = await ImportAsync(harness, "not-a-mod.jar", jar);

			Assert.NotEqual(200, status);
			using JsonDocument json = JsonDocument.Parse(body);
			Assert.Contains("元数据", json.RootElement.GetProperty("error").GetString());
			Assert.False(Directory.Exists(Path.Combine(Root, "mods")) && Directory.EnumerateFiles(Path.Combine(Root, "mods")).Any());
		}
		finally
		{
			try { Directory.Delete(Root, recursive: true); } catch { }
		}
	}

	[Fact]
	public async Task Import_SameBytesTwice_IsDeduplicated()
	{
		Directory.CreateDirectory(Root);
		try
		{
			GameInstance instance = NewInstance();
			AppConfig config = new() { GameDirectory = Root, Instances = new() { instance }, SelectedInstanceId = instance.Id };
			await using LocalApiTestHarness harness = await LocalApiTestHarness.StartAsync(config);

			byte[] jar = BuildJar();
			var (firstStatus, _) = await ImportAsync(harness, "same.jar", jar);
			var (secondStatus, secondBody) = await ImportAsync(harness, "same.jar", jar);

			Assert.Equal(200, firstStatus);
			Assert.Equal(200, secondStatus);
			using JsonDocument json = JsonDocument.Parse(secondBody);
			Assert.True(json.RootElement.GetProperty("duplicate").GetBoolean());
			Assert.Single(Directory.EnumerateFiles(Path.Combine(Root, "mods"), "*.jar"));
		}
		finally
		{
			try { Directory.Delete(Root, recursive: true); } catch { }
		}
	}

	[Fact]
	public async Task Import_SameNameDifferentBytes_DoesNotOverwriteExisting()
	{
		Directory.CreateDirectory(Root);
		try
		{
			GameInstance instance = NewInstance();
			AppConfig config = new() { GameDirectory = Root, Instances = new() { instance }, SelectedInstanceId = instance.Id };
			await using LocalApiTestHarness harness = await LocalApiTestHarness.StartAsync(config);

			byte[] first = BuildJar("fabric.mod.json", "{\"id\":\"one\"}");
			byte[] second = BuildJar("fabric.mod.json", "{\"id\":\"two\"}");
			var (firstStatus, _) = await ImportAsync(harness, "collision.jar", first);
			var (secondStatus, secondBody) = await ImportAsync(harness, "collision.jar", second);

			Assert.Equal(200, firstStatus);
			Assert.Equal(200, secondStatus);
			using JsonDocument json = JsonDocument.Parse(secondBody);
			Assert.False(json.RootElement.GetProperty("duplicate").GetBoolean());
			Assert.Equal("collision (1).jar", json.RootElement.GetProperty("fileName").GetString());
			Assert.Equal(first, File.ReadAllBytes(Path.Combine(Root, "mods", "collision.jar")));
			Assert.Equal(second, File.ReadAllBytes(Path.Combine(Root, "mods", "collision (1).jar")));
		}
		finally
		{
			try { Directory.Delete(Root, recursive: true); } catch { }
		}
	}

	[Fact]
	public async Task Import_ZipBombEntry_Rejected()
	{
		Directory.CreateDirectory(Root);
		try
		{
			GameInstance instance = NewInstance();
			AppConfig config = new() { GameDirectory = Root, Instances = new() { instance }, SelectedInstanceId = instance.Id };
			await using LocalApiTestHarness harness = await LocalApiTestHarness.StartAsync(config);

			var (status, body) = await ImportAsync(harness, "bomb.jar", BuildJarWithBomb());

			Assert.NotEqual(200, status);
			using JsonDocument json = JsonDocument.Parse(body);
			Assert.Contains("压缩炸弹", json.RootElement.GetProperty("error").GetString());
			Assert.False(Directory.Exists(Path.Combine(Root, "mods")) && Directory.EnumerateFiles(Path.Combine(Root, "mods")).Any());
		}
		finally
		{
			try { Directory.Delete(Root, recursive: true); } catch { }
		}
	}

	[Theory]
	[InlineData("../evil.txt")]
	[InlineData("/evil.txt")]
	public async Task Import_JarEntryWithIllegalPath_Rejected(string entryName)
	{
		Directory.CreateDirectory(Root);
		try
		{
			GameInstance instance = NewInstance();
			AppConfig config = new() { GameDirectory = Root, Instances = new() { instance }, SelectedInstanceId = instance.Id };
			await using LocalApiTestHarness harness = await LocalApiTestHarness.StartAsync(config);

			var (status, body) = await ImportAsync(harness, "path-entry.jar", BuildJarWithEntryName(entryName));

			Assert.NotEqual(200, status);
			using JsonDocument json = JsonDocument.Parse(body);
			Assert.Contains("非法路径", json.RootElement.GetProperty("error").GetString());
			Assert.False(Directory.Exists(Path.Combine(Root, "mods")) && Directory.EnumerateFiles(Path.Combine(Root, "mods")).Any());
		}
		finally
		{
			try { Directory.Delete(Root, recursive: true); } catch { }
		}
	}

	[Fact]
	public async Task Import_PathTraversalFileName_Rejected()
	{
		Directory.CreateDirectory(Root);
		try
		{
			GameInstance instance = NewInstance();
			AppConfig config = new() { GameDirectory = Root, Instances = new() { instance }, SelectedInstanceId = instance.Id };
			await using LocalApiTestHarness harness = await LocalApiTestHarness.StartAsync(config);

			var (status, body) = await ImportAsync(harness, "../evil.jar", BuildJar());

			Assert.NotEqual(200, status);
			using JsonDocument json = JsonDocument.Parse(body);
			Assert.Contains("文件名", json.RootElement.GetProperty("error").GetString());
			Assert.False(File.Exists(Path.Combine(Root, "evil.jar")));
			Assert.False(Directory.Exists(Path.Combine(Root, "mods")) && Directory.EnumerateFiles(Path.Combine(Root, "mods")).Any());
		}
		finally
		{
			try { Directory.Delete(Root, recursive: true); } catch { }
		}
	}
}
