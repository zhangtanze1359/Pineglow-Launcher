using System;
using System.Collections.Generic;
using System.Linq;

namespace Pineglow.Launcher.Services;

public enum LaunchStepStatus { Pending, Running, Succeeded, Failed, Skipped }

public sealed record LaunchStepState(string Id, string Label, LaunchStepStatus Status, string? ErrorCode, string? Message, DateTimeOffset? StartedAt, DateTimeOffset? FinishedAt);

public sealed record LaunchPipelineSnapshot(string InstanceId, string Phase, string? FailedStepId, string? ErrorCode, IReadOnlyList<LaunchStepState> Steps);

/// <summary>
/// W2-4 第一阶段纯状态机：把「启动」拆成可观测步骤（预检 → Java → 资源/参数 → 进程启动），
/// 每步可定位失败步骤与错误码、后续步骤标 Skipped；仅内存状态/调用方传时间，不启动真实进程、不读写磁盘。
/// </summary>
public sealed class LaunchPipeline
{
	public static readonly string[] DefaultSteps = { "preflight", "java", "assets", "args", "process" };
	private readonly List<LaunchStepState> _steps;
	private readonly string _instanceId;
	public string InstanceId => _instanceId;
	public string Phase { get; private set; } = "idle";

	public LaunchPipeline(string instanceId, IEnumerable<string>? stepIds = null)
	{
		_instanceId = string.IsNullOrWhiteSpace(instanceId) ? throw new ArgumentException("instanceId 不能为空", nameof(instanceId)) : instanceId;
		var ids = (stepIds ?? DefaultSteps).Select(s => (s ?? string.Empty).Trim()).ToList();
		if (ids.Count == 0 || ids.Any(string.IsNullOrEmpty) || ids.Distinct(StringComparer.Ordinal).Count() != ids.Count) throw new ArgumentException("启动步骤不能为空或重复");
		_steps = ids.Select(id => new LaunchStepState(id, LabelOf(id), LaunchStepStatus.Pending, null, null, null, null)).ToList();
	}

	private static string LabelOf(string id) => id switch
	{
		"preflight" => "启动前检查",
		"java" => "定位 Java 运行时",
		"assets" => "校验/补齐运行资源",
		"args" => "构建启动参数",
		"process" => "启动游戏进程",
		_ => id
	};

	public void Start(DateTimeOffset now)
	{
		if (Phase != "idle") throw new InvalidOperationException("流水线只能启动一次；重新启动请新建实例");
		Phase = "running";
		Set(_steps[0].Id, LaunchStepStatus.Running, null, null, now, null, first: true);
	}

	public void BeginStep(string id, DateTimeOffset now)
	{
		if (Phase != "running") throw new InvalidOperationException("流水线未在运行或已结束");
		LaunchStepState step = Find(id);
		if (step.Status != LaunchStepStatus.Pending) throw new InvalidOperationException("步骤不是待执行状态：" + id);
		int index = _steps.IndexOf(step);
		if (_steps.Take(index).Any(s => s.Status != LaunchStepStatus.Succeeded)) throw new InvalidOperationException("前序步骤尚未全部成功");
		// 进入下一步时上一步必须已成功；当前 running 只允许首步 preflight 由 Start 置位
		if (_steps.Any(s => s.Status == LaunchStepStatus.Running)) throw new InvalidOperationException("已有步骤正在运行：" + _steps.First(s => s.Status == LaunchStepStatus.Running).Id);
		Set(id, LaunchStepStatus.Running, null, null, now, null);
	}

	public void CompleteStep(string id, DateTimeOffset now)
	{
		LaunchStepState step = Find(id);
		if (step.Status != LaunchStepStatus.Running) throw new InvalidOperationException("只有运行中的步骤可完成：" + id);
		Set(id, LaunchStepStatus.Succeeded, null, null, step.StartedAt, now);
	}

	public void FailStep(string id, string errorCode, string? message, DateTimeOffset now)
	{
		if (string.IsNullOrWhiteSpace(errorCode)) throw new ArgumentException("失败步骤必须给 errorCode", nameof(errorCode));
		LaunchStepState step = Find(id);
		if (step.Status != LaunchStepStatus.Running && step.Status != LaunchStepStatus.Pending) throw new InvalidOperationException("只能让运行中/待执行步骤失败：" + id);
		Set(id, LaunchStepStatus.Failed, errorCode.Trim(), message, step.StartedAt ?? now, now);
		int index = _steps.IndexOf(step);
		for (int i = index + 1; i < _steps.Count; i++)
		{
			if (_steps[i].Status == LaunchStepStatus.Pending) _steps[i] = _steps[i] with { Status = LaunchStepStatus.Skipped, Message = "前序步骤失败，未执行" };
		}
		Phase = "failed";
	}

	public bool Succeeded => Phase == "running" && _steps.All(s => s.Status == LaunchStepStatus.Succeeded);
	public string? FailedStepId => _steps.FirstOrDefault(s => s.Status == LaunchStepStatus.Failed)?.Id;
	public string? ErrorCode => _steps.FirstOrDefault(s => s.Status == LaunchStepStatus.Failed)?.ErrorCode;

	public LaunchPipelineSnapshot Snapshot() => new(_instanceId, Succeeded ? "succeeded" : Phase, FailedStepId, ErrorCode, _steps.ToList());

	private LaunchStepState Find(string id) => _steps.FirstOrDefault(s => s.Id == id) ?? throw new ArgumentException("未知步骤：" + id, nameof(id));

	private void Set(string id, LaunchStepStatus status, string? errorCode, string? message, DateTimeOffset? startedAt, DateTimeOffset? finishedAt, bool first = false)
	{
		int i = _steps.FindIndex(s => s.Id == id);
		if (i < 0) throw new ArgumentException("未知步骤：" + id);
		_steps[i] = _steps[i] with { Status = status, ErrorCode = errorCode, Message = message, StartedAt = startedAt ?? _steps[i].StartedAt, FinishedAt = finishedAt };
	}
}
