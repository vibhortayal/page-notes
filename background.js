/* Page Notes service worker. */
'use strict';
importScripts('lib/log.js', 'lib/core.js', 'lib/modcore.js', 'lib/migrate.js', 'lib/textcore.js', 'lib/textstore.js');
const C = self.PageNotesCore, M = self.PageNotesMods, Mig = self.PageNotesMigrate, T = self.PageNotesText;
const log = self.PageNotesLog.logger('background');
const textLog = self.PageNotesLog.logger('text-store');

const NOTES_ID = 'page-notes-auto';
const MODS_ID = 'page-notes-modules';
const WELCOME_URL = chrome.runtime.getURL('welcome.html');
const WELCOME_ON_INSTALL = true; // the test build turns this off so that every test does not open a welcome tab
const NOTE_FILES = ['lib/log.js', 'lib/core.js', 'lib/emoji.js', 'lib/ports.js', 'content.js'];
const MOD_FILES = ['lib/log.js', 'lib/core.js', 'lib/modcore.js', 'lib/textcore.js', 'modules.js'];
const ALL = { origins: ['<all_urls>'] };
const NEEDS = {
  autoNotes: ALL,
  rabbit: { permissions: ['webNavigation', 'tabs'] },
  paste: ALL,
  rhText: { origins: ['<all_urls>'], permissions: ['webNavigation', 'tabs'] },
  capsule: { permissions: ['alarms', 'notifications'] }
};

async function getModules() { return (await chrome.storage.local.get('modules')).modules || {}; }
async function active(name) {
  const mods = await getModules();
  return !!mods[name] && chrome.permissions.contains(NEEDS[name]);
}

/* ---------- overlay ---------- */

async function openOn(tab) {
  if (!tab || tab.id == null) return { ok: false };
  if (tab.url && tab.url.startsWith(WELCOME_URL)) {
    /* The welcome page runs the overlay itself (content scripts don't run on extension pages), so we just tell it. */
    try { await chrome.tabs.sendMessage(tab.id, { type: 'pn-toggle' }); return { ok: true }; } catch (e) {
      log.debug('the welcome page did not answer the toggle message', e);
      return { ok: false, error: 'The welcome page is still loading. Try again.' };
    }
  }
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => { self.__pnOpen = true; } });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: NOTE_FILES });
    return { ok: true };
  } catch (e) {
    log.debug('could not draw on this page (Chrome pages, the Web Store and the PDF viewer are off limits)', e);
    await chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color: '#B85C00' });
    await chrome.action.setBadgeText({ tabId: tab.id, text: '!' });
    return { ok: false, error: 'This page can\'t be drawn on (Chrome pages, the Web Store and the PDF viewer are off limits).' };
  }
}

/* Open the side panel and ask it to focus its search box. sidePanel.open needs the key press that started it, so nothing may be awaited before it. */
function openSearch(windowId) {
  chrome.sidePanel.open({ windowId }).catch((e) => { log.warn('could not open the side panel for search', e); });
  chrome.storage.session.set({ 'rh:focusSearch': Date.now() }).catch((e) => { log.debug('could not ask the panel to focus its search box', e); });
}

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command === 'open-search') {
    if (tab && tab.windowId != null) openSearch(tab.windowId);
    else chrome.windows.getLastFocused().then((w) => openSearch(w.id)).catch((e) => { log.warn('no window to open the search panel in', e); });
    return;
  }
  if (!tab) [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (command === 'toggle-overlay') openOn(tab);
  if (command === 'open-paste') chrome.tabs.create({ url: chrome.runtime.getURL('paste.html') });
});

/* ---------- content scripts on every page, only for modules that are on and allowed ---------- */

/* Several events can ask for a sync at once (a module ticked, then its permission granted). Run them one after another. */
let syncChain = Promise.resolve();
function syncScripts() {
  syncChain = syncChain.then(doSyncScripts, doSyncScripts);
  return syncChain;
}

