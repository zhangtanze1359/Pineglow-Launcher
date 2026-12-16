'use strict';
/*
 * design-tokens-v15.test.cjs — T-10 落地新设计 token 与主题基座的可执行守卫
 * ---------------------------------------------------------------------------
 * 覆盖：
 *   1. v1.5 设计系统 token（03-design-language.md §2–§8）四层 CSS 最终值：
 *      表面/文字/强调/状态/发丝线/阴影/玻璃档位/圆角/间距/字体/z-index/加载器身份色；
 *   2. 主题工作室：暗/浅默认语义色更新；新增/变更 token 进入白名单与派生公式；
 *      派生预览全部通过白名单与安全值校验；主题覆盖仍只注入白名单 token；
 *   3. 对比度：暗色核心组合通过 AA/AAA；浅色派生主按钮 ink 对 accent ≥ 4.5；
 *   4. scripts/check-css-tokens.cjs 四层审计含 visual-overlay.css 且运行态允许清单仅豁免
 *      已知 JS 行内变量（--island-progress），未知未定义引用仍被拒绝。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const CSS_DIR = path.join(ROOT, 'ui', 'css');
const CSS_FILES = ['figma.css', 'pineglow.css', 'redesign.css', 'visual-overlay.css'];
const THEME_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'theme-studio.js'), 'utf8');
const INDEX_HTML = fs.readFileSync(path.join(ROOT, 'ui', 'index.html'), 'utf8');

function loadThemeCore() {
	const ctx = { SG: { apiMode: 'test' }, console, setTimeout, clearTimeout };
	ctx.window = ctx;
	ctx.self = ctx;
	vm.createContext(ctx);
	vm.runInContext(THEME_JS, ctx);
	return ctx.SG.themeStudio.core;
}

/** 按 check-css-tokens 的同一口径收集 :root 定义（后加载层覆盖前者）。 */
function collectEffectiveTokens() {
	const defs = new Map();
	for (const file of CSS_FILES) {
		const lines = fs.readFileSync(path.join(CSS_DIR, file), 'utf8').split('\n');
		let depth = 0;
		let inRoot = false;
		lines.forEach((line) => {
			if (!inRoot && /:root\s*\{/.test(line)) { inRoot = true; depth = 0; }
			if (!inRoot) return;
			depth += (line.match(/\{/g) || []).length - (line.match(/\}/g) || []).length;
			const re = /(--[a-zA-Z0-9-]+)\s*:\s*([^;}]+)/g;
			let m;
			while ((m = re.exec(line))) defs.set(m[1], m[2].trim());
			if (depth <= 0 && /\}/.test(line)) inRoot = false;
		});
	}
	return defs;
}

const TOKENS = collectEffectiveTokens();

