using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using Pineglow.Launcher.Models;

namespace Pineglow.Launcher.Services;

/// <summary>信任库中的一把更新签名公钥；只含公钥，可吊销/设有效期以支持轮换。</summary>
public sealed record UpdateTrustedKey(
	string KeyId,
	string Algorithm,
	string PublicKeySpkiBase64,
	DateTimeOffset? NotBefore = null,
	DateTimeOffset? NotAfter = null,
	bool Revoked = false);

/// <summary>
/// 更新清单独立签名失败时的明确错误（码在消息前缀，UI/日志可直接展示）：
/// UPD-SIG-001 缺少签名 / 空清单；UPD-SIG-002 不支持的签名算法；UPD-SIG-003 未知或缺失 KeyId；
/// UPD-SIG-004 密钥已吊销或不在有效期；UPD-SIG-005 签名编码非法；UPD-SIG-006 签名校验失败（内容被改或非对应私钥签发）。
/// </summary>
public sealed class UpdateSignatureException : Exception
{
	public string Code { get; }

	public UpdateSignatureException(string code, string message) : base(code + " " + message)
	{
		Code = code;
	}
}

/// <summary>
/// R10 / W1-4：更新清单独立验签（detached ECDSA P-256 / SHA-256，IEEE P1363）。
/// <para>
/// 规则：**不静默降级为无签名信任**——任何经 <see cref="UpdateService.FetchManifestAsync"/> 取到的清单
/// 都必须带有效签名；缺签名/算法不符/未知密钥/密钥吊销/签名不符都抛 <see cref="UpdateSignatureException"/>。
/// 清单字段（含 SHA-256、下载 URL、Notes、来源 commit/tag）全部进入规范化签名载荷；
/// 因此签名同时认证“谁发的”和“发包哈希/地址/说明是什么”。
/// </para>
/// <para>
/// 轮换：信任库可同时内置多把公钥；新清单用新 KeyId 签名、旧 KeyId 可在过渡期保留后吊销（Revoked=true）。
/// 默认内置公钥为本次实现生成的占位对公钥，正式发布前由发布方替换/增补并离线保管私钥。
/// </para>
/// </summary>
public static class UpdateSignatureVerifier
{
	public const string Algorithm = "ES256";
	public const string PayloadDomain = "pineglow-update-manifest-v1";
	public const string MissingSignatureCode = "UPD-SIG-001";
	public const string BadAlgorithmCode = "UPD-SIG-002";
	public const string UnknownKeyCode = "UPD-SIG-003";
	public const string KeyUnavailableCode = "UPD-SIG-004";
	public const string BadEncodingCode = "UPD-SIG-005";
	public const string BadSignatureCode = "UPD-SIG-006";

	private const string ProductionKey2026A = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEA+mQLcnnKckaz8WCl12TQyrt+ZXny8DH2Ipy5f59o5oxb7jrLAye+dN/rRuN3+SQmx4ZX6ftwmEwwHJN4sg2cg==";

	/// <summary>
	/// 2026-12-27 轮换：新生产公钥（KeyId <c>pg-update-2027a</c>）。
	///
	/// 背景：线上三条源一直报 `UPD-SIG-001`（release.yml 从未签名），而旧公钥对应私钥不在手上。
	/// 与其无限期等旧私钥，不如**发一版带新公钥的客户端**，之后用新私钥签清单：
	///   * 新版本用户：能正常更新；
	///   * 旧版本用户（≤1.6.6）：只信任 `pg-update-2026a`，仍会拒新清单 —— 这是 fail-closed 的正确行为，
	///     需要他们手动升级一次到带新公钥的版本。
	/// 过渡期两把公钥都在信任库里，直到新版本覆盖率足够再把旧 Key 标 <c>Revoked=true</c>。
	/// </summary>
	private const string ProductionKey2027A = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEbOeGRh2p3Hn5bJh0K4YFWTnimun2DeXGfNOl62ElXPAXIiDECxdyodXLddC1kLKJPzd/ktludIvDuxI5Ga6RiA==";

