using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 整合包导入的**分块上传**（2026-11-24 用户反馈；v1.6.5 上限/后台任务改造）。
///
/// <para>
/// 问题：前端把整个 zip 转成 base64 塞进一个 JSON 请求，base64 膨胀 33%，
/// 超过 <see cref="LocalApiService.MaxJsonBodyBytes"/>（32 MiB）的整合包会被拒绝。
/// 分块方案：begin → chunk ×N → finish 三段式，单块 2 MiB，边收边写临时文件，
/// 整包不进内存。
/// </para>
/// <para>
/// v1.6.5 修三件事：
/// <list type="number">
/// <item>总上限不再写死 24 MiB，改读 <see cref="AppConfig.ImportMaxBytes"/>（默认 4 GiB，夹在 1 MiB–16 GiB）；</item>
/// <item><c>upload-finish</c> 只做落盘 + 大小/SHA 完整性校验并登记后台任务，5 秒内返回；
/// 解析元数据 + 建实例在后台跑，状态由只读端点 <c>GET /api/instances/import/status</c> 查询；</item>
/// <item><c>upload-begin</c> 按 <c>declaredSize * 2</c> 做磁盘预检，不够就当场拒绝。</item>
/// </list>
/// </para>
/// <para>
/// 临时文件落在数据根下的 <c>staging/import/&lt;uploadId&gt;</c>（见
/// <see cref="StorageRoots.ImportStaging"/>），取消/失败/完成都会清理。
/// </para>
/// </summary>
public static partial class LocalApiService
{
	/// <summary>单块 base64 解码后的最大字节数。2 MiB —— base64 后 ~2.7 MiB，远小于 32 MiB 请求体上限。</summary>
	internal const int ImportChunkBytes = 2 * 1024 * 1024;

	/// <summary>后台导入任务列表（按 host 一份，见 <see cref="LocalApiDomains.ImportJobs"/>）。</summary>
	private static ImportJobRegistry ImportJobs => Domains.ImportJobs;

	/// <summary>分块上传会话表（按 host 一份，见 <see cref="LocalApiDomains.ImportUploads"/>）。</summary>
	private static ImportUploadSessionStore ImportUploads => Domains.ImportUploads;

	/// <summary>
	/// 测试缝：覆盖后台导入的执行体。生产路径恒为 null，走真实
	/// <see cref="InstancePackService"/>。用于验证「快速返回 + 状态轮询 + 错误码分流」，
	/// 不必在测试里装一整套 Minecraft。
	/// </summary>
	internal static Func<ImportJobRequest, CancellationToken, Task<ImportJobOutcome>>? ImportJobRunnerOverrideForTest { get; set; }

	/// <summary>staging 根：优先宿主配置的存储根，缺省落 &lt;配置目录&gt;/staging/import。</summary>
	private static string GetImportStagingRoot()
	{
		string configured = Host.Dependencies.Roots.ImportStaging;
		if (!string.IsNullOrWhiteSpace(configured)) return configured;
		return Path.Combine(PlatformPaths.GetConfigDirectory(), "staging", "import");
	}

	private static string NewImportSessionDirectory(string uploadId)
	{
		string stagingRoot = GetImportStagingRoot();
		Directory.CreateDirectory(stagingRoot);
		string tempDir = Path.Combine(stagingRoot, uploadId);
		Directory.CreateDirectory(tempDir);
		return tempDir;
	}

	/// <summary>
	/// POST /api/instances/import/upload-begin
	/// body: { fileName, sizeBytes, operationId? } → { ok, uploadId, operationId, chunkBytes, maxBytes }
	/// </summary>
	private static async Task HandleImportUploadBeginAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		JsonDocument body = await ReadBodyAsync(request);
		string fileName = Path.GetFileName(JsonUtil.GetString(body.RootElement, "fileName")?.Trim() ?? "pack.zip");
		long declaredSize = JsonUtil.GetInt64(body.RootElement, "sizeBytes") ?? -1;
		string operationId = JsonUtil.GetString(body.RootElement, "operationId")?.Trim() ?? string.Empty;

