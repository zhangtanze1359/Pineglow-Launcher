using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 主题工作室（T-60，设计 §9 七条路由）。
/// <para>
/// profile 本体走 ConfigStore（串行锁 + 原子替换）；图片走 <see cref="ThemeAssetStore"/>，
/// 只存 assetId 引用。任何 4xx 路径零落盘（先校验、后写入）。
/// 资产根随 host 依赖：<c>Host.Dependencies.Roots.Themes</c>（空时兜底配置目录）。
/// 写路径（create/update/delete/apply 的读-改-写）统一在 <see cref="LocalApiDomains.ThemeGate"/>
/// 下串行——只靠 ConfigStore 的保存锁挡不住 Load→Save 之间的覆盖（实测并发 create 只留 1 条）。
/// </para>
/// </summary>
public static partial class LocalApiService
{
	private static object ThemeWriteGate => Domains.ThemeGate;

	private static ThemeAssetStore ThemeAssets()
	{
		string root = Host.Dependencies.Roots.Themes;
		if (string.IsNullOrWhiteSpace(root))
		{
			root = System.IO.Path.Combine(PlatformPaths.GetConfigDirectory(), "themes");
		}
		return new ThemeAssetStore(root);
	}

	private static async Task WriteThemeErrorAsync(HttpListenerResponse response, int status, string code, string message)
	{
		await WriteJsonAsync(response, status, new { error = code, message });
	}

	private static object ThemeProfileJson(ThemeProfile profile) => new
	{
		profile.Id,
		profile.Name,
		profile.SchemaVersion,
		profile.Mode,
		tokens = profile.Tokens,
		background = profile.Background == null
			? null
			: new { profile.Background.AssetId, profile.Background.Fit, profile.Background.Dim },
		profile.CreatedAt,
		profile.UpdatedAt
	};

	// 1) GET /api/theme/profiles
	private static async Task HandleListThemeProfilesAsync(HttpListenerResponse response)
	{
		AppConfig config;
		try
		{
			config = LoadConfig();
		}
		catch (Exception ex)
		{
			LauncherLog.Error("[LocalApi] theme profiles 读取失败: " + ex.Message, ex);
			await WriteThemeErrorAsync(response, 500, "storage_unavailable", "配置存储暂时不可用，请稍后重试。");
			return;
		}

		var (valid, corrupt, selected) = ThemeProfileStore.NormalizeLoaded(config.ThemeProfiles, config.SelectedThemeProfileId);
		// F4/F5（T-63）：读取路径**不删**损坏条目（设计 §2.2「不整包重写」）；
		// 只在选择回退时落盘 selection 一项，profiles 列表原样保留，
		// 这样 ignoredCorruptCount 跨请求稳定（先前首读删条目导致计数 1→0、toast 与接口不一致）。
		if (!string.Equals(selected, config.SelectedThemeProfileId, StringComparison.Ordinal))
		{
			lock (ThemeWriteGate)
			{
				config.SelectedThemeProfileId = selected;
				SaveConfig(config);
			}
			LauncherLog.Warn($"[LocalApi] 主题选择损坏回退：忽略 {corrupt} 条损坏 profile（保留原样），selection 回退默认");
		}

		await WriteJsonAsync(response, 200, new
		{
			profiles = valid.Select(ThemeProfileJson).ToArray(),
			selectedId = selected,
			ignoredCorruptCount = corrupt
		});
	}

	// 2) POST /api/theme/profiles
	private static async Task HandleCreateThemeProfileAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		var (profile, error) = await ReadThemeProfileBodyAsync(request);
		if (error != null)
		{
			await WriteThemeErrorAsync(response, 400, error.Value.Code, error.Value.Message);
			return;
		}

