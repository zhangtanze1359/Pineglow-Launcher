'use strict';
/*
 * ui-icons-guard.test.cjs —— T-71 本地 Lucide UI 图标子集与单一图标体系守卫
 * ---------------------------------------------------------------------------
 * 按 T-67 审计报告 §4 落地的硬约束：
 *   1. 本地静态子集（ui/js/icons.js）是全站唯一 UI 图标权威源，ISC 许可，零 CDN；
 *   2. 3 份历史重复 uiIcon 副本（launcher.js / downloads.js / skins.js）统一委托 SG.icons；
 *   3. 禁止在 ui/js/ 新增裸 <svg>（领域插画白名单除外；遗留散落内联仅允许只减不增）；
 *   4. 禁止混入第二套图标库或外联图标 CDN（Heroicons / Phosphor / FontAwesome / Iconify 等）。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const UI_DIR = path.join(ROOT, 'ui');
const JS_DIR = path.join(UI_DIR, 'js');
const CSS_DIR = path.join(UI_DIR, 'css');
const ICONS_PATH = path.join(JS_DIR, 'icons.js');
const icons = require(ICONS_PATH);

const REQUIRED_LUCIDE_ICONS = [
	'minus', 'square', 'x', 'search', 'layout-grid', 'compass', 'clock',
	'gem', 'newspaper', 'download', 'settings', 'panel-left', 'play', 'box',
	'layers', 'globe', 'server', 'folder', 'trash-2', 'user', 'ellipsis',
	'plus', 'chevron-right', 'git-fork', 'upload', 'app-window',
];

test('T-71-1: ui/js/icons.js 具备 ISC 许可声明、覆盖审计清单全部 Lucide 图标且规范渲染', () => {
	const src = fs.readFileSync(ICONS_PATH, 'utf8');
	assert.match(src, /ISC License/i, '必须保留 Lucide ISC 许可证说明');
	assert.doesNotMatch(src, /cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com/i, '严禁依赖任何外部 CDN');

	for (const name of REQUIRED_LUCIDE_ICONS) {
		assert.equal(icons.has(name), true, `缺少审计清单中的 Lucide 图标：${name}`);
		const html = icons.svg(name);
		assert.match(html, /^<svg viewBox="0 0 24 24"[^>]*aria-hidden="true">[\s\S]+<\/svg>$/, `${name} 必须输出合法 24x24 且 aria-hidden 的 SVG`);
		assert.match(html, /fill="none" stroke="currentColor"/, `${name} 必须统一走 currentColor 线框规范`);
	}

	// 兼容别名与未知图标兜底（防空 SVG，与 launcher-ui-pure 契约一致）
	assert.equal(icons.svg('cube'), icons.svg('box'));
	assert.equal(icons.svg('world'), icons.svg('globe'));
	assert.equal(icons.svg('trash'), icons.svg('trash-2'));
	assert.equal(icons.svg('close'), icons.svg('x'));
	assert.equal(icons.svg('unknown-icon-xyz'), icons.svg('cube'), '未知图标必须回退到 cube/box');
});

test('T-71-2: launcher.js / downloads.js / skins.js 已消除重复 uiIcon 路径表，统一委托 SG.icons', () => {
	const launcher = ['modal-host.js','diagnostics.js','mods-packs.js','views-launch.js','launcher.js'].map(f => fs.readFileSync(path.join(JS_DIR, f), 'utf8')).join('\n');
	const downloads = fs.readFileSync(path.join(JS_DIR, 'downloads.js'), 'utf8');
	const skins = fs.readFileSync(path.join(JS_DIR, 'skins.js'), 'utf8');

	assert.doesNotMatch(downloads, /UI_ICON_PATHS/, 'downloads.js 不得保留旧 UI_ICON_PATHS 拷贝');
	assert.match(downloads, /function uiIcon\([^)]*\)\s*\{[\s\S]*?SG\.icons\.svg\(/, 'downloads.js 的 uiIcon 必须委托 SG.icons.svg');
	assert.match(skins, /function uiIcon\([^)]*\)\s*\{[\s\S]*?SG\.icons\.svg\(/, 'skins.js 的 uiIcon 必须委托 SG.icons.svg');
	assert.match(launcher, /function uiIcon\([^)]*\)\s*\{[\s\S]*?SG\.icons\.svg\(/, 'launcher.js 的 uiIcon 必须委托 SG.icons.svg');
});

test('T-71-3: 禁止在 ui/js/ 新增裸 <svg>（领域插画白名单与历史只减不增上限除外）', () => {
	// 合法上限：
	// - icons.js：唯一 UI 图标渲染入口（1 处模板）
	// - skin-visuals.js / settings.js：T-67 §4.2 B 明确的领域插画（像素 Steve 与 mock 披风），非 UI 图标
	// - 其余 4 文件为批次1尚未收口的既有散落内联 UI 图标，只允许继续减少、绝不允许增加
	const MAX_SVG_PER_FILE = {
		'icons.js': 1,
		'skin-visuals.js': 2,
		'settings.js': 1,
		'launcher.js': 0,
		'views-launch.js': 2, // P1-6 第二阶段：存档/服务器视图的两处既有内联 svg 随代码搬移（总数由 5 降为 2，未新增）
		'skins.js': 2,
		'playtime.js': 2,
		'content.js': 1,
	};

	const violations = [];
	for (const file of fs.readdirSync(JS_DIR).filter(f => f.endsWith('.js')).sort()) {
		const src = fs.readFileSync(path.join(JS_DIR, file), 'utf8');
		const count = (src.match(/<svg\b/gi) || []).length;
		const cap = Object.prototype.hasOwnProperty.call(MAX_SVG_PER_FILE, file) ? MAX_SVG_PER_FILE[file] : 0;
		if (count > cap) {
			violations.push(`${file}: 发现 ${count} 处裸 <svg>（允许上限 ${cap}），新 UI 图标请走 SG.icons.svg(...)`);
		}
	}
	assert.deepEqual(violations, [], '检测到新增裸 <svg>：\n' + violations.join('\n'));
});

test('T-71-4: 禁止在 ui/ 中混入第二套图标库或外联图标/字体 CDN', () => {
	const FORBIDDEN_RE = /\b(heroicons|phosphor-icons|fontawesome|font-awesome|remixicon|tabler-icons|feather-icons|material-icons|material-symbols|iconify)\b|cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com|fonts\.googleapis\.com|lucide(?:\.min)?\.js/i;

	const V2_DIR = path.join(UI_DIR, 'v2');
	const targets = [
		path.join(UI_DIR, 'index.html'),
		...(fs.existsSync(path.join(UI_DIR, 'v2.html')) ? [path.join(UI_DIR, 'v2.html')] : []),
		...(fs.existsSync(CSS_DIR) ? fs.readdirSync(CSS_DIR).filter(f => f.endsWith('.css')).map(f => path.join(CSS_DIR, f)) : []),
		...(fs.existsSync(V2_DIR) ? fs.readdirSync(V2_DIR).filter(f => /\.(css|js)$/.test(f)).map(f => path.join(V2_DIR, f)) : []),
		...fs.readdirSync(JS_DIR).filter(f => f.endsWith('.js')).map(f => path.join(JS_DIR, f)),
	];

	const hits = [];
	for (const full of targets) {
		const rel = path.relative(ROOT, full).replace(/\\/g, '/');
		const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
		lines.forEach((line, idx) => {
			// 允许 icons.js 文件头注释里用文字说明「严禁混用 ...」
			if (rel === 'ui/js/icons.js' && idx < 12) return;
			const m = line.match(FORBIDDEN_RE);
			if (m) hits.push(`${rel}:${idx + 1} 命中禁用项 "${m[0]}"`);
		});
	}
	assert.deepEqual(hits, [], '检测到第二套图标库或外部 CDN：\n' + hits.join('\n'));
});