test('V15-T1: v1.5 设计 token 四层 CSS 最终值与 03-design-language.md / 总方案 §2 一致', () => {
	const expected = {
		'--bg': '#080d0d', '--side': '#0c1212', '--surface': '#111918', '--card': '#141e1d',
		'--card-2': '#182422', '--input': '#0b1111', '--overlay': '#121b1a',
		'--fg': '#f1f6f4', '--fg-2': '#c2d1cc', '--muted': '#7f958e', '--ink': '#041c14',
		'--accent': '#4dd8a8', '--accent-hover': '#6ae6bc', '--accent-bright': '#95f4d3',
		'--accent-deep': '#24926e', '--accent-t': '#76ecc3',
		'--accent-dim': 'rgba(77, 216, 168, 0.12)', '--accent-border': 'rgba(77, 216, 168, 0.32)',
		'--info': '#78c4ff', '--success': '#4ade80', '--warn': '#f5b95b',
		'--warn-soft': 'rgba(245, 185, 91, 0.12)', '--warn-border': 'rgba(245, 185, 91, 0.34)',
		'--danger': '#ff7b91', '--danger-soft': 'rgba(255, 123, 145, 0.12)',
		'--danger-border': 'rgba(255, 123, 145, 0.38)', '--danger-t': '#ff9fb0',
		'--hair': 'rgba(206, 238, 226, 0.085)', '--hair-soft': 'rgba(206, 238, 226, 0.048)',
		'--hair2': 'rgba(206, 238, 226, 0.15)', '--hair-2': 'var(--hair2)',
		'--surface-hover': 'rgba(206, 238, 226, 0.055)',
		'--spec-top': 'inset 0 1px 0 rgba(255, 255, 255, 0.06)',
		'--shadow-1': 'var(--spec-top), 0 4px 16px rgba(0, 0, 0, 0.28)',
		'--shadow-2': 'inset 0 1px 0 rgba(255, 255, 255, 0.10), 0 18px 44px rgba(0, 0, 0, 0.48)',
		'--glass-subtle-base': 'color-mix(in srgb, var(--bg) 78%, transparent)',
		'--glass-standard-base': 'color-mix(in srgb, var(--surface) 84%, transparent)',
		'--glass-elevated-base': 'color-mix(in srgb, var(--surface) 88%, transparent)',
		'--glass-subtle-blur': '12px', '--glass-standard-blur': '18px', '--glass-elevated-blur': '24px',
		'--loader-fabric': '#6c9eff', '--loader-forge': '#e39a6b', '--loader-neoforge': '#c084fc',
		'--loader-quilt': '#f0a6ca', '--loader-vanilla': '#9aaea8',
		'--r-xs': '4px', '--r-control': '8px', '--radius': '10px', '--r-card': '14px',
		'--r-hero': '20px', '--r-island': '22px', '--r-pill': '999px',
		'--space-1': '4px', '--space-2': '8px', '--space-3': '12px', '--space-4': '16px',
		'--space-5': '20px', '--space-6': '24px', '--space-8': '32px',
		'--dur-fast': '120ms', '--dur-base': '200ms', '--dur-slow': '320ms',
		'--ease-out-soft': 'cubic-bezier(0.22, 0.61, 0.36, 1)',
		'--ease-spring': 'cubic-bezier(0.2, 0.9, 0.2, 1.04)',
		'--side-w': '236px',
		'--z-topbar': '20', '--z-filter': '10', '--z-toast': '1000', '--z-menu': '1040',
		'--z-drawer': '1060', '--z-palette': '1080', '--z-island-pinned': '1100',
		'--z-skip-link': '2000', '--z-drop-overlay': '9999',
	};
	for (const [key, value] of Object.entries(expected)) {
		assert.equal(TOKENS.get(key), value, `${key} 应为 ${value}，实际 ${TOKENS.get(key)}`);
	}
	assert.match(TOKENS.get('--moon-gold') || '', /color-mix\(in srgb, var\(--accent\) 24%, #f6e7bd\)/);
	assert.match(TOKENS.get('--font-head') || '', /PingFang SC/);
	assert.match(TOKENS.get('--font-body') || '', /PingFang SC/);
	assert.match(TOKENS.get('--font-mono') || '', /Cascadia Code/);
	assert.ok((TOKENS.get('--font-mono') || '').includes('JetBrains Mono'));
});

test('V15-T2: 层 token 已在样式规则中生效（topbar / filter / toast / modal / menu / skip-link / drop-overlay）', () => {
	const figma = fs.readFileSync(path.join(CSS_DIR, 'figma.css'), 'utf8');
	const redesign = fs.readFileSync(path.join(CSS_DIR, 'redesign.css'), 'utf8');
	const overlay = fs.readFileSync(path.join(CSS_DIR, 'visual-overlay.css'), 'utf8');
	assert.match(redesign, /\.pg-topbar\s*\{[\s\S]*?z-index:\s*var\(--z-topbar\);/);
	assert.match(overlay, /\.pt-filter-bar\s*\{[\s\S]*?z-index:\s*var\(--z-filter\);/);
	assert.match(overlay, /\.dl-filter-bar\s*\{[\s\S]*?z-index:\s*var\(--z-filter\);/);
	assert.match(overlay, /\.settings-subnav\s*\{[\s\S]*?z-index:\s*var\(--z-filter\);/);
	assert.match(figma, /\.toast\s*\{[\s\S]*?z-index:\s*var\(--z-toast\);/);
	assert.match(figma, /\.modal-host\s*\{[\s\S]*?z-index:\s*var\(--z-drawer\);/);
	assert.match(figma, /\.drop-overlay\s*\{[\s\S]*?z-index:\s*var\(--z-drop-overlay\);/);
	assert.match(figma, /\.skip-link\s*\{[\s\S]*?z-index:\s*var\(--z-skip-link\);/);
	assert.match(redesign, /\.inst-menu-layer\s*\{[\s\S]*?z-index:\s*var\(--z-menu\);/);
	assert.match(redesign, /\.inst-menu-panel\s*\{[\s\S]*?z-index:\s*calc\(var\(--z-menu\) \+ 1\);/);
});

test('V15-T3: 主题工作室默认语义色、白名单与派生公式覆盖 v1.5 新增/变更 token', () => {
	const core = loadThemeCore();
	assert.deepEqual({ ...core.DEFAULT_SEMANTIC_TOKENS }, {
		accent: '#4dd8a8', bg: '#080d0d', surface: '#111918', surface2: '#182422',
		border: '#25302e', text: '#f1f6f4', muted: '#7f958e', danger: '#ff7b91',
	});
	assert.deepEqual({ ...core.DEFAULT_LIGHT_SEMANTIC_TOKENS }, {
		accent: '#0f9b6e', bg: '#f3f7f5', surface: '#ffffff', surface2: '#f6faf8',
		border: '#cbd8d4', text: '#10201b', muted: '#5e7870', danger: '#d93855',
	});

	const dark = core.derivePreviewTokens(core.DEFAULT_SEMANTIC_TOKENS, {});
	const expectedDark = {
		'--bg': '#080d0d', '--side': '#0c1212', '--surface': '#111918', '--card': '#141e1d',
		'--card-2': '#182422', '--input': '#0b1111', '--overlay': '#121b1a',
		'--fg': '#f1f6f4', '--fg-2': '#c2d1cc', '--muted': '#7f958e', '--accent': '#4dd8a8',
		'--accent-dim': 'rgba(77, 216, 168, 0.12)', '--accent-border': 'rgba(77, 216, 168, 0.32)',
		'--hair2': 'rgba(206, 238, 226, 0.15)', '--hair-2': 'rgba(206, 238, 226, 0.15)', '--hair-soft': 'rgba(206, 238, 226, 0.048)',
		'--moon-gold': '#cde3b8', '--moon-gold-soft': 'rgba(205, 227, 184, 0.12)',
		'--moon-gold-border': 'rgba(205, 227, 184, 0.32)',
		'--warn': '#f5b95b', '--warn-soft': 'rgba(245, 185, 91, 0.12)',
		'--warn-border': 'rgba(245, 185, 91, 0.34)',
		'--danger-soft': 'rgba(255, 123, 145, 0.12)',
		'--glass-subtle-base': 'rgba(8, 13, 13, 0.78)',
		'--glass-standard-base': 'rgba(17, 25, 24, 0.84)',
		'--glass-elevated-base': 'rgba(17, 25, 24, 0.88)',
		'--loader-fabric': '#6c9eff', '--loader-forge': '#e39a6b', '--loader-neoforge': '#c084fc',
		'--loader-quilt': '#f0a6ca', '--loader-vanilla': '#9aaea8',
	};
	for (const [key, value] of Object.entries(expectedDark)) {
		assert.equal(dark[key], value, `派生 ${key} 应为 ${value}，实际 ${dark[key]}`);
	}

	const light = core.derivePreviewTokens(core.DEFAULT_LIGHT_SEMANTIC_TOKENS, {});
	const expectedLight = {
		'--bg': '#f3f7f5', '--side': '#e9f0ed', '--surface': '#ffffff', '--card': '#ffffff',
		'--card-2': '#f6faf8', '--input': '#edf3f0', '--fg': '#10201b', '--muted': '#5e7870',
		'--accent': '#0f9b6e', '--accent-dim': 'rgba(15, 155, 110, 0.1)',
		'--accent-border': 'rgba(15, 155, 110, 0.28)',
		'--warn-soft': 'rgba(245, 185, 91, 0.12)',
	};
	for (const [key, value] of Object.entries(expectedLight)) {
		assert.equal(light[key], value, `浅色派生 ${key} 应为 ${value}，实际 ${light[key]}`);
	}

	// 派生全量：白名单内 + 安全值校验通过，buildOverrideCss 可注入新 token
	for (const [label, map] of [['dark', dark], ['light', light]]) {
		for (const [key, value] of Object.entries(map)) {
			assert.ok(core.ALLOWED_CSS_TOKENS.has(key), `${label} 派生 token ${key} 必须在白名单`);
			assert.ok(core.isSafeCssTokenValue(key, value), `${label} 派生 token ${key}=${value} 未通过安全校验`);
		}
		const css = core.buildOverrideCss(map, {});
		for (const key of ['--hair-2', '--hair-soft', '--moon-gold', '--warn-soft', '--warn-border', '--glass-standard-base', '--loader-fabric']) {
			assert.match(css, new RegExp(`${key}:`), `${label} 覆盖层应包含 ${key}`);
		}
	}
	// 先白名单 + 安全校验仍然拒绝未知 token / 注入值
	const filtered = core.buildOverrideCss({ '--unknown-v15': '#123456', '--bg': '#101414; } body { color: red;' }, {});
	assert.doesNotMatch(filtered, /--unknown-v15/);
	assert.doesNotMatch(filtered, /body\s*\{/);

	// 样式表加载顺序：visual-overlay 必须最后，覆盖层 <style> 才能继续覆盖它
	const order = CSS_FILES.map(f => INDEX_HTML.indexOf('css/' + f));
	for (let i = 0; i < order.length; i++) assert.ok(order[i] >= 0, `index.html 缺少 ${CSS_FILES[i]}`);
	assert.ok(order[0] < order[1] && order[1] < order[2] && order[2] < order[3], '四层 CSS 顺序必须保持 figma→pineglow→redesign→visual-overlay');
});

test('V15-T4: 对比度守卫——暗色核心组合 AA+，浅色派生主按钮 ink 对 accent ≥ 4.5', () => {
	const core = loadThemeCore();
	const dark = core.derivePreviewTokens(core.DEFAULT_SEMANTIC_TOKENS, {});
	const light = core.derivePreviewTokens(core.DEFAULT_LIGHT_SEMANTIC_TOKENS, {});
	const pairs = [
		[dark['--fg'], dark['--bg'], 15, 'dark fg on bg'],
		[dark['--fg-2'], dark['--surface'], 10, 'dark fg-2 on surface'],
		[dark['--muted'], dark['--surface'], 4.5, 'dark muted on surface'],
		[dark['--accent-t'] || '#76ecc3', dark['--surface'], 4.5, 'dark accent-t on surface'],
		['#ff9fb0', '#111918', 4.5, 'dark danger-t on surface'],
		[light['--fg'], light['--surface'], 12, 'light fg on surface'],
		[light['--muted'], light['--surface'], 4.5, 'light muted on surface'],
		[light['--accent'], '#ffffff', 3, 'light accent on surface (UI/large text only)'],
	];
	for (const [fg, bg, min, label] of pairs) {
		const cr = core.contrastRatio(fg, bg);
		assert.ok(cr >= min, `${label} 对比度 ${cr.toFixed(2)} 应 ≥ ${min}`);
	}
	// buildOverrideCss 的 T-80 对比度兜底：浅色 accent #0f9b6e 上的 ink 必须 ≥ 4.5
	const lightCss = core.buildOverrideCss(light, {});
	const inkMatch = lightCss.match(/--ink:\s*(#[0-9a-fA-F]{6});/);
	assert.ok(inkMatch, '浅色覆盖层必须包含 --ink');
	const cr = core.contrastRatio(inkMatch[1], light['--accent']);
	assert.ok(cr >= 4.5, `浅色主按钮 ink ${inkMatch[1]} on ${light['--accent']} 对比度 ${cr.toFixed(2)} 应 ≥ 4.5`);
});

test('V15-T5: token 审计覆盖 visual-overlay.css 且运行态允许清单不放过未知未定义引用', () => {
	const checker = path.join(ROOT, 'scripts', 'check-css-tokens.cjs');
	const real = spawnSync(process.execPath, [checker], { cwd: ROOT, encoding: 'utf8' });
	assert.equal(real.status, 0, `真实 ui/ 应通过 token 审计：\n${real.stdout}\n${real.stderr}`);
	assert.match(real.stdout, /四层 CSS/, '审计应声明覆盖四层 CSS');
	assert.match(real.stdout, /个 token/, '审计应输出 token 数量');

	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pineglow-v15-token-'));
	try {
		const cssDir = path.join(tmp, 'ui', 'css');
		fs.mkdirSync(cssDir, { recursive: true });
		for (const name of CSS_FILES) fs.copyFileSync(path.join(CSS_DIR, name), path.join(cssDir, name));
		const overlay = path.join(cssDir, 'visual-overlay.css');
		const original = fs.readFileSync(overlay, 'utf8');

		fs.writeFileSync(overlay, original + '\n.bad-v15 { color: #ff00ff; }\n', 'utf8');
		const badHex = spawnSync(process.execPath, [checker], { cwd: tmp, encoding: 'utf8' });
		assert.notEqual(badHex.status, 0, 'visual-overlay.css 的字面色值必须被审计拒绝');

		fs.writeFileSync(overlay, original + '\n.bad-v15 { color: var(--missing-v15-token); }\n', 'utf8');
		const badVar = spawnSync(process.execPath, [checker], { cwd: tmp, encoding: 'utf8' });
		assert.notEqual(badVar.status, 0, 'visual-overlay.css 的未知未定义 token 必须被拒绝');

		fs.writeFileSync(overlay, original + '\n.ok-v15 { background: var(--island-progress, 0%); }\n', 'utf8');
		const runtimeOk = spawnSync(process.execPath, [checker], { cwd: tmp, encoding: 'utf8' });
		assert.equal(runtimeOk.status, 0, `运行态行内变量 --island-progress 应被允许：\n${runtimeOk.stdout}\n${runtimeOk.stderr}`);
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});
