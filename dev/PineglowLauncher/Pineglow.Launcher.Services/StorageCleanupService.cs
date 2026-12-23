using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>一次清理候选项（预览里的一行，执行时按 id 精确匹配，绝不接受客户端路径）。</summary>
public sealed record CleanupItem(string Id, string Category, string Path, string Reason, long Bytes, int Files);

/// <summary>一个类目的占用统计。</summary>
public sealed record CleanupCategory(string Key, string Label, long Bytes, int Files);

/// <summary>预览报告：类目占用 + 可清理清单 + 合计。</summary>
public sealed record CleanupReport(
	string DataRoot,
	IReadOnlyList<CleanupCategory> Categories,
	IReadOnlyList<CleanupItem> Items,
	long ReclaimableBytes,
	long TotalBytes)
{
	public int ReclaimableFiles => Items.Sum(i => i.Files);
}

/// <summary>执行结果。</summary>
public sealed record CleanupResult(long FreedBytes, int RemovedFiles, IReadOnlyList<string> Removed, IReadOnlyList<string> Skipped, IReadOnlyList<string> Errors);

/// <summary>
/// v1.6.4 堆积清理（Issue #7 #8）。策略：只清**启动器自有产物**，且保留回滚余地。
/// <para>
/// 可清理：旧 UI 版本目录（保留当前 + 至多 1 个上一版）、旧更新安装包（保留最新 1 个）、
/// `runtimes/.install-*` 残留、过期启动器日志（&gt;7 天）、翻译/图标缓存。
/// </para>
/// <para>
/// 红线（永不触碰）：`.minecraft`、`saves/`、`mods/`、`resourcepacks/`、`shaderpacks/`、`backups/`。
/// 所有候选路径在执行前会再校验一次「位于数据根内 + 不含禁止段」；客户端只能传 id，不能传路径。
/// </para>
/// </summary>
public static class StorageCleanupService
{
	public const string CatUi = "ui";
	public const string CatUpdates = "updates";
	public const string CatRuntimes = "runtimes";
	public const string CatCache = "cache";
	public const string CatLogs = "logs";

	/// <summary>日志保留天数（与 LauncherLog 的 7 天轮转一致）。</summary>
	public const int LogRetentionDays = 7;

	/// <summary>更新包保留个数（1 = 只留最新一个可回滚）。</summary>
	public const int UpdatesToKeep = 1;

	/// <summary>UI 版本保留个数（当前 + 至多 1 个上一版 = 2）。</summary>
	public const int UiVersionsToKeep = 2;

	/// <summary>任何情况下都不允许被清理的路径段（用户游戏数据）。</summary>
	public static readonly string[] ForbiddenSegments =
	{
		".minecraft", "saves", "mods", "resourcepacks", "shaderpacks", "backups",
	};

	/// <summary>数据根（默认 %AppData%\PineglowLauncher，便携模式为 data/）。</summary>
	public static string DataRoot(string? overrideRoot = null) =>
		string.IsNullOrWhiteSpace(overrideRoot) ? PlatformPaths.GetConfigDirectory() : overrideRoot!;

	/// <summary>生成预览：类目占用 + 可清理清单。currentUiKey 为空时按 <see cref="UiBundle.BundleKey"/>。</summary>
	public static CleanupReport Build(string? currentUiKey = null, string? overrideRoot = null, DateTimeOffset? now = null)
	{
		string root = DataRoot(overrideRoot);
		string uiKey = string.IsNullOrWhiteSpace(currentUiKey) ? UiBundle.BundleKey : currentUiKey!;
		DateTimeOffset clock = now ?? DateTimeOffset.Now;
		List<CleanupCategory> categories = new List<CleanupCategory>();
		List<CleanupItem> items = new List<CleanupItem>();

		string uiRoot = Path.Combine(root, "UI");
		categories.Add(Category(CatUi, "UI 版本", uiRoot));
		items.AddRange(UiItems(uiRoot, uiKey));

		string updatesRoot = Path.Combine(root, "updates");
		categories.Add(Category(CatUpdates, "更新包", updatesRoot));
		items.AddRange(UpdatesItems(updatesRoot));

		string runtimesRoot = Path.Combine(root, "runtimes");
		categories.Add(Category(CatRuntimes, "Java 运行时", runtimesRoot));
		items.AddRange(InstallTempItems(runtimesRoot));

		string cacheRoot = Path.Combine(root, "content-icons");
		string translationCache = Path.Combine(root, "cache");
		categories.Add(Category(CatCache, "缓存", cacheRoot, translationCache));
		items.AddRange(CacheItems(cacheRoot, translationCache));

		// 显式指定数据根时（测试/便携），日志目录一律取 <root>/logs，不受进程级 LauncherLog 影响。
		string logsRoot = string.IsNullOrWhiteSpace(overrideRoot)
			? LauncherLog.GetLogDirectory()
			: Path.Combine(root, "logs");
		if (string.IsNullOrWhiteSpace(logsRoot))
		{
			logsRoot = Path.Combine(root, "logs");
		}
		categories.Add(Category(CatLogs, "日志", logsRoot));
		items.AddRange(LogItems(logsRoot, clock));

		return new CleanupReport(
			root,
			categories,
			items,
			items.Sum(i => i.Bytes),
			categories.Sum(c => c.Bytes));
	}

