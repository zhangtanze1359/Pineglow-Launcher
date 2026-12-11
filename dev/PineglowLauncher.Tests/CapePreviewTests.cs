using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-27 披风预览端点：<c>GET /api/accounts/{id}/cape-image?index=N</c>。
///
/// 这个端点把「用户可写的 config.json 里的一个 URL」交给后端去取图，
/// 所以判错的形态不是崩溃，而是**把内网地址当图片拉**——属于安全边界，
/// 必须用真实 HTTP 层测，不能只测 helper。这里覆盖的是**不依赖外网**的分支：
/// 参数校验、账号/披风查找、URL 策略（非 HTTPS、本机地址）、以及
/// 「<c>&lt;img src&gt;</c> 无法带 header，只能靠 token= 查询参数」这条鉴权缝。
///
/// 需要外网才能到达的分支（上游 404 → 502、超时 → 504、真实 64×32 纹理 200）
/// 不在这份单测里伪造：真机验收时会用真实 Microsoft 账号补，单测不冒充。
/// </summary>
[Collection("LocalApiService")]
public sealed class CapePreviewTests
{
	private static AppConfig ConfigWith(LauncherAccount account) => new AppConfig
	{
		GameDirectory = Path.Combine(Path.GetTempPath(), "pg-cape-game"),
		Instances = new List<GameInstance>(),
		Accounts = new List<LauncherAccount> { account },
		SelectedAccountId = account.Id,
	};

	private static LauncherAccount AccountWithCapes(params MinecraftCapeInfo[] capes) => new LauncherAccount
	{
		Type = "microsoft",
		UserName = "CapeUser",
		Uuid = "uuid-cape",
		Capes = capes.ToList(),
		CapeCount = capes.Length,
	};

	private static MinecraftCapeInfo Cape(string url, string alias = "Test", bool active = false) =>
		new MinecraftCapeInfo { Id = "c1", Alias = alias, Url = url, IsActive = active };

	private static async Task<(int Status, string Body)> GetAsync(LocalApiTestHarness h, string path, bool withHeader)
	{
		using var req = new HttpRequestMessage(HttpMethod.Get, path);
		if (withHeader) req.Headers.Add("X-Pineglow-Token", h.SessionToken);
		using HttpResponseMessage resp = await h.Client.SendAsync(req).ConfigureAwait(false);
		return ((int)resp.StatusCode, await resp.Content.ReadAsStringAsync().ConfigureAwait(false));
	}

	private static string ErrorOf(string body)
	{
		try
		{
			using JsonDocument doc = JsonDocument.Parse(body);
			return doc.RootElement.TryGetProperty("error", out JsonElement e) ? e.GetString() ?? "" : "";
		}
		catch (JsonException)
		{
			return "";
		}
	}

	/* ===================== 参数校验（全部本地，无网络） ===================== */

	[Theory]
	[InlineData("")]
	[InlineData("abc")]
	[InlineData("-1")]
	[InlineData("1.5")]
	public async Task CapeImage_RejectsBadIndexWith400(string index)
	{
		LauncherAccount account = AccountWithCapes(Cape("https://textures.example.com/cape.png"));
		await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(ConfigWith(account));

		(int status, string body) = await GetAsync(h, "/api/accounts/" + account.Id + "/cape-image?index=" + Uri.EscapeDataString(index), withHeader: true);

		Assert.Equal(400, status);
		Assert.Equal("披风序号不合法", ErrorOf(body));
	}

	[Fact]
	public async Task CapeImage_UnknownAccountIs404()
	{
		LauncherAccount account = AccountWithCapes(Cape("https://textures.example.com/cape.png"));
		await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(ConfigWith(account));

		(int status, string body) = await GetAsync(h, "/api/accounts/not-a-real-account/cape-image?index=0", withHeader: true);

		Assert.Equal(404, status);
		Assert.Equal("账号不存在", ErrorOf(body));
	}

	[Fact]
	public async Task CapeImage_AccountWithoutCapesIs404()
	{
		LauncherAccount account = AccountWithCapes();
		await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(ConfigWith(account));

		(int status, string body) = await GetAsync(h, "/api/accounts/" + account.Id + "/cape-image?index=0", withHeader: true);

		Assert.Equal(404, status);
		Assert.Equal("该账号没有披风", ErrorOf(body));
	}

	[Fact]
	public async Task CapeImage_IndexPastTheEndIs404()
	{
		LauncherAccount account = AccountWithCapes(Cape("https://textures.example.com/cape.png"));
		await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(ConfigWith(account));

		(int status, string body) = await GetAsync(h, "/api/accounts/" + account.Id + "/cape-image?index=1", withHeader: true);

		Assert.Equal(404, status);
		Assert.Equal("该账号没有披风", ErrorOf(body));
	}

