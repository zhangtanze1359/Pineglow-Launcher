using System;
using System.Net;
using System.Net.Sockets;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-50 的根因回归：HttpListener 能不能起，取决于端口在 **IPAddress.Any（0.0.0.0）**
/// 上能不能绑定，而不是 127.0.0.1 上能不能绑定。
///
/// 本机实测（2026-12-11）：BeaconLink 的 dengta/NekoHelper 以 0.0.0.0 占着 52xxx 一段，
/// 对同一端口 `TcpListener(Loopback)` 绑定**成功**，`HttpListener` 却报
/// 「另一个程序正在使用此文件」——旧 harness 正是用 Loopback 探测，所以六次重试
/// 全落进同一类“探测说能用、实际用不了”的端口。
///
/// 这两条锁住探测口径：Any 被占 → 必须判不可用；释放后 → 必须判可用。
/// 若以后有人把探测改回 Loopback，第一条会红。
/// </summary>
public sealed class LocalApiTestHarnessPortTests
{
	[Fact]
	public void PortOccupiedOnAny_IsReportedUnavailable()
	{
		var holder = new TcpListener(IPAddress.Any, 0);
		holder.Start();
		int port;
		try
		{
			port = ((IPEndPoint)holder.LocalEndpoint).Port;

			// 前置：这正是旧探测的盲区——Loopback 能绑上，Any 不能。
			Assert.False(LocalApiTestHarness.IsPortFreeForHttpListener(port),
				$"端口 {port} 已被 0.0.0.0 占用，Any 探测必须判为不可用（否则 HttpListener 会失败）");
		}
		finally
		{
			holder.Stop();
		}
	}

	[Fact]
	public void PortReleased_IsReportedAvailableAgain()
	{
		var holder = new TcpListener(IPAddress.Any, 0);
		holder.Start();
		int port = ((IPEndPoint)holder.LocalEndpoint).Port;
		holder.Stop();

		Assert.True(LocalApiTestHarness.IsPortFreeForHttpListener(port),
			$"端口 {port} 已释放，探测应恢复为可用");
	}

	[Fact]
	public void Probe_RepeatedCallsDoNotLeakThePort()
	{
		// 探测本身会 bind/Stop；重复探测同一端口必须仍然可用（不能把自己占死）。
		var holder = new TcpListener(IPAddress.Any, 0);
		holder.Start();
		int port = ((IPEndPoint)holder.LocalEndpoint).Port;
		holder.Stop();

		for (int i = 0; i < 5; i++)
		{
			Assert.True(LocalApiTestHarness.IsPortFreeForHttpListener(port), $"第 {i + 1} 次探测失败：探测自身泄漏了端口");
		}
	}
}
