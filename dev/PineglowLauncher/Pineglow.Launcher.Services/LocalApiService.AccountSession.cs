using System;
using System.Linq;
using System.Net;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

public static partial class LocalApiService
{
	private static async Task HandleRefreshAccountSessionAsync(HttpListenerResponse response, string accountId)
	{
		AppConfig config = LoadConfig();
		LauncherAccount? account = config.Accounts.FirstOrDefault(a => a.Id == accountId);
		if (account == null)
		{
			await WriteJsonAsync(response, 404, new { ok = false, errorCode = "ACCOUNT-NOT-FOUND", message = "账号不存在：" + accountId });
			return;
		}
		AccountSessionRefreshOutcome outcome = await AccountSessionRecoveryService.RefreshMicrosoftAsync(
			config, account, DateTimeOffset.UtcNow, default,
			(cid, token, ct) => new MicrosoftAuthService(Outbound.Api).LoginWithRefreshTokenAsync(cid, token, ct)).ConfigureAwait(false);
		if (outcome.Ok)
		{
			SaveConfig(config);
			await WriteJsonAsync(response, 200, new { ok = true, status = outcome.Status, message = outcome.Message, account = BuildAccountSummary(outcome.Account!), session = outcome.Session });
			return;
		}
		int status = outcome.Status switch
		{
			"not_refreshable" or "unavailable" => 400,
			"timeout" => 504,
			_ => 502
		};
		await WriteJsonAsync(response, status, new { ok = false, status = outcome.Status, errorCode = outcome.ErrorCode, message = outcome.Message, session = outcome.Session });
	}
}