	[Fact]
	public async Task CapeImage_EmptyUrlIs404NotARequestToNowhere()
	{
		LauncherAccount account = AccountWithCapes(Cape("   "));
		await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(ConfigWith(account));

		(int status, string body) = await GetAsync(h, "/api/accounts/" + account.Id + "/cape-image?index=0", withHeader: true);

		Assert.Equal(404, status);
		Assert.Equal("该账号没有披风", ErrorOf(body));
	}

	/* ===================== 安全边界：URL 策略 ===================== */

	[Fact]
	public async Task CapeImage_PlainHttpIsRejectedWith400()
	{
		// 非 HTTPS 在 Dns 之前就被 IsAllowedUri 拦掉，不会产生任何网络请求。
		LauncherAccount account = AccountWithCapes(Cape("http://textures.example.com/cape.png"));
		await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(ConfigWith(account));

		(int status, string body) = await GetAsync(h, "/api/accounts/" + account.Id + "/cape-image?index=0", withHeader: true);

		Assert.Equal(400, status);
		Assert.Equal("披风纹理不可用", ErrorOf(body));
	}

	[Fact]
	public async Task CapeImage_LoopbackHostIsRejectedWith400()
	{
		// 127.0.0.1 在 DNS 校验段被判定为「本机/内网」，同样不会真的发起连接。
		LauncherAccount account = AccountWithCapes(Cape("https://127.0.0.1/cape.png"));
		await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(ConfigWith(account));

		(int status, string body) = await GetAsync(h, "/api/accounts/" + account.Id + "/cape-image?index=0", withHeader: true);

		Assert.Equal(400, status);
		Assert.Equal("披风纹理不可用", ErrorOf(body));
	}

	/* ===================== 官方纹理主机的协议升级（真机验收发现） ===================== */

	[Theory]
	[InlineData("http://textures.minecraft.net/texture/abc", "https://textures.minecraft.net/texture/abc")]
	[InlineData("HTTP://TEXTURES.MINECRAFT.NET/texture/abc", "https://textures.minecraft.net/texture/abc")]
	[InlineData("https://textures.minecraft.net/texture/abc", "https://textures.minecraft.net/texture/abc")]
	[InlineData("http://textures.minecraft.net.evil.com/texture/abc", "http://textures.minecraft.net.evil.com/texture/abc")]
	[InlineData("http://example.com/cape.png", "http://example.com/cape.png")]
	[InlineData("", "")]
	public void NormalizeCapeTextureUrl_OnlyUpgradesTheOfficialTextureHost(string input, string expected)
	{
		// Mojang profile 返回的是 http://textures.minecraft.net/…；代理只收 HTTPS。
		// 升级必须按主机名精确匹配，不能让 textures.minecraft.net.evil.com 这类后缀域名搭便车。
		Assert.Equal(expected, LocalApiService.NormalizeCapeTextureUrl(input));
	}

	/* ===================== 鉴权：<img src> 只能带查询参数 ===================== */

	[Fact]
	public async Task CapeImage_AcceptsSessionTokenFromQueryString()
	{
		// 前端用 <img src> 加载，无法附加自定义 header；本端点必须和 /skin-image 一样
		// 接受 ?token=。用非 HTTPS 地址让请求停在策略校验（400），只证明「不是 401」。
		LauncherAccount account = AccountWithCapes(Cape("http://textures.example.com/cape.png"));
		await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(ConfigWith(account));

		(int status, string _) = await GetAsync(
			h,
			"/api/accounts/" + account.Id + "/cape-image?index=0&token=" + Uri.EscapeDataString(h.SessionToken),
			withHeader: false);

		Assert.Equal(400, status);
	}

	[Fact]
	public async Task CapeImage_WithoutAnyTokenIs401()
	{
		LauncherAccount account = AccountWithCapes(Cape("https://textures.example.com/cape.png"));
		await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(ConfigWith(account));

		(int status, string _) = await GetAsync(
			h,
			"/api/accounts/" + account.Id + "/cape-image?index=0",
			withHeader: false);

		Assert.Equal(401, status);
	}

	[Fact]
	public async Task CapeImage_QueryTokenDoesNotUnlockOtherAccountRoutes()
	{
		// 反向保护：token= 的放行只属于图片端点，不能被别的账号路由搭便车。
		LauncherAccount account = AccountWithCapes();
		await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(ConfigWith(account));

		(int status, string _) = await GetAsync(
			h,
			"/api/accounts?token=" + Uri.EscapeDataString(h.SessionToken),
			withHeader: false);

		Assert.Equal(401, status);
	}
}
