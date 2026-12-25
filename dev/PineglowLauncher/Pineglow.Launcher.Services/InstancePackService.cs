using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

public sealed class InstancePackService
{
	internal sealed record ModrinthPackFile(string Path, List<string> Downloads, string Sha1, string Sha512);

	/// <summary>MR11：modrinth.index.json 的解析结果（已通过规范校验）。</summary>
	internal sealed class ModrinthPackManifest
	{
		public int FormatVersion { get; init; }
		public string PackName { get; init; } = string.Empty;
		public string MinecraftVersion { get; init; } = string.Empty;
		public string LoaderKind { get; init; } = "Vanilla";
		public string LoaderVersion { get; init; } = string.Empty;
		public List<ModrinthPackFile> Files { get; init; } = new List<ModrinthPackFile>();
	}

	private const int MaxConcurrentPackDownloads = 6;

	private readonly HttpClient _http;

	private readonly Action<string> _log;

	private readonly string _defaultGameDir;

	public InstancePackService(HttpClient http, string defaultGameDir, Action<string> log)
	{
		_http = http;
		_defaultGameDir = defaultGameDir;
		_log = log;
	}

	public static ModpackArchiveFormat DetectModpackFormat(string zipPath)
	{
		using ZipArchive zipArchive = ZipFile.OpenRead(zipPath);
		if (zipArchive.Entries.Any((ZipArchiveEntry entry) => entry.FullName.Equals("modrinth.index.json", StringComparison.OrdinalIgnoreCase)))
		{
			return ModpackArchiveFormat.Modrinth;
		}
		if (zipArchive.Entries.Any((ZipArchiveEntry entry) => entry.FullName.Equals("manifest.json", StringComparison.OrdinalIgnoreCase)))
		{
			return ModpackArchiveFormat.CurseForge;
		}
		if (zipArchive.Entries.Any((ZipArchiveEntry entry) => entry.FullName.Equals("instance.json", StringComparison.OrdinalIgnoreCase)))
		{
			return ModpackArchiveFormat.Mcm;
		}
		return ModpackArchiveFormat.Unknown;
	}

	public async Task ExportInstanceAsync(GameInstance instance, string outputPath)
	{
		using ZipArchive zipArchive = ZipFile.Open(outputPath, ZipArchiveMode.Create);
		string value = JsonSerializer.Serialize(new
		{
			instance.Name, instance.MinecraftVersion, instance.BaseMinecraftVersion, instance.LoaderType, instance.LoaderVersion, instance.MaxMemoryMb, instance.UseAutoMemory, instance.WindowWidth, instance.WindowHeight, instance.AccountMode,
			instance.CustomJvmArgs, instance.CustomGameArgs, instance.Modpack
		}, JsonUtil.Options);
		using (StreamWriter streamWriter = new StreamWriter(zipArchive.CreateEntry("instance.json").Open()))
		{
			streamWriter.Write(value);
		}
		string gameDir = GetGameDir(instance);
		AddFolderToArchive(zipArchive, gameDir, "mods", "mods");
		AddFolderToArchive(zipArchive, gameDir, "config", "config");
		AddFolderToArchive(zipArchive, gameDir, "resourcepacks", "resourcepacks");
		AddFolderToArchive(zipArchive, gameDir, "shaderpacks", "shaderpacks");
		AddFolderToArchive(zipArchive, gameDir, "saves", "saves");
		AddFileToArchive(zipArchive, gameDir, "options.txt");
		AddFileToArchive(zipArchive, gameDir, "optionsof.txt");
		AddFileToArchive(zipArchive, gameDir, "servers.dat");
		AddFileToArchive(zipArchive, gameDir, "servers.dat_old");
	}

	/// <summary>
	/// T-85：导出 Modrinth .mrpack（modrinth.index.json + overrides/）。
	/// 本地 Mod 没有可靠下载 URL → 统一进 overrides/（自包含包），files 留空；
	/// 依赖项取实例版本与加载器（fabric-loader / quilt-loader / forge / neoforge）。
	/// 排除缓存/版本库目录段：.cache / .bobby / .voxy / .git（任意层级）。
	/// </summary>
	public async Task ExportModrinthPackAsync(GameInstance instance, string outputPath)
	{
		using ZipArchive zipArchive = ZipFile.Open(outputPath, ZipArchiveMode.Create);
		string indexJson = JsonSerializer.Serialize(BuildModrinthIndex(instance), JsonUtil.Options);
		using (StreamWriter writer = new StreamWriter(zipArchive.CreateEntry("modrinth.index.json").Open()))
		{
			writer.Write(indexJson);
		}

		string gameDir = GetGameDir(instance);
		AddFolderToArchiveFiltered(zipArchive, gameDir, "mods", "overrides/mods");
		AddFolderToArchiveFiltered(zipArchive, gameDir, "config", "overrides/config");
		AddFolderToArchiveFiltered(zipArchive, gameDir, "resourcepacks", "overrides/resourcepacks");
		AddFolderToArchiveFiltered(zipArchive, gameDir, "shaderpacks", "overrides/shaderpacks");
		AddFolderToArchiveFiltered(zipArchive, gameDir, "saves", "overrides/saves");
		foreach (string file in new[] { "options.txt", "optionsof.txt", "servers.dat", "servers.dat_old" })
		{
			AddFileToArchive(zipArchive, gameDir, file, "overrides/" + file);
		}
		await Task.CompletedTask;
	}

