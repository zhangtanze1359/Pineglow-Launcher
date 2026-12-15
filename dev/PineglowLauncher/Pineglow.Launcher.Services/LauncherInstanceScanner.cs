using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 从别的启动器目录里识别出来的一个可接管实例。
/// <para>
/// <see cref="GameDirectory"/> 是可以直接交给 <c>POST /api/instances/register</c> 的目录：
/// Prism / MultiMC 是实例内部的 <c>.minecraft</c>，Modrinth App 是 profile 目录本身。
/// 版本与加载器来自对方启动器的元数据（<c>mmc-pack.json</c> / <c>profile.json</c>），
/// **只读**，不修改对方目录。
/// </para>
/// </summary>
public sealed record DetectedLauncherInstance(
	string GameDirectory,
	string Kind,
	string InstanceName,
	string MinecraftVersion,
	string LoaderType,
	string LoaderVersion);

/// <summary>
/// 他家启动器实例识别（S1-02）。
/// <para>
/// 只做「读元数据 + 定位游戏目录」这一层，纯函数 + 只读文件枚举，便于单测；
/// 是否接管、如何补齐运行文件仍由 onboarding 与实例注册流程决定。
/// </para>
/// <para>
/// 已知布局：
/// <list type="bullet">
/// <item>Prism Launcher：数据目录 <c>%APPDATA%\PrismLauncher</c>，实例在 <c>instances\&lt;名字&gt;\.minecraft</c>，
/// 元数据在实例目录的 <c>mmc-pack.json</c>（components 里 <c>net.minecraft</c> 等）。</item>
/// <item>MultiMC：同上，数据目录 <c>%APPDATA%\MultiMC</c>。</item>
/// <item>Modrinth App：数据目录 <c>%APPDATA%\com.modrinth.theseus</c>，实例在 <c>profiles\&lt;名字&gt;</c>，
/// 元数据在 <c>profile.json</c>（<c>game_version</c> / <c>loader</c> / <c>loader_version</c>）。</item>
/// </list>
/// 注意：Prism / MultiMC 的实例 <c>.minecraft</c> 通常**没有** <c>versions</c> 与 <c>assets</c>（这些在数据目录里共享），
/// 所以接管后仍需要「补齐实例运行文件」；这里的职责只是把 Mod、存档和配置认出来。
/// </para>
/// </summary>
public static class LauncherInstanceScanner
{
	public const string KindPrism = "prism";
	public const string KindMultiMc = "multimc";
	public const string KindModrinth = "modrinth";

	private const int MaxInstances = 200;

	/// <summary>Windows 上常见的 Prism / MultiMC / Modrinth 数据目录名（相对 %APPDATA% 或用户目录）。</summary>
	public static readonly IReadOnlyList<(string DirectoryName, string Kind)> KnownDataDirectories = new[]
	{
		("PrismLauncher", KindPrism),
		("PrismLauncher Beta", KindPrism),
		("MultiMC", KindMultiMc),
		("MultiMC5", KindMultiMc),
		("com.modrinth.theseus", KindModrinth),
		("ModrinthApp", KindModrinth),
	};

	/// <summary>扫描 Prism / MultiMC 数据目录下的全部实例（只返回实例 <c>.minecraft</c> 已存在的）。</summary>
	public static IReadOnlyList<DetectedLauncherInstance> ScanMultiMcFamily(string dataDirectory, string kind)
	{
		List<DetectedLauncherInstance> result = new List<DetectedLauncherInstance>();
		string instancesDir = Path.Combine(dataDirectory, "instances");
		if (!Directory.Exists(instancesDir))
		{
			return result;
		}

		foreach (string instanceDir in EnumerateDirectoriesSafe(instancesDir))
		{
			string gameDir = Path.Combine(instanceDir, ".minecraft");
			if (!Directory.Exists(gameDir))
			{
				// 实例还没启动过：没有可接管的内容，不制造空候选。
				continue;
			}

			(string mcVersion, string loaderType, string loaderVersion) = ReadMmcPack(Path.Combine(instanceDir, "mmc-pack.json"));
			string name = ReadInstanceName(instanceDir) ?? Path.GetFileName(instanceDir);
			result.Add(new DetectedLauncherInstance(
				Path.GetFullPath(gameDir),
				kind,
				name,
				mcVersion,
				loaderType,
				loaderVersion));
		}

		return result;
	}

