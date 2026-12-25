using System;
using System.IO;
using System.Text;
using System.Text.Json;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// W3-3 R7：保存上次成功验签的更新清单，远端全部不可达时离线回退。
/// 读取时强制重新验签（UpdateSignatureVerifier.Verify）；缓存带抓取时间，调用方必须标注「来自缓存/时间」而非冒充在线。
/// </summary>
public static class UpdateManifestCache
{
	internal static string? DirectoryOverrideForTest { get; set; }
	/// <summary>缓存最长保留期（默认 30 天）；超期即使签名仍有效也拒绝，避免长期离线使用陈旧版本/下载地址。</summary>
	internal static TimeSpan MaxAge { get; set; } = TimeSpan.FromDays(30);
	private static readonly JsonSerializerOptions JsonOpts = new()
	{
		PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
		PropertyNameCaseInsensitive = true,
		WriteIndented = false
	};

	private sealed class Envelope
	{
		public int SchemaVersion { get; set; } = 1;
		public DateTimeOffset FetchedAtUtc { get; set; }
		public string SourceUrl { get; set; } = string.Empty;
		public UpdateManifest? Manifest { get; set; }
	}

	private static string CachePath()
	{
		string dir = DirectoryOverrideForTest ?? Path.Combine(PlatformPaths.GetConfigDirectory(), "update-cache");
		return Path.Combine(dir, "manifest.json");
	}

	public static void Save(UpdateManifest manifest, string sourceUrl, DateTimeOffset fetchedAtUtc)
	{
		if (manifest == null) return;
		try
		{
			string path = CachePath();
			Directory.CreateDirectory(Path.GetDirectoryName(path)!);
			var env = new Envelope { SchemaVersion = 1, FetchedAtUtc = fetchedAtUtc.ToUniversalTime(), SourceUrl = sourceUrl ?? string.Empty, Manifest = manifest };
			string tmp = path + ".tmp";
			File.WriteAllText(tmp, JsonSerializer.Serialize(env, JsonOpts), new UTF8Encoding(false));
			File.Move(tmp, path, overwrite: true);
		}
		catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or NotSupportedException or JsonException) { /* 缓存失败不影响在线结果 */ }
	}

	public static bool TryLoad(out UpdateManifest? manifest, out string sourceUrl, out DateTimeOffset fetchedAtUtc)
	{
		manifest = null; sourceUrl = string.Empty; fetchedAtUtc = default;
		try
		{
			string path = CachePath();
			if (!File.Exists(path)) return false;
			Envelope? env = JsonSerializer.Deserialize<Envelope>(File.ReadAllText(path, Encoding.UTF8), JsonOpts);
			if (env == null || env.SchemaVersion != 1 || env.Manifest == null || string.IsNullOrWhiteSpace(env.Manifest.Version)) return false;
			UpdateSignatureVerifier.Verify(env.Manifest); // 离线缓存仍必须通过独立验签，否则拒绝
			if (env.FetchedAtUtc == default || DateTimeOffset.UtcNow - env.FetchedAtUtc.ToUniversalTime() > MaxAge)
			{
				TryDelete(path); // 过期缓存顺手清理，避免长期残留
				return false;
			}
			manifest = env.Manifest;
			sourceUrl = env.SourceUrl ?? string.Empty;
			fetchedAtUtc = env.FetchedAtUtc;
			return true;
		}
		catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or NotSupportedException or UpdateSignatureException or InvalidOperationException or ArgumentException)
		{
			return false;
		}
	}

	/// <summary>删除本机离线清单缓存（供用户/维护清理；不存在时静默）。</summary>
	public static void Clear()
	{
		try { TryDelete(CachePath()); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or NotSupportedException) { }
	}

	private static void TryDelete(string path)
	{
		try { if (File.Exists(path)) File.Delete(path); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or NotSupportedException) { }
	}
}
