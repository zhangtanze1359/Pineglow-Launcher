using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading;
using System.Threading.Tasks;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 模组本地化服务（v1.6.2）：三层协同——内置离线词典（零网络）→ 本地磁盘缓存（零网络）→ 可选在线翻译引擎（≤3s 超时，无 key 自动降级）。
/// </summary>
public sealed class TranslationService
{
	public const string GlossaryResourceName = "Pineglow.Launcher.Data.mod-glossary-zh.json";
	public const string SecretKeyName = "TranslationApiKey";
	public const int MaxBatchSize = 50;
	public const int MaxSingleTextLength = 1000;
	public static readonly TimeSpan DefaultOnlineTimeout = TimeSpan.FromMilliseconds(3000);

	private static readonly Lazy<GlossaryData> EmbeddedGlossary = new(LoadEmbeddedGlossary);
	private static readonly JsonSerializerOptions CacheJsonOptions = new()
	{
		WriteIndented = true,
		PropertyNameCaseInsensitive = true
	};

	private readonly GlossaryData _glossary;
	private readonly string _cacheFilePath;
	private readonly object _cacheGate = new();
	private Dictionary<string, TranslationCacheEntry>? _cache;
	private readonly TimeSpan _onlineTimeout;

	public TranslationService(string? cacheFilePath = null, TimeSpan? onlineTimeout = null)
	{
		_glossary = EmbeddedGlossary.Value;
		_cacheFilePath = string.IsNullOrWhiteSpace(cacheFilePath)
			? GetDefaultCachePath()
			: cacheFilePath;
		_onlineTimeout = onlineTimeout ?? DefaultOnlineTimeout;
	}

	public static string GetDefaultCachePath() =>
		Path.Combine(PlatformPaths.GetConfigDirectory(), "cache", "translations.json");

	public static bool IsApiKeyConfigured()
	{
		try { return !string.IsNullOrEmpty(SecretStore.Load(SecretKeyName)); }
		catch { return false; }
	}

	/// <summary>内置离线词典总条目数（模组名 + 分类 + 加载器 + 常用短语）。</summary>
	public int GlossaryEntryCount => _glossary.TotalCount;

	/// <summary>默认进程级实例（供 LocalApiService 复用内存缓存）。</summary>
	internal static TranslationService Default { get; } = new TranslationService();

	public sealed class TranslationItem
	{
		[JsonPropertyName("text")]
		public string Text { get; set; } = string.Empty;

		[JsonPropertyName("translated")]
		public string Translated { get; set; } = string.Empty;

		/// <summary>来源：glossary / cache / baidu / original / none。</summary>
		[JsonPropertyName("source")]
		public string Source { get; set; } = "none";

		/// <summary>是否由在线机器翻译产出（含命中机翻缓存的条目），供 UI 显示可见「机翻」标记。</summary>
		[JsonPropertyName("machineTranslated")]
		public bool MachineTranslated { get; set; }
	}

	public sealed class TranslationBatchResult
	{
		[JsonPropertyName("ok")]
		public bool Ok { get; set; } = true;

		[JsonPropertyName("targetLang")]
		public string TargetLang { get; set; } = "zh-CN";

		[JsonPropertyName("mode")]
		public string Mode { get; set; } = "glossary-only";

		[JsonPropertyName("degraded")]
		public bool Degraded { get; set; }

		[JsonPropertyName("maxBatchSize")]
		public int MaxBatchSize { get; set; } = TranslationService.MaxBatchSize;

		[JsonPropertyName("timeoutMs")]
		public int TimeoutMs { get; set; } = (int)DefaultOnlineTimeout.TotalMilliseconds;

		[JsonPropertyName("items")]
		public List<TranslationItem> Items { get; set; } = new();
	}

	private sealed class TranslationCacheEntry
	{
		[JsonPropertyName("translated")]
		public string Translated { get; set; } = string.Empty;

		[JsonPropertyName("provider")]
		public string Provider { get; set; } = "machine";

		[JsonPropertyName("updatedAt")]
		public string UpdatedAt { get; set; } = string.Empty;
	}

