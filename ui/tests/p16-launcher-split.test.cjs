'use strict';
/*
 * p16-launcher-split.test.cjs — P1-6 第一阶段：launcher.js 职责模块化拆分的边界守卫。
 * 覆盖：
 *  1) 行数硬目标：launcher.js ≤4,000 行（基线 5,570 行），且真实职责代码已移入新模块；
 *  2) 模块边界：modal-host（弹窗/应用内确认）、diagnostics（AI 设置/诊断/恢复/bisect）、
 *     mods-packs（加载器安装/Mod/整合包）导出的函数仍存在于各自模块而非空壳；
 *  3) 加载顺序：index.html 与 ui-script-order.cjs 均把三个模块放在 launcher.js 之前；
 *  4) 全局契约：SG.modalHub / SG.diagnostics / SG.modsPacks 命名空间与 launcher 同名包装保留；
 *  5) 行尾：launcher 与新模块均为纯 LF（无 CRLF/孤立 CR）。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const JS_DIR = path.join(ROOT, 'ui', 'js');
const NEW_MODULES = ['modal-host.js', 'diagnostics.js', 'mods-packs.js'];
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const lines = (f) => fs.readFileSync(f, 'utf8').split('\n').length - (fs.readFileSync(f, 'utf8').endsWith('\n') ? 1 : 0);

test('P16-1: launcher.js 降至 ≤4,000 行且三模块为真实职责代码（非空壳）', () => {
	const launcherPath = path.join(JS_DIR, 'launcher.js');
	const launcherLines = lines(launcherPath);
	assert.ok(launcherLines <= 4000, `launcher.js 行数 ${launcherLines} 必须 ≤4,000（基线 5,570）`);
	const launcher = fs.readFileSync(launcherPath, 'utf8');
	for (const name of ['openModManager', 'openPackManager', 'openInstallLoaderDialog', 'openRecoveryPanel', 'openAiDiagnose', 'appConfirm']) {
		assert.ok(!new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\(`).test(launcher), `launcher.js 不应再定义 ${name}（应已移入模块）`);
	}
	const expected = {
		'modal-host.js': { min: 150, fns: ['function openModal(', 'function closeModal(', 'function appConfirm(', 'function modalFocusable('] },
		'diagnostics.js': { min: 700, fns: ['function openRecoveryPanel(', 'async function openAiDiagnose(', 'function openAiManage(', 'function mapAiErrorCodeToI18nKey(', 'const AI_PRESETS ='] },
		'mods-packs.js': { min: 350, fns: ['async function openModManager(', 'async function openPackManager(', 'async function openInstallLoaderDialog('] },
	};
	for (const [file, spec] of Object.entries(expected)) {
		const src = fs.readFileSync(path.join(JS_DIR, file), 'utf8');
		const n = lines(path.join(JS_DIR, file));
		assert.ok(n >= spec.min, `${file} 行数 ${n} 应 ≥${spec.min}（真实职责搬移）`);
		for (const marker of spec.fns) assert.ok(src.includes(marker), `${file} 缺少真实函数 ${marker}`);
		assert.ok(!/^\s*\/\/\s*(?:stub|空壳|占位)/m.test(src), `${file} 不得用占位注释充当模块`);
	}
	assert.ok(launcher.includes('function goTo('), 'launcher.js 仍保留导航/状态编排核心');
});

test('P16-2: 三模块按依赖顺序在 launcher.js 之前加载（index.html + SCRIPT_ORDER + 闭包门）', () => {
	const html = read('ui/index.html');
	const order = [
		'js/modal-host.js',
		'js/diagnostics.js',
		'js/mods-packs.js',
		'js/launcher.js',
	];
	let last = -1;
	for (const src of order) {
		const i = html.indexOf(`<script src="${src}"></script>`);
		assert.ok(i > 0, `index.html 必须引用 ${src}`);
		assert.ok(i > last, `${src} 必须在依赖顺序中位于前一项之后`);
		last = i;
	}
	const helper = read('ui/tests/helpers/ui-script-order.cjs');
	const mods = NEW_MODULES.map(f => `'js/${f}'`);
	let prev = -1;
	for (const src of [...mods, "'js/launcher.js'"]) {
		const i = helper.indexOf(src);
		assert.ok(i > 0, `SCRIPT_ORDER 必须包含 ${src}`);
		assert.ok(i > prev, `SCRIPT_ORDER 顺序错误：${src}`);
		prev = i;
	}
});

test('P16-3: 全局命名空间与 launcher 同名包装保留，预览=应用链路可继续注入', () => {
	const launcher = read('ui/js/launcher.js');
	for (const snippet of [
		'= SG.modalHub;', '= SG.diagnostics;', '= SG.modsPacks;',
		'SG.modalHub.wire(', 'SG.diagnostics.wire(', 'SG.modsPacks.wire(',
		'SG.closeModal = closeModal;', 'SG.openModal = openModal;',
		'SG.openRecoveryForSelected = openRecoveryForSelected;',
	]) assert.ok(launcher.includes(snippet), `launcher.js 缺少模块接线/契约：${snippet}`);
	const modal = read('ui/js/modal-host.js');
	assert.ok(modal.includes('SG.modalHub = { wire,'), 'modal-host 必须暴露 SG.modalHub.wire');
	const diag = read('ui/js/diagnostics.js');
	assert.ok(diag.includes('SG.diagnostics = { wire,'), 'diagnostics 必须暴露 SG.diagnostics.wire');
	const mods = read('ui/js/mods-packs.js');
	assert.ok(mods.includes('SG.modsPacks = { wire,'), 'mods-packs 必须暴露 SG.modsPacks.wire');
	for (const ns of ['wire', 'openModal', 'closeModal', 'appConfirm', 'registerModalAborter']) {
		assert.ok(modal.includes(ns), `modal-host 导出 ${ns}`);
	}
	assert.ok(diag.includes('openAiDiagnose') && diag.includes('openRecoveryPanel') && diag.includes('AI_PRESETS'));
	assert.ok(mods.includes('openModManager') && mods.includes('openPackManager'));
});

function pureLf(file) {
	const raw = read(file);
	if (!raw.includes('\r')) return true;
	// Windows core.autocrlf 干净检出可能把已提交的 LF blob 写成 CRLF；
	// 仅当文件无未提交改动且 HEAD blob 为纯 LF 时接受，未提交的 CRLF 一律判红。
	try {
		const dirty = execFileSync('git', ['status', '--porcelain', '--', file], { cwd: ROOT, encoding: 'utf8' }).trim();
		if (dirty) return false;
		const blob = execFileSync('git', ['show', 'HEAD:' + file], { cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
		return !blob.includes('\r');
	} catch (e) { return false; }
}
test('P16-4: launcher 与新模块均为纯 LF，无整文件换行风险', () => {
	for (const file of ['ui/js/launcher.js', ...NEW_MODULES.map(f => `ui/js/${f}`)]) {
		assert.ok(pureLf(file), `${file} 不得含 CR/CRLF（须纯 LF；未提交 CRLF 或 HEAD blob 含 CR 均判红）`);
	}
});
