using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-100：退出码/退出时间在 Dispose 之前固化，上层只读快照，消除
/// LauncherService 后台 Dispose 与 Launch.cs 读 ExitCode 的竞态；非零必写转储。
/// </summary>
public sealed class LaunchExitSnapshotTests : IDisposable
{
	private readonly string _root = Path.Combine(Path.GetTempPath(), "pg-exit-" + Guid.NewGuid().ToString("N").Substring(0, 8));

	public LaunchExitSnapshotTests() => Directory.CreateDirectory(_root);

	public void Dispose()
	{
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	private static Process StartExitProcess(int exitCode)
	{
		ProcessStartInfo psi;
		if (OperatingSystem.IsWindows())
		{
			psi = new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "cmd.exe"), "/c exit " + exitCode);
		}
		else
		{
			psi = new ProcessStartInfo("/bin/sh", "-c \"exit " + exitCode + "\"");
		}
		psi.UseShellExecute = false;
		psi.CreateNoWindow = true;
		psi.RedirectStandardOutput = true;
		psi.RedirectStandardError = true;
		return Process.Start(psi) ?? throw new InvalidOperationException("无法启动测试进程");
	}

	[Fact]
	public async Task WaitAndCacheExit_ConcurrentWaiters_AllSeeExitCodeEvenWhenDisposedRightAfter()
	{
		for (int round = 0; round < 5; round++)
		{
			Process process = StartExitProcess(7);
			try
			{
				DateTimeOffset started = DateTimeOffset.UtcNow;
				// 与 LaunchAsync 一样先建槽并开始等待（同步执行到 WaitForExitAsync 前）。
				Task<LauncherService.ProcessExitSnapshot> observer = LauncherService.WaitAndCacheExitAsync(process);
				// 退出一旦被观察完成就立刻 Dispose，模拟真实后台任务。
				Task dispose = Task.Run(async () =>
				{
					await observer;
					process.Dispose();
				});
				// 9 个并发读取方（对应实测 1/9 漏 dump 的竞态场景）。
				var waiters = Enumerable.Range(0, 9)
					.Select(_ => Task.Run(() => LauncherService.WaitForExitSnapshotAsync(process)))
					.ToArray();
				LauncherService.ProcessExitSnapshot[] results = await Task.WhenAll(waiters);
				LauncherService.ProcessExitSnapshot observed = await observer;
				await dispose;

				Assert.Equal(7, observed.ExitCode);
				Assert.All(results, r =>
				{
					Assert.Equal(7, r.ExitCode);
					Assert.True(r.ExitedAt >= started);
				});
			}
			finally
			{
				try { process.Dispose(); } catch { }
			}
		}
	}

	[Fact]
	public async Task NineConcurrentExits_AllHaveCachedNonZeroCode_AndAllWriteDumps()
	{
		var processes = new List<(Process Proc, Task<LauncherService.ProcessExitSnapshot> Observer, DateTimeOffset Started)>();
		try
		{
			for (int i = 0; i < 9; i++)
			{
				Process p = StartExitProcess(3);
				DateTimeOffset started = DateTimeOffset.UtcNow;
				Task<LauncherService.ProcessExitSnapshot> observer = LauncherService.WaitAndCacheExitAsync(p);
				_ = Task.Run(async () =>
				{
					await observer;
					p.Dispose();
				});
				processes.Add((p, observer, started));
			}
			LauncherService.ProcessExitSnapshot[] snaps = await Task.WhenAll(processes.Select(x => x.Observer));

			for (int i = 0; i < snaps.Length; i++)
			{
				LauncherService.ProcessExitSnapshot snap = snaps[i];
				Assert.NotNull(snap.ExitCode);
				Assert.Equal(3, snap.ExitCode);
				string dir = Path.Combine(_root, "inst-" + i);
				Directory.CreateDirectory(dir);
				string? dump = CrashDumpService.TryWriteForExit(dir, "inst-" + i, "实例" + i, 1000 + i, snap, processes[i].Started, Path.Combine(_root, "dumps"));
				Assert.NotNull(dump);
				Assert.True(File.Exists(dump), "第 " + i + " 次退出漏写 dump");
				using JsonDocument json = JsonDocument.Parse(File.ReadAllText(dump!));
				Assert.Equal(3, json.RootElement.GetProperty("exitCode").GetInt32());
				Assert.Equal(1000 + i, json.RootElement.GetProperty("pid").GetInt32());
			}
		}
		finally
		{
			foreach (var item in processes)
			{
				try { item.Proc.Dispose(); } catch { }
			}
		}
	}

	[Fact]
	public async Task TryWriteForExit_NonZeroWritesDump_NormalZeroWritesNothing_UnknownWritesMinusOne()
	{
		Process process = StartExitProcess(5);
		DateTimeOffset started = DateTimeOffset.UtcNow;
		Task<LauncherService.ProcessExitSnapshot> observer = LauncherService.WaitAndCacheExitAsync(process);
		LauncherService.ProcessExitSnapshot exit = await observer;
		process.Dispose();
		Assert.Equal(5, exit.ExitCode);

		// 非零 → 必写 dump，且 exitedAt/startedAt 来自快照
		string? dump = CrashDumpService.TryWriteForExit(_root, "i1", "名称", 4321, exit, started, Path.Combine(_root, "dumps"));
		Assert.NotNull(dump);
		Assert.True(File.Exists(dump));
		using (JsonDocument json = JsonDocument.Parse(File.ReadAllText(dump!)))
		{
			Assert.Equal(5, json.RootElement.GetProperty("exitCode").GetInt32());
			// t53 #9：转储时间戳统一本地时区（与日志正文/文件名一致），不再一个 Z 一个 +08:00
			string exitedText = json.RootElement.GetProperty("exitedAt").GetString()!;
			string startedText = json.RootElement.GetProperty("startedAt").GetString()!;
			Assert.Equal(CrashDumpService.FormatIsoLocal(exit.ExitedAt), exitedText);
			Assert.Equal(CrashDumpService.FormatIsoLocal(started), startedText);
			// 不能只「等于同一个 helper」就算过：两个时间戳必须带同一个本地偏移（Z 结尾或两者偏移不同都判红）
			string localOffset = TimeZoneInfo.Local.GetUtcOffset(exit.ExitedAt)
				.ToString(@"\+hh\:mm", System.Globalization.CultureInfo.InvariantCulture);
			Assert.EndsWith(localOffset, exitedText, StringComparison.Ordinal);
			Assert.EndsWith(localOffset, startedText, StringComparison.Ordinal);
			Assert.DoesNotContain("Z", exitedText[^1].ToString(), StringComparison.Ordinal);
		}

		// 0 → 不写
		Directory.CreateDirectory(Path.Combine(_root, "zero"));
		string zeroDir = Path.Combine(_root, "zero");
		string? none = CrashDumpService.TryWriteForExit(zeroDir, "i2", "正常退出", 1, new LauncherService.ProcessExitSnapshot(0, DateTimeOffset.UtcNow), started, Path.Combine(_root, "dumps"));
		Assert.Null(none);
		Assert.False(Directory.Exists(Path.Combine(zeroDir, "crash-reports")));

		// 未知退出码 null → 按异常写 dump（exitCode=-1），保证不漏
		Directory.CreateDirectory(Path.Combine(_root, "unknown"));
		string unknownDir = Path.Combine(_root, "unknown");
		string? unknown = CrashDumpService.TryWriteForExit(unknownDir, "i3", "未知退出", 2, new LauncherService.ProcessExitSnapshot(null, DateTimeOffset.UtcNow), started, Path.Combine(_root, "dumps"));
		Assert.NotNull(unknown);
		Assert.True(File.Exists(unknown));
		using (JsonDocument json = JsonDocument.Parse(File.ReadAllText(unknown!)))
		{
			Assert.Equal(-1, json.RootElement.GetProperty("exitCode").GetInt32());
		}
	}

	[Fact]
	public async Task WaitForExitSnapshotAsync_UntrackedProcess_StillReturnsCachedCode()
	{
		Process process = StartExitProcess(9);
		try
		{
			LauncherService.ProcessExitSnapshot snap = await LauncherService.WaitForExitSnapshotAsync(process);
			Assert.Equal(9, snap.ExitCode);
			Assert.True(snap.ExitedAt > DateTimeOffset.MinValue);
		}
		finally
		{
			try { process.Dispose(); } catch { }
		}
	}
}
