using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Pineglow.Launcher.Services;

/// <summary>只允许打包的白名单设置字段（不含令牌、密钥、路径、账号等）。</summary>
public sealed record SupportBundleSettings(
	string DownloadSource,
	bool UseMirror,
	int MaxMemoryMb,
	bool UseAutoMemory,
	int WindowWidth,
	int WindowHeight);

/// <summary>脱敏诊断包的调用输入；全部为已挑选的 allowlist 字段，不接受原始 AppConfig。</summary>
public sealed record SupportBundleInput(
	string LauncherVersion,
	string Runtime,
	string InstanceSummary,
	string RecentReport,
	string LogTail,
	SupportBundleSettings Settings,
	DateTimeOffset GeneratedAt);

public sealed record SupportBundleItem(string Path, int Bytes, IReadOnlyDictionary<string, int> Redactions);

public sealed record SupportBundleManifest(
	int SchemaVersion,
	string Bundle,
	DateTimeOffset GeneratedAt,
	string LauncherVersion,
	string Runtime,
	bool GeneratedLocally,
	bool Uploaded,
	IReadOnlyList<SupportBundleItem> Included,
	IReadOnlyList<string> Excluded);

public sealed record SupportBundleArtifacts(byte[] ZipBytes, string FileName, SupportBundleManifest Manifest);

/// <summary>
/// R4 / W1-3：本地一键脱敏诊断包。
/// <para>
/// 设计边界：只按白名单收集有限项；每个文本先经 <see cref="DiagnosticRedactor"/> 再补遮邮箱，
/// 并统计每类脱敏次数写入 manifest；只写内存 ZIP，**零网络、零上传**；不读原始配置文件，
/// 因此账号令牌 / API Key / 完整存档永远不会进入包内。
/// </para>
/// </summary>
public static class SupportBundleService
{
	public const int SchemaVersion = 1;
	public const int MaxLogChars = 24000;
	public const int MaxReportChars = 80000;
	public const int MaxSummaryChars = 4000;

	private static readonly Regex EmailPattern = new(@"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}", RegexOptions.Compiled);

	// 诊断包自己的第一道闸：整段吞掉 "Authorization: Bearer <token>" / "password=..."，
	// 避免共享脱敏器把 "Bearer" 当成值、把后面的真实令牌漏在外面（测试实测踩过）。
	private static readonly (string Category, string Placeholder, Regex Pattern)[] SecretPrePass =
	{
		("token", "[REDACTED_TOKEN]", new Regex(@"(?i)\bauthorization\b\s*[:=]\s*(?:bearer\s+)?[A-Za-z0-9._\-]{6,}", RegexOptions.Compiled)),
		("token", "[REDACTED_TOKEN]", new Regex(@"(?i)\bbearer\s+[A-Za-z0-9._\-]{6,}", RegexOptions.Compiled)),
		("token", "[REDACTED_TOKEN]", new Regex(@"(?i)\b(?:access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token)\b\s*[=:]\s*[A-Za-z0-9._\-]{6,}", RegexOptions.Compiled)),
		("api_key", "[REDACTED_API_KEY]", new Regex(@"(?i)\b(?:api[_-]?key|apikey|secret|password|passwd|pwd)\b\s*[=:]\s*[^\s""'<>]{4,}", RegexOptions.Compiled)),
		("api_key", "[REDACTED_API_KEY]", new Regex(@"\bsk-[A-Za-z0-9_\-]{8,}", RegexOptions.Compiled)),
	};

	/// <summary>明确排除项：既写进 manifest 也用于 UI 预览（导出前列明包含/不包含什么）。</summary>
	public static IReadOnlyList<string> ExcludedItems { get; } = new[]
	{
		"账号令牌、刷新令牌与邮箱",
		"AI / CurseForge 等 API Key 与密码",
		"聊天记录与服务器地址",
		"截图与世界存档原文件",
		"完整原始日志（仅包含脱敏后的末尾片段）"
	};

