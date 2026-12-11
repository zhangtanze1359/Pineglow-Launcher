using System;
using System.Net;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// T-28 手选 Java：实例级「浏览 java.exe / 选 JDK 目录」。
/// </summary>
public static partial class LocalApiService
{
	/// <summary>
	/// 宿主原生对话框选 Java：<c>POST /api/instances/{id}/pick-java</c>，body <c>{ "mode": "file" | "folder" }</c>。
	///
	/// 流程：开对话框（取消则原样返回，不视为失败）→ 解析成可执行文件（目录找 bin/ 与根）
	/// → 跑 -version 校验可执行性与主版本 → 与实例所需主版本比对（实例未关联版本时跳过）
	/// → 全部通过才写 instance.JavaPath 并落盘。
	/// 任何一步失败都返回 400 + 明确原因，**不改动原配置**。
	/// </summary>
	private static async Task HandlePickInstanceJavaAsync(HttpListenerRequest request, HttpListenerResponse response, string instanceId)
	{
		// T-51：空 body / 非 JSON / 非对象 JSON 都是**调用方错误**，必须 400。
		// 原实现直接把 JsonDocument.Parse 的异常抛给路由兜底 catch → 500 + 原始异常文本。
		var (body, bodyError) = await TryReadJsonObjectAsync(request);
		if (body == null)
		{
			await WriteJsonAsync(response, 400, new { ok = false, message = bodyError });
			return;
		}
		using JsonDocument doc = body;
		string modeText = JsonUtil.GetString(doc.RootElement, "mode")?.Trim() ?? "file";
		JavaPickMode mode;
		if (modeText.Equals("file", StringComparison.OrdinalIgnoreCase))
		{
			mode = JavaPickMode.File;
		}
		else if (modeText.Equals("folder", StringComparison.OrdinalIgnoreCase))
		{
			mode = JavaPickMode.Folder;
		}
		else
		{
			await WriteJsonAsync(response, 400, new { ok = false, message = "mode 只支持 file 或 folder。" });
			return;
		}

		RequestScope scope = BeginWriteScope(instanceId, new ScopeWording
		{
			Busy = pid => $"该配置正在运行（进程 {pid}），请先退出游戏再选择 Java。"
		});
		AppConfig config = scope.Config;
		GameInstance instance = scope.Instance!;

		string? picked;
		try
		{
			picked = await NativeJavaPicker.PickAsync(mode);
		}
		catch (Exception ex)
		{
			LauncherLog.Error("[LocalApi] pick-java 对话框失败: " + ex.Message, ex);
			await WriteJsonAsync(response, 500, new { ok = false, message = "无法打开文件选择器：" + ex.Message });
			return;
		}

		if (string.IsNullOrWhiteSpace(picked))
		{
			// 用户取消：不是错误，原配置一字未动。
			await WriteJsonAsync(response, 200, new { ok = true, cancelled = true });
			return;
		}

		JavaInstallation? installation = await JavaLocator.ResolvePickedAsync(picked, LauncherLog.Info);
		if (installation == null)
		{
			string message = mode == JavaPickMode.Folder
				? "所选目录里没有找到可用的 java.exe / javaw.exe（已检查目录根与 bin 子目录），或找到的 Java 无法运行、无法识别版本。请选择 JDK 安装目录。"
				: "所选文件不是可用的 Java：无法运行或识别不出版本。请选择 java.exe / javaw.exe。";
			await WriteJsonAsync(response, 400, new { ok = false, message });
			return;
		}

		if (!string.IsNullOrWhiteSpace(instance.MinecraftVersion))
		{
			int required = JavaVersionMatcher.GetRequiredJavaMajor(instance.MinecraftVersion, scope.GameDirectory);
			if (!JavaVersionMatcher.IsCompatible(installation.VersionMajor, required))
			{
				await WriteJsonAsync(response, 400, new
				{
					ok = false,
					message = $"所选 Java 为 Java {installation.VersionMajor}（{installation.VersionText}），但该实例需要 Java {required}。未保存，原配置保持不变。"
				});
				return;
			}
		}

		instance.JavaPath = installation.JavaPath;
		SaveConfig(config);
		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			cancelled = false,
			java = new { path = installation.JavaPath, versionMajor = installation.VersionMajor, versionText = installation.VersionText, vendor = installation.Vendor }
		});
	}

	/// <summary>
	/// 读一个 JSON **对象** body；空 body / 非法 JSON / 非对象都返回 null + 可读原因。
	/// 供需要严格 body 形状的接口使用（调用方错误不该落成 500）。
	/// </summary>
	private static async Task<(JsonDocument? Body, string? Error)> TryReadJsonObjectAsync(HttpListenerRequest request)
	{
		JsonDocument doc;
		try
		{
			doc = await ReadBodyAsync(request);
		}
		catch (JsonException)
		{
			return (null, "请求体不是合法 JSON；pick-java 需要 {\"mode\":\"file\"} 或 {\"mode\":\"folder\"}。");
		}
		catch (InvalidOperationException ex)
		{
			return (null, ex.Message);
		}

		if (doc.RootElement.ValueKind != JsonValueKind.Object)
		{
			doc.Dispose();
			return (null, "请求体必须是 JSON 对象。");
		}
		return (doc, null);
	}
}
