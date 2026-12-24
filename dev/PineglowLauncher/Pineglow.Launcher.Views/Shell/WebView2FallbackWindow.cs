using System;
using System.Diagnostics;
using System.IO;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Input.Platform;
using Avalonia.Interactivity;
using Avalonia.Layout;
using Avalonia.Media;
using Pineglow.Launcher.Services;

namespace Pineglow.Launcher.Views.Shell;

/// <summary>
/// R2 / W1-1：纯 Avalonia 原生降级说明页（不依赖 WebView2）。
/// 只在启动预检缺失 Runtime，或 WebView 初始化异常时显示。
/// 页面只展示脱敏摘要与固定官方动作；不会自动下载、安装或上报任何内容。
/// </summary>
public sealed class WebView2FallbackWindow : Window
{
	private static readonly IBrush BgBrush = new SolidColorBrush(Color.Parse("#0E1015"));
	private static readonly IBrush CardBrush = new SolidColorBrush(Color.Parse("#161A22"));
	private static readonly IBrush InsetBrush = new SolidColorBrush(Color.Parse("#0A0C10"));
	private static readonly IBrush BorderBrushColor = new SolidColorBrush(Color.Parse("#2A3140"));
	private static readonly IBrush PrimaryText = new SolidColorBrush(Color.Parse("#F2F4F8"));
	private static readonly IBrush SecondaryText = new SolidColorBrush(Color.Parse("#9AA3B2"));
	private static readonly IBrush MutedText = new SolidColorBrush(Color.Parse("#7A8598"));
	private static readonly IBrush AccentBrush = new SolidColorBrush(Color.Parse("#7C9CFF"));
	private static readonly IBrush AccentInk = new SolidColorBrush(Color.Parse("#10131B"));
	private static readonly IBrush WarnBrush = new SolidColorBrush(Color.Parse("#FBBF24"));
	private static readonly IBrush WarnBg = new SolidColorBrush(Color.Parse("#2B2212"));
	private static readonly IBrush WarnBorder = new SolidColorBrush(Color.Parse("#6B5320"));
	private static readonly IBrush ButtonBrush = new SolidColorBrush(Color.Parse("#1E242E"));
	private static readonly IBrush ButtonText = new SolidColorBrush(Color.Parse("#E6E9F0"));

	private readonly TextBlock _statusText;

	/// <summary>页面只读模型（错误码、组件、命令、日志目录、脱敏详情）。</summary>
	public WebView2FallbackModel Model { get; }

	/// <summary>用户点击「重试启动」；由 App 重新预检并尝试创建 WebShell。</summary>
	public event Action? RetryRequested;

