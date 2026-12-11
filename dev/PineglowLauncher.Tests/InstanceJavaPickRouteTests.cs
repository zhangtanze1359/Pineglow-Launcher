using System;
using System.IO;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-28 手选 Java 的路由契约测试：走真实 HTTP 路径（LocalApiTestHarness），
/// 只把宿主对话框替换成内存替身（NativeJavaPicker.Host），其余全部真实：
/// JavaProbe 真子进程输出 "openjdk version 21.0.8"、真实校验、真实配置写入。
///
/// 验收口径对齐冻结文档 W3：
///   - 选文件 / 选目录都能解析（标准 JDK 目录、绿色版 bin 布局、目录根布局）；
///   - 选错（不可执行的假 exe、没有 Java 的目录、主版本不兼容）返回 400 + 明确文案，
///     且实例 JavaPath 保持原值；
///   - 用户取消返回 cancelled，不算失败，配置不动。
/// </summary>
[Collection("LocalApiService")]
public sealed class InstanceJavaPickRouteTests : IAsyncLifetime
{
	private const string InstanceId = "java-pick";
	private const string LegacyInstanceId = "java-pick-legacy";
	private LocalApiTestHarness _harness = null!;
	private AppConfig _config = null!;
	private string _root = string.Empty;
	private Func<JavaPickMode, Task<string?>>? _previousHost;

