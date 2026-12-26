using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.ApplicationLifetimes;
using Avalonia.Markup.Xaml;
using Avalonia.Platform.Storage;
using Avalonia.Styling;
using Avalonia.Threading;
using Pineglow.Launcher.Services;
using Pineglow.Launcher.Views.Shell;

namespace Pineglow.Launcher;

public sealed class App : Application
{
	public override void Initialize()
	{
		AvaloniaXamlLoader.Load(this);
	}

	public override void OnFrameworkInitializationCompleted()
	{
		// P0.5：服务层已拆到宿主无关的 Core 程序集，系统主题改由宿主注册读法。
		// 放在最前面：任何 /api/state 或窗口表面都要用当前主题。
		SystemThemeHostBridge.EnsureRegistered();
		DataMigrationService.DataMigrationReport migration = DataMigrationService.MigrateOnStartup();
		LauncherLog.Init();
		LauncherLog.Info("=== Pineglow Launcher 启动 v" + LauncherService.LauncherVersion + " ===");
		if (migration.Migrated)
		{
			LauncherLog.Info("[data-migration] 已从旧目录迁移到新目录；旧目录保留可回滚：" + migration.Source + "；新目录：" + migration.Target + "；复制文件 " + migration.FilesCopied + " 个。旧目录可在确认后由后续清理入口删除。");
		}
		else if (!string.IsNullOrWhiteSpace(migration.Error))
		{
			LauncherLog.Warn("[data-migration] 迁移未完成：" + migration.Error + "；旧目录仍可用：" + migration.Source);
		}

		if (Environment.GetCommandLineArgs().Contains("--no-api"))
		{
			// 显式禁用本地 API（调试用）
			LauncherLog.Info("--no-api 指定，本地 API 未启动");
		}
		else
		{
			try
			{
				LocalApiService.StartWithFallback();
			}
			catch (Exception ex)
			{
				LauncherLog.Error("[LocalApi] 启动失败: " + ex.Message, ex);
				StartupFailureReporter.Report(ex);
			}
		}

		if (ApplicationLifetime is IClassicDesktopStyleApplicationLifetime classicDesktopStyleApplicationLifetime)
		{
			RegisterNativeJavaPicker(classicDesktopStyleApplicationLifetime);
			classicDesktopStyleApplicationLifetime.ShutdownRequested += (_, _) =>
			{
				LauncherLog.Info("=== Pineglow Launcher 退出 ===");
				LocalApiService.Stop();
			};

			// R2 / W1-1：启动前预检 WebView2 Runtime。缺失时直接进入纯 Avalonia 原生降级说明页，
			// 不创建 WebShellWindow（也就不会触发 WebView2 初始化）；未知状态照常尝试，
			// 由 WebShellWindow.InitializationFailed 的 PG-WV2-002 路径兜底。
			WebView2RuntimeProbeResult probe = WebView2RuntimeProbe.ProbeDefault();
			LauncherLog.Info("[webview-preflight] state=" + probe.State
				+ " version=" + (probe.Version.Length > 0 ? probe.Version : "-")
				+ " source=" + probe.Source);
			if (probe.State == WebView2RuntimeState.Missing)
			{
				LauncherLog.Warn("[webview-preflight] 未检测到可用的 WebView2 Runtime：" + probe.Detail);
				var fallback = new WebView2FallbackWindow(
					WebView2FallbackPolicy.ForMissingRuntime(probe, LauncherLog.GetLogDirectory()));
				fallback.RetryRequested += () => RetryWithWebView2Probe(classicDesktopStyleApplicationLifetime, fallback);
				classicDesktopStyleApplicationLifetime.MainWindow = fallback;
			}
			else
			{
				WebShellWindow shell = CreateShellWithFallback(classicDesktopStyleApplicationLifetime, probe);
				classicDesktopStyleApplicationLifetime.MainWindow = shell;
			}
		}
		base.OnFrameworkInitializationCompleted();
	}

	/// <summary>创建主窗口并订阅初始化异常；WebView2 初始化失败时切换到原生降级说明页。</summary>
	private static WebShellWindow CreateShellWithFallback(
		IClassicDesktopStyleApplicationLifetime lifetime,
		WebView2RuntimeProbeResult initialProbe)
	{
		var shell = new WebShellWindow();
		WireLaunchFocus(shell);
		shell.InitializationFailed += ex => OnShellInitializationFailed(lifetime, ex);
		return shell;
	}

	/// <summary>
	/// R2 / W1-1：WebView 初始化异常分流。只有异常确属 WebView2（或此刻预检已变为 Missing）
	/// 才进入原生降级页；其它异常沿用 StartupFailureReporter 的日志 + MessageBox 兜底。
	/// </summary>
	private static void OnShellInitializationFailed(IClassicDesktopStyleApplicationLifetime lifetime, Exception ex)
	{
		WebView2RuntimeProbeResult current;
		try
		{
			current = WebView2RuntimeProbe.ProbeDefault();
		}
		catch
		{
			current = new WebView2RuntimeProbeResult(WebView2RuntimeState.Unknown, string.Empty, "registry", "预检再次读取失败。");
		}

		if (current.State != WebView2RuntimeState.Missing && !WebView2FallbackPolicy.IsWebView2Failure(ex))
		{
			StartupFailureReporter.Report(ex);
			return;
		}

		LauncherLog.Error("[webview-init] 初始化失败：" + WebView2FallbackPolicy.RedactException(ex.Message), ex);
		Dispatcher.UIThread.Post(() =>
		{
			Window? previous = lifetime.MainWindow;
			var fallback = new WebView2FallbackWindow(
				WebView2FallbackPolicy.ForInitializationFailure(ex, current, LauncherLog.GetLogDirectory()));
			fallback.RetryRequested += () => RetryWithWebView2Probe(lifetime, fallback);
			lifetime.MainWindow = fallback;
			fallback.Show();
			if (previous != null && !ReferenceEquals(previous, fallback))
			{
				try { previous.Close(); } catch { /* 旧主窗口已损坏，关闭失败不阻断降级页 */ }
			}
		});
	}

