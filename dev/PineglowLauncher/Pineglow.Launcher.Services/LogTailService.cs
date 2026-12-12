using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;

namespace Pineglow.Launcher.Services;

/// <summary>单条已分级日志行（供日志查看器按级别着色与过滤）。</summary>
public sealed record LogTailEntry(string Level, string Text);

/// <summary>只读日志尾部读取结果；不触碰写盘，不向客户端暴露宿主机敏感绝对路径。</summary>
public sealed class LogTailResult
{
	public bool Exists { get; init; }
	/// <summary>ok / missing / empty / truncated / oversized</summary>
	public string Status { get; init; } = "missing";
	public string FileName { get; init; } = string.Empty;
	public long SizeBytes { get; init; }
	public int ReadBytes { get; init; }
	public int MaxReadBytes { get; init; }
	public long OversizedLimitBytes { get; init; }
	public bool Truncated { get; init; }
	public bool Oversized { get; init; }
	public string? LastModifiedUtc { get; init; }
	public int TotalScannedLines { get; init; }
	public int MatchedLines { get; init; }
	public int ReturnedLines => Entries.Count;
	public int Limit { get; init; }
	public string Level { get; init; } = "ALL";
	public string Query { get; init; } = string.Empty;
	public IReadOnlyList<LogTailEntry> Entries { get; init; } = Array.Empty<LogTailEntry>();
	/// <summary>路径越界或遇到符号链接/重解析点时为非空错误描述（HTTP 层应返回 400/403）。</summary>
	public string? SafetyError { get; init; }
}

/// <summary>
/// T-29 只读日志尾部读取与过滤引擎。
/// <para>
/// 安全与内存边界：
///   1. 只读打开（<see cref="FileAccess.Read"/> + <see cref="FileShare.ReadWrite"/> | <see cref="FileShare.Delete"/>），
///      不创建目录、不写入任何文件、不锁死正在写日志的游戏或启动器进程；
///   2. 必须通过 <see cref="PathSafetyGuard"/> 锚定目录链校验，且目标文件不得为重解析点/符号链接；
///   3. 磁盘读取受 <c>maxReadBytes</c>（默认 512 KiB）硬顶限制，大文件只 seek 尾部，O(1) 内存；
///   4. 超过 <c>oversizedLimitBytes</c>（默认 10 MiB）时默认返回明确 <c>oversized</c> 空态，
///      仅在显式 <c>includeOversizedTail=true</c> 时读取最后一段尾部片段。
/// </para>
/// </summary>
public static class LogTailService
{
	public const int DefaultLines = 200;
	public const int MaxLines = 2000;
	public const int DefaultMaxReadBytes = 512 * 1024;
	public const long DefaultOversizedLimitBytes = 10L * 1024 * 1024;
	public const int MaxQueryLength = 200;

	/// <summary>规范化日志级别过滤词；非法值返回 false。</summary>
	public static bool TryNormalizeLevel(string? raw, out string normalized)
	{
		string value = (raw ?? string.Empty).Trim().ToUpperInvariant();
		switch (value)
		{
			case "":
			case "ALL":
				normalized = "ALL";
				return true;
			case "INFO":
				normalized = "INFO";
				return true;
			case "WARN":
			case "WARNING":
				normalized = "WARN";
				return true;
			case "ERROR":
			case "FATAL":
				normalized = "ERROR";
				return true;
			default:
				normalized = "ALL";
				return false;
		}
	}

	/// <summary>
	/// 识别单行日志的级别（兼容 Minecraft `latest.log` 与 <see cref="LauncherLog"/> 格式）。
	/// 堆栈续行继承前一条带级别日志的级别，避免按 ERROR 过滤时丢失异常堆栈。
	/// </summary>
	public static string DetectLineLevel(string line, string previousLevel)
	{
		if (string.IsNullOrEmpty(line))
		{
			return string.IsNullOrEmpty(previousLevel) ? "OTHER" : previousLevel;
		}

		// Minecraft 格式：[12:34:56] [main/ERROR]: ... 或 [Render thread/WARN] (Mod): ...
		// LauncherLog 格式：2026-12-12 12:34:56.789 [ERROR] ...
		if (ContainsToken(line, "/FATAL]") || ContainsToken(line, "[FATAL]")
			|| ContainsToken(line, "/ERROR]") || ContainsToken(line, "[ERROR]"))
		{
			return "ERROR";
		}

		if (ContainsToken(line, "/WARN]") || ContainsToken(line, "[WARN]")
			|| ContainsToken(line, "/WARNING]") || ContainsToken(line, "[WARNING]"))
		{
			return "WARN";
		}

		if (ContainsToken(line, "/INFO]") || ContainsToken(line, "[INFO]"))
		{
			return "INFO";
		}

		if (ContainsToken(line, "/DEBUG]") || ContainsToken(line, "[DEBUG]")
			|| ContainsToken(line, "/TRACE]") || ContainsToken(line, "[TRACE]"))
		{
			return "OTHER";
		}

		// 若本行带有新时间戳头但无已识别级别，不沿用上一行的级别，避免串色/误匹配。
		if (StartsWithTimestamp(line))
		{
			return "OTHER";
		}

		// 堆栈续行（\tat ...、Caused by: ...、... N more 等）继承上一条日志级别。
		return string.IsNullOrEmpty(previousLevel) ? "OTHER" : previousLevel;
	}

