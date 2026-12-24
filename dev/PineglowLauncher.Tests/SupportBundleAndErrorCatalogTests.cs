using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Text.Json;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// R4 / W1-3：错误码目录、日志归类与本地脱敏诊断包的可判定测试。
/// 全部在内存中执行：不启动 HTTP、不读真实配置、不发网络请求。
/// </summary>
public class SupportBundleAndErrorCatalogTests
{
	private static SupportBundleInput MakeInput(string? logTail = null, string? recentReport = null, DateTimeOffset? at = null)
	{
		return new SupportBundleInput(
			LauncherVersion: "1.6.6",
			Runtime: ".NET 10 · X64 · OS X64",
			InstanceSummary: "2 个实例：Fabric 优化包（MC 1.21.1 · Fabric）、原版 1.21.1（MC 1.21.1 · Vanilla）",
			RecentReport: recentReport ?? string.Empty,
			LogTail: logTail ?? string.Empty,
			Settings: new SupportBundleSettings("official", false, 4096, true, 1280, 720),
			GeneratedAt: at ?? new DateTimeOffset(2026, 12, 25, 3, 0, 0, TimeSpan.Zero));
	}

	[Fact]
	public void Catalog_HasUniqueCodes_AtMostTwoActions_AndCoversRequiredFamilies()
	{
		IReadOnlyList<SupportErrorDefinition> all = SupportErrorCatalog.All;
		Assert.True(all.Count >= 12, "目录应覆盖至少 12 个错误码");
		Assert.Equal(all.Count, all.Select(e => e.Code).Distinct(StringComparer.Ordinal).Count());

		foreach (SupportErrorDefinition entry in all)
		{
			Assert.False(string.IsNullOrWhiteSpace(entry.Code));
			Assert.False(string.IsNullOrWhiteSpace(entry.Title));
			Assert.False(string.IsNullOrWhiteSpace(entry.Summary));
			Assert.InRange(entry.PossibleCauses.Count, 1, 3);
			Assert.InRange(entry.Actions.Count, 1, SupportErrorCatalog.MaxActions);
			Assert.Equal(entry.Actions.Count, entry.Actions.Select(a => a.Key).Distinct(StringComparer.Ordinal).Count());
			foreach (SupportErrorAction action in entry.Actions)
			{
				Assert.False(string.IsNullOrWhiteSpace(action.Key));
				Assert.False(string.IsNullOrWhiteSpace(action.Label));
				Assert.False(string.IsNullOrWhiteSpace(action.Hint));
			}
		}

		foreach (string family in new[] { "network", "auth", "java", "memory", "mods", "filesystem", "integrity", "webview2" })
		{
			Assert.Contains(all, e => e.Family == family);
		}

		SupportErrorDefinition? wv1 = SupportErrorCatalog.Find(" pg-wv2-001 ");
		Assert.NotNull(wv1);
		Assert.Equal("PG-WV2-001", wv1!.Code);
		Assert.Equal("PG-WV2-002", SupportErrorCatalog.Find("PG-WV2-002")?.Code);
		Assert.Null(SupportErrorCatalog.Find("PG-NOPE-999"));
		Assert.Null(SupportErrorCatalog.Find(null));
	}

	[Theory]
	[InlineData("HTTP 429 Too Many Requests from cdn", "PG-NET-429")]
	[InlineData("System.Net.Http.HttpRequestException: 请求超时", "PG-NET-002")]
	[InlineData("java.lang.OutOfMemoryError: Java heap space", "PG-MEM-001")]
	[InlineData("java.lang.UnsupportedClassVersionError: requires Java 21", "PG-JAVA-002")]
	[InlineData("未找到可用的 Java 运行时", "PG-JAVA-001")]
	[InlineData("Missing or unsupported mod dependency: fabric-api", "PG-MOD-001")]
	[InlineData("The process cannot access the file because it is being used by another process", "PG-FILE-001")]
	[InlineData("There is not enough space on the disk.", "PG-DISK-001")]
	[InlineData("SHA-1 checksum mismatch for libraries/foo.jar", "PG-INTEGRITY-001")]
	[InlineData("CoreWebView2 initialization failed with 0x80070002", "PG-WV2-002")]
	[InlineData("WebView2 runtime not found on this machine", "PG-WV2-001")]
	[InlineData("Name or service not known (api.example.invalid)", "PG-NET-001")]
	[InlineData("网络不可达，无法连接下载源", "PG-NET-001")]
	public void ClassifyText_MapsKnownFailurePatternsToCatalogCodes(string text, string expectedCode)
	{
		SupportErrorDefinition? hit = SupportErrorCatalog.ClassifyText(text);
		Assert.NotNull(hit);
		Assert.Equal(expectedCode, hit!.Code);
	}

