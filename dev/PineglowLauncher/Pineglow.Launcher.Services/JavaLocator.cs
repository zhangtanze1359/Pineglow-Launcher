using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

public static class JavaLocator
{
	public static async Task<JavaInfo?> ValidateAsync(string javaPath)
	{
		JavaInstallation javaInstallation = await ValidateInstallationAsync(javaPath);
		if (javaInstallation == null)
		{
			return null;
		}
		return new JavaInfo
		{
			Path = javaInstallation.JavaPath,
			VersionText = javaInstallation.VersionText,
			VersionMajor = javaInstallation.VersionMajor
		};
	}

	public static async Task<JavaInstallation?> ValidateInstallationAsync(string javaPath, Action<string>? log = null, CancellationToken cancellationToken = default)
	{
		cancellationToken.ThrowIfCancellationRequested();
		if (string.IsNullOrWhiteSpace(javaPath))
		{
			return null;
		}
		if (!File.Exists(javaPath))
		{
			if (!javaPath.Equals("java", StringComparison.OrdinalIgnoreCase))
			{
				return null;
			}
			javaPath = FindOnPath().FirstOrDefault() ?? string.Empty;
			if (string.IsNullOrWhiteSpace(javaPath) || !File.Exists(javaPath))
			{
				return null;
			}
		}
		try
		{
			ProcessStartInfo startInfo = new ProcessStartInfo
			{
				FileName = javaPath,
				Arguments = "-version",
				RedirectStandardError = true,
				RedirectStandardOutput = true,
				UseShellExecute = false,
				CreateNoWindow = true,
				WorkingDirectory = (Path.GetDirectoryName(Path.GetFullPath(javaPath)) ?? Environment.CurrentDirectory)
			};
			using Process process = Process.Start(startInfo);
			if (process == null)
			{
				return null;
			}
			using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
			timeout.CancelAfter(TimeSpan.FromSeconds(2));
			Task<string> stderrTask = process.StandardError.ReadToEndAsync(timeout.Token);
			Task<string> stdoutTask = process.StandardOutput.ReadToEndAsync(timeout.Token);
			try
			{
				await Task.WhenAll(stderrTask, stdoutTask, process.WaitForExitAsync(timeout.Token));
			}
			catch
			{
				// Own the process lifetime: never leave a timed-out -version in the background.
				if (!process.HasExited) process.Kill(entireProcessTree: true);
				await process.WaitForExitAsync();
				cancellationToken.ThrowIfCancellationRequested();
				if (timeout.IsCancellationRequested)
				{
					log?.Invoke("Java 版本检测超时");
					return null;
				}
				throw;
			}
			string stderr = await stderrTask;
			string stdout = await stdoutTask;
			string text = (string.IsNullOrWhiteSpace(stderr) ? stdout : stderr);
			string text2 = FirstLine(text);
			int num = ParseMajorVersion(text);
			string vendor = ParseVendor(text, javaPath);
			log?.Invoke($"Java 版本解析结果：{javaPath} => {text2} (Major={num})");
			return (process.ExitCode == 0 && num > 0) ? new JavaInstallation
			{
				JavaPath = javaPath,
				VersionText = text2,
				VersionMajor = num,
				Vendor = vendor,
				IsValid = true
			} : null;
		}
		catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
		{
			throw;
		}
		catch (Exception ex)
		{
			log?.Invoke("Java 校验失败：" + javaPath + " - " + ex.Message);
			return null;
		}
	}

