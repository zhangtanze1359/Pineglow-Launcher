namespace Pineglow.Launcher.Services;

/// <summary>
/// T-96：推荐值拆解（单位 MB），供 UI 解释「为什么推荐这个值」。
/// base=版本基数、loader=加载器加成、mods=Mod 分档加成、reserve=按物理内存缩放的系统预留、
/// available=当前可用物理内存（Recommend 使用的值）。
/// </summary>
public sealed record MemoryRecommendationBreakdown(
	int Base,
	int Loader,
	int Mods,
	int Reserve,
	int Available);

public sealed record MemoryRecommendation(
	int RecommendedMb,
	int MinimumMb,
	int MaximumMb,
	int TotalSystemMemoryMb,
	int EnabledModCount,
	MemoryRecommendationBreakdown Breakdown);
