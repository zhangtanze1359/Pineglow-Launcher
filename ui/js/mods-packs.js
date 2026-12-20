(function (root) {
'use strict';
const SG = root.SG;
if (!SG) return;
let t, esc, uiIcon, uiText, toast, openModal, closeModal, focusModalInitial, invalidate, loadState, openRecoveryPanel, refreshInstanceSurfaces, syncInstTabCounts, getState, registerModalAborter, unregisterModalAborter, appConfirm, closeMenuPanel, setDecisionCleanup, clearDecisionCleanup;
function wire(deps) {
	t = deps.t; esc = deps.esc; uiIcon = deps.uiIcon; uiText = deps.uiText; toast = deps.toast;
	openModal = deps.openModal; closeModal = deps.closeModal; focusModalInitial = deps.focusModalInitial;
	invalidate = deps.invalidate; loadState = deps.loadState; openRecoveryPanel = deps.openRecoveryPanel;
	refreshInstanceSurfaces = deps.refreshInstanceSurfaces; syncInstTabCounts = deps.syncInstTabCounts;
	getState = deps.getState; registerModalAborter = deps.registerModalAborter; unregisterModalAborter = deps.unregisterModalAborter;
	appConfirm = deps.appConfirm; closeMenuPanel = deps.closeMenuPanel;
	setDecisionCleanup = deps.setDecisionCleanup; clearDecisionCleanup = deps.clearDecisionCleanup;
}

/* 安装/更换加载器：创建时失败、或旧配置想从 Vanilla 升到 Fabric/Forge 时用。 */
async function openInstallLoaderDialog(inst) {
	if (!inst || !inst.version) { toast(t('inst.versionRequired')); return; }
	const host = openModal(`
		<div class="modal-title">${esc(t('inst.installLoader'))}</div>
		<div class="page-sub">${esc(t('inst.loaderDialogDesc', { version: inst.version }))}</div>
		<div class="iset-grid">
			<label class="iset-field"><span>${esc(t('inst.loaderLabel'))}</span>
				<select class="modal-select" id="miLoaderType">
					<option value="Fabric"${inst.loader === 'Fabric' ? ' selected' : ''}>Fabric</option>
					<option value="Forge"${inst.loader === 'Forge' ? ' selected' : ''}>Forge</option>
					<option value="NeoForge"${inst.loader === 'NeoForge' ? ' selected' : ''}>NeoForge</option>
					<option value="Quilt"${inst.loader === 'Quilt' ? ' selected' : ''}>Quilt</option>
				</select></label>
			<label class="iset-field"><span>${esc(t('inst.loaderVersionLabel'))}</span>
				<select class="modal-select" id="miLoaderVersion"><option value="">${esc(t('common.loading'))}</option></select></label>
		</div>
		<div class="modal-actions">
			<button class="modal-btn ghost" id="miCancel" type="button">${esc(t('common.cancel'))}</button>
			<button class="modal-btn primary" id="miOk" type="button">${esc(t('inst.installLoader'))}</button>
		</div>`);
	if (!host) return;
	const typeEl = document.getElementById('miLoaderType');
	const verEl = document.getElementById('miLoaderVersion');
	const load = async () => {
		verEl.innerHTML = `<option value="">${esc(t('common.loading'))}</option>`;
		try {
			const list = await SG.api.getLoaders(typeEl.value, inst.version);
			verEl.innerHTML = `<option value="">${esc(t('inst.loaderLatest'))}</option>` +
				(list || []).map(v => `<option value="${esc(v.version)}">${esc(v.version)}${v.stable ? '' : ' (beta)'}</option>`).join('');
		} catch (e) { verEl.innerHTML = `<option value="">${esc(t('inst.loaderVersionFailed'))}</option>`; }
	};
	typeEl.onchange = load;
	document.getElementById('miCancel').onclick = closeModal;
	document.getElementById('miOk').onclick = async () => {
		const ok = document.getElementById('miOk');
		ok.disabled = true;
		try {
			toast(t('inst.installingLoader', { loader: typeEl.value }));
			await SG.api.installLoader(inst.id, typeEl.value, verEl.value || '');
await loadState(true);
			await refreshInstanceSurfaces();
			closeModal();
			toast(t('inst.loaderInstalled', { loader: typeEl.value }));
		} catch (e) {
			toast(t('inst.loaderInstallFailed') + (e.message || t('common.unknownError')));
		} finally { if (ok.isConnected) ok.disabled = false; }
	};
	void load();
}

/* Mod 管理弹窗 */
async function openModManager(inst, options) {
 const host = openModal(`<div class="drawer-head"><div><div class="modal-title">${esc(t('mod.manageTitle', { name: inst.name }))}</div><p>${esc(inst.version||'—')} · ${esc(inst.loader||'Vanilla')} · <span data-mod-count>—</span> Mod · ${uiText('恢复区','Recovery')} <span data-recovery-count>—</span></p></div><button class="ui-button drawer-close" id="mCancel" aria-label="${esc(t('common.close'))}">${uiIcon('close')}</button></div><div class="drawer-tabs" role="group" aria-label="${uiText('管理视图','Manage view')}"><button id="modsListTab" aria-pressed="true">${uiText('模组列表','Mod list')} (<span data-mod-count>—</span>)</button><button id="modsRecovery" aria-pressed="false">${esc(t('mod.recoveryOpen'))} (<span data-recovery-count>—</span>)</button></div><div id="modWorkspace" class="mod-workspace"><div class="drawer-tools"><input type="search" id="modSearch" placeholder="${esc(t('mod.search'))}" aria-label="${esc(t('mod.search'))}"><button class="ui-button" id="modImportBtn" type="button" title="${esc(t('mod.importLocalHint'))}">${esc(t('mod.importLocal'))}</button><input type="file" id="modImportFile" accept=".jar" hidden><div class="mod-filters" role="group" aria-label="${esc(t('mod.filter.all'))}">${['all','enabled','disabled'].map(k=>`<button data-mod-filter="${k}" aria-pressed="${k==='all'}">${esc(t('mod.filter.'+k))} <span data-mod-filter-count="${k}">—</span></button>`).join('')}</div>
<div class="mod-updates" role="group" aria-label="${esc(t('mod.checkUpdates'))}"><button class="ui-button" id="modCheckUpdates">${esc(t('mod.checkUpdates'))}</button><button class="ui-button primary" id="modUpdateAll" hidden></button><button class="ui-button" id="modCancelUpdate" hidden>${esc(t('mod.cancelUpdate'))}</button><button class="ui-button" id="modUndoUpdates" hidden>${esc(t('mod.undoUpdates'))}</button><span class="mod-updates-status" data-updates-status></span></div></div><div class="drawer-body mod-manage-list" id="modList"><div class="loading-state">${esc(t('common.loading'))}</div></div></div><div class="drawer-body" id="modRecoveryBody" hidden></div>`);
 if (!host) return;
 host.dataset.drawer = 'true';
 const generation = host.dataset.modalGeneration;
 const alive = () => !host.hidden && host.dataset.modalGeneration === generation && host.classList.contains('show');
 document.getElementById('mCancel').onclick = closeModal;
 const workspace=document.getElementById('modWorkspace'),recoveryBody=document.getElementById('modRecoveryBody');
 const setCount=(selector,count)=>host.querySelectorAll(selector).forEach(e=>e.textContent=String(count));
 const context={alive,onCount:n=>setCount('[data-recovery-count]',n),reloadMods:()=>load()};
 const selectTab=async recovery=>{workspace.hidden=recovery;recoveryBody.hidden=!recovery;host.querySelector('#modsListTab').setAttribute('aria-pressed',String(!recovery));host.querySelector('#modsRecovery').setAttribute('aria-pressed',String(recovery));if(recovery)await openRecoveryPanel(inst,true,context);};
 document.getElementById('modsRecovery').onclick=()=>selectTab(true);
 document.getElementById('modsListTab').onclick=()=>selectTab(false);
 const list = document.getElementById('modList');
 let mods=[], filter='all', query='';
 const draw = () => {
   setCount('[data-mod-count]',mods.length);
   const instance=((getState()&&getState().instances)||[]).find(i=>i.id===inst.id);if(instance)instance.modsCount=mods.length;
   document.querySelectorAll('[data-instance-mod-count]').forEach(e=>{if(e.dataset.instanceModCount===inst.id)e.textContent=mods.length+' Mod';});
   syncInstTabCounts();
   invalidate('home');
   for(const key of ['all','enabled','disabled'])setCount(`[data-mod-filter-count="${key}"]`,mods.filter(m=>key==='all'||!!m.enabled===(key==='enabled')).length);
   const visible=mods.filter(m=>(filter==='all'||!!m.enabled===(filter==='enabled'))&&String(m.displayName||m.fileName).toLowerCase().includes(query.toLowerCase()));
   list.innerHTML=visible.length?visible.map(m=>`<div class="mod-row ${m.enabled?'':'disabled'}"><div class="mod-row-left"><span class="mod-row-name">${esc(m.fileName)}</span><span class="mod-row-sub">${esc(m.displayName||'')} ${esc(m.version||'')} · ${esc(m.sizeText||'')}</span><span class="mod-disabled-label" ${m.enabled?'hidden':''}>${esc(t('mod.filter.disabled'))}</span></div><div class="mod-row-actions"><button class="mod-del ui-button" aria-label="${esc(t('mod.delete'))}" data-del="${esc(m.fileName)}">×</button><button class="toggle ${m.enabled?'on':''}" role="switch" aria-label="${esc(m.displayName||m.fileName)}" aria-checked="${!!m.enabled}" data-mod="${esc(m.fileName)}"></button></div></div>`).join(''):`<div class="empty-state">${esc(t(mods.length?'mod.noMatch':'mod.empty'))}</div>`;
 };
 const load = async () => {
   try { const result=await SG.api.getMods(inst.id); if(!alive())return; mods=result;draw(); }
   catch(err){if(!alive())return;list.innerHTML=`<div class="content-error" role="alert"><div class="state-icon state-icon--danger" aria-hidden="true">!</div><div class="state-main"><div class="state-title">${esc(t('mod.queryFailed'))}</div><p class="state-desc">${esc(err.message)}</p><div class="state-actions"><button class="ui-button" data-mod-retry>${esc(t('content.retry'))}</button></div></div></div>`;}
 };
 document.getElementById('modSearch').oninput=e=>{query=e.target.value;draw();};
 const importInput=document.getElementById('modImportFile'), importButton=document.getElementById('modImportBtn');
 let importingMod=false;
 const readFileBase64=file=>new Promise((resolve,reject)=>{
   const reader=new FileReader();
   reader.onload=()=>{const result=String(reader.result||'');resolve(result.slice(result.indexOf(',')+1));};
   reader.onerror=()=>reject(reader.error||new Error('读取文件失败'));
   reader.readAsDataURL(file);
 });
 const importLocalModFile=async file=>{
   if(importingMod) return;
   if(!file||!/\.jar$/i.test(file.name)){toast(t('mod.importOnlyJar'));return;}
   if(file.size>20*1024*1024){toast(t('mod.importTooLarge'));return;}
   importingMod=true; if(importButton) importButton.disabled=true;
   try{
     const base64=await readFileBase64(file);
     const res=await SG.api.importLocalMod(inst.id,file.name,base64);
     if(!alive())return;
     if(res.duplicate) toast(t('mod.importDuplicate',{name:res.fileName}));
     else { toast(t('mod.imported',{name:res.fileName})); await load(); }
   }catch(err){ if(alive()) toast(t('mod.importFailed')+(err.message||'')); }
   finally{ importingMod=false; if(importButton) importButton.disabled=false; if(importInput) importInput.value=''; }
 };
 if(importButton&&importInput){
   importButton.onclick=()=>importInput.click();
   importInput.onchange=()=>{const file=importInput.files&&importInput.files[0];if(file)importLocalModFile(file);};
 }
 if(workspace){
   const isFileDrag=e=>{
     const dt=e.dataTransfer;
     if(!dt)return false;
     const items=Array.from(dt.items||[]);
     if(items.some(i=>i.kind==='file'&&(/\.jar$/i.test((i.getAsFile&&i.getAsFile()||{}).name||'')||i.type==='application/java-archive'||i.type==='application/x-java-archive')))return true;
     if(Array.from(dt.files||[]).some(f=>/\.jar$/i.test(f.name||'')))return true;
     return Array.from(dt.types||[]).includes('Files');
   };
   let dragDepth=0;
   const clearDrop=()=>{dragDepth=0;workspace.classList.remove('mod-drop-active');};
   workspace.addEventListener('dragenter',e=>{if(!isFileDrag(e))return;e.preventDefault();dragDepth++;workspace.classList.add('mod-drop-active');});
   workspace.addEventListener('dragover',e=>{if(!isFileDrag(e))return;e.preventDefault();e.dataTransfer.dropEffect='copy';workspace.classList.add('mod-drop-active');});
   workspace.addEventListener('dragleave',e=>{dragDepth=Math.max(0,dragDepth-1);if(dragDepth===0||(e.relatedTarget&&!workspace.contains(e.relatedTarget)))clearDrop();});
   workspace.addEventListener('drop',e=>{clearDrop();const file=e.dataTransfer&&e.dataTransfer.files&&e.dataTransfer.files[0];if(file&&/\.jar$/i.test(file.name)){e.preventDefault();importLocalModFile(file);}});
 }
 host.querySelectorAll('[data-mod-filter]').forEach(b=>b.onclick=()=>{filter=b.dataset.modFilter;host.querySelectorAll('[data-mod-filter]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));draw();});
 list.onclick=async e=>{
   const b=e.target.closest('button');if(!b||b.disabled)return;
   if(b.hasAttribute('data-mod-retry')){await load();return;}
   if(b.hasAttribute('data-cancel-remove')){b.closest('.mod-inline-confirm').remove();return;}
   const row=b.closest('.mod-row');
   if(b.dataset.del){
     list.querySelectorAll('.mod-inline-confirm').forEach(x=>x.remove());
     const strip=document.createElement('div');strip.className='mod-inline-confirm';
     strip.innerHTML=`<p>${esc(t('mod.inlineRemove'))} ${esc(b.dataset.del)}</p><button class="ui-button" data-cancel-remove>${esc(t('common.cancel'))}</button><button class="ui-button confirm-remove" data-remove-file="${esc(b.dataset.del)}">${esc(t('mod.confirmRemove'))}</button>`;
     row.appendChild(strip);strip.querySelector('[data-cancel-remove]').focus();return;
   }
   if(b.dataset.mod){
     b.disabled=true;
     try{const res=await SG.api.toggleMod(inst.id,b.dataset.mod);if(!alive())return;const m=mods.find(x=>x.fileName===b.dataset.mod);
       const originalFile=b.dataset.mod;
       const nextFile=res.fileName&&res.fileName!==originalFile?res.fileName:(res.enabled?originalFile.replace(/\.disabled$/i,''):(/\.disabled$/i.test(originalFile)?originalFile:originalFile+'.disabled'));
       if(m){m.enabled=!!res.enabled;m.fileName=nextFile;}
       b.dataset.mod=nextFile;row.querySelector('.mod-row-name').textContent=nextFile;const remove=row.querySelector('[data-del]');if(remove)remove.dataset.del=nextFile;
       b.classList.toggle('on',!!res.enabled);b.setAttribute('aria-checked',String(!!res.enabled));row.classList.toggle('disabled',!res.enabled);row.querySelector('.mod-disabled-label').hidden=!!res.enabled;
       toast(t(res.enabled?'mod.enabled':'mod.disabled',{name:''}));
       for(const key of ['all','enabled','disabled'])setCount(`[data-mod-filter-count="${key}"]`,mods.filter(m=>key==='all'||!!m.enabled===(key==='enabled')).length);
       if(filter!=='all'&&!!res.enabled!==(filter==='enabled')){row.remove();document.getElementById('modSearch')?.focus();}
     }catch(err){toast(t('mod.toggleFailed')+(err.message||''));}finally{b.disabled=false;}
   }
   if(b.dataset.removeFile){
     b.disabled=true;
     try{await SG.api.deleteMod(inst.id,b.dataset.removeFile);if(!alive())return;mods=mods.filter(x=>x.fileName!==b.dataset.removeFile);draw();SG.api.listRecoveries(inst.id).then(data=>{if(alive())context.onCount((data.recoveries||[]).length);}).catch(()=>{});toast(t('mod.deleted'));document.getElementById('modSearch')?.focus();}
     catch(err){toast(t('mod.deleteFailed')+(err.message||''));b.disabled=false;}
   }
 };
 /* D3③：更新检查 + 批量更新（任务式：检查 → 建任务 → 轮询 → 撤销） */
 const upd = {
   check: document.getElementById('modCheckUpdates'),
   all: document.getElementById('modUpdateAll'),
   cancel: document.getElementById('modCancelUpdate'),
   undo: document.getElementById('modUndoUpdates'),
   pollFn: null,
   status: host.querySelector('[data-updates-status]'),
   jobId: null,
   candidates: [],
 };
 const setStatus = (text) => { if (alive()) upd.status.textContent = text; };
 upd.check.onclick = async () => {
   upd.check.disabled = true; upd.all.hidden = true; upd.undo.hidden = true;
   setStatus(t('mod.checking'));
   try {
     const data = await SG.api.getModUpdates(inst.id);
     if (!alive()) return;
     upd.candidates = data.candidates || [];
     const skipped = data.skipped || {};
     const failed = Number(skipped.queryFailed || 0);
     const noCompatible = Number(skipped.noCompatibleVersion || 0);
     if (!upd.candidates.length) {
       if (failed > 0) { setStatus(t('mod.upToDateWithFailures', { n: failed })); return; }
       if (noCompatible > 0) { setStatus(t('mod.upToDateNoCompatible', { n: noCompatible })); return; }
       setStatus(t('mod.upToDate')); return;
     }
     if (failed > 0 || noCompatible > 0) {
       setStatus(t('mod.updatesFoundWithSkips', { n: upd.candidates.length, failed, noCompatible }));
     } else {
       setStatus(t('mod.updatesFound', { n: upd.candidates.length }));
     }
     upd.all.textContent = t('mod.updateAll', { n: upd.candidates.length });
     upd.all.disabled = false;
     upd.all.hidden = false;
   } catch (err) { setStatus(t('mod.updateCheckFailed') + (err.message || '')); }
   finally { upd.check.disabled = false; }
 };
 const startBatch = async (items) => {
   if (!items.length) { setStatus(t('mod.updateNoneSelected')); return; }
   upd.all.disabled = true;
   try {
     const job = await SG.api.startBatchUpdate(inst.id, items);
     if (!alive()) return;
     upd.jobId = job.jobId;
     const total = (job.items || []).length;
     const poll = async () => {
       if (!alive()) return;
       try {
         const snap = await SG.api.getBatchUpdate(inst.id, upd.jobId);
         const done = (snap.items || []).filter(x => x.status !== 'pending').length;
         const applied = (snap.items || []).filter(x => x.status === 'applied').length;
         if (snap.state === 'running') {
           upd.cancel.hidden = false;
           setStatus(t('mod.updateRunning', { done, total }));
           setTimeout(poll, 1200);
           return;
         }
         if (snap.state === 'cancelling') {
           setStatus(t('mod.updateCancelling', { done, total }));
           setTimeout(poll, 1200);
           return;
         }
         upd.all.hidden = true;
         upd.cancel.hidden = true;
         upd.all.disabled = false;
         if (snap.state === 'ok') setStatus(t('mod.updateDone', { n: applied }));
         else if (snap.state === 'cancelled') setStatus(t('mod.updateCancelled', { n: applied }));
         else setStatus(t('mod.updatePartial', { file: snap.failedFile || '—' }));
         if (applied > 0) upd.undo.hidden = false;
         await load();
         setTimeout(() => { if (alive()) load(); }, 600);
       } catch (err) { setStatus(t('mod.updateCheckFailed') + (err.message || '')); upd.all.disabled = false; }
     };
     upd.pollFn = poll;
     await poll();
   } catch (err) { setStatus(t('mod.updateStartFailed') + (err.message || '')); upd.all.disabled = false; }
 };
 upd.all.onclick = () => {
 if (!alive() || !upd.candidates.length) return;
   const returnFocus = document.activeElement;
   const overlay = document.createElement('div');
   overlay.className = 'mod-decision-overlay';
   overlay.innerHTML = `<div class="modal mod-decision-card" role="dialog" aria-modal="true" aria-label="${esc(t('mod.updateDecisionTitle', { n: upd.candidates.length }))}">
     <div class="modal-title">${esc(t('mod.updateDecisionTitle', { n: upd.candidates.length }))}</div>
     <div class="page-sub">${esc(t('mod.updateDecisionDesc'))}</div>
     <div class="mod-update-decisions">${upd.candidates.map((c, i) => `
       <label class="mod-update-row">
         <input type="checkbox" data-update-pick="${i}" checked>
         <span class="mod-update-main"><b>${esc(c.fileName)}</b>
           <small>${esc(c.installedVersionNumber || '—')} → ${esc(c.latestVersionNumber || '—')}</small>
           ${c.version && c.version.changelog ? `<details><summary>${esc(t('mod.changelog'))}</summary><p>${esc(String(c.version.changelog).slice(0, 600))}</p></details>` : ''}
         </span>
       </label>`).join('')}</div>
     <div class="modal-actions"><button class="modal-btn ghost" id="mudCancel" type="button">${esc(t('common.cancel'))}</button>
       <button class="modal-btn primary" id="mudOk" type="button">${esc(t('mod.updateSelected'))}</button></div></div>`;
   host.appendChild(overlay);
   let decisionClosed = false;
   const decisionFocusables = () => [...overlay.querySelectorAll('button,input,select,textarea,a[href],[tabindex]:not([tabindex="-1"])')]
     .filter(el => !el.disabled && el.getAttribute('tabindex') !== '-1' && !el.hidden && el.offsetParent !== null);
   const onDecisionKey = e => {
     if (!e || decisionClosed || !overlay.isConnected) return;
     if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeDecision(); return; }
     if (e.key !== 'Tab') return;
     const items = decisionFocusables();
     if (!items.length) { e.preventDefault(); return; }
     const first = items[0], last = items[items.length - 1], active = document.activeElement;
     const inside = overlay.contains(active);
     if (e.shiftKey && (active === first || !inside)) { e.preventDefault(); last.focus(); }
     else if (!e.shiftKey && (active === last || !inside)) { e.preventDefault(); first.focus(); }
   };
   const closeDecision = () => {
     if (decisionClosed) return;
     decisionClosed = true;
     if (typeof document.removeEventListener === 'function') document.removeEventListener('keydown', onDecisionKey, true);
     if (SG.modalHub && typeof SG.modalHub.exitGhost === 'function') SG.modalHub.exitGhost(overlay);
     overlay.remove();
     clearDecisionCleanup(closeDecision);
     if (returnFocus && document.contains(returnFocus) && typeof returnFocus.focus === 'function') {
       try { returnFocus.focus(); } catch (e) { /* ignore */ }
     }
   };
   setDecisionCleanup(closeDecision);
   overlay.onclick = e => { if (e && e.target === overlay) closeDecision(); };
   if (typeof document.addEventListener === 'function') document.addEventListener('keydown', onDecisionKey, true);
   overlay.querySelector('#mudCancel').onclick = closeDecision;
   overlay.querySelector('#mudOk').onclick = () => {
     const picks = [...overlay.querySelectorAll('[data-update-pick]')]
       .filter(x => x.checked)
       .map(x => upd.candidates[Number(x.dataset.updatePick)])
       .filter(Boolean)
       .map(c => ({ fileName: c.fileName, downloadUrl: c.downloadUrl, expectedSha1: c.sha1, version: c.version }));
     closeDecision();
     void startBatch(picks);
   };
   focusModalInitial(overlay);
 };
 upd.cancel.onclick = async () => {
   if (!upd.jobId) return;
   upd.cancel.disabled = true;
   try {
     await SG.api.cancelBatchUpdate(inst.id, upd.jobId);
     if (upd.pollFn) upd.pollFn();
   } catch (err) { setStatus(t('mod.updateStartFailed') + (err.message || '')); }
   finally { upd.cancel.disabled = false; }
 };
 upd.undo.onclick = async () => {
   if (!upd.jobId) return;
   upd.undo.disabled = true;
   try {
     const res = await SG.api.undoBatchUpdate(inst.id, upd.jobId);
     if (!alive()) return;
     const n = (res.undoed || []).length;
     const conflicts = (res.conflicts || []).length;
     setStatus(t('mod.undoDone', { n }) + (conflicts ? ' · ' + t('mod.undoConflict', { n: conflicts }) : ''));
     upd.undo.hidden = true;
     await load();
   } catch (err) { setStatus(t('mod.updateStartFailed') + (err.message || '')); }
   finally { upd.undo.disabled = false; }
 };

 await new Promise(resolve => requestAnimationFrame(resolve));
 await load();
 if (options && options.autoCheck && alive()) upd.check.click();
 SG.api.listRecoveries(inst.id).then(data=>{if(alive())context.onCount((data.recoveries||[]).length);}).catch(()=>{});
}

/* T-25：资源包 / 光影包管理
 * 两类包分开走各自的列表、导入、删除与打开目录；绝不把 .zip 写到另一类目录。 */
async function openPackManager(inst) {
 const host = openModal(`<div class="drawer-head"><div><div class="modal-title">${esc(t('pack.manageTitle', { name: inst.name }))}</div><p>${esc(inst.version||'—')} · ${esc(inst.loader||'Vanilla')} · ${esc(uiText('按类型分开管理','Separate by type'))}</p></div><button class="ui-button drawer-close" id="pCancel" aria-label="${esc(t('common.close'))}">${uiIcon('close')}</button></div><div class="drawer-tabs" role="group" aria-label="${esc(t('pack.manageTitle', { name: inst.name }))}"><button id="packTabResource" aria-pressed="true">${esc(t('pack.resourcePacks'))} (<span data-pack-count="resource">—</span>)</button><button id="packTabShader" aria-pressed="false">${esc(t('pack.shaders'))} (<span data-pack-count="shader">—</span>)</button></div><div id="packWorkspace" class="pack-workspace"><div class="drawer-tools"><div class="pack-toolbar"><button class="ui-button" id="packImportBtn" type="button"></button><input type="file" id="packImportFile" accept=".zip" hidden><button class="ui-button" id="packOpenBtn" type="button">${esc(t('pack.openDir'))}</button></div><div class="page-sub pack-kind-hint" data-pack-hint></div></div><div class="drawer-body pack-manage-list" id="packList"><div class="loading-state">${esc(t('common.loading'))}</div></div></div>`);
 if (!host) return;
 host.dataset.drawer = 'true';
 const generation = host.dataset.modalGeneration;
 const alive = () => !host.hidden && host.dataset.modalGeneration === generation && host.classList.contains('show');
 document.getElementById('pCancel').onclick = closeModal;
 const list = document.getElementById('packList');
 const workspace = document.getElementById('packWorkspace');
 const importBtn = document.getElementById('packImportBtn');
 const importInput = document.getElementById('packImportFile');
 const openBtn = document.getElementById('packOpenBtn');
 const hint = host.querySelector('[data-pack-hint]');
 let kind = 'resource';
 let packs = null;
 const counts = { resource: null, shader: null };
 const emptyText = () => kind === 'shader' ? t('pack.emptyShader') : t('pack.emptyResource');
 const syncChrome = () => {
   const shader = kind === 'shader';
   host.querySelector('#packTabResource').setAttribute('aria-pressed', String(!shader));
   host.querySelector('#packTabShader').setAttribute('aria-pressed', String(shader));
   importBtn.textContent = shader ? t('pack.importShader') : t('pack.importResourcePack');
   hint.textContent = shader ? t('pack.shaderHint') : t('pack.resourceHint');
   openBtn.textContent = t('pack.openDir');
   for (const k of ['resource','shader']) {
     const el = host.querySelector(`[data-pack-count="${k}"]`);
     if (el) el.textContent = counts[k] == null ? '—' : String(counts[k]);
   }
 };
 const draw = () => {
   if (!alive()) return;
   syncChrome();
   if (!Array.isArray(packs)) { list.innerHTML = `<div class="loading-state">${esc(t('common.loading'))}</div>`; return; }
   if (!packs.length) { list.innerHTML = `<div class="empty-state">${esc(emptyText())}</div>`; return; }
   list.innerHTML = packs.map(p => `<div class="pack-row"><div class="pack-row-left"><span class="pack-row-name">${esc(p.displayName || p.fileName)}</span><span class="pack-row-sub">${esc(p.fileName)} · ${esc(p.sizeText || '')}${p.packFormat ? ' · pack_format ' + esc(String(p.packFormat)) : ''}</span>${p.description ? `<span class="pack-row-desc">${esc(String(p.description).slice(0, 160))}</span>` : ''}</div><div class="pack-row-actions"><button class="pack-del ui-button" aria-label="${esc(t('pack.delete'))}" data-pack-delete="${esc(p.fileName)}">×</button></div></div>`).join('');
 };
 const load = async (targetKind) => {
   const requested = targetKind || kind;
   try {
     const result = requested === 'shader' ? await SG.api.getShaderPacks(inst.id) : await SG.api.getResourcePacks(inst.id);
     if (!alive()) return;
     counts[requested] = result.length;
     if (requested === kind) { packs = result; draw(); }
     else syncChrome();
   } catch (err) {
     if (!alive() || requested !== kind) return;
     packs = null;
     list.innerHTML = `<div class="content-error" role="alert"><div class="state-icon state-icon--danger" aria-hidden="true">!</div><div class="state-main"><div class="state-title">${esc(t('pack.queryFailed'))}</div><p class="state-desc">${esc(err.message)}</p><div class="state-actions"><button class="ui-button" data-pack-retry>${esc(t('content.retry'))}</button></div></div></div>`;
   }
 };
 const switchKind = async (next) => {
   if (next === kind) return;
   kind = next;
   packs = null;
   syncChrome();
   list.innerHTML = `<div class="loading-state">${esc(t('common.loading'))}</div>`;
   await load(kind);
 };
 document.getElementById('packTabResource').onclick = () => { void switchKind('resource'); };
 document.getElementById('packTabShader').onclick = () => { void switchKind('shader'); };
 const readFileBase64 = file => new Promise((resolve, reject) => {
   const reader = new FileReader();
   reader.onload = () => { const result = String(reader.result || ''); resolve(result.slice(result.indexOf(',') + 1)); };
   reader.onerror = () => reject(reader.error || new Error('读取文件失败'));
   reader.readAsDataURL(file);
 });
 let importing = false;
 const importPackFile = async file => {
   if (importing) return;
   if (!file || !/\.zip$/i.test(file.name)) { toast(t('pack.importOnlyZip')); return; }
   if (file.size > 20 * 1024 * 1024) { toast(t('pack.importTooLarge')); return; }
   const targetKind = kind;
   importing = true;
   importBtn.disabled = true;
   try {
     const base64 = await readFileBase64(file);
     const res = await SG.api.importPack(inst.id, targetKind, file.name, base64);
     if (!alive()) return;
     if (res.duplicate) toast(t('pack.importDuplicate', { name: res.fileName }));
     else toast(t('pack.imported', { name: res.fileName }));
     await load(targetKind);
   } catch (err) {
     if (alive()) toast(t('pack.importFailed') + (err.message || ''));
   } finally {
     importing = false;
     if (importBtn) importBtn.disabled = false;
     if (importInput) importInput.value = '';
   }
 };
 if (importBtn && importInput) {
   importBtn.onclick = () => importInput.click();
   importInput.onchange = () => { const file = importInput.files && importInput.files[0]; if (file) void importPackFile(file); };
 }
 openBtn.onclick = async () => {
   if (openBtn.disabled) return;
   openBtn.disabled = true;
   try {
     await SG.api.openPackDirectory(inst.id, kind);
     if (alive()) toast(t('pack.opened'));
   } catch (err) {
     if (alive()) toast(t('pack.openFailed') + (err.message || ''));
   } finally {
     if (openBtn) openBtn.disabled = false;
   }
 };
 if (workspace) {
   const isZipDrag = e => {
     const dt = e.dataTransfer;
     if (!dt) return false;
     const items = Array.from(dt.items || []);
     if (items.some(i => i.kind === 'file' && (/\.zip$/i.test((i.getAsFile && i.getAsFile() || {}).name || '') || i.type === 'application/zip' || i.type === 'application/x-zip-compressed'))) return true;
     if (Array.from(dt.files || []).some(f => /\.zip$/i.test(f.name || ''))) return true;
     return Array.from(dt.types || []).includes('Files');
   };
   let dragDepth = 0;
   const clearDrop = () => { dragDepth = 0; workspace.classList.remove('pack-drop-active'); };
   workspace.addEventListener('dragenter', e => { if (!isZipDrag(e)) return; e.preventDefault(); dragDepth++; workspace.classList.add('pack-drop-active'); });
   workspace.addEventListener('dragover', e => { if (!isZipDrag(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; workspace.classList.add('pack-drop-active'); });
   workspace.addEventListener('dragleave', e => { dragDepth = Math.max(0, dragDepth - 1); if (dragDepth === 0 || (e.relatedTarget && !workspace.contains(e.relatedTarget))) clearDrop(); });
   workspace.addEventListener('drop', e => {
     clearDrop();
     const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
     if (!file) return;
     e.preventDefault();
     e.stopPropagation();
     if (/\.zip$/i.test(file.name)) void importPackFile(file);
     else toast(t('pack.importOnlyZip'));
   });
 }
 list.onclick = async e => {
   const b = e.target.closest('button');
   if (!b || b.disabled) return;
   if (b.hasAttribute('data-pack-retry')) { await load(kind); return; }
   if (b.hasAttribute('data-pack-cancel')) { b.closest('.pack-inline-confirm')?.remove(); return; }
   if (b.dataset.packDelete) {
     list.querySelectorAll('.pack-inline-confirm').forEach(x => x.remove());
     const row = b.closest('.pack-row');
     if (!row) return;
     const strip = document.createElement('div');
     strip.className = 'pack-inline-confirm';
     strip.innerHTML = `<p>${esc(t('pack.deleteConfirm', { name: inst.name, file: b.dataset.packDelete }))}</p><button class="ui-button" data-pack-cancel>${esc(t('common.cancel'))}</button><button class="ui-button confirm-remove" data-pack-confirm="${esc(b.dataset.packDelete)}">${esc(t('pack.delete'))}</button>`;
     row.appendChild(strip);
     strip.querySelector('[data-pack-cancel]').focus();
     return;
   }
   if (b.dataset.packConfirm) {
     b.disabled = true;
     try {
       await SG.api.deletePack(inst.id, kind, b.dataset.packConfirm);
       if (!alive()) return;
       toast(t('pack.deleted', { name: b.dataset.packConfirm }));
       await load(kind);
     } catch (err) {
       if (alive()) toast(t('pack.deleteFailed') + (err.message || ''));
       b.disabled = false;
     }
   }
 };
 syncChrome();
 await load('resource');
 await load('shader');
}

SG.modsPacks = { wire, openInstallLoaderDialog, openModManager, openPackManager };
})(typeof window !== 'undefined' ? window : globalThis);
