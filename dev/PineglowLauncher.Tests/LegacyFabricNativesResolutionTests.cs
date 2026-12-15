using System;
using System.Text.Json;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// T-99：无 downloads 的 natives 库（Legacy Fabric 的 lwjgl-platform）按 natives 映射
/// 拼接 <name>-<classifier>.jar 与正确 Maven path；有 downloads 时保持原有优先级。
/// </summary>
public class LegacyFabricNativesResolutionTests
{
	private static JsonElement Parse(string json)
	{
		using JsonDocument doc = JsonDocument.Parse(json);
		return doc.RootElement.Clone();
	}

	private const string LegacyFabricPlatformJson =
		"{\"name\":\"org.lwjgl.lwjgl:lwjgl-platform:2.9.4+legacyfabric.18\","
		+ "\"url\":\"https://maven.legacyfabric.net/\","
		+ "\"extract\":{\"exclude\":[\"META-INF/\"]},"
		+ "\"natives\":{\"linux\":\"natives-linux\",\"osx\":\"natives-osx\",\"windows\":\"natives-windows\"}}";

	[Fact]
	public void RealLegacyFabricPlatformLibrary_NoDownloads_ResolvesNativeJarPathAndUrl()
	{
		JsonElement lib = Parse(LegacyFabricPlatformJson);
		string? classifier = MinecraftUtils.SelectNativeClassifier(lib);
		Assert.False(string.IsNullOrWhiteSpace(classifier));

		LoaderInstallHelper.LoaderArtifact? artifact = LoaderInstallHelper.ResolveLibraryArtifact(lib);
		Assert.NotNull(artifact);
		string expectedPath = "org/lwjgl/lwjgl/lwjgl-platform/2.9.4+legacyfabric.18/lwjgl-platform-2.9.4+legacyfabric.18-" + classifier + ".jar";
		Assert.Equal(expectedPath, artifact!.Value.Path);
		Assert.Equal("https://maven.legacyfabric.net/" + expectedPath, artifact.Value.Url);
		Assert.Null(artifact.Value.Sha1);
		Assert.DoesNotContain("/lwjgl-platform/2.9.4+legacyfabric.18/lwjgl-platform-2.9.4+legacyfabric.18.jar", artifact.Value.Url);
	}

	[Fact]
	public void NativesWithArchPlaceholder_ExpandsClassifier()
	{
		string os = PlatformPaths.GetOsRuleName();
		string json = "{\"name\":\"org.lwjgl.lwjgl:lwjgl-platform:2.9.4+legacyfabric.18\","
			+ "\"url\":\"https://maven.legacyfabric.net/\","
			+ "\"natives\":{\"" + os + "\":\"natives-" + os + "-${arch}\"}}";
		string expectedClassifier = "natives-" + os + "-" + (Environment.Is64BitOperatingSystem ? "64" : "32");
		LoaderInstallHelper.LoaderArtifact? artifact = LoaderInstallHelper.ResolveLibraryArtifact(Parse(json));
		Assert.NotNull(artifact);
		Assert.EndsWith("/lwjgl-platform-2.9.4+legacyfabric.18-" + expectedClassifier + ".jar", artifact!.Value.Path);
		Assert.EndsWith("/" + artifact.Value.Path, artifact.Value.Url);
		Assert.Contains("/org/lwjgl/lwjgl/lwjgl-platform/2.9.4+legacyfabric.18/", artifact.Value.Url);
	}

	[Fact]
	public void DownloadsClassifiers_StillTakesPrecedenceOverNativesMapping()
	{
		const string json = "{\"name\":\"org.lwjgl.lwjgl:lwjgl-platform:2.9.4\","
			+ "\"natives\":{\"windows\":\"natives-windows\",\"linux\":\"natives-linux\",\"osx\":\"natives-osx\"},"
			+ "\"downloads\":{\"classifiers\":{"
			+ "\"natives-windows\":{\"path\":\"org/lwjgl/lwjgl/lwjgl-platform/2.9.4/lwjgl-platform-2.9.4-natives-windows.jar\",\"url\":\"https://libraries.minecraft.net/dl/natives-windows.jar\",\"sha1\":\"aa\"},"
			+ "\"natives-linux\":{\"path\":\"org/lwjgl/lwjgl/lwjgl-platform/2.9.4/lwjgl-platform-2.9.4-natives-linux.jar\",\"url\":\"https://libraries.minecraft.net/dl/natives-linux.jar\",\"sha1\":\"bb\"},"
			+ "\"natives-osx\":{\"path\":\"org/lwjgl/lwjgl/lwjgl-platform/2.9.4/lwjgl-platform-2.9.4-natives-osx.jar\",\"url\":\"https://libraries.minecraft.net/dl/natives-osx.jar\",\"sha1\":\"cc\"}"
			+ "}}}";
		JsonElement lib = Parse(json);
		string? classifier = MinecraftUtils.SelectNativeClassifier(lib);
		LoaderInstallHelper.LoaderArtifact? artifact = LoaderInstallHelper.ResolveLibraryArtifact(lib);
		Assert.NotNull(artifact);
		Assert.Equal("https://libraries.minecraft.net/dl/" + classifier + ".jar", artifact!.Value.Url);
		Assert.Equal("org/lwjgl/lwjgl/lwjgl-platform/2.9.4/lwjgl-platform-2.9.4-" + classifier + ".jar", artifact.Value.Path);
	}

