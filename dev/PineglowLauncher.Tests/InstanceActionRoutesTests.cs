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
/// 2026-12-09 issue #4：实例设置 / 复制配置 / 打开目录 / 修复文件四条动作曾登记成
/// 3 段路由（`/api/instances/<action>`），把动作名当实例 id；前端一直调用
/// `/api/instances/{id}/<action>`，真实界面四个按钮全部 404。
///
/// 本文件按**前端真实路径**逐条打进来，避免再次出现「路由表自己测自己」的假绿。
/// </summary>
[Collection("LocalApiService")]
public sealed class InstanceActionRoutesTests : IAsyncLifetime
{
	private const string InstanceId = "inst-action-routes";
	private LocalApiTestHarness _harness = null!;
	private string _root = string.Empty;

	public async Task InitializeAsync()
	{
		_root = Path.Combine(Path.GetTempPath(), "pg-inst-actions-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(_root);
		AppConfig config = new AppConfig
		{
			GameDirectory = _root,
			SelectedInstanceId = InstanceId,
			Instances = new List<GameInstance>
			{
				new GameInstance
				{
					Id = InstanceId,
					Name = "动作路由测试",
					// 目录刻意不存在：open-directory 必须在路由命中后返回业务错误，
					// 而不是 404；同时避免测试真的拉起 explorer.exe。
					GameDirectory = Path.Combine(_root, "missing-game-dir"),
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
	public async Task SettingsRoute_WithInstanceIdSegment_SavesAndReadsBack()
	{
		(int status, string body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/settings",
			new { name = "改名后", maxMemoryMb = 3072, useAutoMemory = false, autoBackupOnExit = true });
		Assert.Equal(200, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		Assert.True(doc.RootElement.GetProperty("ok").GetBoolean());
		Assert.Equal(InstanceId, doc.RootElement.GetProperty("instanceId").GetString());

		(_, string detailBody) = await _harness.SendAsync(HttpMethod.Get, $"/api/instances/{InstanceId}");
		using JsonDocument detail = JsonDocument.Parse(detailBody);
		JsonElement inst = detail.RootElement.GetProperty("instance");
		Assert.Equal("改名后", inst.GetProperty("name").GetString());
		Assert.Equal(3072, inst.GetProperty("maxMemoryMb").GetInt32());
		Assert.False(inst.GetProperty("useAutoMemory").GetBoolean());
		Assert.True(inst.GetProperty("autoBackupOnExit").GetBoolean());
	}

	[Fact]
	public async Task DuplicateRoute_WithInstanceIdSegment_CreatesCopy()
	{
		(int status, string body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/duplicate",
			new { name = "副本" });
		Assert.Equal(200, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		Assert.True(doc.RootElement.GetProperty("ok").GetBoolean());
		string? newId = doc.RootElement.GetProperty("instance").GetProperty("id").GetString();
		Assert.NotNull(newId);
		Assert.NotEqual(InstanceId, newId);
		Assert.Equal(InstanceId, doc.RootElement.GetProperty("sourceInstanceId").GetString());

		(_, string listBody) = await _harness.SendAsync(HttpMethod.Get, "/api/instances");
		using JsonDocument list = JsonDocument.Parse(listBody);
		JsonElement[] instances = list.RootElement.GetProperty("instances").EnumerateArray().ToArray();
		Assert.Equal(2, instances.Length);
	}

	[Fact]
	public async Task OpenDirectoryRoute_WithInstanceIdSegment_ReachesHandler()
	{
		(int status, string body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/open-directory", new { });
		// 目录不存在：处理器应给出业务 400，而不是路由 404
		Assert.Equal(400, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		Assert.Contains("游戏目录不存在", doc.RootElement.GetProperty("message").GetString());
	}

	[Fact]
	public async Task RepairRoute_WithInstanceIdSegment_ReachesHandler()
	{
		(int status, string body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/repair", new { });
		// 实例还没关联版本：处理器应给出业务 400，而不是路由 404
		Assert.Equal(400, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		Assert.Contains("还没有关联游戏版本", doc.RootElement.GetProperty("error").GetString());
	}
}
