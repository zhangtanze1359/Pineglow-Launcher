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
	/// <summary>t97：进入夹具前的 GitHub 回退探测缝，释放时还原（夹具期间用受控桩，不打真实外网）。</summary>
	private readonly Func<HttpClient, CancellationToken, Task<UpdateService.GitHubReleaseInfo?>>? _previousGitHubProbe;
	private bool _disposed;

	private LocalApiTestHarness(
		int port,
		IDisposable hostScope,
		StorageRoots roots,
		RealConfigGuard pre,
		Func<HttpClient, CancellationToken, Task<UpdateService.GitHubReleaseInfo?>>? previousGitHubProbe)
	{
		Port = port;
		_hostScope = hostScope;
		_roots = roots;
		RecoveryRoot = roots.Recovery;
		BisectStoreRoot = roots.Bisect;
		DiagnosticStoreRoot = roots.Diagnostics;
		_pre = pre;
		_previousGitHubProbe = previousGitHubProbe;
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

		// t97：/api/update/check 现在会探测 GitHub Releases 作回退。路由级用例必须离线可复现，
		// 所以夹具期间把探测缝换成「没有可用发布」的受控实现，释放时还原。
		// 这里**不改任何断言**：只保证这些用例不会因为访问 api.github.com 而变慢或结果漂移。
		Func<HttpClient, CancellationToken, Task<UpdateService.GitHubReleaseInfo?>>? previousGitHubProbe =
			UpdateService.GitHubReleaseFetcherForTest;
		UpdateService.GitHubReleaseFetcherForTest = (_, _) => Task.FromResult<UpdateService.GitHubReleaseInfo?>(null);

		// 候选 ③ 第 2 步：四个重定向现在是一次替换。
		// 拆成四个独立 override 的旧写法允许"只换了一个或两个"，漏掉的根会写真实 %APPDATA%
		// （第 47 轮实测：诊断报告一直在写）。
		string recoveryRoot = Path.Combine(Path.GetTempPath(), "pineglow-recovery-test-" + Guid.NewGuid().ToString("N"));
		Directory.CreateDirectory(recoveryRoot);
		string bisectRoot = Path.Combine(Path.GetTempPath(), "pineglow-bisect-test-" + Guid.NewGuid().ToString("N"));
		Directory.CreateDirectory(bisectRoot);
		string diagnosticRoot = Path.Combine(Path.GetTempPath(), "pineglow-diag-test-" + Guid.NewGuid().ToString("N"));
		Directory.CreateDirectory(diagnosticRoot);

		string themesRoot = Path.Combine(Path.GetTempPath(), "pineglow-themes-test-" + Guid.NewGuid().ToString("N"));
		Directory.CreateDirectory(themesRoot);
		string newsCacheRoot = Path.Combine(Path.GetTempPath(), "pineglow-news-cache-test-" + Guid.NewGuid().ToString("N"));
		Directory.CreateDirectory(newsCacheRoot);
		StorageRoots roots = new StorageRoots(recoveryRoot, bisectRoot, diagnosticRoot, themesRoot, newsCacheRoot);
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

		// T-53：端口获取统一走 TestPortAllocator（OS 临时端口 + IPAddress.Any 复验 + 有界重试），
		// 与三个自建 harness 同一口径；本夹具不再自己维护一份探测实现。
		int port;
		try
		{
			port = await TestPortAllocator.StartLocalApiServiceAsync().ConfigureAwait(false);
		}
		catch
		{
			if (LocalApiService.IsRunning) LocalApiService.Stop();
			scope.Dispose();
			throw;
		}

		return new LocalApiTestHarness(port, scope, roots, pre, previousGitHubProbe);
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
		try { if (!string.IsNullOrWhiteSpace(_roots.Themes) && Directory.Exists(_roots.Themes)) Directory.Delete(_roots.Themes, true); } catch { }
		try { if (!string.IsNullOrWhiteSpace(_roots.NewsCache) && Directory.Exists(_roots.NewsCache)) Directory.Delete(_roots.NewsCache, true); } catch { }
		try { UpdateService.GitHubReleaseFetcherForTest = _previousGitHubProbe; } catch { }

		RealConfigGuard post = RealConfigGuard.Capture();
		if (!_pre.Equals(post))
		{
			firstError ??= new InvalidOperationException($"真实 config 状态被改动！pre={_pre} post={post}");
		}

		if (firstError != null) throw firstError;
		await ValueTask.CompletedTask;
	}

	/// <summary>
	/// T-53：实现已迁到 <see cref="TestPortAllocator"/>（与三个自建 harness 共用）。
	/// 这里保留转发，是因为端口探测的回归用例（LocalApiTestHarnessPortTests）
	/// 一直以本夹具为被测入口；断言未变。
	/// </summary>
	internal static bool IsPortFreeForHttpListener(int port) => TestPortAllocator.IsPortFreeForHttpListener(port);
}
