using System;
using System.Collections.Generic;
using System.Linq;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// 主题工作室 §6.1 的纯逻辑部分：派生公式逐字锁定（9）、损坏隔离（8）、校验口径（2）。
/// 路由/落盘证据在 <see cref="ThemeStudioRoutesTests"/>。
/// </summary>
public sealed class ThemeProfileStoreTests
{
	private static Dictionary<string, string> Tokens(params (string K, string V)[] items)
	{
		var d = new Dictionary<string, string>(StringComparer.Ordinal);
		foreach ((string k, string v) in items) d[k] = v;
		return d;
	}

	/// <summary>
	/// v1.5 派生全集锁定（以前端 derivePreviewTokens 实跑输出为期望值；88 键）。
	/// 期望字典由 node 实跑 ui/js/theme-studio.js 的 derivePreviewTokens(DEFAULT_SEMANTIC_TOKENS) 生成，
	/// 与前端 v1.5 白名单 92 键减去前端自理的 4 个 --pg-theme-bg-* 一致。
	/// </summary>
	[Fact]
	public void DeriveTokens_FullWhitelistSet_AndDefaultValuesLocked()
	{
		Dictionary<string, string> derived = ThemeProfileStore.DeriveTokens(ThemeProfileStore.DefaultTokens());

		var expected = new Dictionary<string, string>(StringComparer.Ordinal)
		{
			["--bg"] = "#080d0d",
			["--base"] = "#080d0d",
			["--side"] = "#0c1212",
			["--sidebar-bg"] = "#0c1212",
			["--surface"] = "#111918",
			["--band"] = "#111918",
			["--card"] = "#141e1d",
			["--card-2"] = "#182422",
			["--band2"] = "#182422",
			["--surface-ink"] = "#070b0b",
			["--input"] = "#0b1111",
			["--input2"] = "#090e0e",
			["--log"] = "#080d0d",
			["--overlay"] = "#121b1a",
			["--seg-active"] = "#1d2b28",
			["--card-grad-top"] = "#151f1e",
			["--card-grad-bottom"] = "#101716",
			["--btn-grad-top"] = "#1a2523",
			["--btn-grad-bottom"] = "#131c1b",
			["--cover-top"] = "#172723",
			["--cover-mid"] = "#121f1c",
			["--cover-bottom"] = "#0d1514",
			["--cover-from"] = "#1b2c27",
			["--cover-to"] = "#0f1716",
			["--topbar-bg"] = "rgba(11, 16, 16, 0.84)",
			["--pill-glass-top"] = "rgba(22, 33, 31, 0.9)",
			["--pill-glass-bottom"] = "rgba(13, 20, 19, 0.94)",
			["--glass-chip"] = "rgba(10, 16, 15, 0.68)",
			["--border"] = "rgba(206, 238, 226, 0.085)",
			["--border-hover"] = "rgba(206, 238, 226, 0.15)",
			["--border-ink"] = "rgba(206, 238, 226, 0.085)",
			["--hairline"] = "rgba(206, 238, 226, 0.085)",
			["--line"] = "rgba(206, 238, 226, 0.085)",
			["--hair"] = "rgba(206, 238, 226, 0.085)",
			["--hair2"] = "rgba(206, 238, 226, 0.15)",
			["--hair-2"] = "rgba(206, 238, 226, 0.15)",
			["--hair-soft"] = "rgba(206, 238, 226, 0.048)",
			["--border-strong"] = "rgba(206, 238, 226, 0.25)",
			["--fg"] = "#f1f6f4",
			["--text"] = "#f1f6f4",
			["--fg-2"] = "#c2d1cc",
			["--ink2"] = "#c2d1cc",
			["--muted"] = "#7f958e",
			["--meta"] = "#7f958e",
			["--subtle"] = "#7f958e",
			["--placeholder"] = "#5b706a",
			["--log-dim"] = "#5d706a",
			["--dot-idle"] = "#50615c",
			["--accent"] = "#4dd8a8",
			["--accent-hover"] = "#6ae6bc",
			["--accent-bright"] = "#95f4d3",
			["--accent-t"] = "#76ecc3",
			["--accent-text"] = "#6ae6bc",
			["--accent-deep"] = "#24926e",
			["--accent-deep2"] = "#175743",
			["--accent-tint"] = "rgba(77, 216, 168, 0.13)",
			["--accent-dim"] = "rgba(77, 216, 168, 0.12)",
			["--accent-border"] = "rgba(77, 216, 168, 0.32)",
			["--accent-border-strong"] = "rgba(106, 230, 188, 0.56)",
			["--accent-ring"] = "rgba(77, 216, 168, 0.18)",
			["--focus-ring"] = "rgba(77, 216, 168, 0.2)",
			["--surface-active"] = "rgba(77, 216, 168, 0.11)",
			["--green"] = "#4dd8a8",
			["--green-dark"] = "#24926e",
			["--ink"] = "#041c14",
			["--ink-on-green"] = "#041c14",
			["--moon-gold"] = "#cde3b8",
			["--moon-gold-soft"] = "rgba(205, 227, 184, 0.12)",
			["--moon-gold-border"] = "rgba(205, 227, 184, 0.32)",
			["--loader-fabric"] = "#6c9eff",
			["--loader-forge"] = "#e39a6b",
			["--loader-neoforge"] = "#c084fc",
			["--loader-quilt"] = "#f0a6ca",
			["--loader-vanilla"] = "#9aaea8",
			["--bg-glow-mint"] = "rgba(77, 216, 168, 0.065)",
			["--hero-glow-1"] = "rgba(77, 216, 168, 0.26)",
			["--danger"] = "#ff7b91",
			["--danger-soft"] = "rgba(255, 123, 145, 0.12)",
			["--danger-border"] = "rgba(255, 123, 145, 0.38)",
			["--danger-t"] = "#ff9fb0",
			["--warn"] = "#f5b95b",
			["--warn-soft"] = "rgba(245, 185, 91, 0.12)",
			["--warn-border"] = "rgba(245, 185, 91, 0.34)",
			["--glass-subtle-base"] = "rgba(8, 13, 13, 0.78)",
			["--glass-standard-base"] = "rgba(17, 25, 24, 0.84)",
			["--glass-elevated-base"] = "rgba(17, 25, 24, 0.88)",
			["--scrim"] = "rgba(4, 8, 8, 0.72)",
			["--hero-shade"] = "rgba(8, 12, 11, 0.9)",
		};

		Assert.Equal(88, derived.Count);
		Assert.Equal(expected.Keys.OrderBy(k => k, StringComparer.Ordinal), derived.Keys.OrderBy(k => k, StringComparer.Ordinal));
		foreach (KeyValuePair<string, string> pair in expected)
		{
			Assert.True(derived.TryGetValue(pair.Key, out string? actual), "missing token " + pair.Key);
			Assert.Equal(pair.Value, actual);
		}

		// 先前的两个零消费死键不得再出现（T-70 删除）
		Assert.False(derived.ContainsKey("--input-bg"));
		Assert.False(derived.ContainsKey("--log-bg"));
		// 前端自理的背景变量不由后端派生（buildOverrideCss 补带 token 的 URL）
		Assert.False(derived.ContainsKey("--pg-theme-bg-image"));
	}