		if (operationId.Length == 0)
		{
			operationId = "imp-" + Guid.NewGuid().ToString("N");
		}
		if (operationId.Length < 8 || operationId.Length > 128)
		{
			throw new InvalidOperationException("operationId 长度必须在 8~128 之间");
		}
		if (declaredSize < 0)
		{
			throw new InvalidOperationException("sizeBytes 不能为负：请在上传前把文件大小一起提交");
		}

		long maxBytes = ResolveImportMaxBytes(LoadConfig());
		if (declaredSize > maxBytes)
		{
			throw new InvalidOperationException(ImportLimitMessage(maxBytes, declaredSize));
		}

		// 磁盘预检在**建目录之前**：拒绝时盘上不留任何东西。
		EnsureImportDiskHeadroom(GetImportStagingRoot(), declaredSize);

		string uploadId = Guid.NewGuid().ToString("N");
		string tempDir = NewImportSessionDirectory(uploadId);
		string zipPath = CreateSafeTemporaryUploadPath(tempDir, fileName);
		ImportUploadSession session = new ImportUploadSession(
			uploadId, operationId, tempDir, zipPath, fileName, declaredSize, 0, DateTimeOffset.UtcNow);

		// 容量控制：满员时先清过期会话；仍满则拒绝。
		foreach (string expiredDir in ImportUploads.SweepExpiredTempDirs())
		{
			TryDeleteDirQuiet(expiredDir);
		}

