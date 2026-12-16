using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 主题 profile 的模型校验、损坏隔离与派生 token（设计 §1/§2.3/§9）。
///
/// <para>
/// 纯函数：不做 IO。加载时逐条 <see cref="TryValidate"/>，非法条目隔离跳过
/// （调用方记日志并回退选择），校验失败的写入在调用方**零落盘**。
/// </para>
/// <para>
/// 派生公式以前端 derivePreviewTokens 为真值源逐项移植并被单测锁定（T-70）；
/// 用户只能编辑 8 个语义色，其余运行时 token 由服务端派生，不接受任意 CSS 变量名。
/// </para>
/// </summary>
internal static class ThemeProfileStore
{
	public const int SchemaVersion = 1;

	/// <summary>T-95：pair 双色板的模型版本。</summary>
	public const int PairSchemaVersion = 2;

	/// <summary>内置默认主题的保留字 id：不入列表、只读。</summary>
	public const string BuiltinDefaultId = "default";

	public const int MaxProfiles = 32;
	public const int MaxNameLength = 32;

	/// <summary>8 个用户可编辑的语义色（设计 §1.1）。顺序即写入 config 时的键序。</summary>
	public static readonly string[] SemanticTokens =
	{
		"accent", "bg", "surface", "surface2", "border", "text", "muted", "danger"
	};

	private static readonly Regex ColorRegex = new Regex(@"^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$", RegexOptions.Compiled);

	/// <summary>校验失败原因（与 §9 错误码一一对应，调用方翻译成响应）。</summary>
	internal enum ValidationError
	{
		None,
		InvalidName,
		InvalidColor,
		UnknownToken,
		InvalidSchema
	}

	/// <summary>
	/// 校验一个 profile 条目。返回 null = 合法；非 null = 拒绝原因。
	/// 注意：返回“第一个”命中项，调用方据此给错误码；顺序 name → schema → tokens。
	/// </summary>
	internal static ValidationError? TryValidate(ThemeProfile profile)
	{
		if (profile == null) return ValidationError.InvalidSchema;
		if (string.IsNullOrWhiteSpace(profile.Name) || profile.Name.Trim().Length > MaxNameLength)
		{
			return ValidationError.InvalidName;
		}
		string mode = profile.Mode ?? string.Empty;
		if (mode == "single")
		{
			// T-95：single 保持 v1；pair 专属字段不得出现。
			if (profile.SchemaVersion != SchemaVersion) return ValidationError.InvalidSchema;
			if (!string.IsNullOrEmpty(profile.ActiveVariant) || profile.LightTokens != null)
			{
				return ValidationError.InvalidSchema;
			}
		}
		else if (mode == "pair")
		{
			// T-95：pair = v2 + activeVariant(dark|light) + 完整 8 色 lightTokens。
			if (profile.SchemaVersion != PairSchemaVersion) return ValidationError.InvalidSchema;
			if (!string.IsNullOrEmpty(profile.ActiveVariant)
				&& profile.ActiveVariant != "dark" && profile.ActiveVariant != "light")
			{
				return ValidationError.InvalidSchema;
			}
			if (!IsFullValidTokenMap(profile.LightTokens)) return ValidationError.InvalidColor;
		}
		else
		{
			return ValidationError.InvalidSchema;
		}
		if (profile.Tokens == null) return ValidationError.InvalidColor;

		foreach (KeyValuePair<string, string> token in profile.Tokens)
		{
			if (Array.IndexOf(SemanticTokens, token.Key) < 0)
			{
				return ValidationError.UnknownToken;
			}
			if (token.Value == null || !ColorRegex.IsMatch(token.Value))
			{
				return ValidationError.InvalidColor;
			}
		}

		if (profile.Background != null && !IsValidBackground(profile.Background))
		{
			return ValidationError.InvalidSchema;
		}

		return null;
	}

	private static bool IsValidBackground(ThemeBackground background)
	{
		if (string.IsNullOrWhiteSpace(background.AssetId)) return false;
		string fit = background.Fit ?? string.Empty;
		if (fit != "cover" && fit != "contain" && fit != "tile") return false;
		return background.Dim >= 0 && background.Dim <= 0.8;
	}

	/// <summary>严格 8 色映射：恰好 8 个语义键且值均为 #rrggbb/#rrggbbaa（T-95 pair 浅色板与导入包）。</summary>
	internal static bool IsFullValidTokenMap(IReadOnlyDictionary<string, string>? map)
	{
		if (map == null || map.Count != SemanticTokens.Length) return false;
		foreach (string key in SemanticTokens)
		{
			if (!map.TryGetValue(key, out string? value) || value == null || !ColorRegex.IsMatch(value))
			{
				return false;
			}
		}
		return true;
	}

