using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 本地 Mod 导入。前端以 base64 传单个 .jar（受 32 MiB JSON 请求体上限约束），
/// 后端先做结构校验与去重，再走 <see cref="ModService.ImportMod"/> 的原子落盘。
/// </summary>
public static partial class LocalApiService
{
	/// <summary>base64 解码后的硬上限。20 MiB 编码后约 26.7 MiB，给 32 MiB JSON 上限留出余量。</summary>
	internal const int MaxLocalModBytes = 20 * 1024 * 1024;
	private const long MaxLocalModUncompressedBytes = 256L * 1024 * 1024;
	private const int MaxLocalModEntries = 20_000;

	private static async Task HandleImportLocalModAsync(HttpListenerRequest request, HttpListenerResponse response, string instanceId)
	{
		RequestScope scope = BeginWriteScope(instanceId, requireNoBisect: true);
		AppConfig config = scope.Config;
		GameInstance instance = scope.Instance!;
		string gameDir = scope.GameDirectory;

		using JsonDocument body = await ReadBodyAsync(request);
		string fileName = (JsonUtil.GetString(body.RootElement, "fileName") ?? string.Empty).Trim();
		string base64 = JsonUtil.GetString(body.RootElement, "base64") ?? string.Empty;
		if (base64.Length == 0)
		{
			throw new InvalidOperationException("没有收到 Mod 文件内容。请重新选择 .jar 文件。");
		}
		if (base64.Length > 32 * 1024 * 1024)
		{
			throw new InvalidOperationException("Mod 文件过大：base64 请求体超过 32 MiB 上限。");
		}

		byte[] bytes;
		try
		{
			bytes = Convert.FromBase64String(base64);
		}
		catch (FormatException)
		{
			throw new InvalidOperationException("Mod 文件内容不是合法的 base64。");
		}

		ValidateLocalModFileName(fileName);
		if (bytes.Length == 0)
		{
			throw new InvalidOperationException("Mod 文件为空。");
		}
		if (bytes.Length > MaxLocalModBytes)
		{
			throw new InvalidOperationException("Mod 文件超过 " + (MaxLocalModBytes / (1024 * 1024)) + " MiB 上限，请改用在线安装。");
		}

		ValidateJarStructure(bytes, fileName);
		ModService modService = new ModService(gameDir);
		string sha256 = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();

		// 完全相同的文件已经在 mods 里（启用或禁用都算）→ 不重复落盘。
		ModFile? duplicate = (await modService.GetModsAsync(instance)).FirstOrDefault(mod =>
			mod.SizeBytes == bytes.Length && ComputeFileSha256(mod.FullPath) == sha256);
		if (duplicate != null)
		{
			await WriteJsonAsync(response, 200, new
			{
				ok = true,
				duplicate = true,
				fileName = duplicate.FileName,
				sha256,
				sizeBytes = bytes.Length
			});
			return;
		}

		string tempDir = Path.Combine(Path.GetTempPath(), "pineglow-mod-" + Guid.NewGuid().ToString("N"));
		Directory.CreateDirectory(tempDir);
		string tempPath = Path.Combine(tempDir, fileName);
		try
		{
			await File.WriteAllBytesAsync(tempPath, bytes);
			string targetPath = modService.ImportMod(instance, tempPath);
			await WriteJsonAsync(response, 200, new
			{
				ok = true,
				duplicate = false,
				fileName = Path.GetFileName(targetPath),
				sha256,
				sizeBytes = bytes.Length
			});
		}
		finally
		{
			try { if (File.Exists(tempPath)) File.Delete(tempPath); } catch { /* 临时文件清理失败不掩盖主错误 */ }
			try { if (Directory.Exists(tempDir)) Directory.Delete(tempDir, recursive: true); } catch { }
		}
	}

	private static void ValidateLocalModFileName(string fileName)
	{
		if (string.IsNullOrWhiteSpace(fileName))
		{
			throw new InvalidOperationException("缺少 Mod 文件名。");
		}
		if (fileName.IndexOfAny(new[] { '/', '\\', '\0' }) >= 0 || Path.GetFileName(fileName) != fileName)
		{
			throw new InvalidOperationException("Mod 文件名包含非法路径字符。");
		}
		if (!fileName.EndsWith(".jar", StringComparison.OrdinalIgnoreCase) || fileName.EndsWith(".jar.disabled", StringComparison.OrdinalIgnoreCase))
		{
			throw new InvalidOperationException("只能导入 .jar 文件。");
		}
	}

	/// <summary>
	/// 结构校验：必须是可读 zip；条目路径不允许穿越；解压总量与条目数有上限；
	/// 至少要有一个 Mod 元数据文件（Fabric/Quilt/Forge/NeoForge/legacy/Manifest）。
	/// 先校验后落盘，失败时 mods 目录不会出现半截文件。
	/// </summary>
	private static void ValidateJarStructure(byte[] bytes, string fileName)
	{
		if (bytes.Length < 4 || bytes[0] != 0x50 || bytes[1] != 0x4B)
		{
			throw new InvalidOperationException("不是有效的 jar/zip 文件：" + fileName);
		}

		try
		{
			using ZipArchive archive = new ZipArchive(new MemoryStream(bytes, writable: false), ZipArchiveMode.Read);
			if (archive.Entries.Count == 0)
			{
				throw new InvalidOperationException("jar 文件为空，没有可读取的条目。");
			}
			if (archive.Entries.Count > MaxLocalModEntries)
			{
				throw new InvalidOperationException("jar 条目过多，疑似压缩炸弹，已拒绝导入。");
			}

			long totalUncompressed = 0;
			bool hasModMetadata = false;
			foreach (ZipArchiveEntry entry in archive.Entries)
			{
				string name = entry.FullName.Replace('\\', '/');
				if (name.Contains("..", StringComparison.Ordinal) || Path.IsPathRooted(name))
				{
					throw new InvalidOperationException("jar 内含非法路径：" + name);
					}

				totalUncompressed += entry.Length;
				if (totalUncompressed > MaxLocalModUncompressedBytes)
				{
					throw new InvalidOperationException("jar 解压后超过 256 MiB，疑似压缩炸弹，已拒绝导入。");
				}
				if (entry.Length > 16L * 1024 * 1024 && entry.CompressedLength > 0
					&& entry.Length / entry.CompressedLength > 100)
				{
					throw new InvalidOperationException("jar 内含高压缩比条目，疑似压缩炸弹，已拒绝导入：" + name);
				}

				string lower = name.ToLowerInvariant();
				if (lower == "meta-inf/manifest.mf"
					|| lower == "fabric.mod.json"
					|| lower == "quilt.mod.json"
					|| lower == "meta-inf/mods.toml"
					|| lower == "meta-inf/neoforge.mods.toml"
					|| lower == "mcmod.info")
				{
					hasModMetadata = true;
				}
			}

			if (!hasModMetadata)
			{
				throw new InvalidOperationException("jar 里没有找到 Mod 元数据（fabric.mod.json / mods.toml / mcmod.info / Manifest），已拒绝导入。");
			}
		}
		catch (InvalidDataException ex)
		{
			throw new InvalidOperationException("jar 结构损坏，无法读取：" + ex.Message);
		}
	}

	private static string ComputeFileSha256(string path)
	{
		try
		{
			using FileStream stream = File.OpenRead(path);
			return Convert.ToHexString(SHA256.HashData(stream)).ToLowerInvariant();
		}
		catch
		{
			return string.Empty;
		}
	}
}