	/// <summary>T-85：mrpack 的 modrinth.index.json 内容（纯函数，便于单测）。</summary>
	internal static Dictionary<string, object?> BuildModrinthIndex(GameInstance instance)
	{
		string mcVersion = !string.IsNullOrWhiteSpace(instance.BaseMinecraftVersion)
			? instance.BaseMinecraftVersion.Trim()
			: (instance.MinecraftVersion ?? string.Empty).Trim();
		var dependencies = new Dictionary<string, string>(StringComparer.Ordinal) { ["minecraft"] = mcVersion };
		string loaderVersion = (instance.LoaderVersion ?? string.Empty).Trim();
		if (!string.IsNullOrWhiteSpace(loaderVersion))
		{
			string? depKey = (instance.LoaderType ?? string.Empty).Trim().ToLowerInvariant() switch
			{
				"fabric" => "fabric-loader",
				"quilt" => "quilt-loader",
				"forge" => "forge",
				"neoforge" => "neoforge",
				_ => null
			};
			if (depKey != null) dependencies[depKey] = loaderVersion;
		}

		return new Dictionary<string, object?>(StringComparer.Ordinal)
		{
			["formatVersion"] = 1,
			["game"] = "minecraft",
			["versionId"] = "1.0.0",
			["name"] = string.IsNullOrWhiteSpace(instance.Name) ? "Pineglow Export" : instance.Name,
			["summary"] = "Exported by Pineglow Launcher (overrides-only pack)",
			["files"] = Array.Empty<object>(),
			["dependencies"] = dependencies
		};
	}

	internal static readonly string[] MrpackExcludedDirSegments = { ".cache", ".bobby", ".voxy", ".git" };

	/// <summary>路径任一层级命中 .cache/.bobby/.voxy/.git 则排除（T-85）。</summary>
	internal static bool IsMrpackExcludedRelativePath(string relativePath)
	{
		string[] segments = relativePath.Replace('\\', '/').Split('/', StringSplitOptions.RemoveEmptyEntries);
		foreach (string segment in segments)
		{
			foreach (string excluded in MrpackExcludedDirSegments)
			{
				if (string.Equals(segment, excluded, StringComparison.OrdinalIgnoreCase)) return true;
			}
		}
		return false;
	}

	private static void AddFolderToArchiveFiltered(ZipArchive archive, string baseDir, string folderName, string entryPrefix)
	{
		string text = Path.Combine(baseDir, folderName);
		if (!Directory.Exists(text)) return;
		foreach (string item in Directory.EnumerateFiles(text, "*", SearchOption.AllDirectories))
		{
			string relative = Path.GetRelativePath(text, item).Replace('\\', '/');
			if (IsMrpackExcludedRelativePath(relative)) continue;
			if (IsSensitiveExportFile(relative)) continue;
			archive.CreateEntryFromFile(item, entryPrefix + "/" + relative);
		}
	}

	public async Task<string> CreateUpgradeBackupAsync(GameInstance instance)
	{
		string text = Path.Combine(InstanceIsolationService.GetMinecraftRoot(GetGameDir(instance)), "backups", "modpack-upgrades");
		Directory.CreateDirectory(text);
		string value = SanitizeFileName(instance.Name);
		string output = Path.Combine(text, $"{value}-{DateTime.Now:yyyyMMdd-HHmmss}.mcm");
		await ExportInstanceAsync(instance, output);
		_log("已创建整合包更新备份：" + output);
		return output;
	}

	public List<BackupFileInfo> GetUpgradeBackups(GameInstance instance)
	{
		string upgradeBackupDirectory = GetUpgradeBackupDirectory(instance);
		if (!Directory.Exists(upgradeBackupDirectory))
		{
			return new List<BackupFileInfo>();
		}
		return (from item in Directory.EnumerateFiles(upgradeBackupDirectory, "*.mcm", SearchOption.TopDirectoryOnly).Select(delegate(string path)
			{
				FileInfo fileInfo = new FileInfo(path);
				return new BackupFileInfo
				{
					FileName = fileInfo.Name,
					FullPath = fileInfo.FullName,
					GroupName = "整合包更新",
					CreatedAt = fileInfo.LastWriteTimeUtc,
					SizeBytes = fileInfo.Length,
					SizeText = FormatSize(fileInfo.Length)
				};
			})
			orderby item.CreatedAt descending
			select item).ToList();
	}

	public void DeleteUpgradeBackup(GameInstance instance, BackupFileInfo backup)
	{
		string value = Path.GetFullPath(GetUpgradeBackupDirectory(instance)) + Path.DirectorySeparatorChar;
		string fullPath = Path.GetFullPath(backup.FullPath);
		StringComparison comparisonType = (OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal);
		if (!fullPath.StartsWith(value, comparisonType) || !fullPath.EndsWith(".mcm", StringComparison.OrdinalIgnoreCase))
		{
			throw new InvalidOperationException("只能删除当前游戏的整合包更新备份。");
		}
		if (!File.Exists(fullPath))
		{
			throw new FileNotFoundException("备份文件不存在。", fullPath);
		}
		File.Delete(fullPath);
	}

