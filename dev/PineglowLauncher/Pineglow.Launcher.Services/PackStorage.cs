using System;
using System.Diagnostics;
using System.IO;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// Shared on-disk primitives for <c>.zip</c> content packs (resource packs and shader packs).
///
/// Why this module exists: ResourcePackService and ShaderPackService each carried their own
/// copy of size formatting, collision-safe target naming, directory resolution and
/// "open in explorer". Those are the same four rules twice — deleting either service would
/// just move the duplication to its caller. Concentrating them here gives one place to change
/// and one place to test. The per-kind services stay deep behind a small interface; only the
/// kind-specific labels and error wording remain in them.
/// </summary>
internal static class PackStorage
{
	/// <summary>Resolve the pack directory for an instance, falling back to the configured default root.</summary>
	internal static string ResolveDirectory(
		GameInstance instance, string defaultGameDirectory, string subfolder, string emptyMessage)
	{
		string root = string.IsNullOrWhiteSpace(instance.GameDirectory)
			? defaultGameDirectory
			: instance.GameDirectory;
		if (string.IsNullOrWhiteSpace(root))
		{
			throw new InvalidOperationException(emptyMessage);
		}

		return Path.Combine(root, subfolder);
	}

	/// <summary>Pick a non-colliding target name: <c>name.zip</c>, then <c>name (1).zip</c>, …</summary>
	internal static string AvailablePath(
		string directory, string fileName, string extension, string tooManyMessage)
	{
		string candidate = Path.Combine(directory, fileName);
		if (!File.Exists(candidate))
		{
			return candidate;
		}

		string stem = Path.GetFileNameWithoutExtension(fileName);
		for (int i = 1; i < 1000; i++)
		{
			candidate = Path.Combine(directory, $"{stem} ({i}){extension}");
			if (!File.Exists(candidate))
			{
				return candidate;
			}
		}

		throw new IOException(tooManyMessage);
	}

	internal static string FormatSize(long bytes)
	{
		string[] units = { "B", "KB", "MB", "GB" };
		double value = bytes;
		int index = 0;
		while (value >= 1024.0 && index < units.Length - 1)
		{
			value /= 1024.0;
			index++;
		}

		if (index == 0)
		{
			return $"{bytes} B";
		}

		return $"{value:0.##} {units[index]}";
	}

	internal static void OpenDirectory(string directory)
	{
		Directory.CreateDirectory(directory);
		try
		{
			if (OperatingSystem.IsWindows())
			{
				Process.Start("explorer.exe", directory);
			}
			else if (OperatingSystem.IsMacOS())
			{
				Process.Start("open", directory);
			}
			else
			{
				Process.Start("xdg-open", directory);
			}
		}
		catch (Exception ex)
		{
			throw new InvalidOperationException("无法打开资源包文件夹。" + ex.Message, ex);
		}
	}
}
