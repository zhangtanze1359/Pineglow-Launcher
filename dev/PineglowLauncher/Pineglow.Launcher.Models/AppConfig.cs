using System;
using System.Collections.Generic;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Pineglow.Launcher.Models;

public sealed class AppConfig
{
	/// <summary>C-1：当前配置 JSON 架构版本（旧配置缺失时加载迁移到该版本；更高版本不被降级覆盖）。</summary>
	public const int CurrentSchemaVersion = 1;

	[JsonPropertyName("schemaVersion")]
	public int SchemaVersion { get; set; } = CurrentSchemaVersion;

	public string GameDirectory { get; set; } = string.Empty;

	public string JavaPath { get; set; } = string.Empty;

	public List<GameInstance> Instances { get; set; } = new List<GameInstance>();

	public string SelectedInstanceId { get; set; } = string.Empty;

	public List<JavaInstallation> JavaInstallations { get; set; } = new List<JavaInstallation>();

	public List<LauncherAccount> Accounts { get; set; } = new List<LauncherAccount>();

	public string SelectedAccountId { get; set; } = string.Empty;

	public string PlayerName { get; set; } = "Player";

	public string SelectedVersion { get; set; } = string.Empty;

	public int MaxMemoryMb { get; set; } = 4096;

	public bool UseAutoMemory { get; set; }

	public int WindowWidth { get; set; } = 1280;
	// W3-4 R6 后续：界面可访问性偏好存进配置（曾经只在 localStorage，端口一变就丢）。
	public int UiFontScale { get; set; } = 100;
	public string UiDensity { get; set; } = "comfortable";
	public bool UiReduceMotion { get; set; }
	public bool UiHighContrast { get; set; }

	public int WindowHeight { get; set; } = 720;

	public string ServerHost { get; set; } = string.Empty;

	public string ServerPort { get; set; } = "25565";

	public List<FavoriteServer> FavoriteServers { get; set; } = new List<FavoriteServer>();

	public List<VersionDownloadQueueItem> DownloadQueue { get; set; } = new List<VersionDownloadQueueItem>();

	public List<ResumableTaskItem> ResumableTasks { get; set; } = new List<ResumableTaskItem>();

	public string AccountMode { get; set; } = "offline";

	public string MicrosoftClientId { get; set; } = string.Empty;

	[JsonIgnore]
	public string MicrosoftRefreshToken { get; set; } = string.Empty;

	[JsonIgnore]
	public string MicrosoftAccessToken { get; set; } = string.Empty;

	public DateTimeOffset MicrosoftAccessTokenExpiresAt { get; set; } = DateTimeOffset.MinValue;

	public string MicrosoftUserName { get; set; } = string.Empty;

	public string MicrosoftUuid { get; set; } = string.Empty;

	public string MicrosoftXuid { get; set; } = string.Empty;

	[JsonIgnore]
	public string CurseForgeApiKey { get; set; } = string.Empty;

	/// <summary>
	/// 仅运行期标志：<c>ConfigStore.LoadAsync</c> 尝试把旧 JSON 里的明文凭据转存到 SecretStore
	/// 但失败时置位。此时主配置里仍保留着旧字段；任何“整包重写 config.json”的迁移都必须跳过，
	/// 否则会把尚未转存的凭据从主配置抹掉（只剩 .bak，且后端恢复后无法自动重试）。
	/// </summary>
	[JsonIgnore]
	internal bool SecretMigrationPending { get; set; }

	/// <summary>AI 诊断提供商列表（多提供商预设，Key 经 SecretStore 持久化）。</summary>
	public List<AiProviderProfile> AiProviders { get; set; } = new List<AiProviderProfile>();

	/// <summary>当前选中的 AI 提供商 Id（对应 AiProviders 中一项）。</summary>
	public string SelectedAiProviderId { get; set; } = string.Empty;

	/// <summary>主题工作室 profile 列表（T-60）。默认空列表；
	/// 旧配置没有此字段时反序列化得空列表，零迁移。</summary>
	public List<ThemeProfile> ThemeProfiles { get; set; } = new List<ThemeProfile>();

	/// <summary>当前选中主题 id；"" = 内置默认主题（当前 4 层 CSS 原样）。</summary>
	public string SelectedThemeProfileId { get; set; } = string.Empty;

	/// <summary>T-88：存档备份轮换——最多保留最近多少份（默认 10）。</summary>
	public int BackupRetentionCount { get; set; } = 10;

