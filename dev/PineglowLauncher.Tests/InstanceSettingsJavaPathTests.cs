using System;
using System.IO;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-52：<c>POST /api/instances/{id}/settings</c> 设 <c>javaPath</c> 时必须与手选 Java
/// （<c>pick-java</c>）同一口径——真的能跑起来、能识别版本，且主版本与实例所需一致。
///
/// 原缺口（T-49 观察 C）：只查 <c>File.Exists</c>，notepad.exe 这类任意 exe 都能被存成
/// javaPath，直到点启动才失败，错误信息也偏离实际（“Java 运行时不存在”而非“这不是 Java”）。
///
/// 用真实 JavaProbe 子进程夹具（输出 <c>openjdk version "21.0.8"</c>），
/// 只有“值真的变了”才重验——既有路径保持不变时不得因 JDK 被卸载而阻塞其它设置保存。
/// </summary>
[Collection("LocalApiService")]
public sealed class InstanceSettingsJavaPathTests : IAsyncLifetime
{
	private const string InstanceId = "settings-java";
	private const string LegacyInstanceId = "settings-java-legacy";
	private LocalApiTestHarness _harness = null!;
	private AppConfig _config = null!;
	private string _root = string.Empty;

	public async Task InitializeAsync()
	{
		_root = Path.Combine(Path.GetTempPath(), "pg-settings-java-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(_root);
		_config = new AppConfig
		{
			GameDirectory = _root,
			SelectedInstanceId = InstanceId,
			Instances = new System.Collections.Generic.List<GameInstance>
			{
				new GameInstance { Id = InstanceId, Name = "设置页 Java", GameDirectory = _root, LoaderType = "Vanilla", MinecraftVersion = "1.21.1", JavaPath = string.Empty },
				new GameInstance { Id = LegacyInstanceId, Name = "旧版本实例", GameDirectory = _root, LoaderType = "Vanilla", MinecraftVersion = "1.12.2", JavaPath = string.Empty }
			}
		};
		_harness = await LocalApiTestHarness.StartAsync(_config);
	}

	public async Task DisposeAsync()
	{
		await _harness.DisposeAsync();
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	/// <summary>把 JavaProbe 夹具复制到指定子目录并改名；mode 决定它输出“Java 21”还是“不是 Java”。</summary>
	private string WriteProbe(string subDir, string fileName, string mode = "normal")
	{
		string dir = Path.Combine(_root, subDir);
		Directory.CreateDirectory(dir);
		foreach (string file in Directory.GetFiles(Path.Combine(AppContext.BaseDirectory, "JavaProbeFixture")))
		{
			File.Copy(file, Path.Combine(dir, Path.GetFileName(file)));
		}
		File.WriteAllText(Path.Combine(dir, "mode.txt"), mode);
		string app = Path.Combine(dir, OperatingSystem.IsWindows() ? "JavaProbe.exe" : "JavaProbe");
		string target = Path.Combine(dir, fileName);
		if (!string.Equals(app, target, StringComparison.OrdinalIgnoreCase)) File.Move(app, target);
		return target;
	}

	private Task<(int Status, string Body)> SaveSettingsAsync(string instanceId, object patch)
		=> _harness.SendAsync(HttpMethod.Post, $"/api/instances/{instanceId}/settings", patch);

	private static string Message(string body)
	{
		using JsonDocument json = JsonDocument.Parse(body);
		return json.RootElement.TryGetProperty("error", out JsonElement e) ? e.GetString() ?? string.Empty : body;
	}

	private static string SavedJavaPath(string body, string id)
	{
		using JsonDocument json = JsonDocument.Parse(body);
		foreach (JsonElement inst in json.RootElement.GetProperty("instances").EnumerateArray())
		{
			if (inst.GetProperty("id").GetString() == id) return inst.GetProperty("javaPath").GetString() ?? string.Empty;
		}
		return "<missing>";
	}

	[Fact]
	public async Task Settings_NonJavaExecutable_IsRejectedWithClearError()
	{
		// 真子进程、真退出码 0，只是输出的不是 Java 版本行——等价于 notepad.exe。
		string notJava = WriteProbe("notepad-like", "notepad.exe", "invalid");

		var (status, body) = await SaveSettingsAsync(InstanceId, new { javaPath = notJava });

		Assert.Equal(400, status);
		Assert.Contains("不是可用的 Java", Message(body));
		(int _, string listBody) = await _harness.SendAsync(HttpMethod.Get, "/api/instances");
		Assert.Equal(string.Empty, SavedJavaPath(listBody, InstanceId));
	}

	[Fact]
	public async Task Settings_CompatibleJava_IsSaved()
	{
		string java = WriteProbe("jdk21", "java.exe");

		var (status, body) = await SaveSettingsAsync(InstanceId, new { javaPath = java });

		Assert.Equal(200, status);
		using (JsonDocument json = JsonDocument.Parse(body))
		{
			Assert.True(json.RootElement.GetProperty("ok").GetBoolean(), body);
		}
		(int _, string listBody) = await _harness.SendAsync(HttpMethod.Get, "/api/instances");
		Assert.Equal(java, SavedJavaPath(listBody, InstanceId));
	}

	[Fact]
	public async Task Settings_IncompatibleMajor_IsRejectedAndConfigUnchanged()
	{
		// 1.12.2 需要 Java 8；探针是 21 → 必须拒绝。
		string java21 = WriteProbe("jdk21-legacy", "java.exe");

		var (status, body) = await SaveSettingsAsync(LegacyInstanceId, new { javaPath = java21 });

		Assert.Equal(400, status);
		string message = Message(body);
		Assert.Contains("8", message);
		Assert.Contains("21", message);
		(int _, string listBody) = await _harness.SendAsync(HttpMethod.Get, "/api/instances");
		Assert.Equal(string.Empty, SavedJavaPath(listBody, LegacyInstanceId));
	}

	[Fact]
	public async Task Settings_EmptyJavaPath_ClearsToFollowGlobal()
	{
		string java = WriteProbe("jdk21-clear", "java.exe");
		(_, _) = await SaveSettingsAsync(InstanceId, new { javaPath = java });

		var (status, _) = await SaveSettingsAsync(InstanceId, new { javaPath = "" });

		Assert.Equal(200, status);
		(int _, string listBody) = await _harness.SendAsync(HttpMethod.Get, "/api/instances");
		Assert.Equal(string.Empty, SavedJavaPath(listBody, InstanceId));
	}

	[Fact]
	public async Task Settings_UnchangedStaleJavaPath_DoesNotBlockOtherSettings()
	{
		// 模拟“JDK 已被卸载、但用户只想改个名字”：值没变 → 不重验，其它字段照常保存。
		string stale = Path.Combine(_root, "uninstalled-jdk", "bin", "java.exe");
		_config.Instances.Find(i => i.Id == InstanceId)!.JavaPath = stale;

		var (status, body) = await SaveSettingsAsync(InstanceId, new { javaPath = stale, name = "只改名字" });

		Assert.Equal(200, status);
		using (JsonDocument json = JsonDocument.Parse(body))
		{
			Assert.True(json.RootElement.GetProperty("ok").GetBoolean(), body);
		}
		(int _, string detailBody) = await _harness.SendAsync(HttpMethod.Get, $"/api/instances/{InstanceId}");
		using JsonDocument detail = JsonDocument.Parse(detailBody);
		JsonElement inst = detail.RootElement.GetProperty("instance");
		Assert.Equal("只改名字", inst.GetProperty("name").GetString());
		Assert.Equal(stale, inst.GetProperty("javaPath").GetString());
	}
}
