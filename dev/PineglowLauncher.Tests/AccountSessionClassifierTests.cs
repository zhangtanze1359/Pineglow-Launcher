using System;
using System.Collections.Generic;
using System.IO.Compression;
using System.Net.Http;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

[Collection("LocalApiService")]
public class AccountSessionClassifierTests
{
	private static readonly DateTimeOffset Now = new(2026, 12, 25, 10, 0, 0, TimeSpan.Zero);

	[Fact]
	public void OfflineAndThirdParty_StatesAreExplicit_WithoutCredentialLeak()
	{
		AccountSessionStatus offline = AccountSessionClassifier.Classify(new LauncherAccount { Type = "offline", UserName = "Alex" }, Now);
		Assert.Equal("offline_ready", offline.State);
		Assert.True(offline.CanLaunchOffline);
		Assert.False(offline.CanLaunchOnline);
		Assert.False(offline.CanRefresh);
		Assert.Contains("不代表已登录", offline.Summary);

		AccountSessionStatus thirdReady = AccountSessionClassifier.Classify(new LauncherAccount
		{
			Type = "authlib", UserName = "Steve", Uuid = "uuid-1", AccessToken = "secret-token-xyz", AuthServerUrl = "https://auth.example"
		}, Now);
		Assert.Equal("third_party_ready", thirdReady.State);
		Assert.True(thirdReady.CanLaunchOnline);
		Assert.DoesNotContain("secret-token-xyz", thirdReady.Summary);
		Assert.DoesNotContain("secret-token-xyz", thirdReady.ToString());

		AccountSessionStatus thirdBad = AccountSessionClassifier.Classify(new LauncherAccount { Type = "authlib", UserName = "Steve", Uuid = "uuid-1", AccessToken = "", AuthServerUrl = "https://auth.example" }, Now);
		Assert.Equal("third_party_incomplete", thirdBad.State);
		Assert.True(thirdBad.CanRelogin);
		Assert.False(thirdBad.CanLaunchOnline);
	}

	[Fact]
	public void Microsoft_LifecycleStates_RefreshableExpiredExpiringActiveAndNeedsRelogin()
	{
		AccountSessionStatus noCreds = AccountSessionClassifier.Classify(new LauncherAccount { Type = "microsoft", UserName = "M" }, Now);
		Assert.Equal("needs_relogin", noCreds.State);
		Assert.True(noCreds.CanRelogin);
		Assert.False(noCreds.CanLaunchOnline);
		Assert.False(noCreds.CanRefresh);

		AccountSessionStatus refreshable = AccountSessionClassifier.Classify(new LauncherAccount { Type = "microsoft", RefreshToken = "refresh-secret" }, Now);
		Assert.Equal("refreshable", refreshable.State);
		Assert.True(refreshable.CanRefresh);
		Assert.False(refreshable.CanLaunchOnline);
		Assert.DoesNotContain("refresh-secret", refreshable.Summary);
		Assert.Equal("刷新会话", refreshable.NextAction);

		AccountSessionStatus expired = AccountSessionClassifier.Classify(new LauncherAccount { Type = "microsoft", RefreshToken = "r", AccessToken = "a", AccessTokenExpiresAt = Now.AddMinutes(-1) }, Now);
		Assert.Equal("expired_refreshable", expired.State);
		Assert.True(expired.CanRefresh);
		Assert.True(expired.CanLaunchOffline);
		Assert.False(expired.CanLaunchOnline);
		Assert.True(expired.CanRelogin);

		AccountSessionStatus expiring = AccountSessionClassifier.Classify(new LauncherAccount { Type = "microsoft", RefreshToken = "r", AccessToken = "a", AccessTokenExpiresAt = Now.AddMinutes(5) }, Now);
		Assert.Equal("expiring", expiring.State);
		Assert.True(expiring.CanRefresh);
		Assert.True(expiring.CanLaunchOnline);

		AccountSessionStatus active = AccountSessionClassifier.Classify(new LauncherAccount { Type = "microsoft", RefreshToken = "r", AccessToken = "a", AccessTokenExpiresAt = Now.AddHours(1) }, Now);
		Assert.Equal("active", active.State);
		Assert.True(active.CanLaunchOnline);
		Assert.Null(active.NextAction);

		AccountSessionStatus accessOnly = AccountSessionClassifier.Classify(new LauncherAccount { Type = "microsoft", AccessToken = "a", AccessTokenExpiresAt = Now.AddHours(1) }, Now);
		Assert.Equal("access_only", accessOnly.State);
		Assert.True(accessOnly.CanLaunchOnline);
		Assert.False(accessOnly.CanRefresh);
		Assert.True(accessOnly.CanRelogin);
	}

