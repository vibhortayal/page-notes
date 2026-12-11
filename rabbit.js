'use strict';
const M = self.PageNotesMods;
const log = self.PageNotesLog.logger('rabbit');
const NEED = { permissions: ['webNavigation', 'tabs'] };
const NEED_TEXT = { origins: ['<all_urls>'], permissions: ['webNavigation', 'tabs'] };
const TC = self.PageNotesText;
const slog = self.PageNotesLog.logger('text-search');
const NS = 'http://www.w3.org/2000/svg';
const $ = (id) => document.getElementById(id);
let drawSeq = 0, current = null, bp = null, tabId = null, trailUrls = [], textOn = false, scope = 'trail', searchSeq = 0, searchTimer = null, lastWarn = null;
/* rabbit.html?root=<id> shows one saved trail (opened from a Paste Memory section) instead of the current tab's trail. */
const ROOT = new URLSearchParams(location.search).get('root');
function go(url) { if (ROOT || tabId == null) chrome.tabs.create({ url: safeUrl(url) }); else chrome.tabs.update(tabId, { url: safeUrl(url) }); }

function short(n) {
  if (n.title) return n.title.length > 46 ? n.title.slice(0, 44) + '…' : n.title;
  try { const u = new URL(n.url); return u.hostname + (u.pathname.length > 1 ? u.pathname.slice(0, 24) : ''); } catch (e) { log.debug('saved address could not be shortened, showing it as is', e); return n.url; }
}
function safeUrl(u) { return /^https?:\/\//.test(u) ? u : '#'; }
function svgEl(tag, attrs) { const e = document.createElementNS(NS, tag); Object.keys(attrs).forEach((k) => e.setAttribute(k, attrs[k])); return e; }

/* Redraws overlap: one navigation changes rh:graph and rh:tabs (two storage events) and a tab switch fires too. Every
 * await below can let a newer redraw start, so each run checks after each await that it is still the newest, and a
 * run that is not stops without touching the screen. Without this, two runs both cleared the lists, then both filled them. */
async function drawMap() {
  const mine = ++drawSeq;
  const stale = () => mine !== drawSeq;
  const mods = (await chrome.storage.local.get('modules')).modules || {};
  if (stale()) return;
  const on = !!mods.rabbit && await chrome.permissions.contains(NEED);
  if (stale()) return;
  $('off').style.display = on ? 'none' : 'block';
  $('map').textContent = ''; $('path').textContent = '';
  $('back').disabled = true;
  trailUrls = [];
  if (!on) { $('sub').textContent = ''; return; }
  const paused = (await chrome.storage.local.get('rh:paused'))['rh:paused'];
  if (stale()) return;
  $('pause').textContent = paused ? 'Resume' : 'Pause';
  const graph = (await chrome.storage.local.get('rh:graph'))['rh:graph'] || { nodes: [] };
  if (stale()) return;
  if (ROOT) {
    const trail0 = graph.nodes.some((n) => n.id === ROOT) ? M.trailOf(graph, ROOT) : [];
    current = trail0.reduce((a, n) => (!a || n.t > a.t ? n : a), null);
    if (!current) { $('sub').textContent = 'This trail is no longer on the map. Trails are deleted after 30 days.'; return; }
  } else {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (stale()) return;
    tabId = tab && tab.id;
    const tabs = (await chrome.storage.session.get('rh:tabs'))['rh:tabs'] || {};
    if (stale()) return;
    current = tabId != null && tabs[tabId] ? graph.nodes.find((n) => n.id === tabs[tabId]) : null;
  }
  if (!current) {
    $('sub').textContent = paused ? 'Paused.' : 'No trail for this tab yet. Click a few links and it appears here.';
    return;
  }
  const trail = M.trailOf(graph, current.id);
  trailUrls = trail.map((n) => n.url);
  const path = M.pathTo(graph, current.id);
  bp = M.branchPoint(graph, current.id);
  const mins = Math.max(1, Math.round((current.t - path[0].t) / 60000));
  const branches = trail.filter((n) => trail.filter((x) => x.parent === n.id).length > 1).length;
  $('sub').textContent = trail.length + ' pages · ' + mins + ' min · ' + branches + ' branch' + (branches === 1 ? '' : 'es');

  const pos = M.layoutTrail(trail);
  let maxX = 0, maxY = 0;
  pos.forEach((p) => { maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); });
  const dx = Math.min(90, 300 / Math.max(1, maxX)), dy = 34, W = 40 + maxX * dx + 150, H = 30 + maxY * dy + 30;
  const svg = svgEl('svg', { width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'Map of how you got to this page' });
  const onPath = new Set(path.map((n) => n.id));
  const P = (id) => { const p = pos.get(id); return [24 + p.x * dx, 20 + p.y * dy]; };
  trail.forEach((n) => {
    if (!n.parent || !pos.has(n.parent)) return;
    const a = P(n.parent), b = P(n.id), hot = onPath.has(n.id);
    svg.appendChild(svgEl('path', { d: 'M' + a[0] + ' ' + a[1] + ' C' + (a[0] + dx / 2) + ' ' + a[1] + ' ' + (b[0] - dx / 2) + ' ' + b[1] + ' ' + b[0] + ' ' + b[1], fill: 'none', stroke: hot ? '#2f5bea' : '#d3d3cc', 'stroke-width': hot ? 3 : 2 }));
  });
  trail.forEach((n) => {
    const p = P(n.id), isCur = n.id === current.id, isBp = bp && n.id === bp.id;
    const g = svgEl('g', { tabindex: '0', style: 'cursor:pointer' });
    g.appendChild(svgEl('circle', { cx: p[0], cy: p[1], r: isCur || isBp ? 9 : 6, fill: isCur ? '#1b1b1f' : isBp ? '#f28c28' : onPath.has(n.id) ? '#2f5bea' : '#fff', stroke: onPath.has(n.id) || isCur || isBp ? '#fff' : '#a8a8a0', 'stroke-width': 2 }));
    const t = svgEl('text', { x: p[0] + 12, y: p[1] + 4 });
    t.textContent = isCur ? (ROOT ? 'Last page' : 'You are here') : isBp ? 'Branch point' : short(n).slice(0, 22);
    if (isCur || isBp) t.setAttribute('style', 'font-weight:600;fill:' + (isBp ? '#8a4500' : '#1b1b1f'));
    g.appendChild(t);
    const title = svgEl('title', {}); title.textContent = short(n); g.appendChild(title);
    g.addEventListener('click', () => go(n.url));
    svg.appendChild(g);
  });
  $('map').appendChild(svg);

  path.forEach((n, i) => {
    const li = document.createElement('li');
    if (bp && n.id === bp.id) li.className = 'bp';
    if (n.id === current.id) li.className = 'cur';
    const d = document.createElement('span'); d.className = 'd'; d.textContent = String(i + 1);
    const a = document.createElement('a'); a.href = safeUrl(n.url); a.textContent = short(n) + (bp && n.id === bp.id ? ' · branch point' : '');
    a.addEventListener('click', (e) => { e.preventDefault(); go(n.url); });
    li.appendChild(d); li.appendChild(a);
    $('path').appendChild(li);
  });
  $('back').disabled = !bp;
}

