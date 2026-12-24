using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Pineglow.Launcher.Models;
using Pineglow.Launcher.Services;
using Xunit;
using Xunit.Abstractions;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// R10 / W1-4：更新清单独立验签（正/负样例、字段篡改、密钥轮换/吊销）+ 取清单入口不静默降级。
/// 全部在内存/桩 HttpMessageHandler 上执行，不走外网。
/// </summary>
public class UpdateSignatureVerifierTests
{
	private readonly ITestOutputHelper _out;
	public UpdateSignatureVerifierTests(ITestOutputHelper output) { _out = output; }

	private static (ECDsa Key, UpdateTrustedKey Trusted) NewKey(string id, bool revoked = false, DateTimeOffset? notBefore = null, DateTimeOffset? notAfter = null)
	{
		ECDsa key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
		var trusted = new UpdateTrustedKey(id, UpdateSignatureVerifier.Algorithm, Convert.ToBase64String(key.ExportSubjectPublicKeyInfo()), notBefore, notAfter, revoked);
		return (key, trusted);
	}

	private static UpdateManifest NewManifest() => new UpdateManifest
	{
		Version = "1.7.0",
		Url = "https://example.com/Pineglow-Launcher-win-x64-single-file.exe",
		FallbackUrl = "https://mirror.example.com/Pineglow-Launcher-win-x64-single-file.exe",
		Size = 53048626L,
		Sha256 = new string('a', 64),
		Notes = "更新说明第一行\n第二行 with : colon = equals",
		PublishedAt = "2026-12-25T00:00:00Z",
		ReleaseNotesUrl = "https://example.com/releases/v1.7.0",
		Mandatory = true,
		SourceCommit = new string('b', 40),
		SourceTag = "v1.7.0"
	};

	private static UpdateManifest Sign(UpdateManifest manifest, ECDsa key, string keyId)
	{
		manifest.KeyId = keyId;
		manifest.SignatureAlgorithm = UpdateSignatureVerifier.Algorithm;
		manifest.Signature = UpdateSignatureVerifier.Sign(manifest, key);
		return manifest;
	}

	[Fact]
	public void Verify_AcceptsSignedManifest_AndRejectsMissingSignatureOrNullManifest()
	{
		using ECDsa keyA = ECDsa.Create(ECCurve.NamedCurves.nistP256);
		var trustedA = new UpdateTrustedKey("key-a", UpdateSignatureVerifier.Algorithm, Convert.ToBase64String(keyA.ExportSubjectPublicKeyInfo()));
		var keys = new[] { trustedA };

		UpdateManifest manifest = Sign(NewManifest(), keyA, "key-a");
		UpdateSignatureVerifier.Verify(manifest, keys); // 不抛即通过

		var exNull = Assert.Throws<UpdateSignatureException>(() => UpdateSignatureVerifier.Verify(null!, keys));
		Assert.Equal(UpdateSignatureVerifier.MissingSignatureCode, exNull.Code);
		Assert.Contains("UPD-SIG-001", exNull.Message);

		UpdateManifest unsigned = NewManifest();
		var exUnsigned = Assert.Throws<UpdateSignatureException>(() => UpdateSignatureVerifier.Verify(unsigned, keys));
		Assert.Equal(UpdateSignatureVerifier.MissingSignatureCode, exUnsigned.Code);
		Assert.Contains("拒绝无签名更新", exUnsigned.Message);
	}

	[Fact]
	public void Verify_RejectsBadAlgorithmAndUnknownOrMissingKeyId()
	{
		using ECDsa keyA = ECDsa.Create(ECCurve.NamedCurves.nistP256);
		var keys = new[] { new UpdateTrustedKey("key-a", "ES256", Convert.ToBase64String(keyA.ExportSubjectPublicKeyInfo())) };

		UpdateManifest algNone = Sign(NewManifest(), keyA, "key-a");
		algNone.SignatureAlgorithm = "none";
		Assert.Equal(UpdateSignatureVerifier.BadAlgorithmCode, Assert.Throws<UpdateSignatureException>(() => UpdateSignatureVerifier.Verify(algNone, keys)).Code);

		UpdateManifest algEmpty = Sign(NewManifest(), keyA, "key-a");
		algEmpty.SignatureAlgorithm = string.Empty;
		Assert.Equal(UpdateSignatureVerifier.BadAlgorithmCode, Assert.Throws<UpdateSignatureException>(() => UpdateSignatureVerifier.Verify(algEmpty, keys)).Code);

		UpdateManifest noKeyId = Sign(NewManifest(), keyA, "key-a");
		noKeyId.KeyId = "   ";
		Assert.Equal(UpdateSignatureVerifier.UnknownKeyCode, Assert.Throws<UpdateSignatureException>(() => UpdateSignatureVerifier.Verify(noKeyId, keys)).Code);

		UpdateManifest unknown = Sign(NewManifest(), keyA, "key-a");
		unknown.KeyId = "key-not-in-store";
		var ex = Assert.Throws<UpdateSignatureException>(() => UpdateSignatureVerifier.Verify(unknown, keys));
		Assert.Equal(UpdateSignatureVerifier.UnknownKeyCode, ex.Code);
		Assert.Contains("未受信", ex.Message);
	}

