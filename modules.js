/* Page Notes modules on web pages: Paste Memory copy capture and page text capture for search. Each runs only when it is on. */
(function () {
  'use strict';
  if (self.__pageNotesMods) return;
  self.__pageNotesMods = true;
  var C = self.PageNotesCore, M = self.PageNotesMods, L = self.PageNotesLog, T = self.PageNotesText;
  if (!C || !M || !L || !/^https?:/.test(location.protocol)) return;

  var log = L.logger('paste-capture');
  var textLog = L.logger('text-capture');
  var textStarted = false;

  chrome.storage.local.get(['modules', 'pm:exclude']).then(function (got) {
    var mods = got.modules || {};
    if (mods.paste) startPaste(got['pm:exclude'] || []);
    if (mods.rhText) startText(got['pm:exclude'] || []);
  });
  // Page text switched on while this page is open: start without a reload. (Switching it off is checked by the worker.)
  chrome.storage.onChanged.addListener(function (ch, area) {
    if (area !== 'local' || !ch.modules || !ch.modules.newValue || !ch.modules.newValue.rhText) return;
    chrome.storage.local.get('pm:exclude').then(function (got) { startText(got['pm:exclude'] || []); });
  });

  /* ---------- Paste Memory ---------- */

  function startPaste(excluded) {
    if (M.pasteBlocked(location.href, excluded)) return;
    var last = { text: '', t: 0 };
    document.addEventListener('copy', function () {
      try {
        var text = '', src = '';
        var active = document.activeElement;
        if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
          if (active.type === 'password' || /cc-|card|cvc|otp|one-time/i.test(active.autocomplete || '')) return;
          if (typeof active.selectionStart === 'number') text = active.value.slice(active.selectionStart, active.selectionEnd);
        } else {
          var sel = document.getSelection();
          text = sel ? sel.toString() : '';
          if (!text.trim() && sel && sel.rangeCount) {
            var frag = sel.getRangeAt(0).cloneContents();
            var img = frag.querySelector && frag.querySelector('img');
            if (img && /^https?:/.test(img.src)) src = img.src;
          }
        }
        text = String(text || '').slice(0, 20000);
        if (!text.trim() && !src) return;
        if (text === last.text && Date.now() - last.t < 2000) return;
        last = { text: text, t: Date.now() };
        var item = {
          id: C.newId(), t: Date.now(), pinned: false,
          type: src ? 'image' : M.classifyCopy(text),
          text: text, src: src.slice(0, 2000),
          page: { url: C.shareBaseUrl(location.href).url, title: document.title.slice(0, 200) }
        };
        var o = {}; o['pm:' + item.id] = item;
        chrome.storage.local.set(o).catch(function (err) { log.warn('could not store a copy', err); });
      } catch (err) { log.warn('could not keep a copy (the page\'s own copy is not affected)', err); }
    }, true);
  }

  /* ---------- Page text for search ---------- */

  var TEXT_DELAY = 3000;      // after load
  var TEXT_EVERY = 30000;     // at most once per this long
  var SKIP_TAGS = { NAV: 1, HEADER: 1, FOOTER: 1, ASIDE: 1, SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, FORM: 1, TEMPLATE: 1, SVG: 1, IFRAME: 1, CANVAS: 1, SELECT: 1, TEXTAREA: 1, BUTTON: 1 };
  var BLOCK_TAGS = { P: 1, DIV: 1, LI: 1, UL: 1, OL: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1, SECTION: 1, ARTICLE: 1, MAIN: 1, BLOCKQUOTE: 1, PRE: 1, TR: 1, TABLE: 1, BR: 1, FIGURE: 1, FIGCAPTION: 1, DD: 1, DT: 1, DL: 1, HR: 1 };

  /* The part of the page that is the reading: article, else main, else the element holding the most paragraph text. */
  function mainElement(doc) {
    var el = doc.querySelector('article') || doc.querySelector('main, [role="main"]');
    if (el) return el;
    var tally = new Map(), best = null, bestN = 0;
    doc.querySelectorAll('p').forEach(function (p) {
      var n = (p.textContent || '').length;
      if (n < 40 || !p.parentElement) return;
      var total = (tally.get(p.parentElement) || 0) + n;
      tally.set(p.parentElement, total);
      if (total > bestN) { bestN = total; best = p.parentElement; }
    });
    return best || doc.body;
  }

  /* Text of an element, in reading order. Skips menus, headers, footers, sidebars, forms, scripts, styles and anything hidden from
   * screen readers; line breaks go where blocks start. Stops once there is more than the limit. Never touches the page. */
  function extractText(root) {
    var out = [], len = 0, max = T.MAX_TEXT;
    function walk(node) {
      if (len > max) return;
      if (node.nodeType === 3) {
        var v = node.nodeValue.replace(/[ \t\r\f\v\u00a0]+/g, ' ');
        if (v.trim()) { out.push(v); len += v.length; }
        return;
      }
      if (node.nodeType !== 1) return;
      var tag = node.tagName.toUpperCase();
      if (SKIP_TAGS[tag] && node !== root) return;
      if (node.getAttribute('aria-hidden') === 'true' || node.hidden) return;
      var block = !!BLOCK_TAGS[tag];
      if (block) out.push('\n');
      for (var c = node.firstChild; c; c = c.nextSibling) walk(c);
      if (block) out.push('\n');
    }
    walk(root);
    return out.join('').replace(/[ ]*\n[ \n]*/g, '\n').trim().slice(0, max);
  }

  function startText(excluded) {
    if (textStarted || !T) return;
    textStarted = true;
    var lastSent = 0, timer = null;

    function skipReason() {
      var k = T.shouldKeep(location.href, excluded, !!(chrome.extension && chrome.extension.inIncognitoContext), !!document.querySelector('input[type="password"]'));
      return k.keep ? '' : k.reason;
    }

    function capture(why) {
      var reason = skipReason();
      if (reason) { textLog.debug('page text skipped: ' + reason); return; }
      var t0 = Date.now();
      try {
        var text = extractText(mainElement(document));
        if (!text.trim()) { textLog.debug('page text skipped: empty'); return; }
        lastSent = Date.now();
        chrome.runtime.sendMessage({ type: 'rh-text', url: C.shareBaseUrl(location.href).url, title: String(document.title || '').slice(0, T.MAX_TITLE), text: text }).then(function (r) {
          if (r && r.ok) textLog.debug('page text captured (' + Math.round(text.length / 1024) + ' KB, ' + (Date.now() - t0) + ' ms, ' + why + ')');
          else textLog.debug('page text not kept: ' + ((r && r.reason) || 'no answer'));
        }, function (err) { textLog.debug('page text not sent (the extension was reloaded or is asleep)', err); });
      } catch (err) { textLog.warn('could not read the page text', err); }
    }

    timer = setTimeout(function () { timer = null; capture('load'); }, TEXT_DELAY);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'hidden') return;
      if (Date.now() - lastSent < TEXT_EVERY) return;
      if (timer) { clearTimeout(timer); timer = null; }
      capture('hidden');
    });
  }
})();
