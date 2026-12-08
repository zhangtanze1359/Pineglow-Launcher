using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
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
/// v1.0.11 起「首次自动换源」停用（D1）：端点保留只为兼容，
/// 必须**只给建议、不写配置**。
///
/// <para>
/// 这组测试钉的是行为，不是源码文本：
/// 在真实 HTTP 入口上调用 <c>POST /api/sources/auto-select</c>，
/// 用<b>可记录的配置存储</b>观察是否发生写盘，用<b>桩 HttpClient</b> 把测速留在线内，
/// 不触碰外网、也不读实现文件。
/// </para>
/// </summary>
[Collection("LocalApiService")]
public sealed class AutoSelectSourceDisabledTests
{
	[Fact]
	public async Task AutoSelect_DoesNotWriteConfig_AndReportsNotApplied()
	{
		await using var h = await Harness.StartAsync(new AppConfig { DownloadSource = "official" });
		int savesBefore = h.Store.SaveCount;
		int narrowSavesBefore = h.Store.SaveConfigOnlyCount;

		using JsonDocument doc = await h.PostAutoSelectAsync();
		JsonElement root = doc.RootElement;

		Assert.True(root.GetProperty("ok").GetBoolean());
		Assert.False(root.GetProperty("applied").GetBoolean(), "停用后 applied 必须恒为 false");
		Assert.False(root.GetProperty("changed").GetBoolean(), "停用后不得报告 changed");
		Assert.Equal("auto-select-disabled", root.GetProperty("reason").GetString());
		Assert.Equal("official", root.GetProperty("selected").GetString());
		Assert.True(root.TryGetProperty("recommended", out JsonElement recommended), "必须保留 recommended 只作参考");
		Assert.Contains(recommended.GetString(), new[] { "official", "bmclapi" });
		// 桩测速两个源都可达，延迟必须被真实填上，而不是 -1。
		Assert.True(root.GetProperty("officialLatencyMs").GetInt64() >= 0);
		Assert.True(root.GetProperty("bmclapiLatencyMs").GetInt64() >= 0);

		Assert.Equal(savesBefore, h.Store.SaveCount);
		Assert.Equal(narrowSavesBefore, h.Store.SaveConfigOnlyCount);
		Assert.Equal("official", h.Config.DownloadSource);
		Assert.False(h.Config.DownloadSourceAutoSelected);
		Assert.False(h.Config.DownloadSourceUserSelected);
	}

	[Fact]
	public async Task AutoSelect_KeepsUserManualMirrorChoice()
	{
		var config = new AppConfig
		{
			DownloadSource = "bmclapi",
			UseMirror = true,
			DownloadSourceUserSelected = true,
			DownloadSourceAutoSelected = true
		};
		await using var h = await Harness.StartAsync(config);
		int savesBefore = h.Store.SaveCount;

		using JsonDocument doc = await h.PostAutoSelectAsync();
		JsonElement root = doc.RootElement;

		Assert.False(root.GetProperty("applied").GetBoolean());
		Assert.Equal("bmclapi", root.GetProperty("selected").GetString());

		// 用户手动选的源不得被建议值改写，也不得因为调用端点而被再写一次盘。
		Assert.Equal(savesBefore, h.Store.SaveCount);
		Assert.Equal("bmclapi", h.Config.DownloadSource);
		Assert.True(h.Config.UseMirror);
	}

	[Fact]
	public void AutoSelectRouteStillRegistered()
	{
		// 旧前端/旧脚本可能还在调用；端点只能保留为兼容入口，不能直接消失。
		Assert.NotNull(LocalApiService.ResolveRoute("POST", new[] { "api", "sources", "auto-select" }));
	}

	private sealed class RecordingConfigStore(AppConfig initial) : IConfigStore
	{
		public AppConfig Current { get; } = initial;
		public int SaveCount { get; private set; }
		public int SaveConfigOnlyCount { get; private set; }

		public AppConfig Load() => Current;

		public void Save(AppConfig config) => SaveCount++;

		public void SaveConfigOnly(AppConfig config) => SaveConfigOnlyCount++;
	}

