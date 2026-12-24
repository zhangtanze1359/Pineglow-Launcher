using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace Pineglow.Launcher.Services;

/// <summary>
/// W2-4 第五阶段：逐参构建启动参数（ArgumentList 语义，不经 shell 拼接/解释）。
/// 用户自定义 JVM/游戏参数按引号规则拆成独立参数；禁止换行/回车与控制字符，避免伪造额外参数或注入 shell 元字符。
/// 纯函数，不启动进程。
/// </summary>
public static class LaunchArgumentBuilder
{
	public static IReadOnlyList<string> Build(int maxMemoryMb, int windowWidth, int windowHeight, string? customJvmArgs = null, string? customGameArgs = null)
	{
		if (maxMemoryMb < 1 || maxMemoryMb > 1048576) throw new ArgumentOutOfRangeException(nameof(maxMemoryMb));
		if (windowWidth < 1 || windowHeight < 1) throw new ArgumentOutOfRangeException(nameof(windowWidth));
		var args = new List<string> { "-Xmx" + maxMemoryMb.ToString(CultureInfo.InvariantCulture) + "m" };
		args.AddRange(SplitArguments(customJvmArgs));
		args.Add("--width");
		args.Add(windowWidth.ToString(CultureInfo.InvariantCulture));
		args.Add("--height");
		args.Add(windowHeight.ToString(CultureInfo.InvariantCulture));
		args.AddRange(SplitArguments(customGameArgs));
		return args;
	}

	/// <summary>按空白分隔、支持单/双引号包裹（引号内空格保留）拆分为独立参数；不允许控制字符（换行/回车/Tab/NUL 等）或未闭合引号。</summary>
	public static IReadOnlyList<string> SplitArguments(string? commandLine)
	{
		var result = new List<string>();
		if (string.IsNullOrWhiteSpace(commandLine)) return result;
		foreach (char c in commandLine)
		{
			if (char.IsControl(c)) throw new ArgumentException("参数包含控制字符（换行/制表等）");
		}
		var current = new System.Text.StringBuilder();
		char quote = '\0';
		bool inToken = false;
		foreach (char c in commandLine)
		{
			if (quote != '\0')
			{
				if (c == quote) { quote = '\0'; continue; }
				current.Append(c); inToken = true; continue;
			}
			if (c == '"' || c == '\'') { quote = c; inToken = true; continue; }
			if (char.IsWhiteSpace(c))
			{
				if (inToken) { result.Add(current.ToString()); current.Clear(); inToken = false; }
				continue;
			}
			current.Append(c); inToken = true;
		}
		if (quote != '\0') throw new ArgumentException("参数引号未闭合");
		if (inToken) result.Add(current.ToString());
		return result;
	}
}