	public void OpenUpgradeBackupsDirectory(GameInstance instance)
	{
		string upgradeBackupDirectory = GetUpgradeBackupDirectory(instance);
		Directory.CreateDirectory(upgradeBackupDirectory);
		if (OperatingSystem.IsWindows())
		{
			Process.Start("explorer.exe", upgradeBackupDirectory);
		}
		else if (OperatingSystem.IsMacOS())
		{
			Process.Start("open", upgradeBackupDirectory);
		}
		else
		{
			Process.Start("xdg-open", upgradeBackupDirectory);
		}
	}

	public GameInstance ImportMcm(string zipPath)
	{
		using ZipArchive zipArchive = ZipFile.OpenRead(zipPath);
		GameInstance gameInstance;
		using (StreamReader streamReader = new StreamReader((zipArchive.GetEntry("instance.json") ?? throw new InvalidOperationException("导入文件不是有效的 Pineglow 实例包（缺少 instance.json）。")).Open()))
		{
			using JsonDocument jsonDocument = JsonDocument.Parse(streamReader.ReadToEnd());
			JsonElement rootElement = jsonDocument.RootElement;
			gameInstance = new GameInstance
			{
				Name = ReadString(rootElement, "Name") + " 导入",
				MinecraftVersion = ReadString(rootElement, "MinecraftVersion"),
				BaseMinecraftVersion = ReadString(rootElement, "BaseMinecraftVersion"),
				LoaderType = ReadString(rootElement, "LoaderType"),
				LoaderVersion = ReadString(rootElement, "LoaderVersion"),
				MaxMemoryMb = ReadInt(rootElement, "MaxMemoryMb", 4096),
				UseAutoMemory = (rootElement.TryGetProperty("UseAutoMemory", out var value) && value.ValueKind == JsonValueKind.True),
				WindowWidth = ReadInt(rootElement, "WindowWidth", 1280),
				WindowHeight = ReadInt(rootElement, "WindowHeight", 720),
				AccountMode = ReadString(rootElement, "AccountMode"),
				CustomJvmArgs = ReadString(rootElement, "CustomJvmArgs"),
				CustomGameArgs = ReadString(rootElement, "CustomGameArgs"),
				Modpack = ReadModpack(rootElement)
			};
		}
		string gameDir = GetGameDir(gameInstance);
		ExtractFolderFromArchive(zipArchive, "mods", Path.Combine(gameDir, "mods"));
		ExtractFolderFromArchive(zipArchive, "config", Path.Combine(gameDir, "config"));
		ExtractFolderFromArchive(zipArchive, "resourcepacks", Path.Combine(gameDir, "resourcepacks"));
		ExtractFolderFromArchive(zipArchive, "shaderpacks", Path.Combine(gameDir, "shaderpacks"));
		ExtractFolderFromArchive(zipArchive, "saves", Path.Combine(gameDir, "saves"));
		ExtractFileFromArchive(zipArchive, "options.txt", Path.Combine(gameDir, "options.txt"));
		ExtractFileFromArchive(zipArchive, "optionsof.txt", Path.Combine(gameDir, "optionsof.txt"));
		ExtractFileFromArchive(zipArchive, "servers.dat", Path.Combine(gameDir, "servers.dat"));
		ExtractFileFromArchive(zipArchive, "servers.dat_old", Path.Combine(gameDir, "servers.dat_old"));
		_log("Pineglow 实例导入完成：" + gameInstance.Name);
		return gameInstance;
	}

