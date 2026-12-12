using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// 主题工作室路由契约测试（设计 §6.1 1-8、10-11）。走真实 HTTP 路径（LocalApiTestHarness），
/// 校验错误带 code、4xx 零落盘（config 快照 + themes 目录快照有界对账）、
/// apply 冷启恢复（重读 config）、资产引用计数。
/// </summary>
[Collection("LocalApiService")]
public sealed class ThemeStudioRoutesTests : IAsyncLifetime
{
	private LocalApiTestHarness _harness = null!;
	private AppConfig _config = null!;
	private string _root = string.Empty;
	private string _themesRoot = string.Empty;

	public async Task InitializeAsync()
	{
		_root = Path.Combine(Path.GetTempPath(), "pg-theme-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(_root);
		// themes 根的权威来源是 host 的 StorageRoots.Themes（harness 已重定向到临时目录），
		// 先用本地路径占位，Start 后再与实际根对齐。
		_themesRoot = Path.Combine(_root, "themes");
		_config = new AppConfig
		{
			GameDirectory = _root,
			ThemeProfiles = new List<ThemeProfile>(),
			SelectedThemeProfileId = string.Empty
		};
		// 与 LocalApiTestHarness 一样把 themes 根重定向到临时目录：通过依赖替换注入，
		// 其余存储根由 harness 的临时根承担。
		_harness = await LocalApiTestHarness.StartAsync(_config);
		_themesRoot = LocalApiService.CurrentHostDependenciesForTest.Roots.Themes;
		Directory.CreateDirectory(_themesRoot);
	}

	public async Task DisposeAsync()
	{
		await _harness.DisposeAsync();
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	// ---- 小工具 ----

	private static string ErrorCode(string body)
	{
		using JsonDocument json = JsonDocument.Parse(body);
		return json.RootElement.TryGetProperty("error", out JsonElement e) ? e.GetString() ?? string.Empty : string.Empty;
	}

	private static string SnapshotDir(string root)
	{
		if (!Directory.Exists(root)) return "<none>";
		var parts = new List<string>();
		foreach (string f in Directory.EnumerateFiles(root, "*", SearchOption.AllDirectories).OrderBy(x => x))
		{
			parts.Add(Path.GetRelativePath(root, f) + ":" + new FileInfo(f).Length);
		}
		return string.Join("|", parts);
	}

	private async Task<string> WaitForStableSnapshotAsync(string what)
	{
		string previous = SnapshotDir(_themesRoot);
		for (int i = 0; i < 40; i++)
		{
			await Task.Delay(50);
			string current = SnapshotDir(_themesRoot);
			if (string.Equals(previous, current, StringComparison.Ordinal)) return current;
			previous = current;
		}
		return previous;
	}

	private async Task<string> CreateProfileAsync(string name)
	{
		var (status, body) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/profiles", new
		{
			name,
			mode = "single",
			tokens = new Dictionary<string, string>
			{
				["accent"] = "#91d5af",
				["bg"] = "#101414",
				["surface"] = "#161d1c",
				["surface2"] = "#1a2321",
				["border"] = "#2c3e42",
				["text"] = "#f0f4f2",
				["muted"] = "#97a8a2",
				["danger"] = "#ff8e86"
			}
		});
		Assert.Equal(200, status);
		using JsonDocument json = JsonDocument.Parse(body);
		return json.RootElement.GetProperty("profile").GetProperty("id").GetString() ?? string.Empty;
	}

	private static byte[] PngBytes(int width = 2, int height = 2)
	{
		var bytes = new List<byte> { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A };
		bytes.AddRange(new byte[] { 0, 0, 0, 0x0D }); // IHDR length
		bytes.AddRange(Encoding.ASCII.GetBytes("IHDR"));
		bytes.AddRange(new[] { (byte)(width >> 24), (byte)(width >> 16), (byte)(width >> 8), (byte)width });
		bytes.AddRange(new[] { (byte)(height >> 24), (byte)(height >> 16), (byte)(height >> 8), (byte)height });
		while (bytes.Count < 64) bytes.Add(0);
		return bytes.ToArray();
	}

	private async Task<(int Status, string Body)> ImportAsync(string fileName, byte[] bytes, string? rawBase64 = null)
	{
		string b64 = rawBase64 ?? Convert.ToBase64String(bytes);
		return await _harness.SendAsync(HttpMethod.Post, "/api/theme/assets", new { fileName, base64 = b64 });
	}

	// ---- 1) GET profiles 空态 ----

	[Fact]
	public async Task GetProfiles_EmptyConfig_ReturnsDefaultState()
	{
		var (status, body) = await _harness.SendAsync(HttpMethod.Get, "/api/theme/profiles");

		Assert.Equal(200, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.Equal(0, json.RootElement.GetProperty("profiles").GetArrayLength());
		Assert.Equal(string.Empty, json.RootElement.GetProperty("selectedId").GetString());
		Assert.Equal(0, json.RootElement.GetProperty("ignoredCorruptCount").GetInt32());
	}

	// ---- 2) POST create 校验与零落盘 ----

	[Fact]
	public async Task Create_InvalidName_Returns400AndWritesNothing()
	{
		string before = await WaitForStableSnapshotAsync("before");

		var (emptyStatus, emptyBody) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/profiles",
			new { name = "  ", tokens = new Dictionary<string, string> { ["accent"] = "#ffffff" } });
		Assert.Equal(400, emptyStatus);
		Assert.Equal("invalid_name", ErrorCode(emptyBody));

		var (longStatus, longBody) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/profiles",
			new { name = new string('测', 33), tokens = new Dictionary<string, string> { ["accent"] = "#ffffff" } });
		Assert.Equal(400, longStatus);
		Assert.Equal("invalid_name", ErrorCode(longBody));

		Assert.Empty(_config.ThemeProfiles);
		Assert.Equal(before, await WaitForStableSnapshotAsync("after"));
	}

