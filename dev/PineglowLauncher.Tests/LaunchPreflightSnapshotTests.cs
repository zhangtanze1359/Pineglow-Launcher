using System;
using System.IO;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// 真机探测发现的 GAP 的回归测试：启动前硬预检失败也要落一份流水线快照，
/// 否则用户点启动被拒之后，重启就查不到「上次为什么没启动起来」。
/// </summary>
[Collection("LocalApiService")]
public class LaunchPreflightSnapshotTests : IDisposable
{
	private readonly string _dir = Path.Combine(Path.GetTempPath(), "pineglow-pf-" + Guid.NewGuid().ToString("N"));
	private readonly string _gameDir;
	private readonly string? _prev;

	public LaunchPreflightSnapshotTests()
	{
		_gameDir = Path.Combine(_dir, "game");
		Directory.CreateDirectory(_gameDir);
		_prev = ConfigStore.ConfigPathOverrideForTest;
		ConfigStore.ConfigPathOverrideForTest = Path.Combine(_dir, "config.json");
	}

	public void Dispose()
	{
		ConfigStore.ConfigPathOverrideForTest = _prev;
		try { Directory.Delete(_dir, true); } catch { }
	}

	[Fact]
	public async Task PreflightRejection_PersistsPipelineSnapshot_WithPreflightFailedStepAndErrorCode()
	{
		var config = new AppConfig
		{
			GameDirectory = _gameDir,
			Instances = new System.Collections.Generic.List<GameInstance>
			{
				new GameInstance { Id = "pf-1", Name = "预检失败实例", MinecraftVersion = "1.20.4" }
			},
			SelectedInstanceId = "pf-1"
		};
		await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(config);

		(int launchStatus, string launchBody) = await h.SendAsync(HttpMethod.Post, "/api/instances/pf-1/launch", new { });
		Assert.True(launchStatus >= 400 && launchStatus < 500, "预检失败应是业务错误，实际 status=" + launchStatus + " body=" + launchBody);

		(int st, string body) = await h.SendAsync(HttpMethod.Get, "/api/instances/pf-1/launch-pipeline");
		Assert.Equal(200, st);
		using JsonDocument doc = JsonDocument.Parse(body);
		JsonElement root = doc.RootElement;
		JsonElement snapshot = root.GetProperty("snapshot");
		Assert.NotEqual(JsonValueKind.Null, snapshot.ValueKind);

		Assert.Equal("failed", snapshot.GetProperty("phase").GetString());
		Assert.Equal("preflight", snapshot.GetProperty("failedStepId").GetString());
		Assert.Equal("PG-LAUNCH-PREFLIGHT", snapshot.GetProperty("errorCode").GetString());

		JsonElement steps = snapshot.GetProperty("steps");
		Assert.True(steps.GetArrayLength() >= 2, "默认步骤表应包含 preflight 之后的步骤");
		JsonElement first = steps[0];
		Assert.Equal("preflight", first.GetProperty("id").GetString());
		Assert.Equal("failed", first.GetProperty("status").GetString());
		Assert.Equal("PG-LAUNCH-PREFLIGHT", first.GetProperty("errorCode").GetString());
		Assert.False(string.IsNullOrWhiteSpace(first.GetProperty("message").GetString()), "失败步骤必须带可读原因");
		// 后续步骤应被标记为 skipped（前序失败未执行），不能留在 pending 假装还会跑
		Assert.Equal("skipped", steps[1].GetProperty("status").GetString());

		// 落盘：重启后仍能读回（真机脚本断言的那条路径）
		Assert.True(File.Exists(Path.Combine(_gameDir, "logs", ".pineglow", "launch-pipeline-last.json")), "应写入实例 logs/.pineglow/launch-pipeline-last.json");
	}

	[Fact]
	public async Task PreflightRejection_DoesNotMarkInstanceRunning()
	{
		var config = new AppConfig
		{
			GameDirectory = _gameDir,
			Instances = new System.Collections.Generic.List<GameInstance>
			{
				new GameInstance { Id = "pf-2", Name = "预检失败实例2", MinecraftVersion = "1.20.4" }
			},
			SelectedInstanceId = "pf-2"
		};
		await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(config);

		(int s1, _) = await h.SendAsync(HttpMethod.Post, "/api/instances/pf-2/launch", new { });
		Assert.True(s1 >= 400);
		// 失败路径必须释放「启动中」预约：再点一次仍是预检错误（而不是「正在启动中」）
		(int s2, string body2) = await h.SendAsync(HttpMethod.Post, "/api/instances/pf-2/launch", new { });
		Assert.True(s2 >= 400);
		Assert.DoesNotContain("正在启动中", body2);
		Assert.DoesNotContain("已在运行", body2);
	}
}
