using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

public class InstanceTransactionTests : IDisposable
{
	private readonly string _root = Path.Combine(Path.GetTempPath(), "pineglow-txn-root-" + Guid.NewGuid().ToString("N"));
	private readonly string _snap = Path.Combine(Path.GetTempPath(), "pineglow-txn-snap-" + Guid.NewGuid().ToString("N"));
	public InstanceTransactionTests()
	{
		Directory.CreateDirectory(_root);
		File.WriteAllText(Path.Combine(_root, "a.txt"), "old-a", new UTF8Encoding(false));
		File.WriteAllText(Path.Combine(_root, "b.txt"), "old-b", new UTF8Encoding(false));
		Directory.CreateDirectory(Path.Combine(_root, "mods"));
		File.WriteAllText(Path.Combine(_root, "mods", "keep.jar"), "same", new UTF8Encoding(false));
	}
	public void Dispose() { try { Directory.Delete(_root, true); } catch { } try { Directory.Delete(_snap, true); } catch { } }

	private static Dictionary<string, byte[]> Utf8(params (string Path, string Text)[] entries) => entries.ToDictionary(e => e.Path, e => Encoding.UTF8.GetBytes(e.Text), StringComparer.Ordinal);
	private Dictionary<string, string> ReadAll() => Directory.EnumerateFiles(_root, "*", SearchOption.AllDirectories).ToDictionary(p => Path.GetRelativePath(_root, p).Replace('\\', '/'), p => File.ReadAllText(p, Encoding.UTF8), StringComparer.Ordinal);

	[Fact]
	public void Apply_AddsModifiesRemoves_CommitsAndKeepsVerifiedRecoveryPoint()
	{
		Dictionary<string, byte[]> desired = Utf8(("a.txt", "new-a"), ("new/c.txt", "new-c"), ("mods/keep.jar", "same"));
		InstanceTransactionResult res = InstanceTransaction.Apply(_root, desired, _snap, "snap-001");
		Assert.True(res.Committed);
		Assert.Equal(3, res.ChangedPaths.Count); // 没有写入 .staging / manifest
		Dictionary<string, string> state = ReadAll();
		Assert.Equal("new-a", state["a.txt"]);
		Assert.Equal("new-c", state["new/c.txt"]);
		Assert.Equal("same", state["mods/keep.jar"]);
		Assert.False(state.ContainsKey("b.txt"));
		Assert.Equal(3, state.Count);
		string snapDir = Path.Combine(_snap, "snap-001");
		Assert.True(InstanceTransaction.VerifySnapshot(snapDir, out string? err), err);
		Assert.Equal("old-a", File.ReadAllText(Path.Combine(snapDir, "a.txt")));
		Assert.Equal("old-b", File.ReadAllText(Path.Combine(snapDir, "b.txt")));
		Assert.Equal("same", File.ReadAllText(Path.Combine(snapDir, "mods", "keep.jar")));
		Assert.False(File.Exists(Path.Combine(snapDir, "new", "c.txt")));
		string manifest = File.ReadAllText(Path.Combine(snapDir, "manifest.json"));
		Assert.Contains("a.txt", manifest);
		Assert.Contains("b.txt", manifest);
	}

	[Fact]
	public void Apply_WriteFailureMidway_RollsBackAllTouchedFiles_AndKeepsRecoveryPointIntact()
	{
		Dictionary<string, byte[]> desired = Utf8(("a.txt", "new-a"), ("new/c.txt", "new-c"), ("mods/keep.jar", "same"));
		Dictionary<string, string> before = ReadAll();
		int steps = 0;
		InstanceTransactionException ex = Assert.Throws<InstanceTransactionException>(() => InstanceTransaction.Apply(_root, desired, _snap, "snap-002", path => { if (++steps == 2) throw new IOException("disk full at " + path); }));
		Assert.True(ex.RolledBack);
		Assert.Contains("snap-002", ex.Message);
		Assert.Equal(before.OrderBy(k => k.Key), ReadAll().OrderBy(k => k.Key)); // a 恢复旧内容；两个已写/已删步骤都回滚
		Assert.False(File.Exists(Path.Combine(_root, "new", "c.txt")));
		Assert.False(Directory.EnumerateFiles(_root, "*.pg-new", SearchOption.AllDirectories).Any());
		string snapDir = Path.Combine(_snap, "snap-002");
		Assert.True(InstanceTransaction.VerifySnapshot(snapDir, out string? err), err);
		Assert.Equal("old-a", File.ReadAllText(Path.Combine(snapDir, "a.txt"))); // 回滚用拷贝，恢复点未被搬空
		Assert.True(File.Exists(Path.Combine(snapDir, "b.txt")));
	}