	/// <summary>只生成清单（供导出前预览），不构造 ZIP。</summary>
	public static SupportBundleManifest Preview(SupportBundleInput input)
	{
		if (input == null) throw new ArgumentNullException(nameof(input));
		DateTimeOffset generatedAt = input.GeneratedAt == default ? DateTimeOffset.UtcNow : input.GeneratedAt;

		Dictionary<string, object?> settings = new(StringComparer.Ordinal)
		{
			["downloadSource"] = RedactLine(input.Settings?.DownloadSource, 64),
			["useMirror"] = input.Settings?.UseMirror ?? false,
			["maxMemoryMb"] = input.Settings?.MaxMemoryMb ?? 0,
			["useAutoMemory"] = input.Settings?.UseAutoMemory ?? false,
			["windowWidth"] = input.Settings?.WindowWidth ?? 0,
			["windowHeight"] = input.Settings?.WindowHeight ?? 0,
		};

		List<SupportBundleItem> items = new();
		Dictionary<string, int> summaryCounts = new(StringComparer.OrdinalIgnoreCase);

		string runtime = RedactText(input.Runtime, 200, takeTail: false, summaryCounts);
		string instanceSummary = RedactText(input.InstanceSummary, MaxSummaryChars, takeTail: false, summaryCounts);
		string launcherVersion = SanitizePlain(input.LauncherVersion, 64);

		Dictionary<string, object?> summaryPayload = new(StringComparer.Ordinal)
		{
			["schemaVersion"] = SchemaVersion,
			["launcherVersion"] = launcherVersion,
			["runtime"] = runtime,
			["instances"] = instanceSummary,
			["settings"] = settings,
			["redactions"] = RedactionCounts(summaryCounts),
			["note"] = "本诊断包只在本地生成，未上传；只包含白名单字段与脱敏文本。"
		};
		AddJsonItem(items, "summary.json", summaryPayload);

		if (!string.IsNullOrWhiteSpace(input.RecentReport))
		{
			Dictionary<string, int> counts = new(StringComparer.OrdinalIgnoreCase);
			string text = RedactText(input.RecentReport, MaxReportChars, takeTail: false, counts);
			AddTextItem(items, "recent-diagnostic-report.md", text, counts);
		}

		if (!string.IsNullOrWhiteSpace(input.LogTail))
		{
			Dictionary<string, int> counts = new(StringComparer.OrdinalIgnoreCase);
			string text = RedactText(input.LogTail, MaxLogChars, takeTail: true, counts);
			AddTextItem(items, "logs/log-tail.txt", text, counts);
		}

		return new SupportBundleManifest(
			SchemaVersion,
			"pineglow-support-bundle",
			generatedAt,
			launcherVersion,
			runtime,
			GeneratedLocally: true,
			Uploaded: false,
			Included: items,
			Excluded: ExcludedItems);
	}

	/// <summary>生成内存 ZIP：manifest.json + 预览清单中的各项。调用方负责保存/提供下载，本方法不发网络请求。</summary>
	public static SupportBundleArtifacts Build(SupportBundleInput input)
	{
		SupportBundleManifest manifest = Preview(input);
		byte[] manifestBytes = JsonSerializer.SerializeToUtf8Bytes(manifest, JsonOpts);

		// 重新生成同样内容的条目字节（Preview 只返回清单与大小，这里直接按同一规则取内容）。
		// 为保持单一真源，重建一次内部内容列表；条目顺序与 manifest.Included 必须一致。
		List<(string Path, byte[] Bytes)> entries = BuildEntries(input, manifest);

		using MemoryStream ms = new();
		using (ZipArchive zip = new(ms, ZipArchiveMode.Create, leaveOpen: true))
		{
			foreach ((string path, byte[] bytes) in entries)
			{
				ZipArchiveEntry entry = zip.CreateEntry(path, CompressionLevel.Optimal);
				entry.LastWriteTime = manifest.GeneratedAt.ToUniversalTime();
				using Stream stream = entry.Open();
				stream.Write(bytes, 0, bytes.Length);
			}
			ZipArchiveEntry manifestEntry = zip.CreateEntry("manifest.json", CompressionLevel.Optimal);
			manifestEntry.LastWriteTime = manifest.GeneratedAt.ToUniversalTime();
			using (Stream stream = manifestEntry.Open())
			{
				stream.Write(manifestBytes, 0, manifestBytes.Length);
			}
		}

		string fileName = "pineglow-support-" + manifest.GeneratedAt.ToUniversalTime().ToString("yyyyMMdd-HHmmss") + ".zip";
		return new SupportBundleArtifacts(ms.ToArray(), fileName, manifest);
	}

	private static readonly JsonSerializerOptions JsonOpts = new()
	{
		PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
		WriteIndented = true,
		Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
	};

