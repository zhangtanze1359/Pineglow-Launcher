using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;
using Xunit.Abstractions;

namespace Pineglow.Launcher.Tests;

[Collection("LocalApiService")]
public sealed class R10ArchitectureExitStatusProbeTests(ITestOutputHelper output)
{
	[Fact]
	public void RecentExitsRetainLast32InOrder()
	{
		RunningInstanceRegistry.ResetGameExitForTest();
		try
		{
			var started = DateTimeOffset.UtcNow;
			for (int i = 0; i < 35; i++)
				RunningInstanceRegistry.RecordGameExit("a", 22, started, started.AddMilliseconds(5));
			var ids = RunningInstanceRegistry.GetExitsAfter(0).Select(exit => exit.EventId).ToArray();
			output.WriteLine($"count={ids.Length}, oldest={ids.First()}, newest={ids.Last()}");
			Assert.Equal(Enumerable.Range(4, 32).Select(id => (long)id), ids);
			Assert.Equal(new long[] { 34, 35 }, RunningInstanceRegistry.GetExitsAfter(33).Select(exit => exit.EventId));
		}
		finally { RunningInstanceRegistry.ResetGameExitForTest(); }
	}

	[Fact]
	public async Task StatusBeforeAndAfterExitListenerPublication()
	{
		RunningInstanceRegistry.ResetForTest();
		RunningInstanceRegistry.ResetGameExitForTest();
		try
		{
			await using var harness = await LocalApiTestHarness.StartAsync(new AppConfig());
			var started = DateTimeOffset.UtcNow;
			var info = new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "cmd.exe"), "/d /c exit 22")
			{
				UseShellExecute = false,
				CreateNoWindow = true
			};
			using var process = Process.Start(info)!;
			RunningInstanceRegistry.MarkRunning("a", process);
			await process.WaitForExitAsync();
			Assert.Equal(22, process.ExitCode);
			// Model the listener continuation being delayed while the production liveness check runs.
			// IsRunning 自愈 = RequestScope.Write 在进程死亡后、RecordGameExit 前会做的事。
			Assert.False(RunningInstanceRegistry.IsRunning("a"));
			(int beforeStatus, string before) = await harness.SendAsync(HttpMethod.Get, "api/game-status?since=0");
			Assert.Equal(200, beforeStatus);
			RunningInstanceRegistry.RecordGameExit("a", process.ExitCode, started, DateTimeOffset.UtcNow);
			RunningInstanceRegistry.MarkExited("a");
			(int afterStatus, string after) = await harness.SendAsync(HttpMethod.Get, "api/game-status?since=0");
			Assert.Equal(200, afterStatus);
			output.WriteLine($"exitCode={process.ExitCode}, before={before}, after={after}");
			using var pendingResponse = JsonDocument.Parse(before);
			using var publishedResponse = JsonDocument.Parse(after);
			Assert.Equal(22, publishedResponse.RootElement.GetProperty("exits")[0].GetProperty("exitCode").GetInt32());
			string? evidence = Environment.GetEnvironmentVariable("PINEGLOW_R10_ARCH_STATUS_EVIDENCE");
			if (!string.IsNullOrWhiteSpace(evidence))
				File.WriteAllText(evidence, JsonSerializer.Serialize(new { before = pendingResponse.RootElement, after = publishedResponse.RootElement }));
		}
		finally
		{
			RunningInstanceRegistry.ResetForTest();
			RunningInstanceRegistry.ResetGameExitForTest();
		}
	}
}
