using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// OPEN-14（A 方案）：更新编排接线（2026-12-28）。
///
/// <para>
/// 要钉住的是**分派**本身：同一条 `/api/update` 链，遇到单文件走「换一个 exe」，遇到目录包走「换整个目录」。
/// 这一步不需要真进程 —— 启动器有测试缝（<see cref="UpdateService.ScriptLauncherForTest"/>），
/// 安装目录也有缝（<see cref="UpdateService.InstallDirectoryOverrideForTest"/>），因此可以在临时目录里
/// 断言「生成了哪一份脚本、脚本里有没有换目录/换文件的动作」，而不会碰到任何真实安装目录。
/// </para>
/// </summary>
public sealed class UpdatePackageApplyWiringTests
{
	private static string TempDir()
	{
		string d = Path.Combine(Path.GetTempPath(), "pg-wire-" + Guid.NewGuid().ToString("N"));
		Directory.CreateDirectory(d);
		return d;
	}

	private static string MakePackage(string dir, params (string Name, string Content)[] entries)
	{
		string zip = Path.Combine(dir, "pkg.zip");
		using (FileStream fs = File.Create(zip))
		using (var a = new ZipArchive(fs, ZipArchiveMode.Create))
		{
			foreach (var (name, content) in entries)
			{
				ZipArchiveEntry e = a.CreateEntry(name, CompressionLevel.NoCompression);
				using Stream s = e.Open();
				byte[] b = Encoding.UTF8.GetBytes(content);
				s.Write(b, 0, b.Length);
			}
		}
		return zip;
	}

	[Fact]
	public void IsPackageArtifact_OnlyTreatsZipAsPackage()
	{
		Assert.True(UpdateService.IsPackageArtifact(@"C:\updates\Pineglow-Launcher-1.7.0-win-x64-package.zip"));
		Assert.True(UpdateService.IsPackageArtifact(@"C:\updates\X.ZIP"));
		Assert.False(UpdateService.IsPackageArtifact(@"C:\updates\Pineglow-Launcher-win-x64-single-file.exe"));
		Assert.False(UpdateService.IsPackageArtifact(null));
	}

	[Fact]
	public void ApplyUpdate_WithPackage_WritesSwapScriptInsteadOfExeCopy()
	{
		string root = TempDir();
		string install = Path.Combine(root, "install");
		Directory.CreateDirectory(install);
		File.WriteAllText(Path.Combine(install, "PineglowLauncher.WinUI.exe"), "old");

		string installBefore = UpdateService.InstallDirectoryOverrideForTest;
		Action<string, string>? launcherBefore = UpdateService.ScriptLauncherForTest;
		var launched = new List<string>();
		try
		{
			string zip = MakePackage(root,
				("PineglowLauncher.WinUI.exe", "new-exe"),
				("Pineglow.Launcher.Core.dll", "core"));
			string updates = Path.Combine(root, "updates");
			Directory.CreateDirectory(updates);

			UpdateService.InstallDirectoryOverrideForTest = install;
			UpdateService.ScriptLauncherForTest = (scriptPath, ext) => launched.Add(scriptPath);

			UpdateService.ApplyUpdate(zip, ".bat", "1.7.0");

			Assert.Single(launched);
			string scriptPath = launched[0];
			Assert.True(File.Exists(scriptPath), "应写出替换脚本");
			Assert.Equal("apply-package.bat", Path.GetFileName(scriptPath));

			string script = File.ReadAllText(scriptPath);
			// 换目录语义：整体改名 + 新目录就位 + 主 exe 校验 + 重启。
			Assert.Contains("move \"%INSTALL%\" \"%BACKUP%\"", script, StringComparison.Ordinal);
			Assert.Contains("move \"%NEW%\" \"%INSTALL%\"", script, StringComparison.Ordinal);
			Assert.Contains("if exist \"%INSTALL%\\%EXE%\" goto applied", script, StringComparison.Ordinal);
			// 不得掺入单文件时代的 copy/fc 语义（那是另一条路）。
			Assert.DoesNotContain("copy /Y \"%NEW%\" \"%TARGET%\"", script, StringComparison.Ordinal);

			// 工作区必须在安装目录之外：否则换目录脚本会把自己搬走。
			Assert.False(scriptPath.StartsWith(install + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase),
				"替换脚本不得落在安装目录内：" + scriptPath);
			Assert.True(Directory.Exists(install + ".update"));
			// 真正搬动发生在脚本里；此刻安装目录必须原样还在（人工/自动都还能跑旧版）。
			Assert.True(File.Exists(Path.Combine(install, "PineglowLauncher.WinUI.exe")));
		}
		finally
		{
			UpdateService.InstallDirectoryOverrideForTest = installBefore;
			UpdateService.ScriptLauncherForTest = launcherBefore;
			try { Directory.Delete(root, recursive: true); } catch { }
		}
	}

