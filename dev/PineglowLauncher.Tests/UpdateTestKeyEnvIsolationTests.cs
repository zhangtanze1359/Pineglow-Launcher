using System;
using System.Linq;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// 鏇存柊楠岀鐨勪俊浠诲簱涓嶅緱琚幆澧冨彉閲忔倓鎮勬墿鍏咃紙2026-12-27 鏈湴闂幆寮€鍏崇殑**鍙嶉潰**鏂█锛夈€?
///
/// <para>
/// 鏈湴闂幆闇€瑕佷复鏃跺叕閽ワ紙瑙?scripts/verify-update-apply-live.cjs锛夛紝浣嗛偅鏉¤兘鍔涘繀椤婚攣鍦?
/// 銆屾瀯寤烘湡 -p:UpdateTestKeyEnabled=true銆嶉噷锛氭寮忔瀯寤虹殑绋嬪簭闆嗚繛璇?env 鐨勪唬鐮侀兘涓嶅瓨鍦ㄣ€?
/// 杩欐潯娴嬭瘯璺戠殑鏄?*姝ｅ父鏋勫缓**鐨勭▼搴忛泦锛屽洜姝ゆ棤璁哄浣曡缃幆澧冨彉閲忥紝淇′换搴撻兘蹇呴』鍙湁鐢熶骇鍏挜銆?
/// </para>
/// </summary>
public sealed class UpdateTestKeyEnvIsolationTests : IDisposable
{
	private const string ModeEnv = "PINEGLOW_UPDATE_TEST_MODE";
	private const string KeyIdEnv = "PINEGLOW_UPDATE_TEST_KEY_ID";
	private const string PubKeyEnv = "PINEGLOW_UPDATE_TEST_PUBKEY";

	private const string FakeSpki =
		"MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEA+mQLcnnKckaz8WCl12TQyrt+ZXny8DH2Ipy5f59o5oxb7jrLAye+dN/rRuN3+SQmx4ZX6ftwmEwwHJN4sg2cg==";

	private readonly string? _mode = Environment.GetEnvironmentVariable(ModeEnv);
	private readonly string? _keyId = Environment.GetEnvironmentVariable(KeyIdEnv);
	private readonly string? _pub = Environment.GetEnvironmentVariable(PubKeyEnv);

	public void Dispose()
	{
		Environment.SetEnvironmentVariable(ModeEnv, _mode);
		Environment.SetEnvironmentVariable(KeyIdEnv, _keyId);
		Environment.SetEnvironmentVariable(PubKeyEnv, _pub);
	}

	[Fact]
	public void EnvVars_DoNotExtendTrustedKeys_InNormalBuild()
	{
		Environment.SetEnvironmentVariable(ModeEnv, "1");
		Environment.SetEnvironmentVariable(KeyIdEnv, "pg-local-evil");
		Environment.SetEnvironmentVariable(PubKeyEnv, FakeSpki);

		// 鏂█鐢?BuiltInKeys锛堢敓浜т俊浠诲簱鏈韩锛夛細TrustedKeys 鍙兘琚叾瀹冪敤渚嬬殑 OverrideTrustedKeysForTest
		// 骞惰鏇挎崲锛堝叏閲忚窇鏃跺伓鍙戝亣绾級銆傚彛寰勪笉鍙橈紝鍙槸缁曞紑娴嬭瘯缂濈殑鏃跺簭銆?
		// 2026-12-27 杞崲鍚庝俊浠诲簱鏈変袱鎶婏紙2026a 杩囨浮 + 2027a 鏂帮級锛涚幆澧冨彉閲忎笉鑳借瀹冨啀澶氫竴鎶娿€?
		Assert.Equal(2, UpdateSignatureVerifier.BuiltInKeys.Count);
		Assert.Contains(UpdateSignatureVerifier.BuiltInKeys, k => k.KeyId == "pg-update-2026a");
		Assert.Contains(UpdateSignatureVerifier.BuiltInKeys, k => k.KeyId == "pg-update-2027a");
		Assert.DoesNotContain(UpdateSignatureVerifier.BuiltInKeys, k => k.KeyId == "pg-local-evil");
		// 鍐呯疆鐢熶骇鍏挜鏈韩浠嶅彲鐢紙闃叉鏈変汉涓轰簡"璁╅棴鐜窇閫?鎶婂畠鎹㈡帀锛?
		Assert.All(UpdateSignatureVerifier.BuiltInKeys, k => Assert.Equal("ES256", k.Algorithm));
	}

	[Fact]
	public void EnvVars_DoNotMakeUnverifiableManifestPass()
	{
		Environment.SetEnvironmentVariable(ModeEnv, "1");
		Environment.SetEnvironmentVariable(KeyIdEnv, "pg-local-evil");
		Environment.SetEnvironmentVariable(PubKeyEnv, FakeSpki);

		var manifest = new Pineglow.Launcher.Models.UpdateManifest
		{
			Version = "9.9.9",
			Url = "http://127.0.0.1/never.exe",
			Size = 1,
			Sha256 = new string('a', 64),
			SignatureAlgorithm = UpdateSignatureVerifier.Algorithm,
			KeyId = "pg-local-evil",
			Signature = Convert.ToBase64String(new byte[64]),
		};

		// 鏈煡 KeyId 鈫?UPD-SIG-003锛涚幆澧冨彉閲忎笉鑳芥妸瀹冨彉鎴?宸插彈淇?銆?
		// 鐢ㄦ樉寮忎俊浠诲簱璋冪敤锛岄伩鍏嶅苟琛岀敤渚嬬殑娴嬭瘯缂濆共鎵般€?
		var ex = Assert.Throws<UpdateSignatureException>(() => UpdateSignatureVerifier.Verify(manifest, UpdateSignatureVerifier.BuiltInKeys));
		Assert.Equal(UpdateSignatureVerifier.UnknownKeyCode, ex.Code);
	}

	[Fact]
	public void EnvVars_DoNotRelaxHttpsOnlyTransport()
	{
		Environment.SetEnvironmentVariable(ModeEnv, "1");
		Environment.SetEnvironmentVariable(KeyIdEnv, "pg-local-evil");
		Environment.SetEnvironmentVariable(PubKeyEnv, FakeSpki);

		// 浼犺緭鏀惧涔熷繀椤婚攣鍦ㄦ瀯寤烘湡寮€鍏抽噷锛氭甯告瀯寤洪噷 http 鍥炵幆浠嶇劧涓嶆槸鍚堟硶涓嬭浇鍦板潃銆?
		Assert.False(UpdateService.AllowsLoopbackHttp);
		Assert.True(UpdateService.IsLoopbackHost(new Uri("http://127.0.0.1:8080/update.exe")));
		Assert.False(UpdateService.IsLoopbackHost(new Uri("http://192.168.1.10:8080/update.exe")));
		Assert.False(UpdateService.IsLoopbackHost(new Uri("https://example.com/update.exe")));
	}
}