	/// <summary>扫描 Modrinth App 的 profiles 目录。</summary>
	public static IReadOnlyList<DetectedLauncherInstance> ScanModrinthProfiles(string dataDirectory)
	{
		List<DetectedLauncherInstance> result = new List<DetectedLauncherInstance>();
		string profilesDir = Path.Combine(dataDirectory, "profiles");
		if (!Directory.Exists(profilesDir))
		{
			return result;
		}

		foreach (string profileDir in EnumerateDirectoriesSafe(profilesDir))
		{
			if (!LooksLikeGameDirectory(profileDir) && !File.Exists(Path.Combine(profileDir, "profile.json")))
			{
				continue;
			}

			(string mcVersion, string loaderType, string loaderVersion, string name) =
				ReadModrinthProfile(Path.Combine(profileDir, "profile.json"));
			result.Add(new DetectedLauncherInstance(
				Path.GetFullPath(profileDir),
				KindModrinth,
				string.IsNullOrWhiteSpace(name) ? Path.GetFileName(profileDir) : name,
				mcVersion,
				loaderType,
				loaderVersion));
		}

		return result;
	}

	/// <summary>解析 <c>mmc-pack.json</c> 的 components；文件缺失或格式不对时返回空值。</summary>
	public static (string MinecraftVersion, string LoaderType, string LoaderVersion) ReadMmcPack(string path)
	{
		if (!File.Exists(path))
		{
			return (string.Empty, string.Empty, string.Empty);
		}

		string json;
		try
		{
			json = File.ReadAllText(path);
		}
		catch
		{
			return (string.Empty, string.Empty, string.Empty);
		}

		return ParseMmcPack(json);
	}

	/// <summary>纯解析：components[].uid / version → (MC 版本, 加载器, 加载器版本)。</summary>
	public static (string MinecraftVersion, string LoaderType, string LoaderVersion) ParseMmcPack(string? json)
	{
		string mcVersion = string.Empty;
		string loaderType = string.Empty;
		string loaderVersion = string.Empty;
		if (string.IsNullOrWhiteSpace(json))
		{
			return (mcVersion, loaderType, loaderVersion);
		}

		try
		{
			using JsonDocument document = JsonDocument.Parse(json);
			if (!document.RootElement.TryGetProperty("components", out JsonElement components)
				|| components.ValueKind != JsonValueKind.Array)
			{
				return (mcVersion, loaderType, loaderVersion);
			}

			foreach (JsonElement component in components.EnumerateArray())
			{
				string uid = GetString(component, "uid")?.Trim().ToLowerInvariant() ?? string.Empty;
				string version = GetString(component, "version")?.Trim() ?? string.Empty;
				switch (uid)
				{
					case "net.minecraft":
						mcVersion = version;
						break;
					case "net.fabricmc.fabric-loader":
						loaderType = ModLoaderInfo.DisplayName(ModLoaderKind.Fabric);
						loaderVersion = version;
						break;
					case "org.quiltmc.quilt-loader":
						loaderType = ModLoaderInfo.DisplayName(ModLoaderKind.Quilt);
						loaderVersion = version;
						break;
					case "net.minecraftforge":
						loaderType = ModLoaderInfo.DisplayName(ModLoaderKind.Forge);
						loaderVersion = version;
						break;
					case "net.neoforged":
						loaderType = ModLoaderInfo.DisplayName(ModLoaderKind.NeoForge);
						loaderVersion = version;
						break;
				}
			}
		}
		catch
		{
			// 对方启动器的文件可能被写坏 / 正在写：按「没有元数据」处理，不影响其它候选。
		}

		return (mcVersion, loaderType, loaderVersion);
	}

	/// <summary>解析 Modrinth App 的 <c>profile.json</c>。</summary>
	public static (string MinecraftVersion, string LoaderType, string LoaderVersion, string Name) ReadModrinthProfile(string path)
	{
		if (!File.Exists(path))
		{
			return (string.Empty, string.Empty, string.Empty, string.Empty);
		}

		string json;
		try
		{
			json = File.ReadAllText(path);
		}
		catch
		{
			return (string.Empty, string.Empty, string.Empty, string.Empty);
		}

		return ParseModrinthProfile(json);
	}