async function doSyncScripts() {
  const mods = await getModules();
  const hasAll = await chrome.permissions.contains(ALL);
  const want = {
    [NOTES_ID]: hasAll && !!mods.autoNotes,
    [MODS_ID]: hasAll && (!!mods.paste || !!mods.rhText)
  };
  const existing = new Map((await chrome.scripting.getRegisteredContentScripts()).map((x) => [x.id, x]));
  for (const id of Object.keys(want)) {
    const files = id === NOTES_ID ? NOTE_FILES : MOD_FILES;
    const has = existing.get(id);
    // A script registered by an older version lists older files: register it again with the current list.
    const stale = !!has && JSON.stringify(has.js) !== JSON.stringify(files);
    if (has && (!want[id] || stale)) await chrome.scripting.unregisterContentScripts({ ids: [id] });
    if (want[id] && (!has || stale)) {
      await chrome.scripting.registerContentScripts([{ id, matches: ['<all_urls>'], js: files, runAt: 'document_idle', persistAcrossSessions: true }]);
    }
  }
  attachRabbit();
  attachCapsule();
  await rescheduleCapsules();
  await seedOpenTabs(mods);
}

/* Bring stored data up to this version (lib/migrate.js). One shared promise, so install, update and startup
 * events that arrive together run it once. A failed step is logged and tried again at the next start. */
let migrating = null;
function migrate() {
  if (!migrating) {
    migrating = Mig.run({ storage: chrome.storage.local, permissions: chrome.permissions, log: self.PageNotesLog.logger('migrate') })
      .catch((e) => { log.error('data migration crashed', e); })
      .finally(() => { migrating = null; });
  }
  return migrating;
}

async function start() {
  await migrate();
  await syncScripts();
}

/* ---------- welcome page and "What's new" ---------- */

/** First install: open the welcome page once. Update: no tab, only a dot on the icon and a line in the popup. */
async function handleInstalled(details) {
  await start();
  if (details.reason === 'install') await openWelcome();
  else if (details.reason === 'update') await markWhatsNew(details.previousVersion);
}

async function openWelcome() {
  if (!WELCOME_ON_INSTALL) return;
  try {
    if ((await chrome.storage.local.get('welcomeSeen')).welcomeSeen) return;
    await chrome.storage.local.set({ welcomeSeen: true });
    const [from] = await chrome.tabs.query({ active: true, currentWindow: true });
    await chrome.tabs.create({ url: WELCOME_URL, active: true, ...(from && from.id != null ? { openerTabId: from.id } : {}) });
  } catch (e) { log.warn('could not open the welcome page', e); }
}

async function markWhatsNew(previousVersion) {
  if (!previousVersion) return;
  const version = chrome.runtime.getManifest().version;
  if (previousVersion === version) return;
  try {
    await chrome.storage.local.set({ whatsNew: version });
    await chrome.action.setBadgeBackgroundColor({ color: '#2F5BEA' });
    await chrome.action.setBadgeText({ text: DOT });
  } catch (e) { log.warn('could not mark the update on the icon', e); }
}

const DOT = '\u2022';

async function clearWhatsNew() {
  try {
    await chrome.storage.local.remove('whatsNew');
    await chrome.action.setBadgeText({ text: '' });
    for (const t of await chrome.tabs.query({})) {
      if ((await chrome.action.getBadgeText({ tabId: t.id })) === DOT) await chrome.action.setBadgeText({ tabId: t.id, text: '' });
    }
  } catch (e) { log.warn('could not clear the update dot', e); }
}

chrome.runtime.onInstalled.addListener(handleInstalled);
chrome.runtime.onStartup.addListener(start);
chrome.permissions.onAdded.addListener(syncScripts);
chrome.permissions.onRemoved.addListener(syncScripts);
chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.modules) syncScripts(); });

/* ---------- Rabbit Hole Map ---------- */

let rabbitAttached = false;
let graphLock = Promise.resolve();

function withGraph(fn) {
  graphLock = graphLock.then(async () => {
    const got = await chrome.storage.local.get('rh:graph');
    const graph = got['rh:graph'] || { nodes: [] };
    const out = await fn(graph);
    if (out !== false) {
      M.pruneGraph(graph, Date.now(), 30, 3000);
      await chrome.storage.local.set({ 'rh:graph': graph });
    }
  }).catch((e) => { log.error('could not update the browsing map', e); });
  return graphLock;
}

