using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// t53 / Issue #7 的三项卫生回归（全部**离线可跑**，不访问外网）：
/// <list type="number">
/// <item>#10 更新清单「双源并发 + 短超时 + 先到先用」，以及每源重试上限；</item>
/// <item>#10 二次写：同一个响应写第二次不得抛 InvalidOperationException（统一守卫）；</item>
/// <item>#15/#9 崩溃转储落在启动器数据目录、文件名与 JSON 时间戳统一本地时区。</item>
/// </list>
/// <para>
/// 更新相关的用例用 <c>UpdateService.ManifestFetcherForTest</c> 注入受控延迟/结果，不碰真实 Gitee/GitHub；
/// 与其它自更新用例同属 <c>LocalApiService</c> 集合（那些静态测试缝是进程级状态，不能并发改）。
/// </para>
/// </summary>
[Collection("LocalApiService")]
public class HygieneRegressionTests
{
	private static UpdateManifest Manifest(string version) => new UpdateManifest
	{
		Version = version,
		Url = "https://example.invalid/Pineglow.Launcher-" + version + "-win-x64-single-file.exe",
		Sha256 = new string('a', 64),
		Size = 1024,
		Notes = "test",
	};

	private static void RestoreFetcher()
	{
		UpdateService.ManifestFetcherForTest = null;
	}

	// ─────────────────────────── ① 双源并发选择 ───────────────────────────

	[Fact]
	public async Task 双源并发_一快一慢_采用先到的快源()
	{
		RestoreFetcher();
		var gate = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
		string slowUrl = "https://slow.invalid/update.json";
		string fastUrl = "https://fast.invalid/update.json";

		UpdateService.ManifestFetcherForTest = async (url, ct) =>
		{
			if (url == fastUrl)
			{
				await Task.Delay(30, ct);
				return Manifest("1.6.1");
			}

			// 慢源：等 gate（或调用方取消）——模拟「国内网络常态下 3.4s 的 GitHub」
			await Task.WhenAny(gate.Task, Task.Delay(Timeout.Infinite, ct));
			ct.ThrowIfCancellationRequested();
			return Manifest("9.9.9");
		};

		try
		{
			using HttpClient http = new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
			DateTime startedAt = DateTime.UtcNow;
			UpdateService.ManifestFetchResult result = await UpdateService.FetchManifestFirstAsync(
				http, new[] { slowUrl, fastUrl }, CancellationToken.None, TimeSpan.FromSeconds(5));

			Assert.True(result.Ok);
			Assert.Equal(fastUrl, result.SourceUrl);
			Assert.Equal("1.6.1", result.Manifest!.Version);
			Assert.True(result.UsedFallback, "快源在链上排第 2，应标记为 fallback 源");
			Assert.True((DateTime.UtcNow - startedAt) < TimeSpan.FromSeconds(2), "先到先用不应等慢源");
			// 慢源被取消后不再有成功记录；快源留一条 OK
			Assert.Contains(result.Attempts, a => a.Ok && a.Url == fastUrl);
			gate.TrySetResult(true);
		}
		finally
		{
			gate.TrySetResult(true);
			RestoreFetcher();
		}
	}

