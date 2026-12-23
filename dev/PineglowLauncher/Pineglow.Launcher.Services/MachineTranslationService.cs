using System;
using System.Collections.Generic;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 在线翻译提供商抽象（v1.6.2 模组本地化）。
/// 未配置密钥时 <see cref="IsConfigured"/> 为 false，调用方自动降级为仅离线词典且不报错。
/// </summary>
public interface ITranslationProvider
{
	/// <summary>服务商稳定标识（例如 "baidu"）。</summary>
	string ProviderId { get; }

	/// <summary>是否已具备发起在线请求的凭据（缺任一项即视为禁用）。</summary>
	bool IsConfigured { get; }

	/// <summary>批量翻译文本；返回与输入等长的列表（未能翻出的条目为空串）。</summary>
	Task<IReadOnlyList<string>> TranslateBatchAsync(IReadOnlyList<string> texts, string targetLang, CancellationToken ct);

	/// <summary>连接自检（设置页「测试连接」调用）。</summary>
	Task<(bool Ok, string Message)> TestConnectionAsync(CancellationToken ct);
}

/// <summary>
/// 翻译服务出站端点白名单策略（与 <see cref="AiEndpointPolicy"/> 同构，fail closed）。
/// 只允许经审计的 HTTPS 官方翻译端点；拒绝 HTTP、userinfo、IP、loopback、相似后缀与未知主机。
/// </summary>
public static class TranslationEndpointPolicy
{
	public enum Decision
	{
		Allow,
		Reject
	}

	public sealed record Evaluation(Decision Decision, string? ReasonCode, string? Reason);

	/// <summary>百度翻译开放平台官方 HTTPS 端点。</summary>
	public const string BaiduTranslateEndpoint = "https://fanyi-api.baidu.com/api/trans/vip/translate";

	private static readonly HashSet<string> AllowedEndpoints = new(StringComparer.OrdinalIgnoreCase)
	{
		BaiduTranslateEndpoint
	};

	public static bool IsAllowedEndpoint(string? url) => Evaluate(url).Decision == Decision.Allow;

	public static Evaluation Evaluate(string? url)
	{
		if (string.IsNullOrWhiteSpace(url))
		{
			return new Evaluation(Decision.Reject, "endpoint_empty", "翻译端点为空");
		}

		if (!Uri.TryCreate(url.Trim(), UriKind.Absolute, out Uri? uri))
		{
			return new Evaluation(Decision.Reject, "endpoint_malformed", "翻译端点不是合法的绝对 URI");
		}

		if (!string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
		{
			return new Evaluation(Decision.Reject, "endpoint_not_https", "翻译端点仅允许 HTTPS");
		}

		if (!string.IsNullOrEmpty(uri.UserInfo))
		{
			return new Evaluation(Decision.Reject, "endpoint_has_userinfo", "翻译端点不允许包含 userinfo");
		}

		string host = uri.Host;
		if (string.IsNullOrEmpty(host))
		{
			return new Evaluation(Decision.Reject, "endpoint_empty_host", "翻译端点主机名为空");
		}

		if (string.Equals(host, "localhost", StringComparison.OrdinalIgnoreCase)
			|| (IPAddress.TryParse(host, out IPAddress? ip) && IPAddress.IsLoopback(ip)))
		{
			return new Evaluation(Decision.Reject, "endpoint_loopback", "翻译端点不允许回环地址");
		}

		if ((host.StartsWith('[') && host.EndsWith(']')) || IPAddress.TryParse(host, out _))
		{
			return new Evaluation(Decision.Reject, "endpoint_ip_literal", "翻译端点不允许 IP 字面量");
		}

		if (host.Contains("baidu.com", StringComparison.OrdinalIgnoreCase)
			&& !string.Equals(host, "fanyi-api.baidu.com", StringComparison.OrdinalIgnoreCase))
		{
			return new Evaluation(Decision.Reject, "endpoint_similar_suffix", "疑似仿冒允许域名的主机被拒绝");
		}

		string normalized = uri.GetLeftPart(UriPartial.Path).TrimEnd('/');
		foreach (string allowed in AllowedEndpoints)
		{
			if (string.Equals(normalized, allowed.TrimEnd('/'), StringComparison.OrdinalIgnoreCase))
			{
				return new Evaluation(Decision.Allow, null, null);
			}
		}

		return new Evaluation(Decision.Reject, "endpoint_not_allowed", "翻译端点不在允许白名单中");
	}
}

/// <summary>
/// 百度翻译 OPEN API 实现。
/// 使用宿主传入的 <see cref="HttpClient"/>（来自 <see cref="OutboundHttp.Api"/>，不自建客户端），
/// 发送前必经 <see cref="TranslationEndpointPolicy.Evaluate"/>，并确保密钥与签名永不进入日志或异常消息。
/// </summary>
public sealed class BaiduTranslationProvider : ITranslationProvider
{
	public const string DefaultEndpoint = TranslationEndpointPolicy.BaiduTranslateEndpoint;
	private const int MaxQueryCharsPerCall = 1800;

