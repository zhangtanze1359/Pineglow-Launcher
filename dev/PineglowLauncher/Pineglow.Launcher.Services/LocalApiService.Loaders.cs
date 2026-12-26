using System;
using System.IO;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 加载器版本列表与“为一个已安装版本装加载器”。
/// 复用 InstancePackService 已在用的 Fabric/Quilt/Forge/NeoForge 服务，
/// 避免新建配置和整合包导入走两套加载器安装逻辑。
/// </summary>
public static partial class LocalApiService
{
	private static async Task<InstalledLoaderProfile> InstallCleanroomAsync(
		GameInstance instance, string mcVersion, string loaderVersion, string? javaPath, MinecraftDownloader downloader)
	{
		if (!string.Equals(mcVersion, CleanroomService.SupportedMinecraftVersion, StringComparison.OrdinalIgnoreCase))
		{
			throw new InvalidOperationException(
				$"Cleanroom 仅支持 Minecraft {CleanroomService.SupportedMinecraftVersion}（当前为 {mcVersion}），不下载也不拼接其他版本的安装包。");
		}
		return await new CleanroomService(Outbound.Api, instance.GameDirectory, downloader, LauncherLog.Info)
			.InstallProfileAsync(instance, mcVersion, new LoaderVersionEntry { Version = loaderVersion, MavenVersion = loaderVersion }, javaPath ?? string.Empty, new Progress<string>());
	}

	private static async Task HandleListLoadersAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		string type = (request.QueryString["type"] ?? "fabric").Trim();
		string minecraftVersion = (request.QueryString["minecraftVersion"] ?? string.Empty).Trim();
		if (string.IsNullOrWhiteSpace(minecraftVersion))
		{
			throw new InvalidOperationException("请先选择 Minecraft 版本。");
		}
		if (!ModLoaderInfo.TryParse(type, out ModLoaderKind kind))
		{
			throw new InvalidOperationException("不支持的加载器：" + type);
		}