	private sealed class GlossaryData
	{
		public Dictionary<string, string> Mods { get; } = new(StringComparer.OrdinalIgnoreCase);
		public Dictionary<string, string> Categories { get; } = new(StringComparer.OrdinalIgnoreCase);
		public Dictionary<string, string> Loaders { get; } = new(StringComparer.OrdinalIgnoreCase);
		public Dictionary<string, string> Phrases { get; } = new(StringComparer.OrdinalIgnoreCase);
		public int TotalCount => Mods.Count + Categories.Count + Loaders.Count + Phrases.Count;
	}

	public static string ComputeCacheKey(string text, string targetLang)
	{
		string normLang = NormalizeTargetLang(targetLang).ToLowerInvariant();
		string normText = (text ?? string.Empty).Trim();
		byte[] hash = SHA256.HashData(Encoding.UTF8.GetBytes(normLang + "\0" + normText));
		return Convert.ToHexString(hash).ToLowerInvariant();
	}

	/// <summary>
	/// 批量翻译：按 已有中文 → 离线词典 → 本地缓存 → 可选在线引擎 的顺序解析；
	/// 超过 <see cref="MaxBatchSize"/> 抛出 <see cref="InvalidOperationException"/>（API 映射为 400）。
	/// </summary>
	public async Task<TranslationBatchResult> TranslateBatchAsync(
		IReadOnlyList<string> texts,
		string? targetLang = "zh-CN",
		ITranslationProvider? onlineProvider = null,
		bool allowOnline = true,
		CancellationToken ct = default)
	{
		if (texts == null)
		{
			texts = Array.Empty<string>();
		}

		if (texts.Count > MaxBatchSize)
		{
			throw new InvalidOperationException($"单次批量翻译最多支持 {MaxBatchSize} 条文本（当前 {texts.Count} 条）。");
		}

		string lang = NormalizeTargetLang(targetLang);
		bool onlineReady = allowOnline && onlineProvider != null && onlineProvider.IsConfigured;

		var result = new TranslationBatchResult
		{
			Ok = true,
			TargetLang = lang,
			Mode = onlineReady ? onlineProvider!.ProviderId : "glossary-only",
			MaxBatchSize = MaxBatchSize,
			TimeoutMs = (int)_onlineTimeout.TotalMilliseconds,
			Items = new List<TranslationItem>(texts.Count)
		};

		// 记录待在线翻译的索引与去重文本
		var missIndicesByText = new Dictionary<string, List<int>>(StringComparer.Ordinal);
		var missOrder = new List<string>();

		for (int i = 0; i < texts.Count; i++)
		{
			string raw = texts[i] ?? string.Empty;
			string trimmed = raw.Trim();
			if (trimmed.Length > MaxSingleTextLength)
			{
				trimmed = trimmed.Substring(0, MaxSingleTextLength);
			}

			if (string.IsNullOrEmpty(trimmed))
			{
				result.Items.Add(new TranslationItem { Text = raw, Translated = string.Empty, Source = "none" });
				continue;
			}

			// 1. 离线词典优先（命中零网络）
			if (TryLookupGlossary(trimmed, out string glossaryHit))
			{
				result.Items.Add(new TranslationItem
				{
					Text = raw,
					Translated = glossaryHit,
					Source = "glossary",
					MachineTranslated = false
				});
				continue;
			}

			// 2. 已包含中文的原文直接标记 original，避免误报「暂无中文」或浪费在线配额
			if (IsPrimarilyChinese(trimmed))
			{
				result.Items.Add(new TranslationItem
				{
					Text = raw,
					Translated = trimmed,
					Source = "original",
					MachineTranslated = false
				});
				continue;
			}

			// 3. 本地磁盘/内存缓存（二次同文本 0 网络）
			string cacheKey = ComputeCacheKey(trimmed, lang);
			if (TryReadCache(cacheKey, out TranslationCacheEntry cached))
			{
				result.Items.Add(new TranslationItem
				{
					Text = raw,
					Translated = cached.Translated,
					Source = "cache",
					MachineTranslated = !string.Equals(cached.Provider, "glossary", StringComparison.OrdinalIgnoreCase)
				});
				continue;
			}

			// 4. 暂放未命中项
			var pending = new TranslationItem
			{
				Text = raw,
				Translated = string.Empty,
				Source = "none",
				MachineTranslated = false
			};
			result.Items.Add(pending);

			if (onlineReady)
			{
				if (!missIndicesByText.TryGetValue(trimmed, out List<int>? list))
				{
					list = new List<int>();
					missIndicesByText[trimmed] = list;
					missOrder.Add(trimmed);
				}
				list.Add(i);
			}
		}

		// 5. 若启用在线引擎且有未命中项，在 ≤3s 超时下执行；失败/超时安全降级不抛异常
		if (onlineReady && missOrder.Count > 0)
		{
			using CancellationTokenSource timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
			timeoutCts.CancelAfter(_onlineTimeout);
			try
			{
				IReadOnlyList<string> translated = await onlineProvider!
					.TranslateBatchAsync(missOrder, lang, timeoutCts.Token)
					.ConfigureAwait(false);

				bool cacheDirty = false;
				for (int j = 0; j < missOrder.Count && j < translated.Count; j++)
				{
					string srcText = missOrder[j];
					string dstText = (translated[j] ?? string.Empty).Trim();
					if (string.IsNullOrEmpty(dstText)) continue;

					string cacheKey = ComputeCacheKey(srcText, lang);
					PutCacheInMemory(cacheKey, dstText, onlineProvider.ProviderId);
					cacheDirty = true;

					foreach (int idx in missIndicesByText[srcText])
					{
						result.Items[idx].Translated = dstText;
						result.Items[idx].Source = onlineProvider.ProviderId;
						result.Items[idx].MachineTranslated = true;
					}
				}

				if (cacheDirty)
				{
					PersistCacheSafely();
				}
			}
			catch (Exception ex)
			{
				result.Degraded = true;
				string reason = ex is OperationCanceledException ? "请求超时（>3s）" : ex.GetType().Name;
				LauncherLog.Warn($"在线翻译已降级为离线词典模式（{onlineProvider!.ProviderId}，原因：{reason}）。");
			}
		}

		return result;
	}

