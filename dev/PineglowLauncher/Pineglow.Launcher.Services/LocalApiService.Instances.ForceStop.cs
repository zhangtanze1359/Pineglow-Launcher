using System.Diagnostics;
using System.Linq;
using System.Net;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// T-87：卡死进程强制结束。与既有 <c>/stop</c>（先 CloseMainWindow 等 10 秒再兜底）不同，
/// 这里直接杀整棵进程树——不可逆且未保存进度会丢，所以必须显式 confirm=true。
/// </summary>
public static partial class LocalApiService
{
	private static async Task HandleForceStopInstanceAsync(HttpListenerRequest request, HttpListenerResponse response, string instanceId)
	{
		bool confirmed = false;
		try
		{
			using JsonDocument body = await ReadBodyAsync(request);
			if (body.RootElement.ValueKind == JsonValueKind.Object
				&& body.RootElement.TryGetProperty("confirm", out JsonElement c)
				&& c.ValueKind == JsonValueKind.True)
			{
				confirmed = true;
			}
		}
		catch
		{
			// 空 body / 非 JSON → 未确认
		}

		if (!confirmed)
		{
			await WriteJsonAsync(response, 400, new
			{
				ok = false,
				error = "confirm_required",
				message = "强制结束会立即终止游戏进程树，未保存的进度会丢失。请确认后带上 {\"confirm\":true} 重试（或先尝试普通结束）。"
			});
			return;
		}

		AppConfig config = LoadConfig();
		RequireInstance(config, instanceId);

		if (!RunningInstanceRegistry.TryGetRunningProcess(instanceId, out int pid, out Process? process))
		{
			await WriteJsonAsync(response, 400, new { ok = false, error = "not_running", message = "该实例当前未在运行。" });
			return;
		}
		if (pid <= 0)
		{
			await WriteJsonAsync(response, 400, new { ok = false, error = "launching", message = "该实例正在启动中，请稍候再试。" });
			return;
		}

		bool killed = false;
		try
		{
			if (process != null)
			{
				process.Kill(entireProcessTree: true);
				killed = true;
			}
			else
			{
				using Process probe = Process.GetProcessById(pid);
				probe.Kill(entireProcessTree: true);
				killed = true;
			}
		}
		catch
		{
			// 进程可能刚好自己退了；下面按是否已退出来判定
		}

		bool exited = false;
		for (int i = 0; i < 20 && !exited; i++)
		{
			try
			{
				exited = process != null ? process.HasExited : !IsPidAlive(pid);
			}
			catch
			{
				exited = true;
			}
			if (!exited) await Task.Delay(100);
		}

		RunningInstanceRegistry.MarkExited(instanceId);
		if (!killed && !exited)
		{
			await WriteJsonAsync(response, 500, new { ok = false, error = "force_kill_failed", message = $"无法终止进程 {pid}（可能权限不足或进程已僵死）。" });
			return;
		}
		await WriteJsonAsync(response, 200, new { ok = true, pid, method = "force-kill", confirmed = true, exited });
	}

	private static bool IsPidAlive(int pid)
	{
		try
		{
			using Process p = Process.GetProcessById(pid);
			return !p.HasExited;
		}
		catch
		{
			return false;
		}
	}
}
