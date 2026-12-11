/* Page Notes picker frame: the emoji tab and the GIF tab (the starter pack and a paste box). It runs in an extension
 * frame, so the keys typed here never reach the page. It tells the page script only what was picked. No network
 * question goes to any server: the pictures are plain images loaded from GIPHY when they are shown. */
(function () {
  'use strict';
  var C = self.PageNotesCore, E = self.PageNotesEmoji, S = self.PageNotesStarterGifs, P = self.PageNotesPorts, L = self.PageNotesLog;
  var log = L.logger('picker');
  var port = null;
  var $ = function (id) { return document.getElementById(id); };

  function send(msg) { if (port) port.postMessage(msg); }

  function show(tab) {
    ['emoji', 'gif'].forEach(function (t) {
      $(t).hidden = t !== tab;
      $('tab-' + t).classList.toggle('on', t === tab);
      $('tab-' + t).setAttribute('aria-pressed', String(t === tab));
    });
    if (tab === 'emoji') $('eq').focus();
    else { if (!group) showGroup(S.GROUPS[0]); $('g-' + group).focus(); }
  }

  function fillEmoji() {
    var grid = $('grid');
    grid.textContent = '';
    var term = $('eq').value.trim().toLowerCase();
    E.EMOJI.filter(function (e) { return !term || e[1].indexOf(term) >= 0; }).forEach(function (e) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('aria-label', e[1].split(' ')[0]);
      b.title = e[1].split(' ')[0];
      b.textContent = e[0];
      b.addEventListener('click', function () { send({ type: 'pick-emoji', ch: e[0] }); });
      grid.appendChild(b);
    });
  }

  /* ---------- GIFs: the starter pack and the paste box ---------- */

  var MEDIA = 'https://media.giphy.com/media/';
  var PICK_WIDTH = 240;
  var TYPING_PAUSE = 300;
  var still = function (id) { return MEDIA + id + '/200w_s.gif'; };
  var moving = function (id) { return MEDIA + id + '/200w.gif'; };
  var reduceMotion = !!(self.matchMedia && self.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var group = null;
  var built = {};

  /** A GIF that will not load (GIPHY removed it, or the network is down): a quiet tile that says so. */
  function gone(node, text) {
    node.textContent = text;
    node.classList.add('gone');
    node.disabled = true;
    node.setAttribute('aria-label', text);
  }

  /** Build one group's tiles. Called the first time a group is shown, so pictures load only for groups someone looks at. */
  function buildGroup(name) {
    var box = document.createElement('div');
    box.className = 'gifs';
    box.hidden = true;
    S.inGroup(name).forEach(function (g) {
      if (!/^[A-Za-z0-9]+$/.test(g.id)) return;
      var b = document.createElement('button');
      b.type = 'button';
      b.title = g.title;
      b.setAttribute('aria-label', g.title);
      var img = document.createElement('img');
      img.alt = '';
      img.setAttribute('loading', 'lazy');
      img.setAttribute('referrerpolicy', 'no-referrer');
      img.src = still(g.id);
      img.addEventListener('error', function () { gone(b, "GIF can't load here"); });
      b.appendChild(img);
      var play = function () { if (!reduceMotion && img.isConnected) img.src = moving(g.id); };
      var rest = function () { if (img.isConnected && img.src !== still(g.id)) img.src = still(g.id); };
      b.addEventListener('mouseenter', play);
      b.addEventListener('focus', play);
      b.addEventListener('mouseleave', rest);
      b.addEventListener('blur', rest);
      b.addEventListener('click', function () {
        if (b.disabled) return;
        var scale = Math.min(1, PICK_WIDTH / (g.w || 200));
        send({ type: 'pick-gif', url: MEDIA + g.id + '/giphy.gif', w: Math.round((g.w || 200) * scale), h: Math.round((g.h || 150) * scale) });
      });
      box.appendChild(b);
    });
    $('res').appendChild(box);
    built[name] = box;
    return box;
  }

  function showGroup(name) {
    group = name;
    S.GROUPS.forEach(function (n) {
      var b = $('g-' + n);
      b.classList.toggle('on', n === name);
      b.setAttribute('aria-pressed', String(n === name));
    });
    Object.keys(built).forEach(function (n) { built[n].hidden = n !== name; });
    (built[name] || buildGroup(name)).hidden = false;
  }

  function fillGroupTabs() {
    var bar = $('gtabs');
    bar.textContent = '';
    S.GROUPS.forEach(function (n) {
      var b = document.createElement('button');
      b.type = 'button';
      b.id = 'g-' + n;
      b.textContent = n;
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', function () { showGroup(n); });
      bar.appendChild(b);
    });
  }

  var PASTE_PROBLEMS = {
    empty: '',
    short: "Short gph.is links can't be read here. Open the link, then copy the address from the address bar and paste that.",
    clip: "That is a GIPHY clip (a video), not a GIF. Open the GIF's own page on GIPHY and paste that link.",
    other: 'Only GIPHY GIF links work, so shared notes never load images from unknown sites.'
  };

  var preview = null; // the pasted GIF being shown: { url, use }

  function clearPreview() { var p = $('prev'); p.hidden = true; p.textContent = ''; preview = null; }

  /** A pasted link is shown first; it is placed only when the person says so. */
  function previewLink(url) {
    if (preview && preview.url === url) { $('msg').textContent = ''; return; } // the same link again: keep what is shown
    var id = url.slice(MEDIA.length).split('/')[0];
    var box = $('prev');
    box.textContent = '';
    box.hidden = false;
    var frame = document.createElement('div');
    frame.className = 'pimg';
    var img = document.createElement('img');
    img.alt = 'Preview of the pasted GIF';
    img.setAttribute('referrerpolicy', 'no-referrer');
    var use = document.createElement('button');
    use.type = 'button'; use.className = 'btn'; use.textContent = 'Use this GIF'; use.disabled = true;
    img.addEventListener('load', function () {
      use.disabled = false;
      var w = PICK_WIDTH, h = Math.max(1, Math.min(2000, Math.round(PICK_WIDTH * (img.naturalHeight || 3) / (img.naturalWidth || 4))));
      use.onclick = function () { send({ type: 'pick-gif', url: url, w: w, h: h }); };
    });
    img.addEventListener('error', function () { frame.textContent = "GIF can't load here"; });
    img.src = moving(id);
    frame.appendChild(img);
    box.appendChild(frame);
    box.appendChild(use);
    preview = { url: url, use: use };
    $('msg').textContent = '';
  }

  /** Look at what is in the paste box. loud: say why when it is not a GIPHY GIF (after a paste or Enter, not while typing). */
  function checkPaste(text, loud) {
    var r = C.parseGiphyInput(text);
    if (r.url) { previewLink(r.url); return; }
    clearPreview();
    $('msg').textContent = loud ? PASTE_PROBLEMS[r.error] || PASTE_PROBLEMS.other : '';
  }

  function start(p, data) {
    var init = P.pickerInit(data);
    if (!init) { log.warn('picker got a bad init'); return; }
    port = p;
    port.onmessage = function (e) {
      var m = P.toPicker(e.data);
      if (m) show(m.tab); else log.debug('picker ignored a port message');
    };
    $('tab-emoji').addEventListener('click', function () { show('emoji'); send({ type: 'tab', tab: 'emoji' }); });
    $('tab-gif').addEventListener('click', function () { show('gif'); send({ type: 'tab', tab: 'gif' }); });
    $('eq').addEventListener('input', fillEmoji);
    fillGroupTabs();
    var paste = $('paste');
    paste.addEventListener('paste', function (e) {
      var t = e.clipboardData && e.clipboardData.getData('text');
      if (t) { e.preventDefault(); paste.value = t; checkPaste(t, true); }
    });
    var typing = null;
    paste.addEventListener('input', function (e) {
      clearTimeout(typing);
      var pasted = e.inputType === 'insertFromPaste' || e.inputType === 'insertFromDrop';
      // A pasted or dropped link is read at once. Typed letters wait until the person pauses, so half a link is never fetched.
      if (pasted) checkPaste(paste.value, true);
      else typing = setTimeout(function () { checkPaste(paste.value, false); }, TYPING_PAUSE);
    });
    paste.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      checkPaste(paste.value, true);
      if (preview && !preview.use.disabled) preview.use.click();
    });
    $('open-giphy').addEventListener('click', function () {
      chrome.tabs.create({ url: 'https://giphy.com/' }).catch(function (err) { log.warn('could not open GIPHY', err); $('msg').textContent = 'Could not open GIPHY. Go to giphy.com yourself, copy a GIF link and paste it here.'; });
    });
    self.PageNotesFrame.onEscape(function () { send({ type: 'close' }); });
    fillEmoji();
    show(init.tab);
    send({ type: 'ready' });
  }

  if (!self.PageNotesFrame.connect(start)) log.warn('picker opened without a token');
})();
