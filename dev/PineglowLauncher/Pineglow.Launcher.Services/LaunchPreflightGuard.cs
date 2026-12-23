using System;
using System.IO;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

public sealed record LaunchPreflightResult(bool Ok, string Message, bool AssetsOverride)
{
	public static LaunchPreflightResult Pass(bool assetsOverride = false) =>
		new LaunchPreflightResult(true, string.Empty, assetsOverride);
}

/// <summary>
/// 启动入口的最后一道硬守卫（v1.6.2）：资源缺失或 Java 主版本不一致时在派发进程前拦截。
/// 与 GET /prelaunch-check 共用同一套事实口径；override 只放宽资源缺失，不放宽 Java。
/// </summary>
public static class LaunchPreflightGuard
{
	public static async Task<LaunchPreflightResult> CheckAsync(AppConfig config, GameInstance instance, string gameDirectory)
	{
		if (instance == null || string.IsNullOrWhiteSpace(instance.MinecraftVersion))
			return LaunchPreflightResult.Pass();

		if (!File.Exists(VersionResolver.GetVersionJsonPath(gameDirectory, instance.MinecraftVersion)))
			return new LaunchPreflightResult(false, "游戏版本文件缺失，无法启动。请先安装该版本。", false);

		AssetIntegrityResult assets = AssetIntegrityService.Inspect(gameDirectory, instance.MinecraftVersion);
		if (assets.IndexConfigured && !assets.IndexPresent)
		{
			if (!instance.AllowLaunchWithMissingAssets)
				return new LaunchPreflightResult(false, "游戏资源索引缺失，启动会导致无声音/材质缺失。请先修复游戏文件。", false);
			LauncherLog.Warn("[preflight] 用户已选择缺少资源仍要启动（assets/indexes 缺失）：" + instance.Id);
		}
		else if (assets.MissingCount > 0 || assets.SampleMismatches > 0)
		{
			if (!instance.AllowLaunchWithMissingAssets)
				return new LaunchPreflightResult(false,
					$"游戏资源不完整：缺少 {assets.MissingCount} 个文件（期望 {assets.ExpectedObjects}，实有 {assets.PresentObjects}）。请先修复游戏文件，或在实例设置中勾选「缺少资源仍要启动」。", false);
			LauncherLog.Warn($"[preflight] 用户已选择缺少资源仍要启动：instance={instance.Id}, missing={assets.MissingCount}, mismatches={assets.SampleMismatches}");
		}

		string configuredJava = !string.IsNullOrWhiteSpace(instance.JavaPath) ? instance.JavaPath : config.JavaPath;
		if (!string.IsNullOrWhiteSpace(configuredJava) && File.Exists(configuredJava)
			&& JavaVersionMatcher.TryGetRequiredJavaMajor(instance.MinecraftVersion, gameDirectory, out int required))
		{
			JavaInstallation? java = await JavaLocator.ValidateInstallationAsync(configuredJava);
			if (java != null && java.VersionMajor > 0 && java.VersionMajor != required)
			{
				return new LaunchPreflightResult(false,
					$"当前选用的 Java {java.VersionMajor}（{configuredJava}）与该版本要求的 Java {required} 不一致；启动将使用 Java {java.VersionMajor}，无法启动。请在实例设置中选择 Java {required}。", false);
			}
		}

		return LaunchPreflightResult.Pass(instance.AllowLaunchWithMissingAssets);
	}
}