	/// <summary>把缺失语义色用给定默认表补齐（按白名单键序），输出恰好 8 键。</summary>
	internal static Dictionary<string, string> FillSemanticTokens(
		IReadOnlyDictionary<string, string>? tokens, IReadOnlyDictionary<string, string> defaults)
	{
		var result = new Dictionary<string, string>(StringComparer.Ordinal);
		foreach (string key in SemanticTokens)
		{
			string? value = null;
			if (tokens != null && tokens.TryGetValue(key, out string? v) && v != null && ColorRegex.IsMatch(v))
			{
				value = v;
			}
			result[key] = value ?? defaults[key];
		}
		return result;
	}

	/// <summary>pair 浅色色板规范化：补齐缺失键为浅色默认值（运行时校验失败时用）。</summary>
	internal static Dictionary<string, string> NormalizeLightTokens(IReadOnlyDictionary<string, string>? tokens)
		=> FillSemanticTokens(tokens, DefaultLightTokens());

	/// <summary>把用户提交的 tokens 字典 normalize 成服务端键序（只留白名单键）。</summary>
	internal static Dictionary<string, string> NormalizeTokens(IReadOnlyDictionary<string, string>? tokens)
	{
		var result = new Dictionary<string, string>(StringComparer.Ordinal);
		if (tokens == null) return result;
		foreach (string key in SemanticTokens)
		{
			if (tokens.TryGetValue(key, out string? value) && value != null) result[key] = value;
		}
		return result;
	}

	/// <summary>
	/// 把 8 个语义色派生成运行时 token 全量映射（设计 §1.2 + §3.1）。
	///
	/// 公式锁定版本（改公式必须有测试 diff）：
	///   --green/--accent          accent 原值
	///   --green-dark              border 原值（面板深一档，现有 CSS 即用 --border 作深色）
	///   --accent-tint             accent 与 bg 按 <see cref="AccentTintPercent"/>% 混色，alpha 不变
	///   --bg / --base             bg 原值
	///   --surface / --card / --band   surface 原值
	///   --card-2 / --band2        surface2 原值
	///   --border                  border 原值
	///   --text                    text 原值
	///   --muted                   muted 原值
	///   --danger                  danger 原值
	///   --hero-shade              bg 与黑混色（<see cref="HeroShadeBgPercent"/>%）
	///   --scrim                   muted 前 3 字节 + alpha <see cref="ScrimAlpha"/>
	///   --input-bg                surface2 原值
	///   --log-bg                  bg 原值
	/// 缺失语义色回退到 <see cref="DefaultTokens"/>。
	/// </summary>
	/// <summary>
	/// 把 8 个语义色派生成运行时 token 全量映射（88 键）。
	///
	/// <para>
	/// T-70：公式与键集与前端 <c>derivePreviewTokens</c>（ui/js/theme-studio.js）逐项对齐，
	/// 以前端预览为公式真值源。先前版本只输出 19 键（含零消费的 --input-bg/--log-bg 死键），
	/// 导致应用/冷启时高频 token（--hair/--fg/--hair2/--accent-t/--input 等）弹回默认。
	/// v1.5 白名单共 92 键；其中 4 个 --pg-theme-bg-* 由前端 buildOverrideCss 在应用时补齐
	/// （带 token 的背景 URL），故后端输出其余 88 键，与前端无背景预览逐字一致。
	/// 每键缺失/非法时回退前端 DEFAULT_SEMANTIC_TOKENS（逐键正则校验，同前端）。
	/// </para>
	/// </summary>
	internal static Dictionary<string, string> DeriveTokens(IReadOnlyDictionary<string, string>? tokens)
		=> DeriveTokens(tokens, false);

	/// <summary>
	/// T-95：浅色色板派生。公式与深色完全相同（与前端 derivePreviewTokens 一致），
	/// 只是缺失/非法语义色的回退表换成 <see cref="DefaultLightTokens"/>。
	/// </summary>
	internal static Dictionary<string, string> DeriveLightTokens(IReadOnlyDictionary<string, string>? tokens)
		=> DeriveTokens(tokens, true);

