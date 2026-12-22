using System;
using System.IO;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Text.Json;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Interactivity;
using Avalonia.Media;
using Avalonia.Platform;
using Avalonia.Threading;
using Pineglow.Launcher.Services;

namespace Pineglow.Launcher.Views.Shell;

/// <summary>
/// WebView2 用户数据目录：固定在用户可写的 LOCALAPPDATA，绝不放在 exe 旁
/// （exe 可能在 Program Files、只读盘或 U 盘；多开时还会互锁）。
/// </summary>
public static class WebViewUserData
{
	public static string Resolve(string? localAppData = null, string? userProfile = null)
	{
		string local = localAppData
			?? Environment.GetEnvironmentVariable("LOCALAPPDATA")
			?? Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
		if (!string.IsNullOrWhiteSpace(local))
			return Path.Combine(local, "PineglowLauncher", "WebView2");

		string profile = userProfile
			?? Environment.GetEnvironmentVariable("USERPROFILE")
			?? Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
		if (!string.IsNullOrWhiteSpace(profile))
			return Path.Combine(profile, ".pineglow", "WebView2");

		// 两个环境目录都拿不到（极受限环境）：仍不回到 exe 旁，使用临时目录保证可写。
		return Path.Combine(Path.GetTempPath(), "PineglowLauncher", "WebView2");
	}

	public static string EnsureDefault()
	{
		string path = Resolve();
		Directory.CreateDirectory(path);
		return path;
	}
}

