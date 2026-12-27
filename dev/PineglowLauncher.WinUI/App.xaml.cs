using System;
using System.Diagnostics;
using Microsoft.UI.Dispatching;
using Microsoft.UI.Xaml;
using Pineglow.Launcher.Services;

namespace Pineglow.Launcher.WinUI;

/// <summary>
/// P1 宿主启动：单实例 → 服务层 → 窗口（WebView2 壳）。
///
/// 与 Avalonia 宿主的等价点：
///   * 单实例互斥与「第二次启动激活已有窗口」直接复用 Core 里的 SingleInstanceGuard / Win32ExistingInstanceActivator；
///   * UI 线程派发注册给 HostDispatcher（服务层退出/关窗时用）；
///   * 系统主题沿用 Core 的注册表回退（WinUI 侧暂不注册平台读法，避免 UISettings 在桌面进程里的额外依赖）。
/// </summary>
public partial class App : Application
{
	private SingleInstanceGuard? _instanceGuard;
	private Window? _window;

	public App()
	{
		InitializeComponent();
	}

	protected override void OnLaunched(LaunchActivatedEventArgs args)
	{
		_instanceGuard = new SingleInstanceGuard(AppContext.BaseDirectory);
		if (!_instanceGuard.TryAcquire(TimeSpan.FromMilliseconds(300)))
		{
			SingleInstanceStartup.HandleSecondInstance(new Win32ExistingInstanceActivator(), m => Debug.WriteLine(m));
			_instanceGuard.Dispose();
			Exit();
			return;
		}

		// 服务层不再直接碰 UI 框架：把「回到 UI 线程」交给宿主。
		HostDispatcher.PostOverride = action =>
		{
			DispatcherQueue queue = DispatcherQueue.GetForCurrentThread();
			if (queue != null) queue.TryEnqueue(DispatcherQueuePriority.Normal, () => action());
			else action();
		};

		int port = 0;
		string apiError = string.Empty;
		try
		{
			/*
			 * 目录式构建（P1 阶段）没有 exe 旁的 UI/：服务层只会在「单文件」或显式 BUNDLE_ROOT 时解包内嵌资源。
			 * 这里把解包根指到配置目录，让 WebView2 真的拿到 ui/；单文件发行（P4）本来就会走同一套解包。
			 */
			string besideUi = System.IO.Path.Combine(AppContext.BaseDirectory, "UI");
			if (!System.IO.Directory.Exists(besideUi))
			{
				Environment.SetEnvironmentVariable(
					UiBundle.BundleRootEnvVar,
					System.IO.Path.Combine(PlatformPaths.GetConfigDirectory(), "UI"));
			}

			/*
			 * WebView2 的环境在**控件构造时**就可能建好，之后再设环境变量无效。
			 * 所以调试端口与用户数据目录必须在 `new MainWindow(...)` 之前设好（P1 真机第一次踩到）。
			 */
			string debugPort = Environment.GetEnvironmentVariable("PINEGLOW_WEBVIEW_DEBUG") ?? string.Empty;
			if (!string.IsNullOrWhiteSpace(debugPort))
			{
				Environment.SetEnvironmentVariable(
					"WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
					"--remote-debugging-port=" + debugPort.Trim() + " --remote-allow-origins=*");
			}
			Environment.SetEnvironmentVariable(
				"WEBVIEW2_USER_DATA_FOLDER",
				System.IO.Path.Combine(PlatformPaths.GetConfigDirectory(), "webview-winui"));

			port = LocalApiService.StartWithFallback();
		}
		catch (Exception ex)
		{
			apiError = ex.GetType().Name + ": " + ex.Message;
		}

		_window = new MainWindow(port, apiError);
		_window.Activate();
	}
}
