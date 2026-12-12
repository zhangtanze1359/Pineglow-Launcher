using System;
using System.Collections.Generic;
using System.IO;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-30 第②步的真 HTTP 接线证据：两个 host 实例（不同依赖、相同 instanceId）同时服务请求，
/// 各自的 /api/state 与 /api/update 读的是**自己**的域注册表与配置存储。
///
/// 这补上了第①步只测“域对象互不相同”的缺口：现在请求真的经过两个 listener，
/// 路由处理在请求上下文里解析到正确的 host（<c>AmbientHost</c>）。
/// </summary>
[Collection("LocalApiService")]
public sealed class MultiHostIsolationTests : IAsyncLifetime
{
	private const string SharedInstanceId = "shared-instance";

	private LocalApiHost _hostA = null!;
	private LocalApiHost _hostB = null!;
	private int _portA;
	private int _portB;
	private string _rootA = string.Empty;
	private string _rootB = string.Empty;
	private readonly List<string> _tempRoots = new List<string>();

	public async Task InitializeAsync()
	{
		_rootA = TempDir("a");
		_rootB = TempDir("b");
		_hostA = NewHost(_rootA, "玩家A");
		_hostB = NewHost(_rootB, "玩家B");
		_portA = await StartHostAsync(_hostA);
		_portB = await StartHostAsync(_hostB);
	}

	public async Task DisposeAsync()
	{
		try { if (_hostA.IsRunning) _hostA.Stop(); } catch { }
		try { if (_hostB.IsRunning) _hostB.Stop(); } catch { }
		await Task.CompletedTask;
		foreach (string dir in _tempRoots)
		{
			try { if (Directory.Exists(dir)) Directory.Delete(dir, true); } catch { }
		}
	}

