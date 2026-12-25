using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

public class RuntimeRepairExecutorTests : IDisposable
{
	private readonly string _dir = Path.Combine(Path.GetTempPath(), "pineglow-repair-" + Guid.NewGuid().ToString("N"));
	public RuntimeRepairExecutorTests() { Directory.CreateDirectory(_dir); }
	public void Dispose() { try { Directory.Delete(_dir, true); } catch { } }
	private static string Sha(byte[] b) => Convert.ToHexString(SHA256.HashData(b)).ToLowerInvariant();
	private static RuntimeFileExpectation E(string p, byte[] b) => new(p, b.LongLength, Sha(b));

	[Fact]
	public async Task Repair_ReplacesOnlyMissingAndCorrupt_LeavesHealthyAndUserFilesUntouched()
	{
		byte[] goodA = { 1, 2, 3, 4 }, goodB = { 5, 6, 7 }, goodC = { 8, 9 };
		File.WriteAllBytes(Path.Combine(_dir, "libs-a.jar"), goodA);
		File.WriteAllBytes(Path.Combine(_dir, "corrupt.jar"), new byte[] { 99, 98 });
		byte[] user = { 42, 43, 44, 45 };
		Directory.CreateDirectory(Path.Combine(_dir, "saves"));
		File.WriteAllBytes(Path.Combine(_dir, "saves", "world.dat"), user);
		var expected = new[] { E("libs-a.jar", goodA), E("corrupt.jar", goodB), E("nested/missing.bin", goodC) };
		int calls = 0;
		RuntimeRepairResult res = await RuntimeRepairExecutor.RepairAsync(_dir, expected, (e, ct) =>
		{
			Interlocked.Increment(ref calls);
			return Task.FromResult<byte[]?>(e.RelativePath == "corrupt.jar" ? goodB : goodC);
		});
		Assert.Equal(new[] { "corrupt.jar", "nested/missing.bin" }, res.Repaired.OrderBy(x => x, StringComparer.Ordinal).ToArray());
		Assert.Equal(new[] { "libs-a.jar" }, res.Healthy.ToArray());
		Assert.Empty(res.Failed);
		Assert.Equal(2, calls); // 健康文件不触发 fetch
		Assert.Equal(goodA, File.ReadAllBytes(Path.Combine(_dir, "libs-a.jar")));
		Assert.Equal(goodB, File.ReadAllBytes(Path.Combine(_dir, "corrupt.jar")));
		Assert.Equal(goodC, File.ReadAllBytes(Path.Combine(_dir, "nested", "missing.bin")));
		Assert.Equal(user, File.ReadAllBytes(Path.Combine(_dir, "saves", "world.dat"))); // 清单外用户文件不动
		Assert.Empty(Directory.GetFiles(_dir, "*.pg-repair", SearchOption.AllDirectories));
	}

	[Fact]
	public async Task Repair_RejectsWrongSizeOrHash_NeverWritesBadBytes_AndKeepsOldCorruptFile()
	{
		byte[] good = { 1, 2, 3 };
		byte[] oldCorrupt = { 9, 9, 9 };
		File.WriteAllBytes(Path.Combine(_dir, "a.bin"), oldCorrupt);
		var expected = new[] { E("a.bin", good), E("b.bin", good), E("c.bin", good) };
		RuntimeRepairResult res = await RuntimeRepairExecutor.RepairAsync(_dir, expected, (e, ct) =>
		{
			if (e.RelativePath == "a.bin") return Task.FromResult<byte[]?>(new byte[] { 1, 2, 3, 4 }); // 大小不符
			if (e.RelativePath == "b.bin") return Task.FromResult<byte[]?>(new byte[] { 7, 8, 9 }); // 大小同哈希错
			return Task.FromResult<byte[]?>(null); // 未取到
		});
		Assert.Empty(res.Repaired);
		Assert.Equal(3, res.Failed.Count);
		Assert.Contains(res.Failed, f => f.RelativePath == "a.bin" && f.Reason.Contains("大小不符"));
		Assert.Contains(res.Failed, f => f.RelativePath == "b.bin" && f.Reason.Contains("SHA-256"));
		Assert.Contains(res.Failed, f => f.RelativePath == "c.bin" && f.Reason.Contains("未获取到"));
		Assert.Equal(oldCorrupt, File.ReadAllBytes(Path.Combine(_dir, "a.bin"))); // 失败不破坏原文件
		Assert.False(File.Exists(Path.Combine(_dir, "b.bin"))); // 坏数据不落位
		Assert.Empty(Directory.GetFiles(_dir, "*.pg-repair", SearchOption.AllDirectories));
	}

	[Fact]
	public async Task Repair_EmptyExpected_DoesNotCallFetch_AndCancellationStopsBeforeFetch()
	{
		int calls = 0;
		RuntimeRepairResult none = await RuntimeRepairExecutor.RepairAsync(_dir, null, (_, _) => { calls++; return Task.FromResult<byte[]?>(null); });
		Assert.False(none.GetType() == null);
		Assert.Equal(0, calls);
		Assert.Empty(Directory.GetFiles(_dir));
		using var cts = new CancellationTokenSource(); cts.Cancel();
		byte[] good = { 1 };
		await Assert.ThrowsAnyAsync<OperationCanceledException>(() => RuntimeRepairExecutor.RepairAsync(_dir, new[] { E("a.bin", good) }, (_, _) => { calls++; return Task.FromResult<byte[]?>(good); }, cts.Token));
		Assert.Equal(0, calls);
	}
}
