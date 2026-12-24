using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>W2-2 第三阶段：统一下载并发闸门（信号量）与异常/取消释放测试。</summary>
public class DownloadConcurrencyGateTests
{
	[Fact]
	public async Task RunAsync_NeverExceedsMaxConcurrency_AndAllComplete()
	{
		using var gate = new DownloadConcurrencyGate(2);
		int active = 0, peak = 0;
		Task<int>[] tasks = Enumerable.Range(0, 6).Select(_ => gate.RunAsync(async ct =>
		{
			int now = Interlocked.Increment(ref active);
			int seen;
			lock (tasksLock) { if (now > peak) peak = now; seen = peak; }
			await Task.Delay(30, ct);
			Interlocked.Decrement(ref active);
			return seen;
		})).ToArray();
		int[] peaks = await Task.WhenAll(tasks);
		Assert.Equal(6, peaks.Length);
		Assert.True(peak <= 2, "并发峰值不得超过上限 2");
		Assert.Equal(0, gate.ActiveCount); // 全部释放
	}
	private static readonly object tasksLock = new();

	[Fact]
	public async Task RunAsync_ReleasesSlot_WhenActionThrows()
	{
		using var gate = new DownloadConcurrencyGate(1);
		await Assert.ThrowsAsync<InvalidOperationException>(() => gate.RunAsync<int>(_ => throw new InvalidOperationException("boom")));
		Assert.Equal(0, gate.ActiveCount);
		int ran = await gate.RunAsync(_ => Task.FromResult(42));
		Assert.Equal(42, ran);
	}

	[Fact]
	public async Task EnterAsync_CancelledWhileWaiting_DoesNotLeakSlot()
	{
		using var gate = new DownloadConcurrencyGate(1);
		IDisposable held = await gate.EnterAsync();
		using var cts = new CancellationTokenSource();
		Task<IDisposable> waiting = gate.EnterAsync(cts.Token);
		cts.Cancel();
		await Assert.ThrowsAnyAsync<OperationCanceledException>(() => waiting);
		Assert.Equal(1, gate.ActiveCount); // 持有者仍占唯一名额，被取消的等待者没有泄漏
		held.Dispose();
		Assert.Equal(0, gate.ActiveCount);
		IDisposable again = await gate.EnterAsync();
		again.Dispose();
		again.Dispose(); // 重复 Dispose 安全，不多释放名额
		Assert.Equal(0, gate.ActiveCount);
		Assert.Throws<ArgumentOutOfRangeException>(() => new DownloadConcurrencyGate(0));
	}
}
