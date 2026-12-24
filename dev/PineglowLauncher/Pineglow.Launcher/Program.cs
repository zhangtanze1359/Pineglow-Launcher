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

/// <summary>
/// 命名互斥：同一安装目录 + 当前用户会话只允许一个实例。
/// 名称带安装路径哈希，避免两份不同安装互相抢锁；Local\ 前缀按登录会话隔离。
/// </summary>
public sealed class SingleInstanceGuard : IDisposable
{
	private readonly Mutex _mutex;
	private bool _held;

	public string MutexName { get; }

	public SingleInstanceGuard(string installDirectory, string? scope = null)
	{
		MutexName = (scope ?? "Local") + "\\PineglowLauncher." + InstallHash(installDirectory);
		_mutex = new Mutex(false, MutexName);
	}

	public bool TryAcquire(TimeSpan? timeout = null)
	{
		if (_held) return true;
		int ms = (int)Math.Max(0, (timeout ?? TimeSpan.Zero).TotalMilliseconds);
		try
		{
			_held = _mutex.WaitOne(ms);
			return _held;
		}
		catch (AbandonedMutexException)
		{
			// 上一个实例异常退出：锁已归本进程所有，照常继续。
			_held = true;
			return true;
		}
	}

	public static string InstallHash(string installDirectory)
	{
		string normalized = Path.GetFullPath(installDirectory).TrimEnd('\\', '/').ToLowerInvariant();
		byte[] hash = SHA256.HashData(Encoding.UTF8.GetBytes(normalized));
		return Convert.ToHexString(hash).Substring(0, 12);
	}

	public void Dispose()
	{
		if (_held)
		{
			try { _mutex.ReleaseMutex(); } catch { }
			_held = false;
		}
		_mutex.Dispose();
	}
}

/// <summary>第二次启动时把已有实例的窗口带到前台；不移动、不缩小旧窗口。</summary>
public interface IExistingInstanceActivator
{
	bool Activate();
}

public static class SingleInstanceStartup
{
	/// <summary>返回 true 表示本进程是重复实例、应直接退出。</summary>
	public static bool HandleSecondInstance(IExistingInstanceActivator activator, Action<string> log)
	{
		bool activated = activator.Activate();
		log(activated
			? "[single-instance] 已有实例：已尝试激活其窗口，本进程退出"
			: "[single-instance] 已有实例：未找到可激活窗口，本进程退出");
		return true;
	}
}

/// <summary>Win32 实现：按同 exe 路径找可见顶层窗口并恢复/前置。</summary>
public sealed class Win32ExistingInstanceActivator : IExistingInstanceActivator
{
	private const uint SW_RESTORE = 9;
	private const int GWL_STYLE = -16;

	[DllImport("user32.dll")]
	private static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);

	[DllImport("user32.dll")]
	private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);

	[DllImport("user32.dll")]
	private static extern bool IsWindowVisible(IntPtr hWnd);

	[DllImport("user32.dll", CharSet = CharSet.Unicode)]
	private static extern int GetWindowTextLengthW(IntPtr hWnd);

	[DllImport("user32.dll")]
	private static extern bool ShowWindowAsync(IntPtr hWnd, uint showCommand);

	[DllImport("user32.dll")]
	private static extern bool SetForegroundWindow(IntPtr hWnd);

	private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

	public bool Activate()
	{
		string? ownPath = Environment.ProcessPath;
		if (string.IsNullOrEmpty(ownPath)) return false;
		string fullPath = Path.GetFullPath(ownPath);
		int currentPid = Environment.ProcessId;
		bool activated = false;

		EnumWindows((hWnd, _) =>
		{
			if (!IsWindowVisible(hWnd)) return true;
			if (GetWindowTextLengthW(hWnd) == 0) return true;
			uint pid;
			if (GetWindowThreadProcessId(hWnd, out pid) == 0 || (int)pid == currentPid) return true;
			try
			{
				string? otherPath = Process.GetProcessById((int)pid).MainModule?.FileName;
				if (otherPath == null || !string.Equals(Path.GetFullPath(otherPath), fullPath, StringComparison.OrdinalIgnoreCase))
					return true;
			}
			catch
			{
				return true;
			}

			ShowWindowAsync(hWnd, SW_RESTORE);
			SetForegroundWindow(hWnd);
			activated = true;
			return false;
		}, IntPtr.Zero);

		return activated;
	}
}

/// <summary>
/// 启动期异常的可读提示：写用户可写日志并弹窗，不再把详细信息写进 exe 旁只读目录。
/// </summary>
public static class StartupFailureReporter
{
	[DllImport("user32.dll", CharSet = CharSet.Unicode)]
	private static extern int MessageBoxW(IntPtr hWnd, string text, string caption, uint type);

	public static string BuildMessage(Exception ex)
	{
		string text = ex.ToString();
		if (text.Contains("WebView2", StringComparison.OrdinalIgnoreCase) ||
			text.Contains("CoreWebView2", StringComparison.OrdinalIgnoreCase))
		{
			return "松光启动器无法初始化内置浏览器（WebView2）。\n\n" +
				"请安装 Microsoft Edge WebView2 Runtime（Evergreen），然后重新启动。\n" +
				"如果已安装仍失败，请查看日志：%LOCALAPPDATA%\\PineglowLauncher\\logs\\startup-error.log";
		}

		if (ex is System.Net.HttpListenerException || text.Contains("HttpListener", StringComparison.OrdinalIgnoreCase) ||
			text.Contains("端口", StringComparison.Ordinal))
		{
			return "松光启动器的本地服务无法启动：端口被占用或没有权限。\n\n" +
				"启动器会自动尝试备用端口；若仍失败，请关闭占用 48123 端口的程序，" +
				"或设置环境变量 PINEGLOW_API_PORT 换一个端口后重试。\n" +
				"日志：%LOCALAPPDATA%\\PineglowLauncher\\logs\\startup-error.log";
		}

		return "松光启动器启动失败。\n\n" + ex.Message +
			"\n\n日志：%LOCALAPPDATA%\\PineglowLauncher\\logs\\startup-error.log";
	}

	public static string ErrorLogPath()
	{
		string root = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
		if (string.IsNullOrWhiteSpace(root))
			root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".pineglow");
		return Path.Combine(root, "PineglowLauncher", "logs", "startup-error.log");
	}

	public static void Report(Exception ex)
	{
		string message = BuildMessage(ex);
		try
		{
			string path = ErrorLogPath();
			Directory.CreateDirectory(Path.GetDirectoryName(path)!);
			File.AppendAllText(path, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss zzz") + Environment.NewLine + ex + Environment.NewLine + Environment.NewLine);
		}
		catch
		{
		}

		Console.Error.WriteLine(message);
		try
		{
			if (OperatingSystem.IsWindows())
				MessageBoxW(IntPtr.Zero, message, "松光启动器无法启动", 0x00000010u);
		}
		catch
		{
		}
	}
}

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
