using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 实例启动与 Java 解析。
/// <para>
/// 启动链：Java 路径解析、参数拼装、进程拉起与结果回报。
/// </para>
/// </summary>
public static partial class LocalApiService
{
	private static async Task HandleLaunchAsync(HttpListenerRequest request, HttpListenerResponse response, string instanceId)
	{
		// 「继续上次」直连失败时，界面会用 skipServer=true 再启动一次（只启动游戏，不进服）。
		// 这是一个显式请求字段，不在服务端猜“上次服务器”。
		bool skipServer = false;
		try
		{
			using JsonDocument body = await ReadBodyAsync(request);
			skipServer = body.RootElement.TryGetProperty("skipServer", out JsonElement skip)
				&& skip.ValueKind == JsonValueKind.True;
		}
		catch
		{
			// 空 body / 非 JSON 不影响正常启动。
		}
		// 启动前的文件协调（T-02 完成标准）：退出备份还在写同一游戏目录时不能把游戏放进去。
		// 先解析实际目录再等待，且等待发生在 TryBeginLaunch 之前——否则预约本身会让
		// runningCount 变成 1，界面会误以为游戏已经在跑。
		RequestScope launchScope = BeginReadScope(instanceId);
		await WaitForAutoBackupGateAsync(instanceId, launchScope.GameDirectory, TimeSpan.FromSeconds(60));

		// MR03 收尾之三（A7 剩余项：**严格原子性**）：
		// 把「检查是否在运行」与「登记启动中占位」合并为一次原子预约（TryBeginLaunch 内部用 TryAdd）。
		// 修复前是「先 IsRunning 再 MarkRunning」，两次并发请求之间存在窗口，可能**都**通过检查
		// → 同一实例起两个游戏进程同时写同一份存档。
		// 位置刻意放在最前：在任何网络调用/进程派发**之前**就拒绝。
		if (!RunningInstanceRegistry.TryBeginLaunch(instanceId, out int alreadyRunningPid))
		{
			throw new InvalidOperationException(alreadyRunningPid > 0
				? $"该实例已在运行（进程 {alreadyRunningPid}），请勿重复启动。"
				: "该实例正在启动中，请勿重复启动。");
		}

		try
		{
			await LaunchBodyAsync(response, launchScope, skipServer);
		}
		finally
		{
			// 无条件调用即可：AbortLaunch 只删「预约中」的条目；
			// 启动成功后 MarkRunning 已把它升级为真实进程登记（Launching=false），这里是 no-op。
			// 而**任何失败路径**（抛异常、提前返回）都会释放预约，不会永久挡住该实例。
			RunningInstanceRegistry.AbortLaunch(instanceId);
		}
	}

	/// <summary>
	/// 等待同一实际游戏目录上的退出备份结束。pending 与 running 都算占用；
	/// 超时后返回明确错误，而不是在备份写盘期间放行启动。
	/// </summary>
	internal static async Task WaitForAutoBackupGateAsync(string instanceId, string gameDirectory, TimeSpan timeout)
	{
		Stopwatch watch = Stopwatch.StartNew();
		while (AutoBackupStatusRegistry.IsPendingForInstance(instanceId)
			|| AutoBackupStatusRegistry.IsBackupActiveForDirectory(gameDirectory))
		{
			if (watch.Elapsed >= timeout)
			{
				throw new InvalidOperationException("该游戏目录的退出备份尚未完成，请稍后再启动。");
			}
			await Task.Delay(200);
		}
	}

