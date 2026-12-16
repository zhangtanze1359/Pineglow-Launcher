(function (root) {
'use strict';
if (!root || !root.SG) return;
const SG = root.SG;
let _toast = () => {};
let _currentView = () => null;
let _accounts = () => [];
let _loadAccounts = async () => [];
let _invalidate = () => {};
let _goTo = async () => {};
let activeSkinViewer = null;
let bindSeq = 0;
const LOAD_SCRIPTS = ['/vendor/three.min.js', '/js/skin3d-core.js', '/js/skin3d.js'];
let load3dPromise = null;

function wire(deps) {
	if (!deps) return;
	if (typeof deps.toast === 'function') _toast = deps.toast;
	if (typeof deps.currentView === 'function') _currentView = deps.currentView;
	if (typeof deps.accounts === 'function') _accounts = deps.accounts;
	if (typeof deps.loadAccounts === 'function') _loadAccounts = deps.loadAccounts;
	if (typeof deps.invalidate === 'function') _invalidate = deps.invalidate;
	if (typeof deps.goTo === 'function') _goTo = deps.goTo;
}
const t = (k, vars) => (SG.t ? SG.t(k, vars) : k);
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function uiText(zh, en) { return SG.locale === 'en' ? en : zh; }
function uiIcon(name, size) { return SG.icons.svg(name || 'user', size ? { size } : undefined); }
const sv = () => SG.skinVisuals;
function scriptsReady() { return typeof THREE !== 'undefined' && typeof Skin3DCore !== 'undefined' && typeof Skin3DViewer !== 'undefined'; }
function loadScript(src) {
	return new Promise((resolve, reject) => {
		if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') { reject(new Error('document-unavailable')); return; }
		const host = document.head || document.body || document.documentElement;
		if (!host || typeof host.appendChild !== 'function') { reject(new Error('script-host-unavailable')); return; }
		const s = document.createElement('script');
		s.src = src;
		s.async = false;
		s.onload = () => resolve(src);
		s.onerror = () => reject(new Error('load-failed: ' + src));
		host.appendChild(s);
	});
}
function ensure3DLoaded() {
	if (scriptsReady()) return Promise.resolve(true);
	if (load3dPromise) return load3dPromise;
	load3dPromise = (async () => {
		for (const src of LOAD_SCRIPTS) {
			if (src === '/vendor/three.min.js' && typeof THREE !== 'undefined') continue;
			if (src === '/js/skin3d-core.js' && typeof Skin3DCore !== 'undefined') continue;
			if (src === '/js/skin3d.js' && typeof Skin3DViewer !== 'undefined') continue;
			await loadScript(src);
		}
		if (!scriptsReady()) throw new Error('3d-unavailable');
		return true;
	})().catch(err => { load3dPromise = null; throw err; });
	return load3dPromise;
}

async function renderSkins() {
	const accounts = await _loadAccounts();
	const active = accounts.find(a => a.selected) || accounts[0];
	const skins = (active && active.skins && active.skins.length) ? active.skins : [];
	const activeSkin = skins[0] || null;
	const activeName = active ? t('skin.ofUser', { name: active.userName }) : t('skin.default');
	const slim = (activeSkin && activeSkin.model) === 'slim';
	const modelLabel = slim ? t('skin.slimModel') : t('skin.classicModel');
	const cards = skins.map((s, idx) => `<button class="skin-card${idx === 0 ? ' selected' : ''}" type="button" data-skin="${esc(s.id)}"><div class="skin-thumb">${sv().skinThumb(44, s)}</div><span class="skin-card-name">${esc(s.name || t('skin.item'))}</span></button>`).join('');
	const emptyState = skins.length ? '' : `<div class="pg-state pg-state--empty skin-empty" data-state="empty"><span class="pg-state-ico state-icon" aria-hidden="true">${uiIcon('user', 20)}</span><div class="pg-state-body state-main"><div class="pg-state-title state-title">${esc(t('skin.emptyTitle'))}</div><p class="pg-state-desc state-desc">${esc(t('skin.emptyList'))}</p><div class="pg-state-actions state-actions"><button class="btn-pri" type="button" data-skin-pick>${esc(t('skin.chooseFile'))}</button><button class="btn-sec" type="button" data-skin-browse>${esc(t('skin.browse'))}</button></div></div></div>`;
	const fallbackImg = active && activeSkin && activeSkin.url ? `<img src="/api/accounts/${encodeURIComponent(active.id)}/skin-image?token=${encodeURIComponent(SG.apiToken || '')}" alt="${esc(t('skin.fallbackAlt'))}">` : '';
	return `
	<div class="page-head"><div><h1 class="page-title">${uiText('皮肤工作室', 'Skin studio')}</h1><p class="page-sub">${uiText('预览、上传并应用你的 Minecraft 皮肤。', 'Preview, upload and apply your Minecraft skin.')}</p></div></div>
	<div class="skins-view">
		<section class="skin-preview-panel">
			<div class="skin-preview-title"><div><h2>${esc(t('skin.previewTitle'))}</h2><p class="ui-muted">${esc(active ? active.userName : t('skin.notSignedIn'))}</p></div></div>
			<div class="preview-canvas" id="previewCanvas">
				<div id="skin3dContainer" class="skin3d-container"></div>
				<div id="skin3dLoading" class="skin3d-loading" data-state="loading" role="status" aria-busy="true">${uiIcon('clock', 20)}<span>${esc(t('skin.loading3d'))}</span></div>
				<div id="skin2dFallback" class="skin2d-fallback" hidden role="status" data-state="error">
					<div class="skin-fallback-art" id="skinFallbackArt">${fallbackImg}</div>
					<strong class="skin-fallback-title">${esc(t('skin.fallbackTitle'))}</strong>
					<span id="skinFallbackMessage">${esc(t('skin.webglFallback'))}</span>
					<div class="skin-fallback-actions">
						<button class="btn-tint" type="button" data-skin-3d-retry>${esc(t('skin.retry3d'))}</button>
						<button class="btn-sec" type="button" data-skin-pick>${esc(t('skin.chooseFile'))}</button>
						<button class="btn-ghost" id="btnSkinLogin" type="button"><span>${esc(t(active ? 'skin.switchAccount' : 'skin.loginMicrosoft'))}</span></button>
					</div>
				</div>
			</div>
			<div class="skin3d-hint"><span class="skin3d-hint-dot"></span><span>${esc(t('skin.dragHint'))}</span></div>
			<div class="skin3d-controls" aria-label="${esc(t('skin.controls'))}">
				<button class="btn btn-sec skin-control" id="btnSkinReset" type="button" disabled>${esc(t('skin.resetView'))}</button>
				<button class="btn btn-sec skin-control" id="btnSkinRotate" type="button" aria-pressed="true" disabled>${esc(t('skin.pauseRotate'))}</button>
			</div>
			<div class="canvas-details"><span class="canvas-name" id="activeSkinName">${esc(activeName)}</span><span class="canvas-model"><span>${esc(t('skin.model'))}</span> · <span id="skinHeaderModel">${esc(modelLabel)}</span></span></div>
		</section>
		<section class="inventory-panel">
			<div class="skin-right-head">
				<div class="skin-model-field"><span>${esc(t('skin.model'))}</span><div class="skin-model-segment" role="group" aria-label="${esc(t('skin.model'))}"><button type="button" data-skin-model="classic" aria-pressed="${!slim}">${esc(t('skin.classicModel'))}</button><button type="button" data-skin-model="slim" aria-pressed="${slim}">Slim / Alex</button></div><select id="skinModelSelect" hidden aria-label="${esc(t('skin.model'))}"><option value="classic">${esc(t('skin.classicModel'))}</option><option value="slim">${esc(t('skin.slimModel'))}</option></select></div>
				<button class="btn-pri skin-btn" id="btnUploadSkin" type="button">${uiIcon('upload', 14)}<span>${esc(t('skin.chooseFile'))}</span></button>
				<p class="ui-muted skin-upload-hint">${esc(t('skin.uploadHint'))}</p>
			</div>
			<div class="saved-skins">
				<div class="saved-label">${esc(t('skin.saved', { n: skins.length }))}</div>
				<div class="skins-grid" id="skinsGrid"${skins.length ? '' : ' hidden'}>${cards}</div>
				${emptyState}
				<div class="skin-local-preview"><div class="skin-local-head">${esc(t('skin.localPreview'))}</div><p>${esc(t('skin.previewFirst'))}</p><img id="localSkinTexture" alt="${esc(t('skin.fallbackAlt'))}" hidden><p id="localSkinFileName"></p><div class="skin-local-actions"><button class="btn-sec" id="btnApplyLocalSkin" type="button" disabled>${esc(t('skin.applyAccount'))}</button></div><p class="ui-muted">${esc(t('skin.microsoftOnly'))}</p></div>
			</div>
			<button class="btn btn-ghost skin-browse-btn" id="btnBrowseSkin" type="button">${uiIcon('layout-grid', 14)}<span>${esc(t('skin.browse'))}</span></button>
		</section>
	</div>`;
}

function dispose() {
	bindSeq++;
	if (activeSkinViewer) {
		try { activeSkinViewer.dispose(); } catch (e) { /* ignore */ }
		activeSkinViewer = null;
	}
}

function bindSkins(el) {
	dispose();
	const token = bindSeq;
	const alive = () => token === bindSeq && el.isConnected !== false;
	const accounts = _accounts();
	const active = accounts.find(a => a.selected) || accounts[0];
	const skins = (active && active.skins) || [];
	let pendingSkin = null;
	let viewer = null;
	const container = el.querySelector('#skin3dContainer');
	const loading = el.querySelector('#skin3dLoading');
	const fallback = el.querySelector('#skin2dFallback');
	const fallbackArt = el.querySelector('#skinFallbackArt');
	const fallbackMessage = el.querySelector('#skinFallbackMessage');
	const resetBtn = el.querySelector('#btnSkinReset');
	const rotateBtn = el.querySelector('#btnSkinRotate');
	const apply = el.querySelector('#btnApplyLocalSkin');
	const modelSelect = el.querySelector('#skinModelSelect');
	const uploadBtn = el.querySelector('#btnUploadSkin');
	const fallbackUrl = active && skins[0] && skins[0].url ? `/api/accounts/${encodeURIComponent(active.id)}/skin-image?token=${encodeURIComponent(SG.apiToken || '')}` : '';
	const setControls = enabled => { if (resetBtn) resetBtn.disabled = !enabled; if (rotateBtn) rotateBtn.disabled = !enabled; };
	const showLoading = () => { if (loading) loading.hidden = false; if (fallback) fallback.hidden = true; if (container) container.hidden = false; setControls(false); };
	const showViewer = () => { if (loading) loading.hidden = true; if (fallback) fallback.hidden = true; if (container) container.hidden = false; setControls(!!viewer); };
	const showFallback = (message, url, detail) => {
		if (loading) loading.hidden = true;
		if (container) container.hidden = true;
		setControls(false);
		if (fallback) {
			fallback.hidden = false;
			if (fallbackMessage) fallbackMessage.textContent = (message || t('skin.webglFallback')) + (detail ? ' · ' + detail : '');
			const art = fallbackArt || fallback;
			let image = fallback.querySelector('img');
			if (!image && url) { image = document.createElement('img'); image.alt = t('skin.fallbackAlt'); art.appendChild(image); }
			if (image && url) image.src = url;
		}
	};
	const syncModel = model => {
		const value = model === 'slim' ? 'slim' : 'classic';
		if (modelSelect) modelSelect.value = value;
		el.querySelectorAll('[data-skin-model]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.skinModel === value)));
		const label = el.querySelector('#skinHeaderModel');
		if (label) label.textContent = t(value === 'slim' ? 'skin.slimModel' : 'skin.classicModel');
	};
	const previewLocal = () => {
		if (!pendingSkin) {
			const selected = el.querySelector('.skin-card.selected');
			const skin = skins.find(x => x.id === selected?.dataset.skin) || skins[0];
			if (skin && viewer) viewer.setSkin({ ...skin, model: modelSelect ? modelSelect.value : 'classic' }, active ? active.id : null);
			return;
		}
		const slim = modelSelect && modelSelect.value === 'slim';
		if (viewer) viewer.setSkin({ url: pendingSkin.dataUrl, model: slim ? 'slim' : 'classic' }, null);
		else showFallback(t('skin.webglFallback'), pendingSkin.dataUrl);
		const name = el.querySelector('#activeSkinName');
		if (name) name.textContent = pendingSkin.name;
		syncModel(slim ? 'slim' : 'classic');
		const texture = el.querySelector('#localSkinTexture');
		if (texture) { texture.src = pendingSkin.dataUrl; texture.hidden = false; }
		const label = el.querySelector('#localSkinFileName');
		if (label) label.textContent = pendingSkin.name;
		if (apply) apply.disabled = !active || active.type !== 'microsoft';
	};
	const startViewer = async () => {
		if (!alive()) return;
		showLoading();
		try { await ensure3DLoaded(); }
		catch (err) { if (alive()) showFallback(t('skin.webglFallback'), fallbackUrl, t('skin.loadFailed3d')); return; }
		if (!alive()) return;
		if (typeof Skin3DViewer === 'undefined' || typeof THREE === 'undefined') { showFallback(t('skin.webglFallback'), fallbackUrl, t('skin.loadFailed3d')); return; }
		try {
			viewer = new Skin3DViewer(container, { ariaLabel: t('skin.canvasLabel'), onError: (message, url) => showFallback(message || t('skin.webglFallback'), url || fallbackUrl), onReady: showViewer });
			activeSkinViewer = viewer;
			if (pendingSkin) viewer.setSkin({ url: pendingSkin.dataUrl, model: modelSelect && modelSelect.value === 'slim' ? 'slim' : 'classic' }, null);
			else if (skins[0] && skins[0].url) viewer.setSkin(skins[0], active ? active.id : null);
			else showFallback(t('skin.textureUnavailable'), fallbackUrl);
		} catch (e) {
			viewer = null; activeSkinViewer = null;
			showFallback(t('skin.webglFallback'), fallbackUrl, e && e.message ? e.message : '');
		}
	};
	el.querySelectorAll('[data-skin-3d-retry]').forEach(btn => btn.addEventListener('click', () => {
		if (!alive()) return;
		if (viewer) { try { viewer.dispose(); } catch (e) { /* ignore */ } viewer = null; activeSkinViewer = null; }
		void startViewer();
	}));
	el.querySelectorAll('[data-skin-pick]').forEach(btn => btn.addEventListener('click', () => { if (uploadBtn) uploadBtn.click(); }));
	el.querySelectorAll('[data-skin-browse]').forEach(btn => btn.addEventListener('click', () => _goTo('content')));
	el.querySelector('#btnSkinLogin')?.addEventListener('click', () => _goTo('settings'));
	el.querySelector('#btnSkinReset')?.addEventListener('click', () => viewer && viewer.resetView());
	el.querySelector('#btnSkinRotate')?.addEventListener('click', e => {
		if (!viewer) return;
		viewer.setAutoRotate(!viewer.autoRotate);
		e.currentTarget.setAttribute('aria-pressed', String(viewer.autoRotate));
		e.currentTarget.textContent = viewer.autoRotate ? t('skin.pauseRotate') : t('skin.resumeRotate');
	});
	el.querySelectorAll('.skin-card').forEach(c => {
		c.addEventListener('click', () => {
			el.querySelectorAll('.skin-card').forEach(x => x.classList.remove('selected'));
			c.classList.add('selected');
			const skin = skins.find(s => s.id === c.dataset.skin);
			pendingSkin = null;
			if (apply) apply.disabled = true;
			const texture = el.querySelector('#localSkinTexture'); if (texture) texture.hidden = true;
			if (skin) {
				if (viewer) viewer.setSkin(skin, active ? active.id : null);
				const nameEl = el.querySelector('#activeSkinName');
				if (nameEl) nameEl.textContent = skin.name || t('skin.item');
				syncModel(skin.model);
				_toast(t('skin.preview', { name: skin.name || '' }));
			}
		});
	});
	syncModel(skins[0]?.model);
	modelSelect?.addEventListener('change', previewLocal);
	el.querySelectorAll('[data-skin-model]').forEach(b => b.addEventListener('click', () => {
		if (modelSelect) modelSelect.value = b.dataset.skinModel;
		el.querySelectorAll('[data-skin-model]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
		const label = el.querySelector('#skinHeaderModel');
		if (label) label.textContent = t(b.dataset.skinModel === 'slim' ? 'skin.slimModel' : 'skin.classicModel');
		previewLocal();
	}));
	el.querySelector('#btnUploadSkin')?.addEventListener('click', () => {
		const input = document.createElement('input');
		input.type = 'file'; input.accept = 'image/png';
		input.onchange = () => {
			const f = input.files && input.files[0];
			if (!f) return;
			if (!/\.png$/i.test(f.name) || (f.type && f.type !== 'image/png') || f.size > 1024 * 1024) { _toast(t('skin.invalidFile')); return; }
			const reader = new FileReader();
			reader.onerror = () => _toast(t('skin.invalidFile'));
			reader.onload = () => {
				if (!el.isConnected) return;
				const dataUrl = String(reader.result || ''), image = new Image();
				image.onerror = () => _toast(t('skin.invalidFile'));
				image.onload = () => {
					if (!el.isConnected) return;
					if (image.width !== 64 || (image.height !== 64 && image.height !== 32)) { _toast(t('skin.invalidDimensions')); return; }
					pendingSkin = { dataUrl, name: f.name }; previewLocal();
					_toast(t('skin.preview', { name: f.name }));
				};
				image.src = dataUrl;
			};
			reader.readAsDataURL(f);
		};
		input.click();
	});
	apply?.addEventListener('click', async () => {
		if (!pendingSkin || apply.disabled) return;
		if (!active || active.type !== 'microsoft') { _toast(t('skin.needMicrosoft')); return; }
		apply.disabled = true;
		try {
			await SG.api.uploadSkin(active.id, pendingSkin.dataUrl.replace(/^data:[^;]+;base64,/, ''), modelSelect?.value === 'slim');
			_toast(t('skin.uploaded')); await _loadAccounts(true); _invalidate('skins');
			if (_currentView() === 'skins') await _goTo('skins');
		} catch (err) { _toast(t('skin.uploadFailed') + (err.message || t('common.unknownError'))); }
		finally { if (apply.isConnected) apply.disabled = false; }
	});
	el.querySelector('#btnBrowseSkin')?.addEventListener('click', () => _goTo('content'));
	void startViewer();
}

const SG_NS = SG;
SG_NS.skins = {
	render: renderSkins,
	bind: bindSkins,
	dispose,
	ensure3DLoaded,
	hasActiveViewer() { return !!activeSkinViewer; },
	__wire: wire,
	core: {},
};
if (typeof module === 'object' && module.exports) module.exports = SG_NS.skins.core;
})(typeof window === 'undefined' ? null : window);
