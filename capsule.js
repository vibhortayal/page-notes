'use strict';
const M = self.PageNotesMods;
const main = document.getElementById('main');
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function safeUrl(u) { return /^https?:\/\//.test(u || '') ? u : '#'; }
const fmt = (t) => new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

async function one(id) {
  const key = 'tc:' + id;
  const c = (await chrome.storage.local.get(key))[key];
  main.textContent = '';
  if (!c) { main.appendChild(el('p', 'empty', 'This capsule was removed.')); return list(); }
  const now = Date.now();
  const head = el('div', 'row');
  head.appendChild(el('h1', null, c.dueAt <= now ? 'From ' + M.ago(c.savedAt, now) : 'Coming back on ' + fmt(c.dueAt)));
  head.appendChild(el('span', 'muted', 'You saved this on ' + fmt(c.savedAt)));
  main.appendChild(head);
  if (c.note) { const n = el('div', 'note'); n.appendChild(el('strong', null, 'Your note: ')); n.appendChild(document.createTextNode(c.note)); main.appendChild(n); }
  const two = el('div', 'two');
  const then = el('div', 'card');
  then.appendChild(el('div', 'lab', 'THEN · ' + fmt(c.savedAt)));
  then.appendChild(el('strong', null, c.title || c.url));
  if (c.snap && /^data:image\/jpeg;base64,/.test(c.snap)) { const img = document.createElement('img'); img.src = c.snap; img.alt = 'How the page looked when you saved it'; then.appendChild(img); }
  else then.appendChild(el('div', 'muted', 'No picture was kept.'));
  const nowCard = el('div', 'card');
  nowCard.appendChild(el('div', 'lab', 'NOW · LIVE PAGE'));
  nowCard.appendChild(el('div', 'muted', 'Open the live page next to this one to compare. Many sites block being shown inside another page, so it opens in its own tab.'));
  const a = el('a', null, c.url); a.href = safeUrl(c.url); a.target = '_blank'; a.rel = 'noopener noreferrer';
  nowCard.appendChild(a);
  two.appendChild(then); two.appendChild(nowCard);
  main.appendChild(two);
  const row = el('div', 'row');
  const open = el('button', 'vio', 'Open live page');
  open.addEventListener('click', () => chrome.tabs.create({ url: safeUrl(c.url) }));
  const again = el('button', null, 'Remind me in 6 more months');
  again.addEventListener('click', async () => { const r = await chrome.runtime.sendMessage({ type: 'capsule-again', id: c.id }); again.textContent = r && r.ok ? 'Back on ' + fmt(r.dueAt) : 'Could not reschedule'; });
  const done = el('button', null, 'Done, remove it');
  done.addEventListener('click', async () => { await chrome.storage.local.remove(key); if (chrome.alarms) chrome.alarms.clear(key); location.href = 'capsule.html'; });
  [open, again, done].forEach((b) => row.appendChild(b));
  main.appendChild(row);
  main.appendChild(el('div', 'lab', 'ALL CAPSULES'));
  return list(true);
}

async function list(sub) {
  if (!sub) { main.textContent = ''; main.appendChild(el('h1', null, 'Time Capsule')); }
  const all = await chrome.storage.local.get(null);
  const caps = Object.keys(all).filter((k) => k.startsWith('tc:')).map((k) => all[k]).sort((a, b) => a.dueAt - b.dueAt);
  const box = el('div', 'list');
  if (!caps.length) box.appendChild(el('div', 'empty', 'No pages saved yet. Use Save page under Time Capsule in the Page Notes button.'));
  caps.forEach((c) => {
    const r = el('div', 'row');
    const a = el('a', null, c.title || c.url); a.href = 'capsule.html?id=' + encodeURIComponent(c.id);
    r.appendChild(a);
    r.appendChild(el('span', 'muted', (c.dueAt <= Date.now() ? 'Came back ' : 'Comes back ') + fmt(c.dueAt)));
    box.appendChild(r);
  });
  main.appendChild(box);
}

const id = new URLSearchParams(location.search).get('id');
if (id) one(id); else list();
