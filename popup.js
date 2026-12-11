'use strict';
const C = self.PageNotesCore;
const log = self.PageNotesLog.logger('popup');
const ALL = { origins: ['<all_urls>'] };
const NEEDS = { autoNotes: ALL, rabbit: { permissions: ['webNavigation', 'tabs'] }, paste: ALL, capsule: { permissions: ['alarms', 'notifications'] } };
const DESC = { rabbit: 'How did I end up here?', paste: 'Copies, sorted into notebooks', capsule: 'Show me this page again later' };
const $ = (id) => document.getElementById(id);
let tab = null, preset = '6m';

async function mods() { return (await chrome.storage.local.get('modules')).modules || {}; }

async function refresh() {
  const m = await mods();
  for (const name of Object.keys(NEEDS)) {
    const has = await chrome.permissions.contains(NEEDS[name]);
    const box = $('m-' + name);
    box.checked = !!m[name] && has;
    const s = $('s-' + name);
    if (s) s.textContent = m[name] && !has ? 'Needs Chrome permission: tick it again' : DESC[name];
    const a = $('a-' + name);
    if (a) a.disabled = !box.checked;
  }
  const all = await chrome.storage.local.get(null);
  $('pages').textContent = Object.keys(all).filter((k) => k.startsWith('pn:page:')).length;
  if (tab && /^https?:/.test(tab.url || '')) {
    const here = (all[C.pageKey(tab.url)] || []).length + (all[C.siteKey(tab.url)] || []).length;
    $('here').textContent = here;
    const u = new URL(tab.url);
    $('where').textContent = u.hostname + u.pathname;
  } else {
    $('where').textContent = 'This page can\'t be drawn on';
    $('draw').disabled = true;
  }
}

async function toggle(name, on) {
  const m = await mods();
  m[name] = on;
  await chrome.storage.local.set({ modules: m });
  if (on) {
    let ok;
    try { ok = await chrome.permissions.request(NEEDS[name]); } catch (e) { ok = false; log.warn('permission request failed for ' + name, e); }
    if (!ok) { m[name] = false; await chrome.storage.local.set({ modules: m }); }
  }
  refresh();
}

Object.keys(NEEDS).forEach((name) => $('m-' + name).addEventListener('change', (e) => toggle(name, e.target.checked)));

$('draw').addEventListener('click', async () => {
  const r = await chrome.runtime.sendMessage({ type: 'open-overlay', tabId: tab.id });
  if (r && r.ok) window.close();
  else { $('err').style.display = 'block'; $('err').textContent = (r && r.error) || 'Could not open on this page.'; }
});
$('a-rabbit').addEventListener('click', async () => { await chrome.sidePanel.open({ windowId: tab.windowId }); window.close(); });
/* sidePanel.open must run right after the click, so start it before anything else. The panel focuses its search box when it sees the flag. */
$('a-search').addEventListener('click', async () => {
  const opened = chrome.sidePanel.open({ windowId: tab.windowId });
  await chrome.storage.session.set({ 'rh:focusSearch': Date.now() });
  await opened;
  window.close();
});
$('a-paste').addEventListener('click', () => chrome.tabs.create({ url: 'paste.html' }));
$('a-capsule').addEventListener('click', () => $('capForm').classList.toggle('show'));
$('opts').addEventListener('click', (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); });

document.querySelectorAll('.chips button').forEach((b) => b.addEventListener('click', () => {
  preset = b.dataset.p; $('capDate').value = '';
  document.querySelectorAll('.chips button').forEach((x) => x.classList.toggle('on', x === b));
}));
$('capDate').addEventListener('change', () => { preset = 'date'; document.querySelectorAll('.chips button').forEach((x) => x.classList.remove('on')); });
$('capSave').addEventListener('click', async () => {
  const date = preset === 'date' ? new Date($('capDate').value + 'T09:00').getTime() : 0;
  const r = await chrome.runtime.sendMessage({ type: 'save-capsule', tabId: tab.id, preset, date, note: $('capNote').value, snapshot: $('capSnap').checked });
  $('capMsg').textContent = r && r.ok ? 'Saved. It comes back on ' + new Date(r.dueAt).toLocaleDateString() + '.' : (r && r.error) || 'Could not save.';
});

chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => { tab = t; refresh(); });

/* The welcome tour and the "What's new" line that shows after an update. */
$('tour').addEventListener('click', (e) => { e.preventDefault(); chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') }); window.close(); });
chrome.storage.local.get('whatsNew').then(({ whatsNew }) => {
  if (!whatsNew) return;
  const a = $('whatsNew');
  a.textContent = 'What’s new in ' + whatsNew + ' →';
  a.hidden = false; a.style.display = 'block';
  a.addEventListener('click', (e) => {
    e.preventDefault();
    chrome.runtime.sendMessage({ type: 'whats-new-seen' }).catch((err) => log.debug('could not clear the update dot', err));
    chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html#whats-new') });
    window.close();
  });
}).catch((e) => log.debug('could not read the update flag', e));
