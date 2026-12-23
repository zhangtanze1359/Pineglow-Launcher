using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// v1.6.4 堆积清理（t70）：UI 版本保留当前 + 至多 1 个上一版、更新包只留最新 1 个、
/// `.install-*` 临时目录可清、过期日志可清；预览只列启动器自有产物，
/// 绝不触碰 `.minecraft` / saves / mods / resourcepacks / backups。
/// </summary>
public sealed class StorageCleanupTests : IDisposable
{
	private readonly string _root = Path.Combine(Path.GetTempPath(), "pg-cleanup-" + Guid.NewGuid().ToString("N")[..8]);

	public StorageCleanupTests() => Directory.CreateDirectory(_root);

	public void Dispose()
	{
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	private string Make(string relative, int files = 1, int bytes = 64, DateTime? writtenAt = null)
	{
		string dir = Path.Combine(_root, relative.Replace('/', Path.DirectorySeparatorChar));
		Directory.CreateDirectory(dir);
		for (int i = 0; i < files; i++)
		{
			string file = Path.Combine(dir, "f" + i + ".bin");
			File.WriteAllBytes(file, new byte[bytes]);
			if (writtenAt.HasValue) File.SetLastWriteTimeUtc(file, writtenAt.Value);
		}
		if (writtenAt.HasValue) Directory.SetLastWriteTimeUtc(dir, writtenAt.Value);
		return dir;
	}

	private string MakeFile(string relative, int bytes = 1024, DateTime? writtenAt = null)
	{
		string file = Path.Combine(_root, relative.Replace('/', Path.DirectorySeparatorChar));
		Directory.CreateDirectory(Path.GetDirectoryName(file)!);
		File.WriteAllBytes(file, new byte[bytes]);
		if (writtenAt.HasValue) File.SetLastWriteTimeUtc(file, writtenAt.Value);
		return file;
	}

	// ① UI 版本：当前 + 至多 1 个上一版保留，其余进预览
	[Fact]
	public void UiVersions_KeepCurrentAndOnePrevious_OthersPreviewed()
	{
		Make("UI/current-key", 2);
		Make("UI/v1-older-a", 2, writtenAt: new DateTime(2026, 12, 20, 0, 0, 0, DateTimeKind.Utc));
		Make("UI/v1-older-b", 2, writtenAt: new DateTime(2026, 12, 18, 0, 0, 0, DateTimeKind.Utc));
		Make("UI/v1-older-c", 2, writtenAt: new DateTime(2026, 12, 16, 0, 0, 0, DateTimeKind.Utc));
		Make("UI/.tmp-broken-123", 1);

		CleanupReport report = StorageCleanupService.Build("current-key", _root);

		// 非当前目录 4 个：最新那个视为「上一版」保留，其余进预览
		// 非当前目录 4 个（3 个旧版本 + 1 个 .tmp）：保留最近 1 个作「上一版」→ 预览 3 项
		Assert.Equal(3, report.Items.Where(i => i.Category == StorageCleanupService.CatUi).Count());
		Assert.DoesNotContain(report.Items, i => i.Id.Contains("current-key"));
		Assert.False(report.Items.Any(i => i.Id.Contains("v1-older-a")), "最近的上一版必须保留");
		Assert.Contains(report.Items, i => i.Id.Contains("v1-older-b"));
		Assert.Contains(report.Items, i => i.Id.Contains("v1-older-c"));
		Assert.Contains(report.Items, i => i.Id.Contains(".tmp-broken-123"));
		// 目录本身此刻都还在（预览不删）
		Assert.True(Directory.Exists(Path.Combine(_root, "UI", "v1-older-b")));

		// 执行后：当前与上一版仍在，其余消失
		CleanupResult result = StorageCleanupService.Execute(report.Items.Select(i => i.Id), "current-key", _root);
		Assert.True(result.Errors.Count == 0);
		Assert.True(Directory.Exists(Path.Combine(_root, "UI", "current-key")));
		Assert.True(Directory.Exists(Path.Combine(_root, "UI", "v1-older-a")));
		Assert.False(Directory.Exists(Path.Combine(_root, "UI", "v1-older-b")));
		Assert.False(Directory.Exists(Path.Combine(_root, "UI", "v1-older-c")));
		Assert.False(Directory.Exists(Path.Combine(_root, "UI", ".tmp-broken-123")));
		Assert.True(result.FreedBytes > 0);
	}

	// ② 更新包：只保留最新 1 个
	[Fact]
	public void UpdatePackages_KeepNewestOne_OthersPreviewed()
	{
		MakeFile("updates/Pineglow-Launcher-1.6.2-win-x64.exe", 4096, new DateTime(2026, 12, 20, 0, 0, 0, DateTimeKind.Utc));
		MakeFile("updates/Pineglow-Launcher-1.6.3-win-x64.exe", 4096, new DateTime(2026, 12, 21, 0, 0, 0, DateTimeKind.Utc));
		MakeFile("updates/Pineglow-Launcher-1.6.4-win-x64.exe", 4096, new DateTime(2026, 12, 22, 0, 0, 0, DateTimeKind.Utc));

		CleanupReport report = StorageCleanupService.Build("current-key", _root);

		Assert.Equal(2, report.Items.Where(i => i.Category == StorageCleanupService.CatUpdates).Count());
		Assert.False(report.Items.Any(i => i.Id.Contains("1.6.4-win-x64")), "最新包必须保留以便回滚");

		CleanupResult result = StorageCleanupService.Execute(report.Items.Select(i => i.Id), "current-key", _root);
		Assert.True(File.Exists(Path.Combine(_root, "updates", "Pineglow-Launcher-1.6.4-win-x64.exe")));
		Assert.False(File.Exists(Path.Combine(_root, "updates", "Pineglow-Launcher-1.6.2-win-x64.exe")));
		Assert.False(File.Exists(Path.Combine(_root, "updates", "Pineglow-Launcher-1.6.3-win-x64.exe")));
		Assert.True(result.FreedBytes >= 8192);
	}

	// ③ Java 安装临时目录（.install-*）可清；非临时目录不动
	[Fact]
	public void InstallTempDirectories_ArePreviewedAndRemoved_RealRuntimeKept()
	{
		Make("runtimes/.install-abc123", 2, 128);
		Make("runtimes/.install-def456", 1, 128);
		Make("runtimes/java-17-windows-x64/bin", 3, 128);

		CleanupReport report = StorageCleanupService.Build("current-key", _root);
		List<CleanupItem> installs = report.Items.Where(i => i.Category == StorageCleanupService.CatRuntimes).ToList();
		Assert.Equal(2, installs.Count);
		Assert.All(installs, i => Assert.Contains(".install-", i.Id));

		CleanupResult result = StorageCleanupService.Execute(installs.Select(i => i.Id), "current-key", _root);
		Assert.False(Directory.Exists(Path.Combine(_root, "runtimes", ".install-abc123")));
		Assert.False(Directory.Exists(Path.Combine(_root, "runtimes", ".install-def456")));
		Assert.True(Directory.Exists(Path.Combine(_root, "runtimes", "java-17-windows-x64")), "已装好的运行时不能被清");
		Assert.True(result.RemovedFiles >= 2);
	}

	// ④ 安全边界：用户游戏数据绝不出现在预览、也不能被删
	[Fact]
	public void UserGameData_IsNeverPreviewedNorDeleted()
	{
		MakeFile(".minecraft/saves/world/level.dat", 512);
		MakeFile(".minecraft/mods/sodium.jar", 512);
		MakeFile("saves/world/level.dat", 256);
		MakeFile("resourcepacks/pack.zip", 256);
		MakeFile("backups/instance-2026.zip", 256);
		Make("UI/old-ui", 1, writtenAt: new DateTime(2026, 12, 20, 0, 0, 0, DateTimeKind.Utc));
		Make("UI/old-ui-2", 1, writtenAt: new DateTime(2026, 11, 20, 0, 0, 0, DateTimeKind.Utc));

		CleanupReport report = StorageCleanupService.Build("current-key", _root);

		foreach (string forbidden in StorageCleanupService.ForbiddenSegments)
		{
			Assert.DoesNotContain(report.Items, i => i.Path.Replace('\\', '/').Contains("/" + forbidden + "/", StringComparison.OrdinalIgnoreCase));
		}
		Assert.Single(report.Items, i => i.Category == StorageCleanupService.CatUi && i.Id.Contains("old-ui-2"));

		// 即便伪造一个指向用户数据的 id，执行也会被安全校验拒绝
		CleanupResult forged = StorageCleanupService.Execute(new[] { "ui:.." }, "current-key", _root);
		Assert.Empty(forged.Removed);

		Assert.False(StorageCleanupService.IsSafeTarget(Path.Combine(_root, ".minecraft", "saves", "world"), _root));
		Assert.False(StorageCleanupService.IsSafeTarget(Path.Combine(_root, "saves"), _root));
		Assert.True(StorageCleanupService.IsSafeTarget(Path.Combine(_root, "UI", "old-ui-2"), _root));

		// 执行 true 的清理后用户数据仍在
		StorageCleanupService.Execute(report.Items.Select(i => i.Id), "current-key", _root);
		Assert.True(File.Exists(Path.Combine(_root, ".minecraft", "saves", "world", "level.dat")));
		Assert.True(File.Exists(Path.Combine(_root, "backups", "instance-2026.zip")));
		Assert.True(File.Exists(Path.Combine(_root, "resourcepacks", "pack.zip")));
	}

	// ⑤ 只删传入的 id（预览 → 用户确认的闭环，不会连带删别的）
	[Fact]
	public void Execute_OnlyRemovesSelectedItems()
	{
		Make("UI/old-1", 1);
		Make("UI/old-2", 1, writtenAt: new DateTime(2026, 12, 1, 0, 0, 0, DateTimeKind.Utc));
		Make("UI/old-3", 1, writtenAt: new DateTime(2026, 11, 1, 0, 0, 0, DateTimeKind.Utc));
		MakeFile("updates/Pineglow-Launcher-1.0.0-win-x64.exe", 2048, new DateTime(2026, 12, 1, 0, 0, 0, DateTimeKind.Utc));
		MakeFile("updates/Pineglow-Launcher-1.6.4-win-x64.exe", 2048, new DateTime(2026, 12, 22, 0, 0, 0, DateTimeKind.Utc));

		CleanupReport report = StorageCleanupService.Build("current-key", _root);
		CleanupItem selected = report.Items.First(i => i.Category == StorageCleanupService.CatUpdates);
		int before = report.Items.Count;

		CleanupResult result = StorageCleanupService.Execute(new[] { selected.Id }, "current-key", _root);

		Assert.Single(result.Removed);
		Assert.Equal(selected.Id, result.Removed[0]);
		// 其余可清理项仍在（不静默清零）
		Assert.True(Directory.Exists(Path.Combine(_root, "UI", "old-3")));
		Assert.True(before > 1);
	}

	// ⑥ 过期日志（>7 天）可清，当前/新日志保留
	[Fact]
	public void OldLogs_ArePreviewed_RecentLogKept()
	{
		DateTime now = new DateTime(2026, 12, 23, 10, 0, 0, DateTimeKind.Utc);
		MakeFile("logs/launcher-20261101.log", 512, now.AddDays(-30));
		MakeFile("logs/launcher-20261201.log", 512, now.AddDays(-20));
		MakeFile("logs/launcher-20261222.log", 512, now.AddDays(-1));

		CleanupReport report = StorageCleanupService.Build("current-key", _root, new DateTimeOffset(now));

		List<CleanupItem> logs = report.Items.Where(i => i.Category == StorageCleanupService.CatLogs).ToList();
		Assert.Equal(2, logs.Count);
		Assert.All(logs, i => Assert.Contains("launcher-", i.Id));
		Assert.DoesNotContain(logs, i => i.Id.Contains("launcher-20261222.log"));

		StorageCleanupService.Execute(logs.Select(i => i.Id), "current-key", _root, new DateTimeOffset(now));
		Assert.True(File.Exists(Path.Combine(_root, "logs", "launcher-20261222.log")));
		Assert.False(File.Exists(Path.Combine(_root, "logs", "launcher-20261101.log")));
	}
}