	/// <summary>生产内置信任库（只含公钥）。</summary>
#if UPDATE_TEST_KEY
	/// <summary>
	/// 生产内置信任库；**仅当本次构建带 UPDATE_TEST_KEY** 时，允许运行期追加一把临时公钥。
	/// 默认构建里这段分支不存在（编译期就没有），所以环境变量注入不了信任 —— 见 <see cref="BuildTrustedKeys"/>。
	/// </summary>
	private static readonly UpdateTrustedKey[] DefaultTrustedKeys = BuildTrustedKeys();

	/// <summary>
	/// 本地闭环用的信任库：生产公钥 + 可选临时公钥。
	/// 生效条件三重：构建期 <c>UpdateTestKeyEnabled=true</c>、运行期 <c>PINEGLOW_UPDATE_TEST_MODE=1</c>、
	/// 且 KeyId 与 SPKI 公钥都给了。任缺其一 → 与生产完全一致。
	/// </summary>
	private static UpdateTrustedKey[] BuildTrustedKeys()
	{
		var keys = new List<UpdateTrustedKey>
		{
			new UpdateTrustedKey("pg-update-2027a", Algorithm, ProductionKey2027A),
			new UpdateTrustedKey("pg-update-2026a", Algorithm, ProductionKey2026A),
		};
		if (string.Equals(Environment.GetEnvironmentVariable("PINEGLOW_UPDATE_TEST_MODE"), "1", StringComparison.Ordinal))
		{
			string keyId = (Environment.GetEnvironmentVariable("PINEGLOW_UPDATE_TEST_KEY_ID") ?? string.Empty).Trim();
			string publicKey = (Environment.GetEnvironmentVariable("PINEGLOW_UPDATE_TEST_PUBKEY") ?? string.Empty).Trim();
			if (keyId.Length > 0 && publicKey.Length > 0)
			{
				keys.Add(new UpdateTrustedKey(keyId, Algorithm, publicKey));
			}
		}
		return keys.ToArray();
	}
#else
	private static readonly UpdateTrustedKey[] DefaultTrustedKeys =
	{
		new("pg-update-2027a", Algorithm, ProductionKey2027A),
		new("pg-update-2026a", Algorithm, ProductionKey2026A),
	};
#endif

	private static IReadOnlyList<UpdateTrustedKey>? _testTrustOverride;

	/// <summary>当前生效的信任库；测试可通过 <see cref="OverrideTrustedKeysForTest"/> 临时替换。</summary>
	public static IReadOnlyList<UpdateTrustedKey> TrustedKeys => _testTrustOverride ?? DefaultTrustedKeys;

	/// <summary>生产内置信任库（不受测试缝影响），供测试校验内置公钥本身可用。</summary>
	internal static IReadOnlyList<UpdateTrustedKey> BuiltInKeys => DefaultTrustedKeys;

	/// <summary>测试缝：仅在测试进程内替换信任库，释放后恢复（生产恒为内置公钥）。</summary>
	internal static IDisposable OverrideTrustedKeysForTest(IReadOnlyList<UpdateTrustedKey> keys)
	{
		IReadOnlyList<UpdateTrustedKey>? previous = _testTrustOverride;
		_testTrustOverride = keys ?? throw new ArgumentNullException(nameof(keys));
		return new RestoreScope(previous);
	}

	private sealed class RestoreScope(IReadOnlyList<UpdateTrustedKey>? previous) : IDisposable
	{
		private bool _disposed;
		public void Dispose()
		{
			if (_disposed) return;
			_disposed = true;
			_testTrustOverride = previous;
		}
	}

