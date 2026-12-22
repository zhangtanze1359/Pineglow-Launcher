using System;
using System.Collections.Generic;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// Issue #7 P0-#1：启动成功 → 最小化启动器 + 按 pid 前置游戏窗口。
/// <para>
/// 这里用**假窗口/假激活助手**验证协调器的决策，不依赖真实窗口、真实游戏进程：
/// <list type="bullet">
/// <item>成功：最小化 + 按 pid 调前置；</item>
/// <item>启动失败：两者都不调（不能把用户界面藏起来）；</item>
/// <item>配置关闭：不最小化，但仍前置；</item>
/// <item>前置失败：仍保持最小化，并给出可见提示（不静默）。</item>
/// </list>
/// </para>
/// </summary>
public class LaunchFocusTests
{
	private sealed class FakeActivator : IWindowActivator
	{
		public bool Result { get; set; } = true;
		public bool AllowResult { get; set; } = true;
		public List<int> Calls { get; } = new List<int>();
		public List<int> AllowCalls { get; } = new List<int>();
		public Action<string>? Timeline { get; set; }

		public bool AllowForeground(int processId)
		{
			AllowCalls.Add(processId);
			Timeline?.Invoke("allow:" + processId);
			return AllowResult;
		}

		public bool TryActivate(int processId)
		{
			Calls.Add(processId);
			Timeline?.Invoke("activate:" + processId);
			return Result;
		}
	}

	private sealed class FakeTarget : ILauncherWindowTarget
	{
		public int MinimizeCalls { get; private set; }
		public List<string> Notices { get; } = new List<string>();
		public Action<string>? Timeline { get; set; }

		public void MinimizeLauncher()
		{
			MinimizeCalls++;
			Timeline?.Invoke("minimize");
		}

		public void SetLaunchNotice(string notice) => Notices.Add(notice ?? string.Empty);
	}

	private sealed class Harness
	{
		public FakeActivator Activator { get; } = new FakeActivator();
		public FakeTarget Target { get; } = new FakeTarget();
		public List<string> Logs { get; } = new List<string>();
		public List<string> Timeline { get; } = new List<string>();
		public LaunchFocusCoordinator Coordinator { get; }

		public Harness()
		{
			Activator.Timeline = Timeline.Add;
			Target.Timeline = Timeline.Add;
			Coordinator = new LaunchFocusCoordinator(Activator, Target, Logs.Add);
		}
	}

	[Fact]
	public void 启动成功_默认配置_既最小化也按pid前置()
	{
		Harness h = new Harness();
		LaunchFocusResult result = h.Coordinator.HandleLaunchSucceeded(4321, minimizeOnLaunch: true);

		Assert.Equal(1, h.Target.MinimizeCalls);
		Assert.Single(h.Activator.Calls);
		Assert.Equal(4321, h.Activator.Calls[0]);
		// 顺序：先 AllowSetForegroundWindow 授权，再最小化（让出前台），最后才前置。
		Assert.Equal(new[] { "allow:4321", "minimize", "activate:4321" }, h.Timeline);
		Assert.Equal(1, h.Target.MinimizeCalls);
		Assert.True(result.Minimized);
		Assert.True(result.Foregrounded);
		Assert.Null(result.FailureReason);
		Assert.NotEmpty(h.Target.Notices);
	}

	[Fact]
	public void 启动失败_既不一最小化也不前置()
	{
		Harness h = new Harness();
		LaunchFocusResult result = h.Coordinator.HandleLaunchFailed("Java 缺失");

		Assert.Equal(0, h.Target.MinimizeCalls);
		Assert.Empty(h.Activator.Calls);
		Assert.False(result.Minimized);
		Assert.False(result.Foregrounded);
		Assert.Equal("Java 缺失", result.FailureReason);
		// 失败也要有可见提示，不允许静默
		Assert.Contains(h.Target.Notices, n => n.Contains("启动失败"));
	}

	[Fact]
	public void 配置关闭_不最小化但仍前置()
	{
		Harness h = new Harness();
		LaunchFocusResult result = h.Coordinator.HandleLaunchSucceeded(8899, minimizeOnLaunch: false);

		Assert.Equal(0, h.Target.MinimizeCalls);
		Assert.Single(h.Activator.Calls);
		Assert.Equal(8899, h.Activator.Calls[0]);
		Assert.False(result.Minimized);
		Assert.True(result.Foregrounded);
	}

	[Fact]
	public void 前置失败_仍保持最小化并给出降级提示()
	{
		Harness h = new Harness();
		h.Activator.Result = false;
		LaunchFocusResult result = h.Coordinator.HandleLaunchSucceeded(777, minimizeOnLaunch: true);

		Assert.True(result.Minimized);
		Assert.False(result.Foregrounded);
		Assert.NotNull(result.FailureReason);
		Assert.Contains(h.Target.Notices, n => n.Contains("未能自动前置"));
		Assert.NotEmpty(h.Logs);
	}

	[Fact]
	public void 拿不到有效pid_不最小化并提示()
	{
		Harness h = new Harness();
		LaunchFocusResult result = h.Coordinator.HandleLaunchSucceeded(0, minimizeOnLaunch: true);

		Assert.Equal(0, h.Target.MinimizeCalls);
		Assert.Empty(h.Activator.Calls);
		Assert.False(result.Foregrounded);
		Assert.NotEmpty(h.Target.Notices);
	}

	[Fact]
	public void 配置默认值_MinimizeOnLaunch为true()
	{
		// 防止有人把默认值改回 false：v1.5.3 默认 false 是 Issue #7 的直接成因之一。
		Pineglow.Launcher.Models.AppConfig config = new Pineglow.Launcher.Models.AppConfig();
		Assert.True(config.MinimizeOnLaunch);
	}
}
