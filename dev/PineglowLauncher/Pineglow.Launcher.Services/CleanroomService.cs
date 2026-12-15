using System;
using System.Net.Http;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// Cleanroom 加载器（T-83）：Minecraft 1.12.2 的 Forge 分支。
///
/// <para>
/// 协议核实（官方 wiki「Client 安装」：Cleanroom 的安装器和 Forge 相比没有任何变化，
/// 适用于 Forge 的安装方法同样适用）→ 与 <see cref="ForgeService"/> 同构，复用
/// <see cref="InstallerLoaderService"/>（下载 installer.jar → 跑 installer → 校验 version json）。
/// T-98：0.7.x 新版 CLI 改为 `client --dir <dir>`（不再认 --installClient），
/// 0.4.0 等旧版仍用 --installClient；参数选择由 LoaderInstallHelper 按输出探测回退。
/// </para>
/// <para>
/// 官方 Maven：<c>https://repo.cleanroommc.com/releases/com/cleanroommc/cleanroom/maven-metadata.xml</c>，
/// 版本号不带 Minecraft 前缀（如 0.7.20-alpha）；Cleanroom 仅面向 1.12.2，因此该版本之外的
/// Minecraft 版本列表为空（诚实报“暂无构建”，不拼接别的版本）。不新增镜像。
/// </para>
/// </summary>
public sealed class CleanroomService : InstallerLoaderService
{
	public const string SupportedMinecraftVersion = "1.12.2";

	public CleanroomService(HttpClient http, string gameDirectory, MinecraftDownloader downloader, Action<string> log)
		: base(http, gameDirectory, downloader, log,
			"https://repo.cleanroommc.com/releases/com/cleanroommc/cleanroom/maven-metadata.xml",
			"https://repo.cleanroommc.com/releases",
			"com/cleanroommc/cleanroom",
			"cleanroom",
			ModLoaderKind.Cleanroom,
			"Cleanroom")
	{
	}

	protected override string? GetMinecraftVersion(string mavenVersion)
	{
		// Cleanroom 的 maven 版本号不带 MC 版本（如 0.7.20-alpha），官方仅支持 1.12.2。
		// 若将来出现带前缀的版本（1.12.2-0.x）也不冲突：所有版本都归 1.12.2。
		return SupportedMinecraftVersion;
	}

	protected override string GetDisplayLoaderVersion(string mavenVersion, string minecraftVersion)
	{
		return mavenVersion;
	}

	protected override string GuessVersionId(string minecraftVersion, string mavenVersion)
	{
		return "cleanroom-" + mavenVersion;
	}

	protected override bool IsInstalledVersionId(string id, string minecraftVersion, string mavenVersion)
	{
		if (id.Contains("cleanroom", StringComparison.OrdinalIgnoreCase))
		{
			return id.Contains(mavenVersion, StringComparison.OrdinalIgnoreCase);
		}
		return false;
	}
}
