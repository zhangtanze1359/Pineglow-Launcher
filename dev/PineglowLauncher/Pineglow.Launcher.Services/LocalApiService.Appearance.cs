using System;
using System.Text.Json;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// v1.6.5：外观（appearance）配置的补丁接线。
/// <para>
/// 为什么单独一个文件：<c>PatchConfig</c> 所在的配置域文件已经贴着 600 行拆分上限
/// （<c>LocalApiServiceSplitTests</c> 硬性断言），而这里只是在既有补丁白名单里补一条 ——
/// 不新增端点、不新增存储、不新增依赖。
/// </para>
/// <para>
/// 形状与校验细节都在 <see cref="AppearanceConfig"/>：读宽松（脏数据回落跟随系统）、
/// 写严格（非法值抛 <see cref="InvalidOperationException"/>，走既有 HTTP 400 映射）。
/// </para>
/// </summary>
public static partial class LocalApiService
{
	/// <summary>把 POST /api/config 的 appearance 子对象并入配置；缺字段 = 保持原值。</summary>
	private static void PatchAppearance(AppConfig config, JsonElement root)
	{
		if (root.ValueKind != JsonValueKind.Object) return;
		if (!root.TryGetProperty("appearance", out JsonElement appearance)) return;
		config.Appearance = AppearanceConfig.ApplyPatch(config.Appearance, appearance);
	}
}