	public WebView2FallbackWindow(WebView2FallbackModel model)
	{
		Model = model ?? throw new ArgumentNullException(nameof(model));

		Title = "松光启动器 · " + model.Title;
		Width = 780;
		Height = 680;
		MinWidth = 640;
		MinHeight = 520;
		WindowStartupLocation = WindowStartupLocation.CenterScreen;
		Background = BgBrush;
		FontFamily = new FontFamily("Inter, Microsoft YaHei UI, Segoe UI, Arial");
		FontSize = 14;

		_statusText = new TextBlock
		{
			Text = string.Empty,
			FontSize = 13,
			Foreground = AccentBrush,
			TextWrapping = TextWrapping.Wrap,
			MinHeight = 20,
			Margin = new Thickness(0, 6, 0, 0)
		};

		StackPanel body = new StackPanel { Spacing = 12 };
		body.Children.Add(new TextBlock
		{
			Text = "松光启动器 · 宿主预检",
			FontSize = 12,
			FontWeight = FontWeight.SemiBold,
			Foreground = AccentBrush
		});

		// 错误码徽标
		Border codeChip = new Border
		{
			Background = WarnBg,
			BorderBrush = WarnBorder,
			BorderThickness = new Thickness(1),
			CornerRadius = new CornerRadius(6),
			Padding = new Thickness(10, 4),
			HorizontalAlignment = HorizontalAlignment.Left,
			Child = new TextBlock
			{
				Text = model.ErrorCode,
				FontFamily = new FontFamily("Cascadia Code, Consolas, monospace"),
				FontSize = 13,
				FontWeight = FontWeight.SemiBold,
				Foreground = WarnBrush
			}
		};
		body.Children.Add(codeChip);

		body.Children.Add(new TextBlock
		{
			Text = model.Title,
			FontSize = 26,
			FontWeight = FontWeight.Bold,
			Foreground = PrimaryText,
			TextWrapping = TextWrapping.Wrap
		});

		body.Children.Add(new TextBlock
		{
			Text = model.Summary,
			FontSize = 14,
			Foreground = SecondaryText,
			LineHeight = 23,
			TextWrapping = TextWrapping.Wrap
		});

		// 所需组件 + 修复命令卡片
		StackPanel cardBody = new StackPanel { Spacing = 6 };
		cardBody.Children.Add(Caption("所需组件"));
		cardBody.Children.Add(new TextBlock
		{
			Text = model.RequiredComponent,
			FontSize = 15,
			FontWeight = FontWeight.SemiBold,
			Foreground = PrimaryText,
			TextWrapping = TextWrapping.Wrap
		});
		if (!string.IsNullOrWhiteSpace(model.VersionHint))
		{
			cardBody.Children.Add(new TextBlock
			{
				Text = model.VersionHint,
				FontSize = 12,
				Foreground = MutedText,
				TextWrapping = TextWrapping.Wrap
			});
		}

		cardBody.Children.Add(new TextBlock
		{
			Text = "修复命令（复制到终端运行）",
			FontSize = 12,
			Foreground = SecondaryText,
			Margin = new Thickness(0, 8, 0, 0)
		});
		Border commandBox = new Border
		{
			Background = InsetBrush,
			BorderBrush = BorderBrushColor,
			BorderThickness = new Thickness(1),
			CornerRadius = new CornerRadius(6),
			Padding = new Thickness(12, 10),
			Child = new SelectableTextBlock
			{
				Text = model.RepairCommand,
				FontFamily = new FontFamily("Cascadia Code, Consolas, monospace"),
				FontSize = 13,
				Foreground = ButtonText,
				TextWrapping = TextWrapping.Wrap
			}
		};
		cardBody.Children.Add(commandBox);
		cardBody.Children.Add(new TextBlock
		{
			Text = "也可以点击「打开官方下载页」手动安装 Evergreen Runtime。",
			FontSize = 12,
			Foreground = MutedText,
			TextWrapping = TextWrapping.Wrap
		});

		body.Children.Add(new Border
		{
			Background = CardBrush,
			BorderBrush = BorderBrushColor,
			BorderThickness = new Thickness(1),
			CornerRadius = new CornerRadius(10),
			Padding = new Thickness(16, 14),
			Child = cardBody
		});

		body.Children.Add(Caption("诊断详情（已脱敏，仅本地展示）"));
		body.Children.Add(new SelectableTextBlock
		{
			Text = string.IsNullOrWhiteSpace(model.Detail) ? "（无附加详情）" : model.Detail,
			FontSize = 12,
			Foreground = MutedText,
			TextWrapping = TextWrapping.Wrap
		});

		ScrollViewer scroll = new ScrollViewer
		{
			Content = body,
			HorizontalScrollBarVisibility = Avalonia.Controls.Primitives.ScrollBarVisibility.Disabled,
			VerticalScrollBarVisibility = Avalonia.Controls.Primitives.ScrollBarVisibility.Auto,
			Margin = new Thickness(36, 30, 36, 8)
		};
		Grid.SetRow(scroll, 0);

		// 底部动作区（逐个 Margin 控距，不依赖 WrapPanel 的间距属性）
		WrapPanel buttons = new WrapPanel { Orientation = Orientation.Horizontal };
		Button primary = MakeButton("打开官方下载页", true);
		primary.Click += OnOpenDownloadPage;
		Button copy = MakeButton("复制修复命令", false);
		copy.Click += OnCopyRepairCommand;
		Button logs = MakeButton("打开日志目录", false);
		logs.Click += OnOpenLogDirectory;
		Button retry = MakeButton("重试启动", false);
		retry.Click += OnRetry;
		Button exit = MakeButton("退出", false);
		exit.Click += (_, _) => Close();
		buttons.Children.Add(primary);
		buttons.Children.Add(copy);
		buttons.Children.Add(logs);
		if (model.CanRetry) buttons.Children.Add(retry);
		buttons.Children.Add(exit);

		StackPanel footer = new StackPanel { Spacing = 8, Margin = new Thickness(36, 6, 36, 24) };
		footer.Children.Add(buttons);
		footer.Children.Add(_statusText);
		footer.Children.Add(new TextBlock
		{
			Text = "本窗口不会自动下载、安装或上报任何内容。你的实例、存档与设置保持不变。",
			FontSize = 12,
			Foreground = MutedText,
			TextWrapping = TextWrapping.Wrap
		});
		Grid.SetRow(footer, 1);

		Grid root = new Grid
		{
			RowDefinitions = new RowDefinitions("*, Auto")
		};
		root.Children.Add(scroll);
		root.Children.Add(footer);
		Content = root;
	}

