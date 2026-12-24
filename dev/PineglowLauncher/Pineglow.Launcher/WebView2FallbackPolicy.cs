using System;
using System.IO;
using System.Text.RegularExpressions;
using Pineglow.Launcher.Services;

namespace Pineglow.Launcher;

/// <summary>
/// 原生降级说明页的只读模型（纯数据，可在无 GUI 环境下单测）。
/// 页面动作固定为：打开官方下载页 / 复制修复命令 / 打开日志目录 / 重试启动 / 退出。
/// </summary>
public sealed record WebView2FallbackModel(
	string ErrorCode,
	string Title,
	string Summary,
	string RequiredComponent,
	string VersionHint,
	string DownloadUrl,
	string RepairCommand,
	string LogDirectory,
	string Detail,
	bool CanRetry);

/// <summary>
/// R2 / W1-1：把 WebView2 探测结果或初始化异常翻译成「错误码 + 所需组件 + 可执行动作」。
/// 只生成文案与常量命令，不自动下载、不自动安装、不上报任何内容。
/// </summary>
public static class WebView2FallbackPolicy
{
	/// <summary>未检测到 WebView2 Runtime。</summary>
	public const string MissingRuntimeCode = "PG-WV2-001";

	/// <summary>检测到 Runtime，但内置浏览器初始化失败。</summary>
	public const string InitFailedCode = "PG-WV2-002";

	/// <summary>官方 WebView2 页面（用户自行选择 Evergreen Bootstrapper 或 Fixed Version）。</summary>
	public const string OfficialDownloadUrl = "https://developer.microsoft.com/microsoft-edge/webview2/";

	/// <summary>可在终端直接运行的修复命令（仅复制给用户，由用户自行执行）。</summary>
	public const string RepairCommand = "winget install --id Microsoft.EdgeWebView2Runtime -E";

	/// <summary>日志目录（缺失时回落到 startup-error.log 所在目录，绝不返回空串）。</summary>
	public static string ResolveLogDirectory(string? explicitDirectory = null)
	{
		if (!string.IsNullOrWhiteSpace(explicitDirectory)) return explicitDirectory!;
		try
		{
			string? fromLog = LauncherLog.GetLogDirectory();
			if (!string.IsNullOrWhiteSpace(fromLog)) return fromLog!;
		}
		catch
		{
			// LauncherLog 尚未初始化时继续走 StartupFailureReporter 的路径。
		}

		return Path.GetDirectoryName(StartupFailureReporter.ErrorLogPath()) ?? string.Empty;
	}

	/// <summary>Runtime 缺失或不可判定时的降级说明。</summary>
	public static WebView2FallbackModel ForMissingRuntime(
		WebView2RuntimeProbeResult probe,
		string? logDirectory = null)
	{
		string summary =
			"松光启动器的界面依赖 Microsoft Edge WebView2 Runtime，但本机尚未检测到可用运行时。" +
			"你的实例、存档与设置没有被改动。\n\n" +
			"任选一种方式修复：点击「打开官方下载页」安装 Evergreen Runtime，或在终端运行下面的修复命令。" +
			"安装完成后回到本窗口点击「重试启动」。";

		string detail = probe.Detail;
		if (probe.State == WebView2RuntimeState.Unknown)
		{
			detail = "运行时状态不可判定：" + probe.Detail;
		}

		return new WebView2FallbackModel(
			ErrorCode: MissingRuntimeCode,
			Title: "缺少 Microsoft Edge WebView2 Runtime",
			Summary: summary,
			RequiredComponent: "Microsoft Edge WebView2 Runtime（Evergreen）",
			VersionHint: string.Empty,
			DownloadUrl: OfficialDownloadUrl,
			RepairCommand: WebView2FallbackPolicy.RepairCommand,
			LogDirectory: ResolveLogDirectory(logDirectory),
			Detail: detail,
			CanRetry: true);
	}

