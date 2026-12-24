using System;
using System.Collections.Generic;
using System.Linq;

namespace Pineglow.Launcher.Services;

public sealed record RuntimeFileExpectation(string RelativePath, long Size, string Sha256);
public sealed record RuntimeRepairPlan(IReadOnlyList<string> Missing, IReadOnlyList<string> Corrupt, IReadOnlyList<string> Healthy)
{
	public int ToRepair => Missing.Count + Corrupt.Count;
	public bool RequiresRepair => ToRepair > 0;
}

/// <summary>
/// W2-4 第二阶段：启动前 RuntimeRepair 纯规划器——只补「缺失 / 损坏（大小或哈希不符）」的运行文件，
/// 健康文件绝不列入修复清单（不整包重装、不覆盖用户正常数据）；不读写磁盘。
/// </summary>
public static class RuntimeRepairPlanner
{
	public static RuntimeRepairPlan Plan(IEnumerable<RuntimeFileExpectation>? expected, IReadOnlyDictionary<string, (long Size, string Sha256)>? actual)
	{
		var exp = new Dictionary<string, RuntimeFileExpectation>(StringComparer.Ordinal);
		if (expected != null)
		{
			foreach (RuntimeFileExpectation e in expected)
			{
				if (e == null) throw new ArgumentException("期望文件项不能为 null");
				string path = InstanceChangePlanner.NormalizePath(e.RelativePath, nameof(expected));
				if (e.Size < 0) throw new ArgumentException("期望大小不能为负：" + path);
				if (!InstanceChangePlanner.IsValidSha256(e.Sha256)) throw new ArgumentException("期望 SHA-256 非法：" + path);
				if (!exp.TryAdd(path, e with { RelativePath = path })) throw new ArgumentException("期望列表路径重复：" + path);
			}
		}
		var missing = new List<string>(); var corrupt = new List<string>(); var healthy = new List<string>();
		foreach (string path in exp.Keys.OrderBy(p => p, StringComparer.Ordinal))
		{
			RuntimeFileExpectation e = exp[path];
			if (actual == null || !actual.TryGetValue(path, out (long Size, string Sha256) a)) { missing.Add(path); continue; }
			if (a.Size == e.Size && string.Equals((a.Sha256 ?? string.Empty).Trim(), e.Sha256, StringComparison.OrdinalIgnoreCase)) healthy.Add(path);
			else corrupt.Add(path); // 大小不符或哈希不符（空/非法实际哈希视为损坏）
		}
		return new RuntimeRepairPlan(missing, corrupt, healthy);
	}
}
