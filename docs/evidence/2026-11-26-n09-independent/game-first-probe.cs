using System.Diagnostics;
using System.Text.Json;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;

namespace Pineglow.Launcher.Tests;

[Collection("LocalApiService")]
public sealed class N09IndependentGameProbe
{
    [Fact]
    public async Task OfflineVanillaThenFabricFromProductionRoute()
    {
        string root = Environment.GetEnvironmentVariable("N09_QA_GAME_ROOT")!;
        string trace = Path.Combine(root, "journey.txt");
        void Record(string message) => File.AppendAllText(trace, $"{DateTimeOffset.Now:o} {message}{Environment.NewLine}");
        Assert.True(File.Exists(Path.Combine(AppContext.BaseDirectory, "portable.flag")));
        Assert.StartsWith(AppContext.BaseDirectory, PlatformPaths.GetConfigDirectory(), StringComparison.OrdinalIgnoreCase);
        Assert.True(!string.IsNullOrWhiteSpace(root) && Directory.Exists(root));
        Assert.Equal(0, SecretStore.ProductionBackendCallCount);
        using var limit = new CancellationTokenSource(TimeSpan.FromMinutes(5));
        var dir = Path.Combine(root, "minecraft");
        Directory.CreateDirectory(dir);
        var player = new LauncherAccount { Id = "n09-qa", Type = "offline", UserName = "PineglowQA" };
        const string version = "1.21.1";
        var vanilla = new GameInstance { Id = "qa-vanilla", Name = "QA Vanilla", GameDirectory = dir, MinecraftVersion = version, MaxMemoryMb = 2048 };
        var config = new AppConfig { GameDirectory = dir, Instances = new() { vanilla }, SelectedInstanceId = vanilla.Id,
            Accounts = new() { player }, SelectedAccountId = player.Id, PlayerName = player.UserName, DownloadSource = "official" };
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(60) };
        var downloader = new MinecraftDownloader(http, Record);
        try
        {
            using var harness = new IsolatedHost(config, root);
            Record("isolated API ready, UI=" + LocalApiService.UiRoot);
            var (status, body) = await harness.SendAsync(HttpMethod.Get, $"/api/instances/{vanilla.Id}/prelaunch-check");
            Record($"prelaunch before obtaining Java, status={status}, {body}");

            Record($"Installing official vanilla {version}");
            await downloader.InstallVersionAsync(dir, version, limit.Token);
            Record("Vanilla components installed");
            var plannedJava = JsonDocument.Parse(body).RootElement.GetProperty("javaInstallMajor").GetInt32();
            if (plannedJava != 0)
            {
                Record($"Installing Java with product runtime service, required major {plannedJava}");
                var runtime = await new JavaRuntimeService(http, Record).InstallAsync(plannedJava, ct: limit.Token);
                Record($"Runtime available, Java {runtime.VersionMajor}, path={runtime.JavaPath}");
            }
            await LaunchAndWait(vanilla, harness, Record, limit.Token);

            var fabric = new GameInstance { Id = "qa-fabric", Name = "QA Fabric", GameDirectory = dir,
                MinecraftVersion = version, LoaderType = "Fabric", MaxMemoryMb = 2048 };
            var fabricService = new FabricService(http, dir, downloader, Record);
            var loader = (await fabricService.GetLoaderVersionEntriesAsync(version)).First(entry => entry.Stable);
            var result = await fabricService.InstallFabricProfileAsync(fabric, version, loader.Version, new Progress<string>(Record));
            fabric.MinecraftVersion = result.VersionId;
            fabric.LoaderVersion = loader.Version;
            fabric.BaseMinecraftVersion = version;
            config.Instances.Add(fabric);
            Record($"Fabric installed, launch id={fabric.MinecraftVersion}, loader={loader.Version}");
            await LaunchAndWait(fabric, harness, Record, limit.Token);
        }
        catch (Exception error) { Record(error.ToString()); throw; }
        finally { Record($"productionCredentialCalls={SecretStore.ProductionBackendCallCount}"); }
    }

    private static async Task LaunchAndWait(GameInstance game, IsolatedHost harness, Action<string> record, CancellationToken ct)
    {
        var (preStatus, preBody) = await harness.SendAsync(HttpMethod.Get, $"/api/instances/{game.Id}/prelaunch-check");
        record($"prelaunch {game.Id}: status={preStatus} {preBody}");
        Assert.Equal(200, preStatus);
        using var pre = JsonDocument.Parse(preBody);
        Assert.True(pre.RootElement.GetProperty("ok").GetBoolean(), preBody);

        var (status, body) = await harness.SendAsync(HttpMethod.Post, $"/api/instances/{game.Id}/launch");
        record($"launch {game.Id}: status={status} {body}");
        Assert.Equal(200, status);
        using var response = JsonDocument.Parse(body);
        using var process = Process.GetProcessById(response.RootElement.GetProperty("pid").GetInt32());
        string root = Path.GetDirectoryName(game.GameDirectory)!;
        try
        {
            using var wait = CancellationTokenSource.CreateLinkedTokenSource(ct);
            wait.CancelAfter(TimeSpan.FromSeconds(65));
            try { await process.WaitForExitAsync(wait.Token); }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                record($"time window ended, game {game.Id} still active");
                process.Kill();
                await process.WaitForExitAsync(CancellationToken.None);
                record($"game {game.Id} stopped by QA, exit={process.ExitCode}");
                return;
            }
            record($"game {game.Id} exited on its own, exit={process.ExitCode}");
            Assert.Equal(0, process.ExitCode);
        }
        finally
        {
            string gameLog = Path.Combine(game.GameDirectory, "logs", "latest.log");
            if (File.Exists(gameLog)) File.Copy(gameLog, Path.Combine(root, game.Id + "-latest.log"), overwrite: true);
        }
    }

    private sealed class IsolatedHost : IDisposable
    {
        private readonly IDisposable scope;
        private readonly HttpClient http = new() { BaseAddress = new Uri("http://127.0.0.1:48123/"), Timeout = TimeSpan.FromSeconds(100) };

        public IsolatedHost(AppConfig config, string root)
        {
            var store = new RouteTestMemoryConfigStore(config);
            var roots = new StorageRoots(Path.Combine(root, "recovery"), Path.Combine(root, "bisect"), Path.Combine(root, "diagnostics"));
            scope = LocalApiService.OverrideHostDependenciesForTest(deps => deps.WithStore(store).WithRoots(roots));
            try { LocalApiService.Start(48123); }
            catch { scope.Dispose(); throw; }
        }

        public async Task<(int Status, string Body)> SendAsync(HttpMethod method, string path)
        {
            using var request = new HttpRequestMessage(method, path);
            request.Headers.Add("X-Pineglow-Token", LocalApiService.SessionTokenForTests);
            using var response = await http.SendAsync(request);
            return ((int)response.StatusCode, await response.Content.ReadAsStringAsync());
        }

        public void Dispose()
        {
            LocalApiService.Stop();
            http.Dispose();
            scope.Dispose();
        }
    }

}