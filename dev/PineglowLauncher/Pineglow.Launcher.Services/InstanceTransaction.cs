using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Pineglow.Launcher.Services;

public sealed record InstanceTransactionResult(bool Committed, int Added, int Modified, int Removed, int Unchanged, string SnapshotId, IReadOnlyList<string> ChangedPaths);

public sealed class InstanceTransactionException : Exception
{
	public bool RolledBack { get; }
	public InstanceTransactionException(string message, bool rolledBack, Exception? inner = null) : base(message, inner) { RolledBack = rolledBack; }
}

/// <summary>
/// W2-3 第二阶段：真实落盘的实例事务应用（staging 恢复点 + 逐文件原子替换 + 失败整体回滚）。
/// 先把实例当前文件完整快照到 snapshotRoot/&lt;snapshotId&gt;（含 manifest.json），再按目标快照新增/修改/删除；
/// 任一写入或钩子失败时按恢复点还原所有已触碰文件（新增的删除、修改/删除的原样拷回），旧实例保持可启动。
/// 仅处理普通文件（发现重解析点直接拒绝）；不跨卷（恢复点建议放配置目录同卷以外也可，因为拷贝而非移动）。
/// </summary>
public static class InstanceTransaction
{
	private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase, WriteIndented = true, IncludeFields = false };

	public static InstanceTransactionResult Apply(string instanceRoot, IReadOnlyDictionary<string, byte[]> desiredFiles, string snapshotRoot, string snapshotId, Action<string>? afterEachStep = null)
	{
		if (string.IsNullOrWhiteSpace(instanceRoot) || string.IsNullOrWhiteSpace(snapshotRoot)) throw new ArgumentException("实例目录与恢复点目录不能为空");
		if (string.IsNullOrWhiteSpace(snapshotId) || snapshotId.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0) throw new ArgumentException("snapshotId 非法", nameof(snapshotId));
		string root = Path.GetFullPath(instanceRoot);
		if (!Directory.Exists(root)) throw new DirectoryNotFoundException("实例目录不存在：" + root);
		string snapRoot = Path.GetFullPath(snapshotRoot);
		if (snapRoot.StartsWith(root + Path.DirectorySeparatorChar, PathComparison())) throw new ArgumentException("恢复点目录不能位于实例目录内部");

		Dictionary<string, byte[]> desired = new(StringComparer.Ordinal);
		foreach (KeyValuePair<string, byte[]> kv in desiredFiles ?? throw new ArgumentNullException(nameof(desiredFiles)))
		{
			string path = InstanceChangePlanner.NormalizePath(kv.Key);
			if (kv.Value == null) throw new ArgumentException("目标文件内容不能为 null：" + path);
			if (!desired.TryAdd(path, kv.Value)) throw new ArgumentException("目标快照路径重复：" + path);
		}
		Dictionary<string, string> originals = Directory.EnumerateFiles(root, "*", SearchOption.AllDirectories).ToDictionary(
			p => InstanceChangePlanner.NormalizePath(Path.GetRelativePath(root, p).Replace('\\', '/')),
			p => p, StringComparer.Ordinal);
		foreach (string p in originals.Values) RejectReparse(p);
		List<InstanceFileState> current = originals.Select(kv => StateOf(kv.Key, kv.Value)).OrderBy(s => s.RelativePath, StringComparer.Ordinal).ToList();
		List<InstanceFileState> desiredStates = desired.Select(kv => new InstanceFileState(kv.Key, kv.Value.LongLength, Sha(kv.Value))).OrderBy(s => s.RelativePath, StringComparer.Ordinal).ToList();
		InstanceChangePlan plan = InstanceChangePlanner.Plan(current, desiredStates);
		string finalSnap = Path.Combine(snapRoot, snapshotId);
		if (Directory.Exists(finalSnap) || File.Exists(finalSnap)) throw new IOException("恢复点已存在：" + finalSnap);

		// 1) staging 恢复点：完整拷贝当前实例 + manifest，完成后原子改名；失败不留半截恢复点。
		Directory.CreateDirectory(snapRoot);
		string stageSnap = finalSnap + ".staging";
		try
		{
			if (Directory.Exists(stageSnap)) Directory.Delete(stageSnap, true);
			Directory.CreateDirectory(stageSnap);
			foreach (KeyValuePair<string, string> kv in originals) CopyInto(stageSnap, kv.Key, File.ReadAllBytes(kv.Value));
			File.WriteAllText(Path.Combine(stageSnap, "manifest.json"), JsonSerializer.Serialize(new { schemaVersion = 1, snapshotId, createdAt = DateTimeOffset.UtcNow, files = current }, JsonOpts), new UTF8Encoding(false));
			Directory.Move(stageSnap, finalSnap);
		}
		catch (Exception ex)
		{
			try { if (Directory.Exists(stageSnap)) Directory.Delete(stageSnap, true); } catch { }
			throw new InstanceTransactionException("恢复点创建失败：" + ex.Message, rolledBack: false, ex);
		}
		if (!plan.RequiresWrite) return new InstanceTransactionResult(true, 0, 0, 0, plan.Unchanged.Count, snapshotId, Array.Empty<string>());

		// 2) 应用变更：每文件先写同目录临时文件再覆盖/移动；删除直接删；每步后调用故障注入钩子。
		List<string> touched = new();
		try
		{
			foreach (string path in plan.Added.Concat(plan.Modified).OrderBy(p => p, StringComparer.Ordinal))
			{
				string target = Path.Combine(root, path.Replace('/', Path.DirectorySeparatorChar));
				Directory.CreateDirectory(Path.GetDirectoryName(target)!);
				string tmp = target + ".pg-new";
				File.WriteAllBytes(tmp, desired[path]);
				File.Move(tmp, target, overwrite: true);
				touched.Add(path);
				afterEachStep?.Invoke(path);
			}
			foreach (string path in plan.Removed.OrderBy(p => p, StringComparer.Ordinal))
			{
				File.Delete(Path.Combine(root, path.Replace('/', Path.DirectorySeparatorChar)));
				touched.Add(path);
				afterEachStep?.Invoke(path);
			}
		}
		catch (Exception ex)
		{
			bool ok = true;
			foreach (string path in touched.AsEnumerable().Reverse())
			{
				try
				{
					string target = Path.Combine(root, path.Replace('/', Path.DirectorySeparatorChar));
					string saved = Path.Combine(finalSnap, path.Replace('/', Path.DirectorySeparatorChar));
					if (File.Exists(saved)) { Directory.CreateDirectory(Path.GetDirectoryName(target)!); File.Copy(saved, target, overwrite: true); } // 拷贝而非移动：恢复点必须原样保留
					else if (File.Exists(target)) File.Delete(target);
				}
				catch { ok = false; }
			}
			throw new InstanceTransactionException("应用事务失败" + (ok ? "，已回滚到恢复点 " : "，回滚未能完全恢复，请用恢复点手动还原 ") + snapshotId + "：" + ex.Message, ok, ex);
		}

		return new InstanceTransactionResult(true, plan.Added.Count, plan.Modified.Count, plan.Removed.Count, plan.Unchanged.Count, snapshotId, plan.Added.Concat(plan.Modified).Concat(plan.Removed).ToList());
	}

	public sealed record InstanceRecoveryPoint(string SnapshotId, DateTimeOffset CreatedAt, int FileCount, long TotalBytes, bool Valid, string? Error);

	/// <summary>W2-3：只读快照当前实例为手动恢复点（不修改任何实例文件）；复用 Apply 的完整拷贝/manifest/原子改名/路径校验。</summary>
	public static InstanceTransactionResult CreateSnapshot(string instanceRoot, string snapshotRoot, string snapshotId)
	{
		if (string.IsNullOrWhiteSpace(instanceRoot)) throw new ArgumentException("实例目录不能为空", nameof(instanceRoot));
		string root = Path.GetFullPath(instanceRoot);
		if (!Directory.Exists(root)) throw new DirectoryNotFoundException("实例目录不存在：" + root);
		var desired = new Dictionary<string, byte[]>(StringComparer.Ordinal);
		foreach (string file in Directory.EnumerateFiles(root, "*", SearchOption.AllDirectories))
		{
			string rel = InstanceChangePlanner.NormalizePath(Path.GetRelativePath(root, file).Replace('\\', '/'));
			desired[rel] = File.ReadAllBytes(file);
		}
		return Apply(root, desired, snapshotRoot, snapshotId);
	}

	public sealed record InstanceLeftovers(IReadOnlyList<string> TempFiles, IReadOnlyList<string> StagingDirectories);

	/// <summary>第五阶段：扫描上次异常退出可能留下的实例内 *.pg-new 临时文件与恢复点根下 *.staging 未完成目录（只读，不删除）。</summary>
	public static InstanceLeftovers ScanLeftovers(string instanceRoot, string snapshotRoot)
	{
		var temps = new List<string>(); var stages = new List<string>();
		if (Directory.Exists(instanceRoot))
		{
			foreach (string f in Directory.EnumerateFiles(instanceRoot, "*.pg-new", SearchOption.AllDirectories).OrderBy(p => p, StringComparer.Ordinal))
				temps.Add(Path.GetRelativePath(instanceRoot, f).Replace('\\', '/'));
		}
		if (Directory.Exists(snapshotRoot))
		{
			foreach (string d in Directory.EnumerateDirectories(snapshotRoot, "*.staging").OrderBy(p => p, StringComparer.Ordinal))
				stages.Add(Path.GetFileName(d));
		}
		return new InstanceLeftovers(temps, stages);
	}

	/// <summary>清理实例内 *.pg-new 临时文件（不触碰任何正常文件；恢复点 staging 由 PruneSnapshots 或显式处理）；返回删除的相对路径。</summary>
	public static IReadOnlyList<string> CleanupTempFiles(string instanceRoot)
	{
		InstanceLeftovers found = ScanLeftovers(instanceRoot, string.Empty);
		var removed = new List<string>();
		foreach (string rel in found.TempFiles)
		{
			try { File.Delete(Path.Combine(instanceRoot, rel.Replace('/', Path.DirectorySeparatorChar))); removed.Add(rel); } catch { }
		}
		return removed;
	}

	/// <summary>第四阶段：列出恢复点（跳过 *.staging 未完成目录；按创建时间倒序，逐点校验完整性供 UI/API 展示）。</summary>
	public static IReadOnlyList<InstanceRecoveryPoint> ListSnapshots(string snapshotRoot)
	{
		var result = new List<InstanceRecoveryPoint>();
		if (!Directory.Exists(snapshotRoot)) return result;
		foreach (string dir in Directory.EnumerateDirectories(snapshotRoot))
		{
			string name = Path.GetFileName(dir);
			if (name.EndsWith(".staging", StringComparison.OrdinalIgnoreCase)) continue;
			bool valid = VerifySnapshot(dir, out string? error);
			DateTimeOffset created = DateTimeOffset.MinValue; int count = 0; long bytes = 0; string id = name;
			try
			{
				using JsonDocument doc = JsonDocument.Parse(File.ReadAllText(Path.Combine(dir, "manifest.json"), Encoding.UTF8));
				JsonElement rootEl = doc.RootElement;
				if (rootEl.TryGetProperty("snapshotId", out JsonElement idEl) && idEl.ValueKind == JsonValueKind.String) id = idEl.GetString() ?? name;
				if (rootEl.TryGetProperty("createdAt", out JsonElement atEl) && atEl.TryGetDateTimeOffset(out DateTimeOffset parsed)) created = parsed;
				if (rootEl.TryGetProperty("files", out JsonElement filesEl) && filesEl.ValueKind == JsonValueKind.Array)
				{
					foreach (JsonElement f in filesEl.EnumerateArray())
					{
						count++;
						if (f.TryGetProperty("size", out JsonElement sizeEl) && sizeEl.TryGetInt64(out long sz) && sz > 0) bytes += sz;
					}
				}
			}
			catch { /* 校验失败原因已由 VerifySnapshot 给出；这里保留目录名与 invalid 状态 */ }
			result.Add(new InstanceRecoveryPoint(id, created, count, bytes, valid, error));
		}
		return result.OrderByDescending(p => p.CreatedAt).ThenBy(p => p.SnapshotId, StringComparer.Ordinal).ToList();
	}

	/// <summary>
	/// 保留最新 keepNewest 个恢复点（按 ListSnapshots 顺序），protectedIds 中的恢复点永不删除；删除多余目录并清理遗留 *.staging 目录，返回被删除的目录名。
	/// </summary>
	public static IReadOnlyList<string> PruneSnapshots(string snapshotRoot, int keepNewest, IEnumerable<string>? protectedIds = null)
	{
		if (keepNewest < 0) throw new ArgumentOutOfRangeException(nameof(keepNewest));
		var keep = new HashSet<string>(protectedIds ?? Array.Empty<string>(), StringComparer.Ordinal);
		IReadOnlyList<InstanceRecoveryPoint> all = ListSnapshots(snapshotRoot);
		List<string> remove = all.Skip(Math.Min(keepNewest, all.Count)).Where(p => !keep.Contains(p.SnapshotId)).Select(p => p.SnapshotId).Distinct().ToList();
		var removed = new List<string>();
		if (!Directory.Exists(snapshotRoot)) return removed;
		foreach (string dir in Directory.EnumerateDirectories(snapshotRoot))
		{
			string name = Path.GetFileName(dir);
			if (name.EndsWith(".staging", StringComparison.OrdinalIgnoreCase) || remove.Contains(name))
			{
				try { Directory.Delete(dir, recursive: true); removed.Add(name); } catch { }
			}
		}
		return removed;
	}

	/// <summary>校验恢复点 manifest 与文件哈希（恢复前自证未损坏）。</summary>
	public static bool VerifySnapshot(string snapshotDir, out string? error)
	{
		error = null;
		try
		{
			string manifestPath = Path.Combine(snapshotDir, "manifest.json");
			using JsonDocument doc = JsonDocument.Parse(File.ReadAllText(manifestPath, Encoding.UTF8));
			foreach (JsonElement f in doc.RootElement.GetProperty("files").EnumerateArray())
			{
				string rel = InstanceChangePlanner.NormalizePath(f.GetProperty("relativePath").GetString());
				string full = Path.Combine(snapshotDir, rel.Replace('/', Path.DirectorySeparatorChar));
				if (!File.Exists(full)) { error = "恢复点缺少文件：" + rel; return false; }
				InstanceFileState actual = StateOf(rel, full);
				if (actual.Size != f.GetProperty("size").GetInt64() || !string.Equals(actual.Sha256, f.GetProperty("sha256").GetString(), StringComparison.OrdinalIgnoreCase)) { error = "恢复点文件哈希不符：" + rel; return false; }
			}
			return true;
		}
		catch (Exception ex) { error = ex.Message; return false; }
	}

	/// <summary>
	/// 第三阶段：一键恢复到历史恢复点。先 VerifySnapshot 自证快照完整，再把快照内文件（排除 manifest.json）作为目标快照调用 Apply——
	/// 当前状态会先被保存到 preRestoreSnapshotRoot/preRestoreSnapshotId，因此恢复动作本身也可再回滚；失败沿用 Apply 的回滚语义。
	/// </summary>
	public static InstanceTransactionResult Restore(string snapshotDir, string instanceRoot, string preRestoreSnapshotRoot, string preRestoreSnapshotId, Action<string>? afterEachStep = null)
	{
		if (!VerifySnapshot(snapshotDir, out string? error)) throw new InvalidOperationException("恢复点校验失败，拒绝恢复：" + error);
		string snapFull = Path.GetFullPath(snapshotDir);
		Dictionary<string, byte[]> desired = new(StringComparer.Ordinal);
		foreach (string file in Directory.EnumerateFiles(snapFull, "*", SearchOption.AllDirectories))
		{
			string rel = InstanceChangePlanner.NormalizePath(Path.GetRelativePath(snapFull, file).Replace('\\', '/'));
			if (rel == "manifest.json") continue;
			desired[rel] = File.ReadAllBytes(file);
		}
		return Apply(instanceRoot, desired, preRestoreSnapshotRoot, preRestoreSnapshotId, afterEachStep);
	}

	private static void CopyInto(string baseDir, string relative, byte[] bytes)
	{
		string target = Path.Combine(baseDir, relative.Replace('/', Path.DirectorySeparatorChar));
		Directory.CreateDirectory(Path.GetDirectoryName(target)!);
		File.WriteAllBytes(target, bytes);
	}

	private static void RejectReparse(string path)
	{
		if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0) throw new IOException("拒绝跟随重解析点/符号链接：" + path);
	}

	private static InstanceFileState StateOf(string relative, string fullPath) => new(relative, new FileInfo(fullPath).Length, Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(fullPath))).ToLowerInvariant());
	private static InstanceFileState StateOf(string relative, byte[] bytes) => new(relative, bytes.LongLength, Sha(bytes));
	private static string Sha(byte[] bytes) => Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
	private static StringComparison PathComparison() => OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
}
