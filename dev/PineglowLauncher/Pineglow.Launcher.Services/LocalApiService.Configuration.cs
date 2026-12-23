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
/// 配置读写与测试注入缝。
/// <para>
/// config.json 的读写、以及把待测路径重定向到临时目录的几个<b>测试缝</b>。
/// 生产路径不受测试缝影响：默认实现恒为真实 APPDATA 与游戏目录。
/// </para>
/// </summary>
public static partial class LocalApiService
{
	/* ================= 配置读写（全量落盘，与桌面端共用 config.json） ================= */

	// 存储根：恢复区 / 二分落盘 / 诊断报告。三者不再是三个独立可换的静态字段，
	// 而是宿主依赖里的一个不可分割值（StorageRoots）——
	// 旧写法允许"只换一个"，代价是漏换的那个往真实 %APPDATA% 里写（第 47 轮实测）。
	private static FileRecoveryService CreateRecoveryService() => new FileRecoveryService(Host.Dependencies.Roots.Recovery);

	// M2-1①：存档级可恢复删除。与文件恢复共用同一个根，但记录与数据放在 saves/ 子目录下，
	// 两套 ListAsync 天然互不可见（否则 Mod 恢复界面会看到它无法恢复的存档条目）。
	private static SaveRecoveryService CreateSaveRecoveryService() => new SaveRecoveryService(Host.Dependencies.Roots.Recovery);

	private static DiagnosticReportService CreateDiagnosticStore() => new DiagnosticReportService(Host.Dependencies.Roots.Diagnostics);

	private static BisectRecoveryStore CreateBisectStore() => new BisectRecoveryStore(Host.Dependencies.Roots.Bisect);

	/// <summary>
	/// 替换宿主依赖（**仅测试**，且宿主必须未运行）。返回的 scope 释放时恢复前一份。
	///
	/// <para>
	/// 参数是"变形函数"而不是一个现成的 <see cref="HostDependencies"/>，因为夹具经常只需要改一块：
	/// <c>OverrideHostDependenciesForTest(d => d.WithRoots(roots))</c> 读作"只换存储根"，
	/// 而写 <c>Production().WithRoots(...)</c> 会连配置存储也一起还原成生产 —— 那是夹具最容易犯的错。
	/// </para>
	/// <para>
	/// 这取代了原来四个独立 override （config store / recovery / bisect / diagnostic）。
	/// 只留一个入口的好处是：不存在"改了三个、忘了第四个"的中间状态。
	/// </para>
	/// </summary>
	internal static IDisposable OverrideHostDependenciesForTest(Func<HostDependencies, HostDependencies> mutate)
	{
		if (mutate == null) throw new ArgumentNullException(nameof(mutate));
		lock (ConfigGate)
		{
			HostDependencies previous = _host.Dependencies;
			HostDependencies next = mutate(previous)
				?? throw new InvalidOperationException("OverrideHostDependenciesForTest 的变形函数返回了 null");
			_host.ReplaceDependencies(next);
			return new HostDependenciesScope(previous);
		}
	}

	private sealed class HostDependenciesScope(HostDependencies previous) : IDisposable
	{
		private bool _disposed;

		public void Dispose()
		{
			if (_disposed) return;
			_disposed = true;
			lock (ConfigGate)
			{
				_host.ReplaceDependencies(previous);
			}
		}
	}

	/// <summary>当前宿主依赖（测试用来在既有基础上做变形）。</summary>
	internal static HostDependencies CurrentHostDependenciesForTest => _host.Dependencies;