	[Theory]
	[InlineData(null)]
	[InlineData("")]
	[InlineData("   ")]
	[InlineData("Everything is fine; player joined the world.")]
	public void ClassifyText_ReturnsNullInsteadOfGuessing(string? text)
	{
		Assert.Null(SupportErrorCatalog.ClassifyText(text));
	}

	[Fact]
	public void Preview_ListsAllowlistedItems_AndIsExplicitlyLocalOnly()
	{
		SupportBundleInput input = MakeInput(
			logTail: "Starting launcher\nDone",
			recentReport: "# 诊断摘要\n全部通过");
		SupportBundleManifest manifest = SupportBundleService.Preview(input);

		Assert.Equal(SupportBundleService.SchemaVersion, manifest.SchemaVersion);
		Assert.Equal("pineglow-support-bundle", manifest.Bundle);
		Assert.True(manifest.GeneratedLocally);
		Assert.False(manifest.Uploaded);
		Assert.Equal("1.6.6", manifest.LauncherVersion);
		Assert.Equal(3, manifest.Included.Count);
		Assert.Equal(new[] { "summary.json", "recent-diagnostic-report.md", "logs/log-tail.txt" }, manifest.Included.Select(i => i.Path).ToArray());
		Assert.All(manifest.Included, i => Assert.True(i.Bytes > 0));
		Assert.True(manifest.Excluded.Count >= 4);
		Assert.Contains(manifest.Excluded, line => line.Contains("令牌"));
		Assert.Contains(manifest.Excluded, line => line.Contains("API Key"));
	}

	[Fact]
	public void Build_ProducesZipWithManifest_AndRedactsSecretsInEveryEntry()
	{
		const string secretToken = "abcSUPERSECRETtoken123456";
		const string secretApiKey = "sk-proj-SECRETKEY9876543210";
		const string secretPassword = "hunter2-secret-pass";
		const string email = "alice.person@example.com";
		const string userPath = @"C:\Users\Alice\AppData\Roaming\PineglowLauncher\config.json";

		string dirtyLog = "INFO start\n"
			+ "Authorization: Bearer " + secretToken + "\n"
			+ "api_key=" + secretApiKey + "\n"
			+ "password=" + secretPassword + "\n"
			+ "login as " + email + "\n"
			+ "reading " + userPath + "\n"
			+ "INFO done";
		string dirtyReport = "# 报告\n联系 " + email + " 或读取 " + userPath + "\n";
		SupportBundleArtifacts artifacts = SupportBundleService.Build(MakeInput(logTail: dirtyLog, recentReport: dirtyReport));

		Assert.Matches(@"^pineglow-support-\d{8}-\d{6}\.zip$", artifacts.FileName);
		Assert.Equal("pineglow-support-20261225-030000.zip", artifacts.FileName);
		Assert.True(artifacts.ZipBytes.Length > 200);

		Dictionary<string, string> entries = new(StringComparer.Ordinal);
		using (ZipArchive zip = new ZipArchive(new MemoryStream(artifacts.ZipBytes), ZipArchiveMode.Read))
		{
			foreach (ZipArchiveEntry entry in zip.Entries)
			{
				using StreamReader reader = new StreamReader(entry.Open(), Encoding.UTF8);
				entries[entry.FullName] = reader.ReadToEnd();
			}
		}

		Assert.Contains("manifest.json", entries.Keys);
		Assert.Contains("summary.json", entries.Keys);
		Assert.Contains("logs/log-tail.txt", entries.Keys);
		Assert.Contains("recent-diagnostic-report.md", entries.Keys);

		foreach (KeyValuePair<string, string> entry in entries)
		{
			Assert.DoesNotContain(secretToken, entry.Value, StringComparison.Ordinal);
			Assert.DoesNotContain(secretApiKey, entry.Value, StringComparison.Ordinal);
			Assert.DoesNotContain(secretPassword, entry.Value, StringComparison.Ordinal);
			Assert.DoesNotContain(email, entry.Value, StringComparison.OrdinalIgnoreCase);
			Assert.DoesNotContain(@"C:\Users\Alice", entry.Value, StringComparison.OrdinalIgnoreCase);
		}

		Assert.Contains("[REDACTED_TOKEN]", entries["logs/log-tail.txt"]);
		Assert.Contains("[REDACTED_API_KEY]", entries["logs/log-tail.txt"]);
		Assert.Contains("[REDACTED_EMAIL]", entries["logs/log-tail.txt"]);
		Assert.Contains("[REDACTED_PATH]", entries["logs/log-tail.txt"]);
		Assert.Contains("[REDACTED_EMAIL]", entries["recent-diagnostic-report.md"]);

		// manifest 明确写出包含项、脱敏计数与本地生成/未上传
		using JsonDocument doc = JsonDocument.Parse(entries["manifest.json"]);
		JsonElement root = doc.RootElement;
		Assert.True(root.GetProperty("generatedLocally").GetBoolean());
		Assert.False(root.GetProperty("uploaded").GetBoolean());
		Assert.Equal("pineglow-support-20261225-030000.zip", artifacts.FileName);
		Assert.Equal("1.6.6", root.GetProperty("launcherVersion").GetString());
		JsonElement included = root.GetProperty("included");
		Assert.Equal(3, included.GetArrayLength());
		JsonElement logItem = included.EnumerateArray().Single(i => i.GetProperty("path").GetString() == "logs/log-tail.txt");
		Dictionary<string, int> redactions = logItem.GetProperty("redactions").EnumerateObject().ToDictionary(p => p.Name, p => p.Value.GetInt32());
		Assert.True(redactions.TryGetValue("email", out int emailCount) && emailCount >= 1);
		Assert.True(redactions.TryGetValue("token", out int tokenCount) && tokenCount >= 1);
		Assert.True(redactions.TryGetValue("api_key", out int keyCount) && keyCount >= 1);
		Assert.True(redactions.ContainsKey("path"));

		// summary.json 只含白名单设置字段，不含任何凭据字段
		using JsonDocument summary = JsonDocument.Parse(entries["summary.json"]);
		JsonElement summaryRoot = summary.RootElement;
		Assert.Equal("official", summaryRoot.GetProperty("settings").GetProperty("downloadSource").GetString());
		Assert.Equal(4096, summaryRoot.GetProperty("settings").GetProperty("maxMemoryMb").GetInt32());
		Assert.DoesNotContain("refreshToken", entries["summary.json"], StringComparison.OrdinalIgnoreCase);
		Assert.DoesNotContain("apiKey", entries["summary.json"], StringComparison.OrdinalIgnoreCase);
	}