	/// <summary>
	/// v1.5 浅色派生全集锁定（与前端 DEFAULT_LIGHT_SEMANTIC_TOKENS 派生逐键一致；88 键），
	/// 并锁住浅色主按钮对比度：--ink on --accent ≥ 4.5（03 §2.5 硬规则）。
	/// </summary>
	[Fact]
	public void DeriveLightTokens_FullWhitelistSet_AndLightDefaultsWithContrast()
	{
		Dictionary<string, string> derived = ThemeProfileStore.DeriveLightTokens(ThemeProfileStore.DefaultLightTokens());

		var expected = new Dictionary<string, string>(StringComparer.Ordinal)
		{
			["--bg"] = "#f3f7f5",
			["--base"] = "#f3f7f5",
			["--side"] = "#e9f0ed",
			["--sidebar-bg"] = "#e9f0ed",
			["--surface"] = "#ffffff",
			["--band"] = "#ffffff",
			["--card"] = "#ffffff",
			["--card-2"] = "#f6faf8",
			["--band2"] = "#f6faf8",
			["--surface-ink"] = "#10201b",
			["--input"] = "#edf3f0",
			["--input2"] = "#e5eae8",
			["--log"] = "#dfe4e1",
			["--overlay"] = "#ffffff",
			["--seg-active"] = "#dff1ea",
			["--card-grad-top"] = "#ffffff",
			["--card-grad-bottom"] = "#fbfdfc",
			["--btn-grad-top"] = "#f6faf8",
			["--btn-grad-bottom"] = "#ffffff",
			["--cover-top"] = "#e4f2ed",
			["--cover-mid"] = "#ffffff",
			["--cover-bottom"] = "#f3f7f5",
			["--cover-from"] = "#dff1ea",
			["--cover-to"] = "#f3f7f5",
			["--topbar-bg"] = "rgba(243, 247, 245, 0.86)",
			["--pill-glass-top"] = "rgba(246, 250, 248, 0.9)",
			["--pill-glass-bottom"] = "rgba(255, 255, 255, 0.94)",
			["--glass-chip"] = "rgba(243, 247, 245, 0.68)",
			["--border"] = "rgba(16, 32, 27, 0.09)",
			["--border-hover"] = "rgba(16, 32, 27, 0.16)",
			["--border-ink"] = "rgba(16, 32, 27, 0.09)",
			["--hairline"] = "rgba(16, 32, 27, 0.09)",
			["--line"] = "rgba(16, 32, 27, 0.09)",
			["--hair"] = "rgba(16, 32, 27, 0.09)",
			["--hair2"] = "rgba(16, 32, 27, 0.16)",
			["--hair-2"] = "rgba(16, 32, 27, 0.16)",
			["--hair-soft"] = "rgba(16, 32, 27, 0.055)",
			["--border-strong"] = "rgba(16, 32, 27, 0.25)",
			["--fg"] = "#10201b",
			["--text"] = "#10201b",
			["--fg-2"] = "#355048",
			["--ink2"] = "#355048",
			["--muted"] = "#5e7870",
			["--meta"] = "#5e7870",
			["--subtle"] = "#5e7870",
			["--placeholder"] = "#92a49f",
			["--log-dim"] = "#8b9e98",
			["--dot-idle"] = "#9aaba5",
			["--accent"] = "#0f9b6e",
			["--accent-hover"] = "#14b380",
			["--accent-bright"] = "#19c98f",
			["--accent-t"] = "#0b7a57",
			["--accent-text"] = "#0b7a57",
			["--accent-deep"] = "#0b7855",
			["--accent-deep2"] = "#084e37",
			["--accent-tint"] = "rgba(15, 155, 110, 0.1)",
			["--accent-dim"] = "rgba(15, 155, 110, 0.1)",
			["--accent-border"] = "rgba(15, 155, 110, 0.28)",
			["--accent-border-strong"] = "rgba(20, 179, 128, 0.5)",
			["--accent-ring"] = "rgba(15, 155, 110, 0.18)",
			["--focus-ring"] = "rgba(15, 155, 110, 0.2)",
			["--surface-active"] = "rgba(15, 155, 110, 0.11)",
			["--green"] = "#0f9b6e",
			["--green-dark"] = "#0b7855",
			["--ink"] = "#10201b",
			["--ink-on-green"] = "#10201b",
			["--moon-gold"] = "#c78b1b",
			["--moon-gold-soft"] = "rgba(199, 139, 27, 0.12)",
			["--moon-gold-border"] = "rgba(199, 139, 27, 0.32)",
			["--loader-fabric"] = "#6c9eff",
			["--loader-forge"] = "#e39a6b",
			["--loader-neoforge"] = "#c084fc",
			["--loader-quilt"] = "#f0a6ca",
			["--loader-vanilla"] = "#9aaea8",
			["--bg-glow-mint"] = "rgba(15, 155, 110, 0.065)",
			["--hero-glow-1"] = "rgba(15, 155, 110, 0.24)",
			["--danger"] = "#d93855",
			["--danger-soft"] = "rgba(217, 56, 85, 0.12)",
			["--danger-border"] = "rgba(217, 56, 85, 0.38)",
			["--danger-t"] = "#e16077",
			["--warn"] = "#f5b95b",
			["--warn-soft"] = "rgba(245, 185, 91, 0.12)",
			["--warn-border"] = "rgba(245, 185, 91, 0.34)",
			["--glass-subtle-base"] = "rgba(243, 247, 245, 0.84)",
			["--glass-standard-base"] = "rgba(255, 255, 255, 0.84)",
			["--glass-elevated-base"] = "rgba(255, 255, 255, 0.9)",
			["--scrim"] = "rgba(243, 247, 245, 0.72)",
			["--hero-shade"] = "rgba(243, 247, 245, 0.8)",
		};

		Assert.Equal(88, derived.Count);
		Assert.Equal(expected.Keys.OrderBy(k => k, StringComparer.Ordinal), derived.Keys.OrderBy(k => k, StringComparer.Ordinal));
		foreach (KeyValuePair<string, string> pair in expected)
		{
			Assert.True(derived.TryGetValue(pair.Key, out string? actual), "missing token " + pair.Key);
			Assert.Equal(pair.Value, actual);
		}
		Assert.Equal("#10201b", derived["--ink"]);
		Assert.Equal("#10201b", derived["--ink-on-green"]);
		Assert.True(ThemeProfileStore.ContrastRatio(derived["--accent"], derived["--ink"]) >= 4.5,
			"浅色主按钮 ink on accent 对比度必须 ≥ 4.5");
	}

