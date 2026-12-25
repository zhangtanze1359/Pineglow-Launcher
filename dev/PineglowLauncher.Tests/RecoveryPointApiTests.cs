using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

[Collection("LocalApiService")]
public class RecoveryPointApiTests : IDisposable
{
	private readonly string _root = Path.Combine(Path.GetTempPath(), "pineglow-recovery-api-" + Guid.NewGuid().ToString("N"));
	private readonly string _gameDir, _snapRoot;
	public RecoveryPointApiTests()
	{
		_gameDir = Path.Combine(_root, "game"); _snapRoot = Path.Combine(_root, "snaps");
		Directory.CreateDirectory(_gameDir); Directory.CreateDirectory(_snapRoot);
		Directory.CreateDirectory(Path.Combine(_gameDir, "mods"));
		File.WriteAllText(Path.Combine(_gameDir, "a.txt"), "old-a", new UTF8Encoding(false));
		File.WriteAllText(Path.Combine(_gameDir, "b.txt"), "old-b", new UTF8Encoding(false));
		File.WriteAllText(Path.Combine(_gameDir, "mods", "keep.jar"), "same", new UTF8Encoding(false));
	}
	public void Dispose()
	{
		LocalApiService.RecoveryPointsRootOverrideForTest = null;
		LocalApiService.BeforeRestoreExecuteForTest = null;
		RunningInstanceRegistry.MarkExited("inst-rec-1");
		try { Directory.Delete(_root, true); } catch { }
	}

	[Fact]
	public async Task RecoveryPoints_ListAndRestore_RestoresRealFilesAndPreservesPreRestorePoint()
	{
		string instId = "inst-rec-1";
		var desired = new Dictionary<string, byte[]>
		{
			["a.txt"] = Encoding.UTF8.GetBytes("new-a"),
			["new/c.txt"] = Encoding.UTF8.GetBytes("new-c"),
			["mods/keep.jar"] = Encoding.UTF8.GetBytes("same")
		};
		InstanceTransaction.Apply(_gameDir, desired, Path.Combine(_snapRoot, instId), "snap-001");
		File.WriteAllText(Path.Combine(_gameDir, "a.txt.pg-new"), "orphan-temp");
		Directory.CreateDirectory(Path.Combine(_snapRoot, instId, "crashed-update.staging"));
		LocalApiService.RecoveryPointsRootOverrideForTest = _snapRoot;
		var config = new AppConfig
		{
			GameDirectory = _gameDir,
			SelectedInstanceId = instId,
			Instances = new List<GameInstance> { new GameInstance { Id = instId, Name = "事务实例", GameDirectory = _gameDir, MinecraftVersion = "1.20.4" } }
		};
		await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(config);
		(int st, string body) = await h.SendAsync(HttpMethod.Get, "/api/instances/" + instId + "/recovery-points");
		Assert.Equal(200, st);
		using (JsonDocument doc = JsonDocument.Parse(body))
		{
			JsonElement arr = doc.RootElement.GetProperty("points");
			Assert.Equal(1, arr.GetArrayLength());
			Assert.Equal("snap-001", arr[0].GetProperty("snapshotId").GetString());
			Assert.True(arr[0].GetProperty("valid").GetBoolean());
			Assert.Equal(3, arr[0].GetProperty("fileCount").GetInt32());
			JsonElement leftovers = doc.RootElement.GetProperty("leftovers");
			Assert.True(leftovers.GetProperty("recoverySuggested").GetBoolean());
			Assert.Contains("a.txt.pg-new", leftovers.GetProperty("tempFiles").EnumerateArray().Select(e => e.GetString()).ToArray());
			Assert.Contains("crashed-update.staging", leftovers.GetProperty("stagingDirectories").EnumerateArray().Select(e => e.GetString()).ToArray());
		}

		// 运行中的实例拒绝恢复（不触碰任何文件）
		RunningInstanceRegistry.MarkRunningForTest(instId, Environment.ProcessId);
		try
		{
			(int busy, string busyBody) = await h.SendAsync(HttpMethod.Post, "/api/instances/" + instId + "/recovery-points/restore", new { snapshotId = "snap-001" });
			Assert.Equal(409, busy);
			Assert.Contains("RECOVERY-INSTANCE-RUNNING", busyBody);
			Assert.Equal("new-a", File.ReadAllText(Path.Combine(_gameDir, "a.txt"), Encoding.UTF8));
			Assert.True(File.Exists(Path.Combine(_gameDir, "new", "c.txt")));
		}
		finally { RunningInstanceRegistry.MarkExited(instId); }

		(int rst, string rbody) = await h.SendAsync(HttpMethod.Post, "/api/instances/" + instId + "/recovery-points/restore", new { snapshotId = "snap-001" });
		Assert.Equal(200, rst);
		string preId;
		using (JsonDocument doc = JsonDocument.Parse(rbody))
		{
			Assert.True(doc.RootElement.GetProperty("ok").GetBoolean());
			Assert.Equal("snap-001", doc.RootElement.GetProperty("restoredSnapshotId").GetString());
			preId = doc.RootElement.GetProperty("preRestoreSnapshotId").GetString()!;
			Assert.StartsWith("pre-restore-", preId);
		}
		Assert.Equal("old-a", File.ReadAllText(Path.Combine(_gameDir, "a.txt"), Encoding.UTF8));
		Assert.Equal("old-b", File.ReadAllText(Path.Combine(_gameDir, "b.txt"), Encoding.UTF8));
		Assert.Equal("same", File.ReadAllText(Path.Combine(_gameDir, "mods", "keep.jar"), Encoding.UTF8));
		Assert.False(File.Exists(Path.Combine(_gameDir, "new", "c.txt")));
		Assert.Equal("new-a", File.ReadAllText(Path.Combine(_snapRoot, instId, preId, "a.txt"), Encoding.UTF8));

		(int st2, string body2) = await h.SendAsync(HttpMethod.Get, "/api/instances/" + instId + "/recovery-points");
		using (JsonDocument doc = JsonDocument.Parse(body2))
		{
			Assert.Equal(2, doc.RootElement.GetProperty("points").GetArrayLength());
		}
		(int nf, string nfb) = await h.SendAsync(HttpMethod.Post, "/api/instances/" + instId + "/recovery-points/restore", new { snapshotId = ".." });
		Assert.Equal(400, nf);
		Assert.Contains("RECOVERY-BAD-SNAPSHOT-ID", nfb);
		(int miss, string missb) = await h.SendAsync(HttpMethod.Post, "/api/instances/" + instId + "/recovery-points/restore", new { snapshotId = "nope" });
		Assert.Equal(404, miss);
		Assert.Contains("RECOVERY-NOT-FOUND", missb);
	}

