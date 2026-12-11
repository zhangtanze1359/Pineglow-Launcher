using System;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// 2026-10-03 P0 收口（W2）：HTTP 层路由契约测试的共享夹具。
///
/// 注入方式与 <c>AiCancelAndRedirectTests</c> 内的私有 TestHarness 一致
/// （MemoryConfigStore + OverrideHostDependenciesForTest + 真实 listener + 真实 HttpClient），
/// 但独立成文件，不修改既有测试——避免扰动 612 个已通过的用例。
///
/// 安全边界：
///   - 配置读写走内存 store，不落盘真实 config.json / .bak / .prev（见 RealConfigGuard）。
///   - 请求只打 127.0.0.1 的动态空闲端口。
///   - 调用方必须把 AppConfig.GameDirectory 与 GameInstance.GameDirectory 都指向合成临时目录；
///     否则 ResolveGameDirectory 会回退到真实 .minecraft 目录。
/// </summary>
internal sealed class RouteTestMemoryConfigStore : IConfigStore
{
	public AppConfig Current { get; }

	public RouteTestMemoryConfigStore(AppConfig initial) { Current = initial; }

	public AppConfig Load() => Current;

	public void Save(AppConfig config) { /* 测试不持久化 */ }
}

/// <summary>真实配置目录的改动护栏：启动前/释放后各捕获一次，不一致即失败。</summary>
internal sealed class RealConfigGuard : IEquatable<RealConfigGuard>
{
	public string ConfigPath { get; }
	public string? JsonSha { get; }
	public string? BakSha { get; }
	public string? PrevSha { get; }
	public bool IsAbsent => JsonSha == null && BakSha == null && PrevSha == null;

	/// <summary>
	/// A21：真实 <c>%APPDATA%</c> 下**三个存储根**的文件数快照。
	///
	/// 为什么加在这里：本类在 <see cref="LocalApiTestHarness.DisposeAsync"/> 里被比对（不等即失败），
	/// 因此把三个根纳入本类，就能**自动保护每一个使用主夹具的测试** ——
	/// 而不是逐个去补各夹具的重定向（第 47 轮实测：漏重定向的那一个真的一直在写）。
	///
	/// 只统计**有专用重定向缝**的三个根（diagnostics / recovery / bisect）；
	/// `cache` / `content-icons` 等由产品正常使用、夹具没有对应缝，**不纳入**（避免误报）。
	/// </summary>
	public int DiagnosticsCount { get; }
	public int RecoveryCount { get; }
	public int BisectCount { get; }

	private RealConfigGuard(string p)
	{
		ConfigPath = p;
		JsonSha = ReadOrNull(Path.Combine(p, "config.json"));
		BakSha = ReadOrNull(Path.Combine(p, "config.json.bak"));
		PrevSha = ReadOrNull(Path.Combine(p, "config.json.prev"));
		DiagnosticsCount = CountFilesOrZero(Path.Combine(p, "diagnostics"));
		RecoveryCount = CountFilesOrZero(Path.Combine(p, "recovery"));
		BisectCount = CountFilesOrZero(Path.Combine(p, "bisect"));
	}

	public static RealConfigGuard Capture() => new RealConfigGuard(PlatformPaths.GetConfigDirectory());

	public bool Equals(RealConfigGuard? o) => o != null
		&& ConfigPath == o.ConfigPath && JsonSha == o.JsonSha && BakSha == o.BakSha && PrevSha == o.PrevSha
		&& DiagnosticsCount == o.DiagnosticsCount && RecoveryCount == o.RecoveryCount && BisectCount == o.BisectCount;

	public override bool Equals(object? obj) => Equals(obj as RealConfigGuard);

	public override int GetHashCode() => ConfigPath.GetHashCode();

	public override string ToString() => IsAbsent
		? $"CONFIG_ABSENT (path={ConfigPath}) diag={DiagnosticsCount} rec={RecoveryCount} bisect={BisectCount}"
		: $"json={JsonSha}, bak={BakSha}, prev={PrevSha}, diag={DiagnosticsCount}, rec={RecoveryCount}, bisect={BisectCount}";

	private static int CountFilesOrZero(string dir)
	{
		try
		{
			return Directory.Exists(dir) ? Directory.GetFiles(dir, "*", SearchOption.AllDirectories).Length : 0;
		}
		catch
		{
			return 0;
		}
	}

	private static string? ReadOrNull(string path)
	{
		if (!File.Exists(path)) return null;
		using FileStream fs = File.OpenRead(path);
		using var sha = System.Security.Cryptography.SHA256.Create();
		return Convert.ToHexString(sha.ComputeHash(fs));
	}
}

/// <summary>启动真实 <see cref="LocalApiService"/> 的最小 HTTP 测试夹具。</summary>
internal sealed class LocalApiTestHarness : IAsyncDisposable
{
	public HttpClient Client { get; }
	public string SessionToken => LocalApiService.SessionTokenForTests;
	public int Port { get; }

	/// <summary>MR04：本次测试专用的恢复区根目录（临时目录，用后删除）。</summary>
	public string RecoveryRoot { get; }

