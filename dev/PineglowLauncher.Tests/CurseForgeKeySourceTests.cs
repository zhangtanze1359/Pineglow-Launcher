using System;
using System.IO;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// CurseForge Key 的**来源口径**（2026-12-27「打通 CurseForge 模组搜索」）。
///
/// 过去 <c>/api/state</c> 只回答「config 里有没有值」，于是构建期内置或环境变量生效时，
/// 界面仍显示「未配置 Key」——用户被引导去填一个其实不需要填的字段，或者反过来以为能用、
/// 点了才发现上游 401。这里把四种来源钉死，并要求**任何来源都不把 Key 本身回给前端**。
/// </summary>
[Collection("LocalApiService")]
public sealed class CurseForgeKeySourceTests : IAsyncLifetime
{
	private LocalApiTestHarness _harness = null!;
	private string _root = string.Empty;
	private string? _envBefore;

	public async Task InitializeAsync()
	{
		_envBefore = Environment.GetEnvironmentVariable(ModContentService.CurseForgeApiKeyEnvironmentVariable);
		Environment.SetEnvironmentVariable(ModContentService.CurseForgeApiKeyEnvironmentVariable, null);
		ModContentService.EmbeddedKeyFallbackForTest = string.Empty;

		_root = Path.Combine(Path.GetTempPath(), "pg-cf-src-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(_root);
		var config = new AppConfig { GameDirectory = _root, CurseForgeApiKey = string.Empty };
		_harness = await LocalApiTestHarness.StartAsync(config);
	}

	public async Task DisposeAsync()
	{
		await _harness.DisposeAsync();
		ModContentService.EmbeddedKeyFallbackForTest = null;
		Environment.SetEnvironmentVariable(ModContentService.CurseForgeApiKeyEnvironmentVariable, _envBefore);
		try
		{
			if (Directory.Exists(_root))
			{
				Directory.Delete(_root, true);
			}
		}
		catch
		{
		}
	}

	private async Task<JsonElement> GetStateConfigAsync()
	{
		(int status, string body) = await _harness.SendAsync(HttpMethod.Get, "/api/state");
		Assert.Equal(200, status);
		return JsonDocument.Parse(body).RootElement.GetProperty("config").Clone();
	}

	[Fact]
	public void Source_NoKeyAnywhere_IsNone()
	{
		Assert.Equal("none", ModContentService.CurseForgeKeySource(string.Empty));
		Assert.Equal("none", ModContentService.CurseForgeKeySource(null));
		Assert.Equal("none", ModContentService.CurseForgeKeySource("   "));
	}

	[Fact]
	public void Source_ConfigWins_ThenEnvironment_ThenBuild()
	{
		// config 优先
		Assert.Equal("config", ModContentService.CurseForgeKeySource("from-config"));
		// 环境变量
		Environment.SetEnvironmentVariable(ModContentService.CurseForgeApiKeyEnvironmentVariable, "from-env");
		try
		{
			Assert.Equal("environment", ModContentService.CurseForgeKeySource(string.Empty));
			Assert.Equal("config", ModContentService.CurseForgeKeySource("from-config"));
		}
		finally
		{
			Environment.SetEnvironmentVariable(ModContentService.CurseForgeApiKeyEnvironmentVariable, null);
		}
		// 构建期内置
		ModContentService.EmbeddedKeyFallbackForTest = "embedded-test-key";
		try
		{
			Assert.Equal("build", ModContentService.CurseForgeKeySource(string.Empty));
			Assert.Equal("build", ModContentService.CurseForgeKeySource(null));
		}
		finally
		{
			ModContentService.EmbeddedKeyFallbackForTest = null;
		}
	}

	[Fact]
	public async Task State_NoKey_ReportsNone()
	{
		JsonElement cfg = await GetStateConfigAsync();
		Assert.Equal("none", cfg.GetProperty("curseForgeApiKeySource").GetString());
		Assert.False(cfg.GetProperty("curseForgeApiKeyConfigured").GetBoolean());
	}

	[Fact]
	public async Task State_BuiltInKey_CountsAsConfigured_AndIsNotEchoed()
	{
		ModContentService.EmbeddedKeyFallbackForTest = "embedded-test-key";
		try
		{
			JsonElement cfg = await GetStateConfigAsync();
			Assert.Equal("build", cfg.GetProperty("curseForgeApiKeySource").GetString());
			Assert.True(cfg.GetProperty("curseForgeApiKeyConfigured").GetBoolean());
			// Key 本身永远不出现在 state 里（配置里也没有）
			Assert.DoesNotContain("embedded-test-key", cfg.GetRawText());
		}
		finally
		{
			ModContentService.EmbeddedKeyFallbackForTest = null;
		}
	}

	[Fact]
	public async Task SaveKey_StateBecomesConfig_AndKeyIsNeverEchoed()
	{
		const string fakeKey = "cfg-test-key-1234";
		(int status, string body) = await _harness.SendAsync(HttpMethod.Post, "/api/config", new { curseForgeApiKey = fakeKey });
		Assert.Equal(200, status);
		Assert.DoesNotContain(fakeKey, body);

		JsonElement cfg = await GetStateConfigAsync();
		Assert.Equal("config", cfg.GetProperty("curseForgeApiKeySource").GetString());
		Assert.True(cfg.GetProperty("curseForgeApiKeyConfigured").GetBoolean());
		Assert.DoesNotContain(fakeKey, cfg.GetRawText());
	}

	[Fact]
	public async Task ClearKey_FallsBackToNone()
	{
		const string fakeKey = "cfg-test-key-5678";
		(int save, _) = await _harness.SendAsync(HttpMethod.Post, "/api/config", new { curseForgeApiKey = fakeKey });
		Assert.Equal(200, save);

		(int clear, string clearBody) = await _harness.SendAsync(HttpMethod.Post, "/api/config", new { curseForgeApiKey = string.Empty });
		Assert.Equal(200, clear);
		Assert.DoesNotContain(fakeKey, clearBody);

		JsonElement cfg = await GetStateConfigAsync();
		Assert.Equal("none", cfg.GetProperty("curseForgeApiKeySource").GetString());
		Assert.False(cfg.GetProperty("curseForgeApiKeyConfigured").GetBoolean());
	}
}
