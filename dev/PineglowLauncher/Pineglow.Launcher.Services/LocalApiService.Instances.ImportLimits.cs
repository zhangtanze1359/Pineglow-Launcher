using System;
using System.IO;
using System.Text.Json;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 整合包导入的**上限/磁盘预检**与配置接线（v1.6.5）。
///
/// <para>
/// 单独一个域文件的原因：<c>LocalApiService.Configuration.cs</c> 已经贴着 600 行拆分上限，
/// 而 <c>ImportUpload.cs</c> 负责三段式上传协议本身；把上限解析与磁盘探测放在这里，
/// 两个文件都不会越界，语义仍是同一个 <c>partial class LocalApiService</c>。
/// </para>
/// </summary>
public static partial class LocalApiService
{
	/// <summary>整合包上传总上限的默认值：4 GiB。</summary>
	internal const long ImportMaxBytesDefault = 4L * 1024 * 1024 * 1024;

	/// <summary>可配置上限的下界：1 MiB（比单块还小的上限没有意义）。</summary>
	internal const long ImportMaxBytesFloor = 1L * 1024 * 1024;

	/// <summary>可配置上限的上界：16 GiB。</summary>
	internal const long ImportMaxBytesCeiling = 16L * 1024 * 1024 * 1024;

	/// <summary>磁盘预检系数：声明大小 ×2（落盘一份 + 解压/安装余量）。</summary>
	internal const long ImportDiskHeadroomFactor = 2;

	/// <summary>
	/// 测试缝：覆盖"目标盘可用字节"的探测。生产路径恒为 null，走真实 <see cref="DriveInfo"/>。
	/// 只被 upload-begin 读取，用来在不填满磁盘的前提下验证拒绝分支。
	/// </summary>
	internal static Func<string, long>? AvailableDiskBytesProbeForTest { get; set; }

	/// <summary>按配置解析单包上限；缺字段/非法值不阻断导入，夹到合法区间。</summary>
	internal static long ResolveImportMaxBytes(AppConfig config)
	{
		long configured = config == null ? 0 : config.ImportMaxBytes;
		if (configured <= 0) return ImportMaxBytesDefault;
		return Math.Clamp(configured, ImportMaxBytesFloor, ImportMaxBytesCeiling);
	}

	/// <summary>人读的字节数（用于上限/磁盘错误文案：优先 GiB，其次 MiB）。</summary>
	internal static string FormatBytesForMessage(long bytes)
	{
		if (bytes >= 1024L * 1024 * 1024 && bytes % (1024L * 1024 * 1024) == 0)
		{
			return (bytes / (1024L * 1024 * 1024)) + " GiB";
		}

		if (bytes >= 1024L * 1024)
		{
			double mib = bytes / (1024d * 1024d);
			return (mib >= 10 || Math.Abs(mib - Math.Round(mib)) < 0.05)
				? Math.Round(mib) + " MiB"
				: mib.ToString("F1", System.Globalization.CultureInfo.InvariantCulture) + " MiB";
		}

		if (bytes >= 1024) return Math.Round(bytes / 1024d) + " KiB";
		return bytes + " B";
	}

	/// <summary>超限文案：必须带上「当前上限 X MiB/GiB」，用户才知道该改什么。</summary>
	private static string ImportLimitMessage(long limitBytes, long actualBytes) =>
		"整合包超过当前上限 " + FormatBytesForMessage(limitBytes) +
		"（实际 " + FormatBytesForMessage(actualBytes) + "）；可在设置中调大导入上限。";

	/// <summary>目标盘可用字节；未知时返回 <see cref="long.MaxValue"/>（不把"未知"当"不足"）。</summary>
	internal static long GetAvailableDiskBytes(string path)
	{
		Func<string, long>? probe = AvailableDiskBytesProbeForTest;
		if (probe != null)
		{
			try { return probe(path); }
			catch { return long.MaxValue; }
		}

		try
		{
			string? root = FindExistingRoot(path);
			if (string.IsNullOrWhiteSpace(root)) return long.MaxValue;
			DriveInfo drive = new DriveInfo(root);
			return drive.IsReady ? drive.AvailableFreeSpace : long.MaxValue;
		}
		catch
		{
			return long.MaxValue;
		}
	}

	private static string? FindExistingRoot(string path)
	{
		string? current = Path.GetFullPath(path);
		while (!string.IsNullOrWhiteSpace(current) && !Directory.Exists(current))
		{
			current = Path.GetDirectoryName(current);
		}

		if (string.IsNullOrWhiteSpace(current)) return null;
		string? volumeRoot = Path.GetPathRoot(current);
		return !string.IsNullOrWhiteSpace(volumeRoot) && Directory.Exists(volumeRoot) ? volumeRoot : current;
	}

	/// <summary>
	/// 磁盘预检：<c>declaredSize * 2</c> 超过目标盘可用空间即拒绝（中文文案带两个数字）。
	/// 调用方在 <c>upload-begin</c> 里、**建 staging 目录之前**调用，拒绝时盘上不留东西。
	/// </summary>
	private static void EnsureImportDiskHeadroom(string stagingRoot, long declaredBytes)
	{
		if (declaredBytes <= 0) return;
		long required;
		try
		{
			required = checked(declaredBytes * ImportDiskHeadroomFactor);
		}
		catch (OverflowException)
		{
			required = long.MaxValue;
		}

		long available = GetAvailableDiskBytes(stagingRoot);
		if (available < required)
		{
			throw new InvalidOperationException(
				"磁盘空间不足：需要约 " + FormatBytesForMessage(required) +
				"，可用 " + FormatBytesForMessage(available) + "。");
		}
	}

	/// <summary>
	/// 接受 <c>POST /api/config</c> 的 <c>importMaxBytes</c>（字节）。合法区间 1 MiB–16 GiB；
	/// 越界直接 400，避免一份手改配置把导入静默夹成意外值。
	/// 字段缺省时保持 <see cref="AppConfig.ImportMaxBytes"/> 的默认值（4 GiB）。
	/// </summary>
	private static void ApplyImportMaxBytesPatch(AppConfig config, JsonElement root)
	{
		if (root.ValueKind != JsonValueKind.Object
			|| !root.TryGetProperty("importMaxBytes", out JsonElement importMax)
			|| importMax.ValueKind != JsonValueKind.Number)
		{
			return;
		}

		if (!importMax.TryGetInt64(out long importMaxBytes))
		{
			throw new InvalidOperationException("导入上限必须是整数（字节）。");
		}
		if (importMaxBytes < ImportMaxBytesFloor || importMaxBytes > ImportMaxBytesCeiling)
		{
			throw new InvalidOperationException("导入上限必须在 1 MiB–16 GiB 之间。");
		}

		config.ImportMaxBytes = importMaxBytes;
	}
}
