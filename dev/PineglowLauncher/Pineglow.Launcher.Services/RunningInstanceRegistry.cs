using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;

namespace Pineglow.Launcher.Services;

/// <summary>
/// MR03 收尾：服务端"实例正在运行"的注册表。
///
/// 为什么需要它：MR03 的验收要求"运行中的实例不得从列表移除"，但当时全仓**不存在**任何运行态记录 ——
/// <c>HandleLaunchAsync</c> 派发进程后不保留状态，因此那一轮只实现了 Bisect 活动守卫，
/// 并在报告里如实记为未达成项。本类补上这一块。
///
/// 设计要点：
///   - **自愈**：进程已经退出时顺手清掉条目。否则一次异常的退出监听就会留下陈旧条目，
///     永久挡住"从列表移除"——那是比"漏挡"更糟的失败模式；
///   - 不持有 <see cref="Process"/> 的强生命周期依赖：没有进程对象时按 PID 复查；
///   - 无法判定时**保守地认为仍在运行**（宁可多挡一次，也不要在游戏运行时把实例移走）。
/// </summary>
public static class RunningInstanceRegistry
{
	private sealed record Entry(int Pid, DateTimeOffset StartedAt, Process? Process, bool Launching);

	private static readonly ConcurrentDictionary<string, Entry> Running =
		new ConcurrentDictionary<string, Entry>(StringComparer.OrdinalIgnoreCase);

	/// <summary>当前登记在册的运行中实例数（不触发自愈清理）。</summary>
	public static int Count => Running.Count;

	/// <summary>启动成功后登记。重复登记同一实例以最后一次为准。</summary>
	public static void MarkRunning(string instanceId, Process process)
	{
		if (string.IsNullOrWhiteSpace(instanceId) || process == null)
		{
			return;
		}

		Running[instanceId] = new Entry(process.Id, DateTimeOffset.Now, process, Launching: false);
	}

	/// <summary>按 PID 登记（用于没有进程对象的路径与测试）。</summary>
	public static void MarkRunningPid(string instanceId, int pid)
	{
		if (string.IsNullOrWhiteSpace(instanceId) || pid <= 0)
		{
			return;
		}

		Running[instanceId] = new Entry(pid, DateTimeOffset.Now, null, Launching: false);
	}

	/// <summary>退出监听里调用：清掉条目。</summary>
	public static void MarkExited(string instanceId)
	{
		if (string.IsNullOrWhiteSpace(instanceId))
		{
			return;
		}

		Running.TryRemove(instanceId, out _);
	}

	/// <summary>
	/// 该实例是否正在运行。<paramref name="pid"/> 返回登记到的进程号（0 表示没有）。
	/// 进程已消失时会顺手清理条目（自愈）。
	/// </summary>
	public static bool IsRunning(string instanceId, out int pid)
	{
		pid = 0;
		if (string.IsNullOrWhiteSpace(instanceId))
		{
			return false;
		}

		if (!Running.TryGetValue(instanceId, out Entry? entry))
		{
			return false;
		}

		// 预约中（已占位但进程还没起来）：同样视为占用，否则第二次启动会挤进来。
		if (entry.Launching)
		{
			pid = 0;
			return true;
		}

		try
		{
			if (entry.Process != null)
			{
				if (entry.Process.HasExited)
				{
					Running.TryRemove(instanceId, out _);
					return false;
				}
			}
			else
			{
				using Process probe = Process.GetProcessById(entry.Pid);
				if (probe.HasExited)
				{
					Running.TryRemove(instanceId, out _);
					return false;
				}
			}
		}
		catch (ArgumentException)
		{
			// 进程不存在（PID 已回收或从未存在）→ 自愈
			Running.TryRemove(instanceId, out _);
			return false;
		}
		catch
		{
			// 无法判定（权限等）→ 保守地认为仍在运行，不放开守卫
		}

		pid = entry.Pid;
		return true;
	}

