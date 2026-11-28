using System;
using System.IO;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// The seam between "we have a downloaded zip on disk" and "it is installed into an instance".
/// Two adapters exist: <see cref="PackContentImporter"/> in production and a fake in tests,
/// so the seam is real, not hypothetical.
/// </summary>
public interface IPackContentImporter
{
	string Import(GameInstance instance, string sourceZipPath, ResourceContentKind kind, string defaultGameDirectory);
}

/// <summary>
/// Installs a downloaded <c>.zip</c> into the right kind-specific pack directory.
/// Owns the validate → resolve → collision → copy sequence; all four rules live in
/// <see cref="PackStorage"/> so this adapter stays thin and the behavior stays deep.
/// </summary>
public sealed class PackContentImporter : IPackContentImporter
{
	public string Import(GameInstance instance, string sourceZipPath, ResourceContentKind kind, string defaultGameDirectory)
	{
		if (string.IsNullOrWhiteSpace(sourceZipPath) || !File.Exists(sourceZipPath))
		{
			throw new FileNotFoundException("下载的资源包文件不存在。", sourceZipPath);
		}

		if (!sourceZipPath.EndsWith(".zip", StringComparison.OrdinalIgnoreCase))
		{
			throw new InvalidOperationException("只能导入 .zip 格式的资源文件。");
		}

		bool shader = kind == ResourceContentKind.Shader;
		string directory = PackStorage.ResolveDirectory(
			instance,
			defaultGameDirectory,
			shader ? "shaderpacks" : "resourcepacks",
			"当前实例的游戏目录为空，请先在设置页选择 .minecraft 目录。");
		Directory.CreateDirectory(directory);

		string target = PackStorage.AvailablePath(
			directory,
			Path.GetFileName(sourceZipPath),
			".zip",
			shader ? "同名 Shader 文件过多。" : "同名资源包文件过多，无法自动生成新文件名。");
		File.Copy(sourceZipPath, target, overwrite: false);
		return target;
	}
}