/* ---------- search what I read ---------- */

async function drawText() {
  const mods = (await chrome.storage.local.get('modules')).modules || {};
  const mapOn = !!mods.rabbit && await chrome.permissions.contains(NEED);
  textOn = mapOn && !!mods.rhText && await chrome.permissions.contains(NEED_TEXT);
  $('textOpt').hidden = !mapOn;
  $('rhText').checked = textOn;
  $('searchBar').hidden = !textOn;
  if (!textOn) { $('q').value = ''; }
  await runSearch();
}

async function draw() { await drawMap(); await drawText(); }

function setScope(s) {
  scope = s;
  document.querySelectorAll('#scope button').forEach((b) => { const on = b.dataset.s === s; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  runSearch();
}

function showMap(on) { $('mapView').hidden = !on; $('results').hidden = on; }

/* Tabs that are showing a page we hold text for, by address. Private-window tabs never count. */
async function openTabsByUrl() {
  const m = new Map();
  try {
    for (const t of await chrome.tabs.query({})) {
      if (t.incognito || !t.url || !/^https?:/.test(t.url)) continue;
      const u = self.PageNotesCore.shareBaseUrl(t.url).url;
      if (!m.has(u)) m.set(u, t);
    }
  } catch (e) { slog.debug('could not list tabs', e); }
  return m;
}

async function runSearch() {
  const q = $('q').value;
  const terms = textOn ? TC.tokens(q) : [];
  const mine = ++searchSeq;
  if (!terms.length) { showMap(true); return; }
  showMap(false);
  const t0 = Date.now();
  let pages;
  try {
    const store = self.PageNotesTextStore.shared;
    if (!store) throw new Error('no IndexedDB here');
    pages = scope === 'trail' ? await store.getMany(trailUrls) : (await store.all()).filter((p) => p.t >= Date.now() - 30 * TC.DAY);
  } catch (e) {
    if (mine !== searchSeq) return;
    slog.error('search could not read the page text database', e);
    $('rlist').textContent = '';
    $('rsub').textContent = 'Search is not working';
    return;
  }
  if (mine !== searchSeq) return;
  const hits = TC.search(pages, q, { trailUrls: scope === 'trail' ? trailUrls : null, limit: 30 });
  slog.debug('search: ' + terms.length + ' words, ' + pages.length + ' pages scanned, ' + hits.length + ' hits, ' + (Date.now() - t0) + ' ms');
  const open = await openTabsByUrl();
  if (mine !== searchSeq) return;
  renderResults(hits, terms, open);
}

function host(url) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { slog.debug('result address could not be read', e); return ''; } }

function renderResults(hits, terms, open) {
  const list = $('rlist');
  list.textContent = '';
  if (!hits.length) {
    $('rsub').textContent = scope === 'trail' ? 'Nothing on this trail matches. Try "Last 30 days".' : 'Nothing matches. Only pages you read after turning this on can be searched.';
    return;
  }
  $('rsub').textContent = hits.length + (hits.length === 1 ? ' page' : ' pages');
  const now = Date.now();
  hits.forEach((h) => {
    const li = document.createElement('li');
    const main = document.createElement('button');
    main.type = 'button'; main.className = 'rmain';
    const title = document.createElement('span'); title.className = 'rt'; title.textContent = h.title || host(h.url);
    const meta = document.createElement('span'); meta.className = 'rm';
    meta.textContent = host(h.url) + ' · ' + M.ago(h.t, now);
    if (open.has(h.url)) { const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = 'Open tab'; meta.appendChild(tag); }
    main.appendChild(title); main.appendChild(meta);
    if (h.passage) {
      const p = document.createElement('span'); p.className = 'rp';
      TC.highlightParts(TC.snippet(h.passage, terms, 220), terms).forEach((part) => {
        if (part.hit) { const b = document.createElement('b'); b.textContent = part.text; p.appendChild(b); } else p.appendChild(document.createTextNode(part.text));
      });
      main.appendChild(p);
    }
    const warn = document.createElement('div'); warn.className = 'rwarn'; warn.hidden = true; warn.setAttribute('role', 'status');
    if (lastWarn && lastWarn.url === h.url) { warn.textContent = lastWarn.msg; warn.hidden = false; } // survives the redraw that switching tabs causes
    main.addEventListener('click', () => openResult(h, terms, warn));
    const forget = document.createElement('button');
    forget.type = 'button'; forget.className = 'forget'; forget.textContent = 'Forget this page';
    forget.addEventListener('click', async () => {
      try { await self.PageNotesTextStore.shared.remove(h.url); } catch (e) { slog.warn('could not forget a page', e); }
      runSearch();
    });
    li.appendChild(main); li.appendChild(warn); li.appendChild(forget);
    list.appendChild(li);
  });
}

/* Runs inside the page (chrome.scripting.executeScript), so it can use nothing from this file.
 * Finds the sentence ignoring white space and case, scrolls to it and marks it for four seconds. Returns true when found. */
function findAndMark(sentence) {
  var want = String(sentence || '').toLowerCase().replace(/\s+/g, '');
  if (!want || !document.body) return false;
  var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: function (n) {
      var p = n.parentElement;
      return !p || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(p.tagName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    }
  });
  var segs = [], text = '', n;
  while ((n = walker.nextNode())) {
    var v = n.nodeValue, offs = [], buf = '';
    for (var i = 0; i < v.length; i++) {
      if (/\s/.test(v[i])) continue;
      var low = v[i].toLowerCase();
      for (var k = 0; k < low.length; k++) { buf += low[k]; offs.push(i); }
    }
    if (buf) { segs.push({ node: n, start: text.length, offs: offs }); text += buf; }
  }
  var at = text.indexOf(want);
  if (at < 0) return false;
  function locate(idx) {
    var lo = 0, hi = segs.length - 1;
    while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (segs[mid].start <= idx) lo = mid; else hi = mid - 1; }
    return { node: segs[lo].node, off: segs[lo].offs[idx - segs[lo].start] };
  }
  var a = locate(at), b = locate(at + want.length - 1);
  var range = document.createRange();
  range.setStart(a.node, a.off);
  range.setEnd(b.node, b.off + 1);
  var el = a.node.parentElement;
  if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' });
  if (window.CSS && CSS.highlights && typeof Highlight === 'function') {
    if (!window.__pnFindSheet) {
      window.__pnFindSheet = new CSSStyleSheet();
      window.__pnFindSheet.replaceSync('::highlight(pn-find){background-color:#ffd54a;color:#1b1b1f}');
      document.adoptedStyleSheets = document.adoptedStyleSheets.concat([window.__pnFindSheet]);
    }
    CSS.highlights.set('pn-find', new Highlight(range));
    clearTimeout(window.__pnFindTimer);
    window.__pnFindTimer = setTimeout(function () { CSS.highlights.delete('pn-find'); }, 4000);
  } else {
    var sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
  }
  return true;
}

