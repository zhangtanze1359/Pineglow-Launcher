'use strict';
/*
 * l04-theme-spec.test.cjs — T-13 L-04：浅色派生公式与规范色阶统一。
 * 验证：
 *  1) 默认暗色派生 88 键与静态 :root（03 §2.1–2.3 规范）解析值逐键一致；
 *  2) 默认浅色派生关键色阶与 03 §2.1/§2.3/01 mockup 浅色规范一致（含 L-04 点名的
 *     --input2/--log/--surface-ink/--border-hover/--border-strong/accent-*）；
 *  3) 明暗对比度硬规则（§2.5）：light --ink on accent ≥4.5、muted on surface/card-2 ≥4.5 等；
 *  4) 自定义主题仍走派生公式（紫色/浅色自定义 accent 不被默认表覆盖）。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const CSS_FILES = ['figma.css', 'pineglow.css', 'redesign.css', 'visual-overlay.css'];
const THEME_JS = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'theme-studio.js'), 'utf8');

function loadCore() {
	const ctx = { SG: { apiMode: 'test' }, console, setTimeout, clearTimeout };
	ctx.window = ctx; ctx.self = ctx;
	vm.createContext(ctx);
	vm.runInContext(THEME_JS, ctx);
	return ctx.SG.themeStudio.core;
}

/** 与 check-css-tokens 同口径取四层 CSS 的 :root 生效定义。 */
function collectRoot() {
	const defs = new Map();
	for (const file of CSS_FILES) {
		const lines = fs.readFileSync(path.join(ROOT, 'ui', 'css', file), 'utf8').split(/\r?\n/);
		let inRoot = false, depth = 0;
		for (const line of lines) {
			if (!inRoot && /:root\s*\{/.test(line)) { inRoot = true; depth = 0; }
			if (!inRoot) continue;
			depth += (line.match(/\{/g) || []).length - (line.match(/\}/g) || []).length;
			const re = /(--[a-zA-Z0-9-]+)\s*:\s*([^;}]+)/g;
			let m;
			while ((m = re.exec(line))) defs.set(m[1], m[2].trim());
			if (depth <= 0 && /\}/.test(line)) inRoot = false;
		}
	}
	return defs;
}

function parseVal(raw, defs, seen = new Set()) {
	const v = String(raw).trim();
	if (v === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
	let m = v.match(/^var\((--[\w-]+)(?:,\s*([^)]+))?\)$/);
	if (m) {
		if (seen.has(m[1])) throw new Error('cycle ' + v);
		seen.add(m[1]);
		const t = defs.get(m[1]);
		return t ? parseVal(t, defs, seen) : parseVal(m[2] || '#000', defs, seen);
	}
	m = v.match(/^#([0-9a-fA-F]{3,8})$/);
	if (m) {
		let h = m[1];
		if (h.length === 3 || h.length === 4) h = [...h].map(c => c + c).join('');
		return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 };
	}
	m = v.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/);
	if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] == null ? 1 : +m[4] };
	m = v.match(/^color-mix\(in srgb,\s*([^,]+?)\s+([\d.]+)%\s*,\s*([^)]+)\)$/);
	if (m) {
		const c1 = parseVal(m[1], defs, new Set(seen));
		const p1 = +m[2] / 100;
		const rest = m[3].trim();
		const mm = rest.match(/^(.+?)\s+([\d.]+)%$/);
		const c2 = parseVal(mm ? mm[1] : rest, defs, new Set(seen));
		const p2 = mm ? +mm[2] / 100 : 1 - p1;
		const sum = p1 + p2 || 1;
		const w1 = p1 / sum, w2 = p2 / sum;
		const a = c1.a * w1 + c2.a * w2;
		if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
		return { r: (c1.r * c1.a * w1 + c2.r * c2.a * w2) / a, g: (c1.g * c1.a * w1 + c2.g * c2.a * w2) / a, b: (c1.b * c1.a * w1 + c2.b * c2.a * w2) / a, a };
	}
	throw new Error('无法解析 CSS 值: ' + v);
}

