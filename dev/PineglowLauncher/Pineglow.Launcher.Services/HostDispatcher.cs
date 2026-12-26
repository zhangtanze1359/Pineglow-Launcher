using System;
using System.Threading.Tasks;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 宿主无关的「回到 UI 线程做一件事」（P0.5，2026-12-27）。
///
/// 服务层原来直接 `Avalonia.Threading.Dispatcher.UIThread.Post(...)` 来关窗/退出；
/// 拆库后这是对宿主的硬依赖，WinUI 宿主根本拿不到 Avalonia 的 Dispatcher。
/// 宿主在启动时注册自己的 Post 实现（Avalonia → Dispatcher.UIThread.Post），
/// 没有宿主（测试/CLI）就退化成线程池执行 —— 语义仍是「异步稍后执行」，不会阻塞调用方。
/// </summary>
public static class HostDispatcher
{
	/// <summary>宿主注入的 UI 线程投递实现；为空时退化为线程池。</summary>
	public static Action<Action>? PostOverride { get; set; }

	/// <summary>把动作投递给宿主 UI 线程；没有宿主时在线程池上执行。</summary>
	public static void Post(Action action)
	{
		if (action == null) return;
		Action<Action>? hostPost = PostOverride;
		if (hostPost != null)
		{
			hostPost(action);
			return;
		}
		_ = Task.Run(action);
	}
}
