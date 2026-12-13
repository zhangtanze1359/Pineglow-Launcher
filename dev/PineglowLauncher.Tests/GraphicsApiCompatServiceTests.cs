using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-64 纯逻辑：26.4 判定（含 inheritsFrom）、options.txt 图形 API 解析与
/// 安全改写（备份/只改一行/失败保留原文/幂等）、崩溃第一归因、AppConfig 无独立图形字段。
/// </summary>
public sealed class GraphicsApiCompatServiceTests : IDisposable
{
	private readonly string _root = Path.Combine(Path.GetTempPath(), "pg-gfx-" + Guid.NewGuid().ToString("N").Substring(0, 8));

	public GraphicsApiCompatServiceTests() => Directory.CreateDirectory(_root);

	public void Dispose()
	{
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	private string WriteOptions(string text)
	{
		string path = Path.Combine(_root, "options.txt");
		File.WriteAllText(path, text);
		return path;
	}

	[Theory]
	[InlineData("26.4", true)]
	[InlineData("26.4.1", true)]
	[InlineData("26.4-snapshot-3", true)]
	[InlineData("26.40", false)]
	[InlineData("26.3", false)]
	[InlineData("1.21.1", false)]
	[InlineData("", false)]
	[InlineData(null, false)]
	public void Is26Dot4VersionId_MatchesFamilyOnly(string? id, bool expected)
	{
		Assert.Equal(expected, GraphicsApiCompatService.Is26Dot4VersionId(id));
	}

	[Fact]
	public void ResolveIs26Dot4_FollowsInheritsFrom()
	{
		void WriteVersion(string id, string json)
		{
			string path = VersionResolver.GetVersionJsonPath(_root, id);
			Directory.CreateDirectory(Path.GetDirectoryName(path)!);
			File.WriteAllText(path, json);
		}
		WriteVersion("26.4", """{"id":"26.4"}""");
		WriteVersion("myloader", """{"id":"myloader","inheritsFrom":"26.4"}""");
		WriteVersion("oldloader", """{"id":"oldloader","inheritsFrom":"1.21.1"}""");

		Assert.True(GraphicsApiCompatService.ResolveIs26Dot4(_root, "myloader"));
		Assert.True(GraphicsApiCompatService.ResolveIs26Dot4(_root, "26.4"));
		Assert.False(GraphicsApiCompatService.ResolveIs26Dot4(_root, "oldloader"));
		Assert.False(GraphicsApiCompatService.ResolveIs26Dot4(_root, "missing"));
	}

	[Theory]
	[InlineData("preferredGraphicsBackend:\"default\"", "Default")]
	[InlineData("preferredGraphicsBackend:\"vulkan\"", "Vulkan")]
	[InlineData("preferredGraphicsBackend:vulkan", "Vulkan")]
	[InlineData("preferredGraphicsBackend:\"opengl\"", "PreferOpenGl")]
	[InlineData("preferredGraphicsBackend:Prefer Vulkan", "Vulkan")]
	[InlineData("preferredGraphicsBackend:Prefer OpenGL", "PreferOpenGl")]
	[InlineData("fov:0.5", "Unknown")]
	public void ReadGraphicsApi_ClassifiesVariants(string line, string expectedKind)
	{
		WriteOptions("version:3465\n" + line + "\nfov:0.5\n");
		Assert.Equal(expectedKind, GraphicsApiCompatService.ReadGraphicsApi(_root).Kind.ToString());
	}

	[Fact]
	public void ReadGraphicsApi_MissingFile_IsUnknown()
	{
		Assert.Equal(GraphicsApiCompatService.GraphicsApiKind.Unknown, GraphicsApiCompatService.ReadGraphicsApi(_root).Kind);
	}

	[Fact]
	public void TrySetPreferOpenGl_ChangesOnlyGraphicsLine_AndBacksUpOriginal()
	{
		string original = "version:3465\r\npreferredGraphicsBackend:\"vulkan\"\r\nfov:0.5\r\nlang:\"zh_cn\"\r\n";
		string path = WriteOptions(original);

		GraphicsApiCompatService.RewriteResult result = GraphicsApiCompatService.TrySetPreferOpenGl(_root);

		Assert.True(result.Ok, result.Message);
		Assert.False(result.AlreadyPreferOpenGl);
		Assert.Equal("vulkan", result.PreviousValue);
		string after = File.ReadAllText(path);
		Assert.Equal(
			"version:3465\r\npreferredGraphicsBackend:\"opengl\"\r\nfov:0.5\r\nlang:\"zh_cn\"\r\n",
			after);
		Assert.Equal(original, File.ReadAllText(Path.Combine(_root, "options.txt.bak")));
		Assert.Equal(GraphicsApiCompatService.GraphicsApiKind.PreferOpenGl, GraphicsApiCompatService.ReadGraphicsApi(_root).Kind);
	}

	[Fact]
	public void TrySetPreferOpenGl_AlreadyOpenGl_IsNoOpWithoutBackup()
	{
		string original = "preferredGraphicsBackend:\"opengl\"\n";
		WriteOptions(original);

		GraphicsApiCompatService.RewriteResult result = GraphicsApiCompatService.TrySetPreferOpenGl(_root);

		Assert.True(result.Ok);
		Assert.True(result.AlreadyPreferOpenGl);
		Assert.False(File.Exists(Path.Combine(_root, "options.txt.bak")));
		Assert.Equal(original, File.ReadAllText(Path.Combine(_root, "options.txt")));
	}

	[Fact]
	public void TrySetPreferOpenGl_BackupFailure_PreservesOriginal()
	{
		string original = "preferredGraphicsBackend:\"default\"\nfov:0.5\n";
		string path = WriteOptions(original);
		// 备份目标是个目录 → 复制必然失败，必须在改动前中止且原文不变
		Directory.CreateDirectory(Path.Combine(_root, "options.txt.bak"));

		GraphicsApiCompatService.RewriteResult result = GraphicsApiCompatService.TrySetPreferOpenGl(_root);

		Assert.False(result.Ok);
		Assert.Equal("write_failed", result.ErrorCode);
		Assert.Equal(original, File.ReadAllText(path));
	}

	[Fact]
	public void TrySetPreferOpenGl_MissingFileAndMissingLine_AreReported()
	{
		Assert.Equal("options_missing", GraphicsApiCompatService.TrySetPreferOpenGl(_root).ErrorCode);

		WriteOptions("fov:0.5\n");
		Assert.Equal("graphics_option_missing", GraphicsApiCompatService.TrySetPreferOpenGl(_root).ErrorCode);
	}

	[Fact]
	public void CrashAnalyzer_26Dot4Vulkan_PlacesGraphicsAttributionFirst()
	{
		WriteOptions("preferredGraphicsBackend:\"vulkan\"\n");

		CrashAnalysis analysis = CrashAnalyzerService.Analyze(_root, -1, "26.4");

		Assert.Equal("vulkan", analysis.GraphicsApiCurrent);
		Assert.Contains("Prefer OpenGL", analysis.Suggestions[0]);
		Assert.Contains("26.4", analysis.Summary);
	}

	[Fact]
	public void CrashAnalyzer_Non26Dot4OrOpenGl_DoesNotTriggerGraphicsAttribution()
	{
		WriteOptions("preferredGraphicsBackend:\"vulkan\"\n");
		Assert.Null(CrashAnalyzerService.Analyze(_root, -1, "1.21.1").GraphicsApiCurrent);
		Assert.Null(CrashAnalyzerService.Analyze(_root, -1).GraphicsApiCurrent);

		WriteOptions("preferredGraphicsBackend:\"opengl\"\n");
		CrashAnalysis openGl = CrashAnalyzerService.Analyze(_root, -1, "26.4");
		// T-75：字段仍给出当前值（opengl），但不做首条归因置顶
		Assert.Equal("opengl", openGl.GraphicsApiCurrent);
		Assert.DoesNotContain("第一优先", openGl.Suggestions[0]);
	}

	[Fact]
	public void CrashAnalyzer_ExitCodeZero_StillReportsGraphicsApi_WithoutReordering()
	{
		// T-75：手动诊断 exitCode 缺省 0 时，graphicsApi 字段照常给出（前端按钮可达）；
		// 但首条归因排序仍只在真崩溃（exitCode≠0）时生效。
		WriteOptions("preferredGraphicsBackend:\"vulkan\"\n");

		CrashAnalysis manual = CrashAnalyzerService.Analyze(_root, 0, "26.4");
		Assert.Equal("vulkan", manual.GraphicsApiCurrent);
		Assert.DoesNotContain("第一优先", manual.Suggestions[0]);

		CrashAnalysis crashed = CrashAnalyzerService.Analyze(_root, -1, "26.4");
		Assert.Equal("vulkan", crashed.GraphicsApiCurrent);
		Assert.Contains("Prefer OpenGL", crashed.Suggestions[0]);
	}

	[Fact]
	public void AppConfig_HasNoStandaloneGraphicsBackendField()
	{
		// T-64 ③：图形设置跟随原版 options.txt，启动器不另维护一份渲染后端值。
		string[] offenders = typeof(AppConfig).GetProperties()
			.Select(p => p.Name)
			.Where(n => n.Contains("Graphic", StringComparison.OrdinalIgnoreCase) || n.Contains("RenderBackend", StringComparison.OrdinalIgnoreCase)
				|| n.Contains("Vulkan", StringComparison.OrdinalIgnoreCase) || n.Contains("OpenGl", StringComparison.OrdinalIgnoreCase))
			.ToArray();
		Assert.Empty(offenders);
	}
}

/// <summary>T-64 启动前检查评估器：26.4 + 光影/默认 Vulkan → 软提示（不拦截）；非 26.4 不触发。</summary>
public sealed class GraphicsApiPrelaunchTests
{
	private static PrelaunchFacts Healthy() => new PrelaunchFacts(
		MinecraftVersion: "26.4",
		JavaPath: @"C:\java\bin\javaw.exe",
		JavaPathExists: true,
		JavaResolveError: string.Empty,
		GameDirectory: @"D:\game",
		GameDirectoryExists: true,
		DriveFreeBytes: 64L * 1024 * 1024 * 1024,
		AvailableMemoryBytes: 16L * 1024 * 1024 * 1024,
		MaxMemoryMb: 4096,
		VersionFileExists: true)
	{ Is26Dot4Target = true };

