using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-88 备份轮换纯逻辑：按份数上限 / 容量上限清理旧备份，始终保留最新一份；
/// 删除从最旧开始、逐条写日志、单条失败不中断。
/// </summary>
public sealed class SaveBackupRotationTests : IDisposable
{
	private readonly string _root = Path.Combine(Path.GetTempPath(), "pg-rotate-" + Guid.NewGuid().ToString("N").Substring(0, 8));

	public SaveBackupRotationTests() => Directory.CreateDirectory(_root);

	public void Dispose()
	{
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	private static BackupFileInfo B(string name, long size, int ageSeconds) => new BackupFileInfo
	{
		FileName = name,
		FullPath = name,
		SizeBytes = size,
		SizeText = size + " B",
		CreatedAt = new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero).AddSeconds(-ageSeconds)
	};

	[Fact]
	public void PlanRotation_CountLimit_DeletesOldest()
	{
		List<BackupFileInfo> backups = Enumerable.Range(0, 12)
			.Select(i => B($"b{i:00}.zip", 100, i)).ToList(); // i 越小越新

		var plan = SaveBackupRotation.PlanRotation(backups, maxCount: 10, maxBytes: 50L * 1024 * 1024 * 1024);

		Assert.Equal(10, plan.KeptCount);
		Assert.Equal(2, plan.DeletedCount);
		Assert.Equal(new[] { "b11.zip", "b10.zip" }, plan.Delete.Select(d => d.FileName).ToArray()); // 最旧先删
		Assert.DoesNotContain(plan.Keep, k => k.FileName == "b11.zip");
	}

	[Fact]
	public void PlanRotation_ByteLimit_DeletesUntilWithinBudget()
	{
		// 5 份各 10 字节：上限 25 → 保留最新两份（20），删 3 份；从最旧开始列删
		List<BackupFileInfo> backups = new List<BackupFileInfo>
		{
			B("n0.zip", 10, 0), B("n1.zip", 10, 1), B("n2.zip", 10, 2), B("n3.zip", 10, 3), B("n4.zip", 10, 4)
		};

		var plan = SaveBackupRotation.PlanRotation(backups, maxCount: 100, maxBytes: 25);

		Assert.Equal(new[] { "n0.zip", "n1.zip" }, plan.Keep.Select(k => k.FileName).ToArray());
		Assert.Equal(new[] { "n4.zip", "n3.zip", "n2.zip" }, plan.Delete.Select(d => d.FileName).ToArray());
	}

	[Fact]
	public void PlanRotation_SingleOversizedNewest_IsStillKept()
	{
		List<BackupFileInfo> backups = new List<BackupFileInfo> { B("big.zip", 1000, 0), B("old.zip", 1, 100) };

		var plan = SaveBackupRotation.PlanRotation(backups, maxCount: 10, maxBytes: 100);

		Assert.Equal(new[] { "big.zip" }, plan.Keep.Select(k => k.FileName).ToArray());
		Assert.Equal(new[] { "old.zip" }, plan.Delete.Select(d => d.FileName).ToArray());
	}

	[Fact]
	public void PlanRotation_WithinLimits_DeletesNothing()
	{
		List<BackupFileInfo> backups = new List<BackupFileInfo> { B("a.zip", 10, 0), B("b.zip", 10, 1) };
		var plan = SaveBackupRotation.PlanRotation(backups, 10, 1000);
		Assert.Empty(plan.Delete);
		Assert.Equal(2, plan.KeptCount);
	}

	[Fact]
	public void Rotate_DeletesFilesAndLogs()
	{
		GameInstance instance = new GameInstance { Id = "i", GameDirectory = _root };
		string backupsDir = Path.Combine(_root, "backups", "world1");
		Directory.CreateDirectory(backupsDir);
		DateTimeOffset baseTime = new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero);
		for (int i = 0; i < 4; i++)
		{
			string path = Path.Combine(backupsDir, $"world1-20260101-00000{i}.zip");
			File.WriteAllBytes(path, new byte[16]);
			File.SetLastWriteTimeUtc(path, baseTime.AddMinutes(i).UtcDateTime);
		}

		var service = new SaveBackupService(_root);
		var logs = new List<string>();
		var plan = SaveBackupRotation.Rotate(service, instance, maxCount: 2, maxBytes: long.MaxValue, log: logs.Add);

		Assert.Equal(2, plan.DeletedCount);
		Assert.Equal(2, service.GetBackups(instance).Count);
		Assert.False(File.Exists(Path.Combine(backupsDir, "world1-20260101-000000.zip"))); // 最旧被删
		Assert.False(File.Exists(Path.Combine(backupsDir, "world1-20260101-000001.zip")));
		Assert.True(File.Exists(Path.Combine(backupsDir, "world1-20260101-000003.zip")));
		Assert.Equal(2, logs.Count(l => l.Contains("删除旧备份")));
	}
}

