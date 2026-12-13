using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;

namespace Pineglow.Launcher.Services;

/// <summary>
/// A download source as a value object. Callers that rewrite URLs can pass this explicitly,
/// so "which source is selected" is part of the interface instead of ambient mutable state.
/// </summary>
public readonly record struct DownloadSource(string Key)
{
	public bool Enabled => !Key.Equals("official", StringComparison.OrdinalIgnoreCase);
}

public sealed class DownloadSourceInfo
{
	public string Key = string.Empty;
	public string Name = string.Empty;
	public string BaseUrl = string.Empty;
	public long LatencyMs = -1;
	public bool Available = true;
	public string Error = string.Empty;
}

/// <summary>
/// 下载源管理：官方 + 国内镜像（BMCLAPI）。
/// 2026-11-16（v1.0.4）：MCBBS 镜像已下线（download.mcbbs.net 已不可用），旧配置的 `mcbbs` 由 Normalize 迁移到 `bmclapi`。
/// 选定镜像后，将 mojang/forge/fabric 等 URL 重写为镜像地址。
/// </summary>
public static class MirrorHelper
{
	private const string Official = "official";

	public static string SelectedKey { get; set; } = Official;

	public static bool Enabled => !SelectedKey.Equals(Official, StringComparison.OrdinalIgnoreCase);

	/// <summary>Explicit value for the currently selected source. Legacy callers use this adapter.
	/// T-59：请求上下文优先取当前 host 的 DownloadSourceKey（LocalApiDomains），
	/// 非请求路径回退静态 SelectedKey。公开签名不变。</summary>
	public static DownloadSource CurrentSource => CurrentSourceFor(LocalApiService.AmbientDownloadSourceKeyOrNull());

	/// <summary>按显式键解析当前源；键为 null 时回退静态 SelectedKey（单宿主/非请求路径口径）。</summary>
	internal static DownloadSource CurrentSourceFor(string? key)
		=> new DownloadSource(Normalize(key ?? SelectedKey));

	/// <summary>
	/// 下载源键的**规范化 + 旧值迁移**。
	/// 空值 → official；`mcbbs`（大小写不敏感）→ `bmclapi`（该镜像已于 2026-11 下线）；
	/// 其余原样小写返回。配置读入/写出都走这里，保证旧 config.json 不会带着一个死镜像继续"生效"。
	/// </summary>
	public static string Normalize(string? key)
	{
		if (string.IsNullOrWhiteSpace(key))
		{
			return Official;
		}
		string trimmed = key.Trim();
		return trimmed.Equals("mcbbs", StringComparison.OrdinalIgnoreCase) ? "bmclapi" : trimmed.ToLowerInvariant();
	}

	public static string GetBaseUrl(string key)
	{
		return key.ToLowerInvariant() switch
		{
			"bmclapi" => "https://bmclapi2.bangbang93.com",
			_ => string.Empty,
		};
	}

	/// <summary>
	/// 首次自动选源的判定。BMCLAPI 必须比官方快至少 <paramref name="minAdvantageMs"/>
	/// 才切换，避免两次测速抖动导致每次启动都在两个源之间来回跳。
	/// 负延迟表示不可达：官方不可达选 BMCLAPI，BMCLAPI 不可达保持官方，双源不可达也保持官方。
	/// </summary>
	public static string ChooseAutoSource(long officialLatencyMs, long bmclapiLatencyMs, long minAdvantageMs = 100)
	{
		if (bmclapiLatencyMs < 0)
		{
			return Official;
		}
		if (officialLatencyMs < 0)
		{
			return "bmclapi";
		}
		return bmclapiLatencyMs + minAdvantageMs <= officialLatencyMs ? "bmclapi" : Official;
	}

	public static IReadOnlyList<DownloadSourceInfo> ListSources()
	{
		return new List<DownloadSourceInfo>
		{
			new DownloadSourceInfo { Key = Official, Name = "官方源", BaseUrl = "https://piston-meta.mojang.com" },
			new DownloadSourceInfo { Key = "bmclapi", Name = "BMCLAPI", BaseUrl = "https://bmclapi2.bangbang93.com" },
		};
	}

