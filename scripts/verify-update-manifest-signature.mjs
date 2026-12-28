#!/usr/bin/env node
/*
 * verify-update-manifest-signature.mjs —— 用**客户端内置信任库**验收线上更新清单（2026-12-27）。
 *
 * 用途：release.yml 签完 manifest / update.json 之后，先在 CI 或本机验一遍，
 * 不要等用户启动器报 UPD-SIG-* 才发现签错。判据与客户端 `UpdateSignatureVerifier.Verify` 同口径：
 *   UPD-SIG-001 缺签名 / UPD-SIG-002 算法不对 / UPD-SIG-003 未知 KeyId /
 *   UPD-SIG-005 签名编码非法（非 Base64 或长度≠64） / UPD-SIG-006 验签失败。
 * 这里只验**内置公钥**（pg-update-2026a）；临时公钥/轮换公钥用 --pubkey 显式给。
 *
 * 用法：
 *   node scripts/verify-update-manifest-signature.mjs --manifest <本地文件或 https URL> [--pubkey <base64 spki>] [--key-id <id>]
 * 退出码：0 PASS / 1 FAIL / 2 用法或取清单失败。
 */
'use strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PAYLOAD_DOMAIN = 'pineglow-update-manifest-v1';
// 2026-12-27 轮换：默认校验新 KeyId（对应 UpdateSignatureVerifier.ProductionKey2027A）。
// 验旧清单时显式传 --key-id pg-update-2026a --pubkey <旧公钥>。
const DEFAULT_KEY_ID = 'pg-update-2027a';
// 与 UpdateSignatureVerifier.ProductionKey2026A 同一常量（改动时两边一起改，测试会钉住）。
const DEFAULT_PUBKEY_SPKI = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEbOeGRh2p3Hn5bJh0K4YFWTnimun2DeXGfNOl62ElXPAXIiDECxdyodXLddC1kLKJPzd/ktludIvDuxI5Ga6RiA==';
const LEGACY_KEY_ID = 'pg-update-2026a';
const LEGACY_PUBKEY_SPKI = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEA+mQLcnnKckaz8WCl12TQyrt+ZXny8DH2Ipy5f59o5oxb7jrLAye+dN/rRuN3+SQmx4ZX6ftwmEwwHJN4sg2cg==';

function parseArgs(argv) {
	const out = { manifest: null, pubkey: DEFAULT_PUBKEY_SPKI, keyId: DEFAULT_KEY_ID };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--manifest') out.manifest = argv[++i];
		else if (a === '--pubkey') out.pubkey = argv[++i];
		else if (a === '--key-id') out.keyId = argv[++i];
		else if (a === '--help' || a === '-h') out.help = true;
	}
	return out;
}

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
	// OPEN-14（A 方案）：与 sign-update-manifest.mjs、UpdateSignatureVerifier.CanonicalPayload 同一条件。
	if (String(m.packageUrl || '').trim() !== '') {
		fields.push(['packageUrl', m.packageUrl]);
		fields.push(['packageSha256', String(m.packageSha256 || '').trim().toLowerCase()]);
		fields.push(['packageSize', String(m.packageSize)]);
	}
	fields.push(['signatureAlgorithm', 'ES256']);
	fields.push(['keyId', (m.keyId || '').trim()]);
	let payload = PAYLOAD_DOMAIN + '\n';
	for (const [name, value] of fields) payload += name + '=' + String(value).length + ':' + value + '\n';
	return payload;
 }

async function loadManifest(target) {
	if (/^https?:\/\//i.test(target)) {
		const res = await fetch(target, { headers: { 'user-agent': 'pineglow-update-signature-check/1.0' } });
		if (!res.ok) throw new Error('取清单失败：HTTP ' + res.status + ' ' + target);
		return { where: target, manifest: await res.json() };
	}
	const file = target;
	if (!fs.existsSync(file)) throw new Error('找不到清单：' + file);
	return { where: file, manifest: JSON.parse(fs.readFileSync(file, 'utf8')) };
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	if (args.help) {
		console.log('用法: node scripts/verify-update-manifest-signature.mjs --manifest <文件或 https URL> [--pubkey b64] [--key-id id]');
		return;
	}
	if (!args.manifest) { console.error('[verify-update] 缺少 --manifest'); process.exit(2); }

	let loaded;
	try {
		loaded = await loadManifest(args.manifest);
	} catch (e) {
		console.error('[verify-update] ' + e.message);
		process.exit(2);
	}
	const m = loaded.manifest;
	const verdict = (ok, code, detail) => {
		console.log('[verify-update] ' + (ok ? 'PASS' : 'FAIL') + ' ' + code + ' :: ' + detail + ' :: ' + loaded.where);
		process.exit(ok ? 0 : 1);
	};

	if (!m || typeof m !== 'object') verdict(false, 'UPD-SIG-001', '清单不是对象');
	if (!String(m.signature || '').trim()) verdict(false, 'UPD-SIG-001', '缺少独立签名（release.yml 未签名？）');
	if (String(m.signatureAlgorithm || '').trim().toUpperCase() !== 'ES256') {
		verdict(false, 'UPD-SIG-002', '签名算法必须是 ES256，实际：' + (m.signatureAlgorithm || '（未声明）'));
	}
	const keyId = String(m.keyId || '').trim();
	if (!keyId) verdict(false, 'UPD-SIG-003', '缺少 KeyId');
	if (keyId !== args.keyId) verdict(false, 'UPD-SIG-003', 'KeyId 不是本验签脚本信任的 ' + args.keyId + '，实际：' + keyId);

	let signature;
	try {
		signature = Buffer.from(String(m.signature).trim(), 'base64');
	} catch {
		verdict(false, 'UPD-SIG-005', '签名不是合法 Base64');
	}
	if (signature.length !== 64) verdict(false, 'UPD-SIG-005', '签名长度不是 64 字节 P1363，实际：' + signature.length);

	let publicKey;
	try {
		publicKey = crypto.createPublicKey({ key: Buffer.from(args.pubkey, 'base64'), format: 'der', type: 'spki' });
	} catch (e) {
		console.error('[verify-update] 内置公钥无法解析（脚本损坏）：' + e.message);
		process.exit(2);
	}

	const payload = Buffer.from(canonicalPayload(m), 'utf8');
	const ok = crypto.verify('sha256', payload, { key: publicKey, dsaEncoding: 'ieee-p1363' }, signature);
	if (!ok) verdict(false, 'UPD-SIG-006', '签名校验失败：内容与签名不匹配，或并非对应私钥签发');
	verdict(true, 'OK', 'version=' + m.version + ' keyId=' + keyId + ' sha256=' + String(m.sha256).slice(0, 12) + '…');
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
	main().catch((e) => { console.error('[verify-update] FATAL ' + (e && e.message || e)); process.exit(2); });
}
export { canonicalPayload, DEFAULT_PUBKEY_SPKI, DEFAULT_KEY_ID, LEGACY_KEY_ID, LEGACY_PUBKEY_SPKI, PAYLOAD_DOMAIN };
