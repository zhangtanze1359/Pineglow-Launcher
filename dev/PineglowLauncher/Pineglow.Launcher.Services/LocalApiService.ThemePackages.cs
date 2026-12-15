using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// T-95 主题包导入/导出（.pgtheme JSON）：
///   GET  /api/theme/profiles/{id}/export → application/json 附件 {format,schemaVersion,name,mode,...}
///   POST /api/theme/import {fileName, content} → 服务端严格复核后创建 profile（落盘）
/// 服务端复刻前端 parseAndValidatePgTheme 的严格口径，并额外拒绝未知顶层键 / 版本-模式不一致。
/// </summary>
public static partial class LocalApiService
{
	private const string PgThemeFormat = "pineglow-theme";
	private const int MaxPgThemePackageBytes = 2 * 1024 * 1024;

	private static readonly Regex PgThemeColorRegex = new Regex(@"^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$", RegexOptions.Compiled);

	private static readonly HashSet<string> PgThemeTopLevelKeys = new HashSet<string>(StringComparer.Ordinal)
	{
		"format", "schemaVersion", "name", "mode", "activeVariant", "tokens", "lightTokens", "background"
	};

	// GET /api/theme/profiles/{id}/export
	private static async Task HandleExportThemeProfileAsync(HttpListenerResponse response, string id)
	{
		AppConfig config;
		try
		{
			config = LoadConfig();
		}
		catch (Exception ex)
		{
			LauncherLog.Error("[LocalApi] 主题导出读取配置失败: " + ex.Message, ex);
			await WriteThemeErrorAsync(response, 500, "storage_unavailable", "配置存储暂时不可用，请稍后重试。");
			return;
		}

		string name;
		string mode;
		int schemaVersion;
		Dictionary<string, string> tokens;
		string? activeVariant = null;
		Dictionary<string, string>? lightTokens = null;

		if (string.Equals(id, ThemeProfileStore.BuiltinDefaultId, StringComparison.Ordinal))
		{
			name = "默认主题";
			mode = "single";
			schemaVersion = ThemeProfileStore.SchemaVersion;
			tokens = ThemeProfileStore.FillSemanticTokens(ThemeProfileStore.DefaultTokens(), ThemeProfileStore.DefaultTokens());
		}
		else
		{
			var (valid, _, _) = ThemeProfileStore.NormalizeLoaded(config.ThemeProfiles, config.SelectedThemeProfileId);
			ThemeProfile? profile = valid.FirstOrDefault(p => string.Equals(p.Id, id, StringComparison.Ordinal));
			if (profile == null)
			{
				await WriteThemeErrorAsync(response, 404, "not_found", "主题不存在或已损坏。");
				return;
			}
			bool isPair = string.Equals(profile.Mode, "pair", StringComparison.Ordinal);
			name = profile.Name.Trim();
			mode = isPair ? "pair" : "single";
			schemaVersion = isPair ? ThemeProfileStore.PairSchemaVersion : ThemeProfileStore.SchemaVersion;
			tokens = ThemeProfileStore.FillSemanticTokens(profile.Tokens, ThemeProfileStore.DefaultTokens());
			if (isPair)
			{
				activeVariant = profile.ActiveVariant == "light" ? "light" : "dark";
				lightTokens = ThemeProfileStore.FillSemanticTokens(profile.LightTokens, ThemeProfileStore.DefaultLightTokens());
			}
		}

		// 键序：format / schemaVersion / name / mode / [activeVariant] / tokens / [lightTokens] / background
		var package = new Dictionary<string, object?>
		{
			["format"] = PgThemeFormat,
			["schemaVersion"] = schemaVersion,
			["name"] = name,
			["mode"] = mode,
		};
		if (activeVariant != null) package["activeVariant"] = activeVariant;
		package["tokens"] = tokens;
		if (lightTokens != null) package["lightTokens"] = lightTokens;
		package["background"] = null;

		byte[] bytes = JsonSerializer.SerializeToUtf8Bytes(package, new JsonSerializerOptions
		{
			WriteIndented = true,
			Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
		});

		string safeName = Regex.Replace(name, @"[\\/:*?""<>|\x00-\x1F]", "_").Trim();
		if (safeName.Length == 0) safeName = string.Equals(id, ThemeProfileStore.BuiltinDefaultId, StringComparison.Ordinal) ? "default" : id;
		string fileName = safeName + ".pgtheme";
		string asciiName = Regex.Replace(fileName, @"[^\x20-\x7E]", "_").Replace("\"", "'");

		response.StatusCode = 200;
		response.ContentType = "application/json; charset=utf-8";
		response.Headers["Content-Disposition"] = "attachment; filename=\"" + asciiName
			+ "\"; filename*=UTF-8''" + Uri.EscapeDataString(fileName);
		response.Headers["X-Content-Type-Options"] = "nosniff";
		response.Headers["Cache-Control"] = "no-store";
		response.ContentLength64 = bytes.Length;
		await response.OutputStream.WriteAsync(bytes, 0, bytes.Length);
	}

