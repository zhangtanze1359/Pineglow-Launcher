using System.Text.Json;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// <c>POST /api/config</c> 里自更新源（<c>updateUrl</c>）的写入（2026-12-27，自 Configuration.cs 拆出）。
///
/// <para>
/// 只做两件事：取值、归一化。归一化规则在 <see cref="UpdateService.NormalizeUpdateUrl"/>：
/// 空串回默认主源，只接受绝对 http(s)，超长拒绝。清单内容仍必须过 ES256 验签，
/// 所以「能改源」不等于「能换签发者」。
/// </para>
/// </summary>
public static partial class LocalApiService
{
	internal static void ApplyUpdateUrlPatch(AppConfig config, JsonElement root)
	{
		string updateUrl = JsonUtil.GetString(root, "updateUrl");
		if (updateUrl != null)
		{
			config.UpdateUrl = UpdateService.NormalizeUpdateUrl(updateUrl);
		}
	}
}
