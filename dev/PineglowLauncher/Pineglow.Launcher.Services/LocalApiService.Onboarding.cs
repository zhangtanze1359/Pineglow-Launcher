using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 首次打开：扫描本机已有游戏目录，供「接管已有游戏」只登记、不搬文件。
/// 扫描范围刻意保守：已知默认目录 + 用户目录/桌面/文档下一层常见启动器目录，
/// 不做全盘遍历，避免首次打开因为扫盘卡住。
/// <para>
/// S1-02：除 <c>.minecraft</c> / PCL2 / HMCL 外，还识别 Prism / MultiMC 的
/// <c>instances\&lt;名字&gt;\.minecraft</c> 与 Modrinth App 的 <c>profiles\&lt;名字&gt;</c>。
/// 这些实例的版本文件由对方启动器共享存放，接管后需「补齐实例运行文件」，
/// 但 Mod、存档与配置可以直接沿用。识别逻辑在 <see cref="LauncherInstanceScanner"/>。
/// </para>
/// </summary>
public static partial class LocalApiService
{
	private sealed record OnboardingCandidate(
		string Path,
		string Kind,
		int VersionCount,
		bool HasAssets,
		bool HasLibraries,
		bool IsDefault,
		string MinecraftVersion,
		string LoaderType,
		string LoaderVersion,
		bool NeedsRuntimeFiles);

	private static async Task HandleOnboardingScanAsync(HttpListenerResponse response)
	{
		string defaultDir = PlatformPaths.GetDefaultMinecraftDirectory();
		List<OnboardingCandidate> candidates = new List<OnboardingCandidate>();
		HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

		void Consider(string? path, string kind, DetectedLauncherInstance? detected = null)
		{
			if (string.IsNullOrWhiteSpace(path)) return;
			string full;
			try { full = Path.GetFullPath(path); }
			catch { return; }
			if (!Directory.Exists(full)) return;
			if (!seen.Add(full)) return;
			// 只接受 Minecraft 目录形态：有 versions 或 assets，避免把普通文件夹列出来。
			// 他家启动器的实例目录没有 versions/assets（版本文件在对方数据目录里共享），
			// 所以只要识别出了实例就放行，靠 needsRuntimeFiles 告诉前端后续要补齐。
			bool hasVersions = Directory.Exists(Path.Combine(full, "versions"));
			bool hasAssets = Directory.Exists(Path.Combine(full, "assets"));
			if (!hasVersions && !hasAssets && detected == null) return;
			int versionCount = 0;
			try { versionCount = VersionResolver.ListLocalVersions(full).Count; }
			catch { /* 目录不可读时按 0 个版本展示，接管后仍可修复 */ }
			candidates.Add(new OnboardingCandidate(
				full,
				kind,
				versionCount,
				hasAssets,
				Directory.Exists(Path.Combine(full, "libraries")),
				string.Equals(full, defaultDir, StringComparison.OrdinalIgnoreCase),
				detected?.MinecraftVersion ?? string.Empty,
				detected?.LoaderType ?? string.Empty,
				detected?.LoaderVersion ?? string.Empty,
				detected != null && !hasVersions));
		}

		Consider(defaultDir, "minecraft");
		Consider(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".minecraft"), "minecraft");

		string[] roots =
		{
			Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
			Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
			Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
			Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
			Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
		};
		foreach (string root in roots.Where(r => !string.IsNullOrWhiteSpace(r)).Distinct(StringComparer.OrdinalIgnoreCase))
		{
			// 常见启动器自己的目录 / 子目录里的 .minecraft。
			Consider(Path.Combine(root, ".minecraft"), "minecraft");
			Consider(Path.Combine(root, "PCL", ".minecraft"), "pcl2");
			Consider(Path.Combine(root, "Plain Craft Launcher 2", ".minecraft"), "pcl2");
			Consider(Path.Combine(root, "HMCL", ".minecraft"), "hmcl");

			// 他家启动器：数据目录下按实例展开（Prism / MultiMC / Modrinth App）。
			ConsiderLauncherInstances(root, Consider);

			try
			{
				foreach (string child in Directory.EnumerateDirectories(root).Take(120))
				{
					string name = Path.GetFileName(child);
					if (name.Equals(".minecraft", StringComparison.OrdinalIgnoreCase))
					{
						Consider(child, "minecraft");
						continue;
					}
					Consider(Path.Combine(child, ".minecraft"), GuessKind(name));
					// 部分启动器把版本直接放在自己的目录下。
					if (File.Exists(Path.Combine(child, "hmcl.json"))) Consider(child, "hmcl");
					if (Directory.Exists(Path.Combine(child, "PCL"))) Consider(Path.Combine(child, "PCL"), "pcl2");
				}
			}
			catch
			{
				// 权限不足 / 目录被占用：跳过这个根目录，不影响其它候选。
			}
		}

		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			defaultDirectory = defaultDir,
			candidates = candidates
				.OrderByDescending(c => c.IsDefault)
				.ThenByDescending(c => c.VersionCount)
				.ThenBy(c => c.Path, StringComparer.OrdinalIgnoreCase)
				.Select(c => new
				{
					path = c.Path,
					kind = c.Kind,
					versionCount = c.VersionCount,
					hasAssets = c.HasAssets,
					hasLibraries = c.HasLibraries,
					isDefault = c.IsDefault,
					minecraftVersion = c.MinecraftVersion,
					loaderType = c.LoaderType,
					loaderVersion = c.LoaderVersion,
					needsRuntimeFiles = c.NeedsRuntimeFiles,
					complete = c.HasAssets && c.HasLibraries && c.VersionCount > 0
				})
		});
	}

	/// <summary>把一个根目录下所有已知他家启动器数据目录展开成实例候选。</summary>
	private static void ConsiderLauncherInstances(string root, Action<string?, string, DetectedLauncherInstance?> consider)
	{
		foreach ((string directoryName, string kind) in LauncherInstanceScanner.KnownDataDirectories)
		{
			string dataDirectory = Path.Combine(root, directoryName);
			if (!Directory.Exists(dataDirectory))
			{
				continue;
			}

			IReadOnlyList<DetectedLauncherInstance> instances = kind == LauncherInstanceScanner.KindModrinth
				? LauncherInstanceScanner.ScanModrinthProfiles(dataDirectory)
				: LauncherInstanceScanner.ScanMultiMcFamily(dataDirectory, kind);
			foreach (DetectedLauncherInstance instance in instances)
			{
				consider(instance.GameDirectory, instance.Kind, instance);
			}
		}
	}

	private static string GuessKind(string directoryName)
	{
		string name = directoryName.ToLowerInvariant();
		if (name.Contains("hmcl")) return "hmcl";
		if (name.Contains("pcl") || name.Contains("plain craft")) return "pcl2";
		if (name.Contains("prism")) return "prism";
		if (name.Contains("multimc")) return "multimc";
		if (name.Contains("modrinth")) return "modrinth";
		if (name.Contains("curseforge")) return "curseforge";
		return "minecraft";
	}
}
