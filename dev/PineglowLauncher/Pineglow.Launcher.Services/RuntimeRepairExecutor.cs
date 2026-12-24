using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;

namespace Pineglow.Launcher.Services;

public sealed record RuntimeRepairFailure(string RelativePath, string Reason);
public sealed record RuntimeRepairResult(IReadOnlyList<string> Repaired, IReadOnlyList<string> Healthy, IReadOnlyList<RuntimeRepairFailure> Failed);

/// <summary>
/// W2-4 第六阶段：RuntimeRepair 执行器（只补 RuntimeRepairPlanner 判为缺失/损坏的运行文件）。
/// 每个文件先校验大小与 SHA-256 再写同目录临时文件并原子替换；不合法/失败的字节绝不落位；健康文件与清单外的用户文件一字节不碰。
/// 实际字节由调用方 fetch 提供（可接 ManagedDownloadClient/本地缓存），本类不触网。
/// </summary>
public static class RuntimeRepairExecutor
{
	private static string Sha(byte[] bytes) => Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();

	public static async Task<RuntimeRepairResult> RepairAsync(string runtimeRoot, IEnumerable<RuntimeFileExpectation>? expected, Func<RuntimeFileExpectation, CancellationToken, Task<byte[]?>> fetch, CancellationToken ct = default)
	{
		if (string.IsNullOrWhiteSpace(runtimeRoot)) throw new ArgumentException("运行目录不能为空", nameof(runtimeRoot));
		if (fetch == null) throw new ArgumentNullException(nameof(fetch));
		string root = Path.GetFullPath(runtimeRoot);
		Directory.CreateDirectory(root);
		var expList = (expected ?? Array.Empty<RuntimeFileExpectation>()).ToList();
		var actual = new Dictionary<string, (long Size, string Sha256)>(StringComparer.Ordinal);
		foreach (string file in Directory.EnumerateFiles(root, "*", SearchOption.AllDirectories))
		{
			string rel = Path.GetRelativePath(root, file).Replace('\\', '/');
			if (rel.EndsWith(".pg-repair", StringComparison.Ordinal)) continue;
			try
			{
				using FileStream fs = new(file, FileMode.Open, FileAccess.Read, FileShare.Read);
				string hash;
				using (SHA256 sha = SHA256.Create()) hash = Convert.ToHexString(sha.ComputeHash(fs)).ToLowerInvariant();
				actual[rel] = (fs.Length, hash);
			}
			catch (IOException) { /* 读不到的实际文件按缺失处理，尝试修复 */ }
		}
		RuntimeRepairPlan plan = RuntimeRepairPlanner.Plan(expList, actual);
		var byPath = expList.ToDictionary(e => InstanceChangePlanner.NormalizePath(e.RelativePath), e => e, StringComparer.Ordinal);
		var repaired = new List<string>(); var failed = new List<RuntimeRepairFailure>();
		foreach (string rel in plan.Missing.Concat(plan.Corrupt))
		{
			ct.ThrowIfCancellationRequested();
			RuntimeFileExpectation e = byPath[rel];
			string target = Path.Combine(root, rel.Replace('/', Path.DirectorySeparatorChar));
			string tmp = target + ".pg-repair";
			try
			{
				byte[]? bytes = await fetch(e, ct).ConfigureAwait(false);
				if (bytes == null) { failed.Add(new RuntimeRepairFailure(rel, "未获取到修复数据")); continue; }
				if (bytes.LongLength != e.Size) { failed.Add(new RuntimeRepairFailure(rel, $"大小不符：期望 {e.Size}，实际 {bytes.LongLength}")); continue; }
				if (!string.Equals(Sha(bytes), e.Sha256, StringComparison.OrdinalIgnoreCase)) { failed.Add(new RuntimeRepairFailure(rel, "SHA-256 校验不符")); continue; }
				Directory.CreateDirectory(Path.GetDirectoryName(target)!);
				await File.WriteAllBytesAsync(tmp, bytes, ct).ConfigureAwait(false);
				File.Move(tmp, target, overwrite: true);
				repaired.Add(rel);
			}
			catch (OperationCanceledException) { try { File.Delete(tmp); } catch { } throw; }
			catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidOperationException)
			{
				try { if (File.Exists(tmp)) File.Delete(tmp); } catch { }
				failed.Add(new RuntimeRepairFailure(rel, ex.Message));
			}
		}
		return new RuntimeRepairResult(repaired, plan.Healthy, failed);
	}
}
