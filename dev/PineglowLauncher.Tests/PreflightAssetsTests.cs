using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// v1.6.2 启动前预检：assets 完整性（index/objects/抽样哈希）与 Java 主版本硬校验。
/// 全部离线，构造临时游戏目录；修复任务用注入的假下载器验证进度累加。
/// </summary>
public sealed class PreflightAssetsTests : IDisposable
{
	private readonly string _root = Path.Combine(Path.GetTempPath(), "pg-preflight-" + Guid.NewGuid().ToString("N").Substring(0, 8));

	public PreflightAssetsTests() => Directory.CreateDirectory(_root);

	public void Dispose()
	{
		try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
	}

	private static string Sha1(string content)
	{
		using SHA1 sha = SHA1.Create();
		return Convert.ToHexString(sha.ComputeHash(Encoding.UTF8.GetBytes(content))).ToLowerInvariant();
	}

	private string CreateGame(string indexId, params (string Hash, string Content)[] objects)
	{
		string version = "1.12.2";
		string versionDir = Path.Combine(_root, "versions", version);
		Directory.CreateDirectory(versionDir);
		File.WriteAllText(Path.Combine(versionDir, version + ".json"),
			$"{{\"id\":\"{version}\",\"assetIndex\":{{\"id\":\"{indexId}\",\"url\":\"https://example.invalid/{indexId}.json\",\"sha1\":\"\"}}}}");

		if (objects.Length > 0)
		{
			string indexPath = Path.Combine(_root, "assets", "indexes", indexId + ".json");
			Directory.CreateDirectory(Path.GetDirectoryName(indexPath)!);
			string items = string.Join(",", objects.Select(o =>
				$"\"{o.Hash}\":{{\"hash\":\"{o.Hash}\",\"size\":{Encoding.UTF8.GetByteCount(o.Content)}}}"));
			File.WriteAllText(indexPath, "{\"objects\":{" + items + "}}");
			foreach ((string hash, string content) in objects)
			{
				string file = Path.Combine(_root, "assets", "objects", hash.Substring(0, 2), hash);
				Directory.CreateDirectory(Path.GetDirectoryName(file)!);
				File.WriteAllText(file, content);
			}
		}

		return version;
	}

	[Fact]
	public void Inspect_MissingIndex_ReportsIndexAbsent()
	{
		string version = CreateGame("1.12");
		AssetIntegrityResult result = AssetIntegrityService.Inspect(_root, version);
		Assert.True(result.VersionFilePresent);
		Assert.False(result.IndexPresent);
		Assert.Equal(0, result.ExpectedObjects);
		Assert.Equal(0, result.MissingCount);
	}

	[Fact]
	public void Inspect_ObjectsShort_CountsExpectedPresentAndMissing()
	{
		(string Hash, string Content) a = (Sha1("a"), "a");
		(string Hash, string Content) b = (Sha1("b"), "b");
		(string Hash, string Content) c = (Sha1("c"), "c");
		string version = CreateGame("1.12", a, b, c);
		// 删掉 b/c 的文件，只留 a
		File.Delete(Path.Combine(_root, "assets", "objects", b.Hash.Substring(0, 2), b.Hash));
		File.Delete(Path.Combine(_root, "assets", "objects", c.Hash.Substring(0, 2), c.Hash));

		AssetIntegrityResult result = AssetIntegrityService.Inspect(_root, version);
		Assert.True(result.IndexPresent);
		Assert.Equal(3, result.ExpectedObjects);
		Assert.Equal(1, result.PresentObjects);
		Assert.Equal(2, result.MissingCount);
		Assert.Equal(0, result.SampleMismatches);
		Assert.Contains(b.Hash, result.MissingHashes);
	}

	[Fact]
	public void Inspect_SampleHashMismatch_CountsMismatch()
	{
		(string Hash, string Content) a = (Sha1("expected"), "expected");
		string version = CreateGame("1.12", a);
		File.WriteAllText(Path.Combine(_root, "assets", "objects", a.Hash.Substring(0, 2), a.Hash), "tampered");

		AssetIntegrityResult result = AssetIntegrityService.Inspect(_root, version);
		Assert.Equal(1, result.ExpectedObjects);
		Assert.Equal(1, result.PresentObjects);
		Assert.Equal(0, result.MissingCount);
		Assert.Equal(1, result.SampleMismatches);
		Assert.False(result.IsComplete);
	}

