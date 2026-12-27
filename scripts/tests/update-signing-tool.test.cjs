'use strict';
/*
 * update-signing-tool.test.cjs —— 签名/验签脚本的契约（2026-12-27）
 *
 * 线上清单签错只会在发版之后才炸（客户端 UPD-SIG-006），所以把三件事钉在测试里：
 *   1. JS 复算的规范化载荷与 C# `UpdateSignatureVerifier.CanonicalPayload` **逐字节相同**
 *      （同一份 GOLDEN 字面量也钉在 dev/PineglowLauncher.Tests/UpdateManifestCanonicalPayloadGoldenTests.cs）；
 *   2. `sign-update-manifest.mjs` 签出来的清单能被 `verify-update-manifest-signature.mjs` 验过；
 *   3. 篡改内容 / KeyId 不对 / 缺签名，验签脚本必须给出与客户端一致的 UPD-SIG 码。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const SIGNER = path.join(ROOT, 'scripts', 'sign-update-manifest.mjs');
const VERIFIER = path.join(ROOT, 'scripts', 'verify-update-manifest-signature.mjs');

const FIXTURE = {
	version: '1.6.7',
	url: 'https://cdn.example.com/releases/v1.6.7/Pineglow.Launcher.exe',
	fallbackUrl: '',
	size: 54043954,
	sha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
	notes: 'n',
	publishedAt: '2026-12-27T00:00:00Z',
	releaseNotesUrl: '',
	mandatory: false,
	sourceCommit: '0000000000000000000000000000000000000000',
	sourceTag: 'v1.6.7',
	keyId: 'pg-update-2026a',
};

// 与 C# GoldenPayload 完全一致（逐字节）。
const GOLDEN =
	'pineglow-update-manifest-v1\n' +
	'version=5:1.6.7\n' +
	'url=61:https://cdn.example.com/releases/v1.6.7/Pineglow.Launcher.exe\n' +
	'fallbackUrl=0:\n' +
	'size=8:54043954\n' +
	'sha256=64:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n' +
	'notes=1:n\n' +
	'publishedAt=20:2026-12-27T00:00:00Z\n' +
	'releaseNotesUrl=0:\n' +
	'mandatory=5:false\n' +
	'sourceCommit=40:0000000000000000000000000000000000000000\n' +
	'sourceTag=6:v1.6.7\n' +
	'signatureAlgorithm=5:ES256\n' +
	'keyId=15:pg-update-2026a\n';

/*
 * OPEN-14（A 方案）目录包载荷 GOLDEN：与 C# UpdateManifestCanonicalPayloadGoldenTests
 * 的 PackageGoldenPayload 逐字节一致。条件纳入的语义 = 只有 packageUrl 非空才出现这三行。
 */
const PACKAGE_FIXTURE = {
	...FIXTURE,
	packageUrl: 'https://cdn.example.com/releases/v1.6.7/pineglow-winui-1.6.7-win-x64.zip',
	packageSha256: 'b'.repeat(64),
	packageSize: 80326576,
};

const PACKAGE_GOLDEN =
	'pineglow-update-manifest-v1\n' +
	'version=5:1.6.7\n' +
	'url=61:https://cdn.example.com/releases/v1.6.7/Pineglow.Launcher.exe\n' +
	'fallbackUrl=0:\n' +
	'size=8:54043954\n' +
	'sha256=64:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n' +
	'notes=1:n\n' +
	'publishedAt=20:2026-12-27T00:00:00Z\n' +
	'releaseNotesUrl=0:\n' +
	'mandatory=5:false\n' +
	'sourceCommit=40:0000000000000000000000000000000000000000\n' +
	'sourceTag=6:v1.6.7\n' +
	'packageUrl=72:https://cdn.example.com/releases/v1.6.7/pineglow-winui-1.6.7-win-x64.zip\n' +
	'packageSha256=64:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\n' +
	'packageSize=8:80326576\n' +
	'signatureAlgorithm=5:ES256\n' +
	'keyId=15:pg-update-2026a\n';

const loadSigner = () => import('file:///' + SIGNER.replace(/\\/g, '/'));
const loadVerifier = () => import('file:///' + VERIFIER.replace(/\\/g, '/'));

