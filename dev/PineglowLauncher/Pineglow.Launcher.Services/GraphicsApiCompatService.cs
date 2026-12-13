using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Pineglow.Launcher.Services;

/// <summary>
/// T-64：26.4 图形 API 兼容（检测 + 代改 options.txt）。
///
/// <para>
/// 依据（26.4 官方说明）：26.4 默认图形后端为 Vulkan 且崩溃后不再自动降级 OpenGL；
/// Iris 在 Vulkan 下静默不渲染。options.txt 中对应行是
/// <c>preferredGraphicsBackend:"default"</c>，三 values：default（26.4 起等同 Prefer Vulkan）/
/// vulkan / opengl（界面显示 Default / Prefer Vulkan / Prefer OpenGL）。
/// 本服务只认这一个键；改写只动这一行：先备份 <c>options.txt.bak</c>，
/// 临时文件原子替换，失败回滚并保留原文件。图形设置始终以原版 options.txt 为准，
/// 启动器不另存一份渲染后端值（T-64 ③）。
/// </para>
/// </summary>
internal static class GraphicsApiCompatService
{
	public const string OptionKey = "preferredGraphicsBackend";

	public const string OptionsFileName = "options.txt";
	public const string BackupFileName = "options.txt.bak";

	internal enum GraphicsApiKind
	{
		Unknown,
		Default,
		Vulkan,
		PreferOpenGl
	}

	internal sealed record RewriteResult(
		bool Ok,
		bool AlreadyPreferOpenGl,
		string? PreviousValue,
		string? ErrorCode,
		string? Message);

	private static readonly Regex Version264Regex = new Regex(@"^26\.4($|[.\-_])", RegexOptions.Compiled);

	/// <summary>版本 id 是否是 26.4 家族（26.4 / 26.4.x / 26.4-snapshot-* 等）。</summary>
	internal static bool Is26Dot4VersionId(string? versionId)
		=> !string.IsNullOrWhiteSpace(versionId) && Version264Regex.IsMatch(versionId.Trim());

	/// <summary>
	/// 沿 inheritsFrom 链判断目标版本是否为 26.4（加载器 profile 的 id 不是基础版本时也能识别）。
	/// 只读本地版本 JSON；任何失败都按“非 26.4”处理（不误报）。
	/// </summary>
	internal static bool ResolveIs26Dot4(string gameDirectory, string? versionId)
	{
		if (string.IsNullOrWhiteSpace(versionId)) return false;
		var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
		string? current = versionId.Trim();
		for (int hop = 0; hop < 8 && current != null && seen.Add(current); hop++)
		{
			if (Is26Dot4VersionId(current)) return true;
			try
			{
				string path = VersionResolver.GetVersionJsonPath(gameDirectory, current);
				if (!File.Exists(path)) return false;
				using JsonDocument doc = JsonDocument.Parse(File.ReadAllText(path));
				if (!doc.RootElement.TryGetProperty("inheritsFrom", out JsonElement parent)
					|| parent.ValueKind != JsonValueKind.String)
				{
					return false;
				}
				current = parent.GetString();
			}
			catch
			{
				return false;
			}
		}
		return false;
	}

	/// <summary>读取当前图形 API（options.txt 不存在/无此行/无法识别时 Unknown）。</summary>
	internal static (GraphicsApiKind Kind, string? RawValue) ReadGraphicsApi(string gameDirectory)
	{
		string path = Path.Combine(gameDirectory, OptionsFileName);
		if (!File.Exists(path)) return (GraphicsApiKind.Unknown, null);
		try
		{
			foreach (string segment in SplitLines(File.ReadAllText(path)))
			{
				if (TryParseGraphicsLine(segment, out _, out string valuePart, out _))
				{
					return (Classify(valuePart), Unquote(valuePart.Trim()));
				}
			}
		}
		catch
		{
			// 读不到不阻断：按未知处理（不提示、不改写）
		}
		return (GraphicsApiKind.Unknown, null);
	}

