using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 主题资产文件存储（设计 §2.1 / §5）。
///
/// <para>
/// 布局：&lt;themes 根&gt;/assets/&lt;ta-guid&gt;.png|jpg|webp + assets.json 索引。
/// 文件名只含服务端生成的 id；导入时按**魔数**定真实类型（改扩展名的 exe 一律拒）。
/// 写盘走 .partial → 原子改名；四类错误（格式/路径/尺寸/总量）全部在写盘前拒绝。
/// </para>
/// <para>
/// 配额：单图 ≤ 10 MiB、总量 ≤ 200 MiB、解码尺寸 ≤ 8192×8192（只读头部，不整图解码）。
/// 索引损坏时重建：以文件 + 哈希为准（§2.1）。
/// </para>
/// </summary>
internal sealed class ThemeAssetStore
{
	public const long MaxSingleImageBytes = 10L * 1024 * 1024;
	public const long MaxTotalBytes = 200L * 1024 * 1024;
	public const int MaxDimension = 8192;

	private static readonly Regex AssetIdRegex = new Regex(@"^ta-[0-9a-fA-F-]{36}$", RegexOptions.Compiled);

	private readonly string _root;
	private readonly object _gate = new object();
	private readonly Dictionary<string, ThemeAssetRecord> _index = new Dictionary<string, ThemeAssetRecord>(StringComparer.Ordinal);
	private bool _indexLoaded;

	internal sealed class ThemeAssetRecord
	{
		public string AssetId { get; set; } = string.Empty;
		public string Sha256 { get; set; } = string.Empty;
		public long Size { get; set; }
		public string Mime { get; set; } = string.Empty;
		public string Ext { get; set; } = string.Empty;
		public DateTimeOffset CreatedAt { get; set; }
	}

	internal enum ImportError
	{
		None,
		InvalidPath,
		InvalidFormat,
		TooLarge,
		DimensionsExceeded,
		QuotaExceeded
	}

	public ThemeAssetStore(string root)
	{
		_root = string.IsNullOrWhiteSpace(root)
			? Path.Combine(PlatformPaths.GetConfigDirectory(), "themes")
			: root;
		Directory.CreateDirectory(AssetsDirectory);
	}

	public string Root => _root;

	public string AssetsDirectory => Path.Combine(_root, "assets");

	private string IndexPath => Path.Combine(_root, "assets.json");

	internal static bool IsValidAssetId(string? assetId)
		=> assetId != null && AssetIdRegex.IsMatch(assetId);

	/// <summary>
	/// 校验导入字节并落盘。成功返回记录；失败不写任何文件（调用方据此给错误码）。
	/// </summary>
	internal (ThemeAssetRecord? Record, ImportError Error) Import(string? originalFileName, byte[] bytes)
	{
		// fileName 穿越防线：只允许裸文件名，任何路径分隔/绝对路径/编码变体都拒绝。
		if (!IsSafePlainFileName(originalFileName)) return (null, ImportError.InvalidPath);
		if (bytes == null || bytes.Length == 0) return (null, ImportError.InvalidFormat);
		if (bytes.Length > MaxSingleImageBytes) return (null, ImportError.TooLarge);

		(string mime, string ext)? sniffed = Sniff(bytes);
		if (sniffed == null) return (null, ImportError.InvalidFormat);
		if (ExceedsDimensions(bytes, sniffed.Value.mime)) return (null, ImportError.DimensionsExceeded);

		lock (_gate)
		{
			EnsureIndexLoadedLocked();
			long total = _index.Values.Sum(r => r.Size);
			if (total + bytes.Length > MaxTotalBytes) return (null, ImportError.QuotaExceeded);

			string assetId = "ta-" + Guid.NewGuid().ToString("D");
			string sha = Sha256Hex(bytes);
			string fileName = assetId + "." + sniffed.Value.ext;
			string finalPath = Path.Combine(AssetsDirectory, fileName);
			if (!ThemePaths.IsInsideDirectory(AssetsDirectory, finalPath)) return (null, ImportError.InvalidPath);

			string partialPath = finalPath + ".partial-" + Guid.NewGuid().ToString("N");
			try
			{
				File.WriteAllBytes(partialPath, bytes);
				File.Move(partialPath, finalPath);
			}
			finally
			{
				try { if (File.Exists(partialPath)) File.Delete(partialPath); } catch { }
			}

			var record = new ThemeAssetRecord
			{
				AssetId = assetId,
				Sha256 = sha,
				Size = bytes.Length,
				Mime = sniffed.Value.mime,
				Ext = sniffed.Value.ext,
				CreatedAt = DateTimeOffset.UtcNow
			};
			_index[assetId] = record;
			SaveIndexLocked();
			return (record, ImportError.None);
		}
	}

