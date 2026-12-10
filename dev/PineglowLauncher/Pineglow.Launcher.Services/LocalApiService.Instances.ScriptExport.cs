using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 实例启动脚本导出（T-26 / W1，原 T-22）。
/// 单独成文件：启动链文件已接近 600 行上限，导出逻辑与启动分域。
/// </summary>
public static partial class LocalApiService
{
	/// <summary>
	/// 把实例的启动命令导出成 `.bat` 脚本。
	/// 只允许离线账号——脚本会把 `--accessToken` 原样写进文件，在线账号等于把登录令牌落盘；
	/// 导出也不触发自动下载 Java：只接受已配置/已扫描到且与实例匹配的运行时，失败给可操作提示。
	/// 与 `.mcm` 导出同一形状：先写到临时文件，再作为附件流式返回，finally 清理。
	/// </summary>
	private static async Task HandleExportScriptAsync(HttpListenerResponse response, string instanceId)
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
		if (string.IsNullOrWhiteSpace(instance.MinecraftVersion))
		{
			await WriteJsonAsync(response, 409, new
			{
				ok = false,
				code = "version_missing",
				error = "实例未关联游戏版本，请先在设置中安装版本后再导出启动脚本。"
			});
			return;
		}

		// 与启动链同源：账号模式取“当前选中账号的 Type”，不是配置里的历史字段。
		LauncherAccount? account = config.Accounts.FirstOrDefault(x => x.Id == config.SelectedAccountId);
		string mode = account?.Type?.Trim().ToLowerInvariant() ?? "offline";
		if (!mode.Equals("offline", StringComparison.OrdinalIgnoreCase))
		{
			await WriteJsonAsync(response, 409, new
			{
				ok = false,
				code = "online_account",
				error = "已登录账号不能导出启动脚本，因为脚本会泄露登录令牌。请改用启动器启动游戏。"
			});
			return;
		}

		string javaPath;
		try
		{
			(string? found, _) = await FindLaunchJavaAsync(config, instance, instance.MinecraftVersion);
			if (string.IsNullOrWhiteSpace(found))
			{
				await WriteJsonAsync(response, 409, new
				{
					ok = false,
					code = "java_unavailable",
					error = "导出启动脚本需要与实例匹配的 Java。请在实例设置中选择可用的 Java 后重试。"
				});
				return;
			}
			javaPath = found;
		}
		catch (Exception ex) when (ex is not OperationCanceledException)
		{
			await WriteJsonAsync(response, 409, new
			{
				ok = false,
				code = "java_unavailable",
				error = "导出启动脚本需要可用的 Java：" + ex.Message
			});
			return;
		}

		LaunchProfile profile = new LaunchProfile
		{
			GameDirectory = ResolveGameDirectory(config, instance),
			JavaPath = javaPath,
			VersionId = instance.MinecraftVersion,
			PlayerName = account?.UserName ?? config.PlayerName,
			MaxMemoryMb = instance.MaxMemoryMb > 0 ? instance.MaxMemoryMb : config.MaxMemoryMb,
			WindowWidth = instance.WindowWidth,
			WindowHeight = instance.WindowHeight,
			ServerHost = instance.ServerAddress?.Trim() ?? string.Empty,
			ServerPort = instance.ServerPort > 0 ? instance.ServerPort.ToString() : "25565",
			AccountMode = "offline",
			PlayerUuid = string.Empty,
			AccessToken = "0",
			UserType = "legacy",
			ClientId = config.MicrosoftClientId,
			Xuid = string.Empty,
			CustomJvmArgs = instance.CustomJvmArgs ?? string.Empty,
			CustomGameArgs = instance.CustomGameArgs ?? string.Empty
		};

		string fileName = InstancePackService.SanitizeFileName(instance.Name)
			+ "-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".bat";
		string tempPath = Path.Combine(Path.GetTempPath(), "pineglow-script-" + Guid.NewGuid().ToString("N") + ".bat");
		try
		{
			try
			{
				await new LauncherService(message => Debug.WriteLine("[export-script] " + message))
					.ExportScriptAsync(profile, tempPath);
			}
			catch (Exception ex) when (ex is not OperationCanceledException)
			{
				await WriteJsonAsync(response, 400, new
				{
					ok = false,
					code = "export_failed",
					error = "导出启动脚本失败：" + ex.Message
				});
				return;
			}

			// 中文文件名不能直接写进 HTTP 头：ASCII 回退给老客户端，filename* 给现代浏览器。
			string asciiName = Regex.Replace(fileName, @"[^\x20-\x7E]", "_").Replace("\"", "'");
			response.StatusCode = 200;
			response.ContentType = "text/plain; charset=utf-8";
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
				if (File.Exists(tempPath))
				{
					File.Delete(tempPath);
				}
			}
			catch
			{
			}
		}
	}
}