async function openResult(h, terms, warn) {
  warn.hidden = true; lastWarn = null;
  const sentence = TC.bestSentence(h.passage, terms);
  const tab = (await openTabsByUrl()).get(h.url);
  if (!tab) { chrome.tabs.create({ url: TC.fragmentUrl(h.url, sentence) }); return; }
  await chrome.tabs.update(tab.id, { active: true });
  try { await chrome.windows.update(tab.windowId, { focused: true }); } catch (e) { slog.debug('could not bring the window forward', e); }
  if (!sentence) return;
  let found = false;
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: findAndMark, args: [sentence] });
    found = !!(r && r.result);
  } catch (e) { slog.warn('could not look inside the open tab', e); }
  if (!found) { lastWarn = { url: h.url, msg: 'This page may have changed. Opened it without finding the spot.' }; warn.textContent = lastWarn.msg; warn.hidden = false; }
}

/* Same rule as the settings page: record the choice, ask Chrome, put the box back if Chrome says no. */
$('rhText').addEventListener('change', async (e) => {
  const on = e.target.checked;
  const m = (await chrome.storage.local.get('modules')).modules || {};
  m.rhText = on;
  await chrome.storage.local.set({ modules: m });
  if (on) {
    let ok = false;
    try { ok = await chrome.permissions.request(NEED_TEXT); } catch (err) { slog.warn('permission request failed for page text', err); }
    if (!ok) { m.rhText = false; await chrome.storage.local.set({ modules: m }); }
  } else if (confirm('Also delete the text kept so far?')) {
    try { await self.PageNotesTextStore.shared.clear(); } catch (err) { slog.warn('could not clear the saved page text', err); }
  }
  draw();
});
$('q').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 120); });
$('q').addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('q').value) { e.preventDefault(); $('q').value = ''; runSearch(); } });
document.querySelectorAll('#scope button').forEach((b) => b.addEventListener('click', () => setScope(b.dataset.s)));