	[Fact]
	public async Task 双源都慢_短超时后返回失败且每源最多两次尝试()
	{
		RestoreFetcher();
		int attempts = 0;
		UpdateService.ManifestFetcherForTest = async (url, ct) =>
		{
			Interlocked.Increment(ref attempts);
			await Task.Delay(Timeout.Infinite, ct); // 永远不返回，逼出超时
			return Manifest("0.0.0");
		};

		try
		{
			using HttpClient http = new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
			DateTime startedAt = DateTime.UtcNow;
			UpdateService.ManifestFetchResult result = await UpdateService.FetchManifestFirstAsync(
				http,
				new[] { "https://a.invalid/update.json", "https://b.invalid/update.json" },
				CancellationToken.None,
				TimeSpan.FromMilliseconds(200),
				maxAttemptsPerSource: 2);
			TimeSpan elapsed = DateTime.UtcNow - startedAt;

			Assert.False(result.Ok);
			Assert.Null(result.Manifest);
			// 每源 ≤2 次（1 次 + 1 次重试）→ 两源最多 4 条尝试记录
			Assert.InRange(attempts, 1, 4);
			// 对外契约仍是「每个源一条记录」（重试次数写进 reason，不翻倍成多条源）
			Assert.Equal(2, result.Attempts.Count);
			Assert.All(result.Attempts, a => Assert.False(a.Ok));
			Assert.All(result.Attempts, a => Assert.Contains("超时", a.Reason));
			Assert.All(result.Attempts, a => Assert.Contains("共尝试 2 次", a.Reason));
			// 两轮 × 200ms + 退避 120ms ≈ 0.9s，远小于「串行等 15s」
			Assert.True(elapsed < TimeSpan.FromSeconds(3), "全程应有界，不能回到 15s 串行等待：" + elapsed);
		}
		finally
		{
			RestoreFetcher();
		}
	}

	[Fact]
	public async Task 双源都失败_立即返回失败且尝试数不超过上限()
	{
		RestoreFetcher();
		int attempts = 0;
		UpdateService.ManifestFetcherForTest = (url, ct) =>
		{
			Interlocked.Increment(ref attempts);
			throw new HttpRequestException("connection refused");
		};

		try
		{
			using HttpClient http = new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
			UpdateService.ManifestFetchResult result = await UpdateService.FetchManifestFirstAsync(
				http,
				new[] { "https://a.invalid/update.json", "https://b.invalid/update.json" },
				CancellationToken.None,
				TimeSpan.FromMilliseconds(200));

			Assert.False(result.Ok);
			Assert.InRange(attempts, 1, 4);            // 每源 ≤2
			Assert.Equal(2, result.Attempts.Count);      // 每源一条记录
			Assert.All(result.Attempts, a => Assert.False(a.Ok));
		}
		finally
		{
			RestoreFetcher();
		}
	}

	[Fact]
	public async Task 单源成功_不需要fallback标记()
	{
		RestoreFetcher();
		UpdateService.ManifestFetcherForTest = (url, ct) => Task.FromResult<UpdateManifest?>(Manifest("1.6.1"));
		try
		{
			using HttpClient http = new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
			UpdateService.ManifestFetchResult result = await UpdateService.FetchManifestFirstAsync(
				http, new[] { "https://only.invalid/update.json" }, CancellationToken.None);
			Assert.True(result.Ok);
			Assert.False(result.UsedFallback);
		}
		finally
		{
			RestoreFetcher();
		}
	}

	// ─────────────────────────── ② 已提交响应不二次写 ───────────────────────────

	[Fact]
	public async Task 已提交响应_二次写不抛且只保留第一份负载()
	{
		// 真 loopback HttpListener（离线，不需要外网）：先写一份原始响应把响应提交掉，
		// 再让统一守卫写第二份——必须**不抛**，且客户端只看到第一份。
		int port = FreePort();
		using HttpListener listener = new HttpListener();
		listener.Prefixes.Add("http://127.0.0.1:" + port + "/");
		listener.Start();

		string firstPayload = "{\"first\":true}";
		Exception? secondWriteError = null;
		try
		{
			Task server = Task.Run(async () =>
			{
				HttpListenerContext ctx = await listener.GetContextAsync();
				ctx.Response.StatusCode = 200;
				ctx.Response.ContentType = "application/json; charset=utf-8";
				byte[] bytes = Encoding.UTF8.GetBytes(firstPayload);
				ctx.Response.ContentLength64 = bytes.Length;
				await ctx.Response.OutputStream.WriteAsync(bytes, 0, bytes.Length);
				ctx.Response.OutputStream.Close();   // ← 这一步之后响应已提交
				try
				{
					// 二次写：走统一守卫，不得抛 InvalidOperationException
					await LocalApiService.SafeWriteJsonAsync(ctx.Response, 500, new { second = true });
				}
				catch (Exception ex)
				{
					secondWriteError = ex;
				}
				finally
				{
					try { ctx.Response.Close(); } catch { /* 已关闭 */ }
				}
			});

			using HttpClient client = new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
			string body = await client.GetStringAsync("http://127.0.0.1:" + port + "/");
			await server.WaitAsync(TimeSpan.FromSeconds(10));

			Assert.Null(secondWriteError);
			Assert.Equal(firstPayload, body);
		}
		finally
		{
			try { listener.Stop(); } catch { /* ignore */ }
		}
	}

