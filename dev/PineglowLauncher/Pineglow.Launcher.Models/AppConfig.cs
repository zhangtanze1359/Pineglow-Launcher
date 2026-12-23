using System;
using System.Collections.Generic;
using System.Text.Json.Serialization;

namespace Pineglow.Launcher.Models;

public sealed class AppConfig
{
	public string GameDirectory { get; set; } = string.Empty;

	public string JavaPath { get; set; } = string.Empty;

	public List<GameInstance> Instances { get; set; } = new List<GameInstance>();

	public string SelectedInstanceId { get; set; } = string.Empty;

	public List<JavaInstallation> JavaInstallations { get; set; } = new List<JavaInstallation>();

	public List<LauncherAccount> Accounts { get; set; } = new List<LauncherAccount>();

	public string SelectedAccountId { get; set; } = string.Empty;

	public string PlayerName { get; set; } = "Player";

	public string SelectedVersion { get; set; } = string.Empty;

	public int MaxMemoryMb { get; set; } = 4096;

	public bool UseAutoMemory { get; set; }

	public int WindowWidth { get; set; } = 1280;

	public int WindowHeight { get; set; } = 720;

	public string ServerHost { get; set; } = string.Empty;

	public string ServerPort { get; set; } = "25565";

	public List<FavoriteServer> FavoriteServers { get; set; } = new List<FavoriteServer>();

	public List<VersionDownloadQueueItem> DownloadQueue { get; set; } = new List<VersionDownloadQueueItem>();

	public List<ResumableTaskItem> ResumableTasks { get; set; } = new List<ResumableTaskItem>();

	public string AccountMode { get; set; } = "offline";

	public string MicrosoftClientId { get; set; } = string.Empty;

	[JsonIgnore]
	public string MicrosoftRefreshToken { get; set; } = string.Empty;

	[JsonIgnore]
	public string MicrosoftAccessToken { get; set; } = string.Empty;

	public DateTimeOffset MicrosoftAccessTokenExpiresAt { get; set; } = DateTimeOffset.MinValue;

	public string MicrosoftUserName { get; set; } = string.Empty;

	public string MicrosoftUuid { get; set; } = string.Empty;

	public string MicrosoftXuid { get; set; } = string.Empty;

	[JsonIgnore]
	public string CurseForgeApiKey { get; set; } = string.Empty;

	/// <summary>
	/// 仅运行期标志：<c>ConfigStore.LoadAsync</c> 尝试把旧 JSON 里的明文凭据转存到 SecretStore
	/// 但失败时置位。此时主配置里仍保留着旧字段；任何“整包重写 config.json”的迁移都必须跳过，
	/// 否则会把尚未转存的凭据从主配置抹掉（只剩 .bak，且后端恢复后无法自动重试）。
	/// </summary>
	[JsonIgnore]
	internal bool SecretMigrationPending { get; set; }

	/// <summary>AI 诊断提供商列表（多提供商预设，Key 经 SecretStore 持久化）。</summary>
	public List<AiProviderProfile> AiProviders { get; set; } = new List<AiProviderProfile>();

	/// <summary>当前选中的 AI 提供商 Id（对应 AiProviders 中一项）。</summary>
	public string SelectedAiProviderId { get; set; } = string.Empty;

	/// <summary>主题工作室 profile 列表（T-60）。默认空列表；
	/// 旧配置没有此字段时反序列化得空列表，零迁移。</summary>
	public List<ThemeProfile> ThemeProfiles { get; set; } = new List<ThemeProfile>();

	/// <summary>当前选中主题 id；"" = 内置默认主题（当前 4 层 CSS 原样）。</summary>
	public string SelectedThemeProfileId { get; set; } = string.Empty;

	/// <summary>T-88：存档备份轮换——最多保留最近多少份（默认 10）。</summary>
	public int BackupRetentionCount { get; set; } = 10;

	/// <summary>T-88：存档备份轮换——总容量上限字节数（默认 50 GB）。</summary>
	public long BackupRetentionMaxBytes { get; set; } = 50L * 1024 * 1024 * 1024;