	/// <summary>T-88：存档备份轮换——总容量上限字节数（默认 50 GB）。</summary>
	public long BackupRetentionMaxBytes { get; set; } = 50L * 1024 * 1024 * 1024;

	/// <summary>
	/// v1.6.5：单个整合包的上传总上限（字节）。默认 4 GiB。
	/// 旧配置没有此字段时反序列化得默认值（零迁移）；越界值由 <c>LocalApiService</c>
	/// 夹到 1 MiB–16 GiB，不因一份坏配置把导入永久关闭。
	/// </summary>
	public long ImportMaxBytes { get; set; } = 4L * 1024 * 1024 * 1024;

	/// <summary>AI 诊断功能开关</summary>
	public bool AiDiagnosisEnabled { get; set; }

	/// <summary>
	/// MR08：诊断时是否保留**脱敏后**的证据摘录。
	/// 默认 false —— 历史只保存脱敏摘要，不落原始日志正文；开启后导出才带证据摘录。
	/// </summary>
	public bool DiagnosticKeepEvidence { get; set; }

	public bool UseMirror { get; set; }

	/// <summary>下载源：official / bmclapi（v1.0.4 起 mcbbs 已下线，旧值由 MirrorHelper.Normalize 迁移）</summary>
	public string DownloadSource { get; set; } = "official";

	/// <summary>
	/// 用户是否在设置里手动选过下载源。人工选择后置位，保证配置读入时不被迁移逻辑改写。
	/// </summary>
	public bool DownloadSourceUserSelected { get; set; }

	/// <summary>
	/// 历史字段：旧版「首次自动测速」完成标记。v1.0.11 起自动换源已停用，不再置位；
	/// 保留仅为兼容旧配置（含该字段的 config.json 仍可正常读入）。
	/// </summary>
	public bool DownloadSourceAutoSelected { get; set; }

	/// <summary>自更新 manifest 地址；留空表示不检查更新。</summary>
	public string UpdateUrl { get; set; } = string.Empty;

	/// <summary>HTTP 代理开关</summary>
	public bool ProxyEnabled { get; set; }

	/// <summary>HTTP 代理地址</summary>
	public string ProxyHost { get; set; } = string.Empty;

	/// <summary>HTTP 代理端口</summary>
	public int ProxyPort { get; set; }

	/// <summary>HTTP 代理用户名（可选）</summary>
	public string ProxyUsername { get; set; } = string.Empty;

	/// <summary>HTTP 代理密码（可选）</summary>
	[JsonIgnore]
	public string ProxyPassword { get; set; } = string.Empty;

	/// <summary>游戏启动后自动最小化启动器（Issue #7 P0-#1：默认 true，避免启动器挡住游戏窗口；用户可关闭）</summary>
	public bool MinimizeOnLaunch { get; set; } = true;

	/// <summary>游戏退出后自动关闭启动器</summary>
	public bool AutoCloseOnExit { get; set; }

	/// <summary>
	/// R2-02：是否启用"Clash 类 TUN/fake-ip 新闻图片兼容"。
	/// 默认 false（fail closed）；仅在用户显式开启后，才允许 NewsImageProxyService 选择 198.18/15 fake-ip 地址。
	/// 序列化/反序列化与 PatchConfig 必须保留精确布尔语义；缺字段、字符串或数字均视为缺省。
	/// </summary>
	[JsonPropertyName("newsFakeIpCompat")]
	public bool NewsFakeIpCompat { get; set; }

	/// <summary>v1.6.2：模组搜索本地化开关（默认 true；未配置在线密钥时自动仅用离线词典）。</summary>
	public bool TranslationEnabled { get; set; } = true;

	/// <summary>v1.6.2：翻译服务商（"glossary"=仅离线词典，"baidu"=百度翻译 OPEN API）。</summary>
	public string TranslationProvider { get; set; } = "glossary";


	/// <summary>
	/// v1.6.5：界面外观（深浅模式 + 强调色）。
	/// <para>
	/// 此前外观只存在于前端内存（<c>v2-shell.js</c> 的 <c>STATE.themeOverride</c>），
	/// 关掉应用再打开就回「跟随系统」，用户在外观页设过的深浅与强调色全部丢失。
	/// 现在随 <c>POST /api/config</c> 的既有补丁落盘，由 <c>/api/state</c> 回给前端做冷启动恢复。
	/// </para>
	/// <para>旧 config.json 没有该字段时反序列化保持默认值（system + null），无需迁移。</para>
	/// </summary>
	[JsonPropertyName("appearance")]
	[JsonConverter(typeof(LenientAppearanceConverter))]
	public AppearanceConfig Appearance { get; set; } = new AppearanceConfig();

