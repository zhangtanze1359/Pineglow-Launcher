using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-20 / #20：<c>LoaderInstallHelper.ProcessRunnerForTest</c> 是进程级静态 seam。
/// 写入者（当前是 <see cref="InstallerCliFallbackTests"/>）必须与同样经
/// <c>LoaderInstallerService</c>/<c>LoaderInstallHelper</c> 运行安装器的测试
/// （例如 <see cref="LoaderInstallerContractTests"/>）放在同一个
/// <c>DisableParallelization = true</c> 的 collection 内，否则 fake 进程运行器会在
/// 并行测试中把其他安装器用例的断言抬高/改写（白砚 #19 复核时 C# 全量两次各红一条）。
/// </summary>
[CollectionDefinition("LoaderInstallHelperSeam", DisableParallelization = true)]
public sealed class LoaderInstallHelperSeamCollection
{
}

public sealed class LoaderInstallHelperStaticSeamGuardTests
{
	internal const string SeamAssignment = "LoaderInstallHelper.ProcessRunnerForTest =";
	internal const string SharedCollection = "LoaderInstallHelperSeam";

	private static readonly Type[] KnownUsers =
	{
		typeof(InstallerCliFallbackTests),
		typeof(LoaderInstallerContractTests),
	};

	private static string CollectionNameOf(Type type)
	{
		return type.GetCustomAttributesData()
			.FirstOrDefault(a => a.AttributeType == typeof(CollectionAttribute))
			?.ConstructorArguments.FirstOrDefault().Value as string ?? string.Empty;
	}

	[Fact]
	public void KnownSeamUsers_ShareOneSerialCollection()
	{
		string[] names = KnownUsers.Select(CollectionNameOf).ToArray();

		Assert.DoesNotContain(names, string.IsNullOrEmpty);
		Assert.All(names, n => Assert.Equal(SharedCollection, n));
		Assert.Single(names.Distinct());
	}

	[Fact]
	public void SharedCollection_DisablesParallelization()
	{
		CollectionDefinitionAttribute? definition = FindCollectionDefinition(SharedCollection);
		Assert.NotNull(definition);
		Assert.True(definition!.DisableParallelization,
			$"collection \"{SharedCollection}\" 必须 [CollectionDefinition(..., DisableParallelization = true)]：" +
			"否则静态 seam 仍可能与其他测试并行，安装器用例会被 fake 运行器污染");
	}

	[Fact]
	public void EverySeamWriterClass_DeclaresTheSameSerialCollection()
	{
		string dir = TestsDirectory();
		Assert.True(Directory.Exists(dir), "找不到测试目录：" + dir);
		string self = nameof(LoaderInstallHelperStaticSeamGuardTests) + ".cs";

		var offenders = new List<string>();
		foreach (string file in Directory.EnumerateFiles(dir, "*.cs", SearchOption.TopDirectoryOnly))
		{
			if (string.Equals(Path.GetFileName(file), self, StringComparison.Ordinal)) continue;
			string text = File.ReadAllText(file);
			if (!text.Contains(SeamAssignment, StringComparison.Ordinal)) continue;
			foreach (string name in SeamClassesWithoutCollection(text, SharedCollection))
			{
				offenders.Add(Path.GetFileName(file) + "#" + name);
			}
		}

		Assert.True(offenders.Count == 0,
			"这些测试类在写进程级 seam `LoaderInstallHelper.ProcessRunnerForTest`，" +
			"必须声明 [Collection(\"" + SharedCollection + "\")]：" + string.Join("、", offenders));
	}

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
		const string seam = "LoaderInstallHelper.ProcessRunnerForTest = null;";

		string compliant = "[Collection(\"" + SharedCollection + "\")]\n"
			+ "public class Compliant\n{\n\tvoid Run() { " + seam + " }\n}\n";
		Assert.Empty(SeamClassesWithoutCollection(compliant, SharedCollection));

		string missing = "public class Missing\n{\n\tvoid Run() { " + seam + " }\n}\n";
		Assert.Equal(new[] { "Missing" }, SeamClassesWithoutCollection(missing, SharedCollection).ToArray());

		string wrong = "[Collection(\"LocalApiService\")]\n"
			+ "public class Wrong\n{\n\tvoid Run() { " + seam + " }\n}\n";
		Assert.Equal(new[] { "Wrong" }, SeamClassesWithoutCollection(wrong, SharedCollection).ToArray());

		string mixed = compliant + "\npublic class NoSeam\n{\n\tvoid Run() { }\n}\n";
		Assert.Empty(SeamClassesWithoutCollection(mixed, SharedCollection));
	}

	private static CollectionDefinitionAttribute? FindCollectionDefinition(string name)
	{
		foreach (Type type in typeof(LoaderInstallHelperStaticSeamGuardTests).Assembly.GetTypes())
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