	public async Task<GameInstance> ImportCurseForgePackAsync(string zipPath, string curseForgeApiKey, Action<string> progress, CancellationToken ct)
	{
		using ZipArchive archive = ZipFile.OpenRead(zipPath);
		string minecraftVersion;
		string text;
		ModLoaderKind loaderKind;
		string loaderVersion;
		string overridesFolder;
		List<(int projectId, int fileId)> mods;
		using (StreamReader streamReader = new StreamReader((archive.GetEntry("manifest.json") ?? throw new InvalidOperationException("不是有效的 CurseForge 整合包（缺少 manifest.json）。")).Open()))
		{
			using JsonDocument jsonDocument = JsonDocument.Parse(streamReader.ReadToEnd());
			JsonElement rootElement = jsonDocument.RootElement;
			minecraftVersion = rootElement.GetProperty("minecraft").GetProperty("version").GetString() ?? "1.20.1";
			text = (rootElement.TryGetProperty("name", out var value) ? (value.GetString() ?? "CurseForge 整合包") : "CurseForge 整合包");
			JsonElement value2;
			(ModLoaderKind, string) tuple = ParseCurseForgeLoader(rootElement.GetProperty("modLoaders").EnumerateArray().First()
				.TryGetProperty("id", out value2) ? (value2.GetString() ?? string.Empty) : string.Empty);
			loaderKind = tuple.Item1;
			loaderVersion = tuple.Item2;
			overridesFolder = ReadString(rootElement, "overrides");
			if (string.IsNullOrWhiteSpace(overridesFolder))
			{
				overridesFolder = "overrides";
			}
			mods = new List<(int, int)>();
			foreach (JsonElement item in rootElement.GetProperty("files").EnumerateArray())
			{
				mods.Add(((int)item.GetProperty("projectID").GetInt64(), (int)item.GetProperty("fileID").GetInt64()));
			}
		}
		progress($"识别整合包：{text}，Minecraft {minecraftVersion}，{ModLoaderInfo.DisplayName(loaderKind)} {loaderVersion}，{mods.Count} 个 Mod");
		new MinecraftDownloader(_http, _log);
		MemoryRecommendation memoryRecommendation = MemoryAllocationService.Recommend(minecraftVersion, ModLoaderInfo.DisplayName(loaderKind), mods.Count);
		GameInstance instance = new GameInstance
		{
			Name = text,
			MinecraftVersion = minecraftVersion,
			BaseMinecraftVersion = minecraftVersion,
			LoaderType = ModLoaderInfo.DisplayName(loaderKind),
			LoaderVersion = loaderVersion,
			GameDirectory = CreateIsolatedGameDirectory(text ?? "CurseForge 整合包"),
			MaxMemoryMb = memoryRecommendation.RecommendedMb,
			UseAutoMemory = true
		};
		string javaPath = await ResolveJavaForVersionAsync(minecraftVersion, progress, ct);
		// MR11：与 Modrinth 路径一致，Java 解析后立刻认一次取消。
		ct.ThrowIfCancellationRequested();
		progress("安装 " + ModLoaderInfo.DisplayName(loaderKind) + " 加载器...");
		InstalledLoaderProfile installedLoaderProfile = await InstallLoaderAsync(loaderKind, instance, minecraftVersion, loaderVersion, javaPath, progress);
		instance.MinecraftVersion = installedLoaderProfile.VersionId;
		ModContentService modService = new ModContentService(_http);
		ConcurrentBag<string> failures = new ConcurrentBag<string>();
		int completed = 0;
		progress($"正在并行下载 CurseForge Mod：0/{mods.Count}，最多同时下载 4 个。");
		await Parallel.ForEachAsync(mods, new ParallelOptions
		{
			CancellationToken = ct,
			MaxDegreeOfParallelism = 4
		}, async delegate((int projectId, int fileId) mod, CancellationToken token)
		{
			var (projectId, fileId) = mod;
			try
			{
				ModVersion version = new ModVersion
				{
					Source = ModSource.CurseForge,
					ProjectId = projectId.ToString(),
					VersionId = fileId.ToString(),
					FileName = $"curseforge-{projectId}-{fileId}.jar"
				};
				await modService.DownloadAndInstallAsync(instance, version, new ModService(_defaultGameDir), curseForgeApiKey, null, token);
				int value3 = Interlocked.Increment(ref completed);
				progress($"正在下载 CurseForge Mod：{value3}/{mods.Count}（最近完成：{projectId}/{fileId}）");
			}
			catch (Exception ex) when (!(ex is OperationCanceledException))
			{
				_log($"  Mod {projectId} 下载失败：{ex.Message}");
				failures.Add($"{projectId}/{fileId}: {ex.Message}");
			}
		});
		ExtractFolderFromArchive(archive, overridesFolder.TrimEnd('/'), instance.GameDirectory);
		if (failures.Count > 0)
		{
			throw new InvalidOperationException($"整合包有 {failures.Count} 个 Mod 下载失败。第一个错误：{failures.First()}");
		}
		_log("CurseForge 整合包导入完成：" + instance.Name);
		return instance;
	}

	public async Task<GameInstance> ImportModrinthPackAsync(string zipPath, Action<string> progress, CancellationToken ct)
	{
		using ZipArchive archive = ZipFile.OpenRead(zipPath);
		ZipArchiveEntry? obj = archive.GetEntry("modrinth.index.json") ?? throw new InvalidOperationException("不是有效的 Modrinth 整合包（缺少 modrinth.index.json）。");
		ModrinthPackManifest manifest;
		using (StreamReader streamReader = new StreamReader(obj.Open()))
		{
			// MR11：规范校验集中到 ParseModrinthIndex，便于离线独立验证。
			manifest = ParseModrinthIndex(streamReader.ReadToEnd());
		}

		string text = manifest.PackName + " 导入";
		string minecraftVersion = manifest.MinecraftVersion;
		string loaderKind = manifest.LoaderKind;
		string loaderVersion = manifest.LoaderVersion;
		List<ModrinthPackFile> files = manifest.Files;
		progress($"识别整合包：{text}，Minecraft {minecraftVersion}，{loaderKind} {loaderVersion}，{files.Count} 个客户端文件");
		GameInstance instance = null;
		try
		{
			// MR11：开始任何耗时工作之前先认一次取消——用户可能在"点导入"和"服务端受理"之间就取消了。
			ct.ThrowIfCancellationRequested();
			MinecraftDownloader downloader = new MinecraftDownloader(_http, _log);
			MemoryRecommendation memoryRecommendation = MemoryAllocationService.Recommend(minecraftVersion, loaderKind, files.Count);
			instance = new GameInstance
			{
				Name = text,
				MinecraftVersion = minecraftVersion,
				BaseMinecraftVersion = minecraftVersion,
				LoaderType = loaderKind,
				LoaderVersion = loaderVersion,
				GameDirectory = CreateIsolatedGameDirectory(text),
				MaxMemoryMb = memoryRecommendation.RecommendedMb,
				UseAutoMemory = true
			};
			string javaPath = await ResolveJavaForVersionAsync(minecraftVersion, progress, ct);
			// MR11：Java 解析是导入里最耗时的一段（要扫盘找运行时），取消必须在这里就生效，
			// 而不是等到下一次网络请求才被发现——否则用户点了取消还要干等。
			ct.ThrowIfCancellationRequested();
			if (ModLoaderInfo.TryParse(loaderKind, out var kind))
			{
				progress("安装 " + loaderKind + " 加载器...");
				instance.MinecraftVersion = (await InstallLoaderAsync(kind, instance, minecraftVersion, loaderVersion, javaPath, progress)).VersionId;
			}
			else
			{
				progress("安装原版 Minecraft " + minecraftVersion + "...");
				await downloader.InstallVersionAsync(instance.GameDirectory, minecraftVersion, ct);
			}
			await DownloadModrinthPackFilesAsync(instance.GameDirectory, files, progress, ct);
			ExtractFolderFromArchive(archive, "overrides", instance.GameDirectory);
			ExtractFolderFromArchive(archive, "client-overrides", instance.GameDirectory);
			_log("Modrinth 整合包导入完成：" + instance.Name);
			return instance;
		}
		catch
		{
			if (instance != null && Directory.Exists(instance.GameDirectory))
			{
				// MR11：清理失败不能掩盖原始异常——否则用户看到的是"目录删不掉"而不是真正的导入错误。
				try
				{
					Directory.Delete(instance.GameDirectory, recursive: true);
				}
				catch (Exception cleanupError)
				{
					_log("导入失败后未能删除半成品目录（需要用户手动清理）：" + instance.GameDirectory + " → " + cleanupError.Message);
				}
			}
			throw;
		}
	}

