using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 静态资源托管。
/// <para>
/// ui/ 目录的静态文件托管（含 SPA 回退与路径越界校验）。
/// </para>
/// </summary>
public static partial class LocalApiService
{
	/* ================= 静态文件 ================= */

	private static async Task ServeStaticAsync(HttpListenerContext context, string path)
	{
		HttpListenerResponse response = context.Response;
		string relative = path.TrimStart('/');
		if (string.IsNullOrEmpty(relative))
		{
			relative = "index.html";
		}

		string uiRoot = Host.UiRoot;
		string full = Path.GetFullPath(Path.Combine(uiRoot, relative.Replace('/', Path.DirectorySeparatorChar)));
		if (!IsPathWithinRoot(uiRoot, full) || !File.Exists(full))
		{
			await WriteJsonAsync(response, 404, new { error = "Not Found: " + path });
			return;
		}

		string contentType = "application/octet-stream";
		string ext = Path.GetExtension(full).ToLowerInvariant();
		switch (ext)
		{
			case ".html":
				contentType = "text/html; charset=utf-8";
				break;
			case ".css":
				contentType = "text/css; charset=utf-8";
				break;
			case ".js":
				contentType = "application/javascript; charset=utf-8";
				break;
			case ".json":
				contentType = "application/json; charset=utf-8";
				break;
			case ".png":
				contentType = "image/png";
				break;
			case ".jpg":
			case ".jpeg":
				contentType = "image/jpeg";
				break;
			case ".svg":
				contentType = "image/svg+xml";
				break;
			case ".ico":
				contentType = "image/x-icon";
				break;
			case ".woff2":
				contentType = "font/woff2";
				break;
		}

		response.ContentType = contentType;
		byte[] bytes = await File.ReadAllBytesAsync(full);
		string fileName = Path.GetFileName(full);
		bool isIndex = fileName.Equals("index.html", StringComparison.OrdinalIgnoreCase)
			|| fileName.Equals("v2.html", StringComparison.OrdinalIgnoreCase);
		bool isHead = string.Equals(context.Request.HttpMethod, "HEAD", StringComparison.OrdinalIgnoreCase);
		if (isIndex)
		{
			bytes = Encoding.UTF8.GetBytes(Encoding.UTF8.GetString(bytes).Replace("__PINEGLOW_SESSION_TOKEN__", SessionToken, StringComparison.Ordinal));
			/* index.html 每请求注入会话 token，必须不可缓存；token 不得进入缓存键。 */
			response.Headers["Cache-Control"] = "no-store";
			response.Headers["Pragma"] = "no-cache";
			response.ContentLength64 = bytes.Length;
			if (isHead) return;
			await response.OutputStream.WriteAsync(bytes, 0, bytes.Length);
			return;
		}

		/* 非入口静态资源：强验证头 + 协商压缩；默认 no-cache（带 ETag 复验），避免升级后加载旧资源。 */
		FileInfo info = new FileInfo(full);
		bool compressible = IsCompressibleStatic(full);
		string encoding = compressible ? NegotiateStaticEncoding(context.Request) : string.Empty;
		byte[] payload = bytes;
		string etag = "\"" + info.Length.ToString("x", System.Globalization.CultureInfo.InvariantCulture)
			+ "-" + info.LastWriteTimeUtc.Ticks.ToString("x", System.Globalization.CultureInfo.InvariantCulture)
			+ (encoding.Length == 0 ? "" : "-" + encoding) + "\"";
		DateTime lastModified = info.LastWriteTimeUtc;

		response.Headers["ETag"] = etag;
		response.Headers["Last-Modified"] = lastModified.ToString("R", System.Globalization.CultureInfo.InvariantCulture);
		response.Headers["Cache-Control"] = "no-cache";
		if (compressible) response.Headers["Vary"] = "Accept-Encoding";

		if (IsStaticNotModified(context.Request, etag, lastModified))
		{
			response.StatusCode = 304;
			response.ContentLength64 = 0;
			return;
		}
		if (encoding.Length > 0)
		{
			string cacheKey = full + "|" + info.Length.ToString(System.Globalization.CultureInfo.InvariantCulture)
				+ "|" + info.LastWriteTimeUtc.Ticks.ToString(System.Globalization.CultureInfo.InvariantCulture)
				+ "|" + encoding;
			payload = StaticCompressedCache.GetOrAdd(cacheKey, _ => CompressStaticBytes(bytes, encoding));
			response.Headers["Content-Encoding"] = encoding;
		}
		response.ContentLength64 = payload.Length;
		if (isHead) return;
		await response.OutputStream.WriteAsync(payload, 0, payload.Length);
	}

	private static readonly ConcurrentDictionary<string, byte[]> StaticCompressedCache = new();

	private static bool IsCompressibleStatic(string full)
	{
		string ext = Path.GetExtension(full).ToLowerInvariant();
		return ext is ".css" or ".js" or ".json" or ".svg" or ".txt" or ".xml" or ".map";
	}

	private static string NegotiateStaticEncoding(HttpListenerRequest request)
	{
		string? accept = request.Headers["Accept-Encoding"];
		if (string.IsNullOrWhiteSpace(accept)) return string.Empty;
		bool br = false, gzip = false;
		foreach (string raw in accept.Split(','))
		{
			string[] parts = raw.Trim().Split(';');
			string name = parts[0].Trim().ToLowerInvariant();
			if (name.Length == 0) continue;
			double q = 1;
			for (int i = 1; i < parts.Length; i++)
			{
				string p = parts[i].Trim();
				if (p.StartsWith("q=", StringComparison.OrdinalIgnoreCase)
					&& double.TryParse(p.Substring(2), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out double parsed))
				{
					q = parsed;
				}
			}
			if (q <= 0) continue;
			if (name == "br") br = true;
			else if (name == "gzip" || name == "*") gzip = true;
		}
		return br ? "br" : gzip ? "gzip" : string.Empty;
	}

	private static byte[] CompressStaticBytes(byte[] bytes, string encoding)
	{
		using MemoryStream output = new MemoryStream();
		using (Stream compressor = encoding == "br"
			? new BrotliStream(output, CompressionLevel.Optimal, leaveOpen: true)
			: new GZipStream(output, CompressionLevel.Optimal, leaveOpen: true))
		{
			compressor.Write(bytes, 0, bytes.Length);
		}
		return output.ToArray();
	}

	private static bool IsStaticNotModified(HttpListenerRequest request, string etag, DateTime lastModified)
	{
		string? ifNoneMatch = request.Headers["If-None-Match"];
		if (!string.IsNullOrWhiteSpace(ifNoneMatch))
		{
			foreach (string raw in ifNoneMatch.Split(','))
			{
				string tag = raw.Trim();
				if (tag == "*" || tag == etag || tag == "W/" + etag || "W/" + tag == etag) return true;
			}
			return false;
		}
		string? ifModifiedSince = request.Headers["If-Modified-Since"];
		if (!string.IsNullOrWhiteSpace(ifModifiedSince)
			&& DateTimeOffset.TryParse(ifModifiedSince, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal, out DateTimeOffset since))
		{
			/* HTTP 日期只有秒级精度；lastModified 截断到秒后再比较。 */
			DateTime modifiedSeconds = new DateTime(lastModified.Ticks - (lastModified.Ticks % TimeSpan.TicksPerSecond), DateTimeKind.Utc);
			return modifiedSeconds <= since.UtcDateTime;
		}
		return false;
	}
}