	public bool TryLookupGlossary(string text, out string translated)
	{
		translated = string.Empty;
		if (string.IsNullOrWhiteSpace(text)) return false;

		string key = text.Trim();
		if (_glossary.Mods.TryGetValue(key, out string? hit)
			|| _glossary.Phrases.TryGetValue(key, out hit)
			|| _glossary.Categories.TryGetValue(key, out hit)
			|| _glossary.Loaders.TryGetValue(key, out hit))
		{
			translated = hit;
			return true;
		}

		// 兼容常见来源/后缀修饰（例如 "Sodium (CurseForge)"、"Create Mod"）
		string stripped = StripCommonSuffixes(key);
		if (!string.Equals(stripped, key, StringComparison.Ordinal)
			&& _glossary.Mods.TryGetValue(stripped, out hit))
		{
			translated = hit;
			return true;
		}

		return false;
	}

	private static string StripCommonSuffixes(string text)
	{
		string s = text.Trim();
		string[] suffixes = { " (CurseForge)", " (Modrinth)", "（CurseForge）", "（Modrinth）", " Mod", " [Fabric]", " [Forge]", " [NeoForge]" };
		foreach (string suffix in suffixes)
		{
			if (s.EndsWith(suffix, StringComparison.OrdinalIgnoreCase) && s.Length > suffix.Length + 1)
			{
				return s.Substring(0, s.Length - suffix.Length).Trim();
			}
		}
		return s;
	}

