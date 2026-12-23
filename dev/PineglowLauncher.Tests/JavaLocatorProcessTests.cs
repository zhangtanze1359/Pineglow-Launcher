using System.Diagnostics;
using System.Reflection;
using System.Net.Http;
using System.Text.Json;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;

namespace Pineglow.Launcher.Tests;

[Collection("LocalApiService")]
public sealed class JavaLocatorProcessTests : IDisposable
{
    private readonly string root = Path.Combine(Path.GetTempPath(), "pineglow-java-probe-" + Guid.NewGuid().ToString("N"));

    [Fact]
    public void FallbackSearch_FindsNormalInstallation_WithoutDescendingUnrelatedDeepTrees()
    {
        string normal = Path.Combine(root, "Vendor", "jdk-21");
        Directory.CreateDirectory(normal);
        for (int i = 0; i < 100; i++)
            Directory.CreateDirectory(Path.Combine(root, "unrelated-" + i, "a", "b", "c", "d", "jdk-cache"));
        var enumerate = typeof(JavaLocator).GetMethod("SafeEnumerateDirectories", BindingFlags.NonPublic | BindingFlags.Static)!;
        var found = ((IEnumerable<string>)enumerate.Invoke(null, new object[] { root, "*jdk*", SearchOption.AllDirectories })!).ToArray();
        Assert.Contains(normal, found);
        Assert.Single(found);
    }

    [Theory]
    [InlineData("invalid", "1.21.1", false)]
    [InlineData("normal", "1.20.4", false)]
    [InlineData("normal", "1.21.1", true)]
    public async Task Prelaunch_ValidatesPinnedJavaBeforeReportingSuccess(string mode, string version, bool expected)
    {
        string probe = Probe(mode);
        WriteVersionJson("1.20.4", 17);
        WriteVersionJson("1.21.1", 21);
        var instance = new GameInstance { Id = "pinned", Name = "pinned", JavaPath = probe, GameDirectory = root, MinecraftVersion = version };
        var config = new AppConfig { GameDirectory = root, Instances = new() { instance }, SelectedInstanceId = instance.Id };
        await using var harness = await LocalApiTestHarness.StartAsync(config);
        var (status, body) = await harness.SendAsync(HttpMethod.Get, "/api/instances/pinned/prelaunch-check");
        Assert.Equal(200, status);
        using var json = JsonDocument.Parse(body);
        Assert.Equal(expected, json.RootElement.GetProperty("ok").GetBoolean());
        if (!expected)
        {
            // v1.6.2：Java 主版本不匹配现在是 error（可能同时保留原 resolve-failed），
            // 因此只要求存在一个“选择 Java”错误，不再断言唯一。
            Assert.Contains(json.RootElement.GetProperty("issues").EnumerateArray(),
                value => value.GetProperty("severity").GetString() == "error"
                    && value.GetProperty("action").GetString() == "select-java");
        }
    }

    [Fact]
    public async Task Prelaunch_WithoutGameVersionDoesNotReportAnUncheckedJava()
    {
        var instance = new GameInstance { Id = "no-version", Name = "no-version", GameDirectory = root };
        Directory.CreateDirectory(root);
        var config = new AppConfig { GameDirectory = root, Instances = new() { instance }, SelectedInstanceId = instance.Id };
        await using var harness = await LocalApiTestHarness.StartAsync(config);
        var (status, body) = await harness.SendAsync(HttpMethod.Get, "/api/instances/no-version/prelaunch-check");
        Assert.Equal(200, status);
        using var json = JsonDocument.Parse(body);
        var result = json.RootElement;
        Assert.False(result.GetProperty("ok").GetBoolean());
        Assert.Equal(0, result.GetProperty("javaInstallMajor").GetInt32());
        var error = Assert.Single(result.GetProperty("issues").EnumerateArray(), value => value.GetProperty("severity").GetString() == "error");
        Assert.Equal("install-version", error.GetProperty("action").GetString());
    }

    [Fact]
    public async Task Prelaunch_BlocksWhenVersionJsonIsMissing()
    {
        Directory.CreateDirectory(root);
        var instance = new GameInstance
        {
            Id = "missing-version",
            Name = "missing-version",
            JavaPath = Probe("normal"),
            GameDirectory = root,
            MinecraftVersion = "1.21.1",
        };
        var config = new AppConfig { GameDirectory = root, Instances = new() { instance }, SelectedInstanceId = instance.Id };
        await using var harness = await LocalApiTestHarness.StartAsync(config);
        var (status, body) = await harness.SendAsync(HttpMethod.Get, "/api/instances/missing-version/prelaunch-check");
        Assert.Equal(200, status);
        using var json = JsonDocument.Parse(body);
        var result = json.RootElement;
        Assert.False(result.GetProperty("ok").GetBoolean());
        var error = Assert.Single(result.GetProperty("issues").EnumerateArray(), value => value.GetProperty("severity").GetString() == "error");
        Assert.Equal("version.missing", error.GetProperty("code").GetString());
        Assert.Equal("install-version", error.GetProperty("action").GetString());
        Assert.Contains("1.21.1", error.GetProperty("message").GetString());
    }

