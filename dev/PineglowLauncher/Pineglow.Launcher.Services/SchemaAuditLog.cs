using System;
using System.IO;
using System.Text;

namespace Pineglow.Launcher.Services;

/// <summary>
/// C-1 的配置 schema 审计日志（2026-12-27「审计去重/轮转」）。
///
/// <para>
/// 原来 <see cref="ConfigStore"/> 每写一次迁移/拒写就往 <c>config-migrations.log</c> 追加一行，
/// 两个问题：① 未来版本配置下每次保存都会被拒绝，同一行会无限重复；② 文件只增不减。
/// 这里做两件事，语义都写进注释，不靠调用方记：
/// </para>
/// <list type="bullet">
///   <item><b>去重</b>：与上一条**完全相同**（同 from/to/result）且在 <see cref="DedupWindow"/> 内的重复事件不落盘。
///   窗口内的重复不计数（宁可少记一条，也不假装有轮转之外的持久计数）。</item>
///   <item><b>轮转</b>：文件超过 <see cref="MaxBytes"/> 时整份改名为 <c>config-migrations.log.1</c>（只留一代），
///   再开新文件。这样既有近期证据，又不会把磁盘写满。</item>
/// </list>
/// 审计失败（磁盘拒写/占用）永远不影响配置读写——与拆分前同一立场。
/// </summary>
internal static class SchemaAuditLog
{
	/// <summary>审计文件名（与拆分前的名字一致，历史证据不丢）。</summary>
	internal const string FileName = "config-migrations.log";

	/// <summary>轮转阈值：256 KB。以每行约 80 字节估算，约 3000 条事件。</summary>
	internal const long MaxBytes = 256 * 1024;

	/// <summary>相同事件的去重窗口。</summary>
	internal static readonly TimeSpan DedupWindow = TimeSpan.FromMinutes(10);

	private static readonly object Gate = new();

	private static string _lastSignature = string.Empty;
	private static DateTimeOffset _lastAt = DateTimeOffset.MinValue;

	/// <summary>仅测试用：可替换时钟；置 null 恢复系统时间。</summary>
	internal static Func<DateTimeOffset>? ClockOverrideForTest { get; set; }

	/// <summary>仅测试用：清空去重记忆（避免用例之间互相压制）。</summary>
	internal static void ResetForTest()
	{
		lock (Gate)
		{
			_lastSignature = string.Empty;
			_lastAt = DateTimeOffset.MinValue;
		}
	}

	private static DateTimeOffset Now() => ClockOverrideForTest?.Invoke() ?? DateTimeOffset.UtcNow;

	/// <summary>追加上一条审计事件；重复/IO 失败都被静默吞掉（审计不是主流程）。</summary>
	internal static void Append(string configPath, int fromVersion, int toVersion, string result)
	{
		try
		{
			string dir = Path.GetDirectoryName(Path.GetFullPath(configPath))!;
			string logPath = Path.Combine(dir, FileName);
			string signature = fromVersion + "->" + toVersion + "|" + result;
			DateTimeOffset now = Now();

			lock (Gate)
			{
				if (signature == _lastSignature && now - _lastAt < DedupWindow && File.Exists(logPath))
				{
					// 同一事件在窗口内重复：保留首条即够，不写第二行。
					return;
				}

				RotateIfTooLarge(logPath);

				string line = now.ToString("o") + " | schemaVersion " + fromVersion + " -> " + toVersion + " | " + result + Environment.NewLine;
				File.AppendAllText(logPath, line, new UTF8Encoding(false));

				_lastSignature = signature;
				_lastAt = now;
			}
		}
		catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or NotSupportedException or ArgumentException)
		{
			// 审计写失败不能影响配置读取/写回。
		}
	}

	private static void RotateIfTooLarge(string logPath)
	{
		try
		{
			if (!File.Exists(logPath)) return;
			if (new FileInfo(logPath).Length <= MaxBytes) return;
			File.Move(logPath, logPath + ".1", overwrite: true);
		}
		catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or NotSupportedException)
		{
			// 轮转失败就继续往原文件追加：证据比整洁重要。
		}
	}
}
