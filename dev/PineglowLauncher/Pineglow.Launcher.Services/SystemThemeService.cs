using System;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using Avalonia;
using Avalonia.Media;
using Avalonia.Platform;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 读取操作系统当前的明暗主题与强调色（Accent Color）。
/// 优先使用 Avalonia <see cref="IPlatformSettings"/>；宿主未初始化（无界面测试/CLI）时
/// 在 Windows 上直接读注册表 DWM AccentColor 与 AppsUseLightTheme，跨平台回退到默认中性配置。
/// </summary>
public sealed record SystemThemeInfo(string Variant, string Accent, string Source);

public static class SystemThemeService
{
	public const string FallbackVariant = "dark";
	public const string FallbackAccent = "#2F9E78";

	private static readonly Regex HexColor6Regex = new("^#[0-9A-Fa-f]{6}$", RegexOptions.Compiled);
	private static readonly UIntPtr HkeyCurrentUser = new(0x80000001u);
	private const uint RrfRtRegDword = 0x00000010u;

	[DllImport("advapi32.dll", CharSet = CharSet.Unicode, EntryPoint = "RegGetValueW")]
	private static extern int RegGetValueW(
		UIntPtr hkey,
		string lpSubKey,
		string lpValue,
		uint dwFlags,
		out uint pdwType,
		out uint pvData,
		ref uint pcbData);

	/// <summary>测试缝：非空时绕过系统查询，返回固定值。</summary>
	internal static Func<SystemThemeInfo>? OverrideProviderForTest { get; set; }

	public static SystemThemeInfo GetCurrent()
	{
		Func<SystemThemeInfo>? provider = OverrideProviderForTest;
		if (provider != null)
		{
			SystemThemeInfo overridden = provider();
			return new SystemThemeInfo(
				NormalizeVariant(overridden.Variant),
				NormalizeAccentHex(overridden.Accent) ?? FallbackAccent,
				string.IsNullOrWhiteSpace(overridden.Source) ? "override" : overridden.Source);
		}

		SystemThemeInfo? fromAvalonia = TryReadFromAvalonia();
		if (fromAvalonia != null)
		{
			return fromAvalonia;
		}

		if (OperatingSystem.IsWindows())
		{
			SystemThemeInfo? fromRegistry = TryReadFromWindowsRegistry();
			if (fromRegistry != null)
			{
				return fromRegistry;
			}
		}

		return new SystemThemeInfo(FallbackVariant, FallbackAccent, "fallback");
	}

	internal static string NormalizeVariant(string? variant)
	{
		return string.Equals(variant, "light", StringComparison.OrdinalIgnoreCase) ? "light" : "dark";
	}

	internal static string? NormalizeAccentHex(string? hex)
	{
		if (string.IsNullOrWhiteSpace(hex))
		{
			return null;
		}
		string trimmed = hex.Trim();
		if (!trimmed.StartsWith('#'))
		{
			trimmed = "#" + trimmed;
		}
		if (trimmed.Length == 9 && HexColor6Regex.IsMatch(trimmed.Substring(0, 7)))
		{
			// 截去尾部 alpha 通道，保留 #RRGGBB
			trimmed = trimmed.Substring(0, 7);
		}
		return HexColor6Regex.IsMatch(trimmed) ? trimmed.ToUpperInvariant() : null;
	}

	/// <summary>
	/// Windows DWM 注册表 AccentColor 存储为 0xAABBGGRR（小端 ABGR）。
	/// </summary>
	internal static string? ParseDwmAccentAbgr(uint abgr)
	{
		byte r = (byte)(abgr & 0xFF);
		byte g = (byte)((abgr >> 8) & 0xFF);
		byte b = (byte)((abgr >> 16) & 0xFF);
		if (abgr == 0)
		{
			return null;
		}
		return $"#{r:X2}{g:X2}{b:X2}";
	}

	/// <summary>
	/// Windows DWM ColorizationColor 存储为 0xAARRGGBB（ARGB）。
	/// </summary>
	internal static string? ParseColorizationArgb(uint argb)
	{
		if (argb == 0)
		{
			return null;
		}
		byte r = (byte)((argb >> 16) & 0xFF);
		byte g = (byte)((argb >> 8) & 0xFF);
		byte b = (byte)(argb & 0xFF);
		return $"#{r:X2}{g:X2}{b:X2}";
	}

	internal static string FormatColor(Color color)
	{
		return $"#{color.R:X2}{color.G:X2}{color.B:X2}";
	}

	private static SystemThemeInfo? TryReadFromAvalonia()
	{
		try
		{
			IPlatformSettings? settings = Application.Current?.PlatformSettings;
			if (settings == null)
			{
				return null;
			}
			PlatformColorValues values = settings.GetColorValues();
			string variant = values.ThemeVariant == PlatformThemeVariant.Light ? "light" : "dark";
			string accent = values.AccentColor1.A > 0
				? FormatColor(values.AccentColor1)
				: (OperatingSystem.IsWindows() ? TryReadWindowsAccentOnly() ?? FallbackAccent : FallbackAccent);
			return new SystemThemeInfo(variant, accent, "avalonia");
		}
		catch
		{
			return null;
		}
	}

	private static SystemThemeInfo? TryReadFromWindowsRegistry()
	{
		try
		{
			bool hasLight = TryReadCurrentUserDword(
				@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
				"AppsUseLightTheme",
				out uint appsUseLightTheme);
			string variant = hasLight && appsUseLightTheme == 1u ? "light" : "dark";

			string? accent = TryReadWindowsAccentOnly();
			if (!hasLight && accent == null)
			{
				return null;
			}

			return new SystemThemeInfo(variant, accent ?? FallbackAccent, "windows-registry");
		}
		catch
		{
			return null;
		}
	}

	private static string? TryReadWindowsAccentOnly()
	{
		if (TryReadCurrentUserDword(@"Software\Microsoft\Windows\DWM", "AccentColor", out uint dwmAccent))
		{
			string? parsed = ParseDwmAccentAbgr(dwmAccent);
			if (parsed != null)
			{
				return parsed;
			}
		}

		if (TryReadCurrentUserDword(@"Software\Microsoft\Windows\DWM", "ColorizationColor", out uint colorization))
		{
			string? parsed = ParseColorizationArgb(colorization);
			if (parsed != null)
			{
				return parsed;
			}
		}

		return null;
	}

	private static bool TryReadCurrentUserDword(string subKey, string valueName, out uint result)
	{
		result = 0;
		uint size = sizeof(uint);
		int status = RegGetValueW(HkeyCurrentUser, subKey, valueName, RrfRtRegDword, out _, out uint data, ref size);
		if (status == 0)
		{
			result = data;
			return true;
		}
		return false;
	}
}
