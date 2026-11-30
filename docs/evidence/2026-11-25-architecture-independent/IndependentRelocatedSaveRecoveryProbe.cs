using System;
using System.IO;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

public sealed class IndependentRelocatedSaveRecoveryProbe
{
	[Fact]
	public async Task Purge_RelocatedProtectedBackup_LeavesLocalCopyAndFailedRecord()
	{
		string temp = Path.Combine(Path.GetTempPath(), "pineglow-independent-recovery-" + Guid.NewGuid().ToString("N"));
		string instance = "inst-1";
		string operation = "20261124-120000-example";
		string game = Path.Combine(temp, "game");
		string oldRoot = Path.Combine(temp, "old-recovery");
		string newRoot = Path.Combine(temp, "new-recovery");
		string originalCopy = Path.Combine(oldRoot, "saves", instance, operation, "data", "World");
		Directory.CreateDirectory(originalCopy);
		try
		{
			File.WriteAllText(Path.Combine(originalCopy, "level.dat"), "Verified payload retained after deletion failed");
			SaveManifest before = SaveRecoveryService.ComputeManifest(originalCopy);
			string oldOperation = Path.GetDirectoryName(Path.GetDirectoryName(originalCopy)!)!;
			var legacy = new SaveRecoveryRecord
			{
				InstanceId = instance,
				OperationId = operation,
				GameDirectory = game,
				SaveFolderName = "World",
				OriginalPath = originalCopy,
				StoredPath = originalCopy,
				ManifestSha256 = before.Sha256,
				FileCount = before.FileCount,
				SizeBytes = before.SizeBytes,
				Status = "failed"
			};
			File.WriteAllText(Path.Combine(oldOperation, "record.json"), JsonSerializer.Serialize(legacy, new JsonSerializerOptions
			{
				PropertyNamingPolicy = JsonNamingPolicy.CamelCase
			}));

			Directory.Move(oldRoot, newRoot);
			string relocatedCopy = Path.Combine(newRoot, "saves", instance, operation, "data", "World");
			Assert.Equal(before.Sha256, SaveRecoveryService.ComputeManifest(relocatedCopy).Sha256);

			var service = new SaveRecoveryService(newRoot);
			Exception? error = await Record.ExceptionAsync(() => service.PurgeAsync(instance, operation));
			SaveRecoveryRecord? after = await service.LoadAsync(instance, operation);
			Assert.True(Directory.Exists(relocatedCopy),
				$"Expected the verified relocated copy to remain. Actual directory exists={Directory.Exists(relocatedCopy)}, record status={after?.Status}, error={error?.GetType().Name ?? "none"}.");
			Assert.Equal(before.Sha256, SaveRecoveryService.ComputeManifest(relocatedCopy).Sha256);
			Assert.Equal("failed", after?.Status);
			Assert.IsType<InvalidOperationException>(error);
		}
		finally
		{
			Directory.Delete(temp, recursive: true);
		}
	}
}
