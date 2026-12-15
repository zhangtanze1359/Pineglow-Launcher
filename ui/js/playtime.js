/* Real play sessions only. Shared pure calculations are also usable from node:test. */
(function (root) {
'use strict';

const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function parseDay(value) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return null;
	const [y, m, d] = value.split('-').map(Number), date = new Date(y, m - 1, d);
	return dayKey(date) === value ? date : null;
}

function rangeFor(kind, now, from, to) {
	const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
	let start = new Date(end);
	if (kind === 'week') start.setDate(start.getDate() - (start.getDay() + 6) % 7);
	else if (kind === 'month') start.setDate(1);
	else if (kind === '7' || kind === '30') start.setDate(start.getDate() - Number(kind) + 1);
	else if (kind === 'custom') {
		start = parseDay(from);
		const last = parseDay(to);
		if (!start || !last || start > last) throw new Error('invalidRange');
		// Calendar days, not elapsed hours (DST can change a day's length).
		const count = (Date.UTC(last.getFullYear(), last.getMonth(), last.getDate()) - Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())) / 86400000 + 1;
		if (count > 120) throw new Error('longRange');
		end.setTime(last.getTime());
	}
	end.setDate(end.getDate() + 1);
	return { start, end };
}

function splitSessions(sessions) {
	const parts = [];
	for (const [index, session] of (sessions || []).entries()) {
		let start = new Date(session.startedAt), end = new Date(session.endedAt);
		if (!session.startedAt || !session.endedAt || !Number.isFinite(+start) || !Number.isFinite(+end) || end <= start) continue;
		// Ignore malformed outliers. No invented dates or duration fallback.
		if (+end - +start > 366 * 86400000) continue;
		while (start < end) {
			const midnight = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
			const until = new Date(Math.min(+midnight, +end));
			parts.push({ ...session, sessionKey: session.id || `${index}:${session.startedAt}`, day: dayKey(start), seconds: (until - start) / 1000 });
			start = until;
		}
	}
	return parts;
}

// Squarified area layout. Empty/zero dimensions are valid inputs.
function squarify(items, width, height) {
	const positive = items.filter(x => Number.isFinite(x.value) && x.value > 0);
	if (!(width > 0 && height > 0) || !positive.length) return [];
	const sum = positive.reduce((n, x) => n + x.value, 0), scale = width * height / sum;
	const todo = positive.map(x => ({ ...x, area: x.value * scale })).sort((a, b) => b.area - a.area);
	const out = [];
	let x = 0, y = 0, w = width, h = height, row = [];
	const worst = (r, side) => {
		if (!r.length || side <= 0) return Infinity;
		const s = r.reduce((n, a) => n + a.area, 0), hi = Math.max(...r.map(a => a.area)), lo = Math.min(...r.map(a => a.area));
		return Math.max(side * side * hi / (s * s), s * s / (side * side * lo));
	};
	const place = () => {
		const area = row.reduce((n, a) => n + a.area, 0);
		if (w >= h) {
			const rw = area / h;
			let ry = y;
			row.forEach(a => { const rh = a.area / rw; out.push({ ...a, x, y: ry, w: rw, h: rh }); ry += rh; });
			x += rw;
			w = Math.max(0, w - rw);
		} else {
			const rh = area / w;
			let rx = x;
			row.forEach(a => { const rw = a.area / rh; out.push({ ...a, x: rx, y, w: rw, h: rh }); rx += rw; });
			y += rh;
			h = Math.max(0, h - rh);
		}
		row = [];
	};
	while (todo.length) {
		const next = todo[0], side = Math.min(w, h);
		if (!row.length || worst([...row, next], side) <= worst(row, side)) { row.push(todo.shift()); } else place();
	}
	if (row.length) place();
	return out;
}

// Longest means the session's duration inside the selected calendar range.
function summarizeParts(parts) {
	const sessions = new Map(), days = new Set();
	let seconds = 0;
	for (const p of parts) {
		seconds += p.seconds;
		days.add(p.day);
		sessions.set(p.sessionKey, (sessions.get(p.sessionKey) || 0) + p.seconds);
	}
	return { seconds, count: sessions.size, days: days.size, longest: Math.max(0, ...sessions.values()) };
}

function buildSessionTree(parts) {
	const instances = new Map();
	for (const p of parts) {
		const id = p.instanceId || p.instanceName || 'unknown';
		if (!instances.has(id)) instances.set(id, { id, name: p.instanceName || p.instanceId || '—', parts: [], dates: new Map() });
		const g = instances.get(id);
		g.parts.push(p);
		if (!g.dates.has(p.day)) g.dates.set(p.day, []);
		g.dates.get(p.day).push(p);
	}
	return [...instances.values()].map(g => {
		const summary = summarizeParts(g.parts);
		return {
			id: g.id,
			name: g.name,
			seconds: summary.seconds,
			count: summary.count,
			days: [...g.dates].sort(([a], [b]) => b.localeCompare(a)).map(([day, sessions]) => ({
				day,
				...summarizeParts(sessions),
				sessions: sessions.slice().sort((a, b) => +new Date(a.startedAt) - +new Date(b.startedAt)),
			})),
		};
	}).sort((a, b) => b.seconds - a.seconds || String(a.id).localeCompare(String(b.id)));
}