/* The shortcut and the popup open the panel and leave a time in session storage; focus the box when it is fresh. */
async function focusIfAsked() {
  const t = (await chrome.storage.session.get('rh:focusSearch'))['rh:focusSearch'];
  if (!t || Date.now() - t > 10000) return;
  await chrome.storage.session.remove('rh:focusSearch');
  if (!$('searchBar').hidden) { $('q').focus(); $('q').select(); }
}

$('back').addEventListener('click', () => { if (bp) go(bp.url); });
$('on').addEventListener('click', async () => {
  const m = (await chrome.storage.local.get('modules')).modules || {};
  m.rabbit = true; await chrome.storage.local.set({ modules: m });
  if (!(await chrome.permissions.request(NEED))) { m.rabbit = false; await chrome.storage.local.set({ modules: m }); }
  draw();
});
$('pause').addEventListener('click', async (e) => {
  e.preventDefault();
  const p = (await chrome.storage.local.get('rh:paused'))['rh:paused'];
  await chrome.storage.local.set({ 'rh:paused': !p }); draw();
});
$('clear').addEventListener('click', async (e) => {
  e.preventDefault();
  if (!confirm('Delete your whole browsing map?')) return;
  await chrome.storage.local.remove('rh:graph'); await chrome.storage.session.remove('rh:tabs');
  try { await self.PageNotesTextStore.shared.clear(); } catch (err) { slog.warn('could not clear the saved page text', err); }
  draw();
});
chrome.storage.onChanged.addListener((ch) => {
  if (ch['rh:graph'] || ch['rh:tabs'] || ch.modules) draw();
  if (ch['rh:focusSearch'] && ch['rh:focusSearch'].newValue) draw().then(focusIfAsked);
});
if (chrome.tabs.onActivated && !ROOT) chrome.tabs.onActivated.addListener(draw);
draw().then(focusIfAsked);
