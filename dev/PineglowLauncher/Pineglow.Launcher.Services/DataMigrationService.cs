using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 一次性数据目录品牌迁移（v1.6.4 / Issue #7 #8）。
/// 旧根 <c>%APPDATA%\MCMiniLauncher</c> 只复制、绝不删除；新根 <c>%APPDATA%\PineglowLauncher</c>
/// 只有全部类目成功才写 <c>.migrated-from-mcmini.json</c>，因此中断后下次启动会继续补齐，
/// 不会留下“看起来已迁移”的半成品标记。
/// </summary>
public static class DataMigrationService
{
	private const int DefaultLogRetentionDays = 7;

	public static DataMigrationReport MigrateOnStartup()
	{
		try
		{
			return Migrate(
				PlatformPaths.GetLegacyConfigDirectory(),
				PlatformPaths.GetConfigDirectory(),
				DateTimeOffset.Now,
				DefaultLogRetentionDays);
		}
		catch (Exception ex)
		{
			// 迁移失败不阻断启动；只记录异常类型与路径，不记录任何凭据内容。
			DataMigrationReport errorReport = new(
				SafePath(PlatformPaths.GetLegacyConfigDirectory),
				SafePath(PlatformPaths.GetConfigDirectory));
			return errorReport.Fail("迁移入口异常：" + ex.GetType().Name);
		}
	}

	private static string SafePath(Func<string> factory)
	{
		try { return factory(); } catch { return string.Empty; }
	}

	/// <summary>测试与真机隔离根共用的可注入入口。</summary>
	public static DataMigrationReport Migrate(
		string sourceRoot,
		string targetRoot,
		DateTimeOffset now,
		int logRetentionDays = DefaultLogRetentionDays,
		string? failCategoryForTest = null)
	{
		DataMigrationReport report = new(sourceRoot, targetRoot);
		string marker = Path.Combine(targetRoot, ".migrated-from-mcmini.json");

		if (File.Exists(marker))
		{
			return report.Skipped("marker-exists");
		}
		if (!Directory.Exists(sourceRoot))
		{
			return report.Skipped("legacy-absent");
		}
		if (string.Equals(Path.GetFullPath(sourceRoot), Path.GetFullPath(targetRoot), StringComparison.OrdinalIgnoreCase))
		{
			return report.Skipped("same-root");
		}

		try
		{
			Directory.CreateDirectory(targetRoot);
		DateTimeOffset cutoff = now.AddDays(-Math.Max(1, logRetentionDays));
			CopyFileCategory(report, "config.json", sourceRoot, targetRoot, Path.Combine(sourceRoot, "config.json"), Path.Combine(targetRoot, "config.json"), failCategoryForTest);
			CopyFileCategory(report, "credentials", sourceRoot, targetRoot, Path.Combine(sourceRoot, "secrets.json"), Path.Combine(targetRoot, "secrets.json"), failCategoryForTest);
			CopyDirectoryCategory(report, "logs", Path.Combine(sourceRoot, "logs"), Path.Combine(targetRoot, "logs"), cutoff, failCategoryForTest);
			foreach (string directory in new[] { "UI", "runtimes", "updates", "cache" })
			{
				CopyDirectoryCategory(report, directory, Path.Combine(sourceRoot, directory), Path.Combine(targetRoot, directory), null, failCategoryForTest);
			}

			if (report.Categories.Any(c => !c.Success))
			{
				return report.Fail("部分类目复制失败；未写迁移标记，旧目录保持可用，下次启动会重试。");
			}

			MigrationMarker payload = new()
			{
				Source = sourceRoot,
				Target = targetRoot,
				MigratedAt = now.ToString("O", CultureInfo.InvariantCulture),
				LogRetentionDays = logRetentionDays,
				FilesCopied = report.FilesCopied,
				Categories = report.Categories.ToDictionary(c => c.Name, c => new MarkerCategory { Exists = c.Exists, FilesCopied = c.FilesCopied, FilesSkipped = c.FilesSkipped })
			};
			WriteMarkerAtomic(marker, payload);
			report.Migrated = true;
			return report;
		}
		catch (Exception ex)
		{
			return report.Fail("迁移中断（" + ex.GetType().Name + "）；旧目录保持可用，未写迁移标记。");
		}
	}

	private static void CopyFileCategory(DataMigrationReport report, string name, string sourceRoot, string targetRoot, string sourceFile, string targetFile, string? failCategory)
	{
		CategoryResult result = new(name) { Exists = File.Exists(sourceFile) };
		report.Categories.Add(result);
		if (!result.Exists)
		{
			return;
		}
		if (string.Equals(name, failCategory, StringComparison.OrdinalIgnoreCase))
		{
			result.Error = "模拟失败";
			return;
		}
		try
		{
			if (File.Exists(targetFile))
			{
				result.FilesSkipped = 1;
				return;
			}
			CopyFileAtomic(sourceFile, targetFile);
			result.FilesCopied = 1;
		}
		catch (Exception ex)
		{
			result.Error = ex.GetType().Name;
		}
	}

