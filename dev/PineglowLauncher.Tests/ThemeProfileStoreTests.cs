using System;
using System.Collections.Generic;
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

	[Fact]
	public void DeriveTokens_DefaultValues_AreLockedVerbatim()
	{
		Dictionary<string, string> derived = ThemeProfileStore.DeriveTokens(ThemeProfileStore.DefaultTokens());

		Assert.Equal(19, derived.Count);
		Assert.Equal("#91d5af", derived["--green"]);
		Assert.Equal("#91d5af", derived["--accent"]);
		Assert.Equal("#2c3e42", derived["--green-dark"]);
		Assert.Equal("#91d5af", derived["--accent"]); // accent 原值
		Assert.Equal("#101414", derived["--bg"]);
		Assert.Equal("#101414", derived["--base"]);
		Assert.Equal("#161d1c", derived["--surface"]);
		Assert.Equal("#161d1c", derived["--card"]);
		Assert.Equal("#161d1c", derived["--band"]);
		Assert.Equal("#1a2321", derived["--card-2"]);
		Assert.Equal("#1a2321", derived["--band2"]);
		Assert.Equal("#2c3e42", derived["--border"]);
		Assert.Equal("#f0f4f2", derived["--text"]);
		Assert.Equal("#97a8a2", derived["--muted"]);
		Assert.Equal("#ff8e86", derived["--danger"]);
		Assert.Equal("#97A8A299", derived["--scrim"]); // muted 前 3 字节 + 0x99（公式 X2 大写）
		Assert.Equal("#1a2321", derived["--input-bg"]);
		Assert.Equal("#101414", derived["--log-bg"]);
		// accent 与 bg 16% 混色、bg 与黑 35% 混色：用独立复算核对（公式改了就会红）
		Assert.Equal(ThemeProfileStore.MixHex("#91d5af", "#101414", 16), derived["--accent-tint"]);
		Assert.Equal(ThemeProfileStore.MixHex("#101414", "#000000", 35), derived["--hero-shade"]);
	}

	[Fact]
	public void MixHex_KnownValues()
	{
		Assert.Equal("#808080", ThemeProfileStore.MixHex("#000000", "#ffffff", 50));
		Assert.Equal("#FF0000", ThemeProfileStore.MixHex("#FF0000", "#000000", 0));
		Assert.Equal("#0000FF", ThemeProfileStore.MixHex("#FF0000", "#0000FF", 100));
		// alpha 保留左值
		Assert.Equal("#FF000080", ThemeProfileStore.MixHex("#FF000080", "#0000FF", 0));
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
