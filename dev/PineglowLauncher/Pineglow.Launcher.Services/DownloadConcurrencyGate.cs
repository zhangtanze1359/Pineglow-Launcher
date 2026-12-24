using System;
using System.Threading;
using System.Threading.Tasks;

namespace Pineglow.Launcher.Services;

/// <summary>
/// W2-2 第三阶段：进程内统一下载并发闸门（信号量）。所有真实下载调用应在开始前 EnterAsync、完成/失败/取消后释放，
/// 使并发上限是唯一事实源；不伪装“正在运行”的排队状态（等待者的 Task 尚未完成）。
/// </summary>
public sealed class DownloadConcurrencyGate : IDisposable
{
	private readonly SemaphoreSlim _semaphore;

	public int MaxConcurrency { get; }
	public int ActiveCount => MaxConcurrency - _semaphore.CurrentCount;

	public DownloadConcurrencyGate(int maxConcurrency)
	{
		if (maxConcurrency < 1) throw new ArgumentOutOfRangeException(nameof(maxConcurrency), "并发上限至少为 1");
		MaxConcurrency = maxConcurrency;
		_semaphore = new SemaphoreSlim(maxConcurrency, maxConcurrency);
	}

	/// <summary>等待一个下载名额；取消时抛 OperationCanceledException 且不占用名额。</summary>
	public async Task<IDisposable> EnterAsync(CancellationToken ct = default)
	{
		await _semaphore.WaitAsync(ct).ConfigureAwait(false);
		return new Lease(_semaphore);
	}

	private sealed class Lease(SemaphoreSlim semaphore) : IDisposable
	{
		private int _released;
		public void Dispose()
		{
			if (Interlocked.Exchange(ref _released, 1) == 0) semaphore.Release();
		}
	}

	/// <summary>在闸门保护下执行一个下载操作；无论成功、异常或取消都会释放名额。</summary>
	public async Task<T> RunAsync<T>(Func<CancellationToken, Task<T>> action, CancellationToken ct = default)
	{
		if (action == null) throw new ArgumentNullException(nameof(action));
		using IDisposable lease = await EnterAsync(ct).ConfigureAwait(false);
		return await action(ct).ConfigureAwait(false);
	}

	public void Dispose() => _semaphore.Dispose();
}
