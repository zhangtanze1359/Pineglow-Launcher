using System;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

public static class ConfigStore
{
	/// <summary>
	/// 内置默认自更新源：Gitee 仓库固定 update.json（每次发版由 CI 更新该文件）。
	/// 用户 config 未显式配置 updateUrl 时使用。
	/// </summary>
	public const string DefaultUpdateUrl = "https://gitee.com/ztz1359/pineglow-launcher/raw/master/update.json";

	/// <summary>
	/// 内置备用清单源（R03）。默认主源是 Gitee 仓库里的固定 update.json，本轮独立复核时它返回 404；
	/// 旧实现只认这一个地址，清单取不到就直接报错——而资产级的 fallbackUrl 救不了这一层，
	/// 因为 fallbackUrl 只有在**已经拿到清单**之后才有意义。
	///
	/// 备用源刻意选 GitHub Release 的固定 asset 直链：
	/// <c>/releases/latest/download/manifest.json</c> 由 release.yml 每次发版上传，
	/// 地址不随 tag 变化，也不需要额外维护仓库文件。
	/// </summary>
	public static readonly string[] DefaultUpdateMirrorUrls = new string[]
	{
		"https://github.com/zhangtanze1359/Pineglow-Launcher/releases/latest/download/manifest.json"
	};

	private static readonly JsonSerializerOptions Options = new JsonSerializerOptions
	{
		WriteIndented = true,
		PropertyNameCaseInsensitive = true
	};

	// 进程内串行写入 + 原子替换，同时保护首次加载时生成的身份。
	private static readonly object ConfigGate = new object();
	private const int MaxWriteAttempts = 3;

	/// <summary>
	/// 测试缝（缺口登记表 A15）：把 config.json 的路径重定向到临时目录。
	///
	/// 存在的理由：本类的读/写都走 <see cref="PlatformPaths.GetConfigPath"/>，而那条路径由
	/// 「可执行文件旁的 <c>portable.flag</c>」这个**全局**开关决定 —— 在测试进程里动它会波及并行用例。
	/// 有了这个缝，就可以对**真实的 <see cref="LoadAsync"/> 归一化逻辑**做验证（例如"旧配置不被重置"），
	/// 而完全不碰真实 <c>%APPDATA%</c>。
	///
	/// **只重定向 config.json 本身**：<see cref="SaveAsync"/> 还会写 <c>SecretStore</c>（真实凭据存储），
	/// 因此**不要**在测试里调用 <see cref="SaveAsync"/>（见 ConfigPreservationTests 的说明）。
	/// 生产路径上恒为 <c>null</c>。
	/// </summary>
	internal static string? ConfigPathOverrideForTest { get; set; }

	private static string ResolveConfigPath() =>
		string.IsNullOrWhiteSpace(ConfigPathOverrideForTest) ? PlatformPaths.GetConfigPath() : ConfigPathOverrideForTest!;