	internal static bool IsPrimarilyChinese(string text)
	{
		int cjk = 0;
		int latin = 0;
		foreach (char ch in text)
		{
			if (ch >= '\u4E00' && ch <= '\u9FFF') cjk++;
			else if ((ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z')) latin++;
		}
		return cjk > 0 && cjk * 2 >= latin;
	}

	private static string NormalizeTargetLang(string? targetLang) =>
		string.IsNullOrWhiteSpace(targetLang) ? "zh-CN" : targetLang.Trim();

	private bool TryReadCache(string key, out TranslationCacheEntry entry)
	{
		lock (_cacheGate)
		{
			EnsureCacheLoadedLocked();
			if (_cache!.TryGetValue(key, out TranslationCacheEntry? found) && !string.IsNullOrWhiteSpace(found.Translated))
			{
				entry = found;
				return true;
			}
		}

		entry = null!;
		return false;
	}

	private void PutCacheInMemory(string key, string translated, string provider)
	{
		lock (_cacheGate)
		{
			EnsureCacheLoadedLocked();
			_cache![key] = new TranslationCacheEntry
			{
				Translated = translated,
				Provider = provider,
				UpdatedAt = CrashDumpService.FormatIsoLocal(DateTimeOffset.Now)
			};
		}
	}

	private void EnsureCacheLoadedLocked()
	{
		if (_cache != null) return;
		_cache = new Dictionary<string, TranslationCacheEntry>(StringComparer.Ordinal);
		try
		{
			if (!File.Exists(_cacheFilePath)) return;
			string json = File.ReadAllText(_cacheFilePath, Encoding.UTF8);
			Dictionary<string, TranslationCacheEntry>? loaded =
				JsonSerializer.Deserialize<Dictionary<string, TranslationCacheEntry>>(json, CacheJsonOptions);
			if (loaded != null)
			{
				foreach (KeyValuePair<string, TranslationCacheEntry> kv in loaded)
				{
					if (!string.IsNullOrWhiteSpace(kv.Key) && kv.Value != null && !string.IsNullOrWhiteSpace(kv.Value.Translated))
					{
						_cache[kv.Key] = kv.Value;
					}
				}
			}
		}
		catch
		{
			// 缓存损坏不阻塞翻译，忽略并以空表继续
		}
	}

	private void PersistCacheSafely()
	{
		try
		{
			byte[] payload;
			lock (_cacheGate)
			{
				EnsureCacheLoadedLocked();
				payload = JsonSerializer.SerializeToUtf8Bytes(_cache, CacheJsonOptions);
			}

			string? dir = Path.GetDirectoryName(Path.GetFullPath(_cacheFilePath));
			if (!string.IsNullOrWhiteSpace(dir))
			{
				Directory.CreateDirectory(dir);
			}

			string tmp = _cacheFilePath + ".tmp";
			File.WriteAllBytes(tmp, payload);
			File.Move(tmp, _cacheFilePath, overwrite: true);
		}
		catch
		{
			// 写缓存失败不影响当次翻译结果返回
		}
	}

	private static GlossaryData LoadEmbeddedGlossary()
	{
		GlossaryData data = new GlossaryData();
		Assembly asm = typeof(TranslationService).Assembly;
		using Stream? stream = asm.GetManifestResourceStream(GlossaryResourceName);
		if (stream == null)
		{
			throw new InvalidOperationException("缺少内置离线词典资源：" + GlossaryResourceName);
		}

		using JsonDocument doc = JsonDocument.Parse(stream);
		JsonElement root = doc.RootElement;
		CopySection(root, "mods", data.Mods);
		CopySection(root, "categories", data.Categories);
		CopySection(root, "loaders", data.Loaders);
		CopySection(root, "phrases", data.Phrases);
		return data;
	}

	private static void CopySection(JsonElement root, string prop, Dictionary<string, string> target)
	{
		if (!root.TryGetProperty(prop, out JsonElement section) || section.ValueKind != JsonValueKind.Object)
		{
			return;
		}
		foreach (JsonProperty kv in section.EnumerateObject())
		{
			if (kv.Value.ValueKind == JsonValueKind.String)
			{
				string val = (kv.Value.GetString() ?? string.Empty).Trim();
				if (!string.IsNullOrEmpty(kv.Name) && !string.IsNullOrEmpty(val))
				{
					target[kv.Name.Trim()] = val;
				}
			}
		}
	}
}