/// <summary>
/// T-88 路由：rotate 缺 confirm 400 且不动文件；confirm 后按配置清理；新建备份触发轮换；
/// 配置可改（POST /api/config）。
/// </summary>
[Collection("LocalApiService")]
public sealed class SaveBackupRotationRouteTests : IAsyncLifetime
{
	private const string InstanceId = "rotate-inst";
	private LocalApiTestHarness _harness = null!;
	private AppConfig _config = null!;
	private string _root = string.Empty;

	public async Task InitializeAsync()
	{
		_root = Path.Combine(Path.GetTempPath(), "pg-rotate-route-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(_root);
		_config = new AppConfig
		{
			GameDirectory = _root,
			SelectedInstanceId = InstanceId,
			BackupRetentionCount = 2,
			Instances = new List<GameInstance>
			{
				new() { Id = InstanceId, Name = "轮换测试", GameDirectory = _root, LoaderType = "Vanilla", MinecraftVersion = "1.21.1" }
			}
		};
		_harness = await LocalApiTestHarness.StartAsync(_config);
	}

	public async Task DisposeAsync()
	{
		await _harness.DisposeAsync();
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	private void SeedBackups(int count)
	{
		string dir = Path.Combine(_root, "backups", "world1");
		Directory.CreateDirectory(dir);
		DateTimeOffset t = new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero);
		for (int i = 0; i < count; i++)
		{
			string path = Path.Combine(dir, $"world1-20260101-00000{i}.zip");
			File.WriteAllBytes(path, new byte[8]);
			File.SetLastWriteTimeUtc(path, t.AddMinutes(i).UtcDateTime);
		}
	}

	[Fact]
	public async Task Rotate_WithoutConfirm_Returns400AndKeepsAllFiles()
	{
		SeedBackups(5);

		var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/backups/rotate", new { });

		Assert.Equal(400, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.Equal("confirm_required", json.RootElement.GetProperty("error").GetString());
		Assert.Equal(5, Directory.GetFiles(Path.Combine(_root, "backups", "world1"), "*.zip").Length);
	}

	[Fact]
	public async Task Rotate_WithConfirm_AppliesConfiguredRetention()
	{
		SeedBackups(5);

		var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/backups/rotate", new { confirm = true });

		Assert.Equal(200, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.True(json.RootElement.GetProperty("ok").GetBoolean());
		Assert.Equal(3, json.RootElement.GetProperty("deletedCount").GetInt32());
		Assert.Equal(2, json.RootElement.GetProperty("keptCount").GetInt32());
		Assert.Equal(2, json.RootElement.GetProperty("maxCount").GetInt32());
		string[] remaining = Directory.GetFiles(Path.Combine(_root, "backups", "world1"), "*.zip").Select(Path.GetFileName).OrderBy(n => n).ToArray()!;
		Assert.Equal(new[] { "world1-20260101-000003.zip", "world1-20260101-000004.zip" }, remaining);
	}

	[Fact]
	public async Task CreateBackup_TriggersRotation()
	{
		SeedBackups(3);
		string saveDir = Path.Combine(_root, "saves", "world2");
		Directory.CreateDirectory(saveDir);
		File.WriteAllText(Path.Combine(saveDir, "level.dat"), "level");

		var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/saves/world2/backup");

		Assert.Equal(200, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.True(json.RootElement.GetProperty("ok").GetBoolean());
		Assert.True(json.RootElement.GetProperty("rotationDeleted").GetInt32() >= 1);
		int total = Directory.GetFiles(Path.Combine(_root, "backups"), "*.zip", SearchOption.AllDirectories).Length;
		Assert.True(total <= 2, $"轮换后备份总数应 <= 2，实际 {total}");
	}

	[Fact]
	public async Task ConfigPatch_UpdatesRetentionSettings_AndRejectsOutOfRange()
	{
		var (okStatus, _) = await _harness.SendAsync(HttpMethod.Post, "/api/config", new { backupRetentionCount = 5, backupRetentionMaxGb = 2.5 });
		Assert.Equal(200, okStatus);
		Assert.Equal(5, _config.BackupRetentionCount);
		Assert.Equal((long)Math.Round(2.5 * 1024 * 1024 * 1024), _config.BackupRetentionMaxBytes);

		var (badStatus, badBody) = await _harness.SendAsync(HttpMethod.Post, "/api/config", new { backupRetentionCount = 0 });
		Assert.Equal(400, badStatus);
		Assert.Contains("1", badBody);
	}
}
