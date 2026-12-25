using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>R3 / W2-1：统一持久 Job 中心——字段契约、生命周期、协作式取消/暂停、重启中断标记、损坏恢复。</summary>
public class JobCenterTests
{
	private sealed class TempDir : IDisposable
	{
		public string Path { get; } = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "pineglow-jobs-" + Guid.NewGuid().ToString("N"));
		public TempDir() { Directory.CreateDirectory(Path); }
		public void Dispose() { try { Directory.Delete(Path, recursive: true); } catch { } }
	}

	[Fact]
	public void Create_PersistsContractFieldsInCamelCase_AndReloadMarksUnfinishedAsInterrupted()
	{
		using var dir = new TempDir();
		var center = new JobCenter(dir.Path);
		Assert.True(JobTypes.Known.Count >= 8);
		foreach (string type in JobTypes.Known)
		{
			JobRecord created = center.Create(type, "subject-" + type, "对象 " + type, logsRef: "logs/" + type + ".log", cancellable: true, pausable: false);
			Assert.StartsWith("job-", created.Id);
			Assert.Equal(JobPhase.Queued, created.Phase);
			Assert.Null(created.Progress); // 未知进度不冒充 0
			Assert.Equal("logs/" + type + ".log", created.LogsRef);
		}
		Assert.Throws<ArgumentException>(() => center.Create("not-a-real-type", "x", "x"));
		JobRecord target = center.Snapshot().Jobs.Single(j => j.Type == JobTypes.Install);

		// 磁盘 JSON 字段名契约（camelCase，与 UI/API 共用）
		string json = File.ReadAllText(center.StatePath, Encoding.UTF8);
		using JsonDocument doc = JsonDocument.Parse(json);
		JsonElement root = doc.RootElement;
		Assert.Equal(JobCenter.SchemaVersion, root.GetProperty("schemaVersion").GetInt32());
		JsonElement saved = root.GetProperty("jobs").EnumerateArray().Single(j => j.GetProperty("id").GetString() == target.Id);
		foreach (string field in new[] { "id", "type", "subjectId", "subjectName", "phase", "progress", "bytes", "speed", "eta", "cancellable", "paused", "errorCode", "logsRef" })
		{
			Assert.True(saved.TryGetProperty(field, out _), "jobs.json 缺少字段 " + field);
		}
		Assert.Equal("queued", saved.GetProperty("phase").GetString());
		Assert.Equal("logs/install.log", saved.GetProperty("logsRef").GetString());
		Assert.Equal(JsonValueKind.Null, saved.GetProperty("progress").ValueKind);

		// 新进程加载：所有未完成（queued）→ interrupted + JOB-INTERRUPTED，不延续假进度
		var reopened = new JobCenter(dir.Path);
		Assert.Equal(JobTypes.Known.Count, reopened.RecoveredInterrupted);
		Assert.All(reopened.Snapshot().Jobs, j =>
		{
			Assert.Equal(JobPhase.Interrupted, j.Phase);
			Assert.Equal(JobCenter.ErrorInterrupted, j.ErrorCode);
			Assert.False(j.Cancellable);
			Assert.NotNull(j.FinishedAt);
		});
		// 再次重启不会重复计数（已是终态）
		var again = new JobCenter(dir.Path);
		Assert.Equal(0, again.RecoveredInterrupted);
	}

	[Fact]
	public void Lifecycle_RunningProgressCompleteFail_ClampsAndKeepsTerminalImmutable()
	{
		using var dir = new TempDir();
		var center = new JobCenter(dir.Path);
		JobRecord job = center.Create(JobTypes.Install, "inst-1", "Fabric 优化包", "logs/install.log");

		JobRecord? running = center.MarkRunning(job.Id);
		Assert.Equal(JobPhase.Running, running!.Phase);
		Assert.NotNull(running.StartedAt);

		JobRecord? half = center.ReportProgress(job.Id, progress: 0.45, bytes: 135_000_000, totalBytes: 300_000_000, speed: 4_000_000, eta: 41.25, message: "下载中");
		Assert.Equal(0.45, half!.Progress);
		Assert.Equal(135_000_000, half.Bytes);
		Assert.Equal(300_000_000, half.TotalBytes);
		Assert.Equal(4_000_000, half.Speed);
		Assert.Equal(41.25, half.Eta);
		Assert.Equal("下载中", half.Message);

		Assert.Equal(1.0, center.ReportProgress(job.Id, progress: 2.5)!.Progress); // 上夹取
		Assert.Equal(0.0, center.ReportProgress(job.Id, progress: -1)!.Progress); // 下夹取

		JobRecord? done = center.Complete(job.Id);
		Assert.Equal(JobPhase.Succeeded, done!.Phase);
		Assert.Equal(1.0, done.Progress);
		Assert.False(done.Cancellable);
		Assert.NotNull(done.FinishedAt);
		// 终态不可再被更新/失败覆盖
		Assert.Equal(JobPhase.Succeeded, center.Fail(job.Id, "LATE-FAIL")!.Phase);
		Assert.Equal(JobPhase.Succeeded, center.ReportProgress(job.Id, progress: 0.1)!.Phase);

		JobRecord failing = center.Create(JobTypes.Update, "", "启动器更新");
		center.MarkRunning(failing.Id);
		JobRecord? failed = center.Fail(failing.Id, "UPD-SIG-006");
		Assert.Equal(JobPhase.Failed, failed!.Phase);
		Assert.Equal("UPD-SIG-006", failed.ErrorCode);
		Assert.False(failed.Cancellable);
		Assert.Equal(JobPhase.Failed, center.Fail(failing.Id, "OTHER")!.Phase);
		Assert.Throws<ArgumentException>(() => center.Fail(center.Create(JobTypes.Verify, "i", "n").Id, "  "));
		Assert.Null(center.Get("missing-id"));
	}

	[Fact]
	public void Cancel_IsCooperative_QueuedCancelsImmediately_NonCancellableRejected()
	{
		using var dir = new TempDir();
		var center = new JobCenter(dir.Path);
		JobRecord queued = center.Create(JobTypes.Import, "import-1", "整合包");
		Assert.True(center.RequestCancel(queued.Id, out JobRecord? cancelled, out string? err));
		Assert.Null(err);
		Assert.Equal(JobPhase.Cancelled, cancelled!.Phase);
		Assert.False(cancelled.CancelRequested);
		Assert.False(cancelled.Cancellable);
		Assert.NotNull(cancelled.FinishedAt);
		// 已取消任务再次取消失败，明确错误码
		Assert.False(center.RequestCancel(queued.Id, out _, out string? again));
		Assert.Equal("JOB-ALREADY-FINISHED", again);

		JobRecord running = center.Create(JobTypes.Backup, "inst-1", "存档备份");
		center.MarkRunning(running.Id);
		Assert.True(center.RequestCancel(running.Id, out JobRecord? requested, out _));
		Assert.Equal(JobPhase.Running, requested!.Phase); // 只请求，不假装已停
		Assert.True(requested.CancelRequested);
		Assert.Equal(JobPhase.Cancelled, center.MarkCancelled(running.Id)!.Phase);

		// 不可取消阶段（例如更新写入/替换）：拒绝且不置任何取消标记
		JobRecord locked = center.Create(JobTypes.Update, "", "写入替换阶段", cancellable: false);
		center.MarkRunning(locked.Id);
		Assert.False(center.RequestCancel(locked.Id, out JobRecord? rejected, out string? notCancellable));
		Assert.Equal(JobCenter.ErrorNotCancellable, notCancellable);
		Assert.Equal(JobPhase.Running, rejected!.Phase);
		Assert.False(rejected.CancelRequested);
		Assert.Equal(JobPhase.Running, center.Get(locked.Id)!.Phase);

		Assert.False(center.RequestCancel("no-such-job", out _, out string? missing));
		Assert.Equal(JobCenter.ErrorNotFound, missing);
	}

	[Fact]
	public void Pause_OnlyForPausableJobs_NoFakePauseOrResume()
	{
		using var dir = new TempDir();
		var center = new JobCenter(dir.Path);
		JobRecord pausable = center.Create(JobTypes.Install, "i1", "可暂停安装", pausable: true);
		center.MarkRunning(pausable.Id);

		Assert.False(center.SetPaused(pausable.Id, paused: false, out _, out string? notPausedYet));
		Assert.Equal(JobCenter.ErrorNotPausable, notPausedYet);

		Assert.True(center.SetPaused(pausable.Id, true, out JobRecord? paused, out _));
		Assert.Equal(JobPhase.Paused, paused!.Phase);
		Assert.True(paused.Paused);
		Assert.Equal(1, center.Revision > 0 ? 1 : 0);
		Assert.True(center.SetPaused(pausable.Id, false, out JobRecord? resumed, out _));
		Assert.Equal(JobPhase.Running, resumed!.Phase);
		Assert.False(resumed.Paused);

		JobRecord rigid = center.Create(JobTypes.Update, "", "不可暂停更新", pausable: false);
		center.MarkRunning(rigid.Id);
		Assert.False(center.SetPaused(rigid.Id, true, out JobRecord? rejected, out string? notPausable));
		Assert.Equal(JobCenter.ErrorNotPausable, notPausable);
		Assert.Equal(JobPhase.Running, rejected!.Phase);
		Assert.False(rejected.Paused);
		Assert.Equal(JobPhase.Running, center.Get(rigid.Id)!.Phase);
		Assert.False(center.SetPaused("missing", true, out _, out string? missingErr));
		Assert.Equal(JobCenter.ErrorNotFound, missingErr);
	}

	[Fact]
	public void Restart_MarksRunningAndPausedInterrupted_KeepsTerminalStatesUnchanged()
	{
		using var dir = new TempDir();
		var center = new JobCenter(dir.Path);
		JobRecord ok = center.Create(JobTypes.Export, "i1", "导出");
		center.Complete(ok.Id);
		JobRecord bad = center.Create(JobTypes.Verify, "i1", "校验");
		center.Fail(bad.Id, "CHECKSUM-MISMATCH");
		JobRecord running = center.Create(JobTypes.Repair, "i1", "修复");
		center.MarkRunning(running.Id);
		JobRecord paused = center.Create(JobTypes.Install, "i2", "安装2", pausable: true);
		center.MarkRunning(paused.Id);
		center.SetPaused(paused.Id, true, out _, out _);

		var reopened = new JobCenter(dir.Path);
		Assert.Equal(2, reopened.RecoveredInterrupted);
		Assert.Equal(JobPhase.Succeeded, reopened.Get(ok.Id)!.Phase);
		Assert.Equal(JobPhase.Failed, reopened.Get(bad.Id)!.Phase);
		Assert.Equal("CHECKSUM-MISMATCH", reopened.Get(bad.Id)!.ErrorCode);
		foreach (string id in new[] { running.Id, paused.Id })
		{
			JobRecord j = reopened.Get(id)!;
			Assert.Equal(JobPhase.Interrupted, j.Phase);
			Assert.Equal(JobCenter.ErrorInterrupted, j.ErrorCode);
			Assert.False(j.Paused);
			Assert.False(j.Cancellable);
			Assert.NotNull(j.FinishedAt);
		}
	}

	[Fact]
	public void CorruptStateFile_IsPreservedAsCorruptCopy_AndRecoversEmptyWithoutLosingEvidence()
	{
		using var dir = new TempDir();
		string statePath = Path.Combine(dir.Path, "jobs.json");
		File.WriteAllText(statePath, "{ this is not valid json", Encoding.UTF8);
		var center = new JobCenter(dir.Path);
		Assert.Empty(center.Snapshot().Jobs);
		Assert.NotNull(center.RecoveryNote);
		Assert.Contains("jobs.json.corrupt-", center.RecoveryNote);
		string[] corruptCopies = Directory.GetFiles(dir.Path, "jobs.json.corrupt-*");
		Assert.Single(corruptCopies);
		Assert.Equal("{ this is not valid json", File.ReadAllText(corruptCopies[0], Encoding.UTF8));
		// 仍可继续登记并正常持久化
		JobRecord job = center.Create(JobTypes.Backup, "i1", "备份");
		Assert.NotNull(center.Get(job.Id));
		Assert.True(File.Exists(statePath));
		using JsonDocument doc = JsonDocument.Parse(File.ReadAllText(statePath, Encoding.UTF8));
		Assert.Single(doc.RootElement.GetProperty("jobs").EnumerateArray());
	}

	[Fact]
	public void Retention_KeepsActiveJobsAndCapsTerminalHistory()
	{
		using var dir = new TempDir();
		var center = new JobCenter(dir.Path);
		JobRecord active = center.Create(JobTypes.Install, "keep", "必须保留的活动任务", pausable: true);
		center.MarkRunning(active.Id);
		for (int i = 0; i < JobCenter.MaxRetainedJobs + 5; i++)
		{
			JobRecord done = center.Create(JobTypes.Verify, "i" + i, "校验" + i);
			center.Complete(done.Id);
		}
		JobSnapshot snap = center.Snapshot();
		Assert.True(snap.Jobs.Count <= JobCenter.MaxRetainedJobs);
		Assert.Contains(snap.Jobs, j => j.Id == active.Id);
		Assert.Equal(JobPhase.Running, snap.Jobs.Single(j => j.Id == active.Id).Phase);
	}

	[Fact]
	public void Projection_MapsLegacyStatusesToUnifiedJobs_WithoutFakeControlOrFakeProgress()
	{
		DateTimeOffset now = new DateTimeOffset(2026, 12, 25, 4, 0, 0, TimeSpan.Zero);
		DateTimeOffset started = now.AddSeconds(-10);
		var downloads = new[]
		{
			new DownloadTaskEntry { Id = "dl-1", VersionId = "1.21.6", Status = "downloading", Progress = 0.5, StartedAt = started, DownloadedBytes = 150, TotalBytes = 300, BytesPerSecond = 30 },
			new DownloadTaskEntry { Id = "dl-q", VersionId = "1.21.5", Status = "queued", Progress = 0, StartedAt = started },
			new DownloadTaskEntry { Id = "dl-f", VersionId = "1.20.1", Status = "failed", Progress = 0.2, StartedAt = started, Message = "connection reset" },
		};
		List<JobRecord> projected = JobProjection.FromDownloads(downloads, now).ToList();
		JobRecord running = projected.Single(j => j.Id == "live-download-dl-1");
		Assert.Equal(JobTypes.Install, running.Type);
		Assert.Equal("1.21.6", running.SubjectId);
		Assert.Equal("Minecraft 1.21.6", running.SubjectName);
		Assert.Equal(JobPhase.Running, running.Phase);
		Assert.Equal(0.5, running.Progress);
		Assert.Equal(150, running.Bytes);
		Assert.Equal(300, running.TotalBytes);
		Assert.Equal(30, running.Speed);
		Assert.NotNull(running.Eta);
		Assert.True(running.Eta > 0);
		Assert.False(running.Cancellable); // 投影只读，控制仍归旧端点，不显示假按钮
		Assert.True(running.Pausable); // 下载任务暂停/继续走真实旧状态机桥
		Assert.False(projected.Single(j => j.Id == "live-download-dl-f").Pausable);
		Assert.Null(running.ErrorCode);
		Assert.Equal(started, running.StartedAt);

		JobRecord queued = projected.Single(j => j.Id == "live-download-dl-q");
		Assert.Equal(JobPhase.Queued, queued.Phase);
		Assert.Null(queued.Progress); // 排队不冒充已知进度

		JobRecord failed = projected.Single(j => j.Id == "live-download-dl-f");
		Assert.Equal(JobPhase.Failed, failed.Phase);
		Assert.Equal(JobProjection.DownloadFailed, failed.ErrorCode);
		Assert.Equal("connection reset", failed.Message);
		Assert.NotNull(failed.FinishedAt);

		var contents = new[]
		{
			new ContentTaskEntry { Id = "ct-1", Category = "mod", ProjectId = "sodium", Title = "Sodium", InstanceId = "i1", Status = "running", Progress = 0.4, StartedAt = started },
			new ContentTaskEntry { Id = "ct-2", Category = "modpack", ProjectId = "fabulously", Title = "", InstanceId = "i1", Status = "completed", Progress = 1, StartedAt = started },
		};
		List<JobRecord> contentJobs = JobProjection.FromContents(contents, now).ToList();
		JobRecord c1 = contentJobs.Single(j => j.Id == "live-content-ct-1");
		Assert.Equal(JobTypes.ContentInstall, c1.Type);
		Assert.Equal("sodium", c1.SubjectId);
		Assert.Equal("Sodium", c1.SubjectName);
		Assert.Equal(JobPhase.Running, c1.Phase);
		Assert.False(c1.Cancellable);
		Assert.Equal("fabulously", contentJobs.Single(j => j.Id == "live-content-ct-2").SubjectName); // 无标题回退 ProjectId
		Assert.Equal(JobPhase.Succeeded, contentJobs.Single(j => j.Id == "live-content-ct-2").Phase);

		Assert.Empty(JobProjection.FromUpdate("idle", 0, "", "", now));
		JobRecord updating = JobProjection.FromUpdate("applying", 0.9, "8.0.0", "", now).Single();
		Assert.Equal("live-update", updating.Id);
		Assert.Equal(JobTypes.Update, updating.Type);
		Assert.Equal(JobPhase.Running, updating.Phase);
		Assert.Equal(0.9, updating.Progress);
		Assert.False(updating.Cancellable);
		JobRecord failedUpdate = JobProjection.FromUpdate("failed", 0.5, "8.0.0", "UPD-SIG-006", now).Single();
		Assert.Equal(JobPhase.Failed, failedUpdate.Phase);
		Assert.Equal(JobProjection.UpdateFailed, failedUpdate.ErrorCode);
		Assert.Equal("UPD-SIG-006", failedUpdate.Message);
		Assert.Equal(JobProjection.PhaseOf("paused"), JobPhase.Paused);
		Assert.Equal(JobProjection.PhaseOf("something-unknown"), JobPhase.Queued);
	}

	[Fact]
	public void Projection_MergeAndRevision_ChangeWhenLegacyProgressChanges()
	{
		using var dir = new TempDir();
		var center = new JobCenter(dir.Path);
		JobRecord persistent = center.Create(JobTypes.Backup, "i1", "备份");
		JobSnapshot snap = center.Snapshot();
		DateTimeOffset now = DateTimeOffset.UtcNow;
		var task = new DownloadTaskEntry { Id = "dl-9", VersionId = "1.21.6", Status = "downloading", Progress = 0.25, TotalBytes = 100, DownloadedBytes = 25, StartedAt = now };
		List<JobRecord> live1 = JobProjection.FromDownloads(new[] { task }, now).ToList();
		(List<JobRecord> jobs1, long rev1, int active1) = JobProjection.Merge(snap, live1);
		Assert.Equal(2, jobs1.Count);
		Assert.Equal(persistent.Id, jobs1[0].Id); // 持久任务在前
		Assert.Equal("live-download-dl-9", jobs1[1].Id);
		Assert.Equal(2, active1);
		Assert.True(rev1 >= 0);

		List<JobRecord> liveSame = JobProjection.FromDownloads(new[] { task }, now).ToList();
		Assert.Equal(rev1, JobProjection.Merge(snap, liveSame).Revision); // 无变化不重发 SSE
		task.Progress = 0.5;
		List<JobRecord> live2 = JobProjection.FromDownloads(new[] { task }, now).ToList();
		Assert.NotEqual(rev1, JobProjection.Merge(snap, live2).Revision);
		Assert.NotEqual(JobProjection.LiveRevision(live1), JobProjection.LiveRevision(live2));
	}
}

