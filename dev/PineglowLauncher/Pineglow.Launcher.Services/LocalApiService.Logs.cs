using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// T-29 只读日志查看器与打开日志目录。
/// <para>
/// 安全约束：
///   - 只读访问已知日志目录（启动器 <c>logs/launcher-*.log</c> 与游戏实例 <c>logs/latest.log</c>），
///     绝不接受客户端传入任意文件路径、绝不写入或创建任何文件；
///   - 路径链与重解析点由 <see cref="LogTailService"/> + <see cref="PathSafetyGuard"/> 守卫；
///   - 读取接口自身不写 <see cref="LauncherLog"/>，避免刷新/自动跟随启动器日志时产生自循环噪音。
/// </para>
/// </summary>
public static partial class LocalApiService
{
	private static readonly string[] ForbiddenLogPathParams = { "path", "file", "dir", "filename", "filepath" };

	/// <summary>测试缝：隔离启动器日志目录，不污染真实 %APPDATA% 与全局 LauncherLog 单例。</summary>
	internal static Func<string>? LauncherLogDirectoryOverrideForTest { get; set; }

	/// <summary>测试缝：覆盖超大日志阈值，便于路由测试用小文件确定性验证 oversized 状态。</summary>
	internal static long? LogOversizedLimitOverrideForTest { get; set; }

	/// <summary>测试缝：覆盖尾部读取字节窗口上限，便于确定性验证 truncated 状态。</summary>
	internal static int? LogMaxReadBytesOverrideForTest { get; set; }

	private static string ResolveLauncherLogDirectory()
	{
		Func<string>? over = LauncherLogDirectoryOverrideForTest;
		return over != null ? (over() ?? string.Empty) : LauncherLog.GetLogDirectory();
	}

	private static async Task HandleGetLogTailAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		// 显式拒绝任何自定义路径参数（防止调用方尝试路径穿越或任意文件读取）。
		foreach (string? key in request.QueryString.AllKeys)
		{
			if (string.IsNullOrEmpty(key)) continue;
			if (ForbiddenLogPathParams.Contains(key, StringComparer.OrdinalIgnoreCase))
			{
				await SafeWriteJsonAsync(response, 400, new
				{
					ok = false,
					error = "不接受自定义路径参数；仅支持固定日志来源（launcher / game）。"
				});
				return;
			}
		}

		string instanceId = (request.QueryString["instanceId"] ?? string.Empty).Trim();
		string rawSource = (request.QueryString["source"] ?? string.Empty).Trim().ToLowerInvariant();
		string source = string.IsNullOrEmpty(rawSource)
			? (string.IsNullOrEmpty(instanceId) ? "launcher" : "game")
			: rawSource;

		if (source != "launcher" && source != "game")
		{
			await SafeWriteJsonAsync(response, 400, new
			{
				ok = false,
				error = "source 只支持 launcher 或 game。"
			});
			return;
		}

		int limit = LogTailService.DefaultLines;
		string rawLines = (request.QueryString["lines"] ?? string.Empty).Trim();
		if (!string.IsNullOrEmpty(rawLines))
		{
			if (!int.TryParse(rawLines, out int parsedLines) || parsedLines <= 0)
			{
				await SafeWriteJsonAsync(response, 400, new
				{
					ok = false,
					error = "lines 必须是大于 0 的整数。"
				});
				return;
			}
			limit = Math.Min(parsedLines, LogTailService.MaxLines);
		}

		string rawLevel = request.QueryString["level"] ?? string.Empty;
		if (!LogTailService.TryNormalizeLevel(rawLevel, out string level))
		{
			await SafeWriteJsonAsync(response, 400, new
			{
				ok = false,
				error = "level 只支持 ALL / INFO / WARN / ERROR。"
			});
			return;
		}

		string query = (request.QueryString["q"] ?? request.QueryString["keyword"] ?? string.Empty).Trim();
		if (query.Length > LogTailService.MaxQueryLength)
		{
			await SafeWriteJsonAsync(response, 400, new
			{
				ok = false,
				error = $"关键字长度不能超过 {LogTailService.MaxQueryLength} 个字符。"
			});
			return;
		}

