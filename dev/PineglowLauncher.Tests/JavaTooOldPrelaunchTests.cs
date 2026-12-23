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
/// T-65 纯逻辑：要求主版本解析（TryGet）与评估器四象限（低于/等于/高于/未知）。
/// 路由级证据在 <see cref="JavaTooOldPrelaunchRouteTests"/>。
/// </summary>
public sealed class JavaTooOldPrelaunchTests : IDisposable
{
	private readonly string _root = Path.Combine(Path.GetTempPath(), "pg-java-old-" + Guid.NewGuid().ToString("N").Substring(0, 8));

	public JavaTooOldPrelaunchTests() => Directory.CreateDirectory(_root);

	public void Dispose()
	{
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	private void WriteVersionJson(string version, int javaMajor)
	{
		string dir = Path.Combine(_root, "versions", version);
		Directory.CreateDirectory(dir);
		string indexId = version + "-assets";
		string indexPath = Path.Combine(_root, "assets", "indexes", indexId + ".json");
		Directory.CreateDirectory(Path.GetDirectoryName(indexPath)!);
		File.WriteAllText(indexPath, "{\"objects\":{}}");
		File.WriteAllText(Path.Combine(dir, version + ".json"),
			$"{{\"id\":\"{version}\",\"assetIndex\":{{\"id\":\"{indexId}\",\"url\":\"https://example.invalid/{indexId}.json\"}},\"javaVersion\":{{\"majorVersion\":{javaMajor}}}}}");
	}

	[Fact]
	public void TryGetRequired_KnownFromStringAndMetadata()
	{
		WriteVersionJson("1.21.1", 21);

		Assert.True(JavaVersionMatcher.TryGetRequiredJavaMajor("26.4", _root, out int m264));
		Assert.Equal(25, m264);
		Assert.True(JavaVersionMatcher.TryGetRequiredJavaMajor("1.21.1", _root, out int m121));
		Assert.Equal(21, m121);
		Assert.True(JavaVersionMatcher.TryGetRequiredJavaMajor("1.12.2", _root, out int m112));
		Assert.Equal(8, m112);
	}

	[Fact]
	public void TryGetRequired_UnknownVersions_ReturnFalse()
	{
		Assert.False(JavaVersionMatcher.TryGetRequiredJavaMajor("abc", _root, out _));
		Assert.False(JavaVersionMatcher.TryGetRequiredJavaMajor("", _root, out _));
		Assert.False(JavaVersionMatcher.TryGetRequiredJavaMajor(null, _root, out _));
		Assert.False(JavaVersionMatcher.TryGetRequiredJavaMajor("   ", _root, out _));
	}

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
		VersionFileExists: true);

	[Fact]
	public void Evaluator_ActualMismatch_BlocksWithFixAction()
	{
		PrelaunchIssue issue = Assert.Single(
			PrelaunchCheckEvaluator.Evaluate(Healthy() with
			{
				JavaRequirementKnown = true,
				RequiredJavaMajor = 25,
				ActualJavaMajor = 21
			}),
			i => i.Code == PrelaunchIssueCodes.JavaVersionMismatch);

		Assert.Equal(PrelaunchIssue.SeverityError, issue.Severity);
		Assert.True(issue.IsError);
		Assert.Equal(PrelaunchActions.InstallRequiredJava, issue.Action);
		Assert.Contains("21", issue.Message);
		Assert.Contains("25", issue.Message);
		Assert.Contains(@"C:\java\bin\javaw.exe", issue.Message);
	}

	[Fact]
	public void Evaluator_EqualRequired_NoMismatch_ButHigherIsBlocked()
	{
		var equal = PrelaunchCheckEvaluator.Evaluate(Healthy() with
		{
			JavaRequirementKnown = true,
			RequiredJavaMajor = 25,
			ActualJavaMajor = 25
		});
		Assert.DoesNotContain(equal, i => i.Code == PrelaunchIssueCodes.JavaVersionMismatch);

		var higher = PrelaunchCheckEvaluator.Evaluate(Healthy() with
		{
			JavaRequirementKnown = true,
			RequiredJavaMajor = 25,
			ActualJavaMajor = 26
		});
		Assert.Contains(higher, i => i.Code == PrelaunchIssueCodes.JavaVersionMismatch && i.IsError);
	}

	[Fact]
	public void Evaluator_UnknownRequirementOrUnknownActual_NoWarning()
	{
		// 要求不可识别（回退默认 17 的旧逻辑不变）：即使实际很小也不误报
		Assert.DoesNotContain(
			PrelaunchCheckEvaluator.Evaluate(Healthy() with
			{
				JavaRequirementKnown = false,
				RequiredJavaMajor = 17,
				ActualJavaMajor = 8
			}),
			i => i.Code == PrelaunchIssueCodes.JavaVersionMismatch);

		// 实际主版本未知（0=未检出/不可用）
		Assert.DoesNotContain(
			PrelaunchCheckEvaluator.Evaluate(Healthy() with
			{
				JavaRequirementKnown = true,
				RequiredJavaMajor = 25,
				ActualJavaMajor = 0
			}),
			i => i.Code == PrelaunchIssueCodes.JavaVersionMismatch);
	}
}