	/// <summary>MR07：本次测试专用的二分定位落盘根目录（临时目录，用后删除）。</summary>
	public string BisectStoreRoot { get; }

	/// <summary>MR08：本次测试专用的诊断报告根目录（临时目录，用后删除）。</summary>
	public string DiagnosticStoreRoot { get; }

	/// <summary>本次测试专用的依赖作用域（config store + 三个存储根，一次替换）。</summary>
	private readonly IDisposable _hostScope;

	/// <summary>本次测试专用的存储根（临时目录，用后删除）。</summary>
	private readonly StorageRoots _roots;

	private readonly RealConfigGuard _pre;
	private bool _disposed;
	private static int _nextPortSeed = 700;

	private LocalApiTestHarness(int port, IDisposable hostScope, StorageRoots roots, RealConfigGuard pre)
	{
		Port = port;
		_hostScope = hostScope;
		_roots = roots;
		RecoveryRoot = roots.Recovery;
		BisectStoreRoot = roots.Bisect;
		DiagnosticStoreRoot = roots.Diagnostics;
		_pre = pre;
		Client = new HttpClient
		{
			BaseAddress = new Uri($"http://127.0.0.1:{port}/"),
			Timeout = TimeSpan.FromSeconds(20)
		};
	}

	public static async Task<LocalApiTestHarness> StartAsync(AppConfig initial)
	{
		// 默认：内存存储（多数用例用它）
		return await StartAsync(new RouteTestMemoryConfigStore(initial), initial).ConfigureAwait(false);
	}

	/// <summary>
	/// 只在个别用例里替换出站客户端等宿主依赖；配置存储与三个存储根仍由夹具统一重定向。
	/// </summary>
	public static async Task<LocalApiTestHarness> StartAsync(
		AppConfig initial,
		Func<HostDependencies, HostDependencies>? mutateHostDependencies)
	{
		return await StartAsync(new RouteTestMemoryConfigStore(initial), initial, mutateHostDependencies).ConfigureAwait(false);
	}

	/// <summary>
	/// MR03 补测新增重载：允许调用方传入自己的 IConfigStore，
	/// 用于对照「夹具存储 vs 生产语义存储」的差异。既有调用方一律走上面的重载，行为不变。
	/// </summary>
	public static async Task<LocalApiTestHarness> StartAsync(IConfigStore store, AppConfig initial)
	{
		return await StartAsync(store, initial, mutateHostDependencies: null).ConfigureAwait(false);
	}

	public static async Task<LocalApiTestHarness> StartAsync(
		IConfigStore store,
		AppConfig initial,
		Func<HostDependencies, HostDependencies>? mutateHostDependencies)
	{
		RealConfigGuard pre = RealConfigGuard.Capture();

		// 候选 ③ 第 2 步：四个重定向现在是一次替换。
		// 拆成四个独立 override 的旧写法允许"只换了一个或两个"，漏掉的根会写真实 %APPDATA%
		// （第 47 轮实测：诊断报告一直在写）。
		string recoveryRoot = Path.Combine(Path.GetTempPath(), "pineglow-recovery-test-" + Guid.NewGuid().ToString("N"));
		Directory.CreateDirectory(recoveryRoot);
		string bisectRoot = Path.Combine(Path.GetTempPath(), "pineglow-bisect-test-" + Guid.NewGuid().ToString("N"));
		Directory.CreateDirectory(bisectRoot);
		string diagnosticRoot = Path.Combine(Path.GetTempPath(), "pineglow-diag-test-" + Guid.NewGuid().ToString("N"));
		Directory.CreateDirectory(diagnosticRoot);

		StorageRoots roots = new StorageRoots(recoveryRoot, bisectRoot, diagnosticRoot);
		IDisposable scope = LocalApiService.OverrideHostDependenciesForTest(dependencies =>
		{
			HostDependencies next = dependencies.WithStore(store).WithRoots(roots);
			return mutateHostDependencies == null ? next : mutateHostDependencies(next);
		});
		Assert.NotNull(scope);

		if (LocalApiService.IsRunning)
		{
			scope.Dispose();
			throw new InvalidOperationException("LocalApiService 已在运行；测试不能启动新端口。");
		}

		// 端口获取是 **TOCTOU**：先探测再交给 HttpListener 绑定，中间有窗口。
		// T-50（2026-12-11）实测：本机第三方程序（BeaconLink 的 dengta/NekoHelper）
		// 会以 0.0.0.0 长期占住 52xxx 的一段；原实现用固定公式在 52000–61000 里挑端口，
		// 再用 **IPAddress.Loopback** 试绑——两个坑同时踩：
		//   1. 0.0.0.0 与 127.0.0.1 的占用关系不对称：Loopback 试绑**成功**，
		//      HttpListener 却报「另一个程序正在使用此文件」（全量跑偶发一片红的直接原因）；
		//   2. 固定区间还会撞上 Hyper-V 的 TCP 排除段（本机 52743–52842 等），
		//      这些端口 raw socket 直接拒绝，重试同一区间只是换一个坑。
		// 现在：每个用例仍然拿一个**独立**的临时端口（保留原有隔离，后台轮询类用例
		// dispose 后在途请求不会打到下一个用例的 listener 上），用 **IPAddress.Any**
		// 复验（Any 能覆盖 0.0.0.0 占坑），失败则换端口重试并短暂退避。
		int port = 0;
		bool started = false;
		string lastStartError = string.Empty;
		for (int attempt = 1; attempt <= 12 && !started; attempt++)
		{
			port = await AcquirePortAsync().ConfigureAwait(false);
			try
			{
				LocalApiService.Start(port);
			}
			catch (System.Net.HttpListenerException ex)
			{
				// 端口在探测与绑定之间被别的程序抢走 → 换端口重试（每次都是新的临时端口）
				lastStartError = $"第 {attempt} 次端口 {port}：{ex.Message}";
				if (LocalApiService.IsRunning) LocalApiService.Stop();
				await Task.Delay(25 * attempt).ConfigureAwait(false);
				continue;
			}

			if (LocalApiService.IsRunning && LocalApiService.Port == port)
			{
				started = true;
				break;
			}

			if (LocalApiService.IsRunning) LocalApiService.Stop();
			lastStartError = $"第 {attempt} 次端口 {port}：Start 返回后 IsRunning=false";
			await Task.Delay(25 * attempt).ConfigureAwait(false);
		}

		if (!started)
		{
			if (LocalApiService.IsRunning) LocalApiService.Stop();
			scope.Dispose();
			throw new InvalidOperationException(
				$"LocalApiService 启动失败（已重试 12 次换端口）；最后一次 {port}，实际 {(LocalApiService.IsRunning ? LocalApiService.Port : -1)}；最近错误：{lastStartError}");
		}

		return new LocalApiTestHarness(port, scope, roots, pre);
	}