	internal static Dictionary<string, string> DeriveTokens(IReadOnlyDictionary<string, string>? tokens, bool light)
	{
		Dictionary<string, string> defaults = light ? DefaultLightTokens() : DefaultTokens();
		string Get(string key)
		{
			if (tokens != null && tokens.TryGetValue(key, out string? value) && value != null && ColorRegex.IsMatch(value))
			{
				return value;
			}
			return defaults[key];
		}

		string accent = Get("accent");
		string bg = Get("bg");
		string surface = Get("surface");
		string surface2 = Get("surface2");
		string border = Get("border");
		string text = Get("text");
		string muted = Get("muted");
		string danger = Get("danger");

		string inkOnAccent = InkOnAccent(accent);
		(int R, int G, int B) bgRgb = ParseRgb(bg);
		bool isLightTheme = RelativeLuminance(bgRgb.R, bgRgb.G, bgRgb.B) > 0.5;
		/* L-04：默认暗/浅语义色直接返回规范色阶表，保证 预览=应用=冷启=静态 :root/03 规范。 */
		if (MatchesDefaults(accent, bg, surface, surface2, border, text, muted, danger, DefaultTokens())) return CanonicalDarkTokens();
		if (MatchesDefaults(accent, bg, surface, surface2, border, text, muted, danger, DefaultLightTokens())) return CanonicalLightTokens();

		string hair2 = isLightTheme ? HexAlpha(text, 0.16) : MixHex(border, "#ffffff", 0.12);
		string moonGold = MixHex(accent, "#f6e7bd", 0.24);

		return new Dictionary<string, string>(StringComparer.Ordinal)
		{
			["--bg"] = bg,
			["--base"] = bg,
			["--side"] = isLightTheme ? MixHex(bg, text, 0.04) : MixHex(bg, text, 0.02),
			["--sidebar-bg"] = isLightTheme ? MixHex(bg, text, 0.04) : MixHex(bg, text, 0.02),
			["--surface"] = surface,
			["--band"] = surface,
			["--card"] = isLightTheme ? surface : MixHex(surface, accent, 0.03),
			["--card-2"] = surface2,
			["--band2"] = surface2,
			["--surface-ink"] = isLightTheme ? text : MixHex(bg, "#000000", 0.28),
			["--input"] = isLightTheme ? MixHex(bg, text, 0.03) : MixHex(bg, surface, 0.35),
			["--input2"] = isLightTheme ? MixHex(bg, text, 0.06) : MixHex(bg, "#000000", 0.18),
			["--log"] = isLightTheme ? MixHex(bg, text, 0.09) : MixHex(bg, "#000000", 0.24),
			["--overlay"] = isLightTheme ? surface : MixHex(bg, surface, 0.85),
			["--seg-active"] = MixHex(surface2, accent, 0.10),
			["--card-grad-top"] = MixHex(surface, "#ffffff", 0.04),
			["--card-grad-bottom"] = MixHex(surface, bg, 0.30),
			["--btn-grad-top"] = MixHex(surface2, "#ffffff", 0.05),
			["--btn-grad-bottom"] = surface,
			["--cover-top"] = MixHex(surface2, accent, 0.08),
			["--cover-mid"] = surface,
			["--cover-bottom"] = bg,
			["--cover-from"] = MixHex(surface2, accent, 0.10),
			["--cover-to"] = bg,
			["--topbar-bg"] = HexAlpha(bg, 0.86),
			["--pill-glass-top"] = HexAlpha(surface2, 0.90),
			["--pill-glass-bottom"] = HexAlpha(surface, 0.94),
			["--glass-chip"] = HexAlpha(bg, 0.68),
			["--border"] = isLightTheme ? HexAlpha(text, 0.09) : border,
			["--border-hover"] = isLightTheme ? HexAlpha(text, 0.16) : MixHex(border, "#ffffff", 0.14),
			["--border-ink"] = isLightTheme ? HexAlpha(text, 0.09) : border,
			["--hairline"] = isLightTheme ? HexAlpha(text, 0.09) : border,
			["--line"] = isLightTheme ? HexAlpha(text, 0.09) : border,
			["--hair"] = isLightTheme ? HexAlpha(text, 0.09) : border,
			["--hair2"] = isLightTheme ? HexAlpha(text, 0.16) : hair2,
			["--hair-2"] = isLightTheme ? HexAlpha(text, 0.16) : hair2,
			["--hair-soft"] = isLightTheme ? HexAlpha(text, 0.055) : HexAlpha(border, 0.05),
			["--border-strong"] = isLightTheme ? HexAlpha(text, 0.25) : MixHex(border, "#ffffff", 0.26),
			["--fg"] = text,
			["--text"] = text,
			["--fg-2"] = isLightTheme ? MixHex(text, muted, 0.5) : MixHex(text, muted, 0.35),
			["--ink2"] = isLightTheme ? MixHex(text, muted, 0.5) : MixHex(text, muted, 0.35),
			["--muted"] = muted,
			["--meta"] = muted,
			["--subtle"] = muted,
			["--placeholder"] = MixHex(muted, bg, 0.35),
			["--log-dim"] = MixHex(muted, bg, 0.30),
			["--dot-idle"] = MixHex(muted, bg, 0.40),
			["--accent"] = accent,
			["--accent-hover"] = isLightTheme ? MixHex(accent, "#ffffff", 0.08) : MixHex(accent, "#ffffff", 0.18),
			["--accent-bright"] = isLightTheme ? MixHex(accent, "#ffffff", 0.18) : MixHex(accent, "#ffffff", 0.34),
			["--accent-t"] = isLightTheme ? MixHex(accent, "#000000", 0.20) : MixHex(accent, "#ffffff", 0.22),
			["--accent-text"] = isLightTheme ? MixHex(accent, "#000000", 0.20) : MixHex(accent, "#ffffff", 0.18),
			["--accent-deep"] = isLightTheme ? MixHex(accent, "#000000", 0.22) : MixHex(accent, "#000000", 0.36),
			["--accent-deep2"] = isLightTheme ? MixHex(accent, "#000000", 0.50) : MixHex(accent, "#000000", 0.56),
			["--accent-tint"] = isLightTheme ? HexAlpha(accent, 0.10) : HexAlpha(accent, 0.14),
			["--accent-dim"] = isLightTheme ? HexAlpha(accent, 0.10) : HexAlpha(accent, 0.12),
			["--accent-border"] = isLightTheme ? HexAlpha(accent, 0.28) : HexAlpha(accent, 0.32),
			["--accent-border-strong"] = isLightTheme ? HexAlpha(MixHex(accent, "#ffffff", 0.08), 0.50) : HexAlpha(accent, 0.56),
			["--accent-ring"] = HexAlpha(accent, 0.18),
			["--focus-ring"] = HexAlpha(accent, 0.20),
			["--surface-active"] = HexAlpha(accent, 0.11),
			["--green"] = accent,
			["--green-dark"] = isLightTheme ? MixHex(accent, "#000000", 0.22) : MixHex(accent, "#000000", 0.36),
			["--ink"] = inkOnAccent,
			["--ink-on-green"] = inkOnAccent,
			["--moon-gold"] = moonGold,
			["--moon-gold-soft"] = HexAlpha(moonGold, 0.12),
			["--moon-gold-border"] = HexAlpha(moonGold, 0.32),
			["--loader-fabric"] = "#6c9eff",
			["--loader-forge"] = "#e39a6b",
			["--loader-neoforge"] = "#c084fc",
			["--loader-quilt"] = "#f0a6ca",
			["--loader-vanilla"] = "#9aaea8",
			["--bg-glow-mint"] = HexAlpha(accent, 0.065),
			["--hero-glow-1"] = HexAlpha(accent, 0.24),
			["--danger"] = danger,
			["--danger-soft"] = HexAlpha(danger, 0.12),
			["--danger-border"] = HexAlpha(danger, 0.38),
			["--danger-t"] = MixHex(danger, "#ffffff", 0.20),
			["--warn"] = "#f5b95b",
			["--warn-soft"] = HexAlpha("#f5b95b", 0.12),
			["--warn-border"] = HexAlpha("#f5b95b", 0.34),
			["--glass-subtle-base"] = HexAlpha(bg, 0.78),
			["--glass-standard-base"] = HexAlpha(surface, 0.84),
			["--glass-elevated-base"] = HexAlpha(surface, 0.88),
			["--scrim"] = HexAlpha(bg, 0.72),
			["--hero-shade"] = HexAlpha(bg, 0.80),
		};
	}

