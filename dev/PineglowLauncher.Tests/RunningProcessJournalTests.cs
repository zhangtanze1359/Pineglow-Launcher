using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

public class RunningProcessJournalTests : IDisposable
{
	private readonly string _dir = Path.Combine(Path.GetTempPath(), "pineglow-running-" + Guid.NewGuid().ToString("N"));
	public RunningProcessJournalTests() { Directory.CreateDirectory(_dir); }
	public void Dispose() { try { Directory.Delete(_dir, true); } catch { } }
	private static readonly DateTimeOffset T0 = new(2026, 12, 25, 6, 0, 0, TimeSpan.Zero);

	[Fact]
	public void Register_ReplacesSamePidOrInstance_AndPersistsAbsoluteUtcStartTime()
	{
		var j = new RunningProcessJournal(_dir);
		j.Register(new RunningProcessEntry(101, T0, "inst-a"), T0);
		j.Register(new RunningProcessEntry(202, T0.AddMinutes(1), "inst-b"), T0);
		j.Register(new RunningProcessEntry(101, T0.AddMinutes(2), "inst-a"), T0); // 同 pid/同实例替换
		List<RunningProcessEntry> loaded = j.Load(out bool corrupt, out _);
		Assert.False(corrupt);
		Assert.Equal(2, loaded.Count);
		Assert.Equal(T0.AddMinutes(2), loaded.Single(e => e.InstanceId == "inst-a").StartTimeUtc);
		Assert.Contains("\"startTimeUtc\"", File.ReadAllText(j.StatePath));
		Assert.Contains("inst-b", File.ReadAllText(j.StatePath));
	}

	[Fact]
	public void Reconcile_OnlySamePidAndExactStartTimeAlive_PidReuseIsStale()
	{
		var j = new RunningProcessJournal(_dir);
		j.Register(new RunningProcessEntry(10, T0, "alive"), T0);
		j.Register(new RunningProcessEntry(11, T0, "reused-pid"), T0);
		j.Register(new RunningProcessEntry(12, T0, "exited"), T0);
		j.Register(new RunningProcessEntry(13, T0, "unknown-time"), T0);
		var probe = new Func<int, DateTimeOffset?>(pid => pid switch
		{
			10 => T0,                    // 同 pid 同启动时间 → alive
			11 => T0.AddMinutes(30),     // 同 pid 但启动时间不同 → 被复用 stale
			12 => null,                  // 进程不在 → stale
			13 => null,
			_ => null
		});
		RunningProcessReconcileResult res = j.Reconcile(probe);
		Assert.Equal(new[] { "alive" }, res.Alive.Select(e => e.InstanceId).ToArray());
		Assert.Equal(new[] { "reused-pid", "exited", "unknown-time" }, res.Stale.Select(e => e.InstanceId).ToArray());
		Assert.False(res.FileCorrupt);
		List<RunningProcessEntry> after = j.Load(out _, out _);
		Assert.Equal(new[] { "alive" }, after.Select(e => e.InstanceId).ToArray()); // 只写回 alive
	}

	[Fact]
	public void Reconcile_ZeroStartTimeNeverMatches_EvenIfPidExists()
	{
		var j = new RunningProcessJournal(_dir);
		j.Register(new RunningProcessEntry(55, DateTimeOffset.MinValue, "legacy-no-time"), T0);
		RunningProcessReconcileResult res = j.Reconcile(_ => DateTimeOffset.MinValue);
		Assert.Empty(res.Alive);
		Assert.Single(res.Stale);
		Assert.Empty(j.Load(out _, out _));
	}

	[Fact]
	public void CorruptJournal_IsBackedUpAsCorruptCopy_AndTreatedEmpty()
	{
		var j = new RunningProcessJournal(_dir);
		File.WriteAllText(j.StatePath, "{broken json");
		RunningProcessReconcileResult res = j.Reconcile(_ => T0);
		Assert.True(res.FileCorrupt);
		Assert.Contains("running.json.corrupt-", res.Note);
		Assert.Empty(res.Alive);
		string backup = Directory.GetFiles(_dir, "running.json.corrupt-*").Single();
		Assert.Equal("{broken json", File.ReadAllText(backup));
		Assert.True(File.Exists(j.StatePath)); // 已写回空登记
		Assert.Empty(j.Load(out bool corruptAfter, out _));
		Assert.False(corruptAfter);
		Assert.Throws<ArgumentOutOfRangeException>(() => j.Register(new RunningProcessEntry(0, T0, "x"), T0));
		Assert.Throws<ArgumentException>(() => j.Register(new RunningProcessEntry(1, T0, " "), T0));
	}
}