	// POST /api/theme/import { fileName, content }
	private static async Task HandleImportThemePackageAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		var (body, bodyError) = await TryReadJsonObjectAsync(request);
		if (body == null)
		{
			await WriteThemeErrorAsync(response, 400, "invalid_pgtheme_json", bodyError ?? "请求体必须是 JSON 对象（fileName + content）。");
			return;
		}

		string fileName;
		string content;
		using (body)
		{
			JsonElement root = body.RootElement;
			if (!root.TryGetProperty("fileName", out JsonElement fnEl) || fnEl.ValueKind != JsonValueKind.String)
			{
				await WriteThemeErrorAsync(response, 400, "invalid_pgtheme_format", "仅允许导入 .pgtheme 主题包（缺少 fileName）。");
				return;
			}
			fileName = (fnEl.GetString() ?? string.Empty).Trim();
			if (fileName.Length == 0 || fileName.IndexOfAny(new[] { '/', '\\', ':' }) >= 0
				|| !fileName.EndsWith(".pgtheme", StringComparison.OrdinalIgnoreCase))
			{
				await WriteThemeErrorAsync(response, 400, "invalid_pgtheme_format", "仅允许导入 .pgtheme 主题包。");
				return;
			}
			if (!root.TryGetProperty("content", out JsonElement contentEl) || contentEl.ValueKind != JsonValueKind.String)
			{
				await WriteThemeErrorAsync(response, 400, "invalid_pgtheme_json", "缺少主题包内容（content）。");
				return;
			}
			content = contentEl.GetString() ?? string.Empty;
		}

		if (content.Length == 0 || string.IsNullOrWhiteSpace(content))
		{
			await WriteThemeErrorAsync(response, 400, "invalid_pgtheme_json", "主题包内容为空或不是合法 JSON。");
			return;
		}
		if (content.Length > MaxPgThemePackageBytes || Encoding.UTF8.GetByteCount(content) > MaxPgThemePackageBytes)
		{
			await WriteThemeErrorAsync(response, 413, "pgtheme_too_large", "主题包超过上限（2 MiB）。");
			return;
		}

		JsonDocument parsed;
		try
		{
			parsed = JsonDocument.Parse(content);
		}
		catch (JsonException)
		{
			await WriteThemeErrorAsync(response, 400, "invalid_pgtheme_json", "主题包内容不是合法 JSON。");
			return;
		}

		ThemeProfile parsedProfile;
		using (parsed)
		{
			(ThemeProfile? profile, (string Code, string Message)? error) = ValidatePgThemePackage(parsed.RootElement);
			if (error != null)
			{
				await WriteThemeErrorAsync(response, 400, error.Value.Code, error.Value.Message);
				return;
			}
			parsedProfile = profile!;
		}

