using System;
using System.IO;
using System.Net;
using System.Threading;
using Pineglow.Launcher;
using Pineglow.Launcher.Services;
using Pineglow.Launcher.Views.Shell;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// Issue #6/#7/#16 宿主启动硬化的可注入单测（不需要 GUI / WebView2 / 真实端口）。
/// </summary>
public class HostStartupHardeningTests
{
	private sealed class FakeActivator : IExistingInstanceActivator
	{
		public int Calls { get; private set; }
		public bool Result { get; set; } = true;
		public bool Activate()
		{
			Calls++;
			return Result;
		}
	}

	[Fact]
	public void SecondInstance_ExistingBranch_ActivatesExistingWindowAndExits()
	{
		FakeActivator activator = new FakeActivator();
		string? log = null;
		bool exit = SingleInstanceStartup.HandleSecondInstance(activator, message => log = message);

		Assert.True(exit, "已有实例时第二次进程必须退出");
		Assert.Equal(1, activator.Calls);
		Assert.Contains("已有实例", log);
	}

	[Fact]
	public void SingleInstanceGuard_SecondAcquireOnSameInstallFails()
	{
		string install = Path.Combine(Path.GetTempPath(), "pineglow-single-" + Guid.NewGuid().ToString("N"));
		SingleInstanceGuard first = new SingleInstanceGuard(install);
		Assert.True(first.TryAcquire());

		// 命名 Mutex 对同一线程可重入；必须换线程模拟第二个进程。
		bool secondAcquired = false;
		Thread second = new Thread(() =>
		{
			using SingleInstanceGuard guard = new SingleInstanceGuard(install);
			secondAcquired = guard.TryAcquire();
		});
		second.Start();
		second.Join();
		Assert.False(secondAcquired, "同一安装目录的第二个实例不得拿到互斥锁");

		first.Dispose();
		bool thirdAcquired = false;
		Thread third = new Thread(() =>
		{
			using SingleInstanceGuard guard = new SingleInstanceGuard(install);
			thirdAcquired = guard.TryAcquire();
		});
		third.Start();
		third.Join();
		Assert.True(thirdAcquired, "第一个实例退出后锁必须释放");
	}

	[Fact]
	public void WebViewUserData_UsesLocalAppData_AndFallsBackToUserProfile()
	{
		Assert.Equal(
			Path.Combine("C:\\Users\\tester\\AppData\\Local", "PineglowLauncher", "WebView2"),
			WebViewUserData.Resolve("C:\\Users\\tester\\AppData\\Local", "C:\\Users\\tester"));
		Assert.Equal(
			Path.Combine("C:\\Users\\tester", ".pineglow", "WebView2"),
			WebViewUserData.Resolve("", "C:\\Users\\tester"));
		string resolved = WebViewUserData.Resolve("C:\\Users\\tester\\AppData\\Local", "C:\\Users\\tester");
		Assert.DoesNotContain(AppContext.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar), resolved, StringComparison.OrdinalIgnoreCase);
	}

	[Fact]
	public void PortFallback_WhenPreferredPortBusy_ReturnsNextPortAndLogs()
	{
		string? log = null;
		int selected = LocalApiService.StartWithPortFallback(48123, port =>
		{
			if (port == 48123)
				throw new HttpListenerException(183, "port already in use");
		}, 5, message => log = message);

		Assert.Equal(48124, selected);
		Assert.Contains("48124", log);
	}

	[Fact]
	public void PortFallback_WhenNoPortAvailable_ThrowsOriginalPortError()
	{
		Exception? error = null;
		try
		{
			LocalApiService.StartWithPortFallback(48123, _ => throw new HttpListenerException(183, "busy"), 3);
		}
		catch (Exception ex)
		{
			error = ex;
		}

		Assert.NotNull(error);
		Assert.IsType<HttpListenerException>(error);
	}

	[Fact]
	public void StartupFailureMessages_AreReadableForWebView2AndPort()
	{
		string webView = StartupFailureReporter.BuildMessage(new InvalidOperationException("WebView2 runtime not found"));
		Assert.Contains("WebView2 Runtime", webView, StringComparison.Ordinal);
		Assert.Contains("Evergreen", webView, StringComparison.Ordinal);

		string port = StartupFailureReporter.BuildMessage(new HttpListenerException(183, "port busy"));
		Assert.Contains("端口", port, StringComparison.Ordinal);
		Assert.Contains("PINEGLOW_API_PORT", port, StringComparison.Ordinal);
	}
}
