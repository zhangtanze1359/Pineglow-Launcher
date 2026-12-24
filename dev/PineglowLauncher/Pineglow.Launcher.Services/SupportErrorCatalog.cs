using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace Pineglow.Launcher.Services;

/// <summary>一个可执行的恢复动作（最多两个，供错误卡/诊断包/文档共用）。</summary>
public sealed record SupportErrorAction(string Key, string Label, string Hint);

/// <summary>可解释错误目录条目：对象/步骤在调用侧提供，这里只给错误族、可能原因与最多两个动作。</summary>
public sealed record SupportErrorDefinition(
	string Code,
	string Family,
	string Title,
	string Summary,
	IReadOnlyList<string> PossibleCauses,
	IReadOnlyList<SupportErrorAction> Actions,
	bool Retryable);

/// <summary>
/// R4 / W1-3：本地错误码目录与日志文本归类。
/// <para>
/// 只做「可能原因 + 至多两个恢复动作」的静态规则；不自动执行任何修复、不上传、不读网络。
/// 归因一律是“可能”，不是对用户环境的确定性判定。
/// </para>
/// </summary>
public static partial class SupportErrorCatalog
{
	public const int MaxActions = 2;

	private static readonly SupportErrorDefinition[] Definitions =
	{
		new(
			"PG-NET-001", "network", "无法连接下载源或服务",
			"请求没有到达目标服务。可能是网络、DNS、代理或对方临时不可达，而不是游戏文件损坏。",
			new[] { "网络断开或 DNS 解析失败", "代理/加速器配置不适用", "下载源临时不可达" },
			new[]
			{
				new SupportErrorAction("retry", "重试当前操作", "稍等片刻后重新发起；已下载完成的部分不会被删除。"),
				new SupportErrorAction("open-network-settings", "检查网络与代理设置", "确认系统网络正常；若使用代理，检查「全局设置 → 网络」。")
			},
			true),
		new(
			"PG-NET-429", "network", "请求被下载源限流（HTTP 429）",
			"下载源认为请求过于频繁。稍后重试或切换到其他可用源通常可以恢复。",
			new[] { "短时间请求过于频繁", "共用出口 IP 被限流", "镜像站限速" },
			new[]
			{
				new SupportErrorAction("retry", "稍后重试", "等待数十秒后再试；不要连续手动点击。"),
				new SupportErrorAction("switch-source", "切换下载源", "在「全局设置 → 下载」选择官方源或可用镜像后重试。")
			},
			true),
		new(
			"PG-NET-002", "network", "连接或下载超时",
			"在限定时间内没有收到完整响应。常见于网络抖动、代理不稳定或上游拥塞。",
			new[] { "网络抖动或链路不稳定", "代理/加速器延迟过高", "上游服务响应慢" },
			new[]
			{
				new SupportErrorAction("retry", "重试当前操作", "重新发起请求；支持续传的任务会从断点继续。"),
				new SupportErrorAction("switch-source", "切换下载源", "换一个更近的源后再试。")
			},
			true),
		new(
			"PG-AUTH-001", "auth", "登录状态过期或无效",
			"当前启动身份无法继续使用（令牌过期、被撤销或系统时间偏差过大）。存档与设置不受影响。",
			new[] { "刷新令牌已过期或被撤销", "系统时间偏差过大", "账号在别处改密或注销" },
			new[]
			{
				new SupportErrorAction("relogin", "重新登录", "在「全局设置 → 账号」重新登录；已有存档不会被删除。"),
				new SupportErrorAction("refresh-session", "刷新会话", "若只是临时失效，先尝试刷新会话。")
			},
			true),
		new(
			"PG-JAVA-001", "java", "未找到可用的 Java",
			"启动或安装需要一个可用的 Java 运行时，但当前机器没有检测到。",
			new[] { "未安装 Java", "Java 路径已失效", "只装了 JRE 但被手动路径覆盖为无效文件" },
			new[]
			{
				new SupportErrorAction("auto-install-java", "安装推荐 Java", "在「全局设置 → 性能」或预检提示里自动下载匹配的 Java。"),
				new SupportErrorAction("pick-java", "手动选择 Java", "选择有效的 java.exe / JDK 目录。")
			},
			true),
		new(
			"PG-JAVA-002", "java", "Java 版本不匹配",
			"所选版本要求更高的 Java，而当前指向的 Java 版本过旧或不符合要求。",
			new[] { "游戏版本要求更高版本的 Java", "手动指定的 Java 是旧版本", "多个 Java 共存时选错了一个" },
			new[]
			{
				new SupportErrorAction("pick-java", "切换 Java 版本", "在实例设置中选择匹配的 Java。"),
				new SupportErrorAction("auto-install-java", "安装推荐 Java", "让启动器准备匹配的运行时。")
			},
			true),
		new(
			"PG-MEM-001", "memory", "内存不足",
			"系统无法为游戏或当前操作分配足够内存。可能是分配上限过高或同时运行的进程太多。",
			new[] { "实例分配内存超过可用物理内存", "其它程序占用大量内存", "系统虚拟内存被禁用或耗尽" },
			new[]
			{
				new SupportErrorAction("lower-memory", "降低内存分配", "在实例设置中调低内存，或改用自动内存。"),
				new SupportErrorAction("close-apps", "关闭其它程序后重试", "关闭浏览器、录屏或其它游戏后重新启动。")
			},
			true),
		new(
			"PG-MOD-001", "mods", "模组冲突或缺少前置",
			"游戏在加载模组时失败。通常是缺少前置模组、模组与游戏/加载器版本不匹配，或多个模组互相冲突。",
			new[] { "缺少前置模组或前置版本过旧", "模组与当前加载器/游戏版本不兼容", "两个模组修改了同一机制" },
			new[]
			{
				new SupportErrorAction("inspect-mods", "检查模组列表", "先确认前置与加载器版本，再禁用最近新增的模组。"),
				new SupportErrorAction("bisect", "启动二分定位", "用实例菜单的「二分定位」自动缩小冲突范围。")
			},
			false),
		new(
			"PG-FILE-001", "filesystem", "文件被其他程序占用",
			"目标文件正被游戏、安全软件或资源管理器等进程使用，无法写入或替换。",
			new[] { "游戏或另一次安装仍在运行", "杀毒软件正在扫描", "资源管理器预览占用了文件句柄" },
			new[]
			{
				new SupportErrorAction("retry", "稍后重试", "等待占用释放后重试；不要同时开多个安装。"),
				new SupportErrorAction("restart-app", "关闭占用程序后重启启动器", "关闭仍运行的 Java/游戏或清理进程后再试。")
			},
			true),
		new(
			"PG-DISK-001", "filesystem", "磁盘空间不足",
			"目标磁盘剩余空间小于本次操作需要的空间。删除部分文件或换一个磁盘通常可以解决。",
			new[] { "下载与解压需要额外空间", "缓存、日志或备份占用过多", "目标盘本身接近写满" },
			new[]
			{
				new SupportErrorAction("open-storage", "查看存储与清理", "在「全局设置 → 存储与清理」预览可回收内容。"),
				new SupportErrorAction("retry", "释放空间后重试", "确认可用空间后再执行本次操作。")
			},
			true),
		new(
			"PG-INTEGRITY-001", "integrity", "文件完整性校验失败",
			"下载内容或本地文件与预期哈希不一致。可能是下载被截断、写入未完成，或文件被外部程序修改。",
			new[] { "下载截断或镜像返回了错误内容", "磁盘写入不完整", "文件被杀毒/清理工具修改或隔离" },
			new[]
			{
				new SupportErrorAction("repair-assets", "修复游戏文件", "按资源索引只补缺失或不一致的文件。"),
				new SupportErrorAction("retry", "重试下载", "重新下载并校验本次文件。")
			},
			true),
		new(
			"PG-WV2-001", "webview2", "缺少 Microsoft Edge WebView2 Runtime",
			"启动器界面依赖 WebView2 Runtime，但本机尚未检测到可用运行时。实例、存档与设置没有被改动。",
			new[] { "系统从未安装 WebView2 Runtime", "Runtime 被误删或损坏", "固定版路径缺失" },
			new[]
			{
				new SupportErrorAction("open-download-page", "打开官方下载页", "安装 Evergreen Runtime 后重新启动启动器。"),
				new SupportErrorAction("copy-repair-command", "复制修复命令", "在终端运行 winget install --id Microsoft.EdgeWebView2Runtime -E。")
			},
			true),
		new(
			"PG-WV2-002", "webview2", "内置浏览器（WebView2）初始化失败",
			"已检测到 WebView2 Runtime，但内置浏览器初始化仍然失败。",
			new[] { "Runtime 被策略禁用或被占用", "Runtime 文件损坏", "初始化过程中被其他进程干扰" },
			new[]
			{
				new SupportErrorAction("retry", "关闭占用程序后重试", "关闭其它使用 WebView2 的程序后重新打开启动器。"),
				new SupportErrorAction("open-download-page", "修复或重装 Runtime", "安装/修复 Evergreen Runtime 后重试。")
			},
			true),
	};

