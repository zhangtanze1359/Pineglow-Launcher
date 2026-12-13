using System;
using System.Collections.Generic;
using System.Net.Http;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// OptiFine 官方清单只读查询（T-73）。
///
/// <para>
/// 唯一来源是官网 <c>https://optifine.net/downloads</c>（不新增任何镜像/高速源）；
/// 页面按 <c>&lt;h2&gt;Minecraft 版本&lt;/h2&gt;</c> 分区，行分正式版（downloadLineMain）
/// 与预览区（downloadLinePreview）。本服务只解析清单，不下载 jar、不做安装。
/// </para>
/// </summary>
public sealed class OptiFineService
{
	public const string DownloadsPageUrl = "https://optifine.net/downloads";

	private static readonly Regex SectionRegex = new Regex(@"<h2>\s*Minecraft\s+([^<]+?)\s*</h2>", RegexOptions.Compiled | RegexOptions.IgnoreCase);
	private static readonly Regex RowRegex = new Regex(
		@"<tr[^>]*class\s*=\s*['\x22][^\x27\x22]*downloadLine(?<kind>Main|Preview)[^\x27\x22]*[\x27\x22][^>]*>\s*<td[^>]*class\s*=\s*[\x27\x22]colFile[\x27\x22][^>]*>(?<name>[^<]+)</td>",
		RegexOptions.Compiled | RegexOptions.IgnoreCase);

	private readonly HttpClient _http;
	private readonly Action<string>? _log;

	public OptiFineService(HttpClient http, Action<string>? log = null)
	{
		_http = http ?? throw new ArgumentNullException(nameof(http));
		_log = log;
	}

	public async Task<List<LoaderVersionEntry>> GetVersionEntriesAsync(string minecraftVersion, CancellationToken ct = default)
	{
		if (string.IsNullOrWhiteSpace(minecraftVersion))
		{
			throw new InvalidOperationException("请先选择 Minecraft 版本。");
		}
		_log?.Invoke("获取 OptiFine 清单：" + DownloadsPageUrl);
		using HttpResponseMessage response = await _http.GetAsync(DownloadsPageUrl, ct).ConfigureAwait(false);
		response.EnsureSuccessStatusCode();
		string html = await response.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
		return ParseDownloadsPage(html, minecraftVersion.Trim());
	}

	/// <summary>
	/// 纯解析（便于单测）：在目标版本分区里按页面顺序返回条目。
	/// 正式行（Main）且名字不带 pre → Stable=true；预览行或名字带 pre → false。
	/// 版本串归一为 HD_U_* 形式（空格转下划线），如 HD_U_J1 / HD_U_J1_pre9。
	/// </summary>
	internal static List<LoaderVersionEntry> ParseDownloadsPage(string html, string minecraftVersion)
	{
		var entries = new List<LoaderVersionEntry>();
		if (string.IsNullOrWhiteSpace(html) || string.IsNullOrWhiteSpace(minecraftVersion)) return entries;

		MatchCollection sections = SectionRegex.Matches(html);
		for (int i = 0; i < sections.Count; i++)
		{
			string sectionVersion = sections[i].Groups[1].Value.Trim();
			if (!string.Equals(sectionVersion, minecraftVersion.Trim(), StringComparison.OrdinalIgnoreCase)) continue;

			int start = sections[i].Index + sections[i].Length;
			int end = i + 1 < sections.Count ? sections[i + 1].Index : html.Length;
			string section = html.Substring(start, end - start);

			foreach (Match row in RowRegex.Matches(section))
			{
				string display = row.Groups["name"].Value.Trim();
				string version = ToVersionToken(display);
				if (string.IsNullOrWhiteSpace(version)) continue;
				bool isPreviewRow = string.Equals(row.Groups["kind"].Value, "Preview", StringComparison.OrdinalIgnoreCase);
				bool stable = !isPreviewRow && !IsPreviewName(display);
				entries.Add(new LoaderVersionEntry
				{
					Version = version,
					Stable = stable,
					MavenVersion = version,
					DownloadUrl = null
				});
			}
			break;
		}
		return entries;
	}

	private static string ToVersionToken(string displayName)
	{
		// "OptiFine HD U J1 pre9" -> "HD_U_J1_pre9"；"OptiFine HD U J1" -> "HD_U_J1"
		string name = displayName.Trim();
		const string prefix = "OptiFine ";
		if (name.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) name = name.Substring(prefix.Length).Trim();
		return Regex.Replace(name, @"\s+", "_");
	}

	private static bool IsPreviewName(string displayName)
		=> Regex.IsMatch(displayName, @"\bpre\d*\b", RegexOptions.IgnoreCase);
}