	/// <summary>
	/// T-04：Java 缺失 → 界面按 action 引导选 Java → **同一个实例**补上可用 Java 后重试通过。
	/// 不新建实例，确保检查结果与实例状态是同一份，而不是"换一个实例就好了"。
	/// </summary>
	[Fact]
	public async Task Prelaunch_JavaMissing_ThenRepairAndRetrySameInstance()
	{
		Directory.CreateDirectory(root);
		WriteVersionJson("1.21.1", 21);
		var instance = new GameInstance
		{
			Id = "java-repair",
			Name = "java-repair",
			GameDirectory = root,
			MinecraftVersion = "1.21.1",
			JavaPath = Path.Combine(root, "absent-java.exe"),
		};
		var config = new AppConfig { GameDirectory = root, Instances = new() { instance }, SelectedInstanceId = instance.Id };
		await using var harness = await LocalApiTestHarness.StartAsync(config);

		var (status, body) = await harness.SendAsync(HttpMethod.Get, "/api/instances/java-repair/prelaunch-check");
		Assert.Equal(200, status);
		using (var json = JsonDocument.Parse(body))
		{
			Assert.False(json.RootElement.GetProperty("ok").GetBoolean());
			var error = Assert.Single(json.RootElement.GetProperty("issues").EnumerateArray(), value => value.GetProperty("severity").GetString() == "error");
			Assert.Contains(error.GetProperty("code").GetString(), new[] { "java.missing", "java.resolve-failed" });
			Assert.Equal("select-java", error.GetProperty("action").GetString());
		}

		// 模拟用户在设置页选中了一个可用 Java，再点同一实例的启动。
		instance.JavaPath = Probe("normal");
		var (retryStatus, retryBody) = await harness.SendAsync(HttpMethod.Get, "/api/instances/java-repair/prelaunch-check");
		Assert.Equal(200, retryStatus);
		using var retryJson = JsonDocument.Parse(retryBody);
		Assert.True(retryJson.RootElement.GetProperty("ok").GetBoolean(), retryBody);
		Assert.Empty(retryJson.RootElement.GetProperty("issues").EnumerateArray());
	}

	/// <summary>
	/// T-04：版本文件缺失 → 按 action 去下载页补齐 → **同一个实例**重试通过。
	/// 这里用真实版本目录 + 版本 JSON 的恢复来代表"修复完成"，检查仍走真实 HTTP 路由。
	/// </summary>
	[Fact]
	public async Task Prelaunch_VersionFileRestored_ThenRetrySameInstance()
	{
		Directory.CreateDirectory(root);
		var instance = new GameInstance
		{
			Id = "version-repair",
			Name = "version-repair",
			GameDirectory = root,
			MinecraftVersion = "1.21.1",
			JavaPath = string.Empty,
		};
		var config = new AppConfig { GameDirectory = root, Instances = new() { instance }, SelectedInstanceId = instance.Id };
		await using var harness = await LocalApiTestHarness.StartAsync(config);

		var (status, body) = await harness.SendAsync(HttpMethod.Get, "/api/instances/version-repair/prelaunch-check");
		Assert.Equal(200, status);
		using (var json = JsonDocument.Parse(body))
		{
			Assert.False(json.RootElement.GetProperty("ok").GetBoolean());
			var error = Assert.Single(json.RootElement.GetProperty("issues").EnumerateArray(), value => value.GetProperty("severity").GetString() == "error" && value.GetProperty("code").GetString() == "version.missing");
			Assert.Equal("install-version", error.GetProperty("action").GetString());
		}

		WriteVersionJson("1.21.1", 21);
		instance.JavaPath = Probe("normal");
		var (retryStatus, retryBody) = await harness.SendAsync(HttpMethod.Get, "/api/instances/version-repair/prelaunch-check");
		Assert.Equal(200, retryStatus);
		using var retryJson = JsonDocument.Parse(retryBody);
		Assert.True(retryJson.RootElement.GetProperty("ok").GetBoolean(), retryBody);
		Assert.Empty(retryJson.RootElement.GetProperty("issues").EnumerateArray());
	}

    private void WriteVersionJson(string version, int javaMajor)
    {
        string dir = Path.Combine(root, "versions", version);
        Directory.CreateDirectory(dir);
        File.WriteAllText(
            Path.Combine(dir, version + ".json"),
            $"{{\"id\":\"{version}\",\"javaVersion\":{{\"majorVersion\":{javaMajor}}}}}");
    }

    private string Probe(string mode)
    {
        Directory.CreateDirectory(root);
        foreach (string file in Directory.GetFiles(Path.Combine(AppContext.BaseDirectory, "JavaProbeFixture")))
            File.Copy(file, Path.Combine(root, Path.GetFileName(file)));
        File.WriteAllText(Path.Combine(root, "mode.txt"), mode);
        return Path.Combine(root, OperatingSystem.IsWindows() ? "JavaProbe.exe" : "JavaProbe");
    }