	/// <summary>按 id 执行清理（先重建预览，只删预览里存在且通过安全校验的条目）。</summary>
	public static CleanupResult Execute(IEnumerable<string>? ids, string? currentUiKey = null, string? overrideRoot = null, DateTimeOffset? now = null)
	{
		CleanupReport report = Build(currentUiKey, overrideRoot, now);
		HashSet<string> wanted = new HashSet<string>(StringComparer.Ordinal);
		foreach (string id in ids ?? Array.Empty<string>())
		{
			if (!string.IsNullOrWhiteSpace(id)) wanted.Add(id.Trim());
		}

		long freed = 0;
		int removedFiles = 0;
		List<string> removed = new List<string>();
		List<string> skipped = new List<string>();
		List<string> errors = new List<string>();

		foreach (CleanupItem item in report.Items)
		{
			if (wanted.Count > 0 && !wanted.Contains(item.Id))
			{
				continue;
			}
			if (!IsSafeTarget(item.Path, report.DataRoot))
			{
				errors.Add(item.Id + " 未通过安全校验（不在数据根内或命中受保护目录）");
				continue;
			}
			try
			{
				if (Directory.Exists(item.Path))
				{
					Directory.Delete(item.Path, recursive: true);
					freed += item.Bytes;
					removedFiles += item.Files;
					removed.Add(item.Id);
				}
				else if (File.Exists(item.Path))
				{
					long size = new FileInfo(item.Path).Length;
					File.Delete(item.Path);
					freed += size;
					removedFiles++;
					removed.Add(item.Id);
				}
				else
				{
					skipped.Add(item.Id);
				}
			}
			catch (Exception ex)
			{
				errors.Add(item.Id + " 删除失败：" + ex.Message);
			}
		}

		return new CleanupResult(freed, removedFiles, removed, skipped, errors);
	}

