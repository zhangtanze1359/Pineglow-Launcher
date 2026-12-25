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
/// 实例生命周期。
/// <para>
/// 实例的读、建、删、重新挂载，以及实例摘要的组装。
/// </para>
/// </summary>
public static partial class LocalApiService
{
	/* ================= API handlers ================= */

	private static async Task HandleGetStateAsync(HttpListenerResponse response)
	{
		AppConfig config = LoadConfig();
		List<object> instances = config.Instances.Select(x => BuildInstanceSummary(config, x).GetAwaiter().GetResult()).ToList();
		await WriteJsonAsync(response, 200, new
		{
			version = LauncherService.LauncherVersion,
			schemaVersion = AppConfig.CurrentSchemaVersion,
			pid = Environment.ProcessId,
			config = new
			{
				schemaVersion = config.SchemaVersion,
				config.GameDirectory,
				config.JavaPath,
				config.PlayerName,
				config.MaxMemoryMb,
				config.UseAutoMemory,
				config.WindowWidth,
				config.WindowHeight,
				config.ServerHost,
				config.ServerPort,
				config.UseMirror,
				downloadSource = MirrorHelper.Normalize(config.DownloadSource),
				config.ProxyEnabled,
				config.ProxyHost,
				config.ProxyPort,
				config.ProxyUsername,
				proxyPasswordConfigured = !string.IsNullOrEmpty(config.ProxyPassword),
				config.MinimizeOnLaunch,
				config.AutoCloseOnExit,
				// R2-02：新闻图片 fake-ip 兼容开关（默认 false，fail closed）
				config.NewsFakeIpCompat,
				config.TranslationEnabled,
				appearance = AppearanceConfig.ToApiState(config.Appearance),
				translationProvider = string.IsNullOrWhiteSpace(config.TranslationProvider) ? "glossary" : config.TranslationProvider,
				config.TranslationAppId,
				translationApiKeyConfigured = TranslationService.IsApiKeyConfigured(),
				config.SelectedVersion,
				curseForgeApiKeyConfigured = !string.IsNullOrEmpty(config.CurseForgeApiKey),
				config.SelectedInstanceId,
				config.SelectedAccountId,
				config.AccountMode,
				config.AiDiagnosisEnabled,
				selectedAiProviderId = config.SelectedAiProviderId,
				aiProviders = config.AiProviders.Select(p => new
				{
					p.Id,
					p.Name,
					p.BaseUrl,
					p.Model,
					keyConfigured = !string.IsNullOrEmpty(p.ApiKey)
				})
			},
			instances,
			accounts = config.Accounts.Select(BuildAccountSummary),
			java = JavaLocator.ScanAsync(null).GetAwaiter().GetResult(),
			systemTheme = SystemThemeService.GetCurrent()
		});
	}

	private static async Task HandleListInstancesAsync(HttpListenerResponse response)
	{
		AppConfig config = LoadConfig();
		List<object> instances = config.Instances.Select(x => BuildInstanceSummary(config, x).GetAwaiter().GetResult()).ToList();
		await WriteJsonAsync(response, 200, new { instances, selectedInstanceId = config.SelectedInstanceId });
	}

