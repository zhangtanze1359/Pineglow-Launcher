/* ================================================================
   松光启动器 · T-61 主题工作室（Theme Studio v1.2）
   ================================================================
 * 严格按 docs/design/theme-studio-v1.2.md §1/§3/§4/§5/§6.2/§9 实现：
 *   - 单例运行时覆盖层 `<style id="pg-theme-override">`，仅注入白名单 token，
 *     绝不修改 CSS 文件、绝不叠加多份样式表；
 *   - 8 个语义色拾色器 + 本地背景图导入（png/jpg/webp ≤10 MiB）+ 实时预览；
 *     预览不落盘，取消/关闭抽屉逐字还原进入前的快照；
 *   - 冷启恢复：首屏渲染前按服务端 selectedId 注入同一 profile；
 *   - 损坏回退与背景缺失态：一次提示 + 纯色回退 + 重新导入入口。
 */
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

/* 白名单：仅允许覆盖 4 层 CSS 实际消费的语义与派生 token，以及主题背景变量。
 * 任何不在白名单内的 key 都会被丢弃，防止任意 CSS 变量注入。 */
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
	onThemeChanged: NOOP,
	readFileBase64: null,
	readFileText: null,
	downloadBlob: null,
});
let D = DEFAULT_DEPS;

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

/* ==================== 颜色解析、派生与对比度 ==================== */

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

/** WCAG 近似对比度（§7.3 提示不阻断）。 */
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

/** 选择在指定主色上 WCAG 对比度更高的前景色（浅主色如 #B07CFF 自动取深色 ink，保证对比度 ≥ 4.5）。 */
function pickAccessibleInk(accentHex) {
	if (!HEX_COLOR_RE.test(accentHex)) return INK_DARK;
	const darkCr = contrastRatio(accentHex, INK_DARK);
	const lightCr = contrastRatio(accentHex, INK_LIGHT);
	return darkCr >= lightCr ? INK_DARK : INK_LIGHT;
}

/** 根据 8 个语义色派生预览用的白名单 token 映射（仅用于编辑器实时预览与 mock）。 */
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
		'--surface-ink': mixHex(bg, '#000000', 0.28),
		'--input': isLightTheme ? mixHex(bg, text, 0.03) : mixHex(bg, surface, 0.35),
		'--input2': mixHex(bg, '#000000', 0.18),
		'--log': mixHex(bg, '#000000', 0.24),
		'--overlay': mixHex(bg, surface, 0.85),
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
		'--border': border,
		'--border-hover': mixHex(border, '#ffffff', 0.14),
		'--border-ink': border,
		'--hairline': border,
		'--line': border,
		'--hair': border,
		'--hair2': hair2,
		'--hair-2': hair2,
		'--hair-soft': hexAlpha(border, 0.05),
		'--border-strong': mixHex(border, '#ffffff', 0.26),
		'--fg': text,
		'--text': text,
		'--fg-2': mixHex(text, muted, 0.35),
		'--ink2': mixHex(text, muted, 0.35),
		'--muted': muted,
		'--meta': muted,
		'--subtle': muted,
		'--placeholder': mixHex(muted, bg, 0.35),
		'--log-dim': mixHex(muted, bg, 0.30),
		'--dot-idle': mixHex(muted, bg, 0.40),
		'--accent': accent,
		'--accent-hover': mixHex(accent, '#ffffff', 0.18),
		'--accent-bright': mixHex(accent, '#ffffff', 0.34),
		'--accent-t': mixHex(accent, '#ffffff', 0.22),
		'--accent-text': mixHex(accent, '#ffffff', 0.18),
		'--accent-deep': mixHex(accent, '#000000', 0.36),
		'--accent-deep2': mixHex(accent, '#000000', 0.56),
		'--accent-tint': hexAlpha(accent, 0.14),
		'--accent-dim': hexAlpha(accent, 0.12),
		'--accent-border': hexAlpha(accent, 0.32),
		'--accent-border-strong': hexAlpha(accent, 0.56),
		'--accent-ring': hexAlpha(accent, 0.18),
		'--focus-ring': hexAlpha(accent, 0.20),
		'--surface-active': hexAlpha(accent, 0.11),
		'--green': accent,
		'--green-dark': mixHex(accent, '#000000', 0.36),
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

/* ==================== 安全校验与唯一覆盖层注入 ==================== */

