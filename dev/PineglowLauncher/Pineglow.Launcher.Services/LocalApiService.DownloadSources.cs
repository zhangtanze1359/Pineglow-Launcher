using System;
using System.Linq;
using System.Net;
using System.Threading.Tasks;

namespace Pineglow.Launcher.Services;

/// <summary>W3-1 R8：下载来源诊断（被动记录真实命中；未发生下载的资源类无记录，不主动探测）。</summary>
public static partial class LocalApiService
{
	private static async Task HandleDownloadSourcesDiagnosticsAsync(HttpListenerResponse response)
	{
		string configuredSource = MirrorHelper.Normalize(LoadConfig().DownloadSource);
		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			generatedAt = DateTimeOffset.UtcNow,
			sourcePolicy = "passive",
			downloadSource = configuredSource,
			mirrorOverride = !string.Equals(configuredSource, "official", StringComparison.OrdinalIgnoreCase),
			note = "只记录实际发生的下载：首选/备选来源、是否回退、尝试次数、上次失败与时间；不主动探测，未下载的资源类暂无记录。",
			records = DownloadSourceDiagnostics.List().Select(r => new
			{
				resourceClass = r.ResourceClass,
				candidateUrls = r.CandidateUrls,
				hitSourceUrl = r.HitSourceUrl,
				hitHost = r.HitHost,
				usedFallback = r.UsedFallback,
				attempts = r.Attempts,
				lastError = r.LastError,
				succeeded = r.Succeeded,
				updatedAt = r.UpdatedAt,
				lastSuccessAt = r.LastSuccessAt,
				lastFailureAt = r.LastFailureAt,
				consecutiveFailures = r.ConsecutiveFailures,
				history = DownloadSourceDiagnostics.History(r.ResourceClass).Select(e => new
				{
					at = e.At,
					ok = e.Succeeded,
					hitHost = e.HitHost,
					usedFallback = e.UsedFallback,
					attempts = e.Attempts,
					error = e.Error
				})
			})
		});
	}
}
