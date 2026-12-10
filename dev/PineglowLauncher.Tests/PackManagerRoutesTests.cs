using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-25：资源包 / 光影包的导入、删除、列表必须各自落在独立目录。
/// 这组测试按前端真实路径打 HTTP，而不是只测服务类，避免再次出现“服务可用但路由 404”。
/// </summary>
[Collection("LocalApiService")]
public sealed class PackManagerRoutesTests : IAsyncLifetime
{
	private const string InstanceId = "inst-pack-routes";
	private LocalApiTestHarness _harness = null!;
	private string _root = string.Empty;
	private string _gameDir = string.Empty;

	public async Task InitializeAsync()
	{
		_root = Path.Combine(Path.GetTempPath(), "pg-pack-routes-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		_gameDir = Path.Combine(_root, "game");
		Directory.CreateDirectory(Path.Combine(_gameDir, "resourcepacks"));
		Directory.CreateDirectory(Path.Combine(_gameDir, "shaderpacks"));
		AppConfig config = new AppConfig
		{
			GameDirectory = _gameDir,
			SelectedInstanceId = InstanceId,
			Instances = new List<GameInstance>
			{
				new GameInstance
				{
					Id = InstanceId,
					Name = "资源包路由测试",
					GameDirectory = _gameDir,
					LoaderType = "Vanilla"
				}
			}
		};
		_harness = await LocalApiTestHarness.StartAsync(config);
	}

	public async Task DisposeAsync()
	{
		await _harness.DisposeAsync();
		if (Directory.Exists(_root)) Directory.Delete(_root, true);
	}

	[Fact]
	public async Task ImportResourcePack_StaysInResourcepacks()
	{
		byte[] zip = BuildZip(("pack.mcmeta", "{\"pack\":{\"pack_format\":34,\"description\":\"T25\"}}"));
		(int status, string body) = await ImportAsync("resourcepacks", "TestPack.zip", zip);

		Assert.Equal(200, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		Assert.False(doc.RootElement.GetProperty("duplicate").GetBoolean());
		string fileName = doc.RootElement.GetProperty("fileName").GetString()!;
		Assert.True(File.Exists(Path.Combine(_gameDir, "resourcepacks", fileName)));
		Assert.False(File.Exists(Path.Combine(_gameDir, "shaderpacks", fileName)));
	}

	[Fact]
	public async Task ImportShaderPack_StaysInShaderpacks()
	{
		byte[] zip = BuildZip(("shaders/test.vsh", "#version 330\nvoid main() {}\n"));
		(int status, string body) = await ImportAsync("shaderpacks", "TestShader.zip", zip);

		Assert.Equal(200, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		string fileName = doc.RootElement.GetProperty("fileName").GetString()!;
		Assert.True(File.Exists(Path.Combine(_gameDir, "shaderpacks", fileName)));
		Assert.False(File.Exists(Path.Combine(_gameDir, "resourcepacks", fileName)));
	}

	[Fact]
	public async Task ImportNonZipPayload_IsRejectedWithoutLeftovers()
	{
		(int status, string body) = await ImportAsync("resourcepacks", "NotAZip.zip", Encoding.UTF8.GetBytes("not a zip"));

		Assert.Equal(400, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		Assert.Contains("不是有效的 zip", doc.RootElement.GetProperty("error").GetString());
		Assert.Empty(Directory.EnumerateFiles(Path.Combine(_gameDir, "resourcepacks")));
		Assert.Empty(Directory.EnumerateFiles(Path.Combine(_gameDir, "shaderpacks")));
	}

	[Fact]
	public async Task ImportResourcePackWithoutMcmeta_IsRejected()
	{
		byte[] zip = BuildZip(("assets/test.txt", "missing metadata"));
		(int status, string body) = await ImportAsync("resourcepacks", "NoMeta.zip", zip);

		Assert.Equal(400, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		Assert.Contains("pack.mcmeta", doc.RootElement.GetProperty("error").GetString());
		Assert.Empty(Directory.EnumerateFiles(Path.Combine(_gameDir, "resourcepacks")));
	}

	[Fact]
	public async Task ListEndpoints_KeepKindsSeparate()
	{
		await ImportAsync("resourcepacks", "ListPack.zip", BuildZip(("pack.mcmeta", "{}")));
		await ImportAsync("shaderpacks", "ListShader.zip", BuildZip(("shaders/test.fsh", "void main() {}")));

		(int resourceStatus, string resourceBody) = await _harness.SendAsync(HttpMethod.Get, $"/api/instances/{InstanceId}/resourcepacks");
		(int shaderStatus, string shaderBody) = await _harness.SendAsync(HttpMethod.Get, $"/api/instances/{InstanceId}/shaderpacks");
		Assert.Equal(200, resourceStatus);
		Assert.Equal(200, shaderStatus);

		using JsonDocument resource = JsonDocument.Parse(resourceBody);
		using JsonDocument shader = JsonDocument.Parse(shaderBody);
		Assert.Equal("resourcepack", resource.RootElement.GetProperty("kind").GetString());
		Assert.Equal("shader", shader.RootElement.GetProperty("kind").GetString());
		Assert.Single(resource.RootElement.GetProperty("packs").EnumerateArray());
		Assert.Single(shader.RootElement.GetProperty("packs").EnumerateArray());
	}

	[Fact]
	public async Task DeleteResourcePack_DoesNotTouchShaderpack()
	{
		(int importStatus, string importBody) = await ImportAsync("resourcepacks", "DeleteMe.zip", BuildZip(("pack.mcmeta", "{}")));
		Assert.Equal(200, importStatus);
		using JsonDocument imported = JsonDocument.Parse(importBody);
		string fileName = imported.RootElement.GetProperty("fileName").GetString()!;

		File.WriteAllText(Path.Combine(_gameDir, "shaderpacks", "KeepMe.zip"), "shader fixture");
		(int deleteStatus, string deleteBody) = await _harness.SendAsync(
			HttpMethod.Post, $"/api/instances/{InstanceId}/resourcepacks/delete", new { fileName });

		Assert.Equal(200, deleteStatus);
		using JsonDocument deleted = JsonDocument.Parse(deleteBody);
		Assert.True(deleted.RootElement.GetProperty("ok").GetBoolean());
		Assert.False(File.Exists(Path.Combine(_gameDir, "resourcepacks", fileName)));
		Assert.True(File.Exists(Path.Combine(_gameDir, "shaderpacks", "KeepMe.zip")));
	}

	[Fact]
	public async Task ImportDuplicate_ReturnsExistingFileWithoutSecondCopy()
	{
		byte[] zip = BuildZip(("pack.mcmeta", "{}"), ("assets/a.txt", "same"));
		(int firstStatus, string firstBody) = await ImportAsync("resourcepacks", "Dup.zip", zip);
		Assert.Equal(200, firstStatus);
		using JsonDocument first = JsonDocument.Parse(firstBody);
		string firstFileName = first.RootElement.GetProperty("fileName").GetString()!;

		(int secondStatus, string secondBody) = await ImportAsync("resourcepacks", "Dup.zip", zip);
		Assert.Equal(200, secondStatus);
		using JsonDocument second = JsonDocument.Parse(secondBody);
		Assert.True(second.RootElement.GetProperty("duplicate").GetBoolean());
		Assert.Equal(firstFileName, second.RootElement.GetProperty("fileName").GetString());
		Assert.Single(Directory.EnumerateFiles(Path.Combine(_gameDir, "resourcepacks")));
	}

	private async Task<(int Status, string Body)> ImportAsync(string segment, string fileName, byte[] bytes)
	{
		return await _harness.SendAsync(HttpMethod.Post,
			$"/api/instances/{InstanceId}/{segment}/import",
			new { fileName, base64 = Convert.ToBase64String(bytes) });
	}

	private static byte[] BuildZip(params (string Name, string Content)[] entries)
	{
		using MemoryStream stream = new MemoryStream();
		using (ZipArchive archive = new ZipArchive(stream, ZipArchiveMode.Create, leaveOpen: true))
		{
			foreach ((string name, string content) in entries)
			{
				ZipArchiveEntry entry = archive.CreateEntry(name);
				using StreamWriter writer = new StreamWriter(entry.Open(), new UTF8Encoding(false));
				writer.Write(content);
			}
		}
		return stream.ToArray();
	}
}