	/// <summary>
	/// 规范化签名载荷：域名 + 每个字段一行 <c>name=长度:原值</c>（UTF-8）。
	/// 长度前缀让 Notes 里的换行/冒号/等号无法伪造出额外字段。
	/// SHA-256 归一化为小写，size 用不变文化，mandatory 固定 true/false；其余字段按原值纳入。
	/// </summary>
	public static string CanonicalPayload(UpdateManifest manifest)
	{
		if (manifest == null) throw new ArgumentNullException(nameof(manifest));
		StringBuilder sb = new StringBuilder();
		sb.Append(PayloadDomain).Append('\n');
		Append(sb, "version", manifest.Version);
		Append(sb, "url", manifest.Url);
		Append(sb, "fallbackUrl", manifest.FallbackUrl);
		Append(sb, "size", manifest.Size.ToString(CultureInfo.InvariantCulture));
		Append(sb, "sha256", (manifest.Sha256 ?? string.Empty).Trim().ToLowerInvariant());
		Append(sb, "notes", manifest.Notes);
		Append(sb, "publishedAt", manifest.PublishedAt);
		Append(sb, "releaseNotesUrl", manifest.ReleaseNotesUrl);
		Append(sb, "mandatory", manifest.Mandatory ? "true" : "false");
		Append(sb, "sourceCommit", manifest.SourceCommit);
		Append(sb, "sourceTag", manifest.SourceTag);
		// OPEN-14（A 方案）：目录包三字段**只在 PackageUrl 非空时**纳入载荷。
		//
		// 为什么条件纳入而不是固定纳入：v1.6.7 及更早的线上清单已经按上面的字段表签过名，
		// 固定追加三行会让它们全部变成 UPD-SIG-006（而且是在发版之后才炸）。
		// 条件纳入时，旧清单（无 packageUrl）载荷逐字节不变，继续通过验签。
		//
		// 攻击面检查：把 packageUrl 从空改成非空 → 载荷多三行 → 与签名不符 → 拒绝；
		// 把非空抹成空 → 载荷退回旧形态 → 与「含三行」的签名不符 → 也拒绝。
		// 两个方向都无法让篡改通过，因此条件纳入不引入可利用的歧义。
		if (!string.IsNullOrEmpty(manifest.PackageUrl))
		{
			Append(sb, "packageUrl", manifest.PackageUrl);
			Append(sb, "packageSha256", (manifest.PackageSha256 ?? string.Empty).Trim().ToLowerInvariant());
			Append(sb, "packageSize", manifest.PackageSize.ToString(CultureInfo.InvariantCulture));
		}
		Append(sb, "signatureAlgorithm", Algorithm);
		Append(sb, "keyId", (manifest.KeyId ?? string.Empty).Trim());
		return sb.ToString();
	}

	public static byte[] CanonicalBytes(UpdateManifest manifest) => Encoding.UTF8.GetBytes(CanonicalPayload(manifest));

	private static void Append(StringBuilder sb, string name, string? value)
	{
		string text = value ?? string.Empty;
		sb.Append(name).Append('=').Append(text.Length.ToString(CultureInfo.InvariantCulture)).Append(':').Append(text).Append('\n');
	}

	/// <summary>供发布签名工具/测试使用：按规范载荷签名并返回 Base64（P1363）。不会修改 Signature 字段。</summary>
	public static string Sign(UpdateManifest manifest, ECDsa privateKey)
	{
		if (manifest == null) throw new ArgumentNullException(nameof(manifest));
		if (privateKey == null) throw new ArgumentNullException(nameof(privateKey));
		if (string.IsNullOrWhiteSpace(manifest.KeyId)) throw new ArgumentException("签名前必须设置 KeyId", nameof(manifest));
		if (string.IsNullOrWhiteSpace(manifest.SignatureAlgorithm)) manifest.SignatureAlgorithm = Algorithm;
		return Convert.ToBase64String(privateKey.SignData(CanonicalBytes(manifest), HashAlgorithmName.SHA256, DSASignatureFormat.IeeeP1363FixedFieldConcatenation));
	}

