using System;
using System.Collections.Generic;
using System.IO;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;
using Xunit.Abstractions;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// BUG-04（IA-05）：选中实例持久化——<c>POST /api/config</c> 接受 <c>selectedInstanceId</c> 的端到端回归。
///
/// 契约（docs/handoff/v1.5.1-bug-inventory-2026-12-17.md BUG-04 验收标准 1）：
///   * 合法且存在于 config.Instances 的 id → 写入 config.SelectedInstanceId 并随 SaveConfig 落盘；
///     GET /api/state 的 config.selectedInstanceId 立即反映新值，重启（重新加载配置）后仍是新值。
///   * 不存在 / 空串 / 纯空白 / 非字符串 → HTTP 400（既有 InvalidOperationException 校验口径），
///     且内存与盘上的原值不变；同请求里的其它字段也不应被半途应用。
///   * 请求未带该字段 → 保持原值（向后兼容，不改变既有 patch 语义）。
///   * 删除实例的回落逻辑保持：删除当前选中实例 → 落回剩余列表的第一个；删除非选中实例 → 原选中不变。
///
/// 隔离：使用真实 <see cref="ProductionConfigStore"/>（最终走 ConfigStore.SaveAsync）但把 config.json
/// 重定向到临时目录（<see cref="ConfigStore.ConfigPathOverrideForTest"/>）；凭据后端使用测试内存实现，
/// 不触碰真实 %APPDATA% 配置与真实凭据。
/// </summary>
[Collection("LocalApiService")]
public class SelectedInstanceConfigTests : IDisposable
{
	private const string IdA = "inst-alpha";
	private const string IdB = "inst-bravo";
	private const string IdC = "inst-charlie";

	private static readonly JsonSerializerOptions StoreOptions = new JsonSerializerOptions
	{
		WriteIndented = true,
		PropertyNameCaseInsensitive = true
	};

	private readonly ITestOutputHelper _out;
	private readonly string _root;
	private readonly string _configPath;
	private readonly IDisposable _secretScope;

	public SelectedInstanceConfigTests(ITestOutputHelper output)
	{
		_out = output;
		_root = Path.Combine(Path.GetTempPath(), "pineglow-bug04-" + Guid.NewGuid().ToString("N"));
		Directory.CreateDirectory(_root);
		_configPath = Path.Combine(_root, "config.json");
		_secretScope = SecretStore.OverrideBackendForTest(new InMemorySecretStoreBackend("bug04-selected-instance"));
	}