	[Fact]
	public void Verify_RejectsMalformedSignatureEncodingBeforeCrypto()
	{
		using ECDsa keyA = ECDsa.Create(ECCurve.NamedCurves.nistP256);
		var keys = new[] { new UpdateTrustedKey("key-a", "ES256", Convert.ToBase64String(keyA.ExportSubjectPublicKeyInfo())) };

		UpdateManifest notBase64 = Sign(NewManifest(), keyA, "key-a");
		notBase64.Signature = "!!!not-base64!!!";
		Assert.Equal(UpdateSignatureVerifier.BadEncodingCode, Assert.Throws<UpdateSignatureException>(() => UpdateSignatureVerifier.Verify(notBase64, keys)).Code);

		UpdateManifest wrongLength = Sign(NewManifest(), keyA, "key-a");
		wrongLength.Signature = Convert.ToBase64String(new byte[32]);
		Assert.Equal(UpdateSignatureVerifier.BadEncodingCode, Assert.Throws<UpdateSignatureException>(() => UpdateSignatureVerifier.Verify(wrongLength, keys)).Code);
	}

	[Fact]
	public void Verify_TamperingAnySignedField_BreaksSignature()
	{
		using ECDsa keyA = ECDsa.Create(ECCurve.NamedCurves.nistP256);
		var keys = new[] { new UpdateTrustedKey("key-a", "ES256", Convert.ToBase64String(keyA.ExportSubjectPublicKeyInfo())) };

		var mutations = new (string Name, Action<UpdateManifest> Mutate)[]
		{
			("version", m => m.Version = "1.7.1"),
			("url", m => m.Url = "https://evil.example.com/payload.exe"),
			("fallbackUrl", m => m.FallbackUrl = "https://evil.example.com/fallback.exe"),
			("size", m => m.Size += 1),
			("sha256", m => m.Sha256 = new string('c', 64)),
			("notes", m => m.Notes += "!"),
			("publishedAt", m => m.PublishedAt = "2027-01-01T00:00:00Z"),
			("releaseNotesUrl", m => m.ReleaseNotesUrl = "https://evil.example.com/notes"),
			("mandatory", m => m.Mandatory = !m.Mandatory),
			("sourceCommit", m => m.SourceCommit = new string('d', 40)),
			("sourceTag", m => m.SourceTag = "v9.9.9"),
		};
		foreach ((string name, Action<UpdateManifest> mutate) in mutations)
		{
			UpdateManifest manifest = Sign(NewManifest(), keyA, "key-a");
			mutate(manifest);
			UpdateSignatureException ex = Assert.Throws<UpdateSignatureException>(() => UpdateSignatureVerifier.Verify(manifest, keys));
			Assert.Equal(UpdateSignatureVerifier.BadSignatureCode, ex.Code);
			_out.WriteLine($"[tamper:{name}] {ex.Code}");
		}

		// 改 KeyId 为另一把受信任密钥 → 用错公钥验证，仍是签名失败（UPD-SIG-006），不会“换 key 就通过”。
		(ECDsa keyB, UpdateTrustedKey trustedB) = NewKey("key-b");
		using (keyB)
		{
			UpdateManifest switched = Sign(NewManifest(), keyA, "key-a");
			switched.KeyId = "key-b";
			Assert.Equal(UpdateSignatureVerifier.BadSignatureCode, Assert.Throws<UpdateSignatureException>(() => UpdateSignatureVerifier.Verify(switched, new[] { keys[0], trustedB })).Code);
		}
	}

	[Fact]
	public void Verify_SignatureByWrongPrivateKey_IsRejected()
	{
		using ECDsa keyA = ECDsa.Create(ECCurve.NamedCurves.nistP256);
		using ECDsa keyB = ECDsa.Create(ECCurve.NamedCurves.nistP256);
		var keys = new[]
		{
			new UpdateTrustedKey("key-a", "ES256", Convert.ToBase64String(keyA.ExportSubjectPublicKeyInfo())),
			new UpdateTrustedKey("key-b", "ES256", Convert.ToBase64String(keyB.ExportSubjectPublicKeyInfo())),
		};
		UpdateManifest forged = NewManifest();
		forged.KeyId = "key-a";
		forged.SignatureAlgorithm = "ES256";
		forged.Signature = UpdateSignatureVerifier.Sign(forged, keyB); // 声称 key-a，实际 key-b 私钥签
		var ex = Assert.Throws<UpdateSignatureException>(() => UpdateSignatureVerifier.Verify(forged, keys));
		Assert.Equal(UpdateSignatureVerifier.BadSignatureCode, ex.Code);
	}

