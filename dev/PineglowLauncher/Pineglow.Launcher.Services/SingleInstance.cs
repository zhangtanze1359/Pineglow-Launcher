using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

// 2026-12-27（P0.5 / P1 前置）：单实例、重复实例激活、启动失败提示从 Avalonia 宿主
//（Pineglow.Launcher/Program.cs）搬进宿主无关的服务层，WinUI 宿主可直接复用。
// 命名空间仍是 Pineglow.Launcher，既有调用点与测试无需改动。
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

