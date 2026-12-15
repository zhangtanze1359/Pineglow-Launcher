using System;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;

namespace Pineglow.Launcher.Services;

public static class MemoryAllocationService
{
	public const int MinimumMemoryMb = 1024;

	public const int MemoryStepMb = 256;

	public const int AbsoluteMaximumMemoryMb = 32768;

	/// <summary>T-96：可用内存上限里固定的系统余量（可用 - 1.5 GiB）。</summary>
	public const int AvailableHeadroomMb = 1536;

	/// <summary>Win32 GlobalMemoryStatusEx 的 MEMORYSTATUSEX 结构（dwLength 必须先赋 sizeof）。</summary>
	[StructLayout(LayoutKind.Sequential)]
	private struct MemoryStatusEx
	{
		public uint Length;
		public uint MemoryLoad;
		public ulong TotalPhys;
		public ulong AvailPhys;
		public ulong TotalPageFile;
		public ulong AvailPageFile;
		public ulong TotalVirtual;
		public ulong AvailVirtual;
		public ulong AvailExtendedVirtual;
	}

	[DllImport("kernel32.dll", SetLastError = true)]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static extern bool GlobalMemoryStatusEx(ref MemoryStatusEx buffer);

	/// <summary>
	/// T-96：优先用 Win32 GlobalMemoryStatusEx 读物理内存（总量 + 当前可用），
	/// 失败/非 Windows 时回退 GC.GetGCMemoryInfo().TotalAvailableMemoryBytes（两值相同）。
	/// 总量夹在 2048..131072 MB（旧口径）；可用量按原值返回（最小 0），供低可用保护判断。
	/// </summary>
	public static bool TryDetectSystemMemoryMb(out int totalMb, out int availableMb)
	{
		if (OperatingSystem.IsWindows())
		{
			try
			{
				var status = new MemoryStatusEx { Length = (uint)Marshal.SizeOf<MemoryStatusEx>() };
				if (GlobalMemoryStatusEx(ref status) && status.TotalPhys > 0)
				{
					totalMb = (int)Math.Clamp(status.TotalPhys / 1048576UL, 2048UL, 131072UL);
					availableMb = (int)Math.Clamp(status.AvailPhys / 1048576UL, 0UL, 131072UL);
					return true;
				}
			}
			catch
			{
				// 回退 GC
			}
		}
		long gcBytes = GC.GetGCMemoryInfo().TotalAvailableMemoryBytes;
		int gcMb = gcBytes > 0 ? (int)Math.Clamp(gcBytes / 1048576L, 2048L, 131072L) : 8192;
		totalMb = gcMb;
		availableMb = gcMb;
		return false;
	}

	public static int DetectTotalSystemMemoryMb()
	{
		TryDetectSystemMemoryMb(out int totalMb, out _);
		return totalMb;
	}

	public static int DetectAvailableSystemMemoryMb()
	{
		TryDetectSystemMemoryMb(out _, out int availableMb);
		return availableMb;
	}

	/// <summary>
	/// T-96 自动内存推荐：
	///   raw  = 版本基数 + 加载器加成 + Mod 分档加成（0-30:0 / 31-80:+512M / 81-150:+1G / 151-250:+2G / &gt;250:+3G）
	///   reserve = clamp(alignUp(total*3/16), 2G, 8G)（16G→3G、32G→6G、64G→8G）
	///   max     = alignDown(min(32G, total - reserve))
	///   upper   = alignDown(min(total*0.6, available - 1.5G, 32G, max))，至少 1G（可用很低时的下限保护）
	///   recommended = clamp(raw, 1G, upper)
	/// totalSystemMemoryMb / availableSystemMemoryMb 为测试注入；只传 total 时按 available=total 计算。
	/// </summary>
	public static MemoryRecommendation Recommend(
		string? minecraftVersion,
		string? loaderType,
		int enabledModCount,
		int? totalSystemMemoryMb = null,
		int? availableSystemMemoryMb = null)
	{
		int totalMb;
		int availableMb;
		if (totalSystemMemoryMb.HasValue)
		{
			totalMb = Math.Max(2048, totalSystemMemoryMb.Value);
			availableMb = availableSystemMemoryMb ?? totalMb;
		}
		else
		{
			TryDetectSystemMemoryMb(out int detectedTotal, out int detectedAvailable);
			totalMb = Math.Max(2048, detectedTotal);
			availableMb = availableSystemMemoryMb ?? detectedAvailable;
		}
		availableMb = Math.Clamp(availableMb, 0, totalMb);

		int modCount = Math.Max(0, enabledModCount);
		int reserveMb = ReserveMb(totalMb);
		int maximumMb = Math.Max(MinimumMemoryMb, Math.Min(AbsoluteMaximumMemoryMb, totalMb - reserveMb));
		maximumMb = AlignDown(maximumMb);

		int baseMb = BaseMemoryForVersion(minecraftVersion);
		int loaderMb = LoaderMemory(loaderType);
		int modsMb = ModMemory(modCount);
		int rawMb = baseMb + loaderMb + modsMb;

		double byPhysical = totalMb * 0.6;
		int byAvailable = availableMb - AvailableHeadroomMb;
		int upperRaw = (int)Math.Floor(Math.Min(Math.Min(byPhysical, byAvailable), Math.Min(AbsoluteMaximumMemoryMb, maximumMb)));
		int upperMb = AlignDown(Math.Max(MinimumMemoryMb, upperRaw));
		int recommendedMb = Math.Clamp(rawMb, MinimumMemoryMb, upperMb);

		var breakdown = new MemoryRecommendationBreakdown(baseMb, loaderMb, modsMb, reserveMb, availableMb);
		return new MemoryRecommendation(recommendedMb, MinimumMemoryMb, maximumMb, totalMb, modCount, breakdown);
	}

