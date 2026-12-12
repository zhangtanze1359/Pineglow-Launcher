using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-29 只读日志查看器路由与安全边界测试：
/// 覆盖启动器日志、游戏实例 latest.log、行数/级别/关键字过滤、堆栈继承、
/// 不存在/空/截断/超大状态、自定义路径参数拒绝、路径穿越/重解析点防线与只读不写盘保证。
/// </summary>
[Collection("LocalApiService")]
public sealed class LogViewerRouteTests : IAsyncLifetime
{
	private const string InstanceA = "log-inst-a";
	private const string InstanceB = "log-inst-b";

	private LocalApiTestHarness _harness = null!;
	private string _root = string.Empty;
	private string _launcherLogsDir = string.Empty;
	private string _gameDirA = string.Empty;
	private string _gameDirB = string.Empty;

	private Func<string>? _prevLauncherLogOverride;
	private long? _prevOversizedLimitOverride;
	private int? _prevMaxReadBytesOverride;

	public async Task InitializeAsync()
	{
		_root = Path.Combine(Path.GetTempPath(), "pg-log-viewer-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		_launcherLogsDir = Path.Combine(_root, "launcher-logs");
		_gameDirA = Path.Combine(_root, "game-a");
		_gameDirB = Path.Combine(_root, "game-b");
		Directory.CreateDirectory(_launcherLogsDir);
		Directory.CreateDirectory(_gameDirA);
		Directory.CreateDirectory(_gameDirB);

		_prevLauncherLogOverride = LocalApiService.LauncherLogDirectoryOverrideForTest;
		_prevOversizedLimitOverride = LocalApiService.LogOversizedLimitOverrideForTest;
		_prevMaxReadBytesOverride = LocalApiService.LogMaxReadBytesOverrideForTest;
		LocalApiService.LauncherLogDirectoryOverrideForTest = () => _launcherLogsDir;
		LocalApiService.LogOversizedLimitOverrideForTest = null;
		LocalApiService.LogMaxReadBytesOverrideForTest = null;

		var config = new AppConfig
		{
			GameDirectory = _gameDirA,
			SelectedInstanceId = InstanceA,
			Instances = new List<GameInstance>
			{
				new() { Id = InstanceA, Name = "测试实例 A", GameDirectory = _gameDirA, LoaderType = "Fabric", MinecraftVersion = "1.21.1" },
				new() { Id = InstanceB, Name = "测试实例 B", GameDirectory = _gameDirB, LoaderType = "Vanilla", MinecraftVersion = "1.20.4" }
			}
		};
		_harness = await LocalApiTestHarness.StartAsync(config);
	}

	public async Task DisposeAsync()
	{
		LocalApiService.LauncherLogDirectoryOverrideForTest = _prevLauncherLogOverride;
		LocalApiService.LogOversizedLimitOverrideForTest = _prevOversizedLimitOverride;
		LocalApiService.LogMaxReadBytesOverrideForTest = _prevMaxReadBytesOverride;
		await _harness.DisposeAsync();
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	[Fact]
	public async Task LogTail_WithoutSessionToken_Returns401()
	{
		using var req = new HttpRequestMessage(HttpMethod.Get, "/api/logs/tail?source=launcher");
		using HttpResponseMessage resp = await _harness.Client.SendAsync(req);

		Assert.Equal(401, (int)resp.StatusCode);
	}

	[Fact]
	public async Task LogTail_LauncherSource_ReadsNewestLauncherLogAndClassifiesLevels()
	{
		string older = Path.Combine(_launcherLogsDir, "launcher-20261210.log");
		string newer = Path.Combine(_launcherLogsDir, "launcher-20261212.log");
		File.WriteAllText(older, "2026-12-10 10:00:00.000 [INFO] old-day-entry\n");
		File.SetLastWriteTimeUtc(older, new DateTime(2026, 12, 10, 10, 0, 0, DateTimeKind.Utc));
		File.WriteAllText(newer, string.Join("\n", new[]
		{
			"2026-12-12 12:00:01.000 [INFO] [LocalApi] 启动完成",
			"2026-12-12 12:00:02.000 [WARN] 镜像延迟偏高",
			"2026-12-12 12:00:03.000 [ERROR] 下载校验失败"
		}) + "\n");
		File.SetLastWriteTimeUtc(newer, new DateTime(2026, 12, 12, 12, 0, 5, DateTimeKind.Utc));

		var (status, body) = await _harness.SendAsync(HttpMethod.Get, "/api/logs/tail?source=launcher&lines=200");

		Assert.Equal(200, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		JsonElement root = doc.RootElement;
		Assert.True(root.GetProperty("ok").GetBoolean());
		Assert.True(root.GetProperty("exists").GetBoolean());
		Assert.Equal("ok", root.GetProperty("status").GetString());
		Assert.Equal("launcher-20261212.log", root.GetProperty("fileName").GetString());
		Assert.Equal(3, root.GetProperty("returnedLines").GetInt32());

		JsonElement entries = root.GetProperty("entries");
		Assert.Equal("INFO", entries[0].GetProperty("level").GetString());
		Assert.Equal("WARN", entries[1].GetProperty("level").GetString());
		Assert.Equal("ERROR", entries[2].GetProperty("level").GetString());
		Assert.DoesNotContain("old-day-entry", body);
	}

	[Fact]
	public async Task LogTail_GameSource_IsolatesByInstanceId_AndSupportsTailLimit()
	{
		string logsA = Path.Combine(_gameDirA, "logs");
		string logsB = Path.Combine(_gameDirB, "logs");
		Directory.CreateDirectory(logsA);
		Directory.CreateDirectory(logsB);
		File.WriteAllText(Path.Combine(logsA, "latest.log"), "[10:00:00] [main/INFO]: from-instance-A\n");

		var linesB = Enumerable.Range(1, 12)
			.Select(i => $"[11:00:{i:D2}] [main/INFO]: from-instance-B line-{i}")
			.ToArray();
		File.WriteAllText(Path.Combine(logsB, "latest.log"), string.Join("\n", linesB) + "\n");

		var (status, body) = await _harness.SendAsync(HttpMethod.Get, $"/api/logs/tail?source=game&instanceId={InstanceB}&lines=4");

		Assert.Equal(200, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		JsonElement root = doc.RootElement;
		Assert.Equal("game", root.GetProperty("source").GetString());
		Assert.Equal(InstanceB, root.GetProperty("instanceId").GetString());
		Assert.Equal("latest.log", root.GetProperty("fileName").GetString());
		Assert.Equal(12, root.GetProperty("totalScannedLines").GetInt32());
		Assert.Equal(12, root.GetProperty("matchedLines").GetInt32());
		Assert.Equal(4, root.GetProperty("returnedLines").GetInt32());

		string[] returned = root.GetProperty("entries").EnumerateArray()
			.Select(e => e.GetProperty("text").GetString() ?? string.Empty).ToArray();
		Assert.Equal(new[]
		{
			"[11:00:09] [main/INFO]: from-instance-B line-9",
			"[11:00:10] [main/INFO]: from-instance-B line-10",
			"[11:00:11] [main/INFO]: from-instance-B line-11",
			"[11:00:12] [main/INFO]: from-instance-B line-12",
		}, returned);
	}

	[Fact]
	public async Task LogTail_LevelAndKeywordFilters_KeepStackTraceLinesUnderError()
	{
		string logsA = Path.Combine(_gameDirA, "logs");
		Directory.CreateDirectory(logsA);
		File.WriteAllText(Path.Combine(logsA, "latest.log"), string.Join("\n", new[]
		{
			"[12:00:01] [main/INFO]: Loading Sodium 0.6.0",
			"[12:00:02] [Render thread/WARN]: Sodium option deprecated",
			"[12:00:03] [main/ERROR]: Failed to initialize Sodium renderer",
			"\tat net.caffeinemc.mods.sodium.Renderer.init(Renderer.java:42)",
			"Caused by: java.lang.IllegalStateException: GL context missing",
			"[12:00:04] [main/FATAL]: Uncaught exception in Sodium tick",
			"[12:00:05] [main/INFO]: Shutdown complete"
		}) + "\n");

		var (errStatus, errBody) = await _harness.SendAsync(HttpMethod.Get, $"/api/logs/tail?source=game&instanceId={InstanceA}&level=ERROR");
		Assert.Equal(200, errStatus);
		using (JsonDocument doc = JsonDocument.Parse(errBody))
		{
			JsonElement entries = doc.RootElement.GetProperty("entries");
			Assert.Equal(4, entries.GetArrayLength());
			Assert.All(entries.EnumerateArray(), e => Assert.Equal("ERROR", e.GetProperty("level").GetString()));
			Assert.Contains("Renderer.java:42", errBody);
			Assert.Contains("Uncaught exception", errBody);
			Assert.DoesNotContain("Shutdown complete", errBody);
			Assert.DoesNotContain("option deprecated", errBody);
		}

		var (comboStatus, comboBody) = await _harness.SendAsync(HttpMethod.Get, $"/api/logs/tail?source=game&instanceId={InstanceA}&level=ERROR&q=sodium");
		Assert.Equal(200, comboStatus);
		using (JsonDocument doc = JsonDocument.Parse(comboBody))
		{
			JsonElement entries = doc.RootElement.GetProperty("entries");
			Assert.Equal(3, entries.GetArrayLength());
			Assert.DoesNotContain("GL context missing", comboBody);
		}
	}

	[Fact]
	public async Task LogTail_MissingAndEmptyFiles_ReturnExplicitStatesWithoutWritingDisk()
	{
		// 1) 不存在：gameDirA 下此时没有 logs/ 目录，读取后依然不能创建目录或文件。
		var (missStatus, missBody) = await _harness.SendAsync(HttpMethod.Get, $"/api/logs/tail?source=game&instanceId={InstanceA}");
		Assert.Equal(200, missStatus);
		using (JsonDocument doc = JsonDocument.Parse(missBody))
		{
			Assert.True(doc.RootElement.GetProperty("ok").GetBoolean());
			Assert.False(doc.RootElement.GetProperty("exists").GetBoolean());
			Assert.Equal("missing", doc.RootElement.GetProperty("status").GetString());
			Assert.Equal(0, doc.RootElement.GetProperty("entries").GetArrayLength());
		}
		Assert.False(Directory.Exists(Path.Combine(_gameDirA, "logs")), "只读接口不得顺手创建缺失的 logs 目录");

		// 2) 空文件：存在但 0 字节
		string logsDir = Path.Combine(_gameDirA, "logs");
		Directory.CreateDirectory(logsDir);
		File.WriteAllText(Path.Combine(logsDir, "latest.log"), string.Empty);

		var (emptyStatus, emptyBody) = await _harness.SendAsync(HttpMethod.Get, $"/api/logs/tail?source=game&instanceId={InstanceA}");
		Assert.Equal(200, emptyStatus);
		using (JsonDocument doc = JsonDocument.Parse(emptyBody))
		{
			Assert.True(doc.RootElement.GetProperty("exists").GetBoolean());
			Assert.Equal("empty", doc.RootElement.GetProperty("status").GetString());
			Assert.Equal(0, doc.RootElement.GetProperty("sizeBytes").GetInt64());
			Assert.Equal(0, doc.RootElement.GetProperty("entries").GetArrayLength());
		}
	}

	[Fact]
	public async Task LogTail_OversizedAndTruncatedFiles_BoundMemoryAndSupportOptInTail()
	{
		LocalApiService.LogMaxReadBytesOverrideForTest = 1024;
		LocalApiService.LogOversizedLimitOverrideForTest = 4096;

		string logsDir = Path.Combine(_gameDirA, "logs");
		Directory.CreateDirectory(logsDir);
		string logPath = Path.Combine(logsDir, "latest.log");

		// 1) 介于 1 KiB ~ 4 KiB：truncated 态（只读最后 1 KiB 且丢弃首条残行）
		var mediumLines = Enumerable.Range(1, 50)
			.Select(i => $"[12:00:{i % 60:D2}] [main/INFO]: medium-line-{i:D3} padding-payload-0123456789")
			.ToArray();
		File.WriteAllText(logPath, string.Join("\n", mediumLines) + "\n", new UTF8Encoding(false));

		var (truncStatus, truncBody) = await _harness.SendAsync(HttpMethod.Get, $"/api/logs/tail?source=game&instanceId={InstanceA}&lines=200");
		Assert.Equal(200, truncStatus);
		using (JsonDocument doc = JsonDocument.Parse(truncBody))
		{
			JsonElement root = doc.RootElement;
			Assert.Equal("truncated", root.GetProperty("status").GetString());
			Assert.True(root.GetProperty("truncated").GetBoolean());
			Assert.False(root.GetProperty("oversized").GetBoolean());
			Assert.Equal(1024, root.GetProperty("readBytes").GetInt32());
			JsonElement entries = root.GetProperty("entries");
			Assert.True(entries.GetArrayLength() > 0);
			Assert.StartsWith("[12:00:", entries[0].GetProperty("text").GetString() ?? string.Empty);
			Assert.Contains("medium-line-050", entries[entries.GetArrayLength() - 1].GetProperty("text").GetString() ?? string.Empty);
		}

		// 2) 超过 4 KiB：默认返回 oversized 空态（不读正文），显式 includeOversizedTail=1 才读最后 1 KiB
		var largeLines = Enumerable.Range(1, 150)
			.Select(i => $"[12:01:{i % 60:D2}] [main/ERROR]: oversized-line-{i:D3} padding-payload-0123456789")
			.ToArray();
		File.WriteAllText(logPath, string.Join("\n", largeLines) + "\n", new UTF8Encoding(false));

		var (overStatus, overBody) = await _harness.SendAsync(HttpMethod.Get, $"/api/logs/tail?source=game&instanceId={InstanceA}&lines=200");
		Assert.Equal(200, overStatus);
		using (JsonDocument doc = JsonDocument.Parse(overBody))
		{
			JsonElement root = doc.RootElement;
			Assert.Equal("oversized", root.GetProperty("status").GetString());
			Assert.True(root.GetProperty("oversized").GetBoolean());
			Assert.Equal(0, root.GetProperty("readBytes").GetInt32());
			Assert.Equal(0, root.GetProperty("entries").GetArrayLength());
		}

		var (optInStatus, optInBody) = await _harness.SendAsync(HttpMethod.Get, $"/api/logs/tail?source=game&instanceId={InstanceA}&lines=5&includeOversizedTail=1");
		Assert.Equal(200, optInStatus);
		using (JsonDocument doc = JsonDocument.Parse(optInBody))
		{
			JsonElement root = doc.RootElement;
			Assert.Equal("oversized", root.GetProperty("status").GetString());
			Assert.True(root.GetProperty("oversized").GetBoolean());
			Assert.Equal(1024, root.GetProperty("readBytes").GetInt32());
			Assert.Equal(5, root.GetProperty("entries").GetArrayLength());
			Assert.Contains("oversized-line-150", root.GetProperty("entries")[4].GetProperty("text").GetString() ?? string.Empty);
		}
	}

	[Fact]
	public async Task LogTail_CanReadWhileAnotherProcessIsWritingLog()
	{
		string logsDir = Path.Combine(_gameDirA, "logs");
		Directory.CreateDirectory(logsDir);
		string logPath = Path.Combine(logsDir, "latest.log");

		using var writer = new StreamWriter(new FileStream(logPath, FileMode.Create, FileAccess.Write, FileShare.ReadWrite | FileShare.Delete))
		{
			AutoFlush = true
		};
		writer.WriteLine("[12:10:00] [main/INFO]: live-game-stream-line");

		var (status, body) = await _harness.SendAsync(HttpMethod.Get, $"/api/logs/tail?source=game&instanceId={InstanceA}");

		Assert.Equal(200, status);
		Assert.Contains("live-game-stream-line", body);
	}

	[Theory]
	[InlineData("/api/logs/tail?path=C:/Windows/win.ini")]
	[InlineData("/api/logs/tail?file=../../secret.txt")]
	[InlineData("/api/logs/tail?dir=/etc")]
	[InlineData("/api/logs/tail?filename=latest.log")]
	[InlineData("/api/logs/tail?source=custom")]
	[InlineData("/api/logs/tail?source=launcher&lines=0")]
	[InlineData("/api/logs/tail?source=launcher&lines=-10")]
	[InlineData("/api/logs/tail?source=launcher&lines=abc")]
	[InlineData("/api/logs/tail?source=launcher&level=BOGUS")]
	[InlineData("/api/logs/tail?source=game&instanceId=../escape")]
	public async Task LogTail_InvalidOrArbitraryPathParameters_Return400(string url)
	{
		var (status, body) = await _harness.SendAsync(HttpMethod.Get, url);

		Assert.Equal(400, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		Assert.False(doc.RootElement.GetProperty("ok").GetBoolean());
		Assert.False(string.IsNullOrWhiteSpace(doc.RootElement.GetProperty("error").GetString()));
	}

	[Fact]
	public async Task LogTail_UnknownInstanceId_Returns404()
	{
		var (status, body) = await _harness.SendAsync(HttpMethod.Get, "/api/logs/tail?source=game&instanceId=non-existent-inst");

		Assert.Equal(404, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		Assert.False(doc.RootElement.GetProperty("ok").GetBoolean());
	}

	[Fact]
	public void LogTailService_PathOutsideAnchor_RejectedWithSafetyError()
	{
		string outside = Path.Combine(_root, "secret.txt");
		File.WriteAllText(outside, "TOP_SECRET_DATA\n");

		LogTailResult res = LogTailService.ReadTail(_gameDirA, outside, 50, "ALL", null);

		Assert.False(string.IsNullOrWhiteSpace(res.SafetyError));
		Assert.Empty(res.Entries);
	}
}
