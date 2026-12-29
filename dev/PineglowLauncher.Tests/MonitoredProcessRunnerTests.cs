using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

public class MonitoredProcessRunnerTests : IDisposable
{
	private readonly string _dir = Path.Combine(Path.GetTempPath(), "pineglow-runner-" + Guid.NewGuid().ToString("N"));
	public MonitoredProcessRunnerTests() { Directory.CreateDirectory(_dir); }
	public void Dispose() { try { Directory.Delete(_dir, true); } catch { } }
	private static readonly DateTimeOffset T0 = new(2026, 12, 25, 6, 30, 0, TimeSpan.Zero);

	private static LaunchPipeline PipelineReadyForProcess()
	{
		var p = new LaunchPipeline("inst-runner");
		p.Start(T0);
		p.CompleteStep("preflight", T0.AddMilliseconds(1));
		foreach (string id in new[] { "java", "assets", "args" }) { p.BeginStep(id, T0.AddMilliseconds(2)); p.CompleteStep(id, T0.AddMilliseconds(3)); }
		return p;
	}
	private static DateTimeOffset? Probe(int pid)
	{
		try { using Process p = Process.GetProcessById(pid); return new DateTimeOffset(p.StartTime.ToUniversalTime(), TimeSpan.Zero); }
		catch (Exception ex) when (ex is ArgumentException or InvalidOperationException) { return null; }
	}

	[Fact]
	public async Task StartAsync_RealChildProcess_CompletesProcessStep_RegistersJournal_AndReconcilesExit()
	{
		var pipeline = PipelineReadyForProcess();
		var journal = new RunningProcessJournal(Path.Combine(_dir, "state"));
		// 命令换成跨平台替身（原来写死 cmd.exe，Linux 上产品代码启动即抛 Win32Exception）。
		// 本用例断言的是「真实子进程跑完一个 process 步骤、登记进 journal、退出后可对账」，与具体 shell 无关。
		(string aliveCmd, string[] aliveArgs) = CrossPlatformTestProcess.AliveCommand(TimeSpan.FromSeconds(8));
		MonitoredLaunchResult res = await MonitoredProcessRunner.StartAsync(pipeline, journal, aliveCmd, aliveArgs, _dir, T0.AddSeconds(1));
		using Process child = res.Process;
		try
		{
			Assert.True(pipeline.Succeeded);
			Assert.Equal("succeeded", pipeline.Snapshot().Phase);
			Assert.True(res.Pid > 0);
			RunningProcessEntry entry = Assert.Single(journal.Load(out _, out _));
			Assert.Equal(res.Pid, entry.Pid);
			Assert.Equal(res.StartTimeUtc, entry.StartTimeUtc);
			Assert.Equal("inst-runner", entry.InstanceId);
			RunningProcessReconcileResult alive = journal.Reconcile(Probe);
			Assert.Equal(res.Pid, Assert.Single(alive.Alive).Pid);

			child.Kill(entireProcessTree: true);
			Assert.True(child.WaitForExit(5000));
			RunningProcessReconcileResult gone = journal.Reconcile(Probe);
			Assert.Empty(gone.Alive);
			Assert.Equal("inst-runner", Assert.Single(gone.Stale).InstanceId);
			Assert.Empty(journal.Load(out _, out _));
		}
		finally { try { if (!child.HasExited) child.Kill(entireProcessTree: true); } catch { } }
	}

	[Fact]
	public async Task StartAsync_Failure_MarksProcessStepWithErrorCode_AndDoesNotRegisterJournal()
	{
		var pipeline = PipelineReadyForProcess();
		var journal = new RunningProcessJournal(Path.Combine(_dir, "state"));
		InvalidOperationException ex = await Assert.ThrowsAsync<InvalidOperationException>(() => MonitoredProcessRunner.StartAsync(pipeline, journal, Path.Combine(_dir, "no-such-runner.exe"), new[] { "--x" }, _dir, T0.AddSeconds(2)));
		Assert.StartsWith(MonitoredProcessRunner.LaunchErrorCode, ex.Message);
		LaunchPipelineSnapshot snap = pipeline.Snapshot();
		Assert.Equal("failed", snap.Phase);
		Assert.Equal("process", snap.FailedStepId);
		Assert.Equal(MonitoredProcessRunner.LaunchErrorCode, snap.ErrorCode);
		Assert.Empty(journal.Load(out _, out _));
	}
}
