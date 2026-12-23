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
/// v1.6.5：界面外观（appearance）持久化契约。
///
/// <para>
/// 故障现象：外观页设过浅色/强调色，关掉应用再打开又回「跟随系统」——
/// 因为外观只存在前端内存（<c>STATE.themeOverride</c>），<c>POST /api/config</c> 里根本没有这个字段。
/// </para>
/// <para>
/// 这里锁两件事：
///   1. <b>写</b>：<c>POST /api/config</c> 的 appearance 子对象经既有补丁落盘，重启（新 store 读同一份文件）后仍然是它；
///   2. <b>读</b>：旧 config.json 没有该字段时默认「跟随系统」，脏值也不抛异常（冷启动不许白屏）。
/// </para>
/// <para>
/// 隔离：配置走临时目录里的真实 JSON 文件（<see cref="TempJsonConfigStore"/>），
/// 三个存储根由 <see cref="LocalApiTestHarness"/> 重定向；不碰真实 <c>%APPDATA%</c>、不碰 SecretStore。
/// </para>
/// </summary>
[Collection("LocalApiService")]
public class AppearancePersistenceTests
{
	private static readonly JsonSerializerOptions StoreOptions = new JsonSerializerOptions
	{
		WriteIndented = true,
		PropertyNameCaseInsensitive = true
	};

	/* ===========================================================
	 * 1. 读路径：旧配置缺字段 → 默认跟随系统（纯模型，不发 HTTP）
	 * =========================================================== */

	[Fact]
	public void Deserialize_LegacyConfigWithoutAppearance_DefaultsToSystem()
	{
		// v1.6.4 及更早用户盘子上的真实形状：没有 appearance 这一节
		string legacyJson = "{\"gameDirectory\":\"D:\\\\Games\\\\.minecraft\",\"playerName\":\"Alex\",\"maxMemoryMb\":4096}";
		AppConfig config = JsonSerializer.Deserialize<AppConfig>(legacyJson, StoreOptions)!;
		Assert.NotNull(config);

		AppearanceConfig appearance = AppearanceConfig.Normalize(config.Appearance);
		Assert.Equal(AppearanceConfig.ModeSystem, appearance.Mode);
		Assert.Equal("system", appearance.Mode);
		Assert.Null(appearance.Accent);

		// /api/state 的对外形状也必须把默认值说出来，前端不能靠猜
		using JsonDocument state = JsonDocument.Parse(JsonSerializer.Serialize(AppearanceConfig.ToApiState(config.Appearance), StoreOptions));
		Assert.Equal("system", state.RootElement.GetProperty("mode").GetString());
		Assert.Equal(JsonValueKind.Null, state.RootElement.GetProperty("accent").ValueKind);

		// 回写时字段存在且是 system —— 读一次不会被"缺字段"反复触发迁移
		using JsonDocument roundTrip = JsonDocument.Parse(JsonSerializer.Serialize(config, StoreOptions));
		Assert.True(roundTrip.RootElement.TryGetProperty("appearance", out JsonElement written), roundTrip.RootElement.GetRawText());
		Assert.Equal("system", written.GetProperty("mode").GetString());
	}

	[Fact]
	public void Deserialize_DirtyAppearanceFallsBackToSystem_WithoutThrowing()
	{
		string[] dirty =
		{
			"{\"appearance\":null}",
			"{\"appearance\":{}}",
			"{\"appearance\":{\"mode\":\"neon\"}}",
			"{\"appearance\":{\"mode\":42,\"accent\":\"rgb(0,0,0)\"}}",
			"{\"appearance\":\"light\"}",
		};

		foreach (string json in dirty)
		{
			AppConfig config = JsonSerializer.Deserialize<AppConfig>(json, StoreOptions)!;
			AppearanceConfig appearance = AppearanceConfig.Normalize(config.Appearance);
			Assert.Equal("system", appearance.Mode);
			Assert.Null(appearance.Accent);
		}

		// mode 合法、accent 非法：只丢掉强调色，不让整段外观回退（用户选的深浅要留住）
		AppConfig keepMode = JsonSerializer.Deserialize<AppConfig>("{\"appearance\":{\"mode\":\"light\",\"accent\":\"#gggggg\"}}", StoreOptions)!;
		Assert.Equal("light", AppearanceConfig.Normalize(keepMode.Appearance).Mode);
		Assert.Null(AppearanceConfig.Normalize(keepMode.Appearance).Accent);

		// 合法大小写与非 # 前缀都要认（Windows 注册表给的就是不带 # 的 ACG 字符串）
		Assert.Equal("light", AppearanceConfig.Normalize(new AppearanceConfig { Mode = " LIGHT " }).Mode);
		Assert.Equal("#2F9E78", AppearanceConfig.Normalize(new AppearanceConfig { Accent = "2f9e78" }).Accent);
	}

