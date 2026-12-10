using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Threading;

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
	public const string StateRunning = "running";
	public const string StateCancelling = "cancelling";
	public const string StateOk = "ok";
	public const string StatePartial = "partial";
	public const string StateTimeout = "timeout";
	public const string StateError = "error";
	public const string StateCancelled = "cancelled";
	public const string StateSkipped = "skipped";
}

/// <summary>
/// 退出后备份的状态登记表。退出监听与「手动重试」都会写这里；
/// <c>/api/game-status</c> 只读最近一条，供观察窗口在不加载配置的情况下看到结果。
///
/// 为什么不用 <see cref="RunningInstanceRegistry.GameExitInfo"/> 直接携带：
/// 退出记录在备份**开始前**就已产生，备份结果要等几秒到 20 秒后才确定；
/// 把可变结果塞进不可变退出记录会让早到的轮询看到错误快照。
///
/// 取消入口（T-02）：备份开始时登记一个仍在运行的 <see cref="CancellationTokenSource"/>；
/// <c>POST /api/instances/{id}/auto-backup/cancel</c> 只能取消**当前**这次退出备份，
/// 并核对界面看到的 updateId，避免重试后误取消新任务。
/// </summary>
public static class AutoBackupStatusRegistry
{
	private sealed record ActiveBackup(long UpdateId, string InstanceId, string GameDirectory, CancellationTokenSource Cancellation);

	private static readonly object Gate = new object();
	private static readonly Dictionary<string, ActiveBackup> Active = new(StringComparer.Ordinal);
	// instanceId -> 实际游戏目录。Pending 是 running 之前的窗口，但此时备份任务已经受理，
	// 启动链也必须能看到它——否则会在 running 状态写出来之前把游戏放进去。
	private static readonly Dictionary<string, string> Pending = new(StringComparer.Ordinal);
	private static long _updateSeq;
	private static AutoBackupStatus? _last;

	public static AutoBackupStatus? Last
	{
		get { lock (Gate) { return _last; } }
	}

	/// <summary>
	/// 退出事件已登记、退出备份任务已受理但尚未进入 <c>running</c> 的窗口。
	/// 界面观察窗口据此在 runningCount=0 后再多等一拍，避免快速备份在第一次轮询前
	/// 就完成而被当成历史结果（T-02 真机反例，2026-12-10）。
	/// </summary>
	public static bool IsPending
	{
		get { lock (Gate) { return Pending.Count > 0; } }
	}

	/// <summary>
	/// 退出事件已登记，备份任务已经受理；记录它对应的实际游戏目录。
	/// 同一实例重复标记时以最后一次传入的目录为准。
	/// </summary>
	public static void MarkPending(string instanceId, string gameDirectory = "")
	{
		lock (Gate)
		{
			string key = instanceId ?? string.Empty;
			Pending[key] = NormalizeDirectory(gameDirectory);
		}
	}

	public static void ClearPending(string instanceId)
	{
		lock (Gate) { Pending.Remove(instanceId ?? string.Empty); }
	}

	/// <summary>该实例是否处于「已受理、尚未进入 running」的备份窗口。</summary>
	public static bool IsPendingForInstance(string instanceId)
	{
		lock (Gate) { return Pending.ContainsKey(instanceId ?? string.Empty); }
	}

	/// <summary>
	/// 该游戏目录是否有退出备份正在写（含 pending 窗口）。
	/// 启动链据此等待，避免一边启动游戏一边打包同一份存档。
	/// 按实际目录而非实例 ID 匹配，覆盖多个实例共享游戏目录的情况。
	/// </summary>
	public static bool IsBackupActiveForDirectory(string gameDirectory)
	{
		string target = NormalizeDirectory(gameDirectory);
		if (target.Length == 0) return false;
		lock (Gate)
		{
			foreach (string pendingDir in Pending.Values)
			{
				if (DirectoryEquals(pendingDir, target)) return true;
			}
			foreach (ActiveBackup active in Active.Values)
			{
				if (DirectoryEquals(active.GameDirectory, target)) return true;
			}
			return false;
		}
	}

	/// <summary>同一实例（无论 pending 还是 running）是否还在备份；用于实例级启动门。</summary>
	public static bool IsBackupActiveForInstance(string instanceId)
	{
		string key = instanceId ?? string.Empty;
		lock (Gate) { return Pending.ContainsKey(key) || Active.ContainsKey(key); }
	}

	private static string NormalizeDirectory(string? gameDirectory)
	{
		if (string.IsNullOrWhiteSpace(gameDirectory)) return string.Empty;
		try
		{
			return Path.GetFullPath(gameDirectory)
				.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
		}
		catch
		{
			return gameDirectory!.Trim();
		}
	}

