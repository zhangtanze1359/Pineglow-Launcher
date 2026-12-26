using System;
using System.IO;
using System.Text.RegularExpressions;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// W2-3 第十二阶段：把「修改实例目录前自动落恢复点」的接入点钉成源码契约。
/// 真实创建/跳过行为由 RecoveryPointApiTests 验证；这里只防「后续改动把接线删掉」。
/// </summary>
public class RecoveryAutoSnapshotWiringTests
{
	private static string RepoRoot()
	{
		string dir = AppContext.BaseDirectory;
		for (int i = 0; i < 8 && dir != null; i++)
		{
			if (Directory.Exists(Path.Combine(dir, ".github", "workflows"))) return dir;
			dir = Path.GetDirectoryName(dir);
		}
		throw new InvalidOperationException("找不到仓库根目录");
	}

	private static string ReadServicesFile(string name)
		=> File.ReadAllText(Path.Combine(RepoRoot(), "dev", "PineglowLauncher", "Pineglow.Launcher.Services", name), System.Text.Encoding.UTF8);

	[Fact]
	public void VersionContentAndResourceInstallPathsCreateAutoSnapshotBeforeMutatingInstance()
	{
		string downloads = ReadServicesFile("LocalApiService.Downloads.cs");
		int snapshotCall = downloads.IndexOf("TryCreateAutoRecoveryPoint(entry.InstanceId, gameDir", StringComparison.Ordinal);
		int installCall = downloads.IndexOf("downloader.InstallVersionAsync(gameDir, entry.VersionId, ct)", StringComparison.Ordinal);
		Assert.True(snapshotCall >= 0, "版本下载安装路径应调用 TryCreateAutoRecoveryPoint");
		Assert.True(installCall >= 0, "版本下载安装路径应仍调用 InstallVersionAsync");
		Assert.True(snapshotCall < installCall, "自动恢复点必须在 InstallVersionAsync 之前创建");
		Assert.Contains("entry.RecoveryPointId = TryCreateAutoRecoveryPoint", downloads);

		string content = ReadServicesFile("LocalApiService.Content.cs");
		Assert.Equal(2, content.Split("TryCreateAutoRecoveryPoint(entry.InstanceId, gameDir").Length - 1);
		int modSnapshot = content.IndexOf("内容安装前自动恢复点", StringComparison.Ordinal);
		int modInstall = content.IndexOf("InstallWithDependenciesAsync", StringComparison.Ordinal);
		Assert.True(modSnapshot >= 0 && modInstall > modSnapshot, "Mod 安装前应先落自动恢复点");
		int resSnapshot = content.IndexOf("资源安装前自动恢复点", StringComparison.Ordinal);
		int resInstall = content.IndexOf("content.GetVersionsAsync(project, instance.MinecraftVersion)", StringComparison.Ordinal);
		Assert.True(resSnapshot >= 0, "资源包/光影安装路径应落自动恢复点");
		Assert.True(resInstall >= 0);

		string domains = ReadServicesFile("LocalApiDomains.cs");
		Assert.Equal(2, domains.Split("public string RecoveryPointId = string.Empty;").Length - 1);
		Assert.Contains("recoveryPointId = t.RecoveryPointId", content);
		Assert.Contains("recoveryPointId = task.RecoveryPointId", downloads);
	}

	[Fact]
	public void AutoSnapshotHelperIsNonFatalAndGuarded()
	{
		string create = ReadServicesFile("LocalApiService.RecoveryPoints.Create.cs");
		foreach (string anchor in new[]
		{
			"internal static string? TryCreateAutoRecoveryPoint",
			"AutoRecoveryPointMaxBytes",
			"AutoRecoveryPointMaxFiles",
			"RunningInstanceRegistry.IsRunning(instanceId)",
			"RestoresInProgress.TryAdd(instanceId, 0)",
			"InstanceTransaction.CreateSnapshot(gameDir, root, snapshotId)",
			"LauncherLog.Warn(\"[recovery] 自动恢复点失败"
		})
		{
			Assert.Contains(anchor, create);
		}

		// 护栏仍必须在，且**每个早退都要给得出原因**（真机验收：跳过时调用方只拿到 null，界面以为已保底）。
		Assert.Contains("TryCreateAutoRecoveryPointWithReason", create);
		Assert.True(Regex.Matches(create, "skipReason = ").Count >= 4, "每次早退都应写明跳过原因");
		Assert.Contains("return null", create);
		Assert.True(AutoSnapshotDefaultCapsAreSane());
	}

	private static bool AutoSnapshotDefaultCapsAreSane()
		=> LocalApiService.AutoRecoveryPointMaxBytes == 512L * 1024 * 1024
			&& LocalApiService.AutoRecoveryPointMaxFiles == 20000;
}
