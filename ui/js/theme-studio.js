(function (root) {
'use strict';
if (!root || !root.SG) return;
const SG = root.SG;

const OVERRIDE_STYLE_ID = 'pg-theme-override';
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MiB (§5 / §9 #6)
const MAX_PGTHEME_BYTES = 2 * 1024 * 1024; // 2 MiB (.pgtheme JSON package)
const PGTHEME_FORMAT = 'pineglow-theme';
const MAX_NAME_CHARS = 32;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;
const ALLOWED_BG_EXT_RE = /\.(png|jpe?g|webp)$/i;
const ALLOWED_BG_MIME_SET = new Set(['image/png', 'image/jpeg', 'image/webp']);
const VALID_FITS = Object.freeze(['cover', 'contain', 'tile']);
const VALID_MODES = Object.freeze(['single', 'pair']);
const VALID_VARIANTS = Object.freeze(['dark', 'light']);

const SEMANTIC_KEYS = Object.freeze([
	'accent', 'bg', 'surface', 'surface2', 'border', 'text', 'muted', 'danger',
]);

const DEFAULT_SEMANTIC_TOKENS = Object.freeze({
	accent: '#4dd8a8',
	bg: '#080d0d',
	surface: '#111918',
	surface2: '#182422',
	border: '#25302e',
	text: '#f1f6f4',
	muted: '#7f958e',
	danger: '#ff7b91',
});

const DEFAULT_LIGHT_SEMANTIC_TOKENS = Object.freeze({
	accent: '#0f9b6e',
	bg: '#f3f7f5',
	surface: '#ffffff',
	surface2: '#f6faf8',
	border: '#cbd8d4',
	text: '#10201b',
	muted: '#5e7870',
	danger: '#d93855',
});

/* L-04：规范色阶（暗色=静态 :root 解析值；浅色=03 §2.1–2.3/01 mockup 规范值）。
 * 仅用于默认 8 语义色输入；自定义主题仍走下方派生公式，确保预览=应用=冷启与静态基线逐键一致。 */
const CANONICAL_DARK_TOKENS = Object.freeze({
	'--bg': '#080d0d',
	'--base': '#080d0d',
	'--side': '#0c1212',
	'--sidebar-bg': '#0c1212',
	'--surface': '#111918',
	'--band': '#111918',
	'--card': '#141e1d',
	'--card-2': '#182422',
	'--band2': '#182422',
	'--surface-ink': '#070b0b',
	'--input': '#0b1111',
	'--input2': '#090e0e',
	'--log': '#080d0d',
	'--overlay': '#121b1a',
	'--seg-active': '#1d2b28',
	'--card-grad-top': '#151f1e',
	'--card-grad-bottom': '#101716',
	'--btn-grad-top': '#1a2523',
	'--btn-grad-bottom': '#131c1b',
	'--cover-top': '#172723',
	'--cover-mid': '#121f1c',
	'--cover-bottom': '#0d1514',
	'--cover-from': '#1b2c27',
	'--cover-to': '#0f1716',
	'--topbar-bg': 'rgba(11, 16, 16, 0.84)',
	'--pill-glass-top': 'rgba(22, 33, 31, 0.9)',
	'--pill-glass-bottom': 'rgba(13, 20, 19, 0.94)',
	'--glass-chip': 'rgba(10, 16, 15, 0.68)',
	'--border': 'rgba(206, 238, 226, 0.085)',
	'--border-hover': 'rgba(206, 238, 226, 0.15)',
	'--border-ink': 'rgba(206, 238, 226, 0.085)',
	'--hairline': 'rgba(206, 238, 226, 0.085)',
	'--line': 'rgba(206, 238, 226, 0.085)',
	'--hair': 'rgba(206, 238, 226, 0.085)',
	'--hair2': 'rgba(206, 238, 226, 0.15)',
	'--hair-2': 'rgba(206, 238, 226, 0.15)',
	'--hair-soft': 'rgba(206, 238, 226, 0.048)',
	'--border-strong': 'rgba(206, 238, 226, 0.25)',
	'--fg': '#f1f6f4',
	'--text': '#f1f6f4',
	'--fg-2': '#c2d1cc',
	'--ink2': '#c2d1cc',
	'--muted': '#7f958e',
	'--meta': '#7f958e',
	'--subtle': '#7f958e',
	'--placeholder': '#5b706a',
	'--log-dim': '#5d706a',
	'--dot-idle': '#50615c',
	'--accent': '#4dd8a8',
	'--accent-hover': '#6ae6bc',
	'--accent-bright': '#95f4d3',
	'--accent-t': '#76ecc3',
	'--accent-text': '#6ae6bc',
	'--accent-deep': '#24926e',
	'--accent-deep2': '#175743',
	'--accent-tint': 'rgba(77, 216, 168, 0.13)',
	'--accent-dim': 'rgba(77, 216, 168, 0.12)',
	'--accent-border': 'rgba(77, 216, 168, 0.32)',
	'--accent-border-strong': 'rgba(106, 230, 188, 0.56)',
	'--accent-ring': 'rgba(77, 216, 168, 0.18)',
	'--focus-ring': 'rgba(77, 216, 168, 0.2)',
	'--surface-active': 'rgba(77, 216, 168, 0.11)',
	'--green': '#4dd8a8',
	'--green-dark': '#24926e',
	'--ink': '#041c14',
	'--ink-on-green': '#041c14',
	'--moon-gold': '#cde3b8',
	'--moon-gold-soft': 'rgba(205, 227, 184, 0.12)',
	'--moon-gold-border': 'rgba(205, 227, 184, 0.32)',
	'--loader-fabric': '#6c9eff',
	'--loader-forge': '#e39a6b',
	'--loader-neoforge': '#c084fc',
	'--loader-quilt': '#f0a6ca',
	'--loader-vanilla': '#9aaea8',
	'--bg-glow-mint': 'rgba(77, 216, 168, 0.065)',
	'--hero-glow-1': 'rgba(77, 216, 168, 0.26)',
	'--danger': '#ff7b91',
	'--danger-soft': 'rgba(255, 123, 145, 0.12)',
	'--danger-border': 'rgba(255, 123, 145, 0.38)',
	'--danger-t': '#ff9fb0',
	'--warn': '#f5b95b',
	'--warn-soft': 'rgba(245, 185, 91, 0.12)',
	'--warn-border': 'rgba(245, 185, 91, 0.34)',
	'--glass-subtle-base': 'rgba(8, 13, 13, 0.78)',
	'--glass-standard-base': 'rgba(17, 25, 24, 0.84)',
	'--glass-elevated-base': 'rgba(17, 25, 24, 0.88)',
	'--scrim': 'rgba(4, 8, 8, 0.72)',
	'--hero-shade': 'rgba(8, 12, 11, 0.9)',
});
const CANONICAL_LIGHT_TOKENS = Object.freeze({
	'--bg': '#f3f7f5',
	'--base': '#f3f7f5',
	'--side': '#e9f0ed',
	'--sidebar-bg': '#e9f0ed',
	'--surface': '#ffffff',
	'--band': '#ffffff',
	'--card': '#ffffff',
	'--card-2': '#f6faf8',
	'--band2': '#f6faf8',
	'--surface-ink': '#10201b',
	'--input': '#edf3f0',
	'--input2': '#e5eae8',
	'--log': '#dfe4e1',
	'--overlay': '#ffffff',
	'--seg-active': '#dff1ea',
	'--card-grad-top': '#ffffff',
	'--card-grad-bottom': '#fbfdfc',
	'--btn-grad-top': '#f6faf8',
	'--btn-grad-bottom': '#ffffff',
	'--cover-top': '#e4f2ed',
	'--cover-mid': '#ffffff',
	'--cover-bottom': '#f3f7f5',
	'--cover-from': '#dff1ea',
	'--cover-to': '#f3f7f5',
	'--topbar-bg': 'rgba(243, 247, 245, 0.86)',
	'--pill-glass-top': 'rgba(246, 250, 248, 0.9)',
	'--pill-glass-bottom': 'rgba(255, 255, 255, 0.94)',
	'--glass-chip': 'rgba(243, 247, 245, 0.68)',
	'--border': 'rgba(16, 32, 27, 0.09)',
	'--border-hover': 'rgba(16, 32, 27, 0.16)',
	'--border-ink': 'rgba(16, 32, 27, 0.09)',
	'--hairline': 'rgba(16, 32, 27, 0.09)',
	'--line': 'rgba(16, 32, 27, 0.09)',
	'--hair': 'rgba(16, 32, 27, 0.09)',
	'--hair2': 'rgba(16, 32, 27, 0.16)',
	'--hair-2': 'rgba(16, 32, 27, 0.16)',
	'--hair-soft': 'rgba(16, 32, 27, 0.055)',
	'--border-strong': 'rgba(16, 32, 27, 0.25)',
	'--fg': '#10201b',
	'--text': '#10201b',
	'--fg-2': '#355048',
	'--ink2': '#355048',
	'--muted': '#5e7870',
	'--meta': '#5e7870',
	'--subtle': '#5e7870',
	'--placeholder': '#92a49f',
	'--log-dim': '#8b9e98',
	'--dot-idle': '#9aaba5',
	'--accent': '#0f9b6e',
	'--accent-hover': '#14b380',
	'--accent-bright': '#19c98f',
	'--accent-t': '#0b7a57',
	'--accent-text': '#0b7a57',
	'--accent-deep': '#0b7855',
	'--accent-deep2': '#084e37',
	'--accent-tint': 'rgba(15, 155, 110, 0.1)',
	'--accent-dim': 'rgba(15, 155, 110, 0.1)',
	'--accent-border': 'rgba(15, 155, 110, 0.28)',
	'--accent-border-strong': 'rgba(20, 179, 128, 0.5)',
	'--accent-ring': 'rgba(15, 155, 110, 0.18)',
	'--focus-ring': 'rgba(15, 155, 110, 0.2)',
	'--surface-active': 'rgba(15, 155, 110, 0.11)',
	'--green': '#0f9b6e',
	'--green-dark': '#0b7855',
	'--ink': '#10201b',
	'--ink-on-green': '#10201b',
	'--moon-gold': '#c78b1b',
	'--moon-gold-soft': 'rgba(199, 139, 27, 0.12)',
	'--moon-gold-border': 'rgba(199, 139, 27, 0.32)',
	'--loader-fabric': '#6c9eff',
	'--loader-forge': '#e39a6b',
	'--loader-neoforge': '#c084fc',
	'--loader-quilt': '#f0a6ca',
	'--loader-vanilla': '#9aaea8',
	'--bg-glow-mint': 'rgba(15, 155, 110, 0.065)',
	'--hero-glow-1': 'rgba(15, 155, 110, 0.24)',
	'--danger': '#d93855',
	'--danger-soft': 'rgba(217, 56, 85, 0.12)',
	'--danger-border': 'rgba(217, 56, 85, 0.38)',
	'--danger-t': '#e16077',
	'--warn': '#f5b95b',
	'--warn-soft': 'rgba(245, 185, 91, 0.12)',
	'--warn-border': 'rgba(245, 185, 91, 0.34)',
	'--glass-subtle-base': 'rgba(243, 247, 245, 0.84)',
	'--glass-standard-base': 'rgba(255, 255, 255, 0.84)',
	'--glass-elevated-base': 'rgba(255, 255, 255, 0.9)',
	'--scrim': 'rgba(243, 247, 245, 0.72)',
	'--hero-shade': 'rgba(243, 247, 245, 0.8)',
});

const ALLOWED_CSS_TOKENS = Object.freeze(new Set([
	'--bg', '--base', '--side', '--sidebar-bg',
	'--surface', '--band', '--card', '--card-2', '--band2',
	'--surface-ink', '--input', '--input2', '--log', '--overlay', '--seg-active',
	'--card-grad-top', '--card-grad-bottom', '--btn-grad-top', '--btn-grad-bottom',
	'--cover-top', '--cover-mid', '--cover-bottom', '--cover-from', '--cover-to',
	'--topbar-bg', '--pill-glass-top', '--pill-glass-bottom', '--glass-chip',
	'--glass-subtle-base', '--glass-standard-base', '--glass-elevated-base',
	'--border', '--border-hover', '--border-ink', '--hairline', '--line', '--hair', '--hair2', '--hair-2', '--hair-soft', '--border-strong',
	'--fg', '--text', '--fg-2', '--ink2', '--muted', '--meta', '--subtle', '--placeholder', '--log-dim', '--dot-idle',
	'--accent', '--accent-hover', '--accent-bright', '--accent-t', '--accent-text',
	'--accent-deep', '--accent-deep2', '--accent-tint', '--accent-dim',
	'--accent-border', '--accent-border-strong', '--accent-ring', '--focus-ring',
	'--surface-active', '--green', '--green-dark', '--ink', '--ink-on-green',
	'--moon-gold', '--moon-gold-soft', '--moon-gold-border',
	'--loader-fabric', '--loader-forge', '--loader-neoforge', '--loader-quilt', '--loader-vanilla',
	'--bg-glow-mint', '--hero-glow-1',
	'--danger', '--danger-soft', '--danger-border', '--danger-t',
	'--warn', '--warn-soft', '--warn-border',
	'--scrim', '--hero-shade',
	'--pg-theme-bg-image', '--pg-theme-bg-size', '--pg-theme-bg-repeat', '--pg-theme-bg-dim',
]));

const NOOP = () => {};
const DEFAULT_DEPS = Object.freeze({
	openModal: () => null,
	closeModal: NOOP,
	toast: NOOP,
	getState: () => null,
	uiIcon: () => '',
	confirm: (msg) => (typeof root.confirm === 'function' ? root.confirm(msg) : true),
	confirmAction: null,
	onThemeChanged: NOOP,
	readFileBase64: null,
	readFileText: null,
	downloadBlob: null,
});
let D = DEFAULT_DEPS;

async function confirmDanger(opts) {
	if (typeof D.confirmAction === 'function') return !!(await D.confirmAction(opts));
	const msg = String((opts && opts.message) || '');
	try { return !!(typeof D.confirm === 'function' ? D.confirm(msg) : false); } catch (e) { return false; }
}

function wire(deps) {
	if (!deps) return;
	const next = { ...DEFAULT_DEPS };
	for (const key of Object.keys(DEFAULT_DEPS)) {
		if (typeof deps[key] === 'function') next[key] = deps[key];
	}
	D = Object.freeze(next);
}

const t = (k, vars) => (SG.t ? SG.t(k, vars) : k);

function esc(s) {
	return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
		'&': '&amp;',
		'<': '&lt;',
		'>': '&gt;',
		'"': '&quot;',
		"'": '&#39;',
	}[c]));
}