		ThemeProfile created;
		bool quotaExceeded;
		lock (ThemeWriteGate)
		{
			AppConfig config = LoadConfig();
			var (valid, _, selected) = ThemeProfileStore.NormalizeLoaded(config.ThemeProfiles, config.SelectedThemeProfileId);
			quotaExceeded = valid.Count >= ThemeProfileStore.MaxProfiles;
			created = profile!;
			if (!quotaExceeded)
			{
				created.Id = "tp-" + Guid.NewGuid().ToString("D");
				DateTimeOffset now = DateTimeOffset.UtcNow;
				created.CreatedAt = now;
				created.UpdatedAt = now;
				created.SchemaVersion = ThemeProfileStore.SchemaVersion;
				created.Mode = "single";
				created.Tokens = ThemeProfileStore.NormalizeTokens(created.Tokens);
				created.Name = created.Name.Trim();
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
		await WriteJsonAsync(response, 200, new { profile = ThemeProfileJson(created) });
	}

	// 3) PUT /api/theme/profiles/{id}
	private static async Task HandleUpdateThemeProfileAsync(HttpListenerRequest request, HttpListenerResponse response, string id)
	{
		if (string.Equals(id, ThemeProfileStore.BuiltinDefaultId, StringComparison.Ordinal))
		{
			await WriteThemeErrorAsync(response, 400, "builtin_readonly", "内置默认主题不可编辑。");
			return;
		}

		var (profile, error) = await ReadThemeProfileBodyAsync(request);
		if (error != null)
		{
			await WriteThemeErrorAsync(response, 400, error.Value.Code, error.Value.Message);
			return;
		}

		ThemeProfile? updated = null;
		lock (ThemeWriteGate)
		{
			AppConfig config = LoadConfig();
			var (_, _, selected) = ThemeProfileStore.NormalizeLoaded(config.ThemeProfiles, config.SelectedThemeProfileId);
			// F4/F5：在原始列表里定位（含损坏条目，可被 PUT 修复）；没找到才 404。
			ThemeProfile? existing = config.ThemeProfiles?.FirstOrDefault(p => p != null && string.Equals(p.Id, id, StringComparison.Ordinal));
			if (existing != null)
			{
				existing.Name = profile!.Name.Trim();
				existing.Mode = "single";
				existing.SchemaVersion = ThemeProfileStore.SchemaVersion;
				existing.Tokens = ThemeProfileStore.NormalizeTokens(profile.Tokens);
				existing.Background = profile.Background;
				existing.UpdatedAt = DateTimeOffset.UtcNow;
				config.SelectedThemeProfileId = selected;
				SaveConfig(config);
				updated = existing;
			}
		}

		if (updated == null)
		{
			await WriteThemeErrorAsync(response, 404, "not_found", "主题不存在，可能已被删除。");
			return;
		}
		await WriteJsonAsync(response, 200, new { profile = ThemeProfileJson(updated) });
	}

	// 4) DELETE /api/theme/profiles/{id}
	private static async Task HandleDeleteThemeProfileAsync(HttpListenerResponse response, string id)
	{
		if (string.Equals(id, ThemeProfileStore.BuiltinDefaultId, StringComparison.Ordinal))
		{
			await WriteThemeErrorAsync(response, 400, "builtin_readonly", "内置默认主题不可删除。");
			return;
		}

		bool found = false;
		bool fallback = false;
		string? orphanedAsset = null;
		lock (ThemeWriteGate)
		{
			AppConfig config = LoadConfig();
			var (_, _, selected) = ThemeProfileStore.NormalizeLoaded(config.ThemeProfiles, config.SelectedThemeProfileId);
			// F4/F5：在原始列表里定位（损坏条目也能删），其余条目（含损坏）原样保留。
			ThemeProfile? existing = config.ThemeProfiles?.FirstOrDefault(p => p != null && string.Equals(p.Id, id, StringComparison.Ordinal));
			if (existing != null)
			{
				found = true;
				orphanedAsset = existing.Background?.AssetId;
				config.ThemeProfiles!.Remove(existing);
				fallback = string.Equals(selected, id, StringComparison.Ordinal);
				if (fallback) selected = string.Empty;
				config.SelectedThemeProfileId = selected;
				SaveConfig(config);
			}
		}

		if (!found)
		{
			await WriteThemeErrorAsync(response, 404, "not_found", "主题不存在，可能已被删除。");
			return;
		}

		var assetGc = new List<string>();
		if (!string.IsNullOrWhiteSpace(orphanedAsset))
		{
			AppConfig config = LoadConfig();
			var (remaining, _, _) = ThemeProfileStore.NormalizeLoaded(config.ThemeProfiles, config.SelectedThemeProfileId);
			var referenced = remaining
				.Select(p => p.Background?.AssetId)
				.Where(a => !string.IsNullOrWhiteSpace(a))
				.Select(a => a!)
				.ToArray();
			try
			{
				(bool ok, List<string> deleted) = ThemeAssets().TryDeleteUnreferenced(orphanedAsset, referenced);
				if (ok) assetGc = deleted;
			}
			catch (Exception ex)
			{
				LauncherLog.Warn("[LocalApi] 主题资产 GC 失败（profile 已删，资产待下次清理）：" + ex.Message);
			}
		}

		await WriteJsonAsync(response, 200, new { deleted = true, selectionFallback = fallback, assetGc });
	}

	// 5) POST /api/theme/apply
	private static async Task HandleApplyThemeAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		var (body, bodyError) = await TryReadJsonObjectAsync(request);
		if (body == null)
		{
			await WriteThemeErrorAsync(response, 400, "invalid_schema", bodyError ?? "请求体必须是 JSON 对象。");
			return;
		}
		using JsonDocument doc = body;
		string profileId = JsonUtil.GetString(doc.RootElement, "profileId") ?? string.Empty;

		string? fallbackReason = null;
		bool notFound = false;
		Dictionary<string, string> derived;
		string? backgroundUrl = null;
		bool backgroundMissing = false;
		string newSelection;
		lock (ThemeWriteGate)
		{
			AppConfig config = LoadConfig();
			var (valid, _, selected) = ThemeProfileStore.NormalizeLoaded(config.ThemeProfiles, config.SelectedThemeProfileId);

			ThemeProfile? target = null;
			if (profileId.Length > 0)
			{
				target = valid.FirstOrDefault(p => string.Equals(p.Id, profileId, StringComparison.Ordinal));
				if (target == null)
				{
					// §9：选中项损坏时不报错，回退默认并带 fallbackReason；未选中的未知 id 才是 404。
					bool wasSelected = string.Equals(selected, profileId, StringComparison.Ordinal)
						|| config.ThemeProfiles.Any(p => p != null && string.Equals(p.Id, profileId, StringComparison.Ordinal));
					if (wasSelected) fallbackReason = "selected_corrupt";
					else notFound = true;
				}
			}

			derived = ThemeProfileStore.DeriveTokens(target?.Tokens);
			newSelection = target?.Id ?? string.Empty;
			// 404 路径零落盘；成功时也**只写 selection**，profiles 列表原样保留（F5：损坏条目不删）。
			if (!notFound && !string.Equals(newSelection, config.SelectedThemeProfileId, StringComparison.Ordinal))
			{
				config.SelectedThemeProfileId = newSelection;
				SaveConfig(config);
			}

			if (target?.Background != null && !string.IsNullOrWhiteSpace(target.Background.AssetId))
			{
				if (ThemeAssets().Exists(target.Background.AssetId))
				{
					backgroundUrl = "/api/theme/assets/" + target.Background.AssetId;
				}
				else
				{
					backgroundMissing = true;
				}
			}
		}

		if (notFound)
		{
			await WriteThemeErrorAsync(response, 404, "not_found", "主题不存在，可能已被删除。");
			return;
		}

		await WriteJsonAsync(response, 200, new
		{
			selectedId = newSelection,
			tokens = derived,
			backgroundUrl,
			backgroundMissing,
			fallbackReason
		});
	}