	/// <summary>v1.6.2：百度翻译 OPEN API AppID（非敏感标识；SecretKey 单独存 SecretStore，不落 config.json）。</summary>
	public string TranslationAppId { get; set; } = string.Empty;
}

/// <summary>
/// appearance 的反序列化兜底：null / 非对象（"light"、42、[]）一律读成默认（system, null）；
/// 对象里 mode / accent 是数字或布尔时也按文本收下，交给 <see cref="AppearanceConfig.Normalize"/> 回落。
/// <para>
/// 为什么值得一个转换器：config.json 是用户盘上的单点文件，一个形状不对的外观字段会让
/// 整份配置反序列化失败、只能回退默认值 —— 用户其它设置跟着一起丢。
/// 这里把损失收窄到「外观回落跟随系统」，与「缺字段默认 system，不得白屏」同一口径。
/// </para>
/// </summary>
public sealed class LenientAppearanceConverter : JsonConverter<AppearanceConfig>
{
	/// <summary>JSON null 也走 <see cref="Read"/>（默认实现会把 null 直接写成 null 引用）。</summary>
	public override bool HandleNull => true;

	public override AppearanceConfig Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
	{
		if (reader.TokenType != JsonTokenType.StartObject)
		{
			// 吃掉整段值（字符串/数字/数组/null），返回默认：外观只是回落，不是解析失败
			using JsonDocument _ = JsonDocument.ParseValue(ref reader);
			return new AppearanceConfig();
		}

		using JsonDocument document = JsonDocument.ParseValue(ref reader);
		AppearanceConfig parsed = new AppearanceConfig();
		foreach (JsonProperty property in document.RootElement.EnumerateObject())
		{
			if (string.Equals(property.Name, "mode", StringComparison.OrdinalIgnoreCase))
			{
				parsed.Mode = TokenText(property.Value) ?? string.Empty;
			}
			else if (string.Equals(property.Name, "accent", StringComparison.OrdinalIgnoreCase))
			{
				parsed.Accent = TokenText(property.Value);
			}
		}

		return AppearanceConfig.Normalize(parsed);
	}

	public override void Write(Utf8JsonWriter writer, AppearanceConfig value, JsonSerializerOptions options)
	{
		AppearanceConfig normalized = AppearanceConfig.Normalize(value);
		writer.WriteStartObject();
		writer.WriteString("mode", normalized.Mode);
		if (normalized.Accent == null)
		{
			writer.WriteNull("accent");
		}
		else
		{
			writer.WriteString("accent", normalized.Accent);
		}
		writer.WriteEndObject();
	}

	private static string? TokenText(JsonElement value)
	{
		switch (value.ValueKind)
		{
			case JsonValueKind.String:
				return value.GetString();
			case JsonValueKind.Number:
			case JsonValueKind.True:
			case JsonValueKind.False:
				return value.GetRawText();
			default:
				return null;
		}
	}
}

/// <summary>
/// v1.6.5：界面外观的持久化形状。
/// <para>
/// 形状：<c>mode</c> ∈ <c>system | light | dark</c>；<c>accent</c> ∈ <c>#RRGGBB</c> 或 null（null = 用系统强调色）。
/// 「跟随系统」是默认值，也是读路径的回落值：<b>读</b>永远宽松（脏数据不抛异常、不白屏），
/// <b>写</b>永远严格（前端发来非法值直接拒绝，不静默改写用户意图）。
/// </para>
/// </summary>
public sealed class AppearanceConfig
{
	public const string ModeSystem = "system";

	public const string ModeLight = "light";

	public const string ModeDark = "dark";

	/// <summary>system（默认，跟随 Windows） | light | dark。</summary>
	[JsonPropertyName("mode")]
	public string Mode { get; set; } = ModeSystem;

	/// <summary>强调色 #RRGGBB（大写归一）；null = 使用系统强调色。</summary>
	[JsonPropertyName("accent")]
	public string? Accent { get; set; }

