(function () {
	'use strict';
	var KEY = 'pineglow.sidebarWidth';
	var MIN = 240;
	var MAX = 380;
	var DEFAULT = 288;
	var root = document.documentElement;
	var splitter = document.getElementById('sidebarSplitter');
	if (!splitter) return;

	function narrow() {
		return typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 860px)').matches;
	}
	function clamp(n) { return Math.max(MIN, Math.min(MAX, n)); }
	function sidebarWidth() {
		var el = document.querySelector('.sidebar');
		return el ? Math.round(el.getBoundingClientRect().width) : DEFAULT;
	}
	function setWidth(n, persist) {
		var w = clamp(n);
		root.style.setProperty('--side-w', w + 'px');
		splitter.setAttribute('aria-valuemin', String(MIN));
		splitter.setAttribute('aria-valuemax', String(MAX));
		splitter.setAttribute('aria-valuenow', String(w));
		splitter.setAttribute('aria-valuetext', w + 'px');
		if (persist) {
			try { window.localStorage.setItem(KEY, String(w)); } catch (e) { }
		}
	}
	try {
		var saved = Number(window.localStorage.getItem(KEY));
		if (saved >= MIN && saved <= MAX) setWidth(saved, false);
	} catch (e) { }

	function sync() { splitter.hidden = narrow(); }
	sync();
	splitter.setAttribute('aria-valuemin', String(MIN));
	splitter.setAttribute('aria-valuemax', String(MAX));
	splitter.setAttribute('aria-valuenow', String(clamp(sidebarWidth())));
	window.addEventListener('resize', sync);

	var dragging = false;
	var startX = 0;
	var startW = 0;
	splitter.addEventListener('pointerdown', function (e) {
		if (narrow()) return;
		dragging = true;
		startX = e.clientX;
		startW = sidebarWidth();
		document.body.classList.add('is-resizing');
		if (splitter.setPointerCapture) splitter.setPointerCapture(e.pointerId);
		e.preventDefault();
	});
	splitter.addEventListener('pointermove', function (e) {
		if (!dragging) return;
		setWidth(startW + e.clientX - startX, false);
	});
	function stop() {
		if (!dragging) return;
		dragging = false;
		document.body.classList.remove('is-resizing');
		setWidth(sidebarWidth(), true);
	}
	splitter.addEventListener('pointerup', stop);
	splitter.addEventListener('pointercancel', stop);
	splitter.addEventListener('keydown', function (e) {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
		e.preventDefault();
		setWidth(sidebarWidth() + (e.key === 'ArrowLeft' ? -16 : 16), true);
	});
})();