public sealed partial class WebShellWindow : Window, ILauncherWindowTarget
{
	/// <summary>标题里附带的启动提示（最小化后用户仍能在任务栏看到，属于「不静默」的兜底）。</summary>
	private string _launchNotice = string.Empty;
	[DllImport("user32.dll")]
	private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int x, int y, int cx, int cy, uint flags);

	[DllImport("user32.dll")]
	private static extern bool GetCursorPos(out POINT pt);

	[DllImport("user32.dll")]
	private static extern bool GetWindowRect(IntPtr hWnd, out RECT rc);

	[DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
	private static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int nIndex);

	[DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")]
	private static extern IntPtr SetWindowLongPtr(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

	[DllImport("user32.dll")]
	private static extern int CallWindowProc(IntPtr lpPrevWndFunc, IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

	[DllImport("dwmapi.dll")]
	private static extern int DwmSetWindowAttribute(IntPtr hWnd, int attr, ref int attrValue, int attrSize);

	// Win11 圆角：DWMWA_WINDOW_CORNER_PREFERENCE = 33, DWMWCP_ROUND = 2
	private const int DWMWA_WINDOW_CORNER_PREFERENCE = 33;
	private const int DWMWCP_ROUND = 2;

	private void ApplyRoundedCorners()
	{
		IntPtr handle = TryGetPlatformHandle()?.Handle ?? IntPtr.Zero;
		if (handle == IntPtr.Zero)
		{
			return;
		}

		try
		{
			int pref = DWMWCP_ROUND;
			// 仅 Win11 (build 22000+) 支持；旧系统调用无害返回错误码，忽略即可
			DwmSetWindowAttribute(handle, DWMWA_WINDOW_CORNER_PREFERENCE, ref pref, sizeof(int));
		}
		catch
		{
			// 非 Windows 或旧系统：忽略
		}
	}

	[StructLayout(LayoutKind.Sequential)]
	private struct POINT
	{
		public int X;
		public int Y;
	}

	[StructLayout(LayoutKind.Sequential)]
	private struct RECT
	{
		public int Left;
		public int Top;
		public int Right;
		public int Bottom;
	}

	private delegate IntPtr Win32WndProc(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

	private const uint SWP_NOSIZE = 0x0001;
	private const uint SWP_NOZORDER = 0x0004;

	private const int GWLP_WNDPROC = -4;
	private const uint WM_NCHITTEST = 0x0084;
	private const int HTLEFT = 10;
	private const int HTRIGHT = 11;
	private const int HTTOP = 12;
	private const int HTTOPLEFT = 13;
	private const int HTTOPRIGHT = 14;
	private const int HTBOTTOM = 15;
	private const int HTBOTTOMLEFT = 16;
	private const int HTBOTTOMRIGHT = 17;
	private const int RESIZE_BORDER_PX = 8;

	private IntPtr _prevWndProc;
	private Win32WndProc? _wndProcDelegate;

	private IPlatformSettings? _platformSettings;
	private bool _dragging;
	private int _dragBaseX;
	private int _dragBaseY;
	private int _dragGrabX;
	private int _dragGrabY;

	public WebShellWindow()
	{
		InitializeComponent();
		ApplyWindowSurfaceForTheme(SystemThemeService.GetCurrent());
		Opened += OnWindowOpenedAsync;
		Closed += (_, _) =>
		{
			UnsubscribeSystemTheme();
			RestoreWindowProc();
		};
	}

	/// <summary>
	/// Issue #7 P0-#1：启动成功后最小化启动器，让出前台给游戏窗口。
	/// 必须由宿主（<c>LaunchFocusCoordinator</c>）在 UI 线程调用，不能在后台线程直接改窗口状态。
	/// </summary>
	public void MinimizeLauncher()
	{
		WindowState = WindowState.Minimized;
		LauncherLog.Info("[focus] 启动器已最小化（启动成功）");
	}

	/// <summary>
	/// 启动结果提示：成功/失败都写日志并挂到标题上（最小化后任务栏仍可见），
	/// 避免「最小化了但游戏没前置」这种静默失败。
	/// </summary>
	public void SetLaunchNotice(string notice)
	{
		_launchNotice = notice ?? string.Empty;
		LauncherLog.Info("[focus] 提示：" + _launchNotice);
		Title = _launchNotice.Length == 0 ? LauncherTitle : LauncherTitle + " · " + _launchNotice;
	}

	private const string LauncherTitle = "松光启动器";

	private void SubscribeSystemTheme()
	{
		_platformSettings = Application.Current?.PlatformSettings;
		if (_platformSettings != null)
		{
			_platformSettings.ColorValuesChanged += OnPlatformColorValuesChanged;
		}
	}

	private void UnsubscribeSystemTheme()
	{
		if (_platformSettings != null)
		{
			_platformSettings.ColorValuesChanged -= OnPlatformColorValuesChanged;
			_platformSettings = null;
		}
	}

	private void ApplyWindowSurfaceForTheme(SystemThemeInfo info)
	{
		Background = info.Variant == "light"
			? new SolidColorBrush(Color.Parse("#EEF0F3"))
			: new SolidColorBrush(Color.Parse("#0B0C0E"));
	}

	private void OnPlatformColorValuesChanged(object? sender, PlatformColorValues e)
	{
		Dispatcher.UIThread.Post(() =>
		{
			SystemThemeInfo info = SystemThemeService.GetCurrent();
			ApplyWindowSurfaceForTheme(info);
			PushSystemThemeToWeb(info);
		});
	}

	private void PushSystemThemeToWeb(SystemThemeInfo info)
	{
		try
		{
			string payload = JsonSerializer.Serialize(new
			{
				variant = info.Variant,
				accent = info.Accent,
				source = info.Source
			});
			_ = Web.InvokeScript($"window.__pgApplySystemTheme && window.__pgApplySystemTheme({payload});");
		}
		catch
		{
			// WebView 尚未就绪或已销毁：页面会在 /api/state 首次拉取时同步系统主题
		}
	}

	private void InstallResizeHook()
	{
		IntPtr handle = TryGetPlatformHandle()?.Handle ?? IntPtr.Zero;
		if (handle == IntPtr.Zero || _wndProcDelegate != null)
		{
			return;
		}

		_prevWndProc = GetWindowLongPtr(handle, GWLP_WNDPROC);
		_wndProcDelegate = WindowProc;
		SetWindowLongPtr(handle, GWLP_WNDPROC, Marshal.GetFunctionPointerForDelegate(_wndProcDelegate));
	}

	private void RestoreWindowProc()
	{
		if (_wndProcDelegate == null)
		{
			return;
		}

		IntPtr handle = TryGetPlatformHandle()?.Handle ?? IntPtr.Zero;
		if (handle != IntPtr.Zero)
		{
			SetWindowLongPtr(handle, GWLP_WNDPROC, _prevWndProc);
		}

		_wndProcDelegate = null;
	}

	private IntPtr WindowProc(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam)
	{
		if (msg == WM_NCHITTEST && WindowState != WindowState.Maximized)
		{
			long raw = lParam.ToInt64();
			int x = (short)(raw & 0xFFFF);
			int y = (short)((raw >> 16) & 0xFFFF);

			if (GetWindowRect(hWnd, out RECT rc))
			{
				bool onLeft = x >= rc.Left && x <= rc.Left + RESIZE_BORDER_PX;
				bool onRight = x >= rc.Right - RESIZE_BORDER_PX && x <= rc.Right;
				bool onTop = y >= rc.Top && y <= rc.Top + RESIZE_BORDER_PX;
				bool onBottom = y >= rc.Bottom - RESIZE_BORDER_PX && y <= rc.Bottom;

				if (onTop && onLeft) return (IntPtr)HTTOPLEFT;
				if (onTop && onRight) return (IntPtr)HTTOPRIGHT;
				if (onBottom && onLeft) return (IntPtr)HTBOTTOMLEFT;
				if (onBottom && onRight) return (IntPtr)HTBOTTOMRIGHT;
				if (onLeft) return (IntPtr)HTLEFT;
				if (onRight) return (IntPtr)HTRIGHT;
				if (onTop) return (IntPtr)HTTOP;
				if (onBottom) return (IntPtr)HTBOTTOM;
			}
		}

		return (IntPtr)CallWindowProc(_prevWndProc, hWnd, msg, wParam, lParam);
	}

	private void OnEnvironmentRequested(object? sender, WebViewEnvironmentRequestedEventArgs e)
	{
		if (e is WindowsWebView2EnvironmentRequestedEventArgs webView2)
		{
			// Issue #7：用户数据固定到 LOCALAPPDATA，避免 exe 旁生成 *.WebView2，
			// 也避免 Program Files/只读盘初始化失败和多实例互锁。
			webView2.UserDataFolder = WebViewUserData.EnsureDefault();
			string? debugPort = Environment.GetEnvironmentVariable("PINEGLOW_WEBVIEW_DEBUG");
			if (!string.IsNullOrEmpty(debugPort))
				webView2.AdditionalBrowserArguments = "--remote-debugging-port=" + debugPort;
		}
	}

	private async void OnWindowOpenedAsync(object? sender, EventArgs e)
	{
		try
		{
		InstallResizeHook();
		ApplyRoundedCorners();
		SubscribeSystemTheme();

		// cache-busting：避免 WebView 缓存旧版 UI（每次启动加时间戳参数）
		string cacheBuster = "?v=" + DateTime.Now.ToString("yyyyMMddHHmmss");
		bool useV2 = string.Equals(Environment.GetEnvironmentVariable("PINEGLOW_UI"), "v2", StringComparison.OrdinalIgnoreCase);
		string entryPath = useV2 ? "v2.html" : string.Empty;
		string entryFile = useV2 ? "v2.html" : "index.html";

		// A19 修复（MR21 边界）：端口**必须**取自 LocalApiService.Port。
		// 修复前这里硬编码 48123，而 LocalApiService.Start() 支持 PINEGLOW_API_PORT 覆盖
		// （LocalApiService.cs:169）—— 端口一旦被覆盖，健康检查就会探错端口、走进下面的 catch，
		// **静默**加载静态 UI/index.html：界面看起来能用，但完全没有 API。
		int apiPort = LocalApiService.Port;
		try
		{
			using var client = new HttpClient
			{
				Timeout = TimeSpan.FromSeconds(2)
			};
			using var response = await client.GetAsync($"http://127.0.0.1:{apiPort}/api/health");
			if (!response.IsSuccessStatusCode)
			{
				throw new InvalidOperationException("API unavailable");
			}
			Web.Source = new Uri($"http://127.0.0.1:{apiPort}/{entryPath}" + cacheBuster);
		}
		catch
		{
			// R01：单文件发行的 UI 不在 EXE 旁，而在 UiBundle 解包目录里；
			// 这里统一问 LocalApiService 要实际 UI 根，不再自己拼 AppContext.BaseDirectory/UI。
			string? uiRoot = LocalApiService.UiRoot;
			string index = uiRoot == null ? string.Empty : Path.Combine(uiRoot, entryFile);
			Web.Source = File.Exists(index) ? new Uri(index) : new Uri("about:blank");
		}
		}
		catch (Exception ex)
		{
			// Issue #16：WebView2 初始化失败（缺 Runtime/ERROR_BUSY）不再 async void 闪退。
			StartupFailureReporter.Report(ex);
		}
	}

	private void OnWebMessageReceived(object? sender, WebMessageReceivedEventArgs e)
	{
		string body = e.Body;
		if (string.IsNullOrEmpty(body))
		{
			return;
		}

		JsonDocument doc;
		try
		{
			doc = JsonDocument.Parse(body);
		}
		catch
		{
			return;
		}

		using (doc)
		{
			if (!doc.RootElement.TryGetProperty("type", out JsonElement typeElement) || typeElement.GetString() == null)
			{
				return;
			}

			string type = typeElement.GetString()!;
			if (type == "window-control")
			{
				string? action = doc.RootElement.TryGetProperty("action", out JsonElement actionElement) ? actionElement.GetString() : null;
				switch (action)
				{
					case "minimize":
						WindowState = WindowState.Minimized;
						break;
					case "toggle-maximize":
						WindowState = WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized;
						break;
					case "close":
						Close();
						break;
				}
			}
			else if (type == "drag-start")
			{
				StartWindowDrag(doc);
			}
			else if (type == "drag-move")
			{
				ContinueWindowDrag(doc);
			}
			else if (type == "drag-end")
			{
				_dragging = false;
			}
		}
	}

	private void StartWindowDrag(JsonDocument doc)
	{
		if (WindowState == WindowState.Maximized)
		{
			return;
		}

		IntPtr handle = TryGetPlatformHandle()?.Handle ?? IntPtr.Zero;
		if (handle == IntPtr.Zero)
		{
			return;
		}

		if (!GetCursorPos(out POINT pt))
		{
			return;
		}

		_dragging = true;
		_dragBaseX = Position.X;
		_dragBaseY = Position.Y;
		_dragGrabX = pt.X;
		_dragGrabY = pt.Y;
	}

	private void ContinueWindowDrag(JsonDocument doc)
	{
		if (!_dragging)
		{
			return;
		}

		IntPtr handle = TryGetPlatformHandle()?.Handle ?? IntPtr.Zero;
		if (handle == IntPtr.Zero)
		{
			return;
		}

		if (!GetCursorPos(out POINT pt))
		{
			return;
		}

		SetWindowPos(handle, IntPtr.Zero,
			_dragBaseX + pt.X - _dragGrabX,
			_dragBaseY + pt.Y - _dragGrabY,
			0, 0, SWP_NOSIZE | SWP_NOZORDER);
	}
}
