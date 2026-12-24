using System;
using System.Collections.Generic;
using System.IO;

namespace Pineglow.Launcher;

/// <summary>WebView2 Runtime 预检结果。Unknown 表示探测本身失败（保守：不阻断启动，以实际初始化异常兜底）。</summary>
public enum WebView2RuntimeState
{
	Present,
	Missing,
	Unknown
}

/// <summary>单次 WebView2 Runtime 探测结果（只含版本与来源，不含任何凭据或用户标识）。</summary>
public sealed record WebView2RuntimeProbeResult(
	WebView2RuntimeState State,
	string Version,
	string Source,
	string Detail);

/// <summary>一条要读取的注册表位置；抽成数据便于在不碰真实注册表的情况下做单测。</summary>
public sealed record WebView2RegistryProbe(
	bool IsLocalMachine,
	bool Is64BitView,
	string SubKeyPath,
	string ValueName);

/// <summary>读取一个注册表值；不存在/不可读时返回 null（Default 实现内部吞掉异常）。</summary>
public delegate string? WebView2RegistryValueReader(WebView2RegistryProbe probe);

/// <summary>
/// R2 / W1-1：启动前探测 Microsoft Edge WebView2 Runtime（Evergreen）是否可用。
/// <para>
/// 依据 Microsoft 官方文档的注册表位置：Runtime 安装后在 EdgeUpdate Clients 下写入 <c>pv</c>，
/// 其中 <c>0.0.0.0</c> 表示未安装。探测只读、零网络、零副作用，绝不自动下载或安装组件。
/// </para>
/// <para>
/// 任何读取失败都只降到 <see cref="WebView2RuntimeState.Unknown"/>，由 <c>App</c> 继续尝试正常启动，
/// 实际初始化失败再进入 <c>PG-WV2-002</c> 降级页 —— 避免注册表视图差异把可用环境误判为缺失。
/// </para>
/// </summary>
public static class WebView2RuntimeProbe
{
	/// <summary>WebView2 Evergreen Runtime 的 EdgeUpdate 客户端 GUID。</summary>
	public const string RuntimeClientId = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";

	/// <summary>固定版（Fixed Version）分发的官方环境变量：指向含 msedgewebview2.exe 的目录。</summary>
	public const string FixedVersionEnvName = "WEBVIEW2_BROWSER_EXECUTABLE_FOLDER";

	/// <summary>测试/验收用：强制覆盖探测结果（只在显式设置时生效，正常用户环境不会命中）。</summary>
	public const string ProbeOverrideEnvName = "PINEGLOW_WEBVIEW2_PROBE_OVERRIDE";

	private const string ClientKeySuffix = @"\Microsoft\EdgeUpdate\Clients\" + RuntimeClientId;

	/// <summary>按「先固定版环境变量，再 64 位 HKLM/HKCU、32 位视图」的顺序检查的注册表位置。</summary>
	public static IReadOnlyList<WebView2RegistryProbe> RegistryProbes { get; } = new[]
	{
		new WebView2RegistryProbe(true, true, @"SOFTWARE\WOW6432Node" + ClientKeySuffix, "pv"),
		new WebView2RegistryProbe(true, true, @"SOFTWARE" + ClientKeySuffix, "pv"),
		new WebView2RegistryProbe(false, true, @"Software" + ClientKeySuffix, "pv"),
		new WebView2RegistryProbe(true, false, @"SOFTWARE" + ClientKeySuffix, "pv"),
		new WebView2RegistryProbe(false, false, @"Software" + ClientKeySuffix, "pv")
	};

	/// <summary>用默认真实环境探测（读取进程环境变量 + 注册表）。测试可改用可注入重载。</summary>
	public static WebView2RuntimeProbeResult ProbeDefault()
	{
		string? forced = Environment.GetEnvironmentVariable(ProbeOverrideEnvName);
		if (!string.IsNullOrWhiteSpace(forced))
		{
			string value = forced.Trim();
			if (string.Equals(value, "missing", StringComparison.OrdinalIgnoreCase))
			{
				return new WebView2RuntimeProbeResult(
					WebView2RuntimeState.Missing,
					string.Empty,
					"override:" + ProbeOverrideEnvName,
					"由 " + ProbeOverrideEnvName + " 模拟为未安装（仅验收/排障使用）。");
			}
			if (value.StartsWith("present", StringComparison.OrdinalIgnoreCase))
			{
				string version = value.Length > "present:".Length && value.StartsWith("present:", StringComparison.OrdinalIgnoreCase)
					? value.Substring("present:".Length)
					: "override";
				return new WebView2RuntimeProbeResult(
					WebView2RuntimeState.Present,
					version,
					"override:" + ProbeOverrideEnvName,
					"由 " + ProbeOverrideEnvName + " 模拟为已安装（仅验收/排障使用）。");
			}
		}

		return Probe(
			ReadRegistryValueWithRegistryApi,
			name => Environment.GetEnvironmentVariable(name),
			File.Exists);
	}