	private static List<PrelaunchIssue> Evaluate(PrelaunchFacts facts) => PrelaunchCheckEvaluator.Evaluate(facts);

	[Fact]
	public void Version264_WithShaderPack_WarnsToSwitchToPreferOpenGl()
	{
		PrelaunchIssue issue = Assert.Single(Evaluate(Healthy() with { HasShaderMod = true }));

		Assert.Equal(PrelaunchIssueCodes.RendererGraphicsApi264, issue.Code);
		Assert.Equal(PrelaunchIssue.SeverityWarning, issue.Severity);
		Assert.False(issue.IsError);
		Assert.Equal(PrelaunchActions.FixGraphicsApi, issue.Action);
		Assert.Contains("Prefer OpenGL", issue.Message);
		Assert.Contains("静默不渲染", issue.Message);
	}

	[Fact]
	public void Version264_WithDefaultOrVulkanGraphicsApi_WarnsEvenWithoutShaderPack()
	{
		foreach (string kind in new[] { "default", "vulkan" })
		{
			PrelaunchIssue issue = Assert.Single(Evaluate(Healthy() with { GraphicsApiKind = kind }));
			Assert.Equal(PrelaunchIssueCodes.RendererGraphicsApi264, issue.Code);
		}
	}

	[Fact]
	public void Version264_AlreadyPreferOpenGlWithoutShaderPack_DoesNotWarn()
	{
		Assert.Empty(Evaluate(Healthy() with { GraphicsApiKind = "opengl" }));
	}

