'use strict';
/* Paste Memory screen: notebooks > sections > pages > copies, plus an Inbox for copies it could not place.
 * Sorting runs here, on this device. Topics come from Chrome's built-in AI when this Chrome has it; otherwise from site and session rules. */
const C = self.PageNotesCore, M = self.PageNotesMods;
const log = self.PageNotesLog.logger('paste');
const $ = (id) => document.getElementById(id);
const META = new Set(['pm:exclude', 'pm:org', 'pm:ai']);
const AI_OPTS = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };
const AI_BATCH = 25;

let items = [], org = M.emptyOrg(), graph = null, excluded = [], aiPref = 'auto';
let view = null, filter = 'all', aiBusy = false, aiAvail = 'none', notice = '';

function safeUrl(u) { return /^https?:\/\//.test(u || '') ? u : '#'; }
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
const secOf = (id) => org.sections.find((s) => s.id === id);
const nbOf = (id) => org.notebooks.find((n) => n.id === id);
const inSec = (id) => items.filter((it) => it.sec === id);
const kindOk = (it) => filter === 'all' || it.type === filter;

/* ---------- storage ---------- */

let orgJson = '';
async function saveOrg() {
  const j = JSON.stringify(org);
  if (j === orgJson) return;
  orgJson = j;
  await chrome.storage.local.set({ 'pm:org': org });
}
async function saveItems(list) {
  if (!list.length) return;
  const o = {};
  list.forEach((it) => { o['pm:' + it.id] = it; });
  await chrome.storage.local.set(o);
}
async function sortAll() {
  const r = M.organize(items, org, { graph, newId: C.newId });
  org = r.org;
  const ch = new Set(r.changed);
  await saveItems(items.filter((it) => ch.has(it.id)));
  await saveOrg();
}

async function load() {
  const all = await chrome.storage.local.get(null);
  const mods = all.modules || {};
  $('off').style.display = mods.paste ? 'none' : 'block';
  excluded = all['pm:exclude'] || [];
  aiPref = all['pm:ai'] === 'off' ? 'off' : 'auto';
  graph = all['rh:graph'] || null;
  org = M.normOrg(all['pm:org']);
  orgJson = JSON.stringify(all['pm:org'] || null);
  const raw = Object.keys(all).filter((k) => k.startsWith('pm:') && !META.has(k)).map((k) => all[k]).filter((x) => x && x.id);
  const kept = M.prunePastes(raw, Date.now(), 90, 5000);
  const keepIds = new Set(kept.map((i) => i.id));
  const drop = raw.filter((i) => !keepIds.has(i.id)).map((i) => 'pm:' + i.id);
  if (drop.length) await chrome.storage.local.remove(drop);
  items = kept;
  await sortAll();
  render();
}

/** The section or notebook on screen can go away after sorting (its copies moved to a topic). Then show another one. */
function checkView() {
  if (!view || (view.kind === 'sec' && !secOf(view.id)) || (view.kind === 'nb' && !nbOf(view.id))) view = firstView();
}

function firstView() {
  if (items.some((it) => !it.sec)) return { kind: 'inbox' };
  const s = org.sections[0];
  return s ? { kind: 'sec', id: s.id } : { kind: 'all' };
}

/* ---------- moving and editing ---------- */

async function move(it, secId) {
  org = M.moveCopy(org, it, secId);
  await saveItems([it]);
  await sortAll();
  const s = secOf(secId), host = M.hostOf(it.page && it.page.url);
  notice = !s ? 'Moved to the Inbox.' : host ? 'Moved to ' + s.name + '. From now on, copies from ' + host + ' go there too.' : 'Moved to ' + s.name + '.';
  render();
}

async function editOrg(next) { org = next; await sortAll(); render(); }

function inlineEdit(target, value, onSave) {
  const box = el('input'); box.type = 'text'; box.value = value; box.setAttribute('aria-label', 'New name');
  box.style.maxWidth = '320px';
  target.replaceWith(box); box.focus(); box.select();
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') onSave(box.value);
    if (e.key === 'Escape') render();
  });
}

