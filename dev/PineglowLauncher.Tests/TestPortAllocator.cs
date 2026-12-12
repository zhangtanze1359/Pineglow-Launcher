using System;
using System.Net;
using System.Net.Sockets;
using System.Threading.Tasks;
using Pineglow.Launcher.Services;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-53：测试用「真的能开 HttpListener 的端口」的唯一来源。
///
/// 背景（T-50 / T-56 实测）：各夹具原先各自实现端口探测——固定区间公式、
/// <see cref="IPAddress.Loopback"/> 试绑、探测完再绑定。两个坑：
///   1. 第三方程序常以 <c>0.0.0.0</c> 占坑，Loopback 试绑**看不到**，HttpListener 却会失败；
///   2. 固定区间会撞上第三方程序占位与 Hyper-V 的 TCP 排除段，重试同一区间只是换一个坑。
///
/// 统一口径（与 T-50 修复后的 LocalApiTestHarness 一致）：
///   1. 向 OS 要临时端口（bind 0），不在固定区间里赌；
///   2. 用 <see cref="IPAddress.Any"/> 复验——这正是 HttpListener 的真实条件；
///   3. 启动失败换端口重试（有界），失败信息带最近错误。
///
/// 三个自建 harness（AutoSelect / AiCancel / NewsFakeIp）与 LocalApiTestHarness
/// 全部走这里，避免同类 TOCTOU 再各修一遍。
/// </summary>
internal static class TestPortAllocator
{
	/// <summary>启动 LocalApiService 的最大尝试次数（每次换一个新端口）。</summary>
	internal const int MaxStartAttempts = 12;

	/// <summary>
	/// 取一个可交给 HttpListener 的端口：OS 临时端口 + Any 复验，最多试 64 次。
	/// 理论兜底：若 OS 临时端口全部不可用，退回旧区间扫描（同样 Any 复验）。
	/// </summary>
	internal static async Task<int> AcquireAsync()
	{
		for (int i = 0; i < 64; i++)
		{
			int candidate = AllocateEphemeralPort();
			if (IsPortFreeForHttpListener(candidate)) return candidate;
			await Task.Delay(10).ConfigureAwait(false);
		}

		for (int i = 0; i < 200; i++)
		{
			int p = 52000 + ((i * 41) % 9000);
			if (IsPortFreeForHttpListener(p)) return p;
		}
		throw new InvalidOperationException("找不到可用端口（IPAddress.Any 探测连续失败）");
	}

	/// <summary>同步版，供只能在构造器里取端口的夹具使用。</summary>
	internal static int Acquire() => AcquireAsync().GetAwaiter().GetResult();

	/// <summary>向 OS 要一个空闲临时端口（bind 0 后立即释放）。</summary>
	internal static int AllocateEphemeralPort()
	{
		var listener = new TcpListener(IPAddress.Any, 0);
		listener.Start();
		try { return ((IPEndPoint)listener.LocalEndpoint).Port; }
		finally { listener.Stop(); }
	}

	/// <summary>
	/// 用 <see cref="IPAddress.Any"/> 试绑：第三方程序常以 0.0.0.0 占坑，
	/// 这种占用用 Loopback 探测**看不到**，但 HttpListener 会直接失败。
	/// </summary>
	internal static bool IsPortFreeForHttpListener(int port)
	{
		TcpListener? probe = null;
		try
		{
			probe = new TcpListener(IPAddress.Any, port);
			probe.Start();
			return true;
		}
		catch (SocketException)
		{
			return false;
		}
		finally
		{
			try { probe?.Stop(); } catch { /* 探测失败时 Stop 也可能抛，忽略 */ }
		}
	}

	/// <summary>
	/// 取端口并启动 LocalApiService，返回实际监听端口。
	/// 端口被抢走（HttpListenerException）时换新端口重试，最多 <see cref="MaxStartAttempts"/> 次。
	/// </summary>
	internal static async Task<int> StartLocalApiServiceAsync()
	{
		int port = 0;
		string lastError = string.Empty;
		for (int attempt = 1; attempt <= MaxStartAttempts; attempt++)
		{
			port = await AcquireAsync().ConfigureAwait(false);
			try
			{
				LocalApiService.Start(port);
			}
			catch (HttpListenerException ex)
			{
				lastError = $"第 {attempt} 次端口 {port}：{ex.Message}";
				if (LocalApiService.IsRunning) LocalApiService.Stop();
				await Task.Delay(25 * attempt).ConfigureAwait(false);
				continue;
			}

			if (LocalApiService.IsRunning && LocalApiService.Port == port)
			{
				return port;
			}

			if (LocalApiService.IsRunning) LocalApiService.Stop();
			lastError = $"第 {attempt} 次端口 {port}：Start 返回后 IsRunning=false";
			await Task.Delay(25 * attempt).ConfigureAwait(false);
		}

		throw new InvalidOperationException(
			$"LocalApiService 启动失败（已重试 {MaxStartAttempts} 次换端口）；最后一次 {port}；最近错误：{lastError}");
	}
}
