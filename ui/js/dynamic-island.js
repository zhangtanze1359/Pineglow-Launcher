/* dynamic-island.js — 灵动岛状态胶囊（T-77；1s tick + 隐藏暂停 + 5 场景） */
(function (root) {
	'use strict';
	if (!root) return;
	const SG = root.SG || (root.SG = {});

	const STORAGE_KEY = 'pineglow.island.enabled';
	const HOST_ID = 'pgIslandHost';
	const TICK_MS = 1000;
	const HOVER_COLLAPSE_MS = 1200;
	const IDLE_FADE_MS = 3000;
	const DEFAULT_NOTICE_TTL_MS = 5000;
	const DEFAULT_ERROR_TTL_MS = 10000;
	const ANIM_CLASS_MS = 340;

	const PRIORITY = Object.freeze({
		error: 500,
		download: 400,
		game: 300,
		backup: 250,
		update: 200,
		notice: 100,
	});

	const NOOP = () => {};
	const DEFAULT_DEPS = Object.freeze({
		goTo: NOOP,
		pauseAllDownloads: NOOP,
		stopGame: NOOP,
		openLogs: NOOP,
		openFolder: NOOP,
		openUpdate: NOOP,
		cancelBackup: NOOP,
		getState: () => null,
		getSelectedInstanceId: () => '',
		toast: NOOP,
	});

	let D = DEFAULT_DEPS;
	let clock = {
		now: () => Date.now(),
		setInterval: (fn, ms) => setInterval(fn, ms),
		clearInterval: (id) => clearInterval(id),
		setTimeout: (fn, ms) => setTimeout(fn, ms),
		clearTimeout: (id) => clearTimeout(id),
	};

	const t = (k, vars) => (SG.t ? SG.t(k, vars) : k);

	function esc(s) {
		return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
			'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
		}[c]));
	}

	function iconSvg(name, size) {
		if (SG.icons && typeof SG.icons.svg === 'function') {
			return SG.icons.svg(name, { size: size || 14, strokeWidth: 1.6, className: 'pg-island-ico' });
		}
		return '';
	}

	function fmtDuration(sec) {
		const total = Math.max(0, Math.floor(Number(sec) || 0));
		const h = Math.floor(total / 3600);
		const m = Math.floor((total % 3600) / 60);
		const s = total % 60;
		const pad = (n) => (n < 10 ? '0' + n : String(n));
		return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
	}

	function fmtSpeed(bytesPerSec) {
		const v = Number(bytesPerSec) || 0;
		if (v <= 0) return '';
		if (v >= 1024 * 1024) return (v / (1024 * 1024)).toFixed(1) + ' MB';
		if (v >= 1024) return Math.round(v / 1024) + ' KB';
		return Math.round(v) + ' B';
	}

	function fmtEta(seconds) {
		const v = Math.max(0, Math.round(Number(seconds) || 0));
		if (v <= 0) return '';
		if (v < 60) return v + 's';
		const m = Math.floor(v / 60);
		const s = v % 60;
		return m < 60 ? `${m}m${s ? s + 's' : ''}` : `${Math.floor(m / 60)}h${m % 60}m`;
	}

	function fmtMemoryMb(mb, compact) {
		const v = Number(mb) || 0;
		if (v <= 0) return '—';
		if (v >= 1024) {
			const g = (v / 1024).toFixed(1);
			return compact ? (g + 'G') : (g + ' G');
		}
		return Math.round(v) + (compact ? 'M' : ' MB');
	}

	function truncate(text, max) {
		const s = String(text || '').replace(/\s+/g, ' ').trim();
		if (s.length <= max) return s;
		return s.slice(0, Math.max(1, max - 1)) + '…';
	}

	/* ---------------- 纯队列与优先级排序 ---------------- */
	function priorityOf(kind) {
		return Object.prototype.hasOwnProperty.call(PRIORITY, kind) ? PRIORITY[kind] : PRIORITY.notice;
	}

	function activeDownloadTasks(tasks) {
		return (Array.isArray(tasks) ? tasks : []).filter(x =>
			x && (x.status === 'queued' || x.status === 'downloading' || x.status === 'paused'));
	}

	function buildQueue(sources, nowMs) {
		const items = [];
		const now = Number.isFinite(nowMs) ? nowMs : Date.now();

		// 1. 瞬态通知与错误（过滤过期项）
		const notices = Array.isArray(sources.notices) ? sources.notices : [];
		for (const n of notices) {
			if (!n || !n.id) continue;
			if (n.expiresAt && n.expiresAt <= now) continue;
			const kind = n.kind === 'error' ? 'error' : 'notice';
			items.push({
				id: n.id,
				kind,
				priority: priorityOf(kind),
				updatedAt: n.updatedAt || 0,
				data: n,
			});
		}

		// 2. 下载任务进行中
		const dlActive = activeDownloadTasks(sources.downloads);
		if (dlActive.length > 0) {
			const pct = Math.max(0, Math.min(100, Math.round(
				dlActive.reduce((sum, x) => sum + (Number(x.progress) || 0), 0) / dlActive.length
			)));
			items.push({
				id: 'slot:download',
				kind: 'download',
				priority: PRIORITY.download,
				updatedAt: sources.downloadsUpdatedAt || 0,
				data: {
					tasks: dlActive,
					count: dlActive.length,
					progress: pct,
					runningCount: dlActive.filter(x => x.status === 'downloading' || x.status === 'queued').length,
				},
			});
		}

		// 3. 游戏启动中 / 运行中
		if (sources.game && (sources.game.phase === 'launching' || sources.game.phase === 'running')) {
			items.push({
				id: 'slot:game',
				kind: 'game',
				priority: PRIORITY.game,
				updatedAt: sources.gameUpdatedAt || 0,
				data: sources.game,
			});
		}

		// 4. 备份 / 恢复进行中
		if (sources.backup && sources.backup.active !== false) {
			items.push({
				id: 'slot:backup',
				kind: 'backup',
				priority: PRIORITY.backup,
				updatedAt: sources.backupUpdatedAt || 0,
				data: sources.backup,
			});
		}

		// 5. 更新可用
		if (sources.update && sources.update.latestVersion) {
			items.push({
				id: 'slot:update',
				kind: 'update',
				priority: PRIORITY.update,
				updatedAt: sources.updateUpdatedAt || 0,
				data: sources.update,
			});
		}

		items.sort((a, b) => (b.priority - a.priority) || (b.updatedAt - a.updatedAt));
		return items;
	}

	/* ---------------- 持久化开关 ---------------- */
	function readEnabledPref() {
		try {
			const ls = root.localStorage;
			if (!ls || typeof ls.getItem !== 'function') return true;
			const raw = ls.getItem(STORAGE_KEY);
			if (raw === '0' || raw === 'false') return false;
			return true;
		} catch (e) {
			return true;
		}
	}

	function writeEnabledPref(enabled) {
		try {
			const ls = root.localStorage;
			if (ls && typeof ls.setItem === 'function') {
				ls.setItem(STORAGE_KEY, enabled ? '1' : '0');
			}
		} catch (e) { /* ignore storage errors */ }
	}

	/* ---------------- 运行时状态 ---------------- */
	let enabled = readEnabledPref();
	let mounted = false;
	let expanded = false;
	let pinned = false;
	let hovered = false;
	let faded = false;
	let idleSince = null;
	let collapseAt = null;
	let tickTimer = null;
	let tickPaused = false;
	let collapseTimer = null;
	let animTimer = null;
	let noticeSeq = 0;
	let actionBusy = false;
	let lastRenderKey = '';
	let panelExitTimer = null;
	let wasExpanded = false;
	let lastPanelHtml = '';

	const sources = {
		downloads: [],
		downloadsUpdatedAt: 0,
		game: null,
		gameUpdatedAt: 0,
		backup: null,
		backupUpdatedAt: 0,
		update: null,
		updateUpdatedAt: 0,
		notices: [],
	};

	function pruneExpired(now) {
		if (!sources.notices.length) return false;
		const before = sources.notices.length;
		sources.notices = sources.notices.filter(n => !n.expiresAt || n.expiresAt > now);
		return sources.notices.length !== before;
	}

	function getQueue(nowMs) {
		const now = Number.isFinite(nowMs) ? nowMs : clock.now();
		pruneExpired(now);
		return buildQueue(sources, now);
	}

	function getActiveItem(nowMs) {
		const q = getQueue(nowMs);
		return q.length ? q[0] : null;
	}

	/* ---------------- 渲染纯模板 ---------------- */
	function renderItemView(item, queueCount, now) {
		const queueBadge = queueCount > 1
			? `<span class="pg-island-queue" aria-label="${esc(t('island.queueMore', { n: queueCount - 1 }))}">${esc(t('island.queueMore', { n: queueCount - 1 }))}</span>`
			: '';

		if (!item) {
			return {
				kind: 'idle',
				minimal: true,
				pillHtml: `<span class="pg-island-dot is-idle" aria-hidden="true"></span>`,
				panelHtml: '',
			};
		}

		if (item.kind === 'download') {
			const d = item.data;
			const pct = d.progress;
			const rows = d.tasks.slice(0, 4).map(task => {
				const sp = fmtSpeed(task.speedBytes || task.speed || 0);
				const eta = fmtEta(task.etaSeconds || task.eta || 0);
				const metaParts = [];
				if (sp) metaParts.push(t('island.dlSpeed', { speed: sp }));
				if (eta) metaParts.push(t('island.dlEta', { eta }));
				if (!metaParts.length) metaParts.push(task.statusLabel || (Number(task.progress || 0) + '%'));
				return `<div class="pg-island-row">
					<span class="pg-island-row-name">${esc(truncate(task.name || task.id || 'Task', 28))}</span>
					<span class="pg-island-row-meta">${esc(metaParts.join(' · '))}</span>
				</div>`;
			}).join('');
			const more = d.tasks.length > 4
				? `<div class="pg-island-more">${esc(t('island.dlMore', { n: d.tasks.length - 4 }))}</div>`
				: '';
			const leadName = d.tasks[0] ? truncate(d.tasks[0].name || d.tasks[0].id || '', 26) : '';
			return {
				kind: 'download',
				minimal: false,
				pillHtml: `<span class="pg-island-ring" style="--island-progress:${pct}%" aria-hidden="true"></span>
					<span class="pg-island-label pg-island-t">${esc(t('island.dlTitle', { n: d.count, pct }))}</span>
					<span class="pg-island-bar" aria-hidden="true"><i style="transform:scaleX(${(pct / 100).toFixed(3)})"></i></span>${queueBadge}`,
				panelHtml: `<div class="pg-island-ie-head" data-island-toggle="true">
						<span class="pg-island-ie-ico" aria-hidden="true">${iconSvg('download', 15)}</span>
						<span class="pg-island-ie-meta">
							<span class="pg-island-ie-name">${esc(t('island.dlTitle', { n: d.count, pct }))}</span>
							<span class="pg-island-ie-sub">${esc(leadName)}</span>
						</span>
						<span class="pg-island-ie-chip">${esc(t('island.dlChip'))}</span>
					</div>
					<div class="pg-island-list">${rows}${more}</div>
					<div class="pg-island-ie-actions">
						<button type="button" class="pg-island-btn" data-island-action="pause-all"${d.runningCount === 0 ? ' disabled' : ''}>${iconSvg('pause', 12)}<span>${esc(t('island.dlPauseAll'))}</span></button>
						<button type="button" class="pg-island-btn primary pg-island-btn-end" data-island-action="open-downloads">${iconSvg('download', 12)}<span>${esc(t('island.dlOpen'))}</span></button>
					</div>`,
			};
		}

		if (item.kind === 'game') {
			const g = item.data;
			const running = g.phase === 'running';
			const elapsedSec = running && g.startedAt ? Math.max(0, Math.floor((now - g.startedAt) / 1000)) : 0;
			const timeStr = fmtDuration(elapsedSec);
			const memCompact = fmtMemoryMb(g.memoryMb, true);
			const memCell = fmtMemoryMb(g.memoryMb, false);
			const fpsText = Number(g.fps) > 0 ? String(Math.round(Number(g.fps))) : '—';
			const instName = g.instanceName || g.instanceId || 'Minecraft';
			const subParts = [];
			if (g.subtitle) subParts.push(g.subtitle);
			if (g.pid > 0) subParts.push('PID ' + g.pid);
			const subText = subParts.join(' · ') || (running ? t('island.gameRunningChip') : t('island.gameLaunchingChip'));
			const pillHtml = running
				? `<span class="pg-island-ico-circle" aria-hidden="true">${iconSvg('play', 11)}</span>
					<span class="pg-island-dot is-live" aria-hidden="true"></span>
					<span class="pg-island-label">${esc(t('island.gamePlayingLabel'))}</span>
					<span class="pg-island-sep" aria-hidden="true"></span>
					<span class="pg-island-t" data-island-game-time="true">${esc(timeStr)}</span>
					${g.memoryMb > 0 ? `<span class="pg-island-sep" aria-hidden="true"></span><span class="pg-island-sub">${esc(memCompact)}</span>` : ''}${queueBadge}`
				: `<span class="pg-island-ico-circle is-launching" aria-hidden="true">${iconSvg('play', 11)}</span>
					<span class="pg-island-dot is-launching" aria-hidden="true"></span>
					<span class="pg-island-label">${esc(t('island.gameLaunching'))}</span>
					${g.subtitle ? `<span class="pg-island-sep" aria-hidden="true"></span><span class="pg-island-sub">${esc(truncate(g.subtitle, 18))}</span>` : ''}${queueBadge}`;
			return {
				kind: 'game',
				minimal: running,
				pillHtml,
				panelHtml: `<div class="pg-island-ie-head" data-island-toggle="true">
						<span class="pg-island-ie-ico" aria-hidden="true">${iconSvg('play', 15)}</span>
						<span class="pg-island-ie-meta">
							<span class="pg-island-ie-name">${esc(truncate(instName, 24))}</span>
							<span class="pg-island-ie-sub">${esc(truncate(subText, 34))}</span>
						</span>
						<span class="pg-island-ie-chip${running ? '' : ' is-warn'}">${esc(running ? t('island.gameRunningChip') : t('island.gameLaunchingChip'))}</span>
					</div>
					<div class="pg-island-ie-grid">
						<div class="pg-island-ie-cell"><small>${esc(t('island.gameDuration'))}</small><b data-island-game-elapsed="true">${esc(timeStr)}</b></div>
						<div class="pg-island-ie-cell"><small>${esc(t('island.gameMemory'))}</small><b>${esc(memCell)}</b></div>
						<div class="pg-island-ie-cell"><small>${esc(t('island.gameFps'))}</small><b>${esc(fpsText)}</b></div>
					</div>
					<div class="pg-island-ie-actions">
						<button type="button" class="pg-island-btn" data-island-action="open-logs">${iconSvg('file-text', 12)}<span>${esc(t('island.gameLogs'))}</span></button>
						<button type="button" class="pg-island-btn" data-island-action="open-folder">${iconSvg('folder', 12)}<span>${esc(t('island.gameOpenFolder'))}</span></button>
						${running ? `<button type="button" class="pg-island-btn ghost danger pg-island-btn-end" data-island-action="stop-game"><span>${esc(t('island.gameStop'))}</span></button>` : ''}
					</div>`,
			};
		}

		if (item.kind === 'backup') {
			const b = item.data;
			const isRestore = b.mode === 'restore';
			const done = Math.max(0, Number(b.done) || 0);
			const total = Math.max(0, Number(b.total) || 0);
			const pct = total > 0 ? Math.max(0, Math.min(100, Math.round((done / total) * 100))) : 35;
			const remaining = total > 0 ? Math.max(0, total - done) : 0;
			const label = total > 0
				? t(isRestore ? 'island.restoreTitle' : 'island.backupTitle', { done, total })
				: t(isRestore ? 'island.restoreIndeterminate' : 'island.backupIndeterminate');
			const curFile = b.currentFile || b.worldName || '—';
			return {
				kind: 'backup',
				minimal: false,
				pillHtml: `<span class="pg-island-bar" aria-hidden="true"><i style="transform:scaleX(${(pct / 100).toFixed(3)})"></i></span>
					<span class="pg-island-label pg-island-t">${esc(label)}</span>${queueBadge}`,
				panelHtml: `<div class="pg-island-ie-head" data-island-toggle="true">
						<span class="pg-island-ie-ico" aria-hidden="true">${iconSvg('archive', 15)}</span>
						<span class="pg-island-ie-meta">
							<span class="pg-island-ie-name">${esc(label)}</span>
							<span class="pg-island-ie-sub">${esc(truncate(curFile, 32))}</span>
						</span>
						<span class="pg-island-ie-chip">${esc(isRestore ? t('island.restoreChip') : t('island.backupChip'))}</span>
					</div>
					<div class="pg-island-kv">
						<div class="pg-island-kv-row"><span>${esc(t('island.backupCurrent'))}</span><b>${esc(truncate(curFile, 26))}</b></div>
						${total > 0 ? `<div class="pg-island-kv-row"><span>${esc(t('island.backupRemaining', { n: remaining }))}</span><b class="pg-island-t">${pct}%</b></div>` : ''}
					</div>
					<div class="pg-island-progress-track" aria-hidden="true"><i style="transform:scaleX(${(pct / 100).toFixed(3)})"></i></div>
					<div class="pg-island-ie-actions">
						${b.cancelable !== false ? `<button type="button" class="pg-island-btn ghost danger pg-island-btn-end" data-island-action="cancel-backup">${iconSvg('x', 12)}<span>${esc(t('island.backupCancel'))}</span></button>` : ''}
					</div>`,
			};
		}

		if (item.kind === 'update') {
			const u = item.data;
			const ver = String(u.latestVersion || '');
			const summary = truncate(u.notes || t('island.updateNoNotes'), 110);
			return {
				kind: 'update',
				minimal: false,
				pillHtml: `<span class="pg-island-dot is-update" aria-hidden="true"></span>
					<span class="pg-island-label">${esc(t('island.updateBadge'))}</span>
					${ver ? `<span class="pg-island-sep" aria-hidden="true"></span><span class="pg-island-t">${esc(ver)}</span>` : ''}${queueBadge}`,
				panelHtml: `<div class="pg-island-ie-head" data-island-toggle="true">
						<span class="pg-island-ie-ico" aria-hidden="true">${iconSvg('arrow-up-circle', 15)}</span>
						<span class="pg-island-ie-meta">
							<span class="pg-island-ie-name">${esc(t('island.updateTitle', { ver }))}</span>
							<span class="pg-island-ie-sub">${esc(u.currentVersion ? (u.currentVersion + ' → ' + ver) : ver)}</span>
						</span>
						<span class="pg-island-ie-chip">${esc(t('island.updateChip'))}</span>
					</div>
					<p class="pg-island-detail">${esc(summary)}</p>
					<div class="pg-island-ie-actions">
						<button type="button" class="pg-island-btn ghost" data-island-action="dismiss-update">${esc(t('island.dismiss'))}</button>
						<button type="button" class="pg-island-btn primary pg-island-btn-end" data-island-action="open-update">${esc(t('island.updateGo'))}</button>
					</div>`,
			};
		}

		if (item.kind === 'error') {
			const e = item.data;
			const title = truncate(e.title || t('island.errorTitle'), 24);
			const detail = e.detail || e.title || '';
			const hasAction = typeof e.onAction === 'function' || !!e.route;
			return {
				kind: 'error',
				minimal: false,
				pillHtml: `<span class="pg-island-dot is-error" aria-hidden="true"></span>
					<span class="pg-island-label">${esc(title)}</span>${queueBadge}`,
				panelHtml: `<div class="pg-island-ie-head" data-island-toggle="true">
						<span class="pg-island-ie-ico is-error" aria-hidden="true">${iconSvg('alert-circle', 15)}</span>
						<span class="pg-island-ie-meta">
							<span class="pg-island-ie-name">${esc(e.title || t('island.errorTitle'))}</span>
							<span class="pg-island-ie-sub">${esc(t('island.errorChip'))}</span>
						</span>
						<span class="pg-island-ie-chip is-error">${esc(t('island.errorChip'))}</span>
					</div>
					${detail && detail !== e.title ? `<p class="pg-island-detail">${esc(truncate(detail, 140))}</p>` : ''}
					<div class="pg-island-ie-actions">
						<button type="button" class="pg-island-btn ghost" data-island-action="dismiss-notice" data-notice-id="${esc(e.id)}">${esc(t('island.dismiss'))}</button>
						${hasAction ? `<button type="button" class="pg-island-btn ghost danger pg-island-btn-end" data-island-action="notice-action" data-notice-id="${esc(e.id)}">${esc(e.actionLabel || t('island.noticeOpen'))}</button>` : ''}
					</div>`,
			};
		}

		// notice（一般提示）
		const n = item.data;
		const title = truncate(n.title || '', 24);
		const detail = n.detail || n.title || '';
		const hasAction = typeof n.onAction === 'function' || !!n.route;
		return {
			kind: 'notice',
			minimal: false,
			pillHtml: `<span class="pg-island-dot is-warn" aria-hidden="true"></span>
				<span class="pg-island-label">${esc(title)}</span>${queueBadge}`,
			panelHtml: `<div class="pg-island-ie-head" data-island-toggle="true">
					<span class="pg-island-ie-ico" aria-hidden="true">${iconSvg(n.icon || 'bell', 15)}</span>
					<span class="pg-island-ie-meta">
						<span class="pg-island-ie-name">${esc(title)}</span>
						<span class="pg-island-ie-sub">${esc(t('island.noticeChip'))}</span>
					</span>
					<span class="pg-island-ie-chip">${esc(t('island.noticeChip'))}</span>
				</div>
				<p class="pg-island-detail">${esc(truncate(detail, 160))}</p>
				<div class="pg-island-ie-actions">
					<button type="button" class="pg-island-btn ghost" data-island-action="dismiss-notice" data-notice-id="${esc(n.id)}">${esc(t('island.dismiss'))}</button>
					${hasAction ? `<button type="button" class="pg-island-btn primary pg-island-btn-end" data-island-action="notice-action" data-notice-id="${esc(n.id)}">${esc(n.actionLabel || t('island.noticeOpen'))}</button>` : ''}
				</div>`,
		};
	}

	/* ---------------- DOM 挂载与更新 ---------------- */
	function syncDocFlag() {
		const docEl = root.document && root.document.documentElement;
		if (docEl && typeof docEl.setAttribute === 'function') {
			docEl.setAttribute('data-pg-island', (enabled && mounted) ? 'on' : 'off');
		}
	}

	function hostEl() {
		return root.document ? root.document.getElementById(HOST_ID) : null;
	}

	function pulseAnimating(el) {
		if (!el || !el.classList) return;
		el.classList.add('is-animating');
		if (animTimer) clock.clearTimeout(animTimer);
		animTimer = clock.setTimeout(() => {
			animTimer = null;
			const cur = hostEl();
			const island = cur && cur.querySelector('.pg-island');
			if (island && island.classList) island.classList.remove('is-animating');
		}, ANIM_CLASS_MS);
		if (animTimer && typeof animTimer.unref === 'function') animTimer.unref();
	}

	function clearCollapseTimer() {
		collapseAt = null;
		if (collapseTimer) {
			clock.clearTimeout(collapseTimer);
			collapseTimer = null;
		}
	}

	function scheduleHoverCollapse() {
		clearCollapseTimer();
		if (pinned || !expanded) return;
		collapseAt = clock.now() + HOVER_COLLAPSE_MS;
		collapseTimer = clock.setTimeout(() => {
			collapseTimer = null;
			collapseAt = null;
			if (!pinned && !hovered && expanded) {
				expanded = false;
				const h = hostEl();
				pulseAnimating(h && h.querySelector('.pg-island'));
				render();
			}
		}, HOVER_COLLAPSE_MS);
		if (collapseTimer && typeof collapseTimer.unref === 'function') collapseTimer.unref();
	}

	function render(nowMs) {
		if (!enabled || !mounted) return;
		const host = hostEl();
		if (!host) return;
		const island = host.querySelector('.pg-island');
		const trigger = host.querySelector('.pg-island-pill');
		const panel = host.querySelector('.pg-island-panel');
		if (!island || !trigger || !panel) return;

		const now = Number.isFinite(nowMs) ? nowMs : clock.now();
		const queue = getQueue(now);
		const active = queue.length ? queue[0] : null;

		if (!active) {
			if (idleSince === null) idleSince = now;
			if (!hovered && !pinned && now - idleSince >= IDLE_FADE_MS) {
				faded = true;
				expanded = false;
			}
		} else {
			idleSince = null;
			faded = false;
		}

		const view = renderItemView(active, queue.length, now);
		const isExpanded = !!(expanded && active && !faded);
		const isMinimal = !!(view.minimal && !isExpanded);

		island.setAttribute('data-kind', view.kind);
		island.setAttribute('data-expanded', isExpanded ? 'true' : 'false');
		island.setAttribute('data-pinned', pinned ? 'true' : 'false');
		island.setAttribute('data-minimal', isMinimal ? 'true' : 'false');
		island.setAttribute('data-state', faded ? 'faded' : (active ? 'active' : 'idle'));
		island.setAttribute('aria-hidden', faded ? 'true' : 'false');
		if (host.classList) {
			host.classList.toggle('is-expanded', isExpanded);
			host.classList.toggle('is-pinned', pinned);
		}

		if (island.classList) {
			island.classList.toggle('is-expanded', isExpanded);
			island.classList.toggle('is-pinned', pinned);
			island.classList.toggle('is-minimal', isMinimal);
			island.classList.toggle('is-faded', faded);
		}
		trigger.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
		trigger.setAttribute('aria-label', t('island.ariaLabel'));
		// N-01: keep the panel mounted for a short exit beat when collapsing, then hide it.
		if (isExpanded) {
			if (panelExitTimer) { clock.clearTimeout(panelExitTimer); panelExitTimer = null; }
			if (island.classList) island.classList.remove('is-collapsing');
			panel.hidden = false;
		} else if (wasExpanded && !panel.hidden) {
			if (island.classList) island.classList.add('is-collapsing');
			if (!panelExitTimer) {
				panelExitTimer = clock.setTimeout(() => {
					panelExitTimer = null;
					const h = hostEl();
					const cur = h && h.querySelector('.pg-island');
					const curPanel = h && h.querySelector('.pg-island-panel');
					if (!cur || !curPanel) return;
					if (cur.classList && cur.classList.contains('is-expanded')) return;
					curPanel.hidden = true;
					if (cur.classList) cur.classList.remove('is-collapsing');
				}, 120);
				if (panelExitTimer && typeof panelExitTimer.unref === 'function') panelExitTimer.unref();
			}
		} else if (!panelExitTimer) {
			panel.hidden = true;
		}
		wasExpanded = isExpanded;

		// 避免仅运行时间变化时重建按钮 DOM 导致点击丢失
		const renderKey = `${view.kind}|${isExpanded}|${view.pillHtml}|${view.panelHtml}`;
		if (renderKey !== lastRenderKey) {
			const contentChanged = lastRenderKey !== '' && isExpanded && lastPanelHtml !== view.panelHtml;
			trigger.innerHTML = view.pillHtml;
			panel.innerHTML = view.panelHtml;
			lastRenderKey = renderKey;
			lastPanelHtml = view.panelHtml;
			if (contentChanged && panel.classList) {
				panel.classList.remove('is-swapping');
				void panel.offsetWidth;
				panel.classList.add('is-swapping');
			}
		}
	}

	/* ---------------- 动作分派 ---------------- */
	async function handleAction(action, btn) {
		if (!action || actionBusy) return;
		if (action === 'open-downloads') {
			collapse();
			D.goTo('downloads');
			return;
		}
		if (action === 'pause-all') {
			const dlActive = activeDownloadTasks(sources.downloads)
				.filter(x => x.status === 'downloading' || x.status === 'queued');
			if (!dlActive.length) return;
			actionBusy = true;
			if (btn) btn.disabled = true;
			try {
				if (D.pauseAllDownloads !== NOOP) {
					await D.pauseAllDownloads(dlActive);
				} else if (SG.api && typeof SG.api.pauseDownload === 'function') {
					for (const task of dlActive) {
						await SG.api.pauseDownload(task.id);
					}
				}
			} catch (err) {
				notify({ kind: 'error', title: (err && err.message) || t('island.errorTitle') });
			} finally {
				actionBusy = false;
				if (btn && btn.isConnected !== false) btn.disabled = false;
			}
			return;
		}
		if (action === 'stop-game') {
			const g = sources.game;
			if (!g || !g.instanceId) return;
			actionBusy = true;
			if (btn) btn.disabled = true;
			try {
				await D.stopGame(g.instanceId);
			} finally {
				actionBusy = false;
				if (btn && btn.isConnected !== false) btn.disabled = false;
			}
			return;
		}
		if (action === 'open-logs') {
			const g = sources.game;
			const instId = (g && g.instanceId) || D.getSelectedInstanceId() || '';
			collapse();
			D.openLogs(instId);
			return;
		}
		if (action === 'open-folder') {
			const g = sources.game;
			const instId = (g && g.instanceId) || D.getSelectedInstanceId() || '';
			collapse();
			await D.openFolder(instId);
			return;
		}
		if (action === 'open-update') {
			const u = sources.update;
			collapse();
			D.openUpdate(u);
			return;
		}
		if (action === 'dismiss-update') {
			setUpdateState(null);
			collapse();
			return;
		}
		if (action === 'cancel-backup') {
			const b = sources.backup;
			if (!b) return;
			actionBusy = true;
			if (btn) btn.disabled = true;
			try {
				if (typeof b.onCancel === 'function') {
					await b.onCancel(b);
				} else {
					await D.cancelBackup(b);
				}
			} finally {
				actionBusy = false;
				if (btn && btn.isConnected !== false) btn.disabled = false;
			}
			return;
		}
		if (action === 'dismiss-notice') {
			const id = btn && btn.getAttribute ? btn.getAttribute('data-notice-id') : '';
			if (id) dismiss(id);
			return;
		}
		if (action === 'notice-action') {
			const id = btn && btn.getAttribute ? btn.getAttribute('data-notice-id') : '';
			const found = sources.notices.find(n => n.id === id);
			collapse();
			if (found) {
				dismiss(id);
				if (typeof found.onAction === 'function') found.onAction(found);
				else if (found.route) D.goTo(found.route);
			}
		}
	}

	/* ---------------- 统一 1s tick + 页面隐藏暂停 ---------------- */
	function tick(nowMs) {
		if (!enabled || !mounted) return;
		const now = Number.isFinite(nowMs) ? nowMs : clock.now();
		if (collapseAt !== null && !pinned && !hovered && now >= collapseAt) {
			clearCollapseTimer();
			expanded = false;
		}
		render(now);
	}

	function startTick() {
		if (tickTimer || !enabled || !mounted) return;
		if (root.document && root.document.hidden) {
			tickPaused = true;
			return;
		}
		tickPaused = false;
		tickTimer = clock.setInterval(() => tick(), TICK_MS);
		if (tickTimer && typeof tickTimer.unref === 'function') tickTimer.unref();
	}

	function stopTick() {
		if (tickTimer) {
			clock.clearInterval(tickTimer);
			tickTimer = null;
		}
	}

	function onVisibilityChange() {
		if (!enabled || !mounted) return;
		if (root.document && root.document.hidden) {
			tickPaused = true;
			stopTick();
		} else {
			tickPaused = false;
			startTick();
			tick();
		}
	}

	function onDocumentClick(e) {
		if (!expanded && !pinned) return;
		const host = hostEl();
		if (!host) return;
		const target = e && e.target;
		if (target && typeof host.contains === 'function' && host.contains(target)) return;
		pinned = false;
		expanded = false;
		clearCollapseTimer();
		pulseAnimating(host.querySelector('.pg-island'));
		render();
	}

	function onDocumentKeydown(e) {
		if (e && e.key === 'Escape' && (expanded || pinned)) {
			pinned = false;
			expanded = false;
			clearCollapseTimer();
			render();
		}
	}

	/* ---------------- 挂载 / 卸载 / 开关 ---------------- */
	function mount() {
		if (!enabled || !root.document || !root.document.body) return null;
		let host = hostEl();
		if (!host) {
			host = root.document.createElement('div');
			host.id = HOST_ID;
			host.className = 'pg-island-host';
			host.innerHTML = `<aside class="pg-island" role="region" aria-label="${esc(t('island.ariaLabel'))}" data-kind="idle" data-expanded="false" data-pinned="false" data-minimal="false" data-state="idle">
				<button type="button" class="pg-island-pill" aria-expanded="false" aria-label="${esc(t('island.ariaLabel'))}"></button>
				<div class="pg-island-panel" hidden></div>
			</aside>`;
			/* L-02：优先挂到顶栏独立岛槽，避免 fixed 居中悬浮压住 7 项导航文字。 */
			const slot = root.document.getElementById('islandSlot');
			if (slot && typeof slot.appendChild === 'function') slot.appendChild(host);
			else root.document.body.appendChild(host);

			const island = host.querySelector('.pg-island');
			if (island) {
				island.addEventListener('mouseenter', () => {
					if (faded) return;
					hovered = true;
					clearCollapseTimer();
					if (!expanded && getActiveItem()) {
						expanded = true;
						pulseAnimating(island);
						render();
					}
				});
				island.addEventListener('mouseleave', () => {
					hovered = false;
					if (!pinned && expanded) scheduleHoverCollapse();
				});
			}

			host.addEventListener('click', (e) => {
				const target = e && e.target;
				const actionBtn = target && typeof target.closest === 'function'
					? target.closest('[data-island-action]')
					: null;
				if (actionBtn) {
					if (typeof e.stopPropagation === 'function') e.stopPropagation();
					void handleAction(actionBtn.getAttribute('data-island-action'), actionBtn);
					return;
				}
				const pillBtn = target && typeof target.closest === 'function'
					? (target.closest('.pg-island-pill') || target.closest('[data-island-toggle]'))
					: (target && target.className && String(target.className).includes('pg-island-pill') ? target : null);
				if (pillBtn) {
					if (typeof e.stopPropagation === 'function') e.stopPropagation();
					togglePin();
				}
			});
		}

		if (!mounted) {
			mounted = true;
			lastRenderKey = '';
			if (!getActiveItem()) {
				// 冷启无事件时不展示占位胶囊，直接淡出待命，仅在真实事件到达时显现
				faded = true;
				idleSince = clock.now() - IDLE_FADE_MS;
			} else {
				faded = false;
				idleSince = null;
			}
			root.document.addEventListener('visibilitychange', onVisibilityChange);
			root.document.addEventListener('click', onDocumentClick);
			root.document.addEventListener('keydown', onDocumentKeydown);
			startTick();
		}
		syncDocFlag();
		render();
		return host;
	}

	function unmount() {
		stopTick();
		clearCollapseTimer();
		if (animTimer) { clock.clearTimeout(animTimer); animTimer = null; }
		if (panelExitTimer) { clock.clearTimeout(panelExitTimer); panelExitTimer = null; }
		if (mounted && root.document) {
			root.document.removeEventListener('visibilitychange', onVisibilityChange);
			root.document.removeEventListener('click', onDocumentClick);
			root.document.removeEventListener('keydown', onDocumentKeydown);
		}
		const host = hostEl();
		if (host && typeof host.remove === 'function') host.remove();
		else if (host && host.parentNode) host.parentNode.removeChild(host);
		mounted = false;
		expanded = false;
		pinned = false;
		hovered = false;
		tickPaused = false;
		lastRenderKey = '';
		wasExpanded = false;
		lastPanelHtml = '';
		syncDocFlag();
	}

	function setEnabled(next) {
		const flag = !!next;
		enabled = flag;
		writeEnabledPref(flag);
		if (!flag) {
			unmount();
		} else {
			const hasActive = !!getActiveItem();
			faded = !hasActive;
			idleSince = hasActive ? null : (clock.now() - IDLE_FADE_MS);
			mount();
		}
		return enabled;
	}

	function isEnabled() {
		return enabled;
	}

	/* ---------------- 交互控制 API ---------------- */
	function expand(pinIt) {
		if (!enabled || !mounted) return false;
		if (!getActiveItem()) return false;
		clearCollapseTimer();
		faded = false;
		expanded = true;
		if (pinIt === true) pinned = true;
		const h = hostEl();
		pulseAnimating(h && h.querySelector('.pg-island'));
		render();
		return true;
	}

	function collapse() {
		clearCollapseTimer();
		pinned = false;
		if (!expanded) return;
		expanded = false;
		const h = hostEl();
		pulseAnimating(h && h.querySelector('.pg-island'));
		render();
	}

	function togglePin() {
		if (!enabled || !mounted) return false;
		if (!getActiveItem()) return false;
		clearCollapseTimer();
		if (pinned) {
			pinned = false;
			expanded = false;
		} else {
			pinned = true;
			expanded = true;
			faded = false;
		}
		const h = hostEl();
		pulseAnimating(h && h.querySelector('.pg-island'));
		render();
		return pinned;
	}

	/* ---------------- 五场景数据源写入 API ---------------- */
	function setDownloadTasks(tasks) {
		sources.downloads = Array.isArray(tasks) ? tasks.slice() : [];
		sources.downloadsUpdatedAt = clock.now();
		if (activeDownloadTasks(sources.downloads).length > 0) {
			faded = false;
			idleSince = null;
		}
		render();
	}

	function setGameState(info) {
		if (!info || (info.phase !== 'launching' && info.phase !== 'running')) {
			sources.game = null;
			sources.gameUpdatedAt = clock.now();
			render();
			return;
		}
		const prev = sources.game;
		const startedAt = info.phase === 'running'
			? (Number(info.startedAt) || (prev && prev.phase === 'running' && prev.instanceId === info.instanceId ? prev.startedAt : clock.now()))
			: 0;
		sources.game = {
			phase: info.phase,
			instanceId: String(info.instanceId || ''),
			instanceName: String(info.instanceName || info.instanceId || 'Minecraft'),
			subtitle: String(info.subtitle || ''),
			pid: Number(info.pid) || 0,
			memoryMb: Number(info.memoryMb) || 0,
			fps: Number(info.fps) || 0,
			startedAt,
		};
		sources.gameUpdatedAt = clock.now();
		faded = false;
		idleSince = null;
		render();
	}

	function setUpdateState(info) {
		if (!info || !info.latestVersion) {
			sources.update = null;
		} else {
			sources.update = {
				latestVersion: String(info.latestVersion),
				currentVersion: String(info.currentVersion || ''),
				notes: String(info.notes || ''),
				publishedAt: String(info.publishedAt || ''),
				releaseNotesUrl: String(info.releaseNotesUrl || ''),
			};
			faded = false;
			idleSince = null;
		}
		sources.updateUpdatedAt = clock.now();
		render();
	}

	function setBackupState(info) {
		if (!info || info.active === false) {
			sources.backup = null;
		} else {
			sources.backup = {
				active: true,
				mode: info.mode === 'restore' ? 'restore' : 'backup',
				done: Math.max(0, Number(info.done) || 0),
				total: Math.max(0, Number(info.total) || 0),
				currentFile: String(info.currentFile || info.worldName || ''),
				instanceId: String(info.instanceId || ''),
				updateId: Number(info.updateId) || 0,
				cancelable: info.cancelable !== false,
				onCancel: typeof info.onCancel === 'function' ? info.onCancel : null,
			};
			faded = false;
			idleSince = null;
		}
		sources.backupUpdatedAt = clock.now();
		render();
	}

	function notify(input) {
		if (!input) return '';
		const obj = typeof input === 'string' ? { title: input } : input;
		const text = String(obj.title || obj.message || '').trim();
		if (!text) return '';
		const kind = obj.kind === 'error' ? 'error' : 'notice';
		const now = clock.now();
		const id = obj.id ? String(obj.id) : (`n-${++noticeSeq}`);
		const ttl = obj.ttlMs === 0 ? 0 : (Number(obj.ttlMs) > 0 ? Number(obj.ttlMs) : (kind === 'error' ? DEFAULT_ERROR_TTL_MS : DEFAULT_NOTICE_TTL_MS));
		const entry = {
			id,
			kind,
			title: text,
			detail: String(obj.detail || text),
			icon: obj.icon ? String(obj.icon) : '',
			actionLabel: obj.actionLabel ? String(obj.actionLabel) : '',
			route: obj.route ? String(obj.route) : '',
			onAction: typeof obj.onAction === 'function' ? obj.onAction : null,
			updatedAt: now,
			expiresAt: ttl > 0 ? now + ttl : 0,
		};
		const idx = sources.notices.findIndex(x => x.id === id);
		if (idx >= 0) sources.notices[idx] = entry;
		else sources.notices.push(entry);
		// 队列上限保护（防内存增长）
		if (sources.notices.length > 20) {
			sources.notices.splice(0, sources.notices.length - 20);
		}
		faded = false;
		idleSince = null;
		render(now);
		return id;
	}

	function dismiss(id) {
		if (!id) return false;
		const before = sources.notices.length;
		sources.notices = sources.notices.filter(x => x.id !== id);
		const changed = sources.notices.length !== before;
		if (changed) {
			if (!getActiveItem()) {
				expanded = false;
				pinned = false;
				idleSince = clock.now();
			}
			render();
		}
		return changed;
	}

	function clearAll() {
		sources.downloads = [];
		sources.game = null;
		sources.backup = null;
		sources.update = null;
		sources.notices = [];
		expanded = false;
		pinned = false;
		clearCollapseTimer();
		idleSince = clock.now();
		faded = false;
		lastRenderKey = '';
		render();
	}

	function refreshLocale() {
		lastRenderKey = '';
		const host = hostEl();
		const island = host && host.querySelector('.pg-island');
		if (island) island.setAttribute('aria-label', t('island.ariaLabel'));
		render();
	}

	function wire(deps) {
		if (!deps) return;
		const next = { ...DEFAULT_DEPS };
		for (const key of Object.keys(DEFAULT_DEPS)) {
			if (typeof deps[key] === 'function') next[key] = deps[key];
		}
		D = Object.freeze(next);
	}

	function configure(opts) {
		if (!opts || typeof opts !== 'object') return;
		if (opts.clock) {
			const wasRunning = !!tickTimer;
			stopTick();
			clock = { ...clock, ...opts.clock };
			if (wasRunning) startTick();
		}
	}

	SG.island = {
		mount,
		unmount,
		__wire: wire,
		__configure: configure,
		isEnabled,
		setEnabled,
		expand,
		collapse,
		togglePin,
		isExpanded: () => expanded,
		isPinned: () => pinned,
		isFaded: () => faded,
		isMounted: () => mounted,
		isTickRunning: () => !!tickTimer,
		isTickPaused: () => tickPaused,
		tick,
		setDownloadTasks,
		setGameState,
		setUpdateState,
		setBackupState,
		notify,
		dismiss,
		clearAll,
		refreshLocale,
		getActiveItem,
		getQueue,
		getSnapshot: () => ({
			enabled,
			mounted,
			expanded,
			pinned,
			hovered,
			faded,
			tickRunning: !!tickTimer,
			tickPaused,
			active: getActiveItem(),
			queue: getQueue(),
		}),
		core: {
			STORAGE_KEY,
			TICK_MS,
			HOVER_COLLAPSE_MS,
			IDLE_FADE_MS,
			PRIORITY,
			priorityOf,
			buildQueue,
			activeDownloadTasks,
			fmtDuration,
			fmtSpeed,
			fmtEta,
			fmtMemoryMb,
			renderItemView,
		},
	};

	if (typeof module === 'object' && module.exports) {
		module.exports = SG.island;
	}
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null));