	/// <summary>内置默认主题的 8 语义色（与前端 DEFAULT_SEMANTIC_TOKENS 逐字一致，T-70）。</summary>
	internal static Dictionary<string, string> DefaultTokens() => new Dictionary<string, string>(StringComparer.Ordinal)
	{
		["accent"] = "#4dd8a8",
		["bg"] = "#080d0d",
		["surface"] = "#111918",
		["surface2"] = "#182422",
		["border"] = "#25302e",
		["text"] = "#f1f6f4",
		["muted"] = "#7f958e",
		["danger"] = "#ff7b91",
	};

	/// <summary>浅色主题默认 8 语义色（与前端 DEFAULT_LIGHT_SEMANTIC_TOKENS 逐字一致，T-95）。</summary>
	internal static Dictionary<string, string> DefaultLightTokens() => new Dictionary<string, string>(StringComparer.Ordinal)
	{
		["accent"] = "#0f9b6e",
		["bg"] = "#f3f7f5",
		["surface"] = "#ffffff",
		["surface2"] = "#f6faf8",
		["border"] = "#cbd8d4",
		["text"] = "#10201b",
		["muted"] = "#5e7870",
		["danger"] = "#d93855",
	};

	/// <summary>L-04 规范色阶（暗色=静态 :root，与前端 CANONICAL_DARK_TOKENS 逐键一致）。</summary>
	internal static Dictionary<string, string> CanonicalDarkTokens() => new Dictionary<string, string>(StringComparer.Ordinal)
	{
		["--bg"] = "#080d0d",
		["--base"] = "#080d0d",
		["--side"] = "#0c1212",
		["--sidebar-bg"] = "#0c1212",
		["--surface"] = "#111918",
		["--band"] = "#111918",
		["--card"] = "#141e1d",
		["--card-2"] = "#182422",
		["--band2"] = "#182422",
		["--surface-ink"] = "#070b0b",
		["--input"] = "#0b1111",
		["--input2"] = "#090e0e",
		["--log"] = "#080d0d",
		["--overlay"] = "#121b1a",
		["--seg-active"] = "#1d2b28",
		["--card-grad-top"] = "#151f1e",
		["--card-grad-bottom"] = "#101716",
		["--btn-grad-top"] = "#1a2523",
		["--btn-grad-bottom"] = "#131c1b",
		["--cover-top"] = "#172723",
		["--cover-mid"] = "#121f1c",
		["--cover-bottom"] = "#0d1514",
		["--cover-from"] = "#1b2c27",
		["--cover-to"] = "#0f1716",
		["--topbar-bg"] = "rgba(11, 16, 16, 0.84)",
		["--pill-glass-top"] = "rgba(22, 33, 31, 0.9)",
		["--pill-glass-bottom"] = "rgba(13, 20, 19, 0.94)",
		["--glass-chip"] = "rgba(10, 16, 15, 0.68)",
		["--border"] = "rgba(206, 238, 226, 0.085)",
		["--border-hover"] = "rgba(206, 238, 226, 0.15)",
		["--border-ink"] = "rgba(206, 238, 226, 0.085)",
		["--hairline"] = "rgba(206, 238, 226, 0.085)",
		["--line"] = "rgba(206, 238, 226, 0.085)",
		["--hair"] = "rgba(206, 238, 226, 0.085)",
		["--hair2"] = "rgba(206, 238, 226, 0.15)",
		["--hair-2"] = "rgba(206, 238, 226, 0.15)",
		["--hair-soft"] = "rgba(206, 238, 226, 0.048)",
		["--border-strong"] = "rgba(206, 238, 226, 0.25)",
		["--fg"] = "#f1f6f4",
		["--text"] = "#f1f6f4",
		["--fg-2"] = "#c2d1cc",
		["--ink2"] = "#c2d1cc",
		["--muted"] = "#7f958e",
		["--meta"] = "#7f958e",
		["--subtle"] = "#7f958e",
		["--placeholder"] = "#5b706a",
		["--log-dim"] = "#5d706a",
		["--dot-idle"] = "#50615c",
		["--accent"] = "#4dd8a8",
		["--accent-hover"] = "#6ae6bc",
		["--accent-bright"] = "#95f4d3",
		["--accent-t"] = "#76ecc3",
		["--accent-text"] = "#6ae6bc",
		["--accent-deep"] = "#24926e",
		["--accent-deep2"] = "#175743",
		["--accent-tint"] = "rgba(77, 216, 168, 0.13)",
		["--accent-dim"] = "rgba(77, 216, 168, 0.12)",
		["--accent-border"] = "rgba(77, 216, 168, 0.32)",
		["--accent-border-strong"] = "rgba(106, 230, 188, 0.56)",
		["--accent-ring"] = "rgba(77, 216, 168, 0.18)",
		["--focus-ring"] = "rgba(77, 216, 168, 0.2)",
		["--surface-active"] = "rgba(77, 216, 168, 0.11)",
		["--green"] = "#4dd8a8",
		["--green-dark"] = "#24926e",
		["--ink"] = "#041c14",
		["--ink-on-green"] = "#041c14",
		["--moon-gold"] = "#cde3b8",
		["--moon-gold-soft"] = "rgba(205, 227, 184, 0.12)",
		["--moon-gold-border"] = "rgba(205, 227, 184, 0.32)",
		["--loader-fabric"] = "#6c9eff",
		["--loader-forge"] = "#e39a6b",
		["--loader-neoforge"] = "#c084fc",
		["--loader-quilt"] = "#f0a6ca",
		["--loader-vanilla"] = "#9aaea8",
		["--bg-glow-mint"] = "rgba(77, 216, 168, 0.065)",
		["--hero-glow-1"] = "rgba(77, 216, 168, 0.26)",
		["--danger"] = "#ff7b91",
		["--danger-soft"] = "rgba(255, 123, 145, 0.12)",
		["--danger-border"] = "rgba(255, 123, 145, 0.38)",
		["--danger-t"] = "#ff9fb0",
		["--warn"] = "#f5b95b",
		["--warn-soft"] = "rgba(245, 185, 91, 0.12)",
		["--warn-border"] = "rgba(245, 185, 91, 0.34)",
		["--glass-subtle-base"] = "rgba(8, 13, 13, 0.78)",
		["--glass-standard-base"] = "rgba(17, 25, 24, 0.84)",
		["--glass-elevated-base"] = "rgba(17, 25, 24, 0.88)",
		["--scrim"] = "rgba(4, 8, 8, 0.72)",
		["--hero-shade"] = "rgba(8, 12, 11, 0.9)",
	};

