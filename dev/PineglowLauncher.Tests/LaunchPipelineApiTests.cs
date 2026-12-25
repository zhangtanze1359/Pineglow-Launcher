using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

[Collection("LocalApiService")]
public class LaunchPipelineApiTests : IDisposable
{
	private readonly string _dir = Path.Combine(Path.GetTempPath(), "pineglow-launch-api-" + Guid.NewGuid().ToString("N"));
	public LaunchPipelineApiTests() { Directory.CreateDirectory(_dir); LaunchSessionRegistry.ClearForTest(); }
	public void Dispose() { LaunchSessionRegistry.ClearForTest(); try { Directory.Delete(_dir, true); } catch { } }

	[Fact]
	public async Task GetLaunchPipeline_ReturnsSnapshotAndReconcilesRealAliveProcess()
	{
		var config = new AppConfig
		{
			GameDirectory = _dir,
			SelectedInstanceId = "inst-api-1",
			Instances = new List<GameInstance> { new GameInstance { Id = "inst-api-1", Name = "测试实例", GameDirectory = _dir, MinecraftVersion = "1.20.4" } }
		};
		var pipeline = new LaunchPipeline("inst-api-1");
		DateTimeOffset now = DateTimeOffset.UtcNow;
		pipeline.Start(now);
		pipeline.CompleteStep("preflight", now.AddMilliseconds(1));
		pipeline.BeginStep("java", now.AddMilliseconds(2));
		pipeline.CompleteStep("java", now.AddMilliseconds(3));
		pipeline.BeginStep("assets", now.AddMilliseconds(4));
		pipeline.FailStep("assets", "PG-ASSETS-MISSING", "资源缺失", now.AddMilliseconds(5));
		LaunchSessionRegistry.Record("inst-api-1", pipeline.Snapshot());
		DateTimeOffset startUtc;
		using (Process self = Process.GetCurrentProcess()) startUtc = new DateTimeOffset(self.StartTime.ToUniversalTime(), TimeSpan.Zero);
		var journal = new RunningProcessJournal(Path.Combine(_dir, "logs", ".pineglow"));
		journal.Register(new RunningProcessEntry(Environment.ProcessId, startUtc, "inst-api-1"), now);

		await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(config);
		(int status, string body) = await h.SendAsync(HttpMethod.Get, "/api/instances/inst-api-1/launch-pipeline");
		Assert.Equal(200, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		JsonElement root = doc.RootElement;
		Assert.True(root.GetProperty("ok").GetBoolean());
		JsonElement snap = root.GetProperty("snapshot");
		Assert.Equal("failed", snap.GetProperty("phase").GetString());
		Assert.Equal("assets", snap.GetProperty("failedStepId").GetString());
		Assert.Equal("PG-ASSETS-MISSING", snap.GetProperty("errorCode").GetString());
		Assert.Equal(5, snap.GetProperty("steps").GetArrayLength());
		Assert.Equal("skipped", snap.GetProperty("steps")[3].GetProperty("status").GetString());
		JsonElement alive = root.GetProperty("processJournal").GetProperty("alive");
		Assert.Equal(1, alive.GetArrayLength());
		Assert.Equal(Environment.ProcessId, alive[0].GetProperty("pid").GetInt32());
		Assert.Equal("inst-api-1", alive[0].GetProperty("instanceId").GetString());

		// 重启：清空进程内 Registry 后，API 仍从实例 logs/.pineglow/launch-pipeline-last.json 回读上次启动失败步骤与错误码。
		LaunchSessionRegistry.Persist(_dir, pipeline.Snapshot());
		Assert.True(File.Exists(Path.Combine(_dir, "logs", ".pineglow", "launch-pipeline-last.json")));
		LaunchSessionRegistry.ClearForTest();
		Assert.Null(LaunchSessionRegistry.Get("inst-api-1"));
		(int st2, string body2) = await h.SendAsync(HttpMethod.Get, "/api/instances/inst-api-1/launch-pipeline");
		Assert.Equal(200, st2);
		using JsonDocument doc2 = JsonDocument.Parse(body2);
		JsonElement snap2 = doc2.RootElement.GetProperty("snapshot");
		Assert.Equal("failed", snap2.GetProperty("phase").GetString());
		Assert.Equal("assets", snap2.GetProperty("failedStepId").GetString());
		Assert.Equal("PG-ASSETS-MISSING", snap2.GetProperty("errorCode").GetString());
		Assert.Equal(5, snap2.GetProperty("steps").GetArrayLength());
	}
}
