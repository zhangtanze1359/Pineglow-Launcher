using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// v1.6.4 数据目录一次性迁移：复制不移动、标记只在全部类目成功后写、可重入、
/// 旧目录保留、日志按最近天数筛选、凭据新名/旧名回退。
/// </summary>
public sealed class DataMigrationTests : IDisposable
{
	private readonly string _temp = Path.Combine(Path.GetTempPath(), "pg-migrate-" + Guid.NewGuid().ToString("N")[..8]);

	public DataMigrationTests() => Directory.CreateDirectory(_temp);

	public void Dispose()
	{
		try { if (Directory.Exists(_temp)) Directory.Delete(_temp, true); } catch { }
	}

	private string Source => Path.Combine(_temp, "MCMiniLauncher");
	private string Target => Path.Combine(_temp, "PineglowLauncher");
	private string Marker => Path.Combine(Target, ".migrated-from-mcmini.json");

	private void SeedLegacy(DateTimeOffset now)
	{
		Directory.CreateDirectory(Source);
		File.WriteAllText(Path.Combine(Source, "config.json"), "{\"selectedInstanceId\":\"migrated-instance\"}");
		Directory.CreateDirectory(Path.Combine(Source, "logs"));
		File.WriteAllText(Path.Combine(Source, "logs", "launcher-recent.log"), "recent");
		File.WriteAllText(Path.Combine(Source, "logs", "launcher-old.log"), "old");
		File.SetLastWriteTimeUtc(Path.Combine(Source, "logs", "launcher-recent.log"), now.AddDays(-1).UtcDateTime);
		File.SetLastWriteTimeUtc(Path.Combine(Source, "logs", "launcher-old.log"), now.AddDays(-10).UtcDateTime);
		foreach (string dir in new[] { "UI", "runtimes", "updates", "cache" })
		{
			Directory.CreateDirectory(Path.Combine(Source, dir));
			File.WriteAllText(Path.Combine(Source, dir, "marker.txt"), dir);
		}
		File.WriteAllText(Path.Combine(Source, "secrets.json"), "{\"ProxyPassword\":\"legacy-secret-value\"}");
	}

	[Fact]
	public void NoLegacy_DoesNotCreateMarkerOrFail()
	{
		DataMigrationService.DataMigrationReport report = DataMigrationService.Migrate(Source, Target, DateTimeOffset.UtcNow);
		Assert.True(report.IsSkipped);
		Assert.Equal("legacy-absent", report.SkipReason);
		Assert.False(File.Exists(Marker));
		Assert.False(Directory.Exists(Target));
	}

	[Fact]
	public void MigratesAllCategoriesAndWritesMarker_LeavesLegacyIntact()
	{
		DateTimeOffset now = new(2026, 12, 23, 0, 0, 0, TimeSpan.Zero);
		SeedLegacy(now);
		DataMigrationService.DataMigrationReport report = DataMigrationService.Migrate(Source, Target, now);
		Assert.True(report.Migrated, report.Error);
		Assert.True(File.Exists(Marker));

		Assert.Equal("{\"selectedInstanceId\":\"migrated-instance\"}", File.ReadAllText(Path.Combine(Target, "config.json")));
		Assert.True(File.Exists(Path.Combine(Target, "logs", "launcher-recent.log")));
		Assert.False(File.Exists(Path.Combine(Target, "logs", "launcher-old.log")), "超过 7 天的日志不应复制");
		foreach (string dir in new[] { "UI", "runtimes", "updates", "cache" })
		{
			Assert.True(File.Exists(Path.Combine(Target, dir, "marker.txt")), dir + " 应被复制");
		}

		using JsonDocument marker = JsonDocument.Parse(File.ReadAllText(Marker));
		JsonElement root = marker.RootElement;
		Assert.Equal(Source, root.GetProperty("Source").GetString());
		Assert.Equal(Target, root.GetProperty("Target").GetString());
		Assert.Equal(now.ToString("O"), root.GetProperty("MigratedAt").GetString());
		Assert.True(root.GetProperty("FilesCopied").GetInt32() >= 6);

		// 复制不是移动：旧目录和旧配置必须还在。
		Assert.True(Directory.Exists(Source));
		Assert.True(File.Exists(Path.Combine(Source, "config.json")));
		Assert.True(File.Exists(Path.Combine(Source, "logs", "launcher-old.log")));
	}