	/// <summary>
	/// MR11：按 .mrpack 规范解析 modrinth.index.json。
	///
	/// 抽成可测方法**不是**重写导入器：导入流程原样保留，只是把"规范字段校验"这一步提出来，
	/// 好让它能在离线环境被独立验证（真实导入会联网下载 Minecraft，无法在单测里跑）。
	///
	/// 校验口径：
	///   - formatVersion 必须为 1（缺失按 1 处理，兼容早期包）；未知的额外字段一律忽略；
	///   - dependencies 必须是对象且含 minecraft；
	///   - files 必须存在且是数组（允许空数组）；
	///   - env.client == "unsupported" 的文件按规范跳过；缺 downloads 的文件跳过；
	///   - path 的路径安全检查留给写入时的 GetSafeTargetPath，这里不改写用户给的相对路径。
	/// </summary>
	internal static ModrinthPackManifest ParseModrinthIndex(string json)
	{
		using JsonDocument document = JsonDocument.Parse(json);
		JsonElement root = document.RootElement;

		int formatVersion = ReadInt(root, "formatVersion", 1);
		if (formatVersion != 1)
		{
			throw new InvalidOperationException($"不支持的整合包规范版本：formatVersion={formatVersion}，当前只支持 1。");
		}

		if (!root.TryGetProperty("dependencies", out JsonElement dependencies) || dependencies.ValueKind != JsonValueKind.Object)
		{
			throw new InvalidOperationException("整合包缺少 dependencies 对象（规范要求至少包含 minecraft 版本）。");
		}

		string minecraftVersion = string.Empty;
		string loaderKind = "Vanilla";
		string loaderVersion = string.Empty;
		foreach (JsonProperty item in dependencies.EnumerateObject())
		{
			if (item.NameEquals("minecraft"))
			{
				minecraftVersion = item.Value.GetString() ?? string.Empty;
			}
			else if (item.NameEquals("fabric-loader"))
			{
				loaderKind = "Fabric";
				loaderVersion = item.Value.GetString() ?? string.Empty;
			}
			else if (item.NameEquals("quilt-loader"))
			{
				loaderKind = "Quilt";
				loaderVersion = item.Value.GetString() ?? string.Empty;
			}
			else if (item.NameEquals("neoforge"))
			{
				loaderKind = "NeoForge";
				loaderVersion = item.Value.GetString() ?? string.Empty;
			}
			else if (item.NameEquals("forge"))
			{
				loaderKind = "Forge";
				loaderVersion = item.Value.GetString() ?? string.Empty;
			}
		}

		if (string.IsNullOrWhiteSpace(minecraftVersion))
		{
			throw new InvalidOperationException("整合包 dependencies 缺少 minecraft 版本。");
		}

		if (!root.TryGetProperty("files", out JsonElement filesElement) || filesElement.ValueKind != JsonValueKind.Array)
		{
			throw new InvalidOperationException("整合包缺少 files 数组（规范要求存在，可以是空数组）。");
		}

		var files = new List<ModrinthPackFile>();
		foreach (JsonElement item in filesElement.EnumerateArray())
		{
			string path = ReadString(item, "path");
			List<string> downloads = item.TryGetProperty("downloads", out JsonElement downloadsElement) && downloadsElement.ValueKind == JsonValueKind.Array
				? (from x in downloadsElement.EnumerateArray()
					where x.ValueKind == JsonValueKind.String
					select x.GetString() ?? string.Empty into x
					where x.Length > 0
					select x).ToList()
				: new List<string>();
			JsonElement hashes = item.TryGetProperty("hashes", out JsonElement hashesElement) ? hashesElement : default(JsonElement);
			string sha1 = hashes.ValueKind == JsonValueKind.Object ? ReadString(hashes, "sha1") : string.Empty;
			string sha512 = hashes.ValueKind == JsonValueKind.Object ? ReadString(hashes, "sha512") : string.Empty;

			bool clientSupported = true;
			if (item.TryGetProperty("env", out JsonElement env) && env.ValueKind == JsonValueKind.Object)
			{
				clientSupported = !ReadString(env, "client").Equals("unsupported", StringComparison.OrdinalIgnoreCase);
			}

			if (clientSupported && !string.IsNullOrWhiteSpace(path) && downloads.Count > 0)
			{
				files.Add(new ModrinthPackFile(path, downloads, sha1, sha512));
			}
		}

		string packName = ReadString(root, "name");
		if (string.IsNullOrWhiteSpace(packName))
		{
			// 规范里 name 是必需的；真缺了就退到一个安全名字，避免生成奇怪的游戏目录名。
			packName = "Modrinth 整合包";
		}

		return new ModrinthPackManifest
		{
			FormatVersion = formatVersion,
			PackName = packName,
			MinecraftVersion = minecraftVersion,
			LoaderKind = loaderKind,
			LoaderVersion = loaderVersion,
			Files = files
		};
	}