	[Fact]
	public async Task RecoveryPoints_ConcurrentRestore_SecondIsRejected409_AndFirstCompletes()
	{
		string instId = "inst-rec-2";
		var desired = new Dictionary<string, byte[]> { ["a.txt"] = Encoding.UTF8.GetBytes("new-a"), ["mods/keep.jar"] = Encoding.UTF8.GetBytes("same") };
		InstanceTransaction.Apply(_gameDir, desired, Path.Combine(_snapRoot, instId), "snap-c1");
		LocalApiService.RecoveryPointsRootOverrideForTest = _snapRoot;
		var config = new AppConfig { GameDirectory = _gameDir, SelectedInstanceId = instId, Instances = new List<GameInstance> { new GameInstance { Id = instId, Name = "并发恢复", GameDirectory = _gameDir, MinecraftVersion = "1.20.4" } } };
		await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(config);
		using var entered = new ManualResetEventSlim(false);
		using var release = new ManualResetEventSlim(false);
		LocalApiService.BeforeRestoreExecuteForTest = () => { entered.Set(); release.Wait(5000); };
		try
		{
			Task<(int Status, string Body)> first = Task.Run(() => h.SendAsync(HttpMethod.Post, "/api/instances/" + instId + "/recovery-points/restore", new { snapshotId = "snap-c1" }));
			Assert.True(entered.Wait(5000), "第一个恢复请求应进入执行钩子并持有互斥");
			(int secondStatus, string secondBody) = await h.SendAsync(HttpMethod.Post, "/api/instances/" + instId + "/recovery-points/restore", new { snapshotId = "snap-c1" });
			Assert.Equal(409, secondStatus);
			Assert.Contains("RECOVERY-ALREADY-IN-PROGRESS", secondBody);
			(int launchStatus, string launchBody) = await h.SendAsync(HttpMethod.Post, "/api/instances/" + instId + "/launch", new { });
			Assert.Equal(400, launchStatus);
			using (JsonDocument launchDoc = JsonDocument.Parse(launchBody))
			{
				Assert.Contains("正在恢复恢复点", launchDoc.RootElement.GetProperty("error").GetString() ?? string.Empty);
			}
			release.Set();
			(int firstStatus, string firstBody) = await first;
			Assert.Equal(200, firstStatus);
			Assert.Contains("restoredSnapshotId", firstBody);
			Assert.Equal("old-a", File.ReadAllText(Path.Combine(_gameDir, "a.txt"), Encoding.UTF8));
		}
		finally
		{
			release.Set();
			LocalApiService.BeforeRestoreExecuteForTest = null;
		}
	}

