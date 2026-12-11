/* Page Notes content script: the overlay, notes on the page, sharing. */
(function () {
  'use strict';
  if (self.__pageNotes) {
    if (self.__pnOpen) { self.__pnOpen = false; self.__pageNotes.toggle(); }
    return;
  }
  var C = self.PageNotesCore, L = self.PageNotesLog, E = self.PageNotesEmoji, P = self.PageNotesPorts;
  if (!C || !L || !E || !P) return;
  var log = L.logger('content');
  var openNow = !!self.__pnOpen;
  self.__pnOpen = false;
  /* Demo mode (the welcome page sets self.__pnDemo before loading this file): the real overlay engine, but nothing is saved,
     no badge is set, and the page is told what the person did through 'page-notes:demo' events. */
  var DEMO = !!self.__pnDemo;
  function emitDemo(type) { if (DEMO) document.dispatchEvent(new CustomEvent('page-notes:demo', { detail: { type: type } })); }
  var dead = false;
  var timers = [];
  var cleanups = [];

  /* A copy left behind by an extension reload still sits in the page with its listeners. A new copy tells every
     older one to remove itself, then removes any element they left. */
  document.dispatchEvent(new CustomEvent('page-notes:takeover'));
  Array.prototype.slice.call(document.querySelectorAll('page-notes-root')).forEach(function (old) { old.remove(); });
  document.addEventListener('page-notes:takeover', teardown);

  var COLORS = ['#e5484d', '#2f5bea', '#1d7a45', '#f5b301', '#1b1b1f', '#ffffff'];
  var COLOR_NAMES = { '#e5484d': 'Red', '#2f5bea': 'Blue', '#1d7a45': 'Green', '#f5b301': 'Yellow', '#1b1b1f': 'Black', '#ffffff': 'White' };

  var host, shadow, ink, ictx, laser, lctx, layer, bar, panel, modal, banner, spot, toast, tip;
  var editor = null, picker = null, opener = null;
  var state = {
    notes: [], shared: [], showShared: true, open: false, tool: 'pen', color: COLORS[0], scope: 'page',
    history: [], future: [], drawing: null, pendingEmoji: '🌍', pendingGif: null, spotlight: false,
    href: location.href, pk: C.pageKey(location.href), sk: C.siteKey(location.href), laserPts: []
  };
  var anchorCache = new Map();
  var domNotes = new Map();
  var renderQueued = false;

  /* ---------- storage ---------- */

  function load() {
    if (DEMO) return Promise.resolve();
    return chrome.storage.local.get([state.pk, state.sk]).then(function (got) {
      var page = (got[state.pk] || []).map(function (n) { n.scope = 'page'; return n; });
      var site = (got[state.sk] || []).map(function (n) { n.scope = 'site'; return n; });
      state.notes = C.sanitizeNotes(page).map(function (n, i) { n.id = page[i] && page[i].id || n.id; n.scope = 'page'; return n; })
        .concat(C.sanitizeNotes(site).map(function (n, i) { n.id = site[i] && site[i].id || n.id; n.scope = 'site'; return n; }));
    });
  }

  function save() {
    if (DEMO) { emitDemo('change'); return Promise.resolve(); }
    var page = state.notes.filter(function (n) { return n.scope !== 'site'; });
    var site = state.notes.filter(function (n) { return n.scope === 'site'; });
    var set = {}, remove = [];
    if (page.length) set[state.pk] = page; else remove.push(state.pk);
    if (site.length) set[state.sk] = site; else remove.push(state.sk);
    var p = chrome.storage.local.set(set);
    if (remove.length) p = p.then(function () { return chrome.storage.local.remove(remove); });
    sendCount();
    return p.catch(function (e) { log.error('could not save notes', e); });
  }

  /* Tell the worker how many notes this page has, for the badge. */
  function sendCount() {
    if (DEMO) return;
    try {
      chrome.runtime.sendMessage({ type: 'count', n: state.notes.length }).catch(function (e) { log.debug('badge count not delivered (worker asleep or extension reloaded)', e); });
    } catch (e) { log.debug('badge count not sent (extension reloaded)', e); }
  }

  function mutate(fn) {
    state.history.push(JSON.stringify(state.notes));
    if (state.history.length > 60) state.history.shift();
    state.future = [];
    fn();
    save();
    render();
  }

  function undo() {
    if (!state.history.length) return;
    state.future.push(JSON.stringify(state.notes));
    state.notes = JSON.parse(state.history.pop());
    save(); render();
  }

  function redo() {
    if (!state.future.length) return;
    state.history.push(JSON.stringify(state.notes));
    state.notes = JSON.parse(state.future.pop());
    save(); render();
  }

  /* ---------- anchors ---------- */

  function cssPath(el) {
    var parts = [];
    var cur = el;
    while (cur && cur.nodeType === 1 && cur !== document.body && cur !== document.documentElement) {
      if (cur.id && /^[A-Za-z][\w-]{0,60}$/.test(cur.id) && document.querySelectorAll('#' + cur.id).length === 1) {
        parts.unshift('#' + cur.id);
        return parts.join(' > ');
      }
      var tag = cur.localName;
      if (!/^[a-z][a-z0-9-]*$/.test(tag)) return '';
      var i = 1, sib = cur;
      while ((sib = sib.previousElementSibling)) if (sib.localName === tag) i++;
      parts.unshift(tag + ':nth-of-type(' + i + ')');
      cur = cur.parentElement;
    }
    parts.unshift('body');
    return parts.join(' > ');
  }

  function pageAnchor() { return { sel: '', quote: '', ox: 0, oy: 0 }; }

  function makeAnchor(cx, cy) {
    var els = document.elementsFromPoint ? document.elementsFromPoint(cx, cy) : [];
    var el = null;
    for (var i = 0; i < els.length; i++) {
      var e = els[i];
      if (e === host || e === document.documentElement || e === document.body) continue;
      el = e; break;
    }
    if (!el) return pageAnchor();
    var sel = cssPath(el);
    if (!sel) return pageAnchor();
    var r = el.getBoundingClientRect();
    var q = C.normText(el.innerText || el.textContent).slice(0, 60);
    return { sel: sel, quote: q.length >= 6 ? q : '', ox: r.left + scrollX, oy: r.top + scrollY };
  }

  function findByQuote(quote) {
    var needle = quote.slice(0, 40);
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    var node, count = 0;
    while ((node = walker.nextNode()) && count++ < 20000) {
      if (node.nodeValue && C.normText(node.nodeValue).indexOf(needle.slice(0, 24)) >= 0) {
        var p = node.parentElement;
        while (p && p !== document.body) {
          if (C.normText(p.innerText || p.textContent).indexOf(needle) === 0) return p;
          p = p.parentElement;
        }
        return node.parentElement;
      }
    }
    return null;
  }

  /** Page coordinates of a note's origin now, and whether it had to fall back. */
  function originOf(a) {
    if (!a || (!a.sel && !a.quote)) return { x: a ? a.ox : 0, y: a ? a.oy : 0, moved: false };
    var key = a.sel + '|' + a.quote;
    var el = anchorCache.get(key);
    if (!el || !el.isConnected) {
      try { el = a.sel ? document.querySelector(a.sel) : null; } catch (e) { el = null; log.debug('saved selector no longer valid, falling back to the quote', e); }
      if (el && a.quote && C.normText(el.innerText || el.textContent).indexOf(a.quote.slice(0, 40)) !== 0) el = null;
      if (!el && a.quote) el = findByQuote(a.quote);
      anchorCache.set(key, el || false);
    }
    if (!el) return { x: a.ox, y: a.oy, moved: true };
    var r = el.getBoundingClientRect();
    if (!r.width && !r.height) return { x: a.ox, y: a.oy, moved: true };
    return { x: r.left + scrollX, y: r.top + scrollY, moved: false };
  }

  function toClient(o, x, y) { return [o.x + x - scrollX, o.y + y - scrollY]; }

  /* ---------- UI shell ---------- */

  var CSS_TEXT = [
    ':host{all:initial}',
    '*{box-sizing:border-box;font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif}',
    '#ink,#laser{position:fixed;left:0;top:0;pointer-events:none}',
    '#layer{position:fixed;inset:0;pointer-events:none;overflow:hidden}',
    '.n{position:absolute;pointer-events:none}',
    '.open .n{pointer-events:auto}',
    '.txt{white-space:pre-wrap;min-width:20px;line-height:1.25;font-weight:600;text-shadow:0 0 3px rgba(255,255,255,.9);outline:none}',
    '.sticky{background:#ffe58a;border-radius:6px;box-shadow:0 2px 8px rgba(0,0,0,.18);display:flex;flex-direction:column;overflow:hidden;color:#3a2e00}',
    '.sticky .hd{height:18px;cursor:move;background:rgba(0,0,0,.06);display:flex;justify-content:flex-end}',
    '.sticky .bd{flex:1;padding:8px 10px;font-size:16px;line-height:1.3;white-space:pre-wrap;overflow:auto;outline:none}',
    '.emo{line-height:1;user-select:none}',
    '.gif img{width:100%;height:100%;display:block;border-radius:6px}',
    '.gif .err{width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:#f0efea;color:#5f5f66;font-size:12px;border:1px dashed #a8a8a0;border-radius:6px;text-align:center;padding:6px}',
    '.blur{backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);background:rgba(240,240,236,.35);border-radius:4px}',
    '.open .blur{outline:1px dashed rgba(0,0,0,.35)}',
    '.shared{outline:2px dashed #6b3fc4;outline-offset:3px}',
    '.moved::after{content:"may have moved";position:absolute;left:0;top:-18px;font-size:10px;background:#fff4e5;color:#5c3200;padding:1px 5px;border-radius:4px;white-space:nowrap}',
    '.rz{position:absolute;right:-6px;bottom:-6px;width:14px;height:14px;border-radius:7px;background:#2f5bea;border:2px solid #fff;cursor:nwse-resize;display:none}',
    '.open.move .rz{display:block}',
    '.x{border:0;background:transparent;cursor:pointer;font-size:12px;line-height:1;padding:2px 6px;color:inherit;display:none}',
    '.open .x{display:block}',
    '#bar{position:fixed;top:16px;left:50%;transform:translateX(-50%);background:#1b1b1f;color:#fff;border-radius:14px;padding:5px;display:none;align-items:center;gap:2px;box-shadow:0 8px 24px rgba(0,0,0,.3);pointer-events:auto;flex-wrap:wrap;max-width:calc(100vw - 24px);cursor:default}',
    '#bar.open{display:flex}',
    '#bar button{width:36px;height:36px;border:0;border-radius:9px;background:transparent;color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:600}',
    '#bar button:hover{background:#33333a}',
    '#bar button.on{background:#2f5bea}',
    '#bar button.wide{width:auto;padding:0 10px}',
    '#bar .sep{width:1px;height:22px;background:#3a3a40;margin:0 3px}',
    '#bar .sw{width:18px;height:18px;border-radius:9px;border:2px solid transparent;cursor:pointer;padding:0;margin:0 2px}',
    '#bar .sw.on{border-color:#fff}',
    '#bar .share{background:#fff;color:#1b1b1f}',
    '#bar .share:hover{background:#e9e9e4}',
    '#tip{position:fixed;left:0;top:0;display:none;background:#1b1b1f;color:#fff;border:1px solid #3a3a40;border-radius:8px;padding:5px 9px;font-size:12px;font-weight:600;line-height:1.3;white-space:nowrap;pointer-events:none;box-shadow:0 6px 18px rgba(0,0,0,.3)}',
    '#tip.show{display:block}',
    '#bar svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}',
    '#panel,#modal{position:fixed;background:#fff;color:#1b1b1f;border-radius:14px;box-shadow:0 12px 32px rgba(0,0,0,.25);pointer-events:auto;display:none;font-size:13px}',
    '#panel{top:72px;left:50%;transform:translateX(-50%);width:380px;max-height:70vh;overflow:auto;padding:14px;outline:none}',
    '#modal{top:50%;left:50%;transform:translate(-50%,-50%);width:440px;max-width:calc(100vw - 24px);padding:22px;outline:none}',
    '.ph{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin-bottom:10px}',
    '.ph h3{margin:0;flex:1}',
    '.cls{width:30px;height:30px;flex:none;border:0;border-radius:8px;background:transparent;color:#5f5f66;font-size:22px;line-height:1;cursor:pointer;padding:0}',
    '.cls:hover{background:#f2f2ee;color:#1b1b1f}',
    '.cls:focus-visible,#bar button:focus-visible,.btn:focus-visible{outline:2px solid #2f5bea;outline-offset:1px}',
    'iframe{border:0;display:block;color-scheme:light;background:transparent}',
    '.pf{width:100%;height:400px}',
    '.ed{position:fixed;z-index:1}',
    '.txt.editing{visibility:hidden}',
    '.sticky.editing .bd{visibility:hidden}',
    '.show{display:block!important}',
    'h3{margin:0 0 10px;font-size:18px}',
    'input[type=text],input[type=search]{width:100%;height:36px;border:1px solid #dadad4;border-radius:9px;padding:0 10px;font-size:13px;margin:6px 0;color:#1b1b1f;background:#fff}',
    '.btn{height:40px;padding:0 14px;border:1px solid #dadad4;border-radius:10px;background:#fff;color:#1b1b1f;font-weight:600;font-size:13px;cursor:pointer}',
    '.btn.pri{background:#2f5bea;color:#fff;border-color:#2f5bea}',
    '.row{display:flex;gap:8px;align-items:center;margin-top:12px}',
    '.warn{background:#fff4e5;color:#5c3200;border-radius:10px;padding:10px 12px;margin:10px 0;line-height:1.4}',
    '.muted{color:#5f5f66;font-size:12px}',
    '#banner{position:fixed;top:0;left:0;right:0;background:#6b3fc4;color:#fff;display:none;align-items:center;gap:10px;padding:8px 14px;font-size:13px;pointer-events:auto}',
    '#banner.show{display:flex!important}',
    '#banner button{height:30px;padding:0 12px;border-radius:8px;border:1px solid rgba(255,255,255,.6);background:transparent;color:#fff;font-weight:600;cursor:pointer}',
    '#banner button.pri{background:#fff;color:#4a2a8c;border-color:#fff}',
    '#spot{position:fixed;inset:0;pointer-events:none;display:none}',
    '#toast{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:#1b1b1f;color:#fff;border-radius:10px;padding:10px 14px;font-size:13px;display:none;pointer-events:none;max-width:80vw}',
    '.list div{display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #eeeeea}',
    '.list span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.list button{border:0;background:#f2f2ee;border-radius:6px;padding:4px 8px;cursor:pointer}'
  ].join('\n');

  var ICON = {
    move: '<path d="M5 3l14 7-6 2-2 6z"/>',
    pen: '<path d="M4 20l4-1 11-11-3-3L5 16z"/>',
    highlighter: '<path d="M9 15l-3 5h6l1-2M9 15l7-11 4 3-7 11z"/>',
    rect: '<rect x="4" y="6" width="16" height="12" rx="1"/>',
    arrow: '<path d="M5 19L19 5M10 5h9v9"/>',
    sticky: '<path d="M4 4h16v10l-6 6H4z"/><path d="M14 20v-6h6"/>',
    emoji: '<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/>',
    laser: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8"/>',
    spot: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
    blur: '<rect x="3" y="6" width="18" height="12" rx="2" stroke-dasharray="2 2"/>',
    eraser: '<path d="M7 21h12M5 15l9-11 6 5-9 11H8z"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
    redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>'
  };

  function svg(name) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[name] + '</svg>'; }

  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') e.className = attrs[k];
      else if (k === 'style') e.style.cssText = attrs[k];
      else e.setAttribute(k, attrs[k]);
    });
    if (text != null) e.textContent = text;
    return e;
  }

  /** Add a listener and remember how to remove it when a newer copy of the extension takes over. */
  function listen(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    cleanups.push(function () { target.removeEventListener(type, fn, opts); });
  }

  /** False (after removing everything this copy added) when the extension was reloaded under it. */
  function alive() {
    if (dead) return false;
    var ok;
    try { ok = !!(chrome.runtime && chrome.runtime.id); } catch (e) { ok = false; /* a reloaded extension throws here */ }
    if (!ok) teardown();
    return ok;
  }

  /** Remove this copy's toolbar, listeners and timers. Runs when a newer copy starts or the extension is gone. */
  function teardown() {
    if (dead) return;
    dead = true;
    document.removeEventListener('page-notes:takeover', teardown);
    cleanups.forEach(function (fn) { try { fn(); } catch (e) { console.debug('page-notes: cleanup failed', e); } });
    timers.forEach(function (t) { clearTimeout(t); clearInterval(t); });
    try { chrome.storage.onChanged.removeListener(onStorageChanged); } catch (e) { console.debug('page-notes: storage listener already gone', e); }
    if (editor) { editor.frame.destroy(); editor = null; }
    if (picker) { picker.destroy(); picker = null; }
    if (host) { host.remove(); host = null; }
    if (self.__pageNotes === api) self.__pageNotes = null;
  }

  function ensureUI() {
    if (host) return;
    host = document.createElement('page-notes-root');
    host.style.cssText = 'all:initial;position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;';
    shadow = host.attachShadow({ mode: 'closed' });
    try {
      var sheet = new CSSStyleSheet();
      sheet.replaceSync(CSS_TEXT);
      shadow.adoptedStyleSheets = [sheet];
    } catch (e) {
      log.debug('constructable stylesheets not available here, using a style tag', e);
      var style = document.createElement('style');
      style.textContent = CSS_TEXT;
      shadow.appendChild(style);
    }
    ['keydown', 'keyup', 'keypress'].forEach(function (type) {
      shadow.addEventListener(type, function (e) { e.stopPropagation(); });
    });
    ink = el('canvas', { id: 'ink' });
    laser = el('canvas', { id: 'laser' });
    layer = el('div', { id: 'layer' });
    spot = el('div', { id: 'spot' });
    bar = el('div', { id: 'bar', role: 'toolbar', 'aria-label': 'Page Notes tools' });
    panel = el('div', { id: 'panel', role: 'dialog', tabindex: '-1', 'aria-label': 'Page Notes panel' });
    modal = el('div', { id: 'modal', role: 'dialog', 'aria-modal': 'true', tabindex: '-1', 'aria-label': 'Share notes' });
    banner = el('div', { id: 'banner' });
    toast = el('div', { id: 'toast', role: 'status' });
    tip = el('div', { id: 'tip', 'aria-hidden': 'true' });
    [ink, layer, laser, spot, bar, panel, modal, banner, toast, tip].forEach(function (n) { shadow.appendChild(n); });
    ictx = ink.getContext('2d');
    lctx = laser.getContext('2d');
    buildBar();
    wireTips();
    (document.documentElement || document.body).appendChild(host);
    ink.addEventListener('pointerdown', onDown);
    ink.addEventListener('pointermove', onMove);
    ink.addEventListener('pointerup', onUp);
    ink.addEventListener('pointercancel', onUp);
    listen(window, 'scroll', queueRender, { passive: true });
    listen(window, 'resize', function () { sizeCanvases(); queueRender(); });
    listen(document, 'keydown', onKey, true);
    listen(document, 'mousemove', onSpotMove, { passive: true });
    sizeCanvases();
  }

  function sizeCanvases() {
    if (!ink) return;
    var dpr = devicePixelRatio || 1;
    [ink, laser].forEach(function (c) {
      c.width = Math.round(innerWidth * dpr); c.height = Math.round(innerHeight * dpr);
      c.style.width = innerWidth + 'px'; c.style.height = innerHeight + 'px';
    });
    if (ictx) ictx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (lctx) lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  var TOOLS = [
    ['move', 'Move and resize (V)'], ['pen', 'Pen (P)'], ['highlighter', 'Highlighter (H)'], ['rect', 'Box (R)'], ['arrow', 'Arrow (A)'],
    ['text', 'Text (T)'], ['sticky', 'Sticky note (S)'], ['emoji', 'Emoji sticker (J)'], ['gif', 'GIF (G)'], '|',
    ['laser', 'Laser (L)'], ['spot', 'Spotlight (F)'], ['blur', 'Blur private parts (B)'], ['eraser', 'Eraser (E)']
  ];

  function buildBar() {
    bar.textContent = '';
    TOOLS.forEach(function (t) {
      if (t === '|') { bar.appendChild(el('span', { class: 'sep' })); return; }
      var b = el('button', { 'aria-label': t[1], 'data-tool': t[0] });
      if (t[0] === 'gif') b.title = t[1]; else b.setAttribute('data-tip', t[1]);
      if (t[0] === 'text') b.textContent = 'T';
      else if (t[0] === 'gif') { b.textContent = 'GIF'; b.className = 'wide'; }
      else b.innerHTML = svg(t[0]);
      b.addEventListener('click', function () { pickTool(t[0]); });
      bar.appendChild(b);
    });
    bar.appendChild(el('span', { class: 'sep' }));
    COLORS.forEach(function (c) {
      var cname = COLOR_NAMES[c] || c;
      var s = el('button', { class: 'sw', 'aria-label': cname, 'data-tip': cname, 'data-color': c, style: 'background:' + c });
      s.addEventListener('click', function () { state.color = c; refreshBar(); });
      bar.appendChild(s);
    });
    bar.appendChild(el('span', { class: 'sep' }));
    var scope = el('button', { class: 'wide', 'data-scope': '1' });
    scope.addEventListener('click', function () { state.scope = state.scope === 'page' ? 'site' : 'page'; refreshBar(); });
    bar.appendChild(scope);
    [['undo', 'Undo (Ctrl+Z)', undo], ['redo', 'Redo (Ctrl+Shift+Z)', redo], ['list', 'Notes on this page', showList]].forEach(function (a) {
      var b = el('button', { 'aria-label': a[1], 'data-tip': a[1], 'data-act': a[0] });
      b.innerHTML = svg(a[0]);
      b.addEventListener('click', a[2]);
      bar.appendChild(b);
    });
    var share = el('button', { class: 'wide share', title: 'Share these notes', 'data-act': 'share' }, 'Share');
    share.addEventListener('click', openShare);
    bar.appendChild(share);
    var close = el('button', { 'aria-label': 'Close (Esc)', 'data-tip': 'Close (Esc)' });
    close.innerHTML = svg('close');
    close.addEventListener('click', function () { setOpen(false); });
    bar.appendChild(close);
    refreshBar();
  }

  /* ---------- tooltips on the icon-only toolbar buttons ----------
     Text is the button's aria-label ("Name (key)"). They show after 400 ms of hover or keyboard focus,
     never for touch, and never while drawing or presenting (laser or spotlight). */

  var TIP_DELAY = 400;
  var tipTimer = null, tipFor = null;

  function tipBlocked() { return !!state.drawing || state.tool === 'laser' || state.spotlight; }

  function hideTip() {
    if (tipTimer) { clearTimeout(tipTimer); tipTimer = null; }
    tipFor = null;
    if (tip) tip.classList.remove('show');
  }

  function scheduleTip(btn) {
    hideTip();
    if (!btn || tipBlocked()) return;
    tipFor = btn;
    tipTimer = later(function () {
      tipTimer = null;
      if (tipFor !== btn || tipBlocked() || !btn.isConnected || !state.open) return;
      tip.textContent = btn.getAttribute('data-tip');
      tip.classList.add('show');
      var r = btn.getBoundingClientRect();
      var w = tip.offsetWidth;
      tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, Math.round(r.left + r.width / 2 - w / 2))) + 'px';
      tip.style.top = Math.round(r.bottom + 8) + 'px';
    }, TIP_DELAY);
  }

  function wireTips() {
    var tipTarget = function (e) { return e.target && e.target.closest ? e.target.closest('[data-tip]') : null; };
    bar.addEventListener('pointerover', function (e) {
      if (e.pointerType === 'touch') return;
      var b = tipTarget(e);
      if (b && b !== tipFor) scheduleTip(b);
    });
    bar.addEventListener('pointerout', function (e) {
      var b = tipTarget(e);
      if (b && !b.contains(e.relatedTarget)) hideTip();
    });
    bar.addEventListener('focusin', function (e) {
      var b = tipTarget(e);
      if (b && b.matches(':focus-visible')) scheduleTip(b);
    });
    bar.addEventListener('focusout', hideTip);
    bar.addEventListener('pointerdown', hideTip);
    bar.addEventListener('click', hideTip);
  }

  function refreshBar() {
    if (!bar) return;
    if (tipBlocked()) hideTip();
    bar.querySelectorAll('[data-tool]').forEach(function (b) {
      var t = b.getAttribute('data-tool');
      b.classList.toggle('on', t === state.tool || (t === 'spot' && state.spotlight));
    });
    bar.querySelectorAll('[data-color]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-color') === state.color); });
    var sc = bar.querySelector('[data-scope]');
    if (sc) {
      var h = location.hostname, hs = C.shortHost(h);
      sc.textContent = state.scope === 'page' ? 'Show on: this page' : 'Show on: all of ' + hs;
      var what = state.scope === 'page'
        ? 'New notes show only on this page. Click to show them on every page of ' + h + '.'
        : 'New notes show on every page of ' + h + '. Click to show them only on this page.';
      sc.title = what;
      sc.setAttribute('aria-label', sc.textContent + '. ' + what);
    }
    bar.classList.toggle('open', state.open);
    layer.classList.toggle('open', state.open);
    layer.classList.toggle('move', state.open && state.tool === 'move');
    ink.style.pointerEvents = state.open && state.tool !== 'move' ? 'auto' : 'none';
    ink.style.cursor = state.tool === 'eraser' ? 'cell' : state.tool === 'laser' ? 'none' : 'crosshair';
  }

  function pickTool(t) {
    if (t === 'spot') { state.spotlight = !state.spotlight; spot.style.display = state.spotlight ? 'block' : 'none'; if (state.spotlight) emitDemo('spot'); refreshBar(); return; }
    state.tool = t;
    hidePanel();
    if (t === 'emoji' || t === 'gif') showPicker(t);
    refreshBar();
    render();
  }

  function setOpen(v) {
    ensureUI();
    state.open = v;
    if (!v) { hideTip(); endEdit(); hidePanel(); hideModal(); state.spotlight = false; spot.style.display = 'none'; state.drawing = null; }
    refreshBar();
    render();
  }

  /** setTimeout that a takeover can cancel. */
  function later(fn, ms) { var t = setTimeout(fn, ms); timers.push(t); return t; }

  function showToast(msg) {
    toast.textContent = msg;
    toast.style.display = 'block';
    clearTimeout(showToast.t);
    showToast.t = later(function () { toast.style.display = 'none'; }, 3200);
  }

  /* ---------- drawing ---------- */

  function pagePt(e) { return [e.clientX + scrollX, e.clientY + scrollY]; }

  /* Demo mode: the drawing canvas covers the whole welcome page, so a click on a button the page marked with data-pn-click
     (its quest card, the skip link, the key cap) is passed through to that button. */
  function demoClickTarget(x, y) {
    if (!DEMO) return null;
    var list = document.elementsFromPoint(x, y);
    for (var i = 0; i < list.length; i++) {
      var n = list[i];
      if (n === host || !n.closest) continue;
      var t = n.closest('button, a, summary, input, label');
      if (t && t.closest('[data-pn-click]')) return t;
    }
    return null;
  }

  function onDown(e) {
    if (!alive()) return;
    if (!state.open || e.button !== 0) return;
    hideTip();
    var through = demoClickTarget(e.clientX, e.clientY);
    if (through) { e.preventDefault(); through.click(); return; }
    e.preventDefault();
    ink.setPointerCapture(e.pointerId);
    var t = state.tool;
    if (t === 'laser') { state.drawing = { laser: true }; emitDemo('laser'); return; }
    if (t === 'eraser') { state.drawing = { erase: true }; eraseAt(e.clientX, e.clientY); return; }
    var anchor = makeAnchor(e.clientX, e.clientY);
    var p = pagePt(e);
    var rel = [p[0] - anchor.ox, p[1] - anchor.oy];
    if (t === 'pen' || t === 'highlighter') {
      state.drawing = { note: { id: C.newId(), type: 'stroke', tool: t, color: state.color, width: t === 'highlighter' ? 16 : 4, pts: [rel], anchor: anchor, scope: state.scope } };
    } else if (t === 'rect' || t === 'arrow') {
      state.drawing = { note: { id: C.newId(), type: t, color: state.color, width: 4, a: rel, b: rel.slice(), anchor: anchor, scope: state.scope } };
    } else if (t === 'blur') {
      state.drawing = { note: { id: C.newId(), type: 'blur', x: rel[0], y: rel[1], w: 1, h: 1, anchor: anchor, scope: state.scope }, start: rel };
    } else if (t === 'text') {
      var n = { id: C.newId(), type: 'text', text: '', color: state.color, fs: 22, x: rel[0], y: rel[1] - 12, anchor: anchor, scope: state.scope };
      mutate(function () { state.notes.push(n); });
      focusEdit(n.id);
    } else if (t === 'sticky') {
      var s = { id: C.newId(), type: 'sticky', text: '', bg: '#ffe58a', w: 200, h: 140, x: rel[0], y: rel[1], anchor: anchor, scope: state.scope };
      mutate(function () { state.notes.push(s); });
      focusEdit(s.id);
    } else if (t === 'emoji') {
      var em = { id: C.newId(), type: 'emoji', ch: state.pendingEmoji, size: 64, x: rel[0] - 32, y: rel[1] - 32, anchor: anchor, scope: state.scope };
      mutate(function () { state.notes.push(em); });
    } else if (t === 'gif') {
      if (!state.pendingGif) { showPicker('gif'); return; }
      var g = state.pendingGif;
      var gn = { id: C.newId(), type: 'gif', url: g.url, w: g.w, h: g.h, x: rel[0], y: rel[1], anchor: anchor, scope: state.scope };
      mutate(function () { state.notes.push(gn); });
      state.pendingGif = null;
      pickTool('move');
    }
  }

  function onMove(e) {
    if (!alive()) return;
    var d = state.drawing;
    if (state.tool === 'laser' && state.open) { state.laserPts.push([e.clientX, e.clientY, performance.now()]); drawLaser(); }
    if (!d) return;
    if (d.erase) { eraseAt(e.clientX, e.clientY); return; }
    if (!d.note) return;
    var p = pagePt(e), n = d.note, rel = [p[0] - n.anchor.ox, p[1] - n.anchor.oy];
    if (n.type === 'stroke') n.pts.push(rel);
    else if (n.type === 'rect' || n.type === 'arrow') n.b = rel;
    else if (n.type === 'blur') {
      n.x = Math.min(d.start[0], rel[0]); n.y = Math.min(d.start[1], rel[1]);
      n.w = Math.abs(rel[0] - d.start[0]); n.h = Math.abs(rel[1] - d.start[1]);
    }
    render();
  }

  function onUp() {
    if (!alive()) return;
    focusEditor();
    var d = state.drawing;
    state.drawing = null;
    if (!d || !d.note) return;
    var n = d.note;
    if (n.type === 'stroke') {
      n.pts = C.simplify(n.pts, 0.6);
      if (n.pts.length === 1) n.pts.push([n.pts[0][0] + 0.5, n.pts[0][1] + 0.5]);
    }
    if (n.type === 'blur' && (n.w < 6 || n.h < 6)) { render(); return; }
    if ((n.type === 'rect' || n.type === 'arrow') && Math.hypot(n.b[0] - n.a[0], n.b[1] - n.a[1]) < 4) { render(); return; }
    mutate(function () { state.notes.push(n); });
  }

  function eraseAt(cx, cy) {
    var hit = null;
    for (var i = state.notes.length - 1; i >= 0 && !hit; i--) {
      var n = state.notes[i];
      var o = originOf(n.anchor);
      var p = [cx + scrollX - o.x, cy + scrollY - o.y];
      if (n.type === 'stroke' && C.distToPolyline(p, n.pts) < n.width / 2 + 8) hit = n;
      else if (n.type === 'arrow' && C.distToSegment(p, n.a, n.b) < 10) hit = n;
      else if (n.type === 'rect') {
        var x1 = Math.min(n.a[0], n.b[0]), x2 = Math.max(n.a[0], n.b[0]), y1 = Math.min(n.a[1], n.b[1]), y2 = Math.max(n.a[1], n.b[1]);
        var edge = Math.min(Math.abs(p[0] - x1), Math.abs(p[0] - x2), Math.abs(p[1] - y1), Math.abs(p[1] - y2));
        if (p[0] > x1 - 8 && p[0] < x2 + 8 && p[1] > y1 - 8 && p[1] < y2 + 8 && edge < 10) hit = n;
      } else if (n.type === 'blur' && p[0] >= n.x && p[0] <= n.x + n.w && p[1] >= n.y && p[1] <= n.y + n.h) hit = n;
    }
    if (hit) mutate(function () { state.notes = state.notes.filter(function (x) { return x !== hit; }); });
  }

  function drawLaser() {
    var now = performance.now();
    state.laserPts = state.laserPts.filter(function (p) { return now - p[2] < 700; });
    lctx.clearRect(0, 0, innerWidth, innerHeight);
    var pts = state.laserPts;
    for (var i = 1; i < pts.length; i++) {
      var age = (now - pts[i][2]) / 700;
      lctx.strokeStyle = 'rgba(229,72,77,' + (1 - age).toFixed(2) + ')';
      lctx.lineWidth = 6 * (1 - age) + 1;
      lctx.lineCap = 'round';
      lctx.beginPath(); lctx.moveTo(pts[i - 1][0], pts[i - 1][1]); lctx.lineTo(pts[i][0], pts[i][1]); lctx.stroke();
    }
    var last = pts[pts.length - 1];
    if (last) { lctx.fillStyle = '#e5484d'; lctx.beginPath(); lctx.arc(last[0], last[1], 7, 0, Math.PI * 2); lctx.fill(); }
    if (pts.length && !drawLaser.queued) { drawLaser.queued = true; requestAnimationFrame(function () { drawLaser.queued = false; drawLaser(); }); }
  }

  function onSpotMove(e) {
    if (!state.spotlight || !spot) return;
    spot.style.background = 'radial-gradient(circle at ' + e.clientX + 'px ' + e.clientY + 'px, transparent 140px, rgba(0,0,0,.62) 150px)';
  }

  /* ---------- render ---------- */

  function queueRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(function () { renderQueued = false; render(); });
  }

  function visibleNotes() {
    var list = state.notes.slice();
    if (state.showShared) list = list.concat(state.shared);
    if (state.drawing && state.drawing.note) list.push(state.drawing.note);
    return list;
  }

  function render() {
    if (!host) return;
    var list = visibleNotes();
    ictx.clearRect(0, 0, innerWidth, innerHeight);
    var seen = new Set();
    list.forEach(function (n) {
      var o = originOf(n.anchor);
      if (n.type === 'stroke') drawStroke(n, o);
      else if (n.type === 'rect' || n.type === 'arrow') drawShape(n, o);
      else { seen.add(n.id); placeDom(n, o); }
    });
    domNotes.forEach(function (node, id) { if (!seen.has(id)) { node.remove(); domNotes.delete(id); } });
    if (editor) { if (domNotes.has(editor.id)) placeEditor(); else endEdit(); }
  }

  function drawStroke(n, o) {
    if (!n.pts.length) return;
    ictx.save();
    ictx.lineJoin = 'round';
    ictx.lineCap = n.tool === 'highlighter' ? 'butt' : 'round';
    ictx.globalAlpha = n.tool === 'highlighter' ? 0.35 : 1;
    ictx.strokeStyle = n.color;
    ictx.lineWidth = n.width;
    ictx.beginPath();
    var p0 = toClient(o, n.pts[0][0], n.pts[0][1]);
    ictx.moveTo(p0[0], p0[1]);
    for (var i = 1; i < n.pts.length - 1; i++) {
      var a = toClient(o, n.pts[i][0], n.pts[i][1]);
      var b = toClient(o, n.pts[i + 1][0], n.pts[i + 1][1]);
      ictx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    }
    var pl = toClient(o, n.pts[n.pts.length - 1][0], n.pts[n.pts.length - 1][1]);
    ictx.lineTo(pl[0], pl[1]);
    ictx.stroke();
    ictx.restore();
  }

  function drawShape(n, o) {
    var a = toClient(o, n.a[0], n.a[1]), b = toClient(o, n.b[0], n.b[1]);
    ictx.save();
    ictx.strokeStyle = n.color; ictx.lineWidth = n.width; ictx.lineCap = 'round'; ictx.lineJoin = 'round';
    if (n.type === 'rect') ictx.strokeRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
    else {
      var ang = Math.atan2(b[1] - a[1], b[0] - a[0]), h = 14 + n.width * 2;
      ictx.beginPath(); ictx.moveTo(a[0], a[1]); ictx.lineTo(b[0], b[1]);
      ictx.moveTo(b[0] - h * Math.cos(ang - 0.45), b[1] - h * Math.sin(ang - 0.45)); ictx.lineTo(b[0], b[1]);
      ictx.lineTo(b[0] - h * Math.cos(ang + 0.45), b[1] - h * Math.sin(ang + 0.45));
      ictx.stroke();
    }
    ictx.restore();
  }

  function isShared(n) { return state.shared.indexOf(n) >= 0; }

  function placeDom(n, o) {
    var node = domNotes.get(n.id);
    if (!node) { node = buildDom(n); domNotes.set(n.id, node); layer.appendChild(node); }
    var p = toClient(o, n.x, n.y);
    node.style.left = p[0] + 'px';
    node.style.top = p[1] + 'px';
    if (n.type === 'sticky' || n.type === 'gif' || n.type === 'blur') { node.style.width = n.w + 'px'; node.style.height = n.h + 'px'; }
    if (n.type === 'emoji') node.style.fontSize = n.size + 'px';
    if (n.type === 'text') { node.style.color = n.color; node.style.fontSize = n.fs + 'px'; }
    node.classList.toggle('moved', o.moved);
  }

  function buildDom(n) {
    var shared = isShared(n);
    var node = el('div', { class: 'n' + (shared ? ' shared' : '') });
    if (n.type === 'text') {
      node.classList.add('txt');
      node.textContent = n.text;
      if (!shared) editable(node, n, node);
    } else if (n.type === 'sticky') {
      node.classList.add('sticky');
      node.style.background = n.bg;
      var hd = el('div', { class: 'hd' });
      var body = el('div', { class: 'bd' });
      body.textContent = n.text;
      node.appendChild(hd); node.appendChild(body);
      if (!shared) {
        var x = el('button', { class: 'x', 'aria-label': 'Delete note', title: 'Delete' }, '×');
        x.addEventListener('click', function () { removeNote(n); });
        hd.appendChild(x);
        editable(body, n, node);
        dragger(hd, n);
      }
    } else if (n.type === 'emoji') {
      node.classList.add('emo');
      node.textContent = n.ch;
    } else if (n.type === 'gif') {
      node.classList.add('gif');
      var img = el('img', { alt: 'GIF', referrerpolicy: 'no-referrer', draggable: 'false' });
      img.addEventListener('error', function () { node.textContent = ''; node.appendChild(el('div', { class: 'err' }, "GIF can't load here")); });
      img.src = n.url;
      node.appendChild(img);
      node.appendChild(el('div', { class: 'muted', style: 'font-size:9px;text-align:right;color:#5f5f66' }, 'via GIPHY'));
    } else if (n.type === 'blur') {
      node.classList.add('blur');
    }
    if (!shared && n.type !== 'text' && n.type !== 'sticky') dragger(node, n);
    if (!shared && (n.type === 'sticky' || n.type === 'gif' || n.type === 'blur' || n.type === 'emoji')) {
      var rz = el('div', { class: 'rz', title: 'Resize' });
      node.appendChild(rz);
      resizer(rz, n);
    }
    node.addEventListener('pointerdown', function (e) {
      if (state.open && state.tool === 'eraser' && !shared) { e.preventDefault(); e.stopPropagation(); removeNote(n); }
    }, true);
    return node;
  }

  function removeNote(n) { mutate(function () { state.notes = state.notes.filter(function (x) { return x.id !== n.id; }); }); }

  function editable(target, n, node) {
    target.addEventListener('pointerdown', function (e) {
      if (!state.open || state.tool === 'eraser') return;
      if (n.type === 'text' && state.tool === 'move') return;
      e.preventDefault(); e.stopPropagation();
      startEdit(n.id);
    });
    if (n.type === 'text') dragger(node, n, true);
  }

  /* ---------- frames: the picker and the text editor ---------- */

  /**
   * An extension frame that talks to this script over a private port. The frame's address carries a random token;
   * after it loads we post one init (token + a port) to the extension's own origin, and use the port from then on.
   * The page never sees the token, so it cannot make the frame accept anything.
   * validate checks every message from the frame; onMsg gets only the clean ones.
   */
  function makeFrame(file, title, init, validate, onMsg) {
    var token = P.newToken();
    var iframe = el('iframe', { title: title });
    var port = null, timer = null;
    var f = {
      iframe: iframe,
      ready: false,
      post: function (m) { if (port) port.postMessage(m); },
      focus: function () {
        // A frame that already has the keyboard (it takes it itself when it starts) must not be refocused: that blurs it mid-word.
        if (shadow && shadow.activeElement === iframe) return;
        try { iframe.focus(); } catch (e) { log.debug('could not focus a frame', e); }
        if (f.ready) f.post({ type: 'focus' });
      },
      destroy: function () {
        clearTimeout(timer);
        if (port) { port.onmessage = null; port.close(); port = null; }
        // Leave the document a moment later, not inside the click or key that closed it: removing a frame while the browser
        // still waits to hear that its input was handled can leave that input (and a test driving it) hanging.
        // Give the keyboard back to the page now, so shortcuts work straight away while the frame is still leaving.
        try { if (shadow && shadow.activeElement === iframe) iframe.blur(); } catch (e) { log.debug('could not blur a frame', e); }
        iframe.style.display = 'none';
        setTimeout(function () { iframe.remove(); }, 50);
      }
    };
    iframe.addEventListener('load', function () {
      if (port || dead) return;
      var ch = new MessageChannel();
      port = ch.port1;
      port.onmessage = function (e) {
        var m = validate(e.data);
        if (!m) { log.debug('ignored a message from a frame that did not pass the check'); return; }
        if (m.type === 'ready') { f.ready = true; clearTimeout(timer); f.focus(); }
        onMsg(m);
      };
      // The frame's origin is the real extension id, even when its address uses the hidden (dynamic) one.
      iframe.contentWindow.postMessage(Object.assign({ type: 'init', token: token }, init), 'chrome-extension://' + chrome.runtime.id, [ch.port2]);
    });
    timer = later(function () {
      if (f.ready) return;
      log.warn('a Page Notes frame did not start; this page may block frames');
      showToast('Page Notes could not open its ' + title.toLowerCase() + ' on this page.');
      if (editor && editor.frame === f) endEdit();
    }, 5000);
    iframe.src = chrome.runtime.getURL(file) + '#' + token;
    return f;
  }

  var EDIT_FONT = 'Inter,system-ui,-apple-system,"Segoe UI",sans-serif';

  /** How the text box looks, so the editor frame matches the note under it. */
  function editStyle(n) {
    if (n.type === 'sticky') return { color: '#3a2e00', bg: n.bg, fontSize: 16, lineHeight: 1.3, fontWeight: 400, padding: '8px 10px', fontFamily: EDIT_FONT, shadow: false, scroll: true };
    return { color: n.color, bg: 'transparent', fontSize: Math.max(6, Math.min(200, Math.round(n.fs) || 22)), lineHeight: 1.25, fontWeight: 600, padding: '0px', fontFamily: EDIT_FONT, shadow: true, scroll: false };
  }

  /** Start typing in a text or sticky note: an editor frame goes exactly over its text box. */
  function startEdit(id) {
    var n = find(id);
    if (!n || !shadow || (n.type !== 'text' && n.type !== 'sticky')) return;
    if (editor && editor.id === id) { editor.frame.focus(); return; }
    endEdit();
    render();
    var node = domNotes.get(id);
    if (!node) return;
    var e = { id: id, text: n.text, orig: n.text, before: JSON.stringify(state.notes), frame: null, buffer: '' };
    e.frame = makeFrame('editor.html', 'Note text editor', { text: n.text, style: editStyle(n) }, P.fromEditor, onEditorMsg);
    e.frame.iframe.className = 'ed';
    shadow.insertBefore(e.frame.iframe, laser);
    node.classList.add('editing');
    editor = e;
    placeEditor();
  }

  function onEditorMsg(m) {
    if (!editor) return;
    if (m.type === 'done') { endEdit(); return; }
    if (m.type === 'ready') {
      // The keys typed while the frame was starting go in now.
      if (editor.buffer) { editor.frame.post({ type: 'insert', text: editor.buffer }); editor.buffer = ''; }
      return;
    }
    if (m.type === 'text') setEditText(m.text);
  }

  /** The note's text while it is being edited: kept in the note and in its (hidden) box so the frame can follow its size. */
  function setEditText(text) {
    var n = find(editor.id), node = domNotes.get(editor.id);
    if (!n) return;
    editor.text = text;
    n.text = text;
    if (node) (n.type === 'sticky' ? node.querySelector('.bd') : node).textContent = text;
    placeEditor();
  }

  /** Put the editor frame over the note's text box (the sticky body, or the text itself). */
  function placeEditor() {
    if (!editor) return;
    var node = domNotes.get(editor.id), n = find(editor.id);
    if (!node || !n) return;
    var box = n.type === 'sticky' ? node.querySelector('.bd') : node;
    var r = box.getBoundingClientRect();
    var f = editor.frame.iframe;
    f.style.left = r.left + 'px';
    f.style.top = r.top + 'px';
    if (n.type === 'sticky') { f.style.width = r.width + 'px'; f.style.height = r.height + 'px'; }
    else { f.style.width = Math.max(40, Math.ceil(r.width) + 6) + 'px'; f.style.height = Math.max(Math.ceil(r.height), Math.ceil(n.fs * 1.25)) + 'px'; }
  }

  /** Finish the edit: an empty text note goes away; changed text is one undo step and is saved. */
  function endEdit() {
    var e = editor;
    if (!e) return;
    editor = null;
    e.frame.destroy();
    var node = domNotes.get(e.id);
    if (node) node.classList.remove('editing');
    var n = find(e.id);
    if (!n) return;
    if (n.type === 'text' && !String(e.text).trim()) { removeNote(n); return; }
    if (e.text !== e.orig) {
      state.history.push(e.before);
      if (state.history.length > 60) state.history.shift();
      state.future = [];
      save();
    }
    render();
  }

  function focusEditor() { if (editor) editor.frame.focus(); }

  /**
   * While the editor frame is still starting (a few tens of milliseconds) the keys a quick typist sends land on the
   * page. Keep them here instead and hand them to the frame when it is ready. Returns true when it took the key.
   */
  function bufferKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    var k = e.key;
    if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); endEdit(); return true; }
    if (k.length === 1) editor.buffer += k;
    else if (k === 'Enter') editor.buffer += '\n';
    else if (k === 'Backspace') editor.buffer = editor.buffer.slice(0, -1);
    else return false;
    setEditText((editor.orig + editor.buffer).slice(0, P.MAX_TEXT));
    e.preventDefault(); e.stopPropagation();
    return true;
  }

  // A note made by a mouse press gets its frame (and focus) while the press is still going on.
  function focusEdit(id) { startEdit(id); }

  function find(id) { for (var i = 0; i < state.notes.length; i++) if (state.notes[i].id === id) return state.notes[i]; return null; }

  function dragger(handle, n, onlyMove) {
    handle.addEventListener('pointerdown', function (e) {
      if (!state.open || state.tool !== 'move' && !(n.type === 'sticky' && handle.classList.contains('hd'))) return;
      if (onlyMove && state.tool !== 'move') return;
      e.preventDefault(); e.stopPropagation();
      var sx = e.clientX, sy = e.clientY, ox = n.x, oy = n.y, before = JSON.stringify(state.notes);
      function mv(ev) { var m = find(n.id); if (!m) return; m.x = ox + ev.clientX - sx; m.y = oy + ev.clientY - sy; render(); }
      function up() {
        removeEventListener('pointermove', mv, true); removeEventListener('pointerup', up, true);
        state.history.push(before); state.future = []; save();
      }
      addEventListener('pointermove', mv, true); addEventListener('pointerup', up, true);
    });
  }

  function resizer(handle, n) {
    handle.addEventListener('pointerdown', function (e) {
      if (!state.open || state.tool !== 'move') return;
      e.preventDefault(); e.stopPropagation();
      var sx = e.clientX, sy = e.clientY, w = n.w, h = n.h, size = n.size, before = JSON.stringify(state.notes);
      function mv(ev) {
        var m = find(n.id); if (!m) return;
        var dx = ev.clientX - sx, dy = ev.clientY - sy;
        if (m.type === 'emoji') m.size = Math.max(16, Math.min(400, size + Math.max(dx, dy)));
        else { m.w = Math.max(40, w + dx); m.h = Math.max(30, h + dy); }
        render();
      }
      function up() {
        removeEventListener('pointermove', mv, true); removeEventListener('pointerup', up, true);
        state.history.push(before); state.future = []; save();
      }
      addEventListener('pointermove', mv, true); addEventListener('pointerup', up, true);
    });
  }

  /* ---------- panels: emoji, GIF, list ---------- */

  function hidePanel() {
    var leaving = null;
    if (picker) { leaving = picker.iframe; picker.destroy(); picker = null; }
    if (panel) {
      panel.classList.remove('show');
      // The picker frame is removed by destroy a moment later; everything else goes now.
      Array.prototype.slice.call(panel.childNodes).forEach(function (c) { if (c !== leaving) c.remove(); });
    }
  }
  function hideModal() { if (modal) { modal.classList.remove('show'); modal.textContent = ''; } }

  /** Give focus back to the toolbar button that opened a panel. */
  function restoreFocus() {
    var t = opener && opener.isConnected ? opener : bar && bar.querySelector('button');
    opener = null;
    if (t) t.focus();
  }
  function closePanel() { hidePanel(); restoreFocus(); }
  function closeModal() { hideModal(); restoreFocus(); }

  /** The header every panel shares: its name and a close button. */
  function panelHeader(title, onClose) {
    var h = el('div', { class: 'ph' });
    h.appendChild(el('h3', null, title));
    var x = el('button', { class: 'cls', type: 'button', 'aria-label': 'Close', title: 'Close (Esc)' }, '×');
    x.addEventListener('click', onClose);
    h.appendChild(x);
    return h;
  }

  /** The emoji and GIF picker: one extension frame, so what is typed in it never reaches the page. */
  function showPicker(tab) {
    hidePanel();
    opener = bar.querySelector('[data-tool="' + tab + '"]');
    panel.appendChild(panelHeader('Emoji and GIFs', closePanel));
    var f = makeFrame('picker.html', 'Emoji and GIF picker', { tab: tab }, function (d) {
      return P.fromPicker(d, { isEmoji: E.isEmoji, isGiphyMedia: C.isGiphyMedia });
    }, onPickerMsg);
    f.iframe.className = 'pf';
    panel.appendChild(f.iframe);
    picker = f;
    panel.classList.add('show');
  }

  function onPickerMsg(m) {
    if (m.type === 'tab') { state.tool = m.tab; refreshBar(); }
    else if (m.type === 'close') closePanel();
    else if (m.type === 'pick-emoji') { state.pendingEmoji = m.ch; hidePanel(); showToast('Click the page to place ' + m.ch); }
    else if (m.type === 'pick-gif') { state.pendingGif = { url: m.url, w: m.w, h: m.h }; hidePanel(); showToast('Click the page to place the GIF'); }
  }

  function label(n) {
    if (n.type === 'text' || n.type === 'sticky') return (n.type === 'sticky' ? 'Sticky: ' : 'Text: ') + (n.text || '(empty)');
    if (n.type === 'emoji') return 'Sticker ' + n.ch;
    return { stroke: n.tool === 'highlighter' ? 'Highlight' : 'Drawing', rect: 'Box', arrow: 'Arrow', gif: 'GIF', blur: 'Blurred area' }[n.type] || n.type;
  }

  function showList() {
    hidePanel();
    opener = bar.querySelector('[data-act="list"]');
    panel.appendChild(panelHeader('Notes here (' + state.notes.length + ')', closePanel));
    var list = el('div', { class: 'list' });
    state.notes.forEach(function (n) {
      var row = el('div');
      var o = originOf(n.anchor);
      row.appendChild(el('span', null, label(n) + (n.scope === 'site' ? ' · all of ' + location.hostname : '') + (o.moved ? ' · may have moved' : '')));
      var go = el('button', null, 'Show');
      go.addEventListener('click', function () {
        var y = o.y + (n.y != null ? n.y : n.a ? n.a[1] : n.pts ? n.pts[0][1] : 0);
        scrollTo({ top: Math.max(0, y - innerHeight / 3), behavior: 'smooth' });
      });
      var del = el('button', null, 'Delete');
      del.addEventListener('click', function () { removeNote(n); showList(); });
      row.appendChild(go); row.appendChild(del);
      list.appendChild(row);
    });
    if (!state.notes.length) list.appendChild(el('div', { class: 'muted' }, 'No notes on this page yet.'));
    panel.appendChild(list);
    var clear = el('button', { class: 'btn', style: 'margin-top:10px' }, 'Clear this page');
    clear.addEventListener('click', function () {
      if (!state.notes.length) return;
      mutate(function () { state.notes = state.notes.filter(function (n) { return n.scope === 'site'; }); });
      showList(); showToast('Cleared. Undo brings them back.');
    });
    panel.appendChild(clear);
    panel.appendChild(el('div', { class: 'muted', style: 'margin-top:6px' }, 'Keeps notes shown on all of ' + location.hostname));
    panel.classList.add('show');
    panel.focus();
  }

  /* ---------- sharing ---------- */

  function openShare() {
    hidePanel();
    hideModal();
    opener = bar.querySelector('[data-act="share"]');
    var own = state.notes;
    modal.appendChild(panelHeader('Share your notes on this page', closeModal));
    if (!own.length) {
      modal.appendChild(el('p', null, 'Draw or add a note first.'));
      var ok = el('button', { class: 'btn' }, 'Done');
      ok.addEventListener('click', closeModal);
      modal.appendChild(ok); modal.classList.add('show');
      modal.focus();
      return;
    }
    var base = C.shareBaseUrl(location.href);
    var counts = {};
    own.forEach(function (n) { var l = label(n).split(':')[0].split(' ')[0]; counts[l] = (counts[l] || 0) + 1; });
    modal.appendChild(el('p', null, Object.keys(counts).map(function (k) { return counts[k] + ' × ' + k; }).join(', ')));
    var info = el('p', { class: 'muted' }, 'Making link…');
    modal.appendChild(info);
    modal.appendChild(el('div', { class: 'warn' }, 'Anyone with the link sees these notes. A sent link can\'t be taken back. Blur anything private first.'));
    if (base.strippedQuery) modal.appendChild(el('div', { class: 'warn' }, 'This address had a private-looking part (' + base.riskyParams.join(', ') + '), so the link leaves it out.'));
    var sensitive = C.isSensitiveHost(location.href);
    if (DEMO) modal.appendChild(el('p', { class: 'muted' }, 'This is the welcome page, so this practice link only opens here. On a real page it would show your notes to anyone you send it to.'));
    else if (sensitive) modal.appendChild(el('div', { class: 'warn' }, 'This looks like a private site (mail, bank, local or not https). Check the picture before you send it.'));
    modal.appendChild(el('p', { class: 'muted' }, 'The notes ride inside the link. No server stores them. Friends without Page Notes see the picture.'));
    var row = el('div', { class: 'row' });
    var copyLink = el('button', { class: 'btn pri', disabled: 'disabled' }, 'Copy link');
    var copyPic = el('button', { class: 'btn' }, 'Copy picture');
    var cancel = el('button', { class: 'btn' }, 'Done');
    row.appendChild(copyLink); if (!DEMO) row.appendChild(copyPic); row.appendChild(cancel);
    modal.appendChild(row);
    modal.classList.add('show');
    modal.focus();
    cancel.addEventListener('click', closeModal);
    var link = null;
    C.encodeShare(own, base.url).then(function (data) {
      link = base.url + '#' + data;
      info.textContent = 'Link size: ' + (link.length / 1024).toFixed(1) + ' KB' + (link.length > 8000 ? '. Long links can be cut by some chat apps; the picture always works.' : '');
      copyLink.removeAttribute('disabled');
    }).catch(function (e) { log.warn('could not make a share link', e); info.textContent = 'Could not make a link. The picture still works.'; });
    copyLink.addEventListener('click', function () {
      if (!link) return;
      emitDemo('share');
      navigator.clipboard.writeText(link).then(function () { showToast('Link copied'); }).catch(function (e) {
        log.debug('clipboard refused the link, showing it to copy by hand', e);
        var ta = el('input', { type: 'text', value: link, 'aria-label': 'Share link' });
        modal.appendChild(ta); ta.select(); showToast('Copy the selected link');
      });
    });
    copyPic.addEventListener('click', copyPicture);
  }

  function copyPicture() {
    var hidden = [bar, panel, modal, banner, toast];
    var prev = hidden.map(function (n) { return n.style.visibility; });
    hidden.forEach(function (n) { n.style.visibility = 'hidden'; });
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        chrome.runtime.sendMessage({ type: 'capture' }).then(function (r) {
          hidden.forEach(function (n, i) { n.style.visibility = prev[i]; });
          if (!r || !r.dataUrl) { showToast('Could not take the picture here.'); return; }
          return fetch(r.dataUrl).then(function (x) { return x.blob(); }).then(function (blob) {
            return navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]).then(function () { showToast('Picture copied'); })
              .catch(function (e) {
                log.debug('clipboard refused the picture, saving it as a file instead', e);
                var a = el('a', { download: 'page-notes.png', href: r.dataUrl });
                a.click(); showToast('Picture saved to Downloads');
              });
          });
        }).catch(function (e) {
          log.warn('could not take the picture', e);
          hidden.forEach(function (n, i) { n.style.visibility = prev[i]; });
          showToast('Could not take the picture here.');
        });
      });
    });
  }

  function showSharedBanner() {
    banner.textContent = '';
    banner.appendChild(el('span', { style: 'flex:1' }, state.shared.length + ' shared note' + (state.shared.length === 1 ? '' : 's') + ' on this page, from a link'));
    var saveB = el('button', { class: 'pri' }, 'Save to my notes');
    saveB.addEventListener('click', function () {
      var copies = state.shared.map(function (n) { var m = JSON.parse(JSON.stringify(n)); m.id = C.newId(); m.scope = 'page'; return m; });
      state.shared = [];
      domNotes.forEach(function (node) { node.remove(); }); domNotes.clear();
      mutate(function () { state.notes = state.notes.concat(copies); });
      banner.classList.remove('show');
      showToast('Saved to your notes');
    });
    var hide = el('button', null, 'Hide');
    hide.addEventListener('click', function () {
      state.showShared = !state.showShared;
      hide.textContent = state.showShared ? 'Hide' : 'Show';
      render();
    });
    var dismiss = el('button', { 'aria-label': 'Remove shared notes', title: 'Remove shared notes' }, '×');
    dismiss.addEventListener('click', function () { state.shared = []; banner.classList.remove('show'); render(); });
    banner.appendChild(saveB); banner.appendChild(hide); banner.appendChild(dismiss);
    banner.classList.add('show');
  }

  function readShareFromUrl() {
    var data = C.shareDataFromHash(location.hash);
    if (!data) return Promise.resolve(false);
    try { history.replaceState(history.state, '', location.href.split('#')[0]); } catch (e) { log.debug('this page locks its history, share link left in the address bar', e); }
    return C.decodeShare(data).then(function (s) {
      state.shared = s.notes;
      return s.notes.length > 0;
    }).catch(function (e) { log.warn('could not read the share link in the address', e); return false; });
  }

  /* ---------- keys ---------- */

  var KEYS = { v: 'move', p: 'pen', h: 'highlighter', r: 'rect', a: 'arrow', t: 'text', s: 'sticky', j: 'emoji', g: 'gif', l: 'laser', f: 'spot', b: 'blur', e: 'eraser' };

  function editingInside() {
    var a = shadow && shadow.activeElement;
    return !!(a && (a.isContentEditable || a.tagName === 'INPUT' || a.tagName === 'TEXTAREA'));
  }

  function onKey(e) {
    if (!alive()) return;
    if (!state.open) return;
    if (editor && !editor.frame.ready && bufferKey(e)) return;
    var t = e.target;
    var mod = e.ctrlKey || e.metaKey;
    if (t && t.localName === 'page-notes-root') {
      // Keys aimed at a toolbar are never tool shortcuts. Another copy's toolbar is not ours at all.
      if (t !== host) return;
      if (editingInside()) { if (e.key === 'Escape') { e.preventDefault(); shadow.activeElement.blur(); } return; }
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.stopPropagation(); if (e.shiftKey) redo(); else undo(); return; }
      if (e.key === 'Escape' && !mod && !e.altKey) { e.preventDefault(); closeTop(); }
      return;
    }
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.stopPropagation(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod || e.altKey) return;
    if (e.key === 'Escape') { e.preventDefault(); closeTop(); return; }
    var tool = KEYS[e.key.toLowerCase()];
    if (tool) { e.preventDefault(); e.stopPropagation(); pickTool(tool); }
  }

  /** Escape: close the share window, else the panel, else the toolbar. */
  function closeTop() {
    if (modal.classList.contains('show')) closeModal();
    else if (panel.classList.contains('show')) closePanel();
    else setOpen(false);
  }

  /* ---------- page changes in single-page apps ---------- */

  function watchUrl() {
    timers.push(setInterval(function () {
      if (!alive()) return;
      if (location.href === state.href) { if (host && visibleNotes().length) render(); return; }
      var oldKey = state.pk;
      state.href = location.href;
      state.pk = C.pageKey(location.href); state.sk = C.siteKey(location.href);
      if (state.pk === oldKey) return;
      anchorCache.clear();
      domNotes.forEach(function (node) { node.remove(); }); domNotes.clear();
      state.history = []; state.future = [];
      load().then(function () {
        if (state.notes.length || state.open) { ensureUI(); render(); }
        sendCount();
      });
    }, 1200));
  }

  /* ---------- start ---------- */

  var api = {
    toggle: function () { setOpen(!state.open); },
    /** Demo mode only: take every mark off the page (the welcome page's "Clear my mess"). */
    reset: function () {
      if (!DEMO) return;
      state.notes = []; state.history = []; state.future = [];
      domNotes.forEach(function (node) { node.remove(); }); domNotes.clear();
      render();
      emitDemo('change');
    },
    _state: state
  };
  self.__pageNotes = api;

  Promise.all([load(), readShareFromUrl()]).then(function (r) {
    if (dead) return;
    var hasShared = r[1];
    if (state.notes.length || hasShared || openNow) {
      ensureUI();
      if (hasShared) showSharedBanner();
      if (openNow) setOpen(true); else render();
    }
    sendCount();
    watchUrl();
  });

  function onStorageChanged(changes, area) {
    if (dead || area !== 'local' || (!changes[state.pk] && !changes[state.sk])) return;
    if (state.drawing || editor) return;
    var mine = function (key, scope) {
      if (!changes[key]) return true;
      var own = state.notes.filter(function (n) { return (n.scope === 'site') === (scope === 'site'); });
      return C.sameNotes(changes[key].newValue, own);
    };
    if (mine(state.pk, 'page') && mine(state.sk, 'site')) return;
    load().then(function () {
      if (!host && state.notes.length) ensureUI();
      domNotes.forEach(function (node) { node.remove(); }); domNotes.clear();
      render();
    });
  }
  chrome.storage.onChanged.addListener(onStorageChanged);
})();