	[Fact]
	public async Task 统一守卫_同一响应第二次调用被忽略且不抛()
	{
		// 直接对同一个响应对象连写两次 JSON：第二次必须被守卫拦下（写日志、返回），客户端只收到第一份。
		int port = FreePort();
		using HttpListener listener = new HttpListener();
		listener.Prefixes.Add("http://127.0.0.1:" + port + "/");
		listener.Start();
		try
		{
			Exception? error = null;
			Task server = Task.Run(async () =>
			{
				HttpListenerContext ctx = await listener.GetContextAsync();
				try
				{
					await LocalApiService.SafeWriteJsonAsync(ctx.Response, 200, new { first = true });
					await LocalApiService.SafeWriteJsonAsync(ctx.Response, 500, new { second = true });
				}
				catch (Exception ex)
				{
					error = ex;
				}
				finally
				{
					try { ctx.Response.Close(); } catch { /* ignore */ }
				}
			});

			using HttpClient client = new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
			string body = await client.GetStringAsync("http://127.0.0.1:" + port + "/");
			await server.WaitAsync(TimeSpan.FromSeconds(10));

			Assert.Null(error);
			Assert.Contains("first", body);
			Assert.DoesNotContain("second", body);
		}
		finally
		{
			try { listener.Stop(); } catch { /* ignore */ }
		}
	}

	// ─────────────────────────── ③ 崩溃转储路径与时区 ───────────────────────────