	private string TempDir(string tag)
	{
		string path = Path.Combine(Path.GetTempPath(), "pg-multihost-" + tag + "-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(path);
		_tempRoots.Add(path);
		return path;
	}

	private LocalApiHost NewHost(string root, string playerName)
	{
		var config = new AppConfig
		{
			GameDirectory = root,
			PlayerName = playerName,
			SelectedInstanceId = SharedInstanceId,
			Instances = new List<GameInstance>
			{
				new GameInstance { Id = SharedInstanceId, Name = "共享 id 实例", GameDirectory = root, LoaderType = "Vanilla" }
			}
		};
		var roots = new StorageRoots(TempDir("rec"), TempDir("bis"), TempDir("dia"));
		var deps = new HostDependencies(new RouteTestMemoryConfigStore(config), roots, new OutboundHttp());
		return new LocalApiHost(deps);
	}

	private static async Task<int> StartHostAsync(LocalApiHost host)
	{
		string lastError = string.Empty;
		for (int attempt = 1; attempt <= 12; attempt++)
		{
			int port = await TestPortAllocator.AcquireAsync();
			try
			{
				LocalApiService.StartHostForTest(host, port);
				if (host.IsRunning && host.Port == port) return port;
			}
			catch (System.Net.HttpListenerException ex)
			{
				lastError = ex.Message;
			}
			if (host.IsRunning) host.Stop();
			await Task.Delay(25 * attempt);
		}
		throw new InvalidOperationException("无法启动测试 host：" + lastError);
	}

	private static async Task<(int Status, string Body)> GetAsync(int port, string path, string? origin = null)
	{
		using var client = new HttpClient { BaseAddress = new Uri($"http://127.0.0.1:{port}/"), Timeout = TimeSpan.FromSeconds(30) };
		using var req = new HttpRequestMessage(HttpMethod.Get, path);
		req.Headers.Add("X-Pineglow-Token", LocalApiService.SessionTokenForTests);
		if (origin != null) req.Headers.Add("Origin", origin);
		using HttpResponseMessage resp = await client.SendAsync(req);
		return ((int)resp.StatusCode, await resp.Content.ReadAsStringAsync());
	}

	private static string ConfigString(string body, string property)
	{
		using JsonDocument json = JsonDocument.Parse(body);
		return json.RootElement.GetProperty("config").GetProperty(property).GetString() ?? string.Empty;
	}

	[Fact]
	public async Task TwoHosts_SameInstanceId_StateAndUpdateComeFromTheirOwnHost()
	{
		// 1) /api/state：两个 host 各自的配置存储，互不串
		(int statusA, string stateA) = await GetAsync(_portA, "/api/state");
		(int statusB, string stateB) = await GetAsync(_portB, "/api/state");
		Assert.Equal(200, statusA);
		Assert.Equal(200, statusB);
		Assert.Equal("玩家A", ConfigString(stateA, "playerName"));
		Assert.Equal("玩家B", ConfigString(stateB, "playerName"));
		using (JsonDocument jsonA = JsonDocument.Parse(stateA))
		using (JsonDocument jsonB = JsonDocument.Parse(stateB))
		{
			Assert.Equal(SharedInstanceId, jsonA.RootElement.GetProperty("instances")[0].GetProperty("id").GetString());
			Assert.Equal(SharedInstanceId, jsonB.RootElement.GetProperty("instances")[0].GetProperty("id").GetString());
		}

		// 2) /api/update：直接改 A 的域注册表，A 读到 downloading，B 仍是 idle
		lock (_hostA.Domains.UpdateGate)
		{
			_hostA.Domains.UpdateState = "downloading";
			_hostA.Domains.UpdateProgress = 21.5;
			_hostA.Domains.UpdateVersion = "9.9.9";
		}

		(int upStatusA, string updateA) = await GetAsync(_portA, "/api/update");
		(int upStatusB, string updateB) = await GetAsync(_portB, "/api/update");
		Assert.Equal(200, upStatusA);
		Assert.Equal(200, upStatusB);
		using (JsonDocument jsonA = JsonDocument.Parse(updateA))
		{
			Assert.Equal("downloading", jsonA.RootElement.GetProperty("state").GetString());
			Assert.Equal(21.5, jsonA.RootElement.GetProperty("progress").GetDouble());
			Assert.Equal("9.9.9", jsonA.RootElement.GetProperty("version").GetString());
		}
		using (JsonDocument jsonB = JsonDocument.Parse(updateB))
		{
			Assert.Equal("idle", jsonB.RootElement.GetProperty("state").GetString());
			Assert.Equal(0.0, jsonB.RootElement.GetProperty("progress").GetDouble());
		}
	}


	[Fact]
	public async Task TwoHosts_HealthAndOrigin_AreBoundToTheServingHost()
	{
		// P1：/api/health 返回**当前** host 的端口（不是默认 host 的）
		(int healthStatusA, string healthA) = await GetAsync(_portA, "/api/health");
		(int healthStatusB, string healthB) = await GetAsync(_portB, "/api/health");
		Assert.Equal(200, healthStatusA);
		Assert.Equal(200, healthStatusB);
		using (JsonDocument jsonA = JsonDocument.Parse(healthA))
		using (JsonDocument jsonB = JsonDocument.Parse(healthB))
		{
			Assert.Equal(_portA, jsonA.RootElement.GetProperty("port").GetInt32());
			Assert.Equal(_portB, jsonB.RootElement.GetProperty("port").GetInt32());
		}
		Assert.NotEqual(_portA, _portB);

		// P1：Origin 校验按当前 host 端口——B 收到 B 的 origin 通过，收到 A 的 origin 拒绝
		(int ownOriginStatus, _) = await GetAsync(_portB, "/api/state", $"http://127.0.0.1:{_portB}");
		Assert.Equal(200, ownOriginStatus);

		(int foreignOriginStatus, _) = await GetAsync(_portB, "/api/state", $"http://127.0.0.1:{_portA}");
		Assert.Equal(403, foreignOriginStatus);
	}

	[Fact]
	public async Task TwoHosts_SameInstanceId_DownloadTasksArePerHost()
	{
		lock (_hostA.Domains.DownloadGate)
		{
			_hostA.Domains.DownloadTasks.Add(new DownloadTaskEntry
			{
				Id = "dl-shared",
				VersionId = "1.21.1",
				InstanceId = SharedInstanceId,
				Status = "downloading",
				StartedAt = DateTimeOffset.Now,
			});
		}

		(int statusA, string bodyA) = await GetAsync(_portA, "/api/downloads");
		(int statusB, string bodyB) = await GetAsync(_portB, "/api/downloads");
		Assert.Equal(200, statusA);
		Assert.Equal(200, statusB);

		using JsonDocument jsonA = JsonDocument.Parse(bodyA);
		using JsonDocument jsonB = JsonDocument.Parse(bodyB);
		JsonElement tasksA = jsonA.RootElement.GetProperty("tasks");
		JsonElement tasksB = jsonB.RootElement.GetProperty("tasks");
		Assert.Contains(tasksA.EnumerateArray(), t => t.GetProperty("id").GetString() == "dl-shared");
		Assert.DoesNotContain(tasksB.EnumerateArray(), t => t.GetProperty("id").GetString() == "dl-shared");
	}
}
