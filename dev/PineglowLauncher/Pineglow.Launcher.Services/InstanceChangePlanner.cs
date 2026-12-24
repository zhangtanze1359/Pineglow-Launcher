using System;
using System.Collections.Generic;
using System.Linq;

namespace Pineglow.Launcher.Services;

/// <summary>W2-3 第一阶段：实例文件快照项（相对路径 + 长度 + SHA-256），用于事务更新前变更预览与恢复点校验。</summary>
public sealed record InstanceFileState(string RelativePath, long Size, string Sha256);

public sealed record InstanceChangePlan(
	IReadOnlyList<string> Added,
	IReadOnlyList<string> Removed,
	IReadOnlyList<string> Modified,
	IReadOnlyList<string> Unchanged)
{
	public int TotalChanges => Added.Count + Removed.Count + Modified.Count;
	public bool RequiresWrite => TotalChanges > 0;
}

/// <summary>
/// W2-3 第一阶段纯规划器：对比「当前实例文件快照」与「事务目标快照」，得出将新增/删除/修改/不变的文件（按相对路径排序）。
/// 同时拒绝重复路径、绝对路径、越出根目录的 `..`、反斜杠路径与非法 SHA-256，作为 Draft→Snapshot 写入前的校验闸；
/// 本身不读写磁盘、不执行替换；后续阶段再接入 staging/原子切换与恢复点回滚。
/// </summary>
public static class InstanceChangePlanner
{
	public static InstanceChangePlan Plan(IEnumerable<InstanceFileState>? current, IEnumerable<InstanceFileState>? desired)
	{
		Dictionary<string, InstanceFileState> before = Index(current, nameof(current));
		Dictionary<string, InstanceFileState> after = Index(desired, nameof(desired));
		var added = after.Keys.Where(p => !before.ContainsKey(p)).OrderBy(p => p, StringComparer.Ordinal).ToList();
		var removed = before.Keys.Where(p => !after.ContainsKey(p)).OrderBy(p => p, StringComparer.Ordinal).ToList();
		var modified = new List<string>();
		var unchanged = new List<string>();
		foreach (string path in before.Keys.Where(after.ContainsKey).OrderBy(p => p, StringComparer.Ordinal))
		{
			InstanceFileState a = before[path], b = after[path];
			if (a.Size == b.Size && string.Equals(a.Sha256, b.Sha256, StringComparison.OrdinalIgnoreCase)) unchanged.Add(path);
			else modified.Add(path);
		}
		return new InstanceChangePlan(added, removed, modified, unchanged);
	}

	private static Dictionary<string, InstanceFileState> Index(IEnumerable<InstanceFileState>? items, string name)
	{
		var map = new Dictionary<string, InstanceFileState>(StringComparer.Ordinal);
		if (items == null) return map;
		foreach (InstanceFileState item in items)
		{
			if (item == null) throw new ArgumentException("快照项不能为 null", name);
			string path = NormalizePath(item.RelativePath, name);
			if (item.Size < 0) throw new ArgumentException("文件大小不能为负：" + path, name);
			if (!IsValidSha256(item.Sha256)) throw new ArgumentException("SHA-256 非法：" + path, name);
			if (!map.TryAdd(path, item with { RelativePath = path })) throw new ArgumentException("快照包含重复路径：" + path, name);
		}
		return map;
	}

	public static string NormalizePath(string? relativePath, string paramName = "relativePath")
	{
		string raw = (relativePath ?? string.Empty).Trim();
		if (raw.Length == 0) throw new ArgumentException("相对路径不能为空", paramName);
		if (raw.Contains('\\') || raw.Contains(':') || raw.StartsWith('/')) throw new ArgumentException("路径必须是相对 POSIX 路径：" + raw, paramName);
		string[] parts = raw.Split('/');
		if (parts.Any(p => p.Length == 0 || p == "." || p == "..")) throw new ArgumentException("路径不得包含空段、. 或 ..：" + raw, paramName);
		return string.Join("/", parts);
	}

	public static bool IsValidSha256(string? sha)
	{
		if (sha == null || sha.Length != 64) return false;
		foreach (char c in sha) if (!Uri.IsHexDigit(c)) return false;
		return true;
	}
}