	/// <summary>降级页「重试启动」：重新预检；仍缺失就原地提示，可用则新建 WebShellWindow。</summary>
	private static void RetryWithWebView2Probe(
		IClassicDesktopStyleApplicationLifetime lifetime,
		WebView2FallbackWindow fallback)
	{
		WebView2RuntimeProbeResult probe = WebView2RuntimeProbe.ProbeDefault();
		LauncherLog.Info("[webview-preflight] retry state=" + probe.State
			+ " version=" + (probe.Version.Length > 0 ? probe.Version : "-")
			+ " source=" + probe.Source);
		if (probe.State == WebView2RuntimeState.Missing)
		{
			fallback.ShowStillMissing("仍未检测到 WebView2 Runtime。请先安装 Microsoft Edge WebView2 Runtime（Evergreen），再点击「重试启动」。");
			return;
		}

		WebShellWindow next = CreateShellWithFallback(lifetime, probe);
		lifetime.MainWindow = next;
		next.Show();
		try { fallback.Close(); } catch { /* 降级页关闭异常不影响新主窗口 */ }
	}

	/// <summary>
	/// Issue #7 P0-#1：把「启动成功 → 最小化启动器 + 前置游戏窗口」接到宿主窗口。
	/// <para>
	/// 服务层（LocalApiService）在 launch 成功并写完 200 响应后回调；窗口操作必须在 UI 线程，
	/// 所以这里统一经 Dispatcher marshal。窗口定位只用 launch 返回的 pid，不看窗口标题。
	/// </para>
	/// </summary>
	private static void WireLaunchFocus(WebShellWindow shell)
	{
		var focus = new LaunchFocusCoordinator(new Win32WindowActivator(), shell, message => LauncherLog.Info(message));
		LocalApiService.LaunchSucceeded = (pid, minimizeOnLaunch) =>
			Dispatcher.UIThread.Post(() => focus.HandleLaunchSucceeded(pid, minimizeOnLaunch));
		LocalApiService.LaunchFailed = reason =>
			Dispatcher.UIThread.Post(() => focus.HandleLaunchFailed(reason));

#if DEBUG
		// 真机验证用钩子（Issue #7 P0-#1）——**只在 Debug 构建里编译**，Release 交付二进制不含这段代码。
		// 设置 PINEGLOW_VERIFY_FOCUS_PID 时，等窗口真正打开后再走一次「最小化 + 前置该 pid」流程，
		// 用于在没有可启动游戏实例的机器上用 notepad 之类真实窗口复现 t41 的真机验收记录。
		// 复现方法见 docs/engineering.md「真机验收钩子（仅 Debug）」。
		string? verifyPid = Environment.GetEnvironmentVariable("PINEGLOW_VERIFY_FOCUS_PID");
		if (!string.IsNullOrWhiteSpace(verifyPid) && int.TryParse(verifyPid, out int pid) && pid > 0)
		{
			shell.Opened += async (_, _) =>
			{
				// 先等窗口稳定，再 Activate 自己 —— 真实场景里是「用户点启动按钮时启动器就是前台窗口」，
				// 只有这样 SetForegroundWindow 才有资格成功（这是 Windows 前台规则的现实前提）。
				await Task.Delay(1200);
				shell.Activate();
				await Task.Delay(400);
				LauncherLog.Info("[focus] 验证钩子触发（PINEGLOW_VERIFY_FOCUS_PID=" + pid + "）");
				Dispatcher.UIThread.Post(() => focus.HandleLaunchSucceeded(pid, minimizeOnLaunch: true));
			};
		}
#endif
	}

	/// <summary>
	/// T-28：把「手选 Java」的原生对话框接到 LocalApiService。
	/// 对话框必须由 UI 线程打开，因此这里经 Dispatcher marshal；用户取消返回 null。
	/// </summary>
	private static void RegisterNativeJavaPicker(IClassicDesktopStyleApplicationLifetime lifetime)
	{
		NativeJavaPicker.Host = async mode => await Dispatcher.UIThread.InvokeAsync(async () =>
		{
			if (lifetime.MainWindow is not Window window)
			{
				throw new InvalidOperationException("宿主窗口尚未就绪。");
			}
			IStorageProvider? provider = window.StorageProvider;
			if (provider == null || !provider.CanOpen)
			{
				throw new InvalidOperationException("当前平台不支持原生文件选择器。");
			}
			if (mode == JavaPickMode.Folder)
			{
				IReadOnlyList<IStorageFolder> folders = await provider.OpenFolderPickerAsync(new FolderPickerOpenOptions
				{
					Title = "选择 JDK 目录",
					AllowMultiple = false
				});
				return folders.Count > 0 ? folders[0].TryGetLocalPath() : null;
			}
			IReadOnlyList<IStorageFile> files = await provider.OpenFilePickerAsync(new FilePickerOpenOptions
			{
				Title = "选择 Java 可执行文件（java.exe / javaw.exe）",
				AllowMultiple = false,
				FileTypeFilter = new List<FilePickerFileType>
				{
					new("Java 可执行文件") { Patterns = new[] { "*.exe", "java" } }
				}
			});
			return files.Count > 0 ? files[0].TryGetLocalPath() : null;
		});
	}
}
