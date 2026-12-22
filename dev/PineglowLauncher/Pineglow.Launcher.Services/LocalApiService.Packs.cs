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
/// 资源包与光影包的导入/删除/打开目录。
/// 列表接口仍在 <see cref="LocalApiService"/> 的 Mods 分部中；本文件只处理写动作。
/// 导入先做 zip 结构校验，再按目标类型落到 <c>resourcepacks/</c> 或 <c>shaderpacks/</c>，两类互不串目录。
/// </summary>
public static partial class LocalApiService
{
	/// <summary>base64 解码后的硬上限。20 MiB 编码后约 26.7 MiB，给 32 MiB JSON 上限留出余量。</summary>
	internal const int MaxLocalPackBytes = 20 * 1024 * 1024;
	private const long MaxLocalPackUncompressedBytes = 512L * 1024 * 1024;
	private const int MaxLocalPackEntries = 20_000;

	private static Task HandleImportResourcePackAsync(HttpListenerRequest request, HttpListenerResponse response, string instanceId)
		=> HandleImportLocalPackAsync(request, response, instanceId, ResourceContentKind.ResourcePack);

	private static Task HandleImportShaderPackAsync(HttpListenerRequest request, HttpListenerResponse response, string instanceId)
		=> HandleImportLocalPackAsync(request, response, instanceId, ResourceContentKind.Shader);

	private static Task HandleDeleteResourcePackAsync(HttpListenerRequest request, HttpListenerResponse response, string instanceId)
		=> HandleDeletePackAsync(request, response, instanceId, ResourceContentKind.ResourcePack);

	private static Task HandleDeleteShaderPackAsync(HttpListenerRequest request, HttpListenerResponse response, string instanceId)
		=> HandleDeletePackAsync(request, response, instanceId, ResourceContentKind.Shader);

	private static Task HandleOpenResourcePacksDirectoryAsync(HttpListenerResponse response, string instanceId)
		=> HandleOpenPackDirectoryAsync(response, instanceId, ResourceContentKind.ResourcePack);

	private static Task HandleOpenShaderPacksDirectoryAsync(HttpListenerResponse response, string instanceId)
		=> HandleOpenPackDirectoryAsync(response, instanceId, ResourceContentKind.Shader);

	private static Task HandleToggleResourcePackAsync(HttpListenerRequest request, HttpListenerResponse response, string instanceId)
		=> HandleTogglePackAsync(request, response, instanceId, ResourceContentKind.ResourcePack);

	private static Task HandleToggleShaderPackAsync(HttpListenerRequest request, HttpListenerResponse response, string instanceId)
		=> HandleTogglePackAsync(request, response, instanceId, ResourceContentKind.Shader);