	private static bool DirectoryEquals(string left, string right)
		=> left.Length > 0 && right.Length > 0
			&& string.Equals(left, right, StringComparison.OrdinalIgnoreCase);

	/// <summary>
	/// 备份真正要开始时调用。返回的状态是 <c>running</c>，同时把**调用方提供的**
	/// 取消源登记到该实例——执行层与取消入口必须共用同一个源，否则取消只是改界面。
	/// 完成/超时/异常后调用 <see cref="Complete"/> 注销，避免取消入口残留到下一次退出。
	/// </summary>
	public static AutoBackupStatus BeginRunning(
		long exitEventId,
		string instanceId,
		string message,
		CancellationTokenSource cancellation,
		string gameDirectory = "")
	{
		lock (Gate)
		{
			string key = instanceId ?? string.Empty;
			string directory = NormalizeDirectory(gameDirectory);
			if (directory.Length == 0 && Pending.TryGetValue(key, out string? pendingDirectory))
			{
				directory = pendingDirectory;
			}
			// 同一实例理论上不会并发两次退出备份；若上一次尚未注销（例如界面重试），
			// 先作废旧任务再登记新任务，保证取消入口只会作用于最新一次。
			if (Active.TryGetValue(key, out ActiveBackup? previous))
			{
				if (!ReferenceEquals(previous.Cancellation, cancellation))
				{
					try { previous.Cancellation.Cancel(); } catch { }
					try { previous.Cancellation.Dispose(); } catch { }
				}
				Active.Remove(key);
			}

			_updateSeq++;
			AutoBackupStatus status = new AutoBackupStatus(
				_updateSeq,
				exitEventId,
				key,
				AutoBackupStatus.StateRunning,
				message ?? string.Empty,
				false,
				0,
				0,
				DateTimeOffset.Now);
			_last = status;
			Active[key] = new ActiveBackup(status.UpdateId, key, directory, cancellation);
			Debug.WriteLine($"[auto-backup] status=running updateId={status.UpdateId} instance={instanceId} dir={directory}");
			return status;
		}
	}

	/// <summary>
	/// 界面取消当前退出备份。只有实例与 updateId 都匹配才接受，防止旧提示取消新任务。
	/// 返回 <c>cancelling</c> 状态；真正的 <c>cancelled</c> 结果仍由备份执行层在安全点返回。
	/// </summary>
	public static bool TryCancel(string instanceId, long updateId, out AutoBackupStatus? status, out string message)
	{
		lock (Gate)
		{
			status = null;
			string key = instanceId ?? string.Empty;
			if (!Active.TryGetValue(key, out ActiveBackup? active) || active.UpdateId != updateId)
			{
				message = "当前没有可取消的退出备份（可能已完成或已被取消）。";
				return false;
			}

			try
			{
				active.Cancellation.Cancel();
			}
			catch (ObjectDisposedException)
			{
				message = "当前备份已结束，无需取消。";
				return false;
			}

			_updateSeq++;
			AutoBackupStatus cancelling = new AutoBackupStatus(
				_updateSeq,
				_last?.ExitEventId ?? 0,
				key,
				AutoBackupStatus.StateCancelling,
				"正在取消退出备份（当前存档写完就停）…",
				false,
				_last?.BackedUpCount ?? 0,
				_last?.FailedCount ?? 0,
				DateTimeOffset.Now);
			_last = cancelling;
			status = cancelling;
			message = cancelling.Message;
			Debug.WriteLine($"[auto-backup] status=cancelling updateId={cancelling.UpdateId} instance={instanceId}");
			return true;
		}
	}

	/// <summary>备份执行层返回结果后注销取消源；即使没有 BeginRunning（禁用/无存档）也允许记录。</summary>
	public static void Complete(long updateId, string instanceId)
	{
		lock (Gate)
		{
			string key = instanceId ?? string.Empty;
			if (Active.TryGetValue(key, out ActiveBackup? active) && active.UpdateId == updateId)
			{
				Active.Remove(key);
				try { active.Cancellation.Dispose(); } catch { }
			}
		}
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

	/// <summary>测试用：清空状态并释放所有仍在等待的取消源。</summary>
	internal static void ResetForTest()
	{
		lock (Gate)
		{
			Pending.Clear();
			foreach (ActiveBackup active in Active.Values)
			{
				try { active.Cancellation.Cancel(); } catch { }
				try { active.Cancellation.Dispose(); } catch { }
			}
			Active.Clear();
			_last = null;
			_updateSeq = 0;
		}
	}
}
