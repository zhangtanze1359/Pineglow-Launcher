using System;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// W2-4 第八阶段：真实启动链路上的最近一次启动管线快照（按实例 ID 索引），供 API/UI 与进程对账读取；
/// 同时给出实例运行登记文件位置（实例游戏目录下 logs/.pineglow/running.json，避免污染用户存档目录）。
/// </summary>
public static class LaunchSessionRegistry
{
	private static readonly ConcurrentDictionary<string, LaunchPipelineSnapshot> Latest = new(StringComparer.Ordinal);

	public static void Record(string key, LaunchPipelineSnapshot snapshot)
	{
		if (string.IsNullOrWhiteSpace(key) || snapshot == null) return;
		Latest[key] = snapshot;
	}

	public static LaunchPipelineSnapshot? Get(string? key)
		=> string.IsNullOrWhiteSpace(key) ? null : Latest.TryGetValue(key!, out LaunchPipelineSnapshot? snap) ? snap : null;

	public static RunningProcessJournal? JournalFor(LaunchProfile profile)
	{
		if (string.IsNullOrWhiteSpace(profile.InstanceId) || string.IsNullOrWhiteSpace(profile.GameDirectory)) return null;
		return new RunningProcessJournal(Path.Combine(profile.GameDirectory, "logs", ".pineglow"));
	}

	public static string SubjectKey(LaunchProfile profile)
		=> !string.IsNullOrWhiteSpace(profile.InstanceId) ? profile.InstanceId : profile.VersionId ?? string.Empty;

	/// <summary>真实 OS 进程启动时间（UTC）探测器：同 pid 必须启动时间完全相等才算同一进程。</summary>
	public static DateTimeOffset? ProbeProcess(int pid)
	{
		try
		{
			using Process p = Process.GetProcessById(pid);
			return new DateTimeOffset(p.StartTime.ToUniversalTime(), TimeSpan.Zero);
		}
		catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception)
		{
			return null;
		}
	}

	internal static void ClearForTest() => Latest.Clear();
}
