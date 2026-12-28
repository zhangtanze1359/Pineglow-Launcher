using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;

namespace Pineglow.Launcher.Services;

/// <summary>
/// OPEN-14（A 方案）：目录包（解压即用 zip）的落地与替换。
///
/// <para>
/// 单文件时代更新 = 「等旧进程退出 → 备份 exe → 覆盖 exe → fc 逐字节校验」。
/// 目录包不可能这么换：包里是 495 个文件（含 WinAppSDK 原生库），替换单位必须是**整个目录**。
/// 所以这里的做法是：安全解压到 `updates/&lt;version&gt;/staging`，再生成一个换目录脚本 ——
/// 等进程退出 → 旧目录整体改名成 backup → staging 改名成安装目录 → 校验主 exe 存在 →
/// 重启；任一步失败都把 backup 改回去，保证「异常时仍有可运行旧版本」。
/// </para>
///
/// <para>
/// 解压是**不可信输入**：zip 里可以写 <c>../../x</c>、绝对路径、盘符、符号链接。
/// 这些一律拒绝（<see cref="IsSafeEntryName"/>），并在写盘前用目标全路径二次校验。
/// </para>
/// </summary>
public static class UpdatePackageService
{
	/// <summary>解压条目上限。实测目录包 495 条；给足余量但拒绝无界包。</summary>
	internal const int MaxEntries = 4000;

	/// <summary>解压总字节上限（2 GiB）。实测目录包展开 199,192,207 B。</summary>
	internal const long MaxTotalBytes = 2L * 1024 * 1024 * 1024;

	/// <summary>条目路径最大层级。目录包最多两层（语言资源目录）。</summary>
	internal const int MaxPathDepth = 8;

	/// <summary>
	/// 目录改名遇到占用时的重试次数（每次间隔 1 秒）。
	///
	/// <para>
	/// 2026-12-28 端到端实测：WinUI 应用退出后仍有 ~12 个 <c>msedgewebview2</c> 子进程短暂存活，
	/// 它们持有安装目录内的文件句柄，导致 <c>move "%INSTALL%"</c> 连续失败并写出 <c>replace_failed</c>；
	/// 稍后手动 rename 又成功，说明是**瞬时占用**。原来 10 次（约 10 秒）等不到它们退干净，
	/// 因此放宽到 120 次（约 2 分钟）—— 仍是有界等待，超限照旧 fail-closed 回滚。
	/// </para>
	/// </summary>
	internal const int MaxMoveRetries = 120;

	/// <summary>等待旧进程退出的上界（每次间隔 1 秒）。</summary>
	internal const int MaxRunningProcessWaitIterations = 30;

	/// <summary>解压结果：staging 目录、文件清单、主可执行文件名。</summary>
	public sealed record ExtractionResult(string StagingDirectory, IReadOnlyList<string> Files, string MainExecutable);

	/// <summary>
	/// 条目路径是否安全。规则与理由：
	/// <list type="bullet">
	/// <item>空名 / 全是分隔符 → 拒（无意义且会让解压路径退化成根）；</item>
	/// <item>绝对路径、以分隔符开头 → 拒（解压到盘根）；</item>
	/// <item>含盘符（<c>C:</c>）或任意段含冒号 → 拒（<c>C:foo</c> 这类相对盘符路径能跳出 staging）；</item>
	/// <item>任意段等于 <c>..</c> → 拒（经典穿越）；</item>
	/// <item>层级超过 <see cref="MaxPathDepth"/> → 拒（异常深路径）。</item>
	/// </list>
	/// </summary>
	internal static bool IsSafeEntryName(string? entryName, out string reason)
	{
		reason = string.Empty;
		if (string.IsNullOrWhiteSpace(entryName))
		{
			reason = "条目名为空";
			return false;
		}

		string name = entryName.Replace('\\', '/');
		if (name.StartsWith("/", StringComparison.Ordinal))
		{
			reason = "绝对路径";
			return false;
		}
		if (name.Length >= 2 && char.IsLetter(name[0]) && name[1] == ':')
		{
			reason = "含盘符";
			return false;
		}
		if (name.Contains(':', StringComparison.Ordinal))
		{
			reason = "含冒号（备用数据流/盘符相对路径）";
			return false;
		}

		// 先按段规范化（丢掉 `.` 段），再判断是否为空 —— 这样 `./` 才被认成根目录标记，
		// 而不是「一个名叫 . 的目录」。
		string[] segments = name
			.Split('/', StringSplitOptions.RemoveEmptyEntries)
			.Where(s => s != ".")
			.ToArray();
		if (segments.Length == 0)
		{
			// "./" 这类**根目录标记**：真实工具（bsdtar `tar -a`、部分 zip 器）会写出这种条目。
			// 它不是威胁，解压时跳过即可；只有真正的越界形态才拒绝。
			reason = "根目录标记（解压时跳过）";
			return true;
		}
		if (segments.Length > MaxPathDepth)
		{
			reason = $"层级过深（{segments.Length} > {MaxPathDepth}）";
			return false;
		}
		foreach (string segment in segments)
		{
			if (segment == "..")
			{
				reason = "含 .. 段";
				return false;
			}
		}

		return true;
	}