function norm(c) {
	const hx = v => Math.round(v).toString(16).padStart(2, '0');
	if (c.a >= 0.999) return '#' + hx(c.r) + hx(c.g) + hx(c.b);
	return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${Number(c.a.toFixed(3))})`;
}

test('L04-1: 默认暗色派生 88 键与静态 :root 规范色逐键一致（var/color-mix 解析后）', () => {
	const core = loadCore();
	const defs = collectRoot();
	const dark = core.derivePreviewTokens(core.DEFAULT_SEMANTIC_TOKENS, {});
	assert.equal(Object.keys(dark).length, 88, '派生仍为 88 键');
	for (const [key, value] of Object.entries(dark)) {
		assert.ok(defs.has(key), `静态 :root 缺少 ${key}`);
		const staticValue = norm(parseVal(defs.get(key), defs));
		assert.equal(value.toLowerCase(), staticValue.toLowerCase(), `暗色 ${key}：派生 ${value} 必须等于静态规范 ${staticValue}`);
	}
	for (const [k, want] of [['--side', '#0c1212'], ['--card', '#141e1d'], ['--fg-2', '#c2d1cc'], ['--overlay', '#121b1a'], ['--border', 'rgba(206, 238, 226, 0.085)'], ['--hair2', 'rgba(206, 238, 226, 0.15)'], ['--ink', '#041c14']]) {
		assert.equal(dark[k], want, `L-04 抽样暗色 ${k}`);
	}
});

test('L04-2: 默认浅色派生对齐 03 §2.1/§2.3 浅色规范（含 L-04 点名 token）', () => {
	const core = loadCore();
	const light = core.derivePreviewTokens(core.DEFAULT_LIGHT_SEMANTIC_TOKENS, {});
	const expected = {
		'--bg': '#f3f7f5', '--side': '#e9f0ed', '--sidebar-bg': '#e9f0ed',
		'--surface': '#ffffff', '--card': '#ffffff', '--card-2': '#f6faf8',
		'--input': '#edf3f0', '--overlay': '#ffffff',
		'--fg': '#10201b', '--fg-2': '#355048', '--muted': '#5e7870',
		'--accent': '#0f9b6e', '--accent-hover': '#14b380', '--accent-bright': '#19c98f',
		'--accent-deep': '#0b7855', '--accent-t': '#0b7a57', '--accent-text': '#0b7a57',
		'--accent-dim': 'rgba(15, 155, 110, 0.1)', '--accent-border': 'rgba(15, 155, 110, 0.28)',
		'--hair': 'rgba(16, 32, 27, 0.09)', '--border': 'rgba(16, 32, 27, 0.09)',
		'--hair2': 'rgba(16, 32, 27, 0.16)', '--hair-2': 'rgba(16, 32, 27, 0.16)',
		'--border-hover': 'rgba(16, 32, 27, 0.16)', '--hair-soft': 'rgba(16, 32, 27, 0.055)',
		'--border-strong': 'rgba(16, 32, 27, 0.25)',
		'--surface-ink': '#10201b', '--log': '#dfe4e1', '--input2': '#e5eae8',
		'--ink': '#10201b', '--ink-on-green': '#10201b', '--moon-gold': '#c78b1b',
		'--glass-subtle-base': 'rgba(243, 247, 245, 0.84)',
		'--glass-standard-base': 'rgba(255, 255, 255, 0.84)',
		'--glass-elevated-base': 'rgba(255, 255, 255, 0.9)',
	};
	for (const [k, want] of Object.entries(expected)) {
		assert.equal(light[k], want, `浅色 ${k} 应为 ${want}，实际 ${light[k]}`);
	}
	// 浅色 L-04 点名项不得再采用与黑色混合的暗色公式结果
	for (const k of ['--input2', '--log', '--surface-ink', '--border-hover', '--border-strong', '--accent-hover', '--accent-t']) {
		assert.ok(core.isSafeCssTokenValue(k, light[k]), `${k} 必须通过值安全校验`);
	}
});

test('L04-3: 明暗对比度硬规则 —— light ink on accent ≥4.5、muted on surface/card-2 ≥4.5、fg-2 AAA', () => {
	const core = loadCore();
	const dark = core.derivePreviewTokens(core.DEFAULT_SEMANTIC_TOKENS, {});
	const light = core.derivePreviewTokens(core.DEFAULT_LIGHT_SEMANTIC_TOKENS, {});
	const cr = core.contrastRatio;
	assert.ok(cr(light['--ink'], light['--accent']) >= 4.5, `light ink ${light['--ink']} on accent ${light['--accent']} = ${cr(light['--ink'], light['--accent']).toFixed(2)}`);
	assert.ok(cr(light['--muted'], light['--surface']) >= 4.5, 'light muted on surface ≥4.5');
	assert.ok(cr(light['--muted'], light['--card-2']) >= 4.5, 'light muted on card-2 ≥4.5');
	assert.ok(cr(light['--fg-2'], light['--surface']) >= 7, 'light fg-2 on surface AAA');
	assert.ok(cr(light['--accent-t'], light['--surface']) >= 4.5, 'light accent-t on surface ≥4.5');
	assert.ok(cr(light['--fg'], light['--bg']) >= 7, 'light fg on bg AAA');
	for (const [fg, bg, min, label] of [
		[dark['--fg'], dark['--bg'], 15, 'dark fg on bg'],
		[dark['--fg-2'], dark['--surface'], 10, 'dark fg-2 on surface'],
		[dark['--muted'], dark['--surface'], 4.5, 'dark muted on surface'],
		[dark['--accent-t'], dark['--surface'], 4.5, 'dark accent-t on surface'],
		[dark['--ink'], dark['--accent'], 4.5, 'dark ink on accent'],
	]) {
		assert.ok(cr(fg, bg) >= min, `${label} 对比度 ${cr(fg, bg).toFixed(2)} 应 ≥ ${min}`);
	}
});

test('L04-4: 自定义语义色仍走派生公式（不被默认规范表覆盖），浅色分支不再与黑色混合', () => {
	const core = loadCore();
	const purple = core.derivePreviewTokens({ accent: '#B07CFF' });
	assert.equal(purple['--ink'], '#061510', 'VC-12：浅紫 accent 仍应选深色 ink');
	assert.ok(purple['--accent-hover'] !== core.CANONICAL_DARK_TOKENS['--accent-hover'], '非默认 accent 不得直接返回默认规范表');
	assert.notEqual(purple['--accent'], '#4dd8a8');
	const lightCustom = core.derivePreviewTokens({ ...core.DEFAULT_LIGHT_SEMANTIC_TOKENS, accent: '#B07CFF' });
	assert.equal(lightCustom['--accent'], '#B07CFF');
	assert.equal(lightCustom['--input2'], '#e5eae8', '自定义浅色主题 input2 使用浅色公式（bg/text 混合），不与黑色混合');
	assert.equal(lightCustom['--surface-ink'], '#10201b');
	assert.match(lightCustom['--border'], /^rgba\(16, 32, 27, 0\.09\)$/);
	assert.equal(core.CANONICAL_LIGHT_TOKENS['--input2'], '#e5eae8', '自定义浅色公式与默认规范一致（input2）');
});