	private static AppConfig LoadConfig()
	{
		lock (ConfigGate)
		{
			AppConfig config = Host.Dependencies.Store.Load();
			// v1.0.4 的 MCBBS 下线迁移：主线此前只回灌了 Normalize 与源列表，漏了加载链路的接线。
			// 旧配置里的 mcbbs（镜像已下线）在**读入时**迁到 bmclapi，并在同一把 ConfigGate 锁内写回一次；
			// 之后读到的值已等于新值，不会再触发任何写盘。比较用 Ordinal 而非 OrdinalIgnoreCase：
			// Normalize 的契约是"其余原样小写返回"，大小写不同同样属于需要落盘规范化的分裂状态。
			// 写回只走 SaveConfigOnly（只写 config.json，不碰凭据存储）：ConfigStore.LoadAsync 在任一
			// 凭据读取失败时会清空内存密钥，全量 Save 会把空值写回 SecretStore（空值 = 删除），
			// 误删与下载源迁移无关的凭据（2026-11-22 独立复验阻断项）。
			string normalizedSource = MirrorHelper.Normalize(config.DownloadSource);
			// 旧 config.json 没有"手动选过"标记：非 official 的值只能是用户自己选的，
			// 需要固化为手动选择（v1.0.11 起已无自动换源，不会再有程序代选的来源）。
			bool legacyManualSource = !config.DownloadSourceUserSelected
				&& !config.DownloadSourceAutoSelected
				&& !normalizedSource.Equals("official", StringComparison.OrdinalIgnoreCase);
			if (legacyManualSource) config.DownloadSourceUserSelected = true;
			if (!string.Equals(config.DownloadSource, normalizedSource, StringComparison.Ordinal))
			{
				config.DownloadSource = normalizedSource;
				try
				{
					Host.Dependencies.Store.SaveConfigOnly(config);
				}
				catch (Exception ex)
				{
					// 写回失败不影响本次读取：内存里已是新值，后续任何配置保存都会再落一次。
					LauncherLog.Warn("下载源迁移写回失败（本次读取仍按 " + normalizedSource + " 生效）：" + ex.Message);
				}
			}
			MirrorHelper.SelectedKey = normalizedSource;
			// T-59：同写当前 host 的域字段（请求路径按 host 读；静态保留兼容非请求路径）。
			Host.Domains.DownloadSourceKey = normalizedSource;
			return config;
		}
	}

	private static void SaveConfig(AppConfig config)
	{
		lock (ConfigGate)
		{
			MirrorHelper.SelectedKey = MirrorHelper.Normalize(config.DownloadSource);
			Host.Domains.DownloadSourceKey = MirrorHelper.SelectedKey;
			// 代理变化在此生效（候选 ⑤）：一次整组替换，不再有"换字段 + 延迟销毁"的窗口。
			Host.Dependencies.Http.ApplyProxy(OutboundHttp.ProxySettings.From(config));
			Host.Dependencies.Store.Save(config);
		}
	}

	/// <summary>只读请求的作用域：解析配置与（可选）实例，不执行任何写策略。</summary>
	private static RequestScope BeginReadScope(string? instanceId = null)
	{
		AppConfig config = LoadConfig();
		GameInstance? instance = instanceId == null ? null : RequireInstance(config, instanceId);
		return RequestScope.Read(config, instance, instanceId ?? string.Empty, ResolveGameDirectory(config, instance));
	}

	/// <summary>写请求的作用域：构造即执行两条写策略（二分定位禁区 + 并发启动守卫）。</summary>
	private static RequestScope BeginWriteScope(string instanceId, ScopeWording? wording = null, bool requireNoBisect = false)
	{
		RequestScope scope = BeginReadScope(instanceId);
		AppConfig config = scope.Config;
		GameInstance instance = scope.Instance!;
		string gameDir = scope.GameDirectory;
		return RequestScope.Write(config, instance, gameDir, wording, requireNoBisect);
	}

	private static string ResolveGameDirectory(AppConfig config, GameInstance? instance)
	{
		string dir = instance?.GameDirectory;
		if (string.IsNullOrWhiteSpace(dir))
		{
			dir = config.GameDirectory;
		}

		return string.IsNullOrWhiteSpace(dir) ? PlatformPaths.GetDefaultMinecraftDirectory() : dir;
	}

	private static GameInstance RequireInstance(AppConfig config, string instanceId)
	{
		return config.Instances.FirstOrDefault(x => x.Id == instanceId)
			?? throw new InvalidOperationException("实例不存在：" + instanceId);
	}