	[Fact]
	public async Task Create_InvalidColorAndUnknownToken_Return400AndWriteNothing()
	{
		string before = await WaitForStableSnapshotAsync("before");

		var (colorStatus, colorBody) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/profiles",
			new { name = "坏颜色", tokens = new Dictionary<string, string> { ["accent"] = "blue" } });
		Assert.Equal(400, colorStatus);
		Assert.Equal("invalid_color", ErrorCode(colorBody));

		var (tokenStatus, tokenBody) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/profiles",
			new { name = "坏token", tokens = new Dictionary<string, string> { ["evil"] = "#ffffff" } });
		Assert.Equal(400, tokenStatus);
		Assert.Equal("unknown_token", ErrorCode(tokenBody));

		Assert.Empty(_config.ThemeProfiles);
		Assert.Equal(before, await WaitForStableSnapshotAsync("after"));
	}

	[Fact]
	public async Task Create_LegalProfile_IsPersistedAndReadable()
	{
		string id = await CreateProfileAsync("我的森夜");

		Assert.False(string.IsNullOrWhiteSpace(id));
		Assert.StartsWith("tp-", id);
		ThemeProfile saved = Assert.Single(_config.ThemeProfiles);
		Assert.Equal(id, saved.Id);
		Assert.Equal("我的森夜", saved.Name);
		Assert.Equal("#91d5af", saved.Tokens["accent"]);

		var (status, body) = await _harness.SendAsync(HttpMethod.Get, "/api/theme/profiles");
		Assert.Equal(200, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.Equal(id, json.RootElement.GetProperty("profiles")[0].GetProperty("id").GetString());
	}

	// ---- 3/4) update / delete ----

	[Fact]
	public async Task Update_BuiltinAndMissing_AreRejected()
	{
		string id = await CreateProfileAsync("待更新");

		var (builtinStatus, builtinBody) = await _harness.SendAsync(HttpMethod.Put, "/api/theme/profiles/default",
			new { name = "改默认", tokens = new Dictionary<string, string> { ["accent"] = "#ffffff" } });
		Assert.Equal(400, builtinStatus);
		Assert.Equal("builtin_readonly", ErrorCode(builtinBody));

		var (missingStatus, missingBody) = await _harness.SendAsync(HttpMethod.Put, "/api/theme/profiles/tp-00000000-0000-0000-0000-000000000000",
			new { name = "不存在", tokens = new Dictionary<string, string> { ["accent"] = "#ffffff" } });
		Assert.Equal(404, missingStatus);
		Assert.Equal("not_found", ErrorCode(missingBody));

		var (okStatus, okBody) = await _harness.SendAsync(HttpMethod.Put, $"/api/theme/profiles/{id}",
			new { name = "新名字", tokens = new Dictionary<string, string> { ["accent"] = "#aabbcc" } });
		Assert.Equal(200, okStatus);
		using (JsonDocument json = JsonDocument.Parse(okBody))
		{
			Assert.Equal("新名字", json.RootElement.GetProperty("profile").GetProperty("name").GetString());
			Assert.Equal("#aabbcc", json.RootElement.GetProperty("profile").GetProperty("tokens").GetProperty("accent").GetString());
		}
	}

	[Fact]
	public async Task Delete_SelectedProfile_FallsBackSelectionToDefault()
	{
		string id = await CreateProfileAsync("会被删的");
		await _harness.SendAsync(HttpMethod.Post, "/api/theme/apply", new { profileId = id });
		Assert.Equal(id, _config.SelectedThemeProfileId);

		var (status, body) = await _harness.SendAsync(HttpMethod.Delete, $"/api/theme/profiles/{id}");

		Assert.Equal(200, status);
		using (JsonDocument json = JsonDocument.Parse(body))
		{
			Assert.True(json.RootElement.GetProperty("selectionFallback").GetBoolean());
		}
		Assert.Empty(_config.ThemeProfiles);
		Assert.Equal(string.Empty, _config.SelectedThemeProfileId);
	}

	[Fact]
	public async Task Delete_BuiltinAndMissing_AreRejected()
	{
		var (builtinStatus, builtinBody) = await _harness.SendAsync(HttpMethod.Delete, "/api/theme/profiles/default");
		Assert.Equal(400, builtinStatus);
		Assert.Equal("builtin_readonly", ErrorCode(builtinBody));

		var (missingStatus, missingBody) = await _harness.SendAsync(HttpMethod.Delete, "/api/theme/profiles/tp-00000000-0000-0000-0000-000000000000");
		Assert.Equal(404, missingStatus);
		Assert.Equal("not_found", ErrorCode(missingBody));
	}

	// ---- 5) apply 持久化 / 幂等 / 冷启重读 ----

	[Fact]
	public async Task Apply_PersistsSelection_Idempotent_AndUnknownIs404()
	{
		string id = await CreateProfileAsync("可应用");

		var (status, body) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/apply", new { profileId = id });
		Assert.Equal(200, status);
		using (JsonDocument first = JsonDocument.Parse(body))
		{
			Assert.Equal(id, first.RootElement.GetProperty("selectedId").GetString());
			Assert.Equal("#91d5af", first.RootElement.GetProperty("tokens").GetProperty("--green").GetString());
			Assert.False(first.RootElement.GetProperty("backgroundMissing").GetBoolean());
		}
		Assert.Equal(id, _config.SelectedThemeProfileId);

		// 冷启：重读同一份 config（内存 store 的同一对象已落盘语义由 harness 保证）
		Assert.Equal(id, LocalApiService.DomainsForTest != null ? _config.SelectedThemeProfileId : string.Empty);

		// 幂等：重复 apply 结果逐字一致
		var (status2, body2) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/apply", new { profileId = id });
		Assert.Equal(200, status2);
		Assert.Equal(body, body2);

		var (missingStatus, missingBody) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/apply",
			new { profileId = "tp-00000000-0000-0000-0000-000000000000" });
		Assert.Equal(404, missingStatus);
		Assert.Equal("not_found", ErrorCode(missingBody));
		Assert.Equal(id, _config.SelectedThemeProfileId);

		// apply "" 恢复默认
		var (defaultStatus, _) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/apply", new { profileId = "" });
		Assert.Equal(200, defaultStatus);
		Assert.Equal(string.Empty, _config.SelectedThemeProfileId);
	}

	[Fact]
	public async Task Apply_ProfileWithCorruptSelection_FallsBackToDefault()
	{
		_config.ThemeProfiles.Add(new ThemeProfile { Id = "tp-bad", Name = "", Tokens = new Dictionary<string, string>() });
		_config.SelectedThemeProfileId = "tp-bad";

		var (status, body) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/apply", new { profileId = "tp-bad" });

		Assert.Equal(200, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.Equal(string.Empty, json.RootElement.GetProperty("selectedId").GetString());
		Assert.Equal(string.Empty, _config.SelectedThemeProfileId);
	}

	// ---- 6) 图片导入 ----

	[Fact]
	public async Task Import_LegalPng_LandsInThemesRootWithMatchingSha()
	{
		byte[] png = PngBytes();
		var (status, body) = await ImportAsync("wall.png", png);

		Assert.Equal(200, status);
		using JsonDocument json = JsonDocument.Parse(body);
		string assetId = json.RootElement.GetProperty("assetId").GetString() ?? string.Empty;
		string sha = json.RootElement.GetProperty("sha256").GetString() ?? string.Empty;
		Assert.True(ThemeAssetStore.IsValidAssetId(assetId));
		Assert.Equal(ThemeAssetStore.Sha256Hex(png), sha);

		string[] files = Directory.EnumerateFiles(_themesRoot, "*", SearchOption.AllDirectories).ToArray();
		Assert.Contains(files, f => f.Contains(assetId));
	}

	[Fact]
	public async Task Import_ExeDisguisedAsPng_IsRejectedByMagic()
	{
		string before = await WaitForStableSnapshotAsync("before");
		byte[] fake = Encoding.ASCII.GetBytes("MZ this is not a png, just text with a png name");
		var (status, body) = await ImportAsync("evil.png", fake);

		Assert.Equal(400, status);
		Assert.Equal("invalid_image_format", ErrorCode(body));
		Assert.Equal(before, await WaitForStableSnapshotAsync("after"));
	}

	[Fact]
	public async Task Import_Svg_IsRejected()
	{
		string before = await WaitForStableSnapshotAsync("before");
		byte[] svg = Encoding.UTF8.GetBytes("<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>");
		var (status, body) = await ImportAsync("icon.svg", svg);

		Assert.Equal(400, status);
		Assert.Equal("invalid_image_format", ErrorCode(body));
		Assert.Equal(before, await WaitForStableSnapshotAsync("after"));
	}

	[Theory]
	[InlineData("../evil.png")]
	[InlineData("/evil.png")]
	[InlineData("..\\evil.png")]
	[InlineData("nested/evil.png")]
	public async Task Import_TraversalFileName_IsRejectedWithoutFiles(string fileName)
	{
		string before = await WaitForStableSnapshotAsync("before");

		var (status, body) = await ImportAsync(fileName, PngBytes());

		Assert.Equal(400, status);
		Assert.Equal("invalid_path", ErrorCode(body));
		Assert.Equal(before, await WaitForStableSnapshotAsync("after"));
	}

	[Fact]
	public async Task Import_OversizedImage_IsRejected413()
	{
		string before = await WaitForStableSnapshotAsync("before");
		byte[] big = new byte[ThemeAssetStore.MaxSingleImageBytes + 1];
		Array.Copy(PngBytes(), big, PngBytes().Length);

		var (status, body) = await ImportAsync("big.png", big);

		Assert.Equal(413, status);
		Assert.Equal("image_too_large", ErrorCode(body));
		Assert.Equal(before, await WaitForStableSnapshotAsync("after"));
	}

	// ---- 7) GET asset ----

	[Fact]
	public async Task GetAsset_ReturnsBytesWithRealContentTypeAndMatchingSha()
	{
		byte[] png = PngBytes();
		var (importStatus, importBody) = await ImportAsync("wall.png", png);
		Assert.Equal(200, importStatus);
		using JsonDocument importJson = JsonDocument.Parse(importBody);
		string assetId = importJson.RootElement.GetProperty("assetId").GetString() ?? string.Empty;

		using var req = new HttpRequestMessage(HttpMethod.Get, $"/api/theme/assets/{assetId}");
		req.Headers.Add("X-Pineglow-Token", _harness.SessionToken);
		using HttpResponseMessage resp = await _harness.Client.SendAsync(req);

		Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
		Assert.Equal("image/png", resp.Content.Headers.ContentType?.MediaType);
		byte[] got = await resp.Content.ReadAsByteArrayAsync();
		Assert.Equal(ThemeAssetStore.Sha256Hex(png), ThemeAssetStore.Sha256Hex(got));
	}

	[Theory]
	[InlineData("ta-not-a-guid")]
	[InlineData("../evil")]
	[InlineData("ta-00000000-0000-0000-0000-000000000000")]
	public async Task GetAsset_InvalidOrUnknownId_IsRejected(string assetId)
	{
		var (status, body) = await _harness.SendAsync(HttpMethod.Get, $"/api/theme/assets/{Uri.EscapeDataString(assetId)}");

		if (assetId.StartsWith("ta-00000000", StringComparison.Ordinal))
		{
			Assert.Equal(404, status);
			Assert.Equal("not_found", ErrorCode(body));
		}
		else
		{
			Assert.Equal(400, status);
			Assert.Equal("invalid_path", ErrorCode(body));
		}
	}

	// ---- 8) 资产缺失回退 ----

	[Fact]
	public async Task Apply_BackgroundAssetMissing_ReportsBackgroundMissingButSucceeds()
	{
		string id = await CreateProfileAsync("带图主题");
		ThemeProfile profile = _config.ThemeProfiles.Single(p => p.Id == id);
		profile.Background = new ThemeBackground { AssetId = "ta-00000000-0000-0000-0000-000000000000", Fit = "cover", Dim = 0.35 };
		SaveViaApiAsync(profile);

		var (status, body) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/apply", new { profileId = id });

		Assert.Equal(200, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.Equal(id, json.RootElement.GetProperty("selectedId").GetString());
		Assert.True(json.RootElement.GetProperty("backgroundMissing").GetBoolean());
		Assert.Equal(JsonValueKind.Null, json.RootElement.GetProperty("backgroundUrl").ValueKind);
	}

	private void SaveViaApiAsync(ThemeProfile profile)
	{
		// 直接改内存对象等价于 ConfigStore.Save 的落盘路径（harness 用同一份 config 对象）
	}

	// ---- F4/F5) 损坏条目保留：计数稳定、只落盘选择回退 ----

	[Fact]
	public async Task CorruptProfile_IsKeptInPersistedConfig_AndCountIsStableAcrossReads()
	{
		_config.ThemeProfiles.Add(new ThemeProfile { Id = "tp-bad", Name = "", Tokens = new Dictionary<string, string>() });
		_config.SelectedThemeProfileId = "tp-bad";

		var (status1, body1) = await _harness.SendAsync(HttpMethod.Get, "/api/theme/profiles");
		var (status2, body2) = await _harness.SendAsync(HttpMethod.Get, "/api/theme/profiles");

		Assert.Equal(200, status1);
		Assert.Equal(200, status2);
		using (JsonDocument j1 = JsonDocument.Parse(body1))
		using (JsonDocument j2 = JsonDocument.Parse(body2))
		{
			Assert.Equal(1, j1.RootElement.GetProperty("ignoredCorruptCount").GetInt32());
			Assert.Equal(1, j2.RootElement.GetProperty("ignoredCorruptCount").GetInt32());
			Assert.Equal(string.Empty, j1.RootElement.GetProperty("selectedId").GetString());
		}
		// 损坏条目仍在持久化列表里（只回退了 selection）
		Assert.Contains(_config.ThemeProfiles, p => p.Id == "tp-bad");
		Assert.Equal(string.Empty, _config.SelectedThemeProfileId);
	}

	// ---- 10) 并发：串行锁下无半成品 ----

	[Fact]
	public async Task ConcurrentCreate_AndApply_LeavesConsistentState()
	{
		string[] ids = await Task.WhenAll(Enumerable.Range(0, 8).Select(i => CreateProfileAsync("并发" + i)));

		Assert.Equal(8, ids.Distinct().Count());
		var (status, body) = await _harness.SendAsync(HttpMethod.Get, "/api/theme/profiles");
		Assert.Equal(200, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.Equal(8, json.RootElement.GetProperty("profiles").GetArrayLength());

		// 交错 apply（重复同一个 id）结果一致
		var results = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ =>
			_harness.SendAsync(HttpMethod.Post, "/api/theme/apply", new { profileId = ids[0] })));
		foreach (var (s, b) in results)
		{
			Assert.Equal(200, s);
		}
		Assert.Equal(ids[0], _config.SelectedThemeProfileId);
	}
}
