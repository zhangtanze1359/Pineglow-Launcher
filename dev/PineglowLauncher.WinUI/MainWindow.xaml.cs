using System;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.UI.Xaml;

namespace Pineglow.Launcher.WinUI;

/// <summary>
/// P0 窗口：显示 API 端口/错误，并自带探测一次 `/api/health` 与 `/api/state`。
///
/// 为什么窗口自己探测：P0 的验收判据是「空壳窗口能起、`/api/state` 200」。
/// 窗口内探测 = 同一进程内的第一手证据，验收脚本再用 HTTP 复核一次，两边对得上才算过。
/// </summary>
public sealed partial class MainWindow : Window
{
	private readonly int _port;
	private readonly string _apiError;
	private readonly HttpClient _http = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };

	public MainWindow(int port, string apiError)
	{
		InitializeComponent();
		_port = port;
		_apiError = apiError;
		_ = ProbeAsync();
	}

	private async Task ProbeAsync()
	{
		if (_port <= 0)
		{
			ApiLine.Text = "API 未启动：" + (_apiError.Length > 0 ? _apiError : "未知原因");
			StateLine.Text = "/api/state: 未执行（无端口）";
			return;
		}

		ApiLine.Text = "本机 API：http://127.0.0.1:" + _port;

		// 无令牌访问必须 401（证明鉴权还活着），不是靠"能连上"就算过。
		try
		{
			using HttpResponseMessage anon = await _http.GetAsync("http://127.0.0.1:" + _port + "/api/state");
			StateLine.Text = "/api/state（无令牌）：HTTP " + (int)anon.StatusCode + (anon.StatusCode == System.Net.HttpStatusCode.Unauthorized ? "（鉴权生效）" : string.Empty);
		}
		catch (Exception ex)
		{
			StateLine.Text = "/api/state 探测失败：" + ex.Message;
			return;
		}

		// 带令牌再探测一次：令牌从首页 meta 里取（与浏览器/验收脚本同一来源）。
		try
		{
			string html = await _http.GetStringAsync("http://127.0.0.1:" + _port + "/");
			string token = ExtractToken(html);
			if (token.Length == 0)
			{
				StateLine.Text += " · 令牌未取到";
				return;
			}
			using HttpRequestMessage req = new HttpRequestMessage(HttpMethod.Get, "http://127.0.0.1:" + _port + "/api/state");
			req.Headers.Add("X-Pineglow-Token", token);
			using HttpResponseMessage authed = await _http.SendAsync(req);
			string body = await authed.Content.ReadAsStringAsync();
			string version = string.Empty;
			try
			{
				using JsonDocument doc = JsonDocument.Parse(body);
				if (doc.RootElement.TryGetProperty("version", out JsonElement v)) version = v.GetString() ?? string.Empty;
			}
			catch { /* 非 JSON 只报状态码 */ }
			StateLine.Text = "/api/state（带令牌）：HTTP " + (int)authed.StatusCode + (version.Length > 0 ? " · version=" + version : string.Empty);
		}
		catch (Exception ex)
		{
			StateLine.Text += " · 带令牌探测失败：" + ex.Message;
		}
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
