using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// T-94 截图管理器服务：列目录、读图片字节（含魔数校验）、系统查看器/目录打开、批量删除。
/// 安全口径：
///   - 只允许 screenshots/ 目录下**裸文件名**（无路径分隔、无 ..、无盘符）；
///   - 扩展名白名单 png/jpg/jpeg/webp，其余（txt/exe/svg 等）拒绝；
///   - 读取/删除/打开前按真实文件头嗅探（PNG/JPEG/WebP 魔数），伪图片拒绝；
///   - 删除批量如实返回 deleted/failed，单条失败不中断。
/// </summary>
internal static class ScreenshotService
{
	private static readonly string[] AllowedExtensions = { ".png", ".jpg", ".jpeg", ".webp" };

	/// <summary>测试缝：非 null 时替代系统打开（入参为要打开的文件或目录完整路径；返回是否成功）。</summary>
	internal static Action<string>? OpenPathForTest { get; set; }

	internal sealed record ScreenshotItem(
		string FileName,
		long SizeBytes,
		string CreatedAt,
		string ModifiedAt,
		int Width,
		int Height,
		string ThumbnailUrl,
		string ImageUrl);

	internal static string GetScreenshotsDirectory(string gameDirectory)
		=> Path.Combine(gameDirectory, "screenshots");

	/// <summary>裸文件名 + 扩展名白名单（不做磁盘访问）。</summary>
	internal static bool IsSafeFileName(string? fileName)
	{
		if (string.IsNullOrWhiteSpace(fileName)) return false;
		string name = fileName.Trim();
		if (name.Length == 0 || name.Length > 255) return false;
		if (name.IndexOfAny(new[] { '/', '\\', ':', '\0' }) >= 0) return false;
		if (name.Contains("..", StringComparison.Ordinal)) return false;
		if (name.StartsWith(".", StringComparison.Ordinal)) return false;
		foreach (char c in name) { if (char.IsControl(c)) return false; }
		string ext = Path.GetExtension(name).ToLowerInvariant();
		return Array.IndexOf(AllowedExtensions, ext) >= 0;
	}

	/// <summary>完整路径 containment 校验：必须落在 screenshots/ 目录内。</summary>
	internal static bool IsInsideScreenshots(string gameDirectory, string fileName, out string fullPath)
	{
		fullPath = string.Empty;
		if (!IsSafeFileName(fileName)) return false;
		string dir = Path.GetFullPath(GetScreenshotsDirectory(gameDirectory));
		string candidate = Path.GetFullPath(Path.Combine(dir, fileName.Trim()));
		string prefix = dir.EndsWith(Path.DirectorySeparatorChar) ? dir : dir + Path.DirectorySeparatorChar;
		if (!candidate.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) return false;
		fullPath = candidate;
		return true;
	}

	internal static (string Mime, string Ext)? Sniff(byte[] bytes)
	{
		if (bytes.Length >= 8 && bytes[0] == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47
			&& bytes[4] == 0x0D && bytes[5] == 0x0A && bytes[6] == 0x1A && bytes[7] == 0x0A)
		{
			return ("image/png", ".png");
		}
		if (bytes.Length >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF)
		{
			return ("image/jpeg", ".jpg");
		}
		if (bytes.Length >= 12
			&& bytes[0] == (byte)'R' && bytes[1] == (byte)'I' && bytes[2] == (byte)'F' && bytes[3] == (byte)'F'
			&& bytes[8] == (byte)'W' && bytes[9] == (byte)'E' && bytes[10] == (byte)'B' && bytes[11] == (byte)'P')
		{
			return ("image/webp", ".webp");
		}
		return null;
	}

	internal static List<ScreenshotItem> List(string gameDirectory, string instanceId, string? token = null)
	{
		var items = new List<ScreenshotItem>();
		string dir = GetScreenshotsDirectory(gameDirectory);
		if (!Directory.Exists(dir)) return items;
		var files = new List<(FileInfo Info, byte[] Head)>();
		foreach (string path in Directory.EnumerateFiles(dir, "*", SearchOption.TopDirectoryOnly))
		{
			string name = Path.GetFileName(path);
			if (!IsSafeFileName(name)) continue;
			try
			{
				FileInfo info = new FileInfo(path);
				byte[] head = ReadHead(path, 64);
				if (Sniff(head) == null) continue; // 非图片魔数拒绝：不出现在列表
				files.Add((info, head));
			}
			catch
			{
				// 单文件读失败跳过
			}
		}

		string tokenQuery = string.IsNullOrEmpty(token) ? string.Empty : "?token=" + Uri.EscapeDataString(token);
		foreach ((FileInfo info, byte[] head) in files.OrderByDescending(f => f.Info.LastWriteTimeUtc).ThenByDescending(f => f.Info.Name, StringComparer.Ordinal))
		{
			(string? _, int width, int height) = ParseDimensions(head);
			string id = Uri.EscapeDataString(instanceId);
			string file = Uri.EscapeDataString(info.Name);
			string baseUrl = "/api/instances/" + id + "/screenshots/" + file + "/file";
			string imageUrl = baseUrl + tokenQuery;
			string thumbUrl = baseUrl + (string.IsNullOrEmpty(tokenQuery) ? "?thumb=1" : "?thumb=1&token=" + Uri.EscapeDataString(token!));
			items.Add(new ScreenshotItem(
				info.Name,
				info.Length,
				info.CreationTimeUtc.ToString("o"),
				info.LastWriteTimeUtc.ToString("o"),
				width,
				height,
				thumbUrl,
				imageUrl));
		}
		return items;
	}