async function tabLast() { return (await chrome.storage.session.get('rh:tabs'))['rh:tabs'] || {}; }
async function setTabLast(tabId, nodeId) {
  const m = await tabLast();
  m[tabId] = nodeId;
  await chrome.storage.session.set({ 'rh:tabs': m });
}

const NEW_TRAIL = ['typed', 'auto_bookmark', 'generated', 'keyword', 'keyword_generated', 'start_page', 'auto_toplevel'];

async function onCommitted(d) {
  if (d.frameId !== 0 || !/^https?:/.test(d.url)) return;
  if (!(await active('rabbit'))) return;
  if ((await chrome.storage.local.get('rh:paused'))['rh:paused']) return;
  if (d.transitionType === 'reload') return;
  // Never put a private window's pages on the map. If the tab can't be read (already closed), skip the visit.
  let tab;
  try { tab = await chrome.tabs.get(d.tabId); } catch (e) { log.debug('tab closed before its visit could be recorded', e); return; }
  if (!tab || tab.incognito) return;
  const last = await tabLast();
  const url = C.shareBaseUrl(d.url).url;
  await withGraph(async (graph) => {
    if ((d.transitionQualifiers || []).includes('forward_back')) {
      for (let i = graph.nodes.length - 1; i >= 0; i--) {
        if (graph.nodes[i].tab === d.tabId && graph.nodes[i].url === url) { await setTabLast(d.tabId, graph.nodes[i].id); return false; }
      }
    }
    let parent = NEW_TRAIL.includes(d.transitionType) ? null : last[d.tabId] || null;
    if (!parent && last['opener:' + d.tabId]) parent = last['opener:' + d.tabId];
    const prev = parent && graph.nodes.find((n) => n.id === parent);
    if (prev && prev.url === url) return false;
    let title = '';
    if (tab.title && tab.url && C.shareBaseUrl(tab.url).url === url) title = String(tab.title).slice(0, 200);
    const node = M.addVisit(graph, { id: C.newId(), url, title, t: Date.now(), parent, tab: d.tabId });
    await setTabLast(d.tabId, node.id);
    const m = await tabLast(); delete m['opener:' + d.tabId]; await chrome.storage.session.set({ 'rh:tabs': m });
  });
}

async function onTabCreated(tab) {
  if (tab.incognito || tab.openerTabId == null || !(await active('rabbit'))) return;
  const m = await tabLast();
  if (m[tab.openerTabId]) { m['opener:' + tab.id] = m[tab.openerTabId]; await chrome.storage.session.set({ 'rh:tabs': m }); }
}

/* Chrome can report a page's title before or after its visit is recorded, so match the visit by tab and address,
 * not by "this tab's last visit" (which may still be the previous page). A title that comes first is picked up in onCommitted. */
async function onTabUpdated(tabId, info, tab) {
  if (!info.title || !tab || !tab.url || tab.incognito || !(await active('rabbit'))) return;
  const url = C.shareBaseUrl(tab.url).url;
  await withGraph((graph) => {
    let n = null;
    for (let i = graph.nodes.length - 1; i >= 0; i--) if (graph.nodes[i].tab === tabId && graph.nodes[i].url === url) { n = graph.nodes[i]; break; }
    if (!n || n.title === info.title) return false;
    n.title = String(info.title).slice(0, 200);
  });
}

function attachRabbit() {
  if (rabbitAttached || !chrome.webNavigation || !chrome.tabs.onCreated) return;
  chrome.webNavigation.onCommitted.addListener(onCommitted);
  chrome.tabs.onCreated.addListener(onTabCreated);
  chrome.tabs.onUpdated.addListener(onTabUpdated);
  rabbitAttached = true;
}
attachRabbit();

/* ---------- Page text search (rhText) ---------- */

const TEXT_PRUNE_EVERY = 60 * 60 * 1000;

function textStore() {
  const shared = self.PageNotesTextStore && self.PageNotesTextStore.shared;
  if (!shared) throw new Error('no IndexedDB here');
  return shared;
}

