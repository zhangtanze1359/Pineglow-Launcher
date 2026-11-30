namespace Pineglow.Launcher.Tests;

[Collection("LocalApiService")]
public sealed class N09R3ArrayPositionProbe
{
    [Theory]
    [InlineData("""{"versions":[false,{"id":"z-first"},{"id":"a-second"}]}""")]
    [InlineData("""{"versions":[{"id":"z-first"},[],{"id":"a-second"}]}""")]
    [InlineData("""{"versions":[{"id":"z-first"},{"id":"a-second"},true]}""")]
    [InlineData("""{"versions":[null,{"id":"z-first"},9,{"id":"a-second"},"tail"]}""")]
    public Task KeepOrderWithoutOfficialRequest(string manifest) =>
        new N09R2IndependentProbe().ManifestBoundaries(manifest, "z-first,a-second", false);
}
