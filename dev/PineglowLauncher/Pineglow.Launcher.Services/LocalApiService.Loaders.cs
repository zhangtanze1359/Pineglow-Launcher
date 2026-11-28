using System;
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
			_ => throw new InvalidOperationException("不支持的加载器：" + kind)
		};
	}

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
			_ => throw new InvalidOperationException("不支持的加载器：" + kind)
		};

		instance.LoaderType = kind.ToString();
		instance.LoaderVersion = loaderVersion;
		instance.BaseMinecraftVersion = mcVersion;
		instance.MinecraftVersion = profile.VersionId;
		SaveConfig(config);
		object summary = await BuildInstanceSummary(config, instance);
		await WriteJsonAsync(response, 200, new { ok = true, instanceId, instance = summary });
	}
}