	/// <summary>
	/// 在已知启动器日志目录内找最新的 <c>launcher-*.log</c>（若无则回退检查同目录 <c>latest.log</c>）。
	/// 只读枚举，不创建目录或文件；若目录本身是重解析点则返回 safetyError。
	/// </summary>
	public static (string? FilePath, string? SafetyError) ResolveLauncherLogFile(string? logDir)
	{
		if (string.IsNullOrWhiteSpace(logDir) || !Directory.Exists(logDir))
		{
			return (null, null);
		}

		if (IsReparsePoint(logDir))
		{
			return (null, "启动器日志目录包含符号链接或重解析点，已拒绝读取。");
		}

		try
		{
			string? newest = Directory.EnumerateFiles(logDir, "launcher-*.log", SearchOption.TopDirectoryOnly)
				.OrderByDescending(f =>
				{
					try { return File.GetLastWriteTimeUtc(f); }
					catch { return DateTime.MinValue; }
				})
				.ThenByDescending(f => Path.GetFileName(f), StringComparer.OrdinalIgnoreCase)
				.FirstOrDefault();

			if (!string.IsNullOrEmpty(newest))
			{
				return (newest, null);
			}

			string fallback = Path.Combine(logDir, "latest.log");
			return File.Exists(fallback) ? (fallback, null) : (null, null);
		}
		catch
		{
			return (null, null);
		}
	}

