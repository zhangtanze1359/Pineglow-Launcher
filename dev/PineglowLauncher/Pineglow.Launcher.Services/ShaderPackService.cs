using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

public sealed class ShaderPackService
{
	private readonly string _defaultGameDirectory;

	public ShaderPackService(string defaultGameDirectory)
	{
		_defaultGameDirectory = (string.IsNullOrWhiteSpace(defaultGameDirectory) ? PlatformPaths.GetDefaultMinecraftDirectory() : defaultGameDirectory);
	}

	public string GetDirectory(GameInstance instance) =>
		PackStorage.ResolveDirectory(instance, _defaultGameDirectory, "shaderpacks", "当前实例游戏目录为空。");

	public List<ShaderPackInfo> GetPacks(GameInstance instance)
	{
		string directory = GetDirectory(instance);
		Directory.CreateDirectory(directory);
		return (from path in Directory.EnumerateFiles(directory, "*.zip")
			select new FileInfo(path) into file
			select new ShaderPackInfo
			{
				FileName = file.Name,
				FullPath = file.FullName,
				SizeText = PackStorage.FormatSize(file.Length)
			}).OrderBy<ShaderPackInfo, string>((ShaderPackInfo pack) => pack.FileName, StringComparer.OrdinalIgnoreCase).ToList();
	}

	public string Import(GameInstance instance, string sourcePath)
	{
		if (!File.Exists(sourcePath))
		{
			throw new FileNotFoundException("Shader 文件不存在。", sourcePath);
		}
		if (!sourcePath.EndsWith(".zip", StringComparison.OrdinalIgnoreCase))
		{
			throw new InvalidOperationException("Shader 必须是 .zip 文件。");
		}
		string directory = GetDirectory(instance);
		Directory.CreateDirectory(directory);
		string text = PackStorage.AvailablePath(directory, Path.GetFileName(sourcePath), ".zip", "同名 Shader 文件过多。");
		File.Copy(sourcePath, text);
		return text;
	}

	public void Delete(ShaderPackInfo pack)
	{
		if (!pack.FullPath.EndsWith(".zip", StringComparison.OrdinalIgnoreCase))
		{
			throw new InvalidOperationException("只能删除 Shader zip 文件。");
		}
		File.Delete(pack.FullPath);
	}

	public void OpenDirectory(GameInstance instance) => PackStorage.OpenDirectory(GetDirectory(instance));
}