	public static async Task<AppConfig> LoadAsync()
	{
		string configPath = ResolveConfigPath();
		lock (ConfigGate)
		{
			if (!File.Exists(configPath))
			{
				AppConfig obj = new AppConfig
				{
					GameDirectory = PlatformPaths.GetDefaultMinecraftDirectory(),
					UseAutoMemory = true,
					UpdateUrl = DefaultUpdateUrl
				};
				InstanceService.EnsureDefaultInstance(obj);
				AccountService.EnsureAccounts(obj);
				// Persist generated identities without running credential migration/deletion.
				WriteConfigFile(configPath, obj);
				return obj;
			}
		}
		try
		{
			string json = await File.ReadAllTextAsync(configPath);
			AppConfig config = JsonSerializer.Deserialize<AppConfig>(json, Options);
			if (config == null)
			{
				config = new AppConfig
				{
					GameDirectory = PlatformPaths.GetDefaultMinecraftDirectory()
				};
			}
			using JsonDocument legacyDocument = JsonDocument.Parse(json);
			// C-1：配置 schemaVersion —— 缺失/旧版升级到当前版本并写回；未来版本保留原值，绝不降级覆盖。
			int rawSchemaVersion = ReadSchemaVersion(legacyDocument.RootElement);
			bool schemaIsFuture = rawSchemaVersion > AppConfig.CurrentSchemaVersion;
			bool schemaMigrated = !schemaIsFuture && rawSchemaVersion < AppConfig.CurrentSchemaVersion;
			config.SchemaVersion = schemaIsFuture ? rawSchemaVersion : AppConfig.CurrentSchemaVersion;
			string text = ReadLegacySecret(legacyDocument.RootElement, "MicrosoftRefreshToken");
			string text2 = ReadLegacySecret(legacyDocument.RootElement, "CurseForgeApiKey");
			try
			{
				config.MicrosoftRefreshToken = SecretStore.Load("MicrosoftRefreshToken");
				config.CurseForgeApiKey = SecretStore.Load("CurseForgeApiKey");
				config.ProxyPassword = SecretStore.Load(SecretStore.ProxyPassword);
				foreach (AiProviderProfile aiProvider in config.AiProviders)
				{
					aiProvider.ApiKey = SecretStore.Load(AiKey(aiProvider.Id));
				}
			}
			catch
			{
				config.MicrosoftRefreshToken = string.Empty;
				config.CurseForgeApiKey = string.Empty;
				foreach (AiProviderProfile aiProvider2 in config.AiProviders)
				{
					aiProvider2.ApiKey = string.Empty;
				}
			}
			// 一次性迁移：旧单套 AI 配置（AiProviderUrl/AiModel + SecretStore "AiApiKey"）→ 默认 profile
			bool flag = false;
			// 只有“旧 JSON 明文凭据尚未转存”才需要保护主配置；账户补全等无关迁移不应阻止下载源落盘。
			bool legacySecretMigration = false;
			if (config.AiProviders.Count == 0)
			{
				string legacyAiUrl = ReadLegacySecret(legacyDocument.RootElement, "AiProviderUrl");
				if (!string.IsNullOrWhiteSpace(legacyAiUrl))
				{
					string legacyAiModel = ReadLegacySecret(legacyDocument.RootElement, "AiModel");
					AiProviderProfile migrated = new AiProviderProfile
					{
						Id = Guid.NewGuid().ToString("N"),
						Name = "DeepSeek",
						BaseUrl = legacyAiUrl,
						Model = string.IsNullOrWhiteSpace(legacyAiModel) ? "deepseek-chat" : legacyAiModel,
						ApiKey = SecretStore.Load("AiApiKey")
					};
					config.AiProviders.Add(migrated);
					config.SelectedAiProviderId = migrated.Id;
					flag = true;
					legacySecretMigration = true;
				}
			}
			if (string.IsNullOrWhiteSpace(config.MicrosoftRefreshToken) && !string.IsNullOrWhiteSpace(text))
			{
				config.MicrosoftRefreshToken = text;
				flag = true;
				legacySecretMigration = true;
			}
			if (string.IsNullOrWhiteSpace(config.CurseForgeApiKey) && !string.IsNullOrWhiteSpace(text2))
			{
				config.CurseForgeApiKey = text2;
				flag = true;
				legacySecretMigration = true;
			}
			config.MicrosoftAccessToken = string.Empty;
			config.MicrosoftAccessTokenExpiresAt = DateTimeOffset.MinValue;
			bool flag2 = AccountService.EnsureAccounts(config, config.MicrosoftRefreshToken);
			try
			{
				foreach (LauncherAccount item in config.Accounts.Where((LauncherAccount account) => account.IsMicrosoft || account.IsThirdParty))
				{
					string text3 = SecretStore.Load(SecretStore.AccountToken(item.Id));
					if (item.IsMicrosoft && string.IsNullOrWhiteSpace(text3))
					{
						text3 = SecretStore.Load(SecretStore.MicrosoftAccountToken(item.Id));
						if (!string.IsNullOrWhiteSpace(text3))
						{
							flag = true;
						}
					}
					if (item.IsMicrosoft)
					{
						if (!string.IsNullOrWhiteSpace(text3))
						{
							item.RefreshToken = text3;
						}
						item.AccessToken = string.Empty;
						item.AccessTokenExpiresAt = DateTimeOffset.MinValue;
					}
					else if (item.IsThirdParty)
					{
						item.AccessToken = text3;
					}
				}
			}
			catch
			{
				foreach (LauncherAccount item2 in config.Accounts.Where((LauncherAccount account) => account.IsMicrosoft || account.IsThirdParty))
				{
					item2.AccessToken = string.Empty;
					item2.AccessTokenExpiresAt = DateTimeOffset.MinValue;
				}
			}
			AccountService.ApplySelectedToLegacy(config);
			flag = flag || flag2;
			if (string.IsNullOrWhiteSpace(config.GameDirectory))
			{
				config.GameDirectory = PlatformPaths.GetDefaultMinecraftDirectory();
			}
			bool needsDefaultInstance = config.Instances.Count == 0;
			bool schemaAuditWritten = false;
			InstanceService.EnsureDefaultInstance(config);
			if (string.IsNullOrWhiteSpace(config.UpdateUrl))
			{
				config.UpdateUrl = DefaultUpdateUrl;
			}
			if (flag)
			{
				try
				{
					await SaveAsync(config);
					schemaAuditWritten = true;
				}
				catch
				{
					// 只有确有旧 JSON 明文凭据待转存时才保护主配置；
					// 账户补全等无关保存失败不应阻止下载源迁移落盘。
					if (legacySecretMigration)
					{
						config.SecretMigrationPending = true;
					}
				}
			}
			else if (needsDefaultInstance || schemaMigrated)
			{
				lock (ConfigGate)
				{
					WriteConfigFile(configPath, config);
					schemaAuditWritten = true;
				}
			}
			if (schemaMigrated && schemaAuditWritten)
			{
				AppendSchemaAudit(configPath, rawSchemaVersion, config.SchemaVersion, "migrated");
			}
			return config;
		}
		catch
		{
			AppConfig obj6 = new AppConfig
			{
				GameDirectory = PlatformPaths.GetDefaultMinecraftDirectory(),
				UseAutoMemory = true,
				UpdateUrl = DefaultUpdateUrl
			};
			InstanceService.EnsureDefaultInstance(obj6);
			AccountService.EnsureAccounts(obj6);
			// config.json 损坏时，恢复出的默认实例有随机 Id。若不落盘，每次 LoadAsync
			// 都会生成新 Id——首页拿到 A、写入接口拿到 B，表现为"默认实例跨接口不一致"。
			// 落盘一次，让所有端点从此读同一个稳定 Id（写入失败也不掩盖原始损坏错误）。
			try
			{
				lock (ConfigGate)
				{
					WriteConfigFile(configPath, obj6);
				}
			}
			catch
			{
			}
			return obj6;
		}
	}