	[Fact]
	public void Non264_NeverTriggersGraphicsApiWarning()
	{
		PrelaunchFacts facts = Healthy() with
		{
			MinecraftVersion = "1.21.1",
			Is26Dot4Target = false,
			HasShaderMod = true,
			GraphicsApiKind = "vulkan"
		};
		Assert.Empty(Evaluate(facts));
	}
}

/// <summary>T-64 代改端点路由证据：真实 HTTP、只改一行、幂等、缺文件 404。</summary>
[Collection("LocalApiService")]
public sealed class GraphicsApiRouteTests : IAsyncLifetime
{
	private const string InstanceId = "gfx-instance";
	private LocalApiTestHarness _harness = null!;
	private string _root = string.Empty;
	private string _optionsPath = string.Empty;

	public async Task InitializeAsync()
	{
		_root = Path.Combine(Path.GetTempPath(), "pg-gfx-route-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(_root);
		_optionsPath = Path.Combine(_root, "options.txt");
		var config = new AppConfig
		{
			GameDirectory = _root,
			SelectedInstanceId = InstanceId,
			Instances = new List<GameInstance>
			{
				new GameInstance { Id = InstanceId, Name = "图形测试", GameDirectory = _root, LoaderType = "Vanilla", MinecraftVersion = "26.4" }
			}
		};
		_harness = await LocalApiTestHarness.StartAsync(config);
	}

	public async Task DisposeAsync()
	{
		await _harness.DisposeAsync();
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	[Fact]
	public async Task FixPreferOpenGl_RewritesOneLineWithBackup_ThenIdempotent()
	{
		string original = "version:3465\npreferredGraphicsBackend:\"default\"\nfov:0.5\n";
		File.WriteAllText(_optionsPath, original);

		var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/graphics-api/prefer-opengl");

		Assert.Equal(200, status);
		using (JsonDocument json = JsonDocument.Parse(body))
		{
			Assert.True(json.RootElement.GetProperty("ok").GetBoolean(), body);
			Assert.False(json.RootElement.GetProperty("alreadyPreferOpenGl").GetBoolean());
			Assert.Equal("default", json.RootElement.GetProperty("previousValue").GetString());
			Assert.Equal("options.txt.bak", json.RootElement.GetProperty("backupFile").GetString());
		}
		Assert.Equal("version:3465\npreferredGraphicsBackend:\"opengl\"\nfov:0.5\n", File.ReadAllText(_optionsPath));
		Assert.Equal(original, File.ReadAllText(Path.Combine(_root, "options.txt.bak")));

		// 幂等：第二次不再写备份
		var (status2, body2) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/graphics-api/prefer-opengl");
		Assert.Equal(200, status2);
		using JsonDocument json2 = JsonDocument.Parse(body2);
		Assert.True(json2.RootElement.GetProperty("alreadyPreferOpenGl").GetBoolean());
		Assert.Equal(original, File.ReadAllText(Path.Combine(_root, "options.txt.bak")));
	}

	[Fact]
	public async Task FixPreferOpenGl_MissingOptions_Returns404()
	{
		var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{InstanceId}/graphics-api/prefer-opengl");

		Assert.Equal(404, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.False(json.RootElement.GetProperty("ok").GetBoolean());
		Assert.Equal("options_missing", json.RootElement.GetProperty("error").GetString());
	}
}

/// <summary>
/// T-75 路由证据：手动诊断（不传 exitCode）时 graphicsApi 仍齐全；
/// 非 26.4 为 null；已是 Prefer OpenGL 时 canFix=false。
/// </summary>
[Collection("LocalApiService")]
public sealed class GraphicsApiDiagnoseRouteTests : IAsyncLifetime
{
	private LocalApiTestHarness _harness = null!;
	private string _root = string.Empty;

	public async Task InitializeAsync()
	{
		_root = Path.Combine(Path.GetTempPath(), "pg-gfx-diag-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(_root);
		WriteOptions("inst-264-vulkan", "vulkan");
		WriteOptions("inst-121-vulkan", "vulkan");
		WriteOptions("inst-264-opengl", "opengl");
		var config = new AppConfig
		{
			GameDirectory = _root,
			SelectedInstanceId = "inst-264-vulkan",
			Instances = new List<GameInstance>
			{
				new() { Id = "inst-264-vulkan", Name = "26.4 Vulkan", GameDirectory = Path.Combine(_root, "inst-264-vulkan"), LoaderType = "Vanilla", MinecraftVersion = "26.4" },
				new() { Id = "inst-121-vulkan", Name = "1.21 Vulkan", GameDirectory = Path.Combine(_root, "inst-121-vulkan"), LoaderType = "Vanilla", MinecraftVersion = "1.21.1" },
				new() { Id = "inst-264-opengl", Name = "26.4 OpenGL", GameDirectory = Path.Combine(_root, "inst-264-opengl"), LoaderType = "Vanilla", MinecraftVersion = "26.4" }
			}
		};
		_harness = await LocalApiTestHarness.StartAsync(config);
	}

	public async Task DisposeAsync()
	{
		await _harness.DisposeAsync();
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	private void WriteOptions(string instanceDir, string value)
	{
		string dir = Path.Combine(_root, instanceDir);
		Directory.CreateDirectory(dir);
		File.WriteAllText(Path.Combine(dir, "options.txt"), "preferredGraphicsBackend:\"" + value + "\"\n");
	}

	private async Task<JsonElement> DiagnoseAsync(string instanceId)
	{
		var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{instanceId}/diagnose",
			new { operationId = Guid.NewGuid().ToString("N"), localOnly = true });
		Assert.Equal(200, status);
		using JsonDocument json = JsonDocument.Parse(body);
		return json.RootElement.Clone();
	}

	[Fact]
	public async Task ManualDiagnose_NoExitCode_StillReturnsGraphicsApiCanFix()
	{
		JsonElement root = await DiagnoseAsync("inst-264-vulkan");

		JsonElement graphicsApi = root.GetProperty("graphicsApi");
		Assert.Equal("vulkan", graphicsApi.GetProperty("current").GetString());
		Assert.True(graphicsApi.GetProperty("canFix").GetBoolean());
		Assert.Contains("inst-264-vulkan", graphicsApi.GetProperty("fixPath").GetString());
		// exitCode=0 时不做首条归因置顶（排序门槛不变）
		string first = root.GetProperty("rule").GetProperty("suggestions")[0].GetString() ?? string.Empty;
		Assert.DoesNotContain("第一优先", first);
	}

	[Fact]
	public async Task ManualDiagnose_Non264_GraphicsApiIsNull()
	{
		JsonElement root = await DiagnoseAsync("inst-121-vulkan");
		Assert.Equal(JsonValueKind.Null, root.GetProperty("graphicsApi").ValueKind);
	}

	[Fact]
	public async Task ManualDiagnose_AlreadyOpenGl_CanFixFalse()
	{
		JsonElement root = await DiagnoseAsync("inst-264-opengl");
		JsonElement graphicsApi = root.GetProperty("graphicsApi");
		Assert.Equal("opengl", graphicsApi.GetProperty("current").GetString());
		Assert.False(graphicsApi.GetProperty("canFix").GetBoolean());
	}
}
