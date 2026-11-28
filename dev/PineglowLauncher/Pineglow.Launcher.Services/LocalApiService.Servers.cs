using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// 服务器、统计与来源。
/// <para>
/// 收藏服务器的增删与延迟探测、玩法统计、Java 列表、下载来源切换、打开日志目录。
/// </para>
/// </summary>
public static partial class LocalApiService
{
	private static void HandleOpenLogDirectory(HttpListenerResponse response)
	{
		string dir = LauncherLog.GetLogDirectory();
		if (string.IsNullOrWhiteSpace(dir) || !Directory.Exists(dir))
		{
			WriteJsonAsync(response, 400, new { ok = false, message = "日志目录不存在" }).GetAwaiter().GetResult();
			return;
		}

		try
		{
			if (OperatingSystem.IsWindows())
			{
				Process.Start(new ProcessStartInfo { FileName = "explorer.exe", Arguments = "\"" + dir + "\"", UseShellExecute = true });
			}
			else
			{
				Process.Start(new ProcessStartInfo { FileName = "xdg-open", Arguments = dir, UseShellExecute = true });
			}
			LauncherLog.Info("[logs] 已打开日志目录: " + dir);
			WriteJsonAsync(response, 200, new { ok = true, path = dir }).GetAwaiter().GetResult();
		}
		catch (Exception ex)
		{
			WriteJsonAsync(response, 500, new { ok = false, message = ex.Message }).GetAwaiter().GetResult();
		}
	}

	private static async Task HandleGetStatsAsync(HttpListenerResponse response)
	{
		AppConfig config = LoadConfig();
		long totalSeconds = config.Instances.Sum(x => x.TotalPlaySeconds);
		int totalCount = config.Instances.Sum(x => x.PlayCount);
		var perInstance = config.Instances.Select(x => new
		{
			x.Id,
			x.Name,
			x.PlayCount,
			x.TotalPlaySeconds,
			lastLaunch = x.LastLaunchTime
		}).ToList();
		await WriteJsonAsync(response, 200, new
		{
			totalPlaySeconds = totalSeconds,
			totalPlayCount = totalCount,
			totalInstances = config.Instances.Count,
			perInstance,
			sessions = config.Instances.SelectMany(instance => (instance.PlaySessions ?? new List<GamePlaySession>()).Select(session => new
			{
				instanceId = instance.Id,
				instanceName = instance.Name,
				session.StartedAt,
				session.EndedAt
			})).OrderByDescending(session => session.StartedAt).ToList()
		});
	}

	private static async Task HandleListJavaAsync(HttpListenerResponse response)
	{
		AppConfig config = LoadConfig();
		List<JavaInstallation> installations = await JavaLocator.ScanAsync(null);
		await WriteJsonAsync(response, 200, new
		{
			config.JavaPath,
			installations = installations.Select(j => new { j.JavaPath, j.VersionMajor, j.VersionText, j.Vendor, j.IsValid })
		});
	}

	private static async Task HandleListSourcesAsync(HttpListenerResponse response)
	{
		AppConfig config = LoadConfig();
		using CancellationTokenSource cts = new CancellationTokenSource(TimeSpan.FromSeconds(10));
		List<DownloadSourceInfo> sources = await MeasureSourcesAsync(cts.Token);

		await WriteJsonAsync(response, 200, new
		{
			selected = MirrorHelper.SelectedKey,
			sources = sources.Select(s => new
			{
				key = s.Key,
				name = s.Name,
				baseUrl = s.BaseUrl,
				latencyMs = s.LatencyMs,
				available = s.LatencyMs >= 0,
			})
		});
	}

	/// <summary>并行测速：两个源各自独立计时，互不拖慢。</summary>
	private static async Task<List<DownloadSourceInfo>> MeasureSourcesAsync(CancellationToken ct)
	{
		List<DownloadSourceInfo> sources = MirrorHelper.ListSources().ToList();
		await Task.WhenAll(sources.Select(async s =>
		{
			s.LatencyMs = await MirrorHelper.MeasureLatencyAsync(Outbound.Api, s.BaseUrl, ct);
		}));
		return sources;
	}

	private static async Task HandleSelectSourceAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		JsonDocument body = await ReadBodyAsync(request);
		string key = JsonUtil.GetString(body.RootElement, "key")?.Trim() ?? string.Empty;
		DownloadSourceInfo source = MirrorHelper.ListSources().FirstOrDefault(s => s.Key.Equals(key, StringComparison.OrdinalIgnoreCase))
			?? throw new InvalidOperationException("未知下载源：" + key);

