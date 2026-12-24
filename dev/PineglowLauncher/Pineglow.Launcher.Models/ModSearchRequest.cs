namespace Pineglow.Launcher.Models;

public sealed class ModSearchRequest
{
	public ModSource Source { get; set; }

	public string Query { get; set; } = string.Empty;

	public string MinecraftVersion { get; set; } = string.Empty;

	public string Loader { get; set; } = string.Empty;

	public string CurseForgeApiKey { get; set; } = string.Empty;

	public int Limit { get; set; } = 20;

	/// <summary>v1.6.7：列表分页偏移（0 起）。Modrinth 用 offset，CurseForge 用 index。</summary>
	public int Offset { get; set; }

	/// <summary>v1.6.7：排序口径 default / downloads / updated / newest / relevance。</summary>
	public string Sort { get; set; } = string.Empty;
}
