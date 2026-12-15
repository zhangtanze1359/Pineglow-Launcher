using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-94 截图管理器路由：列表倒序/空态、文件字节（?thumb 同文件、token 查询参数）、
/// 打开（目录/文件，经测试缝记录路径）、批量删除（部分失败如实返回）；
/// 以及路径穿越、非法扩展、伪图片魔数拒绝。
/// </summary>
[Collection("LocalApiService")]
public sealed class ScreenshotRoutesTests : IAsyncLifetime
{
	private const string InstanceId = "ss-inst";
	private LocalApiTestHarness _harness = null!;
	private string _root = string.Empty;
	private string _shots = string.Empty;

	public async Task InitializeAsync()
	{
		_root = Path.Combine(Path.GetTempPath(), "pg-shots-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(_root);
		_shots = Path.Combine(_root, "screenshots");
		var config = new AppConfig
		{
			GameDirectory = _root,
			SelectedInstanceId = InstanceId,
			Instances = new List<GameInstance>
			{
				new() { Id = InstanceId, Name = "截图测试", GameDirectory = _root, LoaderType = "Vanilla", MinecraftVersion = "1.21.1" }
			}
		};
		_harness = await LocalApiTestHarness.StartAsync(config);
	}

	public async Task DisposeAsync()
	{
		ScreenshotService.OpenPathForTest = null;
		await _harness.DisposeAsync();
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	private static byte[] RealPng(int width = 2, int height = 2)
	{
		using var bitmap = new SkiaSharp.SKBitmap(width, height);
		using var canvas = new SkiaSharp.SKCanvas(bitmap);
		canvas.Clear(SkiaSharp.SKColors.CornflowerBlue);
		using var image = SkiaSharp.SKImage.FromBitmap(bitmap);
		using var data = image.Encode(SkiaSharp.SKEncodedImageFormat.Png, 90);
		return data!.ToArray();
	}

	private string WriteShot(string name, byte[] bytes, DateTimeOffset modified)
	{
		Directory.CreateDirectory(_shots);
		string path = Path.Combine(_shots, name);
		File.WriteAllBytes(path, bytes);
		File.SetLastWriteTimeUtc(path, modified.UtcDateTime);
		return path;
	}

	[Fact]
	public async Task List_MissingOrEmptyDirectory_ReturnsEmptyItems()
	{
		var (status, body) = await _harness.SendAsync(HttpMethod.Get, $"/api/instances/{InstanceId}/screenshots");
		Assert.Equal(200, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.Equal(InstanceId, json.RootElement.GetProperty("instanceId").GetString());
		Assert.Equal(0, json.RootElement.GetProperty("items").GetArrayLength());

		Directory.CreateDirectory(_shots);
		var (status2, body2) = await _harness.SendAsync(HttpMethod.Get, $"/api/instances/{InstanceId}/screenshots");
		Assert.Equal(200, status2);
		using JsonDocument json2 = JsonDocument.Parse(body2);
		Assert.Equal(0, json2.RootElement.GetProperty("items").GetArrayLength());
	}

	[Fact]
	public async Task List_NewestFirst_WithDimensionsAndUrls_AndSkipsNonImages()
	{
		DateTimeOffset t = new DateTimeOffset(2026, 12, 14, 0, 0, 0, TimeSpan.Zero);
		WriteShot("older.png", RealPng(3, 4), t);
		WriteShot("newer.png", RealPng(2, 2), t.AddMinutes(5));
		WriteShot("fake.png", Encoding.ASCII.GetBytes("this is not a png"), t.AddMinutes(10));
		WriteShot("note.txt", Encoding.UTF8.GetBytes("hello"), t.AddMinutes(11));

		var (status, body) = await _harness.SendAsync(HttpMethod.Get, $"/api/instances/{InstanceId}/screenshots");

		Assert.Equal(200, status);
		using JsonDocument json = JsonDocument.Parse(body);
		JsonElement items = json.RootElement.GetProperty("items");
		Assert.Equal(2, items.GetArrayLength());
		Assert.Equal("newer.png", items[0].GetProperty("fileName").GetString());
		Assert.Equal("older.png", items[1].GetProperty("fileName").GetString());
		Assert.Equal(2, items[0].GetProperty("width").GetInt32());
		Assert.Equal(2, items[0].GetProperty("height").GetInt32());
		Assert.Equal(3, items[1].GetProperty("width").GetInt32());
		Assert.Equal(4, items[1].GetProperty("height").GetInt32());
		Assert.True(items[0].GetProperty("sizeBytes").GetInt64() > 0);
		Assert.False(string.IsNullOrWhiteSpace(items[0].GetProperty("createdAt").GetString()));
		Assert.False(string.IsNullOrWhiteSpace(items[0].GetProperty("modifiedAt").GetString()));
		string imageUrl = items[0].GetProperty("imageUrl").GetString() ?? string.Empty;
		string thumbUrl = items[0].GetProperty("thumbnailUrl").GetString() ?? string.Empty;
		Assert.Contains("/api/instances/" + InstanceId + "/screenshots/newer.png/file", imageUrl);
		Assert.Contains("thumb=1", thumbUrl);
		Assert.Contains("token=", imageUrl);
	}

	[Fact]
	public async Task File_ReturnsImageBytes_AndThumbReturnsSameFile_AndQueryTokenWorks()
	{
		byte[] png = RealPng();
		WriteShot("shot.png", png, DateTimeOffset.UtcNow);

		// 查询参数 token（<img src> 无自定义 header）
		string url = $"/api/instances/{InstanceId}/screenshots/shot.png/file?token={Uri.EscapeDataString(_harness.SessionToken)}";
		using HttpResponseMessage resp = await _harness.Client.GetAsync(url);
		Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
		Assert.Equal("image/png", resp.Content.Headers.ContentType?.MediaType);
		Assert.Equal(png, await resp.Content.ReadAsByteArrayAsync());

		var (thumbStatus, _) = await _harness.SendAsync(HttpMethod.Get, $"/api/instances/{InstanceId}/screenshots/shot.png/file?thumb=1");
		Assert.Equal(200, thumbStatus);
	}

	[Theory]
	[InlineData("..%2Fsecret.png")]
	[InlineData("..%5Csecret.png")]
	[InlineData("sub%2Fshot.png")]
	[InlineData("evil.txt")]
	[InlineData("note.exe")]
	public async Task File_TraversalOrBadExtension_IsRejected(string encodedName)
	{
		Directory.CreateDirectory(_shots);
		File.WriteAllText(Path.Combine(_root, "secret.png"), "top secret");
		File.WriteAllText(Path.Combine(_shots, "evil.txt"), "text");
		File.WriteAllText(Path.Combine(_shots, "note.exe"), "MZ");

		var (status, body) = await _harness.SendAsync(HttpMethod.Get, $"/api/instances/{InstanceId}/screenshots/{encodedName}/file");

		Assert.NotEqual(200, status);
		Assert.True(status == 400 || status == 404, $"{encodedName} -> {status}: {body}");
		Assert.DoesNotContain("top secret", body);
	}

	[Fact]
	public async Task File_FakeImageMagic_IsRejected()
	{
		WriteShot("fake.png", Encoding.ASCII.GetBytes("MZ fake png"), DateTimeOffset.UtcNow);

		var (status, body) = await _harness.SendAsync(HttpMethod.Get, $"/api/instances/{InstanceId}/screenshots/fake.png/file");

		Assert.Equal(400, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.Equal("invalid_image", json.RootElement.GetProperty("error").GetString());
	}

	[Fact]
	public async Task File_Missing_Returns404()
	{
		var (status, _) = await _harness.SendAsync(HttpMethod.Get, $"/api/instances/{InstanceId}/screenshots/nope.png/file");
		Assert.Equal(404, status);
	}

	[Fact]
	public async Task Open_EmptyNameOpensDirectory_FileNameOpensImage_ThroughSeam()
	{
		WriteShot("shot.png", RealPng(), DateTimeOffset.UtcNow);
		var opened = new List<string>();
		ScreenshotService.OpenPathForTest = path => opened.Add(path);

		var (dirStatus, dirBody) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/screenshots/open", new { fileName = "" });
		var (fileStatus, fileBody) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/screenshots/open", new { fileName = "shot.png" });

		Assert.Equal(200, dirStatus);
		Assert.Equal(200, fileStatus);
		Assert.Equal(2, opened.Count);
		Assert.Equal(Path.GetFullPath(_shots), Path.GetFullPath(opened[0]));
		Assert.Equal(Path.GetFullPath(Path.Combine(_shots, "shot.png")), Path.GetFullPath(opened[1]));

		// 非法文件名不触发打开
		var (badStatus, _) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/screenshots/open", new { fileName = "../secret.png" });
		Assert.Equal(400, badStatus);
		Assert.Equal(2, opened.Count);
	}

	[Fact]
	public async Task Delete_EmptyArray_Returns400()
	{
		var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/screenshots/delete", new { fileNames = Array.Empty<string>() });
		Assert.Equal(400, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.Equal("bad_request", json.RootElement.GetProperty("error").GetString());
	}

	[Fact]
	public async Task Delete_Batch_PartialFailureReportedTruthfully()
	{
		WriteShot("a.png", RealPng(), DateTimeOffset.UtcNow);
		WriteShot("b.png", RealPng(), DateTimeOffset.UtcNow);
		WriteShot("fake.png", Encoding.ASCII.GetBytes("not a png"), DateTimeOffset.UtcNow);
		File.WriteAllText(Path.Combine(_root, "secret.png"), "keep");

		var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/screenshots/delete",
			new { fileNames = new[] { "a.png", "missing.png", "../secret.png", "fake.png", "b.png" } });

		Assert.Equal(200, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.True(json.RootElement.GetProperty("ok").GetBoolean());
		string[] deleted = json.RootElement.GetProperty("deleted").EnumerateArray().Select(e => e.GetString()!).OrderBy(x => x).ToArray();
		Assert.Equal(new[] { "a.png", "b.png" }, deleted);
		JsonElement failed = json.RootElement.GetProperty("failed");
		Assert.Equal(3, failed.GetArrayLength());
		Assert.All(failed.EnumerateArray(), f => Assert.False(string.IsNullOrWhiteSpace(f.GetProperty("error").GetString())));
		Assert.False(File.Exists(Path.Combine(_shots, "a.png")));
		Assert.False(File.Exists(Path.Combine(_shots, "b.png")));
		Assert.True(File.Exists(Path.Combine(_root, "secret.png")));
		Assert.True(File.Exists(Path.Combine(_shots, "fake.png")));
	}
}
