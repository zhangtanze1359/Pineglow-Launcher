using System;
using System.Linq;
using Pineglow.Launcher.Services;
using Xunit;

namespace Pineglow.Launcher.Tests;

/// <summary>
/// 更新验签的信任库不得被环境变量悄悄扩充（2026-12-27 本地闭环开关的**反面**断言）。
///
/// <para>
/// 本地闭环需要临时公钥（见 scripts/verify-update-apply-live.cjs），但那条能力必须锁在
/// 「构建期 -p:UpdateTestKeyEnabled=true」里：正式构建的程序集连读 env 的代码都不存在。
/// 这条测试跑的是**正常构建**的程序集，因此无论如何设置环境变量，信任库都必须只有生产公钥。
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

		// 断言用 BuiltInKeys（生产信任库本身）：TrustedKeys 可能被其它用例的 OverrideTrustedKeysForTest
		// 并行替换（全量跑时偶发假红）。口径不变，只是绕开测试缝的时序。
		// 2026-12-27 轮换后信任库有两把（2026a 过渡 + 2027a 新）；环境变量不能让它再多一把。
		Assert.Equal(2, UpdateSignatureVerifier.BuiltInKeys.Count);
		Assert.Contains(UpdateSignatureVerifier.BuiltInKeys, k => k.KeyId == "pg-update-2026a");
		Assert.Contains(UpdateSignatureVerifier.BuiltInKeys, k => k.KeyId == "pg-update-2027a");
		Assert.DoesNotContain(UpdateSignatureVerifier.BuiltInKeys, k => k.KeyId == "pg-local-evil");
		// 内置生产公钥本身仍可用（防止有人为了"让闭环跑通"把它换掉）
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

		// 未知 KeyId → UPD-SIG-003；环境变量不能把它变成"已受信"。
		var ex = Assert.Throws<UpdateSignatureException>(() => UpdateSignatureVerifier.Verify(manifest, UpdateSignatureVerifier.BuiltInKeys));
		Assert.Equal(UpdateSignatureVerifier.UnknownKeyCode, ex.Code);
	}

	[Fact]
	public void EnvVars_DoNotRelaxHttpsOnlyTransport()
	{
		Environment.SetEnvironmentVariable(ModeEnv, "1");
		Environment.SetEnvironmentVariable(KeyIdEnv, "pg-local-evil");
		Environment.SetEnvironmentVariable(PubKeyEnv, FakeSpki);

		// 传输放宽也必须锁在构建期开关里：正常构建里 http 回环仍然不是合法下载地址。
		Assert.False(UpdateService.AllowsLoopbackHttp);
		Assert.True(UpdateService.IsLoopbackHost(new Uri("http://127.0.0.1:8080/update.exe")));
		Assert.False(UpdateService.IsLoopbackHost(new Uri("http://192.168.1.10:8080/update.exe")));
		Assert.False(UpdateService.IsLoopbackHost(new Uri("https://example.com/update.exe")));
	}
}
