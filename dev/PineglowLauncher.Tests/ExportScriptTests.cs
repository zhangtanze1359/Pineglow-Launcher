using System;
using System.Collections.Generic;
using System.IO;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-26（W1）：导出启动脚本。
/// 服务层只验“脚本能生成、失败不留半截”；路由层验“在线账号 409、实例不存在 404、Java 不可用 409”。
/// 真实宿主上从菜单走通（按钮置灰/下载）另由 L3 真机验收记录，不在这里假装端到端。
/// </summary>
public sealed class ExportScriptTests
{
	private static string CreateRoot()
	{
		string root = Path.Combine(Path.GetTempPath(), "pg-export-script-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(root);
		return root;
	}

	/// <summary>合成一个最小可解析版本：版本 JSON + 空 client.jar。</summary>
	private static void CreateVersion(string root, string versionId)
	{
		string dir = Path.Combine(root, "versions", versionId);
		Directory.CreateDirectory(dir);
		string json = "{\"id\":\"" + versionId + "\",\"mainClass\":\"net.minecraft.client.main.Main\",\"libraries\":[],"
			+ "\"arguments\":{\"jvm\":[\"-Djava.library.path=${natives_directory}\"],"
			+ "\"game\":[\"--username\",\"${auth_player_name}\",\"--version\",\"${version_name}\",\"--gameDir\",\"${game_directory}\"]}}";
		File.WriteAllText(Path.Combine(dir, versionId + ".json"), json);
		File.WriteAllBytes(Path.Combine(dir, versionId + ".jar"), Array.Empty<byte>());
	}

	private static LaunchProfile Profile(string root, string versionId) => new LaunchProfile
	{
		GameDirectory = root,
		JavaPath = "java",
		VersionId = versionId,
		PlayerName = "T26Tester",
		MaxMemoryMb = 2048,
		WindowWidth = 854,
		WindowHeight = 480,
		AccountMode = "offline",
		PlayerUuid = string.Empty,
		AccessToken = "0",
		UserType = "legacy"
	};

	[Fact]
	public async Task ExportScript_WritesScriptAtomically_AndLeavesNoPartial()
	{
		string root = CreateRoot();
		string output = Path.Combine(root, "launch.bat");
		try
		{
			CreateVersion(root, "t26");
			LauncherService service = new LauncherService(_ => { });

			await service.ExportScriptAsync(Profile(root, "t26"), output);

			Assert.True(File.Exists(output));
			string script = await File.ReadAllTextAsync(output);
			Assert.Contains("t26", script);
			Assert.Contains("T26Tester", script);
			if (OperatingSystem.IsWindows())
			{
				Assert.StartsWith("@echo off", script);
			}
			Assert.False(File.Exists(output + ".partial"), "成功导出后不应残留 .partial");
		}
		finally
		{
			if (Directory.Exists(root)) Directory.Delete(root, true);
		}
	}

	[Fact]
	public async Task ExportScript_OnlineAccount_Throws_AndCreatesNothing()
	{
		string root = CreateRoot();
		string output = Path.Combine(root, "launch.bat");
		try
		{
			CreateVersion(root, "t26");
			LaunchProfile profile = Profile(root, "t26");
			profile.AccountMode = "microsoft";
			LauncherService service = new LauncherService(_ => { });

			InvalidOperationException ex = await Assert.ThrowsAsync<InvalidOperationException>(
				() => service.ExportScriptAsync(profile, output));

			Assert.Contains("令牌", ex.Message);
			Assert.False(File.Exists(output));
			Assert.False(File.Exists(output + ".partial"));
		}
		finally
		{
			if (Directory.Exists(root)) Directory.Delete(root, true);
		}
	}

	[Fact]
	public async Task ExportScript_BuildFailure_CreatesNoFile()
	{
		string root = CreateRoot();
		string output = Path.Combine(root, "launch.bat");
		try
		{
			LauncherService service = new LauncherService(_ => { });

			await Assert.ThrowsAnyAsync<Exception>(() => service.ExportScriptAsync(Profile(root, "missing-version"), output));

			Assert.False(File.Exists(output));
			Assert.False(File.Exists(output + ".partial"));
		}
		finally
		{
			if (Directory.Exists(root)) Directory.Delete(root, true);
		}
	}

	[Fact]
	public async Task ExportScript_WriteFailure_DeletesPartial()
	{
		string root = CreateRoot();
		string outputDirectory = Path.Combine(root, "target-dir");
		Directory.CreateDirectory(outputDirectory);
		try
		{
			CreateVersion(root, "t26");
			LauncherService service = new LauncherService(_ => { });

			// 目标路径是已存在目录：移动必然失败；失败后 .partial 必须被清掉，
			// 不能留下一个“看起来像脚本”的半成品。
			await Assert.ThrowsAnyAsync<Exception>(() => service.ExportScriptAsync(Profile(root, "t26"), outputDirectory));

			Assert.False(File.Exists(outputDirectory + ".partial"), "写盘失败后不应残留 .partial");
			Assert.True(Directory.Exists(outputDirectory));
		}
		finally
		{
			if (Directory.Exists(root)) Directory.Delete(root, true);
		}
	}
}

/// <summary>路由层：/api/instances/{id}/export-script 的拒绝路径与状态码。</summary>
[Collection("LocalApiService")]
public sealed class ExportScriptRoutesTests : IAsyncLifetime
{
	private const string InstanceId = "inst-export-script";

