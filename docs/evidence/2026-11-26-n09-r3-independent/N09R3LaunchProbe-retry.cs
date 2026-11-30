using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;

namespace Pineglow.Launcher.Tests;

[Collection("LocalApiService")]
public sealed class N09R3LaunchProbe
{
    [Fact]
    public async Task InstallFailureThenRetryAndActualJvmEarlyExit()
    {
        string root = Environment.GetEnvironmentVariable("N09_QA_GAME_ROOT")!;
        string gameDir = Path.Combine(root, "minecraft");
        string trace = Path.Combine(root, "launch-retry-trace.txt");
        var traceLock = new object();
        void Record(string text)
        {
            lock (traceLock) File.AppendAllText(trace, $"{DateTimeOffset.Now:o} {text}\n");
        }

        Assert.True(File.Exists(Path.Combine(AppContext.BaseDirectory, "portable.flag")));
        Assert.StartsWith(AppContext.BaseDirectory, PlatformPaths.GetConfigDirectory(), StringComparison.OrdinalIgnoreCase);
        Assert.True(File.Exists(Path.Combine(gameDir, "versions", "1.21.1", "1.21.1.jar")));
        Assert.False(Directory.Exists(Path.Combine(PlatformPaths.GetConfigDirectory(), "runtimes")));
        Assert.Equal(0, SecretStore.ProductionBackendCallCount);

        using var timeLimit = new CancellationTokenSource(TimeSpan.FromSeconds(160));
        using var rejectProxy = new TcpListener(IPAddress.Loopback, 0);
        rejectProxy.Start();
        int rejectPort = ((IPEndPoint)rejectProxy.LocalEndpoint).Port;
        async Task RejectAsync()
        {
            using var connection = await rejectProxy.AcceptTcpClientAsync(timeLimit.Token);
            using var stream = connection.GetStream();
            using var reader = new StreamReader(stream, Encoding.ASCII, leaveOpen: true);
            var first = await reader.ReadLineAsync(timeLimit.Token);
            Assert.StartsWith("CONNECT api.adoptium.net:443 ", first, StringComparison.OrdinalIgnoreCase);
            Record($"first attempt: proxy received {first}; responding HTTP 503");
            while (!string.IsNullOrEmpty(await reader.ReadLineAsync(timeLimit.Token))) { }
            await stream.WriteAsync("HTTP/1.1 503 QA controlled failure\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"u8.ToArray(), timeLimit.Token);
        }
        Task reject = RejectAsync();
        const string invalidSwitch = "-XX:PineglowQaInvalidJvmOption";
        var instance = new GameInstance { Id = "qa-r3", Name = "R3 isolated vanilla", MinecraftVersion = "1.21.1",
            GameDirectory = gameDir, MaxMemoryMb = 2048, CustomJvmArgs = invalidSwitch };
        var config = new AppConfig { Instances = new() { instance }, GameDirectory = gameDir, SelectedInstanceId = instance.Id,
            PlayerName = "PineglowQA", DownloadSource = "official", ProxyEnabled = true, ProxyHost = "127.0.0.1",
            ProxyPort = rejectPort, AutoCloseOnExit = false, MinimizeOnLaunch = false };
        var store = new RouteTestMemoryConfigStore(config);
        var roots = new StorageRoots(Path.Combine(root, "recovery"), Path.Combine(root, "bisect"), Path.Combine(root, "diagnostics"));
        var outbound = new OutboundHttp(OutboundHttp.ProxySettings.From(config));
        using var scope = LocalApiService.OverrideHostDependenciesForTest(_ => new HostDependencies(store, roots, outbound));
        const int port = 48127;
        using var http = new HttpClient { BaseAddress = new Uri($"http://127.0.0.1:{port}/"), Timeout = TimeSpan.FromSeconds(120) };
        http.DefaultRequestHeaders.Add("X-Pineglow-Token", LocalApiService.SessionTokenForTests);
        LocalApiService.Start(port);
        async Task<(int Status, string Body)> RequestAsync(HttpMethod method, string endpoint, string? json = null)
        {
            using var request = new HttpRequestMessage(method, endpoint);
            if (json is not null) request.Content = new StringContent(json, Encoding.UTF8, "application/json");
            var sw = Stopwatch.StartNew();
            using var rsp = await http.SendAsync(request, timeLimit.Token);
            string body = await rsp.Content.ReadAsStringAsync(timeLimit.Token);
            Record($"{method} {endpoint} status={(int)rsp.StatusCode} elapsedMs={sw.ElapsedMilliseconds} body={body}");
            return ((int)rsp.StatusCode, body);
        }

        try
        {
            Assert.Equal(port, LocalApiService.Port);
            var prep = await RequestAsync(HttpMethod.Get, $"/api/instances/{instance.Id}/prelaunch-check");
            using var check = JsonDocument.Parse(prep.Body);
            Assert.Equal(200, prep.Status);
            Assert.True(check.RootElement.GetProperty("ok").GetBoolean());
            Assert.Equal(21, check.RootElement.GetProperty("javaInstallMajor").GetInt32());

            var failure = await RequestAsync(HttpMethod.Post, $"/api/instances/{instance.Id}/launch");
            await reject.WaitAsync(timeLimit.Token);
            Assert.Equal(400, failure.Status);
            Assert.Contains("自动安装失败", JsonDocument.Parse(failure.Body).RootElement.GetProperty("error").GetString());
            Assert.False(RunningInstanceRegistry.IsRunning(instance.Id, out _));
            Assert.False(Directory.Exists(Path.Combine(PlatformPaths.GetConfigDirectory(), "runtimes")));
            Assert.Equal(200, (await RequestAsync(HttpMethod.Post, "/api/config", """{"proxyEnabled":false}""")).Status);
            Assert.False(store.Current.ProxyEnabled);

            var retry = await RequestAsync(HttpMethod.Post, $"/api/instances/{instance.Id}/launch");
            string java = Directory.EnumerateFiles(Path.Combine(PlatformPaths.GetConfigDirectory(), "runtimes"), "java.exe", SearchOption.AllDirectories).Single();
            var javaInfo = await JavaLocator.ValidateInstallationAsync(java);
            Assert.Equal(21, javaInfo?.VersionMajor);
            Record($"retry installed and validated Java {javaInfo!.VersionText}; tested credential calls={SecretStore.ProductionBackendCallCount}");

            // Capture the identical JVM failure through the production process service with an explicit log sink.
            var stopped = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
            var stopwatch = Stopwatch.StartNew();
            var service = new LauncherService(message =>
            {
                if (message.Contains("Unrecognized VM option", StringComparison.Ordinal)
                    || message.Contains("Could not create the Java Virtual Machine", StringComparison.Ordinal)
                    || message.Contains("ExitCode=", StringComparison.Ordinal)) Record($"process log: {message}");
                if (message.Contains("ExitCode=", StringComparison.Ordinal)) stopped.TrySetResult(message);
            });
            using (await service.LaunchAsync(new LaunchProfile { JavaPath = java, GameDirectory = gameDir, VersionId = "1.21.1",
                PlayerName = "PineglowQA", AccountMode = "offline", MaxMemoryMb = 2048, CustomJvmArgs = invalidSwitch }, timeLimit.Token))
            {
                var exitLog = await stopped.Task.WaitAsync(TimeSpan.FromSeconds(5), timeLimit.Token);
                Record($"natural JVM failure captured after {stopwatch.ElapsedMilliseconds} ms");
                Assert.Contains("ExitCode=1", exitLog);
            }
            Assert.Equal(200, retry.Status);
            using var response = JsonDocument.Parse(retry.Body);
            Assert.True(response.RootElement.GetProperty("ok").GetBoolean());
            for (int i = 0; i < 40 && RunningInstanceRegistry.IsRunning(instance.Id, out _); i++)
                await Task.Delay(50, timeLimit.Token);
            Assert.False(RunningInstanceRegistry.IsRunning(instance.Id, out _));
            Record("launch route reported ok and PID; run registration cleared, response has no early-exit outcome");
        }
        finally
        {
            LocalApiService.Stop();
            Assert.Equal(0, SecretStore.ProductionBackendCallCount);
            Record("Windows credential backend calls=0");
        }
    }
}


