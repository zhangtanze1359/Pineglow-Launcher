using System;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;

namespace Pineglow.Launcher.Services;

public sealed record ResumableDownloadRequest(string Url, string DestinationPath, string? ExpectedSha256 = null, long? ExpectedSize = null, string? Validator = null);

public sealed record ResumableDownloadResult(string Path, long Bytes, bool Resumed, bool AlreadyComplete, int Attempts);

/// <summary>
/// W2-2 第二阶段（执行器，先供更新/下载复用，尚未替换旧下载器）：真实 HTTP 流式下载到 .part，
/// 使用 DownloadTransferPolicy 处理 Range/If-Range、200/206/416、429 Retry-After 与退避；完成后校验大小/SHA-256 再原子移动到目标。
/// 不完整/失败时保留 .part 供下次续传（哈希不符则删除，避免坏块被继续追加）；取消时保留 .part 供续传。
/// </summary>
public static class ResumableHttpDownloader
{
	public static async Task<ResumableDownloadResult> DownloadAsync(HttpClient http, ResumableDownloadRequest request, int maxAttempts = 4, TimeSpan? retryBase = null, CancellationToken ct = default, DownloadRetryCoordinator? retryCoordinator = null, IProgress<double>? progress = null)
	{
		if (http == null) throw new ArgumentNullException(nameof(http));
		if (request == null) throw new ArgumentNullException(nameof(request));
		if (string.IsNullOrWhiteSpace(request.Url)) throw new ArgumentException("URL 不能为空", nameof(request));
		if (string.IsNullOrWhiteSpace(request.DestinationPath)) throw new ArgumentException("目标路径不能为空", nameof(request));
		int attemptsLimit = Math.Max(1, maxAttempts);
		TimeSpan backoffBase = retryBase ?? TimeSpan.FromMilliseconds(200);
		TimeSpan backoffCap = TimeSpan.FromSeconds(10);
		string dest = request.DestinationPath;
		Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(dest)) ?? ".");
		string part = dest + ".part";
		bool resumed = false;
		int attempts = 0;

		for (int attempt = 1; attempt <= attemptsLimit; attempt++)
		{
			ct.ThrowIfCancellationRequested();
			if (retryCoordinator != null)
			{
				// 并发下载共享 429 冷却：在发请求前先等（最多 300 秒；取消可中断等待）。
				TimeSpan pending = retryCoordinator.GetDelay(request.Url, DateTimeOffset.UtcNow);
				if (pending > TimeSpan.Zero) await Task.Delay(pending, ct).ConfigureAwait(false);
			}
			attempts = attempt;
			long existing = File.Exists(part) ? new FileInfo(part).Length : 0;
			string? range = DownloadTransferPolicy.BuildRangeHeader(existing, request.Validator, out string? ifRange);
			using var msg = new HttpRequestMessage(HttpMethod.Get, request.Url);
			if (range != null) msg.Headers.TryAddWithoutValidation("Range", range);
			if (ifRange != null) msg.Headers.TryAddWithoutValidation("If-Range", ifRange);
			using HttpResponseMessage resp = await http.SendAsync(msg, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false);
			int status = (int)resp.StatusCode;

			if (status == 429)
			{
				TimeSpan wait = DownloadTransferPolicy.ParseRetryAfter(resp.Headers.RetryAfter?.ToString(), DateTimeOffset.UtcNow)
					?? DownloadTransferPolicy.BackoffDelay(attempt - 1, backoffBase, backoffCap);
				retryCoordinator?.Record429(request.Url, wait, DateTimeOffset.UtcNow);
				if (attempt == attemptsLimit) throw new InvalidOperationException("HTTP 429 限流，重试次数已耗尽");
				await Task.Delay(wait, ct).ConfigureAwait(false);
				continue;
			}
			if (status >= 500 || status == 408)
			{
				if (attempt == attemptsLimit) throw new InvalidOperationException("下载失败：HTTP " + status);
				await Task.Delay(DownloadTransferPolicy.BackoffDelay(attempt - 1, backoffBase, backoffCap), ct).ConfigureAwait(false);
				continue;
			}

			long? rangeStart = null, rangeTotal = null;
			ParseContentRange(resp.Content.Headers.ContentRange, out rangeStart, out rangeTotal);
			string? responseValidator = resp.Headers.ETag?.ToString() ?? (resp.Content.Headers.LastModified.HasValue ? resp.Content.Headers.LastModified.Value.ToString("R") : null);
			RangeEvaluation verdict = DownloadTransferPolicy.Evaluate(existing, status, resp.Content.Headers.ContentLength, rangeStart, rangeTotal, responseValidator, ifRange);
			if (verdict.Decision == RangeDecision.AlreadyComplete)
			{
				VerifyOrThrow(part, request);
				File.Move(part, dest, overwrite: true);
				return new ResumableDownloadResult(dest, new FileInfo(dest).Length, Resumed: true, AlreadyComplete: true, attempts);
			}
			if (status != 200 && status != 206)
			{
				if (attempt == attemptsLimit) throw new InvalidOperationException("下载失败：HTTP " + status + (verdict.Reason != null ? "（" + verdict.Reason + "）" : string.Empty));
				await Task.Delay(DownloadTransferPolicy.BackoffDelay(attempt - 1, backoffBase, backoffCap), ct).ConfigureAwait(false);
				continue;
			}
			bool append = verdict.Decision == RangeDecision.AppendPartial && File.Exists(part);
			if (verdict.Truncate && File.Exists(part)) File.Delete(part);
			if (append) resumed = true;
			long? progressTotal = request.ExpectedSize ?? rangeTotal ?? (status == 200 ? resp.Content.Headers.ContentLength : null);
			if (progressTotal.HasValue && progressTotal.Value <= 0) progressTotal = null;
			await using (Stream source = await resp.Content.ReadAsStreamAsync(ct).ConfigureAwait(false))
			await using (var file = new FileStream(part, append ? FileMode.Append : FileMode.Create, FileAccess.Write, FileShare.None, 81920, useAsync: true))
			{
				byte[] buffer = new byte[81920];
				int read;
				while ((read = await source.ReadAsync(buffer.AsMemory(0, buffer.Length), ct).ConfigureAwait(false)) > 0)
				{
					await file.WriteAsync(buffer.AsMemory(0, read), ct).ConfigureAwait(false);
					if (progress != null)
					{
						double ratio = progressTotal.HasValue ? Math.Min(1.0, (double)file.Length / progressTotal.Value) : 0.0;
						progress.Report(ratio);
					}
				}
				await file.FlushAsync(ct).ConfigureAwait(false);
			}

			long got = new FileInfo(part).Length;
			if (request.ExpectedSize.HasValue && got != request.ExpectedSize.Value)
			{
				if (got < request.ExpectedSize.Value && attempt < attemptsLimit)
				{
					// 不完整：保留 .part，下一轮按已有字节续传；若服务端不支持 Range，下一轮 Evaluate 会从头截断重下。
					continue;
				}
				throw new InvalidOperationException("下载不完整：声明 " + request.ExpectedSize.Value + " 字节，实际 " + got + " 字节");
			}
			VerifyOrThrow(part, request);
			File.Move(part, dest, overwrite: true);
			return new ResumableDownloadResult(dest, new FileInfo(dest).Length, resumed, AlreadyComplete: false, attempts);
		}
		throw new InvalidOperationException("下载失败：重试次数已耗尽");
	}

	private static void VerifyOrThrow(string part, ResumableDownloadRequest request)
	{
		if (!string.IsNullOrWhiteSpace(request.ExpectedSha256))
		{
			// 流式哈希：大文件不整份读入内存（旧实现 File.ReadAllBytes 会造成大更新包内存峰值）。
			string actual;
			using (FileStream stream = new FileStream(part, FileMode.Open, FileAccess.Read, FileShare.Read))
			{
				actual = Convert.ToHexString(SHA256.HashData(stream)).ToLowerInvariant();
			}
			if (!string.Equals(actual, request.ExpectedSha256!.Trim(), StringComparison.OrdinalIgnoreCase))
			{
				File.Delete(part); // 坏块不得已保留：下一轮必须从头下载，不能把错误内容继续追加
				throw new InvalidOperationException("校验失败：SHA-256 与预期不一致");
			}
		}
	}

	internal static void ParseContentRange(ContentRangeHeaderValue? header, out long? start, out long? total)
	{
		start = null;
		total = null;
		if (header == null) return;
		if (header.From.HasValue) start = header.From.Value;
		if (header.Length.HasValue) total = header.Length.Value;
	}
}