		/// <summary>
	/// 取运行中实例的进程对象，供「结束游戏」使用（2026-11-30 实机验证发现 D3：原本没有任何停止入口）。
	///
	/// 与 <see cref="IsRunning"/> 的差别只在返回值用途：这里把进程对象一并交出去，方便调用方
	/// 先 <c>CloseMainWindow</c>（等同用户点窗口关闭，游戏会正常存档退出），失败再降级强杀。
	/// 进程已退出时 <see cref="IsRunning"/> 会顺手自愈并返回 false，因此本方法不会交出陈旧进程。
	/// <paramref name="process"/> 可能为 null（预约中尚无进程对象，或按 PID 登记且已无权访问），
	/// 调用方此时应退回按 <paramref name="pid"/> 处理。
	/// </summary>
	public static bool TryGetRunningProcess(string instanceId, out int pid, out Process? process)
	{
		process = null;
		if (!IsRunning(instanceId, out pid))
		{
			return false;
		}

		if (Running.TryGetValue(instanceId, out Entry? entry))
		{
			process = entry.Process;
			if (process == null && entry.Pid > 0)
			{
				try
				{
					process = Process.GetProcessById(entry.Pid);
				}
				catch
				{
					// 拿不到进程对象不算"没在运行"：仍按 PID 让调用方决策
					process = null;
				}
			}
		}

		return true;
	}

	/// <summary>
	/// 原子预约：把「检查该实例是否在运行」与「登记一个启动中占位」合并成一次原子操作。
	/// 原先 HandleLaunchAsync 是「先 IsRunning 再 MarkRunning」，两次并发请求之间存在窗口，
	/// 可能都通过检查 → 同一实例起两个游戏进程同时写同一份存档。现在只有一个请求能 TryAdd 成功。
	/// 返回 false 时 existingPid 给出占用者 PID（0 表示正在启动中、还没有 PID）。
	/// 调用方必须在启动失败时调用 AbortLaunch，否则该实例会被永久挡住。
	/// </summary>
	public static bool TryBeginLaunch(string instanceId, out int existingPid)
	{
		existingPid = 0;
		if (string.IsNullOrWhiteSpace(instanceId))
		{
			return false;
		}

		// 先自愈：进程已退出时 IsRunning 会顺手清掉条目，避免陈旧条目永久挡住启动
		if (IsRunning(instanceId, out existingPid))
		{
			return false;
		}

		// 测试缝：在「检查」与「占位」之间插入同步点。
		// 用途：让**非原子实现**的竞争窗口**确定性地**暴露（见 InstanceLaunchGuardTests 的 barrier 用例）。
		// 生产路径上该委托恒为 null，不产生开销。
		BeforeReserveForTest?.Invoke();

		// TryAdd 是原子的：只有当前没有条目才写入成功
		if (!Running.TryAdd(instanceId, new Entry(0, DateTimeOffset.Now, null, Launching: true)))
		{
			IsRunning(instanceId, out existingPid);
			return false;
		}

		return true;
	}

	/// <summary>
	/// 启动失败时释放预约。只释放「预约中」的条目：若已升级成真实进程登记，则不动它。
	/// </summary>
	public static void AbortLaunch(string instanceId)
	{
		if (string.IsNullOrWhiteSpace(instanceId))
		{
			return;
		}

		if (Running.TryGetValue(instanceId, out Entry? entry) && entry.Launching)
		{
			Running.TryRemove(instanceId, out _);
		}
	}
public static bool IsRunning(string instanceId) => IsRunning(instanceId, out _);

	/// <summary>
	/// 测试缝：在 <see cref="TryBeginLaunch"/> 的「检查是否在运行」与「TryAdd 占位」之间调用。
	///
	/// 存在的理由：把 <c>TryAdd</c> 换成「检查后再赋值」这类**非原子**实现时，
	/// 竞争窗口只有纳秒级，普通并发用例**抓不到**（第 43 轮实测：32 并发下非原子实现也恰好 1 个赢家）。
	/// 测试可以在这里放一个屏障，让所有线程**都**先过检查、再一起去占位 ——
	/// 于是原子实现仍然恰好 1 个赢家，而非原子实现会**全部**赢，RED 变得确定性可复现。
	///
	/// 生产路径上恒为 <c>null</c>。
	/// </summary>
	internal static Action? BeforeReserveForTest { get; set; }

	/// <summary>测试缝：直接登记一个 PID（通常用测试进程自己的 PID，保证"活着"）。</summary>
	internal static void MarkRunningForTest(string instanceId, int pid) => MarkRunningPid(instanceId, pid);

	/* ================= 游戏退出记录（N09-09 补充：秒退/异常退出显式提示） =================
	 * 背景：游戏秒退时「ExitCode=…」只写启动器日志，界面无任何提示，
	 * 用户体感是「点了开始游戏没反应」。退出监听把最近一次退出登记在这里，
	 * 前端观察窗口经轻量端点轮询，按事件号去重后给一条持久提示。
	 */