	/// <summary>对给定 URL 探测延迟（HEAD），返回毫秒；失败返回 -1。</summary>
	public static async Task<long> MeasureLatencyAsync(HttpClient http, string baseUrl, CancellationToken ct = default)
	{
		if (string.IsNullOrWhiteSpace(baseUrl))
		{
			return -1;
		}

		// 真实清单地址是 {baseUrl}/mc/game/version_manifest_v2.json。
		// 旧实现少了 /mc/game 一段：HEAD 两个源都返回 404，却因为不检查状态码被记成"很快"，
		// 首次自动选源时会因此把不可用的源判成最优。
		string probe = baseUrl.TrimEnd('/') + "/mc/game/version_manifest_v2.json";
		Stopwatch sw = Stopwatch.StartNew();
		try
		{
			using HttpRequestMessage request = new HttpRequestMessage(HttpMethod.Head, probe);
			using HttpResponseMessage response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
			sw.Stop();
			// 只有 2xx 才算连通。404/500 不能当成"可用且快"。
			return response.IsSuccessStatusCode ? (int)sw.ElapsedMilliseconds : -1;
		}
		catch
		{
			sw.Stop();
			return -1;
		}
	}

	/// <summary>The single authoritative rewrite: source is an explicit input, not ambient state.</summary>
	public static string Rewrite(string url, DownloadSource source)
	{
		if (!source.Enabled)
		{
			return url;
		}
		return RewriteCore(url, source.Key);
	}

	/// <summary>Legacy adapter over the explicit rewrite, kept for existing call sites.</summary>
	public static string Rewrite(string url) => Rewrite(url, CurrentSource);

	public static string RewriteIfEnabled(string url, bool useMirror) =>
		useMirror ? Rewrite(url, CurrentSource) : url;

	public static IReadOnlyList<string> GetCandidates(string url)
	{
		if (string.IsNullOrWhiteSpace(url))
		{
			return Array.Empty<string>();
		}
		DownloadSource source = CurrentSource;
		string text = Rewrite(url, source);
		return ((!source.Enabled) ? new string[2] { url, text } : new string[2] { text, url }).Distinct<string>(StringComparer.OrdinalIgnoreCase).ToArray();
	}

	private static string RewriteCore(string url, string key)
	{
		string baseUrl = GetBaseUrl(key);
		if (string.IsNullOrWhiteSpace(baseUrl))
		{
			return url;
		}
		if (url.Contains("piston-meta.mojang.com", StringComparison.Ordinal))
		{
			return ReplaceHost(url, baseUrl);
		}
		if (url.Contains("launchermeta.mojang.com", StringComparison.Ordinal))
		{
			return ReplaceHost(url, baseUrl);
		}
		if (url.Contains("launcher.mojang.com", StringComparison.Ordinal))
		{
			return ReplaceHost(url, baseUrl);
		}
		if (url.Contains("resources.download.minecraft.net", StringComparison.Ordinal))
		{
			return ReplaceHost(url, baseUrl + "/assets");
		}
		if (url.Contains("libraries.minecraft.net", StringComparison.Ordinal))
		{
			return ReplaceHost(url, baseUrl + "/libraries");
		}
		if (url.Contains("maven.minecraftforge.net", StringComparison.Ordinal))
		{
			return ReplaceHost(url, baseUrl + "/maven");
		}
		if (url.Contains("maven.fabricmc.net", StringComparison.Ordinal))
		{
			return ReplaceHost(url, baseUrl + "/maven");
		}
		if (url.Contains("maven.neoforged.net", StringComparison.Ordinal))
		{
			return ReplaceHost(url, baseUrl + "/maven");
		}
		if (url.Contains("meta.fabricmc.net", StringComparison.Ordinal))
		{
			return ReplaceHost(url, baseUrl);
		}
		if (url.Contains("meta.quiltmc.org", StringComparison.Ordinal))
		{
			return ReplaceHost(url, baseUrl + "/quilt-meta");
		}
		return url;
	}

	private static string ReplaceHost(string url, string newHost)
	{
		if (!Uri.TryCreate(url, UriKind.Absolute, out Uri result))
		{
			return url;
		}
		if (!Uri.TryCreate(newHost, UriKind.Absolute, out Uri result2))
		{
			return url;
		}
		string text = result2.AbsolutePath.TrimEnd('/');
		return new UriBuilder(result)
		{
			Scheme = result2.Scheme,
			Host = result2.Host,
			Port = (result2.IsDefaultPort ? (-1) : result2.Port),
			Path = text + "/" + result.AbsolutePath.TrimStart('/')
		}.Uri.ToString();
	}
}
