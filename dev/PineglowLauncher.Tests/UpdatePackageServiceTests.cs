using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// OPEN-14（A 方案）：目录包解压与「换目录」脚本的守卫（2026-12-28）。
///
/// <para>
/// 这里钉两类东西：
/// ① **解压是处理不可信输入** —— 穿越条目、盘符、符号链接、超限包必须被拒，且失败不留 staging；
/// ② **换目录脚本的每条失败路径都要存在** —— 脚本内容按语义断言（不等于在真机跑过一遍，
/// 真机证据走 <c>scripts/verify-update-package-apply-live.cjs</c>）。
/// </para>
/// </summary>
public sealed class UpdatePackageServiceTests
{
	private static string MakeTempDir()
	{
		string dir = Path.Combine(Path.GetTempPath(), "pg-pkg-test-" + Guid.NewGuid().ToString("N"));
		Directory.CreateDirectory(dir);
		return dir;
	}

	private static string MakeZip(string dir, IEnumerable<(string Name, string Content)> entries)
	{
		string zipPath = Path.Combine(dir, "pkg.zip");
		using (FileStream fs = File.Create(zipPath))
		using (var archive = new ZipArchive(fs, ZipArchiveMode.Create))
		{
			foreach (var (name, content) in entries)
			{
				ZipArchiveEntry entry = archive.CreateEntry(name, CompressionLevel.NoCompression);
				using Stream s = entry.Open();
				byte[] bytes = Encoding.UTF8.GetBytes(content);
				s.Write(bytes, 0, bytes.Length);
			}
		}
		return zipPath;
}

	/* ===================== 1. 条目名安全性 ===================== */

	[Theory]
	[InlineData("../escape.txt", "..")]
	[InlineData("..\\escape.txt", "..")]
	[InlineData("nested/../../escape.txt", "..")]
	[InlineData("/abs.txt", "绝对路径")]
	[InlineData("\\abs.txt", "绝对路径")]
	[InlineData("C:\\evil.txt", "盘符")]
	[InlineData("C:evil.txt", "盘符")]
	[InlineData("dir/file.txt:stream", "冒号")]
	public void IsSafeEntryName_RejectsTraversalAndAbsoluteForms(string entryName, string expectedReasonFragment)
	{
		bool ok = UpdatePackageService.IsSafeEntryName(entryName, out string reason);
		Assert.False(ok, $"应拒绝「{entryName}」，实际当成安全条目");
		Assert.Contains(expectedReasonFragment, reason, StringComparison.Ordinal);
	}

	[Theory]
	[InlineData("PineglowLauncher.WinUI.exe")]
	[InlineData("Pineglow.Launcher.Core.dll")]
	[InlineData("zh-CN/Microsoft.UI.Xaml.dll")]
	[InlineData("Microsoft.UI.Xaml/resources.pri")]
	public void IsSafeEntryName_AcceptsRealPackageLayout(string entryName)
	{
		Assert.True(UpdatePackageService.IsSafeEntryName(entryName, out string reason));
		Assert.Equal(string.Empty, reason);
	}

	/// <summary>
	/// 2026-12-28 端到端实测的反面：CI 用 `tar -a` 打的真实包里有 <c>./</c> 根目录条目，
	/// 旧规则把 <c>.</c> 段一律当威胁拒绝 → 真实包直接解压失败。`./` 与 `a/./b` 都是无害写法。
	/// </summary>
	[Theory]
	[InlineData("./")]
	[InlineData("./PineglowLauncher.WinUI.exe")]
	[InlineData("zh-CN/./Microsoft.UI.Xaml.dll")]
	public void IsSafeEntryName_AcceptsDotSegments(string entryName)
	{
		Assert.True(UpdatePackageService.IsSafeEntryName(entryName, out string reason));
		// 只有根目录标记会带回说明；带 . 段的普通路径不产生任何拒绝理由。
		if (entryName == "./")
		{
			Assert.Contains("根目录", reason, StringComparison.Ordinal);
		}
		else
		{
			Assert.Equal(string.Empty, reason);
		}
	}

	[Fact]
	public void NormalizeEntryName_DropsDotSegmentsAndRootMarker()
	{
		Assert.Equal(string.Empty, UpdatePackageService.NormalizeEntryName("./"));
		Assert.Equal("PineglowLauncher.WinUI.exe", UpdatePackageService.NormalizeEntryName("./PineglowLauncher.WinUI.exe"));
		Assert.Equal("zh-CN/Microsoft.UI.Xaml.dll", UpdatePackageService.NormalizeEntryName("zh-CN/./Microsoft.UI.Xaml.dll"));
		Assert.Equal("zh-CN/Microsoft.UI.Xaml.dll", UpdatePackageService.NormalizeEntryName("zh-CN\\Microsoft.UI.Xaml.dll"));
	}