	private static async Task HandleImportLocalPackAsync(
		HttpListenerRequest request, HttpListenerResponse response, string instanceId, ResourceContentKind kind)
	{
		RequestScope scope = BeginWriteScope(instanceId, requireNoBisect: true);
		GameInstance instance = scope.Instance!;
		string gameDir = scope.GameDirectory;

		using JsonDocument body = await ReadBodyAsync(request);
		string fileName = (JsonUtil.GetString(body.RootElement, "fileName") ?? string.Empty).Trim();
		string base64 = JsonUtil.GetString(body.RootElement, "base64") ?? string.Empty;
		string label = PackLabel(kind);
		if (base64.Length == 0)
		{
			throw new InvalidOperationException("没有收到" + label + "文件内容。请重新选择 .zip 文件。");
		}
		if (base64.Length > 32 * 1024 * 1024)
		{
			throw new InvalidOperationException(label + "文件过大：base64 请求体超过 32 MiB 上限。");
		}

		byte[] bytes;
		try
		{
			bytes = Convert.FromBase64String(base64);
		}
		catch (FormatException)
		{
			throw new InvalidOperationException(label + "文件内容不是合法的 base64。");
		}

		ValidatePackFileName(fileName, kind);
		if (bytes.Length == 0)
		{
			throw new InvalidOperationException(label + "文件为空。");
		}
		if (bytes.Length > MaxLocalPackBytes)
		{
			throw new InvalidOperationException(label + "文件超过 " + (MaxLocalPackBytes / (1024 * 1024)) + " MiB 上限。");
		}

		ValidatePackStructure(bytes, fileName, kind);
		string sha256 = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();

		string? duplicate = FindDuplicatePack(kind, instance, gameDir, bytes.Length, sha256);
		if (duplicate != null)
		{
			await WriteJsonAsync(response, 200, new
			{
				ok = true,
				duplicate = true,
				kind = PackKindText(kind),
				fileName = duplicate,
				sha256,
				sizeBytes = bytes.Length
			});
			return;
		}

		string tempDir = Path.Combine(Path.GetTempPath(), "pineglow-pack-" + Guid.NewGuid().ToString("N"));
		Directory.CreateDirectory(tempDir);
		string tempPath = Path.Combine(tempDir, fileName);
		try
		{
			await File.WriteAllBytesAsync(tempPath, bytes);
			string targetPath = kind == ResourceContentKind.Shader
				? new ShaderPackService(gameDir).Import(instance, tempPath)
				: new ResourcePackService(gameDir).ImportResourcePack(instance, tempPath);
			await WriteJsonAsync(response, 200, new
			{
				ok = true,
				duplicate = false,
				kind = PackKindText(kind),
				fileName = Path.GetFileName(targetPath),
				sha256,
				sizeBytes = bytes.Length
			});
		}
		finally
		{
			try { if (File.Exists(tempPath)) File.Delete(tempPath); } catch { /* 清理失败不掩盖主错误 */ }
			try { if (Directory.Exists(tempDir)) Directory.Delete(tempDir, recursive: true); } catch { }
		}
	}

	private static async Task HandleDeletePackAsync(
		HttpListenerRequest request, HttpListenerResponse response, string instanceId, ResourceContentKind kind)
	{
		RequestScope scope = BeginWriteScope(instanceId, requireNoBisect: true);
		GameInstance instance = scope.Instance!;
		string gameDir = scope.GameDirectory;

		using JsonDocument body = await ReadBodyAsync(request);
		string fileName = (JsonUtil.GetString(body.RootElement, "fileName") ?? string.Empty).Trim();
		ValidatePackFileName(fileName, kind, requireZip: false);

		bool deleted;
		if (kind == ResourceContentKind.Shader)
		{
			ShaderPackService service = new ShaderPackService(gameDir);
			ShaderPackInfo? pack = service.GetPacks(instance).FirstOrDefault(p => p.FileName == fileName);
			if (pack == null) throw new InvalidOperationException("光影包不存在：" + fileName);
			service.Delete(pack);
			deleted = true;
		}
		else
		{
			ResourcePackService service = new ResourcePackService(gameDir);
			ResourcePackInfo? pack = service.GetResourcePacks(instance).FirstOrDefault(p => p.FileName == fileName);
			if (pack == null) throw new InvalidOperationException("资源包不存在：" + fileName);
			service.DeleteResourcePack(pack);
			deleted = true;
		}

		await WriteJsonAsync(response, 200, new { ok = deleted, kind = PackKindText(kind), fileName });
	}

	private static async Task HandleOpenPackDirectoryAsync(
		HttpListenerResponse response, string instanceId, ResourceContentKind kind)
	{
		RequestScope scope = BeginReadScope(instanceId);
		GameInstance instance = scope.Instance!;
		string gameDir = scope.GameDirectory;
		if (kind == ResourceContentKind.Shader)
		{
			new ShaderPackService(gameDir).OpenDirectory(instance);
		}
		else
		{
			new ResourcePackService(gameDir).OpenResourcePacksDirectory(instance);
		}

		await WriteJsonAsync(response, 200, new { ok = true, kind = PackKindText(kind) });
	}

	private static string PackLabel(ResourceContentKind kind) => kind == ResourceContentKind.Shader ? "光影包" : "资源包";

	private static string PackKindText(ResourceContentKind kind) => kind == ResourceContentKind.Shader ? "shader" : "resourcepack";

	/// <summary>停用后缀：文件仍在目录里，游戏/光影加载器只认 .zip，因此重命名即「停用」。</summary>
	private const string DisabledPackSuffix = ".disabled";

