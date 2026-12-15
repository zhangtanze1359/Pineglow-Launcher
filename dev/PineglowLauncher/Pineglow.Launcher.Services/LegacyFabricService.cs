using System;
using System.Net.Http;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// Legacy Fabric 加载器（T-84）：面向 1.13.2 及更早版本的 Fabric 分支。
///
/// <para>
/// 官方 meta 与 Fabric 同为 v2 三段形态（实测 https://meta.legacyfabric.net/v2/）：
/// <c>/versions/game</c>、<c>/versions/loader/{mc}</c>（返回 loader.version / loader.stable）、
/// <c>/versions/loader/{mc}/{loader}/profile/json</c>；profile 的 id 由 meta 给出
/// （形如 <c>fabric-loader-0.16.10-1.8.9</c>），沿用它作为安装版本目录名，不自行改写。
/// </para>
/// <para>
/// loader 版本命名沿用 Fabric 的裸版本号（如 0.16.10），不额外加前缀；来源只打
/// 官方 meta.legacyfabric.net，不新增镜像。
/// </para>
/// </summary>
public sealed class LegacyFabricService : FabricService
{
	public const string BaseUrl = "https://meta.legacyfabric.net/v2/versions";

	public LegacyFabricService(HttpClient http, string gameDirectory, MinecraftDownloader downloader, Action<string> log)
		: base(http, gameDirectory, downloader, log, BaseUrl, "Legacy Fabric", ModLoaderKind.LegacyFabric)
	{
	}
}