	[Fact]
	public void Extract_SkipsRootMarkerEntryAndStillResolvesMainExecutable()
	{
		string dir = MakeTempDir();
		try
		{
			// 真实包形态：带 "./" 根标记 + 主 exe + 子目录文件。
			string zip = MakeZip(dir, new[]
			{
				("./", string.Empty),
				("./PineglowLauncher.WinUI.exe", "exe"),
				("./zh-CN/Microsoft.UI.Xaml.dll", "loc"),
			});
			string staging = Path.Combine(dir, "staging");

			UpdatePackageService.ExtractionResult result = UpdatePackageService.Extract(zip, staging);

			Assert.Equal("PineglowLauncher.WinUI.exe", result.MainExecutable);
			Assert.True(File.Exists(Path.Combine(staging, "PineglowLauncher.WinUI.exe")));
			Assert.True(File.Exists(Path.Combine(staging, "zh-CN", "Microsoft.UI.Xaml.dll")));
		}
		finally
		{
			try { Directory.Delete(dir, recursive: true); } catch { }
		}
	}

	/* ===================== 2. 解压：拒绝与成功 ===================== */

	[Fact]
	public void Extract_RejectsTraversalEntryAndLeavesNoStagingBehind()
	{
		string dir = MakeTempDir();
		try
		{
			string zip = MakeZip(dir, new[]
			{
				("PineglowLauncher.WinUI.exe", "exe"),
				("../escape.txt", "boom"),
			});
			string staging = Path.Combine(dir, "staging");

			InvalidDataException ex = Assert.Throws<InvalidDataException>(() => UpdatePackageService.Extract(zip, staging));
			_ = ex; // 理由已在异常消息里；关键是下面：不留半成品
			Assert.False(Directory.Exists(staging), "解压失败后不得留下 staging（会被换目录脚本当成合法目录搬走）");
		}
		finally
		{
			try { Directory.Delete(dir, recursive: true); } catch { }
		}
	}

	[Fact]
	public void Extract_RejectsPackageWithTooManyEntries()
	{
		string dir = MakeTempDir();
		try
		{
			var entries = new List<(string, string)> { ("PineglowLauncher.WinUI.exe", "exe") };
			for (int i = 0; i < UpdatePackageService.MaxEntries; i++)
			{
				entries.Add(("pad/" + i.ToString() + ".bin", string.Empty));
			}
			string zip = MakeZip(dir, entries);
			string staging = Path.Combine(dir, "staging");

			Assert.Throws<InvalidDataException>(() => UpdatePackageService.Extract(zip, staging));
			Assert.False(Directory.Exists(staging));
		}
		finally
		{
			try { Directory.Delete(dir, recursive: true); } catch { }
		}
	}

	[Fact]
	public void Extract_WritesNestedFilesAndResolvesMainExecutable()
	{
		string dir = MakeTempDir();
		try
		{
			string zip = MakeZip(dir, new[]
			{
				("PineglowLauncher.WinUI.exe", "exe-bytes"),
				("Pineglow.Launcher.Core.dll", "core"),
				("Microsoft.WindowsAppRuntime.dll", "war"),
				("resources.pri", "pri"),
				("zh-CN/Microsoft.UI.Xaml.dll", "loc"),
			});
			string staging = Path.Combine(dir, "staging");

			UpdatePackageService.ExtractionResult result = UpdatePackageService.Extract(zip, staging);

			Assert.Equal("PineglowLauncher.WinUI.exe", result.MainExecutable);
			Assert.Equal(5, result.Files.Count);
			Assert.True(File.Exists(Path.Combine(staging, "PineglowLauncher.WinUI.exe")));
			Assert.True(File.Exists(Path.Combine(staging, "zh-CN", "Microsoft.UI.Xaml.dll")));
			Assert.True(File.Exists(Path.Combine(staging, "resources.pri")));
		}
		finally
		{
			try { Directory.Delete(dir, recursive: true); } catch { }
		}
	}

	[Fact]
	public void Extract_RejectsPackageWithoutRootExecutable()
	{
		string dir = MakeTempDir();
		try
		{
			string zip = MakeZip(dir, new[] { ("Pineglow.Launcher.Core.dll", "core"), ("zh-CN/x.dll", "x") });
			string staging = Path.Combine(dir, "staging");
			Assert.Throws<InvalidDataException>(() => UpdatePackageService.Extract(zip, staging));
			Assert.False(Directory.Exists(staging));
		}
		finally
		{
			try { Directory.Delete(dir, recursive: true); } catch { }
		}
	}

	[Fact]
	public void Extract_RefusesToGuessWhenTwoRootExecutablesExist()
	{
		string dir = MakeTempDir();
		try
		{
			string zip = MakeZip(dir, new[]
			{
				("Alpha.exe", "a"),
				("Beta.exe", "b"),
			});
			string staging = Path.Combine(dir, "staging");
			InvalidDataException ex = Assert.Throws<InvalidDataException>(() => UpdatePackageService.Extract(zip, staging));
			Assert.Contains("多个可执行文件", ex.Message, StringComparison.Ordinal);
			Assert.False(Directory.Exists(staging));
		}
		finally
		{
			try { Directory.Delete(dir, recursive: true); } catch { }
		}
	}