	private async Task<InstalledLoaderProfile> InstallLoaderAsync(ModLoaderKind kind, GameInstance instance, string mcVersion, string loaderVersion, string javaPath, Action<string> progress)
	{
		MinecraftDownloader downloader = new MinecraftDownloader(_http, _log);
		string gameDir = GetGameDir(instance);
		return kind switch
		{
			ModLoaderKind.Fabric => await new FabricService(_http, gameDir, downloader, _log).InstallFabricProfileAsync(instance, mcVersion, loaderVersion, new Progress<string>(delegate(string msg)
			{
				progress(msg);
			})), 
			ModLoaderKind.Quilt => await new QuiltService(_http, gameDir, downloader, _log).InstallQuiltProfileAsync(instance, mcVersion, loaderVersion, new Progress<string>(delegate(string msg)
			{
				progress(msg);
			})), 
			ModLoaderKind.LegacyFabric => await new LegacyFabricService(_http, gameDir, downloader, _log).InstallFabricProfileAsync(instance, mcVersion, loaderVersion, new Progress<string>(delegate(string msg)
			{
				progress(msg);
			})), 
			ModLoaderKind.Forge => await new ForgeService(_http, gameDir, downloader, _log).InstallProfileAsync(instance, mcVersion, new LoaderVersionEntry
			{
				Version = loaderVersion,
				MavenVersion = mcVersion + "-" + loaderVersion
			}, javaPath, new Progress<string>(delegate(string msg)
			{
				progress(msg);
			})), 
			ModLoaderKind.NeoForge => await new NeoForgeService(_http, gameDir, downloader, _log).InstallProfileAsync(instance, mcVersion, new LoaderVersionEntry
			{
				Version = loaderVersion,
				MavenVersion = loaderVersion
			}, javaPath, new Progress<string>(delegate(string msg)
			{
				progress(msg);
			})), 
			ModLoaderKind.Cleanroom => mcVersion.Equals(CleanroomService.SupportedMinecraftVersion, StringComparison.OrdinalIgnoreCase)
				? await new CleanroomService(_http, gameDir, downloader, _log).InstallProfileAsync(instance, mcVersion, new LoaderVersionEntry
				{
					Version = loaderVersion,
					MavenVersion = loaderVersion
				}, javaPath, new Progress<string>(delegate(string msg)
				{
					progress(msg);
				}))
				: throw new InvalidOperationException($"Cleanroom 仅支持 Minecraft {CleanroomService.SupportedMinecraftVersion}（当前为 {mcVersion}）。"), 
			_ => throw new InvalidOperationException($"不支持的加载器：{kind}"), 
		};
	}