	[Fact]
	public void Verify_KeyRotation_OverlapThenRetire_AndRevocationOrValidityEnforced()
	{
		DateTimeOffset now = new DateTimeOffset(2026, 12, 25, 0, 0, 0, TimeSpan.Zero);
		(ECDsa oldKey, UpdateTrustedKey oldTrusted) = NewKey("pg-update-2026a", notBefore: now.AddDays(-30), notAfter: now.AddDays(30));
		(ECDsa newKey, UpdateTrustedKey newTrusted) = NewKey("pg-update-2027a", notBefore: now.AddDays(-1), notAfter: now.AddDays(400));
		using (oldKey)
		using (newKey)
		{
			UpdateManifest oldSigned = Sign(NewManifest(), oldKey, oldTrusted.KeyId);
			UpdateManifest newSigned = Sign(NewManifest(), newKey, newTrusted.KeyId);

			// 过渡期：两把都在信任库且有效 → 都接受
			UpdateSignatureVerifier.Verify(oldSigned, new[] { oldTrusted, newTrusted }, now);
			UpdateSignatureVerifier.Verify(newSigned, new[] { oldTrusted, newTrusted }, now);

			// 轮换后只保留新钥：旧钥签的清单落到“未知 KeyId”拒绝
			UpdateSignatureVerifier.Verify(newSigned, new[] { newTrusted }, now);
			Assert.Equal(UpdateSignatureVerifier.UnknownKeyCode, Assert.Throws<UpdateSignatureException>(() => UpdateSignatureVerifier.Verify(oldSigned, new[] { newTrusted }, now)).Code);

			// 吊销旧钥（仍在信任库）：明确 UPD-SIG-004，新钥不受影响
			UpdateTrustedKey oldRevoked = oldTrusted with { Revoked = true };
			Assert.Equal(UpdateSignatureVerifier.KeyUnavailableCode, Assert.Throws<UpdateSignatureException>(() => UpdateSignatureVerifier.Verify(oldSigned, new[] { oldRevoked, newTrusted }, now)).Code);
			UpdateSignatureVerifier.Verify(newSigned, new[] { oldRevoked, newTrusted }, now);

			// 有效期：过期 / 尚未生效 → UPD-SIG-004
			UpdateTrustedKey oldExpired = oldTrusted with { NotAfter = now.AddSeconds(-1) };
			Assert.Equal(UpdateSignatureVerifier.KeyUnavailableCode, Assert.Throws<UpdateSignatureException>(() => UpdateSignatureVerifier.Verify(oldSigned, new[] { oldExpired }, now)).Code);
			UpdateTrustedKey oldNotYet = oldTrusted with { NotBefore = now.AddDays(1) };
			Assert.Equal(UpdateSignatureVerifier.KeyUnavailableCode, Assert.Throws<UpdateSignatureException>(() => UpdateSignatureVerifier.Verify(oldSigned, new[] { oldNotYet }, now)).Code);
		}
	}

	[Fact]
	public void BuiltInTrustStore_ContainsOnlyUsableP256PublicKeys()
	{
		IReadOnlyList<UpdateTrustedKey> builtIn = UpdateSignatureVerifier.BuiltInKeys;
		Assert.NotEmpty(builtIn);
		foreach (UpdateTrustedKey key in builtIn)
		{
			Assert.False(string.IsNullOrWhiteSpace(key.KeyId));
			Assert.Equal("ES256", key.Algorithm);
			Assert.False(key.Revoked);
			using ECDsa ecdsa = ECDsa.Create();
			ecdsa.ImportSubjectPublicKeyInfo(Convert.FromBase64String(key.PublicKeySpkiBase64), out _);
			Assert.Equal(256, ecdsa.KeySize);
		}
	}
}

/// <summary>
/// R10：FetchManifestAsync 入口的强制验签（不静默降级）与清单链“只降级到另一份已签名清单”。
/// 通过 UpdateTestSigning 的测试缝使用内存 P-256 测试私钥；生产公钥另见 BuiltInTrustStore 测试。
/// </summary>
public class UpdateSignatureFetchTests
{
	private sealed class StubHandler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
	{
		public int Requests;
		protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
		{
			Interlocked.Increment(ref Requests);
			return Task.FromResult(respond(request));
		}
	}

	private static HttpResponseMessage Json(string json, HttpStatusCode status = HttpStatusCode.OK)
		=> new(status) { Content = new StringContent(json, Encoding.UTF8, "application/json") };

