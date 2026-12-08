using System;
using System.IO;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// S1-02：他家启动器实例识别。全部在临时目录里造真实布局，
/// 钉住「认得出哪个目录能接管、版本与加载器来自哪份元数据」。
/// </summary>
public sealed class LauncherInstanceScannerTests : IDisposable
{
	private readonly string _root;

	public LauncherInstanceScannerTests()
	{
		_root = Path.Combine(Path.GetTempPath(), "pg-launcher-scan-" + Guid.NewGuid().ToString("N").Substring(0, 8));
		Directory.CreateDirectory(_root);
	}

	public void Dispose()
	{
		try { Directory.Delete(_root, recursive: true); }
		catch { }
	}

	[Fact]
	public void ScanMultiMcFamily_Prism_ReadsFabricPackAndUsesInnerMinecraftFolder()
	{
		string instanceDir = Path.Combine(_root, "PrismLauncher", "instances", "生存");
		string gameDir = Path.Combine(instanceDir, ".minecraft");
		Directory.CreateDirectory(Path.Combine(gameDir, "mods"));
		Directory.CreateDirectory(Path.Combine(gameDir, "saves"));
		File.WriteAllText(Path.Combine(instanceDir, "instance.cfg"), "InstanceType=OneSix\r\nname=生存服\r\n");
		File.WriteAllText(Path.Combine(instanceDir, "mmc-pack.json"), """
			{ "formatVersion": 1, "components": [
				{ "uid": "net.minecraft", "version": "1.20.1", "important": true },
				{ "uid": "net.fabricmc.fabric-loader", "version": "0.15.11" }
			] }
			""");

		var found = LauncherInstanceScanner.ScanMultiMcFamily(Path.Combine(_root, "PrismLauncher"), LauncherInstanceScanner.KindPrism);

		DetectedLauncherInstance instance = Assert.Single(found);
		Assert.Equal(Path.GetFullPath(gameDir), instance.GameDirectory);
		Assert.Equal(LauncherInstanceScanner.KindPrism, instance.Kind);
		Assert.Equal("生存服", instance.InstanceName);
		Assert.Equal("1.20.1", instance.MinecraftVersion);
		Assert.Equal("Fabric", instance.LoaderType);
		Assert.Equal("0.15.11", instance.LoaderVersion);
	}

	[Fact]
	public void ScanMultiMcFamily_MultiMc_ReadsForgeComponents()
	{
		string instanceDir = Path.Combine(_root, "MultiMC", "instances", "forge-pack");
		Directory.CreateDirectory(Path.Combine(instanceDir, ".minecraft"));
		File.WriteAllText(Path.Combine(instanceDir, "mmc-pack.json"), """
			{ "components": [
				{ "uid": "net.minecraft", "version": "1.19.2" },
				{ "uid": "net.minecraftforge", "version": "43.3.5" }
			] }
			""");

		var found = LauncherInstanceScanner.ScanMultiMcFamily(Path.Combine(_root, "MultiMC"), LauncherInstanceScanner.KindMultiMc);

		DetectedLauncherInstance instance = Assert.Single(found);
		Assert.Equal("forge-pack", instance.InstanceName);
		Assert.Equal("Forge", instance.LoaderType);
		Assert.Equal("43.3.5", instance.LoaderVersion);
	}

	[Fact]
	public void ScanMultiMcFamily_SkipsInstanceNeverLaunched()
	{
		Directory.CreateDirectory(Path.Combine(_root, "MultiMC", "instances", "empty"));
		File.WriteAllText(Path.Combine(_root, "MultiMC", "instances", "empty", "mmc-pack.json"),
			"""{ "components": [ { "uid": "net.minecraft", "version": "1.21" } ] }""");

		var found = LauncherInstanceScanner.ScanMultiMcFamily(Path.Combine(_root, "MultiMC"), LauncherInstanceScanner.KindMultiMc);

		Assert.Empty(found);
	}

	[Fact]
	public void ScanModrinthProfiles_ReadsProfileMetadata()
	{
		string profileDir = Path.Combine(_root, "com.modrinth.theseus", "profiles", "冒险");
		Directory.CreateDirectory(Path.Combine(profileDir, "mods"));
		File.WriteAllText(Path.Combine(profileDir, "profile.json"), """
			{ "name": "冒险整合", "game_version": "1.20.4", "loader": "neoforge", "loader_version": "20.4.237" }
			""");

		var found = LauncherInstanceScanner.ScanModrinthProfiles(Path.Combine(_root, "com.modrinth.theseus"));

		DetectedLauncherInstance instance = Assert.Single(found);
		Assert.Equal(Path.GetFullPath(profileDir), instance.GameDirectory);
		Assert.Equal(LauncherInstanceScanner.KindModrinth, instance.Kind);
		Assert.Equal("冒险整合", instance.InstanceName);
		Assert.Equal("1.20.4", instance.MinecraftVersion);
		Assert.Equal("NeoForge", instance.LoaderType);
		Assert.Equal("20.4.237", instance.LoaderVersion);
	}

	[Fact]
	public void ScanModrinthProfiles_KeepsProfileWithGameFilesButNoManifest()
	{
		string profileDir = Path.Combine(_root, "com.modrinth.theseus", "profiles", "old");
		Directory.CreateDirectory(Path.Combine(profileDir, "saves"));

		var found = LauncherInstanceScanner.ScanModrinthProfiles(Path.Combine(_root, "com.modrinth.theseus"));

		DetectedLauncherInstance instance = Assert.Single(found);
		Assert.Equal("old", instance.InstanceName);
		Assert.Equal(string.Empty, instance.MinecraftVersion);
	}

	[Fact]
	public void ParseMmcPack_ToleratesBrokenJsonAndUnknownComponents()
	{
		Assert.Equal((string.Empty, string.Empty, string.Empty), LauncherInstanceScanner.ParseMmcPack("not json"));
		Assert.Equal((string.Empty, string.Empty, string.Empty), LauncherInstanceScanner.ParseMmcPack("""{ "components": "nope" }"""));

		var parsed = LauncherInstanceScanner.ParseMmcPack("""
			{ "components": [
				{ "uid": "org.quiltmc.quilt-loader", "version": "0.20.0" },
				{ "uid": "some.unknown.component", "version": "x" }
			] }
			""");
		Assert.Equal("Quilt", parsed.LoaderType);
		Assert.Equal("0.20.0", parsed.LoaderVersion);
		Assert.Equal(string.Empty, parsed.MinecraftVersion);
	}

	[Fact]
	public void ParseModrinthProfile_AcceptsObjectFormFields()
	{
		var parsed = LauncherInstanceScanner.ParseModrinthProfile("""
			{
				"name": "fabric-pack",
				"game_version": { "id": "1.21.1" },
				"loader": { "id": "fabric" },
				"loader_version": { "id": "0.16.9" }
			}
			""");

		Assert.Equal("1.21.1", parsed.MinecraftVersion);
		Assert.Equal("Fabric", parsed.LoaderType);
		Assert.Equal("0.16.9", parsed.LoaderVersion);
		Assert.Equal("fabric-pack", parsed.Name);
	}
}