/* ---------- rendering ---------- */

function moveSelect(it) {
  const s = el('select'); s.setAttribute('aria-label', 'Move to');
  const first = el('option', null, 'Move to…'); first.value = ''; s.appendChild(first);
  const inbox = el('option', null, 'Inbox'); inbox.value = '__inbox'; s.appendChild(inbox);
  org.notebooks.forEach((nb) => {
    const g = document.createElement('optgroup'); g.label = nb.name;
    org.sections.filter((x) => x.nb === nb.id).forEach((x) => { const o = el('option', null, x.name); o.value = x.id; if (x.id === it.sec) o.disabled = true; g.appendChild(o); });
    if (g.children.length) s.appendChild(g);
  });
  s.addEventListener('change', () => { if (s.value) move(it, s.value === '__inbox' ? null : s.value); });
  return s;
}

function whereLabel(it) {
  const s = secOf(it.sec);
  if (!s) return 'Inbox';
  const nb = nbOf(s.nb);
  return (nb ? nb.name + ' › ' : '') + s.name;
}

function card(it, showWhere) {
  const c = el('div', 'item'); c.draggable = true; c.dataset.id = it.id;
  c.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/pn-copy', it.id); e.dataTransfer.effectAllowed = 'move'; });
  if (it.type === 'image') { const img = document.createElement('img'); img.src = safeUrl(it.src); img.alt = 'Copied image'; c.appendChild(img); }
  else c.appendChild(el('div', 'txt', it.text));
  const meta = el('div', 'muted');
  meta.appendChild(el('span', 'tag', it.type));
  if (showWhere) { meta.appendChild(document.createTextNode(' ')); meta.appendChild(el('span', 'tag where', whereLabel(it))); }
  if (showWhere) {
    meta.appendChild(document.createTextNode(' From '));
    const a = el('a', null, it.page && it.page.title || it.page && it.page.url || 'a page');
    a.href = safeUrl(it.page && it.page.url); a.target = '_blank'; a.rel = 'noopener noreferrer';
    meta.appendChild(a);
  }
  meta.appendChild(document.createTextNode(' · ' + new Date(it.t).toLocaleString()));
  c.appendChild(meta);
  const row = el('div', 'row');
  const copy = el('button', 'sm pri', 'Copy again');
  copy.style.background = '#1d7a45'; copy.style.borderColor = '#1d7a45';
  copy.addEventListener('click', async () => { await navigator.clipboard.writeText(it.type === 'image' ? it.src : it.text); copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy again'; }, 1200); });
  const open = el('button', 'sm', 'Open where it came from');
  open.addEventListener('click', () => chrome.tabs.create({ url: safeUrl(it.page && it.page.url) }));
  const pin = el('button', 'sm', it.pinned ? 'Unpin' : 'Pin');
  pin.addEventListener('click', async () => { it.pinned = !it.pinned; await saveItems([it]); render(); });
  const del = el('button', 'sm', 'Delete');
  del.addEventListener('click', async () => { await chrome.storage.local.remove('pm:' + it.id); items = items.filter((x) => x !== it); await sortAll(); render(); });
  [copy, open, pin, del, moveSelect(it)].forEach((b) => row.appendChild(b));
  c.appendChild(row);
  return c;
}

function pageBlocks(list, into) {
  M.pagesOf(list).forEach((p) => {
    const box = el('div', 'page');
    const pt = el('div', 'pt');
    const a = el('a', null, p.title || p.url || 'A page'); a.href = safeUrl(p.url); a.target = '_blank'; a.rel = 'noopener noreferrer';
    pt.appendChild(a); pt.appendChild(el('span', 'muted', M.hostOf(p.url) + ' · ' + p.items.length + (p.items.length === 1 ? ' copy' : ' copies')));
    box.appendChild(pt);
    p.items.forEach((it) => box.appendChild(card(it, false)));
    into.appendChild(box);
  });
}

function dropTarget(btn, secId) {
  btn.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/pn-copy')) { e.preventDefault(); btn.classList.add('drop'); } });
  btn.addEventListener('dragleave', () => btn.classList.remove('drop'));
  btn.addEventListener('drop', (e) => {
    e.preventDefault(); btn.classList.remove('drop');
    const it = items.find((x) => x.id === e.dataTransfer.getData('text/pn-copy'));
    if (it && (it.sec || null) !== secId) move(it, secId);
  });
}

function renderNav() {
  $('c-inbox').textContent = items.filter((it) => !it.sec).length;
  $('c-all').textContent = items.length;
  $('c-pinned').textContent = items.filter((it) => it.pinned).length;
  ['inbox', 'all', 'pinned'].forEach((k) => $('v-' + k).classList.toggle('on', !!view && view.kind === k));
  const tree = $('tree'); tree.textContent = '';
  if (!org.notebooks.length) {
    const hint = el('div', 'muted', 'Notebooks appear as you copy. You can also make your own.');
    hint.style.padding = '0 10px'; tree.appendChild(hint);
  }
  org.notebooks.forEach((nb) => {
    const secs = org.sections.filter((s) => s.nb === nb.id);
    const b = el('button', 'v nb'); b.dataset.nb = nb.id;
    b.appendChild(el('span', null, nb.name)); b.appendChild(el('span', 'n', String(secs.reduce((n, s) => n + inSec(s.id).length, 0))));
    b.classList.toggle('on', !!view && view.kind === 'nb' && view.id === nb.id);
    b.addEventListener('click', () => { view = { kind: 'nb', id: nb.id }; notice = ''; render(); });
    tree.appendChild(b);
    secs.forEach((s) => {
      const sb = el('button', 'v sec'); sb.dataset.sec = s.id;
      sb.appendChild(el('span', null, s.name)); sb.appendChild(el('span', 'n', String(inSec(s.id).length)));
      sb.classList.toggle('on', !!view && view.kind === 'sec' && view.id === s.id);
      sb.addEventListener('click', () => { view = { kind: 'sec', id: s.id }; notice = ''; render(); });
      dropTarget(sb, s.id);
      tree.appendChild(sb);
    });
  });
  $('rules').textContent = '';
  if (!org.rules.length) $('rules').appendChild(el('div', null, 'Drag a copy to a section, and later copies from that site go there too.'));
  org.rules.forEach((r) => {
    const s = secOf(r.sec); if (!s) return;
    const row = el('div', 'row'); row.appendChild(el('span', null, r.host + ' → ' + s.name));
    const x = el('button', 'sm', 'Forget'); x.setAttribute('aria-label', 'Forget rule for ' + r.host);
    x.addEventListener('click', () => editOrg(M.forgetRule(org, r.host)));
    row.appendChild(x); $('rules').appendChild(row);
  });
  $('exList').textContent = '';
  excluded.forEach((h) => {
    const r = el('div', 'row'); r.appendChild(el('span', null, h));
    const x = el('button', 'sm', 'Remove');
    x.addEventListener('click', async () => { excluded = excluded.filter((e) => e !== h); await chrome.storage.local.set({ 'pm:exclude': excluded }); render(); });
    r.appendChild(x); $('exList').appendChild(r);
  });
}

function renderHead() {
  const head = $('head'); head.textContent = '';
  const q = $('q').value.trim();
  if (q) { head.appendChild(el('h2', null, 'Search results')); return; }
  if (view.kind === 'inbox') { head.appendChild(el('h2', null, 'Inbox')); head.appendChild(el('span', 'muted', 'Copies it could not place. Drag one to a section, or use Move to.')); return; }
  if (view.kind === 'all') { head.appendChild(el('h2', null, 'All copies')); return; }
  if (view.kind === 'pinned') { head.appendChild(el('h2', null, 'Pinned')); return; }
  if (view.kind === 'nb') {
    const nb = nbOf(view.id);
    const h = el('h2', null, nb.name); head.appendChild(h);
    const rn = el('button', 'sm', 'Rename'); rn.addEventListener('click', () => inlineEdit(h, nb.name, (v) => editOrg(M.renameNotebook(org, nb.id, v))));
    head.appendChild(rn);
    const others = org.notebooks.filter((n) => n.id !== nb.id);
    if (others.length) {
      const sel = el('select'); sel.setAttribute('aria-label', 'Merge into');
      const o0 = el('option', null, 'Merge into…'); o0.value = ''; sel.appendChild(o0);
      others.forEach((n) => { const o = el('option', null, n.name); o.value = n.id; sel.appendChild(o); });
      sel.addEventListener('change', () => { if (!sel.value) return; const to = sel.value; view = { kind: 'nb', id: to }; editOrg(M.mergeNotebooks(org, nb.id, to)); });
      head.appendChild(sel);
    }
    const add = el('input'); add.type = 'text'; add.placeholder = 'New section, then Enter'; add.setAttribute('aria-label', 'New section name'); add.style.maxWidth = '220px';
    add.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const r = M.addSection(org, nb.id, add.value, C.newId);
      if (r.id) { view = { kind: 'sec', id: r.id }; editOrg(r.org); }
    });
    head.appendChild(add);
    return;
  }
  const s = secOf(view.id), nb = nbOf(s.nb);
  const h = el('h2', null, s.name); head.appendChild(h);
  if (nb) head.appendChild(el('span', 'muted', 'in ' + nb.name));
  const rn = el('button', 'sm', 'Rename'); rn.addEventListener('click', () => inlineEdit(h, s.name, (v) => editOrg(M.renameSection(org, s.id, v))));
  head.appendChild(rn);
  const sel = el('select'); sel.setAttribute('aria-label', 'Move section to notebook');
  org.notebooks.forEach((n) => { const o = el('option', null, n.id === s.nb ? 'In ' + n.name : 'Move to ' + n.name); o.value = n.id; o.selected = n.id === s.nb; sel.appendChild(o); });
  sel.addEventListener('change', () => editOrg(M.moveSection(org, s.id, sel.value)));
  head.appendChild(sel);
  if (s.trail) {
    const map = el('button', 'sm', 'Open trail map');
    map.addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('rabbit.html?root=' + encodeURIComponent(s.trail)) }));
    head.appendChild(map);
  }
  if (s.kind === 'user') {
    const del = el('button', 'sm', 'Delete section');
    del.addEventListener('click', () => { if (confirm('Delete this section? Its copies are sorted again; none are deleted.')) { view = { kind: 'nb', id: s.nb }; editOrg(M.deleteSection(org, s.id)); } });
    head.appendChild(del);
  }
}

