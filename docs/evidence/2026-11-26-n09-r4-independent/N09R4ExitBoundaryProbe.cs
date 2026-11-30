using Pineglow.Launcher.Services;

namespace Pineglow.Launcher.Tests;

[Collection("LocalApiService")]
public sealed class N09R4ExitBoundaryProbe
{
    [Theory]
    [InlineData(14999, 0, true, true)]
    [InlineData(15000, 0, false, false)]
    [InlineData(15001, 0, false, false)]
    [InlineData(15000, 7, false, true)]
    [InlineData(3600000, 7, false, true)]
    public void StrictThresholdAndExitCode(int durationMs, int code, bool quick, bool notify)
    {
        var started = DateTimeOffset.UtcNow;
        var exit = RunningInstanceRegistry.RecordGameExit("qa-boundary", code, started, started.AddMilliseconds(durationMs));
        Assert.Equal(quick, exit.QuickExit);
        Assert.Equal(notify, exit.NeedsNotice);
    }
}
