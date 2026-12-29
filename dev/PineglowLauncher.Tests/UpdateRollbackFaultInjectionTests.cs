using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;
using Xunit.Abstractions;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// R10 / W1-4：更新失败故障注入，证明「错签 / 截断 / 写失败」都不会让旧启动器不可用、用户数据无损。
/// 写失败用例在 Windows 上真实执行生成的 apply-update .bat，并把旧启动器做成一个可运行的 .cmd 来验证回滚后仍能“启动”。
/// </summary>
public class UpdateRollbackFaultInjectionTests
{
	private readonly ITestOutputHelper _out;
	public UpdateRollbackFaultInjectionTests(ITestOutputHelper output) { _out = output; }

	private sealed class TempDir : IDisposable
	{
		public string Path { get; } = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "pineglow-r10-" + Guid.NewGuid().ToString("N"));
		public TempDir() { Directory.CreateDirectory(Path); }
		public string File(string name) => System.IO.Path.Combine(Path, name);
		public void Dispose() { try { Directory.Delete(Path, recursive: true); } catch { } }
	}

	private sealed class RouteHandler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
	{
		protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
			=> Task.FromResult(respond(request));
	}

	private static string Sha256Hex(byte[] bytes) => Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();

	private static ProcessResult RunProcess(string fileName, string arguments, int timeoutMs = 20000)
	{
		var psi = new ProcessStartInfo(fileName, arguments)
		{
			UseShellExecute = false,
			CreateNoWindow = true,
			RedirectStandardOutput = true,
			RedirectStandardError = true,
		};
		using Process process = Process.Start(psi)!;
		Task<string> stdout = process.StandardOutput.ReadToEndAsync();
		Task<string> stderr = process.StandardError.ReadToEndAsync();
		if (!process.WaitForExit(timeoutMs))
		{
			try { process.Kill(entireProcessTree: true); } catch { }
			throw new TimeoutException("进程未在限定时间内退出：" + fileName + " " + arguments);
		}
		return new ProcessResult(process.ExitCode, stdout.GetAwaiter().GetResult(), stderr.GetAwaiter().GetResult());
	}

	private sealed record ProcessResult(int ExitCode, string StdOut, string StdErr);

	private static string BuildOldLauncher(string markerPath) =>
		"@echo off\r\necho OLD-LAUNCHED> \"" + markerPath + "\"\r\n";

	private static UpdateManifest SignedManifest(string version, string assetUrl, long size, string sha256)
	{
		var manifest = new UpdateManifest
		{
			Version = version,
			Url = assetUrl,
			Size = size,
			Sha256 = sha256,
			Notes = "R10 故障注入",
			SourceCommit = new string('e', 40),
			SourceTag = "v" + version,
		};
		return UpdateTestSigning.Sign(manifest);
	}

	[Fact]
	public async Task FaultInjection_SignedManifestAccepted_ButTruncatedAssetRejected_OldLauncherAndSavesStayIntact()
	{
		// 本用例真的执行产品生成的 Windows .cmd 启动器（cmd.exe 语义），Linux 上没有 cmd.exe。
		// 与同类用例（FaultInjection_WriteFailureDuringReplace…，下方 L152）一致：平台守卫而非伪造通过。
		// 2026-12-27 起 Ubuntu 臂三连红的其中一条，缺的就是这行守卫。
		if (!OperatingSystem.IsWindows()) return;

		using var dir = new TempDir();
		string marker = dir.File("old-launched.txt");
		string target = dir.File("launcher-under-test.cmd");
		string oldContent = BuildOldLauncher(marker);
		File.WriteAllText(target, oldContent, Encoding.ASCII);
		string savesDir = dir.File("saves");
		Directory.CreateDirectory(savesDir);
		string saveFile = Path.Combine(savesDir, "level.dat");
		byte[] saveBytes = Encoding.UTF8.GetBytes("world-save-must-survive-2026");
		File.WriteAllBytes(saveFile, saveBytes);

		byte[] fullAsset = new byte[8192];
		for (int i = 0; i < fullAsset.Length; i++) fullAsset[i] = (byte)(i % 251);
		byte[] truncated = fullAsset.AsSpan(0, 3000).ToArray();
		string rid = UpdateService.CurrentRid();
		string assetUrl = "https://cdn.example.com/Pineglow-Launcher-8.0.0-" + rid + "-single-file.exe";
		string updateUrl = "https://updates.example/update.json";
		UpdateManifest manifest = SignedManifest("8.0.0", assetUrl, fullAsset.Length, Sha256Hex(fullAsset));
		string signedJson = JsonSerializer.Serialize(manifest, new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase });

		var handler = new RouteHandler(req =>
		{
			string path = req.RequestUri!.AbsolutePath;
			if (path.EndsWith("update.json", StringComparison.Ordinal))
				return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(signedJson, Encoding.UTF8, "application/json") };
			return new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(truncated) };
		});
		using var http = new HttpClient(handler);
		string updatesDir = dir.File("updates");
		Directory.CreateDirectory(updatesDir);
		string? previous = UpdateService.UpdatesDirectoryOverrideForTest;
		try
		{
			UpdateService.UpdatesDirectoryOverrideForTest = updatesDir;
			UpdateManifest? fetched = await UpdateService.FetchManifestAsync(http, updateUrl, CancellationToken.None);
			Assert.NotNull(fetched);
			Assert.Equal("8.0.0", fetched!.Version);

			InvalidOperationException ex = await Assert.ThrowsAsync<InvalidOperationException>(
				() => UpdateService.DownloadUpdateAsync(http, fetched, null, CancellationToken.None));
			_out.WriteLine("[r10-truncated] " + ex.Message);
			Assert.Contains("下载不完整", ex.Message);
			Assert.Contains(fullAsset.Length.ToString(), ex.Message);
			Assert.Contains(truncated.Length.ToString(), ex.Message);

			// 下载失败：updates 目录不得留下任何可被 ApplyUpdate 使用的包（也无 .part 残留）
			Assert.Empty(Directory.GetFiles(updatesDir));
			// 旧启动器字节未动，且真的还能“启动”（执行旧 .cmd 写出标记）
			Assert.Equal(oldContent, File.ReadAllText(target, Encoding.ASCII));
			Assert.False(File.Exists(marker));
			ProcessResult launched = RunProcess("cmd.exe", "/c \"" + target + "\"");
			Assert.Equal(0, launched.ExitCode);
			Assert.True(File.Exists(marker), "旧启动器在截断更新被拒后仍应可运行");
			Assert.Contains("OLD-LAUNCHED", File.ReadAllText(marker));
			Assert.Equal(saveBytes, File.ReadAllBytes(saveFile));
		}
		finally
		{
			UpdateService.UpdatesDirectoryOverrideForTest = previous;
		}
	}

	[Fact]
	public void FaultInjection_WriteFailureDuringReplace_RollsBack_OldLauncherStillRuns_UserDataIntact()
	{
		if (!OperatingSystem.IsWindows()) return; // 本用例真实执行 .bat 的 Windows 路径（交付平台仅 win-x64）

		using var dir = new TempDir();
		string markerOld = dir.File("rolled-back-old-launched.txt");
		string markerNew = dir.File("new-should-never-run.txt");
		string target = dir.File("launcher-under-test.cmd");
		string newPath = dir.File("downloaded-new.cmd");
		string backup = dir.File("launcher-under-test.cmd.bak-8.0.0");
		string state = dir.File("apply-state.json");
		string script = dir.File("apply-update.bat");
		string userData = dir.File("options.txt");
		string oldContent = BuildOldLauncher(markerOld);
		string newContent = "@echo off\r\necho NEW-LAUNCHED> \"" + markerNew + "\"\r\n";
		File.WriteAllText(target, oldContent, Encoding.ASCII);
		File.WriteAllText(newPath, newContent, Encoding.ASCII);
		const string userDataText = "lang:zh_CN\nfov:0.5\n";
		File.WriteAllText(userData, userDataText, Encoding.UTF8);

		// 故障注入：目标 exe 被独占“写保护”（仍允许读取/备份与运行），模拟替换写入阶段失败（文件被占用/写保护）。
		// 生成的脚本与产品一致：备份 → 替换（失败）→ copy 回滚 → 记录 replace_failed → 启动旧版本。
		File.WriteAllText(script, UpdateService.BuildApplyScript(".bat", target, newPath, backup, state, "8.0.0", "call \"%TARGET%\""), Encoding.UTF8);
		string output;
		UpdateService.ApplyResult? result;
		using (FileStream guard = new FileStream(target, FileMode.Open, FileAccess.Read, FileShare.Read))
		{
			ProcessResult run = RunProcess("cmd.exe", "/c \"" + script + "\"");
			output = run.StdOut + run.StdErr;
			result = UpdateService.ReadApplyResult(state);
		}
		_out.WriteLine("[r10-write-failure] state=" + (result?.Result ?? "<null>") + " stdout=" + output.Trim());

		Assert.NotNull(result);
		Assert.Equal("replace_failed", result!.Result);
		Assert.False(result.Applied);
		// 回滚后目标仍是旧版本字节，备份也保留旧版本；新版本从未生效/从未运行
		Assert.Equal(oldContent, File.ReadAllText(target, Encoding.ASCII));
		Assert.Equal(oldContent, File.ReadAllText(backup, Encoding.ASCII));
		Assert.False(File.Exists(markerNew), "替换失败时新版本不得被启动");
		// 脚本在 :abort 回滚之后执行 restart（这里 call %TARGET%），旧启动器确实被重新拉起
		Assert.True(File.Exists(markerOld), "回滚后旧启动器应仍可启动；state=" + (result.Result ?? "?") + " output=" + output);
		Assert.Contains("OLD-LAUNCHED", File.ReadAllText(markerOld));
		// 用户数据无损
		Assert.Equal(userDataText, File.ReadAllText(userData, Encoding.UTF8));
	}
}
