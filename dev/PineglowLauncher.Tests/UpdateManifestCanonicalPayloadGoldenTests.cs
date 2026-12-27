using System.Linq;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// 签名工具的**载荷契约**（2026-12-27）。
///
/// <para>
/// `scripts/sign-update-manifest.mjs` 用 JS 复算签名载荷；客户端用
/// <see cref="UpdateSignatureVerifier.CanonicalPayload"/> 校验。两边只要有一个字符不一致，
/// 线上清单就会被判 UPD-SIG-006 —— 而且是发版之后才炸。这里把同一份载荷**字面量**
/// 同时钉在 C# 与 Node 测试里（Node 侧见 scripts/tests/update-signing-tool.test.cjs），
/// 任何一边改了字段顺序/长度前缀/大小写，两处测试必有一处先红。
/// </para>
/// </summary>
public sealed class UpdateManifestCanonicalPayloadGoldenTests
{
	/// <summary>与 scripts/tests/update-signing-tool.test.cjs 的 GOLDEN 完全一致（逐字节）。</summary>
	internal const string GoldenPayload =
		"pineglow-update-manifest-v1\n" +
		"version=5:1.6.7\n" +
		"url=61:https://cdn.example.com/releases/v1.6.7/Pineglow.Launcher.exe\n" +
		"fallbackUrl=0:\n" +
		"size=8:54043954\n" +
		"sha256=64:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n" +
		"notes=1:n\n" +
		"publishedAt=20:2026-12-27T00:00:00Z\n" +
		"releaseNotesUrl=0:\n" +
		"mandatory=5:false\n" +
		"sourceCommit=40:0000000000000000000000000000000000000000\n" +
		"sourceTag=6:v1.6.7\n" +
		"signatureAlgorithm=5:ES256\n" +
		"keyId=15:pg-update-2026a\n";

	private static UpdateManifest Fixture() => new UpdateManifest
	{
		Version = "1.6.7",
		Url = "https://cdn.example.com/releases/v1.6.7/Pineglow.Launcher.exe",
		FallbackUrl = string.Empty,
		Size = 54043954,
		Sha256 = new string('a', 64),
		Notes = "n",
		PublishedAt = "2026-12-27T00:00:00Z",
		ReleaseNotesUrl = string.Empty,
		Mandatory = false,
		SourceCommit = new string('0', 40),
		SourceTag = "v1.6.7",
		SignatureAlgorithm = UpdateSignatureVerifier.Algorithm,
		KeyId = "pg-update-2026a",
	};

	/// <summary>
	/// OPEN-14（A 方案）目录包载荷的字面量。与 scripts/tests/update-signing-tool.test.cjs 的
	/// <c>PACKAGE_GOLDEN</c> 逐字节一致；目录包字段只在 <c>PackageUrl</c> 非空时进入载荷。
	/// </summary>
	internal const string PackageGoldenPayload =
		"pineglow-update-manifest-v1\n" +
		"version=5:1.6.7\n" +
		"url=61:https://cdn.example.com/releases/v1.6.7/Pineglow.Launcher.exe\n" +
		"fallbackUrl=0:\n" +
		"size=8:54043954\n" +
		"sha256=64:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n" +
		"notes=1:n\n" +
		"publishedAt=20:2026-12-27T00:00:00Z\n" +
		"releaseNotesUrl=0:\n" +
		"mandatory=5:false\n" +
		"sourceCommit=40:0000000000000000000000000000000000000000\n" +
		"sourceTag=6:v1.6.7\n" +
		"packageUrl=72:https://cdn.example.com/releases/v1.6.7/pineglow-winui-1.6.7-win-x64.zip\n" +
		"packageSha256=64:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\n" +
		"packageSize=8:80326576\n" +
		"signatureAlgorithm=5:ES256\n" +
		"keyId=15:pg-update-2026a\n";