	[Fact]
	public void Apply_FailureAfterDeletion_AlsoRollsBackDeletionAndAddedFiles()
	{
		Dictionary<string, byte[]> desired = Utf8(("a.txt", "new-a"), ("new/c.txt", "new-c"), ("mods/keep.jar", "same"));
		Dictionary<string, string> before = ReadAll();
		// 顺序：先写 Added/Modified（a 修改、c 新增），再删 b；在删除 b 后抛错 → b 必须从恢复点拷回
		InstanceTransactionException ex = Assert.Throws<InstanceTransactionException>(() => InstanceTransaction.Apply(_root, desired, _snap, "snap-003", path => { if (path == "b.txt") throw new IOException("locked saves"); }));
		Assert.True(ex.RolledBack);
		Dictionary<string, string> after = ReadAll();
		Assert.Equal("old-a", after["a.txt"]);
		Assert.Equal("old-b", after["b.txt"]);
		Assert.False(after.ContainsKey("new/c.txt"));
		Assert.Equal(before.OrderBy(k => k.Key), after.OrderBy(k => k.Key));
	}

	[Fact]
	public void Apply_NoChanges_IsNoopButStillLeavesVerifiedRecoveryPoint()
	{
		Dictionary<string, string> before = ReadAll();
		Dictionary<string, byte[]> desired = Utf8(("a.txt", "old-a"), ("b.txt", "old-b"), ("mods/keep.jar", "same"));
		InstanceTransactionResult res = InstanceTransaction.Apply(_root, desired, _snap, "snap-004");
		Assert.Equal(0, res.ChangedPaths.Count);
		Assert.Equal(3, res.Unchanged);
		Assert.Equal(before.OrderBy(k => k.Key), ReadAll().OrderBy(k => k.Key));
		Assert.True(InstanceTransaction.VerifySnapshot(Path.Combine(_snap, "snap-004"), out string? err), err);
	}

	[Fact]
	public void Apply_RejectsUnsafeInputsBeforeTouchingDisk()
	{
		Dictionary<string, string> before = ReadAll();
		Dictionary<string, byte[]> good = Utf8(("a.txt", "x"));
		Assert.Throws<ArgumentException>(() => InstanceTransaction.Apply(_root, good, Path.Combine(_root, "snaps"), "s"));
		Assert.Throws<ArgumentException>(() => InstanceTransaction.Apply(_root, Utf8(("../escape.txt", "x")), _snap, "s"));
		Assert.Throws<ArgumentException>(() => InstanceTransaction.Apply(_root, new Dictionary<string, byte[]> { ["a.txt"] = null! }, _snap, "s"));
		Assert.Throws<ArgumentException>(() => InstanceTransaction.Apply(_root, good, _snap, "bad/../id"));
		Directory.CreateDirectory(Path.Combine(_snap, "dup"));
		Assert.Throws<IOException>(() => InstanceTransaction.Apply(_root, good, _snap, "dup"));
		Assert.Equal(before.OrderBy(k => k.Key), ReadAll().OrderBy(k => k.Key));
	}

	[Fact]
	public void Restore_OneClickRollsBackToHistory_AndSavesPreRestoreRecoveryPoint()
	{
		Dictionary<string, byte[]> desired = Utf8(("a.txt", "new-a"), ("new/c.txt", "new-c"), ("mods/keep.jar", "same"));
		InstanceTransaction.Apply(_root, desired, _snap, "snap-010");
		InstanceTransactionResult restored = InstanceTransaction.Restore(Path.Combine(_snap, "snap-010"), _root, _snap, "pre-restore-1");
		Assert.True(restored.Committed);
		Dictionary<string, string> after = ReadAll();
		Assert.Equal("old-a", after["a.txt"]);
		Assert.Equal("old-b", after["b.txt"]);
		Assert.Equal("same", after["mods/keep.jar"]);
		Assert.False(after.ContainsKey("new/c.txt"));
		// 恢复动作本身也留了恢复点：保存的是恢复前的 new-a / new-c，可再次回到恢复前状态
		string saved = Path.Combine(_snap, "pre-restore-1");
		Assert.True(InstanceTransaction.VerifySnapshot(saved, out string? err), err);
		Assert.Equal("new-a", File.ReadAllText(Path.Combine(saved, "a.txt")));
		Assert.Equal("new-c", File.ReadAllText(Path.Combine(saved, "new", "c.txt")));
		Assert.False(File.Exists(Path.Combine(saved, "b.txt")));
		Assert.True(InstanceTransaction.VerifySnapshot(Path.Combine(_snap, "snap-010"), out _));
	}

	[Fact]
	public void Restore_RefusesTamperedSnapshot_BeforeTouchingInstance()
	{
		Dictionary<string, byte[]> desired = Utf8(("a.txt", "new-a"), ("b.txt", "old-b"), ("mods/keep.jar", "same"));
		InstanceTransaction.Apply(_root, desired, _snap, "snap-011");
		Dictionary<string, string> before = ReadAll();
		File.WriteAllText(Path.Combine(_snap, "snap-011", "a.txt"), "tampered");
		InvalidOperationException ex = Assert.Throws<InvalidOperationException>(() => InstanceTransaction.Restore(Path.Combine(_snap, "snap-011"), _root, _snap, "should-not-exist"));
		Assert.Contains("恢复点校验失败", ex.Message);
		Assert.Equal(before.OrderBy(k => k.Key), ReadAll().OrderBy(k => k.Key));
		Assert.False(Directory.Exists(Path.Combine(_snap, "should-not-exist")));
	}