	private static List<(string Path, byte[] Bytes)> BuildEntries(SupportBundleInput input, SupportBundleManifest manifest)
	{
		List<(string Path, byte[] Bytes)> entries = new();
		Dictionary<string, int> summaryCounts = new(StringComparer.OrdinalIgnoreCase);
		string runtime = RedactText(input.Runtime, 200, takeTail: false, summaryCounts);
		string instanceSummary = RedactText(input.InstanceSummary, MaxSummaryChars, takeTail: false, summaryCounts);

		Dictionary<string, object?> settings = new(StringComparer.Ordinal)
		{
			["downloadSource"] = RedactLine(input.Settings?.DownloadSource, 64),
			["useMirror"] = input.Settings?.UseMirror ?? false,
			["maxMemoryMb"] = input.Settings?.MaxMemoryMb ?? 0,
			["useAutoMemory"] = input.Settings?.UseAutoMemory ?? false,
			["windowWidth"] = input.Settings?.WindowWidth ?? 0,
			["windowHeight"] = input.Settings?.WindowHeight ?? 0,
		};
		Dictionary<string, object?> summaryPayload = new(StringComparer.Ordinal)
		{
			["schemaVersion"] = SchemaVersion,
			["launcherVersion"] = manifest.LauncherVersion,
			["runtime"] = runtime,
			["instances"] = instanceSummary,
			["settings"] = settings,
			["redactions"] = RedactionCounts(summaryCounts),
			["note"] = "本诊断包只在本地生成，未上传；只包含白名单字段与脱敏文本。"
		};
		entries.Add(("summary.json", Encoding.UTF8.GetBytes(JsonSerializer.Serialize(summaryPayload, JsonOpts))));

		if (!string.IsNullOrWhiteSpace(input.RecentReport))
		{
			Dictionary<string, int> counts = new(StringComparer.OrdinalIgnoreCase);
			entries.Add(("recent-diagnostic-report.md", Encoding.UTF8.GetBytes(RedactText(input.RecentReport, MaxReportChars, takeTail: false, counts))));
		}
		if (!string.IsNullOrWhiteSpace(input.LogTail))
		{
			Dictionary<string, int> counts = new(StringComparer.OrdinalIgnoreCase);
			entries.Add(("logs/log-tail.txt", Encoding.UTF8.GetBytes(RedactText(input.LogTail, MaxLogChars, takeTail: true, counts))));
		}
		return entries;
	}

	private static void AddJsonItem(List<SupportBundleItem> items, string path, object payload)
	{
		byte[] bytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(payload, JsonOpts));
		items.Add(new SupportBundleItem(path, bytes.Length, new Dictionary<string, int>()));
	}

	private static void AddTextItem(List<SupportBundleItem> items, string path, string text, Dictionary<string, int> counts)
	{
		byte[] bytes = Encoding.UTF8.GetBytes(text);
		items.Add(new SupportBundleItem(path, bytes.Length, RedactionCounts(counts)));
	}

	private static IReadOnlyDictionary<string, int> RedactionCounts(Dictionary<string, int> counts)
	{
		return counts.Where(kv => kv.Value > 0)
			.OrderBy(kv => kv.Key, StringComparer.Ordinal)
			.ToDictionary(kv => kv.Key, kv => kv.Value, StringComparer.Ordinal);
	}

	/// <summary>先裁长度，再走共享脱敏器，最后补遮邮箱；返回纯文本并累计计数。</summary>
	private static string RedactText(string? raw, int maxChars, bool takeTail, Dictionary<string, int> counts)
	{
		if (string.IsNullOrEmpty(raw)) return string.Empty;
		string text = raw!;
		if (text.Length > maxChars) text = takeTail ? text.Substring(text.Length - maxChars) : text.Substring(0, maxChars);

		foreach ((string category, string placeholder, Regex pattern) in SecretPrePass)
		{
			int hits = pattern.Matches(text).Count;
			if (hits == 0) continue;
			text = pattern.Replace(text, placeholder);
			counts[category] = counts.TryGetValue(category, out int prior) ? prior + hits : hits;
		}

		string redacted = DiagnosticRedactor.Redact(text, out Dictionary<string, int> sharedCounts);
		foreach (KeyValuePair<string, int> kv in sharedCounts)
		{
			counts[kv.Key] = counts.TryGetValue(kv.Key, out int prev) ? prev + kv.Value : kv.Value;
		}

		int emails = EmailPattern.Matches(redacted).Count;
		if (emails > 0)
		{
			redacted = EmailPattern.Replace(redacted, "[REDACTED_EMAIL]");
			counts["email"] = counts.TryGetValue("email", out int prevEmail) ? prevEmail + emails : emails;
		}
		return redacted;
	}

	private static string RedactLine(string? raw, int maxChars)
	{
		Dictionary<string, int> counts = new(StringComparer.OrdinalIgnoreCase);
		return RedactText(raw, maxChars, takeTail: false, counts).Replace("\r", " ").Replace("\n", " ").Trim();
	}

	private static string SanitizePlain(string? raw, int maxChars)
	{
		if (string.IsNullOrEmpty(raw)) return string.Empty;
		string s = raw!.Trim();
		return s.Length <= maxChars ? s : s.Substring(0, maxChars);
	}
}
