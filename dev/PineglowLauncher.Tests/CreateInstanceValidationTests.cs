using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// t89：实例「+」→ 新建实例的服务端契约。
/// 空名 / 重名（Trim + ToUpperInvariant，仅用于判重）都要求 **400 + 中文 message**，
/// 且拒绝时不得新增条目、不得改 SelectedInstanceId（判重在 config.Instances.Add 之前）。
/// </summary>
public sealed class CreateInstanceValidationTests
{
	private static AppConfig BuildConfig(params string[] names)
	{
		AppConfig cfg = new AppConfig();
		foreach (string name in names)
		{
			cfg.Instances.Add(new GameInstance { Id = Guid.NewGuid().ToString("N")[..8], Name = name });
		}
		cfg.SelectedInstanceId = cfg.Instances.Count > 0 ? cfg.Instances[0].Id : null;
		return cfg;
	}

	[Fact]
	public async Task CreateInstance_BlankName_Returns400WithChineseMessage_AndNoSideEffect()
	{
		await using Harness h = await Harness.StartAsync(BuildConfig("已有实例"));
		(int countBefore, string? selectedBefore) = await h.ListAsync();

		(int status, string body) = await h.PostCreateAsync(new { name = "   ", version = (string?)null });

		Assert.Equal(400, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		// 后端 JSON 默认把非 ASCII 转成 \u 转义，比较解码后的值而不是原始字符串
		Assert.Equal("实例名称不能为空", doc.RootElement.GetProperty("message").GetString());
		// 拒绝不留半成品：数量与选中实例都没动
		(int countAfter, string? selectedAfter) = await h.ListAsync();
		Assert.Equal(countBefore, countAfter);
		Assert.Equal(selectedBefore, selectedAfter);
	}

	[Fact]
	public async Task CreateInstance_DuplicateNameIgnoringCase_Returns400_AndNoSideEffect()
	{
		await using Harness h = await Harness.StartAsync(BuildConfig("Survival"));
		(int countBefore, string? selectedBefore) = await h.ListAsync();

		// 大小写不同 + 前后空白 → 仍算重名（Trim + ToUpperInvariant）
		(int status, string body) = await h.PostCreateAsync(new { name = "  sUrViVaL  ", version = (string?)null });

		Assert.Equal(400, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		Assert.Equal("实例名称已存在", doc.RootElement.GetProperty("message").GetString());
		(int countAfter, string? selectedAfter) = await h.ListAsync();
		Assert.Equal(countBefore, countAfter);
		Assert.Equal(selectedBefore, selectedAfter);
	}

	[Fact]
	public async Task CreateInstance_ValidName_CreatesInstanceAndReportsSelectedId()
	{
		await using Harness h = await Harness.StartAsync(BuildConfig("旧实例"));
		(int countBefore, _) = await h.ListAsync();

		(int status, string body) = await h.PostCreateAsync(new { name = "  测试实例  ", version = "1.20.1" });

		Assert.Equal(200, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		Assert.True(doc.RootElement.GetProperty("ok").GetBoolean());
		string createdId = doc.RootElement.GetProperty("instance").GetProperty("id").GetString()!;
		Assert.False(string.IsNullOrWhiteSpace(createdId));
		// 后端把新实例设为选中，并把结果回给前端（前端只读，不猜）
		Assert.Equal(createdId, doc.RootElement.GetProperty("selectedInstanceId").GetString());

		(int countAfter, string? selectedAfter) = await h.ListAsync();
		Assert.Equal(countBefore + 1, countAfter);
		Assert.Equal(createdId, selectedAfter);
		// 存储的是 trim 后的原名大小写（判重不改大小写）
		string listBody = await h.GetRawListAsync();
		using JsonDocument list = JsonDocument.Parse(listBody);
		// instance.Name 在匿名对象里落成 PascalCase 属性 Name；GetString() 会解码 \u 转义
		List<string?> names = list.RootElement.GetProperty("instances").EnumerateArray()
			.Select(i => i.TryGetProperty("name", out JsonElement n) ? n.GetString() : i.GetProperty("Name").GetString()).ToList();
		Assert.Contains("测试实例", names);
	}

	private sealed class MemoryConfigStore : IConfigStore
	{
		public AppConfig Current { get; }
		public MemoryConfigStore(AppConfig initial) { Current = initial; }
		public AppConfig Load() => Current;
		public void Save(AppConfig config) { /* 测试不落盘 */ }
	}

	private sealed class Harness : IAsyncDisposable
	{
		public HttpClient Client { get; private set; } = null!;
		public AppConfig Config { get; private set; } = null!;
		private IDisposable _scope = null!;
		private readonly List<string> _tempDirs = new List<string>();
		private bool _startedHere;

		public static async Task<Harness> StartAsync(AppConfig initial)
		{
			Harness h = new Harness { Config = initial };
			MemoryConfigStore store = new MemoryConfigStore(initial);
			string recovery = NewTempDir(h, "pg-t89-rec-");
			string bisect = NewTempDir(h, "pg-t89-bis-");
			string diagnostics = NewTempDir(h, "pg-t89-diag-");
			StorageRoots roots = new StorageRoots(recovery, bisect, diagnostics);
			h._scope = LocalApiService.OverrideHostDependenciesForTest(d => d.WithStore(store).WithRoots(roots));
			if (LocalApiService.IsRunning)
			{
				h._scope.Dispose();
				throw new InvalidOperationException("LocalApiService 已在运行；测试不能启动新端口。");
			}
			int port = await TestPortAllocator.StartLocalApiServiceAsync();
			h._startedHere = true;
			h.Client = new HttpClient
			{
				BaseAddress = new Uri($"http://127.0.0.1:{port}/"),
				Timeout = TimeSpan.FromSeconds(15),
			};
			return h;
		}

		private static string NewTempDir(Harness h, string prefix)
		{
			string dir = Path.Combine(Path.GetTempPath(), prefix + Guid.NewGuid().ToString("N")[..8]);
			Directory.CreateDirectory(dir);
			h._tempDirs.Add(dir);
			return dir;
		}

		public Task<(int status, string body)> PostCreateAsync(object payload)
		{
			HttpRequestMessage req = new HttpRequestMessage(HttpMethod.Post, "/api/instances")
			{
				Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json"),
			};
			req.Headers.Add("X-Pineglow-Token", LocalApiService.SessionTokenForTests);
			return SendAsync(req);
		}

		public async Task<(int count, string? selected)> ListAsync()
		{
			(int _, string body) = await GetRawAsync();
			using JsonDocument doc = JsonDocument.Parse(body);
			JsonElement arr = doc.RootElement.GetProperty("instances");
			string? selected = doc.RootElement.TryGetProperty("selectedInstanceId", out JsonElement sel) && sel.ValueKind == JsonValueKind.String
				? sel.GetString()
				: null;
			return (arr.GetArrayLength(), selected);
		}

		public async Task<string> GetRawListAsync() => (await GetRawAsync()).body;

		private Task<(int status, string body)> GetRawAsync()
		{
			HttpRequestMessage req = new HttpRequestMessage(HttpMethod.Get, "/api/instances");
			req.Headers.Add("X-Pineglow-Token", LocalApiService.SessionTokenForTests);
			return SendAsync(req);
		}

		private async Task<(int status, string body)> SendAsync(HttpRequestMessage req)
		{
			using HttpResponseMessage res = await Client.SendAsync(req);
			string text = await res.Content.ReadAsStringAsync();
			return ((int)res.StatusCode, text);
		}

		public async ValueTask DisposeAsync()
		{
			if (_startedHere && LocalApiService.IsRunning)
			{
				try { LocalApiService.Stop(); } catch { }
			}
			try { _scope?.Dispose(); } catch { }
			Client?.Dispose();
			foreach (string dir in _tempDirs)
			{
				try { if (Directory.Exists(dir)) Directory.Delete(dir, true); } catch { }
			}
			await Task.CompletedTask;
		}
	}
}
