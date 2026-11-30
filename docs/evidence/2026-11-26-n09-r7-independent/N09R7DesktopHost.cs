using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;

namespace Pineglow.Launcher.Tests;

[Collection("LocalApiService")]
public sealed class N09R7DesktopHost
{
    [Fact]
    public async Task ObserveCandidateDesktop()
    {
        var artifacts = Environment.GetEnvironmentVariable("N09_R7_DESKTOP_OUTPUT")!;
        var root = Environment.GetEnvironmentVariable("N09_R7_QA_ROOT")!;
        var mode = Environment.GetEnvironmentVariable("N09_R7_MODE")!;
        var normal = mode == "normal";
        var gameDir = Path.Combine(root, "game", "minecraft");
        var java = Directory.EnumerateFiles(Path.Combine(root, "fixture-java"), "java.exe", SearchOption.AllDirectories).Single();
        void Trace(string text) => File.AppendAllText(Path.Combine(artifacts, "jvm.txt"), $"{DateTimeOffset.Now:o} {text}\n");

        Assert.True(File.Exists(Path.Combine(AppContext.BaseDirectory, "portable.flag")));
        Assert.StartsWith(AppContext.BaseDirectory, PlatformPaths.GetConfigDirectory(), StringComparison.OrdinalIgnoreCase);
        Assert.Equal(0, SecretStore.ProductionBackendCallCount);

        var instance = new GameInstance
        {
            Id = "desktop-r7-qa", Name = $"R7 QA {mode} 1.21.1", GameDirectory = gameDir,
            MinecraftVersion = "1.21.1", JavaPath = java, MaxMemoryMb = 2048,
            CustomJvmArgs = normal ? "" : "-XX:PineglowQaInvalidJvmOption"
        };
        var account = new LauncherAccount { Id = "qa-offline", Type = "offline", UserName = "PineglowQA" };
        var config = new AppConfig
        {
            GameDirectory = gameDir, DownloadSource = "official", Instances = new() { instance },
            Accounts = new() { account }, SelectedAccountId = account.Id, SelectedInstanceId = instance.Id,
            PlayerName = account.UserName, MinimizeOnLaunch = false, AutoCloseOnExit = false
        };
        var storage = new StorageRoots(Path.Combine(root, "recovery"), Path.Combine(root, "bisect"), Path.Combine(root, "diagnostics"));
        using var overrides = LocalApiService.OverrideHostDependenciesForTest(
            dependencies => dependencies.WithStore(new RouteTestMemoryConfigStore(config)).WithRoots(storage));
        LocalApiService.Start(48123);
        try
        {
            Assert.Equal(48123, LocalApiService.Port);
            Trace($"READY mode={mode} ui={LocalApiService.UiRoot}");
            using var timeout = new CancellationTokenSource(TimeSpan.FromMinutes(20));
            while (RunningInstanceRegistry.LastGameExit == null) await Task.Delay(20, timeout.Token);
            var exit = RunningInstanceRegistry.LastGameExit!;
            while (RunningInstanceRegistry.IsRunning(instance.Id, out _)) await Task.Delay(20, timeout.Token);
            Trace($"eventId={exit.EventId}; exitCode={exit.ExitCode}; durationMs={exit.DurationMs:F2}; quickExit={exit.QuickExit}; needsNotice={exit.NeedsNotice}; timestamp={exit.ExitedAt:o}; no JVM remains");
            Assert.Equal(normal ? 0 : 1, exit.ExitCode);
            Assert.Equal(!normal, exit.QuickExit);
            Assert.Equal(!normal, exit.NeedsNotice);

            if (mode == "overwrite")
            {
                while ((RunningInstanceRegistry.LastGameExit?.EventId ?? 0) <= exit.EventId)
                    await Task.Delay(20, timeout.Token);
                var second = RunningInstanceRegistry.LastGameExit!;
                while (RunningInstanceRegistry.IsRunning(instance.Id, out _)) await Task.Delay(20, timeout.Token);
                Trace($"second eventId={second.EventId}; exitCode={second.ExitCode}; durationMs={second.DurationMs:F2}; quickExit={second.QuickExit}; needsNotice={second.NeedsNotice}; timestamp={second.ExitedAt:o}; no JVM remains");
                Assert.Equal(exit.EventId + 1, second.EventId);
                Assert.Equal(1, second.ExitCode);
                Assert.True(second.NeedsNotice);
            }
            while (!File.Exists(Path.Combine(root, $"desktop-{mode}.done"))) await Task.Delay(60, timeout.Token);
            Assert.Equal(mode == "overwrite" ? 2 : 1, instance.PlayCount);
            Assert.Equal(0, SecretStore.ProductionBackendCallCount);
            Trace("done; production credential backend calls=0");
        }
        finally { LocalApiService.Stop(); }
    }
}