	/* ===========================================================
	 * 2. 写路径：POST /api/config → 落盘 → 重启后读回一致
	 * =========================================================== */

	[Fact]
	public async Task UpdateConfig_PersistsAppearance_AndSurvivesRestart()
	{
		string root = Path.Combine(Path.GetTempPath(), "pg-appearance-" + Guid.NewGuid().ToString("N"));
		string previousSource = MirrorHelper.SelectedKey;
		Directory.CreateDirectory(root);
		try
		{
			AppConfig initial = new AppConfig { GameDirectory = root };
			string configPath = Path.Combine(root, "config.json");
			TempJsonConfigStore store = new TempJsonConfigStore(configPath, initial);

			await using (LocalApiTestHarness harness = await LocalApiTestHarness.StartAsync(store, initial))
			{
				(int status, string body) = await harness.SendAsync(HttpMethod.Post, "/api/config", new
				{
					appearance = new { mode = "light", accent = "#2f9e78" }
				});
				Assert.Equal(200, status);
				Assert.Contains("\"ok\":true", body.Replace(" ", string.Empty));

				// 盘上：字段名小写（JsonPropertyName 契约），值已归一为大写强调色
				using JsonDocument disk = JsonDocument.Parse(File.ReadAllText(configPath));
				Assert.True(disk.RootElement.TryGetProperty("appearance", out JsonElement written), File.ReadAllText(configPath));
				Assert.Equal("light", written.GetProperty("mode").GetString());
				Assert.Equal("#2F9E78", written.GetProperty("accent").GetString());

				// 内存 store 读回同一个值
				AppConfig reloaded = store.Load();
				Assert.Equal("light", reloaded.Appearance.Mode);
				Assert.Equal("#2F9E78", reloaded.Appearance.Accent);

				// /api/state 立刻回给前端（前端刷新胶囊靠它，不等重启）
				await AssertStateAppearanceAsync(harness, "light", "#2F9E78");
			}

			// 「重启」：新 store 从同一份 JSON 重新加载，再起一次服务 —— 这才是用户的重开应用
			TempJsonConfigStore restarted = new TempJsonConfigStore(configPath, new AppConfig { GameDirectory = root });
			await using (LocalApiTestHarness harness = await LocalApiTestHarness.StartAsync(restarted, new AppConfig { GameDirectory = root }))
			{
				await AssertStateAppearanceAsync(harness, "light", "#2F9E78");
				Assert.Equal("light", restarted.Load().Appearance.Mode);
				Assert.Equal("#2F9E78", restarted.Load().Appearance.Accent);
			}
		}
		finally
		{
			MirrorHelper.SelectedKey = previousSource;
			try { Directory.Delete(root, recursive: true); } catch { /* 收尾失败不影响断言 */ }
		}
	}

	[Fact]
	public async Task UpdateConfig_AccentOnlyPatch_KeepsMode()
	{
		string root = Path.Combine(Path.GetTempPath(), "pg-appearance-" + Guid.NewGuid().ToString("N"));
		string previousSource = MirrorHelper.SelectedKey;
		Directory.CreateDirectory(root);
		try
		{
			AppConfig initial = new AppConfig { GameDirectory = root, Appearance = new AppearanceConfig { Mode = "dark", Accent = "#0078D4" } };
			string configPath = Path.Combine(root, "config.json");
			TempJsonConfigStore store = new TempJsonConfigStore(configPath, initial);

			await using LocalApiTestHarness harness = await LocalApiTestHarness.StartAsync(store, initial);
			(int status, _) = await harness.SendAsync(HttpMethod.Post, "/api/config", new
			{
				appearance = new { accent = "#d13438" }
			});
			Assert.Equal(200, status);

			AppConfig reloaded = store.Load();
			Assert.Equal("dark", reloaded.Appearance.Mode);
			Assert.Equal("#D13438", reloaded.Appearance.Accent);
		}
		finally
		{
			MirrorHelper.SelectedKey = previousSource;
			try { Directory.Delete(root, recursive: true); } catch { /* 收尾失败不影响断言 */ }
		}
	}

