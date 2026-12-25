using System;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

public sealed record AccountSessionRefreshOutcome(
	bool Ok,
	string Status,
	string? ErrorCode,
	string Message,
	AccountSessionStatus Session,
	LauncherAccount? Account);

/// <summary>
/// W3-2 第二阶段：微软账号一键刷新会话。成功时用既有 MicrosoftAuthService 刷新并更新账号与凭据；
/// 失败只返回原因与仍需重登的会话状态，不删除账号/存档/缓存文件，也不伪造在线身份。
/// </summary>
public static class AccountSessionRecoveryService
{
	internal static Func<string, string, CancellationToken, Task<MinecraftAccount>>? ExchangeForTest;
	internal static TimeSpan RefreshTimeoutForTest = TimeSpan.FromSeconds(60);

	public static async Task<AccountSessionRefreshOutcome> RefreshMicrosoftAsync(AppConfig config, LauncherAccount account, DateTimeOffset now, CancellationToken ct = default, Func<string, string, CancellationToken, Task<MinecraftAccount>>? exchange = null)
	{
		if (config == null) throw new ArgumentNullException(nameof(config));
		if (account == null) throw new ArgumentNullException(nameof(account));
		if (!account.IsMicrosoft)
		{
			AccountSessionStatus s0 = AccountSessionClassifier.Classify(account, now);
			string msg = account.IsThirdParty ? "第三方账号会话由对应认证服务器管理，请重新登录。" : "离线账号没有可刷新的会话。";
			return new AccountSessionRefreshOutcome(false, "not_refreshable", "ACCOUNT-NOT-REFRESHABLE", msg, s0, account);
		}
		string refresh = account.RefreshToken;
		if (string.IsNullOrWhiteSpace(refresh)) refresh = SecretStore.Load(SecretStore.AccountToken(account.Id));
		if (string.IsNullOrWhiteSpace(refresh)) refresh = SecretStore.Load(SecretStore.MicrosoftAccountToken(account.Id));
		string clientId = !string.IsNullOrWhiteSpace(account.ClientId) ? account.ClientId : config.MicrosoftClientId;
		if (string.IsNullOrWhiteSpace(refresh) || string.IsNullOrWhiteSpace(clientId))
		{
			AccountSessionStatus s1 = AccountSessionClassifier.Classify(account, now);
			return new AccountSessionRefreshOutcome(false, "unavailable", "ACCOUNT-REFRESH-UNAVAILABLE", "缺少微软刷新凭据或客户端 ID，请重新登录；账号与存档保持不变。", s1, account);
		}
		try
		{
			using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
			timeout.CancelAfter(RefreshTimeoutForTest);
			Func<string, string, CancellationToken, Task<MinecraftAccount>> run = exchange ?? ExchangeForTest
				?? throw new InvalidOperationException("未提供证书/网络刷新执行器");
			MinecraftAccount refreshed = await run(clientId, refresh, timeout.Token).ConfigureAwait(false);
			LauncherAccount updated = AccountService.UpsertMicrosoft(config, refreshed, clientId);
			AccountService.Select(config, updated.Id);
			AccountSessionStatus s2 = AccountSessionClassifier.Classify(updated, now);
			return new AccountSessionRefreshOutcome(true, "refreshed", null, "会话已刷新；账号与存档保持不变。", s2, updated);
		}
		catch (OperationCanceledException) when (!ct.IsCancellationRequested)
		{
			AccountSessionStatus s3 = AccountSessionClassifier.Classify(account, now);
			return new AccountSessionRefreshOutcome(false, "timeout", "ACCOUNT-REFRESH-TIMEOUT", "刷新会话超时，请检查网络后重试或重新登录；账号与存档保持不变。", s3, account);
		}
		catch (Exception ex) when (ex is not OperationCanceledException)
		{
			AccountSessionStatus s4 = AccountSessionClassifier.Classify(account, now);
			return new AccountSessionRefreshOutcome(false, "failed", "ACCOUNT-REFRESH-FAILED", "刷新会话失败：" + ex.Message + "；账号与存档保持不变，可重试或重新登录。", s4, account);
		}
	}
}
