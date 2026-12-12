using System;
using System.Collections.Generic;
using System.IO;
using System.Net.Http;
using System.Reflection;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-30 第 ① 步：域注册表按 host 实例隔离。
///
/// 原先这些状态是 <see cref="LocalApiService"/> 的进程级静态字段：
/// 同一个 instanceId 在两个 host 上会互相踩（下载任务、内容任务、自更新状态、
/// Microsoft 设备码会话、AI/整合包操作登记、二分定位占用）。
/// 现在由 <see cref="LocalApiHost.Domains"/> 持有；本文件钉住三件事：
///
///   1. 两个 host 用同一个 instanceId 时，六类域状态互不影响；
///   2. 默认 host 的域状态就是 HTTP handler 实际读的那一份（改注册表 → 接口可见）；
///   3. 这些状态**不再是** LocalApiService 上的静态字段（结构守卫，防止悄悄加回来）。
/// </summary>
public sealed class LocalApiDomainsTests
{
	private const string SharedInstanceId = "shared-instance";

	private static LocalApiHost NewHost(string tag) => new LocalApiHost(TestHostDependencies.TempRoots(tag));

	[Fact]
	public void TwoHosts_WithSameInstanceId_KeepAllDomainStateSeparate()
	{
		LocalApiHost hostA = NewHost("domains-a");
		LocalApiHost hostB = NewHost("domains-b");
		Assert.NotSame(hostA.Domains, hostB.Domains);

		// ---- 下载任务 ----
		hostA.Domains.DownloadTasks.Add(new DownloadTaskEntry
		{
			Id = "dl-a",
			VersionId = "1.21.1",
			InstanceId = SharedInstanceId,
			Status = "downloading",
		});
		Assert.Single(hostA.Domains.DownloadTasks);
		Assert.Empty(hostB.Domains.DownloadTasks);

		// ---- 内容安装任务 ----
		hostA.Domains.ContentTasks.Add(new ContentTaskEntry
		{
			Id = "ct-a",
			InstanceId = SharedInstanceId,
			Status = "running",
		});
		Assert.Single(hostA.Domains.ContentTasks);
		Assert.Empty(hostB.Domains.ContentTasks);

		// ---- 自更新状态机 ----
		hostA.Domains.UpdateState = "downloading";
		hostA.Domains.UpdateProgress = 42.5;
		hostA.Domains.UpdateVersion = "9.9.9";
		hostA.Domains.UpdateEpoch = 7;
		Assert.Equal("downloading", hostA.Domains.UpdateState);
		Assert.Equal("idle", hostB.Domains.UpdateState);
		Assert.Equal(0, hostB.Domains.UpdateProgress);
		Assert.Equal(0, hostB.Domains.UpdateEpoch);

		// ---- Microsoft 设备码会话 ----
		hostA.Domains.MicrosoftDeviceSessions[SharedInstanceId] = new MicrosoftDeviceSession { ClientId = "client-a" };
		Assert.True(hostA.Domains.MicrosoftDeviceSessions.ContainsKey(SharedInstanceId));
		Assert.False(hostB.Domains.MicrosoftDeviceSessions.ContainsKey(SharedInstanceId));

		// ---- AI / 整合包操作登记 ----
		using var cts = new CancellationTokenSource();
		Assert.True(hostA.Domains.AiOps.Register(SharedInstanceId, "op-a", cts));
		Assert.Equal(1, hostA.Domains.AiOps.Count);
		Assert.Equal(0, hostB.Domains.AiOps.Count);
		using var packCts = new CancellationTokenSource();
		Assert.True(hostA.Domains.PackOps.Register(SharedInstanceId, "pack-a", packCts));
		Assert.Equal(1, hostA.Domains.PackOps.Count);
		Assert.Equal(0, hostB.Domains.PackOps.Count);

		// ---- 二分定位占用 ----
		Assert.True(hostA.Domains.BisectInFlight.TryAdd(SharedInstanceId, 0));
		Assert.True(hostA.Domains.BisectInFlight.ContainsKey(SharedInstanceId));
		Assert.False(hostB.Domains.BisectInFlight.ContainsKey(SharedInstanceId));

		// ---- 新闻（T-30 第②步：按 host 一份）----
		Assert.NotSame(hostA.Domains.NewsLinks, hostB.Domains.NewsLinks);
		string? linkA = hostA.Domains.NewsLinks.RegisterLink("https://www.minecraft.net/en-us/article/isolation-test");
		Assert.NotNull(linkA);
		Assert.Equal(1, hostA.Domains.NewsLinks.Count);
		Assert.Equal(0, hostB.Domains.NewsLinks.Count);
		// 新闻缓存/图片代理是惰性创建的：没有任何新闻请求前两边都应为 null。
		Assert.Null(hostA.Domains.NewsService);
		Assert.Null(hostB.Domains.NewsService);
	}

	[Fact]
	public void DomainState_IsNotProcessWideStaticFields()
	{
		// 结构守卫：这些状态必须是域注册表的实例成员，而不是 LocalApiService 的静态字段。
		// 若有人为了省事加回 `private static ... DownloadTasks`，这条会红。
		string[] formerFields =
		{
			"DownloadTasks", "DownloadGate",
			"ContentTasks", "ContentGate",
			"UpdateState", "UpdateGate", "UpdateProgress", "UpdateVersion", "UpdatePath", "UpdateError", "UpdateMandatory",
			"MicrosoftDeviceSessions", "MicrosoftDeviceGate",
			"AiOps", "PackOps", "BisectInFlight",
		};
		foreach (string name in formerFields)
		{
			FieldInfo? field = typeof(LocalApiService).GetField(name, BindingFlags.NonPublic | BindingFlags.Public | BindingFlags.Static);
			Assert.Null(field);
		}
	}
}

/// <summary>
/// 接线证据：默认 host 的域注册表就是 HTTP handler 读的那一份。
/// 直接改注册表（绕过同名转发属性），再从接口读回来。
/// </summary>
[Collection("LocalApiService")]
public sealed class LocalApiDomainsWiringTests : IAsyncLifetime
{
	private LocalApiTestHarness _harness = null!;
	private string _root = string.Empty;

	public async Task InitializeAsync()
	{
		_root = Path.Combine(Path.GetTempPath(), "pg-domains-wiring-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(_root);
		LocalApiService.ResetUpdateStateForTest();
		var config = new AppConfig { GameDirectory = _root };
		_harness = await LocalApiTestHarness.StartAsync(config);
	}

	public async Task DisposeAsync()
	{
		LocalApiService.ResetUpdateStateForTest();
		await _harness.DisposeAsync();
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	[Fact]
	public async Task UpdateStatusHandler_ReadsTheDefaultHostDomainRegistry()
	{
		LocalApiDomains domains = LocalApiService.DomainsForTest;
		lock (domains.UpdateGate)
		{
			domains.UpdateState = "downloading";
			domains.UpdateProgress = 37.5;
			domains.UpdateVersion = "9.9.9";
		}

		var (status, body) = await _harness.SendAsync(HttpMethod.Get, "/api/update");

		Assert.Equal(200, status);
		using JsonDocument json = JsonDocument.Parse(body);
		JsonElement root = json.RootElement;
		Assert.Equal("downloading", root.GetProperty("state").GetString());
		Assert.Equal(37.5, root.GetProperty("progress").GetDouble());
		Assert.Equal("9.9.9", root.GetProperty("version").GetString());
	}
}
