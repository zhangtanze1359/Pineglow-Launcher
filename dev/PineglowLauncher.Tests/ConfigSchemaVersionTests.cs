using System;
using System.IO;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

[Collection("LocalApiService")]
public class ConfigSchemaVersionTests : IDisposable
{
	private readonly string _dir = Path.Combine(Path.GetTempPath(), "pineglow-schema-" + Guid.NewGuid().ToString("N"));
	private readonly string? _prev;
	public ConfigSchemaVersionTests()
	{
		Directory.CreateDirectory(_dir);
		_prev = ConfigStore.ConfigPathOverrideForTest;
		ConfigStore.ConfigPathOverrideForTest = Path.Combine(_dir, "config.json");
	}
	public void Dispose()
	{
		ConfigStore.ConfigPathOverrideForTest = _prev;
		try { Directory.Delete(_dir, true); } catch { }
	}

	private string ConfigPath => Path.Combine(_dir, "config.json");

	private string LegacyJson(int? schemaVersion)
	{
		string schema = schemaVersion.HasValue ? $"\"schemaVersion\":{schemaVersion.Value}," : string.Empty;
		string dirJson = JsonSerializer.Serialize(_dir);
		return "{" + schema + $"\"GameDirectory\":{dirJson},\"SelectedInstanceId\":\"i-schema\",\"Instances\":[{{\"Id\":\"i-schema\",\"Name\":\"迁移实例\",\"GameDirectory\":{dirJson},\"MinecraftVersion\":\"1.20.4\"}}]" + "}";
	}

	private static bool HasSchema(JsonElement root, int expected)
	{
		foreach (JsonProperty p in root.EnumerateObject())
			if (string.Equals(p.Name, "schemaVersion", StringComparison.OrdinalIgnoreCase) && p.Value.TryGetInt32(out int v) && v == expected) return true;
		return false;
	}

	[Fact]
	public async Task Load_LegacyConfigWithoutSchemaVersion_MigratesToCurrentAndWritesBack_PreservingFields()
	{
		File.WriteAllText(ConfigPath, LegacyJson(null), new UTF8Encoding(false));
		AppConfig cfg = await ConfigStore.LoadAsync();
		Assert.Equal(AppConfig.CurrentSchemaVersion, cfg.SchemaVersion);
		Assert.Equal("i-schema", cfg.SelectedInstanceId);
		Assert.Contains(cfg.Instances, i => i.Id == "i-schema" && i.Name == "迁移实例");
		using JsonDocument doc = JsonDocument.Parse(File.ReadAllText(ConfigPath, Encoding.UTF8));
		Assert.True(HasSchema(doc.RootElement, AppConfig.CurrentSchemaVersion), "迁移后配置文件应写回 schemaVersion=1");
		Assert.Contains("i-schema", File.ReadAllText(ConfigPath, Encoding.UTF8));
	}

	[Fact]
	public async Task Load_CurrentSchemaConfig_IsNotRewrittenSchema()
	{
		string original = LegacyJson(AppConfig.CurrentSchemaVersion);
		File.WriteAllText(ConfigPath, original, new UTF8Encoding(false));
		AppConfig cfg = await ConfigStore.LoadAsync();
		Assert.Equal(AppConfig.CurrentSchemaVersion, cfg.SchemaVersion);
		using JsonDocument doc = JsonDocument.Parse(File.ReadAllText(ConfigPath, Encoding.UTF8));
		Assert.True(HasSchema(doc.RootElement, AppConfig.CurrentSchemaVersion));
	}

	[Fact]
	public async Task Load_FutureSchemaVersion_IsPreservedAndNotDowngraded()
	{
		File.WriteAllText(ConfigPath, LegacyJson(99), new UTF8Encoding(false));
		AppConfig cfg = await ConfigStore.LoadAsync();
		Assert.Equal(99, cfg.SchemaVersion);
		using JsonDocument doc = JsonDocument.Parse(File.ReadAllText(ConfigPath, Encoding.UTF8));
		Assert.True(HasSchema(doc.RootElement, 99), "未来版本配置不得被降级重写为当前版本");
		Assert.Equal(0, ConfigStore.ReadSchemaVersion(JsonDocument.Parse("{}").RootElement));
		Assert.Equal(7, ConfigStore.ReadSchemaVersion(JsonDocument.Parse("{\"SchemaVersion\":7}").RootElement));
		Assert.Equal(0, ConfigStore.ReadSchemaVersion(JsonDocument.Parse("{\"schemaVersion\":-1}").RootElement));
	}