	[Fact]
	public async Task CreateRecoveryPoint_PostSnapshotsCurrentFilesWithoutModifyingInstance_AndRefusesWhileRunning()
	{
		string instId = "inst-rec-1";
		LocalApiService.RecoveryPointsRootOverrideForTest = _snapRoot;
		var config = new AppConfig
		{
			GameDirectory = _gameDir,
			SelectedInstanceId = instId,
			Instances = new List<GameInstance> { new GameInstance { Id = instId, Name = "事务实例", GameDirectory = _gameDir, MinecraftVersion = "1.20.4" } }
		};
		byte[] beforeA = File.ReadAllBytes(Path.Combine(_gameDir, "a.txt"));
		byte[] beforeB = File.ReadAllBytes(Path.Combine(_gameDir, "b.txt"));
		byte[] beforeKeep = File.ReadAllBytes(Path.Combine(_gameDir, "mods", "keep.jar"));
		await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(config);
		(int st, string body) = await h.SendAsync(HttpMethod.Post, "/api/instances/" + instId + "/recovery-points", new { });
		Assert.Equal(200, st);
		string snapshotId;
		using (JsonDocument doc = JsonDocument.Parse(body))
		{
			Assert.True(doc.RootElement.GetProperty("ok").GetBoolean());
			snapshotId = doc.RootElement.GetProperty("snapshotId").GetString()!;
			Assert.StartsWith("manual-", snapshotId);
			Assert.Equal(3, doc.RootElement.GetProperty("fileCount").GetInt32());
		}
		(int listSt, string listBody) = await h.SendAsync(HttpMethod.Get, "/api/instances/" + instId + "/recovery-points");
		Assert.Equal(200, listSt);
		using (JsonDocument doc = JsonDocument.Parse(listBody))
		{
			JsonElement point = doc.RootElement.GetProperty("points").EnumerateArray().Single(p => p.GetProperty("snapshotId").GetString() == snapshotId);
			Assert.True(point.GetProperty("valid").GetBoolean());
			Assert.Equal(3, point.GetProperty("fileCount").GetInt32());
		}
		Assert.Equal(beforeA, File.ReadAllBytes(Path.Combine(_gameDir, "a.txt")));
		Assert.Equal(beforeB, File.ReadAllBytes(Path.Combine(_gameDir, "b.txt")));
		Assert.Equal(beforeKeep, File.ReadAllBytes(Path.Combine(_gameDir, "mods", "keep.jar")));

		RunningInstanceRegistry.MarkRunningForTest(instId, Environment.ProcessId);
		try
		{
			(int runSt, string runBody) = await h.SendAsync(HttpMethod.Post, "/api/instances/" + instId + "/recovery-points", new { });
			Assert.Equal(409, runSt);
			using JsonDocument runDoc = JsonDocument.Parse(runBody);
			Assert.Equal("RECOVERY-INSTANCE-RUNNING", runDoc.RootElement.GetProperty("errorCode").GetString());
		}
		finally { RunningInstanceRegistry.MarkExited(instId); }
	}

	[Fact]
	public async Task AutoRecoveryPoint_CreatesSnapshotBeforeMutation_AndSkipsWhenOverCaps()
	{
		string instId = "inst-auto-1";
		LocalApiService.RecoveryPointsRootOverrideForTest = _snapRoot;
		long prevBytes = LocalApiService.AutoRecoveryPointMaxBytes;
		try
		{
			string snapId = LocalApiService.TryCreateAutoRecoveryPoint(instId, _gameDir, "版本安装前自动恢复点")!;
			Assert.StartsWith("auto-", snapId);
			InstanceTransaction.InstanceRecoveryPoint point = InstanceTransaction.ListSnapshots(Path.Combine(_snapRoot, instId))
				.Single(p => p.SnapshotId == snapId);
			Assert.True(point.Valid);
			Assert.Equal(3, point.FileCount);
			// 安装前自动点不修改实例
			Assert.Equal("old-a", File.ReadAllText(Path.Combine(_gameDir, "a.txt"), Encoding.UTF8));

			LocalApiService.AutoRecoveryPointMaxBytes = 1;
			Assert.Null(LocalApiService.TryCreateAutoRecoveryPoint(instId, _gameDir, "超限跳过"));
			RunningInstanceRegistry.MarkRunningForTest(instId, Environment.ProcessId);
			LocalApiService.AutoRecoveryPointMaxBytes = prevBytes;
			Assert.Null(LocalApiService.TryCreateAutoRecoveryPoint(instId, _gameDir, "运行中跳过"));
			RunningInstanceRegistry.MarkExited(instId);
			Assert.Null(LocalApiService.TryCreateAutoRecoveryPoint("inst-missing", Path.Combine(_root, "no-such"), "无目录"));
		}
		finally
		{
			LocalApiService.AutoRecoveryPointMaxBytes = prevBytes;
			RunningInstanceRegistry.MarkExited(instId);
		}
	}
}
