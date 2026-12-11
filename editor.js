/* Page Notes editor frame: the text box of one text or sticky note. The page script puts this frame exactly over
 * the note's text. Typing happens here, in an extension frame, so the page's own key handlers never see it.
 * Enter adds a new line in both note types, as before. Escape or losing focus ends the edit. */
(function () {
  'use strict';
  var P = self.PageNotesPorts, L = self.PageNotesLog;
  var log = L.logger('editor');
  var port = null, finished = false;
  var box = document.getElementById('t');

  function read() {
    var t = (typeof box.innerText === 'string' ? box.innerText : box.textContent || '').replace(/\u00a0/g, ' ');
    return t.slice(0, P.MAX_TEXT);
  }

  function done() {
    if (finished || !port) return;
    finished = true;
    port.postMessage({ type: 'done' });
  }

  function focusEnd() {
    box.focus();
    var sel = getSelection();
    if (!sel) return;
    sel.selectAllChildren(box);
    sel.collapseToEnd();
  }

  function start(p, data) {
    var init = P.editorInit(data);
    if (!init) { log.warn('editor got a bad init'); return; }
    port = p;
    var s = init.style;
    document.body.style.background = 'transparent';
    box.style.cssText = 'color:' + s.color + ';background:' + s.bg + ';font-size:' + s.fontSize + 'px;line-height:' + s.lineHeight +
      ';font-weight:' + s.fontWeight + ';padding:' + s.padding + ';font-family:' + s.fontFamily +
      (s.shadow ? ';text-shadow:0 0 3px rgba(255,255,255,.9);outline:1px dashed #2f5bea;outline-offset:-1px' : '') +
      (s.scroll ? ';height:100%;overflow:auto' : ';overflow:hidden');
    box.textContent = init.text;
    var base = init.text.length;
    port.onmessage = function (e) {
      var m = P.toEditor(e.data);
      if (!m) { log.debug('editor ignored a port message'); return; }
      if (m.type === 'focus') { focusEnd(); return; }
      // Keys typed while this frame was starting: they belong right after the text that was already there.
      var t = read();
      box.textContent = (t.slice(0, base) + m.text + t.slice(base)).slice(0, P.MAX_TEXT);
      focusEnd();
      port.postMessage({ type: 'text', text: read() });
    };
    box.addEventListener('input', function () {
      var t = read();
      if (box.textContent.length > P.MAX_TEXT) { box.textContent = t; focusEnd(); }
      port.postMessage({ type: 'text', text: t });
    });
    self.PageNotesFrame.onEscape(done);
    // Losing focus ends the edit, but a blur that is followed by focus coming straight back (the page script
    // focusing this frame while it already has focus does that) is not the person clicking away.
    addEventListener('blur', function () { setTimeout(function () { if (!document.hasFocus()) done(); }, 80); });
    focusEnd();
    port.postMessage({ type: 'ready' });
  }

  if (!self.PageNotesFrame.connect(start)) log.warn('editor opened without a token');
})();