	private LocalApiTestHarness _harness = null!;
	private string _root = string.Empty;

	public async Task InitializeAsync()
	{
		_root = Path.Combine(Path.GetTempPath(), "pg-export-routes-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(_root);
	}

	public async Task DisposeAsync()
	{
		if (_harness != null)
		{
			await _harness.DisposeAsync();
		}
		if (Directory.Exists(_root)) Directory.Delete(_root, true);
	}

	private async Task<LocalApiTestHarness> StartWithAsync(AppConfig config)
	{
		_harness = await LocalApiTestHarness.StartAsync(config);
		return _harness;
	}

	[Fact]
	public async Task ExportScriptRoute_OnlineAccount_Returns409WithReason()
	{
		AppConfig config = new AppConfig
		{
			GameDirectory = _root,
			SelectedInstanceId = InstanceId,
			SelectedAccountId = "acc-ms",
			Accounts = new List<LauncherAccount>
			{
				new LauncherAccount { Id = "acc-ms", Type = "microsoft", UserName = "OnlinePlayer" }
			},
			Instances = new List<GameInstance>
			{
				new GameInstance { Id = InstanceId, Name = "导出脚本测试", GameDirectory = _root, MinecraftVersion = "1.20.4" }
			}
		};
		LocalApiTestHarness harness = await StartWithAsync(config);

		(int status, string body) = await harness.SendAsync(HttpMethod.Get, "/api/instances/" + InstanceId + "/export-script");

		Assert.Equal(409, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		Assert.False(doc.RootElement.GetProperty("ok").GetBoolean());
		Assert.Equal("online_account", doc.RootElement.GetProperty("code").GetString());
		Assert.Contains("令牌", doc.RootElement.GetProperty("error").GetString());
		Assert.Contains("online_account", body);
	}

	[Fact]
	public async Task ExportScriptRoute_InstanceNotFound_Returns404()
	{
		AppConfig config = new AppConfig
		{
			GameDirectory = _root,
			SelectedInstanceId = InstanceId,
			Instances = new List<GameInstance>()
		};
		LocalApiTestHarness harness = await StartWithAsync(config);

		(int status, string body) = await harness.SendAsync(HttpMethod.Get, "/api/instances/" + InstanceId + "/export-script");

		Assert.Equal(404, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		Assert.Equal("instance_not_found", doc.RootElement.GetProperty("code").GetString());
	}

	[Fact]
	public async Task ExportScriptRoute_JavaUnavailable_Returns409WithActionableMessage()
	{
		CreateVersion(_root, "t26");
		string fakeJava = Path.Combine(_root, "not-java.txt");
		File.WriteAllText(fakeJava, "not a java runtime");
		AppConfig config = new AppConfig
		{
			GameDirectory = _root,
			SelectedInstanceId = InstanceId,
			Instances = new List<GameInstance>
			{
				new GameInstance
				{
					Id = InstanceId,
					Name = "导出脚本测试",
					GameDirectory = _root,
					MinecraftVersion = "t26",
					JavaPath = fakeJava
				}
			}
		};
		LocalApiTestHarness harness = await StartWithAsync(config);

		(int status, string body) = await harness.SendAsync(HttpMethod.Get, "/api/instances/" + InstanceId + "/export-script");

		Assert.Equal(409, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		Assert.Equal("java_unavailable", doc.RootElement.GetProperty("code").GetString());
		Assert.Contains("Java", doc.RootElement.GetProperty("error").GetString());
	}

	private static void CreateVersion(string root, string versionId)
	{
		string dir = Path.Combine(root, "versions", versionId);
		Directory.CreateDirectory(dir);
		string json = "{\"id\":\"" + versionId + "\",\"mainClass\":\"net.minecraft.client.main.Main\",\"libraries\":[]}";
		File.WriteAllText(Path.Combine(dir, versionId + ".json"), json);
		File.WriteAllBytes(Path.Combine(dir, versionId + ".jar"), Array.Empty<byte>());
	}
}
