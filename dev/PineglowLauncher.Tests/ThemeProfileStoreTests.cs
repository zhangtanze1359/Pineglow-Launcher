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
	/// T-70：派生全集锁定（以前端 derivePreviewTokens 实跑输出为期望值）。
	/// 期望字典由 node 实跑 ui/js/theme-studio.js 的 derivePreviewTokens(null) 生成，
	/// 与前端白名单逐项对齐：白名单 76 键减去前端自理的 4 个 --pg-theme-bg-* = 72 键。
	/// </summary>
	[Fact]
	public void DeriveTokens_FullWhitelistSet_AndDefaultValuesLocked()
	{
		Dictionary<string, string> derived = ThemeProfileStore.DeriveTokens(ThemeProfileStore.DefaultTokens());

		var expected = new Dictionary<string, string>(StringComparer.Ordinal)
		{
			["--bg"] = "#0a0f0f",
			["--base"] = "#0a0f0f",
			["--side"] = "#090d0d",
			["--sidebar-bg"] = "#090d0d",
			["--surface"] = "#121a19",
			["--band"] = "#121a19",
			["--card"] = "#121a19",
			["--card-2"] = "#172120",
			["--band2"] = "#172120",
			["--surface-ink"] = "#070b0b",
			["--input"] = "#0d1313",
			["--input2"] = "#080c0c",
			["--log"] = "#080b0b",
			["--overlay"] = "#111818",
			["--seg-active"] = "#1c332e",
			["--card-grad-top"] = "#1b2322",
			["--card-grad-bottom"] = "#101716",
			["--btn-grad-top"] = "#232c2b",
			["--btn-grad-bottom"] = "#121a19",
			["--cover-top"] = "#1b302b",
			["--cover-mid"] = "#121a19",
			["--cover-bottom"] = "#0a0f0f",
			["--cover-from"] = "#1c332e",
			["--cover-to"] = "#0a0f0f",
			["--topbar-bg"] = "rgba(10, 15, 15, 0.86)",
			["--pill-glass-top"] = "rgba(23, 33, 32, 0.9)",
			["--pill-glass-bottom"] = "rgba(18, 26, 25, 0.94)",
			["--glass-chip"] = "rgba(10, 15, 15, 0.68)",
			["--border"] = "#25302e",
			["--border-hover"] = "#444d4b",
			["--border-ink"] = "#25302e",
			["--hairline"] = "#25302e",
			["--line"] = "#25302e",
			["--hair"] = "#25302e",
			["--hair2"] = "#3f4947",
			["--border-strong"] = "#5e6664",
			["--fg"] = "#f1f6f4",
			["--text"] = "#f1f6f4",
			["--fg-2"] = "#cbd6d2",
			["--ink2"] = "#cbd6d2",
			["--muted"] = "#849a93",
			["--meta"] = "#849a93",
			["--subtle"] = "#849a93",
			["--placeholder"] = "#596965",
			["--log-dim"] = "#5f706b",
			["--dot-idle"] = "#53625e",
			["--accent"] = "#4dd8a8",
			["--accent-hover"] = "#6ddfb8",
			["--accent-bright"] = "#8ae5c6",
			["--accent-t"] = "#74e1bb",
			["--accent-text"] = "#6ddfb8",
			["--accent-deep"] = "#318a6c",
			["--accent-deep2"] = "#225f4a",
			["--accent-tint"] = "rgba(77, 216, 168, 0.14)",
			["--accent-dim"] = "rgba(77, 216, 168, 0.12)",
			["--accent-border"] = "rgba(77, 216, 168, 0.34)",
			["--accent-border-strong"] = "rgba(77, 216, 168, 0.56)",
			["--accent-ring"] = "rgba(77, 216, 168, 0.18)",
			["--focus-ring"] = "rgba(77, 216, 168, 0.2)",
			["--surface-active"] = "rgba(77, 216, 168, 0.11)",
			["--green"] = "#4dd8a8",
			["--green-dark"] = "#318a6c",
			["--ink"] = "#061510",
			["--ink-on-green"] = "#061510",
			["--bg-glow-mint"] = "rgba(77, 216, 168, 0.065)",
			["--hero-glow-1"] = "rgba(77, 216, 168, 0.24)",
			["--danger"] = "#ff7b91",
			["--danger-soft"] = "rgba(255, 123, 145, 0.1)",
			["--danger-border"] = "rgba(255, 123, 145, 0.38)",
			["--danger-t"] = "#ff95a7",
			["--scrim"] = "rgba(10, 15, 15, 0.72)",
			["--hero-shade"] = "rgba(10, 15, 15, 0.8)",
		};

		Assert.Equal(72, derived.Count);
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

	[Fact]
	public void DeriveTokens_MissingKeysFallBackToFrontendDefaults()
	{
		Dictionary<string, string> derived = ThemeProfileStore.DeriveTokens(new Dictionary<string, string> { ["accent"] = "#ff0000" });
		Assert.Equal("#ff0000", derived["--accent"]);
		Assert.Equal("#0a0f0f", derived["--bg"]);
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
