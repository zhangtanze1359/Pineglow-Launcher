using System;
using Pineglow.Launcher.Views.Shell;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>t90：WebView2 宿主硬化项必须全部设为 false；单项失败不阻断其它项。</summary>
public sealed class WebView2ShellHardeningTests
{
	[Fact]
	public void Apply_DisablesDefaultContextMenusAndBrowserAccelerators()
	{
		var target = new FakeSettings();
		WebView2ShellHardening.Apply(target);
		Assert.False(target.AreDefaultContextMenusEnabled);
		Assert.False(target.AreBrowserAcceleratorKeysEnabled);
		Assert.False(target.AreDevToolsEnabled);
		Assert.False(target.IsStatusBarEnabled);
		Assert.False(target.IsZoomControlEnabled);
	}

	[Fact]
	public void Apply_OneSetterThrows_StillAppliesRemainingSettings()
	{
		var target = new FakeSettings { FailOn = nameof(IWebView2SettingsTarget.AreBrowserAcceleratorKeysEnabled) };
		string? logged = null;
		WebView2ShellHardening.Apply(target, message => logged = message);
		Assert.False(target.AreDefaultContextMenusEnabled);
		Assert.False(target.AreDevToolsEnabled);
		Assert.False(target.IsStatusBarEnabled);
		Assert.False(target.IsZoomControlEnabled);
		Assert.NotNull(logged);
	}

	private sealed class FakeSettings : IWebView2SettingsTarget
	{
		public string? FailOn { get; init; }
		private bool Set(string name)
		{
			if (string.Equals(name, FailOn, StringComparison.Ordinal))
				throw new InvalidOperationException("模拟设置失败");
			return false;
		}

		private bool _defaultContext = true;
		private bool _accelerators = true;
		private bool _devTools = true;
		private bool _statusBar = true;
		private bool _zoom = true;

		public bool AreDefaultContextMenusEnabled
		{
			get => _defaultContext;
			set { _defaultContext = Set(nameof(AreDefaultContextMenusEnabled)); }
		}

		public bool AreBrowserAcceleratorKeysEnabled
		{
			get => _accelerators;
			set { _accelerators = Set(nameof(AreBrowserAcceleratorKeysEnabled)); }
		}

		public bool AreDevToolsEnabled
		{
			get => _devTools;
			set { _devTools = Set(nameof(AreDevToolsEnabled)); }
		}

		public bool IsStatusBarEnabled
		{
			get => _statusBar;
			set { _statusBar = Set(nameof(IsStatusBarEnabled)); }
		}

		public bool IsZoomControlEnabled
		{
			get => _zoom;
			set { _zoom = Set(nameof(IsZoomControlEnabled)); }
		}
	}
}
