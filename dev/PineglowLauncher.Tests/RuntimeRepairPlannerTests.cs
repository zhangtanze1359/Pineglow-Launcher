using System;
using System.Collections.Generic;
using System.Linq;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

public class RuntimeRepairPlannerTests
{
	private static readonly string H1 = new('a', 64), H2 = new('b', 64);
	private static RuntimeFileExpectation E(string p, long s, string h) => new(p, s, h);

	[Fact]
	public void Plan_SplitsMissingCorruptHealthy_OnlyRepairsNeeded()
	{
		var expected = new[] { E("libs/a.jar", 10, H1), E("versions/x.jar", 20, H2), E("natives/n.dll", 30, H1), E("assets/index.json", 40, H2) };
		var actual = new Dictionary<string, (long, string)>
		{
			["libs/a.jar"] = (10, new string('A', 64)),        // 大小同/hash仅大小写不同 → 健康
			["versions/x.jar"] = (20, H1),                    // 哈希不符 → 损坏
			["natives/n.dll"] = (31, H1),                     // 大小不符 → 损坏
		};
		RuntimeRepairPlan plan = RuntimeRepairPlanner.Plan(expected, actual);
		Assert.Equal(new[] { "assets/index.json" }, plan.Missing.ToArray());
		Assert.Equal(new[] { "natives/n.dll", "versions/x.jar" }, plan.Corrupt.ToArray());
		Assert.Equal(new[] { "libs/a.jar" }, plan.Healthy.ToArray());
		Assert.Equal(3, plan.ToRepair);
		Assert.True(plan.RequiresRepair);
	}

	[Fact]
	public void Plan_AllHealthy_RequiresNoRepair()
	{
		var expected = new[] { E("a.bin", 1, H1) };
		var actual = new Dictionary<string, (long, string)> { ["a.bin"] = (1, H1) };
		RuntimeRepairPlan plan = RuntimeRepairPlanner.Plan(expected, actual);
		Assert.False(plan.RequiresRepair);
		Assert.Equal(0, plan.ToRepair);
		Assert.Single(plan.Healthy);
		Assert.Empty(plan.Missing);
		Assert.Empty(plan.Corrupt);
	}

	[Fact]
	public void Plan_EmptyOrNullExpected_IsNoop_AndExtraActualFilesIgnored()
	{
		Assert.False(RuntimeRepairPlanner.Plan(null, null).RequiresRepair);
		Assert.False(RuntimeRepairPlanner.Plan(Array.Empty<RuntimeFileExpectation>(), null).RequiresRepair);
		var actual = new Dictionary<string, (long, string)> { ["user/save.dat"] = (999, H2) };
		RuntimeRepairPlan plan = RuntimeRepairPlanner.Plan(Array.Empty<RuntimeFileExpectation>(), actual);
		Assert.False(plan.RequiresRepair); // 不在期望清单里的用户文件永不列入修复/删除
		Assert.Empty(plan.Corrupt);
		Assert.Empty(plan.Missing);
	}

	[Fact]
	public void Plan_RejectsInvalidExpectations()
	{
		Assert.Throws<ArgumentException>(() => RuntimeRepairPlanner.Plan(new RuntimeFileExpectation[] { null! }, null));
		Assert.Throws<ArgumentException>(() => RuntimeRepairPlanner.Plan(new[] { E("../evil.dll", 1, H1) }, null));
		Assert.Throws<ArgumentException>(() => RuntimeRepairPlanner.Plan(new[] { E("a.dll", 1, "bad") }, null));
		Assert.Throws<ArgumentException>(() => RuntimeRepairPlanner.Plan(new[] { E("a.dll", -1, H1) }, null));
		Assert.Throws<ArgumentException>(() => RuntimeRepairPlanner.Plan(new[] { E("a.dll", 1, H1), E("a.dll", 2, H2) }, null));
		RuntimeRepairPlan corruptEmptyHash = RuntimeRepairPlanner.Plan(new[] { E("a.dll", 1, H1) }, new Dictionary<string, (long, string)> { ["a.dll"] = (1, "") });
		Assert.Equal(new[] { "a.dll" }, corruptEmptyHash.Corrupt.ToArray());
	}
}