	internal static GraphicsApiKind Classify(string? rawValue)
	{
		string normalized = NormalizeValue(rawValue);
		return normalized switch
		{
			"default" => GraphicsApiKind.Default,
			"vulkan" or "prefervulkan" => GraphicsApiKind.Vulkan,
			"opengl" or "preferopengl" => GraphicsApiKind.PreferOpenGl,
			_ => GraphicsApiKind.Unknown
		};
	}

	internal static string NormalizeValue(string? rawValue)
	{
		if (string.IsNullOrWhiteSpace(rawValue)) return string.Empty;
		string v = rawValue.Trim().Trim('"');
		var sb = new StringBuilder(v.Length);
		foreach (char c in v)
		{
			if (char.IsWhiteSpace(c) || c == '-' || c == '_') continue;
			sb.Append(char.ToLowerInvariant(c));
		}
		return sb.ToString();
	}

	internal static string DisplayName(GraphicsApiKind kind) => kind switch
	{
		GraphicsApiKind.Default => "Default",
		GraphicsApiKind.Vulkan => "Vulkan",
		GraphicsApiKind.PreferOpenGl => "Prefer OpenGL",
		_ => "未知"
	};

	/// <summary>
	/// 把 options.txt 的图形 API 切到 Prefer OpenGL：
	/// 改前备份 options.txt.bak，只改 preferredGraphicsBackend 一行；
	/// 临时文件原子替换；任何失败回滚到备份内容并报错（原文件保持不变）。
	/// 已是 Prefer OpenGL 时幂等成功且完全不写盘。
	/// </summary>
	internal static RewriteResult TrySetPreferOpenGl(string gameDirectory)
	{
		string optionsPath = Path.Combine(gameDirectory, OptionsFileName);
		string backupPath = Path.Combine(gameDirectory, BackupFileName);

		if (!File.Exists(optionsPath))
		{
			return new RewriteResult(false, false, null, "options_missing", "未找到 options.txt（实例目录不正确？）。");
		}

		string originalText;
		try
		{
			originalText = File.ReadAllText(optionsPath);
		}
		catch (Exception ex)
		{
			return new RewriteResult(false, false, null, "read_failed", "读取 options.txt 失败：" + ex.Message);
		}

		List<string> segments = SplitLines(originalText);
		int hitIndex = -1;
		string hitValuePart = string.Empty;
		string hitPrefix = string.Empty;
		for (int i = 0; i < segments.Count; i++)
		{
			if (TryParseGraphicsLine(segments[i], out string prefix, out string valuePart, out _))
			{
				hitIndex = i;
				hitPrefix = prefix;
				hitValuePart = valuePart;
				break;
			}
		}
		if (hitIndex < 0)
		{
			return new RewriteResult(false, false, null, "graphics_option_missing", "options.txt 里没有图形 API 设置行，无法代改；请在游戏视频设置中手动切换。");
		}

		GraphicsApiKind current = Classify(hitValuePart);
		string? previous = Unquote(hitValuePart);
		if (current == GraphicsApiKind.PreferOpenGl)
		{
			return new RewriteResult(true, true, previous, null, "已经是 Prefer OpenGL，无需修改。");
		}

		string lineTerminator = segments[hitIndex].EndsWith("\r\n", StringComparison.Ordinal) ? "\r\n"
			: segments[hitIndex].EndsWith("\n", StringComparison.Ordinal) ? "\n" : string.Empty;
		segments[hitIndex] = hitPrefix + ReplacementValue(hitValuePart) + lineTerminator;
		string newText = string.Concat(segments);

		string? tempPath = null;
		try
		{
			File.Copy(optionsPath, backupPath, overwrite: true);
			tempPath = Path.Combine(gameDirectory, OptionsFileName + ".tmp-" + Guid.NewGuid().ToString("N"));
			File.WriteAllText(tempPath, newText);
			File.Move(tempPath, optionsPath, overwrite: true);
			tempPath = null;
		}
		catch (Exception ex)
		{
			// 回滚：用备份恢复原文件（备份本身失败时原文还没动过，无需恢复）
			string rollbackNote = "已保留原文件。";
			try
			{
				if (File.Exists(backupPath))
				{
					File.Copy(backupPath, optionsPath, overwrite: true);
					rollbackNote = "已回滚到修改前的内容，options.txt.bak 为备份副本。";
				}
			}
			catch
			{
				rollbackNote = "回滚也失败了，请从 options.txt.bak 手动恢复。";
			}
			return new RewriteResult(false, false, previous, "write_failed", "改写 options.txt 失败：" + ex.Message + " " + rollbackNote);
		}
		finally
		{
			try { if (tempPath != null && File.Exists(tempPath)) File.Delete(tempPath); } catch { }
		}

		// 复读校验：改成功才算成功（写错值就回滚）
		(GraphicsApiKind after, _) = ReadGraphicsApi(gameDirectory);
		if (after != GraphicsApiKind.PreferOpenGl)
		{
			try { File.Copy(backupPath, optionsPath, overwrite: true); } catch { }
			return new RewriteResult(false, false, previous, "write_failed", "改写后复读校验不通过，已回滚到备份。");
		}

		return new RewriteResult(true, false, previous, null, "已切换为 Prefer OpenGL（原配置备份为 options.txt.bak）。");
	}