function renderList() {
  const list = $('list'); list.textContent = '';
  if (notice) list.appendChild(el('div', 'warn', notice)).setAttribute('role', 'status');
  const q = $('q').value.trim();
  const empty = (t) => list.appendChild(el('div', 'empty', t));
  if (q || view.kind === 'all' || view.kind === 'pinned' || view.kind === 'inbox') {
    let res = M.searchCopies(items, q, filter);
    if (!q && view.kind === 'inbox') res = res.filter((it) => !it.sec);
    if (!q && view.kind === 'pinned') res = res.filter((it) => it.pinned);
    if (!res.length) return empty(items.length ? (view.kind === 'inbox' && !q ? 'The Inbox is empty. Everything has a place.' : 'No copies match.') : 'Nothing copied yet.');
    res.slice(0, 200).forEach((it) => list.appendChild(card(it, true)));
    return;
  }
  if (view.kind === 'nb') {
    const secs = org.sections.filter((s) => s.nb === view.id);
    if (!secs.length) return empty('No sections yet. Add one above, or move a section here.');
    secs.forEach((s) => {
      const h = el('button', 'v nbsec', s.name + ' · ' + inSec(s.id).length); h.style.border = '0'; h.style.background = 'none'; h.style.padding = '0';
      h.addEventListener('click', () => { view = { kind: 'sec', id: s.id }; render(); });
      list.appendChild(h);
      pageBlocks(inSec(s.id).filter(kindOk), list);
    });
    return;
  }
  const mine = inSec(view.id).filter(kindOk);
  if (!mine.length) return empty('No copies here yet. Drag one in from another section or the Inbox.');
  pageBlocks(mine, list);
}

