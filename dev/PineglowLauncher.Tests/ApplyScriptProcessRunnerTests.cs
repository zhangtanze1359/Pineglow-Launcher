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
///
/// T-56 第二个坑（CI run 48818903871 暴露）：Linux 的 <c>comm</c> 由内核截到 **15 字符**，
/// 长 GUID 名只剩前缀；而且刚 spawn 的子进程在 exec 完成前 <c>/proc/&lt;pid&gt;/cmdline</c>
/// 可能为空，立即查 ps 会得到“未列出”。所以：镜像名统一取 **≤ 15 字符**（comm 能完整匹配），
/// 断言前做**有界可见性等待**，不用“spawn 返回即可见”的假设。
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
		// T-56：Unix 的 comm 上限 15 字符（"pgt54blk" + 6 位十六进制 = 14），Windows 不限制但保持同一长度。
		string suffix = Guid.NewGuid().ToString("N").Substring(0, 6);
		_blockerImage = "pgt54blk" + suffix + (OperatingSystem.IsWindows() ? ".exe" : string.Empty);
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
		// T-56：spawn 返回不等于进程已可观测（exec 完成前 cmdline 可能为空）；
		// 而且 CI 上 ps 曾连续给出“未列出”，所以这里做**有界等待**并直接断言探测结果。
		// 注意：失败消息必须**条件求值**——Process.ExitCode 在进程未退出时会抛异常，
		// 写成插值字符串参数会被提前求值（本机就踩到过）。
		if (_blocker!.HasExited)
		{
			Assert.Fail($"blocker 启动后立即退出（ExitCode={_blocker.ExitCode}）：镜像 {_blockerImage}");
		}

		string report = string.Empty;
		for (int i = 0; i < 50; i++)
		{
			if (_blocker.HasExited)
			{
				Assert.Fail($"等待中 blocker 退出了（ExitCode={_blocker.ExitCode}）：镜像 {_blockerImage}");
			}
			report = ApplyScriptProcessRunner.DescribeBlockingProcesses(_blockerImage);
			if (report.Contains(_blockerImage, StringComparison.OrdinalIgnoreCase)) return;
			Thread.Sleep(100);
		}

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