	/// <summary>L-04 规范色阶（浅色=03 规范，与前端 CANONICAL_LIGHT_TOKENS 逐键一致）。</summary>
	internal static Dictionary<string, string> CanonicalLightTokens() => new Dictionary<string, string>(StringComparer.Ordinal)
	{
		["--bg"] = "#f3f7f5",
		["--base"] = "#f3f7f5",
		["--side"] = "#e9f0ed",
		["--sidebar-bg"] = "#e9f0ed",
		["--surface"] = "#ffffff",
		["--band"] = "#ffffff",
		["--card"] = "#ffffff",
		["--card-2"] = "#f6faf8",
		["--band2"] = "#f6faf8",
		["--surface-ink"] = "#10201b",
		["--input"] = "#edf3f0",
		["--input2"] = "#e5eae8",
		["--log"] = "#dfe4e1",
		["--overlay"] = "#ffffff",
		["--seg-active"] = "#dff1ea",
		["--card-grad-top"] = "#ffffff",
		["--card-grad-bottom"] = "#fbfdfc",
		["--btn-grad-top"] = "#f6faf8",
		["--btn-grad-bottom"] = "#ffffff",
		["--cover-top"] = "#e4f2ed",
		["--cover-mid"] = "#ffffff",
		["--cover-bottom"] = "#f3f7f5",
		["--cover-from"] = "#dff1ea",
		["--cover-to"] = "#f3f7f5",
		["--topbar-bg"] = "rgba(243, 247, 245, 0.86)",
		["--pill-glass-top"] = "rgba(246, 250, 248, 0.9)",
		["--pill-glass-bottom"] = "rgba(255, 255, 255, 0.94)",
		["--glass-chip"] = "rgba(243, 247, 245, 0.68)",
		["--border"] = "rgba(16, 32, 27, 0.09)",
		["--border-hover"] = "rgba(16, 32, 27, 0.16)",
		["--border-ink"] = "rgba(16, 32, 27, 0.09)",
		["--hairline"] = "rgba(16, 32, 27, 0.09)",
		["--line"] = "rgba(16, 32, 27, 0.09)",
		["--hair"] = "rgba(16, 32, 27, 0.09)",
		["--hair2"] = "rgba(16, 32, 27, 0.16)",
		["--hair-2"] = "rgba(16, 32, 27, 0.16)",
		["--hair-soft"] = "rgba(16, 32, 27, 0.055)",
		["--border-strong"] = "rgba(16, 32, 27, 0.25)",
		["--fg"] = "#10201b",
		["--text"] = "#10201b",
		["--fg-2"] = "#355048",
		["--ink2"] = "#355048",
		["--muted"] = "#5e7870",
		["--meta"] = "#5e7870",
		["--subtle"] = "#5e7870",
		["--placeholder"] = "#92a49f",
		["--log-dim"] = "#8b9e98",
		["--dot-idle"] = "#9aaba5",
		["--accent"] = "#0f9b6e",
		["--accent-hover"] = "#14b380",
		["--accent-bright"] = "#19c98f",
		["--accent-t"] = "#0b7a57",
		["--accent-text"] = "#0b7a57",
		["--accent-deep"] = "#0b7855",
		["--accent-deep2"] = "#084e37",
		["--accent-tint"] = "rgba(15, 155, 110, 0.1)",
		["--accent-dim"] = "rgba(15, 155, 110, 0.1)",
		["--accent-border"] = "rgba(15, 155, 110, 0.28)",
		["--accent-border-strong"] = "rgba(20, 179, 128, 0.5)",
		["--accent-ring"] = "rgba(15, 155, 110, 0.18)",
		["--focus-ring"] = "rgba(15, 155, 110, 0.2)",
		["--surface-active"] = "rgba(15, 155, 110, 0.11)",
		["--green"] = "#0f9b6e",
		["--green-dark"] = "#0b7855",
		["--ink"] = "#10201b",
		["--ink-on-green"] = "#10201b",
		["--moon-gold"] = "#c78b1b",
		["--moon-gold-soft"] = "rgba(199, 139, 27, 0.12)",
		["--moon-gold-border"] = "rgba(199, 139, 27, 0.32)",
		["--loader-fabric"] = "#6c9eff",
		["--loader-forge"] = "#e39a6b",
		["--loader-neoforge"] = "#c084fc",
		["--loader-quilt"] = "#f0a6ca",
		["--loader-vanilla"] = "#9aaea8",
		["--bg-glow-mint"] = "rgba(15, 155, 110, 0.065)",
		["--hero-glow-1"] = "rgba(15, 155, 110, 0.24)",
		["--danger"] = "#d93855",
		["--danger-soft"] = "rgba(217, 56, 85, 0.12)",
		["--danger-border"] = "rgba(217, 56, 85, 0.38)",
		["--danger-t"] = "#e16077",
		["--warn"] = "#f5b95b",
		["--warn-soft"] = "rgba(245, 185, 91, 0.12)",
		["--warn-border"] = "rgba(245, 185, 91, 0.34)",
		["--glass-subtle-base"] = "rgba(243, 247, 245, 0.84)",
		["--glass-standard-base"] = "rgba(255, 255, 255, 0.84)",
		["--glass-elevated-base"] = "rgba(255, 255, 255, 0.9)",
		["--scrim"] = "rgba(243, 247, 245, 0.72)",
		["--hero-shade"] = "rgba(243, 247, 245, 0.8)",
	};

