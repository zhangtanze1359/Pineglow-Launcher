using System;

namespace Pineglow.Launcher.Models;

/// <summary>更新服务器 manifest：GET updateUrl 返回该 JSON。</summary>
public sealed class UpdateManifest
{
	public string Version { get; set; } = string.Empty;

	public string Url { get; set; } = string.Empty;

	/// <summary>备用下载地址（主地址失败时回退），可空。</summary>
	public string FallbackUrl { get; set; } = string.Empty;

	public long Size { get; set; }

	public string Sha256 { get; set; } = string.Empty;

	public string Notes { get; set; } = string.Empty;

	/// <summary>发布时间（可选，ISO 8601）。界面只在有值时展示，不拿文件名猜日期。</summary>
	public string PublishedAt { get; set; } = string.Empty;

	/// <summary>发布页 / 更新日志链接（可选，https）。</summary>
	public string ReleaseNotesUrl { get; set; } = string.Empty;

	public bool Mandatory { get; set; }

	// ---- R10 / W1-4：清单独立签名（detached，覆盖以上全部发布字段与以下来源字段）----
	/// <summary>签名算法标识；目前只接受 <c>ES256</c>（ECDSA P-256 + SHA-256，IEEE P1363 格式）。</summary>
	public string SignatureAlgorithm { get; set; } = string.Empty;

	/// <summary>签名所用密钥标识（对应客户端内置信任库中的 KeyId，可轮换/吊销）。</summary>
	public string KeyId { get; set; } = string.Empty;

	/// <summary>Base64 编码的 ECDSA P-256 签名（IEEE P1363 固定长度 r||s，64 字节）。</summary>
	public string Signature { get; set; } = string.Empty;

	/// <summary>来源提交（可选，40 位十六进制）；纳入签名载荷，供发布说明/审计展示。</summary>
	public string SourceCommit { get; set; } = string.Empty;

	/// <summary>来源标签（可选，例 v1.7.0）；纳入签名载荷，供发布说明/审计展示。</summary>
	public string SourceTag { get; set; } = string.Empty;

	// ---- OPEN-14（A 方案）：目录包（解压即用 zip）自更新 ----
	// 只在 PackageUrl 非空时才纳入签名载荷（见 UpdateSignatureVerifier.CanonicalPayload）。
	// 条件纳入而不是固定纳入，是为了让 v1.6.7 及更早的**已签名清单**载荷逐字节不变：
	// 固定加字段会让线上所有旧清单判 UPD-SIG-006（发版之后才炸）。

	/// <summary>目录包下载地址（可选，https）；为空表示该清单只提供单文件（exe）更新。</summary>
	public string PackageUrl { get; set; } = string.Empty;

	/// <summary>目录包 SHA-256（可选，64 位十六进制）；PackageUrl 非空时必须提供。</summary>
	public string PackageSha256 { get; set; } = string.Empty;

	/// <summary>目录包字节数（可选）；PackageUrl 非空时必须大于 0。</summary>
	public long PackageSize { get; set; }
}
