/* ==========================================================================
   Pineglow v2 Workspace Tabs — 页签共享渲染模板（拆分计划第一步）
   目的：把「三态骨架」与「列表行」从 v2-shell.js 单体里抽出来，成为无状态、
   无 DOM 依赖的字符串模板；v2-shell.js 只传已转义的值与事件属性。
   拆分路线与行数预算见 docs/design/v2-2026-12/09-shell-split-plan.md。
   ========================================================================== */
(function (root, factory) {
	const api = factory();
	if (typeof module === 'object' && module.exports) {
		module.exports = api;
	}
	if (root) {
		root.PGV2TabsCommon = api;
	}
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null), function () {
	'use strict';

	// 由 v2-shell.js 注入：esc / icoLg / core（三态判定与格式化）。未注入时给出最小兜底，
	// 但生产页必须在 init 时 configure，测试可直接传入桩函数断言结构。
	const helpers = {
		esc: s => String(s == null ? '' : s)
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;'),
		icoLg: () => '',
		core: null,
	};

	function configure(next) {
		Object.assign(helpers, next || {});
	}

	function tabState(input) {
		const s = input || {};
		if (helpers.core && typeof helpers.core.tabState === 'function') return helpers.core.tabState(s);
		if (s.loading) return 'loading';
		if (s.error) return 'error';
		return Number(s.count) > 0 ? 'ready' : 'empty';
	}

	/** 统一三态骨架（07 §6）：空/加载/错误共用 .v2-state、20px 图标槽、至多 1 个主操作。 */
	function stateBlock(input) {
		const s = input || {};
		const state = tabState({ loading: s.loading, error: s.error, count: s.count });
		const compact = s.compact ? ' is-compact' : '';
		const esc = helpers.esc;
		if (state === 'loading') {
			return `
				<div class="v2-state is-loading${compact}" role="status" aria-busy="true">
					<span class="v2-state-icon" aria-hidden="true">${helpers.icoLg('arrow-up-circle')}</span>
					<h2 class="v2-state-title">${esc(s.loadingTitle || '正在读取…')}</h2>
					<p class="v2-state-desc">${esc(s.loadingDesc || '正在校验本地文件索引与版本元数据。')}</p>
					<div class="v2-state-progress" aria-hidden="true"><span class="v2-state-progress-bar" style="width:38%"></span></div>
				</div>`;
		}
		if (state === 'error') {
			return `
				<div class="v2-state is-error${compact}" role="alert">
					<span class="v2-state-icon" aria-hidden="true">${helpers.icoLg('alert-circle')}</span>
					<h2 class="v2-state-title">${esc(s.errorTitle || '无法读取数据')}</h2>
					<p class="v2-state-desc">${esc(String(s.error || ''))}</p>
					<div class="v2-state-actions">
						<button class="v2-btn v2-btn-secondary" type="button" data-state-action="${esc(s.retryAction || 'retry')}">${esc(s.retryLabel || '重新加载')}</button>
					</div>
				</div>`;
		}
		return `
			<div class="v2-state is-empty${compact}" role="status">
				<span class="v2-state-icon" aria-hidden="true">${helpers.icoLg(s.emptyIcon || 'box')}</span>
				<h2 class="v2-state-title">${esc(s.emptyTitle || '这里还是空的')}</h2>
				<p class="v2-state-desc">${esc(s.emptyDesc || '')}</p>
				${s.actionAction ? `<div class="v2-state-actions"><button class="v2-btn v2-btn-secondary" type="button" data-state-action="${esc(s.actionAction)}">${esc(s.actionLabel || '打开目录')}</button></div>` : ''}
			</div>`;
	}

	/**
	 * 公共列表行模板。四个列表（模组 / 存档 / 服务器 / 光影与资源包）都走它：
	 *   opts.rowClass   行类（决定各页签的 grid 列宽，如 .v2-mod-row）
	 *   opts.attrs      额外 HTML 属性（调用方负责带 data-* 与转义）
	 *   opts.name/sub   主列标题与次行（已转义字符串）
	 *   opts.titleChip  标题后的 chip（已转义 HTML，可选）
	 *   opts.cells      [{ className?, html }]（已转义 HTML）
	 *   opts.action     右端操作区 HTML（已转义）
	 */
	function renderListRow(opts) {
		const o = opts || {};
		const classes = ['v2-list-row'];
		if (o.rowClass) classes.push(o.rowClass);
		if (o.selected) classes.push('is-selected');
		if (o.disabled) classes.push('is-disabled');
		const titleChip = o.titleChip ? ' ' + o.titleChip : '';
		const primary = `
			<div class="v2-row-primary">
				<span class="v2-row-title-line"><span class="v2-row-name">${o.name || ''}</span>${titleChip}</span>
				${o.sub ? `<span class="v2-row-sub${o.subClass ? ' ' + o.subClass : ''}">${o.sub}</span>` : ''}
			</div>`;
		const cells = (o.cells || []).map(cell => {
			const c = typeof cell === 'string' ? { html: cell } : (cell || {});
			const attrs = c.attrs ? ' ' + c.attrs : '';
			return `<span class="${c.className || 'v2-cell-muted'}" role="gridcell"${attrs}>${c.html || ''}</span>`;
		}).join('');
		const action = o.action ? `<span class="v2-cell-right" role="gridcell">${o.action}</span>` : '';
		return `<div class="${classes.join(' ')}" role="row"${o.attrs ? ' ' + o.attrs : ''}>${primary}${cells}${action}</div>`;
	}

	return { configure, stateBlock, renderListRow };
});