	[Fact]
	public async Task StateEndpoint_ExposesSchemaVersionAtTopLevelAndConfigObject()
	{
		var config = new AppConfig { GameDirectory = _dir, SelectedInstanceId = "i-schema", Instances = new System.Collections.Generic.List<GameInstance>() };
		await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(config);
		(int status, string body) = await h.SendAsync(HttpMethod.Get, "/api/state");
		Assert.Equal(200, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		Assert.Equal(AppConfig.CurrentSchemaVersion, doc.RootElement.GetProperty("schemaVersion").GetInt32());
		Assert.Equal(AppConfig.CurrentSchemaVersion, doc.RootElement.GetProperty("config").GetProperty("schemaVersion").GetInt32());
	}

	[Fact]
	public async Task Save_FutureSchemaConfig_IsRejectedAndFileBytesUnchanged()
	{
		string original = LegacyJson(99).Insert(1, "\"futureField\":{\"keep\":true},");
		File.WriteAllText(ConfigPath, original, new UTF8Encoding(false));
		byte[] before = File.ReadAllBytes(ConfigPath);
		AppConfig cfg = await ConfigStore.LoadAsync();
		Assert.Equal(99, cfg.SchemaVersion);
		cfg.SelectedInstanceId = "mutated-by-old-launcher";
		InvalidOperationException ex1 = await Assert.ThrowsAsync<InvalidOperationException>(() => ConfigStore.SaveAsync(cfg));
		Assert.Contains("CONFIG-SCHEMA-FUTURE", ex1.Message);
		InvalidOperationException ex2 = await Assert.ThrowsAsync<InvalidOperationException>(() => ConfigStore.SaveConfigOnlyAsync(cfg));
		Assert.Contains("CONFIG-SCHEMA-FUTURE", ex2.Message);
		Assert.Equal(before, File.ReadAllBytes(ConfigPath));
		Assert.Contains("futureField", File.ReadAllText(ConfigPath, Encoding.UTF8));
		string auditPath = Path.Combine(_dir, "config-migrations.log");
		Assert.True(File.Exists(auditPath), "未来版本拒写应追加审计事件");
		string audit = File.ReadAllText(auditPath, Encoding.UTF8);
		Assert.Contains("schemaVersion 99 -> 1 | write-refused CONFIG-SCHEMA-FUTURE", audit);
		Assert.DoesNotContain("futureField", audit);
		Assert.DoesNotContain("mutated-by-old-launcher", audit);
	}

	[Fact]
	public async Task Load_LegacySchemaMigration_AppendsAuditLineWithoutConfigContent_FutureDoesNot()
	{
		File.WriteAllText(ConfigPath, LegacyJson(null), new UTF8Encoding(false));
		AppConfig cfg = await ConfigStore.LoadAsync();
		Assert.Equal(AppConfig.CurrentSchemaVersion, cfg.SchemaVersion);
		string logPath = Path.Combine(_dir, "config-migrations.log");
		Assert.True(File.Exists(logPath), "旧 schema 迁移写回后应追加审计行");
		string audit = File.ReadAllText(logPath, Encoding.UTF8);
		Assert.Contains("schemaVersion 0 -> " + AppConfig.CurrentSchemaVersion + " | migrated", audit);
		Assert.DoesNotContain("i-schema", audit);
		Assert.DoesNotContain("迁移实例", audit);
		File.Delete(logPath);
		File.WriteAllText(ConfigPath, LegacyJson(99), new UTF8Encoding(false));
		AppConfig future = await ConfigStore.LoadAsync();
		Assert.Equal(99, future.SchemaVersion);
		Assert.True(File.Exists(logPath), "未来版本若触发保存被拒，应记录 write-refused 审计");
		string futureAudit = File.ReadAllText(logPath, Encoding.UTF8);
		Assert.Contains("write-refused CONFIG-SCHEMA-FUTURE", futureAudit);
		Assert.DoesNotContain("migrated", futureAudit);
	}
}
