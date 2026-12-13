using System;
using System.Net;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// T-65 修复动作：自动下载目标要求的 Java 主版本并应用到本实例。
/// <para>
/// 复用启动路径同一条安装链（<see cref="JavaRuntimeService.InstallAsync"/>）；
/// 成功后把安装结果写进实例的 <c>JavaPath</c>（按实例保存）——之后用户仍可在设置里
/// 手选别的 Java，T-28 手选流程不受影响。要求不可识别时直接报错，不瞎下。
/// </para>
/// </summary>
public static partial class LocalApiService
{
	private static async Task HandleInstallRequiredJavaAsync(HttpListenerResponse response, string instanceId)
	{
		RequestScope scope = BeginWriteScope(instanceId, new ScopeWording
		{
			Busy = pid => $"该配置正在运行（进程 {pid}），请先退出游戏再更换 Java。"
		});
		AppConfig config = scope.Config;
		GameInstance instance = scope.Instance!;

		if (!JavaVersionMatcher.TryGetRequiredJavaMajor(instance.MinecraftVersion, scope.GameDirectory, out int required))
		{
			await WriteJsonAsync(response, 400, new
			{
				ok = false,
				error = "java_requirement_unknown",
				message = "无法识别该版本要求的 Java 主版本，请先在下载页安装该版本，或在设置中手选 Java。"
			});
			return;
		}

		JavaInstallation installed;
		try
		{
			installed = await new JavaRuntimeService(Outbound.Api, LauncherLog.Info).InstallAsync(required);
		}
		catch (Exception ex) when (ex is not OperationCanceledException)
		{
			await WriteJsonAsync(response, 500, new
			{
				ok = false,
				error = "java_install_failed",
				message = $"自动安装 Java {required} 失败：{ex.Message}。请重试，或在设置中手选兼容的 Java。"
			});
			return;
		}

		instance.JavaPath = installed.JavaPath;
		SaveConfig(config);

		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			instanceId,
			requiredMajor = required,
			javaPath = installed.JavaPath,
			versionMajor = installed.VersionMajor
		});
	}
}
