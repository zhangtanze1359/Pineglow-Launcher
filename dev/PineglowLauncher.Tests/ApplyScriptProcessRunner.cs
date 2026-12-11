using System;
using System.Diagnostics;
using System.Linq;
using System.Threading.Tasks;
using Pineglow.Launcher.Services;
using Xunit.Sdk;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-54：真实执行替换脚本的统一入口，**带测试侧超时**。
///
/// 原做法是 <c>proc.StandardOutput.ReadToEnd()</c> + <c>proc.WaitForExit(30000)</c>：
/// <c>ReadToEnd</c> 会一直阻塞到子进程关闭 stdout，而脚本自身最多会等目标镜像退出
/// <see cref="UpdateService.MaxRunningProcessWaitIterations"/>（300）秒——所以 30s 的
/// <c>WaitForExit</c> 根本没机会生效。机器上只要真宿主（<c>Pineglow.Launcher.exe</c> 等）
/// 在跑，每条用例就要白等约 300 秒。
///
/// 现在：异步读输出 + 有界等待；超时即杀掉进程树并**报出阻塞进程**（tasklist），
/// 让失败原因一眼可见，而不是“测试跑了一整天”。
/// </summary>
internal static class ApplyScriptProcessRunner
{
	/// <summary>测试侧上限。必须明显小于脚本自身的 300 秒等待，才能在“真宿主占着”时快速失败。</summary>
	internal const int DefaultTimeoutMs = 60_000;

	/// <summary>
	/// 启动并等待脚本结束；超时抛 <see cref="XunitException"/>（含阻塞进程清单）。
	/// 返回 stdout + stderr 的合并文本。
	/// </summary>
	internal static string Run(ProcessStartInfo psi, string targetExeName, int timeoutMs = DefaultTimeoutMs)
	{
		using Process proc = Process.Start(psi)
			?? throw new InvalidOperationException("无法启动替换脚本进程：" + psi.FileName);

		Task<string> stdout = proc.StandardOutput.ReadToEndAsync();
		Task<string> stderr = proc.StandardError.ReadToEndAsync();

		if (!proc.WaitForExit(timeoutMs))
		{
			string blockers = DescribeBlockingProcesses(targetExeName);
			try { proc.Kill(entireProcessTree: true); } catch { /* 进程可能刚好退出 */ }
			try { proc.WaitForExit(5000); } catch { }
			string partial = (SafeResult(stdout) + SafeResult(stderr)).Trim();
			throw new XunitException(
				$"替换脚本在 {timeoutMs / 1000} 秒内没有结束，判定为失败（脚本会等待目标镜像「{targetExeName}」退出，"
				+ $"自身上限 {UpdateService.MaxRunningProcessWaitIterations} 秒）。阻塞进程：{blockers}"
				+ (partial.Length == 0 ? string.Empty : $"；脚本已输出：{partial}"));
		}

		return SafeResult(stdout) + SafeResult(stderr);
	}

	/// <summary>用 tasklist（Windows）或 ps（Unix）列出占用目标镜像名的进程。CSV / args 均不截断长文件名。</summary>
	internal static string DescribeBlockingProcesses(string exeName)
	{
		try
		{
			ProcessStartInfo psi = OperatingSystem.IsWindows()
				? new ProcessStartInfo("tasklist.exe")
				{
					Arguments = "/FO CSV /NH /FI \"IMAGENAME eq " + exeName + "\"",
					UseShellExecute = false,
					CreateNoWindow = true,
					RedirectStandardOutput = true,
					RedirectStandardError = true
				}
				: new ProcessStartInfo("ps")
				{
					// T-56：Ubuntu CI 也会跑这套测试，没有 tasklist；用 ps 列出 PID + comm + 完整命令行。
					// 两个平台差异必须在这里处理：
					//   1. Linux 的 comm 由内核截到 15 字符（长 GUID 名只剩前缀），所以**调用方要用 ≤15 的名字**；
					//   2. ps 默认按屏宽截断，加 -ww 才是无限宽（CI 非 tty 时默认宽度不一定等于无限）；
					//      同时列出 comm，即使 args 因 exec 尚未完成暂时为空，短名字仍能命中 comm。
					Arguments = "-ww -eo pid=,comm=,args=",
					UseShellExecute = false,
					CreateNoWindow = true,
					RedirectStandardOutput = true,
					RedirectStandardError = true
				};
			using Process proc = Process.Start(psi)!;
			string raw = proc.StandardOutput.ReadToEnd() + proc.StandardError.ReadToEnd();
			proc.WaitForExit(5000);

			if (OperatingSystem.IsWindows())
			{
				string output = raw.Trim();
				return string.IsNullOrWhiteSpace(output)
					? "（tasklist 未列出该镜像：可能已退出，或镜像名与实际进程不符）"
					: output;
			}

			string[] matches = raw.Split('\n', StringSplitOptions.RemoveEmptyEntries)
				.Select(line => line.Trim())
				.Where(line => line.Contains(exeName, StringComparison.Ordinal))
				.ToArray();
			return matches.Length == 0
				? "（ps 未列出该镜像：可能已退出，或镜像名与实际进程不符）"
				: string.Join(Environment.NewLine, matches);
		}
		catch (Exception ex)
		{
			return "（无法执行进程列表命令：" + ex.Message + "）";
		}
	}

	private static string SafeResult(Task<string> task)
	{
		try { return task.Wait(5000) ? task.Result : string.Empty; }
		catch { return string.Empty; }
	}
}