	/// <summary>
	/// T-28 手选 Java：把用户在宿主对话框里选的东西解析成一个可验证的 Java 可执行文件。
	/// 文件直接用；目录按「标准 JDK / 绿色版 JDK / 非标准目录」的常见布局找：bin/ 与目录根。
	/// 选中的是 javaw.exe 时沿用启动路径的做法：用兄弟 java.exe 探版本（javaw 无控制台输出），
	/// 但返回给配置的仍是用户真正选中的路径。验证失败返回 null，原因由调用方组织文案。
	/// </summary>
	public static async Task<JavaInstallation?> ResolvePickedAsync(string pickedPath, Action<string>? log = null, CancellationToken cancellationToken = default)
	{
		if (string.IsNullOrWhiteSpace(pickedPath))
		{
			return null;
		}
		string full = Path.GetFullPath(pickedPath);
		string? executable = null;
		if (File.Exists(full))
		{
			executable = full;
		}
		else if (Directory.Exists(full))
		{
			foreach (string candidate in EnumerateExecutablesInDirectory(full))
			{
				if (File.Exists(candidate))
				{
					executable = candidate;
					break;
				}
			}
		}
		if (executable == null)
		{
			return null;
		}

		string probePath = executable;
		if (OperatingSystem.IsWindows()
			&& Path.GetFileName(executable).Equals("javaw.exe", StringComparison.OrdinalIgnoreCase))
		{
			string consoleJava = Path.Combine(Path.GetDirectoryName(executable)!, "java.exe");
			if (File.Exists(consoleJava)) probePath = consoleJava;
		}
		JavaInstallation? validated = await ValidateInstallationAsync(probePath, log, cancellationToken);
		if (validated == null)
		{
			return null;
		}
		// 保存的是用户选中的路径（javaw 保留 javaw）；版本信息来自探针。
		validated.JavaPath = executable;
		return validated;
	}

	private static IEnumerable<string> EnumerateExecutablesInDirectory(string directory)
	{
		string exe = JavaExeName();
		yield return Path.Combine(directory, "bin", exe);
		yield return Path.Combine(directory, "bin", "javaw.exe");
		yield return Path.Combine(directory, exe);
		yield return Path.Combine(directory, "javaw.exe");
	}

	public static async Task<JavaInfo?> FindAsync(CancellationToken cancellationToken = default)
	{
		return await FindFromCandidatesAsync(EnumerateCandidatesCore(cancellationToken), cancellationToken);
	}

	internal static async Task<JavaInfo?> FindFromCandidatesAsync(IEnumerable<string> candidates, CancellationToken cancellationToken = default)
	{
		foreach (string candidate in candidates.Distinct(StringComparer.OrdinalIgnoreCase))
		{
			cancellationToken.ThrowIfCancellationRequested();
			JavaInstallation? java = await ValidateInstallationAsync(candidate, cancellationToken: cancellationToken);
			if (java != null) return new JavaInfo { Path = java.JavaPath, VersionText = java.VersionText, VersionMajor = java.VersionMajor };
		}
		return null;
	}

	public static async Task<List<JavaInstallation>> ScanAsync(Action<string>? log = null, CancellationToken cancellationToken = default)
	{
		log?.Invoke("扫描 Java 开始");
		List<string> source = EnumerateCandidatesCore(cancellationToken).Distinct<string>(StringComparer.OrdinalIgnoreCase).ToList();
		List<JavaInstallation> results = new List<JavaInstallation>();
		object lockObj = new object();
		await Parallel.ForEachAsync(source, new ParallelOptions { MaxDegreeOfParallelism = 4, CancellationToken = cancellationToken }, async delegate(string candidate, CancellationToken ct)
		{
			log?.Invoke("检测到 Java 路径：" + candidate);
			JavaInstallation info = await ValidateInstallationAsync(candidate, log, ct);
			if (info != null)
			{
				lock (lockObj)
				{
					if (results.All((JavaInstallation x) => !x.JavaPath.Equals(info.JavaPath, StringComparison.OrdinalIgnoreCase)))
					{
						results.Add(info);
					}
				}
			}
		});
		return (from x in results
			orderby x.VersionMajor, x.JavaPath
			select x).ToList();
	}

	public static JavaInstallation? MatchForMinecraftVersion(IEnumerable<JavaInstallation> installations, string minecraftVersion, Action<string>? log = null)
	{
		int requiredJavaMajor = JavaVersionMatcher.GetRequiredJavaMajor(minecraftVersion, log);
		return MatchForRequiredMajor(installations, requiredJavaMajor, minecraftVersion, log);
	}

	public static JavaInstallation? MatchForMinecraftVersion(IEnumerable<JavaInstallation> installations, string minecraftVersion, string gameDirectory, Action<string>? log = null)
	{
		int requiredJavaMajor = JavaVersionMatcher.GetRequiredJavaMajor(minecraftVersion, gameDirectory, log);
		return MatchForRequiredMajor(installations, requiredJavaMajor, minecraftVersion, log);
	}