	private static async Task<object> BuildInstanceSummary(AppConfig config, GameInstance instance)
	{
		string gameDir = ResolveGameDirectory(config, instance);
		int savesCount = 0;
		int modsCount = 0;
		int resourcePacksCount = 0;
		int shaderPacksCount = 0;
		try
		{
			savesCount = new SaveService(gameDir).GetSaves(instance).Count;
		}
		catch
		{
		}

		try
		{
			modsCount = (await new ModService(gameDir).GetModsAsync(instance)).Count;
		}
		catch
		{
		}

		try
		{
			resourcePacksCount = new ResourcePackService(gameDir).GetResourcePacks(instance).Count;
		}
		catch
		{
		}

		try
		{
			shaderPacksCount = new ShaderPackService(gameDir).GetPacks(instance).Count;
		}
		catch
		{
		}

		// MR03：同一游戏目录被多个实例共用时，移除确认必须提示"数据仍被其他实例使用"。
		bool sharedGameDirectory = config.Instances.Any(x => !ReferenceEquals(x, instance)
			&& string.Equals(ResolveGameDirectory(config, x), gameDir, StringComparison.OrdinalIgnoreCase));

		return new
		{
			instance.Id,
			instance.Name,
			instance.MinecraftVersion,
			gameDirectory = gameDir,
			sharedGameDirectory,
			instance.JavaPath,
			instance.MaxMemoryMb,
			instance.UseAutoMemory,
			instance.AllowLaunchWithMissingAssets,
			instance.WindowWidth,
			instance.WindowHeight,
			instance.ServerAddress,
			instance.ServerPort,
			instance.AccountMode,
			instance.LoaderType,
			instance.LoaderVersion,
			instance.BaseMinecraftVersion,
			instance.LastLaunchTime,
			instance.TotalPlaySeconds,
			instance.PlayCount,
			instance.Notes,
			instance.CustomJvmArgs,
			instance.CustomGameArgs,
			instance.AutoBackupOnExit,
			instance.Modpack,
			savesCount,
			modsCount,
			resourcePacksCount,
			shaderPacksCount,
			versions = VersionResolver.ListLocalVersions(gameDir)
		};
	}

