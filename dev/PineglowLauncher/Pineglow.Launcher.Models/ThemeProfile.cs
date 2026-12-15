using System;
using System.Collections.Generic;

namespace Pineglow.Launcher.Models;

/// <summary>
/// 主题工作室 profile（设计 §1.1）。存于 <see cref="AppConfig.ThemeProfiles"/>，
/// 本体只含语义色；图片只存 assetId 引用，绝不 base64 进 config.json。
/// </summary>
public sealed class ThemeProfile
{
	/// <summary>服务端生成的 id（tp-&lt;guid&gt;）。内置默认主题用保留字 "default"，不入列表。</summary>
	public string Id { get; set; } = string.Empty;

	/// <summary>1..32 字符（按 Unicode 字符计），trim 后非空。</summary>
	public string Name { get; set; } = string.Empty;

	/// <summary>模型版本；无法识别时整条跳过（损坏回退层 2）。</summary>
	public int SchemaVersion { get; set; } = 1;

	/// <summary>single（v1，仅深色 tokens）或 pair（v2，深/浅双色板）；其他值视为损坏并跳过。</summary>
	public string Mode { get; set; } = "single";

	/// <summary>T-95：pair 模式的当前激活变体（dark | light）；single 为 null。</summary>
	public string? ActiveVariant { get; set; }

	/// <summary>8 个语义色（accent/bg/surface/surface2/border/text/muted/danger），值为 #rrggbb 或 #rrggbbaa。</summary>
	public Dictionary<string, string> Tokens { get; set; } = new Dictionary<string, string>(StringComparer.Ordinal);

	/// <summary>T-95：pair 模式的浅色色板（8 个语义色）；single 为 null。</summary>
	public Dictionary<string, string>? LightTokens { get; set; }

	/// <summary>可选背景；null = 无图。</summary>
	public ThemeBackground? Background { get; set; }

	public DateTimeOffset CreatedAt { get; set; }

	public DateTimeOffset UpdatedAt { get; set; }
}

/// <summary>背景引用（设计 §1.1）。assetId 指向 themes 根下的资产，不存用户原始路径。</summary>
public sealed class ThemeBackground
{
	public string AssetId { get; set; } = string.Empty;

	/// <summary>cover | contain | tile</summary>
	public string Fit { get; set; } = "cover";

	/// <summary>0..0.8 压暗系数（scrim），保证文字可读。</summary>
	public double Dim { get; set; } = 0.35;
}
