using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 自更新：从 manifest（GET updateUrl 返回 JSON）检查版本 → 下载新 exe 到 updates 目录 →
/// 校验 SHA256 → 生成替换脚本，待主进程退出后替换并重启。
/// </summary>
public static class UpdateService
{
	public static bool IsNewerVersion(string latest, string current)
	{
		if (string.IsNullOrWhiteSpace(latest) || string.IsNullOrWhiteSpace(current))
		{
			return false;
		}
		string[] a = latest.Trim().Split('.');
		string[] b = current.Trim().Split('.');
		int len = Math.Max(a.Length, b.Length);
		for (int i = 0; i < len; i++)
		{
			int x = i < a.Length && int.TryParse(a[i], out int av) ? av : 0;
			int y = i < b.Length && int.TryParse(b[i], out int bv) ? bv : 0;
			if (x != y)
			{
				return x > y;
			}
		}
		return false;
	}

	/// <summary>
	/// 单次清单拉取的结果（R03）：成功携带清单，失败携带**可读的分类原因**。
	/// 分类而不是只抛异常，是因为用户看到的必须是"主源 404 / 备用源超时"这类可判断的信息。
	/// </summary>
	public sealed record ManifestAttempt(string Url, bool Ok, string Reason);

	public sealed record ManifestFetchResult(
		UpdateManifest? Manifest,
		string SourceUrl,
		bool UsedFallback,
		IReadOnlyList<ManifestAttempt> Attempts,
		bool FromCache = false,
		DateTimeOffset? CachedAt = null)
	{
		public bool Ok => Manifest != null;

		/// <summary>给用户/API 的一句话失败摘要（只含分类原因，不含凭据或完整 URL 参数）。</summary>
		public string FailureSummary
		{
			get
			{
				if (Ok)
				{
					return string.Empty;
				}

				if (Attempts.Count == 0)
				{
					return "没有可用的更新清单地址";
				}

				System.Text.StringBuilder sb = new System.Text.StringBuilder("更新清单不可用：");
				for (int i = 0; i < Attempts.Count; i++)
				{
					if (i > 0)
					{
						sb.Append("；");
					}

					sb.Append(i == 0 ? "主源" : $"备用源{i}");
					sb.Append(' ').Append(Attempts[i].Reason);
				}

				return sb.ToString();
			}
		}
	}

	/// <summary>
	/// 默认的「单次尝试」超时。主源卡住时不能让备用源的预算被一起吃掉。
	/// <para>
	/// t53（Issue #7 #10）：**2.5 秒**。国内网络下 GitHub manifest 3.4s / Gitee 0.36s 是常态，
	/// 15 秒不是「异常阈值」而是「等死一个源」——两源本来就是并发请求，短超时 + 先到先用
	/// 比「串行等 15s 再回退」快一个数量级，也不会把「检查更新」拖成十几秒。
	/// </para>
	/// </summary>
	public static readonly TimeSpan DefaultManifestAttemptTimeout = TimeSpan.FromSeconds(2.5);

	/// <summary>
	/// 「先到先用」之后给其它源补结果的最大宽限（t53）。250ms 足够让同时起的两个源都返回，
	/// 从而保留 R03「旧主源不得遮蔽新备用源」的保护；真慢的源最多多等 250ms，不会回到「等 15s」。
	/// </summary>
	public static readonly TimeSpan ManifestFirstGrace = TimeSpan.FromMilliseconds(250);

	/// <summary>
	/// 取单个清单源的可注入实现（t53）。生产为 null → 直连 <see cref="FetchManifestAsync"/>（客户端由调用方传入）；
	/// 测试设置它用受控延迟/结果驱动「先到先用」，全程不碰网络。
	/// </summary>
	internal static Func<string, CancellationToken, Task<UpdateManifest?>>? ManifestFetcherForTest { get; set; }

	/// <summary>
	/// 组装清单地址链（R03）：用户自定义源优先（保留用户意图），其后是内置主源与备用源，按序去重。
	/// 只接受绝对 http/https 地址，其它一律丢弃（防止把本地路径或空串当成更新源）。
	/// </summary>
	/// <summary>
	/// 自更新源地址的写入口径（2026-12-27）。只接受绝对 http/https 地址；
	/// 空串表示回到默认主源。**安全上依赖签名，不依赖域名白名单**：
	/// 清单内容与下载地址都在 ES256 签名载荷里，指向恶意镜像也改不了发包哈希/版本说明。
	/// </summary>
	public const int UpdateUrlMaxLength = 2048;

	public static string NormalizeUpdateUrl(string? raw)
	{
		string value = (raw ?? string.Empty).Trim();
		if (value.Length == 0)
		{
			return ConfigStore.DefaultUpdateUrl;
		}
		if (value.Length > UpdateUrlMaxLength)
		{
			throw new InvalidOperationException("更新源地址过长（上限 " + UpdateUrlMaxLength + " 字符）。");
		}
		if (!Uri.TryCreate(value, UriKind.Absolute, out Uri? uri)
			|| (uri.Scheme != Uri.UriSchemeHttps && uri.Scheme != Uri.UriSchemeHttp))
		{
			throw new InvalidOperationException("更新源地址必须是 http(s) 绝对地址，例如 https://example.com/update.json。");
		}
		return value;
	}

	/// <summary>
	/// 本地闭环的传输放宽：**只在**「本次构建带 UPDATE_TEST_KEY」且「运行期 TEST_MODE=1」时，
	/// 允许清单声明 `http://127.0.0.1`（或 localhost）的下载地址。
	/// 正式构建里这段分支编译期就不存在，回环 http 一律按「不是有效 HTTPS 地址」拒绝。
	/// </summary>
	internal static bool AllowsLoopbackHttp
	{
		get
		{
#if UPDATE_TEST_KEY
			return string.Equals(Environment.GetEnvironmentVariable("PINEGLOW_UPDATE_TEST_MODE"), "1", StringComparison.Ordinal);
#else
			return false;
#endif
		}
	}

	/// <summary>回环地址判定（只用于 TEST_MODE 下的传输放宽，不参与任何信任判断）。</summary>
	internal static bool IsLoopbackHost(Uri uri)
	{
		if (uri == null) return false;
		string host = uri.Host;
		return string.Equals(host, "127.0.0.1", StringComparison.Ordinal)
			|| string.Equals(host, "localhost", StringComparison.OrdinalIgnoreCase)
			|| string.Equals(host, "::1", StringComparison.Ordinal);
	}

	public static IReadOnlyList<string> BuildManifestUrlChain(string? configuredUrl)
	{
		List<string> chain = new List<string>();
		AddCandidate(chain, configuredUrl);
		AddCandidate(chain, ConfigStore.DefaultUpdateUrl);
		foreach (string mirror in ConfigStore.DefaultUpdateMirrorUrls)
		{
			AddCandidate(chain, mirror);
		}

		return chain;
	}

	private static void AddCandidate(List<string> chain, string? candidate)
	{
		string value = candidate?.Trim() ?? string.Empty;
		if (value.Length == 0)
		{
			return;
		}

		if (!Uri.TryCreate(value, UriKind.Absolute, out Uri? uri))
		{
			return;
		}

		if (uri.Scheme != Uri.UriSchemeHttps && uri.Scheme != Uri.UriSchemeHttp)
		{
			return;
		}

		if (!chain.Any(existing => string.Equals(existing, value, StringComparison.OrdinalIgnoreCase)))
		{
			chain.Add(value);
		}
	}

	/// <summary>
	/// 并行检查所有清单并选择最高版本，避免有效的旧主源遮蔽新版；同版保留地址链优先级。
	/// 每个源独立超时，任一源失败不丢弃其他源的有效结果。
	/// </summary>
	public static Task<ManifestFetchResult> FetchManifestWithFallbackAsync(
		HttpClient http,
		string? configuredUrl,
		CancellationToken ct,
		TimeSpan? perAttemptTimeout = null)
	{
		return FetchManifestChainAsync(http, BuildManifestUrlChain(configuredUrl), ct, perAttemptTimeout);
	}

	/// <summary>
	/// 显式指定地址链的版本：生产路径由 <see cref="BuildManifestUrlChain"/> 组装，
	/// 测试用本地假服务器提供的地址链直接驱动降级逻辑（不去打真实 Gitee/GitHub）。
	/// </summary>
	public static async Task<ManifestFetchResult> FetchManifestChainAsync(
		HttpClient http,
		IReadOnlyList<string> chain,
		CancellationToken ct,
		TimeSpan? perAttemptTimeout = null)
	{
		ManifestFetchResult[] results = await Task.WhenAll(chain.Select(url =>
			FetchSingleManifestAsync(http, new[] { url }, ct, perAttemptTimeout))).ConfigureAwait(false);
		ct.ThrowIfCancellationRequested();
		var attempts = results.SelectMany(r => r.Attempts).ToArray();
		int selected = -1;
		for (int i = 0; i < results.Length; i++)
		{
			if (results[i].Ok && (selected < 0 || IsNewerVersion(results[i].Manifest!.Version, results[selected].Manifest!.Version)))
				selected = i;
		}
		if (selected < 0) return new ManifestFetchResult(null, string.Empty, attempts.Length > 1, attempts);
		UpdateManifest manifest = results[selected].Manifest!;
		await EnrichReleaseNotesAsync(http, manifest, ct).ConfigureAwait(false);
		return new ManifestFetchResult(manifest, results[selected].SourceUrl, selected > 0, attempts);
	}

