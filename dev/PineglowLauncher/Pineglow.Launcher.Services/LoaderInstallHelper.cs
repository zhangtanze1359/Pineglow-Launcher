using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net.Http;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace Pineglow.Launcher.Services;

public sealed class LoaderInstallHelper
{
	public readonly record struct LoaderArtifact(string Path, string Url, string? Sha1);

	/// <summary>Java 安装器可执行单元的结果（真实进程或测试缝返回）。</summary>
	internal sealed record InstallerProcessResult(int ExitCode, string StandardOutput, string StandardError);

	/// <summary>
	/// T-98 测试缝：非 null 时替代真实进程启动，入参为已备好 ArgumentList 的 ProcessStartInfo。
	/// 生产为 null，走真实 java 子进程。
	/// </summary>
	internal static Func<ProcessStartInfo, CancellationToken, Task<InstallerProcessResult>>? ProcessRunnerForTest { get; set; }

	private readonly HttpClient _http;

	private readonly string _gameDirectory;

	private readonly MinecraftDownloader _downloader;

	private readonly Action<string> _log;

	public string GameDirectory => _gameDirectory;

	public LoaderInstallHelper(HttpClient http, string gameDirectory, MinecraftDownloader downloader, Action<string> log)
	{
		_http = http;
		_gameDirectory = (string.IsNullOrWhiteSpace(gameDirectory) ? PlatformPaths.GetDefaultMinecraftDirectory() : gameDirectory);
		_downloader = downloader;
		_log = log;
	}

	public async Task EnsureVanillaInstalledAsync(string minecraftVersion, Action<string> progress)
	{
		if (string.IsNullOrWhiteSpace(_gameDirectory))
		{
			throw new InvalidOperationException("当前实例的游戏目录为空，请先在设置页选择 .minecraft 目录。");
		}
		if (string.IsNullOrWhiteSpace(minecraftVersion))
		{
			throw new InvalidOperationException("请选择 Minecraft 版本。");
		}
		Directory.CreateDirectory(Path.Combine(_gameDirectory, "versions"));
		Directory.CreateDirectory(Path.Combine(_gameDirectory, "libraries"));
		progress("检查原版依赖版本...");
		if (!File.Exists(VersionResolver.GetVersionJsonPath(_gameDirectory, minecraftVersion)))
		{
			progress("原版版本 " + minecraftVersion + " 未安装，开始安装原版版本...");
			await _downloader.InstallVersionAsync(_gameDirectory, minecraftVersion);
		}
		else
		{
			progress("原版版本已存在：" + minecraftVersion);
		}
	}

	public async Task WriteVersionJsonAsync(string versionId, JsonElement profile)
	{
		if (versionId.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || versionId.Contains('/') || versionId.Contains('\\'))
		{
			throw new InvalidOperationException("加载器 profile id 包含非法路径字符：" + versionId);
		}
		string text = Path.Combine(_gameDirectory, "versions", versionId);
		Directory.CreateDirectory(text);
		await File.WriteAllTextAsync(Path.Combine(text, versionId + ".json"), JsonSerializer.Serialize(profile, JsonUtil.Options));
	}

	public async Task DownloadLibrariesAsync(JsonElement profile, string label)
	{
		if (!profile.TryGetProperty("libraries", out var value) || value.ValueKind != JsonValueKind.Array)
		{
			_log(label + " profile JSON 没有 libraries 字段，跳过 libraries 下载。");
			return;
		}
		List<JsonElement> list = value.EnumerateArray().ToList();
		List<(LoaderArtifact, int)> list2 = new List<(LoaderArtifact, int)>();
		for (int i = 0; i < list.Count; i++)
		{
			JsonElement jsonElement = list[i];
			if (RulesEvaluator.IsAllowed(jsonElement))
			{
				LoaderArtifact? loaderArtifact = ResolveLibraryArtifact(jsonElement);
				if (!loaderArtifact.HasValue)
				{
					_log($"{label} 库 {i + 1}/{list.Count} 缺少下载信息，已跳过。");
				}
				else
				{
					list2.Add((loaderArtifact.Value, i));
				}
			}
		}
		int completed = 0;
		int total = list2.Count;
		SemaphoreSlim semaphore = new SemaphoreSlim(12);
		await Parallel.ForEachAsync<(LoaderArtifact, int)>(list2, async delegate((LoaderArtifact Artifact, int Index) item, CancellationToken ct)
		{
			await semaphore.WaitAsync(ct);
			try
			{
				int value2 = Interlocked.Increment(ref completed);
				string outputPath = Path.Combine(_gameDirectory, "libraries", item.Artifact.Path.Replace('/', Path.DirectorySeparatorChar));
				await DownloadFileAsync(item.Artifact.Url, outputPath, item.Artifact.Sha1, $"{label} 库 {value2}/{total}");
			}
			finally
			{
				semaphore.Release();
			}
		});
	}

