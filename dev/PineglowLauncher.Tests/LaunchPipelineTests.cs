using System;
using System.Linq;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

public class LaunchPipelineTests
{
	private static readonly DateTimeOffset T0 = new(2026, 12, 25, 6, 0, 0, TimeSpan.Zero);

	[Fact]
	public void HappyPath_StepsSucceedInOrder_AndSnapshotReportsSucceeded()
	{
		var p = new LaunchPipeline("inst-1");
		p.Start(T0);
		Assert.Equal("running", p.Phase);
		Assert.Equal("preflight", p.Snapshot().Steps.Single(s => s.Status == LaunchStepStatus.Running).Id);
		foreach (string id in LaunchPipeline.DefaultSteps)
		{
			if (id != "preflight") p.BeginStep(id, T0.AddSeconds(1));
			p.CompleteStep(id, T0.AddSeconds(2));
		}
		LaunchPipelineSnapshot snap = p.Snapshot();
		Assert.True(p.Succeeded);
		Assert.Equal("succeeded", snap.Phase);
		Assert.Null(snap.FailedStepId);
		Assert.All(snap.Steps, s => Assert.Equal(LaunchStepStatus.Succeeded, s.Status));
		Assert.Equal(T0.AddSeconds(2), snap.Steps.Last().FinishedAt);
		Assert.Equal("启动前检查", snap.Steps[0].Label);
	}

	[Fact]
	public void FailureAtStep_RecordsErrorCode_LocatesFailedStep_AndSkipsRest()
	{
		var p = new LaunchPipeline("inst-2");
		p.Start(T0); p.CompleteStep("preflight", T0.AddMilliseconds(5)); p.BeginStep("java", T0.AddMilliseconds(6));
		p.FailStep("java", "PG-JAVA-001", "未找到可用 Java", T0.AddMilliseconds(10));
		LaunchPipelineSnapshot snap = p.Snapshot();
		Assert.Equal("failed", p.Phase);
		Assert.Equal("failed", snap.Phase);
		Assert.Equal("java", snap.FailedStepId);
		Assert.Equal("PG-JAVA-001", snap.ErrorCode);
		Assert.Equal(new[] { LaunchStepStatus.Succeeded, LaunchStepStatus.Failed, LaunchStepStatus.Skipped, LaunchStepStatus.Skipped, LaunchStepStatus.Skipped }, snap.Steps.Select(s => s.Status).ToArray());
		Assert.Equal("未找到可用 Java", snap.Steps[1].Message);
		Assert.True(snap.Steps.Skip(2).All(s => s.ErrorCode == null));
		Assert.Throws<InvalidOperationException>(() => p.BeginStep("assets", T0.AddSeconds(1)));
		Assert.False(p.Succeeded);
	}

	[Fact]
	public void OutOfOrderOrInvalidTransitions_AreRejected()
	{
		var p = new LaunchPipeline("inst-3");
		Assert.Throws<InvalidOperationException>(() => p.CompleteStep("preflight", T0));
		p.Start(T0);
		Assert.Throws<InvalidOperationException>(() => p.Start(T0));
		Assert.Throws<InvalidOperationException>(() => p.BeginStep("java", T0));
		Assert.Throws<InvalidOperationException>(() => p.CompleteStep("java", T0));
		p.CompleteStep("preflight", T0.AddSeconds(1));
		p.BeginStep("java", T0.AddSeconds(2));
		Assert.Throws<InvalidOperationException>(() => p.CompleteStep("preflight", T0.AddSeconds(3)));
		Assert.Throws<ArgumentException>(() => p.FailStep("java", " ", "x", T0));
		Assert.Throws<ArgumentException>(() => p.BeginStep("no-such-step", T0));
		Assert.Throws<InvalidOperationException>(() => p.FailStep("preflight", "E", "already succeeded", T0));
	}

	[Fact]
	public void PendingStep_HasNoTimestamps_AndFailureAllowsFailFromPending()
	{
		var p = new LaunchPipeline("inst-4", new[] { "a", "b" });
		LaunchStepState pending = p.Snapshot().Steps[0];
		Assert.Equal(LaunchStepStatus.Pending, pending.Status);
		Assert.Null(pending.StartedAt);
		p.Start(T0);
		p.FailStep("a", "E-A", null, T0.AddSeconds(1));
		Assert.Equal("E-A", p.ErrorCode);
		Assert.Equal("failed", p.Phase);
		Assert.Equal(T0, p.Snapshot().Steps[0].StartedAt); // 首步由 Start 置为 running，失败保留原开始时间
		Assert.Equal(LaunchStepStatus.Skipped, p.Snapshot().Steps[1].Status);
	}

	[Fact]
	public void Constructor_RejectsEmptyDuplicateOrBlankSteps()
	{
		Assert.Throws<ArgumentException>(() => new LaunchPipeline(""));
		Assert.Throws<ArgumentException>(() => new LaunchPipeline("i", Array.Empty<string>()));
		Assert.Throws<ArgumentException>(() => new LaunchPipeline("i", new[] { "a", "a" }));
		Assert.Throws<ArgumentException>(() => new LaunchPipeline("i", new[] { "a", " " }));
		Assert.Equal("a", new LaunchPipeline("i", new[] { "a" }).Snapshot().Steps.Single().Label);
	}
}
