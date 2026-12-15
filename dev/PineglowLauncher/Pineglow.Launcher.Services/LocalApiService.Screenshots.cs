using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// T-94 截图管理器路由（4 条）：
///   GET  /api/instances/{id}/screenshots
///   GET  /api/instances/{id}/screenshots/{fileName}/file（?thumb=1 返回同一文件，前端自行缩放）
///   POST /api/instances/{id}/screenshots/open   { fileName }（空串开目录）
///   POST /api/instances/{id}/screenshots/delete { fileNames[] }
/// </summary>
public static partial class LocalApiService
{
	private static async Task HandleListScreenshotsAsync(HttpListenerResponse response, string instanceId)
	{
		RequestScope scope = BeginReadScope(instanceId);
		GameInstance instance = scope.Instance!;
		List<ScreenshotService.ScreenshotItem> items = ScreenshotService.List(scope.GameDirectory, instanceId, SessionToken);
		await WriteJsonAsync(response, 200, new
		{
			instanceId = instanceId,
			directory = ScreenshotService.GetScreenshotsDirectory(scope.GameDirectory),
			items = items.Select(i => new
			{
				fileName = i.FileName,
				sizeBytes = i.SizeBytes,
				createdAt = i.CreatedAt,
				modifiedAt = i.ModifiedAt,
				width = i.Width,
				height = i.Height,
				thumbnailUrl = i.ThumbnailUrl,
				imageUrl = i.ImageUrl
			})
		});
	}

	private static async Task HandleGetScreenshotFileAsync(HttpListenerRequest request, HttpListenerResponse response, string instanceId, string fileName)
	{
		RequestScope scope = BeginReadScope(instanceId);
		// ?thumb=1：契约允许返回同一文件（前端按 CSS 尺寸缩小渲染）
		(byte[]? bytes, string mime, string? errorCode, string? errorMessage) = ScreenshotService.ReadImage(scope.GameDirectory, fileName);
		if (bytes == null)
		{
			int status = errorCode == "not_found" ? 404 : 400;
			await WriteJsonAsync(response, status, new { ok = false, error = errorCode, message = errorMessage });
			return;
		}
		response.StatusCode = 200;
		response.ContentType = mime;
		response.ContentLength64 = bytes.Length;
		response.Headers["Cache-Control"] = "no-store";
		response.Headers["X-Content-Type-Options"] = "nosniff";
		await response.OutputStream.WriteAsync(bytes, 0, bytes.Length);
	}

	private static async Task HandleOpenScreenshotAsync(HttpListenerRequest request, HttpListenerResponse response, string instanceId)
	{
		RequestScope scope = BeginReadScope(instanceId);
		string fileName = string.Empty;
		try
		{
			using JsonDocument body = await ReadBodyAsync(request);
			if (body.RootElement.ValueKind == JsonValueKind.Object)
			{
				fileName = JsonUtil.GetString(body.RootElement, "fileName") ?? string.Empty;
			}
		}
		catch
		{
			// 空 body = 打开目录
		}

		(bool ok, string path, string? errorCode, string? errorMessage) = ScreenshotService.Open(scope.GameDirectory, fileName);
		if (!ok)
		{
			int status = errorCode == "not_found" ? 404 : 400;
			await WriteJsonAsync(response, status, new { ok = false, error = errorCode, message = errorMessage, path });
			return;
		}
		await WriteJsonAsync(response, 200, new { ok = true, path });
	}

	private static async Task HandleDeleteScreenshotsAsync(HttpListenerRequest request, HttpListenerResponse response, string instanceId)
	{
		RequestScope scope = BeginReadScope(instanceId);
		var fileNames = new List<string>();
		try
		{
			using JsonDocument body = await ReadBodyAsync(request);
			if (body.RootElement.ValueKind == JsonValueKind.Object
				&& body.RootElement.TryGetProperty("fileNames", out JsonElement arr)
				&& arr.ValueKind == JsonValueKind.Array)
			{
				foreach (JsonElement item in arr.EnumerateArray())
				{
					if (item.ValueKind == JsonValueKind.String) fileNames.Add(item.GetString() ?? string.Empty);
				}
			}
		}
		catch
		{
			// 非 JSON → 空列表 → 400
		}

		if (fileNames.Count == 0)
		{
			await WriteJsonAsync(response, 400, new { ok = false, error = "bad_request", message = "fileNames 不能为空。" });
			return;
		}

		(List<string> deleted, List<(string FileName, string Error)> failed) = ScreenshotService.DeleteMany(scope.GameDirectory, fileNames);
		if (deleted.Count > 0)
		{
			LauncherLog.Info($"[LocalApi] 删除截图 {deleted.Count} 张（实例 {instanceId}）：{string.Join(", ", deleted)}");
		}
		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			deleted,
			failed = failed.Select(f => new { fileName = f.FileName, error = f.Error }).ToArray()
		});
	}
}
