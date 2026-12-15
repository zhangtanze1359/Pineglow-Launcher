/* 松光启动器 mockup 图标助手（设计稿用，不是 ui/** 代码）
   - 优先走 ui/js/icons.js 的本地 Lucide 子集（单一权威图标源）；
   - 设计稿需要、但 ui 子集尚未收录的图标以自绘 SVG 补齐（同一 24 网格 / 1.6 线宽），
     正式实现时应并入 ui/js/icons.js PATHS，不另起第二套图标库。 */
(function (root) {
  'use strict';

  var EXTRA = {
    palette: '<circle cx="13.5" cy="6.5" r=".8" fill="currentColor" stroke="none"/><circle cx="17.5" cy="10.5" r=".8" fill="currentColor" stroke="none"/><circle cx="8.5" cy="7.5" r=".8" fill="currentColor" stroke="none"/><circle cx="6.5" cy="12.5" r=".8" fill="currentColor" stroke="none"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.9 0 1.6-.7 1.6-1.6 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.7-1.6 1.6-1.6H16c3.3 0 6-2.7 6-6 0-4.9-4.5-8.6-10-8.6z"/>',
    cpu: '<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
    sparkles: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/><path d="M5 3v4M3 5h4"/><path d="M19 17v4M17 19h4"/>',
    sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
    'refresh-cw': '<path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 21v-5h5"/>',
    'chevron-down': '<path d="m6 9 6 6 6-6"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    'hard-drive': '<path d="M22 12H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><line x1="6" x2="6.01" y1="16" y2="16"/><line x1="10" x2="10.01" y1="16" y2="16"/>',
    wifi: '<path d="M12 20h.01"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.859a10 10 0 0 1 14 0"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/>',
    monitor: '<rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/>',
    'arrow-up-right': '<path d="M7 7h10v10"/><path d="M7 17 17 7"/>',
    'shield-check': '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
    terminal: '<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>'
  };

  function svg(name, opts) {
    opts = opts || {};
    var size = Number(opts.size) || 16;
    var sw = Number(opts.sw) || 1.6;
    var cls = opts.cls ? ' class="' + opts.cls + '"' : '';
    if (root.SG && root.SG.icons && typeof root.SG.icons.has === 'function' && root.SG.icons.has(name)) {
      return root.SG.icons.svg(name, { size: size, strokeWidth: sw, className: opts.cls || '' });
    }
    var body = EXTRA[name];
    if (!body) body = root.SG && root.SG.icons ? root.SG.icons.svg('box', { size: size, strokeWidth: sw }) : '';
    if (root.SG && root.SG.icons && !EXTRA[name]) return body;
    return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '"' + cls +
      ' fill="none" stroke="currentColor" stroke-width="' + sw +
      '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  }

  function hydrate(scope) {
    var host = scope || root.document;
    if (!host || !host.querySelectorAll) return;
    if (root.SGB_ART) {
      var arts = host.querySelectorAll('[data-art]');
      for (var j = 0; j < arts.length; j++) {
        arts[j].innerHTML = root.SGB_ART[arts[j].getAttribute('data-art')] || '';
      }
    }
    var nodes = host.querySelectorAll('[data-ico]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var size = el.getAttribute('data-size') || 16;
      var sw = el.getAttribute('data-sw') || 1.6;
      el.style.display = 'inline-flex';
      el.style.alignItems = 'center';
      el.style.justifyContent = 'center';
      el.innerHTML = svg(el.getAttribute('data-ico'), { size: Number(size), sw: Number(sw), cls: el.getAttribute('data-cls') || '' });
    }
  }

  root.SGB = { svg: svg, hydrate: hydrate, EXTRA: EXTRA };
  if (root.document) {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', function () { hydrate(); });
    else hydrate();
  }
})(typeof window !== 'undefined' ? window : this);
