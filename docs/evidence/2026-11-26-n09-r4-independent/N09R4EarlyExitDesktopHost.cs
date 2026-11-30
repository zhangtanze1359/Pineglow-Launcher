using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;

namespace Pineglow.Launcher.Tests;

[Collection("LocalApiService")]
public sealed class N09R4EarlyExitDesktopHost
{
    [Fact]
    public async Task ObserveRealDesktopLaunchWithNaturalJvmExit()
    {
        string root = Environment.GetEnvironmentVariable("N09_QA_GAME_ROOT")!;
        string gameDir = Path.Combine(root, "minecraft");
        string java = Directory.EnumerateFiles(Path.Combine(PlatformPaths.GetConfigDirectory(), "runtimes"),
            "java.exe", SearchOption.AllDirectories).Single();
        string trace = Path.Combine(root, "desktop-early-exit.txt");
        void Record(string line) => File.AppendAllText(trace, $"{DateTimeOffset.Now:o} {line}\n");
        Assert.True(File.Exists(Path.Combine(AppContext.BaseDirectory, "portable.flag")));
        Assert.StartsWith(AppContext.BaseDirectory, PlatformPaths.GetConfigDirectory(), StringComparison.OrdinalIgnoreCase);
        Assert.Equal(0, SecretStore.ProductionBackendCallCount);
        var instance = new GameInstance { Id = "desktop-r4-qa", Name = "R4 QA 1.21.1", GameDirectory = gameDir, MinecraftVersion = "1.21.1",
            JavaPath = java, MaxMemoryMb = 2048, CustomJvmArgs = "-XX:PineglowQaInvalidJvmOption" };
        var account = new LauncherAccount { Id = "n09-qa-offline", Type = "offline", UserName = "PineglowQA" };
        var store = new RouteTestMemoryConfigStore(new AppConfig { GameDirectory = gameDir, DownloadSource = "official",
            Instances = new() { instance }, Accounts = new() { account }, SelectedAccountId = account.Id,
            SelectedInstanceId = instance.Id, PlayerName = account.UserName, MinimizeOnLaunch = false, AutoCloseOnExit = false });
        var roots = new StorageRoots(Path.Combine(root, "recovery"), Path.Combine(root, "bisect"), Path.Combine(root, "diagnostics"));
        using var deps = LocalApiService.OverrideHostDependenciesForTest(d => d.WithStore(store).WithRoots(roots));
        LocalApiService.Start(48123);
        try
        {
            Assert.Equal(48123, LocalApiService.Port);
            Record($"READY: port={LocalApiService.Port}; ui={LocalApiService.UiRoot}; Java={java}");
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(300));
            while (instance.PlayCount == 0) await Task.Delay(60, timeout.Token);
            while (RunningInstanceRegistry.IsRunning(instance.Id, out _)) await Task.Delay(20, timeout.Token);
            Record($"registered launch count={instance.PlayCount}; no live JVM remains");
            while (RunningInstanceRegistry.LastGameExit == null) await Task.Delay(20, timeout.Token);
            var exit = RunningInstanceRegistry.LastGameExit!;
            Record($"eventId={exit.EventId}; exitCode={exit.ExitCode}; durationMs={exit.DurationMs:F2}; quickExit={exit.QuickExit}; needsNotice={exit.NeedsNotice}; sourceExitTime={exit.ExitedAt:o}");
            Assert.True(exit.NeedsNotice);
            Assert.True(exit.QuickExit);
            Assert.Equal(1, exit.ExitCode);
            while (!File.Exists(Path.Combine(root, "desktop-early-exit.done"))) await Task.Delay(100, timeout.Token);
            Assert.Equal(1, instance.PlayCount);
            Assert.Equal(0, SecretStore.ProductionBackendCallCount);
            Record("done; simulated config only, production credential calls=0");
        }
        finally { LocalApiService.Stop(); }
    }
}


