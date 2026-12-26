using System;
using System.Linq;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Services;

namespace Pineglow.Launcher.HostSmoke;

/// <summary>
/// 宿主无关性冒烟：只引用 `Pineglow.Launcher.Core`，起本机 API 并自检。
///
/// 判据（任一不满足即非 0 退出）：
///   1. 进程里**没有任何 Avalonia 程序集**（证明服务层真的脱离了 Avalonia）；
///   2. `/api/health` 200；
///   3. `/api/state` 无令牌 401、带令牌 200，且 version 等于 Core 程序集版本；
///   4. `/` 能取到注入令牌的页面（证明 UI 嵌入资源随服务层走）。
///
/// 用法：dotnet run --project dev/Pineglow.Launcher.Core.HostSmoke
/// </summary>
internal static class Program
{
	private static async Task<int> Main()
	{
		Console.OutputEncoding = System.Text.Encoding.UTF8;
		bool avaloniaLoaded = AppDomain.CurrentDomain.GetAssemblies()
			.Any(a => a.GetName().Name?.StartsWith("Avalonia", StringComparison.OrdinalIgnoreCase) == true);
		Report("no-avalonia", !avaloniaLoaded, avaloniaLoaded ? "进程里出现了 Avalonia 程序集" : "Avalonia 未加载");

		// 非单文件宿主默认不解包内嵌 UI。这里用产品自带的测试缝把解包根指到临时目录，
		// 走的是**单文件发行的同一套**内嵌解包逻辑（不是旁边放一份 UI/ 蒙混过关）。
		string bundleRoot = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "pineglow-hostsmoke-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Environment.SetEnvironmentVariable(UiBundle.BundleRootEnvVar, bundleRoot);
		int port = LocalApiService.StartWithFallback();
		Report("api-start", port > 0, "port=" + port);

		using HttpClient http = new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
		string baseUrl = "http://127.0.0.1:" + port;
		try
		{
			using HttpResponseMessage health = await http.GetAsync(baseUrl + "/api/health");
			Report("health", health.StatusCode == System.Net.HttpStatusCode.OK, "HTTP " + (int)health.StatusCode);

			using HttpResponseMessage anon = await http.GetAsync(baseUrl + "/api/state");
			Report("state-401", anon.StatusCode == System.Net.HttpStatusCode.Unauthorized, "HTTP " + (int)anon.StatusCode);

			string html = await http.GetStringAsync(baseUrl + "/");
			Report("ui-served", html.Length > 500 && html.Contains("pineglow-session-token"), "html=" + html.Length + "B");

			string token = ExtractToken(html);
			using HttpRequestMessage req = new HttpRequestMessage(HttpMethod.Get, baseUrl + "/api/state");
			req.Headers.Add("X-Pineglow-Token", token);
			using HttpResponseMessage authed = await http.SendAsync(req);
			string body = await authed.Content.ReadAsStringAsync();
			string version = string.Empty;
			try
			{
				using JsonDocument doc = JsonDocument.Parse(body);
				if (doc.RootElement.TryGetProperty("version", out JsonElement v)) version = v.GetString() ?? string.Empty;
			}
			catch { }
			string expected = typeof(LauncherService).Assembly.GetName().Version?.ToString(3) ?? string.Empty;
			Report("state-200", authed.StatusCode == System.Net.HttpStatusCode.OK && version == expected,
				"HTTP " + (int)authed.StatusCode + " version=" + version + " expected=" + expected);
		}
		finally
		{
			LocalApiService.Stop();
		}

		Console.Out.WriteLine(failures == 0 ? "HOST-SMOKE RESULT=PASS" : "HOST-SMOKE RESULT=FAIL failures=" + failures);
		return failures == 0 ? 0 : 1;
	}

	private static int failures;

	private static void Report(string name, bool ok, string detail)
	{
		if (!ok) failures++;
		Console.Out.WriteLine((ok ? "[OK  ] " : "[FAIL] ") + name + " :: " + detail);
	}

	private static string ExtractToken(string html)
	{
		const string marker = "name=\"pineglow-session-token\"";
		int at = html.IndexOf(marker, StringComparison.Ordinal);
		if (at < 0) return string.Empty;
		int content = html.IndexOf("content=\"", at, StringComparison.Ordinal);
		if (content < 0) return string.Empty;
		int start = content + "content=\"".Length;
		int end = html.IndexOf('"', start);
		return end > start ? html.Substring(start, end - start) : string.Empty;
	}
}