	/// <summary>取资产字节；不存在/损坏返回 false。只读，无写副作用。</summary>
	internal bool TryRead(string assetId, out byte[] bytes, out string mime)
	{
		bytes = Array.Empty<byte>();
		mime = string.Empty;
		if (!IsValidAssetId(assetId)) return false;

		ThemeAssetRecord? record;
		lock (_gate)
		{
			EnsureIndexLoadedLocked();
			if (!_index.TryGetValue(assetId, out record)) return false;
		}

		string path = Path.Combine(AssetsDirectory, assetId + "." + record.Ext);
		if (!ThemePaths.IsInsideDirectory(AssetsDirectory, path) || !File.Exists(path)) return false;

		bytes = File.ReadAllBytes(path);
		if (!string.Equals(Sha256Hex(bytes), record.Sha256, StringComparison.OrdinalIgnoreCase)) return false;
		mime = record.Mime;
		return true;
	}

	internal bool Exists(string assetId)
	{
		if (!IsValidAssetId(assetId)) return false;
		lock (_gate)
		{
			EnsureIndexLoadedLocked();
			return _index.ContainsKey(assetId);
		}
	}

	/// <summary>删除未被任何 profile 引用的资产；返回被删的 assetId 列表。</summary>
	internal (bool Ok, List<string> Deleted) TryDeleteUnreferenced(string assetId, IReadOnlyCollection<string> referencedIds)
	{
		if (!IsValidAssetId(assetId)) return (false, new List<string>());
		if (referencedIds != null && referencedIds.Contains(assetId)) return (false, new List<string>());

		lock (_gate)
		{
			EnsureIndexLoadedLocked();
			if (!_index.TryGetValue(assetId, out ThemeAssetRecord? record)) return (false, new List<string>());
			string path = Path.Combine(AssetsDirectory, assetId + "." + record.Ext);
			try { if (File.Exists(path)) File.Delete(path); } catch { /* 索引删掉即可，下次重建会跳过缺文件 */ }
			_index.Remove(assetId);
			SaveIndexLocked();
			return (true, new List<string> { assetId });
		}
	}

	/// <summary>只读列出索引（测试与诊断用）。</summary>
	internal IReadOnlyList<ThemeAssetRecord> List()
	{
		lock (_gate)
		{
			EnsureIndexLoadedLocked();
			return _index.Values.OrderBy(r => r.CreatedAt).ToList();
		}
	}

	private void EnsureIndexLoadedLocked()
	{
		if (_indexLoaded) return;
		_indexLoaded = true;
		try
		{
			if (File.Exists(IndexPath))
			{
				var records = JsonSerializer.Deserialize<List<ThemeAssetRecord>>(File.ReadAllText(IndexPath));
				if (records != null)
				{
					foreach (ThemeAssetRecord record in records)
					{
						if (record == null || !IsValidAssetId(record.AssetId)) continue;
						string path = Path.Combine(AssetsDirectory, record.AssetId + "." + record.Ext);
						if (File.Exists(path)) _index[record.AssetId] = record;
					}
					return;
				}
			}
		}
		catch
		{
			// 索引损坏：以文件为准重建（设计 §2.1）
		}
		RebuildIndexLocked();
	}

	private void RebuildIndexLocked()
	{
		_index.Clear();
		try
		{
			if (!Directory.Exists(AssetsDirectory)) return;
			foreach (string file in Directory.EnumerateFiles(AssetsDirectory))
			{
				string name = Path.GetFileName(file);
				int dot = name.LastIndexOf('.');
				if (dot <= 0) continue;
				string assetId = name.Substring(0, dot);
				string ext = name.Substring(dot + 1).ToLowerInvariant();
				if (!IsValidAssetId(assetId)) continue;
				if (ext != "png" && ext != "jpg" && ext != "webp") continue;
				try
				{
					byte[] bytes = File.ReadAllBytes(file);
					_index[assetId] = new ThemeAssetRecord
					{
						AssetId = assetId,
						Sha256 = Sha256Hex(bytes),
						Size = bytes.Length,
						Mime = ext == "png" ? "image/png" : ext == "jpg" ? "image/jpeg" : "image/webp",
						Ext = ext,
						CreatedAt = File.GetCreationTimeUtc(file)
					};
				}
				catch { /* 单文件读不到就跳过，不因一个坏文件让整个索引建不起来 */ }
			}
		}
		catch { /* 目录不可读时索引为空即可 */ }
	}