	/// <summary>
	/// v1.6.5：单个整合包的上传总上限（字节）。默认 4 GiB。
	/// 旧配置没有此字段时反序列化得默认值（零迁移）；越界值由 <c>LocalApiService</c>
	/// 夹到 1 MiB–16 GiB，不因一份坏配置把导入永久关闭。
	/// </summary>
	public long ImportMaxBytes { get; set; } = 4L * 1024 * 1024 * 1024;

	/// <summary>AI 诊断功能开关</summary>
	public bool AiDiagnosisEnabled { get; set; }

	/// <summary>
	/// MR08：诊断时是否保留**脱敏后**的证据摘录。
	/// 默认 false —— 历史只保存脱敏摘要，不落原始日志正文；开启后导出才带证据摘录。
	/// </summary>
	public bool DiagnosticKeepEvidence { get; set; }

	public bool UseMirror { get; set; }

	/// <summary>下载源：official / bmclapi（v1.0.4 起 mcbbs 已下线，旧值由 MirrorHelper.Normalize 迁移）</summary>
	public string DownloadSource { get; set; } = "official";

	/// <summary>
	/// 用户是否在设置里手动选过下载源。人工选择后置位，保证配置读入时不被迁移逻辑改写。
	/// </summary>
	public bool DownloadSourceUserSelected { get; set; }

	/// <summary>
	/// 历史字段：旧版「首次自动测速」完成标记。v1.0.11 起自动换源已停用，不再置位；
	/// 保留仅为兼容旧配置（含该字段的 config.json 仍可正常读入）。
	/// </summary>
	public bool DownloadSourceAutoSelected { get; set; }

	/// <summary>自更新 manifest 地址；留空表示不检查更新。</summary>
	public string UpdateUrl { get; set; } = string.Empty;

	/// <summary>HTTP 代理开关</summary>
	public bool ProxyEnabled { get; set; }

	/// <summary>HTTP 代理地址</summary>
	public string ProxyHost { get; set; } = string.Empty;

	/// <summary>HTTP 代理端口</summary>
	public int ProxyPort { get; set; }

	/// <summary>HTTP 代理用户名（可选）</summary>
	public string ProxyUsername { get; set; } = string.Empty;

	/// <summary>HTTP 代理密码（可选）</summary>
	[JsonIgnore]
	public string ProxyPassword { get; set; } = string.Empty;

	/// <summary>游戏启动后自动最小化启动器（Issue #7 P0-#1：默认 true，避免启动器挡住游戏窗口；用户可关闭）</summary>
	public bool MinimizeOnLaunch { get; set; } = true;

	/// <summary>游戏退出后自动关闭启动器</summary>
	public bool AutoCloseOnExit { get; set; }

	/// <summary>
	/// R2-02：是否启用"Clash 类 TUN/fake-ip 新闻图片兼容"。
	/// 默认 false（fail closed）；仅在用户显式开启后，才允许 NewsImageProxyService 选择 198.18/15 fake-ip 地址。
	/// 序列化/反序列化与 PatchConfig 必须保留精确布尔语义；缺字段、字符串或数字均视为缺省。
	/// </summary>
	[JsonPropertyName("newsFakeIpCompat")]
	public bool NewsFakeIpCompat { get; set; }

	/// <summary>v1.6.2：模组搜索本地化开关（默认 true；未配置在线密钥时自动仅用离线词典）。</summary>
	public bool TranslationEnabled { get; set; } = true;

	/// <summary>v1.6.2：翻译服务商（"glossary"=仅离线词典，"baidu"=百度翻译 OPEN API）。</summary>
	public string TranslationProvider { get; set; } = "glossary";

	/// <summary>v1.6.2：百度翻译 OPEN API AppID（非敏感标识；SecretKey 单独存 SecretStore，不落 config.json）。</summary>
	public string TranslationAppId { get; set; } = string.Empty;
}