	/// <summary>v1.5 默认 8 语义色锁定（暗/浅，与前端 DEFAULT_*_SEMANTIC_TOKENS 逐字一致）。</summary>
	[Fact]
	public void DefaultTokens_DarkAndLight_MatchFrontendV15()
	{
		Assert.Equal(new Dictionary<string, string>
		{
			["accent"] = "#4dd8a8", ["bg"] = "#080d0d", ["surface"] = "#111918", ["surface2"] = "#182422",
			["border"] = "#25302e", ["text"] = "#f1f6f4", ["muted"] = "#7f958e", ["danger"] = "#ff7b91",
		}, ThemeProfileStore.DefaultTokens());
		Assert.Equal(new Dictionary<string, string>
		{
			["accent"] = "#0f9b6e", ["bg"] = "#f3f7f5", ["surface"] = "#ffffff", ["surface2"] = "#f6faf8",
			["border"] = "#cbd8d4", ["text"] = "#10201b", ["muted"] = "#5e7870", ["danger"] = "#d93855",
		}, ThemeProfileStore.DefaultLightTokens());
	}

	/// <summary>L-04：默认暗/浅派生规范色抽检（静态 :root / 03 §2.1–2.3 规范）+ §2.5 对比度硬规则；与前端 l04-theme-spec.test.cjs 对照。</summary>
	[Fact]
	public void L04_DefaultDerivedTokens_MatchStaticAndSpec_SampledKeys()
	{
		Dictionary<string, string> dark = ThemeProfileStore.DeriveTokens(ThemeProfileStore.DefaultTokens());
		Dictionary<string, string> light = ThemeProfileStore.DeriveLightTokens(ThemeProfileStore.DefaultLightTokens());
		var darkExpected = new Dictionary<string, string>(StringComparer.Ordinal)
		{
			["--side"] = "#0c1212",
			["--card"] = "#141e1d",
			["--fg-2"] = "#c2d1cc",
			["--overlay"] = "#121b1a",
			["--input2"] = "#090e0e",
			["--border"] = "rgba(206, 238, 226, 0.085)",
			["--ink"] = "#041c14",
			["--accent-t"] = "#76ecc3",
		};
		foreach (KeyValuePair<string, string> pair in darkExpected) Assert.Equal(pair.Value, dark[pair.Key]);
		var lightExpected = new Dictionary<string, string>(StringComparer.Ordinal)
		{
			["--side"] = "#e9f0ed",
			["--card"] = "#ffffff",
			["--fg-2"] = "#355048",
			["--overlay"] = "#ffffff",
			["--input2"] = "#e5eae8",
			["--log"] = "#dfe4e1",
			["--surface-ink"] = "#10201b",
			["--border-hover"] = "rgba(16, 32, 27, 0.16)",
			["--accent-hover"] = "#14b380",
			["--ink"] = "#10201b",
		};
		foreach (KeyValuePair<string, string> pair in lightExpected) Assert.Equal(pair.Value, light[pair.Key]);
		Assert.True(ThemeProfileStore.ContrastRatio(light["--ink"], light["--accent"]) >= 4.5, "light ink on accent ≥ 4.5");
		Assert.True(ThemeProfileStore.ContrastRatio(light["--muted"], light["--surface"]) >= 4.5, "light muted on surface ≥ 4.5");
		Assert.True(ThemeProfileStore.ContrastRatio(light["--muted"], light["--card-2"]) >= 4.5, "light muted on card-2 ≥ 4.5");
		Assert.True(ThemeProfileStore.ContrastRatio(light["--fg-2"], light["--surface"]) >= 7, "light fg-2 AAA");
		Assert.True(ThemeProfileStore.ContrastRatio(light["--accent-t"], light["--surface"]) >= 4.5, "light accent-t on surface ≥ 4.5");
		Assert.True(ThemeProfileStore.ContrastRatio(dark["--ink"], dark["--accent"]) >= 4.5, "dark ink on accent ≥ 4.5");
	}

