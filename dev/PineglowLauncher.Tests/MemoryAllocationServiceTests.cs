using Pineglow.Launcher.Services;

namespace Pineglow.Launcher.Tests;

public class MemoryAllocationServiceTests
{
	[Theory]
	[InlineData("1.12.2", 8192, 2048, 6144)]   // 旧版本：base 2048，max = 8192-2048
	[InlineData("1.16.5", 8192, 3072, 6144)]   // 13~17：base 3072
	[InlineData("1.18.2", 8192, 4096, 6144)]   // 18+：base 4096
	[InlineData("1.20.1", 16384, 4096, 13312)] // T-96 预留 16G→3G：max = 16384-3072
	[InlineData("", 8192, 4096, 6144)]         // 空版本走默认 minor20 → base 4096
	public void Recommend_ProducesValidRange(string version, int totalMb, int expectedRecommended, int expectedMax)
	{
		MemoryRecommendation rec = MemoryAllocationService.Recommend(version, null, 0, totalMb);

		Assert.True(rec.RecommendedMb >= MemoryAllocationService.MinimumMemoryMb);
		Assert.True(rec.RecommendedMb <= rec.MaximumMb);
		Assert.True(rec.MaximumMb <= totalMb);
		Assert.Equal(expectedMax, rec.MaximumMb);
		Assert.Equal(expectedRecommended, rec.RecommendedMb);
	}

	[Theory]
	[InlineData("1.20.1", "forge", 0, 8192, 4864)]   // raw 5120 撞 8G 物理 60% 上限（AlignDown 4864）
	[InlineData("1.20.1", "fabric", 0, 8192, 4608)]  // 4096 + 512
	[InlineData("1.20.1", null, 0, 8192, 4096)]      // 无加载器
	[InlineData("1.20.1", "forge", 35, 8192, 4864)]  // +512 mods（31-80 档）仍撞上限
	[InlineData("1.20.1", "forge", 0, 16384, 5120)]  // 16G 上限足够，raw 5120 生效
	[InlineData("1.20.1", "forge", 35, 16384, 5632)] // 16G：+512 mods（31-80 档）
	public void Recommend_LoaderAndMods_IncreaseMemory(string version, string? loader, int modCount, int totalMb, int expectedRecommended)
	{
		MemoryRecommendation rec = MemoryAllocationService.Recommend(version, loader, modCount, totalMb);

		Assert.Equal(expectedRecommended, rec.RecommendedMb);
	}

	// ---- T-96 预留随总内存缩放 ----

	[Theory]
	[InlineData(4096, 2048, 2048)]   // 最小预留 2G
	[InlineData(8192, 2048, 6144)]
	[InlineData(16384, 3072, 13312)] // 16G→3G
	[InlineData(32768, 6144, 26624)] // 32G→6G
	[InlineData(65536, 8192, 32768)] // 64G→8G，Maximum 封顶 32G
	public void Reserve_ScalesWithPhysicalMemory(int totalMb, int expectedReserve, int expectedMax)
	{
		MemoryRecommendation rec = MemoryAllocationService.Recommend("1.20.1", null, 0, totalMb);

		Assert.Equal(expectedReserve, rec.Breakdown.Reserve);
		Assert.Equal(expectedMax, rec.MaximumMb);
	}

	// ---- T-96 Mod 分档 ----

	[Theory]
	[InlineData(-5, 4096)]
	[InlineData(0, 4096)]
	[InlineData(30, 4096)]   // 0-30 无
	[InlineData(31, 4608)]   // 31-80 +512M
	[InlineData(80, 4608)]
	[InlineData(81, 5120)]   // 81-150 +1G
	[InlineData(150, 5120)]
	[InlineData(151, 6144)]  // 151-250 +2G
	[InlineData(250, 6144)]
	[InlineData(251, 7168)]  // >250 +3G
	[InlineData(500, 7168)]
	public void ModTiers_At32G(int modCount, int expectedRecommended)
	{
		MemoryRecommendation rec = MemoryAllocationService.Recommend("1.20.1", null, modCount, 32768);

		Assert.Equal(expectedRecommended, rec.RecommendedMb);
		Assert.Equal(expectedRecommended - 4096, rec.Breakdown.Mods);
	}

	// ---- T-96 硬件 × 版本/加载器/Mod 档位显式矩阵 ----