	/// <summary>按原行风格生成新值：带引号写 "opengl"；显示名风格写 Prefer OpenGL；其余写 opengl。</summary>
	private static string ReplacementValue(string originalValuePart)
	{
		string trimmed = originalValuePart.Trim();
		if (trimmed.StartsWith("\"", StringComparison.Ordinal)) return "\"opengl\"";
		if (trimmed.Any(char.IsWhiteSpace) || trimmed.Any(char.IsUpper)) return "Prefer OpenGL";
		return "opengl";
	}

	private static string? Unquote(string value)
	{
		string t = value.Trim();
		if (t.Length >= 2 && t[0] == '"' && t[t.Length - 1] == '"') return t.Substring(1, t.Length - 2);
		return t.Length == 0 ? null : t;
	}

	/// <summary>
	/// 解析一行：返回 key 与 ':' 之前（含冒号后空白）的“前缀”与值部分、行尾。
	/// key 必须（不分大小写）是 preferredGraphicsBackend。
	/// </summary>
	private static bool TryParseGraphicsLine(string segment, out string prefix, out string valuePart, out string terminator)
	{
		prefix = string.Empty;
		valuePart = string.Empty;
		terminator = string.Empty;
		string body = segment;
		if (body.EndsWith("\r\n", StringComparison.Ordinal)) { terminator = "\r\n"; body = body.Substring(0, body.Length - 2); }
		else if (body.EndsWith("\n", StringComparison.Ordinal) || body.EndsWith("\r", StringComparison.Ordinal)) { terminator = body.Substring(body.Length - 1); body = body.Substring(0, body.Length - 1); }

		int colon = body.IndexOf(':');
		if (colon < 0) return false;
		string key = body.Substring(0, colon).Trim();
		if (!string.Equals(key, OptionKey, StringComparison.OrdinalIgnoreCase)) return false;

		int valueStart = colon + 1;
		while (valueStart < body.Length && (body[valueStart] == ' ' || body[valueStart] == '\t')) valueStart++;
		prefix = body.Substring(0, valueStart);
		valuePart = body.Substring(valueStart);
		return true;
	}

	/// <summary>按行拆 segment，保留每行行尾（\r\n / \n / \r），拼回去与原文逐字一致。</summary>
	private static List<string> SplitLines(string text)
	{
		var lines = new List<string>();
		int start = 0;
		for (int i = 0; i < text.Length; i++)
		{
			if (text[i] == '\n')
			{
				lines.Add(text.Substring(start, i - start + 1));
				start = i + 1;
			}
		}
		if (start < text.Length) lines.Add(text.Substring(start));
		return lines;
	}
}
