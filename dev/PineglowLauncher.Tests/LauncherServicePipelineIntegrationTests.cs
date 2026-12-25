using System;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>W2-4 第八阶段：真实 LauncherService.LaunchAsync 入口接入 LaunchPipeline/Registry 的失败可观测性。</summary>
public class LauncherServicePipelineIntegrationTests : IDisposable
{
	private readonly string _dir = Path.Combine(Path.GetTempPath(), "pineglow-ls-pipe-" + Guid.NewGuid().ToString("N"));
	public LauncherServicePipelineIntegrationTests() { Directory.CreateDirectory(_dir); LaunchSessionRegistry.ClearForTest(); }
	public void Dispose() { LaunchSessionRegistry.ClearForTest(); try { Directory.Delete(_dir, true); } catch { } }

	[Fact]
	public async Task LaunchAsync_BuildFailure_RecordsFailedPreflightPipelineInRegistry_WithErrorCode()
	{
		var service = new LauncherService(_ => { });
		var profile = new LaunchProfile
		{
			InstanceId = "inst-pipeline-1",
			GameDirectory = _dir,
			JavaPath = Path.Combine(_dir, "no-such-java.exe"),
			VersionId = "1.20.4",
			MaxMemoryMb = 2048,
			WindowWidth = 854,
			WindowHeight = 480,
			PlayerName = "Tester",
		};
		await Assert.ThrowsAnyAsync<Exception>(() => service.LaunchAsync(profile));
		LaunchPipelineSnapshot? snap = LaunchSessionRegistry.Get("inst-pipeline-1");
		Assert.NotNull(snap);
		Assert.Equal("failed", snap!.Phase);
		Assert.Equal("preflight", snap.FailedStepId);
		Assert.Equal("PG-LAUNCH-BUILD", snap.ErrorCode);
		Assert.Equal("inst-pipeline-1", snap.InstanceId);
		Assert.All(snap.Steps.Skip(1), s => Assert.Equal(LaunchStepStatus.Skipped, s.Status));
	}

	[Fact]
	public void Registry_SubjectKeyFallsBackToVersion_AndJournalOnlyForRealInstance()
	{
		Assert.Equal("inst-a", LaunchSessionRegistry.SubjectKey(new LaunchProfile { InstanceId = "inst-a", VersionId = "1.20.4", GameDirectory = _dir }));
		Assert.Equal("1.20.4", LaunchSessionRegistry.SubjectKey(new LaunchProfile { VersionId = "1.20.4", GameDirectory = _dir }));
		Assert.Null(LaunchSessionRegistry.JournalFor(new LaunchProfile { VersionId = "1.20.4", GameDirectory = _dir }));
		RunningProcessJournal? journal = LaunchSessionRegistry.JournalFor(new LaunchProfile { InstanceId = "inst-a", GameDirectory = _dir });
		Assert.NotNull(journal);
		Assert.Equal(Path.Combine(_dir, "logs", ".pineglow", "running.json"), journal!.StatePath);
		Assert.Null(LaunchSessionRegistry.Get("missing"));
	}
}
