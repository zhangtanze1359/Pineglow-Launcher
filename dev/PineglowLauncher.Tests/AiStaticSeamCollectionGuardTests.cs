using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-57 防回归：<c>AiDiagnoseService.SendWithRetryOverrideForTest</c> 是**进程级静态 seam**。
///
/// 背景（a5b6ef4 首次全量 2 红）：<see cref="AiDispatchMetadataTests"/>、
/// <see cref="AiDiagnoseReleaseSafetyTests"/>、<see cref="AiCancelAndRedirectTests"/>
/// 三个类都会写这个静态委托，但都没有 [Collection] 隔离；xUnit 默认并行跑不同测试类，
/// 一个类的 fake handler 会被另一个类覆盖/清空，表现为偶发 502 / 元数据缺失。
///
/// 两条守卫：
///   1. 三个已知使用者必须在**同一个**串行 collection 里；
///   2. 其他写这个 seam 的测试类也必须声明同一个 collection
///      （已有：DiagnosticBenchmarkTests、DiagnosticReportTests，本就在 LocalApiService）。
/// </summary>
public sealed class AiStaticSeamCollectionGuardTests
{
	private static readonly Type[] KnownUsers =
	{
		typeof(AiDispatchMetadataTests),
		typeof(AiDiagnoseReleaseSafetyTests),
		typeof(AiCancelAndRedirectTests),
	};

	private const string SeamAssignment = "SendWithRetryOverrideForTest =";

	private static string CollectionNameOf(Type type)
	{
		// CollectionAttribute 在 xUnit 2.9.3 上不暴露 Name 属性；从 CustomAttributeData
		// 的构造参数取（这就是 [Collection("...")] 里的字符串）。
		return type.GetCustomAttributesData()
			.FirstOrDefault(a => a.AttributeType == typeof(CollectionAttribute))
			?.ConstructorArguments.FirstOrDefault().Value as string ?? string.Empty;
	}

	[Fact]
	public void SeamUsers_ShareOneSerialCollection()
	{
		string[] names = KnownUsers.Select(CollectionNameOf).ToArray();

		Assert.DoesNotContain(names, string.IsNullOrEmpty);
		Assert.Single(names.Distinct());
	}

	[Fact]
	public void EverySeamUserClass_DeclaresTheSameSerialCollection()
	{
		string shared = CollectionNameOf(KnownUsers[0]);
		Assert.False(string.IsNullOrEmpty(shared), "已知使用者没有 collection，先修第一条守卫");

		string dir = TestsDirectory();
		Assert.True(Directory.Exists(dir), "找不到测试目录：" + dir);
		string[] knownFiles = KnownUsers.Select(t => t.Name + ".cs").ToArray();
		string self = nameof(AiStaticSeamCollectionGuardTests) + ".cs";
		string expectedAttribute = "[Collection(\"" + shared + "\")]";

		var offenders = new List<string>();
		foreach (string file in Directory.EnumerateFiles(dir, "*.cs", SearchOption.TopDirectoryOnly))
		{
			string fileName = Path.GetFileName(file);
			if (knownFiles.Contains(fileName, StringComparer.Ordinal) || fileName == self) continue;

			string text = File.ReadAllText(file);
			if (!text.Contains(SeamAssignment, StringComparison.Ordinal)) continue;

			// 按类切分：同一个文件里可能只有其中一个类用 seam（UpdateManifestFallbackTests 那种情况）。
			foreach (var (name, attributes, body) in CollectionGuardTests.SplitClasses(text))
			{
				if (!body.Contains(SeamAssignment, StringComparison.Ordinal)) continue;
				if (!attributes.Contains(expectedAttribute, StringComparison.Ordinal))
				{
					offenders.Add(fileName + "#" + name);
				}
			}
		}

		Assert.True(offenders.Count == 0,
			"这些测试类也在写进程级 seam `AiDiagnoseService.SendWithRetryOverrideForTest`，" +
			"必须与已知使用者同一个串行 collection（" + shared + "）：" + string.Join("、", offenders));
	}

	private static string TestsDirectory() => Path.GetFullPath(Path.Combine(
		AppContext.BaseDirectory, "..", "..", "..", "..", "PineglowLauncher.Tests"));
}
