using System;
using System.IO;
using System.Linq;
using System.Xml.Linq;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// P0.5 拆库之后，版本号有两个来源：宿主 csproj 与服务层 Core csproj。
///
/// <para>
/// `LauncherService.LauncherVersion` 从**自身程序集**读版本；拆库后它读的是 Core 程序集，
/// 而 `check-release-consistency.cjs` 读的是宿主 csproj。两边一旦漂移，
/// 发布检查会认为版本"正确"，可运行的程序却报另一个版本 —— 所以这里直接钉死相等。
/// </para>
/// </summary>
public sealed class VersionConsistencyTests
{
	private static readonly string[] VersionElementNames = { "Version", "AssemblyVersion", "FileVersion" };

	private static string RepoRoot()
	{
		DirectoryInfo? dir = new DirectoryInfo(AppContext.BaseDirectory);
		while (dir != null && !File.Exists(Path.Combine(dir.FullName, "AGENTS.md")))
		{
			dir = dir.Parent;
		}
		Assert.NotNull(dir);
		return dir!.FullName;
	}

	private static XDocument LoadCsproj(string relativePath)
	{
		string path = Path.Combine(RepoRoot(), relativePath);
		Assert.True(File.Exists(path), "找不到工程文件：" + relativePath);
		return XDocument.Load(path);
	}

	private static string? ReadProperty(XDocument doc, string name)
	{
		return doc.Descendants(name).FirstOrDefault()?.Value?.Trim();
	}

	[Fact]
	public void HostAndCore_ShareTheSameVersion()
	{
		XDocument host = LoadCsproj(Path.Combine("dev", "PineglowLauncher", "Pineglow.Launcher.csproj"));
		XDocument core = LoadCsproj(Path.Combine("dev", "Pineglow.Launcher.Core", "Pineglow.Launcher.Core.csproj"));
		foreach (string name in VersionElementNames)
		{
			string? hostValue = ReadProperty(host, name);
			string? coreValue = ReadProperty(core, name);
			Assert.False(string.IsNullOrWhiteSpace(hostValue), "宿主 csproj 缺少 " + name);
			Assert.Equal(hostValue, coreValue);
		}
	}

	[Fact]
	public void RuntimeVersion_ComesFromCoreAssembly()
	{
		// 拆库后 LauncherService 住在 Core 程序集里：这里直接断言运行期读到的版本
		// 等于 Core 程序集版本，避免有人把版本又写回宿主而运行期读不到。
		var declared = typeof(Services.LauncherService).Assembly.GetName().Version;
		Assert.NotNull(declared);
		Assert.Equal("Pineglow.Launcher.Core", typeof(Services.LauncherService).Assembly.GetName().Name);
		XDocument core = LoadCsproj(Path.Combine("dev", "Pineglow.Launcher.Core", "Pineglow.Launcher.Core.csproj"));
		string expected = ReadProperty(core, "Version") + ".0";
		Assert.Equal(expected, declared!.ToString());
	}
}
