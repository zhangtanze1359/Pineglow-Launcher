using System.Collections.Generic;

namespace Pineglow.Launcher.Services;

/// <summary>
/// T-64：GraphicsApiCurrent 非空时表示已命中「26.4 + Default/Vulkan」归因，
/// 值是归一化后的当前图形 API（default / vulkan），供前端渲染一键切换入口。
/// </summary>
public sealed record CrashAnalysis(string Summary, IReadOnlyList<string> Suggestions, string? SourceFile, string? GraphicsApiCurrent = null);
