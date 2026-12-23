using System.Collections.Generic;

namespace Pineglow.Launcher.Services;

/// <summary>
/// M2-1④：启动前自检的**结构化问题项**。
///
/// 由来（接口约束，见 v1.1.0 计划第三节）：
/// 原实现只返回 <c>errors</c> / <c>warnings</c> 两个中文字符串数组，前端要做
/// 「发现 Java 缺失 → 跳去选 Java」就只能去匹配中文文本，而计划明确禁止这种做法
/// （文案一改引导就失效，且中英文下必然错一半）。
///
/// 因此这里给每条问题加上三个机器可读字段：
///   <see cref="Code"/>     稳定问题码，用于日志/埋点/测试断言，**永不当文案用**；
///   <see cref="Severity"/> error | warning，决定是"拦住启动"还是"提示后可继续"；
///   <see cref="Action"/>   可选的处理动作标识，前端据此决定按钮去跳哪里。
///
/// 兼容性：<c>errors</c> / <c>warnings</c> 数组**原样保留**，只是内容改由本列表派生，
/// 保证旧前端（及任何按字符串处理的外部调用）行为不变。
/// </summary>
public sealed record PrelaunchIssue(
	string Code,
	string Severity,
	string Message,
	string? Action,
	string? ActionLabel)
{
	public const string SeverityError = "error";

	public const string SeverityWarning = "warning";

	public bool IsError => Severity == SeverityError;

	public static PrelaunchIssue Error(string code, string message, string? action = null, string? actionLabel = null) =>
		new PrelaunchIssue(code, SeverityError, message, action, actionLabel);

	public static PrelaunchIssue Warning(string code, string message, string? action = null, string? actionLabel = null) =>
		new PrelaunchIssue(code, SeverityWarning, message, action, actionLabel);
}

/// <summary>
/// 问题码常量。命名约定 <c>域.现象</c>，与 <see cref="PrelaunchActions"/> 一一对应。
/// 增加新问题时**必须**同时在这里登记，避免前端出现拼写漂移（测试会做白名单校验）。
/// </summary>
public static class PrelaunchIssueCodes
{
	public const string InstanceNoVersion = "instance.no-version";

	/// <summary>实例选了版本，但游戏目录里缺少该版本的 &lt;版本&gt;.json（从没装过或文件被删）。</summary>
	public const string VersionMissing = "version.missing";

	public const string JavaMissing = "java.missing";

	public const string JavaResolveFailed = "java.resolve-failed";

	public const string GameDirMissing = "gamedir.missing";

	public const string DiskLowSpace = "disk.low-space";

	public const string MemoryNearLimit = "memory.near-limit";

	/// <summary>VulkanMod 与 Iris/光影同时存在：Vulkan 渲染器下光影通常直接崩溃。</summary>
	public const string RendererVulkanShaderConflict = "renderer.vulkan-shader-conflict";

	/// <summary>T-64：26.4 默认 Vulkan 且崩溃后不自动降级；Iris/光影在 Vulkan 下静默不渲染。</summary>
	public const string RendererGraphicsApi264 = "renderer.graphics-api-26.4";

	/// <summary>T-65：实际将用的 Java 主版本低于目标要求（软提示，可一键自动下载正确版本）。</summary>
	public const string JavaTooOld = "java.too-old";

	/// <summary>Issue #7 #5：选中/将用的 Java 主版本与目标版本要求不一致（v1.6.2 起为硬拦截）。</summary>
	public const string JavaVersionMismatch = "java.version-mismatch";

	/// <summary>Issue #7 #3：assets/indexes 缺失或 objects 数量/抽样哈希不符合索引。</summary>
	public const string AssetsMissing = "assets.missing";

	public const string AssetsIndexMissing = "assets.index-missing";

	/// <summary>全部已知问题码。测试用它做「新增问题码必须登记」的门槛。</summary>
	public static readonly string[] All =
	{
		InstanceNoVersion,
		VersionMissing,
		JavaMissing,
		JavaResolveFailed,
		GameDirMissing,
		DiskLowSpace,
		MemoryNearLimit,
		RendererVulkanShaderConflict,
		RendererGraphicsApi264,
		JavaTooOld,
		JavaVersionMismatch,
		AssetsMissing,
		AssetsIndexMissing,
	};
}