	[Theory]
	// 4G：0.6*4G=2457 但最小预留 2G → max=2048 先钳制
	[InlineData(4096, "1.12.2", null, 0, 2048, 2048, 2048)]
	[InlineData(4096, "1.20.1", "forge", 300, 2048, 2048, 2048)]
	// 8G：物理 60% 上限 = 4915 → AlignDown 4864
	[InlineData(8192, "1.12.2", null, 0, 2048, 2048, 6144)]
	[InlineData(8192, "1.20.1", null, 0, 4096, 2048, 6144)]
	[InlineData(8192, "1.20.1", "fabric", 0, 4608, 2048, 6144)]
	[InlineData(8192, "1.20.1", "forge", 0, 4864, 2048, 6144)]
	[InlineData(8192, "1.20.1", "forge", 300, 4864, 2048, 6144)]
	// 16G：预留 3G，上限 9830 → 9728；raw 全部低于上限
	[InlineData(16384, "1.12.2", null, 120, 3072, 3072, 13312)]
	[InlineData(16384, "1.16.5", "fabric", 0, 3584, 3072, 13312)]
	[InlineData(16384, "1.20.1", null, 0, 4096, 3072, 13312)]
	[InlineData(16384, "1.20.1", "forge", 150, 6144, 3072, 13312)]
	[InlineData(16384, "1.20.1", "neoforge", 300, 8192, 3072, 13312)]
	// 32G / 64G
	[InlineData(32768, "1.20.1", "forge", 300, 8192, 6144, 26624)]
	[InlineData(65536, "1.20.1", "forge", 300, 8192, 8192, 32768)]
	public void HardwareMatrix_ExplicitExpected(int totalMb, string version, string? loader, int modCount, int expectedRecommended, int expectedReserve, int expectedMax)
	{
		MemoryRecommendation rec = MemoryAllocationService.Recommend(version, loader, modCount, totalMb);

		Assert.Equal(expectedRecommended, rec.RecommendedMb);
		Assert.Equal(expectedReserve, rec.Breakdown.Reserve);
		Assert.Equal(expectedMax, rec.MaximumMb);
	}

	// ---- T-96 可用内存很低时的最低/上限保护 ----

	[Theory]
	[InlineData(16384, 1024, "1.20.1", "forge", 0, 1024)]  // 可用-1.5G < 0 → 下限 1G
	[InlineData(16384, 2048, "1.20.1", "forge", 0, 1024)]  // 512 → 下限 1G
	[InlineData(16384, 3584, "1.20.1", "forge", 0, 2048)]  // 2048
	[InlineData(16384, 4096, "1.20.1", "forge", 0, 2560)]  // 4096-1536=2560 生效
	[InlineData(16384, 5000, "1.20.1", "forge", 0, 3328)]  // 5000-1536=3464 → AlignDown 3328
	[InlineData(4096, 1024, "1.20.1", null, 0, 1024)]      // 低可用先于物理上限
	[InlineData(32768, 1024, "1.20.1", "forge", 300, 1024)]
	public void AvailableLow_FloorAndCap(int totalMb, int availableMb, string version, string? loader, int modCount, int expectedRecommended)
	{
		MemoryRecommendation rec = MemoryAllocationService.Recommend(version, loader, modCount, totalMb, availableMb);

		Assert.Equal(expectedRecommended, rec.RecommendedMb);
		Assert.Equal(availableMb, rec.Breakdown.Available);
		Assert.True(rec.RecommendedMb >= MemoryAllocationService.MinimumMemoryMb);
	}

	[Fact]
	public void Available_ClampedToTotal_AndBreakdownExplainsRecommendation()
	{
		// available 大于 total 时夹到 total，避免解释值离谱
		MemoryRecommendation capped = MemoryAllocationService.Recommend("1.20.1", null, 0, 8192, 16384);
		Assert.Equal(8192, capped.Breakdown.Available);

		MemoryRecommendation rec = MemoryAllocationService.Recommend("1.20.1", "forge", 120, 32768, 30000);
		Assert.Equal(6144, rec.RecommendedMb);
		Assert.Equal(32768, rec.TotalSystemMemoryMb);
		Assert.Equal(120, rec.EnabledModCount);
		Assert.Equal(1024, rec.MinimumMb);
		Assert.Equal(26624, rec.MaximumMb);
		MemoryRecommendationBreakdown b = rec.Breakdown;
		Assert.NotNull(b);
		Assert.Equal(4096, b.Base);       // 1.20.1 版本基数
		Assert.Equal(1024, b.Loader);     // forge
		Assert.Equal(1024, b.Mods);       // 81-150 → +1G
		Assert.Equal(6144, b.Reserve);    // 32G → 6G
		Assert.Equal(30000, b.Available); // 传入当前可用
		Assert.Equal(b.Base + b.Loader + b.Mods, rec.RecommendedMb);
	}