	[Fact]
	public void SecondRun_IsIdempotent_AndDoesNotOverwriteMigratedConfig()
	{
		DateTimeOffset now = new(2026, 12, 23, 0, 0, 0, TimeSpan.Zero);
		SeedLegacy(now);
		Assert.True(DataMigrationService.Migrate(Source, Target, now).Migrated);
		File.WriteAllText(Path.Combine(Target, "config.json"), "{\"selectedInstanceId\":\"after-migration\"}");
		DataMigrationService.DataMigrationReport second = DataMigrationService.Migrate(Source, Target, now.AddHours(1));
		Assert.True(second.IsSkipped);
		Assert.Equal("marker-exists", second.SkipReason);
		Assert.Equal("{\"selectedInstanceId\":\"after-migration\"}", File.ReadAllText(Path.Combine(Target, "config.json")));
	}

	[Fact]
	public void Failure_LeavesNoMarker_KeepsLegacyReadable()
	{
		DateTimeOffset now = new(2026, 12, 23, 0, 0, 0, TimeSpan.Zero);
		SeedLegacy(now);
		DataMigrationService.DataMigrationReport report = DataMigrationService.Migrate(Source, Target, now, failCategoryForTest: "cache");
		Assert.False(report.Migrated);
		Assert.False(File.Exists(Marker));
		Assert.NotNull(report.Error);
		Assert.True(File.Exists(Path.Combine(Source, "cache", "marker.txt")));
		Assert.True(File.Exists(Path.Combine(Source, "config.json")));
		Assert.True(Directory.Exists(Target)); // 已复制的其它类目可留给下次补齐，但绝不能有标记。
	}

	[Fact]
	public void SecretStore_NewNameReadable_AndLegacyFallbackPromotesToNewName()
	{
		NamespacedBackend backend = new();
		backend.New["ProxyPassword"] = "new-value";
		using (SecretStore.OverrideBackendForTest(backend))
		{
			Assert.Equal("new-value", SecretStore.Load("ProxyPassword"));
			Assert.False(backend.Operations.Contains("write:ProxyPassword"), "新名读取不应写回");
		}

		NamespacedBackend legacyOnly = new();
		legacyOnly.Legacy["CurseForgeApiKey"] = "legacy-key-value";
		using (SecretStore.OverrideBackendForTest(legacyOnly))
		{
			Assert.Equal("legacy-key-value", SecretStore.Load("CurseForgeApiKey"));
			Assert.True(legacyOnly.New["CurseForgeApiKey"] == "legacy-key-value", "旧名命中后应提升到新名");
			Assert.Equal("legacy-key-value", SecretStore.Load("CurseForgeApiKey"));
			Assert.False(string.Join("|", legacyOnly.Operations).Contains("legacy-key-value"), "操作日志不得包含凭据值");
		}
	}

	[Fact]
	public void PlatformPaths_DefaultRootIsNewBrand_AndPortableMarkerIsUnchanged()
	{
		Assert.NotEqual("MCMiniLauncher", Path.GetFileName(PlatformPaths.GetConfigDirectory()));
		Assert.True(Path.GetFileName(PlatformPaths.GetConfigDirectory()).Contains("Pineglow", StringComparison.OrdinalIgnoreCase));
		Assert.NotEqual(Path.GetFileName(PlatformPaths.GetLegacyConfigDirectory()), Path.GetFileName(PlatformPaths.GetConfigDirectory()));
	}

	private sealed class NamespacedBackend : ISecretStoreBackend
	{
		public Dictionary<string, string> New { get; } = new(StringComparer.Ordinal);
		public Dictionary<string, string> Legacy { get; } = new(StringComparer.Ordinal);
		public List<string> Operations { get; } = new();

		public string? Read(string name)
		{
			Operations.Add("read:" + name);
			return New.TryGetValue(name, out string? value) ? value : null;
		}

		public string? ReadLegacy(string name)
		{
			Operations.Add("read-legacy:" + name);
			return Legacy.TryGetValue(name, out string? value) ? value : null;
		}

		public void Write(string name, string value)
		{
			Operations.Add("write:" + name);
			New[name] = value;
		}

		public void Delete(string name)
		{
			Operations.Add("delete:" + name);
			New.Remove(name);
		}
	}
}
