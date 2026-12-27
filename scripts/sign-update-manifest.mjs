#!/usr/bin/env node
/*
 * sign-update-manifest.mjs —— 用生产私钥给更新清单签名（2026-12-27）。
 *
 * 背景：`release.yml` 生成的 dist/manifest.json 只有 version/url/size/sha256…，
 * 没有 signature/keyId/signatureAlgorithm，客户端 R10 fail-closed 会把三个源全部拒掉（UPD-SIG-001）。
 * 这个脚本补上三个字段，签名内容与客户端 `UpdateSignatureVerifier.CanonicalPayload` **逐字一致**。
 *
 * 私钥来源（二选一，都不落仓库）：
 *   --key-file <pem>                  PKCS#8 PEM 私钥文件
 *   PINEGLOW_UPDATE_SIGNING_KEY_PEM   同名内容的 CI secret（推荐，避免落盘）
 *
 * 用法：
 *   node scripts/sign-update-manifest.mjs --manifest dist/manifest.json \
 *        --key-id pg-update-2026a [--key-file key.pem] [--in-place|--out signed.json]
 * 退出码：0 签好 / 1 清单不合法 / 2 用法或私钥错误。
 *
 * 不做什么：不生成密钥、不上传、不改 release.yml。密钥生成与 secret 配置见
 * docs/handoff/update-signing-runbook-20261227.md。
 */
'use strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const PAYLOAD_DOMAIN = 'pineglow-update-manifest-v1';
const ALGORITHM = 'ES256';

function parseArgs(argv) {
	const out = { manifest: null, keyId: '', keyFile: null, out: null, inPlace: false, allowLocalHttp: false };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--manifest') out.manifest = argv[++i];
		else if (a === '--key-id') out.keyId = argv[++i];
		else if (a === '--key-file') out.keyFile = argv[++i];
		else if (a === '--out') out.out = argv[++i];
		else if (a === '--in-place') out.inPlace = true;
		else if (a === '--allow-local-http') out.allowLocalHttp = true;
		else if (a === '--help' || a === '-h') out.help = true;
	}
	return out;
}

/** 与 UpdateSignatureVerifier.CanonicalPayload 逐字一致的规范化载荷。 */
function canonicalPayload(m) {
	const fields = [
		['version', m.version],
		['url', m.url],
		['fallbackUrl', m.fallbackUrl || ''],
		['size', String(m.size)],
		['sha256', String(m.sha256 || '').trim().toLowerCase()],
		['notes', m.notes || ''],
		['publishedAt', m.publishedAt || ''],
		['releaseNotesUrl', m.releaseNotesUrl || ''],
		['mandatory', m.mandatory ? 'true' : 'false'],
		['sourceCommit', m.sourceCommit || ''],
		['sourceTag', m.sourceTag || ''],
	];
	/*
	 * OPEN-14（A 方案）：目录包三字段**只在 packageUrl 非空时**纳入载荷，与客户端
	 * UpdateSignatureVerifier.CanonicalPayload 的条件纳入逐字对应。
	 * 旧清单（无 packageUrl）载荷因此逐字节不变，v1.6.7 及更早的已签名清单继续通过验签。
	 */
	if (String(m.packageUrl || '').trim() !== '') {
		fields.push(['packageUrl', m.packageUrl]);
		fields.push(['packageSha256', String(m.packageSha256 || '').trim().toLowerCase()]);
		fields.push(['packageSize', String(m.packageSize)]);
	}
	fields.push(['signatureAlgorithm', ALGORITHM]);
	fields.push(['keyId', (m.keyId || '').trim()]);
	let payload = PAYLOAD_DOMAIN + '\n';
	for (const [name, value] of fields) payload += name + '=' + String(value).length + ':' + value + '\n';
	return payload;
 }

function fail(message, code = 1) {
	console.error('[sign-update-manifest] ' + message);
	process.exit(code);
}