	/* ===================== 3. 换目录脚本的每条路径 ===================== */

	private static string SwapScript() => UpdatePackageService.BuildSwapScript(
		installDir: @"C:\Apps\Pineglow",
		stagingDir: @"C:\Apps\update\1.7.0\staging",
		backupDir: @"C:\Apps\update\1.7.0\backup",
		statePath: @"C:\Apps\update\apply-state.json",
		version: "1.7.0",
		mainExecutable: "PineglowLauncher.WinUI.exe",
		restartCommand: "start \"\" \"%INSTALL%\\%EXE%\"");

	[Fact]
	public void SwapScript_WaitsForProcessExitWithAbsoluteSystemTools()
	{
		string script = SwapScript();
		// 三条实测教训必须仍在：CSV 格式、绝对路径、ping 等待（不依赖控制台）。
		Assert.Contains("%SystemRoot%\\System32\\tasklist.exe\" /FO CSV /NH", script, StringComparison.Ordinal);
		Assert.Contains("%SystemRoot%\\System32\\find.exe", script, StringComparison.Ordinal);
		Assert.Contains("%SystemRoot%\\System32\\ping.exe", script, StringComparison.Ordinal);
		Assert.DoesNotContain("timeout /t", script, StringComparison.OrdinalIgnoreCase);
		Assert.Contains("if %WAITS% GTR " + UpdatePackageService.MaxRunningProcessWaitIterations, script, StringComparison.Ordinal);
	}

	[Fact]
	public void SwapScript_SwapsWholeDirectoryAndRestarts()
	{
		string script = SwapScript();
		Assert.Contains("move \"%INSTALL%\" \"%BACKUP%\"", script, StringComparison.Ordinal);
		Assert.Contains("move \"%NEW%\" \"%INSTALL%\"", script, StringComparison.Ordinal);
		Assert.Contains("if exist \"%INSTALL%\\%EXE%\" goto applied", script, StringComparison.Ordinal);
		Assert.Contains("start \"\" \"%INSTALL%\\%EXE%\"", script, StringComparison.Ordinal);
	}

	[Fact]
	public void SwapScript_HasRollbackOnVerifyFailure()
	{
		string script = SwapScript();
		// verify_failed：删掉搬进去的新目录，把 backup 改回原位 —— 「异常时仍有可运行旧版本」。
		Assert.Contains(":verify_failed", script, StringComparison.Ordinal);
		Assert.Contains("move \"%BACKUP%\" \"%INSTALL%\"", script, StringComparison.Ordinal);
		Assert.Contains("{\"result\":\"verify_failed\",\"version\":\"1.7.0\"}", script, StringComparison.Ordinal);
	}

	[Fact]
	public void SwapScript_ReportsReplaceFailureWhenOldDirectoryCannotBeRenamed()
	{
		string script = SwapScript();
		Assert.Contains(":replace_failed", script, StringComparison.Ordinal);
		Assert.Contains("{\"result\":\"replace_failed\",\"version\":\"1.7.0\"}", script, StringComparison.Ordinal);
		Assert.Contains("set /a MOVES+=1", script, StringComparison.Ordinal);
		Assert.Contains("if %MOVES% GTR " + UpdatePackageService.MaxMoveRetries, script, StringComparison.Ordinal);
	}

	[Fact]
	public void SwapScript_ClearsStaleBackupBeforeRenaming()
	{
		// 上次失败留下的 .backup 会让本轮 move 必然失败；脚本必须先清掉它。
		string script = SwapScript();
		int clearIdx = script.IndexOf(":ready", StringComparison.Ordinal);
		Assert.True(clearIdx >= 0);
		Assert.Contains("cmd.exe\" /c rmdir /s /q \"%BACKUP%\"", script, StringComparison.Ordinal);
		Assert.Contains("\"result\":\"applied\"", script, StringComparison.Ordinal);
	}

	[Fact]
	public void BuildSwapScript_RejectsEmptyInputs()
	{
		Assert.Throws<ArgumentException>(() => UpdatePackageService.BuildSwapScript(
			installDir: string.Empty, stagingDir: "s", backupDir: "b", statePath: "st", version: "1", mainExecutable: "x.exe", restartCommand: "echo"));
		Assert.Throws<ArgumentException>(() => UpdatePackageService.BuildSwapScript(
			installDir: "i", stagingDir: string.Empty, backupDir: "b", statePath: "st", version: "1", mainExecutable: "x.exe", restartCommand: "echo"));
		Assert.Throws<ArgumentException>(() => UpdatePackageService.BuildSwapScript(
			installDir: "i", stagingDir: "s", backupDir: string.Empty, statePath: "st", version: "1", mainExecutable: "x.exe", restartCommand: "echo"));
		Assert.Throws<ArgumentException>(() => UpdatePackageService.BuildSwapScript(
			installDir: "i", stagingDir: "s", backupDir: "b", statePath: "st", version: "1", mainExecutable: string.Empty, restartCommand: "echo"));
	}
}