function parseHexRgb(hex) {
	if (typeof hex !== 'string' || !HEX_COLOR_RE.test(hex.trim())) return null;
	const raw = hex.trim().slice(1);
	const r = parseInt(raw.slice(0, 2), 16);
	const g = parseInt(raw.slice(2, 4), 16);
	const b = parseInt(raw.slice(4, 6), 16);
	const a = raw.length === 8 ? parseInt(raw.slice(6, 8), 16) / 255 : 1;
	return { r, g, b, a };
}

function clampByte(n) {
	return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbToHex(r, g, b) {
	return '#' + [r, g, b].map(v => clampByte(v).toString(16).padStart(2, '0')).join('');
}

function mixHex(hexA, hexB, weightB) {
	const a = parseHexRgb(hexA);
	const b = parseHexRgb(hexB);
	if (!a || !b) return hexA || '#000000';
	const w = Math.max(0, Math.min(1, Number(weightB) || 0));
	return rgbToHex(
		a.r + (b.r - a.r) * w,
		a.g + (b.g - a.g) * w,
		a.b + (b.b - a.b) * w,
	);
}

function hexAlpha(hex, alpha) {
	const c = parseHexRgb(hex);
	if (!c) return 'rgba(0, 0, 0, 0)';
	const a = Math.max(0, Math.min(1, Number(alpha) || 0));
	return `rgba(${c.r}, ${c.g}, ${c.b}, ${Number(a.toFixed(3))})`;
}

function relativeLuminance(rgb) {
	const toLin = v => {
		const s = v / 255;
		return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
	};
	return 0.2126 * toLin(rgb.r) + 0.7152 * toLin(rgb.g) + 0.0722 * toLin(rgb.b);
}

function contrastRatio(hexA, hexB) {
	const a = parseHexRgb(hexA);
	const b = parseHexRgb(hexB);
	if (!a || !b) return 21;
	const la = relativeLuminance(a);
	const lb = relativeLuminance(b);
	const lighter = Math.max(la, lb);
	const darker = Math.min(la, lb);
	return (lighter + 0.05) / (darker + 0.05);
}

const INK_DARK = '#061510';
const INK_LIGHT = '#f5faf7';

function pickAccessibleInk(accentHex) {
	if (!HEX_COLOR_RE.test(accentHex)) return INK_DARK;
	const darkCr = contrastRatio(accentHex, INK_DARK);
	const lightCr = contrastRatio(accentHex, INK_LIGHT);
	return darkCr >= lightCr ? INK_DARK : INK_LIGHT;
}

function matchesSemanticDefaults(src, defaults) {
	return Object.keys(defaults).every(k => typeof src[k] === 'string' && src[k].toLowerCase() === defaults[k].toLowerCase());
}

function derivePreviewTokens(semanticTokens, background) {
	const src = { ...DEFAULT_SEMANTIC_TOKENS, ...(semanticTokens || {}) };
	const accent = HEX_COLOR_RE.test(src.accent) ? src.accent : DEFAULT_SEMANTIC_TOKENS.accent;
	const bg = HEX_COLOR_RE.test(src.bg) ? src.bg : DEFAULT_SEMANTIC_TOKENS.bg;
	const surface = HEX_COLOR_RE.test(src.surface) ? src.surface : DEFAULT_SEMANTIC_TOKENS.surface;
	const surface2 = HEX_COLOR_RE.test(src.surface2) ? src.surface2 : DEFAULT_SEMANTIC_TOKENS.surface2;
	const border = HEX_COLOR_RE.test(src.border) ? src.border : DEFAULT_SEMANTIC_TOKENS.border;
	const text = HEX_COLOR_RE.test(src.text) ? src.text : DEFAULT_SEMANTIC_TOKENS.text;
	const muted = HEX_COLOR_RE.test(src.muted) ? src.muted : DEFAULT_SEMANTIC_TOKENS.muted;
	const danger = HEX_COLOR_RE.test(src.danger) ? src.danger : DEFAULT_SEMANTIC_TOKENS.danger;

	const inkOnAccent = pickAccessibleInk(accent);
	const isLightTheme = relativeLuminance(parseHexRgb(bg) || { r: 0, g: 0, b: 0 }) > 0.5;
	const hair2 = mixHex(border, '#ffffff', 0.12);
	const moonGold = mixHex(accent, '#f6e7bd', 0.24);

	const out = {
		'--bg': bg,
		'--base': bg,
		'--side': isLightTheme ? mixHex(bg, text, 0.04) : mixHex(bg, text, 0.02),
		'--sidebar-bg': isLightTheme ? mixHex(bg, text, 0.04) : mixHex(bg, text, 0.02),
		'--surface': surface,
		'--band': surface,
		'--card': isLightTheme ? surface : mixHex(surface, accent, 0.03),
		'--card-2': surface2,
		'--band2': surface2,
		'--surface-ink': isLightTheme ? text : mixHex(bg, '#000000', 0.28),
		'--input': isLightTheme ? mixHex(bg, text, 0.03) : mixHex(bg, surface, 0.35),
		'--input2': isLightTheme ? mixHex(bg, text, 0.06) : mixHex(bg, '#000000', 0.18),
		'--log': isLightTheme ? mixHex(bg, text, 0.09) : mixHex(bg, '#000000', 0.24),
		'--overlay': isLightTheme ? surface : mixHex(bg, surface, 0.85),
		'--seg-active': mixHex(surface2, accent, 0.10),
		'--card-grad-top': mixHex(surface, '#ffffff', 0.04),
		'--card-grad-bottom': mixHex(surface, bg, 0.30),
		'--btn-grad-top': mixHex(surface2, '#ffffff', 0.05),
		'--btn-grad-bottom': surface,
		'--cover-top': mixHex(surface2, accent, 0.08),
		'--cover-mid': surface,
		'--cover-bottom': bg,
		'--cover-from': mixHex(surface2, accent, 0.10),
		'--cover-to': bg,
		'--topbar-bg': hexAlpha(bg, 0.86),
		'--pill-glass-top': hexAlpha(surface2, 0.90),
		'--pill-glass-bottom': hexAlpha(surface, 0.94),
		'--glass-chip': hexAlpha(bg, 0.68),
		'--border': isLightTheme ? hexAlpha(text, 0.09) : border,
		'--border-hover': isLightTheme ? hexAlpha(text, 0.16) : mixHex(border, '#ffffff', 0.14),
		'--border-ink': isLightTheme ? hexAlpha(text, 0.09) : border,
		'--hairline': isLightTheme ? hexAlpha(text, 0.09) : border,
		'--line': isLightTheme ? hexAlpha(text, 0.09) : border,
		'--hair': isLightTheme ? hexAlpha(text, 0.09) : border,
		'--hair2': isLightTheme ? hexAlpha(text, 0.16) : hair2,
		'--hair-2': isLightTheme ? hexAlpha(text, 0.16) : hair2,
		'--hair-soft': isLightTheme ? hexAlpha(text, 0.055) : hexAlpha(border, 0.05),
		'--border-strong': isLightTheme ? hexAlpha(text, 0.25) : mixHex(border, '#ffffff', 0.26),
		'--fg': text,
		'--text': text,
		'--fg-2': isLightTheme ? mixHex(text, muted, 0.5) : mixHex(text, muted, 0.35),
		'--ink2': isLightTheme ? mixHex(text, muted, 0.5) : mixHex(text, muted, 0.35),
		'--muted': muted,
		'--meta': muted,
		'--subtle': muted,
		'--placeholder': mixHex(muted, bg, 0.35),
		'--log-dim': mixHex(muted, bg, 0.30),
		'--dot-idle': mixHex(muted, bg, 0.40),
		'--accent': accent,
		'--accent-hover': isLightTheme ? mixHex(accent, '#ffffff', 0.08) : mixHex(accent, '#ffffff', 0.18),
		'--accent-bright': isLightTheme ? mixHex(accent, '#ffffff', 0.18) : mixHex(accent, '#ffffff', 0.34),
		'--accent-t': isLightTheme ? mixHex(accent, '#000000', 0.20) : mixHex(accent, '#ffffff', 0.22),
		'--accent-text': isLightTheme ? mixHex(accent, '#000000', 0.20) : mixHex(accent, '#ffffff', 0.18),
		'--accent-deep': isLightTheme ? mixHex(accent, '#000000', 0.22) : mixHex(accent, '#000000', 0.36),
		'--accent-deep2': isLightTheme ? mixHex(accent, '#000000', 0.50) : mixHex(accent, '#000000', 0.56),
		'--accent-tint': isLightTheme ? hexAlpha(accent, 0.10) : hexAlpha(accent, 0.14),
		'--accent-dim': isLightTheme ? hexAlpha(accent, 0.10) : hexAlpha(accent, 0.12),
		'--accent-border': isLightTheme ? hexAlpha(accent, 0.28) : hexAlpha(accent, 0.32),
		'--accent-border-strong': isLightTheme ? hexAlpha(mixHex(accent, '#ffffff', 0.08), 0.50) : hexAlpha(accent, 0.56),
		'--accent-ring': hexAlpha(accent, 0.18),
		'--focus-ring': hexAlpha(accent, 0.20),
		'--surface-active': hexAlpha(accent, 0.11),
		'--green': accent,
		'--green-dark': isLightTheme ? mixHex(accent, '#000000', 0.22) : mixHex(accent, '#000000', 0.36),
		'--ink': inkOnAccent,
		'--ink-on-green': inkOnAccent,
		'--moon-gold': moonGold,
		'--moon-gold-soft': hexAlpha(moonGold, 0.12),
		'--moon-gold-border': hexAlpha(moonGold, 0.32),
		'--loader-fabric': '#6c9eff',
		'--loader-forge': '#e39a6b',
		'--loader-neoforge': '#c084fc',
		'--loader-quilt': '#f0a6ca',
		'--loader-vanilla': '#9aaea8',
		'--bg-glow-mint': hexAlpha(accent, 0.065),
		'--hero-glow-1': hexAlpha(accent, 0.24),
		'--danger': danger,
		'--danger-soft': hexAlpha(danger, 0.12),
		'--danger-border': hexAlpha(danger, 0.38),
		'--danger-t': mixHex(danger, '#ffffff', 0.20),
		'--warn': '#f5b95b',
		'--warn-soft': hexAlpha('#f5b95b', 0.12),
		'--warn-border': hexAlpha('#f5b95b', 0.34),
		'--glass-subtle-base': hexAlpha(bg, 0.78),
		'--glass-standard-base': hexAlpha(surface, 0.84),
		'--glass-elevated-base': hexAlpha(surface, 0.88),
		'--scrim': hexAlpha(bg, 0.72),
		'--hero-shade': hexAlpha(bg, 0.80),
	};

	/* L-04：默认暗/浅语义色直接采用规范色阶表（与静态 :root / 03 规范逐键一致）。 */
	const canonical = matchesSemanticDefaults(src, DEFAULT_LIGHT_SEMANTIC_TOKENS) ? CANONICAL_LIGHT_TOKENS
		: matchesSemanticDefaults(src, DEFAULT_SEMANTIC_TOKENS) ? CANONICAL_DARK_TOKENS : null;
	if (canonical) Object.assign(out, canonical);

	if (background && background.url && isSafeThemeBackgroundUrl(background.url)) {
		const fit = VALID_FITS.includes(background.fit) ? background.fit : 'cover';
		const dim = clampDim(background.dim);
		out['--pg-theme-bg-image'] = `url(${background.url})`;
		out['--pg-theme-bg-size'] = fit === 'tile' ? 'auto' : fit;
		out['--pg-theme-bg-repeat'] = fit === 'tile' ? 'repeat' : 'no-repeat';
		out['--pg-theme-bg-dim'] = String(dim);
	}
	return out;
}

function clampDim(raw) {
	const n = Number(raw);
	if (!Number.isFinite(n)) return 0.35;
	return Number(Math.max(0, Math.min(0.8, n)).toFixed(2));
}


const SAFE_LOCAL_ASSET_PATH_RE = /^\/api\/theme\/assets\/ta-[a-zA-Z0-9_-]+(?:\?token=[a-zA-Z0-9_-]+)?$/;
const SAFE_LOOPBACK_ASSET_URL_RE = /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?\/api\/theme\/assets\/ta-[a-zA-Z0-9_-]+(?:\?token=[a-zA-Z0-9_-]+)?$/;
const SAFE_MOCK_DATA_URI_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

function isSafeThemeBackgroundUrl(url) {
	if (typeof url !== 'string') return false;
	const s = url.trim();
	if (!s || /[()'"\\;\r\n<>]/.test(s)) return false;
	if (SAFE_LOCAL_ASSET_PATH_RE.test(s) || SAFE_LOOPBACK_ASSET_URL_RE.test(s)) return true;
	if (SG.apiMode !== 'live' && SAFE_MOCK_DATA_URI_RE.test(s)) return true;
	return false;
}

const SAFE_COLOR_FUNC_RE = /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/;

function isSafeCssTokenValue(key, rawValue) {
	if (!ALLOWED_CSS_TOKENS.has(key)) return false;
	if (typeof rawValue !== 'string' && typeof rawValue !== 'number') return false;
	const val = String(rawValue).trim();
	if (!val || /[;{}\r\n\\<>]/.test(val)) return false;
	if (/javascript:|vbscript:|expression\(/i.test(val)) return false;

	if (key === '--pg-theme-bg-image') {
		if (val === 'none') return true;
		const m = val.match(/^url\(([^)]+)\)$/);
		return !!(m && isSafeThemeBackgroundUrl(m[1]));
	}
	if (key === '--pg-theme-bg-size') return val === 'cover' || val === 'contain' || val === 'auto';
	if (key === '--pg-theme-bg-repeat') return val === 'no-repeat' || val === 'repeat';
	if (key === '--pg-theme-bg-dim') {
		const n = Number(val);
		return Number.isFinite(n) && n >= 0 && n <= 0.8;
	}
	if (HEX_COLOR_RE.test(val)) return true;
	if (SAFE_COLOR_FUNC_RE.test(val)) return true;
	const varMatch = val.match(/^var\(\s*(--[a-zA-Z0-9-]+)\s*\)$/);
	if (varMatch && ALLOWED_CSS_TOKENS.has(varMatch[1])) return true;
	return false;
}

function buildOverrideCss(tokenMap, background) {
	const lines = [];
	const seen = new Set();
	let resolved = tokenMap;
	if (tokenMap && typeof tokenMap === 'object' && typeof tokenMap['--accent'] === 'string') {
		const accentVal = tokenMap['--accent'].trim();
		if (HEX_COLOR_RE.test(accentVal)) {
			const bestInk = pickAccessibleInk(accentVal);
			const bestCr = contrastRatio(accentVal, bestInk);
			let patched = null;
			for (const inkKey of ['--ink', '--ink-on-green']) {
				const cur = typeof tokenMap[inkKey] === 'string' ? tokenMap[inkKey].trim() : '';
				const curCr = HEX_COLOR_RE.test(cur) ? contrastRatio(accentVal, cur) : 0;
				if (!cur || (curCr < 4.5 && bestCr > curCr)) {
					if (!patched) patched = { ...tokenMap };
					patched[inkKey] = bestInk;
				}
			}
			if (patched) resolved = patched;
		}
	}
	if (resolved && typeof resolved === 'object') {
		for (const key of Object.keys(resolved)) {
			if (!ALLOWED_CSS_TOKENS.has(key) || seen.has(key)) continue;
			const val = String(resolved[key]).trim();
			if (!isSafeCssTokenValue(key, val)) continue;
			seen.add(key);
			lines.push(`  ${key}: ${val};`);
		}
	}
	if (background && background.url && !background.missing && isSafeThemeBackgroundUrl(background.url)) {
		const bgVal = `url(${background.url.trim()})`;
		const fit = VALID_FITS.includes(background.fit) ? background.fit : 'cover';
		const sizeVal = fit === 'tile' ? 'auto' : fit;
		const repeatVal = fit === 'tile' ? 'repeat' : 'no-repeat';
		const dimVal = String(clampDim(background.dim));
		const extra = [
			['--pg-theme-bg-image', bgVal],
			['--pg-theme-bg-size', sizeVal],
			['--pg-theme-bg-repeat', repeatVal],
			['--pg-theme-bg-dim', dimVal],
		];
		for (const [k, v] of extra) {
			if (!seen.has(k) && isSafeCssTokenValue(k, v)) {
				seen.add(k);
				lines.push(`  ${k}: ${v};`);
			}
		}
	}
	if (!lines.length) return '';
	return ':root {\n' + lines.join('\n') + '\n}';
}

function buildAssetUrl(assetId) {
	if (typeof assetId !== 'string' || !/^ta-[a-zA-Z0-9_-]+$/.test(assetId.trim())) return '';
	const id = assetId.trim();
	const token = SG.apiToken && /^[a-zA-Z0-9_-]+$/.test(SG.apiToken) ? '?token=' + SG.apiToken : '';
	return '/api/theme/assets/' + id + token;
}

function getOverrideStyleNodes(doc) {
	const targetDoc = doc || (typeof document !== 'undefined' ? document : null);
	if (!targetDoc) return [];
	if (typeof targetDoc.querySelectorAll === 'function') {
		return Array.from(targetDoc.querySelectorAll('#' + OVERRIDE_STYLE_ID));
	}
	if (typeof targetDoc.getElementById === 'function') {
		const el = targetDoc.getElementById(OVERRIDE_STYLE_ID);
		return el ? [el] : [];
	}
	return [];
}

function injectOverride(cssText, hasBg, doc, variant) {
	const targetDoc = doc || (typeof document !== 'undefined' ? document : null);
	if (!targetDoc) return null;
	const existing = getOverrideStyleNodes(targetDoc);
	for (let i = 1; i < existing.length; i++) {
		if (typeof existing[i].remove === 'function') existing[i].remove();
	}
	let style = existing[0] || null;
	const rootEl = targetDoc.documentElement;
	if (!cssText) {
		if (style && typeof style.remove === 'function') style.remove();
		if (rootEl && typeof rootEl.removeAttribute === 'function') {
			rootEl.removeAttribute('data-pg-theme-bg');
			rootEl.removeAttribute('data-theme-variant');
		}
		return null;
	}
	if (!style) {
		style = targetDoc.createElement('style');
		style.id = OVERRIDE_STYLE_ID;
		if (typeof style.setAttribute === 'function') style.setAttribute('id', OVERRIDE_STYLE_ID);
		if (targetDoc.head && typeof targetDoc.head.appendChild === 'function') {
			targetDoc.head.appendChild(style);
		}
	}
	style.textContent = cssText;
	if (rootEl && typeof rootEl.setAttribute === 'function') {
		if (hasBg) rootEl.setAttribute('data-pg-theme-bg', 'true');
		else if (typeof rootEl.removeAttribute === 'function') rootEl.removeAttribute('data-pg-theme-bg');
		if (variant === 'light') rootEl.setAttribute('data-theme-variant', 'light');
		else if (typeof rootEl.removeAttribute === 'function') rootEl.removeAttribute('data-theme-variant');
	}
	return style;
}

function captureSnapshot(doc) {
	const targetDoc = doc || (typeof document !== 'undefined' ? document : null);
	const nodes = getOverrideStyleNodes(targetDoc);
	const style = nodes[0] || null;
	const rootEl = targetDoc && targetDoc.documentElement;
	const hasBg = !!(rootEl && typeof rootEl.getAttribute === 'function' && rootEl.getAttribute('data-pg-theme-bg') === 'true');
	const variant = (rootEl && typeof rootEl.getAttribute === 'function' && rootEl.getAttribute('data-theme-variant')) || '';
	return {
		cssText: style ? String(style.textContent || '') : '',
		hasBg,
		variant,
	};
}

function restoreSnapshot(snapshot, doc) {
	const snap = snapshot || { cssText: '', hasBg: false, variant: '' };
	return injectOverride(snap.cssText || '', !!snap.hasBg, doc, snap.variant || '');
}


let activeTheme = {
	selectedId: '',
	variant: '',
	cssText: '',
	hasBg: false,
	backgroundMissing: false,
};
let previewing = false;
let corruptNotified = false;
let bgMissingNotifiedId = '';
let cachedProfiles = [];
let cachedMissingBgIds = new Set();

function applyResponseToDom(res, profileHint) {
	const selectedId = (res && res.selectedId) || '';
	if (!selectedId) {
		activeTheme = { selectedId: '', variant: '', cssText: '', hasBg: false, backgroundMissing: false };
		injectOverride('', false, null, '');
		syncConfigSelection('');
		return activeTheme;
	}
	const bgUrl = (res && res.backgroundUrl) || '';
	const bgMissing = !!(res && res.backgroundMissing);
	const hasBg = !!(bgUrl && !bgMissing && isSafeThemeBackgroundUrl(bgUrl));
	const bgOpts = hasBg ? {
		url: bgUrl,
		fit: (res && res.backgroundFit) || (profileHint && profileHint.background && profileHint.background.fit) || 'cover',
		dim: (res && typeof res.backgroundDim === 'number')
			? res.backgroundDim
			: (profileHint && profileHint.background ? profileHint.background.dim : 0.35),
		missing: false,
	} : null;

	const variant = (res && (res.variant === 'light' || res.variant === 'dark'))
		? res.variant
		: (profileHint && profileHint.mode === 'pair' && profileHint.activeVariant === 'light' ? 'light' : 'dark');
	const cssText = buildOverrideCss(res && res.tokens, bgOpts);
	activeTheme = {
		selectedId,
		variant,
		cssText,
		hasBg: hasBg && cssText.includes('--pg-theme-bg-image'),
		backgroundMissing: bgMissing,
	};
	if (bgMissing) cachedMissingBgIds.add(selectedId);
	else cachedMissingBgIds.delete(selectedId);

	injectOverride(activeTheme.cssText, activeTheme.hasBg, null, activeTheme.variant);
	syncConfigSelection(selectedId);
	return activeTheme;
}

function syncConfigSelection(selectedId) {
	const st = D.getState();
	if (st && st.config) st.config.selectedThemeProfileId = selectedId || '';
}

function reapplyActive() {
	if (previewing) return;
	if (!activeTheme.selectedId || !activeTheme.cssText) return;
	const nodes = getOverrideStyleNodes();
	if (nodes.length !== 1 || nodes[0].textContent !== activeTheme.cssText) {
		injectOverride(activeTheme.cssText, activeTheme.hasBg, null, activeTheme.variant);
	}
}

async function restoreOnBoot() {
	if (!SG.api || typeof SG.api.getThemeProfiles !== 'function') return activeTheme;
	try {
		const listRes = await SG.api.getThemeProfiles();
		cachedProfiles = Array.isArray(listRes && listRes.profiles) ? listRes.profiles : [];
		const corruptCount = Number(listRes && listRes.ignoredCorruptCount) || 0;
		if (corruptCount > 0 && !corruptNotified) {
			corruptNotified = true;
			D.toast(t('theme.corruptIgnored', { n: String(corruptCount) }));
		}
		const selectedId = (listRes && listRes.selectedId) || '';
		if (!selectedId) {
			applyResponseToDom({ selectedId: '', tokens: {} });
			return activeTheme;
		}
		const profileHint = cachedProfiles.find(p => p.id === selectedId) || null;
		const applied = await SG.api.applyThemeProfile(selectedId);
		if (applied && applied.fallbackReason) {
			applyResponseToDom({ selectedId: '', tokens: {} });
			D.toast(t('theme.corruptFallback'));
			return activeTheme;
		}
		applyResponseToDom(applied, profileHint);
		if (applied && applied.backgroundMissing && bgMissingNotifiedId !== selectedId) {
			bgMissingNotifiedId = selectedId;
			D.toast(t('theme.bgMissingToast'));
		}
		return activeTheme;
	} catch (e) {
		return activeTheme;
	}
}


function unicodeLength(str) {
	return [...String(str || '')].length;
}

function validateSemanticColorSet(tokens) {
	const src = tokens && typeof tokens === 'object' ? tokens : {};
	const errors = {};
	for (const key of SEMANTIC_KEYS) {
		const v = String(src[key] || '').trim();
		if (!HEX_COLOR_RE.test(v)) {
			errors[key] = t('theme.errInvalidColor');
		}
	}
	return errors;
}

function validateProfileDraft(draft, existingProfiles) {
	const name = String((draft && draft.name) || '').trim();
	const nameLen = unicodeLength(name);
	let nameError = '';
	if (nameLen < 1) nameError = t('theme.errNameRequired');
	else if (nameLen > MAX_NAME_CHARS) nameError = t('theme.errNameTooLong', { max: String(MAX_NAME_CHARS) });

	const duplicateName = !nameError && Array.isArray(existingProfiles)
		&& existingProfiles.some(p => p.id !== (draft && draft.id) && String(p.name || '').trim() === name);

	const mode = (draft && draft.mode === 'pair') ? 'pair' : 'single';
	const editingVariant = (mode === 'pair' && draft && draft.editingVariant === 'light') ? 'light' : 'dark';
	const darkTokens = (draft && draft.tokens) || {};
	const lightTokens = (draft && draft.lightTokens) || DEFAULT_LIGHT_SEMANTIC_TOKENS;

	const darkColorErrors = validateSemanticColorSet(darkTokens);
	const lightColorErrors = mode === 'pair' ? validateSemanticColorSet(lightTokens) : {};
	const activeTokens = editingVariant === 'light' ? lightTokens : darkTokens;
	const colorErrors = editingVariant === 'light' ? lightColorErrors : darkColorErrors;
	const otherVariantErrorCount = editingVariant === 'light'
		? Object.keys(darkColorErrors).length
		: Object.keys(lightColorErrors).length;
	const otherVariantError = (mode === 'pair' && otherVariantErrorCount > 0)
		? t('theme.otherVariantError', { variant: editingVariant === 'light' ? t('theme.variantDark') : t('theme.variantLight') })
		: '';

	let contrastWarning = '';
	if (!colorErrors.text && !colorErrors.bg && !colorErrors.surface) {
		const minRatio = Math.min(
			contrastRatio(activeTokens.text, activeTokens.bg),
			contrastRatio(activeTokens.text, activeTokens.surface),
		);
		if (minRatio < 4.5) {
			contrastWarning = t('theme.contrastLow', { ratio: minRatio.toFixed(1) });
		}
	}

	const valid = !nameError
		&& Object.keys(darkColorErrors).length === 0
		&& Object.keys(lightColorErrors).length === 0;
	return {
		valid,
		nameError,
		duplicateName,
		colorErrors,
		darkColorErrors,
		lightColorErrors,
		otherVariantError,
		contrastWarning,
	};
}

function serializePgTheme(profile) {
	const isPair = profile && profile.mode === 'pair';
	const darkTokens = Object.fromEntries(
		SEMANTIC_KEYS.map(k => [k, String((profile && profile.tokens && profile.tokens[k]) || DEFAULT_SEMANTIC_TOKENS[k]).trim()])
	);
	const pkg = {
		format: PGTHEME_FORMAT,
		schemaVersion: isPair ? 2 : 1,
		name: String((profile && profile.name) || t('theme.builtinName')).trim().slice(0, MAX_NAME_CHARS),
		mode: isPair ? 'pair' : 'single',
		tokens: darkTokens,
		background: null,
	};
	if (isPair) {
		pkg.activeVariant = profile.activeVariant === 'light' ? 'light' : 'dark';
		pkg.lightTokens = Object.fromEntries(
			SEMANTIC_KEYS.map(k => [k, String((profile.lightTokens && profile.lightTokens[k]) || DEFAULT_LIGHT_SEMANTIC_TOKENS[k]).trim()])
		);
	}
	return JSON.stringify(pkg, null, 2);
}

function validatePgThemeFile(file) {
	if (!file) return { ok: false, cancelled: true, message: '' };
	const name = String(file.name || '').trim();
	if (!/\.pgtheme$/i.test(name)) {
		return { ok: false, cancelled: false, code: 'invalid_pgtheme_format', message: t('theme.errPkgFormat') };
	}
	if (typeof file.size === 'number' && file.size > MAX_PGTHEME_BYTES) {
		return { ok: false, cancelled: false, code: 'pgtheme_too_large', message: t('theme.errPkgTooLarge') };
	}
	return { ok: true, cancelled: false, message: '' };
}

function validateStrictTokenMap(raw) {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
	const keys = Object.keys(raw);
	if (keys.length !== SEMANTIC_KEYS.length) return null;
	const clean = {};
	for (const k of keys) {
		if (!SEMANTIC_KEYS.includes(k)) return null;
		const val = String(raw[k] || '').trim();
		if (!HEX_COLOR_RE.test(val)) return null;
		clean[k] = val;
	}
	return clean;
}

function parseAndValidatePgTheme(rawText) {
	if (typeof rawText !== 'string' || !rawText.trim()) {
		return { ok: false, code: 'invalid_pgtheme_json', message: t('theme.errPkgJson') };
	}
	if (rawText.length > MAX_PGTHEME_BYTES) {
		return { ok: false, code: 'pgtheme_too_large', message: t('theme.errPkgTooLarge') };
	}
	let data;
	try {
		data = JSON.parse(rawText);
	} catch (e) {
		return { ok: false, code: 'invalid_pgtheme_json', message: t('theme.errPkgJson') };
	}
	if (!data || typeof data !== 'object' || Array.isArray(data)) {
		return { ok: false, code: 'invalid_pgtheme_schema', message: t('theme.errPkgSchema') };
	}
	if (data.format !== PGTHEME_FORMAT || (data.schemaVersion !== 1 && data.schemaVersion !== 2)) {
		return { ok: false, code: 'invalid_pgtheme_schema', message: t('theme.errPkgSchema') };
	}
	const name = String(data.name || '').trim();
	const nameLen = unicodeLength(name);
	if (nameLen < 1 || nameLen > MAX_NAME_CHARS) {
		return { ok: false, code: 'invalid_name', message: nameLen < 1 ? t('theme.errNameRequired') : t('theme.errNameTooLong', { max: String(MAX_NAME_CHARS) }) };
	}
	const mode = data.mode === 'pair' ? 'pair' : (data.mode === 'single' ? 'single' : '');
	if (!mode) {
		return { ok: false, code: 'invalid_pgtheme_schema', message: t('theme.errPkgSchema') };
	}
	const tokens = validateStrictTokenMap(data.tokens);
	if (!tokens) {
		return { ok: false, code: 'invalid_pgtheme_tokens', message: t('theme.errPkgTokens') };
	}
	let lightTokens = null;
	if (mode === 'pair') {
		lightTokens = validateStrictTokenMap(data.lightTokens);
		if (!lightTokens) {
			return { ok: false, code: 'invalid_pgtheme_tokens', message: t('theme.errPkgTokens') };
		}
	}
	const payload = {
		name,
		schemaVersion: mode === 'pair' ? 2 : 1,
		mode,
		tokens,
		background: null,
	};
	if (mode === 'pair') {
		payload.activeVariant = data.activeVariant === 'light' ? 'light' : 'dark';
		payload.lightTokens = lightTokens;
	}
	return { ok: true, payload };
}

function defaultReadFileText(file) {
	if (typeof D.readFileText === 'function') return D.readFileText(file);
	if (file && typeof file.text === 'function') return file.text();
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result || ''));
		reader.onerror = () => reject(reader.error || new Error(t('theme.errReadFile')));
		reader.readAsText(file, 'utf-8');
	});
}

