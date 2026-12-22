using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 可注入的窗口激活助手：把某个进程的顶层窗口拉到前台。
/// <para>
/// 抽成接口是为了让「启动后最小化启动器 + 前置游戏窗口」这条链路可以在单测里用假实现验证，
/// 不依赖真实窗口/真实游戏（见 <c>LaunchFocusTests</c>）。
/// </para>
/// </summary>
public interface IWindowActivator
{
	/// <summary>
	/// 在**最小化启动器之前**调用：允许目标进程（及其子进程）抢前台。
	/// Windows 只允许「当前前台进程」或「被显式授权」的进程调用 <c>SetForegroundWindow</c>，
	/// 所以启动器一旦先最小化就会失去这个资格，授权必须提前做。
	/// </summary>
	bool AllowForeground(int processId);

	/// <summary>尝试把 <paramref name="processId"/>（或其子进程）的顶层窗口前置；成功返回 true。</summary>
	bool TryActivate(int processId);
}

/// <summary>
/// Windows 实现：以 launch 返回的**真实 pid** 为根定位顶层窗口（含打包应用把窗口开在子进程里的情形），
/// 再按前台限制的标准手法置前：
/// <list type="number">
/// <item><c>AllowSetForegroundWindow(pid)</c>（失败退 <c>ASFW_ANY</c>）→ <c>SetForegroundWindow</c>；</item>
/// <item>仍被前台锁拦住时，<c>AttachThreadInput</c> 挂到前台线程再置前（用完立刻脱离）；</item>
/// <item>再退一步用 <c>SwitchToThisWindow</c> + <c>BringWindowToTop</c>。</item>
/// </list>
/// 三步全失败才返回 false（调用方据此走「已最小化 + 提示」的降级路径，不静默）。
/// 全程**不看窗口标题**，只按进程号匹配。
/// </summary>
public sealed class Win32WindowActivator : IWindowActivator
{
	private const int SW_RESTORE = 9;
	private const int ASFW_ANY = -1;
	private const uint GW_OWNER = 4;
	private const uint TH32CS_SNAPPROCESS = 0x00000002;
	private const int MaxDescendantDepth = 2;

