using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;

namespace Pineglow.Launcher.Services;

public static partial class ScopedBackup
{
	/// <summary>列出某实例的定向备份（按创建时间倒序）。清单缺失/损坏的目录跳过，不猜内容。</summary>
	public static IReadOnlyList<ScopeManifest> List(string backupRoot)
	{
		var result = new List<ScopeManifest>();
		if (string.IsNullOrWhiteSpace(backupRoot) || !Directory.Exists(backupRoot)) return result;
		foreach (string dir in Directory.EnumerateDirectories(backupRoot).OrderByDescending(d => d, StringComparer.Ordinal))
		{
			string manifest = Path.Combine(dir, "scope.json");
			if (!File.Exists(manifest)) continue;
			try
			{
				ScopeManifest? m = JsonSerializer.Deserialize<ScopeManifest>(File.ReadAllText(manifest), Options);
				if (m != null && !string.IsNullOrWhiteSpace(m.BackupId)) result.Add(m);
			}
			catch (JsonException)
			{
				// 清单损坏：跳过这一条，不把坏数据当作可用备份展示
			}
		}
		return result;
	}
}