	/// <summary>发一次真实 HTTP 请求，返回 (状态码, 响应体)。</summary>
	public async Task<(int Status, string Body)> SendAsync(HttpMethod method, string path, object? body = null)
	{
		using var req = new HttpRequestMessage(method, path);
		if (body != null)
		{
			req.Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
		}
		req.Headers.Add("X-Pineglow-Token", SessionToken);

		using HttpResponseMessage resp = await Client.SendAsync(req).ConfigureAwait(false);
		string text = await resp.Content.ReadAsStringAsync().ConfigureAwait(false);
		return ((int)resp.StatusCode, text);
	}

	public async ValueTask DisposeAsync()
	{
		if (_disposed) return;
		_disposed = true;

		Exception? firstError = null;
		try { if (LocalApiService.IsRunning) LocalApiService.Stop(); }
		catch (Exception ex) { firstError ??= new InvalidOperationException("LocalApiService.Stop 失败：" + ex.Message, ex); }
		try { Client.Dispose(); } catch (Exception ex) { firstError ??= ex; }
		try { _hostScope.Dispose(); } catch (Exception ex) { firstError ??= ex; }
		try { if (Directory.Exists(_roots.Recovery)) Directory.Delete(_roots.Recovery, true); } catch { }
		try { if (Directory.Exists(_roots.Bisect)) Directory.Delete(_roots.Bisect, true); } catch { }
		try { if (Directory.Exists(_roots.Diagnostics)) Directory.Delete(_roots.Diagnostics, true); } catch { }

		RealConfigGuard post = RealConfigGuard.Capture();
		if (!_pre.Equals(post))
		{
			firstError ??= new InvalidOperationException($"真实 config 状态被改动！pre={_pre} post={post}");
		}

		if (firstError != null) throw firstError;
		await ValueTask.CompletedTask;
	}

	/// <summary>
	/// 取一个**真的能开 HttpListener** 的端口。
	///
	/// T-50：向 OS 要一个临时端口（不在固定区间里赌），并用
	/// <see cref="IPAddress.Any"/> 复验——HttpListener 实际需要的是「全地址可绑定」，
	/// 而不是「127.0.0.1 可绑定」（两者在本机实测结果不同）。
	/// </summary>
	private static async Task<int> AcquirePortAsync()
	{
		for (int i = 0; i < 64; i++)
		{
			int candidate = AllocateEphemeralPort();
			if (IsPortFreeForHttpListener(candidate)) return candidate;
			await Task.Delay(10).ConfigureAwait(false);
		}

		// 兜底：OS 临时端口全部不可用（理论路径，保留旧公式但同样用 Any 复验）。
		int seed = Interlocked.Increment(ref _nextPortSeed) | 1;
		for (int i = 0; i < 200; i++)
		{
			int p = 52000 + ((seed + i * 41) % 9000);
			if (IsPortFreeForHttpListener(p)) return p;
		}
		throw new InvalidOperationException("找不到可用端口（IPAddress.Any 探测连续失败）");
	}

	/// <summary>向 OS 要一个空闲临时端口（bind 0 后立即释放）。</summary>
	private static int AllocateEphemeralPort()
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
}