	/// <summary>安全校验：路径必须位于 <paramref name="dataRoot"/> 之内，且任一路径段都不是受保护目录名。</summary>
	public static bool IsSafeTarget(string? path, string? dataRoot)
	{
		if (string.IsNullOrWhiteSpace(path) || string.IsNullOrWhiteSpace(dataRoot))
		{
			return false;
		}

		string full;
		string root;
		try
		{
			full = Path.GetFullPath(path);
			root = Path.GetFullPath(dataRoot);
		}
		catch
		{
			return false;
		}

		if (!full.StartsWith(root.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
		{
			return false;
		}

		foreach (string segment in full.Split(new[] { Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar }, StringSplitOptions.RemoveEmptyEntries))
		{
			if (ForbiddenSegments.Any(f => string.Equals(f, segment, StringComparison.OrdinalIgnoreCase)))
			{
				return false;
			}
		}

		return true;
	}

	private static CleanupCategory Category(string key, string label, params string[] paths)
	{
		long bytes = 0;
		int files = 0;
		foreach (string path in paths)
		{
			if (string.IsNullOrWhiteSpace(path) || !Directory.Exists(path))
			{
				continue;
			}
			try
			{
				foreach (string file in Directory.EnumerateFiles(path, "*", SearchOption.AllDirectories))
				{
					try
					{
						bytes += new FileInfo(file).Length;
						files++;
					}
					catch
					{
					}
				}
			}
			catch
			{
			}
		}

		return new CleanupCategory(key, label, bytes, files);
	}

	private static IEnumerable<CleanupItem> UiItems(string uiRoot, string currentKey)
	{
		if (!Directory.Exists(uiRoot))
		{
			yield break;
		}

		List<DirectoryInfo> dirs;
		try
		{
			dirs = Directory.GetDirectories(uiRoot).Select(d => new DirectoryInfo(d)).ToList();
		}
		catch
		{
			yield break;
		}

		// 当前版本永远保留；其余按最后写入时间倒序，第 1 个视为「上一版」保留，其余可清理。
		List<DirectoryInfo> others = dirs
			.Where(d => !string.Equals(d.Name, currentKey, StringComparison.OrdinalIgnoreCase))
			.OrderByDescending(d => d.LastWriteTimeUtc)
			.ToList();

		int keptPrevious = 0;
		foreach (DirectoryInfo dir in others)
		{
			if (dir.Name.StartsWith(".tmp-", StringComparison.OrdinalIgnoreCase))
			{
				// 解包中断留下的临时目录：不算「上一版」，直接可清。
				yield return MakeItem(CatUi, dir, "解包临时目录（中断残留）");
				continue;
			}
			if (keptPrevious < UiVersionsToKeep - 1)
			{
				keptPrevious++;
				continue;
			}
			yield return MakeItem(CatUi, dir, "旧 UI 版本（保留当前与上一版）");
		}
	}

	private static IEnumerable<CleanupItem> UpdatesItems(string updatesRoot)
	{
		if (!Directory.Exists(updatesRoot))
		{
			yield break;
		}

		List<FileInfo> files;
		try
		{
			files = Directory.GetFiles(updatesRoot, "*", SearchOption.TopDirectoryOnly)
				.Select(f => new FileInfo(f))
				.Where(f => f.Name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)
					|| f.Name.EndsWith(".zip", StringComparison.OrdinalIgnoreCase)
					|| f.Name.EndsWith(".msi", StringComparison.OrdinalIgnoreCase))
				.OrderByDescending(f => f.LastWriteTimeUtc)
				.ToList();
		}
		catch
		{
			yield break;
		}

		foreach (FileInfo file in files.Skip(UpdatesToKeep))
		{
			yield return MakeItem(CatUpdates, file, "旧更新安装包（保留最新 1 个以便回滚）");
		}
	}

	private static IEnumerable<CleanupItem> InstallTempItems(string runtimesRoot)
	{
		if (!Directory.Exists(runtimesRoot))
		{
			yield break;
		}

		List<DirectoryInfo> dirs;
		try
		{
			dirs = Directory.GetDirectories(runtimesRoot)
				.Select(d => new DirectoryInfo(d))
				.Where(d => d.Name.StartsWith(".install-", StringComparison.OrdinalIgnoreCase))
				.ToList();
		}
		catch
		{
			yield break;
		}

		foreach (DirectoryInfo dir in dirs)
		{
			yield return MakeItem(CatRuntimes, dir, "Java 安装临时目录（.install-*）");
		}
	}

	private static IEnumerable<CleanupItem> CacheItems(string contentIcons, string translationCache)
	{
		foreach (string dir in new[] { contentIcons, translationCache })
		{
			if (string.IsNullOrWhiteSpace(dir) || !Directory.Exists(dir))
			{
				continue;
			}
			DirectoryInfo info = new DirectoryInfo(dir);
			yield return MakeItem(CatCache, info, "缓存可重建（图标/翻译）");
		}
	}

	private static IEnumerable<CleanupItem> LogItems(string logsRoot, DateTimeOffset now)
	{
		if (!Directory.Exists(logsRoot))
		{
			yield break;
		}

		string current = LauncherLog.GetCurrentLogFile();
		DateTimeOffset cutoff = now.AddDays(-LogRetentionDays);
		List<FileInfo> files;
		try
		{
			files = Directory.GetFiles(logsRoot, "launcher-*.log", SearchOption.TopDirectoryOnly)
				.Select(f => new FileInfo(f))
				.Where(f => string.IsNullOrWhiteSpace(current)
					|| !string.Equals(f.FullName, current, StringComparison.OrdinalIgnoreCase))
				.Where(f => f.LastWriteTimeUtc < cutoff.UtcDateTime)
				.OrderBy(f => f.LastWriteTimeUtc)
				.ToList();
		}
		catch
		{
			yield break;
		}

		foreach (FileInfo file in files)
		{
			yield return MakeItem(CatLogs, file, "过期日志（>" + LogRetentionDays + " 天）");
		}
	}

	private static CleanupItem MakeItem(string category, FileSystemInfo info, string reason)
	{
		long bytes = 0;
		int files = 0;
		if (info is DirectoryInfo dir)
		{
			try
			{
				foreach (FileInfo child in dir.EnumerateFiles("*", SearchOption.AllDirectories))
				{
					try
					{
						bytes += child.Length;
						files++;
					}
					catch
					{
					}
				}
			}
			catch
			{
			}
		}
		else if (info is FileInfo single)
		{
			try
			{
				bytes = single.Length;
				files = 1;
			}
			catch
			{
			}
		}

		return new CleanupItem(category + ":" + info.Name, category, info.FullName, reason, bytes, files);
	}
}
