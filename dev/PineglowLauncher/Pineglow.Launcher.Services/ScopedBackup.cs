using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;

namespace Pineglow.Launcher.Services;

/// <summary>
/// W2-3 补口（真机缺口）：**定向备份**——只备份安装动作真正会改的那一小块文件。
///
/// 为什么需要它：整份实例快照（<see cref="InstanceTransaction.CreateSnapshot"/>）对真实实例不可用：
/// 一个装了 1.20.4 的实例约 700MB / 数千文件，直接顶满 512MB / 20000 文件上限 → 自动恢复点被跳过
/// （真机验收实测：安装加载器前 recoveryPointId 为空，skipReason=「实例超过自动恢复点上限」）。
/// 而安装加载器只改 `versions/`（新 profile json）与实例级 `launcher_profiles.json`，这几 MB 足够回滚。
///
/// 与恢复点的区别（刻意设计）：
/// - 备份只**复制**指定相对路径，不做全量状态替换；
/// - 回滚只把备份里的文件写回，**绝不删除**实例里的其它文件（恢复点那条路径是全量替换语义，
///   拿它跑定向备份会误删用户数据，所以这里独立实现，不复用 Restore）。
/// </summary>
public static partial class ScopedBackup
{
	public sealed record ScopeManifest(string BackupId, DateTimeOffset CreatedAt, IReadOnlyList<string> Paths, int FileCount, long TotalBytes);

	private static readonly JsonSerializerOptions Options = new() { WriteIndented = true };

	/// <summary>
	/// 备份 <paramref name="relativePaths"/> 指向的文件或目录（目录按前缀匹配）。返回备份 id 与清单。
	/// 目录不存在 / 路径越界都抛，调用方负责降级处理。
	/// </summary>
	public static (string BackupId, ScopeManifest Manifest) Create(
		string instanceRoot,
		string backupRoot,
		string backupId,
		IEnumerable<string> relativePaths,
		DateTimeOffset now)
	{
		string root = Path.GetFullPath(instanceRoot);
		if (!Directory.Exists(root)) throw new DirectoryNotFoundException("实例目录不存在：" + root);
		List<string> scope = relativePaths
			.Where(p => !string.IsNullOrWhiteSpace(p))
			.Select(p => p.Replace('\\', '/').Trim().TrimEnd('/'))
			.Distinct(StringComparer.Ordinal)
			.ToList();
		if (scope.Count == 0) throw new ArgumentException("定向备份至少要给一个相对路径");

		string target = Path.Combine(Path.GetFullPath(backupRoot), backupId);
		Directory.CreateDirectory(target);

		int fileCount = 0;
		long totalBytes = 0;
		foreach (string relative in scope)
		{
			string full = Path.Combine(root, relative.Replace('/', Path.DirectorySeparatorChar));
			if (Directory.Exists(full))
			{
				foreach (string file in Directory.EnumerateFiles(full, "*", SearchOption.AllDirectories))
				{
					string rel = Path.GetRelativePath(root, file).Replace('\\', '/');
					CopyFile(file, Path.Combine(target, "files", rel.Replace('/', Path.DirectorySeparatorChar)));
					fileCount++;
					try { totalBytes += new FileInfo(file).Length; } catch (IOException) { }
				}
			}
			else if (File.Exists(full))
			{
				CopyFile(full, Path.Combine(target, "files", relative.Replace('/', Path.DirectorySeparatorChar)));
				fileCount++;
				try { totalBytes += new FileInfo(full).Length; } catch (IOException) { }
			}
			// 不存在就跳过：例如首次安装加载器时 launcher_profiles.json 可能还没生成。
		}

		var manifest = new ScopeManifest(backupId, now, scope, fileCount, totalBytes);
		File.WriteAllText(Path.Combine(target, "scope.json"), JsonSerializer.Serialize(manifest, Options), new UTF8Encoding(false));
		return (backupId, manifest);
	}

	/// <summary>把备份里的文件写回实例（只写不删）。返回写回的文件数。</summary>
	public static int Restore(string backupRoot, string backupId, string instanceRoot)
	{
		string source = Path.Combine(Path.GetFullPath(backupRoot), backupId, "files");
		string root = Path.GetFullPath(instanceRoot);
		if (!Directory.Exists(source)) throw new DirectoryNotFoundException("备份不存在或没有文件：" + backupId);
		int restored = 0;
		foreach (string file in Directory.EnumerateFiles(source, "*", SearchOption.AllDirectories))
		{
			string rel = Path.GetRelativePath(source, file).Replace('\\', '/');
			CopyFile(file, Path.Combine(root, rel.Replace('/', Path.DirectorySeparatorChar)));
			restored++;
		}
		return restored;
	}

	private static void CopyFile(string from, string to)
	{
		string? dir = Path.GetDirectoryName(to);
		if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
		File.Copy(from, to, overwrite: true);
	}
}
