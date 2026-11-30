using System.Text.Json;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;

namespace Pineglow.Launcher.Tests;

[Collection("LocalApiService")]
public sealed class N09R2DesktopHost
{
    [Fact]
    public async Task SupportsRealWindowSaveFailureAndRetry()
    {
        string root = Environment.GetEnvironmentVariable("N09_R2_DESKTOP_ROOT")!;
        Directory.CreateDirectory(root);
        string game = Path.Combine(root, "minecraft");
        Directory.CreateDirectory(game);
        var store = new TestDiskStore(root);
        store.Seed(new AppConfig
        {
            GameDirectory = game,
            DownloadSource = "official",
            PlayerName = "R2Independent",
            Instances = new() { new GameInstance { Id = "qa", Name = "R2 Independent QA", GameDirectory = game } },
            SelectedInstanceId = "qa"
        });
        var roots = new StorageRoots(Path.Combine(root, "recovery"), Path.Combine(root, "bisect"), Path.Combine(root, "diagnostics"));
        using var scope = LocalApiService.OverrideHostDependenciesForTest(deps => deps.WithStore(store).WithRoots(roots));
        LocalApiService.Start(48123);
        try
        {
            store.Record("WINDOW HOST READY");
            using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(125));
            while (!File.Exists(Path.Combine(root, "done"))) await Task.Delay(100, limit.Token);
            Assert.Equal("bmclapi", store.Load().DownloadSource);
            Assert.True(store.Load().UseMirror);
            Assert.Equal(2, store.Attempts);
            Assert.Equal(0, SecretStore.ProductionBackendCallCount);
            store.Record("ASSERTIONS OK disk source=bmclapi, useMirror=true; save attempts=2; production credential calls=0");
        }
        finally { LocalApiService.Stop(); }
    }

    private sealed class TestDiskStore(string root) : IConfigStore
    {
        private readonly string configPath = Path.Combine(root, "configuration.json");
        private readonly string tracePath = Path.Combine(root, "trace.txt");
        private int attempts;
        public int Attempts => Volatile.Read(ref attempts);
        public AppConfig Load() => JsonSerializer.Deserialize<AppConfig>(File.ReadAllText(configPath))!;
        public void Seed(AppConfig config) => File.WriteAllText(configPath, JsonSerializer.Serialize(config));
        public void Save(AppConfig config)
        {
            int attempt = Interlocked.Increment(ref attempts);
            Record($"attempt {attempt} source={config.DownloadSource}");
            if (attempt == 1)
            {
                Record("simulated disk write failure; persisted source still " + Load().DownloadSource);
                throw new IOException("Independently injected disk write failure");
            }
            string pending = configPath + ".pending";
            File.WriteAllText(pending, JsonSerializer.Serialize(config));
            File.Move(pending, configPath, true);
            Record($"persisted source read back: {Load().DownloadSource}; useMirror={Load().UseMirror}");
        }
        public void Record(string message) => File.AppendAllText(tracePath, $"{DateTimeOffset.Now:o} {message}\n");
    }
}