		ThemeProfile? created = null;
		bool quotaExceeded;
		lock (ThemeWriteGate)
		{
			AppConfig config = LoadConfig();
			var (valid, _, selected) = ThemeProfileStore.NormalizeLoaded(config.ThemeProfiles, config.SelectedThemeProfileId);
			quotaExceeded = valid.Count >= ThemeProfileStore.MaxProfiles;
			if (!quotaExceeded)
			{
				DateTimeOffset now = DateTimeOffset.UtcNow;
				created = parsedProfile;
				created.Id = "tp-" + Guid.NewGuid().ToString("D");
				created.CreatedAt = now;
				created.UpdatedAt = now;
				created.Background = null;
				(config.ThemeProfiles ??= new List<ThemeProfile>()).Add(created);
				config.SelectedThemeProfileId = selected;
				SaveConfig(config);
			}
		}

		if (quotaExceeded)
		{
			await WriteThemeErrorAsync(response, 409, "quota_exceeded", $"主题数量已达上限（{ThemeProfileStore.MaxProfiles} 个），请先删除不用的主题。");
			return;
		}
		LauncherLog.Info($"[LocalApi] 导入主题包：{fileName} → {created!.Name}（{created.Id}）");
		await WriteJsonAsync(response, 200, new { profile = ThemeProfileJson(created) });
	}

	/// <summary>严格复核 .pgtheme 包（等价前端 parseAndValidatePgTheme + 未知顶层键/版本一致性）。</summary>
	private static (ThemeProfile? Profile, (string Code, string Message)? Error) ValidatePgThemePackage(JsonElement root)
	{
		if (root.ValueKind != JsonValueKind.Object)
		{
			return (null, ("invalid_pgtheme_schema", "主题包内容必须是 JSON 对象。"));
		}

		var seen = new HashSet<string>(StringComparer.Ordinal);
		foreach (JsonProperty prop in root.EnumerateObject())
		{
			if (!PgThemeTopLevelKeys.Contains(prop.Name) || !seen.Add(prop.Name))
			{
				return (null, ("invalid_pgtheme_schema", $"主题包含不支持的字段「{prop.Name}」。"));
			}
		}

		if (!root.TryGetProperty("format", out JsonElement formatEl) || formatEl.ValueKind != JsonValueKind.String
			|| !string.Equals(formatEl.GetString(), PgThemeFormat, StringComparison.Ordinal))
		{
			return (null, ("invalid_pgtheme_schema", "主题包 format 不正确（应为 pineglow-theme）。"));
		}
		if (!root.TryGetProperty("schemaVersion", out JsonElement svEl) || svEl.ValueKind != JsonValueKind.Number
			|| !svEl.TryGetInt32(out int schemaVersion) || (schemaVersion != 1 && schemaVersion != 2))
		{
			return (null, ("invalid_pgtheme_schema", "主题包 schemaVersion 只支持 1 或 2。"));
		}

		string name = string.Empty;
		if (root.TryGetProperty("name", out JsonElement nameEl) && nameEl.ValueKind == JsonValueKind.String)
		{
			name = (nameEl.GetString() ?? string.Empty).Trim();
		}
		int nameLength = 0;
		foreach (Rune _ in name.EnumerateRunes()) nameLength++;
		if (nameLength < 1 || nameLength > ThemeProfileStore.MaxNameLength)
		{
			return (null, ("invalid_pgtheme_schema", $"主题名称须为 1..{ThemeProfileStore.MaxNameLength} 字符。"));
		}

		if (!root.TryGetProperty("mode", out JsonElement modeEl) || modeEl.ValueKind != JsonValueKind.String)
		{
			return (null, ("invalid_pgtheme_schema", "主题包 mode 不正确（只能 single 或 pair）。"));
		}
		string mode = modeEl.GetString() ?? string.Empty;
		if (mode != "single" && mode != "pair")
		{
			return (null, ("invalid_pgtheme_schema", "主题包 mode 不正确（只能 single 或 pair）。"));
		}
		if ((schemaVersion == 1 && mode != "single") || (schemaVersion == 2 && mode != "pair"))
		{
			return (null, ("invalid_pgtheme_schema", "主题包 schemaVersion 与 mode 不一致。"));
		}

		if (root.TryGetProperty("background", out JsonElement bgEl) && bgEl.ValueKind != JsonValueKind.Null)
		{
			return (null, ("invalid_pgtheme_schema", "主题包 background 必须为 null。"));
		}

		if (!root.TryGetProperty("tokens", out JsonElement tokensEl) || !TryParseStrictTokens(tokensEl, out Dictionary<string, string>? darkTokens))
		{
			return (null, ("invalid_pgtheme_tokens", "主题包 tokens 不合法（必须是 8 个语义色的完整 #rrggbb/#rrggbbaa 映射）。"));
		}

		bool isPair = mode == "pair";
		string? activeVariant = null;
		Dictionary<string, string>? lightTokens = null;
		if (isPair)
		{
			if (seen.Contains("activeVariant"))
			{
				if (!root.TryGetProperty("activeVariant", out JsonElement avEl) || avEl.ValueKind != JsonValueKind.String)
				{
					return (null, ("invalid_pgtheme_schema", "主题包 activeVariant 只能是 dark 或 light。"));
				}
				string av = avEl.GetString() ?? string.Empty;
				if (av != "dark" && av != "light")
				{
					return (null, ("invalid_pgtheme_schema", "主题包 activeVariant 只能是 dark 或 light。"));
				}
				activeVariant = av;
			}
			activeVariant ??= "dark";
			if (!root.TryGetProperty("lightTokens", out JsonElement lightEl) || !TryParseStrictTokens(lightEl, out lightTokens))
			{
				return (null, ("invalid_pgtheme_tokens", "主题包 lightTokens 不合法（pair 需要完整的 8 语义色映射）。"));
			}
		}
		else
		{
			if (seen.Contains("activeVariant") || seen.Contains("lightTokens"))
			{
				return (null, ("invalid_pgtheme_schema", "single 主题包不接受 activeVariant 或 lightTokens。"));
			}
		}

		var profile = new ThemeProfile
		{
			Name = name,
			Mode = mode,
			SchemaVersion = isPair ? ThemeProfileStore.PairSchemaVersion : ThemeProfileStore.SchemaVersion,
			ActiveVariant = isPair ? activeVariant : null,
			Tokens = ThemeProfileStore.NormalizeTokens(darkTokens!),
			LightTokens = isPair ? ThemeProfileStore.NormalizeLightTokens(lightTokens) : null,
			Background = null
		};
		if (ThemeProfileStore.TryValidate(profile) != null)
		{
			return (null, ("invalid_pgtheme_schema", "主题包内容未通过模型校验。"));
		}
		return (profile, null);
	}

	/// <summary>严格 8 色映射：恰好 8 个白名单键、无重复、值均为合法 #rrggbb/#rrggbbaa。</summary>
	private static bool TryParseStrictTokens(JsonElement el, out Dictionary<string, string>? map)
	{
		map = null;
		if (el.ValueKind != JsonValueKind.Object) return false;
		var result = new Dictionary<string, string>(StringComparer.Ordinal);
		foreach (JsonProperty prop in el.EnumerateObject())
		{
			if (Array.IndexOf(ThemeProfileStore.SemanticTokens, prop.Name) < 0) return false;
			if (result.ContainsKey(prop.Name)) return false;
			if (prop.Value.ValueKind != JsonValueKind.String) return false;
			string value = (prop.Value.GetString() ?? string.Empty).Trim();
			if (!PgThemeColorRegex.IsMatch(value)) return false;
			result[prop.Name] = value;
		}
		if (result.Count != ThemeProfileStore.SemanticTokens.Length) return false;
		map = result;
		return true;
	}
}
