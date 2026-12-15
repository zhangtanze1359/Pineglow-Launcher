using System;
using System.Collections.Generic;
using System.Linq;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// T-88：存档备份轮换。按数量上限（默认保留最近 10 份）与容量上限（默认 50 GB）
/// 清理更旧的备份。策略：
///   - 始终保留最新的一份（哪怕它单独就超过容量上限）；
///   - 从新到旧累加：份数 &lt; maxCount 且 字节数不超上限才保留，其余进删除列表；
///   - 删除前由调用方确认（手动路由要求 confirm=true；自动轮换随备份创建触发并逐条写日志）。
/// </summary>
public static class SaveBackupRotation
{
	public const int DefaultMaxCount = 10;
	public const long DefaultMaxBytes = 50L * 1024 * 1024 * 1024;

	public sealed record Plan(
		IReadOnlyList<BackupFileInfo> Keep,
		IReadOnlyList<BackupFileInfo> Delete,
		long TotalBytes,
		long KeptBytes,
		int KeptCount,
		int DeletedCount);

	/// <summary>纯规划：输入任意顺序的备份列表，输出保留/删除两组。不触碰磁盘。</summary>
	public static Plan PlanRotation(IEnumerable<BackupFileInfo> backups, int maxCount, long maxBytes)
	{
		int countLimit = maxCount < 1 ? 1 : maxCount;
		long byteLimit = maxBytes < 1 ? long.MaxValue : maxBytes;
		List<BackupFileInfo> ordered = (backups ?? Enumerable.Empty<BackupFileInfo>())
			.Where(b => b != null)
			.OrderByDescending(b => b.CreatedAt)
			.ThenByDescending(b => b.FileName, StringComparer.Ordinal)
			.ToList();

		var keep = new List<BackupFileInfo>();
		var delete = new List<BackupFileInfo>();
		long total = 0;
		long kept = 0;
		foreach (BackupFileInfo backup in ordered)
		{
			total += Math.Max(0, backup.SizeBytes);
			if (keep.Count == 0)
			{
				keep.Add(backup); // 最新一份必留
				kept += Math.Max(0, backup.SizeBytes);
				continue;
			}
			bool withinCount = keep.Count < countLimit;
			bool withinBytes = kept + Math.Max(0, backup.SizeBytes) <= byteLimit;
			if (withinCount && withinBytes)
			{
				keep.Add(backup);
				kept += Math.Max(0, backup.SizeBytes);
			}
			else
			{
				delete.Add(backup);
			}
		}
		// 删除时从最旧开始（日志/文件系统都更友好）
		delete.Reverse();
		return new Plan(keep, delete, total, kept, keep.Count, delete.Count);
	}

	/// <summary>执行规划：逐条删除并写日志（单条失败不中断，记入 Failed）。</summary>
	public static (List<string> Deleted, List<string> Failed) ApplyRotation(
		SaveBackupService service, GameInstance instance, Plan plan, Action<string>? log = null)
	{
		var deleted = new List<string>();
		var failed = new List<string>();
		foreach (BackupFileInfo backup in plan.Delete)
		{
			try
			{
				service.DeleteBackup(instance, backup);
				deleted.Add(backup.FileName);
				log?.Invoke($"[backup-rotate] 删除旧备份 {backup.FileName}（{backup.SizeText}），保留 {plan.KeptCount} 份 / {plan.KeptBytes} 字节");
			}
			catch (Exception ex)
			{
				failed.Add(backup.FileName);
				log?.Invoke($"[backup-rotate] 删除旧备份失败 {backup.FileName}：{ex.Message}");
			}
		}
		return (deleted, failed);
	}

	/// <summary>列出 → 规划 → 执行（读当前实例全部备份；返回本次实际删除与失败清单）。</summary>
	public static Plan Rotate(
		SaveBackupService service, GameInstance instance, int maxCount, long maxBytes, Action<string>? log = null)
	{
		List<BackupFileInfo> backups = service.GetBackups(instance);
		Plan plan = PlanRotation(backups, maxCount, maxBytes);
		if (plan.Delete.Count > 0)
		{
			ApplyRotation(service, instance, plan, log);
		}
		return plan;
	}
}
