using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// N10-01（用户反馈「从启动器里直接下载的游戏版本也启动不了」）：
/// 下载页 POST /api/versions/download 带 instanceId 时，下载任务完成后**自动把该实例
/// 关联到新版本**（MinecraftVersion 写入、BaseMinecraftVersion 缺失时补上）。
///
/// 原始缺陷：下载只落文件、从不与实例关联——小白用户从预检「去安装版本」跳到下载页
/// 下载完成后，实例仍无版本，回主页点开始仍然失败，形成"下载了也启动不了"的死胡同。
///
/// 本文件不真下游戏文件（不触网）：真实下载由独立复验的实包链路取证；
/// 这里验证的是**契约**：请求接受 instanceId、响应回传、任务列表带 instanceId 字段。
/// </summary>
[Collection("LocalApiService")]
public sealed class DownloadVersionLinkTests : IAsyncLifetime
{
	private LocalApiTestHarness _harness = null!;
	private string _root = string.Empty;
	private GameInstance _instance = null!;

	public async Task InitializeAsync()
	{
		_root = Path.Combine(Path.GetTempPath(), "pg-dl-link-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(_root);
		_instance = new GameInstance
		{
			Id = "inst-dl-link",
			Name = "下载关联测试实例",
			MinecraftVersion = string.Empty, // 预检会报 no-version 的现场
			GameDirectory = _root,
			LoaderType = "Vanilla"
		};
		AppConfig config = new AppConfig
		{
			GameDirectory = _root,
			Instances = new List<GameInstance> { _instance }
		};
		_harness = await LocalApiTestHarness.StartAsync(config);
	}

	public async Task DisposeAsync()
	{
		await _harness.DisposeAsync();
		if (Directory.Exists(_root)) Directory.Delete(_root, true);
	}

	[Fact]
	public async Task DownloadVersion_WithInstanceId_AcceptsAndEchoesLink()
	{
		(int status, string body) = await _harness.SendAsync(HttpMethod.Post, "/api/versions/download",
			new { versionId = "1.21.1", instanceId = "inst-dl-link" });
		Assert.Equal(200, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		Assert.True(doc.RootElement.GetProperty("ok").GetBoolean());
		Assert.Equal("inst-dl-link", doc.RootElement.GetProperty("instanceId").GetString());
		// 实例不存在时必须在排队前就报错，而不是下载完成后才失败
		(int badStatus, _) = await _harness.SendAsync(HttpMethod.Post, "/api/versions/download",
			new { versionId = "1.21.1", instanceId = "no-such-instance" });
		Assert.NotEqual(200, badStatus);
	}

	[Fact]
	public async Task DownloadTaskList_CarriesInstanceLinkFields()
	{
		(int status, string body) = await _harness.SendAsync(HttpMethod.Post, "/api/versions/download",
			new { versionId = "1.21.1", instanceId = "inst-dl-link" });
		Assert.Equal(200, status);
		// 后台任务立刻处于排队/下载中；任务列表必须带 instanceId / resultInstanceId 字段
		(_, string listBody) = await _harness.SendAsync(HttpMethod.Get, "/api/downloads");
		using JsonDocument doc = JsonDocument.Parse(listBody);
		JsonElement[] tasks = doc.RootElement.GetProperty("tasks").EnumerateArray().ToArray();
		Assert.NotEmpty(tasks);
		JsonElement first = tasks[0];
		Assert.Equal("inst-dl-link", first.GetProperty("instanceId").GetString());
		// resultInstanceId 字段必须存在（未完成时为空字符串）
		Assert.True(first.TryGetProperty("resultInstanceId", out _));
	}
}
