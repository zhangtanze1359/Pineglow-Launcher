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
/// 版本与下载。
/// <para>
/// 可安装版本的本地/远程列举、下载任务与任务列表。
/// </para>
/// </summary>
public static partial class LocalApiService
{
	private static async Task HandleListVersionsAsync(HttpListenerResponse response)
	{
		AppConfig config = LoadConfig();
		string gameDir = ResolveGameDirectory(config, null);
		List<string> local = VersionResolver.ListLocalVersions(gameDir);
		await WriteJsonAsync(response, 200, new { gameDir, local });
	}

	private static async Task HandleListRemoteVersionsAsync(HttpListenerResponse response)
	{
		AppConfig config = LoadConfig();
		string gameDir = ResolveGameDirectory(config, null);
		using CancellationTokenSource cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
		List<VersionEntry> online = await new MinecraftDownloader(Outbound.Api, message => LauncherLog.Info("[versions] " + message))
			.FetchOnlineVersionsAsync(cts.Token, perSourceTimeout: TimeSpan.FromSeconds(12));
		var installed = new HashSet<string>(VersionResolver.ListLocalVersions(gameDir), StringComparer.Ordinal);
		await WriteJsonAsync(response, 200, new
		{
			gameDir,
			versions = online.Select(v => new { v.Id, v.Type, v.ReleaseTime, installed = installed.Contains(v.Id) })
		});
	}

	private static async Task HandleDownloadVersionAsync(HttpListenerRequest request, HttpListenerResponse response)
	{
		JsonDocument body = await ReadBodyAsync(request);
		string versionId = JsonUtil.GetString(body.RootElement, "versionId")?.Trim();
		if (string.IsNullOrWhiteSpace(versionId))
		{
			throw new InvalidOperationException("versionId 不能为空");
		}

		AppConfig config = LoadConfig();
		string gameDir = ResolveGameDirectory(config, null);

		// N10-01：可选 instanceId。给出时下载完成后自动把该实例关联到新版本——
		// 用户反馈「下载页下载的版本启动不了」的根因就是下载只落文件、从不与实例关联，
		// 小白用户下载完回到主页点开始，实例仍无版本或仍是旧版本。
		string linkInstanceId = JsonUtil.GetString(body.RootElement, "instanceId")?.Trim() ?? string.Empty;
		if (!string.IsNullOrWhiteSpace(linkInstanceId))
		{
			// 提前校验实例存在，错误在排队前就报给用户，而不是下载完成后才失败。
			RequireInstance(config, linkInstanceId);
		}

		DownloadTaskEntry entry;
		lock (DownloadGate)
		{
			entry = new DownloadTaskEntry
			{
				Id = "dlv" + DateTimeOffset.Now.ToUnixTimeMilliseconds(),
				VersionId = versionId,
				Status = "queued",
				Message = "排队中",
				StartedAt = DateTimeOffset.Now,
				InstanceId = linkInstanceId
			};
			DownloadTasks.Add(entry);
		}

		_ = Task.Run(() => RunDownloadTaskAsync(entry, gameDir));
		await WriteJsonAsync(response, 200, new { ok = true, id = entry.Id, versionId, status = "queued", instanceId = entry.InstanceId });
	}

	private static async Task RunDownloadTaskAsync(DownloadTaskEntry entry, string gameDir)
	{
		try
		{
			lock (DownloadGate)
			{
				entry.Status = "downloading";
				entry.Message = "正在获取版本元数据";
			}

			var downloader = new MinecraftDownloader(Outbound.Api, msg =>
			{
				lock (DownloadGate)
				{
					entry.Message = msg;
				}
			}, progress =>
			{
				lock (DownloadGate)
				{
					entry.Progress = progress.Percentage;
					if (!string.IsNullOrWhiteSpace(progress.Message))
					{
						entry.Message = progress.Message;
					}
				}
			});

			await downloader.InstallVersionAsync(gameDir, entry.VersionId, CancellationToken.None);
			// N10-01：下载完成后把目标实例关联到新版本（请求时指定了 instanceId 才做）。
			// 只在实例当前没有版本时才顺带补 BaseMinecraftVersion，避免覆盖加载器信息。
			string linkedInstanceId = entry.InstanceId;
			if (!string.IsNullOrWhiteSpace(linkedInstanceId))
			{
				AppConfig linkConfig = LoadConfig();
				GameInstance linkInstance = RequireInstance(linkConfig, linkedInstanceId);
				linkInstance.MinecraftVersion = entry.VersionId;
				if (string.IsNullOrWhiteSpace(linkInstance.BaseMinecraftVersion))
				{
					linkInstance.BaseMinecraftVersion = entry.VersionId;
				}
				SaveConfig(linkConfig);
			}
			lock (DownloadGate)
			{
				entry.Status = "completed";
				entry.Progress = 1.0;
				entry.ResultInstanceId = linkedInstanceId;
				entry.Message = "安装完成";
			}
		}
		catch (Exception ex)
		{
			lock (DownloadGate)
			{
				entry.Status = "failed";
				entry.Message = ex.Message;
			}
		}
	}

	private static async Task HandleListDownloadsAsync(HttpListenerResponse response)
	{
		object[] snapshot;
		lock (DownloadGate)
		{
			snapshot = DownloadTasks.Select(t => new
			{
				t.Id,
				t.VersionId,
				t.InstanceId,
				t.ResultInstanceId,
				name = "Minecraft " + t.VersionId + " 客户端",
				t.Status,
				t.Progress,
				t.Message,
				t.StartedAt
			}).ToArray();
		}

		await WriteJsonAsync(response, 200, new { tasks = snapshot });
	}
}