	private static void CopyDirectoryCategory(DataMigrationReport report, string name, string sourceDir, string targetDir, DateTimeOffset? fileCutoff, string? failCategory)
	{
		CategoryResult result = new(name) { Exists = Directory.Exists(sourceDir) };
		report.Categories.Add(result);
		if (!result.Exists)
		{
			return;
		}
		if (string.Equals(name, failCategory, StringComparison.OrdinalIgnoreCase))
		{
			result.Error = "模拟失败";
			return;
		}
		try
		{
			CopyDirectory(sourceDir, targetDir, fileCutoff, result);
		}
		catch (Exception ex)
		{
			result.Error = ex.GetType().Name;
		}
	}

	private static void CopyDirectory(string sourceDir, string targetDir, DateTimeOffset? fileCutoff, CategoryResult result)
	{
		Directory.CreateDirectory(targetDir);
		foreach (string directory in Directory.EnumerateDirectories(sourceDir))
		{
			DirectoryInfo info = new(directory);
			if ((info.Attributes & FileAttributes.ReparsePoint) != 0)
			{
				result.FilesSkipped++;
				continue;
			}
			CopyDirectory(directory, Path.Combine(targetDir, Path.GetFileName(directory)), fileCutoff, result);
		}
		foreach (string file in Directory.EnumerateFiles(sourceDir))
		{
			try
			{
				if (fileCutoff.HasValue && File.GetLastWriteTimeUtc(file) < fileCutoff.Value.UtcDateTime)
				{
					result.FilesSkipped++;
					continue;
				}
				string target = Path.Combine(targetDir, Path.GetFileName(file));
				if (File.Exists(target))
				{
					result.FilesSkipped++;
					continue;
				}
				CopyFileAtomic(file, target);
				result.FilesCopied++;
			}
			catch (Exception ex)
			{
				result.Error = result.Error ?? ex.GetType().Name;
			}
		}
	}

	private static void CopyFileAtomic(string source, string target)
	{
		Directory.CreateDirectory(Path.GetDirectoryName(target)!);
		string temp = target + ".migrating-" + Guid.NewGuid().ToString("N");
		try
		{
			File.Copy(source, temp, overwrite: true);
			File.Move(temp, target, overwrite: false);
		}
		finally
		{
			try { if (File.Exists(temp)) File.Delete(temp); } catch { }
		}
	}

	private static void WriteMarkerAtomic(string marker, MigrationMarker payload)
	{
		string json = JsonSerializer.Serialize(payload, new JsonSerializerOptions { WriteIndented = true });
		string temp = marker + ".tmp-" + Guid.NewGuid().ToString("N");
		Directory.CreateDirectory(Path.GetDirectoryName(marker)!);
		try
		{
			File.WriteAllText(temp, json);
			File.Move(temp, marker, overwrite: false);
		}
		finally
		{
			try { if (File.Exists(temp)) File.Delete(temp); } catch { }
		}
	}

	public sealed class DataMigrationReport
	{
		public DataMigrationReport(string source, string target)
		{
			Source = source;
			Target = target;
		}

		public string Source { get; }
		public string Target { get; }
		public bool Migrated { get; internal set; }
		public bool IsSkipped { get; internal set; }
		public string? SkipReason { get; internal set; }
		public string? Error { get; internal set; }
		public List<CategoryResult> Categories { get; } = new();
		public int FilesCopied => Categories.Sum(c => c.FilesCopied);
		public int FilesSkipped => Categories.Sum(c => c.FilesSkipped);

		internal DataMigrationReport Skipped(string reason)
		{
			IsSkipped = true;
			SkipReason = reason;
			return this;
		}

		internal static DataMigrationReport Failed(string error)
		{
			DataMigrationReport r = new(string.Empty, string.Empty) { Error = error };
			return r;
		}

		internal DataMigrationReport Fail(string error)
		{
			Error = error;
			return this;
		}
	}

	public sealed class CategoryResult
	{
		public CategoryResult(string name) => Name = name;
		public string Name { get; }
		public bool Exists { get; internal set; }
		public int FilesCopied { get; internal set; }
		public int FilesSkipped { get; internal set; }
		public string? Error { get; internal set; }
		public bool Success => Error == null;
	}

	private sealed class MigrationMarker
	{
		public string Source { get; set; } = string.Empty;
		public string Target { get; set; } = string.Empty;
		public string MigratedAt { get; set; } = string.Empty;
		public int LogRetentionDays { get; set; }
		public int FilesCopied { get; set; }
		public Dictionary<string, MarkerCategory> Categories { get; set; } = new();
	}

	private sealed class MarkerCategory
	{
		public bool Exists { get; set; }
		public int FilesCopied { get; set; }
		public int FilesSkipped { get; set; }
	}
}