/// <summary>
/// T-65 路由级四象限：手选 Java 21 的探针分别对 26.4(需25)/1.21.1(需21)/1.20.4(需17)/未知版本。
/// </summary>
[Collection("LocalApiService")]
public sealed class JavaTooOldPrelaunchRouteTests : IAsyncLifetime
{
	private const string BelowId = "java-below";
	private const string EqualId = "java-equal";
	private const string AboveId = "java-above";
	private const string UnknownId = "java-unknown";

	private LocalApiTestHarness _harness = null!;
	private string _root = string.Empty;
	private string _probeJava = string.Empty;

	public async Task InitializeAsync()
	{
		_root = Path.Combine(Path.GetTempPath(), "pg-java-old-route-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(_root);
		WriteVersionJson("26.4", 25);
		WriteVersionJson("1.21.1", 21);
		WriteVersionJson("1.20.4", 17);
		_probeJava = WriteProbe();
		var config = new AppConfig
		{
			GameDirectory = _root,
			SelectedInstanceId = BelowId,
			Instances = new List<GameInstance>
			{
				new() { Id = BelowId, Name = "低于", GameDirectory = _root, LoaderType = "Vanilla", MinecraftVersion = "26.4", JavaPath = _probeJava },
				new() { Id = EqualId, Name = "等于", GameDirectory = _root, LoaderType = "Vanilla", MinecraftVersion = "1.21.1", JavaPath = _probeJava },
				new() { Id = AboveId, Name = "高于", GameDirectory = _root, LoaderType = "Vanilla", MinecraftVersion = "1.20.4", JavaPath = _probeJava },
				new() { Id = UnknownId, Name = "未知", GameDirectory = _root, LoaderType = "Vanilla", MinecraftVersion = "abc", JavaPath = _probeJava }
			}
		};
		_harness = await LocalApiTestHarness.StartAsync(config);
	}

	public async Task DisposeAsync()
	{
		await _harness.DisposeAsync();
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	private void WriteVersionJson(string version, int javaMajor)
	{
		string dir = Path.Combine(_root, "versions", version);
		Directory.CreateDirectory(dir);
		string indexId = version + "-assets";
		string indexPath = Path.Combine(_root, "assets", "indexes", indexId + ".json");
		Directory.CreateDirectory(Path.GetDirectoryName(indexPath)!);
		File.WriteAllText(indexPath, "{\"objects\":{}}");
		File.WriteAllText(Path.Combine(dir, version + ".json"),
			$"{{\"id\":\"{version}\",\"assetIndex\":{{\"id\":\"{indexId}\",\"url\":\"https://example.invalid/{indexId}.json\"}},\"javaVersion\":{{\"majorVersion\":{javaMajor}}}}}");
	}

	private string WriteProbe()
	{
		string dir = Path.Combine(_root, "probe");
		Directory.CreateDirectory(dir);
		foreach (string file in Directory.GetFiles(Path.Combine(AppContext.BaseDirectory, "JavaProbeFixture")))
		{
			File.Copy(file, Path.Combine(dir, Path.GetFileName(file)));
		}
		File.WriteAllText(Path.Combine(dir, "mode.txt"), "normal");
		return Path.Combine(dir, OperatingSystem.IsWindows() ? "JavaProbe.exe" : "JavaProbe");
	}

	private async Task<(bool Ok, List<JsonElement> Issues)> IssuesAsync(string instanceId)
	{
		var (status, body) = await _harness.SendAsync(HttpMethod.Get, $"/api/instances/{instanceId}/prelaunch-check");
		Assert.Equal(200, status);
		using JsonDocument json = JsonDocument.Parse(body);
		bool ok = json.RootElement.GetProperty("ok").GetBoolean();
		List<JsonElement> issues = json.RootElement.GetProperty("issues").EnumerateArray().Select(e => e.Clone()).ToList();
		return (ok, issues);
	}

	[Fact]
	public async Task BelowRequired_BlocksWithMismatch()
	{
		(bool ok, List<JsonElement> issues) = await IssuesAsync(BelowId);

		Assert.False(ok, "Java 主版本低于要求时必须拦截启动");
		JsonElement issue = Assert.Single(issues, i => i.GetProperty("code").GetString() == "java.version-mismatch");
		Assert.Equal("error", issue.GetProperty("severity").GetString());
		Assert.Equal("install-required-java", issue.GetProperty("action").GetString());
		Assert.Contains("25", issue.GetProperty("message").GetString());
	}

	[Fact]
	public async Task EqualRequired_NoTooOldWarning()
	{
		(bool ok, List<JsonElement> issues) = await IssuesAsync(EqualId);

		Assert.True(ok, string.Join(" | ", issues.Select(i => i.GetProperty("message").GetString())));
		Assert.DoesNotContain(issues, i => i.GetProperty("code").GetString() == "java.too-old");
	}

	[Fact]
	public async Task AboveRequired_BlocksWithMismatch_KeepsExistingResolveError()
	{
		(bool ok, List<JsonElement> issues) = await IssuesAsync(AboveId);

		Assert.False(ok);
		Assert.Contains(issues, i => i.GetProperty("code").GetString() == "java.version-mismatch");
		Assert.Contains(issues, i => i.GetProperty("code").GetString() == "java.resolve-failed");
	}

	[Fact]
	public async Task UnknownRequirement_NoTooOldWarning()
	{
		(_, List<JsonElement> issues) = await IssuesAsync(UnknownId);

		Assert.DoesNotContain(issues, i => i.GetProperty("code").GetString() == "java.too-old");
	}

	[Fact]
	public async Task InstallRequired_LowJava_FakeInstallerWritesProbe_SetsJavaPath_AndPrelaunchClearsTooOld()
	{
		// T-82：26.4 + 手选 Java 21（低于 25）→ 一键 install-required → 假安装器
		// 产出可执行 Java 25 探针 → 实例 JavaPath 写回 → 再预检不再有 java.too-old。
		var previous = JavaRuntimeService.InstallOverrideForTest;
		string installDir = Path.Combine(_root, "runtimes", "java-25-fake");
		string targetName = OperatingSystem.IsWindows() ? "java.exe" : "java";
		try
		{
			JavaRuntimeService.InstallOverrideForTest = (major, ct) =>
			{
				Assert.Equal(25, major);
				Directory.CreateDirectory(installDir);
				foreach (string file in Directory.GetFiles(Path.Combine(AppContext.BaseDirectory, "JavaProbeFixture")))
				{
					File.Copy(file, Path.Combine(installDir, Path.GetFileName(file)), overwrite: true);
				}
				File.WriteAllText(Path.Combine(installDir, "mode.txt"), "v25");
				string probe = Path.Combine(installDir, OperatingSystem.IsWindows() ? "JavaProbe.exe" : "JavaProbe");
				string javaPath = Path.Combine(installDir, targetName);
				if (!string.Equals(probe, javaPath, StringComparison.OrdinalIgnoreCase)) File.Move(probe, javaPath, overwrite: true);
				return Task.FromResult(new JavaInstallation { JavaPath = javaPath, VersionMajor = 25, VersionText = "openjdk version \"25.0.1\"", IsValid = true });
			};

			var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{BelowId}/java/install-required");

			Assert.Equal(200, status);
			string expectedJava = Path.Combine(installDir, targetName);
			using (JsonDocument json = JsonDocument.Parse(body))
			{
				Assert.True(json.RootElement.GetProperty("ok").GetBoolean(), body);
				Assert.Equal(25, json.RootElement.GetProperty("requiredMajor").GetInt32());
				Assert.Equal(expectedJava, json.RootElement.GetProperty("javaPath").GetString());
				Assert.Equal(25, json.RootElement.GetProperty("versionMajor").GetInt32());
			}
			var (detailStatus, detailBody) = await _harness.SendAsync(HttpMethod.Get, $"/api/instances/{BelowId}");
			Assert.Equal(200, detailStatus);
			using JsonDocument detail = JsonDocument.Parse(detailBody);
			Assert.Equal(expectedJava, detail.RootElement.GetProperty("instance").GetProperty("javaPath").GetString());

			(bool ok, List<JsonElement> issues) = await IssuesAsync(BelowId);
			Assert.True(ok, "预检应通过：" + string.Join(" | ", issues.Select(i => i.GetProperty("message").GetString())));
			Assert.DoesNotContain(issues, i => i.GetProperty("code").GetString() == "java.version-mismatch");
		}
		finally
		{
			JavaRuntimeService.InstallOverrideForTest = previous;
		}
	}

	[Fact]
	public async Task InstallRequired_UnknownVersion_Returns400WithoutInstalling()
	{
		var (status, body) = await _harness.SendAsync(HttpMethod.Post, $"/api/instances/{UnknownId}/java/install-required");

		Assert.Equal(400, status);
		using JsonDocument json = JsonDocument.Parse(body);
		Assert.False(json.RootElement.GetProperty("ok").GetBoolean());
		Assert.Equal("java_requirement_unknown", json.RootElement.GetProperty("error").GetString());
	}
}
