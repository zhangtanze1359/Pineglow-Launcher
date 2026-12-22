using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// Phase 1 新增「光影/资源包启停」接口的回归（t4 F6）：
///   POST /api/instances/{id}/resourcepacks/toggle
///   POST /api/instances/{id}/shaderpacks/toggle
///
/// 这些用例走真实 HTTP + 真实临时目录，覆盖 t2 只经路由表验证的四个分支：
/// .zip → .zip.disabled 重命名、再启用还原、两类目录同构、同名冲突 4xx 不覆盖、非法名拒绝、
/// 以及列表把 .zip.disabled 一并列出并带 isEnabled=false。
/// </summary>
[Collection("LocalApiService")]
public sealed class PackToggleRoutesTests : IAsyncLifetime
{
	private const string InstanceId = "inst-pack-toggle";
	private LocalApiTestHarness _harness = null!;
	private string _root = string.Empty;
	private string _gameDir = string.Empty;

	public async Task InitializeAsync()
	{
		_root = Path.Combine(Path.GetTempPath(), "pg-pack-toggle-" + Guid.NewGuid().ToString("N").Substring(0, 8));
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
					Name = "包启停测试",
					GameDirectory = _gameDir,
					LoaderType = "Fabric"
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
	public async Task DisableResourcePack_RenamesZipToDisabled_AndRemovesActiveFile()
	{
		const string fileName = "Pineglow_UI.zip";
		string active = Path.Combine(_gameDir, "resourcepacks", fileName);
		File.WriteAllText(active, "resource pack fixture");

		(int status, string body) = await _harness.SendAsync(
			HttpMethod.Post, $"/api/instances/{InstanceId}/resourcepacks/toggle", new { fileName });

		Assert.Equal(200, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		Assert.True(doc.RootElement.GetProperty("ok").GetBoolean());
		Assert.False(doc.RootElement.GetProperty("isEnabled").GetBoolean());
		Assert.Equal(fileName + ".disabled", doc.RootElement.GetProperty("fileName").GetString());
		Assert.False(File.Exists(active));
		Assert.True(File.Exists(active + ".disabled"));
	}

	[Fact]
	public async Task ReEnableResourcePack_RestoresOriginalZipAndUpdatesEnabledFlag()
	{
		const string fileName = "Faithful_64x.zip";
		string active = Path.Combine(_gameDir, "resourcepacks", fileName);
		File.WriteAllText(active + ".disabled", "disabled fixture");

		(int status, string body) = await _harness.SendAsync(
			HttpMethod.Post, $"/api/instances/{InstanceId}/resourcepacks/toggle", new { fileName = fileName + ".disabled" });

		Assert.Equal(200, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		Assert.True(doc.RootElement.GetProperty("isEnabled").GetBoolean());
		Assert.Equal(fileName, doc.RootElement.GetProperty("fileName").GetString());
		Assert.True(File.Exists(active));
		Assert.False(File.Exists(active + ".disabled"));
	}

	[Fact]
	public async Task ShaderPackToggle_IsIsomorphicToResourcePack()
	{
		const string fileName = "ComplementaryReimagined.zip";
		string active = Path.Combine(_gameDir, "shaderpacks", fileName);
		File.WriteAllText(active, "shader fixture");

		(int disableStatus, string disableBody) = await _harness.SendAsync(
			HttpMethod.Post, $"/api/instances/{InstanceId}/shaderpacks/toggle", new { fileName });
		Assert.Equal(200, disableStatus);
		using (JsonDocument disabled = JsonDocument.Parse(disableBody))
		{
			Assert.False(disabled.RootElement.GetProperty("isEnabled").GetBoolean());
			Assert.Equal("shader", disabled.RootElement.GetProperty("kind").GetString());
		}
		Assert.True(File.Exists(active + ".disabled"));
		// 光影与资源包是两类目录：资源包目录里不应出现同名文件。
		Assert.False(File.Exists(Path.Combine(_gameDir, "resourcepacks", fileName)));

		(int enableStatus, string enableBody) = await _harness.SendAsync(
			HttpMethod.Post, $"/api/instances/{InstanceId}/shaderpacks/toggle", new { fileName = fileName + ".disabled" });
		Assert.Equal(200, enableStatus);
		using JsonDocument enabled = JsonDocument.Parse(enableBody);
		Assert.True(enabled.RootElement.GetProperty("isEnabled").GetBoolean());
		Assert.True(File.Exists(active));
	}

	[Fact]
	public async Task ToggleConflict_Returns4xxWithoutOverwritingEitherFile()
	{
		const string fileName = "Conflict.zip";
		string active = Path.Combine(_gameDir, "resourcepacks", fileName);
		File.WriteAllText(active, "active fixture");
		File.WriteAllText(active + ".disabled", "disabled fixture");

		(int status, string body) = await _harness.SendAsync(
			HttpMethod.Post, $"/api/instances/{InstanceId}/resourcepacks/toggle", new { fileName });

		Assert.Equal(400, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		Assert.Contains("停用文件已存在", doc.RootElement.GetProperty("error").GetString());
		Assert.Equal("active fixture", File.ReadAllText(active));
		Assert.Equal("disabled fixture", File.ReadAllText(active + ".disabled"));
	}

	[Fact]
	public async Task ToggleInvalidFileName_IsRejectedWithoutTouchingDisk()
	{
		foreach (string bad in new[] { "../escape.zip", "sub/dir.zip", "notes.txt" })
		{
			(int status, string body) = await _harness.SendAsync(
				HttpMethod.Post, $"/api/instances/{InstanceId}/resourcepacks/toggle", new { fileName = bad });
			Assert.Equal(400, status);
			using JsonDocument doc = JsonDocument.Parse(body);
			Assert.False(string.IsNullOrWhiteSpace(doc.RootElement.GetProperty("error").GetString()));
		}
		Assert.Empty(Directory.EnumerateFiles(Path.Combine(_gameDir, "resourcepacks")));
		Assert.Empty(Directory.EnumerateFiles(_gameDir, "escape.zip*", SearchOption.AllDirectories));
	}

	[Fact]
	public async Task ToggleMissingFile_Returns4xx()
	{
		(int status, string body) = await _harness.SendAsync(
			HttpMethod.Post, $"/api/instances/{InstanceId}/shaderpacks/toggle", new { fileName = "Missing.zip" });

		Assert.Equal(400, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		Assert.Contains("不存在", doc.RootElement.GetProperty("error").GetString());
	}

	[Fact]
	public async Task ListIncludesDisabledPacksWithIsEnabledFalse()
	{
		File.WriteAllText(Path.Combine(_gameDir, "resourcepacks", "Active.zip"), "active");
		File.WriteAllText(Path.Combine(_gameDir, "resourcepacks", "Paused.zip.disabled"), "paused");
		File.WriteAllText(Path.Combine(_gameDir, "shaderpacks", "ShaderActive.zip"), "shader");
		File.WriteAllText(Path.Combine(_gameDir, "shaderpacks", "ShaderPaused.zip.disabled"), "shader paused");

		(int resourceStatus, string resourceBody) = await _harness.SendAsync(
			HttpMethod.Get, $"/api/instances/{InstanceId}/resourcepacks");
		Assert.Equal(200, resourceStatus);
		using (JsonDocument doc = JsonDocument.Parse(resourceBody))
		{
			JsonElement packs = doc.RootElement.GetProperty("packs");
			Assert.Equal(2, packs.GetArrayLength());
			JsonElement paused = packs.EnumerateArray().Single(p => p.GetProperty("fileName").GetString() == "Paused.zip.disabled");
			Assert.False(paused.GetProperty("isEnabled").GetBoolean());
			JsonElement active = packs.EnumerateArray().Single(p => p.GetProperty("fileName").GetString() == "Active.zip");
			Assert.True(active.GetProperty("isEnabled").GetBoolean());
		}

		(int shaderStatus, string shaderBody) = await _harness.SendAsync(
			HttpMethod.Get, $"/api/instances/{InstanceId}/shaderpacks");
		Assert.Equal(200, shaderStatus);
		using (JsonDocument doc = JsonDocument.Parse(shaderBody))
		{
			JsonElement packs = doc.RootElement.GetProperty("packs");
			Assert.Equal(2, packs.GetArrayLength());
			JsonElement paused = packs.EnumerateArray().Single(p => p.GetProperty("fileName").GetString() == "ShaderPaused.zip.disabled");
			Assert.False(paused.GetProperty("isEnabled").GetBoolean());
		}
	}
}