		string rawIncludeOversized = (request.QueryString["includeOversizedTail"] ?? string.Empty).Trim();
		bool includeOversizedTail = string.Equals(rawIncludeOversized, "1", StringComparison.Ordinal)
			|| string.Equals(rawIncludeOversized, "true", StringComparison.OrdinalIgnoreCase);

		int maxReadBytes = LogMaxReadBytesOverrideForTest ?? LogTailService.DefaultMaxReadBytes;
		long oversizedLimitBytes = LogOversizedLimitOverrideForTest ?? LogTailService.DefaultOversizedLimitBytes;

		string resolvedInstanceId = string.Empty;
		string resolvedInstanceName = string.Empty;
		LogTailResult result;

		if (source == "launcher")
		{
			string logDir = ResolveLauncherLogDirectory();
			(string? logFile, string? dirSafetyError) = LogTailService.ResolveLauncherLogFile(logDir);
			if (!string.IsNullOrEmpty(dirSafetyError))
			{
				await SafeWriteJsonAsync(response, 403, new { ok = false, error = dirSafetyError });
				return;
			}

			result = LogTailService.ReadTail(
				logDir,
				logFile,
				limit,
				level,
				query,
				includeOversizedTail,
				maxReadBytes,
				oversizedLimitBytes);
		}
		else
		{
			if (instanceId.Contains("..", StringComparison.Ordinal)
				|| instanceId.IndexOfAny(new[] { '/', '\\', '\0' }) >= 0)
			{
				await SafeWriteJsonAsync(response, 400, new { ok = false, error = "非法的实例标识。" });
				return;
			}

			AppConfig config = LoadConfig();
			GameInstance? instance = null;
			if (!string.IsNullOrEmpty(instanceId))
			{
				instance = config.Instances.FirstOrDefault(x => string.Equals(x.Id, instanceId, StringComparison.Ordinal));
				if (instance == null)
				{
					await SafeWriteJsonAsync(response, 404, new { ok = false, error = "实例不存在：" + instanceId });
					return;
				}
			}
			else
			{
				instance = config.Instances.FirstOrDefault(x => string.Equals(x.Id, config.SelectedInstanceId, StringComparison.Ordinal))
					?? config.Instances.FirstOrDefault();
			}

			resolvedInstanceId = instance?.Id ?? string.Empty;
			resolvedInstanceName = instance?.Name ?? string.Empty;
			string gameDir = ResolveGameDirectory(config, instance);
			string latestLog = Path.Combine(gameDir, "logs", "latest.log");

			result = LogTailService.ReadTail(
				gameDir,
				latestLog,
				limit,
				level,
				query,
				includeOversizedTail,
				maxReadBytes,
				oversizedLimitBytes);
		}

		if (!string.IsNullOrEmpty(result.SafetyError))
		{
			await SafeWriteJsonAsync(response, 403, new { ok = false, error = result.SafetyError });
			return;
		}