	[DllImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

	private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

	[DllImport("user32.dll")]
	private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

	[DllImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static extern bool IsWindowVisible(IntPtr hWnd);

	[DllImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static extern bool IsIconic(IntPtr hWnd);

	[DllImport("user32.dll")]
	private static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);

	[DllImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static extern bool AllowSetForegroundWindow(int dwProcessId);

	[DllImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static extern bool SetForegroundWindow(IntPtr hWnd);

	[DllImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

	[DllImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static extern bool BringWindowToTop(IntPtr hWnd);

	[DllImport("user32.dll")]
	private static extern IntPtr GetForegroundWindow();

	[DllImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, [MarshalAs(UnmanagedType.Bool)] bool fAttach);

	[DllImport("kernel32.dll")]
	private static extern uint GetCurrentThreadId();

	[DllImport("user32.dll")]
	private static extern void SwitchToThisWindow(IntPtr hWnd, [MarshalAs(UnmanagedType.Bool)] bool fAltTab);

	[DllImport("kernel32.dll", SetLastError = true)]
	private static extern IntPtr CreateToolhelp32Snapshot(uint dwFlags, uint th32ProcessID);

	[DllImport("kernel32.dll", SetLastError = true)]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static extern bool Process32First(IntPtr hSnapshot, ref PROCESSENTRY32 lppe);

	[DllImport("kernel32.dll", SetLastError = true)]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static extern bool Process32Next(IntPtr hSnapshot, ref PROCESSENTRY32 lppe);

	[DllImport("kernel32.dll", SetLastError = true)]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static extern bool CloseHandle(IntPtr hObject);

	[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
	private struct PROCESSENTRY32
	{
		public uint dwSize;
		public uint cntUsage;
		public uint th32ProcessID;
		public IntPtr th32DefaultHeapID;
		public uint th32ModuleID;
		public uint cntThreads;
		public uint th32ParentProcessID;
		public int pcPriClassBase;
		public uint dwFlags;
		[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
		public string szExeFile;
	}

	/// <inheritdoc />
	public bool AllowForeground(int processId)
	{
		if (processId <= 0)
		{
			return false;
		}

		// 先按目标 pid 授权；失败再退 ASFW_ANY（任意进程可抢前台），保证最小化后仍有人能置前。
		return AllowSetForegroundWindow(processId) || AllowSetForegroundWindow(ASFW_ANY);
	}

	/// <inheritdoc />
	public bool TryActivate(int processId)
	{
		if (processId <= 0)
		{
			return false;
		}

		IntPtr hwnd = FindTopLevelWindow(processId);
		if (hwnd == IntPtr.Zero)
		{
			// 进程可能还在起窗口（游戏启动后要几百毫秒才 CreateWindow）：短暂轮询几次。
			for (int i = 0; i < 10 && hwnd == IntPtr.Zero; i++)
			{
				System.Threading.Thread.Sleep(150);
				hwnd = FindTopLevelWindow(processId);
			}
		}

		if (hwnd == IntPtr.Zero)
		{
			LauncherLog.Warn("[focus] 未找到进程 " + processId + "（含子进程）的可见顶层窗口");
			return false;
		}

		if (IsIconic(hwnd))
		{
			ShowWindow(hwnd, SW_RESTORE);
		}

		// ① 标准手法：给「持有窗口的那个进程」前台权限 → 自己置前
		GetWindowThreadProcessId(hwnd, out uint ownerPid);
		AllowSetForegroundWindow((int)ownerPid);
		if (TrySetForegroundWithinForegroundLock(hwnd))
		{
			return true;
		}

		// ② 前台锁：把当前线程挂到前台线程上再置前（成功或失败都要脱离）
		IntPtr foreground = GetForegroundWindow();
		if (foreground != IntPtr.Zero)
		{
			uint foregroundThread = GetWindowThreadProcessId(foreground, out _);
			uint currentThread = GetCurrentThreadId();
			if (foregroundThread != 0 && foregroundThread != currentThread
				&& AttachThreadInput(currentThread, foregroundThread, true))
			{
				try
				{
					if (SetForegroundWindow(hwnd) && GetForegroundWindow() == hwnd)
					{
						return true;
					}
				}
				finally
				{
					AttachThreadInput(currentThread, foregroundThread, false);
				}
			}
		}

		// ③ 老 API（Alt-Tab 语义）+ 提到 Z 序顶部
		SwitchToThisWindow(hwnd, true);
		BringWindowToTop(hwnd);
		return GetForegroundWindow() == hwnd;
	}

	/// <summary>
	/// 置前的第一步：标准 <c>SetForegroundWindow</c>。若被 Windows 的前台锁拦住
	/// （启动器已经最小化、又不是前台进程时会这样），临时把前台锁超时设成 0 再置前，
	/// 置前后立刻还原原值——这是外部启动器把游戏拉前台的通行做法，不依赖用户点击。
	/// </summary>
	private static bool TrySetForegroundWithinForegroundLock(IntPtr hwnd)
	{
		if (SetForegroundWindow(hwnd) && GetForegroundWindow() == hwnd)
		{
			return true;
		}

		uint oldTimeout = 0;
		bool hasOld = SystemParametersInfo(SPI_GETFOREGROUNDLOCKTIMEOUT, 0, ref oldTimeout, 0);
		try
		{
			// SPI_SETFOREGROUNDLOCKTIMEOUT：前台锁超时 0 毫秒 = 允许立即抢前台。
			SystemParametersInfo(SPI_SETFOREGROUNDLOCKTIMEOUT, 0, IntPtr.Zero, SPIF_SENDCHANGE);
			if (SetForegroundWindow(hwnd) && GetForegroundWindow() == hwnd)
			{
				return true;
			}
		}
		finally
		{
			if (hasOld)
			{
				// 还原系统原值，避免把用户的系统设置改掉。
				SystemParametersInfo(SPI_SETFOREGROUNDLOCKTIMEOUT, 0, (IntPtr)(int)oldTimeout, SPIF_SENDCHANGE);
			}
		}

		return false;
	}

	private const uint SPI_GETFOREGROUNDLOCKTIMEOUT = 0x2000;
	private const uint SPI_SETFOREGROUNDLOCKTIMEOUT = 0x2001;
	private const uint SPIF_SENDCHANGE = 0x0002;

	[DllImport("user32.dll", SetLastError = true)]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static extern bool SystemParametersInfo(uint uiAction, uint uiParam, ref uint pvParam, uint fWinIni);

	[DllImport("user32.dll", SetLastError = true, EntryPoint = "SystemParametersInfo")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static extern bool SystemParametersInfo(uint uiAction, uint uiParam, IntPtr pvParam, uint fWinIni);

	/// <summary>
	/// 按进程号找可置前的顶层窗口：先精确匹配 pid，再沿**进程树**匹配（打包应用/启动器把窗口开在子进程里，
	/// 例如 Windows 11 的 Notepad.exe 就是 stub → 真实窗口在自己子进程）。**不看标题内容**。
	/// </summary>
	internal static IntPtr FindTopLevelWindow(int processId)
	{
		if (processId <= 0)
		{
			return IntPtr.Zero;
		}

		HashSet<uint> candidates = new HashSet<uint> { (uint)processId };
		foreach (uint child in CollectDescendants((uint)processId))
		{
			candidates.Add(child);
		}

		IntPtr best = IntPtr.Zero;
		IntPtr fallbackOwned = IntPtr.Zero;
		IntPtr fallbackAny = IntPtr.Zero;

		EnumWindows((hWnd, _) =>
		{
			GetWindowThreadProcessId(hWnd, out uint windowPid);
			if (!candidates.Contains(windowPid) || !IsWindowVisible(hWnd))
			{
				return true;
			}

			bool unowned = GetWindow(hWnd, GW_OWNER) == IntPtr.Zero;
			string title = GetWindowTitle(hWnd);
			if (unowned && title.Length > 0 && best == IntPtr.Zero)
			{
				best = hWnd;
				return true;
			}

			if (unowned && fallbackOwned == IntPtr.Zero)
			{
				fallbackOwned = hWnd;
			}

			if (fallbackAny == IntPtr.Zero)
			{
				fallbackAny = hWnd;
			}

			return true;
		}, IntPtr.Zero);

		if (best != IntPtr.Zero)
		{
			return best;
		}

		return fallbackOwned != IntPtr.Zero ? fallbackOwned : fallbackAny;
	}

	/// <summary>用 Toolhelp 快照取进程树上的后代 pid（深度上限 <see cref="MaxDescendantDepth"/>），不用 WMI。</summary>
	private static List<uint> CollectDescendants(uint parentPid)
	{
		List<uint> result = new List<uint>();
		IntPtr snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
		if (snapshot == IntPtr.Zero || snapshot == new IntPtr(-1))
		{
			return result;
		}

		try
		{
			Dictionary<uint, uint> parents = new Dictionary<uint, uint>();
			PROCESSENTRY32 entry = new PROCESSENTRY32();
			entry.dwSize = (uint)Marshal.SizeOf(entry);
			if (Process32First(snapshot, ref entry))
			{
				do
				{
					parents[entry.th32ProcessID] = entry.th32ParentProcessID;
				}
				while (Process32Next(snapshot, ref entry));
			}

			List<uint> frontier = new List<uint> { parentPid };
			for (int depth = 0; depth < MaxDescendantDepth && frontier.Count > 0; depth++)
			{
				List<uint> next = new List<uint>();
				foreach (KeyValuePair<uint, uint> kv in parents)
				{
					if (frontier.Contains(kv.Value) && kv.Key != parentPid)
					{
						result.Add(kv.Key);
						next.Add(kv.Key);
					}
				}

				frontier = next;
			}
		}
		finally
		{
			CloseHandle(snapshot);
		}

		return result;
	}

	[DllImport("user32.dll", EntryPoint = "GetWindowTextW", CharSet = CharSet.Unicode)]
	private static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder lpString, int nMaxCount);

	[DllImport("user32.dll")]
	private static extern int GetWindowTextLength(IntPtr hWnd);

	private static string GetWindowTitle(IntPtr hWnd)
	{
		int length = GetWindowTextLength(hWnd);
		if (length <= 0)
		{
			return string.Empty;
		}

		System.Text.StringBuilder buffer = new System.Text.StringBuilder(length + 1);
		GetWindowText(hWnd, buffer, buffer.Capacity);
		return buffer.ToString();
	}
}