function triggerBlobDownload(blob, fileName) {
	if (typeof D.downloadBlob === 'function') {
		D.downloadBlob(blob, fileName);
		return;
	}
	if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function' || typeof document === 'undefined') return;
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = fileName;
	if (document.body && typeof document.body.appendChild === 'function') {
		document.body.appendChild(a);
		if (typeof a.click === 'function') a.click();
		if (typeof document.body.removeChild === 'function') document.body.removeChild(a);
	}
	setTimeout(() => { if (typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url); }, 4000);
}

function validateImageFile(file) {
	if (!file) return { ok: false, cancelled: true, message: '' };
	const name = String(file.name || '').trim();
	const mime = String(file.type || '').trim().toLowerCase();
	if (/\.svg$/i.test(name) || mime === 'image/svg+xml' || /\.gif$/i.test(name) || mime === 'image/gif') {
		return { ok: false, cancelled: false, code: 'invalid_image_format', message: t('theme.errInvalidFormat') };
	}
	if (!ALLOWED_BG_EXT_RE.test(name) && !(mime && ALLOWED_BG_MIME_SET.has(mime))) {
		return { ok: false, cancelled: false, code: 'invalid_image_format', message: t('theme.errInvalidFormat') };
	}
	if (typeof file.size === 'number' && file.size > MAX_IMAGE_BYTES) {
		return { ok: false, cancelled: false, code: 'image_too_large', message: t('theme.errImageTooLarge') };
	}
	return { ok: true, cancelled: false, message: '' };
}

