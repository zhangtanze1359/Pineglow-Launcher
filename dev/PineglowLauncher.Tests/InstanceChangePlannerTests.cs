using System;
using System.Linq;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

public class InstanceChangePlannerTests
{
	private static readonly string H1 = new('a', 64), H2 = new('b', 64), H3 = new('c', 64);
	private static InstanceFileState F(string p, long s, string h) => new(p, s, h);

	[Fact]
	public void Plan_ReportsAddedRemovedModifiedUnchanged_SortedByPath()
	{
		InstanceChangePlan plan = InstanceChangePlanner.Plan(
			new[] { F("mods/b.jar", 10, H1), F("mods/a.jar", 10, H1), F("old.txt", 5, H2), F("same.cfg", 8, H3) },
			new[] { F("new/z.txt", 1, H1), F("mods/a.jar", 10, H1), F("mods/b.jar", 12, H1), F("same.cfg", 8, H3), F("options.txt", 2, H2) });
		Assert.Equal(new[] { "new/z.txt", "options.txt" }, plan.Added.ToArray());
		Assert.Equal(new[] { "old.txt" }, plan.Removed.ToArray());
		Assert.Equal(new[] { "mods/b.jar" }, plan.Modified.ToArray()); // 大小变化即修改
		Assert.Equal(new[] { "mods/a.jar", "same.cfg" }, plan.Unchanged.ToArray());
		Assert.Equal(4, plan.TotalChanges);
		Assert.True(plan.RequiresWrite);
	}

	[Fact]
	public void Plan_SameHashDifferentCase_IsUnchanged_AndEmptyPlanNeedsNoWrite()
	{
		InstanceChangePlan plan = InstanceChangePlanner.Plan(new[] { F("a.txt", 3, new string('A', 64)) }, new[] { F("a.txt", 3, new string('a', 64)) });
		Assert.Empty(plan.Modified);
		Assert.Single(plan.Unchanged);
		Assert.False(plan.RequiresWrite);
		Assert.Equal(0, plan.TotalChanges);
		InstanceChangePlan none = InstanceChangePlanner.Plan(null, null);
		Assert.False(none.RequiresWrite);
		Assert.Empty(none.Added);
	}

	[Theory]
	[InlineData("")]
	[InlineData("../escape.txt")]
	[InlineData("mods/../../x")]
	[InlineData("mods\\evil.jar")]
	[InlineData("/absolute")]
	[InlineData("C:/windows/x")]
	[InlineData("mods//x")]
	[InlineData("./x")]
	public void Plan_RejectsUnsafeOrNonCanonicalPaths(string bad)
	{
		Assert.Throws<ArgumentException>(() => InstanceChangePlanner.Plan(new[] { F(bad, 1, H1) }, null));
	}

	[Fact]
	public void Plan_RejectsDuplicatePaths_InvalidSha_NegativeSize_NullItem()
	{
		Assert.Throws<ArgumentException>(() => InstanceChangePlanner.Plan(new[] { F("a", 1, H1), F("a", 2, H2) }, null));
		Assert.Throws<ArgumentException>(() => InstanceChangePlanner.Plan(null, new[] { F("a", 1, "not-sha") }));
		Assert.Throws<ArgumentException>(() => InstanceChangePlanner.Plan(null, new[] { F("a", -1, H1) }));
		Assert.Throws<ArgumentException>(() => InstanceChangePlanner.Plan(new InstanceFileState[] { null! }, null));
	}

	[Fact]
	public void NormalizePath_TrimsAndKeepsValidPosixRelativePath()
	{
		Assert.Equal("mods/新模组.jar", InstanceChangePlanner.NormalizePath("  mods/新模组.jar  "));
		Assert.True(InstanceChangePlanner.IsValidSha256(H1));
		Assert.False(InstanceChangePlanner.IsValidSha256(H1.Substring(1)));
		Assert.False(InstanceChangePlanner.IsValidSha256(null));
		// 反向对比：新实例缺文件不应误报；删除/新增对称
		InstanceChangePlan plan = InstanceChangePlanner.Plan(new[] { F("world/level.dat", 100, H2) }, Array.Empty<InstanceFileState>());
		Assert.Equal(new[] { "world/level.dat" }, plan.Removed.ToArray());
		Assert.Empty(plan.Added);
	}
}