	private static byte[] ReadHead(string path, int count)
	{
		using FileStream fs = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
		int size = (int)Math.Min(count, fs.Length);
		byte[] buffer = new byte[size];
		int read = 0;
		while (read < size)
		{
			int n = fs.Read(buffer, read, size - read);
			if (n <= 0) break;
			read += n;
		}
		return read == size ? buffer : buffer.AsSpan(0, read).ToArray();
	}

	/// <summary>只读头部定宽高（PNG IHDR / JPEG SOF / WebP VP8X·VP8·VP8L）；未知返回 0。</summary>
	internal static (string Mime, int Width, int Height) ParseDimensions(byte[] bytes)
	{
		(string Mime, string Ext)? sniff = Sniff(bytes);
		if (sniff == null) return (string.Empty, 0, 0);
		string mime = sniff.Value.Mime;
		try
		{
			if (mime == "image/png" && bytes.Length >= 24)
			{
				int w = (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19];
				int h = (bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23];
				return (mime, w, h);
			}
			if (mime == "image/webp" && bytes.Length >= 30)
			{
				if (bytes[12] == (byte)'V' && bytes[13] == (byte)'P' && bytes[14] == (byte)'8' && bytes[15] == (byte)'X')
				{
					int w = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
					int h = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
					return (mime, w, h);
				}
			}
		}
		catch { }
		return (mime, 0, 0);
	}

	/// <summary>读图片字节（含魔数校验）；失败返回错误码。</summary>
	internal static (byte[]? Bytes, string Mime, string? ErrorCode, string? ErrorMessage) ReadImage(string gameDirectory, string fileName)
	{
		if (!IsInsideScreenshots(gameDirectory, fileName, out string fullPath))
		{
			return (null, string.Empty, "invalid_path", "文件名不合法（仅允许 screenshots 目录下的 png/jpg/jpeg/webp 文件名）。");
		}
		if (!File.Exists(fullPath))
		{
			return (null, string.Empty, "not_found", "截图不存在：" + fileName);
		}
		byte[] bytes;
		try { bytes = File.ReadAllBytes(fullPath); }
		catch (Exception ex) { return (null, string.Empty, "read_failed", "读取截图失败：" + ex.Message); }
		(string Mime, string Ext)? sniff = Sniff(bytes);
		if (sniff == null)
		{
			return (null, string.Empty, "invalid_image", "文件内容不是受支持的图片（PNG/JPEG/WebP）。");
		}
		return (bytes, sniff.Value.Mime, null, null);
	}

	internal static (bool Ok, string Path, string? ErrorCode, string? ErrorMessage) Open(string gameDirectory, string? fileName)
	{
		string dir = GetScreenshotsDirectory(gameDirectory);
		if (string.IsNullOrWhiteSpace(fileName))
		{
			try
			{
				Directory.CreateDirectory(dir);
				Launch(dir);
				return (true, dir, null, null);
			}
			catch (Exception ex)
			{
				return (false, dir, "open_failed", "无法打开截图目录：" + ex.Message);
			}
		}

		if (!IsInsideScreenshots(gameDirectory, fileName!, out string fullPath))
		{
			return (false, string.Empty, "invalid_path", "文件名不合法（仅允许 screenshots 目录下的图片文件名）。");
		}
		if (!File.Exists(fullPath))
		{
			return (false, fullPath, "not_found", "截图不存在：" + fileName);
		}
		try
		{
			byte[] head = ReadHead(fullPath, 64);
			if (Sniff(head) == null)
			{
				return (false, fullPath, "invalid_image", "文件内容不是受支持的图片（PNG/JPEG/WebP）。");
			}
			Launch(fullPath);
			return (true, fullPath, null, null);
		}
		catch (Exception ex)
		{
			return (false, fullPath, "open_failed", "无法打开截图：" + ex.Message);
		}
	}

	private static void Launch(string path)
	{
		Action<string>? seam = OpenPathForTest;
		if (seam != null)
		{
			seam(path);
			return;
		}
		if (OperatingSystem.IsWindows())
		{
			Process.Start(new ProcessStartInfo { FileName = path, UseShellExecute = true });
		}
		else if (OperatingSystem.IsMacOS())
		{
			Process.Start("open", path);
		}
		else
		{
			Process.Start("xdg-open", path);
		}
	}

	internal static (List<string> Deleted, List<(string FileName, string Error)> Failed) DeleteMany(string gameDirectory, IEnumerable<string> fileNames)
	{
		var deleted = new List<string>();
		var failed = new List<(string, string)>();
		foreach (string raw in fileNames)
		{
			string name = (raw ?? string.Empty).Trim();
			try
			{
				if (!IsInsideScreenshots(gameDirectory, name, out string fullPath))
				{
					failed.Add((name, "invalid_path: 文件名不合法（仅允许 screenshots 目录下的图片文件名）"));
					continue;
				}
				if (!File.Exists(fullPath))
				{
					failed.Add((name, "not_found: 截图不存在"));
					continue;
				}
				byte[] head = ReadHead(fullPath, 64);
				if (Sniff(head) == null)
				{
					failed.Add((name, "invalid_image: 文件内容不是受支持的图片"));
					continue;
				}
				File.Delete(fullPath);
				deleted.Add(name);
			}
			catch (Exception ex)
			{
				failed.Add((name, ex.Message));
			}
		}
		return (deleted, failed);
	}
}
