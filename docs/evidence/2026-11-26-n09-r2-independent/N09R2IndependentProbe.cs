using System.Diagnostics;
using System.Net;
using Pineglow.Launcher.Services;

namespace Pineglow.Launcher.Tests;

[Collection("LocalApiService")]
public sealed class N09R2IndependentProbe
{
    [Theory]
    [InlineData("""{"unrelated":[]}""", "official", true)]
    [InlineData("""{"versions":{}}""", "official", true)]
    [InlineData("""{"versions":[null,false,18,"not a record"]}""", "official", true)]
    [InlineData("""{"versions":[{},{"id":null},{"id":" \t"},{"id":0},{"id":false},{"id":[]},{"id":{}}]}""", "official", true)]
    [InlineData("""{"versions":[]}""", "", false)]
    [InlineData("""{"versions":[{"id":"second"},{"id":8},{},{"id":"first"}]}""", "second,first", false)]
    [InlineData("""{"versions":[null,{"id":"survives"}]}""", "survives", false)]
    [InlineData("""{"versions":[{"id":"survives"},"bad record",9]}""", "survives", false)]
    public async Task ManifestBoundaries(string mirror, string expectedIds, bool fallback)
    {
        const string mirrorHost = "bmclapi2.bangbang93.com";
        const string officialHost = "piston-meta.mojang.com";
        string previous = MirrorHelper.SelectedKey;
        MirrorHelper.SelectedKey = "bmclapi";
        try
        {
            using var handler = new SourceHandler(mirror);
            using var client = new HttpClient(handler);
            using var total = new CancellationTokenSource(TimeSpan.FromSeconds(2));
            var entries = await new MinecraftDownloader(client, _ => { }).FetchOnlineVersionsAsync(total.Token, TimeSpan.FromMilliseconds(500));
            string ids = string.Join(",", entries.Select(e => e.Id));
            string hosts = string.Join(",", handler.Hosts);
            Console.WriteLine($"mirror={mirror}; ids={ids}; hosts={hosts}");
            Assert.True(ids == expectedIds && hosts == (fallback ? $"{mirrorHost},{officialHost}" : mirrorHost),
                $"mirror={mirror}; expected ids={expectedIds}; fallback={fallback}; actual ids={ids}; hosts={hosts}");
        }
        finally { MirrorHelper.SelectedKey = previous; }
    }

    private sealed class SourceHandler(string mirror) : HttpMessageHandler
    {
        internal List<string> Hosts { get; } = new();
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            string host = request.RequestUri!.Host;
            Hosts.Add(host);
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(host == "bmclapi2.bangbang93.com"
                    ? mirror : """{"versions":[{"id":"official","type":"release"}]}""")
            });
        }
    }
}
