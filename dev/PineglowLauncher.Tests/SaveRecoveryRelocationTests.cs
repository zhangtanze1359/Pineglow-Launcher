using System;
using System.IO;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// 存档恢复搬迁保护专项：模拟旧恢复根整体搬到新根后，受保护备份的清理/恢复判定。
/// 夹具来自 docs/evidence/2026-11-25-architecture-independent 的独立探针（本轮纳入正式专项）。
/// </summary>
public sealed class IndependentRelocatedSaveRecoveryProbe : IDisposable
{
	private readonly string _temp = Path.Combine(Path.GetTempPath(), "pineglow-relocation-" + Guid.NewGuid().ToString("N"));
	private const string Instance = "inst-1";
	private const string Operation = "20261124-120000-example";

	public void Dispose()
	{
		if (Directory.Exists(_temp)) Directory.Delete(_temp, recursive: true);
	}

	private (string root, string copy, SaveManifest before) Relocate(string status = "failed", string? shaOverride = null)
	{
		string game = Path.Combine(_temp, "game");
		string oldRoot = Path.Combine(_temp, "old-" + Guid.NewGuid().ToString("N"));
		string newRoot = Path.Combine(_temp, "new-" + Guid.NewGuid().ToString("N"));
		string originalCopy = Path.Combine(oldRoot, "saves", Instance, Operation, "data", "World");
		Directory.CreateDirectory(originalCopy);
		File.WriteAllText(Path.Combine(originalCopy, "level.dat"), "Verified payload retained after deletion failed");
		SaveManifest before = SaveRecoveryService.ComputeManifest(originalCopy);

		string oldOperation = Path.GetDirectoryName(Path.GetDirectoryName(originalCopy)!)!;
		var record = new SaveRecoveryRecord
		{
			InstanceId = Instance,
			OperationId = Operation,
			GameDirectory = game,
			SaveFolderName = "World",
			// 旧版 S1 受保护标记：OriginalPath 被改写成 StoredPath，表示唯一完整副本
			OriginalPath = originalCopy,
			StoredPath = originalCopy,
			ManifestSha256 = shaOverride ?? before.Sha256,
			FileCount = before.FileCount,
			SizeBytes = before.SizeBytes,
			Status = status
		};
		File.WriteAllText(Path.Combine(oldOperation, "record.json"), JsonSerializer.Serialize(record, new JsonSerializerOptions
		{
			PropertyNamingPolicy = JsonNamingPolicy.CamelCase
		}));

		Directory.Move(oldRoot, newRoot);
		return (newRoot, Path.Combine(newRoot, "saves", Instance, Operation, "data", "World"), before);
	}

	[Fact]
	public async Task Purge_RelocatedProtectedBackup_LeavesLocalCopyAndFailedRecord()
	{
		var (root, copy, before) = Relocate();
		var service = new SaveRecoveryService(root);

		Exception? error = await Record.ExceptionAsync(() => service.PurgeAsync(Instance, Operation));
		SaveRecoveryRecord? after = await service.LoadAsync(Instance, Operation);

		Assert.IsType<InvalidOperationException>(error);
		Assert.True(Directory.Exists(copy));
		Assert.Equal(before.Sha256, SaveRecoveryService.ComputeManifest(copy).Sha256);
		Assert.Equal("failed", after?.Status);
	}

	[Fact]
	public async Task Restore_RelocatedProtectedBackup_ReanchorsToCurrentRoot()
	{
		var (root, copy, before) = Relocate();
		var service = new SaveRecoveryService(root);
		string game = Path.Combine(_temp, "game");

		SaveRecoveryRecord restored = await service.RestoreAsync(Instance, Operation, game);

		Assert.Equal("restored", restored.Status);
		Assert.False(Directory.Exists(copy), "恢复成功后副本应从恢复区移走");
		Assert.True(File.Exists(Path.Combine(restored.RestoredPath!, "level.dat")));
		Assert.Equal(before.Sha256, SaveRecoveryService.ComputeManifest(restored.RestoredPath!).Sha256);
	}

	[Fact]
	public async Task Restore_RelocatedProtectedBackup_WithHashMismatch_RejectsAndKeepsCopy()
	{
		var (root, copy, _) = Relocate(shaOverride: new string('0', 64));
		var service = new SaveRecoveryService(root);
		string game = Path.Combine(_temp, "game");

		await Assert.ThrowsAsync<InvalidOperationException>(
			() => service.RestoreAsync(Instance, Operation, game));

		Assert.True(Directory.Exists(copy), "哈希不符时必须保留现场");
		Assert.Equal("failed", (await service.LoadAsync(Instance, Operation))?.Status);
	}

	[Fact]
	public async Task Purge_RegularFailedRecord_StillDeletes()
	{
		var (root, copy, _) = Relocate();
		// 普通失败记录：OriginalPath 不是 StoredPath（源已保留，副本只是半成品）
		var record = await new SaveRecoveryService(root).LoadAsync(Instance, Operation)!;
		record.OriginalPath = Path.Combine(_temp, "game", "saves", "World");
		Directory.CreateDirectory(Path.GetDirectoryName(record.StoredPath)!);
		var service = new SaveRecoveryService(root);
		string opDir = service.GetOperationDirectory(Instance, Operation);
		File.WriteAllText(Path.Combine(opDir, "record.json"), JsonSerializer.Serialize(record, new JsonSerializerOptions
		{
			PropertyNamingPolicy = JsonNamingPolicy.CamelCase
		}));

		await service.PurgeAsync(Instance, Operation);

		Assert.False(Directory.Exists(copy));
		Assert.Equal("purged", (await service.LoadAsync(Instance, Operation))?.Status);
	}
}
