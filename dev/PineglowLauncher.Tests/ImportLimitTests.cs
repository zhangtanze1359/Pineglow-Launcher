using System;
using System.Collections.Generic;
using System.Diagnostics;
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
using Xunit.Abstractions;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// v1.6.5：整合包分块上传的上限 / 磁盘预检 / 非阻塞 finish / 取消清理 / 完整性校验。
///
/// <para>
/// 覆盖用户今天真实踩到的缺陷：
/// <list type="number">
/// <item>660 MB 的整合包被写死的 24 MiB 上限拒绝 —— 默认 4 GiB 下 25 MiB 必须通过；</item>
/// <item>慢网络下 <c>upload-finish</c> 在请求生命周期里拉元数据，前端等到 <c>request_timeout</c>
/// —— finish 必须在 5 秒内返回，元数据/建实例转后台；</item>
/// <item>没有磁盘预检与临时文件清理 —— begin 阶段拒绝、取消即删 staging。</item>
/// </list>
/// </para>
/// <para>
/// 全部用例只打 127.0.0.1 的本地 host；上游超时用例用本机 TcpListener 桩，不触外网。
/// </para>
/// </summary>
[Collection("LocalApiService")]
public sealed class ImportLimitTests
{
	private const string UploadBeginPath = "/api/instances/import/upload-begin";
	private const string UploadChunkPath = "/api/instances/import/upload-chunk";
	private const string UploadFinishPath = "/api/instances/import/upload-finish";
	private const string ImportStatusPath = "/api/instances/import/status";
	private const string ImportCancelPath = "/api/instances/import/cancel";

	private readonly ITestOutputHelper _out;

	public ImportLimitTests(ITestOutputHelper output) => _out = output;

	/* ===================== 1. 上限可配置 ===================== */