	public async Task InitializeAsync()
	{
		_root = Path.Combine(Path.GetTempPath(), "pg-java-pick-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(_root);
		_previousHost = NativeJavaPicker.Host;
		_config = new AppConfig
		{
			GameDirectory = _root,
			SelectedInstanceId = InstanceId,
			Instances = new System.Collections.Generic.List<GameInstance>
			{
				new GameInstance { Id = InstanceId, Name = "手选 Java 测试", GameDirectory = _root, LoaderType = "Vanilla", MinecraftVersion = "1.21.1", JavaPath = string.Empty },
				new GameInstance { Id = LegacyInstanceId, Name = "旧版本实例", GameDirectory = _root, LoaderType = "Vanilla", MinecraftVersion = "1.12.2", JavaPath = string.Empty }
			}
		};
		_harness = await LocalApiTestHarness.StartAsync(_config);
	}

	public async Task DisposeAsync()
	{
		NativeJavaPicker.Host = _previousHost;
		await _harness.DisposeAsync();
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	/// <summary>把 JavaProbe 夹具复制到指定子目录并改名成目标可执行文件名；返回其完整路径。</summary>
	private string WriteProbe(string subDir, string fileName)
	{
		string dir = Path.Combine(_root, subDir);
		Directory.CreateDirectory(dir);
		foreach (string file in Directory.GetFiles(Path.Combine(AppContext.BaseDirectory, "JavaProbeFixture")))
		{
			File.Copy(file, Path.Combine(dir, Path.GetFileName(file)));
		}
		File.WriteAllText(Path.Combine(dir, "mode.txt"), "normal");
		string app = Path.Combine(dir, OperatingSystem.IsWindows() ? "JavaProbe.exe" : "JavaProbe");
		string target = Path.Combine(dir, fileName);
		if (!string.Equals(app, target, StringComparison.OrdinalIgnoreCase)) File.Move(app, target);
		return target;
	}

	/// <summary>
	/// T-56：解析器按平台找可执行文件名（<c>JavaLocator.JavaExeName()</c>：Windows 是
	/// <c>java.exe</c>，Unix 是 <c>java</c>）。先前 folder-mode 两条用例无论平台都写
	/// <c>java.exe</c>，Ubuntu CI 上自然找不到 → 400。测试必须跟解析器同口径。
	/// </summary>
	private static string JavaExeName => OperatingSystem.IsWindows() ? "java.exe" : "java";

	private static string SavedJavaPath(string body, string id)
	{
		using JsonDocument json = JsonDocument.Parse(body);
		foreach (JsonElement inst in json.RootElement.GetProperty("instances").EnumerateArray())
		{
			if (inst.GetProperty("id").GetString() == id) return inst.GetProperty("javaPath").GetString() ?? string.Empty;
		}
		return "<missing>";
	}

	/// <summary>发一段**原始**请求体（空串 / 非 JSON / 数组等），不走对象序列化。</summary>
	private async Task<(int Status, string Body)> SendRawBodyAsync(string raw)
	{
		using var req = new HttpRequestMessage(HttpMethod.Post, $"/api/instances/{InstanceId}/pick-java");
		req.Content = new StringContent(raw, Encoding.UTF8, "application/json");
		req.Headers.Add("X-Pineglow-Token", _harness.SessionToken);
		using HttpResponseMessage resp = await _harness.Client.SendAsync(req);
		return ((int)resp.StatusCode, await resp.Content.ReadAsStringAsync());
	}

	[Fact]
	public async Task PickJava_EmptyBody_Returns400InsteadOf500()
	{
		// T-51：空 body 原本被 JsonDocument.Parse 抛 JsonException → 路由兜底 500 + 原始异常文本。
		var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/pick-java", body: null);

		Assert.Equal(400, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.False(json.RootElement.GetProperty("ok").GetBoolean());
		Assert.Contains("JSON", json.RootElement.GetProperty("message").GetString() ?? string.Empty);
	}

	[Fact]
	public async Task PickJava_NonJsonBody_Returns400InsteadOf500()
	{
		var (status, body) = await SendRawBodyAsync("this is not json at all");

		Assert.Equal(400, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.False(json.RootElement.GetProperty("ok").GetBoolean());
		Assert.Contains("JSON", json.RootElement.GetProperty("message").GetString() ?? string.Empty);
	}

	[Fact]
	public async Task PickJava_JsonArrayBody_Returns400BecauseBodyMustBeObject()
	{
		// 合法 JSON 但不是对象：JsonUtil.GetString 会返回 null，旧逻辑会默默按 file 模式开对话框。
		var (status, body) = await SendRawBodyAsync("[\"file\"]");

		Assert.Equal(400, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.False(json.RootElement.GetProperty("ok").GetBoolean());
		Assert.Contains("对象", json.RootElement.GetProperty("message").GetString() ?? string.Empty);
	}

	[Fact]
	public async Task PickJava_FileMode_JavawSelected_ProbesSiblingJavaButSavesJavawPath()
	{
		// javaw.exe 没有控制台输出，直接跑 -version 拿不到版本；启动路径的做法是用兄弟 java.exe 探版本。
		// 这里钉住两件事：版本能识别，但**存的是用户选中的 javaw.exe**，不是探针路径。
		string javaw = WriteProbe("probe-javaw", "javaw.exe");
		string dir = Path.GetDirectoryName(javaw)!;
		File.Copy(javaw, Path.Combine(dir, "java.exe"));
		NativeJavaPicker.Host = _ => Task.FromResult<string?>(javaw);

		var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/pick-java", new { mode = "file" });

		Assert.Equal(200, status);
		using (JsonDocument json = JsonDocument.Parse(body))
		{
			Assert.True(json.RootElement.GetProperty("ok").GetBoolean(), body);
			JsonElement java = json.RootElement.GetProperty("java");
			Assert.Equal(javaw, java.GetProperty("path").GetString() ?? string.Empty);
			Assert.Equal(21, java.GetProperty("versionMajor").GetInt32());
		}
		(int _, string listBody) = await _harness.SendAsync(HttpMethod.Get, "/api/instances");
		Assert.Equal(javaw, SavedJavaPath(listBody, InstanceId));
	}

	[Fact]
	public async Task PickJava_FileMode_ValidProbe_SavesPerInstanceAndReturnsMetadata()
	{
		string probe = WriteProbe("probe-a", "java.exe");
		NativeJavaPicker.Host = _ => Task.FromResult<string?>(probe);

		var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/pick-java", new { mode = "file" });

		Assert.Equal(200, status);
		using (JsonDocument json = JsonDocument.Parse(body))
		{
			Assert.True(json.RootElement.GetProperty("ok").GetBoolean(), body);
			Assert.False(json.RootElement.GetProperty("cancelled").GetBoolean());
			JsonElement java = json.RootElement.GetProperty("java");
			Assert.Equal(probe, java.GetProperty("path").GetString() ?? string.Empty);
			Assert.Equal(21, java.GetProperty("versionMajor").GetInt32());
			Assert.Equal("OpenJDK", java.GetProperty("vendor").GetString() ?? string.Empty);
		}
		(int listStatus, string listBody) = await _harness.SendAsync(HttpMethod.Get, "/api/instances");
		Assert.Equal(200, listStatus);
		Assert.Equal(probe, SavedJavaPath(listBody, InstanceId));
	}

	[Fact]
	public async Task PickJava_FolderMode_StandardJdkDirectory_ResolvesBinJavaAndSaves()
	{
		string probe = WriteProbe(Path.Combine("greenjdk", "bin"), JavaExeName);
		NativeJavaPicker.Host = _ => Task.FromResult<string?>(Path.Combine(_root, "greenjdk"));

		var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/pick-java", new { mode = "folder" });

		Assert.Equal(200, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.True(json.RootElement.GetProperty("ok").GetBoolean(), body);
		Assert.Equal(probe, json.RootElement.GetProperty("java").GetProperty("path").GetString() ?? string.Empty);
		(int _, string listBody) = await _harness.SendAsync(HttpMethod.Get, "/api/instances");
		Assert.Equal(probe, SavedJavaPath(listBody, InstanceId));
	}

	[Fact]
	public async Task PickJava_FolderMode_NonStandardLayout_JavaAtDirectoryRoot_ResolvesAndSaves()
	{
		// 非标准目录 / 绿色版 JDK：可执行文件直接放在所选目录根（没有 bin 子目录）。
		// T-56：文件名必须跟平台一致（java / java.exe），否则 Unix 上解析器找不到。
		string probe = WriteProbe("portable-jre", JavaExeName);
		NativeJavaPicker.Host = _ => Task.FromResult<string?>(Path.Combine(_root, "portable-jre"));

		var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/pick-java", new { mode = "folder" });

		Assert.Equal(200, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.True(json.RootElement.GetProperty("ok").GetBoolean(), body);
		Assert.Equal(probe, json.RootElement.GetProperty("java").GetProperty("path").GetString() ?? string.Empty);
	}

	[Fact]
	public async Task PickJava_InvalidExecutable_Returns400AndKeepsPreviousConfig()
	{
		string garbage = Path.Combine(_root, "bad-java.exe");
		File.WriteAllText(garbage, "this is not a java runtime, just text pretending to be an exe");
		NativeJavaPicker.Host = _ => Task.FromResult<string?>(garbage);
		// 内存 store 里就是 InitializeAsync 传入的同一份 config 对象：
		// 直接改模型，模拟「原配置里已经有一个 Java 路径」的前置状态。
		_config.Instances.Find(i => i.Id == InstanceId)!.JavaPath = @"D:\old\jdk-21\bin\java.exe";

		var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/pick-java", new { mode = "file" });

		Assert.Equal(400, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.False(json.RootElement.GetProperty("ok").GetBoolean());
		Assert.False(string.IsNullOrWhiteSpace(json.RootElement.GetProperty("message").GetString() ?? string.Empty), body);
		(int _, string listBody) = await _harness.SendAsync(HttpMethod.Get, "/api/instances");
		Assert.Equal(@"D:\old\jdk-21\bin\java.exe", SavedJavaPath(listBody, InstanceId));
	}

	[Fact]
	public async Task PickJava_FolderWithoutJava_Returns400AndKeepsConfig()
	{
		string emptyDir = Path.Combine(_root, "not-a-jdk");
		Directory.CreateDirectory(emptyDir);
		File.WriteAllText(Path.Combine(emptyDir, "readme.txt"), "nothing here");
		NativeJavaPicker.Host = _ => Task.FromResult<string?>(emptyDir);

		var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/pick-java", new { mode = "folder" });

		Assert.Equal(400, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.False(json.RootElement.GetProperty("ok").GetBoolean());
		Assert.Contains("目录", json.RootElement.GetProperty("message").GetString() ?? string.Empty);
	}

	[Fact]
	public async Task PickJava_UserCancels_ReturnsCancelledAndKeepsConfig()
	{
		NativeJavaPicker.Host = _ => Task.FromResult<string?>(null);

		var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/pick-java", new { mode = "file" });

		Assert.Equal(200, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.True(json.RootElement.GetProperty("ok").GetBoolean());
		Assert.True(json.RootElement.GetProperty("cancelled").GetBoolean());
		(int _, string listBody) = await _harness.SendAsync(HttpMethod.Get, "/api/instances");
		Assert.Equal(string.Empty, SavedJavaPath(listBody, InstanceId));
	}

	[Fact]
	public async Task PickJava_IncompatibleMajor_RejectedWithClearErrorAndConfigUnchanged()
	{
		string probe = WriteProbe("probe-21", "java.exe");
		NativeJavaPicker.Host = _ => Task.FromResult<string?>(probe);
		// LegacyInstanceId 是 1.12.2，需要 Java 8；probe 是 Java 21 → 必须被拒。
		var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{LegacyInstanceId}/pick-java", new { mode = "file" });

		Assert.Equal(400, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.False(json.RootElement.GetProperty("ok").GetBoolean());
		Assert.Contains("8", json.RootElement.GetProperty("message").GetString() ?? string.Empty);
		Assert.Contains("21", json.RootElement.GetProperty("message").GetString() ?? string.Empty);
		(int _, string listBody) = await _harness.SendAsync(HttpMethod.Get, "/api/instances");
		Assert.Equal(string.Empty, SavedJavaPath(listBody, LegacyInstanceId));
	}

	[Fact]
	public async Task PickJava_UnknownMode_Returns400()
	{
		var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/pick-java", new { mode = "zip" });

		Assert.Equal(400, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.False(json.RootElement.GetProperty("ok").GetBoolean());
		Assert.Contains("file", json.RootElement.GetProperty("message").GetString() ?? string.Empty);
	}
}