	private static async Task LaunchBodyAsync(HttpListenerResponse response, RequestScope scope, bool skipServer = false)
	{
		// N09-09（退出归属，第六轮修复）：在进程拉起之前先读一次退出事件号，
		// 随成功响应回传给界面作为「历史分界」——分界之后的退出才可能属于本次启动。
		// 归属由服务端时序决定，前端不做任何历史读取（第四~六轮的漏报都来自读取时序）。
		long launchExitBase = RunningInstanceRegistry.CurrentExitEventSeq;
		string instanceId = scope.InstanceId;
		AppConfig config = scope.Config;
		GameInstance instance = scope.Instance!;
		string gameDir = scope.GameDirectory;
		if (string.IsNullOrWhiteSpace(instance.MinecraftVersion))
		{
			throw new InvalidOperationException("实例未关联游戏版本，请先在设置中安装版本");
		}

		LauncherAccount account = config.Accounts.FirstOrDefault(x => x.Id == config.SelectedAccountId);
		string mode = account?.Type?.Trim().ToLowerInvariant() ?? "offline";
		string playerName = account?.UserName ?? config.PlayerName;
		string playerUuid = string.Empty;
		string accessToken = "0";
		string userType = "legacy";
		string xuid = string.Empty;
		string clientId = config.MicrosoftClientId;
		string customJvmArgs = instance.CustomJvmArgs ?? string.Empty;

		if (mode == "microsoft")
		{
			string refreshToken = account?.RefreshToken;
			if (string.IsNullOrWhiteSpace(refreshToken) && account is not null) refreshToken = SecretStore.Load(SecretStore.AccountToken(account.Id));
			if (string.IsNullOrWhiteSpace(config.MicrosoftClientId) || string.IsNullOrWhiteSpace(refreshToken))
			{
				throw new InvalidOperationException("正版账号刷新凭据不完整，请重新登录");
			}
			using CancellationTokenSource refreshCts = new CancellationTokenSource(TimeSpan.FromSeconds(60));
			MinecraftAccount refreshed = await new MicrosoftAuthService(Outbound.Api).LoginWithRefreshTokenAsync(config.MicrosoftClientId, refreshToken, refreshCts.Token);
			playerName = refreshed.UserName;
			playerUuid = refreshed.Uuid;
			accessToken = refreshed.AccessToken;
			userType = "msa";
			xuid = refreshed.Xuid;
		}
		else if (mode == "authlib")
		{
			if (account == null || !account.IsThirdParty || string.IsNullOrWhiteSpace(account.UserName) || string.IsNullOrWhiteSpace(account.Uuid) || string.IsNullOrWhiteSpace(account.AccessToken) || string.IsNullOrWhiteSpace(account.AuthServerUrl))
			{
				throw new InvalidOperationException("第三方账号登录信息不完整，请重新添加该账号");
			}

			// 修复（候选 ⑤ 顺带）：这里原本 「自建裸客户端」——既不跟随用户代理设置，也不释放。
			// 同一个 handler 明明把代理写进了游戏 JVM 参数，交付物组件下载却裸连；
			// 现在走宿主拥有的 download 具名客户端（跟随代理、长超时、不自建）。
			string agentPath = await new AuthlibInjectorService(Outbound.Download).EnsureAgentAsync(CancellationToken.None);
			playerName = account.UserName;
			playerUuid = account.Uuid;
			accessToken = account.AccessToken;
			userType = "mojang";
			clientId = string.Empty;
			customJvmArgs = AppendJvmArgument(customJvmArgs, $" -javaagent:\"{agentPath}\"={account.AuthServerUrl}");
		}

		// 代理参数传递给游戏进程
		if (config.ProxyEnabled && !string.IsNullOrWhiteSpace(config.ProxyHost) && config.ProxyPort > 0)
		{
			customJvmArgs = AppendJvmArgument(customJvmArgs, $"-Dhttp.proxyHost={config.ProxyHost} -Dhttp.proxyPort={config.ProxyPort} -Dhttps.proxyHost={config.ProxyHost} -Dhttps.proxyPort={config.ProxyPort}");
		}

		string javaPath = await ResolveJavaPathAsync(config, instance, instance.MinecraftVersion);
		LaunchProfile profile = new LaunchProfile
		{
			GameDirectory = gameDir,
			JavaPath = javaPath,
			VersionId = instance.MinecraftVersion,
			PlayerName = playerName,
			MaxMemoryMb = instance.MaxMemoryMb > 0 ? instance.MaxMemoryMb : config.MaxMemoryMb,
			WindowWidth = instance.WindowWidth,
			WindowHeight = instance.WindowHeight,
			ServerHost = skipServer ? string.Empty : (instance.ServerAddress?.Trim() ?? string.Empty),
			ServerPort = skipServer ? "25565" : (instance.ServerPort > 0 ? instance.ServerPort.ToString() : "25565"),
			AccountMode = mode,
			PlayerUuid = playerUuid,
			AccessToken = accessToken,
			UserType = userType,
			ClientId = clientId,
			Xuid = xuid,
			CustomJvmArgs = customJvmArgs,
			CustomGameArgs = instance.CustomGameArgs ?? string.Empty
		};

		Process process = await new LauncherService(msg => Debug.WriteLine("[launch] " + msg)).LaunchAsync(profile, CancellationToken.None);
		// MR03 收尾：启动成功即登记运行态；退出监听结束时清除（注册表本身也会自愈）。
		RunningInstanceRegistry.MarkRunning(instanceId, process);
		DateTimeOffset playStartedAt = DateTimeOffset.Now;
		instance.LastLaunchTime = playStartedAt;
		instance.PlayCount++;
		SaveConfig(config);
		bool minimizeOnLaunch = config.MinimizeOnLaunch;
		bool autoCloseOnExit = config.AutoCloseOnExit;
		// 挂进程退出事件：累加游玩时长；若开启"退出后自动关闭"，关闭启动器窗口
		_ = Task.Run(async () =>
		{
			try
			{
				await process.WaitForExitAsync();
				// N09-09 补充（游戏退出显式提示）：登记本次退出（退出码 + 运行时长）。
				// 界面观察窗口按事件号去重后，对「秒退 / 退出码非 0」给一条持久提示。
				int? gameExitCode;
				try { gameExitCode = process.ExitCode; } catch { gameExitCode = null; }
				string? exitDumpPath = gameExitCode is int code && code != 0 ? CrashDumpService.TryWrite(gameDir, instanceId, instance?.Name ?? instanceId, process.Id, code, playStartedAt, DateTimeOffset.Now) : null;
				RunningInstanceRegistry.GameExitInfo exitInfo = RunningInstanceRegistry.RecordGameExit(instanceId, gameExitCode, playStartedAt, DateTimeOffset.Now, exitDumpPath);
				lock (ConfigGate)
				{
					AppConfig latest = LoadConfig();
					GameInstance? target = latest.Instances.FirstOrDefault(x => x.Id == instanceId);
					if (target != null)
					{
						target.RecordPlaySession(playStartedAt, DateTimeOffset.Now);
						SaveConfig(latest);
					}
				}
				// D3②「退出后自动备份」：实例级开关，判定在 AutoBackupPlanner（纯函数），
				// 执行在 AutoBackupService（只读源存档、单条失败不中断）。
				//
				// 与"退出后自动关闭"的时序：**先备份，再关窗**，备份给 20 秒上限，超时放弃本次备份照常退出。
				// 反过来（先关窗再备份）会被下面的 Environment.Exit(0) 直接截断，开关就等于形同虚设。
				AutoBackupExitResult backup = await TryRunAutoBackupOnExitAsync(instanceId, exitInfo.EventId);
				if (autoCloseOnExit)
				{
					if (!backup.ShouldClose)
					{
						// S2：备份失败/超时 → 保留窗口，让用户看到原因、手动决定。
						// （写一条能被用户看到的日志；界面提示交由后续版本接入状态条。）
						Debug.WriteLine("[auto-close] 备份未成功完成，已按设置保留窗口：" + backup.Summary);
					}
					else
					{
						Avalonia.Threading.Dispatcher.UIThread.Post(() =>
						{
							try
							{
								Environment.Exit(0);
							}
							catch
							{
							}
						});
					}
				}
			}
			catch
			{
			}
			finally
			{
				// MR03 收尾：无论退出监听是否成功，都要清掉运行态登记。
				RunningInstanceRegistry.MarkExited(instanceId);
			}
		});
		await WriteJsonAsync(response, 200, new { ok = true, pid = process.Id, minimizeOnLaunch, exitEventBase = launchExitBase });
	}