const SAFE_LOCAL_ASSET_PATH_RE = /^\/api\/theme\/assets\/ta-[a-zA-Z0-9_-]+(?:\?token=[a-zA-Z0-9_-]+)?$/;
const SAFE_LOOPBACK_ASSET_URL_RE = /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?\/api\/theme\/assets\/ta-[a-zA-Z0-9_-]+(?:\?token=[a-zA-Z0-9_-]+)?$/;
const SAFE_MOCK_DATA_URI_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

/** 背景 URL 安全校验：生产仅允许本地 API loopback / 相对 /api/theme/assets/ta-*（§5）。 */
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

/** 构造覆盖层 CSS 文本：仅白名单 token 且值已通过安全校验（§3.1 / §5）。 */
function buildOverrideCss(tokenMap, background) {
	const lines = [];
	const seen = new Set();
	// T-80：主按钮前景 ink 对比度兜底（后端若按旧 0.35 亮度阈值返回浅色白字导致对比度 < 4.5，前端自动矫正为高对比 ink）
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

/** 单例注入 `<style id="pg-theme-override">`：重复调用只替换不叠加，空串移除。 */
function injectOverride(cssText, hasBg, doc, variant) {
	const targetDoc = doc || (typeof document !== 'undefined' ? document : null);
	if (!targetDoc) return null;
	const existing = getOverrideStyleNodes(targetDoc);
	// 清理任何异常重复的覆盖节点，保证文档内至多存在 1 份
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

/* ==================== 运行态主题状态与冷启恢复 ==================== */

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

/** 视图重渲染后补回覆盖层（§3.1-4）：预览中不干扰预览，非预览时确保唯一覆盖层仍在。 */
function reapplyActive() {
	if (previewing) return;
	if (!activeTheme.selectedId || !activeTheme.cssText) return;
	const nodes = getOverrideStyleNodes();
	if (nodes.length !== 1 || nodes[0].textContent !== activeTheme.cssText) {
		injectOverride(activeTheme.cssText, activeTheme.hasBg, null, activeTheme.variant);
	}
}

/** 冷启恢复（§3.3 / §6.2-6）：在首屏视图渲染前按服务端选中项注入覆盖层。 */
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
		// 后端未就绪或离线时不阻断启动，保持内置默认外观。
		return activeTheme;
	}
}

/* ==================== 校验与错误映射 ==================== */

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

/** T-89：序列化 .pgtheme 导出包（纯 JSON，无敏感路径或本地 token）。 */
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

/** T-89：校验待导入的 .pgtheme 文件元信息（扩展名 + 大小上限）。 */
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

/** T-89：严格校验 .pgtheme JSON 内容（不可信输入零放行）。 */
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

/* ==================== 渲染纯函数 ==================== */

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

/* ==================== 主题工作室抽屉交互 ==================== */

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
		// T-63 F2：列表首次加载完成前禁用「新建主题 / 导入主题包 / 恢复默认」，杜绝抢跑进入编辑器后被晚到的列表覆盖。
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
			// §4/§6.2-4：apply 失败保持原主题，绝不破坏当前覆盖层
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
					// 若后端尚未实装 /export（404），降级为前端本地序列化下载，确保 UI 先行可用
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
					// 若后端尚未实装 /import（404），降级走既有 createThemeProfile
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
		if (!D.confirm(t('theme.deleteConfirm', { name: target.name }))) return;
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

	// T-81：enterEditor 前强制 await 列表就绪（排队 pendingEditorOpen）+ 防重入守卫，杜绝 0ms 快点被晚到列表覆盖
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
			// 取消选择：无副作用（§4 / §6.2-5）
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
						// 保存失败保留编辑态可重试（§4）
						if (saveErrEl) saveErrEl.textContent = msg;
						D.toast(t('theme.saveFailed') + msg);
					}
				} finally {
					// T-63 F1：无论正常完成、超时中止还是其他错误，必须复位 busy 并刷新当前模式按钮状态
					// （编辑态刷保存按钮，回到列表态必须 syncToolbar 恢复「新建主题 / 恢复默认」可用）。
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
				// T-81：若已处于编辑态或存在排队中的 pendingEditorOpen，列表到达后绝不反向覆盖编辑器
				if (mode === 'editor') {
					syncToolbar();
					return;
				}
				if (pendingEditorOpen) {
					syncToolbar();
					return;
				}
				// T-63 F2 防御收口：列表到达渲染前若存在任何未退出预览覆盖，立即还原快照清除残留。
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
