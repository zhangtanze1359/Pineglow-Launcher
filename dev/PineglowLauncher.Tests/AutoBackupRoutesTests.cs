using System;
using System.Collections.Generic;
using System.IO;
using System.Net.Http;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-02：取消退出备份必须能从 HTTP 路由真正作用到执行层的 CancellationToken，
/// 且旧 updateId 不能误取消新任务。用真实 listener + 真实 HttpClient，
/// 不把“路由存在”当成“取消有效”。
/// </summary>
[Collection("LocalApiService")]
public sealed class AutoBackupRoutesTests : IAsyncLifetime
{
	private const string InstanceId = "inst-auto-backup-routes";
	private LocalApiTestHarness _harness = null!;
	private string _root = string.Empty;

	public async Task InitializeAsync()
	{
		_root = Path.Combine(Path.GetTempPath(), "pg-autobackup-routes-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(_root);
		AppConfig config = new AppConfig
		{
			GameDirectory = _root,
			SelectedInstanceId = InstanceId,
			Instances = new List<GameInstance>
			{
				new GameInstance
				{
					Id = InstanceId,
					Name = "退出备份路由测试",
					GameDirectory = _root,
					AutoBackupOnExit = true
				}
			}
		};
		_harness = await LocalApiTestHarness.StartAsync(config);
	}

	public async Task DisposeAsync()
	{
		AutoBackupStatusRegistry.ResetForTest();
		await _harness.DisposeAsync();
		if (Directory.Exists(_root)) Directory.Delete(_root, true);
	}

	[Fact]
	public async Task CancelRoute_CancelsTheRunningBackupToken_AndReturnsCancellingState()
	{
		AutoBackupStatusRegistry.ResetForTest();
		using CancellationTokenSource cancellation = new CancellationTokenSource();
		AutoBackupStatus running = AutoBackupStatusRegistry.BeginRunning(7, InstanceId, "正在备份存档…", cancellation);

		try
		{
			(int status, string body) = await _harness.SendAsync(
				HttpMethod.Post, $"/api/instances/{InstanceId}/auto-backup/cancel", new { updateId = running.UpdateId });

			Assert.Equal(200, status);
			using JsonDocument doc = JsonDocument.Parse(body);
			Assert.True(doc.RootElement.GetProperty("ok").GetBoolean());
			Assert.Equal("cancelling", doc.RootElement.GetProperty("state").GetString());
			Assert.True(cancellation.IsCancellationRequested, "HTTP 取消必须传到执行层 token，而不是只改状态文案");
		}
		finally
		{
			AutoBackupStatusRegistry.Complete(running.UpdateId, InstanceId);
		}
	}

	[Fact]
	public async Task CancelRoute_WithStaleUpdateId_ReportsNoActiveBackup_AndDoesNotCancel()
	{
		AutoBackupStatusRegistry.ResetForTest();
		using CancellationTokenSource cancellation = new CancellationTokenSource();
		AutoBackupStatus running = AutoBackupStatusRegistry.BeginRunning(7, InstanceId, "正在备份存档…", cancellation);

		try
		{
			(int status, string body) = await _harness.SendAsync(
				HttpMethod.Post, $"/api/instances/{InstanceId}/auto-backup/cancel", new { updateId = running.UpdateId + 1 });

			Assert.Equal(200, status);
			using JsonDocument doc = JsonDocument.Parse(body);
			Assert.False(doc.RootElement.GetProperty("ok").GetBoolean());
			Assert.Equal("none", doc.RootElement.GetProperty("state").GetString());
			Assert.False(cancellation.IsCancellationRequested);
		}
		finally
		{
			AutoBackupStatusRegistry.Complete(running.UpdateId, InstanceId);
		}
	}
}
