using System;
using System.Threading.Tasks;

namespace Pineglow.Launcher.Services;

/// <summary>手选 Java 的形态：可执行文件，或 JDK 目录。</summary>
public enum JavaPickMode
{
	File,
	Folder
}

/// <summary>
/// 宿主原生文件选择器的桥（T-28 手选 Java）。
///
/// LocalApiService 跑在后台 HttpListener 线程上，而 Avalonia 对话框只能由 UI 线程打开，
/// 因此本类只定义钩子：宿主（App.cs）在窗口就绪后注册真实实现，测试注入替身。
/// 返回用户选中的完整路径；用户取消返回 null。
/// </summary>
public static class NativeJavaPicker
{
	public static Func<JavaPickMode, Task<string?>>? Host { get; set; }

	public static async Task<string?> PickAsync(JavaPickMode mode)
	{
		Func<JavaPickMode, Task<string?>>? host = Host;
		if (host == null)
		{
			throw new InvalidOperationException("宿主文件选择器未注册（宿主窗口尚未就绪）。");
		}
		return await host(mode).ConfigureAwait(false);
	}
}
