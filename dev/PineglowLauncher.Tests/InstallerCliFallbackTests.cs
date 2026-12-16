using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-98：Cleanroom 新版安装器 CLI（client --dir）与旧版 --installClient 的探测回退。
/// 走进程启动测试缝验证两条参数路径、失败不半成品（installer jar 必清理、launcher_profiles 保留）。
/// </summary>
[Collection("LoaderInstallHelperSeam")]
public sealed class InstallerCliFallbackTests : IDisposable
{
	private readonly string _root = Path.Combine(Path.GetTempPath(), "pg-cli-" + Guid.NewGuid().ToString("N").Substring(0, 8));
	private readonly string _installerPath;
	private readonly string _javaPath;

	public InstallerCliFallbackTests()
	{
		Directory.CreateDirectory(_root);
		_installerPath = Path.Combine(_root, "installer.jar");
		_javeInit();
		_javaPath = Path.Combine(_root, "java.exe");
		File.WriteAllText(_javaPath, "fake");
		void _javeInit() => File.WriteAllBytes(_installerPath, new byte[] { 0x50, 0x4B, 0x05, 0x06 });
	}

	public void Dispose()
	{
		LoaderInstallHelper.ProcessRunnerForTest = null;
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	private static string[] Args(ProcessStartInfo psi) => psi.ArgumentList.ToArray();

	[Fact]
	public async Task RunInstaller_LegacyCli_SingleAttemptWithInstallClient()
	{
		var helper = new LoaderInstallHelper(new HttpClient(), _root, new MinecraftDownloader(new HttpClient(), _ => { }), _ => { });
		var calls = new List<string[]>();
		LoaderInstallHelper.ProcessRunnerForTest = (psi, _) =>
		{
			calls.Add(Args(psi));
			return Task.FromResult(new LoaderInstallHelper.InstallerProcessResult(0, "done", ""));
		};

		await helper.RunInstallerAsync(_javaPath, _installerPath, "Forge");

		Assert.Single(calls);
		Assert.Equal(new[] { "-jar", _installerPath, "--installClient", _root }, calls[0]);
		Assert.True(File.Exists(Path.Combine(_root, "launcher_profiles.json")));
	}

	[Fact]
	public async Task RunInstaller_UnknownOption_FallsBackToClientSubcommand()
	{
		var logs = new List<string>();
		var helper = new LoaderInstallHelper(new HttpClient(), _root, new MinecraftDownloader(new HttpClient(), _ => { }), logs.Add);
		var calls = new List<string[]>();
		LoaderInstallHelper.ProcessRunnerForTest = (psi, _) =>
		{
			calls.Add(Args(psi));
			if (calls.Count == 1)
			{
				return Task.FromResult(new LoaderInstallHelper.InstallerProcessResult(2, "", "Unknown option: --installClient\n"));
			}
			return Task.FromResult(new LoaderInstallHelper.InstallerProcessResult(0, "installed", ""));
		};

		await helper.RunInstallerAsync(_javaPath, _installerPath, "Cleanroom");

		Assert.Equal(2, calls.Count);
		Assert.Equal(new[] { "-jar", _installerPath, "--installClient", _root }, calls[0]);
		Assert.Equal(new[] { "-jar", _installerPath, "client", "--dir", _root }, calls[1]);
		Assert.Contains(logs, l => l.Contains("client --dir", StringComparison.Ordinal));
	}

	[Fact]
	public async Task RunInstaller_FallbackAlsoFails_ThrowsWithSecondExitCode_AndLeavesNoVersionFiles()
	{
		var helper = new LoaderInstallHelper(new HttpClient(), _root, new MinecraftDownloader(new HttpClient(), _ => { }), _ => { });
		int calls = 0;
		LoaderInstallHelper.ProcessRunnerForTest = (psi, _) =>
		{
			calls++;
			return calls == 1
				? Task.FromResult(new LoaderInstallHelper.InstallerProcessResult(2, "", "Unknown option: --installClient"))
				: Task.FromResult(new LoaderInstallHelper.InstallerProcessResult(1, "", "boom"));
		};

		InvalidOperationException ex = await Assert.ThrowsAsync<InvalidOperationException>(() =>
			helper.RunInstallerAsync(_javaPath, _installerPath, "Cleanroom"));

		Assert.Equal(2, calls);
		Assert.Contains("ExitCode=1", ex.Message);
		Assert.False(Directory.Exists(Path.Combine(_root, "versions")));
		Assert.True(File.Exists(Path.Combine(_root, "launcher_profiles.json")));
	}

	[Fact]
	public async Task RunInstaller_GenuineFailure_DoesNotRetry()
	{
		var helper = new LoaderInstallHelper(new HttpClient(), _root, new MinecraftDownloader(new HttpClient(), _ => { }), _ => { });
		int calls = 0;
		LoaderInstallHelper.ProcessRunnerForTest = (psi, _) =>
		{
			calls++;
			return Task.FromResult(new LoaderInstallHelper.InstallerProcessResult(1, "some error", "stack trace"));
		};

		await Assert.ThrowsAsync<InvalidOperationException>(() => helper.RunInstallerAsync(_javaPath, _installerPath, "Forge"));

		Assert.Equal(1, calls);
	}

	[Theory]
	[InlineData("Unknown option: --installClient")]
	[InlineData("Error: unknown argument --installClient")]
	[InlineData("unrecognized option '--installClient'")]
	[InlineData("option '--installClient' is not recognized")]
	public void Detection_RecognizesUnknownInstallClientOption(string output)
	{
		Assert.True(LoaderInstallHelper.IndicatesUnknownInstallClientOption("", output));
		Assert.True(LoaderInstallHelper.IndicatesUnknownInstallClientOption(output, ""));
	}

	[Theory]
	[InlineData("java.lang.RuntimeException: failed to download library")]
	[InlineData("Error: could not find launcher_profiles.json")]
	[InlineData("Unknown option: --foo")]
	public void Detection_OtherFailures_DoNotTriggerFallback(string output)
	{
		Assert.False(LoaderInstallHelper.IndicatesUnknownInstallClientOption("", output));
		Assert.False(LoaderInstallHelper.IndicatesUnknownInstallClientOption(output, ""));
	}

	[Fact]
	public async Task FailedInstall_RemovesDownloadedInstallerJar()
	{
		string gameDir = Path.Combine(_root, "game");
		Directory.CreateDirectory(Path.Combine(gameDir, "versions", "1.20.1"));
		File.WriteAllText(Path.Combine(gameDir, "versions", "1.20.1", "1.20.1.json"), "{}");
		string java = Path.Combine(_root, "jdk", "bin", "java.exe");
		Directory.CreateDirectory(Path.GetDirectoryName(java)!);
		File.WriteAllText(java, "fake");
		var handler = new StaticBytesHandler(new byte[] { 0x50, 0x4B, 0x05, 0x06 });
		using var http = new HttpClient(handler);
		var service = new ForgeService(http, gameDir, new MinecraftDownloader(http, _ => { }), _ => { });
		int calls = 0;
		LoaderInstallHelper.ProcessRunnerForTest = (psi, _) =>
		{
			calls++;
			return Task.FromResult(new LoaderInstallHelper.InstallerProcessResult(2, "", "Unknown option: --installClient"));
		};
		var instance = new GameInstance { Id = "i1", Name = "cleanroom", GameDirectory = gameDir };
		var loader = new LoaderVersionEntry
		{
			Version = "1.20.1-47.4.0",
			Stable = true,
			MavenVersion = "1.20.1-47.4.0",
			DownloadUrl = "https://example.invalid/forge-1.20.1-47.4.0-installer.jar"
		};

		await Assert.ThrowsAsync<InvalidOperationException>(() =>
			service.InstallProfileAsync(instance, "1.20.1", loader, java, new Progress<string>()));

		Assert.Equal(2, calls);
		string installersDir = Path.Combine(gameDir, "installers");
		Assert.True(!Directory.Exists(installersDir) || !Directory.EnumerateFiles(installersDir, "*", SearchOption.AllDirectories).Any(),
			"失败的安装不应在 installers/ 留下安装器 jar");
		Assert.False(Directory.Exists(Path.Combine(gameDir, "versions", "1.20.1-47.4.0")));
	}

	private sealed class StaticBytesHandler(byte[] bytes) : HttpMessageHandler
	{
		protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
			=> Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(bytes) });
	}
}