	/// <summary>未知键/非法值/注入值过滤：派生只输出白名单 88 键且值无 CSS 注入字符；配置校验与 normalize 同样拒绝/丢弃。</summary>
	[Fact]
	public void DeriveTokens_IgnoresUnknownKeysAndInjectionValues()
	{
		var hostile = new Dictionary<string, string>(StringComparer.Ordinal)
		{
			["accent"] = "#ff0000",
			["bg"] = "#000000; } body { display:none",
			["muted"] = "red",
			["evil"] = "#ffffff",
			["--accent"] = "#00ff00",
		};
		Dictionary<string, string> derived = ThemeProfileStore.DeriveTokens(hostile);
		Assert.Equal(88, derived.Count);
		Assert.Equal("#ff0000", derived["--accent"]);
		Assert.Equal("#080d0d", derived["--bg"]);
		Assert.Equal("#7f958e", derived["--muted"]);
		Assert.False(derived.ContainsKey("evil"));
		foreach (string value in derived.Values)
		{
			Assert.DoesNotContain(";", value);
			Assert.DoesNotContain("{", value);
			Assert.DoesNotContain("}", value);
		}

		// TryValidate：未知键拒绝；注入值按 InvalidColor 拒绝；NormalizeTokens 只留 8 个语义键
		Assert.Equal(ThemeProfileStore.ValidationError.UnknownToken,
			ThemeProfileStore.TryValidate(new ThemeProfile { Name = "x", Tokens = new Dictionary<string, string> { ["evil"] = "#ffffff" } }));
		Assert.Equal(ThemeProfileStore.ValidationError.InvalidColor,
			ThemeProfileStore.TryValidate(new ThemeProfile { Name = "x", Tokens = new Dictionary<string, string> { ["accent"] = "#ffffff; } body {" } }));
		var normalized = ThemeProfileStore.NormalizeTokens(new Dictionary<string, string> { ["accent"] = "#112233", ["evil"] = "#ffffff", ["--bg"] = "#000000" });
		Assert.Equal(new[] { "accent" }, normalized.Keys.ToArray());
		Assert.Equal("#112233", normalized["accent"]);
	}