function main() {
	const args = parseArgs(process.argv.slice(2));
	if (args.help) {
		console.log('用法: node scripts/sign-update-manifest.mjs --manifest <json> --key-id <id> [--key-file key.pem] [--out signed.json|--in-place]');
		return;
	}
	if (!args.manifest) fail('缺少 --manifest <json>', 2);
	if (!args.keyId) fail('缺少 --key-id（必须是客户端信任库里的 KeyId，例如 pg-update-2026a）', 2);

	const manifestPath = path.resolve(args.manifest);
	if (!fs.existsSync(manifestPath)) fail('找不到清单：' + manifestPath, 2);
	let manifest;
	try {
		manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
	} catch (e) {
		fail('清单不是合法 JSON：' + e.message, 1);
	}

	// 清单自身合法性：与客户端校验同一口径（不合格的清单签了也没用）。
	if (!String(manifest.version || '').trim()) fail('清单缺少 version');
	const url = String(manifest.url || '');
	if (!url.startsWith('https://')) {
		// 只有显式 --allow-local-http 且确实是回环地址时才放行（本地闭环用；CI 永不传这个开关）。
		const isLoopbackHttp = args.allowLocalHttp && /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\//.test(url);
		if (!isLoopbackHttp) fail('清单的 url 必须是 https 绝对地址（本地闭环需显式 --allow-local-http）');
	}
	if (!/^[0-9a-fA-F]{64}$/.test(String(manifest.sha256 || ''))) fail('清单的 sha256 必须是 64 位十六进制');
	if (!(Number(manifest.size) > 0)) fail('清单的 size 必须大于 0');

	/*
	 * OPEN-14（A 方案）：目录包字段的合法性在**签名阶段**就拦下来。
	 * 与主 url 同一口径（https，循环用 --allow-local-http 显式放行回环），
	 * 因为客户端会用它去下载并解压到用户机器上 —— 签好了再被客户端拒是发版事故。
	 */
	const packageUrl = String(manifest.packageUrl || '').trim();
	if (packageUrl !== '') {
		const pkgIsLoopbackHttp = args.allowLocalHttp && /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\//.test(packageUrl);
		if (!packageUrl.startsWith('https://') && !pkgIsLoopbackHttp) {
			fail('清单的 packageUrl 必须是 https 绝对地址（本地闭环需显式 --allow-local-http）');
		}
		if (!/^[0-9a-fA-F]{64}$/.test(String(manifest.packageSha256 || ''))) {
			fail('清单有 packageUrl 时 packageSha256 必须是 64 位十六进制');
		}
		if (!(Number(manifest.packageSize) > 0)) {
			fail('清单有 packageUrl 时 packageSize 必须大于 0');
		}
	}

	const keyPem = args.keyFile
		? fs.readFileSync(path.resolve(args.keyFile), 'utf8')
		: (process.env.PINEGLOW_UPDATE_SIGNING_KEY_PEM || '');
	if (!keyPem.trim()) fail('没有私钥：给 --key-file，或设置 PINEGLOW_UPDATE_SIGNING_KEY_PEM', 2);

	let privateKey;
	try {
		privateKey = crypto.createPrivateKey(keyPem);
	} catch (e) {
		fail('私钥无法解析（需要 PKCS#8 PEM）：' + e.message, 2);
	}
	if (privateKey.asymmetricKeyType !== 'ec') fail('私钥必须是 EC（ES256 / P-256），当前：' + privateKey.asymmetricKeyType, 2);

	manifest.keyId = args.keyId.trim();
	manifest.signatureAlgorithm = ALGORITHM;
	const payload = canonicalPayload(manifest);
	const signature = crypto.sign('sha256', Buffer.from(payload, 'utf8'), { key: privateKey, dsaEncoding: 'ieee-p1363' });
	if (signature.length !== 64) fail('生成的签名不是 64 字节 P1363（' + signature.length + '）', 1);
	manifest.signature = signature.toString('base64');

	const target = args.out
		? path.resolve(args.out)
		: (args.inPlace ? manifestPath : path.join(path.dirname(manifestPath), 'manifest.signed.json'));
	fs.writeFileSync(target, JSON.stringify(manifest, null, 2));

	// 写完立刻用公钥自验一遍：私钥拿错/字段被改都能当场发现。
	const publicKey = crypto.createPublicKey(privateKey);
	const okSelf = crypto.verify('sha256', Buffer.from(payload, 'utf8'), { key: publicKey, dsaEncoding: 'ieee-p1363' }, signature);
	console.log('[sign-update-manifest] signed version=' + manifest.version + ' keyId=' + manifest.keyId
		+ ' sigBytes=' + signature.length + ' selfVerify=' + (okSelf ? 'ok' : 'FAILED') + ' -> ' + target);
	process.exit(okSelf ? 0 : 1);
}

// 被测试 import 时只导出纯函数，不执行 CLI（否则 import 就会去读 argv）。
const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
	main();
}
export { canonicalPayload, PAYLOAD_DOMAIN, ALGORITHM };
