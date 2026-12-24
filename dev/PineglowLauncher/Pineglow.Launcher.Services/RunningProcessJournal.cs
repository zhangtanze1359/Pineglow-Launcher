using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;

namespace Pineglow.Launcher.Services;

public sealed record RunningProcessEntry(int Pid, DateTimeOffset StartTimeUtc, string InstanceId);

public sealed record RunningProcessReconcileResult(IReadOnlyList<RunningProcessEntry> Alive, IReadOnlyList<RunningProcessEntry> Stale, bool FileCorrupt, string? Note);

/// <summary>
/// W2-4 第三阶段：运行中游戏登记 running.json（pid + 进程启动时间用于身份对账，绝不仅凭 pid 判定存活——
/// pid 会被系统复用）。只读写登记文件；真实进程启动/探测由调用方提供，重启后 Reconcile 把已退出/被复用的条目标为 stale 并只写回 alive。
/// </summary>
public sealed class RunningProcessJournal
{
	private readonly string _root;
	public string StatePath { get; }
	private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase, WriteIndented = true };

	public RunningProcessJournal(string rootDirectory)
	{
		if (string.IsNullOrWhiteSpace(rootDirectory)) throw new ArgumentException("运行登记目录不能为空", nameof(rootDirectory));
		_root = Path.GetFullPath(rootDirectory);
		StatePath = Path.Combine(_root, "running.json");
	}

	public void Register(RunningProcessEntry entry, DateTimeOffset now)
	{
		if (entry == null) throw new ArgumentNullException(nameof(entry));
		if (entry.Pid <= 0) throw new ArgumentOutOfRangeException(nameof(entry), "pid 必须为正整数");
		if (string.IsNullOrWhiteSpace(entry.InstanceId)) throw new ArgumentException("InstanceId 不能为空", nameof(entry));
		List<RunningProcessEntry> all = Load(out _, out _);
		all.RemoveAll(e => e.Pid == entry.Pid || string.Equals(e.InstanceId, entry.InstanceId, StringComparison.Ordinal));
		all.Add(new RunningProcessEntry(entry.Pid, entry.StartTimeUtc.ToUniversalTime(), entry.InstanceId));
		Write(all);
	}

	/// <summary>读取登记；损坏 JSON 另存为 running.json.corrupt-* 后返回空列表，不静默丢弃证据。</summary>
	public List<RunningProcessEntry> Load(out bool corrupt, out string? note)
	{
		corrupt = false; note = null;
		if (!File.Exists(StatePath)) return new List<RunningProcessEntry>();
		try
		{
			using JsonDocument doc = JsonDocument.Parse(File.ReadAllText(StatePath, Encoding.UTF8));
			var list = new List<RunningProcessEntry>();
			if (doc.RootElement.TryGetProperty("processes", out JsonElement arr) && arr.ValueKind == JsonValueKind.Array)
			{
				foreach (JsonElement e in arr.EnumerateArray())
				{
					if (!e.TryGetProperty("pid", out JsonElement pidEl) || !pidEl.TryGetInt32(out int pid) || pid <= 0) continue;
					if (!e.TryGetProperty("instanceId", out JsonElement idEl) || string.IsNullOrWhiteSpace(idEl.GetString())) continue;
					DateTimeOffset started = e.TryGetProperty("startTimeUtc", out JsonElement stEl) && stEl.TryGetDateTimeOffset(out DateTimeOffset parsed) ? parsed.ToUniversalTime() : DateTimeOffset.MinValue;
					list.Add(new RunningProcessEntry(pid, started, idEl.GetString()!));
				}
			}
			return list;
		}
		catch (JsonException ex)
		{
			corrupt = true;
			string backup = StatePath + ".corrupt-" + DateTimeOffset.UtcNow.ToString("yyyyMMdd-HHmmss");
			try { File.Move(StatePath, backup, overwrite: false); note = "running.json 损坏，已另存 " + Path.GetFileName(backup) + "：" + ex.Message; }
			catch (IOException) { note = "running.json 损坏且另存失败：" + ex.Message; }
			return new List<RunningProcessEntry>();
		}
	}

	/// <summary>对账：probe(pid) 返回当前同 pid 进程的真实启动时间（无该进程返回 null）。仅当 pid 存在且启动时间完全相等才算 alive；其余 stale。把 alive 写回登记文件。</summary>
	public RunningProcessReconcileResult Reconcile(Func<int, DateTimeOffset?> probe)
	{
		if (probe == null) throw new ArgumentNullException(nameof(probe));
		List<RunningProcessEntry> entries = Load(out bool corrupt, out string? note);
		var alive = new List<RunningProcessEntry>(); var stale = new List<RunningProcessEntry>();
		foreach (RunningProcessEntry e in entries)
		{
			DateTimeOffset? actual = probe(e.Pid);
			bool matches = actual.HasValue && e.StartTimeUtc != DateTimeOffset.MinValue && actual.Value.ToUniversalTime() == e.StartTimeUtc.ToUniversalTime();
			if (matches) alive.Add(e); else stale.Add(e);
		}
		Write(alive);
		return new RunningProcessReconcileResult(alive, stale, corrupt, note);
	}

	private void Write(IReadOnlyList<RunningProcessEntry> entries)
	{
		Directory.CreateDirectory(_root);
		string tmp = StatePath + ".tmp";
		File.WriteAllText(tmp, JsonSerializer.Serialize(new { schemaVersion = 1, processes = entries }, JsonOpts), new UTF8Encoding(false));
		File.Move(tmp, StatePath, overwrite: true);
	}
}