// Daily series across an explicit calendar range (zero-filled, no invented data).
function dailySeries(parts, start, end) {
	const totals = new Map();
	for (const p of parts) totals.set(p.day, (totals.get(p.day) || 0) + p.seconds);
	const out = [], d = new Date(start.getFullYear(), start.getMonth(), start.getDate());
	while (d < end) {
		const key = dayKey(d);
		out.push({ day: key, seconds: totals.get(key) || 0 });
		d.setDate(d.getDate() + 1);
	}
	return out;
}

// Weekday x hour intensity from real session timestamps (Mon-first row order).
function hourBuckets(parts) {
	const buckets = Array.from({ length: 7 }, () => new Array(24).fill(0));
	for (const p of parts) {
		const day = parseDay(p.day);
		if (!day) continue;
		const dayEnd = new Date(day);
		dayEnd.setDate(dayEnd.getDate() + 1);
		let s = Math.max(+day, +new Date(p.startedAt)), e = Math.min(+dayEnd, +new Date(p.endedAt));
		if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) continue;
		while (s < e) {
			const slot = new Date(s), row = (slot.getDay() + 6) % 7, col = slot.getHours();
			const next = +new Date(slot.getFullYear(), slot.getMonth(), slot.getDate(), slot.getHours() + 1);
			const segEnd = Math.min(e, next);
			buckets[row][col] += (segEnd - s) / 1000;
			s = segEnd;
		}
	}
	return buckets;
}

/* ---------------- T-102 新增纯函数（均基于真实 sessions） ---------------- */

function instanceKeyOf(item) {
	return item.instanceId || item.instanceName || 'unknown';
}

function filterParts(parts, opts) {
	const { start, end, instanceId, day } = opts || {};
	const inst = instanceId && instanceId !== 'all' ? String(instanceId) : '';
	return (parts || []).filter(p => {
		const d = parseDay(p.day);
		if (!d) return false;
		if (start && d < start) return false;
		if (end && d >= end) return false;
		if (inst && instanceKeyOf(p) !== inst) return false;
		if (day && p.day !== day) return false;
		return true;
	});
}

function dailyBreakdown(parts, start, end) {
	const totals = new Map();
	const counts = new Map();
	for (const p of parts || []) {
		totals.set(p.day, (totals.get(p.day) || 0) + p.seconds);
		if (!counts.has(p.day)) counts.set(p.day, new Set());
		counts.get(p.day).add(p.sessionKey);
	}
	const out = [];
	const d = new Date(start.getFullYear(), start.getMonth(), start.getDate());
	while (d < end) {
		const key = dayKey(d);
		const secs = totals.get(key) || 0;
		out.push({ day: key, seconds: secs, count: counts.has(key) ? counts.get(key).size : 0 });
		d.setDate(d.getDate() + 1);
	}
	return out;
}

function instanceRanking(parts) {
	const map = new Map();
	let total = 0;
	for (const p of parts || []) {
		const id = instanceKeyOf(p);
		if (!map.has(id)) map.set(id, { id, name: p.instanceName || p.instanceId || '—', seconds: 0, sessions: new Set() });
		const row = map.get(id);
		row.seconds += p.seconds;
		row.sessions.add(p.sessionKey);
		total += p.seconds;
	}
	return [...map.values()]
		.map(r => ({
			id: r.id,
			name: r.name,
			seconds: r.seconds,
			count: r.sessions.size,
			share: total > 0 ? r.seconds / total : 0,
		}))
		.sort((a, b) => b.seconds - a.seconds || String(a.id).localeCompare(String(b.id)));
}

function computeStreak(parts, now) {
	const ref = now instanceof Date ? now : new Date();
	const totals = new Map();
	for (const p of parts || []) {
		if (p.seconds > 0) totals.set(p.day, (totals.get(p.day) || 0) + p.seconds);
	}
	const activeDays = [...totals.keys()].sort();
	let best = 0;
	let run = 0;
	let prevUtc = null;
	for (const key of activeDays) {
		const d = parseDay(key);
		if (!d) continue;
		const utc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
		if (prevUtc !== null && (utc - prevUtc) === 86400000) run += 1;
		else run = 1;
		if (run > best) best = run;
		prevUtc = utc;
	}

	const today = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
	const yesterday = new Date(today);
	yesterday.setDate(yesterday.getDate() - 1);
	let current = 0;
	let cursor = null;
	if (totals.has(dayKey(today))) cursor = new Date(today);
	else if (totals.has(dayKey(yesterday))) cursor = new Date(yesterday);
	while (cursor && totals.has(dayKey(cursor))) {
		current += 1;
		cursor.setDate(cursor.getDate() - 1);
	}

	const last7 = [];
	for (let offset = 6; offset >= 0; offset--) {
		const d = new Date(today);
		d.setDate(d.getDate() - offset);
		last7.push(totals.get(dayKey(d)) || 0);
	}
	return { current, best, last7 };
}