	public async Task<string> DownloadInstallerAsync(string url, string fileName, string label)
	{
		string text = Path.Combine(_gameDirectory, "installers");
		Directory.CreateDirectory(text);
		string path = Path.Combine(text, fileName);
		await DownloadFileAsync(url, path, null, label);
		return path;
	}

	public static void CleanupInstaller(string installerPath)
	{
		try
		{
			if (File.Exists(installerPath))
			{
				File.Delete(installerPath);
			}
		}
		catch
		{
		}
	}

	public async Task RunInstallerAsync(string javaPath, string installerPath, string label)
	{
		if (string.IsNullOrWhiteSpace(javaPath) || !File.Exists(javaPath))
		{
			throw new InvalidOperationException("安装 " + label + " 需要可用的 Java。请先在设置页配置 Java 路径。");
		}
		string launcherProfiles = Path.Combine(_gameDirectory, "launcher_profiles.json");
		if (!File.Exists(launcherProfiles))
		{
			FileStream? profile = null;
			try
			{
				// CreateNew protects an existing user profile, including a concurrent creator.
				profile = new FileStream(launcherProfiles, FileMode.CreateNew, FileAccess.Write, FileShare.Read);
			}
			catch (IOException) when (File.Exists(launcherProfiles))
			{
				// Another installer created the file. Never overwrite its profiles.
			}
			if (profile != null)
			{
				using (profile)
				{
					JsonSerializer.Serialize(profile, new { profiles = new { }, settings = new { }, version = 3 });
					profile.Flush(flushToDisk: true);
				}
			}
		}

		// T-98：Cleanroom 0.7.x 新版安装器移除了 `--installClient`（会 exit 2 Unknown option），
		// 改为子命令 `client --dir <游戏目录>`；0.4.0 等旧版（以及 Forge/NeoForge 系）仍只认
		// `--installClient <游戏目录>`。不猜版本号：先走旧参数，仅当输出明确表示
		// `--installClient` 是未知选项时才回退新子命令（该失败发生在解析参数阶段，安装器尚未
		// 写任何版本文件，不会留下半成品）；其它失败（真实安装错误）不重试，避免二次写入。
		_log("运行 " + label + " installer...");
		InstallerProcessResult result = await RunInstallerAttemptAsync(javaPath, installerPath, useClientSubcommand: false, default);
		LogInstallerOutput(result);
		if (result.ExitCode != 0 && IndicatesUnknownInstallClientOption(result.StandardOutput, result.StandardError))
		{
			_log($"{label} installer 不识别 --installClient（新版 CLI），改用 client --dir 重试...");
			result = await RunInstallerAttemptAsync(javaPath, installerPath, useClientSubcommand: true, default);
			LogInstallerOutput(result);
		}
		if (result.ExitCode != 0)
		{
			throw new InvalidOperationException($"{label} installer 失败，ExitCode={result.ExitCode}。");
		}
	}

	/// <summary>
	/// T-98：按 CLI 形态构造 installer 参数（不含 java 可执行文件本身）。
	/// 旧版：<c>-jar &lt;installer&gt; --installClient &lt;dir&gt;</c>；
	/// 新版（Cleanroom 0.7.x）：<c>-jar &lt;installer&gt; client --dir &lt;dir&gt;</c>。
	/// </summary>
	internal static IReadOnlyList<string> BuildInstallerArguments(string installerPath, string gameDirectory, bool useClientSubcommand)
	{
		if (useClientSubcommand)
		{
			return new[] { "-jar", installerPath, "client", "--dir", gameDirectory };
		}
		return new[] { "-jar", installerPath, "--installClient", gameDirectory };
	}

	/// <summary>T-98：输出是否明确表示 CLI 不认识 <c>--installClient</c>（只认这一种错误才回退）。</summary>
	internal static bool IndicatesUnknownInstallClientOption(string? stdout, string? stderr)
	{
		string combined = (stdout ?? string.Empty) + "\n" + (stderr ?? string.Empty);
		if (combined.IndexOf("--installClient", StringComparison.OrdinalIgnoreCase) < 0) return false;
		return Regex.IsMatch(combined, @"unknown\s+(option|argument|parameter|command)", RegexOptions.IgnoreCase)
			|| Regex.IsMatch(combined, @"(unrecognized|invalid|unexpected)\s+(option|argument|parameter)", RegexOptions.IgnoreCase)
			|| Regex.IsMatch(combined, @"(option|argument)\s+['""]?--installClient['""]?\s+is\s+(unknown|not\s+recognized)", RegexOptions.IgnoreCase);
	}

