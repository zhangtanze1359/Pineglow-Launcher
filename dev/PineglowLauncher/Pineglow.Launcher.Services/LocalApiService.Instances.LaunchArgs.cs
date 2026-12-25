using System;

namespace Pineglow.Launcher.Services;

public static partial class LocalApiService
{
	/// <summary>追加一条 JVM 参数（去重空白，空则直接用新参数）。</summary>
	private static string AppendJvmArgument(string existing, string argument)
	{
		return string.IsNullOrWhiteSpace(existing) ? argument.Trim() : existing.Trim() + " " + argument.Trim();
	}
}