	internal static UpdateManifest PackageFixture()
	{
		UpdateManifest m = Fixture();
		m.PackageUrl = "https://cdn.example.com/releases/v1.6.7/pineglow-winui-1.6.7-win-x64.zip";
		m.PackageSha256 = new string('b', 64);
		m.PackageSize = 80326576;
		return m;
	}

	[Fact]
	public void CanonicalPayload_MatchesGoldenLiteral()
	{
		Assert.Equal(GoldenPayload, UpdateSignatureVerifier.CanonicalPayload(Fixture()));
	}

	[Fact]
	public void CanonicalPayload_WithPackageMatchesGoldenLiteral()
	{
		Assert.Equal(PackageGoldenPayload, UpdateSignatureVerifier.CanonicalPayload(PackageFixture()));
	}

	[Fact]
	public void CanonicalPayload_LegacyManifestKeepsPayloadAtPackageFieldsAbsent()
	{
		// 只有 PackageUrl 非空才纳入三字段：只填 sha/size（url 为空）必须与旧载荷逐字节相同，
		// 否则「发了 v1.6.7 之后改一处默认值」就会把所有旧清单判成 UPD-SIG-006。
		UpdateManifest onlyHash = Fixture();
		onlyHash.PackageSha256 = new string('b', 64);
		onlyHash.PackageSize = 80326576;
		Assert.Equal(GoldenPayload, UpdateSignatureVerifier.CanonicalPayload(onlyHash));
		Assert.Equal(GoldenPayload, UpdateSignatureVerifier.CanonicalPayload(Fixture()));
	}

	[Fact]
	public void CanonicalPayload_PackageUrlToggleChangesPayload()
	{
		// 篡改防护的证据：同一份签名不可能同时覆盖「有目录包」和「没有目录包」两种形态，
		// 所以抹掉/补上 PackageUrl 都会与签名不符（两个方向都被拒，不是单向保护）。
		Assert.NotEqual(GoldenPayload, UpdateSignatureVerifier.CanonicalPayload(PackageFixture()));
	}

	[Fact]
	public void CanonicalPayload_NormalizesShaCaseAndSizeCulture()
	{
		UpdateManifest m = Fixture();
		m.Sha256 = new string('A', 64);
		UpdateManifest normalized = Fixture();
		normalized.Sha256 = new string('a', 64);
		Assert.Equal(UpdateSignatureVerifier.CanonicalPayload(normalized), UpdateSignatureVerifier.CanonicalPayload(m));
	}

	[Fact]
	public void SigningKeys_ContainBothRotatedProductionKeys()
	{
		// 签名工具（scripts/verify-update-manifest-signature.mjs）内置的 DEFAULT_PUBKEY 与这里同一常量；
		// 轮换公钥时必须同时改代码与脚本，否则线上清单会被判 UPD-SIG-003。
		var keys = UpdateSignatureVerifier.BuiltInKeys;
		Assert.Equal(2, keys.Count);
		var key2026 = keys.Single(k => k.KeyId == "pg-update-2026a");
		var key2027 = keys.Single(k => k.KeyId == "pg-update-2027a");
		Assert.Equal("ES256", key2026.Algorithm);
		Assert.Equal("ES256", key2027.Algorithm);
		Assert.False(key2026.Revoked, "过渡期旧 Key 仍要能用（旧清单还能验）");
		Assert.False(key2027.Revoked);
		Assert.Equal(
			"MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEA+mQLcnnKckaz8WCl12TQyrt+ZXny8DH2Ipy5f59o5oxb7jrLAye+dN/rRuN3+SQmx4ZX6ftwmEwwHJN4sg2cg==",
			key2026.PublicKeySpkiBase64);
		Assert.Equal(
			"MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEbOeGRh2p3Hn5bJh0K4YFWTnimun2DeXGfNOl62ElXPAXIiDECxdyodXLddC1kLKJPzd/ktludIvDuxI5Ga6RiA==",
			key2027.PublicKeySpkiBase64);
	}
}