	/// <summary>Runtime 已存在但窗口初始化失败时的降级说明（异常文本先脱敏再展示）。</summary>
	public static WebView2FallbackModel ForInitializationFailure(
		Exception exception,
		WebView2RuntimeProbeResult? probe = null,
		string? logDirectory = null)
	{
		string summary =
			"已检测到 WebView2 Runtime，但内置浏览器初始化仍然失败（可能被误删、被系统策略禁用，或临时被其他进程占用）。" +
			"你的实例、存档与设置没有被改动。\n\n" +
			"可以先关闭占用 WebView2 的其他程序后点击「重试启动」；仍然失败时请修复或重装 Microsoft Edge WebView2 Runtime。";

		string versionHint = probe == null
			? string.Empty
			: probe.State == WebView2RuntimeState.Present && probe.Version.Length > 0
				? "本机检测到版本 " + probe.Version + "（来源：" + probe.Source + "）"
				: "最近一次预检状态：" + probe.State;

		string probeLine = probe == null
			? string.Empty
			: "预检结果：" + probe.State + (probe.Version.Length > 0 ? " · " + probe.Version : string.Empty) + "\n";
		string detail = probeLine + "异常摘要（已脱敏）：" + RedactException(exception?.ToString());

		return new WebView2FallbackModel(
			ErrorCode: InitFailedCode,
			Title: "内置浏览器（WebView2）初始化失败",
			Summary: summary,
			RequiredComponent: "Microsoft Edge WebView2 Runtime（Evergreen）",
			VersionHint: versionHint,
			DownloadUrl: OfficialDownloadUrl,
			RepairCommand: WebView2FallbackPolicy.RepairCommand,
			LogDirectory: ResolveLogDirectory(logDirectory),
			Detail: detail,
			CanRetry: true);
	}

	/// <summary>异常是否来自 WebView2 / CoreWebView2（含内部异常与 TypeName）。</summary>
	public static bool IsWebView2Failure(Exception? exception)
	{
		if (exception == null) return false;
		string text = exception.ToString();
		return text.Contains("WebView2", StringComparison.OrdinalIgnoreCase)
			|| text.Contains("CoreWebView2", StringComparison.OrdinalIgnoreCase)
			|| text.Contains("WebView2Loader", StringComparison.OrdinalIgnoreCase);
	}

	/// <summary>
	/// 异常摘要脱敏：去除 Windows 用户目录名、邮箱、Bearer/长 token 样字串，截断后只用于本地展示。
	/// 保持保守：宁可多遮，不把可能含凭据的整段堆栈原样放到界面。
	/// </summary>
	public static string RedactException(string? text)
	{
		if (string.IsNullOrWhiteSpace(text)) return string.Empty;
		string value = text!.Replace("\r", " ").Replace("\n", " ");

		// C:\Users\<name>\... → C:\Users\<user>\...
		value = Regex.Replace(value, @"([A-Za-z]:\\Users\\)[^\\\s:""']+", "$1<user>", RegexOptions.IgnoreCase);
		// 邮箱
		value = Regex.Replace(value, @"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}", "<email>");
		// Bearer token 或显式 token 字段
		value = Regex.Replace(value, @"(?i)\b(bearer\s+|access_token\s*[=:]\s*|refresh_token\s*[=:]\s*|token\s*[=:]\s*)[^\s&,;""']+", "$1<redacted>");
		// 长的类令牌字串（≥24 位且同时含字母与数字）→ <redacted>
		value = Regex.Replace(value, @"\b(?=[A-Za-z0-9_\-\.]*[A-Za-z])(?=[A-Za-z0-9_\-\.]*\d)[A-Za-z0-9_\-\.]{24,}\b", "<redacted>");
		// 折叠多余空白
		value = Regex.Replace(value, @"\s+", " ").Trim();
		if (value.Length > 480) value = value.Substring(0, 480) + "…";
		return value;
	}
}