	[Fact]
	public void 崩溃转储_写进启动器数据目录且不再污染游戏crash_reports()
	{
		string dataRoot = Path.Combine(Path.GetTempPath(), "pg-hygiene-" + Guid.NewGuid().ToString("N"));
		string gameDir = Path.Combine(Path.GetTempPath(), "pg-game-" + Guid.NewGuid().ToString("N"));
		try
		{
			Directory.CreateDirectory(gameDir);
			// startedAt 用 +08:00、exitedAt 用 UTC：模拟 Issue #7 里「两个时间戳时区不同」
			DateTimeOffset startedAt = new DateTimeOffset(2026, 12, 22, 2, 18, 32, TimeSpan.FromHours(8));
			DateTimeOffset exitedAt = startedAt.AddMinutes(5).ToUniversalTime();

			string? path = CrashDumpService.TryWrite(gameDir, "a1", "Fabric 优化包", 4242, 1, startedAt, exitedAt, dataRoot);

			Assert.NotNull(path);
			string dumpDir = CrashDumpService.GetCrashDumpDirectory(dataRoot);
			Assert.StartsWith(dumpDir, path!, StringComparison.OrdinalIgnoreCase);
			Assert.True(File.Exists(path));
			Assert.Equal("crash-dumps", Path.GetFileName(dumpDir));

			// 游戏的 crash-reports 目录：不存在，或存在也没有 pineglow 转储
			string gameReports = Path.Combine(gameDir, "crash-reports");
			Assert.False(Directory.Exists(gameReports) && Directory.GetFiles(gameReports, "pineglow-exit-*.json").Length > 0,
				"转储不得再写进游戏的 crash-reports/");

			// 文件名时间戳 == 本地时区下的退出时刻
			string stamp = CrashDumpService.FormatDumpStamp(exitedAt);
			Assert.Equal("pineglow-exit-" + stamp + ".json", Path.GetFileName(path));
			// 不能硬编码本地时间：CI（UTC）与开发机（+08）会得到不同文件名。
			// 期望值按同一套本地时区规则现算，环境无关。
			string expectedStampPrefix = exitedAt.ToLocalTime().ToString("yyyyMMdd-HHmmss", System.Globalization.CultureInfo.InvariantCulture);
			Assert.StartsWith(expectedStampPrefix, stamp);

			using JsonDocument json = JsonDocument.Parse(File.ReadAllText(path));
			JsonElement root = json.RootElement;
			string startedText = root.GetProperty("startedAt").GetString()!;
			string exitedText = root.GetProperty("exitedAt").GetString()!;
			Assert.True(root.TryGetProperty("timeZone", out JsonElement tz));
			Assert.False(string.IsNullOrWhiteSpace(tz.GetString()));
			// 两个时间戳同一时区：偏移位完全一致（要么都是 +08:00，要么都是机器本地偏移）
			Assert.Equal(startedText[^6..], exitedText[^6..]);
			// 且与文件名同一时钟：本地时刻 02:23:32
			Assert.StartsWith(exitedAt.ToLocalTime().ToString("yyyy-MM-dd'T'HH:mm:ss", System.Globalization.CultureInfo.InvariantCulture), exitedText);
			Assert.StartsWith(startedAt.ToLocalTime().ToString("yyyy-MM-dd'T'HH:mm:ss", System.Globalization.CultureInfo.InvariantCulture), startedText);
			Assert.Equal("pineglow-abnormal-exit", root.GetProperty("kind").GetString());
			// JSON 里的时间戳与日志正文用同一套格式化（本地时区、含偏移）
			Assert.Equal(CrashDumpService.FormatIsoLocal(exitedAt), exitedText);
		}
		finally
		{
			try { if (Directory.Exists(dataRoot)) Directory.Delete(dataRoot, true); } catch { /* ignore */ }
			try { if (Directory.Exists(gameDir)) Directory.Delete(gameDir, true); } catch { /* ignore */ }
		}
	}

