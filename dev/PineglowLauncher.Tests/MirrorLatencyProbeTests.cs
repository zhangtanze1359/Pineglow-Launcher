using System;
using System.Collections.Generic;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// 2026-11-06 未覆盖路径补测（批次 4）：<c>MirrorHelper.MeasureLatencyAsync</c> 的**探测口径**。
///
/// 为什么单独拿它出来：覆盖率实测该类 **2/144 = 1.4%**，而它决定"下载源"页上每个源
/// 显示"可用/不可用"和延迟数字。用户据此切换镜像——判错会直接导致下载全失败。
///
/// 这批测试不联外网，用一个记录请求的假 <see cref="HttpMessageHandler"/> 断言：
///   * 探测用的 URL 是怎么拼的；
///   * 是否检查 HTTP 状态码（**不检查**——这是本次实测到的口径缺陷，见测试注释）；
///   * 异常/取消如何降级为 -1。
///
/// 与之对照的真实网络事实（2026-11-06 用 curl 独立核实，见 <c>UnverifiedItemsReport</c> 文档）：
///   GET  https://piston-meta.mojang.com/mc/game/version_manifest_v2.json          → 200
///   HEAD https://piston-meta.mojang.com/version_manifest_v2.json                  → 404
///   GET  https://bmclapi2.bangbang93.com/mc/game/version_manifest_v2.json         → 200
///   HEAD https://bmclapi2.bangbang93.com/version_manifest_v2.json                 → 404
///   GET  https://download.mcbbs.net/...                                           → DNS 不存在
/// 即：<b>三个源的探测路径都是错的</b>（少了 <c>/mc/game/</c> 这一段），
/// 而 <c>MinecraftDownloader.ManifestUrl</c> 用的是**正确**的带 <c>/mc/game/</c> 路径。
/// </summary>
public class MirrorLatencyProbeTests
{
	/// <summary>记录请求并按预设返回的假 handler。</summary>
	private sealed class RecordingHandler : HttpMessageHandler
	{
		public List<Uri> Requests { get; } = new();
		public List<HttpMethod> Methods { get; } = new();
		public Func<HttpRequestMessage, HttpResponseMessage> Responder { get; set; } =
			_ => new HttpResponseMessage(HttpStatusCode.OK);

		protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
		{
			Requests.Add(request.RequestUri!);
			Methods.Add(request.Method);
			return Task.FromResult(Responder(request));
		}
	}

	[Fact]
	public async Task MeasureLatency_UsesHeadOnVersionManifestPath_UnderBaseUrl()
	{
		var handler = new RecordingHandler();
		using var http = new HttpClient(handler);

		await MirrorHelper.MeasureLatencyAsync(http, "https://bmclapi2.bangbang93.com");

		var uri = Assert.Single(handler.Requests);
		Assert.Equal(HttpMethod.Head, handler.Methods[0]);
		Assert.Equal("https://bmclapi2.bangbang93.com/mc/game/version_manifest_v2.json", uri.ToString());
	}

	[Fact]
	public async Task MeasureLatency_TrimsTrailingSlash_SoDoubleSlashNeverAppears()
	{
		var handler = new RecordingHandler();
		using var http = new HttpClient(handler);

		await MirrorHelper.MeasureLatencyAsync(http, "https://piston-meta.mojang.com///");

		var uri = Assert.Single(handler.Requests);
		Assert.DoesNotContain("//mc", uri.ToString());
		Assert.EndsWith("/mc/game/version_manifest_v2.json", uri.ToString());
	}

	[Fact]
	public async Task MeasureLatency_ProbeUrl_MatchesTheRealManifestPath()
	{
		// 探测地址必须与 MinecraftDownloader 实际使用的清单地址一致：
		//   https://piston-meta.mojang.com/mc/game/version_manifest_v2.json
		// 旧实现少了 /mc/game 一段，HEAD 返回 404 却被记成"很快"，
		// 首次自动选源会把不可用源判成最优。
		var handler = new RecordingHandler();
		using var http = new HttpClient(handler);

		await MirrorHelper.MeasureLatencyAsync(http, "https://piston-meta.mojang.com");

		string probe = Assert.Single(handler.Requests).ToString();
		Assert.Equal("https://piston-meta.mojang.com/mc/game/version_manifest_v2.json", probe);
	}

	[Fact]
	public async Task MeasureLatency_NotFound_IsUnavailable()
	{
		// 404 不能算"能连上可用"：下载源页的 available 和自动选源都依赖这个判断。
		var handler = new RecordingHandler { Responder = _ => new HttpResponseMessage(HttpStatusCode.NotFound) };
		using var http = new HttpClient(handler);

		long latency = await MirrorHelper.MeasureLatencyAsync(http, "https://piston-meta.mojang.com");

		Assert.Equal(-1, latency);
	}

	[Fact]
	public async Task MeasureLatency_ServerError_IsUnavailable()
	{
		var handler = new RecordingHandler { Responder = _ => new HttpResponseMessage(HttpStatusCode.InternalServerError) };
		using var http = new HttpClient(handler);

		long latency = await MirrorHelper.MeasureLatencyAsync(http, "https://example.invalid");

		Assert.Equal(-1, latency);
	}

	[Fact]
	public async Task MeasureLatency_TransportFailure_ReturnsMinusOne()
	{
		var handler = new RecordingHandler
		{
			Responder = _ => throw new HttpRequestException("boom"),
		};
		using var http = new HttpClient(handler);

		long latency = await MirrorHelper.MeasureLatencyAsync(http, "https://example.invalid");

		Assert.Equal(-1, latency);
	}

	[Fact]
	public async Task MeasureLatency_BlankBaseUrl_SkipsRequestEntirely()
	{
		var handler = new RecordingHandler();
		using var http = new HttpClient(handler);

		Assert.Equal(-1, await MirrorHelper.MeasureLatencyAsync(http, ""));
		Assert.Equal(-1, await MirrorHelper.MeasureLatencyAsync(http, "   "));
		Assert.Empty(handler.Requests);
	}

	[Fact]
	public async Task MeasureLatency_Timeout_LandsAsMinusOne_NotAsFasterNumber()
	{
		// 超时不能被记成一个"很快的延迟"——那会让慢源看起来最优。
		var handler = new RecordingHandler
		{
			Responder = _ => throw new TaskCanceledException("timeout"),
		};
		using var http = new HttpClient(handler);

		Assert.Equal(-1, await MirrorHelper.MeasureLatencyAsync(http, "https://example.invalid"));
	}

	[Fact]
	public void ListSources_ThreeKeys_AllHaveHttpsBaseUrl_AndLatencyStartsUnmeasured()
	{
		foreach (var src in MirrorHelper.ListSources())
		{
			Assert.StartsWith("https://", src.BaseUrl);
			// LatencyMs 初值就是 -1，含义是"尚未测量"。上层 HandleListSourcesAsync
			// 会立刻覆盖它；如果哪个调用方拿 ListSources() 直接展示，就会看到"未测"而不是假的 0ms。
			Assert.Equal(-1, src.LatencyMs);
			Assert.True(src.Available, "初值视为可用，测速失败后才降级");
		}
	}
}
