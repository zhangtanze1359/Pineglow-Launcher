using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 下载来源历史的**落盘**（2026-12-27，handoff「来源历史只在内存，重启丢」）。
///
/// <para>
/// 原来 <see cref="DownloadSourceDiagnostics"/> 的事件只活在 <c>ConcurrentDictionary</c> 里，
/// 关掉启动器就清零 —— 用户重开后再看「最近 N 次」是空白，跨重启的失败模式（先失败两次再成功）
/// 根本无从复盘。这里把它落到**独立小文件**（不是 config.json）：
/// </para>
/// <list type="bullet">
///   <item><c>diagnostics/download-sources.json</c>：与配置写入契约解耦，不会触发
///   「迁移只写回一次」那类断言；</item>
///   <item>每个资源类仍限制 <see cref="HistoryLimit"/> 条、最多 <see cref="MaxResourceClasses"/> 类；</item>
///   <item>读写失败一律降级为「只用内存」——诊断数据不能影响下载本身。</item>
/// </list>
/// </summary>
public static partial class DownloadSourceDiagnostics
{
	/// <summary>落盘文件相对配置目录的路径片段。</summary>
	internal const string PersistenceRelativePath = "diagnostics/download-sources.json";

	/// <summary>最多保留的资源类数量（超出的按「最近事件最旧」淘汰）。</summary>
	internal const int MaxResourceClasses = 24;

	/// <summary>写盘节流：同一次突发里最多每 <see cref="PersistThrottle"/> 写一次。</summary>
	private static readonly TimeSpan PersistThrottle = TimeSpan.FromSeconds(1);

	private static readonly object PersistGate = new();
	private static bool _loaded;
	private static DateTimeOffset _lastPersistAt = DateTimeOffset.MinValue;
	private static int _persistFailures;

	/// <summary>仅测试用：覆盖落盘路径（null = 用产品默认路径）。</summary>
	internal static string? PersistencePathForTest { get; set; }

	/// <summary>仅测试用：可替换时钟（配合节流断言）。</summary>
	internal static Func<DateTimeOffset>? ClockOverrideForTest { get; set; }

	/// <summary>落盘失败计数（诊断用；不为 0 说明这台机器写不了诊断目录）。</summary>
	public static int PersistFailures => _persistFailures;

	internal static string PersistencePath()
		=> PersistencePathForTest ?? Path.Combine(PlatformPaths.GetConfigDirectory(), PersistenceRelativePath);

	private static DateTimeOffset Now() => ClockOverrideForTest?.Invoke() ?? DateTimeOffset.UtcNow;