	private async Task<InstallerProcessResult> RunInstallerAttemptAsync(string javaPath, string installerPath, bool useClientSubcommand, CancellationToken ct)
	{
		ProcessStartInfo processStartInfo = new ProcessStartInfo
		{
			FileName = javaPath,
			WorkingDirectory = _gameDirectory,
			RedirectStandardOutput = true,
			RedirectStandardError = true,
			UseShellExecute = false,
			CreateNoWindow = true
		};
		foreach (string argument in BuildInstallerArguments(installerPath, _gameDirectory, useClientSubcommand))
		{
			processStartInfo.ArgumentList.Add(argument);
		}

		Func<ProcessStartInfo, CancellationToken, Task<InstallerProcessResult>>? seam = ProcessRunnerForTest;
		if (seam != null)
		{
			return await seam(processStartInfo, ct);
		}

		using Process process = Process.Start(processStartInfo) ?? throw new InvalidOperationException("installer 启动失败。");
		Task<string> stdoutTask = process.StandardOutput.ReadToEndAsync(ct);
		Task<string> stderrTask = process.StandardError.ReadToEndAsync(ct);
		await process.WaitForExitAsync(ct);
		return new InstallerProcessResult(process.ExitCode, await stdoutTask, await stderrTask);
	}

	private void LogInstallerOutput(InstallerProcessResult result)
	{
		foreach (string line in result.StandardOutput.Split(new char[2] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries))
		{
			_log(line);
		}
		foreach (string line in result.StandardError.Split(new char[2] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries))
		{
			_log(line);
		}
	}

	public string? FindNewestVersionId(Func<string, bool> predicate, DateTime beforeInstallUtc)
	{
		string path = Path.Combine(_gameDirectory, "versions");
		if (!Directory.Exists(path))
		{
			return null;
		}
		return (from dir in Directory.EnumerateDirectories(path)
			select new
			{
				Dir = dir,
				Id = Path.GetFileName(dir),
				Json = Path.Combine(dir, Path.GetFileName(dir) + ".json")
			} into x
			where !string.IsNullOrWhiteSpace(x.Id) && File.Exists(x.Json) && predicate(x.Id)
			orderby File.GetLastWriteTimeUtc(x.Json) >= beforeInstallUtc descending, File.GetLastWriteTimeUtc(x.Json) descending
			select x.Id).FirstOrDefault();
	}

	public async Task<JsonElement?> ReadInstallerJsonAsync(string installerPath, params string[] names)
	{
		using ZipArchive archive = ZipFile.OpenRead(installerPath);
		foreach (string entryName in names)
		{
			ZipArchiveEntry entry = archive.GetEntry(entryName);
			if (entry == null)
			{
				continue;
			}
			JsonElement? result;
			await using (Stream stream = entry.Open())
			{
				using JsonDocument jsonDocument = await JsonDocument.ParseAsync(stream);
				result = jsonDocument.RootElement.Clone();
			}
			return result;
		}
		return null;
	}

	public static LoaderArtifact? ResolveLibraryArtifact(JsonElement library)
	{
		if (library.TryGetProperty("downloads", out var value) && value.ValueKind == JsonValueKind.Object)
		{
			if (value.TryGetProperty("artifact", out var value2))
			{
				string text = JsonUtil.GetString(value2, "path");
				string text2 = JsonUtil.GetString(value2, "url");
				string sha = JsonUtil.GetString(value2, "sha1");
				if (!string.IsNullOrWhiteSpace(text) && !string.IsNullOrWhiteSpace(text2))
				{
					return new LoaderArtifact(text, text2, sha);
				}
			}
			if (value.TryGetProperty("classifiers", out var value3) && value3.ValueKind == JsonValueKind.Object)
			{
				string text3 = SelectNativeClassifier(library);
				if (!string.IsNullOrWhiteSpace(text3) && value3.TryGetProperty(text3, out var value4))
				{
					string text4 = JsonUtil.GetString(value4, "path");
					string text5 = JsonUtil.GetString(value4, "url");
					string sha2 = JsonUtil.GetString(value4, "sha1");
					if (!string.IsNullOrWhiteSpace(text4) && !string.IsNullOrWhiteSpace(text5))
					{
						return new LoaderArtifact(text4, text5, sha2);
					}
				}
			}
		}
		string text6 = JsonUtil.GetString(library, "name");
		string text7 = JsonUtil.GetString(library, "url");
		if (string.IsNullOrWhiteSpace(text6) || string.IsNullOrWhiteSpace(text7))
		{
			return null;
		}
		// T-99：Legacy Fabric 等 meta 的 natives 库（如
		// org.lwjgl.lwjgl:lwjgl-platform:2.9.4+legacyfabric.18）只有 natives 映射、没有 downloads。
		// 旧版在这里直接拼 base artifact URL（缺 -natives-windows 等 classifier）→ 404。
		// 当 SelectNativeClassifier 能选出当前系统 classifier 时，按 Maven 坐标附加 classifier
		// 拼出 <name>-<classifier>.jar 的真实路径（<group>/<artifact>/<version>/<artifact>-<version>-<classifier>.jar）。
		string? nativeClassifier = SelectNativeClassifier(library);
		if (!string.IsNullOrWhiteSpace(nativeClassifier))
		{
			string text8Native = BuildClassifiedMavenPath(text6, nativeClassifier);
			string urlNative = text7.TrimEnd('/') + "/" + text8Native;
			return new LoaderArtifact(text8Native, urlNative, null);
		}
		string text8 = MinecraftUtils.MavenPath(text6).Replace(Path.DirectorySeparatorChar, '/');
		string url = text7.TrimEnd('/') + "/" + text8;
		return new LoaderArtifact(text8, url, null);
	}

