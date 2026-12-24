using System;
using System.Security.Cryptography;
using System.Text.Json;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// R10 测试签名器：生成一把仅存在于测试进程内存的 P-256 密钥，并通过测试缝把对应公钥装进信任库。
/// 生产内置的是另一把公钥（私钥不入库）；这里只让既有 HTTP 夹具也能产出“正确签名”的清单。
/// </summary>
internal static class UpdateTestSigning
{
	public const string KeyId = "pg-update-test-1";
	private const string Algorithm = UpdateSignatureVerifier.Algorithm;

	private static readonly ECDsa Key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
	private static readonly JsonSerializerOptions CamelCase = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };

	// 进程级测试缝：首次使用本类型时生效，直到测试进程退出。
	private static readonly IDisposable TrustScope = UpdateSignatureVerifier.OverrideTrustedKeysForTest(new[]
	{
		new UpdateTrustedKey(KeyId, Algorithm, Convert.ToBase64String(Key.ExportSubjectPublicKeyInfo()))
	});

	public static string PublicKeySpkiBase64 => Convert.ToBase64String(Key.ExportSubjectPublicKeyInfo());

	/// <summary>给清单填 KeyId/算法并用测试私钥签名（就地修改并返回同一对象）。</summary>
	public static UpdateManifest Sign(UpdateManifest manifest, string? keyId = null)
	{
		manifest.KeyId = keyId ?? KeyId;
		manifest.SignatureAlgorithm = Algorithm;
		manifest.Signature = UpdateSignatureVerifier.Sign(manifest, Key);
		return manifest;
	}

	/// <summary>签名后的 camelCase JSON，可直接用作假服务器响应。</summary>
	public static string SignedJson(UpdateManifest manifest)
	{
		_ = TrustScope;
		return JsonSerializer.Serialize(Sign(manifest), CamelCase);
	}
}
