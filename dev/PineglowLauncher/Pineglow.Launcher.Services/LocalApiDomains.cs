using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Threading;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>
/// T-30 第 ① 步：按 host 实例持有的域注册表。
///
/// <para>
/// 原先这些状态是 <see cref="LocalApiService"/> 的进程级静态字段——同一个进程里两个 host
/// 用同一个 instanceId 会互相踩：下载任务列表、内容安装任务、自更新状态机、Microsoft
/// 设备码会话、AI / 整合包操作登记、二分定位占用。
/// 现在由 <see cref="LocalApiHost"/> 拥有（<c>host.Domains</c>），
/// <see cref="LocalApiService"/> 的同名成员只是对**默认 host** 的转发（见各 partial 文件）。
/// </para>
/// <para>
/// 键仍然是 instanceId / operationId；两个 host 之间的隔离靠“各自一份字典/列表”，
/// 不靠 id 加前缀。默认 host 仍是全库唯一可运行的宿主，多 host 请求路由属于第 ② 步。
/// </para>
/// </summary>
internal sealed class LocalApiDomains
{
	/* ---------------- 下载任务 ---------------- */

	public object DownloadGate { get; } = new object();

	public List<DownloadTaskEntry> DownloadTasks { get; } = new List<DownloadTaskEntry>();

	/* ---------------- 内容安装任务 ---------------- */

	public object ContentGate { get; } = new object();

	public List<ContentTaskEntry> ContentTasks { get; } = new List<ContentTaskEntry>();

	/* ---------------- 自更新（单任务状态机） ---------------- */

	public object UpdateGate { get; } = new object();

	public string UpdateState { get; set; } = "idle"; // idle / downloading / completed / failed / applying

	public double UpdateProgress { get; set; }

	public string UpdateVersion { get; set; } = string.Empty;

	public string UpdatePath { get; set; } = string.Empty;

	public string UpdateError { get; set; } = string.Empty;

	public bool UpdateMandatory { get; set; }

	/// <summary>下载完成时从清单记下的 SHA256；apply 前复核用。</summary>
	public string UpdateExpectedSha256 { get; set; } = string.Empty;

	/// <summary>下载代次：每次新下载 +1，落伍的 worker 写不进去。</summary>
	public int UpdateEpoch { get; set; }

	/// <summary>apply 认领令牌：非 0 表示已有一次替换被认领。</summary>
	public int UpdateApplyClaim { get; set; }

	/// <summary>认领次数（只用于日志与测试断言）。</summary>
	public int UpdateApplyClaimCount { get; set; }

	/* ---------------- Microsoft 设备码登录会话 ---------------- */

	public object MicrosoftDeviceGate { get; } = new object();

	public Dictionary<string, MicrosoftDeviceSession> MicrosoftDeviceSessions { get; } = new Dictionary<string, MicrosoftDeviceSession>(StringComparer.Ordinal);

	/* ---------------- 操作登记（AI 诊断 / 整合包导入） ---------------- */

	public AiOperationRegistry AiOps { get; } = new AiOperationRegistry();

	public AiOperationRegistry PackOps { get; } = new AiOperationRegistry();

	/* ---------------- v1.6.5：整合包分块上传会话 / 后台导入任务状态 ---------------- */

	/// <summary>进行中的分块上传会话（按 host 一份；容量 8、TTL 30 分钟）。</summary>
	public ImportUploadSessionStore ImportUploads { get; } = new ImportUploadSessionStore();

	/// <summary>已完成上传、正在后台解析/建实例的任务状态（按 host 一份；容量 64、TTL 30 分钟）。</summary>
	public ImportJobRegistry ImportJobs { get; } = new ImportJobRegistry();

	/* ---------------- 二分定位占用 ---------------- */

	public ConcurrentDictionary<string, byte> BisectInFlight { get; } = new ConcurrentDictionary<string, byte>(StringComparer.Ordinal);