	/// <summary>首次用到时从磁盘回填；文件缺失/损坏都当空历史。</summary>
	internal static void EnsureLoaded()
	{
		if (_loaded) return;
		lock (PersistGate)
		{
			if (_loaded) return;
			_loaded = true;
			try
			{
				string path = PersistencePath();
				if (!File.Exists(path)) return;
				PersistedHistory? payload = JsonSerializer.Deserialize<PersistedHistory>(File.ReadAllText(path), JsonOptions);
				if (payload?.Events == null) return;
				foreach (KeyValuePair<string, List<PersistedEvent>> pair in payload.Events)
				{
					if (string.IsNullOrWhiteSpace(pair.Key) || pair.Value == null) continue;
					ConcurrentQueue<DownloadSourceEvent> queue = Events.GetOrAdd(pair.Key, _ => new ConcurrentQueue<DownloadSourceEvent>());
					foreach (PersistedEvent item in pair.Value.TakeLast(HistoryLimit))
					{
						queue.Enqueue(new DownloadSourceEvent(
							item.At ?? DateTimeOffset.MinValue,
							item.Succeeded,
							item.HitHost,
							item.UsedFallback,
							item.Attempts,
							item.Error));
					}
					SeedRecordIfMissing(pair.Key);
				}
			}
			catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or NotSupportedException)
			{
				_persistFailures++;
				// 读不回来就当没有历史：绝不能因为诊断文件坏了而影响下载。
			}
		}
	}

	/// <summary>
	/// 回填摘要：历史里有、摘要里没有的资源类，按最后一条事件推一条摘要。
	/// 没有摘要的话，端点 <c>records</c> 里根本不会出现这个类，历史等于白存。
	/// </summary>
	private static void SeedRecordIfMissing(string resourceClass)
	{
		try
		{
			if (!Events.TryGetValue(resourceClass, out ConcurrentQueue<DownloadSourceEvent>? queue)) return;
			DownloadSourceEvent[] items = queue.ToArray();
			if (items.Length == 0) return;
			DownloadSourceEvent last = items[items.Length - 1];
			int trailingFailures = 0;
			for (int i = items.Length - 1; i >= 0 && !items[i].Succeeded; i--)
			{
				trailingFailures++;
			}
			DownloadSourceRecord record = new DownloadSourceRecord(
				resourceClass,
				Array.Empty<string>(),
				null,
				last.HitHost,
				last.UsedFallback,
				last.Attempts,
				last.Error,
				last.Succeeded,
				last.At,
				items.Where(e => e.Succeeded).Select(e => (DateTimeOffset?)e.At).LastOrDefault(),
				items.Where(e => !e.Succeeded).Select(e => (DateTimeOffset?)e.At).LastOrDefault(),
				trailingFailures);
			SeedRecordFromHistory(resourceClass, record);
		}
		catch
		{
			// 推摘要失败不影响历史本身。
		}
	}

	/// <summary>把当前内存历史写回磁盘（节流；原子替换）。</summary>
	internal static void Persist(bool force = false)
	{
		lock (PersistGate)
		{
			DateTimeOffset now = Now();
			if (!force && now - _lastPersistAt < PersistThrottle) return;
			try
			{
				string path = PersistencePath();
				string dir = Path.GetDirectoryName(path)!;
				Directory.CreateDirectory(dir);

				PersistedHistory payload = new PersistedHistory { Version = 1, Events = new Dictionary<string, List<PersistedEvent>>(StringComparer.Ordinal) };
				foreach (KeyValuePair<string, ConcurrentQueue<DownloadSourceEvent>> pair in Events
					.OrderByDescending(kv => kv.Value.LastOrDefault()?.At ?? DateTimeOffset.MinValue)
					.ThenBy(kv => kv.Key, StringComparer.Ordinal)
					.Take(MaxResourceClasses))
				{
					payload.Events[pair.Key] = pair.Value.TakeLast(HistoryLimit)
						.Select(e => new PersistedEvent
						{
							At = e.At,
							Succeeded = e.Succeeded,
							HitHost = e.HitHost,
							UsedFallback = e.UsedFallback,
							Attempts = e.Attempts,
							Error = e.Error,
						})
						.ToList();
				}

				string temp = path + ".tmp";
				File.WriteAllText(temp, JsonSerializer.Serialize(payload, JsonOptions));
				File.Move(temp, path, overwrite: true);
				_lastPersistAt = now;
			}
			catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or NotSupportedException or ArgumentException)
			{
				_persistFailures++;
			}
		}
	}

	/// <summary>测试用：清空内存与磁盘历史，并把「已加载」标记复位。</summary>
	internal static void ResetPersistenceForTest()
	{
		lock (PersistGate)
		{
			_loaded = true; // 先保持已加载，避免随后一次 EnsureLoaded 又读回旧文件
			try
			{
				string path = PersistencePath();
				if (File.Exists(path)) File.Delete(path);
				if (File.Exists(path + ".tmp")) File.Delete(path + ".tmp");
			}
			catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or NotSupportedException)
			{
				_persistFailures++;
			}
			_lastPersistAt = DateTimeOffset.MinValue;
			_loaded = false;
		}
	}

	/// <summary>
	/// 测试用：只清内存、**保留磁盘文件**，用于模拟「重启后回填」。
	/// （<see cref="ResetPersistenceForTest"/> 会连文件一起删，是「干净机器」语义。）
	/// </summary>
	internal static void ResetMemoryForTestKeepingFile()
	{
		lock (PersistGate)
		{
			Events.Clear();
			_loaded = false;
			_lastPersistAt = DateTimeOffset.MinValue;
		}
	}

	private static readonly JsonSerializerOptions JsonOptions = new()
	{
		PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
		PropertyNameCaseInsensitive = true,
		WriteIndented = false,
	};

	internal sealed class PersistedHistory
	{
		public int Version { get; set; }

		public Dictionary<string, List<PersistedEvent>>? Events { get; set; }
	}

	internal sealed class PersistedEvent
	{
		public DateTimeOffset? At { get; set; }

		public bool Succeeded { get; set; }

		public string? HitHost { get; set; }

		public bool UsedFallback { get; set; }

		public int? Attempts { get; set; }

		public string? Error { get; set; }
	}
}