	private void SaveIndexLocked()
	{
		try
		{
			Directory.CreateDirectory(_root);
			string tmp = IndexPath + ".tmp";
			File.WriteAllText(tmp, JsonSerializer.Serialize(_index.Values.OrderBy(r => r.CreatedAt).ToList(), JsonOpts()));
			File.Copy(tmp, IndexPath, overwrite: true);
			File.Delete(tmp);
		}
		catch
		{
			// 索引写失败不回滚已落盘的资产文件：下次加载重建即可。
		}
	}

	private static JsonSerializerOptions JsonOpts() => new JsonSerializerOptions { WriteIndented = true };

	internal static string Sha256Hex(byte[] bytes)
	{
		using SHA256 sha = SHA256.Create();
		byte[] hash = sha.ComputeHash(bytes);
		return Convert.ToHexString(hash).ToLowerInvariant();
	}

	/// <summary>按魔数定真实类型。SVG/GIF/脚本一律返回 null。</summary>
	internal static (string Mime, string Ext)? Sniff(byte[] bytes)
	{
		if (bytes.Length >= 8 && bytes[0] == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47
			&& bytes[4] == 0x0D && bytes[5] == 0x0A && bytes[6] == 0x1A && bytes[7] == 0x0A)
		{
			return ("image/png", "png");
		}
		if (bytes.Length >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF)
		{
			return ("image/jpeg", "jpg");
		}
		if (bytes.Length >= 12
			&& bytes[0] == (byte)'R' && bytes[1] == (byte)'I' && bytes[2] == (byte)'F' && bytes[3] == (byte)'F'
			&& bytes[8] == (byte)'W' && bytes[9] == (byte)'E' && bytes[10] == (byte)'B' && bytes[11] == (byte)'P')
		{
			return ("image/webp", "webp");
		}
		return null;
	}

	/// <summary>只读头部定尺寸（不整图解码），超过上限返回 true。</summary>
	internal static bool ExceedsDimensions(byte[] bytes, string mime)
	{
		try
		{
			if (mime == "image/png" && bytes.Length >= 24)
			{
				// IHDR: width @16, height @20（大端）
				uint w = (uint)((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]);
				uint h = (uint)((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]);
				return w > MaxDimension || h > MaxDimension;
			}
			if (mime == "image/jpeg")
			{
				return JpegExceedsDimensions(bytes);
			}
			if (mime == "image/webp" && bytes.Length >= 30)
			{
				// VP8X: width-1 @24 (LE24), height-1 @27
				if (bytes[12] == (byte)'V' && bytes[13] == (byte)'P' && bytes[14] == (byte)'8' && bytes[15] == (byte)'X')
				{
					int w = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
					int h = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
					return w > MaxDimension || h > MaxDimension;
				}
			}
		}
		catch { return false; }
		return false;
	}

	private static bool JpegExceedsDimensions(byte[] bytes)
	{
		int i = 2; // 跳过 SOI
		while (i + 4 < bytes.Length)
		{
			if (bytes[i] != 0xFF) return false;
			byte marker = bytes[i + 1];
			int length = (bytes[i + 2] << 8) | bytes[i + 3];
			if (length < 2) return false;
			if (marker >= 0xC0 && marker <= 0xCF && marker != 0xC4 && marker != 0xC8 && marker != 0xCC)
			{
				if (i + 9 <= bytes.Length)
				{
					int h = (bytes[i + 5] << 8) | bytes[i + 6];
					int w = (bytes[i + 7] << 8) | bytes[i + 8];
					return w > MaxDimension || h > MaxDimension;
				}
				return false;
			}
			if (marker == 0xD9 || marker == 0xDA) return false; // EOI / SOS
			i += 2 + length;
		}
		return false;
	}

	/// <summary>只允许裸文件名：无目录分隔、无绝对路径、无控制字符。</summary>
	internal static bool IsSafePlainFileName(string? name)
	{
		if (string.IsNullOrWhiteSpace(name)) return false;
		string trimmed = name.Trim();
		if (trimmed.Length == 0 || trimmed.Length > 255) return false;
		if (trimmed.IndexOfAny(new[] { '/', '\\', ':' }) >= 0) return false;
		if (trimmed.Contains("..")) return false;
		foreach (char c in trimmed)
		{
			if (char.IsControl(c)) return false;
		}
		return true;
	}
}

/// <summary>themes 根的 containment 校验（设计 §5 路径行）。</summary>
internal static class ThemePaths
{
	internal static bool IsInsideDirectory(string root, string path)
	{
		try
		{
			string fullRoot = Path.GetFullPath(root);
			string fullPath = Path.GetFullPath(path);
			string rel = Path.GetRelativePath(fullRoot, fullPath);
			return rel.Length > 0 && !rel.StartsWith("..", StringComparison.Ordinal)
				&& !Path.IsPathRooted(rel);
		}
		catch
		{
			return false;
		}
	}
}