	/// <summary>
	/// 生产路径用的「双源并发、先到先用」取清单（t53 / Issue #7 #10）。
	/// <para>
	/// 与 <see cref="FetchManifestChainAsync"/> 的区别：这里**不等所有源**。链上每个源各自并发请求、
	/// 各自 <see cref="DefaultManifestAttemptTimeout"/> 超时、每源最多 <paramref name="maxAttemptsPerSource"/> 次尝试（硬上限 2），
	/// **第一个拿到合规清单的源直接采用**，其余请求立刻取消。全部失败才写**一条**聚合日志。
	/// </para>
	/// <para>
	/// 为什么不再等最慢的源：Issue #7 的日志是「先打 GitHub 等 15s ×3 再回退 Gitee」，
	/// 检查更新因此要十几秒。两源并发 + 2.5s 短超时 + 先到先用，用户等待从「等最慢」变成「等最快」。
	/// 代价是不再比较两源版本号高低（快源可能略旧）——更新检查只关心「有没有比当前新」，
	/// 略旧的清单最多让用户晚一轮看到新版本，比每次卡十几秒可接受。
	/// </para>
	/// </summary>
	public static async Task<ManifestFetchResult> FetchManifestFirstAsync(
		HttpClient http,
		IReadOnlyList<string> chain,
		CancellationToken ct,
		TimeSpan? perAttemptTimeout = null,
		int maxAttemptsPerSource = 2)
	{
		ct.ThrowIfCancellationRequested();
		TimeSpan timeout = perAttemptTimeout ?? DefaultManifestAttemptTimeout;
		if (chain == null || chain.Count == 0)
		{
			return new ManifestFetchResult(null, string.Empty, false, Array.Empty<ManifestAttempt>());
		}

		// 每源最多 2 次（1 次 + 1 次重试）：慢源不能把「短超时」叠回 15s。
		maxAttemptsPerSource = Math.Max(1, Math.Min(maxAttemptsPerSource, 2));

		// 先到先用：有源成功就取消其余在飞请求。
		using CancellationTokenSource linked = CancellationTokenSource.CreateLinkedTokenSource(ct);
		List<ManifestAttempt> attempts = new List<ManifestAttempt>();
		object attemptsGate = new object();

		async Task<ManifestFetchResult> TrySourceAsync(string url)
		{
			for (int attempt = 1; attempt <= maxAttemptsPerSource; attempt++)
			{
				if (linked.IsCancellationRequested)
				{
					return new ManifestFetchResult(null, string.Empty, false, Array.Empty<ManifestAttempt>());
				}

				using CancellationTokenSource attemptCts = CancellationTokenSource.CreateLinkedTokenSource(linked.Token);
				attemptCts.CancelAfter(timeout);
				try
				{
					UpdateManifest? manifest = ManifestFetcherForTest != null
						? await ManifestFetcherForTest(url, attemptCts.Token).ConfigureAwait(false)
						: await FetchManifestAsync(http, url, attemptCts.Token).ConfigureAwait(false);
					ValidateManifest(manifest);
					ManifestAttempt success = new ManifestAttempt(url, true, attempt == 1 ? "OK" : "OK（第 " + attempt + " 次）");
					lock (attemptsGate)
					{
						attempts.Add(success);
					}
					return new ManifestFetchResult(manifest, url, false, new[] { success });
				}
				catch (OperationCanceledException) when (ct.IsCancellationRequested)
				{
					throw;
				}
				catch (Exception ex)
				{
					string reason = DescribeManifestFailure(ex, timeout);
					bool last = attempt == maxAttemptsPerSource;
					ManifestAttempt failure = new ManifestAttempt(url, false,
						last ? reason : reason + "（重试 " + (attempt + 1) + "/" + maxAttemptsPerSource + "）");
					lock (attemptsGate)
					{
						attempts.Add(failure);
					}
					if (last)
					{
						break;
					}

					try
					{
						await Task.Delay(120, linked.Token).ConfigureAwait(false);
					}
					catch (OperationCanceledException)
					{
						break;
					}
				}
			}

			return new ManifestFetchResult(null, string.Empty, false, Array.Empty<ManifestAttempt>());
		}

		List<Task<ManifestFetchResult>> pending = chain.Select(TrySourceAsync).ToList();
		ManifestFetchResult? winner = null;
		try
		{
			while (pending.Count > 0)
			{
				Task<ManifestFetchResult> done = await Task.WhenAny(pending).ConfigureAwait(false);
				pending.Remove(done);
				ManifestFetchResult result = await done.ConfigureAwait(false);
				if (result.Ok && result.Manifest != null && !string.IsNullOrWhiteSpace(result.Manifest.Version))
				{
					winner = result;
					break;
				}
			}

			// R03 保护（不能因为「先到先用」回退）：首个成功之后**最多再等 ManifestFirstGrace**，
			// 让另一源把结果补上来；若它有更新的版本就用它。既不等慢源（上限 250ms），
			// 也不会让「旧主源先答」遮蔽「新备用源」（既有 API 契约：
			// CheckUpdate_StalePrimary_UsesNewerMirrorAndNotes）。
			if (winner != null && pending.Count > 0)
			{
				DateTime graceDeadline = DateTime.UtcNow.Add(ManifestFirstGrace);
				while (pending.Count > 0)
				{
					TimeSpan left = graceDeadline - DateTime.UtcNow;
					if (left <= TimeSpan.Zero)
					{
						break;
					}

					Task<Task<ManifestFetchResult>> anyPending = Task.WhenAny(pending);
					Task graceDelay = Task.Delay(left, linked.Token);
					Task finished = await Task.WhenAny((Task)anyPending, graceDelay).ConfigureAwait(false);
					if (!ReferenceEquals(finished, (Task)anyPending))
					{
						break;
					}

					Task<ManifestFetchResult> next = await anyPending.ConfigureAwait(false);
					pending.Remove(next);
					ManifestFetchResult extra = await next.ConfigureAwait(false);
					if (extra.Ok && extra.Manifest != null && !string.IsNullOrWhiteSpace(extra.Manifest.Version)
						&& IsNewerVersion(extra.Manifest.Version, winner.Manifest!.Version))
					{
						winner = extra;
					}
				}
			}
		}
		finally
		{
			// 有结果或调用方取消后，慢源立刻停手，不再占连接与超时预算。
			try { linked.Cancel(); } catch { /* 取消本身不失败 */ }
		}

		ManifestAttempt[] aggregated;
		lock (attemptsGate)
		{
			// 对外契约仍是「每个源一条记录」（manifestSources 的长度 == 源数）：重试写进 reason，
			// 不把重试次数翻倍成多条「源」（旧 API 测试就按源数断言）。
			Dictionary<string, ManifestAttempt> byUrl = new Dictionary<string, ManifestAttempt>(StringComparer.OrdinalIgnoreCase);
			Dictionary<string, int> tryCount = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
			foreach (ManifestAttempt a in attempts)
			{
				byUrl[a.Url] = a;
				tryCount.TryGetValue(a.Url, out int n);
				tryCount[a.Url] = n + 1;
			}
			aggregated = chain
				.Select(url => byUrl.TryGetValue(url, out ManifestAttempt? hit) ? hit : null)
				.Where(a => a != null)
				.Select(a => a!)
				.Select(a => tryCount.TryGetValue(a.Url, out int n) && n > 1
					? new ManifestAttempt(a.Url, a.Ok, a.Reason + "（共尝试 " + n + " 次）")
					: a)
				.ToArray();
		}

		if (winner == null)
		{
			// W3-3 R7：生产清单链全部失败时，允许回退到上次成功验签的清单（带抓取时间，明确标注来自缓存）。
			if (ManifestFetcherForTest == null && HasProductionManifestHost(chain)
				&& UpdateManifestCache.TryLoad(out UpdateManifest? cached, out string cachedSource, out DateTimeOffset cachedAt))
			{
				LauncherLog.Warn("[update] 远端更新源全部不可达，回退到上次已验签清单缓存 fetchedAt=" + cachedAt.ToString("o"));
				return new ManifestFetchResult(cached, cachedSource, false, aggregated, FromCache: true, CachedAt: cachedAt);
			}
			// 失败只写一条聚合日志（原先每源每轮一条，一次检查能刷三行以上）。
			string detail = string.Join("；", aggregated.Select(a => Redact(a.Url) + "=" + a.Reason));
			LauncherLog.Error("[update] 并发取清单全部失败（每源 ≤" + maxAttemptsPerSource + " 次 / 单次 " +
				timeout.TotalSeconds.ToString("0.#", System.Globalization.CultureInfo.InvariantCulture) + "s）：" +
				(detail.Length > 0 ? detail : "无尝试记录"));
			return new ManifestFetchResult(null, string.Empty, aggregated.Length > 1, aggregated);
		}

		List<string> chainList = chain.ToList();
		int winnerIndex = chainList.FindIndex(u => string.Equals(u, winner.SourceUrl, StringComparison.OrdinalIgnoreCase));
		LauncherLog.Info("[update] 并发取清单：先到先用 source=" + Redact(winner.SourceUrl) +
			"（链上第 " + (winnerIndex + 1) + "/" + chainList.Count + " 个源，尝试记录 " + aggregated.Length + " 条）");
		if (ManifestFetcherForTest == null && HasProductionManifestHost(chain))
		{
			UpdateManifestCache.Save(winner.Manifest!, winner.SourceUrl, DateTimeOffset.UtcNow);
		}
		return winner with { Attempts = aggregated, UsedFallback = winnerIndex > 0 };
	}

