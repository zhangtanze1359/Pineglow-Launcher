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
/// 派生公式写死在本类并被单测逐字锁定（§6.1-9）；用户只能编辑 8 个语义色，
/// 其余运行时 token 由服务端派生，不接受任意 CSS 变量名。
/// </para>
/// </summary>
internal static class ThemeProfileStore
{
	public const int SchemaVersion = 1;

	/// <summary>内置默认主题的保留字 id：不入列表、只读。</summary>
	public const string BuiltinDefaultId = "default";

	public const int MaxProfiles = 32;
	public const int MaxNameLength = 32;

	/// <summary>8 个用户可编辑的语义色（设计 §1.1）。顺序即写入 config 时的键序。</summary>
	public static readonly string[] SemanticTokens =
	{
		"accent", "bg", "surface", "surface2", "border", "text", "muted", "danger"
	};

	/// <summary>RGBA 派生公式里 accent 的强度（百分比，0-100）。</summary>
	private const int AccentTintPercent = 16;

	/// <summary>hero 遮罩强度（百分比）：bg 与黑 1:1 混色（仅取 bg 通道 35%）。</summary>
	private const int HeroShadeBgPercent = 35;

	/// <summary>scrim 基色透明度（十六进制 0x99 = 十进制 153，约 60%）：取 muted 前 3 字节 + 153。</summary>
	private const int ScrimAlpha = 153;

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
		if (profile.SchemaVersion != SchemaVersion) return ValidationError.InvalidSchema;
		if (!string.Equals(profile.Mode ?? string.Empty, "single", StringComparison.Ordinal))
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
	internal static Dictionary<string, string> DeriveTokens(IReadOnlyDictionary<string, string>? tokens)
	{
		Dictionary<string, string> t = NormalizeTokens(tokens);
		if (t.Count == 0 && tokens != null)
		{
			// 全部语义色缺失时用内置默认派生（空 profile 也能应用）
			t = NormalizeTokens(DefaultTokens()) ?? t;
		}

		string Get(string key)
		{
			if (t.TryGetValue(key, out string? value) && value != null) return value;
			return DefaultTokens()[key];
		}

		string accent = Get("accent");
		string bg = Get("bg");
		string muted = Get("muted");

		return new Dictionary<string, string>(StringComparer.Ordinal)
		{
			["--green"] = accent,
			["--accent"] = accent,
			["--green-dark"] = Get("border"),
			["--accent-tint"] = MixHex(accent, bg, AccentTintPercent),
			["--bg"] = bg,
			["--base"] = bg,
			["--surface"] = Get("surface"),
			["--card"] = Get("surface"),
			["--band"] = Get("surface"),
			["--card-2"] = Get("surface2"),
			["--band2"] = Get("surface2"),
			["--border"] = Get("border"),
			["--text"] = Get("text"),
			["--muted"] = muted,
			["--danger"] = Get("danger"),
			["--hero-shade"] = MixHex(bg, "#000000", HeroShadeBgPercent),
			["--scrim"] = ScrimHex(muted),
			["--input-bg"] = Get("surface2"),
			["--log-bg"] = bg,
		};
	}

	/// <summary>内置默认主题的 8 语义色（设计 §1.1 示例值）。</summary>
	internal static Dictionary<string, string> DefaultTokens() => new Dictionary<string, string>(StringComparer.Ordinal)
	{
		["accent"] = "#91d5af",
		["bg"] = "#101414",
		["surface"] = "#161d1c",
		["surface2"] = "#1a2321",
		["border"] = "#2c3e42",
		["text"] = "#f0f4f2",
		["muted"] = "#97a8a2",
		["danger"] = "#ff8e86",
	};

	/// <summary>按百分比线性混色：result = a*(1-p) + b*p（p 取 0..100）。alpha 保留 a 的。</summary>
	internal static string MixHex(string a, string b, int percent)
	{
		(int ar, int ag, int ab, int aa) = Parse(a);
		(int br, int bg, int bb, _) = Parse(b);
		double p = Math.Clamp(percent, 0, 100) / 100.0;
		int r = (int)Math.Round(ar * (1 - p) + br * p);
		int g = (int)Math.Round(ag * (1 - p) + bg * p);
		int bl = (int)Math.Round(ab * (1 - p) + bb * p);
		return aa < 0xFF
			? $"#{r:X2}{g:X2}{bl:X2}{aa:X2}"
			: $"#{r:X2}{g:X2}{bl:X2}";
	}

	internal static string ScrimHex(string muted)
	{
		(int r, int g, int b, _) = Parse(muted);
		return $"#{r:X2}{g:X2}{b:X2}{ScrimAlpha:X2}";
	}

	internal static (int R, int G, int B, int A) Parse(string hex)
	{
		if (string.IsNullOrWhiteSpace(hex) || hex.Length < 7 || hex[0] != '#')
		{
			return (0, 0, 0, 0xFF);
		}
		int r = Convert.ToInt32(hex.Substring(1, 2), 16);
		int g = Convert.ToInt32(hex.Substring(3, 2), 16);
		int b = Convert.ToInt32(hex.Substring(5, 2), 16);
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
