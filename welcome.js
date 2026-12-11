/* The welcome page. The page itself is the sandbox: content.js runs here in demo mode (see welcome-boot.js), so the person
   learns Page Notes by drawing on this page. Nothing drawn here is saved. */
'use strict';
const log = self.PageNotesLog.logger('welcome');
const $ = (id) => document.getElementById(id);
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ALL = { origins: ['<all_urls>'] };
const NEEDS = { rabbit: { permissions: ['webNavigation', 'tabs'] }, paste: ALL, capsule: { permissions: ['alarms', 'notifications'] } };
const QUEST_NAMES = { draw: 'Draw', sticky: 'Sticky note', party: 'Sticker and GIF', present: 'Present', share: 'Share' };

const done = new Set();
let openerTabId = null;

/* ---------- the five quests ---------- */

function announce(text) { $('live').textContent = text; }

function tick(id) {
  if (done.has(id)) return;
  done.add(id);
  const li = document.querySelector('[data-quest="' + id + '"]');
  if (li) li.classList.add('done');
  $('count').textContent = done.size + ' of 5';
  $('barfill').style.width = (done.size * 20) + '%';
  $('progress').setAttribute('aria-valuenow', String(done.size));
  announce('Trick done: ' + QUEST_NAMES[id] + '. ' + done.size + ' of 5.');
  if (id === 'party') confetti();
  if (id === 'share') $('friend').hidden = false;
  if (done.size === 5) $('allDone').hidden = false;
}

/** One small burst, the first time a GIF is placed. */
function confetti() {
  if (REDUCED) return;
  const box = $('confetti');
  const colors = ['#e5484d', '#2f5bea', '#1d7a45', '#f5b301', '#6b3fc4'];
  for (let i = 0; i < 36; i++) {
    const p = document.createElement('i');
    p.style.left = (Math.random() * 100) + 'vw';
    p.style.background = colors[i % colors.length];
    p.style.animationDelay = (Math.random() * 0.4) + 's';
    box.appendChild(p);
  }
  setTimeout(() => { box.textContent = ''; }, 2200);
}

/** The overlay tells us what happened; the quests tick only for what the person really did. */
function scanNotes() {
  const api = self.__pageNotes;
  if (!api) return;
  const notes = api._state.notes;
  if (notes.some((n) => n.type === 'stroke' || n.type === 'arrow' || n.type === 'rect')) tick('draw');
  if (notes.some((n) => n.type === 'sticky')) tick('sticky');
  if (notes.some((n) => n.type === 'gif')) tick('party');
}

document.addEventListener('page-notes:demo', (e) => {
  const t = e.detail && e.detail.type;
  if (t === 'change') scanNotes();
  else if (t === 'laser' || t === 'spot') tick('present');
  else if (t === 'share') tick('share');
});

/* The shortcut goes to the worker, which cannot inject into an extension page, so it sends us this. */
chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'pn-toggle' && self.__pageNotes) self.__pageNotes.toggle();
  return false;
});

$('keycap').addEventListener('click', () => { if (self.__pageNotes) self.__pageNotes.toggle(); });

$('clear').addEventListener('click', () => {
  if (self.__pageNotes) self.__pageNotes.reset();
  announce('Cleared. The page is serious again.');
});

/* ---------- real shortcut ---------- */

async function showShortcut() {
  try {
    const cmds = await chrome.commands.getAll();
    const draw = cmds.find((c) => c.name === 'toggle-overlay');
    const key = draw && draw.shortcut;
    if (key) {
      $('keyname').textContent = key;
      document.querySelectorAll('.live-key').forEach((k) => { k.textContent = key; });
    } else {
      // Chrome drops a shortcut that conflicts with another extension or app.
      $('shortcutFix').hidden = false;
      $('keyname').textContent = 'No shortcut set';
      document.querySelectorAll('.live-key').forEach((k) => { k.textContent = 'your shortcut'; });
    }
  } catch (e) { log.warn('could not read the shortcut', e); }
}

$('setkeys').addEventListener('click', () => { chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }).catch((e) => log.warn('could not open the shortcuts page', e)); });

/* ---------- optional modules ("Turn on" asks Chrome for one permission, on the click) ---------- */

async function refreshModules() {
  const mods = (await chrome.storage.local.get('modules')).modules || {};
  for (const name of Object.keys(NEEDS)) {
    const card = document.querySelector('[data-module="' + name + '"]');
    const has = await chrome.permissions.contains(NEEDS[name]);
    const on = !!mods[name] && has;
    card.querySelector('.turnon').disabled = on;
    card.querySelector('.turnon').textContent = on ? 'On' : 'Turn on';
    card.querySelector('.state').textContent = on ? 'Untick it any time in the Page Notes button.' : '';
  }
}

document.querySelectorAll('.turnon').forEach((btn) => btn.addEventListener('click', async () => {
  const name = btn.dataset.turn;
  const mods = (await chrome.storage.local.get('modules')).modules || {};
  mods[name] = true;
  await chrome.storage.local.set({ modules: mods });
  let ok = false;
  try { ok = await chrome.permissions.request(NEEDS[name]); } catch (e) { log.warn('permission request failed for ' + name, e); }
  if (!ok) { mods[name] = false; await chrome.storage.local.set({ modules: mods }); }
  refreshModules();
}));

/* ---------- leaving: skip, back to where I was ---------- */

async function leave() {
  try {
    if (openerTabId != null) await chrome.tabs.update(openerTabId, { active: true });
    const me = await chrome.tabs.getCurrent();
    if (me) await chrome.tabs.remove(me.id);
  } catch (e) {
    log.debug('could not go back to the earlier tab', e);
    window.close();
  }
}

$('skip').addEventListener('click', (e) => { e.preventDefault(); leave(); });
$('back').addEventListener('click', leave);

async function findOpener() {
  try {
    const me = await chrome.tabs.getCurrent();
    if (!me || me.openerTabId == null) return;
    await chrome.tabs.get(me.openerTabId);
    openerTabId = me.openerTabId;
    $('back').hidden = false;
    $('backhint').textContent = 'It takes you back, with a reminder to press the shortcut there.';
  } catch (e) { log.debug('the tab that opened this page is gone', e); }
}

/* ---------- pin step ---------- */

async function watchPin() {
  const check = async () => {
    try {
      const s = await chrome.action.getUserSettings();
      $('pinstep').classList.toggle('pinned', !!s.isOnToolbar);
      $('pinstate').textContent = s.isOnToolbar ? 'Pinned. Nice.' : '';
    } catch (e) { log.debug('could not read the pin state', e); }
  };
  await check();
  setInterval(check, 1500);
}

/* ---------- what's new (after an update) ---------- */

function showWhatsNew() {
  if (location.hash !== '#whats-new') return;
  $('ver').textContent = chrome.runtime.getManifest().version;
  $('whats-new').hidden = false;
  $('whats-new').scrollIntoView({ block: 'center' });
  chrome.runtime.sendMessage({ type: 'whats-new-seen' }).catch((e) => log.debug('could not clear the update dot', e));
}

showShortcut();
refreshModules();
findOpener();
watchPin();
showWhatsNew();