	private readonly string _appId;
	private readonly string _secretKey;
	private readonly HttpClient _http;
	private readonly string _endpoint;

	public BaiduTranslationProvider(string? appId, string? secretKey, HttpClient http, string? endpoint = null)
	{
		_appId = (appId ?? string.Empty).Trim();
		_secretKey = (secretKey ?? string.Empty).Trim();
		_http = http ?? throw new ArgumentNullException(nameof(http));
		_endpoint = string.IsNullOrWhiteSpace(endpoint) ? DefaultEndpoint : endpoint.Trim();
	}

	public string ProviderId => "baidu";

	public bool IsConfigured => !string.IsNullOrWhiteSpace(_appId) && !string.IsNullOrWhiteSpace(_secretKey);

	public async Task<IReadOnlyList<string>> TranslateBatchAsync(IReadOnlyList<string> texts, string targetLang, CancellationToken ct)
	{
		if (texts == null || texts.Count == 0)
		{
			return Array.Empty<string>();
		}

		if (!IsConfigured)
		{
			return new string[texts.Count];
		}

		TranslationEndpointPolicy.Evaluation eval = TranslationEndpointPolicy.Evaluate(_endpoint);
		if (eval.Decision != TranslationEndpointPolicy.Decision.Allow)
		{
			throw new InvalidOperationException("翻译端点被出站策略拒绝：" + (eval.Reason ?? eval.ReasonCode));
		}

		string toLang = MapBaiduTargetLang(targetLang);
		string[] output = new string[texts.Count];

		// 百度 API 用换行分隔多条文本；按字符预算分块，避免单次超 6000 字节限制。
		List<int> chunkIndexes = new List<int>();
		List<string> chunkLines = new List<string>();
		int currentChars = 0;

		for (int i = 0; i < texts.Count; i++)
		{
			string clean = NormalizeSingleLine(texts[i]);
			if (string.IsNullOrEmpty(clean))
			{
				output[i] = string.Empty;
				continue;
			}

			if (chunkLines.Count > 0 && currentChars + clean.Length + 1 > MaxQueryCharsPerCall)
			{
				await TranslateChunkAsync(chunkIndexes, chunkLines, toLang, output, ct).ConfigureAwait(false);
				chunkIndexes.Clear();
				chunkLines.Clear();
				currentChars = 0;
			}

			chunkIndexes.Add(i);
			chunkLines.Add(clean);
			currentChars += clean.Length + 1;
		}

		if (chunkLines.Count > 0)
		{
			await TranslateChunkAsync(chunkIndexes, chunkLines, toLang, output, ct).ConfigureAwait(false);
		}

		return output;
	}

	public async Task<(bool Ok, string Message)> TestConnectionAsync(CancellationToken ct)
	{
		if (!IsConfigured)
		{
			return (false, "未配置百度翻译 AppID 或密钥，当前仅使用内置离线词典。");
		}

		try
		{
			IReadOnlyList<string> res = await TranslateBatchAsync(new[] { "Minecraft" }, "zh-CN", ct).ConfigureAwait(false);
			string translated = res.Count > 0 ? res[0] : string.Empty;
			if (string.IsNullOrWhiteSpace(translated))
			{
				return (false, "连接成功但未返回有效译文，请检查服务商配额或凭据。");
			}
			return (true, $"连接成功（测试结果：Minecraft → {translated}）。");
		}
		catch (OperationCanceledException)
		{
			return (false, "连接超时（超过 3 秒），请检查网络或代理设置。");
		}
		catch (Exception ex)
		{
			return (false, "连接失败：" + SanitizeSecret(ex.Message, _appId, _secretKey));
		}
	}