	/// <summary>
	/// 启停一个资源包 / 光影包：<c>name.zip</c> ↔ <c>name.zip.disabled</c> 重命名。
	/// 只做内存与磁盘上的原子重命名，不删文件；同名冲突时明确报错而不是覆盖。
	/// </summary>
	private static async Task HandleTogglePackAsync(
		HttpListenerRequest request, HttpListenerResponse response, string instanceId, ResourceContentKind kind)
	{
		RequestScope scope = BeginWriteScope(instanceId, requireNoBisect: true);
		GameInstance instance = scope.Instance!;
		string gameDir = scope.GameDirectory;

		using JsonDocument body = await ReadBodyAsync(request);
		string fileName = (JsonUtil.GetString(body.RootElement, "fileName") ?? string.Empty).Trim();
		string label = PackLabel(kind);
		if (string.IsNullOrWhiteSpace(fileName))
		{
			throw new InvalidOperationException("缺少" + label + "文件名。");
		}
		if (fileName.IndexOfAny(new[] { '/', '\\', '\0' }) >= 0 || Path.GetFileName(fileName) != fileName)
		{
			throw new InvalidOperationException(label + "文件名包含非法路径字符。");
		}

		string directory = kind == ResourceContentKind.Shader
			? new ShaderPackService(gameDir).GetDirectory(instance)
			: new ResourcePackService(gameDir).GetResourcePacksDirectory(instance);
		Directory.CreateDirectory(directory);

		bool disabling = !fileName.EndsWith(DisabledPackSuffix, StringComparison.OrdinalIgnoreCase);
		if (!disabling)
		{
			// 停用文件只接受 .zip.disabled，避免把无关文件改名成可加载形态。
			ValidatePackFileName(fileName.Substring(0, fileName.Length - DisabledPackSuffix.Length), kind);
		}
		else
		{
			ValidatePackFileName(fileName, kind, requireZip: false);
			if (!fileName.EndsWith(".zip", StringComparison.OrdinalIgnoreCase))
			{
				throw new InvalidOperationException("只能启停 .zip 格式的" + label + "。");
			}
		}

		string activeName = disabling ? fileName : fileName.Substring(0, fileName.Length - DisabledPackSuffix.Length);
		string activePath = Path.Combine(directory, activeName);
		string disabledPath = activePath + DisabledPackSuffix;

		if (disabling)
		{
			if (!File.Exists(activePath)) throw new InvalidOperationException(label + "不存在：" + activeName);
			if (File.Exists(disabledPath)) throw new InvalidOperationException("同名停用文件已存在：" + Path.GetFileName(disabledPath));
			File.Move(activePath, disabledPath);
		}
		else
		{
			if (!File.Exists(disabledPath)) throw new InvalidOperationException("已停用的" + label + "不存在：" + fileName);
			if (File.Exists(activePath)) throw new InvalidOperationException("同名" + label + "已处于启用状态：" + activeName);
			File.Move(disabledPath, activePath);
		}

		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			kind = PackKindText(kind),
			fileName = Path.GetFileName(disabling ? disabledPath : activePath),
			isEnabled = !disabling
		});
	}

	private static void ValidatePackFileName(string fileName, ResourceContentKind kind, bool requireZip = true)
	{
		string label = PackLabel(kind);
		if (string.IsNullOrWhiteSpace(fileName))
		{
			throw new InvalidOperationException("缺少" + label + "文件名。");
		}
		if (fileName.IndexOfAny(new[] { '/', '\\', '\0' }) >= 0 || Path.GetFileName(fileName) != fileName)
		{
			throw new InvalidOperationException(label + "文件名包含非法路径字符。");
		}
		if (requireZip && (!fileName.EndsWith(".zip", StringComparison.OrdinalIgnoreCase)
			|| fileName.EndsWith(".zip.disabled", StringComparison.OrdinalIgnoreCase)))
		{
			throw new InvalidOperationException("只能导入 .zip 格式的" + label + "。");
		}
	}

	/// <summary>
	/// 结构校验：必须是可读 zip；条目路径不允许穿越；解压总量与条目数有上限；
	/// 资源包必须在根目录有 <c>pack.mcmeta</c>，光影包必须包含可执行的 <c>shaders/</c> 文件。
	/// 先校验后落盘，失败时目标目录不会出现半截文件。
	/// </summary>
	private static void ValidatePackStructure(byte[] bytes, string fileName, ResourceContentKind kind)
	{
		string label = PackLabel(kind);
		if (bytes.Length < 4 || bytes[0] != 0x50 || bytes[1] != 0x4B)
		{
			throw new InvalidOperationException("不是有效的 zip 文件：" + fileName);
		}

		try
		{
			using ZipArchive archive = new ZipArchive(new MemoryStream(bytes, writable: false), ZipArchiveMode.Read);
			if (archive.Entries.Count == 0)
			{
				throw new InvalidOperationException(label + " zip 为空，没有可读取的条目。");
			}
			if (archive.Entries.Count > MaxLocalPackEntries)
			{
				throw new InvalidOperationException(label + " zip 条目过多，疑似压缩炸弹，已拒绝导入。");
			}

			long totalUncompressed = 0;
			bool hasResourceMetadata = false;
			bool hasShaderCode = false;
			foreach (ZipArchiveEntry entry in archive.Entries)
			{
				string name = entry.FullName.Replace('\\', '/');
				if (name.Contains("..", StringComparison.Ordinal) || Path.IsPathRooted(name))
				{
					throw new InvalidOperationException(label + " zip 内含非法路径：" + name);
				}

				totalUncompressed += entry.Length;
				if (totalUncompressed > MaxLocalPackUncompressedBytes)
				{
					throw new InvalidOperationException(label + " 解压后超过 512 MiB，疑似压缩炸弹，已拒绝导入。");
				}
				if (entry.Length > 16L * 1024 * 1024 && entry.CompressedLength > 0
					&& entry.Length / entry.CompressedLength > 100)
				{
					throw new InvalidOperationException(label + " zip 内含高压缩比条目，疑似压缩炸弹，已拒绝导入：" + name);
				}

				string lower = name.ToLowerInvariant();
				if (kind == ResourceContentKind.ResourcePack && lower == "pack.mcmeta")
				{
					hasResourceMetadata = true;
				}
				if (kind == ResourceContentKind.Shader && lower.StartsWith("shaders/", StringComparison.Ordinal)
					&& IsShaderSourceFile(lower))
				{
					hasShaderCode = true;
				}
			}

			if (kind == ResourceContentKind.ResourcePack && !hasResourceMetadata)
			{
				throw new InvalidOperationException("资源包根目录缺少 pack.mcmeta，Minecraft 无法识别，已拒绝导入。");
			}
			if (kind == ResourceContentKind.Shader && !hasShaderCode)
			{
				throw new InvalidOperationException("光影包缺少 shaders/ 下的着色器文件（.vsh/.fsh/.frag/.glsl），已拒绝导入。");
			}
		}
		catch (InvalidDataException ex)
		{
			throw new InvalidOperationException(label + " zip 结构损坏，无法读取：" + ex.Message);
		}
	}

	private static bool IsShaderSourceFile(string lowerName)
	{
		return lowerName.EndsWith(".vsh", StringComparison.Ordinal)
			|| lowerName.EndsWith(".fsh", StringComparison.Ordinal)
			|| lowerName.EndsWith(".frag", StringComparison.Ordinal)
			|| lowerName.EndsWith(".glsl", StringComparison.Ordinal)
			|| lowerName.EndsWith(".csh", StringComparison.Ordinal)
			|| lowerName.EndsWith(".gsh", StringComparison.Ordinal);
	}

	private static string? FindDuplicatePack(
		ResourceContentKind kind, GameInstance instance, string gameDir, long sizeBytes, string sha256)
	{
		IEnumerable<string> paths = kind == ResourceContentKind.Shader
			? new ShaderPackService(gameDir).GetPacks(instance).Select(p => p.FullPath)
			: new ResourcePackService(gameDir).GetResourcePacks(instance).Select(p => p.FullPath);
		foreach (string path in paths)
		{
			try
			{
				if (new FileInfo(path).Length != sizeBytes) continue;
				if (string.Equals(ComputeFileSha256(path), sha256, StringComparison.OrdinalIgnoreCase))
				{
					return Path.GetFileName(path);
				}
			}
			catch
			{
				// 单个文件读不到时继续比对其它包；不能因为一个坏文件让导入整体失败。
			}
		}
		return null;
	}
}