		public static async Task SaveAsync(AppConfig config)
	{
		lock (ConfigGate)
		{
			SaveCore(config);
		}
		await Task.CompletedTask;
	}

	/// <summary>
	/// 只写 config.json，**不调用 SecretStore**。旧配置迁移这类"读路径顺带写回"必须走这里：
	/// <see cref="LoadAsync"/> 在任一凭据读取失败时会清空内存中的凭据；若随后走
	/// <see cref="SaveAsync"/>，<see cref="SaveCore"/> 会把空值写回 SecretStore（空值即删除），
	/// 误删与本次迁移无关的凭据。
	/// </summary>
	internal static Task SaveConfigOnlyAsync(AppConfig config)
	{
		lock (ConfigGate)
		{
			EnsureSchemaWritable(config);
			// 旧凭据尚未转存成功时，整包重写会把 [JsonIgnore] 的旧字段丢掉；
			// 跳过本次写回，等凭据后端恢复后由下一次 LoadAsync 完成转存，再持久化下载源。
			if (!config.SecretMigrationPending)
			{
				AccountService.ApplySelectedToLegacy(config);
				WriteConfigFile(ResolveConfigPath(), config);
			}
		}
		return Task.CompletedTask;
	}

	private static void SaveCore(AppConfig config)
	{
		EnsureSchemaWritable(config);
		AccountService.ApplySelectedToLegacy(config);
		foreach (LauncherAccount item in config.Accounts.Where((LauncherAccount account) => account.IsMicrosoft || account.IsThirdParty))
		{
			string value = (item.IsMicrosoft ? item.RefreshToken : item.AccessToken);
			SecretStore.Save(SecretStore.AccountToken(item.Id), value);
			SecretStore.Save(SecretStore.MicrosoftAccountToken(item.Id), string.Empty);
		}
		SecretStore.Save("MicrosoftRefreshToken", string.Empty);
		SecretStore.Save("CurseForgeApiKey", config.CurseForgeApiKey);
		SecretStore.Save(SecretStore.ProxyPassword, config.ProxyPassword);
		SecretStore.Save("AiApiKey", string.Empty);
		foreach (AiProviderProfile aiProvider in config.AiProviders)
		{
			SecretStore.Save(AiKey(aiProvider.Id), aiProvider.ApiKey);
		}

		string configPath = ResolveConfigPath();
		WriteConfigFile(configPath, config);
	}

