using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>W2-4 第三阶段附加：用真实 Windows 子进程验证 pid+启动时间对账（启动→Alive，退出→Stale）。</summary>
public class RunningProcessJournalRealProcessTests : IDisposable
{
	private readonly string _dir = Path.Combine(Path.GetTempPath(), "pineglow-running-real-" + Guid.NewGuid().ToString("N"));
	public RunningProcessJournalRealProcessTests() { Directory.CreateDirectory(_dir); }
	public void Dispose() { try { Directory.Delete(_dir, true); } catch { } }

	private static DateTimeOffset? Probe(int pid)
	{
		try
		{
			using Process p = Process.GetProcessById(pid);
			return new DateTimeOffset(p.StartTime.ToUniversalTime(), TimeSpan.Zero);
		}
		catch (Exception ex) when (ex is ArgumentException or InvalidOperationException) { return null; }
	}

	[Fact]
	public void RealChildProcess_IsAliveWhileRunning_ThenStaleAfterExit()
	{
		var journal = new RunningProcessJournal(_dir);
		// 跨平台替身：要的只是「一个真实存活、随后退出的子进程」，与 cmd.exe 无关
		// （原来写死 cmd.exe，Linux 上直接 Win32Exception —— Ubuntu 臂 2026-12-27 起三连红之一）。
		using Process child = CrossPlatformTestProcess.StartAlive(TimeSpan.FromSeconds(8));
		try
		{
			// 等待子进程进入稳定运行态并读取真实启动时间
			DateTimeOffset started = DateTimeOffset.MinValue;
			for (int i = 0; i < 20; i++)
			{
				DateTimeOffset? t = Probe(child.Id);
				if (t.HasValue) { started = t.Value; break; }
				System.Threading.Thread.Sleep(50);
			}
			Assert.NotEqual(DateTimeOffset.MinValue, started);
			journal.Register(new RunningProcessEntry(child.Id, started, "real-inst"), DateTimeOffset.UtcNow);
			RunningProcessReconcileResult alive = journal.Reconcile(Probe);
			RunningProcessEntry live = Assert.Single(alive.Alive);
			Assert.Equal(child.Id, live.Pid);
			Assert.Equal("real-inst", live.InstanceId);
			Assert.Empty(alive.Stale);
			Assert.Single(journal.Load(out _, out _));

			child.Kill(entireProcessTree: true);
			Assert.True(child.WaitForExit(5000));
			RunningProcessReconcileResult afterExit = journal.Reconcile(Probe);
			Assert.Empty(afterExit.Alive);
			Assert.Equal("real-inst", Assert.Single(afterExit.Stale).InstanceId);
			Assert.Empty(journal.Load(out _, out _));
		}
		finally
		{
			try { if (!child.HasExited) child.Kill(entireProcessTree: true); } catch { }
		}
	}
}