	private static readonly (string Code, Regex Pattern)[] TextRules =
	{
		("PG-NET-429", new Regex(@"(?i)\b429\b|too many requests|请求(过于|太)频繁|被限流", RegexOptions.Compiled)),
		("PG-NET-002", new Regex(@"(?i)timed?\s*out|time[-\s]?out|超时", RegexOptions.Compiled)),
		("PG-AUTH-001", new Regex(@"(?i)invalid\s*session|unauthori[sz]ed|token\s*(expired|invalid)|登录(已)?过期|令牌(已)?过期|401\b", RegexOptions.Compiled)),
		("PG-MEM-001", new Regex(@"(?i)outofmemoryerror|java\.lang\.outofmemory|could not reserve enough space|内存不足|unable to create native thread", RegexOptions.Compiled)),
		("PG-JAVA-002", new Regex(@"(?i)unsupportedclassversionerror|requires\s+java|java.*version.*(mismatch|not supported)|java\s*版本(不匹配|过低|过旧)", RegexOptions.Compiled)),
		("PG-JAVA-001", new Regex(@"(?i)java(\.exe)?\s*(not\s*found|missing)|未找到.*java|找不到.*java|no\s+java\s+runtime", RegexOptions.Compiled)),
		("PG-MOD-001", new Regex(@"(?i)incompatible\s+mod|mod\s+(conflict|loading)\s+error|missing\s+or\s+unsupported|缺少前置|模组冲突|mod\s+resolution\s+error|ClassNotFoundException|NoClassDefFoundError", RegexOptions.Compiled)),
		("PG-FILE-001", new Regex(@"(?i)being used by another process|process cannot access the file|sharing violation|文件.*被占用|另一个程序正在使用", RegexOptions.Compiled)),
		("PG-DISK-001", new Regex(@"(?i)not enough space on the disk|no space left on device|disk\s*(is\s*)?full|磁盘空间不足|磁盘已满|insufficient\s+disk", RegexOptions.Compiled)),
		("PG-INTEGRITY-001", new Regex(@"(?i)checksum\s*(mismatch|failed)|integrity\s*(check\s*)?(failed|error)|hash\s*mismatch|哈希(校验)?(不匹配|失败)|完整性校验失败", RegexOptions.Compiled)),
		("PG-WV2-002", new Regex(@"(?i)CoreWebView2|WebView2.*(failed|error|initiali[sz]e)|WebView2\s*初始化失败", RegexOptions.Compiled)),
		("PG-WV2-001", new Regex(@"(?i)webview2\s*(runtime)?\s*(not\s*found|missing)|未安装.*webview2|缺少.*webview2", RegexOptions.Compiled)),
		("PG-NET-001", new Regex(@"(?i)name or service not known|no such host|unable to resolve|connection refused|network is unreachable|无法连接|网络不可达|远程服务器返回错误", RegexOptions.Compiled)),
	};

	/// <summary>全部目录条目（顺序即展示顺序，代码唯一）。</summary>
	public static IReadOnlyList<SupportErrorDefinition> All => Definitions;

	/// <summary>按错误码精确查找。</summary>
	public static SupportErrorDefinition? Find(string? code)
	{
		if (string.IsNullOrWhiteSpace(code)) return null;
		string normalized = code!.Trim().ToUpperInvariant();
		foreach (SupportErrorDefinition d in Definitions)
		{
			if (string.Equals(d.Code, normalized, StringComparison.Ordinal)) return d;
		}
		return null;
	}

	/// <summary>
	/// 从一段日志/异常文本归类到最接近的错误码；无法识别时返回 null（绝不硬猜一个错误码）。
	/// 规则按「更具体优先」排列：429/超时/内存/Java/Mod/文件/磁盘/完整性/WebView2 先于泛化网络。
	/// </summary>
	public static SupportErrorDefinition? ClassifyText(string? text)
	{
		if (string.IsNullOrWhiteSpace(text)) return null;
		foreach ((string code, Regex pattern) in TextRules)
		{
			if (pattern.IsMatch(text!)) return Find(code);
		}
		return null;
	}
}