	/// <summary>纯解析：兼容字符串与对象两种字段形态（不同版本 Modrinth App 写法不一致）。</summary>
	public static (string MinecraftVersion, string LoaderType, string LoaderVersion, string Name) ParseModrinthProfile(string? json)
	{
		string mcVersion = string.Empty;
		string loaderType = string.Empty;
		string loaderVersion = string.Empty;
		string name = string.Empty;
		if (string.IsNullOrWhiteSpace(json))
		{
			return (mcVersion, loaderType, loaderVersion, name);
		}

		try
		{
			using JsonDocument document = JsonDocument.Parse(json);
			JsonElement root = document.RootElement;
			mcVersion = ReadScalarOrId(root, "game_version") ?? string.Empty;
			loaderVersion = ReadScalarOrId(root, "loader_version") ?? string.Empty;
			name = GetString(root, "name")?.Trim() ?? string.Empty;
			string loader = ReadScalarOrId(root, "loader")?.Trim().ToLowerInvariant() ?? string.Empty;
			loaderType = loader switch
			{
				"fabric" => ModLoaderInfo.DisplayName(ModLoaderKind.Fabric),
				"quilt" => ModLoaderInfo.DisplayName(ModLoaderKind.Quilt),
				"forge" => ModLoaderInfo.DisplayName(ModLoaderKind.Forge),
				"neoforge" => ModLoaderInfo.DisplayName(ModLoaderKind.NeoForge),
				"optifine" => ModLoaderInfo.DisplayName(ModLoaderKind.OptiFine),
				"cleanroom" => ModLoaderInfo.DisplayName(ModLoaderKind.Cleanroom),
				"legacyfabric" or "legacy-fabric" or "legacy_fabric" => ModLoaderInfo.DisplayName(ModLoaderKind.LegacyFabric),
				_ => string.Empty,
			};
		}
		catch
		{
		}

		return (mcVersion, loaderType, loaderVersion, name);
	}

	/// <summary>目录里是否已经出现游戏内容（用于容忍没有 profile.json 的旧版本）。</summary>
	public static bool LooksLikeGameDirectory(string directory)
	{
		if (!Directory.Exists(directory))
		{
			return false;
		}

		foreach (string marker in new[] { "mods", "saves", "resourcepacks", "shaderpacks", "versions", "assets" })
		{
			if (Directory.Exists(Path.Combine(directory, marker)))
			{
				return true;
			}
		}

		return File.Exists(Path.Combine(directory, "options.txt"))
			|| File.Exists(Path.Combine(directory, "config"));
	}

	private static IEnumerable<string> EnumerateDirectoriesSafe(string root)
	{
		try
		{
			return Directory.EnumerateDirectories(root).Take(MaxInstances).ToArray();
		}
		catch
		{
			return Array.Empty<string>();
		}
	}

	/// <summary>读 <c>instance.cfg</c> 里的 <c>name=</c>（Prism / MultiMC 的自定义显示名）。</summary>
	private static string? ReadInstanceName(string instanceDirectory)
	{
		string cfg = Path.Combine(instanceDirectory, "instance.cfg");
		if (!File.Exists(cfg))
		{
			return null;
		}

		try
		{
			foreach (string line in File.ReadLines(cfg).Take(80))
			{
				if (line.StartsWith("name=", StringComparison.OrdinalIgnoreCase))
				{
					string value = line.Substring("name=".Length).Trim();
					return string.IsNullOrWhiteSpace(value) ? null : value;
				}
			}
		}
		catch
		{
		}

		return null;
	}

	private static string? ReadScalarOrId(JsonElement root, string property)
	{
		if (!root.TryGetProperty(property, out JsonElement element))
		{
			return null;
		}

		if (element.ValueKind == JsonValueKind.String)
		{
			return element.GetString();
		}

		if (element.ValueKind == JsonValueKind.Object)
		{
			foreach (string key in new[] { "id", "version", "name" })
			{
				if (element.TryGetProperty(key, out JsonElement inner) && inner.ValueKind == JsonValueKind.String)
				{
					return inner.GetString();
				}
			}
		}

		return null;
	}

	private static string? GetString(JsonElement element, string property)
	{
		return element.TryGetProperty(property, out JsonElement value) && value.ValueKind == JsonValueKind.String
			? value.GetString()
			: null;
	}
}
