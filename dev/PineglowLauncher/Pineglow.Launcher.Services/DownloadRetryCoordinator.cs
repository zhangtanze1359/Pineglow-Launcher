using System;
using System.Collections.Generic;

namespace Pineglow.Launcher.Services;

/// <summary>
/// W2-2 第五阶段：进程内全局 429 Retry-After 退避协调器。
/// 任一候选/主机收到 429 后登记冷却截止时间（全局 + 按主机），其它并发下载在真正发请求前先等待，避免继续撞限流；
/// 时间由调用方传入（可测），不触网、不持久化（进程重启后重新按服务端响应学习）。
/// </summary>
public sealed class DownloadRetryCoordinator
{
	public const int MaxCooldownSeconds = 300;
	private readonly object _gate = new();
	private readonly Dictionary<string, DateTimeOffset> _hostUntil = new(StringComparer.OrdinalIgnoreCase);
	private DateTimeOffset _globalUntil = DateTimeOffset.MinValue;

	/// <summary>登记一次 429 的冷却（delay 夹取到 [0,300s]；负数/零不产生冷却）。返回实际登记的全局截止时间。</summary>
	public DateTimeOffset Record429(string? url, TimeSpan delay, DateTimeOffset now)
	{
		if (delay < TimeSpan.Zero) delay = TimeSpan.Zero;
		if (delay.TotalSeconds > MaxCooldownSeconds) delay = TimeSpan.FromSeconds(MaxCooldownSeconds);
		if (delay == TimeSpan.Zero) return _globalUntil;
		DateTimeOffset until = now + delay;
		string? host = TryHost(url);
		lock (_gate)
		{
			if (until > _globalUntil) _globalUntil = until;
			if (host != null && (!_hostUntil.TryGetValue(host, out DateTimeOffset existing) || until > existing)) _hostUntil[host] = until;
			return _globalUntil;
		}
	}

	/// <summary>当前还应等待多久：全局冷却与目标主机冷却取较晚者；已过期或没有冷却返回 Zero。不修改状态。</summary>
	public TimeSpan GetDelay(string? url, DateTimeOffset now)
	{
		string? host = TryHost(url);
		lock (_gate)
		{
			DateTimeOffset until = _globalUntil;
			if (host != null && _hostUntil.TryGetValue(host, out DateTimeOffset hostUntil) && hostUntil > until) until = hostUntil;
			if (until <= now) return TimeSpan.Zero;
			return until - now;
		}
	}

	public void Reset()
	{
		lock (_gate)
		{
			_globalUntil = DateTimeOffset.MinValue;
			_hostUntil.Clear();
		}
	}

	private static string? TryHost(string? url)
	{
		if (string.IsNullOrWhiteSpace(url)) return null;
		return Uri.TryCreate(url, UriKind.Absolute, out Uri? uri) && !string.IsNullOrWhiteSpace(uri.Host) ? uri.Host : null;
	}
}
