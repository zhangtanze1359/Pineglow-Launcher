using System;
using System.Net;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

public partial class LocalApiService
{
	/// <summary>
	/// W3-4 R6 后续：界面可访问性偏好的读/写端点。
	/// 为什么单独做端点而不是塞进 /api/state：状态响应所在文件已到 600 行守卫线，
	/// 且这两项只影响启动器界面，与游戏/实例配置无关，独立端点更容易测。
	/// 存储落在 config.json（不是 localStorage）——WebView 的 origin 含随机端口，
	/// localStorage 在端口变化后会整体丢失，这正是真机重启验收发现的缺陷。
	/// </summary>
	private static async Task HandleGetA11yAsync(HttpListenerResponse response)
	{
		AppConfig config = LoadConfig();
		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			a11y = new
			{
				fontScale = NormalizeFontScale(config.UiFontScale),
				density = NormalizeDensity(config.UiDensity),
				reduceMotion = config.UiReduceMotion,
				highContrast = config.UiHighContrast
			}
		});
	}

	private static async Task HandlePatchA11yAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		JsonDocument body;
		try
		{
			body = await ReadBodyAsync(request);
		}
		catch (JsonException)
		{
			await WriteJsonAsync(response, 400, new { ok = false, errorCode = "A11Y-BAD-REQUEST", message = "请求体必须是 JSON：{ \"fontScale\": 100, \"density\": \"comfortable\", \"reduceMotion\": false, \"highContrast\": false }" });
			return;
		}

		using (body)
		{
			JsonElement root = body.RootElement;
			if (root.ValueKind != JsonValueKind.Object)
			{
				await WriteJsonAsync(response, 400, new { ok = false, errorCode = "A11Y-BAD-REQUEST", message = "请求体必须是 JSON 对象" });
				return;
			}

			AppConfig config = LoadConfig();
			if (root.TryGetProperty("fontScale", out JsonElement fs))
			{
				if (fs.ValueKind != JsonValueKind.Number || !fs.TryGetInt32(out int scale) || (scale != 100 && scale != 112 && scale != 125))
				{
					await WriteJsonAsync(response, 400, new { ok = false, errorCode = "A11Y-BAD-VALUE", message = "fontScale 只接受 100 / 112 / 125" });
					return;
				}
				config.UiFontScale = scale;
			}
			if (root.TryGetProperty("density", out JsonElement dn))
			{
				string density = dn.ValueKind == JsonValueKind.String ? (dn.GetString() ?? string.Empty) : string.Empty;
				if (density != "comfortable" && density != "compact")
				{
					await WriteJsonAsync(response, 400, new { ok = false, errorCode = "A11Y-BAD-VALUE", message = "density 只接受 comfortable / compact" });
					return;
				}
				config.UiDensity = density;
			}
			if (root.TryGetProperty("reduceMotion", out JsonElement rm) && (rm.ValueKind == JsonValueKind.True || rm.ValueKind == JsonValueKind.False))
			{
				config.UiReduceMotion = rm.ValueKind == JsonValueKind.True;
			}
			if (root.TryGetProperty("highContrast", out JsonElement hc) && (hc.ValueKind == JsonValueKind.True || hc.ValueKind == JsonValueKind.False))
			{
				config.UiHighContrast = hc.ValueKind == JsonValueKind.True;
			}

			SaveConfig(config);
			await WriteJsonAsync(response, 200, new
			{
				ok = true,
				a11y = new
				{
					fontScale = NormalizeFontScale(config.UiFontScale),
					density = NormalizeDensity(config.UiDensity),
					reduceMotion = config.UiReduceMotion,
					highContrast = config.UiHighContrast
				},
				message = "界面可访问性偏好已保存到配置，重启与换端口后仍生效。"
			});
		}
	}

	private static int NormalizeFontScale(int value) => value is 112 or 125 ? value : 100;

	private static string NormalizeDensity(string? value) => string.Equals(value, "compact", StringComparison.Ordinal) ? "compact" : "comfortable";
}