	/// <summary>
	/// 读路径归一：null / 非法 mode / 非法 accent 一律回落（system, null），绝不抛异常。
	/// 冷启动时配置可能来自旧版本或半写入的文件，这里不允许让界面白屏。
	/// </summary>
	public static AppearanceConfig Normalize(AppearanceConfig? value)
	{
		return new AppearanceConfig
		{
			Mode = NormalizedMode(value == null ? null : value.Mode, throwOnInvalid: false) ?? ModeSystem,
			Accent = LenientAccent(value == null ? null : value.Accent)
		};
	}

	/// <summary>
	/// <c>/api/state</c> 的对外形状：键名小写，与前端 <c>STATE.config.appearance</c> 逐字段对齐。
	/// 返回匿名对象（不是 AppConfig 的整包），避免把这条配置顺手扩成「全量回显」。
	/// </summary>
	public static object ToApiState(AppearanceConfig? value)
	{
		AppearanceConfig normalized = Normalize(value);
		return new { mode = normalized.Mode, accent = normalized.Accent };
	}

	/// <summary>
	/// 写路径：把 <c>POST /api/config</c> 里的 appearance 子对象并进现有配置。
	/// <para>
	/// 子字段缺失 = 保持原值（与 PatchConfig 其余字段同一语义：只改请求里真的出现的键）；
	/// 值非法 = <see cref="InvalidOperationException"/>（走既有 HTTP 400 映射），且因为抛出发生在
	/// <c>SaveConfig</c> 之前，盘上的旧值保持不动。
	/// </para>
	/// </summary>
	public static AppearanceConfig ApplyPatch(AppearanceConfig? current, JsonElement patch)
	{
		if (patch.ValueKind != JsonValueKind.Object)
		{
			throw new InvalidOperationException("appearance 必须是对象（含 mode 与 accent 的 JSON 对象）。");
		}

		AppearanceConfig normalized = Normalize(current);
		string mode = normalized.Mode;
		string? accent = normalized.Accent;

		if (patch.TryGetProperty("mode", out JsonElement modeElement))
		{
			if (modeElement.ValueKind != JsonValueKind.String)
			{
				throw new InvalidOperationException("appearance.mode 必须是字符串（system / light / dark）。");
			}
			mode = NormalizedMode(modeElement.GetString(), throwOnInvalid: true)!;
		}

		if (patch.TryGetProperty("accent", out JsonElement accentElement))
		{
			if (accentElement.ValueKind == JsonValueKind.Null)
			{
				accent = null;
			}
			else if (accentElement.ValueKind == JsonValueKind.String)
			{
				accent = StrictAccent(accentElement.GetString());
			}
			else
			{
				throw new InvalidOperationException("appearance.accent 必须是 #RRGGBB 字符串，或 null 表示跟随系统强调色。");
			}
		}

		return new AppearanceConfig { Mode = mode, Accent = accent };
	}

	private static string? NormalizedMode(string? raw, bool throwOnInvalid)
	{
		string text = (raw ?? string.Empty).Trim().ToLowerInvariant();
		if (text.Length == 0)
		{
			if (throwOnInvalid) throw new InvalidOperationException("appearance.mode 不能为空（system / light / dark）。");
			return null;
		}
		if (text == ModeSystem || text == ModeLight || text == ModeDark) return text;
		if (throwOnInvalid) throw new InvalidOperationException($"appearance.mode 只能是 system、light 或 dark，收到：{raw}。");
		return null;
	}

	private static string? LenientAccent(string? raw)
	{
		string? hex = HexDigits(raw);
		return hex == null ? null : "#" + hex;
	}

	private static string? StrictAccent(string? raw)
	{
		string text = (raw ?? string.Empty).Trim();
		if (text.Length == 0) return null;
		string? hex = HexDigits(text);
		if (hex == null) throw new InvalidOperationException($"appearance.accent 必须是 #RRGGBB 十六进制颜色，收到：{raw}。");
		return "#" + hex;
	}

	/// <summary>拆出 6 位十六进制数字（大小写皆可、允许带 #）；不是合法 6 位则返回 null。</summary>
	private static string? HexDigits(string? raw)
	{
		string text = (raw ?? string.Empty).Trim();
		if (text.StartsWith("#", StringComparison.Ordinal)) text = text.Substring(1);
		if (text.Length != 6) return null;
		foreach (char ch in text)
		{
			bool isHex = (ch >= '0' && ch <= '9')
				|| (ch >= 'a' && ch <= 'f')
				|| (ch >= 'A' && ch <= 'F');
			if (!isHex) return null;
		}
		return text.ToUpperInvariant();
	}
}
