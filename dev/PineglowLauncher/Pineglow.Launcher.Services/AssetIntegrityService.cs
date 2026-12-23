using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text.Json;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 启动前资产完整性检查：按版本 JSON 的 assetIndex 读取 indexes/&lt;id&gt;.json，
/// 统计 objects 期望数 / 实有数 / 缺失数，并对抽样文件做 SHA1 校验。
/// 只读、无网络；缺失对象清单供修复任务使用。
/// </summary>
public sealed record AssetIntegrityResult(
	bool VersionFilePresent,
	bool IndexPresent,
	string IndexId,
	int ExpectedObjects,
	int PresentObjects,
	int MissingCount,
	int SampleMismatches,
	IReadOnlyList<string> MissingHashes,
	string IndexFilePath,
	string IndexUrl,
	string IndexSha1)
{
	public bool IsComplete => IndexPresent && ExpectedObjects > 0 && MissingCount == 0 && SampleMismatches == 0;

	/// <summary>版本 JSON 是否声明了 assetIndex（老/测试版本可没有该字段，此时不做资源硬拦截）。</summary>
	public bool IndexConfigured => !string.IsNullOrWhiteSpace(IndexId);
}

public static class AssetIntegrityService
{
	public const int DefaultSampleSize = 32;

	public static AssetIntegrityResult Inspect(string gameDirectory, string? versionId, int sampleSize = DefaultSampleSize)
	{
		if (string.IsNullOrWhiteSpace(versionId))
			return new AssetIntegrityResult(false, false, string.Empty, 0, 0, 0, 0, Array.Empty<string>(), string.Empty, string.Empty, string.Empty);

		string versionJson = VersionResolver.GetVersionJsonPath(gameDirectory, versionId);
		if (!File.Exists(versionJson))
			return new AssetIntegrityResult(false, false, string.Empty, 0, 0, 0, 0, Array.Empty<string>(), string.Empty, string.Empty, string.Empty);

		string indexId = string.Empty;
		string indexUrl = string.Empty;
		string indexSha1 = string.Empty;
		try
		{
			using JsonDocument version = JsonDocument.Parse(File.ReadAllText(versionJson));
			if (version.RootElement.TryGetProperty("assetIndex", out JsonElement assetIndex) && assetIndex.ValueKind == JsonValueKind.Object)
			{
				indexId = JsonUtil.GetString(assetIndex, "id") ?? string.Empty;
				indexUrl = JsonUtil.GetString(assetIndex, "url") ?? string.Empty;
				indexSha1 = JsonUtil.GetString(assetIndex, "sha1") ?? string.Empty;
			}
		}
		catch
		{
			return new AssetIntegrityResult(true, false, string.Empty, 0, 0, 0, 0, Array.Empty<string>(), string.Empty, string.Empty, string.Empty);
		}

		if (string.IsNullOrWhiteSpace(indexId))
			return new AssetIntegrityResult(true, false, string.Empty, 0, 0, 0, 0, Array.Empty<string>(), string.Empty, indexUrl, indexSha1);

		string indexPath = Path.Combine(gameDirectory, "assets", "indexes", indexId + ".json");
		if (!File.Exists(indexPath))
			return new AssetIntegrityResult(true, false, indexId, 0, 0, 0, 0, Array.Empty<string>(), indexPath, indexUrl, indexSha1);

		List<string> missing = new List<string>();
		List<string> presentHashes = new List<string>();
		int expected = 0;
		try
		{
			using JsonDocument index = JsonDocument.Parse(File.ReadAllText(indexPath));
			if (!index.RootElement.TryGetProperty("objects", out JsonElement objects) || objects.ValueKind != JsonValueKind.Object)
				return new AssetIntegrityResult(true, true, indexId, 0, 0, 0, 0, Array.Empty<string>(), indexPath, indexUrl, indexSha1);

			string objectsRoot = Path.Combine(gameDirectory, "assets", "objects");
			foreach (JsonProperty item in objects.EnumerateObject())
			{
				string? hash = JsonUtil.GetString(item.Value, "hash");
				if (string.IsNullOrWhiteSpace(hash) || hash.Length < 2) continue;
				expected++;
				string file = Path.Combine(objectsRoot, hash.Substring(0, 2), hash);
				if (File.Exists(file)) presentHashes.Add(hash);
				else missing.Add(hash);
			}
		}
		catch
		{
			return new AssetIntegrityResult(true, false, indexId, 0, 0, 0, 0, Array.Empty<string>(), indexPath, indexUrl, indexSha1);
		}

		int mismatches = 0;
		foreach (string hash in presentHashes.OrderBy(x => x, StringComparer.Ordinal).Take(Math.Max(0, sampleSize)))
		{
			string file = Path.Combine(gameDirectory, "assets", "objects", hash.Substring(0, 2), hash);
			try
			{
				using SHA1 sha = SHA1.Create();
				using FileStream stream = File.OpenRead(file);
				string actual = Convert.ToHexString(sha.ComputeHash(stream)).ToLowerInvariant();
				if (!string.Equals(actual, hash, StringComparison.OrdinalIgnoreCase)) mismatches++;
			}
			catch
			{
				mismatches++;
			}
		}

		return new AssetIntegrityResult(
			true, true, indexId, expected, presentHashes.Count, missing.Count, mismatches,
			missing, indexPath, indexUrl, indexSha1);
	}
}
