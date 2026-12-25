const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const theme = require('../v2/v2-system-theme.js');

const EXTREME_ACCENTS = [
	'#0078D4', // Windows 经典蓝
	'#2F9E78', // 松光绿
	'#6E56CF', // 石墨紫
	'#D13438', // 绯红
	'#FFE033', // 极亮明黄（测试浅色与暗色下 AA 校正）
	'#1A1D24', // 极暗炭黑（测试暗色按钮下 AA 校正）
	'#FF85C0', // 浅粉
	'#00C7B7', // 高亮青
];

test('v2-system-theme: 任意 Windows 主题色在深浅双模式下均满足 WCAG AA (>= 4.5:1)', () => {
	for (const variant of ['dark', 'light']) {
		for (const hex of EXTREME_ACCENTS) {
			const res = theme.deriveAccentTokens(hex, variant);
			assert.equal(res.variant, variant);
			assert.ok(
				res.metrics.buttonContrast >= 4.5,
				`${variant} ${hex} 主按钮对比度不足: ${res.metrics.buttonContrast}`
			);
			assert.ok(
				res.metrics.hoverContrast >= 4.5,
				`${variant} ${hex} Hover 按钮对比度不足: ${res.metrics.hoverContrast}`
			);
			assert.ok(
				res.metrics.textOnCanvasContrast >= 4.5,
				`${variant} ${hex} 画布强调文字对比度不足: ${res.metrics.textOnCanvasContrast}`
			);
			assert.ok(
				res.metrics.textOnSurfaceContrast >= 4.5,
				`${variant} ${hex} 表面强调文字对比度不足: ${res.metrics.textOnSurfaceContrast}`
			);
		}
	}
});

test('v2-system-theme: 非法色值自动回退到 DEFAULT_ACCENT', () => {
	assert.equal(theme.normalizeHex('not-a-hex'), null);
	assert.equal(theme.normalizeHex('#123'), null);
	assert.equal(theme.normalizeHex('0078d4'), '#0078D4');
	assert.equal(theme.normalizeHex('#0078d4ff'), '#0078D4');
	const res = theme.deriveAccentTokens('invalid', 'dark');
	assert.equal(res.rawAccent, theme.DEFAULT_ACCENT);
});

test('v2-css: 四份 v2 样式表零 backdrop-filter、:root 块外零字面色值、零无限循环动画', () => {
	const files = [
		'ui/v2/v2-tokens.css',
		'ui/v2/v2-shell.css',
		'ui/v2/v2-components.css',
		'ui/v2/v2-views.css',
	];
	let totalBytes = 0;
	for (const rel of files) {
		const abs = path.resolve(__dirname, '..', '..', rel);
		const text = fs.readFileSync(abs, 'utf8');
		totalBytes += Buffer.byteLength(text, 'utf8');
		assert.equal(/backdrop-filter\s*:/i.test(text), false, `${rel} 不应包含 backdrop-filter`);
		assert.equal(/infinite\b/i.test(text), false, `${rel} 不应包含常驻无限动画`);

		// 检查非 :root 块是否出现裸 #hex
		let depth = 0;
		let inRoot = false;
		text.split('\n').forEach((line, idx) => {
			if (!inRoot && /:root\b[^{]*\{/.test(line)) { inRoot = true; depth = 0; }
			if (inRoot) {
				depth += (line.match(/\{/g) || []).length - (line.match(/\}/g) || []).length;
				if (depth <= 0 && /\}/.test(line)) inRoot = false;
				return;
			}
			const clean = line.replace(/\/\*.*?\*\//g, '');
			assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(clean), false, `${rel}:${idx + 1} 选择器外出现字面色值: ${line.trim()}`);
		});
	}
	// 预算随阶段升级：docs/design/v2-2026-12/07-texture-refinement.md §7 TR-8 规定
	// Phase 1 ≤ 60 KB（Phase 2 ≤ 75 KB）。Phase 2 新增六个视图后按规范推进到 75 KB；
	// 其余断言（零 backdrop-filter / :root 外零裸色值 / 零无限循环动画）一字未动。
	// t32 契约变更记录：上限仍 75KB(76,800)；等价瘦身后 72,586 B（余 4,214），不单边改预算数字。
	assert.ok(totalBytes <= 75 * 1024, `Phase 2 v2 CSS 总量应 ≤ 75 KB，实际 ${totalBytes} B`);
});


test('W3-4-FOCUS-CONTRAST: 任意主题色派生焦点环为实色且对深浅主要表面 >=3:1（WCAG 1.4.11 非文本）', () => {
	const lum = (hex) => { const h = hex.replace('#', ''); const c = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
	const ratio = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
	const surfaces = { dark: ['#0B0C0E', '#121417', '#171A1F'], light: ['#ECEEF1', '#FFFFFF', '#F7F8FA'] };
	for (const variant of ['dark', 'light']) {
		for (const hex of EXTREME_ACCENTS) {
			const res = theme.deriveAccentTokens(hex, variant);
			const ring = res.tokens['--v2-focus-ring'];
			assert.match(ring, /^#[0-9A-Fa-f]{6}$/, `${variant} ${hex} 焦点环应为实色: ${ring}`);
			assert.equal(ring, res.tokens['--v2-accent-text'], '焦点环应与校准后的强调文字色一致');
			for (const bg of surfaces[variant]) {
				const r = ratio(ring, bg);
				assert.ok(r >= 3.0, `${variant} ${hex} 焦点环 ${ring} 在 ${bg} 对比度 ${r.toFixed(2)} < 3.0`);
			}
		}
	}
});