	[Fact]
	public async Task AccountsApi_ExposesSessionStatusForOfflineAccount_AndNoTokens()
	{
		string dir = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "pineglow-acct-session-" + Guid.NewGuid().ToString("N"));
		System.IO.Directory.CreateDirectory(dir);
		try
		{
			var offline = new LauncherAccount { Id = "acc-off", Type = "offline", UserName = "LocalPlayer" };
			var config = new AppConfig { GameDirectory = dir, SelectedAccountId = offline.Id, Accounts = new List<LauncherAccount> { offline } };
			await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(config);
			(int status, string body) = await h.SendAsync(HttpMethod.Get, "/api/accounts");
			Assert.Equal(200, status);
			using JsonDocument doc = JsonDocument.Parse(body);
			JsonElement acc = doc.RootElement.GetProperty("accounts")[0];
			JsonElement session = acc.GetProperty("session");
			Assert.Equal("offline_ready", session.GetProperty("state").GetString());
			Assert.Equal("离线可用", session.GetProperty("label").GetString());
			Assert.True(session.GetProperty("canLaunchOffline").GetBoolean());
			Assert.False(session.GetProperty("canLaunchOnline").GetBoolean());
			Assert.False(acc.TryGetProperty("accessToken", out _));
			Assert.False(acc.TryGetProperty("refreshToken", out _));
			Assert.DoesNotContain("TOPSECRET", body);
		}
		finally { try { System.IO.Directory.Delete(dir, true); } catch { } }
	}

	[Fact]
	public async Task RefreshMicrosoft_SuccessUpdatesSessionAndFailureOrTimeoutPreservesAccount()
	{
		var config = new AppConfig { GameDirectory = System.IO.Path.GetTempPath(), MicrosoftClientId = "cid-1" };
		var account = new LauncherAccount { Id = "ms-1", Type = "microsoft", UserName = "OldName", Uuid = "uuid-1", RefreshToken = "refresh-secret", ClientId = "cid-1", AccessTokenExpiresAt = Now.AddMinutes(-1) };
		config.Accounts.Add(account);
		AccountSessionRecoveryService.ExchangeForTest = (cid, rt, ct) =>
		{
			Assert.Equal("cid-1", cid);
			Assert.Equal("refresh-secret", rt);
			return Task.FromResult(new MinecraftAccount { UserName = "NewName", Uuid = "uuid-1", AccessToken = "new-access-secret", RefreshToken = "new-refresh-secret", AccessTokenExpiresAt = Now.AddHours(2) });
		};
		try
		{
			AccountSessionRefreshOutcome ok = await AccountSessionRecoveryService.RefreshMicrosoftAsync(config, account, Now);
			Assert.True(ok.Ok);
			Assert.Equal("refreshed", ok.Status);
			Assert.Equal("active", ok.Session.State);
			Assert.Equal("NewName", config.Accounts.Single(a => a.Id == "ms-1").UserName);
			Assert.DoesNotContain("new-access-secret", ok.Session.ToString());
			Assert.DoesNotContain("new-refresh-secret", ok.Session.Summary);

			AccountSessionRecoveryService.ExchangeForTest = (_, _, _) => throw new InvalidOperationException("invalid_grant");
			var failedAccount = new LauncherAccount { Id = "ms-2", Type = "microsoft", UserName = "KeepMe", RefreshToken = "r", ClientId = "cid-1", AccessTokenExpiresAt = Now.AddMinutes(-1) };
			config.Accounts.Add(failedAccount);
			AccountSessionRefreshOutcome failed = await AccountSessionRecoveryService.RefreshMicrosoftAsync(config, failedAccount, Now);
			Assert.False(failed.Ok);
			Assert.Equal("failed", failed.Status);
			Assert.Equal("ACCOUNT-REFRESH-FAILED", failed.ErrorCode);
			Assert.Equal("expired_refreshable", failed.Session.State);
			Assert.Contains("invalid_grant", failed.Message);
			Assert.Contains("账号与存档保持不变", failed.Message);
			Assert.Equal("KeepMe", config.Accounts.Single(a => a.Id == "ms-2").UserName);

			AccountSessionRecoveryService.RefreshTimeoutForTest = TimeSpan.FromMilliseconds(20);
			AccountSessionRecoveryService.ExchangeForTest = async (_, _, ct) => { await Task.Delay(500, ct); return new MinecraftAccount(); };
			AccountSessionRefreshOutcome timedOut = await AccountSessionRecoveryService.RefreshMicrosoftAsync(config, failedAccount, Now);
			Assert.False(timedOut.Ok);
			Assert.Equal("timeout", timedOut.Status);
			Assert.Equal("ACCOUNT-REFRESH-TIMEOUT", timedOut.ErrorCode);
			Assert.Equal("expired_refreshable", timedOut.Session.State);
			Assert.Equal(2, config.Accounts.Count);
		}
		finally { AccountSessionRecoveryService.ExchangeForTest = null; AccountSessionRecoveryService.RefreshTimeoutForTest = TimeSpan.FromSeconds(60); }
	}

	[Fact]
	public async Task RefreshSessionApi_RejectsOfflineOrMissingCredentialsWithoutRemovingAccount()
	{
		string dir = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "pineglow-acct-refresh-" + Guid.NewGuid().ToString("N"));
		System.IO.Directory.CreateDirectory(dir);
		try
		{
			var offline = new LauncherAccount { Id = "acc-off", Type = "offline", UserName = "LocalPlayer" };
			var microsoft = new LauncherAccount { Id = "acc-ms", Type = "microsoft", UserName = "MSPlayer" };
			var config = new AppConfig { GameDirectory = dir, SelectedAccountId = offline.Id, Accounts = new List<LauncherAccount> { offline, microsoft } };
			await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(config);
			(int stOff, string bodyOff) = await h.SendAsync(HttpMethod.Post, "/api/accounts/acc-off/refresh-session", new { });
			Assert.Equal(400, stOff);
			using (JsonDocument d = JsonDocument.Parse(bodyOff)) Assert.Equal("ACCOUNT-NOT-REFRESHABLE", d.RootElement.GetProperty("errorCode").GetString());
			(int stMs, string bodyMs) = await h.SendAsync(HttpMethod.Post, "/api/accounts/acc-ms/refresh-session", new { });
			Assert.Equal(400, stMs);
			using (JsonDocument d = JsonDocument.Parse(bodyMs))
			{
				Assert.Equal("ACCOUNT-REFRESH-UNAVAILABLE", d.RootElement.GetProperty("errorCode").GetString());
				Assert.Contains("保持不变", d.RootElement.GetProperty("message").GetString());
				Assert.Equal("needs_relogin", d.RootElement.GetProperty("session").GetProperty("state").GetString());
			}
			(int stMiss, string bodyMiss) = await h.SendAsync(HttpMethod.Post, "/api/accounts/no-such/refresh-session", new { });
			Assert.Equal(404, stMiss);
			using (JsonDocument d = JsonDocument.Parse(bodyMiss)) Assert.Equal("ACCOUNT-NOT-FOUND", d.RootElement.GetProperty("errorCode").GetString());
			Assert.False(bodyOff.Contains("accessToken", StringComparison.Ordinal) && bodyOff.Contains("\"accessToken\":", StringComparison.Ordinal));
		}
		finally { try { System.IO.Directory.Delete(dir, true); } catch { } }
	}

	[Fact]
	public async Task DeleteAccountApi_RemovesAccountButPreservesInstanceSaves()
	{
		string dir = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "pineglow-acct-delete-" + Guid.NewGuid().ToString("N"));
		System.IO.Directory.CreateDirectory(System.IO.Path.Combine(dir, "saves", "world"));
		byte[] saveBytes = { 1, 2, 3, 4, 5, 6, 7 };
		System.IO.File.WriteAllBytes(System.IO.Path.Combine(dir, "saves", "world", "level.dat"), saveBytes);
		try
		{
			var keep = new LauncherAccount { Id = "acc-keep", Type = "offline", UserName = "KeepPlayer" };
			var drop = new LauncherAccount { Id = "acc-drop", Type = "microsoft", UserName = "DropPlayer", Uuid = "uuid-drop" };
			var instance = new GameInstance { Id = "inst-save", Name = "保留实例", GameDirectory = dir, MinecraftVersion = "1.20.4" };
			var config = new AppConfig { GameDirectory = dir, SelectedAccountId = drop.Id, SelectedInstanceId = instance.Id, Accounts = new List<LauncherAccount> { keep, drop }, Instances = new List<GameInstance> { instance } };
			await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(config);
			(int status, string body) = await h.SendAsync(HttpMethod.Delete, "/api/accounts/acc-drop");
			Assert.Equal(200, status);
			using (JsonDocument doc = JsonDocument.Parse(body))
			{
				Assert.True(doc.RootElement.GetProperty("ok").GetBoolean());
				Assert.Equal("acc-keep", doc.RootElement.GetProperty("selectedAccountId").GetString());
				Assert.Equal(1, doc.RootElement.GetProperty("accounts").GetArrayLength());
				Assert.Equal("acc-keep", doc.RootElement.GetProperty("accounts")[0].GetProperty("id").GetString());
				Assert.False(doc.RootElement.GetProperty("accounts")[0].TryGetProperty("refreshToken", out _));
			}
			Assert.Equal(saveBytes, System.IO.File.ReadAllBytes(System.IO.Path.Combine(dir, "saves", "world", "level.dat")));
			(int stState, string stateBody) = await h.SendAsync(HttpMethod.Get, "/api/state");
			Assert.Equal(200, stState);
			using (JsonDocument st = JsonDocument.Parse(stateBody))
			{
				Assert.Contains("inst-save", stateBody);
				Assert.Equal(1, st.RootElement.GetProperty("instances").GetArrayLength());
			}
		}
		finally { try { System.IO.Directory.Delete(dir, true); } catch { } }
	}

	[Fact]
	public async Task InstanceExports_OmitCredentialFilesAndContainNoTokenOrEmail()
	{
		string dir = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "pineglow-export-audit-" + Guid.NewGuid().ToString("N"));
		System.IO.Directory.CreateDirectory(System.IO.Path.Combine(dir, "saves", "world"));
		System.IO.Directory.CreateDirectory(System.IO.Path.Combine(dir, "config"));
		System.IO.Directory.CreateDirectory(System.IO.Path.Combine(dir, "mods"));
		System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "saves", "world", "level.dat"), "SAVE-DATA");
		System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "config", "keep.txt"), "hello-config");
		string secret = "{\"email\":\"player@example.com\",\"accessToken\":\"SECRET-TOKEN-XYZ\",\"refreshToken\":\"SECRET-REFRESH-ABC\"}";
		foreach (string rel in new[] { "accounts.json", "config/accounts.json", "config/tokens.json", "config/authlib-injector.json", "config/credentials.json", "config/private.key", "mods/token.token" })
			System.IO.File.WriteAllText(System.IO.Path.Combine(dir, rel.Replace('/', System.IO.Path.DirectorySeparatorChar)), secret);
		try
		{
			var instance = new GameInstance { Id = "exp-1", Name = "导出审计", GameDirectory = dir, MinecraftVersion = "1.20.4" };
			var svc = new InstancePackService(new HttpClient(), dir, _ => { });
			string mcm = System.IO.Path.Combine(dir, "out.mcm");
			await svc.ExportInstanceAsync(instance, mcm);
			using (ZipArchive zip = ZipFile.OpenRead(mcm))
			{
				var names = zip.Entries.Select(e => e.FullName).ToList();
				Assert.Contains("instance.json", names);
				Assert.Contains("config/keep.txt", names);
				Assert.Contains("saves/world/level.dat", names);
				Assert.DoesNotContain(names, n => InstancePackService.IsSensitiveExportFile(n));
				foreach (ZipArchiveEntry e in zip.Entries)
				{
					using var reader = new System.IO.StreamReader(e.Open(), System.Text.Encoding.UTF8);
					string text = reader.ReadToEnd();
					Assert.DoesNotContain("SECRET-TOKEN-XYZ", text);
					Assert.DoesNotContain("player@example.com", text);
				}
			}
			string mrpack = System.IO.Path.Combine(dir, "out.mrpack");
			await svc.ExportModrinthPackAsync(instance, mrpack);
			using (ZipArchive zip = ZipFile.OpenRead(mrpack))
			{
				var names = zip.Entries.Select(e => e.FullName).ToList();
				Assert.Contains("overrides/config/keep.txt", names);
				Assert.Contains("overrides/saves/world/level.dat", names);
				Assert.DoesNotContain(names, n => InstancePackService.IsSensitiveExportFile(n));
				foreach (ZipArchiveEntry e in zip.Entries)
				{
					using var reader = new System.IO.StreamReader(e.Open(), System.Text.Encoding.UTF8);
					string text = reader.ReadToEnd();
					Assert.DoesNotContain("SECRET-TOKEN-XYZ", text);
					Assert.DoesNotContain("player@example.com", text);
				}
			}
			Assert.True(InstancePackService.IsSensitiveExportFile("config/Accounts.JSON"));
			Assert.False(InstancePackService.IsSensitiveExportFile("config/keep.txt"));
		}
		finally { try { System.IO.Directory.Delete(dir, true); } catch { } }
	}
}
