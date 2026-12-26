using System;
using System.IO;
using System.Net;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

public static partial class LocalApiService
{
	/// <summary>W2-3：手动为当前实例创建恢复点（只快照，不改实例文件；运行中/正在恢复时拒绝）。</summary>
	private static async Task HandleCreateRecoveryPointAsync(HttpListenerResponse response, string instanceId)
	{
		AppConfig config = LoadConfig();
		GameInstance instance = RequireInstance(config, instanceId);
		string gameDir = ResolveGameDirectory(config, instance);
		if (!Directory.Exists(gameDir))
		{
			await WriteJsonAsync(response, 400, new { ok = false, errorCode = "RECOVERY-NO-INSTANCE", message = "实例目录不存在：" + gameDir });
			return;
		}
		if (RunningInstanceRegistry.IsRunning(instanceId))
		{
			await WriteJsonAsync(response, 409, new { ok = false, errorCode = "RECOVERY-INSTANCE-RUNNING", message = "该实例正在运行，请先结束游戏进程再新建恢复点。" });
			return;
		}
		if (!RestoresInProgress.TryAdd(instanceId, 0))
		{
			await WriteJsonAsync(response, 409, new { ok = false, errorCode = "RECOVERY-ALREADY-IN-PROGRESS", message = "该实例已有恢复或新建恢复点操作正在进行，请稍后再试。" });
			return;
		}
		try
		{
			string root = RecoveryPointsRootFor(instanceId);
			string stamp = DateTimeOffset.UtcNow.ToString("yyyyMMdd-HHmmssfff");
			string snapshotId = "manual-" + stamp;
			int suffix = 1;
			while (Directory.Exists(Path.Combine(root, snapshotId)) || File.Exists(Path.Combine(root, snapshotId)))
			{
				snapshotId = "manual-" + stamp + "-" + suffix++;
			}
			InstanceTransactionResult result = await Task.Run(() => InstanceTransaction.CreateSnapshot(gameDir, root, snapshotId)).ConfigureAwait(false);
			await WriteJsonAsync(response, 200, new { ok = true, instanceId, snapshotId = result.SnapshotId, fileCount = result.Unchanged, message = "已新建恢复点：" + result.SnapshotId });
		}
		catch (InstanceTransactionException ex)
		{
			await WriteJsonAsync(response, 500, new { ok = false, errorCode = "RECOVERY-CREATE-FAILED", message = ex.Message });
		}
		catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException)
		{
			await WriteJsonAsync(response, 500, new { ok = false, errorCode = "RECOVERY-CREATE-FAILED", message = ex.Message });
		}
		finally
		{
			RestoresInProgress.TryRemove(instanceId, out _);
		}
	}

	/// <summary>自动恢复点的体积/文件数上限（默认 512 MB / 20000 个文件）；超过则跳过并记日志，避免安装前把大实例整份复制。</summary>
	internal static long AutoRecoveryPointMaxBytes = 512L * 1024 * 1024;
	internal static int AutoRecoveryPointMaxFiles = 20000;

	/// <summary>
	/// W2-3 第十二阶段：修改实例目录前自动落恢复点（非致命）。返回恢复点 id；跳过/失败返回 null，
	/// 调用方继续原流程。跳过原因只写日志，不改变安装结果。
	/// </summary>
	internal static string? TryCreateAutoRecoveryPoint(string instanceId, string gameDir, string reason) =>
		TryCreateAutoRecoveryPointWithReason(instanceId, gameDir, reason, out _);

	/// <summary>
	/// 与 <see cref="TryCreateAutoRecoveryPoint"/> 相同，但**把跳过原因也返回**。
	/// 存在的理由：实例超过体积/文件数上限时，自动恢复点被静默跳过，调用方只拿到 null，
	/// 界面会以为「装之前已经保过底」——真机验收里安装加载器就出现了这种假象。
	/// </summary>
	internal static string? TryCreateAutoRecoveryPointWithReason(string instanceId, string gameDir, string reason, out string? skipReason)
	{
		skipReason = null;
		if (string.IsNullOrWhiteSpace(instanceId) || string.IsNullOrWhiteSpace(gameDir) || !Directory.Exists(gameDir))
		{
			skipReason = "实例目录不存在，无法快照";
			return null;
		}
		if (RunningInstanceRegistry.IsRunning(instanceId))
		{
			skipReason = "实例正在运行，跳过快照";
			return null;
		}
		if (!RestoresInProgress.TryAdd(instanceId, 0))
		{
			skipReason = "该实例正在恢复中，跳过快照";
			return null;
		}
		try
		{
			long totalBytes = 0;
			int fileCount = 0;
			foreach (string file in Directory.EnumerateFiles(gameDir, "*", SearchOption.AllDirectories))
			{
				fileCount++;
				if (fileCount > AutoRecoveryPointMaxFiles) break;
				try { totalBytes += new FileInfo(file).Length; } catch (IOException) { }
				if (totalBytes > AutoRecoveryPointMaxBytes) break;
			}
			if (fileCount > AutoRecoveryPointMaxFiles || totalBytes > AutoRecoveryPointMaxBytes)
			{
				LauncherLog.Warn("[recovery] 跳过自动恢复点（" + reason + "）：实例过大 files=" + fileCount + " bytes=" + totalBytes);
				skipReason = "实例超过自动恢复点上限（>" + (AutoRecoveryPointMaxBytes / 1024 / 1024) + " MB 或 >" + AutoRecoveryPointMaxFiles + " 个文件），已跳过快照";
				return null;
			}
			string root = RecoveryPointsRootFor(instanceId);
			string stamp = DateTimeOffset.UtcNow.ToString("yyyyMMdd-HHmmssfff");
			string snapshotId = "auto-" + stamp;
			int suffix = 1;
			while (Directory.Exists(Path.Combine(root, snapshotId)) || File.Exists(Path.Combine(root, snapshotId)))
			{
				snapshotId = "auto-" + stamp + "-" + suffix++;
			}
			InstanceTransactionResult result = InstanceTransaction.CreateSnapshot(gameDir, root, snapshotId);
			LauncherLog.Info("[recovery] 已自动创建恢复点 " + result.SnapshotId + "（" + reason + "，files=" + result.Unchanged + "）");
			return result.SnapshotId;
		}
		catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidOperationException or InstanceTransactionException or ArgumentException)
		{
			LauncherLog.Warn("[recovery] 自动恢复点失败（" + reason + "），继续原流程：" + ex.Message);
			skipReason = "自动恢复点失败：" + ex.Message;
			return null;
		}
		finally
		{
			RestoresInProgress.TryRemove(instanceId, out _);
		}
	}
}