		if (!ImportUploads.TryAdd(session, out string? addError))
		{
			TryDeleteDirQuiet(tempDir);
			throw new InvalidOperationException(addError ?? "无法开始上传");
		}

		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			uploadId,
			operationId,
			chunkBytes = ImportChunkBytes,
			maxBytes
		});
	}

	/// <summary>
	/// POST /api/instances/import/upload-chunk
	/// body: { uploadId, offset, dataBase64 } → { ok, received, total }
	/// </summary>
	private static async Task HandleImportUploadChunkAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		JsonDocument body = await ReadBodyAsync(request);
		string uploadId = JsonUtil.GetString(body.RootElement, "uploadId")?.Trim() ?? string.Empty;
		long offset = JsonUtil.GetInt64(body.RootElement, "offset") ?? -1;
		string dataB64 = JsonUtil.GetString(body.RootElement, "dataBase64")?.Trim() ?? string.Empty;

		if (uploadId.Length == 0) throw new InvalidOperationException("uploadId 不能为空");
		if (offset < 0) throw new InvalidOperationException("offset 不能为负");
		if (dataB64.Length == 0) throw new InvalidOperationException("dataBase64 不能为空");

		byte[] chunk;
		try
		{
			chunk = Convert.FromBase64String(dataB64);
		}
		catch (FormatException)
		{
			throw new InvalidOperationException("上传内容不是有效的 base64 数据");
		}

		if (chunk.Length == 0 || chunk.Length > ImportChunkBytes)
		{
			throw new InvalidOperationException("分块大小必须在 1~" + ImportChunkBytes + " 字节之间");
		}

		long maxBytes = ResolveImportMaxBytes(LoadConfig());
		ImportUploadSession previous;
		ImportUploadSession session;
		lock (ImportUploads.Gate)
		{
			if (!ImportUploads.TryGet(uploadId, out ImportUploadSession? s) || s == null)
			{
				throw new InvalidOperationException("上传会话不存在或已过期，请重新开始导入");
			}
			if (s.ReceivedBytes != offset)
			{
				throw new InvalidOperationException(
					"分块顺序错误：期望 offset=" + s.ReceivedBytes + "，实际 " + offset);
			}
			if (s.ReceivedBytes + chunk.Length > maxBytes)
			{
				throw new InvalidOperationException(ImportLimitMessage(maxBytes, s.ReceivedBytes + chunk.Length));
			}

			previous = s;
			session = s with { ReceivedBytes = s.ReceivedBytes + chunk.Length, LastActivityUtc = DateTimeOffset.UtcNow };
			ImportUploads.Put(session);
		}

		// 落盘在锁外：IO 不该占着会话锁。写失败时回滚已预留的字节数，
		// 否则重试同一 offset 会被判成"顺序错误"。
		try
		{
			await using (FileStream fs = new FileStream(session.ZipPath, FileMode.Append, FileAccess.Write, FileShare.None))
			{
				await fs.WriteAsync(chunk, 0, chunk.Length);
			}
		}
		catch
		{
			ImportUploads.Put(previous);
			throw;
		}

		await WriteJsonAsync(response, 200, new { ok = true, received = session.ReceivedBytes, total = session.DeclaredBytes });
	}

	/// <summary>
	/// POST /api/instances/import/upload-finish
	/// body: { uploadId, operationId?, sha256? } → 5 秒内返回 { ok, uploadId, operationId, sizeBytes, sha256 }
	///
	/// <para>
	/// 这里**不解析整合包、不建实例**：只做"落盘文件存在、字节数等于声明、SHA256 可选比对"，
	/// 然后登记后台任务并返回。合法 .mrpack 在慢网络下也不会因为请求生命周期超时而失败。
	/// </para>
	/// </summary>
	private static async Task HandleImportUploadFinishAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		JsonDocument body = await ReadBodyAsync(request);
		string uploadId = JsonUtil.GetString(body.RootElement, "uploadId")?.Trim() ?? string.Empty;
		string requestedOperationId = JsonUtil.GetString(body.RootElement, "operationId")?.Trim() ?? string.Empty;
		string expectedSha256 = JsonUtil.GetString(body.RootElement, "sha256")?.Trim().ToLowerInvariant() ?? string.Empty;
		if (uploadId.Length == 0) throw new InvalidOperationException("uploadId 不能为空");

		ImportUploadSession? session = ImportUploads.Take(uploadId);
		if (session == null)
		{
			throw new InvalidOperationException("上传会话不存在或已过期，请重新开始导入");
		}

		string tempDir = session.TempDir;
		string zipPath = session.ZipPath;
		try
		{
			if (!File.Exists(zipPath))
			{
				throw new InvalidOperationException("上传文件不存在（临时文件已被清理）");
			}

			long actualBytes = new FileInfo(zipPath).Length;
			if (actualBytes == 0)
			{
				throw new InvalidOperationException("上传内容为空");
			}
			if (session.DeclaredBytes > 0 && actualBytes != session.DeclaredBytes)
			{
				throw new InvalidOperationException(
					"上传字节数与声明不一致：声明 " + session.DeclaredBytes + " 字节，实际 " + actualBytes + " 字节，已拒绝导入。");
			}

			long maxBytes = ResolveImportMaxBytes(LoadConfig());
			if (actualBytes > maxBytes)
			{
				throw new InvalidOperationException(ImportLimitMessage(maxBytes, actualBytes));
			}

			string actualSha256 = ComputeImportSha256(zipPath);
			if (expectedSha256.Length > 0 && !string.Equals(expectedSha256, actualSha256, StringComparison.OrdinalIgnoreCase))
			{
				throw new InvalidOperationException("上传内容 SHA256 与声明不一致，已拒绝导入。");
			}

			string operationId = session.OperationId.Length > 0 ? session.OperationId : requestedOperationId;
			if (operationId.Length == 0) operationId = "imp-" + Guid.NewGuid().ToString("N");
			if (operationId.Length < 8 || operationId.Length > 128)
			{
				throw new InvalidOperationException("operationId 长度必须在 8~128 之间");
			}

			if (!ImportJobs.Start(operationId, uploadId))
			{
				throw new InvalidOperationException("operationId 已被占用或导入任务队列已满，请稍后重试");
			}

			ImportJobRequest job = new ImportJobRequest(operationId, uploadId, session.FileName, zipPath, tempDir);
			LocalApiHost host = Host;
			_ = Task.Run(() => RunImportJobAsync(host, job));

			await WriteJsonAsync(response, 200, new
			{
				ok = true,
				uploadId,
				operationId,
				sizeBytes = actualBytes,
				sha256 = actualSha256,
				status = ImportJobRegistry.StatusQueued
			});
		}
		catch
		{
			TryDeleteDirQuiet(tempDir);
			throw;
		}
	}

	/// <summary>
	/// GET /api/instances/import/status?operationId=…（或 ?uploadId=…）
	/// 只读：返回后台导入任务的状态；未知任务返回 <c>ok:false / status:unknown</c>，不抛 404 噪音。
	/// </summary>
	private static async Task HandleImportStatusAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		string operationId = request.QueryString["operationId"]?.Trim() ?? string.Empty;
		string uploadId = request.QueryString["uploadId"]?.Trim() ?? string.Empty;

		ImportJobSnapshot? job = operationId.Length > 0
			? ImportJobs.Get(operationId)
			: ImportJobs.GetByUploadId(uploadId);

		if (job == null)
		{
			await WriteJsonAsync(response, 200, new
			{
				ok = false,
				status = "unknown",
				operationId,
				uploadId,
				message = "找不到该导入任务（可能已过期，或从未开始）。"
			});
			return;
		}

		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			operationId = job.OperationId,
			uploadId = job.UploadId,
			status = job.Status,
			code = job.Code,
			message = job.Message,
			progress = job.Progress,
			instanceId = job.InstanceId,
			instanceName = job.InstanceName,
			name = job.InstanceName,
			updatedAt = job.UpdatedAtUtc.ToString("O")
		});
	}

	/// <summary>
	/// 后台导入任务：解析元数据 + 生成实例。请求生命周期早已结束，状态写进
	/// <see cref="ImportJobRegistry"/>，取消复用 <c>PackOps</c> 的注册表语义。
	/// </summary>
	private static async Task RunImportJobAsync(LocalApiHost host, ImportJobRequest job)
	{
		// Task.Run 会继承请求的 ExecutionContext；这里显式再钉一次 host，
		// 保证后台 worker 读配置/存储根时不会落到默认 host 上。
		AmbientHost.Value = host;
		string operationId = job.OperationId;
		ImportJobs.SetRunning(operationId, "正在解析整合包元数据…");

		using CancellationTokenSource cts = new CancellationTokenSource();
		CancellationToken ct = cts.Token;
		if (!PackOps.Register(ImportOperationScope, operationId, cts))
		{
			ImportJobs.Fail(operationId, ImportJobRegistry.CodeImportFailed, "导入任务注册表已满，请稍后重试。");
			TryDeleteDirQuiet(job.TempDir);
			return;
		}

		try
		{
			if (ct.IsCancellationRequested)
			{
				ImportJobs.Cancel(operationId, "导入已取消（上传阶段收到取消请求），未生成实例。");
				return;
			}

			ImportJobOutcome outcome;
			Func<ImportJobRequest, CancellationToken, Task<ImportJobOutcome>>? runner = ImportJobRunnerOverrideForTest;
			if (runner != null)
			{
				outcome = await runner(job, ct).ConfigureAwait(false);
			}
			else
			{
				outcome = await RunRealImportAsync(job, ct).ConfigureAwait(false);
			}

			ct.ThrowIfCancellationRequested();

			if (!outcome.Ok || outcome.Instance == null)
			{
				string code = outcome.Code == ImportJobRegistry.CodeUpstreamTimeout
					? ImportJobRegistry.CodeUpstreamTimeout
					: ImportJobRegistry.CodeImportFailed;
				ImportJobs.Fail(operationId, code, outcome.Message ?? "导入失败");
				return;
			}

			AppConfig latest = LoadConfig();
			latest.Instances.Add(outcome.Instance);
			latest.SelectedInstanceId = outcome.Instance.Id;
			SaveConfig(latest);
			ImportJobs.Succeed(operationId, outcome.Instance);
		}
		catch (OperationCanceledException) when (ct.IsCancellationRequested)
		{
			ImportJobs.Cancel(operationId, "导入已取消，未生成实例。");
		}
		catch (OperationCanceledException ex)
		{
			// 没被用户取消的 TaskCanceledException = 上游 HttpClient 超时。
			ImportJobs.Fail(operationId, ImportJobRegistry.CodeUpstreamTimeout, UpstreamTimeoutMessage(ex));
		}
		catch (Exception ex) when (IsUpstreamTimeoutException(ex))
		{
			ImportJobs.Fail(operationId, ImportJobRegistry.CodeUpstreamTimeout, UpstreamTimeoutMessage(ex));
		}
		catch (Exception ex)
		{
			ImportJobs.Fail(operationId, ImportJobRegistry.CodeImportFailed, "导入失败：" + ex.Message);
		}
		finally
		{
			// 结束即退场：之后的迟到取消返回"没有可取消的操作"，不会误导用户。
			try { PackOps.Cancel(ImportOperationScope, operationId); } catch { }
			TryDeleteDirQuiet(job.TempDir);
		}
	}

	private static string UpstreamTimeoutMessage(Exception ex) =>
		"上游元数据请求超时（超过 " + OutboundHttp.ImportTimeoutSeconds + " 秒）：" + ex.Message +
		"。这不是导入内容的问题，请检查网络后重新导入。";

	/// <summary>解包异常链：HttpClient 超时在不同层会包成 TaskCanceledException / TimeoutException。</summary>
	private static bool IsUpstreamTimeoutException(Exception ex)
	{
		for (Exception? current = ex; current != null; current = current.InnerException)
		{
			if (current is TimeoutException) return true;
		}

		return false;
	}

	/// <summary>真实导入：格式识别 → 交给 <see cref="InstancePackService"/> 解析/下载/建实例。</summary>
	private static async Task<ImportJobOutcome> RunRealImportAsync(ImportJobRequest job, CancellationToken ct)
	{
		try
		{
			AppConfig config = LoadConfig();
			string defaultGameDir = string.IsNullOrWhiteSpace(config.GameDirectory)
				? PlatformPaths.GetDefaultMinecraftDirectory()
				: config.GameDirectory;

			// v1.6.5：导入链路使用专用长超时客户端（120s），慢网络不再被 45s API 超时误杀。
			InstancePackService packService = new InstancePackService(
				Outbound.Import,
				defaultGameDir,
				progress => ImportJobs.SetProgress(job.OperationId, progress));

			GameInstance instance;
			switch (InstancePackService.DetectModpackFormat(job.ZipPath))
			{
				case ModpackArchiveFormat.Modrinth:
					instance = await packService.ImportModrinthPackAsync(
						job.ZipPath,
						progress => ImportJobs.SetProgress(job.OperationId, progress),
						ct).ConfigureAwait(false);
					break;
				case ModpackArchiveFormat.CurseForge:
					instance = await packService.ImportCurseForgePackAsync(
						job.ZipPath,
						config.CurseForgeApiKey ?? string.Empty,
						progress => ImportJobs.SetProgress(job.OperationId, progress),
						ct).ConfigureAwait(false);
					break;
				case ModpackArchiveFormat.Mcm:
					instance = packService.ImportMcm(job.ZipPath);
					break;
				default:
					throw new InvalidOperationException(
						"无法识别整合包格式：请上传 Modrinth (.mrpack)、CurseForge 或 MCM 格式的压缩包。");
			}

			return new ImportJobOutcome(true, instance, string.Empty, "导入完成");
		}
		catch (OperationCanceledException)
		{
			throw;
		}
		catch (Exception ex) when (IsUpstreamTimeoutException(ex))
		{
			return new ImportJobOutcome(false, null, ImportJobRegistry.CodeUpstreamTimeout, UpstreamTimeoutMessage(ex));
		}
		catch (Exception ex)
		{
			return new ImportJobOutcome(false, null, ImportJobRegistry.CodeImportFailed, "导入失败：" + ex.Message);
		}
	}

	private static string ComputeImportSha256(string path)
	{
		using FileStream fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read);
		return Convert.ToHexString(SHA256.HashData(fs)).ToLowerInvariant();
	}

	private static void TryDeleteDirQuiet(string dir)
	{
		try
		{
			if (Directory.Exists(dir)) Directory.Delete(dir, recursive: true);
		}
		catch
		{
			// 清理失败不打断主流程；会话 TTL 会再尝试。
		}
	}
}