	/// <summary>
	/// 在 <paramref name="anchorDir"/> 锚定范围内只读读取 <paramref name="targetFilePath"/> 尾部并过滤。
	/// </summary>
	public static LogTailResult ReadTail(
		string? anchorDir,
		string? targetFilePath,
		int limit = DefaultLines,
		string level = "ALL",
		string? query = null,
		bool includeOversizedTail = false,
		int maxReadBytes = DefaultMaxReadBytes,
		long oversizedLimitBytes = DefaultOversizedLimitBytes)
	{
		int effectiveLimit = Math.Clamp(limit, 1, MaxLines);
		string effectiveLevel = TryNormalizeLevel(level, out string normLevel) ? normLevel : "ALL";
		string effectiveQuery = (query ?? string.Empty).Trim();
		int effectiveMaxRead = Math.Max(1024, maxReadBytes);
		long effectiveOversizedLimit = Math.Max(effectiveMaxRead, oversizedLimitBytes);

		if (string.IsNullOrWhiteSpace(anchorDir) || string.IsNullOrWhiteSpace(targetFilePath))
		{
			return MissingResult(string.Empty, effectiveLimit, effectiveLevel, effectiveQuery, effectiveMaxRead, effectiveOversizedLimit);
		}

		if (!PathSafetyGuard.IsPathInside(anchorDir, targetFilePath))
		{
			return SafetyErrorResult("目标日志超出允许的日志目录范围，已拒绝读取。", effectiveLimit, effectiveLevel, effectiveQuery, effectiveMaxRead, effectiveOversizedLimit);
		}

		string fileName = Path.GetFileName(targetFilePath);
		if (!Directory.Exists(anchorDir))
		{
			return MissingResult(fileName, effectiveLimit, effectiveLevel, effectiveQuery, effectiveMaxRead, effectiveOversizedLimit);
		}

		if (IsReparsePoint(anchorDir))
		{
			return SafetyErrorResult("日志根目录包含符号链接或重解析点，已拒绝读取。", effectiveLimit, effectiveLevel, effectiveQuery, effectiveMaxRead, effectiveOversizedLimit);
		}

		string? parentDir = Path.GetDirectoryName(Path.GetFullPath(targetFilePath));
		if (string.IsNullOrEmpty(parentDir) || !Directory.Exists(parentDir))
		{
			return MissingResult(fileName, effectiveLimit, effectiveLevel, effectiveQuery, effectiveMaxRead, effectiveOversizedLimit);
		}

		if (!PathSafetyGuard.TryPinDirectoryChain(anchorDir, targetFilePath, createMissingTargetDirectory: false, out PathSafetyGuard.PinnedPath? pinned, out string pinError))
		{
			return SafetyErrorResult("日志目录安全校验失败：" + pinError, effectiveLimit, effectiveLevel, effectiveQuery, effectiveMaxRead, effectiveOversizedLimit);
		}

		using (pinned)
		{
			if (!File.Exists(targetFilePath))
			{
				return MissingResult(fileName, effectiveLimit, effectiveLevel, effectiveQuery, effectiveMaxRead, effectiveOversizedLimit);
			}

			if (IsReparsePoint(targetFilePath) || HasLinkTarget(targetFilePath))
			{
				return SafetyErrorResult("日志文件是符号链接或重解析点，已拒绝读取。", effectiveLimit, effectiveLevel, effectiveQuery, effectiveMaxRead, effectiveOversizedLimit);
			}

			try
			{
				using var fs = new FileStream(targetFilePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
				long sizeBytes = fs.Length;
				string lastMod = File.GetLastWriteTimeUtc(targetFilePath).ToString("O");

				if (sizeBytes == 0)
				{
					return new LogTailResult
					{
						Exists = true,
						Status = "empty",
						FileName = fileName,
						SizeBytes = 0,
						ReadBytes = 0,
						MaxReadBytes = effectiveMaxRead,
						OversizedLimitBytes = effectiveOversizedLimit,
						Truncated = false,
						Oversized = false,
						LastModifiedUtc = lastMod,
						TotalScannedLines = 0,
						MatchedLines = 0,
						Limit = effectiveLimit,
						Level = effectiveLevel,
						Query = effectiveQuery,
						Entries = Array.Empty<LogTailEntry>()
					};
				}

				bool oversized = sizeBytes > effectiveOversizedLimit;
				if (oversized && !includeOversizedTail)
				{
					return new LogTailResult
					{
						Exists = true,
						Status = "oversized",
						FileName = fileName,
						SizeBytes = sizeBytes,
						ReadBytes = 0,
						MaxReadBytes = effectiveMaxRead,
						OversizedLimitBytes = effectiveOversizedLimit,
						Truncated = true,
						Oversized = true,
						LastModifiedUtc = lastMod,
						TotalScannedLines = 0,
						MatchedLines = 0,
						Limit = effectiveLimit,
						Level = effectiveLevel,
						Query = effectiveQuery,
						Entries = Array.Empty<LogTailEntry>()
					};
				}

				bool truncated = sizeBytes > effectiveMaxRead;
				int toRead = (int)Math.Min(sizeBytes, effectiveMaxRead);
				if (truncated)
				{
					fs.Seek(-toRead, SeekOrigin.End);
				}

				byte[] buffer = new byte[toRead];
				int totalRead = 0;
				while (totalRead < toRead)
				{
					int n = fs.Read(buffer, totalRead, toRead - totalRead);
					if (n <= 0) break;
					totalRead += n;
				}

				string text = DecodeTailText(buffer, totalRead, truncated);
				List<string> rawLines = SplitLines(text);

				if (rawLines.Count == 0 && !truncated)
				{
					return new LogTailResult
					{
						Exists = true,
						Status = "empty",
						FileName = fileName,
						SizeBytes = sizeBytes,
						ReadBytes = totalRead,
						MaxReadBytes = effectiveMaxRead,
						OversizedLimitBytes = effectiveOversizedLimit,
						Truncated = false,
						Oversized = oversized,
						LastModifiedUtc = lastMod,
						TotalScannedLines = 0,
						MatchedLines = 0,
						Limit = effectiveLimit,
						Level = effectiveLevel,
						Query = effectiveQuery,
						Entries = Array.Empty<LogTailEntry>()
					};
				}

				var matched = new List<LogTailEntry>(Math.Min(rawLines.Count, effectiveLimit));
				string prevLevel = "OTHER";
				int matchedCount = 0;
				foreach (string line in rawLines)
				{
					string lineLevel = DetectLineLevel(line, prevLevel);
					prevLevel = lineLevel;

					if (effectiveLevel != "ALL" && !string.Equals(lineLevel, effectiveLevel, StringComparison.Ordinal))
					{
						continue;
					}

					if (!string.IsNullOrEmpty(effectiveQuery)
						&& line.IndexOf(effectiveQuery, StringComparison.OrdinalIgnoreCase) < 0)
					{
						continue;
					}

					matchedCount++;
					matched.Add(new LogTailEntry(lineLevel, line));
				}

				IReadOnlyList<LogTailEntry> tailEntries = matched.Count > effectiveLimit
					? matched.GetRange(matched.Count - effectiveLimit, effectiveLimit)
					: matched;

				string status = oversized ? "oversized" : (truncated ? "truncated" : "ok");
				return new LogTailResult
				{
					Exists = true,
					Status = status,
					FileName = fileName,
					SizeBytes = sizeBytes,
					ReadBytes = totalRead,
					MaxReadBytes = effectiveMaxRead,
					OversizedLimitBytes = effectiveOversizedLimit,
					Truncated = truncated,
					Oversized = oversized,
					LastModifiedUtc = lastMod,
					TotalScannedLines = rawLines.Count,
					MatchedLines = matchedCount,
					Limit = effectiveLimit,
					Level = effectiveLevel,
					Query = effectiveQuery,
					Entries = tailEntries
				};
			}
			catch (FileNotFoundException)
			{
				return MissingResult(fileName, effectiveLimit, effectiveLevel, effectiveQuery, effectiveMaxRead, effectiveOversizedLimit);
			}
			catch (DirectoryNotFoundException)
			{
				return MissingResult(fileName, effectiveLimit, effectiveLevel, effectiveQuery, effectiveMaxRead, effectiveOversizedLimit);
			}
		}
	}

	private static LogTailResult MissingResult(string fileName, int limit, string level, string query, int maxReadBytes, long oversizedLimitBytes) =>
		new()
		{
			Exists = false,
			Status = "missing",
			FileName = fileName,
			SizeBytes = 0,
			ReadBytes = 0,
			MaxReadBytes = maxReadBytes,
			OversizedLimitBytes = oversizedLimitBytes,
			Truncated = false,
			Oversized = false,
			LastModifiedUtc = null,
			TotalScannedLines = 0,
			MatchedLines = 0,
			Limit = limit,
			Level = level,
			Query = query,
			Entries = Array.Empty<LogTailEntry>()
		};

	private static LogTailResult SafetyErrorResult(string error, int limit, string level, string query, int maxReadBytes, long oversizedLimitBytes) =>
		new()
		{
			Exists = false,
			Status = "missing",
			MaxReadBytes = maxReadBytes,
			OversizedLimitBytes = oversizedLimitBytes,
			Limit = limit,
			Level = level,
			Query = query,
			SafetyError = error
		};

	private static string DecodeTailText(byte[] buffer, int length, bool truncated)
	{
		if (length <= 0) return string.Empty;
		int offset = 0;
		// 截断读取落到文件中间时，跳过到首个换行符之后，避免把半个 UTF-8 字符或半行残片端给前端。
		if (truncated)
		{
			int nl = Array.IndexOf(buffer, (byte)'\n', 0, length);
			if (nl >= 0 && nl + 1 < length)
			{
				offset = nl + 1;
			}
		}
		else if (length >= 3 && buffer[0] == 0xEF && buffer[1] == 0xBB && buffer[2] == 0xBF)
		{
			offset = 3;
		}

		return Encoding.UTF8.GetString(buffer, offset, length - offset);
	}

	private static List<string> SplitLines(string text)
	{
		var lines = new List<string>();
		if (string.IsNullOrEmpty(text)) return lines;

		string[] parts = text.Split('\n');
		int count = parts.Length;
		// 末尾换行产生的最后一条空串不算一行。
		if (count > 0 && parts[count - 1].Length == 0)
		{
			count--;
		}

		bool anyNonWhitespace = false;
		for (int i = 0; i < count; i++)
		{
			string line = parts[i].EndsWith('\r') ? parts[i].Substring(0, parts[i].Length - 1) : parts[i];
			if (!string.IsNullOrWhiteSpace(line)) anyNonWhitespace = true;
			lines.Add(line);
		}

		return anyNonWhitespace ? lines : new List<string>();
	}

	private static bool ContainsToken(string line, string token) =>
		line.IndexOf(token, StringComparison.OrdinalIgnoreCase) >= 0;

	private static bool StartsWithTimestamp(string line)
	{
		if (line.Length >= 10 && char.IsDigit(line[0]) && char.IsDigit(line[1]) && char.IsDigit(line[2]) && char.IsDigit(line[3])
			&& line[4] == '-' && char.IsDigit(line[5]) && char.IsDigit(line[6]) && line[7] == '-')
		{
			return true;
		}

		if (line.Length >= 10 && line[0] == '[' && char.IsDigit(line[1]) && char.IsDigit(line[2]) && line[3] == ':'
			&& char.IsDigit(line[4]) && char.IsDigit(line[5]) && line[6] == ':')
		{
			return true;
		}

		return false;
	}

	private static bool IsReparsePoint(string path)
	{
		try
		{
			return (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0;
		}
		catch
		{
			return true;
		}
	}

	private static bool HasLinkTarget(string filePath)
	{
		try
		{
			return File.ResolveLinkTarget(filePath, returnFinalTarget: true) != null;
		}
		catch
		{
			return true;
		}
	}
}
