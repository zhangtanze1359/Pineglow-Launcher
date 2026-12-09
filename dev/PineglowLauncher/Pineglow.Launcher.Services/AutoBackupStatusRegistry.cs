using System;
using System.Diagnostics;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 一次「退出后自动备份」的可观测结果。界面按 <see cref="UpdateId"/> 去重，
/// 失败/超时/取消的 <see cref="Retryable"/> 为 true，前端可据此提供重试入口。
/// </summary>
public sealed record AutoBackupStatus(
	long UpdateId,
	long ExitEventId,
	string InstanceId,
	string State,
	string Message,
	bool Retryable,
	int BackedUpCount,
	int FailedCount,
	DateTimeOffset UpdatedAt)
{
	public const string StateOk = "ok";
	public const string StatePartial = "partial";
	public const string StateTimeout = "timeout";
	public const string StateError = "error";
	public const string StateSkipped = "skipped";
}

/// <summary>
/// 退出后备份的状态登记表。退出监听与「手动重试」都会写这里；
/// <c>/api/game-status</c> 只读最近一条，供观察窗口在不加载配置的情况下看到结果。
///
/// 为什么不用 <see cref="RunningInstanceRegistry.GameExitInfo"/> 直接携带：
/// 退出记录在备份**开始前**就已产生，备份结果要等几秒到 20 秒后才确定；
/// 把可变结果塞进不可变退出记录会让早到的轮询看到错误快照。
/// </summary>
public static class AutoBackupStatusRegistry
{
	private static readonly object Gate = new object();
	private static long _updateSeq;
	private static AutoBackupStatus? _last;

	public static AutoBackupStatus? Last
	{
		get { lock (Gate) { return _last; } }
	}

	public static AutoBackupStatus Record(
		long exitEventId,
		string instanceId,
		string state,
		string message,
		bool retryable,
		int backedUpCount,
		int failedCount)
	{
		lock (Gate)
		{
			_updateSeq++;
			AutoBackupStatus status = new AutoBackupStatus(
				_updateSeq,
				exitEventId,
				instanceId ?? string.Empty,
				state,
				message ?? string.Empty,
				retryable,
				backedUpCount,
				failedCount,
				DateTimeOffset.Now);
			_last = status;
			Debug.WriteLine($"[auto-backup] status={state} retryable={retryable} message={message}");
			return status;
		}
	}

	internal static void ResetForTest()
	{
		lock (Gate)
		{
			_last = null;
			_updateSeq = 0;
		}
	}
}