function recentSessions(sessions, opts) {
	const { start, end, instanceId, day } = opts || {};
	const inst = instanceId && instanceId !== 'all' ? String(instanceId) : '';
	const dayStart = day ? parseDay(day) : null;
	const dayEnd = dayStart ? new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate() + 1) : null;
	const winStart = dayStart ? +dayStart : (start ? +start : -Infinity);
	const winEnd = dayEnd ? +dayEnd : (end ? +end : Infinity);
	const out = [];
	for (const [index, s] of (sessions || []).entries()) {
		const st = new Date(s.startedAt), en = new Date(s.endedAt);
		if (!s.startedAt || !s.endedAt || !Number.isFinite(+st) || !Number.isFinite(+en) || en <= st) continue;
		if (+en - +st > 366 * 86400000) continue;
		const id = instanceKeyOf(s);
		if (inst && id !== inst) continue;
		const clipStart = Math.max(+st, winStart);
		const clipEnd = Math.min(+en, winEnd);
		if (clipEnd <= clipStart) continue;
		const startDate = new Date(clipStart);
		out.push({
			key: s.id || `${index}:${s.startedAt}`,
			instanceId: s.instanceId || '',
			instanceName: s.instanceName || s.instanceId || '—',
			paletteKey: id,
			startedAt: new Date(clipStart).toISOString(),
			endedAt: new Date(clipEnd).toISOString(),
			day: dayKey(startDate),
			seconds: (clipEnd - clipStart) / 1000,
		});
	}
	return out.sort((a, b) => +new Date(b.startedAt) - +new Date(a.startedAt));
}

function computeOverviewMetrics(allParts, rangeParts, range, now, instanceId) {
	const ref = now instanceof Date ? now : new Date();
	const summary = summarizeParts(rangeParts);
	const instOnlyParts = filterParts(allParts, { instanceId });

	// This week (Mon..Sun containing now)
	const wkRange = rangeFor('week', ref);
	const wkParts = filterParts(instOnlyParts, { start: wkRange.start, end: wkRange.end });
	const wkSeries = dailySeries(wkParts, wkRange.start, wkRange.end);
	const thisWeekSeconds = wkParts.reduce((n, p) => n + p.seconds, 0);

	// Daily average across active days in selected range
	const dailyAvgSeconds = summary.days > 0 ? summary.seconds / summary.days : 0;
	const rangeDaily = range ? dailySeries(rangeParts, range.start, range.end) : [];
	const dailyAvgSpark = rangeDaily.slice(-10).map(x => x.seconds);

	// Longest session & recent session sparkline
	const sessTotals = new Map();
	for (const p of rangeParts || []) {
		const prev = sessTotals.get(p.sessionKey) || { seconds: 0, ts: +new Date(p.startedAt) || 0 };
		prev.seconds += p.seconds;
		sessTotals.set(p.sessionKey, prev);
	}
	const longestSpark = [...sessTotals.values()]
		.sort((a, b) => a.ts - b.ts)
		.slice(-7)
		.map(x => x.seconds);

	const streak = computeStreak(instOnlyParts, ref);

	return {
		rangeTotal: summary.seconds,
		activeDays: summary.days,
		sessionCount: summary.count,
		thisWeekSeconds,
		weekSpark: wkSeries.map(x => x.seconds),
		dailyAvgSeconds,
		dailyAvgSpark,
		longestSeconds: summary.longest,
		longestSpark,
		streak,
	};
}

const core = {
	dayKey,
	parseDay,
	rangeFor,
	splitSessions,
	squarify,
	summarizeParts,
	buildSessionTree,
	dailySeries,
	hourBuckets,
	filterParts,
	dailyBreakdown,
	instanceRanking,
	computeStreak,
	recentSessions,
	computeOverviewMetrics,
};

if (typeof module === 'object' && module.exports) module.exports = core;
if (!root || !root.SG) return;

const SG = root.SG;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tr = (key, vars) => SG.t('pt.' + key, vars);
const uiIcon = (name, size = 16) => (SG.icons && typeof SG.icons.svg === 'function') ? SG.icons.svg(name, size) : '';

let _goTo = () => {};
let _selectInstance = () => {};
function __wire(deps) {
	if (!deps) return;
	if (deps.goTo) _goTo = deps.goTo;
	if (deps.selectInstance) _selectInstance = deps.selectInstance;
}

const INITIAL_SESSION_LIMIT = 15;
let state = {
	range: 'month',
	from: '',
	to: '',
	day: null,
	instanceId: 'all',
	stats: null,
	sessionLimit: INITIAL_SESSION_LIMIT,
	retrying: false,
};

function reset() {
	state = {
		range: 'month',
		from: '',
		to: '',
		day: null,
		instanceId: 'all',
		stats: null,
		sessionLimit: INITIAL_SESSION_LIMIT,
		retrying: false,
	};
}

const duration = (s, full = false) => {
	s = Math.max(0, Math.floor(s || 0));
	const m = Math.floor(s / 60), h = Math.floor(m / 60);
	if (full && SG.locale === 'zh') return h ? `${h} 小时${m % 60 ? ' ' + (m % 60) + ' 分' : ''}` : m ? `${m} 分` : `${s} 秒`;
	return h ? `${h}h${m % 60 ? ' ' + (m % 60) + 'm' : ''}` : m ? `${m}m` : `${s}s`;
};

const durationMono = s => {
	s = Math.max(0, Math.floor(s || 0));
	const m = Math.floor(s / 60), h = Math.floor(m / 60);
	if (h > 0) return `${h}h ${String(m % 60).padStart(2, '0')}m`;
	if (m > 0) return `${m}m`;
	return `${s}s`;
};

const pctText = share => {
	const v = Math.max(0, Math.min(100, (Number(share) || 0) * 100));
	return v > 0 && v < 0.1 ? '<0.1%' : `${v.toFixed(v >= 10 ? 0 : 1)}%`;
};