	private static bool HasProductionManifestHost(IReadOnlyList<string> chain)
	{
		foreach (string url in chain)
		{
			if (Uri.TryCreate(url, UriKind.Absolute, out Uri? uri)
				&& (string.Equals(uri.Host, "gitee.com", StringComparison.OrdinalIgnoreCase) || string.Equals(uri.Host, "github.com", StringComparison.OrdinalIgnoreCase)))
			{
				return true;
			}
		}
		return false;
	}

	/// <summary>匹配官方资产的 tag 后读取该 Release 正文；网络失败时保留清单自带说明。</summary>
	internal static async Task EnrichReleaseNotesAsync(HttpClient http, UpdateManifest manifest, CancellationToken ct)
	{
		string? tag = null;
		foreach (string asset in new[] { manifest.Url, manifest.FallbackUrl })
		{
			if (!Uri.TryCreate(asset, UriKind.Absolute, out Uri? uri) || uri.Scheme != "https" ||
				!string.Equals(uri.Host, "github.com", StringComparison.OrdinalIgnoreCase)) continue;
			string[] parts = uri.AbsolutePath.Split('/', StringSplitOptions.RemoveEmptyEntries);
			if (parts.Length != 6 || !string.Equals(parts[0], "zhangtanze1359", StringComparison.OrdinalIgnoreCase) ||
				!string.Equals(parts[1], "Pineglow-Launcher", StringComparison.OrdinalIgnoreCase) ||
				parts[2] != "releases" || parts[3] != "download") continue;
			string candidate = Uri.UnescapeDataString(parts[4]);
			if (string.Equals(candidate.TrimStart('v', 'V'), manifest.Version, StringComparison.Ordinal)) tag = candidate;
		}
		if (tag == null) return;
		using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
		timeout.CancelAfter(TimeSpan.FromSeconds(4));
		try
		{
			using var request = new HttpRequestMessage(HttpMethod.Get,
				"https://api.github.com/repos/zhangtanze1359/Pineglow-Launcher/releases/tags/" + Uri.EscapeDataString(tag));
			request.Headers.UserAgent.ParseAdd("PineglowLauncher/" + LauncherService.LauncherVersion);
			using var response = await http.SendAsync(request, timeout.Token).ConfigureAwait(false);
			response.EnsureSuccessStatusCode();
			using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(timeout.Token).ConfigureAwait(false));
			var root = json.RootElement;
			if (root.TryGetProperty("tag_name", out var actualTag) && actualTag.GetString() == tag &&
				root.TryGetProperty("body", out var body) && body.ValueKind == JsonValueKind.String &&
				!string.IsNullOrWhiteSpace(body.GetString())) manifest.Notes = body.GetString()!;
		}
		catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
		catch (Exception ex)
		{
			LauncherLog.Info("[update] Release 介绍暂不可用，使用清单介绍: " + ex.GetType().Name);
		}
	}

	/* ================= v1.6.5 t97：GitHub Releases 回退 ================= */

	/// <summary>
	/// GitHub Releases「最新发布」的固定 API 地址（v1.6.5 t97）。
	/// <para>
	/// 为什么需要：v1.6.3 客户端实测默认主源（Gitee raw 里的 update.json）停在 <c>1.5.3</c>，
	/// 对象存储上 v1.6.1–v1.6.4 全 404，本地仓库根 update.json 甚至写着 <c>1.0.6</c> ——
	/// 「远端清单版本 ≤ 本地版本」于是永远判定「当前已是最新版本」。
	/// 发布事实以 GitHub Release 为准，所以在主源给不出更高版本时用它兜底。
	/// </para>
	/// </summary>
	public const string GitHubLatestReleaseApiUrl = "https://api.github.com/repos/zhangtanze1359/Pineglow-Launcher/releases/latest";

	/// <summary>
	/// GitHub 回退探测的超时上限：规格要求 ≤10s，这里取 8s ——
	/// 足够覆盖国内访问 api.github.com 的常规延迟，又不会把「检查更新」拖成十几秒。
	/// </summary>
	public static readonly TimeSpan DefaultGitHubFallbackTimeout = TimeSpan.FromSeconds(8);

	/// <summary>一次 GitHub「最新发布」解析结果。<see cref="DownloadUrl"/> 在没有 .exe 资产时等于发布页。</summary>
	public sealed record GitHubReleaseInfo(
		string Version,
		string TagName,
		string HtmlUrl,
		string DownloadUrl,
		string Notes);

	/// <summary>
	/// 测试缝：null → 生产直连 <see cref="FetchLatestGitHubReleaseAsync"/>。
	/// 测试给它受控结果，就能在**不打真实外网**的前提下断言回退决策。
	/// </summary>
	internal static Func<HttpClient, CancellationToken, Task<GitHubReleaseInfo?>>? GitHubReleaseFetcherForTest { get; set; }

	/// <summary>
	/// 把 GitHub 的 tag（<c>v1.6.5</c>）规整成清单版本号（<c>1.6.5</c>）。
	/// 只有「去掉一个前导 v/V 后每段都是整数」才返回，其余（<c>nightly-2026</c> 之类）返回 null —— 不猜。
	/// </summary>
	internal static string? NormalizeReleaseTag(string? tag)
	{
		if (string.IsNullOrWhiteSpace(tag))
		{
			return null;
		}

		string value = tag.Trim();
		if (value.Length > 1 && (value[0] == 'v' || value[0] == 'V'))
		{
			value = value.Substring(1);
		}

		string[] parts = value.Split('.');
		if (parts.Length == 0)
		{
			return null;
		}

		foreach (string part in parts)
		{
			if (!int.TryParse(part, out _))
			{
				return null;
			}
		}

		return value;
	}

	/// <summary>版本号取整数段；任一段不是整数 → null（调用方据此放弃比较，而不是按 0 猜）。</summary>
	internal static int[]? ParseVersionParts(string? version)
	{
		if (string.IsNullOrWhiteSpace(version))
		{
			return null;
		}

		string[] raw = version.Trim().Split('.');
		if (raw.Length == 0)
		{
			return null;
		}

		int[] parts = new int[raw.Length];
		for (int i = 0; i < raw.Length; i++)
		{
			if (!int.TryParse(raw[i], out int parsed))
			{
				return null;
			}

			parts[i] = parsed;
		}

		return parts;
	}

	/// <summary>
	/// 主源是否「落后 GitHub 两个版本以上」。
	/// <para>
	/// 判据（可复核、不和「差几个 patch」混淆）：跨大版本 → 成立；同一大版本内 minor 差 ≥2 → 成立；
	/// 同一 minor 内只差 patch → 不成立（那是正常的发版节奏，不是「源坏了」）。
	/// 任一版本号解析不出整数段 → 不成立（不猜）。
	/// </para>
	/// </summary>
	internal static bool IsManifestLaggingByTwoOrMore(string? staleVersion, string? referenceVersion)
	{
		int[]? stale = ParseVersionParts(staleVersion);
		int[]? reference = ParseVersionParts(referenceVersion);
		if (stale == null || reference == null)
		{
			return false;
		}

		if (reference[0] > stale[0])
		{
			return true;
		}

		if (reference[0] < stale[0])
		{
			return false;
		}

		int referenceMinor = reference.Length > 1 ? reference[1] : 0;
		int staleMinor = stale.Length > 1 ? stale[1] : 0;
		return referenceMinor - staleMinor >= 2;
	}

	/// <summary>从 <c>/releases/latest</c> 的 JSON 里取发布页与 .exe 资产直链；没有 .exe 资产时用发布页。</summary>
	internal static string PickWindowsAsset(JsonElement root)
	{
		if (!root.TryGetProperty("assets", out JsonElement assets) || assets.ValueKind != JsonValueKind.Array)
		{
			return string.Empty;
		}

		string firstExe = string.Empty;
		foreach (JsonElement asset in assets.EnumerateArray())
		{
			if (asset.ValueKind != JsonValueKind.Object)
			{
				continue;
			}

			string name = asset.TryGetProperty("name", out JsonElement n) && n.ValueKind == JsonValueKind.String
				? n.GetString() ?? string.Empty
				: string.Empty;
			string url = asset.TryGetProperty("browser_download_url", out JsonElement u) && u.ValueKind == JsonValueKind.String
				? u.GetString() ?? string.Empty
				: string.Empty;
			if (url.Length == 0 || !name.Contains(".exe", StringComparison.OrdinalIgnoreCase))
			{
				continue;
			}

			if (firstExe.Length == 0)
			{
				firstExe = url;
			}

			if (name.Contains("win-x64", StringComparison.OrdinalIgnoreCase))
			{
				return url;
			}
		}

		return firstExe;
	}

	/// <summary>解析 <c>/releases/latest</c> 响应体；字段缺失 / JSON 损坏 → null（静默降级）。</summary>
	internal static GitHubReleaseInfo? ParseLatestRelease(string json)
	{
		try
		{
			using JsonDocument doc = JsonDocument.Parse(json);
			JsonElement root = doc.RootElement;
			if (root.ValueKind != JsonValueKind.Object)
			{
				return null;
			}

			string? tag = root.TryGetProperty("tag_name", out JsonElement t) && t.ValueKind == JsonValueKind.String
				? t.GetString()
				: null;
			string? version = NormalizeReleaseTag(tag);
			if (version == null)
			{
				return null;
			}

			string htmlUrl = root.TryGetProperty("html_url", out JsonElement h) && h.ValueKind == JsonValueKind.String
				? h.GetString() ?? string.Empty
				: string.Empty;
			string asset = PickWindowsAsset(root);
			if (asset.Length == 0)
			{
				// 规格：没有名字含 .exe 的资产就给发布页 URL（用户至少能自己点进去）。
				asset = htmlUrl;
			}

			string notes = root.TryGetProperty("body", out JsonElement b) && b.ValueKind == JsonValueKind.String
				? b.GetString() ?? string.Empty
				: string.Empty;
			return new GitHubReleaseInfo(version, tag!.Trim(), htmlUrl, asset, notes);
		}
		catch (JsonException)
		{
			return null;
		}
	}

	/// <summary>
	/// 取 GitHub「最新发布」。**任何失败都静默降级为 null**（不抛）：回退源只是兜底，
	/// 它挂了不能让整个「检查更新」失败。
	/// </summary>
	public static async Task<GitHubReleaseInfo?> FetchLatestGitHubReleaseAsync(
		HttpClient http,
		CancellationToken ct,
		TimeSpan? timeout = null)
	{
		using CancellationTokenSource probeCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
		probeCts.CancelAfter(timeout ?? DefaultGitHubFallbackTimeout);
		try
		{
			using HttpRequestMessage request = new HttpRequestMessage(HttpMethod.Get, GitHubLatestReleaseApiUrl);
			// GitHub API 强制要求 User-Agent；缺了会被 403，回退就永远不生效。
			request.Headers.UserAgent.ParseAdd("PineglowLauncher/" + LauncherService.LauncherVersion);
			request.Headers.Accept.ParseAdd("application/vnd.github+json");
			using HttpResponseMessage response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, probeCts.Token).ConfigureAwait(false);
			if (!response.IsSuccessStatusCode)
			{
				LauncherLog.Info("[update] GitHub 回退不可用（HTTP " + (int)response.StatusCode + "），按主源结果继续");
				return null;
			}

			string json = await response.Content.ReadAsStringAsync(probeCts.Token).ConfigureAwait(false);
			GitHubReleaseInfo? info = ParseLatestRelease(json);
			if (info == null)
			{
				LauncherLog.Info("[update] GitHub 回退响应无法解析，按主源结果继续");
			}

			return info;
		}
		catch (OperationCanceledException) when (ct.IsCancellationRequested)
		{
			throw;
		}
		catch (Exception ex)
		{
			LauncherLog.Info("[update] GitHub 回退不可用（静默降级）: " + ex.GetType().Name);
			return null;
		}
	}

	/// <summary>
	/// 一次「检查更新」的最终判定（主源 + GitHub 回退 + 源健康度）。
	/// <para>
	/// 字段含义：<see cref="LatestVersion"/>/<see cref="DownloadUrl"/> 是**对外展示的可用版本**；
	/// <see cref="FallbackVersion"/>/<see cref="FallbackUrl"/> 只在 GitHub 版本被采纳时非空；
	/// <see cref="SourceUnreliable"/> 由主源失败、或主源落后 GitHub 两个版本以上触发。
	/// </para>
	/// </summary>
	public sealed record UpdateChannelAssessment(
		bool UpdateAvailable,
		string LatestVersion,
		string DownloadUrl,
		string ReleasePageUrl,
		string Notes,
		string FallbackVersion,
		string FallbackUrl,
		string FallbackReleasePageUrl,
		bool SourceUnreliable,
		string SourceUnreliableReason,
		IReadOnlyList<ManifestAttempt> Attempts);

	/// <summary>
	/// 合并主源清单结果与 GitHub 最新发布，得出「有没有更新、用哪个版本、源可不可靠」。
	/// <para>
	/// 决策顺序：GitHub 版本高于本地版本、且不低于主源版本 → 采用 GitHub（这是 v1.6.3 场景的解药）；
	/// 否则保留主源判定。主源版本更高时不回退（旧契约：主源优先）。
	/// GitHub 探测本身失败 → 完全按主源结果，不抛异常。
	/// </para>
	/// </summary>
	public static async Task<UpdateChannelAssessment> AssessChannelAsync(
		HttpClient http,
		ManifestFetchResult fetch,
		IReadOnlyList<string> chain,
		string currentVersion,
		CancellationToken ct,
		TimeSpan? gitHubTimeout = null)
	{
		ct.ThrowIfCancellationRequested();
		string primaryUrl = chain != null && chain.Count > 0 ? chain[0] : string.Empty;
		ManifestAttempt? primary = fetch.Attempts.FirstOrDefault(a =>
			string.Equals(a.Url, primaryUrl, StringComparison.OrdinalIgnoreCase));
		bool primaryFailed = primary != null && !primary.Ok;

		GitHubReleaseInfo? release = null;
		try
		{
			release = GitHubReleaseFetcherForTest != null
				? await GitHubReleaseFetcherForTest(http, ct).ConfigureAwait(false)
				: await FetchLatestGitHubReleaseAsync(http, ct, gitHubTimeout).ConfigureAwait(false);
		}
		catch (OperationCanceledException) when (ct.IsCancellationRequested)
		{
			throw;
		}
		catch (Exception ex)
		{
			LauncherLog.Info("[update] GitHub 回退异常，按主源结果继续: " + ex.GetType().Name);
		}

		string manifestVersion = fetch.Ok && fetch.Manifest != null ? fetch.Manifest.Version : string.Empty;
		bool mainAvailable = manifestVersion.Length > 0 && IsNewerVersion(manifestVersion, currentVersion);
		bool gitHubNewerThanLocal = release != null && IsNewerVersion(release.Version, currentVersion);
		// 主源版本更高时不回退：只有 GitHub 既不输给本地、也不输给主源时才采纳。
		bool useGitHub = gitHubNewerThanLocal
			&& (manifestVersion.Length == 0 || !mainAvailable || IsNewerVersion(release!.Version, manifestVersion));

		bool lagging = release != null && manifestVersion.Length > 0
			&& IsManifestLaggingByTwoOrMore(manifestVersion, release.Version);

		string unreliableReason = string.Empty;
		if (primaryFailed)
		{
			unreliableReason = "主源不可用：" + primary!.Reason;
		}

		if (lagging)
		{
			string lag = "主源版本 " + manifestVersion + " 落后 GitHub " + release!.Version + " 两个版本以上";
			unreliableReason = unreliableReason.Length == 0 ? lag : unreliableReason + "；" + lag;
		}

		bool unreliable = primaryFailed || lagging;
		string latestVersion = useGitHub ? release!.Version : manifestVersion;
		bool available = useGitHub || mainAvailable;
		string downloadUrl = useGitHub ? release!.DownloadUrl : (fetch.Manifest?.Url ?? string.Empty);
		string releasePageUrl = useGitHub ? release!.HtmlUrl : (fetch.Manifest?.ReleaseNotesUrl ?? string.Empty);
		// GitHub 回退时它的 release body 通常比清单 notes 新；主源口径保持原样（不破坏既有响应语义）。
		string notes = useGitHub && !string.IsNullOrWhiteSpace(release!.Notes)
			? release!.Notes
			: (fetch.Manifest?.Notes ?? string.Empty);

		LauncherLog.Info("[update] 渠道评估：current=" + currentVersion + " manifest=" + manifestVersion
			+ " github=" + (release?.Version ?? "(不可用)") + " fallbackUsed=" + useGitHub
			+ " sourceUnreliable=" + unreliable);

		return new UpdateChannelAssessment(
			available,
			latestVersion,
			downloadUrl,
			releasePageUrl,
			notes,
			useGitHub ? release!.Version : string.Empty,
			useGitHub ? release!.DownloadUrl : string.Empty,
			useGitHub ? release!.HtmlUrl : string.Empty,
			unreliable,
			unreliableReason,
			fetch.Attempts);
	}

	private static async Task<ManifestFetchResult> FetchSingleManifestAsync(
		HttpClient http,
		IReadOnlyList<string> chain,
		CancellationToken ct,
		TimeSpan? perAttemptTimeout)
	{
		List<ManifestAttempt> attempts = new List<ManifestAttempt>();
		TimeSpan timeout = perAttemptTimeout ?? DefaultManifestAttemptTimeout;

		for (int i = 0; i < chain.Count; i++)
		{
			string url = chain[i];
			CancellationTokenSource? attemptCts = null;
			try
			{
				attemptCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
				attemptCts.CancelAfter(timeout);
				UpdateManifest? manifest = await FetchManifestAsync(http, url, attemptCts.Token).ConfigureAwait(false);
				attempts.Add(new ManifestAttempt(url, true, "OK"));
				return new ManifestFetchResult(manifest, url, i > 0, attempts);
			}
			catch (OperationCanceledException) when (ct.IsCancellationRequested)
			{
				// 调用方取消：保留已尝试记录后向上传播，不再打备用源
				throw;
			}
			catch (Exception ex)
			{
				string reason = DescribeManifestFailure(ex, timeout);
				attempts.Add(new ManifestAttempt(url, false, reason));
				LauncherLog.Info($"[update] 清单源失败（{reason}）: {Redact(url)}");
			}
			finally
			{
				attemptCts?.Dispose();
			}
		}

		return new ManifestFetchResult(null, string.Empty, attempts.Count > 1, attempts);
	}

	/// <summary>把取清单的失败归类成可展示原因（不猜测平台侧隐藏原因）。</summary>
	internal static string DescribeManifestFailure(Exception ex, TimeSpan timeout)
	{
		if (ex is OperationCanceledException)
		{
			int seconds = (int)Math.Round(timeout.TotalSeconds);
			return $"超时（超过 {seconds}s 未响应）";
		}

		if (ex is HttpRequestException httpEx)
		{
			if (httpEx.StatusCode.HasValue)
			{
				int code = (int)httpEx.StatusCode.Value;
				string hint = code switch
				{
					404 => "（清单不存在）",
					403 => "（被拒绝或需要鉴权）",
					429 => "（请求过于频繁）",
					_ => string.Empty
				};
				return $"HTTP {code}{hint}";
			}

			return "网络错误: " + httpEx.Message;
		}

		if (ex is InvalidDataException)
		{
			return ex.Message;
		}

		if (ex is JsonException)
		{
			return "响应不是有效 JSON";
		}

		return ex.Message;
	}

	/// <summary>日志里不打印 query（可能含 token），只保留 scheme+host+path。</summary>
	internal static string Redact(string url)
	{
		return Uri.TryCreate(url, UriKind.Absolute, out Uri? uri)
			? uri.GetLeftPart(UriPartial.Path)
			: "(invalid-url)";
	}

	/// <summary>
	/// 从清单地址取清单并**校验字段**（R03 第 5 步：hash/size/version/资产类型必须对应最终包）。
	/// 校验放在取清单这一层，坏清单才能被当成"这个源坏了"而降级，而不是等下载阶段才失败。
	/// </summary>
	public static async Task<UpdateManifest?> FetchManifestAsync(HttpClient http, string updateUrl, CancellationToken ct)
	{
		using HttpRequestMessage request = new HttpRequestMessage(HttpMethod.Get, updateUrl);
		request.Headers.UserAgent.ParseAdd("PineglowLauncher/" + LauncherService.LauncherVersion);
		using HttpResponseMessage response = await http.SendAsync(request, ct).ConfigureAwait(false);
		response.EnsureSuccessStatusCode();
		string json = await response.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
		UpdateManifest? manifest;
		try
		{
			// manifest 协议为 camelCase，需忽略大小写映射到 PascalCase 模型
			manifest = JsonSerializer.Deserialize<UpdateManifest>(json, JsonOpts);
		}
		catch (JsonException ex)
		{
			throw new InvalidDataException("响应不是有效 JSON", ex);
		}

		ValidateManifest(manifest);
		// R10 / W1-4：取到清单的同一层立即做独立签名校验——无签名/错签/未知或吊销密钥直接作为「这个源不可信」失败，
		// 不静默降级为无签名信任；清单链只有全部候选都失败才会整体失败。
		UpdateSignatureVerifier.Verify(manifest);
		return manifest;
	}

	/// <summary>清单字段校验：缺 version / 非 HTTPS url / 无效 SHA256 / 负 size 都判为坏清单。</summary>
	internal static void ValidateManifest(UpdateManifest? manifest)
	{
		if (manifest == null)
		{
			throw new InvalidDataException("清单为空");
		}

		if (string.IsNullOrWhiteSpace(manifest.Version))
		{
			throw new InvalidDataException("清单缺少 version");
		}

		if (!Uri.TryCreate(manifest.Url, UriKind.Absolute, out Uri? assetUri)
			|| (assetUri.Scheme != Uri.UriSchemeHttps
				&& !(AllowsLoopbackHttp && assetUri.Scheme == Uri.UriSchemeHttp && IsLoopbackHost(assetUri))))
		{
			throw new InvalidDataException("清单的 url 不是有效 HTTPS 地址");
		}

		if (!IsValidSha256(manifest.Sha256))
		{
			throw new InvalidDataException("清单缺少有效的 SHA256");
		}

		if (manifest.Size < 0)
		{
			throw new InvalidDataException("清单的 size 非法");
		}
	}

	private static readonly JsonSerializerOptions JsonOpts = new JsonSerializerOptions
	{
		PropertyNameCaseInsensitive = true
	};

	/// <summary>
	/// 测试缝（v1.0.5）：更新包的落盘目录。生产路径恒为 null → 用 <see cref="PlatformPaths.GetConfigDirectory"/>。
	///
	/// 存在的理由：下载/校验用例需要在**隔离目录**里断言“没有落下半个包”，
	/// 否则测试会往用户真实的 `%APPDATA%\MCMiniLauncher\updates\` 里写文件（本轮实测撞到过）。
	/// 本缝只改目录，不改任何校验逻辑。
	/// </summary>
	internal static string? UpdatesDirectoryOverrideForTest { get; set; }

	private static string ResolveUpdatesDirectory()
	{
		string? over = UpdatesDirectoryOverrideForTest;
		return string.IsNullOrWhiteSpace(over)
			? Path.Combine(PlatformPaths.GetConfigDirectory(), "updates")
			: over!;
	}

	public static async Task<string> DownloadUpdateAsync(HttpClient http, UpdateManifest manifest, IProgress<double>? progress, CancellationToken ct)
	{
		// 目录安装只有目录包能换（见 IsDirectoryPackageInstall 的反面实测）。
		if (IsDirectoryPackageInstall())
		{
			throw new InvalidOperationException(DirectoryInstallRequiresPackageMessage);
		}
		if (!IsValidSha256(manifest.Sha256))
		{
			throw new InvalidOperationException("更新清单缺少有效的 SHA256，已拒绝下载。");
		}
		if (!Uri.TryCreate(manifest.Url, UriKind.Absolute, out Uri? primaryUri)
			|| (primaryUri.Scheme != Uri.UriSchemeHttps
				&& !(AllowsLoopbackHttp && primaryUri.Scheme == Uri.UriSchemeHttp && IsLoopbackHost(primaryUri))))
		{
			throw new InvalidOperationException("更新地址必须是有效的 HTTPS URL。");
		}

		// MR20：平台资产匹配——先拒绝"别的平台"的资产，再谈下载。
		string currentRid = CurrentRid();
		if (!IsAssetCompatible(manifest.Url, currentRid, out string assetReason))
		{
			throw new InvalidOperationException(assetReason);
		}

		if (!string.IsNullOrWhiteSpace(assetReason))
		{
			LauncherLog.Info("[update] 平台匹配提示：" + assetReason);
		}
		string updatesDir = ResolveUpdatesDirectory();
		Directory.CreateDirectory(updatesDir);
		string dest = Path.Combine(updatesDir, "Pineglow-Launcher-" + manifest.Version + "-win-x64-single-file.exe");
		if (File.Exists(dest) && Sha256Matches(dest, manifest.Sha256))
		{
			progress?.Report(1.0);
			return dest;
		}

		// W2-2 第九阶段：生产更新下载接入 ManagedDownloadClient —— 统一并发闸门、429 共享冷却、
		// 主/备候选源独立失败预算、Range 续传、流式 SHA-256 校验后原子发布，并把命中来源写入返回结果/日志。
		string[] urls = new[] { manifest.Url, string.IsNullOrWhiteSpace(manifest.FallbackUrl) ? string.Empty : manifest.FallbackUrl }
			.Where(u => !string.IsNullOrWhiteSpace(u)).ToArray();
		return await DownloadToFileAsync(http, urls, dest, manifest.Sha256, manifest.Size, progress, ct).ConfigureAwait(false);
	}

	/// <summary>
	/// OPEN-14（A 方案）：下载**目录包**（解压即用的 zip）。与 <see cref="DownloadUpdateAsync"/> 同一套
	/// 校验口径（sha256 / https / 平台记号 / 大小），只是换成清单里的 package 三字段与 zip 落名。
	/// 目录包不走单文件那条「换一个 exe」的替换路径 —— 见 <see cref="UpdatePackageService"/>。
	/// </summary>
	/// <remarks>
	/// 调用方应优先用 <see cref="DownloadArtifactAsync"/>：它按清单里有没有 <c>packageUrl</c> 自动分派，
	/// 这样「单文件客户端」与「目录包客户端」共用同一条下载入口，不必各自判断。
	/// </remarks>
	public static async Task<string> DownloadPackageAsync(HttpClient http, UpdateManifest manifest, IProgress<double>? progress, CancellationToken ct)
	{
		if (!IsValidSha256(manifest.PackageSha256))
		{
			throw new InvalidOperationException("更新清单缺少有效的目录包 SHA256，已拒绝下载。");
		}
		if (!Uri.TryCreate(manifest.PackageUrl, UriKind.Absolute, out Uri? packageUri)
			|| (packageUri.Scheme != Uri.UriSchemeHttps
				&& !(AllowsLoopbackHttp && packageUri.Scheme == Uri.UriSchemeHttp && IsLoopbackHost(packageUri))))
		{
			throw new InvalidOperationException("目录包地址必须是有效的 HTTPS URL。");
		}
		if (!IsAssetCompatible(manifest.PackageUrl, CurrentRid(), out string packageAssetReason))
		{
			throw new InvalidOperationException(packageAssetReason);
		}
		if (manifest.PackageSize <= 0)
		{
			throw new InvalidOperationException("更新清单缺少有效的目录包大小，已拒绝下载。");
		}

		string updatesDir = ResolveUpdatesDirectory();
		Directory.CreateDirectory(updatesDir);
		string dest = Path.Combine(updatesDir, "Pineglow-Launcher-" + manifest.Version + "-win-x64-package.zip");
		return await DownloadToFileAsync(http, new[] { manifest.PackageUrl }, dest, manifest.PackageSha256, manifest.PackageSize, progress, ct)
			.ConfigureAwait(false);
	}

	/// <summary>
	/// 更新包下载的唯一入口：清单声明了 <c>packageUrl</c> 就取目录包，否则取单文件。
	/// 两条路各自校验，调用方不需要知道是哪种形态。
	/// </summary>
	public static Task<string> DownloadArtifactAsync(HttpClient http, UpdateManifest manifest, IProgress<double>? progress, CancellationToken ct) =>
		ManifestPrefersPackage(manifest)
			? DownloadPackageAsync(http, manifest, progress, ct)
			: DownloadUpdateAsync(http, manifest, progress, ct);

	/// <summary>分派判据：清单声明了 <c>packageUrl</c> 就取目录包。抽成函数是为了能被单测直接钉住。</summary>
	internal static bool ManifestPrefersPackage(UpdateManifest manifest) =>
		!string.IsNullOrWhiteSpace(manifest.PackageUrl);

	/// <summary>
	/// 单文件与目录包共用的下载核心：命中即返回、ManagedDownloadClient 续传/校验、失败清 .part。
	/// 消息文本与单文件时代逐字一致（既有用例断言「下载不完整」「校验失败」）。
	/// </summary>
	private static async Task<string> DownloadToFileAsync(
		HttpClient http,
		string[] urls,
		string dest,
		string sha256,
		long size,
		IProgress<double>? progress,
		CancellationToken ct)
	{
		if (File.Exists(dest) && Sha256Matches(dest, sha256))
		{
			progress?.Report(1.0);
			return dest;
		}
		try
		{
			ManagedDownloadResult result = await UpdateDownloadRuntime.Client.DownloadAsync(
				http,
				new ManagedDownloadRequest(urls, dest, sha256, size > 0 ? size : null),
				ct,
				progress).ConfigureAwait(false);
			progress?.Report(1.0);
			DownloadSourceDiagnostics.RecordSuccess("launcher-update", urls, result.SourceUrl, result.Attempts, result.LastError, DateTimeOffset.UtcNow);
			LauncherLog.Info("[update] 下载完成，来源=" + result.SourceUrl + "，尝试=" + result.Attempts + "，字节=" + result.Bytes + "，上次失败=" + (result.LastError ?? "无"));
			return result.Path;
		}
		catch (OperationCanceledException) { throw; }
		catch (Exception ex) when (ex is InvalidOperationException or IOException or HttpRequestException)
		{
			DownloadSourceDiagnostics.RecordFailure("launcher-update", urls, ex.Message, DateTimeOffset.UtcNow);
			// 更新包失败（截断/哈希不符/候选源耗尽）不留下 part 残留：旧版更新目录必须保持干净。
			try { if (File.Exists(dest + ".part")) File.Delete(dest + ".part"); } catch { }
			throw new InvalidOperationException("更新包下载失败：" + ex.Message, ex);
		}
	}

	private static async Task<long> TryDownloadFromAsync(HttpClient http, string url, string part, long expectedSize, IProgress<double>? progress, CancellationToken ct)
	{
		using HttpResponseMessage response = await http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, ct);
		response.EnsureSuccessStatusCode();
		long total = expectedSize > 0 ? expectedSize : (response.Content.Headers.ContentLength ?? 0L);
		await using FileStream fs = new FileStream(part, FileMode.Create, FileAccess.Write, FileShare.None);
		await using System.IO.Stream stream = await response.Content.ReadAsStreamAsync(ct);
		byte[] buffer = new byte[81920];
		long received = 0;
		int read;
		while ((read = await stream.ReadAsync(buffer, ct)) > 0)
		{
			await fs.WriteAsync(buffer.AsMemory(0, read), ct);
			received += read;
			progress?.Report(total > 0 ? (double)received / total : 0.0);
		}
		await fs.FlushAsync(ct);
		fs.Close();
		// MR20：返回实际字节数，供调用方判定"下载截断"。
		return received;
	}

	/// <summary>
	/// MR20：信任链声明（必须准确，不能含糊）。
	/// SHA256 只能证明"下载内容与清单里写的一致"，即**检出损坏/截断**；
	/// 如果清单本身来自同源（或可被篡改的）feed，它**不提供身份认证** ——
	/// 攻击者同时改 exe 与清单里的 SHA256，校验照样通过。
	/// 因此本包不声称"校验通过 = 可信来源"；正式发布应使用签名清单或已审查的信任源。
	/// </summary>
	public const string TrustModelNote =
		"SHA256 校验用于发现下载损坏或截断，不提供发布者身份认证；"
		+ "清单与产物同源时，两者可被同时篡改。正式分发应使用签名清单或已审查的信任源。";

	/// <summary>MR20：当前平台对应的 RID 记号（用于平台资产匹配）。</summary>
	internal static string CurrentRid()
	{
		if (OperatingSystem.IsWindows())
		{
			return Environment.Is64BitOperatingSystem ? "win-x64" : "win-x86";
		}

		if (OperatingSystem.IsMacOS())
		{
			return "osx-x64";
		}

		return "linux-x64";
	}

	private static readonly string[] KnownRidTokens =
	{
		"win-x64", "win-x86", "win-arm64", "linux-x64", "linux-arm64", "osx-x64", "osx-arm64"
	};

	/// <summary>
	/// MR20：平台资产匹配。规则：
	///   - 资产名里出现了**别的**平台记号 → 拒绝（防止把 linux 包装到 Windows 上）；
	///   - 出现当前平台记号，或完全没出现任何记号 → 接受（后者在 reason 里说明未做平台断言）。
	/// </summary>
	internal static bool IsAssetCompatible(string? assetUrlOrName, string currentRid, out string reason)
	{
		reason = string.Empty;
		if (string.IsNullOrWhiteSpace(assetUrlOrName))
		{
			reason = "更新清单没有可用的资产地址。";
			return false;
		}

		string lower = assetUrlOrName.ToLowerInvariant();
		List<string> foreign = KnownRidTokens
			.Where(t => !string.Equals(t, currentRid, StringComparison.OrdinalIgnoreCase) && lower.Contains(t))
			.ToList();
		if (foreign.Count > 0)
		{
			reason = $"更新资产与当前平台不匹配：资产名包含 {string.Join("/", foreign)}，当前平台是 {currentRid}。";
			return false;
		}

		if (!lower.Contains(currentRid, StringComparison.OrdinalIgnoreCase))
		{
			reason = $"资产名未包含平台记号（当前 {currentRid}），无法断言平台匹配；按兼容处理。";
		}

		return true;
	}

	/// <summary>MR20：apply 结果记录（由替换脚本写出，下次启动可读）。</summary>
	internal sealed record ApplyResult(string Result, string Version, DateTimeOffset? WrittenAtUtc)
	{
		/// <summary>applied 表示"替换并逐字节校验都通过"；其余值都表示已回滚或未替换。</summary>
		public bool Applied => string.Equals(Result, "applied", StringComparison.OrdinalIgnoreCase);
	}

	internal static string GetApplyStatePath(string updatesDir) => Path.Combine(updatesDir, "apply-state.json");

	/// <summary>MR20：读 apply 结果记录。文件不存在/损坏 → 返回 null（不猜）。</summary>
	internal static ApplyResult? ReadApplyResult(string statePath)
	{
		try
		{
			if (!File.Exists(statePath))
			{
				return null;
			}

			using JsonDocument doc = JsonDocument.Parse(File.ReadAllText(statePath));
			JsonElement root = doc.RootElement;
			string result = root.TryGetProperty("result", out JsonElement r) && r.ValueKind == JsonValueKind.String
				? r.GetString() ?? string.Empty
				: string.Empty;
			string version = root.TryGetProperty("version", out JsonElement v) && v.ValueKind == JsonValueKind.String
				? v.GetString() ?? string.Empty
				: string.Empty;
			DateTimeOffset? writtenAt = root.TryGetProperty("writtenAtUtc", out JsonElement w)
				&& w.ValueKind == JsonValueKind.String
				&& DateTimeOffset.TryParse(w.GetString(), out DateTimeOffset parsed)
				? parsed
				: null;
			return string.IsNullOrEmpty(result) ? null : new ApplyResult(result, version, writtenAt);
		}
		catch
		{
			return null;
		}
	}

	/// <summary>
	/// MR20：生成替换脚本（**纯函数**，便于被真实执行验证）。
	///
	/// 关键行为（这是本包补上的最大缺口：原实现直接 `copy /Y` 覆盖，失败后**无法回退**）：
	///   1. 先备份当前 exe；备份失败就什么都不做，并记 `backup_failed`；
	///   2. 再替换；替换失败 → 用备份放回，记 `replace_failed`；
	///   3. 替换后**逐字节校验**（Windows `fc /b`、Unix `cmp -s`），不一致 → 回滚，记 `verify_failed`；
	///   4. 只有全部通过才记 `applied` 并启动新版本；
	///   5. **任何失败路径都会启动旧版本** —— 保证"异常时仍有可运行旧版"。
	///
	/// <paramref name="restartCommand"/> 由调用方给出（真实场景是启动目标 exe）；
	/// 测试会把它换成空操作，以便真实执行脚本而不会真的启动进程。
	/// </summary>
	internal static string BuildApplyScript(
		string scriptExt,
		string targetExe,
		string downloadedPath,
		string backupPath,
		string statePath,
		string version,
		string restartCommand)
	{
		string exeName = Path.GetFileName(targetExe);
		if (scriptExt == ".bat")
		{
			return "@echo off\r\n"
				+ "chcp 65001 >nul\r\n"
				+ "set \"NEW=" + downloadedPath + "\"\r\n"
				+ "set \"TARGET=" + targetExe + "\"\r\n"
				+ "set \"BACKUP=" + backupPath + "\"\r\n"
				+ "set \"STATE=" + statePath + "\"\r\n"
				// R06 实测缺陷修复：这里原本用 `timeout /t 1 /nobreak` 做等待间隔。
				// timeout 依赖控制台输入，而替换脚本是被**无控制台的 GUI 启动器**拉起的
				// （UseShellExecute=false + CreateNoWindow）；实测在 stdin 被接成管道时
				// `timeout` 会永久阻塞，循环再也走不到替换那一步（更新原地卡死）。
				// 改用不依赖控制台的 1 秒等待：ping 回环。
				// 另外加一个上界：目标进程若始终不退（异常占用），也必须在有限时间内进入
				// 备份→替换→校验流程；替换失败会走回滚并记录 replace_failed，
				// 从而保证"异常时仍有可运行旧版本"，而不是无限等待。
				+ "set /a WAITS=0\r\n"
				// 2026-11-19（v1.0.5）：这里原本裸写 `find`，解析顺序完全取决于调用方 PATH。
				// 实测：PATH 里 Git 的 `usr\bin` 排在 `System32` 之前时（开发者机器极常见），
				// 裸 `find` 命中 GNU find（不认识 `/I`）→ 立刻非 0 退出 →
				// 下面的 `if not %errorlevel%==0 goto ready` 把「目标还在跑」误判成「已经退出了」→
				// 等待循环被整个跳过 → 启动器仍在运行时就去 copy 覆盖 → 文件被占用 → replace_failed。
				// 因此三个系统命令一律写成绝对路径，不再把解析权交给外部 PATH。
				// 断言见 UpdateApplyScriptPathTests.ApplyScript_WaitsForRunningTargetThenReplaces
				// 与 ApplyScript_DoesNotDependOnPathResolution。
				+ ":wait\r\n"
				// 2026-11-19（v1.0.5 r2，RED 5）：`tasklist` 的**默认表格格式会把镜像名截断到 25 字符**，
				// 而官方发行文件名是 `Pineglow-Launcher-win-x64-single-file.exe`（31 字符）。
				// 实测（官方 v1.0.4 二进制 + 它自己的在线升级链）：
				//   tasklist 默认输出 → "Pineglow-Launcher-win-x64"（截断）→ find 找不到 → errorlevel=1
				//   → 脚本判定“目标没在运行” → 跳过等待 → copy 覆盖被占用文件 → replace_failed → 回滚。
				// 也就是说：**用官方发行文件名跑，替换必然失败**（这也是 v1.0.4 从未验过替换重启的根因）。
				// 修法：`/FO CSV /NH`（CSV 不截断、无表头），比的是完整镜像名。
				// 断言见 UpdateApplyScriptPathTests.ApplyScript_WaitsForRunningTargetThenReplaces
				// 与 ApplyScript_DoesNotTruncateLongImageNames。
				+ "\"%SystemRoot%\\System32\\tasklist.exe\" /FO CSV /NH /FI \"IMAGENAME eq " + exeName + "\" 2>nul | \"%SystemRoot%\\System32\\find.exe\" /I \"" + exeName + "\" >nul\r\n"
				+ "if not %errorlevel%==0 goto ready\r\n"
				+ "set /a WAITS+=1\r\n"
				+ "if %WAITS% GTR " + MaxRunningProcessWaitIterations + " goto ready\r\n"
				+ "\"%SystemRoot%\\System32\\ping.exe\" -n 2 127.0.0.1 >nul\r\n"
				+ "goto wait\r\n"
				+ ":ready\r\n"
				+ "copy /Y \"%TARGET%\" \"%BACKUP%\" >nul\r\n"
				+ "set \"RC=%errorlevel%\"\r\n"
				+ "if not \"%RC%\"==\"0\" ( echo {\"result\":\"backup_failed\",\"version\":\"" + version + "\"} > \"%STATE%\" & goto abort )\r\n"
				+ "copy /Y \"%NEW%\" \"%TARGET%\" >nul\r\n"
				+ "set \"RC=%errorlevel%\"\r\n"
				+ "if not \"%RC%\"==\"0\" ( copy /Y \"%BACKUP%\" \"%TARGET%\" >nul & echo {\"result\":\"replace_failed\",\"version\":\"" + version + "\"} > \"%STATE%\" & goto abort )\r\n"
				+ "\"%SystemRoot%\\System32\\fc.exe\" /b \"%NEW%\" \"%TARGET%\" >nul\r\n"
				+ "set \"RC=%errorlevel%\"\r\n"
				+ "if not \"%RC%\"==\"0\" ( copy /Y \"%BACKUP%\" \"%TARGET%\" >nul & echo {\"result\":\"verify_failed\",\"version\":\"" + version + "\"} > \"%STATE%\" & goto abort )\r\n"
				+ "echo {\"result\":\"applied\",\"version\":\"" + version + "\"} > \"%STATE%\"\r\n"
				+ restartCommand + "\r\n"
				+ "goto done\r\n"
				+ ":abort\r\n"
				+ "rem after rollback we still start the old binary, so a broken update cannot leave the user without a runnable launcher\r\n"
				+ restartCommand + "\r\n"
				+ ":done\r\n"
				+ "del \"%~f0\"\r\n";
		}

		return "#!/bin/sh\n"
			+ "NEW=\"" + downloadedPath + "\"\n"
			+ "TARGET=\"" + targetExe + "\"\n"
			+ "BACKUP=\"" + backupPath + "\"\n"
			+ "STATE=\"" + statePath + "\"\n"
			+ "while pgrep -f \"" + exeName + "\" >/dev/null 2>&1; do sleep 1; done\n"
			+ "cp \"$TARGET\" \"$BACKUP\" || { echo '{\"result\":\"backup_failed\",\"version\":\"" + version + "\"}' > \"$STATE\"; " + restartCommand + "; exit 0; }\n"
			+ "cp \"$NEW\" \"$TARGET\" || { cp \"$BACKUP\" \"$TARGET\"; echo '{\"result\":\"replace_failed\",\"version\":\"" + version + "\"}' > \"$STATE\"; " + restartCommand + "; exit 0; }\n"
			+ "chmod +x \"$TARGET\"\n"
			+ "cmp -s \"$NEW\" \"$TARGET\" || { cp \"$BACKUP\" \"$TARGET\"; echo '{\"result\":\"verify_failed\",\"version\":\"" + version + "\"}' > \"$STATE\"; " + restartCommand + "; exit 0; }\n"
			+ "echo '{\"result\":\"applied\",\"version\":\"" + version + "\"}' > \"$STATE\"\n"
			+ restartCommand + "\n"
			+ "rm -f \"$0\"\n";
	}

	/// <summary>
	/// 等待「目标 exe 还在运行」的最大轮次（每轮约 1 秒）。上界的存在是为了避免
	/// 异常占用把更新永久卡在等待循环里：到点即进入备份/替换/校验，失败就走回滚。
	/// </summary>
	internal const int MaxRunningProcessWaitIterations = 300;

	/// <summary>生成替换脚本并启动；脚本等待当前进程退出后备份 → 替换 → 校验 → （失败则回滚）→ 重启。</summary>
	public static void ApplyUpdate(string downloadedPath, string scriptExt, string version = "")
	{
		// OPEN-14（A 方案）：目录包是「换整个目录」，不是「换一个 exe」。
		// 分派放在这里而不是 API 层：`/api/update/apply` 的认领/哈希复核逻辑与形态无关，
		// 让它在原地不变，就能保住既有的并发守卫与「下载后被截断」防护用例。
		if (IsPackageArtifact(downloadedPath))
		{
			ApplyPackageUpdate(downloadedPath, scriptExt, version);
			return;
		}

		// 纵深防御：即使下载阶段被绕过（旧状态、或有人手工把 exe 放进 updates 目录），
		// 替换阶段再拒一次 —— 单文件产物覆盖目录安装的后果不可逆。
		if (IsDirectoryPackageInstall())
		{
			throw new InvalidOperationException(DirectoryInstallRequiresPackageMessage);
		}

		string targetExe = Environment.ProcessPath ?? throw new InvalidOperationException("无法确定当前可执行文件路径");
		string dir = Path.GetDirectoryName(downloadedPath) ?? PlatformPaths.GetConfigDirectory();
		string scriptPath = Path.Combine(dir, "apply-update" + scriptExt);
		string backupPath = targetExe + ".bak" + (string.IsNullOrWhiteSpace(version) ? string.Empty : "-" + version);
		string statePath = GetApplyStatePath(dir);
		string restart = scriptExt == ".bat" ? "start \"\" \"%TARGET%\"" : "nohup \"$TARGET\" >/dev/null 2>&1 &";

		string script = BuildApplyScript(scriptExt, targetExe, downloadedPath, backupPath, statePath, version, restart);
		File.WriteAllText(scriptPath, script);
		LaunchScript(scriptPath, scriptExt);
	}

	/// <summary>测试缝：替换脚本启动器。生产为 null（真的拉 cmd/sh）；测试注入记录器，避免真跑脚本。</summary>
	internal static Action<string, string>? ScriptLauncherForTest { get; set; }

	/// <summary>目录包判定：只认 <c>.zip</c>。单文件与旧路径（.exe）保持原行为不变。</summary>
	internal static bool IsPackageArtifact(string? path) =>
		path is not null && path.EndsWith(".zip", StringComparison.OrdinalIgnoreCase);

	/// <summary>测试缝：安装目录覆盖。生产为 null（取 <see cref="Environment.ProcessPath"/> 所在目录）。</summary>
	internal static string? InstallDirectoryOverrideForTest { get; set; }

	/// <summary>
	/// 当前安装是不是「目录包形态」（WinAppSDK 目录产物）：主程序 <c>PineglowLauncher.WinUI.exe</c>
	/// 与 <c>Pineglow.Launcher.Core.dll</c> 同目录即判定为是。
	///
	/// <para>
	/// 用途：**目录安装必须拒绝单文件产物**。2026-12-28 真机实测过反面：WinUI 目录安装被指到一个
	/// 只提供单文件的清单后，替换脚本把 54MB 的 Avalonia 单文件产物直接覆盖到
	/// <c>PineglowLauncher.WinUI.exe</c> 上 —— 应用「更新成功」但其实被换成了另一个产品，
	/// 界面/能力全变了而用户不会收到任何提示。这个闸把这种情况在下单载前就拦下来。
	/// </para>
	/// </summary>
	internal static bool IsDirectoryPackageInstall(string? dir = null)
	{
		string d = dir
			?? InstallDirectoryOverrideForTest
			?? ((Environment.ProcessPath is { } proc ? Path.GetDirectoryName(proc) : null) ?? AppContext.BaseDirectory);
		return File.Exists(Path.Combine(d, "PineglowLauncher.WinUI.exe"))
			&& File.Exists(Path.Combine(d, "Pineglow.Launcher.Core.dll"));
	}

	/// <summary>目录安装 + 单文件清单时的统一拒绝文案（下载与替换两处共用，避免口径漂移）。</summary>
	internal const string DirectoryInstallRequiresPackageMessage =
		"本安装是目录包形态（WinAppSDK 目录产物），只接受目录包更新；当前清单没有声明 packageUrl，已拒绝。"
		+ "把目录安装替换成单文件产物会让应用变成另一个形态，因此这里 fail-closed。";

	/// <summary>
	/// 目录包的替换：安全解压到**安装目录同级**的工作区，再生成「换目录」脚本并交给启动器。
	///
	/// <para>
	/// 工作区必须放在安装目录**之外**：便携版把 data（含 updates）放进了安装目录，
	/// 而换目录脚本第一步就是把安装目录整体改名 —— 若 staging/脚本在同目录内，改名会把自己搬走。
	/// 因此这里用 <c>&lt;安装目录&gt;.update</c> 作同级工作区，staging 与 backup 都在里面。
	/// </para>
	/// </summary>
	internal static void ApplyPackageUpdate(string packagePath, string scriptExt, string version)
	{
		string installDir = InstallDirectoryOverrideForTest
			?? ((Environment.ProcessPath is { } proc ? Path.GetDirectoryName(proc) : null) ?? AppContext.BaseDirectory);
		installDir = installDir.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);

		string workRoot = installDir + ".update";
		Directory.CreateDirectory(workRoot);
		string stagingDir = Path.Combine(workRoot, "staging" + (string.IsNullOrWhiteSpace(version) ? string.Empty : "-" + version));
		string backupDir = Path.Combine(workRoot, "backup" + (string.IsNullOrWhiteSpace(version) ? string.Empty : "-" + version));

		// 解压失败就在这里抛出：不写脚本、不动安装目录（调用方会释放认领并落 failed）。
		UpdatePackageService.ExtractionResult extracted = UpdatePackageService.Extract(packagePath, stagingDir);

		string scriptPath = Path.Combine(workRoot, "apply-package" + scriptExt);
		string statePath = GetApplyStatePath(ResolveUpdatesDirectory());
		string restart = scriptExt == ".bat"
			? "start \"\" \"%INSTALL%\\%EXE%\""
			: "nohup \"$INSTALL/$EXE\" >/dev/null 2>&1 &";

		string script = UpdatePackageService.BuildSwapScript(
			installDir, stagingDir, backupDir, statePath, version, extracted.MainExecutable, restart);
		File.WriteAllText(scriptPath, script);
		LaunchScript(scriptPath, scriptExt);
	}

	private static void LaunchScript(string scriptPath, string scriptExt)
	{
		Action<string, string>? seam = ScriptLauncherForTest;
		if (seam is not null)
		{
			seam(scriptPath, scriptExt);
			return;
		}

		if (scriptExt == ".bat")
		{
			Process.Start(new ProcessStartInfo
			{
				FileName = "cmd.exe",
				Arguments = "/c \"" + scriptPath + "\"",
				UseShellExecute = false,
				CreateNoWindow = true,
				WorkingDirectory = AppContext.BaseDirectory
			});
		}
		else
		{
			Process.Start(new ProcessStartInfo
			{
				FileName = "/bin/sh",
				Arguments = "\"" + scriptPath + "\"",
				UseShellExecute = false,
				CreateNoWindow = true,
				WorkingDirectory = AppContext.BaseDirectory
			});
		}
	}

	internal static bool IsValidSha256(string? expected)
	{
		return expected is not null && expected.Length == 64 && expected.All(Uri.IsHexDigit);
	}
	internal static bool Sha256Matches(string file, string expected)
	{
		if (!IsValidSha256(expected)) return false;
		string actual = Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(file))).ToLowerInvariant();
		return string.Equals(actual, expected.Trim(), StringComparison.OrdinalIgnoreCase);
	}

	/// <summary>
	/// 2026-11-19（v1.0.5，RED 4）：apply 前的「磁盘包是否仍匹配清单声明」判定。
	///
	/// 为什么单独抽成函数：这个判定要在 <c>/api/update/apply</c> 入口用，
	/// 而**不能**放进替换脚本 —— 脚本只做 <c>fc /b</c>（拷贝完整性），拿不到清单的 SHA256。
	/// 抽出来以后两个方向都能被单测直接钉住，不必在 testhost 里真跑一次 apply
	/// （apply 会在 1.2s 后 <c>Environment.Exit</c>，那会把测试宿主杀掉）。
	///
	/// 语义：没有期望值（旧状态/未下载）→ 放行，由调用方已有的“包未就绪”分支处理；
	/// 有期望值 → 必须逐字节匹配。
	/// </summary>
	internal static bool DownloadedPackageMatchesExpectedHash(string file, string expectedSha256)
	{
		if (string.IsNullOrWhiteSpace(expectedSha256))
		{
			return true;
		}

		return Sha256Matches(file, expectedSha256);
	}
}