	/* ===========================================================
	 * 3. 写路径严格：非法外观 → 400，且盘上旧值保持不动
	 * =========================================================== */

	[Theory]
	[InlineData("{\"mode\":\"neon\",\"accent\":\"#2F9E78\"}")]
	[InlineData("{\"mode\":42}")]
	[InlineData("{\"mode\":\"light\",\"accent\":\"red\"}")]
	[InlineData("{\"mode\":\"system\",\"accent\":\"#12345\"}")]
	[InlineData("\"light\"")]
	public async Task UpdateConfig_RejectsInvalidAppearance_AndKeepsStoredValue(string appearanceJson)
	{
		string root = Path.Combine(Path.GetTempPath(), "pg-appearance-" + Guid.NewGuid().ToString("N"));
		string previousSource = MirrorHelper.SelectedKey;
		Directory.CreateDirectory(root);
		try
		{
			AppConfig initial = new AppConfig { GameDirectory = root, Appearance = new AppearanceConfig { Mode = "dark", Accent = "#0078D4" } };
			string configPath = Path.Combine(root, "config.json");
			TempJsonConfigStore store = new TempJsonConfigStore(configPath, initial);

			await using LocalApiTestHarness harness = await LocalApiTestHarness.StartAsync(store, initial);
			using JsonDocument patchBody = JsonDocument.Parse("{\"appearance\":" + appearanceJson + "}");
			(int status, string body) = await harness.SendAsync(HttpMethod.Post, "/api/config", patchBody.RootElement.Clone());
			Assert.Equal(400, status);
			Assert.DoesNotContain("\"ok\":true", body.Replace(" ", string.Empty));

			// 抛错发生在 SaveConfig 之前 —— 盘上必须还是原值（不接受"半途落盘"）
			AppConfig reloaded = store.Load();
			Assert.Equal("dark", reloaded.Appearance.Mode);
			Assert.Equal("#0078D4", reloaded.Appearance.Accent);
		}
		finally
		{
			MirrorHelper.SelectedKey = previousSource;
			try { Directory.Delete(root, recursive: true); } catch { /* 收尾失败不影响断言 */ }
		}
	}

	/* ===========================================================
	 * 4. 辅助
	 * =========================================================== */

	private static async Task AssertStateAppearanceAsync(LocalApiTestHarness harness, string expectedMode, string expectedAccent)
	{
		(int status, string body) = await harness.SendAsync(HttpMethod.Get, "/api/state");
		Assert.Equal(200, status);
		using JsonDocument state = JsonDocument.Parse(body);
		JsonElement config = state.RootElement.GetProperty("config");
		Assert.True(config.TryGetProperty("appearance", out JsonElement appearance), body);
		Assert.Equal(expectedMode, appearance.GetProperty("mode").GetString());
		Assert.Equal(expectedAccent, appearance.GetProperty("accent").GetString());
	}

	/// <summary>
	/// 最小磁盘配置 store：<see cref="Save"/> 写 JSON、<see cref="Load"/> 从同一份文件读回。
	/// 这正是「重启后还在不在」要证明的那条链路 —— 内存 store 会把这个问题掩盖掉。
	/// 不实现 <c>SaveConfigOnly</c> 差异（默认回落 Save），也不触碰 SecretStore。
	/// </summary>
	private sealed class TempJsonConfigStore : IConfigStore
	{
		private readonly AppConfig _seed;

		public string Path { get; }

		public TempJsonConfigStore(string path, AppConfig seed)
		{
			Path = path;
			_seed = seed;
			if (!File.Exists(Path)) Save(seed);
		}

		public AppConfig Load()
		{
			try
			{
				AppConfig? loaded = JsonSerializer.Deserialize<AppConfig>(File.ReadAllText(Path), StoreOptions);
				return loaded ?? _seed;
			}
			// 文件被外部写坏时不许让服务起不来：退回种子配置（外观侧再走 Normalize 兜底）
			catch (JsonException)
			{
				return _seed;
			}
		}

		public void Save(AppConfig config)
		{
			File.WriteAllText(Path, JsonSerializer.Serialize(config, StoreOptions));
		}
	}
}
