using System.IO;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// 2026-12-09 issue #5：带 instanceId 的版本下载必须落到「被关联实例」的游戏目录；
/// 独立目录实例不能把文件写进全局 .minecraft。锁住这一不变量，避免暂停/续传再漂移。
/// </summary>
public sealed class DownloadTargetDirectoryTests
{
	private static readonly string GlobalDir = Path.Combine(Path.GetTempPath(), "pg-dl-target-global");
	private static readonly string InstanceDir = Path.Combine(Path.GetTempPath(), "pg-dl-target-instance");

	private static AppConfig MakeConfig() => new AppConfig
	{
		GameDirectory = GlobalDir,
		Instances = new System.Collections.Generic.List<GameInstance>
		{
			new GameInstance
			{
				Id = "inst-isolated",
				Name = "独立目录实例",
				GameDirectory = InstanceDir,
				LoaderType = "Vanilla"
			},
			new GameInstance
			{
				Id = "inst-shared",
				Name = "跟随全局实例",
				GameDirectory = string.Empty,
				LoaderType = "Vanilla"
			}
		}
	};

	[Fact]
	public void WithIsolatedInstance_UsesInstanceDirectory()
	{
		Assert.Equal(InstanceDir, LocalApiService.ResolveDownloadGameDirectory(MakeConfig(), "inst-isolated"));
	}

	[Fact]
	public void WithSharedInstance_UsesGlobalDirectory()
	{
		Assert.Equal(GlobalDir, LocalApiService.ResolveDownloadGameDirectory(MakeConfig(), "inst-shared"));
	}

	[Fact]
	public void WithoutInstance_UsesGlobalDirectory()
	{
		Assert.Equal(GlobalDir, LocalApiService.ResolveDownloadGameDirectory(MakeConfig(), null));
		Assert.Equal(GlobalDir, LocalApiService.ResolveDownloadGameDirectory(MakeConfig(), ""));
	}

	[Fact]
	public void WithUnknownInstance_FallsBackToGlobalDirectory()
	{
		// 队列里残留的任务，其实例可能已被删除：续传不能因此崩掉或写错到别处
		Assert.Equal(GlobalDir, LocalApiService.ResolveDownloadGameDirectory(MakeConfig(), "inst-deleted"));
	}
}
