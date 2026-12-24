using System;
using System.Collections.Generic;
using System.IO;
using Pineglow.Launcher;
using Pineglow.Launcher.Views.Shell;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// R2 / W1-1：WebView2 Runtime 启动前探测与原生降级说明页模型的可判定测试。
/// 不启动 GUI、不碰真实注册表（全部经可注入读取器），也不会发起网络请求。
/// </summary>
public class WebView2PreflightTests
{
	private static WebView2RegistryValueReader ReaderFrom(Dictionary<string, string?> values, out List<string> seen)
	{
		List<string> calls = new List<string>();
		seen = calls;
		return probe =>
		{
			string key = WebView2RuntimeProbe.Describe(probe);
			calls.Add(key);
			return values.TryGetValue(key, out string? v) ? v : null;
		};
	}

	private static string SourceKey(bool localMachine, bool view64)
	{
		return (localMachine ? "HKLM" : "HKCU")
			+ (view64 ? "\\64bit\\" : "\\32bit\\")
			+ (localMachine ? (view64 ? @"SOFTWARE\WOW6432Node" : @"SOFTWARE") : (view64 ? @"Software" : @"Software"))
			+ @"\Microsoft\EdgeUpdate\Clients\" + WebView2RuntimeProbe.RuntimeClientId;
	}

	[Fact]
	public void Probe_WhenFixedFolderEnvHasBrowser_ReturnsPresentWithFixedSource()
	{
		string folder = Path.Combine("C:\\Users\\tester\\WebView2Fixed");
		WebView2RuntimeProbeResult result = WebView2RuntimeProbe.Probe(
			_ => throw new InvalidOperationException("不应读取注册表：固定版环境变量优先"),
			name => name == WebView2RuntimeProbe.FixedVersionEnvName ? folder : null,
			path => path == Path.Combine(folder, "msedgewebview2.exe"));

		Assert.Equal(WebView2RuntimeState.Present, result.State);
		Assert.Equal("fixed-version", result.Version);
		Assert.Equal("env:" + WebView2RuntimeProbe.FixedVersionEnvName, result.Source);
	}

	[Fact]
	public void Probe_WhenFixedFolderEnvPointsToMissingBrowser_ReturnsMissing()
	{
		WebView2RuntimeProbeResult result = WebView2RuntimeProbe.Probe(
			_ => "131.0.2903.112",
			name => name == WebView2RuntimeProbe.FixedVersionEnvName ? "C:\\Empty\\Fixed" : null,
			_ => false);

		Assert.Equal(WebView2RuntimeState.Missing, result.State);
		Assert.Contains("msedgewebview2.exe", result.Detail, StringComparison.Ordinal);
		Assert.Contains("WEBVIEW2_BROWSER_EXECUTABLE_FOLDER", result.Detail, StringComparison.Ordinal);
	}

	[Fact]
	public void Probe_WhenRegistryHasVersion_ReturnsPresentWithVersionAndSource()
	{
		// HKLM 64bit WOW6432Node 是 64 位 Windows 上 Evergreen Runtime 的标准位置。
		string lm64 = SourceKey(true, true);
		Dictionary<string, string?> values = new Dictionary<string, string?>(StringComparer.Ordinal)
		{
			[lm64] = "131.0.2903.112"
		};
		WebView2RegistryValueReader reader = ReaderFrom(values, out List<string> seen);

		WebView2RuntimeProbeResult result = WebView2RuntimeProbe.Probe(reader, _ => null, _ => false);

		Assert.Equal(WebView2RuntimeState.Present, result.State);
		Assert.Equal("131.0.2903.112", result.Version);
		Assert.Contains("HKLM\\64bit\\SOFTWARE\\WOW6432Node", result.Source, StringComparison.Ordinal);
		Assert.NotEmpty(seen);
	}

	[Fact]
	public void Probe_WhenHkcuOnlyHasVersion_ReturnsPresent()
	{
		Dictionary<string, string?> values = new Dictionary<string, string?>(StringComparer.Ordinal)
		{
			[SourceKey(false, true)] = "  \"130.0.1.2\"  "
		};
		WebView2RuntimeProbeResult result = WebView2RuntimeProbe.Probe(
			ReaderFrom(values, out _), _ => null, _ => false);

		Assert.Equal(WebView2RuntimeState.Present, result.State);
		Assert.Equal("130.0.1.2", result.Version);
		Assert.StartsWith("HKCU\\", result.Source, StringComparison.Ordinal);
	}

	[Fact]
	public void Probe_WhenAllRegistryValuesAreZeroOrEmpty_ReturnsMissing()
	{
		Dictionary<string, string?> values = new Dictionary<string, string?>(StringComparer.Ordinal)
		{
			[SourceKey(true, true)] = "0.0.0.0",
			[SourceKey(false, true)] = "0.0.0.0",
			[SourceKey(true, false)] = "0.0.0.0",
			[SourceKey(false, false)] = "0.0.0.0"
		};
		WebView2RuntimeProbeResult result = WebView2RuntimeProbe.Probe(
			ReaderFrom(values, out _), _ => null, _ => false);

		Assert.Equal(WebView2RuntimeState.Missing, result.State);
		Assert.Equal(string.Empty, result.Version);
		Assert.Equal("registry", result.Source);
	}

