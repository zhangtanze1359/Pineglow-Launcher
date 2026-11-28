namespace Pineglow.Launcher.Services;

/// <summary>
/// 下载进度。Percentage 仍是整体阶段进度；DownloadedBytes / TotalBytes 用于界面显示
/// "已下 / 总量"、速度和剩余时间。TotalBytes 在元数据齐全前可能为 0（未知），
/// 界面不得把"未知"画成 0%。
/// </summary>
public sealed record MinecraftDownloadProgress(
	string Message,
	double Percentage,
	long DownloadedBytes = 0,
	long TotalBytes = 0);