function mapThemeError(err) {
	const code = String((err && (err.code || (err.payload && err.payload.error))) || '').trim();
	const status = err && err.status;
	if ((err && (err.isTimeout || err.name === 'AbortError')) || code === 'request_timeout') {
		return t('theme.errRequestTimeout');
	}
	if (status === 413 || code === 'image_too_large') return t('theme.errImageTooLarge');
	if (code === 'invalid_image_format') return t('theme.errInvalidFormat');
	if (code === 'image_dimensions_exceeded') return t('theme.errImageDimensions');
	if (code === 'asset_quota_exceeded') return t('theme.errAssetQuota');
	if (code === 'invalid_path') return t('theme.errInvalidPath');
	if (code === 'invalid_name') return t('theme.errInvalidName');
	if (code === 'invalid_color') return t('theme.errInvalidColor');
	if (code === 'unknown_token') return t('theme.errUnknownToken');
	if (code === 'quota_exceeded') return t('theme.errQuotaExceeded');
	if (code === 'builtin_readonly') return t('theme.errBuiltinReadonly');
	if (code === 'not_found') return t('theme.errNotFound');
	return (err && err.payload && err.payload.message)
		|| (err && err.message)
		|| t('common.unknownError');
}

function defaultReadFileBase64(file) {
	if (typeof D.readFileBase64 === 'function') return D.readFileBase64(file);
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => {
			const s = String(reader.result || '');
			const idx = s.indexOf(',');
			resolve(idx >= 0 ? s.slice(idx + 1) : s);
		};
		reader.onerror = () => reject(reader.error || new Error(t('theme.errReadFile')));
		reader.readAsDataURL(file);
	});
}