	/// <summary>
	/// 结束该实例正在运行的游戏进程（2026-11-30 实机验证 D3：此前完全没有停止入口）。
	///
	/// 策略：先 <see cref="Process.CloseMainWindow"/>——等价于用户点窗口关闭，游戏会走正常退出流程
	/// （保存世界、刷盘、写退出事件），最多等 10 秒；仍未退出才 <see cref="Process.Kill(bool)"/> 强杀。
	/// 强杀是**兜底**而不是首选：它会让游戏来不及存档，所以只有"点了关闭但没反应"时才用。
	///
	/// 进程退出后由既有的退出监听（HandleLaunchAsync 里的 WaitForExitAsync）累加游玩时长、
	/// 写退出事件，本方法不重复记账；这里的 MarkExited 只是让运行态立刻解除占用。
	/// </summary>
	private static async Task HandleStopInstanceAsync(HttpListenerResponse response, string instanceId)
	{
		AppConfig config = LoadConfig();
		RequireInstance(config, instanceId);

		if (!RunningInstanceRegistry.TryGetRunningProcess(instanceId, out int pid, out Process? process))
		{
			throw new InvalidOperationException("该实例当前未在运行。");
		}

		// 预约中（已占位但进程还没起来）：此时没有可关闭的窗口，也不该去杀一个不存在的 PID
		if (pid <= 0)
		{
			throw new InvalidOperationException("该实例正在启动中，请稍候再试。");
		}

		string method = "kill";
		if (process != null)
		{
			bool requested = false;
			try
			{
				requested = process.CloseMainWindow();
			}
			catch
			{
				requested = false;
			}

			if (requested)
			{
				method = "close-window";
				// 给游戏正常退出的时间：保存世界 + 刷盘，10 秒上限
				for (int i = 0; i < 20 && !SafeHasExited(process); i++)
				{
					await Task.Delay(500);
				}
			}

			if (!SafeHasExited(process))
			{
				try
				{
					process.Kill(entireProcessTree: true);
					method = "kill";
				}
				catch
				{
					// 杀不掉就让下面的按 PID 兜底
				}
				for (int i = 0; i < 20 && !SafeHasExited(process); i++)
				{
					await Task.Delay(100);
				}
			}
		}
		else
		{
			try
			{
				using Process probe = Process.GetProcessById(pid);
				probe.Kill(entireProcessTree: true);
			}
			catch
			{
				// 进程可能刚好自己退了
			}
		}

		RunningInstanceRegistry.MarkExited(instanceId);
		await WriteJsonAsync(response, 200, new { ok = true, pid, method });
	}

