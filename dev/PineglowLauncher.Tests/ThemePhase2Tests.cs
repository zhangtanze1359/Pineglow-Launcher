using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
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
/// T-95 主题二期：pair/v2 模型校验、浅色派生（v1.5 起 88 键、浅色默认回退）、
/// create/update pair 与 single 兼容、apply 的 variant 切换与持久化、
/// .pgtheme 导出（attachment）与严格导入（json/schema/tokens/quota 错误码 + 零落盘）。
/// </summary>
[Collection("LocalApiService")]
public sealed class ThemePhase2Tests : IAsyncLifetime
{
	private LocalApiTestHarness _harness = null!;
	private AppConfig _config = null!;
	private string _root = string.Empty;

	public async Task InitializeAsync()
	{
		_root = Path.Combine(Path.GetTempPath(), "pg-theme2-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(_root);
		_config = new AppConfig
		{
			GameDirectory = _root,
			ThemeProfiles = new List<ThemeProfile>(),
			SelectedThemeProfileId = string.Empty
		};
		_harness = await LocalApiTestHarness.StartAsync(_config);
	}

	public async Task DisposeAsync()
	{
		await _harness.DisposeAsync();
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	private static Dictionary<string, string> Dark() => ThemeProfileStore.DefaultTokens();
	private static Dictionary<string, string> Light() => ThemeProfileStore.DefaultLightTokens();

	private static string ErrorCode(string body)
	{
		using JsonDocument json = JsonDocument.Parse(body);
		return json.RootElement.TryGetProperty("error", out JsonElement e) ? e.GetString() ?? string.Empty : string.Empty;
	}

	private async Task<HttpResponseMessage> GetRawAsync(string path)
	{
		using var req = new HttpRequestMessage(HttpMethod.Get, path);
		req.Headers.Add("X-Pineglow-Token", _harness.SessionToken);
		return await _harness.Client.SendAsync(req);
	}

	private async Task<int> CountProfilesAsync()
	{
		var (status, body) = await _harness.SendAsync(HttpMethod.Get, "/api/theme/profiles");
		Assert.Equal(200, status);
		using JsonDocument json = JsonDocument.Parse(body);
		return json.RootElement.GetProperty("profiles").GetArrayLength();
	}

	private async Task<(string Id, JsonElement Profile)> CreatePairAsync(string name = "双色板", string activeVariant = "light")
	{
		var (status, body) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/profiles", new
		{
			name,
			mode = "pair",
			schemaVersion = 2,
			activeVariant,
			tokens = Dark(),
			lightTokens = Light()
		});
		Assert.Equal(200, status);
		using JsonDocument json = JsonDocument.Parse(body);
		JsonElement profile = json.RootElement.GetProperty("profile").Clone();
		return (profile.GetProperty("id").GetString()!, profile);
	}

	private static string PairPackageJson(string name = "导入双色", string activeVariant = "dark", Action<Dictionary<string, object?>>? mutate = null)
	{
		var pkg = new Dictionary<string, object?>
		{
			["format"] = "pineglow-theme",
			["schemaVersion"] = 2,
			["name"] = name,
			["mode"] = "pair",
			["activeVariant"] = activeVariant,
			["tokens"] = Dark(),
			["lightTokens"] = Light(),
			["background"] = null
		};
		mutate?.Invoke(pkg);
		return JsonSerializer.Serialize(pkg);
	}

	private static string SinglePackageJson(string name = "导入单色", Action<Dictionary<string, object?>>? mutate = null)
	{
		var pkg = new Dictionary<string, object?>
		{
			["format"] = "pineglow-theme",
			["schemaVersion"] = 1,
			["name"] = name,
			["mode"] = "single",
			["tokens"] = Dark(),
			["background"] = null
		};
		mutate?.Invoke(pkg);
		return JsonSerializer.Serialize(pkg);
	}

	// ---- 模型 / 派生 ----

	[Fact]
	public void Store_PairValidation_Rules()
	{
		Assert.Null(ThemeProfileStore.TryValidate(new ThemeProfile
		{
			Name = "pair", Mode = "pair", SchemaVersion = 2, ActiveVariant = "light", Tokens = Dark(), LightTokens = Light()
		}));
		// pair 必须 v2
		Assert.Equal(ThemeProfileStore.ValidationError.InvalidSchema, ThemeProfileStore.TryValidate(new ThemeProfile
		{
			Name = "pair", Mode = "pair", SchemaVersion = 1, ActiveVariant = "dark", Tokens = Dark(), LightTokens = Light()
		}));
		// pair activeVariant 非法
		Assert.Equal(ThemeProfileStore.ValidationError.InvalidSchema, ThemeProfileStore.TryValidate(new ThemeProfile
		{
			Name = "pair", Mode = "pair", SchemaVersion = 2, ActiveVariant = "auto", Tokens = Dark(), LightTokens = Light()
		}));
		// pair 缺 lightTokens / 缺键
		Assert.Equal(ThemeProfileStore.ValidationError.InvalidColor, ThemeProfileStore.TryValidate(new ThemeProfile
		{
			Name = "pair", Mode = "pair", SchemaVersion = 2, ActiveVariant = "dark", Tokens = Dark(), LightTokens = null
		}));
		var partial = Light();
		partial.Remove("danger");
		Assert.Equal(ThemeProfileStore.ValidationError.InvalidColor, ThemeProfileStore.TryValidate(new ThemeProfile
		{
			Name = "pair", Mode = "pair", SchemaVersion = 2, ActiveVariant = "dark", Tokens = Dark(), LightTokens = partial
		}));
		// single 仍 v1，且不允许 pair 字段
		Assert.Null(ThemeProfileStore.TryValidate(new ThemeProfile { Name = "single", Tokens = Dark() }));
		Assert.Equal(ThemeProfileStore.ValidationError.InvalidSchema, ThemeProfileStore.TryValidate(new ThemeProfile
		{
			Name = "single", SchemaVersion = 2, Tokens = Dark()
		}));
		Assert.Equal(ThemeProfileStore.ValidationError.InvalidSchema, ThemeProfileStore.TryValidate(new ThemeProfile
		{
			Name = "single", Tokens = Dark(), LightTokens = Light()
		}));
	}

	[Fact]
	public void Store_DeriveLightTokens_88Keys_SameShapeAsDark_WithLightFallbacks()
	{
		Dictionary<string, string> dark = ThemeProfileStore.DeriveTokens(Dark());
		Dictionary<string, string> light = ThemeProfileStore.DeriveLightTokens(Light());

		Assert.Equal(88, dark.Count);
		Assert.Equal(88, light.Count);
		Assert.Equal(dark.Keys.OrderBy(k => k), light.Keys.OrderBy(k => k));
		Assert.Equal("#f3f7f5", light["--bg"]);
		Assert.Equal("#0f9b6e", light["--accent"]);
		Assert.Equal("#10201b", light["--fg"]);
		Assert.Equal("#5e7870", light["--muted"]);

		// 缺失/非法语义色回退到浅色默认表（不是深色）
		Dictionary<string, string> partial = ThemeProfileStore.DeriveLightTokens(new Dictionary<string, string> { ["accent"] = "#ff0000" });
		Assert.Equal("#ff0000", partial["--accent"]);
		Assert.Equal("#f3f7f5", partial["--bg"]);
		Assert.Equal("#ffffff", partial["--surface"]);
	}

	// ---- create / update ----

	[Fact]
	public async Task CreatePair_PersistsModeVariantLightTokens_AndSingleStaysV1()
	{
		var (id, profile) = await CreatePairAsync("夜昼", "light");
		Assert.Equal("pair", profile.GetProperty("mode").GetString());
		Assert.Equal(2, profile.GetProperty("schemaVersion").GetInt32());
		Assert.Equal("light", profile.GetProperty("activeVariant").GetString());
		Assert.Equal(8, profile.GetProperty("lightTokens").EnumerateObject().Count());
		Assert.Equal("#f3f7f5", profile.GetProperty("lightTokens").GetProperty("bg").GetString());

		var (singleStatus, singleBody) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/profiles", new
		{
			name = "单色",
			mode = "single",
			schemaVersion = 1,
			tokens = Dark()
		});
		Assert.Equal(200, singleStatus);
		using JsonDocument singleJson = JsonDocument.Parse(singleBody);
		JsonElement single = singleJson.RootElement.GetProperty("profile");
		Assert.Equal("single", single.GetProperty("mode").GetString());
		Assert.Equal(1, single.GetProperty("schemaVersion").GetInt32());
		Assert.Equal(JsonValueKind.Null, single.GetProperty("activeVariant").ValueKind);
		Assert.Equal(JsonValueKind.Null, single.GetProperty("lightTokens").ValueKind);

		// 列表回读一致
		var (listStatus, listBody) = await _harness.SendAsync(HttpMethod.Get, "/api/theme/profiles");
		Assert.Equal(200, listStatus);
		using JsonDocument listJson = JsonDocument.Parse(listBody);
		JsonElement found = listJson.RootElement.GetProperty("profiles").EnumerateArray()
			.First(p => p.GetProperty("id").GetString() == id);
		Assert.Equal("pair", found.GetProperty("mode").GetString());
		Assert.Equal("light", found.GetProperty("activeVariant").GetString());
		Assert.Equal(8, found.GetProperty("lightTokens").EnumerateObject().Count());
	}

