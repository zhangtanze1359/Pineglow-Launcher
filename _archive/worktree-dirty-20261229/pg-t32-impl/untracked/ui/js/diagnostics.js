(function (root) {
'use strict';
const SG = root.SG;
if (!SG) return;
let t, esc, uiIcon, uiText, toast, openModal, closeModal, appConfirm, registerModalAborter, unregisterModalAborter;
let bindSettings, renderSettings, invalidate, extractApiErrorMessage, getInstanceLastExitCode, isSafeGraphicsFixPath, getState, getSelectedInstanceId;
function wire(deps) {
	t = deps.t; esc = deps.esc; uiIcon = deps.uiIcon; uiText = deps.uiText; toast = deps.toast;
	openModal = deps.openModal; closeModal = deps.closeModal; appConfirm = deps.appConfirm;
	registerModalAborter = deps.registerModalAborter; unregisterModalAborter = deps.unregisterModalAborter;
	bindSettings = deps.bindSettings; renderSettings = deps.renderSettings; invalidate = deps.invalidate;
	extractApiErrorMessage = deps.extractApiErrorMessage; getInstanceLastExitCode = deps.getInstanceLastExitCode; isSafeGraphicsFixPath = deps.isSafeGraphicsFixPath;
	getState = deps.getState; getSelectedInstanceId = deps.getSelectedInstanceId;
}

/* ================================================================
   AI 诊断错误码显式映射（Gate R2 修复 P1-2）
   snake_case 后端错误码 → camelCase i18n 键。禁止直接拼字符串。
   ================================================================ */
function mapAiErrorCodeToI18nKey(code) {
	const map = {
		ai_auth_failed: 'diag.err.aiAuthFailed',
		ai_rate_limited: 'diag.err.aiRateLimited',
		ai_timeout: 'diag.err.aiTimeout',
		ai_response_too_large: 'diag.err.aiResponseTooLarge',
		ai_invalid_content_type: 'diag.err.aiInvalidContentType',
		ai_invalid_response: 'diag.err.aiInvalidResponse',
		ai_service_error: 'diag.err.aiServiceError',
		ai_cancelled: 'diag.err.aiCancelled',
		endpoint_not_allowed: 'diag.err.endpointNotAllowed',
		confirmation_required: 'diag.err.confirmationRequired',
		unsupported_protocol: 'diag.err.unsupportedProtocol',
		invalid_response_format: 'diag.err.aiInvalidResponse',
		ai_unavailable: 'diag.err.aiServiceError',
	};
	return Object.prototype.hasOwnProperty.call(map, code || '') ? map[code] : null;
}

/* ================================================================
   AI endpoint allowlist 前端镜像（Gate R2 修复 P1-3）
   与后端 AiEndpointPolicy 保持一致；用于 settings 页与确认面板的 UI 提示。
   ================================================================ */
const AI_ENDPOINT_ALLOWLIST_FRONTEND = ['https://api.deepseek.com/v1', 'https://api.minimaxi.com/v1'];
function isFrontendEndpointAllowed(baseUrl) {
	if (!baseUrl || typeof baseUrl !== 'string') return false;
	const normalized = baseUrl.trim().replace(/\/+$/, '');
	return AI_ENDPOINT_ALLOWLIST_FRONTEND.indexOf(normalized) !== -1;
}

/* 当前选中的 AI provider（仅显示名 + 模型，不暴露 API Key） */
function getActiveAiProviderInfo() {
	try {
		const cfg = (typeof getState() !== 'undefined' && getState() && getState().config) ? getState().config : (window.STATE && window.STATE.config) || null;
		if (!cfg) return { name: '—', model: '—', allowed: false, configured: false };
		const list = cfg.aiProviders || [];
		const cur = list.find(p => p.id === cfg.selectedAiProviderId);
		if (!cur) return { name: '—', model: '—', allowed: false, configured: false };
		return {
			name: cur.name || '—',
			model: cur.model || '—',
			allowed: isFrontendEndpointAllowed(cur.baseUrl),
			configured: !!(cur.baseUrl && cur.baseUrl.trim()),
		};
	} catch (_) {
		return { name: '—', model: '—', allowed: false, configured: false };
	}
}
/* ================================================================
   AI 提供商管理（多提供商预设）
   ================================================================ */
const AI_PRESETS = {
	deepseek: { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
	minimax_cn: { name: 'MiniMax（中国区）', baseUrl: 'https://api.minimaxi.com/v1', model: 'MiniMax-M3' },
	openai:   { name: 'OpenAI',   baseUrl: 'https://api.openai.com/v1',   model: 'gpt-4o-mini' },
	qwen:     { name: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
	zhipu:    { name: '智谱',     baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash' },
	ollama:   { name: 'Ollama',   baseUrl: 'http://localhost:11434/v1',   model: 'llama3.1' },
};


function aiActiveProvider(cfg) {
	const list = cfg.aiProviders || [];
	return list.find(p => p.id === cfg.selectedAiProviderId) || null;
}

function makeAiProviderId() {
	return 'ai-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

function openAiManage() {
	const cfg = getState().config || {};
	const list = cfg.aiProviders || [];
	const rows = list.length ? list.map(p => {
		const active = p.id === cfg.selectedAiProviderId;
		const supported = isFrontendEndpointAllowed(p.baseUrl);
		const unsupportedBadge = supported ? '' : ' <span class="ai-unsupported">' + esc(t('diag.safetyModeBlocked') || t('diag.safetyModeNotice')) + '</span>';
		const activeBtn = active ? '' : (supported
			? `<button class="modal-btn ghost small" data-act="active">${esc(t('set.aiSetActive'))}</button>`
			: `<button class="modal-btn ghost small" data-act="active" disabled title="${esc(t('diag.safetyModeBlocked') || t('diag.safetyModeNotice'))}">${esc(t('set.aiSetActive'))}</button>`);
		return `
			<div class="ai-row" data-id="${esc(p.id)}">
				<div class="ai-info">
					<div class="ai-name">${esc(p.name)}${active ? ' <span class="ai-active">' + esc(t('set.aiActive')) + '</span>' : ''}${unsupportedBadge}</div>
					<div class="ai-sub">${esc(p.baseUrl || '—')} · ${esc(p.model || '—')} · ${p.keyConfigured ? '🔑' : ''}</div>
				</div>
				<div class="ai-actions">
					<button class="modal-btn ghost small" data-act="edit">${esc(t('set.aiEdit'))}</button>
					${activeBtn}
					<button class="modal-btn ghost small danger" data-act="del">${esc(t('set.aiDelete'))}</button>
				</div>
			</div>`;
	}).join('') : `<div class="ai-empty">${esc(t('set.aiNoProviders'))}</div>`;

	openModal(`
		<div class="modal-title">${esc(t('set.aiSection'))}</div>
		<div class="page-sub">${esc(t('set.aiEnableDesc'))}</div>
		<div class="ai-list">${rows}</div>
		<div class="modal-actions">
			<button class="modal-btn ghost" id="aiClose">${esc(t('common.close'))}</button>
			<button class="modal-btn primary" id="aiAdd">${esc(t('set.aiAdd'))}</button>
		</div>`);

	document.getElementById('aiClose').onclick = closeModal;
	document.getElementById('aiAdd').onclick = () => openAiEditor(null);
	document.querySelectorAll('.ai-row').forEach(row => {
		const id = row.dataset.id;
		row.querySelector('[data-act="edit"]').onclick = () => {
			const p = (getState().config.aiProviders || []).find(x => x.id === id);
			if (p) openAiEditor(p);
		};
		const activeBtn = row.querySelector('[data-act="active"]');
		if (activeBtn) activeBtn.onclick = async () => {
			await saveAiProviders({ selectedAiProviderId: id });
			addRowRefresh();
		};
		const delBtn = row.querySelector('[data-act="del"]');
		if (delBtn) delBtn.onclick = async () => {
			if (!(await appConfirm({ message: t('set.aiDeleteConfirm'), confirmLabel: t('common.delete'), danger: true }))) return;
			const rest = (getState().config.aiProviders || []).filter(x => x.id !== id);
			await saveAiProviders({ aiProviders: rest, selectedAiProviderId: id === getState().config.selectedAiProviderId ? '' : getState().config.selectedAiProviderId });
			addRowRefresh();
		};
	});
}

function openAiEditor(profile) {
	const cfg = getState().config || {};
	const isNew = !profile;
	const p = profile || { id: makeAiProviderId(), name: '', baseUrl: '', model: '', apiKey: '' };
	const presets = Object.entries(AI_PRESETS).map(([k, v]) => {
		const fill = v.baseUrl === p.baseUrl && v.model === p.model;
		const supported = isFrontendEndpointAllowed(v.baseUrl);
		const label = supported ? esc(v.name) : `${esc(v.name)} (${esc(t('diag.safetyModeBlocked') || t('diag.safetyModeNotice'))})`;
		return `<option value="${k}" ${fill ? 'selected' : ''}${supported ? '' : ' disabled'}>${label}</option>`;
	}).join('') + `<option value="_custom">${esc(t('set.aiPresetCustom'))}</option>`;

	openModal(`
		<div class="modal-title">${isNew ? esc(t('set.aiAdd')) : esc(t('set.aiEdit'))}</div>
		<div class="modal-field"><span class="modal-label">${esc(t('set.aiNameName'))}</span><input class="modal-input" id="aiName" value="${esc(p.name)}" placeholder="DeepSeek"></div>
		<div class="modal-field"><span class="modal-label">${esc(t('set.aiPresetName'))}</span><select class="modal-input" id="aiPreset">${presets}</select></div>
		<div class="modal-field"><span class="modal-label">${esc(t('set.aiUrlName'))}</span><input class="modal-input" id="aiUrl" value="${esc(p.baseUrl)}" placeholder="https://api.deepseek.com/v1"></div>
		<div class="modal-field"><span class="modal-label">${esc(t('set.aiModelName'))}</span><input class="modal-input" id="aiModel" value="${esc(p.model)}" placeholder="deepseek-chat"></div>
		<div class="modal-field"><span class="modal-label">${esc(t('set.aiKeyName'))}</span><input class="modal-input" id="aiKey" type="password" placeholder="${isNew ? esc(t('set.aiKeyForNew')) : esc(t('set.aiKeyPlaceholder'))}"></div>
		<div class="modal-actions">
			<button class="modal-btn ghost" id="aiCancel">${esc(t('common.cancel'))}</button>
			<button class="modal-btn primary" id="aiOk">${esc(t('common.save'))}</button>
		</div>`);

	const sel = document.getElementById('aiPreset');
	sel.addEventListener('change', () => {
		const key = sel.value;
		if (key === '_custom' || !AI_PRESETS[key]) return;
		const pr = AI_PRESETS[key];
		document.getElementById('aiName').value = pr.name;
		document.getElementById('aiUrl').value = pr.baseUrl;
		document.getElementById('aiModel').value = pr.model;
	});

	document.getElementById('aiCancel').onclick = closeModal;
	document.getElementById('aiOk').onclick = async () => {
		const name = document.getElementById('aiName').value.trim();
		const baseUrl = document.getElementById('aiUrl').value.trim();
		const model = document.getElementById('aiModel').value.trim();
		const apiKey = document.getElementById('aiKey').value;
		if (!name || !baseUrl) { toast(t('set.aiNameRequired')); return; }
		const isAllowed = isFrontendEndpointAllowed(baseUrl);
		const cur = (getState().config.aiProviders || []).slice();
		const existingP = cur.find(x => x.id === p.id);
		const item = { id: p.id, name, baseUrl, model, keyConfigured: apiKey ? true : !!(existingP && existingP.keyConfigured) };
		if (apiKey) item.apiKey = apiKey;
		const idx = cur.findIndex(x => x.id === p.id);
		if (idx >= 0) cur[idx] = item; else cur.push(item);
		let selId = getState().config.selectedAiProviderId || '';
		if (!selId && isAllowed) selId = item.id;
		await saveAiProviders({ aiProviders: cur, selectedAiProviderId: selId });
		if (!isAllowed) {
			toast(t('diag.safetyModeBlocked') || t('diag.safetyModeNotice'));
		}
		addRowRefresh();
	};
}

async function saveAiProviders(extra) {
	const cfg = getState().config || {};
	const payload = Object.assign({
		aiProviders: cfg.aiProviders || [],
		selectedAiProviderId: cfg.selectedAiProviderId || '',
	}, extra || {});
	try {
		const res = await SG.api.updateConfig(payload);
		if (res && res.config) Object.assign(getState().config, res.config);
		else Object.assign(getState().config, payload);
		toast(t('set.aiSaved'));
		invalidate('settings');
		const v = document.getElementById('view-settings');
		if (v) { v.innerHTML = await renderSettings(); bindSettings(v); }
	} catch (err) { toast(t('set.aiSaveFailed') + (err.message || t('common.unknownError'))); }
}

function addRowRefresh() { openAiManage(); }


/* 顶栏「恢复区」：优先打开当前选中实例的恢复区；没有选中实例时给明确提示。 */
function openRecoveryForSelected() {
	const inst = (getState() && getState().instances || []).find(i => i.id === getSelectedInstanceId());
	if (!inst) { toast(uiText('先选择一个实例', 'Select an instance first')); return; }
	openRecoveryPanel(inst);
}
/* MR04：恢复区面板 —— 列出可还原的移除操作，并逐项恢复 */
async function openRecoveryPanel(inst, drawer = true, context) {
 const embedded=!!(drawer&&context);
 const requestGeneration=embedded?(context.recoverySeq=(context.recoverySeq||0)+1):0;
 const stillHere=()=>!embedded||context.alive()&&context.recoverySeq===requestGeneration&&document.getElementById('modRecoveryBody')&&!document.getElementById('modRecoveryBody').hidden;
 if(!stillHere())return;
	const fmtStamp = (v) => { try { return v ? new Date(v).toLocaleString() : '—'; } catch (e) { return '—'; } };
	const fmtSize = (n) => {
		const b = Number(n) || 0;
		if (b < 1024) return b + ' B';
		if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
		return (b / 1048576).toFixed(1) + ' MB';
	};
 const panelHtml=`
		<div class="drawer-head" ${embedded?'hidden':''}>
			<div>
				<div class="modal-title">${esc(t('recovery.title', { name: inst.name }))}</div>
				<div class="page-sub">${esc(uiText('删除不会清空文件，恢复后原样回到实例。', 'Delete does not erase files; restore puts the instance back.'))}</div>
			</div>
			<button class="ui-button drawer-close" id="rX" type="button" aria-label="${esc(t('common.close'))}">${uiIcon('close')}</button>
		</div>
		<div style="font-size:12px;color:var(--muted,#8b91a1);margin-top:6px" id="recoveryIntro"></div>
		<div id="recoveryContent" style="margin-top:10px"><div class="loading-state">${esc(t('common.loading'))}</div></div>
		<div class="modal-actions" ${embedded?'hidden':''}><button class="modal-btn primary" id="rClose">${esc(t('common.done'))}</button></div>`;
 if(embedded)document.getElementById('modRecoveryBody').innerHTML=panelHtml;else openModal(panelHtml);
	if (drawer) document.getElementById('modalHost').dataset.drawer = 'true';
	document.getElementById('rClose').onclick = closeModal;
	document.getElementById('rX')?.addEventListener('click', closeModal);
	const content = document.getElementById('recoveryContent');
	if (!content) return;
	let data;
	try {
		data = await SG.api.listRecoveries(inst.id);
        if(!stillHere())return;
	} catch (err) {
        if(!stillHere())return;
		content.innerHTML = `
			<div class="empty-state" style="padding:20px;text-align:left;gap:10px">
				<div style="font-size:13px;line-height:1.7">${esc(t('recovery.queryFailed'))}${esc((err && err.message) || t('common.unknownError'))}</div>
				<button class="modal-btn primary retry-action" id="rRetry">${esc(t('recovery.queryRetry'))}</button>
			</div>`;
		const retry = document.getElementById('rRetry');
		if (retry) { retry.onclick = () => { openRecoveryPanel(inst, drawer, context); }; retry.focus(); }
		return;
	}
	const intro = document.getElementById('recoveryIntro');
	if (intro) intro.textContent = t('recovery.intro', { days: (data && data.retentionDays) || 30 });
	const ops = (data && data.recoveries) || [];
 if(embedded)context.onCount(ops.length);
	if (!ops.length) {
		content.innerHTML = `<div class="empty-state" style="padding:28px">${esc(t('recovery.empty'))}</div>`;
		return;
	}
	const stateText = (s) => t('recovery.status.' + (s || 'quarantined'));
	content.innerHTML = ops.map(op => {
		const isReplace = op.reason === 'mod-replace';
		const reasonLabel = isReplace ? ' · ' + esc(t('recovery.reasonReplace')) : '';
		const versionLine = (isReplace && (op.oldVersion || op.newVersion))
			? `<div class="rec-versions">${esc(t('recovery.versions', { from: op.oldVersion || t('recovery.unknownVersion'), to: op.newVersion || t('recovery.unknownVersion') }))}</div>`
			: '';
		return `
		<div class="rec-row">
			<div class="rec-row-head">
				<span class="rec-status">${esc(stateText(op.status))}${reasonLabel}</span>
			${versionLine}
				<span class="rec-meta">${esc(t('recovery.at', { time: fmtStamp(op.createdAt) }))} · ${esc(t('recovery.items', { n: op.files.length, size: fmtSize(op.totalBytes) }))}</span>
			</div>
			<div class="rec-files">${op.files.map(f => `<div class="rec-file">${esc(f.relativePath)} <span class="rec-file-state">${esc(stateText(f.state))}</span>${f.error ? ' · ' + esc(f.error) : ''}</div>`).join('')}</div>
			<button class="modal-btn primary rec-restore" data-op="${esc(op.operationId)}" data-overwrite="${isReplace ? '1' : '0'}" ${op.status==='restored'?'disabled':''}>${esc(op.status==='restored'?stateText('restored'):isReplace ? t('recovery.undoReplace') : t('recovery.restore'))}</button>
		</div>`;
	}).join('');
	content.querySelectorAll('.rec-restore').forEach(btn => btn.addEventListener('click', async () => {
		const operationId = btn.dataset.op;
		const overwrite = btn.dataset.overwrite === '1';
		if (!operationId || btn.disabled) return;
		btn.disabled = true;
		try {
			const res = await SG.api.restoreRecovery(inst.id, operationId, overwrite);
			if (res.conflicts > 0) toast(t('recovery.conflictNote'));
			else if (res.ok) toast(overwrite ? t('recovery.undone') : t('recovery.restored'));
			else toast(t('recovery.partial'));
            if(embedded){if(!stillHere())return;await context.reloadMods();await openRecoveryPanel(inst,true,context);}
            else {closeModal();openRecoveryPanel(inst,drawer);}
		} catch (err) {
			toast(t('recovery.failed') + (err.message || t('common.unknownError')));
			btn.disabled = false;
		}
	}));
}

/* MR07：未完成的二分定位 —— 恢复原状态 / 继续上一有效轮 */
function drawBisectPending(content, inst, pending) {
	const conflicts = (pending.conflicts || []).map(c =>
		`<li>${esc(c.fileName)} · ${esc(c.detail || '')}</li>`).join('');
	const rounds = (pending.rounds || []).length;
	content.innerHTML = `
		<div class="diag-block">
			<div class="diag-label" style="color:var(--warn,#fbbf24)">${esc(t('bisec.pendingTitle'))}</div>
			<div style="font-size:13px;margin-top:6px">${esc(t('bisec.pendingHint', { n: rounds, time: pending.createdAt || '—' }))}</div>
			${conflicts ? `<div style="font-size:13px;margin-top:8px">${esc(t('bisec.pendingConflicts'))}</div><ul class="diag-list">${conflicts}</ul>` : ''}
			<div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap">
				<button class="modal-btn primary" id="bResumeRestore">${esc(t('bisec.resumeRestore'))}</button>
				<button class="modal-btn" id="bResumeContinue"${pending.canContinue ? '' : ' disabled'}>${esc(t('bisec.resumeContinue'))}</button>
				<button class="modal-btn ghost" id="bPendingClose">${esc(t('common.close'))}</button>
			</div>
		</div>`;
	document.getElementById('bPendingClose').onclick = closeModal;
	const run = async (action) => {
		try {
			const data = await SG.api.bisectResume(inst.id, action);
			drawBisect(content, inst, data);
		} catch (err) {
			if (err && err.payload) { drawBisectPending(content, inst, err.payload); return; }
			toast(t('bisec.failed') + (err.message || t('common.unknownError')));
		}
	};
	document.getElementById('bResumeRestore').onclick = () => run('restore');
	document.getElementById('bResumeContinue').onclick = () => run('continue');
}

async function openModBisect(inst) {
	openModal(`
		<div class="modal-title">${esc(t('bisec.title'))} · ${esc(inst.name)}</div>
		<div class="page-sub">Minecraft ${esc(inst.version || '—')} · ${esc(inst.loader || 'Vanilla')}</div>
		<div class="bisect-safety" id="bisectSafety"></div>
		<div id="bisectContent" style="margin-top:14px"><div class="loading-state">${esc(t('common.loading'))}</div></div>
		<div class="modal-actions"><button class="modal-btn primary" id="bClose">${esc(t('common.done'))}</button></div>`);
	document.getElementById('bClose').onclick = closeModal;

	const safety = document.getElementById('bisectSafety');
	if (safety) {
		safety.innerHTML = `<div class="bisect-safety-title">${esc(t('bisec.safetyTitle'))}</div>` +
			`<div class="bisect-safety-body">${esc(t('bisec.safety'))}</div>`;
	}

	const content = document.getElementById('bisectContent');
	if (!content) return;
	try {
		const pending = await SG.api.bisectPending(inst.id);
		if (pending && pending.pending) { drawBisectPending(content, inst, pending); return; }
	} catch (err) {
		content.innerHTML = `
			<div class="empty-state" style="padding:24px;text-align:left;gap:10px">
				<div style="font-size:13px;line-height:1.7">${esc(t('bisec.pendingQueryFailed'))}${esc((err && err.message) || t('common.unknownError'))}</div>
				<button class="modal-btn primary retry-action" id="bPendingRetry">${esc(t('bisec.pendingRetry'))}</button>
			</div>`;
		const retry = document.getElementById('bPendingRetry');
		if (retry) { retry.onclick = () => { openModBisect(inst); }; retry.focus(); }
		return;
	}
	content.innerHTML = `<div class="empty-state" style="padding:24px;text-align:left;gap:10px"><div style="font-size:13px;line-height:1.7">${esc(t('bisec.intro'))}</div><button class="modal-btn primary" id="bStart">${esc(t('bisec.startBtn'))}</button></div>`;
	document.getElementById('bStart').onclick = async () => {
		const startBtn = document.getElementById('bStart');
		if (startBtn) startBtn.disabled = true;
		try {
			const data = await SG.api.bisectStart(inst.id);
			drawBisect(content, inst, data);
		} catch (err) {
			content.innerHTML = `<div class="empty-state empty-state--danger" style="padding:24px">${esc(t('bisec.failed'))} ${esc(err.message || t('common.unknownError'))}</div>`;
		}
	};
}

function drawBisect(content, inst, data) {
	if (!data || !data.enabledAtStart || !data.enabledAtStart.length) {
		content.innerHTML = `<div class="empty-state" style="padding:24px">${esc(t('bisec.empty'))}</div>`;
		return;
	}
	if (data.needsRecovery) {
		const files = (data.lastResults || []).map(f => `<li>${esc(f.fileName)} · ${esc(f.state)}${f.error ? ' — ' + esc(f.error) : ''}</li>`).join('');
		content.innerHTML = `
			<div class="diag-block">
				<div class="diag-label" style="color:var(--danger,#f87171)">${esc(t('bisec.needsRecoveryTitle'))}</div>
				<div style="font-size:13px;margin-top:6px">${esc(data.recoveryError || t('bisec.needsRecoveryHint'))}</div>
				${files ? `<ul class="diag-list">${files}</ul>` : ''}
				<div style="display:flex;gap:10px;margin-top:12px">
					<button class="modal-btn primary" id="bRetryRecover">${esc(t('bisec.retryRecover'))}</button>
					<button class="modal-btn ghost" id="bCloseRecovery">${esc(t('common.close'))}</button>
				</div>
			</div>`;
		document.getElementById('bCloseRecovery').onclick = closeModal;
		document.getElementById('bRetryRecover').onclick = async () => {
			try {
				const next = await SG.api.bisectGiveUp(inst.id);
				drawBisect(content, inst, next);
			} catch (err) {
				if (err && err.payload) { drawBisect(content, inst, err.payload); return; }
				toast(t('bisec.failed') + (err.message || t('common.unknownError')));
			}
		};
		return;
	}
	if (data.finished) {
		let reason = data.finishReason ? esc(t('bisec.finishedReason')) + ' ' + esc(data.finishReason) : '';
		const culprit = data.culprit;
		content.innerHTML = `
			<div class="diag-block">
				<div class="diag-label">${esc(t('bisec.title'))}</div>
				${culprit ? `<div class="diag-rule-summary">${esc(t('bisec.finishedCulprit'))} <b>${esc(culprit)}</b></div>` : ''}
				${reason ? `<div style="color:var(--muted,#8b91a1);font-size:13px;margin-top:6px">${reason}</div>` : ''}
				<div style="color:var(--muted,#8b91a1);font-size:13px;margin-top:6px">${esc(t('bisec.restored'))}</div>
			</div>`;
		return;
	}
	const list = (data.disabledHalf || []).map(n => `<li>${esc(n)}</li>`).join('');
	content.innerHTML = `
		<div class="diag-block">
			<div class="diag-label">${esc(t('bisec.step', { n: data.step || 1 }))} · ${esc(t('bisec.candidates', { n: (data.candidates || []).length }))}</div>
			${list ? `<div style="font-size:13px;margin:8px 0 6px">${esc(t('bisec.disabledTitle'))}</div><ul class="diag-list">${list}</ul>` : ''}
			<div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap">
				<button class="modal-btn" id="bCrashed" style="background:#e0463c;color:#fff">${esc(t('bisec.crashed'))}</button>
				<button class="modal-btn primary" id="bOk">${esc(t('bisec.notCrashed'))}</button>
				<button class="modal-btn ghost" id="bGiveUp">${esc(t('bisec.giveUp'))}</button>
			</div>
		</div>`;
	const act = async (crashed) => {
		try {
			const next = await SG.api.bisectTest(inst.id, crashed, data.step);
			drawBisect(content, inst, next);
		} catch (err) {
			if (err && err.payload && err.payload.needsRecovery) { drawBisect(content, inst, err.payload); return; }
			content.innerHTML = `<div class="empty-state empty-state--danger" style="padding:24px">${esc(t('bisec.failed'))} ${esc(err.message || t('common.unknownError'))}</div>`;
		}
	};
	document.getElementById('bCrashed').onclick = () => act(true);
	document.getElementById('bOk').onclick = () => act(false);
	document.getElementById('bGiveUp').onclick = async () => {
		try {
			const next = await SG.api.bisectGiveUp(inst.id);
			drawBisect(content, inst, next);
		} catch (err) {
			if (err && err.payload && err.payload.needsRecovery) { drawBisect(content, inst, err.payload); return; }
			content.innerHTML = `<div class="empty-state empty-state--danger" style="padding:24px">${esc(t('bisec.failed'))} ${esc(err.message || t('common.unknownError'))}</div>`;
		}
	};
}
/* ================================================================
   AI 崩溃诊断
   ================================================================ */
function renderMarkdown(text) {
	const s = String(text == null ? '' : text);
	const lines = s.split('\n');
	let html = '';
	let inList = false, inOl = false;
	const closeList = () => { if (inList) { html += '</ul>'; inList = false; } if (inOl) { html += '</ol>'; inOl = false; } };
	lines.forEach(line => {
		if (/^#{1,3}\s/.test(line)) {
			closeList();
			const level = line.match(/^#+/)[0].length;
			html += `<h${Math.min(level, 3)}>${esc(line.replace(/^#{1,3}\s*/, ''))}</h${Math.min(level, 3)}>`;
		} else if (/^\s*-\s+/.test(line) || /^\s*\*\s+/.test(line)) {
			if (!inList) { closeList(); html += '<ul>'; inList = true; }
			html += `<li>${esc(line.replace(/^\s*[-*]\s+/, ''))}</li>`;
		} else if (/^\s*\d+\.\s+/.test(line)) {
			if (!inOl) { closeList(); html += '<ol>'; inOl = true; }
			html += `<li>${esc(line.replace(/^\s*\d+\.\s+/, ''))}</li>`;
		} else if (!line.trim()) {
			closeList();
		} else {
			closeList();
			let t = esc(line);
			t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
			t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
			html += `<p>${t}</p>`;
		}
	});
	closeList();
	return html;
}

/* MR08：诊断历史与导出（本地报告，已脱敏） */
async function openDiagnoseHistory(inst) {
	const fmtStamp = (v) => { try { return v ? new Date(v).toLocaleString() : '—'; } catch (e) { return '—'; } };
	openModal(`
		<div class="modal-title">${esc(t('diag.historyTitle', { name: inst.name }))}</div>
		<div id="diagHistoryContent" style="margin-top:10px"><div class="loading-state">${esc(t('common.loading'))}</div></div>
		<div class="modal-actions"><button class="modal-btn primary" id="dhClose">${esc(t('common.close'))}</button></div>`);
	document.getElementById('dhClose').onclick = closeModal;
	const content = document.getElementById('diagHistoryContent');
	if (!content) return;

	let data;
	try {
		data = await SG.api.diagnoseHistory(inst.id);
	} catch (err) {
		content.innerHTML = `
			<div class="empty-state" style="padding:20px;text-align:left;gap:10px">
				<div style="font-size:13px;line-height:1.7">${esc(t('diag.historyFailed'))}${esc((err && err.message) || t('common.unknownError'))}</div>
				<button class="modal-btn primary retry-action" id="dhRetry">${esc(t('diag.historyRetry'))}</button>
			</div>`;
		const retry = document.getElementById('dhRetry');
		if (retry) { retry.onclick = () => { openDiagnoseHistory(inst); }; retry.focus(); }
		return;
	}

	const reports = (data && data.reports) || [];
	const notice = (data && data.notice)
		? `<div style="font-size:12px;color:var(--warn,#fbbf24);margin-bottom:8px">${esc(data.notice)}</div>`
		: '';
	if (!reports.length) {
		content.innerHTML = notice + `<div class="empty-state" style="padding:24px">${esc(t('diag.historyEmpty'))}</div>`;
		return;
	}

	const statusText = (s) => t('diag.status.' + (s || 'completed'));
	content.innerHTML = notice + `
		<label style="display:flex;align-items:center;gap:8px;font-size:12px;margin-bottom:10px">
			<input type="checkbox" id="dhIncludeEvidence"> ${esc(t('diag.includeEvidence'))}
		</label>` + reports.map(r => `
		<div class="rec-row">
			<div class="rec-row-head">
				<span class="rec-status">${esc(statusText(r.status))}</span>
				<span class="rec-meta">${esc(fmtStamp(r.createdAt))} · ${esc(t('diag.redactionCount', { n: r.redactionTotal || 0 }))}</span>
			</div>
			<div class="rec-files">${esc(r.summary || '')}</div>
			<div style="display:flex;gap:8px">
				<button class="modal-btn small" data-export="md" data-report="${esc(r.reportId)}">${esc(t('diag.exportMd'))}</button>
				<button class="modal-btn small" data-export="json" data-report="${esc(r.reportId)}">${esc(t('diag.exportJson'))}</button>
			</div>
		</div>`).join('');

	content.querySelectorAll('[data-export]').forEach(btn => btn.addEventListener('click', async () => {
		const cb = document.getElementById('dhIncludeEvidence');
		await downloadDiagnoseReport(inst, btn.dataset.report, btn.dataset.export, !!(cb && cb.checked));
	}));
}

async function downloadDiagnoseReport(inst, reportId, format, includeEvidence) {
	try {
		const res = await SG.api.diagnoseExport(inst.id, reportId, format, includeEvidence);
		if (!res.ok) { toast(t('diag.exportFailed') + 'HTTP ' + res.status); return; }
		const blob = new Blob([res.text], { type: format === 'json' ? 'application/json' : 'text/markdown' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = 'pineglow-diagnose-' + reportId + (format === 'json' ? '.json' : '.md');
		document.body.appendChild(a);
		a.click();
		document.body.removeChild(a);
		setTimeout(() => URL.revokeObjectURL(url), 4000);
		toast(t('diag.exported'));
	} catch (err) {
		toast(t('diag.exportFailed') + (err.message || t('common.unknownError')));
	}
}

async function openAiDiagnose(inst) {
	const provider = getActiveAiProviderInfo();
	const providerName = provider.name;
	const modelName = provider.model;

	openModal(`
		<div class="modal-title">${esc(t('diag.title'))}</div>
		<div class="page-sub">Minecraft ${esc(inst.version || '—')} · ${esc(inst.loader || 'Vanilla')}</div>
		<div id="diagContent" style="margin-top:14px">${renderConfirmPanel(providerName, modelName, provider.allowed, provider.configured)}</div>
		<div class="modal-actions">
			<button class="modal-btn primary" id="dConfirmSend"${provider.allowed ? '' : ' disabled title="' + esc(t('diag.safetyModeBlocked')) + '"'}>${esc(t('diag.confirmSendAi'))}</button>
			<button class="modal-btn ghost" id="dConfirmLocal">${esc(t('diag.confirmLocalOnly'))}</button>
			<button class="modal-btn ghost" id="dHistory">${esc(t('diag.history'))}</button>
			<button class="modal-btn" id="dConfirmCancel">${esc(t('diag.confirmCancel'))}</button>
		</div>`);

	const content = document.getElementById('diagContent');
	if (!content) return;

	const sendBtn = document.getElementById('dConfirmSend');
	const localBtn = document.getElementById('dConfirmLocal');
	const cancelBtn = document.getElementById('dConfirmCancel');
	const historyBtn = document.getElementById('dHistory');
	if (historyBtn) historyBtn.onclick = () => { closeModal(); openDiagnoseHistory(inst); };
	const explicitExitCode = arguments[1] && arguments[1].exitCode;
	let mode = null; // 'ai' | 'local' | null

	const controller = new AbortController();
	let token = 0;
	let closed = false; // v2 幂等 teardown 标志

	let currentOp = null;

	let _newOperationIdCounter = 0;
	function newOperationId() {
		const g = (typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null));
		const c = g && g.crypto;
		try {
			if (c && typeof c.randomUUID === 'function') return c.randomUUID();
		} catch (_) { /* fallthrough */ }
		if (c && typeof c.getRandomValues === 'function') {
			const buf = new Uint8Array(16);
			c.getRandomValues(buf);
			buf[6] = (buf[6] & 0x0f) | 0x40;
			buf[8] = (buf[8] & 0x3f) | 0x80;
			const hex = [];
			for (let i = 0; i < 16; i++) hex.push(buf[i].toString(16).padStart(2, '0'));
			return (hex.slice(0, 4).join('') + '-' + hex.slice(4, 6).join('') + '-' + hex.slice(6, 8).join('') + '-' + hex.slice(8, 10).join('') + '-' + hex.slice(10, 16).join(''));
		}
		_newOperationIdCounter = (typeof _newOperationIdCounter === 'number' ? _newOperationIdCounter : 0) + 1;
		const ts = (typeof Date !== 'undefined' && typeof Date.now === 'function') ? Date.now().toString(36) : '0';
		return 'op-ts-' + ts + '-' + _newOperationIdCounter.toString(36);
	}

	function cancelOnce() {
		const op = currentOp;
		if (!op) return;
		if (!op.started || op.settled || op.cancelSent) return;
		op.cancelSent = true;
		const id = op.id;
		const targetInstanceId = inst.id;
		try {
			Promise.resolve()
				.then(() => SG.api.cancelDiagnoseInstance(targetInstanceId, id))
				.catch(() => { /* logged in api layer; UI 不需要显式 toast */ });
		} catch (_) {
		}
	}

	function bestEffortCancelOnUnload(id) {
		try {
			const g = (typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null));
			const XHR = g && g.XMLHttpRequest;
			const tokenVal = (typeof window !== 'undefined' && window.SG && window.SG.apiToken) ? String(window.SG.apiToken) : '';
			if (typeof XHR !== 'function') return;
			const xhr = new XHR();
			xhr.open('POST', '/api/instances/' + encodeURIComponent(inst.id) + '/diagnose/cancel', false);
			try { xhr.setRequestHeader('Content-Type', 'application/json'); } catch (_) {}
			try { xhr.setRequestHeader('X-Pineglow-Token', tokenVal); } catch (_) {}
			xhr.send(JSON.stringify({ operationId: id || '' }));
		} catch (_) { /* unload 期间任何异常都吞掉 */ }
	}

	cancelBtn.onclick = () => {
		try { controller.abort(); } catch (_) {}
		try { teardown(); } catch (_) {}
		try { closeModal(); } catch (_) {}
	};

	const myGen = parseInt(document.getElementById('modalHost').dataset.modalGeneration || '0', 10);
	registerModalAborter(myGen, () => {
		try { controller.abort(); } catch (_) { }
		try { teardown(); } catch (_) { }
	});

	const onBeforeUnload = () => {
		try { controller.abort(); } catch (_) { }
		const op = currentOp;
		if (op && op.started && !op.settled && !op.cancelSent) {
			op.cancelSent = true;
			bestEffortCancelOnUnload(op.id);
		}
	};
	window.addEventListener('beforeunload', onBeforeUnload);
	window.addEventListener('pagehide', onBeforeUnload);

	function teardown() {
		if (closed) return;
		closed = true;
		try { token += 1; } catch (_) {}
		try { controller.abort(); } catch (_) { }
		try { cancelOnce(); } catch (_) { }
		try { window.removeEventListener('beforeunload', onBeforeUnload); } catch (_) { }
		try { window.removeEventListener('pagehide', onBeforeUnload); } catch (_) { }
		try { unregisterModalAborter(myGen); } catch (_) { }
	}

	sendBtn.onclick = () => { mode = 'ai'; runDiag('ai'); };
	localBtn.onclick = () => { mode = 'local'; runDiag('local'); };

	async function runDiag(selectedMode) {
		const operationId = newOperationId();
		token += 1;
		const myToken = token;
		currentOp = { id: operationId, started: true, settled: false, cancelSent: false };
		sendBtn.disabled = true;
		localBtn.disabled = true;
		cancelBtn.disabled = true;
		content.innerHTML = `<div class="loading-state">${esc(t('diag.analyzing'))}</div><div style="margin-top:10px"><button class="modal-btn ghost" id="dCancelRequest">${esc(t('diag.cancelButton'))}</button></div>`;
		const cancelReqBtn = document.getElementById('dCancelRequest');
		if (cancelReqBtn) cancelReqBtn.onclick = () => {
			try { teardown(); } catch (_) { }
			try { closeModal(); } catch (_) { }
		};

		let data;
		try {
			const diagExitCode = getInstanceLastExitCode(inst && inst.id, explicitExitCode);
			data = await SG.api.diagnoseInstance(inst.id, {
				operationId: operationId,
				confirmAiSend: selectedMode === 'ai',
				localOnly: selectedMode === 'local',
				signal: controller.signal,
				locale: SG.locale,
				exitCode: diagExitCode,
			});
		} catch (e) {
			if (myToken !== token) return;
			const msg = e && e.name === 'AbortError' ? t('diag.err.aiCancelled') : (e && e.message) || t('diag.failed');
			content.innerHTML = `<div class="empty-state empty-state--danger" style="padding:24px">${esc(msg)}</div><div class="modal-actions"><button class="modal-btn primary" id="dClose">${esc(t('common.done'))}</button></div>`;
			document.getElementById('dClose').onclick = closeModal;
			return;
		}

		if (myToken !== token) return; // 已过期 / 弹窗已关闭
		if (currentOp && currentOp.id === operationId) {
			currentOp.settled = true;
		}
		if (!data || !data.ok) {
			content.innerHTML = `<div class="empty-state" style="padding:24px">${esc(t('diag.failed'))}</div><div class="modal-actions"><button class="modal-btn primary" id="dClose">${esc(t('common.done'))}</button></div>`;
			document.getElementById('dClose').onclick = closeModal;
			return;
		}
		renderResult(data, myToken, controller, selectedMode);
	}

	function renderResult(data, myToken, controller, selectedMode) {
		const rule = data.rule || {};
		const structured = data.aiResult || {};
		const causes = structured.causes || [];
		const actions = structured.actions || [];
		const mods = data.mods || { issues: [] };
		const issues = (mods.issues || []).map(i => `<li>${esc(i.title)}：${esc(i.description)}</li>`).join('');
		const errorKey = structured.errorCode ? mapAiErrorCodeToI18nKey(structured.errorCode) : null;
		const errorMsg = errorKey ? t(errorKey) : (structured.summary || structured.errorCode || '');
		const KIND_KEYS = { fact: 'diag.kind.fact', inference: 'diag.kind.inference' };
		function normalizeKind(rawKind) {
			const k = typeof rawKind === 'string' ? rawKind : '';
			if (Object.prototype.hasOwnProperty.call(KIND_KEYS, k)) return k;
			return 'unknown';
		}
		function kindBadgeHtml(rawKind) {
			const safe = normalizeKind(rawKind);
			const labelKey = KIND_KEYS[safe] || 'diag.kind.unknown';
			return `<span class="diag-kind-badge diag-kind-${safe}" data-diag-kind="${esc(safe)}" title="${esc(t('diag.kind.source.' + safe))}">${esc(t(labelKey))}</span>`;
		}
		function isValidConfidence(v) {
			return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
		}
		function confidenceBlockHtml(conf, status) {
			if (!isValidConfidence(conf)) return '';
			const pct = Math.round(conf * 100);
			const insufficient = status === 'insufficient_information';
			const lowClass = (conf < 0.4 || insufficient) ? ' diag-confidence-low' : '';
			const lowBlock = (conf < 0.4 || insufficient) ? `<div class="diag-low-confidence">${esc(insufficient ? t('diag.insufficientInfoNote') : t('diag.lowConfidence'))}</div>` : '';
			return `<div class="diag-confidence${lowClass}"><span class="diag-confidence-value">${esc(t('diag.confidence'))}: ${pct}%</span><span class="diag-confidence-note">${esc(t('diag.confidenceNote'))}</span></div>${lowBlock}`;
		}
		const KNOWN_ACTION_TYPES = { disable_mod: true };
		function isKnownAction(action) {
			return action && typeof action.actionType === 'string' && Object.prototype.hasOwnProperty.call(KNOWN_ACTION_TYPES, action.actionType);
		}
		const aiConfigured = data.configured !== false;
		const isLocalOnly = selectedMode === 'local' || data.localOnly === true;
		const showAiBlock = aiConfigured && !isLocalOnly;

		function dispatchBlockHtml() {
			if (isLocalOnly) return '';
			const dispatch = data.aiDispatch;
			if (!dispatch || typeof dispatch !== 'object') return '';
			const provider = typeof dispatch.providerName === 'string' ? dispatch.providerName : '';
			const model = typeof dispatch.model === 'string' ? dispatch.model : '';
			const sentAtUtc = typeof dispatch.sentAtUtc === 'string' ? dispatch.sentAtUtc : '';
			if (!sentAtUtc) return '';
			const parsed = new Date(sentAtUtc);
			if (isNaN(parsed.getTime())) return '';
			const looksIsoUtc = /(Z|[+-]\d{2}:?\d{2})$/i.test(sentAtUtc);
			if (!looksIsoUtc) return '';
			let timeZone = '';
			try {
				timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
			} catch (e) {
				timeZone = '';
			}
			const tzOffsetMinutes = parsed.getTimezoneOffset(); // 本地相对 UTC 的分钟数（西正东负）
			const sign = tzOffsetMinutes > 0 ? '-' : '+';
			const absMin = Math.abs(tzOffsetMinutes);
			const offsetStr = `GMT${sign}${String(Math.floor(absMin / 60)).padStart(2, '0')}:${String(absMin % 60).padStart(2, '0')}`;
			const dateStr = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')} ${String(parsed.getHours()).padStart(2, '0')}:${String(parsed.getMinutes()).padStart(2, '0')}:${String(parsed.getSeconds()).padStart(2, '0')}`;
			const timeStr = `${dateStr} ${timeZone ? timeZone + ' ' : ''}${offsetStr}`;
			const failedOrCancelled = !!structured.errorCode && structured.status !== 'confirmation_required'
				|| data.aiError;
			const i18nKey = failedOrCancelled ? 'diag.dispatch.failed' : 'diag.dispatch.sent';
			const cls = failedOrCancelled ? 'diag-dispatch diag-dispatch-failed' : 'diag-dispatch';
			return `<div class="${cls}"><span class="diag-dispatch-dot" aria-hidden="true"></span><span class="diag-dispatch-text">${esc(t(i18nKey, { provider: provider || '?', model: model || '?', time: timeStr }))}</span></div>`;
		}
		let html = '';
		html += `<div class="diag-block"><div class="diag-label">${esc(t('diag.ruleTitle'))}</div>`;
		html += `<div class="diag-rule-summary">${esc(rule.summary || t('diag.noTail'))}</div>`;
		if ((rule.suggestions || []).length) {
			html += `<ul class="diag-list">${(rule.suggestions || []).map(s => `<li>${esc(s)}</li>`).join('')}</ul>`;
		}
		const ga = data.graphicsApi;
		if (ga && typeof ga === 'object' && ga.canFix === true && isSafeGraphicsFixPath(ga.fixPath)) {
			const currentLabel = ga.current || 'Default';
			html += `<div class="diag-suspect-row diag-graphics-api" data-graphics-api-row="1"><span>${esc(t('diag.graphicsApiCurrent', { current: currentLabel }))}</span><button class="modal-btn small primary" type="button" id="dFixGraphicsApi" data-fix-graphics-api="${esc(ga.fixPath.trim())}">${esc(t('diag.fixGraphicsApi'))}</button></div>`;
		}
		if (!aiConfigured) {
			html += `<div class="diag-local-only-hint"><div class="diag-local-only-banner">${esc(t('diag.localOnlyUpsell'))}</div></div>`;
		}
		if (issues) html += `<div class="diag-mods-title">${esc(t('diag.modsTitle'))}</div><ul class="diag-list">${issues}</ul>`;
		html += `</div>`;
		if (isLocalOnly) {
			html += `<div class="diag-block diag-local-only-hint"><div class="diag-local-only-banner">${esc(t('diag.localOnlyHint'))}</div></div>`;
		}
		if (showAiBlock) {
			const preBadge = dispatchBlockHtml();
			if (preBadge) html += `<div class="diag-block diag-dispatch-block">${preBadge}</div>`;
		}
		if (structured.summary && showAiBlock && (structured.ok !== false && !structured.errorCode || structured.status === 'confirmation_required')) {
			html += `<div class="diag-block"><div class="diag-label">${esc(t('diag.aiTitle'))}</div>`;
			html += `<div class="diag-rule-summary">${esc(structured.summary)}</div>`;
			if (structured.status !== 'confirmation_required') {
				html += confidenceBlockHtml(structured.confidence, structured.status);
			}
			if (structured.status === 'confirmation_required') {
				html += `<div style="color:var(--warn,#fbbf24);font-size:13px;margin-top:6px">${esc(errorMsg || t('diag.err.confirmationRequired'))}</div>`;
			}
			if (structured.status === 'insufficient_information') {
				html += `<div class="diag-insufficient-info"><div class="diag-insufficient-info-title">${esc(t('diag.insufficientInfoTitle'))}</div><div class="diag-insufficient-info-note">${esc(t('diag.insufficientInfoNote'))}</div></div>`;
			}
			if (causes.length && structured.status !== 'confirmation_required') {
				html += '<div class="diag-mods-title">' + esc(t('diag.causes')) + '</div>';
				causes.forEach(cause => {
					const evidence = cause.evidence || [];
					html += '<details class="diag-cause" data-diag-cause-kind="' + esc(normalizeKind(cause.kind)) + '"><summary>' + esc(cause.title || t('diag.unknownCause')) + ' ' + kindBadgeHtml(cause.kind) + '</summary>';
					html += '<p>' + esc(cause.description || '') + '</p>';
					if (evidence.length) html += '<div class="diag-evidence-title">' + esc(t('diag.evidenceTitle')) + '</div><ul class="diag-evidence">' + evidence.map(item => '<li>' + esc(item) + '</li>').join('') + '</ul>';
					html += '</details>';
				});
			}
			if (structured.missingInformation?.length) html += '<div class="diag-mods-title diag-missing-info-title">' + esc(t('diag.missingInfoTitle')) + '</div><ul class="diag-list diag-missing-info">' + structured.missingInformation.map(item => '<li>' + esc(item) + '</li>').join('') + '</ul>';
			if (structured.warnings?.length) html += '<div class="diag-mods-title">' + esc(t('diag.warnings')) + '</div><ul class="diag-list">' + structured.warnings.map(item => '<li>' + esc(item) + '</li>').join('') + '</ul>';
			if (actions.length && structured.status !== 'confirmation_required') {
				html += '<div class="diag-mods-title">' + esc(t('diag.actions')) + '</div>';
				actions.forEach(action => {
					if (!isKnownAction(action) || !action.target) {
						html += '<div class="diag-suspect-row diag-action-unknown"><span>' + esc(action.title || '') + '</span><span class="diag-action-note">' + esc(t('diag.actionUnknown')) + '</span></div>';
						return;
					}
					const risky = action.risk === 'high';
					const modifyLabel = esc(t('diag.actionModify'));
					html += '<div class="diag-suspect-row diag-action-modify"><span>' + esc(action.title) + ' <span class="diag-action-modify-label">(' + modifyLabel + ')</span></span><button class="modal-btn small' + (risky ? ' ghost' : '') + '" data-action="' + esc(action.actionType) + '" data-target="' + esc(action.target || '') + '">' + esc(risky ? t('diag.confirmAction') : t('diag.doAction')) + '</button></div>';
				});
			}
			html += '</div>';
		}
		const suspects = data.suspectMods || [];
		if (suspects.length && structured.status !== 'confirmation_required' && showAiBlock) {
			html += '<div class="diag-block"><div class="diag-label">' + esc(t('diag.suspectTitle')) + '</div>';
			suspects.forEach(name => {
				const modifyLabel = esc(t('diag.actionModify'));
				html += '<div class="diag-suspect-row diag-action-modify"><span>' + esc(name) + ' <span class="diag-action-modify-label">(' + modifyLabel + ')</span></span><button class="modal-btn small" data-suspect="' + esc(name) + '">' + esc(t('diag.disableMod')) + '</button></div>';
			});
			html += '</div>';
		}
		if (structured.errorCode && structured.status !== 'confirmation_required' && showAiBlock) {
			html += `<div class="diag-block"><div class="diag-label">${esc(t('diag.aiTitle'))}</div><div style="color:var(--warn,#fbbf24);font-size:13px">${esc(errorMsg || t('diag.aiFailed'))} ${esc(structured.errorCode)}</div></div>`;
		} else if (!aiConfigured) {
			html += `<div class="diag-block"><div class="diag-label">${esc(t('diag.aiTitle'))}</div><div style="color:var(--muted,#8b91a1);font-size:13px">${esc(t('diag.notConfigured'))}</div></div>`;
		}
		html += `<div class="diag-privacy">${esc(t('diag.privacy'))}</div>`;
		content.innerHTML = html;
		bindActionButtons();
	}

	function bindActionButtons() {
		content.querySelectorAll('[data-action]').forEach(btn => btn.addEventListener('click', async () => {
			const actionType = btn.dataset.action;
			const target = btn.dataset.target;
			if (actionType !== 'disable_mod' || !target) return;
			if (!(await appConfirm({ message: t('diag.confirmDisable', { name: target }), confirmLabel: t('diag.disableMod'), danger: true }))) return;
			btn.disabled = true;
			try {
				await SG.api.toggleMod(inst.id, target);
				toast(t('diag.modDisabled', { name: target }));
				btn.textContent = t('diag.disabled');
			} catch (err) {
				btn.disabled = false;
				toast(t('diag.modDisableFailed') + (err.message || ''));
			}
		}));
		content.querySelectorAll('[data-fix-graphics-api]').forEach(btn => btn.addEventListener('click', async () => {
			const fixPath = btn.dataset.fixGraphicsApi;
			if (!isSafeGraphicsFixPath(fixPath) || btn.disabled) return;
			btn.disabled = true;
			try {
				const res = await SG.api.fixGraphicsApiPreferOpenGl(inst.id, fixPath);
				if (!res || res.ok === false) {
					throw new Error((res && (res.message || res.error)) || '');
				}
				toast(t('diag.graphicsApiFixed'));
				btn.textContent = t('diag.graphicsApiFixed');
			} catch (err) {
				btn.disabled = false;
				const msg = extractApiErrorMessage(err);
				toast(msg || t('common.unknownError'));
			}
		}));
		content.querySelectorAll('[data-suspect]').forEach(btn => btn.addEventListener('click', async () => {
			const name = btn.dataset.suspect;
			if (!name) return;
			if (!(await appConfirm({ message: t('diag.confirmDisable', { name }), confirmLabel: t('diag.disableMod'), danger: true }))) return;
			btn.disabled = true;
			try {
				await SG.api.toggleMod(inst.id, name);
				toast(t('diag.modDisabled', { name }));
				btn.textContent = t('diag.disabled');
			} catch (err) {
				btn.disabled = false;
				toast(t('diag.modDisableFailed') + (err.message || ''));
			}
		}));
	}
}

function renderConfirmPanel(providerName, modelName, allowed, configured) {
	const safeProvider = esc(providerName || '—');
	const safeModel = esc(modelName || '—');
	const blockedNotice = configured === false
		? `<div class="diag-confirm-blocked">${esc(t('diag.aiNotConfigured'))}</div>`
		: (allowed === false ? `<div class="diag-confirm-blocked">${esc(t('diag.safetyModeBlocked') || t('diag.safetyModeNotice'))}</div>` : '');
	return `
		<div class="diag-confirm-panel">
			<div class="diag-confirm-title">${esc(t('diag.confirmPanelTitle'))}</div>
			<div class="diag-confirm-intro">${esc(t('diag.confirmPanelIntro'))}</div>
			<div class="diag-confirm-row"><span class="diag-confirm-label">${esc(t('diag.confirmPanelProvider'))}</span><span class="diag-confirm-value">${safeProvider}</span></div>
			<div class="diag-confirm-row"><span class="diag-confirm-label">${esc(t('diag.confirmPanelModel'))}</span><span class="diag-confirm-value">${safeModel}</span></div>
			<div class="diag-confirm-row"><span class="diag-confirm-label">${esc(t('diag.confirmPanelData'))}</span><span class="diag-confirm-value">${esc(t('diag.confirmPanelDataSummary'))}</span></div>
			<div class="diag-confirm-notice">${esc(t('diag.safetyModeNotice'))}</div>
			${blockedNotice}
		</div>`;
}

SG.diagnostics = { wire, openRecoveryForSelected, openRecoveryPanel, drawBisectPending, openModBisect, drawBisect, renderMarkdown, openDiagnoseHistory, downloadDiagnoseReport, openAiDiagnose, renderConfirmPanel,
	mapAiErrorCodeToI18nKey, isFrontendEndpointAllowed, getActiveAiProviderInfo, AI_ENDPOINT_ALLOWLIST_FRONTEND, AI_PRESETS, aiActiveProvider, makeAiProviderId, openAiManage, openAiEditor, addRowRefresh };
})(typeof window !== 'undefined' ? window : globalThis);