	[Fact]
	public void ApplyUpdate_WithSingleFileExe_KeepsCopySemantics()
	{
		string root = TempDir();
		string install = Path.Combine(root, "install");
		Directory.CreateDirectory(install);
		File.WriteAllText(Path.Combine(install, "Pineglow.Launcher.exe"), "old");
		File.WriteAllText(Path.Combine(root, "Pineglow-Launcher-win-x64-single-file.exe"), "new");

		string installBefore = UpdateService.InstallDirectoryOverrideForTest;
		Action<string, string>? launcherBefore = UpdateService.ScriptLauncherForTest;
		var launched = new List<string>();
		try
		{
			UpdateService.InstallDirectoryOverrideForTest = install;
			UpdateService.ScriptLauncherForTest = (p, e) => launched.Add(p);

			UpdateService.ApplyUpdate(Path.Combine(root, "Pineglow-Launcher-win-x64-single-file.exe"), ".bat", "1.7.0");

			Assert.Single(launched);
			string script = File.ReadAllText(launched[0]);
			Assert.Contains("copy /Y \"%NEW%\" \"%TARGET%\"", script, StringComparison.Ordinal);
			Assert.DoesNotContain("move \"%NEW%\" \"%INSTALL%\"", script, StringComparison.Ordinal);
			// 单文件脚本仍落在包所在目录（既有行为未变）。
			Assert.Equal(root.TrimEnd(Path.DirectorySeparatorChar),
				Path.GetDirectoryName(launched[0])!.TrimEnd(Path.DirectorySeparatorChar), ignoreCase: true);
		}
		finally
		{
			UpdateService.InstallDirectoryOverrideForTest = installBefore;
			UpdateService.ScriptLauncherForTest = launcherBefore;
			try { Directory.Delete(root, recursive: true); } catch { }
		}
	}

	[Fact]
	public void ApplyUpdate_WithPackageMissingExecutable_ThrowsWithoutTouchingInstallDir()
	{
		string root = TempDir();
		string install = Path.Combine(root, "install");
		Directory.CreateDirectory(install);
		File.WriteAllText(Path.Combine(install, "PineglowLauncher.WinUI.exe"), "old");

		string installBefore = UpdateService.InstallDirectoryOverrideForTest;
		Action<string, string>? launcherBefore = UpdateService.ScriptLauncherForTest;
		int launches = 0;
		try
		{
			// 包里只有 dll，没有根目录 exe：解压阶段就必须拒（不能把空目录搬进安装位）。
			string zip = MakePackage(root, ("Pineglow.Launcher.Core.dll", "core"));
			UpdateService.InstallDirectoryOverrideForTest = install;
			UpdateService.ScriptLauncherForTest = (p, e) => launches++;

			Assert.Throws<InvalidDataException>(() => UpdateService.ApplyUpdate(zip, ".bat", "1.7.0"));
			Assert.Equal(0, launches);
			Assert.True(File.Exists(Path.Combine(install, "PineglowLauncher.WinUI.exe")), "安装目录必须原样保留");
		}
		finally
		{
			UpdateService.InstallDirectoryOverrideForTest = installBefore;
			UpdateService.ScriptLauncherForTest = launcherBefore;
			try { Directory.Delete(root, recursive: true); } catch { }
		}
	}

	[Fact]
	public void ManifestPrefersPackage_IsDrivenOnlyByPackageUrl()
	{
		// 分派判据是「清单里有没有 packageUrl」，与版本号/文件名无关。
		var withPackage = new UpdateManifest { Version = "1.7.0", PackageUrl = "https://cdn.example.com/p/pineglow-winui-1.7.0-win-x64.zip" };
		var legacy = new UpdateManifest { Version = "1.6.7", Url = "https://cdn.example.com/p/Pineglow.Launcher.exe" };
		var blank = new UpdateManifest { Version = "1.7.0", Url = legacy.Url, PackageUrl = "   " };

		Assert.True(UpdateService.ManifestPrefersPackage(withPackage), "有 packageUrl 时必须以目录包为先");
		Assert.False(UpdateService.ManifestPrefersPackage(legacy), "旧清单（无 packageUrl）必须继续走单文件");
		Assert.False(UpdateService.ManifestPrefersPackage(blank), "只有空格也算未声明，不得误判成目录包");
	}
}