function renderSwatches(tokens) {
	const src = { ...DEFAULT_SEMANTIC_TOKENS, ...(tokens || {}) };
	const keys = ['accent', 'bg', 'surface', 'danger'];
	return '<div class="theme-swatches" aria-hidden="true">' + keys.map(k => {
		const raw = String(src[k] || '').trim();
		const safe = HEX_COLOR_RE.test(raw) ? raw : DEFAULT_SEMANTIC_TOKENS[k];
		return '<span class="theme-swatch" style="background:' + safe + '"></span>';
	}).join('') + '</div>';
}

function renderProfileListHtml(profiles, selectedId, missingBgIds) {
	const isDefaultSelected = !selectedId;
	const builtinCard = `
		<article class="theme-card is-builtin${isDefaultSelected ? ' is-selected' : ''}" data-theme-id="default" data-theme-builtin="true">
			<div class="theme-card-main" data-theme-select="default" role="button" tabindex="0">
				${renderSwatches(DEFAULT_SEMANTIC_TOKENS)}
				<div class="theme-card-info">
					<div class="theme-card-title">
						<b>${esc(t('theme.builtinName'))}</b>
						<span class="theme-badge is-builtin">${esc(t('theme.badgeDefault'))}</span>
						${isDefaultSelected ? `<span class="theme-badge is-active" data-theme-active-badge="true">${esc(t('theme.badgeActive'))}</span>` : ''}
					</div>
					<span class="theme-card-sub">${esc(t('theme.builtinDesc'))}</span>
				</div>
			</div>
			<div class="theme-card-actions">
				<button class="modal-btn ghost" type="button" data-theme-edit="default" disabled aria-disabled="true" title="${esc(t('theme.builtinReadonlyHint'))}">${esc(t('theme.edit'))}</button>
			</div>
		</article>`;

	const list = Array.isArray(profiles) ? profiles : [];
	if (!list.length) {
		return builtinCard + `
			<div class="theme-empty-cta" id="themeEmptyCta" data-theme-empty="true">
				<b>${esc(t('theme.emptyTitle'))}</b>
				<p>${esc(t('theme.emptyDesc'))}</p>
				<button class="modal-btn primary" id="themeBtnCreateFirst" type="button">${esc(t('theme.createFirst'))}</button>
			</div>`;
	}

	const userCards = list.map(p => {
		const selected = p.id === selectedId;
		const bgMissing = !!(p.backgroundMissing || (missingBgIds && missingBgIds.has(p.id)));
		const hasBg = !!(p.background && p.background.assetId);
		const isPair = p.mode === 'pair';
		const curVariant = (isPair && p.activeVariant === 'light') ? 'light' : 'dark';
		const nextVariant = curVariant === 'light' ? 'dark' : 'light';
		const swatchTokens = (isPair && curVariant === 'light' && p.lightTokens) ? p.lightTokens : p.tokens;
		return `
			<article class="theme-card${selected ? ' is-selected' : ''}" data-theme-id="${esc(p.id)}" data-theme-profile-mode="${isPair ? 'pair' : 'single'}">
				<div class="theme-card-main" data-theme-select="${esc(p.id)}" role="button" tabindex="0">
					${renderSwatches(swatchTokens)}
					<div class="theme-card-info">
						<div class="theme-card-title">
							<b>${esc(p.name)}</b>
							${isPair ? `<span class="theme-badge" data-theme-pair-badge="true">${esc(t('theme.badgePair'))}</span>` : ''}
							${selected ? `<span class="theme-badge is-active" data-theme-active-badge="true">${esc(t('theme.badgeActive'))}</span>` : ''}
							${bgMissing ? `<span class="theme-badge is-warn" data-theme-bg-missing="true">${esc(t('theme.badgeBgMissing'))}</span>` : ''}
						</div>
						<span class="theme-card-sub">${esc(bgMissing ? t('theme.bgMissingCardHint') : (hasBg ? t('theme.hasBgLabel') : t('theme.solidOnlyLabel')))}</span>
					</div>
				</div>
				<div class="theme-card-actions">
					${isPair ? `<button class="modal-btn ghost" type="button" data-theme-toggle-variant="${esc(p.id)}" data-next-variant="${nextVariant}">${esc(nextVariant === 'light' ? t('theme.switchToLight') : t('theme.switchToDark'))}</button>` : ''}
					${bgMissing ? `<button class="modal-btn ghost" type="button" data-theme-reimport="${esc(p.id)}">${esc(t('theme.reimportBg'))}</button>` : ''}
					<button class="modal-btn ghost" type="button" data-theme-export="${esc(p.id)}">${esc(t('theme.exportPkg'))}</button>
					<button class="modal-btn ghost" type="button" data-theme-edit="${esc(p.id)}">${esc(t('theme.edit'))}</button>
					<button class="modal-btn ghost is-danger" type="button" data-theme-delete="${esc(p.id)}">${esc(t('theme.delete'))}</button>
				</div>
			</article>`;
	}).join('');

	return builtinCard + userCards;
}

function renderEditorHtml(draft, validation, isEdit, bgMissing) {
	const profileMode = (draft && draft.mode === 'pair') ? 'pair' : 'single';
	const editingVariant = (profileMode === 'pair' && draft && draft.editingVariant === 'light') ? 'light' : 'dark';
	const defaultsForVariant = editingVariant === 'light' ? DEFAULT_LIGHT_SEMANTIC_TOKENS : DEFAULT_SEMANTIC_TOKENS;
	const activeSet = editingVariant === 'light'
		? { ...DEFAULT_LIGHT_SEMANTIC_TOKENS, ...((draft && draft.lightTokens) || {}) }
		: { ...DEFAULT_SEMANTIC_TOKENS, ...((draft && draft.tokens) || {}) };
	const bg = (draft && draft.background) || null;
	const fit = (bg && VALID_FITS.includes(bg.fit)) ? bg.fit : 'cover';
	const dim = bg ? clampDim(bg.dim) : 0.35;
	const hasBg = !!(bg && bg.assetId);

	const colorRows = SEMANTIC_KEYS.map(key => {
		const raw = String(activeSet[key] || defaultsForVariant[key]);
		const pickerVal = HEX_COLOR_RE.test(raw) ? raw.slice(0, 7) : defaultsForVariant[key];
		const fieldErr = (validation && validation.colorErrors && validation.colorErrors[key]) || '';
		return `
			<div class="theme-color-field${fieldErr ? ' is-invalid' : ''}">
				<label class="theme-color-label" for="themeColorHex_${key}">${esc(t('theme.token.' + key))}</label>
				<div class="theme-color-controls">
					<input type="color" class="theme-color-picker" id="themeColorPicker_${key}" data-theme-color-picker="${key}" value="${esc(pickerVal)}" aria-label="${esc(t('theme.token.' + key))}">
					<input type="text" class="modal-input theme-color-hex" id="themeColorHex_${key}" data-theme-color-hex="${key}" value="${esc(raw)}" maxlength="9" spellcheck="false" autocomplete="off">
				</div>
				${fieldErr ? `<span class="theme-field-error">${esc(fieldErr)}</span>` : ''}
			</div>`;
	}).join('');

	return `
		<div class="theme-editor" id="themeEditor" data-theme-mode="${isEdit ? 'edit' : 'create'}" data-profile-mode="${profileMode}" data-editing-variant="${editingVariant}">
			<div class="theme-editor-head">
				<h3>${esc(isEdit ? t('theme.editTitle') : t('theme.createTitle'))}</h3>
				<span class="theme-preview-pill">${esc(t('theme.previewLiveHint'))}</span>
			</div>
			<label class="theme-field">
				<span>${esc(t('theme.nameLabel'))}</span>
				<input class="modal-input" id="themeEditName" maxlength="32" value="${esc((draft && draft.name) || '')}" placeholder="${esc(t('theme.namePlaceholder'))}">
				<span class="theme-field-error" id="themeNameError">${esc((validation && validation.nameError) || '')}</span>
				<span class="theme-field-warn" id="themeDupHint">${esc((validation && validation.duplicateName) ? t('theme.duplicateNameHint') : '')}</span>
			</label>
			<div class="theme-mode-bar" id="themeModeSwitch" data-theme-mode-switch="true">
				<span class="theme-mode-label">${esc(t('theme.modeLabel'))}</span>
				<div class="theme-seg-group" role="group" aria-label="${esc(t('theme.modeLabel'))}">
					<button class="theme-seg-btn" id="themeModeSingle" type="button" data-theme-mode-btn="single" aria-pressed="${profileMode === 'single'}">${esc(t('theme.modeSingle'))}</button>
					<button class="theme-seg-btn" id="themeModePair" type="button" data-theme-mode-btn="pair" aria-pressed="${profileMode === 'pair'}">${esc(t('theme.modePair'))}</button>
				</div>
			</div>
			<div class="theme-variant-tabs" id="themeVariantTabs" role="group" aria-label="${esc(t('theme.modePair'))}"${profileMode === 'pair' ? '' : ' hidden'}>
				<button class="theme-seg-btn" id="themeVariantDark" type="button" data-theme-variant-btn="dark" aria-pressed="${editingVariant === 'dark'}">${esc(t('theme.variantDark'))}</button>
				<button class="theme-seg-btn" id="themeVariantLight" type="button" data-theme-variant-btn="light" aria-pressed="${editingVariant === 'light'}">${esc(t('theme.variantLight'))}</button>
			</div>
			<div class="theme-field-error" id="themeOtherVariantError"${(validation && validation.otherVariantError) ? '' : ' hidden'}>${esc((validation && validation.otherVariantError) || '')}</div>
			<div class="theme-color-grid">${colorRows}</div>
			<div class="theme-contrast-warn" id="themeContrastHint"${(validation && validation.contrastWarning) ? '' : ' hidden'}>${esc((validation && validation.contrastWarning) || '')}</div>
			<section class="theme-bg-box">
				<div class="theme-bg-head">
					<b>${esc(t('theme.bgTitle'))}</b>
					<span class="ui-muted">${esc(t('theme.bgRuleHint'))}</span>
				</div>
				${bgMissing ? `<div class="theme-field-warn" data-theme-editor-bg-missing="true">${esc(t('theme.bgMissingEditorHint'))}</div>` : ''}
				<div class="theme-bg-actions">
					<input type="file" id="themeBgFileInput" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" hidden>
					<button class="modal-btn ghost" id="themeBtnImportBg" type="button">${D.uiIcon('folder')}${esc(t('theme.importBg'))}</button>
					<button class="modal-btn ghost" id="themeBtnClearBg" type="button"${hasBg ? '' : ' disabled'}>${esc(t('theme.clearBg'))}</button>
					<span class="theme-bg-status" id="themeBgStatus">${esc(hasBg ? t('theme.bgLoaded', { id: bg.assetId }) : t('theme.bgNone'))}</span>
				</div>
				<div class="theme-field-error" id="themeBgError"></div>
				<div class="theme-bg-params"${hasBg ? '' : ' hidden'} id="themeBgParams">
					<label class="theme-field">
						<span>${esc(t('theme.bgFitLabel'))}</span>
						<select class="modal-select" id="themeBgFit">
							<option value="cover"${fit === 'cover' ? ' selected' : ''}>${esc(t('theme.bgFitCover'))}</option>
							<option value="contain"${fit === 'contain' ? ' selected' : ''}>${esc(t('theme.bgFitContain'))}</option>
							<option value="tile"${fit === 'tile' ? ' selected' : ''}>${esc(t('theme.bgFitTile'))}</option>
						</select>
					</label>
					<label class="theme-field">
						<span>${esc(t('theme.bgDimLabel'))} <b id="themeBgDimVal">${Math.round(dim * 100)}%</b></span>
						<input type="range" id="themeBgDim" min="0" max="0.8" step="0.05" value="${dim}">
					</label>
				</div>
			</section>
			<div class="theme-field-error" id="themeSaveError"></div>
			<div class="theme-editor-footer">
				<button class="modal-btn ghost" id="themeBtnCancel" type="button">${esc(t('common.cancel'))}</button>
				<button class="modal-btn primary" id="themeBtnSave" type="button"${(validation && validation.valid) ? '' : ' disabled'}>${esc(t('common.save'))}</button>
			</div>
		</div>`;
}