	/// <summary>
	/// T-99：给 Maven 坐标附加 classifier（name = group:artifact:version[:classifier]）。
	/// 例：org.lwjgl.lwjgl:lwjgl-platform:2.9.4+legacyfabric.18 + natives-windows
	/// → org/lwjgl/lwjgl/lwjgl-platform/2.9.4+legacyfabric.18/lwjgl-platform-2.9.4+legacyfabric.18-natives-windows.jar
	/// </summary>
	internal static string BuildClassifiedMavenPath(string name, string classifier)
	{
		string[] parts = name.Split(':');
		if (parts.Length >= 3)
		{
			string classified = parts[0] + ":" + parts[1] + ":" + parts[2] + ":" + classifier;
			return MinecraftUtils.MavenPath(classified).Replace(Path.DirectorySeparatorChar, '/');
		}
		return name.Replace(':', '/') + "-" + classifier + ".jar";
	}

	public static string MavenPath(string name)
	{
		return MinecraftUtils.MavenPath(name);
	}

	private static string? SelectNativeClassifier(JsonElement library)
	{
		return MinecraftUtils.SelectNativeClassifier(library);
	}

	public async Task DownloadFileAsync(string url, string outputPath, string? expectedSha1, string label)
	{
		if (File.Exists(outputPath) && (string.IsNullOrWhiteSpace(expectedSha1) || Sha1Matches(outputPath, expectedSha1)))
		{
			return;
		}
		url = MirrorHelper.Rewrite(url);
		Directory.CreateDirectory(Path.GetDirectoryName(outputPath));
		string temp = outputPath + ".download";
		bool flag = default(bool);
		for (int attempt = 1; attempt <= 3; attempt++)
		{
			try
			{
				_log(label + ": " + Path.GetFileName(outputPath));
				using HttpResponseMessage response = await _http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead);
				if (!response.IsSuccessStatusCode)
				{
					throw new InvalidOperationException($"下载失败 HTTP {(int)response.StatusCode}：{Path.GetFileName(outputPath)}");
				}
				await using (Stream input = await response.Content.ReadAsStreamAsync())
				{
					await using FileStream output = File.Create(temp);
					await input.CopyToAsync(output);
				}
				if (!string.IsNullOrWhiteSpace(expectedSha1) && !Sha1Matches(temp, expectedSha1))
				{
					File.Delete(temp);
					throw new InvalidOperationException("SHA1 校验失败：" + Path.GetFileName(outputPath));
				}
				if (File.Exists(outputPath))
				{
					File.Delete(outputPath);
				}
				File.Move(temp, outputPath);
				break;
			}
			catch (Exception ex) when (((Func<bool>)delegate
			{
				// Could not convert BlockContainer to single expression
				flag = attempt < 3;
				if (flag)
				{
					flag = ((ex is IOException || ex is HttpRequestException) ? true : false);
				}
				return flag;
			}).Invoke())
			{
				if (File.Exists(temp))
				{
					File.Delete(temp);
				}
				TimeSpan delay = TimeSpan.FromSeconds(Math.Pow(2.0, attempt));
				_log($"{label} 下载失败，{delay.TotalSeconds}s 后重试 ({attempt}/{3})");
				await Task.Delay(delay);
			}
			catch (Exception ex2) when (((ex2 is IOException || ex2 is HttpRequestException || ex2 is InvalidOperationException) ? 1 : 0) != 0)
			{
				if (File.Exists(temp))
				{
					File.Delete(temp);
				}
				throw new InvalidOperationException(label + " 下载失败：" + ex2.Message + "。请检查网络后重试。", ex2);
			}
		}
	}

	private static bool Sha1Matches(string path, string sha1)
	{
		return MinecraftUtils.Sha1Matches(path, sha1);
	}
}
