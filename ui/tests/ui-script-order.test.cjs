'use strict';
/*
 * ui-script-order.test.cjs —— 前端脚本加载清单的一致性门槛（t34 迁移至 v2 默认入口契约）
 *
 * 契约变更（t34 / Phase 3 阶段一）：
 *   ui/index.html 已切换为 v2 默认入口（与 ui/v2.html 共用同一套脚本顺序），
 *   旧 v1 launcher.js 23 脚本顺序随 v1 入口退役（历史清单仍保留在 helpers/ui-script-order.cjs
 *   供尚未退役的 ui/js 行为测试使用，映射见 docs/design/v2-2026-12/12-v1-retirement-mapping.md）。
 *
 * 本文件把 v2 入口的四条脚本纪律钉成门槛：
 *   ① V2_SCRIPT_ORDER 与 ui/index.html、ui/v2.html 的 <script src> 顺序逐项相同；
 *   ② 每个清单项在磁盘上必须真实存在，且 index.html 无超长内联业务脚本；
 *   ③ 反向：ui/v2/*.js 每个模块都必须登记进 V2_SCRIPT_ORDER（防"新拆模块忘了接线"）；
 *   ④ 依赖顺序语义：icons → api → v2-system-theme → v2-workspace-core → v2-tabs-common → v2-shell，
 *      且 vendor/three.min.js 不得进入急切入口（仍由 v2-shell.js 懒加载）。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const UI = path.join(ROOT, 'ui');

const V2_SCRIPT_ORDER = [
	'js/icons.js',
	'js/api.js',
	'v2/v2-system-theme.js',
	'v2/v2-workspace-core.js',
	'v2/v2-tabs-common.js',
	'v2/v2-shell.js',
];

const V2_LAZY_SCRIPTS = ['vendor/three.min.js'];

function parseScriptOrder(html) {
	const out = [];
	const re = /<script\b[^>]*\bsrc\s*=\s*"([^"]+)"/gi;
	let m;
	while ((m = re.exec(html)) !== null) {
		const src = m[1].trim().replace(/^\.\//, '');
		if (src) out.push(src);
	}
	return out;
}

function readEntry(name) {
	return fs.readFileSync(path.join(UI, name), 'utf8');
}

test('V2_SCRIPT_ORDER 必须与 ui/index.html 及 ui/v2.html 的 <script src> 顺序逐项一致', () => {
	for (const entry of ['index.html', 'v2.html']) {
		const actual = parseScriptOrder(readEntry(entry));
		assert.deepEqual(actual, V2_SCRIPT_ORDER,
			`${entry} 实际脚本顺序与 V2_SCRIPT_ORDER 不一致`);
	}
});

test('ui/index.html 与 ui/v2.html 里不存在内联业务脚本', () => {
	for (const entry of ['index.html', 'v2.html']) {
		const html = readEntry(entry);
		const inline = [...html.matchAll(/<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi)]
			.map(m => m[1].trim())
			.filter(code => code.length > 0);
		for (const code of inline) {
			const looksLikeLogic = code.length > 200 && (/\bfunction\s+\w+\s*\(/.test(code) || /=>/.test(code));
			assert.equal(looksLikeLogic, false,
				`${entry} 出现较长内联业务脚本，请移到模块并登记进 V2_SCRIPT_ORDER：\n` + code.slice(0, 200));
		}
	}
});

test('清单与懒加载项在磁盘上都必须存在', () => {
	const missing = [...V2_SCRIPT_ORDER, ...V2_LAZY_SCRIPTS]
		.filter(rel => !fs.existsSync(path.join(UI, rel)));
	assert.deepEqual(missing, [], '清单登记了但文件不存在：' + missing.join(', '));
});

test('ui/v2 下的每个 .js 都必须登记进 V2_SCRIPT_ORDER（防"新拆模块没接线"）', () => {
	const onDisk = fs.readdirSync(path.join(UI, 'v2'))
		.filter(f => f.endsWith('.js'))
		.map(f => 'v2/' + f)
		.sort();
	const declared = V2_SCRIPT_ORDER.filter(s => s.startsWith('v2/')).sort();
	assert.deepEqual(onDisk, declared,
		'ui/v2 下的脚本与 V2_SCRIPT_ORDER 不一致：新增脚本必须登记，否则默认入口不会加载它');
});

test('v2 依赖顺序语义：icons → api → v2-system-theme → v2-workspace-core → v2-tabs-common → v2-shell', () => {
	const idx = (rel) => V2_SCRIPT_ORDER.indexOf(rel);
	assert.ok(idx('js/icons.js') < idx('v2/v2-shell.js'), 'icons.js 必须先于 v2-shell.js');
	assert.ok(idx('js/api.js') < idx('v2/v2-shell.js'), 'api.js 必须先于 v2-shell.js');
	assert.ok(idx('v2/v2-system-theme.js') < idx('v2/v2-shell.js'), 'v2-system-theme.js 必须先于 v2-shell.js');
	assert.ok(idx('v2/v2-workspace-core.js') < idx('v2/v2-tabs-common.js'), 'v2-workspace-core.js 必须先于 v2-tabs-common.js');
	assert.ok(idx('v2/v2-tabs-common.js') < idx('v2/v2-shell.js'), 'v2-tabs-common.js 必须先于 v2-shell.js');
	assert.equal(idx('v2/v2-shell.js'), V2_SCRIPT_ORDER.length - 1, 'v2-shell.js 是主壳，必须最后加载');
});

test('懒加载契约：vendor/three.min.js 不进入入口 eager 清单，仍由 v2-shell.js 按需加载', () => {
	for (const entry of ['index.html', 'v2.html']) {
		const declared = parseScriptOrder(readEntry(entry));
		for (const lazy of V2_LAZY_SCRIPTS) {
			assert.equal(declared.includes(lazy), false, `${entry} 不得急切加载 ${lazy}`);
		}
	}
	const shellSrc = fs.readFileSync(path.join(UI, 'v2', 'v2-shell.js'), 'utf8');
	assert.match(shellSrc, /vendor\/three\.min\.js/, 'v2-shell.js 必须保留 three.min.js 按需加载路径');
});
