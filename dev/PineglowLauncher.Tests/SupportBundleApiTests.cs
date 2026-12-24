using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// R4 / W1-3：真实 LocalApiService（本机回环 + 临时目录 + 内存 store）上的支持端点集成测试。
/// 确认 /api/support/errors、/api/support/bundle/preview、/api/support/bundle 真实可调，
/// 且响应/日志中不出现配置里的刷新令牌与 API Key。
/// </summary>
[Collection("LocalApiService")]
public class SupportBundleApiTests
{
	private sealed class MemoryConfigStore(AppConfig initial) : IConfigStore
	{
		public AppConfig Current { get; } = initial;
		public AppConfig Load() => Current;
		public void Save(AppConfig config) { }
		public void SaveConfigOnly(AppConfig config) { }
	}

	private sealed class CountingHandler : HttpMessageHandler
	{
		public int Calls;
		protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
		{
			Interlocked.Increment(ref Calls);
			return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("{}", Encoding.UTF8, "application/json") });
		}
	}

	[Fact]
	public async Task SupportEndpoints_ReturnCatalogPreviewAndLocalZip_WithoutLeakingConfigSecrets()
	{
		Assert.False(LocalApiService.IsRunning, "测试启动前 LocalApiService 不应在运行");
		string root = Path.Combine(Path.GetTempPath(), "pineglow-support-api-" + Guid.NewGuid().ToString("N"));
		Directory.CreateDirectory(root);
		const string refreshSecret = "MS-REFRESH-TOKEN-SHOULD-NOT-LEAK-123456";
		const string cfSecret = "CF-API-KEY-SHOULD-NOT-LEAK-654321";

		var config = new AppConfig
		{
			Instances = new List<GameInstance>
			{
				new GameInstance { Name = "诊断测试实例", MinecraftVersion = "1.21.6", LoaderType = "Fabric" }
			},
			DownloadSource = "official",
			UseMirror = true,
			MaxMemoryMb = 4096,
			UseAutoMemory = true,
			WindowWidth = 1280,
			WindowHeight = 720,
			MicrosoftRefreshToken = refreshSecret,
			MicrosoftAccessToken = "MS-ACCESS-TOKEN-SHOULD-NOT-LEAK-000000",
			CurseForgeApiKey = cfSecret,
			SelectedAccountId = "acc-secret-id"
		};
		var store = new MemoryConfigStore(config);
		var roots = new StorageRoots(Path.Combine(root, "recovery"), Path.Combine(root, "bisect"), Path.Combine(root, "diagnostics"));
		var handler = new CountingHandler();
		IDisposable? apiScope = null;
		IDisposable dependenciesScope = LocalApiService.OverrideHostDependenciesForTest(dependencies =>
		{
			apiScope = dependencies.Http.OverrideApiClient(new HttpClient(handler));
			return dependencies.WithStore(store).WithRoots(roots);
		});
		Assert.NotNull(apiScope);
		int port = await TestPortAllocator.StartLocalApiServiceAsync();
		try
		{
			using var client = new HttpClient { BaseAddress = new Uri($"http://127.0.0.1:{port}/"), Timeout = TimeSpan.FromSeconds(15) };
			string token = LocalApiService.SessionTokenForTests;
			HttpRequestMessage Get(string path)
			{
				var req = new HttpRequestMessage(HttpMethod.Get, path);
				req.Headers.Add("X-Pineglow-Token", token);
				return req;
			}

			// 1) 错误码目录
			using (HttpResponseMessage errorsResp = await client.SendAsync(Get("/api/support/errors")))
			{
				Assert.Equal(HttpStatusCode.OK, errorsResp.StatusCode);
				string body = await errorsResp.Content.ReadAsStringAsync();
				using JsonDocument doc = JsonDocument.Parse(body);
				Assert.Equal(JsonValueKind.Array, doc.RootElement.ValueKind);
				Assert.True(doc.RootElement.GetArrayLength() >= 12);
				bool foundMemory = false;
				var seen = new HashSet<string>(StringComparer.Ordinal);
				foreach (JsonElement item in doc.RootElement.EnumerateArray())
				{
					string code = item.GetProperty("code").GetString()!;
					Assert.True(seen.Add(code), "错误码重复：" + code);
					Assert.True(item.GetProperty("actions").GetArrayLength() <= SupportErrorCatalog.MaxActions, code + " 主操作超过两个");
					Assert.True(item.GetProperty("possibleCauses").GetArrayLength() >= 1);
					if (code == "PG-MEM-001") foundMemory = true;
				}
				Assert.True(foundMemory);
				Assert.DoesNotContain(refreshSecret, body, StringComparison.Ordinal);
				Assert.DoesNotContain(cfSecret, body, StringComparison.Ordinal);
			}

			// 2) 预览：导出前展示包含/不包含项，声明仅本地/不上传
			using (HttpResponseMessage previewResp = await client.SendAsync(Get("/api/support/bundle/preview")))
			{
				Assert.Equal(HttpStatusCode.OK, previewResp.StatusCode);
				string body = await previewResp.Content.ReadAsStringAsync();
				using JsonDocument doc = JsonDocument.Parse(body);
				JsonElement rootEl = doc.RootElement;
				Assert.True(rootEl.GetProperty("ok").GetBoolean());
				Assert.True(rootEl.GetProperty("generatedLocally").GetBoolean());
				Assert.False(rootEl.GetProperty("uploaded").GetBoolean());
				Assert.Matches(@"^pineglow-support-\d{8}-\d{6}\.zip$", rootEl.GetProperty("fileName").GetString());
				string[] includedPaths = rootEl.GetProperty("included").EnumerateArray().Select(i => i.GetProperty("path").GetString()!).ToArray();
				Assert.Contains("summary.json", includedPaths);
				Assert.True(rootEl.GetProperty("excluded").GetArrayLength() >= 4);
				Assert.DoesNotContain(refreshSecret, body, StringComparison.Ordinal);
				Assert.DoesNotContain(cfSecret, body, StringComparison.Ordinal);
				Assert.DoesNotContain("MS-ACCESS-TOKEN-SHOULD-NOT-LEAK", body, StringComparison.Ordinal);
			}

			// 3) 下载 ZIP：真实字节是合法 ZIP，manifest/summary 存在且不含配置密钥
			using (HttpResponseMessage zipResp = await client.SendAsync(Get("/api/support/bundle")))
			{
				Assert.Equal(HttpStatusCode.OK, zipResp.StatusCode);
				Assert.Equal("application/zip", zipResp.Content.Headers.ContentType?.MediaType);
				Assert.Contains("pineglow-support-", zipResp.Content.Headers.ContentDisposition?.ToString() ?? string.Empty);
				byte[] zipBytes = await zipResp.Content.ReadAsByteArrayAsync();
				Assert.True(zipBytes.Length > 200);

				var entries = new Dictionary<string, string>(StringComparer.Ordinal);
				using (ZipArchive zip = new ZipArchive(new MemoryStream(zipBytes), ZipArchiveMode.Read))
				{
					foreach (ZipArchiveEntry entry in zip.Entries)
					{
						using StreamReader reader = new StreamReader(entry.Open(), Encoding.UTF8);
						entries[entry.FullName] = reader.ReadToEnd();
					}
				}
				Assert.Contains("manifest.json", entries.Keys);
				Assert.Contains("summary.json", entries.Keys);
				foreach (string value in entries.Values)
				{
					Assert.DoesNotContain(refreshSecret, value, StringComparison.Ordinal);
					Assert.DoesNotContain("MS-ACCESS-TOKEN-SHOULD-NOT-LEAK", value, StringComparison.Ordinal);
					Assert.DoesNotContain(cfSecret, value, StringComparison.Ordinal);
					Assert.DoesNotContain("acc-secret-id", value, StringComparison.Ordinal);
				}
				Assert.Contains("诊断测试实例", entries["summary.json"]);
				Assert.Contains("1.21.6", entries["summary.json"]);
				using JsonDocument manifest = JsonDocument.Parse(entries["manifest.json"]);
				Assert.True(manifest.RootElement.GetProperty("generatedLocally").GetBoolean());
				Assert.False(manifest.RootElement.GetProperty("uploaded").GetBoolean());
				Assert.Equal(SupportBundleService.SchemaVersion, manifest.RootElement.GetProperty("schemaVersion").GetInt32());
			}

			// 支持面不产生任何出站 HTTP 请求、不写盘（临时目录里不应出现诊断包文件）
			Assert.Equal(0, handler.Calls);
			Assert.Empty(Directory.GetFiles(root, "*.zip", SearchOption.AllDirectories));
		}
		finally
		{
			LocalApiService.Stop();
			apiScope?.Dispose();
			dependenciesScope.Dispose();
			try { Directory.Delete(root, recursive: true); } catch { /* 测试清理失败不影响断言 */ }
		}
	}
}