	public static int NormalizeManualMemory(int memoryMb, int maximumMb)
	{
		int max = Math.Max(1024, maximumMb);
		return Math.Clamp(AlignToNearest(memoryMb), 1024, max);
	}

	public static int CountEnabledMods(string? gameDirectory)
	{
		if (string.IsNullOrWhiteSpace(gameDirectory))
		{
			return 0;
		}
		try
		{
			string path = Path.Combine(gameDirectory, "mods");
			return Directory.Exists(path) ? Directory.EnumerateFiles(path, "*.jar", SearchOption.TopDirectoryOnly).Count() : 0;
		}
		catch
		{
			return 0;
		}
	}

	public static string FormatMemory(int memoryMb)
	{
		if (memoryMb % 1024 == 0)
		{
			return $"{memoryMb / 1024} GB";
		}
		return $"{(double)memoryMb / 1024.0:0.##} GB";
	}

	/// <summary>T-96：随物理内存缩放的预留（至少 2G，上限 8G；16G→3G、32G→6G、64G→8G）。</summary>
	internal static int ReserveMb(int totalMb)
	{
		long scaled = (long)totalMb * 3 / 16;
		int aligned = scaled > int.MaxValue ? int.MaxValue : AlignUp((int)scaled);
		return Math.Clamp(aligned, 2048, 8192);
	}

	/// <summary>T-96：Mod 数量分档（0-30 无 / 31-80 +512M / 81-150 +1G / 151-250 +2G / &gt;250 +3G）。</summary>
	internal static int ModMemory(int enabledModCount)
	{
		int count = Math.Max(0, enabledModCount);
		if (count <= 30) return 0;
		if (count <= 80) return 512;
		if (count <= 150) return 1024;
		if (count <= 250) return 2048;
		return 3072;
	}

	private static int BaseMemoryForVersion(string? version)
	{
		int num = MinecraftMinorVersion(version);
		if (num < 18)
		{
			if (num >= 13)
			{
				return 3072;
			}
			return 2048;
		}
		return 4096;
	}

	private static int LoaderMemory(string? loaderType)
	{
		switch (loaderType?.Trim().ToLowerInvariant() ?? string.Empty)
		{
		case "forge":
		case "neoforge":
			return 1024;
		case "fabric":
		case "quilt":
			return 512;
		case "optifine":
			return 256;
		default:
			return 0;
		}
	}

	private static int MinecraftMinorVersion(string? version)
	{
		if (string.IsNullOrWhiteSpace(version))
		{
			return 20;
		}
		string[] array = version.Split('.', '-', '_');
		if (array.Length < 2 || !int.TryParse(array[0], out var result) || result != 1 || !int.TryParse(array[1], out var result2))
		{
			return 20;
		}
		return result2;
	}

	private static int AlignUp(int value)
	{
		return (int)Math.Ceiling((double)value / 256.0) * 256;
	}

	private static int AlignDown(int value)
	{
		return Math.Max(1024, value / 256 * 256);
	}

	private static int AlignToNearest(int value)
	{
		return (int)Math.Round((double)value / 256.0, MidpointRounding.AwayFromZero) * 256;
	}
}