/// <summary>
/// 处理动作标识。前端只按这些常量做分支，**不解析任何中文文案**。
///
/// 刻意做得很少：每个动作都必须对应界面上一个真实可达的入口，否则就是"点了没反应"，
/// 比不给按钮更糟。加动作前先确认目标界面存在。
/// </summary>
public static class PrelaunchActions
{
	/// <summary>去"下载/安装"页装一个游戏版本。</summary>
	public const string InstallVersion = "install-version";

	/// <summary>去设置页 Java 分区选择本地 Java。</summary>
	public const string SelectJava = "select-java";

	/// <summary>去该实例的设置调整内存 / 游戏目录。</summary>
	public const string OpenInstanceSettings = "open-instance-settings";

	/// <summary>禁用 VulkanMod（回到 OpenGL 渲染路径）。</summary>
	public const string DisableVulkanMod = "disable-vulkanmod";

	/// <summary>T-64：一键把 options.txt 的图形 API 切到 Prefer OpenGL（后端代改，带备份）。</summary>
	public const string FixGraphicsApi = "fix-graphics-api";

	/// <summary>T-65：自动下载目标要求的 Java 主版本并应用到本实例（不破坏手选流程，之后仍可改选）。</summary>
	public const string InstallRequiredJava = "install-required-java";

	/// <summary>v1.6.2：按 asset index 补齐缺失 objects（带进度）。</summary>
	public const string RepairAssets = "repair-assets";

	public static readonly string[] All = { InstallVersion, SelectJava, OpenInstanceSettings, DisableVulkanMod, FixGraphicsApi, InstallRequiredJava, RepairAssets };
}

/// <summary>
/// 启动前自检的输入事实。全部由 handler 采集（IO），判定逻辑**不看 IO**，
/// 因此本类型可以脱离文件系统直测。
/// </summary>
public sealed record PrelaunchFacts(
	string MinecraftVersion,
	string JavaPath,
	bool JavaPathExists,
	string JavaResolveError,
	string GameDirectory,
	bool GameDirectoryExists,
	long DriveFreeBytes,
	long AvailableMemoryBytes,
	int MaxMemoryMb,
	bool VersionFileExists)
{
	public int JavaInstallMajor { get; init; }

	/// <summary>检测到的 VulkanMod 文件名；空表示没有。</summary>
	public string VulkanModFile { get; init; } = string.Empty;

	/// <summary>是否检测到 Iris/Oculus/OptiFine 或 shaderpacks 内容。</summary>
	public bool HasShaderMod { get; init; }

	/// <summary>T-64：目标版本（含继承链）是否为 26.4 家族。</summary>
	public bool Is26Dot4Target { get; init; }

	/// <summary>T-64：options.txt 图形 API 归一化值（default / vulkan / opengl）；空 = 未知/无此行。</summary>
	public string GraphicsApiKind { get; init; } = string.Empty;

	/// <summary>T-65：目标版本要求的 Java 主版本（仅 JavaRequirementKnown 时有意义）。</summary>
	public int RequiredJavaMajor { get; init; }

	/// <summary>T-65：实际将用的 Java 主版本（手选优先，其次自动探测结果）；0 = 未检出/不可用。</summary>
	public int ActualJavaMajor { get; init; }

	/// <summary>T-65：要求主版本是否可识别。不可识别时不误报（回退默认 17 的旧逻辑不变）。</summary>
	public bool JavaRequirementKnown { get; init; }

	/// <summary>v1.6.2：资产索引是否存在。</summary>
	public bool AssetIndexPresent { get; init; }

	public bool AssetIndexConfigured { get; init; }

	public int AssetExpectedObjects { get; init; }

	public int AssetPresentObjects { get; init; }

	public int AssetMissingCount { get; init; }

	public int AssetSampleMismatches { get; init; }

	/// <summary>用户在实例设置里选择「缺少资源也仍要启动」。</summary>
	public bool AssetsOverride { get; init; }

	public const long LowDiskThresholdBytes = 512L * 1024 * 1024;

	/// <summary>可用内存占比达到该值时提示（不是错误，只是可能卡顿）。</summary>
	public const double MemoryNearLimitRatio = 0.9;
}

