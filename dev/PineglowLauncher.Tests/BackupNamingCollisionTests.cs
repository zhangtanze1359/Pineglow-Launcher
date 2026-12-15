using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-101：同秒连建备份不可互相覆盖。保留 `{存档}-yyyyMMdd-HHmmss` 原前缀，
/// 冲突时追加 -2/-3… 序号；并发也全部落盘且不残留 .partial。
/// </summary>
public sealed class BackupNamingCollisionTests : IDisposable
{
	private readonly string _root = Path.Combine(Path.GetTempPath(), "pg-bakname-" + Guid.NewGuid().ToString("N").Substring(0, 8));

	public BackupNamingCollisionTests() => Directory.CreateDirectory(_root);

	public void Dispose()
	{
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	private (string GameDir, GameInstance Instance, SaveInfo Save) PrepareSave(string marker)
	{
		string gameDir = Path.Combine(_root, "game-" + Guid.NewGuid().ToString("N").Substring(0, 6));
		string saveDir = Path.Combine(gameDir, "saves", "World");
		Directory.CreateDirectory(saveDir);
		File.WriteAllText(Path.Combine(saveDir, "level.dat"), marker);
		var instance = new GameInstance { Id = "inst-1", Name = "备份测试", GameDirectory = gameDir };
		var save = new SaveInfo { FolderName = "World", FullPath = saveDir };
		return (gameDir, instance, save);
	}

	[Fact]
	public void CreateBackup_FiveInSameSecond_AllDistinctWithSequenceSuffix_AndPrefixPreserved()
	{
		var (gameDir, instance, save) = PrepareSave("world-v1");
		var svc = new SaveBackupService(gameDir)
		{
			NowProviderForTest = () => new DateTime(2026, 12, 14, 12, 0, 0)
		};

		var paths = new List<string>();
		for (int i = 0; i < 5; i++) paths.Add(svc.CreateBackup(instance, save));

		string[] names = paths.Select(Path.GetFileName).OrderBy(x => x).ToArray();
		Assert.Equal(new[]
		{
			"World-20261214-120000-2.zip",
			"World-20261214-120000-3.zip",
			"World-20261214-120000-4.zip",
			"World-20261214-120000-5.zip",
			"World-20261214-120000.zip"
		}, names);
		Assert.All(paths, p => Assert.True(File.Exists(p), "备份文件丢失：" + p));
		Assert.Equal(5, paths.Distinct(StringComparer.OrdinalIgnoreCase).Count());

		string backupsDir = Path.GetDirectoryName(paths[0])!;
		Assert.Empty(Directory.EnumerateFiles(backupsDir, "*.partial", SearchOption.AllDirectories));

		var listed = svc.GetBackups(instance);
		Assert.Equal(5, listed.Count);
		Assert.All(listed, b => Assert.StartsWith("World-20261214-120000", b.FileName));
		Assert.All(listed, b => Assert.Equal("World", b.GroupName));

		// 第一份内容未被后续覆盖，且每份都是可读 zip
		foreach (string path in paths)
		{
			using ZipArchive zip = ZipFile.OpenRead(path);
			Assert.Contains(zip.Entries, e => e.FullName.EndsWith("level.dat", StringComparison.OrdinalIgnoreCase));
		}
		using (ZipArchive first = ZipFile.OpenRead(paths[0]))
		{
			ZipArchiveEntry entry = first.Entries.First(e => e.FullName.EndsWith("level.dat", StringComparison.OrdinalIgnoreCase));
			using StreamReader reader = new StreamReader(entry.Open());
			Assert.Equal("world-v1", reader.ReadToEnd());
		}
	}

	[Fact]
	public async Task CreateBackup_ConcurrentFiveInSameSecond_AllUniqueAndNoPartialLeftovers()
	{
		var (gameDir, instance, save) = PrepareSave("concurrent");
		var svc = new SaveBackupService(gameDir)
		{
			NowProviderForTest = () => new DateTime(2026, 12, 14, 12, 0, 0)
		};

		string[] paths = await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => Task.Run(() => svc.CreateBackup(instance, save))));

		Assert.Equal(5, paths.Distinct(StringComparer.OrdinalIgnoreCase).Count());
		var regex = new Regex(@"^World-20261214-120000(-\d+)?\.zip$");
		foreach (string path in paths)
		{
			Assert.True(File.Exists(path), "并发备份丢失：" + path);
			Assert.Matches(regex, Path.GetFileName(path));
			using ZipArchive zip = ZipFile.OpenRead(path);
			Assert.NotEmpty(zip.Entries);
		}
		Assert.Equal(5, svc.GetBackups(instance).Count);
		Assert.Empty(Directory.EnumerateFiles(Path.GetDirectoryName(paths[0])!, "*.partial", SearchOption.AllDirectories));
	}

	[Fact]
	public void CreateBackup_NextSecond_StartsFreshOriginalName_ThenSuffixesAgain()
	{
		var (gameDir, instance, save) = PrepareSave("clock");
		DateTime now = new DateTime(2026, 12, 14, 12, 0, 0);
		var svc = new SaveBackupService(gameDir) { NowProviderForTest = () => now };

		string a = svc.CreateBackup(instance, save);
		string b = svc.CreateBackup(instance, save);
		now = now.AddSeconds(1);
		string c = svc.CreateBackup(instance, save);
		string d = svc.CreateBackup(instance, save);

		Assert.Equal("World-20261214-120000.zip", Path.GetFileName(a));
		Assert.Equal("World-20261214-120000-2.zip", Path.GetFileName(b));
		Assert.Equal("World-20261214-120001.zip", Path.GetFileName(c));
		Assert.Equal("World-20261214-120001-2.zip", Path.GetFileName(d));
		Assert.Equal(4, svc.GetBackups(instance).Count);
	}

	[Fact]
	public void CreateBackup_ExistingLegacyFile_IsNeverOverwritten()
	{
		var (gameDir, instance, save) = PrepareSave("legacy");
		var svc = new SaveBackupService(gameDir)
		{
			NowProviderForTest = () => new DateTime(2026, 12, 14, 12, 0, 0)
		};
		string first = svc.CreateBackup(instance, save);
		byte[] originalBytes = File.ReadAllBytes(first);
		DateTime originalWrite = File.GetLastWriteTimeUtc(first);

		string second = svc.CreateBackup(instance, save);
		Assert.NotEqual(first, second);
		Assert.Equal("World-20261214-120000-2.zip", Path.GetFileName(second));
		Assert.Equal(originalBytes, File.ReadAllBytes(first));
		Assert.Equal(originalWrite, File.GetLastWriteTimeUtc(first));
	}
}