	private static JavaInstallation? MatchForRequiredMajor(IEnumerable<JavaInstallation> installations, int required, string minecraftVersion, Action<string>? log)
	{
		log?.Invoke($"当前 Minecraft 版本 {minecraftVersion} 需要 Java {required}");
		JavaInstallation javaInstallation = (from x in installations
			where x.IsValid && JavaVersionMatcher.IsCompatible(x.VersionMajor, required)
			orderby x.VersionMajor
			select x).FirstOrDefault();
		if (javaInstallation != null)
		{
			log?.Invoke($"自动匹配到 Java {javaInstallation.VersionMajor}：{javaInstallation.JavaPath}");
		}
		else
		{
			log?.Invoke($"未找到合适 Java：需要 Java {required}");
		}
		return javaInstallation;
	}

	public static int ParseMajorVersion(string text)
	{
		if (string.IsNullOrWhiteSpace(text))
		{
			return 0;
		}
		Match match = Regex.Match(text, "(?:java|openjdk) version \\\"(?<version>[^\\\"]+)\\\"", RegexOptions.IgnoreCase);
		if (!match.Success)
		{
			match = Regex.Match(text, "version \\\"(?<version>[^\\\"]+)\\\"", RegexOptions.IgnoreCase);
		}
		if (!match.Success)
		{
			return 0;
		}
		string value = match.Groups["version"].Value;
		if (value.StartsWith("1.", StringComparison.Ordinal))
		{
			Match match2 = Regex.Match(value, "^1\\.(\\d+)");
			if (!match2.Success)
			{
				return 0;
			}
			return int.Parse(match2.Groups[1].Value);
		}
		Match match3 = Regex.Match(value, "^(\\d+)");
		if (!match3.Success)
		{
			return 0;
		}
		return int.Parse(match3.Groups[1].Value);
	}

	private static IEnumerable<string> EnumerateCandidates()
		=> EnumerateCandidatesCore(CancellationToken.None);

