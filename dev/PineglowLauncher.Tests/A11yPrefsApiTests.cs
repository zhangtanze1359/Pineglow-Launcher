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
public class A11yPrefsApiTests : IDisposable
{
	private readonly string _dir = Path.Combine(Path.GetTempPath(), "pineglow-a11y-" + Guid.NewGuid().ToString("N"));
	private readonly string? _prev;
	public A11yPrefsApiTests()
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

	[Fact]
	public async Task A11yEndpoint_ReturnsSeededPrefs_AndNormalizesAcceptedPatch()
	{
		var config = new AppConfig { GameDirectory = _dir, UiFontScale = 112, UiDensity = "compact", UiReduceMotion = true, UiHighContrast = true };
		await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(config);

		(int st, string body) = await h.SendAsync(HttpMethod.Get, "/api/a11y");
		Assert.Equal(200, st);
		using (JsonDocument doc = JsonDocument.Parse(body))
		{
			JsonElement a = doc.RootElement.GetProperty("a11y");
			Assert.Equal(112, a.GetProperty("fontScale").GetInt32());
			Assert.Equal("compact", a.GetProperty("density").GetString());
			Assert.True(a.GetProperty("reduceMotion").GetBoolean());
			Assert.True(a.GetProperty("highContrast").GetBoolean());
		}

		(int post, string postBody) = await h.SendAsync(HttpMethod.Post, "/api/a11y", new { fontScale = 125, density = "comfortable", reduceMotion = false, highContrast = false });
		Assert.Equal(200, post);
		using (JsonDocument doc = JsonDocument.Parse(postBody))
		{
			Assert.True(doc.RootElement.GetProperty("ok").GetBoolean());
			JsonElement a = doc.RootElement.GetProperty("a11y");
			Assert.Equal(125, a.GetProperty("fontScale").GetInt32());
			Assert.Equal("comfortable", a.GetProperty("density").GetString());
			Assert.False(a.GetProperty("reduceMotion").GetBoolean());
			Assert.False(a.GetProperty("highContrast").GetBoolean());
			Assert.Contains("重启与换端口后仍生效", doc.RootElement.GetProperty("message").GetString());
		}
	}

	[Fact]
	public async Task A11yEndpoint_RejectsInvalidValues_WithErrorCode_AndLeavesPrefsUntouched()
	{
		var config = new AppConfig { GameDirectory = _dir, UiFontScale = 112, UiDensity = "compact" };
		await using LocalApiTestHarness h = await LocalApiTestHarness.StartAsync(config);

		(int badScale, string badScaleBody) = await h.SendAsync(HttpMethod.Post, "/api/a11y", new { fontScale = 130 });
		Assert.Equal(400, badScale);
		using (JsonDocument doc = JsonDocument.Parse(badScaleBody))
		{
			Assert.Equal("A11Y-BAD-VALUE", doc.RootElement.GetProperty("errorCode").GetString());
			Assert.Contains("100 / 112 / 125", doc.RootElement.GetProperty("message").GetString());
		}

		(int badDensity, string badDensityBody) = await h.SendAsync(HttpMethod.Post, "/api/a11y", new { density = "tiny" });
		Assert.Equal(400, badDensity);
		using (JsonDocument doc = JsonDocument.Parse(badDensityBody))
		{
			Assert.Equal("A11Y-BAD-VALUE", doc.RootElement.GetProperty("errorCode").GetString());
		}

		(int st, string body) = await h.SendAsync(HttpMethod.Get, "/api/a11y");
		Assert.Equal(200, st);
		using JsonDocument doc2 = JsonDocument.Parse(body);
		Assert.Equal(112, doc2.RootElement.GetProperty("a11y").GetProperty("fontScale").GetInt32());
		Assert.Equal("compact", doc2.RootElement.GetProperty("a11y").GetProperty("density").GetString());
	}

	[Fact]
	public async Task A11y_PersistsThroughRealConfigStore_SoPortChangeCannotLoseIt()
	{
		// 这条是真机重启验收缺陷的回归测试：偏好必须落在 config.json（与 WebView origin 无关）。
		File.WriteAllText(ConfigPath, "{\"GameDirectory\":" + JsonSerializer.Serialize(_dir) + "}", new UTF8Encoding(false));
		AppConfig cfg = await ConfigStore.LoadAsync();
		cfg.UiFontScale = 125;
		cfg.UiDensity = "compact";
		cfg.UiReduceMotion = true;
		cfg.UiHighContrast = true;
		await ConfigStore.SaveConfigOnlyAsync(cfg);

		using (JsonDocument doc = JsonDocument.Parse(File.ReadAllText(ConfigPath, Encoding.UTF8)))
		{
			JsonElement root = doc.RootElement;
			Assert.Equal(125, root.GetProperty("UiFontScale").GetInt32());
			Assert.Equal("compact", root.GetProperty("UiDensity").GetString());
			Assert.True(root.GetProperty("UiReduceMotion").GetBoolean());
			Assert.True(root.GetProperty("UiHighContrast").GetBoolean());
		}

		string? prevPath = ConfigStore.ConfigPathOverrideForTest;
		try
		{
			// 模拟“下一次启动”：清掉内存态后重新从磁盘读
			AppConfig reloaded = await ConfigStore.LoadAsync();
			Assert.Equal(125, reloaded.UiFontScale);
			Assert.Equal("compact", reloaded.UiDensity);
			Assert.True(reloaded.UiReduceMotion);
			Assert.True(reloaded.UiHighContrast);
		}
		finally
		{
			ConfigStore.ConfigPathOverrideForTest = prevPath;
		}
	}
}
