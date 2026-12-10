using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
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
	public void BeginRunning_ExposesCancelableStatus_AndCancelUsesSameToken()
	{
		AutoBackupStatusRegistry.ResetForTest();
		using CancellationTokenSource cancellation = new CancellationTokenSource();

		AutoBackupStatus running = AutoBackupStatusRegistry.BeginRunning(7, "i1", "正在备份存档…", cancellation);

		Assert.Equal(AutoBackupStatus.StateRunning, running.State);
		Assert.False(running.Retryable);
		Assert.Equal(running, AutoBackupStatusRegistry.Last);

		Assert.True(AutoBackupStatusRegistry.TryCancel("i1", running.UpdateId, out AutoBackupStatus? cancelling, out _));
		Assert.Equal(AutoBackupStatus.StateCancelling, cancelling!.State);
		Assert.True(cancellation.IsCancellationRequested);
		Assert.Equal(cancelling, AutoBackupStatusRegistry.Last);

		AutoBackupStatusRegistry.Complete(running.UpdateId, "i1");
		Assert.False(AutoBackupStatusRegistry.TryCancel("i1", running.UpdateId, out _, out _));
	}

	[Fact]
	public void TryCancel_RejectsStaleUpdateId_SoOldToastCannotCancelNewerBackup()
	{
		AutoBackupStatusRegistry.ResetForTest();
		using CancellationTokenSource cancellation = new CancellationTokenSource();
		AutoBackupStatus running = AutoBackupStatusRegistry.BeginRunning(7, "i1", "running", cancellation);

		Assert.False(AutoBackupStatusRegistry.TryCancel("i1", running.UpdateId - 1, out _, out _));
		Assert.False(cancellation.IsCancellationRequested);
		Assert.True(AutoBackupStatusRegistry.TryCancel("i1", running.UpdateId, out _, out _));
	}

	[Fact]
	public void Pending_MarksTheGapBeforeRunning_AndResetClearsIt()
	{
		AutoBackupStatusRegistry.ResetForTest();
		Assert.False(AutoBackupStatusRegistry.IsPending);
		AutoBackupStatusRegistry.MarkPending("i1");
		Assert.True(AutoBackupStatusRegistry.IsPending);
		AutoBackupStatusRegistry.ClearPending("i1");
		Assert.False(AutoBackupStatusRegistry.IsPending);
		AutoBackupStatusRegistry.MarkPending("i1");
		AutoBackupStatusRegistry.ResetForTest();
		Assert.False(AutoBackupStatusRegistry.IsPending);
	}

	[Fact]
	public void PendingAndRunning_AreVisibleByActualGameDirectory_NotOnlyInstanceId()
	{
		AutoBackupStatusRegistry.ResetForTest();
		string shared = Path.Combine(Path.GetTempPath(), "pg-auto-backup-shared");
		try
		{
			AutoBackupStatusRegistry.MarkPending("i1", shared);
			Assert.True(AutoBackupStatusRegistry.IsPendingForInstance("i1"));
			Assert.True(AutoBackupStatusRegistry.IsBackupActiveForDirectory(shared + Path.DirectorySeparatorChar));
			// 共享同一目录的另一个实例也必须被挡住。
			Assert.True(AutoBackupStatusRegistry.IsBackupActiveForDirectory(shared.ToUpperInvariant()));
			Assert.False(AutoBackupStatusRegistry.IsBackupActiveForDirectory(Path.Combine(Path.GetTempPath(), "pg-auto-backup-other")));

			using CancellationTokenSource cancellation = new CancellationTokenSource();
			AutoBackupStatus running = AutoBackupStatusRegistry.BeginRunning(7, "i1", "running", cancellation, shared);
			AutoBackupStatusRegistry.ClearPending("i1");
			// pending 清除后 running 仍占住目录，直到 Complete。
			Assert.False(AutoBackupStatusRegistry.IsPendingForInstance("i1"));
			Assert.True(AutoBackupStatusRegistry.IsBackupActiveForInstance("i1"));
			Assert.True(AutoBackupStatusRegistry.IsBackupActiveForDirectory(shared));
			AutoBackupStatusRegistry.Complete(running.UpdateId, "i1");
			Assert.False(AutoBackupStatusRegistry.IsBackupActiveForDirectory(shared));
		}
		finally
		{
			AutoBackupStatusRegistry.ClearPending("i1");
			AutoBackupStatusRegistry.ResetForTest();
		}
	}

	[Fact]
	public async Task LaunchGate_WaitsUntilPendingBackupOnSameDirectoryFinishes()
	{
		AutoBackupStatusRegistry.ResetForTest();
		string shared = Path.Combine(Path.GetTempPath(), "pg-auto-backup-gate");
		AutoBackupStatusRegistry.MarkPending("backup-instance", shared);
		try
		{
			Task gate = LocalApiService.WaitForAutoBackupGateAsync(
				"launch-instance", shared + Path.DirectorySeparatorChar, TimeSpan.FromSeconds(10));
			await Task.Delay(300);
			Assert.False(gate.IsCompleted);

			AutoBackupStatusRegistry.ClearPending("backup-instance");
			await gate.WaitAsync(TimeSpan.FromSeconds(2));
		}
		finally
		{
			AutoBackupStatusRegistry.ClearPending("backup-instance");
			AutoBackupStatusRegistry.ResetForTest();
		}
	}

	[Fact]
	public async Task LaunchGate_TimesOutWithExplicitMessage_WhenBackupNeverEnds()
	{
		AutoBackupStatusRegistry.ResetForTest();
		AutoBackupStatusRegistry.MarkPending("i1", Path.Combine(Path.GetTempPath(), "pg-auto-backup-hang"));
		try
		{
			InvalidOperationException error = await Assert.ThrowsAsync<InvalidOperationException>(() =>
				LocalApiService.WaitForAutoBackupGateAsync(
					"i1", Path.Combine(Path.GetTempPath(), "pg-auto-backup-hang"), TimeSpan.FromMilliseconds(300)));
			Assert.Contains("退出备份尚未完成", error.Message);
		}
		finally
		{
			AutoBackupStatusRegistry.ResetForTest();
		}
	}

	[Fact]
	public void ResetForTest_ClearsLatest()
	{
		AutoBackupStatusRegistry.Record(1, "i1", AutoBackupStatus.StateOk, "done", false, 1, 0);
		AutoBackupStatusRegistry.ResetForTest();
		Assert.Null(AutoBackupStatusRegistry.Last);
	}
}