	[Fact]
	public async Task UploadBegin_25MiB_IsAccepted_UnderDefaultFourGiBCap()
	{
		await using ImportTestHost host = await ImportTestHost.StartAsync(new AppConfig());

		long declared = 25L * 1024 * 1024; // 旧实现（24 MiB 硬上限）会在这里拒绝
		(int status, string body) = await host.PostAsync(UploadBeginPath, new
		{
			fileName = "big.mrpack",
			sizeBytes = declared
		});

		_out.WriteLine($"[begin 25MiB] {status} {body}");
		Assert.Equal(200, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		JsonElement root = doc.RootElement;
		Assert.True(root.GetProperty("ok").GetBoolean());
		Assert.Equal(4L * 1024 * 1024 * 1024, root.GetProperty("maxBytes").GetInt64());
		Assert.Equal(2 * 1024 * 1024, root.GetProperty("chunkBytes").GetInt32());

		// 清理：begin 已经建了 staging 目录，用同一 operationId 走取消，顺带验证取消清理。
		string operationId = root.GetProperty("operationId").GetString()!;
		string zipPath = host.ZipPathFor(root.GetProperty("uploadId").GetString()!);
		Assert.False(string.IsNullOrWhiteSpace(zipPath), "begin 后必须能定位到 staging 目录");
		Assert.True(Directory.Exists(Path.GetDirectoryName(zipPath)),
			$"begin 后应有 staging 目录：{zipPath}");

		(int cancelStatus, string cancelBody) = await host.PostAsync(ImportCancelPath, new { operationId });
		Assert.Equal(200, cancelStatus);
		Assert.Contains("\"uploadCancelled\":true", cancelBody.Replace(" ", string.Empty));
		Assert.False(Directory.Exists(Path.GetDirectoryName(zipPath)), "取消后 staging 目录必须被删除");
	}

	[Fact]
	public async Task UploadBegin_AboveConfiguredCap_IsRejected_WithCapInMessage()
	{
		long configured = 64L * 1024 * 1024; // 合法但很小，便于断言文案
		AppConfig config = new AppConfig { ImportMaxBytes = configured };
		await using ImportTestHost host = await ImportTestHost.StartAsync(config);

		(int status, string body) = await host.PostAsync(UploadBeginPath, new
		{
			fileName = "too-big.mrpack",
			sizeBytes = 96L * 1024 * 1024
		});

		_out.WriteLine($"[begin over cap] {status} {body}");
		Assert.Equal(400, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		string error = doc.RootElement.GetProperty("error").GetString() ?? string.Empty;

		// 文案必须带上"当前上限 X MiB"，用户才知道该改什么。
		Assert.Contains("当前上限", error);
		Assert.Contains("64 MiB", error);
		Assert.Contains("实际", error);
	}

	[Fact]
	public async Task UploadBegin_InsufficientDisk_IsRejected_BeforeAnyStagingIsCreated()
	{
		await using ImportTestHost host = await ImportTestHost.StartAsync(new AppConfig());

		// 测试缝：目标盘"只剩" 10 MiB；声明 25 MiB 需要 50 MiB → 必须拒绝。
		Func<string, long>? previous = LocalApiService.AvailableDiskBytesProbeForTest;
		try
		{
			LocalApiService.AvailableDiskBytesProbeForTest = _ => 10L * 1024 * 1024;
			(int status, string body) = await host.PostAsync(UploadBeginPath, new
			{
				fileName = "no-space.mrpack",
				sizeBytes = 25L * 1024 * 1024
			});

			_out.WriteLine($"[begin no disk] {status} {body}");
			Assert.Equal(400, status);
			using JsonDocument doc = JsonDocument.Parse(body);
			string error = doc.RootElement.GetProperty("error").GetString() ?? string.Empty;
			Assert.Contains("磁盘空间不足", error);
			Assert.Contains("需要约", error);
			Assert.Contains("可用", error);
			Assert.False(host.StagingRootIsNonEmpty(), "磁盘预检必须在建 staging 目录之前");
		}
		finally
		{
			LocalApiService.AvailableDiskBytesProbeForTest = previous;
		}
	}

	/* ===================== 2. finish 不阻塞 ===================== */

	[Fact]
	public async Task UploadFinish_ReturnsWithinFiveSeconds_WithOperationId_AndStatusReachesInstance()
	{
		await using ImportTestHost host = await ImportTestHost.StartAsync(new AppConfig());

		byte[] payload = MakeBytes(64 * 1024);
		BeginResult begun = await host.BeginAsync("finish.mrpack", payload.Length, "finish-" + Guid.NewGuid().ToString("N"));
		await host.UploadAllAsync(begun, payload);

		// 后台任务用测试替身：立即返回一个实例（不解析、不触网）。
		GameInstance created = new GameInstance { Id = "inst-" + Guid.NewGuid().ToString("N"), Name = "桩实例" };
		Func<ImportJobRequest, CancellationToken, Task<ImportJobOutcome>>? previous = LocalApiService.ImportJobRunnerOverrideForTest;
		LocalApiService.ImportJobRunnerOverrideForTest = (_, _) =>
			Task.FromResult(new ImportJobOutcome(true, created, string.Empty, "导入完成"));
		try
		{
			Stopwatch sw = Stopwatch.StartNew();
			(int finishStatus, string finishBody) = await host.PostAsync(UploadFinishPath, new { uploadId = begun.UploadId });
			sw.Stop();
			_out.WriteLine($"[finish] {finishStatus} 用时 {sw.ElapsedMilliseconds}ms {finishBody}");

			Assert.Equal(200, finishStatus);
			Assert.True(sw.ElapsedMilliseconds < 5000,
				$"upload-finish 必须在 5 秒内返回，实际用了 {sw.ElapsedMilliseconds}ms");

			using JsonDocument doc = JsonDocument.Parse(finishBody);
			JsonElement root = doc.RootElement;
			Assert.True(root.GetProperty("ok").GetBoolean());
			string operationId = root.GetProperty("operationId").GetString() ?? string.Empty;
			Assert.False(string.IsNullOrWhiteSpace(operationId), "finish 必须返回 operationId，前端靠它轮询状态");
			Assert.False(string.IsNullOrWhiteSpace(root.GetProperty("sha256").GetString()), "finish 必须回报 SHA256");

			JsonElement job = await host.WaitForStatusAsync(operationId, "succeeded", TimeSpan.FromSeconds(5));
			Assert.Equal(created.Id, job.GetProperty("instanceId").GetString());
			Assert.Equal(created.Name, job.GetProperty("name").GetString());

			// 后台任务结束后 staging 必须清掉（临时文件不得留在数据根下）。
			await WaitUntilAsync(() => !Directory.Exists(begun.TempDir), TimeSpan.FromSeconds(5));
			Assert.False(Directory.Exists(begun.TempDir), "后台导入完成后 staging 目录必须被删除");
		}
		finally
		{
			LocalApiService.ImportJobRunnerOverrideForTest = previous;
			await host.CancelQuietAsync(begun.OperationId);
		}
	}

	[Fact]
	public async Task UploadFinish_UpstreamTimeout_IsReportedAsUpstreamTimeout_NotImportFailed()
	{
		await using ImportTestHost host = await ImportTestHost.StartAsync(new AppConfig());
		using HangingTcpStub stub = new HangingTcpStub();

		byte[] payload = MakeBytes(8 * 1024);
		BeginResult begun = await host.BeginAsync("slow.mrpack", payload.Length, "slow-" + Guid.NewGuid().ToString("N"));
		await host.UploadAllAsync(begun, payload);

		// 后台替身访问本机桩（只接受连接、永不响应），用 1 秒超时把 HttpClient 的超时路径真跑一遍。
		Func<ImportJobRequest, CancellationToken, Task<ImportJobOutcome>>? previous = LocalApiService.ImportJobRunnerOverrideForTest;
		LocalApiService.ImportJobRunnerOverrideForTest = async (_, ct) =>
		{
			using HttpClient http = new HttpClient { Timeout = TimeSpan.FromSeconds(1) };
			await http.GetAsync(stub.Url, ct).ConfigureAwait(false);
			return new ImportJobOutcome(true, new GameInstance(), string.Empty, "不会到这里");
		};
		try
		{
			(int finishStatus, string finishBody) = await host.PostAsync(UploadFinishPath, new { uploadId = begun.UploadId });
			Assert.Equal(200, finishStatus);
			using JsonDocument doc = JsonDocument.Parse(finishBody);
			string operationId = doc.RootElement.GetProperty("operationId").GetString()!;

			JsonElement job = await host.WaitForStatusAsync(operationId, "failed", TimeSpan.FromSeconds(10));
			_out.WriteLine($"[upstream timeout] {job}");
			Assert.Equal(ImportJobRegistry.CodeUpstreamTimeout, job.GetProperty("code").GetString());
			string message = job.GetProperty("message").GetString() ?? string.Empty;
			Assert.Contains("上游元数据请求超时", message);
			Assert.DoesNotContain("导入失败：", message);
		}
		finally
		{
			LocalApiService.ImportJobRunnerOverrideForTest = previous;
			await host.CancelQuietAsync(begun.OperationId);
		}
	}

	[Fact]
	public async Task UploadFinish_InvalidPack_IsReportedAsImportFailed_WithDifferentCode()
	{
		await using ImportTestHost host = await ImportTestHost.StartAsync(new AppConfig());

		byte[] payload = MakeBytes(4 * 1024); // 不是 zip
		BeginResult begun = await host.BeginAsync("broken.mrpack", payload.Length, "broken-" + Guid.NewGuid().ToString("N"));
		await host.UploadAllAsync(begun, payload);

		Func<ImportJobRequest, CancellationToken, Task<ImportJobOutcome>>? previous = LocalApiService.ImportJobRunnerOverrideForTest;
		LocalApiService.ImportJobRunnerOverrideForTest = (_, _) =>
			Task.FromResult(new ImportJobOutcome(false, null, ImportJobRegistry.CodeImportFailed, "导入失败：不是有效的整合包"));
		try
		{
			(int finishStatus, string finishBody) = await host.PostAsync(UploadFinishPath, new { uploadId = begun.UploadId });
			Assert.Equal(200, finishStatus);
			using JsonDocument doc = JsonDocument.Parse(finishBody);
			string operationId = doc.RootElement.GetProperty("operationId").GetString()!;

			JsonElement job = await host.WaitForStatusAsync(operationId, "failed", TimeSpan.FromSeconds(5));
			_out.WriteLine($"[import failed] {job}");
			Assert.Equal(ImportJobRegistry.CodeImportFailed, job.GetProperty("code").GetString());
			Assert.NotEqual(ImportJobRegistry.CodeUpstreamTimeout, job.GetProperty("code").GetString());
		}
		finally
		{
			LocalApiService.ImportJobRunnerOverrideForTest = previous;
			await host.CancelQuietAsync(begun.OperationId);
		}
	}

	/* ===================== 3. 完整性 / 取消清理 ===================== */

	[Fact]
	public async Task UploadFinish_RejectsByteCountMismatch()
	{
		await using ImportTestHost host = await ImportTestHost.StartAsync(new AppConfig());

		long declared = 4096;
		BeginResult begun = await host.BeginAsync("short.mrpack", declared, "short-" + Guid.NewGuid().ToString("N"));

		// 只传一半：finish 必须拒绝（声明 4096，实际 2048）。
		byte[] half = MakeBytes((int)(declared / 2));
		await host.ChunkAsync(begun.UploadId, 0, half);

		(int status, string body) = await host.PostAsync(UploadFinishPath, new { uploadId = begun.UploadId });
		_out.WriteLine($"[finish mismatch] {status} {body}");
		Assert.Equal(400, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		string error = doc.RootElement.GetProperty("error").GetString() ?? string.Empty;
		Assert.Contains("不一致", error);
		Assert.Contains("4096", error);
		Assert.Contains("2048", error);

		await WaitUntilAsync(() => !Directory.Exists(begun.TempDir), TimeSpan.FromSeconds(3));
		Assert.False(Directory.Exists(begun.TempDir), "校验失败后必须清理 staging 临时文件");
	}

	[Fact]
	public async Task Cancel_DuringUpload_RemovesStagingTempFiles()
	{
		await using ImportTestHost host = await ImportTestHost.StartAsync(new AppConfig());

		string operationId = "cancel-" + Guid.NewGuid().ToString("N");
		BeginResult begun = await host.BeginAsync("cancel.mrpack", 128 * 1024, operationId);
		await host.ChunkAsync(begun.UploadId, 0, MakeBytes(32 * 1024));

		string zipPath = host.ZipPathFor(begun.UploadId);
		Assert.True(File.Exists(zipPath), $"分块落盘后应有临时 zip：{zipPath}");

		(int cancelStatus, string cancelBody) = await host.PostAsync(ImportCancelPath, new { operationId });
		_out.WriteLine($"[cancel during upload] {cancelStatus} {cancelBody}");
		Assert.Equal(200, cancelStatus);
		Assert.Contains("\"purgedUploads\":1", cancelBody.Replace(" ", string.Empty));
		Assert.False(Directory.Exists(begun.TempDir), "取消后 staging 目录必须被删除");
		Assert.Equal(string.Empty, host.ZipPathFor(begun.UploadId));
	}

	/* ===================== 辅助 ===================== */

	private static byte[] MakeBytes(int length)
	{
		byte[] bytes = new byte[length];
		for (int i = 0; i < length; i++) bytes[i] = (byte)(i % 251);
		return bytes;
	}

	private static async Task WaitUntilAsync(Func<bool> condition, TimeSpan timeout)
	{
		Stopwatch sw = Stopwatch.StartNew();
		while (sw.Elapsed < timeout)
		{
			if (condition()) return;
			await Task.Delay(25);
		}
	}

	private sealed record BeginResult(string UploadId, string OperationId, string TempDir, long MaxBytes);

	/// <summary>
	/// 本机桩：只接受 TCP 连接、从不写响应。HttpClient 会一直等到自己的 Timeout，
	/// 从而在不触外网的前提下产生真实的 TaskCanceledException（超时）。
	/// </summary>
	private sealed class HangingTcpStub : IDisposable
	{
		private readonly TcpListener _listener;
		private readonly CancellationTokenSource _stop = new CancellationTokenSource();
		private readonly List<TcpClient> _clients = new List<TcpClient>();

		public HangingTcpStub()
		{
			_listener = new TcpListener(IPAddress.Loopback, 0);
			_listener.Start();
			Port = ((IPEndPoint)_listener.LocalEndpoint).Port;
			_ = Task.Run(AcceptLoopAsync);
		}

		public int Port { get; }

		public string Url => $"http://127.0.0.1:{Port}/hang";

		private async Task AcceptLoopAsync()
		{
			while (!_stop.IsCancellationRequested)
			{
				try
				{
					TcpClient client = await _listener.AcceptTcpClientAsync(_stop.Token).ConfigureAwait(false);
					lock (_clients) _clients.Add(client);
					// 故意不读不写：让请求体/响应都悬着。
				}
				catch
				{
					return;
				}
			}
		}

		public void Dispose()
		{
			try { _stop.Cancel(); } catch { }
			try { _listener.Stop(); } catch { }
			lock (_clients)
			{
				foreach (TcpClient client in _clients)
				{
					try { client.Dispose(); } catch { }
				}
				_clients.Clear();
			}
			_stop.Dispose();
		}
	}

	/// <summary>每个用例一份独立 host：自己的依赖、自己的上传会话表/导入任务状态表、自己的 staging 根。</summary>
	private sealed class ImportTestHost : IAsyncDisposable
	{
		private ImportTestHost(LocalApiHost host, int port, string root, string stagingRoot)
		{
			Host = host;
			Port = port;
			Root = root;
			StagingRoot = stagingRoot;
		}

		public LocalApiHost Host { get; }

		public int Port { get; }

		public string Root { get; }

		public string StagingRoot { get; }

		public static async Task<ImportTestHost> StartAsync(AppConfig config)
		{
			string root = TempDir("root");
			config.GameDirectory = string.IsNullOrWhiteSpace(config.GameDirectory) ? root : config.GameDirectory;
			string staging = TempDir("staging");
			StorageRoots roots = new StorageRoots(
				TempDir("recovery"),
				TempDir("bisect"),
				TempDir("diag"),
				TempDir("themes"),
				TempDir("news"),
				staging);
			HostDependencies deps = new HostDependencies(new RouteTestMemoryConfigStore(config), roots, new OutboundHttp());
			LocalApiHost host = new LocalApiHost(deps);

			string lastError = string.Empty;
			for (int attempt = 1; attempt <= 12; attempt++)
			{
				int port = await TestPortAllocator.AcquireAsync();
				try
				{
					LocalApiService.StartHostForTest(host, port);
					if (host.IsRunning && host.Port == port)
					{
						return new ImportTestHost(host, port, root, staging);
					}
				}
				catch (HttpListenerException ex)
				{
					lastError = ex.Message;
				}
				if (host.IsRunning) host.Stop();
				await Task.Delay(25 * attempt);
			}
			throw new InvalidOperationException("无法启动导入测试 host：" + lastError);
		}

		public bool StagingRootIsNonEmpty()
		{
			try
			{
				return Directory.Exists(StagingRoot) && Directory.EnumerateFileSystemEntries(StagingRoot).Any();
			}
			catch
			{
				return false;
			}
		}

		/// <summary>读**本 host** 的上传会话表（不能用进程级入口：每个用例一份 host）。</summary>
		public string ZipPathFor(string uploadId)
		{
			return Host.Domains.ImportUploads.TryGet(uploadId, out ImportUploadSession? session) && session != null
				? session.ZipPath
				: string.Empty;
		}

		public async Task<(int Status, string Body)> PostAsync(string path, object body)
		{
			using HttpClient client = NewClient();
			using HttpRequestMessage req = new HttpRequestMessage(HttpMethod.Post, path)
			{
				Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json")
			};
			req.Headers.Add("X-Pineglow-Token", LocalApiService.SessionTokenForTests);
			using HttpResponseMessage resp = await client.SendAsync(req);
			return ((int)resp.StatusCode, await resp.Content.ReadAsStringAsync());
		}

		public async Task<(int Status, string Body)> GetAsync(string path)
		{
			using HttpClient client = NewClient();
			using HttpRequestMessage req = new HttpRequestMessage(HttpMethod.Get, path);
			req.Headers.Add("X-Pineglow-Token", LocalApiService.SessionTokenForTests);
			using HttpResponseMessage resp = await client.SendAsync(req);
			return ((int)resp.StatusCode, await resp.Content.ReadAsStringAsync());
		}

		public async Task<BeginResult> BeginAsync(string fileName, long sizeBytes, string operationId)
		{
			(int status, string body) = await PostAsync(UploadBeginPath, new { fileName, sizeBytes, operationId });
			Assert.Equal(200, status);
			using JsonDocument doc = JsonDocument.Parse(body);
			JsonElement root = doc.RootElement;
			string uploadId = root.GetProperty("uploadId").GetString()!;
			string zipPath = ZipPathFor(uploadId);
			Assert.False(string.IsNullOrWhiteSpace(zipPath), "begin 之后应能定位到 staging 临时文件");
			return new BeginResult(uploadId, root.GetProperty("operationId").GetString()!, Path.GetDirectoryName(zipPath)!, root.GetProperty("maxBytes").GetInt64());
		}

		public async Task ChunkAsync(string uploadId, long offset, byte[] bytes)
		{
			(int status, string body) = await PostAsync(UploadChunkPath, new
			{
				uploadId,
				offset,
				dataBase64 = Convert.ToBase64String(bytes)
			});
			Assert.Equal(200, status);
		}

		public async Task UploadAllAsync(BeginResult begun, byte[] payload)
		{
			const int chunkBytes = 2 * 1024 * 1024;
			for (long offset = 0; offset < payload.Length; offset += chunkBytes)
			{
				int length = (int)Math.Min(chunkBytes, payload.Length - offset);
				byte[] slice = new byte[length];
				Array.Copy(payload, offset, slice, 0, length);
				await ChunkAsync(begun.UploadId, offset, slice);
			}
		}

		public async Task<JsonElement> WaitForStatusAsync(string operationId, string expectedStatus, TimeSpan timeout)
		{
			Stopwatch sw = Stopwatch.StartNew();
			JsonElement last = default;
			while (sw.Elapsed < timeout)
			{
				(int status, string body) = await GetAsync(ImportStatusPath + "?operationId=" + Uri.EscapeDataString(operationId));
				Assert.Equal(200, status);
				using JsonDocument doc = JsonDocument.Parse(body);
				last = doc.RootElement.Clone();
				if (last.TryGetProperty("status", out JsonElement st) && st.GetString() == expectedStatus)
				{
					return last;
				}
				await Task.Delay(50);
			}
			throw new Xunit.Sdk.XunitException($"等待状态 {expectedStatus} 超时；最后状态：{last}");
		}

		public async Task CancelQuietAsync(string operationId)
		{
			try { await PostAsync(ImportCancelPath, new { operationId }); } catch { }
		}

		private HttpClient NewClient() => new HttpClient
		{
			BaseAddress = new Uri($"http://127.0.0.1:{Port}/"),
			Timeout = TimeSpan.FromSeconds(30)
		};

		private static string TempDir(string tag)
		{
			string path = Path.Combine(Path.GetTempPath(), "pg-import-limit-" + tag + "-" + Guid.NewGuid().ToString("N").Substring(0, 8));
			Directory.CreateDirectory(path);
			return path;
		}

		public ValueTask DisposeAsync()
		{
			try { if (Host.IsRunning) Host.Stop(); } catch { }
			foreach (string dir in new[] { Root, StagingRoot })
			{
				try { if (Directory.Exists(dir)) Directory.Delete(dir, true); } catch { }
			}
			// 每个用例自建的 recovery/bisect/diag/themes/news 目录也一并清掉（都在 %TEMP% 下）。
			try
			{
				foreach (string dir in Directory.EnumerateDirectories(Path.GetTempPath(), "pg-import-limit-*"))
				{
					try { Directory.Delete(dir, true); } catch { }
				}
			}
			catch { }
			return ValueTask.CompletedTask;
		}
	}
}
