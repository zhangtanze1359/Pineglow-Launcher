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
		LauncherLog.Init();
		LauncherLog.Info("=== Pineglow Launcher 启动 v" + LauncherService.LauncherVersion + " ===");

		if (Environment.GetCommandLineArgs().Contains("--no-api"))
		{
			// 显式禁用本地 API（调试用）
			LauncherLog.Info("--no-api 指定，本地 API 未启动");
		}
		else
		{
			try
			{
				LocalApiService.Start();
			}
			catch (Exception ex)
			{
				LauncherLog.Error("[LocalApi] 启动失败: " + ex.Message, ex);
				Console.Error.WriteLine("[LocalApi] 启动失败: " + ex.Message);
			}
		}

		if (ApplicationLifetime is IClassicDesktopStyleApplicationLifetime classicDesktopStyleApplicationLifetime)
		{
			classicDesktopStyleApplicationLifetime.MainWindow = new WebShellWindow();
			RegisterNativeJavaPicker(classicDesktopStyleApplicationLifetime);
			classicDesktopStyleApplicationLifetime.ShutdownRequested += (_, _) =>
			{
				LauncherLog.Info("=== Pineglow Launcher 退出 ===");
				LocalApiService.Stop();
			};
		}
		base.OnFrameworkInitializationCompleted();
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