	/* ---------------- 主题工作室（T-60：写串行锁） ---------------- */

	/// <summary>主题 profile 读-改-写串行锁（per-host）。与 Updates 的 UpdateGate 分开，
	/// 避免主题写入被自更新下载占用阻塞。</summary>
	public object ThemeGate { get; } = new object();

	/* ---------------- 新闻（T-30 第②步：按 host 一份） ---------------- */

	/// <summary>惰性初始化锁：两个并发新闻请求不能各建一份缓存/映射。</summary>
	public object NewsGate { get; } = new object();

	public MinecraftNewsService? NewsService { get; set; }

	public NewsLinkService NewsLinks { get; } = new NewsLinkService();

	public NewsImageProxyService? NewsImages { get; set; }

	/* ---------------- 加载器可用性聚合（T-73：按 host 一份，含短 TTL 缓存） ---------------- */

	public LoaderAvailabilityService? LoaderAvailability { get; set; }

	/* ---------------- 下载源选择（T-59：按 host 一份） ---------------- */

	/// <summary>本 host 当前选中的下载源键（normalize 后）。LoadConfig/SaveConfig 双写：
	/// 静态 MirrorHelper.SelectedKey 保留兼容，非请求路径仍读静态；请求路径读这里。</summary>
	public string DownloadSourceKey { get; set; } = "official";
}

/// <summary>下载任务条目（T-30 第 ① 步从 <see cref="LocalApiService"/> 私有嵌套类提出来，
/// 让域注册表能持有它；字段与语义完全不变）。</summary>
internal sealed class DownloadTaskEntry
{
	public string Id;
	public string VersionId;
	public string Status; // queued / downloading / completed / failed
	public double Progress;
	public string Message = string.Empty;
	public DateTimeOffset StartedAt;
	// N10-01（用户反馈「下载的版本启动不了」）：下载目标实例。非空时下载完成后
	// 自动把该实例关联到新版本，用户从下载页一条路径即可「下载 → 启动」。
	public string InstanceId = string.Empty;
	public string ResultInstanceId = string.Empty;
	// W2-3 第十二阶段：安装进已有实例前自动创建的恢复点（空=未创建/不适用）。
	public string RecoveryPointId = string.Empty;
	// issue #5（2026-12-09）：任务自己记住下载落点。创建时按实例目录解析一次，
	// 暂停/续传不再重新猜目录；否则独立目录实例的文件会漂到全局 .minecraft。
	public string GameDirectory = string.Empty;
	// P0-3：速度 / 剩余时间 / 暂停续传
	public long DownloadedBytes;
	public long TotalBytes;
	public double BytesPerSecond;
	public DateTimeOffset SpeedSampleAt = DateTimeOffset.Now;
	public long SpeedSampleBytes;
	public CancellationTokenSource? Cancellation;
	public bool PauseRequested;
}

/// <summary>内容安装任务条目（同上，从私有嵌套类提出来）。</summary>
internal sealed class ContentTaskEntry
{
	public string Id;
	public string Category;      // mod / modpack / shader / resourcepack
	public string ProjectId;
	public string InstanceId;    // 安装目标实例（modpack 创建新实例，忽略此字段）
	public string Source = "modrinth";          // modrinth / curseforge
	public string Title = string.Empty;
	public string Status;        // queued / running / completed / failed
	public double Progress;
	public string Message = string.Empty;
	public string ResultInstanceId = string.Empty;
	// W2-3 第十二阶段：往已有实例安装内容前自动创建的恢复点（空=未创建/不适用）。
	public string RecoveryPointId = string.Empty;
	public DateTimeOffset StartedAt;
}

/// <summary>Microsoft 设备码登录会话（同上）。</summary>
internal sealed class MicrosoftDeviceSession
{
	public string ClientId = string.Empty;
	public DeviceCodeInfo DeviceCode = new DeviceCodeInfo();
	public DateTimeOffset CreatedAt = DateTimeOffset.Now;
	public bool Completed;
}
