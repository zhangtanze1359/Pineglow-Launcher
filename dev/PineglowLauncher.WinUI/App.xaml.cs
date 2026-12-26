using System;
using Microsoft.UI.Xaml;
using Pineglow.Launcher.Services;

namespace Pineglow.Launcher.WinUI;

/// <summary>
/// P0：WinUI 3 空壳宿主。
///
/// 只做两件事：
///   1. 复用现有 `LocalApiService` 起本机 API（与 Avalonia 宿主同一个服务层，不复制一份实现）；
///   2. 起一个可交互窗口，把 API 端口与 `/api/state` 的探测结果显示出来。
///
/// WebView2 承载与窗口职责迁移属于 P1；本阶段不碰 `ui/`，也不改 `Pineglow.Launcher`。
/// </summary>
public partial class App : Application
{
	private Window? _window;

	public App()
	{
		InitializeComponent();
	}

	protected override void OnLaunched(LaunchActivatedEventArgs args)
	{
		int port = 0;
		string apiError = string.Empty;
		try
		{
			// 与 Avalonia 宿主同一入口：首选端口被占则自动换后续端口（最多 5 次）。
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