	public void Dispose()
	{
		ConfigStore.ConfigPathOverrideForTest = null;
		_secretScope.Dispose();
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	/* ===================== 夹具 ===================== */

	private AppConfig WriteInitialConfig(string selectedId)
	{
		AppConfig config = new AppConfig
		{
			GameDirectory = _root,
			SelectedInstanceId = selectedId,
			Instances = new List<GameInstance>
			{
				MakeInstance(IdA, "Alpha"),
				MakeInstance(IdB, "Bravo"),
				MakeInstance(IdC, "Charlie")
			}
		};
		foreach (GameInstance instance in config.Instances)
		{
			Directory.CreateDirectory(instance.GameDirectory);
		}
		File.WriteAllText(_configPath, JsonSerializer.Serialize(config, StoreOptions));
		ConfigStore.ConfigPathOverrideForTest = _configPath;
		return config;
	}

	private GameInstance MakeInstance(string id, string name) => new GameInstance
	{
		Id = id,
		Name = name,
		GameDirectory = Path.Combine(_root, id),
		MinecraftVersion = "1.20.4"
	};

	private static async Task<string> ReadStateSelectedAsync(LocalApiTestHarness harness)
	{
		(int status, string body) = await harness.SendAsync(HttpMethod.Get, "/api/state");
		Assert.Equal(200, status);
		using JsonDocument doc = JsonDocument.Parse(body);
		return doc.RootElement.GetProperty("config").GetProperty("selectedInstanceId").GetString() ?? string.Empty;
	}

	private string ReadDiskString(string name)
	{
		using JsonDocument doc = JsonDocument.Parse(File.ReadAllText(_configPath));
		foreach (JsonProperty p in doc.RootElement.EnumerateObject())
		{
			if (string.Equals(p.Name, name, StringComparison.OrdinalIgnoreCase))
			{
				return p.Value.GetString() ?? string.Empty;
			}
		}
		throw new Xunit.Sdk.XunitException($"config.json 里找不到字段 {name}");
	}

	private bool ReadDiskBool(string name)
	{
		using JsonDocument doc = JsonDocument.Parse(File.ReadAllText(_configPath));
		foreach (JsonProperty p in doc.RootElement.EnumerateObject())
		{
			if (string.Equals(p.Name, name, StringComparison.OrdinalIgnoreCase))
			{
				return p.Value.GetBoolean();
			}
		}
		throw new Xunit.Sdk.XunitException($"config.json 里找不到字段 {name}");
	}

	private static async Task<(int Status, string Body)> PostRawConfigAsync(LocalApiTestHarness harness, string rawJson)
	{
		using HttpRequestMessage req = new HttpRequestMessage(HttpMethod.Post, "/api/config")
		{
			Content = new StringContent(rawJson, Encoding.UTF8, "application/json")
		};
		req.Headers.Add("X-Pineglow-Token", harness.SessionToken);
		using HttpResponseMessage resp = await harness.Client.SendAsync(req);
		return ((int)resp.StatusCode, await resp.Content.ReadAsStringAsync());
	}

	/* ===================== 1. 设置成功 + 落盘 + 重启后仍生效 ===================== */

	[Fact]
	public async Task UpdateConfig_WithExistingInstanceId_PersistsAndSurvivesRestart()
	{
		WriteInitialConfig(IdA);
		await using (LocalApiTestHarness harness = await LocalApiTestHarness.StartAsync(new ProductionConfigStore(), new AppConfig()))
		{
			Assert.Equal(IdA, await ReadStateSelectedAsync(harness));

			(int status, string body) = await harness.SendAsync(HttpMethod.Post, "/api/config", new { selectedInstanceId = IdB });
			_out.WriteLine($"[BUG-04] POST /api/config selectedInstanceId={IdB} → {status} {body}");
			Assert.Equal(200, status);
			using (JsonDocument doc = JsonDocument.Parse(body))
			{
				Assert.True(doc.RootElement.GetProperty("ok").GetBoolean());
			}

			// GET /api/state 立即反映新值（不依赖进程重启）。
			Assert.Equal(IdB, await ReadStateSelectedAsync(harness));

			// 真正落盘：ConfigStore.SaveAsync 写的就是这个 config.json。
			Assert.Equal(IdB, ReadDiskString("selectedInstanceId"));

			// /api/instances 的 selectedInstanceId 同源字段也一致。
			(int listStatus, string listBody) = await harness.SendAsync(HttpMethod.Get, "/api/instances");
			Assert.Equal(200, listStatus);
			using JsonDocument listDoc = JsonDocument.Parse(listBody);
			Assert.Equal(IdB, listDoc.RootElement.GetProperty("selectedInstanceId").GetString());
		}

		// 重启等价：重新执行一次完整 LoadAsync 归一化链，再从新进程语义的实例读取 /api/state。
		Assert.Equal(IdB, (await ConfigStore.LoadAsync()).SelectedInstanceId);

		await using (LocalApiTestHarness restarted = await LocalApiTestHarness.StartAsync(new ProductionConfigStore(), new AppConfig()))
		{
			Assert.Equal(IdB, await ReadStateSelectedAsync(restarted));
		}
	}

	/* ===================== 2. 非法输入 → 400 且原值不变 ===================== */

	[Theory]
	[InlineData("nonexistent", "{\"selectedInstanceId\":\"inst-ghost\"}")]
	[InlineData("empty", "{\"selectedInstanceId\":\"\"}")]
	[InlineData("whitespace", "{\"selectedInstanceId\":\"   \"}")]
	[InlineData("null", "{\"selectedInstanceId\":null}")]
	[InlineData("number", "{\"selectedInstanceId\":123}")]
	[InlineData("array", "{\"selectedInstanceId\":[\"inst-bravo\"]}")]
	[InlineData("case-mismatch", "{\"selectedInstanceId\":\"INST-ALPHA\"}")]
	public async Task UpdateConfig_WithInvalidSelectedInstanceId_Returns400AndLeavesOriginalUnchanged(string label, string rawJson)
	{
		WriteInitialConfig(IdA);
		await using LocalApiTestHarness harness = await LocalApiTestHarness.StartAsync(new ProductionConfigStore(), new AppConfig());
		Assert.Equal(IdA, await ReadStateSelectedAsync(harness));

		(int status, string body) = await PostRawConfigAsync(harness, rawJson);
		_out.WriteLine($"[BUG-04] invalid({label}) → {status} {body}");
		Assert.Equal(400, status);
		using (JsonDocument doc = JsonDocument.Parse(body))
		{
			Assert.True(doc.RootElement.TryGetProperty("error", out JsonElement error), "400 响应应含 error 字段：" + body);
			Assert.False(string.IsNullOrWhiteSpace(error.GetString()), "400 响应的 error 不应为空：" + body);
		}

		// 内存（/api/state 回读）与盘上原值都不变。
		Assert.Equal(IdA, await ReadStateSelectedAsync(harness));
		Assert.Equal(IdA, ReadDiskString("selectedInstanceId"));
	}

	[Fact]
	public async Task UpdateConfig_InvalidSelectedInstanceId_DoesNotApplyOtherFieldsInSameRequest()
	{
		WriteInitialConfig(IdA);
		await using LocalApiTestHarness harness = await LocalApiTestHarness.StartAsync(new ProductionConfigStore(), new AppConfig());

		(int status, string body) = await PostRawConfigAsync(
			harness,
			"{\"selectedInstanceId\":\"inst-ghost\",\"aiDiagnosisEnabled\":true}");
		_out.WriteLine($"[BUG-04] atomic-invalid → {status} {body}");
		Assert.Equal(400, status);

		// 校验失败发生在改动任何字段之前：同一请求里的 aiDiagnosisEnabled 也不得被半途落盘。
		Assert.False(ReadDiskBool("aiDiagnosisEnabled"));
		Assert.Equal(IdA, ReadDiskString("selectedInstanceId"));

		(int stateStatus, string stateBody) = await harness.SendAsync(HttpMethod.Get, "/api/state");
		Assert.Equal(200, stateStatus);
		using JsonDocument stateDoc = JsonDocument.Parse(stateBody);
		Assert.False(stateDoc.RootElement.GetProperty("config").GetProperty("aiDiagnosisEnabled").GetBoolean());
		Assert.Equal(IdA, stateDoc.RootElement.GetProperty("config").GetProperty("selectedInstanceId").GetString());
	}

	/* ===================== 3. 省略字段保持原值（向后兼容） ===================== */

	[Fact]
	public async Task UpdateConfig_OtherFields_OmittedSelectedInstanceIdPreservesSelection()
	{
		WriteInitialConfig(IdB);
		await using LocalApiTestHarness harness = await LocalApiTestHarness.StartAsync(new ProductionConfigStore(), new AppConfig());

		(int status, string body) = await harness.SendAsync(HttpMethod.Post, "/api/config", new { aiDiagnosisEnabled = true });
		_out.WriteLine($"[BUG-04] patch other field only → {status} {body}");
		Assert.Equal(200, status);

		// 其它字段确实生效，同时选中实例保持不变（既有 patch 语义不回归）。
		Assert.True(ReadDiskBool("aiDiagnosisEnabled"));
		Assert.Equal(IdB, ReadDiskString("selectedInstanceId"));
		Assert.Equal(IdB, await ReadStateSelectedAsync(harness));
	}

	/* ===================== 4. 删除实例回落逻辑保持 ===================== */

	[Fact]
	public async Task DeleteSelectedInstance_FallsBackToFirstRemaining_AndPersists()
	{
		WriteInitialConfig(IdA);
		await using LocalApiTestHarness harness = await LocalApiTestHarness.StartAsync(new ProductionConfigStore(), new AppConfig());

		// 先经新接口把选中项持久化为 B，再删除 B → 应回落到剩余列表的第一个 A。
		(int selectStatus, _) = await harness.SendAsync(HttpMethod.Post, "/api/config", new { selectedInstanceId = IdB });
		Assert.Equal(200, selectStatus);
		Assert.Equal(IdB, await ReadStateSelectedAsync(harness));

		(int delStatus, string delBody) = await harness.SendAsync(HttpMethod.Post, "/api/instances/" + IdB + "/delete", new { });
		_out.WriteLine($"[BUG-04] delete selected {IdB} → {delStatus} {delBody}");
		Assert.Equal(200, delStatus);
		using (JsonDocument doc = JsonDocument.Parse(delBody))
		{
			Assert.Equal(IdA, doc.RootElement.GetProperty("selectedInstanceId").GetString());
		}
		Assert.Equal(IdA, await ReadStateSelectedAsync(harness));
		Assert.Equal(IdA, ReadDiskString("selectedInstanceId"));

		// 已删除的 id 不能再被选回 → 400，且保持回落后的 A。
		(int reuseStatus, string reuseBody) = await PostRawConfigAsync(harness, "{\"selectedInstanceId\":\"" + IdB + "\"}");
		_out.WriteLine($"[BUG-04] reselect deleted {IdB} → {reuseStatus} {reuseBody}");
		Assert.Equal(400, reuseStatus);
		Assert.Equal(IdA, await ReadStateSelectedAsync(harness));
		Assert.Equal(IdA, ReadDiskString("selectedInstanceId"));

		// 删除非选中的 C → 选中 A 保持不变。
		(int delCStatus, _) = await harness.SendAsync(HttpMethod.Post, "/api/instances/" + IdC + "/delete", new { });
		Assert.Equal(200, delCStatus);
		Assert.Equal(IdA, await ReadStateSelectedAsync(harness));
		Assert.Equal(IdA, ReadDiskString("selectedInstanceId"));
	}
}