    [Fact]
    public async Task LocalDiagnosis_WithSlowConfiguredJava_PreservesLocalResultWithoutInventingVersion()
    {
        string probe = Probe("slow");
        var instance = new GameInstance { Id = "slow-java", Name = "slow-java", GameDirectory = root, JavaPath = probe, MinecraftVersion = "1.20.4" };
        var config = new AppConfig { GameDirectory = root, Instances = new() { instance }, SelectedInstanceId = instance.Id };
        await using var harness = await LocalApiTestHarness.StartAsync(config);
        var watch = Stopwatch.StartNew();
        var (status, body) = await harness.SendAsync(HttpMethod.Post, "/api/instances/slow-java/diagnose",
            new { operationId = Guid.NewGuid().ToString("N"), localOnly = true });
        Assert.Equal(200, status);
        Assert.True(watch.Elapsed < TimeSpan.FromSeconds(5), $"local diagnosis took {watch.Elapsed}");
        using var json = JsonDocument.Parse(body);
        Assert.True(json.RootElement.GetProperty("ok").GetBoolean());
        Assert.False(string.IsNullOrWhiteSpace(json.RootElement.GetProperty("rule").GetProperty("summary").GetString()));
        Assert.Equal(JsonValueKind.Null, json.RootElement.GetProperty("snapshot").GetProperty("context").GetProperty("javaVersion").ValueKind);
        AssertProcessExited();
    }

    [Fact]
    public async Task Cancellation_KillsVersionProcess_BeforeReturning()
    {
        string probe = Probe("slow");
        using var cancellation = new CancellationTokenSource();
        var task = JavaLocator.ValidateInstallationAsync(probe, cancellationToken: cancellation.Token);
        string pidPath = Path.Combine(root, "pid.txt");
        var watch = Stopwatch.StartNew();
        while (!File.Exists(pidPath) && watch.Elapsed < TimeSpan.FromSeconds(5)) await Task.Delay(10);
        Assert.True(File.Exists(pidPath), "real child must have started before cancellation");
        cancellation.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => task.WaitAsync(TimeSpan.FromSeconds(5)));
        AssertProcessExited();
    }

    [Fact]
    public async Task Find_ReturnsFirstValidJava_WithoutEnumeratingTheRest()
    {
        string probe = Probe("normal");
        IEnumerable<string> Candidates()
        {
            yield return probe;
            throw new InvalidOperationException("discovery kept crawling after finding Java");
        }
        var result = await JavaLocator.FindFromCandidatesAsync(Candidates());
        Assert.NotNull(result);
        Assert.Equal(21, result.VersionMajor);
        Assert.Equal(probe, result.Path);
    }

    [Fact]
    public async Task SlowVersionProcess_IsBounded_AndHasExitedOnReturn()
    {
        string probe = Probe("slow");
        var watch = Stopwatch.StartNew();
        var result = await JavaLocator.ValidateInstallationAsync(probe);
        Assert.Null(result);
        Assert.True(watch.Elapsed < TimeSpan.FromSeconds(5), $"hung -version took {watch.Elapsed}");
        AssertProcessExited();
    }

    [Fact]
    public async Task BothOutputPipes_AreDrainedConcurrently()
    {
        string probe = Probe("flood");
        var task = JavaLocator.ValidateInstallationAsync(probe);
        var result = await task.WaitAsync(TimeSpan.FromSeconds(5));
        Assert.NotNull(result);
        Assert.Equal(21, result.VersionMajor);
        AssertProcessExited();
    }

    [Theory]
    [InlineData("normal", true)]
    [InlineData("invalid", false)]
    [InlineData("failure", false)]
    public async Task VersionValidation_UsesRealOutputAndExitCode(string mode, bool valid)
    {
        var result = await JavaLocator.ValidateInstallationAsync(Probe(mode));
        Assert.Equal(valid, result != null);
        if (valid) Assert.Equal(21, result!.VersionMajor);
        AssertProcessExited();
    }

    private void AssertProcessExited()
    {
        int pid = int.Parse(File.ReadAllText(Path.Combine(root, "pid.txt")));
        try { using var process = Process.GetProcessById(pid); Assert.True(process.HasExited, "probe still running after validation"); }
        catch (ArgumentException) { }
    }

    public void Dispose()
    {
        string pidPath = Path.Combine(root, "pid.txt");
        if (File.Exists(pidPath))
        {
            try { using var process = Process.GetProcessById(int.Parse(File.ReadAllText(pidPath))); if (!process.HasExited) { process.Kill(true); process.WaitForExit(5000); } }
            catch (ArgumentException) { }
        }
        // Process exit is asserted in the test body. Windows can still deny deletion
        // of an exited apphost briefly; retain only this fixture's files in that case.
        try { if (Directory.Exists(root)) Directory.Delete(root, true); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }
}