	[Fact]
	public void RepairProgress_AccumulatesCompletedAndTotal()
	{
		(string Hash, string Content) a = (Sha1("a"), "a");
		(string Hash, string Content) b = (Sha1("b"), "b");
		string version = CreateGame("1.12", a, b);
		File.Delete(Path.Combine(_root, "assets", "objects", a.Hash.Substring(0, 2), a.Hash));
		File.Delete(Path.Combine(_root, "assets", "objects", b.Hash.Substring(0, 2), b.Hash));

		AssetRepairStatus status = new AssetRepairStatus { TaskId = "test", InstanceId = "i" };
		string[] contents = { "a", "b" };
		Func<string, string, string?, System.Threading.CancellationToken, Task> download = (url, path, hash, ct) =>
		{
			Directory.CreateDirectory(Path.GetDirectoryName(path)!);
			File.WriteAllText(path, contents.First(c => Sha1(c) == hash));
			return Task.CompletedTask;
		};

		// 修复任务用真实 index 的缺失清单，下载器换成内存写文件，不做网络。
		typeof(AssetRepairService).GetMethod("RepairAsync", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Static)
			.Invoke(null, new object[] { status, _root, version, new System.Net.Http.HttpClient(), new DownloadSource("official"), (Action<string>)(_ => { }), download });

		Assert.Equal(2, status.Total);
		Assert.Equal(2, status.Completed);
		Assert.Equal(0, status.Failed);
		Assert.Equal("completed", status.State);
	}

	[Fact]
	public void JavaMismatch_BlocksWithPathAndRequiredVersion()
	{
		PrelaunchFacts facts = Facts() with
		{
			JavaRequirementKnown = true,
			RequiredJavaMajor = 8,
			ActualJavaMajor = 17,
			JavaPath = @"C:\Java\jdk-17\bin\javaw.exe"
		};
		PrelaunchIssue issue = PrelaunchCheckEvaluator.Evaluate(facts).Single(i => i.Code == PrelaunchIssueCodes.JavaVersionMismatch);
		Assert.True(issue.IsError);
		Assert.Contains("17", issue.Message);
		Assert.Contains("8", issue.Message);
		Assert.Contains(@"C:\Java\jdk-17\bin\javaw.exe", issue.Message);
	}

	[Fact]
	public void JavaMatch_NoMismatchIssue()
	{
		PrelaunchFacts facts = Facts() with { JavaRequirementKnown = true, RequiredJavaMajor = 17, ActualJavaMajor = 17 };
		Assert.DoesNotContain(PrelaunchCheckEvaluator.Evaluate(facts), i => i.Code == PrelaunchIssueCodes.JavaVersionMismatch);
	}

	[Fact]
	public void AssetsMissing_IsError_UnlessOverrideTurnsItIntoWarning()
	{
		PrelaunchFacts facts = Facts() with
		{
			AssetIndexPresent = true,
			AssetExpectedObjects = 10,
			AssetPresentObjects = 7,
			AssetMissingCount = 3
		};
		PrelaunchIssue error = PrelaunchCheckEvaluator.Evaluate(facts).Single(i => i.Code == PrelaunchIssueCodes.AssetsMissing);
		Assert.True(error.IsError);

		PrelaunchIssue warning = PrelaunchCheckEvaluator.Evaluate(facts with { AssetsOverride = true })
			.Single(i => i.Code == PrelaunchIssueCodes.AssetsMissing);
		Assert.False(warning.IsError);
		Assert.Contains("风险", warning.Message);
	}

	[Fact]
	public void Inspect_ThreeThousandObjectIndex_StaysUnderVisibleDelay()
	{
		string version = "1.12.2";
		string versionDir = Path.Combine(_root, "versions", version);
		Directory.CreateDirectory(versionDir);
		File.WriteAllText(Path.Combine(versionDir, version + ".json"),
			$"{{\"id\":\"{version}\",\"assetIndex\":{{\"id\":\"1.12\",\"url\":\"https://example.invalid/1.12.json\"}}}}");
		Directory.CreateDirectory(Path.Combine(_root, "assets", "indexes"));
		StringBuilder objects = new StringBuilder();
		for (int i = 0; i < 3000; i++)
		{
			if (i > 0) objects.Append(',');
			string hash = Sha1("missing-" + i);
			objects.Append($"\"{hash}\":{{\"hash\":\"{hash}\",\"size\":16}}");
		}
		File.WriteAllText(Path.Combine(_root, "assets", "indexes", "1.12.json"), "{\"objects\":{" + objects + "}}");

		System.Diagnostics.Stopwatch watch = System.Diagnostics.Stopwatch.StartNew();
		AssetIntegrityResult result = AssetIntegrityService.Inspect(_root, version);
		watch.Stop();
		File.WriteAllText(Path.Combine(Path.GetTempPath(), "pg-preflight-timing.txt"), watch.Elapsed.TotalMilliseconds.ToString("0.0"));
		Assert.Equal(3000, result.ExpectedObjects);
		Assert.Equal(3000, result.MissingCount);
		Assert.True(watch.ElapsedMilliseconds < 1000, $"3000 objects scan took {watch.ElapsedMilliseconds}ms");
	}

	private static PrelaunchFacts Facts() => new PrelaunchFacts(
		MinecraftVersion: "1.12.2",
		JavaPath: @"C:\Java\bin\javaw.exe",
		JavaPathExists: true,
		JavaResolveError: string.Empty,
		GameDirectory: @"D:\game",
		GameDirectoryExists: true,
		DriveFreeBytes: 64L * 1024 * 1024 * 1024,
		AvailableMemoryBytes: 16L * 1024 * 1024 * 1024,
		MaxMemoryMb: 4096,
		VersionFileExists: true);
}
