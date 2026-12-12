using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-57 / T-58 防回归：<c>AiDiagnoseService.SendWithRetryOverrideForTest</c> 是**进程级静态 seam**。
///
/// 背景（a5b6ef4 首次全量 2 红）：<see cref="AiDispatchMetadataTests"/>、
/// <see cref="AiDiagnoseReleaseSafetyTests"/>、<see cref="AiCancelAndRedirectTests"/>
/// 三个类都会写这个静态委托却没有 [Collection] 隔离；xUnit 默认并行跑不同测试类，
/// 一个类的 fake handler 会被另一个类覆盖/清空。
///
/// 守卫（T-58 P3 收紧）：
///   1. 三个已知使用者必须在**同一个**串行 collection 里；
///   2. 该 collection 的定义必须 <c>DisableParallelization = true</c>；
///   3. **逐类扫描全部测试文件**（不再整文件跳过已知三文件）：任何类只要写 seam
///      就必须声明同一个 collection；
///   4. 扫描器本身用合成反例自检（缺失/错集合/同文件另一类不误伤），防止守卫空转。
/// </summary>
public sealed class AiStaticSeamCollectionGuardTests
{
	private static readonly Type[] KnownUsers =
	{
		typeof(AiDispatchMetadataTests),
		typeof(AiDiagnoseReleaseSafetyTests),
		typeof(AiCancelAndRedirectTests),
	};

	internal const string SeamAssignment = "SendWithRetryOverrideForTest =";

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
	public void SharedCollection_DisablesParallelization()
	{
		string shared = CollectionNameOf(KnownUsers[0]);
		Assert.False(string.IsNullOrEmpty(shared), "已知使用者没有 collection，先修第一条守卫");

		CollectionDefinitionAttribute? definition = FindCollectionDefinition(shared);
		Assert.NotNull(definition);
		Assert.True(definition!.DisableParallelization,
			$"collection \"{shared}\" 必须 [CollectionDefinition(..., DisableParallelization = true)]：" +
			"否则它仍可能与其他 collection 并行，静态 seam 会被并行测试污染");
	}

	[Fact]
	public void EverySeamUserClass_DeclaresTheSameSerialCollection()
	{
		string shared = CollectionNameOf(KnownUsers[0]);
		Assert.False(string.IsNullOrEmpty(shared), "已知使用者没有 collection，先修第一条守卫");

		string dir = TestsDirectory();
		Assert.True(Directory.Exists(dir), "找不到测试目录：" + dir);
		string self = nameof(AiStaticSeamCollectionGuardTests) + ".cs";

		var offenders = new List<string>();
		foreach (string file in Directory.EnumerateFiles(dir, "*.cs", SearchOption.TopDirectoryOnly))
		{
			// 只跳过守卫自己（它的常量里含 seam 字样）；已知三文件**不再整文件跳过**。
			if (string.Equals(Path.GetFileName(file), self, StringComparison.Ordinal)) continue;

			string text = File.ReadAllText(file);
			if (!text.Contains(SeamAssignment, StringComparison.Ordinal)) continue;

			foreach (string name in SeamClassesWithoutCollection(text, shared))
			{
				offenders.Add(Path.GetFileName(file) + "#" + name);
			}
		}

		Assert.True(offenders.Count == 0,
			"这些测试类在写进程级 seam `AiDiagnoseService.SendWithRetryOverrideForTest`，" +
			"必须声明 [Collection(\"" + shared + "\")]：" + string.Join("、", offenders));
	}

	/// <summary>
	/// 逐类扫描：返回“写 seam 但没有声明期望 collection”的类名。
	/// 抽成 internal 静态方法，便于合成反例自检（守卫本身不空转）。
	/// </summary>
	internal static IReadOnlyList<string> SeamClassesWithoutCollection(string sourceText, string expectedCollection)
	{
		string expectedAttribute = "[Collection(\"" + expectedCollection + "\")]";
		var offenders = new List<string>();
		foreach (var (name, attributes, body) in CollectionGuardTests.SplitClasses(sourceText))
		{
			if (!body.Contains(SeamAssignment, StringComparison.Ordinal)) continue;
			if (!attributes.Contains(expectedAttribute, StringComparison.Ordinal)) offenders.Add(name);
		}
		return offenders;
	}

	[Fact]
	public void Scanner_SyntheticCases_DetectMissingAndWrongCollection_WithoutFalsePositives()
	{
		const string seam = "AiDiagnoseService.SendWithRetryOverrideForTest = null;";

		string compliant = "[Collection(\"LocalApiService\")]\n"
			+ "public class Compliant\n{\n\tvoid Run() { " + seam + " }\n}\n";
		Assert.Empty(SeamClassesWithoutCollection(compliant, "LocalApiService"));

		string missing = "public class Missing\n{\n\tvoid Run() { " + seam + " }\n}\n";
		Assert.Equal(new[] { "Missing" }, SeamClassesWithoutCollection(missing, "LocalApiService").ToArray());

		string wrong = "[Collection(\"Other\")]\n"
			+ "public class Wrong\n{\n\tvoid Run() { " + seam + " }\n}\n";
		Assert.Equal(new[] { "Wrong" }, SeamClassesWithoutCollection(wrong, "LocalApiService").ToArray());

		// 同文件多类：只有写 seam 的那个需要 collection，另一个不得被误伤
		string mixed = compliant + "\npublic class NoSeam\n{\n\tvoid Run() { }\n}\n";
		Assert.Empty(SeamClassesWithoutCollection(mixed, "LocalApiService"));
	}

	private static CollectionDefinitionAttribute? FindCollectionDefinition(string name)
	{
		foreach (Type type in typeof(AiStaticSeamCollectionGuardTests).Assembly.GetTypes())
		{
			foreach (CustomAttributeData data in type.GetCustomAttributesData())
			{
				if (data.AttributeType != typeof(CollectionDefinitionAttribute)) continue;
				string? declared = data.ConstructorArguments.FirstOrDefault().Value as string;
				if (string.Equals(declared, name, StringComparison.Ordinal))
				{
					return type.GetCustomAttribute<CollectionDefinitionAttribute>();
				}
			}
		}
		return null;
	}

	private static string TestsDirectory() => Path.GetFullPath(Path.Combine(
		AppContext.BaseDirectory, "..", "..", "..", "..", "PineglowLauncher.Tests"));
}