	/// <summary>一次游戏退出记录。<see cref="EventId"/> 单调递增，供界面按事件去重。</summary>
	public sealed record GameExitInfo(long EventId, string InstanceId, int? ExitCode, double DurationMs, DateTimeOffset StartedAt, DateTimeOffset ExitedAt, string? DumpPath = null)
	{
		/// <summary>秒退阈值：从拉起进程到退出不足 15 秒视为秒退。</summary>
		public const double QuickExitThresholdMs = 15000;

		/// <summary>秒退：进程存活不足 <see cref="QuickExitThresholdMs"/>。</summary>
		public bool QuickExit => DurationMs < QuickExitThresholdMs;

		/// <summary>需要显式提示用户：秒退，或退出码非 0（运行中崩溃）。</summary>
		public bool NeedsNotice => QuickExit || ExitCode != 0;
	}

	private static readonly object ExitGate = new object();
	private static long _exitEventSeq;
	private static GameExitInfo? _lastGameExit;

	/// <summary>退出记录环形缓冲容量。够覆盖「观测窗口单次轮询间隔内的多次退出」。</summary>
	private const int RecentExitCapacity = 32;

	/// <summary>最近的退出记录，按事件号递增排列；超过容量丢最旧的。</summary>
	private static readonly List<GameExitInfo> _recentExits = new List<GameExitInfo>();

	/// <summary>最近一次游戏退出记录；尚无退出则为 null。线程安全。</summary>
	public static GameExitInfo? LastGameExit
	{
		get { lock (ExitGate) { return _lastGameExit; } }
	}

	/// <summary>
	/// 当前退出事件号。启动预约时读取一次，作为该次启动的「退出归属分界」：
	/// 分界之后记录的退出才可能属于该次启动，之前的一律是历史。
	/// </summary>
	public static long CurrentExitEventSeq
	{
		get { lock (ExitGate) { return _exitEventSeq; } }
	}

	/// <summary>
	/// 退出监听里调用：登记一次游戏退出并返回该记录。
	/// 事件号在锁内自增，保证界面「先见 A、后见 B」的去重不会倒序。
	/// </summary>
	public static GameExitInfo RecordGameExit(string instanceId, int? exitCode, DateTimeOffset startedAt, DateTimeOffset exitedAt, string? dumpPath = null)
	{
		double durationMs = Math.Max(0, (exitedAt - startedAt).TotalMilliseconds);
		lock (ExitGate)
		{
			_exitEventSeq++;
			GameExitInfo info = (_lastGameExit = new GameExitInfo(_exitEventSeq, instanceId ?? string.Empty, exitCode, durationMs, startedAt, exitedAt, dumpPath));
			_recentExits.Add(info);
			if (_recentExits.Count > RecentExitCapacity)
			{
				_recentExits.RemoveRange(0, _recentExits.Count - RecentExitCapacity);
			}
			return info;
		}
	}

	/// <summary>
	/// 取事件号大于 <paramref name="eventId"/> 的退出记录（按事件号递增）。
	/// 界面用 <paramref name="since"/> 拉取批次，避免「两次退出都发生在轮询之前」时只看到最后一条。
	/// </summary>
	/// <param name="eventId">只返回 EventId 大于该值的记录；0 表示从头取本缓冲区。</param>
	/// <param name="max">最多返回多少条（从旧到新截断前的上限）。</param>
	public static IReadOnlyList<GameExitInfo> GetExitsAfter(long eventId, int max = RecentExitCapacity)
	{
		lock (ExitGate)
		{
			List<GameExitInfo> result = new List<GameExitInfo>();
			for (int i = _recentExits.Count - 1; i >= 0 && result.Count < max; i--)
			{
				if (_recentExits[i].EventId > eventId)
				{
					result.Add(_recentExits[i]);
				}
			}
			result.Reverse();
			return result;
		}
	}

	/// <summary>测试缝：清空退出记录与事件号。</summary>
	internal static void ResetGameExitForTest()
	{
		lock (ExitGate)
		{
			_lastGameExit = null;
			_exitEventSeq = 0;
			_recentExits.Clear();
		}
	}

	/// <summary>测试缝：清空注册表。</summary>
	internal static void ResetForTest() => Running.Clear();
}