	/// <summary>可注入探测：单测不碰真实注册表/文件系统。</summary>
	public static WebView2RuntimeProbeResult Probe(
		WebView2RegistryValueReader? readRegistryValue,
		Func<string, string?>? readEnvironmentVariable = null,
		Func<string, bool>? fileExists = null)
	{
		readEnvironmentVariable ??= name => Environment.GetEnvironmentVariable(name);
		fileExists ??= File.Exists;

		// 1) 固定版分发：环境变量指向含 msedgewebview2.exe 的目录。
		string? fixedFolder;
		try
		{
			fixedFolder = readEnvironmentVariable(FixedVersionEnvName);
		}
		catch
		{
			fixedFolder = null;
		}

		if (!string.IsNullOrWhiteSpace(fixedFolder))
		{
			string folder = fixedFolder!.Trim().Trim('"');
			string exePath = Path.Combine(folder, "msedgewebview2.exe");
			bool exists;
			try
			{
				exists = fileExists(exePath);
			}
			catch
			{
				exists = false;
			}

			if (exists)
			{
				return new WebView2RuntimeProbeResult(
					WebView2RuntimeState.Present,
					"fixed-version",
					"env:" + FixedVersionEnvName,
					"检测到固定版 WebView2（" + folder + "）。");
			}

			return new WebView2RuntimeProbeResult(
				WebView2RuntimeState.Missing,
				string.Empty,
				"env:" + FixedVersionEnvName,
				"环境变量 " + FixedVersionEnvName + " 指向的目录中没有 msedgewebview2.exe：" + folder);
		}

		WebView2RegistryValueReader reader = readRegistryValue ?? ReadRegistryValueWithRegistryApi;

		// 2) Evergreen：依次查注册表位置，第一个非空且非 0.0.0.0 的版本即命中。
		int errors = 0;
		int attempts = 0;
		List<string> failedSources = new List<string>();
		foreach (WebView2RegistryProbe probe in RegistryProbes)
		{
			attempts++;
			string? raw;
			try
			{
				raw = reader(probe);
			}
			catch
			{
				errors++;
				failedSources.Add(Describe(probe));
				continue;
			}

			string version = NormalizeVersion(raw);
			if (version.Length > 0)
			{
				return new WebView2RuntimeProbeResult(
					WebView2RuntimeState.Present,
					version,
					Describe(probe),
					"检测到 Evergreen WebView2 Runtime " + version + "（" + Describe(probe) + "）。");
			}
		}

		// 全部探测点都抛异常 → 结果不可判定（交给实际启动异常兜底），不能谎报「未安装」。
		if (attempts > 0 && errors == attempts)
		{
			return new WebView2RuntimeProbeResult(
				WebView2RuntimeState.Unknown,
				string.Empty,
				"registry",
				"读取 WebView2 注册表状态失败（" + string.Join("; ", failedSources) + "）；将由窗口初始化结果判定。");
		}

		return new WebView2RuntimeProbeResult(
			WebView2RuntimeState.Missing,
			string.Empty,
			"registry",
			"注册表中未找到已安装的 WebView2 Evergreen Runtime（pv 缺失或为 0.0.0.0）。");
	}

	/// <summary>把注册表原始值规整为版本号；空、0.0.0.0 或明显非版本号时返回空串。</summary>
	public static string NormalizeVersion(string? raw)
	{
		if (string.IsNullOrWhiteSpace(raw)) return string.Empty;
		string value = raw!.Trim().Trim('"').Trim();
		if (value.Length == 0) return string.Empty;
		if (value == "0.0.0.0") return string.Empty;
		// 版本号至少含一个数字和一个点；其他脏值不作为「已安装」证据。
		if (value.IndexOf('.') < 0) return string.Empty;
		foreach (char c in value)
		{
			if (!(char.IsDigit(c) || c == '.')) return string.Empty;
		}
		return value;
	}

	/// <summary>把探测位置描述成可读来源（不含机器名/用户名等个人信息）。</summary>
	public static string Describe(WebView2RegistryProbe probe)
	{
		string hive = probe.IsLocalMachine ? "HKLM" : "HKCU";
		return hive + (probe.Is64BitView ? "\\64bit\\" : "\\32bit\\") + probe.SubKeyPath;
	}

	/// <summary>真实注册表读取（仅 Windows；任何异常一律抛给上层统计为 Unknown）。</summary>
	private static string? ReadRegistryValueWithRegistryApi(WebView2RegistryProbe probe)
	{
		if (!OperatingSystem.IsWindows())
		{
			throw new PlatformNotSupportedException("WebView2 Runtime 仅存在于 Windows。");
		}

		using Microsoft.Win32.RegistryKey baseKey = Microsoft.Win32.RegistryKey.OpenBaseKey(
			probe.IsLocalMachine ? Microsoft.Win32.RegistryHive.LocalMachine : Microsoft.Win32.RegistryHive.CurrentUser,
			probe.Is64BitView ? Microsoft.Win32.RegistryView.Registry64 : Microsoft.Win32.RegistryView.Registry32);
		using Microsoft.Win32.RegistryKey? key = baseKey.OpenSubKey(probe.SubKeyPath, writable: false);
		if (key == null) return null;
		return key.GetValue(probe.ValueName) as string ?? key.GetValue(probe.ValueName)?.ToString();
	}
}