	private static bool MatchesDefaults(string accent, string bg, string surface, string surface2, string border, string text, string muted, string danger, IReadOnlyDictionary<string, string> defaults)
		=> string.Equals(accent, defaults["accent"], StringComparison.OrdinalIgnoreCase)
			&& string.Equals(bg, defaults["bg"], StringComparison.OrdinalIgnoreCase)
			&& string.Equals(surface, defaults["surface"], StringComparison.OrdinalIgnoreCase)
			&& string.Equals(surface2, defaults["surface2"], StringComparison.OrdinalIgnoreCase)
			&& string.Equals(border, defaults["border"], StringComparison.OrdinalIgnoreCase)
			&& string.Equals(text, defaults["text"], StringComparison.OrdinalIgnoreCase)
			&& string.Equals(muted, defaults["muted"], StringComparison.OrdinalIgnoreCase)
			&& string.Equals(danger, defaults["danger"], StringComparison.OrdinalIgnoreCase);

	/// <summary>与前端 mixHex 逐字对齐：a + (b-a)*w，通道四舍五入（half-up），输出小写 #rrggbb（忽略 alpha）。</summary>
	internal static string MixHex(string a, string b, double weightB)
	{
		if (!TryParse(a, out int ar, out int ag, out int ab) || !TryParse(b, out int br, out int bg, out int bb))
		{
			return a ?? "#000000";
		}
		double w = Math.Clamp(weightB, 0, 1);
		int r = ClampByte(ar + (br - ar) * w);
		int g = ClampByte(ag + (bg - ag) * w);
		int bl = ClampByte(ab + (bb - ab) * w);
		return $"#{r:x2}{g:x2}{bl:x2}";
	}