	/// <summary>进程是否已退出；查询本身失败时按「未退出」处理，交给上层继续走强杀路径。</summary>
	private static bool SafeHasExited(Process process)
	{
		try
		{
			return process.HasExited;
		}
		catch
		{
			return false;
		}
	}

	/// <summary>
	/// N09-09 补充（游戏退出显式提示）：轻量游戏状态查询。
	/// 只读运行注册表——不加载配置、不扫描 Java / 存档 / Mod，
	/// 供前端在启动后的观察窗口里轮询「最近一次退出」，不给首屏性能添负担。
	/// </summary>
	private static async Task HandleGameStatusAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		long since = 0;
		string? sinceRaw = request.QueryString["since"];
		if (!string.IsNullOrEmpty(sinceRaw) && long.TryParse(sinceRaw, out long parsed))
		{
			since = parsed;
		}

		List<object> exits = new List<object>();
		foreach (RunningInstanceRegistry.GameExitInfo exit in RunningInstanceRegistry.GetExitsAfter(since))
		{
			exits.Add(new
			{
				eventId = exit.EventId,
				instanceId = exit.InstanceId,
				exitCode = exit.ExitCode,
				durationMs = exit.DurationMs,
				quickExit = exit.QuickExit,
				needsNotice = exit.NeedsNotice, dumpPath = exit.DumpPath });
		}

		RunningInstanceRegistry.GameExitInfo? last = RunningInstanceRegistry.LastGameExit;
		object? lastGameExit = last == null
			? null
			: new
			{
				eventId = last.EventId,
				instanceId = last.InstanceId,
				exitCode = last.ExitCode,
				durationMs = last.DurationMs,
				quickExit = last.QuickExit,
				needsNotice = last.NeedsNotice, dumpPath = last.DumpPath };

		AutoBackupStatus? backup = AutoBackupStatusRegistry.Last;
		object? lastAutoBackup = backup == null
			? null
			: new
			{
				updateId = backup.UpdateId,
				exitEventId = backup.ExitEventId,
				instanceId = backup.InstanceId,
				state = backup.State,
				message = backup.Message,
				retryable = backup.Retryable,
				backedUpCount = backup.BackedUpCount,
				failedCount = backup.FailedCount
			};