	/// <summary>重试但仍未检测到 Runtime 时更新提示文案（不关闭、不清空模型）。</summary>
	public void ShowStillMissing(string message)
	{
		_statusText.Text = message ?? string.Empty;
	}

	private static TextBlock Caption(string text) => new TextBlock
	{
		Text = text,
		FontSize = 12,
		FontWeight = FontWeight.SemiBold,
		Foreground = SecondaryText
	};

	private static Button MakeButton(string text, bool accent)
	{
		return new Button
		{
			Content = text,
			Padding = new Thickness(14, 9),
			FontSize = 13,
			FontWeight = accent ? FontWeight.SemiBold : FontWeight.Medium,
			Background = accent ? AccentBrush : ButtonBrush,
			Foreground = accent ? AccentInk : ButtonText,
			BorderBrush = accent ? AccentBrush : BorderBrushColor,
			BorderThickness = new Thickness(1),
			Margin = new Thickness(0, 0, 8, 8),
			Cursor = new Avalonia.Input.Cursor(Avalonia.Input.StandardCursorType.Hand)
		};
	}

	private void OnOpenDownloadPage(object? sender, RoutedEventArgs e)
	{
		if (OpenExternalUrl(Model.DownloadUrl))
		{
			_statusText.Text = "已在默认浏览器打开 WebView2 官方页面；安装完成后点击「重试启动」。";
		}
		else
		{
			_statusText.Text = "无法自动打开浏览器，请手动访问：" + Model.DownloadUrl;
		}
	}

	private async void OnCopyRepairCommand(object? sender, RoutedEventArgs e)
	{
		try
		{
			IClipboard? clipboard = TopLevel.GetTopLevel(this)?.Clipboard;
			if (clipboard == null)
			{
				_statusText.Text = "当前环境无法访问剪贴板；请手动选择上方命令复制。";
				return;
			}
			await clipboard.SetTextAsync(Model.RepairCommand);
			_statusText.Text = "已复制修复命令到剪贴板。";
		}
		catch (Exception ex)
		{
			_statusText.Text = "复制失败：" + WebView2FallbackPolicy.RedactException(ex.Message);
		}
	}

	private void OnOpenLogDirectory(object? sender, RoutedEventArgs e)
	{
		try
		{
			if (!string.IsNullOrWhiteSpace(Model.LogDirectory) && Directory.Exists(Model.LogDirectory))
			{
				Process.Start(new ProcessStartInfo("explorer.exe", "\"" + Model.LogDirectory + "\"")
				{
					UseShellExecute = true
				});
				_statusText.Text = "已打开日志目录：" + Model.LogDirectory;
			}
			else
			{
				_statusText.Text = "日志目录尚未创建：" + Model.LogDirectory;
			}
		}
		catch (Exception ex)
		{
			_statusText.Text = "无法打开日志目录：" + WebView2FallbackPolicy.RedactException(ex.Message);
		}
	}

	private void OnRetry(object? sender, RoutedEventArgs e)
	{
		_statusText.Text = "正在重新检测 WebView2 Runtime…";
		try
		{
			RetryRequested?.Invoke();
		}
		catch (Exception ex)
		{
			LauncherLog.Warn("[webview-fallback] 重试启动失败：" + ex.Message);
			_statusText.Text = "重试失败：" + WebView2FallbackPolicy.RedactException(ex.Message);
		}
	}

	/// <summary>只允许 https 外链（固定官方地址），避免把任意字符串交给 ShellExecute。</summary>
	public static bool OpenExternalUrl(string url)
	{
		if (!Uri.TryCreate(url, UriKind.Absolute, out Uri? uri) || uri.Scheme != Uri.UriSchemeHttps) return false;
		try
		{
			Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
			return true;
		}
		catch
		{
			return false;
		}
	}
}