	/// <summary>
	/// MR11：下载一个整合包文件。
	/// 修复点：**哈希校验不通过时换下一个镜像继续试**，而不是直接让整次导入失败——
	/// downloads 里给了多个地址正是为了这种"某个镜像内容不对/被篡改"的情况。
	/// 取消不再被当成可重试的网络错误。
	/// </summary>
	internal async Task DownloadModrinthPackFileAsync(string gameDirectory, ModrinthPackFile file, CancellationToken ct)
	{
		string target = GetSafeTargetPath(gameDirectory, file.Path);
		Directory.CreateDirectory(Path.GetDirectoryName(target));
		string temp = target + ".download";
		Exception lastError = null;
		bool completed = false;
		try
		{
			foreach (string url in file.Downloads)
			{
				lastError = null;
				TryDelete(temp);
				for (int attempt = 1; attempt <= 2; attempt++)
				{
					try
					{
						using HttpResponseMessage response = await _http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, ct);
						response.EnsureSuccessStatusCode();
						await using Stream input = await response.Content.ReadAsStreamAsync(ct);
						await using FileStream output = File.Create(temp);
						await input.CopyToAsync(output, ct);
						lastError = null;
					}
					catch (Exception ex) when ((ex is HttpRequestException || ex is IOException || ex is TaskCanceledException) && !ct.IsCancellationRequested)
					{
						lastError = ex;
						TryDelete(temp);
						if (attempt < 2)
						{
							await Task.Delay(TimeSpan.FromSeconds(attempt), ct);
						}
						continue;
					}
					break;
				}

				if (lastError != null || !File.Exists(temp))
				{
					continue;
				}

				if (!string.IsNullOrWhiteSpace(file.Sha512) && !HashMatches(temp, file.Sha512, SHA512.Create()))
				{
					lastError = new InvalidDataException("SHA512 校验失败：" + file.Path + "（来源 " + url + "）");
					TryDelete(temp);
					continue;
				}

				if (!string.IsNullOrWhiteSpace(file.Sha1) && !HashMatches(temp, file.Sha1, SHA1.Create()))
				{
					lastError = new InvalidDataException("SHA1 校验失败：" + file.Path + "（来源 " + url + "）");
					TryDelete(temp);
					continue;
				}

				File.Move(temp, target, overwrite: true);
				completed = true;
				break;
			}

			if (!completed)
			{
				throw new InvalidOperationException("所有下载地址均失败或哈希校验不通过：" + file.Path, lastError);
			}
		}
		finally
		{
			TryDelete(temp);
		}
	}

	private static void TryDelete(string path)
	{
		try
		{
			if (File.Exists(path))
			{
				File.Delete(path);
			}
		}
		catch
		{
			// 清理失败不应掩盖真正的错误；临时文件留在原地，下一次下载会覆盖。
		}
	}

	private async Task DownloadModrinthPackFilesAsync(string gameDirectory, IReadOnlyList<ModrinthPackFile> files, Action<string> progress, CancellationToken ct)
	{
		if (files.Count != 0)
		{
			int completed = 0;
			progress($"正在并行下载整合包文件：0/{files.Count}，最多同时下载 {6} 个。");
			await Parallel.ForEachAsync(files, new ParallelOptions
			{
				CancellationToken = ct,
				MaxDegreeOfParallelism = 6
			}, async delegate(ModrinthPackFile file, CancellationToken token)
			{
				await DownloadModrinthPackFileAsync(gameDirectory, file, token);
				int value = Interlocked.Increment(ref completed);
				progress($"正在下载整合包文件：{value}/{files.Count}（最近完成：{file.Path}）");
			});
		}
	}

	private string CreateIsolatedGameDirectory(string name)
	{
		string text = new string(name.Select((char ch) => (!Path.GetInvalidFileNameChars().Contains(ch)) ? ch : '_').ToArray()).Trim();
		if (string.IsNullOrWhiteSpace(text))
		{
			text = "imported-pack";
		}
		string text2 = Path.Combine(FindMinecraftRoot(_defaultGameDir), "instances");
		Directory.CreateDirectory(text2);
		string text3 = Path.Combine(text2, text);
		int num = 1;
		while (Directory.Exists(text3))
		{
			text3 = Path.Combine(text2, $"{text} ({num})");
			num++;
		}
		Directory.CreateDirectory(text3);
		return text3;
	}

	private static string FindMinecraftRoot(string path)
	{
		DirectoryInfo directoryInfo = new DirectoryInfo(path);
		while (directoryInfo?.Parent != null)
		{
			if (directoryInfo.Name.Equals("instances", StringComparison.OrdinalIgnoreCase))
			{
				return directoryInfo.Parent.FullName;
			}
			directoryInfo = directoryInfo.Parent;
		}
		return path;
	}

	private static string GetUpgradeBackupDirectory(GameInstance instance)
	{
		return Path.Combine(InstanceIsolationService.GetMinecraftRoot(instance.GameDirectory), "backups", "modpack-upgrades");
	}

	private static (ModLoaderKind Kind, string Version) ParseCurseForgeLoader(string loaderId)
	{
		int num = loaderId.IndexOf('-');
		if (num <= 0 || num == loaderId.Length - 1)
		{
			throw new InvalidDataException("无法识别 CurseForge 加载器：" + loaderId);
		}
		string value = loaderId.Substring(0, num);
		string item = loaderId.Substring(num + 1);
		if (!ModLoaderInfo.TryParse(value, out var kind) || kind == ModLoaderKind.OptiFine)
		{
			throw new InvalidDataException("不支持的 CurseForge 加载器：" + loaderId);
		}
		return (Kind: kind, Version: item);
	}

	internal static string GetSafeTargetPath(string targetDirectory, string relativePath)
	{
		string fullPath = Path.GetFullPath(targetDirectory);
		string fullPath2 = Path.GetFullPath(Path.Combine(fullPath, relativePath.Replace('/', Path.DirectorySeparatorChar)));
		string value = (fullPath.EndsWith(Path.DirectorySeparatorChar) ? fullPath : (fullPath + Path.DirectorySeparatorChar));
		StringComparison comparisonType = (OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal);
		if (!fullPath2.StartsWith(value, comparisonType))
		{
			throw new InvalidDataException("整合包包含不安全的文件路径：" + relativePath);
		}
		return fullPath2;
	}

	private static bool HashMatches(string path, string expected, HashAlgorithm algorithm)
	{
		using (algorithm)
		{
			using FileStream inputStream = File.OpenRead(path);
			return Convert.ToHexString(algorithm.ComputeHash(inputStream)).Equals(expected, StringComparison.OrdinalIgnoreCase);
		}
	}

	private string GetGameDir(GameInstance instance)
	{
		if (!string.IsNullOrWhiteSpace(instance.GameDirectory))
		{
			return instance.GameDirectory;
		}
		return _defaultGameDir;
	}

	private static void AddFolderToArchive(ZipArchive archive, string baseDir, string folderName, string entryPrefix)
	{
		string text = Path.Combine(baseDir, folderName);
		if (!Directory.Exists(text))
		{
			return;
		}
		foreach (string item in Directory.EnumerateFiles(text, "*", SearchOption.AllDirectories))
		{
			string relative = Path.GetRelativePath(text, item).Replace('\\', '/');
			if (IsSensitiveExportFile(relative)) continue;
			string entryName = entryPrefix + "/" + relative;
			archive.CreateEntryFromFile(item, entryName);
		}
	}

	/// <summary>W3-2 R9：导出实例包时跳过常见凭据/令牌文件（不把账号机密带进 .mcm/.mrpack）。</summary>
	internal static bool IsSensitiveExportFile(string relativePath)
	{
		string name = Path.GetFileName((relativePath ?? string.Empty).Replace('\\', '/')).ToLowerInvariant();
		if (name is "accounts.json" or "account.json" or "credentials.json" or "tokens.json" or "token.json" or "secrets.json" or "authlib-injector.json" or "launcher_accounts.json" or "launcher_accounts.json.bak") return true;
		return name.EndsWith(".token", StringComparison.Ordinal) || name.EndsWith(".key", StringComparison.Ordinal)
			|| name.EndsWith(".pfx", StringComparison.Ordinal) || name.EndsWith(".p12", StringComparison.Ordinal);
	}

	private static void ExtractFolderFromArchive(ZipArchive archive, string entryPrefix, string targetDir)
	{
		string fullPath = Path.GetFullPath(targetDir);
		string value = (fullPath.EndsWith(Path.DirectorySeparatorChar) ? fullPath : (fullPath + Path.DirectorySeparatorChar));
		StringComparison comparisonType = (OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal);
		foreach (ZipArchiveEntry entry in archive.Entries)
		{
			if (!entry.FullName.StartsWith(entryPrefix + "/", StringComparison.OrdinalIgnoreCase))
			{
				continue;
			}
			string text = entry.FullName.Substring(entryPrefix.Length + 1);
			if (!string.IsNullOrWhiteSpace(text) && !text.EndsWith('/'))
			{
				string fullPath2 = Path.GetFullPath(Path.Combine(fullPath, text.Replace('/', Path.DirectorySeparatorChar)));
				if (!fullPath2.StartsWith(value, comparisonType))
				{
					throw new InvalidDataException("实例包包含不安全的文件路径：" + entry.FullName);
				}
				Directory.CreateDirectory(Path.GetDirectoryName(fullPath2));
				entry.ExtractToFile(fullPath2, overwrite: true);
			}
		}
	}

	private async Task<string> ResolveJavaForVersionAsync(string minecraftVersion, Action<string> progress, CancellationToken ct)
	{
		try
		{
			JavaInstallation javaInstallation = JavaLocator.MatchForMinecraftVersion(await JavaLocator.ScanAsync(_log), minecraftVersion, _log);
			if (javaInstallation != null)
			{
				return javaInstallation.JavaPath;
			}
			int requiredJavaMajor = JavaVersionMatcher.GetRequiredJavaMajor(minecraftVersion, _log);
			progress($"未找到 Java {requiredJavaMajor}，正在自动下载...");
			return (await new JavaRuntimeService(_http, _log).InstallAsync(requiredJavaMajor, new Progress<JavaRuntimeProgress>(delegate(JavaRuntimeProgress value)
			{
				progress(value.Message);
			}), ct)).JavaPath;
		}
		catch (Exception ex) when (!(ex is OperationCanceledException))
		{
			throw new InvalidOperationException("无法准备整合包所需 Java：" + ex.Message, ex);
		}
	}

	private static string ReadString(JsonElement element, string name)
	{
		if (element.ValueKind != JsonValueKind.Object || !element.TryGetProperty(name, out var value) || value.ValueKind != JsonValueKind.String)
		{
			return string.Empty;
		}
		return value.GetString() ?? string.Empty;
	}

	private static int ReadInt(JsonElement element, string name, int fallback)
	{
		if (element.ValueKind != JsonValueKind.Object || !element.TryGetProperty(name, out var value) || !value.TryGetInt32(out var value2))
		{
			return fallback;
		}
		return value2;
	}

	private static ModpackInstallation? ReadModpack(JsonElement root)
	{
		if (!root.TryGetProperty("Modpack", out var value) || value.ValueKind != JsonValueKind.Object)
		{
			return null;
		}
		try
		{
			return JsonSerializer.Deserialize<ModpackInstallation>(value.GetRawText(), JsonUtil.Options);
		}
		catch (JsonException)
		{
			return null;
		}
	}

	private static void AddFileToArchive(ZipArchive archive, string root, string relativePath, string? entryNameOverride = null)
	{
		string text = Path.Combine(root, relativePath);
		if (File.Exists(text))
		{
			archive.CreateEntryFromFile(text, entryNameOverride ?? relativePath, CompressionLevel.Fastest);
		}
	}

	private static void ExtractFileFromArchive(ZipArchive archive, string entryName, string outputPath)
	{
		ZipArchiveEntry entry = archive.GetEntry(entryName);
		if (entry != null)
		{
			Directory.CreateDirectory(Path.GetDirectoryName(outputPath));
			entry.ExtractToFile(outputPath, overwrite: true);
		}
	}

	internal static string SanitizeFileName(string value)
	{
		char[] invalid = Path.GetInvalidFileNameChars();
		string text = new string(value.Where((char ch) => !invalid.Contains(ch)).ToArray()).Trim();
		if (!string.IsNullOrWhiteSpace(text))
		{
			return text;
		}
		return "modpack";
	}

	private static string FormatSize(long bytes)
	{
		string[] array = new string[4] { "B", "KB", "MB", "GB" };
		double num = bytes;
		int num2 = 0;
		while (num >= 1024.0 && num2 < array.Length - 1)
		{
			num /= 1024.0;
			num2++;
		}
		if (num2 == 0)
		{
			return $"{bytes} B";
		}
		return $"{num:0.##} {array[num2]}";
	}
}
