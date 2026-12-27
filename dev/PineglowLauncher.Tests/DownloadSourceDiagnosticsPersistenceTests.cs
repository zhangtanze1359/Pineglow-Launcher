using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// 下载来源历史落盘（2026-12-27，handoff「来源历史只在内存，重启丢」）。
///
/// 判据：事件追加后落到独立文件（不是 config.json）；「重启」后能从文件回填；
/// 每个资源类仍限 20 条、最多 24 个资源类；文件损坏/不可写都不能影响下载或抛错。
/// </summary>
[Collection("LocalApiService")]
public sealed class DownloadSourceDiagnosticsPersistenceTests : IDisposable
{
	private readonly string _dir;
	private readonly string _path;
	/// <summary>
	/// 每个用例独占的资源类名：这些静态状态会被并行运行的其它测试（下载/更新）同时写入，
	/// 用公共类名（launcher-update / mod）会让断言读到别人的事件（CI 上实测读到 7 条而非 3 条）。
	/// </summary>
	private readonly string _rc;

	public DownloadSourceDiagnosticsPersistenceTests()
	{
		_dir = Path.Combine(Path.GetTempPath(), "pg-dsd-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(_dir);
		_path = Path.Combine(_dir, "download-sources.json");
		_rc = "itest-" + Guid.NewGuid().ToString("N").Substring(0, 8);
		DownloadSourceDiagnostics.PersistencePathForTest = _path;
		DownloadSourceDiagnostics.ClockOverrideForTest = null;
		DownloadSourceDiagnostics.ResetHistoryForTest();
		DownloadSourceDiagnostics.ResetForTest();
	}

	public void Dispose()
	{
		DownloadSourceDiagnostics.ResetHistoryForTest();
		DownloadSourceDiagnostics.ResetForTest();
		DownloadSourceDiagnostics.PersistencePathForTest = null;
		DownloadSourceDiagnostics.ClockOverrideForTest = null;
		try { Directory.Delete(_dir, true); } catch { }
	}

	private static DownloadSourceEvent Ok(string host = "bmclapi.example") =>
		new(DateTimeOffset.UtcNow, true, host, false, 1, null);

	private static DownloadSourceEvent Bad(string error = "timeout") =>
		new(DateTimeOffset.UtcNow, false, null, true, 2, error);

	/// <summary>带时间推进的追加：绕过 1 秒写盘节流，保证每条都真的落盘。</summary>
	private static void AppendAt(int second, string resourceClass, DownloadSourceEvent evt)
	{
		DownloadSourceDiagnostics.ClockOverrideForTest = () => new DateTimeOffset(2026, 12, 27, 0, 0, second, TimeSpan.Zero);
		DownloadSourceDiagnostics.AppendEvent(resourceClass, evt);
	}

	[Fact]
	public void Append_WritesEventToDedicatedFile()
	{
		AppendAt(0, _rc, Ok());
		AppendAt(2, _rc, Bad());

		Assert.True(File.Exists(_path), "事件应落盘到独立诊断文件");
		using JsonDocument doc = JsonDocument.Parse(File.ReadAllText(_path));
		Assert.Equal(1, doc.RootElement.GetProperty("version").GetInt32());
		JsonElement events = doc.RootElement.GetProperty("events").GetProperty(_rc);
		Assert.Equal(2, events.GetArrayLength());
		Assert.True(events[0].GetProperty("succeeded").GetBoolean());
		Assert.False(events[1].GetProperty("succeeded").GetBoolean());
		Assert.Equal("timeout", events[1].GetProperty("error").GetString());
	}

	[Fact]
	public void AfterSimulatedRestart_HistoryIsBackfilledFromDisk()
	{
		AppendAt(0, _rc, Bad());
		AppendAt(2, _rc, Bad());
		AppendAt(4, _rc, Ok());

		// 模拟重启：内存清空、文件保留 → 下一次读历史必须自动回填。
		DownloadSourceDiagnostics.ResetMemoryForTestKeepingFile();
		IReadOnlyList<DownloadSourceEvent> history = DownloadSourceDiagnostics.History(_rc);

		Assert.Equal(3, history.Count);
		Assert.False(history[0].Succeeded);
		Assert.False(history[1].Succeeded);
		Assert.True(history[2].Succeeded, "最后一次成功必须能跨重启看到");

		// 端点只返回有摘要的类：回填必须同时补摘要，否则历史在界面上根本不出现。
		List<DownloadSourceRecord> records = DownloadSourceDiagnostics.List().Where(r => r.ResourceClass == _rc).ToList();
		DownloadSourceRecord record = Assert.Single(records);
		Assert.Equal(_rc, record.ResourceClass);
		Assert.True(record.Succeeded);
		Assert.Equal(0, record.ConsecutiveFailures);
		Assert.Equal(history[2].At, record.UpdatedAt);
		Assert.NotNull(record.LastFailureAt);
	}

	[Fact]
	public void HistoryLimit_AppliesToPersistedFile()
	{
		for (int i = 0; i < 25; i++)
		{
			AppendAt(i * 2, _rc, i % 2 == 0 ? Ok() : Bad("err-" + i));
		}

		IReadOnlyList<DownloadSourceEvent> history = DownloadSourceDiagnostics.History(_rc);
		Assert.Equal(DownloadSourceDiagnostics.HistoryLimit, history.Count);

		using JsonDocument doc = JsonDocument.Parse(File.ReadAllText(_path));
		Assert.Equal(DownloadSourceDiagnostics.HistoryLimit, doc.RootElement.GetProperty("events").GetProperty(_rc).GetArrayLength());
	}

	[Fact]
	public void ResourceClassCount_IsCapped()
	{
		// 用不同时间戳让淘汰有依据：最早的类应先被淘汰。
		for (int i = 0; i < DownloadSourceDiagnostics.MaxResourceClasses + 4; i++)
		{
			// 用未来年份：并行测试写入的是真实时间（2026-12），排序上我们这批必须压过它们才不会被淘汰。
			DownloadSourceDiagnostics.ClockOverrideForTest = () => new DateTimeOffset(2027, 1, 1, 0, 0, i, TimeSpan.Zero);
			DownloadSourceDiagnostics.AppendEvent(_rc + "-c-" + i.ToString("D2"), Ok());
		}

		using JsonDocument doc = JsonDocument.Parse(File.ReadAllText(_path));
		int classCount = doc.RootElement.GetProperty("events").EnumerateObject().Count();
		Assert.True(classCount <= DownloadSourceDiagnostics.MaxResourceClasses, "资源类数量应被截断，实际 " + classCount);
		// 最新的类一定还在
		// 我们的时间戳用未来年份，排序上必然压过并行测试写入的真实时间；最新一类必须还在。
		Assert.True(doc.RootElement.GetProperty("events").TryGetProperty(_rc + "-c-23", out _));
	}

	[Fact]
	public void CorruptFile_IsTreatedAsEmptyHistory_WithoutThrowing()
	{
		File.WriteAllText(_path, "{ this is not json");
		Exception? captured = Record.Exception(() => DownloadSourceDiagnostics.History(_rc));
		Assert.Null(captured);
		Assert.Empty(DownloadSourceDiagnostics.History(_rc));
		Assert.True(DownloadSourceDiagnostics.PersistFailures >= 1, "损坏文件应被计为一次诊断失败（不是静默成功）");
	}

	[Fact]
	public void UnwritablePath_DoesNotThrow_AndStillKeepsMemoryHistory()
	{
		// 不存在的盘符：创建目录必然失败，用来验「写不了盘只降级、不抛错」。
		DownloadSourceDiagnostics.PersistencePathForTest = @"Z:\pg-no-such-root\download-sources.json";
		Exception? captured = Record.Exception(() => DownloadSourceDiagnostics.AppendEvent(_rc, Ok()));
		Assert.Null(captured);
		Assert.Single(DownloadSourceDiagnostics.History(_rc));
	}
}
