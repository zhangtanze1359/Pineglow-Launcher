using System;
using System.IO;
using Xunit;
using Pineglow.Launcher.Services;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// W2-2 续传精度补口的回归：进度必须能单独落盘并读回（不依赖 config.json，
/// 否则强杀后只剩「起点时」的字节数，真机实测差 8.6MB）。
/// </summary>
public class DownloadProgressStoreTests : IDisposable
{
	private readonly string _dir = Path.Combine(Path.GetTempPath(), "pineglow-dps-" + Guid.NewGuid().ToString("N"));

	public DownloadProgressStoreTests()
	{
		Directory.CreateDirectory(_dir);
		DownloadProgressStore.DirectoryOverrideForTest = _dir;
		DownloadProgressStore.ResetForTest();
	}

	public void Dispose()
	{
		DownloadProgressStore.ResetForTest();
		DownloadProgressStore.DirectoryOverrideForTest = null;
		try { Directory.Delete(_dir, true); } catch { }
	}

	[Fact]
	public void SaveForceThenGet_ReturnsTheLatestBytes()
	{
		DownloadProgressStore.Save("task-1", 71_551_209, 746_366_340, 0.381, "downloading", force: true);
		DownloadProgressStore.ProgressEntry? entry = DownloadProgressStore.Get("task-1");
		Assert.NotNull(entry);
		Assert.Equal(71_551_209, entry!.DownloadedBytes);
		Assert.Equal(746_366_340, entry.TotalBytes);
		Assert.Equal(0.381, entry.Progress, 3);
		Assert.Equal("downloading", entry.Status);
		Assert.True(File.Exists(Path.Combine(_dir, "download-progress.json")), "进度必须落在独立文件里");
		Assert.False(File.Exists(Path.Combine(_dir, "config.json")), "进度不许写进 config.json");
	}

	[Fact]
	public void ThrottleSkipsSecondWriteWithinOneSecond_ButForceAlwaysWrites()
	{
		DownloadProgressStore.Save("task-2", 1000, 2000, 0.5, "downloading", force: true);
		DownloadProgressStore.Save("task-2", 1500, 2000, 0.75, "downloading");
		Assert.Equal(1000, DownloadProgressStore.Get("task-2")!.DownloadedBytes);
		DownloadProgressStore.Save("task-2", 1800, 2000, 0.9, "downloading", force: true);
		Assert.Equal(1800, DownloadProgressStore.Get("task-2")!.DownloadedBytes);
	}

	[Fact]
	public void Remove_DropsTheEntrySoFileDoesNotGrowForever()
	{
		DownloadProgressStore.Save("t3", 10, 20, 0.5, "downloading", force: true);
		DownloadProgressStore.Save("t4", 30, 40, 0.75, "downloading", force: true);
		DownloadProgressStore.Remove("t3");
		Assert.Null(DownloadProgressStore.Get("t3"));
		Assert.NotNull(DownloadProgressStore.Get("t4"));
	}
}
