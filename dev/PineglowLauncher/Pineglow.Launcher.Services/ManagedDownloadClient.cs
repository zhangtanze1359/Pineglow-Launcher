using System;
using System.Collections.Generic;
using System.IO;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;

namespace Pineglow.Launcher.Services;

public sealed record ManagedDownloadRequest(IReadOnlyList<string> Urls, string DestinationPath, string? ExpectedSha256 = null, long? ExpectedSize = null, string? Validator = null);

public sealed record ManagedDownloadResult(string Path, long Bytes, string SourceUrl, int Attempts, string? LastError);

/// <summary>
/// W2-2 第七阶段：把候选源池、统一并发闸门、429 全局冷却与 ResumableHttpDownloader 组装成一个执行入口。
/// 每个候选源按独立失败预算重试；429 由协调器登记冷却并在下一次尝试前等待；成功后返回真实命中的来源（sourceUrl）。
/// W2-2 第九阶段起已由 UpdateService.DownloadUpdateAsync 经 UpdateDownloadRuntime 在生产更新链调用；
/// 版本/内容下载器仍待接入同一执行入口。
/// </summary>
public sealed class ManagedDownloadClient
{
	private readonly DownloadConcurrencyGate _gate;
	private readonly DownloadRetryCoordinator _coordinator;
	private readonly int _maxFailuresPerSource;

	public ManagedDownloadClient(DownloadConcurrencyGate gate, DownloadRetryCoordinator coordinator, int maxFailuresPerSource = DownloadTransferPolicy.DefaultMaxFailuresPerCandidate)
	{
		_gate = gate ?? throw new ArgumentNullException(nameof(gate));
		_coordinator = coordinator ?? throw new ArgumentNullException(nameof(coordinator));
		_maxFailuresPerSource = Math.Max(1, maxFailuresPerSource);
	}

	public async Task<ManagedDownloadResult> DownloadAsync(HttpClient http, ManagedDownloadRequest request, CancellationToken ct = default, IProgress<double>? progress = null)
	{
		if (http == null) throw new ArgumentNullException(nameof(http));
		if (request == null) throw new ArgumentNullException(nameof(request));
		var pool = new DownloadSourcePool(request.Urls, _maxFailuresPerSource);
		if (pool.Exhausted) throw new InvalidOperationException("没有可用的下载候选源");
		int attempts = 0;
		string? lastError = null;
		using IDisposable lease = await _gate.EnterAsync(ct).ConfigureAwait(false);
		while (!pool.Exhausted)
		{
			ct.ThrowIfCancellationRequested();
			if (!pool.BeginAttempt()) break;
			string url = pool.CurrentUrl!;
			attempts++;
			try
			{
				ResumableDownloadResult result = await ResumableHttpDownloader.DownloadAsync(
					http,
					new ResumableDownloadRequest(url, request.DestinationPath, request.ExpectedSha256, request.ExpectedSize, request.Validator),
					maxAttempts: 1, retryBase: null, ct: ct, retryCoordinator: _coordinator, progress: progress).ConfigureAwait(false);
				string source = pool.RecordSuccess() ?? url;
				return new ManagedDownloadResult(result.Path, result.Bytes, source, attempts, lastError);
			}
			catch (Exception ex) when (!ct.IsCancellationRequested && ex is InvalidOperationException or HttpRequestException or IOException)
			{
				lastError = ex.Message;
				pool.RecordFailure(lastError);
			}
		}
		throw new InvalidOperationException("所有候选源均失败：" + (lastError ?? "unknown"));
	}
}
