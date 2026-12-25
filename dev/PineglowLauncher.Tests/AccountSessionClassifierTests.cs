using System;
using System.Collections.Generic;
using System.Net.Http;
using System.Text.Json;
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
}