	[Fact]
	public void DownloadsArtifact_StillTakesPrecedenceOverNativesMapping()
	{
		const string json = "{\"name\":\"com.example:lib:1.0\",\"url\":\"https://example.invalid/maven/\","
			+ "\"natives\":{\"windows\":\"natives-windows\",\"linux\":\"natives-linux\",\"osx\":\"natives-osx\"},"
			+ "\"downloads\":{\"artifact\":{\"path\":\"com/example/lib/1.0/lib-1.0.jar\",\"url\":\"https://cdn.example.invalid/lib-1.0.jar\",\"sha1\":\"dd\"}}}";
		LoaderInstallHelper.LoaderArtifact? artifact = LoaderInstallHelper.ResolveLibraryArtifact(Parse(json));
		Assert.NotNull(artifact);
		Assert.Equal("https://cdn.example.invalid/lib-1.0.jar", artifact!.Value.Url);
		Assert.Equal("com/example/lib/1.0/lib-1.0.jar", artifact.Value.Path);
	}

	[Fact]
	public void EmptyDownloads_WithNatives_FallsBackToClassifiedPath()
	{
		JsonElement lib = Parse(
			"{\"name\":\"org.lwjgl.lwjgl:lwjgl-platform:2.9.4+legacyfabric.18\","
			+ "\"url\":\"https://maven.legacyfabric.net/\",\"downloads\":{},"
			+ "\"natives\":{\"windows\":\"natives-windows\",\"linux\":\"natives-linux\",\"osx\":\"natives-osx\"}}");
		string? classifier = MinecraftUtils.SelectNativeClassifier(lib);
		LoaderInstallHelper.LoaderArtifact? artifact = LoaderInstallHelper.ResolveLibraryArtifact(lib);
		Assert.NotNull(artifact);
		Assert.EndsWith("-" + classifier + ".jar", artifact!.Value.Path);
	}

	[Fact]
	public void NativesForOtherOsOnly_KeepsBaseUrlFallback()
	{
		string current = PlatformPaths.GetOsRuleName();
		string other = current == "windows" ? "linux" : "windows";
		JsonElement lib = Parse(
			"{\"name\":\"com.example:only-other-os:1.0\",\"url\":\"https://example.invalid/repo/\","
			+ "\"natives\":{\"" + other + "\":\"natives-" + other + "\"}}");
		Assert.Null(MinecraftUtils.SelectNativeClassifier(lib));
		LoaderInstallHelper.LoaderArtifact? artifact = LoaderInstallHelper.ResolveLibraryArtifact(lib);
		Assert.NotNull(artifact);
		Assert.Equal("https://example.invalid/repo/com/example/only-other-os/1.0/only-other-os-1.0.jar", artifact!.Value.Url);
	}

	[Fact]
	public void MissingNameOrUrl_ReturnsNull()
	{
		Assert.Null(LoaderInstallHelper.ResolveLibraryArtifact(Parse("{\"url\":\"https://x/\"}")));
		Assert.Null(LoaderInstallHelper.ResolveLibraryArtifact(Parse("{\"name\":\"a:b:1\",\"natives\":{\"windows\":\"natives-windows\"}}")));
	}

	[Fact]
	public void BuildClassifiedMavenPath_AppendsClassifierToFilename()
	{
		Assert.Equal(
			"org/lwjgl/lwjgl/lwjgl-platform/2.9.4+legacyfabric.18/lwjgl-platform-2.9.4+legacyfabric.18-natives-windows.jar",
			LoaderInstallHelper.BuildClassifiedMavenPath("org.lwjgl.lwjgl:lwjgl-platform:2.9.4+legacyfabric.18", "natives-windows"));
	}
}
