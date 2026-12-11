using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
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

	/// <summary>
	/// 列出占用目标镜像名的进程。
	///
	/// T-56：Unix 侧**不再依赖 ps**——GitHub runner 上 `ps` 连续两次给出错误结果
	/// （名字 14 字符、spawn 后等 5 秒仍报“未列出”；同一次 run 里带 1.5s 等待的
	/// 另一条用例却通过）。直接读 `/proc/<pid>/comm` 与 `/proc/<pid>/cmdline`：
	/// 不经外部进程、不受 ps 输出格式/宽度/版本影响。
	///
	/// 匹配规则：comm 全文相等（内核上限 15 字符，调用方用≤15 的名字）
	/// 或 cmdline 按 NUL 切开后任一段包含镜像名。
	/// 未命中时返回诊断：扫到的 comm 候选 + ps 原始输出，方便下次定位。
	/// </summary>
	internal static string DescribeBlockingProcesses(string exeName)
	{
		return OperatingSystem.IsWindows()
			? DescribeWindowsBlockingProcesses(exeName)
			: DescribeUnixBlockingProcesses(exeName);
	}

	private static string DescribeWindowsBlockingProcesses(string exeName)
	{
		try
		{
			var psi = new ProcessStartInfo("tasklist.exe")
			{
				Arguments = "/FO CSV /NH /FI \"IMAGENAME eq " + exeName + "\"",
				UseShellExecute = false,
				CreateNoWindow = true,
				RedirectStandardOutput = true,
				RedirectStandardError = true
			};
			using Process proc = Process.Start(psi)!;
			string output = (proc.StandardOutput.ReadToEnd() + proc.StandardError.ReadToEnd()).Trim();
			proc.WaitForExit(5000);
			return string.IsNullOrWhiteSpace(output)
				? "（tasklist 未列出该镜像：可能已退出，或镜像名与实际进程不符）"
				: output;
		}
		catch (Exception ex)
		{
			return "（无法执行 tasklist：" + ex.Message + "）";
		}
	}

	private static string DescribeUnixBlockingProcesses(string exeName)
	{
		var matches = new List<string>();
		var comms = new List<string>();
		try
		{
			foreach (string dir in Directory.EnumerateDirectories("/proc"))
			{
				string pid = Path.GetFileName(dir);
				if (pid.Length == 0 || !char.IsDigit(pid[0])) continue;

				string comm;
				try { comm = File.ReadAllText(Path.Combine(dir, "comm")).Trim(); }
				catch { continue; } // 进程已退出或无权读	
				if (comm.Length == 0) continue;

				string cmdline = string.Empty;
				try
				{
					byte[] raw = File.ReadAllBytes(Path.Combine(dir, "cmdline"));
					if (raw.Length > 0) cmdline = Encoding.UTF8.GetString(raw).Replace('\0', ' ').Trim();
				}
				catch { /* cmdline 读不到不影响 comm 匹配 */ }

				bool hit = string.Equals(comm, exeName, StringComparison.Ordinal)
					|| cmdline.Contains(exeName, StringComparison.Ordinal);
				if (hit)
				{
					matches.Add($"{pid}\t{comm}\t{cmdline}");
				}
				else if (comms.Count < 60)
				{
					comms.Add(comm);
				}
			}
		}
		catch (Exception ex)
		{
			return "（读取 /proc 失败：" + ex.Message + "）";
		}

		if (matches.Count > 0) return string.Join(Environment.NewLine, matches);

		string psRaw = TryRunPsForDiagnostics();
		string candidates = string.Join(", ", comms.Distinct().Take(40));
		return "（/proc 未列出镜像 " + exeName + "；扫到的 comm 候选："
			+ (candidates.Length == 0 ? "<空>" : candidates)
			+ "；ps 原始输出：" + (string.IsNullOrWhiteSpace(psRaw) ? "<空>" : psRaw.Trim()) + "）";
	}

	/// <summary>诊断用：仅当 /proc 未命中时才跑 ps，把原始输出带进失败消息。</summary>
	private static string TryRunPsForDiagnostics()
	{
		try
		{
			var psi = new ProcessStartInfo("ps")
			{
				Arguments = "-ww -eo pid=,comm=,args=",
				UseShellExecute = false,
				CreateNoWindow = true,
				RedirectStandardOutput = true,
				RedirectStandardError = true
			};
			using Process proc = Process.Start(psi)!;
			string raw = proc.StandardOutput.ReadToEnd() + proc.StandardError.ReadToEnd();
			proc.WaitForExit(5000);
			raw = raw.Trim();
			return raw.Length <= 2000 ? raw : raw.Substring(0, 2000) + "…";
		}
		catch (Exception ex)
		{
			return "<ps 执行失败：" + ex.Message + ">";
		}
	}

	private static string SafeResult(Task<string> task)
	{
		try { return task.Wait(5000) ? task.Result : string.Empty; }
		catch { return string.Empty; }
	}
}