		await WriteJsonAsync(response, 200, new
		{
			lastGameExit,
			lastAutoBackup,
			autoBackupPending = AutoBackupStatusRegistry.IsPending,
			exits,
			lastEventId = RunningInstanceRegistry.CurrentExitEventSeq,
			// 第九轮（架构审查反例）：观察窗口按「是否还有游戏在跑」收摊——
			// 双开时 A 的退出提示后不能停表，B 的秒退还要接着报。
			runningCount = RunningInstanceRegistry.Count
		});
	}

	/// <summary>
	/// D3②：游戏进程退出后跑一次自动备份。**永不抛异常**——它跑在退出监听里，
	/// 一旦抛出去会让"记录游玩时长 / 清理运行态 / 自动关窗"全部跳过。
	/// </summary>
	/// <summary>退出后备份的结果摘要，供「自动关窗」判断要不要留下窗口，同时也登记给界面观察。</summary>
	private sealed record AutoBackupExitResult(
		bool ShouldClose,
		string Summary,
		string State,
		bool Retryable,
		int BackedUpCount,
		int FailedCount);

	/// <summary>
	/// D3② + 2026-11-24（S2，用户数据保护）：
	/// 此版本前，备份失败/超时**照样自动关窗**——用户以为数据已备份，实际可能没有。
	/// 现在：失败 / 部分失败 / 超时 / 扫描异常都会**保留窗口**并把原因写进日志，
	/// 只有「备份成功」或「本来就没开启/没有存档」才按设置关窗。
	/// </summary>
	private static async Task<AutoBackupExitResult> TryRunAutoBackupOnExitAsync(string instanceId, long exitEventId)
	{
		AutoBackupStatus? running = null;
		CancellationTokenSource cancellation = new CancellationTokenSource();
		// 超时分支会先返回给界面，但后台 ZIP 仍在写；此时不能释放启动门。
		// 该标志为 false 时，pending 由 run 的收尾续作清除。
		bool clearPendingOnExit = true;
		try
		{
			AppConfig latest = LoadConfig();
			GameInstance? instance = latest.Instances.FirstOrDefault(x => x.Id == instanceId);
			if (instance == null || !instance.AutoBackupOnExit)
			{
				AutoBackupStatus skipped = AutoBackupStatusRegistry.Record(
					exitEventId, instanceId, AutoBackupStatus.StateSkipped, "备份未开启或实例不存在", false, 0, 0);
				return new AutoBackupExitResult(true, skipped.Message, skipped.State, false, 0, 0);
			}

			string gameDirectory = ResolveGameDirectory(latest, instance);
			// 只有确认会真正写 ZIP 才占住目录/实例；disabled/no-saves 不该让启动白等。
			AutoBackupStatusRegistry.MarkPending(instanceId, gameDirectory);
			Task<AutoBackupOutcome> run = Task.Run(() => AutoBackupService.TryBackupOnExit(
				latest,
				instanceId,
				gameDirectory,
				DateTimeOffset.Now,
				message => Debug.WriteLine(message),
				cancellation.Token,
				() =>
				{
					running = AutoBackupStatusRegistry.BeginRunning(
						exitEventId, instanceId, "正在备份存档…", cancellation, gameDirectory);
				}));

			Task completed = await Task.WhenAny(run, Task.Delay(TimeSpan.FromSeconds(20)));
			if (completed != run)
			{
				// 超时：**不能**确定备份已完成。关窗会截断仍在写的备份任务。
				// 保留窗口，让后台任务自然收尾；用户可以看到并自行决定。
				Debug.WriteLine("[auto-backup] 超过 20 秒未完成：保留窗口等待备份收尾（不再自动关窗）");
				if (running != null) AutoBackupStatusRegistry.Complete(running.UpdateId, instanceId);
				AutoBackupStatus timeout = AutoBackupStatusRegistry.Record(
					exitEventId, instanceId, AutoBackupStatus.StateTimeout,
					"自动备份超过 20 秒未完成，已保留窗口等待其结束", true, running?.BackedUpCount ?? 0, 0);
				clearPendingOnExit = false;
				_ = run.ContinueWith(task =>
				{
					// 超时后后台任务自然结束（成功/失败/取消）才放开启动门。
					AutoBackupStatusRegistry.ClearPending(instanceId);
					Debug.WriteLine("[auto-backup] 超时后台任务已收尾，释放启动门：" + task.Status);
				}, TaskScheduler.Default);
				return new AutoBackupExitResult(false, timeout.Message, timeout.State, true, 0, 0);
			}

			AutoBackupOutcome outcome = await run;
			if (running != null) AutoBackupStatusRegistry.Complete(running.UpdateId, instanceId);

			int backedUp = outcome.BackedUpPaths.Count;
			int failed = outcome.FailedFolders.Count;
			string state;
			string message;
			bool retryable;
			if (outcome.Reason == "cancelled")
			{
				state = AutoBackupStatus.StateCancelled;
				message = "退出备份已取消（已备份 " + backedUp + " 个存档）";
				retryable = true;
			}
			else if (failed > 0)
			{
				state = AutoBackupStatus.StatePartial;
				message = "自动备份有 " + failed + " 个存档失败，已保留窗口："
					+ string.Join(", ", outcome.FailedFolders.Take(3));
				retryable = true;
			}
			else if (outcome.Ran)
			{
				state = AutoBackupStatus.StateOk;
				message = "备份完成（" + backedUp + " 个存档）";
				retryable = false;
			}
			else
			{
				state = outcome.Reason == "disabled" ? "disabled" : AutoBackupStatus.StateSkipped;
				message = outcome.Reason == "no-saves" || outcome.Reason == "no-non-empty-saves"
					? "没有可备份的非空存档"
					: "本次未执行备份：" + outcome.Reason;
				retryable = false;
			}

			AutoBackupStatus status = AutoBackupStatusRegistry.Record(
				exitEventId, instanceId, state, message, retryable, backedUp, failed);
			bool shouldClose = state == AutoBackupStatus.StateOk || state == AutoBackupStatus.StateSkipped || state == "disabled";
			if (!shouldClose)
			{
				Debug.WriteLine("[auto-backup] " + state + "：保留窗口。" + message);
			}
			return new AutoBackupExitResult(shouldClose, status.Message, status.State, status.Retryable, backedUp, failed);
		}
		catch (Exception ex)
		{
			// 连"结果"都拿不到时，同样不能假装成功去关窗。
			if (running != null) AutoBackupStatusRegistry.Complete(running.UpdateId, instanceId);
			Debug.WriteLine("[auto-backup] 未预期异常：保留窗口。" + ex.Message);
			AutoBackupStatus error = AutoBackupStatusRegistry.Record(
				exitEventId, instanceId, AutoBackupStatus.StateError,
				"自动备份出现未预期异常，已保留窗口：" + ex.Message, true, 0, 0);
			return new AutoBackupExitResult(false, error.Message, error.State, true, 0, 0);
		}
		finally
		{
			if (clearPendingOnExit) AutoBackupStatusRegistry.ClearPending(instanceId);
			cancellation.Dispose();
		}
	}

	private static async Task<(string? Path, int RequiredMajor)> FindLaunchJavaAsync(AppConfig config, GameInstance instance, string minecraftVersion)
	{
		string gameDir = ResolveGameDirectory(config, instance);
		int requiredMajor = JavaVersionMatcher.GetRequiredJavaMajor(minecraftVersion, gameDir);
		string configured = !string.IsNullOrWhiteSpace(instance.JavaPath) ? instance.JavaPath : config.JavaPath;
		if (!string.IsNullOrWhiteSpace(configured))
		{
			// javaw.exe can omit console version output. Verify its sibling from the same installation.
			string probePath = configured;
			if (OperatingSystem.IsWindows() && File.Exists(configured)
				&& Path.GetFileName(configured).Equals("javaw.exe", StringComparison.OrdinalIgnoreCase))
			{
				string consoleJava = Path.Combine(Path.GetDirectoryName(Path.GetFullPath(configured))!, "java.exe");
				if (File.Exists(consoleJava)) probePath = consoleJava;
			}
			JavaInstallation? pinned = await JavaLocator.ValidateInstallationAsync(probePath);
			if (pinned == null || !JavaVersionMatcher.IsCompatible(pinned.VersionMajor, requiredMajor))
			{
				string actual = pinned == null ? "无法运行或识别版本" : $"实际为 Java {pinned.VersionMajor}";
				throw new InvalidOperationException($"已指定的 Java {actual}。该实例需要 Java {requiredMajor}，请在设置中重新选择或清除该路径以启用自动安装。");
			}
			return (probePath == configured ? pinned.JavaPath : configured, requiredMajor);
		}

		List<JavaInstallation> found = await JavaLocator.ScanAsync();
		JavaInstallation? match = JavaLocator.MatchForMinecraftVersion(found, minecraftVersion, gameDir);
		return (match?.JavaPath, requiredMajor);
	}

	private static async Task<string> ResolveJavaPathAsync(AppConfig config, GameInstance instance, string minecraftVersion)
	{
		var (path, requiredMajor) = await FindLaunchJavaAsync(config, instance, minecraftVersion);
		if (path != null) return path;
		try
		{
			JavaInstallation installed = await new JavaRuntimeService(Outbound.Api, _ => { }).InstallAsync(requiredMajor);
			return installed.JavaPath;
		}
		catch (Exception ex) when (ex is not OperationCanceledException)
		{
			throw new InvalidOperationException(
				$"该实例需要 Java {requiredMajor}，自动安装失败：{ex.Message}。请重试或在设置中选择兼容的 Java。", ex);
		}
	}

	private static string AppendJvmArgument(string existing, string argument)
	{
		return string.IsNullOrWhiteSpace(existing) ? argument.Trim() : existing.Trim() + " " + argument.Trim();
	}
}