	[Fact]
	public void DeriveTokens_MissingKeysFallBackToFrontendDefaults()
	{
		Dictionary<string, string> derived = ThemeProfileStore.DeriveTokens(new Dictionary<string, string> { ["accent"] = "#ff0000" });
		Assert.Equal("#ff0000", derived["--accent"]);
		Assert.Equal("#080d0d", derived["--bg"]);
		Assert.Equal("#f1f6f4", derived["--fg"]);
	}

	[Fact]
	public void MixHex_KnownValues()
	{
		// 与前端 mixHex 逐字对齐：小写输出、忽略 alpha、half-up 取整
		Assert.Equal("#808080", ThemeProfileStore.MixHex("#000000", "#ffffff", 0.5));
		Assert.Equal("#ff0000", ThemeProfileStore.MixHex("#FF0000", "#000000", 0));
		Assert.Equal("#0000ff", ThemeProfileStore.MixHex("#FF0000", "#0000FF", 1));
		Assert.Equal("#ff0000", ThemeProfileStore.MixHex("#FF000080", "#0000FF", 0));
	}

	[Fact]
	public void TryValidate_RejectsInvalidNameColorUnknownTokenAndSchema()
	{
		var ok = new ThemeProfile { Name = "我的森夜", Tokens = ThemeProfileStore.DefaultTokens() };
		Assert.Null(ThemeProfileStore.TryValidate(ok));

		Assert.Equal(ThemeProfileStore.ValidationError.InvalidName,
			ThemeProfileStore.TryValidate(new ThemeProfile { Name = "", Tokens = ThemeProfileStore.DefaultTokens() }));
		Assert.Equal(ThemeProfileStore.ValidationError.InvalidName,
			ThemeProfileStore.TryValidate(new ThemeProfile { Name = new string('a', 33), Tokens = ThemeProfileStore.DefaultTokens() }));
		Assert.Equal(ThemeProfileStore.ValidationError.InvalidName,
			ThemeProfileStore.TryValidate(new ThemeProfile { Name = "   ", Tokens = ThemeProfileStore.DefaultTokens() }));

		Assert.Equal(ThemeProfileStore.ValidationError.InvalidColor,
			ThemeProfileStore.TryValidate(new ThemeProfile { Name = "x", Tokens = Tokens(("accent", "red")) }));
		Assert.Equal(ThemeProfileStore.ValidationError.InvalidColor,
			ThemeProfileStore.TryValidate(new ThemeProfile { Name = "x", Tokens = Tokens(("accent", "#12345")) }));
		Assert.Equal(ThemeProfileStore.ValidationError.UnknownToken,
			ThemeProfileStore.TryValidate(new ThemeProfile { Name = "x", Tokens = Tokens(("evil", "#ffffff")) }));
		Assert.Equal(ThemeProfileStore.ValidationError.InvalidSchema,
			ThemeProfileStore.TryValidate(new ThemeProfile { Name = "x", SchemaVersion = 99, Tokens = ThemeProfileStore.DefaultTokens() }));
	}

	[Fact]
	public void NormalizeLoaded_SkipsCorruptAndFallsBackSelection()
	{
		var good = new ThemeProfile
		{
			Id = "tp-good",
			Name = "好主题",
			Tokens = ThemeProfileStore.DefaultTokens()
		};
		var badName = new ThemeProfile { Id = "tp-bad", Name = "", Tokens = ThemeProfileStore.DefaultTokens() };
		var badColor = new ThemeProfile { Id = "tp-bad2", Name = "坏颜色", Tokens = Tokens(("accent", "blue")) };

		var (valid, corrupt, selected) = ThemeProfileStore.NormalizeLoaded(
			new List<ThemeProfile> { good, badName, badColor }, "tp-bad");

		Assert.Single(valid);
		Assert.Equal("tp-good", valid[0].Id);
		Assert.Equal(2, corrupt);
		Assert.Equal(string.Empty, selected);

		// 合法 selection 保留
		var (_, _, kept) = ThemeProfileStore.NormalizeLoaded(new List<ThemeProfile> { good }, "tp-good");
		Assert.Equal("tp-good", kept);
	}
}
