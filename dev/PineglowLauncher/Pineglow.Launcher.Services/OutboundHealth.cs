using System;

namespace Pineglow.Launcher.Services;

/// <summary>
/// W3-3 补口：被动记录「最近一次外呼」的成败，供界面判断外网是否真的可达。
///
/// 为什么需要它：前端原来只看 <c>navigator.onLine</c>，而「有网卡但外网不可达」（代理坏、DNS 挂、被墙）
/// 时它仍然是 true，界面就不会进离线提示——恰恰是弱网最需要提示的场景（真机离线验收实测）。
///
/// 约束（沿用 W3-1 的立场）：**不为探测而发额外请求**。这里只统计已经发生的出站请求结果，
/// 没有数据时返回 null（界面保持原状），绝不主动 ping。
/// </summary>
public static class OutboundHealth
{
	private static readonly object Gate = new();
	private static DateTimeOffset? _lastSuccess;
	private static DateTimeOffset? _lastFailure;
	private static string? _lastFailureKind;

	public static void RecordSuccess(DateTimeOffset now) => Record(true, now, null);

	public static void RecordFailure(DateTimeOffset now, string? kind) => Record(false, now, kind);

	private static void Record(bool ok, DateTimeOffset now, string? kind)
	{
		lock (Gate)
		{
			if (ok)
			{
				_lastSuccess = now;
			}
			else
			{
				_lastFailure = now;
				_lastFailureKind = kind;
			}
		}
	}

	/// <summary>测试/诊断用：清空记录。</summary>
	public static void Reset()
	{
		lock (Gate)
		{
			_lastSuccess = null;
			_lastFailure = null;
			_lastFailureKind = null;
		}
	}

	/// <summary>
	/// online 语义：只有「有成功记录且不比最近失败更早」才判 true；
	/// 只有失败没有成功判 false；完全没有记录判 null（未知，界面不能据此断言离线）。
	/// </summary>
	public static OutboundHealthSnapshot Snapshot()
	{
		lock (Gate)
		{
			bool? online;
			if (_lastSuccess == null && _lastFailure == null) online = null;
			else if (_lastFailure == null) online = true;
			else if (_lastSuccess == null) online = false;
			else online = _lastSuccess >= _lastFailure;

			return new OutboundHealthSnapshot(online, _lastSuccess, _lastFailure, _lastFailureKind);
		}
	}
}

public sealed record OutboundHealthSnapshot(bool? Online, DateTimeOffset? LastSuccessAt, DateTimeOffset? LastFailureAt, string? LastFailureKind);
