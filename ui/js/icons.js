/* ============================================================================
   松光启动器 · 本地 Lucide UI 图标子集（T-71 / T-67 §4）
   ----------------------------------------------------------------------------
   - 单一权威图标源：仅收录本项目实际使用的 Lucide UI 图标子集（零 CDN、零外联、
     随 EmbeddedResource 离线打入单文件 EXE）。
   - 领域插画（skin-visuals.js 像素 Steve、settings.js mock 披风、pine-forest*.svg）
     不属于 UI 图标，保留在各自模块。
   - 严禁混用第二套图标库（Heroicons / Phosphor / FontAwesome / Iconify 等）。
   - License: Lucide Icons are licensed under the ISC License
     (https://lucide.dev/license, Copyright (c) Lucide Contributors).
   ============================================================================ */
(function (root) {
	'use strict';
	if (!root) return;
	const SG = root.SG || (root.SG = {});

	const PATHS = Object.freeze({
		// 窗口控制 & 壳层导航
		minus: '<path d="M5 12h14"/>',
		square: '<rect width="18" height="18" x="3" y="3" rx="2"/>',
		x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
		search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
		'layout-grid': '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
		compass: '<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
		clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
		gem: '<path d="M6 3h12l4 6-10 13L2 9Z"/><path d="M11 3 8 9l4 13 4-13-3-6"/><path d="M2 9h20"/>',
		newspaper: '<path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-4 0v-3h4"/><path d="M18 14h-8"/><path d="M15 18h-5"/><path d="M10 6h8v4h-8V6Z"/>',
		download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
		settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
		'panel-left': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',

		// 核心业务与操作图标
		play: '<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/>',
		box: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
		layers: '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
		globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
		server: '<rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>',
		folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
		'trash-2': '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>',
		user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
		ellipsis: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
		plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
		'chevron-right': '<path d="m9 18 6-6-6-6"/>',
		'git-fork': '<circle cx="12" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/><path d="M18 9v2c0 .6-.4 1-1 1H7c-.6 0-1-.4-1-1V9"/><path d="M12 12v3"/>',
		upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>',
		'app-window': '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M10 4v4"/><path d="M2 8h20"/><path d="M6 4v4"/>',
		// T-77 灵动岛状态图标（Lucide ISC）
		'alert-circle': '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
		bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
		'arrow-up-circle': '<circle cx="12" cy="12" r="10"/><path d="m16 12-4-4-4 4"/><path d="M12 16V8"/>',
		archive: '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
		pause: '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>',
		'file-text': '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
		image: '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
	});

	/* 兼容历史业务调用名 → Lucide 规范名 */
	const ALIASES = Object.freeze({
		cube: 'box',
		world: 'globe',
		trash: 'trash-2',
		close: 'x',
	});

	function resolveKey(name) {
		const raw = String(name || '').trim();
		const mapped = Object.prototype.hasOwnProperty.call(ALIASES, raw) ? ALIASES[raw] : raw;
		return Object.prototype.hasOwnProperty.call(PATHS, mapped) ? mapped : 'box';
	}

	function has(name) {
		const raw = String(name || '').trim();
		const mapped = Object.prototype.hasOwnProperty.call(ALIASES, raw) ? ALIASES[raw] : raw;
		return Object.prototype.hasOwnProperty.call(PATHS, mapped);
	}

	/** 渲染单个 Lucide SVG 图标（未知名称安全回退至 box/cube，永不输出空 SVG）。 */
	function svg(name, opts) {
		const key = resolveKey(name);
		const o = opts && typeof opts === 'object' ? opts : null;
		const cls = o && o.className ? ` class="${String(o.className).replace(/"/g, '&quot;')}"` : '';
		const sw = o && Number.isFinite(Number(o.strokeWidth)) ? Number(o.strokeWidth) : 1.6;
		const sizeAttr = o && Number.isFinite(Number(o.size)) ? ` width="${Number(o.size)}" height="${Number(o.size)}"` : '';
		return `<svg viewBox="0 0 24 24"${sizeAttr}${cls} fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[key]}</svg>`;
	}

	SG.icons = { PATHS, ALIASES, svg, has, resolveKey };

	/* T-11: shared UI state / skeleton markup helpers (SG.ui). */
	const escUi = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
	const ui = SG.ui || (SG.ui = {});
	ui.esc = escUi;
	ui.state = function (opts) {
		const o = opts && typeof opts === 'object' ? opts : {};
		const kind = o.kind === 'loading' || o.kind === 'error' ? o.kind : 'empty';
		const cls = ['pg-state', 'pg-state--' + kind, o.className || ''].filter(Boolean).join(' ');
		const iconName = o.icon || (kind === 'error' ? 'alert-circle' : kind === 'loading' ? 'clock' : 'archive');
		const ico = o.noIcon ? '' : `<span class="pg-state-ico state-icon${kind === 'error' ? ' state-icon--danger' : ''}" aria-hidden="true">${svg(iconName, { size: 20 })}</span>`;
		const role = kind === 'error' ? ' role="alert"' : kind === 'loading' ? ' role="status" aria-busy="true"' : '';
		const attrs = o.attrs ? ' ' + String(o.attrs) : '';
		const title = o.title != null ? `<div class="pg-state-title state-title">${escUi(o.title)}</div>` : '';
		const desc = o.desc != null ? `<p class="pg-state-desc state-desc">${escUi(o.desc)}</p>` : '';
		const actions = o.actions ? `<div class="pg-state-actions state-actions">${o.actions}</div>` : '';
		return `<div class="${cls}" data-state="${kind}"${role}${attrs}>${ico}<div class="pg-state-body state-main">${title}${desc}${actions}</div></div>`;
	};
	ui.skeleton = function (opts) {
		const o = opts && typeof opts === 'object' ? opts : {};
		const n = Math.max(1, Math.min(12, Number(o.lines) || 3));
		let cards = '';
		for (let i = 0; i < n; i++) cards += '<div class="news-skeleton-card pg-skeleton-card"></div>';
		const label = o.label ? `<span class="visually-hidden">${escUi(o.label)}</span>` : '';
		return `<div class="news-skeleton pg-skeleton" data-state="loading" role="status" aria-busy="true"${o.attrs ? ' ' + String(o.attrs) : ''}>${label}${cards}</div>`;
	};

	if (typeof module === 'object' && module.exports) {
		module.exports = SG.icons;
	}
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null));
