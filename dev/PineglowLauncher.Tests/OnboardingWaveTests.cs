using System;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// 首次打开闭环的纯逻辑：复制配置与首次自动选源。
/// API 层行为由 LocalApiService 的 loopback 测试覆盖，这里只钉判定规则，
/// 避免把网络抖动或 UI 细节混进单元测试。
/// </summary>
public class OnboardingWaveTests
{
	[Fact]
	public void DuplicateInstance_CopiesSettingsAndSharesGameDirectory()
	{
		var source = new GameInstance
		{
			Name = "生存",
			MinecraftVersion = "1.21.4",
			GameDirectory = @"D:\Games\.minecraft",
			JavaPath = @"C:\Java\bin\java.exe",
			MaxMemoryMb = 6144,
			UseAutoMemory = false,
			WindowWidth = 1600,
			WindowHeight = 900,
			ServerAddress = "play.example.com",
			ServerPort = 25566,
			LoaderType = "Fabric",
			LoaderVersion = "0.16.9",
			BaseMinecraftVersion = "1.21.4",
			Notes = "keep",
			CustomJvmArgs = "-XX:+UseG1GC",
			CustomGameArgs = "-fullscreen",
			AutoBackupOnExit = true,
		};

		GameInstance copy = InstanceService.DuplicateInstance(source);

		Assert.NotEqual(source.Id, copy.Id);
		Assert.Equal("生存 副本", copy.Name);
		Assert.Equal(source.GameDirectory, copy.GameDirectory);
		Assert.Equal(source.JavaPath, copy.JavaPath);
		Assert.Equal(source.MaxMemoryMb, copy.MaxMemoryMb);
		Assert.Equal(source.UseAutoMemory, copy.UseAutoMemory);
		Assert.Equal(source.WindowWidth, copy.WindowWidth);
		Assert.Equal(source.WindowHeight, copy.WindowHeight);
		Assert.Equal(source.LoaderType, copy.LoaderType);
		Assert.Equal(source.LoaderVersion, copy.LoaderVersion);
		Assert.Equal(source.Notes, copy.Notes);
		Assert.Equal(source.CustomJvmArgs, copy.CustomJvmArgs);
		Assert.Equal(source.CustomGameArgs, copy.CustomGameArgs);
		Assert.True(copy.AutoBackupOnExit, "自动备份是实例级设置，复制配置时必须一起复制");
		Assert.Null(copy.LastLaunchTime);
	}

	[Theory]
	[InlineData(800, 120, "bmclapi")] // 明显更快才切
	[InlineData(800, 750, "official")] // 差距太小，避免抖动
	[InlineData(-1, 200, "bmclapi")]   // 官方不可达
	[InlineData(200, -1, "official")]  // BMCLAPI 不可达
	[InlineData(-1, -1, "official")]   // 双源不可达保持默认
	public void ChooseAutoSource_PrefersStableOfficialUnlessMirrorIsClearlyFaster(
		long officialMs, long bmclapiMs, string expected)
	{
		Assert.Equal(expected, MirrorHelper.ChooseAutoSource(officialMs, bmclapiMs));
	}

	[Fact]
	public void Prelaunch_WarnsWhenVulkanModAndShadersAreBothPresent()
	{
		var facts = new PrelaunchFacts(
			"1.21.4",
			@"C:\Java\bin\java.exe",
			true,
			string.Empty,
			@"D:\Games\.minecraft",
			true,
			10L * 1024 * 1024 * 1024,
			16L * 1024 * 1024 * 1024,
			4096,
			true)
		{
			VulkanModFile = "vulkanmod-1.0.jar",
			HasShaderMod = true
		};

		var issues = PrelaunchCheckEvaluator.Evaluate(facts);

		var conflict = Assert.Single(issues, i => i.Code == PrelaunchIssueCodes.RendererVulkanShaderConflict);
		Assert.Equal(PrelaunchActions.DisableVulkanMod, conflict.Action);
		Assert.Contains("OpenGL", conflict.Message);
	}

	[Fact]
	public void Prelaunch_DoesNotWarnWhenOnlyOneSideOfTheConflictExists()
	{
		var baseFacts = new PrelaunchFacts(
			"1.21.4", @"C:\Java\bin\java.exe", true, string.Empty,
			@"D:\Games\.minecraft", true, 10L * 1024 * 1024 * 1024, 16L * 1024 * 1024 * 1024, 4096, true);

		Assert.DoesNotContain(
			PrelaunchCheckEvaluator.Evaluate(baseFacts with { VulkanModFile = "vulkanmod.jar" }),
			i => i.Code == PrelaunchIssueCodes.RendererVulkanShaderConflict);
		Assert.DoesNotContain(
			PrelaunchCheckEvaluator.Evaluate(baseFacts with { HasShaderMod = true }),
			i => i.Code == PrelaunchIssueCodes.RendererVulkanShaderConflict);
	}

	[Fact]
	public void ChooseAutoSource_HonoursCustomAdvantageThreshold()
	{
		Assert.Equal("bmclapi", MirrorHelper.ChooseAutoSource(500, 300, minAdvantageMs: 200));
		Assert.Equal("official", MirrorHelper.ChooseAutoSource(500, 300, minAdvantageMs: 201));
	}
}
