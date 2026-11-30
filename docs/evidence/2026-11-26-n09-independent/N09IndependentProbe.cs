using System.Diagnostics;
using System.Net;
using System.Text.Json;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;

namespace Pineglow.Launcher.Tests;

[Collection("LocalApiService")]
public sealed class N09IndependentProbe
{
    [Theory]
    [InlineData("""{"versions":{}}""")]
    [InlineData("""{"versions":[{}]}""")]
    [InlineData("""{"versions":[]}""")]
    public async Task MalformedMirrorMustUseOfficial(string mirrorBody)
    {
        string original = MirrorHelper.SelectedKey;
        MirrorHelper.SelectedKey = "bmclapi";
        try
        {
            using var handler = new ManifestHandler((host, _) => Task.FromResult(Json(host == Mirror
                ? mirrorBody : """{"versions":[{"id":"1.21.1","type":"release","url":"https://piston-meta.mojang.com/test"}]}""")));
            using var http = new HttpClient(handler);
            var entries = await new MinecraftDownloader(http, _ => { }).FetchOnlineVersionsAsync();
            Assert.True(entries.Count == 1 && entries[0].Id == "1.21.1" && handler.Hosts.SequenceEqual(new[] { Mirror, Official }),
                $"Mirror input {mirrorBody}; return count {entries.Count}; hosts {string.Join(", ", handler.Hosts)}");
        }
        finally { MirrorHelper.SelectedKey = original; }
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task SlowFirstSourceAndOfflineUseBoundedAttempts(bool offline)
    {
        string original = MirrorHelper.SelectedKey;
        MirrorHelper.SelectedKey = "bmclapi";
        try
        {
            using var handler = new ManifestHandler(async (host, ct) =>
            {
                if (host == Mirror || offline) await Task.Delay(Timeout.InfiniteTimeSpan, ct);
                return Json("""{"versions":[{"id":"1.21.1","type":"release","url":"https://piston-meta.mojang.com/test"}]}""");
            });
            using var http = new HttpClient(handler);
            using var total = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            var trace = new List<string>();
            var timer = Stopwatch.StartNew();
            var pending = new MinecraftDownloader(http, trace.Add).FetchOnlineVersionsAsync(total.Token, TimeSpan.FromSeconds(12));
            if (offline)
                await Assert.ThrowsAsync<HttpRequestException>(() => pending);
            else
                Assert.Equal("1.21.1", Assert.Single(await pending).Id);
            Console.WriteLine($"offline={offline}; milliseconds={timer.ElapsedMilliseconds}; attempts={string.Join("; ", trace)}");
            Assert.InRange(timer.ElapsedMilliseconds, offline ? 23000 : 11000, offline ? 29000 : 16000);
            Assert.Equal(new[] { Mirror, Official }, handler.Hosts);
        }
        finally { MirrorHelper.SelectedKey = original; }
    }

    [Fact]
    public async Task BrokenJavawIsNotValidatedByWorkingConsoleSibling()
    {
        string root = Path.Combine(Path.GetTempPath(), "n09-javaw-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            Assert.True(OperatingSystem.IsWindows());
            foreach (string file in Directory.GetFiles(Path.Combine(AppContext.BaseDirectory, "JavaProbeFixture")))
                File.Copy(file, Path.Combine(root, Path.GetFileName(file)));
            File.Copy(Path.Combine(root, "JavaProbe.exe"), Path.Combine(root, "java.exe"));
            File.WriteAllText(Path.Combine(root, "mode.txt"), "normal");
            string invalidJavaw = Path.Combine(root, "javaw.exe");
            File.WriteAllText(invalidJavaw, "synthetic text, not an executable");
            Assert.NotNull(await JavaLocator.ValidateInstallationAsync(Path.Combine(root, "java.exe")));
            Assert.Null(await JavaLocator.ValidateInstallationAsync(invalidJavaw));
            var instance = new GameInstance { Id = "qa", Name = "QA", JavaPath = invalidJavaw, GameDirectory = root, MinecraftVersion = "1.21.1" };
            var config = new AppConfig { GameDirectory = root, Instances = new() { instance }, SelectedInstanceId = instance.Id };
            await using var harness = await LocalApiTestHarness.StartAsync(config);
            var (status, body) = await harness.SendAsync(HttpMethod.Get, "/api/instances/qa/prelaunch-check");
            Assert.Equal(200, status);
            using var json = JsonDocument.Parse(body);
            Assert.False(json.RootElement.GetProperty("ok").GetBoolean(), $"Expected select-java hard block; prelaunch returned {body}");
            Assert.Contains(json.RootElement.GetProperty("issues").EnumerateArray(),
                issue => issue.GetProperty("action").GetString() == "select-java");
        }
        finally { Directory.Delete(root, recursive: true); }
    }

    private const string Mirror = "bmclapi2.bangbang93.com";
    private const string Official = "piston-meta.mojang.com";
    private static HttpResponseMessage Json(string content) => new(HttpStatusCode.OK) { Content = new StringContent(content) };

    private sealed class ManifestHandler(Func<string, CancellationToken, Task<HttpResponseMessage>> respond) : HttpMessageHandler
    {
        public List<string> Hosts { get; } = new();
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            string host = request.RequestUri!.Host;
            Hosts.Add(host);
            return respond(host, ct);
        }
    }
}