function render() {
  checkView();
  document.querySelectorAll('.chips [data-f]').forEach((b) => b.classList.toggle('on', b.dataset.f === filter));
  renderNav(); renderHead(); renderList(); renderAi();
}

/* ---------- Chrome's built-in AI ---------- */

let aiText = '';
function renderAi() {
  const btn = $('aiBtn');
  btn.style.display = 'none'; btn.disabled = aiBusy;
  if (aiText) { $('aiState').textContent = aiText; return; }
  const rules = 'Sorted by site, by browsing session and by your moves.';
  if (aiPref === 'off') {
    $('aiState').textContent = rules + ' Built-in AI topics are off.';
    if (aiAvail !== 'none' && aiAvail !== 'unavailable') { btn.textContent = 'Use built-in AI'; btn.style.display = ''; }
    return;
  }
  if (aiAvail === 'available') {
    $('aiState').textContent = 'Topics are named by Chrome\'s built-in AI, on this computer. Your copies never leave the browser.';
    btn.textContent = 'Turn off AI topics'; btn.style.display = '';
  } else if (aiAvail === 'downloadable' || aiAvail === 'downloading') {
    $('aiState').textContent = rules + ' Chrome\'s built-in AI can also name topics by meaning. Chrome downloads its model once; it then runs on this computer.';
    btn.textContent = 'Turn on AI topics'; btn.style.display = '';
  } else {
    $('aiState').textContent = rules + ' Chrome\'s built-in AI is not available in this Chrome or on this computer.';
  }
}