	[Theory]
	[InlineData(1)]
	public async Task CreatePair_BadSchemaOrMissingLightOrUnknownToken_RejectedWithoutWrite(int badSchema)
	{
		int before = await CountProfilesAsync();
		var (s1, b1) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/profiles", new
		{
			name = "bad", mode = "pair", schemaVersion = badSchema, activeVariant = "dark", tokens = Dark(), lightTokens = Light()
		});
		Assert.Equal(400, s1);
		Assert.Equal("invalid_schema", ErrorCode(b1));

		var (s2, b2) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/profiles", new
		{
			name = "bad", mode = "pair", schemaVersion = 2, tokens = Dark()
		});
		Assert.Equal(400, s2);
		Assert.Equal("invalid_color", ErrorCode(b2));

		var badLight = Light();
		badLight["evil"] = "#ffffff";
		var (s3, b3) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/profiles", new
		{
			name = "bad", mode = "pair", schemaVersion = 2, tokens = Dark(), lightTokens = badLight
		});
		Assert.Equal(400, s3);
		Assert.Equal("unknown_token", ErrorCode(b3));

		var badColor = Light();
		badColor["bg"] = "red";
		var (s4, b4) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/profiles", new
		{
			name = "bad", mode = "pair", schemaVersion = 2, tokens = Dark(), lightTokens = badColor
		});
		Assert.Equal(400, s4);
		Assert.Equal("invalid_color", ErrorCode(b4));

		var (s5, b5) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/profiles", new
		{
			name = "bad", mode = "pair", schemaVersion = 2, activeVariant = "sepia", tokens = Dark(), lightTokens = Light()
		});
		Assert.Equal(400, s5);
		Assert.Equal("invalid_schema", ErrorCode(b5));

		// single 带 lightTokens 拒绝
		var (s6, b6) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/profiles", new
		{
			name = "bad", mode = "single", schemaVersion = 1, tokens = Dark(), lightTokens = Light()
		});
		Assert.Equal(400, s6);
		Assert.Equal("invalid_schema", ErrorCode(b6));

		Assert.Equal(before, await CountProfilesAsync());
	}

	[Fact]
	public async Task Update_SingleToPairAndBack_RoundTripsCleanly()
	{
		var (createStatus, createBody) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/profiles", new
		{
			name = "升级", mode = "single", schemaVersion = 1, tokens = Dark()
		});
		Assert.Equal(200, createStatus);
		string id;
		using (JsonDocument d = JsonDocument.Parse(createBody)) id = d.RootElement.GetProperty("profile").GetProperty("id").GetString()!;

		var (upStatus, upBody) = await _harness.SendAsync(HttpMethod.Put, "/api/theme/profiles/" + id, new
		{
			name = "升级双色", mode = "pair", schemaVersion = 2, activeVariant = "light", tokens = Dark(), lightTokens = Light()
		});
		Assert.Equal(200, upStatus);
		using (JsonDocument d = JsonDocument.Parse(upBody))
		{
			JsonElement p = d.RootElement.GetProperty("profile");
			Assert.Equal("pair", p.GetProperty("mode").GetString());
			Assert.Equal(2, p.GetProperty("schemaVersion").GetInt32());
			Assert.Equal("light", p.GetProperty("activeVariant").GetString());
			Assert.Equal(8, p.GetProperty("lightTokens").EnumerateObject().Count());
		}

		var (downStatus, downBody) = await _harness.SendAsync(HttpMethod.Put, "/api/theme/profiles/" + id, new
		{
			name = "降回单色", mode = "single", schemaVersion = 1, tokens = Dark()
		});
		Assert.Equal(200, downStatus);
		using (JsonDocument d = JsonDocument.Parse(downBody))
		{
			JsonElement p = d.RootElement.GetProperty("profile");
			Assert.Equal("single", p.GetProperty("mode").GetString());
			Assert.Equal(1, p.GetProperty("schemaVersion").GetInt32());
			Assert.Equal(JsonValueKind.Null, p.GetProperty("activeVariant").ValueKind);
			Assert.Equal(JsonValueKind.Null, p.GetProperty("lightTokens").ValueKind);
		}
	}

	// ---- apply ----

	[Fact]
	public async Task Apply_Pair_DefaultsToActiveVariant_AndSwitchesPalettePersistently()
	{
		var (id, _) = await CreatePairAsync("切换", "light");

		// 不带 variant → 用持久化的 activeVariant=light，派生浅色色板
		var (s1, b1) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/apply", new { profileId = id });
		Assert.Equal(200, s1);
		using (JsonDocument d = JsonDocument.Parse(b1))
		{
			JsonElement r = d.RootElement;
			Assert.Equal("light", r.GetProperty("variant").GetString());
			JsonElement tokens = r.GetProperty("tokens");
			Assert.Equal(88, tokens.EnumerateObject().Count());
			Assert.Equal("#f3f7f5", tokens.GetProperty("--bg").GetString());
		}

		// variant=dark → 派生深色色板，并持久化为 activeVariant
		var (s2, b2) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/apply", new { profileId = id, variant = "dark" });
		Assert.Equal(200, s2);
		using (JsonDocument d = JsonDocument.Parse(b2))
		{
			JsonElement r = d.RootElement;
			Assert.Equal("dark", r.GetProperty("variant").GetString());
			Assert.Equal("#080d0d", r.GetProperty("tokens").GetProperty("--bg").GetString());
		}

		// 再不带 variant → 记住 dark
		var (s3, b3) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/apply", new { profileId = id });
		Assert.Equal(200, s3);
		using (JsonDocument d = JsonDocument.Parse(b3))
		{
			Assert.Equal("dark", d.RootElement.GetProperty("variant").GetString());
		}

		// 列表里 activeVariant 已持久化
		var (_, listBody) = await _harness.SendAsync(HttpMethod.Get, "/api/theme/profiles");
		using JsonDocument list = JsonDocument.Parse(listBody);
		Assert.Equal("dark", list.RootElement.GetProperty("profiles").EnumerateArray()
			.First(p => p.GetProperty("id").GetString() == id).GetProperty("activeVariant").GetString());

		// 非法 variant 拒绝
		var (badStatus, badBody) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/apply", new { profileId = id, variant = "sepia" });
		Assert.Equal(400, badStatus);
		Assert.Equal("invalid_schema", ErrorCode(badBody));
	}

	[Fact]
	public async Task Apply_SingleAndDefault_IgnoreVariant_ReturnDark()
	{
		var (cStatus, cBody) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/profiles", new
		{
			name = "单色", mode = "single", schemaVersion = 1, tokens = Dark()
		});
		Assert.Equal(200, cStatus);
		string id;
		using (JsonDocument d = JsonDocument.Parse(cBody)) id = d.RootElement.GetProperty("profile").GetProperty("id").GetString()!;

		var (s1, b1) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/apply", new { profileId = id, variant = "light" });
		Assert.Equal(200, s1);
		using (JsonDocument d = JsonDocument.Parse(b1))
		{
			Assert.Equal("dark", d.RootElement.GetProperty("variant").GetString());
			Assert.Equal("#080d0d", d.RootElement.GetProperty("tokens").GetProperty("--bg").GetString());
		}

		var (s2, b2) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/apply", new { profileId = "" });
		Assert.Equal(200, s2);
		using (JsonDocument d = JsonDocument.Parse(b2))
		{
			Assert.Equal("dark", d.RootElement.GetProperty("variant").GetString());
			Assert.Equal(88, d.RootElement.GetProperty("tokens").EnumerateObject().Count());
		}
	}

	// ---- export ----

	[Fact]
	public async Task Export_PairAndSingle_ReturnsAttachmentJsonWithContractShape()
	{
		var (pairId, _) = await CreatePairAsync("导出双色", "light");
		using HttpResponseMessage exportResp = await GetRawAsync("/api/theme/profiles/" + pairId + "/export");
		Assert.Equal(HttpStatusCode.OK, exportResp.StatusCode);
		Assert.Equal("application/json", exportResp.Content.Headers.ContentType?.MediaType);
		string cd = exportResp.Content.Headers.ContentDisposition?.ToString() ?? string.Empty;
		Assert.Contains("attachment", cd);
		Assert.Contains(".pgtheme", cd);
		string pairJson = await exportResp.Content.ReadAsStringAsync();
		using (JsonDocument pkg = JsonDocument.Parse(pairJson))
		{
			JsonElement r = pkg.RootElement;
			string[] keys = r.EnumerateObject().Select(p => p.Name).ToArray();
			Assert.Equal(new[] { "format", "schemaVersion", "name", "mode", "activeVariant", "tokens", "lightTokens", "background" }, keys);
			Assert.Equal("pineglow-theme", r.GetProperty("format").GetString());
			Assert.Equal(2, r.GetProperty("schemaVersion").GetInt32());
			Assert.Equal("导出双色", r.GetProperty("name").GetString());
			Assert.Equal("pair", r.GetProperty("mode").GetString());
			Assert.Equal("light", r.GetProperty("activeVariant").GetString());
			Assert.Equal(8, r.GetProperty("tokens").EnumerateObject().Count());
			Assert.Equal(8, r.GetProperty("lightTokens").EnumerateObject().Count());
			Assert.Equal(JsonValueKind.Null, r.GetProperty("background").ValueKind);
		}

		var (_, singleBody) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/profiles", new
		{
			name = "导出单色", mode = "single", schemaVersion = 1, tokens = Dark()
		});
		string singleId;
		using (JsonDocument d = JsonDocument.Parse(singleBody)) singleId = d.RootElement.GetProperty("profile").GetProperty("id").GetString()!;
		using HttpResponseMessage singleResp = await GetRawAsync("/api/theme/profiles/" + singleId + "/export");
		Assert.Equal(HttpStatusCode.OK, singleResp.StatusCode);
		Assert.Equal("application/json", singleResp.Content.Headers.ContentType?.MediaType);
		using (JsonDocument pkg = JsonDocument.Parse(await singleResp.Content.ReadAsStringAsync()))
		{
			JsonElement r = pkg.RootElement;
			string[] keys = r.EnumerateObject().Select(p => p.Name).ToArray();
			Assert.Equal(new[] { "format", "schemaVersion", "name", "mode", "tokens", "background" }, keys);
			Assert.Equal(1, r.GetProperty("schemaVersion").GetInt32());
			Assert.Equal("single", r.GetProperty("mode").GetString());
			Assert.Equal(8, r.GetProperty("tokens").EnumerateObject().Count());
		}

		// 缺失 → 404 not_found
		var (missingStatus, missingBody) = await _harness.SendAsync(HttpMethod.Get, "/api/theme/profiles/tp-missing/export");
		Assert.Equal(404, missingStatus);
		Assert.Equal("not_found", ErrorCode(missingBody));

		// 内置 default 可导出 v1 单色
		using HttpResponseMessage defResp = await GetRawAsync("/api/theme/profiles/default/export");
		Assert.Equal(HttpStatusCode.OK, defResp.StatusCode);
		using (JsonDocument pkg = JsonDocument.Parse(await defResp.Content.ReadAsStringAsync()))
		{
			Assert.Equal(1, pkg.RootElement.GetProperty("schemaVersion").GetInt32());
			Assert.Equal(8, pkg.RootElement.GetProperty("tokens").EnumerateObject().Count());
			Assert.False(string.IsNullOrWhiteSpace(pkg.RootElement.GetProperty("name").GetString()));
		}
	}

	// ---- import ----

	[Fact]
	public async Task Import_ExportRoundTrip_Pair_andSingle()
	{
		var (pairId, _) = await CreatePairAsync("往返双色", "light");
		using HttpResponseMessage exportResp = await GetRawAsync("/api/theme/profiles/" + pairId + "/export");
		string pairJson = await exportResp.Content.ReadAsStringAsync();

		int before = await CountProfilesAsync();
		var (status, body) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/import", new { fileName = "pair.pgtheme", content = pairJson });
		Assert.Equal(200, status);
		using (JsonDocument d = JsonDocument.Parse(body))
		{
			JsonElement p = d.RootElement.GetProperty("profile");
			Assert.NotEqual(pairId, p.GetProperty("id").GetString());
			Assert.Equal("pair", p.GetProperty("mode").GetString());
			Assert.Equal(2, p.GetProperty("schemaVersion").GetInt32());
			Assert.Equal("light", p.GetProperty("activeVariant").GetString());
			Assert.Equal("往返双色", p.GetProperty("name").GetString());
			Assert.Equal("#f3f7f5", p.GetProperty("lightTokens").GetProperty("bg").GetString());
			Assert.Equal(8, p.GetProperty("tokens").EnumerateObject().Count());
		}
		Assert.Equal(before + 1, await CountProfilesAsync());

		var (sStatus, sBody) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/import", new { fileName = "single.pgtheme", content = SinglePackageJson("往返单色") });
		Assert.Equal(200, sStatus);
		using (JsonDocument d = JsonDocument.Parse(sBody))
		{
			JsonElement p = d.RootElement.GetProperty("profile");
			Assert.Equal("single", p.GetProperty("mode").GetString());
			Assert.Equal(1, p.GetProperty("schemaVersion").GetInt32());
			Assert.Equal(JsonValueKind.Null, p.GetProperty("lightTokens").ValueKind);
		}
		Assert.Equal(before + 2, await CountProfilesAsync());

		// 导入后可直接 apply（返回 88 键）
		string importedId;
		using (JsonDocument d = JsonDocument.Parse(body)) importedId = d.RootElement.GetProperty("profile").GetProperty("id").GetString()!;
		var (applyStatus, applyBody) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/apply", new { profileId = importedId });
		Assert.Equal(200, applyStatus);
		using (JsonDocument d = JsonDocument.Parse(applyBody))
		{
			Assert.Equal("light", d.RootElement.GetProperty("variant").GetString());
			Assert.Equal(88, d.RootElement.GetProperty("tokens").EnumerateObject().Count());
		}
	}

	[Fact]
	public async Task Import_InvalidJsonOrEmpty_ReturnsInvalidPgthemeJson()
	{
		int before = await CountProfilesAsync();
		foreach (string content in new[] { "{", "", "   " })
		{
			var (status, body) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/import", new { fileName = "x.pgtheme", content });
			Assert.Equal(400, status);
			Assert.Equal("invalid_pgtheme_json", ErrorCode(body));
		}
		Assert.Equal(before, await CountProfilesAsync());
	}

	[Fact]
	public async Task Import_BadFileName_ReturnsInvalidPgthemeFormat()
	{
		int before = await CountProfilesAsync();
		foreach (string fileName in new[] { "x.json", "", "../x.pgtheme", "sub/x.pgtheme", "x.PGTHEME.bak" })
		{
			var (status, body) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/import", new { fileName, content = SinglePackageJson() });
			Assert.Equal(400, status);
			Assert.Equal("invalid_pgtheme_format", ErrorCode(body));
		}
		Assert.Equal(before, await CountProfilesAsync());
	}

	[Fact]
	public async Task Import_SchemaViolations_ReturnInvalidPgthemeSchema_WithoutWrite()
	{
		int before = await CountProfilesAsync();
		var cases = new List<string>
		{
			// 非对象
			"[]",
			// format 错
			SinglePackageJson(mutate: p => p["format"] = "other-theme"),
			// schemaVersion 越界
			SinglePackageJson(mutate: p => p["schemaVersion"] = 3),
			// 版本与模式不一致
			PairPackageJson(mutate: p => p["schemaVersion"] = 1),
			SinglePackageJson(mutate: p => p["schemaVersion"] = 2),
			// 未知顶层键
			SinglePackageJson(mutate: p => p["extra"] = 1),
			// single 不得带 lightTokens / activeVariant
			SinglePackageJson(mutate: p => p["lightTokens"] = Light()),
			SinglePackageJson(mutate: p => p["activeVariant"] = "dark"),
			// pair activeVariant 非法
			PairPackageJson(mutate: p => p["activeVariant"] = "sepia"),
			// background 非 null
			SinglePackageJson(mutate: p => p["background"] = new Dictionary<string, object?> { ["assetId"] = "a" }),
			// name 空 / 超长
			SinglePackageJson(name: "   "),
			SinglePackageJson(name: new string('长', 33)),
			// mode 非法
			SinglePackageJson(mutate: p => p["mode"] = "triple"),
		};
		foreach (string content in cases)
		{
			var (status, body) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/import", new { fileName = "bad.pgtheme", content });
			Assert.Equal(400, status);
			Assert.Equal("invalid_pgtheme_schema", ErrorCode(body));
		}
		Assert.Equal(before, await CountProfilesAsync());
	}

	[Fact]
	public async Task Import_TokenViolations_ReturnInvalidPgthemeTokens_WithoutWrite()
	{
		int before = await CountProfilesAsync();
		var missingKey = Dark();
		missingKey.Remove("danger");
		var extraKey = Dark();
		extraKey["evil"] = "#ffffff";
		var badColor = Dark();
		badColor["accent"] = "#12345";
		var cases = new List<string>
		{
			SinglePackageJson(mutate: p => p["tokens"] = missingKey),
			SinglePackageJson(mutate: p => p["tokens"] = extraKey),
			SinglePackageJson(mutate: p => p["tokens"] = badColor),
			SinglePackageJson(mutate: p => p["tokens"] = "not-an-object"),
			PairPackageJson(mutate: p => p.Remove("lightTokens")),
			PairPackageJson(mutate: p => p["lightTokens"] = missingKey),
			PairPackageJson(mutate: p => p["lightTokens"] = "nope"),
		};
		foreach (string content in cases)
		{
			var (status, body) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/import", new { fileName = "tok.pgtheme", content });
			Assert.Equal(400, status);
			Assert.Equal("invalid_pgtheme_tokens", ErrorCode(body));
		}
		Assert.Equal(before, await CountProfilesAsync());
	}

	[Fact]
	public async Task Import_WhenQuotaFull_Returns409QuotaExceeded_WithoutWrite()
	{
		for (int i = 0; i < ThemeProfileStore.MaxProfiles; i++)
		{
			var (st, bd) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/profiles", new
			{
				name = "seed" + i, mode = "single", schemaVersion = 1, tokens = Dark()
			});
			Assert.Equal(200, st);
		}
		Assert.Equal(ThemeProfileStore.MaxProfiles, await CountProfilesAsync());

		var (status, body) = await _harness.SendAsync(HttpMethod.Post, "/api/theme/import", new
		{
			fileName = "over.pgtheme",
			content = SinglePackageJson("超额")
		});
		Assert.Equal(409, status);
		Assert.Equal("quota_exceeded", ErrorCode(body));
		Assert.Equal(ThemeProfileStore.MaxProfiles, await CountProfilesAsync());
	}
}