	[Fact]
	public void Snapshots_ListVerifyTamper_PruneKeepsNewestAndProtected_CleansOrphanStaging()
	{
		Dictionary<string, byte[]> original = Utf8(("a.txt", "old-a"), ("b.txt", "old-b"), ("mods/keep.jar", "same"));
		Dictionary<string, byte[]> changed = Utf8(("a.txt", "new-a"), ("b.txt", "old-b"), ("mods/keep.jar", "same"));
		InstanceTransaction.Apply(_root, original, _snap, "snap-A");
		InstanceTransaction.Apply(_root, changed, _snap, "snap-B");
		InstanceTransaction.Apply(_root, original, _snap, "snap-C");
		Directory.CreateDirectory(Path.Combine(_snap, "orphan.staging"));
		File.WriteAllText(Path.Combine(_snap, "orphan.staging", "partial.txt"), "x");
		File.WriteAllText(Path.Combine(_snap, "snap-A", "a.txt"), "tampered");

		IReadOnlyList<InstanceTransaction.InstanceRecoveryPoint> list = InstanceTransaction.ListSnapshots(_snap);
		Assert.Equal(3, list.Count);
		Assert.DoesNotContain(list, p => p.SnapshotId == "orphan.staging");
		Assert.Equal("snap-C", list[0].SnapshotId);
		Assert.True(list[0].Valid);
		Assert.Equal(3, list[0].FileCount);
		Assert.True(list[0].TotalBytes > 0);
		InstanceTransaction.InstanceRecoveryPoint bad = list.Single(p => p.SnapshotId == "snap-A");
		Assert.False(bad.Valid);
		Assert.NotNull(bad.Error);

		IReadOnlyList<string> removed = InstanceTransaction.PruneSnapshots(_snap, keepNewest: 1, protectedIds: new[] { "snap-B" });
		Assert.Contains("snap-A", removed); // 最旧且未保护
		Assert.Contains("orphan.staging", removed); // 遗留半截 staging 清理
		Assert.False(Directory.Exists(Path.Combine(_snap, "snap-A")));
		Assert.True(Directory.Exists(Path.Combine(_snap, "snap-B"))); // 受保护
		Assert.True(Directory.Exists(Path.Combine(_snap, "snap-C"))); // 最新
		Assert.Throws<ArgumentOutOfRangeException>(() => InstanceTransaction.PruneSnapshots(_snap, -1));
	}

	[Fact]
	public void ScanAndCleanupLeftovers_FindsOrphanTempFilesAndStaging_WithoutTouchingNormalFiles()
	{
		File.WriteAllText(Path.Combine(_root, "a.txt.pg-new"), "orphan");
		File.WriteAllText(Path.Combine(_root, "mods", "keep.jar.pg-new"), "orphan2");
		Directory.CreateDirectory(Path.Combine(_snap, "crash.staging"));
		File.WriteAllText(Path.Combine(_snap, "crash.staging", "x.txt"), "partial");
		Dictionary<string, string> before = ReadAll();
		Dictionary<string, string> normalBefore = before.Where(kv => !kv.Key.EndsWith(".pg-new", StringComparison.Ordinal)).ToDictionary(kv => kv.Key, kv => kv.Value);

		InstanceTransaction.InstanceLeftovers found = InstanceTransaction.ScanLeftovers(_root, _snap);
		Assert.Equal(new[] { "a.txt.pg-new", "mods/keep.jar.pg-new" }, found.TempFiles.ToArray());
		Assert.Equal(new[] { "crash.staging" }, found.StagingDirectories.ToArray());
		Assert.True(File.Exists(Path.Combine(_snap, "crash.staging", "x.txt"))); // 扫描只读不删

		IReadOnlyList<string> removed = InstanceTransaction.CleanupTempFiles(_root);
		Assert.Equal(2, removed.Count);
		Assert.Empty(InstanceTransaction.ScanLeftovers(_root, _snap).TempFiles);
		Dictionary<string, string> normalAfter = ReadAll().Where(kv => !kv.Key.EndsWith(".pg-new", StringComparison.Ordinal)).ToDictionary(kv => kv.Key, kv => kv.Value);
		Assert.Equal(normalBefore.OrderBy(k => k.Key), normalAfter.OrderBy(k => k.Key)); // 正常文件一个字节都没动
		Assert.True(Directory.Exists(Path.Combine(_snap, "crash.staging"))); // 清理临时文件不越界动恢复点目录
	}
}
