using System;
using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Media;   // MicaBackdrop 在 WinUI 侧位于 Microsoft.UI.Xaml.Media
using Microsoft.Web.WebView2.Core;
using Pineglow.Launcher.Services;
using Windows.Graphics;

namespace Pineglow.Launcher.WinUI;

/// <summary>
/// P1 窗口：WinUI 3 + WebView2 承载现有 `ui/`（设计 §五 P1）。
///
/// 与 Avalonia 宿主等价的行为：
///   * 指向本机 API `http://127.0.0.1:&lt;port&gt;/?v=winui`（界面仍是同一套 ui/）；
///   * WebView2 硬化：DevTools / 右键菜单 / 浏览器加速键默认关闭；调试端口只由 `PINEGLOW_WEBVIEW_DEBUG` 打开；
///   * 窗口尺寸记忆：启动读、关闭写（沿用 `/api/config` 的 windowWidth/windowHeight，不新增字段）；
///   * 加载失败给可读回退，而不是白屏。
/// </summary>
public sealed partial class MainWindow : Window
{
	private readonly int _port;
	private readonly string _apiError;
	private readonly HttpClient _http = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
	private string _token = string.Empty;

	public MainWindow(int port, string apiError)
	{
		InitializeComponent();
		_port = port;
		_apiError = apiError;

		/*
		 * P2：原生 chrome —— Mica 材质 + 标题栏交给系统（拖拽区是 XAML 的 AppTitleBar）。
		 * Win10（Mica 不支持）会退化为纯色，不阻断使用。
		 */
		try
		{
			SystemBackdrop = new MicaBackdrop();
			ExtendsContentIntoTitleBar = true;
			SetTitleBar(AppTitleBar);
			if (AppWindow?.TitleBar != null)
			{
				AppWindow.TitleBar.ButtonBackgroundColor = Microsoft.UI.Colors.Transparent;
				AppWindow.TitleBar.ButtonInactiveBackgroundColor = Microsoft.UI.Colors.Transparent;
			}
		}
		catch
		{
			// 材质/自绘标题栏失败不影响窗口与 WebView。
		}

		if (_port <= 0)
		{
			ShowFallback("本机 API 未启动：" + (_apiError.Length > 0 ? _apiError : "未知原因"));
			return;
		}

		Closed += OnWindowClosed;
		_ = InitializeWebAsync();
	}

	private async Task InitializeWebAsync()
	{
		try
		{
			/*
			 * WinUI 宿主会忽略 WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS（实测子进程命令行没有调试端口），
			 * 所以调试/用户目录必须在**创建环境**时显式传入，再把环境交给控件。
			 * WinRT 投影用的是 CreateWithOptionsAsync（不是桌面版的 3 参 CreateAsync）。
			 */
			string debugPortForEnv = Environment.GetEnvironmentVariable("PINEGLOW_WEBVIEW_DEBUG") ?? string.Empty;
			string userDataFolder = Path.Combine(PlatformPaths.GetConfigDirectory(), "webview-winui");
			Directory.CreateDirectory(userDataFolder);
			CoreWebView2EnvironmentOptions envOptions = new CoreWebView2EnvironmentOptions();
			if (!string.IsNullOrWhiteSpace(debugPortForEnv))
			{
				envOptions.AdditionalBrowserArguments = "--remote-debugging-port=" + debugPortForEnv.Trim() + " --remote-allow-origins=*";
			}
			CoreWebView2Environment environment = await CoreWebView2Environment.CreateWithOptionsAsync(null, userDataFolder, envOptions);
			await LauncherWeb.EnsureCoreWebView2Async(environment);

			CoreWebView2 core = LauncherWeb.CoreWebView2;
			// 硬化三件套与 Avalonia 宿主一致：默认不给 DevTools / 右键菜单 / 浏览器加速键。
			string debugPort = debugPortForEnv;
			core.Settings.AreDevToolsEnabled = !string.IsNullOrWhiteSpace(debugPort);
			core.Settings.AreDefaultContextMenusEnabled = false;
			core.Settings.AreBrowserAcceleratorKeysEnabled = !string.IsNullOrWhiteSpace(debugPort);

			LauncherWeb.Source = new Uri("http://127.0.0.1:" + _port + "/?v=winui&host=winui");
			await ApplySavedWindowSizeAsync();
			ApplyTestResizeOverride();
		}
		catch (Exception ex)
		{
			ShowFallback("WebView2 初始化失败：" + ex.Message
				+ "\n\n请确认已安装 Microsoft Edge WebView2 Runtime（Evergreen）。");
		}
	}