function run(args, env) {
	const r = spawnSync(process.execPath, args, { encoding: 'utf8', env: { ...process.env, ...(env || {}) } });
	return { status: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

test('SIGN-1: JS 载荷与 C# GOLDEN 逐字节一致', async () => {
	const { canonicalPayload } = await loadSigner();
	assert.equal(canonicalPayload(FIXTURE), GOLDEN);
	// sha256 倍率大小写归一化：与客户端同口径
	const upper = Object.assign({}, FIXTURE, { sha256: FIXTURE.sha256.toUpperCase() });
	assert.equal(canonicalPayload(upper), GOLDEN);
});

test('SIGN-2: 签出来的清单能自验，且默认公钥验签器认它（KeyId 不同则拒）', async () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-sign-'));
	const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
	const pemPath = path.join(dir, 'key.pem');
	fs.writeFileSync(pemPath, privateKey.export({ type: 'pkcs8', format: 'pem' }));
	const manifestPath = path.join(dir, 'manifest.json');
	fs.writeFileSync(manifestPath, JSON.stringify(FIXTURE));

	const signed = run([SIGNER, '--manifest', manifestPath, '--key-id', 'pg-local-tooltest', '--key-file', pemPath, '--out', path.join(dir, 'signed.json')]);
	assert.equal(signed.status, 0, signed.out);
	assert.match(signed.out, /selfVerify=ok/);

	const out = JSON.parse(fs.readFileSync(path.join(dir, 'signed.json'), 'utf8'));
	assert.equal(out.signatureAlgorithm, 'ES256');
	assert.equal(out.keyId, 'pg-local-tooltest');
	assert.equal(Buffer.from(out.signature, 'base64').length, 64);

	const spki = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
	const ok = run([VERIFIER, '--manifest', path.join(dir, 'signed.json'), '--pubkey', spki, '--key-id', 'pg-local-tooltest']);
	assert.equal(ok.status, 0, ok.out);

	// 默认内置公钥（pg-update-2026a）不认这把临时 KeyId：UPD-SIG-003。
	const wrongKey = run([VERIFIER, '--manifest', path.join(dir, 'signed.json')]);
	assert.equal(wrongKey.status, 1, wrongKey.out);
	assert.match(wrongKey.out, /UPD-SIG-003/);
});

test('SIGN-3: 内容被改后验签失败 UPD-SIG-006', async () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-sign-'));
	const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
	const pemPath = path.join(dir, 'key.pem');
	fs.writeFileSync(pemPath, privateKey.export({ type: 'pkcs8', format: 'pem' }));
	const manifestPath = path.join(dir, 'manifest.json');
	fs.writeFileSync(manifestPath, JSON.stringify(FIXTURE));
	const signed = run([SIGNER, '--manifest', manifestPath, '--key-id', 'pg-local-tooltest', '--key-file', pemPath, '--in-place']);
	assert.equal(signed.status, 0, signed.out);

	const tampered = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
	tampered.notes = 'tampered';
	fs.writeFileSync(manifestPath, JSON.stringify(tampered));
	const spki = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
	const res = run([VERIFIER, '--manifest', manifestPath, '--pubkey', spki, '--key-id', 'pg-local-tooltest']);
	assert.equal(res.status, 1, res.out);
	assert.match(res.out, /UPD-SIG-006/);
});

test('SIGN-4: 缺签名 / 缺 KeyId / 非 https 清单在签名阶段就被拒', async () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-sign-'));
	const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
	const pemPath = path.join(dir, 'key.pem');
	fs.writeFileSync(pemPath, privateKey.export({ type: 'pkcs8', format: 'pem' }));

	const unsigned = path.join(dir, 'unsigned.json');
	fs.writeFileSync(unsigned, JSON.stringify(FIXTURE));
	const v = run([VERIFIER, '--manifest', unsigned]);
	assert.equal(v.status, 1, v.out);
	assert.match(v.out, /UPD-SIG-001/);

	const insecure = path.join(dir, 'insecure.json');
	fs.writeFileSync(insecure, JSON.stringify(Object.assign({}, FIXTURE, { url: 'http://example.com/x.exe' })));
	const s = run([SIGNER, '--manifest', insecure, '--key-id', 'pg-update-2026a', '--key-file', pemPath, '--out', path.join(dir, 'x.json')]);
	assert.equal(s.status, 1, s.out);
	assert.match(s.out, /https/i);

	const noKeyId = run([SIGNER, '--manifest', unsigned, '--key-file', pemPath]);
	assert.equal(noKeyId.status, 2, noKeyId.out);
});

