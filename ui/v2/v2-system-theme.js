(function (root, factory) {
	const api = factory();
	if (typeof module === 'object' && module.exports) {
		module.exports = api;
	}
	if (root) {
		root.PGSystemTheme = api;
	}
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null), function () {
	'use strict';

	const DEFAULT_ACCENT = '#2F9E78';
	const HEX_RE = /^#?([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/;

	const SURFACES = Object.freeze({
		dark: Object.freeze({
			frame: '#0B0C0E',
			canvas: '#121417',
			surface: '#171A1F',
			surface2: '#1E2229',
			surface3: '#262B34',
		}),
		light: Object.freeze({
			frame: '#ECEEF1',
			canvas: '#FFFFFF',
			surface: '#F7F8FA',
			surface2: '#EFF1F4',
			surface3: '#E4E7EC',
		}),
	});

	function normalizeHex(input) {
		if (typeof input !== 'string') return null;
		const m = HEX_RE.exec(input.trim());
		if (!m) return null;
		return '#' + m[1].toUpperCase();
	}

	function hexToRgb(hex) {
		const clean = normalizeHex(hex) || DEFAULT_ACCENT;
		return {
			r: parseInt(clean.slice(1, 3), 16),
			g: parseInt(clean.slice(3, 5), 16),
			b: parseInt(clean.slice(5, 7), 16),
		};
	}

	function rgbToHex(r, g, b) {
		const clamp = v => Math.max(0, Math.min(255, Math.round(v)));
		return '#' + [clamp(r), clamp(g), clamp(b)].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
	}

	function rgbToHsl(r, g, b) {
		const rn = r / 255;
		const gn = g / 255;
		const bn = b / 255;
		const max = Math.max(rn, gn, bn);
		const min = Math.min(rn, gn, bn);
		const d = max - min;
		let h = 0;
		const l = (max + min) / 2;
		const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
		if (d !== 0) {
			if (max === rn) h = ((gn - bn) / d) % 6;
			else if (max === gn) h = (bn - rn) / d + 2;
			else h = (rn - gn) / d + 4;
			h *= 60;
			if (h < 0) h += 360;
		}
		return { h, s, l };
	}

	function hslToRgb(h, s, l) {
		const c = (1 - Math.abs(2 * l - 1)) * s;
		const hp = ((h % 360) + 360) % 360 / 60;
		const x = c * (1 - Math.abs((hp % 2) - 1));
		let r1 = 0, g1 = 0, b1 = 0;
		if (hp < 1) { r1 = c; g1 = x; }
		else if (hp < 2) { r1 = x; g1 = c; }
		else if (hp < 3) { g1 = c; b1 = x; }
		else if (hp < 4) { g1 = x; b1 = c; }
		else if (hp < 5) { r1 = x; b1 = c; }
		else { r1 = c; b1 = x; }
		const m = l - c / 2;
		return {
			r: Math.round((r1 + m) * 255),
			g: Math.round((g1 + m) * 255),
			b: Math.round((b1 + m) * 255),
		};
	}

	function relativeLuminance(rgb) {
		const chan = v => {
			const c = v / 255;
			return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
		};
		return 0.2126 * chan(rgb.r) + 0.7152 * chan(rgb.g) + 0.0722 * chan(rgb.b);
	}

	function contrastRatio(hexA, hexB) {
		const la = relativeLuminance(hexToRgb(hexA));
		const lb = relativeLuminance(hexToRgb(hexB));
		const hi = Math.max(la, lb);
		const lo = Math.min(la, lb);
		return (hi + 0.05) / (lo + 0.05);
	}

	/**
	 * 调整颜色亮度使其相对目标背景满足 WCAG 最小对比度。
	 * direction: +1 变亮（用于深色底），-1 变暗（用于浅色底）
	 */
	function ensureContrastAgainst(hex, bgHex, minRatio, direction) {
		const baseRgb = hexToRgb(hex);
		if (contrastRatio(hex, bgHex) >= minRatio) {
			return normalizeHex(hex) || DEFAULT_ACCENT;
		}
		const hsl = rgbToHsl(baseRgb.r, baseRgb.g, baseRgb.b);
		let bestHex = normalizeHex(hex) || DEFAULT_ACCENT;
		let bestRatio = contrastRatio(bestHex, bgHex);
		for (let i = 1; i <= 40; i++) {
			const nextL = Math.max(0.05, Math.min(0.95, hsl.l + direction * i * 0.02));
			// 极端亮度时微收饱和度，避免荧光溢出
			const nextS = hsl.s > 0.08 ? Math.min(hsl.s, nextL > 0.78 ? 0.78 : hsl.s) : hsl.s;
			const rgb = hslToRgb(hsl.h, nextS, nextL);
			const candidate = rgbToHex(rgb.r, rgb.g, rgb.b);
			const ratio = contrastRatio(candidate, bgHex);
			if (ratio > bestRatio) {
				bestRatio = ratio;
				bestHex = candidate;
			}
			if (ratio >= minRatio) {
				return candidate;
			}
		}
		return bestHex;
	}

	/**
	 * 为按钮填充色挑选对比度更高的前景色（纯白或深炭），若均不足 4.5:1 则微调按钮填充亮度。
	 */
	function calibrateButtonFill(accentHex, variant) {
		const white = '#FFFFFF';
		const darkInk = '#0B0D10';
		let fill = normalizeHex(accentHex) || DEFAULT_ACCENT;
		const hsl = rgbToHsl(hexToRgb(fill).r, hexToRgb(fill).g, hexToRgb(fill).b);

		// 若用户系统色在暗色下过暗或在亮色下过亮，先拉回可辨识的主按钮区间
		let targetL = hsl.l;
		if (variant === 'dark' && targetL < 0.34) targetL = 0.42;
		if (variant === 'light' && targetL > 0.64) targetL = 0.46;
		const initRgb = hslToRgb(hsl.h, hsl.s, targetL);
		fill = rgbToHex(initRgb.r, initRgb.g, initRgb.b);

		const cw = contrastRatio(fill, white);
		const cd = contrastRatio(fill, darkInk);
		let fg = cw >= cd ? white : darkInk;
		const dir = fg === white ? -1 : 1;

		if (Math.max(cw, cd) < 4.5) {
			fill = ensureContrastAgainst(fill, fg, 4.6, dir);
		}

		// 派生 hover 态，仍保持前景对比 ≥ 4.5
		const fHsl = rgbToHsl(hexToRgb(fill).r, hexToRgb(fill).g, hexToRgb(fill).b);
		const hoverStep = variant === 'dark' ? (fg === white ? 0.05 : 0.06) : -0.05;
		let hoverRgb = hslToRgb(fHsl.h, fHsl.s, Math.max(0.12, Math.min(0.88, fHsl.l + hoverStep)));
		let hover = rgbToHex(hoverRgb.r, hoverRgb.g, hoverRgb.b);
		if (contrastRatio(hover, fg) < 4.5) {
			hover = ensureContrastAgainst(hover, fg, 4.5, dir);
		}

		// 派生 active 按压态（07 §5.2：dark -0.05 / light -0.08），保持前景对比 ≥ 4.5
		const activeStep = variant === 'dark' ? (fg === white ? -0.05 : -0.06) : -0.08;
		let activeRgb = hslToRgb(fHsl.h, fHsl.s, Math.max(0.10, Math.min(0.84, fHsl.l + activeStep)));
		let active = rgbToHex(activeRgb.r, activeRgb.g, activeRgb.b);
		if (contrastRatio(active, fg) < 4.5) {
			active = ensureContrastAgainst(active, fg, 4.5, dir);
		}

		return { fill, hover, active, fg };
	}

	function deriveAccentTokens(accentInput, variantInput) {
		const variant = variantInput === 'light' ? 'light' : 'dark';
		const rawAccent = normalizeHex(accentInput) || DEFAULT_ACCENT;
		const surf = SURFACES[variant];

		const button = calibrateButtonFill(rawAccent, variant);
		const textDir = variant === 'dark' ? 1 : -1;
		let accentText = ensureContrastAgainst(rawAccent, surf.canvas, 4.6, textDir);
		accentText = ensureContrastAgainst(accentText, surf.surface, 4.55, textDir);

		const rgb = hexToRgb(button.fill);
		const softAlpha = variant === 'dark' ? 0.14 : 0.10;
		const softHoverAlpha = variant === 'dark' ? 0.20 : 0.15;
		const borderAlpha = variant === 'dark' ? 0.36 : 0.30;
		const ringAlpha = variant === 'dark' ? 0.48 : 0.36;

		return {
			variant,
			rawAccent,
			tokens: {
				'--v2-accent': button.fill,
				'--v2-accent-hover': button.hover,
				'--v2-accent-active': button.active,
				'--v2-accent-fg': button.fg,
				'--v2-accent-text': accentText,
				'--v2-accent-soft': `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${softAlpha})`,
				'--v2-accent-soft-hover': `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${softHoverAlpha})`,
				'--v2-accent-border': `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${borderAlpha})`,
				'--v2-focus-ring': `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${ringAlpha})`,
			},
			metrics: {
				buttonContrast: Number(contrastRatio(button.fill, button.fg).toFixed(2)),
				hoverContrast: Number(contrastRatio(button.hover, button.fg).toFixed(2)),
				activeContrast: Number(contrastRatio(button.active, button.fg).toFixed(2)),
				textOnCanvasContrast: Number(contrastRatio(accentText, surf.canvas).toFixed(2)),
				textOnSurfaceContrast: Number(contrastRatio(accentText, surf.surface).toFixed(2)),
			},
		};
	}

	function applyToDocument(doc, info) {
		if (!doc || !doc.documentElement) return null;
		const variant = info && info.variant === 'light' ? 'light' : 'dark';
		const accent = (info && info.accent) || DEFAULT_ACCENT;
		const derived = deriveAccentTokens(accent, variant);
		const el = doc.documentElement;
		el.dataset.theme = derived.variant;
		el.dataset.accentSource = (info && info.source) || 'fallback';
		el.dataset.systemAccent = derived.rawAccent;
		Object.entries(derived.tokens).forEach(([k, v]) => {
			el.style.setProperty(k, v);
		});
		return derived;
	}

	function detectBrowserFallback() {
		let variant = 'dark';
		if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
			variant = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
		}
		return { variant, accent: DEFAULT_ACCENT, source: 'browser-fallback' };
	}

	return {
		DEFAULT_ACCENT,
		SURFACES,
		normalizeHex,
		contrastRatio,
		deriveAccentTokens,
		applyToDocument,
		detectBrowserFallback,
	};
});