async function checkAi() {
  const LM = self.LanguageModel;
  if (!LM || typeof LM.availability !== 'function') { aiAvail = 'none'; return; }
  try { aiAvail = await LM.availability(AI_OPTS); } catch (e) { aiAvail = 'none'; log.debug('built-in AI availability check failed, sorting by rules', e); }
}

async function runAi() {
  if (aiBusy || aiPref === 'off') return;
  const LM = self.LanguageModel;
  if (!LM) return;
  const todo = items.filter((it) => ['site', 'session', 'inbox'].includes(it.via) && !it.aiDone).sort((a, b) => b.t - a.t).slice(0, AI_BATCH);
  const trails = org.sections.filter((s) => s.kind === 'trail' && s.named === 'rule' && !s.aiTried && graph);
  if (!todo.length && !trails.length) return;
  aiBusy = true; renderAi();
  let base = null;
  try {
    base = await LM.create(Object.assign({
      initialPrompts: [{ role: 'system', content: M.AI_SYSTEM }],
      monitor(m) { m.addEventListener('downloadprogress', (e) => { aiText = 'Chrome is getting its AI model: ' + Math.round(100 * e.loaded / (e.total || 1)) + '%'; renderAi(); }); }
    }, AI_OPTS));
    aiAvail = 'available';
    const ask = async (prompt, schema) => {
      const s = typeof base.clone === 'function' ? await base.clone() : base;
      try { return await s.prompt(prompt, { responseConstraint: schema }); } finally { if (s !== base && s.destroy) s.destroy(); }
    };
    const topics = new Set(org.sections.filter((s) => s.kind === 'topic').map((s) => s.name));
    for (let i = 0; i < todo.length; i++) {
      const it = todo[i];
      aiText = 'Sorting copies by topic: ' + (i + 1) + ' of ' + todo.length; renderAi();
      const r = M.parseAiTopic(await ask(M.aiTopicPrompt(it, [...topics], org.notebooks.map((n) => n.name)), M.AI_SCHEMA));
      it.aiDone = true;
      if (r && r.sure) { it.topic = r.topic; it.tnb = r.notebook; topics.add(r.topic); }
      await saveItems([it]);
      if (i % 5 === 4) { await sortAll(); render(); }
    }
    for (const s of trails) {
      const nodes = M.trailOf(graph, s.trail).sort((a, b) => a.t - b.t);
      const name = M.parseAiName(await ask(M.aiTrailPrompt(nodes.map((n) => n.title || M.hostOf(n.url))), M.AI_NAME_SCHEMA));
      s.aiTried = true;
      if (name) { s.name = 'Rabbit hole: ' + name; s.named = 'ai'; }
    }
    aiText = '';
  } catch (e) {
    log.warn('built-in AI stopped while sorting', e);
    aiText = 'Chrome\'s built-in AI stopped (' + String(e && e.message || e).slice(0, 80) + '). Sorted by rules for now.';
  } finally {
    if (base && base.destroy) base.destroy();
    aiBusy = false;
    await sortAll();
    render();
  }
}

