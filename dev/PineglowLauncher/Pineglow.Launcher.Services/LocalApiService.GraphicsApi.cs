using System;
using System.Net;
using System.Threading.Tasks;

namespace Pineglow.Launcher.Services;

/// <summary>
/// T-64 代改入口：把实例 options.txt 的图形 API 切到 Prefer OpenGL。
/// <para>
/// 安全口径全部在 <see cref="GraphicsApiCompatService.TrySetPreferOpenGl"/>：
/// 改前备份 options.txt.bak、只改 preferredGraphicsBackend 一行、失败回滚保留原文；
/// 已是 Prefer OpenGL 时幂等不写盘。运行中实例拒绝（沿用写作用域守卫）。
/// </para>
/// </summary>
public static partial class LocalApiService
{
	private static async Task HandleFixGraphicsApiPreferOpenGlAsync(HttpListenerResponse response, string instanceId)
	{
		RequestScope scope = BeginWriteScope(instanceId, new ScopeWording
		{
			Busy = pid => $"该配置正在运行（进程 {pid}），请先退出游戏再切换图形 API。"
		});

		GraphicsApiCompatService.RewriteResult result = GraphicsApiCompatService.TrySetPreferOpenGl(scope.GameDirectory);
		if (!result.Ok)
		{
			int status = result.ErrorCode switch
			{
				"options_missing" => 404,
				"graphics_option_missing" => 400,
				_ => 500
			};
			await WriteJsonAsync(response, status, new { ok = false, error = result.ErrorCode, message = result.Message });
			return;
		}

		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			alreadyPreferOpenGl = result.AlreadyPreferOpenGl,
			previousValue = result.PreviousValue,
			graphicsApi = "opengl",
			backupFile = result.AlreadyPreferOpenGl ? null : GraphicsApiCompatService.BackupFileName,
			message = result.Message
		});
	}
}
