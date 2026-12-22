using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>T-87/t53 转储：异常退出写**启动器数据目录**的 crash-dumps/pineglow-exit-*.json（含退出码与日志路径指引）。
/// t53 #15：不再写进游戏的 crash-reports/。</summary>
public sealed class CrashDumpServiceTests : IDisposable
{
	private readonly string _root = Path.Combine(Path.GetTempPath(), "pg-dump-" + Guid.NewGuid().ToString("N").Substring(0, 8));
	// t53 #15：转储落在「启动器数据目录」下，测试用独立 temp 目录，避免写进真实 AppData。
	private readonly string _dataRoot = Path.Combine(Path.GetTempPath(), "pg-dump-data-" + Guid.NewGuid().ToString("N").Substring(0, 8));

	public CrashDumpServiceTests() => Directory.CreateDirectory(_root);

	public void Dispose()
	{
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
		try { if (Directory.Exists(_dataRoot)) Directory.Delete(_dataRoot, true); } catch { }
	}

	[Fact]
	public void TryWrite_NonZeroExit_WritesDumpWithPathsAndLogTail()
	{
		Directory.CreateDirectory(Path.Combine(_root, "logs"));
		File.WriteAllText(Path.Combine(_root, "logs", "latest.log"), "line1\njava.lang.OutOfMemoryError\n");
		DateTimeOffset started = DateTimeOffset.UtcNow.AddSeconds(-30);
		DateTimeOffset exited = DateTimeOffset.UtcNow;

		string? path = CrashDumpService.TryWrite(_root, "inst-1", "测试实例", 4242, -1073741819, started, exited, _dataRoot);

		Assert.NotNull(path);
		Assert.True(File.Exists(path));
		Assert.StartsWith(Path.Combine(_dataRoot, "crash-dumps"), path!, StringComparison.OrdinalIgnoreCase);
		// t53 #15：游戏的 crash-reports 不得再出现启动器转储
		Assert.False(Directory.Exists(Path.Combine(_root, "crash-reports")) &&
			Directory.GetFiles(Path.Combine(_root, "crash-reports"), "pineglow-exit-*.json").Length > 0);
		using JsonDocument json = JsonDocument.Parse(File.ReadAllText(path!));
		JsonElement root = json.RootElement;
		Assert.Equal("pineglow-abnormal-exit", root.GetProperty("kind").GetString());
		Assert.Equal("inst-1", root.GetProperty("instanceId").GetString());
		Assert.Equal("测试实例", root.GetProperty("instanceName").GetString());
		Assert.Equal(4242, root.GetProperty("pid").GetInt32());
		Assert.Equal(-1073741819, root.GetProperty("exitCode").GetInt32());
		Assert.Contains("OutOfMemoryError", root.GetProperty("gameLatestLogTail").GetString());
		Assert.Contains("latest.log", root.GetProperty("gameLatestLog").GetString());
		// LauncherLog 在纯单测进程里可能未 Init（空串）→ 只要求字段存在且是字符串
		Assert.Equal(JsonValueKind.String, root.GetProperty("launcherLogDirectory").ValueKind);
		Assert.False(string.IsNullOrWhiteSpace(root.GetProperty("guidance").GetString()));
	}

	[Fact]
	public void TryWrite_MissingLogs_StillWritesDump()
	{
		string? path = CrashDumpService.TryWrite(_root, "inst-2", "无日志", 1, 1, DateTimeOffset.UtcNow, DateTimeOffset.UtcNow, _dataRoot);
		Assert.NotNull(path);
		Assert.True(File.Exists(path));
	}

}

/// <summary>T-87 强制结束路由：未确认 400、未运行 400、确认后杀进程树并返回 200。</summary>
[Collection("LocalApiService")]
public sealed class ForceStopRouteTests : IAsyncLifetime
{
	private const string InstanceId = "force-stop-inst";
	private LocalApiTestHarness _harness = null!;
	private string _root = string.Empty;

	public async Task InitializeAsync()
	{
		_root = Path.Combine(Path.GetTempPath(), "pg-forcestop-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(_root);
		var config = new AppConfig
		{
			GameDirectory = _root,
			SelectedInstanceId = InstanceId,
			Instances = new List<GameInstance>
			{
				new() { Id = InstanceId, Name = "强杀测试", GameDirectory = _root, LoaderType = "Vanilla", MinecraftVersion = "1.21.1" }
			}
		};
		_harness = await LocalApiTestHarness.StartAsync(config);
	}

	public async Task DisposeAsync()
	{
		RunningInstanceRegistry.MarkExited(InstanceId);
		await _harness.DisposeAsync();
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	[Fact]
	public async Task ForceStop_WithoutConfirm_Returns400ConfirmRequired_AndDoesNotKill()
	{
		using Process sleeper = Process.Start(new ProcessStartInfo(OperatingSystem.IsWindows() ? "ping.exe" : "/bin/sleep", OperatingSystem.IsWindows() ? "-n 30 127.0.0.1" : "30")
		{
			UseShellExecute = false,
			CreateNoWindow = true,
			RedirectStandardOutput = true
		})!;
		try
		{
			RunningInstanceRegistry.MarkRunningPid(InstanceId, sleeper.Id);
			var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/force-stop", new { });

			Assert.Equal(400, status);
			using JsonDocument json = JsonDocument.Parse(body);
			Assert.Equal("confirm_required", json.RootElement.GetProperty("error").GetString());
			Assert.False(sleeper.HasExited);
		}
		finally
		{
			try { if (!sleeper.HasExited) sleeper.Kill(true); } catch { }
			RunningInstanceRegistry.MarkExited(InstanceId);
		}
	}

	[Fact]
	public async Task ForceStop_NotRunning_Returns400NotRunning()
	{
		var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/force-stop", new { confirm = true });

		Assert.Equal(400, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.Equal("not_running", json.RootElement.GetProperty("error").GetString());
	}

	[Fact]
	public async Task ForceStop_Confirmed_KillsProcessTreeAndReturns200()
	{
		using Process sleeper = Process.Start(new ProcessStartInfo(OperatingSystem.IsWindows() ? "ping.exe" : "/bin/sleep", OperatingSystem.IsWindows() ? "-n 60 127.0.0.1" : "60")
		{
			UseShellExecute = false,
			CreateNoWindow = true,
			RedirectStandardOutput = true
		})!;
		try
		{
			RunningInstanceRegistry.MarkRunningPid(InstanceId, sleeper.Id);
			var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/force-stop", new { confirm = true });

			Assert.Equal(200, status);
			using JsonDocument json = JsonDocument.Parse(body);
			Assert.True(json.RootElement.GetProperty("ok").GetBoolean());
			Assert.Equal("force-kill", json.RootElement.GetProperty("method").GetString());
			Assert.Equal(sleeper.Id, json.RootElement.GetProperty("pid").GetInt32());
			for (int i = 0; i < 30 && !sleeper.HasExited; i++) await Task.Delay(100);
			Assert.True(sleeper.HasExited, "确认后必须真的杀掉进程");
			Assert.False(RunningInstanceRegistry.IsRunning(InstanceId, out _));
		}
		finally
		{
			try { if (!sleeper.HasExited) sleeper.Kill(true); } catch { }
			RunningInstanceRegistry.MarkExited(InstanceId);
		}
	}
}
