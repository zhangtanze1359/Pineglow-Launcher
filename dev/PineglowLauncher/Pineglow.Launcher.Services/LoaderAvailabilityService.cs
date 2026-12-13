using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 加载器可用性聚合（T-73）：并发拉五源、单源失败隔离、短 TTL 缓存。
///
/// 状态分类与前端 T-66 的 classifyLoaderEntries 逐项对齐：
/// 空列表 → unavailable；列表中第一个稳定构建 → available；只有预览构建 → preview；
/// 拉取失败 → error（不缓存，下次重试）。缓存默认 4 分钟（设计要求 3–5 分钟）。
/// </summary>
internal sealed class LoaderAvailabilityService
{
	public static readonly TimeSpan DefaultTtl = TimeSpan.FromMinutes(4);

	/// <summary>前端 PREVIEW_BUILD_RE 的后端同口径复刻（构建号预览标签）。</summary>
	private static readonly Regex PreviewBuildRegex = new Regex(
		@"(?:^|[-._\s])(alpha|beta|pre\d*|rc\d*|snapshot|dev\d*)(?:$|[-._\s])",
		RegexOptions.Compiled | RegexOptions.IgnoreCase);

	internal sealed record Item(string Status, string LatestBuild, bool Stable, int BuildCount, string Reason);

	private readonly Func<ModLoaderKind, string, CancellationToken, Task<List<LoaderVersionEntry>>> _fetch;
	private readonly Func<DateTimeOffset> _clock;
	private readonly TimeSpan _ttl;
	private readonly ConcurrentDictionary<string, (DateTimeOffset At, Item Item)> _cache =
		new ConcurrentDictionary<string, (DateTimeOffset At, Item Item)>(StringComparer.OrdinalIgnoreCase);

	public LoaderAvailabilityService(
		Func<ModLoaderKind, string, CancellationToken, Task<List<LoaderVersionEntry>>> fetch,
		Func<DateTimeOffset>? clock = null,
		TimeSpan? ttl = null)
	{
		_fetch = fetch ?? throw new ArgumentNullException(nameof(fetch));
		_clock = clock ?? (() => DateTimeOffset.UtcNow);
		_ttl = ttl ?? DefaultTtl;
	}

	public static bool IsPreviewBuildLabel(string? label)
		=> !string.IsNullOrWhiteSpace(label) && PreviewBuildRegex.IsMatch(label.Trim());

	/// <summary>与前端 classifyLoaderEntries 相同的三态分类。</summary>
	internal static Item Classify(IReadOnlyList<LoaderVersionEntry>? entries)
	{
		List<LoaderVersionEntry> list = (entries ?? Array.Empty<LoaderVersionEntry>())
			.Where(e => e != null && !string.IsNullOrWhiteSpace(e.Version))
			.ToList();
		if (list.Count == 0)
		{
			return new Item("unavailable", string.Empty, false, 0, string.Empty);
		}

		LoaderVersionEntry? stableItem = list.FirstOrDefault(e => e.Stable && !IsPreviewBuildLabel(e.Version));
		if (stableItem != null)
		{
			return new Item("available", stableItem.Version.Trim(), true, list.Count, string.Empty);
		}

		return new Item("preview", list[0].Version.Trim(), false, list.Count, string.Empty);
	}

	public async Task<Item> GetAsync(ModLoaderKind kind, string minecraftVersion, CancellationToken ct = default)
	{
		string key = kind + "|" + (minecraftVersion ?? string.Empty).Trim();
		if (_cache.TryGetValue(key, out (DateTimeOffset At, Item Item) hit) && _clock() - hit.At < _ttl)
		{
			return hit.Item;
		}

		Item item;
		try
		{
			List<LoaderVersionEntry> entries = await _fetch(kind, minecraftVersion, ct).ConfigureAwait(false);
			item = Classify(entries);
		}
		catch (Exception ex)
		{
			// 单源失败只标该项 error，不拖垮整体；失败不进缓存，下次请求重试
			return new Item("error", string.Empty, false, 0, ex.Message);
		}

		_cache[key] = (_clock(), item);
		return item;
	}
}