	[Fact]
	public async Task 双源都失败_日志只留一条聚合行_不再每源每轮刷屏()
	{
		// 离线证据：把日志单例指到临时目录，跑一次「两源都连不上」的并发取清单，
		// 断言日志里**只有一条** [update] 聚合失败行，且不再出现旧的「清单源失败（…）」逐源刷屏格式。
		string logDir = Path.Combine(Path.GetTempPath(), "pg-hygiene-log-" + Guid.NewGuid().ToString("N"));
		RestoreFetcher();
		UpdateService.ManifestFetcherForTest = (url, ct) =>
			Task.FromException<UpdateManifest?>(new HttpRequestException("connection refused (t53 probe)"));
		try
		{
			LauncherLog.Init(logDir);
			using HttpClient http = new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
			UpdateService.ManifestFetchResult result = await UpdateService.FetchManifestFirstAsync(
				http,
				new[] { "https://github.invalid/update.json", "https://gitee.invalid/update.json" },
				CancellationToken.None,
				TimeSpan.FromMilliseconds(300));
			Assert.False(result.Ok);

			string file = Path.Combine(logDir, LauncherLog.FormatLogFileName(DateTimeOffset.Now));
			string[] lines;
			using (FileStream fs = File.Open(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
			using (StreamReader reader = new StreamReader(fs))
			{
				lines = reader.ReadToEnd().Split(new[] { "\r\n", "\n" }, StringSplitOptions.RemoveEmptyEntries);
			}

			Assert.Equal(1, lines.Count(l => l.Contains("[update] 并发取清单全部失败")));
			Assert.DoesNotContain(lines, l => l.Contains("[update] 清单源失败（"));
			Assert.Contains(lines, l => l.Contains("每源 ≤2 次 / 单次 0.3s"));
		}
		finally
		{
			LauncherLog.Init();
			try { if (Directory.Exists(logDir)) Directory.Delete(logDir, true); } catch { /* ignore */ }
			RestoreFetcher();
		}
	}

	[Fact]
	public void 崩溃转储_退出码为零不写()
	{
		string dataRoot = Path.Combine(Path.GetTempPath(), "pg-hygiene-" + Guid.NewGuid().ToString("N"));
		try
		{
			// 走 TryWriteForExit（生产路径）：ExitCode == 0 → 不写转储
			LauncherService.ProcessExitSnapshot normalExit = new LauncherService.ProcessExitSnapshot(0, DateTimeOffset.Now);
			string? path = CrashDumpService.TryWriteForExit(
				Path.Combine(Path.GetTempPath(), "pg-game-" + Guid.NewGuid().ToString("N")),
				"a1", "inst", 1, normalExit, DateTimeOffset.Now, dataRoot);
			Assert.Null(path);
			Assert.False(Directory.Exists(CrashDumpService.GetCrashDumpDirectory(dataRoot)));

			// 非 0 退出码 → 必写，且仍然落在 crash-dumps/（不进游戏目录）
			LauncherService.ProcessExitSnapshot crashExit = new LauncherService.ProcessExitSnapshot(1, DateTimeOffset.Now);
			string? crashPath = CrashDumpService.TryWriteForExit(
				Path.Combine(Path.GetTempPath(), "pg-game-" + Guid.NewGuid().ToString("N")),
				"a1", "inst", 1, crashExit, DateTimeOffset.Now, dataRoot);
			Assert.NotNull(crashPath);
			Assert.StartsWith(CrashDumpService.GetCrashDumpDirectory(dataRoot), crashPath!, StringComparison.OrdinalIgnoreCase);
		}
		finally
		{
			try { if (Directory.Exists(dataRoot)) Directory.Delete(dataRoot, true); } catch { /* ignore */ }
		}
	}

	[Fact]
	public void 日志时区头与文件名日期都是本地时区()
	{
		string dir = Path.Combine(Path.GetTempPath(), "pg-logs-" + Guid.NewGuid().ToString("N"));
		try
		{
			LauncherLog.Init(dir);
			LauncherLog.Info("hygiene-probe");

			string expectedName = LauncherLog.FormatLogFileName(DateTimeOffset.Now);
			string file = Path.Combine(dir, expectedName);
			Assert.True(File.Exists(file));

			// 日志写入器一直持有文件句柄：用 FileShare.ReadWrite 读，不能 File.ReadAllLines（会 IOException）
			string[] lines;
			using (FileStream fs = File.Open(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
			using (StreamReader reader = new StreamReader(fs))
			{
				lines = reader.ReadToEnd().Split(new[] { "\r\n", "\n" }, StringSplitOptions.RemoveEmptyEntries);
			}

			Assert.NotEmpty(lines);
			Assert.StartsWith("# 时区", lines[0]);
			Assert.Contains(TimeZoneInfo.Local.Id, lines[0]);
			Assert.Contains("UTC", lines[0]);
			// 正文时间戳 == 本地时区格式化（与文件名日期同一天）
			string stampLine = lines.First(l => l.Contains("[INFO] hygiene-probe"));
			Assert.StartsWith(DateTimeOffset.Now.ToString("yyyy-MM-dd"), stampLine);
			Assert.Equal(expectedName.Replace("launcher-", string.Empty).Replace(".log", string.Empty),
				stampLine.Substring(0, 10).Replace("-", string.Empty));
		}
		finally
		{
			// 复原日志单例到默认目录，避免影响其它用例
			LauncherLog.Init();
			try { if (Directory.Exists(dir)) Directory.Delete(dir, true); } catch { /* ignore */ }
		}
	}

	private static int FreePort()
	{
		using Socket socket = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp);
		socket.Bind(new IPEndPoint(IPAddress.Loopback, 0));
		return ((IPEndPoint)socket.LocalEndPoint!).Port;
	}
}