	private async Task TranslateChunkAsync(
		List<int> indexes,
		List<string> lines,
		string toLang,
		string[] output,
		CancellationToken ct)
	{
		string q = string.Join("\n", lines);
		string salt = RandomNumberGenerator.GetInt32(100000, 99999999).ToString();
		string sign = ComputeBaiduSign(_appId, q, salt, _secretKey);

		using FormUrlEncodedContent form = new FormUrlEncodedContent(new[]
		{
			new KeyValuePair<string, string>("q", q),
			new KeyValuePair<string, string>("from", "auto"),
			new KeyValuePair<string, string>("to", toLang),
			new KeyValuePair<string, string>("appid", _appId),
			new KeyValuePair<string, string>("salt", salt),
			new KeyValuePair<string, string>("sign", sign),
		});

		using HttpRequestMessage req = new HttpRequestMessage(HttpMethod.Post, _endpoint)
		{
			Content = form
		};
		using HttpResponseMessage resp = await _http.SendAsync(req, ct).ConfigureAwait(false);
		string body = await resp.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
		if (!resp.IsSuccessStatusCode)
		{
			throw new HttpRequestException($"百度翻译返回 HTTP {(int)resp.StatusCode}");
		}

		using JsonDocument doc = JsonDocument.Parse(body);
		JsonElement root = doc.RootElement;
		if (root.TryGetProperty("error_code", out JsonElement errCodeEl))
		{
			string code = errCodeEl.ToString();
			if (!string.Equals(code, "52000", StringComparison.Ordinal))
			{
				string errMsg = root.TryGetProperty("error_msg", out JsonElement msgEl) ? (msgEl.GetString() ?? string.Empty) : string.Empty;
				throw new InvalidOperationException($"百度翻译错误 {code}：{SanitizeSecret(errMsg, _appId, _secretKey)}");
			}
		}

		if (root.TryGetProperty("trans_result", out JsonElement arr) && arr.ValueKind == JsonValueKind.Array)
		{
			int pos = 0;
			foreach (JsonElement item in arr.EnumerateArray())
			{
				if (pos >= indexes.Count) break;
				string dst = item.TryGetProperty("dst", out JsonElement dstEl) ? (dstEl.GetString() ?? string.Empty) : string.Empty;
				output[indexes[pos]] = dst.Trim();
				pos++;
			}
		}
	}

	internal static string ComputeBaiduSign(string appId, string q, string salt, string secretKey)
	{
		byte[] bytes = Encoding.UTF8.GetBytes(appId + q + salt + secretKey);
		byte[] hash = MD5.HashData(bytes);
		return Convert.ToHexString(hash).ToLowerInvariant();
	}

	internal static string MapBaiduTargetLang(string? targetLang)
	{
		string raw = (targetLang ?? "zh-CN").Trim().ToLowerInvariant();
		if (raw.StartsWith("zh", StringComparison.Ordinal)) return "zh";
		if (raw.StartsWith("en", StringComparison.Ordinal)) return "en";
		return "zh";
	}

	internal static string SanitizeSecret(string? message, string? appId, string? secretKey)
	{
		string text = message ?? string.Empty;
		if (!string.IsNullOrEmpty(secretKey))
		{
			text = text.Replace(secretKey, "***", StringComparison.Ordinal);
		}
		if (!string.IsNullOrEmpty(appId) && appId.Length >= 4)
		{
			text = text.Replace(appId, "***", StringComparison.Ordinal);
		}
		return text;
	}

	private static string NormalizeSingleLine(string? text)
	{
		if (string.IsNullOrWhiteSpace(text)) return string.Empty;
		return text.Replace("\r\n", " ").Replace('\r', ' ').Replace('\n', ' ').Trim();
	}

	/// <summary>按配置构造在线翻译提供商；未启用在线或未配密钥时返回 null（自动降级仅词典）。</summary>
	public static ITranslationProvider? CreateFromConfig(
		string? provider,
		string? appId,
		string? secretKey,
		HttpClient http)
	{
		string p = (provider ?? string.Empty).Trim().ToLowerInvariant();
		if (p != "baidu") return null;
		string key = secretKey ?? string.Empty;
		if (string.IsNullOrEmpty(key))
		{
			try { key = SecretStore.Load(TranslationService.SecretKeyName); } catch { key = string.Empty; }
		}
		var baidu = new BaiduTranslationProvider(appId, key, http);
		return baidu.IsConfigured ? baidu : null;
	}
}