	/// <summary>
	/// 复制配置：只复制配置项，**不复制游戏文件**，因此新配置与原配置共用
	/// <see cref="GameInstance.GameDirectory"/>（存档、Mod、资源包都共享）。
	/// 用于「同一份存档，不同内存/Java/窗口设置」这种常见场景。
	/// </summary>
	private static async Task HandleDuplicateInstanceAsync(HttpListenerRequest request, HttpListenerResponse response, string instanceId)
	{
		JsonDocument body = await ReadBodyAsync(request);
		string requestedName = JsonUtil.GetString(body.RootElement, "name")?.Trim() ?? string.Empty;

		RequestScope scope = BeginReadScope(instanceId);
		AppConfig config = scope.Config;
		GameInstance source = scope.Instance!;
		GameInstance duplicate = InstanceService.DuplicateInstance(source);
		duplicate.Name = MakeUniqueInstanceName(
			config,
			string.IsNullOrWhiteSpace(requestedName) ? duplicate.Name : requestedName);
		config.Instances.Add(duplicate);
		config.SelectedInstanceId = duplicate.Id;
		SaveConfig(config);
		object summary = await BuildInstanceSummary(config, duplicate);
		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			instance = summary,
			sharedGameDirectory = true,
			sourceInstanceId = source.Id
		});
	}

	/// <summary>按版本元数据补齐缺失的 client / libraries / assets（官方渠道）。</summary>
	private static async Task HandleRepairInstanceAsync(HttpListenerResponse response, string instanceId)
	{
		RequestScope scope = BeginWriteScope(instanceId, new ScopeWording
		{
			Busy = pid => $"该配置正在运行（进程 {pid}），请先退出游戏再修复运行文件。"
		});
		GameInstance instance = scope.Instance!;
		if (string.IsNullOrWhiteSpace(instance.MinecraftVersion))
		{
			throw new InvalidOperationException("该配置还没有关联游戏版本，无法修复。请先安装一个版本。");
		}
		using CancellationTokenSource cts = new CancellationTokenSource(TimeSpan.FromMinutes(10));
		await new MinecraftDownloader(Outbound.Api, LauncherLog.Info)
			.RepairInstalledVersionAsync(scope.GameDirectory, instance.MinecraftVersion, cts.Token);
		await WriteJsonAsync(response, 200, new { ok = true, instanceId, versionId = instance.MinecraftVersion });
	}

	/// <summary>v1.6.2：按 asset index 只补缺失 objects，立即返回后台任务，进度用 GET 同路径查询。</summary>
	private static async Task HandleRepairAssetsAsync(HttpListenerResponse response, string instanceId)
	{
		RequestScope scope = BeginWriteScope(instanceId, new ScopeWording
		{
			Busy = pid => $"该配置正在运行（进程 {pid}），请先退出游戏再修复资源文件。"
		});
		GameInstance instance = scope.Instance!;
		if (string.IsNullOrWhiteSpace(instance.MinecraftVersion))
			throw new InvalidOperationException("该配置还没有关联游戏版本，无法修复资源。请先安装一个版本。");
		if (!Directory.Exists(scope.GameDirectory))
			throw new InvalidOperationException("游戏目录不存在：" + scope.GameDirectory);

		DownloadSource source = MirrorHelper.CurrentSource;
		AssetRepairStatus job = AssetRepairService.Start(instanceId, scope.GameDirectory, instance.MinecraftVersion, Outbound.Api, source, LauncherLog.Info);
		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			instanceId,
			taskId = job.TaskId,
			state = job.State,
			total = job.Total,
			completed = job.Completed,
			failed = job.Failed
		});
	}

	private static async Task HandleAssetRepairStatusAsync(HttpListenerRequest request, HttpListenerResponse response, string instanceId)
	{
		_ = BeginReadScope(instanceId);
		string? taskId = request.QueryString["taskId"];
		AssetRepairStatus? job = AssetRepairService.GetStatus(instanceId, taskId);
		if (job == null)
		{
			await WriteJsonAsync(response, 404, new { ok = false, message = "没有找到资源修复任务" });
			return;
		}

		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			instanceId,
			taskId = job.TaskId,
			state = job.State,
			total = job.Total,
			completed = job.Completed,
			failed = job.Failed,
			missingAfter = job.MissingAfter,
			message = job.Message,
			done = job.Done
		});
	}

	private static async Task HandleOpenInstanceDirectoryAsync(HttpListenerResponse response, string instanceId)
	{
		RequestScope scope = BeginReadScope(instanceId);
		string dir = scope.GameDirectory;
		if (!Directory.Exists(dir))
		{
			await WriteJsonAsync(response, 400, new { ok = false, message = "游戏目录不存在：" + dir, path = dir });
			return;
		}
		try
		{
			if (OperatingSystem.IsWindows())
			{
				Process.Start(new ProcessStartInfo { FileName = "explorer.exe", Arguments = "\"" + dir + "\"", UseShellExecute = true });
			}
			else
			{
				Process.Start(new ProcessStartInfo { FileName = "xdg-open", Arguments = dir, UseShellExecute = true });
			}
			await WriteJsonAsync(response, 200, new { ok = true, path = dir });
		}
		catch (Exception ex)
		{
			await WriteJsonAsync(response, 500, new { ok = false, message = ex.Message, path = dir });
		}
	}

	private static string MakeUniqueInstanceName(AppConfig config, string baseName)
	{
		string name = string.IsNullOrWhiteSpace(baseName) ? "游戏配置 副本" : baseName.Trim();
		if (!config.Instances.Any(x => string.Equals(x.Name, name, StringComparison.OrdinalIgnoreCase)))
		{
			return name;
		}
		for (int i = 2; i < 1000; i++)
		{
			string candidate = $"{name} ({i})";
			if (!config.Instances.Any(x => string.Equals(x.Name, candidate, StringComparison.OrdinalIgnoreCase)))
			{
				return candidate;
			}
		}
		return name;
	}

	private static async Task HandleInstanceDetailAsync(HttpListenerResponse response, string instanceId)
	{
		RequestScope scope = BeginReadScope(instanceId);
		AppConfig config = scope.Config;
		GameInstance instance = scope.Instance!;
		object summary = await BuildInstanceSummary(config, instance);
		await WriteJsonAsync(response, 200, new { instance = summary, selectedInstanceId = config.SelectedInstanceId });
	}

	private static async Task HandleCreateInstanceAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		JsonDocument body = await ReadBodyAsync(request);
		string name = JsonUtil.GetString(body.RootElement, "name")?.Trim();
		string version = JsonUtil.GetString(body.RootElement, "version")?.Trim();

		// t89：空名/重名都回显式 400 + 中文 message（抛异常会被中央 catch 映射成 500，语义不准）。
		// 文案不含内部路径/PID，沿用项目既有约定。
		if (string.IsNullOrWhiteSpace(name))
		{
			await WriteJsonAsync(response, 400, new { ok = false, message = "实例名称不能为空" });
			return;
		}

		AppConfig config = LoadConfig();

		// 判重必须在 Add 之前：被拒时不得新增条目，也不得改 SelectedInstanceId。
		// 比较只做 Trim + ToUpperInvariant（不改变存储与显示的大小写，只用于判重）。
		string nameKey = name.ToUpperInvariant();
		bool duplicated = config.Instances.Any(x =>
			string.Equals((x.Name ?? string.Empty).Trim().ToUpperInvariant(), nameKey, StringComparison.Ordinal));
		if (duplicated)
		{
			await WriteJsonAsync(response, 400, new { ok = false, message = "实例名称已存在" });
			return;
		}

		GameInstance instance = InstanceService.CreateDefault(string.IsNullOrWhiteSpace(version) ? null : version, PlatformPaths.GetDefaultMinecraftDirectory());
		instance.Name = name;
		config.Instances.Add(instance);
		config.SelectedInstanceId = instance.Id;
		SaveConfig(config);
		object summary = await BuildInstanceSummary(config, instance);
		// selectedInstanceId 一起回给前端：前端只读这个值，不自己猜。
		await WriteJsonAsync(response, 200, new { ok = true, instance = summary, selectedInstanceId = config.SelectedInstanceId });
	}

	/// <summary>
	/// MR03：仅把实例"从列表移除" —— 只删除配置记录，**不删除任何游戏文件**。
	/// 游戏目录、存档、Mod、资源包、光影全部原样保留，之后可用 <c>/api/instances/register</c> 挂回。
	/// 活动状态保护：正在进行 Mod 二分定位的实例必须先结束定位，否则会留下无主的 Bisect 会话
	/// （文件半禁用、恢复依据随后丢失，见 MR06/MR07）。
	/// </summary>
	private static async Task HandleDeleteInstanceAsync(HttpListenerResponse response, string instanceId)
	{
		RequestScope scope = BeginWriteScope(instanceId, requireNoBisect: true, wording: new ScopeWording
		{
			Busy = pid => $"该实例正在运行（进程 {pid}），请先退出游戏，再把它从列表移除。",
			Bisect = "该实例正在进行 Mod 二分定位，请先「放弃」或结束定位，再把它从列表移除。",
		});
		AppConfig config = scope.Config;
		GameInstance instance = scope.Instance!;
		string gameDir = scope.GameDirectory;
		int savesCount = 0;
		try
		{
			savesCount = new SaveService(gameDir).GetSaves(instance).Count;
		}
		catch
		{
		}

		bool sharedDirectory = config.Instances.Any(x => x.Id != instanceId
			&& string.Equals(ResolveGameDirectory(config, x), gameDir, StringComparison.OrdinalIgnoreCase));

		// 只改配置：此处不存在任何 File/Directory 写操作。
		config.Instances.RemoveAll(x => x.Id == instanceId);
		if (config.SelectedInstanceId == instanceId)
		{
			config.SelectedInstanceId = config.Instances.FirstOrDefault()?.Id ?? string.Empty;
		}

		SaveConfig(config);
		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			removedId = instance.Id,
			removedName = instance.Name,
			gameDirectory = gameDir,
			savesCount,
			sharedDirectory,
			keptFiles = true,
			selectedInstanceId = config.SelectedInstanceId
		});
	}

	/// <summary>
	/// MR03：把磁盘上已存在的游戏目录重新挂回实例列表。
	/// 只新增配置记录，**不创建、不移动、不删除任何文件**；已存在的存档与 Mod 原样可见。
	/// </summary>
	private static async Task HandleRegisterInstanceAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		JsonDocument body = await ReadBodyAsync(request);
		string rawDir = JsonUtil.GetString(body.RootElement, "gameDirectory")?.Trim() ?? string.Empty;
		string name = JsonUtil.GetString(body.RootElement, "name")?.Trim() ?? string.Empty;
		string version = JsonUtil.GetString(body.RootElement, "minecraftVersion")?.Trim() ?? string.Empty;
		// S1-02：从他家启动器接管时，把识别出的加载器一起带进实例配置，
		// 否则用户接管了 Fabric/Forge 实例却显示「原版」，启动前检查也会按原版判断。
		string loaderType = JsonUtil.GetString(body.RootElement, "loaderType")?.Trim() ?? string.Empty;
		string loaderVersion = JsonUtil.GetString(body.RootElement, "loaderVersion")?.Trim() ?? string.Empty;

		if (string.IsNullOrWhiteSpace(rawDir))
		{
			throw new InvalidOperationException("请填写要挂回的游戏目录");
		}

		string fullDir;
		try
		{
			fullDir = Path.GetFullPath(rawDir);
		}
		catch (Exception)
		{
			throw new InvalidOperationException("游戏目录路径无效：" + rawDir);
		}

		if (!Directory.Exists(fullDir))
		{
			throw new InvalidOperationException("目录不存在，无法挂回：" + fullDir);
		}

		AppConfig config = LoadConfig();
		bool duplicate = config.Instances.Any(x => string.Equals(
			SafeFullPath(x.GameDirectory), fullDir, StringComparison.OrdinalIgnoreCase));
		if (duplicate)
		{
			throw new InvalidOperationException("该目录已在实例列表中，无需重复添加：" + fullDir);
		}

		GameInstance instance = InstanceService.CreateDefault(
			string.IsNullOrWhiteSpace(version) ? null : version, fullDir);
		instance.GameDirectory = fullDir;
		if (!string.IsNullOrWhiteSpace(name))
		{
			instance.Name = name;
		}
		if (!string.IsNullOrWhiteSpace(loaderType))
		{
			string loader = loaderType.Trim();
			if (loader.Equals("Vanilla", StringComparison.OrdinalIgnoreCase) || loader.Equals("原版", StringComparison.OrdinalIgnoreCase))
			{
				instance.LoaderType = "Vanilla";
				instance.LoaderVersion = string.Empty;
			}
			else if (ModLoaderInfo.TryParse(loader, out ModLoaderKind loaderKind))
			{
				instance.LoaderType = ModLoaderInfo.DisplayName(loaderKind);
				instance.LoaderVersion = loaderVersion;
			}
			else
			{
				throw new InvalidOperationException("不认识的加载器类型：" + loaderType);
			}
		}

		// 只改配置：此处不存在任何 File/Directory 写操作。
		config.Instances.Add(instance);
		config.SelectedInstanceId = instance.Id;
		SaveConfig(config);

		object summary = await BuildInstanceSummary(config, instance);
		await WriteJsonAsync(response, 200, new { ok = true, instance = summary, registeredExistingDirectory = true });
	}

	/// <summary>
	/// 把一个实例导出成 `.mcm` 包（instance.json + mods/config/资源包/光影/存档/options）。
	/// 响应体直接流式返回文件，不把整包读进内存；临时文件在 finally 里清理。
	/// </summary>
	private static async Task HandleExportInstanceAsync(HttpListenerResponse response, string instanceId)
	{
		AppConfig config = LoadConfig();
		GameInstance? instance = config.Instances.FirstOrDefault(x => x.Id == instanceId);
		if (instance == null)
		{
			await WriteJsonAsync(response, 404, new
			{
				ok = false,
				code = "instance_not_found",
				error = "实例不存在：" + instanceId
			});
			return;
		}

		string fileName = InstancePackService.SanitizeFileName(instance.Name)
			+ "-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".mcm";
		string tempPath = Path.Combine(Path.GetTempPath(), "pineglow-export-" + Guid.NewGuid().ToString("N") + ".mcm");
		try
		{
			InstancePackService packService = new InstancePackService(Outbound.Api, ResolveGameDirectory(config, instance), _ => { });
			await packService.ExportInstanceAsync(instance, tempPath);

			// 中文文件名不能直接写进 HTTP 头：ASCII 回退给老客户端，filename* 给现代浏览器。
			string asciiName = Regex.Replace(fileName, @"[^\x20-\x7E]", "_").Replace("\"", "'");
			response.StatusCode = 200;
			response.ContentType = "application/zip";
			response.Headers["Content-Disposition"] = "attachment; filename=\"" + asciiName
				+ "\"; filename*=UTF-8''" + Uri.EscapeDataString(fileName);
			response.Headers["X-Content-Type-Options"] = "nosniff";
			response.Headers["Cache-Control"] = "no-store";
			response.ContentLength64 = new FileInfo(tempPath).Length;
			await using FileStream stream = File.OpenRead(tempPath);
			await stream.CopyToAsync(response.OutputStream);
		}
		finally
		{
			try
			{
				if (File.Exists(tempPath)) File.Delete(tempPath);
			}
			catch (Exception ex)
			{
				// 清理失败不能遮住已经发出去的响应，但也不能静默：残留的 .mcm 会占着
				// 临时目录，且这是「导出后残留」唯一能追的痕迹。
				Debug.WriteLine("[LocalApi] export temp cleanup failed: " + tempPath + " — " + ex.Message);
			}
		}
	}

	/// <summary>
	/// T-85：把一个实例导出成 Modrinth .mrpack（modrinth.index.json + overrides/）。
	/// 与 .mcm 导出同一流式形状：写临时文件 → 附件返回 → finally 清理。
	/// </summary>
	private static async Task HandleExportModrinthPackAsync(HttpListenerResponse response, string instanceId)
	{
		AppConfig config = LoadConfig();
		GameInstance? instance = config.Instances.FirstOrDefault(x => x.Id == instanceId);
		if (instance == null)
		{
			await WriteJsonAsync(response, 404, new { ok = false, code = "instance_not_found", error = "实例不存在：" + instanceId });
			return;
		}

		string fileName = InstancePackService.SanitizeFileName(instance.Name)
			+ "-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".mrpack";
		string tempPath = Path.Combine(Path.GetTempPath(), "pineglow-export-" + Guid.NewGuid().ToString("N") + ".mrpack");
		try
		{
			InstancePackService packService = new InstancePackService(Outbound.Api, ResolveGameDirectory(config, instance), _ => { });
			await packService.ExportModrinthPackAsync(instance, tempPath);
			string asciiName = Regex.Replace(fileName, @"[^\x20-\x7E]", "_").Replace("\"", "'");
			response.StatusCode = 200;
			response.ContentType = "application/zip";
			response.Headers["Content-Disposition"] = "attachment; filename=\"" + asciiName
				+ "\"; filename*=UTF-8''" + Uri.EscapeDataString(fileName);
			response.Headers["X-Content-Type-Options"] = "nosniff";
			response.Headers["Cache-Control"] = "no-store";
			response.ContentLength64 = new FileInfo(tempPath).Length;
			await using FileStream stream = File.OpenRead(tempPath);
			await stream.CopyToAsync(response.OutputStream);
		}
		finally
		{
			try { if (File.Exists(tempPath)) File.Delete(tempPath); }
			catch (Exception ex) { Debug.WriteLine("[LocalApi] mrpack export temp cleanup failed: " + tempPath + " — " + ex.Message); }
		}
	}

	private static string SafeFullPath(string? path)
	{
		if (string.IsNullOrWhiteSpace(path))
		{
			return string.Empty;
		}

		try
		{
			return Path.GetFullPath(path);
		}
		catch
		{
			return path;
		}
	}
}
