using System;
using System.Linq;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

public class LaunchArgumentBuilderTests
{
	[Fact]
	public void Build_ProducesOrderedSeparateTokens_WithCustomArgsEachAsOwnArgument()
	{
		System.Collections.Generic.IReadOnlyList<string> args = LaunchArgumentBuilder.Build(4096, 1280, 720, "-XX:+UseG1GC -Ddemo=\"a b\"", "--fullscreen");
		Assert.Equal(new[] { "-Xmx4096m", "-XX:+UseG1GC", "-Ddemo=a b", "--width", "1280", "--height", "720", "--fullscreen" }, args.ToArray());
		Assert.Contains("-Ddemo=a b", args); // 引号内空格保留在单个参数里，不作为分隔
	}

	[Fact]
	public void SplitArguments_PreservesQuotedWhitespace_AndDropsEmptyTokens()
	{
		Assert.Equal(new[] { "a", "b c", "d e f" }, LaunchArgumentBuilder.SplitArguments("  a   \"b c\"   'd e f'  ").ToArray());
		Assert.Equal(new[] { "--name=Mr Smith" }, LaunchArgumentBuilder.SplitArguments("\"--name=Mr Smith\"").ToArray());
		Assert.Empty(LaunchArgumentBuilder.SplitArguments(null));
		Assert.Empty(LaunchArgumentBuilder.SplitArguments("   "));
	}

	[Theory]
	[InlineData("-XX:OnError=calc.exe\nrm -rf /")]
	[InlineData("--arg\r\n--evil")]
	[InlineData("a\tb")]
	public void SplitArguments_RejectsControlCharacters(string bad)
	{
		Assert.Throws<ArgumentException>(() => LaunchArgumentBuilder.SplitArguments(bad));
	}

	[Fact]
	public void Validation_RejectsUnclosedQuote_AndInvalidRanges()
	{
		Assert.Throws<ArgumentException>(() => LaunchArgumentBuilder.SplitArguments("\"unterminated"));
		Assert.Throws<ArgumentOutOfRangeException>(() => LaunchArgumentBuilder.Build(0, 1280, 720));
		Assert.Throws<ArgumentOutOfRangeException>(() => LaunchArgumentBuilder.Build(4096, 0, 720));
		Assert.Throws<ArgumentOutOfRangeException>(() => LaunchArgumentBuilder.Build(4096, 1280, -1));
		System.Collections.Generic.IReadOnlyList<string> defaults = LaunchArgumentBuilder.Build(2048, 800, 600);
		Assert.Equal(new[] { "-Xmx2048m", "--width", "800", "--height", "600" }, defaults.ToArray());
	}
}