	/// <summary>与前端 hexAlpha 对齐：rgba(r, g, b, a)，a 按 JS Number(a.toFixed(3)) 格式（去尾零）。</summary>
	internal static string HexAlpha(string hex, double alpha)
	{
		if (!TryParse(hex, out int r, out int g, out int b)) return "rgba(0, 0, 0, 0)";
		double a = Math.Round(Math.Clamp(alpha, 0, 1), 3);
		return $"rgba({r}, {g}, {b}, {a.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture)})";
	}

	/// <summary>accent 上的文字色（与前端 pickAccessibleInk 逐字对齐：比较深/浅两候选的对比度，取更高者）。</summary>
	internal static string InkOnAccent(string accent)
	{
		if (!TryParse(accent, out int r, out int g, out int b)) return "#061510";
		double dark = ContrastRatio(accent, "#061510");
		double light = ContrastRatio(accent, "#f5faf7");
		return dark >= light ? "#061510" : "#f5faf7";
	}

	internal static (int R, int G, int B) ParseRgb(string hex)
	{
		TryParse(hex, out int r, out int g, out int b);
		return (r, g, b);
	}

	internal static double ContrastRatio(string a, string b)
	{
		if (!TryParse(a, out _, out _, out _) || !TryParse(b, out _, out _, out _)) return 21;
		(int R, int G, int B) ar = ParseRgb(a);
		(int R, int G, int B) br = ParseRgb(b);
		double la = RelativeLuminance(ar.R, ar.G, ar.B);
		double lb = RelativeLuminance(br.R, br.G, br.B);
		double lighter = Math.Max(la, lb);
		double darker = Math.Min(la, lb);
		return (lighter + 0.05) / (darker + 0.05);
	}

