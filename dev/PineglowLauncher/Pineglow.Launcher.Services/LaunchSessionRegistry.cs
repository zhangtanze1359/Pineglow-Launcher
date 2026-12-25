using System;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// W2-4 第八阶段：真实启动链路上的最近一次启动管线快照（按实例 ID 索引），供 API/UI 与进程对账读取；
/// 同时给出实例运行登记文件位置（实例游戏目录下 logs/.pineglow/running.json，避免污染用户存档目录）。
/// </summary>
public static class LaunchSessionRegistry
{
	private static readonly ConcurrentDictionary<string, LaunchPipelineSnapshot> Latest = new(StringComparer.Ordinal);
	private static readonly JsonSerializerOptions JsonOpts = new()
	{
		PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
		WriteIndented = false,
		Converters = { new JsonStringEnumConverter() }
	};
	internal const string SnapshotFileName = "launch-pipeline-last.json";

	public static void Record(string key, LaunchPipelineSnapshot snapshot)
	{
		if (string.IsNullOrWhiteSpace(key) || snapshot == null) return;
		Latest[key] = snapshot;
	}

	public static LaunchPipelineSnapshot? Get(string? key)
		=> string.IsNullOrWhiteSpace(key) ? null : Latest.TryGetValue(key!, out LaunchPipelineSnapshot? snap) ? snap : null;

	/// <summary>持久化最近一次启动快照到实例 logs/.pineglow/launch-pipeline-last.json（原子写），重启启动器后仍可回读上次失败步骤。</summary>
	public static void Persist(string? gameDirectory, LaunchPipelineSnapshot? snapshot)
	{
		if (string.IsNullOrWhiteSpace(gameDirectory) || snapshot == null) return;
		try
		{
			string dir = Path.Combine(gameDirectory, "logs", ".pineglow");
			Directory.CreateDirectory(dir);
			string path = Path.Combine(dir, SnapshotFileName);
			string tmp = path + ".tmp";
			File.WriteAllText(tmp, JsonSerializer.Serialize(snapshot, JsonOpts), new UTF8Encoding(false));
			File.Move(tmp, path, overwrite: true);
		}
		catch (IOException) { /* 观测持久化失败不影响启动结果 */ }
		catch (UnauthorizedAccessException) { }
	}

	/// <summary>先取内存快照；重启后内存为空时从实例 logs/.pineglow/launch-pipeline-last.json 回读（损坏/缺失返回 null）。</summary>
	public static LaunchPipelineSnapshot? GetOrLoad(string? key, string? gameDirectory)
	{
		LaunchPipelineSnapshot? snap = Get(key);
		if (snap != null || string.IsNullOrWhiteSpace(key) || string.IsNullOrWhiteSpace(gameDirectory)) return snap;
		try
		{
			string path = Path.Combine(gameDirectory, "logs", ".pineglow", SnapshotFileName);
			if (!File.Exists(path)) return null;
			LaunchPipelineSnapshot? loaded = JsonSerializer.Deserialize<LaunchPipelineSnapshot>(File.ReadAllText(path, Encoding.UTF8), JsonOpts);
			if (loaded != null) Latest[key!] = loaded;
			return loaded;
		}
		catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or NotSupportedException)
		{
			return null;
		}
	}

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