		AppConfig config = LoadConfig();
		config.DownloadSource = source.Key;
		config.UseMirror = !source.Key.Equals("official", StringComparison.OrdinalIgnoreCase);
		// 手动选择后，首次自动测速不得覆盖用户决定。
		config.DownloadSourceUserSelected = true;
		SaveConfig(config);
		await WriteJsonAsync(response, 200, new { ok = true, selected = source.Key, useMirror = config.UseMirror });
	}

	/// <summary>
	/// 首次启动（或用户从未手动选过）时的后台测速。默认源仍是 official，只有 BMCLAPI
	/// 明显更快时才切换，并写明原因，避免"悄悄换源"。
	/// </summary>
	private static async Task HandleAutoSelectSourceAsync(HttpListenerResponse response)
	{
		AppConfig config = LoadConfig();
		if (config.DownloadSourceUserSelected)
		{
			await WriteJsonAsync(response, 200, new
			{
				ok = true,
				applied = false,
				changed = false,
				selected = MirrorHelper.SelectedKey,
				reason = "user-selected"
			});
			return;
		}
		if (config.DownloadSourceAutoSelected)
		{
			await WriteJsonAsync(response, 200, new
			{
				ok = true,
				applied = false,
				changed = false,
				selected = MirrorHelper.SelectedKey,
				reason = "already-auto-selected"
			});
			return;
		}

		using CancellationTokenSource cts = new CancellationTokenSource(TimeSpan.FromSeconds(10));
		List<DownloadSourceInfo> sources = await MeasureSourcesAsync(cts.Token);
		long officialMs = sources.FirstOrDefault(s => s.Key == "official")?.LatencyMs ?? -1;
		long bmclapiMs = sources.FirstOrDefault(s => s.Key == "bmclapi")?.LatencyMs ?? -1;
		if (officialMs < 0 && bmclapiMs < 0)
		{
			// 双源都不可达：不写"已完成"，下次启动再试。
			await WriteJsonAsync(response, 200, new
			{
				ok = true,
				applied = false,
				changed = false,
				selected = MirrorHelper.SelectedKey,
				officialLatencyMs = officialMs,
				bmclapiLatencyMs = bmclapiMs,
				reason = "unavailable"
			});
			return;
		}

		string chosen = MirrorHelper.ChooseAutoSource(officialMs, bmclapiMs);
		config = LoadConfig();
		if (config.DownloadSourceUserSelected)
		{
			// 测速期间用户手动选了源，尊重用户。
			await WriteJsonAsync(response, 200, new
			{
				ok = true,
				applied = false,
				changed = false,
				selected = MirrorHelper.SelectedKey,
				officialLatencyMs = officialMs,
				bmclapiLatencyMs = bmclapiMs,
				reason = "user-selected-during-probe"
			});
			return;
		}

		string previous = MirrorHelper.Normalize(config.DownloadSource);
		config.DownloadSource = chosen;
		config.UseMirror = !chosen.Equals("official", StringComparison.OrdinalIgnoreCase);
		config.DownloadSourceAutoSelected = true;
		SaveConfig(config);
		await WriteJsonAsync(response, 200, new
		{
			ok = true,
			applied = true,
			changed = !previous.Equals(chosen, StringComparison.OrdinalIgnoreCase),
			selected = chosen,
			useMirror = config.UseMirror,
			officialLatencyMs = officialMs,
			bmclapiLatencyMs = bmclapiMs,
			reason = chosen == "bmclapi" ? "bmclapi-faster" : "official-default"
		});
	}

	private static async Task HandleListServersAsync(HttpListenerResponse response)
	{
		AppConfig config = LoadConfig();
		await WriteJsonAsync(response, 200, new { servers = config.FavoriteServers.Select(BuildServerSummary) });
	}

	private static object BuildServerSummary(FavoriteServer s)
	{
		return new
		{
			s.Id,
			s.Name,
			s.Host,
			s.Port,
			s.StatusText,
			s.Motd,
			s.VersionName,
			s.OnlinePlayers,
			s.MaxPlayers,
			s.LatencyMs,
			s.LastCheckedAt,
			favicon = s.FaviconBytes != null ? "data:image/png;base64," + Convert.ToBase64String(s.FaviconBytes) : null
		};
	}

	private static async Task HandleAddServerAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		JsonDocument body = await ReadBodyAsync(request);
		string name = JsonUtil.GetString(body.RootElement, "name")?.Trim();
		string host = JsonUtil.GetString(body.RootElement, "host")?.Trim();
		int port = 25565;
		string portText = JsonUtil.GetString(body.RootElement, "port");
		if (!int.TryParse(portText, out port) || port <= 0 || port > 65535)
		{
			port = 25565;
		}

		if (string.IsNullOrWhiteSpace(name) || string.IsNullOrWhiteSpace(host))
		{
			throw new InvalidOperationException("服务器名称与地址不能为空");
		}

		AppConfig config = LoadConfig();
		FavoriteServer server = new FavoriteServer { Name = name, Host = host, Port = port };
		config.FavoriteServers.Add(server);
		SaveConfig(config);
		await WriteJsonAsync(response, 200, new { ok = true, server = BuildServerSummary(server) });
	}

	private static async Task HandlePingServerAsync(HttpListenerResponse response, string serverId)
	{
		AppConfig config = LoadConfig();
		FavoriteServer server = config.FavoriteServers.FirstOrDefault(x => x.Id == serverId)
			?? throw new InvalidOperationException("服务器不存在：" + serverId);
		using CancellationTokenSource cts = new CancellationTokenSource(TimeSpan.FromSeconds(6));
		try
		{
			MinecraftServerStatus status = await ServerPingService.QueryAsync(server.Host, server.Port, cts.Token);
			server.Motd = status.Motd;
			server.VersionName = status.VersionName;
			server.OnlinePlayers = status.OnlinePlayers;
			server.MaxPlayers = status.MaxPlayers;
			server.LatencyMs = status.LatencyMs;
			server.FaviconBytes = status.FaviconBytes;
			server.StatusText = status.OnlinePlayers >= 0 ? "可连接 · " + status.LatencyMs + " ms" : "无法连接";
			server.LastCheckedAt = DateTimeOffset.Now;
		}
		catch
		{
			server.StatusText = "无法连接";
			server.LastCheckedAt = DateTimeOffset.Now;
		}

		SaveConfig(config);
		await WriteJsonAsync(response, 200, new { ok = true, server = BuildServerSummary(server) });
	}

	private static async Task HandleDeleteServerAsync(HttpListenerResponse response, string serverId)
	{
		AppConfig config = LoadConfig();
		config.FavoriteServers.RemoveAll(x => x.Id == serverId);
		SaveConfig(config);
		await WriteJsonAsync(response, 200, new { ok = true });
	}
}