	private static async Task HandleUpdateConfigAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		JsonDocument body = await ReadBodyAsync(request);
		JsonElement root = body.RootElement;
		AppConfig config = LoadConfig();
		PatchConfig(config, root);
		SaveConfig(config);
		await WriteJsonAsync(response, 200, new { ok = true });
	}

	/// <summary>
	/// 实例级设置写入。配置是**按实例**存的，不像 `autoCloseOnExit` 那样是全局开关，
	/// 所以单开一个端点而不是塞进 `POST /api/config`。
	/// 空字符串 / 0 表示「跟随全局」，便于把实例从自定义值恢复为默认。
	/// </summary>
	private static async Task HandleUpdateInstanceSettingsAsync(HttpListenerRequest request, HttpListenerResponse response, string instanceId)
	{
		using JsonDocument body = await ReadBodyAsync(request);
		JsonElement root = body.RootElement;
		RequestScope scope = BeginWriteScope(instanceId, new ScopeWording
		{
			Busy = pid => $"该配置正在运行（进程 {pid}），请先退出游戏再修改设置。"
		});
		AppConfig config = scope.Config;
		GameInstance instance = scope.Instance!;

		string name = JsonUtil.GetString(root, "name")?.Trim();
		if (name != null)
		{
			if (string.IsNullOrWhiteSpace(name)) throw new InvalidOperationException("配置名称不能为空。");
			if (name.Length > 80) throw new InvalidOperationException("配置名称不能超过 80 个字符。");
			instance.Name = name;
		}

		string gameDirectory = JsonUtil.GetString(root, "gameDirectory");
		if (gameDirectory != null)
		{
			gameDirectory = gameDirectory.Trim();
			if (gameDirectory.Length == 0)
			{
				instance.GameDirectory = string.Empty;
			}
			else
			{
				if (!Path.IsPathFullyQualified(gameDirectory))
				{
					throw new InvalidOperationException("游戏目录必须是完整路径（例如 D:\\Games\\.minecraft）。");
				}
				instance.GameDirectory = Path.GetFullPath(gameDirectory);
			}
		}

		string javaPath = JsonUtil.GetString(root, "javaPath");
		if (javaPath != null)
		{
			javaPath = javaPath.Trim();
			if (javaPath.Length == 0)
			{
				instance.JavaPath = string.Empty;
			}
			else
			{
				if (!Path.IsPathFullyQualified(javaPath))
				{
					throw new InvalidOperationException("Java 路径必须是完整路径。");
				}
				string fullJava = Path.GetFullPath(javaPath);

				// T-52：与手选 Java（pick-java）同一口径。
				// 原来只查 File.Exists，任意 exe（如 notepad.exe）都能被存成 javaPath，
				// 直到点启动才报错。现在要求真的能跑 -version 识别出版本，
				// 且主版本与实例所需一致（实例未关联版本时只验可执行性）。
				//
				// 只在**值真的变了**时重验：前端设置抽屉每次保存都会回传当前 javaPath，
				// 若每次都跑 java -version，既慢，又会让“JDK 被卸了但用户只想改个名字”无法保存。
				// 旧值保持原样（启动路径已有兼容性检查与明确报错）。
				if (!string.Equals(instance.JavaPath, fullJava, StringComparison.OrdinalIgnoreCase))
				{
					JavaInstallation? installation = await JavaLocator.ResolvePickedAsync(fullJava, LauncherLog.Info);
					if (installation == null)
					{
						throw new InvalidOperationException(
							"所选文件不是可用的 Java：无法运行或识别不出版本。请选择 java.exe / javaw.exe，或清空此项以跟随全局设置。");
					}
					if (!string.IsNullOrWhiteSpace(instance.MinecraftVersion))
					{
						int required = JavaVersionMatcher.GetRequiredJavaMajor(instance.MinecraftVersion, ResolveGameDirectory(config, instance));
						if (!JavaVersionMatcher.IsCompatible(installation.VersionMajor, required))
						{
							throw new InvalidOperationException(
								$"所选 Java 为 Java {installation.VersionMajor}（{installation.VersionText}），但该实例需要 Java {required}。未保存，原配置保持不变。");
						}
					}
					instance.JavaPath = installation.JavaPath;
				}
				else
				{
					instance.JavaPath = fullJava;
				}
			}
		}

		if (root.TryGetProperty("maxMemoryMb", out JsonElement maxMemory) && maxMemory.ValueKind == JsonValueKind.Number)
		{
			int mb = maxMemory.GetInt32();
			if (mb < 0 || (mb > 0 && (mb < 512 || mb > 65536)))
			{
				throw new InvalidOperationException("内存必须在 512–65536 MB 之间，或设为 0 跟随全局。");
			}
			instance.MaxMemoryMb = mb;
		}

		if (root.TryGetProperty("useAutoMemory", out JsonElement useAuto))
		{
			if (useAuto.ValueKind == JsonValueKind.True) instance.UseAutoMemory = true;
			else if (useAuto.ValueKind == JsonValueKind.False) instance.UseAutoMemory = false;
		}

		if (root.TryGetProperty("windowWidth", out JsonElement width) && width.ValueKind == JsonValueKind.Number)
		{
			int w = width.GetInt32();
			if (w < 320 || w > 7680) throw new InvalidOperationException("窗口宽度必须在 320–7680 之间。");
			instance.WindowWidth = w;
		}
		if (root.TryGetProperty("windowHeight", out JsonElement height) && height.ValueKind == JsonValueKind.Number)
		{
			int h = height.GetInt32();
			if (h < 240 || h > 4320) throw new InvalidOperationException("窗口高度必须在 240–4320 之间。");
			instance.WindowHeight = h;
		}

		if (root.TryGetProperty("autoBackupOnExit", out JsonElement flag)
			&& (flag.ValueKind == JsonValueKind.True || flag.ValueKind == JsonValueKind.False))
		{
			instance.AutoBackupOnExit = flag.GetBoolean();
		}

		if (root.TryGetProperty("allowLaunchWithMissingAssets", out JsonElement allowAssets)
			&& (allowAssets.ValueKind == JsonValueKind.True || allowAssets.ValueKind == JsonValueKind.False))
		{
			instance.AllowLaunchWithMissingAssets = allowAssets.GetBoolean();
		}

		string serverAddress = JsonUtil.GetString(root, "serverAddress");
		if (serverAddress != null)
		{
			instance.ServerAddress = serverAddress.Trim();
		}
		if (root.TryGetProperty("serverPort", out JsonElement serverPort) && serverPort.ValueKind == JsonValueKind.Number)
		{
			int port = serverPort.GetInt32();
			if (port > 0 && port <= 65535) instance.ServerPort = port;
		}

		string notes = JsonUtil.GetString(root, "notes");
		if (notes != null)
		{
			instance.Notes = notes.Length > 2000 ? notes.Substring(0, 2000) : notes;
		}

		string jvmArgs = JsonUtil.GetString(root, "customJvmArgs");
		if (jvmArgs != null) instance.CustomJvmArgs = jvmArgs;
		string gameArgs = JsonUtil.GetString(root, "customGameArgs");
		if (gameArgs != null) instance.CustomGameArgs = gameArgs;

		SaveConfig(config);
		object summary = await BuildInstanceSummary(config, instance);
		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			instanceId,
			autoBackupOnExit = instance.AutoBackupOnExit,
			allowLaunchWithMissingAssets = instance.AllowLaunchWithMissingAssets,
			instance = summary
		});
	}

	private static void PatchConfig(AppConfig config, JsonElement root)
	{
		// BUG-04（IA-05）：选中实例持久化。只接受当前实例列表里真实存在的 id；
		// 空值 / 非字符串 / 不存在的 id 属调用方错误 → InvalidOperationException → HTTP 400
		// （HandleApiAsync 的既有映射）。校验放在改动任何其它字段之前：失败时内存配置与
		// 盘上配置都保持原样，不把同一请求里的其它字段半途落盘。
		if (root.ValueKind == JsonValueKind.Object && root.TryGetProperty("selectedInstanceId", out JsonElement selectedInstance))
		{
			if (selectedInstance.ValueKind != JsonValueKind.String)
			{
				throw new InvalidOperationException("selectedInstanceId 必须是字符串。");
			}
			string selectedInstanceId = selectedInstance.GetString() ?? string.Empty;
			if (string.IsNullOrWhiteSpace(selectedInstanceId)
				|| !config.Instances.Any(x => string.Equals(x.Id, selectedInstanceId, StringComparison.Ordinal)))
			{
				throw new InvalidOperationException("实例不存在：" + selectedInstanceId);
			}
			config.SelectedInstanceId = selectedInstanceId;
		}

		string GameDirectory = JsonUtil.GetString(root, "gameDirectory");
		if (GameDirectory != null) config.GameDirectory = GameDirectory;

		string javaPath = JsonUtil.GetString(root, "javaPath");
		if (javaPath != null) config.JavaPath = javaPath;

		// T-88：备份轮换配置（可配置：份数 1..500；容量按 GB 1..10000，存字节）。
		if (root.TryGetProperty("backupRetentionCount", out JsonElement retentionCount)
			&& retentionCount.ValueKind == JsonValueKind.Number && retentionCount.TryGetInt32(out int rc))
		{
			if (rc < 1 || rc > 500) throw new InvalidOperationException("备份保留份数必须在 1–500 之间。");
			config.BackupRetentionCount = rc;
		}
		if (root.TryGetProperty("backupRetentionMaxGb", out JsonElement retentionGb)
			&& retentionGb.ValueKind == JsonValueKind.Number && retentionGb.TryGetDouble(out double gb))
		{
			if (gb < 1 || gb > 10000) throw new InvalidOperationException("备份容量上限必须在 1–10000 GB 之间。");
			config.BackupRetentionMaxBytes = (long)Math.Round(gb * 1024d * 1024d * 1024d);
		}

		// v1.6.5：整合包导入上限（字节，1 MiB–16 GiB）。实现放在 ImportLimits 域文件里，
		// 这里只留一行接线，避免本文件越过 600 行拆分上限。
		ApplyImportMaxBytesPatch(config, root);

		string playerName = JsonUtil.GetString(root, "playerName");
		if (playerName != null) config.PlayerName = playerName;

		string selectedVersion = JsonUtil.GetString(root, "selectedVersion");
		if (selectedVersion != null) config.SelectedVersion = selectedVersion;

		string accountMode = JsonUtil.GetString(root, "accountMode");
		if (accountMode != null) config.AccountMode = accountMode;

		string serverHost = JsonUtil.GetString(root, "serverHost");
		if (serverHost != null) config.ServerHost = serverHost;

		string serverPort = JsonUtil.GetString(root, "serverPort");
		if (serverPort != null) config.ServerPort = serverPort;

		string curseForgeApiKey = JsonUtil.GetString(root, "curseForgeApiKey");
		if (curseForgeApiKey != null) config.CurseForgeApiKey = curseForgeApiKey;

		if (root.TryGetProperty("aiDiagnosisEnabled", out JsonElement aiEnabled) && aiEnabled.ValueKind == JsonValueKind.True)
		{
			config.AiDiagnosisEnabled = true;
		}
		else if (root.TryGetProperty("aiDiagnosisEnabled", out aiEnabled) && aiEnabled.ValueKind == JsonValueKind.False)
		{
			config.AiDiagnosisEnabled = false;
		}

		string selectedAiProviderId = JsonUtil.GetString(root, "selectedAiProviderId");
		if (selectedAiProviderId != null) config.SelectedAiProviderId = selectedAiProviderId;

		if (root.TryGetProperty("aiProviders", out JsonElement aiProvidersArr) && aiProvidersArr.ValueKind == JsonValueKind.Array)
		{
			PatchAiProviders(config, aiProvidersArr);
		}

		if (root.TryGetProperty("maxMemoryMb", out JsonElement maxMemory) && maxMemory.ValueKind == JsonValueKind.Number)
		{
			config.MaxMemoryMb = maxMemory.GetInt32();
		}

		if (root.TryGetProperty("useAutoMemory", out JsonElement useAuto) && useAuto.ValueKind == JsonValueKind.True)
		{
			config.UseAutoMemory = true;
		}
		else if (root.TryGetProperty("useAutoMemory", out useAuto) && useAuto.ValueKind == JsonValueKind.False)
		{
			config.UseAutoMemory = false;
		}

		if (root.TryGetProperty("windowWidth", out JsonElement width) && width.ValueKind == JsonValueKind.Number)
		{
			config.WindowWidth = width.GetInt32();
		}

		if (root.TryGetProperty("windowHeight", out JsonElement height) && height.ValueKind == JsonValueKind.Number)
		{
			config.WindowHeight = height.GetInt32();
		}

		if (root.TryGetProperty("useMirror", out JsonElement mirror) && mirror.ValueKind == JsonValueKind.True)
		{
			config.UseMirror = true;
		}
		else if (root.TryGetProperty("useMirror", out mirror) && mirror.ValueKind == JsonValueKind.False)
		{
			config.UseMirror = false;
		}

		// 代理设置
		string proxyHost = JsonUtil.GetString(root, "proxyHost");
		if (proxyHost != null) config.ProxyHost = proxyHost;

		string proxyUsername = JsonUtil.GetString(root, "proxyUsername");
		if (proxyUsername != null) config.ProxyUsername = proxyUsername;

		string proxyPassword = JsonUtil.GetString(root, "proxyPassword");
		if (!string.IsNullOrEmpty(proxyPassword)) config.ProxyPassword = proxyPassword;

		if (root.TryGetProperty("proxyPort", out JsonElement proxyPort) && proxyPort.ValueKind == JsonValueKind.Number)
		{
			config.ProxyPort = proxyPort.GetInt32();
		}

		if (root.TryGetProperty("proxyEnabled", out JsonElement proxyEnabled) && proxyEnabled.ValueKind == JsonValueKind.True)
		{
			config.ProxyEnabled = true;
		}
		else if (root.TryGetProperty("proxyEnabled", out proxyEnabled) && proxyEnabled.ValueKind == JsonValueKind.False)
		{
			config.ProxyEnabled = false;
		}

		// 快捷操作
		if (root.TryGetProperty("minimizeOnLaunch", out JsonElement minimizeOnLaunch) && minimizeOnLaunch.ValueKind == JsonValueKind.True)
		{
			config.MinimizeOnLaunch = true;
		}
		else if (root.TryGetProperty("minimizeOnLaunch", out minimizeOnLaunch) && minimizeOnLaunch.ValueKind == JsonValueKind.False)
		{
			config.MinimizeOnLaunch = false;
		}

		if (root.TryGetProperty("autoCloseOnExit", out JsonElement autoCloseOnExit) && autoCloseOnExit.ValueKind == JsonValueKind.True)
		{
			config.AutoCloseOnExit = true;
		}
		else if (root.TryGetProperty("autoCloseOnExit", out autoCloseOnExit) && autoCloseOnExit.ValueKind == JsonValueKind.False)
		{
			config.AutoCloseOnExit = false;
		}

		// R2-02：新闻图片 fake-ip 兼容开关。严格 bool 语义：
		//   - 字段为 true  → 开启
		//   - 字段为 false → 关闭
		//   - 字段缺失/字符串/数字/null → 不改变旧值（避免前端/旧数据误触发开启）
		if (root.TryGetProperty("newsFakeIpCompat", out JsonElement newsFakeIp) && newsFakeIp.ValueKind == JsonValueKind.True)
		{
			config.NewsFakeIpCompat = true;
		}
		else if (root.TryGetProperty("newsFakeIpCompat", out newsFakeIp) && newsFakeIp.ValueKind == JsonValueKind.False)
		{
			config.NewsFakeIpCompat = false;
		}

		// v1.6.2：模组本地化配置（密钥经 SecretStore 单独存储，不写入 config.json 且不进日志）
		if (root.TryGetProperty("translationEnabled", out JsonElement transEn)
			&& (transEn.ValueKind == JsonValueKind.True || transEn.ValueKind == JsonValueKind.False))
			config.TranslationEnabled = transEn.GetBoolean();
		string? transProvider = JsonUtil.GetString(root, "translationProvider");
		if (transProvider != null)
			config.TranslationProvider = transProvider.Trim().Equals("baidu", StringComparison.OrdinalIgnoreCase) ? "baidu" : "glossary";
		string? transAppId = JsonUtil.GetString(root, "translationAppId");
		if (transAppId != null) config.TranslationAppId = transAppId.Trim();
		string? transKey = JsonUtil.GetString(root, "translationApiKey");
		if (transKey != null && (!string.IsNullOrEmpty(transKey) || (root.TryGetProperty("clearTranslationApiKey", out JsonElement clr) && clr.ValueKind == JsonValueKind.True)))
			SecretStore.Save(TranslationService.SecretKeyName, transKey.Trim());

		// v1.6.5：外观（深浅 + 强调色）随既有 updateConfig 补丁落盘，不新增端点。
		PatchAppearance(config, root);
	}

	/// <summary>
	/// 整体替换 AI 提供商列表并按 id 合并密钥：
	/// 请求数组顺序即最终顺序；未带 apiKey 的项保留 SecretStore 已有值；请求中缺失的旧 id 视为删除并清理密钥。
	/// </summary>
	private static void PatchAiProviders(AppConfig config, JsonElement arr)
	{
		HashSet<string> incoming = new HashSet<string>();
		List<AiProviderProfile> next = new List<AiProviderProfile>();
		Dictionary<string, AiProviderProfile> existing = config.AiProviders.ToDictionary(p => p.Id, StringComparer.Ordinal);

		foreach (JsonElement item in arr.EnumerateArray())
		{
			string id = JsonUtil.GetString(item, "id");
			if (string.IsNullOrWhiteSpace(id))
			{
				id = Guid.NewGuid().ToString("N");
			}
			incoming.Add(id);

			string name = JsonUtil.GetString(item, "name");
			string baseUrl = JsonUtil.GetString(item, "baseUrl");
			string model = JsonUtil.GetString(item, "model");
			string apiKey = JsonUtil.GetString(item, "apiKey");

			AiProviderProfile profile;
			if (existing.TryGetValue(id, out AiProviderProfile found))
			{
				profile = found;
			}
			else
			{
				profile = new AiProviderProfile { Id = id };
			}
			if (name != null) profile.Name = name;
			if (baseUrl != null) profile.BaseUrl = baseUrl;
			if (model != null) profile.Model = model;
			if (apiKey != null)
			{
				profile.ApiKey = apiKey;
				SecretStore.Save("AiKey_" + id, apiKey);
			}
			next.Add(profile);
		}

		// 处理被删除的旧项：清理密钥
		foreach (AiProviderProfile old in config.AiProviders)
		{
			if (!incoming.Contains(old.Id))
			{
				SecretStore.Save("AiKey_" + old.Id, string.Empty);
			}
		}

		config.AiProviders = next;

		// 若当前选中项被删除，则置空
		if (!string.IsNullOrEmpty(config.SelectedAiProviderId) && !incoming.Contains(config.SelectedAiProviderId))
		{
			config.SelectedAiProviderId = string.Empty;
		}

		// 无选中项时自动选中第一个提供商，保证新增首个提供商后即为当前
		if (string.IsNullOrEmpty(config.SelectedAiProviderId) && next.Count > 0)
		{
			config.SelectedAiProviderId = next[0].Id;
		}
	}
}
