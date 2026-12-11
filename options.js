'use strict';
const ALL = { origins: ['<all_urls>'] };
const NEED_MAP = { permissions: ['webNavigation', 'tabs'] };
const NEED_TEXT = { origins: ['<all_urls>'], permissions: ['webNavigation', 'tabs'] };
const L = self.PageNotesLog;
const log = L.logger('options');
const auto = document.getElementById('auto');
const autoState = document.getElementById('autoState');
const rabbitBox = document.getElementById('rabbit');
const rhText = document.getElementById('rhText');
const textLog = L.logger('text-search');

async function refresh() {
  const mods = (await chrome.storage.local.get('modules')).modules || {};
  auto.checked = !!mods.autoNotes && await chrome.permissions.contains(ALL);
  autoState.textContent = auto.checked ? 'On. Notes appear by themselves.' : 'Off. Click the button on a page to see its notes.';
  const all = await chrome.storage.local.get(null);
  const keys = Object.keys(all).filter((k) => k.startsWith('pn:'));
  const count = keys.reduce((n, k) => n + (Array.isArray(all[k]) ? all[k].length : 0), 0);
  document.getElementById('stats').textContent = count + ' notes on ' + keys.length + ' pages and sites, stored on this device.';
  document.getElementById('debug').checked = !!all[L.DEBUG_KEY];

  const mapOn = !!mods.rabbit && await chrome.permissions.contains(NEED_MAP);
  const textOn = mapOn && !!mods.rhText && await chrome.permissions.contains(NEED_TEXT);
  rabbitBox.checked = mapOn;
  rhText.checked = textOn;
  rhText.disabled = !mapOn;
  document.getElementById('rabbitState').textContent = mapOn ? 'On.' : 'Off.';
  document.getElementById('rhTextState').textContent = !mapOn ? 'Turn the map on first.' : textOn ? 'On. Pages you read from now on can be searched.' : 'Off. Nothing is kept.';
}

auto.addEventListener('change', async () => {
  const m = (await chrome.storage.local.get('modules')).modules || {};
  m.autoNotes = auto.checked;
  await chrome.storage.local.set({ modules: m });
  if (auto.checked) {
    const ok = await chrome.permissions.request(ALL);
    if (!ok) { m.autoNotes = false; await chrome.storage.local.set({ modules: m }); }
  } else if (!m.paste && !m.rhText) {
    await chrome.permissions.remove(ALL);
  }
  refresh();
});

/* Ticking a box records the choice first, asks Chrome, and puts the box back if Chrome says no. */
async function tick(name, on, need) {
  const m = (await chrome.storage.local.get('modules')).modules || {};
  m[name] = on;
  if (!on && name === 'rabbit') m.rhText = false; // page text only works with the map
  await chrome.storage.local.set({ modules: m });
  if (on) {
    let ok = false;
    try { ok = await chrome.permissions.request(need); } catch (e) { textLog.warn('permission request failed for ' + name, e); }
    if (!ok) { m[name] = false; await chrome.storage.local.set({ modules: m }); }
  } else if (name === 'rhText') {
    if (confirm('Also delete the text kept so far?')) {
      try { await self.PageNotesTextStore.shared.clear(); } catch (e) { textLog.warn('could not clear the saved page text', e); }
    }
    if (!m.paste && !m.autoNotes) {
      try { await chrome.permissions.remove(ALL); } catch (e) { textLog.debug('could not give back site access', e); }
    }
  }
  refresh();
}
rabbitBox.addEventListener('change', () => tick('rabbit', rabbitBox.checked, NEED_MAP));
rhText.addEventListener('change', () => tick('rhText', rhText.checked, NEED_TEXT));

document.getElementById('export').addEventListener('click', async () => {
  const all = await chrome.storage.local.get(null);
  const out = {};
  Object.keys(all).filter((k) => k.startsWith('pn:')).forEach((k) => { out[k] = all[k]; });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
  a.download = 'page-notes-export.json';
  a.click();
});

document.getElementById('wipe').addEventListener('click', async () => {
  if (!confirm('Delete every note on every page? This cannot be undone.')) return;
  const all = await chrome.storage.local.get(null);
  await chrome.storage.local.remove(Object.keys(all).filter((k) => k.startsWith('pn:')).concat(L.KEY));
  try { await self.PageNotesTextStore.shared.clear(); } catch (e) { textLog.warn('could not clear the saved page text', e); }
  refresh();
});

document.getElementById('debug').addEventListener('change', (e) => chrome.storage.local.set({ [L.DEBUG_KEY]: e.target.checked }));

/* Counts only: how many pages, how much space, how old, when it was last cleaned, which database version. */
async function pageTextStats() {
  try {
    const st = await self.PageNotesTextStore.shared.stats();
    const last = (await chrome.storage.local.get('rh:textPrune'))['rh:textPrune'];
    return {
      pagesKept: st.pages,
      megabytesUsed: Math.round(st.bytes / 1048576 * 10) / 10,
      oldestAgeDays: st.oldest ? Math.round((Date.now() - st.oldest) / 86400000 * 10) / 10 : null,
      lastPrune: last ? new Date(last).toISOString() : null,
      dbVersion: st.dbVersion
    };
  } catch (e) {
    textLog.debug('could not read page text counts', e);
    return { error: 'database did not open' };
  }
}

/* What a bug report needs and nothing private: versions, which modules are on, granted permissions, our own recent errors. */
async function diagnostics() {
  const mods = (await chrome.storage.local.get('modules')).modules || {};
  const chromeVersion = (navigator.userAgent.match(/Chrome\/([\d.]+)/) || [])[1] || 'unknown';
  return {
    extension: chrome.runtime.getManifest().version,
    chrome: chromeVersion,
    time: new Date().toISOString(),
    modulesOn: Object.keys(mods).filter((k) => mods[k]),
    permissions: await chrome.permissions.getAll(),
    debugLogging: !!(await chrome.storage.local.get(L.DEBUG_KEY))[L.DEBUG_KEY],
    pageText: await pageTextStats(),
    errors: await L.readErrors()
  };
}

document.getElementById('diagCopy').addEventListener('click', async () => {
  const state = document.getElementById('diagState'), out = document.getElementById('diagOut');
  const text = JSON.stringify(await diagnostics(), null, 2);
  out.value = text; out.hidden = false;
  try {
    await navigator.clipboard.writeText(text);
    state.textContent = 'Copied. This is everything that was copied:';
  } catch (e) {
    log.debug('clipboard refused the diagnostics, showing them to copy by hand', e);
    state.textContent = 'Could not copy automatically. Select the text below and copy it.';
    out.select();
  }
});

refresh();