	/// <summary>使用当前生产信任库验签；失败抛 <see cref="UpdateSignatureException"/>。</summary>
	public static void Verify(UpdateManifest manifest) => Verify(manifest, TrustedKeys);

	/// <summary>使用指定信任库验签（测试轮换/吊销时显式传入）。</summary>
	public static void Verify(UpdateManifest manifest, IReadOnlyList<UpdateTrustedKey> trustedKeys, DateTimeOffset? now = null)
	{
		if (manifest == null) throw new UpdateSignatureException(MissingSignatureCode, "清单为空，拒绝更新。");
		if (string.IsNullOrWhiteSpace(manifest.Signature))
		{
			throw new UpdateSignatureException(MissingSignatureCode, "更新清单缺少独立签名，已拒绝无签名更新。");
		}
		if (!string.Equals((manifest.SignatureAlgorithm ?? string.Empty).Trim(), Algorithm, StringComparison.OrdinalIgnoreCase))
		{
			throw new UpdateSignatureException(BadAlgorithmCode, "不支持的更新签名算法：" + (string.IsNullOrWhiteSpace(manifest.SignatureAlgorithm) ? "（未声明）" : manifest.SignatureAlgorithm) + "；仅接受 " + Algorithm + "。");
		}
		string keyId = (manifest.KeyId ?? string.Empty).Trim();
		if (keyId.Length == 0)
		{
			throw new UpdateSignatureException(UnknownKeyCode, "更新清单缺少 KeyId，无法确定受信公钥。");
		}

		byte[] signature;
		try
		{
			signature = Convert.FromBase64String(manifest.Signature.Trim());
		}
		catch (FormatException)
		{
			throw new UpdateSignatureException(BadEncodingCode, "更新清单签名不是有效的 Base64。");
		}
		if (signature.Length != 64)
		{
			throw new UpdateSignatureException(BadEncodingCode, "更新清单签名长度非法（ES256 应为 64 字节 P1363 签名）。");
		}

		DateTimeOffset instant = now ?? DateTimeOffset.UtcNow;
		IReadOnlyList<UpdateTrustedKey> keys = trustedKeys ?? Array.Empty<UpdateTrustedKey>();
		bool keyFound = false;
		bool keyUsable = false;
		byte[] payload = CanonicalBytes(manifest);
		foreach (UpdateTrustedKey key in keys)
		{
			if (!string.Equals(key.KeyId, keyId, StringComparison.Ordinal)) continue;
			keyFound = true;
			if (key.Revoked) continue;
			if (!string.Equals(key.Algorithm, Algorithm, StringComparison.OrdinalIgnoreCase)) continue;
			if (key.NotBefore.HasValue && instant < key.NotBefore.Value) continue;
			if (key.NotAfter.HasValue && instant > key.NotAfter.Value) continue;
			keyUsable = true;
			try
			{
				using ECDsa ecdsa = ECDsa.Create();
				ecdsa.ImportSubjectPublicKeyInfo(Convert.FromBase64String(key.PublicKeySpkiBase64), out _);
				if (ecdsa.VerifyData(payload, signature, HashAlgorithmName.SHA256, DSASignatureFormat.IeeeP1363FixedFieldConcatenation))
				{
					return;
				}
			}
			catch (Exception ex) when (ex is FormatException or CryptographicException)
			{
				// 公钥损坏/不兼容等同于该密钥不可用；若没有其它同 KeyId 可用密钥则在其后统一报错。
				keyUsable = false;
			}
		}

		if (!keyFound)
		{
			throw new UpdateSignatureException(UnknownKeyCode, "更新签名使用了未受信的 KeyId：" + keyId + "。");
		}
		if (!keyUsable)
		{
			throw new UpdateSignatureException(KeyUnavailableCode, "更新签名密钥 " + keyId + " 已吊销或不在有效期内或不可用。");
		}
		throw new UpdateSignatureException(BadSignatureCode, "更新清单签名校验失败：内容与签名不匹配或并非对应私钥签发。");
	}
}
