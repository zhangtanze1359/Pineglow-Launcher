using System;
using System.IO;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 三个**本地存储根**的一次性快照：恢复区、二分定位落盘、诊断报告历史
/// （架构评审候选 ③ 第 2 步把 <c>IRoots</c> 落成具体类型）。
///
/// <para>
/// 为什么是具体类型而不是接口：这三个值只被 <c>new XxxService(root)</c> 消费，
/// 没有任何行为可替换。给它一个接口只会让测试多写一个空实现。
/// </para>
/// <para>
/// **为什么这三个根必须一起走**：它们原来各有一个静态 override，测试要分别重定向，
/// 漏一个就往真实 <c>%APPDATA%</c> 里写（第 47 轮实测：诊断报告一直在写）。
/// 做成一个不可分割的值，就再没有"只隔离了两个"的中间状态。
/// </para>
/// </summary>
internal sealed class StorageRoots : IEquatable<StorageRoots>
{
	public StorageRoots(string recovery, string bisect, string diagnostics, string? themes = null, string? newsCache = null, string? importStaging = null)
	{
		Recovery = Require(recovery, nameof(recovery));
		Bisect = Require(bisect, nameof(bisect));
		Diagnostics = Require(diagnostics, nameof(diagnostics));
		// T-60：themes 根可选。旧测试三参构造仍合法，缺省空=未配置，主题资产层兜底。
		Themes = themes == null ? string.Empty : Require(themes, nameof(themes));
		// T-59：新闻缓存根可选。缺省空=未配置，新闻服务兜底 <配置>/cache（与改动前逐字一致）。
		NewsCache = newsCache == null ? string.Empty : Require(newsCache, nameof(newsCache));
		// v1.6.5：整合包分块上传的 staging 根可选。缺省空=未配置，上传层兜底 <配置>/staging/import；
		// 测试必须显式给一个临时根，否则会把 staging 写进真实配置目录。
		ImportStaging = importStaging == null ? string.Empty : Require(importStaging, nameof(importStaging));
	}

	/// <summary>恢复区（文件恢复与存档恢复共用，存档记录在它的 <c>saves/</c> 子目录）。</summary>
	public string Recovery { get; }

	/// <summary>二分定位会话的落盘根。</summary>
	public string Bisect { get; }

	/// <summary>诊断报告历史根。</summary>
	public string Diagnostics { get; }

	/// <summary>主题资产根（T-60）。空 = 尚未配置，主题层兜底到配置目录 themes/。</summary>
	public string Themes { get; }

	/// <summary>新闻磁盘缓存根（T-59）。空 = 尚未配置，新闻服务兜底 &lt;配置目录&gt;/cache（与改动前逐字一致）；
	/// 图片子目录为此根下的 news-images/。</summary>
	public string NewsCache { get; }

	/// <summary>整合包分块上传的 staging 根（v1.6.5）。空 = 未配置，上传层兜底
	/// &lt;配置目录&gt;/staging/import。所有临时 zip 都落在这里，取消/失败即删。</summary>
	public string ImportStaging { get; }

	/// <summary>生产默认：配置目录下三个并列子目录（都在游戏目录之外）。</summary>
	public static StorageRoots Production()
	{
		string config = PlatformPaths.GetConfigDirectory();
		return new StorageRoots(
			Path.Combine(config, "recovery"),
			Path.Combine(config, "bisect"),
			Path.Combine(config, "diagnostics"),
			Path.Combine(config, "themes"),
			Path.Combine(config, "cache"),
			Path.Combine(config, "staging", "import"));
	}

	private static string Require(string value, string name)
	{
		if (string.IsNullOrWhiteSpace(value))
		{
			throw new ArgumentException("存储根不能为空", name);
		}

		return value;
	}

	public bool Equals(StorageRoots? other) => other is not null
		&& string.Equals(Recovery, other.Recovery, StringComparison.OrdinalIgnoreCase)
		&& string.Equals(Bisect, other.Bisect, StringComparison.OrdinalIgnoreCase)
		&& string.Equals(Diagnostics, other.Diagnostics, StringComparison.OrdinalIgnoreCase)
		&& string.Equals(Themes, other.Themes, StringComparison.OrdinalIgnoreCase)
		&& string.Equals(NewsCache, other.NewsCache, StringComparison.OrdinalIgnoreCase)
		&& string.Equals(ImportStaging, other.ImportStaging, StringComparison.OrdinalIgnoreCase);

	public override bool Equals(object? obj) => Equals(obj as StorageRoots);

	public override int GetHashCode() => HashCode.Combine(
		Recovery.ToLowerInvariant(), Bisect.ToLowerInvariant(), Diagnostics.ToLowerInvariant(), Themes.ToLowerInvariant(), NewsCache.ToLowerInvariant(), ImportStaging.ToLowerInvariant());

	public override string ToString() => $"recovery={Recovery}; bisect={Bisect}; diagnostics={Diagnostics}; themes={Themes}; newsCache={NewsCache}; importStaging={ImportStaging}";
}
