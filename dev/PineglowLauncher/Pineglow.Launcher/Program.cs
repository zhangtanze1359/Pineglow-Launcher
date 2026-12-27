using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using Avalonia;
using Avalonia.Logging;

namespace Pineglow.Launcher;

internal static class Program
{
	[STAThread]
	public static void Main(string[] args)
	{
		// OPEN-08 诊断入口：让**发布产物自身**报告它是否带有构建期注入的 CurseForge Key。
		//
		// 为什么需要它：单文件 + EnableCompressionInSingleFile=true 会把主程序集压缩进包内，
		// 外部脚本（含 CI）无法用明文扫描判断 EXE 里到底有没有 Key（2026-11-24 复核实测）。
		// 直接问 EXE 自己是最可靠的判定 —— 它运行的就是将要发给用户的那份二进制。
		//
		// 契约：
		//   --print-curseforge-key-status   →  stdout 打印单行 "curseforge-key=present|absent"
		//                                     退出码 0 = present，2 = absent。
		//   **绝不输出 Key 的值或长度**，只回答"有没有"。
		// 该参数存在时**不启动 GUI**，也不初始化任何 Avalonia 组件。
		if (IsCurseForgeKeyStatusQuery(args))
		{
			Environment.Exit(PrintCurseForgeKeyStatus());
			return;
		}

		// R2 / W1-1 诊断入口：报告本机 WebView2 Runtime 预检结果（与启动时同一套探测逻辑）。
		// 输出单行 "webview2=present|missing|unknown"；退出码 0=present、2=missing、3=unknown。
		// 只读本地注册表/环境变量，**不启动 GUI、不发起网络请求、不安装任何组件**。
		if (IsWebView2StatusQuery(args))
		{
			Environment.Exit(PrintWebView2Status());
			return;
		}

		// Issue #6：正常 GUI 启动才拿单实例锁；诊断参数必须能在已有实例运行时照常执行。
		using var instanceGuard = new SingleInstanceGuard(AppContext.BaseDirectory);
		if (!instanceGuard.TryAcquire())
		{
			SingleInstanceStartup.HandleSecondInstance(new Win32ExistingInstanceActivator(), Console.Error.WriteLine);
			return;
		}

		try
		{
			BuildAvaloniaApp().StartWithClassicDesktopLifetime(args);
		}
		catch (Exception ex)
		{
			StartupFailureReporter.Report(ex);
			Environment.ExitCode = 1;
		}
	}

	public static AppBuilder BuildAvaloniaApp()
	{
		return AppBuilder.Configure<App>().UsePlatformDetect().WithInterFont()
			.LogToTrace(LogEventLevel.Warning);
	}

	/// <summary>诊断参数的开关名。CI 与发布门槛按这个名字调用。</summary>
	public const string CurseForgeKeyStatusArg = "--print-curseforge-key-status";

	/// <summary>R2 / W1-1：WebView2 Runtime 预检状态诊断参数。</summary>
	public const string WebView2StatusArg = "--print-webview2-status";

	private static bool IsWebView2StatusQuery(string[] args)
	{
		foreach (string a in args)
		{
			if (string.Equals(a, WebView2StatusArg, StringComparison.OrdinalIgnoreCase))
			{
				return true;
			}
		}
		return false;
	}

	/// <summary>打印 WebView2 Runtime 预检状态。只输出状态名，不输出本机路径或用户标识。</summary>
	private static int PrintWebView2Status()
	{
		WebView2RuntimeProbeResult probe = WebView2RuntimeProbe.ProbeDefault();
		string token = probe.State == WebView2RuntimeState.Present
			? "present"
			: probe.State == WebView2RuntimeState.Missing ? "missing" : "unknown";
		Console.Out.WriteLine("webview2=" + token);
		Console.Out.Flush();
		return token == "present" ? 0 : token == "missing" ? 2 : 3;
	}

	private static bool IsCurseForgeKeyStatusQuery(string[] args)
	{
		foreach (string a in args)
		{
			if (string.Equals(a, CurseForgeKeyStatusArg, StringComparison.OrdinalIgnoreCase))
			{
				return true;
			}
		}
		return false;
	}

	/// <summary>
	/// 打印本进程所在程序集的 CurseForge Key 状态。**只报有/无，不报值、不报长度。**
	/// 返回退出码：0 = present，2 = absent。
	///
	/// 判定用 <see cref="CurseForgeKeyDefaults.ProvidedAtBuildTime"/>，
	/// 它内部已做 Trim —— 因此"只含空白的 Key"会被正确判为 absent（2026-11-24 复核反证过的情形）。
	/// </summary>
	private static int PrintCurseForgeKeyStatus()
	{
		bool present;
		try
		{
			present = Pineglow.Launcher.Services.CurseForgeKeyDefaults.ProvidedAtBuildTime;
		}
		catch
		{
			// 读元数据失败按 absent 处理，与运行期行为一致（产品会走缺 Key 引导）。
			present = false;
		}

		Console.Out.WriteLine("curseforge-key=" + (present ? "present" : "absent"));
		Console.Out.Flush();
		return present ? 0 : 2;
	}
}