	internal static double RelativeLuminance(int r, int g, int b)
	{
		double Lin(int v)
		{
			double s = v / 255.0;
			return s <= 0.03928 ? s / 12.92 : Math.Pow((s + 0.055) / 1.055, 2.4);
		}
		return 0.2126 * Lin(r) + 0.7152 * Lin(g) + 0.0722 * Lin(b);
	}

	private static int ClampByte(double value) => (int)Math.Clamp(Math.Floor(value + 0.5), 0, 255);

	internal static bool TryParse(string? hex, out int r, out int g, out int b)
	{
		r = g = b = 0;
		if (string.IsNullOrWhiteSpace(hex) || !ColorRegex.IsMatch(hex.Trim())) return false;
		string raw = hex.Trim().Substring(1);
		r = Convert.ToInt32(raw.Substring(0, 2), 16);
		g = Convert.ToInt32(raw.Substring(2, 2), 16);
		b = Convert.ToInt32(raw.Substring(4, 2), 16);
		return true;
	}

	[Obsolete("改用 TryParse；保留仅为兼容旧调用点")]
	internal static (int R, int G, int B, int A) Parse(string hex)
	{
		if (!TryParse(hex, out int r, out int g, out int b)) return (0, 0, 0, 0xFF);
		int a = hex.Length >= 9 ? Convert.ToInt32(hex.Substring(7, 2), 16) : 0xFF;
		return (r, g, b, a);
	}

	/// <summary>
	/// 加载时隔离损坏条目（设计 §2.3 第 2 层）。
	/// 返回合法条目、被忽略条数；被选中的 profile 若损坏，selection 回退 ""。
	/// </summary>
	internal static (List<ThemeProfile> Valid, int CorruptCount, string SelectedId) NormalizeLoaded(
		IEnumerable<ThemeProfile>? profiles, string? selectedId)
	{
		var valid = new List<ThemeProfile>();
		int corrupt = 0;
		if (profiles != null)
		{
			foreach (ThemeProfile profile in profiles)
			{
				if (profile == null || TryValidate(profile) != null)
				{
					corrupt++;
					continue;
				}
				profile.Tokens = NormalizeTokens(profile.Tokens);
				if (string.Equals(profile.Mode, "pair", StringComparison.Ordinal))
				{
					profile.ActiveVariant = profile.ActiveVariant == "light" ? "light" : "dark";
					profile.LightTokens = NormalizeLightTokens(profile.LightTokens);
				}
				else
				{
					profile.ActiveVariant = null;
					profile.LightTokens = null;
				}
				valid.Add(profile);
			}
		}

		string selected = selectedId ?? string.Empty;
		if (selected.Length > 0 && !valid.Any(p => string.Equals(p.Id, selected, StringComparison.Ordinal)))
		{
			selected = string.Empty;
		}
		return (valid, corrupt, selected);
	}
}
