using System;
using System.Diagnostics;
using System.IO;
using Xunit;
using Xunit.Sdk;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-54 的回归：替换脚本执行器必须**有界等待**，超时即失败并报出阻塞进程。
///
/// T-56：fixture 必须跨平台。Ubuntu CI 也会跑这个测试项目，原实现无条件从
/// <c>Environment.SystemDirectory/cmd.exe</c> 复制探测器——Linux 上没有 cmd.exe，构造器
/// 直接 FileNotFoundException（CI 红 2 条）。产品只交付 win-x64，但**执行器的超时/报告逻辑
/// 是平台中立的**，所以这里平台化 fixture 而不是整条跳过：
///   - Windows：复制 cmd.exe，用 ping 挂住；
///   - Unix：复制 /bin/sleep，直接 sleep 挂住；
///   - 阻塞进程报告：Windows 用 tasklist，Unix 用 ps。
/// </summary>
public sealed class ApplyScriptProcessRunnerTests : IDisposable
{
	private readonly string _dir = Path.Combine(Path.GetTempPath(), "pg-apply-runner-" + Guid.NewGuid().ToString("N").Substring(0, 8));
	private readonly string _blockerImage;
	private readonly string _blockerArgs;
	private Process? _blocker;

	public ApplyScriptProcessRunnerTests()
	{
		Directory.CreateDirectory(_dir);
		// 唯一镜像名，避免撞上机器上真实进程。
		_blockerImage = "pg-t54-blocker-" + Guid.NewGuid().ToString("N").Substring(0, 8) + (OperatingSystem.IsWindows() ? ".exe" : "");
		string target = Path.Combine(_dir, _blockerImage);
		if (OperatingSystem.IsWindows())
		{
			File.Copy(Path.Combine(Environment.SystemDirectory, "cmd.exe"), target);
			_blockerArgs = "/c ping -n 30 127.0.0.1 >nul";
		}
		else
		{
			// Linux/macOS：/bin/sleep 一定存在；复制成唯一名字，好让 ps 能按名字定位。
			string sleep = File.Exists("/bin/sleep") ? "/bin/sleep" : "/usr/bin/sleep";
			File.Copy(sleep, target);
			File.SetUnixFileMode(target, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
			_blockerArgs = "30";
		}

		_blocker = Process.Start(new ProcessStartInfo(target, _blockerArgs)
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
		var psi = OperatingSystem.IsWindows()
			? new ProcessStartInfo("cmd.exe", "/c ping -n 30 127.0.0.1 >nul")
			: new ProcessStartInfo("/bin/sh", "-c \"sleep 30\"");
		psi.UseShellExecute = false;
		psi.CreateNoWindow = true;
		psi.RedirectStandardOutput = true;
		psi.RedirectStandardError = true;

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
