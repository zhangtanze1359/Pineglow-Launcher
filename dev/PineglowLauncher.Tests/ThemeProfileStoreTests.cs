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
			["--side"] = "#0d1212",
			["--sidebar-bg"] = "#0d1212",
			["--surface"] = "#111918",
			["--band"] = "#111918",
			["--card"] = "#131f1c",
			["--card-2"] = "#182422",
			["--band2"] = "#182422",
			["--surface-ink"] = "#060909",
			["--input"] = "#0b1111",
			["--input2"] = "#070b0b",
			["--log"] = "#060a0a",
			["--overlay"] = "#101716",
			["--seg-active"] = "#1d362f",
			["--card-grad-top"] = "#1b2221",
			["--card-grad-bottom"] = "#0e1515",
			["--btn-grad-top"] = "#242f2d",
			["--btn-grad-bottom"] = "#111918",
			["--cover-top"] = "#1c322d",
			["--cover-mid"] = "#111918",
			["--cover-bottom"] = "#080d0d",
			["--cover-from"] = "#1d362f",
			["--cover-to"] = "#080d0d",
			["--topbar-bg"] = "rgba(8, 13, 13, 0.86)",
			["--pill-glass-top"] = "rgba(24, 36, 34, 0.9)",
			["--pill-glass-bottom"] = "rgba(17, 25, 24, 0.94)",
			["--glass-chip"] = "rgba(8, 13, 13, 0.68)",
			["--border"] = "#25302e",
			["--border-hover"] = "#444d4b",
			["--border-ink"] = "#25302e",
			["--hairline"] = "#25302e",
			["--line"] = "#25302e",
			["--hair"] = "#25302e",
			["--hair2"] = "#3f4947",
			["--hair-2"] = "#3f4947",
			["--hair-soft"] = "rgba(37, 48, 46, 0.05)",
			["--border-strong"] = "#5e6664",
			["--fg"] = "#f1f6f4",
			["--text"] = "#f1f6f4",
			["--fg-2"] = "#c9d4d0",
			["--ink2"] = "#c9d4d0",
			["--muted"] = "#7f958e",
			["--meta"] = "#7f958e",
			["--subtle"] = "#7f958e",
			["--placeholder"] = "#556561",
			["--log-dim"] = "#5b6c67",
			["--dot-idle"] = "#4f5f5a",
			["--accent"] = "#4dd8a8",
			["--accent-hover"] = "#6ddfb8",
			["--accent-bright"] = "#8ae5c6",
			["--accent-t"] = "#74e1bb",
			["--accent-text"] = "#6ddfb8",
			["--accent-deep"] = "#318a6c",
			["--accent-deep2"] = "#225f4a",
			["--accent-tint"] = "rgba(77, 216, 168, 0.14)",
			["--accent-dim"] = "rgba(77, 216, 168, 0.12)",
			["--accent-border"] = "rgba(77, 216, 168, 0.32)",
			["--accent-border-strong"] = "rgba(77, 216, 168, 0.56)",
			["--accent-ring"] = "rgba(77, 216, 168, 0.18)",
			["--focus-ring"] = "rgba(77, 216, 168, 0.2)",
			["--surface-active"] = "rgba(77, 216, 168, 0.11)",
			["--green"] = "#4dd8a8",
			["--green-dark"] = "#318a6c",
			["--ink"] = "#061510",
			["--ink-on-green"] = "#061510",
			["--moon-gold"] = "#76dcad",
			["--moon-gold-soft"] = "rgba(118, 220, 173, 0.12)",
			["--moon-gold-border"] = "rgba(118, 220, 173, 0.32)",
			["--loader-fabric"] = "#6c9eff",
			["--loader-forge"] = "#e39a6b",
			["--loader-neoforge"] = "#c084fc",
			["--loader-quilt"] = "#f0a6ca",
			["--loader-vanilla"] = "#9aaea8",
			["--bg-glow-mint"] = "rgba(77, 216, 168, 0.065)",
			["--hero-glow-1"] = "rgba(77, 216, 168, 0.24)",
			["--danger"] = "#ff7b91",
			["--danger-soft"] = "rgba(255, 123, 145, 0.12)",
			["--danger-border"] = "rgba(255, 123, 145, 0.38)",
			["--danger-t"] = "#ff95a7",
			["--warn"] = "#f5b95b",
			["--warn-soft"] = "rgba(245, 185, 91, 0.12)",
			["--warn-border"] = "rgba(245, 185, 91, 0.34)",
			["--glass-subtle-base"] = "rgba(8, 13, 13, 0.78)",
			["--glass-standard-base"] = "rgba(17, 25, 24, 0.84)",
			["--glass-elevated-base"] = "rgba(17, 25, 24, 0.88)",
			["--scrim"] = "rgba(8, 13, 13, 0.72)",
			["--hero-shade"] = "rgba(8, 13, 13, 0.8)",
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
			["--side"] = "#eaeeec",
			["--sidebar-bg"] = "#eaeeec",
			["--surface"] = "#ffffff",
			["--band"] = "#ffffff",
			["--card"] = "#ffffff",
			["--card-2"] = "#f6faf8",
			["--band2"] = "#f6faf8",
			["--surface-ink"] = "#afb2b0",
			["--input"] = "#ecf1ee",
			["--input2"] = "#c7cbc9",
			["--log"] = "#b9bcba",
			["--overlay"] = "#fdfefe",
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
			["--border"] = "#cbd8d4",
			["--border-hover"] = "#d2ddda",
			["--border-ink"] = "#cbd8d4",
			["--hairline"] = "#cbd8d4",
			["--line"] = "#cbd8d4",
			["--hair"] = "#cbd8d4",
			["--hair2"] = "#d1ddd9",
			["--hair-2"] = "#d1ddd9",
			["--hair-soft"] = "rgba(203, 216, 212, 0.05)",
			["--border-strong"] = "#d9e2df",
			["--fg"] = "#10201b",
			["--text"] = "#10201b",
			["--fg-2"] = "#2b3f39",
			["--ink2"] = "#2b3f39",
			["--muted"] = "#5e7870",
			["--meta"] = "#5e7870",
			["--subtle"] = "#5e7870",
			["--placeholder"] = "#92a49f",
			["--log-dim"] = "#8b9e98",
			["--dot-idle"] = "#9aaba5",
			["--accent"] = "#0f9b6e",
			["--accent-hover"] = "#3aad88",
			["--accent-bright"] = "#61bd9f",
			["--accent-t"] = "#44b18e",
			["--accent-text"] = "#3aad88",
			["--accent-deep"] = "#0a6346",
			["--accent-deep2"] = "#074430",
			["--accent-tint"] = "rgba(15, 155, 110, 0.14)",
			["--accent-dim"] = "rgba(15, 155, 110, 0.12)",
			["--accent-border"] = "rgba(15, 155, 110, 0.32)",
			["--accent-border-strong"] = "rgba(15, 155, 110, 0.56)",
			["--accent-ring"] = "rgba(15, 155, 110, 0.18)",
			["--focus-ring"] = "rgba(15, 155, 110, 0.2)",
			["--surface-active"] = "rgba(15, 155, 110, 0.11)",
			["--green"] = "#0f9b6e",
			["--green-dark"] = "#0a6346",
			["--ink"] = "#061510",
			["--ink-on-green"] = "#061510",
			["--moon-gold"] = "#46ad81",
			["--moon-gold-soft"] = "rgba(70, 173, 129, 0.12)",
			["--moon-gold-border"] = "rgba(70, 173, 129, 0.32)",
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
			["--glass-subtle-base"] = "rgba(243, 247, 245, 0.78)",
			["--glass-standard-base"] = "rgba(255, 255, 255, 0.84)",
			["--glass-elevated-base"] = "rgba(255, 255, 255, 0.88)",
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
		Assert.Equal("#061510", derived["--ink"]);
		Assert.Equal("#061510", derived["--ink-on-green"]);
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