function renderDrawerShell() {
	return `
		<div class="drawer-head theme-drawer-head">
			<div>
				<div class="modal-title">${esc(t('theme.title'))}</div>
				<p>${esc(t('theme.subtitle'))}</p>
			</div>
			<button class="ui-button drawer-close" id="themeStudioClose" type="button" aria-label="${esc(t('common.close'))}">${D.uiIcon('close')}</button>
		</div>
		<div class="theme-workspace" id="themeStudioWorkspace">
			<div class="theme-toolbar" id="themeListToolbar">
				<button class="modal-btn primary" id="themeBtnCreate" type="button" disabled>${esc(t('theme.create'))}</button>
				<input type="file" id="themePkgFileInput" accept=".pgtheme,application/json" hidden>
				<button class="modal-btn ghost" id="themeBtnImportPkg" type="button" disabled>${esc(t('theme.importPkg'))}</button>
				<button class="modal-btn ghost" id="themeBtnResetDefault" type="button" disabled>${esc(t('theme.resetDefault'))}</button>
			</div>
			<div class="theme-pkg-error" id="themePkgError" data-theme-pkg-error="true" hidden></div>
			<div class="theme-body" id="themeStudioBody">
				<div class="theme-loading">${esc(t('common.loading'))}</div>
			</div>
		</div>`;
}