	/// <summary>
	/// 把条目名规范成相对路径：丢掉 <c>.</c> 段、统一成 <c>/</c>。
	/// 返回空串表示「根目录标记」（如 <c>./</c>），调用方应直接跳过而不是当成文件解压。
	/// </summary>
	internal static string NormalizeEntryName(string entryName)
	{
		string[] segments = entryName.Replace('\\', '/').Split('/', StringSplitOptions.RemoveEmptyEntries);
		return string.Join('/', segments.Where(s => s != "."));
	}

	/// <summary>条目是否为符号链接（Unix 模式高位 0xA000）。符号链接能把后续写入重定向到包外。</summary>
	private static bool IsSymlink(ZipArchiveEntry entry)
	{
		int mode = (entry.ExternalAttributes >> 16) & 0xFFFF;
		return mode != 0 && (mode & 0xF000) == 0xA000;
	}

	/// <summary>
	/// 安全解压到 <paramref name="stagingRoot"/>（会先清空该目录）。
	/// 失败（越界条目 / 超限 / 无主可执行文件）一律抛出，不留下半成品 staging。
	/// </summary>
	public static ExtractionResult Extract(string zipPath, string stagingRoot)
	{
		if (string.IsNullOrWhiteSpace(zipPath)) throw new ArgumentException("zip 路径为空", nameof(zipPath));
		if (!File.Exists(zipPath)) throw new FileNotFoundException("找不到目录包", zipPath);
		if (string.IsNullOrWhiteSpace(stagingRoot)) throw new ArgumentException("staging 路径为空", nameof(stagingRoot));

		string rootFull = Path.GetFullPath(stagingRoot);
		if (Directory.Exists(rootFull)) Directory.Delete(rootFull, recursive: true);
		Directory.CreateDirectory(rootFull);

		var files = new List<string>();
		long totalBytes = 0;

		try
		{
			using ZipArchive archive = ZipFile.OpenRead(zipPath);
			if (archive.Entries.Count > MaxEntries)
			{
				throw new InvalidDataException($"目录包条目过多（{archive.Entries.Count} > {MaxEntries}），已拒绝解压。");
			}

			foreach (ZipArchiveEntry entry in archive.Entries)
			{
				string rawName = entry.FullName;
				if (!IsSafeEntryName(rawName, out string reason))
				{
					throw new InvalidDataException($"目录包含不安全条目「{rawName}」（{reason}），已拒绝解压。");
				}
				if (IsSymlink(entry))
				{
					throw new InvalidDataException($"目录包含符号链接条目「{rawName}」，已拒绝解压。");
				}

				// 根目录标记（"./"）：跳过。
				string normalized = NormalizeEntryName(rawName);
				if (normalized.Length == 0)
				{
					continue;
				}

				// 目录条目（以分隔符结尾、Size 为 0）：只建目录。
				if (rawName.EndsWith("/", StringComparison.Ordinal) || rawName.EndsWith("\\", StringComparison.Ordinal))
				{
					string dirPath = Path.GetFullPath(Path.Combine(rootFull, normalized.Replace('/', Path.DirectorySeparatorChar)));
					EnsureInsideRoot(rootFull, dirPath, rawName);
					Directory.CreateDirectory(dirPath);
					continue;
				}

				string targetPath = Path.GetFullPath(Path.Combine(rootFull, normalized.Replace('/', Path.DirectorySeparatorChar)));
				EnsureInsideRoot(rootFull, targetPath, rawName);

				totalBytes += entry.Length;
				if (totalBytes > MaxTotalBytes)
				{
					throw new InvalidDataException($"目录包解压后超过上限（{totalBytes} > {MaxTotalBytes} 字节），已中止。");
				}

				Directory.CreateDirectory(Path.GetDirectoryName(targetPath)!);
				entry.ExtractToFile(targetPath, overwrite: true);
				// 文件清单按**规范化后**的相对路径记录（主 exe 解析按根级命名比较，不能带 ./
				files.Add(normalized);
			}
		}
		catch
		{
			// 失败不留半成品：staging 会被换目录脚本整体搬走，残留会被当成合法目录。
			try { if (Directory.Exists(rootFull)) Directory.Delete(rootFull, recursive: true); } catch { }
			throw;
		}

		// 主可执行文件解析也可能失败（没有 exe / 有多个 exe）。这一步必须在同一套清理语义下：
		// 否则 staging 会留在磁盘上，被换目录脚本当成合法新版本搬进安装目录（用例抓到的真实缺陷）。
		string mainExe;
		try
		{
			mainExe = ResolveMainExecutable(rootFull, files);
		}
		catch
		{
			try { if (Directory.Exists(rootFull)) Directory.Delete(rootFull, recursive: true); } catch { }
			throw;
		}
		return new ExtractionResult(rootFull, files, mainExe);
	}