	private static UpdateManifest ValidManifest(string version = "1.7.0") => new()
	{
		Version = version,
		Url = "https://example.com/Pineglow-Launcher-win-x64-single-file.exe",
		FallbackUrl = "https://mirror.example.com/Pineglow-Launcher-win-x64-single-file.exe",
		Size = 53048626L,
		Sha256 = new string('a', 64),
		Notes = "R10 更新说明",
		Mandatory = false,
		SourceCommit = new string('b', 40),
		SourceTag = "v" + version,
	};

	private static readonly JsonSerializerOptions Camel = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };

	[Fact]
	public async Task FetchManifestAsync_RejectsUnsignedManifest_EvenWhenFieldsAreValid()
	{
		string unsignedJson = JsonSerializer.Serialize(ValidManifest(), Camel);
		var handler = new StubHandler(_ => Json(unsignedJson));
		using var http = new HttpClient(handler);
		UpdateSignatureException ex = await Assert.ThrowsAsync<UpdateSignatureException>(
			() => UpdateService.FetchManifestAsync(http, "https://updates.example/update.json", CancellationToken.None));
		Assert.Equal(UpdateSignatureVerifier.MissingSignatureCode, ex.Code);
		Assert.Equal(1, handler.Requests);
	}

	[Fact]
	public async Task FetchManifestAsync_RejectsTamperedSignedManifest_WithExplicitCode()
	{
		string signedJson = UpdateTestSigning.SignedJson(ValidManifest());
		string tampered = signedJson.Replace("1.7.0", "1.7.1");
		Assert.NotEqual(signedJson, tampered);
		var handler = new StubHandler(_ => Json(tampered));
		using var http = new HttpClient(handler);
		UpdateSignatureException ex = await Assert.ThrowsAsync<UpdateSignatureException>(
			() => UpdateService.FetchManifestAsync(http, "https://updates.example/update.json", CancellationToken.None));
		Assert.Equal(UpdateSignatureVerifier.BadSignatureCode, ex.Code);
		Assert.Contains("UPD-SIG-006", ex.Message);
		Assert.Equal(1, handler.Requests); // 只取了清单，没有任何资产下载
	}

	[Fact]
	public async Task FetchManifestAsync_AcceptsSignedManifest_AndPreservesFields()
	{
		UpdateManifest original = ValidManifest();
		string signedJson = UpdateTestSigning.SignedJson(original);
		var handler = new StubHandler(_ => Json(signedJson));
		using var http = new HttpClient(handler);
		UpdateManifest? got = await UpdateService.FetchManifestAsync(http, "https://updates.example/update.json", CancellationToken.None);
		Assert.NotNull(got);
		Assert.Equal("1.7.0", got!.Version);
		Assert.Equal(original.Url, got.Url);
		Assert.Equal(original.Sha256, got.Sha256);
		Assert.Equal(original.SourceCommit, got.SourceCommit);
		Assert.Equal(original.SourceTag, got.SourceTag);
		Assert.Equal(UpdateTestSigning.KeyId, got.KeyId);
		Assert.Equal("ES256", got.SignatureAlgorithm);
		Assert.False(string.IsNullOrWhiteSpace(got.Signature));
	}

	[Fact]
	public async Task FetchManifestChain_UnsignedPrimary_FallsBackToSignedMirror_AndNeverTrustsUnsigned()
	{
		string unsignedJson = JsonSerializer.Serialize(ValidManifest("1.0.0"), Camel);
		string signedJson = UpdateTestSigning.SignedJson(ValidManifest("2.0.0"));
		var handler = new StubHandler(req => req.RequestUri!.AbsolutePath.Contains("primary") ? Json(unsignedJson) : Json(signedJson));
		using var http = new HttpClient(handler);
		UpdateService.ManifestFetchResult result = await UpdateService.FetchManifestChainAsync(
			http,
			new[] { "https://updates.example/primary.json", "https://updates.example/mirror.json" },
			CancellationToken.None);
		Assert.True(result.Ok);
		Assert.True(result.UsedFallback);
		Assert.Equal("2.0.0", result.Manifest!.Version);
		Assert.Equal("https://updates.example/mirror.json", result.SourceUrl);
		Assert.Equal(2, result.Attempts.Count);
		Assert.Contains("UPD-SIG-001", result.Attempts[0].Reason);

		// 若全部候选都是未签名清单 → 整体失败，结果里没有可用 Manifest，绝不拿未签名的那份更新。
		var allUnsigned = new StubHandler(_ => Json(unsignedJson));
		using var http2 = new HttpClient(allUnsigned);
		UpdateService.ManifestFetchResult failed = await UpdateService.FetchManifestChainAsync(
			http2,
			new[] { "https://updates.example/primary.json", "https://updates.example/mirror.json" },
			CancellationToken.None);
		Assert.False(failed.Ok);
		Assert.Null(failed.Manifest);
		Assert.All(failed.Attempts, a => Assert.Contains("UPD-SIG-001", a.Reason));
	}
}