	private static IEnumerable<string> EnumerateCandidatesCore(CancellationToken cancellationToken)
	{
		cancellationToken.ThrowIfCancellationRequested();
		string environmentVariable = Environment.GetEnvironmentVariable("JAVA_HOME");
		if (!string.IsNullOrWhiteSpace(environmentVariable))
		{
			yield return Path.Combine(environmentVariable, "bin", JavaExeName());
		}
		foreach (string item in FindOnPath())
		{
			yield return item;
		}
		string text = Path.Combine(PlatformPaths.GetConfigDirectory(), "runtimes");
		if (Directory.Exists(text))
		{
			foreach (string item2 in SafeEnumerateFiles(text, JavaExeName(), cancellationToken))
			{
				yield return item2;
			}
		}
		if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
		{
			List<string?> roots = new List<string>
			{
				Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
				Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86)
			};
			string folderPath = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
			string folderPath2 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
			string[] source = new string[7]
			{
				Path.Combine(folderPath, "Java"),
				Path.Combine(folderPath, "Eclipse Adoptium"),
				Path.Combine(folderPath, "Microsoft"),
				Path.Combine(folderPath, "Zulu"),
				Path.Combine(folderPath, "BellSoft"),
				Path.Combine(folderPath, "Amazon Corretto"),
				Path.Combine(folderPath2, "Java")
			};
			foreach (string item3 in source.Where((string x) => !string.IsNullOrWhiteSpace(x) && Directory.Exists(x)))
			{
				foreach (string item4 in SafeEnumerateDirectories(item3, "*", SearchOption.TopDirectoryOnly))
				{
					yield return Path.Combine(item4, "bin", JavaExeName());
				}
			}
			foreach (string item5 in roots.Where((string x) => !string.IsNullOrWhiteSpace(x) && Directory.Exists(x)))
			{
				foreach (string item6 in BoundedDirectories(item5, cancellationToken).Where(path =>
					Path.GetFileName(path).Contains("jdk", StringComparison.OrdinalIgnoreCase) || Path.GetFileName(path).Contains("jre", StringComparison.OrdinalIgnoreCase)))
				{
					yield return Path.Combine(item6, "bin", JavaExeName());
				}
			}
		}
		else
		{
			yield return "/usr/bin/java";
			yield return "/usr/local/bin/java";
			yield return "/opt/homebrew/bin/java";
		}
	}

	private static IEnumerable<string> FindOnPath()
	{
		string text = Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
		char separator = (RuntimeInformation.IsOSPlatform(OSPlatform.Windows) ? ';' : ':');
		string[] array = text.Split(separator, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
		for (int i = 0; i < array.Length; i++)
		{
			string text2 = Path.Combine(array[i], JavaExeName());
			if (File.Exists(text2))
			{
				yield return text2;
			}
		}
	}

	private static IEnumerable<string> SafeEnumerateDirectories(string root, string pattern, SearchOption option)
	{
		if (option == SearchOption.AllDirectories)
			return BoundedDirectories(root, CancellationToken.None).Where(path =>
				System.IO.Enumeration.FileSystemName.MatchesSimpleExpression(pattern, Path.GetFileName(path), ignoreCase: true));
		try
		{
			return Directory.EnumerateDirectories(root, pattern, option).ToList();
		}
		catch
		{
			return Array.Empty<string>();
		}
	}

	// Automatic discovery is a fallback, not a whole-disk crawler. Explicit paths,
	// JAVA_HOME, PATH and normal vendor directories retain priority. Skip junctions.
	private static IEnumerable<string> BoundedDirectories(string root, CancellationToken cancellationToken)
	{
		var pending = new Queue<(string Path, int Depth)>();
		pending.Enqueue((root, 0));
		int count = 0;
		var options = new EnumerationOptions { IgnoreInaccessible = true, AttributesToSkip = FileAttributes.ReparsePoint };
		while (pending.Count > 0 && count < 4096)
		{
			cancellationToken.ThrowIfCancellationRequested();
			var current = pending.Dequeue();
			IEnumerator<string>? entries = null;
			try { entries = Directory.EnumerateDirectories(current.Path, "*", options).GetEnumerator(); }
			catch (IOException) { }
			catch (UnauthorizedAccessException) { }
			if (entries == null) continue;
			using (entries)
			{
				while (count < 4096)
				{
					cancellationToken.ThrowIfCancellationRequested();
					string path;
					try { if (!entries.MoveNext()) break; path = entries.Current; }
					catch (IOException) { break; }
					catch (UnauthorizedAccessException) { break; }
					count++;
					yield return path;
					if (current.Depth < 3) pending.Enqueue((path, current.Depth + 1));
				}
			}
		}
	}

	private static IEnumerable<string> SafeEnumerateFiles(string root, string fileName, CancellationToken cancellationToken)
	{
		foreach (string directory in BoundedDirectories(root, cancellationToken))
		{
			if (!Path.GetFileName(directory).Equals("bin", StringComparison.OrdinalIgnoreCase)) continue;
			string candidate = Path.Combine(directory, fileName);
			if (File.Exists(candidate)) yield return candidate;
		}
	}

	private static string JavaExeName()
	{
		if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
		{
			return "java";
		}
		return "java.exe";
	}

	private static string FirstLine(string text)
	{
		using StringReader stringReader = new StringReader(text.Trim());
		return stringReader.ReadLine() ?? text.Trim();
	}

	private static string ParseVendor(string text, string path)
	{
		string text2 = (text + " " + path).ToLowerInvariant();
		if (text2.Contains("adoptium") || text2.Contains("temurin"))
		{
			return "Eclipse Adoptium";
		}
		if (text2.Contains("microsoft"))
		{
			return "Microsoft";
		}
		if (text2.Contains("zulu"))
		{
			return "Zulu";
		}
		if (text2.Contains("bellsoft") || text2.Contains("liberica"))
		{
			return "BellSoft";
		}
		if (text2.Contains("corretto") || text2.Contains("amazon"))
		{
			return "Amazon Corretto";
		}
		if (text2.Contains("oracle") || text2.Contains("java(tm)"))
		{
			return "Oracle";
		}
		if (text2.Contains("openjdk"))
		{
			return "OpenJDK";
		}
		return string.Empty;
	}
}
