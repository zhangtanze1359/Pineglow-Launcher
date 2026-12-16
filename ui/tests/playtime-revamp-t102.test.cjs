'use strict';
/*
 * playtime-revamp-t102.test.cjs —— T-102 游玩时长页革新测试
 * ---------------------------------------------------------------------------
 * 覆盖：
 *   1. 纯函数计算：连续天数 computeStreak、每日明细 dailyBreakdown、实例排行 instanceRanking、
 *      最近会话 recentSessions、总览指标 computeOverviewMetrics、筛选 filterParts；
 *   2. 视图渲染：总览大数字 + 4 KPI（本周/日均/最长单次/连续天数 + sparkline）、sticky 筛选栏、
 *      每日柱状图（空日不画柱 + hover tooltip 日期/时长/次数）、横向实例排行、squarify 占比树图 + 图例、
 *      最近游玩会话列表；
 *   3. 交互流：时间范围切换、自定义范围校验（无效日期 / >120 天）、实例筛选、按日点击筛选、重置、
 *      会话跳转实例（selectInstance + goTo('home')）；
 *   4. 空态（筛选空态 vs 无数据空态）与加载失败重试（防重复点击）；
 *   5. 视觉与契约：零裸 <svg>、sticky 筛选栏零 backdrop-filter、i18n 中英双语、feature-map 登记。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const ptCore = require(path.join(ROOT, 'ui', 'js', 'playtime.js'));
const { liveLauncher } = require('./helpers/live-launcher.cjs');

function mkSession(id, instanceId, instanceName, daysAgo, hour, durationMin, refNow) {
	const now = refNow || new Date();
	const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, hour, 0, 0, 0);
	const end = new Date(start.getTime() + durationMin * 60000);
	return { id, instanceId, instanceName, startedAt: start.toISOString(), endedAt: end.toISOString() };
}

function mountPlaytimeApp(getStatsFn) {
	const app = liveLauncher();
	const viewEl = app.document.createElement('div');
	viewEl.id = 'view-playtime';
	viewEl.className = 'view';
	viewEl.hidden = true;
	app.document.body.appendChild(viewEl);
	app.ctx.SG.api.getStats = getStatsFn;
	app.ctx.SG.playtime.reset();
	return { app, viewEl };
}

async function triggerPlaytimeClick(viewEl, target) {
	assert.ok(target, 'Expected clickable target inside view-playtime');
	const ev = { target, preventDefault() {}, stopPropagation() {} };
	if (typeof target.closest !== 'function') {
		target.closest = sel => {
			let cur = target;
			while (cur) {
				if (sel === 'button' && String(cur.tagName || cur.tag || '').toLowerCase() === 'button') return cur;
				cur = cur.parent;
			}
			return null;
		};
	}
	if (typeof viewEl.onclick === 'function') viewEl.onclick(ev);
	await target.dispatchEvent('click', ev);
	for (let i = 0; i < 30; i++) await Promise.resolve();
}

test('T-102-1: 新增纯函数准确计算连续天数、每日次数、实例排行、最近会话与总览指标', () => {
	const now = new Date(2026, 11, 15, 16, 0, 0); // 2026-12-15
	const sessions = [
		mkSession('s1', 'i-fab', 'Fabric 1.21.5', 0, 10, 90, now),
		mkSession('s2', 'i-neo', 'NeoForge 1.21.1', 0, 13, 30, now),
		mkSession('s3', 'i-fab', 'Fabric 1.21.5', 1, 20, 120, now),
		mkSession('s4', 'i-van', 'Vanilla 1.21.4', 2, 18, 60, now),
		// daysAgo=3 intentionally empty -> breaks current streak at 3
		mkSession('s5', 'i-fab', 'Fabric 1.21.5', 5, 19, 60, now),
		mkSession('s6', 'i-fab', 'Fabric 1.21.5', 6, 19, 60, now),
		mkSession('s7', 'i-fab', 'Fabric 1.21.5', 7, 19, 60, now),
		mkSession('s8', 'i-fab', 'Fabric 1.21.5', 8, 19, 60, now),
	];
	const parts = ptCore.splitSessions(sessions);

	// computeStreak: current=3 (Dec 15,14,13), best=4 (Dec 10,9,8,7), last7 length=7
	const streak = ptCore.computeStreak(parts, now);
	assert.equal(streak.current, 3);
	assert.equal(streak.best, 4);
	assert.equal(streak.last7.length, 7);
	assert.equal(streak.last7[6], 7200);
	assert.equal(streak.last7[3], 0);

	// yesterday active, today inactive -> still keeps active streak
	const streakYest = ptCore.computeStreak(parts.filter(p => p.day !== '2026-12-15'), now);
	assert.equal(streakYest.current, 2);
	assert.equal(streakYest.best, 4);

	// dailyBreakdown: zero-filled + unique session counts
	const r7 = ptCore.rangeFor('7', now);
	const rangeParts = ptCore.filterParts(parts, { start: r7.start, end: r7.end });
	const daily = ptCore.dailyBreakdown(rangeParts, r7.start, r7.end);
	assert.equal(daily.length, 7);
	const todayRow = daily.find(d => d.day === '2026-12-15');
	assert.deepEqual(todayRow, { day: '2026-12-15', seconds: 7200, count: 2 });
	const emptyRow = daily.find(d => d.day === '2026-12-12');
	assert.deepEqual(emptyRow, { day: '2026-12-12', seconds: 0, count: 0 });

	// instanceRanking: sorted descending & shares sum to 1
	const ranking = ptCore.instanceRanking(rangeParts);
	assert.deepEqual(ranking.map(x => x.id), ['i-fab', 'i-van', 'i-neo']);
	const shareSum = ranking.reduce((s, x) => s + x.share, 0);
	assert.ok(Math.abs(shareSum - 1) < 1e-9, '排行占比之和必须等于 1');

	// recentSessions: sorted newest first & respects instanceId filter
	const recAll = ptCore.recentSessions(sessions, { start: r7.start, end: r7.end });
	assert.equal(recAll[0].key, 's2');
	const recNeo = ptCore.recentSessions(sessions, { start: r7.start, end: r7.end, instanceId: 'i-neo' });
	assert.equal(recNeo.length, 1);
	assert.equal(recNeo[0].seconds, 1800);

	// computeOverviewMetrics
	const ov = ptCore.computeOverviewMetrics(parts, rangeParts, r7, now, 'all');
	assert.equal(ov.activeDays, 5);
	assert.equal(ov.longestSeconds, 7200);
	assert.equal(ov.thisWeekSeconds, 14400);
	assert.equal(ov.streak.current, 3);
	assert.ok(ov.dailyAvgSeconds > 0);
});

test('T-102-2: 视图渲染完整（总览+4 KPI/sparkline、sticky 筛选、每日空日无柱+tooltip、排行、树图+图例、最近会话）', async () => {
	const now = new Date();
	const mockSessions = [
		mkSession('m1', 'inst-a', 'Fabric 探索档', 0, 10, 90, now),
		mkSession('m2', 'inst-b', 'NeoForge 机械动力', 0, 14, 45, now),
		mkSession('m3', 'inst-a', 'Fabric 探索档', 1, 20, 120, now),
		// daysAgo=2 intentionally empty
		mkSession('m4', 'inst-c', '纯净生存', 3, 18, 60, now),
	];
	const { app, viewEl } = mountPlaytimeApp(async () => ({
		totalPlaySeconds: 18900,
		totalPlayCount: 4,
		totalInstances: 3,
		perInstance: [
			{ id: 'inst-a', name: 'Fabric 探索档', playCount: 2, totalPlaySeconds: 12600 },
			{ id: 'inst-b', name: 'NeoForge 机械动力', playCount: 1, totalPlaySeconds: 2700 },
			{ id: 'inst-c', name: '纯净生存', playCount: 1, totalPlaySeconds: 3600 },
		],
		sessions: mockSessions,
	}));

	await app.go('playtime');
	const summaryHtml = viewEl.querySelector('#ptSummary').innerHTML;
	const trendHtml = viewEl.querySelector('#ptTrend').innerHTML;
	const rankHtml = viewEl.querySelector('#ptRanking').innerHTML;
	const tmHtml = viewEl.querySelector('#ptTreemap').innerHTML;
	const legendHtml = viewEl.querySelector('#ptTreemapLegend').innerHTML;
	const sessHtml = viewEl.querySelector('#ptSessions').innerHTML;

	// ① 顶部总览带 + 4 KPI + sparkline
	assert.match(summaryHtml, /id="ptHeroTotal"/, '必须渲染总时长等宽大数字 #ptHeroTotal');
	for (const kpi of ['week', 'dailyAvg', 'longest', 'streak']) {
		assert.match(summaryHtml, new RegExp(`data-pt-kpi="${kpi}"`), `必须渲染指标卡 [data-pt-kpi="${kpi}"]`);
	}
	assert.equal((summaryHtml.match(/class="pt-kpi-spark"/g) || []).length, 4, '4 张 KPI 卡都必须带微 sparkline');

	// ② sticky 筛选栏 + 范围分段 + 实例筛选
	assert.ok(viewEl.querySelector('.pt-filter-bar'), '必须渲染 sticky 筛选栏 .pt-filter-bar');
	for (const r of ['week', '7', '30', 'month', 'custom']) {
		assert.ok(viewEl.querySelector(`[data-pt-range="${r}"]`), `缺少时间范围按钮 ${r}`);
	}
	const instSel = viewEl.querySelector('#ptInstanceFilter');
	assert.ok(instSel, '必须渲染实例筛选器 #ptInstanceFilter');
	const fullHtml = viewEl.innerHTML;
	assert.match(fullHtml, /<option value="inst-a">Fabric 探索档<\/option>/);
	assert.match(fullHtml, /<option value="inst-b">NeoForge 机械动力<\/option>/);

	// ③ 每日时长柱状图：空日不画柱，有数据日有 tooltip
	assert.match(trendHtml, /class="pt-bar-col is-empty"/, '存在未游玩日时必须渲染 .is-empty 列');
	const emptyColBlocks = trendHtml.match(/<div class="pt-bar-col is-empty"[^>]*><div class="pt-bar-track"><\/div><span class="pt-bar-axis">[^<]*<\/span><\/div>/g) || [];
	assert.ok(emptyColBlocks.length >= 1, '空日列应为无柱结构');
	for (const block of emptyColBlocks) {
		assert.doesNotMatch(block, /class="pt-bar"/, '空日不得绘制 .pt-bar 柱体');
	}
	assert.match(trendHtml, /class="pt-bar-tooltip"/, '有数据日柱体必须携带悬停 tooltip（日期/时长/次数）');
	assert.match(trendHtml, /data-pt-day="/, '有数据日必须渲染可点击柱体');

	// ③ 右栏横向实例排行 + 下方 squarify 树图与图例
	assert.match(rankHtml, /class="pt-rank-fill"/, '必须渲染横向进度条排行');
	assert.match(tmHtml, /class="pt-tm-tile/, '必须渲染 squarify 矩形树图色块');
	assert.match(legendHtml, /class="pt-legend-item/, '必须渲染树图图例');

	// ④ 最近游玩会话列表 + 实例跳转按钮
	assert.match(sessHtml, /class="pt-session-row"/, '必须渲染最近游玩会话列表');
	assert.match(sessHtml, /data-pt-open-instance="inst-a"/, '会话行必须含前往实例按钮');
});

test('T-102-3: 交互筛选、自定义范围校验（无效/超 120 天）、重置与跳转实例', async () => {
	const now = new Date();
	const mockSessions = [
		mkSession('j1', 'b', 'Instance B', 0, 9, 60, now),
		mkSession('j2', 'a', 'Instance A', 0, 12, 30, now),
	];
	const { app, viewEl } = mountPlaytimeApp(async () => ({
		totalPlaySeconds: 5400,
		totalPlayCount: 2,
		totalInstances: 2,
		perInstance: [
			{ id: 'b', name: 'Instance B', playCount: 1, totalPlaySeconds: 3600 },
			{ id: 'a', name: 'Instance A', playCount: 1, totalPlaySeconds: 1800 },
		],
		sessions: mockSessions,
	}));

	await app.go('playtime');

	// 切到近 7 天，重置按钮出现
	await triggerPlaytimeClick(viewEl, viewEl.querySelector('[data-pt-range="7"]'));
	assert.equal(viewEl.querySelector('[data-pt-range="7"]').getAttribute('aria-pressed'), 'true');
	assert.equal(viewEl.querySelector('#ptResetFilter').hidden, false, '非默认筛选态应显示重置按钮');

	// 切到自定义范围并触发 >120 天校验错误
	await triggerPlaytimeClick(viewEl, viewEl.querySelector('[data-pt-range="custom"]'));
	viewEl.querySelector('#ptFrom').value = '2026-01-01';
	viewEl.querySelector('#ptTo').value = '2026-06-01';
	await triggerPlaytimeClick(viewEl, viewEl.querySelector('[data-pt-apply]'));
	const errEl = viewEl.querySelector('#ptError');
	assert.equal(errEl.hidden, false, '超 120 天必须显示范围校验错误');
	assert.ok(errEl.textContent.length > 0);

	// 触发起止倒置校验错误
	viewEl.querySelector('#ptFrom').value = '2026-05-10';
	viewEl.querySelector('#ptTo').value = '2026-05-01';
	await triggerPlaytimeClick(viewEl, viewEl.querySelector('[data-pt-apply]'));
	assert.equal(errEl.hidden, false, '开始晚于结束必须显示错误');

	// 重置恢复默认月度视图并清空错误
	await triggerPlaytimeClick(viewEl, viewEl.querySelector('#ptResetFilter'));
	assert.equal(viewEl.querySelector('[data-pt-range="month"]').getAttribute('aria-pressed'), 'true');
	assert.equal(viewEl.querySelector('#ptError').hidden, true);
	assert.equal(viewEl.querySelector('#ptResetFilter').hidden, true);

	// 切换实例筛选 select -> 仅剩该实例会话
	const instSel = viewEl.querySelector('#ptInstanceFilter');
	instSel.value = 'a';
	instSel.onchange();
	const sessRows = (viewEl.querySelector('#ptSessions').innerHTML.match(/class="pt-session-row"/g) || []).length;
	assert.equal(sessRows, 1, '按实例筛选后应仅显示匹配实例的会话');

	// 点击会话行的前往实例按钮 -> 从默认 'b' 切换选中 'a' 并跳转默认工作台（W-05：home 归位 installations）
	const fakeJumpBtn = { tagName: 'BUTTON', dataset: { ptOpenInstance: 'a' }, hasAttribute: () => false, dispatchEvent: async () => {} };
	fakeJumpBtn.closest = sel => (sel === 'button' ? fakeJumpBtn : null);
	await triggerPlaytimeClick(viewEl, fakeJumpBtn);
	assert.equal(app.T.getSelectedInstanceId(), 'a');
	assert.equal(app.T.getCurrentView(), 'installations');
});

test('T-102-4: 空态（无数据 CTA）与加载失败重试闭环', async () => {
	let calls = 0;
	const { app, viewEl } = mountPlaytimeApp(async () => {
		calls++;
		if (calls === 1) throw new Error('Stats backend offline');
		return { totalPlaySeconds: 0, totalPlayCount: 0, totalInstances: 1, perInstance: [], sessions: [] };
	});

	await app.go('playtime');

	// 首次失败 -> 展示错误态与重试按钮
	assert.match(viewEl.innerHTML, /data-pt-error="true"/, '加载失败必须渲染错误容器');
	assert.match(viewEl.innerHTML, /Stats backend offline/);
	const retryBtn = viewEl.querySelector('[data-pt-retry]');
	assert.ok(retryBtn, '失败态必须提供重试按钮');

	// 点击重试 -> 成功加载空数据 -> 展示空态与前往实例页 CTA
	await retryBtn.dispatchEvent('click');
	for (let i = 0; i < 20; i++) await Promise.resolve();
	assert.equal(calls, 2);
	const sessHtml = viewEl.querySelector('#ptSessions').innerHTML;
	assert.match(sessHtml, /data-pt-empty="true"/, '零会话时必须渲染空态卡片');
	assert.match(sessHtml, /data-pt-go-instances/, '无数据空态必须提供前往实例页 CTA');
});

test('T-102-5: 视觉契约守卫（零裸 <svg>、sticky 零 backdrop、中英 i18n 与 feature-map 登记）', () => {
	const ptJs = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'playtime.js'), 'utf8');
	const css = fs.readFileSync(path.join(ROOT, 'ui', 'css', 'visual-overlay.css'), 'utf8');
	const i18n = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'i18n.js'), 'utf8');
	const fmap = fs.readFileSync(path.join(ROOT, 'docs', 'feature-map.md'), 'utf8');

	assert.equal((ptJs.match(/<svg\b/gi) || []).length, 0, 'playtime.js 不得残留裸 <svg>');

	// sticky 筛选栏禁止 backdrop-filter
	const filterBlock = css.match(/\.pt-filter-bar\s*\{[\s\S]*?\}/);
	assert.ok(filterBlock, 'visual-overlay.css 必须定义 .pt-filter-bar');
	assert.match(filterBlock[0], /position:\s*sticky;/);
	assert.doesNotMatch(filterBlock[0], /backdrop-filter/i, '.pt-filter-bar 不得新增 backdrop-filter');

	// 中英 i18n 关键键齐全
	for (const key of ['pt.kpiWeek', 'pt.kpiDailyAvg', 'pt.kpiLongest', 'pt.kpiStreak', 'pt.dailyTitle', 'pt.rankTitle', 'pt.shareTitle', 'pt.recentTitle', 'pt.openInstance']) {
		const hits = i18n.match(new RegExp(`['"]${key.replace('.', '\\.')}['"]\\s*:`, 'g')) || [];
		assert.ok(hits.length >= 2, `i18n.js 必须同时定义中英键 ${key}`);
	}

	// feature-map 登记关键选择器
	for (const sel of ['#ptHeroTotal', '.pt-filter-bar', '#ptInstanceFilter', '#ptRanking', '#ptTreemap', '#ptSessions']) {
		assert.ok(fmap.includes(sel), `docs/feature-map.md 缺少 T-102 选择器登记：${sel}`);
	}
});
