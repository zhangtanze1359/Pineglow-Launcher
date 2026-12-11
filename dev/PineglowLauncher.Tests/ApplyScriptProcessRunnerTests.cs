using System;
using System.Diagnostics;
using System.IO;
using Xunit;
using Xunit.Sdk;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-54 的回归：替换脚本执行器必须**有界等待**，超时即失败并报出阻塞进程。
///
/// 这两条不依赖真宿主：用一份改名的 cmd.exe 当“目标镜像”，
/// 验证 tasklist 报告确实能点名阻塞者，以及 runner 在超时后快速抛错（而不是等 300 秒）。
/// </summary>
public sealed class ApplyScriptProcessRunnerTests : IDisposable
{
	private readonly string _dir = Path.Combine(Path.GetTempPath(), "pg-apply-runner-" + Guid.NewGuid().ToString("N").Substring(0, 8));
	private readonly string _blockerImage;
	private Process? _blocker;

	public ApplyScriptProcessRunnerTests()
	{
		Directory.CreateDirectory(_dir);
		// 唯一镜像名，避免撞上机器上真实进程；复制 cmd.exe 而不是依赖任何外部工具。
		_blockerImage = "pg-t54-blocker-" + Guid.NewGuid().ToString("N").Substring(0, 8) + ".exe";
		string source = Path.Combine(Environment.SystemDirectory, "cmd.exe");
		string target = Path.Combine(_dir, _blockerImage);
		File.Copy(source, target);
		_blocker = Process.Start(new ProcessStartInfo(target, "/c ping -n 30 127.0.0.1 >nul")
		{
			UseShellExecute = false,
			CreateNoWindow = true,
			RedirectStandardOutput = true,
			RedirectStandardError = true
		});
		Assert.NotNull(_blocker);
	}

	public void Dispose()
	{
		try { if (_blocker != null && !_blocker.HasExited) _blocker.Kill(entireProcessTree: true); } catch { }
		try { _blocker?.Dispose(); } catch { }
		try { if (Directory.Exists(_dir)) Directory.Delete(_dir, true); } catch { }
	}

	[Fact]
	public void DescribeBlockingProcesses_NamesTheRunningImage()
	{
		string report = ApplyScriptProcessRunner.DescribeBlockingProcesses(_blockerImage);

		Assert.Contains(_blockerImage, report, StringComparison.OrdinalIgnoreCase);
	}

	[Fact]
	public void Run_WhenScriptExceedsTimeout_FailsFastAndReportsTheBlocker()
	{
		var psi = new ProcessStartInfo("cmd.exe", "/c ping -n 30 127.0.0.1 >nul")
		{
			UseShellExecute = false,
			CreateNoWindow = true,
			RedirectStandardOutput = true,
			RedirectStandardError = true
		};

		Stopwatch watch = Stopwatch.StartNew();
		XunitException ex = Assert.Throws<XunitException>(() =>
			ApplyScriptProcessRunner.Run(psi, _blockerImage, timeoutMs: 1500));
		watch.Stop();

		// 必须“快速失败”：远小于脚本自身的 300 秒等待。
		Assert.True(watch.Elapsed < TimeSpan.FromSeconds(30), $"超时失败耗时 {watch.Elapsed}，应在秒级返回");
		Assert.Contains("没有结束", ex.Message);
		Assert.Contains(_blockerImage, ex.Message, StringComparison.OrdinalIgnoreCase);
	}
}
