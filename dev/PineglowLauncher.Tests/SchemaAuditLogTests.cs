using System;
using System.IO;
using System.Linq;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// C-1 审计去重/轮转（2026-12-27）。
///
/// 原来 `config-migrations.log` 每写一次就追加一行、只增不减：
///   * 未来版本配置下每次保存都被拒 → 同一行无限重复；
///   * 文件没有上限，长期使用会一直涨。
/// 这里钉住新语义：同一事件 <see cref="SchemaAuditLog.DedupWindow"/> 内不重复落盘；
/// 超过 256KB 轮转为 `.1`（只留一代）。
/// </summary>
public sealed class SchemaAuditLogTests : IDisposable
{
	private readonly string _dir;
	private readonly string _configPath;

	public SchemaAuditLogTests()
	{
		_dir = Path.Combine(Path.GetTempPath(), "pg-audit-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(_dir);
		_configPath = Path.Combine(_dir, "config.json");
		SchemaAuditLog.ResetForTest();
		SchemaAuditLog.ClockOverrideForTest = null;
	}

	public void Dispose()
	{
		SchemaAuditLog.ResetForTest();
		SchemaAuditLog.ClockOverrideForTest = null;
		try { Directory.Delete(_dir, true); } catch { }
	}

	private string LogPath => Path.Combine(_dir, SchemaAuditLog.FileName);

	private static DateTimeOffset At(int minutes) => new DateTimeOffset(2026, 12, 27, 0, minutes, 0, TimeSpan.Zero);

	[Fact]
	public void FirstEvent_IsWrittenWithVersionsAndResult()
	{
		SchemaAuditLog.ClockOverrideForTest = () => At(0);
		SchemaAuditLog.Append(_configPath, 1, 2, "migrated");

		Assert.True(File.Exists(LogPath));
		string text = File.ReadAllText(LogPath);
		Assert.Contains("schemaVersion 1 -> 2", text);
		Assert.Contains("| migrated", text);
		Assert.Single(text.Split('\n', StringSplitOptions.RemoveEmptyEntries));
	}

	[Fact]
	public void IdenticalEvent_WithinWindow_IsDeduplicated()
	{
		SchemaAuditLog.ClockOverrideForTest = () => At(0);
		SchemaAuditLog.Append(_configPath, 2, 1, "write-refused CONFIG-SCHEMA-FUTURE");
		SchemaAuditLog.ClockOverrideForTest = () => At(3);
		SchemaAuditLog.Append(_configPath, 2, 1, "write-refused CONFIG-SCHEMA-FUTURE");

		string[] lines = File.ReadAllText(LogPath).Split('\n', StringSplitOptions.RemoveEmptyEntries);
		Assert.Single(lines);
	}

	[Fact]
	public void IdenticalEvent_AfterWindow_IsWrittenAgain()
	{
		SchemaAuditLog.ClockOverrideForTest = () => At(0);
		SchemaAuditLog.Append(_configPath, 2, 1, "write-refused CONFIG-SCHEMA-FUTURE");
		SchemaAuditLog.ClockOverrideForTest = () => At((int)SchemaAuditLog.DedupWindow.TotalMinutes + 1);
		SchemaAuditLog.Append(_configPath, 2, 1, "write-refused CONFIG-SCHEMA-FUTURE");

		string[] lines = File.ReadAllText(LogPath).Split('\n', StringSplitOptions.RemoveEmptyEntries);
		Assert.Equal(2, lines.Length);
	}

	[Fact]
	public void DifferentResult_IsWrittenImmediately_EvenWithinWindow()
	{
		SchemaAuditLog.ClockOverrideForTest = () => At(0);
		SchemaAuditLog.Append(_configPath, 1, 2, "migrated");
		SchemaAuditLog.ClockOverrideForTest = () => At(1);
		SchemaAuditLog.Append(_configPath, 2, 1, "write-refused CONFIG-SCHEMA-FUTURE");

		string[] lines = File.ReadAllText(LogPath).Split('\n', StringSplitOptions.RemoveEmptyEntries);
		Assert.Equal(2, lines.Length);
		Assert.Contains(lines, l => l.Contains("migrated"));
		Assert.Contains(lines, l => l.Contains("write-refused"));
	}

	[Fact]
	public void OversizedLog_RotatesToSingleGeneration()
	{
		// 造一个刚好超过阈值的旧日志：模拟长期使用后的现状。
		string padding = new string('x', (int)SchemaAuditLog.MaxBytes + 64);
		File.WriteAllText(LogPath, padding);

		SchemaAuditLog.ClockOverrideForTest = () => At(0);
		SchemaAuditLog.Append(_configPath, 1, 2, "migrated");

		Assert.True(File.Exists(LogPath + ".1"), "超阈值应把旧文件改成 .1");
		Assert.Equal(padding, File.ReadAllText(LogPath + ".1"));
		Assert.True(new FileInfo(LogPath).Length < SchemaAuditLog.MaxBytes, "新文件应从头开始");
		Assert.Contains("schemaVersion 1 -> 2", File.ReadAllText(LogPath));
		// 只留一代：再追加不会再产生 .2
		SchemaAuditLog.ClockOverrideForTest = () => At(1);
		SchemaAuditLog.Append(_configPath, 3, 1, "write-refused CONFIG-SCHEMA-FUTURE");
		Assert.False(File.Exists(LogPath + ".2"));
	}

	[Fact]
	public void AuditFailure_DoesNotThrow()
	{
		string badPath = Path.Combine(_dir, "no-such-dir", "deeper", "config.json");
		SchemaAuditLog.ClockOverrideForTest = () => At(0);
		Exception? captured = Record.Exception(() => SchemaAuditLog.Append(badPath, 1, 2, "migrated"));
		Assert.Null(captured);
	}
}