	[Fact]
	public void Probe_WhenAllRegistryReadsThrow_ReturnsUnknownInsteadOfMissing()
	{
		WebView2RuntimeProbeResult result = WebView2RuntimeProbe.Probe(
			_ => throw new UnauthorizedAccessException("registry denied"),
			_ => null,
			_ => false);

		Assert.Equal(WebView2RuntimeState.Unknown, result.State);
		Assert.Contains("失败", result.Detail, StringComparison.Ordinal);
	}

	[Fact]
	public void Probe_WhenSomeReadsThrowAndOthersReturnNull_ReturnsMissing()
	{
		int index = 0;
		WebView2RuntimeProbeResult result = WebView2RuntimeProbe.Probe(
			_ =>
			{
				index++;
				if (index == 1) throw new UnauthorizedAccessException("one view denied");
				return null;
			},
			_ => null,
			_ => false);

		Assert.Equal(WebView2RuntimeState.Missing, result.State);
	}

	[Theory]
	[InlineData("131.0.2903.112", "131.0.2903.112")]
	[InlineData(" \"131.0.2903.112\" ", "131.0.2903.112")]
	[InlineData("0.0.0.0", "")]
	[InlineData("", "")]
	[InlineData(null, "")]
	[InlineData("garbage", "")]
	[InlineData("abc.def", "")]
	[InlineData("131", "")]
	public void NormalizeVersion_OnlyAcceptsNumericDottedVersions(string? raw, string expected)
	{
		Assert.Equal(expected, WebView2RuntimeProbe.NormalizeVersion(raw));
	}

	[Fact]
	public void ProbeDefault_DoesNotThrow_AndReturnsDefinedState()
	{
		WebView2RuntimeProbeResult result = WebView2RuntimeProbe.ProbeDefault();
		Assert.True(Enum.IsDefined(typeof(WebView2RuntimeState), result.State));
	}

	[Fact]
	public void MissingRuntimeModel_HasStableErrorCodeAndSafeActions()
	{
		WebView2RuntimeProbeResult probe = new WebView2RuntimeProbeResult(
			WebView2RuntimeState.Missing, string.Empty, "registry", "pv 缺失");
		WebView2FallbackModel model = WebView2FallbackPolicy.ForMissingRuntime(probe, "C:\\logs\\pineglow");

		Assert.Equal("PG-WV2-001", model.ErrorCode);
		Assert.Equal("PG-WV2-001", WebView2FallbackPolicy.MissingRuntimeCode);
		Assert.Contains("Microsoft Edge WebView2 Runtime", model.RequiredComponent, StringComparison.Ordinal);
		Assert.Equal("winget install --id Microsoft.EdgeWebView2Runtime -E", model.RepairCommand);
		Assert.StartsWith("https://", model.DownloadUrl, StringComparison.Ordinal);
		Assert.True(model.CanRetry);
		Assert.Contains("没有被改动", model.Summary, StringComparison.Ordinal);
		Assert.Equal("C:\\logs\\pineglow", model.LogDirectory);
		// 模型不提供任何自动下载/安装动作。
		Assert.DoesNotContain("自动安装", model.Summary, StringComparison.Ordinal);
	}

	[Fact]
	public void InitFailureModel_UsesPgWv2002_AndRedactsSensitiveDetails()
	{
		WebView2RuntimeProbeResult probe = new WebView2RuntimeProbeResult(
			WebView2RuntimeState.Present, "131.0.2903.112", "HKLM\\64bit\\pv", "检测到");
		Exception ex = new InvalidOperationException(
			"CoreWebView2 init failed for alice@example.com token=abcSECRET123456 at C:\\Users\\alice\\AppData\\Local\\PineglowLauncher\\WebView2");
		WebView2FallbackModel model = WebView2FallbackPolicy.ForInitializationFailure(ex, probe, "C:\\logs\\pineglow");

		Assert.Equal("PG-WV2-002", model.ErrorCode);
		Assert.Contains("131.0.2903.112", model.VersionHint, StringComparison.Ordinal);
		Assert.DoesNotContain("alice@example.com", model.Detail, StringComparison.Ordinal);
		Assert.DoesNotContain("abcSECRET123456", model.Detail, StringComparison.Ordinal);
		Assert.DoesNotContain("\\Users\\alice", model.Detail, StringComparison.OrdinalIgnoreCase);
		Assert.Contains("<email>", model.Detail, StringComparison.Ordinal);
		Assert.Contains("<redacted>", model.Detail, StringComparison.Ordinal);
		Assert.Contains("<user>", model.Detail, StringComparison.Ordinal);
		Assert.True(model.CanRetry);
	}

	[Fact]
	public void IsWebView2Failure_DetectsNestedCause_AndIgnoresUnrelatedErrors()
	{
		Exception nested = new InvalidOperationException("outer", new Exception("CoreWebView2 runtime not found"));
		Assert.True(WebView2FallbackPolicy.IsWebView2Failure(nested));
		Assert.False(WebView2FallbackPolicy.IsWebView2Failure(new IOException("disk full")));
		Assert.False(WebView2FallbackPolicy.IsWebView2Failure(null));
	}

	[Fact]
	public void OpenExternalUrl_OnlyAllowsHttps()
	{
		Assert.False(WebView2FallbackWindow.OpenExternalUrl("file:///C:/Windows/System32/calc.exe"));
		Assert.False(WebView2FallbackWindow.OpenExternalUrl("http://example.com"));
		Assert.False(WebView2FallbackWindow.OpenExternalUrl("not a url"));
		Assert.False(WebView2FallbackWindow.OpenExternalUrl(""));
	}
}
