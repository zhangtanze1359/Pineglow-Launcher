using System;
using System.Text.Json;
using System.Text.RegularExpressions;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

public sealed class SystemThemeServiceTests
{
	[Theory]
	[InlineData(0xFFD47800u, "#0078D4")] // Windows 经典蓝（ABGR）
	[InlineData(0xFF789E2Fu, "#2F9E78")] // 松绿（ABGR）
	[InlineData(0xFFC300E3u, "#E300C3")] // 洋红（ABGR）
	[InlineData(0x00112233u, "#332211")] // alpha=0 但 RGB 非零
	public void ParseDwmAccentAbgr_ConvertsLittleEndianBytes(uint raw, string expected)
	{
		Assert.Equal(expected, SystemThemeService.ParseDwmAccentAbgr(raw));
	}

	[Fact]
	public void ParseDwmAccentAbgr_ReturnsNullForZero()
	{
		Assert.Null(SystemThemeService.ParseDwmAccentAbgr(0u));
	}

	[Theory]
	[InlineData(0xC40078D4u, "#0078D4")]
	[InlineData(0xFF6366F1u, "#6366F1")]
	public void ParseColorizationArgb_ConvertsArgbBytes(uint raw, string expected)
	{
		Assert.Equal(expected, SystemThemeService.ParseColorizationArgb(raw));
	}

	[Theory]
	[InlineData("#0078d4", "#0078D4")]
	[InlineData("0078d4", "#0078D4")]
	[InlineData("#0078d4ff", "#0078D4")]
	[InlineData("not-a-color", null)]
	[InlineData("#123", null)]
	[InlineData("", null)]
	public void NormalizeAccentHex_ValidatesAndFormats(string input, string? expected)
	{
		Assert.Equal(expected, SystemThemeService.NormalizeAccentHex(input));
	}

	[Fact]
	public void GetCurrent_AlwaysReturnsValidVariantAndHexAccent()
	{
		SystemThemeInfo info = SystemThemeService.GetCurrent();
		Assert.True(info.Variant is "dark" or "light");
		Assert.Matches(new Regex("^#[0-9A-F]{6}$"), info.Accent);
		Assert.False(string.IsNullOrWhiteSpace(info.Source));
	}

	[Fact]
	public void OverrideProviderForTest_NormalizesValues()
	{
		var prev = SystemThemeService.OverrideProviderForTest;
		try
		{
			SystemThemeService.OverrideProviderForTest = () => new SystemThemeInfo("LIGHT", "#5e6ad2", "test");
			SystemThemeInfo info = SystemThemeService.GetCurrent();
			Assert.Equal("light", info.Variant);
			Assert.Equal("#5E6AD2", info.Accent);
			Assert.Equal("test", info.Source);
		}
		finally
		{
			SystemThemeService.OverrideProviderForTest = prev;
		}
	}
}