test('SIGN-5: 验签脚本默认 KeyId/公钥与 C# 信任库一致（轮换后是 2027a）', async () => {
	const v = await loadVerifier();
	assert.equal(v.DEFAULT_KEY_ID, 'pg-update-2027a');
	assert.equal(v.LEGACY_KEY_ID, 'pg-update-2026a');
	assert.notEqual(v.DEFAULT_PUBKEY_SPKI, v.LEGACY_PUBKEY_SPKI);

	const cs = fs.readFileSync(path.join(ROOT, 'dev/PineglowLauncher/Pineglow.Launcher.Services/UpdateSignatureVerifier.cs'), 'utf8');
	assert.ok(cs.includes(v.DEFAULT_PUBKEY_SPKI), 'C# 信任库必须包含脚本默认公钥');
	assert.ok(cs.includes(v.LEGACY_PUBKEY_SPKI), 'C# 过渡期必须保留旧公钥');
	assert.ok(cs.includes('"pg-update-2027a"') && cs.includes('"pg-update-2026a"'), '两个 KeyId 都要在信任库里');
});

test('SIGN-6: 目录包字段只在 packageUrl 非空时进入载荷（双侧 GOLDEN 一致）', async () => {
	const { canonicalPayload } = await loadSigner();
	// 有目录包：三行按固定顺序追加在 sourceTag 之后、signatureAlgorithm 之前。
	assert.equal(canonicalPayload(PACKAGE_FIXTURE), PACKAGE_GOLDEN);
	// 没有目录包：载荷必须与旧 GOLDEN 逐字节相同（否则旧清单全部 UPD-SIG-006）。
	assert.equal(canonicalPayload(FIXTURE), GOLDEN);
	assert.notEqual(canonicalPayload(PACKAGE_FIXTURE), GOLDEN);
});

test('SIGN-7: 只填 packageSha256/packageSize（packageUrl 为空）不得改变载荷', async () => {
	const { canonicalPayload } = await loadSigner();
	const onlyHash = { ...FIXTURE, packageSha256: 'c'.repeat(64), packageSize: 12345 };
	assert.equal(canonicalPayload(onlyHash), GOLDEN);
});

test('SIGN-8: 目录包字段不合法时签名阶段直接拒绝', () => {
	// 三种坏法：非 https、sha 不是 64 位十六进制、size 不大于 0。
	// 必须给**真私钥**：否则「拒绝」可能只是因为缺私钥，测不到校验本身。
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-sign-pkg-'));
	const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
	const keyFile = path.join(dir, 'test-key.pem');
	fs.writeFileSync(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }));
	const cases = [
		{ name: 'bad-url', expect: 'packageUrl', mutate: (m) => { m.packageUrl = 'http://cdn.example.com/x.zip'; } },
		{ name: 'bad-sha', expect: 'packageSha256', mutate: (m) => { m.packageSha256 = 'zzzz'; } },
		{ name: 'bad-size', expect: 'packageSize', mutate: (m) => { m.packageSize = 0; } },
	];
	for (const c of cases) {
		const m = { ...PACKAGE_FIXTURE };
		c.mutate(m);
		const file = path.join(dir, c.name + '.json');
		fs.writeFileSync(file, JSON.stringify(m));
		const r = run([SIGNER, '--manifest', file, '--key-id', 'pg-update-2027a', '--key-file', keyFile, '--out', path.join(dir, c.name + '.signed.json')]);
		assert.equal(r.status, 1, c.name + ' 应以 1 退出（清单不合法）：' + r.out);
		assert.ok(r.out.includes(c.expect), c.name + ' 的拒绝理由应点名 ' + c.expect + '：' + r.out);
		assert.ok(!fs.existsSync(path.join(dir, c.name + '.signed.json')), c.name + ' 不应留下签名产物');
	}
	fs.rmSync(dir, { recursive: true, force: true });
});