	/// <summary>
	/// C-1：未来 schemaVersion 配置对当前启动器只读——旧代码不理解新字段，任何保存都可能把未知字段静默丢掉。
	/// 抛出的消息带错误码 CONFIG-SCHEMA-FUTURE，供 API/界面呈现；配置与凭据均不落盘。
	/// </summary>
	private static void EnsureSchemaWritable(AppConfig config)
	{
		if (config != null && config.SchemaVersion > AppConfig.CurrentSchemaVersion)
		{
			AppendSchemaAudit(ResolveConfigPath(), config.SchemaVersion, AppConfig.CurrentSchemaVersion, "write-refused CONFIG-SCHEMA-FUTURE");
			throw new InvalidOperationException("CONFIG-SCHEMA-FUTURE: 配置 schemaVersion=" + config.SchemaVersion + " 高于当前启动器支持的 " + AppConfig.CurrentSchemaVersion + "，为保护新版本字段，已拒绝覆盖写入；请升级启动器后再修改设置。");
		}
	}

	internal static int ReadSchemaVersion(JsonElement root)
	{
		if (root.ValueKind != JsonValueKind.Object) return 0;
		foreach (JsonProperty prop in root.EnumerateObject())
		{
			if (string.Equals(prop.Name, "schemaVersion", StringComparison.OrdinalIgnoreCase)
				&& prop.Value.ValueKind == JsonValueKind.Number
				&& prop.Value.TryGetInt32(out int value)
				&& value >= 0)
			{
				return value;
			}
		}
		return 0;
	}

	private static void WriteConfigFile(string configPath, AppConfig config)
	{
		Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(configPath))!);
		string tmp = configPath + ".tmp";
		byte[] payload = JsonSerializer.SerializeToUtf8Bytes(config, Options);
		for (int attempt = 1; attempt <= MaxWriteAttempts; attempt++)
		{
			try
			{
				using (FileStream fs = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None))
				{
					fs.Write(payload, 0, payload.Length);
					fs.Flush(flushToDisk: true);
				}
				RotateBackupBeforeWrite(configPath);
				File.Move(tmp, configPath, overwrite: true);
				return;
			}
			catch (IOException) when (attempt < MaxWriteAttempts)
			{
				Thread.Sleep(100 * attempt);
			}
		}
		throw new IOException("配置写入失败（文件被占用）：" + configPath);
	}

	/// <summary>C-1：schema 迁移/拒写事件追加本机审计行（只记录版本/时间/结果，不写任何凭据或配置内容）。</summary>
	private static void AppendSchemaAudit(string configPath, int fromVersion, int toVersion, string result)
	{
		try
		{
			string dir = Path.GetDirectoryName(Path.GetFullPath(configPath))!;
			string logPath = Path.Combine(dir, "config-migrations.log");
			string line = DateTimeOffset.UtcNow.ToString("o") + " | schemaVersion " + fromVersion + " -> " + toVersion + " | " + result + Environment.NewLine;
			File.AppendAllText(logPath, line, new System.Text.UTF8Encoding(false));
		}
		catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or NotSupportedException)
		{
			// 审计失败不能影响配置读取；主配置已成功写回。
		}
	}

	private static void RotateBackupBeforeWrite(string configPath)
	{
		try
		{
			string bak = configPath + ".bak";
			if (File.Exists(bak))
			{
				string old = configPath + ".prev";
				File.Copy(bak, old, true);
			}
			if (File.Exists(configPath))
			{
				File.Copy(configPath, bak, true);
			}
		}
		catch
		{
			// 备份失败不影响主写入
		}
	}

	/// <summary>
	/// 测试缝（缺口登记表 A15 的剩余项）：直接调用**备份轮转**，不经过 <see cref="SaveAsync"/>。
	///
	/// 为什么需要它：轮转本身是**纯文件操作**（现 config → <c>.bak</c>，旧 <c>.bak</c> → <c>.prev</c>），
	/// 但它在 <c>SaveCore</c> 里、而 <c>SaveCore</c> 还会写 <c>SecretStore</c>（**真实凭据存储**，无测试缝）。
	/// 有了这个缝，就能验证"主备切换留证"这一半，而**完全不碰凭据** ✓。
	/// </summary>
	internal static void RotateBackupBeforeWriteForTest(string configPath) => RotateBackupBeforeWrite(configPath);

	private static string AiKey(string id) => "AiKey_" + id;

	private static string ReadLegacySecret(JsonElement root, string propertyName)
	{
		if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty(propertyName, out var value) || value.ValueKind != JsonValueKind.String)
		{
			return string.Empty;
		}
		return value.GetString() ?? string.Empty;
	}
}
