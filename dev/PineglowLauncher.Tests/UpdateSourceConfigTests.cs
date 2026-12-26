using System;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// 自更新源的写入口径（2026-12-27）。
///
/// 之前 `POST /api/config` 没有 `updateUrl` 字段：用户/镜像部署方想让启动器走自己的更新源，
/// 只能手工改 config.json；本地闭环验收也没法把地址指到本机。这里锁住三件事：
///   1. 空串回到默认主源（不是清空成空地址）；
///   2. 只接受绝对 http(s)（`file://`、相对路径、超长串都拒绝）；
///   3. 经路由写入非法值返回 400，而不是把坏地址落盘。
/// </summary>
[Collection("LocalApiService")]
public sealed class UpdateSourceConfigTests : IAsyncLifetime
{
	private LocalApiTestHarness _harness = null!;

	public async Task InitializeAsync()
	{
		_harness = await LocalApiTestHarness.StartAsync(new Pineglow.Launcher.Models.AppConfig());
	}

	public async Task DisposeAsync() => await _harness.DisposeAsync();

	[Fact]
	public void Normalize_Empty_FallsBackToDefault()
	{
		Assert.Equal(ConfigStore.DefaultUpdateUrl, UpdateService.NormalizeUpdateUrl(""));
		Assert.Equal(ConfigStore.DefaultUpdateUrl, UpdateService.NormalizeUpdateUrl("   "));
		Assert.Equal(ConfigStore.DefaultUpdateUrl, UpdateService.NormalizeUpdateUrl(null));
	}

	[Fact]
	public void Normalize_AcceptsAbsoluteHttpAndHttps()
	{
		Assert.Equal("https://mirror.example.com/update.json", UpdateService.NormalizeUpdateUrl(" https://mirror.example.com/update.json "));
		Assert.Equal("http://127.0.0.1:8080/update.json", UpdateService.NormalizeUpdateUrl("http://127.0.0.1:8080/update.json"));
	}

	[Theory]
	[InlineData("file:///D:/update.json")]
	[InlineData("/update.json")]
	[InlineData("update.json")]
	[InlineData("ftp://example.com/update.json")]
	public void Normalize_RejectsNonHttpAbsolute(string raw)
	{
		Assert.Throws<InvalidOperationException>(() => UpdateService.NormalizeUpdateUrl(raw));
	}

	[Fact]
	public void Normalize_RejectsOverlong()
	{
		string tooLong = "https://example.com/" + new string('a', UpdateService.UpdateUrlMaxLength);
		Assert.Throws<InvalidOperationException>(() => UpdateService.NormalizeUpdateUrl(tooLong));
	}

	[Fact]
	public async Task Route_AcceptsValidSource_AndRejectsInvalidOne()
	{
		(int okStatus, string okBody) = await _harness.SendAsync(HttpMethod.Post, "/api/config", new { updateUrl = "http://127.0.0.1:45999/update.json" });
		Assert.Equal(200, okStatus);
		Assert.DoesNotContain("不支持", okBody);

		(int badStatus, string badBody) = await _harness.SendAsync(HttpMethod.Post, "/api/config", new { updateUrl = "file:///C:/update.json" });
		Assert.Equal(400, badStatus);
		JsonElement root = JsonDocument.Parse(badBody).RootElement;
		Assert.DoesNotContain("\"ok\":true", badBody.Replace(" ", string.Empty));
		Assert.True(root.TryGetProperty("error", out JsonElement err) || root.TryGetProperty("message", out err));
	}
}
