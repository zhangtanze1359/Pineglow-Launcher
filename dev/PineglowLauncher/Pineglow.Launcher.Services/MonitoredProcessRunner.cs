using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;

namespace Pineglow.Launcher.Services;

public sealed record MonitoredLaunchResult(Process Process, int Pid, DateTimeOffset StartTimeUtc);

/// <summary>
/// W2-4 第七阶段：真实子进程启动执行器（ProcessStartInfo.ArgumentList 逐参、无 shell 拼接）。
/// 以 LaunchPipeline 记录 process 步骤结果；启动成功后把真实 pid+启动时间登记到 RunningProcessJournal，失败则步骤标 PG-LAUNCH-PROCESS；
/// 调用方负责进程生命周期与退出后 Reconcile。仍未替换现有启动服务，但已是可复用的真实执行原语。
/// </summary>
public static class MonitoredProcessRunner
{
	public const string ProcessStepId = "process";
	public const string LaunchErrorCode = "PG-LAUNCH-PROCESS";

	public static Task<MonitoredLaunchResult> StartAsync(LaunchPipeline pipeline, RunningProcessJournal journal, string command, IReadOnlyList<string> arguments, string workingDirectory, DateTimeOffset now, CancellationToken ct = default)
	{
		if (pipeline == null) throw new ArgumentNullException(nameof(pipeline));
		if (journal == null) throw new ArgumentNullException(nameof(journal));
		if (string.IsNullOrWhiteSpace(command)) throw new ArgumentException("启动命令不能为空", nameof(command));
		if (string.IsNullOrWhiteSpace(workingDirectory) || !Directory.Exists(workingDirectory)) throw new DirectoryNotFoundException("工作目录不存在：" + workingDirectory);
		ct.ThrowIfCancellationRequested();
		LaunchPipelineSnapshot snap = pipeline.Snapshot();
		LaunchStepState process = Find(snap, ProcessStepId);
		if (process.Status == LaunchStepStatus.Pending)
		{
			if (snap.Steps.TakeWhile(s => s.Id != ProcessStepId).Any(s => s.Status != LaunchStepStatus.Succeeded)) throw new InvalidOperationException("前序启动步骤尚未全部成功");
			pipeline.BeginStep(ProcessStepId, now);
		}
		else if (process.Status != LaunchStepStatus.Running) throw new InvalidOperationException("process 步骤不可启动（当前 " + process.Status + "）");

		var psi = new ProcessStartInfo
		{
			FileName = command,
			WorkingDirectory = Path.GetFullPath(workingDirectory),
			UseShellExecute = false,
			CreateNoWindow = true,
			RedirectStandardOutput = true,
			RedirectStandardError = true,
		};
		foreach (string arg in arguments ?? Array.Empty<string>()) psi.ArgumentList.Add(arg ?? string.Empty); // 逐参传递，不经 shell 解释
		Process? p = null;
		try
		{
			ct.ThrowIfCancellationRequested();
			p = Process.Start(psi) ?? throw new InvalidOperationException("进程未能启动");
			DateTimeOffset startUtc = new(p.StartTime.ToUniversalTime(), TimeSpan.Zero);
			journal.Register(new RunningProcessEntry(p.Id, startUtc, pipeline.InstanceId), now);
			pipeline.CompleteStep(ProcessStepId, now);
			return Task.FromResult(new MonitoredLaunchResult(p, p.Id, startUtc));
		}
		catch (Exception ex) when (ex is not OperationCanceledException)
		{
			try { if (p != null && !p.HasExited) p.Kill(entireProcessTree: true); } catch { }
			try { p?.Dispose(); } catch { }
			if (pipeline.Snapshot().Steps.ExistsRunning(ProcessStepId)) pipeline.FailStep(ProcessStepId, LaunchErrorCode, ex.Message, now);
			throw new InvalidOperationException(LaunchErrorCode + " 启动进程失败：" + ex.Message, ex);
		}
	}

	private static LaunchStepState Find(LaunchPipelineSnapshot snap, string id)
	{
		foreach (LaunchStepState s in snap.Steps) if (s.Id == id) return s;
		throw new InvalidOperationException("LaunchPipeline 缺少步骤：" + id);
	}
}

internal static class LaunchPipelineSnapshotExtensions
{
	public static bool ExistsRunning(this IReadOnlyList<LaunchStepState> steps, string id)
	{
		foreach (LaunchStepState s in steps) if (s.Id == id && s.Status == LaunchStepStatus.Running) return true;
		return false;
	}
}