		string gameDir = PlatformPaths.GetDefaultMinecraftDirectory();
		MinecraftDownloader downloader = new MinecraftDownloader(Outbound.Download, LauncherLog.Info);
		using CancellationTokenSource cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
		List<LoaderVersionEntry> entries = await ListLoaderEntriesAsync(kind, minecraftVersion, gameDir, downloader);
		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			type = kind.ToString(),
			minecraftVersion,
			versions = entries.Select(v => new
			{
				version = v.Version,
				stable = v.Stable,
				mavenVersion = v.MavenVersion ?? v.Version
			})
		});
	}

	private static async Task<List<LoaderVersionEntry>> ListLoaderEntriesAsync(
		ModLoaderKind kind, string minecraftVersion, string gameDir, MinecraftDownloader downloader)
	{
		return kind switch
		{
			ModLoaderKind.Fabric => await new FabricService(Outbound.Api, gameDir, downloader, LauncherLog.Info)
				.GetLoaderVersionEntriesAsync(minecraftVersion),
			ModLoaderKind.Quilt => await new QuiltService(Outbound.Api, gameDir, downloader, LauncherLog.Info)
				.GetLoaderVersionEntriesAsync(minecraftVersion),
			ModLoaderKind.Forge => await new ForgeService(Outbound.Api, gameDir, downloader, LauncherLog.Info)
				.GetLoaderVersionEntriesAsync(minecraftVersion),
			ModLoaderKind.NeoForge => await new NeoForgeService(Outbound.Api, gameDir, downloader, LauncherLog.Info)
				.GetLoaderVersionEntriesAsync(minecraftVersion),
			// T-73：OptiFine 只读清单（官方渠道，不下载不安装）
			ModLoaderKind.OptiFine => await new OptiFineService(Outbound.Api, LauncherLog.Info)
				.GetVersionEntriesAsync(minecraftVersion),
			// T-83：Cleanroom（仅 1.12.2；Forge 同构 installer）
			ModLoaderKind.Cleanroom => await new CleanroomService(Outbound.Api, gameDir, downloader, LauncherLog.Info)
				.GetLoaderVersionEntriesAsync(minecraftVersion),
			// T-84：Legacy Fabric（同 Fabric 三段 meta，官方 legacyfabric meta）
			ModLoaderKind.LegacyFabric => await new LegacyFabricService(Outbound.Api, gameDir, downloader, LauncherLog.Info)
				.GetLoaderVersionEntriesAsync(minecraftVersion),
			_ => throw new InvalidOperationException("不支持的加载器：" + kind)
		};
	}

	/// <summary>
	/// T-73：GET /api/loaders/availability?minecraftVersion=&lt;ver&gt;
	/// 并发拉五源 + 单源隔离 + 短 TTL 缓存（LoaderAvailabilityService）；整体只读不安装。
	/// </summary>
	private static async Task HandleLoaderAvailabilityAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		string minecraftVersion = (request.QueryString["minecraftVersion"] ?? string.Empty).Trim();
		if (string.IsNullOrWhiteSpace(minecraftVersion))
		{
			throw new InvalidOperationException("请先选择 Minecraft 版本。");
		}

		LoaderAvailabilityService service = Host.Domains.LoaderAvailability ??= new LoaderAvailabilityService(
			(kind, ver, ct) => ListLoaderEntriesAsync(
				kind, ver, PlatformPaths.GetDefaultMinecraftDirectory(),
				new MinecraftDownloader(Outbound.Download, LauncherLog.Info)));

		ModLoaderKind[] kinds =
		{
			ModLoaderKind.Fabric, ModLoaderKind.Forge, ModLoaderKind.NeoForge, ModLoaderKind.Quilt, ModLoaderKind.OptiFine
		};
		string[] keys = { "fabric", "forge", "neoforge", "quilt", "optifine" };

		using CancellationTokenSource cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
		LoaderAvailabilityService.Item[] items = await Task.WhenAll(kinds.Select(async kind =>
		{
			try
			{
				return await service.GetAsync(kind, minecraftVersion, cts.Token)
					.WaitAsync(TimeSpan.FromSeconds(30), cts.Token)
					.ConfigureAwait(false);
			}
			catch (Exception ex)
			{
				return new LoaderAvailabilityService.Item("error", string.Empty, false, 0, ex.Message);
			}
		}));

		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			minecraftVersion,
			checkedAt = DateTimeOffset.UtcNow.ToString("o"),
			loaders = new
			{
				fabric = AvailabilityJson(items[0]),
				forge = AvailabilityJson(items[1]),
				neoforge = AvailabilityJson(items[2]),
				quilt = AvailabilityJson(items[3]),
				optifine = AvailabilityJson(items[4])
			}
		});
		_ = keys;
	}

	private static object AvailabilityJson(LoaderAvailabilityService.Item item) => new
	{
		status = item.Status,
		latestBuild = item.LatestBuild,
		stable = item.Stable,
		buildCount = item.BuildCount,
		reason = item.Reason
	};

	private static async Task HandleInstallLoaderAsync(HttpListenerRequest request, HttpListenerResponse response, string instanceId)
	{
		using System.Text.Json.JsonDocument body = await ReadBodyAsync(request);
		string type = JsonUtil.GetString(body.RootElement, "loaderType")?.Trim() ?? string.Empty;
		string loaderVersion = JsonUtil.GetString(body.RootElement, "loaderVersion")?.Trim() ?? string.Empty;
		if (!ModLoaderInfo.TryParse(type, out ModLoaderKind kind))
		{
			throw new InvalidOperationException("请选择 Fabric / Forge / NeoForge / Quilt。");
		}

		RequestScope scope = BeginWriteScope(instanceId, new ScopeWording
		{
			Busy = pid => $"该配置正在运行（进程 {pid}），请先退出游戏再安装加载器。"
		});
		AppConfig config = scope.Config;
		GameInstance instance = scope.Instance!;
		string mcVersion = instance.BaseMinecraftVersion;
		if (string.IsNullOrWhiteSpace(mcVersion)) mcVersion = instance.MinecraftVersion;
		if (string.IsNullOrWhiteSpace(mcVersion))
		{
			throw new InvalidOperationException("该配置还没有关联游戏版本，请先安装版本。");
		}
		if (!VersionResolver.ListLocalVersions(scope.GameDirectory).Contains(mcVersion, StringComparer.OrdinalIgnoreCase))
		{
			throw new InvalidOperationException("游戏版本 " + mcVersion + " 还没有安装，请先到下载页安装。");
		}
		if (string.IsNullOrWhiteSpace(loaderVersion))
		{
			List<LoaderVersionEntry> entries = await ListLoaderEntriesAsync(
				kind, mcVersion, scope.GameDirectory, new MinecraftDownloader(Outbound.Download, LauncherLog.Info));
			loaderVersion = entries.FirstOrDefault()?.Version ?? throw new InvalidOperationException("没有找到兼容的加载器版本。");
		}

		(string? javaPath, _) = await FindLaunchJavaAsync(config, instance, mcVersion);
		string gameDir = scope.GameDirectory;
		MinecraftDownloader downloader = new MinecraftDownloader(Outbound.Download, LauncherLog.Info);
		// W2-3 补口：加载器安装会改实例的启动 profile（loaders/metadata），装坏了很难手回。
		// 与「版本安装前自动恢复点」同一策略：装之前先落一个恢复点；恢复点失败不阻塞安装。
		// 加载器安装只改 versions/ 与 launcher_profiles.json：先做**定向备份**（几 MB，永不触发上限），
		// 整份实例快照在真实实例上会被 512MB/20000 文件上限挡住（真机实测）。
		string? loaderScopedBackupId = null;
		string? loaderRecoverySkipReason = null;
		try
		{
			(string id, ScopedBackup.ScopeManifest manifest) = ScopedBackup.Create(
				gameDir, RecoveryScopedRootFor(instanceId), "loader-" + DateTimeOffset.UtcNow.ToString("yyyyMMdd-HHmmssfff"),
				new[] { "versions", "launcher_profiles.json" }, DateTimeOffset.UtcNow);
			loaderScopedBackupId = id;
			LauncherLog.Info("[recovery] 加载器定向备份 " + id + "（files=" + manifest.FileCount + " bytes=" + manifest.TotalBytes + "）");
		}
		catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException or DirectoryNotFoundException)
		{
			loaderRecoverySkipReason = "定向备份失败：" + ex.Message;
			LauncherLog.Warn("[recovery] 加载器定向备份失败，继续安装：" + ex.Message);
		}
		string loaderRecoveryPointId = loaderScopedBackupId ?? string.Empty;

		InstalledLoaderProfile profile = kind switch
		{
			ModLoaderKind.Fabric => await new FabricService(Outbound.Api, gameDir, downloader, LauncherLog.Info)
				.InstallFabricProfileAsync(instance, mcVersion, loaderVersion, new Progress<string>()),
			ModLoaderKind.Quilt => await new QuiltService(Outbound.Api, gameDir, downloader, LauncherLog.Info)
				.InstallQuiltProfileAsync(instance, mcVersion, loaderVersion, new Progress<string>()),
			ModLoaderKind.Forge => await new ForgeService(Outbound.Api, gameDir, downloader, LauncherLog.Info)
				.InstallProfileAsync(instance, mcVersion, new LoaderVersionEntry
				{
					Version = loaderVersion,
					MavenVersion = mcVersion + "-" + loaderVersion
				}, javaPath ?? string.Empty, new Progress<string>()),
			ModLoaderKind.NeoForge => await new NeoForgeService(Outbound.Api, gameDir, downloader, LauncherLog.Info)
				.InstallProfileAsync(instance, mcVersion, new LoaderVersionEntry
				{
					Version = loaderVersion,
					MavenVersion = loaderVersion
				}, javaPath ?? string.Empty, new Progress<string>()),
			ModLoaderKind.Cleanroom => await InstallCleanroomAsync(instance, mcVersion, loaderVersion, javaPath, downloader),
			ModLoaderKind.LegacyFabric => await new LegacyFabricService(Outbound.Api, gameDir, downloader, LauncherLog.Info)
				.InstallFabricProfileAsync(instance, mcVersion, loaderVersion, new Progress<string>()),
			_ => throw new InvalidOperationException("不支持的加载器：" + kind)
		};

		instance.LoaderType = kind.ToString();
		instance.LoaderVersion = loaderVersion;
		instance.BaseMinecraftVersion = mcVersion;
		instance.MinecraftVersion = profile.VersionId;
		SaveConfig(config);
		object summary = await BuildInstanceSummary(config, instance);
		await WriteJsonAsync(response, 200, new { ok = true, instanceId, instance = summary, recoveryPointId = loaderRecoveryPointId, recoveryPointKind = loaderScopedBackupId == null ? null : "scoped", recoveryPointSkipReason = loaderRecoverySkipReason });
	}
}