/// <summary>
/// M2-1④ 的判定核心：把事实转成结构化问题列表。纯函数，无 IO、无状态。
///
/// 顺序即优先级：**错误按"越靠前越该先修"排列**，前端可据此决定引导先跳哪里。
/// 版本缺失排第一，因为它会让 Java 解析本身失去意义（没有版本就不知道要哪个 Java）。
/// </summary>
public static class PrelaunchCheckEvaluator
{
	public static List<PrelaunchIssue> Evaluate(PrelaunchFacts facts)
	{
		var issues = new List<PrelaunchIssue>();

		if (string.IsNullOrWhiteSpace(facts.MinecraftVersion))
		{
			issues.Add(PrelaunchIssue.Error(
				PrelaunchIssueCodes.InstanceNoVersion,
				"实例未关联游戏版本，请先在设置中安装版本",
				PrelaunchActions.InstallVersion,
				"去安装版本"));
		}
		else if (!facts.VersionFileExists)
		{
			issues.Add(PrelaunchIssue.Error(
				PrelaunchIssueCodes.VersionMissing,
				$"实例关联的游戏版本「{facts.MinecraftVersion.Trim()}」未安装或版本文件缺失，请先在下载页安装该版本后再启动。",
				PrelaunchActions.InstallVersion,
				"去安装版本"));
		}

		// Issue #7 #3/#5：版本存在时才做资源完整性判定；索引/对象缺失默认硬拦截。
		if (facts.VersionFileExists && facts.AssetIndexConfigured && !facts.AssetIndexPresent)
		{
			issues.Add(PrelaunchIssue.Error(
				PrelaunchIssueCodes.AssetsIndexMissing,
				"游戏资源索引缺失（assets/indexes），进游戏会没有声音/材质。请先修复游戏文件。",
				PrelaunchActions.RepairAssets,
				"修复游戏文件"));
		}
		else if (facts.AssetIndexPresent && (facts.AssetMissingCount > 0 || facts.AssetSampleMismatches > 0))
		{
			string detail = $"游戏资源不完整：缺少 {facts.AssetMissingCount} 个文件（期望 {facts.AssetExpectedObjects}，实有 {facts.AssetPresentObjects}）";
			if (facts.AssetSampleMismatches > 0)
				detail += $"，抽样哈希不符 {facts.AssetSampleMismatches} 个";
			detail += "。继续启动会出现无声音/贴图缺失。";
			PrelaunchIssue issue = facts.AssetsOverride
				? PrelaunchIssue.Warning(PrelaunchIssueCodes.AssetsMissing, detail + "（已选择仍要启动，风险自担）", PrelaunchActions.RepairAssets, "修复游戏文件")
				: PrelaunchIssue.Error(PrelaunchIssueCodes.AssetsMissing, detail + " 请先修复游戏文件，或在实例设置中勾选「缺少资源仍要启动」。", PrelaunchActions.RepairAssets, "修复游戏文件");
			issues.Add(issue);
		}

		if (!string.IsNullOrWhiteSpace(facts.JavaResolveError))
		{
			// 解析阶段就抛异常，通常意味着配置里的 Java 路径不可用或实例配置损坏。
			// 与"路径存在但文件没了"分开成两个码：一个该去重新选，一个该去检查磁盘。
			issues.Add(PrelaunchIssue.Error(
				PrelaunchIssueCodes.JavaResolveFailed,
				facts.JavaResolveError,
				PrelaunchActions.SelectJava,
				"选择 Java"));
		}
		else if (!facts.JavaPathExists && facts.JavaInstallMajor == 0)
		{
			issues.Add(PrelaunchIssue.Error(
				PrelaunchIssueCodes.JavaMissing,
				"Java 运行时不存在：" + facts.JavaPath,
				PrelaunchActions.SelectJava,
				"选择 Java"));
		}

		if (!facts.GameDirectoryExists)
		{
			issues.Add(PrelaunchIssue.Warning(
				PrelaunchIssueCodes.GameDirMissing,
				"游戏目录不存在（首次启动将自动创建）：" + facts.GameDirectory,
				PrelaunchActions.OpenInstanceSettings,
				"打开实例设置"));
		}

		if (facts.DriveFreeBytes > 0 && facts.DriveFreeBytes < PrelaunchFacts.LowDiskThresholdBytes)
		{
			issues.Add(PrelaunchIssue.Warning(
				PrelaunchIssueCodes.DiskLowSpace,
				$"磁盘剩余空间不足：{FormatBytes(facts.DriveFreeBytes)}，建议保留至少 512MB",
				PrelaunchActions.OpenInstanceSettings,
				"打开实例设置"));
		}

		// 注意单位：MaxMemoryMb 是 MB，AvailableMemoryBytes 是字节。
		// 原实现两边都是 MB 所以直接比；这里统一换成字节，避免"看起来对但差 1024² 倍"这类错误
		// （改成字节比较时曾漏乘，被 PrelaunchCheckEvaluatorTests 的边界用例抓到）。
		long requestedBytes = (long)facts.MaxMemoryMb * 1024 * 1024;
		if (facts.AvailableMemoryBytes > 0
			&& requestedBytes >= facts.AvailableMemoryBytes * PrelaunchFacts.MemoryNearLimitRatio)
		{
			issues.Add(PrelaunchIssue.Warning(
				PrelaunchIssueCodes.MemoryNearLimit,
				$"分配内存 {facts.MaxMemoryMb}MB 接近当前可用内存 {facts.AvailableMemoryBytes / (1024 * 1024)}MB，可能导致卡顿或启动失败",
				PrelaunchActions.OpenInstanceSettings,
				"打开实例设置"));
		}

		if (!string.IsNullOrWhiteSpace(facts.VulkanModFile) && facts.HasShaderMod)
		{
			issues.Add(PrelaunchIssue.Warning(
				PrelaunchIssueCodes.RendererVulkanShaderConflict,
				$"检测到 VulkanMod（{facts.VulkanModFile}）与 Iris/光影同时启用。Vulkan 渲染器下光影通常直接崩溃，建议先禁用 VulkanMod 回到 OpenGL。",
				PrelaunchActions.DisableVulkanMod,
				"禁用 VulkanMod（回到 OpenGL）"));
		}

		// Issue #7 #5 / v1.6.2：主版本不匹配（含过高）硬拦截；提示将使用的版本与路径。
		// 要求不可识别或实际未检出时不误报。
		if (facts.JavaRequirementKnown && facts.RequiredJavaMajor > 0
			&& facts.ActualJavaMajor > 0 && facts.ActualJavaMajor != facts.RequiredJavaMajor)
		{
			string path = string.IsNullOrWhiteSpace(facts.JavaPath) ? "（未提供路径）" : facts.JavaPath;
			string reason = facts.ActualJavaMajor < facts.RequiredJavaMajor ? "低于" : "高于";
			issues.Add(PrelaunchIssue.Error(
				PrelaunchIssueCodes.JavaVersionMismatch,
				$"当前选用的 Java {facts.ActualJavaMajor}（{path}）{reason}该版本要求的 Java {facts.RequiredJavaMajor}；启动将使用 Java {facts.ActualJavaMajor}，会无法启动。请在设置中选择 Java {facts.RequiredJavaMajor}，或使用下方一键安装。",
				facts.ActualJavaMajor < facts.RequiredJavaMajor ? PrelaunchActions.InstallRequiredJava : PrelaunchActions.SelectJava,
				$"选择 Java {facts.RequiredJavaMajor}"));
		}

		// T-64：26.4 默认 Vulkan 且崩溃后不再自动降级；Iris/光影在 Vulkan 下静默不渲染。
		// 软提示不拦截启动：装了光影、或 options 图形 API 为 Default/Vulkan 时提醒切 Prefer OpenGL。
		if (facts.Is26Dot4Target && (facts.HasShaderMod || facts.GraphicsApiKind is "default" or "vulkan"))
		{
			string current = facts.GraphicsApiKind switch
			{
				"default" => "Default",
				"vulkan" => "Vulkan",
				_ => "未设置（26.4 默认 Vulkan）"
			};
			issues.Add(PrelaunchIssue.Warning(
				PrelaunchIssueCodes.RendererGraphicsApi264,
				$"检测到 26.4 且图形 API 为 {current}：Iris/光影在 Vulkan 下会静默不渲染，须切到 Prefer OpenGL 才会生效。",
				PrelaunchActions.FixGraphicsApi,
				"切到 Prefer OpenGL"));
		}

		return issues;
	}

	/// <summary>与 <c>LocalApiService</c> 里同名方法保持一致的口径（测试会对照两者的输出）。</summary>
	internal static string FormatBytes(long bytes)
	{
		string[] units = { "B", "KB", "MB", "GB" };
		double value = bytes;
		int idx = 0;
		while (value >= 1024.0 && idx < units.Length - 1)
		{
			value /= 1024.0;
			idx++;
		}

		return $"{value:0.##} {units[idx]}";
	}
}