function open(options) {
	const host = D.openModal(renderDrawerShell());
	if (!host) return null;
	host.dataset.drawer = 'true';
	host.dataset.themeStudio = 'true';

	let profiles = cachedProfiles.slice();
	let selectedId = activeTheme.selectedId || '';
	let missingBgIds = new Set(cachedMissingBgIds);
	let mode = 'list'; // 'list' | 'editor'
	let editingId = null; // null = create, string = edit
	let draft = null;
	let previewSnapshot = null;
	let busy = false;
	let loadingProfiles = true;
	let listLoaded = false;
	let loadSeq = 0;
	let activeLoadPromise = null;
	let pendingEditorOpen = null;
	let enteringEditor = false;
	let disposed = false;

	const workspace = host.querySelector('#themeStudioWorkspace');
	const isAlive = () => !disposed && (!workspace || workspace.isConnected !== false);

	const applyDraftPreview = () => {
		if (!draft) return;
		const bgUrl = draft.background && draft.background.assetId
			? (draft._previewBgUrl || buildAssetUrl(draft.background.assetId))
			: '';
		const bgOpts = (draft.background && draft.background.assetId && bgUrl && isSafeThemeBackgroundUrl(bgUrl))
			? { url: bgUrl, fit: draft.background.fit || 'cover', dim: clampDim(draft.background.dim), missing: false }
			: null;
		const variant = (draft.mode === 'pair' && draft.editingVariant === 'light') ? 'light' : 'dark';
		const sourceTokens = variant === 'light' ? draft.lightTokens : draft.tokens;
		const tokens = derivePreviewTokens(sourceTokens, bgOpts);
		const cssText = buildOverrideCss(tokens, bgOpts);
		injectOverride(cssText, !!bgOpts, null, variant);
	};

	const exitPreviewAndRestore = () => {
		if (previewing) {
			previewing = false;
			restoreSnapshot(previewSnapshot);
			previewSnapshot = null;
		}
		mode = 'list';
		editingId = null;
		draft = null;
	};

	const dispose = () => {
		disposed = true;
		pendingEditorOpen = null;
		enteringEditor = false;
		exitPreviewAndRestore();
	};

	const syncToolbar = () => {
		const tb = host.querySelector('#themeListToolbar');
		if (tb) tb.hidden = mode !== 'list';
		const createBtnEl = host.querySelector('#themeBtnCreate');
		if (createBtnEl) createBtnEl.disabled = loadingProfiles || !listLoaded || busy;
		const importPkgBtnEl = host.querySelector('#themeBtnImportPkg');
		if (importPkgBtnEl) importPkgBtnEl.disabled = loadingProfiles || !listLoaded || busy;
		const resetBtn = host.querySelector('#themeBtnResetDefault');
		if (resetBtn) resetBtn.disabled = loadingProfiles || !listLoaded || !selectedId || busy;
	};

	const renderList = () => {
		mode = 'list';
		syncToolbar();
		const body = host.querySelector('#themeStudioBody');
		if (!body) return;
		body.innerHTML = '<div class="theme-list" id="themeProfileList">' +
			renderProfileListHtml(profiles, selectedId, missingBgIds) + '</div>';
		bindListEvents(body);
	};

	const doApply = async (targetId, variantOpt) => {
		if (busy) return;
		busy = true;
		syncToolbar();
		const normalizedId = targetId === 'default' ? '' : (targetId || '');
		const prevSelected = selectedId;
		try {
			const hint = profiles.find(p => p.id === normalizedId) || null;
			const applyOpts = (variantOpt === 'light' || variantOpt === 'dark') ? { variant: variantOpt } : undefined;
			const res = await SG.api.applyThemeProfile(normalizedId, applyOpts);
			if (!isAlive()) return;
			if (res && res.fallbackReason) {
				applyResponseToDom({ selectedId: '', tokens: {} });
				selectedId = '';
				D.toast(t('theme.corruptFallback'));
			} else {
				if (hint && hint.mode === 'pair' && applyOpts && applyOpts.variant) {
					hint.activeVariant = applyOpts.variant;
				}
				applyResponseToDom(res, hint);
				selectedId = activeTheme.selectedId;
				if (res && res.backgroundMissing) {
					missingBgIds.add(selectedId);
					if (bgMissingNotifiedId !== selectedId) {
						bgMissingNotifiedId = selectedId;
						D.toast(t('theme.bgMissingToast'));
					}
				} else if (selectedId) {
					missingBgIds.delete(selectedId);
				}
				D.toast(selectedId ? t('theme.applied', { name: (hint && hint.name) || selectedId }) : t('theme.restoredDefault'));
			}
			D.onThemeChanged({ selectedId, profiles });
			renderList();
		} catch (e) {
			if (!isAlive()) return;
			selectedId = prevSelected;
			D.toast(t('theme.applyFailed') + mapThemeError(e));
		} finally {
			busy = false;
			if (isAlive()) syncToolbar();
		}
	};

	const setPkgError = (msg) => {
		const el = host.querySelector('#themePkgError');
		if (!el) return;
		el.textContent = msg || '';
		el.hidden = !msg;
	};

	const doExportPackage = async (id) => {
		if (busy || !id || id === 'default') return;
		const profile = profiles.find(p => p.id === id);
		if (!profile) return;
		setPkgError('');
		busy = true;
		syncToolbar();
		try {
			let blob = null;
			let fileName = String(profile.name || profile.id).replace(/[\\/:*?"<>|]/g, '_') + '.pgtheme';
			if (SG.api && typeof SG.api.exportThemePackage === 'function') {
				try {
					const res = await SG.api.exportThemePackage(id);
					if (!isAlive()) return;
					if (res && res.blob) {
						blob = res.blob;
						if (res.fileName) fileName = res.fileName;
					}
				} catch (e) {
					if (!e || e.status !== 404) throw e;
				}
			}
			if (!blob) {
				const json = serializePgTheme(profile);
				blob = typeof Blob === 'function' ? new Blob([json], { type: 'application/json' }) : { text: async () => json };
			}
			triggerBlobDownload(blob, fileName);
			D.toast(t('theme.exportedPkg', { name: fileName }));
		} catch (e) {
			if (!isAlive()) return;
			const msg = t('theme.exportPkgFailed') + mapThemeError(e);
			setPkgError(msg);
			D.toast(msg);
		} finally {
			busy = false;
			if (isAlive()) syncToolbar();
		}
	};

	const doImportPackage = async (file) => {
		if (!file || busy) return;
		const fileCheck = validatePgThemeFile(file);
		if (!fileCheck.ok) {
			if (!fileCheck.cancelled) {
				setPkgError(fileCheck.message);
				D.toast(t('theme.importPkgFailed') + fileCheck.message);
			}
			return;
		}
		setPkgError('');
		busy = true;
		syncToolbar();
		try {
			const rawText = await defaultReadFileText(file);
			const parsed = parseAndValidatePgTheme(rawText);
			if (!parsed.ok) {
				setPkgError(parsed.message);
				D.toast(t('theme.importPkgFailed') + parsed.message);
				return;
			}
			let res;
			if (SG.api && typeof SG.api.importThemePackage === 'function') {
				try {
					res = await SG.api.importThemePackage(file.name, rawText);
				} catch (e) {
					if (e && e.status === 404 && typeof SG.api.createThemeProfile === 'function') {
						res = await SG.api.createThemeProfile(parsed.payload);
					} else {
						throw e;
					}
				}
			} else {
				res = await SG.api.createThemeProfile(parsed.payload);
			}
			if (!isAlive()) return;
			const imported = res && res.profile;
			if (!imported || !imported.id) throw new Error(t('common.unknownError'));
			const idx = profiles.findIndex(p => p.id === imported.id);
			if (idx >= 0) profiles[idx] = imported;
			else profiles.push(imported);
			cachedProfiles = profiles.slice();
			D.toast(t('theme.importedPkg', { name: imported.name || file.name }));
			D.onThemeChanged({ selectedId, profiles });
			renderList();
		} catch (e) {
			if (!isAlive()) return;
			const msg = mapThemeError(e);
			setPkgError(msg);
			D.toast(t('theme.importPkgFailed') + msg);
		} finally {
			busy = false;
			const pkgInput = host.querySelector('#themePkgFileInput');
			if (pkgInput) pkgInput.value = '';
			if (isAlive()) syncToolbar();
		}
	};

	const doDelete = async (id) => {
		if (busy || !id || id === 'default') return;
		const target = profiles.find(p => p.id === id);
		if (!target) return;
		if (!(await confirmDanger({ message: t('theme.deleteConfirm', { name: target.name }), confirmLabel: t('common.delete'), danger: true }))) return;
		busy = true;
		try {
			const res = await SG.api.deleteThemeProfile(id);
			if (!isAlive()) return;
			profiles = profiles.filter(p => p.id !== id);
			cachedProfiles = profiles.slice();
			missingBgIds.delete(id);
			cachedMissingBgIds.delete(id);
			if (res.selectionFallback || selectedId === id) {
				selectedId = '';
				applyResponseToDom({ selectedId: '', tokens: {} });
				D.toast(t('theme.deletedFallback', { name: target.name }));
			} else {
				D.toast(t('theme.deleted', { name: target.name }));
			}
			D.onThemeChanged({ selectedId, profiles });
			renderList();
		} catch (e) {
			if (!isAlive()) return;
			D.toast(t('theme.deleteFailed') + mapThemeError(e));
			if ((e && e.status === 404) || (e && e.payload && e.payload.error === 'not_found')) {
				await loadProfiles();
			}
		} finally {
			busy = false;
			if (isAlive()) syncToolbar();
		}
	};

	const openEditorNow = (profile, focusImport) => {
		if (!isAlive() || disposed || busy || mode === 'editor') return false;
		if (profile && profile.id === 'default') return false;
		const resolved = (profile && profile.id)
			? (profiles.find(x => x.id === profile.id) || profile)
			: null;
		previewSnapshot = captureSnapshot();
		previewing = true;
		mode = 'editor';
		editingId = resolved ? resolved.id : null;
		draft = {
			id: editingId,
			name: resolved ? String(resolved.name || '') : '',
			mode: (resolved && resolved.mode === 'pair') ? 'pair' : 'single',
			editingVariant: (resolved && resolved.mode === 'pair' && resolved.activeVariant === 'light') ? 'light' : 'dark',
			tokens: { ...DEFAULT_SEMANTIC_TOKENS, ...((resolved && resolved.tokens) || {}) },
			lightTokens: { ...DEFAULT_LIGHT_SEMANTIC_TOKENS, ...((resolved && resolved.lightTokens) || {}) },
			background: (resolved && resolved.background && resolved.background.assetId)
				? {
					assetId: resolved.background.assetId,
					fit: VALID_FITS.includes(resolved.background.fit) ? resolved.background.fit : 'cover',
					dim: clampDim(resolved.background.dim),
				}
				: null,
			_previewBgUrl: '',
		};
		syncToolbar();
		const body = host.querySelector('#themeStudioBody');
		if (!body) return false;
		const validation = validateProfileDraft(draft, profiles);
		const isBgMissing = !!(editingId && missingBgIds.has(editingId));
		body.innerHTML = renderEditorHtml(draft, validation, !!editingId, isBgMissing);
		applyDraftPreview();
		bindEditorEvents(body);
		if (focusImport) {
			const input = body.querySelector('#themeBgFileInput');
			if (input && typeof input.click === 'function') input.click();
		}
		return true;
	};

	const enterEditor = async (profile, focusImport) => {
		if (disposed || !isAlive() || busy || enteringEditor || mode === 'editor') return false;
		if (profile && profile.id === 'default') return false;
		if (loadingProfiles || !listLoaded) {
			const req = { profile: profile || null, focusImport: !!focusImport };
			pendingEditorOpen = req;
			enteringEditor = true;
			try {
				const waitTarget = activeLoadPromise || loadProfiles();
				await waitTarget;
			} finally {
				enteringEditor = false;
			}
			if (disposed || !isAlive() || busy || !listLoaded || mode === 'editor') {
				if (pendingEditorOpen === req) pendingEditorOpen = null;
				return false;
			}
			if (pendingEditorOpen !== req) return false;
			pendingEditorOpen = null;
			return openEditorNow(req.profile, req.focusImport);
		}
		return openEditorNow(profile, focusImport);
	};

	const bindListEvents = (body) => {
		const createFirst = body.querySelector('#themeBtnCreateFirst');
		if (createFirst) createFirst.onclick = () => enterEditor(null, false);

		const listEl = body.querySelector('#themeProfileList');
		if (!listEl) return;
		listEl.onclick = e => {
			const target = e && e.target;
			if (!target || typeof target.closest !== 'function') return;
			const toggleVarBtn = target.closest('[data-theme-toggle-variant]');
			if (toggleVarBtn) {
				const id = toggleVarBtn.getAttribute('data-theme-toggle-variant');
				const nextVar = toggleVarBtn.getAttribute('data-next-variant') || 'light';
				void doApply(id, nextVar);
				return;
			}
			const exportBtn = target.closest('[data-theme-export]');
			if (exportBtn) {
				const id = exportBtn.getAttribute('data-theme-export');
				void doExportPackage(id);
				return;
			}
			const editBtn = target.closest('[data-theme-edit]');
			if (editBtn) {
				const id = editBtn.getAttribute('data-theme-edit');
				if (id === 'default' || editBtn.disabled) return;
				const p = profiles.find(x => x.id === id);
				if (p) enterEditor(p, false);
				return;
			}
			const reimportBtn = target.closest('[data-theme-reimport]');
			if (reimportBtn) {
				const id = reimportBtn.getAttribute('data-theme-reimport');
				const p = profiles.find(x => x.id === id);
				if (p) enterEditor(p, true);
				return;
			}
			const delBtn = target.closest('[data-theme-delete]');
			if (delBtn) {
				const id = delBtn.getAttribute('data-theme-delete');
				void doDelete(id);
				return;
			}
			const selEl = target.closest('[data-theme-select]');
			if (selEl) {
				const id = selEl.getAttribute('data-theme-select');
				void doApply(id);
			}
		};
	};

	const bindEditorEvents = (body) => {
		const nameInput = body.querySelector('#themeEditName');
		const nameErrEl = body.querySelector('#themeNameError');
		const dupHintEl = body.querySelector('#themeDupHint');
		const contrastEl = body.querySelector('#themeContrastHint');
		const otherVarErrEl = body.querySelector('#themeOtherVariantError');
		const modeSingleBtn = body.querySelector('#themeModeSingle');
		const modePairBtn = body.querySelector('#themeModePair');
		const variantTabsEl = body.querySelector('#themeVariantTabs');
		const variantDarkBtn = body.querySelector('#themeVariantDark');
		const variantLightBtn = body.querySelector('#themeVariantLight');
		const saveBtn = body.querySelector('#themeBtnSave');
		const cancelBtn = body.querySelector('#themeBtnCancel');
		const saveErrEl = body.querySelector('#themeSaveError');
		const bgInput = body.querySelector('#themeBgFileInput');
		const importBgBtn = body.querySelector('#themeBtnImportBg');
		const clearBgBtn = body.querySelector('#themeBtnClearBg');
		const bgStatusEl = body.querySelector('#themeBgStatus');
		const bgErrEl = body.querySelector('#themeBgError');
		const bgParamsEl = body.querySelector('#themeBgParams');
		const bgFitSel = body.querySelector('#themeBgFit');
		const bgDimInput = body.querySelector('#themeBgDim');
		const bgDimVal = body.querySelector('#themeBgDimVal');

		const refreshValidation = () => {
			const v = validateProfileDraft(draft, profiles);
			if (nameErrEl) nameErrEl.textContent = v.nameError || '';
			if (dupHintEl) dupHintEl.textContent = v.duplicateName ? t('theme.duplicateNameHint') : '';
			if (contrastEl) {
				contrastEl.textContent = v.contrastWarning || '';
				contrastEl.hidden = !v.contrastWarning;
			}
			if (otherVarErrEl) {
				otherVarErrEl.textContent = v.otherVariantError || '';
				otherVarErrEl.hidden = !v.otherVariantError;
			}
			if (saveBtn) saveBtn.disabled = !v.valid || busy;
			return v;
		};

		const currentTokenMap = () => (draft.mode === 'pair' && draft.editingVariant === 'light')
			? draft.lightTokens
			: draft.tokens;

		const syncVariantInputs = () => {
			const isPair = draft.mode === 'pair';
			const activeVar = isPair && draft.editingVariant === 'light' ? 'light' : 'dark';
			if (modeSingleBtn && typeof modeSingleBtn.setAttribute === 'function') modeSingleBtn.setAttribute('aria-pressed', String(!isPair));
			if (modePairBtn && typeof modePairBtn.setAttribute === 'function') modePairBtn.setAttribute('aria-pressed', String(isPair));
			if (variantTabsEl) variantTabsEl.hidden = !isPair;
			if (variantDarkBtn && typeof variantDarkBtn.setAttribute === 'function') variantDarkBtn.setAttribute('aria-pressed', String(activeVar === 'dark'));
			if (variantLightBtn && typeof variantLightBtn.setAttribute === 'function') variantLightBtn.setAttribute('aria-pressed', String(activeVar === 'light'));

			const map = currentTokenMap();
			const defaults = activeVar === 'light' ? DEFAULT_LIGHT_SEMANTIC_TOKENS : DEFAULT_SEMANTIC_TOKENS;
			for (const key of SEMANTIC_KEYS) {
				const raw = String(map[key] || defaults[key]);
				const picker = body.querySelector('#themeColorPicker_' + key);
				const hexInput = body.querySelector('#themeColorHex_' + key);
				if (hexInput) hexInput.value = raw;
				if (picker && HEX_COLOR_RE.test(raw)) picker.value = raw.slice(0, 7);
			}
			refreshValidation();
			applyDraftPreview();
		};

		if (modeSingleBtn) {
			modeSingleBtn.onclick = () => {
				if (draft.mode === 'single') return;
				draft.mode = 'single';
				draft.editingVariant = 'dark';
				syncVariantInputs();
			};
		}
		if (modePairBtn) {
			modePairBtn.onclick = () => {
				if (draft.mode === 'pair') return;
				draft.mode = 'pair';
				if (!draft.lightTokens) draft.lightTokens = { ...DEFAULT_LIGHT_SEMANTIC_TOKENS };
				syncVariantInputs();
			};
		}
		if (variantDarkBtn) {
			variantDarkBtn.onclick = () => {
				if (draft.mode !== 'pair' || draft.editingVariant === 'dark') return;
				draft.editingVariant = 'dark';
				syncVariantInputs();
			};
		}
		if (variantLightBtn) {
			variantLightBtn.onclick = () => {
				if (draft.mode !== 'pair' || draft.editingVariant === 'light') return;
				draft.editingVariant = 'light';
				syncVariantInputs();
			};
		}

		if (nameInput) {
			nameInput.oninput = () => {
				draft.name = nameInput.value || '';
				refreshValidation();
			};
		}

		for (const key of SEMANTIC_KEYS) {
			const picker = body.querySelector('#themeColorPicker_' + key);
			const hexInput = body.querySelector('#themeColorHex_' + key);
			if (picker) {
				picker.oninput = () => {
					const val = String(picker.value || '').trim();
					currentTokenMap()[key] = val;
					if (hexInput) hexInput.value = val;
					refreshValidation();
					if (HEX_COLOR_RE.test(val)) applyDraftPreview();
				};
			}
			if (hexInput) {
				hexInput.oninput = () => {
					const val = String(hexInput.value || '').trim();
					currentTokenMap()[key] = val;
					if (picker && HEX_COLOR_RE.test(val)) picker.value = val.slice(0, 7);
					refreshValidation();
					if (HEX_COLOR_RE.test(val)) applyDraftPreview();
				};
			}
		}

		const handleImageImport = async (file) => {
			if (!file) return;
			const check = validateImageFile(file);
			if (!check.ok) {
				if (bgErrEl) bgErrEl.textContent = check.message;
				D.toast(check.message);
				return;
			}
			if (bgErrEl) bgErrEl.textContent = '';
			if (importBgBtn) importBgBtn.disabled = true;
			try {
				const base64 = await defaultReadFileBase64(file);
				const uploaded = await SG.api.uploadThemeAsset(file.name, base64);
				if (!isAlive() || mode !== 'editor' || !draft) return;
				const prevFit = (draft.background && draft.background.fit) || 'cover';
				const prevDim = draft.background ? clampDim(draft.background.dim) : 0.35;
				draft.background = { assetId: uploaded.assetId, fit: prevFit, dim: prevDim };
				draft._previewBgUrl = (SG.apiMode !== 'live' && base64)
					? `data:${uploaded.mime || 'image/png'};base64,${base64}`
					: buildAssetUrl(uploaded.assetId);
				if (bgStatusEl) bgStatusEl.textContent = t('theme.bgLoaded', { id: uploaded.assetId });
				if (clearBgBtn) clearBgBtn.disabled = false;
				if (bgParamsEl) bgParamsEl.hidden = false;
				applyDraftPreview();
			} catch (e) {
				if (!isAlive()) return;
				const msg = mapThemeError(e);
				if (bgErrEl) bgErrEl.textContent = msg;
				D.toast(msg);
			} finally {
				if (importBgBtn && importBgBtn.isConnected !== false) importBgBtn.disabled = false;
				if (bgInput) bgInput.value = '';
			}
		};

		if (importBgBtn && bgInput) {
			importBgBtn.onclick = () => {
				if (typeof bgInput.click === 'function') bgInput.click();
			};
			bgInput.onchange = () => {
				const file = bgInput.files && bgInput.files[0];
				void handleImageImport(file || null);
			};
		}

		if (clearBgBtn) {
			clearBgBtn.onclick = () => {
				draft.background = null;
				draft._previewBgUrl = '';
				if (bgStatusEl) bgStatusEl.textContent = t('theme.bgNone');
				if (bgErrEl) bgErrEl.textContent = '';
				if (clearBgBtn) clearBgBtn.disabled = true;
				if (bgParamsEl) bgParamsEl.hidden = true;
				applyDraftPreview();
			};
		}

		if (bgFitSel) {
			bgFitSel.onchange = () => {
				if (!draft.background) return;
				draft.background.fit = VALID_FITS.includes(bgFitSel.value) ? bgFitSel.value : 'cover';
				applyDraftPreview();
			};
		}

		if (bgDimInput) {
			bgDimInput.oninput = () => {
				if (!draft.background) return;
				draft.background.dim = clampDim(bgDimInput.value);
				if (bgDimVal) bgDimVal.textContent = Math.round(draft.background.dim * 100) + '%';
				applyDraftPreview();
			};
		}

		if (cancelBtn) {
			cancelBtn.onclick = () => {
				exitPreviewAndRestore();
				renderList();
			};
		}

		if (saveBtn) {
			saveBtn.onclick = async () => {
				const v = refreshValidation();
				if (!v.valid || busy) return;
				busy = true;
				saveBtn.disabled = true;
				if (saveErrEl) saveErrEl.textContent = '';
				const isPair = draft.mode === 'pair';
				const payload = {
					name: draft.name.trim(),
					schemaVersion: isPair ? 2 : 1,
					mode: isPair ? 'pair' : 'single',
					tokens: Object.fromEntries(SEMANTIC_KEYS.map(k => [k, String(draft.tokens[k]).trim()])),
					background: (draft.background && draft.background.assetId)
						? {
							assetId: draft.background.assetId,
							fit: VALID_FITS.includes(draft.background.fit) ? draft.background.fit : 'cover',
							dim: clampDim(draft.background.dim),
						}
						: null,
				};
				if (isPair) {
					payload.activeVariant = draft.editingVariant === 'light' ? 'light' : 'dark';
					payload.lightTokens = Object.fromEntries(SEMANTIC_KEYS.map(k => [k, String(draft.lightTokens[k]).trim()]));
				}
				try {
					const savedRes = editingId
						? await SG.api.updateThemeProfile(editingId, payload)
						: await SG.api.createThemeProfile(payload);
					if (!isAlive()) return;
					const saved = savedRes && savedRes.profile;
					if (!saved || !saved.id) throw new Error(t('common.unknownError'));

					const idx = profiles.findIndex(p => p.id === saved.id);
					if (idx >= 0) profiles[idx] = saved;
					else profiles.push(saved);
					cachedProfiles = profiles.slice();
					missingBgIds.delete(saved.id);
					cachedMissingBgIds.delete(saved.id);

					const applied = await SG.api.applyThemeProfile(saved.id);
					if (!isAlive()) return;
					previewing = false;
					previewSnapshot = null;
					applyResponseToDom(applied, saved);
					selectedId = activeTheme.selectedId;
					D.toast(t('theme.savedAndApplied', { name: saved.name }));
					D.onThemeChanged({ selectedId, profiles });
					editingId = null;
					draft = null;
					renderList();
				} catch (e) {
					if (!isAlive()) return;
					const msg = mapThemeError(e);
					if (editingId && ((e && e.status === 404) || (e && e.payload && e.payload.error === 'not_found'))) {
						D.toast(t('theme.errEditDeleted'));
						exitPreviewAndRestore();
						await loadProfiles();
					} else {
						if (saveErrEl) saveErrEl.textContent = msg;
						D.toast(t('theme.saveFailed') + msg);
					}
				} finally {
					busy = false;
					if (isAlive()) {
						if (mode === 'editor') refreshValidation();
						else syncToolbar();
					} else if (saveBtn && saveBtn.isConnected !== false) {
						saveBtn.disabled = false;
					}
				}
			};
		}
	};

	const loadProfiles = () => {
		const myLoadSeq = ++loadSeq;
		loadingProfiles = true;
		syncToolbar();
		const body = host.querySelector('#themeStudioBody');
		if (body && mode === 'list') {
			body.innerHTML = '<div class="theme-loading">' + esc(t('common.loading')) + '</div>';
		}
		const run = (async () => {
			try {
				const res = await SG.api.getThemeProfiles();
				if (myLoadSeq !== loadSeq || !isAlive()) return;
				profiles = Array.isArray(res && res.profiles) ? res.profiles : [];
				cachedProfiles = profiles.slice();
				selectedId = (res && res.selectedId) || '';
				const corruptCount = Number(res && res.ignoredCorruptCount) || 0;
				if (corruptCount > 0 && !corruptNotified) {
					corruptNotified = true;
					D.toast(t('theme.corruptIgnored', { n: String(corruptCount) }));
				}
				loadingProfiles = false;
				listLoaded = true;
				if (mode === 'editor') {
					syncToolbar();
					return;
				}
				if (pendingEditorOpen) {
					syncToolbar();
					return;
				}
				if (previewing) exitPreviewAndRestore();
				renderList();
			} catch (e) {
				if (myLoadSeq !== loadSeq || !isAlive()) return;
				loadingProfiles = false;
				listLoaded = false;
				pendingEditorOpen = null;
				syncToolbar();
				if (body && mode === 'list') {
					body.innerHTML = '<div class="theme-empty-cta is-error" data-theme-error="true"><b>' + esc(t('common.loadFailed') + mapThemeError(e)) + '</b>' +
						'<p>' + esc(t('theme.loadFailedDesc')) + '</p>' +
						'<button class="modal-btn primary" id="themeBtnReload" type="button">' + esc(t('dl.retry')) + '</button></div>';
					const reload = body.querySelector('#themeBtnReload');
					if (reload) reload.onclick = () => void loadProfiles();
				}
			} finally {
				if (myLoadSeq === loadSeq && activeLoadPromise === run) {
					activeLoadPromise = null;
				}
			}
		})();
		activeLoadPromise = run;
		return run;
	};

	const closeBtn = host.querySelector('#themeStudioClose');
	if (closeBtn) closeBtn.onclick = () => {
		dispose();
		delete host.dataset.themeStudio;
		D.closeModal();
	};
	const createBtn = host.querySelector('#themeBtnCreate');
	if (createBtn) createBtn.onclick = () => {
		if (createBtn.disabled) return;
		setPkgError('');
		void enterEditor(null, false);
	};
	const importPkgBtn = host.querySelector('#themeBtnImportPkg');
	const pkgInput = host.querySelector('#themePkgFileInput');
	if (importPkgBtn && pkgInput) {
		importPkgBtn.onclick = () => {
			if (importPkgBtn.disabled) return;
			if (typeof pkgInput.click === 'function') pkgInput.click();
		};
		pkgInput.onchange = () => {
			const file = pkgInput.files && pkgInput.files[0];
			void doImportPackage(file || null);
		};
	}
	const resetBtn = host.querySelector('#themeBtnResetDefault');
	if (resetBtn) resetBtn.onclick = () => {
		if (resetBtn.disabled) return;
		void doApply('');
	};

	syncToolbar();
	void loadProfiles();
	return {
		host,
		dispose,
		reload: loadProfiles,
		enterEditor,
		getState: () => ({
			mode,
			loadingProfiles,
			listLoaded,
			busy,
			enteringEditor,
			hasPendingOpen: !!pendingEditorOpen,
		}),
	};
}

function getActiveSummary() {
	const id = activeTheme.selectedId || '';
	if (!id) return { id: '', name: t('theme.builtinName'), isDefault: true, backgroundMissing: false };
	const hit = cachedProfiles.find(p => p.id === id);
	return {
		id,
		name: (hit && hit.name) || id,
		isDefault: false,
		backgroundMissing: !!activeTheme.backgroundMissing,
	};
}

SG.themeStudio = {
	open,
	restoreOnBoot,
	reapplyActive,
	getActiveSummary,
	applyResponseToDom,
	__wire: wire,
	core: {
		OVERRIDE_STYLE_ID,
		MAX_IMAGE_BYTES,
		MAX_PGTHEME_BYTES,
		PGTHEME_FORMAT,
		MAX_NAME_CHARS,
		HEX_COLOR_RE,
		SEMANTIC_KEYS,
		DEFAULT_SEMANTIC_TOKENS,
		DEFAULT_LIGHT_SEMANTIC_TOKENS,
	ALLOWED_CSS_TOKENS,
	CANONICAL_DARK_TOKENS,
	CANONICAL_LIGHT_TOKENS,
	parseHexRgb,
		contrastRatio,
		pickAccessibleInk,
		derivePreviewTokens,
		isSafeThemeBackgroundUrl,
		isSafeCssTokenValue,
		buildOverrideCss,
		buildAssetUrl,
		injectOverride,
		captureSnapshot,
		restoreSnapshot,
		validateProfileDraft,
		validateImageFile,
		serializePgTheme,
		validatePgThemeFile,
		parseAndValidatePgTheme,
		mapThemeError,
		renderProfileListHtml,
		renderEditorHtml,
	},
};

if (typeof module === 'object' && module.exports) module.exports = SG.themeStudio.core;
})(typeof window !== 'undefined' ? window : globalThis);
