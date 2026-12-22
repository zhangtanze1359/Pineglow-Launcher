using System;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 宿主窗口侧的能力（最小化自己 / 给出提示），由 <c>WebShellWindow</c> 实现。
/// 抽成接口是为了让协调器可以在单测里用假窗口验证，不碰真实窗口。
/// </summary>
public interface ILauncherWindowTarget
{
	/// <summary>把启动器窗口最小化（在游戏窗口前置之前调用）。</summary>
	void MinimizeLauncher();

	/// <summary>给用户一个可见提示（成功/失败都写，不允许静默）。</summary>
	void SetLaunchNotice(string notice);
}

/// <summary>一次「启动后聚焦」的结果，供宿主/日志使用。</summary>
/// <param name="Minimized">是否真的最小化了启动器。</param>
/// <param name="Foregrounded">游戏窗口是否成功成为前台窗口。</param>
/// <param name="FailureReason">未前置时的原因（成功为 null）。</param>
public sealed record LaunchFocusResult(bool Minimized, bool Foregrounded, string? FailureReason);

/// <summary>
/// 启动成功 → 最小化启动器 → 把游戏窗口前置。Issue #7 的 P0-#1。
/// <para>
/// 约定（写死在这里，避免以后又退回「只在 UI 显示文案」）：
/// </para>
/// <list type="bullet">
/// <item>只有拿到**启动成功**的结果才会走到这里（失败路径调 <see cref="HandleLaunchFailed"/>，绝不最小化）；</item>
/// <item>窗口定位只用 launch 返回的真实 pid，不看窗口标题；</item>
/// <item>前置失败不静默：仍然保持最小化（让游戏可见），并写提示 + 日志。</item>
/// </list>
/// </summary>
public sealed class LaunchFocusCoordinator
{
	/// <summary>前置失败时的用户可见提示（同时写日志）。</summary>
	public const string ForegroundFailedNotice = "游戏已启动，但窗口未能自动前置，请在任务栏点选游戏窗口。";

	/// <summary>前置成功时的提示。</summary>
	public const string ForegroundOkNotice = "游戏已启动，启动器已最小化。";

	private readonly IWindowActivator _activator;
	private readonly ILauncherWindowTarget _target;
	private readonly Action<string>? _log;

	public LaunchFocusCoordinator(IWindowActivator activator, ILauncherWindowTarget target, Action<string>? log = null)
	{
		_activator = activator ?? throw new ArgumentNullException(nameof(activator));
		_target = target ?? throw new ArgumentNullException(nameof(target));
		_log = log;
	}

	/// <summary>
	/// 启动成功后的聚焦流程：按配置最小化启动器 → 按 pid 把游戏窗口前置。
	/// </summary>
	/// <param name="processId">launch 接口返回的真实游戏进程号。</param>
	/// <param name="minimizeOnLaunch">用户配置（默认 true；关闭时只前置、不最小化）。</param>
	public LaunchFocusResult HandleLaunchSucceeded(int processId, bool minimizeOnLaunch)
	{
		if (processId <= 0)
		{
			// 拿不到有效 pid 时不猜测、也不最小化（否则用户看到的是「启动器没了、游戏也没出来」）。
			_log?.Invoke("[focus] 启动结果没有有效 pid，跳过最小化与前置");
			_target.SetLaunchNotice("游戏已启动（未拿到进程号，无法自动前置窗口）");
			return new LaunchFocusResult(false, false, "无效的进程号");
		}

		bool minimized = false;
		if (minimizeOnLaunch)
		{
			// 先授权再最小化：启动器最小化后就不再是前台进程，Windows 会拒绝它调 SetForegroundWindow，
			// 所以「允许目标进程抢前台」这一步必须发生在让出前台之前。
			_activator.AllowForeground(processId);
			_target.MinimizeLauncher();
			minimized = true;
		}

		bool foregrounded = _activator.TryActivate(processId);
		if (!foregrounded)
		{
			_log?.Invoke("[focus] 未能把进程 " + processId + " 的窗口前置");
			_target.SetLaunchNotice(ForegroundFailedNotice);
			return new LaunchFocusResult(minimized, false, "SetForegroundWindow 三步均失败");
		}

		_log?.Invoke("[focus] 已把进程 " + processId + " 的窗口前置（最小化=" + minimized + "）");
		_target.SetLaunchNotice(ForegroundOkNotice);
		return new LaunchFocusResult(minimized, true, null);
	}

	/// <summary>
	/// 启动失败：**不**最小化、**不**前置，只写日志/提示（保证失败路径不会把用户界面藏起来）。
	/// </summary>
	public LaunchFocusResult HandleLaunchFailed(string reason)
	{
		string text = string.IsNullOrWhiteSpace(reason) ? "未知原因" : reason;
		_log?.Invoke("[focus] 启动失败，保持窗口原状：" + text);
		_target.SetLaunchNotice("启动失败：" + text);
		return new LaunchFocusResult(false, false, text);
	}
}