		await SafeWriteJsonAsync(response, 200, new
		{
			ok = true,
			source,
			instanceId = resolvedInstanceId,
			instanceName = resolvedInstanceName,
			fileName = result.FileName,
			exists = result.Exists,
			status = result.Status,
			sizeBytes = result.SizeBytes,
			readBytes = result.ReadBytes,
			maxReadBytes = result.MaxReadBytes,
			oversizedLimitBytes = result.OversizedLimitBytes,
			truncated = result.Truncated,
			oversized = result.Oversized,
			lastModifiedUtc = result.LastModifiedUtc,
			totalScannedLines = result.TotalScannedLines,
			matchedLines = result.MatchedLines,
			returnedLines = result.ReturnedLines,
			limit = result.Limit,
			level = result.Level,
			query = result.Query,
			entries = result.Entries.Select(e => new { level = e.Level, text = e.Text })
		});
	}

	private static async Task HandleOpenLogDirectoryAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		string source = "launcher";
		string instanceId = string.Empty;

		if (request.HasEntityBody)
		{
			try
			{
				using JsonDocument body = await ReadBodyAsync(request);
				if (body.RootElement.ValueKind == JsonValueKind.Object)
				{
					string rawSource = (JsonUtil.GetString(body.RootElement, "source") ?? string.Empty).Trim().ToLowerInvariant();
					if (rawSource == "game" || rawSource == "launcher")
					{
						source = rawSource;
					}
					instanceId = (JsonUtil.GetString(body.RootElement, "instanceId") ?? string.Empty).Trim();
				}
			}
			catch
			{
				// 空 body 或非 JSON 仍保持既有默认行为（打开启动器日志目录），确保向后兼容。
			}
		}

		string dir;
		if (source == "game")
		{
			AppConfig config = LoadConfig();
			GameInstance? instance = !string.IsNullOrEmpty(instanceId)
				? config.Instances.FirstOrDefault(x => string.Equals(x.Id, instanceId, StringComparison.Ordinal))
				: (config.Instances.FirstOrDefault(x => string.Equals(x.Id, config.SelectedInstanceId, StringComparison.Ordinal))
					?? config.Instances.FirstOrDefault());

			if (!string.IsNullOrEmpty(instanceId) && instance == null)
			{
				await SafeWriteJsonAsync(response, 404, new { ok = false, message = "实例不存在：" + instanceId });
				return;
			}

			string gameDir = ResolveGameDirectory(config, instance);
			string logsDir = Path.Combine(gameDir, "logs");
			dir = Directory.Exists(logsDir) && PathSafetyGuard.IsPathInside(gameDir, logsDir) ? logsDir : gameDir;
		}
		else
		{
			dir = ResolveLauncherLogDirectory();
		}

		if (string.IsNullOrWhiteSpace(dir) || !Directory.Exists(dir))
		{
			await SafeWriteJsonAsync(response, 400, new { ok = false, message = "日志目录不存在" });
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
			LauncherLog.Info("[logs] 已打开日志目录: " + dir);
			await SafeWriteJsonAsync(response, 200, new { ok = true, path = dir });
		}
		catch (Exception ex)
		{
			await SafeWriteJsonAsync(response, 500, new { ok = false, message = ex.Message });
		}
	}
	/// <summary>
	/// 统一的安全写 JSON（t53 / Issue #7 #10「二次写」）。
	/// <para>
	/// 原来的症状：同一个 HTTP 响应被写两次时，第二次抛
	/// <c>InvalidOperationException: This operation cannot be performed after the response has been submitted</c>，
	/// 日志里每轮检查都刷一条。这里在**写之前**先看 <c>Response.HasStarted</c>，已提交就记一条 Warn 后返回；
	/// 写的过程中才发现已提交（竞态窗口）也按「已提交」处理，不往上抛。
	/// </para>
	/// <para>
	/// 更新域与日志域里所有「写给客户端」的点都走本方法（不再直接调 WriteJsonAsync）。
	/// 真正的兜底仍在 <c>LocalApiService.cs</c> 的路由分发（那是 t52 的范围），这里先把范围内的写点收口。
	/// </para>
	/// </summary>
	internal static async Task SafeWriteJsonAsync(HttpListenerResponse response, int status, object payload)
	{
		if (response == null)
		{
			return;
		}

		if (WrittenResponses.TryGetValue(response, out _))
		{
			LauncherLog.Warn("[api] 该响应已写过，忽略重复写入（status " + status + "，payload "
				+ (payload == null ? "null" : payload.GetType().Name) + "）");
			return;
		}

		WrittenResponses.Add(response, true);
		try
		{
			await WriteJsonAsync(response, status, payload);
		}
		catch (Exception ex) when (ex is InvalidOperationException || ex is HttpListenerException || ex is ObjectDisposedException)
		{
			// 写的过程中发现已被提交/已关闭（并发收尾）：不再抛给上层，一条日志就够。
			LauncherLog.Warn("[api] 写响应时发现已提交/已关闭，已忽略（status " + status + "）：" + ex.Message);
		}
	}

	/// <summary>
	/// 已写过的响应记账（弱引用，不阻止响应对象被回收）。
	/// .NET 的 <c>HttpListenerResponse</c> 没有 ASP.NET 的 <c>HasStarted</c>，所以用记账 + catch 兜底两段式。
	/// </summary>
	private static readonly System.Runtime.CompilerServices.ConditionalWeakTable<HttpListenerResponse, object> WrittenResponses =
		new System.Runtime.CompilerServices.ConditionalWeakTable<HttpListenerResponse, object>();

}
