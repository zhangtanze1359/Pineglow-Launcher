using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// R4 / W1-3：本地支持面——错误码目录与脱敏诊断包（仅本地生成，零上传）。
/// </summary>
public static partial class LocalApiService
{
	private static readonly JsonSerializerOptions SupportJsonOpts = new JsonSerializerOptions
	{
		PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
		WriteIndented = false,
		Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
	};

	/// <summary>GET /api/support/errors → 错误码目录（可能原因 + 最多两个动作）。</summary>
	private static async Task HandleSupportErrorsAsync(HttpListenerResponse response)
	{
		byte[] bytes = JsonSerializer.SerializeToUtf8Bytes(SupportErrorCatalog.All, SupportJsonOpts);
		response.StatusCode = 200;
		response.ContentType = "application/json; charset=utf-8";
		response.ContentLength64 = bytes.Length;
		await response.OutputStream.WriteAsync(bytes, 0, bytes.Length);
	}

	/// <summary>GET /api/support/bundle/preview → 导出前展示：将包含/不包含哪些项（不生成 ZIP）。</summary>
	private static async Task HandleSupportBundlePreviewAsync(HttpListenerResponse response)
	{
		SupportBundleInput input = BuildSupportBundleInput();
		SupportBundleManifest manifest = SupportBundleService.Preview(input);
		string fileName = "pineglow-support-" + manifest.GeneratedAt.ToUniversalTime().ToString("yyyyMMdd-HHmmss") + ".zip";
		byte[] bytes = JsonSerializer.SerializeToUtf8Bytes(new
		{
			ok = true,
			fileName,
			schemaVersion = manifest.SchemaVersion,
			generatedLocally = manifest.GeneratedLocally,
			uploaded = manifest.Uploaded,
			included = manifest.Included,
			excluded = manifest.Excluded
		}, SupportJsonOpts);
		response.StatusCode = 200;
		response.ContentType = "application/json; charset=utf-8";
		response.ContentLength64 = bytes.Length;
		await response.OutputStream.WriteAsync(bytes, 0, bytes.Length);
	}

	/// <summary>GET /api/support/bundle → 生成并返回脱敏诊断包 ZIP（仅内存构造，不写盘、不上传）。</summary>
	private static async Task HandleSupportBundleDownloadAsync(HttpListenerResponse response)
	{
		SupportBundleArtifacts artifacts = SupportBundleService.Build(BuildSupportBundleInput());
		response.StatusCode = 200;
		response.ContentType = "application/zip";
		response.Headers["Content-Disposition"] = "attachment; filename=\"" + artifacts.FileName + "\"";
		response.Headers["X-Pineglow-Bundle-Schema"] = SupportBundleService.SchemaVersion.ToString();
		response.ContentLength64 = artifacts.ZipBytes.Length;
		await response.OutputStream.WriteAsync(artifacts.ZipBytes, 0, artifacts.ZipBytes.Length);
	}

	/// <summary>
	/// 只收集 allowlist 字段：版本、运行时、实例摘要（名称/版本/加载器）、少量非敏感设置与脱敏日志尾部。
	/// **绝不把 AppConfig 原样传入**（其中含微软令牌 / API Key）。
	/// </summary>
	private static SupportBundleInput BuildSupportBundleInput()
	{
		AppConfig config = LoadConfig();
		IReadOnlyList<GameInstance> instances = config.Instances ?? new List<GameInstance>();
		StringBuilder summary = new StringBuilder();
		summary.Append(instances.Count).Append(" 个实例");
		if (instances.Count > 0)
		{
			summary.Append("：");
			summary.Append(string.Join("、", instances.Take(6).Select(i =>
				string.IsNullOrWhiteSpace(i.Name) ? "未命名实例" : i.Name.Trim()
				+ "（MC " + (string.IsNullOrWhiteSpace(i.MinecraftVersion) ? "未设置" : i.MinecraftVersion.Trim())
				+ " · " + ModLoaderInfo.Normalize(i.LoaderType) + "）")));
			if (instances.Count > 6) summary.Append(" 等");
		}

		string runtime = RuntimeInformation.FrameworkDescription
			+ " · " + RuntimeInformation.ProcessArchitecture
			+ " · OS " + RuntimeInformation.OSArchitecture;
		return new SupportBundleInput(
			LauncherVersion: LauncherService.LauncherVersion,
			Runtime: runtime,
			InstanceSummary: summary.ToString(),
			RecentReport: string.Empty,
			LogTail: ReadLogTail(LauncherLog.GetCurrentLogFile(), SupportBundleService.MaxLogChars),
			Settings: new SupportBundleSettings(
				DownloadSource: config.DownloadSource ?? string.Empty,
				UseMirror: config.UseMirror,
				MaxMemoryMb: config.MaxMemoryMb,
				UseAutoMemory: config.UseAutoMemory,
				WindowWidth: config.WindowWidth,
				WindowHeight: config.WindowHeight),
			GeneratedAt: DateTimeOffset.UtcNow);
	}

	/// <summary>读取当前日志文件末尾片段；文件不存在/不可读时返回空串（不编造内容，不抛错阻断导出）。</summary>
	private static string ReadLogTail(string? path, int maxChars)
	{
		if (string.IsNullOrWhiteSpace(path)) return string.Empty;
		try
		{
			if (!File.Exists(path)) return string.Empty;
			using FileStream stream = new FileStream(path!, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
			long length = stream.Length;
			int take = (int)Math.Min(length, Math.Max(1, maxChars * 2L));
			stream.Seek(-take, SeekOrigin.End);
			byte[] buffer = new byte[take];
			int read = stream.Read(buffer, 0, take);
			string text = Encoding.UTF8.GetString(buffer, 0, read);
			if (text.Length <= maxChars) return text;
			return text.Substring(text.Length - maxChars);
		}
		catch
		{
			return string.Empty;
		}
	}
}