	/// <summary>
	/// 真机脚本钩子：`PINEGLOW_WINUI_TEST_RESIZE=1120x700` 时把窗口改到这个尺寸，
	/// 之后正常关闭会走 `OnWindowClosed` 的尺寸写回，用来验「写→重启→读」闭环。
	/// 生产环境不设该变量，行为不变。
	/// </summary>
	private void ApplyTestResizeOverride()
	{
		string raw = Environment.GetEnvironmentVariable("PINEGLOW_WINUI_TEST_RESIZE") ?? string.Empty;
		if (string.IsNullOrWhiteSpace(raw)) return;
		string[] parts = raw.ToLowerInvariant().Split('x');
		if (parts.Length != 2) return;
		if (!int.TryParse(parts[0], out int w) || !int.TryParse(parts[1], out int h)) return;
		if (w < 320 || h < 240) return;
		try
		{
			AppWindow.Resize(new SizeInt32(w, h));
		}
		catch
		{
			// 改尺寸失败不影响其它验证项。
		}
	}

	/// <summary>读 `/api/state` 的 windowWidth/Height 并套到 AppWindow；失败不阻断界面。</summary>
	private async Task ApplySavedWindowSizeAsync()
	{
		try
		{
			string html = await _http.GetStringAsync("http://127.0.0.1:" + _port + "/");
			_token = ExtractToken(html);
			if (_token.Length == 0) return;

			using HttpRequestMessage req = new HttpRequestMessage(HttpMethod.Get, "http://127.0.0.1:" + _port + "/api/state");
			req.Headers.Add("X-Pineglow-Token", _token);
			using HttpResponseMessage res = await _http.SendAsync(req);
			if (!res.IsSuccessStatusCode) return;
			using JsonDocument doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync());
			JsonElement cfg = doc.RootElement.GetProperty("config");
			int w = cfg.TryGetProperty("windowWidth", out JsonElement wv) ? wv.GetInt32() : 1280;
			int h = cfg.TryGetProperty("windowHeight", out JsonElement hv) ? hv.GetInt32() : 720;
			if (w >= 320 && h >= 240)
			{
				AppWindow.Resize(new SizeInt32(w, h));
			}
		}
		catch
		{
			// 读不到就保持默认尺寸：记忆是增强项，不是启动前提。
		}
	}

	private async void OnWindowClosed(object sender, WindowEventArgs args)
	{
		try
		{
			if (_token.Length == 0 || _port <= 0) return;
			SizeInt32 size = AppWindow.Size;
			using HttpRequestMessage req = new HttpRequestMessage(HttpMethod.Post, "http://127.0.0.1:" + _port + "/api/config");
			req.Headers.Add("X-Pineglow-Token", _token);
			req.Content = new StringContent(
				JsonSerializer.Serialize(new { windowWidth = size.Width, windowHeight = size.Height }),
				System.Text.Encoding.UTF8,
				"application/json");
			using HttpResponseMessage res = await _http.SendAsync(req);
		}
		catch
		{
			// 关闭时的写入失败不影响退出。
		}
		finally
		{
			LocalApiService.Stop();
			Application.Current.Exit();
		}
	}

	private void ShowFallback(string message)
	{
		FallbackPanel.Visibility = Visibility.Visible;
		FallbackText.Text = message;
		LauncherWeb.Visibility = Visibility.Collapsed;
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