/* Remove stored text for pages that left the map, and the oldest pages while over the size limit. At most once an hour. */
async function maybePrune() {
  const last = (await chrome.storage.local.get('rh:textPrune'))['rh:textPrune'] || 0;
  if (Date.now() - last < TEXT_PRUNE_EVERY) return;
  await chrome.storage.local.set({ 'rh:textPrune': Date.now() });
  const graph = (await chrome.storage.local.get('rh:graph'))['rh:graph'] || { nodes: [] };
  try { await textStore().prune(graph.nodes.map((n) => n.url), T.CAP_BYTES); } catch (e) { textLog.warn('page text clean-up failed', e); }
}

/* A page script sent the text of its page. Keep it only if every check passes; the page script is not trusted. */
async function handleText(msg, sender) {
  const v = T.validTextMsg(msg, sender);
  if (!v.ok) { textLog.debug('page text refused: ' + v.reason); return { ok: false, reason: v.reason }; }
  if (!(await active('rabbit')) || !(await active('rhText'))) return { ok: false, reason: 'off' };
  const got = await chrome.storage.local.get(['rh:paused', 'rh:graph', 'pm:exclude']);
  if (got['rh:paused']) return { ok: false, reason: 'paused' };
  const node = ((got['rh:graph'] || { nodes: [] }).nodes).find((n) => n.url === msg.url);
  if (!node) return { ok: false, reason: 'not-on-map' };
  const k = T.shouldKeep(msg.url, got['pm:exclude'] || [], false, false);
  if (!k.keep) return { ok: false, reason: k.reason };
  const passages = T.toPassages(msg.text);
  if (!passages.length) return { ok: false, reason: 'empty' };
  try {
    await textStore().put({ url: msg.url, title: T.normalize(msg.title) || node.title || '', t: Date.now(), passages });
  } catch (e) {
    textLog.warn('could not store page text', e);
    return { ok: false, reason: 'write' };
  }
  await maybePrune().catch((e) => { textLog.warn('page text clean-up failed', e); });
  return { ok: true };
}

/* When page text is switched on, read the pages that are already open, once per browser session. */
async function seedOpenTabs(mods) {
  if (!mods.rhText) { await chrome.storage.session.remove('rh:textSeeded'); return; }
  if (!(await active('rabbit')) || !(await active('rhText'))) return;
  if ((await chrome.storage.session.get('rh:textSeeded'))['rh:textSeeded']) return;
  await chrome.storage.session.set({ 'rh:textSeeded': true });
  const excluded = (await chrome.storage.local.get('pm:exclude'))['pm:exclude'] || [];
  let tried = 0, failed = 0;
  for (const tab of await chrome.tabs.query({})) {
    if (tab.id == null || tab.discarded || tab.incognito || !tab.url) continue;
    if (!T.shouldKeep(tab.url, excluded, false, false).keep) continue;
    tried++;
    try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: MOD_FILES }); } catch (e) { failed++; }
  }
  if (failed) textLog.warn('could not read ' + failed + ' of ' + tried + ' open tabs');
}

/* ---------- Time Capsule ---------- */

async function capsules() {
  const all = await chrome.storage.local.get(null);
  return Object.keys(all).filter((k) => k.startsWith('tc:')).map((k) => all[k]);
}

async function rescheduleCapsules() {
  if (!chrome.alarms || !(await active('capsule'))) return;
  const now = Date.now();
  for (const c of await capsules()) {
    if (c.done) continue;
    if (c.dueAt <= now && !c.notified) await fireCapsule(c.id);
    else if (c.dueAt > now) chrome.alarms.create('tc:' + c.id, { when: c.dueAt });
  }
}

async function fireCapsule(id) {
  const key = 'tc:' + id;
  const c = (await chrome.storage.local.get(key))[key];
  if (!c || c.done) return;
  c.notified = Date.now();
  await chrome.storage.local.set({ [key]: c });
  if (chrome.notifications) {
    chrome.notifications.create(key, {
      type: 'basic', iconUrl: 'icons/icon128.png',
      title: 'From ' + M.ago(c.savedAt, Date.now()) + ': ' + (c.title || 'a saved page').slice(0, 60),
      message: c.note ? c.note.slice(0, 120) : 'You asked to see this page again today.',
      priority: 1
    });
  }
}

