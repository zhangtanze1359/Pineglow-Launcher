using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;
using Xunit.Abstractions;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// v1.6.2 模组本地化（t63）离线回归套件：
/// 覆盖内置离线词典（≥200 条、命中/未命中）、本地磁盘缓存（首轮/次轮网络计数）、
/// 无 key 自动禁用、在线失败与超时降级、批量上限、百度签名与密钥脱敏、以及真实 loopback HTTP 端点。
/// </summary>
[Collection("LocalApiService")]
public sealed class TranslationTests : IDisposable
{
	private readonly ITestOutputHelper _out;
	private readonly string _tempDir;

	public TranslationTests(ITestOutputHelper output)
	{
		_out = output;
		_tempDir = Path.Combine(Path.GetTempPath(), "pg-i18n-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(_tempDir);
	}

	public void Dispose()
	{
		try { if (Directory.Exists(_tempDir)) Directory.Delete(_tempDir, true); } catch { }
	}

	private string CacheFile() => Path.Combine(_tempDir, "cache", "translations.json");

	private sealed class CountingFakeProvider : ITranslationProvider
	{
		private readonly Func<IReadOnlyList<string>, CancellationToken, Task<IReadOnlyList<string>>> _handler;

		public CountingFakeProvider(
			Func<IReadOnlyList<string>, CancellationToken, Task<IReadOnlyList<string>>> handler,
			bool configured = true,
			string providerId = "baidu")
		{
			_handler = handler;
			IsConfigured = configured;
			ProviderId = providerId;
		}

		public string ProviderId { get; }
		public bool IsConfigured { get; }
		public int NetworkCalls { get; private set; }

		public async Task<IReadOnlyList<string>> TranslateBatchAsync(IReadOnlyList<string> texts, string targetLang, CancellationToken ct)
		{
			NetworkCalls++;
			return await _handler(texts, ct);
		}

		public Task<(bool Ok, string Message)> TestConnectionAsync(CancellationToken ct)
			=> Task.FromResult((IsConfigured, IsConfigured ? "ok" : "disabled"));
	}

	private sealed class StubHttpHandler : HttpMessageHandler
	{
		public int CallCount { get; private set; }
		public HttpRequestMessage? LastRequest { get; private set; }
		public string LastFormBody { get; private set; } = string.Empty;
		private readonly Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> _fn;

		public StubHttpHandler(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> fn) => _fn = fn;

		protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
		{
			CallCount++;
			LastRequest = request;
			if (request.Content != null)
			{
				LastFormBody = await request.Content.ReadAsStringAsync(cancellationToken);
			}
			return await _fn(request, cancellationToken);
		}
	}

	/* ===================== 1. 离线词典 ≥200 条 + 命中零网络 ===================== */

	[Fact]
	public async Task OfflineGlossary_HasAtLeast200Entries_AndHitsZeroNetwork()
	{
		var svc = new TranslationService(CacheFile());
		Assert.True(svc.GlossaryEntryCount >= 200, $"离线词典应 ≥200 条，实际 {svc.GlossaryEntryCount}");
		_out.WriteLine($"[t63] 内置离线词典条目数：{svc.GlossaryEntryCount}");

		var provider = new CountingFakeProvider((_, _) => throw new InvalidOperationException("命中词典不应访问网络"));
		TranslationService.TranslationBatchResult res = await svc.TranslateBatchAsync(
			new[] { "Sodium", "optimization", "fabric", "View Items and Recipes" },
			"zh-CN",
			provider,
			allowOnline: true);

		Assert.True(res.Ok);
		Assert.False(res.Degraded);
		Assert.Equal(0, provider.NetworkCalls);
		Assert.All(res.Items, item =>
		{
			Assert.Equal("glossary", item.Source);
			Assert.False(item.MachineTranslated);
			Assert.False(string.IsNullOrWhiteSpace(item.Translated));
		});
		Assert.Contains("钠", res.Items[0].Translated);
		Assert.Equal("性能优化", res.Items[1].Translated);
	}

	/* ===================== 2. 词典未命中 + 无 key 禁用且不报错 ===================== */

	[Fact]
	public async Task GlossaryMiss_WithoutKey_DisablesOnlineSilentlyWithZeroNetwork()
	{
		var svc = new TranslationService(CacheFile());
		var stub = new StubHttpHandler((_, _) => throw new InvalidOperationException("无 key 不得发网络请求"));
		using var http = new HttpClient(stub);
		var baiduWithoutKey = new BaiduTranslationProvider("", "", http);

		Assert.False(baiduWithoutKey.IsConfigured);

		TranslationService.TranslationBatchResult res = await svc.TranslateBatchAsync(
			new[] { "Quantum Flux Capacitor X999" },
			"zh-CN",
			baiduWithoutKey,
			allowOnline: true);

		Assert.True(res.Ok);
		Assert.Equal("glossary-only", res.Mode);
		Assert.False(res.Degraded);
		Assert.Equal(0, stub.CallCount);
		Assert.Single(res.Items);
		Assert.Equal("none", res.Items[0].Source);
		Assert.Equal(string.Empty, res.Items[0].Translated);
	}

	/* ===================== 3. 本地磁盘缓存：首轮 1 次网络、次轮 0 次网络 ===================== */

	[Fact]
	public async Task DiskCache_SecondRoundForSameText_UsesCacheWithZeroNetwork()
	{
		string cachePath = CacheFile();
		string unknownText = "Obscure Skyblock Automaton Engine";

		var provider1 = new CountingFakeProvider((texts, _) =>
			Task.FromResult<IReadOnlyList<string>>(texts.Select(_ => "冷门空岛自动化引擎").ToArray()));
		var svc1 = new TranslationService(cachePath);
		TranslationService.TranslationBatchResult round1 = await svc1.TranslateBatchAsync(
			new[] { unknownText }, "zh-CN", provider1, allowOnline: true);

		Assert.Equal(1, provider1.NetworkCalls);
		Assert.Equal("baidu", round1.Items[0].Source);
		Assert.Equal("冷门空岛自动化引擎", round1.Items[0].Translated);
		Assert.True(round1.Items[0].MachineTranslated);
		Assert.True(File.Exists(cachePath), "缓存文件 translations.json 必须落盘");

		// 验证缓存 key = 文本哈希 + 目标语言
		string cacheJson = File.ReadAllText(cachePath, Encoding.UTF8);
		string expectedKey = TranslationService.ComputeCacheKey(unknownText, "zh-CN");
		Assert.Contains(expectedKey, cacheJson, StringComparison.Ordinal);

		// 次轮：构造全新 TranslationService 实例（清内存），从磁盘缓存读取 → 0 次网络
		var provider2 = new CountingFakeProvider((_, _) => throw new InvalidOperationException("次轮命中缓存不得再访问网络"));
		var svc2 = new TranslationService(cachePath);
		TranslationService.TranslationBatchResult round2 = await svc2.TranslateBatchAsync(
			new[] { unknownText }, "zh-CN", provider2, allowOnline: true);

		Assert.Equal(0, provider2.NetworkCalls);
		Assert.Equal("cache", round2.Items[0].Source);
		Assert.Equal("冷门空岛自动化引擎", round2.Items[0].Translated);
		Assert.True(round2.Items[0].MachineTranslated);
		_out.WriteLine($"[t63] 缓存实测：首轮网络 {provider1.NetworkCalls} 次，次轮网络 {provider2.NetworkCalls} 次");
	}

	/* ===================== 4. 在线失败与超时自动降级，不阻塞且保住词典结果 ===================== */

	[Fact]
	public async Task OnlineFailureAndTimeout_DegradeGracefully_WithoutBreakingGlossaryItems()
	{
		var failing = new CountingFakeProvider((_, _) => throw new HttpRequestException("upstream 503"));
		var svcFail = new TranslationService(CacheFile());
		TranslationService.TranslationBatchResult r1 = await svcFail.TranslateBatchAsync(
			new[] { "Sodium", "Unlisted Arcane Contraption" }, "zh-CN", failing, allowOnline: true);

		Assert.True(r1.Ok);
		Assert.True(r1.Degraded);
		Assert.Equal("glossary", r1.Items[0].Source);
		Assert.Equal("none", r1.Items[1].Source);

		// 超时测试：设置 60ms 超时，假服务商阻塞 2s → 快速超时并降级
		var slow = new CountingFakeProvider(async (_, ct) =>
		{
			await Task.Delay(2000, ct);
			return new[] { "too-late" };
		});
		var svcTimeout = new TranslationService(CacheFile(), onlineTimeout: TimeSpan.FromMilliseconds(60));
		DateTime started = DateTime.UtcNow;
		TranslationService.TranslationBatchResult r2 = await svcTimeout.TranslateBatchAsync(
			new[] { "Another Slow Mod Summary" }, "zh-CN", slow, allowOnline: true);
		TimeSpan elapsed = DateTime.UtcNow - started;

		Assert.True(r2.Ok);
		Assert.True(r2.Degraded);
		Assert.Equal("none", r2.Items[0].Source);
		Assert.True(elapsed < TimeSpan.FromSeconds(1), $"超时降级应快速返回，实际耗时 {elapsed.TotalMilliseconds:F0}ms");
	}

	/* ===================== 5. 批量上限拒绝（>50 条） ===================== */

	[Fact]
	public async Task BatchLimit_ExceedingMaxBatchSize_ThrowsInvalidOperation()
	{
		var svc = new TranslationService(CacheFile());
		string[] tooMany = Enumerable.Range(1, TranslationService.MaxBatchSize + 1).Select(i => "Mod " + i).ToArray();

		InvalidOperationException ex = await Assert.ThrowsAsync<InvalidOperationException>(() =>
			svc.TranslateBatchAsync(tooMany, "zh-CN"));
		Assert.Contains(TranslationService.MaxBatchSize.ToString(), ex.Message);
	}

	/* ===================== 6. 百度翻译签名协议与密钥脱敏 ===================== */

	[Fact]
	public async Task BaiduProvider_SignsFormRequest_AndRedactsSecretFromErrors()
	{
		const string appId = "202600001234";
		const string secret = "SUPER_SECRET_BAIDU_KEY_987654";

		var okHandler = new StubHttpHandler((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
		{
			Content = new StringContent("{\"from\":\"en\",\"to\":\"zh\",\"trans_result\":[{\"src\":\"Quantum Mod\",\"dst\":\"量子模组\"}]}", Encoding.UTF8, "application/json")
		}));
		using var httpOk = new HttpClient(okHandler);
		var provider = new BaiduTranslationProvider(appId, secret, httpOk);
		IReadOnlyList<string> translated = await provider.TranslateBatchAsync(new[] { "Quantum Mod" }, "zh-CN", CancellationToken.None);

		Assert.Equal(1, okHandler.CallCount);
		Assert.Equal(TranslationEndpointPolicy.BaiduTranslateEndpoint, okHandler.LastRequest!.RequestUri!.ToString());
		Assert.Contains("appid=" + appId, okHandler.LastFormBody, StringComparison.Ordinal);
		Assert.Contains("to=zh", okHandler.LastFormBody, StringComparison.Ordinal);
		Assert.DoesNotContain(secret, okHandler.LastFormBody, StringComparison.Ordinal);
		Assert.Equal("量子模组", translated[0]);

		// 错误消息脱敏：即便错误正文回显了 secret/appId，也不会泄出明文
		var errHandler = new StubHttpHandler((_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
		{
			Content = new StringContent($"{{\"error_code\":\"54001\",\"error_msg\":\"Invalid Sign for {appId} / {secret}\"}}", Encoding.UTF8, "application/json")
		}));
		using var httpErr = new HttpClient(errHandler);
		var failingProvider = new BaiduTranslationProvider(appId, secret, httpErr);
		(bool ok, string msg) = await failingProvider.TestConnectionAsync(CancellationToken.None);

		Assert.False(ok);
		Assert.DoesNotContain(secret, msg, StringComparison.Ordinal);
		Assert.DoesNotContain(appId, msg, StringComparison.Ordinal);
	}

	/* ===================== 7. 真实 Loopback HTTP 端点 + 凭据不回显 ===================== */

	[Fact]
	public async Task HttpTranslateEndpoints_WorkEndToEnd_AndKeepSecretOutOfState()
	{
		string prevSecret = SecretStore.Load(TranslationService.SecretKeyName);
		SecretStore.Save(TranslationService.SecretKeyName, string.Empty);

		var roots = new StorageRoots(
			Path.Combine(_tempDir, "rec"),
			Path.Combine(_tempDir, "bis"),
			Path.Combine(_tempDir, "dia"),
			Path.Combine(_tempDir, "thm"),
			Path.Combine(_tempDir, "news"));
		var cfg = new AppConfig
		{
			GameDirectory = Path.Combine(_tempDir, "mc"),
			TranslationEnabled = true,
			TranslationProvider = "glossary"
		};
		var host = new LocalApiHost(new HostDependencies(new RouteTestMemoryConfigStore(cfg), roots, new OutboundHttp()));
		int port = await TestPortAllocator.AcquireAsync();
		try
		{
			LocalApiService.StartHostForTest(host, port);
			using var client = new HttpClient { BaseAddress = new Uri($"http://127.0.0.1:{port}/"), Timeout = TimeSpan.FromSeconds(10) };

			// 1) POST /api/translate 词典命中 + 未命中
			using var req1 = new HttpRequestMessage(HttpMethod.Post, "/api/translate")
			{
				Content = new StringContent("{\"texts\":[\"Sodium\",\"Totally Unknown Mod ZZZ\"],\"targetLang\":\"zh-CN\"}", Encoding.UTF8, "application/json")
			};
			req1.Headers.Add("X-Pineglow-Token", LocalApiService.SessionTokenForTests);
			using HttpResponseMessage resp1 = await client.SendAsync(req1);
			string body1 = await resp1.Content.ReadAsStringAsync();
			Assert.Equal(HttpStatusCode.OK, resp1.StatusCode);
			using (JsonDocument doc1 = JsonDocument.Parse(body1))
			{
				JsonElement items = doc1.RootElement.GetProperty("items");
				Assert.Equal(2, items.GetArrayLength());
				Assert.Equal("glossary", items[0].GetProperty("source").GetString());
				Assert.Contains("钠", items[0].GetProperty("translated").GetString());
				Assert.Equal("none", items[1].GetProperty("source").GetString());
			}

			// 2) POST /api/translate 超出批量上限 → 400
			string overPayload = JsonSerializer.Serialize(new
			{
				texts = Enumerable.Range(1, TranslationService.MaxBatchSize + 1).Select(i => "Item" + i).ToArray()
			});
			using var req2 = new HttpRequestMessage(HttpMethod.Post, "/api/translate")
			{
				Content = new StringContent(overPayload, Encoding.UTF8, "application/json")
			};
			req2.Headers.Add("X-Pineglow-Token", LocalApiService.SessionTokenForTests);
			using HttpResponseMessage resp2 = await client.SendAsync(req2);
			Assert.Equal(HttpStatusCode.BadRequest, resp2.StatusCode);

			// 3) POST /api/config 保存翻译密钥 → SecretStore 落盘且 /api/state 不回显明文
			const string testSecret = "SECRET_TRANSLATION_KEY_DO_NOT_ECHO";
			using var req3 = new HttpRequestMessage(HttpMethod.Post, "/api/config")
			{
				Content = new StringContent(
					$"{{\"translationEnabled\":true,\"translationProvider\":\"baidu\",\"translationAppId\":\"app-demo-1\",\"translationApiKey\":\"{testSecret}\"}}",
					Encoding.UTF8, "application/json")
			};
			req3.Headers.Add("X-Pineglow-Token", LocalApiService.SessionTokenForTests);
			using HttpResponseMessage resp3 = await client.SendAsync(req3);
			Assert.Equal(HttpStatusCode.OK, resp3.StatusCode);
			Assert.Equal(testSecret, SecretStore.Load(TranslationService.SecretKeyName));

			using var req4 = new HttpRequestMessage(HttpMethod.Get, "/api/state");
			req4.Headers.Add("X-Pineglow-Token", LocalApiService.SessionTokenForTests);
			using HttpResponseMessage resp4 = await client.SendAsync(req4);
			string stateBody = await resp4.Content.ReadAsStringAsync();
			Assert.Equal(HttpStatusCode.OK, resp4.StatusCode);
			Assert.DoesNotContain(testSecret, stateBody, StringComparison.Ordinal);
			using (JsonDocument docState = JsonDocument.Parse(stateBody))
			{
				JsonElement c = docState.RootElement.GetProperty("config");
				Assert.True(c.GetProperty("translationApiKeyConfigured").GetBoolean());
				Assert.Equal("baidu", c.GetProperty("translationProvider").GetString());
			}
		}
		finally
		{
			if (host.IsRunning) host.Stop();
			SecretStore.Save(TranslationService.SecretKeyName, prevSecret);
		}
	}
}