	[Fact]
	public void Sweep_4To64G_AllCombinationsStayWithinFormulaAndStep()
	{
		int[] totals = { 4096, 8192, 16384, 32768, 65536 };
		string[] versions = { "1.12.2", "1.16.5", "1.20.1" };
		string?[] loaders = { null, "fabric", "forge" };
		int[] mods = { 0, 30, 31, 80, 81, 150, 151, 250, 251, 500 };
		foreach (int total in totals)
		foreach (string version in versions)
		foreach (string? loader in loaders)
		foreach (int mod in mods)
		{
			MemoryRecommendation rec = MemoryAllocationService.Recommend(version, loader, mod, total);
			// 256 对齐、≥1G、≤ 上限且 ≤ MaximumMb
			Assert.Equal(0, rec.RecommendedMb % MemoryAllocationService.MemoryStepMb);
			Assert.True(rec.RecommendedMb >= MemoryAllocationService.MinimumMemoryMb);
			Assert.True(rec.RecommendedMb <= rec.MaximumMb);
			Assert.True(rec.RecommendedMb <= MemoryAllocationService.AbsoluteMaximumMemoryMb);
			// 不得突破物理 60% 与可用-1.5G
			Assert.True(rec.RecommendedMb <= Math.Floor(total * 0.6));
			Assert.True(rec.RecommendedMb <= total - MemoryAllocationService.AvailableHeadroomMb);
			// Breakdown 与 raw 一致
			MemoryRecommendationBreakdown b = rec.Breakdown;
			int raw = b.Base + b.Loader + b.Mods;
			Assert.Equal(Math.Clamp(raw, MemoryAllocationService.MinimumMemoryMb, rec.RecommendedMb), rec.RecommendedMb);
		}
	}

	[Fact]
	public void DetectSystemMemory_ReturnsPlausibleValues()
	{
		int total = MemoryAllocationService.DetectTotalSystemMemoryMb();
		int available = MemoryAllocationService.DetectAvailableSystemMemoryMb();
		Assert.InRange(total, 2048, 131072);
		Assert.InRange(available, 0, total);
		MemoryAllocationService.TryDetectSystemMemoryMb(out int t, out int a);
		// 物理总量固定；当前可用内存随时在变，只能断言范围，不能对两次调用做精确相等（T-96 后修复的偶发假红）。
		Assert.Equal(total, t);
		Assert.InRange(a, 0, total);
	}

	[Theory]
	[InlineData(1024, 8192, 1024)]
	[InlineData(1500, 8192, 1536)]   // 就近对齐 256
	[InlineData(0, 8192, 1024)]      // 低于最小值被钳制
	[InlineData(999999, 4096, 4096)] // 高于最大值被钳制
	public void NormalizeManualMemory_ClampsAndAligns(int input, int max, int expected)
	{
		Assert.Equal(expected, MemoryAllocationService.NormalizeManualMemory(input, max));
	}

	[Theory]
	[InlineData(1024, "1 GB")]
	[InlineData(2048, "2 GB")]
	[InlineData(1536, "1.5 GB")]
	[InlineData(4096, "4 GB")]
	public void FormatMemory_HumanReadable(int mb, string expected)
	{
		Assert.Equal(expected, MemoryAllocationService.FormatMemory(mb));
	}
}
public class MemoryAllocationCountTests
{
	private static string NewRoot()
	{
		return System.IO.Path.Combine(System.IO.Path.GetTempPath(), "pineglow-modcount-" + System.Guid.NewGuid().ToString("N"));
	}

	[Fact]
	public void CountEnabledMods_ReturnsJarCount()
	{
		string root = NewRoot();
		try
		{
			string mods = System.IO.Path.Combine(root, "mods");
			System.IO.Directory.CreateDirectory(mods);
			System.IO.File.WriteAllText(System.IO.Path.Combine(mods, "a.jar"), "x");
			System.IO.File.WriteAllText(System.IO.Path.Combine(mods, "b.jar"), "x");
			System.IO.File.WriteAllText(System.IO.Path.Combine(mods, "readme.txt"), "x");
			System.IO.Directory.CreateDirectory(System.IO.Path.Combine(mods, "sub"));
			System.IO.File.WriteAllText(System.IO.Path.Combine(mods, "sub", "c.jar"), "x");

			// 只统计 mods 顶层 .jar，忽略其他扩展名与子目录
			Assert.Equal(2, MemoryAllocationService.CountEnabledMods(root));
		}
		finally
		{
			if (System.IO.Directory.Exists(root)) System.IO.Directory.Delete(root, recursive: true);
		}
	}

	[Fact]
	public void CountEnabledMods_MissingModsDirectory_ReturnsZero()
	{
		string root = NewRoot();
		try
		{
			System.IO.Directory.CreateDirectory(root);
			Assert.Equal(0, MemoryAllocationService.CountEnabledMods(root));
		}
		finally
		{
			if (System.IO.Directory.Exists(root)) System.IO.Directory.Delete(root, recursive: true);
		}
	}

	[Fact]
	public void CountEnabledMods_NullOrEmpty_ReturnsZero()
	{
		Assert.Equal(0, MemoryAllocationService.CountEnabledMods(null));
		Assert.Equal(0, MemoryAllocationService.CountEnabledMods(string.Empty));
	}
}