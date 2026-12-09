using Pineglow.Launcher.Services;

namespace Pineglow.Launcher.Tests;

public sealed class AutoBackupStatusRegistryTests
{
	[Fact]
	public void Record_AssignsMonotonicUpdateId_AndExposesLatestStatus()
	{
		AutoBackupStatusRegistry.ResetForTest();
		Assert.Null(AutoBackupStatusRegistry.Last);

		AutoBackupStatus first = AutoBackupStatusRegistry.Record(7, "i1", AutoBackupStatus.StateTimeout, "timeout", true, 0, 0);
		AutoBackupStatus second = AutoBackupStatusRegistry.Record(8, "i1", AutoBackupStatus.StateOk, "done", false, 2, 0);

		Assert.Equal(1, first.UpdateId);
		Assert.Equal(2, second.UpdateId);
		Assert.Equal(second, AutoBackupStatusRegistry.Last);
		Assert.True(first.Retryable);
		Assert.False(second.Retryable);
		Assert.Equal(2, second.BackedUpCount);
	}

	[Fact]
	public void ResetForTest_ClearsLatest()
	{
		AutoBackupStatusRegistry.Record(1, "i1", AutoBackupStatus.StateOk, "done", false, 1, 0);
		AutoBackupStatusRegistry.ResetForTest();
		Assert.Null(AutoBackupStatusRegistry.Last);
	}
}