/// <summary>R3：真实 LocalApiService 上的 /api/jobs 快照、单任务、SSE（once）、取消/暂停错误码与持久化。</summary>
[Collection("LocalApiService")]
public class JobCenterApiTests
{
	private sealed class MemoryStore(AppConfig config) : IConfigStore
	{
		public AppConfig Load() => config;
		public void Save(AppConfig c) { }
		public void SaveConfigOnly(AppConfig c) { }
	}

	[Fact]
	public async Task JobsApi_SnapshotDetailSseAndCooperativeControls_WorkAgainstRealLocalApi()
	{
		Assert.False(LocalApiService.IsRunning);
		string root = Path.Combine(Path.GetTempPath(), "pineglow-jobs-api-" + Guid.NewGuid().ToString("N"));
		string jobsDir = Path.Combine(root, "jobs-state");
		Directory.CreateDirectory(root);
		JobStore.ResetSharedForTest(jobsDir);
		IDisposable? apiScope = null;
		IDisposable dependenciesScope = LocalApiService.OverrideHostDependenciesForTest(deps =>
		{
			apiScope = deps.Http.OverrideApiClient(new HttpClient(new NoopHandler()));
			var config = new AppConfig();
			return deps.WithStore(new MemoryStore(config)).WithRoots(new StorageRoots(Path.Combine(root, "r"), Path.Combine(root, "b"), Path.Combine(root, "d")));
		});
		Assert.NotNull(apiScope);
		int port = await TestPortAllocator.StartLocalApiServiceAsync();
		try
		{
			JobCenter center = JobStore.Shared;
			// 隔离旧执行器投影：先清空共享域里可能由其它测试遗留的内存任务/更新状态，保证断言确定。
			var domains = LocalApiService.DomainsForTest;
			lock (domains.DownloadGate) domains.DownloadTasks.Clear();
			lock (domains.ContentGate) domains.ContentTasks.Clear();
			lock (domains.UpdateGate)
			{
				domains.UpdateState = "idle";
				domains.UpdateProgress = 0;
				domains.UpdateVersion = "";
				domains.UpdateError = "";
			}
			JobRecord queued = center.Create(JobTypes.Install, "inst-1", "Fabric 优化包", "logs/install.log", cancellable: true, pausable: true);
			JobRecord rigid = center.Create(JobTypes.Update, "", "写入替换阶段", cancellable: false, pausable: false);
			center.MarkRunning(rigid.Id);
			JobRecord pausable = center.Create(JobTypes.Backup, "inst-1", "存档备份", pausable: true);
			center.MarkRunning(pausable.Id);
			long before = center.Revision;

			using var client = new HttpClient { BaseAddress = new Uri($"http://127.0.0.1:{port}/"), Timeout = TimeSpan.FromSeconds(15) };
			string token = LocalApiService.SessionTokenForTests;
			HttpRequestMessage Req(HttpMethod method, string path)
			{
				var r = new HttpRequestMessage(method, path);
				r.Headers.Add("X-Pineglow-Token", token);
				return r;
			}
			async Task<(HttpStatusCode Status, JsonDocument Doc)> JsonAsync(HttpMethod method, string path)
			{
				using HttpResponseMessage resp = await client.SendAsync(Req(method, path));
				string body = await resp.Content.ReadAsStringAsync();
				return (resp.StatusCode, JsonDocument.Parse(body));
			}

			// 轮询快照
			using (HttpResponseMessage resp = await client.SendAsync(Req(HttpMethod.Get, "/api/jobs")))
			{
				Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
				using JsonDocument doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync());
				JsonElement rootEl = doc.RootElement;
				Assert.Equal(JobCenter.SchemaVersion, rootEl.GetProperty("schemaVersion").GetInt32());
				Assert.True(rootEl.GetProperty("revision").GetInt64() >= before);
				Assert.Equal(3, rootEl.GetProperty("activeCount").GetInt32());
				Assert.Equal(3, rootEl.GetProperty("jobs").GetArrayLength());
				JsonElement j0 = rootEl.GetProperty("jobs").EnumerateArray().Single(j => j.GetProperty("id").GetString() == queued.Id);
				Assert.Equal("install", j0.GetProperty("type").GetString());
				Assert.Equal("inst-1", j0.GetProperty("subjectId").GetString());
				Assert.Equal("Fabric 优化包", j0.GetProperty("subjectName").GetString());
				Assert.Equal("queued", j0.GetProperty("phase").GetString());
				Assert.Equal("logs/install.log", j0.GetProperty("logsRef").GetString());
				Assert.True(j0.TryGetProperty("progress", out JsonElement prog) && prog.ValueKind == JsonValueKind.Null);
			}

			// 单任务 + 404
			var detail = await JsonAsync(HttpMethod.Get, "/api/jobs/" + queued.Id);
			Assert.Equal(HttpStatusCode.OK, detail.Status);
			Assert.Equal(queued.Id, detail.Doc.RootElement.GetProperty("id").GetString());
			detail.Doc.Dispose();
			var missing = await JsonAsync(HttpMethod.Get, "/api/jobs/job-does-not-exist");
			Assert.Equal(HttpStatusCode.NotFound, missing.Status);
			Assert.Equal("JOB-NOT-FOUND", missing.Doc.RootElement.GetProperty("errorCode").GetString());
			missing.Doc.Dispose();

			// 取消：排队中 → 202 且立即 cancelled
			var cancelQueued = await JsonAsync(HttpMethod.Post, "/api/jobs/" + queued.Id + "/cancel");
			Assert.Equal(HttpStatusCode.Accepted, cancelQueued.Status);
			Assert.Equal("cancelled", cancelQueued.Doc.RootElement.GetProperty("job").GetProperty("phase").GetString());
			cancelQueued.Doc.Dispose();

			// 不可取消 → 409 JOB-NOT-CANCELLABLE，状态不变
			var cancelRigid = await JsonAsync(HttpMethod.Post, "/api/jobs/" + rigid.Id + "/cancel");
			Assert.Equal(HttpStatusCode.Conflict, cancelRigid.Status);
			Assert.Equal("JOB-NOT-CANCELLABLE", cancelRigid.Doc.RootElement.GetProperty("errorCode").GetString());
			Assert.Equal("running", cancelRigid.Doc.RootElement.GetProperty("job").GetProperty("phase").GetString());
			cancelRigid.Doc.Dispose();

			// 不可暂停 → 409 JOB-NOT-PAUSABLE
			var pauseRigid = await JsonAsync(HttpMethod.Post, "/api/jobs/" + rigid.Id + "/pause");
			Assert.Equal(HttpStatusCode.Conflict, pauseRigid.Status);
			Assert.Equal("JOB-NOT-PAUSABLE", pauseRigid.Doc.RootElement.GetProperty("errorCode").GetString());
			pauseRigid.Doc.Dispose();

			// 可暂停 → 200 paused → resume → running
			var pauseOk = await JsonAsync(HttpMethod.Post, "/api/jobs/" + pausable.Id + "/pause");
			Assert.Equal(HttpStatusCode.OK, pauseOk.Status);
			Assert.Equal("paused", pauseOk.Doc.RootElement.GetProperty("job").GetProperty("phase").GetString());
			Assert.True(pauseOk.Doc.RootElement.GetProperty("job").GetProperty("paused").GetBoolean());
			pauseOk.Doc.Dispose();
			var resumeOk = await JsonAsync(HttpMethod.Post, "/api/jobs/" + pausable.Id + "/resume");
			Assert.Equal(HttpStatusCode.OK, resumeOk.Status);
			Assert.Equal("running", resumeOk.Doc.RootElement.GetProperty("job").GetProperty("phase").GetString());
			resumeOk.Doc.Dispose();

			// SSE once=1：首帧 event: snapshot + data 与 /api/jobs 同构
			using (HttpResponseMessage sse = await client.SendAsync(Req(HttpMethod.Get, "/api/jobs/events?once=1")))
			{
				Assert.Equal(HttpStatusCode.OK, sse.StatusCode);
				Assert.Equal("text/event-stream", sse.Content.Headers.ContentType?.MediaType);
				string body = await sse.Content.ReadAsStringAsync();
				Assert.StartsWith("event: snapshot\ndata: ", body);
				Assert.EndsWith("\n\n", body);
				string data = body.Substring("event: snapshot\ndata: ".Length).TrimEnd('\n');
				using JsonDocument doc = JsonDocument.Parse(data);
				Assert.Equal(JobCenter.SchemaVersion, doc.RootElement.GetProperty("schemaVersion").GetInt32());
				Assert.Equal(3, doc.RootElement.GetProperty("jobs").GetArrayLength());
			}

			// 第二阶段投影：旧下载任务（内存态）无需改动执行器即出现在统一快照/SSE，且只读不提供假控制
			DateTimeOffset startedAt = DateTimeOffset.UtcNow.AddSeconds(-5);
			lock (domains.DownloadGate)
			{
				domains.DownloadTasks.Add(new DownloadTaskEntry { Id = "dl-live-1", VersionId = "1.21.6", Status = "downloading", Progress = 0.5, StartedAt = startedAt, DownloadedBytes = 100, TotalBytes = 200, BytesPerSecond = 10 });
			}
			long revBefore;
			using (HttpResponseMessage resp = await client.SendAsync(Req(HttpMethod.Get, "/api/jobs")))
			using (JsonDocument doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync()))
			{
				JsonElement rootEl = doc.RootElement;
				revBefore = rootEl.GetProperty("revision").GetInt64();
				Assert.Equal(4, rootEl.GetProperty("jobs").GetArrayLength());
				JsonElement live = rootEl.GetProperty("jobs").EnumerateArray().Single(j => j.GetProperty("id").GetString() == "live-download-dl-live-1");
				Assert.Equal("install", live.GetProperty("type").GetString());
				Assert.Equal("1.21.6", live.GetProperty("subjectId").GetString());
				Assert.Equal("running", live.GetProperty("phase").GetString());
				Assert.Equal(0.5, live.GetProperty("progress").GetDouble());
				Assert.Equal(100, live.GetProperty("bytes").GetInt64());
				Assert.Equal(10, live.GetProperty("speed").GetInt64());
				Assert.True(live.GetProperty("eta").GetDouble() > 0);
				Assert.False(live.GetProperty("cancellable").GetBoolean());
				Assert.True(live.GetProperty("pausable").GetBoolean()); // 下载暂停/继续可经统一 API 转交旧状态机
			}
			lock (domains.DownloadGate) domains.DownloadTasks[0].Progress = 0.75;
			using (HttpResponseMessage resp = await client.SendAsync(Req(HttpMethod.Get, "/api/jobs")))
			using (JsonDocument doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync()))
			{
				JsonElement rootEl = doc.RootElement;
				Assert.NotEqual(revBefore, rootEl.GetProperty("revision").GetInt64()); // 旧任务进度变化 ⇒ 统一 revision 变化（SSE 会推送）
				Assert.Equal(4, rootEl.GetProperty("jobs").GetArrayLength()); // 已镜像进持久列表也不得在合并快照里重复
				JsonElement live = rootEl.GetProperty("jobs").EnumerateArray().Single(j => j.GetProperty("id").GetString() == "live-download-dl-live-1");
				Assert.Equal(0.75, live.GetProperty("progress").GetDouble());
			}
			using (HttpResponseMessage sseLive = await client.SendAsync(Req(HttpMethod.Get, "/api/jobs/events?once=1")))
			{
				string body = await sseLive.Content.ReadAsStringAsync();
				Assert.Contains("live-download-dl-live-1", body);
				Assert.Contains("\"progress\":0.75", body);
			}
			// 控制桥：统一 pause 直接驱动旧下载条目的真实暂停字段（同一套状态机），并回读同构 job
			using (HttpResponseMessage pauseLive = await client.SendAsync(Req(HttpMethod.Post, "/api/jobs/live-download-dl-live-1/pause")))
			{
				Assert.Equal(HttpStatusCode.OK, pauseLive.StatusCode);
				using JsonDocument doc = JsonDocument.Parse(await pauseLive.Content.ReadAsStringAsync());
				Assert.True(doc.RootElement.GetProperty("ok").GetBoolean());
				Assert.Equal("paused", doc.RootElement.GetProperty("job").GetProperty("phase").GetString());
				Assert.True(doc.RootElement.GetProperty("job").GetProperty("paused").GetBoolean());
			}
			lock (domains.DownloadGate)
			{
				Assert.Equal("paused", domains.DownloadTasks[0].Status);
				Assert.True(domains.DownloadTasks[0].PauseRequested);
				Assert.Equal(0, domains.DownloadTasks[0].BytesPerSecond);
			}
			// 已经暂停的再暂停：不重复取消/不假装成功，统一 409 JOB-NOT-PAUSABLE
			using (HttpResponseMessage pauseAgain = await client.SendAsync(Req(HttpMethod.Post, "/api/jobs/live-download-dl-live-1/pause")))
			{
				Assert.Equal(HttpStatusCode.Conflict, pauseAgain.StatusCode);
				using JsonDocument doc = JsonDocument.Parse(await pauseAgain.Content.ReadAsStringAsync());
				Assert.Equal("JOB-NOT-PAUSABLE", doc.RootElement.GetProperty("errorCode").GetString());
			}
			// 继续桥：pause 后 resume 真正迁移旧条目状态并只启动一次下载执行器（测试注入启动器避免真实网络）
			DownloadTaskEntry? startedEntry = null; string? startedDir = null; CancellationToken startedToken = default;
			LocalApiService.ResumeDownloadStarterForTest = (e, d, t) => { startedEntry = e; startedDir = d; startedToken = t; };
			try
			{
				using HttpResponseMessage resumeLive = await client.SendAsync(Req(HttpMethod.Post, "/api/jobs/live-download-dl-live-1/resume"));
				Assert.Equal(HttpStatusCode.OK, resumeLive.StatusCode);
				using JsonDocument doc = JsonDocument.Parse(await resumeLive.Content.ReadAsStringAsync());
				Assert.True(doc.RootElement.GetProperty("ok").GetBoolean());
				Assert.Equal("queued", doc.RootElement.GetProperty("job").GetProperty("phase").GetString());
				Assert.False(doc.RootElement.GetProperty("job").GetProperty("paused").GetBoolean());
				DownloadTaskEntry resumed = domains.DownloadTasks.Single(x => x.Id == "dl-live-1");
				Assert.Equal("queued", resumed.Status);
				Assert.False(resumed.PauseRequested);
				Assert.Equal(0, resumed.BytesPerSecond);
				Assert.Equal("继续下载", resumed.Message);
				Assert.NotNull(resumed.Cancellation);
				Assert.Same(resumed, startedEntry);
				Assert.Equal(resumed.GameDirectory, startedDir);
				Assert.False(startedToken.IsCancellationRequested);
				using HttpResponseMessage resumeAgain = await client.SendAsync(Req(HttpMethod.Post, "/api/jobs/live-download-dl-live-1/resume"));
				Assert.Equal(HttpStatusCode.Conflict, resumeAgain.StatusCode);
				using JsonDocument againDoc = JsonDocument.Parse(await resumeAgain.Content.ReadAsStringAsync());
				Assert.Equal("JOB-NOT-PAUSABLE", againDoc.RootElement.GetProperty("errorCode").GetString());
			}
			finally { LocalApiService.ResumeDownloadStarterForTest = null; }
			using (HttpResponseMessage resumePaused = await client.SendAsync(Req(HttpMethod.Post, "/api/jobs/live-content-nope/pause")))
			{
				Assert.Equal(HttpStatusCode.NotFound, resumePaused.StatusCode); // 非 live-download 走 JobCenter，未知 id 404
			}
			lock (domains.DownloadGate) domains.DownloadTasks.Clear();

			// 持久化状态可被新实例读取（已取消/运行中状态落盘）
			var reloaded = new JobCenter(jobsDir);
			Assert.Equal(JobPhase.Cancelled, reloaded.Get(queued.Id)!.Phase);
			Assert.Equal(JobPhase.Interrupted, reloaded.Get(rigid.Id)!.Phase);
			Assert.Equal(JobCenter.ErrorInterrupted, reloaded.Get(rigid.Id)!.ErrorCode);
			// 旧内存任务已经被镜像持久化：重启后不会消失，也不会假装还在跑，而是统一 interrupted
			JobRecord? mirrored = reloaded.Get("live-download-dl-live-1");
			Assert.NotNull(mirrored);
			Assert.Equal(JobPhase.Interrupted, mirrored!.Phase);
			Assert.Equal(JobCenter.ErrorInterrupted, mirrored.ErrorCode);
			Assert.False(mirrored.Cancellable);
			Assert.False(mirrored.Pausable);
		}
		finally
		{
			LocalApiService.Stop();
			LocalApiService.ResumeDownloadStarterForTest = null;
			apiScope?.Dispose();
			dependenciesScope.Dispose();
			JobStore.ResetSharedForTest(null);
			try { Directory.Delete(root, recursive: true); } catch { }
		}
	}

	private sealed class NoopHandler : HttpMessageHandler
	{
		protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
			=> Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("{}", Encoding.UTF8, "application/json") });
	}
}
