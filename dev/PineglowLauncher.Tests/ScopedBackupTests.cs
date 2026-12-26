using System;
using System.IO;
using Xunit;
using Pineglow.Launcher.Services;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// W2-3 补口回归：定向备份只碰指定路径，回滚只写不删。
/// 真机缺口背景：整份实例快照对真实实例（700MB/数千文件）会顶满 512MB 上限被跳过。
/// </summary>
public class ScopedBackupTests : IDisposable
{
	private readonly string _root = Path.Combine(Path.GetTempPath(), "pineglow-sb-" + Guid.NewGuid().ToString("N"));

	public ScopedBackupTests() => Directory.CreateDirectory(_root);

	public void Dispose()
	{
		try { Directory.Delete(_root, true); } catch { }
	}

	private static void Write(string path, string text)
	{
		Directory.CreateDirectory(Path.GetDirectoryName(path)!);
		File.WriteAllText(path, text);
	}

	[Fact]
	public void CreateCopiesOnlyScopedPaths_AndLeavesOtherFilesUntouchedByRestore()
	{
		string game = Path.Combine(_root, "game");
		Directory.CreateDirectory(game);
		Write(Path.Combine(game, "versions", "fabric-loader-0.20.1-1.20.4", "fabric-loader-0.20.1-1.20.4.json"), "{\"id\":\"fabric-loader-0.20.1-1.20.4\"}");
		Write(Path.Combine(game, "launcher_profiles.json"), "{\"profiles\":{}}");
		// 大块无关内容（不该被备份，也不该被回滚影响）
		Write(Path.Combine(game, "assets", "objects", "aa", "big.bin"), new string('x', 4096));
		Write(Path.Combine(game, "saves", "world", "level.dat"), "save-data");

		string backupRoot = Path.Combine(_root, "scoped");
		(string id, ScopedBackup.ScopeManifest manifest) = ScopedBackup.Create(game, backupRoot, "loader-1", new[] { "versions", "launcher_profiles.json" }, DateTimeOffset.UtcNow);

		Assert.Equal("loader-1", id);
		Assert.Equal(2, manifest.FileCount);
		Assert.False(Directory.Exists(Path.Combine(backupRoot, id, "files", "assets")), "assets 不在备份范围");
		Assert.False(Directory.Exists(Path.Combine(backupRoot, id, "files", "saves")), "saves 不在备份范围");

		// 装坏：profile json 被改坏、saves 也被改（saves 不该被回滚覆盖）
		Write(Path.Combine(game, "versions", "fabric-loader-0.20.1-1.20.4", "fabric-loader-0.20.1-1.20.4.json"), "{\"broken\":true}");
		Write(Path.Combine(game, "saves", "world", "level.dat"), "save-data-after-install");

		int restored = ScopedBackup.Restore(backupRoot, id, game);
		Assert.Equal(2, restored);
		Assert.Contains("fabric-loader-0.20.1-1.20.4", File.ReadAllText(Path.Combine(game, "versions", "fabric-loader-0.20.1-1.20.4", "fabric-loader-0.20.1-1.20.4.json")));
		// 关键：不在备份范围的文件既没被覆盖也没被删除
		Assert.Equal("save-data-after-install", File.ReadAllText(Path.Combine(game, "saves", "world", "level.dat")));
		Assert.True(File.Exists(Path.Combine(game, "assets", "objects", "aa", "big.bin")));
	}

	[Fact]
	public void CreateSkipsMissingPaths_ButStillReportsScope()
	{
		string game = Path.Combine(_root, "game2");
		Directory.CreateDirectory(game);
		Write(Path.Combine(game, "versions", "1.20.4", "1.20.4.json"), "{}");
		// launcher_profiles.json 首次安装前可能不存在：不得因此抛异常
		(string id, ScopedBackup.ScopeManifest manifest) = ScopedBackup.Create(game, Path.Combine(_root, "scoped2"), "loader-2", new[] { "versions", "launcher_profiles.json" }, DateTimeOffset.UtcNow);
		Assert.Equal(1, manifest.FileCount);
		Assert.Contains("launcher_profiles.json", manifest.Paths);

		Assert.Throws<DirectoryNotFoundException>(() => ScopedBackup.Restore(Path.Combine(_root, "scoped2"), "nope", game));
	}
}