$('aiBtn').addEventListener('click', async () => {
  aiText = '';
  if (aiPref === 'auto' && aiAvail === 'available') { aiPref = 'off'; await chrome.storage.local.set({ 'pm:ai': 'off' }); render(); return; }
  aiPref = 'auto'; await chrome.storage.local.remove('pm:ai');
  runAi(); // starts the one-time download when needed; this click is the user action Chrome asks for
});

/* ---------- controls ---------- */

$('q').addEventListener('input', () => { notice = ''; render(); });
document.querySelectorAll('.chips [data-f]').forEach((b) => b.addEventListener('click', () => { filter = b.dataset.f; render(); }));
['inbox', 'all', 'pinned'].forEach((k) => $('v-' + k).addEventListener('click', () => { view = { kind: k }; notice = ''; render(); }));
dropTarget($('v-inbox'), null);
$('newNb').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const r = M.addNotebook(org, $('newNb').value, C.newId);
  if (!r.id) return;
  $('newNb').value = ''; view = { kind: 'nb', id: r.id };
  org = r.org; saveOrg().then(render);
});
$('exIn').addEventListener('keydown', async (e) => {
  if (e.key !== 'Enter') return;
  const h = $('exIn').value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(h)) return;
  if (!excluded.includes(h)) excluded.push(h);
  await chrome.storage.local.set({ 'pm:exclude': excluded }); $('exIn').value = ''; render();
});
$('wipe').addEventListener('click', async () => {
  if (!confirm('Delete every copy, pinned ones too? Notebooks and rules go too.')) return;
  await chrome.storage.local.remove(items.map((i) => 'pm:' + i.id).concat(['pm:org']));
  items = []; org = M.emptyOrg(); orgJson = ''; view = { kind: 'all' }; render();
});

/* Reload when a new copy arrives from a web page (not on this screen's own saves). */
let reloadTimer = 0;
chrome.storage.onChanged.addListener((ch, area) => {
  if (area && area !== 'local') return;
  const fresh = Object.keys(ch).some((k) => k.startsWith('pm:') && !META.has(k) && (!ch[k].oldValue || !ch[k].newValue));
  if (!fresh || aiBusy) return;
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(async () => { await load(); if (aiPref !== 'off' && aiAvail === 'available') runAi(); }, 300);
});

(async () => {
  await load();
  await checkAi();
  renderAi();
  if (aiPref !== 'off' && aiAvail === 'available') runAi();
})();
$('q').focus();