	/// <summary>写盘前的二次防线：拼接后的全路径必须仍在 staging 根下。</summary>
	private static void EnsureInsideRoot(string rootFull, string targetPath, string rawName)
	{
		string prefix = rootFull.EndsWith(Path.DirectorySeparatorChar)
			? rootFull
			: rootFull + Path.DirectorySeparatorChar;
		if (!targetPath.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
		{
			throw new InvalidDataException($"目录包条目「{rawName}」解析后落在 staging 之外，已拒绝解压。");
		}
	}

	/// <summary>
	/// 主可执行文件：优先 <c>PineglowLauncher.WinUI.exe</c>；否则要求根目录恰好一个 exe。
	/// 多个候选时宁可失败，也不猜「哪个才是启动器」。
	/// </summary>
	private static string ResolveMainExecutable(string rootFull, IReadOnlyList<string> files)
	{
		const string preferred = "PineglowLauncher.WinUI.exe";
		if (files.Any(f => string.Equals(f, preferred, StringComparison.OrdinalIgnoreCase)))
		{
			return preferred;
		}

		var rootExes = files
			.Where(f => !f.Contains('/', StringComparison.Ordinal) && f.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
			.ToList();
		if (rootExes.Count == 1) return rootExes[0];
		if (rootExes.Count == 0)
		{
			throw new InvalidDataException("目录包根目录没有可执行文件，无法确定启动项。");
		}
		throw new InvalidDataException("目录包根目录有多个可执行文件（" + string.Join(", ", rootExes) + "），拒绝猜测启动项。");
	}

	/// <summary>
	/// 生成「换目录」替换脚本（Windows .bat）。
	///
	/// <para>
	/// 与单文件版 <c>UpdateService.BuildApplyScript</c> 的三处实测教训保持一致：
	/// ① 等锁不依赖控制台（用 ping 回环，不用 <c>timeout</c>）；
	/// ② 系统命令一律写绝对路径（PATH 被 Git 的 <c>usr\bin</c> 抢先时会命中 GNU 工具）；
	/// ③ <c>tasklist</c> 用 <c>/FO CSV /NH</c>（默认表格会把镜像名截断到 25 字符）。
	/// </para>
	///
	/// <para>
	/// 失败语义写进 <c>state.json</c>：<c>applied</c>；<c>replace_failed</c>（旧目录改名失败，
	/// 旧目录仍在原位、新目录已清掉）；<c>verify_failed</c>（新目录里没有主 exe，已把 backup 改回）。
	/// </para>
	/// </summary>
	public static string BuildSwapScript(
		string installDir,
		string stagingDir,
		string backupDir,
		string statePath,
		string version,
		string mainExecutable,
		string restartCommand)
	{
		if (string.IsNullOrWhiteSpace(installDir)) throw new ArgumentException("installDir 为空", nameof(installDir));
		if (string.IsNullOrWhiteSpace(stagingDir)) throw new ArgumentException("stagingDir 为空", nameof(stagingDir));
		if (string.IsNullOrWhiteSpace(backupDir)) throw new ArgumentException("backupDir 为空", nameof(backupDir));
		if (string.IsNullOrWhiteSpace(mainExecutable)) throw new ArgumentException("mainExecutable 为空", nameof(mainExecutable));

		string exeName = Path.GetFileName(mainExecutable);
		string sys = "%SystemRoot%\\System32";

		return "@echo off\r\n"
			+ "chcp 65001 >nul\r\n"
			+ "set \"INSTALL=" + installDir + "\"\r\n"
			+ "set \"NEW=" + stagingDir + "\"\r\n"
			+ "set \"BACKUP=" + backupDir + "\"\r\n"
			+ "set \"STATE=" + statePath + "\"\r\n"
			+ "set \"EXE=" + exeName + "\"\r\n"
			+ "set /a WAITS=0\r\n"
			+ "set /a MOVES=0\r\n"
			+ ":wait\r\n"
			+ "\"" + sys + "\\tasklist.exe\" /FO CSV /NH /FI \"IMAGENAME eq " + exeName + "\" 2>nul | \"" + sys + "\\find.exe\" /I \"" + exeName + "\" >nul\r\n"
			+ "if not %errorlevel%==0 goto ready\r\n"
			+ "set /a WAITS+=1\r\n"
			+ "if %WAITS% GTR " + MaxRunningProcessWaitIterations.ToString(CultureInfo.InvariantCulture) + " goto ready\r\n"
			+ "\"" + sys + "\\ping.exe\" -n 2 127.0.0.1 >nul\r\n"
			+ "goto wait\r\n"
			+ ":ready\r\n"
			// 旧备份先清掉：move 到已存在的目录会失败，留下上次的 .backup 会让本轮必然 replace_failed。
			// `rmdir` 是 cmd **内建命令**，磁盘上不存在 System32\rmdir.exe —— 2026-12-28 真机实测：
			// 写成绝对路径会得到「is not recognized」，清陈旧 backup 与回滚删除都会失败。
			// 内建命令只能通过 cmd /c 调用，所以这里保留绝对 cmd.exe + 命令名。
			+ "if exist \"%BACKUP%\" \"" + sys + "\\cmd.exe\" /c rmdir /s /q \"%BACKUP%\"\r\n"
			+ ":retry_move\r\n"
			+ "if not exist \"%INSTALL%\" goto swap\r\n"
			+ "\"" + sys + "\\cmd.exe\" /c move \"%INSTALL%\" \"%BACKUP%\" >nul 2>&1\r\n"
			+ "if not exist \"%INSTALL%\" goto swap\r\n"
			// 改名会失败的最常见原因不是"句柄短暂占用"，而是**有进程把安装目录当 cwd**：
			// 用户从资源管理器双击启动时，启动器与其子进程（WebView2）的 cwd 就是这个目录，
			// 而 Windows 禁止 rename 任何进程的 cwd（2026-12-28 单独验证过）。
			// 所以这里有界重试后不再判死，转入 :copy_mode 逐文件覆盖 —— 那个路径不需要改名。
			+ "set /a MOVES+=1\r\n"
			+ "if %MOVES% GTR " + MaxMoveRetries.ToString(CultureInfo.InvariantCulture) + " goto copy_mode\r\n"
			+ "\"" + sys + "\\ping.exe\" -n 2 127.0.0.1 >nul\r\n"
			+ "goto retry_move\r\n"
			+ ":swap\r\n"
			+ "\"" + sys + "\\cmd.exe\" /c move \"%NEW%\" \"%INSTALL%\" >nul 2>&1\r\n"
			+ "if exist \"%INSTALL%\\%EXE%\" goto applied\r\n"
			+ "goto verify_failed\r\n"
			// 兜底：目录不能改名时，用 xcopy 覆盖到原目录（不动目录本身，cwd 锁不影响写文件）。
			// 不做删除：用户数据（data/）必须保留；包内未包含的旧文件会留下，由版本号与文件校验兜住。
			+ ":copy_mode\r\n"
			+ "\"" + sys + "\\xcopy.exe\" /E /Y /I \"%NEW%\\*\" \"%INSTALL%\\\" >nul\r\n"
			+ "if not exist \"%INSTALL%\\%EXE%\" goto copy_failed\r\n"
			+ "echo {\"result\":\"applied_copy\",\"version\":\"" + version + "\"} > \"%STATE%\"\r\n"
			+ restartCommand + "\r\n"
			+ "goto :eof\r\n"
			+ ":copy_failed\r\n"
			+ "if exist \"%NEW%\" \"" + sys + "\\cmd.exe\" /c rmdir /s /q \"%NEW%\"\r\n"
			+ "echo {\"result\":\"replace_failed\",\"version\":\"" + version + "\"} > \"%STATE%\"\r\n"
			+ "goto :eof\r\n"
			+ ":applied\r\n"
			+ "echo {\"result\":\"applied\",\"version\":\"" + version + "\"} > \"%STATE%\"\r\n"
			+ restartCommand + "\r\n"
			+ "goto :eof\r\n"
			+ ":replace_failed\r\n"
			// 旧目录还在原位（改名失败），不需要回滚，只要把新目录清掉。
			+ "if exist \"%NEW%\" \"" + sys + "\\cmd.exe\" /c rmdir /s /q \"%NEW%\"\r\n"
			+ "echo {\"result\":\"replace_failed\",\"version\":\"" + version + "\"} > \"%STATE%\"\r\n"
			+ "goto :eof\r\n"
			+ ":verify_failed\r\n"
			+ "if exist \"%INSTALL%\" \"" + sys + "\\cmd.exe\" /c rmdir /s /q \"%INSTALL%\"\r\n"
			+ "if exist \"%BACKUP%\" \"" + sys + "\\cmd.exe\" /c move \"%BACKUP%\" \"%INSTALL%\" >nul 2>&1\r\n"
			+ "echo {\"result\":\"verify_failed\",\"version\":\"" + version + "\"} > \"%STATE%\"\r\n"
			+ "goto :eof\r\n";
	}
}