	/// <summary>所有测速请求直接 200，模拟「两个源都可达」，避免测试打真网。</summary>
	private sealed class ReachableProbeHandler : HttpMessageHandler
	{
		protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
		{
			return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
			{
				Content = new StringContent("{}", Encoding.UTF8, "application/json")
			});
		}
	}

	private sealed class Harness : IAsyncDisposable
	{
		public HttpClient Client { get; }
		public RecordingConfigStore Store { get; }
		public AppConfig Config => Store.Current;
		public string SessionToken => LocalApiService.SessionTokenForTests;

		private readonly IDisposable _dependenciesScope;
		private readonly IDisposable _apiScope;
		private readonly StorageRoots _roots;
		private bool _disposed;

		private Harness(RecordingConfigStore store, int port, IDisposable dependenciesScope, IDisposable apiScope, StorageRoots roots)
		{
			Store = store;
			_dependenciesScope = dependenciesScope;
			_apiScope = apiScope;
			_roots = roots;
			Client = new HttpClient { BaseAddress = new Uri($"http://127.0.0.1:{port}/"), Timeout = TimeSpan.FromSeconds(15) };
		}

		public static async Task<Harness> StartAsync(AppConfig initial)
		{
			if (LocalApiService.IsRunning)
			{
				throw new InvalidOperationException("LocalApiService 已在运行；测试不能启动新端口。");
			}

			string recovery = TempDir("recovery");
			string bisect = TempDir("bisect");
			string diagnostics = TempDir("diagnostics");
			var roots = new StorageRoots(recovery, bisect, diagnostics);
			var store = new RecordingConfigStore(initial);

			var probeClient = new HttpClient(new ReachableProbeHandler()) { Timeout = TimeSpan.FromSeconds(5) };
			IDisposable? apiScope = null;
			IDisposable dependenciesScope = LocalApiService.OverrideHostDependenciesForTest(dependencies =>
			{
				apiScope = dependencies.Http.OverrideApiClient(probeClient);
				return dependencies.WithStore(store).WithRoots(roots);
			});
			Assert.NotNull(apiScope);

			int port = await AcquirePortAsync();
			LocalApiService.Start(port);
			if (!LocalApiService.IsRunning || LocalApiService.Port != port)
			{
				if (LocalApiService.IsRunning) LocalApiService.Stop();
				apiScope!.Dispose();
				dependenciesScope.Dispose();
				throw new InvalidOperationException($"LocalApiService 启动失败；期望 {port}");
			}

			return new Harness(store, port, dependenciesScope, apiScope!, roots);
		}

		public async Task<JsonDocument> PostAutoSelectAsync()
		{
			using var req = new HttpRequestMessage(HttpMethod.Post, "/api/sources/auto-select")
			{
				Content = new StringContent("{}", Encoding.UTF8, "application/json")
			};
			req.Headers.Add("X-Pineglow-Token", SessionToken);
			using HttpResponseMessage resp = await Client.SendAsync(req);
			Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
			string body = await resp.Content.ReadAsStringAsync();
			return JsonDocument.Parse(body);
		}

		private static string TempDir(string kind)
		{
			string path = Path.Combine(Path.GetTempPath(), $"pineglow-autoselect-{kind}-{Guid.NewGuid():N}");
			Directory.CreateDirectory(path);
			return path;
		}

		private static async Task<int> AcquirePortAsync()
		{
			for (int i = 0; i < 200; i++)
			{
				int port = 51000 + (Random.Shared.Next(0, 9000));
				try
				{
					var listener = new TcpListener(IPAddress.Loopback, port);
					listener.Start();
					listener.Stop();
					return port;
				}
				catch
				{
				}
			}
			throw new InvalidOperationException("找不到可用端口");
		}

		public ValueTask DisposeAsync()
		{
			if (_disposed) return ValueTask.CompletedTask;
			_disposed = true;
			try { if (LocalApiService.IsRunning) LocalApiService.Stop(); } catch { }
			try { Client.Dispose(); } catch { }
			try { _apiScope.Dispose(); } catch { }
			try { _dependenciesScope.Dispose(); } catch { }
			foreach (string dir in new[] { _roots.Recovery, _roots.Bisect, _roots.Diagnostics })
			{
				try { if (Directory.Exists(dir)) Directory.Delete(dir, true); } catch { }
			}
			return ValueTask.CompletedTask;
		}
	}
}
