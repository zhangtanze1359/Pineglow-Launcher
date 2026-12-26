using System.Linq;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// <c>/api/state</c> 的 config 投影（自 LocalApiService.Instances.cs 拆出，2026-12-27）。
///
/// 为什么不直接下发 <see cref="AppConfig"/>：里面躺着 CurseForge Key、代理密码、AI Key
/// 这类只应存在于本机的值。这里逐字段白名单，密钥一律只给「已配置」布尔或来源，
/// 前端拿不到明文（`SecretHygieneTests` / `feature-state-regression` 都钉这一点）。
/// </summary>
public static partial class LocalApiService
{
	/// <summary>安全外露的 config 视图；新增字段必须确认「不含密钥明文」。</summary>
	internal static object BuildStateConfig(AppConfig config)
	{
		// S9 + 2026-12-27：CurseForge 的口径是「实际可用」——配置、环境变量、构建期内置任一命中都算；
		// 同时给出来源（config/environment/build/none），界面才能区分「内置好了」和「要你自己填」。
		string curseForgeKeySource = ModContentService.CurseForgeKeySource(config.CurseForgeApiKey);
		return new
		{
			schemaVersion = config.SchemaVersion,
			config.GameDirectory,
			config.JavaPath,
			config.PlayerName,
			config.MaxMemoryMb,
			config.UseAutoMemory,
			config.WindowWidth,
			config.WindowHeight,
			config.ServerHost,
			config.ServerPort,
			config.UseMirror,
			downloadSource = MirrorHelper.Normalize(config.DownloadSource),
			config.ProxyEnabled,
			config.ProxyHost,
			config.ProxyPort,
			config.ProxyUsername,
			proxyPasswordConfigured = !string.IsNullOrEmpty(config.ProxyPassword),
			config.MinimizeOnLaunch,
			config.AutoCloseOnExit,
			// R2-02：新闻图片 fake-ip 兼容开关（默认 false，fail closed）
			config.NewsFakeIpCompat,
			config.TranslationEnabled,
			appearance = AppearanceConfig.ToApiState(config.Appearance),
			translationProvider = string.IsNullOrWhiteSpace(config.TranslationProvider) ? "glossary" : config.TranslationProvider,
			config.TranslationAppId,
			translationApiKeyConfigured = TranslationService.IsApiKeyConfigured(),
			config.SelectedVersion,
			curseForgeApiKeySource = curseForgeKeySource,
			curseForgeApiKeyConfigured = curseForgeKeySource != "none",
			config.SelectedInstanceId,
			config.SelectedAccountId,
			config.AccountMode,
			config.AiDiagnosisEnabled,
			selectedAiProviderId = config.SelectedAiProviderId,
			aiProviders = config.AiProviders.Select(p => new
			{
				p.Id,
				p.Name,
				p.BaseUrl,
				p.Model,
				keyConfigured = !string.IsNullOrEmpty(p.ApiKey)
			})
		};
	}
}