	[Fact]
	public void Build_TruncatesLongLogsAndReports_AndOmitsEmptyOptionalItems()
	{
		string hugeLog = new string('L', 50000) + "TAIL-MARKER";
		string hugeReport = new string('R', 90000) + "REPORT-END";
		SupportBundleArtifacts artifacts = SupportBundleService.Build(MakeInput(hugeLog, hugeReport));

		using ZipArchive zip = new ZipArchive(new MemoryStream(artifacts.ZipBytes), ZipArchiveMode.Read);
		string Read(string name)
		{
			using StreamReader sr = new StreamReader(zip.GetEntry(name)!.Open(), Encoding.UTF8);
			return sr.ReadToEnd();
		}

		string log = Read("logs/log-tail.txt");
		string report = Read("recent-diagnostic-report.md");
		Assert.Equal(SupportBundleService.MaxLogChars, log.Length);
		Assert.Contains("TAIL-MARKER", log);
		Assert.Equal(SupportBundleService.MaxReportChars, report.Length);

		SupportBundleArtifacts minimal = SupportBundleService.Build(MakeInput());
		using ZipArchive minimalZip = new ZipArchive(new MemoryStream(minimal.ZipBytes), ZipArchiveMode.Read);
		Assert.Null(minimalZip.GetEntry("logs/log-tail.txt"));
		Assert.Null(minimalZip.GetEntry("recent-diagnostic-report.md"));
		Assert.Contains(minimalZip.Entries, e => e.FullName == "manifest.json");
		Assert.Equal(new[] { "summary.json" }, minimal.Manifest.Included.Select(i => i.Path).ToArray());
	}

	[Fact]
	public void SupportRoutes_AreRegistered_OnLocalApi()
	{
		Assert.NotNull(LocalApiService.ResolveRoute("GET", new[] { "api", "support", "errors" }));
		Assert.NotNull(LocalApiService.ResolveRoute("GET", new[] { "api", "support", "bundle" }));
		Assert.NotNull(LocalApiService.ResolveRoute("GET", new[] { "api", "support", "bundle", "preview" }));
		Assert.Null(LocalApiService.ResolveRoute("POST", new[] { "api", "support", "bundle" }));
	}
}
