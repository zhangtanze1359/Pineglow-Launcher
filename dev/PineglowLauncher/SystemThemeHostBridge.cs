using System;
using Avalonia;
using Avalonia.Media;
using Avalonia.Platform;
using Pineglow.Launcher.Services;

namespace Pineglow.Launcher;

/// <summary>
/// P0.5：把 Avalonia 的平台设置读法注册给服务层（<see cref="SystemThemeService.HostPlatformThemeProvider"/>）。
///
/// 拆库之后服务层不能再 `using Avalonia`，但「读系统主题/强调色」本来就更适合由宿主提供：
/// Avalonia 宿主用这里的实现，WinUI 宿主将来换成自己的（DWMWA / UISettings）。
/// 注册在静态构造里，宿主进程一启动就生效；没宿主（CLI/测试）时服务层自动落注册表回退。
/// </summary>
internal static class SystemThemeHostBridge
{
	static SystemThemeHostBridge()
	{
		SystemThemeService.HostPlatformThemeProvider = ReadFromAvalonia;
		// 退出/关窗这类「回 UI 线程做一件事」也交给宿主：服务层不再直接碰 Avalonia Dispatcher。
		HostDispatcher.PostOverride = action => Avalonia.Threading.Dispatcher.UIThread.Post(action);
	}

	/// <summary>显式调用一次，确保静态构造执行（宿主启动时调用）。</summary>
	internal static void EnsureRegistered()
	{
	}

	private static SystemThemeInfo? ReadFromAvalonia()
	{
		try
		{
			IPlatformSettings? settings = Application.Current?.PlatformSettings;
			if (settings == null)
			{
				return null;
			}
			PlatformColorValues values = settings.GetColorValues();
			string variant = values.ThemeVariant == PlatformThemeVariant.Light ? "light" : "dark";
			string accent = values.AccentColor1.A > 0
				? FormatColor(values.AccentColor1)
				: SystemThemeService.FallbackAccent;
			return new SystemThemeInfo(variant, accent, "avalonia");
		}
		catch
		{
			return null;
		}
	}

	private static string FormatColor(Color color)
	{
		return $"#{color.R:X2}{color.G:X2}{color.B:X2}";
	}
}