function fmtClock(iso) {
	const d = new Date(iso);
	if (!Number.isFinite(+d)) return '--:--';
	return d.toLocaleTimeString(SG.locale === 'zh' ? 'zh-CN' : 'en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function sparkHtml(values, paletteSlot) {
	const list = (values && values.length) ? values : [0, 0, 0, 0, 0, 0, 0];
	const max = Math.max(0, ...list);
	return `<span class="pt-kpi-spark" data-pt-palette="${paletteSlot}" aria-hidden="true">${list.map(v => {
		const h = max > 0 && v > 0 ? Math.max(16, Math.round((v / max) * 100)) : 0;
		return `<i class="pt-spark-bar${h === 0 ? ' is-zero' : ''}" style="height:${h || 10}%"></i>`;
	}).join('')}</span>`;
}

function overviewHtml(metrics, rangeLabel, allTimeSeconds) {
	return `
		<div class="pt-overview-hero">
			<div class="pt-hero-main">
				<span class="pt-hero-eyebrow">${esc(rangeLabel)} · ${esc(tr('rangeTotal'))}</span>
				<div class="pt-hero-total" id="ptHeroTotal">${esc(durationMono(metrics.rangeTotal))}</div>
			</div>
			<div class="pt-hero-chips">
				<span class="pt-chip">${esc(tr('sessionsCountSub', { n: metrics.sessionCount }))}</span>
				<span class="pt-chip">${esc(tr('activeDaysSub', { n: metrics.activeDays }))}</span>
				<span class="pt-chip pt-chip--muted">${esc(tr('allTimeBadge', { v: duration(allTimeSeconds, true) }))}</span>
			</div>
		</div>
		<div class="pt-kpi-grid">
			<article class="pt-kpi-card" data-pt-kpi="week">
				<div class="pt-kpi-head">
					<span class="pt-kpi-label">${esc(tr('kpiWeek'))}</span>
					${sparkHtml(metrics.weekSpark, 0)}
				</div>
				<strong class="pt-kpi-val">${esc(durationMono(metrics.thisWeekSeconds))}</strong>
				<span class="pt-kpi-sub">${esc(tr('weekSub'))}</span>
			</article>
			<article class="pt-kpi-card" data-pt-kpi="dailyAvg">
				<div class="pt-kpi-head">
					<span class="pt-kpi-label">${esc(tr('kpiDailyAvg'))}</span>
					${sparkHtml(metrics.dailyAvgSpark, 1)}
				</div>
				<strong class="pt-kpi-val">${esc(durationMono(metrics.dailyAvgSeconds))}</strong>
				<span class="pt-kpi-sub">${esc(tr('activeDaysSub', { n: metrics.activeDays }))}</span>
			</article>
			<article class="pt-kpi-card" data-pt-kpi="longest">
				<div class="pt-kpi-head">
					<span class="pt-kpi-label">${esc(tr('kpiLongest'))}</span>
					${sparkHtml(metrics.longestSpark, 2)}
				</div>
				<strong class="pt-kpi-val">${esc(durationMono(metrics.longestSeconds))}</strong>
				<span class="pt-kpi-sub">${esc(tr('sessionsCountSub', { n: metrics.sessionCount }))}</span>
			</article>
			<article class="pt-kpi-card" data-pt-kpi="streak">
				<div class="pt-kpi-head">
					<span class="pt-kpi-label">${esc(tr('kpiStreak'))}</span>
					${sparkHtml(metrics.streak.last7, 3)}
				</div>
				<strong class="pt-kpi-val">${esc(tr('streakDays', { n: metrics.streak.current }))}</strong>
				<span class="pt-kpi-sub">${esc(tr('streakBest', { n: metrics.streak.best }))}</span>
			</article>
		</div>
	`;
}

function dailyChartHtml(series, selectedDay) {
	const total = series.reduce((n, x) => n + x.seconds, 0);
	if (!total) return `<div class="pt-empty" data-pt-chart-empty="true">${esc(tr('trendEmpty'))}</div>`;
	const max = Math.max(1, ...series.map(x => x.seconds));
	const step = Math.max(1, Math.ceil(series.length / 8));
	const cols = series.map((x, idx) => {
		const shortDay = x.day.slice(5);
		const showLabel = idx === 0 || idx === series.length - 1 || (idx % step === 0 && (series.length - 1 - idx) >= Math.ceil(step * 0.55));
		const labelHtml = `<span class="pt-bar-axis">${showLabel ? esc(shortDay) : ''}</span>`;
		if (x.seconds <= 0) {
			return `<div class="pt-bar-col is-empty" data-pt-day-empty="${esc(x.day)}" aria-hidden="true"><div class="pt-bar-track"></div>${labelHtml}</div>`;
		}
		const pct = Math.max(6, Math.round((x.seconds / max) * 100));
		const isSelected = selectedDay === x.day;
		const edgeCls = idx <= 1 ? ' is-edge-left' : (idx >= series.length - 2 ? ' is-edge-right' : '');
		const readout = `${x.day} · ${duration(x.seconds, true)} · ${tr('treeCount', { n: x.count })}`;
		return `<button type="button" class="pt-bar-col is-has-data${isSelected ? ' is-selected' : ''}${edgeCls}" data-pt-day="${esc(x.day)}" data-readout="${esc(readout)}" aria-pressed="${isSelected}" aria-label="${esc(readout)}">
			<span class="pt-bar-tooltip" role="tooltip">
				<strong>${esc(x.day)}</strong>
				<span>${esc(duration(x.seconds, true))}</span>
				<small>${esc(tr('treeCount', { n: x.count }))}</small>
			</span>
			<span class="pt-bar-track"><span class="pt-bar" style="height:${pct}%"></span></span>
			${labelHtml}
		</button>`;
	}).join('');
	return `
		<div class="pt-daily-wrap">
			<div class="pt-daily-yaxis" aria-hidden="true">
				<span>${esc(duration(max))}</span>
				<span>${esc(duration(Math.round(max / 2)))}</span>
				<span>0</span>
			</div>
			<div class="pt-daily-stage">
				<div class="pt-daily-guides" aria-hidden="true"><i></i><i></i><i></i></div>
				<div class="pt-daily-cols" style="grid-template-columns:repeat(${series.length},minmax(0,1fr))">${cols}</div>
			</div>
		</div>
	`;
}

function rankingHtml(ranking, colorMap, activeInstanceId) {
	if (!ranking.length) return `<div class="pt-empty">${esc(tr('rankEmpty'))}</div>`;
	const maxSec = Math.max(1, ranking[0].seconds);
	return `<ol class="pt-rank-list">${ranking.map((item, idx) => {
		const slot = colorMap.get(item.id) ?? (idx % 6);
		const widthPct = Math.max(4, Math.round((item.seconds / maxSec) * 100));
		const picked = activeInstanceId === item.id;
		const readout = `${item.name} · ${pctText(item.share)} · ${duration(item.seconds, true)}`;
		return `<li class="pt-rank-row${picked ? ' is-picked' : ''}">
			<button type="button" class="pt-rank-main" data-pt-pick-instance="${esc(item.id)}" data-readout="${esc(readout)}" aria-pressed="${picked}">
				<div class="pt-rank-top">
					<span class="pt-rank-idx">${String(idx + 1).padStart(2, '0')}</span>
					<i class="pt-swatch" data-pt-palette="${slot}" aria-hidden="true"></i>
					<span class="pt-rank-name" title="${esc(item.name)}">${esc(item.name)}</span>
					<span class="pt-rank-share">${esc(pctText(item.share))}</span>
					<strong class="pt-rank-dur">${esc(durationMono(item.seconds))}</strong>
				</div>
				<div class="pt-rank-track"><span class="pt-rank-fill" data-pt-palette="${slot}" style="width:${widthPct}%"></span></div>
			</button>
			<button type="button" class="pt-icon-jump" data-pt-open-instance="${esc(item.id)}" title="${esc(tr('openInstance'))}" aria-label="${esc(tr('openInstance') + ': ' + item.name)}">${uiIcon('chevron-right', 14)}</button>
		</li>`;
	}).join('')}</ol>`;
}

function treemapHtml(ranking, colorMap, activeInstanceId) {
	if (!ranking.length) return { stage: `<div class="pt-empty">${esc(tr('empty'))}</div>`, legend: '' };
	const rects = squarify(ranking.map(r => ({ id: r.id, name: r.name, value: r.seconds, share: r.share, count: r.count })), 100, 100);
	const stage = `<div class="pt-tm-canvas">${rects.map((r, idx) => {
		const slot = colorMap.get(r.id) ?? (idx % 6);
		const picked = activeInstanceId === r.id;
		const sizeCls = (r.w < 14 || r.h < 18) ? ' is-tiny' : ((r.w < 26 || r.h < 28) ? ' is-compact' : '');
		const readout = `${r.name} · ${pctText(r.share)} · ${duration(r.value, true)} · ${tr('treeCount', { n: r.count })}`;
		return `<button type="button" class="pt-tm-tile${sizeCls}${picked ? ' is-picked' : ''}" data-pt-palette="${slot}" data-pt-pick-instance="${esc(r.id)}" data-readout="${esc(readout)}" aria-pressed="${picked}" aria-label="${esc(readout)}" style="left:${r.x.toFixed(3)}%;top:${r.y.toFixed(3)}%;width:${r.w.toFixed(3)}%;height:${r.h.toFixed(3)}%">
			<span class="pt-tm-name">${esc(r.name)}</span>
			<span class="pt-tm-meta">${esc(pctText(r.share))} · ${esc(duration(r.value))}</span>
		</button>`;
	}).join('')}</div>`;
	const legend = `<ul class="pt-tm-legend">${ranking.map((r, idx) => {
		const slot = colorMap.get(r.id) ?? (idx % 6);
		const picked = activeInstanceId === r.id;
		return `<li><button type="button" class="pt-legend-item${picked ? ' is-picked' : ''}" data-pt-pick-instance="${esc(r.id)}" aria-pressed="${picked}">
			<i class="pt-swatch" data-pt-palette="${slot}" aria-hidden="true"></i>
			<span class="pt-legend-name">${esc(r.name)}</span>
			<span class="pt-legend-share">${esc(pctText(r.share))}</span>
			<strong class="pt-legend-dur">${esc(duration(r.seconds))}</strong>
		</button></li>`;
	}).join('')}</ul>`;
	return { stage, legend };
}

function sessionsHtml(sessions, colorMap, hasAnyData, isFiltered) {
	if (!sessions.length) {
		const desc = hasAnyData && isFiltered ? tr('emptyFiltered') : tr('emptyNoData');
		const cta = hasAnyData && isFiltered
			? `<button type="button" class="ui-button" data-pt-reset>${esc(tr('resetFilters'))}</button>`
			: `<button type="button" class="ui-button primary" data-pt-go-instances>${esc(tr('goInstances'))}</button>`;
		return `<div class="pt-empty-box" data-pt-empty="true" data-state="empty">
			<div class="pt-empty-ico" aria-hidden="true">${uiIcon('clock', 20)}</div>
			<div class="pt-empty-body">
				<div class="pt-empty-title">${esc(tr('empty'))}</div>
				<p class="pt-empty-desc">${esc(desc)}</p>
				<div class="pt-empty-actions">${cta}</div>
			</div>
		</div>`;
	}
	const visible = sessions.slice(0, state.sessionLimit);
	const remaining = sessions.length - visible.length;
	return `<ul class="pt-sessions-list">${visible.map((s, idx) => {
		const slot = colorMap.get(s.paletteKey) ?? (idx % 6);
		const span = `${fmtClock(s.startedAt)} — ${fmtClock(s.endedAt)}`;
		const jumpBtn = s.instanceId
			? `<button type="button" class="pt-session-jump" data-pt-open-instance="${esc(s.instanceId)}" aria-label="${esc(tr('openInstance') + ': ' + s.instanceName)}"><span>${esc(tr('openInstance'))}</span>${uiIcon('chevron-right', 14)}</button>`
			: '';
		return `<li class="pt-session-row">
			<div class="pt-session-main">
				<i class="pt-swatch" data-pt-palette="${slot}" aria-hidden="true"></i>
				<div class="pt-session-info">
					<span class="pt-session-inst">${esc(s.instanceName)}</span>
					<span class="pt-session-time">${esc(s.day)} · ${esc(span)}</span>
				</div>
			</div>
			<div class="pt-session-right">
				<strong class="pt-session-dur">${esc(durationMono(s.seconds))}</strong>
				${jumpBtn}
			</div>
		</li>`;
	}).join('')}</ul>${remaining > 0 ? `<div class="pt-sessions-more"><button type="button" class="ui-button" data-pt-more-sessions>${esc(tr('recentMore', { n: remaining }))}</button></div>` : ''}`;
}

function collectInstances(stats, allParts) {
	const map = new Map();
	for (const p of allParts) {
		const id = instanceKeyOf(p);
		if (!map.has(id)) map.set(id, p.instanceName || p.instanceId || '—');
	}
	for (const row of (stats && stats.perInstance) || []) {
		const id = row.id || row.name;
		if (id && !map.has(id)) map.set(id, row.name || row.id);
	}
	return [...map.entries()].map(([id, name]) => ({ id, name }));
}

function renderErrorState(message) {
	return `<div class="playtime-view"><div class="page-head"><div><h1 class="page-title">${esc(SG.t('nav.playtime'))}</h1><p class="page-sub">${esc(tr('subtitle'))}</p></div></div><div class="ui-card" data-pt-error="true"><div class="content-error" data-state="error" role="alert"><div class="state-icon state-icon--danger" aria-hidden="true">!</div><div class="state-main"><div class="state-title">${esc(tr('loadFailed'))}</div><p class="state-desc">${esc(message || '')}</p><div class="state-actions"><button type="button" class="ui-button" data-pt-retry>${esc(SG.t('content.retry'))}</button></div></div></div></div></div>`;
}

async function render() {
	try {
		state.stats = await SG.api.getStats();
	} catch (e) {
		return renderErrorState(e && e.message);
	}
	const allParts = splitSessions((state.stats || {}).sessions);
	const instances = collectInstances(state.stats, allParts);
	if (state.instanceId !== 'all' && !instances.some(i => i.id === state.instanceId)) {
		state.instanceId = 'all';
	}
	const rangeButtons = ['week', '7', '30', 'month', 'custom'].map(k =>
		`<button type="button" class="pt-seg-btn" data-pt-range="${k}" aria-pressed="${state.range === k}">${esc(tr('range.' + k))}</button>`
	).join('');
	const instanceOpts = `<option value="all">${esc(tr('allInstances'))}</option>` +
		instances.map(i => `<option value="${esc(i.id)}"${state.instanceId === i.id ? ' selected' : ''}>${esc(i.name)}</option>`).join('');

	return `<div class="playtime-view">
		<div class="page-head">
			<div>
				<h1 class="page-title">${esc(SG.t('nav.playtime'))}</h1>
				<p class="page-sub">${esc(tr('subtitle'))}</p>
			</div>
		</div>

		<section class="ui-card pt-summary" id="ptSummary" aria-live="polite"></section>

		<div class="pt-filter-bar" role="region" aria-label="${esc(tr('range'))}">
			<div class="pt-filter-left">
				<div class="pt-controls" role="group" aria-label="${esc(tr('range'))}">${rangeButtons}</div>
				<div class="pt-custom" ${state.range === 'custom' ? '' : 'hidden'}>
					<label>${esc(tr('from'))} <input type="date" id="ptFrom" value="${esc(state.from)}"></label>
					<label>${esc(tr('to'))} <input type="date" id="ptTo" value="${esc(state.to)}"></label>
					<button type="button" class="ui-button" data-pt-apply>${esc(tr('apply'))}</button>
				</div>
			</div>
			<div class="pt-filter-right">
				<select id="ptInstanceFilter" class="pt-select" aria-label="${esc(tr('instanceFilter'))}">${instanceOpts}</select>
				<button type="button" class="pt-day-chip" data-pt-clear ${state.day ? '' : 'hidden'}></button>
				<button type="button" class="pt-reset-btn" id="ptResetFilter" data-pt-reset hidden>${esc(tr('resetFilters'))}</button>
				<span class="pt-range-label" id="ptRangeLabel"></span>
			</div>
			<p id="ptError" role="alert" class="pt-filter-error" hidden></p>
		</div>

		<div class="pt-main-grid">
			<section class="ui-card pt-daily-card" id="ptDailyCard">
				<div class="ui-card-head">
					<div>
						<h2>${esc(tr('dailyTitle'))}</h2>
						<p class="ui-muted">${esc(tr('dailyHint'))}</p>
					</div>
					<span class="pt-card-badge" id="ptDailyPeak"></span>
				</div>
				<div id="ptTrend"></div>
			</section>
			<section class="ui-card pt-rank-card" id="ptRankCard">
				<div class="ui-card-head">
					<div>
						<h2>${esc(tr('rankTitle'))}</h2>
						<p class="ui-muted" id="ptRankSub"></p>
					</div>
				</div>
				<div id="ptRanking"></div>
			</section>
		</div>

		<section class="ui-card pt-share-card" id="ptChartCard">
			<div class="ui-card-head">
				<div>
					<h2>${esc(tr('shareTitle'))}</h2>
					<p class="ui-muted">${esc(tr('shareHint'))}</p>
				</div>
				<p class="pt-readout" id="ptReadout" role="status"></p>
			</div>
			<div class="pt-share-body">
				<div class="pt-treemap-stage" id="ptTreemap" role="group" aria-label="${esc(tr('shareTitle'))}"></div>
				<div class="pt-treemap-legend-wrap" id="ptTreemapLegend"></div>
			</div>
		</section>

		<section class="ui-card pt-sessions-card" id="ptSessionsCard">
			<div class="ui-card-head">
				<div>
					<h2>${esc(tr('recentTitle'))}</h2>
					<p class="ui-muted" id="ptSessionsSub"></p>
				</div>
			</div>
			<div id="ptSessions"></div>
		</section>

		<details class="pt-history ui-muted">
			<summary>${esc(tr('recordingInfo'))}</summary>
			<p>${esc(tr('historyNote'))}</p>
			<p>${esc(tr('total'))}: ${esc(duration((state.stats || {}).totalPlaySeconds, true))}</p>
		</details>
	</div>`;
}

function bind(el) {
	const retryBtn = el.querySelector('[data-pt-retry]');
	if (retryBtn) {
		retryBtn.addEventListener('click', async () => {
			if (state.retrying) return;
			state.retrying = true;
			retryBtn.disabled = true;
			try {
				el.innerHTML = await render();
				bind(el);
			} finally {
				state.retrying = false;
			}
		});
		return;
	}
	if (!el.querySelector('#ptTreemap')) return;

	const rawSessions = (state.stats && state.stats.sessions) || [];
	const allParts = splitSessions(rawSessions);
	const allRanking = instanceRanking(allParts);
	const colorMap = new Map();
	allRanking.forEach((r, idx) => colorMap.set(r.id, idx % 6));

	const syncFilterControls = () => {
		el.querySelectorAll('[data-pt-range]').forEach(btn => {
			btn.setAttribute('aria-pressed', String(btn.dataset.ptRange === state.range));
		});
		const customBox = el.querySelector('.pt-custom');
		if (customBox) customBox.hidden = state.range !== 'custom';
		const sel = el.querySelector('#ptInstanceFilter');
		if (sel && sel.value !== state.instanceId) sel.value = state.instanceId;
		const clearBtn = el.querySelector('[data-pt-clear]');
		if (clearBtn) {
			clearBtn.hidden = !state.day;
			clearBtn.textContent = state.day ? `${tr('dayFilterTag', { d: state.day })} ×` : '';
		}
		const resetBtn = el.querySelector('#ptResetFilter');
		const isFiltered = state.range !== 'month' || state.instanceId !== 'all' || !!state.day;
		if (resetBtn) resetBtn.hidden = !isFiltered;
	};

	const redraw = () => {
		const now = new Date();
		const errEl = el.querySelector('#ptError');
		let range;
		try {
			range = rangeFor(state.range, now, state.from, state.to);
			if (errEl) { errEl.textContent = ''; errEl.hidden = true; }
		} catch (e) {
			if (errEl) { errEl.textContent = tr(e.message); errEl.hidden = false; }
			syncFilterControls();
			return;
		}
		syncFilterControls();

		const rangeLabelEl = el.querySelector('#ptRangeLabel');
		if (rangeLabelEl) {
			rangeLabelEl.textContent = state.day || `${dayKey(range.start)} — ${dayKey(new Date(+range.end - 1))}`;
		}

		// Parts for the selected calendar range + instance (before day sub-filter, so daily bars stay visible for clicking)
		const rangeInstParts = filterParts(allParts, { start: range.start, end: range.end, instanceId: state.instanceId });
		const activeParts = state.day ? rangeInstParts.filter(p => p.day === state.day) : rangeInstParts;

		const metrics = computeOverviewMetrics(allParts, activeParts, range, now, state.instanceId);
		const activeLabel = state.day || tr('range.' + state.range);
		const summaryEl = el.querySelector('#ptSummary');
		if (summaryEl) {
			summaryEl.innerHTML = overviewHtml(metrics, activeLabel, (state.stats || {}).totalPlaySeconds || 0);
		}

		const daily = dailyBreakdown(rangeInstParts, range.start, range.end);
		const peakSec = Math.max(0, ...daily.map(d => d.seconds));
		const peakEl = el.querySelector('#ptDailyPeak');
		if (peakEl) {
			peakEl.textContent = peakSec > 0 ? tr('dailyPeak', { v: duration(peakSec) }) : '';
			peakEl.hidden = peakSec <= 0;
		}
		const trendEl = el.querySelector('#ptTrend');
		if (trendEl) trendEl.innerHTML = dailyChartHtml(daily, state.day);

		// Ranking & treemap use activeParts (if single instance selected, still show it; user can click again to unfilter)
		const ranking = instanceRanking(activeParts);
		const rankSub = el.querySelector('#ptRankSub');
		if (rankSub) rankSub.textContent = tr('rankInstances', { n: ranking.length });
		const rankEl = el.querySelector('#ptRanking');
		if (rankEl) rankEl.innerHTML = rankingHtml(ranking, colorMap, state.instanceId);

		const tmEl = el.querySelector('#ptTreemap');
		const tmLegendEl = el.querySelector('#ptTreemapLegend');
		try {
			const tm = treemapHtml(ranking, colorMap, state.instanceId);
			if (tmEl) tmEl.innerHTML = tm.stage;
			if (tmLegendEl) tmLegendEl.innerHTML = tm.legend;
		} catch (e) {
			if (tmEl) tmEl.innerHTML = `<div class="pt-empty" role="alert">${esc(tr('drawFailed'))} ${esc(e.message)}</div>`;
			if (tmLegendEl) tmLegendEl.innerHTML = '';
		}

		const isFiltered = state.range !== 'month' || state.instanceId !== 'all' || !!state.day;
		const sessions = recentSessions(rawSessions, { start: range.start, end: range.end, instanceId: state.instanceId, day: state.day });
		const sessSub = el.querySelector('#ptSessionsSub');
		if (sessSub) sessSub.textContent = tr('recentCount', { n: sessions.length });
		const sessEl = el.querySelector('#ptSessions');
		if (sessEl) sessEl.innerHTML = sessionsHtml(sessions, colorMap, allParts.length > 0, isFiltered);
	};

	const instSel = el.querySelector('#ptInstanceFilter');
	if (instSel) {
		instSel.onchange = () => {
			state.instanceId = instSel.value || 'all';
			state.sessionLimit = INITIAL_SESSION_LIMIT;
			redraw();
		};
	}

	const hasAttr = (node, attr) => (typeof node.hasAttribute === 'function' ? node.hasAttribute(attr) : node.getAttribute(attr) != null);

	el.onclick = e => {
		const btn = e.target.closest('button');
		if (!btn) return;
		if (btn.dataset.ptRange) {
			state.range = btn.dataset.ptRange;
			state.day = null;
			state.sessionLimit = INITIAL_SESSION_LIMIT;
			if (state.range === 'custom' && !state.from) {
				const r = rangeFor('30', new Date());
				state.from = dayKey(r.start);
				state.to = dayKey(new Date());
				const fromInput = el.querySelector('#ptFrom');
				const toInput = el.querySelector('#ptTo');
				if (fromInput) fromInput.value = state.from;
				if (toInput) toInput.value = state.to;
			}
			redraw();
			return;
		}
		if (hasAttr(btn, 'data-pt-apply')) {
			const fromInput = el.querySelector('#ptFrom');
			const toInput = el.querySelector('#ptTo');
			state.from = fromInput ? fromInput.value : '';
			state.to = toInput ? toInput.value : '';
			state.day = null;
			state.sessionLimit = INITIAL_SESSION_LIMIT;
			redraw();
			return;
		}
		if (hasAttr(btn, 'data-pt-clear')) {
			state.day = null;
			state.sessionLimit = INITIAL_SESSION_LIMIT;
			redraw();
			return;
		}
		if (hasAttr(btn, 'data-pt-reset')) {
			state.range = 'month';
			state.instanceId = 'all';
			state.day = null;
			state.sessionLimit = INITIAL_SESSION_LIMIT;
			redraw();
			return;
		}
		if (btn.dataset.ptDay) {
			state.day = state.day === btn.dataset.ptDay ? null : btn.dataset.ptDay;
			state.sessionLimit = INITIAL_SESSION_LIMIT;
			redraw();
			return;
		}
		if (btn.dataset.ptPickInstance) {
			const id = btn.dataset.ptPickInstance;
			state.instanceId = state.instanceId === id ? 'all' : id;
			state.sessionLimit = INITIAL_SESSION_LIMIT;
			redraw();
			return;
		}
		if (btn.dataset.ptOpenInstance) {
			const id = btn.dataset.ptOpenInstance;
			void _selectInstance(id);
			return;
		}
		if (hasAttr(btn, 'data-pt-go-instances')) {
			_goTo('installations');
			return;
		}
		if (hasAttr(btn, 'data-pt-more-sessions')) {
			state.sessionLimit += 20;
			redraw();
		}
	};

	const read = e => {
		const c = e.target.closest('[data-readout]');
		const readoutEl = el.querySelector('#ptReadout');
		if (c && readoutEl) readoutEl.textContent = c.dataset.readout;
	};
	el.onpointerover = read;
	if (el._ptReadHandler) el.removeEventListener('focusin', el._ptReadHandler);
	el._ptReadHandler = read;
	el.addEventListener('focusin', read);

	redraw();
}

SG.playtime = { __wire, render, bind, dispose() {}, reset, core };
})(typeof window === 'undefined' ? null: window);
