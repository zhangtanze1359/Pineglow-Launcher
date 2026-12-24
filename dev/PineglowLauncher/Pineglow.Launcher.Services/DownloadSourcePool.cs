using System;
using System.Collections.Generic;
using System.Linq;

namespace Pineglow.Launcher.Services;

public sealed record DownloadSourceStatus(string Url, int Attempts, int Failures, bool Exhausted, string? LastError);

/// <summary>
/// W2-2 第六阶段：候选源池（顺序回退 + 每源独立失败预算 + 来源标注）。
/// 只做纯调度：不触网；每次失败记录实际命中的来源与原因，失败到上限（默认 2）才切换到下一候选，全部耗尽返回 null。
/// </summary>
public sealed class DownloadSourcePool
{
	private readonly List<string> _urls;
	private readonly int[] _failures;
	private readonly int[] _attempts;
	private readonly string?[] _lastError;
	private readonly int _maxFailuresPerSource;
	private int _index;

	public DownloadSourcePool(IEnumerable<string>? urls, int maxFailuresPerSource = DownloadTransferPolicy.DefaultMaxFailuresPerCandidate)
	{
		_maxFailuresPerSource = Math.Max(1, maxFailuresPerSource);
		_urls = new List<string>();
		if (urls != null)
		{
			foreach (string url in urls)
			{
				if (string.IsNullOrWhiteSpace(url)) continue;
				if (!Uri.TryCreate(url.Trim(), UriKind.Absolute, out Uri? uri)) continue;
				if (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps) continue;
				if (!_urls.Contains(url.Trim(), StringComparer.Ordinal)) _urls.Add(url.Trim());
			}
		}
		_failures = new int[_urls.Count];
		_attempts = new int[_urls.Count];
		_lastError = new string?[_urls.Count];
		_index = _urls.Count == 0 ? -1 : 0;
	}

	public string? CurrentUrl => _index >= 0 && _index < _urls.Count ? _urls[_index] : null;
	public int CurrentIndex => _index;
	public int Count => _urls.Count;
	public bool Exhausted => _index < 0 || _index >= _urls.Count;

	/// <summary>登记一次实际尝试（来源标注：每次请求前调用）。返回是否仍可尝试当前源。</summary>
	public bool BeginAttempt()
	{
		if (Exhausted) return false;
		_attempts[_index]++;
		return true;
	}

	/// <summary>当前候选成功：记录来源并保持索引（供结果标注 UsedSource）。</summary>
	public string? RecordSuccess() => Exhausted ? null : _urls[_index];

	/// <summary>当前候选失败：累计失败与原因；达到独立预算则切到下一候选。返回下一候选 URL（耗尽为 null）。</summary>
	public string? RecordFailure(string? error)
	{
		if (Exhausted) return null;
		_failures[_index]++;
		_lastError[_index] = string.IsNullOrWhiteSpace(error) ? "unknown" : error;
		int next = DownloadTransferPolicy.NextCandidateIndex(_index, _urls.Count, _failures[_index], _maxFailuresPerSource);
		if (next < 0) { _index = _urls.Count; return null; }
		_index = next;
		return _urls[_index];
	}

	/// <summary>全量来源状态（顺序即优先级；影响实际请求来源可核验）。</summary>
	public IReadOnlyList<DownloadSourceStatus> Snapshot()
	{
		IReadOnlyList<DownloadSourceStatus> list = Enumerable.Range(0, _urls.Count)
			.Select(i => new DownloadSourceStatus(_urls[i], _attempts[i], _failures[i], _failures[i] >= _maxFailuresPerSource, _lastError[i]))
			.ToList();
		return list;
	}
}
