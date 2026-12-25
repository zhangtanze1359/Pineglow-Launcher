using System;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

public sealed record AccountSessionStatus(
	string State,
	string Label,
	string Summary,
	bool CanLaunchOnline,
	bool CanLaunchOffline,
	bool CanRefresh,
	bool CanRelogin,
	DateTimeOffset? ExpiresAt,
	string? NextAction);

/// <summary>
/// W3-2 R9 第一阶段：账号会话状态分类（纯函数，不读取/不输出令牌、邮箱等机密）。
/// 显式区分：离线可用、微软会话有效/即将过期/已过期可刷新/仅可刷新/需重登、第三方可用/信息不完整。
/// </summary>
public static class AccountSessionClassifier
{
	public static readonly TimeSpan ExpiringWindow = TimeSpan.FromMinutes(10);

	public static AccountSessionStatus Classify(LauncherAccount? account, DateTimeOffset now)
	{
		if (account == null)
			return new("unknown", "未知账号", "没有可分类的账号记录。", false, false, false, false, null, null);
		if (account.IsMicrosoft)
		{
			bool hasRefresh = !string.IsNullOrWhiteSpace(account.RefreshToken);
			bool hasAccess = !string.IsNullOrWhiteSpace(account.AccessToken);
			DateTimeOffset exp = account.AccessTokenExpiresAt;
			bool hasExpiry = exp != DateTimeOffset.MinValue && exp != default;
			if (!hasRefresh)
			{
				if (!hasAccess || !hasExpiry || exp <= now)
					return new("needs_relogin", "需重新登录", "没有可用的刷新凭据；请重新登录微软账号（不会删除存档与其他账号）。", false, false, false, true, hasExpiry ? exp : null, "重新登录");
				// 仅有未过期访问令牌：可暂时在线，但无法在过期后续期。
				if (exp - now <= ExpiringWindow)
					return new("access_expiring_relogin", "会话即将过期 · 需准备重登", "仅剩短期访问令牌且没有刷新凭据；过期后需要重新登录。", true, false, false, true, exp, "尽快重新登录");
				return new("access_only", "会话有效（无刷新凭据）", "当前访问令牌未过期，但缺少刷新凭据；过期后需要重新登录。", true, false, false, true, exp, null);
			}
			if (!hasExpiry)
				return new("refreshable", "可刷新会话", "已保存刷新凭据；启动前可刷新会话，无需删除缓存文件。", false, false, true, true, null, "刷新会话");
			if (exp <= now)
				return new("expired_refreshable", "会话已过期 · 可刷新", "访问令牌已过期，但刷新凭据仍在；可一键刷新会话或重新登录。", false, true, true, true, exp, "刷新会话");
			if (exp - now <= ExpiringWindow)
				return new("expiring", "会话即将过期", "访问令牌即将过期，可提前刷新会话。", true, true, true, true, exp, "刷新会话");
			return new("active", "会话有效", "访问令牌未过期，刷新凭据已保存。", true, true, true, true, exp, null);
		}
		if (account.IsThirdParty)
		{
			bool incomplete = string.IsNullOrWhiteSpace(account.UserName) || string.IsNullOrWhiteSpace(account.Uuid)
				|| string.IsNullOrWhiteSpace(account.AccessToken) || string.IsNullOrWhiteSpace(account.AuthServerUrl);
			if (incomplete)
				return new("third_party_incomplete", "第三方登录信息不完整", "第三方认证服务器、用户名、UUID 或会话令牌缺失；请重新登录该外置登录账号。", false, false, false, true, null, "重新登录");
			return new("third_party_ready", "第三方会话可用", "外置登录会话信息完整；令牌生命周期由对应认证服务器管理。", true, true, false, true, null, null);
		}
		return new("offline_ready", "离线可用", "离线账号无需令牌，仅用于本地单人/离线服务器，不代表已登录微软服务。", false, true, false, true, null, null);
	}
}
