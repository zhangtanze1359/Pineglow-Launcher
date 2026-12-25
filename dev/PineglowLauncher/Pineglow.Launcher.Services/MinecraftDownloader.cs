using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Runtime.CompilerServices;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

public sealed class MinecraftDownloader
{
	private const string ManifestUrl = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";

	private readonly HttpClient _http;

	private readonly Action<string> _log;

	private readonly Action<MinecraftDownloadProgress>? _progress;

	// 字节级进度：用于任务卡的“已下 / 总大小”、速度和剩余时间。
	// 多个库/资源文件并行下载，计数必须 Interlocked；总大小在版本元数据解析后估算。
	private long _downloadedBytes;
	private long _totalBytes;
	private long _lastByteReportTicks;

	public MinecraftDownloader(HttpClient http, Action<string> log, Action<MinecraftDownloadProgress>? progress = null)
	{
		_http = http;
		_log = log;
		_progress = progress;
	}

	public Task<List<VersionEntry>> FetchOnlineVersionsAsync(CancellationToken ct = default) =>
		FetchOnlineVersionsAsync(ct, perSourceTimeout: null);

	internal async Task<List<VersionEntry>> FetchOnlineVersionsAsync(CancellationToken ct, TimeSpan? perSourceTimeout)
	{
		Exception? lastError = null;
		IReadOnlyList<string> sources = MirrorHelper.GetCandidates(ManifestUrl);
		foreach (string url in sources)
		{
			using var attempt = CancellationTokenSource.CreateLinkedTokenSource(ct);
			if (sources.Count > 1 && perSourceTimeout.HasValue) attempt.CancelAfter(perSourceTimeout.Value);
			string host = new Uri(url).Host;
			var timer = Stopwatch.StartNew();
			try
			{
				using HttpResponseMessage response = await _http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, attempt.Token);
				long headersMs = timer.ElapsedMilliseconds;
				response.EnsureSuccessStatusCode();
				await using Stream stream = await response.Content.ReadAsStreamAsync(attempt.Token);
				using JsonDocument document = await JsonDocument.ParseAsync(stream, cancellationToken: attempt.Token);
				if (document.RootElement.ValueKind != JsonValueKind.Object
					|| !document.RootElement.TryGetProperty("versions", out JsonElement versions)
					|| versions.ValueKind != JsonValueKind.Array)
				{
					throw new JsonException("版本清单缺少 versions 数组。");
				}

				var entries = new List<VersionEntry>();
				foreach (JsonElement item in versions.EnumerateArray())
				{
					if (item.ValueKind != JsonValueKind.Object) continue;
					if (!item.TryGetProperty("id", out JsonElement idValue) || idValue.ValueKind != JsonValueKind.String) continue;
					string? id = idValue.GetString();
					if (string.IsNullOrWhiteSpace(id)) continue;
					entries.Add(new VersionEntry
					{
						Id = id,
						Type = JsonUtil.GetString(item, "type") ?? string.Empty,
						Url = JsonUtil.GetString(item, "url") ?? string.Empty,
						ReleaseTime = JsonUtil.GetString(item, "releaseTime") ?? string.Empty
					});
				}
				if (versions.GetArrayLength() > 0 && entries.Count == 0)
				{
					throw new JsonException("版本清单中没有带有效 id 的版本记录。");
				}
				_log($"版本清单来源 {host}：响应头 {headersMs} ms，读取与解析 {timer.ElapsedMilliseconds - headersMs} ms。");
				return entries;
			}
			catch (Exception ex) when (!ct.IsCancellationRequested
				&& ex is HttpRequestException or OperationCanceledException or IOException or JsonException)
			{
				lastError = ex;
				_log($"版本清单来源 {host} 失败（{ex.GetType().Name}，{timer.ElapsedMilliseconds} ms），尝试可用的备用源。");
			}
		}
		ct.ThrowIfCancellationRequested();
		throw new HttpRequestException("无法连接 Minecraft 版本下载源。请检查网络、代理或下载源设置后重试。", lastError);
	}

	public async Task InstallVersionAsync(string gameDirectory, string versionId, CancellationToken ct = default(CancellationToken))
	{
		Directory.CreateDirectory(gameDirectory);
		Directory.CreateDirectory(Path.Combine(gameDirectory, "versions"));
		Directory.CreateDirectory(Path.Combine(gameDirectory, "libraries"));
		Directory.CreateDirectory(Path.Combine(gameDirectory, "assets", "indexes"));
		Directory.CreateDirectory(Path.Combine(gameDirectory, "assets", "objects"));
		_log("开始安装版本 " + versionId);
		Report("正在获取 Minecraft " + versionId + " 元数据...", 0.01);
		VersionEntry selected = (await FetchOnlineVersionsAsync(ct)).FirstOrDefault((VersionEntry v) => v.Id.Equals(versionId, StringComparison.OrdinalIgnoreCase));
		if (selected == null)
		{
			throw new InvalidOperationException("在线版本清单中找不到 " + versionId);
		}
		Directory.CreateDirectory(Path.Combine(gameDirectory, "versions", selected.Id));
		string versionJsonPath = VersionResolver.GetVersionJsonPath(gameDirectory, selected.Id);
		await DownloadFileAsync(selected.Url, versionJsonPath, null, ct);
		Report("版本元数据下载完成", 0.05);
		MinecraftVersion version = await VersionResolver.ResolveAsync(gameDirectory, selected.Id);
		_totalBytes = EstimateVersionBytes(version) + await PrepareAssetIndexBytesAsync(gameDirectory, version, ct);
		// 续传：.download 文件已经占了一些进度，不能从 0 重新算。
		Interlocked.Exchange(ref _downloadedBytes, SumPartialBytes(gameDirectory));
		await DownloadClientJarAsync(gameDirectory, selected.Id, version, ct);
		Report("游戏客户端文件下载完成", 0.1);
		await DownloadLibrariesAsync(gameDirectory, version, ct);
		await DownloadAssetsAsync(gameDirectory, version, ct);
		Report("Minecraft " + versionId + " 安装完成", 1.0);
		_log("版本 " + versionId + " 安装完成");
	}

	public async Task RepairInstalledVersionAsync(string gameDirectory, string versionId, CancellationToken ct = default(CancellationToken))
	{
		MinecraftVersion version = await VersionResolver.ResolveAsync(gameDirectory, versionId);
		string versionId2 = (string.IsNullOrWhiteSpace(version.InheritsFrom) ? versionId : version.InheritsFrom);
		await DownloadClientJarAsync(gameDirectory, versionId2, version, ct);
		await DownloadLibrariesAsync(gameDirectory, version, ct);
		await DownloadAssetsAsync(gameDirectory, version, ct);
		_log("已修复本地版本 " + versionId);
	}

	private static long SumPartialBytes(string gameDirectory)
	{
		try
		{
			return Directory.EnumerateFiles(gameDirectory, "*.download", SearchOption.AllDirectories)
				.Sum(path =>
				{
					try { return new FileInfo(path).Length; }
					catch { return 0L; }
				});
		}
		catch
		{
			return 0;
		}
	}

	private async Task DownloadClientJarAsync(string gameDirectory, string versionId, MinecraftVersion version, CancellationToken ct)
	{
		JsonElement? downloads = version.Downloads;
		if (downloads.HasValue)
		{
			JsonElement valueOrDefault = downloads.GetValueOrDefault();
			if (valueOrDefault.ValueKind == JsonValueKind.Object)
			{
				if (valueOrDefault.TryGetProperty("client", out var value))
				{
					string text = JsonUtil.GetString(value, "url");
					string expectedSha = JsonUtil.GetString(value, "sha1");
					if (!string.IsNullOrWhiteSpace(text))
					{
						string versionJarPath = VersionResolver.GetVersionJarPath(gameDirectory, versionId);
						await DownloadFileAsync(text, versionJarPath, expectedSha, ct);
					}
				}
				return;
			}
		}
		_log("版本 JSON 没有 downloads.client 字段，跳过 client.jar 下载");
	}

	private async Task DownloadLibrariesAsync(string gameDirectory, MinecraftVersion version, CancellationToken ct)
	{
		List<(JsonElement, string)> list = new List<(JsonElement, string)>();
		int num = 0;
		foreach (JsonElement library in version.Libraries)
		{
			num++;
			if (RulesEvaluator.IsAllowed(library) && library.TryGetProperty("downloads", out var value) && value.ValueKind == JsonValueKind.Object)
			{
				if (value.TryGetProperty("artifact", out var value2))
				{
					list.Add((value2, $"库 {num}/{version.Libraries.Count}"));
				}
				string text = SelectNativeClassifier(library);
				if (!string.IsNullOrWhiteSpace(text) && value.TryGetProperty("classifiers", out var value3) && value3.ValueKind == JsonValueKind.Object && value3.TryGetProperty(text, out var value4))
				{
					list.Add((value4, $"Native {num}/{version.Libraries.Count}"));
				}
			}
		}
		int completed = 0;
		int total = list.Count;
		if (total == 0)
		{
			Report("无需下载额外库文件", 0.4);
		}
		SemaphoreSlim semaphore = new SemaphoreSlim(6);
		await Parallel.ForEachAsync<(JsonElement, string)>(list, ct, async delegate((JsonElement Artifact, string Label) item, CancellationToken token)
		{
			await semaphore.WaitAsync(token);
			try
			{
				await DownloadLibraryArtifactAsync(gameDirectory, item.Artifact, token, item.Label);
				int num2 = Interlocked.Increment(ref completed);
				if (num2 % 5 == 0 || num2 == total)
				{
					_log($"库文件进度 {num2}/{total}");
					Report($"正在下载库文件：{num2}/{total}", 0.1 + 0.3 * (double)num2 / (double)Math.Max(1, total));
				}
			}
			finally
			{
				semaphore.Release();
			}
		});
	}

	private async Task DownloadLibraryArtifactAsync(string gameDirectory, JsonElement artifact, CancellationToken ct, string label)
	{
		string text = JsonUtil.GetString(artifact, "path");
		string text2 = JsonUtil.GetString(artifact, "url");
		string expectedSha = JsonUtil.GetString(artifact, "sha1");
		if (!string.IsNullOrWhiteSpace(text) && !string.IsNullOrWhiteSpace(text2))
		{
			string text3 = Path.Combine(gameDirectory, "libraries", text.Replace('/', Path.DirectorySeparatorChar));
			_log(label + ": " + Path.GetFileName(text3));
			await DownloadFileAsync(text2, text3, expectedSha, ct);
		}
	}

	/// <summary>从版本 JSON 估算 client + libraries 的可下载字节数（不含资源对象）。</summary>
	private static long EstimateVersionBytes(MinecraftVersion version)
	{
		long total = 0;
		if (version.Downloads.HasValue
			&& version.Downloads.Value.ValueKind == JsonValueKind.Object
			&& version.Downloads.Value.TryGetProperty("client", out JsonElement client))
		{
			total += JsonUtil.GetInt64(client, "size") ?? 0;
		}
		foreach (JsonElement library in version.Libraries)
		{
			if (!RulesEvaluator.IsAllowed(library)
				|| !library.TryGetProperty("downloads", out JsonElement downloads)
				|| downloads.ValueKind != JsonValueKind.Object)
			{
				continue;
			}
			if (downloads.TryGetProperty("artifact", out JsonElement artifact))
			{
				total += JsonUtil.GetInt64(artifact, "size") ?? 0;
			}
			string classifier = SelectNativeClassifier(library);
			if (!string.IsNullOrWhiteSpace(classifier)
				&& downloads.TryGetProperty("classifiers", out JsonElement classifiers)
				&& classifiers.ValueKind == JsonValueKind.Object
				&& classifiers.TryGetProperty(classifier, out JsonElement native))
			{
				total += JsonUtil.GetInt64(native, "size") ?? 0;
			}
		}
		return total;
	}

	/// <summary>
	/// 先把资源索引取到本地并累加所有对象大小。索引很小，先取它可以让后续
	/// 资源下载有准确的“总大小”，而不是边下边涨。
	/// </summary>
	private async Task<long> PrepareAssetIndexBytesAsync(string gameDirectory, MinecraftVersion version, CancellationToken ct)
	{
		JsonElement? assetIndex = version.AssetIndex;
		if (!assetIndex.HasValue || assetIndex.Value.ValueKind != JsonValueKind.Object)
		{
			return 0;
		}
		JsonElement value = assetIndex.Value;
		string id = JsonUtil.GetString(value, "id") ?? version.Assets ?? version.Id;
		string url = JsonUtil.GetString(value, "url");
		string sha1 = JsonUtil.GetString(value, "sha1");
		if (string.IsNullOrWhiteSpace(url)) return 0;
		string indexPath = Path.Combine(gameDirectory, "assets", "indexes", id + ".json");
		Directory.CreateDirectory(Path.GetDirectoryName(indexPath));
		await DownloadFileAsync(url, indexPath, sha1, ct, quiet: true);
		long total = JsonUtil.GetInt64(value, "size") ?? 0;
		using FileStream stream = File.OpenRead(indexPath);
		using JsonDocument doc = await JsonDocument.ParseAsync(stream, default(JsonDocumentOptions), ct);
		if (doc.RootElement.TryGetProperty("objects", out JsonElement objects) && objects.ValueKind == JsonValueKind.Object)
		{
			foreach (JsonProperty item in objects.EnumerateObject())
			{
				total += JsonUtil.GetInt64(item.Value, "size") ?? 0;
			}
		}
		return total;
	}

	private async Task DownloadAssetsAsync(string gameDirectory, MinecraftVersion version, CancellationToken ct)
	{
		JsonElement? assetIndex = version.AssetIndex;
		if (assetIndex.HasValue)
		{
			JsonElement valueOrDefault = assetIndex.GetValueOrDefault();
			if (valueOrDefault.ValueKind == JsonValueKind.Object)
			{
				string text = JsonUtil.GetString(valueOrDefault, "id") ?? version.Assets ?? version.Id;
				string text2 = JsonUtil.GetString(valueOrDefault, "url");
				string expectedSha = JsonUtil.GetString(valueOrDefault, "sha1");
				if (string.IsNullOrWhiteSpace(text2))
				{
					return;
				}
				string indexPath = Path.Combine(gameDirectory, "assets", "indexes", text + ".json");
				await DownloadFileAsync(text2, indexPath, expectedSha, ct);
				await using FileStream stream = File.OpenRead(indexPath);
				using (JsonDocument doc = await JsonDocument.ParseAsync(stream, default(JsonDocumentOptions), ct))
				{
					if (!doc.RootElement.TryGetProperty("objects", out var value) || value.ValueKind != JsonValueKind.Object)
					{
						return;
					}
					List<(string, string, string)> list = new List<(string, string, string)>();
					foreach (JsonProperty item3 in value.EnumerateObject())
					{
						string text3 = JsonUtil.GetString(item3.Value, "hash");
						if (!string.IsNullOrWhiteSpace(text3) && text3.Length >= 2)
						{
							string text4 = text3.Substring(0, 2);
							InlineArray5<string> buffer = default(InlineArray5<string>);
							buffer[0] = gameDirectory;
							buffer[1] = "assets";
							buffer[2] = "objects";
							buffer[3] = text4;
							buffer[4] = text3;
							string item = Path.Combine(buffer);
							string item2 = "https://resources.download.minecraft.net/" + text4 + "/" + text3;
							list.Add((text3, item, item2));
						}
					}
					int total = list.Count;
					_log($"开始下载 {total} 个资源文件...");
					if (total == 0)
					{
						Report("无需下载额外资源文件", 1.0);
					}
					int completed = 0;
					SemaphoreSlim semaphore = new SemaphoreSlim(8);
					await Parallel.ForEachAsync<(string, string, string)>(list, ct, async delegate((string Hash, string Output, string Url) asset, CancellationToken token)
					{
						await semaphore.WaitAsync(token);
						try
						{
							await DownloadFileAsync(asset.Url, asset.Output, asset.Hash, token, quiet: true);
							int num = Interlocked.Increment(ref completed);
							if (num % 50 == 0 || num == total)
							{
								_log($"资源进度 {num}/{total}");
								Report($"正在下载游戏资源：{num}/{total}", 0.4 + 0.6 * (double)num / (double)Math.Max(1, total));
							}
						}
						finally
						{
							semaphore.Release();
						}
					});
				}
				return;
			}
		}
		_log("版本 JSON 没有 assetIndex 字段，跳过资源下载");
	}

	private static string? SelectNativeClassifier(JsonElement library)
	{
		return MinecraftUtils.SelectNativeClassifier(library);
	}

	internal async Task DownloadFileAsync(string url, string outputPath, string? expectedSha1, CancellationToken ct, bool quiet = false)
	{
		if (File.Exists(outputPath) && (string.IsNullOrWhiteSpace(expectedSha1) || Sha1Matches(outputPath, expectedSha1)))
		{
			return;
		}
		IReadOnlyList<string> candidateUrls = MirrorHelper.GetCandidates(url);
		if (candidateUrls.Count == 0)
		{
			throw new InvalidOperationException("下载地址为空。");
		}
		Directory.CreateDirectory(Path.GetDirectoryName(outputPath));
		string temp = outputPath + ".download";
		if (!quiet)
		{
			_log("下载：" + Path.GetFileName(outputPath));
		}
		if (File.Exists(temp) && !string.IsNullOrWhiteSpace(expectedSha1) && Sha1Matches(temp, expectedSha1))
		{
			File.Move(temp, outputPath, overwrite: true);
			return;
		}
		bool flag = default(bool);
		string? diagnosticsHitUrl = null;
		int diagnosticsAttempts = 0;
		string? diagnosticsLastError = null;
		for (int attempt = 1; attempt <= 4; attempt++)
		{
			try
			{
				long existingBytes = (File.Exists(temp) ? new FileInfo(temp).Length : 0);
				string requestUri = candidateUrls[(attempt - 1) % candidateUrls.Count];
				using HttpRequestMessage request = new HttpRequestMessage(HttpMethod.Get, requestUri);
				if (existingBytes > 0)
				{
					request.Headers.Range = new RangeHeaderValue(existingBytes, null);
				}
				using HttpResponseMessage response = await _http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
				if (existingBytes > 0 && response.StatusCode == HttpStatusCode.RequestedRangeNotSatisfiable)
				{
					File.Delete(temp);
					if (!quiet)
					{
						_log("续传位置无效，重新下载：" + Path.GetFileName(outputPath));
					}
					continue;
				}
				response.EnsureSuccessStatusCode();
				bool append = existingBytes > 0 && response.StatusCode == HttpStatusCode.PartialContent;
				if (existingBytes > 0 && !append && !quiet)
				{
					_log("服务器不支持续传，重新下载：" + Path.GetFileName(outputPath));
				}
				if (append && !quiet)
				{
					_log($"继续下载：{Path.GetFileName(outputPath)}（已完成 {FormatSize(existingBytes)}）");
				}
				await using (Stream input = await response.Content.ReadAsStreamAsync(ct))
				{
					await using FileStream output = new FileStream(temp, append ? FileMode.Append : FileMode.Create, FileAccess.Write, FileShare.None, 81920, useAsync: true);
					byte[] buffer = new byte[81920];
					while (true)
					{
						int read = await input.ReadAsync(buffer, ct);
						if (read <= 0) break;
						await output.WriteAsync(buffer.AsMemory(0, read), ct);
						Interlocked.Add(ref _downloadedBytes, read);
						ReportByteProgressIfDue(Path.GetFileName(outputPath));
					}
				}
				if (!string.IsNullOrWhiteSpace(expectedSha1) && !Sha1Matches(temp, expectedSha1))
				{
					File.Delete(temp);
					throw new InvalidDataException("SHA1 校验失败：" + outputPath);
				}
				File.Move(temp, outputPath, overwrite: true);
				diagnosticsHitUrl = requestUri;
				diagnosticsAttempts = attempt;
				break;
			}
			catch (OperationCanceledException) when (ct.IsCancellationRequested)
			{
				if (!quiet)
				{
					_log("下载已暂停，可继续：" + Path.GetFileName(outputPath));
				}
				throw;
			}
			catch (Exception ex2) when (((Func<bool>)delegate
			{
				// Could not convert BlockContainer to single expression
				flag = attempt < 4;
				if (flag)
				{
					flag = ((ex2 is HttpRequestException || ex2 is TaskCanceledException || ex2 is IOException || ex2 is InvalidDataException) ? true : false);
				}
				return flag;
			}).Invoke())
			{
				diagnosticsLastError = ex2.Message;
				if (ex2 is InvalidDataException && File.Exists(temp))
				{
					File.Delete(temp);
				}
				TimeSpan delay = TimeSpan.FromSeconds(Math.Pow(2.0, attempt));
				if (!quiet)
				{
					_log($"下载失败，{delay.TotalSeconds}s 后切换下载源重试 ({attempt}/{4})：{Path.GetFileName(outputPath)} - {ex2.Message}");
				}
				await Task.Delay(delay, ct);
			}
			catch (Exception exFinal) when (attempt >= 4 && (exFinal is HttpRequestException || exFinal is TaskCanceledException || exFinal is IOException || exFinal is InvalidDataException))
			{
				diagnosticsLastError = exFinal.Message;
				if (exFinal is InvalidDataException && File.Exists(temp))
				{
					try { File.Delete(temp); } catch { }
				}
				DownloadSourceDiagnostics.RecordFailure(ResourceClassForOutput(outputPath), candidateUrls, exFinal.Message, DateTimeOffset.UtcNow);
				throw;
			}
			catch
			{
				throw;
			}
		}
		string resourceClass = ResourceClassForOutput(outputPath);
		if (diagnosticsHitUrl != null)
		{
			DownloadSourceDiagnostics.RecordSuccess(resourceClass, candidateUrls, diagnosticsHitUrl, diagnosticsAttempts, diagnosticsLastError, DateTimeOffset.UtcNow);
		}
		else
		{
			DownloadSourceDiagnostics.RecordFailure(resourceClass, candidateUrls, diagnosticsLastError ?? "下载失败", DateTimeOffset.UtcNow);
		}
	}

	/// <summary>W3-1 R8：按输出路径归类 Minecraft 下载资源，供来源诊断面板展示。</summary>
	internal static string ResourceClassForOutput(string outputPath)
	{
		string p = (outputPath ?? string.Empty).Replace('\\', '/').ToLowerInvariant();
		if (p.Contains("/assets/")) return "minecraft-asset";
		if (p.Contains("/libraries/")) return "minecraft-library";
		return "minecraft-version";
	}

	private static bool Sha1Matches(string path, string sha1)
	{
		return MinecraftUtils.Sha1Matches(path, sha1);
	}

	private static string FormatSize(long bytes)
	{
		if (bytes < 1024)
		{
			return bytes + " B";
		}
		if (bytes >= 1048576)
		{
			return $"{(double)bytes / 1024.0 / 1024.0:0.0} MB";
		}
		return $"{(double)bytes / 1024.0:0.0} KB";
	}

	private void ReportByteProgressIfDue(string fileName)
	{
		long now = Stopwatch.GetTimestamp();
		long last = Interlocked.Read(ref _lastByteReportTicks);
		// ~250ms 一次，避免每个 80KB 块都推一条 UI 更新把通道刷爆。
		if (now - last < Stopwatch.Frequency / 4) return;
		if (Interlocked.CompareExchange(ref _lastByteReportTicks, now, last) != last) return;
		Report("正在下载：" + fileName, 0.0);
	}

	private void Report(string message, double percentage)
	{
		long downloaded = Interlocked.Read(ref _downloadedBytes);
		long total = Interlocked.Read(ref _totalBytes);
		_progress?.Invoke(new MinecraftDownloadProgress(
			message,
			Math.Clamp(percentage, 0.0, 1.0),
			downloaded,
			total));
	}
}