let capsuleAttached = { alarms: false, notes: false };
function attachCapsule() {
  if (chrome.alarms && !capsuleAttached.alarms) {
    chrome.alarms.onAlarm.addListener((a) => { if (a.name.startsWith('tc:')) fireCapsule(a.name.slice(3)); });
    capsuleAttached.alarms = true;
  }
  if (chrome.notifications && !capsuleAttached.notes) {
    chrome.notifications.onClicked.addListener((id) => {
      if (id.startsWith('tc:')) chrome.tabs.create({ url: chrome.runtime.getURL('capsule.html?id=' + encodeURIComponent(id.slice(3))) });
    });
    capsuleAttached.notes = true;
  }
}
attachCapsule();

async function saveCapsule(msg) {
  if (!(await active('capsule'))) return { error: 'Turn on Time Capsule first.' };
  const tab = await chrome.tabs.get(msg.tabId);
  let snap = '';
  if (msg.snapshot) {
    try { snap = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 60 }); } catch (e) { snap = ''; log.warn('could not take the picture for the time capsule', e); }
  }
  const now = Date.now();
  const dueAt = msg.preset === 'date' ? Number(msg.date) : M.dueDate(now, msg.preset);
  if (!isFinite(dueAt) || dueAt <= now) return { error: 'Pick a date in the future.' };
  const c = { id: C.newId(), url: C.shareBaseUrl(tab.url).url, title: (tab.title || '').slice(0, 200), note: String(msg.note || '').slice(0, 500), savedAt: now, dueAt, snap };
  await chrome.storage.local.set({ ['tc:' + c.id]: c });
  chrome.alarms.create('tc:' + c.id, { when: dueAt });
  return { ok: true, dueAt };
}

/* ---------- messages ---------- */

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || typeof msg !== 'object') return false;
  const fromExtensionPage = sender.url && sender.url.startsWith(chrome.runtime.getURL(''));
  switch (msg.type) {
    case 'capture':
      if (!sender.tab) return false;
      chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: 'png' }).then((dataUrl) => reply({ dataUrl })).catch((e) => { log.warn('could not capture the page picture', e); reply({ error: 'capture' }); });
      return true;
    case 'count':
      if (!sender.tab) return false;
      chrome.storage.local.get('whatsNew').then((got) => {
        chrome.action.setBadgeBackgroundColor({ tabId: sender.tab.id, color: '#2F5BEA' });
        // With no notes on the page, keep showing the update dot until the person has looked at what's new.
        chrome.action.setBadgeText({ tabId: sender.tab.id, text: msg.n ? String(Math.min(Number(msg.n) || 0, 999)) : (got.whatsNew ? DOT : '') });
      }).catch((e) => { log.debug('could not set the badge (tab gone)', e); });
      return false;
    case 'whats-new-seen':
      if (!fromExtensionPage) return false;
      clearWhatsNew();
      return false;
    case 'rh-text':
      handleText(msg, sender).then(reply).catch((e) => { textLog.warn('could not handle page text', e); reply({ ok: false, reason: 'error' }); });
      return true;
    case 'open-overlay':
      if (!fromExtensionPage) return false;
      chrome.tabs.get(msg.tabId).then(openOn).then(reply).catch((e) => { log.warn('could not open the notes toolbar', e); reply({ ok: false }); });
      return true;
    case 'save-capsule':
      if (!fromExtensionPage) return false;
      saveCapsule(msg).then(reply).catch((e) => { log.warn('could not save the time capsule', e); reply({ error: 'Could not save.' }); });
      return true;
    case 'capsule-again':
      if (!fromExtensionPage) return false;
      (async () => {
        const key = 'tc:' + msg.id; const c = (await chrome.storage.local.get(key))[key];
        if (!c) return reply({ error: 'gone' });
        c.dueAt = M.dueDate(Date.now(), '6m'); c.notified = 0;
        await chrome.storage.local.set({ [key]: c });
        if (chrome.alarms) chrome.alarms.create(key, { when: c.dueAt });
        reply({ ok: true, dueAt: c.dueAt });
      })().catch((e) => { log.warn('could not reschedule the time capsule', e); reply({ error: 'Could not reschedule.' }); });
      return true;
    default:
      return false;
  }
});