	// 6) POST /api/theme/assets
	private static async Task HandleImportThemeAssetAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		JsonDocument body;
		try
		{
			body = await ReadBodyAsync(request);
		}
		catch (JsonException)
		{
			await WriteThemeErrorAsync(response, 400, "invalid_schema", "请求体不是合法 JSON；需要 fileName 与 base64 内容。");
			return;
		}
		using (body)
		{
			if (body.RootElement.ValueKind != JsonValueKind.Object)
			{
				await WriteThemeErrorAsync(response, 400, "invalid_schema", "请求体必须是 JSON 对象。");
				return;
			}

			string? fileName = JsonUtil.GetString(body.RootElement, "fileName");
			string? base64 = JsonUtil.GetString(body.RootElement, "base64");
			if (string.IsNullOrWhiteSpace(base64))
			{
				await WriteThemeErrorAsync(response, 400, "invalid_schema", "缺少图片内容（base64）。");
				return;
			}

			byte[] bytes;
			try
			{
				bytes = Convert.FromBase64String(base64);
			}
			catch (FormatException)
			{
				await WriteThemeErrorAsync(response, 400, "invalid_image_format", "图片内容损坏（base64 解码失败），请重新选择文件。");
				return;
			}

			(ThemeAssetStore.ThemeAssetRecord? record, ThemeAssetStore.ImportError error) = ThemeAssets().Import(fileName, bytes);
			switch (error)
			{
				case ThemeAssetStore.ImportError.InvalidPath:
					await WriteThemeErrorAsync(response, 400, "invalid_path", "文件名不合法（不允许路径分隔或绝对路径）。");
					return;
				case ThemeAssetStore.ImportError.InvalidFormat:
					await WriteThemeErrorAsync(response, 400, "invalid_image_format", "不支持的图片格式：只允许 PNG/JPG/WebP（按文件内容识别）。");
					return;
				case ThemeAssetStore.ImportError.TooLarge:
					await WriteThemeErrorAsync(response, 413, "image_too_large", $"图片超过上限（{ThemeAssetStore.MaxSingleImageBytes / (1024 * 1024)} MiB）。");
					return;
				case ThemeAssetStore.ImportError.DimensionsExceeded:
					await WriteThemeErrorAsync(response, 400, "image_dimensions_exceeded", $"图片尺寸超过上限（{ThemeAssetStore.MaxDimension}×{ThemeAssetStore.MaxDimension}）。");
					return;
				case ThemeAssetStore.ImportError.QuotaExceeded:
					await WriteThemeErrorAsync(response, 409, "asset_quota_exceeded", "主题资产总量已达上限（200 MiB），请删除不用的背景图。");
					return;
			}

			await WriteJsonAsync(response, 200, new
			{
				record!.AssetId,
				record.Sha256,
				record.Size,
				record.Mime
			});
		}
	}

	// 7) GET /api/theme/assets/{id}
	private static async Task HandleGetThemeAssetAsync(HttpListenerResponse response, string assetId)
	{
		if (!ThemeAssetStore.IsValidAssetId(assetId))
		{
			await WriteThemeErrorAsync(response, 400, "invalid_path", "资产 id 不合法。");
			return;
		}

		if (!ThemeAssets().TryRead(assetId, out byte[] bytes, out string mime))
		{
			await WriteThemeErrorAsync(response, 404, "not_found", "主题资产不存在或已损坏。");
			return;
		}

		response.StatusCode = 200;
		response.ContentType = mime;
		response.ContentLength64 = bytes.Length;
		response.Headers["Cache-Control"] = "public, max-age=31536000, immutable";
		await response.OutputStream.WriteAsync(bytes, 0, bytes.Length);
	}

	/// <summary>解析 create/update 的 profile body（去掉 id/时间戳由服务端生成）。</summary>
	private static async Task<(ThemeProfile? Profile, (string Code, string Message)? Error)> ReadThemeProfileBodyAsync(HttpListenerRequest request)
	{
		var (body, bodyError) = await TryReadJsonObjectAsync(request);
		if (body == null)
		{
			return (null, ("invalid_schema", bodyError ?? "请求体必须是 JSON 对象。"));
		}
		using JsonDocument doc = body;
		JsonElement root = doc.RootElement;

		string? name = JsonUtil.GetString(root, "name");
		string trimmed = (name ?? string.Empty).Trim();
		if (trimmed.Length == 0 || trimmed.Length > ThemeProfileStore.MaxNameLength)
		{
			return (null, ("invalid_name", $"名称须为 1..{ThemeProfileStore.MaxNameLength} 字符。"));
		}

		var tokens = new Dictionary<string, string>(StringComparer.Ordinal);
		if (root.TryGetProperty("tokens", out JsonElement tokensEl))
		{
			if (tokensEl.ValueKind != JsonValueKind.Object)
			{
				return (null, ("invalid_color", "tokens 必须是对象。"));
			}
			foreach (JsonProperty prop in tokensEl.EnumerateObject())
			{
				if (Array.IndexOf(ThemeProfileStore.SemanticTokens, prop.Name) < 0)
				{
					return (null, ("unknown_token", $"未知 token「{prop.Name}」。只允许编辑 8 个语义色。"));
				}
				if (prop.Value.ValueKind != JsonValueKind.String)
				{
					return (null, ("invalid_color", $"token「{prop.Name}」的值必须是颜色字符串。"));
				}
				string value = prop.Value.GetString() ?? string.Empty;
				var probe = new ThemeProfile { Name = "x", Tokens = new Dictionary<string, string> { [prop.Name] = value } };
				if (ThemeProfileStore.TryValidate(probe) != null)
				{
					return (null, ("invalid_color", $"token「{prop.Name}」的颜色不合法（需要 #rrggbb 或 #rrggbbaa）。"));
				}
				tokens[prop.Name] = value;
			}
		}

		ThemeBackground? background = null;
		if (root.TryGetProperty("background", out JsonElement bgEl) && bgEl.ValueKind == JsonValueKind.Object)
		{
			string assetId = JsonUtil.GetString(bgEl, "assetId") ?? string.Empty;
			string fit = JsonUtil.GetString(bgEl, "fit") ?? "cover";
			double dim = 0.35;
			if (bgEl.TryGetProperty("dim", out JsonElement dimEl) && dimEl.TryGetDouble(out double d)) dim = d;
			background = new ThemeBackground { AssetId = assetId, Fit = fit, Dim = dim };
			var probeBg = new ThemeProfile { Name = "x", Tokens = tokens, Background = background };
			if (ThemeProfileStore.TryValidate(probeBg) != null)
			{
				return (null, ("invalid_schema", "background 不合法（fit 只能 cover/contain/tile，dim 0..0.8，assetId 不能为空）。"));
			}
		}
		else if (root.TryGetProperty("background", out JsonElement bgBad) && bgBad.ValueKind != JsonValueKind.Null)
		{
			return (null, ("invalid_schema", "background 必须是对象或 null。"));
		}

		return (new ThemeProfile
		{
			Name = trimmed,
			Tokens = ThemeProfileStore.NormalizeTokens(tokens),
			Background = background,
			Mode = "single",
			SchemaVersion = ThemeProfileStore.SchemaVersion
		}, null);
	}
}
