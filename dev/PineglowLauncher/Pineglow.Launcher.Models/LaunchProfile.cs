namespace Pineglow.Launcher.Models;

public sealed class LaunchProfile
{
	/// <summary>启动来源实例 ID（可选；仅用于启动管线/进程对账的观测与登记，不参与游戏参数构建）。</summary>
	public string InstanceId { get; set; } = string.Empty;

	public string GameDirectory { get; set; }

	public string JavaPath { get; set; }

	public string VersionId { get; set; }

	public string PlayerName { get; set; }

	public int MaxMemoryMb { get; set; }

	public int WindowWidth { get; set; }

	public int WindowHeight { get; set; }

	public string ServerHost { get; set; } = string.Empty;

	public string ServerPort { get; set; } = "25565";

	public string AccountMode { get; set; } = "offline";

	public string PlayerUuid { get; set; } = string.Empty;

	public string AccessToken { get; set; } = "0";

	public string UserType { get; set; } = "legacy";

	public string ClientId { get; set; } = string.Empty;

	public string Xuid { get; set; } = string.Empty;

	public string CustomJvmArgs { get; set; } = string.Empty;

	public string CustomGameArgs { get; set; } = string.Empty;
}
